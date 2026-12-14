# Redesign: the early victim

> **Banner 2026-12-14: §3 refuted.** §3 (crossing = empty cache, echo becomes structurally irrelevant) is refuted by ALLOC-53 (the cache never empties under the mini: 192 × `0x1BC0` served cached) and ALLOC-74/75 (front = cursor event, partitioned stock, S ≤ C); the `EARLY_VICTIM` flag is ARMED on the solver branch (not off by default); the quoted code lines (`saturateSpanClass` @1312, `spawnPathSlab` @664, `TRIGGER_AIM` @1999) are those from the time, the branch has moved them.

Decision of 2026-12-09 (ALLOC-50: the pipeline is arithmetically underwater against its
own echo). This document is the reference design before any line of code. The principle
is approved by the operator; implementation follows the verification plan at the end of the page.

---

## 1. The problem that the redesign eliminates

The self-defeating loop, measured at the extreme point (log `144105`):

```text
grooming produces an echo            ~300 class-51 chunks (≈ 1/25 open, ~8000 opens)
eating a chunk costs                 0x1C60 of budget (a serial light at 15 ms)
the current chain eats               batches 128 + mix 38 + fill ~105 ≈ 1.7-2.9 MB
the budget after the structure       ≈ 1.9 MB (entry 3.8 MB − structure ~1.9 MB)
   → the fully landed echo is unlivable (deficit ~0.8 MB)
   → the only winning boots are those where the echo had not yet arrived (123041)
```

Late fill (fill + 6r) bought the correct placement at the wrong place in the chain:
after the crossing, where the budget is already eaten. Before fill: 9 sweep attempts,
victim badly placed (`112158`). Since: victim well placed, never reached.

## 2. The current geometry (the invariants to preserve)

The trigger mechanism (HOW_IT_WORKS.md) does not change. These are its physical constraints:

```text
   P+0x1000  ┌────────────────────┐
             │ victim array       │  class 51 (0x5A0, the 1st-layer array of a
             │ (held, pin)        │  cmd 200: 10 entries of 0x90)
   P+0x340   ├────────────────────┤
             │  … 18 bytes …      │  ← the alias header written by the overflow
   P         ├────────────────────┤
             │ copy buffer        │  class 42 (0x330), the normalizer scratch,
             │ (guard chunk       │  lands in page P after the dose of guards
             │  + dose)           │  and the in-band release of P
             └────────────────────┘
```

- `TRIGGER_AIM = 0x340`: the buffer→entry distance, derived from the position of the
  buffer chunk in P (`aim = freePages − carvedPages … − indexChunk × 0x330`, the sweep
  descends to correct).
- Page P is the path page (class 42); the device that holds it (children 127 +
  permanent synchronizer, step 5b) is already built early in the current chain.
- The wave releases P in-band (the kick returns the page), the guards carve their 0x330 there, the
  trigger buffer takes the next chunk: **the LIFO law protects the carving**, the chunks
  freed from P are at the head of the list, the guards take them first.

The only fragility of the current chain is **the victim landing at P+0x1000**:
it requires the class-51 cache to be empty when the victim opens (otherwise its
K-arrays take a cached chunk and adjacency breaks). Hence batches/mix/fill, hence
the death of the budget.

## 3. The inversion: the victim window

The drain crossing is, by definition, the proof that the class-51 cache is empty.
Grooming has not yet opened a single object at that moment: **the echo does not exist
yet**. The window:

```text
freeze + drain → CROSSING (empty cache ✓, nonexistent echo ✓)
   │
   │  window ≈ 0.3-1 s (the measured lag of the DRAIN's own echo: ~2-15 chunks)
   │  the victim open costs ~15 ms → 20-60× margin
   ▼
spawn P (class 42, one page)  ──measured delta──►  open victim (cmd 200)
   the buddy head takes the next                    its K-arrays carve the slab
   page = P+0x1000 by the freshness law             fresh = the page above P
```

The P → P+0x1000 adjacency comes from the sequentiality of the buddy head, already the law
of the current design (it makes the page plan predictable). The only difference:
the order is inverted in time, P and the victim are placed BEFORE the volume, instead of the
victim being recycled AFTER the volume at the top of the released run.

After the victim, all the grooming echo lands in the class-51 cache **with no
effect**:

- the victim is held: nobody can take its address;
- the guards and buffer are class 42: the class-51 echo never touches their carving;
- the wave carving is LIFO-protected (the chunks released from P are at the head).

**The echo stops being fought: it becomes structurally irrelevant.**

## 4. The new chain

```text
freeze → drain (crossing) → wave arming → HOLD (pays for the lake by trimming to the keep)
   → DEVICE P (synchronizer page, at the head of what the hold left)
   → fine MINI (front = the boundary, its fresh slab = P+0x1000) → multiple anchors
   → dust cover (600 ms) → close boundary → VICTIM (LIFO recycling of chunk 0)
   → pin → wave (in-band kick of P, guards, trigger, aim 0x340) → descending sweep → readback
```

IMPLEMENTED 2026-12-09 (`EARLY_VICTIM`, probe-solver), order CORRECTED by ALLOC-55 (commit
f3de511): the lake (~400 chunks, ~3 MB, whatever the crossing) is a FIXED TAX, the
window cannot pay it AND keep the wave slack (4.2 > 2.9-3.7 MB), but the
hold pays it BY CONSTRUCTION by eating everything above the keep (its real job), and
its lights eat cached chunks, zero page, so the head does not move: the device P
carved next is the head, and the fine mini boundary = P+0x1000. The window no longer
races anything but the hold echo + the tap, with ~200 track lights above the wave
floor. The serial spawn of the first attempt is gone (dead, ALLOC-52) and the
temporary frame coarse too (ALLOC-55: the server serializes opens, ~70/s, the frames freed
the JS thread, not throughput; the hold owns the lake). Recycling in `nameVictim` (anchor +
dust cover + close + LIFO, multi-anchor against the tap piece) hands chunk 0 to
the victim: P becomes again the page the wave releases in-band, its original role.

What disappears: batches (0c), the witness mix (6), 6r (span release), fill
(6f), the span itself, serial spawn, early coarse. What remains AS IS: freeze,
drain, `nameVictim`, hold (MOVED EARLIER, before the window), pin, wave, sweep,
the whole trigger mechanism, and the recycling that always placed the victim.

## 5. The measurement discipline (imported from the fork)

Every critical open is framed (the fork's `rejectAllocatorInterference` method):

| step | expected delta | if deviation |
|---|---|---|
| spawn P | ~~one class-42 page exactly~~, REPLACED (ALLOC-52 + implementation): P is the device page (class 2), carved at the head right after the crossing; no more serial request | the device costs one page, the single test proves its slots remain reachable (cost 0x20) |
| open victim | recycling: a small positive LIFO delta (< 0x2000, the lazy overhead of the boundary landing), the boundary's chunk 0 at P+0x1000, by the `nameVictim` law | a page-sized delta = the anchor missed, the slab is returned to the buddy → close, settle, re-mini, retry (≤3); 3 failures = a calibration datum, not a crash |
| hold, device P | the solver's current deltas | unchanged |
| hold, device P | the solver's current deltas | unchanged |

Victim rejection costs a mini (~15-64 lights). MEASURED 2026-12-09 (ALLOC-52): "the only
racer in the window is the drain echo" is false at the FIRST crossing, the echo refills
the cache in tens of ms and the victim is served cached there (×3 boots); the viable window,
measured (run 153707 E2), is that of a MINI front. PLACE-21 (the dust lands, we re-top)
applies to the window, and the retry is not a tail defense: it is the
placement mechanism itself, the implementation chains minis up to the front.

MEASURED ON THE SOLVER 2026-12-09 (ALLOC-53, 3 boots): the SERIAL mini NEVER crosses
in the window position, 576 lights served cached, zero front, the class-51 lake
fed by the drain echo + the resistant (~74 sustained lights/s). The late chain emptied
this lake as a side effect (its hold held 300-480 lights); the early chain must
empty it on purpose. IMPLEMENTED (commit 8fdf6c3): the coarse in native frames drains the lake
down to the batch front, the front batch is closed (its k spans carved at P+0x1000 return
their pages to the head, the 6r/fill law one level lower, without a span arena), the settle
covers the returns, then the serial fine mini (cap 160) re-carves the head of the released run:
its boundary = P+0x1000, and recycling hands chunk 0 to the victim. ~0.5-1 MB held,
the §7 arithmetic survives.

## 6. To re-evaluate (do NOT delete blindly)

The hole (1953), the parking (1408), the burst (3456), the span (3328) existed to shape
the late landing zone. With the victim placed early, their roles change:

- **parking** protected the neighbors of the late victim → the victim is held;
  parking probably becomes useless, to confirm on the actual reading;
- **hole + burst + span** shaped the released run for the fill front → no more
  fill: candidates for massive reduction (this is the "slim down" lever of ALLOC-50, now
  decoupled from placement);
- **hold** keeps the wave slack: unchanged as long as the wave is not re-parameterized.

Implementation decision: reduce these blocks only AFTER the early victim holds
on its own (small verifiable steps, never a big simultaneous swap).

## 7. The budget arithmetic (why every boot becomes affordable)

```text
entry 3.8 MB
 − drain (crossing 32-283 → 0x3B000-0x9E9A0, worst case ~0.65 MB)
 − spawn P + victim (~0x2B30 fresh)
 − hold (0xFF630) + wave (floor 0x78000) + margins
 = ~2 MB remains on the worst arrival boot. No echo consumption.
```

The arrival lottery stops being a wall: the admission filter becomes a time saving
(rejecting slow-to-empty boots), not a survival condition.

## 8. The risks, honestly

1. **The victim takes a cached chunk** (the drain echo lands in the window).
   MEASURED (ALLOC-52): this is the DEFAULT behavior at the first crossing (×3 boots),
   not a tail risk; the measured remedy is the mini-front window (the retry
   itself, 153707 E2: pages + `c6 -0x200`), not a winnable lottery.
2. **The order of the 4 K-arrays in the heavy open**: the 1st-layer array must be the
   FIRST allocation of the fresh slab so that P+0x1000 is the targeted entry. The
   cmd 1009 counter reads ONE delta per open, the internal order is not measurable before the wave;
   the probe checks the fresh signature (pages + 0x1B30) and adjacency, and the order
   will be settled by the readback at step 2 (a hit at the aim = the 1st layer at the head).
   If the readback misses at the right aim, the remedy is known: shift the aim by the delta of
   one array (0x600) in the sweep.
3. **The spawn P moves the buddy head**: anything that carves between spawn and victim
   breaks adjacency; under freeze, only our IPC runs; deltas prove it (§5).
4. **The wave releases P in-band**: unchanged by the redesign; if the relative position of the
   guards/buffer in P depends on a state that the echo disturbs: no, the carving is LIFO
   (§3), the chunks of P are at the head.
5. **The readback**: the alias path and the readback do not change; the target (the
   1st-layer array entry) is the same structure at the same offset.

## 9. Implementation plan (small verifiable steps)

1. **Placement probe** (`probe-victime-tot.mjs`, read-only on the placement side): freeze →
   drain → spawn P → open victim → deltas + class counters + class-42 count.
   MEASURED 2026-12-09 (9 runs, PLACE-22/ALLOC-52): the economy holds (crossing 7, ~3.7 MB);
   the serial carve of P is structurally out of reach (the class-42 freelist never
   dries up in series, only the wave parking dries it up); the victim at the first
   crossing is served cached ×3, and the FRESH victim (pages + `c6 -0x200`) is measured in the
   window of a mini-front. The serial verdict of "adjacency held" is therefore not
   reachable; what the probe could measure, it measured.
2. **Integrate the chain into the solver behind a flag (`EARLY_VICTIM`)**, IMPLEMENTED
   2026-12-09: `runEarlyVictimPlacement` places the victim right after the crossing (device P
   at the head, mini, recycling), the late chain skippable behind its guard, the hold extracted
   into a shared `holdBelowKeep`, the `readback=aliased` remains THE verdict (the K-array order
   is settled there, the known remedy being the 0x600 aim shift); the `EARLY_VICTIM` flag armed by default on the solver branch (see banner), the
   late chain identical in behavior.
3. **Then only**: re-evaluate hole/parking/burst/span (§6), one block at a time,
   with the budget read before/after.
4. At each step: `npm run check`, anchored findings, local commit.

## 10. Code entry points for the next agent

Everything is in `examples/probe-solver.mjs` unless stated otherwise:

| piece | site | note |
|---|---|---|
| freeze | `pauseGameThreads(threads, selfTid)` in `src/core/threads.js:376`, solver call block ~3897, `PAUSE_GAME_THREADS` @332 | copy the block as is, including resistant @0x2a81b6 |
| drain | `saturateSpanClass(..."0b"...)` @1312 | the crossing = the "front" classification; reuse as is |
| spawn P | `spawnPathSlab(packet, source)` @664 | 6 opens + 1 getentry → the fresh class-42 page; flat form on a save clone, result 0x202 expected. MEASURED 2026-12-09 (PLACE-22/ALLOC-52, logs 151608-153752): in series, NEVER, the class-42 freelist is kept populated by deferred returns (24 held opens, +0x2c0 each, zero page event; spawn carve=0x0 empty movers ×3); the carve was only measured in the solver context, on a slab pre-dried by the wave parking → step 2 |
| open victim | `openDomainCommand(session, root, HEAVY_CMD, packet)` @1658, `HEAVY_CMD = 200` @181 | fresh signature = slab pages + 0x1B30; a cached service reads ≈ 0x1B30 without the pages → rejection. MEASURED: build `c5 -0x1b30, c6 -0x200` ×3 (also on cached service, corrects the "cold-cold = fresh" reading of ALLOC-49), fresh = pages on top (~0x4B30), one fresh victim in the window of a mini-front (153707 E2) |
| classification | `classifyTargetCost` @694 | "front" / "cached" / "between", victim rejection is built on it |
| counters | `sampleFree` @1502 + `readAllocationCounters` (bare global) | the delta before/after each critical open |
| aim | `TRIGGER_AIM = 0x340` @1999 | unchanged in the redesign |
| file template | `examples/probe-rom-object.mjs` | the export-run convention + the package.json scripts |

What the placement probe DOES NOT NEED: the wave, the sweep, the coarse (hole, parking,
burst, span, hold), batches/mix/6r/fill. The probe stops at the victim placed and measured.

---

References: ALLOC-50 (the wall), PLACE-21 (the LIFO law of releases), ANALYSE-NS2JB-DETERMINISTE
(the fork discipline: settled, exact deltas, low-water), HOW_IT_WORKS.md §heap model / §pin /
§reservations (the trigger invariants).
