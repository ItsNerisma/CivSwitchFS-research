# Solution for deterministic grooming, regardless of boot state

> **Banner 2026-12-14: synthesis of 2026-12-10, superseded on three points.** "The wall is the wave" is displaced by PLACE-33/44 (the wall is the distribution of Z, swept by burst); the freeze does not change the stock window (ALLOC-74: front = cursor event) but it changes arrival placement (PLACE-43, armed in production); the in-band release is resolved (WAVE-39). Read as the 12-10 state.

Analysis of 2026-12-10, off console. Operator objective: cross all the RE done so far
(findings, so1anum fork, allocator report, wave mechanics) and find a solution that makes the
grooming phase work 100 % of the time, regardless of state. No code is modified; this document
is the deliverable.

Crossed sources: `findings/` (ALLOC, WAVE, ALIAS, PLACE, STATE, PROMO, PLAT),
`NS2JB-DETERMINISTIC-ANALYSIS.md`, `GROOMING-RACE-RESEARCH.md`,
`ACQUISITION-LOOP-PLAN.md`, `EARLY-VICTIM-REDESIGN.md`, `RUNS-ANALYSIS-GLM.md`,
`GROOM-INVALIDATION-SPEC.md`, `HEAP-GROOMING-ANALYSIS-LUNA.md`, and the current code
(`examples/probe-solver.mjs`, `src/core/wave/orchestration.js`, `src/core/threads.js`).

---

## 0. The one-page answer

The current wall is neither boot state nor placement: it is the wave itself (WAVE-24/27/28,
seated 1 time out of 8). And the deep reason is structural: **our wave carries three
intertwined jobs** (cover `f`, release P, win the copy race), **driven by a JS decision that
costs milliseconds in a race played in hundreds of microseconds.**

The fork does not win this race: it removes it. Its wave does three things ours does not:

1. coverage of `f` is set **before** the wave (construction + census), not inside it;
2. the dose gate decides **in the trigger worker**, in microseconds, and cancels without a
   branch (`memcpy(input, zero, decision)`);
3. it **replays**: 24 waves per field, 10 Stage 2 attempts per boot, each failure leaving a
   clean state (proven rollback).

The solution to "100 % regardless of state" is therefore not a mechanism, it is a five-pillar
architecture, two of which are already graduated:

```mermaid
graph TB
    A["Pillar A: Normalize the state<br/>protocol + options + admission<br/>(zero code, measured)"] --> C
    B["Pillar B: Heal in-run<br/>rolling loop + deep retry + take loop<br/>(GRADUATED)"] --> C
    C["Pillar C: Build by invariants<br/>hold pays the lake, recycling, multi-anchor<br/>(GRADUATED)"] --> D
    D["Pillar D: Undo the wave<br/>f outside window + fork composition<br/>+ native dose gate"] --> E
    E["Pillar E: Retry economics<br/>every attempt safe and informative,<br/>clean state, root-caused crash"]
```

Honest definition of "100 %": (1) no state breaks the chain, achieved, the day's most hostile
boot ran the entire chain after three retry cycles (ALLOC-59); (2) every attempt is safe (the
gate cancels instead of shooting blind); (3) convergence by retry is economically guaranteed
(N attempts × measured probability, with measured clean rollback). The fork itself works this
way: ~20 % per fresh boot on its own host, and it replays. The only risk that breaks this
economics on our side is the ~1/10 crash at wave launch (ALLOC-58). It must be root-caused
first.

---

## 1. Current state: what is already resolved

The most important point of the cross-check: **the chain is graduated end to end**. Run 165849
(ALLOC-56) then runs 180044/194035 (ALLOC-58/59) traversed it entirely: hold, boundary,
multi-anchor, recycling YES (`delta=0x140`), wave armed and fired, trigger launched, dose
in-band, shot fired. The final miss is the wave, not the upstream.

| Link | Status | Evidence |
|---|---|---|
| State lottery (crossing 7-444, lake ~400±50, reflux ~10 chunks/s) | healable in-run | ALLOC-58 (372→245), ALLOC-59 (hostile boot, entire chain) |
| Fixed lake ~3 Mo (tax regardless of crossing) | paid by construction | ALLOC-55 (order hold → P apparatus → window → wave) |
| Victim placement (chunk 0 at P+0x1000) | resolved | ALLOC-56 (recycle gate proven over 3 reads: 0x8100 rejected, 0x2c40 rejected, 0x140 accepted), see PLACE-44/ALLOC-74 |
| Release of P | resolved | WAVE-23 (block-only returns exactly P, nothing else under the span) |
| Commit that parks | resolved | WAVE-25 (56 dirty writes folded, hold 14 ms, parked 2/2) |
| Game freeze | viable cold (watchdog to gauge; PLACE-44, ALLOC-74) | STATE-33/34 (entire chain under freeze, flat window 0x3A15C0, refractory thread inert) |
| Take misfires | converted | ALLOC-58/59 (take loop: 0x8100→take 2, take 1 clean 0x140) |
| **The wave (parking + f + dose)** | **the wall** | WAVE-24 (seated 1/8), WAVE-27/28, ALLOC-58 (off-band dose 0xf50) |
| Crash at wave launch | ~1/10 boots | ALLOC-58 (freeze zone + dose + ROP) |

## 2. Why the wave misses: three intertwined jobs, one decision too slow

The current composition (`probe-solver`): block-only release + commit (56 dirty) + **4 drainers**
+ 2 guards + trigger, and the trigger leaves on **the JS poll of launch bytes**: counter reads
follow the shot. The fork composition: release + commit + 2 guards + trigger, and **the trigger
worker itself** reads two `cmd 1009` then compares to `beforeFree − 0xCC0` (± the 0x70/0xB0
transients) before shooting.

```text
                     us (probe-solver)                      fork (so1anum)
decision             JS poll of launch bytes                in the trigger worker:
                     (~ms, after renames are returned)      cmd 1009 ×2 + comparison (~µs)
coverage of f        4 drainers IN the wave,                f set before the wave
                     sweep f=6..0                           (construction + census)
cancellation         post-hoc dose gate (the shot           memcpy(input, zero, decision)
                     has already left)                      : cancel without branch
roles in flight      9+ (drainers 4, guards 2, commit,       5 (commit, 2 guards, trigger,
                     trigger, pad...)                       accounting) = the exact pool
```

The three measured consequences:

1. **The sweep sweeps f by canceling it at each step** (WAVE-27). A completed drainer returns
   its class 42 chunks before the trigger scratch; the scratch then serves itself in the old
   slab instead of carving P, whatever the attempt's f. The drainers are served in ~2.4-3.3 ms,
   the guards held 13-16 ms by the burst (WAVE-28): it is the drainers (launched first, 50 µs
   before the guards) that lose the arrival race.
2. **The JS decision arrives marginally**. The trigger snapshot lands around 2-3 ms; hundreds
   of µs of margin separate parked from non-parked (WAVE-28). A host round-trip costs
   milliseconds: "the gate must decide in microseconds" (ANALYSE-NS2JB §5.4).
3. **The queue is congested**. The server pool holds 5 workers (WAVE-19) and our waves launch
   9+ roles: who parks depends on service order, not our choreography. The pattern measured
   three runs in a row (ALLOC-59): first sweep row 0/5, second row 5/5 full. It says the first
   attempt is a queue warmup pass, not a shot.

A fourth fact closes the diagnosis: the off-band dose of run 180044 (0xf50 below the
0x1500-0x2100 band) with FULL parking 5/5, even parked, the composition does not guarantee
the expected chunk count. The post-hoc gate observes, it does not protect.

## 3. The five pillars

### Pillar A: Normalize the state before the run (zero code)

Measured, free, and the most profitable per line written (zero):

- **reboot → wait at the menu → send**: the smoking menu empties the arena (fronts 34/27/37,
  STATE-32); idle on the HOME menu counts too (STATE-35, entry 25).
- **patched options**: `AutoSaveFrequency 0` (STATE-39) and logs cut (STATE-38). The LDN
  installer already writes both; the next patched boot is the A/B arm.
- **never through a persist boot** (entry 371+, STATE-31): save-load persists a state the mix
  never catches up with.
- **admission by arrival regime**: c7 0x6-0x8 reads 71-89, 0x9-0xa reads 188-293, 0x10+ reads
  372 (probe-solver, 2026-12-09); the loop can wait for the low regime instead of chasing the
  deep one.

This pillar does not make the states impossible, it makes the distribution favorable: the low
19-37 instead of 71-372, and the entry drain becomes almost free.

### Pillar B: Heal the state in-run (already graduated, keep)

- The **rolling-phase acquisition loop** (STATE-36, ACQUISITION-LOOP-PLAN): the mix crosses if
  and only if inventory < budget (16 runs); retry with variation, never identical (83/91/99
  reproducible to the light).
- The **deep retry** (ALLOC-58): poll 500 ms → 3 s storm → re-drain; it healed a 372→245 boot
  in-run. Its limit is measured (ALLOC-57): bounded by the storm, the storm by the game
  backlog, hence the refusal that distinguishes regimes (resend once, then reboot).
- The **take loop** (ALLOC-58/59): both misfire families converted.
- The 192-byte law (ALLOC-59) says why we do not "cure" a churned boot by holding: holding a
  light buys 192 bytes of net margin, the peak would require ~730. Healing goes through the
  storm (consuming), not retention.

### Pillar C: Build by invariants (already graduated, keep)

- The **hold pays the lake by construction** (ALLOC-55): it eats everything above the keep
  while doing its real work; the window now races only the hold echo + the tap.
- The **P apparatus, the boundary, the multi-anchor, the dust cover, nameVictim recycling**
  (ALLOC-56): the recycle gate is proven over three reads.
- The guiding principle, inherited from the fork (ANALYSE-NS2JB §1): *eliminate the unknown
  instead of measuring it*: a strategy whose result is invariant over every possible entry
  state does not need to know the state. The fork's class-2 synchronizer is the proof by
  enumeration (priorHoles 0..127); our P apparatus is its operational equivalent.

### Pillar D: Undo the wave (the structural change, not coded)

This is the new pillar. Four pieces, in dependency order:

**D1. The race for f: extend it backward, determine it, or make it non-revealing.**
*(Corrected 2026-12-10 after operator objection: the first draft, "drain the class-42
freelist to f=0 before the wave", was too strong.)*

There are two f values, and only one can be drained:

| | f_51 (array slab) | f_42 (scratch slab) |
|---|---|---|
| chunk | 0x600, class 51 | 0x330, class 42 |
| holdable serially | yes: an open light (cmd 2) holds it | no: no command holds a 0x330 (ALLOC-21); the six-open fill is inert on f |
| current coverage | the entry drain (`drain.mjs`), the part the fork lacks (ANALYSE §10) | the sweep in the wave (f = 6..0, `DRAIN_MAX_F`) |

f_42 is triply closed: **unreadable** (no IPC oracle, the documented reason for the sweep,
header of `probe-solver.mjs`), **unholdable** (ALLOC-21), **unaffordable** (a serial rename
completes in <100 µs and returns its chunk, net zero, WAVE-21). And PLACE-22 measured it: the
class-42 freelist never dries out serially (24 held opens, zero page events, fed by deferred
returns): the solver worked on a slab pre-dried by the wave's parking. The only place where a
0x330 chunk lives long enough to count is in flight, parked in the burst congestion. The sweep
is therefore a coverage of f by retry, in the only holdable window, not an admission that no
other strategy exists.

Three routes to handle an unknown, all supported by a measurement or a proof:

1. **Cover it by volume: the fleet parked at max.** Establish congestion first (the commit,
   56 dirty writes, hold ~14 ms, WAVE-25), park the drainer fleet there BEFORE the release
   (WAVE-28: the fully parked compositions are those where congestion held the drainers,
   f=6b: 5/5), then release → guards → trigger while it holds. The WAVE-27 completion race
   disappears: the fleet no longer races the snapshot, it is already queued. The first f
   chunks of the fleet eat the freelist, the surplus over-carves pages above the keep: f
   becomes non-revealing, at the price of an over-carve budget bounded by the wave floor (each
   page eats the keep; to refinance via the tail as in STATE-37). *Status: derived from
   measurements, to validate with the decisive run (§14).*
2. **Determine it by construction: the fork route.** The fork does not sweep f: its entry
   census rejects non-canonical states ("100 qualified clean starts converged on an exact value
   per edition", ANALYSE §6.0) and each step checks its exact delta
   (`rejectAllocatorInterference`, §4.5): the state at wave time is determined by its own
   construction, not measured. Assumed tension with our STATE-36 choice (rolling loop without
   fixed values): the fork rejects, we retry: two economics of the same "100 % by
   convergence". The route assumes accepting entry rejections.
3. **Return the head slab (WAVE-25).** "Empty or return the head slab": free the head slab's
   live chunks so its page returns to the buddy: the slab no longer exists, the next 0x330
   carves fresh. What holds its chunks are the residues of our own pipeline (deferred closes on
   the server side): a question of choreography and settle, to investigate before coding.

Measured complements, whatever the choice: **slow drainers** (renames on existing paths, real
lock, instead of transient missing paths, WAVE-21) lengthen the hold; the **warmup pass**
(§12) warms the queue; the freeze holds the window (STATE-34: flat at 0x3A15C0, 19 samples)
throughout the operation.

**D2. The native dose gate, without a branch.** This is the port of the fork's §5.3-5.4
mechanism, and it is cheaper than it looks because half already exists:

- the trigger frame **already carries abort-guards**: pairs `MCPY(0, flag, 4)` then
  `MCPY(triggerBuf, zeroByte, 0)` whose copy length is patched at runtime. The sampled flag
  value becomes the length (`buildWaveFrames`, orchestration.js). This is exactly the fork's
  copy-length cancellation;
- the decision gadgets are **verified in our SDK** (WAVE-21): `equal64` 0x7ebdc, `memoryEqual64`
  0x20ae50, `memoryEqualValue64` 0x7f18c, `addMemory64` 0x37bd64, `memoryZero64` 0x313e5c
  (relative to sdk_base);
- the chain *cmd 1009 reply → comparison → flag* is missing: load the counter from the reply
  buffer, subtract/compare via the gadgets, publish the result in an abort-guard flag.
  `frameResultDest` → `frameArgSlot` already chains result and step argument (WAVE-21: "a worker
  does not branch, but it chains").

Target sequence, copied from the fork: the trigger worker sends the counter reset, reads the
decisive value, compares to `beforeFree − 0xCC0` (± 0x70/0xB0), and shoots or cancels, all in
one linear frame, without a VM. The minimal VM (RECHERCHE §7) becomes necessary only if D2 is
not enough (safe vacuum, native loops).

**D3. Multi-target saturation (the anti-precision insurance).** The fork does not have ONE
victim placed at chunk 0: it opens **15 targets** (a full class-51 span) and probes the 15
after the wave (`selectTargetOwner`): a chunk-0 placement miss becomes a hit on another target.
Our nameVictim recycling requires chunk-0 precision; the 15 targets remove this requirement.
Cost: 15 × cmd 200 in the budget (to measure, that is the price of the full span); it is the
natural complement to D1/D2 if a placement residual remains.

**D4. The vacuum (option, after everything else).** Consume the reflux as it comes during the
pipeline (RECHERCHE §4.3): a linear frame `[send light, sleep 250 ms] ×40` in a conservative
version. It makes construction robust to reflux without a pause; it requires the VM for the
safe version (branch on c5).

### Pillar E: Retry economics (what turns "often" into "always")

- **Every attempt safe**: with D2, an out-of-band composition cancels instead of writing: the
  miss becomes a clean refusal, not a lottery.
- **Every failure informative**: the multi-bucket readback (ANALYSE-RUNS-GLM P1/P2) locates
  the landing (`d = g − 0x90k`) and the next attempt corrects `offset ← offset − 0x90·k`.
  Measured caveat: ALIAS-29 (the readback reads the ten slots and always answers slot 0): the
  instrument exists, its reading must be checked before making a regression loop out of it.
- **Clean state between attempts**: drift=0 over 4 chained runs, cleanup recovered (ALLOC-56)
  Retry economics is already partially proven.
- **Multi-level retry**: in-run (the sweep), send-level (resend once, ALLOC-57), reboot (last
  resort). Arithmetic: at p=1/8 measured today, 10 attempts give ~74 %; if D1+D2 raise p to
  ~1/2 (what the 5/5 pattern and fork composition suggest), 6 attempts give ~98 %, 10 give
  ~99.9 %. The operational "100 %" is this convergence, not a perfect attempt.
- **The ~1/10 crash must be root-caused** (ALLOC-58, freeze zone + dose + ROP): a crash forces
  hard reboot, destroys state and the entire economics. Phase markers (BACKLOG E4,
  `WAVE_PHASE_MARKERS`) are the tool: four log lines per wave locate the block. Do it first,
  before all of pillar D.

## 4. Secondary levers (keep in reserve, ordered)

| Lever | Return | Cost/risk | Reference |
|---|---|---|---|
| Phase markers (locate the crash) | conditions everything else | nil | BACKLOG E4 |
| Wave warmup pass | parking 0/5→5/5 ×3 | one more wave | ALLOC-59 |
| Light parallelism over 3 sessions | hold 4.6 s → ~1.2 s if mounts parallelize | 1 run to settle, entry cap ~18 | RECHERCHE §3.2 |
| Parallel class-2 bursts | plan B of the previous, 0.19 ms/object | cap 14307 objects | RECHERCHE §3.3 |
| Cap 128 for the fill race | the line cut at cap 64 | trivial | ALLOC-43 |
| Fire-and-forget pipeline logs | tens of ms less exposure | style | RECHERCHE §4.1 |
| Adaptive hold | divides volume if fragmentation allows | after A and parallelism | RECHERCHE §3.4 |
| Minimal VM + safe vacuum | wave insensitive to V8 rhythm | gadgets to scan | RECHERCHE §7 |

## 5. What is dead: do not reopen

The table of RECHERCHE-COURSE-GROOMING §2 remains true (native batch, groups as page consumer,
span drain, storage reopen, fill by held opens, probe table poisoning, buddy read via
fsMemory, `#0x76` wrapper, class 43 copy). Today's cross-check adds:

- **The K=142 groom by invalidation**: button connected to nothing (ANALYSE-RUNS-GLM P4,
  ANALYSE-HEAP-GROOMING-LUNA): it optimizes the content cache free-list, a problem from
  another era of the project; modern placement goes through the class allocator.
- **The victim at the first crossing without a mini-front**: the echo refills the cache in tens
  of ms (ALLOC-52); the viable window is that of a mini's front.
- **The serial carve of P**: the class-42 freelist never dries out serially (PLACE-22); only
  the wave's parking dries it.
- **The hold-cure by retention**: the 192-byte law (ALLOC-59) kills it arithmetically.
- **Lead as the operating variable of parking**: WAVE-24, at 200 µs as at 2 ms.

## 6. Risks and unknowns, said plainly

1. **The 1/10 crash**: unassigned. As long as it is not root-caused, any retry strategy remains
   fragile (the crash costs a hard reboot).
2. **The game watchdog facing the freeze**: unknown; bounded by design (short pause 2-4 s at
   pipeline end), gauged in tiered steps E2-E4.
3. **Does f hold between a pre-drain and the wave?** The freeze lets ~73 chunks through per
   pipeline (STATE-33), partly our own re-release, partly the server. The pre-drain must be the
   LAST gesture before the wave; if f drifts anyway, D1 remedies (choreography, slow drainers)
   take over.
4. **Server pool dynamics (5 workers, WAVE-19)**: our 9+ role composition suffers it; the fork's
   5 role composition fills it exactly. To confirm with the warmup pattern.
5. **Mount parallelism**: unknown, 1 run to settle (RECHERCHE §3.2).
6. **ALIAS-29**: the multi-bucket readback always answers slot 0. Check the instrument before
   making a regression loop out of it.

## 7. Verification roadmap (no code, ordered by return/risk)

0. **The decisive run** (§14): an instrumented post-fix run reads the miss decomposition
   (parking / dose / readback), it decides which piece of pillar D pays first.
1. **Instrument the crash** (phase markers, one diagnostic run): locates the 1/10, zero risk,
   conditions retry economics.
2. **Confirm the warmup pattern** (0/5 → 5/5) over 2-3 boots: if stable, the warmup pass is
   the cheapest parking fix.
3. **D1: fleet parked before the release** (over-coverage at max, route 1) **or f determined by
   construction** (census + exact delta, route 2, pure 5-role fork composition): the
   discriminating run of pillar D. Reading: parked by role, dose, readback.
4. **D2 in observation mode**: the trigger frame reads the counter and logs it in memory,
   without deciding: distribution measurement before arming the gate.
5. **D2 armed**: the gate cancels out-of-band shots; the sweep becomes a safe scan.
6. **D3: the 15 targets** if a placement residual survives D1+D2.
7. **Pillar A in parallel** right now (protocol + patched options): zero code.

## 8. Evidence table

| Claim | Evidence |
|---|---|
| The chain is graduated end to end, the miss is the wave | ALLOC-56 (165849), ALLOC-58 (180044), ALLOC-59 (194035) |
| The hostile boot runs the entire chain after retry | ALLOC-59 (3rd cycle, crossing 363, take 1 clean, shot fired) |
| Parking = arrival race, drainers 2.4-3.3 ms, guards 13-16 ms, snapshot 2-3 ms | WAVE-28 (log 112158) |
| The sweep cancels f at each step (completed drainer = chunks returned) | WAVE-27 (log 102300) |
| Seated 1/8; pattern 0/5 then 5/5 ×3 | ALLOC-58, ALLOC-59 |
| Off-band dose with full parking | ALLOC-58 (0xf50 vs band 0x1500-0x2100) |
| The trigger leaves on a JS poll, counters read after the shot | probe-solver.mjs header; orchestration.js |
| The trigger frame already has abort-guards with patched length | `buildWaveFrames`, orchestration.js:131-160 |
| Decision gadgets verified in our SDK | WAVE-21 (equal64 0x7ebdc, etc.) |
| The fork decides natively and cancels without a branch | ANALYSE-NS2JB §5.2-5.4 |
| The fork replays (24 waves/field, 10 attempts, proven rollback) | ANALYSE-NS2JB §4.5, §9 |
| 15 targets + selectTargetOwner | ANALYSE-NS2JB §4.4, §9 |
| The ~400±50 lake is a fixed tax; the hold pays it by construction | ALLOC-54, ALLOC-55 |
| The mix law: inventory < budget; our placement dominates (≥130 cap-blind) | STATE-36 |
| Reflux ~10 chunks/s; low from menu idle (34/27/37); HOME idle counts | STATE-30, STATE-32, STATE-35 |
| Autosave and logs cause noise, existing patches | STATE-39, STATE-38 |
| Freeze viable cold, flat window, refractory thread inert | STATE-33, STATE-34 |
| Deep retry heals in-run (372→245); bounded by the backlog | ALLOC-58, ALLOC-57 |
| Drift=0 over chained runs, cleanup recovered | ALLOC-56 |
| The 192-byte law kills hold-cure | ALLOC-59 |
| Server pool 5 workers; 5 roles = exact fork budget | WAVE-19, WAVE-25 |
| Block-only release returns exactly P | WAVE-23 |
| Fork commit parks 2/2 (14 ms) | WAVE-25 |
| The K=142 groom is a button on nothing | ANALYSE-RUNS-GLM P4, ANALYSE-HEAP-GROOMING-LUNA |
| ~1/10 crash at wave launch | ALLOC-58 (180124) |
| f_42: unreadable, unholdable, unaffordable | probe-solver.mjs (header), ALLOC-21, WAVE-21 |
| The class-42 freelist never dries out serially; only the wave's parking dries it | PLACE-22 |
| "Empty or return the head slab", the named open question | WAVE-25 |
| The fork determines f by construction (census + exact delta), it does not sweep it | ANALYSE-NS2JB §4.5, §6.0 |

---

## 9. Second pass: the quantitative convergence model

The measured numbers first: everything that follows can be read back in the cited logs:

| Quantity | Value | Source |
|---|---|---|
| p_attempt (parking seated) | ~1/8 | WAVE-24, cited by ALLOC-58 |
| attempts per run (sweep f=6..0) | 9 | ALIAS-38 |
| parking pattern (row 1 → row 2) | 0/5 → 5/5, ×3 runs | ALLOC-59 |
| crash at wave launch | ~1/10 boots | ALLOC-58 (180124) |
| cost of a crash | hard reboot (~2-3 min), lost state | ALLOC-58, STATE-21 |
| cost of a run | ~10 s pipeline + send cycle | RECHERCHE §1 |

The honest decomposition of per-attempt probability:

```text
p_attempt = P(parking) × P(dose in-band | parking) × P(f correct) × P(readback hit | all green)
```

After the placement fix (the fill of ALIAS-39), each factor has been seen at least once:
parking 5/5 (row 2, ×3 runs), dose in-band (194035), f swept by the sweep. But the product has
never been measured, and the residual `readback=original` is attributed to WAVE-27 (the drainers
complete before the trigger scratch). **Post-fix p_attempt is unknown: it is the biggest
unknown in the model, and a single instrumented run reads it (§14).**

Convergence, the operational "100 %", by equipment scenario:

| Scenario | p_attempt | per run (9 attempts) | expected crashes | operator time/success |
|---|---|---|---|---|
| today (post-fix, unmeasured) | bound 1/8 | ≤ 70 % * | ~0.8 | ~10 min |
| + warmup wave (§12, if the pattern holds) | ~1/4 ? | ≤ 92 % * | ~0.4 | ~5 min |
| + D1 (f drained and verified before the wave) | ~1/2 | ≤ 99.8 % * | ~0.2 | ~3 min |
| + D2 (gate that cancels out-of-band shots) | placement residual | > 99.9 % * | ~0.1 | ~2 min |

\* upper bound: the 9 attempts of a sweep share boot state and wave footprint (WAVE-18): they
are not independent, so (1−p)^n overestimates. The per-run rate is measured, not derived. The
times are orders of magnitude (a send cycle ≈ 30-60 s, a hard reboot ≈ 2-3 min).

Two lessons in this arithmetic:

- **the crash dominates economics, not p**: going from p=1/8 to p=1/2 divides time by ~3, but
  as long as c=1/10, each series keeps ~0.1-0.8 hard reboot, and an unassigned crash may hide
  a worsening mechanism (the "freeze + dose + ROP fragility zone"). Root-causing the crash
  remains priority 1, before all of pillar D.
- **the "100 %" is an equipped convergence**, not a perfect attempt: safe attempts (D2 cancels
  instead of writing), informative attempts (multi-bucket readback), clean state between them
  (drift=0, ALLOC-56), and clean refusal when the boot is out of reach (ALLOC-57: resend once,
  then reboot).

## 10. Adversarial pass: the solution against the hostile state catalog

Each hostile state measured in the findings, against the pillar that covers it and the
remaining hole:

| # | Hostile state | Evidence | Coverage | Remaining hole |
|---|---|---|---|---|
| 1 | Deep boot 372 without front | ALLOC-58 | B: deep retry (poll 500 ms → 3 s storm → 245) | bounded by the backlog, refusal distinguishes |
| 2 | Churned boot, thin storm | ALLOC-57 | B + A: refusal "resend once, then reboot" | none (measured) |
| 3 | Hostile post-sleep boot | ALLOC-59 | B: 3 cycles → entire chain | none (done) |
| 4 | Persist boot (371+) | STATE-31 | A: protocol prohibition | rule, not mechanism, to document |
| 5 | Lake ~400±50, fixed tax | ALLOC-54/55 | C: hold pays it by construction | none (measured) |
| 6 | Echo in the victim window | ALLOC-52, PLACE-21 | C: mini-front + 600 ms dust cover + recycling | none (measured) |
| 7 | Live reflux ~10 chunks/s | STATE-30 | B: cold freeze; D4: vacuum | watchdog unknown → tiers E2-E4 |
| 8 | Releases during the freeze | STATE-33/34 | D1 route 1: fleet parked before release | over-coverage with budget bounds (floor, tail) |
| 9 | 1/10 crash at launch | ALLOC-58 | E: phase markers → root-cause | **open, priority 1** |
| 10 | Off-band dose, full parking (0xf50) | ALLOC-58 | D2: gate cancels | band to recalibrate without drainers |
| 11 | ~18 session entry cap | RECHERCHE §3.2 | D1: 5 roles free sessions | none |
| 12 | Shared 8 MiB dirty budget (logs, autosave) | STATE-38/39 | A: existing LDN patches | A/B arm at next patched boot |
| 13 | Mute multi-bucket readback | ALIAS-29 | E: check instrument first | instrumentation hole, no mechanism |

The point the first pass underused: **the flat frozen window (exact 0x3A15C0, 19 samples,
STATE-34) is direct proof that f holds under freeze.** No external source releases while the
game sleeps, and the ~73 chunks of the frozen pipeline (STATE-33) were reassigned to our own 6r
release (STATE-34 corrected). D1 therefore does not have to guess whether f survives until the
wave: the choreography only has to emit NO release between the pre-drain and the trigger. It is
a sequence constraint, not an unknown.

## 11. D2 refined: a single native frame, assembled from proven pieces

The fork wave is not five independent workers: it is ONE trigger worker that runs the whole
sequence, two guards blocked in the kernel, one commit worker, with the fork's delays
(ANALYSE-NS2JB §5.2, §9). The port on our side assembles pieces that all exist:

```text
[trigger worker frame: one single linear frame]
SEND(CloseObject of the group)        block-only release (WAVE-23: returns exactly P)
SLEEP 8 ms                            releaseSettleDelayNs
SIGNAL commit                         56 dirty writes + cmd 10 (WAVE-25: hold 14 ms)
SLEEP 2 ms                            releaseLeadDelayNs
SIGNAL guard0, guard1                 2 renames × 2 paths 0x301
SLEEP 2 ms                            guardAccountingDelayNs
SEND(cmd 1009 reset)                  the low-water starts over from zero
SEND(cmd 1009 read) → resultSlot      frameResultDest → frameArgSlot (WAVE-21)
LOAD/SUB/EQUAL64 → decision flag      verified gadgets: equal64 0x7ebdc, addMemory64 0x37bd64
SEND(cmd 7 trigger)                   abort-guard: the copy length = the flag
                                      (buildWaveFrames already patches these MCPY pairs)
```

What already exists: the SEND/SIGNAL/SLEEP/TICK steps of the frame vocabulary (`F_Sleep`,
`F_SignalToAddress` in `src/core/offsets.js`), the abort-guards with patched length
(`buildWaveFrames`, orchestration.js:131-160), result→argument chaining
(`frameResultDest`/`frameArgSlot`, WAVE-21), the decision gadgets verified in our SDK (WAVE-21).
What is missing: load the counter value from the reply buffer into an argument slot, and
recalibrate the admitted band for the retained composition: fork-pure if f is determined by
construction (D1 route 2), fleet parked in over-coverage otherwise (D1 route 1: the chunks held
by the fleet count in the band): the fork compares to `beforeFree − 0xCC0`, `−0xCC0−0x70`,
`−0xCC0−0xB0` (ANALYSE §5.3); our current band (0x1500..0x2100) is calibrated on the composition
WITH drainers (ALLOC-58). **No VM needed for the gate**: the VM becomes necessary only for the
safe vacuum and native loops (D4).

## 12. The warmup wave: from pattern to mechanism

The pattern is measured three times (ALLOC-59): first sweep row 0/5, second 5/5 full. Three
candidate mechanisms:

- **the server queue**: the first wave warms service order, consistent with WAVE-27 (parking
  is an arrival race) and WAVE-19 (5 workers);
- **cold dirty blocks**: the fork commit holds 14 ms because its 56 blocks are still in cache
  (WAVE-21, share 8/56). At the run's first shot, the pipeline may have emptied them;
- **state restoration**: the machinery restores gates, frames and packets between waves
  (orchestration.js): the first attempt runs on cold state.

The proposed ritual: a **parking-only sacrificial wave** (full composition, trigger disarmed,
no shot) before the real one. Cost: one wave's dirty writes, ~35 ms, zero shot. Decisive
measurement: `parked` in row 1 vs row 2 over 3 boots. If the pattern holds, it is a mechanism
and the real wave always starts in row 2; otherwise, it was queue weather and D1/D2 do not
depend on it.

## 13. Outside-the-box leads examined and rejected (with the mechanism)

- **Freeze the game in the middle of an icon storm to make it hold the lake.** The 192-byte law
  says only the game's holdings are profitable (ALLOC-59): why not manufacture them? Rejected
  on two mechanisms: deferred closes are server-side (~1 s, ALLOC-49, ALLOC-46), freezing the
  game threads does not stop them; and freezing during a storm is the deadly pattern (STATE-33,
  log 191055: a thread frozen in a critical section holds a lock, our send hangs). The freeze
  is only applied cold.
- **The hold-cure by retention** (hold our lights to peak the stock). Rejected by arithmetic:
  holding a light buys 192 net bytes, the peak would require ~730 (ALLOC-59).
- **Make the game open and hold storages** (the game as active groom). Rejected: the game's
  holdings are transient (shared IVFC cycle, ALLOC-26) and their closes land server-side,
  uncontrollable from the freeze. The version that works is passive: the smoking menu empties
  the arena (STATE-32), pillar A.
- **Read the buddy to know N and f directly.** Already dead (ALLOC-16/17/18, PLAT-06): the
  mapping oracle does not exist in the game payload; the NRO route (CivSwitchNativeLoader)
  carries this question.

## 14. The decisive run: measure p_attempt before investing in pillar D

A single instrumented run answers the question that orders everything else: **what is the
decomposition of the post-fix miss?** Per sweep attempt, log {targeted f, parked by role, doneUs
by role, dose + band, readback, changed}: doneUs instrumentation already exists (WAVE-27).
Three possible verdicts:

- parking dominant (0/N in row 1, 5/N in row 2) → the warmup wave (§12) is the first
  investment;
- off-band dose dominant → gate D2 (§11) pays alone;
- all green and readback=original → placement residual → D3 (the 15 targets).

This run precedes step 1 of the §7 roadmap; the crash root-cause remains in parallel (phase
markers). It turns "which pillar D to build" into a reading.
