# Readability audit: CivSwitchFS

Objective: make the code navigable for a human. This audit does not judge the
correctness of the exploit, it judges the cost of reading. The measurements below are
the initial diagnosis of 26 November 2026. They do not describe the final state
of the pass.

The reference of this pass is the current working copy. It does not compare
the code to `HEAD`, because that would mix refactoring with earlier changes.

Initial scope: [src/](../../src). [persist/](../../persist) is vendored code
and stays excluded from code review. [tools/](../../tools) and
[examples/](../../examples) are also part of the pass.

---

### What the measurement says

| Measurement | Value | Reasonable threshold |
|---|---|---|
| Functions of 300 lines and more | 9 (max 1 048) | 0 |
| Functions above complexity 25 (oxlint) | 29 (max 224) | 0 |
| Functions of 200 lines and more | 15 | 0 |
| Functions of 120 lines and more | 30 | 5 |
| Parameters of [runControlWaveLoop](../src/core/steps/campaign.mjs) | 36 | 1 object |
| Helpers aggregated by [helpers/index.mjs](../../src/core/helpers/index.mjs) | 35 | one per module |
| Max nesting ([discovery.mjs](../../src/core/steps/discovery.mjs)) | 11 levels | 3 |
| Lines at 6 levels or more in `discovery.mjs` | 236 | 0 |
| Occurrences of `rootSession:` / `savedHandle:` | 16 / 15 | 1 each |
| Reassemblies `handles = {...handles, ...}` | 9 | 0 |
| Classic declarations (`CORE_FILES`) | 126 | explicit boundary |
| of which absent from any consumer file | 53 | 0 |
| of which dead everywhere | 5 (+1 exposed never called) | 0 |
| Identifiers declared twice | 1 | 0 |
| Occurrences of `var` in `src/` | 1 511 | 0 |
| Files with mixed 2/4 space indentation | 14 | 0 |
| Comments | 682 lines, 4.6% | why, not what |
| JSDoc for 439 functions | 0 | written contracts |
| Behavior automation | none | assumed hypothesis, see below |
| `npm run check` at the start of the pass | green | green |
| Minified payload | 247 254 / 500 000 bytes | 49% margin |

The 49% margin on the payload was the initial measurement. The current size
is in the end-of-pass state.

---

### State verified at the current checkpoint

`npm run check` passes with 52 verified source files and a 247 646 byte payload. The Acorn check reports zero `if` conditions above four predicates. Oxlint keeps warnings for complexity, unused variables and `prefer-const`; they do not fail the gate. The block layout rule now uses the AST and rejects bodies or closing braces on the same line. The valid check passes with exit 0; two invalid fixtures each exited 1 with a diagnostic: body on the condition line at line 1, closing brace with the body at line 2. They were removed after the check. File-by-file coverage and the three contributor paths are recorded in the last section.

The already verified batches moved the wave summary formatters into [summary.mjs](../src/core/wave/summary.mjs), renamed the metadata helper to [metadata-discovery.mjs](../../src/core/helpers/metadata-discovery.mjs), removed a diagnostic formatter without a caller, removed an unused cleanup parameter, and aligned the binding rules of [check.mjs](../../tools/check.mjs) with the new path. They also extracted the status projections and rejection cases of [log-format.mjs](../../src/core/log-format.mjs) into named helpers; the compared canary and promotion strings are identical, and the two complexity warnings of those formatters disappeared. Eight wave summary outputs were compared, then five ordinary, absent, fallback and cache cases after simplifying the `config` parameter. No behavior was executed on console.

The five IPC functions called dead in this diagnosis were not removed. The bundler automatically exposes classic declarations through `coreRuntime`, which can be used by following payloads; the absence of an internal call therefore does not prove the absence of an external caller.

---

### Read the entry point

| Function | What it owns | Contract visible to the caller |
|---|---|---|
| [run()](../../src/core.js) | Controller inputs, attempt loop, retry strategy, timing tuning and deferred log flushing. | No business result is returned; state passes through `runControl`, the logs and the calls to `runTrackedAttempt`. |
| [runTrackedAttempt()](../../src/core.js) | Attempt state, allocation tracking, payload call, cleanup independent of `/hole` and retry safety decision. | Returns `attemptState`; several fields are filled by `runPayload` then completed by cleanup. |
| [runPayload()](../../src/core.js) | One S1 to S22 attempt: acquisitions, canary, alias, discovery, promotion and cleanup branches. | Receives and mutates `attemptState`; early returns carry no result, the parent reads the shared state. |

Three passages concentrate the human cost. In [the attempt loop of `run()`](../../src/core.js), the same block chooses the reservation order, applies the new timing, handles the user stop and composes the summary. In [the `finally` and the `safeToRetry` calculation](../../src/core.js), execution failure, `/hole` cleanup, the end of memory tracking and buffer freeing feed several verdicts spread across `attemptState`. In [the handle initialization of `runPayload`](../../src/core.js), the object is reassembled through the phases; the [two canary guards](../../src/core.js) also show that `control.ok` describes the end of the operation while `control.canaryQualified` describes the business proof. The reader must follow both the resource and the qualification, then find the matching cleanup branch.

---

### The nine causes, by order of impact

#### 1. Two module systems for one program

[tools/bundle.mjs](../../tools/bundle.mjs) concatenates 20 classic files in
`CORE_FILES` order, then esbuild bundles the ESM on top. The bridge is a
`coreRuntime` object whose key list is **extracted by regular expression**
from the source (`coreBindingNames`). Concrete consequences:

- the order of `CORE_FILES` is an invisible dependency. Moving a file
  breaks distant things;
- a new declaration in the core is exported automatically, so
  nobody decides the public surface;
- 53 of the 126 classic declarations appear in no consumer file. They
  serve only between classic files. The boundary
  between core and payload is therefore neither decided nor visible;
- a file does not say what it uses. To know, you must read
  [runtime.mjs](../../src/core/runtime.mjs) and the caller.

This is the root cause of the following eight: unclear ownership produces
catch-all objects rather than interfaces.

#### 2. No named contract, bags of 36 keys

The canary step receives 36 named parameters. The call site builds a
literal of about thirty lines, then `runPayload` rebuilds the same bag three times
under the names `alias`, `analysisResources` and `addressCopy`. The same keys are
recopied: `rootSession:` 16 times, `savedHandle:` 15 times, `triggerBuf:` 9 times.

On the helpers side, it is the other convention for the same problem: a single key
`input` that the function body dereferences twenty times (`input.config`,
`input.addressPlan`, `input.candidateHandle`...). Two styles therefore coexist
in the same pipeline: exploded parameters in `steps/`, opaque bag in
`helpers/`.

Finally `handles` is reassembled nine times by `{...handles, ...x}` in
[src/core.js](../../src/core.js). The handle state at a given instant is
readable only by replaying the function mentally, line by line, in spread
order.

#### 3. Nine functions carry the whole program

| Lines | Function | File |
|---|---|---|
| 1 048 | `runPromotionAndUserStorageProbe` | [promotion.mjs](../src/core/promotion.mjs) |
| 938 | `runPayload` | [core.js](../../src/core.js) |
| 760 | `inspectFspIdentityTargetsReadOnly` | [scan.mjs](../../src/core/helpers/scan.mjs) |
| 454 | `qualifyAddressPlan` | [discovery.mjs](../../src/core/steps/discovery.mjs) |
| 435 | `installCacheAlias` | [alias.mjs](../../src/core/steps/alias.mjs) |
| 426 | `runControlWaveLoop` | [campaign.mjs](../src/core/steps/campaign.mjs) |
| 418 | `analyzeWave` | [wave.mjs](../../src/core/helpers/wave.mjs) |
| 330 | `createWaveDiag` | [diagnostics.js](../../src/core/wave/diagnostics.js) |
| 304 | `report` (nested) | [diagnostics.js](../../src/core/wave/diagnostics.js) |

Cyclomatic complexity confirms the measurement: `runPayload` 224, `analyzeWave`
140, `qualifyAddressPlan` 110, `installCacheAlias` 102, for a threshold of 25
reported by oxlint. Twenty-nine functions exceed that threshold, and the gate stays
green because they are warnings.

`runPromotionAndUserStorageProbe` is not a function, it is an anonymous object of a thousand
lines: 23 internal functions and thirteen state variables shared by closure, plus one constant. The reader must keep in mind which
helper reads which mutable state. A human cannot enter this file from
the middle.

#### 4. The reason accumulator style

[qualifyAddressPlan](../../src/core/steps/discovery.mjs) declares 19 `let` variables
at the top, assigns them in a deep `if/else if` cascade of six levels, and ends with a `return` of 23 keys. About twenty sites
write `addressFailureReason`; the final value depends on write order, not on a readable decision.

This is exactly what the repository's AGENTS.md forbids: "Prefer guard clauses
and early returns over nested conditionals". The code does not follow its own
rule, and it is this drift that makes reading costly.

#### 5. Dead code and one name for two things

Five classic core functions are called nowhere, neither in the
core nor from a payload: `ipcGetEntryTypeChecked`,
`ipcCreateDirectoryChecked`, `ipcDeleteFileChecked`, `ipcRenameFileChecked`,
`ipcWriteFileChecked`, all in
[ipc/filesystem.js](../../src/core/ipc/filesystem.js). Their cousins
`ipcCommitChecked` and `ipcDeleteDirectoryRecursivelyChecked` are alive, which makes manual sorting mandatory.

The real trap is `createScratchTree`: a live homonym exists in
[steps/setup.mjs](../../src/core/steps/setup.mjs), and the version in
[ipc/scratch.js](../../src/core/ipc/scratch.js) is exposed in `coreRuntime`
without ever being called. A repository search returns two
implementations, only one runs, and nothing says so.

`waitMs` plays a softer variant of the same trap: a single
implementation in [time.js](../../src/core/time.js), re-exported by
[runtime.mjs](../../src/core/runtime.mjs), so two names for one function.

#### 6. Nesting exceeds what a screen can show

`discovery.mjs` reaches 11 indentation levels (44 spaces) and 236 lines
live at six levels or more. `alias.mjs` reaches 10 levels over 171 lines,
`promotion.mjs` 9 levels over 88 lines. At this level, the closing brace teaches
nothing anymore and the entry condition is out of view.

#### 7. Exit logic is copied everywhere

The pattern `if (!x?.ok) { await log(...); await verboseLog(formatFailureSuffix(x)); return; }`
appears eight times, with eight hand-written messages. Each helper
reinvents its result wrapper (`(ok) => ({ok, ...})`, `lookupResult`,
`withStepData`, `failedStep`, `copyResult`). There are 60 returns
`{ok: false}` and 76 `throw`, with no rule saying which to use or where.

#### 8. Written conventions are not the code's conventions

AGENTS.md asks for four spaces, `const`, ESM and descriptive names.
The tree contains 1 511 `var`, 14 files with mixed indentation,
uppercase object keys (`SCRATCH_DIR:` in a literal, so a constant that looks like a parameter). `promotionSkipReason` in
[log-format.mjs](../../src/core/log-format.mjs) chooses the diagnostic label
of missing preconditions; the real gate is `hasPromotionPrerequisites`
in [promotion.mjs](../src/core/promotion.mjs). This displayed classification
does not decide whether the PID write can start.

A reader learning the repository rules is misled by the first file they open.

The gate now passes. Oxlint warnings remain advisory and
include high-complexity functions such as `runPayload` and
`inspectFspIdentityTargetsReadOnly`; a successful `npm run check` does not mean
these reading costs have disappeared.

#### 9. The pipeline map must follow the steps

The program numbers its steps `S1` to `S22` in their header comments.
[PIPELINE.md](PIPELINE.md) indexes them and describes their call order.
The map and the code agree on the S12 hole, on S19 inside the S18 loop,
and on the S21 to S22 header of [cleanup.mjs](../../src/core/steps/cleanup.mjs).
Keep the map up to date with any move, rename or added step.

---

### What to keep as is

- The `{ok, error}` contract on steps: consistent, close to the Result pattern.
- The three pure modules ([analysis/bytes.js](../../src/core/analysis/bytes.js),
  [cache-plan.js](../../src/core/analysis/cache-plan.js),
  [root-layout.js](../../src/core/analysis/root-layout.js)), with their `Depends on / API` header. That is the model to generalize, not to bypass.
- Comments explaining a hardware constraint: why the workers' time gap, why four fragments, why the 8 MiB dirty cap. They are worth more than the code they surround.
- The `npm run check` gate: it already catches columns, block layout,
  missing bindings and bundle size. It carries part of
  the discipline instead of the reader. It does not judge complexity: oxlint
  reports it without blocking, so 29 functions pass above 25 without a red
  number appearing.

---

### What makes the redesign risky

These constraints decide the batch order. Ignoring them produces a "clean"
refactor that breaks the exploit without changing a line of logic.

1. **Allocation order matters.** `PINNING_ALLOCATION_BYTES`,
   `HEAP_JITTER_BYTES`, `ROOT_CAPTURE_*` and the heap counters exist
   because buffer position in the heap is part of the exploit.
   Moving an `allocPage` changes the layout, even with identical logic. A
   mechanical batch must therefore preserve allocation order to the line.
2. **IPC order matters.** `roleDelays`, `guardDelays`, the order of `send`
   and the gates are the race mechanism. No sort, no
   parallelization, no factoring may reorder a send.
3. **Validation exists only on console.** There is no test suite,
   and none is planned. A batch touching behavior is therefore validated by
   a real run, with the brick risk documented in
   [BRICK_RISKS.md](../../BRICK_RISKS.md). Hence the priority for batches that
   require no run, and the rule "one batch, one proof, a possible rollback".
4. **The loader evaluates a classic script.** No `Worker`, no `fetch`,
   synchronous XHR is deadly, memory abort is uncatchable. An abstraction that
   assumes parallel promises or a full DOM does not hold.

---

### Target: one context, one pipeline, one convention

```mermaid
graph TB
    subgraph today
        A[20 classic files<br/>global scope] --> B[coreRuntime<br/>keys by regex]
        B --> C[ESM steps<br/>36 parameters]
        C --> D[ESM helpers<br/>input bag]
    end
    subgraph target
        E[ESM core<br/>explicit imports] --> F[RunContext<br/>config, handles, packets, buffers, waves]
        F --> G[steps S1..S22<br/>one function, one result]
        G --> H[pure modules<br/>no I/O dependency]
    end
```

Three decisions carry everything else.

1. **One `RunContext`**, created once in `runPayload`, with named
   sub-objects: `ctx.config`, `ctx.handles`, `ctx.packets`,
   `ctx.buffers`, `ctx.waves`. Steps take `ctx` and return a
   result. No more 36-key bag, no more spread, no more recopying.
2. **A handle registry** with `closeAll()`, replacing `handles` and its
   nine reassemblies. Cleanup becomes a single call, and handle state
   becomes named data instead of a write history.
3. **The pure leaves the dirty.** Any predicate or computation that reads neither IPC nor
   memory (byte classification, candidate choice, line formatting)
   goes into `analysis/`, with a `Depends on / API` header and zero input-output dependency. What is pure can be re-read and checked alone, without console.
   The rest keeps its explicit inputs and outputs.

---

### Five-batch plan

| Batch | Content | Risk | Exit proof |
|---|---|---|---|
| 0 | Pipeline map and module map; filling `S12`/`S19`; file headers straightened | none | one page is enough to follow S1 to S22; `npm run check` green |
| 1 | Review exposed dead code, `var` to `const/let`, indentation, and the boundary between skip classification and promotion gate | almost none | `npm run check`, build, diff read file by file |
| 2 | Extraction of pure code from `scan.mjs`, `wave.mjs`, `discovery.mjs` to `analysis/` | low | functions moved without a single `allocPage` moved; diff read |
| 3 | `RunContext` and handle registry, removal of the nine spreads and bags, common failure helper | medium | `npm run check`, build, one canary run |
| 4 | Splitting the nine big functions, early returns in `qualifyAddressPlan`, named `RetainedEndpoint` | high | full console run with canary flip |

Each batch ends with `npm run check`, `npm run build`, payload size comparison, and map update.

Without tests, three nets replace an automated suite: the
`npm run check` gate, payload size and shape, and reading a diff
where each batch stays small enough to read end to end. A batch that
exceeds that size is a batch to split, not a batch to read faster.

---

### Rules to keep after the redesign

Without these rules, the debt returns in three sessions.

- A function is under 60 lines, or its header says why it is longer.
- A shared object carries a domain name. Anonymous `input` bags and uppercase keys are forbidden.
- A pipeline step is a function named `S<n>` and appears in the
  map. A step absent from the map is a documentation bug.
- An exit condition becomes a guard with an immediate return. No
  reason accumulator.
- Any pure function goes into `analysis/` and keeps a
  `Depends on / API` header. A pure function that imports the runtime is an architecture
  bug.

---

### Upcoming decisions

1. Decide whether the five IPC functions without an internal caller are part of
   the interface offered to following payloads before removing them.
2. Keep the S1 to S22 map up to date when a step changes name, number
   or file.
3. Check whether the precondition classification of `promotionSkipReason`
   can share the contract of `hasPromotionPrerequisites` without changing
   the gate order.
4. Keep `npm run check` green and maintain its import, syntax,
   formatting and bundle size checks.

---

### Appendix: method

The numbers come from an Acorn parser on `src/`: length of each
function, including nested ones, indentation depth per file,
declarations and cross-references core/consumers, occurrences of `var`,
comment density. The payload was built with `npm run build`
(no console access). The measurement scripts are disposable and not
part of the repository.

---

### File-by-file coverage

The decisions describe this review, not the origin of each difference present in `git status`. "Modified" means a readability change made during this pass. "Reviewed, kept" means the contract or placement remains useful. "Structural finding" flags a known cost this pass did not rewrite. Moved files have a line for their new path and a transition line for the old path.

#### Entry, configuration and pure analysis

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [src/core.js](../../src/core.js) | Entry, retry and pipeline orchestration; `runPayload` keeps state and cleanup outputs at the top. | Modified: canary summary layout; before/after strings compared. Orchestration cost remains structural. |
| [src/core/analysis/bytes.js](../../src/core/analysis/bytes.js) | Byte classification; pure module without runtime. | Reviewed, kept: useful analysis boundary; syntax and bundle checked by `npm run check`. |
| [src/core/analysis/cache-plan.js](../../src/core/analysis/cache-plan.js) | Cache plan choice from available proofs. | Reviewed, kept: pure computation; no IPC access to extract. |
| [src/core/analysis/root-layout.js](../../src/core/analysis/root-layout.js) | Recognition of the root memory layout. | Reviewed, kept: pure computation with autonomous contract. |
| [src/core/config.mjs](../../src/core/config.mjs) | Configuration constants specific to the tested build. | Reviewed, kept: firmware-specific values; do not generalize them without hardware proof. |
| [src/core/format.js](../../src/core/format.js) | Classic formatters consumed by the runtime bridge. | Reviewed, kept: classic and ESM scripts do not have the same import boundary. |

#### Helpers

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [src/core/helpers/cache.mjs](../../src/core/helpers/cache.mjs) | Cache alias installation and reading; I/O and data choice interleave. | Structural finding: high complexity kept for a dedicated pass; linter run and gate green. |
| [src/core/helpers/index.mjs](../../src/core/helpers/index.mjs) | Facade gathering helpers and exposing them to steps. | Modified: export updated after renaming the metadata helper; imports checked by the bundle and the gate. |
| [src/core/helpers/metadata-discovery.mjs](../../src/core/helpers/metadata-discovery.mjs) | Metadata anchor discovery; bulky algorithm with read and fallback handling. | Modified: the name distinguishes the helper from [steps/discovery.mjs](../../src/core/steps/discovery.mjs); caller import and bundle checked. |
| [src/core/helpers/scan.mjs](../../src/core/helpers/scan.mjs) | Memory scan and read-only inspection of FSP identities. | Modified: multiline blocks restored to repository style; predicate and read order unchanged, gate green. |
| [src/core/helpers/util.mjs](../../src/core/helpers/util.mjs) | Memory, byte and text utilities previously mixed. | Modified: wave summaries have an owning module; private `padRight` without caller removed. Summary outputs compared. |
| [src/core/helpers/wave.mjs](../../src/core/helpers/wave.mjs) | Wave preparation and analysis; `analyzeWave` gathers many decisions. | Structural finding: kept to avoid moving allocation and execution order with pure logic. |

#### IPC, runtime and steps

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [src/core/ipc/decode.js](../../src/core/ipc/decode.js) | Decodes CMIF replies and result codes. | Reviewed, kept: IPC word details stay near the decoder; syntax checked. |
| [src/core/ipc/domain.js](../../src/core/ipc/domain.js) | Manages domain objects and IPC handles. | Reviewed, kept: handle lifecycle must stay visible to callers. |
| [src/core/ipc/filesystem.js](../../src/core/ipc/filesystem.js) | Raw commands and verified FS service wrappers. | Structural finding: five wrappers without an internal caller are kept, because `coreRuntime` exposes them to following payloads. |
| [src/core/ipc/mount.js](../../src/core/ipc/mount.js) | Mounts filesystems and translates their replies. | Reviewed, kept: mount preconditions stay tied to the sessions used. |
| [src/core/ipc/scratch.js](../../src/core/ipc/scratch.js) | Classic helpers for the scratch FS, including a homonym `createScratchTree`. | Structural finding: kept, its dynamic export can be used outside the repository. |
| [src/core/ipc/sessions.js](../../src/core/ipc/sessions.js) | Opens, clones and closes service sessions. | Reviewed, kept: owns the sessions, no refactor of their close order. |
| [src/core/ipc/storage.js](../../src/core/ipc/storage.js) | Opens and queries storages, including clones. | Reviewed, kept: result shapes and handles are specific to IPC commands. |
| [src/core/ipc/transport.js](../../src/core/ipc/transport.js) | Prepares and sends IPC requests. | Reviewed, kept: low-level transport stays separate from response decoding. |
| [src/core/log-format.mjs](../../src/core/log-format.mjs) | Status projections and pipeline rejection messages. | Modified: text decisions extracted; canary and promotion strings compared exactly. `formatAliasTiming` no longer receives its unused `alias` argument. |
| [src/core/logger.mjs](../../src/core/logger.mjs) | Serializes the log queue and its output. | Reviewed, kept: write order and fallback behavior matter more than a cosmetic split. |
| [src/core/memory.js](../../src/core/memory.js) | Classic memory read, write and allocation primitives. | Reviewed, kept: each unknown access requires memory map validation; no exploit change. |
| [src/core/offsets.js](../../src/core/offsets.js) | Addresses of the tested build and memory constants. | Reviewed, kept: offsets tied to the firmware and the reference game. |
| [src/core/rop.js](../../src/core/rop.js) | Defines the layout and reads results of worker frames described in [src/core/threads.js](../../src/core/threads.js). | Reviewed, kept: frame offsets are coupled; no rewrite without worker proof. |
| [src/core/promotion.mjs](../src/core/promotion.mjs) | Writes and verifies PID identities then tests User. | Modified: multiline blocks aligned to style; the gate remains `hasPromotionPrerequisites`, no order change. The main function remains a structural cost. |
| [src/core/runtime.mjs](../../src/core/runtime.mjs) | Bridge of classic bindings to ESM imports. | Reviewed, kept: exposure by name is coupled to declarations extracted by the bundler. |
| [src/core/steps/alias.mjs](../../src/core/steps/alias.mjs) | Prepares the canary candidate then installs the cache alias. | Modified: duplicated private diagnostic implementation removed; the active formatter is in [src/core/wave/summary.mjs](../src/core/wave/summary.mjs). Installation complexity remains structural. |
| [src/core/steps/campaign.mjs](../src/core/steps/campaign.mjs) | S11 wave control loop; carries many worker parameters and states. | Modified: wave summary import moved and call simplified; eight outputs, then five representative cases, compared. |
| [src/core/steps/cleanup.mjs](../../src/core/steps/cleanup.mjs) | S21 retires the candidate; S22 closes scratch and handles. | Modified: unused `candidateHandle` parameter removed from S22; S21 remains owner of its close. Gate green, no console execution. |
| [src/core/steps/discovery.mjs](../../src/core/steps/discovery.mjs) | S15 to S18 qualify neighbors, pointers and address; S19 is inside the S18 loop. | Modified: multiline blocks restored to style; state accumulation in `qualifyAddressPlan` remains structural. |
| [src/core/steps/setup.mjs](../../src/core/steps/setup.mjs) | S1 to S10 acquire sessions, scratch, buffers, requests and workers. | Modified: block presentation only; handle acquisition and return order kept. |
| [src/core/threads.js](../../src/core/threads.js) | Thread scheduling and management primitives. | Reviewed, kept: worker order and duration condition the race window. |
| [src/core/time.js](../../src/core/time.js) | Defines the classic `waitMs` wait. | Reviewed, kept: `runtime.mjs` re-exports the same implementation, there are not two timers. |
| [src/core/visuals.mjs](../../src/core/visuals.mjs) | Displays and limits logs in GameFace; can forward to persistence. | Reviewed, kept: partial DOM and global fallback impose several cases; unused-catch warnings remain advisory. |

#### Waves

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [src/core/wave/diagnostics.js](../../src/core/wave/diagnostics.js) | Builds diagnostics and the final report; `report` aggregates many facts. | Structural finding: extraction risky because several closures share collection and rendering. |
| [src/core/wave/orchestration.js](../../src/core/wave/orchestration.js) | Runs a wave and coordinates workers, barriers and results. | Modified: multiline blocks restored to style; execution sequence and short-circuit preserved. |
| [src/core/wave/reservation.js](../../src/core/wave/reservation.js) | Reserves and frees a wave's resource groups. | Reviewed, kept: reservation state and lifecycle stay in one place. |
| [src/core/wave/summary.mjs](../src/core/wave/summary.mjs) | Formats wave summaries displayed by the pipeline. | Modified: family moved from [src/core/helpers/util.mjs](../../src/core/helpers/util.mjs); outputs compared on qualified, rejected, cache, fallback and path cases. |

#### Tools and example

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [tools/build.mjs](../../tools/build.mjs) | Payload build entry point. | Reviewed, kept: delegates to the bundler; the bundle was built without sending code to the console. |
| [tools/bundle.mjs](../../tools/bundle.mjs) | Classic script order and binding exposure to the ESM bundle. | Structural finding: order and regex extraction form an implicit contract; no exposed declaration was removed. |
| [tools/check.mjs](../../tools/check.mjs) | Syntax, binding, size and layout gate. | Modified: AST detection of inline bodies and closing braces; valid check exit 0, two invalid fixtures exit 1 with one diagnostic each at the expected lines. |
| [tools/lint-predicates.mjs](../../tools/lint-predicates.mjs) | Warns on `if` tests with more than four atomic predicates. | Reviewed, kept separately: the Acorn walk and scope differ from [tools/check.mjs](../../tools/check.mjs); final result, zero predicate warnings. |
| [tools/persist-build.mjs](../../tools/persist-build.mjs) | Assembles persistence builder inputs. | Reviewed, kept: third-party inputs are not modified; the persistence command was not run. |
| [tools/persist.mjs](../../tools/persist.mjs) | Sends the persistence artifact to the console. | Reviewed, kept: read only, command forbidden without explicit request. |
| [tools/send.mjs](../../tools/send.mjs) | Sends the payload to a console. | Reviewed, kept: no connection or send command was run. |
| [examples/user-storage.mjs](../../examples/user-storage.mjs) | Example consumer of `globalThis.fspSrv`. | Reviewed, kept in this pass: useful for the downstream contract; `npm run check` checks syntax, without proving a console run. |

#### Renamed path

| File | Role and main difficulty | Conclusion and proof |
|---|---|---|
| [src/core/helpers/discovery.mjs](../../src/core/helpers/metadata-discovery.mjs) | Old name of the metadata discovery module, ambiguous with the step of the same name. | Path removed by rename, not by deleting the algorithm: the implementation is in [src/core/helpers/metadata-discovery.mjs](../../src/core/helpers/metadata-discovery.mjs); imports and bundle were checked. |

#### Local notes and files outside coverage

| File | Role | Conclusion |
|---|---|---|
| [READABILITY-AUDIT.md](READABILITY-AUDIT.md) | Diagnosis memo and decisions of this pass. | Modified: coverage, changes, proofs, limits and contributor path recorded here. |
| [PIPELINE.md](PIPELINE.md) | Local map of steps S1 to S22. | Modified: the contract distinguishes technical success, business qualification and resource effects. |
| [FINDINGS.md](../FINDINGS.md) | Hardware and exploit facts to keep between sessions. | Reviewed, kept: no new fact changes how to work on the native milestone. |
| [ROADMAP.md](../ROADMAP.md) | Milestones, exit proofs and next task of native work. | Reviewed, kept: this readability pass did not advance a native milestone. |

[llm/resources/](../resources) and [persist/](../../persist) remain read-only references or third-party inputs, per [AGENTS.md](../../AGENTS.md). The bundle produced by the build is a generated artifact, not a source examined line by line; no send or persistence on console was launched. The local example included in scope is [examples/user-storage.mjs](../../examples/user-storage.mjs).

#### Three contributor paths

| Intention | Reading path | Verification without console |
|---|---|---|
| Discover the project | [README.md](../../README.md), then `run`, `runTrackedAttempt` and `runPayload` in [src/core.js](../../src/core.js), the [PIPELINE.md](PIPELINE.md) map, then [HOW_IT_WORKS.md](../../HOW_IT_WORKS.md). Offsets and ROP details can wait as long as the change does not touch this boundary. | `npm run check` covers syntax, imports/bindings, layout and payload size; it does not demonstrate hardware behavior. |
| Change a displayed text | Canary summary in [src/core.js](../../src/core.js), step texts in [src/core/log-format.mjs](../../src/core/log-format.mjs), wave line in [src/core/wave/summary.mjs](../src/core/wave/summary.mjs); follow the caller before editing. | Compare exact strings for a normal case, absent data and a fallback, then run `npm run check`. The cases compared during this pass are recorded above. |
| Change a repository rule | Oxlint rules in [.oxlintrc.json](../../.oxlintrc.json), predicate counting in [tools/lint-predicates.mjs](../../tools/lint-predicates.mjs), integration checks in [tools/check.mjs](../../tools/check.mjs), npm scripts in [package.json](../../package.json). | The layout check was tried on an invalid inline body and a valid case; the invalid case emits a diagnostic at the concerned line, then `npm run check` passes again after removing the fixture. |

#### Limits after this pass

Module boundaries and a few formatters are easier to find again, but the core remains costly to split without hardware proof. `runPayload` orchestrates sessions, qualification, early returns and cleanups; `runControlWaveLoop` carries a large set of parameters; `analyzeWave`, `qualifyAddressPlan`, `installCacheAlias` and promotion still gather many decisions. The linter reports these functions without blocking them. `npm run check` validates the bundle's mechanical structure, not the IPC nor the result on Switch 2.

---

### Pass of 27 November 2026: step readability

This pass takes the diagnosis above without rewriting the exploit: same
IPC order, same allocation order, no log message modified. The gate remains
`npm run check`, and the payload went from 251 624 to 252 980 bytes.

#### What changed

| File | Change | Contract preserved |
|---|---|---|
| [src/core.js](../../src/core.js) | `runPayload` now unfolds ten named phases (`prepareFileSystemResources`, `openStorageAndWorkers`, `runCanaryPhase`, `prepareCandidatePhase`, `installAliasPhase`, `runPointerSearchPhase`, `qualifyAddressPhase`, `promotePidOne`, `retireAndRunFinalCleanup`) sharing a single `ctx`. The nine `{...handles}` disappear in favor of an object filled in place. The retry loop extracts `cloneTimingSchedule`, `canTestPreReservationFallback`, `accumulateRunTotals`, `formatTimingAdjustment`. | Identical call order; branches before the `try` still trigger no guarded cleanup. |
| [steps/setup.mjs](../../src/core/steps/setup.mjs) | S1 to S10 carry their number in JSDoc instead of a first-line comment. `createScratchTree` (181 lines) becomes a list of guarded commands plus five helpers (`createScratchRoot`, `createCanaryChain`, `sendAbortControl`, `createSpanTree`, `commitScratchTree`), all wired to a single `failScratch`. | Same FS command sequence, same `removeScratchTree` then `helpers.cleanup` pattern before each failure return. |
| [steps/canary.mjs](../src/core/steps/canary.mjs) | `classifyCampaignState` leaves the campaign result; JSDoc headers on the loop, the wave and transitions. | The six campaign states are produced in the same priority order. |
| [steps/alias.mjs](../../src/core/steps/alias.mjs) | `installCacheAlias` receives eleven parameters instead of thirty-six: the `copy` bag (the caller's `addressCopy`) plus `canaryState`. Wave analysis reuses `analysis` instead of recopying nineteen keys. The diagnostic counters of a step (margin ranges, gate rejections, path replies) move into `trackRange`, `recordGateRejections` and `recordPathReplyFailures`. | Same values read, same increments; `wavesJoined`, `wavesStarted` and `workerStateSafe` still come from the canary state, not from the copier result. |
| [steps/discovery.mjs](../../src/core/steps/discovery.mjs) | The eight end-of-loop `break` become `decideSeedVerdict`, and duration accumulation becomes `addTimingDuration` / `addTimingValue`. `qualifyAddressPlan` keeps its accumulators but gains a header describing the order of proofs. | Each `continue` / `stop` return matches the original branch. |
| [steps/promotion.mjs](../../src/core/steps/promotion.mjs) | Transaction header: order of the six phases, what the closure shares, what the `finally` owns. **The internal structure is not split**: see the limit below. | No phase line touched. |
| [steps/cleanup.mjs](../../src/core/steps/cleanup.mjs) | The four S21 failure returns go through `failRetirement`. S22 builds a single target list (`closeTargets`) used for the expected count and the close. | Same close order, same expected count, same verdict. |
| [helpers/](../../src/core/helpers) | JSDoc on exported entry points (scan, wave, cache, util, metadata-discovery, index); `/* */` block for the seed decision and durations. | No behavior change. |
| [src/core/config.mjs](../../src/core/config.mjs), [ipc/](../../src/core/ipc), [wave/](../../src/core/wave), [threads.js](../../src/core/threads.js), [log-format.mjs](../../src/core/log-format.mjs) | Dividers uniformized as `// ----- Name -----`; 102 stacked comment blocks converted to `/* */`; JSDoc on exported formatters. | Log text unchanged. |

#### Assumed limits of this pass

`runPromotionAndUserStorageProbe` (978 lines) and
`inspectFspIdentityTargetsReadOnly` (677 lines) keep their nested helpers. Splitting them requires turning the shared closure into an explicit state object, and these two functions write PID fields or judge root identity: an order error there costs the console. The retained compromise is a header describing the transaction, not a split. `qualifyAddressPlan` keeps its nineteen accumulators for the same reason.

The five IPC functions without an internal caller stay in place: `coreRuntime` exposes them to following payloads.

#### Verification

`npm run check` green: 55 files, zero `if` conditions above four predicates, payload 252 980 / 500 000 bytes. No send or console access: the changes preserve IPC and allocation order, but the hardware proof remains a complete run with canary flip.
