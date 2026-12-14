# Bench: dynamic path slots

## The goal

The `base` mode launches the four path slots and fills each slot that the payload
does not use with a one-byte spare. The `dynamic` mode launches only the slots that carry
a real piece.

We want to measure two things:

1. the rate of `0x1670` without the spares, against reference E5 (8/8);
2. whether `0x670` starts hitting, because the layout moved.

## What the mode changes

| rung | real pieces | base spares | base workers | dynamic workers |
|---|---|---|---|---|
| `0x670` | 1 | 3 | 13 | **10** |
| `0x1670` | 2 | 2 | 13 | **11** |
| `0x2670` | 4 | 0 | 13 | 13 |

The `dynamic` mode sets `SPARE_PATH_ROLES = []`. Everything else follows in the code:

- `workerRoles` = `[0, 1] + FRAGMENT_ROLES + [6, 9] + GUARD_ROLES + [12]`;
- `throughRoles`, `OVERLAP_COUNT` and `tailResults` follow `FRAGMENT_ROLES` + `SPARE_PATH_ROLES`;
- `configurePayload` no longer writes a one-byte descriptor for the spares;
- `buildPlans`/`executeWave` launch only `workerRoles`;
- `settings` displays `path-spares=dynamic`.

The `0x2670` is identical in both arms: its 4 fragments are real, it never had
a spare. The gain of dynamic mode is therefore on the low rungs, not on the last.

## Armed config

```text
PATH_SPARE_SCHEDULE = ["dynamic"]
PIN_PHASE_SCHEDULE = ["mini"]
SHOT_PLAN_MODE = "ladder"
LADDER_HOLD_AFTER_HIT = true
BENCH_ATTEMPT_LIMIT = 10
BENCH_STOP_AFTER = "alias"
DIRECT_PIN_IN_WAVE = true
```

The run was sent on 2026-12-05 21:50. Reference: E5, `logs/20261205-211750-081Z.log`,
8/8 at `0x1670`, 10/10 qualifications, zero `displaced`.

## Run (2026-12-05 21:50)

Log `logs/20261205-215004-328Z.log`. Ten attempts, `path-spares=dynamic`.

| att | marker | readback | before-alias |
|---|---|---|---|
| 1-2 | `0x670` | `original` | `0x4000` |
| 3-10 | `0x1670` | **aliased 8/8** | `0x4000` / `0x8000` |

```text
DIRECT ALIAS SUMMARY: aliased=8 original=2 displaced=0 rate=80.0% (8/10)
WAVES: attempts=10 · setup=10 · copies=70 · total=80 · 8.0 per attempt
```

The pin qualifies 10/10 in one wave, zero canary, zero `displaced`, `STATE IS SAFE TO RESTART`.
The two `0x670` miss: the layout stayed at 3 pages, the spares were not carrying the run.
The `0x1670` aliases 8/8, exactly reference E5, with 10/11 workers instead of 13.

## Reading

| observation | reading |
|---|---|
| `path-spares=dynamic` in `Settings` | this is indeed the arm |
| `0x670` misses twice then `0x1670` | the layout did not move; the `0x1670` rate is comparable to E5 |
| `0x670` hit | the run went to 2 pages; `0x1670` would be a crossing; the ladder stops at `0x670`, that is safe |
| `0x1670` aliases 8/8 or better | dynamic mode reproduces the reference; it can be moved to production |
| `0x1670` aliases less than 6/8 | the spares carried part of the layout; it must be recalibrated or base kept |
| `canary` / `displaced` | the session stops; hard reboot |

## Risks

- **`0x670` can change.** The spares send real requests with a one-byte path; removing them
  changes the heap, the priorities and the spans. `0x670` must be re-probed; never force
  `0x1670` if `0x670` hits.
- **The `0x1670` rate can move.** That is the measurement; reference E5 is another boot.
- **The gates.** `shape`/`OVERLAP_COUNT` and `tails` follow the launched roles; the code
  derives them from `SPARE_PATH_ROLES`, but a counting regression would show as `gate=rejected`.
- **`0x2670` does not change.** Its 4 fragments are real; dynamic mode does not touch it.

## Revert

```diff
-    var PATH_SPARE_SCHEDULE = ["dynamic"];
+    var PATH_SPARE_SCHEDULE = ["base"];
```

The `base` arm keeps the spares and the 13 workers. The tests that verify the geometry of the
four slots pass `pathSparePhase: "base"` to `createFspIdentityConfig`.
