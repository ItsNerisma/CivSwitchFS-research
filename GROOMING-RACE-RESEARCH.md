# Research: winning the grooming race (probe solver)

> **Verdict by axis (2026-12-14).**
> - **Native batch: dead**, server floor, ALLOC-30/43.
> - **Parallelism / adaptive: time, no conversion**, ALLOC-73: single budget drain + hold + room = 394.
> - **Freeze: placement tool, not stock**, PLACE-43 armed / ALLOC-74 with no stock effect.
> - **Release: resolved**, WAVE-39.

Research of 2026-12-09, off console. Goal: answer the solver's core problem, namely that
grooming lasts ~10 s, the game releases chunks throughout that time, and the construction (N=1,
f=0, k=0, P at the bottom) runs a race against this ebb. Each track is backed by a measurement in the repository
(a log, a line of code) or marked hypothesis. No console command was launched.

The five requested axes are covered: grooming speed, other ways to exhaust pages, pausing the game
threads, payload efficiency, and porting the fork VM. The guiding thread from the measurements: the bottleneck is not where expected, and the race is won
more reliably by stopping the ebb than by accelerating the drain.

---

### 1. The problem, as the logs measure it

The reference run is `logs/20261208-160243-229Z.log` (17:02), the most recent and the most complete.
Time breakdown taken from the relay timestamps:

| Phase | Window | Duration | Content |
|---|---|---:|---|
| 0 to 3 (recount, conditioning, groups, parking, hole) | 43.914 → 45.452 | 1.54 s | 8 lights + 8 heavies, 8 groups, 11 pages, burst 1953 + edge 33 |
| **4 hold** | 45.452 → 50.056 | **4.60 s** | 341 lights + 105 fine, consumption up to keep=283 pages |
| 5 to 6r (synchronizer, fill, slab, span release) | 50.059 → 50.865 | 0.81 s | burst 3456, retire 127, fill 127, close session span |
| **6 mix (late drain)** | 50.865 → 51.998 | **1.13 s** | coarse declined (budget), 76 lights in fine JS step |
| 6b pin | 51.998 → 53.436 | **1.44 s** | 128 anchors, free stuck to the floor (see §4.4) |
| total entry → summary | 43.914 → 53.438 | **9.52 s** | the problem's "~10 s" |

The game's ebb, same measurement: on run `logs/20261208-154315-529Z.log` (16:43), the entry drain
crosses the class-51 arena boundary at the 23rd light (16:43:16.568, T+0.33 s). At the late mix
(T+7.4 s), the boundary has moved back beyond a hundred (the mix opens 81 lights without ever crossing,
stopped at the floor). The ebb is therefore **≥10 class-51 chunks per second**, a figure the comment
of `batchOpenLights` also gives ("every second worth ~10 chunks of game refill") and recorded as
`STATE-30`. Each second of pipeline costs one more mix light, and each mix light costs
~14.5 ms.

And the starting boundary is not a boot constant: `ALLOC-29` measures 125 arena chunks at
immediate launch after reboot, 305-445 on iterative boots, 453 after five minutes of menu.
Initial depth is therefore **the game's lifetime**, and the ebb during the run adds to it.
Run 16:43 illustrates both at once: it starts from the shallowest boot ever measured (crossing
at the 23rd light, under the 125 of ALLOC-29) and its late mix still inherits a boundary at ≥81,
that delta is pure intra-run ebb.

The comparison with the fork is illuminating in a bad way:

| Quantity | Us (Civ7, 23.0.1) | Fork (SB4, 23.0.1) |
|---|---:|---:|
| Total region B | 26 Mio = 6656 pages | ~13 Mio (`SOLVER-GUIDELINES.md`) |
| Live pages at boot | ~5727 (6656 − 929 free) | ~2400 |
| Free at entry | 0x3A15C0 = 929 pages | 0x368F40 = 873 pages |
| Known background actors | continuous ebb ≥10 chunks/s | only one: BCAT, 0xE040, two canonical states |

Free at entry is almost the same on both sides. What differs is the **live surface**:
2.4 times more allocated slabs on our side, hence 2.4 times more candidates to empty and return pages
mid-construction. The fork does not face our race: its background fits in two states
(`stage2-background-state.cjs`, `BACKGROUND_STATES = [0, -0xE040]`), its gates require entry to the byte
("100 qualified clean starts converged on an exact value per edition",
`NS2JB-DETERMINISTIC-ANALYSIS.md` §6.0), and its host is frozen during native runs: SmileBASIC is
blocked in the native call while the VM works, it cannot emit FS traffic. We
work inside a live host.

Direct consequence for what follows: the core problem is not "26 Mio to drain", it is
"an arena whose depth follows the game's lifetime, plus an ebb of ~10 chunks/s and a
risk of page return mid-window, for ~10 s". The levers attack different halves:
launch regime sets starting depth (zero code), pause removes the flow, speed reduces exposure.

An arithmetic precision that changes how the hold reads: `ALLOC-23` measures the span class arena
at ~424 chunks (~2.77 Mio) on a typical boot, and concludes that "the floor only redistributes
who consumes the arena (drain, hold, mix): the total is the total". The hold is therefore not mainly
a buddy page consumer: it pays **the arena first** (its ~446 lights ≈ 424 chunks), and only
after the arena do its lights carve the frontier. On an early boot (arena 125, `ALLOC-29`),
the same hold crosses the arena early and carves earlier; on an iterative boot (arena ≥424), the hold
exhausts itself in the arena and the mix inherits the rest, exactly the `crossing=none` of the two
reference runs.

---

### 2. What is already dead (do not reopen)

For the record, with references, before the new tracks:

| Track | Verdict | Reference |
|---|---|---|
| Native batch to speed up lights | **Refuted by measurement**: see §3.1, `ALLOC-30` | logs 155014 vs 160243 |
| Reservation groups (cmd 1200) as page consumer | **Dead**: the group of 59 never carves a slab, class 0xD0 always has a reservoir | ALLOC-09 |
| Draining the span class to force a page carve | **Dead**: 270 spans held without a single carve, the object cap bites before the bottom | ALLOC-22 |
| Reopening a storage to drain several chunks per pass | **Dead**: the IVFC construction is shared, an open consumes one chunk and the close returns it | ALLOC-26, ALLOC-25 |
| Fill by held opens (class 42) | Dead: `OpenFile` retains only 0x28/0x40/0x138 | ALLOC-21 |
| Exhausting the probe table (cmd 2 ×499, cmd 400 ×14307) | Dead: poisons the heap for good | WAVE-03, ALLOC-05 |
| Reading buddy state via fsMemory / carving a 0x4000 block | Dead: three dead console runs | ALLOC-16, ALLOC-18 |
| `svcQueryProcessMemory` wrapper in Civ7 | Dead: 0 wrapper, NPDM bit clear | ALLOC-17 |
| Trigger path copy in class 43 as overflowing buffer | Corrected: scratch 0x301 class 42 overflows | ALLOC-19 |
| Simple rename as a held guard | Dead: transient, parked is needed | WAVE-21, HANDOFF |

---

### 3. Axis 1: making grooming faster

#### 3.1 Native batch will gain nothing: serialization is in the service

This is the research's most important measurement. The hold measures 4.2-4.5 s in a JS loop (logs
`154315`, `155014`) and 4.60 s in chained native frames (log `160243`, `bulk=341/341` via
`batchOpenLights`, proven active by the 17:00 run that logs `batch: slot 1 failed at opened=1`).
Same volume, same rate: **~13.5 ms per `cmd 2`, whatever the sender**. The JS chain costs
only ~1 ms per light (preparation + parsing), the rest is serialized server work on the session.
The claim in `SOLVER-GUIDELINES.md` ("the same frames bring it to a fraction of a second") is
refuted by the log. The batch gain remains real but elsewhere: the JS thread is busy waiting for the
worker (`waitRawThread`) and does not yield back to the game loop between lights. New fact,
recorded as `ALLOC-30`.

What this implies: speeding up the hold no longer goes through transport. Two levers remain, both
to validate in one run each.

#### 3.2 Parallelizing lights across several sessions

The service has a pool of twelve workers (ALLOC-13), and the wave already proves it serves several concurrent sessions
(guards and drainers parked together). The open question: do two `cmd 2` mount in parallel,
or does mount serialize on a global lock (content registry, card access)?

Protocol: open 4 arena sessions (instead of one), launch 4 native workers of ~85 lights, measure the
wall. Verdicts:

- wall ≈ 1.2 s → mounts parallelize, the hold drops to ~1.2 s, and the path opens for the whole
  pipeline;
- wall ≈ 4.6 s → global lock, the track is dead and only §3.3 remains.

Risk: the entry cap ~18 (measured, `0x328E02`, HANDOFF). Run 17:02 already holds ~11 sessions
(reader, arena, span, guard/drainer/commit/trigger clones). Four more reach ~15, under the
cap but close. Plan 3 hold sessions, not 4, and count entries in the log.

#### 3.3 Consuming the frontier by parallel class-2 bursts

`cmd 400` costs ~0.19 ms per object (measured §1: 3456 objects in 0.72 s, two orders of magnitude under
the light) but fills a page in 128 objects, so ~26.9 ms per page sequentially: three times more
expensive than the light per page. The reversal: it is a server operation trivially parallelizable
(pure allocation, no I/O), and class 2 eats fragments first (smallest-fit), so a mega-burst in parallel on N
sessions does the fork's "exhaust short extents" job at a speed the light cannot reach. Volume:
582 pages ≈ 74 500 objects, or ~5 sessions at the cap 14307. The entry cap is the same as §3.2,
but here each session brings 112 pages.

Protocol: 3 sessions × 128 bursts in chained native frames, switching to lights for the
surplus. Verdict: wall for 582 pages; compare with 4.6 s.

#### 3.4 Adaptive hold: consume only what the buddy claims

The current hold is blind: it consumes free − keep in one go. Yet the real goal is "P is the lowest
free page, and nothing free under it" (`HEAP-SOLVER-PLAN.md`, "N = 1 by construction"). On a
clean boot where free is already a single run, most of the 582 pages are there only
to lower the frontier. The adaptive version, already sketched in `SOLVER-GUIDELINES.md`:

1. skip the hold, try the synchronizer directly;
2. read the delta (`beforeFree − heldFree === 0x1000`, self-verifiable);
3. if P is not a page, add a pressure dose (§3.2/3.3) and retry.

Expected convergence in 2 to 3 iterations. The unknown: boot-to-boot fragmentation state,
which no dump can measure (ALLOC-16/18). This is precisely what iteration absorbs without knowing.
This lever becomes dominant if §3.2 fails (global lock): it divides volume, not rate.

One bound not to cross, though: "the total is the total" (`ALLOC-23`). The boot arena must
be consumed by someone, drain, hold or mix, and the adaptive hold cannot skip it, it can only
shave what is beyond. Combined with the launch regime (`ALLOC-29`), the arena volume itself
drops from ~424 to ~125 chunks: that is the real volume reduction, and it is free.

#### 3.5 Shrinking the need, not only the speed

The keep of 283 pages (1 + span 26 + tail 256, became 480 on the solver branch) exists to finance the mix and the wave. Yet the
deep mix (boundary > 100) is a direct consequence of the ebb during the ~8 s before it. Closing the
ebb (axis 3) brings the frontier back toward the ~25 lights measured at entry, and the 256 tail can
drop back toward ~150 pages. Each fewer tail page is one fewer hold page. To handle
after axis 3, not before: it is its consequence, not its prerequisite.

---

### 4. Axis 4: payload efficiency

Less spectacular, but each millisecond below reduces exposure to the ebb the same way
as §3.

#### 4.1 Waits that yield back to the game

`await log(...)` yields the JS thread to the game loop ("awaiting it yields the JS thread to the game
loop: milliseconds", comment in `run()`). The pipeline contains about fifteen `await step(...)`
plus the `waitMs(10)` of the 6r polls, plus `waitMs(SETTLE_MS)`. Each yield is a window where the game
runs and releases. It is not a question of removing them all (diagnostics need the lines), but
the production pipeline can wait only at decision steps, and stream progress lines as pure
fire-and-forget, flushed at the end of the run. Expected gains: a few tens of ms of wall,
especially reduced exposure. Reserve for the final build.

#### 4.2 The fine mix costs 14.5 ms per step, and it is almost all server

Each fine mix step = one light (13.5 ms server, §3.1) + one `sampleFree` (2 sends `cmd 1009`). On a
deep mix at 100+ lights, that is 1.5 s. Two mitigations: the coarse in frames already exists but was
declined on budget on the last two runs (`0c: the budget leaves no batch above the fine floor`);
with the frontier brought back low (axis 3), coarse becomes financeable again. And `sampleFree` per step can
move to one sample every K steps in the flat part, returning to step-by-step only after the
first unusual `0x1c60`: the order of magnitude of the gain is half the mix time, without losing
precision at the frontier.

#### 4.3 The "vacuum": consuming the ebb as it comes

The ebb releases ~10 chunks/s into the class-51 arena; the mix must re-eat all of them at once, at
the end. A native worker can consume them as they come: a linear frame `[send light_i, sleep
250 ms] × 40` holds 10 s of continuous drain for a cost of ~40 lights (the same volume as the deep
mix, but spent during it, and the mix then starts from ~0). Two rules:

- the vacuum must open only what the ebb releases, otherwise it bites into fresh spans and moves the
  frontier itself;
- a linear frame cannot branch on the counter: that is exactly the fork VM's use case (axis 5):
  `read c5 ; if rise ≥ 0x600, open a light ; sleep`. Without a VM, the linear version
  is playable but must stay very conservative (one light every ~500 ms, and stop before
  phase 6).

This mechanism makes construction robust to the ebb **without** pause, and it stacks with it.

#### 4.4 The pin anomaly: 1.44 s for 128 anchors

The gap "6 targets" → "6b pin" is worth 1.44 s (17:02) and 1.40 s (16:43), for a burst of 128 class-2
objects that should cost ~27 ms (§3.3). Both runs have free stuck to the floor (0x7f360 and
0x77060 against a wave floor of 0x78000, service freeze measured at ~0x67000). Most
parsimonious hypothesis: the service slows down when its working margin approaches the freeze, each open becomes a
free-for-all. To check on the next run: timestamp the pin step on a run where free stays
> 0x90000 (possible if the mix crosses early). If confirmed, it is one more argument to stop
driving the pipeline flush with the floor, hence for §3.5.

---

### 5. Axis 2: another way to exhaust pages

The tour of page consumers by IPC, with measured costs:

| Means | What a call consumes | Time per call | Verdict |
|---|---|---:|---|
| `cmd 2` (light) | 1 arena chunk (~0x1C60 of c5); carves pages only when arena empty | 13.5 ms | the only heavy consumer known, serialized by the service (`ALLOC-30`) |
| `cmd 400` (class-2 burst) | 1/128 page per object, carves at the buddy | 0.19 ms | parallelizable, eats fragments first; release by session close (ALLOC-24) |
| `cmd 200` (heavy) | ~0 (chunks, shared IVFC cycle) | ~24 ms | capped ~18 entries, not a volume consumer (ALLOC-26) |
| `cmd 1200` (group 59) | 0 page (class-13 reservoir) | 3 ms | never carves (ALLOC-09) |
| Dirty write 1 Mio (commit) | region A, out of counter | n/a | wrong pool (ALLOC-23) |

There is therefore no hidden "big" page consumer: the class geometry is established
since ALLOC-13/ALLOC-19 and the table above is complete for this build. The only rate unknowns are the
two parallelism experiments (§3.2, §3.3). Beyond that, "exhaust faster" and
"exhaust less" (§3.4, §3.5) are the only two directions the measurements leave open.

One reversal to keep in mind, though: the fork's formula shows that the volume to consume is
not the entry free but "everything lower than P"; its exhaust-short-extents (~100 pages)
suffice because the bottom of ITS region is already a single run. On our side, the 5727 live pages
interspersed mean that "lower than P" costs almost all the free. That is the real reason
our hold is 6 times its own, and it is structural: no new IPC will change it, only
pause (the ebb) and adaptive (the volume) attack this factor.

---


### 6. Axis 3: pausing the game (the preferred track)

This is the requester's preferred track, and the measurements prove them right: it attacks the ebb
(chunks/s), page return under P (the silent killer of N=1) and the mix boundary drift,
in one gesture. It has one mechanical prerequisite and two code adaptations. Everything below is
verifiable in the repository or on SwitchBrew/libnx; nothing has been tested on console. **[Note of 2026-12-14: the three wrappers were qualified at runtime on 2026-12-08 (PLAT-08: SetThreadPriority/GetThreadId/SetThreadActivity read instruction by instruction on console).]**

#### 6.1 The mechanism already half exists in the code

`borrowThreadScheduling()` (`src/core/threads.js`) already knows how to walk the nn::os thread list
(`THREAD_MANAGER_PTR`, sentinel `+0xF8`, handles at `node + 0x1B0`). The pieces for the pause:

- `svcSetThreadActivity` = **svc 0x32**, `ThreadActivity : Runnable=0, Paused=1` (libnx
  `svc.h`, Atmosphere `kern_svc_activity.cpp`; the SwitchBrew constants table is stale on this
  point, take the libnx values);
- the caller is excluded without reading a tid: the kernel **refuses** to pause the calling thread
  (`ResultBusy`), self-exclusion is therefore guaranteed by construction;
- the access restriction is: same process, thread in a Waiting or Runnable state. Our targets
  (game threads) qualify; our raw workers are created by `svcCreateThread` and do **not** appear
  in the nn::os list, they are not enumerable by this path and risk nothing;
- mandatory symmetric resume: `Runnable` at the end, in a `finally`.

**Correction 2026-12-14 (STATE-41).** `svcGetThreadId` (**svc 0x25**) does not exist on this
build: the `svc #imm ; ret` scan finds it for `svcSetThreadActivity` (0x32) but not for 0x25,
and the first version skipped the freeze silently (`FREEZE: skipped (svc-get-thread-id-unavailable)`).
The design no longer reads it at all: it relies on the caller's `ResultBusy` self-refusal, which
does not appear in the nn::os list; the freeze lands on 14 threads paused out of 16 nodes, 1 refused.
PLAT-08, which cites this §6.1, is a 2026-12-09 state corrected by STATE-41.

Only one wrapper is missing: `svcSetThreadActivity` (0x32). The precedent
`findSvcSetCoreMask` shows the way: scan the neighborhood of known svc wrappers for the pattern
`svc #0xNN ; ret` (`0xD4000641` for 0x32), with the adjacent `ret` as guard.
The SDK text has already been scanned on console without incident (0x3471000 bytes, log 20261207-130928).

#### 6.2 What still runs during the pause (and why it is enough)

| Actor | State during pause | Needed by us? |
|---|---|---|
| JS thread (us) | active (excluded) | yes: driver, polls, readback |
| Our raw workers | active (outside nn::os list) | yes: the wave |
| fsp-srv (other process) | active, 12 workers | yes: all grooming is IPC |
| Game nn::os threads | **paused** | no: their FS traffic is the ebb |
| Game render/audio/IO | paused (frozen UI) | no |

The deadlock risk is low by construction: our sends go through `IPC_SEND_DISPATCHER`
directly (no nn::fs client lock), the FS server is another process, and our workers
wait only for our own signal pages. The real risks are elsewhere:

1. **Game watchdog.** Civ7/Coherent may have a heartbeat that force-crashes after N seconds
   without tick. Unknown, undocumented. Hence the recommendation: aim for a short pause (§6.4), not the
   10 s of the whole pipeline, until the watchdog has been gauged.
2. **HOME/suspension mid-pause.** Do not touch the console during the run (already the rule).
3. **A game thread holding a server lock at pause time** (for example parked on the
   save mutex): the pause only prevents *new* traffic; a handler already in flight
   finishes. This is benign for us, it just freezes the state a bit more.

#### 6.3 Two game dependencies to replace before the total pause

The current pipeline relies on game traffic in two precise places, identified in the code:

1. **The release return depends on a resuming allocation**: "the free is applied when the
   game's own file system traffic resumes" (`runPlacementWave`, the `waitMs(RELEASE_SETTLE_MS)` /
   `RELEASE_CONTROL_MS`). Page return is deferred until the next page request
   (ALLOC-14/ALLOC-20: the page leaves the slab at close, parks at the buddy, is re-binned only on
   the next request). If the game is paused, it is **our** kick that must force the page request. The current kick can be
   served by the class-2 freelist that release 6a left ("so it
   never asked for a page"): replace it with a burst of 8+ class-2 objects (eats the 7 chunks
   released in 6a, then demands a page), or a path request that carves. Control measurement: the
   `kick=+0x1000` of the wave line must come back without the 60 ms of yield.
2. **The log churn measurement** (`churn=` on the release→control window) would become mute. It is
   a loss of diagnostics, not function: accept it, or replace it with a measurement mini-vacuum
   (§4.3) that counts chunks consumed during the pause: this counter MUST stay at ~0, and it is the
   run proof that the pause works.

#### 6.4 Recommended sequence: short pause, not total pause

The safest and most useful version does not pause the 10 s of the pipeline. It pauses the **end**:

```
pipeline 0 → 6 as is (the deep mix is accepted)
pause(level 1: all nn::os threads except us)
late mix: the frontier no longer moves while we cross it
victim open, anchors placed
wave (adapted release §6.3-1)
readback
Runnable resume (finally)
```

Target pause duration: ~2 to 4 s (mix + wave + readback). At that rate, the watchdog, if it exists at
60 s, will never see anything. Direct gains measurable in the log:

- the mix frontier no longer moves between mix entry and victim (today it advances by
  ~10 lights during the mix's 1.13 s alone, before even the 8 s of hold that dug it);
- no page return under P between synchronizer and shot (the `kick` gate, §6.5, becomes reliable);
- the dose gate reads a state, no longer a race.

Soft variant if the watchdog worries: `svcSetThreadPriority(handle, 63)` on all listed threads
(svc 0x0D) instead of the pause. They stay Runnable (no apparent freeze), but go after us
on the core... except during our blocking sends, where the scheduler puts them back in the race. The soft variant
reduces the ebb during active JS phases but does not remove it during IPC waits;
keep as fallback if the pause crashes, not as first move.

Experiment protocol (the user launches): instrument first, pause next.

1. **E1, diagnostic without pause**: log `countLaunched`-style the entry boundary AND re-read
   `sampleFree` at three pipeline points (end of hold, start of mix, after victim). Confirms
   ~10/s and gives the exact boot drift. Zero risk.
2. **E2, dry list-pause**: enumerate threads (the walk exists), log handles/priorities/masks,
   pause nothing. Checks the list (how many threads, our tid clearly absent from the pauses) and the
   session entry count. Zero risk.
3. **E3, pause for 2 s then resume**, without wave: pause at mix start, run the mix, open
   the victim, resume, do NOT fire. Reads in the log: frozen boundary (lights consumed ≈
   mix entry), no drift. First contact with the watchdog, wave not armed.
4. **E4, pause + complete wave** with the adapted kick (§6.3-1). The verdict remains the readback.

#### 6.5 Strengthening the wave against residual drift: gate on the kick

Whatever the pause, a page return under P remains possible (our own pipeline releases: 6r
returns 26 pages above P, that is intended; an internal service actor can return below). The
wave line already measures `kick=±0x1000`: turning it into a **gate** (do not fire if the kick has not
returned exactly one page) turns a silent miss into a clean wait. One line of code and one
condition, zero cost. Do it independently of everything else.

---

### 7. Axis 5: the fork VM, ported to us

#### 7.1 What it really is

The fork's "resident VM" is not an emulator: it is an **interpreter of branching native calls**,
executed by a ROP frame on a native thread (`engine/shared/resident-vm.cjs`,
`vm-program.cjs`, `vm-frame.cjs`). The program is a table of lines of 0x50 bytes:

```
line = { fn, args[4], result, mode (NEXT|BRANCH|RETURN), next, zero, nonzero }
```

The core is a graph of blocks: call `fn` with the line's args, save the result, test
(compare to a constant via `equal64`, or `normalizeStatus`), branch on zero/nonzero, advance.
Return is by `longjmp` to the calling context with `DONE_VALUE`. The required gadgets are
snippets of one to three instructions (`engine/switch2/app/thread-code.json`): `identity64`
(`ret`), `load64` (`ldr x0,[x0]; ret`), `store64`, `equal64` (`cmp; cset; ret`), `normalizeStatus`,
`decrement64`, `addMemory64`, `memoryNonzero64`, `and32`. The fork uses it for:

- the full synchronizer in a single native run: loop `send + advance pointer + decrement +
  test` on 255 objects, with counter read and branch on the low-water, the
  `beforeFree − heldFree === RESERVATION_BYTES` check **made on console, in the run**
  (`stage2-placement.cjs:525-566`);
- persistent workers that wait for their gate, execute, signal, and loop on the
  next generation with a stop flag (`stage2-worker-pool.cjs`): the whole wave lives in native.

#### 7.2 What it buys on our side, precisely

Our current limit is written in the code: "a linear ROP frame cannot branch on the counter
reply" (comment `SWEEP_PARKING_RETRIES`). The VM cancels it:

1. **The dose gate decides in native.** Today the trigger leaves on a JS poll of launch bytes,
   and the parking verdict is post-hoc; the fork, however, reads the counter in the window and
   cancels without a branch via `memcpy(input, zeroByte, decision)`. A VM trigger frame would do the same:
   `cmd 1009`, `equal64` on the band, `normalizeStatus`, zero bytes in the path if out of band. The
   decision goes from "a few ms of JS" to "a few native µs", and the JS thread leaves the
   critical window. This is exactly the lesson of ANALYSE: "a host round trip costs
   milliseconds, the gate must decide in microseconds".
2. **The §4.3 vacuum becomes safe**: the loop `read c5, if released ≥ 0x600 → one light, else sleep`
   requires a branch that only the VM gives. Without it, the linear vacuum risks nicking
   fresh spans.
3. **Construction self-verifies on the spot**: the adaptive hold (§3.4) and the synchronizer can
   loop `pressure → delta → retry` in native, without a JS return between iterations.
4. **Persistent workers** replace frame relaunches with a native wait-gate; with the
   pause (§6), the wave can stay armed in native while JS prepares the rest.

#### 7.3 What it does not buy (to avoid lying to ourselves)

- **IPC rate.** Each FS operation remains a send-wait-reply, and §3.1 shows the service
  serializes mounts at ~13.5 ms. The VM will not touch the hold wall; the levers remain §3.2 and
  §3.3. The IPC constraint does not disappear, it just stops being driven by the JS pace.
- **The number of ROP gadgets.** The VM chains the same gadgets as our frames; it adds
  a few, all tiny.

#### 7.4 Estimated port cost, low

- **Gadgets**: six to eight snippets to find in the Civ7 SDK by pattern scan with `ret` guard
  (safe precedents: `findSvcSetCoreMask`, main text scan 0x3471000 bytes). The Civ7 SDK is
  the same family as the fork's (our `GADGET_LOAD_TABLE/CALL4/SAVE_RESULT/LONGJMP` are already the
  direct equivalents of its own); these one-instruction snippets exist thousands of times in
  any ARM64 binary of that size. Risk: read-only access to mapped text.
- **Frame builder**: extend `buildRawFrame` (`src/core/threads.js`) so args can come
  from a state address and results are published to the next line; the FRAME_STEP 0x140 layout on both sides shows the same lineage.
- **Lowering**: `vm-program.cjs` is pure JS (graph validation, topological order), portable
  on the payload side in ~200 lines; it runs on the console side in our V8, not on the PC.
- **Size**: counted in tens of Ko minified, within the `MAX_PAYLOAD_BYTES` budget with margin.

Recommended sequencing: the VM is not the first move (the pause is), but the §4.3 vacuum and
the native dose gate make it the **second** most profitable lever, and it is the only one that makes the
wave insensitive to V8 pacing without touching the console.

---

### 8. Synthesis: in what order to attack

Ranked by yield/risk, from the measurements above:

| # | Action | Expected yield | Risk | Cost |
|---|---|---|---|---|
| 0 | **Reboot + immediate payload launch** (`ALLOC-29`) | arena 125 instead of ≥424: hold and mix shortened by a third, zero code | none, it is a protocol | none |
| 1 | **E1-E4: short pause at pipeline end** (§6) | removes the ebb and drift of N, makes the mix flat | unknown watchdog, gauged in steps | ~1 file, 2 svc wrappers |
| 2 | **Gate on the kick ±0x1000** (§6.5) | a silent miss becomes a clean refusal | none | ~5 lines |
| 3 | **Light parallelism** (§3.2) | hold 4.6 → ~1.2 s if mounts parallelize | entry cap ~18 | 1 run to settle |
| 4 | **VM + vacuum** (§7, §4.3) | wave insensitive to JS, ebb consumed continuously | gadgets to scan | medium, spread out |
| 5 | **Parallel class-2 bursts** (§3.3) | plan B if 3 fails | entry cap | 1 run |
| 6 | **Adaptive hold** (§3.4) | divides volume if fragmentation allows | iterations on unknown state | after 1 and 3 |
| 7 | Tail 256 → ~150 pages (§3.5), became 480 on the solver branch | consequence of 1 | recalibrate after 1 | trivial |
| 8 | Async pipeline logs (§4.1) | tens of ms, less exposure | none | style |

Direct answers to the questions asked:

- **"Grooming much faster"**: three levers survive the measurements, in this order of
  certainty: the launch regime (reboot + immediate launch, arena divided by ~3, `ALLOC-29`),
  parallelism by sessions (to settle in one run), and adaptive once the frontier is fixed.
  The batch is dead by measurement (§3.1).
- **"Another way to exhaust pages"**: there is no hidden consumer (§5); the
  combinations are parallelizing the two that exist, or reducing the volume to consume, and the
  volume is already halved by the launch regime alone.
- **"Thread pause"**: yes, and the mechanics are safer than intuitive (self-exclusion of the calling
  thread, raw workers invisible, FS service outside the process); the real adaptation is the
  release kick, not the pause itself (§6.3).
- **"The fork VM"**: low port cost, real gain but not on rate (§7); it is the natural complement
  of the pause, not its replacement. It erases no IPC: it makes the decision native.

---

### 9. Evidence table

| Claim | Proof |
|---|---|
| Pipeline 9.5-10 s, hold 4.60 s, mix 1.13 s, pin 1.44 s | timestamps `logs/20261208-160243-229Z.log` lines 7→109 |
| JS hold 4.2-4.5 s for the same volume | `logs/20261208-155014-877Z.log` 17.204 → 21.707, `154315` 18.587 → 22.783 |
| Native batch active and with no gain (13.5 ms/light server) | `logs/20261208-160017-516Z.log:19` (live batch) + `160243` bulk=341/341 at 4.60 s ; `ALLOC-30` |
| Ebb ≥10 chunks/s, boundary 25 → >100 in ~7 s | `logs/20261208-154315-529Z.log:35,55` ; `STATE-30` |
| Arena depth = game lifetime (125 early, 453 late) | `ALLOC-29`, logs 20261208-153258 / 153105 |
| Arena ~424 chunks, "the total is the total" | `ALLOC-23` (logs 14:20/14:26) |
| Span drain forces no carve | `ALLOC-22` (270 spans, zero carve) |
| cmd 400 ≈ 0.19 ms/object (3456 in 0.72 s) | `160243:20-22` |
| Group of 59: never carves | ALLOC-09 (4651 waves) |
| Fork: background = BCAT only, gates to the byte | `stage2-background-state.cjs`, ANALYSE-NS2JB §6.0 |
| Fork: synchronizer + verification in one native run | `stage2-placement.cjs:525-566`, `stage2-reservation-plan.cjs:220` |
| VM: lines, blocks, gadgets, longjmp | `resident-vm.cjs`, `vm-program.cjs`, `thread-code.json` |
| svcSetThreadActivity 0x32, Paused=1, no self-pause, CUR_THREAD 0xFFFF8000, GetThreadId 0x25 | libnx `svc.h`, Atmosphere `kern_svc_activity.cpp` (SwitchBrew table stale on the enum) |
| Release return depends on traffic | comment `runPlacementWave` + ALLOC-14/ALLOC-20 |
| Region B 26 Mio / 0x1a00000, SB4 ~13 Mio | `FS-S2-ALLOCATOR-REPORT.md`, `SOLVER-GUIDELINES.md` |
| Entry 0x3A15C0 stable, fork 0x368F40 | logs + `stage2-entry-baseline.cjs` |

> **Note of 2026-12-14.** svcGetThreadId (0x25) is absent from this build, the `svc #imm ; ret` scan does not find it and the freeze design relies on the `ResultBusy` self-refusal (STATE-41).

Remaining unknowns, honestly: service behavior on parallel mounts (E-§3.2), the game
watchdog facing a pause (E2/E3), the real buddy fragmentation (no oracle, ALLOC-16/18),
and the exact nature of the pin anomaly (§4.4).
