# Analysis of the last five launches: grooming, placement, solver

Analysis by GLM, 2026-11-30 in the evening. The five analyzed launches: `21:49`, `21:52`,
`21:56`, `22:18`, `22:21`. Cross-checked with `llm/HEAP-ADAPTIVITY.md`,
`llm/GROOM-INVALIDATION-SPEC.md` and `llm/FINDINGS.md`.

Sources:

- `logs/20261130-214940-914Z.log`: reference floors `0x2600/0x2810`, groom off, 3/3 misses.
- `logs/20261130-215241-054Z.log`: floor `0x600`, groom off, alias only, 2/3 aliased.
- `logs/20261130-215613-848Z.log`: floor `0x600`, groom off, full run, PID 1.
- `logs/20261130-221819-170Z.log`: groom K=142, full run, PID 1.
- `logs/20261130-222110-237Z.log`: groom K=142, 4 attempts, 0 successes, readback guard.

---

## TL;DR

1. **The race is won.** With low floors, each copy step is accepted in
   one wave (margins 600-1800 µs) in 4 runs out of 5. Only one problem remains, with
   three faces: placement.
2. **The groom does not deliver its dose.** On the 4 logged executions, fill shifts `c3`
   by `-0x14000` (5 blocks) and invalidation returns it exactly, whatever the state. The
   2.3 MiB pool planned by the spec does not exist: `K=142` is a knob with no effect, and
   the test field therefore did not test the adjacency hypothesis.
3. **The readback is blind 9 times out of 10.** It always reads slot 0 of the array
   of 10 descriptors. Each `original` failure is a failure without diagnosis, although it
   carries in itself the measurement of `d` that a solver needs.
4. The realistic solver lead draws itself: measure `d` on each attempt (multi-bucket
   readback), correct the offset in the next attempt, cut failed placements early.

---

## What the five runs say

| Run | Setting | Outcome | Exact failure mode |
|---|---|---|---|
| `21:49` | floors `0x2600/0x2810`, groom off | 3/3 misses, 54 waves | no wave exceeded `cache=0x740` in this boot: systematic `window` rejection |
| `21:52` | floor `0x600`, groom off, alias only | 2/3 aliased | a1: alias "installed" but readback `original` |
| `21:56` | floor `0x600`, groom off, full run | PID 1, 15 waves | none |
| `22:18` | groom K=142, full run | PID 1, 15 waves | none |
| `22:21` | groom K=142, full run | 0/4 | a1: 10 copy waves all `changed=canary`; a2: alias aliased but discovery sterile (changed=0, 0 candidate); a3/a4: readback `original` ×2, guard |

Two cross-cutting lessons:

- **All accepted waves in these runs are at `cache=0x690-0x740`.** The "binary
  churn" (`0x4690` = good) of the 18:00-20:00 runs no longer appears at all: it was a
  property of the save history, not a law. Waves at `0x690` land very
  well. The churn gate is almost inert in good regime: it no longer explains anything, but
  it costs nothing either.
- **The failures of run `22:21` are not timing failures.** a1 writes systematically
  in the canary zone (`changed-path` rejection), a3/a4 write somewhere (gates
  accepted, margins 700-1500 µs, `trigger` unchanged) but not where the readback looks.
  Three different placements, all detectable, none stochastic.

---

## Finding 1: the remaining problem is purely placement, in three modes

The cache array is an array of 10 descriptors (`0x5A0` total, entries of `0x90`,
bucket index `(R >> 14) % 10` per T59). The prefix written at the relative position `d`
of the buffer can go wrong in three ways, all visible in the logs:

1. **Landing on the canary path node** (`22:21` a1). Visible live:
   each wave carries `changed=canary`. The rejection is correct, but 10 waves are burned
   while wave 1 said everything. This is a **deterministic** placement failure, not a
   "not good enough" wave: retrying the same wave cannot fix it, unlike
   `pre-release` rejections, which are stochastic and where retry is the right answer.
2. **Landing on slot k ≠ 0** (`21:52` a1, `22:21` a3/a4). The write touched
   the array, but not the descriptor the readback reads. The current readback
   (`inspectCandidateCacheAlias`, a single read at `ALIAS_OFFSET`) returns a
   binary `original` verdict and throws away the position information.
3. **Right slot, sterile window** (`22:21` a2). The alias is confirmed, but the 2 MiB behind
   the candidate block contain no FS object that reacts to neighboring releases:
   10 discovery rounds for zero candidates, and along the way the state goes from `0x164000`
   to `0x23c000` (`+0xd8000`). Discovery itself is the biggest consumer of
   state budget in the pipeline.

Intriguing detail on mode 3: the snapshot score of the sterile window
(`ptrs=280, blockPtrs=131`) is **richer** than that of the two fertile windows
(`ptrs=1` and `ptrs=52`). Plausible interpretation: a window filled with block
pointers is the cache pool itself (content blocks and their descriptors), a
dense region but dead for discovery, since a neighboring storage release changes
nothing there. The correlation is the reverse of what intuition suggests; the sample is
tiny (3 points), but both numbers are already logged, so free to validate.

---

## Finding 2: the K=142 groom is a measurable wash, not a dose

The spec (`GROOM-INVALIDATION-SPEC.md` §7) sets its own acceptance criterion: the
`c3` deltas of fill must be on the order of `count × 0x4000 = 0x238000`, within 10%.
The logs say:

```text
221819 a1 : fill c3=0x90000→0x7c000   (-0x14000)  invalidate +0x14000
222110 a1 : fill c3=0x154000→0x140000 (-0x14000)  invalidate +0x14000
222110 a2 : fill c3=0x150000→0x13c000 (-0x14000)  invalidate +0x14000
222110 a3 : fill c3=0x228000→0x214000 (-0x14000)  invalidate +0x14000
```

**Constant `0x14000` (5 blocks), in four very different states, exact return
identical.** The net dose delivered is 5 blocks, not 142; the pool of fresh pages
meant to normalize placement is never created. Most likely mechanism: the content
cache is an array of 10 buckets per storage (T59), so beyond about ten distinct ranges,
reads recycle existing entries instead of allocating net. Reading 142 contiguous
blocks is churn, not filling.

Honest consequence for the test field: `21:56` (groom off) and `22:18` (groom on)
both succeed on the first attempt of a fresh state, and the four failures of `22:21`
arrive with the groom active in a degraded state. No measurable benefit of the groom,
no measurable harm either, because it does nothing. The verdict "the pool is not
adjacent" is NOT proven; what is proven is that the hypothesis has not yet been
tested, for lack of a dose.

Two options to really test it:

- **Dose-verified groom v2**: target cold and spaced-out ranges (the storage is
  `0x1288ba0f8`, there is room), one read per bucket, possibly via several distinct
  storages (G8) to multiply arrays. The acceptance criterion already exists
  in the spec; if fill does not lower `c3` by ~`count × 0x4000`, the groom does not run.
- Or abandon it temporarily and invest the wave budget elsewhere, because the most
  informative A/B costs boots and the multi-bucket sensor is more profitable.

---

## Finding 3: cumulative state dominates, with no downward actuator

In these five runs: all attempts starting below `0xc000` (before alias) succeed,
`0x70000` succeeds, everything ≥ `0x130000` fails. Taken alone, this looks like a
gate on `counter3`, but `HEAP-ADAPTIVITY.md` already refuted it (success at `0x214000`
elsewhere). Keep it as a local correlation to the boot, not as a decision.

The structural point: the measured transfer function (`191812`) knows only costs.
Pin +5 to 7 pages, candidate preparation +8, attempt boundary +2, and discovery adds
`+0xd8000` at once (`22:21`). **No known action lowers the state.** A solver that would
consist of bringing `counter3` back into a band has no actuator. The realistic control
loop therefore does not regulate the state; it regulates information and budget:

- extract the maximum from the first attempt of a fresh boot (that is where 100% of full
  successes occur: `21:56`, `22:18`, and the 20:33/20:39 runs in FINDINGS);
- turn each failure into a measurement rather than a binary;
- cut early in degraded state (the "2 original readbacks" guard already goes in that
  direction and worked twice tonight).

---

## Finding 4: the strict rising-floor arm has a blind spot

The `21:49` run (floors `0x2600/0x2810` from attempt 1) is instructive: in this
boot, no wave of the session ever produced more than `0x740` of churn. If
attempt 1 misses and the schedule escalates to `0x2600/0x2810` in such a boot,
attempt 2 will burn its 25 waves with zero acceptable waves. Escalation makes sense only
if attempt 1 *saw* high churn (`0x4690+`) and missed it. Conditioning escalation on the
churn actually observed (no wave above `0x740` in T1 ⇒ stay at `0x600` in
T2) is a one-line logic change that removes this waste.

---

## The solver, in order of payoff

### P1: multi-bucket readback (the sensor, absolute priority)

Ten reads of 16 bytes at offsets `ALIAS_OFFSET + 0x4000·k` for `k = 0..9`. No
overflow, no new risk class, recommendation already pending in
`HEAP-ADAPTIVITY.md` (§Plan 3). Two dividends:

- **Diagnosis**: an `original` at slot 0 with a visible prefix at slot k gives
  `d = g − 0x90k` for free, the solver's input, today thrown away on each failure.
- **Recovery**: a landing on slot k is not a failure, it is an alias
  installed elsewhere in the same array. The whole downstream pipeline reads via offsets; if these
  reads realign on the landed bucket (`(R >> 14) % 10 == k`), mode 2 failures
  become successes. To check: what the qualification steps and promotion
  assume about the bucket (`promotion.mjs` already checks "qualified cache buckets", so
  the machinery partially exists).

### P2: in-run correction loop (the weak, concrete solver)

With P1: attempt 1 measures `k` at readback; attempt 2 shifts the marker to
`0x2340 − 0x90·k` (the geometry of `d` is exact and stable to within two runs, the pin
guarantees it at `0x2340`). Failure stops being a verdict and becomes a regression step:
`offset ← offset − 0x90·k_measured`. The readback guard remains the final oracle of each
attempt.

### P3: budget saving on deterministic placements

- 3 consecutive `changed=canary` waves at the same copy step ⇒ abandon the attempt
  (placement failure, retrying is identical). `22:21` a1 would have returned ~8 waves and
  2 steps.
- Record `ptrs`/`blockPtrs` of the snapshot against the `changed` of discovery: if the
  inverse correlation (1-52 fertile, 280 sterile) holds over a few runs, it is a
  fertility oracle to decide after the alias whether discovery is worth its 10 rounds and
  its `+0xd8000` of state.

### P4: groom, dose or abandon

See Finding 2. As it stands, K is a button wired to nothing.

### P5: the structural lead remains adjacency

Mode 3 (sterile window) cannot be groomed as long as we do not know how to place the
candidate block near the game's FS objects. That is the hypothesis `GROOM-INVALIDATION-SPEC.md`
wanted to test, and that will have to be tested one day with a real dose. It is the only lead that
removes the race rather than driving it; everything else (P1-P3) makes it converge.

---

## Dead ends already proven, not to reopen

- Probe at offset 0 after step 1: refuted in FINDINGS (the offset field is only correct
  after the 7th step, the probe concludes "miss" everywhere).
- Absolute threshold on `counter3`: refuted in both directions by `191812`/`192352`.
- Warm-up as servo: flat on `counter3`, three attempts.
- Ladder sweep: self-destructive, already documented.

---

## Next most profitable measurement

A single run equipped with the multi-bucket readback answers three questions at once: where
the `original` actually land (slot k or outside the array?), does the `−0x90·k`
correction converge in attempt 2, and does the inverse `ptrs`/fertility correlation hold.
It is also the only change that makes each future failed run informative, a necessary
condition for a solver, even a weak one, to exist.
