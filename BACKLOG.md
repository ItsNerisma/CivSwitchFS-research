# Backlog: ideas outside P0

> **Note of 2026-12-14.** Historical backlog, last updated on 2026-12-10; benches G1-G4 are closed (see below); recent items (freeze STATE-41, banded release WAVE-39, priming ALLOC-79, saturation ALLOC-83) are not listed here.

The four P0 points are handled separately: fallback owner-array offset,
retirement of the dirty address header, `ipcFileInvalidate`, clean shutdown
flag. This file keeps the rest, so as not to lose it and not to mix it
with safety fixes.

Each entry says what it costs, what it brings, and what makes it
risky. Line numbers and log names are verifiable in the
repository at the time of writing.

---

## The next-day experiment: press the 3-page bins, and make the drain a probe (2026-12-10)

Decided at the end of the 2026-12-10 session, not implemented. The context fits in three facts:
`ALLOC-76` (room raised to 231 lights: the mechanics work, the conversion is zero, 231 cached
without front, and a certified crossing of the drain does not reduce the window stock), `ALLOC-75` (the
stock is partitioned; the drain↔window correlation is r = +0.11), `ALLOC-73` (constant coverage 394). The mass close is refuted as a lever: pass 2, always preceded by a
teardown, fronts at 17% like pass 1 alone (16/93).

- **What is tested.** The hypothesis that the **buddy** state at the start of the window is the criterion.
  A front = the class asks for a size no bin holds (ALLOC-68), so the bins are the
  candidate, and the only one we can shape: `PRESSURE_GROUPS` opens 0xD0 objects in
  slabs of **three pages**, exactly the size the window request prefers (PLACE-27).
- **The change.** `PRESSURE_GROUPS` 20 → 60 (60 → 180 occupied 3-page pages).
- **The outcome, single and measurable.** The window front rate, 17% today over 125 passes.
  If it takes off at 60 groups, the hypothesis lives; if it does not move, it dies and we must look
  elsewhere.
- **The risk.** 20 groups cost 34 lights of coverage, 60 cost ~102: if the hypothesis is
  false, we paid ~70 lights of room for nothing. If it exists, the optimum is a **balance**
  pressure/room, not a maximum, plan a sweep at two or three values, not a single shot.
- **The second change, to do separately.** The drain neither predicts nor helps (r = +0.11; run
  `213324` won without a front at drain, run `213337` failed with a certified crossing) and its
  consumption is paid by the hold anyway (`drain + hold = entry − keep`). Reducing it to a
  **probe on a disposable arena** (40-60 lights, closed right after) keeps the lake reading without costing
  coverage. Do not mix it with pressure in the same run, otherwise neither variable is attributable.

## Probe .bss: reading class state and the buddy (2026-12-07)

> **Code removed on 2026-12-07.** `src/native/`, `examples/probe-fs-bss.mjs`,
> `examples/probe-fs-bss-carve.mjs` and `tools/test-native-probe.mjs` are
> deleted from CivSwitchFS. The pure parser lives in
> `CivSwitchNativeLoader/src/core/helpers/fs-allocator-state.mjs`, with
> `fs-allocator.mjs`. The logs `20261207-130928-657Z` and
> `20261207-131704-586Z` and the facts `ALLOC-17`/`ALLOC-18` remain the
> reference. The commands below are no longer executable.

`ALLOC-16` showed that the retained endpoint reaches the heap but not the
module's `.bss`: three blind reads killed the FS server. The missing brick
is the mapping oracle, not a read primitive.

- **Delivered.** `examples/probe-fs-bss.mjs` and the GPL-2.0 subset
  [`src/native/`](../src/native/README.md): capture of the notifier, export of
  the FS process handle, scan/revalidation of the `svcQueryProcessMemory`
  wrapper (`#0x76`) in the Civ7 main text, then full dump of the allocator. Read order fixed by safety: first the
  layers proven safe (retained array slab, which measures `k` without touching
  state; region B via its `.bss` init header `+0x11e13b0`, page size,
  mode, base `+0x10` to hunt, the real state 0xa40 lives at the start of the region, on
  the heap; `.data` windows of the control blocks), and **last** the state
  header of the class pool (`expHeap`, `+0x878 + class*8` for the 57
  heads, bins `+0x58`, bitmap `+0x858`, page count `+0x00`). The kernel
  verdict is taken on each disputed page **before** any endpoint read, and the page/class
  tables follow the state: free pages = class bytes at zero, that is the direct instrument of `N`.
- **Cost.** A follow-up payload of about 119 Ko. The probe launches no
  process and does not touch the filesystem. The snapshot lands on
  `globalThis.__CIVSWITCH_FS_BSS__`, fully JSON-serializable for an offline A/B diff around
  a grooming step.
- **Risk.** If QueryProcessMemory says "readable" and the endpoint still faults,
  the FS process dies and V8 does not see it. The log always names the address before the read; it is the only available trace.
- **Run.** After a successful promotion, in the same game session:
  `npm run example:probe-fs-bss -- <console-ip>`. The wrapper record and
  the endpoint do not survive a game restart.
- **Run of 2026-12-07 (log `20261207-130928-657Z`).** The main text scan
  (`0x3471000` bytes at `0x7b50406000`) returns **0 exact wrapper and
  0 `svc #0x76` instruction**. The probe stops before any read,
  `Executed successfully`, the FS server did not move. The SDK (`0x602000`)
  and the FS module (`fsp_srv_flat.bin`) do not contain one either:
  the oracle route `#0x76` is closed on this build (`ALLOC-17`). Do not
  rerun this scan.
- **Track B tried, crash (2026-12-07, log `20261207-131704-586Z`).**
  `examples/probe-fs-bss-carve.mjs` opened 12 storages on 3 sessions,
  then reading state at `pool.start` killed the FS (`ALLOC-18`). The
  carve is not at fault: the `0x4000` cache block containing
  `pool.start` starts one page **before** the pool, in a `.bss` gap the
  heap never touches. No carve can commit that page.
  **Do not rerun**; the npm scripts are removed and the file carries a
  DO NOT RUN header.
- **Already known on the NativeLoader side.** `llm/ROADMAP.md` 773-778 notes the
  "closed track" of `#0x76` in the SDK and main, and 1065-1067 adds that
  the Application NPDM has bit `0x76` clear. The planned path is the **NRO**
  (`proofNro`), not the game payload. `findings/fs-process-map.md` already
  had the same lesson: the derived seed fell into an unmapped hole,
  and the domain table is not readable beyond one page. The carve reproduced
  the error with a `0x4000` block not aligned on the pool.
- **Next.** The state dump belongs to the **NRO** path (`proofNro` +
  `#0x76`), not the game payload. Otherwise: map the FS `.bss` on the game side
  (`svcMapProcessMemory` if a wrapper exists), `dmnt`, or a `0x1000` cache
  block if the FS accepts it. State reading through the `0x4000` endpoint is
  structurally blocked.
- **To read in the log.** `Found one exact svcQueryProcessMemory wrapper`,
  `Captured the event notifier`, the six kernel verdicts (including
  `class-pool-state`: the answer decides whether the state header is attempted), then
  `Retained array ... k=`, `Region-B init header`, `class-pool-state header`,
  the `Class 42/51 node ...` lines, and the two `page map` lines. A mapping
  refusal names the real region: that is the data that fixes
  `moduleBase`, the `.bss` span, or the T109 placement of the state.
- **Verdicts.** Wrapper absent: the `#0x76` route stays closed for this
  build. `class-pool-state` refused by the kernel: the three deaths of
  2026-12-07 are explained (unreadable page), the state is not at the head
  of the pool, and the `.data` windows of the log are the next track. All
  readable ranges: the dump has `N` (page map), `f` (42 walk), `k` (retained
  array), M0 is built without firing. Death after the "readable" verdict:
  the endpoint does not read the page even when mapped, `ALLOC-16` remains true and the
  log already has everything else in the dump.
- **Next.** Archive the log, then add the result to
  [`findings/allocator.md`](findings/allocator.md) (status `measured` only
  if the console run exists). The first dump that passes serves as fixture for
  `tools/heap-dump-analysis.mjs` and the future `examples/heap-inspector.mjs`.

---

## P0 bis: the guard dose (2026-12-05)

### G0. The conditioned floor: the shot can no longer overshoot (2026-12-05)

Put at the top of the series because it changes the reading of the three following benches. Report:
[`SHOT-PREDICTION-REPORT.md`](archives/SHOT-PREDICTION-REPORT.md). Code delivered and tested, mode
`SHOT_PLAN_MODE = "safe"` **disarmed**: `planSafeShots` / `planShotComposition` /
`classifyShotVerdict` (`config.mjs`), `decideNextShot` (`core.js`), `tools/test-shot-plan.mjs`.

- **Finding.** A dose that carves `N - 1` pages of the run cannot overshoot the array, whatever
  `N`: the launchable floors are run 3 → 5 guards `0x1000`, 6 → `0x9A0`,
  7 → `0x340`; run 2 → 4 guards `0x670`.
- **Gain.** Same cost as production (7 waves) for the 7-guard rung, blind write
  `0x352` instead of `0x2352`, and zero possible overshoot, including when the run is not 3.
- **Risk.** Wave composition changed (payload `0x1000`, three path slots lent to the
  guards). `validateGuardPlan` and `buildPlans` refuse it before the run if impossible;
  a guard finishing too early under-doses and the `no-abort` gate rejects the wave.
- **State.** **Armed**: 5 guards, aim `0x1000`, payload `0x1800`, ten attempts held on the
  same rung ([`BENCH-SHOT-PLAN.md`](archives/BENCH-SHOT-PLAN.md)). Second step after a positive result:
  7 guards, aim `0x340`, payload `0x1000`. Reading table in report §7.

Model and proofs in [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md);
replay without console in `tools/heap-sim.mjs` and `tools/test-heap-placement.mjs`
(included in `npm run check`). The current wave holds the right mechanism and the
right chunk (`c = 4`), but it does not exploit the dose: two guards fix
`d = N·0x1000 − 0xCC0`, and `N` is not observable.

### G1. Bench A: validated (2026-12-05)

Log `logs/20261205-171819-573Z.log`. Three guards, `[0xCD0, 0x1CD0]`: `0x1CD0` hits 5/6,
`0xCD0` 0/6, one isolated miss. `c = 6`, `N = 3`, `k = 0` (unique), offset `0x670` with production.
See `FINDINGS.md` and report §7.

Rest of the step: the next rung is `0x1670` with **four guards**, removing the
fragment roles the short path no longer fills (at `0x1670` three pieces are needed, so
2 fragment roles instead of 4). No change of read or gate. Then `0x1000` (5
guards), `0x9A0` (6), `0x340` (7, a single piece, zero fragment).

### G2. Bench B: four guards, aim 0x670

**Finding.** `N = 2` gives `d = 0x670` with eight chunks, i.e. four guards.

**Gain.** Second step of the scale and cross-validation of the formula.

**Risk.** None new: same wave form, aim shorter than production.

**State.** After G1, with `CANDIDATE_READ_IN_WAVE = false` to free
slot 7 (otherwise four guards do not fit in the thirteen slots).

### G3. Bench C: the array chunk (`k`)

**Finding.** Both measurements force `k = 0`, so the array must open a
new slab. The number of storages opened before the candidate decides its chunk
(8 arrays per `0x600` slab).

**Gain.** If `d` jumps by `0x600` per added storage, the number of opens must be conditioned;
otherwise the slab is always new and `k` is a constant.

**Risk.** Passive measurement, no wave change.

**State.** Open 0 to 7 auxiliary storages before the candidate, `g = 2`.

### G4. Bench D: rejected by design

Three reasons, developed in §7 of the report: 30 and 59 are equivalent (same slab of 59
chunks), the informative weapons (0 or >59) can take the run and therefore write too far,
and the group is created after the candidate with a neutral carve/free at guard time.

Instead: `STOP_ON_DISPLACED_READBACK` stops the session at the first `displaced` readback,
the only verdict proving the marker entered the array. Enabled by default,
tested in `test-marker-offset.mjs`.

---

## Determinism

### D1. Abandon a copy step on `changedPath`

**Finding.** `222110` a1 burned 10 waves and `124318` a2 burned 15, all
with `changed=canary`. Placement is largely deterministic, but not
totally: in `124318` a2, step 1 accepts at wave 4 after three rejections
and step 2 at wave 3 after two. This attempt then fails at step 3,
and no alias in the corpus was saved by a path retry.

**Gain.** A few waves per incident, and above all fewer dirty writes:
each avoided wave saves 7 Mio of save and as much exposure to the race.

**Risk.** One wave can change a path for a transient reason and the
next one pass, as `124318` a2 shows. The threshold is therefore a policy,
not a proof. Before choosing it, classify the canary response:
`changed=canary` mixes an FS error, a `type=0` (`canaryRedirect`) and a
`type=-1` (unavailable). The cap must cover at least the observed wave 4.

**State.** To implement in `installCacheAlias` (`src/core/steps/alias.mjs`),
behind a flag, after the classification above.

### D2. A/B warmup 0 vs 6

**Finding.** Six waves out of 21 per attempt. `counter3` and `counter5` are
flat during warmup (`191812`, `195817`). The only run without warmup that failed (`180044`) was
confounded by a different heap state.

**Gain.** 29% of waves and exposure, if the alias holds.

**Risk.** Warmup may be what places the alias data block relative to the arrays. An A/B
in the same launch (even/odd attempt) controls state better than a comparison between boots.

**State.** Experiment to do on console. `DIRECT_WARMUP_SCHEDULE` in
`src/core/config.mjs`.

### D3. A/B `ALIAS_READBACK_SLOTS` 1 vs 10

**Finding.** Priming the 9 slots allocates 9 blocks of 16 Kio and fills the
start of the alias window with file data. Over 9 direct runs before priming, zero sterile
discovery; over 12 aliased attempts after, 4 sterile. `displaced` never appeared
(55 `aliased`, 52 `original`).

**Gain.** Potentially discovery coverage, plus 9 IPC reads per
attempt.

**Risk.** Reading an unprimed slot after a displaced copy is not safe: the
empty descriptor has no block behind it. Keep reading slot 0 alone,
like the probe `readbackSlots:1`, and never read slots 1 to 9 on a failure.

**State.** Experiment. First check that promotion accepts an empty tail
(the original guard does).

### D4. Remove the period check

**Finding.** `cache-period-prefix` and `cache-period-zero` cost 2 waves
(14 Mio) and the 10-slot readback already proves period `0x28000`: each
slot is read at `ALIAS_OFFSET + slot * 0x4000`.

**Gain.** 2 waves per attempt.

**Risk.** The check also covers the address plan before the copy. The
readback proves the cache period, not the validity of the signed plan. Keep while
the address plan is not verified otherwise.

**State.** Experiment after D3.

### D5. Remove the 4 monitor rounds

**Finding.** 24 rounds in the corpus, all `changed=0`. They cost
4 × 2 Mio of reads and about 0.3 s.

**Gain.** 0.3 s per attempt, and fewer reads that can evict
entries.

**Risk.** They could catch a delayed release. The corpus shows no
case. Keep them only when the 6 releases produced 0 candidates.

**State.** Simple, to do with D3.

### D6. `PRIME_BLOCKS` 16 → 10

**Finding.** Each storage has 10 descriptors (`owner+0x58 = 10`, `+0x50 =
0x5A0`). Reading 16 blocks evicts 6: the resident set is the same, but 36
IPC reads are wasted per attempt (6 neighbors × 6).

**Gain.** 36 reads, about 0.2 s.

**Risk.** The extra reads churn the allocator and can place blocks
differently. A/B needed.

**State.** `PRIME_BLOCKS` in `src/core/steps/discovery.mjs`.

### D7. 7th neighbor

**Finding.** `6/8 storages prepared (attempted=7; stopped=storage-open-failed-at-7)`
in 32 logs out of 32. The 7th open always fails. The total is 9 storages:
`storageHandle`, pin, candidate, 6 extras. Closing `storageHandle` before
discovery, or opening pin/candidate on a cloned session, can free a slot.

**Gain.** One more neighbor for coverage, precisely the sterile discovery
problem.

**Risk.** `storageHandle` serves diagnostic cross-reads
(`inspectStorageAliasCrossRead`); closing it degrades diagnostics. The session
change changes the heap.

**State.** Experiment after D3.

### D8. Reverse the neighbor release order

**Finding.** The last storages opened are the closest to the alias block
in a LIFO allocator. The code closes `extra0` first, the oldest.

**Gain.** Unknown; the first release is already the richest (31 non-zero
changes out of 83 zeros). To measure.

**Risk.** Low, one line.

**State.** Experiment.

### D9. Use `nextMarkerOffset` on `displaced`

**Finding.** `nextMarkerOffset` (`src/core/helpers/util.mjs`) is called
nowhere. The `displaced` readback gives the landing slot and the distance
`markerOffset - slot * 0x90`. No `displaced` appears in the logs, so
the gain is zero today.

**Gain.** Exact correction when the case arrives.

**Risk.** Changing the marker between two attempts changes the payload length
and the heap. The `original` readback has no slot, so the correction
applies only to `displaced`. Do not turn this into a sweep.

**State.** Keep in reserve, not a priority.

---

## Efficiency

### E1. W0 read-only, without dirty write

**Finding.** W0 is the only worker that writes to the save: 7 Mio deferred then
`Commit` during the race. It is the only path that can turn a race corruption into a save write. The reference port uses 16 Mio for
the same role.

**Gain.** Removes the save from the race, and the ~150 Mio per attempt.

**Risk.** The commit is part of heap placement (save cache churn).
Replacing W0 with a slow read-only read and removing `writeDirtyData` is
a placement change, not a local optimization. Mandatory A/B, with
an alias success floor measured before/after.

**State.** The biggest safety track, but the most invasive.

### E2. Dirty file 2-4 Mio

**Finding.** 7 Mio on a budget of about 8 Mio leaves 1 Mio of margin. A
failed commit leaves the budget full, and the `/hole` fallback can recommit.

**Gain.** More margin, less NAND writing.

**Risk.** The commit becomes shorter and may no longer cover the W12 window.
Compensate with a slow request without data (read-only), or accept a shorter
commit if the 300 µs margin holds.

**State.** Experiment after E1.

### E3. Join timeout 5 s → 1 s

**Finding.** `waitRawThread` waits 5 s per thread, i.e. up to 55 s for 11
blocked threads. Measured IPC are 5 to 11 ms.

**Gain.** The payload yields faster, logs state and allows a decided reboot,
instead of a silent freeze.

**Risk.** A legitimate slow thread would be declared unsafe. 1 s leaves 100 times
the measured margin.

**State.** To do with the phase markers.

### E4. Phase markers to locate the freeze

**Finding.** `WAVE_PHASE_MARKERS = false`. Freezes `202128` and `203423`
stop after a warmup wave; `191059` after `cache-address-1`.
Impossible to distinguish a blockage in `writeDirtyData`, `openReservationGroup`
or `executeWave`.

**Gain.** A diagnostic run names the blockage. The difference is safety:
blocking before `executeWave` means no worker is in flight; blocking
after `group-held` means 11 suspended threads with 59 reservations held.

**Risk.** 4 log lines per wave slightly disturb the timing. For a diagnostic
run only, not for a production measurement.

**State.** To do first when a freeze reappears.

---

## Safety and documentation

### S1. Expose the candidate handle and `retire()` in `fspSrv`

**Finding.** After a success, `promotePidOne` leaves the endpoint active and the
candidate handle open, but publishes only `domainSession`. The handle is not
accessible and `retireRetainedEndpoint` is not provided. A following payload
cannot retire the endpoint.

**Gain.** The only way to make the handoff recoverable.

**Risk.** Exposing a raw handle requires a clear cleanup contract. Otherwise,
keeping the endpoint has no public use: `examples/user-storage.mjs` uses
only the session.

**State.** Design decision to take with the clean shutdown flag.

### S2. `ipcFileInvalidate`: resolved

**Finding.** 352 occurrences in the logs, all `0x????fc02`. Decoding
with `results_common.hpp`: FS module 2, description 6398
(`UnsupportedOperation`, range 6300-6399). The high 16 bits are the reserved
field, not a pointer. The call reaches the server and is cleanly rejected;
a null slot would have faulted. It removes no entry. The helper ignores the
result, and the file is deleted then committed right after.

**Gain.** The call was removed from cleanup. The helper stays in
`ipc/filesystem.js` as a reference for the packet and the server refusal.

**Risk.** None; removal does not change the deletion of `/hole`.

**State.** Done: call removed, `llm/FINDINGS.md` corrected.

### S3. Docs: `BRICK_RISKS` and `PIPELINE`

**Finding.** `BRICK_RISKS` cites `70875fb` as the safety boundary; that
commit only touches the README. The real hardening is `4049cd7`. Section 3
talks about "retirement waves that write 0x42": the code does not do that for
the endpoint (`retireRetainedEndpoint` only checks the owner's counter 0). `PIPELINE.md` references `canary.mjs`, deleted, and an S11 step
that no longer exists.

**Gain.** A reader does not look for an absent mechanism.

**Risk.** None.

**State.** To fix when the P0 code is stabilized.

### S4. Persistence installer without backup

**Finding.** `tools/persist.mjs` writes the image into the trigger save and
commits, without backing up the old save. A failed commit leaves the trigger
save in an unknown state.

**Gain.** A backup or a readback check avoids losing the test save at
installation.

**Risk.** The backup doubles the write; do it outside the save if possible.

**State.** Out of payload scope, but do not forget it.

---

## P1 bis: saturating the allocator instead of lengthening the aim (2026-12-05)

See [`SATURATION-PLAN.md`](archives/SATURATION-PLAN.md) for the details, the numbers and the
go criteria.

**Finding.** The aim axis is blocked by transport (`FS-S2-ALLOCATOR-REPORT.md` §5.3,
"transport limit, not formula"), so a console returning `N >= 5` leaves `short` at all three rungs. The ns2jb technique saturates the allocator then frees one precise page, which removes the need to know `N`.

**Gain.** Would cover `N >= 5` without a new rung, without changing the dose and without memory
reads. Estimated cost 1 400 IPC with class `0xAA0` in bulk plus `0x800` to finish,
against 18 300 with current groups.

**Risk.** Any foreign allocation between filling and the shot breaks the geometry.
The freed slab may not fall under the array, in which case the run fails as
today.

**State.** Proposal. Two unknowns: the FS command that allocates `0x800` / `0xAA0`, and the
real buddy behavior when the heap is full. Two-run bench (`PRE_PIN_GROUPS = 0`
then `1`, aim `0x670`) before any code.

Settled since: refuted by ALLOC-83/84.
