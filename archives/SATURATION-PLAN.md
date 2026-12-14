# Saturate the allocator, then free the slab we want

Status: proposal, nothing is coded. Written on the evening of 2026-12-05, to try tomorrow.
Origin: comparison with the ns2jb fork (`https://gitlab.com/so1anum/ns2jb`), stage 2.

The idea fits in one sentence: instead of looking for the distance `d` with aims, fill
the allocator until no room remains, then free exactly the slab under the array. `d` is
then no longer measured, it is fixed by construction.

---

## 1. The problem it attacks

The payload does not see `N` (number of contiguous free pages below the array slab),
and the aim axis is blocked by transport, not by the formula. The report says:

- `FS-S2-ALLOCATOR-REPORT.md` §5.2: complete table `(g, N) -> d`, covers `N = 1..6`.
- §5.3: "coverage stops at `N = 4` […] It is a limit of transport, not of the
  formula."

Verified by cross-checking each row of the table with `planShotComposition`: any rung that
would cover `N >= 5` is refused, because either a longer aim (fragments) or
more guards (borrowed slots) is needed, and both are paid on the same 4 path slots.
Consequence: a console that returns `N >= 5` (two user logs, `c5 = 0x36ca00`,
`c9 = 0x1f28000`) outputs `short` at all three rungs and the run stops cleanly.

## 2. The idea, and why it is invariant

```
1. fill the allocator until the counter stops moving
2. free exactly the lowest open slab              (ordinal choice, not an address)
3. the wave requests 1 page for the copy, everything else is full
   -> the buffer lands in the freed slab, which is below the array
   -> d no longer depends on N
```

The point that makes the idea interesting: we do not need to know `N`, since we have
consumed everything that is not the zone. It is part 2 of the ns2jb technique
("at most one complete temporary page is returned below it, which is too small for the
three-page target"), extended to the whole heap instead of one page.

Three rules that go with it:

- **Ordinal, not spatial.** The buddy serves from the bottom, so the groups opened earliest
  occupy the lowest pages. Freeing the first opened is an accounting decision,
  verifiable in the log (`PRE-PIN: N groups held`), not a memory read.
- **Observable stop condition.** Each group consumes exactly `0x2FF0`. When the
  delta stops being `0x2FF0`, the allocator can no longer place a slab without growing. Same
  gate style as `reservation.js:197`.
- **Margin, not just one slab.** The wave also allocates the pin (`6960 B`), the guards'
  path buffers and the copy slab. Free K slabs, not one, with K counted in pages.

## 3. The numbers

Class table read from `fsp_srv_flat.bin` at `0x269ad4` (`u16 pages, u16 chunk` entries per class),
and size-to-class table at `0x269a14` (one byte per 16 requested bytes):

| class | pages/slab | chunk | chunks/slab | IPC per page |
|---|---|---|---|---|
| 2 | 1 | `0x20` | 128 | 128.0 (ns2jb choice) |
| 13 | 3 | `0xD0` | 59 | 19.7 (our `cmd 1200`) |
| 42 | 1 | `0x330` | 5 | 5.0 (copy buffer, paths) |
| 51 | 3 | `0x600` | 8 | 2.7 (descriptor array) |
| 54 | 1 | `0x800` | 2 | 2.0 |
| 56 | 2 | `0xAA0` | 3 | 1.5 |

The formula holds exactly across the 56 classes: `IPC/page = 0x1000 / chunk`. So the
larger the chunk, the fewer IPC needed.

What matters for finishing is not chunk size but **pages per slab**,
because the buddy works in pages: a slab takes whole pages, and filling to the byte
brings nothing. Classes 54, 50 and 42 have one-page slabs; class 56 takes
2-page blocks, so it cannot consume a single page.

Count on the observed free pages (`c5 = 0x3a15c0`, that is 929 pages of `0x1000`):

| strategy | IPC |
|---|---|
| current groups `cmd 1200` (class 13) | 18,300 |
| class 42 (`0x330`) | 4,650 |
| class 51 (`0x600`) | 2,480 |
| class 56 in bulk then class 54 to finish | about 1,400 |

A factor of 13. 1,400 IPC remains a setup cost, not a wave.

## 4. What remains to be settled

**Which FS command allocates classes `0x800` and `0xAA0`.** Three callers are known:

```
cmd 1200  -> class 13  (0xD0)
rename    -> class 42  (0x330)
open save -> class 51  (0x600)
```

The decompiled code does not answer by simple grep: `FUN_0020afc0` takes a class, but
direct callers are rare (allocation goes through the accounting wrapper and through
`FUN_0020b500`). More profitable lead, without RE: **the class of an operation is measured
at the counter**. For N objects allocated, `delta / N` equals the class step; that is already
what gives `0x2FF0 / 59 = 0xD0` for `cmd 1200`. So we try candidate commands and read the step.

Also check on switchbrew (fsp-srv, command table) for the numbers used:

```
400   (ns2jb, class 2, 0x20 per object)
1200  (our reservations, class 13)
1009  (MemoryReportInfo, 16 fields, peaks reset to zero on each read)
```

## 5. Risks

- **Full heap.** Any foreign allocation between filling and the shot breaks the
  geometry. That is the scenario of the first user log, where accounting arrives one
  window late (`h - p = 0x7690 = 0x2FF0 + pre` instead of `h - p = pre`).
- **Wrong slab freed.** If the release does not land under the array, `d` does not move
  and the run fails as today, without breaking anything.
- **Overshoot.** The full heap then one release too many give `d <= 0`, hence `away`.
  It is a harmless miss, not a crossing, because `d` stays quantized in pages.
- **Cost.** About 1,400 IPC before the first wave, on a payload that must stay under
  `MAX_PAYLOAD_BYTES`.

## 6. Go or no-go criterion

Bench with two runs on the failing console, `PRE_PIN_GROUPS = 0` then `1`, aim locked
to `0x670`:

- a hit on the second run: the blind shift works, we code the K sweep;
- two `short`: the slab does not fall in the hole, blind allocation is dead on this
  console and only reading remains (hence the alias).

## 7. What was verified on ns2jb, so as not to do it again

- Their groom verification is a **counter**, not a memory read: `memory()` in
  `stage2-placement.cjs` sends two `cmd 1009` per IPC then reads the response. It is the same
  mechanism as `readAllocationCounters`. `pageToSpan` (`classSpanStarts`) is used later,
  in `retained/cache-discovery.cjs`, after the memory channel.
- Their reservation object is `cmd 400`, not `cmd 1200`: class 2, `0x20` per object,
  128 per page. Our `cmd 1200` is class 13, `0xD0`, 59 per 3-page slab.
- Their invariant is in `stage2-reservation-plan.cjs`: "Allocation 256 remains live
  while every temporary around it retires […] At most one complete temporary page is
  returned below it, which is too small for the three-page target."
- Their verification counter is `settledExpectedMemory(baseline.free - RESERVATION_BYTES)`,
  with a poll and an explicit rejection (`rejectAllocatorInterference`), not a sample.
