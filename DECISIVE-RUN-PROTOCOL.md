# Protocol for the decisive run: decompose the miss before investing in pillar D

> **Note of 2026-12-14.** The one-line diff (`SWEEP_MAX_F = 6`) prescribed here was never
> applied (WAVE-32); the targeted file, `examples/probe-solver.mjs`, lives on the branch
> `experiments/solanum-port-attempt` (formerly `test/determinism`), where `SWEEP_MAX_F` equals `0`; the current
> path is the burst ladder (`BURST_PAGE_SCHEDULE`, PLACE-45/46).

`RUN-DECISIF-01` · 2026-12-11 · protocol, implements §14 of
[`DETERMINISTIC-GROOMING-SOLUTION.md`](DETERMINISTIC-GROOMING-SOLUTION.md). This document does not touch
the console by itself: the sweep only starts on explicit operator request (repository rule),
and the diff below is applied at the time of the run, not before.

## What the run measures

A single instrumented sweep answers the question that orders everything else: what is the
decomposition of the miss? Per attempt, the log already carries everything: parked by role (`guards=x/y`,
`drainers=x/y`), doneUs by role, dose charge, adjacency verdict (`geometry=`), readback. The
number to produce is **p_attempt**, the share of attempts that simultaneously gather full parking + compliant dose + proven geometry. It is this that decides whether the retry economy converges
(pillar E: p = 1/8 measured gives ~74% over 10 attempts; p ≈ 1/2 gives ~98% over 6).

```mermaid
graph TB
    R["Decisive run<br/>7 attempts climb f=0..6, 3 boots"] --> V1{"short parking dominant?"}
    V1 -->|yes| W["Warm-up §12<br/>parking-only wave ~35 ms"]
    V1 -->|no| V2{"dose off-law dominant?"}
    V2 -->|yes| D2["Native dose gate D2<br/>precompiled frames"]
    V2 -->|no| D3["All green + original<br/>→ placement residual<br/>→ D3 multi-target + address oracle"]
```

## The diff, applied at the time of the run

A single change in `examples/probe-solver.mjs`, nothing else:

```js
const SWEEP_MAX_F = 6;            /* was 0: the sweep climbs f = 0..6 */
```

`SWEEP_ATTEMPTS_PER_F` stays 1 (seven attempts per run, not fourteen: each launch carries
ALLOC-58's crash risk) and `SWEEP_PARKING_RETRIES` stays 0 (a short parking moves to the next f, it
does not replay). The four armed drainers cover exactly `DRAIN_MAX_F = 6`
(`examples/probe-solver-f.mjs`), so f = 6 is the maximal composition: commit + 3 longs + 1 short + 2 guards + trigger, seven handlers, in the pool of twelve.

The direction is the climb 0→6 because that is what the loop does without another change
(`fTry = floor(step / SWEEP_ATTEMPTS_PER_F)`). Two accepted consequences: the run ends on the
most expensive attempt (f = 6, P2 already ran it), and only f = 0 of the run is cold.

**No warm-up wave in this run.** The pattern "first line 0/N, second 5/N"
(ALLOC-59, ×3 runs) is one of the three verdicts to measure: including it from the start would deprive us of
the reading. No composition change, no additional freeze, `RUN_COMMIT` stays true.

## Run protocol

1. **Normalized boot** (pillar A): hard reboot, Civ menu idle for a few minutes (the smoking menu empties
   the arena, fronts 34/27/37, STATE-32; idle on the HOME menu also counts, STATE-35), options already
   patched by the LDN installer (`AutoSaveFrequency 0`, logs cut). Never across a persist boot
   (STATE-31: entry 371+).
2. **Three boots, one run per boot.** Runs of the same boot share state (ALLOC-51), so
   the statistical unit is the boot, not the run. A boot that crashes is not relaunched without a hard
   reboot (STATE-21): replace the boot, not the run.
3. **Accepted budget**: up to 7 attempts per run, of which each passing fire gate spends a copy
   (the seven segment requests of a trigger); a refused gate spends nothing (the path head is blanked, the kernel refuses). Crash exposure remains ~1/10 per boot (ALLOC-58) and
   run 15:56 died at teardown after fourteen attempts (crash named by PLACE-27, counted in the
   comment of `SWEEP_ATTEMPTS_PER_F`): plan for a fourth replacement boot.
4. **Stops that count as data**: a wave skipped by the wave gate (free below
   `WAVE_FREE_FLOOR_BYTES = 0x78000`, ALLOC-77) is a measurement row, not a protocol failure;
   a `corrupted` attempt (readback `changed`) aborts the sweep and ends the run; a hang ends the
   boot.

## The recording method

**Read only the `Sweeping f=` lines.** The final lines `Checking the dose` and
`Triggering the copy` repeat the last attempt (verified 41/41, WAVE-30 consequence 2): any
statistic taken on them measures the sweep config, not the attempts.

Per attempt, fill a row:

| attempt | f | parked | n read | n expected | geometry | readback | bucket |
|---|---|---|---|---|---|---|---|
| 1 | 0 | x/y | (charge + 0xA0) / 0x330 | f+7 (cold) | proven / refused / unread | original / … | P / D / G / X |
| 2 | 1 | … | … | f+9 (preceded) | … | … | … |
| … | … | … | … | … | … | … | … |
| 7 | 6 | … | … | 13 (cap, WAVE-30) | … | … | … |

The charge converts to chunks by the measured law `n = (charge + 0xA0) / 0x330` (ALLOC-72,
exact steps: n=7 → 0x15b0, n=9 → 0x1c10, n=13 → 0x28d0, jitter 0..0x150). The dose criterion
per attempt is the law `n = f+9` (preceded) or `f+7` (cold), **not** the fixed band
`GATE_BANDS = [0x1500, 0x2100]`: that band only covers n = 7..10, so a healthy f ≥ 2 mechanically reads
"off-band". It is the reading trap of the rising sweep, and it is known
(STATISTIQUES-VAGUES, measurement collision).

Each attempt goes into exactly one bucket:

| bucket | condition | what it says |
|---|---|---|
| **P** | parked < expected (guards left too early, fire gate refused) | the window did not hold the handlers: arrival race, server queue |
| **D** | parked full, but n outside the law above (±0x150) | the window held without taking the expected chunk count |
| **G** | parked full + n compliant + `geometry=proven` | everything visible is green; the readback settles it: `aliased` = hit, `original` = placement residual |
| **X** | wave skipped, `corrupted` abort, hang, crash | the run did not produce a judgeable attempt |

The verdict is read on the distribution of judgeable attempts (excluding X) of the three boots together:

- **P dominant** → the §12 warm-up wave is the first investment (cost ~35 ms per run).
- **D dominant** → dose gate D2 pays alone (precompiled frames, abort-guards already in place).
- **G dominant with original readback** → placement residual: D3 (the fork's 15 targets) and
  the address oracle (WAVE-29 follow-up: the victim descriptor and the guards page are read
  nowhere).

Three reading checks, without which the distribution lies:

- f = 0 of the run is the only cold attempt: its short dose (n = 7) is the law, not a signal;
- at f = 6 the level caps at n = 13 (15/16, WAVE-30): off-band by construction;
- attempts 2+ carve the predecessor's page (`release:unread`, 25/28 in
  COMPARAISON-GEOMETRIE-FORK): this is intended, their readback measures the landscape left by the
  predecessor, and the decomposition seeks the dominant mechanism, not a hit at attempt 4.

## The 7-copy diagnosis (2026-12-13)

Production writes the header in 7 steps, **one wave per step**: each copy has its release and its
pair of guards ([alias.mjs](../src/core/steps/alias.mjs)). The probe compresses the 7 steps into 7
`GetEntryType` in **a single trigger frame**, with one release and one pair of guards. The
corpus contains **no alias** for this shape: out of the 159 `Sweeping` lines that carry
`writes=e17`, none reads `readback=aliased`. Production aliases with its per-step shape
(`Cache alias installed · 7/7 steps · 12 total copy waves`, `alias=aliased`, logs `20261130-*`).

The diagnosis adds one tick before the sequence and one after each send. The `Sweeping` line
now carries:

```text
copyUs=<start>..<end> d=<delta1>,...,<delta7> doneUs=d0:...,g0:...,g1:...
```

Sends are synchronous, so the tick after a send is its completion. Two readings:

- `copyUs=...end` **before** `doneUs=g0/g1`: the 4 chunks covered the 7 copies. A
  `readback=original` is then not the shape, it is the dose or the placement.
- `copyUs=...end` **after** `doneUs=g0/g1`: the last copy leaves after the chunks are freed.
  The scratch changed chunk, the header keeps `0x42` at the zero positions, and `original` is the
  direct consequence. The shape is broken.

Expected order of magnitude: the guards hold ~2.0-2.3 ms (`doneUs` 4.4-4.9 ms), the 7 sends
take ~2.1-2.4 ms. The margin is on the order of 0.2 ms, so one boot can settle it.

The diagnosis run also carries the first cold attempt at f = 2 (WAVE-30). The long predrain is
turned back on (`FIRST_ATTEMPT_DRAINER = true`): it absorbs the 2 free chunks before the guards, so
the composition is T = 6 and the guards must hold 4 chunks. The parking verdict now counts only
the guards; the drainer is stock f, freed before the copy by construction. One boot = one run: on
the second run of the same boot, f = 0 and the predrain over-absorbs.

```text
drainers=1/0 guards=2/2 parked=2/3 charges=0x1c10 ... copyUs=... doneUs=d0:...,g0:...,g1:...
```

`parked=2/3` is the raw count, drainer included; `geometry=` now judges only `guards=2/2`. If
the guards park and `charges=0x1c10` (n = 9), the predrain absorbed exactly f = 2. If
`charges=0x1680` (n = 7), it over-absorbed or f < 2. If the shape is good and the readback
`original` with n = 9, the suspect is placement, not the dose.

If the end exceeds the guards' `doneUs`, stop the dose sweep and move to the production shape:
one copy per wave, release and guards per segment. The cost is 7× the wave (~0.2-0.3 s), not 7× the
build (~10 s).

## What the run cannot say

- A G-original verdict **does not say where the victim is**, only that the visible mechanism is
  innocent. The address oracle remains the open link (PLACE-24: four proven attempts, four
  misses).
- Three boots give a first reading, not a statistic: if the three agree, the decision is made;
  if they contradict each other, extend before concluding.
- A possible hit (`readback=aliased`) short-circuits everything: the decomposition becomes secondary and
  the hit is recorded first.

## After the run

1. Record: each fact that changes a decision becomes an entry in `findings/` (domain
   `wave.md` for the decomposition, `placement.md` if the verdict is G). The raw record stays in
   `logs/`, the narrative does not go into the findings.
2. Apply the verdict: P → warm-up §12 (SOLUTION-GROOMING §12); D → gate D2 (same §3-D2,
   gadgets verified WAVE-21); G → D3 and the address oracle (COMPARAISON-GEOMETRIE-FORK, section
   "what would need to be ported").
3. This document has then done its job and joins [`archives/`](archives/) with its record as an
   appendix.

Run command (explicit request only, repository rules):

```sh
npm run send -- --entry examples/probe-solver.mjs <console-ip>
```

The relay can run before, it only listens on the PC:

```sh
npm run relay
```
