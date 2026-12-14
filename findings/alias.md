# Cache alias

Obtaining and validating the alias: marker, shape gate, canary, pin cost, readback, alias keys and shot
modes.

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs are frozen and
never renumbered. An ID followed by `merged into` is kept as a stub: its content lives in the cited entry.

<!-- toc -->

| ID | Date | Status | Fact |
|---|---|---|---|
| ALIAS-48 | 2026-12-14 | measured ×3, corrected and validated the same day | The blind run exists: hit without candidate, nearly empty window, alias intact after the sweep; the frozen replay covers this case (`searchBlind`) and saved it in production: blind on attempt 2, PID 1 promotion on attempt 3 (10.7 s), same boot |
| ALIAS-47 | 2026-12-13 | hypothesis | An alias read without an address is replayed in the same configuration, twice, before the sweep resumes |
| ALIAS-46 | 2026-12-13 | corrected | Holding the burst until cleanup aligns the address header geometry with the alias geometry; premature release shifted the header by `0x1000` |
| ALIAS-45 | 2026-12-13 | measured ×3, corrected by ALIAS-46 | The full chain reaches bucket period qualification: alias + 4-5 valid plans, then `bucket period=failed` blocks promotion, **on two fresh boots** plus one instrumented pass. Both sub-copies are accepted, the reread at `0x28000` does not return the prime; corrected by ALIAS-46: the burst was released before the headers, a `0x1000` shift explains the delta |
| ALIAS-44 | 2026-12-10 | measured | Reading `cmd 1009` between the two guard gates (JS) breaks parking: the second rename arrives in a hole between two commit blocks |
| ALIAS-43 | 2026-12-10 | measured | Two healthy waves with fan-out of 8 and the protected hole: 0/8 aliased, 0/8 changed; the aim does not land in the span |
| ALIAS-42 | 2026-12-10 | derived | The class 51 span makes 3 pages and 8 chunks: the front delta (`0x5B10`) imposes it, and fan-out covers 8 |
| ALIAS-41 | 2026-12-10 | measured | The seven copies reach the service and return the same CMIF result: the miss is downstream of the send |
| ALIAS-40 | 2026-12-10 | measured | The readback reads two slices of content storage: the constant pair over 24 boots is expected, and the oracle has already said `aliased` 431 times |
| ALIAS-39 | 2026-12-09 | measured | The victim is alive and the alias misses anyway: single wall = the placement of nameVictim |
| ALIAS-38 | 2026-12-09 | measured | First full run end to end without hang: healthy sweep f=6..0, readback=original x9 |
| ALIAS-37 | 2026-12-04 | measured | The alias does not land in any readable array |
| ALIAS-36 | 2026-12-04 | measured | (merged) The byte-level differential closes the window hole |
| ALIAS-35 | 2026-12-04 | measured | Two held drains move the alias deterministically, without dirtying anything |
| ALIAS-34 | 2026-12-02 | measured | The canary holds the pin window, the bottleneck is too short to replace it |
| ALIAS-33 | 2026-12-02 | measured | An alias miss touches no primed descriptor |
| ALIAS-32 | 2026-12-01 | measured | The alias key must be aligned to the 0x4000 block |
| ALIAS-31 | 2026-12-01 | measured | The blocker is bucket qualification, plus the alias |
| ALIAS-30 | 2026-12-01 | measured | The cache floor was the sole cause of `pre-release` rejections |
| ALIAS-29 | 2026-12-01 | measured | The readback reads the ten slots and always answers slot 0 |
| ALIAS-28 | 2026-12-01 | measured | Discovery is blind by coverage, not by eviction |
| ALIAS-27 | 2026-12-01 | measured | The array pre-filter rejects the alias array itself |
| ALIAS-26 | 2026-12-01 | corrected | `pre-release` measures window churn, not group retention |
| ALIAS-25 | 2026-12-01 | hypothesis | The marker cannot exceed 0x27EE with this geometry |
| ALIAS-24 | 2026-12-01 | derived | A probe at offset 0 after the first copy step cannot discriminate |
| ALIAS-23 | 2026-12-01 | measured | (merged) In direct alias mode, the pin costs exactly 0x1B30 of free heap |
| ALIAS-22 | 2026-12-01 | measured | Prefix displacement requires pre-priming the descriptors |
| ALIAS-21 | 2026-11-30 | measured | The canary does not discriminate the offset; the readback does |
| ALIAS-20 | 2026-11-30 | measured | (merged) Content read does not see the canary flip |
| ALIAS-19 | 2026-11-30 | measured | (merged) In direct mode, no offset in [0x0800, 0x27C0] produces the alias |
| ALIAS-18 | 2026-11-30 | measured | (merged) The cross-read clears the offset and handle, not the allocation order |
| ALIAS-17 | 2026-11-30 | measured | The allocation order was the cause, not the offset |
| ALIAS-16 | 2026-11-30 | corrected | The ladder is derived from MARKER_OFFSET and the pin cost |
| ALIAS-15 | 2026-11-30 | measured | The alias in direct mode is not reproducible from one launch to the next |
| ALIAS-14 | 2026-11-30 | measured | Direct costs ten times more per successful alias |
| ALIAS-13 | 2026-11-30 | measured | (merged) What the logs cannot say: the return code of the copied path |
| ALIAS-12 | 2026-11-30 | measured | The FS did not refuse the copies: the return is nominal |
| ALIAS-11 | 2026-11-30 | measured | Warm-up was the mechanism, not the canary gate |
| ALIAS-10 | 2026-11-30 | measured | The copy plan does not lose its waves to time |
| ALIAS-09 | 2026-11-30 | corrected | A prefix at g lands on descriptor k if g = d + 0x90k |
| ALIAS-08 | 2026-11-30 | measured | (merged) Fix: `preReleaseUsed` measures window churn |
| ALIAS-07 | 2026-11-30 | measured | Direct mode passes 3/3 without campaign |
| ALIAS-06 | 2026-11-30 | measured | Capture window: one score, zero IPC, zero decision |
| ALIAS-05 | 2026-11-30 | measured | (merged) First window score reference |
| ALIAS-04 | 2026-11-30 | measured | The window does not contain the cache descriptors |
| ALIAS-03 | 2026-11-30 | corrective | The window gate rejects before the field gate |
| ALIAS-02 | ? | unqualified | The poison false positive in `alias.mjs` engages the dirty state |
| ALIAS-01 | ? | measured | The window score does not discriminate |

---
## The blind run exists: hit without candidate, alias intact, and replay does not arm (2026-12-14)

`ALIAS-48` · 2026-12-14 · measured ×3 (`logs/20261206-121900-355Z.log`, attempt 3, wide regime `c9=0x1f1c000`;
`logs/20261214-124120-432Z.log`, attempt 2, fresh boot target regime `c9=0x1f48000`), the case ALIAS-28 had predicted
without being able to observe it · **corrected and validated the same day**: the `searchBlind` flag arms the frozen replay for this case,
and a bounded re-sweep instruments it before stopping; validation promoted to PID 1 on the same boot as the blind run
(`logs/20261214-134530-307Z.log`)

Both runs carry the same signature: readback `aliased`, 6/8 neighbors open, verified snapshot (prime returned,
2 MiB delivered), then `changed=0` on the 6 releases and the 4 monitors, `No memory candidates were found`, and
**`Alias probe after sweep: aliased`**: the aliased entry survived the sweep. 2026-12-14 gives the clearest
contrast pair we have: 13:41 blind, 13:45 full promotion, same counters at each `OPEN:` line
(candidate -24p, baselines -8p, `0x24000→0xc000→0x4000`), same `pinCost=6960`, same dose, same `CLASS PAGE held=1`,
same hit. The only line separating the two before the verdict is `WINDOW SCORE`: `ptrs=6 blockPtrs=2` (13:41)
against `ptrs=51 blockPtrs=13` (13:45) on the same 15,360 sampled words.

- **What this closes**: neither a lost state nor an eviction. An eviction would be binary and the probe would see it; an
  unkept state does not survive identical counters. It is the low end of the coverage continuum of ALIAS-28:
  the candidate data block lands in a region whose next 2 MiB contain no live FS structure,
  and the neighbors opened after the alias are served elsewhere; the run carved under the array is the main suspect, it is below the block, not ahead of it.
- **The process flaw**: `hitNeedsReplay` (`src/core.js`) requires `addressAttempted === true`, but the blind run
  stops before the address step (`runPointerSearchPhase` -> `pointerCandidates.length === 0` -> `stopWithCleanup`).
  The frozen replay of ALIAS-47 therefore never arms for this case, and the loop falls back on the "rung proven" stop:
  the run ends while a live and exploitable alias remains in place. The comment above the
  `afterSweep` probe already states the recovery rule: retrying the sweep without redoing the copy only works if the alias
  is still there, and it is, measured twice.
- **Thaw is not the discriminator**: thaw runs at copy (`FREEZE_THAW_AFTER = "copy"`), so discovery
  runs on the live game, but it is **constant** between blind and fertile (13:41 and 13:45: same thaw, same
  counters), the 2026-12-01 corpus ran without any freeze and shows the same rarity of blind with the same
  recovery, and the 4 monitors return `changed=0` over ~700 ms of live game: the thawed game does not write in the
  window, it is dead, not disturbed. The inverse variant, keeping the game frozen during discovery
  (`FREEZE_THAW_AFTER = "promotion"`), is measured **1/3 flaky**: one complete promotion (09:01), one root identity
  failure with a dirty header (PROMO-16, 08:48), one silent death at `Preparing memory search` (PROMO-17, 11:22).
  The only part of the game that remains plausible: the ~400 ms between THAW and opening the neighbors can let the game
  eat the free ground carved by the waves and move the neighbors outside the window, a variant of the same placement
  mechanism, indistinguishable in the logs, and changing neither the diagnosis nor the recovery.
- **The measured recovery**: two stages. Within the attempt, a re-sweep (new batch of neighbors, new capture,
  new releases) uses only operations already measured in this state, zero waves, zero writes, but its
  yield is probably low: between two sweeps, the fsp-srv heap moves only through our IPC, the free lists are
  static, and batch 2 will be served in the blocks freed by batch 1 (LIFO), therefore outside the window too. This bet costs
  one second and one log line; it is not the plan. The plan is the replay of ALIAS-47: arm the frozen rule for
  "hit + zero candidates" and redo a full attempt on the same boot. This path is **measured ×3** on the
  direct chain of 2026-12-01 (`logs/20261201-122854-479Z.log`, `165626-271Z`, `195817-789Z`): a blind sweep,
  then the next attempt (or the one after that) finds its candidates and goes to `MEMORY ADDRESS VERIFIED`;
  `195817` even chained two blind sweeps then promoted to PID 1 on attempt 3, same boot. The stop
  "rung proven" regressed this recovery: the 2026-12-14 blind run kills the run where the 2026-12-01 blind run
  continued. What remains forbidden without proof: widening `CACHE_READ_SIZE` beyond 2 MiB; a read beyond
  the mapped region kills the process, and the runtime constraint forbids trying it blind.

**The fix, shipped the same day, then validated on console.** The zero-candidate branch of
`runPointerSearchPhase` now sets `attemptState.searchBlind` before stopping, gated on the post-sweep probe
`aliased` and a clean entry (`addressHeaderDirty` false; a dirty entry stays on the reboot path). The loop reads
the flag in `hitNeedsReplay`, so the frozen replay of ALIAS-47 arms for blind as for address failure, and
the "rung proven" stop no longer fires on this case. Before stopping, a bounded re-sweep (`BLIND_RESWEEP_ATTEMPTS = 1`, visible
as `blind-resweep=1` in the Settings) opens a new batch and reruns the releases reusing the two capture buffers
(`reuse` of `captureReleaseBaseline`).

**The validation** (`logs/20261214-134530-307Z.log`, boot with game rebooted therefore fat heap, `before-alias=0xb8000`): attempt 2
hit then blind sweep, re-sweep empty in turn (first measured occurrence of LIFO recycling; batch 2 lands in
the blocks freed by batch 1, as predicted), clean cleanup, then replay arms ("Safe shot hit, but the address
stage was not qualified (no pointer candidates)"). Attempt 3, `replay=1/2` at frozen burst=1, hits, finds 1
candidate on 1 changed link (`before-alias=0x1f8000`: placement was indeed removed) and **promotes to PID 1 in 10.7 s**.
The sequence of 2026-12-01 (blind -> next attempt fertile -> promotion, same boot) is therefore reproduced through
the new path: a run that ended in stop + hard reboot now ends in promotion.

---
## An alias read without an address is replayed in the same configuration (2026-12-13)

`ALIAS-47` · 2026-12-13 · hypothesis (rule decided with the operator; mechanism derived, rate not measured)

**The fact.** An `aliased` readback proves the shot placed its buffer at the array distance.
The address step that follows reads the same heap through the same pages: since the burst freeze (`ALIAS-46`),
the header copy sees the geometry the alias just validated. A failure of this step is therefore
**downstream of the proof**: it refutes neither the rung nor the burst.

**What the code did.** `logs/20261213-120019-744Z.log`, attempt 2: `alias=aliased`, then
`Address: rejected · ... reason=cache bucket period unqualified`, then the run stops on "Safe
shot hit ... the run stops here". `LADDER_STOP_AFTER_HIT` was armed for the bench, where a hit
answers the question asked; on a full chain, it throws away the only geometry proof of the run.
And without that stop, the next attempt would have read the next `BURST_PAGE_SCHEDULE` entry, therefore
another burst, whereas the current burst had just aliased.

**The rule.** The loop separates the configuration index from the attempt and freezes it when a hit
did not qualify an address:

| what the attempt returned | configuration index | replay |
|---|---|---|
| `original`, `displaced`, or no address step | +1 | none |
| `aliased`, address qualified | +1 | none (promotion already ended the run) |
| `aliased`, address not qualified | **frozen** | `HIT_REPLAY_ATTEMPTS = 2`, then +1 |
| `aliased`, empty search (the address step did not run) | **frozen** | `HIT_REPLAY_ATTEMPTS = 2`, then +1; fix of 2026-12-14 (`searchBlind`, ALIAS-48): this case previously fell into the "rung proven" stop |

"Not qualified" is the promotion gate, `hasVerifiedAddressPlan`: plan, address read,
root identity and domain session. A found plan whose root identity was not read therefore
also triggers replay. The "empty search" line follows the same rule since the fix:
the `searchBlind` flag carries the case, gated on the post-sweep probe `aliased` and a clean entry.

The freeze covers all schedule entries per attempt: burst, floors, pin arm, marker,
trigger, warm-up. The `ATTEMPT STATE` line carries `replay=1/2` on both replays. A single quota
per run, otherwise a boot whose address step never qualifies would replay forever.

**What the corpus says about replay.** At fixed burst, one boot aliased five times in a row
(`logs/20261213-165407-335Z.log`, attempts 2 to 6, burst=1) and another four times then five
misses (`logs/20261213-170902-309Z.log`, same attempts). Replay is therefore possible, but
it is not an independent sample: the first hit already pointed a descriptor at the prime.

**Unknown.** The right count is not measured. Two is the floor requested by the operator; if
the address failure has a deterministic cause (bucket period), both replays will fail the same way
and cost two attempts.

---
## The burst is released before the address headers: geometry changes during the attempt (2026-12-13)

`ALIAS-46` · 2026-12-13 · corrected on 2026-12-13 (commit `caac26f`)

> **Corrected.** A successful alias now returns its class 2 pages at attempt cleanup (or
> promotion), not at the end of `installCacheAlias`. The address step therefore runs on the geometry
> the alias validated, and `bucket period` qualifies. The text below keeps the measurement and
> the mechanism that motivated the fix.

Before the fix, `installCacheAlias` returned its class 2 pages **before returning**
(`releaseClassPageBurst`, just before `return`), so that all exit paths returned them. But the address header copies
(`installAddressHeader`, bucket qualification and header write) run **after**, in discovery. The descriptor array was
therefore copied twice in two different geometries:

| phase | held class 2 pages | run under the array | distance `d` |
|---|---|---|---|
| alias copy | 1 (`B = Z − 2 = 1`) | 2 pages (`Z = 2`) | **`0x670`** |
| address headers | 0 (burst released) | 3 pages (`Z = 3`) | **`0x1670`** |

`MARKER_OFFSET` equals `shot.aim`, i.e. `0x670`, **frozen for the whole attempt**. During
discovery, the true distance is `0x1670`: the header write lands `0x1000` **below** the
array, and descriptor 0 never receives `00 80 02`. This is exactly what the instrumented reread shows:
payload bytes (therefore a write that took place near the target) and not the prime with zero delta.

**What changed relative to the runs that qualified**: before the burst, the alias itself fired at
`0x1670` on the natural 3-page geometry, and the headers saw the same. The burst introduced an `0x670` geometry that exists
**only during the window when the page is held**. The consistency between the alias and the headers was implicit; the burst broke it.

Two possible fixes:

1. **Hold the burst until the end of the attempt** (release in cleanup, like the freeze),
   so all copies see the same geometry. The cost is one page held longer;
   the `return` of `installCacheAlias` ceases to be the release point, so cleanup must
   own the list.
2. **Shift the marker for the address phase** (`+0x1000` when the burst is returned), which
   supposes knowing `Z` at that moment, something nothing reads.

The first is the only one that requires no oracle.

### Measured the same day: fix 1 makes the whole chain pass

`logs/session-hold-burst-20261213-120418.out`, boot in wide regime (`before-alias=0x1a8000`,
105 free blocks), class 2 page held until cleanup:

```text
CLASS PAGE: target=1 held=1 opened=1 released=0 charged=[0x1000]
Cache alias readback=aliased
CACHE PERIOD: qualified · read@0x28000=5000000000000000d046552801000000
Address: passed · candidates=1 · valid plans=5 · alias=passed · bucket period=passed · 0.5s
FSP root: verified · candidates=1 · PID=read · chunks=31 · reads=634787
USER STORAGE ACCESS VERIFIED
PID fields verified; User filesystem opened; root listing read(2 entries); restore=retained
CLASS PAGE: 1 held page(s) released after the promotion.
```

Qualification passes, the address is accepted, PID 1 promotion applies, user storage opens, and the held page is returned after promotion. `ALIAS-46` is therefore the cause
of `bucket period=failed`: holding the burst aligns the header geometry with that of the alias.

---
## The production chain stops at bucket period qualification (2026-12-13)

`ALIAS-45` · 2026-12-13 · measured (`logs/20261213-115146-375Z.log`, run `production-1`,
`BENCH_STOP_AFTER = "off"`, 53 s end to end), corrected by ALIAS-46 the same day: the
burst was released before the address headers, the read at `0x28000` was served with a
`0x1000` shift, and holding the burst until cleanup qualifies the bucket period

First run that goes to the end of the chain with the day's config (aim `0x670`, 4 guards, sweep).

```text
attempt=1  burst=0  →  original
attempt=2  burst=1  →  aliased          (cache alias installed, 7/7)
DISCOVERY ROUND: release=0/6 neighbor=extra0 delivered=0x200000 changed=7 candidates=5
6 candidates found across 6 rounds (changed links=8)
cache-period-prefix step 1/1 accepted after 1 waves · margin=1344/300µs · cache=0x8630
cache-period-zero   step 1/1 accepted after 1 waves · margin=953/300µs  · cache=0x4630
Memory address not ready for promotion: cache bucket period unqualified;
  missing=address read, root identity, identity targets, address plan, domain session
Address: rejected · candidates=0 · valid plans=5 · alias=passed · bucket period=failed
```

- **The alias and discovery work**: 2 attempts, hit at `burst=1`, 5 valid address
  plans found in 0.3 s.
- **A single check blocks promotion**: `qualifyCacheBucketPeriod` (`cache.mjs`), which installs
  the prefix `C2 80 02`, resets byte 0 to zero to bring the signed offset to `0x28000`, then rereads
  `0x28000` through the candidate and compares with the prime bytes. Both sub-copies are
  accepted with good margins, and the reread does not return the prime: the bucket period is
  declared unqualified.
- **It is not the pain of the run**: `Address: rejected` while `valid plans=5` and
  `alias=passed`. The verdict is carried by this single flag.

**It is not intermittent**: second fresh boot, second production run
(`logs/session-production-3-20261213-115851.out`), alias succeeded on attempt 2, 4 candidates,
4 valid plans, and the same `bucket period=failed`. Two out of two.

**The marker does follow the aim**, contrary to what the `Settings` line suggests:
`MARKER_OFFSET = Number.isSafeInteger(shot?.aim) ? shot.aim : 0x2340`. The Settings line prints
`offset=0x2340` because it is computed from `createFspIdentityConfig()` **without shot**, while
the real config of each attempt carries `0x670`. The `MARKER_OFFSET` comment gives the
rule: a hit requires `(marker - d)` multiple of the descriptor step `0x90` in `0x510`, so
`marker == d` falls on descriptor 0.

**Measured a third time** (`logs/session-production-4-20261213-120019.out`, instrumentation armed):

```text
CACHE PERIOD: refused · read@0x28000=42fcc888103f3622c44f8c08f1532342
                       · prime=5000000000000000d046552801000000 · prefix=ok · zero=ok
```

The reread returns bytes **of our payload** (the `0x42` path fill), not the file bytes, and not the prime. So the descriptor index is right: the read at `0x28000`
is indeed served by the aliased entry, with content shifted inside the block.

What the test mechanism supposes, and that holds arithmetically:

- the entry carries `offset = 0x1400000` (`00 00 40 01 00 00 00 00` little-endian);
- writing `C2 80 02` then `00` on its first three bytes gives `00 80 02` = **`0x28000`**;
- `0x28000 >> 14 = 10`, `10 % 10 = 0`: same descriptor index, next bucket. The read at
  `0x28000` must therefore be served by the same entry, at zero delta.

The returned content does not correspond to a zero delta on the aliased block. Two causes remain, and one
single reading separates them:

1. **the `offset` field is not at `+0`** in the descriptor: the three bytes and the NUL fall
   on another field, the entry keeps `0x1400000`, and the read at `0x28000` is served with a
   negative delta;
2. **the header write did not reach descriptor 0** despite `prefix=ok` / `zero=ok`
   (both waves are accepted, but acceptance covers the wave gates, not the written
   position).

The experiment that settles it: reread the 16 bytes **at the start of the aliased block** just after the two
writes. If `00 80 02` is there, the field is not at `+0` (cause 1); otherwise the header fell
elsewhere (cause 2).

---
## The seven copies reach the service and return the same CMIF result: the miss is downstream of the send (2026-12-10)

`ALIAS-41` · 2026-12-10 · measured (`logs/20261210-152928-004Z.log`, one attempt at f=0, seven copies)

- **The measurement**: `writes=e17:4f434653/2eec02`, then the six other endpoints (7, 6, 5, 4, 1, 0) the
  same way. The field reads the 16 bytes at `packet+0x10`, i.e. the SFCO magic and the CMIF result;
  the previous version read the HIPC pair, constant for every response and therefore mute. The rest of the
  run: `trig=0x0` on all seven, `parked=2/2`, `geometry=proven`, `charges=0x1680,0xc20`,
  `dose=page`, and `readback=original`.
- **What this closes**: the send path. The seven requests, of different lengths, arrive at the
  service and receive the same result; a lost send or an unrestored packet would have left a
  slot at `4f434653/7` (the request command word) or a nonzero transport. The defect is
  therefore in the write (where the copy lands); ALIAS-40 already cleared the read.
- **What this opens, derived and not measured**: the aim `0x340` supposes `k = 1` in
  `d = k·0x1000 + 0x600·j − 0xCC0`, therefore that the trigger class-42 slab occupies page `P`,
  the one the chain fills with 128 `cmd 400` objects. A page belongs to only one class, so
  `k ≥ 2`. The shot wrote one page too low, in our own page: hence `original` without a neighboring descriptor moved, therefore without `changed`.
- **Next**: `TRIGGER_AIM = 0x1340` (k = 2), one of the two distances measured on this build
  (`0x2340` equals k = 3). An `aliased` confirms k = 2; a `changed` names the neighbor block; a
  new `original` closes k = 2 and leaves k = 3.

---
## Reading `cmd 1009` between the two guard gates from JS breaks parking

`ALIAS-44` · 2026-12-10 · measured (`logs/20261210-194432-794Z.log`, `logs/20261210-194704-173Z.log`)

Two boots instrumented with one gate per guard and a `cmd 1009` read 500 µs after each signal: both waves return `guards=2/0`, `parked=0/2`, `done=g0:1,g1:1`, split `0x590,0x0` then `0x590,0xd0`. Before instrumentation, the 20:23 wave parked `parked=2/2`.

Cause: the two reads add ~1 ms between guard renames. The save mutex is held only per commit block; the second rename arrives in a hole between two blocks, the FS serves it instead of parking it, and its chunk pair leaves before the trigger.

Consequence: the guard chunk distribution cannot be measured from JS between the two guards. An adaptive aim based on measured state requires a branch **inside** the wave (native/Raw worker that reads and chooses), or pre-wave state construction (parked drainers); JS reading remains good for hindsight, never for decisions inside the window. Do not reintroduce this pattern.

## Two healthy waves with fan-out and the protected hole return 0/8 aliased, 0/8 changed (2026-12-10)

`ALIAS-43` · 2026-12-10 · measured (`logs/20261210-161824-237Z.log`, `logs/20261210-161913-827Z.log`)

- **The runs**: two full waves, `geometry=proven`, `parked=2/2`, `dose=page`, seven uniform copies
  (`4f434653/2eec02`), 8 open candidates (`delta=-0xbe40`, no page carved by
  fan-out). Verdict: `aliased=0/8`, `changed=0/8`, `readback=original`.
- **What this establishes**: the aim lands in **no** chunk of the victim span, and none
  is even moved. The protected hole (burst held during pressure, closed just before the fence)
  and healthy parking change nothing: it is neither parking, nor dose, nor chunk identity.
- **Two readings remain, indistinguishable by this run**: either the span is not at `P+0x1000` (the
  page), or the aim lands in `P` because `c ≠ 0xCC0` (the scratch chunk), and fan-out
  cannot see a landing outside the span. Sweeping `c` (aims `0xCD0`, `0x9A0`,
  `0x670`, `0x340`) is the only test that separates them, and it remains in the short path.

---
## The class 51 span makes 3 pages and 8 chunks, and fan-out covers eight (2026-12-10)

`ALIAS-42` · 2026-12-10 · derived (`0x5B10` of the front, logs of `20261210-*`; track B and console proof chunk 7)

- **The calculation**: the marginal delta of the open that carves the front is `0x5B10`. The light costs `0x1C60`,
  so the slab and its transients fit in `0x3EB0`. A 3-page slab (`0x3000`) leaves
  `0x0EB0` of transients, plausible; a 6-page slab (`0x6000`) exceeds the delta alone.
  The span therefore makes **3 pages, 8 chunks of `0x600`**, which track B already measured (chunk 7 alive).
- **Consequence for fan-out**: eight candidates suffice to cover the span. The 15 targets of the
  fork cover its own span (15 chunks) and overflow into the next one; on our build, 15
  candidates would make two spans. The fork opens its targets to fill the span *and* rereads them as
  candidates: the population is not a separate cost.
- **Correction of the `k` theory**: `k = 1` is not impossible because P would be class 2. The
  release frees P just before the guards, and the class 42 carve retakes it; it is the mechanism of the
  fork and ours (`release=0xfa0 apply=0xfa0`). The adjacency verdict confirms it on three
  crossings: the carved page is the release page. The premise that fails is the second one, the
  victim position, not the scratch page.

---
## The readback reads two slices of content storage, not hashes: the constant pair over 24 lines is expected, and the oracle has already said `aliased` 431 times (2026-12-10)

`ALIAS-40` · 2026-12-10 · measured (24 identical lines on 19 logs from `20261209-*` to `20261210-*`; corpus `20261130-*` to `20261202-*`)

- **The chain, exact**: the victim is a `cmd 200` object (content storage) opened on the arena domain,
  therefore read through the domain wire (`readDomainStorageHex`, `IStorage::Read` cmd 0 boxed), not through the session form.
  `measureStorageReadback` sends two 16-byte reads: offset `0` then offset `0x1400000`, each in a
  payload page (`readbackBufs`, `allocPage(0x100)`), and hexes the 16 bytes of the buffer. **Nothing is hashed**:
  `control` and `alias` are raw content, not fingerprints.
- **What the two constants are worth**: `control=5000000000000000d046552801000000` is the content at offset 0,
  `alias=61df639c95ac6da473d636d2c17b888d` the content at `0x1400000` (bucket `(0x1400000 >> 14) % 10 = 0`). The
  content storage measures `0x1288ba0f8` (GetSize, logs `GROOM`/`HEAP-MANIP`), so the alias offset is in the
  file and the read succeeds.
- **Why identical over 24 boots**: the content is read-only and the offsets are fixed. Without alias,
  the value read depends on neither boot, nor heap, nor wave, and `before` equals `after` to the character.
- **What a hit must return**: `5000000000000000d046552801000000` **at both offsets**, because the key forged
  without `valid` returns the offset 0 block (ALIAS-29, lines `Cache alias readback=aliased ·
  bytes=5000000000000000d046552801000000`). The oracle therefore discriminates: `logs/` carries 431 lines
  `readback=aliased` (2026-11-30 -> 12-02), including 10/10 consecutive (ALIAS-31, ALIAS-32) and 5/5 at aim `0x2340`
  (PLACE-09). The 24 `original` of the solver say "the copy did not reach entry 0", not "the instrument
  is blind".
- **Two instrumentation holes in `probe-solver`** (derived from code, to fix before concluding a miss):
  1. the two buffers are never primed before the read, whereas production does
     (`readSlotHex`: `GADGET_MEMSET(buffer, 0xA5, 16)`). A read that transfers 0 bytes with `result=0`
     therefore leaves the old value and reads `original`: the code does not distinguish "the cache says no" from
     "the read filled nothing";
  2. only one slot is read, so a `changed` off-prime is classified `corrupted` and stops the sweep, where
     production reads all ten slots and names `displaced` + the landing slot (`buildReadbackVerdict`). The cost
     of multi-slot is known (nine held `0x4000` blocks, ALIAS-22), and that is what moved the solver to a
     single slot.
- **Constraint not to break**: do not reread `0x1400000` between two shots. `captureReadbackBaselines` never primes
  slot 0 ("Slot 0 is not primed: it must keep the offset-0 block that the alias turns into the prime")
  and a failed probe read inserts its way at way 0 (`llm/archives/SHOT-PREDICTION-REPORT.md` §5.1). `runPlacementWave` reads
  only once before the wave, so the constraint holds today; a reread per attempt would break it.
- **Unknown**: the origin of the 16 bytes at offset 0. They read `{0x50, 0x1285546d0}` and `0x1285546d0` exceeds
  the storage size, so it is not an internal offset: content FS content or buffer manager residue
  is not settled. This does not change the verdict, only the interpretation of the bytes.
- **Falsifiable prediction**: on the first shot that reaches entry 0, the line `Triggering the copy` must carry
  `readback=aliased control=5000000000000000d046552801000000 alias=5000000000000000d046552801000000`, both
  offsets identical, never a third pattern. A `changed` whose alias is neither `5000…` nor `61df…` would prove
  that a neighbor descriptor moved, therefore an aim shifted by a multiple of `0x90`. The experiment that definitively separates "blind oracle" and "miss": replay the historical geometry (aim `0x2340`, production composition)
  on a victim read once before the wave; 5/5 `aliased` expected (PLACE-09).

---
## The victim is alive and the alias misses anyway: the single wall is the placement of nameVictim, confirmed by a healthy sweep under freeze (2026-12-09)

`ALIAS-39` · 2026-12-09 · measured

Log `logs/20261209-112158-603Z.log`, freeze from arrival: cross drain at 249 (the frozen hindsight
no longer subsidizes), cross mix at 74 (against silence), `victim=open`, full sweep f=6..0
(all attempts healthy: transports 0, parkings formed, clean fire gate)
and **`readback=original` on all nine**.

- **The victim is alive**: the pre-wave readback reads its bytes
  (`victim=5000...d0465528...`), and the post-wave reads `original`; the cache entry is
  intact and readable. The hypothesis "victim dead at read" (ALLOC-31) is falsified
  for this run.
- **Placement is the only remaining culprit**: the recycled victim of `nameVictim`
  occupies chunk 0 of the MIX front, a span carved above the burst span, pages too
  high, while the aim writes at the head of the released 6r run (`P+0x1000`). This is
  exactly the falsification of PLACE-19: "the recycled victim lands over there and the aim
  writes into the head of the released run, dead space".
- **The fix is carried in `probe-solver`** (2026-12-09, fill commit): Option 2
  of PLACE-19: 6r creates the run, a fill of lights reopens up to the first front that carves
  the head of the released run (the freshest buddy block), the victim retakes chunk 0 at
  `P+0x1000` by the LIFO. Corrective precision: `probe-loop.mjs` never landed in this
  tree (no branch carries it); the port was written directly into
  `probe-solver` on its own primitives (the `saturateSpanClass` classifier +
  the anchor + `nameVictim` recycling).
- **The operator objection on sufficiency**: the alias requires the AND of the conditions:
  full parking AND the right f AND the victim in place; the run miss is overdetermined by the
  broken placement, so neither parking nor f are evaluable alone. The run proved parking
  reachable (f=6: 5/5) and measured its race (WAVE-28); repairing placement finally makes the two
  other terms testable.

---

## The full pipeline holds end to end (first run without hang) and the healthy sweep f=6..0 reads original everywhere: the alias now depends only on the victim chain (2026-12-09)

`ALIAS-38` · 2026-12-09 · measured

Log `logs/20261209-102300-921Z.log`, mode A (cancel -> immediate send), `GROOM_TAIL_PAGES`
324, freeze and gate disarmed.

- **The first complete run in probe history**: entry front at 111, late mix crossed
  at 97 (`victim=open`; the +18 of the tail covered this boot, yesterday the needs 77-87 died at
  the floor), 6r `back=0x22060`, wave armed, **full sweep f=6..0**: nine attempts,
  healthy transports everywhere (`trig=0x0` x7, `w1/wN/send=0x0`, `acct` ok), doses parked on
  several compositions (4/4 at f=4, 3/3 at f=2, 2/2 at f=0), fire gate having cleanly refused
  the first composition, then `7 wave release`, full cleanup, `Executed successfully`.
  The sweep hang is **intermittent** (A2 died at f=3 the same day, this one finished its
  nine), not systemic.
- **`readback=original` on all nine f**: the hypothesis space of the class 42 free list
  is covered with mechanically healthy waves, and the victim never aliased. The
  verdict `f is too high` on each parked miss is the plan convention ("the free list was
  shorter than f supposed"), not a diagnostic.
- The second run of the day (`logs/20261209-102147-261Z.log`) floor-stopped its mix at 106 lights
  without a front: the backflow varies per boot, the 324 tail covered one boot out of two.

Consequence for the next agent: funding (ALLOC-36), drain, victim,
wave and sweep are mechanically acquired. The remaining wall is exclusively the question of the
**victim**: alive at read (ALLOC-31) and/or placed where the aim writes (the chain
fill -> front -> chunk of PLACE-19, not measured). Each winning boot of the lottery now produces
a full verdict; the next instrument must look at the victim itself
(readback of its cache before the wave, verification of its array placement) rather than
adding tickets.

---

## The alias does not land in any readable array

`ALIAS-37` · 2026-12-04 · measured

Bench B (`logs/20261204-155522-063Z.log`): two held drains, no dead chunk, canary intact, readback `original`
3/3, `DRAIN DIFFERENTIAL: identical` on the three arms. With a dead chunk (held bench, bench A) as without,
the 18-byte header touches no entry served by a JS array.

Consequence: "memory not owned" (free chunks, transient wave buffers) is the only hypothesis
left. An in-payload positive control is impossible by construction; the constructive lever is to sweep the aim with
held drains in readback, and the prediction requires the S2 FS binary.

Method corollary: the validity of a bench is judged on the control, not on the counters. This boot started at
`state=0x4000` with a `-4p` carve, values judged out of reference an hour earlier, and its control aliased.

## (merged) The byte-level differential closes the window hole

`ALIAS-36` · 2026-12-04 · measured · merged into ALIAS-35

The differential (64-bit digest, drain-1 against drain-2 then candidate against drain-1) returns `identical` on the three
arms: no readable entry was rewritten, wherever its header sits. The instrument, the response map and the
held measurement live in ALIAS-35.

## Two held drains move the alias deterministically, without dirtying anything

`ALIAS-35` · 2026-12-04 · measured · merged ALIAS-36

Mode `held`, `DRAIN_OPENS_SCHEDULE=[1,3,3,3]` (`logs/20261204-152046-484Z.log`): 3/3 `original · miss=total ·
slots=9/9 intact`, and the byte-level differential (64-bit digest, drain-1 against drain-2, candidate against drain-1)
returns `identical` on the three arms. No readable entry is rewritten, neither by the drains nor by the copy.

Bench response map: 0 load = correct, 1 load = canary collision, 2 held = clean displacement, 6-7 held =
collision. Run 125440 was a collision because it held 7 objects (~49 KiB), not because it held.

Consequence: this bench validates a future fix. A correction that turns these arms `aliased` is proven here before
being shipped, and the signature of failing user boots (empty miss, canary intact) reproduces on demand.

## The canary holds the pin window, the bottleneck is too short to replace it

`ALIAS-34` · 2026-12-02 · measured

Measured on `logs/20261202-152330-519Z.log`: `window: canary=contained (start+701µs, slack+1185µs)` and
`bottleneck=not-contained (slack -5355µs)`. The pin finishes 5.3 ms after the 64 KiB read: it is the long path
lookup that opens a window of several milliseconds, not the read. Shortening the canary path therefore cannot
serve as a pin window.

Arithmetic to keep for all placement: `d = 0x2340` with pin, `0x810` without, and `0x2340 = 0x1B30 + 0x810`. The
array is glued to the end of the pin, which makes `d` stable to the byte. `0x810 = 0x310` (chunk `0x330` residue)
`+ 0x500` (no identified class): it is this `0x500` jump that grooming must make reproducible, not
the targeted offset.

## An alias miss touches no primed descriptor

`ALIAS-33` · 2026-12-02 · measured

`tools/analyse-runs.mjs` on the 40 direct-mode logs, 94 attempts: 64 `aliased`, 13 `original`,
**0 `displaced`**, 17 without readback. No `displaced` either on the 138 readbacks since 2026-11-30. The thirteen
failures show `slots=9/9 intact`: the 18-byte header reaches no primed descriptor. A `0x90` shift
would have returned `displaced`.

Rate 83.1 %, but **75.0 % on the first attempt of a launch against 87.8 % afterward**: part of the misses comes
from a cold heap, not from `d`.

Consequence: `original` does not mean "this candidate is wrong". The correction branch `d = candidate - 0x90k`
never had an occurrence to validate itself. One must make placement reproducible or tolerate several offsets
in the same primed attempt, not sweep `d`.

Logging added for this: `miss=hit|total|band|state` on the readback line, `miss=`, `pinCost=`, `group=`
in `ATTEMPT STATE:`, one `OPEN:` line per opening with `c3`, `c5` and `pages`.

## The alias key must be aligned to the 0x4000 block

`ALIAS-32` · 2026-12-01 · measured

Three runs (`logs/20261201-210530-603Z.log`, `211154-595Z`, `211903-893Z`): the lookup compares a read offset
aligned to the 16 KiB block, not the raw offset. A key whose tail is not zero never hits.

- tail `0x3E00`: four steps out of five rejected by path validation (byte `0xBE` is invalid alone in
  UTF-8), the fifth writes only a NUL, readback `original`.
- tail `0x200`: five steps out of five accepted (`trigger=0x2eec02`), readback `original`, two attempts.
- tail `0x0`: `aliased` ten times out of ten, six steps instead of seven.

The heap before the alias is identical in the three (`counter5=0x39a900`, delta `-0x6cc0`), so the array did not
move: it is not a missed landing.

Decision: offset frozen at `0x1400000`, seven steps. `helpers/alias-header.mjs` counts zeros in waves and refuses a
header that does not survive path validation (`header-not-path-safe`).

## The blocker is bucket qualification, plus the alias

`ALIAS-31` · 2026-12-01 · measured

`logs/20261201-211903-893Z.log`: ten attempts, ten `aliased`. The window is fertile (`caps=1`, `ptrs=10`,
`blockPtrs=4`), the release search returns 1 to 10 candidates and 1 to 5 valid plans, then
`qualifyCacheBucketPeriod` fails each time. `cache-period-prefix` and `cache-period-zero` pass their gates but
burn two waves per attempt and the verdict remains "unqualified".

The next lever is there, not in alias placement.

## The cache floor was the sole cause of `pre-release` rejections

`ALIAS-30` · 2026-12-01 · measured

Six runs of 2026-12-01. With `CACHE_FLOOR_SCHEDULE = [[0x600, 0x600]]`, churn equals `0x690` and **forty-two
waves in a row are accepted**, seven steps, zero rejection. Two runs reach promotion in one attempt and
fifteen waves.

The old reading ("`pre-release` is a pressure control, a rejection means the window produced nothing") is
a threshold artifact. The waves that produce almost nothing are the ones that alias.

Consequence: do not put pressure back, neither via the floor nor via extra warm-up waves. It
serves no purpose and costs irreversible `counter3`.

## The readback reads the ten slots and always answers slot 0

`ALIAS-29` · 2026-12-01 · measured

`ALIAS_READBACK_SLOTS = 10` is in production. It previously returned as soon as slot 0 confirmed the alias, so the
summary `slots=N/M intact` never appeared on a successful attempt.

Thirteen aliases on nineteen attempts, after hard reboot therefore on fresh states: `slots=9/9 intact` each time, the
content read is byte-identical (`5000000000000000d046552801000000`), and the verdict is `aliased` everywhere. The copy
touches only slot 0, so `k = 0` and `MARKER_OFFSET = 0x2340` is validated in production. A dirtied array cannot
make promotion fail.

`nextMarkerOffset` (`src/core/helpers/util.mjs`) applies the `slot × 0x90` correction but is called nowhere:
dead code with its host test.

## Discovery is blind by coverage, not by eviction

`ALIAS-28` · 2026-12-01 · measured

Search yield varies without discontinuity on an identical configuration: 0, 1, 4, 4 then 17 changed links
over six rounds. Descriptor eviction would be binary; such a continuum describes coverage,
the alias covering a `0x4000` block whose captured range depends on the attempt address.

A probe rereads slot 0 after the copy, after opening the seven storages and after capturing the 2 MiB
(`probeAliasSlotZero`, `src/core.js`): `aliased` three times on the two runs that printed the line. Neither the
openings nor the capture erase the descriptor. The case that would truly discriminate, a blind run, was eventually observed, on 2026-12-06 then 2026-12-14: see `ALIAS-48`, which confirms the coverage reading.

## The array pre-filter rejects the alias array itself

`ALIAS-27` · 2026-12-01 · measured

`hasInvalidNativeRetainedArrayHeader` (`src/core/helpers/scan.mjs`) is the first test of an array candidate, before the
tail guard. It requires six fields identical to the plan: `+0x00` and `+0x08` equal to `addressPlan.bytes[0..16]`, then
`+0x10`, `+0x18`, `+0x20`, `+0x28` at zero. Yet the copy rewrites the slot 0 key of the array it reaches, so that
array can no longer resemble the plan: plan `81c2050103220101` against `248d8000` on `owner[0]`, rejected.

This array is at `0x1e81539e00`, exactly the address the owner designates in `+0x48`, and it appears nowhere in
the rejection log.

Consequence: three runs out of six lost a valid alias because no candidate array survived the pre-filter, and
promotion fell back on an old array with a virgin slot 0. Fix: owners already give their array address in `+0x48`, it is enough to read `0x5A0` at each owner address and apply `isSafeCacheTailOrCleanEntries`
directly. Reserve: it is not known whether the tail guard would have accepted; the diagnostic reads only `0x120` bytes per
owner.

## `pre-release` measures window churn, not group retention

`ALIAS-26` · 2026-12-01 · corrected · merged ALIAS-08

`counter5` is **free** space: `openReservationGroup` requires `before[5] - held[5] === 0x2FF0`, so the counter
drops when memory is consumed. `preReleaseUsed = held - pre` measures what the wave consumes **in addition** to the
held group; it is not "the release returns nothing".

Churn is quantified in `0x4000` pages: `0x690` = zero pages, `0x4690` = one, `0x8670` = two. The threshold `0x2600`
falls in the hole and separates two regimes. Measured on copy waves: 21 accepted out of 21 starting from a fresh
page, 0 out of 23 at zero pages (run 191812); rate per run 87 %, 56 %, 48 %, 30 %. The predictor is this rate, not
`state=` (`0xa0000` at 87 % against `0x4000` at 30 %), and `HEAP_STATE_WARN_ABOVE` was removed for this reason.

Refutation of the final sentence of the old entry: lowering the threshold does not accept waves without allocation, it
accepts the ones that alias (ALIAS-30). See also `llm/archives/HEAP-ADAPTIVITY.md`.

## The marker cannot exceed 0x27EE with this geometry

`ALIAS-25` · 2026-12-01 · hypothesis

A copy step writes the 18-byte prefix at `MARKER_OFFSET`, so the path buffer must cover `MARKER_OFFSET + 18`.
Its maximum size is `SLOT_SIZE × (fragmentBufs.length + 1)`, i.e. `0x800 × 5 = 0x2800` with four fragments: the
marker cap is `0x27EE`, and `0x2340` keeps `0x4AE` of margin.

An upward shift by a whole pin allocation (`0x3E80`) is not expressible: `configurePayload` refuses it
with `marker-out-of-range` before the first wave. Reaching it would require more fragment buffers, therefore more
worker roles and another layout of the race.

Consequence: a sweep can search the marker only in `[4, 0x27EE]`. Above that, one must change the payload
geometry or prove that the shift is downward.

## A probe at offset 0 after the first copy step cannot discriminate

`ALIAS-24` · 2026-12-01 · derived

Reasoning from the code, not a measurement. The prefix written at `MARKER_OFFSET` is the offset field/length field
pair (`0x1400000`, then `0x41…41`), followed by the dirty flag. `nulWrites` imposes the order 17 -> 7 -> 6 -> 5 -> 4 -> 1 -> 0, so the
offset field is correct only after the seventh step; after the first it equals `0x4242424201404242`, and a read at
offset 0 starts from the backing storage and returns the same bytes as `primeHex`.

The probe therefore concludes "miss" whatever the offset. Do not rebuild this comparator: the only reliable verdict
remains the readback at `ALIAS_OFFSET` after the seven steps.

## (merged) In direct alias mode, the pin costs exactly 0x1B30 of free heap

`ALIAS-23` · 2026-12-01 · measured · merged into ALIAS-16

The `0x1B30` is a free-heap counter delta, not a chunk size, and the derivation `MARKER_OFFSET -
PINNING_ALLOCATION_BYTES = 0x0810` lives in ALIAS-16. Original measurement: `counter5` just before the alias equals
`0x39c430` in direct against `0x39a900` in canary (`logs/20261130-160414-777Z.log` against
`logs/20261130-132114-183Z.log`), i.e. a `0x1B30` gap, identical on the seven attempts.

## Prefix displacement requires pre-priming the descriptors

`ALIAS-22` · 2026-12-01 · measured

The 18-byte prefix rewrites the descriptor key (`+0x00`, `+0x08`, `+0x10`) and leaves the block pointer
`+0x20` intact. The prime comes from the block read at offset 0, therefore from descriptor 0 alone: on a descriptor `k`, a
read at `ALIAS_OFFSET + 0x4000k` returns `base_k + 0x4000k`, never the prime, unless the blocks are allocated in descending
order.

A slot never read has `base = 0`, and the rewritten key covers `R_k` by its size `0x4141…`: a raw read
dereferences `0 + 0x4000k` in `fsp-srv`, which aborts the FS module instead of raising a JS exception. Under the
"key compared to bucket" model, it is a miss and the read says nothing. The 90 readbacks of the logs (39 `aliased`,
51 `original`, zero `unexpected`) are compatible with both models.

Consequence: `captureReadbackBaselines` reads `R_1`…`R_9` before the copy, the readback compares each slot to its
baseline, and a hit gives `displaced` + slot `k`, therefore `d = markerOffset - 0x90k`. Cost: nine `0x4000`
blocks held before the copy, which can shift `d`; the first attempt measures it, the `-0x90k` correction repairs it.
The K=142 groom is disabled (`GROOM_FILL_BLOCKS = 0`), four runs measuring a net delta of `-0x14000` then an exact
return.

## The canary does not discriminate the offset; the readback does

`ALIAS-21` · 2026-11-30 · measured · merged ALIAS-20

Three runs, hints `0x2340` and `0x2100`: 2/5 qualified flips in both cases. The overflow fills the CacheEntry zone
with `0x2F` (`/`) whatever the `selectedDir` offset; any non-trivial byte at the type field position
triggers the flip. At `0x2100` the full pipeline installs its seven field copies but the readback returns the baseline:
the copies write in the wrong place.

Content read does not see the flip either: 80 waves with two paired reads, all `same`, including
the 13 waves whose canary flipped to directory. A data read consumes the offset and length, the
flip changes the type field.

Consequence: do not reimplement a canary at offset 0, and do not discover the offset through the canary.
`inspectCandidateCacheAlias` (`helpers/cache.mjs`) is the reliable discriminator. `logs/20261130-124142-713Z.log`.

## (merged) Content read does not see the canary flip

`ALIAS-20` · 2026-11-30 · measured · merged into ALIAS-21

80 waves with two paired reads, all `same`, including the 13 waves whose canary flipped to directory:
the data read consumes the offset and length, the flip changes the type field. The consequence is in ALIAS-21.

## (merged) In direct mode, no offset in [0x0800, 0x27C0] produces the alias

`ALIAS-19` · 2026-11-30 · measured · merged into ALIAS-17

Twelve distinct offsets on fourteen attempts (`logs/20261130-160414-777Z.log`, `161923-127Z`): `0x0800`, `0x0810`,
`0x0820`, `0x0E00`, `0x0ED0`, `0x15A0`, `0x1C70`, `0x2320`, `0x2330`, `0x2340`, `0x2350`, `0x2360`, `0x27C0`.
Everywhere 7/7 steps, normal gates, readback `original`, canary hint included. The direct heap is byte-identical on
the fourteen (`counter5=0x3a15c0` at start, `0x39c430` before the alias, `delta=-0x5190`): the offset was not the
variable. The cause is allocation order, see ALIAS-17.

## (merged) The cross-read clears the offset and handle, not the allocation order

`ALIAS-18` · 2026-11-30 · measured · merged into ALIAS-17

Seven offsets from `0x0800` to `0x27C0`, seven times 7/7 steps, and the cross-read on `storageHandle` returns `unchanged` everywhere
(`logs/20261130-163043-597Z.log`): the write touches neither entry, at any offset. Searching for one
more offset makes no sense. What the cross-read does not clear is the allocation order, treated in ALIAS-17.

## The allocation order was the cause, not the offset

`ALIAS-17` · 2026-11-30 · measured

In canary mode, the pin exists and is qualified **before** the candidate opening, so the candidate entry is allocated
after it. In direct mode, `prepareCandidatePhase` opened the candidate first and the first copy wave created
the pin afterward; priming the pin just before the copies fixes nothing, it is the opening that fixes the order.

`logs/20261130-173006-798Z.log`, with a pin phase placed before the opening: `0x2340` gives `aliased` on the
first attempt, `counter5` just before the alias returns to `0x39a900` (canary path value) against `0x39c430`
when the pin did not yet exist. The six other offsets of the ladder remain `original`.

Consequence: in direct mode, create and qualify the pin before opening the candidate. Qualification takes 2 to 3
waves; `MAX_PIN_WAVES` was raised to 5 after a failure at 3. A pin failure consumes a tap and displays
`blocked-pin-not-qualified`, without advancing the ladder.

## The ladder is derived from MARKER_OFFSET and the pin cost

`ALIAS-16` · 2026-11-30 · corrected · merged ALIAS-23

`MARKER_OFFSET_ONE_PIN_DOWN = MARKER_OFFSET - PINNING_ALLOCATION_BYTES = 0x2340 - 0x1B30 = 0x0810`, computed and not
typed. The literal version gave `0x0E00`, i.e. `0x5F0` too high, and cost fourteen hardware attempts.
`tools/test-marker-offset.mjs` now refuses a table that does not contain the derived candidate and its two alignment
neighbors.

`0x1B30` is a counter delta, not a chunk size: the pin is above the class threshold (`0xBF0`), so it
reserves two pages, i.e. `0x2000` of address space, and `PINNING_ALLOCATION_BYTES` equals 6960.

The log carries `Pin: waves=N · qualified=yes · cost=6960B (expected 6960) · window: start+Xµs, slack+Yµs`. The cost is
the dominant term of the offset and `pin-cost` refuses a pin that deviates from it before any copy. Measurement of 2026-11-30 in
direct+pin: 14.6 waves per attempt against 21.5 for the canary.

## The alias in direct mode is not reproducible from one launch to the next

`ALIAS-15` · 2026-11-30 · measured

Two runs, same offset `0x2340`, same `counter5` (`0x3a15c0` at start, `0x39a900` before the alias, `delta=-0x6CC0`),
same pin cost: `logs/20261130-173006-798Z.log` gives `aliased`, `175104-427Z` gives `original` on the seven offsets
with `unchanged` at cross-read.

Another counter differs: baseline `counter3` equals `0x4000` in the run that aliases and `0x98000` in the other.
`counter5` is a volume and does not characterize the heap state. The cross-read `unchanged` shows that the write
touched neither entry, not that it touched the wrong one.

Protocol that settles it: three attempts at the same offset in the same launch (`MARKER_OFFSET_SWEEP =
[MARKER_OFFSET]`, `SWEEP_TAPS_PER_OFFSET = 3`) with `counter3` read each time.

## Direct costs ten times more per successful alias

`ALIAS-14` · 2026-11-30 · measured

Three runs of 2026-11-30: canary 4/4 in 86 waves, i.e. 21.5 waves per alias; direct+pin 1/8 then 0/7, i.e. 220
waves for a single alias. When it works, direct costs less per attempt (17 against 21 waves).

Consequence: the canary remains the production path. With `SWEEP_TAPS_PER_OFFSET = 3`, a ladder of seven candidates
would require 21 attempts, that is not an optimization.

## (merged) What the logs cannot say: the return code of the copied path

`ALIAS-13` · 2026-11-30 · measured · merged into ALIAS-12

The decisive fact, `triggerCanonical`, was not logged: the wave gates judge the wave surroundings, not the
copy result, so a run where every path would have been refused displayed seven accepted steps. It is now
`· trigger=0x…` on each accepted step, and the answer is in ALIAS-12.

## The FS did not refuse the copies: the return is nominal

`ALIAS-12` · 2026-11-30 · measured · merged ALIAS-13

`logs/20261130-180044-150Z.log`, three attempts at `0x2340` with three taps: 21 steps accepted out of 21, all
carrying `trigger=0x2eec02`. Now `abortControlCanonical` equals `cmifReply(setupPkt).result & 0x3FFFFF`, i.e. `0x2eec02`
at setup: the path copy was emitted and aborted as expected. The hypothesis "the FS refused silently" is
ruled out; the write took place, but reaches neither entry (cross-read `unchanged`).

The state is sticky: `counter3=0x98000` on the 18:51 run as on the 19:00 one, whereas the run that aliased
was at `0x4000`. A game relaunch changes nothing, only a hard reboot resets `fsp-srv`. This state does not prevent
the canary (4/4 at `counter3=0xB0000`): what differs is what the path spends before the copies, 7 to 12 waves of
campaign against 2 to 3 of pin. Hence `DIRECT_WARMUP_WAVES = 6`.

## Warm-up was the mechanism, not the canary gate

`ALIAS-11` · 2026-11-30 · measured

`logs/20261130-180616-062Z.log`: three attempts at `0x2340`, pin qualified then six warm-up waves, **3/3
`aliased`** at `counter3=0x94000` then `0x8c000`, the regime where the two previous runs failed (`0x98000`).

The canary path did not bring a timing check, it shaped the heap. Its 7 to 12 campaign waves are
the placement condition, not a cost to optimize.

| path | waves per attempt | alias |
|---|---|---|
| canary (campaign) | 21.5 | 4/4 |
| direct without warm-up | 14.3 | 0/3 |
| direct + 6 waves | 23.0 | 3/3 |

Direct mode is therefore not cheaper: it trades a campaign with gates for a fixed warm-up, and it buys
a different failure profile. Pin qualification required 2, 2 then 4 waves, which justifies `MAX_PIN_WAVES = 5`.

## The copy plan does not lose its waves to time

`ALIAS-10` · 2026-11-30 · measured

Histogram per step over the 21 steps of the run: nine rejections, all `pre-release`, none `margin`, `paths` nor `pin-*`.
Margins are 981 to 1630 µs for a threshold of 300, i.e. three to five times the threshold. The copy plan therefore does not lose
its waves to time, but to an allocation state; the response barrier (T47 P2) is not the lever.

Refutation of the old corollary ("a `pre-release` rejection is a pressure control, trying to remove the rejections
breaks the mechanism"): waves at `0x690` alias, see ALIAS-30 and STATE-19. The target is the fewest waves,
not a rejection rate.

## A prefix at g lands on descriptor k if g = d + 0x90k

`ALIAS-09` · 2026-11-30 · corrected

Actual structure (T59, S2 reference qualified on console): an array of ten `0x90` descriptors (`0x5A0`), indexed
by `(offset >> 14) % 10`, and the lookup compares a range (`base + readOffset - offset`), not an exact key. A
prefix written at `g` lands on descriptor `k` only if `g = d + 0x90k`.

The readback read only `ALIAS_OFFSET`, therefore always slot 0: a landing on slots 1 to 9 was counted
`original` and the information was thrown away. Reading `R_k = ALIAS_OFFSET + 0x4000k` makes the hit visible and gives `d = g - 0x90k`.
`ALIAS_OFFSET_BUCKET_BYTES = 0x28000` does not change slot (`0x28000 >> 14` equals 10, `10 % 10 == 0`): this knob tests
range coverage, not the link between heap position and bucket index.

Corrected on 2026-12-01: the readback reads all ten slots (ALIAS-29). `d` is additive, `0x310` (buffer) + `0x500`
(unknown) + `0x1B30` (pin) = `0x2340`, and `0x810` without pin. The `0x500` remains unidentified.

## (merged) Fix: `preReleaseUsed` measures window churn

`ALIAS-08` · 2026-11-30 · measured · merged into ALIAS-26

The semantic reading, quantification in pages and rate predictor live in ALIAS-26. The detail that
appears only there: all accepted waves of run 190144 have at least one page (7/8) and all rejected waves of
run 191059 have zero (7/23), which makes the rate of waves that allocate a page the real grooming target.

## Direct mode passes 3/3 without campaign

`ALIAS-07` · 2026-11-30 · measured

`logs/20261130-191812-584Z.log`, direct + pin + six warm-up waves, stop after alias: **3/3
`alias-confirmed`** on three taps at the same offset, 23.3 waves per attempt. Perfect match between the measurement
and the gate over the 44 copy waves: 21 accepted out of 21 starting from a fresh page, 0 out of 23 at zero pages.

The page rate is a property of the copy waves, campaign or not: 88 %, 56 % and 30 % in canary, 48 % in direct
with 78 % during warm-up. It takes about two waves per step in both modes.

Refutation: the "one page model" described only the gate, waves at `0x690` alias too (STATE-19,
ALIAS-30). Run instrumentation bug: a pin wave was logged `gate=shape` while it was qualified; a pin wave always fails
`pre-release` by construction, and its verdict is
`pinFirstWaveQualified`.

## Capture window: one score, zero IPC, zero decision

`ALIAS-06` · 2026-11-30 · measured

`scoreCaptureWindow` (`src/core/steps/discovery.mjs`) walks the buffer of `captureReleaseBaseline` already in memory and
counts values that betray `fsp-srv` structures based on the owner model: block size `0x4000` at
`+0x28`, table `0x5A0` at `+0x50`, aligned pointers in `[2^32, 2^39)`. Settings `WINDOW_SCORE_BYTES = 0x40000` and
`WINDOW_SCORE_STRIDE = 0x10`, i.e. 32,000 samples instead of 262,000.

Nothing reads this score: it is in `verboseLog`, and a false positive would cost a whole attempt whereas a
sterile discovery represents only one attempt out of four. It is the only measurement that would make the `+0x20` block placement
comparable between two runs, which neither `counter5` nor `counter3` can do.

## (merged) First window score reference

`ALIAS-05` · 2026-11-30 · measured · merged into ALIAS-04

`logs/20261130-200354-340Z.log`, PID 1 on the first attempt: `ptrs=261`, `caps=2`, `tables=0`, a half-wrong
prediction, and 13 changed links over six rounds, the most fertile measured. See ALIAS-04 for the full measurement and
ALIAS-01 for the conclusion.

## The window does not contain the cache descriptors

`ALIAS-04` · 2026-11-30 · measured · merged ALIAS-05

Score over the full 2 MiB (`logs/20261130-201201-115Z.log`): `caps=0`, `tables=0`, `ptrs=316`, on a fertile discovery
(PID 1 on the first attempt). The descriptor geometry derived from T59 is not in what the alias reads:
the read follows the block pointed to by `+0x20` then spills onto the heap, it does not walk the bucket tables.

Pointer density is concentrated at the head: **1.70 %** of canonical values in the first 256 KiB against
**0.24 %** overall, seven times more. The head sample was the right choice and `WINDOW_SCORE_BYTES` stays at
`0x40000`. First reference (`200354-340Z`): `ptrs=261`, `caps=2`, `tables=0`, the prediction was half wrong.

Reliability context at that date: 4 then 5 launches out of 4 and 5 reaching PID 1, including three on the first attempt.

## The window gate rejects before the field gate

`ALIAS-03` · 2026-11-30 · corrective

The first A/B of the floor was **inert**, and the log said so: `rejects: window=5, cache=0` on each unresolved
step. `checkWindow` (`wave.mjs`) tests `WINDOW_MINIMUM_CACHE_HELD` (`0x2600`) and feeds `result.window`;
copy acceptance requires `wResult.window` **before** comparing `preReleaseUsed` to `FIELD_MINIMUM_CACHE_HELD`
(`0x2810`). Lowering the field floor alone therefore changed no decision.

Fix: `CACHE_FLOOR_SCHEDULE` carries pairs `[window floor, field floor]`, resolved by
`resolveCacheFloors` (pure, exported from `config.mjs`, tested by `tools/test-cache-floor.mjs`), and the two constants
are assigned on the attempt config. The low arm uses `0x600` and not `0`, to accept waves at
`0x690` while refusing a probe that saw nothing.

Two review points not retained: comparing two boots is noisier than intra-launch alternation (inter-launch drift
of 1168 blocks against 142), and the non-idempotent helper became pure, with fallbacks as argument.

## The poison false positive in `alias.mjs` engages the dirty state

`ALIAS-02` · unknown date · unqualified

`alias.mjs` fills `controlBuf` with `0xA5` then reads 16 bytes of content storage at offset 0, but never checks
the poison: the only guard is `controlRead.error === 0`. An undelivered read leaves `a5a5a5a5…`, which passes for
data, and `offsetsDistinct` compares two offsets and not two poisons.

This is not cosmetic: a false positive authorizes the alias step to continue on a baseline that proves nothing, and it
is the copy waves that mark the entry dirty. Entering the dirty state without a proven alias is the worst case of
`BRICK_RISKS` §3, the danger without the benefit. `roleHandles[1]` is the same `storageHandle`: poisoning
`bottleneckRecv` obtains this delivery check on each wave, at zero cost.

Method reminder: do not classify `checkWindow` conditions as "diagnostic" a priori. `pinHandle` and
`pinFirstWaveQualified` propagate up to `core.js` and serve as heap anchors for the following steps; count rejections
first, sort afterward.

## The window score does not discriminate

`ALIAS-01` · unknown date · measured

Three fertile windows, three very different densities: `ptrs=261` (`200354`), `316` (`201201`) and `6`
(`203328`), all leading to PID 1. A factor of four between two windows that alias.

There is therefore no usable density threshold, and the score remains an observation line without a decision. The window
control track is closed: it would have no stable reference.
