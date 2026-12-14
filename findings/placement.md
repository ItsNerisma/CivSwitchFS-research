# Buffer placement and geometry of d

Where the copy buffer lands and how to move it: distance `d`, guard dose, `N`, aim, floor, short shot.

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs are frozen as of 2026-12-07 and
never renumbered. The order is roughly newest first, a few insertion inversions remain; the authoritative index is [`../FINDINGS.md`](../FINDINGS.md).

The status qualifies the strongest evidence the entry cites, not its conclusion. The statuses `corrective`, `corrected`,
`refuted` and `obsolete` mark an entry that contradicts or replaces an earlier fact: read it before applying
the one it targets.

> **Generation note (2026-12-14).** The December 09-12 entries that cite constants absent from `main`
> (`TRIGGER_AIM`, `GROOM_TAIL_PAGES`, `EARLY_KEEP_PAGES`, ...) describe the **solver generation**: its code lives on the
> `test/determinism` branch (planned publication under the name `experiments/solanum-port-attempt`) and was never committed on
> `main`. The current repository code is `src/core/` (production chain); `FREEZE_GAME_THREADS`, `ARRIVAL_SETTLE_MS`,
> `BURST_PAGE_SCHEDULE` and `CONDITION_TARGET_SCHEDULE` do exist on `main`. The measurements remain valid; the
> injunctions "restore X / X is alive" apply only to the solver branch.

<!-- toc -->

| ID | Date | Status | Fact |
|---|---|---|---|
| PLACE-47 | 2026-12-14 | measured, corrected | Sleep is drained by **FS traffic of the region A**: the game at the menu uses ~1.5 pages/min, probe create/commit cycles ~22/min (passive idle 60-90 min, or a "active drain" arm via commit cycles (n=1 in favor; PLACE-37 had refuted the opens+reads mechanism) |
| PLACE-46 | 2026-12-13 | derived | **The sweep climbs on complete proof, not on a bare short**: an under-delivered wave places its buffer farther from the array, so its short proves the dose was small, not that the run is large. 700 waves out of 4181 (16.7 %) and 462 attempts out of 1268 (36.4 %) carry at least one. Climbing therefore requires a complete copy **and** at least one full-dose wave. Coverage extended to `Z = 7` by a `B=5` entry, with `LADDER_CONFIRM_SHORTS = 6`: a climb after 5 shorts would yield `(B=5, 0x1670)`, which crosses a proven 7-page run. The `0x1670` control is removed (`[0,1,2,3,4,5]`, 6 attempts): it could only read short now |
| PLACE-48 | 2026-12-13 | measured | Two boots with SD removed, two different Z values (Z=2 hits at `burst=0`, Z=3 misses then hits at `burst=1`): neither the SD nor sleep nor the free level explains Z, the sweep must search on every attempt. Carries the correction of PLACE-31: `0x1670`/`0x2670` are expressible in multi-piece, not every aim is `N=1` |
| PLACE-45 | 2026-12-13 | derived | **A burst after a hit is the only way to go below the dose**, and the sweep did it: the hit lands at `B = Z−2`, the over-carve at `B = Z−1`. The loop only stopped the run on a hit if promotion proved it, so an alias whose address phase failed pulled `B+1`. `planNextAttemptConfig` now holds the index on a hit and on any verdict that is not a full short; the 1-page run remains, which over-carves on the first shot |
| PLACE-44 | 2026-12-13 | measured | A large heap **hits**: `before-alias=0x74000` (29 blocks) and hit at `burst=1`, `REGIME` footprint identical between the attempt that misses and the one that hits. The loose regime changes the distribution of Z, it does not forbid it; the regime gate, removed the same day, would have refused this hit |
| PLACE-43 | 2026-12-13 | measured ×2 frozen + 1 non-frozen control | **The freeze works**: it was the one-second wait at arrival (`waitMs(1000)`) that broke everything. Without it and frozen, fresh boot: `burst=0` short then **hit at `burst=1`**, `FREEZE 14/16` and `THAW 14/14` on both attempts. Freezing an already churned heap freezes a layout the aim does not know. Corrects PLACE-42; the freeze has been armed in production since (c042f8b) |
| PLACE-42 | 2026-12-13 | measured, corrected by PLACE-43 | The freeze is incompatible with the aim **when it lands after the one-second wait**: three fresh boots (2× `FREEZE_AT=start`, 1× `alias-entry`), 18 frozen attempts, 0 hit, with `pre=0x4630`, `dose=4/4`, `trigger=0x2eec02` and `THAW 14/14` each time. Position changes nothing, so it is the copy environment, not the pin. PLACE-43 reconciled freeze and aim (`ARRIVAL_SETTLE_MS = 0`); the freeze has been armed in production since (c042f8b) |
| PLACE-41 | 2026-12-13 | measured, conclusion overturned by PLACE-43 | Freezing **before the pin** changes placement without changing the counters: `REGIME` identical (`start=0x40000 pin=0x40000 candidate=-24p slots=-8p`), same margins and same trigger, and the unfrozen run hits at `burst=1` while the frozen one misses all six steps. Freezing fixes the free-list shape before the pin; `alias-entry` was measured since by PLACE-42 (6 misses), and the real culprit was the one-second wait (PLACE-43) |
| PLACE-40 | 2026-12-13 | measured | Frozen game (14 threads paused, 1 busy), `before-alias=0x4000`, and **6 missed shots** from `burst=0` to `burst=4` then the control: the freeze does not place the array. It is transparent to the waves (`pre=0x4630`, `dose=4/4`, `trigger=0x2eec02`), a stability tool, not a placement tool |
| PLACE-39 | 2026-12-13 | measured, protocol corrected the same day | A fresh session **with WiFi active** reads the fresh footprint and hits (hit at `burst=1` after a short `burst=0`). The original conclusion ("the network transition does not release the heap") is withdrawn: the Switch airplane mode keeps WiFi, there was never a transition. What remains is sleep (PLACE-38) and the test with WiFi actually cut |
| PLACE-38 | 2026-12-13 | measured | The loose regime comes from **sleep**, not from boot: a simple reboot does not show it, a boot with SD + sleep opens the page heap (`start` 0x14000 -> 0x98000, `before-alias` 1 -> 22 blocks) and the state persists for the whole session. Precondition of the exploit: a fresh game session. The regime gate detected this regime and stopped the run (gate removed since, `1b22264`); the `REGIME` line remains a diagnostic |
| PLACE-37 | 2026-12-13 | measured | Six held drains bring `before-alias` back to `0x4000`, the **exact footprint of the shots that hit**, and the shot at `0x670` still misses (7/7 miss, readback returned). The level is therefore not the lever: it is a correlate of the layout, and the drain moves V without controlling it. Measured cost: the pool grows (`start` 0x98000 -> 0xd0000), the irreversible growth the config announces |
| PLACE-36 | 2026-12-13 | measured | The `held` drain conditions the **level** without breaking the window (unlike cache reads): `before-alias` 0x58000 -> 0x14000, waves accepted, canary intact. But 0/6 shots still: boots that hit read **one** free block, not five, and the drain **moves V** (each held storage is an array placed by the same buddy). The miss path proves the copy went neither into the candidate nor into the drains (`absent`, identical digests) |
| PLACE-35 | 2026-12-13 | measured | Conditioning via cache reads (`CONDITION_TARGET_SCHEDULE = [0x4000]`) lowers the heap well (`before-alias` 0x58000 -> 0x38000) but **breaks the window**: `pre` drops from 0x4630 to 0x620, the `window` gate rejects 5 waves per step, the margin turns negative and the trigger is no longer canonical (`0x2eea02`), zero copy on six attempts. The lever acts on the pool **and** on the cache; the levers that hold objects (drain) remain, not measured on this regime |
| PLACE-34 | 2026-12-13 | measured | The burst moves `d` only if the zone is one of the smallest free blocks: on a loose heap (`before-alias=0x58000`, ≈ 88 pages) eight loaded pages change nothing and the eight shots miss, control included. The burst is a fine knob in the conditioned regime, not a substitute for conditioning (`before-alias ≈ 0x4000`) |
| PLACE-33 | 2026-12-13 | measured | One held class 2 page before the group of 59 (`charged=0x1000`) aliases `0x670` on the first try, where the three shots without burst return `miss=total`: the burst is the sole variable, and the `0x1000` gap is that of `d = (Z−1)·0x1000 − 0x990` when Z goes from 3 to 2. The group moves no page (`copy-group · pages=none`), so it is ALLOC-09 that describes this path and not §4.1 of the allocator report; and `0x670` exactly proves the taken page is the lowest of the run (best-fit serves from the bottom). Reproduced since on two boots with SD removed: 7 shots, 7 hits (Z=2 hits at `burst=0`, Z=3 misses then hits at `burst=1`) |
| PLACE-32 | 2026-12-13 | measured | `0x670` fired three times on one boot returns three `miss=total` (Z = 3 pages, short shot of `0x1000`), then `0x1670` aliases on the next attempt: the chain always places its buffer at the calibrated distance, so the miss at `0x670` is neither a degraded boot nor a dose defect. The shorter payload (2 pieces instead of 3, one fewer class 54 slab, free slots not launched) does not move `Z`: the only remaining lever is the class 2 burst that removes a page from the zone |
| PLACE-31 | 2026-12-11 | derived, corrected by PLACE-48 | The danger of an aim is not "crossing the array" but "crossing a way at `+0x20`" (block pointer + length of a valid entry). Any distance `d = N·0x1000 + k·0x600 − c·0x330` equals `N·0x10 mod 0x30`: an aim of the `N=1` family (everything the trigger can express, `≤ 0xFED`) crosses a distance `N=1` only at `+0x00` (aligned way, alias); the first crossing at `+0x20` is `0x2340` against `N=1`. `0x340` is therefore not the only safe aim: `0x670`, `0x940`, `0x9A0`, `0xC70`, `0xCD0`, `0xF40`, `0xFA0` are too. The first attempt is cold (`c=2`), so its aim is `0x9A0`, not `0x340`; `0x340` is the hot aim (`c=4`). The non-over-carving bound is `T ≤ 4` (two long guards): `T=5` carves the page above. A short guard (`0x2F0`) makes class 41 (3 pages) and can steal the run, hence even dose only. Placement `N=1, k=0` remains the empirical prerequisite; corrected by PLACE-48: not every aim is `N=1`, multi-piece carries `0x1670`/`0x2670` |
| PLACE-30 | 2026-12-10 | derived | Recycling delivers the LIFO head, not an index: the victim takes the chunk the boundary close just pushed, and "chunk 0" holds only because the boundary is the open read as `front` (so the one that carved a new slab, cursor at chunk 0). The fork has no `recycleVictimChunk`. The aim does land on chunk 0 of class 51 (`P+0x1000`), never on a chunk 4, which would be at `P+0x2800`: `c = 4` names the source in stride `0x330`. `describeSlab` on the array returns the index and would refute it |
| PLACE-29 | 2026-12-10 | derived | The best-fit rule is correct; it is the chain order that violates it. A 0xD0 group (3 pages) opened between pressure and edge plants a 1- or 2-page residue at the head of the bin the edge consults, and can split the hole into 3+3: edge and P no longer take the bottom of the hole, without any `settled` moving (pressure `0x29340`, groups `0x3c400`, edge `0x5e0`, all exact). Test: invert groups and pressure, at equal constants: identical `settled`, `readback` must move to `changed` or `aliased` if the mechanism is the cause |
| PLACE-28 | 2026-12-10 | sourced | The fork pin makes 128 `cmd 400` objects of 0x20 = one page, verified by `check(beforeFree - heldFree === 0x1000)`: it is the same burst as ours. `pinAllocationBytes` (`0x3530`) is a misleading name: it is the cost of a `cmd 200`, i.e. 3.32 pages and not 6.6. And the page the wave releases is the one of the 128 reservation objects, never the pin: in the fork too the pin holds a second page, so the anchor `P + 0x1000` means the same thing on both sides |
| PLACE-27 | 2026-12-10 | refuted | The hole returns a real run (`-0xa420` exact) and the amounts count `0x1C0` per session. The population goes AFTER the hold, and the `keep` must pay for it: without that the window loses 22 lights and stops crossing; with it, the fronts return (61 and 153) and the 15:45:47 renders `geometry=proven` + `original` = fifth proven miss. 40 pages were not enough. Corrected by PLACE-29: the rule holds, it is the order pressure -> groups -> edge that violates it |
| PLACE-26 | 2026-12-10 | derived | The early chain is faithful to its design, but three of its controls measured nothing: `single` does not discriminate by construction (a page carve plus one chunk returns a chunk), the pin holds a page the release never uses (settled it does read `0x1000 page`, it was the interval that lied), and the adjacency law is a best-fit bet without pressure |
| PLACE-25 | 2026-12-10 | derived | The synchronizer invariant, enumerated: the permanent object must occupy the LAST slot of the page (127), the only index that keeps it in the first fresh page for all 128 entry states; index 64 held only up to 64 holes, and 63 states out of 128 left it in the partial slab, so P was dissolved on retire |
| PLACE-24 | 2026-12-10 | derived | The adjacency gate returns its verdict: on the four crossings of the day, the four opening attempts are PROVEN (apply=0xfa0, churn=0x0, clones=0x20, one page in the window, parked=2/2) and the four miss: the page above P is not the victim's slab, so the fabricated hole becomes necessary |
| PLACE-23 | 2026-12-10 | derived | Two adjacencies in LIFO order (victim slab above P, guard page on P) and a keep measured in CLASS free space: f=0 clean misses on the best boot of the day, and the counter returns the same level on both repetitions |
| PLACE-22 | 2026-12-09 | measured | Early victim: the window opens (crossing 7, budget intact) but P requires a PRIOR class-42 exhaustion. Without the volume, nothing eats the old slab and getentry serves a hidden scratch (carve=0x0); the 0x3c50 front of v2 was the init of the first open, not the death of the slab |
| PLACE-21 | 2026-12-09 | measured | The fill->victim handoff was indefensible: the 600 ms dust cover before the close closes it |
| PLACE-19 | 2026-12-09 | sourced | The aim has no window, and the displaced 6r broke recycling: the victim is named by a mini-crossing after the release |
| PLACE-20 | 2026-12-09 | derived | The design arithmetic is audited: the PLACE-18 literal is not fundable, the constructed design holds, the binding constraint is the deep-boot mix |
| PLACE-18 | 2026-12-08 | sourced | The fork places its victim by a LATE-phase mix, not by an emptied bin |
| PLACE-17 | 2026-12-08 | contested | The carve victim died on this build: the aim has no target |
| PLACE-16 | 2026-12-06 | measured | The absolute floor and the dose sweep at fixed aim |
| PLACE-15 | 2026-12-05 | measured | The ladder with two shorts holds 4/4 at 0x1670, and the hold spoke |
| PLACE-14 | 2026-12-05 | measured | The dose floor: a shot that cannot cross the array |
| PLACE-13 | 2026-12-05 | measured | Bench A validated: the dose moves the buffer, and the short shot frees roles |
| PLACE-12 | 2026-12-05 | measured | The 0x340 floor at c = 14 is blocked by the pin |
| PLACE-11 | 2026-12-05 | measured | The wave is driven by the guard dose, no longer by the aim |
| PLACE-10 | 2026-12-05 | measured | The flip of d has a mechanism: rewrite of the class 0x330 list head |
| PLACE-09 | 2026-12-05 | measured | Bench N caught a switch of d: one page, between two twin attempts |
| PLACE-08 | 2026-12-05 | measured | Bench N run 2: zero second hit, and the calibrated aim misses in isolation |
| PLACE-07 | 2026-12-05 | measured | Bench N run 3 (pairs): mute boot, and the campaign assessment closes on the dev console |
| PLACE-06 | 2026-12-05 | measured | Direction retained after campaign N: the short shot |
| PLACE-05 | 2026-12-05 | measured | Short shot: geometry `k = 4` is established, `N` is the unknown |
| PLACE-04 | 2026-12-05 | measured | Short-shot reconnaissance run: N = 1 does not exist without building it |
| PLACE-03 | 2026-12-05 | measured | Wave read works but does not move the array |
| PLACE-02 | 2026-12-05 | measured | Path length does not fix `d`: `k = 4` is not the fragment count |
| PLACE-01 | 2026-12-03 | measured | Aiming above calibrated crashes, and chunk counting is not predictive |

---
## Sleep is drained by FS traffic of region A: the hit validates the state, not the force that produced it (2026-12-14, corrected)

`PLACE-47` · 2026-12-14 · measured then corrected the same day (`logs/20261214-102210-323Z.log` + the probe baselines `logs/20261214-095423-535Z.log`, `logs/20261214-102004-275Z.log`)

**The fact, corrected.** The slept boot (`start=0xa0000-0xb0000`, PLACE-38) found again the footprint of the
winning shots (`before-alias=0x4000`) and the run that followed hit (`readback=aliased`,
burst=1, fresh geometry `candidate=-24p`). The decomposition of the baselines names the real
force of the drain: over the 21 minutes **without** probe, the game at the menu consumed ~1.5 pages/min
(0xa0000->0x80000); over the 4 minutes of the stock-probe cluster, the create/commit/delete traffic
consumed ~22 pages/min (0x80000->0x28000). Most of the descent, about three quarters,
comes from probe traffic, not from the game: each `ipcCreateFile` pre-allocates 256 cache blocks of region A (the domain of c3) and delete frees are deferred (ALLOC-14).

**The consequence, rephrased.** What the hit validates: **sustained FS consumption of
region A restores the shot domain**, whatever force provides it. The passive protocol (idle at the menu) works but takes ~60-90 min at 1.5 pages/min, not 30. And the fast path
exists: a few minutes of create/write/commit/delete cycles bring the window down ~88
pages; a bounded "active drain" arm (commit cycles until c3=0x4000, then the chain) is the
direct candidate. Caution: PLACE-37 measured that a burst of drains via opens+held reads brought the level back to 0x4000 without making the shot hit; but that was another mechanism,
and the hit of 2026-12-14 followed a state drained precisely by commit cycles; n=1 in favor
of the new one. The two clean experiments remain to be done: pure idle without any probe (the
real game rate), and the controlled active drain (the fast path).

## The sweep climbs on complete proof, and coverage goes up to seven pages (2026-12-13)

`PLACE-46` · 2026-12-13 · derived from geometry and code, with corpus support

A short is worth only if the wave that fired it carried its dose. A guard that starts late or
finishes too early returns its chunks without failing any gate: the under-delivered dose places the
buffer **farther** from the array (smaller `chunkIndex`, therefore larger `d`), and the shot reads short
for a reason that says nothing about the run. The sweep still climbed on a short that proved
only that the dose was small.

This is not an edge case. On the corpus, counting `dose=live/total` wave by wave:
**700 under-delivered waves out of 4181 (16.7 %)**, and **462 attempts out of 1268 (36.4 %)** carry at
least one. Hence the form of the gate: requiring *all* waves to be full would freeze one attempt in
three, whereas a single full-dose wave is enough to make the readback speak: a
slot that should have moved would have moved. `planNextAttemptConfig` therefore climbs on
`verdict === "short" && copyComplete && doseProof`, where `doseProof` is `doseFullWaves > 0`.

The proof is per entry, not per chain: a short at `B` with full dose establishes `Z ≥ B+3`,
independently of previous attempts. This is what makes the next entry safe, and what
allows adding `B=5` without changing geometry: `Z = 7` becomes covered, at the cost of one attempt.

**The coupling trap**: `LADDER_CONFIRM_SHORTS` must be 6, not 5. An aim climb after
five shorts would give the pair `(B=5, 0x1670)` at attempt 6, and that pair crosses a seven-page run
via `0x1000`, exactly the case the proof allows. At six confirmations the climb falls after the production budget, so the sweep fires only one aim.

**Consequence for the next agent**: the `0x1670` control at `B=0` is removed. A run that reads six
full shorts has proven `Z ≥ 8`, whereas that pair covers only `Z = 3`: it could only read short, an attempt spent on a shot that cannot hit. Delivered state:
`BURST_PAGE_SCHEDULE = [0,1,2,3,4,5]`, `BASE_ATTEMPTS = 6`, `BENCH_ATTEMPT_LIMIT = 6`. Coverage
`Z = 2..7`, `Z ≥ 8` safe and without hit, `Z = 1` remains the known hole. The `0x1670` rung survives in
`planAimLadder` for benches that have more attempts than entries, but it no longer ships in production.

## A burst after a hit is the only way to go below the dose (2026-12-13)

`PLACE-45` · 2026-12-13 · derived from geometry and code, with corpus support

The dose makes two pages. The shot hits when the run makes exactly those two pages, therefore when
`B = Z − 2` bursts are held; the next entry, `B = Z − 1`, leaves only one page for the dose, the
second slab is carved elsewhere and the buffer goes **above** the array. There is therefore only one
way to cross the line: fire after a hit.

The loop did it. `decideNextShot` classifies an `aliased` as `hit`, `advanceShotPlan` answers
`{action: "done"}`, no branch handles `done`, and `planNextAttemptConfig` returned
`configAttempt + 1`. The only exits on a hit were `permissionProven` (successful promotion)
and `plan.stopAfterHit && !addressAttempted` (alias bench only): an alias whose address phase
failed therefore chained on `B + 1`, exactly the over-carve entry. The replay quota
(`HIT_REPLAY_ATTEMPTS = 2`) only delayed the step by three attempts.

Corpus, on `ATTEMPT STATE`: 586 full shorts, 468 hits, 214 **mute** attempts (17 % of the 1269
lines), of which 20 loaded a burst between 0 and 4 pages without executing the copy (`steps=0`), and
4 shorts read on a copy stopped at 5/7 steps. Each mute attempt advanced the burst index, therefore authorized a page without the proof that pays for it.

**Consequence for the next agent**: `planNextAttemptConfig` holds the index on a hit and on
any verdict that is not a **full** short (`aliasStepsExpected === aliasStepsCompleted`). A
run that aliases without promoting therefore ends on its attempt limit instead of loading one more page, and the loop logs each hold (`the sweep holds configuration N`). The host test
`tools/test-shot-plan.mjs` replays the geometry for `Z = 2..8` and verifies that entry `Z−1`
is never fired. The residual risk is no longer the sweep but the first shot on a 1-page run, which only a 4-chunk rung (`2 guards · 0x340`) covers, and which `planShotComposition`
still refuses.

## A held class 2 page before the group is enough: `0x670` aliases on the first attempt (2026-12-13)

`PLACE-33` · 2026-12-13 · measured (`logs/20261213-100300-108Z.log`, session `n2-burst`,
`BURST_PAGE_SCHEDULE = [1, 2, 3, 0]`, aim `0x670`, 4 guards)

```text
CLASS PAGE: target=1 held=1 opened=1 released=0 charged=[0x1000]
OPEN: label=copy-group · c3=+0x0 · c5=-0x2ff0 · pages=none
Cache alias readback=aliased · miss=hit · dose=4/4(8ch) · canary=0/7 · step=7/7
```

The same aim, the same payload, the same config **without** burst: three `miss=total` on one boot
(PLACE-32). One class 2 page loaded before the opening of the group of 59, and the first shot aliases.
The gap between the two placements is exactly `0x1000`, the value that `d = (Z−1)·0x1000 −
0x990` predicts when Z goes from 3 to 2.

- **The burst page is the sole variable.** `charged=[0x1000]` says it was indeed carved
  (128 × `cmd 400`), and `copy-group · pages=none` says the group moved no page: the
  hit is attributable to the burst, not to a side effect of the group.
- **ALLOC-09 wins over §4.1 of the allocator report.** The group carves no slab and its
  release returns no pages (`c3=+0x0`, `pages=none`, `state=0x4000→0x4000`, two runs in
  a row). The zone under V therefore does not come from it. The position "burst before the group" remains
  correct since it covers both readings, but reading A ("the release reforms the run")
  is refuted on this path.
- **The buddy serves from the bottom.** If the taken page had been the highest of the run, the distance
  would not have moved; if it had been taken at random, the readback would have been `original` or
  `displaced`. `0x670` exactly implies that the removed page is the lowest of the three.
- **Repetition: 4 hits out of 4, including two fresh boots.** After the 10:03 hit, a session of three
  runs at 10:05 (`logs/20261213-100528-091Z.log`, `-100611-397Z`, `-100616-681Z`) returns **3/3
  `aliased` at attempt 1**, `target=1`, `charged=[0x1000]`. Be careful what this is worth: the
  wrapper sends as soon as the loader answers, so runs 2 and 3 ran **on the same boot**
  as run 1 (5 s each against 43 s, `start` from 0x14000 to 0x20000 then 0x38000). Two fresh
  boots and two warm repetitions, against 0 hit on 6 shots for the same aim without burst. The
  warm repetition is a result in itself: the exploit replays without reboot, `STATE IS SAFE TO
  RESTART` on each run.

Consequence for the next agent: the N=2 track is no longer a hypothesis, it is a shot that
worked four times in a row. What remains to measure is the rate on **separate** boots
(three `--runs 1` with a reboot between each), not the mechanism. And the design consequence
is already readable: `0x670` with a burst cannot cross at `+0x20` and writes `0x682` bytes
instead of `0x1682`, so it is both safer and shorter than the delivered `0x1670` mode; the
ladder is only a net now.

### The A/B within one boot: B=0 misses, B=1 hits (2026-12-13 10:30)

`logs/20261213-103032-220Z.log`, session `n2-boot3`, on a heap clearly different from that of the
morning runs (free `start=0xb8000` instead of `0x14000`, candidate `pages=-24p` instead of
`-4p`). The origin of the gap is not identified: the operator did nothing special before
this boot, so this run must not be read as a manipulation. The schedule is `[0, 1, 2, 3, 4, 0]`:

| attempt | burst | `charged` | verdict |
|---|---|---|---|
| 1 | 0 | none (no burst) | `original · miss=total` |
| 2 | 1 | `[0x1000]` | **`aliased`** |

Same boot, same heap, same aim, same payload, same dose: the only variable between the miss and the
hit is one held class 2 page. This is the controlled A/B that the four previous hits lacked, and
it lands on a heap that is not the one of the earlier runs.

- **The sweep works as planned**: one step, then stop on the hit. The `burst=0` of the
  first attempt is the confirmation that the zone does not make two pages on this heap.
- **A larger heap does not divert the burst.** There was much more free space elsewhere than
  on the previous boots, and the taken page is still the one under V. This is consistent with
  best-fit: the buddy serves the smallest adequate zone, and the run under V (2-4 pages) comes before
  the large free blocks. Only fragments **smaller** than it are taken first; this is the
  page count a sweep must absorb.
- **A different heap broke nothing**: the pin qualifies (`pinCost=6960`, `group=0x2ff0`), the
  dose is full, the burst loads `0x1000` and the hit lands on the second attempt. What this does not
  say: *why* that boot had another level. One sample only, to compare with the next ones.

### The first hit at B=0: the zone sometimes makes two pages by itself (2026-12-13 10:32)

`logs/20261213-103210-509Z.log`, session `n2-sd`, SD card removed, schedule `[0, 1, 2, 3, 4, 0]`:

```text
ATTEMPT STATE: attempt=1 ... alias=aliased miss=hit ... shot=run2/4g/0x670 burst=0
(no CLASS PAGE line: no burst was loaded)
```

- **The B=0 step of the schedule was useful.** This is the first boot where the simple shot at `0x670` hits:
  the zone already made two pages, and nothing was loaded. Without the `0` entry at the head of the schedule,
  this boot would have been a miss at B=1, then an over-carve at B=2, and would never have hit.
- **Z is not correlated with the free level.** This boot reads `start=0x14000`, exactly the level of the
  morning boots where `burst=0` returned `miss=total`. The free counter therefore does not predict the
  run size: it is indeed an address fact. This closes the idea of an oracle via `cmd 1009`.
- **The SD card is not a prerequisite** of the path: pin qualified, full dose, 7/7 steps, hit on the
  first attempt. The origin of the Z=2 transition is not established: one boot only, and one would need
  to compare a session with and without the card at the same heap level.

### A fresh session with WiFi active hits; the network transition itself was not tested (2026-12-13)

`PLACE-39` · 2026-12-13 · measured (`logs/20261213-111756-*.log`, session `n2-net`) · **corrected the
same day**, the original conclusion was false

```text
ATTEMPT STATE: attempt=1 ... start=0x14000 before-alias=0x4000 alias=original miss=total burst=0
ATTEMPT STATE: attempt=2 ... start=0x40000 before-alias=0x4000 alias=aliased  miss=hit   burst=1
```

What the run establishes: **a fresh session with WiFi active reads the footprint of a fresh session
and hits** (`start=0x14000`, `before-alias=0x4000`, hit at `burst=1`). So "the network
is up" is not enough to prevent the hit.

What it does **not** establish: the original version concluded that the network transition did not
release the heap. That is false as a protocol: **the Switch airplane mode cuts the radios
but WiFi can be reactivated from the same screen**, and that is the state in which the run was
done. WiFi was therefore active **before and after** the "airplane mode cut" step: there was never
a transition, and the test says nothing about the network.

Facts that remain: sleep opens the heap (PLACE-38), and the sweep corrects a step that is too
short (`burst=0` -> `burst=1`, eighth hit of the build).

Question that remains open, and that requires a different protocol: **does a run with WiFi really
cut behave differently?** It requires the `npm run persist` route to obtain it, since
the loader needs the network to receive the payload, and therefore a way to read the verdict without
transport.

---
## The freeze works: it was the one-second wait at arrival that broke everything (2026-12-13)

`PLACE-43` · 2026-12-13 · measured twice (`freeze-nosettle`, `freeze-avion-wifi`), fresh boots,
`FREEZE_GAME_THREADS = true`, `FREEZE_AT = "start"`, `ARRIVAL_SETTLE_MS = 0`

```text
attempt=1  start=0x14000  burst=0  →  original
attempt=2  start=0x40000  burst=1  →  aliased        ← hit, freeze active on both
FREEZE: 14 of 16 game threads paused, 1 refused (busy)
THAW:   14 of 14 game threads resumed after attempt cleanup
```

The payload waited **one second** at arrival ("Waiting 1 second for the game to stabilize")
before launching the chain. With the freeze armed, that second is exactly the window the game
uses to catch up its loading, and it was therefore suspended in the middle. Without it, the game is suspended
at arrival, before it has churned.

| settle | freeze | result |
|---|---|---|
| 1000 ms | no | hits (all day) |
| 1000 ms | `start` | 6 misses |
| 1000 ms | `alias-entry` | 6 misses |
| **0 ms** | **`start`** | **hit at `burst=1`** |

- **What this corrects in PLACE-42**: the freeze is not incompatible with the aim. It is when it
  lands **after** the game churn. The same position (`start`) hits or misses depending on the state in
  which it freezes the heap, and it was the one-second wait that decided that state.
- **Mechanism**: freezing an already churned heap freezes a layout the aim does not know; freezing
  at arrival freezes the one it was calibrated on.
- **The thaw also holds on the success path**: the hit stops the run, and `THAW: 14 of 14` is emitted
  anyway, from the attempt cleanup.

**Reproduced, and insensitive to radio state** (`logs/session-freeze-avion-wifi-20261213-113823.out`,
same config, fresh boot, airplane mode **with** WiFi): `burst=0` short then hit at `burst=1`, `FREEZE
14 of 16` and `THAW 14 of 14`. Two fresh boots, two different radio states, two hits at the same step.
The configuration `ARRIVAL_SETTLE_MS = 0` + freeze at arrival is therefore stable, and the radio state
does not enter the equation.

**Confounder removed, in the direction that matters** (`logs/session-nogate-20261213-114446.out`, fresh boot,
freeze **disarmed**, `ARRIVAL_SETTLE_MS = 0`, regime gate removed): `burst=0` short then **hit at
`burst=1`**. So the absence of the one-second wait does not need the freeze to be safe: it is the
production configuration, and it holds. What remains unmeasured is the other half: what the
freeze brings *in addition* to the settle at 0, and it is not needed since it is disarmed. **[Since then, the freeze has been re-armed on main (`FREEZE_GAME_THREADS = true`, c042f8b): this sentence describes the configuration of 2026-12-13.]**

---
## A large heap hits: `before-alias=0x74000` and hit at `burst=1` (2026-12-13)

`PLACE-44` · 2026-12-13 · measured (`logs/20261213-114704-886Z.log`, boot in accumulated loose regime,
regime gate removed, 29 free blocks at alias entry)

```text
ATTEMPT STATE: attempt=1 ... start=0xb0000 before-alias=0x74000 ... miss=total burst=0
ATTEMPT STATE: attempt=2 ... start=0xb0000 before-alias=0x74000 ... miss=hit   burst=1
REGIME: start=0xb0000 before=0x74000 pin=0xb0000 · candidate=-24p slots=-8p   (both)
```

Two attempts, `REGIME` footprint **identical to the digit**, and the second hits.

- **The loose regime is not a failure condition.** That was the premise of the regime gate,
  removed an hour earlier: it would have refused these two attempts and the run would have produced
  nothing. The run is proof that the gate cost hits.
- **What decides remains Z**, not the level: here the sweep corrects in one step (`burst=0` short,
  `burst=1` hits) with 29 free blocks. On the `n2-loose` boot (22 blocks), eight steps had
  missed; so the loose regime changes the **distribution** of Z, it does not forbid it.
- **What this corrects in PLACE-34**: "the burst moves the buffer only if the zone is one of the
  smallest free blocks" holds for that boot, not as a rule. The burst can reach the zone
  on a large heap; it only needs the right number of pages, and that value is not predictable
  from the level.

Consequence for the next agent: never refuse a shot on `before-alias`. The only judgment
that remains is the readback verdict, and the sweep is the only lever that changes it.

---
## The freeze is incompatible with the current aim, wherever it is placed (2026-12-13)

`PLACE-42` · 2026-12-13 · measured (three fresh boots, 18 frozen attempts, 0 hit) · **corrected by PLACE-43 the same day**: the culprit was the one-second wait at arrival, and `ARRIVAL_SETTLE_MS = 0` reconciles the freeze and the aim; "shipping it armed by default would be a trap" is outdated, the current config ships the freeze armed (`FREEZE_GAME_THREADS = true`, re-armed by c042f8b, validated by the operator on 2026-12-14)

```text
freeze-fresh      (FREEZE_AT=start)        fresh boot  start=0x14000  6 misses
freeze-normal     (FREEZE_AT=start)        fresh boot  start=0x14000  6 misses
freeze-alias-fresh(FREEZE_AT=alias-entry)  fresh boot  start=0x14000  6 misses
```

The three runs have the same profile: `pre=0x4630`, `dose=4/4(8ch)`, `trigger=0x2eec02`, 7 full
steps, `canary=0/7`, `THAW: 14 of 14`, and **no hit** from `burst=0` to `burst=4` then the
control `0x1670`. On the same boots, unfrozen runs hit in one or two attempts.

- **Position changes nothing**: freezing before the pin and freezing at alias entry miss
  the same way. So it is not the pin calibration that is at fault (PLACE-41 supposed that), it is the
  **copy environment** itself.
- **The gates see nothing**: same `pre`, same margins, same trigger code, full dose. The
  freeze is therefore transparent to the measurements the wave makes itself, and opaque to the aim.
- **Two possible mechanisms, not separated**: either the copy needs the game churn during its
  window (the pages the guards take come from an activity we suspended), or our
  workers, once alone on the cores, execute the sequence faster and the carve lands on another
  cache state. The identical margins argue for the first; they do not prove it.

Consequence (at the time of the run): the freeze is not a usable lever for this geometry. Shipping it armed by default
would be a trap: it costs two seconds per attempt and removes the only thing that worked. It
then remained in the code, disarmed, because the mechanism is proven and the thread census
(`14 of 16`, the refuser `0x2a81b6`) serves diagnostics. **Corrected by PLACE-43: the culprit was the
one-second arrival wait, and the freeze has since been armed in production (`FREEZE_GAME_THREADS = true`,
re-armed by c042f8b, validated by the operator).**

---
## Freezing before the pin changes placement: same footprint, opposite result (2026-12-13)

`PLACE-41` · 2026-12-13 · measured (`logs/session-freeze-fresh-20261213-112908.out`, fresh boot,
`FREEZE_AT = "start"`)

Two fresh boots, same config, only difference: the freeze skipped on one (wrapper `svcGetThreadId`
not found, `freeze1`) and applied on the other. The `REGIME` footprints are **identical**:

| run | attempt | `REGIME` | outcome |
|---|---|---|---|
| `freeze1` (not frozen) | 1 | `start=0x14000 pin=0x4000 candidate=-4p slots=+4p` | miss `burst=0` |
| `freeze1` (not frozen) | 2 | `start=0x40000 pin=0x40000 candidate=-24p slots=-8p` | **hit** `burst=1` |
| `freeze-fresh` (frozen) | 1 | `start=0x14000 pin=0x4000 candidate=-4p slots=+4p` | miss `burst=0` |
| `freeze-fresh` (frozen) | 2 | `start=0x40000 pin=0x40000 candidate=-24p slots=-8p` | **miss** |

The counters, the pin, the candidate pages and the slots are identical to the digit; the wave
margins are in the same band (1022-1423 µs frozen against 1062-1503 µs unfrozen), the
trigger stays `0x2eec02`, the dose `4/4`. And yet one hits, the other does not, on **all**
steps: `burst=0` to `burst=4` then the control `0x1670`, six attempts.

- **Conclusion, overturned the same day by PLACE-43**: the freeze works, it failed only
  when it landed after the arrival one-second wait. The following remains true of the
  placement: freezing at alias entry misses as much as
  freezing before the pin, so the pin is not the faulty term. The following remains true of the placement:
  freezing *before the pin* fixes the free-block
  list in a form different from the one a live game leaves at pin time, so
  the candidate array no longer lands where the calibrated aim supposes. The counters do not see
  that difference: the total of free blocks is the same, their arrangement is not.
- **What this says about placement**: `FREEZE_AT = "start"` protects the pin but breaks its calibration.
  `"alias-entry"` (freeze after the entry counters, before the copy) keeps the pin in the
  conditions where the aim was calibrated and freezes only the copy window. That is the variant to measure
  next.
- **Second boot, normal radio config** (`logs/session-freeze-normal-20261213-113148.out`,
  console rebooted, airplane mode off, freeze armed): `start=0x14000` at attempt 1, `pre=0x4630`,
  and **6 more misses**. Two fresh frozen boots, twelve attempts, zero hit.
- **Radio state explains nothing**: the thread census is identical in both
  configurations (`FREEZE: 14 of 16 game threads paused` with airplane mode + WiFi, and in normal
  config). The variable PLACE-39 had revealed therefore did not move between the two frozen boots, and
  the only term left is the freeze.
- **What this does not say**: the two frozen boots against unfrozen boots from other sessions. But
  the repetition, the same `REGIME` and the same census make the hypothesis serious.

---
## Frozen, one free block, and still 6 misses: the freeze does not place the array (2026-12-13)

`PLACE-40` · 2026-12-13 · measured (`logs/20261213-112733-593Z.log`, session `freeze2`, game frozen on
the six attempts)

```text
FREEZE: 14 of 16 game threads paused, 1 refused (busy)
ATTEMPT STATE: attempt=1..5 ... before-alias=0x4000 alias=original miss=total burst=0..4
ATTEMPT STATE: attempt=6 ... marker=0x1670 alias=original miss=total
WAVE STATE: step=1/7 gate=accepted pre=0x4630 trigger=0x2eec02 dose=4/4(8ch)
```

- **The freeze holds the heap and does not disturb the wave**: same `pre`, same dose, same trigger code,
  same number of steps as unfrozen (STATE-41). It is a stability tool, not a disturbance.
- **It does not make the shot land.** One free block at alias entry, game frozen, and the six
  shots miss: `burst=0` to `burst=4` then the control `0x1670`. The freeze does not place the candidate array;
  it only prevents the game from moving it afterward.
- **What this adds to PLACE-37**: the list of levers that move the heap without placing the array
  grows (cache reads, drain, burst, and now the freeze). None of them can manufacture
  the geometry; they can only preserve it or undo it.

Method reserve: this run is a **warm replay** on the boot that had just hit
(`start=0x40000` instead of `0x14000` on a fresh boot). The clean comparison, fresh boot with
freeze against fresh boot without freeze, remains to be done.

---
## The loose regime comes from sleep, not from boot (2026-12-13)

`PLACE-38` · 2026-12-13 · reported by the operator + measured (`n2-*`, sessions of the same boot)

A simple reboot poses no problem: it is **sleep** that leaves the game page heap
wide open. The loose regime appeared at 10:57 on a boot made with SD + sleep, then no longer
moved for the session:

| state | `start` | `before-alias` |
|---|---|---|
| fresh boot (the 7 shots that hit) | `0x14000` | `0x4000` (1 block) |
| after sleep, warm runs | `0x98000` | `0x58000` (22 blocks) |
| after sleep + drain probes | `0xb4000` -> `0xd0000` | `0x1c000` -> `0x94000` |

Sleep returns blocks of the page heap to the process, and this state persists as long as the game runs.
No attempt of the same session undoes it (PLACE-34, 35, 36, 37).

Consequence for the next agent: the exploit precondition is a **fresh game
session**, not only a fresh heap.

**Update of the same day**: the regime gate (`REGIME_MAX_FREE_BLOCKS`) that refused the copy phase
on a large heap was **removed** (`1b22264`). The number it tested is a correlate,
not the cause (PLACE-37: a drain brings `before-alias` to `0x4000` and the shot misses anyway), and
it refused to fire as soon as the pool had grown, including from our own runs, which
forced a reboot in the middle of a session. The `REGIME` line remains: it prints `start`,
`before-alias`, `pin` and the candidate footprint on each attempt, so a large heap is read in
the log without refusal.

---
## Reaching the calibrated level is not enough: six drains give one free block and the shot still misses (2026-12-13)

`PLACE-37` · 2026-12-13 · measured (`logs/20261213-111310-669Z.log`, session `n2-drain6`, same boot,
`DRAIN_MODE = "held"`, `DRAIN_MAX_OPENS = 6`)

```text
DRAIN: mode=held · opens=6 · state=0x98000→0x8000 · verdict=no-slab-signal
Heap before memory alias: state=0x4000            ← one free block, the footprint of the shots that hit
ATTEMPT STATE: attempt=1 ... before-alias=0x4000 alias=original miss=total steps=7 burst=0
REGIME: ... pages: candidate=-24p slots=-4p · carve=both
```

- **The level is reached, and the shot misses anyway.** Six held storages bring the pool from
  38 blocks to 2, and alias entry reads `0x4000`, exactly the footprint of the seven shots that
  hit. The wave runs (7/7 steps, readback returned), and the result is `miss=total`. So
  `before-alias` is not the lever: it is a correlate of the layout, not its cause.
- **What the drain changes is the layout.** Its six class 51 arrays are placed by the
  same buddy, so V lands elsewhere; the pool has the right size and the zone under V is no longer
  the three-page run the aim supposes.
- **Measured cost: the pool grows.** `start` goes from `0x98000` to `0xb4000` then `0xd0000` between
  attempts, and the next drain returns 7 blocks instead of 2. This is the irreversible growth
  the config comment announces: a deep saturation damages the game session state,
  for zero gain.
- **Attempts 2 to 6 were refused** by the regime gate, which avoided burning
  more waves: the gate was useful on its first day.

Consequence for the next agent: the question is **not** "bring the level down"; it is done and it does not work. What decides is **where the candidate array lands relative to the
free run**, and no payload lever drives that placement: cache reads break the
window (PLACE-35), the drain moves V without controlling the zone (PLACE-36, PLACE-37), the burst is
absorbed by fragments when the heap is loose (PLACE-34). The fabricated hole track remains the
only one that would act on the right axis, but it is neither built nor validated here.

---
## The drain tightens the heap without breaking the wave, but is not enough to recover the regime (2026-12-13)

`PLACE-36` · 2026-12-13 · measured (`logs/20261213-110439-*.log`, session `n2-drain`, same boot as
PLACE-34 and PLACE-35, `DRAIN_MODE = "held"`, `DRAIN_MAX_OPENS = 4`)

```text
DRAIN: mode=held · opens=4 · slabs=0 · state=0x7c000→0x1c000 · verdict=no-slab-signal · yielded=1
ATTEMPT STATE: attempt=1 ... start=0x98000 before-alias=0x14000 alias=original miss=total
DRAIN PREFIX: absent · blocks=28/28    (on the three held drains)
DRAIN DIFFERENTIAL: identical
```

- **The drain conditions the level without touching the window**, unlike cache reads
  (PLACE-35): the copy waves are accepted, the readback exists, `canary=0/7` everywhere. It
  brings `before-alias` from `0x58000` to `0x14000`, from 22 blocks to 5.
- **This is not yet the regime.** The seven shots that hit read `before-alias=0x4000`, i.e.
  **one** free block. At 5 blocks, the six sweep shots and the control still miss.
- **The drain moves V.** Each held storage is a class 51 array placed by the same buddy,
  so the candidate lands after them: the level is right, the layout is not. That is
  why the `before-alias` line alone is not enough as an entry criterion.
- **The copy landed nowhere observable**: the miss path searched the header in
  the three held drains (`absent`, 28 blocks scanned each) and the digests are identical. The
  shot went into the free zone, not into our objects.
- **A useful reading for what follows**: `slabs=0` and `verdict=no-slab-signal` on a loose heap,
  no slab is carved, which confirms that the four storages served themselves in existing blocks.
- **Depth is not monotone.** Five storages (`logs/20261213-110901-*.log`, session
  `n2-drain5`, `state=0x98000→0x20000`) give `before-alias=0x18000`, i.e. **six** blocks, when
  four gave **five**. More drains did not bring it closer to the regime: 0/6 still, canary
  intact, identical digests. This is the confirmation of the config comment that says the
  drain response is a map and not a ramp.

Consequence for the next agent: the drain is the right level lever (it respects the
window), but one must aim for one block at `before-alias`, which requires ~5 storages, and at that
depth two risks are already documented: pool growth (irreversible for the game session) and
canary flips of the "held" benches. Do it with a `state=` read before and
after, not blindly.

---
## Conditioning via cache reads tightens the heap but breaks the wave window (2026-12-13)

`PLACE-35` · 2026-12-13 · measured (`logs/20261213-110231-536Z.log`, session `n2-condition`,
`CONDITION_TARGET_SCHEDULE = [0x4000]`, same boot as PLACE-34)

The existing conditioning lever was armed to bring a loose heap
(`before-alias=0x58000`) down to one block:

```text
PRE-PIN CACHE: 8 blocks held · state=0x98000→0x64000 · target=0x4000 landing≈0x18000
ATTEMPT STATE: ... before-alias=0x38000 ... alias=none miss=- steps=0
```

The level did drop from `0x58000` to `0x38000`. But **no copy was accepted on the six
attempts**, and the cause is named by the gates:

```text
WAVE STATE: step=1/7 gate=margin>=300,no-abort pre=0x620 ... trigger=0x2eea02
Memory alias step 1/7 rejected after 5 waves: window=5 · margin=-2159..-1606µs
```

- **`pre` collapsed**: `0x4630` on the runs that hit, `0x620` here. The 8 blocks read
  through the storage filled the cache and evicted the window the copy wave exploits. The
  `window` gate therefore refuses each wave, five times per step, and the step is abandoned.
- **The trigger is no longer canonical**: `0x2eea02` instead of `0x2eec02`, and the timing margin
  turns negative (`-2159µs`). Conditioning does not only move the level: it also shifts
  the choreography.
- **Consequence**: the cache-read lever is not a neutral way to tighten the
  heap. It acts on two things at once (the block pool and the cache content), and the
  second is a wave precondition. That is probably why it ships empty.

What remains as a candidate for a loose regime: the levers that hold **objects** and not
reads, the drain (`DRAIN_MODE`, which holds class 51 slabs and therefore requires blocks
of order 2, exactly the large blocks that make the wide zone), or a much larger burst,
which cannot be selective. Neither is measured on this regime.

---
## The burst moves the buffer only if the zone is one of the smallest free blocks (2026-12-13)

`PLACE-34` · 2026-12-13 · measured (`logs/20261213-105753-221Z.log`, `logs/20261213-110004-*.log`,
sessions `n2-sd-veille` and `n2-loose`, same boot) · **rule and remedy corrected** by PLACE-44 (a large heap hits at `burst=1`: the loose regime changes the distribution of Z, not its existence) and PLACE-35 (`CONDITION_TARGET_SCHEDULE` armed breaks the window: "it is the one that must bring the heap into the tight regime" is outdated)

A boot on a **loose** heap: `start=0xa8000`, `before-alias=0x58000` (≈ 88 free pages in 22
blocks), against `0x14000` / `0x4000` on the seven shots that hit. The sweep was pushed
up to eight pages, then the control:

| attempt | burst | `charged` | verdict |
|---|---|---|---|
| 1 | 0 | none | `miss=total` |
| 2 | 1 | `[0x1000]` | `miss=total` |
| 3 | 2 | two pages | `miss=total` |
| 4 | 3 | three pages | `miss=total` |
| 5 | 4 | four pages | `miss=total` |
| 6 | 6 | six pages | `miss=total` |
| 7 | 8 | eight pages | `miss=total` |
| 8 | 0 · 0x1670 | none | `miss=total` |

Canary intact, zero `displaced`, `STATE IS SAFE TO RESTART`, and `before-alias` stays at `0x58000`
from end to end.

- **The key result: eight loaded pages do not move `d`.** In the tight regime, one
  page is worth `0x1000` of distance (PLACE-33). Here, eight pages change nothing. So the pages of the
  burst do **not** come from the run under V: the heap has enough one-page blocks elsewhere for
  best-fit to serve them all before touching the zone. The burst is absorbed by the
  fragments.
- **It is therefore not the cap that was too short**, it is the regime that is outside the model:
  raising the cap to 8 changed nothing, and the control `0x1670` also misses, which means the
  zone does not make 3 pages either. The run under V is part of a large free block, not of a
  3-page run.
- **Design consequence: the burst is a fine knob inside the conditioned regime,
  not a substitute for conditioning.** The entry condition of the mechanism is
  `before-alias ≈ 0x4000` (one block); at `0x58000` (22 blocks) it can do nothing. The conditioning lever
  already exists in the exploit (`CONDITION_TARGET_SCHEDULE`, empty today) and
  it reads counter 3 precisely: it is the one that must bring the heap into the tight regime before
  the shot.
- **What this does not say**: whether the loose regime is frequent. One boot here; but it is the
  first boot on which the exploit does not hit at all, and it arrived on a perfectly ordinary configuration
  (reboot, SD in place, wake from sleep).

Consequence for the next agent: the question is no longer "which burst" but "how to bring
`before-alias` to one block". Until that is done, no burst, no aim and no step hits on a loose heap.

---
## Two boots with SD removed, two different Z values: neither the SD nor sleep explains Z (2026-12-13 10:32 and 10:44)

`PLACE-48` · 2026-12-13 · measured (`logs/20261213-103210-509Z.log`, `logs/20261213-104445-033Z.log`) · section published without ID on 2026-12-13, numbered PLACE-48 on 2026-12-14 (the ID PLACE-47 was taken the same day by the entry "Sleep is drained") ; carries the correction of PLACE-31

`logs/20261213-103210-509Z.log` (`n2-sd`) and `logs/20261213-104445-033Z.log` (`n2-veille`). Both
boots had the SD card removed; the second also went through a game sleep, from which
we exited before the shot. The operator **rebooted between the two** (correction of 2026-12-13:
an earlier version of this entry spoke of the same boot, that was false).

| time | SD | sleep | `start` | `burst` | verdict | Z |
|---|---|---|---|---|---|---|
| 10:32 | removed | no | 0x14000 | 0 | `aliased` | 2 |
| 10:44 | removed | yes | 0x18000 | 0 | `miss=total` | 3 |
| 10:44 | removed | yes | 0x40000 | 1 | **`aliased`** | 2 after a burst |

- **The SD does not explain Z.** With the card removed, the zone made two pages once and three
  pages the other time: the hypothesis "SD absent -> Z=2" falls, and Z therefore varies from one boot to the next at
  equal configuration.
- **The free level does not predict Z**, once again: 0x14000 in both cases, two different Z values, and the level moved again between the two attempts of the second boot.
- **A crossed sleep breaks nothing**: pin qualified (`pinCost=6960`), full dose
  (`group=0x2ff0`), 7/7 steps, and the sweep absorbed the change (one missed `burst=0`, one
  `burst=1` that hits, 20 s). The loader answered only after 11 s of waiting, which dates the
  game resume, not the boot.
- **What this does not say**: sleep was not isolated (two identical boots would be needed, one
  with sleep, the other without). But the practical conclusion does not depend on the answer: search at
  every attempt, which the plan already does.

**Correction of PLACE-31, verified the same day.** This entry claims that every expressible aim
is `≤ 0xFED`, therefore of the `N=1` family. This is false for the multi-piece transport: a descriptor
length is capped at `0x800` per message, not per path, so `0x1670` (3 pieces) and
`0x2670` are expressible, and `0x1670` is the aim the console ships. Enumeration on the model
`d = N·0x1000 + k·0x600 − c·0x330` (`N ≤ 5`, `k ≤ 7`, `c ≤ 4`), starts `+0x20` against any
smaller distance:

```text
0x340 → 0    0x670 → 0    0x9A0 → 0    0xCD0 → 0    0x1340 → 0    0x1670 → 0
0x2340 → 24   0x2670 → 26
```

The conclusion of PLACE-31 therefore holds and widens: `0x1670` is safe against any smaller
geometry, which is the delivered mode. It is `0x2340` and `0x2670` that carry the starts
`+0x20`, i.e. the only combination that can write a block pointer toward the NAND, one more
reason not to restore the `0x2670` rung.

---
## `0x670` fires short three times on one boot, and the shorter payload does not move the zone (2026-12-13)

`PLACE-32` · 2026-12-13 · measured (`logs/20261213-095503-746Z.log`, session `n2-controle`,
`LADDER_START_RUNG = 0`, `LADDER_CONFIRM_SHORTS = 3`, `LADDER_MAX_RUN_PAGES = 3`)

One boot, four attempts, the delivered ladder starting on the short rung:

| attempt | aim | pieces | start | before-alias | verdict |
|---|---|---|---|---|---|
| 1 | `0x670` | 2 | `0x10000` | `0x4000` | `original · miss=total` |
| 2 | `0x670` | 2 | `0x40000` | `0x4000` | `original · miss=total` |
| 3 | `0x670` | 2 | `0x44000` | `0x8000` | `original · miss=total` |
| 4 | `0x1670` | 3 | `0x44000` | `0x8000` | **`aliased`**, slot 0 |

The four waves are `gate=accepted`, `step=7/7`, `dose=4/4(8ch)`, `trigger=0x2eec02`, canary
intact (`canary=0/7`, `0/8`), `slots=1/1 intact`, zero `displaced`.

- **Z = 3 pages, stable on the boot.** Three shots at `0x670` return `miss=total`, which is the expected
  short shot: the distance is `0x1670` and the aim stops `0x1000` below the array.
- **The shorter payload does not change the zone.** At `0x670` the wave carries only one path piece
  instead of two, so one fewer class 54 slab (`0x800`, one page), and the three freed slots are
  not even launched (`PATH_SPARE_PHASE = "dynamic"`). This term does not move `Z`:
  the shorter composition is not enough to make the run go to two pages.
- **The control is green.** `0x1670` aliases on the attempt immediately following the three short
  shots, on the same heap: the chain always places its buffer at the calibrated distance, so a future
  failure at `0x670` after a burst will be attributable to the burst, not to a degraded boot.
- **The miss is free**: three attempts at `0x670` cost one boot and leave
  `STATE IS SAFE TO RESTART`. This is what makes the N=2 plan loop fundable.

Consequence for the next agent: the only remaining lever to reach `0x670` is the one that
removes a page from the zone (held class 2 burst, ALLOC-11). Neither the aim, nor the dose, nor the
payload length moves `Z` on this build. The open question remains whether the burst page
is indeed the one the class 42 slab recovers, and whether `Z` stays at 2 from one attempt to the next.

---
## The safe aim is not `0x340`: the whole `N=1` family avoids the pointer zone, and the first cold attempt asks for `0x9A0` (2026-12-11)

`PLACE-31` · 2026-12-11 · derived (S2 module `FUN_001bda60`, `FUN_001be500`, `FUN_001bea20`; `FLOOR-SWEEP`; WAVE-30/32; full analysis in [`../AIM-SAFETY.md`](../AIM-SAFETY.md)) · **corrected by PLACE-48 on 2026-12-13**: "every expressible aim is `N=1`" is false for multi-piece transport (`0x1670` and `0x2670` are expressible, descriptor length is capped per message and not per path); `0x9A0` is an unimplemented proposal, the first delivered rung is `0x670`

**The exact danger.** A `0x30` way carries `+0x00` offset, `+0x08` length, `+0x10` state, `+0x11` valid,
`+0x12` dirty, `+0x13` busy, `+0x14` tag, `+0x18` block id, `+0x20` pointer, `+0x28` length. The
18-byte header writes `offset = 0x1400000`, `length = 0x41…41`, `state = 1`, `valid = 0`.

- Started at `+0x00`, it leaves `+0x18/+0x20/+0x28` intact; `valid = 0` makes the block resolve by
  id, that is the alias. Even on a dirty entry, the flush takes the `valid = 0` branch and clears
  the entry instead of writing the pointer (`FUN_001bea20`).
- Started at `+0x10`, it sets `state = 0`: lookup and flush ignore the entry.
- Started at `+0x20`, it replaces `pointer = 0x1400000` and `length = 0x41…41` while leaving
  `state = 1`, `valid = 1`, `dirty = 1`: the flush writes arbitrary memory to the NAND.
  It is the only start that deserves "brick".

**The alignment proof.** `d = N·0x1000 + k·0x600 − c·0x330` and `0x1000 ≡ 0x10`, `0x600 ≡ 0x330 ≡ 0`
mod `0x30`, so `d ≡ N·0x10 (mod 0x30)`. For an aim of `N_a` and a distance of `N_d`,
`delta ≡ (N_a − N_d)·0x10`. The start is `+0x20` only if `N_a − N_d ≡ 2 (mod 3)`. The trigger
transport refuses a descriptor `> 0x1000` (`0xCE01`), so `aim ≤ 0xFED`, and the smallest distance
`N=2` is `0x1340`: **every expressible aim is `N=1`**. Against `N_d = 1` the difference is zero, the
start is `+0x00`. Against `N_d ≥ 2` the shot is short (`d > aim`), there is no crossing. The
first aim that can cross at `+0x20` is `0x2340` (`N=3`) against an `N=1` geometry; it is the production
aim, not the solver one.

**What follows.** The aims `0x340/0x670/0x940/0x9A0/0xC70/0xCD0/0xF40/0xFA0` are all safe. The
first attempt of a run loads `n = f+7` instead of `f+9` (`WAVE-30`), i.e. `T = f+2`, so `c = 2`:
its aim is `0x9A0`, not `0x340`. A single attempt at `f=0` with `aim 0x340` (`SWEEP_MAX_F = 0`) is therefore
a guaranteed miss of `0x660` (`WAVE-32`), not a placement mystery. `0x9A0` is the best first
rung: one long guard, `T=2`, path copy `0x9B3` (class 56, not page-native), worst crossing
`+0x660` in chunk 1 of the same content storage (layer 1, clean). `0x340` with two long guards
(`T=4`) remains the hot rung.

**The bounds not to cross.** `T ≤ 4`: five chunks fill page `P` and the scratch carves
the page above. A short guard (`0x2F0`) makes a class 41 copy of 3 pages, which can steal the run:
the dose must stay even (`T=2` or `T=4`). And `T ≤ 4` protects only `P`: if the head of class 42
is a partial slab above the array, even `T=1` writes above. Placement `N=1, k=0` remains
the prerequisite, and that is where the fork builds (hole, pressure, blockers, synchronizer, span) what
our early chain hopes for.

**Falsifiable prediction.** On an `N=1, k=0` boot, first attempt at `0x9A0` -> `aliased` at slot 0. On
a hot first attempt (`c=4`), `0x9A0` crosses by `+0x660` into chunk 1 (invisible to slot 0) and the
`0x340` rung must hit. On `N ≥ 2`, `0x9A0` is short and changes no slot.

---
## The recycled victim takes the LIFO head, not an index: "chunk 0" holds by the carve, and the aim does target chunk 0 of class 51 (2026-12-10)

`PLACE-30` · 2026-12-10 · derived (allocator report §2.3, `nameVictim` and
`classifyTargetCost` in `examples/probe-solver.mjs`,
[`../../src/core/helpers/fs-heap.mjs`](../../src/core/helpers/fs-heap.mjs))

**The fork cannot answer.** `recycleVictimChunk` does not exist in any fork of the repository
(`grep -rn recycleVictimChunk llm/resources/`: zero results), nor does "chunk 0". The fork
places its victim by a fabricated hole: chunk holes that do not break the span topology
(`stage2-placement.cjs:801`), refill of the hole edge (`:1073`, `:1128`), `pinReservationOwner`
(`:583`). The sentence `OPEN-QUESTIONS.md` cites is our own log, `probe-solver.mjs:5164`, and the
function that produces it is `nameVictim`, a LIFO recycling of our own making.

**Two meanings, two origins.** Decoding names the chunk by its address: bottom of the slab, stride
`0x600`, `chunkIndexFromAddress` (`fs-heap.mjs:14-16` and `:53`). Recycling, for its part, takes the head
of the LIFO (`probe-solver.mjs:1848-1900`): the chunk the close just pushed, whatever
its index. Neither knows the other; it is the log line that equates them.

**They coincide by the carve, not by definition.** The boundary is the open that
`classifyTargetCost` reads as `front` (`delta >= expected + 0x800`, `probe-solver.mjs:909-916`), therefore
the one that carved a new slab, and a new slab sets its cursor on chunk 0 (report §2.3).
Remove that reading and the equality has no support: the recycling gate does not replace it,
a delta from `0x10` to `0x140` certifies "a class 51 chunk came back", never its index.

**The targeted byte is the first of the target chunk 0.** `TRIGGER_AIM = 0x340` starts from chunk 4 of the guard
page (`0xCC0`) and lands at `P + 0x1000`, base of chunk 0 of the class 51 slab; chunk 4 of
that slab would be at `P + 0x2800`. `c = 4` names the source in stride `0x330`: rereading it in `0x600`
manufactures the offset, and it is this cross-reading that produced the statement "the 4th chunk of the slot".

```text
guards (class 42, 5 × 0x330)   0x000 ─ 0x330 ─ 0x660 ─ 0x990 ─ 0xCC0 (copy buffer)
                                                                │ + 0x340
victim (class 51, 8 × 0x600) P+0x1000 ─ P+0x1600 ─ P+0x1C00 ─ … ─ P+0x2800 (chunk 4)
                                ^
                                the aim lands on chunk 0, not on chunk 4
```

**Consequence for track C.** Three already measured facts frame the only case that would break the
statement, and none corrects it: `ALIAS-39` (the recycled chunk was chunk 0 of the mix front,
pages too high), `PLACE-21` (fill dust can steal the LIFO head), `PLACE-24`
(the three-page extent exists elsewhere and best-fit takes it). What is missing is neither a
model nor a knob, it is a reading: `describeSlab({chunkAddress: fsMemory.array})` returns
`index` and `slabBase` (`fs-heap.mjs:198`), so `index !== 0` refutes the statement without knowing anything about
`P`. The page itself is measured with `c` and `m` of the shot artifact, which finds the buffer by reading
under the array.

**Falsifiable prediction.** On a hit, the shot-artifact filler ends exactly at the array
(`m = 1`) and `describeSlab` returns `index = 0`. A filler that stops `k × 0x600` below the array says
that the boundary took chunk `k` of the slab, not chunk 0; an `m > 1` says the page is
wrong, which is already the verdict of `PLACE-24`.

---
## Best-fit is confirmed: pressure is right, but the 0xD0 groups opened between it and the edge replant the bins it just emptied (2026-12-10)

`PLACE-29` · 2026-12-10 · derived (ALLOC-68 for the rule, `buildGapAndPressure` in
`examples/probe-solver.mjs`, logs `145540` and `145631`)

**The missing rule.** ALLOC-68: the edge's 1-page request takes the head of the smallest
non-empty bin; the victim slab's 3-page request takes the head of the smallest bin `≥ 3`,
i.e. the residue the split of P has just planted just above it (bin 3 for a 5-page hole, bin 4 for 6; a 4-page hole is not enough, edge + P + slab = 5).
The intended sequence has only one condition: at edge time, bins 1 and 2 are empty and the
hole is the smallest remaining extent.

```text
6-page hole  [ g0 g1 g2 g3 g4 g5 ]
edge  1 page  takes g0          leaves [ g1 .. g5 ]  at head of bin 5
P     1 page  takes g1          leaves [ g2 .. g5 ]  at head of bin 4
slab  3 pages takes g2,g3,g4    leaves [ g5 ]        at head of bin 1
```

**What our 0xD0 groups do to this sequence.** A group requests 3 pages. By best-fit it
targets extents of 3 to 5 pages before the hole, and each split plants its residue at the head of the
corresponding bin:

| served extent | what remains | where |
|---|---|---|
| 4 pages | 1 page | head of bin 1, ahead of any older block |
| 5 pages | 2 pages | head of bin 2 |
| 6 pages (the hole) | 3 pages | the bottom of the hole becomes a live slab |

The edge, opened **after** the groups, therefore takes the head of bin 1 as soon as a group has bitten a 4-page extent: a group residue, not the bottom of the hole. And if a group has bitten the hole
(`6 → 3+3`), it is the bottom of the hole that is a live slab and the rest that is free. Both
effects break adjacency without any counter moving: the 3 pages the victim wants
still exist, but they are no longer at `P+0x1000`.

**The fork order does not have this step.** `probe-reserved-gap.cjs` does hole -> pressure ->
reservation; its blockers only prevent coalescence, not replant residues.
Our port interleaved `PRESSURE_GROUPS = 20` (60 pages of 3-page requests) between the 40-page pressure and the edge, for a session budget reason: it is this displacement that violates the
rule, not the rule failing to describe the geometry.

**The PLACE-27 logs confirm it without saying so.** `145540`: pressure `settled=0x29340 exact`
(40 pages + 11 arenas), groups `0x3c400 exact` (60 pages + 3 arenas), edge `0x5e0 exact`
(33 chunks + 1 arena), then `free=0x1241f0`, i.e. 292 pages still free; `parked=2/2`,
`geometry=proven`, `readback=original`. These amounts are identical under any selection
policy: they count moved bytes, not the chosen block. The invariance of
PLACE-27 on 40 then 100 pages is therefore compatible with ALLOC-68; it settles nothing.

**The falsifiable test, at equal constants.** Invert the two blocks (groups before pressure),
without touching volumes, sessions or edge. The moved bytes are the same, so the
three `settled` must be **identical to the character**. If the mechanism above is the cause,
edge and P take the bottom of the hole and the slab lands at `P+0x1000`: `readback` moves from
`original` to `changed` or `aliased` on at least one run. If it remains `original` with the same
`settled`, the residues are not the cause and the two remaining suspects are the readback
(track E of [`../archives/OPEN-QUESTIONS.md`](../archives/OPEN-QUESTIONS.md)) and the victim slab not being a
fresh carve (T116, `f`).

**Consequence.** Stop counting pressure in pages, count it in **emptied bins**: what matters is
that bins 1 and 2 are empty at edge time and that no 3-page request passes between the split
of P and the victim slab. Any class 13 population between pressure and edge is a
competitor, not pressure.

---
## The hole and pressure are in the early chain: the close returns a real run, and the population must pass AFTER the hold (2026-12-10)

`PLACE-27` · 2026-12-10 · hypothesis (code written, not yet measured) · **conclusion corrected by PLACE-29**:
the best-fit rule describes the allocator well; it is the order `pressure -> groups -> edge` that violates it.

**The apparatus.** `buildGapAndPressure`, called before the hold, in fork order:

```text
hole burst      10 pages × 128 + 33 = 1313 objects (0xA420 of chunks)
close           returned object by object (session stays, then closes)
edge            33 objects, one page request: this is what materializes the parked pages
pressure        40 pages = 5120 objects (0x28000), held until the wave
```

Each step is a settled bracket: the log carries `settled=` and the expected amount, so the
`close` of the hole says directly whether it returns its pages (a zero delta means "parked").

**The budget.** An arena carries 480 objects, so the hole takes 3 sessions and pressure 11; the
hole returns its 3 as soon as its objects are closed. With the 4 sessions of the chain (reader, arena, two
windows) we are at **19 at peak, capped at 20**, against the 27 that froze the 13:40 drain
(ALLOC-65) and the 39 that kill the console.

**The role of each, as understood now.** Pressure eats extents from smallest to largest; without a hole, it is enough that it has eaten the 1, 2 and 3 pages for the smallest remaining to be ≥ 4 pages, for P to take its bottom and the front to take the slice above.
The hole is therefore not a prerequisite: it is the **margin of error** of the calibration, since pressure
that exceeds a 4-page extent cuts it into 1 + 3 and creates a competitor.

**Measured on 2026-12-10 (3 runs, `143732`, `143823`, `143842`), and two corrections.**

1. **The close does materialize the run.** `Closing the gap burst: closed=0/1313 settled=0x-a420`
   on the three runs: the 1313 chunks return, so the pages of the closed burst are returned to
   free space and not parked. The deferred-return unknown is lifted: the hole builds a real run.
2. **The amounts are exact when sessions are counted.** `0xA960` at the burst (1313 chunks
   `0xA420` + 3 arenas `3 × 0x1C0`), `0x5E0` at the edge (33 chunks + 1 session), `0x29340` at
   pressure (5120 chunks `0x28000` + 11 arenas `0x1340`). `SESSION_BYTES = 0x1C0` is therefore in
   the expectations, and three `MISMATCH` of the first attempt were only that omission.
3. **The `keep` must pay for the population, otherwise it starves it.** The three runs read
   `Holding below the keep: bulk=0 fine=0` (the free space was already below the keep) then
   `135 lights cached, no-front floor` in the window, and **no victim in three**. The hold stop
   level is a level in bytes: 160 KB of pressure taken before it is enough to cross it,
   the lake is never paid, the window drains a refilled cache and never reaches a front.
   The population therefore moves **after the hold, before P**, and the order becomes
   `drain → hold → hole → pressure → P → window`.

4. **Corrected and measured (3 runs, `144426`-`144536`)**: with the `keep` increased by the cost of the
   population (`0x29340` = 40 pages + 11 sessions), the crossings return: fronts at **61**
   and **153** lights, two victims out of three runs, window track at 197 lights; and the run
   of 15:45:47 renders **`geometry=proven`** then `readback=original`: **fifth proven miss**.
   The 40-page population therefore did not remove the 3-page competitor.
5. **The budget to go further.** 40 pages cost 11 sessions (3.75 pages per session:
   480 objects of 0x20 per arena). 64 pages would cost 18, and the peak would rise to 23 out of the 27
   that freeze. The effective lever is **class 13** (cmd 1200, 59 objects of 0xD0 = a 3-page slab):
   each group fights exactly for 3-page extents, and 8 groups grouped
   on one arena (472 objects = 24 pages) cost **only one session**.

6. **Seventh proven miss, and the bar was not the cause (2026-12-10, 15:56).** Hole of
   **6 pages** (801 objects, `0x67a0` exact), edge moved **after** pressure and groups,
   100 pages held, peak 19 sessions: `f=0 repeat=0` returns `geometry=proven`, `parked=2/2`,
   `dose=page`, `readback=original`. With three hole sizes, two edge placements and two
   pressure scales, the miss is invariant: **the best-fit law as carried does not describe our geometry**, and stacking pressure does not correct it.
7. **The 15:56 crash is a teardown, not a shot.** Run 1 (no wave): `Cleanup complete` then
   `Executed successfully`. Run 2 (one wave): the last line is
   `Summarizing the run: entry=0x18a6b0 targets=1 permanent=0x493`, then nothing: the console
   dies in the release of the wave handles, after a full sweep, not during it.

**Files.** `examples/probe-solver.mjs`: `GAP_PAGES`, `GAP_EDGE`, `PRESSURE_PAGES`,
`SESSION_CEILING`, `openPopulation`, `closePopulation`, `buildGapAndPressure`.

---
## The fork pin is neither `0x3530` nor another class: 128 `cmd 400` objects, one page, and a hold the release never touches (2026-12-10)

`PLACE-28` · 2026-12-10 · sourced (reread of the embedded fork, no run)

**The composition, chunk by chunk.** The fork pin is ours.

```text
pinReservationOwner()                       stage2-placement.cjs:583
  openDomainObjects(owner(state.group), 400,
                    class2ObjectsPerPage,   = stage2Reservation.PAGE_OBJECTS = 128
                    'Pin reservation owner and trailing page')
  check(beforeFree - heldFree === 0x1000,
        'Reservation-owner anchors did not consume exactly one page')   :590
```

Command 400, 0x20 per object, 128 objects, one page, and the fork itself forbids anything
other than 0x1000. On the payload side it is `DEVICE_OPEN_CMD`, `OBJECT_BYTES`, `PAGE_OBJECTS`: same
burst, same count.

**`0x3530` is not the pin.** `pinAllocationBytes = 13616` is declared
`probe-reserved-gap.cjs:46`, and its four uses all target `cmd 200`:
`stage2-placement.cjs` lines 937, 1009 and 1032 multiply the constant by `targetPrimerHeavy`
just after `openDomainObjects(root, 200, …)`, and line 794 passes it to saturation under the name
`heavyBytes` (with `dataFilesystemAllocationBytes` = `0x1DA0` as `lightBytes`, the cost of a
`cmd 2`). The name is a leftover: `0x3530 = 3 × 0x1000 + 0x530`, i.e. 3.32 pages, and not 6.6, the
prompt having divided by 0x800. A 0x1000-byte pin cannot cost 0x3530, and an amount not aligned to
the page does not describe a page pin.

**The page the wave releases is the reservation page, not the pin.** The fork builds P with
128 `cmd 400` objects (`reserveSynchronizedGroup`, temporary then 127 permanent on the group domain) and
installs the release from those objects: `installReservationReleaseRequests(objects)`,
or, on the resident VM path, `prepareReleasePatches` which copies the handles of
`addresses.synchronizerBase` and `deviceBase`. `state.group.anchors` is never closed before a
wave; `closeGroup` closes only the outer object and the owner. The pin is therefore, in the fork too,
a second held page: it arrives **after** `openPersistentTargets`, therefore above the span
the targets just filled.

```text
fork    [fence] [P : 128 reservation objects] [target span 15 × 0x600] [pin 128 objects]
                  ↑ released before the guards                  ↑ held, never released

us      [edge]  [P : 1 permanent + 127 children] [victim slab 3 pages] [pin 128 objects]
                  ↑ closed by the wave (pageBlock)             ↑ held, never released
```

**The verdict on the anchor.** `P + 0x1000` designates the first page above that of the 128
class 2 objects, in both codebases, and that is where the span starts by construction:
P is full (1 permanent + 127 children, `Filling page P: children=127 settled=0xfe0 exact`), so
the pin cannot fall back into it and the release only ever returns P. Nothing is shifted. The pin
leaves the suspect list: the remaining link is the second adjacency premise (is the victim slab really the page above P, PLACE-24) or the readback measurement (track E of
[`../archives/OPEN-QUESTIONS.md`](../archives/OPEN-QUESTIONS.md)).

**What remains unproven.** The pin page address is read by no one, neither in the fork nor in ours: only the 0x1000 expense is verified. A first-fit could carve it elsewhere than
just above the span. This does not change the anchor, since only the page the release
returns matters, but it forbids writing "the pin is at P + 0x4000".

**Falsifiable prediction.** Removing the pin step from our early chain must change neither the
`charges` of the guards, nor the `dose`, nor the `readback` of an attempt. If anything moves, the
pin page was the one P releases, and that reading is false.

**Files.** `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`
(`pinReservationOwner`, `reserveSynchronizedGroup`, `installReservationReleaseRequests`,
`refillNativeLinkRelease`), `.../probe-reserved-gap.cjs:46` and `:794`,
`.../stage2-reservation-plan.cjs` (`OBJECT_COUNT`, `RESERVATION_BYTES`),
`examples/probe-solver.mjs` (the pin bracket, `pageBlock`), logs of 2026-12-10 15:56.

---
## The early chain is faithful to its design, but three of its controls measured nothing: `single` does not discriminate, the pin holds nothing, and the adjacency law is a best-fit bet (2026-12-10)

`PLACE-26` · 2026-12-10 · derived (audit of the code and logs `132541`, `132623`, `135545`, `135652`)

**What is sound, verified piece by piece.** The hold first (keep `0x1e1000`), P at the head of
what it leaves, the 600 ms dust cover (`VICTIM_HANDOFF_SETTLE_MS`), the two extra anchors,
the three take attempts, the 400 ms between two passes, the budget of two passes at the floor,
the release gate (`back=0xfa0` = one page minus four opens). The chain
does what `EARLY-VICTIM-REDESIGN.md` §4 describes.

**What does not hold.**

1. **`single` cannot discriminate, by construction.** An object open costs `0x20` if it
   takes a freed slot of P, and `0x20` also if it carves a page then takes a chunk from it (the page
   `-0x1000`, its 127 free chunks `+0xfe0`). The cost therefore says nothing about the slab. And in the
   logs it reads `-0xfe0`, the interval-minimum artifact (ALLOC-67), not a cost.
2. **The pin holds nothing.** 128 `cmd 400` objects, one page, in the fork as here, and the release
   never returns it (corrected by PLACE-28: the page the group releases before its guards is
   the one of its 128 reservation objects, not the pin page). Its gate never
   stopped anything. Its `0xfe0` was not a heap fact but the interval artifact (ALLOC-67):
   settled, the pin reads **`0x1000 page` on the three runs of 15:15**, so the page is indeed carved,
   and it is the `single` reading (`0x20`) that changed meaning at the same time.
3. **The adjacency law is a best-fit bet.** The allocator takes "the smallest adequate size, then the head"
   (`FS-S2-ALLOCATOR-REPORT.md`). The class 51 slab asks for three
   pages: if a three-page extent exists elsewhere, it wins. The design writes "its slab IS the
   head, P + 0x1000"; this is true only if no competitor exists, and the early chain has
   no pressure to ensure it. The four proven openings and four misses are that.
4. **f = 0 is one more bet**: the attempts `dose=chunks` (`0xc20`) show that a partial
   class 42 slab served the guards.

**Consequence.** Two fixes, in this order: the settle (done, ALLOC-67, and the field confirms:
2 to 4 polls, `moved` 0 to 3, so the host settles in 20-60 ms) so that the four brackets of the chain
say what they claim, then pressure (the apparatus of the late
chain, or the late chain itself), because the only thing missing from adjacency is one fewer
competitor.

**Files.** `examples/probe-solver.mjs` (`runEarlyVictimPlacement`, the pin bracket),
`examples/probe-solver-f.mjs` (`settledLevel`), `tools/test-solver-settle.mjs`.

---
## The synchronizer invariant, enumerated: the permanent object must occupy the LAST slot of the page; index 64 held only up to 64 holes (2026-12-10)

`PLACE-25` · 2026-12-10 · derived (enumeration in `tools/test-solver-synchronizer.mjs`)

**The mechanism.** The burst that builds P opens 128 class 2 objects, keeps one (the permanent)
and withdraws the other 127; the 127 children then close the page. The kept chunk is used to
prevent P's slab from dissolving on retire: a class 2 slab without a live chunk returns its
page, and the fill would then carve the page at the head, not P.

**The invariant.** The allocator serves the free slots of the partial slab before carving a fresh
page. The index of the permanent object must therefore be at least equal to the number of holes in the partial
slab. This count is not readable via IPC and covers 0..127: only the last slot of the page
holds for all states.

```text
index 127 : all 128 states keep the permanent object in the first fresh page
            slot = 127 - holes, from 127 (0 holes) to 0 (127 holes)
index 64  : 65 states hold (holes 0..64), 63 lose the page (holes 65..127)
            beyond that, the permanent object is in the partial slab, at a slot nothing names
```

**What the original comment supposed.** Index 64 was justified by "inside the
burst's first page". That is true at `priorHoles = 0`, and false from 65 holes. The comment of the
span branch, however, already announced 127 ("the permanent stays in the first fresh page whatever
the entry state"): the code and its own comment contradicted each other.

**The consequence.** `ORDER.synchronizerPermanent` takes `SYNCHRONIZER_PERMANENT_INDEX` (127), in
both branches. The fill arithmetic does not change: 127 children plus one permanent still make 128 slots.
The slot of the permanent object moves (the last allocated instead of the 65th), which
only the retire log shows.

**What this does not prove.** That the fresh page of the burst is the one the wave targets: it is
the P / victim slab adjacency (PLACE-23, PLACE-24), and the fabricated hole remains the next
work item. This point only guarantees that P does not dissolve between the retire and the wave,
which was a necessary and unverified condition.

**Files.** `locateSynchronizerPermanent` and the constants in
`examples/probe-solver-f.mjs`, the call in `examples/probe-solver.mjs`, the enumeration in
`tools/test-solver-synchronizer.mjs`.

---
## The adjacency gate returns its verdict: four attempts PROVEN on the day's logs, four misses; the page above P is not the victim slab (2026-12-10)

`PLACE-24` · 2026-12-10 · derived (replay of logs `132541`, `132623` and `135652` by `judgeAdjacency`)

> Corrected on 2026-12-10, same day: the dose band certifies the **page**, not the full frame.
> The `0x1610` reading is a valid frame whose decisive reading fell between the two
> guards; the four chunks are certified by parking, not by the load.

**What the gate reads, and why these five readings are the proof.** No address is
readable (`cmd 1009` has no free-page counter for `expHeap`, and a byte total
does not count pages when slabs keep free chunks). The proof is therefore a
system of measured locals, which together with allocator rules hold adjacency:

| premise | reading | band | what a gap means |
|---|---|---|---|
| `release` | what the apply burst returned | `0xD00..0x1100` | less: the page did not leave its slab; more: a larger block came back, the 0x1000 step falls |
| `churn` | the window close->guards | `|x| ≤ 0x800` | a page returned AFTER ours would pass to the head and be taken |
| `clones` | the cost of guard clones | `|x| ≤ 0x800` | a clone that carves a page takes the head before renames |
| `dose` | the window load of the guards | `0xF00..0x1D00` | a page was carved in the window; below that, the guards were served by a partial slab |
| `parking` | handlers still in the service at shot time | `parked = expected` | a handler that came back returned its chunks |

The load certifies only the **page**: the number of chunks it contains depends on when
the decisive reading falls, and that reading can slip between the two guard allocations. The four chunks are certified by the parking snapshot: a handler whose completion byte
is still zero has not come back, so its two chunks were alive when
the trigger took its fifth. A load of `0xCC0` (four chunks, no page) remains refused:
it says the guards were served by a partial slab, so the fresh slab does not exist.

**The replay.** The 28 sweep lines of the two crossings of the day, passed through the function:

```text
14:26:23  f=0 r=0  parked=2/2  charges=0x1c10,-0x80  readback=original  -> PROVEN
14:25:41  f=0 r=0  parked=2/2  charges=0x1610,-0x80  readback=original  -> PROVEN
14:56:52  f=0 r=0  parked=2/2  charges=0x1610,-0x80  readback=original  -> PROVEN
15:15:48  f=0 r=0  parked=2/2  charges=0x1610,0xcf0  readback=original  -> PROVEN
the other 24                                                           -> unread:release
```

The following attempts are `unread` by construction: they carve the page their
predecessor returned, so the release premise is not readable there. Only the first
attempt of a wave has the geometry the aim supposes (the sweep comment already says it,
WAVE-23).

**The conclusion.** Four attempts held the five premises and missed. The premises cover
"the guards carve a fresh page, it is the one of our release, with four chunks in it".
The only link the gate does not cover is that of PLACE-23 (a): that the class 51 slab of
the victim is the page just above. It is therefore not on this build, and that is what
remains to build.

What the proof still does not cover, to say it clearly: the aim arithmetic beyond
the dose (the trigger's 5th chunk follows f=0 plus four chunks, by class LIFO), the
victim location, and the allocator rules themselves (list head, split from the bottom), which remain host facts and not per-run readings.

**Files.** The pure function and its bands in `examples/probe-solver-f.mjs`
(`judgeAdjacency`), the call and the `geometry=` line in `examples/probe-solver.mjs`, the host
cases in `tools/test-solver-adjacency.mjs`.

---
## Two adjacencies in LIFO order, and a keep measured in CLASS free space: clean f = 0 misses on the best boot of the day without anything proving P touches the victim slab (2026-12-10)

`PLACE-23` · 2026-12-10 · derived (logs `132541`, `132623`, and the arithmetic of allocator report §2.2-2.3)

**The measurement.** Two runs cross and fire, both miss. The repetition differential at f=0:

```text
14:26:23  repeat 0  parked=2/2  dose=page    charges=0x1c10  free=-0xb0  readback=original
          repeat 1  parked=2/2  dose=page    charges=0x1c80  free=-0xb0  readback=original
14:25:41  repeat 0  parked=2/2  dose=page    charges=0x1610  free=-0xb0  readback=original
          repeat 1  parked=0/2  dose=chunks  charges=0xc20   free=-0xb0  readback=original
```

The level returns identically (`free=-0xb0` four times), so the state the counter sees is
stable between two attempts. A repetition buys nothing: either the failure repeats identically,
or parking breaks. And 14:26:23 is the healthiest boot of the day (drain at 18 lights, hold of
241 + 128 objects), so the configuration the pipeline was designed for: clean f=0 misses anyway.

**The derivation.** The aim requires two adjacencies in a row:

```text
(a) the victim class 51 slab is the page just above P
(b) the guard page is P, the one the release just returned
```

Each is a bet on the buddy list: smallest adequate size, then the head (LIFO). So
(a) is true only if **no 3-page block is free elsewhere** at front time, otherwise the
carve takes that one instead of splitting the range above P. (b) is true only if P is the
head of the 1-page list, therefore the last page returned.

But the pipeline drives a **class** free space: `c5` counts free chunks in slabs, and the
keep of `0x1e1000` is mostly that, not a page-native range. A "hold" that brings the
counter back to the keep therefore says nothing about the state of the buddy page lists. Condition (a) is
established nowhere.

**Consequence for the next agent.** Do not tune f before forcing adjacency. PLACE-22 has
already shown that class-42 exhaustion comes from pipeline volume and that the carve follows the slab state; PLACE-23 adds that even with f=0, full parking and one loaded page, the hit is not
acquired because the carved page is not necessarily P and the victim slab is not
necessarily above. Both are forced by release discipline (no free 3-page block at
front, no free 1-page block except P at guard time), not by wave composition.

---
## Early victim: the window opens (crossing 7, budget intact) but P requires a PRIOR class-42 exhaustion; without volume, nothing eats the old slab and getentry serves a hidden scratch (carve=0x0) (2026-12-09)

`PLACE-22` · 2026-12-09 · measured (5 runs, logs `151608`-`151645`, probe `examples/probe-victime-tot.mjs`)

The redesign placement probe (step 1 of plan §9 of `EARLY-VICTIM-REDESIGN.md`) ran
5 times, the first on a full reboot:

- **The window exists and the economy holds**: fresh boot at the bottom of the U curve (c7=0x7),
  crossing at **7 lights** for 0x24c0, ~3.7 MB remains. The §7 arithmetic of the design is
  confirmed on the shallow boot: the ALLOC-50 wall disappears from this chain.
- **The §10 line "6 opens + 1 getentry -> the fresh page" is false outside its context**:
  in the solver chain, those 6 opens arrive AFTER ~8000 volume opens that have already eaten
  the old class-42 slab. The redesign removes volume, so nothing exhausts that slab anymore:
  getentry serves a hidden scratch (`carve=0x0`, log 151608) and **P does not exist**; the
  victim cannot land at P+0x1000. On the 2nd run (slab started by the 1st) the carve reads
  `0x6f60` (~7 pages): the carve shape follows the slab state, it is not a constant.
- **Implementation consequence**: the early-victim chain needs a class-42 instrument
  BEFORE the window, and v2 addressed it poorly: its front@0 read `0x3c50`, the ECHO OF
  THE CREATIONS of the landing scratch, not a slab death (the `0x330` slab makes one page,
  five chunks, HEAP-PLACEMENT-MODEL; reading confirmed by the sign correction), and
  getentry still served hidden (`carve=0x0`, log `152815`). v3 uses the census (24 held opens, one delta per line), the CLASS counters on spawn, and
  measures the victim in all cases; the verdict requires both readings on the same
  attempt.
- **v3 settled it (3 boots, signs corrected, ALLOC-52)**: 24 held opens read `+0x2c0`
  each WITHOUT a page event; held opens NEVER dry the class-42 freelist in a row; the serial spawn reads `carve=0x0` with empty movers ×3 (the transient scratch served then returned without a trace); the victim at the first crossing reads
  the construction without pages ×3 (the drain echo refills the cache in tens of ms); and ONE fresh victim (pages +
  `c6 -0x200`, ~0x5fe0) is measured in the window of a MINI-front (run `153707` E2).
  The serial carve of P is structurally out of reach; it requires wave parking,
  step 2.
- **The heavy signature, finally measured**: construction `c5 -0x1b30, c6 -0x200` on THREE
  boots in a row (the fresh marker = the pages above, ~`-0x4B30` total; corrects
  the reading "cold-cold = fresh" of ALLOC-49); the readback (step 2) remains the only
  verdict on the order of the K-arrays.

---
## The fill->victim handoff was indefensible: fill chunk dust could steal the LIFO head in the window (~2-5 % per boot); the 600 ms dust cover closes it (5e450f0) (2026-12-09)

`PLACE-21` · 2026-12-09 · measured (documented race + measured lag)

The fill->victim handoff (nameVictim: close of the fill front -> open of the victim, ~30-50 ms)
had only its own speed as defense. The construction transients of the last
fill opens come back deferred (the echo, measured lag ~0.3-1 s, `ALLOC-47`) and land
at the HEAD of the class-51 free-list: any transient that lands in the window becomes the
LIFO head in place of the front chunk; the victim would recycle the transient, its array would land
one chunk farther, and the aim would miss silently. Volumetry: the fill
produces ~0.8 transient (16 opens × ~1/20), landing spacing ≈ 1-2 s, the
window ≈ 30-50 ms -> ~2-5 % per boot admitted, with no downstream diagnostic (the guards burn the
boot). The documented race: the 16:43 of 2026-12-08 (~100 chunks repainted in eight seconds).

NO counter reads the chunk level: the free stays flat on a hidden release (hidden
chunks do not touch the pages), the class counters are at page level. The only readable defense is TIME:
`VICTIM_HANDOFF_SETTLE_MS = 600` before the close of the
front. The dust lands BELOW, then the close re-tops the LIFO, then the victim takes
the front chunk. Placement rule (same law as the fork settled oracle): the gate goes
BEFORE the release, never after; waiting after would let the dust land
ABOVE the front. The wait costs no budget: the free does not move during a pure
pause under freeze, nobody else runs.

The 6r->fill handoff remains defended by its existing poll (8×10 ms on the return of pages,
a PAGE level issue, readable on free). What the dust cover does NOT do:
it does not reduce the mix stock nor return a stolen budget; the deep-band
arithmetic remains at the admission filter.

---


## The aim has no window, and the displaced 6r broke recycling: the victim is named by a mini-crossing after the release (2026-12-09)

`PLACE-19` · 2026-12-09 · sourced

Reading of the wave code before implementing the acquisition loop (`llm/archives/ACQUISITION-LOOP-PLAN.md`,
unknown no. 1), settled with the operator.

- **The aim is a fixed distance without tolerance.** `TRIGGER_AIM = 0x340 = 0x1000 - 4×0x330`: the scratch of the
  trigger is the 5th chunk of the page carved by the guards (page P returned by the kick), and the header must
  land at chunk 0 of the victim, one page higher. The allocator report (§4) has only one integer solution
  (`k=0, c=4`) and its miss families (page ±0x1000, chunk ±0x330, array +k·0x600) are silent misses: the readback reads
  `original` and the attempt is spent saying nothing. Production does not seek a window either: it makes the run size
  deterministic and probes the rest by the aim ladder (`0x670/0x1670/0x2670`).
- **Fear of the tail falls with the hope.** A phase jet in a hidden-chunk tail cannot
  move the victim: the tail lives in the class slab cache, the victim lives at the buddy
  boundary (pages), and the buddy serves from the bottom; a hidden chunk never moves a page boundary. The
  jet only moves the need. The Solanum-style consumption profiles (PLACE-18) are therefore not
  required for the aim; the jet granularity can remain the tail, and the tail size again becomes a
  simple knob of the need (unknown no. 3 of the plan is no longer a geometry constraint).
- **The code carried two contradictory victim mechanisms.** `nameVictim` (recycling: the victim
  takes chunk 0 of the fresh boundary slab, therefore lands where the crossing carved) and the 6r displaced
  after the crossing (`c46d22a`, whose comment claims "the victim's span carves the released run's
  head"). With spanBurst still held at crossing time, the boundary slab carves at the bottom of the
  tail, `spanPages` pages too high; the recycled victim lands there and the aim writes into the head of the
  released run, dead space. The commit admitted it: "the geometry is unvalidated and open".
- **The retained resolution (Option 2, operator decision)**: the mix crosses on the unreleased heap
  (its boundary is only the witness that the arena is empty), then 6r creates the run at the last second, then
  a fill of lights reopens up to the first front. This front carves the head of the released run, its chunk 0 is
  at P+0x1000, the fill anchor keeps its slab alive and the victim (heavy) takes the chunk by the LIFO.
  The count is self-calibrating (the front names itself by its page load) and the exposure window to the game
  is that of the fill (~0.5 s) instead of that of the whole mix. Implemented in `examples/probe-loop.mjs`
  with the plan retry rules (rule 1: the entry drain releases and replays, up to 3 depth
  readings; rule 2: the mix replays with a tail of 3 held lights, up to 6 attempts).

Consequence for the next agent: probe-loop geometry is not yet measured end to end; a
`readback=aliased` would validate the whole chain (fill -> recycle -> aim), and an `original` on a recycled victim
will name either a head theft by the game in the fill window, or a miss of the page/chunk family. The recorded prediction of rule 1 (the entry drain depth is reread) remains to
be falsified by the readings of the first instrumented run.

---
## The design arithmetic is audited (volumes): the PLACE-18 literal is not fundable, the constructed design holds, the binding constraint is the deep-boot mix (2026-12-09)

`PLACE-20` · 2026-12-09 · derived

Full paper audit: [`SOLVER-ARITHMETIC-AUDIT.md`](../SOLVER-ARITHMETIC-AUDIT.md). No console run
launched; every constant is cited at its source.

- **The literal design of PLACE-18 (general free space ≈ 0 at carve, hold consuming everything) asks
  for ~503 lights**: above the hold cap (480) and the session cap (499, `0xdbdabe02` at
  the 500th). It is not fundable via cmd 2, and that is why the constructed code switched
  to freshness carve (6r): the released run needs only 26 pages, not total scarcity.
- **The design as constructed holds in the three measured regimes**: session 409-421/499
  (margin ≥ 78), wave funded at `0x964B0` against a floor `0x78000`, mix budgeted at 94
  lights at the bottom, consistent with the ~99 lights of the frozen runs of 2026-12-09.
- **The binding constraint is the mix budget on deep boot: ~31 lights against a game backflow
  measured at ~80 chunks** (~1 light short at keep 292). The correction is
  `GROOM_TAIL_PAGES` 292 -> 324 (+18 mix lights, paid by the hold, wave floors
  intact). The very deep regime (drain at the floor, keep degraded to 209 pages < 319) is
  not recoverable by sizes: it is the domain of freeze and the window, not of
  constants.

Consequence for the next agent: a `crossing=none` on deep boot despite the corrected tail
is not a volume problem; do not recalibrate, look at the state (game backflow).
The open failure remains out of budget: the dead victim at readback (ALLOC-31) is not covered
by this audit.

Scope against [`PLACE-19`](#the-aim-has-no-window-and-the-displaced-6r-broke-recycling-the-victim-is-named-by-a-mini-crossing-after-the-release-2026-12-09): this audit certifies volumes, never a geometry. The victim mechanism it describes
(6r by freshness) is the one PLACE-19 declared contradictory and replaced by the
mini-crossing of [`probe-loop.mjs`](../../examples/probe-loop.mjs); the two pipelines share the same skeleton of
constants (drain 0x110000, floors 0x7E000/0x78000, caps 480/499, lights 0x1B48/0x1C60),
so the budgets above apply to both. The probe-loop adds one unaudited line:
the victim fill, expected at a few lights (the rest of the boundary slab), capped at 64 as an
anti-drift guard; a fill that spent its whole cap (64 × 0x1C48 ≈ 0x71C00) would break
the wave floor (0x78000) and the run must be resized or skipped before the shot.

---
## The fork places its victim via a LATE-phase mix: held objects of the class cross the span boundary at hole time, not an emptied bin at entry (2026-12-08)

`PLACE-18` · 2026-12-08 · sourced

Reread of the so1anum sources after the death certificate of PLACE-17:
`llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-target-saturation.cjs`.

- **`PHASE_LIGHT = 4`, `PHASE_HEAVY = 35`**: the fork "phase mix" opens 39 objects of
  the target class, **all held until the final `cleanup()`**: ~480 KB of class 51 consumed
  just before the targets. This is not cosmetic alignment: it is a late drain,
  sized to exhaust the rest of the current span of the class.
- **The carve lands at the right time**: `placeTarget` calls `placement.releaseTargetParking()`
  then opens the 15 targets. The boundary is crossed when the only free pages are those
  of the hole, so the new span starts above P and target #1 exactly at P+0x1000. Each target open
  then costs `0x3530` exactly (pure chunks in the already carved span).
- **The fork had the same cap as us**: `heavyCapacity: 10` per session pool, with borrowed
  domains plus 3 fresh roots. It never needed more because its class remainder
  fit in ~50 objects.
- **Reread of our failure**: if our lights (cmd 2, 0x1C48) share the span class (our
  own step 1 comment says it, and the 341-light hold would already have proven it by crossing the boundary at step 4), then our "cached" targets fill the rest of the
  last hold span, a deterministic address but BELOW P, and the aim pointed into the empty hole
  while the victim was below. The 58 `original` runs fit this model.

Consequence for the next agent: the 14:01 boot settled it. The light mix
consumed 0x845E0 (75 lights at 0x1C60 measured, the estimate was 0x1C48) and stopped at
the soft floor without a single crossing: the rest of the class hides in the ~1 MB that
the wave must keep, and PLACE-17 falls with its conclusion. The lesson of the three drain boots
together: the FS heap seems to serve all classes from a common free region, and a
page carve only happens when that region is empty. The fork lever we did not pull
is **total pressure** (12,800 allocations + 440 blockers left ~0 free, only the
hole existed). The design that follows: the hole absorbs the victim span AND the ~1 MB of
wave work (the burst grows by ~64 pages, the hold consumes the general free space), the
general free space at ~0 at carve time. ~~Caution: the hold caps at 480 objects (~3.4 MB)
for 3.76 MB of entry; the arithmetic is right, to be checked with numbers in hand before writing.~~
Audited on 2026-12-09 by [`PLACE-20`](#the-design-arithmetic-is-audited-volumes-the-place-18-literal-is-not-fundable-the-constructed-design-holds-the-binding-constraint-is-the-deep-boot-mix-2026-12-09):
the literal design is not fundable (503 lights > cap 499), the constructed design holds with
~80 lights of margin.

---
## The carve victim died on this build: the span cannot be forced adjacent to P, the aim has no target (2026-12-08)

`PLACE-17` · 2026-12-08 · contested by PLACE-18 (reread of the sources: the span boundary
could remain crossable by a late light mix, and the mix boot decides;
the measurements of the entry remain valid: 270 spans, the cap, the freezes).

The design inherited from the fork placed the victim as follows: empty the class span inventory, then let
the step 6 open carve the retired region above P, "front" for us, `cached` for the allocator. `ALLOC-22` falsifies the premise: the inventory (≥ 270 spans, ~1.86 MB) is deeper
than what is holdable (~270), so the open always serves a recycled block and the `0x340` aim writes into the
retired region, free and dead.

- **The reading chain was validated all the way for nothing**: trigger alive (`trig=0x0×7` at
  each attempt), full sweep f=6->0, domain readback on the victim by construction, and
  `original` at all f, structurally: on 58 logged executions, 580 spans classified `cached`,
  never a single `front`.
- **The fork does not transfer**: its 0x3530 class on another heap had a shallow inventory, its
  carve landed adjacent to its slab. 23.0.1 does not reproduce that condition.

Consequence for the next agent: the aim needs a different victim mechanism, not a
knob. Before writing any variant, reread the real fork mechanism
([`../NS2JB-DETERMINISTIC-ANALYSIS.md`](../NS2JB-DETERMINISTIC-ANALYSIS.md), sources
[`../resources/ns2jb-so1anum/`](../resources/ns2jb-so1anum/)): how was their victim really placed, and what premise did their build carry that ours does not.

## The absolute floor and the dose sweep at fixed aim (2026-12-06)

`PLACE-16` · 2026-12-06 · measured

Full note: [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md). Host test:
[`tools/test-floor-sweep.mjs`](../../tools/test-floor-sweep.mjs), in `npm run test` (27
files, 0 failures). No console run launched for this entry.

- **The absolute floor is stronger than the dose floor.** If the buffer slab
  (class 42, `0x330`) is below the array slab (class 51, `0x600`), the distance is
  `d = m*0x1000 + k*0x600 - c*0x330` with `m >= 1`, so `d >= 0x1000 - 4*0x330 = 0x340`.
  If the buffer slab is above, the buffer starts after the array (the 51 slab makes
  3 pages) and the write goes up, so it moves away. **A shot at aim `0x340` can never write behind the array, whatever the dose and whatever the heap
  state.** The write `0x352` stops `0x31E` before the array at worst short miss. The
  dose floor of `SHOT-PREDICTION-REPORT.md` required the dose to carve `N-1`
  pages; this one requires nothing.
- **The control moves from aim to dose.** At aim `0x340`, in the canonical state, the hit
  is at chunk 4 of the page just below the array: `T_hit = f + 5*(N-1) + 4`, i.e. 4, 9,
  14, 19 chunks for `N = 1..4` at `f = 0` (`f` = free class 42 chunks before the run).
  The hit `T` measures `f + 5*(N-1)`: it is an observable of the state that campaign N
  did not have. An increasing sweep stops at the first hit and never over-carves.
- **Mixed dose: 1 or 2 chunks per guard.** The `0x310` object of a rename is class 42; the
  path copy `FUN_000694c0(len+2)` is class 42 for `len` in `0x2FF..0x32E`, and
  class 41 for `0x2F0` (`0x2F2`). A short guard therefore adds 1 chunk, a long guard
  2. `T = 9` (N=2) and `T = 19` (N=4) become reachable. The count 2 per long guard
  is measured (bench A/B); the count 1 per short guard remains to be measured (bench C3).
- **The trigger path copy changes class with the aim.** `FUN_0006a730` allocates
  `FUN_000694c0(param_4)` before calling `FUN_0006be40` (scratch `0x301`). At `0x340` the
  copy makes `0x353`, class 43, no page; at `0x1000` it makes `0x1013`, page heap,
  2 pages. The last aim whose copy stays in class is `0xA8D` (`0xAA0` is the
  last class of the table). Bench B (`0x1000`, 10/10 `miss=total`) therefore has a second
  page consumer in the window; it is a hypothesis for its miss, not a
  proof, the wave shape having changed too.
- **The naive page eater is refuted.** The idea of a `GetEntryType` with path `0x1000`
  that would hold two pages in the run does not hold: `FUN_0006a730` allocates the copy
  `FUN_000694c0(param_4)`, normalizes, then releases it (`FUN_00069580(pbVar5,param_4)`) **before
  returning**. The lookup that blocks on the directory mutex is in the caller, after
  the release. The two pages are held only during normalization, not at trigger time.
  The matching host model was removed from the test. The right held allocation is the
  **array of a storage open**: some `OpenContentStorage` after the release fill
  the candidate slab then carve a 3-page slab at the bottom of the run. The test models one
  array per open: eight are needed, and `N = 4` goes to `T = 4`, `N = 5` to `T = 9`, `N = 6`
  to `T = 14`. The measured cost `0x1B30` decomposes hypothetically into `4×0x600 + 0x330`
  (T78): with four arrays per open only two are needed, and each open adds a
  `0x330` to the dose; hits become 6/11/16 for N=4/5/6, and N=6 reaches 8 guards,
  one too many even without canary. Robust coverage is N=1..5; N=6 depends on an open
  without `0x330`. The eight auxiliaries hold one session (8 per session), the pin and the
  candidate the other. Bench C6: transport and the `c5` of the open remain to be confirmed.
- **Console budget: `T = 14` is the realistic cap.** 7 long guards + the five
  persistent requests (bottleneck, fragment, canary, release, trigger) = 12 requests,
  the module pool; the 3 ms commit ended at the trigger. `T = 19` would require 10 guards and
  15 requests. With the page eater by storages, `N = 4` holds in 8 requests (1 builder +
  2 guards + 5), `N = 5` in 11, and `N = 6` in 13 with canary. The canary is a
  diagnostic, not a requirement for the floor aim: without it, `N = 6` holds in 12 (1 builder
  + 7 guards + 4 requests). `N = 7` remains out of reach (10 guards).
- **`k > 0` is sterile, and the auxiliary sweep forces `k = 0` in the model.**
  The header lands at the base of the 51 slab (chunk 0, way 0 of another storage), not on our
  array; the `+0x20` pointer remains intact, so no crossing. Opening `a` auxiliary
  storages before the candidate fills the `f` free chunks of the head slab; at `a = f`,
  the candidate carves a new slab above the run, chunk 0. The host test covers `f = 0..7`,
  `a = 0..7`: a single `a` hits per `f`, `a = f`. One session caps at 8 content
  storages, so `a <= 6` with pin and candidate on the same session; `a = 7` requires the
  seven auxiliaries on a second session (the 51 slab is shared). The page eater is held
  at the same time on another clone: the setup creates four root clones, so 7 + 8 handles
  do not compete for the cap of 8. `f = 8` falls back to
  the fresh state of the main sweep. The cost of an open `0x1B30` perhaps includes a `0x330`
  chunk held per auxiliary: the `T_hit` shifts by `a`, the sweep of `T` absorbs it.
  Bench C5: transport and the `c5` of the auxiliary remain to be confirmed.
- **The full process holds in 48 safe attempts.** The payload varies `a` (0..7
  auxiliaries before the candidate), the weapon (without or with the eight-storage page eater) and the
  dose (4, 9, 14), in that order. The first hit gives `a = f`, the weapon `N >= 4`, and
  `T = N mod 3`; the combination measures `N` and `f`. The host test covers `N = 1..6`,
  `f = 0..7` (case 7 on the second session), and the fresh state `f = 8` falls back to the
  main sweep. The worst case is 48 shots, all at aim `0x340`, hence without crossing.
  The readback is exact at this aim: the shortest miss leaves `0x330` and the header makes
  18 bytes, so the write only touches the array on a hit. `aliased` measures the state. The test
  verifies it on the 124 clean shots and on the perturbations (stolen chunk, stolen page,
  array outside chunk 0).
  With the `0x330` cost per auxiliary, the doses become 6/11/16 and the `T` range
  covers 4..16; the worst case is 208 shots. Console coverage is `N = 1..5`, `N = 6`
  if the open adds no `0x330`, `N = 7` out of reach.
- **The cross-run gate is too strict for the floor.** `isShotSafeAcrossRuns` refuses the
  `0x340` rung at 7 guards because 14 chunks over-carve a 2-page run; the host test
  shows that this over-carve puts the buffer **above** the array, so the `0x340` shot goes the
  opposite way, not through. `planSafeShots({maxGuards: 7})` therefore returns
  `shots = [N=2 · 0x670, N=1 · 0x340]` and `unreachable = [3, 4]`: the 3-page run is no longer
  deliverable except by the calibrated mode, or after a local gate correction (branch
  `carvedPages >= runPages`). The measured cross at `0x1CD0` on N=2 remains real: the gate is
  right for a mid-run aim, wrong for `0x340`. The test provides
  `correctedShotGate`, which accepts the floor rung and still refuses `0x1CD0`: it is
  the acceptance specification of the correction, not a change to the shipped code.
- **Next bench, on explicit request only:** fire the `0x340` rung at 7 guards
  in calibrated mode (`SHOT_PLAN_MODE = "off"`, `MARKER_OFFSET = 0x340`,
  `GUARD_ROLES = [3,4,5,7,8,10,11]`, `FRAGMENT_ROLES = [2]`, `SPARE_PATH_ROLES = []`,
  `PAYLOAD_BYTES = 0x1000`, `BENCH_STOP_AFTER = "alias"`, 10 attempts), or correct the
  gate then arm `SHOT_PLAN_MAX_GUARDS = 7`. It is the short rung that was never fired
  (bench B stopped at `0x1000` with 5 guards). If the rung misses cleanly, the C2 sweep
  (doses 4..19) requires a small `sweep` mode in the plan, not implemented here. C5
  (auxiliary sweep for chunk 0) is **config-only**: the existing drain
  (`runArrayClassDrain`, mode `held`, `DRAIN_HOLD_ALL = true`) opens and holds the arrays,
  and the `DRAIN_OPENS_SCHEDULE` performs the sweep in the same boot. The root cap
  (primary storage, pin, candidate, drains) limits the config-only to `f = 0..5`; cases
  6 and 7 require the drain on a clone, with the C6 addition. C6 (page
  eater by 8 storages) can reuse the same drain on a clone after release
  (`DRAIN_MAX_OPENS = 8`, `DRAIN_HOLD_ALL = true`): the addition is the clone and the
  placement of the call, or a wave role if the synchronous call blocks the copy. It is a
  code addition, not an immediate bench.

## The ladder with two shorts holds 4/4 at 0x1670, and the hold spoke (2026-12-05)

`PLACE-15` · 2026-12-05 · measured

`logs/20261205-204003-360Z.log`: six attempts, `shot=ladder`, `confirm-shorts=2`, stop
after the alias readback, fresh boot after hard reboot. `aliased=4 original=2 displaced=0`,
54 waves, 30 s, six cleanups `17/17`, `STATE IS SAFE TO RESTART` after each attempt.

| attempt | aim | verdict | reading |
|---|---|---|---|
| 1, 2 | `0x670` | `original · miss=total` | the probe, twice: `1/2` then `2/2` confirmations |
| 3 to 6 | `0x1670` | `aliased` | the proven rung, 4/4 |

- **The two-short rule held in real conditions.** Attempt 1 carries the line
  `(1/2 confirmations): the rung stays until the short repeats`, and the run stays at `0x670` instead
  of climbing. This is exactly the behavior missing from run 7, where a single short was enough
  to fire `0x2670` in a layout returned to `N=3` (crossing read by the canary alone, `canary=7/7`,
  `readfail=7`).
- **The `0x1670` rung totals 11 aliases on 12 attempts** (runs 6, 7 and this one), zero
  `displaced`, zero flipped canary, zero `readfail`. It is the best corpus rate on an
  uncalibrated aim.
- **Rejections cost nothing**: 48 copy waves accepted, all in `dose=4/4(8ch)`;
  rejections involve pin waves (`pin-window`, `shape`) and two copy waves
  replayed successfully on the next one (`pre-release`, `no-abort`).
- **The log now says what it does**: the settings line carries
  `shot=ladder · confirm-shorts=2 · rung climbs on a proven short`. Before this fix, runs 6 and 7
  displayed `shot=off` while the plan was firing, and a bench log reread like a production run.
- **`slots=1/1 intact` does not mean one descriptor read**: `formatReadbackSlotSummary`
  excludes slot 0 and counts only support slots. The plan primes two
  (`ALIAS_READBACK_SLOTS = 2`), so the line means both are intact.

Three readings for what follows:

- Rung 3 (`0x2670`) never fired: a hit does not make it climb, and no `0x1670` attempt
  returned a short. The crossing path was therefore not exercised here; the
  control remains run 7.
- The boot stayed in one zone, `start` from `0x3c000` to `0x48000` on the four winning shots,
  no sign of an `N=4` excursion. Replaying the bench on a boot that misses `0x1670`
  cleanly is the only way to see the rule absorb a real run climb.
- The cost is low: 30 s for six attempts, clean restart between each, so retry
  remains usable in production on an isolated miss.

## The dose floor: a shot that cannot cross the array (2026-12-05)

`PLACE-14` · 2026-12-05 · measured

**It is not `N` that moves, it is the slab carve** (57 attempts from the runs of 2026-12-05): the
excursions make exactly one page and last one attempt, and the `carve` counter equals
`ceil((c - f) / 5)` with `f` the class 42 chunks **free** at allocation time, whereas
the model supposes `floor(c / 5)`, true only if `f <= 4`. At 6 chunks the two coincide
(8/8 hits at `0x1CD0`); at 8 chunks `f` can suffice and the carve falls to 0 (`0x2670` instead
of `0x1670`, the run 7 excursion); at 10 chunks it falls to 1 (`0x2000` instead of `0x1000`,
the bench B failure). Consequence: `predictMarkerOffset` is a **lower bound** of `d`, so
a rung placed on it cannot be crossed, but a rung proof remains stale within one
attempt, hence `LADDER_CONFIRM_SHORTS = 2` (a transient excursion costs one attempt instead of
an array) and the canary as a second control (`canary=7/7` where the readback said
`miss=total`).

**The aim ladder works, and the distance law is verified at 8 chunks** (`logs/20261205-193241-674Z.log`):
`0x670` (run 2) returns a total miss, then `0x1670` makes **3 hits out of 3**, the predicted distance for
`N=3`, `c=8` is exact. 39 waves, `dose=4/4(8ch)` everywhere, canary intact, zero `displaced`.
Four doses are now verified on the same law: 4 chunks (`0x2340`), 6 (`0x1CD0`,
`0xCD0`, `0x2CD0`), 8 (`0x1670`). The carve term is wrong only at two pages (10 chunks).

**The aim ladder replaces the bet on layout**: `planAimLadder` derives one rung per
run size (`0x670`, `0x1670`, `0x2670` at 4 guards) and climbs only after a `miss=total` whose
canary confirms that no byte reached the array. Safe by construction, without knowing
`N`. The 4-guard dose is also the only one whose one-page case is harmless (`d(1) = -0x990`,
beyond the array, against `-0x330` **inside** the array at 6 chunks).

**A floor rung cannot be safe across the observed layouts.** `isSafeDose`
only verifies "dose = run - 1" for *its* layout; a 10-chunk dose targeting a 3-page run carves 2 pages, so on a 2-page run it carves *the whole* run, the buffer is no longer
below the array and the aim passes through. `isShotSafeAcrossRuns` now refuses a rung that
is not a harmless miss on *every* observed layout (`OBSERVED_RUN_PAGES = [2,3,4]`,
measured on 20 attempts). Consequence: **the 3-page run no longer has any safe rung at any
guard budget**, and the `0x1000` floor (5 guards) disappears from the plan.

**`N` is not stable within a run, and production does not see its crossings**
(`logs/20261205-183051-155Z.log`, 10 attempts): `N=3` on eight attempts (`0x1cd0` hit 4/4,
`0xcd0` short), then `N=2` on the last two (`0xcd0` hit, `0x1cd0` **crosses** by `0x1000`).
The crossing came out `readback=original` (single primed slot), only the canary saw it
(`canary=7/7`, `readfail=7`). No counter (`pinState`, `c3` before the wave, `before-alias`) separates
`N=2` from `N=3` before the shot: the prediction requires a deterministic `N`, not an observable one.

**Bench B, run 3** (`logs/20261205-182148-039Z.log`): **the dose is complete**; 93/93 waves
`dose=5/5(10ch)`, borrowed guard included, no `late`/`gone`. With 10 chunks held, `d ≥ 0x1012`
whereas the floor predicts `0x1000`: it is `N` or the carve that is wrong, not the dose. `c3` only
sees region A and `c5` counts chunk bytes; no counter settles it.

**The `dose` gate was blind to the borrowed guard**: `heldRoles` was a frozen list
(`canary` + the 4 production labels), so a guard taken on a path slot (`frag2`) had
a span that `shape` did not check. A shot could leave with 8 chunks instead of 10 without
any gate seeing it. `heldRoles` is now derived from `GUARD_ROLES`, and each wave line
displays `dose=live/total(chunks)` with the guards `late@…µs` / `gone@…µs`.

**Bench B, run 2** (`logs/20261205-181057-370Z.log`): composition repaired (70/70 copy steps
accepted, `18/18` handles, zero transport), **harmless shot 10/10** (`miss=total`, canary 0,
`readfail=0`, clean restart) despite very different heap states, but the announced floor is false: at
`aim=0x1000`, `d ≥ 0x1012`, so the 10-chunk dose did not carve the expected page. At most
8 chunks counted, or dose allocated without carve. A miss does not measure `d`: only
a hit (destructive) or a band does.

**Bench B, run 1** (`logs/20261205-180215-861Z.log`): zero valid attempts, the wave is
rejected before the shot. Three causes of *composition*, none of heap: the path slot lent to the
guard carries a **root clone** (`roleHandles[4] = rootClones[2]`) and the rename is refused by
the kernel, so 5 guards require a **dedicated backup clone**; `tails` and `throughRoles`
hard-listed `2..5`/`frag0..frag3`; and the plan read "no readback" as damage
(stop + "hard reboot" whereas the copy had never taken place). Fixed, re-armed.

**Armed bench**: [`BENCH-SHOT-PLAN.md`](../archives/BENCH-SHOT-PLAN.md), `SHOT_PLAN_MODE = "safe"`,
`SHOT_PLAN_MAX_GUARDS = 5`, derived aim `0x1000`, 10 attempts, rung held (no run launched).
Full report: [`SHOT-PREDICTION-REPORT.md`](../archives/SHOT-PREDICTION-REPORT.md). Pure shot plan:
`planSafeShots` / `planShotComposition` / `classifyShotVerdict` in `src/core/config.mjs`, tested
by `tools/test-shot-plan.mjs` (in `npm run check`: 168 distances replayed, 92 untargeted states,
zero overrun). The mode is **armed for bench B** (`SHOT_PLAN_MODE = "safe"`, 5 guards,
aim `0x1000`, ten attempts held on the same rung); the revert is at the end of
`llm/archives/BENCH-SHOT-PLAN.md`.

- **Predicting `d` in advance is impossible, but we no longer need it.** `N` (free pages under
  the array) has no client observable; however a dose whose carved pages equal `N - 1` can **never**
  exceed the array: larger run = short shot, smaller run = the
  dose no longer holds and the buffer goes outside the run (T77/T78 + simulator). The aim of such a dose
  is its floor: `0x1000 - c*0x330`.
- **The calibrated shot is unconditioned, not false.** `0x2340` = 3-page run with two guards. On a 2-page
  run, `d = 0x1340` and the same shot writes 0x1000 bytes across the array: it is the
  danger mechanism at ~6 % of campaign N. `0x340` (2 guards) is not the production floor,
  only that of a 1-page run.
- **Launchable floors with 13 slots**: 3-page run -> 5 guards `0x1000`, 6 -> `0x9A0`, 7 -> `0x340`;
  2-page run -> 4 guards `0x670`. The 7-guard rung costs the same 7 waves as production, writes
  `0x352` bytes instead of `0x2352`, and remains safe even if the run is not 3.
- **Probing the aim within one attempt is impossible:** a failed alias read inserts
  a way and moves it to **way 0** (T78.8, `FUN_001be500`); the next pass writes the header
  on that way, whose block is the **file** block at `0x1400000`, so the hit becomes
  indistinguishable from a miss. A per-pass plan would climb after a hit and overrun. Do not
  retry without proving that a successful read moves the way back to MRU (the module does not show it).
- **Two dangers survive the floor**: chunk theft `0x330` between guards and trigger
  (`aim - 0x330`), and `k != 0` (array not at the head of its `0x600` slab) which makes the plan sterile
  but never dangerous. Bench G3 for `k`.
- **`ALIAS_READBACK_SLOTS = 1` makes `STOP_ON_DISPLACED_READBACK` inert**: `displaced` requires
  a slot > 0 to move, therefore at least two primed slots. The stop guard could never fire in
  production.

## Bench A validated: the dose moves the buffer, and the short shot frees roles (2026-12-05)

`PLACE-13` · 2026-12-05 · measured

Log `logs/20261205-171819-573Z.log`. Three guards (roles 8, 10, 11), `[0xCD0, 0x1CD0]`, 12 attempts.

- **`0x1CD0` hits 5 times out of 6; `0xCD0` never out of 6.** The hit imposes `c = 6`, `N = 3`, `k = 0`
  (unique integer solution over even `c`) and the gap with production is exactly
  `0x2340 − 0x1CD0 = 0x670 = 0x1000 − 3·0x330`: the trigger moved from chunk 4 of page 0 to
  chunk 1 of page 1. **Two chunks per guard, and the `0x10` page tail is measured.**
- **Guards and fragments compete for the same slots, and the aim arbitrates.** The path makes
  `aim + 18` bytes in `0x800` pieces: 5 pieces at `0x2340`, 4 at `0x1CD0`, 3 at `0x1670`,
  2 at `0x9A0`, **1 at `0x340`**. Each removed piece frees a guard role. The count
  "7 guards + commit + read + canary + release + trigger = 12 threads" **omits the bottleneck**,
  whose trigger waits for the done gate. The correct composition is 7 guards + commit + bottleneck
  + read + release + trigger, but the pin requires the canary and the copy adds the read: above
  the pool. See the next section.
- **The trigger *destination* buffer, resolved on 2026-12-07.** The request equals
  `align8(length + delta)` and leaves the classes as soon as it exceeds `0xAA0` (class 56, the
  last of the table), i.e. `aim >= 0xA8E` with the 19 path bytes. At `0x340` it makes
  `0x358`, class 43: 3 pages, 14 chunks, an order 2 request the buddy cannot
  serve in a 1- to 3-page run. The shortest rung is therefore the most reliable, and it is
  static now, no longer a hypothesis (`ALLOC-19`). The `0xbf0` written here on 2026-12-06
  was false.
- **Bench D cannot be fired.** 30 and 59 reservations are equivalent (same 59-chunk slab, same
  release), and the weapons that would change pages (0 or >59) can take
  the run, hence write too far. The group is anyway created after the candidate and its
  carve/release frames the same window: it cannot create the run. Replaced by
  `STOP_ON_DISPLACED_READBACK`, which stops the session as soon as a readback proves an overrun.
- **The line `Pin: … marker=0x2340 (scheduled)` is false**: it reads `config.MARKER_OFFSET`,
  never the resolved aim. The true value is `ATTEMPT STATE: marker=…`. Do not rely on it.

## The 0x340 floor at c = 14 is blocked by the pin (2026-12-05)

`PLACE-12` · 2026-12-05 · measured

Log `logs/20261205-203446-611Z.log`. Seven guards `[2,3,4,5,8,10,11]`, schedule `[0x340]`, without canary.

- **The aim is finally right.** `ATTEMPT STATE: marker=0x340`: the armed schedule prevents the pin from
  replacing the constant with `0x2340`. It is the only point gained by the run.
- **The pin qualifies no attempt.** `margin=-4160µs`, `bottleneck=not-contained
  (start+1402µs, slack -4533µs)`, `changed=canary`, `canary=-1`. The gates `margin>=300` and
  `no-abort` fail before the copy: `steps=0`, `waves=0`, no readback. The user cancelled after
  the fifth attempt.
- **The canary is not optional for the pin.** The `changed` path is the canary; without it
  `canary=-1` and the gate falls. It therefore cannot be removed to fit the seven guards.
- **Neither is the bottleneck.** The trigger waits for `bottleneckDoneGate`, which only role 1 signals.
  The pin then makes 12 threads (7 guards + canary + bottleneck + commit + release + trigger) and the
  copy would require 13 with the read: above the pool of 12.
- **Consequence:** the `0x340` floor at `c = 14` remains a model prediction, never observed.
  Measured aliases remain at `0x2340` with the production composition (`c = 4`, 4 fragments,
  2 guards, canary). To test the floor one must decouple the pin role set from the copy
  dose (code change), not retry config variants.

## The wave is driven by the guard dose, no longer by the aim (2026-12-05, T74-T78 + model)

`PLACE-11` · 2026-12-05 · measured

Full report: [`FS-S2-ALLOCATOR-REPORT.md`](../FS-S2-ALLOCATOR-REPORT.md). Executable model:
[`tools/heap-sim.mjs`](../../tools/heap-sim.mjs), tested by [`tools/test-heap-placement.mjs`](../../tools/test-heap-placement.mjs)
in `npm run check`. The following replaces earlier placement models and corrects three
beliefs still written in `WAVE-MECHANICS.md` and `S2-FS-ALLOCATOR.md`.

- **The copy buffer and the descriptor array live in the same allocator.** Chain
  read end to end: `FUN_000694c0` -> `FUN_0000ce70` (`operator new` on the heap object
  `0x10d9008`) -> `FUN_00115190` (accounting) -> `FUN_00205030` -> `FUN_00205860` (size -> class,
  aligned threshold `0xbf0`) -> `FUN_0020afc0` (slabs) or `FUN_00208980` (pages). `c5` counts
  **chunk bytes**, not pages: 59 reservations = `59 × 0xD0 = 0x2FF0`, an open = a
  sum of chunks (`0x1B30`). There are not two heaps to compare.
- **The `0x5A0` array is allocated at open, not at first read.** `FUN_001bc1d0` is called by
  the constructors (`FUN_001c0820` and its layer clone); read allocates only blocks
  `0x4000`; the destructor frees `+0x48` with `+0x50`. The "lazy array" hypothesis (and the
  "drain" that claimed to consume it) is refuted. Class 51 (`0x600`), 3 pages, 8 chunks.
- **`d = N·0x1000 + k·0x600 − c·0x330`**, with `N` contiguous free pages **under** the array
  slab, `k` the array chunk in its slab, `c` that of the buffer. Both measurements
  (`0x2340`, `0x1340`) have only one solution: `k = 0`, `c = 4`, and `N = 3` or `2`. Writing
  `d = 0x1B30 + 0x800 + 0x10` (the formula of `deriveMarkerOffset`) is a numerical coincidence,
  not a mechanism: `0x1B30` is a sum of chunks and `0x800` a message size.
- **The lever is the number of live class 42 chunks before the trigger**, two per guard:
  `d(g) = (N − ⌊2g/5⌋)·0x1000 − (2g mod 5)·0x330`. **The dose is capped by slots, not by
  the formula**: a `SEND` is blocking, so one guard = one request = two chunks, and the number
  of simultaneous guards is the number of guard threads. The wave has 13 slots of which 9 do something
  else: 3 guards with the candidate read in the wave (`c = 6`), 4 without it (`c = 8`). Seven guards
  would require seven concurrent sessions and `d = 0x340` at `N = 3` therefore remains **out of reach**
  (it would require `N = 1` with two guards). The launchable rungs at `N = 3` are `0x1CD0` (3 guards),
  `0x1670` (4 guards) and `0x2340` (2 guards, production).
- **The 59 reservations do not provide the buffer chunk** (class 13 against 42): they
  provide the **3-page free zone** in which the buffer slab is carved, because
  a class 13 slab makes exactly 3 pages and its release returns them to the buddy just
  before the guards. 59 is the capacity of a slab, not an arbitrary round number. It is
  the reading that was missing from the "hole" of `WAVE-MECHANICS.md`: neither chunk nor separate heap.
- **The `0x1340` drift is not a timing race**: one page of the free zone under the
  array was consumed by a background slab (one page less = one page less in
  the aim). The model reproduces it. Cursor theft (`±0x330`) remains a second family, not
  observed as a hit.
- **Single precondition, and it is stable**: the buddy serves the smallest adequate zone, not the
  closest. If a free page exists elsewhere, the buffer slab goes elsewhere and the aim misses
  by a whole page (never a marker in the array). The zone under the array being recreated
  in the same place by the group release, the condition holds from one attempt to the next,
  hence the ~85 % cap and not a per-boot draw.
- **New: the 18 marker bytes land in a `0x30` way** (3 ways per `0x90` entry).
  They overwrite `+0x00/+0x08/+0x10/+0x11` and **leave the block pointer `+0x20`
  intact**: that is the alias mechanism. A marker shifted into another set is harmless
  for reading at `0x1400000` (the set equals `(offset >> 14) % 10 = 0`); a marker at
  `+0x18/+0x20/+0x28` of a way overwrites a pointer, and that is the only dangerous zone.
- **Do not redo**: look for an IPC observable of `N` (no counter covers region B);
  derive the aim from the pin cost; target a chunk offset (`0x2670` already killed the process);
  suppose that the number of renames per role gives the dose (it is the number of renames **in flight**
  that gives it, to be measured).

## The flip of d has a mechanism: rewrite of the class 0x330 list head (2026-12-05, T76)

`PLACE-10` · 2026-12-05 · measured

After campaign bench N (three boots, 35 attempts, `0x2340` 15/18, `0x1340` 1/17, zero
`displaced`, entries below), static S2 closes the question of "why per attempt". Report: `RE note T76`; claims
`T76.1`-`T76.9` in the RE notes index.

- **Class 42 (`0x330`, 1 page, 5 chunks) is served from the HEAD of its slab
  list** (`FUN_0020afc0`), and two events rewrite that head: the release of a
  chunk in a FULL slab **reinserts that slab at the head** (`FUN_0020ba20`, move-to-front),
  and exhaustion of the head moves to the next/new slab. The LIFO free-list of T74 was
  only the chunk level; the slab level has its own LIFO.
- **The measured flip (run 1 A10, `d = 0x1340`)** = a single background-path
  operation (rename, buffer `0x310`/`0x301`) in the guards->trigger window that changes
  the head slab: the trigger buffer changes slab -> ±1 page. Second possible family, never observed as a hit:
  theft of the head chunk IN the slab (offset
  ±`0x330`, safe miss under the array given the guard order), candidate for the isolated misses
  of run 2 (A3, A11).
- **The `0x330` actors of the wave are exactly the 2 guards (`0x310`) and the trigger
  (`0x301`)**: fragments (`0x800`) and canary (`0x5A0`) live in other classes, and
  the groups of 59 are isolated by the reservation tag `+0x14` (refines T74).
- **Grooming recipe derived from the code**: saturate a slab (5 × `0x310` held) then
  release ONE chunk -> reinsertion at the head -> the next `0x330` allocation (the `0x301` of the
  trigger) lands in THAT slab at a known position. It is the fillers/steering track made
  computable; dose to tune at the bench (the arm without W10, 0/10, forbids assuming a
  neutral composition).
- **Definitive negative**: vtables have no typeinfo (`vtable[-1]` = 0) and the
  RTTI strings are referenced by nothing: the route "RTTI -> vtable -> constructor"
  (suggested by T75) is closed; do not retry it.

Design consequence: no IPC observable sees the flip (region B without counter,
T74.11/T75.6) -> passive defense remains the control + fixed-aim retry; active
elimination requires the fillers bench (held dose/release against readback).

## Bench N caught a switch of d: one page, between two twin attempts (2026-12-05)

`PLACE-09` · 2026-12-05 · measured

`logs/20261205-102531-297Z.log`, passive bench `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]`,
`BENCH_STOP_AFTER = "alias"`, 10 attempts, stop after readback. Healthy boot: 91 waves,
zero crash, 10 cleanups 17/17, triggers all `0x2eec02`, `STATE IS SAFE TO RESTART`.

Result by aim: `0x2340` 5/5 aliased, `0x1340` 1/5 (attempt 10), `displaced` 0.
The 4 misses of `0x1340` prove the alternation is real (even attempts
indeed targeted the second aim).

**Attempt 10 is a real geometry event**, not a verdict artifact:

- canonical bytes (`5000…d0465528…`, slot 0): entry 0 key was rewritten by the
  copy of attempt 10 itself;
- residue eliminated: the cleanup of attempt 9 carries `Candidate cache readback passed on
  a fresh storage`, a line that exists only if the reread on fresh storage returns
  `original` after invalidation (`verifyInvalidatedCandidateCache` requires
  `freshAlias.state === "original"`). Only the copy of attempt 10 could recreate
  the alias;
- attempts 9 and 10 twin to the block: same opening profiles
  `0x48000→0x30000→0x8000`, same c5, same pages. The switch is invisible from
  every readable counter: it lives in region B, which neither c3 (region A) nor c5
  measures;
- the shift is exactly `0x1000` (one page), the granularity of the T74 page model.
  No chunk shift (`0x330`) has ever been observed on any aim.

Consequence: **`d` is per attempt, not per boot**. Two twin attempts 11 s
apart lived at `0x2340` then `0x1340`. The ~85 % cap rereads as "state N = 2
occurs on some attempts", not "some boots are N = 2". The schedule
`[0x2340, 0x1340]` covers both states and attempt 10 is its first direct proof; the "pre-flight
gate" cannot rely on the counters, blind to the flip.

The discriminator did not fire: the hit fell on the last attempt of the run, the
twin `0x2340` after it never ran. `BENCH_ATTEMPT_LIMIT = 12` at the time of the run (the
shipped config has been `BENCH_ATTEMPT_LIMIT = 6` since, `config.mjs:1129`), so that
every `0x1340` hit of even rank is followed by its twin in the same run: twin that
misses = `d` stayed flipped (state persists); twin that hits = transient flip. In both
cases the page model wins; what is measured is the state dynamics.

To accumulate on other boots: flip frequency, and position of `0x1340` hits in the opening
profiles (run 1: the single hit is in a high profile `0x8000`, one point only). Recipe and reading table in `llm/archives/BENCH-N-VALIDATION.md`.

## Bench N run 2: zero second hit, and the calibrated aim misses in isolation (2026-12-05)

`PLACE-08` · 2026-12-05 · measured

`logs/20261205-103210-112Z.log`, passive bench `[0x2340, 0x1340]` alternating, 12 attempts,
boot with a high pool (sleep regime, `before-alias=0x30000`). Zero crash, 12 cleanups 17/17,
`STATE IS SAFE TO RESTART`.

Result: `0x2340` 4/6 (misses A3 and A11), `0x1340` 0/6, `displaced` 0. Two lessons:

1. **The calibrated aim also misses, and in isolation** (A3 between A1/A5 which hit, A11
   after A9), with counters identical to the block with its neighbors
   (`0x70000→0x58000→0x30000`). The false miss of the calibrated aim is just as invisible as
   the `0x1340` hit of run 1: `d` excursions are read in no counter.
2. **The excursion visibly does not survive the next attempt**: after the A3 miss,
   A4 targeted `0x1340` and missed; a persistent `d = 0x1340` would have hit.
   Reserve on A11->A12: the regime changed between them (pool -10 blocks, `start`
   0x8c000->0x64000), so A12 is not a clean twin.

Cumulative over both runs: `0x2340` 9/11 (82 %, the corpus baseline), `0x1340` 1/11. The hit
of run 1 reads as a **transient excursion of a single attempt**, caught
by alternation coincidence. Design consequence: if excursions are rare and
short-lived, blind alternation brings nothing in production (one attempt out of two
spent on an aim at ~10 %) and fixed-aim retry already covers these states; the value
of the two-aim schedule reduces to the case of a **durably** shifted `d`, which the dev console
has never shown and whose candidates are user consoles with a clean failure.

Run 3 armed in pairs of identical aims `[0x2340, 0x2340, 0x1340, 0x1340]` (limit 12):
`0x2340` misses aggregated by pairs = durable state; isolated misses = confirmed
ephemeral excursions; back-to-back `0x1340` = persistent `d = 0x1340` state, never
observed. Recipe and tables in `llm/archives/BENCH-N-VALIDATION.md`.

## Bench N run 3 (pairs): mute boot, and the campaign assessment closes on the dev console (2026-12-05)

`PLACE-07` · 2026-12-05 · measured

`logs/20261205-103740-358Z.log`, schedule `[0x2340, 0x2340, 0x1340, 0x1340]`, 12 attempts,
healthy boot, zero crash, 12 cleanups 17/17. `0x2340` 6/6 (HH/HH/HH), `0x1340` 0/6 (MM/MM/MM),
`displaced` 0. No excursion during a probed attempt: no aggregated miss, no
back-to-back `0x1340`.

**Campaign assessment, three boots, 35 attempts**: `0x2340` 15/18 (83 %, corpus
baseline, misses all isolated), `0x1340` 1/17 (~6 %), `displaced` 0 everywhere. Established:

1. the page model is the only survivor (the only shift ever observed is exactly
   one page; no chunk, no hit off-grid);
2. `d` is per attempt and the excursion is rare (1 confirmed hit out of 35, plus two isolated `0x2340` misses compatible with an unconfirmed flip);
3. **no flipped state ever persisted**: zero aggregated miss, zero back-to-back.

Production consequence on this console: **fixed aim and its retry remain the deliverable**;
the two-aim schedule is not required (second aim at ~6 %, it would slow retry). The
only open question, a durably shifted `d` on user consoles with a clean failure
(`miss=total`, canary intact), is out of reach of the dev console: the passive bench must
be deployed there to be decisive. Chasing a second `0x1340` hit on the dev console to
get its twin would cost ~twenty boots at ~6 % per probed attempt: bad
trade-off. The config has since been reverted to production.

## Direction retained after campaign N: the short shot (2026-12-05)

`PLACE-06` · 2026-12-05 · measured

The bench config is reverted to production (empty schedule, stop "off", limit 5,
abort 3, production label). On the three measured boots, fixed aim and retry were
enough; a hit at `0x1340` was observed once in 35 attempts, with no observed persistence. The readback remains post-write: no known observable predicts placement
before the shot, and each current step writes ~`0x2040` bytes blindly.

The proposed work item is the **short shot** ([llm/SHORT-SHOT-PLAN.md](../archives/SHORT-SHOT-PLAN.md)):
test whether a first `IStorage::Read` of the candidate, moved into a wave, can create
the cache array early enough to reduce the copy. `d = 0x340` and the exact
guard/read/trigger order remain hypotheses: the code builds the wave infrastructure
before S13, the roles are hard-sized to 13 and the send order does not prove
allocation order on the FS side. The ideal model gives about `0x9F` bytes before the array
and `0x12` on the descriptor; a miss could touch up to `0x353` bytes of
unknown memory. M0 starts with the feasibility preflight and an alias-only bench;
any composition change requires a new aim trial (W10 lesson).

## Short shot: geometry `k = 4` is established, `N` is the unknown (2026-12-05, T77)

`PLACE-05` · 2026-12-05 · measured

Full note: [SHORT-SHOT-FEASIBILITY.md](../archives/SHORT-SHOT-FEASIBILITY.md). Plan and armed bench:
[SHORT-SHOT-PLAN.md](../archives/SHORT-SHOT-PLAN.md). Static detail:
`RE note T77` and claims `T77.*`.

- **Proven**: a new slab cursor is set at the base and the chain goes up, so the
  consecutive allocations go `0x000`, `0x330`, `0x660`, `0x990`, `0xCC0`. A full slab
  is unchained (`LAB_0020b2cc`) but keeps its pages as long as a chunk is held; the pages
  only return to the buddy when the used counter falls back to zero.
- **Proven**: a request holds its `0x310` buffer for its whole duration (`FUN_000060c0`,
  allocation at entry, release at exit). The module has only two `0x310` allocation sites:
  this rename handler and a directory traversal loop (`FUN_00182f40`).
- **Deduced**: `d = N*0x1000 - k*0x330` with `k = 4` is the only integer solution for the
  two measured distances (`0x2340` with `N = 3`, `0x1340` with `N = 2`). Chunk 4 is
  solid; `N` is the only variable.
- **Refuted**: the attribution of `S2-FS-ALLOCATOR.md` ("four chunks = two guards times a
  pair of paths") is false in its mechanism. A rename holds one buffer, not two.
  The number 4 remains right, its explanation does not.
- **Unknown**: what sets `N`. Between waves, the array is carved while none of our
  requests holds a chunk, so `N` reflects the game FS activity. No counter covers
  region B. It is measurable only by readback.
- **Armed bench** (no run launched): production unchanged, `MARKER_OFFSET_SCHEDULE =
  [0x2340, 0x340]`, stop `"alias"`, limit 10, abort 0. `PAYLOAD_BYTES = 0x2800` keeps the
  five messages and the multi-buffer bug. A hit at `0x340` would prove that `N = 1` exists
  naturally; no low hit would mean `N` must be built in the wave.
  Mandatory revert before any promotion run.

## Short-shot reconnaissance run: N = 1 does not exist without building it (2026-12-05)

`PLACE-04` · 2026-12-05 · measured

`logs/20261205-115106-707Z.log`, schedule `[0x2340, 0x340]`, ten attempts, production wave
unchanged (`PAYLOAD_BYTES = 0x2800`, five messages, four fragments). Healthy boot:
`0x2340` aliased 4/5, `0x340` aliased **0/5**, `displaced` 0, canary `0/7` on the ten
attempts, `readfail=0`, ten cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The result**: on five independent draws (each attempt reopens the candidate, so
  each attempt draws a `N`), four gave `N = 3` and another, attempt 7, missed
  `0x2340` without producing `displaced`. No draw gave `N = 1`.
  The observed excursion is therefore at most `N = 2`, consistent with the ~6 % rate of
  campaign N.
- **Consequence**: `N` cannot be extracted from the inter-wave state. The array is carved at
  candidate open, at a moment when none of our requests holds a `0x330` chunk,
  so `N` reflects the game FS activity and stays at 3. Targeting `0x340` cannot work while
  read remains between waves: the plan conclusion is confirmed by measurement.
- **The low shot is safe**: five misses at `0x340` with `miss=total`, canary intact and full cleanup.
  A miss at this aim writes `0x353` bytes and stops in the page above the buffer,
  where production writes `0x2352` bytes over three pages. The low aim can remain in a diagnostic
  schedule without measured risk.
- **Next step**: the candidate read must become a wave role, so that `N` is
  decided by our own requests instead of the background. It is step 1 of the plan, and it is
  now justified by a measurement, not by a hypothesis.

## Wave read works but does not move the array (2026-12-05)

`PLACE-03` · 2026-12-05 · measured

`logs/20261205-120804-176Z.log`, `CANDIDATE_READ_IN_WAVE = true`, ladder
`[0x2340, 0x340, 0x1340]` on 12 attempts. Result: `0x2340` **4/4**, `0x340` **0/4**,
`0x1340` **0/4**, zero `displaced`, zero `unavailable`. 84 copy waves for 12 times 7
steps, so **no retry**: each step hit on the first try when the aim was good.
Twelve cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The mechanism works**: the line `read deferred to the first copy wave`, the absence of
  `candidate-read-mismatch` and the verdicts `aliased`/`original` (never `unavailable`)
  prove that the read left from the wave, returned the bytes of offset 0, and that S13 accepted them. The 12-worker role starts and joins without failure, and the trigger `no-abort` did not fire.
- **Geometry did not move**: `d = 0x2340` remains exact, although the array is
  now carved in the middle of the wave. Moving the read is therefore **necessary but
  not sufficient**.
- **The result crosses two opposite regimes**: the previous run lived at
  `before-alias ≈ 0x8000`, this one at `0x98000`, with the same exact `d`. `N = 3` is therefore
  not a property of the heap state in the sense of counters: it is structural.
- **The trigger absorbs the priority shift**: it moved from `base+10` to `base+11`
  to leave the rank to the read role, and the calibrated aim still hits 4/4. The rule
  "any new composition invalidates the aim" (W10) does not apply to this change.
- **The next lever is occupation of class `0x330`, not the schedule.** For the
  array to land just above the guard slab, a new slab must be carved there
  in the same window, so the head slab must be full at guard time. As long as
  the wave reuses a partial slab, the array goes to the buddy head, wherever it is.

## Path length does not fix `d`: `k = 4` is not the fragment count (2026-12-05)

`PLACE-02` · 2026-12-05 · measured

`logs/20261205-121630-077Z.log`, `PAYLOAD_BYTES = 0x1800` (three messages: two real
pieces, two fragments with one filler byte), aims `[0x2340, 0x340, 0x660, 0x9A0]` on 12
attempts. Result: `0x2340` **3/3**, `0x340` 0/3, `0x660` 0/3, `0x9A0` 0/3, zero
`displaced`, zero `unavailable`, twelve cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The short path is indeed the one that ran**: at these aims the payload makes three pieces
  instead of five, and the server answers `0x2eec02` everywhere, so one-byte descriptors
  are accepted and the multi-buffer bug still fires.
- **`d` did not move.** Reducing the path from `0x2800` to `0x1800` does not move the array
  by one page. The hypothesis "the four fragments fix `k`" is refuted in its path-length form.
- **Reserve not to forget**: the experiment changed piece size, not the number
  of requests. The four fragment roles still run, each with its path buffer.
  So the version "the four fragment requests occupy four `0x330` chunks" is not
  tested; it would require removing roles from the wave, which changes timing and
  invalidates the aim by construction.
- **Two waves rejected out of 86**, both for `overlap-missing:canary` and unrelated
  to the payload: the next wave is accepted with the same counters.

## Aiming above calibrated crashes, and chunk counting is not predictive (2026-12-03)

`PLACE-01` · 2026-12-03 · measured

`logs/20261203-110645-254Z.log`, "guard-count" arm: W10 sends a `cmd 7` to a single
path `0x301` instead of its rename pair, and each attempt targets `0x2670` instead
of `0x2340`. The prediction was that the copy buffer would drop one `0x330` chunk in
its slab.

**Explanation found on 2026-12-05, read before concluding**: the prediction was at the
wrong granularity. See entry "Switch 2 FS module analyzed": `d = N*0x1000 -
0xCC0`, so `d` only moves by **0x1000 pages**, never by `0x330` chunks.
`0x2670` could not be reached. The lesson is not "counting chunks predicts
nothing" but "count *slabs*, not chunks".

- **The gates hold with a faster handler.** Seven steps out of seven accepted on the
  first wave, margins 880 to 1389 µs, `canary=1/0x0` and `changed=-` everywhere. The
  *held* rule of `shape` (`start < trigger.start < end`) therefore survives a `cmd 7`, because its
  response stays behind the ~3 ms commit. It is a settled question, not a nuance.
- **The prediction is refuted.** Readback `original · miss=total · slots=9/9 intact`:
  `d ≠ 0x2670`. Two readings this log does not separate: `cmd 7` allocates a buffer per
  *request* and not per path (the count did not move, the header falls at
  `ALIAS_OFFSET + 0x330`, invisible to the readback), or the geometry moved by something
  other than `0x330`.
- **The process dies during cleanup**, after the candidate cache was invalidated and
  verified original on a new handle. A crash therefore remains possible even when all
  gates pass and the readback is clean.

Three readings for what follows:

- **Stop moving the aim.** The area above calibrated is closed twice: `0x29A0` exceeds the
  payload range, `0x2670` kills the process. The zone is not only unaligned,
  it is followed by a dereference.
- Chunk counting has no observable left: the readable counters are quantized to
  `0x4000` and the only other lever was the aim. The model of `HEAP-PLACEMENT-MODEL.md`
  remains an explanation, no longer a prediction, and must not serve as a compass for
  choosing an aim.
- After a log that stops without `STATE IS SAFE`, the repository rule applies as is:
  hard reboot, fifteen seconds on power, then check the save.
