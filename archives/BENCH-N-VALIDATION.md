# Bench N: validate the placement formula with a passive ladder

Recipe as of 2026-12-05. It tests the formula from `S2-FS-ALLOCATOR.md`
(`d = N·0x1000 − 0xCC0`, T74) without touching the wave composition. The active
lever (fillers, control of N by in-flight renames) waits for the outcome of this bench: a
modified composition shifts `d` in an unknown way (arm without W10: 0/10), so no
active arm is readable until the formula is validated by a passive measurement.

## The question

Are there attempts where the true `d` equals `0x1340` (N = 2)? If so, three
consequences at once:

1. the formula moves from derived to verified on console;
2. the ~85% cap has a mechanism: N = 2 boots cannot hit
   the single aim `0x2340`;
3. `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]` becomes the deterministic deliverable,
   with no conditioning at all.

The readback is the only discriminator. The canary is not (flip regardless of
offset, 2026-11-30): read only the verdicts `aliased / original / displaced`.

## Why alternation is enough

The marker is resolved per attempt from the schedule (`resolveMarkerOffset`), and the
schedule takes precedence over the marker derived from the pin. Every odd attempt targets `0x2340`,
every even one targets `0x1340`, on the same wave, the same pin, the same boot: the aim is the
only delta. A landing at `0x1340` read as `aliased` cannot be a false positive of the
2nd aim on an N = 3 boot: the prefix would land `0x1000` below the array, in the free
heap, and the readback would return `original`.

## Values to set in `src/core/config.mjs`

Four values, all documented in the file for this use case. Revert after
the campaign; per-boot revert not needed: the values only affect the bench.

| key | bench value | production value | why |
|---|---|---|---|
| `MARKER_OFFSET_SCHEDULE` | `[0x2340, 0x1340]` | `[]` | the alternating ladder |
| `BENCH_STOP_AFTER` | `"alias"` | `"off"` | stop after the readback, neither address nor promotion |
| `BENCH_ATTEMPT_LIMIT` | `10` | `5` | five attempts per aim and per boot |
| `READBACK_FAILURE_ABORT_ATTEMPTS` | `0` | `3` | otherwise an N = 2 boot stops on its first two misses of `0x2340` before `0x1340` fires even once |

`CONTROL_ATTEMPT` stays `0`. Setting it to 1 would stop the run at the first miss of
`0x2340`, that is, exactly on the N = 2 boots the bench is looking for.

Everything else remains production: warmup `[0]`, floors, drain off, empty
conditioning. Then `npm run build`.

## Procedure

1. Hard reboot (15 s on the button) before each bench boot. Never a normal reboot
   after a run: a clean shutdown can flush a dirty entry.
2. No probe or `heap-*` example before the bench: any read that saturates the pool
   enlarges it for good and shifts the baseline (measured 2026-12-03).
3. Start the run, keep the full log.
4. Hard reboot, repeat. N = 2 is a boot state: a session can see it only
   once; the multi-boot campaign answers.
5. Revert the four values after the campaign.

Budget: ten attempts in alias mode, within the ~60 s of console time of the December
benches.

## Reading table (set before the run)

| observation on a boot | reading | follow-up |
|---|---|---|
| `0x2340` aliased, `0x1340` original | normal N = 3 boot | nothing to conclude alone; accumulate boots |
| at least one attempt `0x2340` original then `0x1340` aliased | **N = 2 confirmed** | formula validated, cap explained; enable the two-aim schedule in production; the fillers knob becomes the next step (actively bring N back into the zone) |
| both miss everywhere, canary intact, clean `miss=total` | user-type dead state | not a refutation (the ingredient is invisible from the payload); `heap-sampler` + c5, reboot |
| `0x1340` aliased on a boot where `0x2340` also aliases | did the true `d` move between the two attempts, or does the verdict measure a residue | first look at the line `Candidate cache readback passed on a fresh storage` from the previous attempt: if it is there, the previous alias was indeed removed and the hit is a geometry event. Then the next `0x2340` attempt settles it: miss = `d` stayed at `0x1340`, hit = the flip was transient |
| `displaced at slot k` on an aim | landing in the array, shifted by `k × 0x90` | direct measurement of the boot geometry; record the slot and the aim |
| trigger `0x2eea02` or negative margins | dead window on this boot | the boot measures nothing; hard reboot, it does not count |

A boot where `0x2340` aliases 5/5 and `0x1340` returns `original` 5/5 is a clean witness:
it bounds the false-positive rate of the second aim at zero on this sample; that is data,
not a failure.

## Safety

Both aims are in the safe zone `[0x800, 0x2340]`, exercised by the nine-aim
method. Concretely:

- a miss of `0x1340` on an N = 3 boot lands `0x1000` below the array, in the free
  heap, an area traversed without incident by all the low aims of the corpus;
- a miss of `0x2340` on an N = 2 boot lands above the array, in the residual pages
  of the buddy split; that is the reading of user failures at this aim
  (clean misses, never a crash), and the dirty-header guard of 2026-12-01 covers the
  cleanup path on miss.

Each attempt must end `Cleanup ... 17/17` and the run `STATE IS SAFE TO RESTART`.
If a `STATE IS UNSAFE` line appears: hard reboot immediately, the boot does not count.

## What is recorded

Per boot: log name, verdict of each attempt (aim × readback), margin of the
first accepted copy wave, `c5` of the first step line, `state` before alias. Entries in
`FINDINGS.md` come only after the campaign: a single "N = 2 confirmed" reading is enough to
validate; silent boots (clean N = 3) are recorded only by their count.

## Follow-ups depending on the outcome

- **N = 2 observed**: production moves to the schedule `[0x2340, 0x1340]`; the fillers
  bench (`WORKER_ROLES_SCHEDULE`) becomes the next step for states outside
  coverage (N = 1 gives `d = 0x340`, below the safe floor; N = 4 gives `0x3340`,
  out of range).
- **Never N = 2** on at least five boots, some of which cleanly miss `0x2340`:
  the formula remains a hypothesis, the cap has another cause, the schedule is not
  wired in.
- **Everything misses everywhere**: return to c5 / `heap-sampler` diagnosis; placement
  is secondary on those states.

---

## Run 1: `logs/20261205-102531-297Z.log` (2026-12-05)

Healthy boot, ten attempts, 91 waves, zero crash, ten cleanups 17/17, triggers all
`0x2eec02`, `STATE IS SAFE TO RESTART`. The alternation is real: the four misses
of `0x1340` prove the even attempts did target the second aim.

| attempt | aim | opening profile | readback |
|---|---|---|---|
| 1 | 0x2340 | cold (zero priming, state 0x0) | aliased |
| 2, 4, 6, 8 | 0x1340 | low (0x44000→0x2c000→0x4000) | original ×4 |
| 3 | 0x2340 | low (0x44000→0x2c000→0x4000) | aliased |
| 5, 7, 9 | 0x2340 | high (0x48000→0x30000→0x8000) | aliased ×3 |
| 10 | 0x1340 | high (0x48000→0x30000→0x8000) | **aliased** |

Summary: `0x2340` 5/5, `0x1340` 1/5, `displaced` 0.

**Attempt 10 is the event the bench was looking for**, and the "contradiction" row
of the table dissolved under examination:

- the bytes are canonical (`5000…d0465528…`, slot 0): this is the real rewrite of
  entry key 0 by the attempt 10 copy, not a fluke content;
- the residue from attempt 9 is eliminated: its cleanup carries `Candidate cache readback
  passed on a fresh storage`, and that line exists only if the readback on fresh storage
  returns `original` after invalidation. Only the attempt 10 copy could recreate the alias;
- attempts 9 and 10 have counter profiles identical to the block
  (`0x48000→0x30000→0x8000`, same c5, same pages): the switch is invisible
  from all readable counters. It lives in region B, which neither c3 nor c5
  measure;
- the observed shift is exactly one page (`0x1000`), the granularity of the page
  model. No chunk shift (`0x330`) has ever appeared.

Conceptual consequence: **`d` is not a constant per boot, it is per
attempt**. Two twin attempts 11 seconds apart lived at `0x2340` then
`0x1340`. The ~85% cap therefore reads as "the N = 2 state occurs on some
attempts", not "some boots are N = 2"; the two-aim schedule deliverable remains
the right one, and attempt 10 is its first direct proof.

What run 1 does not prove alone: a single event, a single boot, and the discriminator
did not fire (the hit fell on the last attempt of the run, the `0x2340` twin
never ran). Config adjusted for run 2: `BENCH_ATTEMPT_LIMIT = 12` so that any
`0x1340` hit at an even rank is followed by its `0x2340` twin in the same run, and
`RUN_INTENT` fixed (run 1 printed a stale production label at the top of the log).

Reading the twin in run 2: after a `0x1340` hit, the next `0x2340` attempt
that **misses** says that `d` stayed switched (the state persists); a **hit** says
the flip was transient. In both cases the page model wins (the only shift ever
observed is `0x1000`); it is the state dynamics that is being measured, not just its existence.

To accumulate over several boots: the flip frequency, and whether `0x1340` hits stay
in the high profile or spread across both profiles (run 1: the single hit is at the top,
but one point does not make a correlation).

---

## Run 2: `logs/20261205-103210-112Z.log` (2026-12-05)

High-pool boot (`start=0xac000` cold then `0x8c000` stable, `before-alias=0x30000`),
the December sleep regime. Twelve attempts, 110 waves, zero crash, twelve
cleanups 17/17, all triggers nominal.

| attempt | aim | verdict |
|---|---|---|
| 1, 5, 7, 9 | 0x2340 | aliased ×4 |
| 3, 11 | 0x2340 | **original ×2** (clean, isolated misses) |
| 2, 4, 6, 8, 10, 12 | 0x1340 | original ×6, zero hits |

Summary: `0x2340` 4/7, `0x1340` 0/6, `displaced` 0.

Three readings:

1. **No second `0x1340` hit.** The `d = 0x1340` state did not show on this boot,
   or not during an even attempt.
2. **The calibrated aim also misses, in isolation** (A3 between A1 and A5 which hit; A11
   after A9 which hits), with counters identical to the block to its neighbors
   (`0x70000→0x58000→0x30000`). The calibrated aim's false miss is therefore also
   counter-invisible.
3. **The excursion visibly does not survive the next attempt**: after the A3 miss,
   A4 aimed at `0x1340` and missed; if `d` had been `0x1340` and persistent, A4 would have
   hit. Caveat on A11→A12: the regime changed between the two (the pool released
   ~10 blocks, `start` from `0x8c000` to `0x64000`).

**Cumulative across the two runs**: `0x2340` 9/12 (75%, the corpus baseline), `0x1340` 1/10.
The run 1 hit now reads as a transient one-attempt excursion, caught by alternation
coincidence.

## Run 3: `logs/20261205-103740-358Z.log` (2026-12-05, pairs)

Schedule `[0x2340, 0x2340, 0x1340, 0x1340]`, twelve attempts, healthy boot, zero crash,
twelve cleanups 17/17.

| pair | aim | verdict |
|---|---|---|
| 1, 3 | 0x2340 | HH, HH (no aggregated miss) |
| 2, 4 | 0x1340 | MM, MM (no back-to-back) |

Summary: `0x2340` 6/6, `0x1340` 0/6, `displaced` 0. This boot produced no
excursion during a probed attempt.

## Campaign summary after three runs

Cumulative: `0x2340` 15/18 (83%, corpus baseline; the three misses, A3 and A11 of
run 2, are isolated between hits), `0x1340` 1/17 (~6%, the run 1 hit),
`displaced` 0 across 35 attempts.

What the three runs establish:

1. **the page model is the only survivor**: the only shift ever observed is
   exactly one page (`0x1000`), with canonical bytes and residue eliminated; no
   chunk shift, no `displaced`, no off-grid hit in 35 attempts;
2. **`d` is per attempt** (run 1, attempts 9/10 twins to the counter) and
   **the excursion is rare**: one event in 35 attempts;
3. **no persistent state has ever been observed**: zero aggregated miss, zero
   `0x1340` back-to-back. The "misses always isolated" row of the run 3 table is
   the one the data fills.

Production consequence on this console: the deliverable remains **fixed aim + retry**
(an isolated miss is corrected by the next attempt, a 75-85% behavior already known from
the corpus). The two-aim schedule is not justified here: its second aim hits ~6%, it would
slow the retry more than it covers. The question that remains open, a `d` durably
shifted on **user consoles with a clean failure**, cannot be settled from the dev
console: that is where this bench must be deployed to be decisive. Chasing a second
`0x1340` hit on the dev console to obtain its twin would cost ~twenty boots at 6% per
probed attempt: bad ratio.
