# Wave behavior

What a wave of workers does to the heap and the service: composition, issue order, budgets, pin cost,
concurrency, footprint left behind.

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs are fixed as of 2026-12-07 and
never renumber. The order is roughly newest first; a few insertion inversions remain, and the authoritative index is [`../FINDINGS.md`](../FINDINGS.md).

> **Generation note (2026-12-14).** The entries of 11-12 December that cite constants absent from `main`
> (`COMMIT_WAVE_WRITES`, `COMMIT_ARM_WRITES`, `RELEASE_LEAD_NS`, `SWEEP_MAX_F`, `SWEEP_ATTEMPTS_PER_F`, the `action=skip` guard,
> ...) describe the **solver generation**: its code lives on branch `test/determinism` (planned publication
> under the name `experiments/solanum-port-attempt`) and was never committed to `main`. Current repository code is
> `src/core/` (production chain). The measurements remain valid; injunctions "restore X / X is alive"
> apply only to the solver branch.

## The number of lights open at arming does not predict the freeze (2026-12-11)

`WAVE-47` · 2026-12-11 · **refuted** (the two runs `20261211-160602-726Z` and `20261211-160704-379Z` had motivated the hypothesis; the day's 123 logs refute it)

**The fact.** Two back-to-back runs, same build, same config, same boot. All geometry fields are identical: recycled
victim, `candidates=8/8`, `delta=-0xbe40`, `7 cached of 7`, pin `delta=0xc40`, `settled=0x1000`, `moved=1`,
`applied=yes opens=4 back=0xfa0`, `release=0xfa0 apply=0xfa0 clones=0x20`, `drainers=4`, `scheduling=28,28,28,29`, except two:

| field | shooting run | freezing run |
|---|---:|---:|
| `drains=` (number of light storages open at wave time, `readbackDrains = mixLights.length`) | **48** | **42** |
| heap base | 0x1a2f10 | 0x1ad350 |

The frozen run stops after `drainers launched=0/0 polls=0`, so in the wave itself, not at re-arming. The clean run goes
to completion and reads `charges=0x15b0,0x650 dose=in-band parked=1/2 readback=original`.

**What this changes.** Nothing through this field. Extended to all logs of the day (123 files carrying a `drains=`), it does not
separate the two populations:

| group | n | min | p25 | median | p75 | max |
|---|---:|---:|---:|---:|---:|---:|
| shooting runs | 104 | 6 | 42 | 98 | 150 | 224 |
| frozen runs | 19 | 16 | 46 | 99 | 181 | 215 |

The tails are even inverted: 9 frozen runs out of 19 read `drains >= 150`, versus 26 out of 104 for clean runs. The 48/42 pair was
a coincidence, and `drains=` must no longer serve as a predictor. On the other hand, freezes cluster in time (seven between 08:09 and
08:54, seven between 15:50 and 16:07, the rest isolated), which points back to boot state rather than a run field: see [`state.md`](state.md).

---

## The freeze follows the trigger's in-frame release, not the pinned core: 10% in payload shot, 54% with the production form (2026-12-11)

`WAVE-48` · 2026-12-11 · measured (165 runs of the day, all on `core5`, grouped by the `Arming the solver wave` line)

**The fact.** All runs of the day pin their workers on the same core (`cores seen: [5]`), so pin alone cannot explain the freezes.
Grouped by the only field every run writes, the arming line, present even when the run freezes before the first shot, the rates separate:

| configuration | freezes |
|---|---|
| shot from payload after poll, uniform priorities (3 guards) | **14 / 140 = 10 %** |
| in-frame release, uniform priorities (2 guards) | ~1 / 3 = 33 % |
| in-frame release **and** trigger one notch below the guards | **7 / 13 = 54 %** |

The priority notch, which was supposed to guarantee that the guard reaches its `send` before the trigger is scheduled (WAVE-45), is
**not demonstrated** to worsen it: 2 freezes out of 3 with no notch, 7 out of 13 with. The two cells do not separate at these
sizes. The common factor to all configurations that freeze is the in-frame release itself, and the "production" form reconstructed here
is therefore not their full mechanism: they still have the bottleneck and protected roles, the `workers-join` gate, and in-band release.
The priority notch was tested **alone** the same day (session `priosolo`, logs `20261211-161335-915Z`, `161429-695Z`, `161447-646Z`):
shot from payload, trigger at `base + 1`, three runs, **zero freeze**, and the shot that lands reads `wakeUs=141`, in the range of the payload
shot (165-283). It therefore does not reproduce the in-frame rate and does not cost latency. Sizeable caveat: three runs do not distinguish
9% from 30%, so "no evidence of harm" and not "proven safe".

**What this changes.** The shot from payload is the only form at 10%, and it must serve as the baseline. A next in-frame attempt must be judged
on this rate, not on a three-run session: at 54%, three clean runs have less than one chance in ten of happening. Method trap to
remember: never group runs by a post-shot field (`wakeUs`, `charges`, `parked`): runs that freeze before the first shot do not have one,
and the sample biases toward survivors.

---

## Multi-shot is dead: as soon as `SWEEP_ATTEMPTS_PER_F = 2`, the console freezes on the run's first attempt (2026-12-11)

`WAVE-46` · 2026-12-11 · measured (sessions `repeat4`, `eco`, `frames`, `bisect1`; logs `20261211-155159-927Z`, `20261211-160013-531Z`, `20261211-160203-694Z`)

**The fact.** One attempt per payload execution is reproducible: `prio` did 3 runs × 1 shot, `slim` 3 runs × 1 shot, all clean. As soon as one execution chains
two attempts, the log stops before the first `Sweeping f=` line, so on the run's **first** attempt:

```text
17:02:37.020 Sweeping the grid: f=0 repeat=0 composing
17:02:37.026 Sweeping the grid: f=0 commit launched=1
17:02:37.029 Sweeping the grid: f=0 drainers launched=0/0 polls=0
   ← nothing
```

Three guards changed nothing: waiting for the completion bytes before re-arming, joining threads, then reading the **last tick of each frame**.
The third was irrelevant: the `done=g2:0` field that motivated the lead is the completion byte (hence a still-parked handler), not the tick,
and all `doneUs` of the runs concerned were populated. A new payload execution does start over, frames are new instead of being rewritten,
but **the cause is not established**: over the day's 123 logs, a frozen run follows a run that left handlers parked in 6 cases out of 12 (50%),
versus 20 out of 68 (29%) for clean runs. The gap is suggestive, not significant at n=12, and six freezes follow a run with `parked=0`.
Parking is therefore not the demonstrated trigger; it remains a possible factor among others (WAVE-47, [`state.md`](state.md)). Production
does not run this risk because its 7 waves each have their own frames and its `workers-join` gate waits for all workers before the next.

Second result of the same day: **skipping construction of the 4 drainers when the plan selects none also freezes the first shot**
(`drainers=0` at arming, log `20261211-160203-694Z`), whereas `drainers=4` did 3 clean runs. The wave depends on the pages the drainers
reserve during construction: their absence shifts the heap that release materializes.

**What this changes.** Do not try to do multiple shots per execution, nor save on drainers: both cost a freeze. One shot per execution is the
only form measured safe, so a sample costs a reboot or one more run. And a future handle gain must preserve exactly the
allocations of `preparePlacementWave`, not only their use.

---

## Trigger one notch below the guards, signaled by the last guard in its frame: 10-27 µs latency (2026-12-11)

`WAVE-45` · 2026-12-11 · measured (session `prio`, logs `20261211-154651-754Z`, `20261211-154745-165Z`, `20261211-154802-488Z`)

**The fact.** Two changes together, the exact production form: the last guard signals `FIRE_GATE` just before its `send`, and the trigger is
created one notch **below** the guards' priority (`scheduling=28,28,28,29`, base 28 being the floor allowed by `svcCreateThread`,
WAVE-41).

| run | `wakeUs` | copies | guards inside at snapshot | charge |
|---|---:|---|---|---:|
| 1 | 11 | 4298..4658 | **2 of 3** | 0xfb0 |
| 2 | 10 | 4535..5211 | 0 | 0x1610 |
| 3 | 27 | 4405..4747 | 0 | 0x15b0 |

Against 165-283 µs (`slim`, 3 shots) when the payload shoots itself after a poll, and **2 freezes out of 3 shots** for the same in-frame
signaling at equal priority (`inframe`, `stable`). Production writes it in its own code: the trigger has the lowest priority on the pinned core,
so the guard reaches its `send` and blocks there before the trigger is scheduled; the gate means "each guard has reached its request", not
"has finished". Production guards do not last longer than ours: they return `0x202` in ~280 µs, like ours, and the margin production
measures (`hole.end - guard1.start`, threshold 300 µs, 686-1844 µs over 6 waves) comes from scheduling, not duration.

**What this changes.** Trigger latency is no longer a window problem, but **the safety announced here is refuted by WAVE-48**, which
measures freeze rate per configuration: 10-27 µs leave the whole chain (300-850 µs) in the dose when guards park. The next lever is no longer
time, it is geometry: `parked=2/2` coexists with `charges=0x1350` as with `0xfb0`, and ALLOC-82 says a class 42 chunk take is invisible to
`cmd 1009`; `charges` therefore does not count the dose, only `parked` proves it.

---

## A guard handler returns in 260-300 µs regardless of its path, count, or spacing (2026-12-11)

`WAVE-44` · 2026-12-11 · measured (sessions `clock`, `threeug`, `realpath`, `slim`, `oneguard`; logs `20261211-152013-273Z`, `20261211-153944-603Z`, `20261211-154234-836Z`)

**The fact.** A guard's tenure, measured by its frame tick (`launchUs` -> `doneUs`), stays between 250 and 305 µs in all forms tried,
while the commit holds the save mutex 13.8 to 25.8 ms (`tailUs=13800`, session `realpath`):

| form | tenure |
|---|---:|
| missing source (`/NS2_PLACE/absent0`) | 254, 256, 260 µs |
| source = real file of the locked directory (`/NS2_PLACE/fill0`) | 265, 285, 287 µs |
| 1 guard, 2 guards, 3 guards | same family |
| spacing 0/150/300 µs | 256, 283, 260 µs |

One run out of about thirty held 1308 µs (`slim` run 3). The handler returns `0x202` (path not found) in all cases, exactly like production
guards, so the rename is served and refuses; it does not wait for the directory lock.

**What this changes.** "Make the guard last longer" is not an available lever: neither path, count, nor spacing moves it. Production tenure
comes from its roles that occupy the service in front of the guards, not from the guards themselves. And because tenure is short, everything
that must be in the dose must enter in the ~300 µs after the guard enters: it is scheduling that decides (WAVE-45), not composition.

---

## The 15 ms release lead freezes the console at flush: the wave goes no further than drainer launch (2026-12-11)

`WAVE-43` · 2026-12-11 · measured (session `lead15`, log `20261211-144548-223Z`)

**The fact.** `RELEASE_LEAD_NS = 15 ms`: the host sleeps 15 ms after launching the commit, then opens the drainer gate and the guards'
gate. The log stops dead:

```text
15:48:43.989 Launching the wave: ... prio=28->28 commit=28
15:48:43.997 Sweeping the grid: f=0 commit launched=1
15:48:44.013 Sweeping the grid: f=0 drainers launched=1/1 polls=0
```

No `Sweeping f=`, no `Cleanup complete`, console frozen. The 56 writes finish ~16.6 ms after commit launch, so 15 ms places drainer
and guards right at flush. Their handlers allocate there, block on the save mutex; trigger copies queue behind the same mutex; `cmd 10` waits
for renames in flight. Probable deadlock, hard reboot required.

**What this changes.** The "extend tenure through flush" path is refuted. The 2 ms lead, during the write stream, is the only one measured
safe. Production's longer tenure comes from its extra roles (bottleneck, fragments, canary), not from flush. The next lever is the production
form with one copy per wave and the 2 ms lead, or a parking auxiliary that holds the mutex during writes.

---

## Lowering the commit to `base + 1` does not move the trigger: the fire gate refuses, guards finish at 4.8 ms and the trigger leaves at 5.96 ms (2026-12-11)

`WAVE-42` · 2026-12-11 · measured (session `prio2`, log `20261211-143739-333Z`)

**The fact.** The session applies `prio=28->28 commit=29` (trigger and guards at base, commit one notch below). Only one of the three runs
places a victim. The wave reads:

```text
guards=2/0 parked=0/3 done=g0:1,g1:1,d0:1 charges=0x8f0,-0x80 dose=chunks
copyUs=5962..6405   doneUs=d0:3624,g0:4822,g1:4790
writes=e17:4f434653/2eea02,... ×7   Passing the fire gate: path=blanked
```

The fire gate refuses the shot: the path head is blanked, the 7 sends return pin code `0x2eea02` instead of copy code `0x2eec02`, and
`readback=original` is trivial. `copyUs` measures the blanked sequence, not a copy. Guards finish at 4.79/4.82 ms and the trigger leaves at
5.96 ms: commit at 29 did not advance it, it delayed it. `charges=0x8f0` (n≈4) and `dose=chunks` also say the page was not
carved: the lower-priority commit did not hold the save mutex at the useful moment.

**What this changes.** The "lower the commit" path is negative: it does not move the trigger and it weakens parking. The next variant is
the other core for the trigger, or the production form with longer guard tenure. The fire gate refusal is a safety success: no shot spent.

---

## The trigger cannot exceed base priority: `svcCreateThread` refuses `base - 1` with `0xe001` (2026-12-11)

`WAVE-41` · 2026-12-11 · measured (session `prio1`, log `20261211-143407-727Z`)

**The fact.** The session launches the trigger one notch above base (`prio=28->27`, `TRIGGER_PRIORITY_DELTA = -1`).
The worker is not created:

```text
Wave worker not created: role=trigger rc=0xe001
```

The trigger's 7 sends stay at the sentinel (`trig=0x76543000,...`), replies are zero, `copyUs=unread`, `started=0 done=0`. The wave runs
without a trigger: the `readback=original` of this run is trivial and says nothing about geometry.

**What this changes.** The borrowed priority (28) is the process **floor**: you do not create above it. The order "trigger above commit"
cannot be done by raising the trigger. Two paths remain: lower the commit to `base + 1` while keeping the trigger at `base`, or change
core for the trigger. The "higher-priority trigger" path is closed by the kernel, not by the scheduler.

---

## The 7-copy trigger starts after guard completion: sends last 0.32-0.59 ms, the delay is thread startup (2026-12-11)

`WAVE-40` · 2026-12-11 · measured (session `diag7`, logs `20261211-142131-748Z` and `-142213-092Z`)

**The fact.** 5 runs on one boot, 3 without a victim (the boundary drill drools without a front) and 2 shots. Both shots read
`guards=2/0`, `done=g0:1,g1:1,d0:1`, `charges=0xf50`, `readback=original`, and above all:

```text
run 2  doneUs=d0:3574,g0:4948,g1:4906   copyUs=4930..5249  d=85,41,38,40,38,37,39
run 4  doneUs=d0:3528,g0:4576,g1:4555   copyUs=4653..5245  d=76,45,71,42,41,156,161
```

Run 4 is clean: `copyUs` starts at 4653 µs, after both guards (4576 and 4555), so the 4 chunks are returned before the first send. Run 2
is partial: 4930 > 4906 (g1) but < 4948 (g0), so 2 of the 4 chunks are already missing. In both cases the end of the sequence (5249/5245)
follows both completions. The deltas sum to 0.32 and 0.59 ms: the 7 sends do not take the estimated ~2.1 ms. The delay is the
**trigger thread startup**, ~2.7 ms after the fire gate (`fire=2/2@0`, which passes on the first poll).

**What this changes.** The 7 copies / 1 release form is refuted by measurement, but the production form with one copy per wave does not
fix this delay: the first copy would leave at the same instant. The next lever is trigger startup (priority or core distinct from commit) or
guard tenure (flush), not copy count. The `charges=0xf50` (n≈5) say nothing about `f=2`: the guards' chunks had already been returned when
the counter read.

---

## In-band release returns the page in ~1.6 ms: 128 CloseObject from three native workers are worth one group `CloseObject` (2026-12-11)

`WAVE-39` · 2026-12-11 · measured (logs `20261211-132859`, `-132959`, `-133017`)

**The fact.** The wave's release role sends the 128 `CloseObject` of the block from three native workers, each request restored from a
prepared table (the commit law: a request packet carries its reply after a send). Three runs:

```
Releasing the page in band: refused-road slices=8 delta= 0xe10
Releasing the page in band: refused-road slices=8 delta= 0x560
Releasing the page in band: refused-road slices=8 delta= 0x11d0
```

`8` slices of 200 µs = **1.6 ms** up to the last completion, and a page delta in all three cases. The 128 closes therefore fit in a read
window, without the host cost (JavaScript `closeChildren` measured ~0.3 ms per close, about ~38 ms for the same block).

**What this changes.** Release can live **inside** the wave, between saturators and guards, as in the fork. It was obstacle U4 of the
saturation design; it is lifted, and the role is reusable as is.

**What this does not change.** 1.6 ms remains longer than the ~2 ms tenure of a short rename (WAVE-38) minus allocation time: the margin to
fit saturators + release + guards in a single window is on the order of 0.2 to 0.4 ms, on a hold that varies from 11.9 to 25 ms from one
boot to the next (WAVE-25). Release is viable, the chain around it is not.

---

## A rename on missing path holds its chunk ~2 ms: the loop that measures it costs 4, so sequential saturation accumulates nothing (2026-12-11)

`WAVE-38` · 2026-12-11 · measured (logs `20261211-132510`, `-132602`, `-132619`, `-132859`, `-132959`, `-133017`)

**The fact.** Five short saturators (rename `0x301` source, destination under `0x2FF`, one class 42 chunk each) launched one by one,
with a counter read between two launches, under a commit whose measured hold is **29.1 / 29.8 / 29.3 ms**:

| what is measured | value | how |
|---|---:|---|
| handler duration | **~2 ms** | `done=1` at each read, take ~4 ms after launch |
| loop cadence | **~4 ms** | 2 ms of `F_Sleep` + ~2 ms for the counter read |
| cumulative chunk hold | **0** | each handler returns its chunk before the next takes its own |
| commit hold | 29-31 ms | the parking engine lives, it simply serves no purpose here |

The five completions fall at 4.4 / 7.6 / 11.4 / 15.1 / 19.5 ms and are spaced by the launch cadence, not grouped: each rename waits for
its turn and leaves, none stacks behind a queue.

**The law.** Saturation by renames cannot be measured in sequence: the read used to count costs twice the tenure it observes. Reading between
two launches **is** what prevents accumulation. It is the WAVE-27 mechanism taken from the other end: there, drainers launched first
returned their chunks before the scratch; here, the next launch always arrives after the previous one returns.

**The contrast that matters.** Guards of the same corpus hold 4.5-6.1 ms (WAVE-35) with the same request family, but two chunks each and a
destination `0x301` instead of `0x40`. Handler tenure is therefore not a request constant: it depends on its copy load. A long saturator
would hold longer, and would cost the carve ambiguity the design wanted to avoid.

**What this leaves.** To empty the list at the moment of the guards, either allocate everything in the same window (no accumulation to
measure, hence no possible accuracy: see WAVE-39), or have no list to empty (the fork's page fabrication). The intermediate state
"drain, count, drain" is closed by this measurement.

---

## (merged) The flush gate parks handlers but moves the trigger copy: "shared save mutex" reading (2026-12-12)

`WAVE-36` · 2026-12-12 · **merged into** the `WAVE-36` entry below (same day, same corpus `122614/122730/122742`): the measured facts
are identical (handlers done 26.3-27.8 ms, fire gate refused ×3, `parked=0/3`, charges chunks); the mechanical reading "copies share the
mount save mutex and land after the guards" is kept there as one of the two unresolved readings: the three shots having been refused
(WAVE-37), no scratch was requested and the dose cannot separate them.

---

## The guards do not park on the commit: they are served in the queue of the 56 writes, which now lasts only ~5 ms, and the snapshot loses it by about 1 ms (2026-12-12)

`WAVE-35` · 2026-12-12 · measured (logs `20261211-113935`, `-113810`, `-113910`, `-111418`, `-111534`, `-111547`, `-115546`, `-115952`): **consequence corrected on 2026-12-12**: the flush gate recommended at the end of the entry was tested by WAVE-36 (`parked=0/3`, three shots refused by the fire gate) then reverted to `RELEASE_LEAD_NS`; the current reading of parking is the second WAVE-35, lower in this file. The measurements below (guards served at 4.5-6.1 ms during the flow) remain valid

**The fact.** The config 8 writes at arm + 56 in the wave gives a commit of **~25 ms** (`hold=782955-804187t`), of which **~14.6 ms of flush**
(`cmd 10`) and ~10 ms of writes. The guards are **never** held by this flush: their `doneUs` are **4.5-6.1 ms** in the eight measured
trials, and `parked` depends only on the position of the trigger snapshot relative to that completion:

| log | total commit | guards `doneUs` | `parked` | charge |
|---|---:|---:|---:|---|
| `113935` run 3 | 25.05 ms | 6.14 / 6.12 ms | 2/2 | `0x1680` page |
| `111547` run 3 | 25.52 ms | 5.38 / 5.35 ms | 2/2 | `0x1c10` page |
| `113810` run 1 | 25.64 ms | 4.58 / 4.56 ms | 0/2 | `0xf50` chunks |
| `113910` run 2 | 25.70 ms | 5.17 / 5.09 ms | 0/2 | `0x15b0` page |
| `111534` run 2 | 25.73 ms | 4.73 / 4.69 ms | 0/2 | `0xf50` chunks |
| `111418` run 1 | 25.08 ms | 5.01 / 4.95 ms | 0/2 | `0x1610` page |
| `115546` run 1 | 26.03 ms | 5.47 / 5.45 ms | 0/3 | `0xf50` chunks |
| `115604` run 2 | 25.00 ms | 5.09 / 5.07 ms | 0/3 | `0xf50` chunks |
| `115622` run 3 | 25.67 ms | 5.02 / 4.83 ms | 0/3 | `0x15b0` page |

**The guards' window is queue time behind the writes, not a mutex hold**, and it is now the size of snapshot latency. `parked` depends on
the **two** sides of the race: `115546` (5.47 ms completion) reads 0/3 whereas `111547` (5.38 ms) reads 2/2; the position of the trigger
snapshot also moves from one run to the next. Completion alone does not decide. WAVE-28 measured 13-16 ms on the state of 2026-12-09;
the current state serves the same queue in ~5 ms.

**The snapshot.** The trigger copies the `DONE` bytes right after its seven header-install sends, about ~2 ms after fire, itself ~2-3 ms
after burst start. The fire gate refuses `guard-completed` when its own check lands after a completion (warm run of 2026-12-12: commit at
0.28 ms, guards at 4.6 ms, refusal).

**The arm writes do not dirty the trial.** Config `COMMIT_ARM_WRITES=64` of 2026-12-12 reads a commit of **0.28 ms** (`hold=8819t/282us`):
the 64 blocks written at arm are flushed during the ~10 s of the pipeline, and `cmd 10` only flushes the dirty rename block. Only the 56
wave writes dirty the flush.

**Consequence.** To park deterministically, handlers must arrive **behind** `cmd 10`, not during the writes: a flush gate signaled by the
commit worker just before its `cmd 10`, and the host releases drainers and guards after it. Their window becomes the ~14.6 ms flush, far
beyond snapshot jitter. The current order, which places them in the burst, is a race of about 1 ms.

---

## The fire gate refuses shots without dose: 20 runs of the corpus never spent their copy, their readback is trivial (2026-12-12)

`WAVE-37` · 2026-12-12 · measured (grep "fire gate refused": 20 logs of 2026-12-11, including the three `122614/122730/122742` and the first warm run `115952`)

**The fact.** The fire gate does its job: when its check reads the `done` bytes of guards already placed (`guard-completed`) or the finished
commit (`hold-closed`), it blanks the trigger path head: "the shot is not spent". Twenty runs of the corpus were refused this way, including
the three of the "gate flushed" form and the first warm run. On a refused shot, the kernel refuses the empty path **before allocating**:
no scratch is ever requested.

**Consequence for the corpus.** (1) The `readback=original` of a refused shot is trivial: it says nothing about placement; any miss statistic
must exclude these runs (WAVE-32 already explained others by `SWEEP_MAX_F = 0`). (2) The `dose` of a refused shot reads only the wave's own
allocations (drainer, guards, commit), not scratch: it remains a reader of f, but it cannot settle scratch/guard order. That is why the
"inversion certified by dose" reading of WAVE-36 is withdrawn: the three runs that carried it did not shoot.

**What remains open.** The micro-mechanism of the refusal on the "gate flushed" form (the check reads guards done while their chains tick at
27.1-27.5 ms) is not elucidated; the simplest candidate is the actual duration of fire loop slices (re-signal + 20 µs sleep per call_rop).
The instrument that settles it: count `fireLaunched`/`fireAttempts` in the refusal note, and a tick in the trigger frame around the first
copy if the form returns.

---

## The "flushed" gate blocks handler startup until the end of flush: guards allocate only at ~25.7 ms, scratch/guard order is not settled (2026-12-12)

`WAVE-36` · 2026-12-12 · measured (3 runs `122614`, `122730`, `122742`, form ARM=8/WAVE=56 + release at `GATE_COMMIT_FLUSH`)

**The fact.** The 2026-12-12 update restored the 56 in-wave writes citing WAVE-35 ("the 64-at-arm variant read a
0.28 ms commit"), and the engine did return: hold 24-25 ms on the three runs. It also moved rename release to a second gate signaled just
before cmd 10 ("their renames queue behind the flush"). Measured result: `flushed=83` (writes run [0; ~16.6 ms]), then EVERYONE is served in
~2.5 ms at the end of flush: drainer done 25.8-26.4 ms, guards 27.1-27.8 ms, copies finished ~27.4 ms; and the verdict lands: `parked=0/3`,
`dose=chunks` 3/3, `readback=original` 3/3.

**The measured mechanism.** Behind the gate, renames and copies leave together (~16.6 ms) and wait throughout the flush; no handler starts
before its end (~24.9 ms). The doneUs then say: drainer served [24.9 → 26.3], guard handlers started ~25.7 (27.1-27.5 minus ~1.4 ms of
handler), so guard startup is delayed by ~23 ms by the gate, and the aim requires the opposite (guards allocate BEFORE scratch).

**What these runs do NOT say.** The three shots were refused by the fire gate (`guard-completed` ×2, `hold-closed` ×1,
WAVE-37): no scratch was requested, so `dose=chunks` certifies NO scratch/guard order; it reads only the wave itself. The reading "scratch
goes first" remains a derived hypothesis (copies are served as soon as flush ends, before Mutex-save renames), opposed to the reading
"copies wait on the same save mutex and land after the guards": neither is settled by this corpus. The discriminator, if the form returns:
a tick in the trigger frame around the first copy, read against guard doneUs.

**The counterpoint that saves the law.** The only `geometry=proven` attempt in the corpus (12:39:54) had renames released at +2 ms INSIDE
the write stream (the old `RELEASE_LEAD_NS`): writes hold one worker at a time, the pool remains free, handlers start at ~2.2 ms, allocate
their chunks, then park on the save mutex; copies then pass and scratch finds the empty list. The flushed gate forbids exactly this regime.

**What the next agent must do with it.** Restore release in the write stream (the 2 ms `RELEASE_LEAD_NS` after byte `launched`), not at the
flushed gate: park must come from the save mutex while handlers are already started, not from a queue that delays their startup. **Done on
2026-12-12: the revert restored `RELEASE_LEAD_NS` and removed the gate**: the choreography returned to that of 12:39, the only
`geometry=proven` in the corpus.

---

## Guard parking lives from dirt placed INSIDE the wave: the ARM=64/WAVE=0 form killed it (hold 0.28 ms, dose=chunks 3/3, no carve) (2026-12-12)

`WAVE-35` · 2026-12-12 · measured (warm session of 2026-12-11 13:00, logs `115952-286Z`, `120054-053Z`, `120111-401Z`;
full analysis in [`../PARKING-WAVE-ANALYSIS.md`](../PARKING-WAVE-ANALYSIS.md))

**The fact.** The warm session is the only one in the corpus to have run the ARM=64/WAVE=0 form (the `Dirtying → Arming` interval there reads
66 ms versus 31-39 ms for the form with 8 arm writes, consistent with 56 more sends at ~0.6 ms). It measures three times in a row: commit
`hold` 0.28-0.43 ms (versus 25 ms with the in-wave flow), `parked=0/3`, `dose=chunks`, charges 0x8f0-0xc20 under the band, no carve; run 1
was refused by the fire gate (guard-completed, WAVE-37, shot unspent), runs 2-3 left and missed.

**The mechanism.** Guard parking has only one engine: the commit's write flow **inside** the wave (56 writes to distinct blocks, ~10 ms, save
mutex held block after block, WAVE-25) followed by flush of freshly dirtied blocks (~14.6 ms). Guards are moreover served at 4.5-6.1 ms,
during the flow: in the cold-write form, flush never holds them, it is the flow that parks and flush is only the tail. Dirt placed at arm
perishes during the ~12 s of pipeline before the wave (service writeback; the payload has no `ipcCommit` between arm and sweep), so cmd 10
alone holds nothing, which WAVE-24 had already measured (`parked ≤ 1/4` whatever the lead). Warm-up at arm remains useful (in-wave writes
become fast and cmd 10 arrives early); it is moving the **dirt** that is wrong.

**The drainer is innocent.** Over the ~29 attempts of the day, predrain reads `d0:1` at snapshot 100% of the time: that is its design
(`expectedParked` = the 2 guards), and its lifetime window [~2.05; ~3.4 ms] covers guard arrival (~2.1 ms) everywhere. Stop looking for park
on its side.

**What the next agent must do with it.** Restore `COMMIT_WAVE_WRITES = 56` (keep `COMMIT_ARM_WRITES = 64` for warm-up): falsifiable
prediction hold ≈ 15-18 ms, parked 2/2 majority, dose=page. If `dose=chunks` persists at long hold (12:56:04/21 read it at hold 25 ms), it
is the f depth of class 42 free list that fails (deeper than the 2 predrain chunks), not timing; the lever is a class 42 drain, not a lead.
The double pass (S0c) builds f=0 but buys nothing on hold, and on its hot pass it requires `FIRST_ATTEMPT_DRAINER` off: at f=0 the
drainer's 2 chunks carve P0-P1 and shift scratch outside P.

---

## The "worker that never arms itself" was a byte read bug: the poll read slots 0..count-1, composition writes at the drainer index (2026-12-11)

`WAVE-34` · 2026-12-11 · measured (log `091555-*Z`, signal page dump)

**The fact.** `countLaunched(signal, GATE_DRAINER_LAUNCHED_BASE, count)` reads the first `count` slots of the base, assuming that the selected
drainers form a contiguous prefix. **They do not**: `planDrainComposition` picks the *short* drainer (index **3**) at odd f. The drainer
therefore writes its byte at `0x6b8` while the poll reads `0x6a0`.

The page dump showed it unambiguously:

```
f=1 launched=0/1 ... parked=1 started=1 done=1 idx=3 launchedAddr=0x6b8
page= 0x3f0:1 0x400:0 0x420:1 0x590:0 0x5c0:0 0x620:0 0x660:0 0x6a0:0 0x700:1
```

`parked`, `started`, and `done` were **right** because the note reads `drainer.parked` and `drainer.done`, the addresses carried by the
object; only the poll used fixed slots.

**What this explains retroactively.** The pattern "new index 0/8 armed, reused index 4/4, Fisher p=0.002" was neither an orphan nor a
warm-up: at odd f the composition selects `{0,3}` or `{0,1,3}`, the poll reads `{0,1}` or `{0,1,2}`, and the count lands exactly on the
observed values (0/1, 1/2, 2/3). **The workers armed just fine.** `polls=0` was also legitimate: about 4 ms separate launch from poll, plenty
to sign.

**Consequence 1: the reader is fixed.** `drainers.push({... launched})` carries the address, and the poll counts
`attemptDrainers.filter(d => read8(d.launched))`.

**Consequence 2: guards added the same day relied on a false measurement.** The `skip` on short launch, the `flush`+`join`, the `abort`
on unjoinable thread, and gate pulsing were all added for a failure that did not exist. They remain in place: `join` is a real protection,
`waitRawThread` existed and was simply not called; but they must no longer trigger, and a trigger is now a real signal.

**Consequence 3: earlier freezes are not elucidated.** The day's three software errors were attributed to a missing worker on the faith of
these counts. The cause remains to be established with a correct reader.

---

## Workers share their frames between attempts: an orphan validates the next attempt's launch and its frame is rewritten under it (2026-12-11)

`WAVE-33` · 2026-12-11 · measured (logs `083735-276Z` and `090552-169Z`) + read in the code

**The fact.** `makeWaveWorker` allocates **one** frame, **one** 64 KiB stack, and **one** handle buffer per worker, once in `prepareWave`.
Each attempt reuses them: `launchWaveWorker` does `GADGET_MEMCPY(frame ← backup)`, `createRawWorker` **memsets the stack**, then starts a
new thread. `selectDrainers` returns the same objects from one f to the next, and **both guards are relaunched on each attempt by
construction**. Until this evening, **nothing joined the threads**: `waitRawThread` exists in `src/core/threads.js` but the example did not
call it.

**Proof 1: an orphan validates the next attempt.** In `083735-276Z`, `f=1` reads `drainers launched=0/1 polls=100` (the drainer never
signed), and `f=2` reads `drainers launched=1/1 **polls=0**`: the byte was armed **before the first poll**. Impossible for a thread created
just before, unless the orphan of `f=1` woke when `f=2` reopened the gate. **So arming verdicts can be false**, and `polls=0` is not a proof
of health.

> **Corrected by WAVE-34 the same day:** this pattern was the poll read bug (composition writes at the drainer index, the poll reads slots
> 0..count-1), not an orphan; the workers armed just fine. Proof 2 (frame rewritten under a live thread) remains valid.

**Proof 2: the frame is rewritten under a live thread.** The `GADGET_MEMCPY` of `f=n+1` rewrites the frame that the orphan of `f=n` is
executing, and `createRawWorker` memsets its stack. It is a use-after-free. The day's three software errors (`084008`, `085228`, `085417`)
all die **one step after a reuse**, never during a first attempt.

**What is refuted.** Pulsing the gate (`SignalToAddress` on every poll slice, 100 pulses) **does not wake** the `f=1` drainer:
`090552-169Z` still reads `launched=0/1 polls=100`. So the race "signal lost before registration" (real elsewhere, `F_WaitForAddress`
being an *event wait*, comment in `FIRE_GATE`) is not the cause of that miss.

**Consequence for what follows.** An abandoned attempt leaves live threads that (a) can validate the launch of a later attempt, (b) have
their frame and stack overwritten. Any measurement of `parked` or `launched` taken after an abandonment is suspect. The next decisive test:
give the `f=1` drainer **new** frame and stack (`makeWaveWorker` rebuilt). If the wait works on a blank frame, reuse is the cause; otherwise
it is the wait primitive.

---

## The chain now delivers victims at 83% and fires a wave that cannot hit: `SWEEP_MAX_F = 0` condemns it to shoot cold (2026-12-11)

`WAVE-32` · 2026-12-11 · measured (26 waves of the day, including 23 successful without ever exceeding `n` cold)

**The fact, and it closes the miss loop.** All waves of the day, in every grooming config tried, ran with **a single attempt at `f = 0`**:

```
SWEEP_MAX_F = 0            SWEEP_ATTEMPTS_PER_F = 1        SWEEP_PARKING_RETRIES = 0
Sweeping f=0 repeat=0/1 drainers=0/0        ← the 26 runs, without exception
```

And `WAVE-30`, consequence 1, says exactly what that implies: **this configuration cannot shoot straight.** Sixteen copies, only one at
`n=9`. Reaching `T = f+4` requires an attempt already preceded (`f=2` on the way up) or a disposable warm-up attempt. A run with a single
`f = 0` attempt always shoots cold.

**What this explains, and what we had been looking for for weeks.** The day's 35 `readback=original hit=-1` are not a placement enigma: the
chain places the victim at `P+0x1000` **10 out of 10 times** when a front arrives, then fires a wave whose composition is documented as unable
to reach the dose. The lock was not grooming at all: it was in `SWEEP_MAX_F`.

**The fix is already written, in the repository, and has never been applied.** [`DECISIVE-RUN-PROTOCOL.md`](../DECISIVE-RUN-PROTOCOL.md)
prescribes a one-line diff (`SWEEP_MAX_F = 6`, climb `f = 0..6`, seven attempts, growing compositions up to `DRAIN_MAX_F = 6`), with
`SWEEP_ATTEMPTS_PER_F` and `SWEEP_PARKING_RETRIES` unchanged, and **one run per boot**, the statistical unit being the boot (ALLOC-51).

**Consequence for what follows.** Stop measuring victim rate: it is good (10/10 conditional on a front, 83% with priming). The next useful
run is the protocol one, on the wave. Note for interpreting it: `Checking the dose` takes the charge of the **last** attempt (WAVE-29
consequence 2), so dose is read on `Sweeping` lines, never on the final line.

---

## Four victims on the same boot: the wave of the 4th run freezes the console, at `Launching the wave`, with no error line (2026-12-11)

`WAVE-31` · 2026-12-11 · measured (one occurrence, logs `080810-609Z` → `080942-973Z`): the explanation "a worker never arms" of the third occurrence is **corrected by WAVE-34** (poll read bug: composition writes at the drainer index, poll reads slots 0..count-1); freezes remain unelucidated and the 3 runs per boot protocol remains provisional

**The fact.** Four runs chained on one boot, 2 s apart, all with a victim placed at `P+0x1000`. The first three fire their wave, read
`readback=original`, then `Cleanup complete` and `Executed successfully`. The fourth places its victim, launches the wave, and **the log
stops on the `Launching the wave` line**: no `Sweeping`, no `Triggering the copy`, no `Cleanup complete`. The console froze and had to reboot.

**What the 4th run's parameters say.** They are normal:

```
Launching the wave: guards=2 drainers=4 after-fill=0x1da250 wait=0x1da250
                    churn=0x0 base=0x1db1d0 release=0xfa0 apply=0xfa0 kick=-0x20 clones=0x2
```

Free is at 0x1da250, well above the wave floor 0x78000, so it is **not** a byte famine. Run 3 had also launched its own at
`after-fill=0x93810`, much lower, without freezing.

**What distinguishes the 4th run.** Its front landed at **index 13**, the earliest in the whole corpus, and its recycle took two takes
(`take 1 … recycled=check`, `take 2 … recycled=yes`), so the first anchor lost. Pin shows `classes=c3+4dc000`, a c3 rise with no
equivalent in the three previous runs.

**What to retain for the protocol.** Chaining runs on the same boot is not neutral: at the 4th victim, the wave froze. Sessions so far
stopped at 2 or 3 victims per boot. The provisional rule is therefore **3 runs per boot**, and reboot is not a comfort precaution but the
only exit from the freeze.

**Second occurrence, 2026-12-11 08:18 (log `081807-099Z`), and it does not look like the first.** Run 2 of the boot, front@212, victim
placed, then freeze at `Launching the wave`:

```
Launching the wave: guards=2 drainers=4 after-fill=0x7ac90 wait=0x7ac90
                    base=0x7bc10 release=0xfa0 kick=-0x20 clones=0
drains=215
```

Free at launch is **0x2C90 above the wave floor 0x78000**, and `clones=0`: the wave had no room to clone. The first occurrence instead had
`after-fill=0x1da250` and `clones=0x2`.

**What this excludes.** Free is not the discriminant: waves that worked cover `0x93810` to `0x1b3690`, and the two freezes land at `0x7ac90`
(inside, from below) and `0x1da250` (above). A byte threshold does not separate the two populations.

**What this leaves, and it is more worrying.** Both freezes are in runs that **follow a wave already fired on the same boot**; no run on a
fresh boot froze. But three other runs following a wave finished just fine. Out of ~12 runs following a wave, 2 froze: **~17%**. And
because priming raised the fired-wave rate from 40% to 72%, we **doubled exposure to an operation that freezes once in six**. So it is not
necessarily a new bug: it may be a preexisting wave risk that we simply reached less often.

**Third occurrence, attributed at the time to a missing worker; reading corrected by WAVE-34** (2026-12-11 08:40, log `084008-223Z`).
The protocol was running with `SWEEP_MAX_F = 6`, so seven attempts and drainers actually armed. Phase instrumentation named the exact
point:

```
09:41:13.502  Sweeping the grid: f=1 repeat=0 composing
09:41:13.506  Sweeping the grid: f=1 commit launched=1
09:41:13.521  Sweeping the grid: f=1 drainers launched=0/1 polls=100
              ← nothing more: the console died here
```

**The mechanism: a worker never arms, the poll exhausts its 100 slices, and the sweep continues anyway.** It then waits for a reply that
will not arrive. So it is neither a byte budget, nor a class, nor settle: it is a composition launched with a missing handler. Free was
`0x19c910` at launch, that is 1.6 MB.

**Why two occurrences out of three were at rank 2**: rank is only exposure. Each attempt arms workers, each can fail, and freeze follows the
number of attempted tries, not position in the boot. At `SWEEP_MAX_F = 0` there is only one attempt at `f=0` without drainer (no launch to
fail, hence the 26 morning waves without freeze); at `SWEEP_MAX_F = 6` there are seven compositions and up to three drainers. Moving to
seven attempts multiplies exposure by seven, consistent with 3 freezes out of ~30 runs before, and a freeze on the first boot after.

**Fix applied**: `if (drainersLaunched < attemptDrainers.length)` → `action=skip` and `continue`. An attempt whose worker did not sign has
neither a reply to wait for nor a composition to measure; reset at the start of the iteration releases what the attempt had armed. Still to
verify that the freeze does not return on the next boot.

**What remains unknown.** Why the worker never arms: service queue, priority, or the state left by the previous attempt. Counter
`polls=100` only says it exceeded its slices.

---

> **Table inherited from the single file before the 2026-12-07 split**: it covers only WAVE-01..30.
> The complete and up-to-date index of all facts lives in [`../FINDINGS.md`](../FINDINGS.md); entries
> WAVE-31..48 are indexed there, not here.

| ID | Date | Status | Fact |
|---|---|---|---|
| WAVE-30 | 2026-12-10 | derived | A run's first attempt loads 2 fewer chunks: T=f+2 cold, T=f+4 after an attempt; the single-shot config at f=0 leaves 0x660 below the aim |
| WAVE-29 | 2026-12-10 | measured | Dose is acquitted: three in-band doses, three missed shots with recycled victim |
| WAVE-28 | 2026-12-09 | measured | doneUs measure parking: drainers served in ~2.4-3.3 ms, guards held by the burst up to 13-16 ms; the fully parked f=6 reads original; parking cleared |
| WAVE-27 | 2026-12-09 | measured | Parking is an arrival-queue race: drainers (launched first) complete and return their chunks before scratch; their f is cancelled; doneUs instrument in the sweep line |
| WAVE-26 | 2026-12-08 | measured | Class 42 page return waits for nothing: head-return probe reads window +0xB0, demand +0x0 |
| WAVE-25 | 2026-12-07 | measured | Fork composition parks 2/2: 56 dirty writes folded into the commit, 14 ms hold |
| WAVE-24 | 2026-12-07 | measured | 200 µs lead changes nothing: guards do not queue behind the load |
| WAVE-23 | 2026-12-07 | measured | Block-only release returns exactly P, and carve has only P under the span |
| WAVE-22 | 2026-12-06 | measured | T2: opening 6 neighbors before the wave breaks production alias |
| WAVE-21 | 2026-12-06 | measured | The guard wave reads 0xCC0, and the fork gap does not work without its commit |
| WAVE-20 | 2026-12-04 | measured | Cache conditioning breaks the copy waves' trigger |
| WAVE-19 | 2026-12-03 | read | Five server workers, so delays remain the only inter-session order |
| WAVE-18 | 2026-12-03 | measured | No counter sees 0x330 chunks, and the wave returns its footprint |
| WAVE-17 | 2026-12-03 | measured | 0 µs trigger and 0x600 floor give 8 aliases out of 8 |
| WAVE-16 | 2026-12-03 | measured | One more IPC in the wave prelude costs aliases |
| WAVE-15 | 2026-12-03 | measured | Pin cost and tick frequency are no longer constants |
| WAVE-14 | 2026-12-02 | measured | The derived marker is inert on the calibrated build |
| WAVE-13 | 2026-12-02 | measured | Wave composition is part of calibration |
| WAVE-12 | 2026-12-02 | measured | Concurrency is required by the shape gate, not by chance |
| WAVE-11 | 2026-12-02 | measured | Opening trace fixes run geometry |
| WAVE-10 | 2026-12-02 | measured | Copy and address budgets are separate |
| WAVE-09 | 2026-12-02 | measured | Five warm-up waves: 4/6 alias-only |
| WAVE-08 | 2026-12-02 | measured | Two warm-up waves: second run 6/6 alias-only |
| WAVE-07 | 2026-11-30 | measured | Alias costs twelve waves and the heap reaches it reproducibly |
| WAVE-06 | 2026-11-19 | unqualified | Removing fillers (W7, W8) → 100% success |
| WAVE-05 | 2026-11-19 | unqualified | The 4 fragments are indispensable |
| WAVE-04 | 2026-11-19 | unqualified | Pre-reserve the group before candidate storage |
| WAVE-03 | ? | measured | Wave caps are per prefix, not per attempt |
| WAVE-02 | ? | measured | Wave concurrency cannot be removed, only bounded |
| WAVE-01 | ? | unqualified | The wave is already qualified without marker, and the lock is data |

---
## A run's first attempt loads two fewer chunks than the following ones: T = f+2 cold, T = f+4 as soon as an attempt preceded it; the single-shot config at f=0 therefore leaves `0x660` below the aim (2026-12-10)

`WAVE-30` · 2026-12-10 · derived (85 full-parking attempts out of 291 `Solver` runs of 09 and 10;
tables and method in [`WAVE-STATISTICS.md`](../WAVE-STATISTICS.md))

**The measurement.** Over the 85 attempts where all workers park, `n − f` takes only five
values, and two carry 80: `n = f+7` (43 times) and `n = f+9` (37 times), 2 chunks = `0x660`
apart and never in between (`ALLOC-72` for the scale). Under the aim model
(`T_hit = f+4` chunks held, plus the 5 of the trigger), `n = f+9` is the right dose and `n = f+7` the short shot. The law holds for
`f ≤ 4`; at `f=6` the level caps at `n=13` (15/16).

**The tie-breaker is precedence, not version.** At `f=0`, full parking:

| run | attempts | n=f+7 | n=f+9 |
|---|---:|---:|---:|
| late chain of 09, last attempt of a descent | 3 | 0 | 3 |
| P1 (12-10, descent 6→0), last attempt | 6 | 0 | 6 |
| P2 (climb 0→6, two repetitions), `f=0` = first attempt of run | 14 | 9 | 5 |
| P3 (single cold shot) | 11 | 7 (+3 at n=4) | 1 |

In P2, where the code does not change from one attempt to the next, the first attempt's `f=0` reads `n=7` nine times out of fourteen,
and the `f=2` / `f=4` of the same run read `n=f+9`.

- **Consequence 1: the evening config cannot shoot straight.** `SWEEP_MAX_F = 0` with one attempt
  always shoots cold: 16 copies, only one at `n=9` (one `0x1d60`, at `+0x150` jitter). To
  reach `T=f+4`, you must shoot on an attempt already preceded (`f=2` on the way up) or prime the
  window with a disposable attempt before the shot.
- **Consequence 2: the dose line does not say what it looks like it says.** `Checking the dose`
  takes the charge of the **last** attempt, verified on 41/41 copies. In P2 it announces
  `0x2270`/`0x28d0` while the `f=0` of the same run read `0x1610`. Any dose statistic is
  read on `Sweeping` lines, never on the final line.
- **Consequence 3: the dose deficit is not the miss.** Ten copies were shot at `n=f+9`
  (3 on 09, 6 in P1, 1 in P3) and all read `original`. Fixing the deficit is necessary, not
  sufficient (`WAVE-29`).

---
## Dose is acquitted: three in-band doses, three missed shots, each with a properly recycled victim (2026-12-10)

`WAVE-29` · 2026-12-10 · measured (logs `124322`, `125318`, `125416`)

| run | crossing | victim | dose | readback |
|---|---|---|---|---|
| 13:44 | drain 302, front@124 | take 2 `0x10` | `0x1c10,-0x80` in-band | original |
| 13:53 | teardown, front@38 | take 1 `0xc0` | `0x1c10,-0x80` in-band | original |
| 13:54 | teardown, front@34 | take 2 `0x10` | `0x1c10,0xc20` in-band | original |

- The shot gate passes (`fire=2/2@1`), the dose is in `0x1500..0x2100`, and the copy reads `original`
  every time. The story "the out-of-band dose is the last obstacle" no longer covers the observed mode.
- The day's fourth shot froze the console at the first sweep line (f=6, `charges=0x1f40,-0x80`),
  the known fragility, not a measurement.
- **At corpus scale** (291 runs of 09 and 10, 41 copies shot): 10 copies carry the aim dose
  (`n = f+9`), all 41 read `readback=original`. The verdict of these three runs holds on one more order of
  magnitude, and the two-chunk short shot of `WAVE-30` is a config bug separable from the miss.
- **Consequence**: the failure is upstream of the dose. The two addresses that decide the hit are read nowhere:
  the victim descriptor address (placement) and the guard page address (wave geometry, whose
  scratch is `page + 0xcc0` and the copy `page + 0x1000`). A `readback=original` does not
  distinguish the two, and `VICTIM RECYCLED at P+0x1000` is a construction deduction, never a reading.
- **Follow-up**: an address oracle before any other dose or composition knob.

---
## doneUs measure the anatomy of parking: drainers served in ~2.4-3.3 ms, guards held by the burst up to 13-16 ms -- and the fully parked f=6 reads original (2026-12-09)

`WAVE-28` · 2026-12-09 · measured

Log `logs/20261209-112158-603Z.log`, freeze placed on arrival, first complete run under freeze
(full sweep, clean resume, zero hang).

- **A drainer rename service takes ~2.4-3.3 ms** (drainer doneUs across the
  seven attempts: 2314-3270 µs from burst start). Guards complete at
  ~13-16 ms in most attempts, **held by the commit burst** (holdUs
  ~14-16 ms): they park because the queue holds them, not by chance.
- **Drainer parking is the snapshot-versus-completion race**: the trigger snapshot lands around ~2-3 ms; when it arrives before
  drainer completion, they park (f=6: 5/5, early snapshot; f=2: 3/3); when after, they do not park
  (f=5/4/3/1). Hundreds of µs of margin, exactly the marginal race of WAVE-24.
- **Parking remains a necessary condition, not a proven sufficient one**: attempt
  f=6, five handlers parked, dose formed, healthy transports, still reads `original`,
  BUT victim placement is broken in all attempts (ALIAS-39), so the miss is overdetermined and
  parking sufficiency is not evaluable on this run. The alias requires the AND of conditions:
  full parking AND the right f AND the victim placed; a parked miss does not clear parking any more than an unparked miss
  clears geometry (operator objection, accepted).

Consequence for the next agent: parking is reachable (f=6 did it) and its failure is measured; the race will play out
attempt by attempt once placement is fixed, and the `parked` verdict will describe each attempt alongside readback. The wall
to fix first remains placement (ALIAS-39).

---

## Parking is an arrival-queue race, and it is the drainers that lose it: an unparked drainer returned its chunks before the trigger scratch (2026-12-09)

`WAVE-27` · 2026-12-09 · measured

Two complete runs (logs `A-095647` hung at sweep, `102300` first end-to-end run).

- **The pattern**: guards park (launched last, still in flight at snapshot), drainers do not.
  On `102300`: f=6b `g=2/2 d=3/0`, f=5 `g=2/2 d=3/0`, f=3 `g=2/2 d=2/0`;
  the fully parked compositions (f=4 `4/4`, f=2 `3/3`, A2 f=6b `5/5`) are those where
  congestion held the drainers until the snapshot.
- **The mechanism is already written in the code** (commit worker comment): parking
  comes from the **queue behind the 56 writes**, not from a mutex: "released at the end of
  the burst, parked=0/5". An absent-path rename blocks on nothing: it stays in flight
  only if it waits for a worker behind the burst. Drainers leave 50 us before guards,
  so they have the longest window to complete, and completing, for a drainer,
  means returning its class 42 chunks to the free list.
- **The heavy consequence**: an attempt's f is held only if its drainers live
  until the trigger scratch. A drainer completed before scratch returns its chunks, the
  scratch serves itself from the old slab instead of carving, and the attempt fails, whatever f.
  If most attempts lose their drainers, **the sweep sweeps f while cancelling f at
  every step**, which would be a direct explanation of `readback=original` x9 with mechanically healthy waves (ALIAS-38).
- **Instrumented (implemented)**: each guard/drainer worker carries a `waveTick()` after its
  rename reply (`tickDone: 6`), and the sweep line shows `doneUs=d0:...` relative
  to commit burst start, next to `holdUs=`. The discriminating reading on the next run:
  a drainer completed UNDER holdUs never waited for the burst (pure arrival race),
  completed AFTER holdUs lost on hold length.

Consequence for the next agent: if `doneUs` confirms drainers completing under the
hold, fix leads are (a) tighten choreography so the trigger copies earlier
after drainer launch, (b) slow drainer handlers (paths that take a real lock),
or (c) arm more drainers than needed so enough survive to scratch. Do not fire more lotteries before reading a `doneUs`.

---

## Class 42 page return waits for nothing: head-return probe reads window +0xB0, demand +0x0 (2026-12-08)

`WAVE-26` · 2026-12-08 · measured

`logs/20261208-075729-500Z.log`: the head-return probe, three accounting samples around a
40 ms yield window, then a write beyond the end of the commit file (a 0x4000 block carve
in region B, invisible by construction), reads `window=+0xb0 demand=+0x0`. The `+0xB0` is the
documented transient of the request itself; the demand is not visible, as expected (`ALLOC-18`).

- **Nothing was waiting for return**: release of a class 42 page is synchronous in the
  module (`ALLOC-20`); the 0x1060 residue of run 20261207-200226 is not a "held" page but a
  **parked** block (merged with its next neighbor, not rebinned, invisible to the counter as to the next
  allocation). The probe's two hypotheses, window alone and multi-page demand, are dead: f=0 will
  not come from page return, it will come from filling (`used=5` -> unchaining).
- **On this boot, the wave itself declined**: `parked=1/2`, `dose=off-band`, `charges=0x1040,-0x250`; the
  folded commit's hold did only 11.9 ms (14.0 ms on the previous run) and one guard passed. The gate refused
  the shot, nothing was spent. The composition's parking margin is thin from boot to boot;
  that is exactly the variance the vendored fork absorbs with its 30 attempts per boot.

---

## The fork composition parks 2/2: the 56 dirty writes folded into the commit hold 14 ms (2026-12-07)

`WAVE-25` · 2026-12-07 · measured

`logs/20261207-200226-248Z.log`: with the fork's commit worker (56 one-byte writes at distinct offsets, then `cmd 10`, all in one frame
over two sessions), two guards at 0/50 µs, no load, the wave reads `parked=2/2 bytes=0,0` and `hold=14052 us`, the hold the fork
measures at 14.6 ms on this console (`WAVE-21`). Five concurrent requests (`launching=5`), the exact fsp-srv budget.

- **The port's original problem is solved**: the wave holds its chunks. Three compositions had failed before this one (cmd 10 alone
  behind a 1 MiB load: `parked≤1/4` whatever the lead, `WAVE-24`); what the others lack is not timing but the lock: it is the sequence
  of small writes to distinct blocks that holds the save mutex continuously, exactly as the fork repository comments.
- **The dose reads a carve with residue**: `charges=0x19c0,0x1060`, the second read keeping one page gap at base after guards return.
  Reading consistent with f=5: the two guards (4 chunks) and the pad (1) fill the class 42 head slab, and the trigger request carves the
  new page, P, the only free page under the span since `WAVE-23`. The trigger scratch would then be chunk 0 of P, d = 0x1000, a short miss
  expected at aim 0x340 (`readback=original`, `changed=0/11` ✓).
- **Consequence for the next agent**: shooting at `aim=0x340` requires scratch at chunk 4 of P with chunks 0-3 held below (f=0), not only
  because it is the fork geometry: a lower scratch makes the write cross free chunks, which corrupts the class 42 freelist and breaks
  header install writes themselves. At f=5, no arrangement of 5 handlers places the trigger at chunk 4; the open question is to empty or
  return the head slab, not to move the aim.
- The release line remains `close=0x1000 kick=0x0`: no regression of the `WAVE-23` fix, and no freeze on this run.

---
## The 200 µs lead changes nothing: guards do not queue behind the load (2026-12-07)

`WAVE-24` · 2026-12-07 · measured

`logs/20261207-194818-828Z.log`: with `RELEASE_LEAD_NS` at 200 µs (the guard-dose probe value) and the commit holding 6.6 ms, the wave
reads exactly the same table as at 2 ms (`parked=1/4 bytes=1,1,1,0`, `post=0x1cf0`, `readback=original`). Served guards return before the
trigger copy instead of queueing behind the commit.

- **The lead is not the operative variable in this composition.** The 200 µs setting came from the guard-dose probe (`WAVE-21`), but
  that probe ran with the fork commit: 64 one-byte writes then `cmd 10` in a single worker, save mutex held continuously for 14.6 ms.
  Here the commit is a lone `cmd 10` behind a 1 MiB write (the load), and absent-path renames queue behind neither.
- **Composition is the next lever**: return to the fork wave, 64 dirty writes folded into the commit worker, no load, two guards, is the
  only form where parking was measured reliable on this console (`live=2/2` three runs out of three), and the only one that fits the
  five-worker budget (`WAVE-19`: commit + 2 guards + pad + trigger = 5).
- Consequence for the next agent: stop touching the lead; parking is set by commit shape and the number of concurrent roles, not timing.

## Block-only release returns exactly P, and carve has only P under the span (2026-12-07)

`WAVE-23` · 2026-12-07 · measured

`logs/20261207-193721-566Z.log`: closing only P's slab at the wave (the 127 children plus the permanent, nothing else) reads
`release=0x1000 kick=0x0`, one page returned during yield windows, whereas full closure read `release=0x4c60 kick=0x7fe0` (about
`0xcb20`, thirteen pages, `logs/20261207-162259-069Z.log`). Parking pages freed at the wave were allocated at step 2b, under the
boundary: the class 42 carve, smallest-fit bottom-first, could take one of them instead of P, and all `readback=original` before the
change are compatible with scratch landed on a parking page.

Confirmed on a full run just after (`logs/20261207-194459-917Z.log`): `close=0x1000 kick=0x0`, no freeze, `readback=original` with
`parked=1/4`; freeze is therefore not systematic (1/2 boots), and the miss now rests entirely on the wave (guards not held, pad at 0x202),
no longer on release.

- **The fork premise is restored**: when guards arrive, the only free page under the span is P (the 256-page tail is above and is never a
  candidate in smallest-fit). It is the first port configuration where trigger scratch can land on the constructed page.
- **The old reading "closing the block alone returns nothing" was an artifact**: return is deferred to the allocation that asks for a page
  (`ALLOC-14`), and the kick at the time served its chunk from the class-2 freelist left by release 6a, so it never asked for a page. Game
  traffic during yield windows applies the return without any extra closure.
- **The same run froze after the wave** (`7 stage: trigger done=0 guards=0/0`: nothing returned in 330 ms, then post-wave readback
  blocked; `launching=9`, the pad was really in flight this time). The freeze class is known (`STATE-04`, `STATE-06`, `STATE-08`,
  `STATE-21`) but it is the first occurrence with carve on P: until readback returns a verdict, a freeze at readback can also come from
  overflow, which now touches the adjacent page; if span provenance is wrong, the 0x13 bytes of the header corrupt a live structure and
  readback freezes exactly there.
- **Consequence for the next agent**: keep the block-only composition (the fine and parking close at cleanup), count freeze rate over
  several boots before touching the wave, and judge geometry only on readback, never on the dip.

## T2: opening 6 neighbors before the wave breaks production alias (2026-12-06)

`WAVE-22` · 2026-12-06 · measured

`T2_READBACK_NEIGHBORS = 6` opens six `cmd 200` after the candidate, before the hole and the wave
(`logs/20261206-171023-231Z.log`). The six opens pass (`opened 6/6`), the candidate still costs `+0x1b30`, pin 6960, the 7 copy steps
pass, but the alias read is `original` at every rung: 0x670 (attempts 1-2), 0x1670 (3-4), 0x2670 (5), `miss=total`. The `T2 NEIGHBOR`
lines do not print: memory search is skipped when the alias is `original`. Attempt 5 moves the canary (`readfail=5`): hard reboot before
the next run.

- **The 6 neighbors (24 class 51 arrays) are not free**: production aliased 4/4 at 0x1670 without them. Their opening before the wave
  shifts the candidate span and the ladder no longer bites.
- T2 therefore does not prove `k=0`: first we must find an alias again. Next try: 2-3 neighbors, or open them after pin and before the
  candidate, or keep the production order and read the neighbors after the alias (the current discovery).
- Neighbor readback is placed after `Memory search is ready`; it does not run on an `original` readback. A next T2 must either bite the
  alias or read the neighbors before the decision to skip discovery.

## The guard wave reads 0xCC0, and the fork gap does not work without its commit (2026-12-06)

`WAVE-21` · 2026-12-06 · measured

`logs/20261206-125455-433Z.log`, plus `125445` and `125427`: three runs out of three with
`dip=0xcc0 dose=two gate=open`. The fourth (`125326`) read `0x660` before the start marker was added. The deltas of steps 1 to 6 are
identical to the byte from one run to the next, wave included: `close=0x0 kick=0x1000`, then `dip=0xCC0` on the guards' window.

- **Two `0x301` renames held together do weigh `0xCC0`** on counter `c5`, four class 42 chunks. It is the first direct measurement of
  the full dose; the dose probe had never seen it because it read after requests ended.
- **The fork's 150/300 µs gap does nothing without the commit.** A missing-path rename replies in under 100 µs: at 400 µs both handlers
  have already returned (`live=0/2`).
- **Pin and priority order guarantee send order, not dose.** On one core, one priority per role (`priority + index`, like production)
  makes guard1 leave once guard0 blocks in its `send`: the server then serves them one after another. Measurements over six runs per
  setting: staggered priorities and 0 µs gap, `0x660` 3/3; staggered priorities and 50 µs, `0x990` 4/6; equal priorities and 50 µs,
  `0xCC0` 5/6. Dose needs simultaneous arrivals, not an order: `WAVE_ORDERED_PRIORITIES = false` is the measured setting.
- **A completion byte is not enough as a witness.** Unset does not distinguish "not left yet" from "in flight", hence `live=2/2` at
  20 µs while the second guard starts at 50 µs. A start byte before each `send` is needed, otherwise the gate opens on a false positive.
- **The kick must precede the base read.** Closing the 128 chunks returns nothing and it is the next allocation that returns `+0x1000`;
  measured in the window, that return cancels the dose.
- **Decision gadgets exist in our own SDK.** The fork publishes the bytes of each function (`engine/switch2/app/thread-code.json`) and the
  same compiler emitted them on our side: `equal64` at `0x7ebdc`, `memoryEqual64` at `0x20ae50`, `memoryEqualValue64` at `0x7f18c`,
  `addMemory64` at `0x37bd64`, `memoryZero64` at `0x313e5c` (all relative to `sdk_base`, verified in the local SDK analysis (outside the
  repo) and each on a function boundary). The fork's `memcpy`, however, is **not** at the same place on our side and its pattern does not
  exist: the two SDKs are not identical, so we verify by pattern and never copy an offset.
- **A pattern found in the NSO is shifted by `0x100`.** The file carries a `0x100`-byte header before its first segment, so a pattern at
  file offset `F` is found at `sdk_base + F - 0x100` once mapped. Searching the file and using `F` as is lands on another function
  without raising anything: runtime byte verification showed it, on all four gadgets at once. `sdk_base` itself is found by
  `memcpy_addr - 0x5224E0`, so that file's offsets are all relative to mapped text.
- **A worker does not branch, but it chains.** `frameResultDest` gives the address where step i writes its result, and `frameArgSlot`
  that of an argument of step j: redirecting the first to the second makes the result the next argument. Any decision is built this way,
  without comparison or jump, exactly as the fork does with `{workerResult, bits}`.
- **The commit turns dose into a state.** With the fork commit (64 dirty blocks, `cmd 10` in the window, 2 ms lead),
  `logs/20261206-133027-523Z.log` gives `live=2,2,2,2` and `guards=0/0`: both handlers are still parked when the reader finishes at
  1.4 ms. Without it, the same wave read `live=2,2,2,0` and handlers had returned before 200 µs.
- **It pollutes the counter reading, however.** The same wave reads `first=0xD90` and `second=0x16B0`: flushing the 64 blocks returns
  memory in the window, so the dip is no longer `0xCC0` and band classification falls into `unexpected`. The fork reads its two
  `cmd 1009` from the trigger worker and compares to `0xCC0` plus transients; that is the form the probe must take if the gate must
  remain readable.
- **The fork's `0x340` aim does not alias on our heap** (`readback=original`, trigger `0x2eec02`). The fork does describe a long path:
  `pathPacket(7, ..., payload.length)` where `payload = 0x340 + tail + 1`, that is `0x359`. Its copy is therefore not in the guards'
  class (`0x303`), and the "fifth chunk of P" reading does not hold. The production-validated law remains `d = N·0x1000 + k·0x600 − c·0x330`
  (hits measured at `0x2340` and `0x1340`), not the subtraction `0x1000 − 4 × 0x330`.
- **The commit lead is the setting that decides dose.** With the fork's 2 ms, commit finishes before guards arrive and dose falls back
  to two chunks (`0x660`): our commits hold much less long than theirs. At 200 µs, as the guard-dose probe had found, both guards stay
  parked (`guards=0/0`) and dose is four chunks.
- **Commit geometry, measured.** With the fork's 64 blocks (1 byte per 16 KiB block, 8 in the normal phase and 56 in the wave),
  `cmd 10` lasts **14.6 ms** measured by `cmd 1009` in 200 µs slices (`MEASURE_COMMIT`, log `20261206-135535-047Z`). The two other
  patterns tried do not hold: 448 blocks all written in the normal phase (the pipeline drains them), and a single 7 MiB write (returned
  in under 200 µs). The 8/56 split is what matters: blocks written in the wave are still in cache at commit time.
- **All our `readback=original` are explained by the header, not geometry.** Five shots had a dose with page carve (`0x16c0` ×4,
  `0x1d20` ×1), so `c = 4` plausible, and all read `original` with a header carrying no alias. The decisive fix is taking over
  `helpers.nulWrites` and the `configurePayload` layout: zero is written by the copy terminator, one per request, in decreasing order
  (lengths `0x352,0x348,0x347,0x346,0x345,0x342,0x341`). Without that, no alias is observable.
- **Saturation is not the condition for a hit.** `T76.7`: `d = A − B` is a boot fixed point and production hits at `0x2340` without
  extra saturation. It is required only to get `d = 0x340`, that is, for array `A` to carve the page just above the class 42 head chunk
  `B`.
- **The returned page is not enough: the path slab does not take it.** With full release (12.8 pages returned, `release=0xcc40`) the
  guards' dose remains `0x970`, three chunks taken from the old slab, without carve (log `20261206-162017`). So `c = 4` requires the
  path class to be empty of chunks, not a page to be available. The lever would be a persistent `0x330` object, and `cmd 0x57` (note
  `T69.1`) turned out:
  - form with path descriptor: refusal at **transport** `0x25a0b`, and the session dies with the request;
  - form without descriptor, in-header of `0x8`: refusal `0x25a0b`;
  - in-header of `0x10`, `0x18`, `0x20`, `0x28`: accepted, `result=0`, `SFCO` box present, **no object returned**. It therefore needs a
    precise content, unknown to date.
  A fresh clone per variant is mandatory: a refused frame takes down the target session.
- **A page returns only when its whole slab is empty, and only if the game is running.** Measured three times: 1024 class 2 objects
  (8 pages) opened then closed return `0x7fe0` after a window where control is returned to the game, and `0` if sleeping in the kernel
  (`F_Sleep`). In the pipeline, closing the block of 128 objects alone returns nothing; closing the fast burst and parking pages at the
  same time returns about `0xcd00`. Latency is 40 to 60 ms: the first 40 ms window is empty, the second contains everything.
- **The counter moves by ±0x50 on its own, and the game can move it by 0xE1E0 in 20 ms.** A release measurement is attributable only if
  an identical control window, without closure, gives zero. That is the case when the game is at rest, not during its loading.
- **Two runs in the same game session crash at `1b exchange`.** Heap volume is fine (920 pages) but the removed-object table is not
  recovered. Signature: the log stops at `1b exchange`, just before the 8 groups of 472 objects. One run per session.
- **Closing an object does not return its memory, even counted to the byte.** Measured: filling 127 children of `0x20` charges `0xfe0`
  exactly, then closing the 128 objects of the page returns `0x0` (`7 wave: … release=0x0`), while 128 × 0x20 = 0x1000. Release is
  deferred beyond the call; it is the same mechanism as heap recovery between two runs. **Consequence: no page can be freed in the wave**,
  so the fork order "reserve a page under the span, free it, leave it for scratch" cannot be transposed by simple closure.
- **Path scratches are transient, so filling saturates nothing.** Six then nine file opens cost exactly `0x1000` each, and the guards'
  dose stays `0x970 :0x330` in both cases (logs `20261206-155035` and `-155526`). Each open allocates its `0x301`, frees it, the next
  reuses the chunk. The four guard chunks are **simultaneous** (two renames, two scratches each), not persistent.
- **The way header cannot be copied: it must be zeroed afterward.** A zero terminates the path, so none of the header's zero bytes
  (alias `0x01400000` = `00 00 40 01 00 00 00 00`, then `valid = 0`) can travel in the buffer. The fork copies temporary `0x41` bytes then
  sends **seven `cmd 7` requests of decreasing length** (`0x351, 0x347, 0x346, 0x345, 0x344, 0x341, 0x340`), whose NUL terminator
  converts one byte at a time, at offsets `0x11, 7, 6, 5, 4, 1, 0`. Decreasing so that a shorter copy never passes over an already
  zeroed byte. Final header: `0x01400000`, `0x4141414141414141`, `state = 1`, `valid = 0`
  (`stage2-cache-channel.cjs:211-252`, `cache-address-plan.cjs:4-13`). Our port sent **one** request with `0x18` bytes of `0x41`: no
  observable alias, whatever the placement. That was the cause of repeated `readback=original`.
- **Aim is an offset in the source buffer, not an address.** The fork places the header at `markerOffset = 0x340` in its buffer and
  sends the whole buffer. `0x340 + 0xCC0 = 0x1000` exactly: the trigger scratch is the 5th chunk of the page (base `page + 0xCC0`), and
  the copy overflows `0x340` to reach `page + 0x1000`, start of the class 51 chunk. `N` in `N × 0x1000 − 0xCC0` is the number of run
  pages under the target, not receiver slab size; the fork never computes `N`, it sends its calibrated value.
- **The fork target is the ways array `0x5A0` of class 51** (`0x600` per chunk, 8 chunks per 3-page span), not the `cmd 200` object.
  The overflow writes into the first chunk of the class 51 span, which must be the page just above the path scratch.
- **The target chunk pool comes from removing the synchronizer.** Removing `5e` changes nothing: the ten targets stay at `delta=0x1b20`
  (log `20261206-152249-425Z`). Removal frees 26 pages just before them, they take them back; so **target blocks are just above P**, not
  elsewhere.
- **The path slab never takes the freed page.** Its dose stays `0xcc0` (four chunks without page): it reuses existing chunks. And RE
  gives its slabs **2 pages**, so a single freed page cannot accommodate it. Hence the arithmetic: one-page slab → `aim = 0x340`;
  two-page slab → `aim = 0x2000 − 0xCC0 = 0x1340`, which is precisely one of production's validated hits.
- **Hold `keep` is bounded by availability, not volume.** Three measurements of the reservation burst (3456 objects): `keep=8` dies at
  object 1068 (`0xdf9aba02`), `keep=91` at object 2184 (`0xdbdaba02`) while 46 pages remained free; they are not available to this
  class. `GROOM_TAIL_PAGES = 256` (keep 283) is the smallest value that carries the whole pipeline, and it is also the fork's saturation
  scale.
- **Targets never carve at the front.** Cost measured per target, ten times in a row: `delta=0x1b20`, that is chunks only, no page (log
  `20261206-151256-888Z`). Their class span is always cached, because our own objects of the same family (conditioning, calibration,
  readback storage) leave their chunks free when closed, and closing does not return the page. Consequence: the array cannot be adjacent
  to the path slab by construction in our sequence, and a `readback=original` says nothing about the aim.
- **Flat-form `cmd 7` on a save clone does create the slab.** `spawn=result=0x202` (missing path) and the wave dose falls to `0xca0`,
  four chunks without page: guards used the slab created just before the targets, not a new slab carved in the wave.
- **Heap recovery is deferred, not refused.** At pipeline end the counter stays low (`free=0x108190`) but the next run finds `0x3a15c0`
  again without reboot, and the recovery loop sees it return in under a second (`free=0x3a0540`). Chaining two runs therefore needs a
  wait, not a reboot. Two measured caveats: launched one second after the previous, the heap is still at 264 pages and the run freezes;
  and the previous run's `commit` file survives (`created=0x402`), so arming fails and the rest of the pipeline measures another heap. An
  entry guardrail (`ENTRY_FREE_MIN = 0x300000`) stops the run cleanly.
- **Diagnostics do not wait.** `log` belongs to the loader and writes into the game interface: awaiting it returns control to the game
  loop for milliseconds. The placement probe therefore goes through `note()` (fire-and-forget) for its 78 lines and awaits only the
  final `Cleanup complete.`
- **A log in the critical path costs the window.** Between the `commitLaunched` poll and the guard signal, an `await log` returns control
  to the game loop for milliseconds: guard release fell after a commit of 14.6 ms already returned, and they serialized
  (`charge=0x20`). Without this log, both reads see `0xcc0,0xd90`.
- **Commit geometry, measured.** With the fork's 64 blocks (1 byte per 16 KiB block, 8 in the normal phase and 56 in the wave),
  `cmd 10` lasts **14.6 ms** (`MEASURE_COMMIT`, log `20261206-135535-047Z`). The two other patterns tried do not hold: 448 blocks all
  written in the normal phase (the pipeline drains them) and a single 7 MiB write (returned in under 200 µs). The 8/56 split is what
  matters: blocks written in the wave are still in cache when commit leaves.
- **A log in the critical path costs the window.** Between the `commitLaunched` poll and the guard signal, an `await log` returns control
  to the game loop for milliseconds: release fell after an already returned commit and guards serialized (`charge=0x20`). Without this
  log, both reads see `0xcc0,0xd90`.
- **Production's single 7 MiB write does not reproduce the long tenure here.** Production dirties its save in **one** `0x700000` write
  (`src/core/ipc/scratch.js`, `writeDirtyData`), and announces a tenure of 5 to 12 ms. Measured on our heap: `cmd 10` returns in under
  200 µs, so nothing was dirty yet. The pattern that did hold once (`logs/20261206-134616-341Z.log`, `guards=0/0`) is small one-byte
  writes per 16 KiB block written in the normal phase, with a 200 µs lead. The matter is not settled: measure `cmd 10` alone
  (`MEASURE_COMMIT`) before concluding.
- **The first counter read lands in the commit transient.** Two `cmd 1009` separated by one round trip give `0x8000` then `0xD90`: the
  first reads a 32 KiB buffer that commit moves, not the dose. Only the second measurement decides, and it is the one before the shot.
- **`cmd 1009` goes on the direct fsp-srv session, without CMIF context.** Sent on a save clone, it replies on the wrong domain object
  and breaks the next send (`0x7`).
- **The `0x330` path slab existed before the wave, and that was the blocker.** Dose was `0xCC0` (four chunks in an already paid page) on
  every run, whatever the class 2 page geometry: guard copies therefore went into a slab created by prep path operations
  (`delete`/`create`/`open` of the commit file), not into the page we freed. Opening six files in the wave fills this slab, and the
  guards' rename then carves a new one: dose goes to **`0x16C0`** (page plus chunks). That is the condition for allocation to come from
  a page created during the wave.
- **Renames return their scratch on completion.** With the new slab, the first read is `0x16C0` and the second `0x1080`: two chunks
  disappear between them. The verdict must therefore take the maximum of pre-shot samples, not the last.
- **Reserving space above P is not enough.** The reservation burst was raised to `128 × (1 + spanPages)` objects (3456, that is 27
  pages) and all but the permanent removed, so span pages exist just above P; filling P even returns 26 pages by coalescing
  (`5c page filled delta=0x1a000`, log `20261206-142435-385Z`). Targets do not carve there for all that, and `0x340` aim still misses.
  Until a measurement gives an address, span position and trigger chunk position remain unknown.
- **Pin measures the class 2 arena, not P's position.** After the target span, 128 anchors must cost exactly `0x1000`. Measured `0xFE0`
  (log `20261206-142204-396Z`), that is one free `0x20` slot: the arena had a free object at span time. Pin says nothing about
  adjacency, it says whether the reservation page is full and single.
- **Closing class 2 objects does not return to the counter.** Freeing 7 parking chunks (`releaseTargetParking` of the fork) gives
  `delta=0x-20`: the page is returned only when empty. These gestures shape the arena, they do not free memory, and no free-byte
  reasoning can follow them.
- **Measured capacities, per session** (`examples/probe-placement.mjs`, mode `RUN_CAPACITY`): `cmd 2` **499 objects** then
  `0xdbdabe02`, that is 851 pages; `cmd 200` **10** then `0x328e02`; `cmd 1200` **at least 6000** (305 pages, test cap not reached);
  class 2 `cmd 400` **14307** (112 pages). Limits are **per session**, not global: that is why the fork can hold thousands of objects by
  opening one session per group of 59. Consequence: the heap can be exhausted (851 pages out of 929) with `cmd 2` alone, contrary to
  what a previous note claimed.
- **Closing does not return pages to the counter.** A probe that opens then closes 499 `cmd 2` objects moves `free` from 929 to 43
  pages, with no return. Any capacity measurement must therefore be an isolated run: it destroys the heap for what follows.
- **The class 2 object table caps well before the heap.** A burst failed at object **14307** (`transport=0x25a0b`, log
  `20261206-141700-025Z`). It is this cap the fork's `EXTENT_PRESSURE_OBJECTS = 12800` encodes, not a memory quantity: with 889 free
  pages on our side, class 2 objects can consume only ~112. A groom therefore cannot be sized by absolute `free`, only by measured
  deltas.
- **A failed burst leaks its objects.** `openPageChildren` returned a failure without its partial list, so already opened objects
  remained alive: entry went from `0x3A1580` to `0x371390` on the next run, and the save remained dirty to the point of blocking
  content storage open (console frozen, cut by hand). The partial list now travels with the failure and `openBurst` releases it.
- **`ipcCreateFile` returns `0x402` if the file already exists.** After an interrupted run, the work folder's `commit` survives, the
  wave no longer arms and the rest of the pipeline leaves without it. `ipcDeleteDirectoryRecursively` must be followed by an
  `ipcCommit`.
- **Our heap is not the fork's, and volumes do not copy over.** At entry, the fork requires `3410608` free bytes (`0x340AB0`, save
  profile) and refuses any other value (`sampleEntryBaseline`); we measure `0x3A1580`, about 96 more pages. Objects differ too: light
  `0x1C48` versus `0x1DA0`, target `cmd 200` `0x1B30` versus `0x3530`. What transfers is the construction's **shape** (reserve, then
  open target span above, then pin), never its sizes. Local arithmetic stays right because each step measures its delta and the wave
  reads its `base` live.
- **The control reservation profile is not the wave's.** The fork creates P with 383 objects and a permanent at index 255, then 127
  children; profile 255/127 serves the machine that **rebuilds** the page after each wave. Our probe used 255/127 for creation
  (`examples/probe-placement.mjs`), which gave a page with different history.
- **A class `0x330` page holds five chunks, not four.** `5 × 0x330 = 0xFF0`, leaving `0x10`: the trigger copy can therefore indeed be
  the fifth chunk of P, at `0xCC0`, and its tail at `0x340` falls exactly at `P + 0x1000`, first byte of the target span. The handoff
  subtraction `0x340 = 0x1000 − 4 × 0x330` is therefore right. A previous note in this file claimed the opposite: it was wrong,
  remainder `0x340` does exceed `0x330`.
- **The trigger takes an existing chunk, not a page.** Measured cost `0x8C0` by the third `cmd 1009` read (after the shot) minus the
  pre-shot one: neither `0x330` (chunk alone) nor `0x1330` (page plus chunk), but the value of `..\` which copies about three times.
  The buffer-to-array distance therefore depends on the page where that slab sits, not on the guards' dose.
- **One wave per boot**: P is consumed by the four guard chunks, so gate stability is measured between runs, not within a run.
  Production will therefore have to repeat the wave until it opens, like `selectTargetOwner`.
- **The counter bills requested size, not chunk class.** The path scale (`examples/probe-path-classes.mjs`,
  `logs/20261206-131110-045Z.log`) gives, for a batch of eight sequential requests, a delta of `0x2E0` for a `0x2F0` path, `0x310` for
  `0x310`, `0x340` for `0x340`, `0x360` for `0x370`: charge follows length, without a class jump. Corollary: `c5` cannot identify a
  copy's class, and a charge measurement says nothing about the page where it lands. The only proof of carve remains a `0x1000` delta in
  the window, and it does not say *which* slab paid for it.
- **Run `130626` did carve a page** (`first=0x1050`) but attributing it to the trigger was a hypothesis, not a measurement. Do not reuse
  it as is.
- **The two path forms do not look alike.** `plain` replies `0x202` and charges the path length; `..\` replies `0x2eec02` and charges
  about triple, because it copies before refusing. A sequential batch only pays for one buffer at a time, so batch charge is not eight
  times one copy: it is the number of live buffers together that counts, and that is why a single rename already weighs `0x640` (two
  paths).
- **The readback candidate must be a handle, not a domain object.** Step 6 targets live in the arena domain table and `ipcStorageRead`
  sends on a session: the read then replies `unreadable`. A storage opened by `openContentStorage(readerSession)` gives a readable handle
  (measurement of 2026-12-06: `control=5000…`, `alias=61df…`, verdict `original`).
- **This open shifts modeling.** Opened before the pipeline, it costs `0x1B30` and step 1 goes from `-0x1BD30` to `-0x1D860`. Any
  placement measurement taken with this candidate must re-baseline the handoff table, or the open must be moved after the wave.

## Cache conditioning breaks the copy waves' trigger (2026-12-04)

`WAVE-20` · 2026-12-04 · measured

Two bench runs, six attempts each, schedule `[off, target, target]`, stop after readback. The absolute target works: prediction
`landing≈` matches observation (`landing≈0x40000` → `before-alias=0x34000` and `0x30000`; `landing≈0x0` → `0x0` and `0x4000`). Rule
`blocks = reads + 5` was verified four more times (22 reads → 27 blocks, 32 → 37).

But conditioning changes worker 12's result, hence the wave's trigger:

| attempt | conditioning | trigger | result |
|---|---|---|---|
| 1, 4, 7, 10 | off | `0x2eec02` (expected) | **aliased** |
| 12 | off | `0x2eec02` | `original` |
| 2, 3, 5, 6, 8, 9, 11 | target reached | `0x2eea02` | gate rejects step 1/7, 5 waves, `alias=none` |
| 11 (bis) | target 0 | `0x2eec02` | 7 steps placed, `original` |

`EXPECTED_COPY_TRIGGER` is `0x2eec02` and `triggerCanonical = triggerResult & 0x3FFFFF`, so `0x2eea02` fails the `triggerCanonical` gate
and the wave is rejected before any readback. Seven conditioned attempts out of eight therefore never reached the alias, and the only
one that reached it read `original`.

Most likely cause, unproven: each `ipcStorageRead` allocates a `0x2000` packet and conditioning sends 13 to 37, which shifts the wave
buffers allocated afterward. The `0x200` gap between the two trigger values is consistent with an address shift, but it is only a
hypothesis.

Consequence: the lever cannot be tested this way as long as the trigger is not stable. Conditioning returned to `[]` (production) and
`BENCH_STOP_AFTER` to `"off"`.

## Five server workers, so delays remain the only inter-session order (2026-12-03)

`WAVE-19` · 2026-12-03 · read

Report `T67` on S1 proxy (`01_FS.kip1`). Disassembly facts:

- `FUN_0x09C0` creates **five** threads on `LAB_0x2010` (`FUN_0x1A8800`, stack `0xC000`, priority `0x10`), and creation failure is
  fatal. Each dequeues with `FUN_0x1C3AA0` then processes inline via `FUN_0x1C3B60`.
- Reception is `SVC 0x43` `ReplyAndReceive` with **one handle** per call (`FUN_0x1C69D0`: `x1=&local_4`, `x2=1`). So it is not a
  global queue: one session is served by one worker at a time, several sessions are served in parallel.
- Capacity `0x3B` (59) of `fsp-srv` is a **session** cap, not an object cap. The group of 59 reservations does not touch it:
  `openReservationGroup` opens one session, converts it to a domain and lodges the 59 objects inside (`wave/reservation.js:71`).
- `T63` is corrected: the "single consumer" of `0x3840` was false, there are five creation sites.

Three readings for what follows:

- The `roleDelays` carry a function, they are not a leftover from before priorities. Roles occupy about ten distinct sessions for five
  consumers, so arrival order does not survive until handler start. Reducing delays is a measurement to make, not a free simplification.
- The five-worker cap is the mechanism behind the `shape` gate: the wave opens more sessions than the server serves, requests queue
  behind the ~3 ms commit, and that is what makes guard and trigger spans overlap.
- Serving a session is FIFO internally, but nothing orders inter-sessions. Any experiment that moves a role in time therefore measures a
  bias, not a guarantee.

## No counter sees 0x330 chunks, and the wave returns its footprint (2026-12-03)

`WAVE-18` · 2026-12-03 · measured

`logs/20261203-104811-457Z.log`: same settings as the run 40 minutes earlier, only the printing of counters 4 and 9 changes. Fields 3,
4, and 9 are the three the map designates as "buffer manager", so the heap carrying path buffers and `0x330` slabs. They are read at the
four instants of each wave: 73 waves, 292 samples.

- **Field 4 is dead**: `0x0` on all 292 samples. Stop reading it.
- **Field 9 is quantized to 0x4000**, like field 3: all its gaps (`h-b`, `p-h`, `a-p`) are multiples of `0x4000`, plus a `0x1C000`
  jump between `pre` and `after`. Neither can therefore see a one-page slab cut in an already owned block. Fields 6 and 10 remain
  unprinted, but they designate the system buffer pool, not the FS process heap.
- **The wave returns exactly its footprint**: `c9` is `0x1F48000` at `after` of all 73 waves without exception, and its `before` state
  has only two values (`0x1F30000` 63 times, `0x1F2C000` 10 times). Teardown is complete and nothing leaks over 73 waves, which removes
  the hypothesis of slow heap growth between attempts.

Three readings for what follows:

- Do not relaunch the fine-counter hunt: it is done, and the four instants already existed in the payload. The only experiment that can
  still count chunks is one that changes the number allocated (W10 in `cmd 7`, aim `0x2670`), and it costs a composition change.
- The run gives 6 aliases out of 8, versus 8 out of 8 for the identical run `logs/20261203-101227-730Z`. Fisher gives p ≈ 0.24, so
  nothing separates the two, but the 0 µs arm cumulates 17/19: a 100% miss rate over eight attempts was not a setting property.
- A miss is not always diagnosed. Attempt 4 has waves indistinguishable from winning waves (`changed=-`, `canary=1/0x0`, `pre` in
  range) and ends `miss=total`; attempt 1 has the opposite profile, `changed=canary` on seven waves and unreadable canary. Gates are not
  enough to explain the two failures.

## The 0 µs trigger and the 0x600 floor give 8 aliases out of 8 (2026-12-03)

`WAVE-17` · 2026-12-03 · measured

`logs/20261203-101227-730Z.log`: 8 attempts, 8 aliases, 0 `original`, 0 `displaced`,
73 waves (16 pin and 57 copy), only one wave rejected then replayed (attempt 7,
step 5, `margin>=300=1, no-abort=1`). Settings: `trigger=0µs`,
`CACHE_FLOOR_SCHEDULE = [[0x600, 0x600]]`, drain off, groom 0, `pinCost=6960B` and
`group=0x2ff0` on all eight attempts. The run stops at the alias: it says nothing
about discovery or promotion.

Three readings for what follows:

- The `0x600` floor removes `pre-release` rejections: zero over 73 waves, whereas
  accepted waves show `pre=0x690` or `pre=0x700`. It is the direct confirmation of the entry
  "the cache floor was the only cause of pre-release rejections". Do not read `pre=0x690` as a wave under
  the threshold, it is above the configured floor.
- The 0 µs trigger no longer rejects through `no-abort`: the only lost wave is lost on
  `margin` *and* `no-abort` at once, so on a tight window, not on a late
  trigger. A `no-abort` rejection alone remains the symptom of the 2000 µs arm.
- The canary remains blind: `canary=1/0x0` on all 73 waves. It discriminates nothing
  and must not serve as judge.

## One more IPC in the wave prelude costs aliases (2026-12-03)

`WAVE-16` · 2026-12-03 · measured

Adding one `cmd 1009` read before opening the reservation group gave
4/8 then 4/8 (`logs/20261203-090443-705Z.log`, `logs/20261203-091355-471Z.log`);
with the read removed, two runs without reboot returned 7/8 then 8/8
(`logs/20261203-091920-802Z.log`, `logs/20261203-092114-552Z.log`), so 8/16
versus 15/16 (one-sided Fisher p ≈ 0.008). Session setup itself is
constant: `-0x1c0`, `pages=none` on all sixteen openings, successes and failures alike,
so it is not a measurable chunk theft. The two instrumented runs carry canary read failures
(`readfail=7` on `091355`, and the `6/7`/`7/7` of `090443`),
clean runs carry none, but five of the eight failures carry none either: the disturbance
touches the window and placement, not only the read.

Rule: no instrumentation in a wave prelude without A/B, and session setup
is not measured at the price of one IPC per wave. On this composition (warmup=0,
trigger 400 µs, transient drain), the clean baseline is 15/16, not the mixed corpus's 73%.

## Pin cost and tick frequency are no longer constants (2026-12-03)

`WAVE-15` · 2026-12-03 · measured

Two build-specific numbers are now measured instead of written.
What the next agent needs to know to read a log:

- **`pin-cost` is no longer an equality against `config.mjs`.** `learnPinCost`
  (`config.mjs`) records the first plausible measurement as a candidate and
  only adopts the value at the second identical measurement, then locks it for
  the attempt and following ones. Consequences: on 23.0.1 nothing changes
  (`cost=6960B (expected 6960B)`); on another build, the first pin wave is
  **rejected on purpose** and reads `cost=7200B (first sample; the next pin wave
  has to reproduce it)`, the second `cost=7200B (learned; the configured 6960B
  was a prior)`. A rejected `pin-cost` is therefore no longer necessarily a dead run:
  it may be confirmation in progress. But **a `learned` value invalidates `d`**:
  the derivation `deriveMarkerOffset` takes `persistentBytes`, so a build whose pin weighs something else
  receives an aim *computed by a formula never proven* (`0x2340` was exact only by coincidence on 23.0.1).
  Re-probe by aim scale before believing an alias on such a build.
- **Tick frequency is measured at startup** (`calibrateSystemTickFrequency`,
  `time.js`): 3 × 10 ms of `SleepThread`, keeping the shortest sample
  (sleep never returns early, so the rate can only be overestimated),
  and adopting only if the gap from the default (31.25 MHz) exceeds 2%. Log line:
  `Tick frequency: …`. If it says *replacing the built-in*, **all µs in the log
  are on the measured rate's scale** and do not compare with those of a log where the default
  was kept.
- Code corollary: wave poll guard timeout is in µs
  (`ticksToUs(...) > 15360000`) and no longer raw ticks `480000000`.
  `SYSTEM_TICK_FREQUENCY_HZ` is mutable in `offsets.js`, but
  `__CIVSWITCH_CORE_API__` captures a copy at bundling: do not read it via
  `coreRuntime` from an ESM module, it would see the original value there.

## The derived marker is inert on the calibrated build (2026-12-02)

`WAVE-14` · 2026-12-02 · measured

`logs/20261202-164653-789Z.log`, 8 attempts, `stop=alias`: **6/8 alias**, all eight
`Pin:` lines carry `marker=0x2340 (derived)` with `cost=6960B`, no
`displaced`, and run end says `STATE IS SAFE TO RESTART`.

- The derivation `pinCost + SLOT_SIZE + 0x10` runs and returns exactly the
  constant: the only build-specific number left the computation path.
- The rate remains in the reference (75% here, 72.5% on the scale corpus).
- This run does **not** prove portability: on this build the two terms
  coincide, so nothing distinguishes "computed" from "hardcoded". The formula
  rests on the model `[buffer][pin][array]` adjacent and would only be proven
  on a build whose pin weighs something else.
- The two misses have `canary=0/7`, like the six successes: the canary remains
  blind, which confirms once more that it discriminates nothing.

## Wave composition is part of calibration (2026-12-02)

`WAVE-13` · 2026-12-02 · measured

`logs/20261202-163009-094Z.log`, arm `workerRoles` without W10, 10 attempts, ten identical:
`steps=7` (copy passes), `canary=0/7`, `alias=original miss=total`.
Zero aliases out of ten, where the same wave gives 8/8 and 14/16 half an hour
earlier. So it is not the 28% draw, it is a second failure mode,
systematic, triggered by removing a single participant.

- The W10 rename is **necessary** for the alias. Removing it does not cost
  a few percentage points, it removes it.
- W11 cannot be removed: it signals `guardLaunchedGate`, on which the
  trigger waits, and it samples `earlyHole` into the abort flags.
- `wave.mjs` now builds `guardResults` from active roles, like the
  filler list. Without that, removing a guard left `paths` reading a missing
  frame and rejecting all waves: it is the rejection we already had twice,
  fixed before it could cost a round.

Two readings remain possible and the instrument does not separate them, because
a miss is silent: either the rename prepares the chunk the buffer comes to fetch,
or removing an actor shifts geometry (`d`) and the fixed aim points beside it. In
both cases the consequence is the same and it matters more than the mechanism:
**any change to wave composition invalidates the aim**.

That is what makes rounds touching the wave (canary length, guard delays,
warm-up) hard to reread: they may have changed `d` in addition to what they claimed
to measure. Corollary for what follows: a constant `MARKER_OFFSET` is valid only for a frozen
composition, and a calibration procedure (measuring `d` by an aim scale under the array,
safe by construction) becomes a first-class building block if we want to be able to
change the wave.

## Concurrency is required by the shape gate, not by chance (2026-12-02)

`WAVE-12` · 2026-12-02 · measured

Two attempts to move a concurrent actor out of the window, two rejections, and the same
cause: `qualifyOverlap` (`src/core/wave/orchestration.js`) requires that **every**
`overlapRole` *starts before the trigger*, and finishes after it for
`throughRoles`. The roles concerned are `commit`, `frag0-3`, `canary`,
`guard0`, `guard1`, and `OVERLAP_COUNT` is 8 on this profile.

- `guardDelays[0] = 2500µs` (W10 after the trigger): 8 attempts, 0/8,
  all rejected `gate rejects: shape=5 · overlap missing: guard0=5`
  (`logs/20261202-155724-716Z.log`). No step accepted, so nothing on placement.
- Shortening the canary meets the same rule: it must be in flight before the
  trigger, and that is also the pin window (`pinWindowOk`), measured `24/24`
  contained versus `0/24` for bottleneck W1.

Consequence for any "remove the concurrent actor" lead: it requires
changing `overlapRoles` or the `shape` gate, hence changing the wave itself,
since concurrency is the mechanism, not an accident. A comparison with
the corpus then loses its reference.

Two instruments failed in a row on the order axis, and both failed at the
gates, never at the measurement. The fork "is allocation order causal" is
not settleable in the current wave.

## The opening trace fixes run geometry (2026-12-02)

`WAVE-11` · 2026-12-02 · measured

Measured on 2026-12-02 on `logs/20261202-082807-964Z.log` (5 aliases) and
`logs/20261202-083406-215Z.log` (6 aliases), 12 direct-mode attempts, with
the `OPEN:` and `WARMUP:` lines:

- `cost=6960B` on all twelve pins. Pin cost does not vary: it is a build
  fact, and `PINNING_ALLOCATION_BYTES` remains an exact guard. `cost=`
  had disappeared from all logs as soon as warm-up moved above zero waves (the last wave's diagnostics overwrote those of the creation wave); fixed, it reappears.
- `WARMUP:` shows a **zero** gap before/after on all twelve attempts,
  `c3` as `c5`. Warm-up allocates then returns exactly the same thing:
  it permutes the free-list, it does not fill it. Do not expect shaping by allocation from it.
- `storage`, `auxiliary`, and `pin-group`: `c3=+0x0` on all eighteen
  openings. No new slab cut, so the free-list already contained the
  three class 0x600 arrays and a full class 0xD0 slab before pin. That is the lower bound of what a drain (L3.2) must consume.
- `OPEN: label=candidate` returns **-0x4000 (4 pages) on a run's first attempt** and -0x18000 (24 pages) on all following ones, two runs out of two; dead reading: attempt 1 of run 09:48 (baseline 0xb8000) returns `-24p`. The real variable is the `c3` level at open, see the bullet below. It is also the regime where alias misses concentrate (76.7% on the first attempt versus 89.7% after, all logs combined), but the link with candidate cost is not established.
- `pin-group` is `c5=-0x2ff0` every time: the 59-reservation group delta is measured per run and confirmed at 59 × 0xD0.
- The heap does not degrade at this scale: baseline `counter5` goes from 0x3a15c0 to 0x3a8470 between a 70-wave run and a 66-wave one, and the second run leaves six times from the same `c5`.
- Cost `-24p` follows the `c3` level at open time, not attempt index. Attempt 1 of run 08:34 started from a 0x14000 baseline but its pin waves brought `c3` back to 0x4000: candidate `-4p` anyway. Run 09:48 settles it: its attempt 1 starts from a 0xb8000 baseline, `c3` post-warm-up at 0x8c000, candidate `-24p`, and likewise on the five following ones. The two known `-4p` have a post-warm-up `c3` at 0x4000; the sixteen `-24p` have `c3` >= 0x2c000.
- `captureReadbackBaselines` filled slots 1 to 9 after candidate counters, so outside any trace. Bracketed on 2026-12-02 (`OPEN: label=readback-baselines`, verbose, four IPC calls): **-0x28000 (40 pages) on all six attempts of run 09:48**, identical to the byte. The two control reads before the candidate remain outside the bracket but read by difference: -0x2000. The combined control fills + baselines is therefore 0x30000, like the morning estimate, and the total pin → alias-entry span is **0x48000 in both regimes** (0x8c000→0x44000 and 0x90000→0x48000 here, 0x48000→0x0 in the morning; 0x4000 in `-4p` regime). State at alias entry is predictable: `Pin: state` minus the regime constant. Each `OPEN:` line carries its absolute range `state=A→B`.
- `c3` is not a filled-block counter: two control reads (including one whole block) only move it by 0x2000, candidate open+prime by 0x18000, nine reads in nine distinct blocks by 0x28000. Steps are stable to the byte but not proportional to reads: `c3` behaves as a cache manager watermark (limit), not a volume. Static decoding of cmd 1009 field 3 was attempted on S1 KIP (RE notes T60) without reaching the handler; it requires the Switch 2 FS binary (see the dedicated entry), and meanwhile the measured constants suffice for the solver on this console.
- The page-step field was written `slab=` in the 08:28 run build and `pages=` afterward; `tools/analyse-runs.mjs` accepts both, so `slab=` logs keep their aggregation column.

Distribution over the 113 direct-mode attempts: 80 aliases, 14 complete failures (no primed descriptor touched), 10 copy-phase failures (waves, but no step accepted), 9 without readback. No `displaced` anywhere. The rate per warm-up is 29/31 with `warmup=2` versus 47/57 with `warmup=6`, but the two series are separated in time, so it is not a comparison at equal state: `warmup=2` is sufficient, not proven better.

## Copy and address budgets are separate (2026-12-02)

`WAVE-10` · 2026-12-02 · measured

`MAX_COPY_WAVES_PER_STEP = 5` and `MAX_ADDRESS_WAVES_PER_STEP = 5` cap the copy loop and address/retirement steps respectively. The choice comes from the runs of 1-2/12, floor `0x600`: out of 467 accepted copy steps, 455 are at wave 1, 9 at wave 2, 2 at wave 3, and 1 at wave 4. No recent alias exceeded three waves; the only step at 4 is the path recovery of `124318` a2, whose plan then fails at step 3. Five leaves one wave of margin over the observed maximum of both loops.

The 13 recoveries at 5-8 waves are all from **2026-11-30** (20:11 to 21:29), in canary campaign or direct with `warmup=6`, under the high floors `0x2600/0x2810`; the current low floor does not reach them. If the high arm returns, raise the budget with it: a cap at 5 loses recoveries at 6-8 waves.

## Five warm-up waves: 4/6 alias-only (2026-12-02)

`WAVE-09` · 2026-12-02 · measured

`logs/20261202-071929-212Z.log` uses five warm-up waves per attempt and
stops after readback. Six attempts reached the 7 copy steps and read the
result: 4 `aliased`, 2 `original`, no `displaced`. Pins and warm-ups were
qualified every time. Attempts 1 and 5 read `original`; attempt 1
retried step 7, attempt 6 step 2. Cleanup closed 17/17 handles and
each attempt left state safe.

The previous run with two warm-ups gave 3/4 `aliased`. These small samples,
taken in different launches and heap states, do not show that five waves
improve reliability. In this run, `before-alias` was `0` on attempts 1 and 2,
with a different readback (`original` then `aliased`); it was `0x8000` on attempts
3 to 6, with three successes and one failure. None of these counters is sufficient alone to predict
the alias.

## Two warm-up waves: second run 6/6 alias-only (2026-12-02)

`WAVE-08` · 2026-12-02 · measured

`logs/20261202-072418-788Z.log` repeats the bench with two warm-up waves and six
attempt limits. The six readbacks are `aliased`; each attempt qualifies the pin,
both warm-ups, and the seven copy steps. Step 4 of attempt 1 required
one extra copy wave. All cleanups close 17/17 handles and end
`STATE IS SAFE TO RESTART`. The bench stops after readback, with no memory search or
promotion.

With the previous two-wave run (3/4), the cumulative observed result is 9/10. The
five-wave run had done 4/6. It is a favorable signal for two waves, not proof that
two is more reliable: trials are few and heap state changes from one attempt
to the next.

## Alias costs twelve waves and the heap reaches it reproducibly (2026-11-30)

`WAVE-07` · 2026-11-30 · measured

A bench stopped after the alias, four attempts
(`logs/20261130-132114-183Z.log`):

- 3 attempts out of 4 reached the alias, all with 7 steps out of 7 and an
  `aliased` readback, for 12, 12, and 13 copy waves. Most steps
  pass in a single wave. Field copies are not the bottleneck.
- Before the first copy, the three attempts show the same
  `counter5=0x39a900` and the same `delta=-0x6cc0`, despite three full cleanups
  between them. It is one counter, not the whole vector: field 3
  was `0x4000` on two attempts and `0x8000` on the other.
- The cost is in the canary: 36 of the run's 79 waves are controls, and
  one attempt consumed its 13 waves without getting a second positive wave.
  Pin qualification, grafted onto `abort-control`, takes 1 to
  3 on its own because pin is recreated on each attempt.
- Timing variance is real: one wave measured a `Commit` at
  10 682 µs instead of 5 600 to 6 500, with guards at 100 µs instead of
  2 000. The trigger self-aborted on `no-abort` (`shape=5/8`).

## Removing fillers (W7, W8) → 100% success (2026-11-19)

`WAVE-06` · 2026-11-19 · unqualified

Moving from 13 to 11 workers by removing the two filler roles
(`workerRoles` in `config.mjs`) produced a 100% flip rate
in bench mode. The fillers sent a RenameFile to missing paths
(always 0x202), no structural role in the race.
Their removal reduces scheduler noise (2 context switches
fewer per wave) and server contention during the critical moment.
Overlap goes from 10 to 8 (5 through + 3 held), which remains
sufficient to qualify the window.

## The 4 fragments are indispensable (2026-11-19)

`WAVE-05` · 2026-11-19 · unqualified

Two isolated tests confirm that the 4 fragments are necessary:

1. **frag3/W5 removed** (carries piece 4 with the marker at 0x2340) → 0 flips.
2. **frag0/W2 removed** (carries piece 1, NOT the marker) → 0 flips.
   Waves pass all gates (`win=1`, `reject=-`,
   `shape=7/7`, margins 700-1300 µs) but the trigger returns
   systematically `0x202` (path not found).

Test 2 is decisive: the marker was still delivered (by W5), so
it is not a detection problem. It is the **path itself** that
cannot be traversed when an intermediate piece is missing.
Each fragment populates a cache entry of the normalizer on the
fsp-srv side; the trigger needs ALL these entries to resolve
the extended path of 0x2441 bytes.

Alula says he eliminated these threads in his version; he does not
use markers at all (detects success by "did the read contents
change"). He therefore removed the need to deliver the path in 5
pieces. Do not retry without understanding his mechanism.

Technical point: the extended path (0x2441 bytes, 5 pieces of
0x800) is delivered by 5 separate IPC (1 trigger + 4 fragments).
The HIPC limit is ≤2 X-descriptors per message, so all pieces
cannot be put on the trigger alone.

## Pre-reserve the group before candidate storage (2026-11-19)

`WAVE-04` · 2026-11-19 · unqualified

A payload variant succeeded on a console after factory reset. Its
journal reaches `MEMORY ALIAS VERIFIED`, `MEMORY ADDRESS VERIFIED`,
and `USER STORAGE ACCESS VERIFIED` (`local working copy (outside repo)`). The
report compares the variant to commit `706e99f` and states that the verification,
invalidation/retry, and two-copies-per-prefix trials were not enough alone. The
result is therefore material proof of success, and a strong clue in favor of
changing allocation order.

In the variant, the group of 59 reservations is opened before
`openContentStorage()`. The measured candidate allocation cost is then
subtracted from the group counters, and the same group is used for
the first copy wave. This matches the order of the reference port
`ns2jb`. When the canary already flips, test this arrangement before touching
delays: the problem may be heap shape at alias creation time,
not the race window.

The cause remains an inference: the successful build contains several changes
and the observed success does not yet prove that allocation order is the
only factor. To port the fix, start from behavior and keep the dynamic
`workerRoles` configuration from the current branch; the compared variant is
based on an older commit.

## Wave caps are per prefix, not per attempt

`WAVE-03` · unknown date · measured

In the current tree, two budgets bound each `nulWrites` step, not all
header copies: `MAX_COPY_WAVES_PER_STEP = 5` for the alias and
`MAX_ADDRESS_WAVES_PER_STEP = 5` for address and retirement steps.
The alias has 7 steps, up to 35 potential waves. `buildSignedCachePlan`
produces 40 bytes; `nulWrites` can produce up to 40 steps, so an address
replacement can cost up to 200 waves. T47 measures about 19
steps on a current plan, up to 95 waves if each prefix consumes
its full budget.

Analysis caps are 5 address candidates and 16 metadata pages. The code
can also copy the two period-test prefixes and install up to two
plans in promotion (array plan, then restore on error). The very
conservative mechanical bound is therefore 9 290 header copy waves per
attempt, plus up to 13 campaign waves, and up to 11 attempts: 102 333
wave executions in the maximal combinatorial case. This is not a realistic
estimate; steps depend on computed plans and early stops. The important
point is that no cumulative cap exists, even though `wavesStarted` and
`copyWavesTotal` keep counters. Choose a global cap only after
measuring the distribution of waves of qualified executions: an arbitrary threshold
can remove the success rate without proving a proportional reduction in risk.

Next discriminating test: use existing traces, then if they are not
enough instrument only JS counters with no extra IPC:
header steps, tries per step, waves launched, and effective W12 send.
Compare the cumulative number of trigger sends between successful and
aborted attempts. A global cap is justified only after that distribution;
`wavesStarted` alone includes waves that did not necessarily reach the
normalizer. The summaries consulted do not give the W12 result for all
copy waves and no raw per-wave log was found. The measurement to
add must distinguish, after join, successful W12 transport, the
`triggerAborted` flag, and the SFCO result; do not reduce them to a single "successful
trigger".

### Historical measurements not to confuse with a brick risk

The `local analysis project (outside repo)` findings give observed exposures,
but none of these runs is a brick run or an exhaustive counter of
W12 requests:

- F51: 18 waves for the 7 alias steps; a cap of 1-2 per step would
  have cut a verified alias.
- F53: 37 waves reported in total, including 30 copy waves; alias and address
  read qualified, cleanup succeeded.
- F54: on the second Try19 launch, 187 waves total, including 180 copy
  waves (90 for the alias, 90 for retirement); the guards left the
  candidate open and skipped cleanup. This run used a historical
  cap of 90, not the current cap of 10 per step. It proves that a historical
  loop could expose for a long time, not that this frequency is necessary
  nor that 180 W12 triggers reached the normalizer.
- F55: 24 waves, including 17 copy waves; alias qualified, read guard rejected,
  retirement and cleanup succeeded. F62: 71 waves, including 63 copy waves; root/NCA/save
  proof read-only, cleanup succeeded.
- F70: three canary-only campaigns of 12, 8, and 15 waves; six positive windows
  qualified, two flips. F76 succeeded after two campaigns with no flip; F77
  then documented three complete sends that each exhausted ten campaigns
  with no flip.

Safety consequences: do not arbitrarily lower the per-prefix cap
(F51/F53); the data also does not validate unlimited retries (F77).
A stop after two campaigns without a flip would have missed the F76 success. Keeping the
existing budget is a reliability compromise, not a proof of safety.
The most worrying signal is F54: after 90 failures per branch, the
candidate/cleanup state remained uncertain; guards correctly preferred
to preserve the handle over an unproven cleanup.

`STABILITY_STUDY.md` reports a drop in free space from 62.6 to 46.6 MiB
after about 50 waves in a degraded save state, but the compared runs
also had an auxiliary allocation defect. It is an indirect signal of
cumulative cost, not a wear measurement nor a brick cause. F77 states that the
global save state was not measured. Do not turn these figures into a
brick probability or proof that Commit restores free space.

## Wave concurrency cannot be removed, only bounded

`WAVE-02` · unknown date · measured

`sendIPC` is a blocking round trip: the code rereads the reply in the request
buffer (`cmifReply(REQ[i])`), so a thread holds only one request
in `fsp-srv` at a time. The number of simultaneously accepted requests
equals the number of blocked workers. Sending packets sequentially from a single
thread serializes everything server-side and removes the race. There is no
other IPC primitive in the loader: concurrency is not an interchangeable
implementation, it is the overlap condition.

The gate graph bounds the possible reduction. `groupReleasedGate` is signaled only by role 9,
`guardLaunchedGate` only by 11, `bottleneckDoneGate` only by 1: as long as trigger 12 runs,
`workerRoles` must contain 1, 9, and 11, or the cascade blocks. Trigger 12 is not
decorative either, because `abortControl`, `abortHoleControl`, and
`negativeControl` are computed from its samples. The only removable roles are therefore 2-5
(fragments 1002) and 10 (one of the two renames). Since heap layout is the dominant factor (T46.9),
removing them lowers the success rate together with exposure: bad trade-off.

The 59 reservations are created sequentially on a single thread, and the client validates
`count * 208` (`0x2FF0`) on counter `[5]` of `cmd 1009`. Delta F45 comes from this client
constant. The release peak in the shared service therefore does not depend on worker count, and no
concurrency reduction removes it.

The three shared paths are already serialized: allocator `0x7100fef050` under
`DAT_7100fd2b90`, slot table under lock `+0x1A8`, reference counter of `0xD0` objects
(`+0xC8`) in `ldaxr/stlxr`. The race is not an allocator corruption but a
use-after-free in a recycled chunk.

Levers that genuinely improve the risk/benefit ratio, none touching the primitive's form: compress
`roleDelays` (exposure duration), cap attempts, refuse a wave whose heap preconditions
do not hold. F76 succeeded after two campaigns without a flip and F77 exhausted ten
campaigns without a flip three times: the current cap of 11 attempts is not proven by the data.

Remaining unknown: closure of the address release `group.outer`, a domain wrapper
created after the 59 objects, while `rootObj` and `rootCopy` keep the session. The immediate
cascade of the 59 releases is not established, so neither is the actual duration
of the transient window.

## The wave is already qualified without marker, and the lock is data

`WAVE-01` · unknown date · unqualified

A wave's qualification does not rest on the canary. `checkWindow` aggregates
about twenty structural conditions: `shape` (eight overlap spans via
the loader's `qualifyOverlap`), `margin>=300` µs on `receiveMarginUs`,
`no-abort` (trigger samples), `commit`/`read`/`tails` (CMIF codes),
`pre-release` (`cmd 1009` counter `[5]`), `paths` (`changedPaths`). The
canary only adds one bit: `canaryType` goes from 1 (file) to 0 (directory). It is already
a structural reading.

The reference's markerless method is **differential double poisoning**:
two reads of the same block with an output buffer filled 0xA5 then 0x5A,
accepted only if both succeed, give identical bytes and different from
both poisons, compared to an already captured baseline
(`verify-proof.cjs`, `fs-memory-control.cjs`). No pattern planted in the
file. The poison proves the buffer was written; that is what distinguishes a
real reply from an unsent packet (T48.1).

Two weaknesses of current detection: `canaryType === 0` confuses
"redirected" with "directory for another reason", and `checkWindow` is
conjunctive, so a wave that flipped can be discarded for a merely diagnostic
condition. `paths` on the other hand is protective: if another path
moved, overflow touched wider than expected.

Real blocker: no per-wave recording is persisted. `cacheCounter5`,
`roleTimings`, `shape`, `marginUsRaw`, `preReleaseUsed`, and `guardSamples` are
computed then displayed only in verbose mode. Without this data set, a predictor is not
falsifiable. A deterministic prediction before the wave remains out of reach: the outcome
depends on interleaving in `fsp-srv`. Realistic levels are the rejection filter
(counters) and the in-wave activity indicator (two reads that differ ⇒ a concurrent write occurred).
