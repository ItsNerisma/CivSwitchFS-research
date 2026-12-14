# Deterministic setup implementation guide

Replace heap-layout guesses with values discovered and validated at runtime. This does not make the race itself deterministic: `fsp-srv` still processes concurrent requests in a scheduler-dependent order. The target is deterministic setup selection: use a known-good offset by default, verify it through the alias readback, and discover it at runtime when the default does not match the system.

This version replaces the marker sweep approach (Stages 2-4 of the previous document), which was invalidated by hardware testing on 2026-11-30. See `llm/FINDINGS.md` for the proof.

---

### What the hardware proved

Three runs on the reference console (firmware 23.0.1, Civ 7 1.0.0) established two facts:

1. **The canary flip is not offset-specific.** Testing at `0x2100` instead of `0x2340` produced the same qualified flip rate (2/5). The overflow fills the CacheEntry area with `0x2F` (`/`) regardless of where `selectedDir` is placed. The canary cannot distinguish the correct offset from a wrong one.

2. **The alias readback is offset-specific.** Running the full pipeline at `0x2100` completed all 7 field copies, but readback returned "original" instead of "aliased". The copies wrote at the wrong heap position. `inspectCandidateCacheAlias()` in [src/core/helpers/cache.mjs](src/core/helpers/cache.mjs) is the reliable discriminant.

The marker sweep used canary flips to narrow offset candidates before alias installation. Since the flip carries no offset information, a sweep based on it cannot converge. The alias readback is the only runtime signal that proves the offset.

### What still holds

- The pipeline at `0x2340` works on the reference system: 100% flip rate after filler removal (13 → 11 workers).
- Thread pinning to one core and priority ordering make the slab allocator's LIFO behavior reproducible.
- The existing qualification gates (`checkWindow`, `pre-release`, `paths`, `shape`) remain protective.
- The 59 reservation objects, their `0xD0` size, and the allocation sequence are firmware facts, not offset-dependent.
- Stage 1 (parameterized marker offset) is implemented and valid; it stays.

### What varies across systems

The offset `0x2340` is empirical, carried from Kurumuz's SmileBASIC through ns2jb and the Civ VII port. It represents the byte distance from the slab chunk start to the CacheEntry metadata, which depends on the allocator's layout at the moment of the race. Different consoles may have different base memory maps, background services, or slab states. The alias readback detected a wrong offset at `0x2100`: the mechanism to discover this exists. The question is how to find the right one efficiently.

---

### Classify the values before changing them

| Value | Classification | First action |
|---|---|---|
| `MARKER_OFFSET` | Heap-layout value, varies across systems | Default `0x2340`. Verified by alias readback. Discovered by offset sweep (Stage 4) if default fails. |
| `EXTENT_SIZE` | Derived from marker and path layout | Computed from `MARKER_OFFSET`. No change needed until the offset changes. Preserve the current fragment protocol. |
| `CANARY_LENGTH` | Read size for canary check | May change if switching to differential read (Stage 2). |
| Pin allocation cost | Runtime observation, currently measured during a race | Keep `6960` as guard. Independent calibration is a separate experiment (Stage 5). |
| `cmd 1200` object size | Firmware structure, established as `0xD0` | Keep `59 × 0xD0 = 0x2FF0` as a structural guard. |
| `WINDOW_MINIMUM_CACHE_HELD` and `FIELD_MINIMUM_CACHE_HELD` | Protective acceptance thresholds | Keep active values fixed. Evaluate after measuring first-wave statistics (Stage 6). |
| `ALIAS_OFFSET` | Design choice constrained by storage and heap bounds | Keep `0x1400000`. Add a storage-size preflight separately. |
| Worker delays | Race tuning parameters | Keep current values. Adjust only after first-wave measurement (Stage 3). |

The constants live in [src/core/config.mjs](src/core/config.mjs). Payload construction and wave analysis live in [src/core/helpers/wave.mjs](src/core/helpers/wave.mjs), campaign transitions in [src/core/steps/canary.mjs](src/core/steps/canary.mjs), buffer setup in [src/core/steps/setup.mjs](src/core/steps/setup.mjs), reservation accounting in [src/core/wave/reservation.js](src/core/wave/reservation.js), and alias readback in [src/core/helpers/cache.mjs](src/core/helpers/cache.mjs).

---

### Stage 1: parameterized marker offset *(done)*

Pass `markerOffset` through attempt state to both payload builders. The positive canary profile writes `selectedDir` at the offset in `configureProfile`, while cache-header copies use `config.MARKER_OFFSET` in `configurePayload`. A discovered value reaches both paths. The initial attempt value is the known-good `0x2340` hint.

Host-side checks validate both payload builders: marker bytes, selected path tail, terminator, payload length, and each fragment boundary.

**Status:** Implemented and passing `npm run check`. The parameterized payload at `0x2340` matches the original payload. The centered grid (`0x1500` to `0x2700`, step `0x200`) is generated by `createMarkerCandidates` in [src/core/wave/marker-candidate.mjs](src/core/wave/marker-candidate.mjs) and tested in [tools/test-marker-candidate.mjs](tools/test-marker-candidate.mjs).

---

### Stage 2: differential read canary

Replace the type-flip canary with a read-based go/no-go signal that does not depend on the offset. The current canary checks `ipcGetEntryType` before and after the wave. A type change from file (1) to directory (0) is the flip signal. As proven, that flip happens at any offset and cannot distinguish a correct placement from a wrong one.

**Mechanism:** Read the candidate storage content (via the existing `IStorage::Read` on the content handle) before the overflow wave. Read again after the overflow. If the returned bytes differ, the overflow modified the cache entry associated with that storage.

The reference implementation uses a **double-poison differential**: two reads of the same block with the buffer pre-filled `0xA5` then `0x5A`, accepted only if both succeed, give identical bytes, and differ from both poisons. This is already documented in `verify-proof.cjs` and `fs-memory-control.cjs` from the reference port. The poison proves the buffer was written by the service, guarding against the false-positive documented in FINDINGS.md ("The poison false positive in `alias.mjs`").

The read infrastructure exists: `roleHandles[1]` is the storage handle, `bottleneckRecv` is the read buffer. The change is in the canary evaluation logic in [src/core/steps/canary.mjs](src/core/steps/canary.mjs), not in the wave mechanics.

**Implementation steps:**

1. Add a before-wave storage read to the canary stage. Use the existing `bottleneckRecv` buffer. Record the returned bytes.
2. After the wave, read again into a second buffer (or the same buffer after saving the first result). Compare the two results.
3. Log the differential result alongside the existing type-flip signal. Do not gate on it yet.
4. Run a hardware bench (20+ attempts). Compare the two signals across all waves.
5. If the differential read agrees with the type-flip on qualifying waves and catches false positives, switch the canary gate to the differential read. The type-flip becomes a secondary diagnostic.

**Open questions to resolve during implementation:**
- What bytes change? The read returns file content routed through the cache. If the cache entry's metadata is corrupted but the data pointer still resolves, the returned bytes may match the original file content. The hardware bench answers this.
- Timing: the read must happen after the overflow completes but before `fsp-srv` evicts or repairs the entry. The existing wave timing should work.
- Can the double-poison technique replace the single-read comparison? If so, it also closes the false-positive hole in `alias.mjs`.

**Exit condition:** A hardware bench shows that the differential read qualifies the same waves the type-flip qualifies. If the two signals always agree, the differential read adds the poison guard at no extra cost. If the differential read is strictly more selective, it replaces the type-flip as the primary gate.

---

### Stage 3: measure first-wave success rate

Before optimizing, measure what already works. Each wave is one overflow, the destructive operation. If the first wave already succeeds reliably, the pipeline is close to minimum exposure.

**Procedure:**

1. Run 20 bench attempts with `CANARY_BENCH_MODE = true`.
2. For each attempt, record whether the **first** wave produced a qualified flip.
3. Record the failure mode of non-qualifying first waves: timing (`FLIP OUTSIDE WINDOW`, `cause: cache hold`, `heapDelta` too small), no flip, transport error, or gate rejection.
4. Compute the first-wave success rate.

**What the result means:**
- **High (>80%):** The pipeline is already near one-wave operation. The allocator and scheduling are deterministic enough. Focus shifts to removing the remaining timing variance (Stage 3b below).
- **Low (<50%):** Timing is the bottleneck. The release worker (role 9) does not free the 59 objects in time. Focus shifts to understanding the release timing.

**Stage 3b: reduce timing variance** (only if the first-wave rate is below target):

1. Instrument the release worker to log the actual time spent freeing the 59 `0xD0` objects. The freeing passes through `FUN_7100056080` under the global allocator lock `DAT_7100fd2b90`.
2. Compare the measured free time to the window floor `WINDOW_MINIMUM_CACHE_HELD` (`0x2600`).
3. If the variance is small but the floor is too tight, adjust the floor. If the variance is large, investigate the cause (scheduler preemption, lock contention).
4. Consider whether worker delay tuning (`roleDelays` in [src/core/config.mjs](src/core/config.mjs)) can widen the window.

**Exit condition:** First-wave success rate is measured with a known-good sample size. The number is a baseline, not a target: it guides which subsequent stage gets priority.

---

### Stage 4: offset discovery via alias readback

When the default offset `0x2340` fails (alias readback returns "original"), discover the correct offset on this system using the alias readback as discriminant instead of the canary flip.

**Mechanism:** Sweep a centered grid of offsets. For each candidate, change `MARKER_OFFSET`, re-enter the pipeline from the canary stage, and run through to alias installation. Check the readback:
- `"aliased"` → offset is correct, stop the sweep, continue the exploit.
- `"original"` → offset is wrong, advance to the next candidate.
- `"unexpected"` or `"unavailable"` → uncertain state, stop the sweep.

**Integration point:** The retry logic lives in [src/core.js](src/core.js) around the alias readback check (lines 1430-1459). Currently, an "original" readback sets `retryWithPreReservation = true` on the first attempt and stops on the second. The change: instead of stopping, feed into the offset sweep.

**Grid design:** Use the existing centered grid from `createMarkerCandidates`: hint `0x2340` first, then `0x1500` through `0x2700` in `0x200` steps. The existing infrastructure in [src/core/wave/marker-candidate.mjs](src/core/wave/marker-candidate.mjs) generates this grid and tracks the candidate index.

**Cost and bounds:** Each candidate attempt costs a canary campaign (1+ overflows) plus 7 field-copy steps. This is expensive: 10-30 overflows per candidate, up to 300 overflows for a full sweep. Bound the sweep strictly:
- Maximum 11 candidates (hint + 10 grid points).
- Each candidate gets the same wave budgets as a normal attempt.
- A failed canary, failed window, or uncertain state stops the sweep entirely.
- If every candidate returns "original", report exhaustion and stop.

**How to reduce the cost:**

1. **Start with the hint.** On systems where `0x2340` is correct (all tested consoles), the sweep costs zero extra waves. This is the default path.
2. **Persist the discovered offset.** Once found, the offset can be recorded (in the payload configuration, in a save file, or encoded in the dirty data). Subsequent runs skip the sweep. The offset should be stable across reboots if firmware and game version are unchanged.
3. **Narrow with slab analysis.** The `0xD0` object size and `0x10` alignment constrain where entries land. Profiling the allocation sequence on a few systems would reveal the realistic range. This is a separate experiment.

**Existing code to repurpose:** `createMarkerCandidates` generates the grid. `classifyMarkerCandidate` and `classifyCanaryBudget` are specific to the canary-based sweep and do not transfer directly. The classification logic must change: the discriminant is the alias readback result, not the canary flip. `qualifiesBlindPositive` is not needed.

**Implementation steps:**

1. Add an `offsetCandidates` array to the attempt state, initialized from `createMarkerCandidates`.
2. When alias readback returns "original" and candidates remain, advance to the next candidate offset.
3. Update `MARKER_OFFSET` in the attempt state (not the shared config) and re-enter the canary stage.
4. When alias readback returns "aliased", record the discovered offset and continue normally.
5. When candidates are exhausted, stop with a clear diagnostic.
6. Add a test that simulates the sweep with injected readback results.

**Exit condition:** Deliberately set `MARKER_OFFSET` to a wrong value (e.g. `0x2100`) on the reference console. The sweep tries that offset first, gets "original", advances through candidates until it reaches `0x2340`, gets "aliased", and completes the exploit.

---

### Stage 5: calibrate the pin independently

Keep `6960` as the active reference while designing an independent runtime calibration. A replacement measurement must not validate itself using the same before/after delta.

Measure the `cmd 200` allocation in a controlled path with no race workers: read counter 5, create the same pin object, read the counter again, close the returned handle, verify the counter returns within a separately measured noise bound. Confirm that this path creates the same object and lifetime as the in-wave pin before using its result in campaign gates. If opening and closing the pin outside the race changes the heap layout in a way that affects later waves, do not use that probe in production setup.

Retain the current exact cost check and record the controlled measurement beside the in-wave measurement. Missing counters, unexpected replies, an unconfirmed close, or a failed restoration must reject calibration.

**Exit condition:** The controlled calibration repeatedly agrees with the in-wave observation, detects counter noise, and leaves the subsequent campaign baseline unchanged. Until then, `6960` remains a guard.

---

### Stage 6: evaluate heap thresholds

The recent logs show positive waves with a canary redirect that fail `pre-release`, and qualified flips that pass it. The current floors are protective gates, not tuning noise.

Collect the counter-5 distribution for valid controls, qualified flips, and raw flips outside the window. Compute candidate ratios from the measured reservation-group delta in diagnostics only. Report which waves each candidate would newly accept or reject. Keep `0x2600` and `0x2810` until repeated evidence supports a replacement and the candidate does not admit unqualified waves.

**Exit condition:** Candidate thresholds are compared against existing decisions without affecting campaign progression. If the successful and failed distributions overlap, retain the current floors.

---

### Separate experiments

**Fragment elimination.** Alula's approach eliminates the four fragment workers entirely. If the payload works without `selectedDir` (the `0x2F` fill alone causes the flip), and the alias readback verifies the offset after the fact, the five-piece path may be unnecessary. This would reduce the worker count from 11 to 7 and remove 4 context switches. However, the finding "The 4 fragments are indispensable" established that the path normalizer in `fsp-srv` needs all five pieces to resolve the extended path. Investigate how Alula bypasses this. Do not remove fragments until the alternative is proven on hardware.

**Content-storage size preflight.** A size query can guard `ALIAS_OFFSET` (verify the storage is large enough for the alias target). Keep this separate from the offset discovery.

**Safety stop conditions.** Stop without alias installation if any worker state, post-canary check, path-integrity check, cleanup prerequisite, or required measurement is uncertain. A sweep that cannot prove a candidate is not a failed sweep; it is an inconclusive run.

---

### Recommended implementation order

1. ~~Parameterize the marker offset while preserving the current `0x2340` payload exactly.~~ *(done)*
2. Add the differential read alongside the existing canary and compare the two signals on a hardware bench.
3. Measure the first-wave success rate over 20 bench attempts to establish a baseline.
4. Build the offset sweep: wire the "original" alias readback into a retry path that advances through the centered grid.
5. Develop an independent pin calibration before changing the active `6960` guard.
6. Evaluate heap thresholds as a separate diagnostic experiment.

After each JavaScript change, format the changed files, review the diff, and run `npm run check`. Do not run `npm run send` or `npm run persist` unless the user explicitly requests that console operation.
