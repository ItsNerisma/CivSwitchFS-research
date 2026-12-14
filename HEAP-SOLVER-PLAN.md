# Heap solver plan

> **Banner 2026-12-14: phases 2 and 3 weakened.** The mini drain never empties the class-51 cache (ALLOC-53: 576 lights, zero front, 192 × `0x1BC0` all served from cache) and the fully landed echo is unworkable (ALLOC-50); "construction validated" (l.177-182) applies to phase 1, which lives on the solver branch; the production aim is not `0x2340` with 3 guards but `0x670`/`0x1670` with 4 guards with a burst ladder (`src/core/config.mjs`, PLACE-45/46).

Working document for moving from a calibrated exploit (~85% rate) to a
solver that guarantees the alias on any observed heap. Future sessions
read this file before touching the solver.

The solver invents no new primitive: it orchestrates grooming and
buddy construction so that a single shot at the floor aim is a guaranteed
hit with minimal overflow.

Read [`SOLVER-GUIDELINES.md`](SOLVER-GUIDELINES.md) for the glossary, dead ends,
delta rules, and the phased implementation plan. This file contains
the detailed model; the guidelines is the daily working document.

## Resolved: the overflowing buffer is class 42, the path copy is class 43

**Refuted on 2026-12-07** by static reading of the analyzed FS module, fact
[`ALLOC-19`](findings/allocator.md). The following replaces the blocker written on
2026-12-06 after `probe-placement.mjs`, which read `0x353` path bytes as
the size of the overflowing buffer.

A request with path `/..\` allocates two buffers, in this order:

1. `FUN_0006a730` @`0x6a730` copies the path, sized from its declared length
   (`(length + delta + 7) & ~7`, `delta` in `{0, 1, 2}`). At
   `aim = 0x340` this makes `0x358` bytes, hence **class 43** (stride `0x360`,
   3 pages, 14 chunks).
2. `FUN_0006be40` @`0x6bf0c`, branch `/..\`, requests a **constant**
   `FUN_000694c0(0x301)`, hence **class 42** (stride `0x330`, 1 page, 5 chunks). This is the
   buffer that overflows: its write loop is unbounded and places the NUL at
   `pcVar7[length]`.

The aim measures the distance to buffer 2, so the distance formula does not change:

```
d = (N - p) · 0x1000 + k · 0x600 - c · 0x330
```

with `p = 0` in all observed cases. A class 43 slab is 3 pages and a
3-page request goes through order 2 (4-page block), so the path copy
cannot be served inside a run of 1 to 3 pages: it takes another free block. At `N = 4` it can take the bottom of the run and leave one page below the
array, which gives `c = 0` and `d = 0x1000`, a short miss. The `0x340` floor
remains brick-free for all `N`, because the chunk can never be less than
`0x1000 - 4 · 0x330` from the array.

The reverse premise refutes itself: a class 43 buffer of 14 chunks
would give a floor of `0x3000 - 13 · 0x360 = 0x420` with 13 chunks held, that is
7 guards, outside the pool of 12 workers. The calibrated wave that hits 85%
could not exist. The margin is comfortable: with `delta = 2`, the path copy
stays in class 43 up to `aim = 0x34B` and switches to class 44 only at `0x34C`.

**Consequences for the solver.**

- Guard geometry remains class 42, the construction of `P` and the shot at the
  floor remain valid. No re-derivation is needed.
- Phase 1 of the guidelines can resume as is: `aim = 0x340`, 2 guards,
  `N = 1`.
- A `-0x360` in the window would signal the path copy still alive at the
  time of the shot. This is not a construction error: the measurement must then
  add `p` to the model, or move the read.
- The `dip = 0x1050` in the 2026-12-06 run remains unexplained: `c5` counts chunk
  strides, not slab carves, and neither `0x330` nor `0x360` divides
  `0x1050`. It therefore does not prove the trigger's class. The measurement that decides is
  described in `ALLOC-19`.


## The problem in one sentence

The alias requires the copy buffer to land exactly `aim` bytes
below the candidate's descriptor array (class 51). The distance
depends on four heap variables that production does not fully control,
hence the ~85% ceiling.

## Variable glossary

All variables live in the single `0x1000` page pool space of region B
(26 MiB) of the FS process. None crosses region boundaries.

### The distance formula

```
d = N · 0x1000 + k · 0x600 − c · 0x330
```

A hit is `d = aim`. A short miss is `d > aim` (the write does not reach
the array). A cross is `d < aim` (the write goes past the
array: crash or corruption). The absolute floor guarantees that
`aim = 0x340` never crosses.

### The four inputs

| Variable | Readable name | Meaning | Observed range | Current state |
|---|---|---|---|---|
| **N** | Free pages below the array | Number of contiguous free `0x1000` pages between the buffer slab and the array slab, in the buddy | {1, 2, 3, 4} | Not observable, not controlled. This is the source of the ~15% failure rate. |
| **k** | Array chunk | Index of the `0x5A0` array in its class 51 slab (`0x600`, 3 pages, 8 chunks) | {0, 1, …, 7} | Only `k = 0` has produced a hit. Not forced, not measured. |
| **c** | Buffer chunk | Index of the `0x301` copy buffer in its class 42 page (`0x330`, 1 page, 5 chunks) | {0, 1, 2, 3, 4} | Resolved: `c = 2g mod 5`, with `g` = number of guards. `g = 2` → `c = 4`. |
| **f** | Free class 42 chunks | Number of free chunks in partial class 42 slabs at the time of the shot | {0, …, 4} | Not controlled, not measured. Source of the slab flip (1/34). |

### Derived quantities

| Quantity | Formula | Meaning |
|---|---|---|
| **aim** | `predictMarkerOffset({runPages: N, guardChunks: 2*g})` | Offset of the marker in the trigger path |
| **dose** | `2 * g` chunks (two per guard, held in flight) | Number of live class 42 chunks when the trigger allocates |
| **T_hit** | `f + 5·(N − 1) + 4` (at `aim = 0x340`, `g = 2`) | The shot chunk-index that hits, at floor aim |
| **carved pages** | `floor(dose / 5)` | Slab pages that the guards consume in the run |

## The worker budget

The FS server has 12 worker threads. The wave uses 13 logical slots
(indices 0 to 12), but `dynamic` mode removes unnecessary fragments.
Each configuration has a slot cost:

Fixed slots (always present):

| Slot | Role | Why mandatory |
|---|---|---|
| 0 | commit | Holds the save mutex to sequence the window |
| 1 | bottleneck | The trigger waits for its `doneGate` |
| 6 | canary | The pin requires `changed=canary` to qualify |
| 9 | release | Releases the reservation group |
| 12 | trigger | The copy itself |

**5 fixed slots**, leaving **8** for guards and fragments.

At `aim = 0x340`, the path is `0x340 + 18 = 0x352` bytes, a single
`0x800` piece → **1 fragment**. Fixed total = **6 slots**.

| Guards | Dose (chunks) | Total slots | Margin | Target N (at aim 0x340) |
|---:|---:|---:|---:|---|
| 2 | 4 | 8 | +5 | N = 1 |
| 3 | 6 | 9 | +4 | none |
| 4 | 8 | 10 | +3 | none |
| 5 | 10 | 11 | +2 | N = 2 |
| 6 | 12 | 12 | +1 | none |
| **7** | **14** | **13** | **0** | **N = 3, BLOCKED by the canary** |

The N = 3 case at `aim = 0x340` requires 7 guards. The pin requires the canary (slot
6), and the bottleneck (slot 1) is mandatory: no fixed slot can be freed. The 7-guard
case is therefore **out of reach without a code change** (decoupling the pin from the copy).

### Consequence for the solver

The solver **builds N = 1 and shoots at the floor** `0x340`. The
worker budget is not a problem: 2 guards (8 slots) suffice, well
within the budget of 12.

## N can be fixed by construction, even on an unknown heap

The fork approach (ns2jb) builds N = 1, but its canonical gate
(`0x368f40` / `0x36ff60` exactly) is not a requirement of the mechanism:
it is a programming convenience. Each fork step is verified
by a **delta** (`beforeFree − heldFree === RESERVATION_BYTES`), not by
an absolute value. The alternative is to measure deltas instead
of requiring absolutes.

The fork's 4 moves, and what they **actually** require:

| Move | What it does | Delta verification |
|---|---|---|
| Drain fragments | Fills class 13 slabs | Open in batches, check that the delta per batch = chunks only (no page) |
| Manufacture gap | Creates a 15-page hole | Contiguous burst guaranteed by bottom-first allocation |
| Exhaust short extents | Consumes the small regions | The synchronizer will fail if any remain |
| Synchronizer | Builds P = exactly 1 page | Low-water check: `beforeFree − heldFree === 0x1000` |

The synchronizer is **self-verifying**: if P is not one page, the
delta exposes it and we add pressure before retrying.

The solver therefore builds N = 1 by adapting the fork technique:
replace the constants (12800 objects, 15 groups) with measurements,
accept any heap state at entry, and verify each step by its delta.

**Console validation (2026-12-06).** `probe-placement.mjs` ran
the full construction (steps 0-6) and each delta matches the expected values to the byte. The measurements are in
[`HANDOFF-PLACEMENT.md`](HANDOFF-PLACEMENT.md). The construction
mechanism is validated; only step 7 (the shot) is invalidated by
the trigger class change (see the blocker at the top of this file).

*Note 2026-12-14: the "hit confirmed at `0x340` on 3 boots" applies to phase 1 on the solver branch; see the banner at the top for the outdated production target.*

## Only `aim = 0x340` is brick-free (class 42)

Safety matrix (k = 0, c = 4, 2 guards, trigger in class 42):

```
aim      N=1             N=2             N=3             N=4
0x340    HIT             safe            safe            safe
0x670    CROSS 0x342     safe            safe            safe
0x1340   CROSS 0x1012    HIT             safe            safe
0x2340   CROSS 0x2012    CROSS 0x1012    HIT             safe
```

Every aim > 0x340 crosses the array for at least one value of N.
`aim = 0x2340` (current production) crosses by `0x1012` if N = 2:
this is the ~6% danger in the N campaign (FINDINGS). The ladder absorbs
this risk through the proof chain (miss at 0x340 → N ≥ 2 → 0x1340 safe),
but this chain relies on the canary and readback being infallible.

Consequence for the solver: for **zero risk**, build N = 1 and always shoot at the floor. This is the only configuration
that gives both zero miss AND zero cross.

**Path copy caveat.** The trigger path copy is class 43 for short
aims (`0x358` bytes at `0x340`) and switches to the page heap from `0xCD0` (`0xCE3`).
It cannot take a run of 1 to 3 pages, so the matrix above holds. At `N = 4`
it can take the bottom of the run and leave one page below the array, which remains a short miss
when shooting at `0x340`. See [`ALLOC-19`](findings/allocator.md).

## Solver architecture

The solver builds N = 1 then shoots once at `aim = 0x340`.
This is the only configuration combining a single shot, brick-free aim,
and minimal overflow (34 bytes out of chunk, 18 of them out of page).

Current production is already in ladder mode (`[0xCD0, 0x1CD0]`, 3 guards),
not direct shot. The solver replaces this ladder with a deterministic construction.

### Why N = 1 and not the ladder

- **N = 1 never observed**: `OBSERVED_RUN_PAGES = [2, 3, 4]`. The first
  rung of the ladder (at `0x340`) is a wasted shot in 100% of observed cases.
- **Every shot writes out of the buffer**: the exploit is an overflow of the path
  normalizer. A miss at `aim = X` writes `X + 0x12` bytes from the
  buffer, crossing free pages. The ladder accumulates these writes
  (4-12 KB of `0x42` filler in free pages). Building
  N = 1 limits the overflow to 34 bytes.
- **Single shot**: no re-grooming between attempts, no ratchet.

### Pipeline

```
┌──────────────────────────────────────────────────────────┐
│  1. BASELINE                                            │
│     cmd 1009 × 2, check free ≥ ENTRY_FREE_MIN          │
├──────────────────────────────────────────────────────────┤
│  2. GROOM k = 0 AND f = 0                               │
│     Drain class 51 auxiliaries for k = 0                │
│     Saturate class 42 for f = 0                         │
│     Check c5 deltas                                     │
├──────────────────────────────────────────────────────────┤
│  3. DRAIN: exhaust the buddy's small regions            │
│     Open class 2 objects in batches                     │
│     Check delta per batch                               │
│     When the delta stabilizes → regions exhausted       │
├──────────────────────────────────────────────────────────┤
│  4. MANUFACTURE P: build page P                         │
│     Class 2 burst (N×128 objects) + close               │
│     → creates a hole of N contiguous pages              │
│     Synchronizer: keep 1 object, fill 127               │
│     Check: beforeFree − heldFree === 0x1000             │
│     If failure → add pressure, retry                    │
├──────────────────────────────────────────────────────────┤
│  5. OPEN TARGET above P                                 │
│     The class 51 span (3 pages) is carved above         │
│     P because P occupies the free region                │
├──────────────────────────────────────────────────────────┤
│  6. RELEASE P + SHOOT at 0x340                          │
│     Release P → 1 free page below the target            │
│     Wave: release → commit → 2 guards → trigger         │
│     N = 1 by construction → guaranteed hit              │
│     Aim = 0x340, overflow = 34 bytes                    │
└──────────────────────────────────────────────────────────┘
```

The ladder is removed from the architecture. If the construction fails
(synchronizer fails, insufficient pressure), the solver returns a
clean diagnostic and stops.

### Memory dump validation (M0): INVALIDATED

~~The solver grooms **before** the alias, without a read primitive.
But allocator mechanics are identical regardless of the initial
state. Milestones M1-M4 are first tested post-promotion with the
inspection payload (`examples/heap-inspector.mjs`), which reads
the region B allocator state directly through the read primitive.
Each grooming operation is verified by a before-dump /
after-dump diff. Hypotheses validated by dump become the solver's invariants.~~

**Invalidated by ALLOC-16/ALLOC-18 (2026-12-07).** The `fsMemory`
endpoint reads committed heap pages, not the module image. The
allocator state (class lists, buddy bitmap, page table) lives in the `.bss`
at `moduleBase + 0xad9000`. The `0x4000` block containing this address
starts one page before the pool, in an unmapped gap. Three console runs died trying to read it.

What `fsMemory` can still do after promotion:

- Confirm k=0 by reading the retained array's slab (proven page).
- Read chunk contents in slabs whose address is derived
  from the free chain.

What `fsMemory` cannot do:

- Read class list heads (buddy state, class-42/51 heads).
- Read the buddy bitmap.
- Read the page table / class table.

Step verification therefore relies on **`cmd 1009` deltas**,
not dumps. Each step is verified by
`free_after == free_before − expected_bytes`. See the delta rules
in [`SOLVER-GUIDELINES.md`](SOLVER-GUIDELINES.md).

### Stage 1: GROOM

#### M1: force k = 0 (class 51 auxiliaries)

> Moved to pipeline step 2 (GROOM step). It remains the first
> building block to construct: config-only, no dependencies.

**Principle.** Before opening the candidate, open `a` auxiliary storages
to fill the `f_51` free chunks of the class 51 head slab. When
`a = f_51`, the next open (the candidate) carves a new slab → chunk 0.

**Implementation.** The existing drain (`runArrayClassDrain`, `held` mode,
`DRAIN_HOLD_ALL = true`) already does exactly this. `DRAIN_OPENS_SCHEDULE`
iterates `a = 0, 1, 2, …, 7`. The first shot that aliases gives `a = f_51`.
Subsequent opens use this value.

**Measured on console (2026-12-07, `logs/20261207-111738-347Z.log`).**
The `open → diff → close` loop of the probe `examples/heap-oracle.mjs` answers
three things the plan assumed:

- **`s = 1` class 51 chunk per `cmd 200`**, not four. The M1 premise
  (`a = f_51`) therefore holds, but it holds on one chunk per open.
- **Free chunks are served slab by slab, head first.** On this boot,
  opens 1 and 2 were served by an upstream slab, open 3 bit into the
  watched slab and emptied it in 7 opens (chunks 1, 6, 7, 5, 4, 3, 2).
- **`f_51 = 9` = 2 (upstream) + 7 (watched slab)**, not `≤ 7`. The "8 chunks per slab" ceiling
  therefore does not bound `f_51`: the class list can span several half-empty slabs.

**Measured in a loop, three runs on one boot (2026-12-07, logs `20261207-113314/3319/3323`).**

- **The state converges in one cycle.** The first pass drains then closes again while permuting the chain
  (`1>6>5>7>3>4>2` → `1>5>6>7>3>4>2`); the next two passes restore it
  **identically**. So after an attempt, a measured `a` remains valid for the following ones in the same boot: the ladder can
  reuse the measurement instead of redoing it.
- ~~**Pops follow the chain order, head first.**~~ The chain is a
  reconstruction by the probe (see above); the measured pop order
  (`1, 5, 6, 7, 3, 4, 2`) is real, its "list head" explanation is not.
- **The read writes the descriptor, not the open.** `read after open :
  chunks 1 free->linked-array · fingerprints +1`: a popped chunk is empty, then
  the first read writes `length = 0x4000` into it. This is what produces the four
  observed "fingerprints": chunks **read then closed**, not freed arrays.
- **Fingerprints erode**: `fingerprints=5` on a fresh boot, `1` after
  a drain session. A popped chunk is zeroed and loses its `0x4000`.
  Reading consequence: a high fingerprint count signals a fresh boot;
  do not interpret a slab with 5 fingerprints as a current state after
  several attempts.
**The three premisses of M1, verified in probe (log `20261207-113504`).**

1. ~~**Pop always takes the head** (`head-first=6/6`)~~ **Corrected the same
   day:** the order followed is that of a chain that the probe **reconstructs**
   itself (links `+0x00` read in index order), not the allocator's real head.
   As long as no read has rewritten a link, the two coincide;
   as soon as a read writes a descriptor (`+0x00` becomes a bucket link),
   the reconstruction truncates and `head-first` drops back to 1/8. What remains
   measured: **how many** chunks move and **which ones**, not their real order.
2. **An open beyond a full slab no longer touches it** (`beyond-full=held`,
   chain at 0): the allocator served this request **elsewhere**. This is
   direct proof that the candidate opened at that moment starts in another
   slab, hence `k = 0`.
3. **Sessions rotate** (`sessions=3` with 4 storages held per session):
   the 9 auxiliaries of a real boot are reachable despite the ceiling of 8.
4. **The last open can take 2 chunks** (`popped 2` at step 8, chain
   `4>2` → empty): `f_51` remains the right number to open, but one step can consume two when the slab tail is already zeroed. Do not assume
   "one chunk per open" at every step, only on average.

**Consequence for the ceiling.** `a = f_51 = 9` exceeds a session's 8 content storages,
and the existing drain opens everything on `rootSession`: at the 9th open
it gets a refusal and returns `storage-open-failed`. The probe succeeds at these 9 opens
only because it opens a **second session** at the 9th. M1 is therefore not
config-only on a boot that gives `f_51 > 8`: `runArrayClassDrain` must
chain a fresh session when the current open is refused, closing handles at the end as it already does.

**Cost.** Zero extra worker slots: opens are sequential,
before the wave. Zero risk: a failed open returns a null handle, not
a crash.

**Code touched.** Config-only: `DRAIN_HOLDS_ALL`, `DRAIN_OPENS_SCHEDULE`.
No structural code change.

#### M2: force f = 0 and stabilize the slab head (class 42)

**Principle.** Before the wave, hold 5 class 42 chunks (`5 × cmd 5` or
`cmd 7` with paths of `0x301..0x330`). The head slab is full,
no more free chunks → `f = 0`. Release exactly 1 chunk → the slab is
reinserted at the head (move-to-front, T76 does 2), and the trigger takes that
known chunk.

**What it eliminates.**
- `f ≠ 0`: pre-existing chunks that shift the trigger.
- The slab flip (T76): a background actor can no longer steal the
  cursor because there is only one free chunk, and the list head
  is locked by saturation.

**Slot cost.** The 5 fillers are **sequential** requests
sent before the wave, not concurrent workers. They consume
no wave slots. But their paths are transient: each request allocates, copies, then releases. To hold
the chunks, requests must be **blocked** in the server (waiting on a mutex, like the
guards), or there must be a retention mechanism.

**Open problem.** Holding 5 `0x330` chunks simultaneously from the
V8 payload requires 5 requests in flight, which costs 5 slots. Fillers
cannot be simple renames (transient): either
renames blocked on the commit mutex, or another IPC that holds
its buffer. The fillers bench (T76.8) will decide.

**Alternative.** If direct retention costs too many slots, saturation
by sequential opens (open-close N times to fill the slab, without
holding) leaves `f` unpredictable but small, and retry at fixed aim absorbs
the `f > 0` cases (short miss, safe).

### Stage 2: DRAIN (building N = 1)

The ladder is removed. Each shot writes `aim + 0x12` bytes out of the
buffer, crossing free pages: the ladder accumulates 4-12 KB
of silent corruption in buddy pages, and the first rung
(`aim = 0x340`, N = 1) never hits because N = 1 has never
been observed (`OBSERVED_RUN_PAGES = [2, 3, 4]`).

Building N = 1 eliminates measurement shots and limits
overflow to 34 bytes (one shot, `aim = 0x340`, `c = 4`).

#### Fork approach adapted (without canonical gate)

The fork builds N = 1 in 4 moves, but its gates require the exact
heap state (to the byte). The solver adapts the mechanism by
replacing constants with deltas:

| Move | Objects | Verification |
|---|---|---|
| Drain fragments (class 13, 3 pages) | ~473 (8 slabs × 59 + 1) | c5 delta per batch |
| Manufacture gap (class 2, burst + close) | ~1950 (15 pages × 128 + 28 boundary) | Contiguous burst guaranteed by bottom-first |
| Exhaust short extents (class 2) | ~12800 (100 pages × 128) | The synchronizer will fail if any remain |
| Synchronizer (class 2) | 383 (3 pages × 128 - 1) | `beforeFree − heldFree === 0x1000` |

**The synchronizer is self-verifying**: if P is not exactly
one page, the delta exposes it. Failure triggers a pressure → retry cycle.

**Cost**: ~15 600 sequential IPCs × ~0.3 ms ≈ 5 seconds of grooming.
~256 KB of expHeap held during grooming (12 800 × 0x20).

### Stage 3: SINGLE SHOT

After building P (exactly 1 free page below the target):

- Release P → 1 free page, N = 1 by construction
- Wave: release → commit → 2 guards → trigger
- `aim = 0x340`, `c = 4`, `k = 0`, `f = 0`
- Guaranteed hit, overflow = 34 bytes (18 out of page)

## Safety properties

The solver has only one hard constraint: **never cross the array.**

1. **Absolute floor.** At `aim = 0x340`, the write is at most
   `0x340 + 0x12 = 0x352` bytes. The minimum positive
   buffer→array distance is `0x340` (proven by exhaustion in
   `test-floor-sweep.mjs`). So the shot at `0x340` never crosses.

2. **N = 1 by construction.** The construction (drain + synchronizer)
   guarantees that the only free page below the target is P. The verification
   `beforeFree − heldFree === 0x1000` proves that P = 1 page. The buddy
   is deterministic (smallest-fit, bottom-first, no random), so
   the released page is the only candidate for the buffer slab.

3. **Minimal overflow.** With `aim = 0x340`, `c = 4`, the write
   overflows the chunk by 0x22 bytes: 0x10 in the slab padding
   (0xFF0..0x1000, inert) and 0x12 in the next page (the start
   of the array slab = the hit). No free page is polluted.

4. **No measurement shot.** The solver shoots once. No
   miss can corrupt free buddy pages.

## Test plan

### Principle: micro-commits + instrumented bench

Each milestone (M0-M5) follows the same procedure:

1. **Code + host test.** The change is made and tested locally
   (`npm run check` passes). A host test in `tools/` models the expected
   behavior via `heap-sim.mjs`. Local commit with message
   `solver: M<n>: <description>`.

2. **Bench config.** A config block in `config.mjs` or a
   file `examples/bench-M<n>.mjs` arms the console bench with the exact
   settings. The commit carries this file.

3. **Console run.** The user (and only the user) runs the bench.
   The log is archived in `logs/` with the bench name as a first-line
   comment.

4. **M0 dump (M1-M4).** After a successful run (promotion obtained),
   load `examples/heap-inspector.mjs` via the relay. The JSON dump
   is saved in `logs/dumps/`. The tool `tools/heap-dump-analysis.mjs`
   produces a readable report.

5. **Analysis.** The bench log + M0 dump are compared with the host
   test. Discrepancies are documented in FINDINGS with the commit, log, and dump references.

### Instrumented test workflow (M1-M4)

```
Console boot
  │
  ├─ Run normal exploit (~85%) → promotion
  │
  ├─ Load heap-inspector.mjs → dump A (baseline state)
  │
  ├─ Load bench payload (e.g. bench-M3-drain.mjs)
  │   │
  │   ├─ Runs the grooming operation
  │   └─ Logs the result via relay
  │
  ├─ Reload heap-inspector.mjs → dump B (after grooming)
  │
  └─ On PC: diff dump A / dump B → direct proof
```

This workflow allows testing a grooming operation in isolation,
with full visibility into the heap state before and after. The diff
between the two dumps is the proof that the operation had the expected
effect (and nothing else).

### Test → code traceability

Each bench log carries:
- The hash of the commit that produced it (first line of the log or bench
  file name).
- The relevant config values (shown by the payload's `Settings:` line).
- The expected verdict (in the bench comment or host test).
- The associated M0 dump (if applicable), named with the same timestamp.

To reread a bench:
```
git log --oneline | grep "solver: M"    # find the commit
git show <hash>                          # see the change
grep "Settings:" logs/<timestamp>.log    # run config (bench, relayed or verbose only)
node tools/heap-dump-analysis.mjs logs/dumps/<timestamp>.json
```

The `Settings:` line and the `Run:` line now print only in verbose
mode. A production run no longer carries them: rereading its config requires
`RUN_INTENT` and `src/core/config.mjs` from the commit that produced the log.

## Milestones

### M0: FS heap inspection payload (post-promotion)

The solver grooms **before** the alias (it does not yet have a read
primitive). But allocator mechanics do not change
between "before the alias" and "after promotion": only the starting state differs. Testing grooming post-promotion gives direct proof
(memory dump) instead of an inference (cmd 1009 delta).

After promotion, the payload has an arbitrary read primitive
on the FS process. It can read the region B allocator
structures:

| Structure | Address | Content |
|---|---|---|
| Allocator state | `DAT_011e13b0` → region B base | 0xa40-byte header |
| Page table | `*(base + 0x08) + page*8` | 8 bytes per page → slab pointer |
| Class table | `*(base + 0x10) + page*1` | 1 byte per page → class number |
| Buddy bitmap | `base + 0x858` | 4 × u64: which orders have free blocks |
| Buddy bin lists | `base + 0x58 + order*8` | Free block pointers per order |
| Class 42 slab heads | `base + 0x878 + 42*8` | Head of the 0x330 slab list |
| Class 51 slab heads | `base + 0x878 + 51*8` | Head of the 0x600 slab list |
| Each slab | `slab + {0x10, 0x12, 0x18, 0x20, 0x28, 0x30}` | used, class, base, chunks, cursor, bitmap |

Cost of a full dump: 0xa40 bytes ≈ 330 8-byte reads ≈
100 ms. Slab walks add a few dozen reads.
Dozens of dump/operation/dump cycles fit in a few seconds.

#### Deliverables

- **`examples/heap-inspector.mjs`**: post-promotion payload that reads
  and formats the region B allocator state, then sends it to the relay
  as structured JSON.
- **`tools/heap-dump-analysis.mjs`**: PC tool that parses relay dumps
  and displays: buddy bins (orders, addresses), page map
  (class per page), slab lists (class 42, 51, 13), free chunks
  per slab.

#### What M0 unlocks

With the dump, milestones M1-M4 move from "bench + inference" to
"bench + direct proof":

| Milestone | Without M0 (inference) | With M0 (dump) |
|---|---|---|
| M1 (k=0) | The shot aliases → infer k=0 | Dump slab 51: `cursor === 0` |
| M2 (f=0) | The rate rises → infer f=0 | Dump slab 42: `used === 5` |
| M3 (drain) | c5 delta converges → infer zero small regions | Buddy bitmap: zero bins < target order |
| M4 (synchro) | `delta === 0x1000` → infer P = 1 page | Buddy bins: a single order 0 block |

M0 is also a **discovery platform**: it will reveal background
allocations, persistent slabs, and buddy regions that static analysis
did not see.

#### Test

No specific console bench: M0 is its own test. The payload
is loaded after a successful promotion (normal run, ~85%). The dump
is compared with T74 predictions (page count, expected classes,
slab counts). Discrepancies feed FINDINGS.

**Success criterion.** The dump produces parseable JSON with at least:
buddy bitmap, page count, class 42 slab list, class 51 slab list.
The read values are consistent (page count = 0x1a00, recognized classes,
used ≤ chunks_per_slab).

### M1: Force k = 0 (class 51 auxiliaries)

**Change.** Config in `config.mjs`: `DRAIN_MODE = "held"`,
`DRAIN_HOLD_ALL = true`, and a schedule covering the measurement:
`DRAIN_OPENS_SCHEDULE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]`. The ceiling of
8 per session imposes **a code addition**: `runArrayClassDrain` must
open a fresh session when the open is refused, otherwise any `a > 8` returns
`storage-open-failed` (measured: `f_51 = 9` on a real boot).

**Host test.** `tools/test-floor-sweep.mjs` already covers the
`f_51 = 0..7` case with `a = 0..7`. Check that the existing test passes
with the new schedule.

**Console bench.** 7 attempts, `aim = 0x2340` (production), stop
after readback. Expected result: the first `a` that aliases gives
the boot's `f_51`. Compare with a run without drain (control).

**M0 proof.** After promotion, load `heap-inspector.mjs` and
dump the class 51 head slab (`base + 0x878 + 51*8`). Check
that the cursor (`slab + 0x28`) points to chunk 0 after the drain.
Compare with a dump without drain (control).

**Success criterion.** The drain aliases at least once in the
7 attempts, on a fresh boot. The dump confirms `cursor === 0`
on the candidate's slab.

### M2: Force f = 0 (class 42 saturation)

**Change.** New step or helper that opens 5 blocked `cmd 5`
requests (renames on the commit mutex) before the wave.
Alternative: 5 `cmd 7` with paths of `0x301..0x330` whose
response is slow (missing path, `0x2eec02`).

**Host test.** New test in `tools/test-class42-saturation.mjs`
that models saturation via `heap-sim.mjs`: a 5-chunk slab,
5 held → `f = 0`, release of 1 → known head.

**Console bench.** Production mode (`aim = 0x2340`), 10 attempts
with saturation, 10 without (A/B control). The alias rate must rise
to 100% with saturation on a good boot.

**M0 proof.** Dump class 42 head slab before/after saturation.
Check `used === 5` (full slab) after saturation. List the
free chunks in the bitmap (`slab + 0x30`): zero free chunks
before releasing the filler.

**Success criterion.** Zero slab flips measured across 10 attempts
with saturation (today: ~1/34). The dump confirms `used === 5`.

**Open problem.** The retention mechanism for the 5 chunks
(commit mutex, slow response, or other) must be identified by
the bench. If none holds, M2 is postponed and the solver works
with a retry on `f`.

### M3: Drain small regions (buddy exhaustion)

**Change.** New step `src/core/steps/drain.mjs` that opens
class 2 objects in batches (128 per page), measures the c5 delta
after each batch, and stops when the delta stabilizes
(no more carved pages, chunks only).

**Host test.** `tools/test-drain-convergence.mjs`: simulate the
buddy via `heap-sim.mjs` with different initial states (5, 10,
20 small regions), check that the drain consumes them all and
that the delta converges to zero.

**Console bench.** Drain only (no shot), 3 boots, log the number
of batches and the final delta. Check that the drain converges in
under 15 000 IPCs on each boot.

**M0 proof.** Dump buddy bitmap (`base + 0x858`) and bin lists
(`base + 0x58 + order*8`) before/after drain. Check that no
free block of order < target remains (all small regions
consumed). Count the number of free blocks per order before and
after: the difference is the number of drained regions.

**Success criterion.** The c5 delta stabilizes across 3 consecutive
boots. The dump confirms zero free blocks of order < target.

### M4: Synchronizer P (building N = 1)

**Change.** New helper `constructSinglePage` that runs
the class 2 burst (N×128 objects), close, re-open of boundary
guards, then checks `beforeFree − heldFree === 0x1000`.

**Host test.** `tools/test-synchronizer.mjs`: simulate the buddy
after drain (a single large free region), run the
synchronizer, check that P = exactly 1 page.

**Console bench.** Drain + synchronizer + shot at `aim = 0x340`.
If the synchronizer passes (`delta === 0x1000`), the shot must
alias. 5 boots.

**M0 proof.** Dump buddy after synchronizer (before the shot):
check that there is exactly one free order 0 block (1 page)
and no other free block of lower order. Walk the page map to
confirm that page P is free and that the 3 pages above it
are the target slab (class 51).

**Success criterion.** The synchronizer passes and the shot aliases
on 5/5 boots. The dump confirms P = 1 free page, N = 1.

### M5: Integration into the production pipeline

**Change.** The production pipeline (`src/core/steps/alias.mjs`)
uses the solver instead of the calibrated aim. `solver` mode
becomes the default.

**Success criterion.** `npm run check` passes. The alias rate across
30 boots (max 3 attempts per boot) is ≥ 95% (28/30).

## What the solver does not cover

- **The drain does not converge.** If the buddy has an unexpected state
  (more small regions than expected, or background allocations
  during the drain), the c5 delta does not stabilize. The solver
  stops cleanly after a maximum number of batches.
- **The synchronizer fails.** If `beforeFree − heldFree ≠ 0x1000`
  after several attempts with increasing pressure, the solver
  stops cleanly. Diagnosis: undrained concurrent regions
  or a background actor.
- **expHeap budget exceeded.** The drain holds ~12 800 objects
  (256 KB). If the expHeap lacks sufficient margin (< 300 KB free),
  the drain returns an error before exhausting the pool.
- **A build with a pool of more than 12 workers.** Class tables,
  strides, and the worker count are read from the decompiled
  23.0.1 module. Another firmware may change these
  constants. The solver will need to be re-calibrated (formulas
  will stay, constants will change).
- **The trigger is not in class 43.** The formula `d = N·0x1000 − c·0x330`
  remains valid: the overflowing buffer is the constant `0x301` scratch, class 42.
  The `0x353` path bytes belong to the path copy, another
  allocation, class 43. See [`ALLOC-19`](findings/allocator.md).

## Revised plan (2026-12-08)

The old M0-M5 plan assumed an `fsMemory` dump (invalidated by ALLOC-16/18)
and a trigger in class 43 (invalidated on 2026-12-07 by ALLOC-19, which restores
the overflowing buffer to class 42). The revised plan incorporates these two
discoveries.

### Phase 0: class geometry (done on 2026-12-07)

Classes 41 to 44 and 51 are read from `fsp_srv_flat.bin`: size-to-class
table at `0x269a14`, pages per slab at `0x269ad4`, stride at `0x269ad6`.
Class 43: stride `0x360`, 3 pages, 14 chunks. Class 42: `0x330`, 1 page,
5 chunks. Class 51: `0x600`, 3 pages, 8 chunks.

Result: the overflowing buffer is the `0x301` scratch, hence class 42.
The formula and floor do not change, and the class 43 path copy
cannot take a run of 1 to 3 pages (order 2 request, 4-page
block). Detail: [`ALLOC-19`](findings/allocator.md).

### Phase 1: probe-solver (written on 2026-12-07)

`examples/probe-solver.mjs` takes the 2026-12-06 placement checkpoint
(`git show 26886d8:examples/probe-placement.mjs`) and reduces it to its solver path:

- The full construction (steps 0-6), unchanged and measured to the byte.
- The shot (step 7) at the `0x340` floor, class 42 geometry unchanged.
- The 5-worker wave: release on the payload side, commit, 2 guards, trigger.
- The `cmd 1009` gate in the trigger worker, the decision in the payload.

Three corrections compared to the checkpoint, documented in
[`SOLVER-GUIDELINES.md`](SOLVER-GUIDELINES.md) phase 1:

1. The verdict was a gadget chain in the worker (`memoryNonzero64`,
   `saveTo`, `frameResultDest`), removed by the 2026-12-07 rewind to
   the production build. The payload now blanks the path to cancel,
   which an empty path makes rejected before any allocation.
2. Each trigger send now has its own handle slot. The
   checkpoint declared four for ten sends: a slot left at zero goes out
   on handle zero and fails in transport without a trace, so only
   one of the seven header writes could land.
3. Dead modes (P2, T1, capacity, release, burst, persist, class 42,
   dose) and the gadget verifier are removed.

Verification by the deltas documented in `HANDOFF-PLACEMENT.md`
(reproducible to the byte), then `dose=page gate=open` on 4 of 6 runs,
`reply=0x2eec02`, and an `aliased` readback at `0x1400000`.

### Phase 2: console validation

The user (never the agent) runs the probe on console. Goal:
confirmed hit on at least 3 boots. The `cmd 1009` delta and the `aliased`
readback are the two oracles.

### Phase 3: pipeline integration

New step `src/core/steps/solver.mjs`. The ladder remains as fallback.
`npm run check` must pass. 20 boots, goal >= 95%.

### What does not change

- The construction (steps 0-6) is validated and does not change.
- The wave mechanism (release → commit → guards → trigger) does not
  change.
- The `cmd 1009` gate (dose = beforeFree − expected charge) does not change.
- The floor safety (the only aim that never crosses) does not change,
  only the floor's numeric value changes with geometry.
- The delta rules and the test protocol do not change.
