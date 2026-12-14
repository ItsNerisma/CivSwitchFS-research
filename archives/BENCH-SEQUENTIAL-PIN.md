# Sequential pin bench: is the pin wave load-bearing?

Status: **E2 and E3 settled**. The sequential pin alone fails (0/4, arms 1-2), the dirty
write is **required** (E2: 0/4 qualifications for `no-dirty`), and the bottleneck is **neutral**
(E3: `no-bottleneck` 4/4 vs `base` 4/4 at `0x1670`). The next target is the canary mini-wave
+ dirty write + pin, in wave order (pin → release → candidate).

---

## Run 1: 0/4, all rungs missed

The ladder exhausted its three rungs and stopped:

| att | rung | readback | start | before-alias | end |
|---|---|---|---|---|---|
| 1 | `0x670` (run 2) | `original` · `miss=total` | `0x4000` | `0x4000` | `0x4000` |
| 2 | `0x670` (run 2) | `original` · `miss=total` | `0x44000` | `0x24000` | `0x8000` |
| 3 | `0x1670` (run 3) | `original` · `miss=total` | `0x44000` | `0x24000` | `0x8000` |
| 4 | `0x2670` (run 4) | `original` · `miss=total` | `0x44000` | `0x24000` | `0x8000` |

```text
DIRECT ALIAS SUMMARY: aliased=0 original=4 displaced=0 uncertain=0 no-readback=0 rate=0.0% (0/4)
WAVES: attempts=4 · setup=0 · copies=29 · total=29 · 7.3 per attempt
```

No damage: `canary=0/7..8`, `readfail=0`, `ALIAS PREFIX: absent`, `STATE IS SAFE TO
RESTART`. The run lasted 17 s.

### What the comparison with run 8 says

Same ladder, same dose, same `0x1670`, same `pinCost=6960`, same `group=0x2ff0`:

| | reference (pin in wave) | sequential |
|---|---|---|
| `0x1670` | `ALIASED` (4/4) | `original` |
| `start` | `0x3c000` … `0x48000` | `0x44000` |
| `before-alias` | `0x4000` … `0xc000` | `0x24000` |
| `counter5` before alias | `0x39a900` | `0x39a900` |
| `delta-vs-attempt-start` | `-0x6cc0` | `-0x6cc0` |
| `pre` · `dose` | `0x690` · 4/4 (8 chunks) | `0x690` · 4/4 (8 chunks) |

The class counters (`c5`) and the dose are **identical**. The readback is not. The difference
is therefore a matter of **layout** (slab 51 or pages), not quantity: `c5` sees chunk bytes,
not slab identity. This is exactly region B that T74/T75 describe as invisible to the counters.

### The suspects

1. **The release of the 59 group in the pin wave**: 3 pages, exactly the size of the
   candidate's slab 51. This is the main suspect: it can provide the zone in which the
   candidate's slab is carved, therefore its chunk 0.
2. **The `0x5A0` canary (class 51)**: it can move the pin's 4 chunks into the primary's
   slab. Less likely as a mechanism for `k = 0`, but it is the only other class 51 actor
   in the pin wave.

The dirty write, the guards and the trigger are in class 42 / `0x4000`: they cannot move
slab 51, only the general environment.

---

## Arm 2: sequential pin + release of the 59 group

Objective: replay the release of the 59 group sequentially before the candidate, without
the wave, the dirty write or the workers.

> **Correction (2026-12-05 evening).** W9 sends the pin **before** the release: `buildPlans`
> pushes pin/clear/pre, then `SEND(REQ[9])`, then `SIGNAL(groupReleasedGate)`. Arm 2 did
> release → pin, so it did not test the wave order. The group is **not** cleared by this arm;
> it was tested in the wrong order.

```diff
 src/core/config.mjs
-    var DIRECT_PIN_IN_WAVE = true;
+    var DIRECT_PIN_IN_WAVE = false;
+    var DIRECT_PIN_GROUP_RELEASE = true;
```

The added code is in the sequential branch of `installDirectPin`:

```text
openReservationGroupCycle(59 objects, class 13)   → 3 pages
closeReservationGroup(group, true, pktBuf)        → frees the domain, returns the pages
openContentStorage(rootSession)                   → 4 class 51 chunks
open candidate                                    → its slab 51 takes the freed pages
```

This is the only addition: the wave branch is intact, the rest of the pipeline is unchanged.
`npm run check` passes (27 files, 0 failures).

### What we should see

```text
pin=sequential+group · shot=ladder · confirm-shorts=2 · rung climbs on a proven short
PIN GROUP: released 59 reservations before the pin open.
Pin: waves=0 · warmup=0 · qualified=yes · marker=0x670 (planned) · cost=6960B ...
```

### Reading

| observation | reading | next |
|---|---|---|
| `ALIASED` on `0x1670` | the group was the actor | keep sequential + group, remove the wave |
| `miss=total` everywhere | the group is not enough | add the `0x5A0` canary sequentially |
| `pin-group-open-failed` | group setup, not bench | do not conclude, check the session |
| `displaced` | crossing (should not happen) | the session stops |

### Run arm 2 (2026-12-05 21:52): 0/4, the group is not enough

The line `PIN GROUP: released 59 reservations before the pin open.` appears on every
attempt, the cost stays `6960B`, and the readback does not change:

| att | rung | readback | start | before-alias | end |
|---|---|---|---|---|---|
| 1 | `0x670` | `original` · `miss=total` | `0x4000` | `0x4000` | `0x8000` |
| 2 | `0x670` | `original` · `miss=total` | `0x44000` | `0x28000` | `0xc000` |
| 3 | `0x1670` | `original` · `miss=total` | `0x48000` | `0x28000` | `0x8000` |
| 4 | `0x2670` | `original` · `miss=total` | `0x44000` | `0x28000` | `0xc000` |

`counter5=0x39a900`, `delta=-0x6cc0`, `pre=0x690`, `dose=4/4(8ch)`, `pinCost=6960`:
identical to the reference and to arm 1. The group only moved `before-alias` from
`0x24000` to `0x28000`, not the readback.

**Partial conclusion, corrected:** arm 2 does not establish that the group is the actor,
because it tested release → pin instead of pin → release. The group remains a suspect for
the candidate slab zone, not for the pin window. The dirty write and the workers are in
class 42 / timing; they cannot move slab 51 directly.

## E2: dirty write / bottleneck ablation (single boot)

Objective: answer "can the pin be done without the dirty write and without the bottleneck?"
by removing one actor at a time from the full pin wave, in a single boot. The copy waves
keep their dirty write and their bottleneck: only the pin phase is ablated.

| arm | change | what it tests |
|---|---|---|
| **B0** | nothing | control and state drift |
| **B1** | skip the dirty data in the pin wave (W0 still sends the commit) | is the dirty write necessary for the pin? |
| **B2** | bottleneck read at `0x100` instead of `0x10000` (W1 still signals) | is the bottleneck necessary for the pin? |
| **B3** | B1 + B2 | the minimal skeleton |

Schedule: `base, base, base, no-dirty, no-bottleneck, neither, base, no-dirty,
no-bottleneck, neither`. The first three attempts are the `0x670` probe and the
`0x1670` hit; the loop starts at attempt 4. `LADDER_HOLD_AFTER_HIT = true`: once
`0x1670` is hit, the rung is held even after a short, so that all arms shoot at the same
aim.

### What we should see

```text
pin=wave · pin-arm=base · shot=ladder · confirm-shorts=2 · rung climbs on a proven short
Pin: waves=2 · warmup=0 · arm=no-dirty · qualified=yes · ...
```

The `Pin:` of each attempt carries the arm. The line `Safe shot read back short ...: the
rung already hit, so it is held for the bench instead of climbing.` confirms that the hold
worked.

### Reading

| observation | reading |
|---|---|
| `B1`/`B2`/`B3` alias at `0x1670`, with an adjacent `B0` that also aliases | the actor is not necessary: strong result |
| an arm does `miss=total` while the adjacent `B0` aliases at the same rung | the actor is necessary: strong result |
| the arm misses and the adjacent `B0` also misses | the state has drifted: null result, redo |
| `pin-not-qualified` on an arm | the commit or the read was the pin window, that is an answer |
| `displaced` | crossing, the session stops |

### What the run cannot conclude

- A `miss` in an arm does not prove that the actor is necessary if the adjacent `B0` also
  misses: the sequence and the heap drift remain a confounder.
- The run does not test the sequential canary (E1): that is the next question, in another
  boot.
- `B2` measures a short read in the pin wave, not the removal of the role: W1 still
  signals `bottleneckFinished`, so the trigger advances. The `margin` gate may fail; pin
  qualification uses `pin-window`, not `margin`.

### Run E2 (2026-12-05 22:01): the dirty write is required

Log `logs/20261205-210135-995Z.log`, one boot, ten attempts, `aliased=3 · original=3 ·
displaced=0`, hold-after-hit confirmed at attempt 5.

| att | arm | pin | readback | before-alias | reading |
|---|---|---|---|---|---|
| 1 | base | qualified | `original` (0x670) | `0x44000` | probe |
| 2 | base | qualified | `original` (0x670) | `0x44000` | confirmed probe |
| 3 | base | qualified | **`ALIASED`** (0x1670) | `0x44000` | hit, the rung is held |
| 4 | **no-dirty** | **unqualified** | no shot | n/a | canary not contained, slack `-6986µs` |
| 5 | no-bottleneck | qualified | `original` (0x1670) | `0x3c000` | miss at the held rung |
| 6 | **neither** | **unqualified** | no shot | n/a | canary not contained |
| 7 | base | qualified | **`ALIASED`** (0x1670) | `0x44000` | control, hit |
| 8 | **no-dirty** | **unqualified** | no shot | n/a | canary not contained |
| 9 | no-bottleneck | qualified | **`ALIASED`** (0x1670) | `0x40000` | hit |
| 10 | **neither** | **unqualified** | no shot | n/a | canary not contained |

**The dirty write is required.** The four `no-dirty` and `neither` attempts fail on
`pin-window`: `canary=not-contained`, slack `-6986µs` / `-6533µs` / `-6230µs`, four
waves, `pin-state-frozen`. The pin opens at the same `start+701µs`, but the canary is
already finished: the 3 ms commit is what keeps it in flight. Without it, the canary → pin
order is wrong, and the pin does not qualify.

**The bottleneck is not required for the pin window.** The two `no-bottleneck` attempts
qualify in 2 waves and 1 wave, `canary=contained`. Its effect on the alias is however
**inconclusive**: 1 miss (attempt 5) and 1 hit (attempt 9) at the same rung, against 2/2
for the adjacent `base`. The `before-alias` values are `0x3c000` (miss) and `0x40000`
(hit), against `0x44000` for the two `base` hits: the gap is real but small, and two
samples do not separate an effect from a drift.

**Conclusion for the initial question:** the pin cannot be done without the dirty write.
The bottleneck is the less critical of the two, but its removal is not proven neutral.
The sequential canary alone (E1) could not work: without the commit, the pin is no longer
in the canary window, and the sequential mode does not even have a gate to see it.

## E3: bottleneck A/B at the held rung (single boot)

Objective: settle the bottleneck, which qualified 2/2 but aliased 1/2 in E2. Single boot,
ten attempts, the `0x1670` rung held after the first hit.

```text
base, base, base, no-bottleneck, base, no-bottleneck, base, no-bottleneck, base, no-bottleneck
```

The first three are the `0x670` probe and the hit; from attempt 4, each `no-bottleneck`
is framed by a `base`. `LADDER_HOLD_AFTER_HIT = true` keeps the rung even if a
`no-bottleneck` misses, so the pairs are comparable.

### Reading

| observation | reading |
|---|---|
| `B2` ≈ `B0` (same rate, same `before-alias`) | the bottleneck is neutral → it can be removed from the pin |
| `B2` clearly below `B0` | the bottleneck is carrying for the alias, not for the window |
| both miss | the state has drifted, the run does not conclude |
| `pin-not-qualified` on `B2` | the pin depends on the bottleneck, unlike E2 |

The `Pin:` of each attempt carries `arm=...`; the pair's `before-alias` is the state
control. The run stops after the tenth attempt, or earlier if `displaced`.

### Run E3 (2026-12-05 22:06): the bottleneck is neutral

Log `logs/20261205-210601-125Z.log`, one boot, ten attempts, `aliased=8 · original=2 ·
displaced=0` (the two `original` are the `0x670` probes).

| att | arm | readback (`0x1670`) | before-alias |
|---|---|---|---|
| 3 | base | **`ALIASED`** | `0x40000` |
| 4 | no-bottleneck | **`ALIASED`** | `0x40000` |
| 5 | base | **`ALIASED`** | `0x40000` |
| 6 | no-bottleneck | **`ALIASED`** | `0x40000` |
| 7 | base | **`ALIASED`** | `0x44000` |
| 8 | no-bottleneck | **`ALIASED`** | `0x40000` |
| 9 | base | **`ALIASED`** | `0x44000` |
| 10 | no-bottleneck | **`ALIASED`** | `0x40000` |

**`no-bottleneck` 4/4, `base` 4/4.** The attempt 5 miss in E2 was a transient, not an
arm effect. The `before-alias` values are in the same band (`0x40000`/`0x44000`), the
pins all qualify (`canary=contained`), and zero `displaced`. The bottleneck's short read
breaks neither the window nor placement at `0x1670`.

Conclusion: **the bottleneck is neutral for the pin phase.** The dirty write remains the
only required actor, and the guards/trigger are not tested. The next target is the canary
mini-wave + dirty write + pin, without bottleneck, without guards, without trigger, with
the correct wave order (the group is held, the pin opens, the release comes after, then
the candidate).

## E4: canary mini-wave + dirty write + pin (base reference)

Objective: reduce the pin phase to three workers, with the dirty write (required by E2)
and without bottleneck, without guards, without trigger. The `base` arm remains the
reference, interleaved in the same boot.

```text
base, base, base, mini, base, mini, base, mini, base, mini
```

- **base**: the full pin wave (11 workers, dirty write, bottleneck, guards, trigger).
- **mini**: `PIN_WORKER_ROLES = [0, 6, 9]`: the W0 commit (dirty write), the W6 canary
  and the W9 release/pin. No W1, no guards, no W12.
- The order is the wave order: group held → pin (W9) → release (W9) → candidate. This is
  the arm 2 correction.
- `LADDER_HOLD_AFTER_HIT = true`: `0x1670` stays held, the `mini`/`base` pairs are
  comparable. `BENCH_ATTEMPT_LIMIT = 10`.

The copy waves keep the full composition: only the pin phase is reduced.

### What we should see

```text
Pin: waves=.. · arm=mini · qualified=yes · marker=0x1670 ...
```

The mini's `WAVE STATE` line may show `shape`/`paths` rejections: the gates still list
the full composition. The pin verdict, however, is `pin-1st`/`pin-window`/
`pin-cost`/`restored`, not the copy gates.

### Reading

| observation | reading |
|---|---|
| `mini` aliases like `base` at `0x1670` | the pin phase fits in 3 workers |
| `mini` does not qualify (`pin-window`) | the bottleneck or the trigger was missing from the window |
| `mini` qualifies but `original` | placement changed: group, canary or pin → release order |
| `displaced` | crossing, the session stops |

### Run E4 (2026-12-05 22:11): mini viable, stop on canary

Log `logs/20261205-211136-859Z.log`, nine attempts. The run stopped at the ninth, on the
`base` arm, because the canary moved:

| att | arm | pin | readback | before-alias |
|---|---|---|---|---|
| 1 | base | qualified (2 waves) | `original` (`0x670`) | `0x5c000` |
| 2 | base | qualified (2 waves) | `original` (`0x670`) | `0x60000` |
| 3 | base | qualified (2 waves) | **`ALIASED`** | `0x60000` |
| 4 | **mini** | **qualified (1 wave)** | `original` | `0x50000` |
| 5 | base | qualified (2 waves) | **`ALIASED`** | `0x58000` |
| 6 | **mini** | **qualified (1 wave)** | **`ALIASED`** | `0x58000` |
| 7 | base | qualified (2 waves) | **`ALIASED`** | `0x58000` |
| 8 | **mini** | **qualified (1 wave)** | **`ALIASED`** | `0x58000` |
| 9 | base | qualified (2 waves) | `original` · **canary 7/7** · readfail 7 | `0x54000` |

`DIRECT ALIAS SUMMARY: aliased=5 original=4 displaced=0 rate=55.6% (5/9)`.

**The mini-wave works:** pin qualified 3/3, in a single wave, `canary=contained`
(slack +6468, +2797, +2367 µs), without W1, without guards, without trigger. It aliases
2/3 at `0x1670`. Its miss (attempt 4) has a `before-alias` of `0x50000`, against
`0x58000` for its two hits: the pin qualified, so the miss is a placement shift, not a
window defect.

**The stop is on the `base` arm.** At attempt 9, `canary=7/7`, `readfail=7`,
`before-alias=0x54000`: the readback says `original`/`miss=total`, but the canary saw the
write go by. `decideNextShot` stopped the run instead of climbing, as planned. The last
attempt (mini) did not shoot. This is the safety guard speaking, not the mini-wave.

**Provisional conclusion:** mini is viable (pin + alias), but the sample is too small
(2/3 against 3/3 before the incident) to say it is equivalent. The `before-alias` of
`0x50000` on the miss shows that placement can still move without the rest of the wave.
The next run must start from a **hard reboot** (the ladder message asks for it) and redo
a mini/base sample at `0x1670`, or a mini-only run to measure its rate.

## E5: mini alone (rate measurement)

Objective: measure the mini-wave rate at `0x1670` without the `base` arm, after the hard
reboot that E4 requires. The reference is the E3/E4 baseline: `0x1670` 7/7 before the
canary incident.

```text
PIN_PHASE_SCHEDULE = ["mini"]
LADDER_HOLD_AFTER_HIT = true
BENCH_ATTEMPT_LIMIT = 10
```

The first two attempts probe `0x670` with mini; the ladder climbs to `0x1670` and holds
it after the first hit. The copy waves keep the full composition.

### Reading

| observation | reading |
|---|---|
| `mini` aliases 7/8 or better | mini is the new production pin |
| `mini` aliases 5-6/8 | mini is viable but not equivalent; the missing churn matters |
| `mini` misses or crosses at `0x1670` | placement moved; look at `before-alias` |
| `canary` / `displaced` | the session stops, hard reboot |

### Run E5 (2026-12-05 22:17): 8/8 at 0x1670, and the `before-alias` guard falls

Log `logs/20261205-211750-081Z.log`, ten attempts, all mini.

| att | marker | readback | before-alias | pin |
|---|---|---|---|---|
| 1 | `0x670` | `original` | `0x4000` | 1 wave |
| 2 | `0x670` | `original` | `0x4000` | 1 wave |
| 3-10 | `0x1670` | **`ALIASED` 8/8** | `0x4000` to `0xc000` | 1 wave |

```text
DIRECT ALIAS SUMMARY: aliased=8 original=2 displaced=0 rate=80.0% (8/10)
WAVES: attempts=10 · setup=10 · copies=72 · total=82 · 8.2 per attempt
```

The pin qualifies **10/10 in one wave**, `canary=contained`, `bottleneck=unmeasured`.
Zero `displaced`, zero canary, `STATE IS SAFE TO RESTART`.

**The `before-alias` guard is refuted in its absolute form.** The E5 hits are at
`0x4000` to `0xc000`, far below the E4 crossing (`0x54000`) and the E4 hits
(`0x58000` to `0x60000`). A threshold at `0x58000` would have rejected all eight hits. `c3`
is not comparable from one boot to another: the E4 correlation was local to the boot, not
a safety property. Even the `start - before-alias` delta does not separate: E5 attempt 9
has a delta of `0x44000` and aliases, while the E4 mini miss has the same delta.

The real risk reduction is therefore not there. What remains: the aim floor (pre-write),
the canary + `displaced` (post-write), and the hard reboot after a long session. No
counter sees region B, and `c3` is not a reliable proxy for it.

## What is gained, and what is risked

| axis | before (full wave) | mini | verdict |
|---|---|---|---|
| workers at the trigger | 11 | 3 (W0 commit, W6 canary, W9 release/pin) | fewer threads, fewer `create/pin/start/join` to fail; setup still creates the resources |
| pin waves | 2 (sometimes 1) | 1 (3/3 in E4) | one 7 Mio dirty write and one commit less per attempt |
| pin gates | `pin-1st`, `pin-window`, `pin-cost`, `restored` + the copy gates (`margin`, `shape`, `no-abort`, `paths`) | the four pin gates only | fewer rejections, but no more full smoke test before the candidate |
| class 51 actors | canary + pin | canary + pin | placement unchanged in principle |
| class 42/13 actors | guards + trigger + fragments + bottleneck | none | the pin churn changes; `before-alias` may move (E4: miss at `0x50000`) |
| dirty write | 1-2 per attempt | 1 | half the BC churn; still required by E2 |
| copy risk | aim/rung, canary, floor | identical | mini does not reduce copy risk; the E4 crossing at `0x54000` is still possible |
| diagnostics | `bottleneckWindow`, `margin` | `pin-window` only | fewer instruments; `before-alias` becomes the state witness |
| handles/session | unchanged | unchanged | no gain |

**Net gain:** 8 fewer threads in the pin phase, one fewer 7 Mio wave per attempt, and a
pin phase that no longer depends on the copy composition gates. The pin qualifies in one
wave in all three E4 samples.

**Remaining risk:** the copy. Mini changes neither the aim, nor the rung, nor the floor,
nor the canary. The E4 crossing (`before-alias=0x54000`, canary 7/7) is a copy event, not
a pin event.

**Increased risk:** the full-composition smoke test before candidate open is lost. A
broken guard/fragment composition will be seen by the first copy wave, after the candidate
open: a candidate opened for nothing, not a write into the array (the trigger waits and
worker starts are still the pre-send vetoes). The `bottleneckWindow`/`margin` diagnostic
disappears from the pin phase; it remains in the copy.

**Safety lead:** in E4, `0x58000+` gave hits, `0x50000` a short miss and `0x54000` a
crossing. A pre-shot guard on `before-alias` (do not shoot the long rung below `0x58000`)
would be a real reduction of copy risk. This is not in E5; it is the next lead if mini
alone confirms its rate.

### Revert E5

```diff
-    var PIN_PHASE_SCHEDULE = ["mini"];
+    var PIN_PHASE_SCHEDULE = ["base"];
-    var LADDER_HOLD_AFTER_HIT = true;
+    var LADDER_HOLD_AFTER_HIT = false;
-    var BENCH_ATTEMPT_LIMIT = 10;
+    var BENCH_ATTEMPT_LIMIT = 6;
```

### Revert E4

```diff
-    var LADDER_HOLD_AFTER_HIT = true;
+    var LADDER_HOLD_AFTER_HIT = false;
-    var BENCH_ATTEMPT_LIMIT = 10;
+    var BENCH_ATTEMPT_LIMIT = 6;
-    var PIN_PHASE_SCHEDULE = ["base", "base", "base", "mini", "base", "mini", "base", "mini", "base", "mini"];
+    var PIN_PHASE_SCHEDULE = ["base"];
```

`PIN_WORKER_ROLES` falls back to `workerRoles` as soon as the arm is not `mini`.

### Revert E3

```diff
-    var LADDER_HOLD_AFTER_HIT = true;
+    var LADDER_HOLD_AFTER_HIT = false;
-    var BENCH_ATTEMPT_LIMIT = 10;
+    var BENCH_ATTEMPT_LIMIT = 6;
-    var PIN_PHASE_SCHEDULE = ["base", "base", "base", "no-bottleneck", "base", "no-bottleneck", "base", "no-bottleneck", "base", "no-bottleneck"];
+    var PIN_PHASE_SCHEDULE = ["base"];
```

### Next after E2

1. **Canary mini-wave + dirty write + pin**, without bottleneck or guards/trigger: the
   dirty write is confirmed, the bottleneck is a candidate for removal. This is the direct
   test of "can the pin phase be reduced to three actors?".
2. **Otherwise, a larger `B0` vs `B2` sample** at the held `0x1670` (same boot, 6-8
   attempts) to settle the bottleneck. Two attempts are not enough.
3. **The sequential canary alone is abandoned**: it cannot put the pin back in the
   window without the commit.

### Revert E2

```diff
-    var LADDER_HOLD_AFTER_HIT = true;
+    var LADDER_HOLD_AFTER_HIT = false;
-    var BENCH_ATTEMPT_LIMIT = 10;
+    var BENCH_ATTEMPT_LIMIT = 6;
-    var PIN_PHASE_SCHEDULE = ["base", "base", "base", "no-dirty", "no-bottleneck", "neither", "base", "no-dirty", "no-bottleneck", "neither"];
+    var PIN_PHASE_SCHEDULE = ["base"];
```

### Revert arm 2

```diff
-    var DIRECT_PIN_GROUP_RELEASE = true;
+    var DIRECT_PIN_GROUP_RELEASE = false;
-    var DIRECT_PIN_IN_WAVE = false;
+    var DIRECT_PIN_IN_WAVE = true;
```

---

## The question

The pin wave opens the pin (`cmd 200`) in a full wave, with the 11 workers, the 7 Mio
dirty write, the 59 group, the canary and the three gates `pin-1st`, `pin-window`,
`pin-cost`. The sequential open does the same `openContentStorage` on the main thread,
without a wave.

**Does the pin need the wave, or only to be opened before the candidate?**

What the placement model predicts:

- the open allocates 4 class 51 arrays (`4×0x600`), plus a `0x330` scratch;
- a slab 51 holds 8 chunks; the primary storage holds 4, the pin 4, so the candidate must
  open a new slab and its array lands at **chunk 0** (`k = 0`);
- if the pin is opened in a state where these 4 chunks do not fill the primary's slab,
  `k ≠ 0`, the array is higher by `0x600` per chunk, and the shot passes **under** it.

The no-wave mode should therefore break nothing **if** the pin's 4 chunks do fill the
primary's slab in the calm state. The historical 0/3 does not say otherwise: it was
measured with a fixed aim, without a ladder, and therefore without a way to distinguish
`k ≠ 0` from a shifted `N`.

---

## The reference

Run 8, `logs/20261205-204003-360Z.log`, fresh boot after hard reboot, pin **in wave**:

```text
att  rung    aim       readback        confirmations  canary  decision
 1   0x670   run 2     original/total  1/2            0/8     hold
 2   0x670   run 2     original/total  2/2            0/7     climb
 3   0x1670  run 3     ALIASED         hit            0/7     stay
 4   0x1670  run 3     ALIASED         hit            0/7     stay
 5   0x1670  run 3     ALIASED         hit            0/8     stay
 6   0x1670  run 3     ALIASED         hit            0/7     end of budget

aliased=4 · original=2 · displaced=0 · rate=66.7% (4/6) · 54 waves · 30 s
```

Secondary reference: the `0x1670` rung accumulates 11 aliases out of 12 attempts across
runs 6, 7 and 8. This is the rung the test must find again.

---

## Arming

```diff
 src/core/config.mjs
-    var DIRECT_PIN_IN_WAVE = true;
+    var DIRECT_PIN_IN_WAVE = false;
```

Everything else is identical to the reference: `SHOT_PLAN_MODE = "ladder"`,
`BENCH_STOP_AFTER = "alias"`, `BENCH_ATTEMPT_LIMIT = 6`, `LADDER_CONFIRM_SHORTS = 2`,
`STOP_ON_DISPLACED_READBACK = true`, `DIRECT_WARMUP_SCHEDULE = [0]`, the same worker
composition and the same delays.

`RUN_INTENT` now carries `ladder bench, sequential pin: …`, and the settings line
displays `pin=sequential`.

---

## Preflight

1. **Which gate sees the knob?** No copy gate measures the pin. The three gates
   `pin-1st`, `pin-window`, `pin-cost` disappear with the wave; the copy gates
   (`shape`, `pre-release`, `window`, `no-abort`, `paths`) do not look at the pin. The
   only observable is therefore the **readback**, plus the `Pin:` line (measured cost)
   and the `pin=sequential` line. This bench is read at the readback, not at a gate.
2. **Does the gate require what the knob removes?** No. In sequential mode,
   `pinFirstWaveQualified = true` as soon as the open succeeds; the pin gates are
   trivially satisfied in `analyzeWave`. No wave rejection is expected by construction.
3. **Is the observable produced before the gate?** The `Pin:` line is printed before the
   candidate open, so it is always readable. The readback exists only after accepted
   steps; it does not survive a rejection, but it is the shot result, not a setup
   diagnostic.
4. **Which reference, how many samples?** Run 8, same session if the console has not been
   rebooted since. Six attempts detect a collapse (`0/6`), not a moderate shift: the bench
   measures first **the presence of a hit**, not a rate.
5. **Can the arm fail at setup?** Yes, `pin-open-failed` if the sequential open fails.
   This is not a bench result: it is setup. The candidate and the copy waves do not change.
6. **Expected failure mode, readable?** See the table below. The worst case is a sterile
   miss, not a crossing: the aim is a floor and the target is fixed before the copy.

---

## What we should see in the log

```text
pin=sequential · shot=ladder · confirm-shorts=2 · rung climbs on a proven short
Pin: waves=0 · warmup=0 · qualified=yes · marker=0x670 (planned) · cost=6960B
     (expected undefinedB) · bottleneck=unmeasured · state=unavailable · c9=unavailable
```

The `(expected undefinedB)` is cosmetic: the sequential branch does not fill
`diagnostics.expectedBytes`. The `cost=6960B` is the real measurement, and it is what
matters.

---

## Reading the result

| observation | reading | next |
|---|---|---|
| `ALIASED` on the same rung as the reference | the pin wave was not load-bearing | keep sequential, remove the loop and the gates |
| `original` on `0x670` then `ALIASED` on `0x1670` | `N` moved, not `k`; the ladder absorbs it | keep sequential, re-validate the plan |
| `miss=total` on all rungs | `k ≠ 0`: the filler alone does not place the array | do not restore the entire wave; test the 59 group sequentially before the candidate |
| `displaced` | crossing (should not happen at the floor aim) | the session stops (`STOP_ON_DISPLACED_READBACK`), do not restart |
| `pin-open-failed` | setup, not bench | check the session and handles, do not conclude |
| `cost` ≠ 6960 | different build, not a heap state | stop, the filler does not have the expected size |

---

## Next

The run is negative and **points to** the pin wave: the pin alone does not reproduce the
alias. It does not yet say *which* of the two actors is responsible, nor whether the
`0x1670` miss is systematic: one shot on this rung, against 4/4 in the reference. The
next arm, in order:

1. **Sequential pin + 59 group opened then closed sequentially before the candidate**:
   3 pages freed out of the race, without the 11 workers or the dirty write. If the alias
   returns, the group is the actor and the wave was never necessary.
2. **Otherwise, add the `0x5A0` canary sequentially** before the pin, then retest.
3. **If both fail**, the mechanism is not reproducible outside a wave: keep the pin wave
   as conditioning, but it remains a timing dependency to document.
4. **If the mechanism is confirmed but the rate remains ambiguous**, repeat the `0x1670`
   rung sequentially (hold the rung, or add a repetition knob): run 1 shot only once on
   this rung, the reference 4/4.

These arms require a small code addition (group open/close, `0x5A0` allocation, or rung
repetition): they are not config-only. Do not rerun the sequential pin as is, it is already
measured.

---

## What the run cannot conclude

- **The rate.** Six attempts, and the starting point is not that of run 8: if the console
  has not been rebooted, the arm starts after the reference's 54 waves. The rate
  comparison is confounded by heap state. What the run can say: *sequential still hits the
  `0x1670` rung*, yes or no.
- **An equal-state A/B.** It would require a per-attempt toggle (two arms in the same
  boot), therefore a code addition. To keep for the next run if the result is ambiguous.
- **The exact role of the 59 group in candidate placement.** If sequential misses
  everywhere, the next step is a 59 group opened then closed sequentially before the
  candidate, not the return of the wave.

---

## Revert

```diff
 src/core/config.mjs
-    var DIRECT_PIN_IN_WAVE = false;
+    var DIRECT_PIN_IN_WAVE = true;
-    var DIRECT_PIN_GROUP_RELEASE = true;
+    var DIRECT_PIN_GROUP_RELEASE = false;
```

And put `RUN_INTENT` back to the ladder bench wording without mention of the sequential
pin. The sequential branch and the wave branch remain intact, and the host tests pass in
both modes.
