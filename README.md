> [!NOTE]
> A month of my life went into this research. It was LLM-assisted sure, but a credit is appreciated ! Also it's kindoff rough as this is basically a research harness repo, enjoy 💃

# CivSwitchFS research

Research repository for the [CivSwitchFS](https://github.com/ItsNerisma/CivSwitchFS) project. It holds the heap analysis, exploit measurements, solver work, and the findings behind the payload.

Paths written [src/](https://github.com/ItsNerisma/CivSwitchFS/tree/main/src), [examples/](https://github.com/ItsNerisma/CivSwitchFS/tree/main/examples), and [tools/](https://github.com/ItsNerisma/CivSwitchFS/tree/main/tools) refer to CivSwitchFS `main`. The solver files [examples/probe-solver.mjs](https://github.com/ItsNerisma/CivSwitchFS/blob/experiments/solanum-port-attempt/examples/probe-solver.mjs) and [examples/probe-solver-f.mjs](https://github.com/ItsNerisma/CivSwitchFS/blob/experiments/solanum-port-attempt/examples/probe-solver-f.mjs) live on branch [`experiments/solanum-port-attempt`](https://github.com/ItsNerisma/CivSwitchFS/tree/experiments/solanum-port-attempt). Raw console logs cited by the findings live in [`logs/`](logs/).

---

### How to read this repo

There are three levels of text. Do not mix them.

| Level | Where | Rule |
|---|---|---|
| Canonical | [`FINDINGS.md`](FINDINGS.md) and [`findings/`](findings/) | One fact per ID. Edited in place. It wins on conflict |
| Current | root documents, linked below | They govern part of the code or prepare the next step |
| Historical | [`archives/`](archives/) | Evidence and narrative. Never an instruction |

**Humans.** Open [Where to start](#where-to-start) for a task, or [Root documents](#root-documents) for the full list. Read [Production and solver branch](#production-and-solver-branch) first to know which code is live.

**Agents.** Read in this order:

1. [`FINDINGS.md`](FINDINGS.md): the index. It links to the domain file that owns each question.
2. The matching domain in [`findings/`](findings/).
3. The working document for your task from [Where to start](#where-to-start).
4. [`archives/`](archives/) only as history.

Two rules:

- A hardware fact comes from `findings/`, never only from a root document.
- A document older than the fact that contradicts it is stale.

#### The seven domains

| Domain | Question it answers |
|---|---|
| [`findings/allocator.md`](findings/allocator.md) | How the FS S2 allocator splits, counts, and caps |
| [`findings/wave.md`](findings/wave.md) | How a wave behaves and what it leaves behind |
| [`findings/alias.md`](findings/alias.md) | Why the alias succeeds or fails, and how to prove it |
| [`findings/state.md`](findings/state.md) | Whether a run is measurable in this state, or must reboot |
| [`findings/placement.md`](findings/placement.md) | What geometry we target, and why that one |
| [`findings/promotion.md`](findings/promotion.md) | Why promotion fails while the alias succeeds |
| [`findings/platform.md`](findings/platform.md) | Whether this is even possible on this target |

---

### Where to start

| I want to | Read |
|---|---|
| Know what is true now | [`FINDINGS.md`](FINDINGS.md), then the relevant domain file |
| Pick up the solver | [`SOLVER-GUIDELINES.md`](SOLVER-GUIDELINES.md), then [`HEAP-SOLVER-PLAN.md`](HEAP-SOLVER-PLAN.md) and [`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md) |
| Understand the class 51 population and the next arm | [`FRACTION-RETURNED-EXPERIMENT.md`](FRACTION-RETURNED-EXPERIMENT.md), with ALLOC-61 and ALLOC-62 |
| Read the copy wave figures | [`WAVE-STATISTICS.md`](WAVE-STATISTICS.md), with WAVE-29, WAVE-30, and ALLOC-72 |
| Understand guard parking (WAVE-35) | [`PARKING-WAVE-ANALYSIS.md`](PARKING-WAVE-ANALYSIS.md) |
| Know which geometry the fork builds and which one we lack | [`FORK-GEOMETRY-COMPARISON.md`](FORK-GEOMETRY-COMPARISON.md), with PLACE-23 |
| Understand why the late chain was replaced | [`EARLY-VICTIM-REDESIGN.md`](EARLY-VICTIM-REDESIGN.md), with ALLOC-50 |
| Understand the `0x340` aim and the dose | [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md), then [`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md) |
| See the three conditions of a successful shot and the dependency tree | [`SHOT-MODEL.md`](SHOT-MODEL.md), then the `placement` and `wave` findings |
| Understand the console FS allocator | [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md) |
| Compare our chain to the reference fork | [`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md) |
| Choose a grooming lead | [`DETERMINISTIC-GROOMING-SOLUTION.md`](DETERMINISTIC-GROOMING-SOLUTION.md), then [`GROOMING-RACE-RESEARCH.md`](GROOMING-RACE-RESEARCH.md) |
| Read the saturation bench record, refuted on 2026-12-14 | [`SATURATION-PROTOCOL.md`](SATURATION-PROTOCOL.md), with ALLOC-83 |
| Check a budget before coding | [`SOLVER-ARITHMETIC-AUDIT.md`](SOLVER-ARITHMETIC-AUDIT.md) |
| Arm a console run | [`EXPERIMENT-PREFLIGHT.md`](EXPERIMENT-PREFLIGHT.md), then "Multi-run sessions" in [`AGENTS.md`](https://github.com/ItsNerisma/CivSwitchFS/blob/main/AGENTS.md) |
| Understand why the amortized release was refuted | [`AMORTIZED-RELEASE-PROTOCOL.md`](AMORTIZED-RELEASE-PROTOCOL.md) |
| Prepare the decisive run (miss decomposition) | [`DECISIVE-RUN-PROTOCOL.md`](DECISIVE-RUN-PROTOCOL.md), with WAVE-29 and WAVE-30 |
| Read the post-mortem of the seven copies in one wave | [`HANDOFF-SEVEN-COPIES-ONE-WAVE.md`](HANDOFF-SEVEN-COPIES-ONE-WAVE.md) |
| Try the pipelined reservation group | [`PIPELINED-GROUP-PROTOTYPE.md`](PIPELINED-GROUP-PROTOTYPE.md) |
| Browse earlier work | [`archives/README.md`](archives/README.md) |
| Read the code of a knob or trial branch cited by a finding | [`archives/payload-knobs-2026-12-14/`](archives/payload-knobs-2026-12-14/) |
| Understand the exploit end to end | [`HOW_IT_WORKS.md`](https://github.com/ItsNerisma/CivSwitchFS/blob/main/HOW_IT_WORKS.md) |

---

### Production and solver branch

Two generations are live.

**Production** is [src/core/](https://github.com/ItsNerisma/CivSwitchFS/tree/main/src/core) on `main`. It has five steps (alias, cleanup, discovery, promotion, setup) and the regime gate. It promoted PID 1 and opened user storage (ALIAS-46). Freeze is armed (`FREEZE_GAME_THREADS = true`, PLACE-43). The path is frozen since 2026-12-14. Knobs and trial branches are gone from the payload. All configurations live in [`archives/payload-knobs-2026-12-14/`](archives/payload-knobs-2026-12-14/).

**Solver** lives on branch `experiments/solanum-port-attempt` (from `test/determinism`). Files: [examples/probe-solver.mjs](https://github.com/ItsNerisma/CivSwitchFS/blob/experiments/solanum-port-attempt/examples/probe-solver.mjs) and [examples/probe-solver-f.mjs](https://github.com/ItsNerisma/CivSwitchFS/blob/experiments/solanum-port-attempt/examples/probe-solver-f.mjs). `EARLY_VICTIM` is armed. It also uses `COMMIT_WAVE_WRITES`, `SWEEP_MAX_F`, and `RELEASE_LEAD_NS`. None of this is on `main`. Documents from December 7 to 12 are its history: [`HEAP-SOLVER-PLAN.md`](HEAP-SOLVER-PLAN.md), [`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md), and the solver wave.

```mermaid
timeline
    title Five generations, two live
    November : Heap exploration, calibrated offsets, groom K=142 (archives)
    Dec 5 to 6 : Page model, guard dose, 0x340 aim, benches (foundation)
    Dec 7 to 8 : Deterministic port of the fork, solver plan, guidelines
    Dec 9 to 10 : Late chain refuted, early victim, acquisition loop (never coded)
    Dec 11 to 14 : Solver waves, freeze armed, batched release ; alias promoted, PID 1, USER STORAGE ACCESS VERIFIED
```

---

### Root documents

| Document | Date | Role |
|---|---|---|
| [`FINDINGS.md`](FINDINGS.md) | living | Index of all findings and statuses. Links to the domain files |
| [`SATURATION-PROTOCOL.md`](SATURATION-PROTOCOL.md) | 2026-12-13 | Saturation bench. Refuted 2026-12-14 by ALLOC-83. Arm disabled: `SATURATION_LEAVE_C3 = 0` |
| [`AIM-SAFETY.md`](AIM-SAFETY.md) | 2026-12-11 | Aim safety analysis. Refutes "0x340 is the only safe aim". N=1 family. Start `+0x20`. Cited by PLACE-31 |
| [`SAFE-AIM-N2-LEAD.md`](SAFE-AIM-N2-LEAD.md) | 2026-12-13 | N2 lead: burst tested on 12-13 (PLACE-33/44). `Z` varies per boot |
| [`DESIGN-SATURATION-F0.md`](DESIGN-SATURATION-F0.md) | 2026-12-11 | Class-42 design. Refuted 12-11 by WAVE-38/ALLOC-82. U4 resolved by WAVE-39 |
| [`LEAD-A-ANSWER.md`](LEAD-A-ANSWER.md) | 2026-12-10 | Extent selection rule and A/B order test. Canonical with ALLOC-68/PLACE-29 |
| [`PARKING-WAVE-ANALYSIS.md`](PARKING-WAVE-ANALYSIS.md) | 2026-12-12 | Why the ARM=64/WAVE=0 form did not park. Current mechanics: WAVE-35, parking lives on dirty data inside the wave |
| [`HANDOFF-SEVEN-COPIES-ONE-WAVE.md`](HANDOFF-SEVEN-COPIES-ONE-WAVE.md) | 2026-12-12 | Seven-copy form: transport, gates, `collectSpans`, packet replies, margin. No more crash (`write64`). Margin unreliable |
| [`AMORTIZED-RELEASE-PROTOCOL.md`](AMORTIZED-RELEASE-PROTOCOL.md) | 2026-12-12 | Amortized-release knob. Refuted 2026-12-12 (`COPY_RELEASE_EVERY_N_STEPS = 1`). Post-mortem |
| [`PIPELINED-GROUP-PROTOTYPE.md`](PIPELINED-GROUP-PROTOTYPE.md) | 2026-12-12 | Pipelined group prototype: geometry, `onPoll`, per-copy release, S0/S1/S2. Design only, never merged |
| [`DECISIVE-RUN-PROTOCOL.md`](DECISIVE-RUN-PROTOCOL.md) | 2026-12-11 | Decisive run section 14. `SWEEP_MAX_F` diff never applied (WAVE-32). Replaced by burst ladder (PLACE-45/46) |
| [`WAVE-STATISTICS.md`](WAVE-STATISTICS.md) | 2026-12-10 | 41 shots: dose scale, `n = f+9` law, correlations, limits |
| [`FRACTION-RETURNED-EXPERIMENT.md`](FRACTION-RETURNED-EXPERIMENT.md) | 2026-12-10 | Landing curve, throwaway session, and why crossing needs a loss |
| [`FORK-GEOMETRY-COMPARISON.md`](FORK-GEOMETRY-COMPARISON.md) | 2026-12-10 | What the fork builds: hole, pressure, blockers, held page. Three steps missing on our side |
| [`DETERMINISTIC-GROOMING-SOLUTION.md`](DETERMINISTIC-GROOMING-SOLUTION.md) | 2026-12-10 | Grooming synthesis. Superseded by PLACE-43/44 and WAVE-39 |
| [`HANDOFF-2026-12-10-APPARATUS.md`](HANDOFF-2026-12-10-APPARATUS.md) | 2026-12-10 | Solver port handoff at `7e8c8b3`. Five openings pass. Pressure, groups, edge order refuted by PLACE-29 |
| [`EARLY-VICTIM-REDESIGN.md`](EARLY-VICTIM-REDESIGN.md) | 2026-12-09 | Early victim design, behind the chain selector |
| [`GROOMING-RACE-RESEARCH.md`](GROOMING-RACE-RESEARCH.md) | 2026-12-09 | Five grooming axes, off-console |
| [`SOLVER-ARITHMETIC-AUDIT.md`](SOLVER-ARITHMETIC-AUDIT.md) | 2026-12-09 | Paper audit of volumes. Source of PLACE-20 |
| [`SOLVER-GUIDELINES.md`](SOLVER-GUIDELINES.md) | 2026-12-08 | Working contract: glossary, dead leads, delta rules |
| [`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md) | 2026-12-08 | Analysis of the `so1anum/ns2jb` fork. Grooming reference |
| [`HEAP-SOLVER-PLAN.md`](HEAP-SOLVER-PLAN.md) | 2026-12-07 | Solver framework plan. Phase 1 on solver branch. Later phases weakened by ALLOC-53/50 |
| [`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md) | 2026-12-06 | Ported fork construction. Basis of the default chain. Order corrected by redesign |
| [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md) | 2026-12-06 | Origin of the current law: one aim, sweeping dose |
| [`SHOT-MODEL.md`](SHOT-MODEL.md) | undated | Three conditions for a successful alias and the dependency tree. Two premises outdated, see banner |
| [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md) | 2026-12-05 | Founding report of the S2 allocator. Pointed to by the roadmap |
| [`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md) | 2026-12-05 | Formula `d = N·0x1000 + k·0x600 − c·0x330`. Still valid; correction at top |
| [`S2-FS-ALLOCATOR.md`](S2-FS-ALLOCATOR.md) | 2026-12-05 | Earlier model. Kept because findings cite it. Correction banner at top |
| [`WAVE-MECHANICS.md`](WAVE-MECHANICS.md) | 2026-12-05 | Earlier wave mechanics. Correction banner at top |
| [`EXPERIMENT-PREFLIGHT.md`](EXPERIMENT-PREFLIGHT.md) | 2026-12-02 | Six questions before spending a console |
| [`BACKLOG.md`](BACKLOG.md) | 2026-12-10 | Ideas outside P0: cost, gain, risk. Historical, last updated 12-10 |
| [`ROADMAP.md`](ROADMAP.md) | 2026-12-05 | Pointer: post-`fspSrv` work is in CivSwitchNativeLoader |

---

### Archives

Everything in [`archives/`](archives/) is history. Index: [`archives/README.md`](archives/README.md).

A finding that cites a knob, a trial branch, or a function removed by the 2026-12-14 freeze points to [`archives/payload-knobs-2026-12-14/`](archives/payload-knobs-2026-12-14/). The code lives there at its original path, prefixed by the archive folder.
