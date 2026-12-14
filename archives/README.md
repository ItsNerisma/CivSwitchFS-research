# Archives: previous generations

This folder keeps the documents that guided the work before the current generation. They are no longer
instructions: rereading them to understand a decision is legitimate, following them is not.

The truth is in [`../FINDINGS.md`](../FINDINGS.md) and [`../findings/`](../findings/). A document here that
contradicts a fact is old by construction, and the fact wins.

## Documents moved on 2026-12-10

| File | Date | What it described | What replaced it |
|---|---|---|---|
| [RUNS-ANALYSIS-GLM.md](RUNS-ANALYSIS-GLM.md) | 2026-11-30 | Five launches analyzed: grooming K=142, placement, solver | [`findings/alias.md`](../findings/alias.md), [`findings/placement.md`](../findings/placement.md) |
| [HEAP-GROOMING-ANALYSIS-LUNA.md](HEAP-GROOMING-ANALYSIS-LUNA.md) | 2026-11-30 | Same corpus seen from the heap: what the traces demonstrate and what they leave open | [`findings/`](../findings/) |
| [HEAP-ANALYSIS-OPUS.md](HEAP-ANALYSIS-OPUS.md) | 2026-11-30 | Sources of placement instability, leads toward a deterministic solver | [`HEAP-SOLVER-PLAN.md`](../HEAP-SOLVER-PLAN.md) |
| [GROOM-INVALIDATION-SPEC.md](GROOM-INVALIDATION-SPEC.md) | 2026-11-30 | Grooming by filling then invalidating K blocks before S13 | [`DETERMINISTIC-GROOMING-SOLUTION.md`](../DETERMINISTIC-GROOMING-SOLUTION.md) |
| [LOG-INSTRUMENTATION-SPEC.md](LOG-INSTRUMENTATION-SPEC.md) | 2026-11-30 | Format wave counters without an additional IPC read | Implemented: `counterVector` in [`../src/core/helpers/wave.mjs`](../../src/core/helpers/wave.mjs); the doc remains the field map |
| [HEAP-ADAPTIVITY.md](HEAP-ADAPTIVITY.md) | 2026-12-01 | Offset sweep instead of heap constants | [DETERMINISTIC_SETUP.md](DETERMINISTIC_SETUP.md), then the page model |
| [DETERMINISTIC_SETUP.md](DETERMINISTIC_SETUP.md) | 2026-12-02 | Five calibrated constants (`0x2340`, `0x2440`, 6960, `0x2FF0`) for any boot | [`FS-S2-ALLOCATOR-REPORT.md`](../FS-S2-ALLOCATOR-REPORT.md): `d` is counted in pages, not in a fixed offset |
| [HEAP-LAYOUT.md](HEAP-LAYOUT.md) | 2026-12-02 | Heap diagram and decomposition `d = pinCost + SLOT_SIZE + 0x10` | Refuted: numeric coincidence, see [`WAVE-MECHANICS.md`](../WAVE-MECHANICS.md) at the top and [`FS-S2-ALLOCATOR-REPORT.md`](../FS-S2-ALLOCATOR-REPORT.md) |
| [BENCH-SHOT-PLAN.md](BENCH-SHOT-PLAN.md) | 2026-12-05 | Bench B: ten shots per rung to measure a frequency | [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md), facts PLACE-01 to PLACE-15 |
| [BENCH-N-VALIDATION.md](BENCH-N-VALIDATION.md) | 2026-12-05 | Validate `d = N·0x1000 − 0xCC0` by a passive scale | [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md), facts PLACE-05 to PLACE-15 |
| [BENCH-SEQUENTIAL-PIN.md](BENCH-SEQUENTIAL-PIN.md) | 2026-12-05 | Is the sequential pin carrying, and is the dirty write required | WAVE-20 to WAVE-22 |
| [BENCH-DYNAMIC-PATH.md](BENCH-DYNAMIC-PATH.md) | 2026-12-05 | Dynamic path slots against spares | The dose sweep in [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md) covers the question |
| [SHORT-SHOT-FEASIBILITY.md](SHORT-SHOT-FEASIBILITY.md) | 2026-12-05 | Static evidence of the short shot (`k = 4`, `N` unobservable) | [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md); the geometry remains true |
| [SHORT-SHOT-PLAN.md](SHORT-SHOT-PLAN.md) | 2026-12-05 | Short shot plan, conditioned on shot prediction | [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md) |
| [SHOT-PREDICTION-REPORT.md](SHOT-PREDICTION-REPORT.md) | 2026-12-05 | What is observable before the shot, and the dose floor | [`FLOOR-SWEEP.md`](../FLOOR-SWEEP.md), which isolates a stronger result |
| [PROCESS.md](PROCESS.md) | 2026-12-05 | Operating procedure for the shot at aim `0x340`, proven in model only | The solver wave: [`HANDOFF-PLACEMENT.md`](../HANDOFF-PLACEMENT.md) |
| [SATURATION-PLAN.md](SATURATION-PLAN.md) | 2026-12-06 | Saturate the allocator then free the slab under the array | Became the solver's release then commit pair |
| [PROBE-PLACEMENT-SPEC.md](PROBE-PLACEMENT-SPEC.md) | 2026-12-06 | Contract of probes P1 to P4 | Executable probes live in [`../bench-probes/`](../bench-probes/); the questions are settled |
| [T2-READBACK.md](T2-READBACK.md) | 2026-12-06 | Do six neighbors opened before the wave break the alias | WAVE-22 |
| [T1-SATURATION.md](T1-SATURATION.md) | 2026-12-06 | Can a `cmd 200` target carve a page | ALLOC-15 |
| [CLASS-51-POSITION-CONTROL-RESEARCH.md](CLASS-51-POSITION-CONTROL-RESEARCH.md) | 2026-12-08 | File for static analysis: check position without emptying the cache | ALLOC-28: both leads are closed |
| [READABILITY-AUDIT.md](READABILITY-AUDIT.md) | 2026-11-27 | Readability diagnostic of `src/` before the refactoring pass | Pass finished |
| [COMMENT-VOICE.md](COMMENT-VOICE.md) | 2026-11-27 | Voice contract for the comments pass | Pass finished, the rules live in [`../../AGENTS.md`](../../AGENTS.md) |

## Documents moved on 2026-12-14

| File | Date | What it described | What replaced it |
|---|---|---|---|
| [payload-knobs-2026-12-14/](payload-knobs-2026-12-14/) | 2026-12-14 | Copy of the full payload before the freeze: all knobs of `src/core/config.mjs` and the branches they arm | Frozen production in [`src/`](../../src/): real path, verbose mode, page ladder formula |
| [PIPELINE.md](PIPELINE.md) | 2026-11-27 | Map of the old production pipeline, indexed by step numbers | The seven steps actually present in [`src/core/steps/`](../../src/core/steps/) (alias, cleanup, discovery, drain, groom, promotion, setup) |
| [ACQUISITION-LOOP-PLAN.md](ACQUISITION-LOOP-PLAN.md) | 2026-12-10 | Rolling-phase acquisition loop, never implemented (`examples/probe-loop.mjs` never existed on any branch) | The burst ladder, PLACE-45/46 in [`findings/placement.md`](../findings/placement.md) |
| [HANDOFF-2026-12-10-STORM.md](HANDOFF-2026-12-10-STORM.md) | 2026-12-10 | Storm of closes, floors, state of class 51 | ALLOC-61/62/45/70, and [`FRACTION-RETURNED-EXPERIMENT.md`](../FRACTION-RETURNED-EXPERIMENT.md) |
| [MISS-ALIAS-RUNTIME-ANALYSIS.md](MISS-ALIAS-RUNTIME-ANALYSIS.md) | 2026-12-11 | Thesis "placement is the wall" to explain the alias miss | WAVE-32 and ALIAS-46 (commit `caac26f`); the valid core of WAVE-29 lives in [`findings/wave.md`](../findings/wave.md) |
| [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md) | 2026-12-09 | Five open questions (A to E) on shot geometry | Conclusions in PLACE-28 and PLACE-30, [`findings/placement.md`](../findings/placement.md) |

## Older entries

| File | Nature |
|---|---|
| [FINDINGS-before-split-2026-12-07.md](FINDINGS-before-split-2026-12-07.md) | Verbatim copy of the single findings file before its split into seven domains |
| [worktree-before-20261130-reset/](worktree-before-20261130-reset/) | Copy of the work tree before the reset of 2026-11-30 |
| [wip-before-revert-20261129.patch](wip-before-revert-20261129.patch) | Working patch abandoned before the revert of 2026-11-29 |

## What goes in here

A document goes to the archives when it meets one of these conditions:

- it describes a procedure that the current code no longer executes;
- its lesson is already in `findings/`, and its instructions must no longer be followed;
- the pass it drove is finished.

A document stays at the root as long as it governs part of the code or a fact in `findings/` cites it as the
origin of a corrected claim. In the second case, it carries its correction banner on the first line.
