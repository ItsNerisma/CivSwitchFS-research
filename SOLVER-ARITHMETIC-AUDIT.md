# Arithmetic audit of the solver: PLACE-18 against the measurements

> **Banner 2026-12-14, historical values.** The tail is 292 at the time of the audit, PLACE-20 corrects it to 324, and the solver branch lives at `GROOM_TAIL_PAGES = 480` since 12-11; the derived keep replaced it on main (`1c780ff`).

Paper audit of 2026-12-09. No console run. Each constant comes from a measurement or a
repository source, cited alongside. The statuses follow the `llm/` convention: **measured** read
from a log or the code, **derived** arithmetic redone here, **false** contradicted by the calculation.

The audit answers a single question, asked at the end of
[`PLACE-18`](findings/placement.md): *"the hold caps at 480 objects (~3.4 MB) for 3.76 MB
of input, the arithmetic is right, to be checked with figures in hand before writing"*. The answer
fits in three lines:

1. **The literal design of PLACE-18 (general free ≈ 0 at carve, the hold consumes everything) is not
   fundable**: it demands ~503 lights, above the hold cap (480) *and* the
   session cap (499, error `0xdbdabe02` at the 500th).
2. **The design as built fits in the three measured regimes**, with two margins:
   ~78-90 lights under the session cap, and the wave funded at `0x964B0` for a floor
   of `0x78000`.
3. **The binding constraint is not the hold, it is the mix budget on a deep boot**:
   ~31 lights against a game reflux measured at ~80 chunks. It is a state problem (freeze,
   window), not a volume one; no size setting closes it.

Scope, fixed after the fact: this audit certifies **volumes**, never a geometry. The
victim mechanism described in §2 (6r by freshness) is the one that [`PLACE-19`](findings/placement.md)
(2026-12-09, parallel session) declared contradictory and replaced by the mini-crossing of
[`probe-loop.mjs`](../examples/probe-loop.mjs). The two pipelines share the same constant
skeleton (drain `0x110000`, floors `0x7E000`/`0x78000`, caps 480/499, lights
`0x1B48`/`0x1C60`), so the budgets below apply to both. The probe-loop adds
one unaudited line: the victim fill, expected at a few lights, capped at 64 as an anti-drift
guard; a fill that spent its whole cap (64 × `0x1C48` ≈ `0x71C00`)
would break the wave floor (`0x78000`).

---

## 1. PLACE-18 claims, examined

| PLACE-18 claim | Actual value | Status |
|---|---|---|
| input 3.76 MB | `0x3A15C0` = 3 806 144 B = 3.63 MiB, 929 pages + `0x13C0` of slack | **measured** (`examples/probe-solver.mjs`, header); the "MB" unit floated, speak in bytes |
| hold caps at 480 objects (~3.4 MB) | `BULK_OBJECT_LIMIT = 480` (margin below the 499 per session, `0xdbdabe02` at the 500th); at `0x1B48` per object, 480 lights = `0x332700` = 3.20 MiB | **measured**; the real cap is the session, not the hold |
| "the arithmetic is right" | literally: 503 lights needed, cap 480/499 → **does not fit**; as built: the hold asks only for input − keep, ≤ 358 lights | **false for the literal, true for the constructed** |
| the hole grows by ~64 pages | no 64 is derived from the constants; the carve run = `spanPages` = ⌈15 × `0x1B30` / `0x1000`⌉ = **26 pages** (+1 for P), already implemented as a relaxed span burst in 6r | **false** |
| the hole absorbs the ~1 MB of wave work | the 64 dirty blocks × `0x4000` = 1 MiB of the commit are allocated **at file creation, in the ordinary phase**, before the hold; the in-wave writes measured `0x7C0` | **obsolete** (2026-12-08 measurement) |

The "~64 pages" and the "~1 MB" probably come from the same misread object: 64 *blocks* of
`0x4000` do make 1 MiB, but 256 *pages*, and that memory leaves the input budget
before the carve, not during. The relaxed run in 6r funds the wave from its surplus alone:
26 pages of span minus the victim's 3-page slab, plus the `0x6000` gap between
the mix floor (`0x7E000`) and the wave floor (`0x78000`).

## 2. The budget as built

Model: input `0x3A15C0`, pops measured before the hold (conditioning `0x1DB20` + groups
`0x17250` + parking `0xAFE0` + edge `0x420` = `0x40170`, net hole ~0), keep = 1 + 26 + 292 =
**319 pages** (`0x13F000`), hold at `0x1B48` per object, mix at `0x1C60` per light, floors
`0x110000` (input drain), `0x7E000` (mix), `0x78000` (wave), 6r return `0x1AFE0`,
victim `0x1B30`, pin `0x1000`. Verification script replayed locally; all totals
are exact to the byte on these inputs.

| | deep boot<br>(drain at floor) | medium boot<br>(crossing at 71) | very early boot<br>(crossing at 19) |
|---|---:|---:|---:|
| input drain lights | 370 | 71 | 19 |
| free before the hold | `0xD1190` (209 pages) | `0x2E35B0` (724 pages) | `0x33F930` (831 pages) |
| possible hold (keep 319 pages) | **0**, the keep exceeds the free space | 246 lights | 300 lights |
| mix budget | **31 lights** (`0x38270`) | 94 lights (`0xA6F60`) | 94 lights (`0xA71B0`) |
| total session (cap 499) | 409 (margin 90) | 419 (margin 80) | 421 (margin 78) |
| free at the wave | `0x964B0` ≥ `0x78000` | same | same |

The freeze regime of 2026-12-09 validates the middle column: the measured runs stop at the
mix floor at ~99 lights, the model predicts 94; the gap fits in the coarse drain granularity
(batch of 64) and the exact boot pops. The comment on
`GROOM_TAIL_PAGES` has said the same since the measurement: "At 292 the unwaited regime sat
exactly on the budget (104 needed against ~105)".

## 3. The three binding constraints, in order

1. **The session cap, 499 lights all populations combined** (drain + hold +
   conditioning + mix on the same session arena). Worst case 421/499, margin 78 lights.
   The hold cap at 480 never bites by itself: the keep (319 pages) reduces the hold demand
   to ≤ 358 lights before the drain even takes its share. **The 480 cap of PLACE-18
   is not the right variable**; watch the session total, not the hold.
2. **The mix budget on a deep boot: ~31 lights.** After a drain stopped at floor
   `0x110000`, the 9 s of pipeline let the game put ~80 chunks back into the arena
   (STATE-31); 80 × `0x1C60` = `0x38E00` against a budget of `0x38270`: **one light
   short**. That is the exact meaning of "sat exactly on the budget". The known correction is
   `GROOM_TAIL_PAGES` 292 → 324 → 480 (solver branch): +32 pages = `0x20000` = **+18 lights** of mix budget,
   paid by the hold (−14 lights), without touching the wave floors; arithmetically
   safe, to be confirmed by the measurement comment of 2026-12-09 that already motivated it.
3. **The keep freeze regime degrades on a deep boot**: keep 319 pages > free 209 pages,
   so zero hold and the promise of the 292 tail pages no longer holds. That regime cannot
   be fixed by sizes: the mix inherits a repainted arena that it cannot re-drain. That is the domain of freeze
   (`PAUSE_GAME_THREADS`) and the `DRAIN_WINDOW_MS` window, already under trial, not a constant tuning job.

## 4. What the audit does not certify

The arithmetic certifies **volumes**: each regime has the pages it announces.
It says nothing about the current open question: **the victim is dead at readback time**
(`readback=original`, ALLOC-31), and PLACE-19 reopened the geometry itself
(the probe-loop fill → recycle → aim chain has not yet been measured end to end). That is
an object survival problem between the carve and the read, outside the memory budget.
The audit therefore does not make the next console run unnecessary; it only says that a failure of
the next run cannot be blamed on volume funding.

Decisions the audit clarifies, for the next agent:

- apply `GROOM_TAIL_PAGES = 324` (the constant comment already asks for it,
  the value stayed at 292);
- if a run fails with `crossing=none` on a deep boot despite the fixed tail, do not
  look on the volume side: the budget is good, it is the state (game reflux) that moves;
- target the trough regime (input drain that crosses at 19-71 lights, c7 ≤ 0x8 on arrival),
  the only regime where margins are comfortable everywhere.

## Appendix: source constants

| Constant | Value | Origin |
|---|---:|---|
| full heap input | `0x3A15C0` | header of `examples/probe-solver.mjs` |
| cost of one light (hold, cmd 2) | `0x1B48` | measured, `BULK_OBJECT_BYTES` comment |
| cost of one light (chunk span) | `0x1C60` | mix of 14:01, PLACE-18 |
| session / hold cap | 499 / 480 | `0xdbdabe02` at the 500th, `BULK_OBJECT_LIMIT` |
| keep | 1 + spanPages + 292 pages = `0x13F000` | `planGroom` + `GROOM_TAIL_PAGES` |
| spanPages | 26 | ⌈15 × `0x1B30` / `0x1000`⌉ |
| drain/mix/wave floors | `0x110000` / `0x7E000` / `0x78000` | probe constants |
| 6r return | `0x1AFE0` (~27 pages) | 6r log, "back=~0x1AFE0" |
| pops before hold | `0x40170` | measured deltas of steps 1→3c |
| commit cache | 1 MiB in ordinary phase, `0x7C0` in-wave | step 4 comment |
