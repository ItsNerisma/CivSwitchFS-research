# The fsp-srv allocator and the deterministic copy wave

> **Corrected on 2026-12-14.** The group of 59 NEVER returns its 3 pages to the buddy; it carves
> no page (ALLOC-09, PLACE-33: `pages=none`, `c3` motionless); page selection is a
> best-fit on exact page bins 1..255, split from the bottom for `R < 256`, from the top
> for `R ≥ 256` (ALLOC-68/T118).

Summary report, 2026-12-05. It replaces earlier placement models where they contradicted each other, and it brings a computable wave structure instead of a calibrated aim.

**What changes, in one page.**

1. The S2 FS module allocation chain is read end to end: `operator new` →
   accounting wrapper → size→class facade → class allocator → page buddy. The
   class tables are verified, not assumed.
2. The copy buffer (`0x301`, class 42, 5 chunks per page) and the descriptor array
   (`0x5A0`, class 51, 8 chunks per 3-page slab) go through **the same allocator**.
   The `c5` counter measures this allocator in **chunk bytes**, not pages: this is
   what made it look like two separate heaps.
3. The measured distance is written `d = N·0x1000 + k·0x600 − c·0x330`: `N` free
   pages **just below** the array slab, `k` the array chunk, `c` the buffer chunk. The two
   measurements (`0x2340` and `0x1340`) have only one solution, `k = 0` and `c = 4`, which reduces the
   form to `d = N·0x1000 − 0xCC0`. The array must therefore be at **chunk 0** of its slab.
4. The lever is not the aim, it is the **number of live class 42 chunks** before the
   trigger. Each guard holds two. With `g` guards:

   ```
   d(g) = (N − ⌊2g/5⌋) · 0x1000 − (2g mod 5) · 0x330
   ```

   Seven guards (14 chunks) in the calibrated state (`N = 3`) give `d = 0x340`: the blind write
   drops from `0x2352` to `0x352` bytes, more than ten times less.
5. The one-page drift (`0x1340`) is no longer a race: it is a page of the free region
   below the array consumed by a background slab. The formula predicts it.
6. A ladder of rungs `(guards, aim)` covers `N = 1..6`. Each rung writes less than
   `0x682` bytes; a bad rung costs seven short writes, less than a single current production wave.
7. Proofs: `tools/heap-sim.mjs` replays the policies read from the binary, and
   `tools/test-heap-placement.mjs` (in `npm run check`) verifies the two measurements, the dose
   rule, the ladder, address invariance, and the precondition.

Statuses used: **S2 fact** (read in the analyzed module), **measured** (console logs),
**derived** (arithmetic on a fact or a measurement), **hypothesis**, **refuted**, **unknown**.

---

## 1. Sources and reproduction

| Element | Value |
|---|---|
| artifact | `analyzed FS module (outside the repo)` (module extracted from memory, relocations applied) |
| offsets | module-relative (T78 resolves pointers with base `0x4fb4200000`) |
| `main` SHA-256 | `fe1f55c803f22b8a907b9759f963038e1deefdf3e6dba77af7f5399764dfffec` |
| detailed reports | `RE note T74` (allocator), `T75` (normalizer), `T76` (list head), `T77` (cardinality), `T78` (array and open cost) |
| executable model | [`tools/heap-sim.mjs`](../tools/heap-sim.mjs), [`tools/test-heap-placement.mjs`](../tools/test-heap-placement.mjs) |
| measurements | `logs/20261205-{102531-297Z,103210-112Z,103740-358Z,115106-707Z,120804-176Z}.log` |

Reproduction of the tables:

```sh
D=<local-path-to-FS-module>
python3 - "$D/fsp_srv_flat.bin" <<'EOF'
import struct, sys
B = open(sys.argv[1], "rb").read()
def stride(c): return struct.unpack_from("<H", B, 0x269ad6 + c * 4)[0]
def pages(c):  return struct.unpack_from("<H", B, 0x269ad4 + c * 4)[0]
for size in (0x301, 0x310, 0x5a0, 0xd0):
    c = B[0x269a14 + ((size + 0xf) >> 4)]
    print(hex(size), "-> class", c, "stride", hex(stride(c)), "pages", pages(c))
EOF
```

---

## 2. The allocation chain, from `new` to the slab

An internal module allocation descends four levels. The C# analogy that holds: an
`Alloc(size)` of a managed pool that would first choose a fixed-size bin, and would
fall on the page heap only if no bin fits.

```
   FUN_000694c0(size)                 module "operator new"
        │   x15 = [0x2b91d0] → FUN_0000ce70 on heap object 0x10d9008 (vtable 0x2a8800)
        ▼
   FUN_00115190(obj, size, align)     accounting wrapper: water mark + recursive lock
        │   counts the cost in chunk bytes, not pages
        ▼
   FUN_00205030(heap, size, align)    facade: checks that the heap is of the right type
        ▼
   FUN_00205860(state, size, align)   size → class
        │
        ├── aligned size < 0xbf1 and class found → FUN_0020afc0  (slab)
        └── otherwise                             → FUN_00208980  (pages)
```

**S2 fact.** The threshold is explicit in `FUN_00205860`: `if (uVar10 < 0xbf1)`, and the
class comes from one byte per 16 requested bytes, table `0x269a14`. The same code checks
alignment compatibility (`(align + 0xffff) & stride == 0`) and, if it fails, tries the
next class; a page-aligned request therefore falls back to the pages path.

**S2 fact.** Both subsystems share the same arena: the page heap state is at the
head of region B (26 MiB, pages `0x1000`) and the class allocator works on top of it.
There are no two competing heaps for the buffer and the array.

```mermaid
graph TD
    A["FUN_000694c0<br/>module operator new"] --> B["FUN_00115190<br/>accounting wrapper<br/>cost in chunk bytes"]
    B --> C["FUN_00205030<br/>heap type facade"]
    C --> D["FUN_00205860<br/>aligned size → class"]
    D -->|"&lt; 0xbf1 and class found"| E["FUN_0020afc0<br/>class allocator<br/>1- to 3-page slabs"]
    D -->|"otherwise"| F["FUN_00208980<br/>page buddy<br/>0x1000 runs"]
    E --> G["0x301 buffer<br/>class 42 · 5 chunks/page"]
    E --> H["0x5A0 array<br/>class 51 · 8 chunks/3 pages"]
    E --> I["0xD0 reservations<br/>class 13 · 59 chunks/3 pages"]
    F --> J["region B<br/>26 MiB · 0x1000 pages"]
```

### 2.1 Class tables

57 classes, from step `0x10` to `0xaa0`, pages per slab read at `0x269ad4`. The
classes that matter for this wave:

| class | step | pages/slab | chunks/slab | who uses it |
|---|---|---|---|---|
| 13 | `0xd0` | 3 | **59** | the 59 `cmd 1200` reservations of a group |
| 41 | `0x300` | 3 | 16 | paths of `0x2f0..0x300` |
| **42** | **`0x330`** | **1** | **5** | **copy buffer `0x301`, rename object `0x310`, path buffer `0x302`** |
| 46 | `0x400` | 1 | 4 | none |
| **51** | **`0x600`** | **3** | **8** | **descriptor array `0x5A0`** |
| 54 | `0x800` | 1 | 2 | path fragment `cmd 1002` (`0x800`) |
| 56 | `0xaa0` | 2 | 3 | none |

The payload's number `59` is not arbitrary: it is **exactly the capacity of a class 13
slab**. A group of 59 `0xD0` objects fills an entire slab, so its release empties it
and returns its 3 pages to the buddy. This is the only payload mechanism that moves whole pages
in region B at will.

> **Note (ALLOC-09, PLACE-33).** This mechanism is refuted: the group of 59 carves no page
> (`pages=none`, `c3` motionless); there is therefore no "only mechanism that moves pages"
> through the group.

### 2.2 The page buddy

**S2 fact**, `FUN_00208980` (allocates) and `FUN_00209180` (chooses):

- free lists indexed by **size in pages** (1..255), 4-word bitmap at `+0x858`;
- selection: smallest adequate size; within a list, the **head** (hence LIFO); for
  index `0xff` (blocks ≥ 255 pages), the smallest size then the **lowest address**;
- splitting: **the allocation takes the bottom of the block**, the free remainder stays **above**,
  except `R ≥ 256`, split from the top (ALLOC-68);
- frees coalesce with free neighbors.

Consequence, and it is the key to everything that follows: **in a contiguous free region, successive
allocations go up**. A 1-page slab, then another, then another, land at `P`, `P+0x1000`,
`P+0x2000`, never out of order.

### 2.3 The class allocator

**S2 fact**, `FUN_0020afc0` (allocates) and `FUN_0020ba20` (frees). A slab:

```
   +0x10 u16 used         +0x12 u8 class      +0x13 u8 mode      +0x14 u32 group tag
   +0x18 u64 base         +0x20 u64 pages     +0x28 u64 cursor   +0x30 u64 bitmap[4]
```

- a new slab chains its chunks **from bottom to top** and sets the cursor to chunk 0:
  consecutive allocations occupy 0, 1, 2, 3, 4;
- a full slab is **unchained** from its class list when the cursor expires;
- a free into a **full** slab reinserts the slab at the **head** of the list, then pushes
  the chunk: this is the "move-to-front" that makes the list head unstable;
- a free into a partial slab pushes the chunk onto the cursor (LIFO) without moving the
  list;
- a slab whose used counter falls to zero returns its pages to the buddy.

```
   class 42 slab (1 page, 5 chunks of 0x330)
   ┌────────┬────────┬────────┬────────┬────────┐
   │ 0x000  │ 0x330  │ 0x660  │ 0x990  │ 0xCC0  │   cursor: 0 → 1 → 2 → 3 → 4 → ∅
   │ chunk0 │ chunk1 │ chunk2 │ chunk3 │ chunk4 │
   └────────┴────────┴────────┴────────┴────────┘
   chunk4 + 0x330 = 0xFF0 ≤ 0x1000: the page is full
```

---

## 3. The wave actors, and their class

| actor | request | class | lifetime | role in geometry |
|---|---|---|---|---|
| descriptor array | `0x5A0` | 51 (`0x600`, 3 p.) | **from the storage open** until it closes | the target; it must be at **chunk 0** of its slab |
| trigger copy buffer | `0x301` | 42 (`0x330`, 1 p.) | duration of one normalization | the source of the overflow |
| rename object (guard) | `0x310` | 42 | duration of the handler | chunk dose |
| path buffer (guard) | `len+2` = `0x302` | 42 | duration of normalization | chunk dose |
| `cmd 1002` fragment | `0x800` | 54 (`0x800`, 1 p.) | duration of the handler | none (other class) |
| canary `cmd 7` | `0x5A0` | 51 | duration of the handler | none (other class) |
| `cmd 1200` reservation | `0xD0` | 13 (`0xD0`, 3 p.) | the group, ~one wave | **provides the 3-page free region** |

### 3.1 The overflow

**S2 fact.** `FUN_0006be40` (`0x6be40`) handles a path prefixed `/..\`: it allocates a
`0x301` scratch (`FUN_000694c0(0x301)` at `0x6bf0c-0x6bf20`, class 42) then copies the
**complete** path into it with an unbounded loop (`strb w12, [x0, x8]`) and ends with
a NUL at the reached index, never comparing against `0x301`. The destination itself is bounded
by `param_4`. The overflow therefore comes from the scratch, not the destination.

Consequence: the written length is that of the path **up to its first NUL**, not that
of the payload. The copy protocol places a NUL just after the 18-byte header, so a
wave writes `aim + 18` bytes from the buffer, whatever the payload length.
This is the only number that measures a wave's risk.

### 3.2 The array

**S2 fact** (`FUN_001bc1d0`, called by `FUN_001c0820` and by the layer clone): the
array is allocated **in the storage constructor**, not on the first read.
`size = (slots/3) · 0x90`; for 30 slots: `0x5A0`, class 51, 3 pages, 8 chunks. An `0x90` entry
is **3 ways of `0x30`**; a way carries `+0x00` offset, `+0x08` length, `+0x10`
state, `+0x11` valid, `+0x18` block id, `+0x20` **block pointer**, `+0x28` length.

The 18 bytes read as a way: offset `0x1400000` on 8 bytes, length `0x41…`
on 8 bytes, then state `1` and valid `0`. They therefore overwrite `+0x00/+0x08/+0x10/+0x11` and
**leave `+0x18` (block id) and `+0x20` (pointer) intact**. With `valid = 0`, the
read resolves the block by its id: it is the offset 0 block that comes back, and
this is exactly the alias mechanism. A marker shifted by a multiple of `0x90` overwrites
the same fields of way 0 of another set, which the read at `0x1400000` does not consult (its
set equals `(0x1400000 >> 14) % 10 = 0`): the effect is an inconsistent entry in a neighboring
set, not a rewritten id. On the other hand a marker at `+0x18/+0x20/+0x28` of a way
overwrites an id, a pointer, or a length, the only truly dangerous zone, and
it is reached only if the aim lands on an offset `d + 0x90k + 0x18/0x20/0x28`.

---

## 4. The geometry, now explained

Notation: `A` = array address, `B` = copy buffer address, `d = A − B`.
The buffer slab is 1 page (`P = 0x1000`), 5 chunks of `0x330`; chunk `c` is at
`P·slab + c·0x330`. The array is at chunk `k` of its slab: `A = S + k·0x600`.

```
  d = A − B = (S + k·0x600) − (slabBuffer + c·0x330)
            = N·0x1000 + k·0x600 − c·0x330          with N = (S − slabBuffer)/0x1000

  Measurements:  0x2340  and  0x1340.  Constraint: k ∈ 0..7, c ∈ 0..4, N ∈ 1..8.

  0x2340 :  N·0x1000 + k·0x600 − c·0x330 = 0x2340
            only integer solution: N = 3, k = 0, c = 4
  0x1340 :  only integer solution: N = 2, k = 0, c = 4
```

**Derived, and it is a result in itself:** the two distances have a solution only if the
array is at **chunk 0** of its slab. The array must therefore be the first chunk of a new slab,
which happens when the previous slab is full at the time the candidate opens. The `heap-placement`
test encodes this uniqueness.

`c = 4` says that **exactly 4 class 42 chunks are alive** when the trigger allocates its
buffer. The only actors of this class in the wave are the guards: two guards
hold four (two each). The old model that attributed this count to "two guards times
their two paths" was right on the number, not on the mechanism; and the old `H3`
(canary + guards) is refuted, the canary being class 51.

### 4.1 What `N` is

`N` is the number of **contiguous** free pages **immediately below** the array slab. The
buddy serves them from the bottom: the first class 42 allocation takes the lowest page
of the region, not the one closest to the array. So:

- `N` is not a build constant: it is the state of the free region below the array at
  the time the guards allocate;
- the region cannot appear by chance afterward: it is **released by the release of the group of 59** of the previous wave, or by closing a storage
  (a slab 51 is also 3 pages);
- and this is why the 59 reservations are in the loop: they are the only
  mechanism that **replays** the same 3-page region on each wave.

> **Corrected on 2026-12-13 (PLACE-33).** The last two points are false on the shipped path:
> the group bracket returns `c3=+0x0`, `c5=-0x2ff0`, `pages=none`, `state=0x4000→0x4000`, two runs
> in a row; the group carves no slab and its release returns no page, so it does not replay
> the region (it is ALLOC-09 that describes this path). What holds: the budget and parking of the
> guards (class 13 provides its chunks), and the fact that the buddy serves from the bottom; a class 2
> page removed from the region lowers `d` by `0x1000` exactly, which made `0x670` alias on the
> first try. What remains open: **what creates the region below V**, since no actor of the run
> explains it yet.

```
   calibrated state: N = 3, two guards, c = 4

   ┌───────────────────┬─────────────────────┬───────────────────────┐
   │ free region       │ slab 42 (guards)    │ 0x5A0 array           │
   │ 3 pages           │ 1 page, 5 chunks    │ chunk 0 of its slab   │
   │                   │                     │                       │
   └───────────────────┴──────────▲──────────┴───────────▲───────────┘
        A − 0x3000               │     d = 0x2340       │ A
                                  └──── buffer 0xCC0 ────┘
```

The guard slab is carved **at the bottom** of the free region, hence at `A − 0x3000`; its 5th
chunk is at `A − 0x3000 + 0xCC0`, and `A − (A − 0x3000 + 0xCC0) = 0x2340`. Nothing else
enters the distance: neither the pin, nor the fragments, nor a chunk hole.

### 4.2 Why the old models did not hold

| Old statement | Verdict | Reason |
|---|---|---|
| `d = pinCost (0x1B30) + SLOT_SIZE (0x800) + 0x10` | **numerical coincidence** | `0x1B30 + 0x810 = 0x2340` by chance; `0x1B30` is a sum of chunks, `0x800` the size of a message. Neither of these two terms is at the page scale that produces `d`. |
| "the pin and the gap occupy the distance" | refuted | its objects live in the same allocator and can occupy slabs between the two, but their **cost in bytes** does not measure a gap in pages; nothing links `0x1B30` to the distance |
| "the hole of 59 chunks is a block of pages that the buffer consumes" | refuted in form, true in spirit | the group does not provide the buffer chunk (it is class 13, the buffer is class 42); it provides the **free region** in which the buffer slab is carved |
| "`d` moves by chunks" | refuted | the only measured shifts are `0x1000`; a chunk shift exists (cursor theft) but has never manifested as a hit |
| "`c3` proves that no page is carved" | refuted | `c3` is the free peak of the buffer manager (region A, `0x4000` pages); it does not see region B |
| "the array is created on the first read" | refuted (T78) | both allocation sites are in the constructors; the read only allocates `0x4000` blocks |
| "the `c5` counters separate two heaps" | refuted | `c5` decrements by the **class step** per chunk (`FUN_002051a0`), not pages: 59 reservations = `59 × 0xD0 = 0x2FF0`, 4 `0x600` arrays + one `0x330` object = `0x1B30` |

The practical corollary: `deriveMarkerOffset(pinCost, slotSize)` in
[`src/core/config.mjs`](../src/core/config.mjs) has **no causal basis**. It returns the
right value on this build because the sum happens to match, not because it measures the
distance. Keep it as a safety net until the bench decides, but do not
use it to predict another build or another state.

### 4.3 The two failure families, and what they cost

| family | mechanism | effect on `d` | damage |
|---|---|---|---|
| **page** (measured once in 35 attempts) | a background slab (1 or 2 pages) takes the lowest page of the free region | `−0x1000` per page taken (or `+0x1000` if a page is added) | a clean miss: the write goes below the array |
| **chunk** (compatible with isolated misses) | a background allocation takes the head slab cursor before the trigger | `±0x330` | a "clean" miss if the shift is downward |
| **array** (not observed) | the candidate open does not land on a new slab, `k ≠ 0` | `+k·0x600` | shift not a multiple of `0x90`: the marker lands in a way |

The first two never touch the array; the third is the only one that writes part of it without
aiming at it.

---

## 5. The new wave: a guard dose

### 5.1 The principle

The array does not move (it is opened before the wave). The buffer, however, is **always the
next chunk of the class 42 head slab**. So we no longer try to place the buffer
through a race: we **count the class 42 chunks already alive** and choose the aim
accordingly.

With `g` guards (two chunks each), the cursor is at `2g` chunks in the free region:

```
   pages consumed  = ⌊2g / 5⌋
   trigger chunk   =  2g mod 5
   d(g)            = (N − ⌊2g/5⌋) · 0x1000 − (2g mod 5) · 0x330
```

```
   ██ chunk held by a guard   [n] chunk the trigger takes   · free chunk

   g=2   page0  ██ ██ ██ ██ [4]                                 p=0  k=4
   g=3   page0  ██ ██ ██ ██ ██    page1  [1] · · · ·            p=1  k=1
   g=4   page0  ██ ██ ██ ██ ██    page1  ██ ██ ██ [3] ·         p=1  k=3
   g=5   page0  ██ ██ ██ ██ ██    page1  ██ ██ ██ ██ ██
                                  page2  [0] · · · ·            p=2  k=0
   g=6   ... page1 full           page2  ██ ██ [2] ·            p=2  k=2
   g=7   ... page1 full           page2  ██ ██ ██ ██ [4]       p=2  k=4
```

A guard holds its two chunks **during its handler**, not after. Now a wave `SEND`
is blocking: it writes the request and waits for the response before returning. Two
renames in the same frame therefore serialize, and the second never sees the first's buffers.
**A role's dose is one request**, and concurrency is the number of distinct sessions
sending at the same time, that is, the number of guard threads.

This is what bounds the lever. The wave has thirteen slots, nine of which do something else (commit,
read, four fragments, canary, release, trigger) and one carries the candidate read. **Three guards** remain with the read in the wave, **four** if it is cut. A seven-guard dose would require seven
concurrent sessions and seven threads: it does not fit. The `g ≥ 5` values in the table below are therefore algebra, not launchable rungs.

### 5.2 The distance table

Exact values, to compare with measurements. `0x2340` (production, `g=2`, `N=3`) and `0x1340`
(run 1 event) are in bold.

| `g` | chunks | pages | chunk | `N=1` | `N=2` | `N=3` | `N=4` | `N=5` | `N=6` |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 2 | 0 | 2 | `0x9A0` | `0x19A0` | `0x29A0` | `0x39A0` | `0x49A0` | `0x59A0` |
| **2** | 4 | 0 | 4 | **`0x340`** | **`0x1340`** | **`0x2340`** | `0x3340` | `0x4340` | `0x5340` |
| 3 | 6 | 1 | 1 | ≤ 0 | `0xCD0` | `0x1CD0` | `0x2CD0` | `0x3CD0` | `0x4CD0` |
| 4 | 8 | 1 | 3 | ≤ 0 | `0x670` | `0x1670` | `0x2670` | `0x3670` | `0x4670` |
| 5 | 10 | 2 | 0 | ≤ 0 | ≤ 0 | `0x1000` | `0x2000` | `0x3000` | `0x4000` |
| 6 | 12 | 2 | 2 | ≤ 0 | ≤ 0 | `0x9A0` | `0x19A0` | `0x29A0` | `0x39A0` |
| **7** | 14 | 2 | 4 | ≤ 0 | ≤ 0 | **`0x340`** | **`0x1340`** | `0x2340` | `0x3340` |
| 8 | 16 | 3 | 1 | ≤ 0 | ≤ 0 | ≤ 0 | `0xCD0` | `0x1CD0` | `0x2CD0` |
| 9 | 18 | 3 | 3 | ≤ 0 | ≤ 0 | ≤ 0 | `0x670` | `0x1670` | `0x2670` |
| 12 | 24 | 4 | 4 | ≤ 0 | ≤ 0 | ≤ 0 | ≤ 0 | `0x340` | `0x1340` |
| 14 | 28 | 5 | 3 | ≤ 0 | ≤ 0 | ≤ 0 | ≤ 0 | ≤ 0 | `0x670` |

"≤ 0" means the rung does not fit in the region: the next slab would be carved
outside the free region below the array, and the formula no longer predicts anything. Values
above `0x1000` are not useful targets (they exceed the short shot budget),
but they remain exact.

Immediate reading: **`g = 7` with an aim of `0x340` is the short shot in the calibrated state.**
It writes `0x352` bytes instead of `0x2352`, and it exhausts the 3-page region exactly.

### 5.3 The rung ladder

The payload does not see `N`. It therefore shoots a list of rungs, ordered by increasing risk,
and the readback says which one hit. Each rung can only hit one value of `N`,
which is verified in the tests.

Sorted by increasing aim, because this is the order that makes the error harmless: aiming **below**
the true distance stops the write in the free region, aiming above sends it into the
array or beyond.

| aim | guards | chunks | target `N` | write | launchable |
|---|---|---|---|---|---|
| `0x340` | 2 | 4 | 1 | `0x352` | yes, but `N = 1` has never been seen |
| `0x670` | 4 | 8 | 2 | `0x682` | read in wave cut |
| `0xCD0` | 3 | 6 | 2 | `0xCE2` | **yes** |
| `0x1670` | 4 | 8 | 3 | `0x1682` | read in wave cut |
| `0x1CD0` | 3 | 6 | 3 | `0x1CE2` | **yes** |
| `0x2340` | 2 | 4 | 3 | `0x2352` | yes (production, safety net) |

Two honest consequences. First, the `0x340` rung that promised ten times less writing requires
`g = 7` at `N = 3` (or `g = 2` at `N = 1`, a never observed state): it is not launchable
as is. Second, coverage stops at `N = 4`: beyond that, no launchable rung matches, and a miss
becomes ambiguous between "not `N = 2`" and "not `N = 3`". This is a transport limit, not a
formula limit.

The noise and the verdict, in one loop:

```mermaid
graph TD
    A["choose a rung<br/>(dose, aim)"] --> B["the 7 steps of the NUL protocol<br/>same dose, same aim"]
    B --> C["readback"]
    C -->|"aliased"| D["alias installed<br/>keep the rung for the rest"]
    C -->|"clean miss"| E["next rung<br/>dose and aim change together"]
    E --> A
    C -->|"displaced"| F["geometry moved<br/>return to g = 2, aim 0x2340"]
```

Properties, all verified by the host test:

1. **One rung, one `N`**: no rung can hit two region lengths.
2. **A matching rung lands at the start of the array**: the aim is exactly the predicted
   distance, so the marker lands on chunk 0 and the write stops 18 bytes later. A non-matching
   rung writes `|N' − N|` pages off, and that is why we increase aims, never the reverse.
3. **A bad rung costs less than a production wave**: the seven steps of the NUL protocol
   write `7 × aim + 47` bytes total (the step ends are 18, 8, 7, 6, 5, 2, 1 bytes after
   the marker). For `0xCD0`: `0x59DF`, against `0x2352` for a single production wave, and
   `0xF6EF` for the seven steps at `0x2340`. The cheapest rung remains `0x340` (`0x16EF`),
   and it is out of reach.
4. **Nothing depends on the address**: the same sequence on a different region base gives
   the same distance (invariance test).

### 5.4 Why it is "deterministic"

The word is precise: the distance no longer depends on a race between two threads over a
time window, it depends on **two successive allocations in the same free region**.
Between the guard slab and the array slab, the buddy cannot insert a page: it
serves a contiguous region from the bottom, and the number of pages taken there is exactly
the number of chunks held there, divided by five. It is arithmetic, not timing.

What remains non-deterministic, and that the structure assumes:

- `N` is not observable: the ladder sweeps it, the readback decides;
- the number of chunks a guard really holds (two, measured by the algebra) can move
  if a guard path changes shape;
- a background allocation can consume a page of the region ("page" family) or steal
  the cursor ("chunk" family), which changes `k` or `N` by one notch; the ladder
  absorbs the first, retry absorbs the second.

### 5.5 The precondition, and its cost

The formula assumes that the class 42 allocation takes its page **in the region below the
array**. The buddy prefers the smallest adequate region, not the nearest: if a free page
exists elsewhere, it wins, and the buffer is carved there. The test shows it: the
buffer slab is no longer in the region, the gap is no longer the formula's, and the shot is a miss whose distance is not predicted. This is the only condition the payload cannot
verify, and it is **stable**: the region below the array is recreated by the
release of the group of 59 of the previous wave, at the same place. This is what explains the
~85% ceiling of current production, and this is what the ladder cannot correct, only
a readback measurement can. Bench A measured this ceiling at the short aim (5/6), and
suggests that the cause is not a background allocation but **the trigger's own
destination** as soon as it exceeds `0xbf0` (see §7).

### 5.6 What the wave becomes, concretely

```
  BEFORE                               BENCH A (shipped)
  11 roles launched                    12 roles launched (+ the read in wave = 13)
  2 guards = 4 chunks                  3 guards = 6 chunks
  fixed aim 0x2340                     aims 0xCD0 then 0x1CD0
  blind write 0x2352                   blind write 0xCE2 then 0x1CE2
  59 reservations per wave             unchanged: this is what recreates the region
  7 copy steps                         unchanged: the NUL protocol does not change
```

The work is the **dose**: `GUARD_ROLES` replaces the two hard-coded slots with a
list, `workerRoles` derives from it, and the rename packets are built from it.
`tools/test-guard-plan.mjs` verifies the step order, the delays, and the fact that the last
in the list is the one that raises the gate.

The guards and fragments compete for **the same slots**, and the path arbitrates: it is
`aim + 18` bytes and travels in pieces of `0x800`, so a short aim requires fewer
pieces and frees roles for the dose. The full ladder fits in the thirteen slots:

| aim | chunks | guards | pieces | fragment roles | threads |
|---|---|---|---|---|---|
| `0x2340` | 4 | 2 | 5 | 4 | 13 |
| `0x1CD0` | 6 | 3 | 4 | 3 | 13 |
| `0x1670` | 8 | 4 | 3 | 2 | 12 |
| `0x1000` | 10 | 5 | 3 | 2 | 12 |
| `0x9A0` | 12 | 6 | 2 | 1 | 12 |
| `0x340` | 14 | **7** | **1** | **0** | 12 |

The final plan therefore needs no more slots: it fits in **twelve threads** (seven
guards + commit + read + canary + release + trigger), and the module's pool of twelve
workers fits just barely (seven guards + trigger, plus whatever still lingers from commit and read).

```
   role 8  (guard, ex-filler)   WAIT release → SLEEP 100 µs → SEND rename → SETB
   role 10 (guard)              WAIT release → SLEEP 200 µs → SEND rename → SETB
   role 11 (guard, last)        WAIT release → SLEEP 300 µs → MCPY → SIGNAL gate → SEND → SETB
   role 7  (candidate read)     WAIT release → WAIT gate → SLEEP 0 → SEND read
   role 12 (trigger)            WAIT release → WAIT gate → SLEEP 0 → SEND trigger
```

Two points, both verified by the host test:

1. **One request per guard.** `SEND` is blocking; two renames in the same frame
   serialize and the dose does not rise. Seven guards would require seven sessions, which
   thirteen slots do not allow. This is the structural limit of the lever, not a setting.
2. **The signal remains before the last guard's `SEND`**, not after. After would be too late:
   the module response is already gone, the buffers are returned. Before works because the
   priorities are contiguous in `workerRoles` order, where the trigger is last: the
   guard sends and blocks in its `SEND` before the trigger can run.

## 6. Theoretical proofs

The model is executable: [`tools/heap-sim.mjs`](../tools/heap-sim.mjs) replays both
stages with the policies read from the binary, and
[`tools/test-heap-placement.mjs`](../tools/test-heap-placement.mjs) runs it in
`npm run check`. The formula that will be wired on the payload side is already delivered, pure and exported:
`predictMarkerOffset({runPages, guardChunks})` and `planGuardLadder({runPages})` in
[`src/core/config.mjs`](../src/core/config.mjs). The test compares **the model geometry**
(slab addresses computed by the simulator) with **this formula**, not the formula with
itself: a drift in either breaks the suite.

| assertion | what it proves |
|---|---|
| class tables (step, pages, chunks) | the base geometry is the binary's, not a hypothesis |
| `predictMarkerOffset` (config) against geometry (model) | the delivered formula is not a reformulation of the test |
| `0x301`, `0x310`, `0x302` → class 42; `0x5A0` → 51; `0xD0` → 13 | the actors are classed as the report says |
| `d = 0x2340` with `N = 3`, 2 guards | the formula **reproduces** the measurement instead of explaining it afterward |
| `d = 0x1340` when a page of the region is taken | the measured drift has a mechanism, and it is unique |
| uniqueness of `(N,k,c)` for `0x2340` and `0x1340` | the array is necessarily at chunk 0 of its slab |
| 42 useful `(N,g)` combinations out of 60 enumerated | the dose rule is right over the whole useful range |
| ladder: 1 rung per `N`, minimal aim | the ladder covers `N = 1..6` without hole or collision (algebra; actual scope stops at 4 guards) |
| invariance by region base | only the gap counts, no absolute address enters the formula |
| precondition: a smaller region elsewhere wins | the model limit is explicit, and its failure is an unpredicted miss |
| write extent `aim + 18` | the risk budget is the calculation's, not an estimate |
| LIFO cursor, move-to-front, returned pages | the grooming levers are the binary's |

What the tests do **not** prove, and what requires the console:

- that 7 renames are really simultaneous (server concurrency);
- that `N` equals 3 on a given boot (`N` is not observable);
- that the array chunk stays 0 when the number of open storages changes;
- that the group of 59 is indeed the mechanism that recreates the region (the alternative
  "closing a storage" gives the same page, but not the same cadence).

---

## 7. Measurement protocol

Each bench fits in one session and does not touch the promotion path. Common rule: hard reboot before each measurement boot, never a normal reboot after a run, and
`STATE IS SAFE TO RESTART` mandatory. The knob names below are those of the
implementation plan (§5.6): `GUARD_RENAME_COUNT` does not yet exist in `config.mjs`, so
bench A is also the first code task.

### Bench A: the dose step: **validated**

`GUARD_ROLES = [8, 10, 11]`, `guardDelays = [100000, 200000, 300000]`,
`MARKER_OFFSET_SCHEDULE = [0xCD0, 0x1CD0]`, `PAYLOAD_BYTES = 0x2000`.
Run `logs/20261205-171819-573Z.log`, 12 attempts, a single copy wave rejected.

| aim | attempts | verdicts |
|---|---|---|
| `0xCD0` | 1, 3, 5, 7, 9, 11 | `original` × 6, `miss=total` every time |
| `0x1CD0` | 2, 4, 6, 8, 10, 12 | `aliased` × 5, `original` × 1 (attempt 6) |

**What this establishes.** Production hit `0x2340` with `c = 4`; here `0x1CD0` with
`c = 6`. The gap equals `0x2340 − 0x1CD0 = 0x670`, which is exactly the predicted shift:

```
   c = 4 : buffer = base + 4 × 0x330                    = base + 0xCC0
   c = 6 : buffer = base + 0x1000 + 1 × 0x330           = base + 0x1330
   gap = 0x1000 − 3 × 0x330 = 0x670
```

The `0x10` of the page tail is therefore measured: three fewer chunks (`4 → 1`) plus one
more page (`0 → 1`). And the hit is compatible only with **`c = 6`, `N = 3`, `k = 0`**:
for any other even `c`, `(N − ⌊c/5⌋)·0x1000 + k·0x600` never falls on a multiple
of `0x1000` (verified by enumeration). `c = 4` in particular is excluded, so the third
guard indeed holds two chunks.

**What the run does not establish.** One miss in six at the short aim: indistinguishable from hits by
all counters (same pin waves, same `before-alias`, same 9 waves), compatible
with `N = 2`, `N = 4`, or a two-chunk gap. And `0xCD0` never hit, so the `N = 2` rung remains unobserved;
a 0/6 is compatible with a correct rung but a rare excursion. Finally, the schedule indexes by attempt: aim and parity are confounded, and attempt 6 (even) failing excludes a pure parity artifact without deciding between aim and
position in the sequence.

**Open hypothesis on the miss.** The trigger also allocates a *destination* buffer of
`aim + 19` bytes. As long as this size exceeds the class threshold (`0xbf0`), it goes
through the page heap and can consume a page of the run, which would reproduce an isolated miss exactly. At `0x340` the destination is `0x353`, goes back to class, and the page
allocation disappears: the shortest rung would also be the most reliable. To measure.

### Bench B: the region drift

`GUARD_RENAME_COUNT = 4`, `MARKER_OFFSET_SCHEDULE = [0x670]`. Hit ⇒ `N = 2` and the ladder
has a second valid step.

### Bench C: the array chunk

Open 0 to 7 auxiliary storages just before the candidate, `g = 2`, aim `0x2340`. If `d`
jumps by `0x600` per storage, the array is not always at chunk 0 and the number of opens must be conditioned; if it does not move, the slab is always new.

### Bench D: refused by design

The planned bench compared `count = 30` and `59`. It cannot answer, for three reasons.

1. **Both arms are equivalent.** A class 13 slab is 3 pages and 59 chunks; 30
   and 59 both fit in the same slab and both empty it. If closing returns
   pages, it returns three in both cases. No measurable difference.
2. **Informative arms are dangerous.** Only a count that changes the number of slabs
   (0, or more than 59) would move pages; yet a new 3-page carve can take
   *our* run. It is the direction that reduces `N`: the aim becomes longer than the distance and
   the corridor writes into the array, exactly the damage we seek to avoid.
3. **The model already says the group cannot be the source.** It is created *after* the
   candidate, and its carve then release frame the same window: at the time of the guards, the round trip is neutral. It can reuse a run, not create it.

The counters do not decide either: the `OPEN:` trace shows no page step
around the group cycle (`c3` identical from `b` to `a` on each wave), but we do not know
whether `c3` sees the region B page heap. A "no step" can therefore be a blind spot.

What remains true and useful: `N` is stable over a session (12 attempts, one excursion, and
the excursion went to the **safe** side: short landing, array intact). The question is therefore
not "how to recreate the run" but "how to bound the damage when it moves". That is the role
of `STOP_ON_DISPLACED_READBACK`: `displaced` proves that the marker entered the array,
so the session stops instead of retrying the same shot in an already corrupted slab.

### Bench E: guard concurrency

`GUARD_RENAME_COUNT = 2` but each role sends two renames. If aim `0x340` hits, the
dose is indeed the number of renames in flight, not the number of roles.

---

## 8. Risks

| risk | coverage |
|---|---|
| a wrong rung writes into a live region | the write is bounded by the aim: `0x352` for short rungs, `0x682` for the `0x670` rung |
| the marker lands in a way (`k ≠ 0`) | rungs target exact multiples of the geometry; a shift in the array remains a multiple of `0x90` only if `k` moves, which the `displaced` readback reveals |
| the free region disappears (page taken) | one-page miss, no write into the array |
| 7 renames saturate the service | the module's 12 workers and the existing delays; a rename is a short request with no dirty I/O |
| the pin always measures `0x1B30` but says nothing about `d` | the current derivation remains a safety net; do not present it as a model |
| `c5` does not see region B | no counter replaces the readback: do not add a gate that claims to do so |

Prohibitions that remain valid: no aim above `0x2340` without known geometry (the
`0x2670` arm killed the process), no wave whose only purpose is to produce an `original`,
no aim sweep at the wrong granularity.

---

## 9. What remains unknown

1. **`N` per boot.** Not observable; the ladder sweeps it, the readback decides. Bench A
   gives the first reliable value.
2. **The exact identity of the chunks per guard.** The algebra forces "two per guard";
   the static candidates are the rename object `0x310` and a path buffer `0x302`. Bench E decides.
3. **The mechanism that recreates the 3-page region**: release of the group of 59 (class 13)
   or closing a storage (class 51). Both are 3 pages; bench D decides.
4. **The stability of the array's chunk 0** when the number of open storages varies.
5. **The actual concurrency of renames** (7 in flight simultaneously).
6. **The exact decomposition of `0x1B30`**: T78 proposes `4 × 0x600 + 0x330`, consistent but
   undecided (the `0x1c8ba0` factory is missing from the decompiled export).

---

## Appendix: claims registry

| # | claim | status | proof |
|---|---|---|---|
| A1 | `FUN_000694c0` → `FUN_0000ce70` → `FUN_00115190` → `FUN_00205030` → `FUN_00205860` → class or pages | S2 fact | `0x694c0`, `0xce70`, `0x115190`, `0x205030`, `0x205860` |
| A2 | class/page threshold at aligned `0xbf0` | S2 fact | `0x205898` (`uVar10 < 0xbf1`) |
| A3 | 57 classes, tables `0x269ad6` / `0x269ad4` / `0x269a14` | S2 fact | extraction above |
| A4 | class 42 = `0x330`, 1 page, 5 chunks | S2 fact | tables + `0x20afc0` |
| A5 | class 51 = `0x600`, 3 pages, 8 chunks | S2 fact | tables + `0x20afc0` |
| A6 | class 13 = `0xD0`, 3 pages, 59 chunks | S2 fact | tables |
| B1 | the buddy takes the bottom of the block and leaves the rest above | S2 fact | `0x208980` (`lVar4 = param_2 << 0xc`, remainder at `base + n`) |
| B2 | lists by size in pages, LIFO head, `0xff` = lowest address | S2 fact | `0x209180` |
| B3 | new slab: cursor at base, chain upward | S2 fact | `0x20afc0` (carve init) |
| B4 | free into a full slab = reinsertion at head | S2 fact | `0x20ba20` (`slab[5] == 0`) |
| B5 | emptied slab = pages returned | S2 fact | `0x20ba20` → `0x207d10` |
| C1 | copy buffer `0x301` → class 42, unbounded copy | S2 fact | `0x6bf0c`, `0x6bf3c`, `0x6c05c` |
| C2 | array `0x5A0` → class 51, allocated at construction | S2 fact | `0x1bc1d0`, `0x1c0af0`; T78 |
| C3 | 18 bytes at entry 0 keep the `+0x20` pointer | S2 fact | T78, way layout |
| C4 | the copy stops at NUL: write = aim + 18 | S2 fact + derived | `0x6bfb8` + `nulWrites` |
| D1 | `d = N·0x1000 + k·0x600 − c·0x330` | derived | algebra on the offsets |
| D2 | `0x2340` and `0x1340` force `k = 0`, `c = 4` | derived | uniqueness, host test |
| D3 | `d = 0x2340` with `N = 3`, two guards | measured + reproduced | corpus + `heap-placement` |
| D4 | `N` = contiguous free pages below the array slab | strong hypothesis | consistent with `0x208980`; not observed |
| D5 | the region is recreated by the release of the group of 59 | hypothesis | 59 = capacity of a slab 13; bench D |
| D6 | the `0x1340` drift = one page of the region taken | hypothesis | reproduced in simulation; one measured event |
| E1 | `d(g) = (N − ⌊2g/5⌋)·0x1000 − (2g mod 5)·0x330` | derived + tested | 60 combinations replayed |
| E2 | `g = 7` + aim `0x340` in the calibrated state | prediction | table §5.2; bench A |
| E3 | the ladder covers `N = 1..6`, one rung per `N` | tested | `test-heap-placement.mjs` |
| E4 | a bad rung costs less than a production wave | derived | `7 × 0x352 < 0x2352` |
| F1 | `c5` counts chunk bytes, not pages | S2 fact | `0x2051a0`, T78 |
| F2 | `0x1B30` = sum of chunks, unrelated to `d` | S2 fact + derived | T78 |
| F3 | `deriveMarkerOffset` is a numerical coincidence | derived | `0x1B30 + 0x810 = 0x2340` and `0x3000 − 0xCC0 = 0x2340` |
