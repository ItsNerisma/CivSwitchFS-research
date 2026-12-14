# Rolling-phase acquisition loop plan

> **Archived on 2026-12-14.** The rolling-phase loop described here was never implemented: `examples/probe-loop.mjs` never existed on any branch (verified: `git rev-list --all --objects | grep probe-loop` is empty); the chosen path is the burst ladder (PLACE-45/46).

> Status 2026-12-10: unknown number 1 (the aim and the grain of the throw) is settled, see
> `PLACE-19`. The aim has no window; the tail cannot move the victim (it lives in
> the slab cache, the victim at the buddy boundary), so the throw remains at tail granularity,
> without Solanum profiles. The victim is named by mini-crossing after the 6r (Option 2, operator
> decision): implemented in `examples/probe-loop.mjs`, K2=3, K=6, tail=3. First instrumented run
> (`logs/20261209-073922-127Z.log`, STATE-37): entire chain traversed, clean failure at the fill
> (budget 28.2 lights, need ~30); `GROOM_TAIL_PAGES` 292 → 324 funds the
> fill. The two retry rules remain to be exercised (the boot was trough, everything crossed on the
> first attempt).

Decided with the operator on the evening of 2026-12-09, after sixteen experiment runs.
Measured context: see `STATE-36` (the crossing law) and `STATE-34` (the flat window).
The frame is that of Solanum's `rejectAllocatorInterference`
(`NS2JB-DETERMINISTIC-ANALYSIS.md`, section 4.5), without its fixed values.

## The principle

An acquisition run no longer tries the crossing once: it tries up to K times,
and each attempt differs from the previous one by a phase throw. The run succeeds when
an attempt takes the page (front -> victim -> wave -> readback); it fails cleanly
by reporting the readings of each attempt. The loop is as much an instrument as an
engine: the number of throws per success measures the boot margin, and each failure
accumulates as data.

## The retry rules (decided with the operator)

1. **No front at the input drain** (floor-cap, deep boot): retry anyway, up to
   K2 attempts (operator decision). The release closes the drain lights again, we
   return to the drain, and each attempt logs its depth. The agent's initial opinion
   (the failure is structural, the depth is reread) is recorded as a prediction to falsify:
   the fixed point 376 of warm boots suggests that our own chunks recycle, but the
   game variance between attempts has never been measured in this regime; the loop
   will do it. Abandon only after K2 readings.
2. **No front at the mix** (floor-stop): retry, but **never identical**. A retry without
   variation eats the same chunks again and fails at the same place (measured: 83, 91, 99
   reproducible to the light).
3. The variation comes from two sources, with no heap value:
   - **the phase throw**: the release between attempts keeps an unaligned tail, partial
     slabs remain, and the boundary of the next carve shifts;
   - **the game drift**: the live reflux (measured: a few dozen chunks per unfrozen
     hunt) rolls the dice on its side.

## The shape of an attempt

```text
[run]
  input drain
    no front -> release lights, RETRY (rule 1, up to K2)
    front -> continue
  placement (hole, parking, synchronizer/P, pin)
  mix (up to front or floor)
    front -> victim -> wave -> readback -> SUCCESS, end of run
    floor -> phase-roll: release mix lights with unaligned tail
              -> attempts left ? back to mix : CLEAN FAILURE
```

The release between attempts only closes the mix lights again (and the boundary if it exists),
not the placement: P, the hole and the guards stay in place, only the hunt lights are
relaunched. The readings of each attempt (lights, delta per opening,
front position if found) go to the log.

## The constraints

- **No fixed heap value**: the only numeric check is the cost of our
  own allocations (0x1C60 per light, the cached/between/front classifier already in
  place). Nothing is calibrated against a boot.
- **The wave floor is untouchable** (0x78000, its lead); the budget of each attempt
  remains bounded by it. The loop does not grow the budget, it rerolls the dice.
- **The aim geometry**: this is open question number one. The phase throw shifts
  the victim by one slab fragment; the aim targets an address. Solanum solves exactly this
  problem with its consumption profiles (4+35, 3+5) that align the target on a
  span boundary: our throw must probably be **at span granularity, not chunk granularity**,
  so that the shifted victim stays in the aim window. To settle before
  writing the code, possibly by reading the aim tolerance in the wave code.

## The unknowns to settle at implementation

1. The aim tolerance to a shifted victim (constraint above), decisive.
2. K, the attempt budget (each costs ~1-2 s of IPC and its light quota; the
   whole run must stay under the send timeout, 240 s).
3. The size of the unaligned tail (one span fragment? two?), guided by 1.
4. If the before-3b bisector runs before: its result (a boot-dependent culprit,
   operator caveat) can reduce the structural term and bring the boot closer to the
   threshold; the loop then absorbs the residual variance, its real function.

## The proposed work order

1. Settle question 1 (the aim and the throw granularity) by reading the wave code;
   if the aim requires an exact position, the throw becomes a consumption aligned
   to Solanum (one profile per attempt) rather than a random tail.
2. Implement the loop in a dedicated probe (`examples/probe-loop.mjs`), without touching the
   current pipeline: the probe inherits the session, the drain and the mix, adds the loop
   and its logs.
3. A first run in instrument mode (small K, detailed logs) to read the distribution
   of the throws; then raise K if the margin allows.
