# Copy buffer placement model

> **Correction of 2026-12-05.** The value `d` is not a *chunk* offset but a
> *page* offset. Final form: `d = N·0x1000 + k·0x600 − c·0x330`, with `N` contiguous
> free pages **below** the array slab, `k` the array chunk and `c` that of the buffer.
> Both measurements force `k = 0` and `c = 4`. See
> [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md): it also corrects the role of
> the group of 59 (3-page zone **refuted** by ALLOC-09/PLACE-33, which carves no page,
> not a chunk hole), the reading of `c5` (chunk bytes,
> not two heaps) and replaces the aim ladder with a **dose of guards**.
>
> **Addendum of 2026-12-14.** `c = 4` is the hot state; the first attempt of a run is cold:
> `c = 2`, aim `0x9A0` (WAVE-30, PLACE-31); the family of safe aims is
> `0x340/0x670/0x940/0x9A0/0xC70/0xCD0/0xF40/0xFA0` (PLACE-31); `Z` varies from one boot to another,
> sweep on each attempt (PLACE-33); the group of 59 never carves a page (ALLOC-09/PLACE-33).

State as of 2026-12-03, after reports `T64`, `T65` and `T66` from the RE notes (outside the repository)
and the aggregation of the 4651 `WAVE STATE` lines from `logs/`. This document replaces
the hypothesis "the hole of 59 chunks is a block of pages that the buffer consumes" as drawn in
`archives/HEAP-LAYOUT.md` and `WAVE-MECHANICS.md`. It changes nothing in the code.

Statuses used: **measured** (console, existing corpus), **derived**
(arithmetic on a measurement), **S1 proxy** (read in `01_FS.kip1` Switch 1,
transferability to Switch 2 not proven), **hypothesis**, **refuted**.

---

## What is measured

| Measurement | Value | Source |
|---|---|---|
| marker `d` | `0x2340`, byte-stable, ~85% alias | `logs/` corpus |
| aim ladder, 13 values around `0x2340` | a single hit | `archives/HEAP-LAYOUT.md` |
| `c3` at creation of the group of 59 (`h-b`) | `0x0` across **4646 / 4651** waves | aggregation |
| `c3` in the release → end window (`a-p`) | `0x0` across **4473 / 4651** waves | aggregation |
| observed steps of `c3` | only multiples of `0x4000` | aggregation |
| `c5` at group creation | `-0x2FF0` exact | `HEAP-SOLVER-PLAN.md` D3 |
| `c5` in the window | `-0x4690` accepted against `-0x690` rejected | `archives/HEAP-ADAPTIVITY.md` |
| actual send order | fragments `350` to `650` µs, release `1700` µs | `config.mjs` |

Immediate consequences, before any theory:

1. The group of 59 **never carves a slab**. Class `0xD0` always
   has a reservoir of free chunks, so the release returns chunks to the
   class free-list, not pages to the page heap.
2. `c3` does not move within a wave's window in 96% of the corpus.
3. `c3` is quantized to `0x4000`. A carve of one to three pages is smaller
   than one step: its flatness does **not** prove that no page was carved,
   it proves that no 16 KiB event occurred.

Point 3 is the reason this counter can neither confirm nor
refute the geometry that follows on its own.

---

## The arithmetic identity

The copy buffer is the normalizer's `0x301` request, hence
class `0x330` (S1 proxy). The descriptor array is the `0x5A0` request, hence
class `0x600` (S1 proxy). Let `P` be the page base of the buffer slab, `c`
the chunk offset in that slab, `S` the base of the array slab and `j` its
chunk index:

```
d = S + 0x600*j - (P + c) = 0x2340
```

`c` equals `n * 0x330` and `S - P` equals `k * 0x1000`. Enumerating `n` over the
possible chunks of a one-page slab (0 to 4) then of two pages (5 to 9), a
single combination satisfies the equation:

| Slab `0x330` | `c` | `n` | Required sum | Solution |
|---|---|---|---|---|
| 1 page | `0xCC0` | 4 | `0x3000` | `k=3`, `j=0` |
| 1 page | any other | 0 to 3 | `0x2340` to `0x2CD0` | none |
| 2 pages | `0x1CB0` | 9 | `0x3FF0` | none |
| 2 pages | any other | 5 to 8 | `0x3300` to `0x3CC0` | none |

The only solution is therefore:

```
buffer = 5th chunk (offset 0xCC0) of a one-page slab
array  = chunk 0 of a slab whose base is P + 0x3000
```

Cascading consequences:

- the `0x330` slab is **one page and five chunks**, which confirms the reading
  of `T64` and refutes the "2 pages" of `T55`;
- the buffer is **the last chunk** of its slab, so **four `0x330` chunks
  are live** when the normalizer allocates;
- the array starts exactly three pages above the buffer's page base,
  so the array chunk is chunk 0 of its slab.

This last point is the most constraining: the array position is not
free, it is fixed to chunk 0. Any reading that places the array on
another chunk produces no solution.

---

## What remains open

The arithmetic forces the **count** (four live chunks), not the **holder**
of those chunks. Three stories remain compatible:

| Story | Who holds the 4 chunks | What it requires |
|---|---|---|
| **H1** | the two guards, two `0x301` paths each, still in flight during the copy | a service that processes several handlers at once |
| **H2** | four persistent buffers, for example the four path pieces of `cmd 1002` | that the pieces survive until the trigger |
| **H3** | a mix: two guards and two residues from a previous wave | a stable state between waves |

Removing W10 partially settles it: it removes two chunks in H1 (and
only two), which must shift `d` by `2 * 0x330 = 0x660`, hence move
the aim from `0x2340` to `0x29A0`. Under H2 removing W10 does not change the
count, and `0x2340` must keep hitting. Under H3 the shift is one step,
so the aim would be `0x2670`.

### The experiment was done, and it failed (2026-12-03)

The "guard-count" arm replaced the W10 rename pair with a
single-path `cmd 7` (one buffer instead of two if the normalizer allocates
per path) and aimed at `0x2670`, the H3 prediction. `logs/20261203-110645-254Z.log`:
the seven steps are accepted on the first wave, the readback is
`original · miss=total · slots=9/9 intact`, and the process dies during
the cleanup that follows. So `d ≠ 0x2670`.

What that leaves: either `cmd 7` allocates one buffer per *request* and not per
path, so the count did not move and `d` remains `0x2340` (the header then falls at
`ALIAS_OFFSET + 0x330`, invisible to the readback which only reads 16 bytes
per block); or the geometry moved by something other than `0x330`,
since changing the command also changes duration and intermediate allocations.
Neither reading saves the prediction.

Consequence: **the model is no longer predictive**. It explains `d = 0x2340`, the
ladder failures and the sensitivity to composition, but it no longer allows
computing an aim, because the three test paths are closed: `0x29A0`
is out of the payload's range, `0x2670` crashes the process, and the
readable counters are quantized to `0x4000`. Do not reopen this work without
a new observable.

---

## What is refuted

- **"The group of 59 carves a new slab on every wave"**, and the
  precondition I had drawn from it (`c3 +3p` at creation): refuted by
  `h-b = 0x0` on 4646 waves out of 4651. Such a guard would reject everything.
- **"The hole is a block of pages that the release returns to the page heap"**:
  no trace of `-3p` in the window, and `c3` does not move.
- **"The hole supplies the page of the copy buffer"**: not established, and
  the corpus does not support it at `c3`'s granularity.
- **"The `0x330` slab is two pages"** (`T55`): no arithmetic solution,
  whatever the array position.
- **"The array is stuck to the end of the pin"**: this sentence from `FINDINGS`
  (2026-12-02) came from `0x2340 = 0x1B30 + 0x810`, arithmetic that
  `FINDINGS` itself corrected on 2026-12-03. The position of the pin is not
  derived.
- **"`fsp-srv` is single-threaded and processes its queue in order"**: see
  below.

---

## The single-thread contradiction

`HOW_IT_WORKS.md` and `WAVE-MECHANICS.md` claimed that `fsp-srv` is
single-threaded. Three facts in the repository say the opposite:

- `FINDINGS` describes the allocator under a global lock (`DAT_7100fd2b90`),
  the slot table under a lock and reference counters in
  `ldaxr/stlxr`. Locks are only useful if there is concurrency.
- `FINDINGS` explicitly says that BC saves allow overlap and that
  `DirectorySaveDataFileSystem` refuses it because `m_accessor_mutex`
  serializes. That is a statement about service-side parallelism.
- The `trigger delay = 0 µs` arm aliases 3 times out of 3, and the `2000 µs`
  arm is rejected 5 waves out of 5 by `no-abort`. If the server processed
  requests strictly in arrival order, a trigger sent
  immediately after the release would have no reason to work
  better than a late trigger.

If the service is concurrent, H1 becomes the natural reading, the
`shape` gate is no longer a window proxy but the mechanism, and arrival order,
the only thing the payload controls, no longer determines execution order.

This is the hypothesis most consistent with the forced count of four chunks,
but it is not proven: the S1 proxy does not give the thread model of
`fsp-srv`, and the Switch 2 FS KIP remains out of reach.

---

## Why the aim test is closed

Two constraints combine and make the count untestable by an aim change,
which is a conclusion in itself.

**Range.** `PAYLOAD_BYTES = 0x2800`, that is five pieces of `0x800`, and
`configurePayload` requires `markerOffset + 18 + 1 <= 0x2800`. The largest possible aim
is `0x27ED`. A two-chunk shift predicts `0x29A0`, out of range: the attempt would be rejected
as `marker-out-of-range` without measuring anything.

**Safety rule.** An aim must land on a descriptor head
(multiple of `0x90` from the array), before the array, or after it. A chunk
shift is `0x330`, and `0x330 / 0x90 = 5.67`: if the shift is real, the
header lands exactly on the array and all is well; if the shift is not
real, it lands **inside** the array, at 0x60 bytes into slot 5 according
to the `T59` layout (`+0x00` offset, `+0x08` size, `+0x10` flags, `+0x20`
block pointer, `+0x30` key tail). The area touched would be the tail, not
a pointer, but the layout of that tail is not proven on S2, and
the comment in `MARKER_OFFSET_SCHEDULE` explicitly forbids this case.

Consequence: the only reachable aim that corresponds to a chunk shift
is `0x2670` (one chunk less, hence three live chunks), and it is
safe only if the model is true. It is a one-way bet, not a measurement.

## The three options, and what they cost

| Option | What it gives | Cost and risk |
|---|---|---|
| Do nothing | The model remains a working hypothesis, used as a diagnostic and not as a gate | None. But nothing confirms the count |
| Test `0x2670` without W10 | If it hits: three live chunks, W10 supplies only one. If it misses: the shift is not one chunk | One to two attempts. If the model is wrong, writing 18 bytes into the tail of slot 5 |
| Extend the payload to six pieces | Makes `0x29A0` reachable | Avoid: reassembly goes from 3 to 4 pages, which shifts the geometry we are trying to measure |

The second option is the only one that brings new information without
touching the geometry. The bet is asymmetric: if right, it costs nothing
more than a normal wave; if wrong, it writes 18 bytes into an area that `T59`
describes as a key tail, so without a pointer.

## What must not be done

No attempt whose only purpose would be to produce an `original`: a miss
writes seven copy waves alongside and its readback is almost silent
(`miss=total` is compatible with about ten explanations). The known-aim
control, however, is already paid for: the arm without W10 produced 10 failures out of
10 at `0x2340`.

---

## What this document does not claim

The holder of the four chunks is not identified, only the count constraint
is derived. The causal role of the release in placement is not
established: the release is necessary (0/10 without W10), but its measured effect is
a return of `0xD0` chunks, not pages. Finally, everything coming from
disassembly is S1 proxy, and the `0x5A0` class of the array is known
only from `T59`.
