# Experiment: the returned fraction (class 51 population between two passes)

`EXP-POP-01` · 2026-12-10 · spec then results of 2026-12-10

Follow-up to [`HANDOFF-2026-12-10-STORM.md`](archives/HANDOFF-2026-12-10-STORM.md), open question 1:
why one pass drains class 51 and the next finds only a fraction of it. This document freezes what
reading the corpus already settles, the three explanations still in the running, and the three
experiments that separate them. It replaces no fact in [`findings/`](findings/); what comes out of
here will go into `ALLOC-61` and following.

## The fact to explain

Log [`20261210-121715-803Z`](../logs/20261210-121715-803Z.log), unfrozen run, chained boot:

```text
pass 1   budget = (0x172330 - 0x7e000) / 0x1C48 = 138 lights
          window start=0x172330 lights=138 cached=138 between=0 no-front floor end=0x7e890
closes    closed 138 lights, returned=0x0 ... expected=0xf3ed0, settle=0xf3a80
pass 2   open 58 delta=0x9b00 -- carved a fresh page
          window start=0x172330 lights=59 cached=58 between=0 front@58 end=0x1021b0
```

Pass 1 consumes 138 lights served "cached", stops at its floor without a front. The closes return
the full cost to the counter. Pass 2 finds only 58 served before carving a page. **80 of the
138 returns are not servable at the start of pass 2.** It is this hole, and only this hole, that the
handoff's disposable session was to explain.

## What reading the report already settles

### A returned chunk is always worth `0x600`

Class 51: stride `0x600`, 3 pages per slab, 8 chunks per slab
([`RAPPORT-ALLOCATEUR-FS-S2`](FS-S2-ALLOCATOR-REPORT.md) §2.1). The class allocator has four
free exits (§2.3):

| slab state at close time | memory effect | counter `c5` effect |
|---|---|---|
| full slab, freed | slab reinserted at the head, chunk pushed | `+0x600` |
| partial slab | chunk pushed onto the cursor, slab unmoved | `+0x600` |
| `used` drops to 0 | 3 pages returned to the buddy | `+0x3000` = 8 × `0x600` |
| slab never reached | nothing | nothing |

So a dissolved slab and eight chunks returned to the free list are **identical at the counter**. Point 5
of the handoff is proven, not merely observed. And there is no contradiction with its point 4: a
light is not a chunk. `4 × 0x600 + 0x330 + 0x18 = 0x1B48` (the T78 decomposition of `0x1B30`), and
`0x1C48` is that cost plus the open transient. The 442 closes return `0x1C3F` per light, or the
full cost. That was my reading error, not an inconsistency in the handoff.

### cmd 1009 is an interval peak, not a level

`cmd 1009 = GetAndClearMemoryReportInfo`: the counters are reset to zero on each read, and each
value is the peak since the previous call
([`findings/allocator`](findings/allocator.md), "The payload counters have a name"). The meaning is the
minimum: an open lowers the free value, and the `before/after` delta measures its cost. If the field were a
maximum, all open deltas would be zero and the `cached` / `front` classification would not work.

Direct consequence: **a sample returns the minimum of the interval elapsed since the previous
sample.** A rise that happens after a sample is invisible to that sample and appears only in the
next one. So:

- "the closes return but delayed by ~400-500 ms" (point 4 of the handoff) and "the counter has an
  interval delay" produce **exactly the same trace** with the current instrumentation;
- the 3 s floor (`CLOSE_SETTLE_FLOOR_MS`) was added to "let the class settle", on the
  strength of a counter that cannot distinguish the two causes. Its justification is not established.

This is the first thing to measure, and it comes before any disposable session.

### `c3` is not the FS heap

`c3 = buffer_manager_peak_free_size`, region A, `0x4000` pages, total `0x1f48000 = 2002` pages
(`c9`). `0x1D24000` = 29 MiB live very well in this 31 MiB pool. The handoff's argument ("30 MiB do not
fit in 6 MiB of FS heap") compares two different pools: `c5` is the 6 MiB `expHeap`,
`c3` is the buffer manager. A rise in `c3` means the minimum of each interval is looser,
so region A is not working during our runs. There is no mystery to solve, and `c3`
is not a level oracle, for the same reason as `c7` (ALLOC-33).

## The three explanations of the fraction

| # | explanation | what it predicts on pass 2 | the lever that tests it |
|---|---|---|---|
| H1 | slab purity: our chunks return only into the slabs that a game chunk keeps alive | the fraction is stable for a given interleaving, and varies continuously from one boot to the next | disposable session, or arena dedicated to the hold |
| H2 | class return in batches, slower than the counter | the fraction rises with the wait between passes | settle in series |
| H3 | game concurrency: the faucet takes the LIFO head between our closes and our opens | the fraction rises with the game frozen, and the counter sees nothing (alloc and free cancel out) | `PAUSE_GAME_THREADS` |

H3 has a measured supplier and a mechanism: ~74 lights/s of sustained faucet (ALLOC-53), deposits
from the unpausable thread at 20-50 chunks/s (ALLOC-39/42), and, in the Load window, the coh icons that
open a fresh IVFC stack per read and return it ~1 s later (ALLOC-49, ALLOC-60). A game free in a
full slab reinserts the slab **at the head** of the class list (§2.3): our next open
gets it before our own returns. That is exactly the shape of the ALLOC-59 treadmill.

## Experiment 1: the landing curve

**Question**: does the return of a close reach the counter during the close, or only after a
delay? **Where**: `closePassAndMeasure`, a curve that replaces the targeted poll. **Cost**: one run.

- after the closes, sample without target and without early exit at 0, 2, 5, 10, 20, 50, 100,
  200, 400, 1000 ms, and print each `free` plus the rise since `before`;
- the current line (`landed=poll N`) keeps its role, the curve sits alongside;
- a single measurement point: the first stop at the mini floor, 138 to 200 lights.

| result | reading | next |
|---|---|---|
| jump at 2-5 ms | the return is synchronous; the "delayed" narrative dies, and the 3 s floor with it | Exp 2 starts with the freeze |
| jump between 20 and 400 ms | the delay is real, with a duration readable to within 20 ms | the settle must exceed this time; Exp 2 sweeps above it |
| no jump before 1000 ms | the return is slower than everything tried | test 3 s and 5 s before concluding |

Invalidates the arm: `refused>0`, nonzero transport, or fewer than 20 lights in the pass.

## Experiment 2: the freeze × settle treadmill

**Question**: is the fraction the work of the faucet (H3) or the form of the class return (H1, H2)?
**Cost**: 5 runs per boot, two boots.

- the starting settle is the one the Exp 1 curve gives; if the curve is synchronous, the settle
  returns to 400 ms and the only variable is the freeze;
- two arms: game live, game frozen (`PAUSE_GAME_THREADS = true`);
- reading: `cached` of the first pass that has a front, and the total of spent passes. Three runs
  per arm, interleaved in the same boot when possible, so that session drift is not confused with
  the effect.

| result | reading | next |
|---|---|---|
| frozen crosses at 0-8, live at 50-90 | H3: the lever is the unpausable thread, not the free mode | Exp 3 closed, ALLOC-61 on the faucet |
| both at 50-90 | H1 or H2: the return form is the lever | Exp 3 |
| both at 0-8 | the crossing is reproducible | stop the knob work, move to the wave |

Invalidates the arm: pass 1 does not go to the floor, or the pass 2 front arrives after a `skip`
("the batch pass has not landed yet"), which is not a measurement.

## Experiment 3: the dedicated arena, conditionally

The handoff proposes to close in one block the session that carries the lights. I propose to **keep**
instead of returning, for a geometry reason.

The aim rests on "nothing free under P": the buddy chooses the smallest adequate size, takes the
bottom of the block, and the remainder stays above. So successive allocations rise, and the slab of the
victim is carved at `P + 0x1000`. A teardown returns pages at arbitrary addresses, including
below P. The best-fit can then serve a recycled page lower down, the front is carved elsewhere, and
**the failure is silent**: the take always reads `0xc0` and the log always writes `VICTIM RECYCLED`,
because the recycled chunk address is deduced from the construction, never read.

The safe variant: a second arena that carries part of the hold. The hold eats and **keeps**: nothing
is returned under P, and the session doubles the cap of 499 objects (measured, the 500th fails with
`0xdbdabe02`), exceeded by ALLOC-80 (the population is free in chamber) and ALLOC-81 (twenty sessions = twenty independent reserves). If the class is pushed to zero and held at zero, the first light of the next pass
carves a page at the free head, and the geometry holds.

To check before coding: is the cap the binding term? At the mini start, the budget is
`(free − floor) / 0x1C48`; if it already exceeds 480 lights, it is the floor that stops the hold and
the dedicated arena buys nothing. The 13:17 log had `hold = 0` because free was below the keep,
so the hold does not bite on that boot: Exp 3 is tried only on a boot where the hold is positive.

## Preflight

1. **Which gate sees the knob?** The Exp 1 curve reads the counter directly, no wave gate is
   involved. Exp 2 reads `cached` and the front position, already in the `window` line.
2. **Does the gate require what the knob removes?** No: neither the settle nor the freeze changes a
   condition of `qualifyOverlap`.
3. **Does the observable survive failure?** The `window` line is written at the end of each pass, before
   the take; it survives a refusal and a failed take.
4. **Which reference, how many samples?** No reference from another boot: `fsp-srv` survives the
   game reboot. Three runs per arm, and the reference is pass 1 of the same chain.
5. **Can the arm fail at setup?** Exp 1 on a dead boot is invalid (`ENTRY_FREE_MIN`,
   `ENTRY_DRAIN` without front). Exp 2 on the freeze inherits the hang bet (~1/10) and the unpausable
   thread, which remains the suspect: a freeze that freezes only 14/15 is not the "frozen" arm.
6. **Expected failure mode**: the curve flat at 0 up to 1000 ms (very slow return), or a front at 138
   (the engine ate the counter), or a `front@0` without take (the geometry moved).

## Results (2026-12-10, session 2)

Five runs, three console boots. The three experiments were not all used: Exp 1 answered
from the first run, and Exp 3 replaced Exp 2 as the main arm.

### Exp 1, the landing curve: answered

On 144, 149, 198 and 442 lights (7 passes, 3 boots), the rise is at the second sample, at
**+2 ms**, and equals the full amount. The return is synchronous with the closes; the handoff's "400-500 ms
delay" is the `cmd 1009` interval. The 3 s floor has no measured basis anymore. Detail and proof: ALLOC-61.

### Exp 3, the disposable session: not a lever

`DISPOSABLE_WINDOW` in `examples/probe-solver.mjs`: two
arenas opened before the hold, pass 1 on arena 0, whole-session teardown on a
stop at the floor, pass 2 on arena 1.

| run | pass 1 | teardown returned / expected | pass 2 |
|---|---:|---|---:|
| 13:53 | 144 lights, floor | `0xfe5c0` / `0xfe880` | 38 lights then front |
| 13:54 | 198 lights, floor | `0x15da80` / `0x15dfb0` | 34 lights then front |
| 14:21 | 149 lights, floor | `0x107300` / `0x1075e8` | 149 lights, floor |
| 14:21 second | 163 lights, floor | `0x11fdc0` / `0x1201d8` | 163 lights, floor |
| 14:22 | 82 lights, floor | `0x90d80` / `0x90f10` | 82 lights, floor |

The return is complete in bytes and no page comes back each time, but the servability of the
return is not the same from one boot to the next: 74 to 83% loss on the two runs of the first
boot, 0% on the three of the second. Teardown is therefore not the lever of the crossing, and my
reading "2 out of 2, reproducible" was too strong. The crossing remains a lottery (4 out of 8
pipeline runs today). Detail: ALLOC-62.

### What the model becomes

```text
pass       budget B = (free - floor) / 0x1C48
closes     return the bytes; returned population = B, budget = B  -> the next pass stops at the floor
loss       chunks counted free and not servable  -> population < B  -> the pass crosses
```

Our own object-by-object closes are neutral (0 to 17% loss on the measured passes). The
whole teardown lost 74 to 83% on two runs and 0% on three others: the free mode does not
explain the crossing, the class 51 state that the boot gives decides. The crossing remains
observed 4 times out of 8 pipeline runs.

### The wave: the dose is exonerated

Three shots, three doses in the band, three `readback=original`, each time on a cleanly
recycled victim (`0xc0`, `0x10`). The miss is upstream of the dose; the two addresses that
decide the hit are read nowhere. Detail: WAVE-29.

### The next arm

An address oracle, before any other dose knob: locate the victim descriptor and
the guard page to distinguish a shifted placement from a shifted wave geometry. Without it,
every `readback=original` remains ambiguous, and `VICTIM RECYCLED at P+0x1000` remains a deduction.

### The repetition differential (2026-12-10, third campaign)

Five runs, two crossings, two waves, two misses. The best arrival of the day, an entry drain
that crosses at 18 lights and a hold that runs (241 + 128 objects, free brought back to the keep),
also misses.

```text
14:26:23  f=0 repeat 0  parked=2/2  dose=page  charges=0x1c10  free=-0xb0  readback=original
          f=0 repeat 1  parked=2/2  dose=page  charges=0x1c80  free=-0xb0  readback=original
14:25:41  f=0 repeat 0  parked=2/2  dose=page  charges=0x1610  free=-0xb0  readback=original
          f=0 repeat 1  parked=0/2  dose=chunks  charges=0xc20  free=-0xb0  readback=original
```

- **The level returns identically** (`free=-0xb0` four times): the hypothesis "the first attempt
  leaves the heap elsewhere" is not supported. At the level the counter looks at, the geometry
  repeats.
- **A repetition buys nothing**: either the failure repeats identically (14:26:23), or it is the
  parking that breaks on the second pass (14:25:41, `parked=0/2`, no page charged).
- **Clean f = 0 fails anyway**, with the hold biting and full parking. The f-axis work stops there for now.

### The remaining hypothesis: two adjacencies, both LIFO

The aim asks two things in sequence:

```text
(a) the class 51 slab of the victim is the page just above P
(b) the guard page is P, returned by the release
```

Both are bets on the buddy list head (smallest adequate size, then the head, which is LIFO). But
the pipeline measures and drives a **class** free value, not page lists: the keep of `0x1e1000` is
for the most part chunks in slabs, not a page-native free range. So nothing establishes that the
class 51 carve takes the page above P: a 3-page block free elsewhere comes first, and the
remainder above P is taken only if there is none.

This is a reading to verify, not a fact: it explains why clean f = 0 misses, and it moves
the problem from the f axis to page order. If it holds, the question "how to fix f = 0"
becomes "how to force the adjacency P / victim slab", and that is a change of free discipline, not a composition knob.

## What remains out of reach

- **The victim chunk address** is not read. As long as it is not, a placement miss
  triggered by a carve shift is invisible. That is what forbids Exp 3 in its teardown form.
- **`c3`**: the field name is known, its handler is not. ALLOC-33 remains open, but it is no longer an
  unknown of the population model.
- **The exact number of class 51 chunks per light**: the T78 decomposition (`4 × 0x600 + 0x330`) is
  consistent with the measured costs, not proven. It blocks none of the three experiments, which
  count in lights.

## Journal

| run | boot | arm | pass 1 | pass 2 | verdict |
|---|---|---|---|---|---|
| | | | | | |
