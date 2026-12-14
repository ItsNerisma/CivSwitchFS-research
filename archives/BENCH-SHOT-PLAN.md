# Bench B: dose at the floor (run 3 at `0x1000`)

Status: **first run done (2026-12-05 19:02), zero valid attempts**, the wave is rejected
before any shot. Diagnosis read in `logs/20261205-180215-861Z.log`, fixes applied,
re-armed. The run is done only on explicit request (`npm run send -- <ip>`). This bench
measures a **frequency**, not a distance: ten attempts on the same rung.

---

## Run 8: the ladder with two shorts, validated on console (2026-12-05 21:40)

`logs/20261205-204003-360Z.log`, fresh boot after hard reboot, arming: `SHOT_PLAN_MODE =
"ladder"`, `BENCH_STOP_AFTER = "alias"`, `BENCH_ATTEMPT_LIMIT = 6` (two probes plus four
shots), `LADDER_CONFIRM_SHORTS = 2`, everything else at production values.

```text
att  rung    aim       readback        confirmations  canary  decision
 1   0x670   run 2     original/total  1/2            0/8     hold, the rung does not climb
 2   0x670   run 2     original/total  2/2            0/7     climb
 3   0x1670  run 3     ALIASED         hit            0/7     stay
 4   0x1670  run 3     ALIASED         hit            0/7     stay
 5   0x1670  run 3     ALIASED         hit            0/8     stay
 6   0x1670  run 3     ALIASED         hit            0/7     end of budget

aliased=4 · original=2 · displaced=0 · rate=66.7% (4/6) · 54 waves · 30 s
six cleanups 17/17 · STATE IS SAFE TO RESTART
```

What this run settles, and what was missing from run 7:

- **Holding the two shorts works in real conditions.** Attempt 1 prints
  `(1/2 confirmations): the rung stays until the short repeats` and the run stays at `0x670`.
  In run 7, a single short was enough to fire `0x2670` into a heap that had returned to `N=3`.
- **The `0x1670` rung accumulates 11 aliases over 12 attempts** with runs 6 and 7.
- **The four winning shots are in the same heap zone** (`start` from `0x3c000` to
  `0x48000`), so the rule did not have to absorb an excursion here. A boot that misses `0x1670`
  cleanly remains the case to provoke to see confirmation cost an attempt.
- **Rung 3 (`0x2670`) did not fire**: a hit does not climb. The crossing path
  remains covered by run 7, canary at `7/7` on `readfail=7`.

Log setting fixed along the way: `formatRunContext` only knew `safe`, so a `ladder` plan
displayed `shot=off`. The settings line now carries
`shot=ladder · confirm-shorts=2 · rung climbs on a proven short`.

---

## Run 1: what happened (and what it taught)

One attempt, five copy waves, **all rejected** before the shot:

```text
gate=transport,shape,no-abort,tails,paths   changed=frag2   pre=0x6e0   trigger=0x2eec02
overlap missing: frag2=5 · non-202 path replies: guard0/0xffffffff=5
```

Three causes, all in the **wave composition**, none in the heap model:

1. **`frag2` (slot 4) cannot be a guard for the simplest reason: its handle
   is a clone of the *root*, not of the save.** `roleHandles[4] = rootClones[2]`
   (setup); guards fire on `saveClones[2..5]`. The rename of a borrowed guard therefore goes
   to the wrong mount and the kernel refuses it (`transport`), which puts
   `guardLaunched` at fault and cascades `paths`, `shape` and `no-abort`.
2. **`tails` read `[2,3,4,5]` hardcoded**: a path slot lent to the guard replies `0x202`
   (rename) and not `0x00320002` (path fragment), so the gate fails by construction.
3. **`throughRoles` listed `frag0..frag3` hardcoded**: `frag2` remained a crossing role
   whose span was required, while the slot had become a guard.

Fixes applied: `tails` and the role lists are now derived from
`FRAGMENT_ROLES` + `SPARE_PATH_ROLES`; save clones go from 6 to
`6 + borrowed guards` and the lent slot receives its own; the diagnostic line gains
`send failures: role/0xcode` and lists the roles that actually replied, instead of the
fixed list `filler0/filler1/guard0/guard1`; and the plan no longer reads the absence of a readback
as damage (it was the "hard reboot" displayed while the copy had never taken place).

## Run 2: the result (2026-12-05 19:10, `logs/20261205-181057-370Z.log`)

```text
DIRECT ALIAS SUMMARY: aliased=0 original=10 displaced=0 uncertain=0 no-readback=0 rate=0.0% (0/10)
WAVES: attempts=10 · setup=19 · copies=73 · total=92 · 9.2 per attempt
Cleanup complete (handlesClosed=18/18)
STATE IS SAFE TO RESTART - Relaunch the game normally; no hard reboot needed.
```

**The composition is fixed**: 70 copy steps out of 70 accepted on the first wave (7/7 at
each attempt, three more waves total), `transport=0`, `missing=0`, the dedicated clone closed
(`18/18`). The borrowed guard therefore does send its rename and holds its chunks.

**The shot is harmless and reproducible**: 10/10 `readback=original · miss=total`, never
`displaced`, canary 0/7 or 0/8, `readfail=0`, clean restart. The array was never
touched, while the heap state varied a lot from one attempt to the next (`start`
`0x8000 → 0x48000`, `pages: candidate=-4p` then `-24p`).

**The announced floor is wrong**: `miss=total` at `aim=0x1000` means `d ≥ 0x1012`, so the
dose of 10 chunks did not carve the expected page. With 6 chunks, `d = 0x1CD0` is measured (bench
A, 5/6); 10 chunks would give `0x1000`. The gap says that **at most 8 chunks were counted**:
at least one of the two new guards (slot 7 or slot 4) brings nothing. Another possible reading:
the 10 chunks are indeed allocated but **in already open slab pages**, so the dose
carves no page and `d = 0x3000`.

A shot under the array is **invisible**: the two readings cannot be separated with a
miss, and the only measurement of `d` (hit or band) destroys the array. Do not raise the dose at fixed
aim: 6 guards would give `0x9A0 < 0x1000`, hence a `cross`.

## Run 7: robustness over 10 attempts (2026-12-05 20:35, `logs/20261205-193558-837Z.log`)

```text
att  rung    alias      canary  rf  reading
 1  0x670    original   0/7     0   proven short (1st probe)
 2  0x1670   ALIASED    0/7     0   hit
 3  0x1670   ALIASED    0/7     0   hit
 4  0x1670   ALIASED    0/7     0   hit
 5  0x1670   ALIASED    0/7     0   hit
 6  0x1670   original   0/7     0   short → the distance GREW (N=4), the ladder climbs
 7  0x2670   original   7/7     7   CROSSING → the run stops by itself

aliased=4 · original=3 · displaced=0 · rate=57.1% (4/7) · WAVES: 7 attempts · 63 waves
```

**4 consecutive hits at `0x1670`** (7/7 cumulative with run 6). The law is solid; it is the
**layout that is not**: it moved twice in seven attempts, once upward (`N=4`, attempt 6) and
once downward (back to `N=3` from attempt 7).

**The canary guard spoke for the first time in real conditions**: attempt 7 displayed
`miss=total`, a clean miss according to the readback, but `canary=7/7` and `readfail=7`. The plan
refused to climb a rung and stopped the run. Without it, the next rung would have fired even longer
on an already destroyed array.

**The hole revealed**: the proof of a rung dates from the previous attempt, and the `N=4` excursion only
lasted one attempt. Fixed by `LADDER_CONFIRM_SHORTS = 2`: a rung climbs only after **two**
consecutive shorts. Replayed on this log, the rule would have given: `0x670` short (1/2) → `0x670`
short (2/2) → `0x1670` hit ×3 → `0x1670` short (1/2, the excursion) → `0x1670` **hit** instead of the
crossing. Cost: one more attempt at startup.

## Drift analysis (2026-12-05, 57 attempts)

The "excursions" are not a region move: they make **one page** and last
**one attempt**. The real carve is `ceil((c - f) / 5)`, with `f` the free class-42 chunks
at allocation time; the model assumes `floor(c / 5)`, which is only true if `f <= 4`.

| dose | `floor(c/5)` | measured carve | consequence |
|---|---|---|---|
| 4 chunks | 0 | 0 | insensitive (the old `0x2340` was stable) |
| 6 chunks | 1 | 1 | **insensitive**: 20/20 at `0x1CD0` |
| 8 chunks | 1 | 1, sometimes **0** | 3 excursions out of 9 attempts → `0x2670` instead of `0x1670` |
| 10 chunks | 2 | **1** | bench B failure: `0x2000` instead of `0x1000` |

What this gives: `predictMarkerOffset` is a **lower bound** of `d` (the carve cannot
exceed `floor(c/5)`), so a rung set on it is never crossed; on the other hand the carve can
*fall* by one page between two attempts, which invalidates the proof of the previous rung. Hence the
two consecutive shorts, and the option of never setting a rung that is valid only for a reduced carve
(`0x2670` = run 4 carve 1 **or** run 3 carve 0: ambiguous, therefore useless).

## Run 6: the ladder works (2026-12-05 20:32, `logs/20261205-193241-674Z.log`)

```text
att  rung  aim       dose       readback        canary  readfail  decision
 1   run2  0x670     4/4(8ch)   original/total  0/8     0         climb (proven miss)
 2   run3  0x1670    4/4(8ch)   ALIASED         0/7     0         hit, the rung is held
 3   run3  0x1670    4/4(8ch)   ALIASED         0/8     0         hit
 4   run3  0x1670    4/4(8ch)   ALIASED         0/7     0         hit

DIRECT ALIAS SUMMARY: aliased=3 original=1 displaced=0 uncertain=0 rate=75.0%
WAVES: attempts=4 · setup=9 · copies=30 · total=39 · 9.8 per attempt
STATE IS SAFE TO RESTART
```

**The ladder converged in one attempt and the model was confirmed to the number**:
`d(run 3, 8 chunks) = 0x1670 = (3-1)·0x1000 - 3·0x330`, exactly the prediction, and the shot
made **3 hits out of 3** at this aim.

**39 waves, 39 times `dose=4/4(8ch)`**: the dose is complete on each wave, and the total is
two times less than the ten-attempt benches (~90 waves). Two waves were rejected
(`margin>=300,no-abort` and `pre-release`): they write nothing and the step succeeded on the
next one.

**Zero damage**: canary intact everywhere, `readfail=0`, no `displaced`, clean restart.

The cost of safety is visible and low: **one attempt out of four** goes as a probe
(`0x670` short) to buy the proof that `d > 0x670`, and the other three fire at the proven aim.

## Run 6: the aim ladder (armed protocol)

The plan no longer bets on layout: it **climbs the aim** and stops as soon as the readback
no longer proves that the write stayed under the array.

```text
dose      4 guards (8 chunks) · [100,150,200,250] µs, the four rename slots
rung 1    run 2 · aim 0x670  · payload 0x1000 (1 piece + 3 spares)
rung 2    run 3 · aim 0x1670 · payload 0x1800 (2 pieces + 2 spares)
rung 3    run 4 · aim 0x2670 · payload 0x2800 (4 pieces)
readback  2 slots · read-in-wave off · schedule empty
guard     advances on `miss=total` + canary intact + readfail=0 ; otherwise stops
protocol  4 attempts max, stop after alias
```

**Why 4 guards and not 2**: `planShotComposition` requires the four rename slots so the
gates keep their spans (the trigger waits for slot 11, the margin gate reads guard1).
And it is also the dose for which the one-page case is *harmless*: `d(1) = -0x990`, that is 0x3F0 bytes
beyond the ten descriptors, while 6 chunks give `-0x330`, that is **inside** the
array, the damage mode of run 4.

**The safety proof, rung by rung**: a `miss=total` at `aim(k-1)` implies `d > aim(k-1)`,
so the run is worth at least `k`, and `aim(k)` is exactly the distance of run `k`. Each rung is
therefore either a hit or a short miss. No assumption on layout.

**The second witness**: `miss=total` only covers the two primed slots out of ten. The plan climbs
only if the canary is intact (`canaryFlipWaves`, `canaryTypeFlipWaves`, `canaryReadFailWaves` all
at zero); otherwise it stops with "the write may have landed past the primed slots".

## Run 5: control on a fresh boot (2026-12-05 19:36, `logs/20261205-183646-280Z.log`)

Launched by the agent on explicit authorization, after reboot.

```text
dose=3/3(6ch) on 70/70 copy waves
DIRECT ALIAS SUMMARY: aliased=4 original=6 displaced=0 uncertain=0 no-readback=0 rate=40.0%
canary : no reversal · readfail=0 everywhere · STATE IS SAFE TO RESTART
```

| attempt | marker | alias | canary | deduced `N` |
|---|---|---|---|---|
| 1, 3, 5, 7, 9 | `0xcd0` | original | 0/7 | 3 (short) |
| 2 | `0x1cd0` | original | 0/7 | **4** (`0x2CD0`, short) |
| 4, 6, 8, 10 | `0x1cd0` | **aliased** | 0/7 | 3 |

Cumulative of the two controls (20 attempts): `N=3` ×17, `N=2` ×2, `N=4` ×1. **No counter
separates the three**: `pinState`, `c3` at the first wave, `before-alias` and `end` overlap
completely (`c3=0x28000` appears at `N=2` and at `N=3`).

## Run 4: the control spoke (2026-12-05 19:30, `logs/20261205-183051-155Z.log`)

```text
att pinState  c3w1    before   end     marker  alias      canary  dose      N
 1  0x4000    0x4000  0x4000  0x4000  0xcd0   original   0/7     3/3(6ch)  3 (short)
 2  0x30000   0x28000 0x28000 0x10000 0x1cd0  aliased    0/7     3/3(6ch)  3
 3  0x2c000   0x24000 0x24000 0xc000  0xcd0   original   0/7     3/3(6ch)  3 (short)
 4  0x30000   0x28000 0x28000 0x4000  0x1cd0  aliased    0/7     3/3(6ch)  3
 5  0x2c000   0x24000 0x24000 0xc000  0xcd0   original   0/7     3/3(6ch)  3 (short)
 6  0x2c000   0x24000 0x24000 0x4000  0x1cd0  aliased    0/7     3/3(6ch)  3
 7  0x2c000   0x24000 0x24000 0xc000  0xcd0   original   0/7     3/3(6ch)  3 (short)
 8  0x2c000   0x24000 0x24000 0xc000  0x1cd0  aliased    0/7     3/3(6ch)  3
 9  0x28000   0x20000 0x20000 0x8000  0xcd0   aliased    0/7     3/3(6ch)  2
10  0x30000   0x28000 0x28000 0x10000 0x1cd0  original   7/7     3/3(6ch)  2 (cross)

DIRECT ALIAS SUMMARY: aliased=5 original=5 displaced=0 uncertain=0 no-readback=0 rate=50.0%
WAVES: attempts=10 · setup=20 · copies=70 · total=90
```

**The `off` path is intact**: 4/4 `aliased` at `0x1cd0` on attempts 1 to 8, complete dose
on the 70 copy waves (the `1/3` and `2/3` are only on rejected pin waves).

**`N` moves during the run**: 3 on the first eight attempts, 2 on the last two.
The same network predicts both branches with the same dose: `0x1CD0` for `N=3`, `0xCD0` for
`N=2`. Attempt 9 hit at `0xcd0` (so `N=2`) and 10 crossed at `0x1cd0` (`d = 0xCD0`,
aim 0x1CD0 → write `0x1000` bytes **through** the array).

**And the crossing went unnoticed**: `readback=original · miss=total`, because with a single
primed slot a crossing reads `original`, that is the documented hole. It is the **canary** that
spoke: `canary=7/7`, `readfail=7`, `changed=canary`. The plan, with its two slots, would have output
`displaced` and stopped the run.

**No counter separates `N=2` from `N=3` before the shot** (`pinState`, `c3` at the first wave and
`before-alias` overlap). Predicting therefore asks to make `N` deterministic, not to observe it.

## Run 4: the calibrated control (`SHOT_PLAN_MODE = "off"`)

Goal: know whether the heap state still holds `d = 0x1CD0` (bench A, 5/6) before blaming the rungs.

```text
aim       cyclic schedule per attempt: 0xcd0 (odd, certain short), 0x1cd0 (even)
dose      2 guards (4 chunks) · payload 0x2000 · 4 pieces · readback 1 slot
protocol  10 attempts, stop after alias, floors [0x600,0x600]
```

No line of code changes compared with bench A: `off` behavior was checked knob
by knob (offset, schedule, guards, payload, roles, readback, workers). Only the logs gain
`dose=3/3(6ch)` per wave, which measures the dose in the calibrated regime for the first time.

Reading:

| output | conclusion |
|---|---|
| ~5 `aliased` over the 5 `0x1cd0` shots | the state holds `d = 0x1CD0`; the suspect becomes the plan wave's **shape** |
| 0 `aliased` | `d` moved; it is layout (pin, groom) that must be investigated, not the rungs |
| a `displaced` | the band spoke: `d` is within ±0x90 of the point, direct measurement |

## Run 3: the dose is complete, the aim is wrong (2026-12-05 19:21, `logs/20261205-182148-039Z.log`)

```text
dose=5/5(10ch)        93 waves out of 93
DIRECT ALIAS SUMMARY: aliased=0 original=10 displaced=0 uncertain=0 no-readback=0 rate=0.0%
WAVES: attempts=10 · setup=21 · copies=72 · total=93
```

**The dose is complete.** The ten chunks are held at copy time, borrowed guard included: the
93 waves show `5/5` and none outputs `late=` or `gone=`. The run 2 inference ("at most 8
chunks counted") is therefore **refuted**, and the `shape` gate would no longer let an incomplete
wave through.

**And the aim stays short**: 10/10 `original · miss=total`, so `d ≥ 0x1012` while the model
predicts `0x1000` for 10 chunks on a 3-page run with two carved pages. Two readings
survive, and no counter separates them:

| reading | predicted `d` | what would make it true |
|---|---|---|
| `N ≠ 3` (larger run) | `0x2000 + k·0x600` | the wave shape moved the layout |
| the dose opens no page | `0x3000` | the class-42 slab already had 10 free chunks |

`c3` only sees region A (pages `0x4000`), `c5` counts **chunk bytes**: the report
`RAPPORT-ALLOCATEUR-FS-S2` already says so (l. 650), no counter replaces the readback.

**What run 3 establishes**: the floor theorem requires two preconditions, the dose carves
`N-1` pages *and* `N` is 3, and the measured wave guarantees neither. The dose mechanism is
good; it is the layout that moved while the wave shape changed (payload
`0x1800` instead of `0x2000`, 2 pieces instead of 4, 2 readback slots instead of 1, 5 guards instead
of 2, one more save clone).

**Next step**: return to the calibrated shot (`SHOT_PLAN_MODE = "off"`, `0x2340`, 4 chunks), the
only point where `d` is known and a miss is harmless, then bisect the shape one knob at a time
at fixed aim. Do not climb the aim blindly: `d = 0x1600` would give a `0x70` crossing.

## Run 3: the dose becomes measurable (fix after run 2)

Run 2 hit a question that nothing in the log could settle: were the 10 chunks
held at copy time? The log carried the answer, though, without showing it.

**The hole.** `heldRoles` was a fixed list (`canary` + the four production labels).
A guard borrowed from a path slot is called `frag2`: its span was **never checked**.
The `shape` gate therefore certified 4 of the 5 guards, and a late guard went unnoticed.

```text
before : shape = commit,frag0,frag1,frag3,canary,filler0,filler1,guard0,guard1   (frag2 absent)
after  : shape = … same + frag2                                                 (4 → 5 guards)
```

**The measurement.** `roleTimings` already existed (span of each role relative to the trigger) but was
never written. Each wave line now carries:

```text
dose=4/5(8ch) gone=frag2@-1640µs        # this guard had finished 1640 µs before the copy
dose=5/5(10ch)                          # complete dose: the aim is earned
dose=4/5(8ch) late=guard0@220µs         # this guard sent 220 µs after the copy
```

Reading: `live/total(chunks)`. A `gone` guard released its 0x330 before the copy, a `late` guard
had not sent yet. In both cases the aim keeps its full value while the
heap holds less, that is exactly run 2's failure mode, and it trips no other gate.

**Consequence on the protocol**: a rung whose dose is incomplete is now *rejected*
by the `shape` gate (`span-missing=frag2`), so the shot does not leave. A run 3 that rejects its
waves is therefore a *measurement*, not a failure: it says which guard is missing and when.

## Run 2: what changes

| point | run 1 | run 2 |
|---|---|---|
| borrowed guard handle | root clone → kernel refusal | dedicated save clone |
| `tails` gate | slots 2..5 hardcoded | real path roles |
| `throughRoles` | frag0..frag3 hardcoded | launched path roles |
| diagnostic | 4 fixed labels | all roles + send codes |
| stop on "no readback" | stop + "reboot" | continue (normal step failure) |

Measured in run 2: the five rows of the table are verified except the last one (no case of this
type appeared).

---

## Old notice (arming, reading, revert)

Context and proofs: [`SHOT-PREDICTION-REPORT.md`](SHOT-PREDICTION-REPORT.md). Preflight:
the six answers are in §7 of the report.

---

## What is armed

| knob | value | role |
|---|---|---|
| `SHOT_PLAN_MODE` | `"safe"` | the aim comes from the rung, no longer from calibration |
| `SHOT_PLAN_MAX_GUARDS` | `5` | dose = 10 chunks, carves 2 pages of a 3-page run |
| `SHOT_PLAN_HOLD_RUNG` | `true` | ten attempts on the **same** rung (rate measurement) |
| `BENCH_STOP_AFTER` | `"alias"` | stop after readback, no discovery |
| `BENCH_ATTEMPT_LIMIT` | `10` | ten attempts |
| `READBACK_FAILURE_ABORT_ATTEMPTS` | `0` | a miss does not cut the bench |
| `CONTROL_ATTEMPT` | `0` | no control attempt |
| `CACHE_FLOOR_SCHEDULE` | `[[0x600, 0x600]]` | same floors as bench A |

What the rung changes in the wave:

```text
aim        0x1000        (derived : (3 - 2) pages - 0 chunk, c = 10 mod 5 = 0)
dose       5 guards      slots 4, 7, 8, 10, 11   (slot 4 lent by the fragments)
payload    0x1800        three messages, two path pieces (slots 2 and 3)
spare      slot 5        one filler byte, like the 2026-12-05 12:16 run
readback   2 slots       forced by the plan (a crossing must be visible)
read       off           slot 7 is a guard
write      0x1012        instead of 0x2352 for the calibrated aim
```

What this proves if it hits: **the dose moves the buffer by two pages and the derived
aim is right**, `0x1000` is not the calibrated value, it comes from the formula. It is the
first time a non-calibrated aim is fired.

---

## What the log must show

Settings line:

```text
Settings: mode=direct alias · stops after=alias readback · offset=0x2340 · alias=0x1400000
          · attempt-limit=10 · readback-abort=off · … · shot=safe · plan-max-guards=5 · rung held
```

Start of each attempt (the values are the resolved ones, not those of the file):

```text
Safe shot 1/2: run 3 · 5 guards (slots 4,7,8,10,11) · aim 0x1000 · payload 0x1800
                · 2 path pieces · no safe rung for run 4 at this guard budget
```

End of attempt, depending on the verdict:

```text
Cache alias readback=aliased · … · miss=hit                        → HIT
Cache alias readback=original · … miss=total                       → SHORT MISS
Safe shot read back short on run 3 · 5 guards · aim 0x1000:
   held for the bench, the next attempt fires the same rung.
```

---

## Reading table

| observation | reading | next step |
|---|---|---|
| ≥ 6 `aliased` out of 10 | the model places the dose and the derived aim is right ; the 5-guard composition holds | move to the floor: `SHOT_PLAN_MAX_GUARDS = 7` → aim `0x340` |
| dominant `original`/`miss=total`, waves accepted | the run is not 3, or the guards do not hold the whole window (real dose < 10 chunks) | read `guards=` and the spans ; replay the delays, not the aim |
| `displaced` or `unavailable` | a shot crossed: the chunk family (T76.7) manifested itself, or the formula does not hold on this build | the session stops by itself ; reboot, do not relaunch |
| rejected waves (`shape`, `no-abort`, `pre-release`) | the lent guards do not cover the window | tighten `SHOT_PLAN_GUARD_DELAYS`, relaunch |
| `canary` changes on an attempt | collateral damage in the window | stop the campaign, read the wave line |

Healthy session criterion, like bench A: `0/7` canary over the ten attempts, `readfail=0`,
ten cleanups `17/17`, `STATE IS SAFE TO RESTART`.

---

## Expected duration

Bench A (12 attempts, 85 copy waves) took **58 s**. Ten attempts at 7 waves:
about **50 s**, plus payload load time.

---

## What this bench does not say

- Nothing on `k` (array chunk): if `k != 0`, the shot is short and **a miss is read**,
  not an error. It is indistinguishable from a larger run in this bench.
- Nothing on chunk theft: that is what would produce the `displaced`.
- Nothing on the `0x340` floor: that is the next bench (`SHOT_PLAN_MAX_GUARDS = 7`).

---

## Revert after the bench

```text
SHOT_PLAN_MODE          = "off"
SHOT_PLAN_MAX_GUARDS    = 7        (reference value for the next arming)
SHOT_PLAN_HOLD_RUNG     = true
BENCH_ATTEMPT_LIMIT     = 12       (or 5 for a production attempt)
RUN_INTENT              = production label
```

The other knobs (`MARKER_OFFSET`, `MARKER_OFFSET_SCHEDULE`, `PAYLOAD_BYTES`,
`GUARD_ROLES`, `ALIAS_READBACK_SLOTS`, `CANDIDATE_READ_IN_WAVE`) are **derived** by the
plan: setting `SHOT_PLAN_MODE` back to `"off"` returns them to their constants, with no other edit.

After the revert: `npm run check` must stay green (the tests adapt to the armed mode).
