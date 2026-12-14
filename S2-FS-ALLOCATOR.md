> **Correction of 2026-12-05 (evening).** The model in this document is kept for history,
> but three points are corrected by [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md):
>
> 1. `N` is not "the number of live 0x330 slabs": it is the number of **contiguous free
>    pages just below the array's slab**, which the buddy serves from the bottom. Slabs
>    above do not count.
> 2. The four live chunks are not "two guards times two paths": the algebra forces
>    two chunks per guard (rename object and/or path buffer), and the total dose, not the
>    composition, fixes `c`. On the first cold attempt, `c = 2` (WAVE-30, PLACE-31); the dose
>    fixes `c` only in the warm state.
> 3. `c5` and the pin cost do not separate two heaps: the counter is kept by the accounting
>    wrapper in **chunk bytes** of the same allocator (`FUN_002051a0` returns the class
>    stride). `0x1B30` is a sum of chunks, unrelated to `d`.
>
> The useful lever is the **guard dose**: `d(g) = (N − ⌊2g/5⌋)·0x1000 − (2g mod 5)·0x330`.
>
> **Addendum of 2026-12-10 (ALLOC-68).** Page selection is not a power-of-two order buddy:
> best-fit on exact-page bins 1..255, LIFO head, split from the bottom for `R < 256` and from
> the top for `R ≥ 256` (ALLOC-68/T118); the address breaks ties only for the `≥ 256` bin.

# The Switch 2 FS module allocator, and the placement formula

Synthesis as of 2026-12-05. It answers three questions left open by
`HEAP-PLACEMENT-MODEL.md` and `HEAP-SOLVER-PLAN.md`: how to steer the heap, how to know
before shooting that we are in a good state, and why `d = 0x2340` works without being
deterministic.

This document **corrects** `HEAP-PLACEMENT-MODEL.md` on one precise point: the value `d` is
not a chunk offset, it is a **page** offset. The rest of the model holds.

Statuses used: **measured** (console, `logs/` corpus), **read** (analyzed S2 code),
**derived** (arithmetic on a measurement or on the code), **hypothesis**, **refuted**.

Sources: `RE note T74` (detail, claims `T74.1` to `T74.30` in `INDEX.md`). Critical facts in `FINDINGS.md`.

---

## Why this hunt

The payload did not know *where* the copy buffer would land. It knew that `d = 0x2340`
worked about 85% of the time, and it tried a ladder of aims around that value
without a model. Two experiments had failed:

- a ladder of 13 aims around `0x2340` gave only one hit;
- the "guard-count" arm of 2026-12-03 aimed at `0x2670` (that is `0x2340 + 0x330`) and crashed.

Without a mechanism, those failures could not be interpreted: it was not known whether the
model was wrong, whether the aim was out of reach, or whether the heap state at boot was not the assumed one.

---

## The artifact that unblocked everything

`analyzed FS module (outside repository)`: the NSO0 of `fsp-srv` extracted from memory (relocations applied, **load base `0x4fb42000000`**), 2,855,168
bytes. Three files: `main` (the NSO0), `fsp_srv_flat.bin` (flattened image, absolute
addresses), the Ghidra export (5,917 functions).

The NPDM is absent, and the S2 firmware NCA uses an `NHR0` header that standard NCA tools cannot
read, hence the detour through memory.

Identity is proven by content, not metadata (title and build IDs are
zero in the extraction): `fsp-srv`/`fsp-pr`/`fsp-ldr` registration, CMIF tokens, `saveDataIxrDb*`
strings, and the same dispatch idiom as S1.

---

## How the heap is organized

Three stacked layers. The C# analogy that fits best: three levels of an object pool,
where each level has its own granularity and the top level sees only "blocks" from the
bottom level.

```mermaid
graph TD
    A["FS calls<br/>open, read, write, rename"] --> B["Accounting wrapper<br/>FUN_00115190<br/>watermarks + recursive lock"]
    B --> C["Class and slab allocator<br/>FUN_0020afc0 / FUN_0020ba20<br/>57 classes, 0x10 to 0xaa0"]
    C --> D["Page buddy<br/>FUN_00209180 / FUN_00208980<br/>region B, 0x1000 pages"]
    E["Buffer manager<br/>vtable 0x2a8178<br/>region A, 0x4000 pages"] -.->|I/O path| A
```

Two distinct regions carry these layers, and this is a historical source of confusion:

| Region | Size | Page | Carries |
|---|---|---|---|
| A | 32 MiB | `0x4000` | the buffer manager (I/O), counter `c3` |
| B | 26 MiB | `0x1000` | the class allocator: slabs of the copy buffer and of the array |

The region pool is 72 MiB and grows by system call (`FUN_00215300`), with a
**best-fit + split** allocator on a sorted list (`FUN_00215620`).

Alongside, two classic heaps: `"expHeap"` (6 MiB at `0xad9000`) and `"bufferPool"` (8.06 MiB
at `0x2bb000`).

### The class allocator

57 classes, size from `0x10` to `0xaa0`. Three tables in `flat.bin`:

| Table | Address | Format |
|---|---|---|
| chunk size | `0x269ad6` | u16, stride 4 |
| pages per slab | `0x269ad4` | - |
| size → class | `0x269a14` | one byte per 16 requested bytes |

The three classes that concern us:

| Class | Pages/slab | Chunks | Usage |
|---|---|---|---|
| `0xd0` | 3 | 59 | the payload reservation group |
| `0x330` | 1 | 5 | **path/name buffers, and the copy buffer** |
| `0x600` | 3 | 8 | the descriptor array |

A fresh slab chains its free chunks **from bottom to top** and the cursor `+0x28` serves them
in order: consecutive allocations therefore occupy consecutive chunks. This is
"measured" in the code, no longer deduced.

Freeing (`FUN_0020ba20`) is **LIFO**: the returned chunk is pushed at the head of the cursor.
This is a divergence from S1, where T66.3 read "pops the lowest". An emptied slab is
unlinked and its pages returned to the buddy.

### The buddy

Bitmap of free orders at `+0x858`, lists per order at `+0x58 + order*8`. Selection
keeps the **smallest adequate order**, then the **list head** (so LIFO). For
large orders, it breaks ties by the lowest address.

> **Note (ALLOC-68).** "Smallest adequate order" and "lowest address" describe a buddy
of power-of-two orders; the real code does a best-fit on exact-page bins
1..255, LIFO head, split from the bottom for `R < 256` and from the top for `R ≥ 256` (ALLOC-68/T118).
The address breaks ties only for the `≥ 256` bin, not for large orders in general.

Splitting is the point that matters next: when a block is larger than
requested, **the allocation takes the bottom of the block** and the free remainder is placed **above**
(`base + requested_pages`), then reinserted.

---

## The counters, finally named

`cmd 1009` is `GetAndClearMemoryReportInfo` and returns an `nn::fs::MemoryReportInfo`. It is
publicly documented (libnx `fsGetAndClearMemoryReportInfo`, SwitchBrew) and the S2 module
returns 16 fields.

Important point: **the counters are reset to zero on each read**. Each value is
therefore the peak *since the previous call*, which explains why the payload reads twice.

| Payload counter | Field | Pool |
|---|---|---|
| `c3` (`state`) | `buffer_manager_peak_free_size` | buffer manager, region A |
| `c4` | `buffer_manager_retried_count` | same |
| `c5` | `exp_heap_peak_free_size` | `"expHeap"` 6 MiB |
| `counter[0]` | `pooled_buffer_peak_free_size` | pooled buffer |
| `counter[6]` | `buffer_pool_peak_free_size` | `"bufferPool"` 8.06 MiB |
| `c9` | `buffer_manager_peak_total_allocatable_size` | `0x1f48000` = 2002 pages of `0x4000` |

Reading consequence: `c3` is not a counter of carved pages, it is a **free peak**,
hence a pressure measurement. Low peak = buffer manager under pressure; high peak = nothing
happened. The empirical correlation of the model (`0x4000`-`0x40000` aliased,
`0xb8000` did not) becomes causal instead of being a curiosity.

The buffer manager itself is a page-budget object (vtable `0x2a8178`):
granularity `+0x08`, base `+0x18`, free `+0x30`, tracked total `+0xa0`, floors `+0xb8` and
`+0xc0`, counter `+0xc8`, lock `+0xd0`. `FUN_001847c0` registers a range by rounding
the size to `ceil(size/granularity)` then **to a power of two**, hence the `0x4000` steps.

---

## The race mechanism

The copy buffer is `0x301` bytes. A rename allocates an object of `0x310` bytes
(`FUN_000060c0`). The directory entry buffer is also a `0x310`. All three fall
in **class `0x330`**.

In other words: **the copy buffer shares its slabs with all in-flight path and name
buffers**. This is not a detail, it is the race mechanism, and the explanation of the
weight of W10's rename pair. The 4 live chunks of hypothesis H1 are two
guards times a path pair.

A rename therefore consumes one `0x330` chunk out of the 5 in the slab. That is the lever: one can
fill, drain and shift the slab that will receive the copy buffer, with ordinary FS
operations.

---

## The formula

The arithmetic, in four steps.

**1. The copy buffer is the 5th chunk of its slab.** A `0x330` slab is one page
(`0x1000`) and contains 5 chunks:

```
chunk 0 : 0x000     chunk 1 : 0x330     chunk 2 : 0x660
chunk 3 : 0x990     chunk 4 : 0xCC0     (0xCC0 + 0x330 = 0xFF0, fits in 0x1000)
```

The buffer is at `0xCC0`: this is the existing model, and it is confirmed by the class
table.

**2. The `0x600` array starts at the base of its slab.** 3 pages, 8 chunks of `0x600`, and it
is allocated first in its slab, so at chunk 0.

**3. The buddy allocates from the bottom.** If `N` class-`0x330` slabs occupy pages
`P`, `P+0x1000`, … `P+(N-1)*0x1000`, the first free page is `P + N*0x1000`. A request
for 3 pages goes through order 2 (4 pages) and takes the bottom of the block: the array base
therefore sits at `P + N*0x1000`.

**4. The distance.** `d` is the distance between the buffer and the start of the array:

```
d = (P + N*0x1000) - (P + 0xCC0)

  = N*0x1000 - 0xCC0
```

| `N` | `d` | Status |
|---|---|---|
| 2 | `0x1340` | derived, never tried, within payload reach |
| 3 | `0x2340` | **measured**: the calibrated value from the corpus |
| 4 | `0x3340` | out of reach (`> 0x2800`) |

`N = 3` gives back exactly the measured value. That is what makes the formula credible: it
was not adjusted, it lands back on the measurement.

---

## What the formula explains

**The failure of the guard-count arm.** It aimed at `0x2670`, that is `0x2340 + 0x330`: an offset of one
*chunk*. But `d` moves only by *pages* of `0x1000`. No aim of that form could hit,
whatever the counting quality. The lesson of that experiment is not
"counting chunks predicts nothing" but "you must count slabs, not chunks".

**The ~85% ceiling.** If `N` is 2 on some boots and 3 on others, the `0x2340` aim
can hit only the latter. The alias rate stops being noise and becomes a
state indicator.

**The ladder of 13 aims.** All aims were at the wrong granularity: between two
reachable values, they could change nothing.

---

## What remains

**The formula is derived, not verified on console.** This is the point to address first:
open and close renames to vary `N`, and verify that the aim switches between
`0x2340` and `0x1340`. Until that is done, it must not be hardwired.

Three natural follow-ups, in order:

1. **Validation**: the bench above.
2. **Payload**: `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]` (empty today, so only one aim is tried), then a pre-flight gate that refuses to arm a wave when the predicted `d` matches no available aim.
3. **Pressure gate**: `c3` and `c5` are readable on each attempt; a high free peak means the race is lost in advance. Better to stop and request a hard reboot than burn ten attempts.

Left open, outside this scope: the close/invalidate semantics of `IStorage` OperateRange (U2) and the cache entry metadata layout (`saveDataIxrDb`, lines 324381 to 324557 of the decompiled output, U3).

---

## A negative point not to retry

There is **no dispatch table** in the module. Four scans prove it: absolute
pointers, relative i32 offsets in `.text`/`.rodata`/`.data`, `{id, handler}` tables, and byte
table. FS dispatch is entirely by **interface vtable**, which explains why
all methods are called indirectly and why the "command → handler" mapping cannot be recovered statically.

Practical consequence: useless to look for a direct caller of the buffer manager to link
an FS operation to its page consumption. That link is measured at runtime (the `OPEN:` logs
already give deltas of 24 to 40 pages per opened storage), it is not read statically.

---

## Where the evidence is

| Element | Address / function |
|---|---|
| class tables | `0x269ad6`, `0x269ad4`, `0x269a14` |
| class allocation | `FUN_0020afc0` |
| LIFO free | `FUN_0020ba20` |
| multi-chunk allocation | `FUN_0020b500` |
| buddy: selection | `FUN_00209180` |
| buddy: allocation and splitting | `FUN_00208980` |
| allocator state | `FUN_00208570` |
| accounting wrapper | `FUN_00115190` |
| regions | `FUN_00215300`, `FUN_00215620` |
| buffer manager | vtable `0x2a8178`, `FUN_001847c0`, `FUN_00184f10` |
| rename (`0x310`) | `FUN_000060c0` |
| `cmd 1009` client | `FUN_00067bb0` |
| region B triplet | `0x11e13f8` |
