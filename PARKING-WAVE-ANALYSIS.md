# Wave parking: why the guards do not hold, measured on the 2026-12-11 logs

> **Note of 2026-12-14.** The ARM=64/WAVE=0 form was reverted to ARM=8/WAVE=56 on the solver
> branch (`RELEASE_LEAD_NS = 2 ms` restored); the current conclusion is WAVE-35: parking lives
> on the dirty state placed INSIDE the wave.

`ANALYSE-PARKING-VAGUE` · 2026-12-12 · static analysis of the `20261211-*` logs and the uncommitted code.
No console run was launched for this document. It answers a single question: **the wave drain that must
guarantee c=4 does not park during the wave, geometry or timing?**

Sources: the 8 "modern form" waves of 12-11 (`113910`, `113935`, `115546`, `115604`, `115622`, `115952`,
`120054`, `120111`), the 21 attempts of the sweep0 session (`111418`, `111534`, `111547`), and the facts
`WAVE-24/25/27/28/30/32`, `ALLOC-21/72`, plus the uncommitted diff of `examples/probe-solver.mjs`.

---

## 0. The answer

The drainer is not the culprit, and the failure is neither "purely" geometry nor "purely" timing: they are two
separate failures, both measured, that share the day's 8 waves.

1. **The engine of parking is the commit's write flow INSIDE the wave** (56 writes to distinct blocks, then
   the flush), not the drainer and not cmd 10 alone. WAVE-25 proved it by restoring it (`parked=2/2`,
   hold 14 ms); WAVE-24 had already measured it in the other direction (`cmd 10` alone: `parked ≤ 1/4`, whatever the lead).
2. **The form measured at 13:00 in the code (ARM=64, WAVE=0) killed this engine.** The 13:00 "warm" session is the only one that ran
   it: hold 0.28-0.43 ms, `parked=0/3`, `dose=chunks` three times out of three. The dirty state placed at arm is caught up
   by the service writeback during the ~12 s of pipeline separating arm from wave; cmd 10 finds
   nothing left to flush, does not hold the save mutex, and the guards are served through.
3. **Geometry fails separately**: the depth f of the class-42 free list at the moment the guards
   allocate. The predrain absorbs exactly 2 chunks (the cold remainder measured by WAVE-30); churned boots run
   deeper, and the guards are served from the free list without ever carving the page (12:56, runs 1-2:
   `dose=chunks`, hold 25 ms though).
4. **The drainer does its work in all measured attempts.** Its life window [~2.05, ~3.3-4.2 ms]
   covers the guards' send (~2.1 ms) everywhere; its `done` always precedes the guards' by 1.2-1.8 ms, and it
   never has to park until the snapshot (that is the design: `expectedParked` = the 2 guards, WAVE-27/28).

The double pass (S0c in `MISS-ALIAS-RUNTIME-ANALYSIS.md`) fabricates f=0 for point 3 by spending the
chain twice. It is a bandage for two reasons: it buys nothing on point 2 (a dead flow stays dead), and it
enters geometric conflict with the predrain (§7).

**Update 2026-12-12, analysis in progress.** The wave was reworked while this document was being written:
ARM=64/WAVE=0 was reverted to ARM=8/WAVE=56 citing the falsification above (the engine came back, hold 25 ms ✓),
BUT the release of renames was moved to a "flushed" gate signaled just before cmd 10. The three runs of
the new form (13:27) measure a **third regime**: nobody starts before the end of flush (guard handlers
started ~25.7 ms, doneUs 27.1-27.8), `dose=chunks` 3/3, and all three shots were refused by the fire gate, so
the scratch/guards order is not settled by this corpus (§4.4, WAVE-36/WAVE-37). Revert done next on 2026-12-12:
`RELEASE_LEAD_NS` restored, back to the 12:39 choreography.

---

## 1. Expected mechanics

The shot requires the trigger scratch in **chunk 4 of page P** (`d = 0x1000 − 4·0x330 = 0x340`,
`examples/probe-solver-f.mjs` at the top of the file). The chain that leads there:

```text
page P (freed by the block release, WAVE-23)
+0x000  chunk 0 ┐
+0x330  chunk 1 │ the 4 chunks of the 2 guards   ← allocated ~2.2 ms, held until ~5-6 ms
+0x660  chunk 2 │ (2 chunks per 0x301 rename)
+0x990  chunk 3 ┘
+0xCC0  chunk 4 ← the trigger scratch            ← allocated ~2.5-3 ms by the 1st copy
+0x1000 ──────── the victim class-51 slab: the write at aim+0x340 must land HERE
```

For the guards to take P0-P3 and scratch P4, we need, **in this order**:

| # | Premise | Who guarantees it |
|---|---|---|
| 1 | f (class-42 free list) = exactly what the composition absorbs, when the guards allocate | the predrain (2 chunks); nothing else on a churned boot |
| 2 | the guards allocate their 4 chunks while the drainer still holds its own | the drainer window [2.05 ; 3.4] vs guard arrival ~2.1 ms |
| 3 | the guards stay in flight (chunks held) while the trigger's 1st copy takes scratch | the commit write flow holds the save mutex, the guard handlers park "buffers allocated" |
| 4 | scratch carved P (and not the free list) | consequence of 1+3 |

Premise 3 is parking. It is the one that died in the warm session.

---

## 2. The eight waves of 12-11, modern form (predrain=2, single f=0)

| time | session | commit hold | parked | dose | charges | geometry verdict |
|---|---|---|---|---|---|---|
| 12:39:34 | dirty | **25.7 ms** | 0/3 | **page** | 0x15b0 | refused:parking (dose OK) |
| 12:39:54 | dirty | **25.0 ms** | 2/3 | **page** | 0x1680 | **proven** |
| 12:56:04 | probes | 26.0 ms | 0/3 | chunks | 0xf50 | refused:parking |
| 12:56:21 | probes | 25.0 ms | 0/3 | chunks | 0xf50 | refused:parking |
| 12:56:36 | probes | 25.7 ms | 0/3 | **page** | 0x15b0 | refused:parking |
| 13:00:53 | warm | **0.28 ms** | 0/3 | chunks | 0x8f0 | refused:dose |
| 13:01:10 | warm | **0.43 ms** | 0/3 | chunks | 0xc20 | refused:dose |
| 13:01:25 | warm | **0.41 ms** | 0/3 | chunks | 0xc20 | refused:dose |
| 13:27:29 | gate flushed | 24.9 ms | 0/3 | chunks | 0xc20 | refused:dose |
| 13:27:42 | gate flushed | 24.3 ms | 0/3 | chunks | 0xc20 | refused:dose |
| 13:28:00 | gate flushed | 24.8 ms | 0/3 | chunks | 0x8f0 | refused:dose |

Immediate reading: `dose=page` appears **only** when hold ≥ 24 ms, and never in the warm session. The guards
were seen in flight at snapshot (`parked` 2/2) only once out of eleven, in the single attempt that combined everything.
The last three runs (13:27, "gate flushed" form of the update) have the engine alive and fail anyway:
distinct regime, see §4.4.

---

## 3. The measured timeline of an attempt

All instants are relative to the commit start tick (`tickBefore`), taken from the
`Sweeping f=0 ... doneUs=` lines of the day's logs. The "handler" windows read `doneUs` minus a handler duration
(~1.3-2.3 ms measured on the uncontended drainer).

```mermaid
timeline
    title An f=0 attempt with healthy hold (12:39:54) vs warm (13:00:53)
    0 : commit launched, tickBefore, flow of 56 writes then cmd 10
    2.0 : drainer released, send out: 2 chunks held
    2.1 : guards released, sends out (0 and 50 us)
    2.2-2.5 : guard handlers start, 4 chunks allocated, park on save mutex
    2.3-2.5 : FIRE_GATE, the trigger sends the 7 copies
    3.4-3.6 : drainer done (returns its 2 chunks): normal, no longer has a role
    3.3-4.2 : 1st copy serves: scratch carved P chunk 4
    4.6-5.2 : end of the 7 copies, parkedBuf snapshot
    5.0-6.1 : guards done (healthy hold): snapshot read them in flight, parked 2/2
    warm:13:00 : hold 0.28 ms : no mutex held, guards served through at 4.4-4.6, read done at snapshot
```

The snapshot bounds are measured by bracketing: the warm run reads the guards `done` at 4.44/4.60 ms and the
snapshot sees them finished, the 12:39:54 run reads them `done` at 6.12/6.14 ms and the snapshot sees them in flight. The snapshot
therefore lives in [4.6 ; 6.1] ms. **The parking margin is played over 0.3 to 1.5 ms**, boot by boot: that is exactly the
variance WAVE-25 had already noted ("the hold only lasted 11.9 ms and one guard passed").

Two precisions that defuse false tracks:

- `parked` counts the state **at snapshot**, after the 7 copies, not at the instant scratch is taken. An attempt
  can have had the right geometry and read `parked=0/3` (12:39:34: `dose=page`, `parked=0/3`). The verdict is
  conservative, not a clock.
- `hold` (the commit's `frameHold`) covers [worker launch → cmd 10 return], writes included when
  `COMMIT_WAVE_WRITES > 0`. WAVE-25 breaks down the measured 25 ms: ~10 ms of writes + ~14.6 ms of flush.

---

## 4. The parking engine, and its falsification by the warm session

### 4.1 What holds the guards

The guard renames parse their request, **allocate their 2 path chunks**, then touch the save: their
handler waits for the save mutex. The commit worker holds that mutex "block after block" during its write flow, then
during the flush of freshly dirtied blocks. The guards arrive (~2.1 ms) in the middle of this flow, park their
allocated buffers, and are served only at the first lull (~4.5-6 ms). The trigger dies in path
normalization (`..\`, absent paths, reply 0x202): its copies never take the save mutex and slip between the
parked guards. That is the mechanism the fork comments on and that WAVE-25 reproduced.

### 4.2 What the warm session measured

The current uncommitted form places all dirty state **at arm** (`COMMIT_ARM_WRITES = 64`,
`COMMIT_WAVE_WRITES = 0`) and keeps only cmd 10 in the wave. Three measurements condemn it:

1. **The interval `Dirtying the save` → `Arming the solver wave`** goes from 31-39 ms (12:39/12:55, form with 8
   arm writes + 56 in the wave) to **66 ms** at 13:00: consistent with 56 additional arm sends at
   ~0.6 ms. The warm session did run the ARM=64/WAVE=0 form.
2. **The hold collapses**: 25.7 → 0.28 ms. With 64 blocks dirtied at arm 12 s earlier, cmd 10 should have held
   ~14.6 ms (WAVE-25). It found the save clean: the service writeback returned the blocks to disk during the
   pipeline (no payload `ipcCommit` runs between arm and wave: the three sites are arm, post-wave, cleanup).
3. **The full table follows**: guards served through (doneUs 4.4-4.9, under the snapshot), no park, no carve
   (`dose=chunks` 3/3); run 1 was refused by the fire gate (shot not spent, WAVE-37), runs 2-3 left and
   missed.

Writing to an already 0x66 block is not a no-op: the 12:39 **in-wave** writes did dirty the same
blocks (flush 25 ms). What distinguishes the two is the age of the dirty data: 50 µs for in-wave, ~12 s for arm. The
service flushes aged dirty data; it is a writeback, not magic loss.

### 4.3 Confluence with WAVE-24

`cmd 10` alone behind a 1 Mio charge: `parked ≤ 1/4` whatever the lead (WAVE-24, 2026-12-07). The form
ARM=64/WAVE=0 is a re-edition of that already refuted configuration, with in addition stale dirty data. The current
code comment ("the flush holds the save mutex for the full ~14.6 ms") transposes to cmd 10 alone a duration that
WAVE-25 measures on the **write sequence + flush**. Preheating at arm is a good idea for another reason
(in-wave writes become fast, cmd 10 arrives early); it is the relocation of dirty state that is wrong.

### 4.4 The third regime: the "flushed" gate (update of 2026-12-12, runs 13:27)

The update restored the in-wave writes (ARM=8, WAVE=56) and added `GATE_COMMIT_FLUSH`: the commit worker
signals it after its 56 writes, just before cmd 10, and the payload releases drainer and guards only at this gate ("their
renames queue behind the flush instead of being served between the writes"). The three runs measure:

```text
[0 ......... 16.6 ms]  56 writes (flushed=83 polls of 200 µs, ~0.3 ms per block)
[16.6 .. 24.9 ms]      cmd 10: the flush, nobody starts, everything queues (renames AND copies)
[24.9 ...... 27.5 ms]  the pile: drainer served → 26.3; copies ~25.0-27.4; guards start ~25.7 → 27.1-27.5
                        scratch ~25.0-25.6  ←  BEFORE the guard handlers start
```

**What these runs measure, and what they do not say.** The doneUs say: drainer served [24.9 → 26.3], guard
handlers started ~25.7 (27.1-27.5 minus ~1.4 ms handler), the gate delays guard start by ~23 ms, and
the aim requires the reverse order (guards allocated BEFORE scratch). But all three shots were refused by the fire gate
(`guard-completed` ×2, `hold-closed` ×1, WAVE-37): no scratch was requested, so `dose=chunks` certifies
NO order. Two readings remain open, copies served from the end of flush, before renames; or copies
serialized behind the save mutex, after guards, and the discriminator is a tick in the trigger frame around
the first copy. `parked=0/3` reads a pile at ~27.5 ms anyway: a 0.1 ms coin flip, not a measurement.

The counterpoint that saves the general law: the only `geometry=proven` attempt in the corpus (12:39:54) had the
renames released at +2 ms IN the write flow, the writes hold one worker at a time, the pool stays free,
the handlers start at ~2.2 ms, allocate their chunks, park then on the save mutex, and the copies pass
between them. The flushed gate forbids exactly this regime.

---

## 5. The drainer: innocent on the day's proofs

Over the ~29 attempts of 12-11, the drainer reads `done` at snapshot **everywhere** (`d0:1` at 100%): it is its design
(`expectedParked` = the 2 guards; the predrain is not a sweep parking premise, code comment), not
a failure. What its life window guarantees:

- send at ~2.05 ms, handler ~1.3-1.5 ms, `doneUs` 3.3-4.2 ms **whatever the length of the hold** (3.4-3.7 at
  hold 25 ms, 3.3-3.6 at hold 0.3 ms): its own service does not contend on the save mutex, it goes ahead of the
  guards;
- the guards are released after its `launched` byte (`polls=0` everywhere: its send leaves before the first poll);
- its 2 chunks are therefore held during the whole window [2.05 ; ~3.4] where the guards arrive and allocate.

The only thing the drainer does not cover: a free list deeper than 2. It absorbs 2 chunks, period. If the
guards find 4-6 behind them (churned boot), they are served from the free list and nothing carves P.

---

## 6. Geometry: depth f, the other half of the failure

The table of §2 contains the counterproof of "all timing": runs 12:56:04 and 12:56:21 had **hold 25-26
ms** (the engine was alive) and still read `dose=chunks` (0xf50, under the band [0x1500, 0x2100]): the guards were
served without carving. The free list was deeper than the predrain. Conversely, the only
`geometry=proven` attempt of the day (12:39:54) combined long hold AND carve.

The discrimination between the two regimes, day attempts:

```text
hold ≥ 24 ms  ──┬── dose=page   3/5   ← the engine was alive; the carve depended on f
                └── dose=chunks 2/5   ← f too deep (churned free list)
hold ≤ 0.5 ms  ──── dose=page   0/3   ← dead engine; f indifferent, nothing carves
```

Conclusion: **timing (the hold) is the necessary condition, geometry (f) the sufficient condition**, and the
two are measured separately in each `Sweeping` line (`hold=` and `dose=`).

---

## 7. The double pass: why it is a bandage, and why it stacks badly

S0c (the whole early chain twice in the same payload) buys the f=0 of §6: the first wave consumes the tail
of the free list, and the second wave inherits the "preceded" regime of WAVE-30 (n = f+9, the full dose). Three
flaws:

1. **It buys nothing on the hold.** If the commit flow is dead (ARM=64/WAVE=0 form), the second wave
   parks as little as the first: the carve does not arrive, whatever the depth.
2. **It costs two chains** (~20 s, light budget, exposure to the 4th wave freeze, WAVE-31) for a
   variable the predrain already covers in the cold case.
3. **It enters geometric conflict with the predrain.** On a hot pass, f=0: the drainer's 2 chunks
   then come from a **carve** (P0-P1), the guards take P2-P4 plus one chunk from a following page, and scratch
   is no longer in P at all. The full recarve targets P+0x1000: the shot would miss by ≥ 2 chunks (0x660). If S0c is
   implemented, `FIRST_ATTEMPT_DRAINER` must be **off** on the second pass. No log has ever tested this
   combination.

The bandage therefore masks §6 (it fabricates f=0) but leaves §4 intact, and §4 is the half that killed the last three
runs of the day.

---

## 8. Measured / derived / hypothesis / unknown

| Claim | Status | Proof |
|---|---|---|
| `dose=page` requires hold ≥ ~14 ms ; hold 0.3 ms → `dose=chunks` 3/3 | measured | §2, logs `115952/120054/120111` |
| The warm form = ARM=64, WAVE=0 | derived | arm interval 66 ms vs 31-39 ; hold 0.28 ; uncommitted tree state |
| Arm dirty state does not survive the ~12 s of pipeline (service writeback) | measured (fact) / hypothesis (agent) | hold 0.28 ms with 64 blocks dirtied at arm ; no payload `ipcCommit` between the two |
| cmd 10 alone does not park | measured | WAVE-24 |
| The in-wave flow parks 2/2 | measured | WAVE-25 |
| The drainer covers guard arrival, never their snapshot | measured | `d0:1` at 100%, doneUs d0 3.3-4.2 vs guards 4.4-6.2, ~29 attempts of 12-11 |
| The snapshot lives in [4.6 ; 6.1] ms | derived | warm bracket (guards done 4.44 read finished) ↔ 12:39:54 (guards done 6.12 read in flight) |
| f > 2 on a churned boot despite the predrain | derived | 12:56:04/21 `dose=chunks` at hold 25 ms |
| The flushed gate delays guard handler start to ~25.7 (end of flush) ; scratch/guards order unresolved | measured (start) / unresolved (order) | 13:27 ×3 : doneUs d0 25.8-26.4, guards 27.1-27.8, minus ~1.4 ms handler ; shots refused ×3 (WAVE-37) |
| 20 corpus runs were refused by the fire gate: trivial readback, no scratch requested | measured | grep "fire gate refused" : 20 logs of 12-11, including `115952` (run 1 warm) and the three `122*` |
| Writes run [0 ; ~16.6 ms] on the flushed gate form | measured | `flushed=83` polls of 200 µs, consistent with ~0.3 ms per block |
| The writeback (and not another agent) makes arm dirty state stale | hypothesis | to test: dirty at arm, read the counter just before the wave |
| The exact instant a guard handler allocates its chunks | unknown | no counter reads it ; the dose is the only aggregate witness |

---

## 9. The decisive test (updated: the 2026-12-12 revert applied it)

The 2026-12-12 update had restored the engine (ARM=8, WAVE=56, hold 24-25 ms measured) but moved the
release to the flushed gate ; the revert completed it: `RELEASE_LEAD_NS = 2 ms` is back, the gate is removed,
the choreography is exactly that of 12:39, the only regime ever measured `geometry=proven`. The prediction below
remains to be tested on the next boot:

```js
call_rop(F_Sleep, RELEASE_LEAD_NS);   /* 2 ms after the launched byte, during the writes */
```

Falsifiable prediction, one boot per run: the guard doneUs fall back to ~5-6 ms (handlers started ~2.2,
parked on the save mutex), the snapshot (~4.6-6.1) reads them in flight (`parked` 2/2 in the majority), and `dose=page` as soon as
the free list fits in the predrain (f ≤ 2). If `dose=chunks` persists at long hold under THIS regime, then it is f
(§6) speaking, the next lever is a deeper class-42 drain, not a longer lead.

Second free reading, same run: a read of the counter just before `Launching the wave` would say whether the arm
dirty state survives on this precise boot (status of the "writeback" line of §8), useful only if ARM returns one day beyond
preheat.

---

## 10. Held saturation and predrain 0: what the fork really does

Question asked after §9: can the class-42 free list be forced by a held saturation, with `predrain = 0`,
instead of calibrating its depth?

**Answer: the fork does not do class-42 saturation.** Its deterministic construction is a **page
fabrication**, read in `llm/resources/ns2jb-so1anum/` and detailed in
[`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md):

| Stage | Mechanism | Invariant |
|---|---|---|
| class-2 synchronizer | 255 objects, permanent at index 127, then 127 children | the permanent one falls in the **first fresh page** for any `priorHoles` from 0 to 127 ; the 127 children fill the page exactly |
| extent pressure | 12800 class-2 objects = 100 pages | the central heap has no short run left ; pressure does not change the phase, it removes competitors |
| blockers | 440 objects | prevent merging of neighboring spans, hence the reappearance of a run |
| targets | 15 class-51 opens | the target span is complete, the boundary is clean |
| release | close of the owner group | page P (the synchronizer's full page) returns to the central heap, the only free page |
| wave | commit, guards, `0xCC0` gate, trigger | the 4 guard chunks + the trigger's 5th occupy P |

**What our port lacks** (§8.2 of the fork document): the class-2 synchronizer, extent pressure, the
440 blockers, entry census (`cmd 1009`), the accounting gate and branchless cancellation. We already have
the block release (127 children + permanent) and the drain.

**And the class-42 `f`?** The fork does not cover it: it refuses unknown entry populations
("Unknown clean-entry populations stop before placement") and its `f = 0` comes from saturating a whole span,
not from a drain. The fork document says it: "the coverage of `f` that the fork does not have"; the complement is our
drain (class 51 in production, class 42 prototyped in `examples/probe-solver-f.mjs`). The two do not replace
each other: grooming fabricates the page, the drain covers the residue.

**Consequence.** A "held class-42 saturation with predrain 0" is not the fork's form: holding it requires
in-flight handlers (ALLOC-21: no persistent IPC holder), and the overflow creates partial slabs whose
chunks would pass before P. The deterministic path is **page fabrication** (synchronizer + pressure + blockers +
release) with the drain for `f`, plus the `cmd 1009` oracle that refuses an unrecognized state. Without this port, the current
wave remains a per-boot calibration.

**Proposed next step** (§8.3 of the fork document): port the synchronizer invariant into a pure function with the
0..127 enumeration test, instrument `cmd 1009` in observation only, then the placement stage and the aim switch.
