# Predicting shots: what is observable, what is not, and the shot that cannot overshoot

State as of 2026-12-05, after the bench N campaign, bench A and the short shot. This document
answers a precise question: can one know **before** writing where the descriptor array is,
and if not, can one at least guarantee that a shot cannot overshoot it?
The short answer: no for the first, yes for the second, under one dose condition.

All numerical claims come from `tools/heap-sim.mjs` replayed by
`tools/test-shot-plan.mjs`, itself in `npm run check` (168 distances replayed,
4 planned shots, 92 non-targeted states, no overshoot). Module facts
refer to claims `T74.*`, `T76.*`, `T77.*`, `T78.*` of the RE notes (outside repository).

---

## 1. The problem, stated in one line of code

A copy step writes `0x42` filler from `B` (base of the normalizer buffer) to the
marker, then the 18 header bytes **at** the marker offset:

```text
write of a step = [B, B + aim + 0x12)
array           = [A, A + 0x5A0)
A - B           = d
```

Only three outcomes, and the classification is the code's (`classifyShot`):

| condition | verdict | what happens |
|---|---|---|
| `aim == d` | `hit` | the filler stops at the array, the header lands on entry 0 |
| `aim + 0x12 <= d` | `short` | everything stays in the free interval under the array |
| otherwise | `cross` | the filler crosses the array and destroys the 10 descriptors |

The whole safety question therefore rests on one inequality: `aim < d`. Predicting the shot
means knowing `d`; being unable to overshoot it means choosing `aim` low enough.

---

## 2. `d` is entirely determined, and `N` is the only unknown

`d = N*0x1000 + k*0x600 - c*0x330`, with `N` free pages in the run under the array,
`k` the array's chunk in its class 51 slab, `c` the buffer's chunk in its class 42 slab. This is no longer
a hypothesis: the formula is replayed by the simulator over all pairs (run 1..6, array chunk
0/1/3/7, dose 2..20 chunks) and **168 distances** land right on the number.

`c` is fixed by the dose (`c = 2g mod 5`, two chunks per guard), `k = 0` is measured on
the two known distances (`0x2340` and `0x1340` have only one integer solution), and **`N`
is observable by nothing**: region B (26 MiB, `0x1000` pages) has no counter in
`GetAndClearMemoryReportInfo` (T74.11, T75.6), and reading the heap requires the alias,
hence the write.

Table of aims that the model produces (the `<= floor` lines are those where the dose
carves exactly one page less than the run, cf. §3):

```text
run 3 (production)           run 2                        run 1
  2 guards → 0x2340            2 guards → 0x1340           2 guards → 0x340  <= floor
  3 guards → 0x1CD0            3 guards → 0xCD0  <= floor
  4 guards → 0x1670            4 guards → 0x670  <= floor
  5 guards → 0x1000 <= floor
  6 guards → 0x9A0  <= floor
  7 guards → 0x340  <= floor
```

---

## 2 bis. What measurement corrected (2026-12-05)

Two controls of 10 attempts (runs 4 and 5) give 20 measurements of the 6-chunk grid:
`d = 0x1CD0` for `N=3` (17 times, including 8 hits), `d = 0xCD0` for `N=2` (2 times, including one hit and
one crossing), `d = 0x2CD0` for `N=4` (1 time, miss). The carve term is therefore right to one
page. At 10 chunks it is wrong: `d ≥ 0x1012` measured against `0x1000` predicted, on three runs.

On 2026-12-05, the aim ladder validated a fourth point: 8 chunks on a 3-page run
give exactly `0x1670`, and the shot made 3 hits out of 3 (`logs/20261205-193241-674Z.log`).
The carve term is therefore wrong only beyond one page. The operational conclusion: we do not
predict the layout, we **climb the aim** and each rung is proven by the readback and the
canary of the previous one (`planAimLadder`, mode `ladder`).

And the table in §3 is valid only for *one* layout. A rung that is not a harmless miss
across the three observed layouts cannot be planned: 10 chunks targeting 3 pages carve an entire
2-page run. `isShotSafeAcrossRuns` refuses those rungs, and the 3-page run ends up
**without a safe rung** at any guard budget.

## 3. The floor theorem: a shot that cannot overshoot

**A dose whose number of carved pages is `N - 1` can never overshoot the
array, whatever the real run.** Three cases, all verified by the simulator:

1. **real run = targeted run**: the buffer takes a chunk from the last page of the run, so
   `d = 0x1000 - c*0x330`; the aim equals `d` exactly, it is the `hit`.
2. **real run larger**: `d` grows by one page per extra page; the aim falls short
   (`short`), and the write stays in the free interval.
3. **real run smaller**: the dose no longer fits in the run, so the extra slabs are carved
   **elsewhere** (lower free page or above the array); `d` grows or becomes negative, and the shot
   lands off target (`short` or `away`).

The simulator covers 92 non-targeted states against 4 planned shots: **no `cross`**.

What this changes compared to production: `0x2340` is the `d` of run 3 for two
guards, but it is not the floor of that dose (the floor would be `0x340`). The calibrated aim
is therefore right only if `N >= 3`; on a 2-page run, `d = 0x1340` and the
same shot writes 0x1000 bytes **through** the array. That is exactly what the
simulator shows, and it is the mechanism of the danger measured at ~6% (campaign N: one hit
`0x1340` out of 17 attempts, two isolated misses at `0x2340` compatible with a flip).

In other words: **the calibrated shot is not wrong, it is unconditioned.** The dose, however,
can carry its condition.

---

## 4. The safe shot plan

`planSafeShots` enumerates, for each run size, the largest dose that carves
`N - 1` pages (largest = shortest floor, hence shortest blind write), and
`planShotComposition` distributes the roles: the four rename slots
first, then the path slots that the short payload frees.

| run | guards | chunks | aim | payload | pieces | guard slots | blind write |
|---|---|---|---|---|---|---|---|
| 3 | 7 | 14 | `0x340` | `0x1000` | 2 | 3,4,5,7,8,10,11 | `0x352` |
| 3 | 6 | 12 | `0x9A0` | `0x1000` | 2 | 3,4,7,8,10,11 | `0x9B2` |
| 3 | 5 | 10 | `0x1000` | `0x1800` | 3 | 4,7,8,10,11 | `0x1012` |
| 2 | 4 | 8 | `0x670` | `0x1000` | 2 | 7,8,10,11 | `0x682` |
| 1 | 2 | 4 | `0x340` | - | - | - | not launchable (fewer than 4 slots) |

The rungs are **independent**: each is safe for all runs, so the order
decides only the run size on which we bet first. The shipped plan
bets on 3 (83% of the corpus) then on 2; runs 1 and 4 have no launchable rung and the
log names them (`no safe rung for run 4,1`). A `short` miss authorizes the next rung
(proof that the array is intact is in the verdict); `cross` and `unreadable`
stop the session before any longer shot.

Cost: a rung costs the same 7 copy waves as production. The run 3 rung with
7 guards is therefore **at the same price as the calibrated shot**, with a blind write 10 times
shorter, a hit chance resting on the same condition (`N = 3`) and zero
overshoot risk. Reference measurement for time: 238 ms per copy wave in
`logs/20261205-171819-573Z.log`, or ~1.7 s for 7 waves.

The plan is written, wired and tested, but **disarmed** (`SHOT_PLAN_MODE = "off"`): the
wave composition changes (shorter payload, path slots lent to the guards), so
it must pass a bench before becoming production.

---

## 5. What was set aside, and why (negative evidence)

### 5.1 Probing the aim within the same attempt: impossible with the readback

The natural idea is to do a first pass at a low aim, read the verdict, then
step up by one page. The readback makes that **impossible**, for a cache mechanics
reason read in the module (T78.8, `FUN_001be500`):

- a read at the alias offset (bucket 0) that **misses** inserts a way into entry 0 and
  **moves the inserted way to way 0** (MRU);
- the 18-byte header targets the start of the array, that is **way 0**; it overwrites
  `+0x00/+0x08/+0x10/+0x11` and leaves the block pointer `+0x20` intact (T78.8);
- so after a failed first pass, way 0 contains the way inserted by the probe read, whose block is
  the **file** block at `0x1400000` (the `aliasControlHex` bytes, not `primeHex`). The next pass,
  even at the right distance, installs an alias that returns `aliasControlHex`: the verdict is `original`,
  indistinguishable from a short miss.

Consequence: a plan that probed within the same attempt **would climb after a hit**
and overshoot the array. That is why planning is per attempt (each attempt reopens the
candidate, so a fresh array and clean ways), not per pass. Restoring way 0 would require
a successful read to promote it to MRU, which the module does not show; do not retry without that proof.

### 5.2 Reading `N` in the counters

`c3`/`counter[0]`/`counter[6]` measure region A and the buffer manager, `c5` is an **accounted**
free peak (sum of chunks), not a page. Region B has no counter
(T74.11, T75.6). The twin runs of bench N have identical counters to the block
between a hit and a miss (A9/A10).

### 5.3 Deriving the aim from the pin cost

`0x2340 = 0x1B30 + 0x800 + 0x10` is a numerical coincidence: the first term is a
sum of accounted chunks, the second a message size. `deriveMarkerOffset` remains
as fallback, but the plan never uses it.

---

## 6. What remains dangerous despite the floor

Two families survive, and it must be said clearly:

1. **Chunk theft in the slab.** The floor assumes the buffer is the chunk
   *after* the guards' chunks. If a background request takes a `0x330` chunk
   between the guards and the trigger, the buffer moves up one chunk and `d` equals `aim - 0x330`:
   the floor aim overshoots by `0x330`. Never observed as a hit (T76.7 classifies it as
   "candidate for isolated misses"), but not excluded.
2. **The array's chunk (`k`).** If the array does not start its slab (another
   storage filled chunks before it), `d` grows by `0x600` per chunk. The plan is
   then **safe** (the aim falls short, verified in the simulator) but **sterile**: no
   rung hits. This is bench G3 of the backlog (open 0 to 7 auxiliary storages before
   the candidate).

The plan therefore turns the open question "what is the geometry?" into a measurable question
"is the run the one I am targeting?": a short miss is information (the
run is larger), never damage.

---

## 7. The bench to launch, and what must have been answered before

Answers to the six questions of `EXPERIMENT-PREFLIGHT.md` for arming the plan:

1. **Which gate can see this knob?** `shape` (the lent guards are
   `throughRoles`, they must start before the trigger and end after), `margin`
   (guard1 = slot 11, always a guard), `no-abort` (a guard that finishes too early
   under-doses: that is a rejection, not damage), `pre-release`, `pin-window`, `paths`,
   `reserved = 59`. No gate sees the aim: the readback sees it.
2. **Does the gate require what the knob removes?** No: the lent slots stay
   launched (`spare` `0x800` of one byte) or become guards that last longer
   than the trigger, which is exactly what `shape` asks of `throughRoles`.
3. **Is the observable produced before the gate?** The verdict comes after the 7 steps,
   so it survives nothing: that is why it is also written in `ATTEMPT STATE`
   (`shot=` settings line, `formatShotRung` at the start of the attempt).
4. **What is the reference?** The `0x2340` rate of the same boot (campaign N: 15/18,
   83%), not a rate from another boot.
5. **Can the arm fail at setup?** The 5 guards/`0x1000` rung (one lent slot)
   is the first step; the 7 guards/`0x340` rung (three lent slots) is the second.
   `validateGuardPlan` and `buildPlans` refuse an impossible composition before the run.
6. **What is the expected failure mode?** Reading table:

| log | reading | next |
|---|---|---|
| `Safe shot 1/2: run 3 · 7 guards … aim 0x340` then `readback=aliased` | the model places the dose under the run | the floor is validated; switch production to it |
| `readback=original miss=total` | the run is not 3: the shot is short | the next rung targets run 2; nothing broken |
| `readback=displaced` or `unavailable` + stop | the shot crossed | model wrong on this build: reboot, do not retry |
| rejected waves (`shape`, `no-abort`) | the lent guards do not hold the window | replay the delays (tighter dose), not the aim |

Arming (one line): `SHOT_PLAN_MODE = "safe"` in `src/core/config.mjs`. The plan
resolves the dose, aim and payload per attempt; reading the settings displays
`shot=safe` and `formatShotRung` names the rung.

---

## 8. What data is missing

- **No console run** with the plan: the 5 and 7 guards, the lent path slots and the
  `0x1000` payload are validated by the model and host tests, not by hardware.
- **`k` (array chunk)**: `k = 0` rests on two measurements. Bench G3 would settle it.
- **The page thief of the flip** remains unidentified. Testable hypothesis: the 4 fragments
  exactly saturate two class 54 slabs (`0x800`, 2 chunks per page), so any
  background `0x800` request carves a fresh page, and the buddy serves it at the head, so
  in the freed run. A wave with three fragments (one partial slab live) should then
  remove the flip. It is an A/B at fixed aim, with no dose change.
- **`ALIAS_READBACK_SLOTS = 1` renders `STOP_ON_DISPLACED_READBACK` inert**: `displaced`
  requires that a slot > 0 moves, so at least two primed slots. A production run with
  `ALIAS_READBACK_SLOTS = 2` makes the guard effective for one more 16 KiB block. To
  settle on the next boot, at the same time as the effect on discovery yield
  (backlog D3).

---

## 9. References

- [`FS-S2-ALLOCATOR-REPORT.md`](../FS-S2-ALLOCATOR-REPORT.md): allocator, classes, slabs, formula.
- [`BENCH-N-VALIDATION.md`](BENCH-N-VALIDATION.md): the 35 attempts that give `0x2340` and `0x1340`.
- [`SHORT-SHOT-PLAN.md`](SHORT-SHOT-PLAN.md): the short shot, of which this plan is the conditioned version.
- [`FINDINGS.md`](../FINDINGS.md): follow-up facts.
- the RE notes index, claims `T74.*`, `T76.*`, `T77.*`, `T78.*`.
- `tools/heap-sim.mjs`, `tools/test-heap-placement.mjs`, `tools/test-shot-plan.mjs`.
