# Research file: control the position of a class 51 allocation without emptying the cache

This file is self-contained. A fresh session with the static analysis agent can start from this text
alone. All work is done in the RE notes (outside repository), statically on the analyzed FS module.
No CivSwitchFS project file must be modified.

## The goal

The payload (CivSwitchFS, executed in the game) must place a class 51 object (a 0x5A0 array, the
IVFC cache index of a layer) at a precise heap address: the first page
above a page P it already controls. The allocator serves every class 51 request from its
free chunk cache (~445 chunks over ~19 partial slabs, unknown positions). The slab only
extends when the class has nothing left to serve: it then takes 3 contiguous pages from the buddy,
and since the buddy allocates from the bottom of runs, the position becomes predictable. The payload
therefore reaches its position today by draining the ~445 chunks, one held object per chunk, for a
cost of 3.2 MB of free space on an entry budget of 3.76 MB. It is the only known way,
and the budget makes it fragile: the measured cache depth across boots ranges from 385 to more than
445 chunks.

We are looking for a mechanism that forces the extension of the class 51 slab (or diverts its
distribution) without emptying the inventory. Two internal allocator rules, read in the disassembly
but not yet elucidated, could be gates.

## What is already established (report T127, to read first)

The `RE note T127` report and the RE notes index (entries T127.1 to T127.8) contain the proof of
everything that follows. Sources: the analyzed FS module (outside repository) with the Ghidra
export, the flat binary (`fsp_srv_flat.bin`) and the NSO0 (`main`).

Target: FS S2 (fsp-srv) 23.0.1, module `main` NSO0 sha
`fe1f55c803f22b8a907b9759f963038e1deefdf3e6dba77af7f5399764dfffec`, flat `dedd49fe...`, module-relative offsets (dump base `0x4fb4200000`).

Proven facts:

- The class table is at `0x269a14` (one byte per 16-byte slice), the u16 page descriptors
  at `0x269ad4 + class*4`, the u16 stride at `0x269ad6 + class*4`. 57 usable classes.
- Class 51: aligned requests of `0x560..0x600`, stride `0x600`, 3 pages per slab, 8 chunks
  per slab.
- The allocation path: `FUN_000694c0` (~operator new) → `0xCE70` → `FUN_00115190`
  (~expheap_alloc) → `FUN_00205030` → `FUN_00205860` (~class_dispatch) → `FUN_0020afc0`
  (~slab_alloc).
- The per-class free-list: head at `state+0x878+class*8`, hence `head[51] = module+0xAD9A10`.
  The expheap recursive mutex is `state+0x3C`.
- `FUN_0020afc0` (slab_alloc): skips slabs whose `+0x13 == 3` (mode 3) and those whose
  `+0x14 != 0` (tagged), then serves the first slab whose cursor `+0x28` is valid
  (code at `0x20b010..0x20b094`). A full slab is unlinked on allocation of its last
  chunk (`0x20b2cc/0x20b30c`).
- Extension: empty list or no valid cursor → `FUN_00208980(state, 3)` at `0x20b0f4`:
  3 contiguous pages from the buddy (`FUN_00209180` ~page_bin_select: the smallest non-empty bin of at least 3 pages, LIFO in the bin, split with the allocation at the bottom and the rest above),
  then the fresh slab is inserted AT THE HEAD of the list and its chunk 0 is served
  (`0x20b1c4..0x20b1d8`).
- Free: `FUN_0020ba20` (~slab_free) finds the slab via the page→slab table, pushes the
  chunk in LIFO; if `used` (`+0x10`) drops to 0, unlink, clear the bitmap, and SYNCHRONOUS return of the 3 pages to the buddy through `FUN_00207d10` → `FUN_00209c50` (~page_coalesce).
- The native-page threshold: an aligned request ≥ `0xBF1` bypasses all classes and goes to the
  buddy in pages.

Console measurements (CivSwitchFS, firmware 23.0.1, Civ 7) that bound the problem:

- A content storage open (cmd 200) consumes exactly one class 51 chunk and
  0x1B20 of visible free space. Ten consecutive opens, flat curve, no IVFC reconstruction (the game paid for it at its boot).
- Observed cap: about 10 concurrent storage sessions; closing returns everything, chunks go back to the cache.
- The drain by lights (cmd 2 in domain) holds up to 499 objects per session and remains the only known scalable holder.

## Lead 1: the skip rule, mode 3 and tag

`slab_alloc` skips marked slabs. If a client can mark the partial slabs of class 51, the
allocator ignores them, the class appears empty, and extension pulls a fresh slab inserted at the head. The next class 51 allocation would land on a fresh slab taken from the buddy, without having drained a chunk.

Questions to close:

1. Who writes `+0x13` (the mode field) on a slab header? List all write sites
   of this field in the FS module. What does the value 3 mean, and what is this mode for in the
   allocator design (a special heap, a defragmentation phase, a domain owner)?
2. Who writes `+0x14` (the tag)? Same list. What does the value represent: a counter, an owner, a state?
3. Is there an IPC-reachable path (an fsp-srv command, an operation on an IFileSystem
   domain, a session lifecycle) that puts an existing slab into mode 3 or tags it? If yes, give the exact call sequence and the cost.
4. If such a path exists, check the side effect: what happens to a game allocation on a
   tagged slab (clean failure, deferral to another slab, crash)? The path is exploitable only if the game does not die.
5. Control question: can marking target a single class (51), or does it touch all classes that
   share the mechanism?

Success criterion: a sequence of IPC operations measurable on console, which marks (or
makes ignorable) the partial slabs of class 51, followed by a class 51 allocation that
carves a fresh slab. The console measurement: a free delta of at least 0x3000 (the 3 pages of the
fresh slab) on a single open after marking.

## Lead 2: cursor validity

Extension also triggers when "no cursor is valid", not only when the list is empty. The exact
semantics of cursor `+0x28` decides whether a state exists where the class owns free chunks
but extension still pulls.

Questions to close:

1. Decompile `FUN_0020afc0` in full: how is the chunk chosen? Is the cursor a bump
   pointer advancing through never-allocated chunks, or the head of a freed-chunk stack? The `slab_free` code (FUN_0020ba20): where exactly does the freed chunk go, and does the cursor move back?
2. The validity test: what condition makes `+0x28` invalid? Cursor past the end, exhausted bit field, dedicated marker?
3. The decisive scenario: a slab whose chunks were all allocated at least once then all freed
   (cursor at end of travel, free chunks elsewhere in the slab). Does `slab_alloc` skip it? Does extension trigger while free chunks exist on this slab?
4. If yes: what is the cheapest sequence to bring all partial slabs of class 51 into
   this state? The cost must be counted in operations, not in 445 held objects.
5. If no: say it clearly, with the code that proves it, to close the lead.

Success criterion: either a low-cost reachable state of the class where extension pulls
despite the inventory (with the exact sequence to reach it), or a clean refutation of the scenario.

## Constraints and good practices for the session

- Never modify a CivSwitchFS project file. Reports and artifacts go into
  the RE notes and their index, as for T127.
- The module is already extracted and partly decompiled: start from
  `analyzed FS module (outside repository)` rather than re-extracting.
- Each claim must point to an address or a symbol. A fact without an address is a
  hypothesis.
- Do not guess an IPC wire: read the disassembled handler before writing a packet. A guessed wire has already cost an fsp session on console (rejection 0x25A0B and dead session, see
  ALLOC-25 in the project's `llm/findings/allocator.md`).
- If a lead closes, write it in the report anyway: a clean refutation with the code that proves it is worth as much as a discovery.

## Project context if needed

The project lives in `CivSwitchFS`. The allocator facts measured on console
are in `llm/findings/allocator.md` (ALLOC-22 to ALLOC-25 for caps, cycles and
buddy geometry). The current placement chain and its history are in
`llm/HEAP-SOLVER-PLAN.md` and the logs in `logs/`. None of these readings is necessary for
the two leads above: they only serve to confront a static discovery with existing console measurements.
