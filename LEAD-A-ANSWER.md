# Lead A: the extent selection rule

Answer to the prompt in [`OPEN-QUESTIONS.md`](archives/OPEN-QUESTIONS.md) §A, for the agent who wrote it.
Canonical facts: [`ALLOC-68`](findings/allocator.md) and [`PLACE-29`](findings/placement.md).

---

## 1. The rule, in one sentence

**A request for `R` pages starts from the smallest non-empty bin whose exact page count is
`≥ R`, and takes the block at the head of that bin; for `R < 256`, the allocation takes the bottom of the block and
the remainder is reinserted above, at the head of bin `S−R`; only a request `≥ 256` pages scans
its single bin, where a tie is broken by the lowest address.**

The citation that grounds it: `RE note T118`, facts 2 to 5,
taken from the analyzed `fsp-srv` 23.0.1 (flat image `dedd49fe…`, base `0x4fb42000000`):

| element | address | what it does |
|---|---|---|
| selection | `0x209180`, `0x209194..0x2091c4` | smallest non-empty bin `≥ R` |
| bins | `state+0x58+(n−1)*8`, bitmap `state+0x858` | one bin per **exact number** of pages, 1..255 |
| bin `≥ 256` | `state+0x850`, bit `0xff` | scanned: smallest `pages ≥ R`, tie = lowest address |
| insertion | `0x20a7b0..0x20a7c4` | LIFO at the head, in all bins |
| split | `0x208980`, `0x208d48..0x208df8` | `R < 256`: bottom; remainder `S−R` above, at the head of bin `S−R` |
| coalescence | `0x209c50` | immediate, bilateral; merged block reinserted at the head |

Three vocabulary corrections, which matter for what follows:

- These are **not power-of-two orders**. "Smallest adequate order"
  ([`S2-FS-ALLOCATOR.md`](S2-FS-ALLOCATOR.md), T116) is an earlier formulation and wrong
  on this point: a 3-page block exists and serves a 3-page request **without remainder**.
- The **head** of a bin is the last freed block (LIFO), not the lowest in address. T74.24 is
  corrected by T118 fact 3; the address only breaks ties in the `≥ 256` bin.
- The pool is the **6 MiB expHeap at `module+0xad9000`**, not the 26 MiB B region (T118 fact 1). The
  word "ExpHeap" in the prompt is therefore right, but the rule is read in the `fsp-srv` binary,
  not in a generic Horizon implementation.

Two form notes: `llm/resources/ns2jb-port/stage2-placement.cjs` does not exist; the file
is `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`. And
`_FindListByCount` is not a symbol of the JS fork: the name comes from ExpHeap literature, not
from this repository.

**Our "smallest adequate size, then list head" model is therefore correct.** The pressure
of 100 pages must be able to make the hole win. The rule is not what explains the miss.

## 2. Does the fork rely on it correctly?

Yes, and it writes it:

- `EXTENT_PRESSURE_OBJECTS = PAGE_OBJECTS * 100` = 12 800 objects of `0x20` = **100 requests of
  1 page**, therefore exactly one sweep of bins 1..k: not a quantity of memory, a request budget.
- `stage2-reservation-plan.cjs` reasons the rule: "at most one complete temporary page is
  returned below it, which is too small for the three-page target". It is an argument of
  best-fit and split, not of address.
- `consumeShortReservationExtent` holds blockers to prevent coalescence (fact 5), not
  to reorder the bins.
- None of its decisions assumes address order.

It is however **stricter than us**: it refuses a non-canonical heap
(`0x368F40`/`0x36FF60`, `rejectAllocatorInterference`), so its pressure applies to a
structure it knows. We have to work on any input: it is this asymmetry, not the rule, that makes its 100-page figure non-transferable as is.

## 3. The three other possible criteria, and what would distinguish them

| criterion | what it would do with a 3-page request | signature in our logs |
|---|---|---|
| **best-fit, exact bins** (the real one) | takes a 3 block if one exists, otherwise the smallest `≥ 3`; remainder above | no `settled` distinguishes it from the others |
| first-fit on address-sorted list | takes the **lowest** free block `≥ 3` | break threshold set by the hole's address rank, not by volumes |
| buddy in powers of two | takes a 4 block, always leaves 1 page above | a 3 extent does not exist; the page above the slab is systematically free |
| worst-fit / global LIFO without size | takes the largest block, or the most recently freed | the hole (just freed) would be eaten by the first request, without pressure |

The hard point, and it must be said clearly to whoever wrote the prompt: **the requested signature
(`settled` of the brackets) separates none of the four.** A `settled` measures bytes moved,
not the block chosen. A pressure of `N` pages costs `N × 0x1000 + arenas × 0x1C0` under all four
policies. Our logs confirm it: pressure `0x29340`, groups `0x3c400`, edge `0x5e0`, all
exact, and the invariance of the miss over 40 then 100 pages is compatible with the correct rule.

What actually separates them:

- **`charges` / `dose`** only says whether a slab was **carved** or served from a partial slab
  (`dose=page` against `dose=chunks`). It is a class oracle, not an extent oracle.
- **No field of `cmd 1009` reads the bins.** For the expHeap there is only
  `exp_heap_peak_free_size` (index 5); the bins are not exposed.
- **The only address oracle is the readback.** That is why lead E is not an oddity: without it,
  no selection policy is observable.

## 4. The falsifiable prediction

**P1: the cost, already verified.** `N` pages of class 2 pressure must read
`N × 0x1000 + ceil(128N/480) × 0x1C0`. For `N = 40`: `0x28000 + 0x1340 = 0x29340` ✔. This proves
that the requests reached the page heap, not which block they took.

**P2: the threshold, which distinguishes best-fit from first-fit.** Let `F` be the total of free pages in
extents strictly smaller than the hole (6 pages). Under exact best-fit, the hole loses
pages only if `N > F`, and it loses `N − F` of them, **from the bottom**, one page per page of overshoot.
The break is therefore a **threshold** in `N`, not a continuous drift. Under first-fit by address, the
threshold would be the address rank of the hole. Under worst-fit, it would be `N = 0`. Same `settled` in the
three cases: it is the adjacency above P that decides, therefore the readback.

**P3: the A/B at equal constants, the test that costs zero.** In
`examples/probe-solver.mjs`, `buildGapAndPressure` orders
`pressure(40 p.) → groups 0xD0(20 × 3 p.) → edge → P`. The fork, on the other hand, stops at
`hole → pressure → reservation`: it does not have the groups step. But a group requests 3 pages and,
by best-fit, each split 4 → 3+1 or 5 → 3+2 plants a 1 or 2 page remainder **at the head** of the bin
that the edge then consults; a group that bites the hole cuts it into `3+3`. The edge therefore takes a
group remainder instead of the bottom of the hole, and the adjacency breaks without any counter moving.

Pre-registered prediction: reverse the two blocks (groups before pressure), without touching
volumes, sessions or the edge. The bytes moved are identical, so the three `settled` must be
**identical character for character**. If the remainders are the cause, the edge and P take
the bottom of the hole and the slab lands at `P+0x1000`: `readback` goes from `original` to `changed` or
`aliased` on at least one run. If it remains `original` with the same `settled`, the remainders are not
the cause, and the two remaining suspects are the readback (lead E) and the victim slab
not coming from a fresh carve (T116, `f`).

## What changed in the repository

| where | what |
|---|---|
| [`findings/allocator.md`](findings/allocator.md) | `ALLOC-68`: the rule, its addresses, what it corrects, and the impossibility of reading the bins |
| [`findings/placement.md`](findings/placement.md) | `PLACE-29`: the order `pressure → groups → edge` violates the rule; `PLACE-27` corrected in place |
| [`findings/allocator.md`](findings/allocator.md) | `ALLOC-20`: the "parking" of the merged block is refuted by T118 fact 6 (the block is reinserted) |
| [`FINDINGS.md`](FINDINGS.md) | index lines and counters |

Nothing was sent to the console: all of the above is S2 code, fork code and logs already present (`145540`, `145631`).
