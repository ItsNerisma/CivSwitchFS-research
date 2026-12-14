# Deterministic Setup — Research Notes

Working document for making CivSwitchFS's heap race as deterministic as possible.
The exploit currently relies on timing bias and heap shaping that works on the
tested configuration (23.0.1 / Civ 7 1.0.0) but can fail on other setups where
the hard-coded constants do not match the heap layout.

## Problem statement

Users who cannot flip canaries or install the alias likely have a different heap
geometry. The five constants measured on one console (`MARKER_OFFSET 0x2340`,
`EXTENT_SIZE 0x2440`, `PINNING_ALLOCATION_BYTES 6960`, `59 × 208 = 0x2FF0`,
`ALIAS_OFFSET 0x1400000`) may not hold for other firmware states, save-data
sizes, or cartridge configurations.

## Current non-determinism sources

1. **Buffer 0x301 placement** — the overflow buffer lands wherever the global
   heap allocator puts it. The campaign biases this with 59 reservations + 6960-
   byte pin, but the final address depends on all other `fsp-srv` clients and
   internal state.

2. **Worker arrival order** — 11 threads, 1 core, priority-ordered with ns-scale
   delays. Margins are 3-6× the 300 µs threshold (991-1773 µs measured), so the
   bet usually wins, but it is never guaranteed.

3. **Acceptance is temporal, not proof-based** — a copy wave is accepted when the
   timing window qualifies and `preReleaseUsed` crosses a floor. The only proof
   that the 18 bytes landed in the cache header comes after all 7 nul-writes.

4. **Non-atomic nul-writes** — the 7-step alias prefix cannot be reordered to
   write "clean" before "dirty". Between the first and last step the cache entry
   is in a corrupt state (force-brute of all 5040 permutations confirms this).


## Constant inventory

Every hard-coded value that affects the heap race, classified by origin and
whether it can be computed at runtime.

### Firmware constants (stable per firmware version)

These come from the binary structure of the FS module or the SDK. They do not
change between consoles on the same firmware; they change between firmware
versions.

| Constant | Value | Origin | Dynamic? |
|---|---|---|---|
| Overflow buffer | 0x301 | `0x58840`: `mov w0,#0x301` | No — the bug itself |
| `SLOT_SIZE` | 0x800 | `GetEntryType` path capacity in `0x138A0` | No — IPC interface |
| SDK offsets | `offsets.js` | Ghidra + ns2jb reference port | No — static analysis per build |
| `SYSTEM_TICK_FREQUENCY_HZ` | 31250000 | ARM counter | No (measurable but constant) |
| `CONTROL_SIZE` | 0x4000 | BufferedStorage cache block | Yes — measurable via aliased reads |
| Bucket period | 0x28000 | Cache hash period | Yes — already verified in `qualifyBucketPeriod` |

### Measured constants (the problem — vary between consoles)

These were observed on one heap state and hard-coded. They are the primary cause
of failures on other setups.

#### `PINNING_ALLOCATION_BYTES = 6960`

Size of the allocation caused by `cmd 200` (opening a pin IStorage).

- **Origin:** measured via `counters[5]` delta.
- **The code already measures this** in `analyzeWave` (wave.mjs:643) but then
  *compares it to the hard-coded value instead of using the measurement*.
- **Fix:** use the measured delta directly.
- **Confidence:** very high — direct, reproducible measurement.
- **Implementation:** in the first wave that creates the pin, capture
  `pinPersistentBytes` and store it as the runtime value. Remove the hard-coded
  comparison.

#### Object size for `cmd 1200` (currently 208)

Size of one reservation object.

- **Origin:** measured via `counters[5]` delta / count.
- **The code already validates this** in `reservation.js:197` via
  `allocationDelta !== expectedAllocation`.
- **Fix:** create 1 object, measure its delta, use that as the per-object size.
  Adjust the count (currently 59) if the size differs.
- **Confidence:** very high.
- **Implementation:** add a single-object probe before the first reservation
  group. If `objectSizeMeasured !== 208`, log it and use the measured value.

#### `MARKER_OFFSET = 0x2340`

Distance from the overflow buffer to the target structure in the heap. This is
the most impactful hard-coded constant: if it is wrong, canaries never flip.

- **Origin:** empirical observation — placing `selectedDir` at offset 0x2340 in
  the overflow payload caused canary flips on the tested console.
- **Why it varies:** the overflow buffer address depends on the global heap
  free-list state, which differs by save size, session history, and other
  clients.
- **Fix:** discover it at runtime via a canary sweep.
- **Confidence:** high — canary flip is a binary observable.
- **Implementation:** see "Canary sweep protocol" below.

#### `EXTENT_SIZE = 0x2440`

Total overflow payload length.

- **Derived from MARKER_OFFSET:** `EXTENT_SIZE = ceil(markerOffset + tailLen + 1,
  SLOT_SIZE) * SLOT_SIZE + SLOT_SIZE`. Once markerOffset is known, this follows.
- **Implementation:** compute from the discovered markerOffset.

#### `ALIAS_OFFSET = 0x1400000` (20 MiB)

Target offset in the content storage that the alias redirects to heap RAM.

- **Origin:** chosen as a "safe" distance into the heap.
- **Dynamic:** partially. Could probe with reads at different offsets before
  the alias to verify the content storage is large enough. After the alias, the
  read returns heap data instead of content — the comparison proves the alias
  worked.
- **Risk:** an offset past the heap crashes the process. 20 MiB is conservative
  for the cartridge content storage (4.7 GiB). Likely stable across
  configurations.
- **Recommendation:** keep 20 MiB as default. Add a pre-flight check that the
  content storage is at least ALIAS_OFFSET + CACHE_READ_SIZE bytes long.

#### `WINDOW_MINIMUM_CACHE_HELD` / `FIELD_MINIMUM_CACHE_HELD`

Thresholds for `preReleaseUsed`.

- **Origin:** observed on successful vs. failed waves.
- **Dynamic:** derive as a ratio of the reservation group delta. Currently
  0x2600 / 0x2FF0 ≈ 80%. Use `measuredGroupDelta * 0.80` as the runtime floor.
- **Confidence:** medium — the ratio is a heuristic.

#### `HEAP_JITTER_BYTES = 192`

Tolerance for counter comparison after a wave.

- **Origin:** observed noise from background allocations.
- **Dynamic:** measure variance over control waves. Use `max(observed) * 1.5`
  as the tolerance.
- **Confidence:** low — noise is by definition unpredictable.


### Chosen parameters (design decisions)

These are tuning knobs. They do not come from the firmware or the heap state.

| Constant | Value | Role | Notes |
|---|---|---|---|
| `WAVE_READ_SIZE` | 0x10000 | Bottleneck read size | Larger = slower = more margin |
| `MAX_CONTROL_WAVES` | 13 | Cap on control waves | Patience parameter |
| `MAX_COPY_WAVES_PER_STEP` | 5 | Cap per alias copy step | Dec 1-2: max 4; one wave of margin |
| `MAX_ADDRESS_WAVES_PER_STEP` | 5 | Cap per address/retirement step | Max observed 4; one wave of margin for a dirty endpoint |
| `CANARY_LENGTH` | 0x5A0 | Canary path length | Must be > 0x301 |
| `POSITIVE_FILL_SEGMENT` | 200 | Frequency of 0x2F in fill | Creates valid path separators |
| `MONITORING_ROUNDS` | 4 | Re-reads after release | More = safer but slower |
| `CACHE_READ_SIZE` | 0x200000 | Alias window read size | Larger = more data to scan |
| `DIRTY_FILE_SIZE` | 0x700000 | Dirty write size | 7 MiB < 8 MiB cap; conservative |
| `roleDelays` | [0..1700000] | Worker start delays (ns) | P2 aims to replace with barriers |
| `guardDelays` | [150000, 300000] | Guard delays | P2 |


## Canary sweep protocol

The core idea: replace the hard-coded `MARKER_OFFSET` with a runtime discovery
phase that uses the canary mechanism itself.

### Why the sweep is not more dangerous than the current method

Each sweep wave triggers the same overflow as a current canary wave: the same
bytes, the same heap corruption, the same free-list damage. The only difference
is where `selectedDir` sits in the payload. Risk per wave is identical.

For users where MARKER_OFFSET = 0x2340 is correct, the sweep finds it on the
first probe and costs one extra wave. For users where it is wrong, the current
method wastes all its canary waves with zero flips. The sweep replaces those
wasted waves with productive probes.

### Protocol

**Phase 1 — Blind detection (1 wave)**

Run one positive canary wave with the payload filled entirely with 0x42 — no
`selectedDir` at any offset. Detect canary corruption by:

```
canaryCorrupted = (canaryResult !== 0 || canaryType !== 1)
                  && postCanaryHealth.type === 1
```

The second condition (post-wave health) confirms the canary file still exists;
only the in-wave result was corrupted by the concurrent overflow.

If `canaryCorrupted` is false after MAX_CONTROL_WAVES attempts → the heap layout
is unfavorable, stop (same as today). The blind detection serves as a fast filter
identical in cost to the current canary campaign.

**Phase 2 — Offset sweep (4-10 waves)**

The blind detection passed: the overflow reaches the canary area. Now find the
exact offset by placing `selectedDir` at candidate positions:

```
Step size:  0x400 (1024 bytes)
Range:      0x300 to 0x2B00 (covers 0x2800 bytes = 10 steps)
Detection:  canaryResult === 0 && canaryType === 0  (the precise flip)
```

Each probe is one canary wave with `selectedDir` at offset `candidateOffset`.
The first offset that produces the precise flip (type=0, directory) is the
runtime `markerOffset`.

Optimization: start near the known 0x2340 and scan outward in both directions.
On the tested console this finds the offset on the first probe.

**Phase 3 — Use the discovered offset**

Set `markerOffset` and derive:
- `extentSize = markerOffset + selectedDir.length + padding` (rounded to
  SLOT_SIZE boundary + one extra SLOT_SIZE for fragments)
- Fragment count = `ceil(extentSize / SLOT_SIZE) - 1`
- If `markerOffset < SLOT_SIZE - selectedDir.length`, fragments = 0

Then proceed to alias installation with the runtime values.

### What changes in the code

1. **config.mjs:** `MARKER_OFFSET` becomes a default/hint, not the truth. Add a
   `MARKER_SWEEP_STEP = 0x400` constant and a `MARKER_SWEEP_RANGE` array.

2. **canary.mjs (campaign):** add two new profiles before the current positive
   waves:
   - `"blind-positive"` — full 0x42 fill, broad corruption detection
   - `"sweep-positive"` — selectedDir at candidate offset, precise detection
   The existing positive profile stays for compatibility and uses the discovered
   offset.

3. **wave.mjs (configureProfile):** support the new profiles. `blind-positive`
   is like `positive` but without `selectedDir`. `sweep-positive` takes an
   `offset` parameter.

4. **wave.mjs (analyzeWave):** broaden canary detection for blind waves:
   `canaryCorrupted` alongside `canaryRedirect`.

5. **config.mjs:** `PINNING_ALLOCATION_BYTES` becomes a default. After the
   first pin measurement, the runtime value replaces it.


## Leads — prioritised by impact

### D1 — Use measured pinning allocation (immediate)

The code already measures `pinPersistentBytes` via `counters[5]`. Change the
comparison `=== config.PINNING_ALLOCATION_BYTES` to storing the measured value.
One-line change in wave analysis + plumbing the value back to config.

### D2 — Canary sweep for MARKER_OFFSET (main change)

Implement the sweep protocol above. This removes the most impactful hard-coded
constant. If the sweep finds a markerOffset < SLOT_SIZE, fragments can be
dropped dynamically.

### D3 — Measure object size for cmd 1200

Before the first reservation group, create 1 object, measure `counters[5]`
delta. Use `delta` as the per-object size. Adjust count if needed.

### D4 — Derive EXTENT_SIZE from discovered markerOffset

Pure computation, no I/O. Follows from D2.

### D5 — Derive cache held thresholds from group delta

Replace the hard-coded 0x2600 / 0x2810 with `measuredGroupDelta * 0.80` and
`measuredGroupDelta * 0.85`. Heuristic but adapts to the actual allocation.

### D6 — Pre-flight content storage size check

Before the alias, read a few bytes at ALIAS_OFFSET on the content storage. If
the read fails, try a lower offset. Guards against a content storage smaller
than 20 MiB.

### P2 — Response barriers (timing)

Replace delay arrays with response-based synchronization. Independent of the
constant discovery work but complements it.

### P8 — Adjacency test (future)

If D2's sweep discovers a markerOffset near 0x300, adjacency is confirmed and
fragments are unnecessary. P8 is validated as a side effect of D2 rather than
a separate experiment.

## Implementation order

```
D1  Use measured pin size          ~30 min   no risk    immediate
D3  Measure cmd 1200 object size   ~1 hour   no risk    immediate
D5  Derive cache held thresholds   ~30 min   low risk   immediate
D2  Canary sweep (MARKER_OFFSET)   ~4 hours  same risk  main change
D4  Derive EXTENT_SIZE             ~15 min   no risk    follows D2
D6  Pre-flight storage check       ~30 min   no risk    follows D2
P2  Response barriers              ~6 hours  moderate   independent
```

D1, D3 and D5 are independent and can be done first. D2 is the main change.
D4 and D6 follow from D2. P2 is orthogonal and can be done in parallel.
