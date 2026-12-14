# T1: the class 51 saturation gate

State on 2026-12-06. The `RUN_TARGET_SATURATION` mode of
[`examples/probe-placement.mjs`](../bench-probes/probe-placement.mjs) answers a single
question, before touching the 255/127 synchronizer or the `0x340` aim:

> Can a `cmd 200` target carve a page on our heap?

As long as the answer is no, the target span cannot be the page just above P,
`k = 0` is false, and the `0x340` aim has no chance of landing right.

## What the mode does

On six domain roots (six `fsp-srv` sessions), in the fork order:

1. eight `cmd 2` on root 1 (normalization), kept;
2. eight `cmd 200` on root 0, one replaced by a `cmd 2`, then the warm-up is closed;
3. seven `cmd 200` + one `cmd 2` kept (primers);
4. four `cmd 2` + thirty-five `cmd 200` kept alive (saturation);
5. one parking page of 128 class 2 objects, seven chunks freed before each target;
6. fifteen more `cmd 200`, spread over the roots.

Each target is measured: `delta = free_before - free_after`, classified `front`, `between` or
`cached` with `TARGET_BYTES_ESTIMATE = 0x1B30`. No wave, no path, no write.
The mode stops after the summary.

## Why these numbers

The fork keeps `PHASE_LIGHT = 4` and `PHASE_HEAVY = 35`, then opens `TARGETS = 15` on
several roots. The cap of ten heavy objects is **per domain root**, not global:
six roots × ten = sixty slots, and 7 primers + 35 saturations + 15 targets = 57. That is the
population the original probe could not open with its single arena: it stopped
at ten targets on `0x328e02`.

## Run

Fresh boot, airplane mode, one run per boot. From the PC:

```sh
npm run send -- --entry examples/probe-placement.mjs <console-ip>
```

The probe waits for the heap to come back up (`ENTRY_FREE_MIN`), opens, measures, closes, then
`reconcileHeap` waits for the pages to return. If the cleanup line says `recovered=no`, reboot
before the next run.

## Reading

Expected lines:

```text
T1 saturation gate: roots=... phase=4+35 targets=...; no wave, no write
T1 roots=6 entry=0x3a15c0
T1 normalize free=... delta=... light=8
T1 warmup retired free=... delta=...
T1 primers free=... delta=... heavy=7 light=1
T1 saturation free=... delta=... light=4 heavy=35
T1 parking objects=128
T1 target 0: root=... delta=0x1b20 cached
...
T1 SUMMARY: targets=... front=... first-front=... cached=... between=...
T1 VERDICT: ...
T1 cleanup: failures=... free=... recovered=...
```

The only figure that decides is `front`. `cached` means the target reused existing chunks;
`front` means it carved a page (`delta >= 0x1B30 + 0x800`).
`first-front` says how many targets consumed the rest of the bin before the first page.

## Results (2026-12-06)

| log | roots | targets | result |
|---|---:|---:|---|
| `20261206-164941-682Z` | 6 | 15 | `front=0`, 15/15 `cached` at `0x1A40`, 57 live heavy objects |
| `20261206-165117-784Z` | 10 | 45 | `front=0`, 45/45 `cached`: 18×`0x1A40`, 1×`0x1AE0`, 26×`0x1B20`, 87 live heavy objects |
| `20261206-165215-558Z` | 14 | 90 | `front=0`, 90/90 `cached`: same pattern, 18×`0x1A40`, 1×`0x1AE0`, 71×`0x1B20`, 132 live heavy objects |

The three cleanups are clean (`failures=0`, `recovered=yes/1`), no page carved, no write.

- **The cost pattern is invariant**: the 18th target changes chunk set (`0x1A40 →
  0x1AE0 → 0x1B20`) and the 19th stays at `0x1B20`, whether there are 57, 87 or 132 live heavy
  objects. The target cost is not a function of the class 51 bin depth.
- `cmd 2` costs `0x1C3A` (0xE1D0 / 8); the `cmd 200` target costs `0x1A40` then `0x1B20`.
- The warm-up (8 heavy + 1 light) costs `0xDA90` and the kept primers cost `0`: closed
  chunks return to the class free-list and are reused.
- The fork pays `0x3530` per target; RE shows that a `cmd 200` allocates **four layer arrays**
  of `0x5A0` (one per layer), not one. The `0x1A40`/`0x1B20` cost is therefore four `0x600`
  chunks plus small chunks, not a single array.

## RE correction (T109): `front` is a false negative

The report `RE note T109` settles it:

- **Class 51 confirmed**: `0x269a14[0x5A] = 51`, stride `0x600`, 3 pages/slab, 8 chunks;
  `FUN_0x1bc1d0 (~AllocCacheArray)` and `FUN_0x1c0820 (~BuildStorageLayers)`.
- **Four arrays per `cmd 200`** (one per layer), allocated at construction, not at read.
- **Global pool**: a single 6 MiB expHeap at `0xad9000`, free-list per global class; the
  14 roots draw from the same bin, there is no bin per domain/session.
- **`c5` is a chunk counter**: `FUN_0x115190 (~AccountedNew)` subtracts `ChunkCost` from
  the pointer's page, and the buddy carve (`FUN_0x20afc0 (~ClassAlloc)` → `FUN_0x208980`) does
  not touch `c5`. A new slab adds nothing to `c5`: `front=0` does not prove that no page
  was carved. The 132 targets force ≥62 slabs (186 pages).
- **The 18/19 transition is time-based**: +443/+442 ms after the first normalization,
  independent of the per-target cadence; the 6/15 run stops before it (negative control).
- The production candidate is page-backed because its layer 0 array is at chunk 0
  of its slab (`k=0`), not because the pool would be separate.

Saturation is therefore not exhausted: the observable is wrong. The next test is
a **readback `0x1670`** (4 guards) after saturation + 1-2 targets: an alias proves `k=0`.
If it does not alias, the question is `m=1` (the target span above P), not saturation.
For H1, add 200 ms of sleep before the loop or change the pre-phase to 4+10/4+70.

## Verdicts (corrected by RE)

| Result | Reading | Next step |
|---|---|---|
| `front=0` | `c5` does not see slabs; do not conclude | readback `0x1670` after saturation + 1-2 targets; alias = `k=0`, otherwise `m=1` |
| `front>0` | proves nothing more than `front=0` about the carve (same counter) | use the readback |
| `T1 FAIL: saturation-heavy N result=0x328e02` | a root reached its cap | lower `T1_DOMAIN_OBJECT_LIMIT` to 17, or move to 7-8 roots |
| `T1 parking unavailable` | the parking page did not open | rerun or ignore |

## What this mode does not prove

The mode proves neither `k=0` nor `m=1`: `c5` is blind to slab carving. The proof is the
alias readback at `0x1670`/`0x2340`, not the counter. A `front=0` says nothing about the discovery
path either: the fertile window remains a separate problem, handled by the neighbor order
in production.
