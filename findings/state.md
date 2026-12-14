# Boot state and degradation

Which state this boot is in, how it degrades, what restores it, and which freezes or residues it leaves.

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs are fixed and
never renumber. An ID followed by `merged into` is kept as a stub: its content lives in the cited entry.

> **Generation note (2026-12-14).** The entries of 09-12 December that cite constants absent from `main`
> (`PAUSE_GAME_THREADS`, renamed `FREEZE_GAME_THREADS` on `main`, `GROOM_TAIL_PAGES`, ...) describe the **solver
> generation**: its code lives on branch `test/determinism` (planned publication under the name `experiments/solanum-port-attempt`)
> and was never committed to `main`. The current freeze lives on `main` behind `FREEZE_GAME_THREADS` (STATE-41).

<!-- toc -->

## Without freeze, the chain exits clean 3/3 and entry reads exactly 0x3A15C0: the canonical plateau is the idle menu parking, not a freeze artifact, and the wave wall does not move (2026-12-10)

`STATE-40` · 2026-12-10 · measured

`PAUSE_GAME_THREADS=false`, one bot only (game alone), three sends in sequence
(`logs/20261210-101758-556Z.log`, `101820-712Z`, `101840-386Z`).

- **Nothing breaks**: 3/3 `Executed successfully`, `Cleanup complete`, `recovered=yes/1`, drift
  `0`, `-0xc0`, `0`. No hang, no crash, durations 7.8 s / 17 s / 20 s. The freeze hang
  (four occurrences, ALLOC-38) and the fragile freeze+dose+ROP zone drop out of the equation.
- **The entry plateau does not belong to the freeze**: arrivals `0x399760`, `0x3997a0`,
  `0x3a14c0` (`c4`=0x353 then 0 then 0, `c7`=0xa then 0x2 then 0x1), then **entry
  `0x3A15C0` exactly three times**, live game. What STATE-34 showed remains true in its own way:
  the freeze **holds** the plateau, it does not **produce** it; the idle menu reaches it alone.
- **The deep retry runs without freeze** (`101840`): drain stopped at the floor, 500 ms poll, budget
  landed at `0x3a1400`, 3 s wait, re-drain crossing at 258. The line "the game's catch-up
  storm" prints without a storm: when unfrozen it is live game traffic, not a caught-up
  starvation. Do not read it as the measurement of ALLOC-58.
- **`churn=0x0` with the live game** (`101758`, wave launch line): the churn line
  does not separate frozen from unfrozen at the menu, which matches the zero contribution measured on
  2026-12-09 (-0xA0 over 6 s). It therefore does not prove the pause.
- **The wall does not move**: `101758` arms the whole wave (victim recycled at take 2,
  delta 0x10; `parked=5/5` from the **first** sweep line, versus the usual 0/5;
  dose 0xf50 off-band; shot `reply=0x2eec02`; `readback=original`, `hit=-1`). `101820` and
  `101840` drool at boundary hunting: 199 lights at the floor, two passes without a front,
  `bailing to keep the next entry's poison under its cap`, no victim, wave skipped.
  This is WAVE-24, not a freeze wall. The three runs also reach deep crossing
  (255 / 216 / 258 lights, the rule wants 180).
- **Confound**: the payload carried the log overlay then uncommitted, whose lines are
  awaited on a display frame. The durations above do not compare to the second with the
  frozen corpus, where the same wait cost 6.5 s of starved catch-up (STATE-33).

Consequence for the next agent: the freeze is neither the cause of the entry plateau nor the lever
that unblocks the sweep. It only buys the absence of backflow during the pipeline, whose
contribution at the menu is zero, and it costs the hang and the freeze term of the fragile zone.
Look elsewhere: victim acquisition (boundary hunting drools on a deep boot)
and wave parking. Re-arming the freeze only makes sense to measure the game's own
backflow, not to hope for a shot.

---

| ID | Date | Status | Fact |
|---|---|---|---|
| STATE-40 | 2026-12-10 | measured | Without freeze, 3 chained runs exit clean (3/3 `Executed successfully`, no hang) and entry reads `0x3A15C0` exactly three times: the canonical plateau is the idle menu parking, not a freeze artifact; the wave wall is unchanged (1 run arms, 2 drool) |
| STATE-39 | 2026-12-09 | read | AutoSaveFrequency 0 disables autosave (UserOptions.txt, not AppOptions.txt); scheduler 0x20d300 returns if < 1; the LDN installer patches it |
| STATE-38 | 2026-12-09 | read | UI/Modding logs are active by default and target save data (or cache): the 8 MiB dirty budget can be shared with logs |
| STATE-37 | 2026-12-10 | measured | Victim fill is a budget consumer: ~30 lights after a mix of 73, and 292 tail pages financed only 28 |
| STATE-34 | 2026-12-09 | corrected | The frozen window is flat: the ~73 chunks of the mix are our own 6r release (26 pages ~ 70 chunks), not external backflow; the refractory thread (prio 59, c5, rc 0xfa01) is acquitted |
| STATE-33 | 2026-12-09 | measured | A freeze placed cold crosses the whole chain: 7 attempts, shot, resume, cleanup, but the arena still fills with ~73 chunks during the frozen pipeline |
| STATE-32 | 2026-12-09 | measured | The smoking menu empties the arena: idle time gives the lowest fronts (34, 27, 37), activity digs it (boot, transitions, persist 371+) |
| STATE-31 | 2026-12-09 | measured | Two drains, one same inventory: entry consumes 71/189/293, the mix finds 75/83/87 eight seconds later |
| STATE-30 | 2026-12-09 | measured | Game backflow re-releases ~10 class 51 chunks per second during the pipeline: the entry boundary is stale at the mix |
| STATE-29 | 2026-12-04 | measured | Relay and persist are acquitted: the variable is FS history |
| STATE-28 | 2026-12-04 | measured | Two boots at state=0x4000, opposite verdicts |
| STATE-27 | 2026-12-04 | measured | Sleep does not break the alias; 13 reads kill the copy window |
| STATE-26 | 2026-12-04 | measured | The dead band is innocent |
| STATE-25 | 2026-12-04 | measured | c5 separates failing user boots from their own successes |
| STATE-24 | 2026-12-04 | measured | User misses are clean; holding our objects produces the collision |
| STATE-23 | 2026-12-04 | unqualified | Closure of the user boots file |
| STATE-22 | 2026-12-04 | measured | (merged) Our arms held more c5 heap than failing users |
| STATE-21 | 2026-12-02 | measured | A death during a wave forces hard reboot on relaunch |
| STATE-20 | 2026-12-02 | measured | The cost of a failure is not bounded by the sweep |
| STATE-19 | 2026-12-02 | refuted | The churn floor is not causal |
| STATE-18 | 2026-11-30 | measured | The free heap level drifts from one launch to the next |
| STATE-17 | 2026-11-30 | measured | Bench instrumentation added after run 180616 |
| STATE-16 | 2026-11-30 | corrective | It is the heap state that decides, not the in-wave pin |
| STATE-15 | 2026-11-30 | measured | The exploit degrades its own state |
| STATE-14 | 2026-11-30 | obsolete | (merged) History: the out-of-wave pin |
| STATE-13 | 2026-11-30 | refuted | The degraded state does not read in `pre-release` |
| STATE-12 | 2026-11-30 | measured | State is a budget: a bench consumes it, a hard reboot returns it |
| STATE-11 | 2026-11-30 | measured | Direct mode is a measurement tool, not a shorter path |
| STATE-10 | 2026-11-30 | measured | State instrumentation: seven lines, zero extra IPC |
| STATE-09 | 2026-11-30 | measured | The state threshold is bounded at 0xe0000 |
| STATE-08 | 2026-11-30 | measured | Two freezes out of eleven direct launches, all in a wave |
| STATE-07 | 2026-11-30 | measured | Phase markers name the block |
| STATE-06 | 2026-11-30 | measured | A freeze also costs the next launch's attempt |
| STATE-05 | 2026-11-30 | measured | Low floor in production: PID 1 on first try, perfect copy plan |
| STATE-04 | 2026-11-30 | measured | Two freezes out of two land at warm-up wave 2 |
| STATE-03 | 2026-11-30 | measured | Low floor fails in some states, and the readback guard did its job |
| STATE-02 | 2026-11-30 | measured | Rising floor: the cheap arm suffices in the happy case |
| STATE-01 | ? | derived | Low floor without guard is not a safety gain |

---
## AutoSaveFrequency 0 disables autosave: the key is in UserOptions.txt, not AppOptions.txt (2026-12-09)

`STATE-39` · 2026-12-09 · read

The defaults file reread on the console (`scratchpad/recovered/UserOptions.txt`) contains, in
`[Gameplay]`, `AutoSaveFrequency 2` and `AutoSaveKeepCount 3`. The autosave scheduler at `0x20d300`
calls getter `0x1b0c38` (global `0x5e1ff44`, loaded from `AutoSaveFrequency` at `0x1ac958`),
and **returns without autosave if the value is `< 1`**; otherwise it computes `turn % frequency`
(`sdiv`/`msub`) and calls autosave path `0x21fea0` when the remainder is zero. So
`AutoSaveFrequency 0` is the true switch, and it is in `UserOptions.txt`, not in
`AppOptions.txt`.

- **`AutoSaveKeepCount` is another lever**: global `0x5e1ff40`, loaded at `0x1ac944`; it is read
  by save tree creation/query at `0x22002c` (inside `0x21fd0c`) and by the options UI. It
  sets the number of retained autosaves, not creation. Leaving it at 3 with `AutoSaveFrequency 0`
  is enough to stop new autosaves; old ones remain.
- **The LDN install patch**: `SFX_USER_OPTIONS_PATCHES` writes `AutoSaveFrequency 0` into
  `UserOptions.txt` with the same mechanism as logs (in-place patch, preserved length,
  `WriteOption::Flush`, then `Commit`). The next boot creates no more autosaves; the installer logs
  `Autosave disabled (1 option)`.
- **Consequence**: autosave is a turn-transition writer, not a menu/boot writer.
  It should therefore not be the direct cause of arrival lottery, but it removes a writer from
  save data and reduces save-list noise if a game is running. The main menu's autosave query
  (`main-menu.js:712`) will still see existing autosaves; to make them disappear,
  they must be deleted or `AutoSaveKeepCount 0` set (untested risk, not done by the installer).
- **Test**: after the next boot, play a few turns and verify that no new
  `AutoSave` file appears in `save:/saves/Single/`; the install log must say
  `Autosave disabled (1 option)`.
- **Persistence caveat**: the patch writes `UserOptions.txt` from the current session. If the game
  rewrites this file on close or when the operator changes an option, it can restore the
  in-memory value (2) and cancel the patch. Do not touch options before the reboot, and verify
  `AutoSaveFrequency 0` in the file after the next boot. The cinematics AppOptions patch
  has the same contract; it is reputed to survive the reboot.

---
## UI/Modding logs are active by default and target save data (or cache): the 8 MiB dirty budget can be shared with logs (2026-12-09)

`STATE-38` · 2026-12-09 · read

The defaults file reread on the console (`scratchpad/recovered/AppOptions.txt`, read-only dump of
`save:/saves/`) enables log writing: `UILogLevel 1` (minimal), `EnableModdingLogging 1`,
`EnableMultiOutput 1` (one file per category), `LogSeverity 1` (Debug). `EnableLogCollection 0`
cuts **only** attachment of logs to crash reports: it is not the logger switch.
`GameCoreMasterLogging 0` cuts the GameCore categories, but UI and Modding are separate.

- **The binary has a log namespace**: `log:/saves/`, `log:/Logs`, `save:/logs/`, and names
  per category (`GameCore.log`, `CoherentCommands.log`, `Engine.log`, `Modding.log`,
  `Localization.log`, `GameEffects.log`, `ReflectionArchive.log`, `GameCoreSerialization.log`).
  `EXP_SetLogRoot` (`0x7bf720`) and `EXP_GetLogPath` (`0x7bf8b0`) build the path from a
  root set at runtime; `Unable to create log file in supposedly writable folder!`
  (`0x3f6a22e`) is the engine error when that folder is not writable.
- **The only active sink is the file**: `EnableConsoleOutput 0`, `EnableRemoteOutput 0`,
  `EnableSingleOutput 0`, `EnableMultiOutput 1`. No stdout, no remote, no single
  `output.txt`: one file per category.
- **FS consequence**: it is a **file** writer of the menu regime, not an IVFC actor (ALLOC-46).
  Logs add handles (cl3/4/20) and dirty data on the same save mount as the payload's 7 MiB
  write; the 8 MiB dirty budget can be shared. The empty freeze bench does not see it
  because the UI is idle: the logger writes on event (screen transition, card creation,
  query result), not on a timer.
- **Clean A/B test**: read `save:/logs` and `save:/saves` read-only, measure `.log` sizes,
  then cut `UILogLevel`, `EnableModdingLogging`, and `EnableMultiOutput` in
  `AppOptions.txt` and compare dirty state / FS activity. If the dirty budget frees up, logs
  are a real consumer of the cap. The CivSwitchLDN install patch already does this:
  `sfx_applyAppOptionsPatches` writes `ShowIntroSequences 0`, `UILogLevel 0`, `EnableModdingLogging 0`,
  `EnableMultiOutput 0`, `EnableSingleOutput 0`, `EnableConsoleOutput 0`, `EnableRemoteOutput 0`,
  `LogSeverity 5`, and `GameCoreMasterLogging 0` into `AppOptions.txt`, and `AutoSaveFrequency 0` into
  `UserOptions.txt` (STATE-39), before the reboot; the next boot is therefore the A/B arm.

Caveat: the exact physical root (`save:/logs/`, `save:/saves/`, or `cache:/cache/`), the size,
flush rate, and handle lifetime are not measured; `Switch_Logging` (`0x3eccef8`) could
be a platform switch that overrides the config, its default is unknown. The recovered file may
have been modified by the operator, but its values match the defaults template.

---
## Victim fill is a measured budget consumer: ~30 lights, now financed by 324 (2026-12-10)

`STATE-37` · 2026-12-10 · measured

First run of the loop probe (`examples/probe-loop.mjs`, `logs/20261209-073922-127Z.log`): the
whole chain ran end to end, the failure is clean, no freeze, cleanup recovered (drift
-0xbe50).

- **The path**: settle at the trough (entry 0x3a15c0), entry drain front at 121 lights on the
  first try (shallow boot, rule 1 was not exercised), mix crossed at 64 coarse + 8
  fine ≈ 73 (the bottom of the historical band 44-75, rule 2 neither), 6r back=0x209c0, then
  the `6v` fill ate 28 lights all `cached` without a single front and stopped at the
  floor (free 0x7e440, floor 0x7e000), at 0x440, one light above.
- **The fill's need** ≈ 30 lights: the rest of the boundary slab (~6 chunks) plus ~22
  late returns during the hunt, the game's catch-up after the coarse burst and/or our
  own transients from the 73 opens falling back. The exact provenance remains open; the
  following runs will measure it (it is the same question as the recorded prediction of rule 1).
- **The budget was the culprit, not the geometry**: with 292 tail pages, the fill
  had only 28.2 lights above its floor; the front was probably 0-5 lights
  beyond. `GROOM_TAIL_PAGES` goes from 292 to 324 (+32 pages ≈ +18 lights for the fill, the hold
  opens ~23 fewer lights). Good news for geometry: no front in the fill
  means no fresh slab was carved: the released run stayed raw, the P+0x1000 zone
  intact for the front.
- **The fill floor arithmetic is verified exact**: the worst case (a front whose
  open passes the check at the exact edge of the floor) lands at (0x7e000 + 0x1c48) - 0x5860 -
  0x1c60 = 0x78788, anchor included, above the wave gate, with only 0x788 of slack:
  an inventory bottom exactly at the edge is a logged skip, not a freeze.

Consequence for the next agent: the loop's budget regime has one more consumer than the
mix alone; any tail adjustment must finance mix AND fill (~budget of 45 lights with 324).
The two retry rules remain unexercised; a deep boot or a mix floor-stop is needed to read their
distributions.

---
## The crossing follows a measured law (inventory < budget); the retained path is the rolling-phase acquisition loop (2026-12-09)

`STATE-36` · 2026-12-09 · measured + direction: the retained path ("rolling-phase acquisition loop") was never implemented (see [`../archives/ACQUISITION-LOOP-PLAN.md`](../archives/ACQUISITION-LOOP-PLAN.md)); replaced by the burst ladder (PLACE-45/46)

Sixteen runs of the night reconcile through a single law: **the mix crosses if and only if
its inventory is smaller than its budget**. The four historical crossings read
44-75 under budgets of ~87-99; all failures of the night read inventory above
budget (83-160, floor-stopped at the wave floor).

- **The dominant term is ours**: the attribution probe (`logs/20261208-211902-151Z.log`)
  measured >=130 chunks of inventory from the exit of the hole/3b region, cap-blind, larger
  than any budget ever given (<=107). The game contributes to the margin: a few tens of
  chunks of backflow in an unfrozen hunt (104-160 versus 83-117 frozen), plus boot
  depth (25-376). The pre-3b bisector remains to be run, with the operator's caveat: it can
  converge on a real culprit for this boot but not for all; a boot-dependent truth, not a law.
- **The retained direction**: the rolling-phase acquisition loop, the frame of
  Solanum's `rejectAllocatorInterference` without its fixed values; no heap value,
  only the verification of our own costs (0x1C60 per light, already in place).
  Retry rules decided with the operator:
  - no front at entry drain (floor-cap, deep boot) -> **retry anyway**
    (operator decision, against the agent's initial opinion): release the drain lights
    then return to drain, each attempt logging its depth. Recorded prediction to falsify:
    the agent expects to reread ~the same depth (fixed point 376, measured three
    times on warm boots, suggests our own chunks recycle); if game variance moves
    the reading, the loop will say so and that is data that reasoning does not replace;

  - no front at mix (floor-stop) -> **retry with variation only**: release between
    attempts keeps an unaligned tail (the phase roll, slab granularity), and the live game
    brings the second source of drift; an identical retry re-eats the same chunks
    and fails in the same place (measured: 83/91/99 reproducible to the light);
  - each attempt logs its readings: the loop is also an instrument, the number of
    rolls per success becomes a margin measurement, boot by boot.
- **Open questions for the implementation**: the aim's tolerance to a victim shifted by
  the phase roll (the roll must probably be at span granularity, not chunk granularity; that is
  exactly the role of Solanum's 4+35 / 3+5 profiles); the K attempt budget; the
  size of the unaligned tail. See [`ACQUISITION-LOOP-PLAN.md`](../archives/ACQUISITION-LOOP-PLAN.md).

## Idle on the HOME menu counts in the trough: entry 25 on a fast send after a long pause outside the game (2026-12-09)

`STATE-35` · 2026-12-09 · measured

The attribution run (`logs/20261208-211422-372Z.log`) was sent quickly into Civ7 but
the operator had, without meaning to, spent "quite some time" on the console's HOME menu
before launching the game. The entry drain crossed at **25 lights**, the trough
depth (19-34), the band of boots that cross, with no wait in the Civ7 menu.

- **Plausible mechanism**: `fsp-srv` is a console-level service; the HOME menu lives
  on it too, and its idle settles the same shared arena as waiting in Civ7. The game
  then inherits an already settled basin and its aftermath lands lean.
- **Protocol consequence**: the trough wait can be **passive and outside the game**; stay
  on HOME, then boot Civ7 and send immediately. The constraint "wait in the menu"
  was too strong.
- **Caveat measured in the same run**: boot depth and mix inventory are decoupled.
  On this boot at 25, the before-mix probe ate 83 lights down to the floor without a front
  (inventory >= budget). The 3b fill dominates what the boot brings; the free trough
  therefore does not fix crossing, it only makes the right boot painless.

## Thread freeze is coded in the payload: wrappers scanned, plan tested, thaw on all paths (2026-12-13)

`STATE-41` · 2026-12-13 · measured (`logs/20261213-112733-593Z.log`, session `freeze2`) · first published under ID STATE-35 by collision, renumbered to STATE-41 on 2026-12-14 without touching STATE-35 of 2026-12-09

The freeze existed only in a disposable probe (`examples/probe-freeze-idle.mjs`, now
gone), while its measurements remain valid: `STATE-34` (flat window, 19 identical samples
over 10 s), `1x_unblock` refractory at `0xfa01`, and the case of the deadly freeze placed during a
storm. It is now in the chain, behind `FREEZE_GAME_THREADS`.

What was added:

- **Two missing svc wrappers**, `svcGetThreadId` (0x25) and `svcSetThreadActivity` (0x32),
  with no hardcoded offset. The scan looks for the pair `svc #imm ; ret` (`0xD40004A1`, `0xD4000641`) in
  a window of ±0x400 around `SVC_GetThreadPriority`, as `findSvcSetCoreMask` already does
  for `svc #0x0F`.
- **A shared walk**: `walkGameThreads()` replaces the `borrowThreadScheduling` loop, which
  keeps its contract and result. A single 0x20-byte buffer serves both reads per
  thread, instead of two `allocPage` per node.
- **`planThreadFreeze(threads, selfTid)`**, separated from svc calls to be testable without a console
  (`tools/test-thread-freeze.mjs`: the calling thread is excluded, a missing id excludes nobody,
  an empty list does not throw, a bad encoding is caught).
- **`freezeGameThreads()` / `resumeGameThreads()`**: `svcGetThreadId(0xFFFF8000)` gives the caller's
  tid, each thread in the list is identified then paused; refusals are reported
  with their code instead of being fatal. Thaw sets `Runnable` and is not replayable when empty.
- **Wiring**: two positions, chosen by `FREEZE_AT`. `"start"` freezes before any grooming, so
  pin, candidate, waves, discovery, and promotion see a single frozen heap; it is the
  only position that protects the **pin placement**, on which everything else rests, and it
  avoids changing state mid-chain. `"alias-entry"` freezes after reading entry
  counters and just before copy waves: shorter window, pin delivered to the game, but
  pre-pin reads keep game catch-up out of the picture. Thaw lands after promotion
  (`FREEZE_THAW_AFTER = "promotion"`), or as soon as waves return with `"copy"`. The `finally` of
  `runTrackedAttempt` also thaws, in case the chain exits early.

### Measured the same day (`logs/20261213-112733-593Z.log`, session `freeze2`)

```text
FREEZE: 14 of 16 game threads paused, 1 refused (1 busy: the caller and the refractory worker) · thaw after promotion.
FREEZE refusals: handle=0x2a81b6/prio=59/rc=0xfa01
THAW: 14 of 14 game threads resumed after attempt cleanup.
WAVE STATE: step=1/7 wave=1 gate=accepted pre=0x4630 ... trigger=0x2eec02 dose=4/4(8ch)
```

- **`svcGetThreadId` does not exist on this build**: the `svc #imm ; ret` scan finds it for
  `svcSetThreadActivity` (0x32) but not for 0x25, and the first version therefore skipped the freeze in
  silence (`FREEZE: skipped (svc-get-thread-id-unavailable)`, `freeze1`). The design no longer reads it
  at all: the kernel refuses the caller (`ResultBusy`), which is enough, and the freeze lands on
  **14 threads paused out of 16 nodes**, 1 refused.
- **The refused one is exactly the December one**: `handle=0x2a81b6 · prio=59 · rc=0xfa01`, the same
  handle and the same priority as `STATE-34`. The calling thread does not appear in the
  nn::os list (16 nodes, 15 valid handles, 14 paused + 1 busy), so the busy one is indeed the
  refractory worker.
- **The freeze does not disturb the waves, to the digit**: `pre=0x4630`, `pre=0x46a0`,
  `dose=4/4(8ch)`, `trigger=0x2eec02`, `gate=accepted`, the same signature as open-air runs, and 7
  complete steps per attempt. Cost: 2 to 4 s per attempt, thawed 14/14 each time.
- **Still to measure on console, in this order:**

1. whether both scans do find the wrappers on this build (otherwise the log says
   `FREEZE: skipped (svc-...-unavailable)`);
2. how many threads are paused and how many refuse (`FREEZE: n of m paused`);
3. whether a frozen run on a fresh heap produces a hit at the first rung, and whether thaw properly returns
   control to the game;
4. the `STATE-33` risk: a freeze placed on a still agitated heap freezes the console. Test it only
   on a fresh boot and without drain;
5. **the risk specific to `"start"`**: if the loader threads are nn::os threads of the game, they
   are paused from the first line and the log stream stops; the payload would continue without
   an observer. That is what the list of paused threads in the log lets us decide.

---
## The frozen window is flat and the refractory thread is inert; attributing the ~73 chunks to 6r is refuted (2026-12-09)

`STATE-34` · 2026-12-09 · corrected

`examples/probe-freeze-idle.mjs`, first run (`logs/20261208-200310-298Z.log`): freezing 14
threads, no pipeline, one `cmd 1009` every 500 ms for 10 s.

- **The curve**: baseline 0x393120, first sample +0x64c0 (the boot's in-flight tail,
  applied by the samples themselves, ALLOC-14), then **0x3A15C0 exactly during the 19
  remaining samples**. The full canonical value, pinned: no external source releases while
  the game sleeps.
- **The refractory thread identified and acquitted**: `pause-fail: handle=0x2a81b6 stage=pause
  rc=0xfa01 prio=59 core=5`, a very low priority background worker whose kernel state refuses
  `SetThreadActivity`. It lived throughout the flat window: it is not a backflow source.
- ~~**The arithmetic of 73 closes on ourselves**~~ **Refuted in the night of 2026-12-09**:
  the reorder `mix → crossing → 6r → victim` was coded and measured, and the mix's need
  did not move: 104+ on boot 21:11 with the original order (entry 188),
  105+ on 21:26 with the new order (entry 99), `logs/20261208-201113-764Z.log` versus
  `logs/20261208-202615-688Z.log`. The position of 6r is therefore not the dominant term. The
  mix's need remains 44-117, noise ≈ ±50, with no identified correlation to entry,
  wait, or 6r. The original order is restored. The measured facts above (flat window,
  inert thread) remain valid; it is the attribution that falls.
- **Follow-ups**: the oracle instrumentation (the 16 `cmd 1009` counters logged on arrival
  and after settle) accumulates a vector per boot to search for the predictor of need;
  that is the retained path, not a new attribution guess.

---
## A cold freeze crosses the whole chain, but the arena still fills: ~73 chunks during the frozen pipeline (2026-12-09)

`STATE-33` · 2026-12-09 · measured

Two freeze runs, two opposite lessons on the same mechanism.

- **`logs/20261208-191055-302Z.log` (freeze after storm): deadly freeze.** The boot was deep
  (entry 371), drain left free=0x106c00, and the `await` of step `0b drain` returned the
  thread to the game for 6.5 s of starved catch-up. The freeze caught the game in the middle of an
  allocation storm; sweep attempt 1 never returned, nobody resumed, console frozen.
  The likely mechanism: an IPC send without timeout whose server path waits on a lock held
  by a frozen thread in a critical section.
- **`logs/20261208-191508-774Z.log` (cold freeze): the whole chain survives.** The freeze took only
  0.8 s after drain, calm game: the 7 sweep attempts (~35 ms each), the shot
  (`reply=0x2eec02`), `resume: failures=0`, cleanup recovered, `Executed successfully`.
  `churn=0x0` in the wave window. The freeze is viable; it is the *moment* of the freeze that kills.
- **Backflow is not only the frozen threads**: the mix still crossed 73 chunks
  during ~6 s of frozen pipeline. Three suspects remain open: the single thread that refuses pause
  (`failures=1` on every freeze run, identity not logged), our own closes (exchange 1b,
  recycles), or internal FS server activity (never frozen). The discriminator: freeze,
  do nothing, sample empty.

Consequence for the next agent: the freeze requires (1) a calm entry point (no starved yield
before the pause: step `0b drain` must go fire-and-forget), (2) details of pause failures
(handle, step, rc) to identify the recurring thread, and (3) the empty probe for the origin
of frozen backflow.

---

## The smoking menu empties the arena: idle time gives the lowest fronts, activity digs it (2026-12-09)

`STATE-32` · 2026-12-09 · measured

Deliberate operator test: let the game wait **at the menu** before sending the payload.

- **Entry front at the 34th light** (`logs/20261208-191508-774Z.log`), versus 71/189/293/371 on
  boots sent shortly after reboot. The evening runs with long preparation gaps had
  already shown this without us knowing how to attribute it: 27 (`184637`) and 37 (`190409`) while the console
  had been waiting at the menu for long minutes.
- **ALLOC-29's model inverts in its causal reading**: it is not time that digs, it is
  activity. The boot aftermath releases its objects over minutes and the arena empties
  on its own; what fills it are the game's actions (loads, transitions, and at the
  extreme persist save-load, 371/372+). ALLOC-29's "late" boot (453) differs from its "early"
  boot (125) by something other than the clock: to reexamine with this grid.
- **Protocol consequence**: reboot, wait for the menu, wait a bit more, send. The entry
  drain becomes almost free and the mix budget gains what the hold does not have to pay.

---

## Two drains, the same inventory: entry consumes 71/189/293, the mix finds 75/83/87 eight seconds later (2026-12-09)

`STATE-31` · 2026-12-09 · measured

The restored geometry (entry drain restored, commit d0a9d91) measures game backflow twice
on the same boot: the entry drain empties the arena, the late mix finds it again.

- **Boot 19:20** (`20261208-182028-148Z.log`): entry crosses at the 71st light, the late mix
  crosses at the 75th and the victim opens, the wave leaves, the full chain holds when backflow
  does not win. The only run in the corpus where both drains crossed.
- **Boot 19:23** (`20261208-182323-448Z.log`): entry 189, mix 83 without crossing.
- **Boot 19:26** (`20261208-182608-059Z.log`): entry 293, mix 87 without crossing.
- **Persist boot 19:14** (`20261208-181343-709Z-persist.log`): entry runs 372 lights without
  crossing. Persist save-load builds an arena deeper than the entry drain budget: bench the
  solver depth across persist is targeting a state the mix will never catch up to.
- **The arithmetic closes**: the gap between the two drains (75 to 87 chunks in ~8-9 s)
  reproduces the ~10 chunks/s backflow of `STATE-30` on the restored geometry. The mix boundary
  is predicted: entry drain + backflow × pipeline seconds.

Consequence: freezing backflow between the two drains (pause E3, llm/GROOMING-RACE-RESEARCH.md
§6) or shortening the pipeline turns the boundary measured at entry into the exact mix
boundary. Predictor c7 (0x7 then 0x9 on these boots) did not follow the depth this time:
cite it only with its runs, not as an established oracle.

---

## The game backflow re-releases ~10 class 51 chunks per second during the pipeline: the entry boundary is stale at the mix (2026-12-09)

`STATE-30` · 2026-12-09 · measured

`logs/20261208-154315-529Z.log`: the entry drain crosses the class 51 arena boundary at the
23rd light (16:43:16.568, T+0.33 s; the shallowest crossing ever measured on this project,
see `ALLOC-29` for the boot distribution). At the late mix, T+7.4 s, the mix opens 81 lights
without crossing and stops at the floor: the boundary has moved past (the code comment says
"past a hundred"). On this boot, >=56 class 51 chunks were re-released by the game in ~7 s,
about ~8-10 per second, while hold and construction ran.

- **This fact adds to `ALLOC-29`**: starting depth depends on launch regime
  (125 on early boot, 453 after five minutes of menu); backflow during the run then makes
  any entry measurement stale by the time of the mix. Both add up: entry boundary + ~10 × pipeline
  seconds.
- **Consequence**: the mix hunts a moving target. Three measurable responses: consume
  backflow as it happens (a vacuum on a native worker), stop it (pause the game's nn::os
  threads, the FS service is another process), or start so early that the pipeline wins the race.
  Any gate calibrated on a boundary measured at entry is wrong by construction.

---
## Relay and persist are acquitted: the variable is FS history

`STATE-29` · 2026-12-04 · measured

Same image, relay active: 9/10 after hard reboot (`logs/relay-persisted-hard-reboot-success`), versus 1/10 on a
session that had already carried benches 17:06 and 17:08 (`logs/relay-persisted-reboot-fail`), with
`counter5=0x3a8470` from attempt 1, a value carried by the whole previous bench. Test console reference band:
`state` 0x60000-0x70000, `pin` 0x48000-0x5c000, 80-90%.

The miss is a ratchet: the miss path reads more (36 IPC versus 25) and grows the pool on each failed attempt
(0x60000 → 0xac000 → 0xb4000). A boot that misses its first attempts sinks deeper.
"STATE IS SAFE TO RESTART" is a cleanup-safety message, not a geometry message.

Two families of user failure read on `counter[0]` from the first baseline line: `0x15ec000`
(four user failure logs, 0/12 at all state levels, gates crossed, empty miss)
versus `0x16ec000` (all successful logs, constant over 756 baselines). Hypothesis: a different build whose
geometry is not targeted by the calibrated constants; no reboot will save it.

## Two boots at state=0x4000, opposite verdicts

`STATE-28` · 2026-12-04 · measured

Two consecutive boots after wall power plug-in start at `state=0x4000` with a candidate carve `-4p`, never seen
before (0x14000-0x24000 and `-24p`), unchanged calibration. The first misses its zero-charge witness, the second aliases
(`logs/20261204-155049-023Z.log` then `155522-063Z`).

- **The void miss without drains exists**: the 16:50 boot misses its witness with exactly the arm signature (total
  miss, canary intact, slots 9/9, no abort). A consumed free-list is enough, so "0 charge = aliased" is
  conditional and a missed witness invalidates the boot.
- **`state` does not predict the verdict**: same state, same carve, opposite verdicts. The visible difference is in the
  `pre=` of the copy waves (`0x700` versus `0x690`), hence inside the free-list at copy time. Never
  judge a boot on its baseline line alone.
- **The power A/B remains open**: unplug before hard reboot, not during boot, then read the baseline, then
  the reverse. One variable, two boots.

## Sleep does not break the alias; 13 reads kill the copy window

`STATE-27` · 2026-12-04 · measured

Sleep boot (`logs/20261204-120101-125Z.log`): the witness attractor settles at 14-15 blocks and aliases 3/4, the only miss
being cold attempt 1. A pool of 37-43 blocks therefore does not prevent the alias.

The arm conditioned by 13 reads died 4/4, without readback: margins -1230 to -2232 µs (the overlap is
inverted, W1 finishes before W11 starts), trigger `0x2eea02` on all 20 waves, 0/7 steps. Witnesses of the same
attempts show +934 to +1668 µs and `0x2eec02`: the ~3 ms swing is deterministic.

The low level is innocent, it is the reads: transient run N=1 (`20261202-111825-187Z.log`) aliased 6/6 at
before-alias 0x0-0x8000 **without** a read, this bench fails 0/4 at the same levels **with** 13 reads. The lever
"condition down" is closed at both ends: a small dose does not reach the target, a dose >= 13 kills the window.

Consumption follows a cold/stable regime: 28-29 blocks on the cold attempt, 22-23 afterward, on three boots.
Stable landing equals `start − 23` from 30 starting blocks. Sleep overdoses by ~6 blocks relative to user state;
to reproduce it, probe `c3 ∈ [0x8c000, 0x98000]` before launching.

## The dead band is innocent

`STATE-26` · 2026-12-04 · measured

Matched bench on a boot poisoned at 6 blocks (`logs/20261204-122356-803Z.log`): before-alias `0x18000` on
attempt 1, `0x14000` on attempt 7, `aliased` everywhere, cold attempt included, margins +1072 to +1186 µs. The
`0x10000-0x28000` band of the corpus (0/12 on three boots) is therefore **not causal**, it is a boot-state confound.

Conditioning is dead at dose 4 too: `PRE-PIN CACHE: 4 blocks held`, 0/4, same rejections `margin>=300,no-abort`,
margins -1414 to -2168 µs. The death threshold is <= 4 reads in the prelude, and the lever is useless
anyway.

Landing arithmetic is validated to the block: the probe predicted 6 cold blocks and 6 stable from 34, the
bench measured 6, 6, 6, 5. Model confirmed: cold = `start − 28`, stable = `start − 23`, settle `− 5`. The step-by-step
poisoner works, the pool grows to the exact demand.

What still distinguishes failing user boots: they consume the same, land the same, and miss
anyway. The missing ingredient is invisible from the payload. Consequence for delivery: a diagnostic
indexed on the band would be wrong, prevention remains airplane mode.

## c5 separates failing user boots from their own successes

`STATE-25` · 2026-12-04 · measured

A second matched run on the same boot brings readbacks back to 6/8 `aliased` (75%), the baseline rate and not the 0/12
of user boots: the dead band is innocent, twice.

User failures live lower in free heap than their own successes: 0/3 at `c5=0x3691e0`
(first failure log), 0/3 at `0x37ab90` (second failure log), versus **8/9 at `0x381bb0`** for the success
family of the same console, about ~28 KiB held more in the failing state.

Absolute `c5` is not comparable between consoles (the dev console lives at 0x397a40-0x3a4c50) and can miss high
(`20261202-142345`, 0/10 at `c5=0x39dda0`). It is not a law, it is the best discriminator found for
user boots. The direction remains unknown: airplane mode frees heap and makes the alias succeed, so low `c5`
may be a symptom of network state.

Rules: read `c5` before `c3` in any user log, and ask any failing user for `examples/heap-sampler.mjs` (60 s, read-only).

## User misses are clean; holding our objects produces the collision

`STATE-24` · 2026-12-04 · measured · merged STATE-22

Sustained fresh-carve bench (`logs/20261204-125440-848Z.log`): witness `aliased`, then 5/5 arms with 7 storages held return
`alias=original · miss=total`, canary FLIPPED (`0/7` → `7/8`, `6/7`, `7/7`), and `readfail=6-7`. Failing user
boots show the same `miss=total` with canary INTACT and `readfail=0`: their write touches no holdable
object.

Open-by-open measurement: each held storage costs exactly `c5=-0x1b30`, constant over 36 opens, so seven holdings
are worth `-0xC090` (~49 KiB) versus `-0x7020` (~28 KiB) of user deficit. **Our arms exceeded their dose**, and
the verdict remains the collision: the discriminator is the nature of the objects, not the quantity. Their ~30-48 KiB
are objects invisible to `fsp-srv`, not IContentStorage.

Cap discovered: the 9th `OpenContentStorage` of a session fails with `cmif 0x328e02`. A session does not hold more than
~8 concurrent storages, pin, canary, and baselines included. Exhausting free-list 0x600 with a single session is
unreachable, and useless anyway since the collision is already there at 7.

## Closure of the user boots file

`STATE-23` · 2026-12-04 · unqualified

Config reverted to inert production: `BENCH_STOP_AFTER="off"`, empty schedules, `DRAIN_MODE="off"`,
`READBACK_FAILURE_ABORT_ATTEMPTS=3`, `RUN_INTENT=""`. The `held` drain mode remains in the code as a documented
instrument (`src/core/config.mjs`, `src/core/steps/drain.mjs`): it is the only reproducible "held objects" lever, and
its result is recorded in STATE-24.

The README carries honest network prevention: airplane mode verified, 90DNS insufficient (conntest answers through it).
User failure is diagnosable (`c5` + heap-sampler) but not reproducible from the payload, and the constructive path
remains carve-and-place.

## (merged) Our arms held more c5 heap than failing users

`STATE-22` · 2026-12-04 · measured · merged into STATE-24

Open-by-open measurement of run 125440: `c5=-0x1b30` per held storage, constant over 36 opens, so seven holdings are worth
`-0xC090` versus `-0x7020` of user deficit. Our arms exceeded their dose, and the conclusion is in STATE-24:
the discriminator is the nature of the objects, not the quantity.

## A death during a wave forces hard reboot on relaunch

`STATE-21` · 2026-12-02 · measured

Run 09:35 (`logs/20261202-083538-457Z.log`) stops abruptly during the first warm-up wave, with no verdict and no
cleanup. Relaunch at 09:39 (`logs/20261202-083908-463Z.log`) then refuses the temporary save
(`scratch-path-must-be-absent`, `result=0x00000000`) and returns `STATE IS UNKNOWN - hard reboot now`.

A crash without cleanup leaves the working path in place, and the absence guard turns that residue into a mandatory hard
reboot. After a death during a run, relaunching the game is not enough.

## The cost of a failure is not bounded by the sweep

`STATE-20` · 2026-12-02 · measured

`BENCH_STOP_AFTER = "off"` implies `benchMode = false`, so `attemptLimit = BASE_ATTEMPTS = 10`: sweep taps cap nothing,
they raise the limit. Theoretical worst case 810 direct waves and 830 canary waves, but observed behavior diverges: the
canary stops at the first attempt reporting `heapPressureExhausted` (~100 waves), direct had no guard (62 waves for a
3-attempt bench).

`COPY_PRESSURE_ABORT_WAVES = 12` was added then removed the same day: `pressureMisses` is capped at the per-step copy budget
(four today) and the branch incrementing it is unreachable with equal floors, since `window` already checks `pre-release`
at the same floor. The constant, counter, and `heap-pressure-exhausted` stop were removed: readback is the only judge,
and a dead state now costs the full attempt budget.

## The churn floor is not causal

`STATE-19` · 2026-12-02 · refuted

A/B on four attempts (`logs/20261130-202916-922Z.log`, three ran): the low arm accepts its seven steps
with churn `0x690`, **zero fresh pages**, and the alias is verified anyway. Cost 15 waves per attempt
versus 23 and 27 in the high arm.

Three consequences, two of them retractions:

- churn during the window is not a landing condition;
- "a fresh page is needed" was the definition of the gate, not a measurement, and it is refuted;
- the `pre-release` gate inherited from the reference rejects working waves and cost 5 to 12 waves.

Honest caveats: one low sample versus two high, and the low arm runs after cleanup of
attempt 1; the third sample is high and costs 12 waves, so the effect is not explained by cleanup.
Protocol: with one candidate and three taps, the sweep exhausts after three attempts.

Edge consequence: `PRE_RELEASE_ABORT_WAVES` and `COPY_PRESSURE_ABORT_WAVES` both counted `pre-release`
rejections. With a low floor they can no longer fire, so readback becomes the only judge.

## The free heap level drifts from one launch to the next

`STATE-18` · 2026-11-30 · measured

`counter5` at attempt start: `0x3a15c0` on runs 16:04, 16:19, and 16:22, then `0x3a8470` on 16:30, that is `0x6EB0`
(28336 bytes) more. The local delta does not move (`-0x5190` direct, `-0x6CC0` canary): relative geometry is
stable, the absolute level depends on the game's state after relaunch.

A hardcoded offset value does not protect against this shift. The canary path absorbs it because its campaign shapes
the heap on each attempt.

## Bench instrumentation added after run 180616

`STATE-17` · 2026-11-30 · measured

Four instruments, to stop guessing:

1. **Rejections per copy step**: `· rejected=2: margin=1, pin-1st=1`. The plan loses about half its waves
   (43 for 21 steps on 180616) and the cause was invisible.
2. **`DIRECT_WARMUP_SCHEDULE`** instead of a number: `counter3` drifts between launches and stabilizes within a launch,
   so varying warm-up across the three taps of a run compares equal states. `[6, 0, 0]` answers "what minimum" and
   "must it be redone on each attempt".
3. **`DIRECT_PIN_IN_WAVE = false`**: pin is opened sequentially, its only role being a 6960-byte allocation;
   the race only brought the `pin-*` gates and two to four waves.
4. **`ALIAS_OFFSET_BUCKETS`**: shifts the target by one bucket of `0x28000`, documented by
   `RESIDUAL-OFFSETS-REPORT.md`. If the marker holds one bucket farther, the offset becomes calculable.

To read on the next run: `warmup=`, `cost=`, `rejected=`.

## It is the heap state that decides, not the in-wave pin

`STATE-16` · 2026-11-30 · corrective · merged STATE-14

| run | counter3 | pin | warm-up | alias |
|---|---|---|---|---|
| 180616 | 0x94000 → 0x8c000 | in wave | 6 | 3/3 |
| 182647 | 0xb8000 | sequential | 6, 0, 0 | 0/3 |
| 183337 | 0xb8000 | in wave | 6, 0, 0 | 0/3 |

Run `183337` uses the exact config of the 3/3 run and fails 0/3 on the same `counter3` as `182647`, which had sequential
pin: the two runs do not differ in what matters. Rule removed: "pin must be in the wave" compared two runs separated by a
state change. What is measured: `0x94000`/`0x8c000` works, `0xb8000` does not.

## The exploit degrades its own state

`STATE-15` · 2026-11-30 · measured

Between the successful run at 19:06 and the first failure at 19:26, `counter3` goes from `0x8c000` to `0xb8000`, and it is the
successful run itself that moves it: three aliases installed then removed, 69 waves, three 7 MiB commits. Since then
nothing aliases, including after relaunching the game (`182647` and `183337` are seven minutes apart at the same `counter3`).

`fsp-srv` survives relaunch; only a hard reboot resets it. Secondary signal of the same run: pin
qualification asked for 2, 3, then **5** waves in a single launch, the maximum allowed. Difficulty grows with
accumulated attempts.

## (merged) History: the out-of-wave pin

`STATE-14` · 2026-11-30 · obsolete · merged into STATE-16

Kept for the record: `DIRECT_PIN_IN_WAVE = false` gave 0/3 on `logs/20261130-182647-205Z.log`, versus 3/3
twenty minutes earlier with in-wave pin, for the same cost. The rule drawn then ("the pin race bought the placement")
compared two different heap states and is removed; see STATE-16.

## The degraded state does not read in `pre-release`

`STATE-13` · 2026-11-30 · refuted

The check that produced this title is real: at `counter3=0xb8000`, the canary path, reliable at 4/4, gives **0 flips out of
22 positive waves** (`logs/20261130-183632-995Z.log`), and the four attempts report the same cause,
`pre-release cache hold was ~7872B below the 0x2600-byte minimum`.

The interpretation is refuted: `counter5` is free space and `preReleaseUsed` measures churn in the window, not
group release (ALIAS-26), and a floor at `0x600` accepts these waves (ALIAS-30). What remains true, and enough to condemn the
state: 22 positive waves × 7 MiB written and committed in an already dead state, exposure for nothing, and a canary at 0% that recovers only by hard reboot or a new save (62.6 MiB free versus 46.6).

## State is a budget: a bench consumes it, a hard reboot returns it

`STATE-12` · 2026-11-30 · measured

Same console, ten minutes apart:

| state | counter3 | positive flips | `cache=` of steps | alias | copy waves |
|---|---|---|---|---|---|
| degraded | 0xb8000 | 0/22 (0 %) | ~0x740 | 0/3 | 46 (15.3/attempt) |
| after hard reboot | 0x4000 → 0x40000 | 4/5 (80 %) | 0x4690 | 4/4 | 41 (10.25/attempt) |

The canary goes from 0% to 80% flips **with no code change**: the variable is `fsp-srv` state, and hard reboot
is the only verified reset. The degraded save was not the cause, it was not deleted.

Protocol: **one bench per reboot** (an 82-wave run brings `counter3` from `0x4000` to `0x40000`) and the decisive
witness is `cache=` (`0x4690` and above = the group returns its memory, ~`0x740` = exhausted), not `counter3`, which
only gives a trend. `PRE_RELEASE_ABORT_WAVES = 2` cut the campaign at the second rejected positive wave; it has since
been removed (STATE-19).

## Direct mode is a measurement tool, not a shorter path

`STATE-11` · 2026-11-30 · measured

All direct-mode failures observed came from degraded states, not from the mode. But at equal state, canary costs
20.5 waves per attempt and direct with warm-up 23: the campaign is not a cost to remove, its waves
are the grooming.

Direct remains useful for measurement (`warmup=`, `rejected=`, offset sweep), not for shortening the production run.

## State instrumentation: seven lines, zero extra IPC

`STATE-10` · 2026-11-30 · measured

The seven lines of `llm/archives/LOG-INSTRUMENTATION-SPEC.md` are in place, with no IPC read and no added wave: `analyzeWave`
already captured the four snapshots (`counterVector.before/held/pre/after`), everything is formatting.

L1 `Heap baseline:` always, L2 `Pin:` always in direct, L3 `Heap before memory alias:` always, L4 accepted step
and L5 rejections in verbose, L6 `WAVE STATE:` in verbose, L7 `ATTEMPT STATE:` always. The formatters live in
`src/core/log-format.mjs` (pure, testable) and are covered by `tools/test-log-state.mjs`. L4-L6 go through
`verboseLog`: verbose mode must be enabled for a collection.

## The state threshold is bounded at 0xe0000

`STATE-09` · 2026-11-30 · measured

Two consecutive runs: `0xd4000` works (PID 1 in 8 copy waves), `0xe8000` and `0xf0000` do not (0/31 flips,
0/10 attempts). `HEAP_STATE_WARN_ABOVE = 0xe0000` warned from baseline, before the first wave.

A game relaunch **frees part** of the state: `0xe8000` before, `0xdc000` after, and the next run succeeds. It
returns the game's allocations to the service, without returning the service to its boot state; a hard reboot remains the only full reset.
The guard has since been removed, `state` not predicting the page rate (ALIAS-26): the threshold remains an observation
bound, not a decision.

## Two freezes out of eleven direct launches, all in a wave

`STATE-08` · 2026-11-30 · measured

`logs/20261130-202128-549Z.log` stops after 23 lines, in the **high arm**, the one that had succeeded five times in a row:
the freeze is not caused by floor `0x600`, the low arm never started. It is the same intermittent freeze as
`191059` (canary address phase), and it leaves the console in `STATE IS UNKNOWN`, hence hard reboot.

Two freezes out of eleven direct launches (~18%), both in a wave, with the config known to be good.
A freeze during a wave leaves `fsp-srv` in the middle of a transition: it is a safety risk, not an annoyance.

Consequence: the floor A/B is suspended (`CACHE_FLOOR_SCHEDULE` returned to empty), and the next useful measurement is the
**freeze rate** on the config known to be good.

## Phase markers name the block

`STATE-07` · 2026-11-30 · measured

The log survives the freeze but only reports the last completed wave. Between that line and the block, four blocking calls
are not logged: `writeDirtyData`, `openReservationGroup` (59 sequential IPC), `prepareReleaseRequest`, and
`executeWave` (11 threads).

`WAVE_PHASE_MARKERS = true` writes four lines per wave (`phase=start`, `dirty-written`, `group-held`). The last
marker names the block, and the distinction is safety-related: blocking **before** `executeWave` means no worker was in
flight, whereas blocking after `group-held` means eleven threads suspended in `fsp-srv` with a group of 59 reservations
held, the worst case of `BRICK_RISKS §1`.

Disabled by default: logging between two waves costs time and can disturb the observed state.

## A freeze also costs the next launch's attempt

`STATE-06` · 2026-11-30 · measured

`logs/20261130-202635-458Z.log`: PID 1 on **attempt 2**, the first not dying from the heap but from a residue
of the 21:21 freeze. Path `/hole` still existed, the payload refused it (`scratch-path-must-be-absent`), the
fallback path verified it absent (`HOLE FALLBACK: initial=already-absent`), and attempt 2 left.

After hard reboot, `state` returns to `0x4000`. Direct production count at that moment: 6 launches out of 7 up to
PID 1, including 4 on the first try, the seventh being the freeze.

## Low floor in production: PID 1 on first try, perfect copy plan

`STATE-05` · 2026-11-30 · measured

`logs/20261130-203328-034Z.log`, `window=0x600 · field=0x600`: pin 4 waves, warm-up 6, copy plan
`[1,1,1,1,1,1,1]`, alias, address verified, PID 1 in **17 waves and 8.3 s** versus 20 to 38 waves and 8 to 11 s with
the high floor.

Two steps are accepted at `0x690` (zero pages): address and promotion pass with an alias placed on waves
with no churn, so the `pre-release` gate was an over-conservative proxy. Window score of the same run: `ptrs=6`, the
lowest measured value, with PID 1 at the end.

## Two freezes out of two land at warm-up wave 2

`STATE-04` · 2026-11-30 · measured

`logs/20261130-203423-530Z.log`, low floor: stops after the first warm-up wave, accepted with
`pre=0x4690`. The 21:21 freeze (`202128`, high floor) stopped at the same point, with `pre=0x690` and a **rejected**
wave. Outcomes from opposite gates, same place: it is no longer background noise, it is a precise point. The
third freeze (`191059`) was elsewhere, in the canary address phase.

Phase markers were off for the A/B, so which of the four blocking calls let go is unknown; they are
reactivated for the following runs.

Safety reminder: after a freeze, a **normal** reboot is exactly what `BRICK_RISKS` forbids, because a clean shutdown can
trigger the flush of a dirty entry. Only hard reboot (15 s on the button) cuts power before that.

## Low floor fails in some states, and the readback guard did its job

`STATE-03` · 2026-11-30 · measured

After hard reboot, floor `0x600` (`logs/20261130-203609-483Z.log`): two attempts of 16 waves, `alias=original`
both times, then `STATE IS SAFE TO RESTART`. The guard returned **32 waves instead of 45**, with a clean state.

The page profile does not explain it: attempt 2 has the same profile as the successful run (`[1,1,1,1,0,0,1]`) and it
fails. The page count therefore predicts nothing, which buries the model (STATE-19).

The churn gate keeps real value **in bad states**: in a good state it costs 5 to 12 waves for nothing,
in a bad state its retries save the run. A fixed floor is always the wrong choice on one side
or the other, hence the **rising** floor (`0x600` then `0x2600`/`0x2810`).

## Rising floor: the cheap arm suffices in the happy case

`STATE-02` · 2026-11-30 · measured

`logs/20261130-203940-305Z.log`, `CACHE_FLOOR_SCHEDULE = [[0x600,0x600],[0x2600,0x2810]]` with
`CACHE_FLOOR_CLAMP_LAST = true`: **PID 1 on the first try, 16 waves, 8.1 s**, copy plan of seven waves including three
with zero pages. Attempt 2 never ran.

Count of first-try launches at `0x600`: 203328 PID 1 in 17 waves, 203423 freeze at warm-up 2,
203609 two `original` then the guard, 203940 PID 1 in 16. The full failure is the only case where the strict floor could
have helped, and that is what escalation covers; the `16 + 25` path has not yet been really exercised.

## The low floor without guard is not a safety gain

`STATE-01` · unknown date · derived

Each wave is an exposure unit (`BRICK_RISKS §1`), so what matters is the **expected exposure per launch**, not the
cost of the happy case. At 75% healthy runs and 25% dead states:

| configuration | successful run | dead state | expected |
|---|---|---|---|
| high floor + `pre-release` guards | 27 waves | 4 to 12 (the guard cuts) | **22.3** |
| low floor, no guard | 16 | 3 × 15 = 45 | **23.3** |
| low floor + readback guard | 16 | 2 × 15 = 30 | **19.5** |

The low floor alone trades 11 waves gained for 33 lost: at equal failure rate, it is slightly worse. Hence
`READBACK_FAILURE_ABORT_ATTEMPTS = 2`: two consecutive attempts whose readback returns `original` stop the
run. Two and not one, because run 184610 missed its first readback then aliased on the second attempt of the same
launch; two in a row never recovered in the logs. With this guard, the low floor becomes a gain:
19.5 versus 22.3 expected exposure waves, and the happy case drops from 27 to 16.
