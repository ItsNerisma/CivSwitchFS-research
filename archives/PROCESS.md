# Floor shot process

This document is the operating procedure for the process that targets aim `0x340` on the observed
heap states. The geometric proofs are in [FLOOR-SWEEP.md](../FLOOR-SWEEP.md), the hardware facts
in [FINDINGS.md](../FINDINGS.md), and the host test in
[tools/test-floor-sweep.mjs](../../tools/test-floor-sweep.mjs).

The process is proven in the model. No console bench from this document has yet been
executed.

---

### The invariant

A copy buffer freed by the trigger is always at least `0x340` below the descriptor
array, or above it. The alias write is 18 bytes and stops at `0x352`:
it therefore cannot overshoot the array when the aim is `0x340`. A shot too short stays
below the array, an over-carve goes above. Only the hit writes into the array.

The readback is exact at this aim. The shortest miss leaves `0x330` between the write and the
array, and the header is 18 bytes. The `aliased` read is therefore a state measurement, not
a supposition.

Consequence: each attempt is safe, whatever the state. The brick risk does not come
from the shot, it remains in the promotion part, outside this document.

---

### The state space

Three numbers describe the heap at shot time:

| number | meaning | range |
|---|---|---|
| `N` | pages of the freed run under the array | 2 to 4 observed, 1 to 5 covered |
| `f` | free chunks of the previous class 51 slab | 0 to 7, `8` for the fresh state |
| `k` | array chunk in its slab | `0` only for the hit |

The payload sees none of the three. It varies three things: `a`, the number
of auxiliary opens before the candidate, the weapon (without or with the page eater), and `T`, the
guard dose. The first hit measures the state.

---

### The sequence

For `a = 0..7`, in this order:

1. weapon without page eater, doses `4`, `9`, `14`;
2. weapon with page eater, doses `4..16`.

The first hit stops the sequence. The table is then read as follows:

```text
a            = f
weapon without : N = (T - a - 4) / 5 + 1
weapon with    : N = (T - a - 2 - 4) / 5 + 4
```

The terms `a` and `2` are the class 42 cost of the auxiliary opens and of the page eater. If
the `c5` shows that an open adds no `0x330` chunk, they are removed. The test replays the
two models.

The fresh state `f = 8` has no partial slab. It is the main sweep, `a = 0`, weapon without
page eater.

---

### The measured cost

The log [20261205-182148-039Z.log](../../logs/20261205-182148-039Z.log) contains 10 bench B attempts
between `19:21:51.386` and `19:22:40.853`, or 49.5 s, or **4.95 s per attempt**.

| state | attempts before the hit | estimated duration | boots |
|---|---|---|---|
| `N = 3`, `f = 0` | 3 | 15 s | 1 |
| `N = 4`, `f = 0` | 4 | 20 s | 1 |
| `N = 5`, `f = 0` | 5 | 25 s | 1 |
| `f = 7`, `N = 5`, with cost | 53 | 4.4 min | 6 |
| worst case, with cost | 208 | 17 min | 21 |

The worst case is a bound: the sequence stops at the first hit. Failed boots do not
yet give `N`; if the run is four pages, the 20 s line applies, otherwise the
sweep measures it.

One boot measures **at most 10 attempts**. The save mount has a dirty cap around 8 MiB; beyond that, a write fails and poisons the session until reboot.
After each batch, `STATE IS SAFE TO RESTART` is the green light. Otherwise, forced restart
before resuming. The time of the 21 restarts of the worst case does not appear in the table.

---

### The console runbook

The exact wave shape is in [FLOOR-SWEEP.md](../FLOOR-SWEEP.md), section 5. Each run
follows the same preflight and the same stop.

Preflight:

- forced restart before the measurement;
- `STOP_ON_DISPLACED_READBACK` armed;
- `BENCH_STOP_AFTER` at `alias`;
- `READBACK_FAILURE_ABORT_ATTEMPTS` at `0` so as not to mask a miss.

C1 is the first bench, in calibrated mode: `SHOT_PLAN_MODE` at `off`, `MARKER_OFFSET` at
`0x340`, `MARKER_OFFSET_SCHEDULE` empty, `GUARD_ROLES` at seven roles, `FRAGMENT_ROLES` at
`[2]`, `SPARE_PATH_ROLES` empty, `PAYLOAD_BYTES` at `0x1000`, `BENCH_ATTEMPT_LIMIT` at `10`.
C1 validates the 7-guard rung and the readback.

C5 adds the auxiliary sweep `a = 0..7` before the candidate. C6 adds the page eater
after the release and reads the `c5` of an auxiliary open. The two auxiliary sets are
held at the same time: the chunk 0 sweep on one root clone, the page eater on
another, the pin and the candidate on the main root. Setup creates four clones, so
7 + 8 handles fit without exceeding the cap of 8 per session. C2 sweeps doses `4..19` and
requires a `sweep` mode that is not implemented. C3 measures the one-chunk guard through the `c5`
deltas.

C1 and C3 require only config values. C2, without `sweep` mode, is done
multi-boot, one `T` per boot. C5 and C6 require an auxiliary content storage
open that the current code does not expose: setup opens a single storage, and the wave
knows only path roles. These are code leads, not immediate benches.

A single command sends the payload, and it goes only on explicit request:

```sh
npm run send -- <console-ip>
```

---

### The C1 + C5 patch

Eleven values in [config.mjs](../../src/core/config.mjs) change for the combined bench. The
other C1 knobs are already at their value: `SHOT_PLAN_MODE` at `"off"`,
`CACHE_FLOOR_SCHEDULE` at `[[0x600,0x600]]`, `BENCH_STOP_AFTER` at `"alias"`,
`BENCH_ATTEMPT_LIMIT` at `10`, `READBACK_FAILURE_ABORT_ATTEMPTS` at `0`.

| variable | current | bench |
|---|---|---|
| `MARKER_OFFSET` | `0x2340` | `0x340` |
| `MARKER_OFFSET_SCHEDULE` | `[0xCD0, 0x1CD0]` | `[]` |
| `PAYLOAD_BYTES` | `0x2000` | `0x1000` |
| `GUARD_ROLES` | `[8, 10, 11]` | `[3, 4, 5, 7, 8, 10, 11]` |
| `guardDelays` | `[100000, 200000, 300000]` | `[100000, 150000, 200000, 250000, 300000, 350000, 400000]` |
| `FRAGMENT_ROLES` | `[2, 3, 4, 5]` | `[2]` |
| `SPARE_PATH_ROLES` | `null` | `[]` |
| `DRAIN_MODE` | `"off"` | `"held"` |
| `DRAIN_MAX_OPENS` | `1` | `5` |
| `DRAIN_OPENS_SCHEDULE` | `[]` | `[0, 1, 2, 3, 4, 5]` |
| `DRAIN_HOLD_ALL` | `false` | `true` |

The `held` drain holds the arrays, the candidate carves a fresh slab at chunk 0, and the `0x340`
rung with seven guards hits at `T = 14`. A single `a` must give `aliased=1`, and that `a`
measures `f`.

### C2 multi-boot

The `sweep` mode does not exist. C2 is therefore done one boot per dose, with the `0x340` rung and
the C5 drain. The cap of seven long guards bounds the reachable doses:

| `T` | guards | composition |
|---|---|---|
| 4 | 2 | 2 long |
| 5 | 3 | 2 long + 1 short |
| 6 | 3 | 3 long |
| 7 | 4 | 3 long + 1 short |
| 8 | 4 | 4 long |
| 9 | 5 | 4 long + 1 short |
| 10 | 5 | 5 long |
| 11 | 6 | 5 long + 1 short |
| 12 | 6 | 6 long |
| 13 | 7 | 6 long + 1 short |
| 14 | 7 | 7 long |

`T = 15` and beyond require eight guards, so they leave the pool. Each boot reads the first
`aliased` and its `T`; the triplet `(a, weapon, T)` gives `f` and `N`. C3 provides the
calibration of the short chunk, without which the "+ 1 short" column remains a hypothesis.

### The stop criteria

A run is good when:

- `aliased=1` on the first expected hit;
- `displaced=0` over the whole session;
- `STATE IS SAFE TO RESTART` appears in the summary.

A `displaced` stops the session. A `miss=total` on all doses of a weapon is
information about the state, not a failure: the sequence moves to the next weapon or the next bench.

---

### C5 without code, C6 with

C5 needs no addition. The existing drain, `runArrayClassDrain` in
[drain.mjs](../../src/core/steps/drain.mjs), opens content storages and, in `held`
mode with `DRAIN_HOLD_ALL = true`, keeps each `0x5A0` array readable until cleanup. The
candidate opens after: the drain arrays fill the previous slab, and the candidate
carves a fresh slab at chunk 0.

The `a = 0..7` sweep is `DRAIN_OPENS_SCHEDULE`: one `a` per attempt, in the same
boot. The C5 config is therefore:

| knob | value |
|---|---|
| `DRAIN_MODE` | `"held"` |
| `DRAIN_HOLD_ALL` | `true` |
| `DRAIN_OPENS_SCHEDULE` | `[0, 1, 2, 3, 4, 5]` |
| `DRAIN_MAX_OPENS` | `5` |
| `MARKER_OFFSET` | `0x340` |
| `GUARD_ROLES` | seven long roles |

The drain stops after two fresh-slab steps. The actual open count can therefore exceed `f`:
this does not change the candidate's chunk 0, only the number of held arrays.

The root cap is the constraint: the primary storage, the pin, the candidate and the
five drains make eight handles. C5 **config-only therefore covers `f = 0..5`**, and the fresh
state `f = 8` (no drain). The cases `f = 6` and `f = 7` require the drain on a clone, which
is part of the C6 addition; the host test covers them anyway, on the second session.

C6 can reuse the drain instead of a new role. The same `runArrayClassDrain`,
called on `rootClones[1]` **after the release** and before the trigger, with
`DRAIN_MODE="held"`, `DRAIN_HOLD_ALL=true` and `DRAIN_MAX_OPENS=8`, opens eight arrays: the
first seven fill the candidate's slab, the eighth carves the run. That is the page eater,
with the existing code; the addition reduces to the clone and the placement of the call in the
copy phase, not to a wave role.

The role variant remains available if the synchronous call blocks the copy phase too much: the
role 13 on `rootClones[1]`, added to `workerRoles` with the canary removed, sends the same
open from a worker. In both cases, safety does not change: the aim remains `0x340`.

C6 does not touch the aim, the guard composition or the readback. Safety remains the
`0x340` floor. The host test already describes the geometry that this role must carry.

### Open points

| point | impact | expected proof |
|---|---|---|
| real `c5` of an auxiliary open | number of auxiliaries and `N = 6` coverage | C6 |
| page eater transport over two sessions | weapon with eater | C6 |
| fix of the `isShotSafeAcrossRuns` gate | C1 without calibrated mode | test `correctedShotGate` |
| plan `sweep` mode | C2 | code, not done here |
| promotion | out of scope | separate project |

`N >= 7` remains out of reach through the chunk dose: four residual pages require
10 guards, beyond the pool of 12 workers once the builder and persistent requests are
counted.

---

### The map of proofs

| claim | proof |
|---|---|
| `0x340` floor, `0x352` extent | test, floor block |
| law `T = 5 (N - 1) + 4 + f` | test, sweep block |
| chunk 0 forced by `a` auxiliaries | test, aux block, `f = 0..7` |
| page eater by storages, two costs | test, page eater and cost blocks |
| process of 48 states, two weapons | test, process block |
| exact readback | test, oracle block |
| 12-worker budget, without canary | test, budget block |
| gate too strict | test, `correctedShotGate` |
| cost per attempt | log bench B |
