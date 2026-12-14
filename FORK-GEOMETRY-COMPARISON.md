# The fork's geometry and ours: where the three missing steps are

> **Banner 2026-12-14: conclusions of 2026-12-10 outdated.** The victim is not the page above P (PLACE-24 already measured 4 misses out of 4 proven crossings), and the measured route is not the 12800 pressure/blockers: one held class-2 page makes `0x670` alias (PLACE-33, 7 shots 7 hits), a large heap hits at `burst=1` (PLACE-44), the freeze armed on arrival works (PLACE-43), and the batched release is resolved in 1.6 ms (WAVE-39); the fork's table remains a reading reference.

`GEO-FORK-01` · 2026-12-10 · comparison, plus the replay of the adjacency verdict

Follow-up to [`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md) §4 to §7 and
[`findings/placement.md`](findings/placement.md) PLACE-23. The question: the fork's wave requires a
page geometry; do our runs acquire it? Short answer: no, and three steps are missing,
all nameable.

## What the fork manufactures, in order

The fork does not measure the page, it builds it. The steps, with its constants:

| # | step | what it does | constants |
|---|---|---|---|
| 1 | `manufactureGap` | a disposable burst, then the drain of its cut prefix: manufactures a one-page hole at the desired place | `manufacturedGapGroups = 15`, `gapBoundaryExtraObjects = 28/33` |
| 2 | extent pressure | 12800 class 2 allocations = exactly 100 pages: no free short run left that could serve as a span | `EXTENT_PRESSURE_OBJECTS = PAGE_OBJECTS * 100` |
| 3 | blockers | 440 live objects prevent partial spans from merging with the extent being kept | `reservationBlockerObjects = 440` |
| 4 | synchronizer | 255 class 2 objects, permanent at index 127: for any prior hole from 0 to 255, allocation 127 lands in the **first fresh page**; its 127 neighbors removed then 127 permanent children **fill the page exactly** | `TARGET_ADJACENT_SYNCHRONIZER`, `PERMANENT_INDEX = PAGE_OBJECTS - 1` |
| 5 | saturation of the target span | 15 class 51 targets fill the whole span, with `light` then `heavy` conditioning so the target starts on a clean boundary | `TARGETS = 15`, `PHASE_LIGHT/HEAVY = 4/35`, `3/5` in BCAT |
| 6 | release then guards | each wave returns the proven adjacent page, then rebuilds it; the guards take 4 chunks, the trigger the fifth | `keepReservationPage: false` |

The two repository sentences that carry everything:

```js
// stage2-reservation-plan.cjs:56
// A rebuild admits at most one non-empty partial class-2 span before the
// just-released target-adjacent page. Allocation 127 therefore always lands
// in that page; retiring its neighbors and opening 127 permanent children
// fills the page exactly.
```

```js
// stage2-cache-channel.cjs:230
// Every wave releases the proved target-adjacent page before its guards,
// then reconstructs that same first-fresh page before semantic readback.
```

And the discipline that goes with it: **each step is an exact delta** (`check(beforeFree - heldFree ===
0x1000)`, `pinAllocationBytes * placedTargets.length`), baselines are `cmd 1009` with two
identical samples 20 ms apart, and any deviation calls `rejectAllocatorInterference`:
cleanup, then restart of Stage 2, ten attempts.

## What the fork does not prove either

The `guardAccountingCharge = 0xCC0` gate verifies that the window consumed four chunks, not that the
guards are at the desired address. The fork writes it itself: these requests "cannot establish the
placement of the guards by address". The correction from the 2026-12-06 analysis goes further: on our
build, a rename of two absent paths charges **none** of the sixteen counters. So `0xCC0` is
a **window** check, not a location check.

In other words: the fork obtains the geometry by construction, and it verifies it by amount deltas.
The address is never read, neither on its side nor on ours. What changes everything is *who manufactures
the page*: it does, while we undergo it.

## Our chain, ingredient by ingredient

Two chains coexist in `examples/probe-solver.mjs`, and the distinction matters:
the **late** one (`EARLY_VICTIM = false`) is the fork port and keeps its apparatus; the **early**
one (`EARLY_VICTIM = true`, the one running) removed it to win the drain lake.

| ingredient | fork | us, late chain | us, early chain (active) |
|---|---|---|---|
| manufactured hole | 1948 objects (15 pages + 28/33), closed, then 33 edge | **identical**: `holePages 15 × 128 + holeTail 33` = 1953, `releaseBurst`, then 33 | absent |
| pressure pages | 11 retained groups (26 − 15) | **identical**: `parkingPages 11` | absent |
| class 13 fragments | 8 groups of 59 + anchor | **identical**: 8 × 59 | absent |
| extent pressure (100 pages) | 12800 objects | absent | absent |
| anti-merge blockers | 440 | absent | absent |
| page held and filled exactly | permanent at index 127 + 127 children | burst 128, permanent now at index 127 (PLACE-25), 127 children | identical |
| target span filled | 15 targets | 15 targets (`ORDER.targets`) | the victim alone |
| page release before the guards | yes | yes (block close + kick) | yes |
| 4 guard chunks + trigger 5th | yes | yes | yes |
| exact delta per step, refusal and retry | yes | logged deltas, refusal only on the release gate | same |
| input state recording | yes | no | no |

The hole, the pressure pages and the fragments therefore do not need to be written: they exist, at the
fork's counts, in the late chain. What the port never did is the 12800-object pressure and the
440 blockers, and what the early chain did is **throw away the entire apparatus**:
its own comment lists what disappears (batches, witness mix, span release, fill, span) and what remains (freeze, drain, `nameVictim`, hold, pin, wave). The steps that *manufacture* adjacency are precisely the ones that left.

The chain "P occupied implies class 51 span at P + 0x1000" is the most fragile point of
the fork's own analysis (§7). The late chain manufactures it and does not verify it; the early
chain no longer manufactures it and hopes for it.

## Why this is enough to explain the five misses

The wave's aim assumes two things: the victim is the page above P, and the page that the
guards carve is P. The fork guarantees both through steps 1 to 5, then replays them on each wave
(step 6). The late chain guarantees part of it (hole, pressure pages, fragments) but does not
verify it; the early chain, the one running, guarantees neither and hopes for both:

- a free 3-page block elsewhere passes before the page above P (size list, then head);
- a free 1-page block returned after P takes the head before it.

This is consistent with everything we measured: clean f = 0, full parking, one page charged, and
readback `original` on the healthiest boot of the day. The adjacency verdict, added since, says
even better than that: on the three crossings of the day, the three opening attempts hold
**the five premises** (the carved page is the release page, with the guards' four chunks in it) and all three miss. So the first bet holds, the second does not: the victim is not the page just above.

## The constraints that forbid a literal copy

A port as is is not possible, and it is already written in the corpus. The list, with sources:

| constraint | what it changes | where it is written |
|---|---|---|
| 26 MiB region B versus ~13 on their side | ~5727 live pages versus ~2400, so 2.4 times more candidate slabs that can empty and return pages mid-construction | [`GROOMING-RACE-RESEARCH.md`](GROOMING-RACE-RESEARCH.md), entry table |
| live background | continuous flow ≥10 chunks/s, versus a single actor on their side (BCAT, two canonical states `0` and `-0xE040`) | same section |
| un-frozen host | SmileBASIC is blocked in the native call while the VM works, Civ7 keeps emitting FS traffic | same section |
| input constants tied to the edition | `0x368F40` / `0x36FF60` do not hold for us, our entry measures `0x3A15C0` | [`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md) §7 and §8.4 |
| different command cost | `cmd 200` costs `0x3530` on their side, `0x1B20` on ours (a session on an already built content: one class 51 chunk, not the K arrays); `cmd 2` `0x1DA0` against `0x1C34` | [`findings/allocator.md`](findings/allocator.md) (storage-drain probe), [`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md) |
| session caps | ~10 concurrent `IStorage` per pool, ~10 per domain session (`0x328E02`), ~27 per process: a drain by storages caps at ~270 chunks, below cache depth (~445) | `findings/allocator.md`, storage-drain probe |
| 12-worker pool | seven handlers hold, ten do not: a `T = 19` composition does not fit, and seven guards are out of pool | [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md) §2, [`HEAP-SOLVER-PLAN.md`](HEAP-SOLVER-PLAN.md) |
| resident VM versus linear frames | their gate decides before the shot in a branching program; our frames are linear, so the decision requires either a precompiled frame per case, or a minimal VM | `NS2JB-DETERMINISTIC-ANALYSIS.md` §8.4, [`GROOMING-RACE-RESEARCH.md`](GROOMING-RACE-RESEARCH.md) §7 |
| limited measurement tools | the cost of a singleton is worthless (page return drowns the delta), `GetEntryType` cannot prove a class 42 carve (it frees its chunk), `c5` sees the dose only if the window contains the handlers | [`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md) |
| weak determinism on their side too | canonical input + refusal of everything else; about 20% per fresh boot on its own host, and it replays | [`DETERMINISTIC-GROOMING-SOLUTION.md`](DETERMINISTIC-GROOMING-SOLUTION.md) §0 |

What remains portable, and is the **law** and not the constants: eliminate short extents,
hold the page, fill the span, refuse an unknown input state, and verify by exact deltas
rather than by an address. It is this law that is missing on our side, not their numbers.

## The adjacency verdict, and what it gives on the day's logs

The gate is now in the code: `judgeAdjacency` in `examples/probe-solver-f.mjs`, a
`geometry=` line per attempt in the sweep, and the host cases in
`tools/test-solver-adjacency.mjs`. It verifies five premises, each measured on an
attempt:

```text
release  the apply burst returned exactly one page            band 0xD00..0x1100
churn    nothing moved between close and guards               |x| <= 0x800
clones   the clones cost chunks, not a page                   |x| <= 0x800
dose     the guards window paid one page                      0xF00..0x1D00
parking  both handlers were still in the service              parked = expected
```

Replayed on the two crossings of the day, the 28 sweeps give:

| attempts | verdict | readback |
|---|---|---|
| 3 (the openings of 14:25:41, 14:26:23 and 14:56:52, `apply=0xfa0 churn=0x0 clones=0x20 parked=2/2`) | **proven** | `original` |
| 25 | unreadable: release (the following attempts carve the predecessor's page) | `original` |

The three openings therefore held the five premises and still missed. The premises cover "the
guards carve a fresh page, it is the one from our release, and it contains their four
chunks". The link the gate does not cover is the third of the previous table: that the
victim's slab is the page just above. It is not on this build.

That is the answer to the question "do we need the hole". Yes: the carved page is the right one and
the victim is not above it. Forcing (hole, pressure, blockers) becomes the next
work item, not the wave composition.

## What would need to be ported, and in what order

1. ~~The synchronizer invariant, as a pure function~~ **done** (PLACE-25).
2. **The hole is already written**: the hole (1953), the 11 pressure pages and the 8 fragments live
   in the late chain. The question is not porting it but choosing where it runs:
   turn the late chain back on (`EARLY_VICTIM = false`), or graft the hole onto the early chain, which
   paid for the drain lake and has no margin left.
3. **What is really missing from the port**: the 12800-object pressure and the 440 blockers. It costs
   400 KB and 100 pages, so ~30 sessions of 480 objects against the process cap of ~27: to
   measure before writing. And before it, the settle of brackets (ALLOC-67): without a level read,
   we will not know whether the grafted apparatus holds.
4. **Input recording and refusal**: two identical samples before each step, exact delta,
   otherwise clean up and do not fire. The fork prefers ten refused attempts to one uncertain attempt, and our log already exists for that.

Tuning f, composition or dose without the apparatus amounts to adjusting the last step of a
staircase whose first steps are in another room.
