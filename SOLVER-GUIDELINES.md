# Solver guidelines

> **Banner 2026-12-14: target obsolete.** The single cold shot at aim `0x340` (§7-9, §22) cannot hit: the first attempt is cold (`n = f + 7`, `c = 2`; WAVE-30, PLACE-31) and WAVE-32 shows that the single-attempt config `f = 0` structurally shoots short; the current route is the burst ladder (PLACE-45/46).

Working agreement for the agent building the deterministic heap solver.
Read this file before touching solver code. It replaces ad-hoc context
with a stable reference that survives session boundaries.

The solver constructs N=1 (one free page under the target array) then
fires a single copy at the absolute floor aim. It adapts the `so1anum`
fork's deterministic placement to our build (Civ7 1.0.0, firmware 23.0.1).

## Glossary

Every variable lives in region B (26 MiB, pages 0x1000) of the FS process.

| Term | What it is | Domain | Target |
|---|---|---|---|
| N | Free pages below the target array's slab | {1,2,3,4} observed | N=1 |
| k | Chunk index of the array in its class-51 slab | 0..7 | k=0 |
| c | Class-42 chunks held by guards at trigger time | 2 × live guards | c=4 (2 guards) |
| f | Free class-42 chunks in the head slab | 0..4 | f=0 |
| d | Distance from copy buffer to target array | `N·0x1000 + k·0x600 − c·0x330` | d=aim |
| aim | Offset of the forged header in the trigger path | - | 0x340 (floor) |
| P | The single page built by the synchronizer | 1 page exactly | verified by delta |
| dose | Total class-42 chunks held during the wave | measured by `cmd 1009` dip | 0xCC0 (4 chunks) |
| hit | d = aim, the header lands on the array | - | success |
| short | d > aim, the write stops below the array | - | safe, retry |
| cross | d < aim, the write enters the array | - | stop immediately |
| kick | A class-2 allocation that forces deferred page returns | - | placed before the base read |

### The distance formula

```
d = (N − floor(2g/5)) · 0x1000 + k · 0x600 − (2g mod 5) · 0x330
```

At N=1, k=0, g=2 (four chunks, zero pages carved): `d = 0x1000 − 0xCC0 = 0x340`.

This is the absolute floor. At aim=0x340, the write can never cross the array for any
N >= 1 (proved by exhaustion in `tools/test-floor-sweep.mjs`).

## Class geometry: resolved (2026-12-07)

The earlier reading was that the trigger's copy buffer sits in class 43 because its path is
`0x353` bytes. That is wrong, and the correction is in [`ALLOC-19`](findings/allocator.md):

| Buffer | Request | Class | Stride | Slab |
|---|---|---|---|---|
| Path copy (`FUN_0006a730`) | `align8(length + delta)`, `0x358` at `aim = 0x340` | 43 | `0x360` | 3 pages, 14 chunks |
| Overflow scratch (`FUN_0006be40` @`0x6bf0c`) | constant `0x301` | 42 | `0x330` | 1 page, 5 chunks |

The aim measures the distance to the **scratch**, so the distance formula is unchanged:

```
d = (N − p) · 0x1000 + k · 0x600 − c · 0x330
```

A 3-page class-43 slab needs an order-2 block, so it cannot be served from a run of 1 to 3
pages: `p = 0` in every observed run. At `N = 4` it can take the bottom of the run and leave
one page below the array, which is `c = 0` and `d = 0x1000`, a short miss at the floor. The
floor `0x340` stays brick-free for every `N`.

What follows from the table, for the solver:

- Guards stay in class 42, `P` stays a class-2 construction, and the single shot stays at
  `aim = 0x340`. No class-43 re-derivation.
- The path copy stays class 43 up to `aim = 0x34B` with `delta = 2` and becomes class 44
  (`0x380`, 2 pages) at `0x34C`, so the floor has 11 bytes of margin.
- A `-0x360` in a wave window means the path copy was still live at trigger time: add `p`
  to the model instead of blaming the construction.
- The `dip = 0x1050` from `logs/20261206-130626-064Z.log` stays unexplained and proves
  nothing about the trigger's class: `c5` counts chunk strides, not slab carves.


## Dead ends: do not explore

| Lead | Why it is dead | Reference |
|---|---|---|
| Read allocator state via fsMemory | The 0x4000 block containing `pool.start` starts one page before the heap, in an uncommitted `.bss` gap. Three console runs died. | ALLOC-16, ALLOC-18 |
| `svcQueryProcessMemory` wrapper | No wrapper in Civ7 main text, SDK text, or FS module. Application NPDM has the bit clear. | ALLOC-17 |
| Re-deriving the aim with a class-43 buffer | The overflow buffer is the constant `0x301` scratch, class 42. The `0x353` bytes belong to the transient path copy. | ALLOC-19 |
| Cache conditioning before pin | Breaks the wave trigger (WAVE-20) and the window (PLACE-35). | WAVE-20, PLACE-35 |
| Class-2 saturation | Refuted: the lever does not reach its goal in the measured regimes. | ALLOC-83, ALLOC-84 |
| Hold-cure | Dead: holding buys 192 bytes, ~730 would be needed. | ALLOC-59 |
| "Arrival predicts stock" | Refuted: the crossing is a rate, not a gate. | ALLOC-50, ALLOC-71 |
| Serial mini | Never drains the cache. | ALLOC-53 |
| Canary as safety judge | Blind to offset and data reads. Only catches a deeper landing. | WAVE-01 |
| `c3`/`c5` to observe region B | `c3` is region A quantized to 0x4000. `c5` counts chunk bytes but cannot see slab carves. Neither sees N. | ALLOC-15, WAVE-18 |
| `ipcFileInvalidate` | Returns `UnsupportedOperation` (6398) on this build. | PROMO-02 |
| Modify `persist/` | Vendored upstream code (MIT). Linter and formatter skip it. | AGENTS.md |
| Probe capacity (`cmd 2` 499, `cmd 400` 14307) | Exhausting the table poisons the heap permanently. Do not rerun. | WAVE-03, ALLOC-05 |
| Held-open fill (six `ipcOpenFile` kept open) | The IFile session retains 0x28 (cl. 3), 0x40 (cl. 4) and 0x138 (cl. 20); never a class-42 chunk; the short fill paths do not even transit class 42. | ALLOC-21, T124 |

## Delta verification rules

Every construction step verifies itself through `cmd 1009` (`GetAndClearMemoryReportInfo`).

1. **One read per sample.** `readAllocationCounters` sends `cmd 1009` twice internally and
   returns the second response. The first read resets the interval; the second measures an
   empty one. To measure a transient, read once before and once after the operation.

2. **The oracle is `c5` (index 5), `exp_heap_peak_free_size`.** It counts chunk bytes in the
   expHeap region. It sees class-2 and class-13 allocations. It does not see region-B slab
   carves or page-level buddy events.

3. **Deltas, not absolutes.** The contract is `free_after == free_before − expected_bytes`.
   Never gate on an absolute value like `0x368F40`. The entry free on our build is `0x3A15C0`,
   stable after reboot, but different from the fork's.

4. **The kick pattern.** Page returns from the buddy are deferred to the next allocation.
   Closing objects gives `−0x20` (chunk overhead); the following allocation returns the pages.
   The kick (one class-2 `cmd 400` allocation) must precede the base read in the wave, or
   the page return masks the dose.

5. **Background delta.** BCAT contributes `0xE040` on some boots. If a known delta appears
   between two samples, carry it and replay it at each restoration check.

## File reference by task

| Task | Read these | Skip these |
|---|---|---|
| Class geometry | `ALLOC-19` in `findings/allocator.md`, `config.mjs` class constants | `ALLOC-13` in full |
| Construction of P | `HANDOFF-PLACEMENT.md`, `HEAP-SOLVER-PLAN.md` sections M3-M4 | `findings/alias.md`, `findings/promotion.md` |
| Wave without pin | `HANDOFF-PLACEMENT.md` section 7, `NS2JB-DETERMINISTIC-ANALYSIS.md` sections 5-6 | `findings/state.md` |
| Drain class-51 | `steps/drain.mjs`, `HEAP-SOLVER-PLAN.md` section M1 | `findings/promotion.md` |
| Dose measurement | `HANDOFF-PLACEMENT.md` wave table, `WAVE-21` in `findings/wave.md` | Most of `findings/wave.md` |
| Safety proof | `HEAP-SOLVER-PLAN.md` safety section, `tools/test-floor-sweep.mjs` | `findings/state.md` |

## Implementation plan

### Phase 0: class-43 geometry (done, 2026-12-07)

**Result:** classes 41 to 44 and 51, read from `fsp_srv_flat.bin`:

| Class | Stride | Pages/slab | Chunks/slab |
|---|---:|---:|---:|
| 41 | `0x300` | 3 | 16 |
| 42 | `0x330` | 1 | 5 |
| 43 | `0x360` | 3 | 14 |
| 44 | `0x380` | 2 | 9 |
| 51 | `0x600` | 3 | 8 |

The buffer that overflows is the constant `0x301` scratch, class 42, so `aim = 0x340`
stays reachable and the distance formula does not change. Details, evidence and the open
`0x1050` dip: [`ALLOC-19`](findings/allocator.md). No code change, no console run.

### Phase 1: the solver probe (written 2026-12-07)

**Goal:** `examples/probe-solver.mjs` runs the full construction (steps 0-6) and the wave
(step 7) at the floor aim.

**Written:** the probe is the 2026-12-06 placement checkpoint (`git show
26886d8:examples/probe-placement.mjs`), trimmed to its solver path. The construction is the
measured one, unchanged. Three things differ from the checkpoint:

1. **The verdict moved to the payload.** The checkpoint chained `memoryNonzero64` and a
   `saveTo` result redirect inside the trigger worker. Those gadgets and `frameResultDest`
   were removed by the 2026-12-07 rewind to the production build, so the payload now blanks
   the trigger path (`write8(triggerSource, 0)`) when the band check says abort. An empty path
   is refused by the kernel before it allocates, so an aborted shot still costs one IPC.
2. **Every trigger send got its own handle slot.** The checkpoint listed four send indexes
   for a worker that sends ten times (two accounting reads, seven header writes, one post
   read). A send whose slot stays zero goes out on handle zero and fails at the transport,
   silently: the packet keeps the previous reply. Only the first of the seven zero-byte writes
   could ever have landed, so the forged header was never complete.
3. **The dead modes are gone** (P2 cycles, T1 saturation, capacity, release, burst, persist,
   class-42 and dose arms), along with the gadget verifier, whose whole encoding list was the
   removed decision gadgets. `GADGET_MEMCPY`/`GADGET_MEMSET` are the only gadgets left and the
   production wave exercises them on every run.

**Verification:**
- Steps 0-6: exact delta match with the HANDOFF values.
- Step 7: `dose=page, gate=open`, a dip between `0x1500` and `0x2100` on at least 4/6 runs.
- Trigger: returns `0x2eec02` (copy wave canonical).
- Readback: `aliased` at `0x1400000`.

**One file in `examples/`, no changes to `src/core/`.** The dose to look for is a carved page
(`dip ~0x1CC0`), not the chunk-only `0xCC0`: with an old slab the trigger's scratch cannot be
the fifth chunk of P. On this build the band is a note, not a veto: `judgeAccounting` keeps
`inside = true`, so the shot always leaves and an off-band run is a safe short miss. The
blanking path is still wired for the day the gate earns authority back.

### Phase 2: validate on console

**Goal:** a confirmed hit at the re-derived aim on at least 3 boots.

**What the user does (never the agent):**
- `npm run send -- <console-ip>` with the probe payload.
- Report the log.

**What the agent does:**
- Analyze the log.
- Adjust timing/delays if the gate does not open.
- Document results in findings.

### Phase 3: integrate into the production pipeline

**Goal:** a new step `src/core/steps/solver.mjs` that replaces the ladder.

**Only after phase 2 succeeds.** The ladder stays as fallback.

**Changes:**
- New step file with the construction pipeline.
- Config additions for solver mode (`SOLVER_MODE`, construction constants).
- The wave composition changes: 4 workers (release, commit, 2 guards, trigger) instead of 13.
- Host tests for the new pure functions.
- `npm run check` must pass.

### Phase 4: production validation

**Goal:** hit rate >= 95% on 20 boots with the solver, compared to the ladder's ~85%.

**What the user does:** 20 boots, log each, report.

## Wave composition: fork vs production vs solver

| Role | Fork (13 workers) | Production (11-13 workers) | Solver (5 workers) |
|---|---|---|---|
| commit | W0: 64 dirty blocks, `cmd 10` | W0: 7 MiB write, `cmd 10` | W0: 64 dirty blocks, `cmd 10` |
| bottleneck | - | W1: `IStorage::Read` 64 KiB | - |
| fragments | - | W2-W5: `cmd 1002` path pieces | - |
| canary | - | W6: `GetEntryType` 0x5A0 path | - |
| release | W9: `CloseObject` on group owner | W9: `CloseObject` + pin | release: `CloseObject` |
| guards | 2 × `cmd 5` rename, 0x301 paths | 3-4 × `cmd 5` rename, 0x301 paths | 2 × `cmd 5` rename |
| trigger | `cmd 7` with `cmd 1009` gate | W12: `cmd 7` with abort guard | trigger: `cmd 7` with `cmd 1009` gate |
| pin | - (construction replaces it) | `cmd 200` in canary window | - (construction replaces it) |

The solver wave is simpler: no pin, no canary, no fragments, no bottleneck. The trigger
carries its own accounting gate (`cmd 1009` before the copy, branchless cancel if the dose
is wrong). The shape gate is replaced by the `cmd 1009` dose check.

## Measured construction deltas (HANDOFF-PLACEMENT, 2026-12-06)

These are the values the probe must reproduce. Any mismatch means the construction is wrong
or the heap state changed.

| Step | Operation | Delta | Notes |
|---|---|---|---|
| 0 | Census | `free=0x3A15C0` | Stable after reboot |
| 1 | Conditioning (8 `cmd 2` + 8 `cmd 200`) | `−0x1BD30` | `8×0x1C34 + 8×0x1B30` |
| 2 | Population (8 groups of 59 class-13) | `−0x17250` | `472 × 0xD0 = 0x17240` (+0x10 overhead) |
| 2b | Parking (11 pages class-2) | `−0xAFE0` | `11 × 0x1000` |
| 3 | Hole (1953 class-2 objects) | `−0xF420` | `1953 × 0x20 = 0xF408` (+0x18) |
| 4 | Pressure (12800 class-2) | `−0x64000` | Exact |
| 5 | Synchronizer (255/127) | `−0x20` | Chunk-level, not page |
| 5c | Fill (127 children) | `−0xFE0` | Exact, requires a kick just before |
| 5d | Release P | `kick=+0x1000` | Page returned as one block |
| 6 | Targets (10 `cmd 200`) | `10 × 0x1B30` then `0x328E02` | Cap at ~18 entries |

## Grooming optimization (post-validation)

Ideas to explore once the solver hits reliably. The hold (step 4) is the
bottleneck: 341 sequential `cmd 2` at ~13 ms each = 4.6 s, half the total
grooming time. Two independent levers and one deeper rethink.

### Use reservation groups instead of cmd 2 for the hold

`cmd 2` (OpenContentStorage) costs ~0x1C48 per IPC but takes ~13 ms because
the server mounts a full ContentStorage. Reservation groups (`cmd 1200`,
59 × 0xD0 class-13 objects) cost ~0x4BEC per IPC and take ~3 ms (measured at
step 2: 8 groups in 24 ms). Same volume, fewer round-trips:

| Method            | Cost/IPC | Time/IPC | IPCs for 2.4 MiB | Time   |
|-------------------|----------|----------|------------------|--------|
| `cmd 2` (current) | 7 KiB   | 13 ms    | 341              | 4.6 s  |
| Reservation group | 19 KiB  | 3 ms     | 124              | 0.4 s  |

Class-13 stride (0xD0) and group size (59) live in the FS module, not the
game, so the cost is the same for any title on the same firmware. This
matters for smaller games (SB4): `cmd 200` allocates less expHeap per open
there, making `cmd 2` even less efficient per round-trip while reservation
groups stay constant.

Open questions: session-level cap on reservation groups (the population
already uses 8; can we open 130?), and cleanup cost (each group is closed
with `closeReservationGroup`).

### Parallelize the hold with raw workers

The infrastructure exists (raw workers, signal pages, scheduling). Open
3-4 arena sessions, give each to a worker, each opens ~85 `cmd 2` (or
~30 reservation groups) in parallel. Workers write object IDs or success
counts to a shared signal page; the payload closes them later with the
corresponding session.

Estimated gain with 4 workers: ÷4 on whatever the per-IPC method costs.
Combined with reservation groups, the hold drops to ~0.1 s.

### Adaptive hold: stop when the buddy is clean

The hold currently consumes `free - keepBytes` blindly. But the buddy is
deterministic (smallest-fit, bottom-first): if the free space is already
one contiguous extent at the frontier, the synchronizer will land at its
base regardless. The hold has nothing to consume.

Idea: skip the hold, attempt the synchronizer directly, check the delta.
If `P ≠ 0x1000`, add targeted pressure and retry. Converges in 2-3
iterations instead of eating 2.4 MiB. Each iteration is one burst + one
delta check (~0.5 s), so 1-1.5 s total.

This eliminates the dependency on heap volume entirely: a 26 MiB heap
and a 13 MiB heap (SB4) take the same time.

### Combined estimates

| Approach                       | Hold time | Total grooming |
|--------------------------------|-----------|----------------|
| Current (cmd 2, blind)         | 4.6 s     | ~10 s          |
| Reservation groups only        | 0.4 s     | ~6 s           |
| Adaptive iterations            | 1-1.5 s   | ~5 s           |
| Groups + adaptive              | ~0.3 s    | ~4 s           |
| Groups + adaptive + parallel   | ~0.1 s    | ~2 s           |


## Testing strategy

Each milestone has a host test before the console bench.

1. **Host test first.** Write a test in `tools/` that models the expected behavior with
   `heap-sim.mjs` or pure arithmetic. The test must pass with `npm run check`.

2. **Console bench second.** The user (never the agent) runs the probe on console. The agent
   analyzes the log and compares with the host test predictions.

3. **Delta as oracle.** The `cmd 1009` delta is the primary oracle. fsMemory is a secondary
   diagnostic, only usable after a successful promotion, and only on proven heap pages.

4. **One variable per bench.** Never change two things in the same console run. If timing and
   path length both need testing, run them on separate boots.

5. **Findings on mismatch.** Any delta that does not match the prediction becomes a finding
   in `llm/findings/allocator.md` (or `placement.md`), with the log reference. Do not silently
   adjust the prediction.
