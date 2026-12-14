# Five openings, one prompt each

> **Archived on 2026-12-14.** The five questions (A to E) are handled in this document and their conclusions live in the findings (PLACE-28, PLACE-30).

State as of 2026-12-10 23:59: seven `geometry=proven` with `readback=original`. The fork's
setup is ported and exact to the chunk (hole, edge, 100 pages of pressure, pin, release, guards), so
this is no longer a tuning problem. Each prompt is self-contained: paste it as is to an agent that has
access to the repository, the fork in `llm/resources/ns2jb-*` and the analysis report in `llm/`.

**State of the answers (2026-12-10).** D answered below, in plain text under the preserved prompt; E
already was ([`ALIAS-40`](../findings/alias.md)); A, B and C open. An answer is read against its
prompt: that is where false premises show (D carried two, marked in place).

---

## A. The extent selection rule

**Handled on 2026-12-10** → the full answer (rule, alternative criteria, falsifiable prediction)
is in [`LEAD-A-ANSWER.md`](../LEAD-A-ANSWER.md); the canonical facts are `ALLOC-68`
([`findings/allocator.md`](../findings/allocator.md)) and `PLACE-29` ([`findings/placement.md`](../findings/placement.md)).

> Context: I am working on `CivSwitchFS`, a JS payload that targets FS privilege
> escalation on Switch 2. It runs in the CivSwitch loader (GameFace XSS exploit, V8). We
> are porting a technique from `llm/resources/ns2jb-port/` (read-only): build a hole in the
> kernel heap via a burst of `cmd 400` objects of 0x20 bytes, close it, hold pressure
> (`cmd 2`, 128 objects per page), then carve a page P and let a 3-page slab land
> just above it. We observe seven times `geometry=proven` (all premises measured) and
> `readback=original` (the copy does not reach the target).
>
> Question: what is the exact extent selection rule of Horizon's `ExpHeap` for a page
> allocation on this build, and does the fork rely on it correctly? Our model is
> "smallest adequate size, then list head", that is, size dominates and
> 100-page pressure must make the hole win. If it were *first-fit from the head* (order
> dominates, not size), pressure could not fix anything and our whole reasoning would be
> wrong.
>
> Where to look: the comments and code of
> `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`
> around extent selection (`_FindListByCount`, free list insertion/removal), the
> port's findings on the allocator, `llm/RAPPORT-ALLOCATEUR*.md` and `llm/findings/allocator.md`
> for our build 23.0.1.
>
> Return: the rule in one sentence with the quote that establishes it, the three other possible criteria
> and what would distinguish them in our logs (`settled` of brackets, `charges` of shots), and a
> falsifiable prediction: if the rule is X, a pressure of N pages must produce such `settled`.

---

## B. The actual size of the class 51 slab

**Resolved on 2026-12-10: 3 pages, `0x600`, 8 chunks. The 10-chunk premise is false, and
`c = 4` / `aim = 0x340` do not depend on that count.**

- Module table, load base `0x4fb42000000`: 4-byte record per class,
  `u16` pages at `0x269ad4 + 4c`, `u16` stride at `0x269ad6 + 4c`. Class 51 → `3`, `0x600`
  (`fsp_srv_flat.bin`, same addresses as `ALLOC-19` and `T129.12`).
- Chunks = `pages << 12 / stride` = `0x3000 / 0x600` = **8**, with no rounding or reserve.
- The lead "comment on `recycleVictimChunk` in the fork" is dead: no
  `stage2-placement.cjs` and no `recycl*` under `llm/resources/`. Only the so1anum fork has an
  `engine/switch2/memory/stage2-placement.cjs`, and it models neither classes nor slabs. The only
  possible source is therefore the module table, which never says 10.
- Console proof: `logs/20261207-101711-448Z.log`, a slab read in full shows chunk 7 alive
  in the free chain `1 -> 6 -> 7 -> 5 -> 4 -> 3 -> 2`, so 8 chunks (0 to 7) and not 10.
- The `0..9` enumeration in the paper comes from [`HEAP-PLACEMENT-MODEL.md`](../HEAP-PLACEMENT-MODEL.md),
  which does it for class `0x330` under the "2-page slab" hypothesis, a hypothesis refuted
  in the same document. It never applied to class 51.
- `c = 4` is the index of the trigger buffer in its **class 42 slab** (1 page, 5 chunks of
  `0x330`), not in the victim's: `aim = 0x1000 - 4 * 0x330 = 0x340`. The target is the
  base of the class 51 slab at `P + 0x1000`, its chunk 0. With 8 or 10 chunks of `0x600`, the aim is `0x340` and
  the wave writes `[0, 0x352)` of chunk 0, margin `0x2AE`.
- What the count of 8 actually fixes: 8 arrays fill one slab (the 9th carves a new one),
  so `f = 0..7` in the auxiliary sweep and `f = 8` returns the pages to the buddy.

> Context: in `CivSwitchFS`, the victim of an LIFO recycling is the class 51 slot of a
> `cmd 2` object (0x1200). Our model (session paper) says: class 51 =
> **3-page** slab, **10 chunks of 0x600**. But 10 × 0x600 = 0x3C00 > 0x3000: that does not fit.
> 8 chunks of 0x600 fill exactly 3 pages. Our whole shot depends on this detail: the aim is
> `0x340` with `c = 4` (the 4th chunk of the slot), so if the slab does not have the assumed number of chunks,
> `c = 4` and `aim = 0x340` no longer designate the same byte.
>
> Question: what is the exact tuple (slab size, chunk size, number of chunks) for the
> class of the victim's |0x4B slot? And what do `aim = 0x340`, `c = 4` do in this geometry?
>
> Where to look: the `ExpHeap` class table (analysis report, `llm/findings/allocator.md`),
> the comment on `recycleVictimChunk` in
> `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`, and
> our `examples/probe-solver.mjs` (`TRIGGER_AIM`, `LIGHT_CMD`, `EXPECTED_PAGE_BYTES`).
>
> Return: the exact geometry with its source, the aim calculation in this geometry, and the
> verdict: do `c = 4` / `aim = 0x340` fall in the slot chunk, yes or no.

---

## C. What "chunk 0" designates: closed on 2026-12-10, verdict "not in the fork, two meanings on our side"

> Short answer, before the prompt kept for the record: `recycleVictimChunk` does not exist in
> any fork (`grep -rn recycleVictimChunk llm/resources/`: zero results), nor does "chunk
> 0"; the quoted sentence is our own log (`probe-solver.mjs:5164`), produced by `nameVictim`.
> The fork places its victim via a manufactured hole; it recycles nothing. On our side, "chunk 0" has two
> origins: decoding names the chunk by its address (bottom of the slab, stride `0x600`,
> `fs-heap.mjs:14-16`), recycling takes the head of the LIFO, the chunk the close just
> pushed, without an index. Both coincide because the boundary is the open that
> `classifyTargetCost` reads as `front`, hence the one that carved a fresh slab whose cursor starts at
> chunk 0. The targeted byte, however, is indeed the first byte of chunk 0 of class 51: `TRIGGER_AIM`
> (`0x340`) starts from chunk 4 of the guards page (`0xCC0`) and lands at `P + 0x1000`, whereas
> chunk 4 of the target slab would be at `P + 0x2800`; `c = 4` names the source in stride `0x330`. The
> detail, the three facts that frame the breaking case and the decisive experiment are in
> [`PLACE-30`](../findings/placement.md).

> Context: `CivSwitchFS` recycles a victim by reopening its slot, and notes
> "the boundary's chunk 0 at P+0x1000 is hers". We infer that the victim's slab occupies the
> page above P. But "chunk 0" can mean two things: the first chunk by **address**
> (bottom of the slab) or the first **allocated** (often the top, on a LIFO list).
>
> Question: in the fork, what exactly does "chunk 0" designate in `recycleVictimChunk` and in its
> log line? Is it the same byte as the one our payload designates with `c = 4`?
>
> Where to look: `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`,
> `FINDINGS.md` and `PORT-HANDOFF.md` of the port, then our `examples/probe-solver.mjs` (`judgeAdjacency`,
> `TRIGGER_AIM`, the comment on `recycleVictimChunk`).
>
> Return: the fork's definition with its quote, the comparison with ours, and whether the two
> designate the same slab byte, with the address calculation in both conventions.

---

## D. The composition of pin P: answered on 2026-12-10

**Verdict: the fork's pin is ours, and `P + 0x1000` means the same thing on both sides.**
Full detail in [`PLACE-28`](../findings/placement.md).

**1. Exact composition.**

| | fork | us |
|---|---|---|
| command | `cmd 400` (`stage2-placement.cjs:586`) | `DEVICE_OPEN_CMD = 400` |
| object size | 0x20 | `OBJECT_BYTES = 0x20` |
| number of objects | 128 (`class2ObjectsPerPage` = `stage2Reservation.PAGE_OBJECTS`) | `PAGE_OBJECTS = 128` |
| pages covered | 1 (0x1000), rejected otherwise by `check(beforeFree - heldFree === 0x1000)` | 1 (0x1000), read at the bracket (`settled=0x1000 page`) |

Neither implementation allows a pin of another size: the fork crashes on a delta other than 0x1000,
and our bracket rejects any other reading.

**2. What `0x3530` represents.** It is `pinAllocationBytes = 13616`
(`probe-reserved-gap.cjs:46`), a **misleading name**: its four uses bear on `cmd 200`
(`stage2-placement.cjs:937`, `:1009`, `:1032`, all multiplied by `targetPrimerHeavy` just
after `openDomainObjects(root, 200, …)`), and line 794 passes it to saturation under the name
`heavyBytes`, opposite `lightBytes` = `dataFilesystemAllocationBytes` = `0x1DA0` (the `cmd 2`).
`0x3530 = 3 × 0x1000 + 0x530`, so **3.32 pages**. The prompt's "6.6 pages" divides by `0x800`
(13616 / 2048 = 6.65). Annex §9 of [`NS2JB-DETERMINISTIC-ANALYSIS.md`](../NS2JB-DETERMINISTIC-ANALYSIS.md)
already wrote it: "cost of a `cmd 200`".

**3. The `P + 0x1000` anchoring: identical, not shifted.** In the fork, the page the wave releases
is that of **its 128 reservation objects**, never the pin's: the release is installed by
`installReservationReleaseRequests(objects)` (`stage2-placement.cjs:474`), and on the resident VM
path `prepareReleasePatches` copies the handles of `synchronizerBase` and `deviceBase`
(`stage2-reservation-plan.cjs`). `state.group.anchors` is only closed with the owning session
(`closeGroup`). In addition, the pin is opened **after** `openPersistentTargets`
(`probe-reserved-gap.cjs:851` then `:855`), so it lands above the span and not in P, which is
full (1 permanent + 127 children). In the fork too the pin holds a second page:

```text
fork   [fence] [P: 128 reservation objects] [span 15 targets × 0x600] [pin 128 objects]
                 ↑ freed before the guards         ↑ held, never freed
ours   [edge]  [P: 1 permanent + 127 children] [victim slab 3 pages] [pin 128 objects]
                 ↑ closed by the wave (pageBlock) ↑ held, never freed
```

**4. What remains unproven.** The address of the pin page is read by nobody on either side:
only the 0x1000 expense is verified. Do not write "the pin is at `P + 0x4000`".
**Falsifiable prediction**: removing the pin step from the early chain must change neither `charges`,
nor `dose`, nor `readback`. If anything moves, this answer is false.

**5. Consequence for the other leads.** The pin leaves the suspect list. The remaining link
is the second adjacency premise (is the victim slab really the page above P:
PLACE-24) or the readback measurement (lead E).

**6. Reference errors in the original prompt**, corrected in the file: the searched file lives
under `llm/resources/ns2jb-so1anum/engine/switch2/memory/`, not under `ns2jb-port/`; `CARVE_OBJECTS`
does not exist in `examples/probe-solver.mjs` (the names are `PAGE_OBJECTS`, `OBJECT_BYTES`);
`BRIDGE-CONTRACT.md` speaks neither of reservation nor of pin, its "pin" is the
`OpenStorage`/`Read` race of the original exploit, another object.

*The original prompt follows, kept for the record. Its two false premises are marked in
place.*

> Context: in `CivSwitchFS`, P is the reservation page: we open 128
> `cmd 400` objects of 0x20 bytes, which is exactly one page (0x1000), and we wait for the
> victim slab to land at `P + 0x1000`. In the fork, `pinAllocationBytes = 0x3530`,
> ~~that is 6.6 pages~~ FALSE, see §2: 3.32 pages. ~~If its pin is not made of 0x20 objects~~
> FALSE, see §1: 128 objects of 0x20, like ours; ~~then its anchor `P + 0x1000` does not designate
> "the page just above the pin" but something else, and our stacking is shifted~~; it is
> the same page on both sides, see §3.
>
> Question: in the fork, what exactly is its pin made of (command, size, number of objects,
> pages covered), and what does its `0x3530` represent? Does `P + 0x1000` on its side mean the
> same thing as on ours?
>
> Where to look: `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-placement.cjs`
> (`pinReservationOwner`, `installReservationReleaseRequests`),
> `.../memory/probe-reserved-gap.cjs:46` (declaration of `pinAllocationBytes`), and our
> `examples/probe-solver.mjs` (`PAGE_OBJECTS`, `OBJECT_BYTES`, the bracket pin).
>
> Return: the exact decomposition of 0x3530, its page coverage, and the verdict on the
> `P + 0x1000` anchoring: identical, shifted by a known number of pages, or unrelated.

---

## E. What the readback really measures

> **Explored on 2026-12-10**: verdict in [`ALIAS-40`](../findings/alias.md). The readback reads two slices
> of content (offset 0 and `0x1400000`) of the content storage, without hashing; it has already said `aliased` 431 times,
> so the 24 `original` are a write miss, not a blind instrument. Two fixes remain to do
> (prime the buffers, read more than one slot).

> Context: in `CivSwitchFS`, the copy is triggered by a kernel trigger that
> writes 0x13 bytes into the targeted zone, then `measureStorageReadback` rereads a storage and
> `classifyReadback` returns `original`, `changed` or `aliased`. Over 24 runs, the line is identical
> character for character: `reply=0x2eec02 readback=original hit=-1 changed=0/1
> control=5000000000000000d046552801000000 alias=61df639c95ac6da473d636d2c17b888d`. A constant
> verdict over 24 different heaps is suspect: either the readback reads a fixed pattern and can only
> say `original`, or the copy never touches the target.
>
> Question: what does `measureStorageReadback` read exactly: a file whose buffer is supposed to be
> the targeted chunk, or a buffer of ours? What are `control` and `alias` worth (hashes of what), and
> why are they identical over 24 boots?
>
> Where to look: `examples/probe-solver.mjs` (`measureStorageReadback`, `classifyReadback`,
> `readbackEntries`, `readbackBufs`, `candidate`, `readbackHandles`), and the logs
> `logs/*.log` for the verdict distribution (`grep "Triggering the copy" logs/*.log`).
>
> Return: the exact readback chain (handle, IPC command, offsets read), the nature of the two
> hashes, and the verdict: can the readback distinguish a hit from a miss, yes or no, with
> the experiment that would prove it.
