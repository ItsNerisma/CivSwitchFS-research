# Which aim is really brick-free?

> **Note 2026-12-14.** S1a (first cold rung `0x9A0`) remains a prediction: the delivered ladder starts at `0x670` with burst (`src/core/config.mjs`); PLACE-31 cites this doc as the complete analysis.

`AIM-SURETE-01` · 2026-12-13 · analysis off console, from the analyzed S2 module, the
findings and the corpus. The question: is `0x340` the only aim that lets the alias be copied
without NAND risk, and if not, which other distances are benign and simpler to
reach?

Short answer: **no**. The `N = 1` family reachable by the solver trigger is
entirely safe in the sense "the header never lands on a way pointer":
`0x340`, `0x670`, `0x940`, `0x9A0`, `0xC70`, `0xCD0`, `0xF40`, `0xFA0`. The simplest to
reach is `0x9A0`, because the first attempt of a run is cold (`c = 2`), and it asks
only for one long guard instead of two. `0x340` remains the geometric floor, but it
is the right aim only for a hot attempt (`c = 4`).

The real danger is not "crossing the array". It is **crossing a way at `+0x20`**, the
`block pointer + length` zone, on a dirty entry. A way started at `+0x00` touches only
`offset/length/state/valid`, leaves `+0x18` and `+0x20` intact, and `valid = 0` makes it re-read the
block by its identifier: that is the alias, not corruption. A way started at `+0x20`
rewrites the pointer and the length, and the flush writes the wrong memory to NAND.

---

## 1. What the header writes exactly

A class-51 array is `0x5A0`: ten entries of `0x90`, three ways of `0x30`. The way
is the only unit that matters.

```text
way 0x30                                   what the 18-byte header writes
┌──────────────────────────────────────┐
│ +0x00  offset        8 bytes         │  header[0..7]   = 0x1400000
│ +0x08  length        8 bytes         │  header[8..15]  = 0x41…41
│ +0x10  state         1 byte          │  header[16]     = 0x01
│ +0x11  valid         1 byte          │  header[17]     = 0x00
│ +0x12  dirty         1 byte          │  intact
│ +0x13  busy/flush    1 byte          │  intact
│ +0x14  tag           4 bytes         │  intact
│ +0x18  block id      8 bytes         │  intact
│ +0x20  pointer       8 bytes         │  intact
│ +0x28  length        8 bytes         │  intact
└──────────────────────────────────────┘
```

The `valid = 0` field is the alias mechanism: `FUN_001bda60` then resolves the block by
the identifier `+0x18` instead of using the pointer `+0x20`, and it returns the block at offset 0.
The `dirty` field is not touched, so the entry stays clean from the cache's point
of view.

The three possible starts for the header, depending on `delta = aim − d`:

| start | overwritten bytes | effect |
|---|---|---|
| `+0x00` (aligned way) | offset, length, state, valid | clean alias; pointer and id intact |
| `+0x10` | state=0, valid=0, dirty=0x40, busy=1, id, 2 bytes of the pointer | the entry is marked free (`state=0`) and ignored by lookup and flush |
| `+0x20` | pointer=0x1400000, length=0x4141… | **danger**: the entry stays valid and dirty, the flush reads 0x1400000 |

`+0x18` and `+0x28` are not reachable by allocator distances: they are all
combinations of `0x1000`, `0x600` and `0x330`, so `delta mod 0x30` can only be
`0`, `0x10` or `0x20`.

The flush confirms the reading. `FUN_001be500` marks `dirty = 1` at the start of a write;
`FUN_001bea20` tests `valid`:

- `valid = 1`: it takes `pointer` (`+0x20`) and `length` (`+0x28`) and writes to
  storage. This is the path a header at `+0x20` corrupts.
- `valid = 0`: it resolves `id` (`+0x18`), then erases the entry. It does not write the pointer.

So an aligned way is safe even on a dirty entry: it makes it invalid, the flush erases it
instead of writing it. A start at `+0x10` marks it free, lookup ignores it. A start at
`+0x20` keeps `state=1`, `valid=1`, `dirty=1` and replaces the pointer: that is the only
combination that can send arbitrary memory to NAND.

---

## 2. Alignment proof

Let `d = N·0x1000 + k·0x600 − c·0x330`, with `N ≥ 1`, `k ∈ 0..7`, `c ∈ 0..4`. Modulo `0x30`:

```text
0x1000 ≡ 0x10
0x600  ≡ 0x00
0x330  ≡ 0x00
so d ≡ N·0x10 (mod 0x30)
```

Distances therefore fall into three classes, indexed by `N mod 3`:

```text
N ≡ 1 : d ≡ 0x10 mod 0x30
N ≡ 2 : d ≡ 0x20 mod 0x30
N ≡ 3 : d ≡ 0x00 mod 0x30
```

For two distances `aim` (of `N_a`) and `d` (of `N_d`), the offset is

```text
delta = aim − d ≡ (N_a − N_d)·0x10 (mod 0x30)
```

and the header start in the way is `delta mod 0x30`. There are only three cases:

| `N_a − N_d mod 3` | `delta mod 0x30` | start | verdict |
|---|---|---|---|
| 0 | 0x00 | `+0x00` | safe (alias) |
| 1 | 0x10 | `+0x10` | safe (state=0, free entry) |
| 2 | 0x20 | `+0x20` | **dangerous** (pointer) |

The production `0x2340` array is `N = 3`. Against an `N = 1` geometry, it crosses by
`0x2000`: `0x2000 mod 0x30 = 0x20`, so it lands on the pointer. This is the crossing at
6% of the N campaign, and it is the only one that deserves the word "brick". `0x1340` (`N = 2`) against
`N = 1` crosses by `0x1000`, i.e. `+0x10`: the entry is marked free, no flush.

### What the solver trigger can express

The transport refuses a descriptor length beyond `0x1000` (`0xCE01`) and the path
makes `aim + 0x12 + 1` bytes, so `aim ≤ 0xFED`. Now the smallest `N = 2` distance is
`0x1340 > 0xFED`. Consequence: **all aims the trigger can express are `N = 1`
distances**.

```text
0x340  k=0 c=4      0x670  k=0 c=3      0x940  k=1 c=4      0x9A0  k=0 c=2
0xC70  k=1 c=3      0xCD0  k=0 c=1      0xF40  k=2 c=4      0xFA0  k=1 c=2
```

For an aim from this list and a real distance `d`:

- if `d > aim`, the shot is short, the write stops under the array;
- if `d = aim`, the shot touches way 0, that is the alias;
- if `d < aim`, then `d` is also an `N = 1` distance (since the `N ≥ 2` are above
  `0xFED`), so `N_a = N_d = 1` and `delta` is a multiple of `0x330` or `0x600`:
  `delta mod 0x30 = 0`, the start is an aligned way.

**No aim reachable by the solver can produce a start at `+0x20`.** The only
exception is the over-carve, that is `d < 0`: the buffer is above the array, and the
offset is no longer a difference of two positive distances. That is the only risk
left, and it is not solved by the aim.

---

## 3. The `0x340` floor, and why it is not the only one

The `FLOOR-SWEEP` result remains true: for a buffer **under** the array, any positive
distance is `≥ 0x340`, so a shot at `0x340` can never cross the array. It is the absolute
floor.

But it is not the only safe distance. It is the only aim that is safe **when the
dose is fixed at `c = 4`** (two long guards) and `N` is varied: in this model, any other aim
crosses a smaller geometry. As soon as the dose is chosen for the aim, `T = c`, the aim
`0x9A0` is also an aligned way, and its shortest crossing is `+0x330`, not `+0x20`.

```text
fixed dose c=4, vary N              dose chosen per aim
0x340  hit N=1                    0x340  hit N=1 c=4, crosses +0x330/+0x660/+0x990 (ways)
0x670  crosses N=1 (+0x330)       0x670  hit N=1 c=3, crosses +0x330/+0x660 (ways)
0x9A0  crosses N=1 (+0x660)       0x9A0  hit N=1 c=2, crosses +0x330/+0x660 (ways)
...
0x2340 hit N=3, crosses N=1 +0x2000 (+0x20)  ← the real danger
```

The solver plan's "only `0x340`" is therefore a property of the pair `(dose, aim)`, not a
law of the allocator.

---

## 4. The cold miss: `0x340` fires at `c = 4` while the first attempt has `c = 2`

`WAVE-30` measured the load law: the first attempt of a run loads `n = f + 7`, the following
attempts `n = f + 9`, i.e. two chunks less. The hit law is
`T_hit = f + 4` chunks held plus the five trigger chunks, so `n = f + 9`. A first
attempt at `n = f + 7` has an effective `T` of `f + 2`: scratch is at chunk 2 of the guard page,
not at chunk 4.

```text
cold attempt  n = f+7   T_eff = f+2   c = 2   correct aim 0x9A0
hot attempt   n = f+9   T_eff = f+4   c = 4   correct aim 0x340
```

The evening config (`SWEEP_MAX_F = 0`, a single attempt at `f = 0`) therefore always fires
cold: `c = 2`, aim `0x340`, guaranteed miss by `0x660`. It is not a placement problem,
it is a dose problem. `WAVE-32` already closed this diagnosis: the day's 35 `original` are
not a riddle, the composition cannot reach the dose.

Two ways to fix it, both already written:

1. **The decisive run protocol**: `SWEEP_MAX_F = 6`, climb `f = 0..6`, seven attempts per
   boot. The first attempt stays cold and misses; the following ones are hot and can
   hit. It is the one-line diff in `DECISIVE-RUN-PROTOCOL.md`.
2. **S1a, the first-attempt aim**: `0x9A0` on the first attempt, `0x340` afterward. A single
   cold attempt is then correct, without changing the composition or the dose. It is the best
   information/cost ratio, and it is safe by the proof in section 2.

The corpus says the dose correction is necessary but not sufficient: ten copies at
`n = f + 9` still returned `original` (`WAVE-30`, consequence 3). Placement therefore remains
a separate unknown. But the two must not be confused: the cold miss is certain, the
placement miss is probable.

---

## 5. Over-carve: the only way to lose safety

A reachable aim is safe if the buffer is **under** the array. If the buffer is **above**,
`d < 0` and the offset `aim − d = aim + |d|` can be `0x20` modulo `0x30`. The question
becomes: how to guarantee the scratch is under the array?

Two mechanisms, and a trap.

### 5.1 The `T ≤ 4` bound

A class-42 page is five chunks. If `P` is the page just under the array and if
scratch is the `(T+1)`-th class-42 allocation since the freeing of `P`:

```text
T = 0 → c = 0        T = 3 → c = 3
T = 1 → c = 1        T = 4 → c = 4   ← last chunk of P, still under the array
T = 2 → c = 2        T = 5 → c = 0 of the NEXT page, above the array
```

**`T ≤ 4` cannot over-carve a one-page `P`.** Two long guards hold
exactly four chunks (`T = 4`); scratch takes the fifth. This is the fork's dose,
and it is already the maximum non-over-carving value. The floor sweep that climbs to `T = 14` does not
respect this bound: it can only hold because the readback stops at the first hit. If a hit is
missed (undelivered read, missing priming, false `original`), the next `T` can over-carve and write above
the array.

### 5.2 The short guard is a class trap

To get `T = 1` or `T = 3`, a guard is needed whose path copy is not class 42.
The class table says:

```text
path 0x300 → copy 0x302 → class 42 (1 page, 5 chunks)   ← long guard, 2 chunks
path 0x2F0 → copy 0x2F2 → class 41 (3 pages, 14 chunks) ← short guard, 1 chunk + 3 pages
```

The short guard adds a class-42 chunk but carves a class-41 slab of three
pages. This slab is exactly the size of the victim slab and can take the run's place.
It is not proof that the short guard is fatal, but it is a reason not to use it
while the class-41 slab is not itself saturated. **The dose must stay even: `T = 2` or `T = 4`.**

### 5.3 The real prerequisite is placement, not the aim

`T ≤ 4` protects `P`, not the world. If the class-42 head is a partial slab located
above the array, even `T = 1` places scratch above it. That is the `f` problem the
sweep tries to cover. The fork does not cover it by dose: it removes it by
construction, fabricated hole, extent pressure, blockers, synchronizer, target span.
Our early chain threw away those steps; the late chain keeps some of them. As long as the
head class-42 slab is not under the array, no aim is brick-free.

---

## 6. The proposal: two rungs, not a sweep

The design that follows from all this fits in two rungs and a rebuild loop.

```text
   P construction + target span            (the fork: hole, pressure, blockers, sync, targets)
              │
              ▼
   release of P
              │
              ├── rung 1: one long guard  (T = 2)  →  aim 0x9A0
              │      hit if c = 2 ; crosses +0x330/+0x660 if c = 3/4 ; short otherwise
              │
              └── rung 2: two long guards (T = 4) → aim 0x340
                     hit if c = 4 ; short otherwise
              │
              ▼
   multi-slot readback
     aliased  → done
     short    → wrong placement: rebuild, retry
     cross    → aligned way: safe; read the slot, correct the rung, retry
```

Why `0x9A0` first:

- it is the cold first-attempt aim (`c = 2`), so it fixes the certain miss of `0x340`;
- it asks only for one long guard, so half the parking of two guards;
- does it stay under the path copy threshold `0xA8D`? No: `0x9A0 + 0x13 = 0x9B3`, class 56
  (2 pages), not page-native. `0xCD0` would make `0xCE3`, page-native; that is a reason to
  prefer `0x9A0`;
- its worst crossing is `+0x660`, in chunk 1 of the same slab, that is the layer-1 array
  of the same content storage, which belongs to us and is clean. A content storage
  allocates four class-51 arrays: chunk 0 = data layer, chunks 1-3 = the following
  layers. The crossing does not leave our own slab.

Why `0x340` second: it is the floor, the only aim that never crosses the array
if the buffer is under it, and it is the right one for a hot attempt (`T = 4`). It is the net.

What we no longer do: the `T = 0..14` sweep at `0x340`. It is N-agnostic but it is
slow, it saturates the worker pool, and it is safe only if the readback never misses a
hit. The two rungs above cover both cold/hot geometries without ever exceeding
`T = 4`.

### 6.1 The retry loop

The goal is not a first-attempt hit: it is that **every missed attempt is safe**.

| verdict | reading | action |
|---|---|---|
| `aliased` | hit | stop, qualify, promote |
| `original`, no slot changed | short miss, or wrong placement | rebuild P + span; do not raise the dose |
| `original`, one slot changed | aligned way crossing (safe) | read the slot, choose the other rung |
| `displaced`, canary flip | the write touched a known way | stop, hard reboot, investigate |
| crash / `STATE IS UNKNOWN` | unknown destination | hard reboot, no blind retry |

The rule that makes the loop brick-free: **never exceed `T = 4`**, and **never
fire if the geometry gate is not green** (exact release, zero churn, dose within the law,
full parking). A refused attempt costs nothing; a forced attempt can cost the console.

---

## 7. Falsifiable predictions

1. **S1a on an `N = 1`, `k = 0` boot**: first attempt at `0x9A0` → `aliased` at slot 0.
   It is the document's most direct prediction, and it asks only for a constant.
2. **S1a on an `N = 1`, `c = 4` boot** (first attempt hot): `0x9A0` crosses by `+0x660`
   in chunk 1; the slot 0 readback stays `original`, no layer-0 slot
   moves. Rung 2 at `0x340` must then hit.
3. **S1a on an `N ≥ 2` boot**: `0x9A0` is short (`d ≥ 0x1340`), the readback is
   `original` and no slot moves. It is not a placement proof, only a safe miss.
4. **The `+0x330` crossing is visible**: at rung 1, if `c = 3`, the read of slot 5
   (`0x1400000 + 5·0x4000`) must change, because entry 5 way 2 carries the forged key. If
   the multi-slot readback does not see it, the instrument is at fault, not the geometry.
5. **The short guard is indeed class 41**: a wave with a `0x2F0` path must show a
   three-page carve or a class-41 move; if it shows none, the class-41 slab
   was already partial and the risk is lower than feared.
6. **`T = 5` over-carve**: a wave with five guard chunks on a one-page `P` must
   read `away`/`displaced` instead of `short`, and that is the bound not to cross.

---

## 8. What remains unknown

- **The `N = 1`, `k = 0` placement**: it is the only empirical condition of the whole
  proof. The fork builds it; our early chain hopes for it. Until it is
  measured, `0x9A0` may miss for a reason unrelated to the aim.
- **The order of the four arrays of a content storage**: if the data layer is not the
  first allocation of the slab, chunk `k` is not 0 and the `0x9A0` aim is short. The
  readback of a hit at `0x9A0` settles it; an `original` at `0x9A0` on a `geometry=proven`
  leaves `k ≠ 0` as hypothesis.
- **Visibility of the `+0x660` crossing**: it falls in chunk 1, not in the array read
  by slot 0. Production's multi-slot readback reads only slot 0 of the data layer; it will not
  see this crossing. It is not NAND risk (the array is ours, clean), but it is a diagnostic blind
  spot.
- **The risk of the race itself**: `BRICK_RISKS.md` §1 remains true. No aim
  removes the fact that a wave releases 59 reservations while requests are in flight.
  This document makes the **copy** brick-free, not the wave.

---

## 9. References

- [`../BRICK_RISKS.md`](../BRICK_RISKS.md): the three risk moments, and the hard reboot.
- [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md): the `0x340` floor, the law `T_hit = f + 5(N−1) + c`.
- [`SHOT-MODEL.md`](SHOT-MODEL.md): the three shot conditions.
- [`HEAP-SOLVER-PLAN.md`](HEAP-SOLVER-PLAN.md): the "only `0x340`" matrix, to read with the
  dose correction of this document.
- [`MISS-ALIAS-RUNTIME-ANALYSIS.md`](archives/MISS-ALIAS-RUNTIME-ANALYSIS.md): the alignment
  analysis `mod 0x30`, the cold shot `0x9A0`, S1a.
- [`findings/wave.md`](findings/wave.md): WAVE-30 (cold `n = f+7`), WAVE-32 (`SWEEP_MAX_F = 0`
  cannot fire correctly).
- [`findings/placement.md`](findings/placement.md): PLACE-24 (the page above P is not
  the victim), PLACE-30 (chunk 0 by engraving).
- [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md): the way structure, the
  class table, `FUN_001be500` / `FUN_001bea20`.
- `the Ghidra export of the FS module (outside the repository)`:
  `FUN_001bda60` (lookup), `FUN_001be500` (write), `FUN_001bea20` (flush).
