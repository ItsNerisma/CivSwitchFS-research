# Short-shot plan

Status as of 2026-12-05: reconnaissance bench armed, no console run launched. See [SHORT-SHOT-FEASIBILITY.md](SHORT-SHOT-FEASIBILITY.md) for the static proofs.

> Follow-up: [`SHOT-PREDICTION-REPORT.md`](SHOT-PREDICTION-REPORT.md) conditions this plan. The
> short shot does not need to build `N = 1`: a dose that carves `N - 1` pages of the run
> (5 guards → `0x1000`, 7 guards → `0x340` for the measured run 3) gives the floor without a
> race, and remains safe if the run is different.

---

### The idea in one sentence

Bring the copy buffer to `0x340` from the array instead of `0x2340`, which reduces the blind write from `0x2352` to `0x353` bytes, and obtain this distance by controlling the occupancy of a slab rather than by winning a race.

---

### The geometry

A class `0x330` slab is one page and contains five chunks. The copy buffer occupies chunk 4:

```text
  slab 0x330 (1 page, 5 chunks)                    next page
  ┌──────┬──────┬──────┬──────┬──────┐            ┌─────────────────────┐
  │ 0x000│ 0x330│ 0x660│ 0x990│ 0xCC0│            │  0x1000             │
  │  #0  │  #1  │  #2  │  #3  │  #4  │            │  array 0x600        │
  └──────┴──────┴──────┴──────┴──▲───┘            └──────────▲──────────┘
                                 │                           │
                                 └───────── 0x340 ───────────┘
                                             the header lands
                                             on descriptor 0
```

The write starts at `0xCC0`, crosses `0x30` bytes of chunk 4, `0x10` bytes of page padding, then `0x13` bytes into the array. It stops at the terminator placed at `0x352`.

The formula remains `d = N * 0x1000 - 0xCC0`, where `N` counts the live `0x330` slabs below the array. `N = 3` gives the measured value `0x2340`, `N = 2` gives `0x1340`, `N = 1` gives `0x340`.

---

### What is established, and on what basis

| Statement | Status | Proof |
|---|---|---|
| A fresh slab serves chunk 0 then 1, 2, 3, 4 | proven | cursor set at the base in slab init, chain built upward |
| A full slab is unlinked from its list but keeps its pages | proven | `LAB_0020b2cc` at the end of allocation, `FUN_0020ba20` at free |
| A request holds its buffer for its whole duration | proven | `FUN_000060c0` allocates `0x310` on entry, frees it on exit |
| The buffer is at chunk 4, so `k = 4` | derived, consistent | `0x2340` and `0x1340` give `N=3` and `N=2`, only integer solutions with `k = 4` |
| The four chunks before come from the guards | **refuted** | a rename holds one buffer, not two; two guards explain only two of them |
| What value `N` takes and what fixes it | unknown | no IPC counter covers region B |

The solid conclusion is `k = 4`, not the guards story. The geometry rests on the algebra of two independent measurements.

---

### What the short shot changes in the wave shape

```text
  PRODUCTION                              SHORT SHOT
  11 workers                              4 to 5 roles
  path 0x2441, five messages              path 0x353, two messages
  59 reservations to dig a hole           the slab places, no more hole
  commit 7 MiB to order the race          order suffices, no more race
  blind write 0x2352                      blind write 0x353
```

The target wave, if the bench shows that `N = 1` does not come by itself:

```text
  1. guards          four 0x330 chunks held        live slab, 4 chunks out of 5
  2. candidate read  the 0x600 array is carved     it takes the page above
  3. trigger         chunk 4 of the same slab      buffer at 0xCC0, d = 0x340
```

The order guards, read, trigger is that of the original plan. What disappears is the hole and the commit, because placement no longer comes from a time window but from slab occupancy.

One constraint survives: the bug requires a **multi-buffer** path. The `0x353` path therefore cannot fit in a single message. It splits into `0x1A0` and `0x1B3`, which keeps one fragment role instead of four.

---

### Step 0: reconnaissance, done

Result measured on 2026-12-05 on `logs/20261205-115106-707Z.log`: `0x2340` aliased 4/5,
`0x340` aliased **0/5**, no `displaced`, canary intact, ten complete cleanups. `N = 1` never
appeared in five draws, and one draw gave something other than 3 (miss at
`0x2340` on attempt 7, without `displaced`, so at most `N = 2`).

Two conclusions: `N` stays at 3 as long as the array is carved between waves, and aiming low
is safe, five misses having broken nothing.

The next step is therefore step 1, and it is now justified by measurement.

---

### Step 0, original protocol (kept for reference)

No code change. `MARKER_OFFSET_SCHEDULE` is an existing knob, and `PAYLOAD_BYTES = 0x2800` remains a multiple of `SLOT_SIZE`, so the wave keeps its five messages and its multi-buffer bug. Only the header position changes.

```text
  MARKER_OFFSET_SCHEDULE = [0x2340, 0x340]
  BENCH_STOP_AFTER = "alias"
  BENCH_ATTEMPT_LIMIT = 10
  READBACK_FAILURE_ABORT_ATTEMPTS = 0
```

What the run measures: the distribution of `N` without forcing anything. The odd attempt targets the calibrated value and serves as a boot viability witness; the even attempt probes `N = 1`.

| Observation | What it establishes | Follow-up |
|---|---|---|
| hit at `0x340` | `N = 1` occurs naturally | measure the rate, then secure; the candidate role becomes unnecessary |
| hits at `0x1340` only | `N = 2` exists, `N = 1` does not | build the target wave to force `N` |
| no low hit, `0x2340` hits | `N` stays at 3 in these conditions | the lever is `N`, not the aim |

The bench is safer than production: a miss at `0x340` writes `0x353` bytes and stops `0x13` after its own page, whereas production writes `0x2352` bytes over three pages.

Mandatory revert after the campaign: empty schedule, stop `"off"`, limit 5, abort 3, production label. The run must end `STATE IS SAFE TO RESTART` with complete cleanups.

---

### Step 1: in-wave read, done and negative

Implemented and measured on `logs/20261205-120804-176Z.log`: the read role does launch
in the first wave, returns the right bytes, the 12-role wave runs without retry and
twelve cleanups pass. And `d` did not move: `0x2340` 4/4, `0x340` 0/4, `0x1340` 0/4.

Moving the read is therefore necessary but not sufficient. `N = 3` holds across
two opposite heap regimes, so it is a structural property of the wave, not a
momentary state. The next lever is class `0x330` occupancy: force the carve of a fresh slab
in the same window, which requires the head slab to be full at the time of the guards.

---

### Step 1, original design (kept for reference)

Code work, in dependency order:

1. A role for the candidate's first read, distinct from the bottleneck. Frames, packets, resources and workers are sized to 13 slots hardcoded, and priorities are assigned by position in `workerRoles`, so adding a role shifts the composition and requires revalidating the aim.
2. The candidate handle exists only after the plans are built. It must be injected into the frame before sending, like the trigger handle, and the frame restored between two waves.
3. The role must fire only once, on the first copy wave, never during pin qualification nor on the following six steps.
4. The readback must classify `aliased`, `original` and `displaced` without the nine block reads that create the array too early.

The acceptance criterion remains `d = 0x340` observed on two independent boots, with nominal trigger, canary intact and complete cleanup.

---

### Risks

| Risk | Coverage |
|---|---|
| `N` depends on FS activity we do not control | step 0 measures the distribution before any code work |
| `k = 4` is a measured constant, not built | explicit hypothesis; a different wave can shift it |
| a miss at `0x340` corrupts chunk 0 of the neighboring slab | damage bounded to `0x13` bytes, two pages less than production |
| changing the composition invalidates the aim | one variable at a time, and an aim bench after each change |

---

### References

- [SHORT-SHOT-FEASIBILITY.md](SHORT-SHOT-FEASIBILITY.md): static proofs in the S2 module.
- [BENCH-N-VALIDATION.md](BENCH-N-VALIDATION.md): the 35 attempts that give `0x2340` and `0x1340`.
- [S2-FS-ALLOCATOR.md](../S2-FS-ALLOCATOR.md): classes, slabs, buddy and formula.
- [FINDINGS.md](../FINDINGS.md): critical pickup facts.
- [src/core/config.mjs](../../src/core/config.mjs): the armed knobs.
- [src/core/helpers/wave.mjs](../../src/core/helpers/wave.mjs): `configurePayload` and message splitting.
- [src/core/steps/alias.mjs](../../src/core/steps/alias.mjs): S13, open, priming and baselines.
