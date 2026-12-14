# The absolute floor and dose sweep

> **Corrected on 2026-12-14.** `0x340` is not the only safe aim (PLACE-31 family); the first
> attempt of a run is cold (`n = f+7`, `c = 2`, aim `0x9A0`, WAVE-30, PLACE-31) and a single
> shot at `f = 0` cannot shoot true (WAVE-32); the `T_hit` law of §3.1 holds for the warm state
> `c = 4`; `Z` varies per boot, the sweep searches at each attempt (PLACE-33/44).

State as of 2026-12-06. This document isolates a stronger result than the dose floor of
`SHOT-PREDICTION-REPORT.md`, then derives a process that no longer depends on the initial heap
state: a single aim, `0x340`, and a dose that sweeps states.

Sources:

- analyzed S2 code, `the Ghidra export of the FS module (outside the repo)`,
  `FUN_0006a730`, `FUN_0006be40`, `FUN_000694c0`, `FUN_00205860`, `FUN_00208980`, `FUN_0020afc0`,
  `FUN_0020ba20`, `FUN_001bc1d0`; reports `T74`, `T75`, `T76`, `T77`, `T78`.
- `tools/heap-sim.mjs` and the new test `tools/test-floor-sweep.mjs`, both replayed by
  `npm run test`.
- console measurements: `logs/20261205-102531-297Z.log` (N campaign), `logs/20261205-115106-707Z.log`
  (low shot), `logs/20261205-171819-573Z.log` (bench A), `logs/20261205-182148-039Z.log` (bench B).

Statuses: **S2 fact** (read in the module), **derived** (arithmetic on a fact or a measurement),
**measured** (console logs), **model** (replayed by the host test), **hypothesis**, **unknown**.

---

## Summary

The current safe shot plan chooses, for each run size `N`, a dose that carves `N-1`
pages and the aim that follows. Its safety depends on one condition: the dose must really
carve those pages. A partially free class 42 slab, or a stolen chunk, breaks the
condition and the aim is no longer that of the dose.

The result of this document removes the condition. In the `fsp-srv` allocator, a class 42
copy buffer (`0x330`) and a class 51 descriptor array (`0x600`) are both in
page-aligned slabs. If the buffer slab is `m` pages below the array slab, the distance is

```text
d = m*0x1000 + k*0x600 - c*0x330,   m >= 1, k in 0..7, c in 0..4
```

and its positive minimum is `0x1000 - 4*0x330 = 0x340`. If the buffer slab is above,
the buffer starts beyond the array and the write moves away. Therefore **a shot at aim
`0x340` can never write behind the array, whatever the dose and whatever the state**.
The `0x352` write stops `0x31E` bytes before the array in the worst short miss.

The price is aim coverage: `0x340` can only hit chunk 4 of the page just
below the array. Control therefore shifts from aim to dose. With `T` class 42
chunks held before the trigger, in the canonical state (no class 42 slab below the array,
`f` free chunks before the run):

```text
T_hit = f + 5*(N - 1) + 4
```

that is 4, 9, 14, 19 chunks for `N = 1..4` at `f = 0`. A sweep of `T` finds the state without
knowing it, and the hit's `T` **measures** `f + 5*(N-1)`. This is the requested predictive calculation, but
it is measured by the shot instead of assumed beforehand.

The slot cost is real: `T = 14` requires 7 guards (two chunks each), which fills
the module's 12-worker pool; `T = 19` would require 10 and does not fit. Coverage
without an auxiliary is `N = 1..3`. Two auxiliary levers extend it. The **page eater by
storages** (§3.8), eight opens after release, brings `N = 4` down to `T = 4` and `N = 5` to
`T = 9`, and `N = 6` to `T = 14` (without the canary, see §3.8). The **auxiliary sweep** (§3.7) forces
chunk 0 for partial slabs. The naive path copy of §3.5 remains refuted: it is
the auxiliary that holds the pages, not the copy. `N = 5` has never been observed, `N = 4` once
in twenty.

Finally, aim `0x340` has a secondary advantage that may explain bench B's failure: the
trigger path copy is `aim + 19` bytes, so `0x353` at `0x340` (class 43) but
`0x1013` at `0x1000` (page heap, 2 pages). A short shot removes the trigger from the
page heap, so the only page allocation in the window becomes the group release.

No console run was launched for this document. Bench C1 is described in §5: the shipped plan
refuses this rung, because its `isShotSafeAcrossRuns` gate treats an over-carve as a
cross. The host test shows that this gate is right for a mid-run aim (`0x1CD0`
on a 2-page run really crosses) and wrong for the `0x340` floor (the over-carve
sends the buffer above the array). The `0x340` rung at 7 guards is therefore launched in calibrated
mode, or after a gate correction, not by `SHOT_PLAN_MAX_GUARDS = 7` alone.

---

## 1. The problem, and what the current plan assumes

The plan in `SHOT-PREDICTION-REPORT.md` and `src/core/config.mjs` (`planSafeShots`) builds
a ladder of rungs `(dose, aim)`. The safety rule is **model**:

```text
a dose that carves N-1 pages cannot go past the array,
whatever the real run
```

Three cases carry it: equal run, the buffer is the last chunk of the last page and the aim
is exact; larger run, the buffer is lower and the shot is short; smaller run, the
dose no longer fits in the run and the buffer is carved elsewhere, below or above.

The hidden condition is in the first word: *carve*. The dose is counted in chunks held
by guards, not in carved pages. The allocator first serves the head of class 42, so
the free chunks left by a previous attempt in a partial slab are consumed
before a page is carved. The number of pages actually carved can be less than
`floor(2g/5)`, and the aim is then no longer that of the dose.

This is the failure mode bench B measured without being able to name it: at `aim=0x1000` with
5 guards, 10 chunks held (`dose=5/5(10ch)`), ten attempts out of ten return
`original · miss=total` (log `20261205-182148-039Z`). The dose is complete, the write is
harmless, but the announced floor is wrong. The report draws two readings from this: `N` is
not 3, or the dose did not carve. No counter decides.

The present result bypasses both: it does not ask the dose to carve a known number of
pages.

A third fact, measured on 2026-12-05 at 18:30 (`logs/20261205-183051-155Z.log`), explains
why the current plan ended up refusing run 3: out of ten attempts, eight have `N=3`
(`0x1CD0` hits 4/4, `0xCD0` short), then the last two have `N=2` (`0xCD0` hits,
`0x1CD0` **crosses** by `0x1000`, seen by the canary). `N` can therefore change within a boot, and
`isShotSafeAcrossRuns` was added to refuse any rung whose dose crosses another observed run
(`OBSERVED_RUN_PAGES = [2, 3, 4]`). The gate is right for `0x1CD0`. It is too
strict for `0x340`: when 14 chunks over-carve a 2-page run, the buffer slab is
above the array, so the `0x340` shot goes the opposite way. The host test pins both
sides, and §5 explains how to launch the rung despite the gate.

---

## 2. The absolute floor

### 2.1 Geometry

Notation:

| symbol | meaning | value |
|---|---|---|
| `S` | base of the array slab, page-aligned | `A - k*0x600` |
| `A` | array address | `S + k*0x600` |
| `k` | array chunk in its slab | 0..7 |
| `B` | base of the copy buffer | `S' + c*0x330` |
| `S'` | base of the buffer slab, page-aligned | |
| `m` | gap in pages between the two slabs, `S - S'` | `>= 1` if the buffer is below |
| `c` | buffer chunk in its slab | 0..4 |

Both slabs come from the same buddy, which allocates whole pages and carves the bottom of a
block. A class 42 slab is one page, a class 51 slab is three.

**S2 fact**: both classes are the objects' classes. `FUN_00205860` maps size to the
class, `FUN_0020afc0` carves the slab, `FUN_0020ba20` frees it, and `FUN_001bc1d0` allocates the
array `(slots/3)*0x90 = 0x5A0` when the storage is constructed.

### 2.2 The proof

Two cases, and only two, because the slabs are page-aligned and do not overlap.

**The buffer slab is below the array slab.** Then `S - S' = m*0x1000` with `m >= 1`, and

```text
d = A - B = m*0x1000 + k*0x600 - c*0x330
          >= 0x1000 + 0 - 4*0x330
          = 0x1000 - 0xCC0
          = 0x340
```

The minimum is reached at `m = 1`, `k = 0`, `c = 4`: the buffer is the last chunk of the
page immediately below the base of the array slab, and the array is at its chunk 0. This is,
by construction, the only case where aim `0x340` hits.

**The buffer slab is above.** A class 51 slab is three pages, so a non-overlapping
class 42 slab starts at the earliest at `S + 0x3000`. Now `A <= S + 7*0x600 =
S + 0x2A00`. Therefore `B >= S + 0x3000 > A`, the distance is negative, and the copy goes up: it
moves away from the array.

**Corollary**: `d > 0` implies `d >= 0x340`. No state, no dose, no stolen chunk,
no stolen page produces a shorter positive distance. The safety of the shot at `0x340`
depends on neither `N`, nor `f`, nor `k`, nor `c`.

### 2.3 What the write covers

The write of a step is `[B, B + aim + 0x12)`, that is `0x352` bytes at `0x340` (18 header
bytes). Let `end = B + 0x352`.

- `d = 0x340`: `end = A + 0x12`. The header is at `A`, the 18 bytes enter way 0
  of the descriptor. This is the hit.
- `d > 0x340`: the next possible distance is `0x670` (the next in the set, gap
  `0x330`). So `end <= A - 0x31E`, the write stops below the array.
- `d < 0`: `B > A`, the write goes up, it moves away.

The set of positive distances is not only `0x330`-separated: the union over `k` and
`c` has a minimum gap of `0x60` (for example `0x940` then `0x9A0`). The host test verifies it.
A short miss at an aim from the set therefore leaves more than `0x4E` bytes before the next
possible point, and the `0x12` header cannot reach it. This is what makes an `original · total`
readback usable as proof of no contact for a sequence of aims.

### 2.4 The `k > 0` case

If the array is not at chunk 0, `d = 0x340 + k*0x600`. The header lands at `B + 0x340
= S`, the slab base, which is way 0 of chunk 0, another storage. The block
pointer `+0x20` of this way stays intact, as in the normal alias: the effect is an alias installed
in a neighbor, not a rewritten pointer. The target array itself is not touched, and our
candidate's readback returns `original`.

Status: **derived** for geometry, **model** for the absence of a cross. The neighbor
may be a game storage, and a game read at `0x1400000` would see heap. This is a risk of game crash, not a brick. Forcing
`k = 0` is covered in §3.7: the auxiliary sweep covers it for partial slabs, and the fresh
case is the clean one.

---

## 3. Dose sweep at fixed aim

### 3.1 The hit law

In the canonical state: the run below the array has `N` contiguous free pages, and no class 42
slab exists below the array. The guards allocate `T` class 42 chunks. The
buddy carves the run pages from the bottom, one page at a time, and class 42 serves chunks
in increasing order from a new slab (the cursor starts at the base and the chain goes up).

The buffer is the next allocation, hence the chunk following the `T` held chunks. It is
chunk 4 of the page immediately below the array when the `T` chunks have filled:

- the `f` free chunks of a prior class 42 slab, if any;
- the `N-1` pages below the top page, 5 chunks each;
- 4 chunks of the top page.

So

```text
T_hit = f + 5*(N - 1) + 4
```

and the hit equals `d = 0x1000 - 4*0x330 = 0x340`.

| `N` | `T_hit` at `f=0` | reading |
|---|---|---|
| 1 | 4 | two long guards |
| 2 | 9 | four long guards + one short |
| 3 | 14 | seven long guards (the calibrated state) |
| 4 | 19 | nine long guards + one short |

For `T < T_hit`, the buffer is in a page below the top page, `d` equals
`(N-p)*0x1000 - c*0x330` with `N-p >= 2`, hence at least `0x1340`: short. For `T = T_hit`,
hit. For `T > T_hit`, the run is exhausted, the buffer slab is carved above the array,
`d < 0`: the write moves away. **The hit is unique, and an increasing sweep stops before
the first over-carve.**

### 3.2 What the host model replays

`tools/test-floor-sweep.mjs`:

- enumerates `m = 1..8`, `k = 0..7`, `c = 0..4` and checks `d >= 0x340` for every `d > 0`;
- checks the buffer-above case (`S' >= S + 3 pages`, `d < 0`);
- replays the allocator for `N = 1..4`, `f = 0..4`, `T = 0..30`: `classifyShot(d, 0x340)` never
  returns `cross`, and `T_hit = f + 5*(N-1) + 4` is the unique hit;
- replays a different history: a class 42 slab left in the run by a previous
  attempt. The hit goes down (the pre-existing slab replaces one page of the run), but it remains
  unique and no shot crosses;
- adds a stolen chunk, a stolen page, and `k = 1..7`: never a cross.

The test passes in `npm run test` (27 files, 0 failures on 2026-12-06). These are proofs
on the model, not on the console: the model copies the policies read from the binary, it
does not replace a measurement.

### 3.3 Coverage

`T_hit = f + 5*(N-1) + 4 <= Tmax` gives

```text
N <= 1 + floor((Tmax - f - 4) / 5)
```

| `Tmax` | `N` covered at `f=0` | `N` covered at `f=4` |
|---|---|---|
| 9 | 2 | 1 |
| 14 | 3 | 2 |
| 19 | 4 | 3 |
| 24 | 5 | 4 |

The sweep cannot exceed `Tmax`, and `Tmax` is bounded by the number of requests in
flight, not by the formula.

### 3.4 Mixed dose: one or two chunks per guard

A guard is a `RenameFile`. `FUN_000060c0` allocates a `0x310` object, classed 42 by the
tables. Normalization also allocates a path copy, `FUN_000694c0(len + 2)`.

| guard path | copy | class | class 42 chunks |
|---|---|---|---|
| `0x300` (production) | `0x302` | 42 (`0x330`) | 2 (object + copy) |
| `0x2F0` | `0x2F2` | 41 (`0x300`) | 1 (object only) |
| `0x32E` | `0x330` | 42 | 2 |
| `0x32F` | `0x331` | 43 (`0x360`) | 1 |

So a short-path guard (< `0x2FF`) adds **one** chunk, a long-path guard
(`0x2FF..0x32E`) adds **two**. Dose `T` can be any integer up to the
budget, with `ceil(T/2)` roles. This is what makes `T = 9` and `T = 19` reachable, whereas
the current plan can only do even doses.

Status: **derived** from the tables and T75/T77. The count of two chunks per long guard is
**measured** (bench A: 3 guards, `c = 6`; bench B: 5 guards, `dose=5/5(10ch)`). The
one-chunk count is not yet measured on console: it is bench C3 in §5.

### 3.5 The naive page eater is refuted

The idea was to hold a **page** allocation in the run, to bring `N = 4` to the hit
`T = 8` without ten guards: a `GetEntryType` with path `0x1000`, dispatched after release,
whose two-page path copy would be held during the block on the directory mutex
held by the guards.

The code does not allow it. `FUN_0006a730` allocates the copy `FUN_000694c0(param_4)` at
`code_r0x0006bb80`, normalizes with it, then frees it with `FUN_00069580(pbVar5,param_4)` **before
returning**. The lookup that could block on the mutex is in the caller, after the
return. The two-page copy is therefore held only during normalization, not at the trigger.

Consequence: the page eater in this form does not exist. The host model that assumed
the allocation was held was removed from the test; it was only a counter-hypothesis. A page eater
would require another page allocation held during the block (the caller's destination
buffer, a file object, a lookup buffer), and the code does not establish it. `N = 4`
remains out of reach through this lever; it is an open lead, not a result.

### 3.6 The worker budget

The FS module has a pool of 12 workers (`FUN_001aeca0`). A request in flight occupies a worker.
The wave launches six non-guard roles (commit, bottleneck, fragment, canary, release,
trigger), but commit is a 3 ms block that has finished when the trigger starts. The five
persistent requests (bottleneck, fragment, canary, release, trigger) leave 7 guard slots.

| `T` | roles `ceil(T/2)` | pool 12 |
|---|---|---|
| 4 | 2 | yes |
| 9 | 5 | yes |
| 14 | 7 | yes, exactly |
| 19 | 10 | no (15 requests) |

`T = 14` is therefore the realistic console ceiling. It covers `N = 3` at `f = 0`, `N = 2` at
`f = 4`, `N = 1` at `f <= 10`. `N = 4` would require 10 guards, beyond the pool. `N = 5`
would require removing a gate, which changes the wave shape and invalidates part of the
timing. Do not assume: measure.

### 3.7 Force chunk 0: the auxiliary sweep

The array is at chunk `k` of its class 51 slab. A candidate open takes the first
free chunk of the class head, so `k` is the number of free chunks left by the previous
attempt in its slab. Aim `0x340` only hits at `k = 0`.

The lever is an **auxiliary sweep**: open `a` auxiliary storages before the candidate.
Their `0x5A0` arrays fill the `f` free chunks of the head slab; when `a = f`, the
slab is full, and the candidate open carves a new slab **above the run**, array at
chunk 0. The auxiliary arrays stay in the old slab, below the run, so they do not
touch the class 42 dose.

```text
old slab (8 chunks, f free)          run (N pages)      new candidate slab
[ 0 ][ 1 ][ ... ][ f-1 ] free        [ ... ]            [ candidate ][ free ... ]
        ^ a = f auxiliary arrays filled
```

What makes the sweep possible is that `a` is chosen by the payload while `f` is not.
The host test enumerates `f = 0..7`, `a = 0..7`: for each `f`, a single `a` puts the
candidate at chunk 0, and that is `a = f`; no other `a` crosses the array at aim `0x340`.
The `f = 8` case (fully free slab) returns its pages to the buddy and falls back to the fresh state
of `sweepState`: the candidate carves a new slab, chunk 0, and the main sweep covers it.

The handle budget is the hard point: a session caps at **eight** concurrent content storages
(`cmif 0x328e02` at the ninth open). The pin and the candidate take two, so
one session covers `f <= 6` (`a + 2 <= 8`). The `f = 7` case requires nine handles total
(pin + candidate + 7 auxiliaries) and requires a **second session**: the seven auxiliaries on
a second session (root clone), the pin and candidate on the root. The class 51 slab is
shared, not per session, so the auxiliary arrays fill the same slab. The
auxiliaries are opened before the wave, their handles held; they occupy no worker at the
trigger.

The page eater of §3.8 is held **at the same time** as these seven auxiliaries, on another
clone: setup creates four root clones, so the two auxiliary sets do not compete for
the ceiling of 8.

Status: **model** for the sweep and geometry, **derived** for the ceiling of 8
storages per session. The model treats an auxiliary open as a pure `0x5A0` array; the
measured cost of an open is `0x1B30`, including a class 42 `0x330` chunk (T78). If this chunk is
held by each auxiliary, the class 42 dose increases by `a` and `T_hit` shifts
by as much; aim `0x340` remains safe, and the `T` sweep absorbs the shift. This is one more
reason to measure the auxiliary's `c5` before concluding.

The console must confirm two things: that the auxiliary open indeed fills the head slab
without carving a page from the run, and that the next candidate carves above the run. This is the
bench C5.

### 3.8 The page eater by auxiliary storages

The path copy of §3.5 does not hold, but a **storage open** holds its `0x5A0` array
(class 51) until it closes. Eight opens after release suffice:

- the candidate is already open, its class 51 slab has seven free chunks;
- the first seven auxiliary arrays fill these seven chunks, without carving a page;
- the eighth must carve a three-page slab, and the smallest adequate block is the run
  below the array. The run loses three pages; the guards carve what remains.

```text
run before    [ page 0 ][ page 1 ][ page 2 ][ page 3 ... page N-1 ]   array
8 aux         7 arrays fill the candidate slab
              8th array: 3-page slab at the bottom of the run
run after     [ aux 3 pages ][ page 3 ... page N-1 ]                  array
```

The hit at aim `0x340` becomes `T = 4` for `N = 4` (2 guards), `T = 9` for `N = 5`
(5 guards), `T = 14` for `N = 6` (7 guards). `N = 3` no longer has a hit: the run is eaten.
The two weapons are therefore complementary:

| weapon | `N = 1` | `N = 2` | `N = 3` | `N = 4` | `N = 5` | `N = 6` |
|---|---|---|---|---|---|---|
| without page eater | 4 | 9 | 14 | 19 | 24 | 29 |
| with 8 aux | 3 | 8 | none | 4 | 9 | 14 |
| guard roles | 2 | 5 | 7 | 2 | 5 | 7 |

The budget: the eight auxiliaries hold one session (eight content storages), the pin and the
candidate the other. In the process, the seven chunk-0 auxiliaries and the eight page-eater ones are held
at the same time: they go on two different root clones, not on the same
session. Setup creates four clones, so the ceiling of 8 holds for each. The builder is
**one** role that does eight sequential opens, not eight workers. For `N = 4`, 1 builder + 2 guards + 5 persistent requests = 8 requests. For
`N = 5`, 11. For `N = 6`, 13 with the canary: one too many. The canary is a
diagnostic, not a safety requirement at the floor aim; without it, 7 guards + 1 builder +
4 requests (bottleneck, fragment, release, trigger) = 12, and `N = 6` fits exactly.

The number of opens depends on what an open actually allocates. The test models **one `0x5A0`
array per open**, so eight aux for three pages. The measured cost `0x1B30` decomposes
hypothetically into `4×0x600 + 0x330` (four cache arrays and one class 42 chunk,
T78): in that case only **two** opens are needed for three pages, and each open adds a
`0x330` chunk to the dose. Both variants are safe at aim `0x340`; `T_hit` shifts by the class 42 cost, and the `T` sweep absorbs it. The test replays the four-array
hypothesis: two auxiliaries suffice, and the hits become `6`, `11`, `16` for
`N = 4, 5, 6`. Run 6 then reaches eight guards, one request too many even without the canary:
robust coverage is `N = 1..5`, and `N = 6` is reachable only if the open adds
no `0x330` chunk. The `c5` of an auxiliary open in bench C6 decides between one and four
arrays, and therefore between these two coverages.

The measured cost of an open is `0x1B30`, possibly including a class 42 `0x330` chunk held per
auxiliary. Eight auxiliaries would then shift `T_hit` by 8 chunks; aim `0x340` remains
safe, and the `T` sweep absorbs the shift. The open's `c5` will tell.

The host test replays `N = 3..6`, `T = 0..30`: no cross, `N = 4 → 4`, `N = 5 → 9`,
`N = 6 → 14`, `N = 3` with no hit, and the eighth array at the bottom of the run, chunk 0. This is a
geometry proof, not transport: bench C6 measures it.

### 3.9 The complete process

The payload sees neither `N`, nor `f`, nor `k`. It can vary three things, all safe at
aim `0x340`:

1. `a`, the number of auxiliaries opened **before** the candidate (0 to 7);
2. the weapon, without or with the page eater of eight storages **after** release;
3. `T`, the guard dose, on the three canonical values 4, 9, 14.

The order is: for each `a`, the weapon without page eater then the weapon with it, and for each weapon
the doses 4, 9, 14. The first hit stops it. The host test replays this process on `N = 1..6`
and `f = 0..7`: it always finds `a = f`, the weapon `N >= 4`, and the dose `N mod 3`. The case
`f = 7` takes the seventh auxiliary on the second session, like the chunk 0 sweep.
The worst case is 8 auxiliaries × 2 weapons × 3 doses = **48 attempts**, and each is a
floor shot, hence a short miss or an `away` if it is wrong. The fresh state `f = 8`
has no partial slab: it is the main sweep, `a = 0`.

What the process measures, when it hits:

```text
a = f                     number of free chunks in the previous slab
weapon = without / with eater  N <= 3 or N >= 4
T = 4 / 9 / 14            N mod 3
```

The combination gives `N` and `f`. This is the requested predictive calculation, but it is
measured by the shots instead of assumed beforehand.

The readback is exact at the floor aim. The header is 18 bytes; the shortest miss
leaves `0x330` between the write and the array, and the `away` cases put the array below the
buffer. The write therefore touches the array only on a hit, and the host test verifies it across the
124 clean shots (`N = 1..4`, `T = 0..30`) and the already seen perturbations (stolen chunk,
stolen page, array outside chunk 0). The `aliased` read is a state measurement, not an
assumption. With the class 42 cost of the open, the three canonical doses become `6`, `11`, `16`:
the `T` range must cover `4..16`, and the number of auxiliaries is subtracted before reading
the run: `N = (T - a - 4) / 5 + 4` for the page eater weapon. The worst case goes from 48 to
8 auxiliaries × 2 weapons × 13 doses = **208 shots**, all at the floor, hence all safe. The
coverage is `N = 1..5` with the cost, `N = 6` if the open adds no `0x330`, `N = 7`
out of reach: 10 guards.

---

## 4. What the short aim eliminates

### 4.1 The trigger path copy

The normalizer is called by `FUN_0006a730`. Before the call, the caller allocates

```text
FUN_000694c0(param_4)
```

where `param_4` is the path length. This is a copy of the full path, made before
normalization, then freed after (`FUN_00069580(pbVar5, param_4)`). `FUN_0006be40` then allocates
the `0x301` scratch (the overflowing buffer), then frees it at `LAB_0006c31c`.

Consequence: at aim `a`, the path copy is `a + 19` bytes and can go through the
page heap before the scratch.

| aim | copy | class | effect |
|---|---|---|---|
| `0x340` | `0x353` | 43 | class, no page |
| `0x670` | `0x683` | 53 | class, no page |
| `0x940` | `0x953` | 55 | class, no page |
| `0x9A0` | `0x9B3` | 56 | class, no page |
| `0xCD0` | `0xCE3` | page | 1 page |
| `0x1000` | `0x1013` | page | 2 pages |
| `0x1CD0` | `0x1CE3` | page | 2 pages |

The last aim whose copy stays in a class is `0xA8D` (`0xA8D + 19 = 0xAA0`, the
last class in the table). Aim `0x340` is therefore doubly clean: it is the absolute
floor, and the trigger allocates no page there.

### 4.2 Why bench B could miss at `0x1000`

At `0x1000`, the copy is `0x1013`: two pages. These two pages are allocated by the trigger
after the guards, in the same window as the scratch carve. If the buddy serves these two
pages in the run, at most one page remains, and the scratch goes elsewhere. The shot is then
a short miss, which is exactly what the log shows (`miss=total`, no `displaced`).
At `0x340`, this allocation does not exist: the only page consumer in the window is
the release of the group of 59.

This is not proof that the copy is the cause of bench B's failure. The wave shape
changed between bench A (`0x1CD0` 5/6) and bench B (payload `0x1800`, 2 pieces, 5 guards,
2 readback slots), and rule W10 says a new composition invalidates the aim. The
copy mechanism is a **hypothesis** supported by the allocation order in the decompiled code. Bench C1 tests it: if `0x340 · 7 guards` hits, the page
copy is at least one factor eliminated.

---

## 5. Console protocol

Reminder of the rules: never run without an explicit request, never promote in these
benches, hard reboot before each measurement boot, never a normal reboot after a run,
`STATE IS SAFE TO RESTART` mandatory.

### 5.1 Bench C1: the `0x340` rung with 7 guards

The shipped plan does not know how to select it: `planSafeShots({maxGuards: 7})` returns
`shots = [N=2 · 4 guards · 0x670, N=1 · 2 guards · 0x340]` and `unreachable = [3, 4]`, because
`isShotSafeAcrossRuns` sees the 14-chunk over-carve on a 2-page run as a
cross. The rung nevertheless exists, the geometry of §2.2 says it is safe, and
`planShotComposition({guardCount: 7, aim: 0x340})` composes it. Two ways to launch it:

**A. Calibrated mode, without touching the plan.** This is the variant the console can run
as is, at the cost of a config edit:

| knob | value | why |
|---|---|---|
| `SHOT_PLAN_MODE` | `"off"` | the plan no longer derives the aim |
| `MARKER_OFFSET` | `0x340` | the floor aim |
| `MARKER_OFFSET_SCHEDULE` | `[]` | a single aim |
| `GUARD_ROLES` | `[3, 4, 5, 7, 8, 10, 11]` | 7 long guards, 14 chunks |
| `guardDelays` | `SHOT_PLAN_GUARD_DELAYS` | the plan delays |
| `FRAGMENT_ROLES` | `[2]` | two path pieces |
| `SPARE_PATH_ROLES` | `[]` | no more free slot |
| `PAYLOAD_BYTES` | `0x1000` | two pieces |
| `BENCH_STOP_AFTER` | `"alias"` | stop after readback |
| `BENCH_ATTEMPT_LIMIT` | `10` | ten attempts |
| `READBACK_FAILURE_ABORT_ATTEMPTS` | `0` | a miss does not stop the bench |
| `CACHE_FLOOR_SCHEDULE` | `[[0x600, 0x600]]` | same floors as bench A/B |

**B. Fix the gate, then arm `SHOT_PLAN_MAX_GUARDS = 7`.** The proposed fix is
local: in `isShotSafeAcrossRuns`, the `carvedPages >= runPages` branch refuses the
over-carve without looking at where it sends the buffer. For an aim equal to the absolute floor
(`0x340`), the over-carve is an `away` miss, not a cross; the gate can accept it.
The host test provides the two assertions that bound the fix (the gate refuses, the geometry is safe) and the function `correctedShotGate` that accepts the rung; this is a code change, not done here.

The variant A values come from `planShotComposition({guardCount: 7, aim:
0x340})`, which is already tested: guards `3,4,5,7,8,10,11`, fragment `2`, and trigger `12`.
The attempt start must carry `aim 0x340 · payload 0x1000 · 2 path pieces`.

What the log must show on each wave: `dose=7/7(14ch)`, `pre` above the floor,
`trigger=0x2eec02`, `canary=0/7`. What the readback must return: `aliased` (hit) or
`original · miss=total` (short miss). Never `displaced` or `unavailable`. On an `N=2` boot, the falsifiable
prediction of §2 is an `away`/`total`, not a `displaced`.

### 5.2 C1 reading table

| observation | reading | next |
|---|---|---|
| at least 6 `aliased` out of 10 | the `0x340` rung with 7 guards is good, the short hit is validated, the write is `0x352` | move to sweep C2 on other boots |
| 0/10 `original · total`, `dose=7/7` everywhere | the state is not `N=3, f=0`; the rung is safe but the state is elsewhere | C2 |
| `dose<7/7`, `late=` or `gone=` | the 7th guard is not held at the window; the shot is a short miss | tighten delays, relaunch |
| waves rejected `shape`/`pre-release` | the 7-guard composition does not cover the window | reread the spans, do not change the aim |
| `displaced`, `unavailable`, or canary moving | a write crossed or touched a neighbor | stop, reboot, the floor is falsified on this build |
| `STATE IS UNSAFE` | measured damage | hard reboot, the boot does not count |

### 5.3 Bench C2: the dose sweep

If C1 fails, the sweep searches for the hit's `T`. The safe order is increasing, to never
over-carve before the first hit:

```text
T = 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19
```

Each `T` is an attempt (7 copy waves), with the same aim `0x340`. The current code
does not vary the dose per attempt: a `sweep` mode is needed (fixed aim, dose list,
mixed 1/2 chunk composition). This is a code change, not a modification made by this
document. Without this mode, the no-code variant is a multi-boot bench: one `T` per boot,
which mixes the dose effect and the boot effect, and does not measure the law properly.

The log must carry `T` and the verdict of each attempt, then the `T` of the first
`aliased`. This `T` is the state measurement: `T = f + 5*(N-1) + 4` in the canonical state.
Three boots give the distribution of `N` and `f` that the N campaign was never
able to read.

### 5.4 Bench C3: the one-chunk guard

Goal: confirm that a short-path `RenameFile` holds only one class 42 chunk. The
log's `c5` counts chunk bytes (`FUN_002051a0`), so the difference reads directly between two waves
of different composition.

| composition | `c5` expected below baseline | interpretation |
|---|---|---|
| 1 guard path `0x300` | `-0x660` | object 42 + copy 42 |
| 1 guard path `0x2F0` | `-0x630` | object 42 + copy 41 |
| 2 guards path `0x2F0` | `-0xC60` | 2 objects 42 + 2 copies 41 |
| 1 guard `0x300` + 1 guard `0x2F0` | `-0xC90` | 2 objects 42, one copy 42, one copy 41 |

The **class 42** chunk count is 2 for the long guard and 1 for the short guard,
but `c5` adds up all classes: the short copy goes to class 41 (`0x300`) and
the total difference is only `0x30`. So `c5` confirms the copy's class, not
the class 42 count; it is the hit's `T`, in the sweep, that measures the class 42 count.
A single attempt per composition suffices, without trigger or promotion. If
the short copy does not go to class 41, the mixed composition must be recalibrated.

### 5.5 Bench C5: the auxiliary sweep for chunk 0

Goal: force the candidate to chunk 0 when the previous attempt left a partial slab.
The geometry is proven by the host test (`f = 0..7`, `f = 8` falls back to clean); the
console question is transport.

Shape: `a` auxiliary storages are opened before the candidate, with `a = 0..7`. Their
`0x5A0` arrays fill the `f` free chunks of the head slab; at `a = f`, the candidate
carves a new slab above the run, chunk 0. The auxiliaries are held during the wave and
closed at cleanup. A session caps at 8 content storages: `a <= 6` on the session of the
pin and candidate, `a = 7` with the seven auxiliaries on a second session (root clone) and the pin
plus candidate on the root (9 handles total, 7 and 2 per session).

The existing drain, `runArrayClassDrain`, already opens these storages: in `held` mode with
`DRAIN_HOLD_ALL = true`, it keeps each `0x5A0` array readable. The sweep is
`DRAIN_OPENS_SCHEDULE`, one `a` per attempt in the same boot.

The root ceiling bounds the config-only sweep: the primary storage, the pin, the
candidate, and five drains make eight handles. C5 therefore covers `f = 0..5` without code. The
`f = 6` and `f = 7` cases require the drain on a clone, which is part of the C6 addition.

Reading: for a boot, a single `a` must give the `0x340` hit at `T = 14` (N=3); the others
are short misses or aliases in a neighbor's chunk 0, never crosses.
A boot without a hit on `a = 0..7` is an `f = 8` state or a shifted geometry: the main sweep C2 takes over.

Safety: the aim remains `0x340`, so the absolute floor applies to every `a`. The auxiliaries
are read `OpenContentStorage` calls, with no data write. Their measured cost
`0x1B30` may include a `0x330` chunk held per auxiliary: `T_hit` then shifts by
`a`, which the `T` sweep absorbs; the open's `c5` says so.

### 5.6 Bench C6: the page eater by auxiliary storages

Goal: consume three pages of the run after release, with eight `OpenContentStorage`.

Shape: after release, a builder role opens eight storages on a second session (root clone, eight per session maximum); the first seven arrays fill the candidate slab, the eighth carves the bottom of the run. The pin and the candidate stay on the root. The
guards and the trigger follow, with aim `0x340` and the dose of the target run.

The builder role does not exist in the current wave, which only knows path
roles. C6 can avoid the role: the same `runArrayClassDrain`, called on a clone
**after release** with `DRAIN_MAX_OPENS = 8` and `DRAIN_HOLD_ALL = true`, opens
the eight arrays at the right time. The addition is then the clone and the call placement, not a
new role request.

Expected reading:

| real run | hit `T` | guard roles | requests at trigger |
|---|---|---|---|
| `N = 3` | none (the run is eaten) | | |
| `N = 4` | 4 | 2 | 8 |
| `N = 5` | 9 | 5 | 11 |
| `N = 6` | 14 | 7 | 12 without canary, 13 with |

The hit's `T`, with the known weapon (page eater or not), gives `N`. A `displaced` is not
expected: the aim is the absolute floor.

Safety: the auxiliaries are read opens, with no data write. Their `0x1B30` cost
may add a `0x330` chunk per auxiliary; `T` shifts, the sweep
absorbs it.

### 5.7 Safety and revert

- None of these benches touches promotion. The stop is the alias readback.
- The `STOP_ON_DISPLACED_READBACK` guard must remain armed: a `displaced` proves a
  shot entered the array, the session stops instead of retrying the same shot.
- Each attempt must end `Cleanup ... 17/17` (or 18/18 depending on the composition) and the run
  `STATE IS SAFE TO RESTART`.
- After the session: restore `SHOT_PLAN_MAX_GUARDS = 5`, `SHOT_PLAN_HOLD_RUNG = true`,
  `BENCH_ATTEMPT_LIMIT = 12`, `RUN_INTENT = production`, or the current production
  values. The rest of the knobs are derived by the plan.

---

## 6. Limits and unknowns

1. **The model is not the console.** The test replays the binary policies, not the
   real queues, the 12 workers, or timing. The proofs of §2 are geometric and
   should hold; the laws of §3 are predictions to measure.
2. **Without an auxiliary, `Tmax = 14` covers `N <= 3`.** The page eater by eight storages
   (§3.8) brings `N = 4` to `T = 4` and `N = 5` to `T = 9`, and `N = 6` to `T = 14` without the canary (otherwise one request
   too many). This is a model geometry: transport (eight opens after release, two
   sessions) remains to be validated by C6. The naive path copy is refuted (§3.5). `N = 5`
   has never been seen.
3. **`f` is not observable.** The sweep absorbs it and the hit measures it, but if
   `f + 5*(N-1) + 4 > Tmax`, the process fails without knowing whether it is too low or too high.
   A `T` greater than `Tmax` cannot be launched.
4. **`k > 0` is sterile, and forcing is modeled.** The shot does not hit our array,
   it installs an alias in chunk 0 of the slab. The auxiliary sweep of §3.7 forces the
   candidate to chunk 0 for `f = 0..7` with at most 7 storages (the limit of 9), and the `f = 8` case falls back
   to the fresh state. The console must confirm transport: it is bench C5, not yet a measurement.
5. **The over-carve writes above the array.** For `T > T_hit`, the buffer slab is
   above the array, and the `0x352` write can touch a class 42 neighbor. An increasing
   sweep stops at the first hit and never goes there, unless a hit is missed
   due to geometry drift between two attempts. The residual risk is a game or service crash, not a brick.
6. **The readback is not a perfect oracle.** A partial hit that wrote only the
   first bytes of the key can return `aliased` with an incomplete length (the 2 MiB read
   then fails), or `original` without the key being complete. Each attempt
   reopens the candidate, so the partial array does not survive the next attempt; the aim never
   goes up within the same attempt. This is what makes the ambiguity harmless for the
   floor, but it costs attempts.
7. **Promotion remains out of scope.** This document stops at the alias. The
   promotion part (writing PID 1) keeps its own rules and is not covered by
   the floor.

---

## 7. Relation to existing documents

| document | what changes |
|---|---|
| `SHOT-PREDICTION-REPORT.md` | the dose floor remains true, but it becomes a special case: it requires `p = N-1`. The absolute floor of §2 requires nothing. |
| `FS-S2-ALLOCATOR-REPORT.md` §5.3 | the rung ladder remains the reference for even doses; the fixed-aim sweep adds odd doses and the state measurement. |
| `BENCH-SHOT-PLAN.md` | bench B at `0x1000` is a budget rung, not the plan's preferred rung. The next bench is C1 (`0x340`, 7 guards), then C2. |
| `SHORT-SHOT-FEASIBILITY.md` | the `k = 4` geometry and unobservable `N` remain true. The absolute floor makes `N` unnecessary for safety, and the sweep measures it for the hit. |
| `src/core/config.mjs` (`planSafeShots`, `predictMarkerOffset`) | the `d(g)` formula remains right in the canonical state; the sweep does not go through it, it goes through the held dose. |
| `FINDINGS.md` | new entry at the top: absolute floor, `T_hit` law, path copy, bench C1 armed. |
