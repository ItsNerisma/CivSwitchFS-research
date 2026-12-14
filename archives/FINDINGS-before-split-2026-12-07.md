# Critical findings (native process chain)

Hardware facts that change how to work. No session summaries. An entry stays here only if the next agent must know it to not waste time or break the console.

## The class state is at `moduleBase+0xad9000`, not `DAT_011e13b0`: the confusion killed a console (2026-12-07)

`logs/20261207-103152-540Z.log`: the ORACLE probe dies silently right after its verdict line, without a catchable error; the abort happens in the FS process, V8 sees nothing. Same boot as the 11:17 run (identical array `0x5684f6a000`): the absence of a reboot is **not** the cause, the 9 slab reads through the endpoint all succeeded on this boot seconds before. The cause is the read at `moduleBase+0x11e1DC0`, derived from a wrong state offset.

- **T109 (fact S2) settles the location**: the class state is the 6 MiB pool at image offset `0xad9000` (`FUN_002052e0(&DAT_002ba130, 0xad9000, 0x600000, 0)`), slab lists at `state+0x878+class*8`, expHeap wrapper at `0x10d9008`. **`DAT_011e13b0` is another subsystem**: the manager of region B of 26 MiB (`FUN_00183a40(&DAT_011e13b0, …, 0x1a00000, 0x1000, 0xb)`).
- **Crash mechanism**: `.bss` extends at least to `0x11fe800`, so the first read (wrong offset) was mapped; it read a field of the region B manager, not a list head. The spurious value passed the shape guard (canonical, aligned, under 64 MiB), and the read of the "node" at that address went out of the mapping: abort. A shape guard does not prove mapping.
- **Rule for every follow-up that reads FS memory**: bound every read to the pool bracket `[moduleBase+0xad9000, +0x600000)`, verified **without any read** before touching anything (`moduleBase = rootVptr − 0x2b5400`, a unique vtable triplet in the image). The hovered chunk must live in that bracket, otherwise a logged refusal. This is what `examples/heap-oracle.mjs` does (anchor line logged before any read, experiment first, allocator last); refusals cost one line, never the console again.

## Class 51 saturation carves well, but `c5` does not see it: global pool, 4 arrays/storage, time-based 18/19 transition (2026-12-06, RE T109)

Three T1 runs, from smallest to largest:

- `logs/20261206-164941-682Z.log`: 6 roots, 4 `cmd 2` + 35 `cmd 200` held, 7 primers, 15 targets. `front=0`, 15/15 `delta=0x1A40 cached`, 57 live heavy objects.
- `logs/20261206-165117-784Z.log`: 10 roots, 45 targets. `front=0`, 45/45 `cached`: 18×`0x1A40`, 1×`0x1AE0`, 26×`0x1B20`, 87 live heavy objects.
- `logs/20261206-165215-558Z.log`: 14 roots, 90 targets. `front=0`, 90/90 `cached`: same pattern, 18×`0x1A40`, 1×`0x1AE0`, 71×`0x1B20`, 132 live heavy objects.

But the RE of the FS module (T109 report, `RE note T109`, claims T109.1-T109.8) settles it: **the `c5` counter cannot see a slab carve**, and the targets were probably already forcing slabs.

- **Class 51 confirmed**: `0x269a14[0x5A] = 51`, stride `0x600`, 3 pages/slab, 8 chunks. `FUN_0x1bc1d0 (~AllocCacheArray)` and `FUN_0x1c0820 (~BuildStorageLayers)`. A `cmd 200` allocates **four arrays** (one per layer, 5 layers), not one.
- **Global pool**: a single 6 MiB expHeap at `0xad9000`; free-list per global class, not per domain or session. The 14 roots pull from the same bin.
- **`c5` is a chunk counter, not a slab counter**: `FUN_0x115190 (~AccountedNew)` subtracts `FUN_0x2051a0 (~ChunkCost)` from the pointer's page; the buddy carve (`FUN_0x20afc0 (~ClassAlloc)` → `FUN_0x208980`) does not touch `c5`. A fresh slab adds nothing to `c5`: `front`/`cached` is a **false negative**. The 132 targets force ≥62 slabs (186 pages), so saturation was probably already working.
- **The 18/19 transition is time-based**: +645/+643 ms after T1 start, +443/+442 ms after the first normalization, independent of the per-target cadence (7.20/6.89/6.54 ms); the 6/15 run stops at +540 ms and does not see it (negative control). The jump is a composition of small chunks (`0x240/0x2E0/0x320/0x330`), not a page.
- **The production candidate is page-backed because its layer 0 array is at chunk 0 of its slab** (`k=0`), not because the pool would be separate. Neither the domain wrapper nor the session changes the allocator.
- **Next test**: a `0x1670` readback (4 guards) after saturation + 1-2 targets should alias if `k=0`. Otherwise, the question is `m=1` (the target span above P), not saturation. Confirm H1 (time-based mode) with a 200 ms sleep before the loop or a 4+10/4+70 pre-phase; the post-switch cost is `0x1B20/0x1B30`.

## T2: opening 6 neighbors before the wave breaks the production alias (2026-12-06)

`T2_READBACK_NEIGHBORS = 6` opens six `cmd 200` after the candidate, before the hole and the wave (`logs/20261206-171023-231Z.log`). The six opens succeed (`opened 6/6`), the candidate still costs `+0x1b30`, the pin 6960, the 7 copy steps succeed, but the alias readback is `original` at every rung: 0x670 (attempts 1-2), 0x1670 (3-4), 0x2670 (5), `miss=total`. The `T2 NEIGHBOR` lines never print: the memory search is skipped when the alias is `original`. Attempt 5 moves the canary (`readfail=5`): hard reboot before the next run.

- **The 6 neighbors (24 class 51 arrays) are not free**: production aliased 4/4 at 0x1670 without them. Opening them before the wave moves the candidate span and the ladder no longer bites.
- T2 therefore does not prove `k=0`: first find an alias again. Next try: 2-3 neighbors, or open them after the pin and before the candidate, or keep the production order and read the neighbors after the alias (the current discovery).
- Neighbor readback is placed after `Memory search is ready`; it does not run on an `original` readback. A future T2 must either hit the alias, or read the neighbors before the decision to skip discovery.

## The guard wave reads 0xCC0, and the fork's gap does not work without its commit (2026-12-06)

`logs/20261206-125455-433Z.log`, plus `125445` and `125427`: three runs out of three with `dip=0xcc0 dose=two gate=open`. The fourth (`125326`) read `0x660` before the start marker was added. The deltas of steps 1 to 6 are byte-identical from one run to the next, including the wave: `close=0x0 kick=0x1000`, then `dip=0xCC0` over the guard window.

- **Two renames of `0x301` held together do weigh `0xCC0` on the `c5` counter**, i.e. four class 42 chunks. This is the first direct measurement of the full dose; the dose probe had never seen it because it read after the requests ended.
- **The fork's 150/300 µs gap does nothing without the commit.** A rename of a missing path replies in under 100 µs: at 400 µs both handlers have already returned (`live=0/2`).
- **The pin and priority order guarantee send order, not the dose.** On one core, one priority per role (`priority + index`, as in production) lets guard1 leave once guard0 is blocked in its `send`: the server then serves them one after the other. Measurements over six runs per setting: staggered priorities and 0 µs gap, `0x660` 3/3; staggered priorities and 50 µs, `0x990` 4/6; equal priorities and 50 µs, `0xCC0` 5/6. The dose needs simultaneous arrivals, not an order: `WAVE_ORDERED_PRIORITIES = false` is the measured setting.
- **A completion byte is not enough as a witness.** Unset does not distinguish "not sent yet" from "in flight", hence `live=2/2` at 20 µs while the second guard starts at 50 µs. A start byte is needed before each `send`, otherwise the gate opens on a false positive.
- **The kick must precede the baseline read.** Closing the 128 chunks returns nothing and it is the next allocation that returns `+0x1000`; measured within the window, this refund cancels the dose.
- **The decision gadgets exist in our own SDK.** The fork publishes the bytes of each function (`engine/switch2/app/thread-code.json`) and the same compiler emitted them in ours: `equal64` at `0x7ebdc`, `memoryEqual64` at `0x20ae50`, `memoryEqualValue64` at `0x7f18c`, `addMemory64` at `0x37bd64`, `memoryZero64` at `0x313e5c` (all relative to `sdk_base`, verified in the local SDK analysis (outside the repository) and each on a function boundary). The fork's `memcpy`, however, is not in our SDK at the same location and its pattern does not exist: the two SDKs are not identical, so we verify by pattern and never copy an offset.
- **A pattern found in the NSO is shifted by `0x100`.** The file carries a `0x100` byte header before its first segment, so a pattern at file offset `F` is found at `sdk_base + F - 0x100` once mapped. Searching in the file and using `F` as is falls on another function, without raising anything: the runtime byte verification showed it, on all four gadgets at once. `sdk_base` itself is found by `memcpy_addr - 0x5224E0`, so the offsets in this file are all relative to the mapped text.
- **A worker does not branch, but it chains.** `frameResultDest` gives the address where step i writes its result, and `frameArgSlot` that of an argument of step j: redirecting the first to the second makes the result the next argument. Every decision is built this way, without comparison or jump, exactly as the fork does with `{workerResult, bits}`.
- **The commit turns the dose into a state.** With the fork commit (64 dirty blocks, `cmd 10` in the window, 2 ms lead), `logs/20261206-133027-523Z.log` gives `live=2,2,2,2` and `guards=0/0`: both handlers are still parked when the reader finishes at 1.4 ms. Without it, the same wave read `live=2,2,2,0` and the handlers had returned before 200 µs.
- **It does pollute the counter reading, however.** The same wave reads `first=0xD90` and `second=0x16B0`: the flush of the 64 blocks returns memory within the window, so the dip is no longer `0xCC0` and the band classification falls into `unexpected`. The fork reads its two `cmd 1009` from the trigger worker and compares to `0xCC0` plus transients; this is the shape the probe must take if the gate is to stay readable.
- **The fork's `0x340` aim does not alias on our heap** (`readback=original`, trigger `0x2eec02`). The fork does describe a long path: `pathPacket(7, ..., payload.length)` where `payload = 0x340 + tail + 1`, i.e. `0x359`. Its copy is therefore not in the guard class (`0x303`), and the "fifth chunk of P" reading does not hold. The law validated in production remains `d = N·0x1000 + k·0x600 − c·0x330` (hits measured at `0x2340` and `0x1340`), not the subtraction `0x1000 − 4 × 0x330`.
- **The commit lead is the setting that decides the dose.** With the fork's 2 ms, the commit finishes before the guards arrive and the dose falls back to two chunks (`0x660`): our commits last much less time than theirs. At 200 µs, as the guard-dose probe had found, both guards remain parked (`guards=0/0`) and the dose is four chunks.
- **Commit geometry, measured.** With the fork's 64 blocks (1 byte per 16 KiB block, 8 in the ordinary phase and 56 in the wave), `cmd 10` lasts **14.6 ms** measured with `cmd 1009` in 200 µs slices (`MEASURE_COMMIT`, log `20261206-135535-047Z`). The other two patterns tried do not hold: 448 blocks written all in the ordinary phase (the pipeline drains them), and a single 7 MiB write (returns in under 200 µs). The 8/56 split is what matters: the blocks written in the wave are still in the cache when the commit is issued.
- **All our `readback=original` results are explained by the header, not by geometry.** Five shots had a dose with page carve (`0x16c0` ×4, `0x1d20` ×1), so `c = 4` plausible, and all read `original` with a header that carried no alias. The decisive fix is taking up `helpers.nulWrites` and the layout of `configurePayload`: zero is written by the copy terminator, one per request, in decreasing order (lengths `0x352,0x348,0x347,0x346,0x345,0x342,0x341`). Without this, no alias is observable.
- **Saturation is not a condition for a hit.** `T76.7`: `d = A − B` is a fixed point of the boot and production hits `0x2340` without extra saturation. It is required only to obtain `d = 0x340`, that is, for array `A` to carve the page just above the head chunk `B` of class 42.
- **Returning the page is not enough: the path slab does not take it.** With the full release (12.8 pages returned, `release=0xcc40`) the guard dose remains `0x970`, three chunks taken from the old slab, without carve (log `20261206-162017`). So `c = 4` requires the path class to be empty of chunks, not just a page to be available. The lever would be a persistent `0x330` object, and `cmd 0x57` (note `T69.1`) turned out to be:
  - shape with a path descriptor: refused at the **transport** `0x25a0b`, and the session dies with the request;
  - shape without a descriptor, in-header of `0x8`: refused `0x25a0b`;
  - in-header of `0x10`, `0x18`, `0x20`, `0x28`: accepted, `result=0`, `SFCO` box present, **no object returned**. It therefore needs specific content, unknown to date.
  A fresh clone per variant is mandatory: a refused frame takes down the target session.
- **A page comes back only when its whole slab is empty, and only if the game is running.** Measured three times: 1024 class 2 objects (8 pages) opened then closed return `0x7fe0` after a window where control is returned to the game, and `0` if sleeping in the kernel (`F_Sleep`). In the pipeline, closing the 128-object block alone returns nothing; closing both the fine burst and the parking pages at the same time returns about `0xcd00`. The latency is 40 to 60 ms: the first 40 ms window is empty, the second contains everything.
- **The counter moves by ±0x50 on its own, and the game can move it by 0xE1E0 in 20 ms.** A release measurement is attributable only if an identical control window, without closing, gives zero. That is the case when the game is at rest, not while it is loading.
- **Two runs in the same game session crash at `1b exchange`.** The heap volume is fine (920 pages) but the table of removed objects is not recovered. Signature: the log stops at `1b exchange`, just before the 8 groups of 472 objects. One run per session.
- **Closing an object does not return its memory, even counted to the byte.** Measured: filling 127 children of `0x20` charges `0xfe0` exactly, then closing the 128 objects of the page returns `0x0` (`7 wave: … release=0x0`), while 128 × 0x20 = 0x1000. Release is deferred beyond the call; it is the same mechanism as heap recovery between two runs. **Consequence: no page can be released in the wave**, so the fork's order "reserve a page under the span, release it, leave it to scratch" cannot be transposed by simple closing.
- **Path scratches are transient, so filling saturates nothing.** Six then nine file openings cost exactly `0x1000` each, and the guard dose remains `0x970 :0x330` in both cases (logs `20261206-155035` and `-155526`). Each open allocates its `0x301`, frees it, the next reuses the chunk. The four guard chunks are **simultaneous** (two renames, two scratches each), not persistent.
- **The way header cannot be copied: it must be zeroed afterwards.** A zero terminates the path, so none of the header's null bytes (alias `0x01400000` = `00 00 40 01 00 00 00 00`, then `valid = 0`) can travel in the buffer. The fork copies temporary `0x41`s then sends **seven `cmd 7` requests of decreasing length** (`0x351, 0x347, 0x346, 0x345, 0x344, 0x341, 0x340`), whose NUL terminator converts one byte at a time, at offsets `0x11, 7, 6, 5, 4, 1, 0`. Decreasing so that a shorter copy never overwrites an already zeroed byte. Final header: `0x01400000`, `0x4141414141414141`, `state = 1`, `valid = 0` (`stage2-cache-channel.cjs:211-252`, `cache-address-plan.cjs:4-13`). Our port sent **a single** request with `0x18` bytes of `0x41`: no observable alias, whatever the placement. This was the cause of the repeated `readback=original`.
- **The aim is an offset in the source buffer, not an address.** The fork places the header at `markerOffset = 0x340` in its buffer and sends the whole buffer. `0x340 + 0xCC0 = 0x1000` exactly: the trigger scratch is the 5th chunk of the page (base `page + 0xCC0`), and the copy overflows `0x340` to reach `page + 0x1000`, start of the class 51 chunk. `N` in `N × 0x1000 − 0xCC0` is the number of pages of the run under the target, not the size of the receiving slab; the fork never computes `N`, it sends its calibrated value.
- **The fork target is the `0x5A0` ways array of class 51** (`0x600` per chunk, 8 chunks per span of 3 pages), not the `cmd 200` object. The overflow writes into the first chunk of the class 51 span, which must be the page just above the path scratch.
- **The target chunk pool comes from removing the synchronizer.** Removing `5e` changes nothing: the ten targets remain at `delta=0x1b20` (log `20261206-152249-425Z`). The removal frees 26 pages just before them, they take them back, so **the target blocks are just above P**, not elsewhere.
- **The path slab never takes the freed page.** Its dose remains `0xcc0` (four chunks without a page): it reuses existing chunks. And the RE gives its slabs 2 pages, so a single freed page cannot host it. Hence the arithmetic: one-page slab → `aim = 0x340`; two-page slab → `aim = 0x2000 − 0xCC0 = 0x1340`, which is precisely one of the validated production hits.
- **The hold's `keep` is bounded by availability, not by volume.** Three measurements of the reservation burst (3456 objects): `keep=8` dies at object 1068 (`0xdf9aba02`), `keep=91` at object 2184 (`0xdbdaba02`) while 46 pages remained free; they are not available for this class. `GROOM_TAIL_PAGES = 256` (keep 283) is the smallest value that carries the whole pipeline, and it is also the fork's saturation scale.
- **Targets never carve at the front.** Cost measured per target, ten times in a row: `delta=0x1b20`, i.e. chunks only, no page (log `20261206-151256-888Z`). The span of their class is always cached, because our own objects of the same family (packaging, calibration, readback storage) leave their chunks free when closed, and closing does not return the page. Consequence: the array cannot be adjacent to the path slab by construction in our sequence, and a `readback=original` says nothing about the aim.
- **Flat-shape `cmd 7` on a save clone does create the slab.** `spawn=result=0x202` (missing path) and the wave dose falls to `0xca0`, four chunks without a page: the guards used the slab created just before the targets, not a fresh slab carved in the wave.
- **Heap recovery is deferred, not refused.** At the end of the pipeline the counter stays low (`free=0x108190`) but the next run finds `0x3a15c0` again without reboot, and the recovery loop sees it return in under a second (`free=0x3a0540`). Chaining two runs therefore requires a wait, not a reboot. Two measured caveats: started one second after the previous, the heap is still at 264 pages and the run freezes; and the previous run's `commit` file survives (`created=0x402`), so arming fails and the rest of the pipeline measures another heap. An entry guard (`ENTRY_FREE_MIN = 0x300000`) stops the run cleanly.
- **Diagnostics are not awaited.** `log` belongs to the loader and writes into the game UI: awaiting it yields control to the game loop for milliseconds. The placement probe therefore uses `note()` (fire-and-forget) for its 78 lines and awaits only the last `Cleanup complete.`
- **A log in the critical path costs the window.** Between the poll of `commitLaunched` and the guards' signal, an `await log` yields control to the game loop for milliseconds: the guards' release fell after a 14.6 ms commit already returned, and they serialized (`charge=0x20`). Without this log, the two readings see `0xcc0,0xd90`.
- **Commit geometry, measured.** With the fork's 64 blocks (1 byte per 16 KiB block, 8 in the ordinary phase and 56 in the wave), `cmd 10` lasts **14.6 ms** (`MEASURE_COMMIT`, log `20261206-135535-047Z`). The other two patterns tried do not hold: 448 blocks written all in the ordinary phase (the pipeline drains them) and a single 7 MiB write (returns in under 200 µs). The 8/56 split is what matters: the blocks written in the wave are still in the cache when the commit is issued.
- **A log in the critical path costs the window.** Between the poll of `commitLaunched` and the guards' signal, an `await log` yields control to the game loop for milliseconds: the release fell after a commit already returned and the guards serialized (`charge=0x20`). Without this log, the two readings see `0xcc0,0xd90`.
- **Production's single 7 MiB write does not reproduce the long hold here.** Production dirties its save in **one** write of `0x700000` (`src/core/ipc/scratch.js`, `writeDirtyData`), and announces a hold of 5 to 12 ms. Measured on our heap: `cmd 10` returns in under 200 µs, so nothing was dirty yet. The pattern that actually held once (`logs/20261206-134616-341Z.log`, `guards=0/0`) is the one of small writes of one byte per 16 KiB block written in the ordinary phase, with a 200 µs lead. The matter is not settled: `cmd 10` alone (`MEASURE_COMMIT`) must be measured before concluding.
- **The first counter read falls in the commit transient.** Two `cmd 1009` separated by a round trip give `0x8000` then `0xD90`: the first reads a 32 KiB buffer that the commit moves, not the dose. Only the second measurement decides, and it is the one before the shot.
- **`cmd 1009` goes to the direct fsp-srv session, without CMIF context.** Sent on a save clone, it replies on the wrong domain object and breaks the next send (`0x7`).
- **The `0x330` path slab existed before the wave, and it was the blocker.** The dose was `0xCC0` (four chunks in a page already paid for) on every run, whatever the geometry of the class 2 page: the guard copies therefore went into a slab created by the preparation path operations (`delete`/`create`/`open` of the commit file), not into the page being freed. Opening six files in the wave fills this slab, and the guard rename then carves a fresh one: the dose rises to **`0x16C0`** (page plus chunks). This is the condition for the allocation to come on a page created during the wave.
- **Renames return their scratch on completion.** With the fresh slab, the first reading is `0x16C0` and the second `0x1080`: two chunks disappear between them. The verdict must therefore take the maximum of the pre-shot samples, not the last.
- **Reserving space above P is not enough.** The reservation burst was raised to `128 × (1 + spanPages)` objects (3456, i.e. 27 pages) and everything removed except the permanent, so the span pages exist just above P; filling P even returns 26 pages by coalescing (`5c page filled delta=0x1a000`, log `20261206-142435-385Z`). The targets do not carve there for all that and the `0x340` aim still misses. As long as no measurement gives an address, the position of the span and that of the trigger chunk remain unknown.
- **The pin measures the class 2 arena, not the position of P.** After the target span, 128 anchors must cost exactly `0x1000`. Measured `0xFE0` (log `20261206-142204-396Z`), i.e. a free `0x20` slot: the arena had one free object at the time of the span. The pin says nothing about adjacency, it says whether the reservation page is full and unique.
- **Closing class 2 objects does not return to the counter.** Freeing 7 parking chunks (the fork's `releaseTargetParking`) gives `delta=0x-20`: the page is returned only when empty. These moves shape the arena, they do not free memory, and no reasoning in free bytes can follow them.
- **Measured capacities, per session** (`examples/probe-placement.mjs`, `RUN_CAPACITY` mode): `cmd 2` **499 objects** then `0xdbdabe02`, i.e. 851 pages; `cmd 200` **10** then `0x328e02`; `cmd 1200` **at least 6000** (305 pages, test cap not reached); class 2 `cmd 400` **14307** (112 pages). The limits are **per session**, not global: this is why the fork can hold thousands of objects by opening one session per group of 59. Consequence: one can exhaust the heap (851 pages out of 929) with `cmd 2` alone, contrary to what a previous note claimed.
- **Closing does not return pages to the counter.** A probe that opens then closes 499 `cmd 2` objects takes `free` from 929 to 43 pages, with no return. Every capacity measurement must therefore be an isolated run: it destroys the heap for what follows.
- **The class 2 object table caps well before the heap.** A burst failed at object **14307** (`transport=0x25a0b`, log `20261206-141700-025Z`). This cap is what the fork's `EXTENT_PRESSURE_OBJECTS = 12800` encodes, not an amount of memory: with 889 free pages on our side, class 2 objects can consume only ~112 of them. A groom therefore cannot be sized by absolute `free`, only by measured deltas.
- **A failing burst leaks its objects.** `openPageChildren` returned a failure without its partial list, so the objects already opened remained alive: the entry went from `0x3A1580` to `0x371390` on the next run, and the save stayed dirty to the point of blocking the opening of a content storage (console frozen, cut by hand). The partial list now travels with the failure and `openBurst` releases it.
- **`ipcCreateFile` returns `0x402` if the file already exists.** After an interrupted run, the work directory's `commit` survives, the wave no longer arms and the rest of the pipeline proceeds without it. `ipcDeleteDirectoryRecursively` must be followed by an `ipcCommit`.
- **Our heap is not the fork's, and volumes do not copy over.** At entry, the fork requires `3410608` free bytes (`0x340AB0`, save profile) and refuses any other value (`sampleEntryBaseline`); we measure `0x3A1580`, about 96 pages more. Objects also differ: light `0x1C48` versus `0x1DA0`, `cmd 200` target `0x1B30` versus `0x3530`. What carries over is the **shape** of the construction (reserve, then open the target span above, then pin), never its sizes. The local arithmetic remains right because each step measures its delta and the wave reads its `base` live.
- **The control reservation profile is not the wave's.** The fork creates P with 383 objects and a permanent at index 255, then 127 children; the 255/127 profile is for the machine that **rebuilds** the page after each wave. Our probe used 255/127 for creation (`examples/probe-placement.mjs`), which gave a page with a different history.
- **A `0x330` class page holds five chunks, not four.** `5 × 0x330 = 0xFF0`, leaving `0x10`: the trigger copy can therefore indeed be the fifth chunk of P, at `0xCC0`, and its tail at `0x340` falls exactly at `P + 0x1000`, first byte of the target span. The handoff subtraction `0x340 = 0x1000 − 4 × 0x330` is therefore right. A previous note in this file claimed the opposite: it was wrong, the remainder `0x340` does exceed `0x330`.
- **The trigger takes an existing chunk, not a page.** Cost measured `0x8C0` by the third `cmd 1009` reading (after the shot) minus the pre-shot one: neither `0x330` (chunk alone) nor `0x1330` (page plus chunk), but the value of the `..\` which copies about three times. The buffer-to-array distance therefore depends on the page where that slab sits, not on the guard dose.
- **One wave per boot**: P is consumed by the four guard chunks, so gate stability is measured between runs, not within a run. Production will therefore have to repeat the wave until it opens, like `selectTargetOwner`.
- **The counter charges the requested size, not the chunk class.** The path scale (`examples/probe-path-classes.mjs`, `logs/20261206-131110-045Z.log`) gives, for a batch of eight sequential requests, a delta of `0x2E0` for a path of `0x2F0`, `0x310` for `0x310`, `0x340` for `0x340`, `0x360` for `0x370`: the charge follows the length, with no class jump. Corollary: `c5` cannot serve to identify the class of a copy, and a charge measurement says nothing about the page where it lands. The only proof of carve remains a `0x1000` delta in the window, and it does not say *which* slab paid for it.
- **Run `130626` did carve a page** (`first=0x1050`) but attributing it to the trigger was a hypothesis, not a measurement. Do not reuse it as is.
- **The two path shapes do not look alike.** `plain` replies `0x202` and charges the path length; `..\` replies `0x2eec02` and charges about three times as much, because it copies before refusing. A sequential batch pays only one buffer at a time, so the charge of a batch is not eight times that of one instance: it is the number of buffers alive together that matters, and that is why a rename alone already weighs `0x640` (two paths).
- **The readback candidate must be a handle, not a domain object.** Step 6 targets live in the arena's domain table and `ipcStorageRead` sends on a session: the read then replies `unreadable`. A storage opened by `openContentStorage(readerSession)` gives a readable handle (measurement of 2026-12-06: `control=5000…`, `alias=61df…`, verdict `original`).
- **This open shifts the shaping.** Opened before the pipeline, it costs `0x1B30` and step 1 goes from `-0x1BD30` to `-0x1D860`. Any placement measurement taken with this candidate must re-baseline the handoff table, or the open must be moved after the wave.

## The ladder with two shorts holds 4/4 at 0x1670, and the hold spoke (2026-12-05)

`logs/20261205-204003-360Z.log`: six attempts, `shot=ladder`, `confirm-shorts=2`, stops after the alias readback, fresh boot after hard reboot. `aliased=4 original=2 displaced=0`, 54 waves, 30 s, six cleanups `17/17`, `STATE IS SAFE TO RESTART` after each attempt.

| attempt | aim | verdict | reading |
|---|---|---|---|
| 1, 2 | `0x670` | `original · miss=total` | the probe, twice: `1/2` then `2/2` confirmations |
| 3 to 6 | `0x1670` | `aliased` | the proven rung, 4/4 |

- **The two-shorts rule held in real conditions.** Attempt 1 carries the line `(1/2 confirmations): the rung stays until the short repeats`, and the run stays at `0x670` instead of climbing. This is exactly the behavior missing from run 7, where a single short was enough to pull `0x2670` in a layout back at `N=3` (crossing read by the canary alone, `canary=7/7`, `readfail=7`).
- **The `0x1670` rung accumulates 11 aliases out of 12 attempts** (runs 6, 7 and this one), zero `displaced`, zero inverted canary, zero `readfail`. It is the best rate in the corpus on an uncalibrated aim.
- **Rejections cost nothing**: 48 copy waves accepted, all with `dose=4/4(8ch)`; rejections concern pin waves (`pin-window`, `shape`) and two copy waves replayed successfully on the next one (`pre-release`, `no-abort`).
- **The log now says what it does**: the settings line carries `shot=ladder · confirm-shorts=2 · rung climbs on a proven short`. Before this fix, runs 6 and 7 displayed `shot=off` while the plan was shooting, and a bench log read like a production run.
- **`slots=1/1 intact` does not mean a single descriptor read**: `formatReadbackSlotSummary` excludes slot 0 and counts only the support slots. The plan primes two of them (`ALIAS_READBACK_SLOTS = 2`), so the line means both are intact.

Three readings for what follows:

- Rung 3 (`0x2670`) never fired: a hit does not climb, and no `0x1670` attempt produced a short. The crossing path was therefore not exercised here; the control remains run 7.
- The boot stayed in a single zone, `start` from `0x3c000` to `0x48000` over the four winning shots, no sign of an `N=4` excursion. Replaying the bench on a boot that cleanly misses `0x1670` is the only way to see the rule absorb a real run climb.
- The cost is low: 30 s for six attempts, clean restart between each, so retry remains usable in production on an isolated miss.

## The absolute floor and the dose sweep at fixed aim (2026-12-06)

Full note: [`FLOOR-SWEEP.md`FLOOR-SWEEP.md). Host test: [`tools/test-floor-sweep.mjs`](../tools/test-floor-sweep.mjs), in `npm run test` (27 files, 0 failures). No console run was launched for this entry.

- **The absolute floor is stronger than the dose floor.** If the buffer slab (class 42, `0x330`) is below the array slab (class 51, `0x600`), the distance is `d = m*0x1000 + k*0x600 - c*0x330` with `m >= 1`, so `d >= 0x1000 - 4*0x330 = 0x340`. If the buffer slab is above, the buffer starts after the array (the 51 slab is 3 pages) and the write goes up, so it moves away. **A shot at aim `0x340` can never write behind the array, whatever the dose and whatever the heap state.** The `0x352` write stops `0x31E` before the array at worst short miss. The dose floor of `SHOT-PREDICTION-REPORT.md` required the dose to carve `N-1` pages; this one requires nothing.
- **Control moves from the aim to the dose.** At aim `0x340`, in the canonical state, the hit is at chunk 4 of the page just below the array: `T_hit = f + 5*(N-1) + 4`, i.e. 4, 9, 14, 19 chunks for `N = 1..4` at `f = 0` (`f` = free class 42 chunks before the run). The hit `T` measures `f + 5*(N-1)`: it is a state observable that the N campaign did not have. An increasing sweep stops at the first hit and never over-carves.
- **Mixed dose: 1 or 2 chunks per guard.** A rename's `0x310` object is class 42; the path copy `FUN_000694c0(len+2)` is class 42 for `len` in `0x2FF..0x32E`, and class 41 for `0x2F0` (`0x2F2`). A short guard therefore adds 1 chunk, a long guard 2. `T = 9` (N=2) and `T = 19` (N=4) become reachable. The count of 2 per long guard is measured (bench A/B); the count of 1 per short guard remains to be measured (bench C3).
- **The trigger path copy changes class with the aim.** `FUN_0006a730` allocates `FUN_000694c0(param_4)` before calling `FUN_0006be40` (scratch `0x301`). At `0x340` the copy is `0x353`, class 43, no page; at `0x1000` it is `0x1013`, page heap, 2 pages. The last aim whose copy stays in class is `0xA8D` (`0xAA0` is the last class of the table). Bench B (`0x1000`, 10/10 `miss=total`) therefore has a second page consumer in the window; this is a hypothesis for its failure, not a proof, since the wave shape also changed.
- **The naive page eater is refuted.** The idea of a `GetEntryType` with a `0x1000` path that would hold two pages in the run does not hold: `FUN_0006a730` allocates the copy `FUN_000694c0(param_4)`, normalizes, then frees it (`FUN_00069580(pbVar5,param_4)`) **before returning**. The lookup that blocks on the directory mutex is in the caller, after the free. The two pages are held only during normalization, not at trigger time. The corresponding host model was removed from the test. The correct allocation to hold is the **array of a storage open**: `OpenContentStorage` calls after the free fill the candidate slab then carve a 3-page slab at the bottom of the run. The test models one array per open: eight are needed, and `N = 4` moves to `T = 4`, `N = 5` to `T = 9`, `N = 6` to `T = 14`. The measured cost `0x1B30` decomposes hypothetically into `4×0x600 + 0x330` (T78): with four arrays per open only two are needed, and each open adds a `0x330` to the dose; hits become 6/11/16 for N=4/5/6, and N=6 reaches 8 guards, one too many even without the canary. Robust coverage is N=1..5; N=6 depends on an open without `0x330`. The eight auxiliaries hold one session (8 per session), the pin and the candidate the other. Bench C6: the transport and the open's `c5` remain to be confirmed.
- **Console budget: `T = 14` is the realistic cap.** 7 long guards + the five persistent requests (bottleneck, fragment, canary, release, trigger) = 12 requests, the module pool; the 3 ms commit finished at the trigger. `T = 19` would require 10 guards and 15 requests. With the storage page eater, `N = 4` fits in 8 requests (1 builder + 2 guards + 5), `N = 5` in 11, and `N = 6` in 13 with the canary. The canary is a diagnostic, not a requirement at the floor aim: without it, `N = 6` fits in 12 (1 builder + 7 guards + 4 requests). `N = 7` remains out of reach (10 guards).
- **`k > 0` is sterile, and the auxiliary sweep forces `k = 0` in the model.** The header lands at the base of the 51 slab (chunk 0, way 0 of another storage), not on our array; the `+0x20` pointer remains intact, so no crossing. Opening `a` auxiliary storages before the candidate fills the `f` free chunks of the head slab; at `a = f`, the candidate carves a fresh slab above the run, chunk 0. The host test covers `f = 0..7`, `a = 0..7`: only one `a` hits per `f`, `a = f`. A session is capped at 8 content storages, so `a <= 6` with the pin and the candidate on the same session; `a = 7` requires the seven auxiliaries on a second session (the 51 slab is shared). The page eater is held at the same time on another clone: the setup creates four root clones, so 7 + 8 handles do not compete for the cap of 8. `f = 8` falls back on the fresh state of the main sweep. The `0x1B30` cost of an open may include a `0x330` chunk held per auxiliary: the `T_hit` shifts by `a`, the `T` sweep absorbs it. Bench C5: the transport and the auxiliary's `c5` remain to be confirmed.
- **The full process fits in 48 safe attempts.** The payload varies `a` (0..7 auxiliaries before the candidate), the weapon (without or with the eight-storage page eater) and the dose (4, 9, 14), in that order. The first hit gives `a = f`, the weapon `N >= 4`, and `T = N mod 3`; the combination measures `N` and `f`. The host test covers `N = 1..6`, `f = 0..7` (case 7 on the second session), and the fresh state `f = 8` falls back on the main sweep. The worst case is 48 shots, all at aim `0x340`, so without crossing. Readback is exact at this aim: the shortest miss leaves `0x330` and the header is 18 bytes, so the write touches the array only on a hit. `aliased` measures the state. The test verifies it on the 124 clean shots and on perturbations (stolen chunk, stolen page, array outside chunk 0).
  With the `0x330` cost per auxiliary, doses become 6/11/16 and the `T` range covers 4..16; the worst case is 208 shots. Console coverage is `N = 1..5`, `N = 6` if the open adds no `0x330`, `N = 7` out of reach.
- **The cross-run gate is too strict for the floor.** `isShotSafeAcrossRuns` refuses the `0x340` rung at 7 guards because 14 chunks over-carve a 2-page run; the host test shows that this over-carve puts the buffer **above** the array, so the `0x340` shot goes the opposite way, not through. `planSafeShots({maxGuards: 7})` therefore returns `shots = [N=2 · 0x670, N=1 · 0x340]` and `unreachable = [3, 4]`: run 3 is now deliverable only by the calibrated mode, or after a local gate fix (`carvedPages >= runPages` branch). The cross measured at `0x1CD0` on N=2 remains real: the gate is right for a mid-run aim, wrong for `0x340`. The test provides `correctedShotGate`, which accepts the rung at the floor and still refuses `0x1CD0`: it is the acceptance specification of the fix, not a change to the shipped code.
- **Next bench, on explicit request only:** run the `0x340` rung at 7 guards in calibrated mode (`SHOT_PLAN_MODE = "off"`, `MARKER_OFFSET = 0x340`, `GUARD_ROLES = [3,4,5,7,8,10,11]`, `FRAGMENT_ROLES = [2]`, `SPARE_PATH_ROLES = []`, `PAYLOAD_BYTES = 0x1000`, `BENCH_STOP_AFTER = "alias"`, 10 attempts), or fix the gate then arm `SHOT_PLAN_MAX_GUARDS = 7`. This is the short rung that was never fired (bench B stopped at `0x1000` with 5 guards). If the rung misses cleanly, sweep C2 (doses 4..19) requires a small `sweep` mode in the plan, not implemented here. C5 (auxiliary sweep for chunk 0) is **config-only**: the existing drain (`runArrayClassDrain`, `held` mode, `DRAIN_HOLD_ALL = true`) opens and holds the arrays, and `DRAIN_OPENS_SCHEDULE` performs the sweep in the same boot. The root cap (primary storage, pin, candidate, drains) limits config-only to `f = 0..5`; cases 6 and 7 require the drain on a clone, with the C6 addition. C6 (8-storage page eater) can reuse the same drain on a clone after release (`DRAIN_MAX_OPENS = 8`, `DRAIN_HOLD_ALL = true`): the addition is the clone and the call placement, or a wave role if the synchronous call blocks the copy. It is a code addition, not an immediate bench.

## The dose floor: a shot that cannot pass the array (2026-12-05)

**It is not `N` that moves, it is the slab carve** (57 attempts from the 2026-12-05 runs): excursions are exactly one page and last one attempt, and the `carve` counter is `ceil((c - f) / 5)` with `f` the **free** class 42 chunks at allocation time, while the model assumes `floor(c / 5)`, true only if `f <= 4`. At 6 chunks the two coincide (8/8 hits at `0x1CD0`); at 8 chunks `f` may suffice and the carve falls to 0 (`0x2670` instead of `0x1670`, the run 7 excursion); at 10 chunks it falls to 1 (`0x2000` instead of `0x1000`, bench B's failure). Consequence: `predictMarkerOffset` is a **lower bound** of `d`, so a rung set on it cannot be crossed, but proof of a rung remains stale after a single attempt, hence `LADDER_CONFIRM_SHORTS = 2` (a transient excursion costs one attempt instead of an array) and the canary as second witness (`canary=7/7` where the readback said `miss=total`).

**The aim ladder works, and the distance law is verified at 8 chunks** (`logs/20261205-193241-674Z.log`): `0x670` (run 2) returns a total miss, then `0x1670` makes **3 hits out of 3**, the predicted distance for `N=3`, `c=8` is exact. 39 waves, `dose=4/4(8ch)` everywhere, intact canary, zero `displaced`. Four doses are now verified on the same law: 4 chunks (`0x2340`), 6 (`0x1CD0`, `0xCD0`, `0x2CD0`), 8 (`0x1670`). The carve term is wrong only at two pages (10 chunks).

**The aim ladder replaces the bet on layout**: `planAimLadder` derives one rung per run size (`0x670`, `0x1670`, `0x2670` at 4 guards) and climbs only after a `miss=total` whose canary confirms that no byte reached the array. Safe by construction, without knowing `N`. The 4-guard dose is also the only one whose one-page case is harmless (`d(1) = -0x990`, past the array, versus `-0x330` **inside** the array at 6 chunks).

**A floor rung cannot be safe across the observed layouts.** `isSafeDose` only checks "dose = run − 1" for *its* layout; a 10-chunk dose aimed at a 3-page run carves 2 pages, so on a 2-page run it carves *the whole* run, the buffer is no longer under the array and the aim passes through. `isShotSafeAcrossRuns` now rejects a rung that is not a harmless miss on *every* observed layout (`OBSERVED_RUN_PAGES = [2,3,4]`, measured over 20 attempts). Consequence: **the 3-page run no longer has any safe rung at any guard budget**, and the `0x1000` floor (5 guards) disappears from the plan.

**`N` is not stable within a run, and production does not see its crossings** (`logs/20261205-183051-155Z.log`, 10 attempts): `N=3` on eight attempts (`0x1cd0` hit 4/4, `0xcd0` short), then `N=2` on the last two (`0xcd0` hit, `0x1cd0` **crosses** by `0x1000`). The crossing came out `readback=original` (a single primed slot), only the canary saw it (`canary=7/7`, `readfail=7`). No counter (`pinState`, `c3` before the wave, `before-alias`) separates `N=2` from `N=3` before the shot: prediction requires a deterministic `N`, not an observable one.

**Bench B, run 3** (`logs/20261205-182148-039Z.log`): **the dose is complete**, 93/93 waves `dose=5/5(10ch)`, including the borrowed guard, no `late`/`gone`. With 10 chunks held, `d ≥ 0x1012` while the floor predicts `0x1000`: it is `N` or the carve that is wrong, not the dose. `c3` sees only region A and `c5` counts chunk bytes; no counter settles it.

**The `dose` gate was blind to the borrowed guard**: `heldRoles` was a fixed list (`canary` + the 4 production labels), so a guard taken on a path slot (`frag2`) had a span that `shape` did not check. A shot could leave with 8 chunks instead of 10 without any gate seeing it. `heldRoles` is now derived from `GUARD_ROLES`, and each wave line displays `dose=live/total(chunks)` with the `late@…µs` / `gone@…µs` guards.

**Bench B, run 2** (`logs/20261205-181057-370Z.log`): composition fixed (70/70 copy steps accepted, `18/18` handles, zero transport), **harmless 10/10** shot (`miss=total`, canary 0, `readfail=0`, clean restart) despite very different heap states, but the announced floor is wrong: at `aim=0x1000`, `d ≥ 0x1012`, so the 10-chunk dose did not carve the expected page. At most 8 chunks counted, or dose allocated without carve. A miss does not measure `d`: only a hit (destructive) or a band does.

**Bench B, run 1** (`logs/20261205-180215-861Z.log`): zero valid attempts, the wave is rejected before the shot. Three causes of *composition*, none of heap: the path slot lent to the guard carries a **root clone** (`roleHandles[4] = rootClones[2]`) and the rename is refused by the kernel, so 5 guards require a **dedicated save clone**; `tails` and `throughRoles` hardcoded `2..5`/`frag0..frag3`; and the plan read "no readback" as damage (stop + "hard reboot" while the copy had never happened). Fixed, re-armed.

**Bench armed**: [`BENCH-SHOT-PLAN.md`](BENCH-SHOT-PLAN.md), `SHOT_PLAN_MODE = "safe"`, `SHOT_PLAN_MAX_GUARDS = 5`, derived aim `0x1000`, 10 attempts, rung held (no run launched). Full report: [`SHOT-PREDICTION-REPORT.md`](SHOT-PREDICTION-REPORT.md). Pure shot plan: `planSafeShots` / `planShotComposition` / `classifyShotVerdict` in `src/core/config.mjs`, tested by `tools/test-shot-plan.mjs` (in `npm run check`: 168 distances replayed, 92 non-targeted states, zero overrun). The mode is **armed for bench B** (`SHOT_PLAN_MODE = "safe"`, 5 guards, aim `0x1000`, ten attempts held on the same rung); the revert is at the end of `llm/BENCH-SHOT-PLAN.md`.

- **Predicting `d` in advance is impossible, but we no longer need it.** `N` (free pages under the array) has no client observable; on the other hand, a dose whose carved pages equal `N - 1` can **never** pass the array: larger run = short shot, smaller run = the dose no longer fits and the buffer leaves the run (T77/T78 + simulator). The aim of such a dose is its floor: `0x1000 - c*0x330`.
- **The calibrated shot is unconditional, not wrong.** `0x2340` = run 3 with two guards. On a 2-page run, `d = 0x1340` and the same shot writes 0x1000 bytes through the array: this is the mechanism of the danger at ~6% of the N campaign. `0x340` (2 guards) is not production's floor, only that of a 1-page run.
- **Floors launchable with 13 slots**: run 3 → 5 guards `0x1000`, 6 → `0x9A0`, 7 → `0x340`; run 2 → 4 guards `0x670`. The 7-guard rung costs the same 7 waves as production, writes `0x352` bytes instead of `0x2352`, and remains safe even if the run is not 3.
- **Probing the aim within the same attempt is impossible:** an alias read that misses inserts a way and moves it to **way 0** (T78.8, `FUN_001be500`); the next pass writes the header on this way, whose block is the **file**'s at `0x1400000`, so the hit becomes indistinguishable from a miss. A per-pass plan would climb after a hit and overrun. Do not retry without proving that a successful read moves the way up to MRU (the module does not show it).
- **Two dangers survive the floor**: theft of a `0x330` chunk between guards and trigger (`aim - 0x330`), and `k != 0` (array not at the head of its `0x600` slab) which makes the plan sterile but never dangerous. Bench G3 for `k`.
- **`ALIAS_READBACK_SLOTS = 1` renders `STOP_ON_DISPLACED_READBACK` inert**: `displaced` requires a slot > 0 to move, so at least two primed slots. The stop guard has never been able to fire in production.

## Bench A validated: the dose moves the buffer, and the short shot releases roles (2026-12-05)

Log `logs/20261205-171819-573Z.log`. Three guards (roles 8, 10, 11), `[0xCD0, 0x1CD0]`, 12 attempts.

- **`0x1CD0` hits 5 times out of 6; `0xCD0` never out of 6.** The hit imposes `c = 6`, `N = 3`, `k = 0` (unique integer solution over even `c`) and the gap from production is exactly `0x2340 − 0x1CD0 = 0x670 = 0x1000 − 3·0x330`: the trigger moved from chunk 4 of page 0 to chunk 1 of page 1. **Two chunks per guard, and the `0x10` page tail is measured.**
- **Guards and fragments compete for the same slots, and the aim arbitrates.** The path is `aim + 18` bytes in `0x800` pieces: 5 pieces at `0x2340`, 4 at `0x1CD0`, 3 at `0x1670`, 2 at `0x9A0`, **1 at `0x340`**. Each piece removed frees one guard role. The count "7 guards + commit + read + canary + release + trigger = 12 threads" **omits the bottleneck**, on which the trigger waits for the done gate. The correct composition is 7 guards + commit + bottleneck + read + release + trigger, but the pin requires the canary and the copy adds the read: over the pool. See the next section.
- **Hypothesis for the isolated miss (attempt 6)**: the trigger's *destination* buffer (`aim + 19`) goes through the page heap as soon as it exceeds `0xbf0` and can consume a page of the run. At `0x340` it is `0x353`, falls back into a class, and the page allocation disappears; the shortest rung would also be the most reliable. To be measured.
- **Bench D cannot be fired.** 30 and 59 reservations are equivalent (same slab of 59 chunks, same release), and the weapons that would change the pages (0 or >59) can take the run, so write too far. The group is anyway created after the candidate and its carve/release frames the same window: it cannot create the run. Replaced by `STOP_ON_DISPLACED_READBACK`, which stops the session as soon as a readback proves an overrun.
- **The line `Pin: … marker=0x2340 (scheduled)` is wrong**: it reads `config.MARKER_OFFSET`, never the resolved aim. The true value is `ATTEMPT STATE: marker=…`. Do not rely on it.

## The 0x340 floor at c = 14 is blocked by the pin (2026-12-05)

Log `logs/20261205-203446-611Z.log`. Seven guards `[2,3,4,5,8,10,11]`, schedule `[0x340]`, without canary.

- **The aim is finally right.** `ATTEMPT STATE: marker=0x340`: the armed schedule prevents the pin from replacing the constant with `0x2340`. This is the only point gained by the run.
- **The pin qualifies no attempt.** `margin=-4160µs`, `bottleneck=not-contained (start+1402µs, slack -4533µs)`, `changed=canary`, `canary=-1`. The gates `margin>=300` and `no-abort` fail before the copy: `steps=0`, `waves=0`, no readback. The user canceled after the fifth attempt.
- **The canary is not optional for the pin.** The `changed` path is the canary; without it `canary=-1` and the gate falls. It therefore cannot be removed to fit the seven guards.
- **Neither is the bottleneck.** The trigger waits on `bottleneckDoneGate`, which only role 1 signals. The pin then uses 12 threads (7 guards + canary + bottleneck + commit + release + trigger) and the copy would require 13 with the read: above the pool of 12.
- **Consequence:** the `0x340` floor at `c = 14` remains a model prediction, never observed. Measured aliases remain at `0x2340` with the production composition (`c = 4`, 4 fragments, 2 guards, canary). Testing the floor requires decoupling the pin role set from the copy dose (code change), not retrying config variants.

## The wave is driven by the guard dose, not by the aim (2026-12-05, T74-T78 + model)

Full report: [`FS-S2-ALLOCATOR-REPORT.md`FS-S2-ALLOCATOR-REPORT.md). Executable model: [`tools/heap-sim.mjs`](../tools/heap-sim.mjs), tested by [`tools/test-heap-placement.mjs`](../tools/test-heap-placement.mjs) in `npm run check`. What follows replaces earlier placement models and corrects three beliefs still written in `WAVE-MECHANICS.md` and `S2-FS-ALLOCATOR.md`.

- **The copy buffer and the descriptor array live in the same allocator.** Chain read end to end: `FUN_000694c0` → `FUN_0000ce70` (`operator new` on the heap object `0x10d9008`) → `FUN_00115190` (accounting) → `FUN_00205030` → `FUN_00205860` (size → class, aligned `0xbf0` threshold) → `FUN_0020afc0` (slabs) or `FUN_00208980` (pages). `c5` counts **chunk bytes**, not pages: 59 reservations = `59 × 0xD0 = 0x2FF0`, one open = a sum of chunks (`0x1B30`). There are not two heaps to compare.
- **The `0x5A0` array is allocated at open, not at the first read.** `FUN_001bc1d0` is called by the constructors (`FUN_001c0820` and its layer clone); the read allocates only `0x4000` blocks; the destructor frees `+0x48` with `+0x50`. The "lazy array" hypothesis (and the "drain" that claimed to consume it) is refuted. Class 51 (`0x600`), 3 pages, 8 chunks.
- **`d = N·0x1000 + k·0x600 − c·0x330`**, with `N` free contiguous pages **under** the array slab, `k` the array's chunk in its slab, `c` the buffer's. The two measurements (`0x2340`, `0x1340`) have only one solution: `k = 0`, `c = 4`, and `N = 3` or `2`. Writing `d = 0x1B30 + 0x800 + 0x10` (the `deriveMarkerOffset` formula) is a numerical coincidence, not a mechanism: `0x1B30` is a sum of chunks and `0x800` a message size.
- **The lever is the number of class 42 chunks alive before the trigger**, two per guard: `d(g) = (N − ⌊2g/5⌋)·0x1000 − (2g mod 5)·0x330`. **The dose is capped by slots, not by the formula**: a `SEND` is blocking, so one guard = one request = two chunks, and the number of simultaneous guards is the number of guard threads. The wave has 13 slots of which 9 do something else: 3 guards with the candidate read in the wave (`c = 6`), 4 without it (`c = 8`). Seven guards would require seven concurrent sessions and `d = 0x340` at `N = 3` therefore remains **out of reach** (it would need `N = 1` with two guards). The rungs launchable at `N = 3` are `0x1CD0` (3 guards), `0x1670` (4 guards) and `0x2340` (2 guards, production).
- **The 59 reservations do not provide the buffer chunk** (class 13 versus 42): they provide the **3-page free zone** in which the buffer slab is cut, because a class 13 slab is exactly 3 pages and its release returns them to the buddy just before the guards. 59 is the capacity of one slab, not an arbitrary round number. This is the reading that was missing from the "hole" in `WAVE-MECHANICS.md`: neither chunk nor separate heap.
- **The `0x1340` drift is not a timing race**: one page of the free zone under the array was consumed by a background slab (one page less = one page less in the aim). The model reproduces it. Cursor theft (`±0x330`) remains a second family, not observed as a hit.
- **Single precondition, and it is stable**: the buddy serves the smallest adequate zone, not the nearest. If a free page exists elsewhere, the buffer slab goes elsewhere and the aim misses by a whole page (never a marker in the array). Since the zone under the array is recreated at the same place by the group release, the condition holds from one attempt to the next, hence the cap of about 85% and not a per-boot draw.
- **New: the 18 marker bytes land in a `0x30` way** (3 ways per `0x90` entry). They overwrite `+0x00/+0x08/+0x10/+0x11` and **leave the block pointer `+0x20` intact**: this is the alias mechanism. A marker shifted into another set is harmless for the read at `0x1400000` (the set is `(offset >> 14) % 10 = 0`); a marker at `+0x18/+0x20/+0x28` of a way overwrites a pointer, and that is the only dangerous zone.
- **Do not redo**: look for an IPC observable of `N` (no counter covers region B); derive the aim from the pin cost; target a chunk shift (`0x2670` has already killed the process); assume that the number of renames per role gives the dose (it is the number of renames **in flight** that gives it, to be measured).

## The flip of d has a mechanism: rewriting the head of the class 0x330 list (2026-12-05, T76)

After the bench N campaign (three boots, 35 attempts, `0x2340` 15/18, `0x1340` 1/17, zero `displaced`, entries below), static S2 closes the question of the "why per attempt". Report: `RE note T76`; claims `T76.1`-`T76.9` in the RE notes index.

- **Class 42 (`0x330`, 1 page, 5 chunks) is served from the HEAD of its slab list** (`FUN_0020afc0`), and two events rewrite that head: freeing a chunk in a FULL slab **reinserts that slab at the head** (`FUN_0020ba20`, move-to-front), and exhausting the head moves to the next/fresh slab. The LIFO free-list of T74 was only the chunk level; the slab level has its own LIFO.
- **The measured flip (run 1 A10, `d = 0x1340`)** = a single background path operation (rename, `0x310`/`0x301` buffer) in the guards→trigger window that changes the head slab: the trigger buffer changes slab → ±1 page. Second possible family, never observed as a hit: theft of the head chunk INSIDE the slab (±`0x330` shift, safe miss under the array given the guard order), candidate for the isolated misses of run 2 (A3, A11).
- **The wave's `0x330` actors are exactly the 2 guards (`0x310`) and the trigger (`0x301`)**: fragments (`0x800`) and canary (`0x5A0`) live in other classes, and the groups of 59 are isolated by the reservation tag `+0x14` (T74 clarifies).
- **Grooming recipe derived from the code**: fill a slab (5 × `0x310` held) then free ONE chunk → reinsertion at the head → the next `0x330` allocation (the trigger's `0x301`) lands in THAT slab at a known position. This is the fillers/steering track made calculable; dose to be tuned at the bench (the arm without W10, 0/10, forbids assuming neutral composition).
- **Definitive negative**: vtables have no typeinfo (`vtable[-1]` = 0) and RTTI strings are referenced by nothing; the "RTTI → vtable → constructor" route (suggested by T75) is closed; do not retry it.

Design consequence: no IPC observable sees the flip (region B without a counter, T74.11/T75.6) → passive defense remains the witness + retry at fixed aim; active elimination requires the fillers bench (dose held/release versus readback).

## Switch 2 FS module analyzed: allocator, counters and placement formula (2026-12-05)

Consolidated state, intended for a session resumption. Detailed and reproducible report: `RE note T74`; claims `T74.1`-`T74.30` in the RE notes index. Readable and pedagogical version, with the layer diagram and step-by-step derivation: [`S2-FS-ALLOCATOR.md`S2-FS-ALLOCATOR.md).

**Artifact**: `analyzed FS module (outside the repository)`, fsp-srv S2 23.0.1 module extracted by memory reading (relocations applied, **load base `0x4fb42000000`**), 2,855,168 bytes, plus the Ghidra export (5,917 functions) and `fsp_srv_flat.bin` (flattened image). Identity verified by content: `fsp-srv`/`fsp-pr`/`fsp-ldr` registration, CMIF tokens, S1 dispatch idiom (`0x8000c00000000060`), S2 save strings. The NPDM is absent (module only).

### Allocation architecture (read from the S2 code, no more "S1 proxy")

Three layers: accounting wrapper `FUN_00115190` → class/slab allocator (`FUN_0020afc0` allocates, `FUN_0020ba20` frees, `FUN_0020b500` multi-chunks) → page buddy (`FUN_00208980`/`FUN_00209360`).

- **Class tables**: sizes @ `0x269ad6` (u16), pages per slab @ `0x269ad4`, and size→class @ `0x269a14` (one byte per 16 requested bytes). **57 classes** from `0x10` to `0xaa0`. The three useful classes: **`0xd0` → 3 pages / 59 chunks**, **`0x330` → 1 page / 5 chunks**, **`0x600` → 3 pages / 8 chunks**.
- **Slab geometry**: `count = pages << 12 / size`. A fresh slab chains its free chunks from bottom to top and the cursor `+0x28` serves them in order → **consecutive allocations = consecutive chunks**.
- **Free**: `FUN_0020ba20` clears the bitmap bit then **pushes the chunk to the head of the cursor** → **LIFO** free-list for recycled chunks (the S1 of T66.3 said "pops the lowest": divergence). An emptied slab is unchained and its pages returned (`FUN_00207d10`).
- **Buddy** (`FUN_00209180` + `FUN_00208980`): bitmap of free orders at `+0x858`, lists per order at `+0x58 + order*8`. Selection = **smallest adequate order**, then **list head (LIFO)**; for large orders, lowest address. Splitting: **the allocation takes the bottom of the block** and the free remainder is placed **above** (`base + requested_pages`). A 3-page request goes through order 2 (4 pages) and yields 3 + 1.
- **Allocator state** (0xa40 bytes at the head of the region, `FUN_00208570`): `+0x00` page count, `+0x08` meta/page (8 B), `+0x10` class/page (1 B), `+0x878` slab list heads per class. Slab: `+0x10` used, `+0x12` class, `+0x14` counter, `+0x18` base, `+0x20` count, `+0x28` cursor, `+0x30` bitmap.
- **Process memory**: region pool of **72 MiB** (`FUN_00215300`, growth by system call, **best-fit + split** allocator `FUN_00215620`). **Region A = 32 MiB, `0x4000` pages** = **buffer manager** budget. **Region B = 26 MiB, `0x1000` pages** = **class allocator** region (`FUN_00208570` splits by `param_3 >> 0xc`), therefore the one for the `0x330`/`0x600`/`0xd0` slabs, that is, the copy buffer and the array. Plus: `"expHeap"` 6 MiB @`0xad9000` (object `0x10d9008`) and static heap 8.06 MiB @`0x2bb000` (support for `"bufferPool"`, heap `0x2ba160`).
- **Concurrency**: `FUN_001aeca0` creates `nn.fs.WorkerThreadPool` with **12 workers** (0x228 B each, 0x8000 stack taken from a 0x60000 buffer), versus 5 on S1 (T67.1). The "mono-thread contradiction" of the placement model is closed.

### The payload counters have a name (cmd 1009 resolved)

**cmd 1009 = `GetAndClearMemoryReportInfo`**, returning `nn::fs::MemoryReportInfo` (documented by libnx `fsGetAndClearMemoryReportInfo` and by SwitchBrew). The counters are **reset to zero on each read**: each value is the peak *since the previous call*, hence the payload's double read.

| payload counter | field | pool |
|---|---|---|
| `c3` (`state`) | `buffer_manager_peak_free_size` | buffer manager, region A (0x4000 page) |
| `c4` | `buffer_manager_retried_count` | same |
| `c5` | `exp_heap_peak_free_size` | `"expHeap"` 6 MiB @`0xad9000` |
| `counter[0]` | `pooled_buffer_peak_free_size` | pooled buffer (0x16ec000) |
| `counter[6]` | `buffer_pool_peak_free_size` | `"bufferPool"` on the 8.06 MiB |
| `c9` | `buffer_manager_peak_total_allocatable_size` | buffer manager: `0x1f48000` = 2002 pages of 0x4000 |

The buffer manager is an object with page budget accounting, vtable `0x2a8178`: granularity `+0x08`, base `+0x18`, free `+0x30`, tracked total `+0xa0`, free floors `+0xb8`/`+0xc0`, counter `+0xc8`, lock `+0xd0`. `FUN_001847c0` registers a range by rounding the size to `ceil(size/granularity)` then **to a power of two**; `FUN_00184f10` is the clear (`+0xc8=0`, `+0xb8=+0x30`, `+0xc0=+0xa0+0x30`); getters `0x184d90`/`0x184e10`/`0x184e90`.

**Reading consequence**: `c3` is not a carved-page counter but a **free peak** (pressure). Low peak = buffer manager under pressure = the alias wins; high peak = no pressure = the alias holds nothing. The empirical correlation of the placement model (`0x4000`-`0x40000` aliased, `0xb8000` did not) becomes causal.

### The result that unblocks placement

Class `0x330` is the one of **path/name buffers**: `0x310` for rename (`FUN_000060c0`, which resolves two paths) and for the directory entry buffer, `0x301` for the standard request path buffer. **The copy buffer therefore shares its slabs with every path buffer in flight**, this is the mechanism of the race, and the explanation of the weight of W10's rename pair.

Combining the model arithmetic (buffer = 5th chunk of a one-page `0x330` slab, offset `0xCC0`; `0x600` array at chunk 0 of its slab) with the buddy policy (allocation from the bottom), we get:

```
d = N * 0x1000 - 0xCC0        N = number of live class 0x330 slabs
                              before allocation of the 0x600 array
```

- `N = 3` → **`0x2340`**, exactly the calibrated value of the corpus
- `N = 2` → **`0x1340`**, within payload reach (`< 0x2800`) and never tried
- `N = 4` → `0x3340`, out of reach

**Two retrospective explanations**: (a) the guard-count arm of 2026-12-03 aimed at `0x2670` = `0x2340 + 0x330`, a shift of one **chunk**, while `d` moves by **pages**; no such aim could hit; (b) a variable `N` from one boot to the next explains the cap of ~85% (the boots where `N = 3`).

**Manipulation lever**: a rename consumes a `0x330` chunk (5 per slab), so the number of renames/paths in flight drives `N`, hence `d`. Increasing filling and LIFO release make the driving calculable rather than empirical.

### What is not statically resolvable

- **No dispatch table** in the module: four negative scans (absolute pointers, i32 relative offsets in `.text`/`.rodata`/`.data`, `{id, handler}` tables, byte table). FS dispatch is entirely by **interface vtable** (T4.4/T7.7), hence the absence of direct callers on all methods. Do not retry these scans.
- Remain open, out of scope: U2 (close/invalidate semantics, `IStorage` OperateRange) and U3 (cache entry metadata layout, `saveDataIxrDb` init lines 324381-324557).

### Where to start in the next session

1. **Validate the formula on console**: open/close renames to count the `0x330` slabs, and check that the aim switches between `0x2340` (N=3) and `0x1340` (N=2). This is the only thing that separates the derivation from a tool.
2. **Payload**: `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]` (currently empty, so only one aim tried); then a preflight gate that refuses to arm a wave when the predicted `d` matches no available aim.
3. **Pressure gate**: `c3` (buffer manager) and `c5` (expHeap) are readable on each attempt; a high free peak means the race is lost in advance, stop and request a hard reboot instead of burning ten attempts.

## The S2 firmware NCA is an unsupported NHR0 format: three layers before the S2 FS code (2026-12-04)

T73 report (outside the repository) + in-house hexdump diagnosis: the S2 FS candidate (Title `0400000000000819`, NCA `ea0f3bfa…b3d3`, 5.2 MB, clear CNMT associating it with the title) fails in standard NCA tools in November 2026 ("Invalid NCA header"), while the S1 control (`NCA3`) passes. The hexdump settles what T73 could not: **plaintext magic `NHR0` (version `01`) at +0x200**, a header format that S1 does not have (its header starts with `NCA3` at that point); the 0x400+ region (readable on S1) is encrypted here. It is a **new header format**, not only a missing read step: standard NCA tools will never recognize these NCAs without adaptation.

- **Title 0819 is almost certainly the firmware NCA (package2 + KIP, including FS), the analogue of the S1 0819-81x NCAs**: the exefs of available sysmodules do **not** carry 0819, and 5.2 MB fits a package2 blob. The accessible sysmodules therefore do not provide the FS module.
- **Three layers before the S2 FS code**: NHR0 parser (layout to reverse from the hexdump), S2 encryption (header + content + package2, not public), then INI1/KIP. Public web research on NHR0 and S2 NCA tools returned nothing indexed; the S2 scene lives under other names (SunriseOS already a secondary source in T3.2).
- **The scene does not solve the header format (web watch, 2026-12-04)**: no usable public solution. **Updated route hierarchy**: (1) RAM reading of the FS module via the `fsMemory` endpoint; the `.text` is already readable in its process, with no extra step; (2) on-console mounting of the BootImagePackage if the promoted session allows it (package2 layer to plan behind); (3) static NHR0 path, closed to date.
- **The scene-independent path remains RAM**: on a good boot, the retained `fsMemory` endpoint reads/writes chosen addresses of the FS process. If its range covers the module's .text section (not just the heap), FS code would be read from memory; reading the module from memory becomes possible again. Concretely: read a known heap object via the endpoint, extract a vtable pointer (it points into .text, the T-series RTTI technique), derive the module base, then read in blocks. Caution: blind read outside mapped regions = diagnostic death of the FS process (range-scan rule).

## Relay and persist exonerated: the variable is the session's FS history; two user failure families readable in the baseline (2026-12-04)

`logs/relay-persisted-reboot-fail` (persist+relay boot 17:25, without hard reboot since the 17:06/17:08 benches and the image install): 1/10, aliased witness, then 9/10 empty miss at the state=0xb4000/pin=0xa0000 plateau; attempt 2 already misses at start=0x60000/pin=0x40000. `logs/relay-persisted-hard-reboot-success` (next boot, hard reboot, same image, relay active): 9/10, plateau 0x60000-0x68000, pin 0x38000-0x54000. The 17:06 (`logs/20261204-160647-092Z.log`, 8/10) and 17:08 (`logs/20261204-160824-353Z.log`, 9/10) benches confirm the reference band of the test console: state 0x60000-0x70000 / pin 0x48000-0x5c000 → 80-90%. Both persist boots are on mains power: this A/B settles nothing on the mains question, which remains open.

- **The relay cannot touch the FS heap and is empirically exonerated**: UDP over ROP (`src/core/ipc/socket.js`), preallocated buffer, fire-and-forget without retry, no save access, no log between guard and trigger (`src/core/steps/alias.mjs`). The 9/10 boot with relay active closes the question. Do not investigate the relay or the persist path as causes of failure anymore.
- **The FS process survives relaunching the game; only a hard reboot resets its heap.** Carryover proof: `counter5=0x3a8470` on attempt 1 of the 17:25 boot, a value carried by the whole 17:08 bench, while 17:06 and the 17:28 boot start at `0x3a15c0`. The "usually 80%" reproduces in full on a fresh boot with the same image: the persist delivery degraded nothing.
- **The miss is a ratchet**: the miss path reads more (36 vs 25 IPC: cross-read, 10-block scan, two fresh storages) and makes the pool grow on each missed attempt (0x60000 → 0xac000 → 0xb4000 in the 17:25 run). A boot that misses its first attempts sinks. "STATE IS SAFE TO RESTART - no hard reboot needed" is a save safety message, not a geometry message.
- **Two user failure families, sorted by counter[0] from the first baseline line**: four user failure logs carry `counter[0]=0x15ec000` and `counter[6]=0x4ad4c0` (-0x100000 versus 0x16ec000/0x5afa10, constant over the 756 baselines of the test console): 0/12 attempts, all state levels, gates passed, empty miss. All successful user logs carry 0x16ec000. a second failure log (0x16ec000, state=0x94000) is the warm case = the 17:25 boot regime. Hypothesis to confirm by firmware/game versions: the 0x15ec000 family is a different build whose geometry is not targeted by the calibrated constants (marker 0x2340, ALIAS_OFFSET, schedules); no reboot will save it.

## The discriminator closes: the landing is observable by no readable array (2026-12-04, arm B)

`logs/20261204-155522-063Z.log`: run B (`[0,2,2,2]`, `DRAIN_HOLD_ALL`, zero yield) on a boot whose 0-charge witness aliased. Three arms with two drains both held (no chunk freed between the drains and the candidate), 7/7 each, intact canary, `original` readback 3/3, `DRAIN DIFFERENTIAL: identical` on all three.

- **The dead array is eliminated.** With no dead chunk, the copy rewrote no readable entry: neither the two held drains (28 blocks each, compared byte by byte by the differential), nor the candidate window, nor the canary. The hermetic A+B sequence closes the case: with a dead chunk (held bench, bench A) as without one (bench B), the shifted landing never touched a readable entry.
- **"Unowned memory" remains alone standing**: the landing lives in memory that no JS array covers (free chunks, transient wave buffers, unowned memory), invisible by construction to any payload read. The placement lever (sweep the aim downward with held drains, the probe as readback) remains the only constructive in-payload track; turning the placement model into prediction requires the FS binary.
- **The validity of a bench is judged by the witness, not by the counters**: this boot starts at `state=0x4000` with a carve `-4p` and its witness aliased, values judged "out of reference" an hour earlier. See the next entry for the correction.

## Two boots at state=0x4000, opposite verdicts: mains power remains an unsettled suspect (2026-12-04)

`logs/20261204-155049-023Z.log` then `logs/20261204-155522-063Z.log`: two consecutive boots after plugging in mains power start at `state=0x4000` with a candidate carve `-4p`, never seen before (previous boots 0x14000-0x24000, carve -24p). Calibration unchanged (c5=0x3a15c0). The first (mains) missed its 0-charge witness, first occurrence in the corpus; the second (unplugged during boot) aliased.

- **The void signature without drains exists**: the 16:50 boot missed its witness with exactly the signature of the arms (miss=total, intact canary, slots 9/9, no abort). A consumed free-list is enough to produce the void miss while holding nothing: "0 charge = aliased" was conditional. A missed witness invalidates the boot; the arms of that run are unread.
- **State does not predict the verdict**: same state, same carve -4p, opposite verdicts. The visible difference is in the copy waves' `pre=` (0x700 dominant on the aliased boot, 0x690 on the missed boot), the interior of the free-list at copy time. Never judge a boot on its baseline line alone.
- **The mains A/B remains open, clean protocol**: unplug before the hard reboot (not during boot; the 16:55 one was unplugged during boot, confusing condition), boot, read `Heap baseline: ... state=...`; then the reverse. Two boots, one variable. Until settled, mains remains a possible environmental variable alongside airplane mode.

## The byte-level differential closes the window hole: no readable array was rewritten (2026-12-04, arm A)

`logs/20261204-154336-866Z.log`: same `[1,3,3,3]` held schedule, but each probe folds its read blocks into a 64-bit digest and the miss path compares drain-1 versus drain-2 (28 blocks) then candidate versus drain-1 (10 blocks), three distinct arrays reading the same offsets of the same NCA. Witness aliased, three arms 7/7, 21 deposits accepted (trigger 0x2eec02), intact canary, cleanup 19/19.

- **`DRAIN DIFFERENTIAL: identical` on all three arms.** It is no longer "the header was not in the window" but "the bytes these reads return are intact": no entry serving these reads was rewritten, wherever its header sits. Hole #2 (rewrite outside the spill window) is closed for all readable surfaces, and the question "were we looking for the wrong thing" has its answer: no. A positive probe is no longer a precondition for trusting the probes.
- **Exactly two suspects remain for the landing**: the dead array of the yielded drain (closed before the copy, returned to the free-list, readable by nobody) and unowned memory (invisible by construction). The no-yield bench armed to settle the first: `DRAIN_HOLD_ALL=true` (held mode no longer frees the last drain) + `DRAIN_OPENS_SCHEDULE=[0,2,2,2]` (witness without drain, expected verdict `aliased` according to the response map; arms with two drains both held, zero dead chunk between the drains and the candidate). If this bench also comes out identical, "unowned memory" becomes the dominant hypothesis and the discriminator case closes.
- **The differential comparison is in the payload for good** (`findCacheAliasPrefix` returns `digests`, `firstDigestMismatch` compares, line `DRAIN DIFFERENTIAL:`): any future bench that holds drains gets the byte-level reading without extra IPC. A zero in the schedule is now a valid drain-free witness (`resolveDrainOpens` accepts it, verdict `skipped`).

## The held discriminator settles it: the shifted landing is in no readable entry (2026-12-04)

`logs/20261204-152046-484Z.log`: arm `DRAIN_MODE="held"` with `DRAIN_OPENS_SCHEDULE=[1,3,3,3]`, stop after readback, readback guard disabled. 4 attempts, 38 waves, ~21 s, `STATE IS SAFE TO RESTART` without hard reboot.

- **The witness validates the boot**: depth 1 held (yield included), `readback=aliased` at 9 waves. The arm misses therefore read as displacement, not as a hostile state.
- **The held-2 window is clean**: the three arms (depth 3, yield of one, two held ~14 KiB through the copy) install 7/7 steps, two arms in exactly seven copy waves, canary intact everywhere, margins 723-1522 µs, nominal trigger. The collision of run `125440` was therefore the dose (7 held, ~49 KiB), not holding itself. Updated response map: 0 charge = correct, 1 = canary collision, 2 held = clean displacement, 6-7 held = collision.
- **The displacement at 2 charges is deterministic**: 3/3 `original · miss=total · slots=9/9 intact`, and the 18-byte header is `absent` from all readable surfaces: ten candidate blocks, cross-read, ten blocks × two held drains (the `DRAIN PREFIX` probe, six probes total). No crash: the range-scan model did not trigger.
- **The signature of failing user boots is reproducible on demand**: empty miss, intact canary, intact slots, on a boot whose witness aliases. This bench becomes the validation instrument of every future fix: a fix that makes the arms aliased is proven here before being shipped.
- The run again illustrates pool growth under pressure: starting `state` 0x60000 at attempt 2, 0x9c000 afterwards; the 3 drains made the pool grow for the rest of the boot. One bench per reboot remains the rule. Cleanup 19/19 (the two held ones closed by the cleanup, as expected).

Three readings for what follows:

- **L3.2 closes on the observation**: the hypothesis "the landing lives in a neighboring storage entry" is dead as the main hypothesis: two neighbors carved, held and readable, and the header remains invisible. Carving with 0x600 arrays moves the landing deterministically but offers no readable witness of the landing point.
- **The pattern hunt is closed, not the witness question**: the broad branch ran the same day (`logs/20261204-152950-836Z.log`, same schedule, 28 blocks per drain via `DRAIN_PROBE_BLOCKS` = 448 KiB of spill per handle in case of rewrite). Fresh boot (baseline 0x14000), witness `aliased`, three arms 7/7 in healthy waves, readback `original` 3/3, `absent · blocks=28/28` on the six probes. No readable array key was rewritten: the byte-exact readback excludes it for the ten candidate slots, and the absence of abort on 6x28 reads also excludes it under the range-scan model for the drains. Three holes remain that the pattern hunt cannot see: the dead array of the yield-freed drain (drain-3, closed before the copy; the N=2 variant without yield would remove it), a rewrite of a primed slot whose header would sit outside the spill window (a differential between the two drains, zero preamble IPC, would detect it), and a write into unowned memory (free chunks, transient buffers of the wave itself, invisible by construction, the most plausible landing).
- **The placement lever is not dead, only its witness is missing.** The constructive track remaining in the payload is the reverse of the drain: sweep the aim downward (safe zone `[0x800, 0x2340]`, "nine aims at one magnitude" method) with two held drains so the write zone covers a readable held array, the probe serving as readback; each aim that touches an unprimed slot of a drain aborts under the range-scan model (diagnostic death, hard reboot), under the bucket it reads. Risk documented per aim. Beyond that, the observable no longer exists in the payload: the S2 FS binary remains the only path to turn the placement model into prediction.

## The aim above the calibrated one crashes, and chunk counting is not predictive (2026-12-03)

`logs/20261203-110645-254Z.log`, arm "guard-count": W10 sends a `cmd 7` to a single `0x301` path instead of its rename pair, and each attempt aims at `0x2670` instead of `0x2340`. The prediction was that the copy buffer would move down one `0x330` chunk in its slab.

**Explanation found on 2026-12-05, read before concluding**: the prediction was at the wrong granularity. See the "Switch 2 FS module analyzed" entry: `d = N*0x1000 - 0xCC0`, so `d` moves only by **pages of 0x1000**, never by `0x330` chunks. `0x2670` could not be reached. The lesson is not "counting chunks predicts nothing" but "count *slabs*, not chunks".

- **The gates hold with a faster handler.** Seven steps out of seven accepted on the first wave, margins 880 to 1389 µs, `canary=1/0x0` and `changed=-` everywhere. The *held* rule of `shape` (`start < trigger.start < end`) therefore survives a `cmd 7`, because its response remains behind the ~3 ms commit. It is a settled question, not a nuance.
- **The prediction is refuted.** Readback `original · miss=total · slots=9/9 intact`: `d ≠ 0x2670`. Two readings this log does not separate: `cmd 7` allocates a buffer per *request* and not per path (the count did not move, the header falls at `ALIAS_OFFSET + 0x330`, invisible to readback), or the geometry moved by something other than `0x330`.
- **The process dies during cleanup**, after the candidate cache was invalidated and checked original on a fresh handle. A crash therefore remains possible even when all gates pass and the readback is clean.

Three readings for what follows:

- **Do not move the aim anymore.** Above the calibrated value is closed twice: `0x29A0` exceeds payload reach, `0x2670` kills the process. The zone is not only unaligned, it is followed by a dereference.
- Chunk counting has no observable anymore: readable counters are quantized to `0x4000` and the only other lever was the aim. The model in `HEAP-PLACEMENT-MODEL.md` remains an explanation, no longer a prediction, and must not serve as a compass to choose an aim.
- After a log that stops without `STATE IS SAFE`, the repository rule applies as is: hard reboot, fifteen seconds on power, then check the save.

## Five server workers, so delays remain the only inter-session order (2026-12-03)

`T67` report on the S1 proxy (`01_FS.kip1`). Disassembly facts:

- `FUN_0x09C0` creates **five** threads on `LAB_0x2010` (`FUN_0x1A8800`, `0xC000` stack, priority `0x10`), and creation failure is fatal. Each dequeues with `FUN_0x1C3AA0` then processes inline via `FUN_0x1C3B60`.
- Reception is `SVC 0x43` `ReplyAndReceive` with **a single handle** per call (`FUN_0x1C69D0`: `x1=&local_4`, `x2=1`). It is therefore not a global queue: one session is served by one worker at a time, several sessions are served in parallel.
- The `0x3B` (59) capacity of `fsp-srv` is a cap of **sessions**, not objects. The group of 59 reservations does not touch it: `openReservationGroup` opens a session, converts it to a domain and houses the 59 objects inside (`wave/reservation.js:71`).
- `T63` is corrected: the "single consumer" of `0x3840` was wrong, there are five creation sites.

Three readings for what follows:

- `roleDelays` carry a function, they are not a leftover from before priorities. The roles occupy about ten distinct sessions for five consumers, so arrival order does not survive to the start of the handler. Reducing delays is a measurement to make, not a free simplification.
- The five-worker cap is the mechanism behind the `shape` gate: the wave opens more sessions than the server serves, the requests queue behind the ~3 ms commit, and that is what makes the guard and trigger spans overlap.
- Service of a session is FIFO internally, but nothing orders inter-session. Every experiment that moves a role in time therefore measures a bias, not a guarantee.

## No counter sees the 0x330 chunks, and the wave returns its footprint (2026-12-03)

`logs/20261203-104811-457Z.log`: same settings as the run 40 minutes earlier, only the printing of counters 4 and 9 changes. Fields 3, 4 and 9 are the three the map designates as "buffer manager", therefore the heap that carries the path buffers and the `0x330` slabs. They are read at the four instants of each wave: 73 waves, 292 samples.

- **Field 4 is dead**: `0x0` on all 292 samples. Do not read it anymore.
- **Field 9 is quantized to 0x4000**, like field 3: all its deltas (`h-b`, `p-h`, `a-p`) are multiples of `0x4000`, plus a jump of `0x1C000` between `pre` and `after`. Neither can therefore see a one-page slab cut from an already owned block. Fields 6 and 10 remain unprinted, but they designate the system buffer pool, not the FS process heap.
- **The wave returns exactly its footprint**: `c9` equals `0x1F48000` at the `after` instant of all 73 waves without exception, and its `before` state has only two values (`0x1F30000` 63 times, `0x1F2C000` 10 times). Teardown is complete and nothing leaks over 73 waves, which removes the hypothesis of slow heap growth between attempts.

Three readings for what follows:

- Do not relaunch the fine counter hunt: it is done, and the four instants already existed in the payload. The only experiment that can still count chunks is the one that changes the allocated number (W10 in `cmd 7`, aim `0x2670`), and it costs a composition change.
- The run gives 6 aliases out of 8, versus 8 out of 8 for the identical run of `logs/20261203-101227-730Z`. Fisher gives p ≈ 0.24, so nothing separates the two, but the 0 µs arm accumulates 17/19: a 100% miss rate over eight attempts was not a property of the setting.
- A miss is not always diagnosed. Attempt 4 has waves indistinguishable from the winning waves (`changed=-`, `canary=1/0x0`, `pre` in range) and ends in `miss=total`; attempt 1 has the opposite profile, `changed=canary` on seven waves and unreadable canary. The gates are not enough to explain both failures.

## The 0 µs trigger and the 0x600 floor give 8 aliases out of 8 (2026-12-03)

`logs/20261203-101227-730Z.log`: 8 attempts, 8 aliases, 0 `original`, 0 `displaced`, 73 waves (16 pin and 57 copy), one single wave rejected then replayed (attempt 7, step 5, `margin>=300=1, no-abort=1`). Settings: `trigger=0µs`, `CACHE_FLOOR_SCHEDULE = [[0x600, 0x600]]`, drain off, groom 0, `pinCost=6960B` and `group=0x2ff0` on all eight attempts. The run stops at the alias: it says nothing about discovery or promotion.

Three readings for what follows:

- The `0x600` floor removes `pre-release` rejections: zero out of 73 waves, while accepted waves display `pre=0x690` or `pre=0x700`. This is the direct confirmation of the entry "the cache floor was the only cause of pre-release rejections". Do not read `pre=0x690` as a wave below the threshold, it is above the configured floor.
- The 0 µs trigger no longer causes `no-abort` rejection: the only lost wave is lost on `margin` *and* `no-abort` at once, so on a tight window, not on a late trigger. A `no-abort` rejection alone remains the symptom of the 2000 µs arm.
- The canary remains blind: `canary=1/0x0` on all 73 waves. It discriminates nothing and must not serve as judge.

## Counter 3 is quantized to 0x4000 and the group of 59 never cuts a slab (2026-12-03)

Two aggregations over the 4651 `WAVE STATE` lines of `logs/` change the way to read a wave:

- `c3` at creation of the group of 59 (`h-b`) equals `0x0` on **4646 waves out of 4651**, and `0x4000` on the other five. The group therefore never cuts a slab: class `0xD0` always has a reservoir of free chunks, and release returns chunks to the class free-list, not pages to the page heap.
- All observed `c3` steps are multiples of `0x4000`, including in the release → end window (`a-p`, flat on 4473 waves). A cut of one to three pages is smaller than one step: the flatness of `c3` does not prove that no page was cut, it proves that no 16 KiB event took place.

Working consequences: no `c3 +3p` guard can condition the group creation (it would reject the whole corpus); `c3` serves to see large events (`candidate -0x18000`, `readback-baselines -0x28000`), not the geometry of 1 to 3 pages. Do not relaunch a placement track on the sole flatness of `c3`. The detail and the two remaining arithmetic readings are in [`HEAP-PLACEMENT-MODEL.md`HEAP-PLACEMENT-MODEL.md).

## fsp-srv is not single-threaded, and the shape gate becomes the mechanism (2026-12-03)

`HOW_IT_WORKS.md` and `WAVE-MECHANICS.md` claimed that `fsp-srv` processes its queue in order, single-threaded. Three facts from the repository say the opposite: the allocator is under a global lock (`DAT_7100fd2b90`), the slot table under a lock and the reference counters in `ldaxr/stlxr`; `FINDINGS` explicitly says that BC saves allow overlap while `DirectorySaveDataFileSystem` refuses it because `m_accessor_mutex` serializes; and the `trigger delay = 0 µs` arm aliases 3/3 while the `2000 µs` arm is rejected 5/5 by `no-abort` (`logs/20261202-154843-324Z.log`). Aggregated over the whole corpus: 6 aliases out of 8 attempts at `0 µs`, none rejected; 8 rejections out of 8 at `2000 µs`.

Consequence: the guard path chunks can be alive during the copy, and reception order no longer determines execution order. This is what the only arithmetic solution of `d = 0x2340` requires: the `0x330` slab is one page of five chunks, the buffer is the fifth (offset `0xCC0`), so **four `0x330` chunks are alive** at allocation time, and the array is chunk 0 of a slab located exactly three pages above the base of that page. The "two-page slab, nine chunks" variant produces no solution (`0x330 * 9 = 0x1CB0`, not `0x1CC0`): it is removed. Detail in [`HEAP-PLACEMENT-MODEL.md`HEAP-PLACEMENT-MODEL.md).

The holder of the four chunks is not identified, and the test through the aim is closed: two chunks removed predict `0x29A0`, beyond payload reach (`0x27ED`), and a shift of `0x330` is not a multiple of `0x90`, so a shifted aim falls **inside** the array if the model is wrong. The only reachable test is `0x2670` (one chunk less) in the arm without W10, already measured at 0/10 on `0x2340`. The arbitration and the risk are in [`HEAP-PLACEMENT-MODEL.md`HEAP-PLACEMENT-MODEL.md).

## One more IPC in the wave preamble costs aliases (2026-12-03)

Adding a `cmd 1009` read before opening the reservation group gave 4/8 then 4/8 (`logs/20261203-090443-705Z.log`, `logs/20261203-091355-471Z.log`); with the read removed, two runs without reboot returned 7/8 then 8/8 (`logs/20261203-091920-802Z.log`, `logs/20261203-092114-552Z.log`), i.e. 8/16 versus 15/16 (one-sided Fisher p ≈ 0.008). The session setup itself is constant: `-0x1c0`, `pages=none` on all sixteen openings, successes as well as misses, so it is not a measurable chunk theft. The two instrumented runs carry canary read failures (`readfail=7` on `091355`, and the `6/7`/`7/7` of `090443`), the clean runs none, but five of the eight misses carry none: the disturbance affects the window and placement, not only the read.

Rule: no instrumentation in a wave preamble without A/B, and session setup is not measured at the cost of one IPC per wave. On this composition (warmup=0, trigger 400 µs, drain transient), the clean reference is 15/16, not the 73% of the mixed corpus.

## Pin cost and tick frequency are no longer constants (2026-12-03)

Two build-specific numbers are now measured instead of written. What the next agent must know to read a log:

- **`pin-cost` is no longer an equality against `config.mjs`.** `learnPinCost` (`config.mjs`) records the first plausible measurement as a candidate and adopts the value only on the second identical measurement, then locks it for the attempt and the following ones. Consequences: on 23.0.1 nothing changes (`cost=6960B (expected 6960B)`); on another build, the first pin wave is **rejected on purpose** and reads `cost=7200B (first sample; the next pin wave has to reproduce it)`, the second `cost=7200B (learned; the configured 6960B was a prior)`. A rejected `pin-cost` is therefore no longer necessarily a dead run: it may be the confirmation in progress. But **a `learned` value invalidates `d`**: the derivation `deriveMarkerOffset` takes `persistentBytes`, so a build whose pin weighs something else receives an aim *computed by a never-proven formula* (`0x2340` was exact only by coincidence on 23.0.1). Re-probe by aim scale before trusting an alias on such a build.
- **The tick frequency is measured at startup** (`calibrateSystemTickFrequency`, `time.js`): 3 × 10 ms of `SleepThread`, we keep the shortest sample (sleep never returns early, so the rate can only be overestimated), and we adopt it only if the deviation from the default (31.25 MHz) exceeds 2%. Log line: `Tick frequency: …`. If it says *replacing the built-in*, **all µs in the log are on the scale of the measured rate** and cannot be compared to those of a log where the default was kept.
- Code corollary: the wave poll guard timeout is in µs (`ticksToUs(...) > 15360000`) and no longer in raw ticks `480000000`. `SYSTEM_TICK_FREQUENCY_HZ` is mutable in `offsets.js`, but `__CIVSWITCH_CORE_API__` captures a copy at bundling: do not read it via `coreRuntime` from an ESM module, it would see the original value there.

## The derived marker is inert on the calibrated build (2026-12-02)

`logs/20261202-164653-789Z.log`, 8 attempts, `stop=alias`: **6/8 aliases**, all eight `Pin:` lines carry `marker=0x2340 (derived)` with `cost=6960B`, no `displaced`, and the run end says `STATE IS SAFE TO RESTART`.

- The derivation `pinCost + SLOT_SIZE + 0x10` runs and gives back exactly the constant: the only build-specific number has left the calculation path.
- The rate remains in the reference (75% here, 72.5% on the scale corpus).
- This run does **not** prove portability: on this build the two terms coincide, so nothing distinguishes "computed" from "hardcoded". The formula rests on the adjacent `[buffer][pin][array]` model and would be proven only on a build whose pin weighs something else.
- The two misses have `canary=0/7`, like the six successes: the canary remains blind, which confirms once more that it discriminates nothing.

## Wave composition is part of the calibration (2026-12-02)

`logs/20261202-163009-094Z.log`, arm `workerRoles` without W10, 10 attempts, ten identical: `steps=7` (the copy passes), `canary=0/7`, `alias=original miss=total`. Zero aliases out of ten, where the same wave gives 8/8 and 14/16 half an hour earlier. It is therefore not the 28% draw, it is a second failure mode, systematic, triggered by removing a single participant.

- W10's rename is **necessary** for the alias. Removing it does not cost a few points of rate, it removes it.
- W11 cannot be removed: it signals `guardLaunchedGate`, on which the trigger waits, and it samples `earlyHole` in the abort flags.
- `wave.mjs` now builds `guardResults` from the active roles, like the fillers list. Without it, removing a guard left `paths` reading an absent frame and rejecting all waves: it is the rejection we already had twice, fixed before it cost a round.

Two readings remain possible and the instrument does not separate them, because a miss is silent: either the rename prepares the chunk that the buffer comes to fetch, or removing an actor shifts the geometry (`d`) and the fixed aim misses. In both cases the consequence is the same and it is more important than the mechanism: **any modification of the wave composition invalidates the aim**.

This is what makes rounds that touched the wave (canary length, guard delays, warmup) hard to re-read: they may have changed `d` in addition to what they claimed to measure. Corollary for the future: a constant `MARKER_OFFSET` is valid only for a frozen composition, and a calibration procedure (measure `d` by an aim scale under the array, safe by construction) becomes a first-class building block if we want to be able to
change the wave.

## The race is required by the shape gate, not by chance (2026-12-02)

Two attempts to move a competitor out of the window, two rejections, and the same cause: `qualifyOverlap` (`src/core/wave/orchestration.js`) requires that **each** `overlapRole` *starts before the trigger*, and finishes after it for the `throughRoles`. The roles concerned are `commit`, `frag0-3`, `canary`, `guard0`, `guard1`, and `OVERLAP_COUNT` equals 8 on this profile.

- `guardDelays[0] = 2500µs` (W10 after the trigger): 8 attempts, 0/8, all rejected `gate rejects: shape=5 · overlap missing: guard0=5` (`logs/20261202-155724-716Z.log`). No step accepted, so nothing on placement.
- Shortening the canary runs into the same rule: it must be in flight before the trigger, and it is also the pin window (`pinWindowOk`), measured `24/24` contained versus `0/24` for the W1 bottleneck.

Consequence for any "remove the competitor" track: it requires changing `overlapRoles` or the `shape` gate, so changing the wave itself, since concurrency is the mechanism and not an accident. A comparison with the corpus then loses its reference.

Two instruments failed in a row on the order axis, and both failed at the gates, never at the measurement. The fork "is allocation order causal" cannot be settled in the current wave.

## The canary holds the pin window, and the bottleneck is too short to replace it (2026-12-02)

Measured on `logs/20261202-152330-519Z.log`, first run with the measurement of both references (`bottleneck` added in `wave.mjs`, with no effect on the gate):

- `Pin: waves=2 · qualified=yes · cost=6960B · window: canary=contained (start+701µs, slack+1185µs)`, the pin fits inside the canary span.
- `bottleneck=not-contained (start+1407µs, slack+-5355µs)`, the pin finishes **5.3 ms after** the end of the 64 KiB read. The W1 bottleneck therefore cannot serve as a window for the pin, and the idea of shortening the canary path died with it: it is the long path lookup that opens a multi-millisecond window, the 64 KiB read does not open one.
- Unverified corollary but consistent with the wave geometry: a pin of several milliseconds that fits in the canary means the pin starts and finishes well after W1. The gate `margin>=300` (W11 starts before the end of W1) is then satisfied for a structural reason, not for a race reason. To confirm with a duration measurement per role, which does not yet exist in the logs.

Pin arithmetic (to keep for any placement track): `d = 0x2340` with pin, `0x810` without, and `0x2340 = 0x1B30 + 0x810`. The array is therefore **glued to the end of the pin** (this is what makes `d` stable to the byte), the path buffer is cut `0x810` before the pin, and `0x810 = 0x310` (residue of the `0x330` chunk) `+ 0x500` (unknown, no class). The fragility is this `0x500` jump, not the offset we aim at: it is what a grooming must make reproducible.

## L3.2 drain hits the cap of 9 concurrent storages

First console run of the drain (`logs/20261202-095749-815Z.log`, `DRAIN_MODE="on"`, six attempts): all six stop on `verdict=storage-open-failed` at the eighth drained opening, `deltas=+0x0` on the seven successful ones. The mechanism and its safeguards held: stop before the candidate, cleanup 24/24, next attempt clean, same verdict six times.

- The 0x600 free-list is **deeper than 7**: the seven openings all consumed a free chunk without ever cutting a slab. The morning bound (≥ 3) rises to > 7, out of reach of a single session.
- The cap was already known from the discovery phase: the 47 `storages prepared` lines of all logs all say `6/8 … stopped=storage-open-failed-at-7`. The **tenth** concurrent opening of a content storage on the root session fails, always, whatever the state (drain: storage + auxiliary + 7 = 9 open; discovery: 3 + 6 = 9 as well).
- The c3 level does not empty the 0x600 free-list: attempts 4-6 warm up at 0xbc000 and the seven openings still find free chunks. Free-list depth and watermark are independent.

Follow-up (2026-12-02, same day):

- The raw error code of the failed open is logged (`openContentStorageDiagnostic`, `open-error=` field of the `DRAIN:` line).
- `DRAIN_MODE` has three values: `off`, `strict` (stop before candidate, measurement mode) and `best-effort` (consumes what it can and continues toward the candidate, including zero openings). Best-effort makes the drain **passing** on any firmware, cap or not: the candidate position becomes different but consistent, and a single run will measure whether the calibrated `d` survives the shift.
- Hunting another class 0x600 vehicle on the S1 KIP is a dead end (`RE note T61`): no established 0x5A0 request site, path buffers are transient, `OpenContentStorage` allocates only 0x20. The alternative vehicle requires the S2 binary.
- **The very premise of the drain is weakened by T61**: nothing proves that opening a content storage allocates the 0x5A0 array; the open costs `c5=-0x1b30`, the same value as the counted reservation of the pin, which a FINDINGS entry already describes as "a counted cost, not a footprint". The array may be created **lazily on the first read**, not at open. In that case the drain run consumed no 0x600 chunk and the conclusion "depth > 7" is conditional, not established. Free discriminator on the next best-effort run: compare the `OPEN: label=candidate` line with the morning one at the same c3 level; identical means the 7 opens moved nothing (lazy arrays). If so, the correct variant of the drain is open **+ a small read per storage** to force creation of the array (at the cost of block fills, the risk the L3.2 plan anticipated).
- Remaining levers without the S2 binary: the multi-session drain (test of per-session versus global cap), then the variant with reads if the arrays are lazy.

Second run (`logs/20261202-102615-408Z.log`, best-effort, 6 attempts):

- The refusal of the 10th storage is a real service result: transport 0x0, cmif **0x328e02**, identical six times. Module 2 (FS), description 6471, absent from the public S1 table (Atmosphere names 6450 `PortAcceptableCountLimited` and 6709 `OpenCountLimit`, the 6466-6599 hole has no name): probable S2/23.x addition. The exact name remains to be confirmed; the behavioral attribution (cap of concurrent openings, 9th open, 10th refused, reproducible on all runs and both code paths) is solid.
- Best-effort as implemented sabotaged itself: the 7 drained handles occupied the whole budget, so the **candidate** was refused in turn (`candidate-storage-open-failed`), zero copy waves out of six attempts. Fixed the same day: on any incomplete termination in best-effort, the drain yields one handle (`yielded=1` in the `DRAIN:` line); the freed slot is exactly the candidate's. Strict never yields.
- The drained opens still do not move c3: twelve attempts accumulated over two runs, identical `state` before/after. If the 0x600 array is created on the first read, the drain without read consumes nothing; the discriminator (`OPEN: label=candidate` line after drain) waits for the next run.
- Clue for "per session": the game also holds open storages, and our session still admits exactly 9 concurrent ones; a global cap would count them. It leans per session (or per storage-ID); the multi-session test remains the discriminator.

Third run (`logs/20261202-104031-882Z.log`, best-effort with yield, 6 attempts), the experimental verdict arrives:

- **The drain without read does not consume class 0x600.** The candidates of attempts 2-6 cost `-0x18000/-24p`, **identical to the undrained regime**, and c3 did not move a notch during the 7 opens. Open does not create the array: it is created on the first read (T61 hypothesis confirmed behaviorally). The readless drain is therefore **useless for its objective**; the correct variant requires open + one read per storage.
- Anomaly of the first opening: candidate 1 at `-0x1c000/-28p` with `c5=-0x1bf0` (+0xc0 versus `-0x1b30`), the only divergence, unexplained.
- **The drained regime poisons the window**: 0/6 aliases, 41 copy waves all rejected on `changed=canary` (the canary collision, same signature as attempt 3 in the morning, but systematic), 5 waves burned at step 1/7 per attempt. The volume held by the 6 handles is visible in the before-alias: `c5=0x3905e0` versus `0x39a900` undrained, i.e. `-0xa320 = 6 × 0x1b30`.
- Confounded with the **state level**: baseline 0xcc000 (record), warmup at 0x9c000-0xa4000, but the previous success at 0xdc000 (threshold lore) would rather exonerate the level alone. Discriminator: a witness run **drain off at the same state level**, then a reboot + drained run. If the witness passes, it is the drain that poisons; if it also fails, it is the day's accumulated state (each run leaves the watermark higher: 0x60000 in the morning → 0xcc000 at 11:40).
- The c3 chain also closes in the drained regime: 0xa4000 → -0x8000 (control fills) → -0x18000 (candidate) → -0x28000 (baselines) → 0x5c000. The cost of control fills varies with the level (0x2000 at 0x8c000-0x90000, 0x8000 at 0x9c000-0xa4000): yet another non-proportional c3 step.

Transient run (`logs/20261202-105318-118Z.log`, 2 attempts before the guard stop), three major results:

- **The read is the real consumer.** Each open+read costs exactly `-0x18000/-24p` of c3, the very signature of the candidate's open+prime bracket. The candidate's `-24p` is decoded: it is the read (array creation + block fill, absorption of the buffer manager reserve), not open. Five reads empty the reserve from 0x84000 to 0xc000, the sixth yields -12p, the seventh +0x0 (reserve exhausted). Release restores it (before-alias 0x8c000). `c5=-0x1b30` per open+read, unchanged: the read consumes no counted volume.
- **Release kills the poison.** Zero waves rejected, zero canary collision in copy, 7/7 steps at one wave each, twice; the healthiest copy phase ever measured.
- **Placement is now deterministic and shifted.** 0/2 aliases, both `original/total`, slots 9/9 intact: with 6 chunks consumed by the reads, the candidate array sits at chunk #7 of the free-list, and `d=0x2340` no longer matches. Variance is dead: systematically wrong, as predicted. The "2 useless readbacks in a row" guard stopped the run cleanly.
- Anomalies: `c9` moved once (0x1f48000 → 0x1f40000, first variation of the day, during the attempt emptied to zero); attempt 1 emptied the reserve completely (0x84000→0x0), attempt 2 only to 0x24000 (higher start, 0xcc000).

Cross-check of 2026-12-02 (unanchored independent reading + red team): the transient run miss keeps **two live hypotheses** that nothing separates yet: the candidate position shift (LIFO arithmetic: ~chunk #7), or the post-release state of the pools (6 arrays + blocks returned before the waves). No log observes the array address. The claim "readless open consumes nothing" remains a strong inference (c3 is a watermark, not an inventory), and the level rule keeps a measured exception (`-0x1c000` at c3=0x9c000 in the 10:40 run).

Both opinions converge on the decision: **the Level 2 sweep is premature.** The miss is `total` (slots 9/9 intact), not `displaced`; the plan gate ("no serial sweep without observed displaced") is not crossed, and a shift of unknown magnitude can exceed the sweep's 0x5A0 band. Discriminating and cheaper move: **dose-response in N** (`DRAIN_MAX_OPENS` = 1, then 2, 3) at fresh state. If the miss follows N, the position/pools hypothesis gains structure and the sweep centers intelligently; if N=1 already misses (N=1 ≈ neutral position: the single read handle is immediately yielded), it is the transient cycle itself that breaks the landing and the sweep would have gone into the void.

Strategic consequence: the transient drain is a **functional placement control primitive**: N read storages shift the candidate array by about N free-list positions, deterministically, without poisoning the waves. But calibration of the new `d` is not yet the solved problem: first the dose-response, then decide on the sweep (Level 2) accordingly.

Witness run (`logs/20261202-104342-160Z.log`, drain off, **same level**: warmup 0xa4000, baseline 0xb8000): **5/6 aliased (83.3%), zero rejected copy waves**; the 12 `changed=canary` are all warmup waves (normal). The drained regime at the same level: 0/6, 41/41 waves in canary collision.

**Verdict: the poison is the drain, not the state.** The drained handles held during the copy break the window; the 0xa4000 level is exonerated (29 of the 30 copy waves rejected on canary collision; correction of the 2026-12-02 cross-check: the initial "41/41" also counted the 12 warmup waves, whose `changed=canary` is normal). The readless storage vehicle is dead on all three fronts: it does not consume class 0x600 (arrays created on first read, cf. T61), it poisons the window when it holds, and it is capped at ~7 handles. Any follow-up goes through a **transient variant with reads**: open + read N storages (arrays and blocks consumed), candidate (position N+1), then closing the N storages BEFORE the waves, no more volume held during the copy. Without proof that this variant lands, L3.2 is parked, in line with the plan logic (Level 3 was to follow only if the Level 2 sweep was not enough; yet no `displaced` has ever been observed over 119 attempts).

Transient run N=1 (`logs/20261202-111825-187Z.log`, `DRAIN_MAX_OPENS = 1`, guard at 4 readbacks, six attempts): the cycle is exonerated, and the credit is not proportional:

- **N=1 is neutral numerically.** The candidate opens at the exact `state=` the drain saw (`0x48000` five times, `0x44000` once): `close` credits before the candidate open, so the budget is that of a drain off run. 6/6 `aliased`, zero rejected waves, zero server refusal, 7/7 steps on each attempt, `STATE IS SAFE TO RESTART`. The open+read+close round trip therefore does not break the landing: the N=6 run miss comes from **depth**, not from the cycle.
- **The debit is real, the credit is flat-rate.** Attempt 1, reserve already exhausted (baseline 0x14000, `pin-group` 0x0→0x0): the read debits only `0x4000` and `close` still credits `0x18000` (candidate opened at 0x18000 on a reserve left at 0x0). On a low budget, the round trip manufactures margin. Never read a dose as a sum of deltas: compare `state=` before candidate open to the entry budget; the expected gap for N is `-(N-1) × 0x18000`.
- **The alias lands at c3=0** (`before-alias` 0x0, 0x8000, 0x4000). No minimum level is required: the c3 level is not the placement variable in any sense.
- Statistics: 6/6 against a baseline of 5/6, `P(6/6 | 83%) = 0.33`. This run proves the absence of degradation, not an improvement.
- Next step: `DRAIN_MAX_OPENS = 2`. Verifiable prediction in the log: `drain-1` and `drain-2` at `-0x18000`, yield of 1, candidate opened at `entry − 0x18000`, and the line `DRAIN: released 1 storages` must appear. 6/6 expected if the dose is tolerated; a drop confirms that churn cannot serve as a depth lever.

Transient run N=2 (`logs/20261202-112613-804Z.log`, `DRAIN_MAX_OPENS = 2`): the dose passes, the copy breaks, and the previous verdict falls:

- The four plumbing checks hold across the six attempts: `drain-1` and `drain-2` at `-0x18000`, yield of one charge, candidate opened at `E - 0x18000`, `DRAIN: released 1 storages` line present. The knob does what it announces.
- **The copy phase is destroyed**: 2 steps installed out of 42 possible, 35 waves for six attempts, all failed steps rejected on `changed=canary -1/0x…eea02`, five waves out of five. No readback: the run ends `no-readback=6`.
- **Correction of the verdict "the poison is the held drain".** At N=2, nothing is held during the waves (the `released` line precedes the copy) and the window remains poisoned. The poison is the **candidate position**, not the live sessions; the reading of `104031` was confounded by the fact that the readless drain moved nothing there, the only difference then being the held handles.
- **The response is not monotone**: 0 charge (N=1) → clean copy, 6/6 `aliased`; 1 charge (N=2) → canary collision on all waves; 6 charges (N=7, `105318`) → clean copy, `original` 2/2. The candidate shift is therefore **quantized**, and the "clean and wrong" point exists: it is the configuration to calibrate in `d`, not the neutral regime.
- The **level** explains nothing: clean cases cover `before-alias` 0x0 to 0x90000, the broken case sits at 0x18000. Only the shift remains.
- Protocol hole: no readback disarms the guard (`consecutiveReadbackFailures` counts only `original` and `displaced`, `src/core.js:252`), so a configuration that does not install the copy burns its six attempts without being able to stop.

Transient run N=3 (`logs/20261202-113341-312Z.log`, `DRAIN_MAX_OPENS = 3`): the ramp is finished, the copy is clean and the shift saturates:

- 4 attempts, **28/28 copy waves accepted** (one per step, 7/7 everywhere), 4/4 `original`, `slots=9/9 intact`, `miss=total`. The guard at 4 readbacks arms for the first time: the run stops by itself after four attempts.
- **The shift saturates at two charges.** N=3 and N=7 (`105318`) are indistinguishable: clean copy, `original/total`. The measured response is therefore: 0 charge = correct, 1 charge = canary collision, **≥ 2 charges = placed elsewhere**. Raising N teaches nothing more; the map is complete.
- **`miss=total` says more than an offset shift.** The readback covers the **ten** descriptors of the entry, indexed by `(offset >> 14) % 10` (`config.mjs:160`); none moved (`slots=9/9 intact`). The copy therefore wrote **outside the candidate entry**, not at a neighboring offset in the same block. Corollary: `d` will not be measured with an additional readback, a heap-side probe is needed.
- Probe implemented on 2026-12-02 (`helpers/alias-probe.mjs`, called only on the miss path): `findCacheAliasPrefix` rereads the **ten whole blocks** of `ALIAS_OFFSET` (`0x4000` each, not 16 bytes) and looks there for the 18-byte prefix the copy inserts, `CACHE_ALIAS_PREFIX` (`00 00 40 01`, eight `41`, then `01 00`). The `ALIAS PREFIX:` line returns `block`, `offset`, `delta` and `descriptors` on a hit, `absent · blocks=10/10` otherwise. Hypothesis tested: the copy wrote **inside the page the readback can read**, but not at `MARKER_OFFSET`. An `absent` kills this hypothesis and places the copy out of reach of the candidate handle; `d` will then require another probe, not one more readback offset.
- Probe verdict (`logs/20261202-114943-814Z.log`, N=3): **4/4 `absent · blocks=10/10`**, and 4/4 `Storage handle cross-read: state=unchanged`. The hypothesis "the copy wrote in the candidate page, at another descriptor" is **dead**: the copy is invisible from the two only readable handles after the copy. `absent` is therefore the calibrated negative witness of a miss, not a probe failure.
- Remaining possible origin: the **entry of a released storage**. The cache metadata survive `close`, the handle disappears, so the page becomes unreadable. Discriminator: at N=2, do not release the drains before the copy and reread their `ALIAS_OFFSET` (ten blocks) after the copy. If one of them shows the alias, placement becomes deterministic *and* readable; if they remain unchanged, churn is unobservable by construction and L3.2 closes on this observation.
- Flat-rate credit, third confirmation: attempt 1, three closes credit `0x48000` while the reads debited only `0x4000` (`before-alias` ends at `0x30000`). On a low budget, churn manufactures margin; c3 is never read as a sum of deltas.

## Decoding c3/canary requires the Switch 2 FS binary, still blocked

Tried on 2026-12-02 on the S1 KIP as proxy (`RE note T60`: no handler for cmd 1009 in the S1 dispatchers, T57 had already noted it; only candidate `FUN_0x120d0` which serializes 16 qwords via `[impl+0x3E8]`, with no proven link to the id. Cmd 7 (canary) reaches dispatcher `0x138a0` case 7 → `GetEntryType`, but enumerating the returns does not statically exclude `0x94eeea02`). Re-check of the S2 module: NCA headers still invalid in the available tools.

Client clue in favor of the overwritten frame for the canary: the failed values all share the suffix `…eea02` with the pin trigger `0x2eea02`; a legal error code would not contain this pattern.

Consequence: do not retry the S1 decoding of cmd 1009. The solver proceeds on measured constants (stable to the byte) and the S1 class tables (T55) as a mechanism model. The real unblocking is a problem of access to the Switch 2 module: tooling capable of the S2 NCA format.

## A death during a wave forces a hard reboot on relaunch

The 09:35 run (`logs/20261202-083538-457Z.log`) stopped dead during the first warmup wave: the log freezes without verdict or cleanup. The 09:39 relaunch (`logs/20261202-083908-463Z.log`) then refuses the temporary save (`scratch-path-must-be-absent`, `result=0x00000000`) and returns `STATE IS UNKNOWN - hard reboot now`.

A crash without cleanup leaves the work path in place, and the absence guard turns this residue into a mandatory hard reboot. After a death during a run, a simple game relaunch is not enough.

## The opening trace fixes the run geometry

Measured on 2026-12-02 on `logs/20261202-082807-964Z.log` (5 aliases) and `logs/20261202-083406-215Z.log` (6 aliases), 12 direct-mode attempts, with the `OPEN:` and `WARMUP:` lines:

- `cost=6960B` on all twelve pins. The pin cost does not vary: it is a build fact, and `PINNING_ALLOCATION_BYTES` remains an exact guard. `cost=` had disappeared from all logs as soon as warmup passed to more than zero waves (the last wave's diagnostics overwrote those of the creation wave); fixed, it reappears.
- `WARMUP:` displays a **zero** gap before/after on all twelve attempts, `c3` as well as `c5`. Warmup allocates then returns exactly the same thing: it permutes the free-list, it does not fill it. Do not expect allocation shaping from it.
- `storage`, `auxiliary` and `pin-group`: `c3=+0x0` on all eighteen openings. No fresh slab cut, so the free-list already contained the three class 0x600 arrays and a complete class 0xD0 slab before the pin. This is the lower bound of what a drain (L3.2) must consume.
- `OPEN: label=candidate` returns **-0x4000 (4 pages) on the first attempt of a run** and -0x18000 (24 pages) on all following ones, two runs out of two; dead reading: attempt 1 of the 09:48 run (baseline 0xb8000) returns `-24p`. The real variable is the `c3` level at opening, see the bullet below. It is also the regime where alias misses concentrate (76.7% on the first attempt versus 89.7% afterwards, all logs combined), but the link with the candidate cost is not established.
- `pin-group` equals `c5=-0x2ff0` every time: the delta of the 59-reservation group is measured per run and confirmed at 59 × 0xD0.
- The heap does not degrade at this scale: baseline `counter5` goes from 0x3a15c0 to 0x3a8470 between a 70-wave run and a 66-wave one, and the second run starts six times from the same `c5`.
- The `-24p` cost follows the `c3` level at opening, not the attempt index. Attempt 1 of the 08:34 run started from a baseline of 0x14000 but its pin waves brought `c3` back to 0x4000: candidate `-4p` anyway. The 09:48 run settles it: its attempt 1 starts from a baseline of 0xb8000, post-warmup `c3` at 0x8c000, candidate `-24p`, and the same on the five following ones. The two known `-4p` have a post-warmup `c3` at 0x4000; the sixteen `-24p` a `c3` ≥ 0x2c000.
- `captureReadbackBaselines` filled slots 1 to 9 after the candidate counters, so outside any trace. Bracketed on 2026-12-02 (`OPEN: label=readback-baselines`, verbose, four IPC calls): **-0x28000 (40 pages) on the six attempts of the 09:48 run**, identical to the byte. The two control reads before the candidate remain outside the bracket but are read by difference: -0x2000. The combined control fills + baselines is therefore 0x30000, like the morning estimate, and the total span pin → alias entry is **0x48000 in both regimes** (0x8c000→0x44000 and 0x90000→0x48000 here, 0x48000→0x0 in the morning; 0x4000 in the `-4p` regime). The alias entry state is predictable: `Pin: state` minus the regime constant. Each `OPEN:` line carries its absolute range `state=A→B`.
- `c3` is not a filled-block counter: two control reads (including one whole block) move it only by 0x2000, the candidate open+prime by 0x18000, nine reads in nine distinct blocks by 0x28000. The steps are stable to the byte but not proportional to the reads: `c3` behaves as a cache manager watermark (limit), not a volume. Static decoding of cmd 1009 field 3 was tried on the S1 KIP (RE notes T60) without reaching the handler; it requires the Switch 2 FS binary (see the dedicated entry), and meanwhile the measured constants suffice for the solver on this console.
- The page-step field was written `slab=` in the 08:28 run build and `pages=` afterwards; `tools/analyse-runs.mjs` accepts both, so `slab=` logs keep their aggregation column.

Breakdown over the 113 direct-mode attempts: 80 aliases, 14 complete misses (no primed descriptor touched), 10 copy-phase failures (waves, but no accepted step), 9 without readback. No `displaced` anywhere. The per-warmup rate is 29/31 with `warmup=2` versus 47/57 with `warmup=6`, but the two series are separated in time, so it is not an equal-state comparison: `warmup=2` is sufficient, not proven better.

## An alias miss touches no primed descriptor

Measured on 2026-12-02 by `tools/analyse-runs.mjs` on the 40 direct-mode logs, 94 attempts:

- 64 `aliased`, 13 `original`, **0 `displaced`**, 17 without readback. No `displaced` either on the 138 readbacks of all logs since 2026-11-30.
- The thirteen failures display `slots=9/9 intact`: the 18-byte header reached no primed descriptor. A shift of 0x90 would have moved a slot and returned `displaced`, so it is not a position problem within the band.
- Success rate 83.1%; **75.0% on the first attempt of a launch versus 87.8% afterwards**. Part of the misses comes from a cold heap, not from `d`.

Consequence: `original` does not say "this candidate is wrong". Any loop that reads `original` as a bad offset advances randomly once in six, and the correction branch `d = candidate - 0x90k` never had an occurrence to validate itself. The observed failure mode is a placement that misses, not an unknown geometry: it is placement that must be made reproducible (drain class 0x600) or tolerant (several offsets in a single primed attempt), not `d` that must be swept.

Logging added for this on 2026-12-02:

- `· miss=hit|total|band|state` on the readback line, and `miss=`, `pinCost=`, `group=` in `ATTEMPT STATE:`.
- One line per opening: `OPEN: label=candidate|storage|auxiliary|pin-group|copy-group · c3=… · c5=… · pages=+3p`. `pages` is the page step of counter 3: a fresh class 0x600 slab is `+3p`, the path buffer's `+1p`.

`node tools/analyse-runs.mjs` aggregates both over all logs (rate, attribution, first try versus following ones, slab per opening).

## First successful hardware retirement of the pre-promotion endpoint (2026-12-02)

`logs/20261202-074748-580Z.log` is the first console run of pre-promotion mode. The retained endpoint passes its verification, then the log confirms `Pre-promotion checks passed`, `PID writes=none` and `identity snapshot=verified`. The diagnostic branch precedes Phase 3: no PID write or User storage verification was executed.

Cleanup reports `Candidate cache retired and candidate storage closed`, `handlesClosed=18/18` and `/hole absent=verified` with `handleClose=0`. The verdict `STATE IS SAFE TO RESTART` is emitted only after the strict guards for endpoint retirement, closing/cleanup, quiescence and memory release. The endpoint retirement callback therefore succeeded once on console; the log allows a normal relaunch, without hard reboot.

This measurement validates a successful hardware retirement, not retry reliability, PID 1 promotion or User storage access. Keep these untested paths distinct.

## The six-attempt pre-promotion mode can leave a dirty header (2026-12-02)

`logs/20261202-075434-820Z.log` does not finish the six attempts. Attempts 1 and 2 each use `warmup=2`, reach the pre-promotion point, verify the snapshots, retire the endpoint and finish cleanup.

Attempt 3 still qualifies the pin and the two warmup waves, and the alias passes 7/7. Then the address read guards reject the candidate before the root identity and before endpoint installation. The address header is already dirty: `dirty-address-header-without-endpoint` rightly refuses retirement, skips cleanup and requires a hard reboot. Attempts 4 to 6 do not run.

This run shows that `warmup=2` is not the observed blocker; repeated pre-promotion is not safe as long as a failure after writing the header but before the endpoint does not have a verified retirement. Do not relaunch this six-attempt mode before handling this failure path.

## The alias key must be aligned to the 0x4000 block

Measured on 2026-12-01 on `logs/20261201-210530-603Z.log`, `logs/20261201-211154-595Z.log` and `logs/20261201-211903-893Z.log`. The cache lookup compares a **block-aligned** read offset of 16 KiB, not the raw offset: a key whose tail is not zero never hits, even when all copy waves pass.

- `0x1286ABE00` (tail `0x3E00`): four steps out of five rejected by path validation, byte `0xBE` being invalid alone in UTF-8; the fifth writes only a NUL, readback `original`.
- `0x128680200` (tail `0x200`): five steps out of five accepted (`trigger=0x2eec02`), readback `original`, on two attempts.
- `0x128680000` (tail `0x0`): `aliased` on **ten attempts out of ten**, six steps instead of seven.
- The heap before the alias is identical in all these runs (`counter5=0x39a900`, delta `-0x6cc0`), so the array did not move: it is not a landing problem.

Decision: the offset remains fixed at `0x1400000`, seven steps. The arithmetic choice gained only one wave and added a heap dependency (the block the `storageHandle` caches before opening the candidate), it was removed. What remains of this campaign: `helpers/alias-header.mjs` counts the zeros in waves and refuses a header that does not survive path validation (`header-not-path-safe`).

## The blocker is bucket qualification, no longer the alias

On `logs/20261201-211903-893Z.log`, ten attempts, ten `aliased`. The window is not sterile (`caps=1`, `ptrs=10`, `blockPtrs=4`), the release search returns 1 to 10 candidates and 1 to 5 valid plans, then `qualifyCacheBucketPeriod` fails every time: `cache-period-prefix` and `cache-period-zero` pass their gates but burn two waves per attempt and the verdict remains "unqualified". The next lever is there, not in alias placement.

## The size classes are known, and the pin does not go through a class

The Ghidra export `0x1FA18C:96` and `0x1FA24C:192` (`ghidra/logs/FS_23.0.1_allocator.log`) contains both tables in clear text. The first is a range table indexed by `(size + 0xF) >> 4`, the second a class table with 4-byte entries `{u16 pages, u16 chunk}`, read at `+2` by `0x19E640`.

| Request | Class | Chunk | Pages per slab | Chunks per slab |
|---|---|---|---|---|
| `0x301` (path buffer) | `0x2A` | `0x330` | 1 | 5 |
| `0x5A0` (cache array, path node) | `0x33` | `0x600` | 3 | 8 |
| `0xD0` (`cmd 1200` object) | `0x0D` | `0xD0` | 3 | 59 |

The largest class is `0xAA0`. Above `0xBF0` aligned size, `0x19E640` skips the classes and calls `0x1A06D0` with `ceil(size / 0x1000)` pages.

Three consequences:

- The 6960-byte pin is above the threshold: it takes no chunk, it reserves **two pages**, `0x2000` of address space. The delta `PINNING_ALLOCATION_BYTES = 0x1B30` is a counted cost, not a footprint.
- `0x310` is the buffer chunk residue (`0x330 - 0x20`), not a distance to an end of block.
- `0x500` is no class, the table jumps from `0x490` to `0x4C0` then `0x550`. It reads as the rounding remainder between the pin's two pages and its counted cost: `0x2000 - 0x1B30 + 0x30`. There is no object to look for.

So `0x310 + 0x500 + 0x1B30 = 0x2340` is exact arithmetically and wrong mechanically: it is not a chain of three contiguous allocations. The no-pin mode (`0x810`) is another allocation configuration, not the same one minus the pin.

`T55`, `T56` and `T59` announce "2-page slabs" for class `0x330`. The table says 1. The independent control is class `0xD0`: it is the value 3 that makes `59 × 0xD0 = 0x2FF0` fall into a 3-page slab.

## The cache floor was the only cause of `pre-release` rejections

Measured on 2026-12-01 on six runs. With `CACHE_FLOOR_SCHEDULE = [[0x600, 0x600]]`, the copy wave churn equals `0x690` and **forty-two waves in a row are accepted**, one per step, seven steps, zero rejection. Two runs reached promotion in a single attempt and fifteen waves.

The entry "`pre-release` measures allocation churn" said that lowering the threshold would accept waves where the window produced almost no allocation. That is false: these waves are the ones that alias. The rejection was a threshold artifact, not a pressure witness.

Do not put pressure back, neither through the floor nor through additional warmup waves: it serves no purpose and costs irreversible `counter3` budget.

## The readback reads the ten slots and always returns slot 0

`ALIAS_READBACK_SLOTS = 10` is in production. The readback read the ten
slots only on failure: it returned as soon as slot 0 confirmed the alias, so the `slots=N/M intact` summary never appeared on a successful attempt. Fixed, and it now reads all ten.

Measurements of 2026-12-01, thirteen aliases out of nineteen attempts. These runs follow a hard reboot, so they measure fresh states and not a heap derived by previous launches.

- `slots=9/9 intact` every time. The copy touches only slot 0, never a primed descriptor, so promotion cannot fail on a dirtied array.
- The content read is byte-identical on all aliases (`5000000000000000d046552801000000`): same descriptor, same block.
- The verdict is `aliased` every time, so `k = 0`. `MARKER_OFFSET = 0x2340` is validated in production.

`nextMarkerOffset` (`src/core/helpers/util.mjs`) applies the correction `slot × 0x90` but is called nowhere: dead code with its host test.

## Discovery is blind by coverage, not by eviction

Search yield varies without discontinuity on the same configuration: 0, 1, 4, 4 then 17 modified links over six rounds. A descriptor eviction would be binary. Such a continuum describes coverage: the alias covers a `0x4000` block, and the number of heap pointers read depends on the captured range, hence on the attempt's address.

A probe rereads slot 0 after the copy, after opening the seven storages and after the 2 MiB capture (`probeAliasSlotZero`, `src/core.js`). On the two runs that displayed the line, the three values are `aliased`: neither the openings nor the capture erase the descriptor. The case that would truly discriminate, a blind run, has not yet been observed.

## Confirmed: the array prefilter rejects the alias's own array

`hasInvalidNativeRetainedArrayHeader` (`src/core/helpers/scan.mjs`) is the first test of an array candidate in the capture, before the tail guard. It requires six fields identical to those of the plan: `+0x00` and `+0x08` equal to `addressPlan.bytes[0..16]`, then `+0x10`, `+0x18`, `+0x20`, `+0x28` at zero.

Yet the copy rewrites the slot 0 key of the array it reaches, so this array can no longer resemble the plan. Verified outside console on `logs/20261201-170241-625Z.log`:

| Field | Plan | Array of `owner[0]` | Verdict |
|---|---|---|---|
| `+0x00` | `81c2050103220101` | `248d8000` | reject |
| `+0x08` | `7e7e7e7e7e7e7e7e` | `4000` | reject |

This array is at `0x1e81539e00`. It appears nowhere in the rejection log, and it is exactly the address the owner designates at `+0x48`.

Consequence: three runs out of six that evening lost a valid alias because no candidate array survived the prefilter. Promotion then fell back on an old array with a blank slot 0, when one existed in the window, which made success depend on luck.

Fix: owners already give their array address at `+0x48`. There is no need to search for an array by fingerprint in 2 MiB of capture, just read `0x5A0` at each owner address and apply `isSafeCacheTailOrCleanEntries` directly.

Caveat: we know the prefilter rejects, we do not yet know whether the tail guard would have accepted. The diagnostic reads only `0x120` bytes per owner, not the needed `0x5A0`. It is the only point to verify, and it verifies in one run once the prefilter is bypassed.

## Temporary save mounting fails once per launch

`createScratchTree` refuses when the scratch path already exists (`reason=scratch-path-must-be-absent; detail=result=0x00000000`), which kills attempt 1 with `warmup=0` and `before-alias=unavailable`. Attempt 2 succeeds with the same heap state, so it is not the allocator: the previous launch's cleanup leaves the path.

Five of the ten launches of 2026-12-01, none of the last three. Intermittent, one lost attempt when it hits.

## Command 1200 follows the per-session domain dispatcher

The CivSwitchFS packet is a type 4 HIPC request containing a type 1 domain message, the root object at offset `0x14`, then `SFCI` at `0x20` and command `1200` at `0x28` (`src/core/wave/reservation.js`). In FS 23.0.1, `FS_RouteHipcRequest` routes this type 4 to `FS_LockAndParseDomainMessage` with the session-specific dispatch pair, at offsets `+0x70` and `+0x78`. `FUN_71001c3270` is slot `+8` of the server vtable at `0x248548`, installed on the static backend instance `0xEEABB8`. It calls `FUN_7100003db0`, which returns a free slot of stride `0x88`; the function tests 60 flags indexed 1 to 60 and writes the pair there at offsets `+0x70/+0x78`, then `*param_3` at `+0x80`. The `fsp-srv` root registration also goes through `FUN_71001c3270` via `FUN_71001c2d50`, which reserves a slot and leaves 59 for domain objects; this reconciles the `0x3B` capacity reported by T7. In loop `FUN_7100003840`, the type 2 event goes to `FUN_71001c3cc0`; if the context has an object at `+0x68`, this function calls server slot `+8` (`FUN_71001c3270`) with the pair at offsets `+0x68/+0x70` and an identifier from `FUN_71001c2d20()`. It then attaches the created context. The producer of this preexisting pair remains unknown; it is distinct from normal root creation. F45 reports 59 successful responses with a domain object and a delta `0x2FF0`. Dispatch and the output callback now establish that a successful `cmd 1200` creates exactly one `0xD0` object and hands it back to the serializer; `59 × 0xD0 = 0x2FF0`. This delta therefore corresponds directly to the 59 objects, not to the stride `0x88` slot structures. The `cmd 1200` handler is now identified by the actual dispatch. The pre-domain pair of the `fsp-srv` service uses vtable `0x2485d0`, whose first slot is `FUN_7100005470`; this wrapper extracts the SFCI ID then calls `FUN_7100005580`. For IDs 1 to `0x514`, this dispatcher indexes the byte table `.rodata.1` at `0x1e0551`. ID 1200 uses index 1199 (`0x4af`), whose byte at `0x1e0a00` equals `0x4b`; the corresponding branch, `0x71000056d0`, jumps directly to `FUN_7100013260`. The separate branch `0x578` is command 1400. Thus, `FUN_7100013260` is confirmed as the `cmd 1200` handler, not only a candidate.

In this handler, virtual method `+0x448` on the service object goes through `FUN_7100085ef0` → `FUN_710009f190` → `FUN_71000b4620` → `FUN_71000b7ec0`. This last calls `FUN_7100056010(0xd0)`, initializes an object with its vtable at `0x24e6f8`, and returns it as a reference pair on output of `+0x448`. `FUN_7100013260` then transfers this pair to the response context through its virtual slot `+0x38` (the local pointer is reset to zero: it is an ownership transfer, not a copy). On failure, or if the transfer does not occur, release goes through the object's slot `+8`.

The lifecycle is also traced. The object starts with its counter at `+0xC8` initialized to 1. Slot `+8` of its vtable (`FUN_71000b7fa0`) atomically decrements this counter; on the last owner, it frees the internal references via `FUN_71000b8050`, then returns the `0xD0` bytes to `FUN_7100056080`. Allocation and release go under the global lock `DAT_7100fd2b90`; small block management also holds the heap lock.

Allocation goes through `PTR_FUN_7100258068` → `FUN_71000561b0` → `FUN_710019ac60` → `FUN_710019dfc0`. At startup, `FUN_7100000970` requests `0x1800000` from the memory manager, reserves a region of `0x200000` via `FUN_71001a9cd0`, then initializes the global allocator on it via `FUN_710019ac10`. The default path of `FUN_710019dfc0` uses the internal heap of this region; `0xD0` is served by the size-class allocator (`FUN_71001a2e00`, alignment `0x10`). The physical address of the region is a runtime result kept in `DAT_7100a2a9e0`. This path does not call the 8 MiB allocator `DAT_7100fd2bd8` of T39; possible backing sharing lower in the memory manager is not demonstrated.

The capacity of 59 is now consistent with the slot pool. `FUN_7100003db0` looks for a slot among 60 flags, indexed 1 to 60 and spaced by `0x88`; `FUN_71001c3270` calls it for each registered service pair. The `fsp-srv` root construction also goes through `FUN_71001c2d50` → `FUN_71001c3270`, so it takes a slot and leaves 59 slots for objects returned by `cmd 1200`. Insertion is attached under the locks of `FUN_71001c3010`; slot release goes through server slot `+0x18` (`FUN_71000042e0`). The exact count of 59 successes and delta `0x2FF0` are thus explained by two distinct structures: 59 `0x88` slots and 59 `0xD0` objects.

The fresh read-only Ghidra pass did not create a function at `0x13260` and found no direct code xref to this wrapper. The proof comes from following the indirect dispatch, not from a direct xref nor from the FDE/unwind entry. `FUN_71001c3940` passes a null input pair to `FUN_71001c39a0`; this does not prove that fields `+0x68/+0x70` of the event object are themselves null. `FUN_7100004630` (vtable slot `+0x38`) reserves one of the three static events, spaced by `0x78`, without clearing these fields. `FUN_71001c3890`, which marks a type 2 event, is called only by `FUN_71001c39a0`, itself called by `FUN_71001c3940`. Static xrefs of `FUN_71001c3940` lead to the `fsp-srv` and `fsp-pr` registrations in `FUN_71000032a0`, as well as to `fsp-ldr` in `FUN_7100003cf0`; their arguments do not provide the pair. The source of the non-null pair tested by `FUN_71001c3cc0` therefore remains unidentified. Do not conclude it is null from the single null argument of `FUN_71001c3940` alone. The non-null pair path observed in `FUN_71001c3cc0` remains distinct from the root registration proved above; its producer is not identified. This does not prevent tracing `cmd 1200`, which already follows the pre-domain root pair `0x2485d0` and its output callback.

Consequence for analysis: the rejection of unknown commands by the IFSP demux `FUN_710001ecb0` (cap 501) does not prove that `1200` is rejected. The confirmed backend path is `FS_ProcessBackendMessage` (`FUN_71001c3b60`) → `FS_InvokeCmifRequestHandler` (`FUN_71001c4ee0`) → `FS_RouteHipcRequest` (`FUN_71001c30b0`). For type 4/6 HIPC messages, the router loads the session dispatch pair at offsets `+0x70/+0x78`, then `FS_LockAndParseDomainMessage` (`FUN_71001c2e40`) calls this pair. The first slot of vtable `0x2485d0` is `FUN_7100005470`, which routes to the table dispatcher `FUN_7100005580`; entry 1200 there jumps to `FUN_7100013260`.

To distinguish from type 5 HIPC control: `FS_HandleCmifMessage` (`FUN_71001c3360`) also calls `FUN_71001c2e40`, but with a static pair that leads to `FS_ResolveCmifDomainRequest` (`FUN_71001c50d0`); its demux `FUN_71001c51e0` handles only ids 0 to 4. The other control handler, `FS_HandleDomainInterfaceRequest` (`FUN_7100018360`), goes through `FS_ConvertDomainObjectType` (`FUN_7100018470`), which handles 0, 1, 0x10 and 0x11. None of these control demuxes is the demonstrated handler of `1200`.

The `CmifDomainServer` vtable (RTTI at `0x254c98`) now clarifies dispatch after conversion to a domain. `FUN_71001c4bf0` obtains an available identifier via `FUN_71001c6120` (removal from the free list), then registers the session's preexisting pair (`+0x70/+0x78`) in the object table via `FUN_71001c63e0`, and then replaces the session pair with the domain server object and its secondary vtable at `0x254c80`. For a type 1 domain message, `FUN_71001c5930` retrieves the object and its vtable by identifier via `FUN_71001c6670`, then calls the first slot of this vtable with the CMIF request. So `1200` follows the pre-domain pair stored for the root identifier; `FUN_71001c5930` is the routing wrapper, not the handler. The producer of the root pair is also established: the type 2 registration event `fsp-srv` (type 0, created by `FUN_71001c3940`) goes through server slot `+0x30` to `FUN_71000043c0`; this function creates the object via `FUN_7100084d00`, associates vtable `0x2485d0`, then calls `FUN_71001c2d50`, which goes through slot `+8` (`FUN_71001c3270`) to install the pair in the session slot. The type 2 event branch carrying an already non-null pair remains a distinct path; its producer is not identified.

The `FindSwitches` scan found 26 resolved switches; its heuristics and earlier targeted scans did not expose dispatch `0x4B0`, because it is a destination table relative to `FUN_7100005580`, not a classic decompiled switch. The corresponding entry was resolved separately from byte `0x4b` of `.rodata.1` at `0x1e0a00`. `FindIndexedCall` had found only TLS cleanup calls at `0x1AA240`. `FUN_71000120d0` (`0x120d0`) prepares a response of at least `0x90` bytes and places 16 qwords there after a virtual call at offset `+0x3E8`, a shape compatible with `cmd 1009`. No static link associates it with this id; it is an oracle candidate, not an identified handler. The next step is to retrace the lifetime of the object allocated by the confirmed `cmd 1200` branch, its references, its pool and its synchronization operations; the handler and root pair are now located.

## Three deterministic safeguards for FS acquisition (2026-11-29)

Acquisition (S2-S5) writes no file data to the medium; persistent writes are the tree metadata (creations + `Commit`) and, at the S11 boundary, the 7 MiB dirty rewrite. The `T48` report (outside the repository) established three defects; C1, C2, C3 and C4a are carried in the work tree and validated on console on a nominal run (the exploit worked on the first try). Failure branches (forced non-null commit) are not tested:

1. **Transport ≠ reply.** `openFspSession`, `ipcFreeSpace`, `ipcGetEntryType`, `ipcCreateDirectory`, `ipcCreateFile` and `ipcCommit` ignore `sendIPC`'s code and read the packet with `cmifReply`, which does not check the `SFCO` magic. On a packet not sent, the buffer still contains the request: all return a non-null code except **`ipcCreateFile`, which returns 0 (false success)**. The false success is caught by the first `writeDirtyData` (file open then write at EOF), but the diagnostic is wrong and the tree can be committed without `commit_data`.

   Fixed: `ipcCreateFile` checks `transport` and returns `0xFFFFFFFF`. The `SFCO` requirement (C6) remains deferred: domain reply shapes are not checked.

2. **The dirty budget is not proven released between two waves.** The 7 MiB write uses `WriteOption::None` (`scratch.js:126-136`), not `Flush`: it remains deferred until the wave's `Commit`. **T44.1 is false on this point** (option 1 only concerns `ipcWriteFileChecked`). Yet the campaign rewrites 7 MiB before each wave and retries a wave whose `commit` gate failed (including a commit transport failure, read as 0xa). The measured budget is cumulative (~8 MiB): after a failed commit, the next rewrite can exceed it.

   Fixed without IPC: C3 refuses a flip whose `Commit` did not return 0, and C4a refuses the next rewrite (stop + existing cleanup). The recovery `Commit` (C8) remains bench-only.

3. **The 512 B unit is kept only by convention.** The only medium write of acquisition is aligned (`0x700000` at offset 0), but nothing in `writeDirtyData` enforces it.

   Fixed: entry guard in `writeDirtyData` (`size % 512`). Unaligned alias writes are cache writes **by design**: do not "fix" them.

C4b (stop after unconfirmed Commit in the address copy, `helpers/cache.mjs`) and C5 (explicit transport in `ipcFreeSpace`, `ipcGetEntryType`, `ipcCreateDirectory`, `ipcOpenFile` and `openFspSession`) are also carried in the work tree. C5 is verified outside console by stubs; C4b by review and `npm run check`.

A review of the three `writeDirtyData` calls then found a hole in the initial alias copy (`steps/alias.mjs`): unlike the canary and the address copy, its Commit failure could be counted as a soft rejection and followed by a new 7 MiB write. Fixed in the current tree: after the join and analysis, a `commitResult !== 0` becomes a hard failure and exits the loop before any rewrite. `candidateCacheNeedsRetirement` remains set from before the first copy, so the caller does not interpret the partial alias as retired. No recovery Commit is attempted.

After this stop, `stopWithCleanup` relaunches no wave or `writeDirtyData`. If cache retirement is not verified, `cleanupAllowed` refuses cleanup IPCs and the `/hole` handler stops before the IPC, leaving its handle open. If retirement is verified, the main cleanup still sends `DeleteDirectoryRecursively` then `Commit`; their effect after an unconfirmed wave Commit is not validated.

The `/hole` handler is called in the attempt's `finally`. If the main cleanup Commit is not confirmed, the fallback can send another `Commit` when `/hole` is absent, or redo `DeleteDirectoryRecursively` then `Commit` when it is present. It is an FS recovery, not a simple verification. A guard that blocked the whole fallback in this case was added, then removed after review: it disabled the safety net exactly when it serves, left the independent handle open, forced `safeToRetry` to false, and protected nothing on the truly risky path, which is the cache entry and not a `Commit` on the save filesystem. The current behavior is that of `origin/main` on this point. The old stub test confirms that unverified cache retirement does skip the fallback IPC. No console test has been launched since these changes.

The code also added an `IFile::OperateRange` cmd 5, op 2 on `save:/hole/commit_data` before deletion. The static path in FS 23.0.1 shows that `IFileSystem::OpenFile` for the save builds a `SaveDataFileImpl`, then returns this object without an extra wrapper. Its vtable is at `0x24AAE8`; slot `+0x48` is zero. The `IFile` cmd 5 dispatcher calls `vtable + 0x48` without checking. The `ipcFileInvalidate` helper sends precisely cmd 5, op 2. It is static proof of a potentially invalid indirect call, not a runtime observation.

Runtime measurement, 352 calls in the logs: the result is always module FS 2, description 6398 (`UnsupportedOperation`, range 6300-6399). The reserved field (top 10 bits) varies, giving codes `0x????fc02`. A null slot would have faulted, so the object actually returned by `OpenFile` on the save is not the one whose vtable `0x24AAE8` has the `+0x48` slot null, or the dispatcher rejects the operation before the call. The call removes nothing and does not crash. It was removed from cleanup: deleting `/hole` and the `Commit` do the job. The `ipcFileInvalidate` helper remains in `ipc/filesystem.js` as a reference of the packet and the server refusal. The T36 contradiction (`0x255EB8`) remains open.

The `IFileSystem` `Commit` (cmd 10) goes through slot `+0x78`. The `SaveDataFileSystemCore` vtable (0x24A930) points to thunk 0x5FE30, which delegates to the `ExclusiveFileSystem` member built with vptr 0x24AD48. Its slot `+0x78` points to 0x6C6A0: the method calls 0x1A9AC0 before, then 0x1A8360 after calling the counterpart slot on the delegate at `this + 0x20`. The exact semantics of these two calls and the dynamic class of the final delegate are not established. The chain to medium write-back therefore remains unknown; I do not qualify the Commit as "safe recovery".

`DeleteDirectoryRecursively` (cmd 4, slot `+0x48`) also goes through the `ExclusiveFileSystem` wrapper (0x6C460), which calls the delegate's slot `+0x48`. In the candidate `SaveDataFileSystemCoreImpl` table (0x24AA08), this slot points to 0x62560, which calls 0x62620. This routine walks the tree and calls helpers that read and write its records via `IStorage`; the path can therefore modify filesystem metadata. It is not a read-only verification. The dynamic link to the final delegate and medium write-back are not established; nothing proves that deletion releases the dirty budget or cancels the effects of a failed Write.

`SaveDataFileImpl::Write` (0x631F0) first calls the allocation and size update helpers (0x66850, 0x62DD0), then a virtual operation on its internal storage object. No explicit rollback appears in this routine if this last operation fails. This means a non-null result does not prove the absence of an in-memory mutation; it is not proof of partial persistence on the medium.

Runs F70/F76 precede the addition of invalidation on November 16 and do not validate this code branch. After the current changes, `npm run check` passes (55 source files, 254172-byte payload); no console test has been launched.

The proof that deletion frees an already poisoned budget remains conflicting and insufficient in the consulted artifacts: `ns2jb-port/FINDINGS.md` §2.3 says deletions free it, while local F37 says they do not; T48 classifies the test as still to do. The source `probe-write-size.cjs` closes and deletes after each write, then stops immediately after the first failure; it does not check that a new write succeeds after deletion. No probe result JSON or raw run is present in the searched paths. It therefore does not justify concluding that deletion recovers a poisoned state.

The T48 report also documents the consequence of `T45.5`: `SetCurrentProcess` has no wire selector, so authority comes automatically from the process NPDM; and a command success does not name the permission (intersection, "at least one bit"), so the S20 "CanMountContentStorage" log overinterprets the test.

## The shared IPC worker frame must be restored before each send (2026-11-24)

The bounded `sendIPC` (since 251ff57) reuses a single ROP frame for all sends. Without restoration from a pristine copy, the first call succeeds but the **second fails at the first clone** (`save-filesystem-clone-failed`), because the frame was dirtied by the first worker. Confirmed by A/B on console: aa03fd7 (direct `call_rop`) passes in the same state, the worker build fails. The fix restores the frame via `GADGET_MEMCPY` from a backup built once, the same contract as `resetWaveState` between waves. Any modification of the shared IPC worker must keep this backup/restore. `cloneObject` now records `transport/result/moves` in `failureDetail`: a clone failure reads immediately as "non-null transport = failed syscall" versus "null transport + non-null result = true service error response".

## The 2 fork bricks were on cartridge (2026-11-21)

Both consoles bricked by forks (before 70875fb) were on cartridge. Direct consequence: the argument "read-only medium, writeback cannot land" never suffices to conclude a state is safe. The main suspect becomes the race window itself (corruption delivered by ANOTHER service to its own destination, a path that does not go through the game medium at all). Never treat the cartridge as a guarantee, and do not weaken UNSAFE verdicts on that basis. The exact brick mechanism remains unknown.

## Uncaught exceptions on the loader side are silent (2026-11-20)

A script evaluated by the loader that throws without try/catch produces **zero bytes** on the socket: the connection closes cleanly and the loader re-arms. Impossible to distinguish a JS error from a loader that never evaluated the script. This is why `makePayload` (tools/bundle.mjs) wraps every payload in a try/catch that logs `PAYLOAD ERROR`. Any script sent raw by a PC tool must be wrapped the same way, see `runWrapped` in tools/persist.mjs, and a `log(...)` probe at the start of the script allows bisecting "evaluated but threw" versus "never evaluated". Typical symptom: `The loader did not confirm the operation:` followed by nothing.

## Removing the fillers (W7, W8) → 100% success (2026-11-19)

Going from 13 to 11 workers by removing the two filler roles (`workerRoles` in `config.mjs`) produced a 100% flip rate in bench mode. The fillers sent a RenameFile to nonexistent paths (always 0x202), no structural role in the race. Their removal reduces scheduler noise (2 fewer context switches per wave) and server contention during the critical moment. Overlap goes from 10 to 8 (5 through + 3 held), which remains sufficient to qualify the window.

## The 4 fragments are indispensable (2026-11-19)

Two isolated tests confirm that the 4 fragments are necessary:

1. **frag3/W5 removed** (carries piece 4 with the marker at 0x2340) → 0 flips.
2. **frag0/W2 removed** (carries piece 1, NOT the marker) → 0 flips. The waves pass all gates (`win=1`, `reject=-`, `shape=7/7`, margins 700-1300µs) but the trigger systematically returns `0x202` (path not found).

Test 2 is decisive: the marker was always delivered (by W5), so it is not a detection problem. It is the **path itself** that cannot be traversed when an intermediate piece is missing. Each fragment populates a cache entry of the normalizer on the fsp-srv side; the trigger needs ALL these entries to resolve the extended path of 0x2441 bytes.

Alula says they eliminated these threads in their version; they use no markers at all (detect success by "did the read contents change"). They therefore removed the need to deliver the path in 5 pieces. Do not retry without understanding their mechanism.

Technical point: the extended path (0x2441 bytes, 5 pieces of 0x800) is delivered by 5 separate IPCs (1 trigger + 4 fragments). The HIPC limit is ≤2 X-descriptors per message, so all pieces cannot be put on the trigger alone.

## Pre-reserve the group before the candidate storage (2026-11-19)

A payload variant succeeded on a console after factory reset. Its log reaches `MEMORY ALIAS VERIFIED`, `MEMORY ADDRESS VERIFIED` and `USER STORAGE ACCESS VERIFIED` (`local work copy (outside the repository)`). The report compares the variant to commit `706e99f` and indicates that the verification, invalidation/retry and two-copies-per-prefix tests were not enough alone. The result is therefore hardware proof of success, and a strong clue in favor of the allocation order change.

In the variant, the group of 59 reservations is opened before `openContentStorage()`. The measured cost of the candidate allocation is then subtracted from the group counters, and the same group is used for the first copy wave. This matches the order of the reference port `ns2jb`. When the canary already flips, test this arrangement before touching delays: the problem may be the heap shape at the moment of creating the alias, not the race window.

The cause remains an inference: the successful build contains several changes and the observed success does not yet prove that allocation order is the sole factor. To carry the fix, start from the behavior and keep the current branch's dynamic `workerRoles` configuration; the compared variant is based on an older commit.

## The kernel is not in the NCAs (2026-11-22)

The accessible S2 firmware packages contain neither the kernel nor `pm`, `loader`, `sm`, `fs`, `spl`, `boot`: they cover only sysmodules and applets. On Horizon the kernel is a section of `package2`, in the System partition, loaded before all userland: `fs` cannot open it, a raw read of the partition is needed. Do not relaunch a "kernel" search in these folders.

The NPDMs, however, are usable: their three permission blocks (fs access, service access, kernel caps) are readable. This research moved to `CivSwitchNativeLoader/llm/` (ANALYSIS-23.0.1.md, npdm-permissions.txt, payload/bis-probe.mjs): it is the repository ahead, and its core is the one that must bundle the BIS probe.

Atmosphere 1.12.2 covers 23.5.0: its code is a structural reference valid for 23.x, to verify offset by offset on `package2` before use.

## The absence of a dirty flag does not prove the absence of write-back

`RE note T44` did not locate the cache layer nor its write-back trigger. The fact that overflow modifies the entry outside `IStorage::Write` shows only that it bypasses the normal path that marks an entry dirty. "Clean entry = never written" remains a hypothesis, not a guarantee. Successful `OperateRange` and a fresh reread verify the visible result, not eviction or later writes to the medium. The `STATE IS CLEANUP-VERIFIED` status is therefore a client verdict, not firmware proof that a normal restart will persist nothing. A hard reboot prevents future shutdown work, but cannot cancel corruption already persisted by another service during a wave. The fork bricks on cartridge also forbid treating the medium as a guarantee; their exact mechanism remains unknown.

## Wave caps are per prefix, not per attempt

In the current tree, two budgets bound each stage of `nulWrites`, not all header copies: `MAX_COPY_WAVES_PER_STEP = 5` for the alias and `MAX_ADDRESS_WAVES_PER_STEP = 5` for the address and retirement stages. The alias has 7 stages, so up to 35 potential waves. `buildSignedCachePlan` produces 40 bytes; `nulWrites` can produce up to 40 stages, so an address replacement can cost up to 200 waves. T47 measures about 19 stages on a current plan, so up to 95 waves if each prefix consumes its full budget.

The analysis caps are 5 address candidates and 16 metadata pages. The code can also copy the two prefixes of the period test and install up to two plans in promotion (array plan, then restore on error). The very conservative mechanical bound is therefore 9,290 header copy waves per attempt, plus up to 13 campaign waves, and up to 11 attempts: 102,333 wave executions in the maximal combinatorial case. It is not a realistic estimate; the stages depend on computed plans and early stops. The important point is that no cumulative cap exists, even though `wavesStarted` and `copyWavesTotal` keep counters. Choose a global cap only after measuring the wave distribution of qualified executions: an arbitrary threshold can remove the success rate without demonstrating a proportional risk reduction.

Next discriminating test: use existing traces, then if they are not enough instrument only JS counters without extra IPC: header stages, tries per stage, waves launched, and effective W12 send. Compare the cumulative number of trigger sends between successful and aborted attempts. A global cap is justified only after this distribution; `wavesStarted` alone includes waves that did not necessarily reach the normalizer. The consulted summaries do not give the W12 result for all copy waves and no per-wave raw journal was found. The measurement to add must distinguish, after the join, successful W12 transport, the `triggerAborted` flag and the SFCO result; do not reduce them to a single "successful trigger".

### Historical measurements not to confuse with brick risk

The findings of `local analysis project (outside the repository)` give observed exposures, but none of these runs is a brick run nor an exhaustive counter of W12 requests:

- F51: 18 waves for the 7 alias stages; a cap of 1-2 per stage would have cut a verified alias.
- F53: 37 waves reported in total, including 30 copy waves; qualified alias and address read, successful cleanup.
- F54: on the second Try19 launch, 187 waves in total, including 180 copy waves (90 for the alias, 90 for retirement); the guards left the candidate open and skipped cleanup. This run used a historical cap of 90, not the current cap of 10 per stage. It proves that a historical loop could expose for a long time, not that this frequency is necessary nor that 180 W12 triggers reached the normalizer.
- F55: 24 waves, including 17 copy; qualified alias, read guard rejected, successful retirement and cleanup. F62: 71 waves, including 63 copy; root/NCA/save proofs read-only, successful cleanup.
- F70: three canary-only campaigns of 12, 8 and 15 waves; six qualified positive windows, two flips. F76 succeeded after two campaigns without a flip; F77 then documented three full sends that each exhausted ten campaigns without a flip.

Safety consequences: do not arbitrarily lower the per-prefix cap (F51/F53); the data also do not validate unlimited retries (F77). A stop after two campaigns without a flip would have missed F76's success. Keeping the existing budget is a reliability compromise, not a safety demonstration. The most concerning signal is F54: after 90 failures per branch, the candidate/cleanup state remained uncertain; the guards correctly preferred to preserve the handle over unproven cleanup.

`STABILITY_STUDY.md` reports a drop in free space from 62.6 to 46.6 MiB after about 50 waves in a degraded save state, but the compared runs also had an auxiliary allocation defect. It is an indirect signal of cumulative cost, not a wear measurement nor a brick cause. F77 specifies that the global save state was not measured. Do not turn these figures into brick probability or proof that Commit restores free space.

## Wave concurrency cannot be removed, only bounded

`sendIPC` is a blocking round trip: the code rereads the response in the request buffer (`cmifReply(REQ[i])`), so one thread holds only one request in `fsp-srv` at a time. The number of simultaneously accepted requests equals the number of blocked workers. Sending packets in sequence from a single thread serializes everything on the server side and removes the race. There is no other IPC primitive in the loader: concurrency is not an interchangeable implementation, it is the condition of overlap.

The gate graph bounds the possible reduction. `groupReleasedGate` is signaled only by role 9, `guardLaunchedGate` only by 11, `bottleneckDoneGate` only by 1: as long as trigger 12 runs, `workerRoles` must contain 1, 9 and 11, otherwise the cascade blocks. Trigger 12 is not decorative either, because `abortControl`, `abortHoleControl` and `negativeControl` are computed from its samples. The only removable roles are therefore 2-5 (fragments 1002) and 10 (one of the two renames). Since heap layout is the dominant factor (T46.9), removing them lowers the success rate at the same time as exposure: bad trade-off.

The 59 reservations, however, are created sequentially on a single thread, and the client validates `count * 208` (`0x2FF0`) on counter `[5]` of `cmd 1009`. The F45 delta comes from this client constant. The release peak in the shared service therefore does not depend on the number of workers, and no concurrency reduction removes it.

The three shared paths are already serialized: allocator `0x7100fef050` under `DAT_7100fd2b90`, slot table under lock `+0x1A8`, reference counter of `0xD0` objects (`+0xC8`) in `ldaxr/stlxr`. The race is not an
allocator corruption but a use-after-free in a recycled chunk.

Levers that really improve the risk/benefit ratio, none touching the form of the primitive: compress `roleDelays` (exposure duration), cap attempts, refuse a wave whose heap preconditions do not hold. F76 succeeded after two campaigns without a flip and F77 exhausted ten campaigns without a flip three times: the current cap of 11 attempts is not demonstrated by the data.

Remains unknown: the closing of the address release `group.outer`, a domain wrapper created after the 59 objects, while `rootObj` and `rootCopy` keep the session. The immediate cascade of the 59 releases is not established, so neither is the real duration of the transient window.

## The wave is already qualified without a marker, and the lock is the data

Wave qualification does not rest on the canary. `checkWindow` aggregates about twenty structural conditions: `shape` (eight overlap spans via the loader's `qualifyOverlap`), `margin>=300` µs on `receiveMarginUs`, `no-abort` (trigger samples), `commit`/`read`/`tails` (CMIF codes), `pre-release` (counter `[5]` of `cmd 1009`), `paths` (`changedPaths`). The canary adds only one bit: `canaryType` goes from 1 (file) to 0 (directory). It is already a structural reading.

The reference's markerless method is the **differential double poison**: two reads of the same block with an output buffer filled with 0xA5 then 0x5A, accepted only if both succeed, give identical bytes different from both poisons, compared to an already captured baseline (`verify-proof.cjs`, `fs-memory-control.cjs`). No pattern planted in the file. The poison proves the buffer was written; this is what distinguishes a real response from a packet not sent (T48.1).

Two weaknesses of the current detection: `canaryType === 0` confuses "redirected" with "directory for another reason", and `checkWindow` is conjunctive, so a wave that flipped can be discarded for a merely diagnostic condition. `paths`, on the other hand, is protective: if another path moved, the overflow hit wider than expected.

Real blocker: no per-wave record is persisted. `cacheCounter5`, `roleTimings`, `shape`, `marginUsRaw`, `preReleaseUsed` and `guardSamples` are computed then displayed in verbose mode only. Without this dataset, a predictor is not refutable. Deterministic prediction before the wave remains out of reach: the outcome depends on interleaving in `fsp-srv`. The realistic levels are the rejection filter (counters) and the activity indicator during a wave (two reads that differ ⇒ a concurrent write occurred).

## The poison false positive in `alias.mjs` enters the dirty state

`alias.mjs` fills `controlBuf` with `0xA5` then reads 16 bytes from the content storage at offset 0, but never checks the poison: the only guard is `controlRead.error === 0`. An undelivered read leaves `a5a5a5a5…`, which passes for data. `offsetsDistinct` compares two offsets and not two poisons, so it does not see the case.

It is not cosmetic: a false `offsetsDistinct` stops the alias stage, so a false positive lets it continue on a baseline that proves nothing, and it is the copy waves that mark the entry dirty. Entering the dirty state without a proven alias is the worst case of `BRICK_RISKS.md` §3: the danger without the benefit. Verifying buffer delivery is therefore a safety fix, not comfort.

`roleHandles[1]` is the same `storageHandle`: poisoning `bottleneckRecv` gives this delivery check on every wave, at zero cost and with no added request.

Method reminder: do not classify `checkWindow` conditions as "diagnostic" a priori. `pinHandle` and `pinFirstWaveQualified` bubble up to `core.js` and serve as heap anchor for the following stages; count rejections first, sort afterwards.

## The canary flip is not specific to the marker offset (2026-11-30)

Three hardware runs prove that the file→directory flip occurs whatever `MARKER_OFFSET` is:

1. `logs/20261130-112353-258Z.log`: hint at `0x2340`, 2/5 qualified flips.
2. `logs/20261130-112622-542Z.log`: hint at `0x2100`, 2/5 qualified flips.
3. `logs/20261130-113211-763Z.log`: full pipeline at `0x2100`, alias installation succeeds (7 field copies) but readback returns "original" (not "aliased").

The overflow fills the CacheEntry area with `0x2F` (`/`) whatever the offset of `selectedDir`. Any non-trivial byte at the position of the CacheEntry type field causes the flip. The canary therefore does not discriminate the offset.

The alias readback, however, discriminates: at `0x2100` the 7 field copies write at the wrong place in the heap, and the reread returns the baseline ("original"). `inspectCandidateCacheAlias()` (`helpers/cache.mjs`) is the reliable discriminator for offset correctness.

Consequence: the marker sweep (Stages 2-4 of the old deterministic plan) cannot discover the offset via the canary. Offset discovery must use the alias readback as discriminator. The research plan is rewritten accordingly (`DETERMINISTIC_IMPLEMENTATION.md`).

## The content read does not see the canary flip (2026-11-30)

Comparing the content read on the content storage before and after the overflow measures nothing. The canary bench produced 80 waves with two paired reads, all `same`, with the same 64 bytes, including on the 13 waves whose canary turned into a directory. The poison was overwritten in both reads every time, so the buffers were indeed written by the service and W1's read succeeded: it is not a collection defect.

The reason lies in the fields. A data read consumes the entry's offset and size; the flip is a change of the type field. The path normalizer reads the type and sees a directory, the read reads the file bytes and returns the same. A second possible cause remains not ruled out: the read was on `storageHandle`, not on the handle that the field copies target afterwards.

Consequence: do not reimplement this canary at offset 0. The useful canary already exists and is called `inspectCandidateCacheAlias`: it reads the candidate handle at `ALIAS_OFFSET` after the copies and compares to two known values. `logs/20261130-124142-713Z.log`.

## The alias costs twelve waves and the heap arrives there reproducibly (2026-11-30)

A bench stopped after the alias, four attempts (`logs/20261130-132114-183Z.log`):

- 3 attempts out of 4 reached the alias, all with 7 steps out of 7 and an `aliased` readback, for 12, 12 and 13 copy waves. Most steps pass in a single wave. Field copies are not the bottleneck.
- Before the first copy, the three attempts display the same `counter5=0x39a900` and the same `delta=-0x6cc0`, despite three full cleanups between them. It is a counter, not the whole vector: field 3 was `0x4000` on two attempts and `0x8000` on the other.
- The cost is in the canary: 36 of the run's 79 waves are controls, and one attempt consumed its 13 waves without obtaining a second positive wave. Pin qualification, grafted onto `abort-control`, takes 1 to 3 by itself because the pin is recreated on each attempt.
- Timing variance is real: one wave measured a `Commit` at 10,682 µs instead of 5,600 to 6,500, with guards at 100 µs instead of 2,000. The trigger self-aborted on `no-abort` (`shape=5/8`).

## `pre-release` measures allocation churn, not group retention

**Corrected on 2026-12-01:** the last sentence of this entry is false. With a floor at `0x600`, waves at `0x690` are accepted and alias. See "The cache floor was the only cause of `pre-release` rejections". The rest of the entry on counter semantics remains valid.

The name is misleading. `openReservationGroup` requires `before[5] - held[5] === 0x2FF0`, so counter 5 drops when memory is consumed: it is a free space level.

`preReleaseUsed = group.held[5] - preStats[5]`, and `preStats` comes from the `cmd 1009` probe that W9 sends before its release. A positive value means the probe saw less free than when the 59 objects had just been created. The gate therefore does not verify that the group still holds: it verifies that there was allocation in addition to the group during the wave.

Observed values follow in steps of `0x4000` (16 KiB, the size of `CONTROL_SIZE`): `0x690`, `0x4690`, `0x8670`. The `0x2600` threshold falls in the hole between `0x690` and `0x4690`, so it separates two regimes rather than adjusting a margin. Lowering it would accept waves where the window produced almost no allocation. The owner of the 16 KiB block is not identified.

## The marker cannot exceed 0x27EE with this geometry

A copy step writes the 18-byte prefix at `MARKER_OFFSET`, so the path buffer must cover `MARKER_OFFSET + 18`. Its maximum size is `SLOT_SIZE × (fragmentBufs.length + 1)`, i.e. `0x800 × 5 = 0x2800` with the current four fragments. The marker cap is therefore `0x27EE`, and the `0x2340` hint has only `0x4AE` bytes of margin above it. A hypothesis of an upward shift by a whole pin allocation (`0x3E80`) is not expressible: `configurePayload` refuses it with `marker-out-of-range` before even the first wave. Reaching it would require more fragment buffers, hence more worker roles and another race layout.

Consequence: a sweep can search for the marker only in `[4, 0x27EE]`. Above that, the payload geometry must change or the shift must be proven to be downward.

## A probe at offset 0 after the first copy step cannot discriminate

Reasoning from the code, not a hardware measurement. The prefix written at `MARKER_OFFSET` is the entry's offset field/size field pair (`0x1400000`, then `0x41…41`), followed by the dirty flag. `nulWrites` imposes the order 17 → 7 → 6 → 5 → 4 → 1 → 0, because a zero can only be set by a write that ends at its index, so the offset field is correct only after the seventh step. After the first step it equals `0x4242424201404242`: a read at offset 0 no longer finds the entry, falls back on the backing storage and returns the same bytes as `primeHex`. The probe therefore concludes "miss" whatever the offset. Do not rebuild this comparator: the only reliable verdict remains the readback at `ALIAS_OFFSET` after the seven steps.

## In direct alias mode, the pin costs exactly 0x1B30 of free heap

**Clarified on 2026-12-01:** `0x1B30` is a counter delta. The pin is above the class threshold (`0xBF0`), so it reserves two pages, i.e. `0x2000` of address space. Do not read this number as a chunk size: see "The size classes are known, and the pin does not go through a class".

Measurement of 2026-11-30 (`logs/20261130-160414-777Z.log`, direct mode) against the reference canary run (`logs/20261130-132114-183Z.log`): counter 5 just before the alias equals `0x39c430` in direct and `0x39a900` in canary. The difference is `0x1B30`, exactly `PINNING_ALLOCATION_BYTES` (6960), and it is identical on the seven attempts of the direct run. In direct mode the pin is created by the first copy wave, so it is not yet allocated when the alias starts.

Consequence: the marker "one pin allocation lower" equals `0x2340 - 0x1B30 = 0x0810`, not `0x0E00`. `0x0E00` comes from `0x2340 - 0x1B40`, which equals `0x0800` and not `0x0E00`: an error of `0x5F0` in the first salvo, which therefore never tested the right candidate.

The direct run tested `0x0E00`, `0x2330`, `0x2350`, `0x2320`, `0x2360`, `0x27C0` and `0x2340`: **7/7 steps and `original` readback everywhere**, including at the canary hint. The copy gates (margin 890-1702 µs, cache 0x4670-0x8690) therefore do not distinguish the offset: only the readback does. The direct heap is reproducible from one attempt to the next (same counter vector, same `-0x5190` delta), so a found offset must remain stable in this mode.

## In direct mode, no offset in [0x0800, 0x27C0] produces the alias

Two runs, twelve distinct offsets, fourteen attempts (`logs/20261130-160414-777Z.log`, `logs/20261130-161923-127Z.log`): `0x0800`, `0x0810`, `0x0820`, `0x0E00`, `0x0ED0`, `0x15A0`, `0x1C70`, `0x2320`, `0x2330`, `0x2340`, `0x2350`, `0x2360`, `0x27C0`. Everywhere: 7/7 steps, normal gates (margin 890-1702 µs, cache 0x4670-0x8690), `original` readback. Including at the canary hint `0x2340`.

The direct heap is byte-identical on all fourteen attempts: `counter5=0x3a15c0` at the start, `0x39c430` before the alias, `delta=-0x5190`. The offset is therefore not the variable that moved between two attempts or two launches: it is a mode state, not noise.

Conclusion to keep: the correction by the pin cost (`0x0810`) is arithmetically right but does not describe the entry position. As long as the direct path is not proven able to write into a CacheEntry (the pin does not exist when the candidate is opened, and the first copy wave creates it), changing the offset cannot suffice. The check to do before any other sweep: relaunch the canary path (`DIRECT_ALIAS_MODE = false`) and see whether `0x2340` still gives `aliased` there on the current heap state.

## The cross-read clears the offset and the handle, not the allocation order

`logs/20261130-163043-597Z.log`: seven offsets from `0x0800` to `0x27C0`, seven times 7/7 steps with normal gates, and the cross-read on the `storageHandle` handle (same save, another cache entry) gives `unchanged` everywhere, like the candidate read. The write therefore touches **neither** of the two entries, at none of these offsets. Looking for one more offset makes no sense.

Cause to keep: allocation order. In canary mode, the pin exists and is qualified *before* the candidate is opened, so the candidate entry is allocated after it. In direct mode, `prepareCandidatePhase` opens the candidate first and the first copy wave creates the pin afterwards. Priming the pin just before the copies fixes nothing: it is the moment of candidate opening that fixes the order. The fix is therefore a pin phase placed before `prepareCandidatePhase`, not one more wave in the copy loop.

It remains to verify that order suffices: the canary's 7 to 12 campaign waves also shape the free list before the copies. If order alone does not yield the alias, the next variable is the number of warmup waves.

## The free heap level drifts from one launch to the next

`counter5` at the start of an attempt: `0x3a15c0` on the 16:04, 16:19 and 16:22 runs, then `0x3a8470` on the 16:30 one, i.e. `0x6EB0` (28336 bytes) more. The local delta of an attempt does not move (`-0x5190` in direct, `-0x6CC0` in canary). The *relative* geometry is therefore stable, but the absolute level depends on the game state after relaunch. A hardcoded offset value does not protect against this shift; the canary path absorbs it because its campaign shapes the heap on each attempt.

## Allocation order was the cause, not the offset

`logs/20261130-173006-798Z.log`, direct mode with a pin phase placed before candidate opening: `0x2340` gives `aliased` on the first attempt, and counter 5 just before the alias returns to `0x39a900`, the canary path value, versus `0x39c430` when the pin did not yet exist. The six other offsets of the scale (`0x0810`, `0x0800`, `0x0820`, `0x15A0`, `0x0ED0`, `0x1C70`) all give `original`.

Conclusion: in direct mode, create and qualify the pin **before** opening the candidate. The pin previously came into being in the first copy wave, so the candidate entry was allocated before it and the copies wrote beside it whatever the marker value. Priming the pin between the candidate and the copies is not enough: it is the candidate opening that fixes the order.

Pin qualification takes 2 to 3 waves per attempt; `MAX_PIN_WAVES` went to 5 after a failure at 3. A pin failure consumes one tap of the current offset and the summary displays it `blocked-pin-not-qualified`, without advancing the scale.

## The scale is derived from MARKER_OFFSET and the pin cost

`MARKER_OFFSET_ONE_PIN_DOWN = MARKER_OFFSET - PINNING_ALLOCATION_BYTES` is now computed, no longer typed by hand: `0x2340 - 0x1B30 = 0x0810`. The literal version had produced `0x0E00`, i.e. `0x5F0` too high, and cost fourteen hardware attempts. `tools/test-marker-offset.mjs` now rejects a table that does not contain the derived candidate and its two alignment neighbors.

The log also gives, on each attempt: `Pin: waves=N · qualified=yes · cost=6960B (expected 6960) · window: start+Xµs, slack+Yµs`. The cost is the dominant term of the offset; the window margin says how much room the race had. On another target, a different cost means another profile and `pin-cost` refuses the pin before any copy; the log says so instead of leaving it to guesswork.

At the end of the bench, the `WAVES:` line summarizes `attempts`, `pin`, `copies`, `total` and the average per attempt. Measurement of 2026-11-30 in direct+pin mode: 14.6 waves per attempt versus 21.5 for the canary path.

## The alias in direct mode is not reproducible from one launch to the next

Two runs with the pin, the same offset `0x2340` and the same counter 5:

- `logs/20261130-173006-798Z.log`: `readback=aliased`.
- `logs/20261130-175104-427Z.log`: `readback=original` on all seven offsets, and the `storageHandle` cross-read gives `unchanged` seven times too.

`counter5` equals `0x3a15c0` at the start and `0x39a900` before the alias in both cases, with `delta=-0x6CC0`. The pin measures `cost=6960B` and qualifies with `window: start+701µs, slack+287µs`: the precondition holds. **Another counter differs**: baseline counter 3 equals `0x4000` in the run that aliases and `0x98000` in the other (`0x94000` = 606208 bytes of difference).

Consequence: `counter5` is a volume and does not suffice to characterize the heap state. Two hypotheses remain open and nothing separates them yet: the write is probabilistic from one attempt to the next, or counter 3 traces a shift of the entry off the scale. The `unchanged` cross-read shows in any case that the write touched neither of the two entries, not that it touched the wrong one.

The protocol that will settle it: three attempts at the same offset in one launch (`MARKER_OFFSET_SWEEP = [MARKER_OFFSET]`, `SWEEP_TAPS_PER_OFFSET = 3`) and reading counter 3 each time. Several hits at equal counter 3 = probabilistic; zero hits at constant counter 3 = shift.

## Measured cost per successful alias: direct is ten times worse today

Measurement of the three runs of 2026-11-30, attempts and waves counted from the logs:

| Path | Run | Attempts | Waves | Alias | 1st alias |
|---|---|---|---|---|---|
| canary | 162229 | 4 | 86 | 4/4 | attempt 1, 21 waves |
| direct+pin | 173006 | 8 | 105 | 1/8 | attempt 1, 17 waves |
| direct+pin | 175104 | 7 | 115 | 0/7 | never |

That is 21.5 waves per alias in canary versus 220 in direct (105 + 115 for a single alias). When it works, direct mode costs less per attempt (17 versus 21); when it fails, it costs everything. **The canary remains the production path.** And with `SWEEP_TAPS_PER_OFFSET = 3`, a scale of seven candidates would require 21 attempts: not to be confused with an optimization.

## What the logs cannot say: the return code of the copied path

Everything the payload measures is equivalent between the attempt that aliased and the one that failed: qualified pin (`cost=6960B`, positive window margins), same `counter5`, same wave margins (963-1580 µs versus 994-1521 µs), 7/7 steps. Only baseline counter 3 differs (`0x4000` versus `0x98000`), but the canary run aliased at `0xB0000`: this counter alone therefore decides nothing.

The decisive fact was not logged: `triggerCanonical`, the code returned by the filesystem for the copied path. The wave gates judge the wave's surroundings, not the copy result, so a run where every path was refused would still display seven accepted steps. It is now logged: `· trigger=0x…` on each accepted step.

## The FS did not refuse the copies: the return code is nominal

`logs/20261130-180044-150Z.log`, three attempts at `0x2340` with three taps: 21 steps accepted out of 21, and **all** carry `trigger=0x2eec02`. Now `abortControlCanonical` equals `cmifReply(setupPkt).result & 0x3FFFFF` at setup, i.e. `0x2eec02`: the path copy was therefore issued and aborted as expected. The hypothesis "the FS refused silently" is ruled out; the write did occur, but it reaches neither of the two entries (cross-read `unchanged`).

The state is **sticky**: `counter3=0x98000` on the 18:51 run and still on the 19:00 one, while the run that aliased was at `0x4000`. A game relaunch does not change this counter; only a restart of `fsp-srv` (hard reboot) would reset it to zero.

And this state does not prevent the canary: campaign `162229` aliased 4/4 at `counter3=0xB0000`. What differs is therefore not the counter but what the path spends before the copies: 7 to 12 campaign waves versus 2 to 3 for the pin. Hence `DIRECT_WARMUP_WAVES = 6` (pin + 6 = the canary minimum), which tests the grooming hypothesis without changing the offset.

Prediction to verify: with six warmup waves, the alias returns at `0x2340` **without touching the console state** (counter 3 remaining at `0x98000`). If yes, grooming is the mechanism and the canary did not provide timing verification but heap shaping. If no, the `fsp-srv` state shifts the entry off the scale and a hard reboot is needed to return to a known zone.

## Warmup was the mechanism, not the canary gate

`logs/20261130-180616-062Z.log`: three attempts at `0x2340`, qualified pin then **six warmup waves**, and **3/3 `aliased`**. `counter3` was `0x94000` then `0x8c000`, the very regime where the two previous runs failed (`0x98000`). The only change is `DIRECT_WARMUP_WAVES = 6`.

Conclusion: the canary path did not provide timing verification, it shaped the heap before the copies. Its 7 to 12 campaign waves are therefore not a cost to optimize but the condition of entry placement. A direct path that copies after 2 waves writes beside it whatever the offset.

Measured cost, per attempt:

| Path | Waves | Alias |
|---|---|---|
| canary (campaign) | 21.5 | 4/4 |
| direct without warmup | 14.3 | 0/3 |
| direct + 6 waves | 23.0 | 3/3 |

Direct mode is therefore **not** cheaper than the canary: it trades a gated campaign for a fixed warmup. What it buys is a different failure profile (pin qualification is bounded and deterministic, the campaign can burn its budget without a flip), not a reduced wave budget.

Pin qualification took 2, 2 then 4 waves: `MAX_PIN_WAVES = 5` is justified, and a failure at 4 would have cost one tap.

## Instrumentation added after run 180616

Four instruments, to stop guessing:

1. **Rejections per copy step**: the acceptance line now carries the histogram of gates that discarded unused waves (`· rejected=2: margin=1, pin-1st=1`). The copy plan loses about half its waves (43 waves for 21 steps on 180616) and the cause was invisible.
2. **`DIRECT_WARMUP_SCHEDULE`** instead of a number: warmup depends on the attempt. Counter 3 drifts between launches and stabilizes within a launch, so varying warmup over the three taps of a single run compares values on the same heap state. `[6, 0, 0]` answers both "what minimum?" and "must it be redone on each attempt?".
3. **`DIRECT_PIN_IN_WAVE = false`**: the pin is created by a sequential `openContentStorage`, without a race. Its only role is a 6960-byte allocation; the race only brought the `pin-1st`, `pin-window`, `pin-cost` gates and two to four qualification waves. The cost remains measured by counters around the opening.
4. **`ALIAS_OFFSET_BUCKETS`**: shifts the alias target by one bucket of 0x28000. The reference report (`RESIDUAL-OFFSETS-REPORT.md`) documents bucket periods of `0x28000` and `0x500000`. If `MARKER_OFFSET` holds one bucket farther, the entry position follows the bucket index and the offset becomes calculable instead of being swept.

To read in the next run: `warmup=` per attempt, `cost=` on the sequential pin, `rejected=` per copy step.

## Correction: the pin in wave is not proven, the state decides

Run `183337` uses the exact 3/3 config (pin in wave, warmup 6) and fails 0/3. Run `182647` had the sequential pin and also failed, on the **same** `counter3=0xb8000`. The two runs therefore do not differ in what matters: they are in the same heap state.

| run | counter3 | pin | warmup | alias |
|---|---|---|---|---|
| 180616 | 0x94000 → 0x8c000 | in wave | 6 | 3/3 |
| 182647 | 0xb8000 | sequential | 6, 0, 0 | 0/3 |
| 183337 | 0xb8000 | in wave | 6, 0, 0 | 0/3 |

The conclusion of the following section ("the pin must be in the wave") is therefore **withdrawn**: it compared two runs separated by a state change. What is measured is that `0x94000`/`0x8c000` works and `0xb8000` does not.

## The exploit degrades its own state

Between the successful 19:06 run and the first failure at 19:26, `counter3` went from `0x8c000` to `0xb8000`, and it is the successful run itself that moved it: 3 aliases installed then retired, 69 waves, 3 commits of 7 MiB. Since then nothing aliases anymore, including after game relaunch (`182647` and `183337` are seven minutes apart with the same `counter3`). A game relaunch resets nothing: `fsp-srv` survives, only a hard reboot does.

Secondary signal from the same run: pin qualification took 2, 3 then **5** waves (the allowed maximum) in a single launch. Difficulty grows with accumulated attempts, which points the same way.

## History (obsolete): the pin outside the wave

Kept for the record: `DIRECT_PIN_IN_WAVE=false` gave 0/3. See the correction above before drawing a rule from it.

`logs/20261130-182647-205Z.log`, `DIRECT_PIN_IN_WAVE = false`: 0/3 alias, versus 3/3 twenty minutes earlier with the pin in wave. The measured cost is identical in magnitude (`6960`), so it is not the allocation size that is missing: it is its **placement in time**. In the wave, the pin is allocated while the group of 59 reservations releases, so it anchors in the block that the copy wave will reuse. Opened sequentially, it places elsewhere and the `0x2340` geometry disappears.

Hence the rule: **the pin race was not decorative**. It costs two to four waves and three gates, and it buys placement. Do not remove it without another way to place the object in the freed block.

## The only observed replay is `pre-release`, never timing

The per-step histogram on the run's 21 steps: **9 rejections, all `pre-release`**, no `margin`, no `paths`, no `pin-*`. Wave margins are 981 to 1630 µs for a threshold of 300, i.e. 3 to 5 times the threshold. Conclusion: the copy plan does not lose its waves on time, it loses them on an allocation state. The response barrier (T47 P2) is therefore not the lever, and a `pre-release` rejection is a **pressure witness**, not waste: the run that aliased had *more* copy waves per step (2.05) than the one that failed (1.48).

Corollary for what follows: trying to remove copy rejections can break the mechanism. The target is not "zero rejection" but "the fewest waves while keeping the pressure that makes the copy land".

## The readback reads only one slot out of ten, and the sweep self-destructs (2026-11-30)

**Corrected on 2026-12-01:** the readback reads the ten slots in production and returns `aliased` at slot 0 over thirteen attempts. See "The readback reads the ten slots and always returns slot 0". The diagnosis on the sweep remains valid: seven taps cost about 150 waves.

The real structure (T59, qualified S2 reference on console) is an array of 10 descriptors of `0x90` (`0x5A0`), indexed by `(offset >> 14) % 10`, and lookup compares a range (`base + readOffset - offset`), not an exact key. A prefix written at `g` lands on descriptor `k` only if `g = d + 0x90k`. The readback reads only `ALIAS_OFFSET`, so always slot 0: a landing on slots 1 to 9 is counted `original` and the information is thrown away. Reading `R_k = ALIAS_OFFSET + 0x4000k` makes the hit visible and gives `d = g - 0x90k`. `ALIAS_OFFSET_BUCKET_BYTES = 0x28000` does not change slot: `0x28000 >> 14` equals 10, and `10 % 10 == 0`. This knob tests range coverage, not the link between heap position and bucket index.

`d` is additive: `0x310` (buffer) + `0x500` (unknown) + `0x1B30` (pin) = `0x2340`, and `0x810` without pin. The `0x500` is not identified; explaining it would turn `d` into a formula.

The sweep cannot cover the degraded state (`0xC000` against a window of `0x2800`) and it causes it: seven taps cost about 150 waves and their commits, which is exactly what pushes `counter3` from `0x8c000` to `0xb8000`. Do not reduce copy waves: per-step pressure is the mechanism. Do not use the signed single-wave prefix for the copy, it would remove this pressure. Detail, grooming catalog and plan: `llm/HEAP-ADAPTIVITY.md`.

## Correction: `preReleaseUsed` measures window churn, not release

My previous reading was **inverted**. `counter5` is **free** space: `held = before - 0x2FF0` (the 59 reservations), and `preReleaseUsed = held - pre` measures what the wave consumes *in addition* between the held group and the `pre` probe. It is not "release returns nothing", it is "the wave did not allocate enough during the window".

And churn is **quantized in pages of 0x4000**: `0x690` = zero pages allocated, `0x4690` = one page, `0x8690` = two. The `>= 0x2600` gate therefore requires exactly **one fresh page allocated in the window**, and nothing more.

Measured distribution, per analyzed wave:

| run | waves with ≥ 1 page | waves at 0 pages | copy plan |
|---|---|---|---|
| 190144 | 7/8 (87%) | 1 | 8 waves, 6 steps on the first try |
| 191059 | 7/23 (30%) | 16 | 23 waves |

All accepted waves have ≥ 1 page, all rejected ones have 0: the predictor is not `state=` but **the rate of waves that allocate a page**. And `state=` does not predict it: 190144 had `state=0xa0000` with 87%, 191059 had `state=0x4000` with 30%. The `HEAP_STATE_WARN_ABOVE` warning was therefore removed; it rested on a false model.

It is the real target of grooming: obtain a fresh page per copy wave, and `WAVE STATE` gives this rate for free.

## (obsolete) The degraded state shows in `pre-release`

`logs/20261130-183632-995Z.log` is the control test: the **canary** path, which had 4/4 reliability, gives **0 flips over 22 positive waves** at `counter3=0xb8000`. The four attempts report the same cause:

    issue=pre-release cache hold was ~7872B below the 0x2600-byte minimum

That is `preReleaseUsed ≈ 1856` bytes, versus `0x4690` (18064) and `0x8670` (35152) in the runs that worked: **the release of the 59-reservation group returns almost nothing anymore** (factor 10). It is not a timing or offset question: the primitive itself no longer has freed free memory for the copy to reuse.

Consequences:

- The hostile state is not specific to direct mode. Canary and direct fail on the same `counter3`, so the predictor remains the counter, not the path.
- The repair is a **hard reboot** (`fsp-srv` restarts) or a fresh save, as in STABILITY_STUDY (62.6 MiB free versus 46.6 degraded). A game relaunch repairs nothing.
- Before this run, 22 positive waves × 7 MiB were written and committed in an already degraded state, that is, exposure for nothing. `PRE_RELEASE_ABORT_WAVES = 2` now stops the campaign at the second positive wave rejected on `pre-release`, with the message that says what to do.

Reading threshold: `cache=` on an accepted copy step. Above `0x4690` the heap returns its memory; around `0x740` it is exhausted.

## State is a budget: a bench consumes it, a hard reboot returns it

Direct comparison, same console, ten minutes apart:

| state | counter3 | positive flips | step `cache=` | alias | copy waves |
|---|---|---|---|---|---|
| degraded | 0xb8000 | 0/22 (0%) | ~0x740 | 0/3 | 46 (15.3/attempt) |
| after hard reboot | 0x4000 → 0x40000 | 4/5 (80%) | 0x4690 | 4/4 | 41 (10.25/attempt) |

The canary, which is the reference path, went from 0% to 80% flips **without a single code change**. The variable is the `fsp-srv` state, and hard reboot is the only verified reset. The degraded save was not the cause: it was not deleted.

What this imposes as protocol:

- **One bench per reboot.** An 82-wave run already brought `counter3` from `0x4000` to `0x40000`; the previous successful run had pushed it to `0xb8000`, where nothing flips anymore.
- **The decisive witness is `cache=`**, not `counter3`: `0x4690` and above = the group returns its memory, `~0x740` = exhausted. `counter3` gives the trend, churn gives the verdict.
- `PRE_RELEASE_ABORT_WAVES = 2` cuts the campaign at the second positive rejected wave, to avoid writing 20 × 7 MiB in an already dead state.

## Review of the direct track: measurement tool, not a shorter path

All observed direct-mode failures came from degraded states, not from the mode. But at equal state, canary costs 20.5 waves per attempt and direct with warmup 23. The campaign is therefore not a cost to remove: its waves are the grooming. Direct remains useful for measuring (`warmup=`, `rejected=`, offset sweep), not for shortening the production run.

## The full chain ran with the current config

`logs/20261130-184610-332Z.log`, full run (`BENCH_STOP_AFTER = "off"`, canary), **16 seconds, 3 attempts, success on the third**:

- attempt 1: canary flipped, alias 7/7 steps installed, but `Cache alias readback is original` → memory search skipped;
- attempt 2: alternative allocation order (reservation group before the candidate, `delta=-0x9e70`), alias placed, `No memory candidates were found`;
- attempt 3: `delta=-0x6cc0`, verified alias, `MEMORY ADDRESS VERIFIED`, `USER STORAGE ACCESS VERIFIED`, `You just Civ Sevened your machine, congrats`.

Two facts to keep:

1. Attempts 1 and 3 have the **same** `delta=-0x6cc0` and the same offset, and one fails while the other succeeds. The payload attempt scale is therefore necessary, even on a fresh state: the alias verdict is not deterministic per launch.
2. The chain after the alias (memory search, metadata anchor, FSP root identity, promotion) works with the pin phase, warmup schedule and guards added this session: nothing was broken.

Since this commit, each log carries its name on the second line (`Run: …`) and its settings (`Settings: mode=… · stops after=… · offset=… · ladder=… · warmup=… · pin=…`). The `Heap baseline:` line also carries `state=0x…`, the counter that predicts churn, so the state is readable without the bench summary.

## State instrumentation for the grooming solver

The seven lines of `llm/LOG-INSTRUMENTATION-SPEC.md` are in place. No IPC read added, no wave added: `analyzeWave` already captured the four snapshots (`counterVector.before/held/pre/after`), everything is formatting.

| Line | Status | Content |
|---|---|---|
| L1 `Heap baseline:` | always | `counter5 · state · c4 · c9` |
| L2 `Pin:` | always (direct) | `… · state · c9` after the pin phase |
| L3 `Heap before memory alias:` | always | `state · c4 · c9` in addition to the delta |
| L4 accepted step | verbose | `· state=` |
| L5 step rejections | verbose | `· state=` |
| L6 `WAVE STATE:` | verbose | `c3=b,h,p,a c5=b,h,p,a` per analyzed wave |
| L7 `ATTEMPT STATE:` | always | `start · before-alias · end · alias · steps · waves` |

The formatters live in `src/core/log-format.mjs` (pure, testable) and are covered by `tools/test-log-state.mjs`. Reminder: L4-L6 go through `verboseLog`, so they appear only in verbose mode; it is the one to enable for a data collection.

## The state threshold, and why a run must stop by itself

Two consecutive runs, 19:59 and 20:01:

| run | baseline `state=` | flips | alias | issue |
|---|---|---|---|---|
| 185955 | 0xf0000 → 0xe8000 | 0/31 | 0/10 attempts | failure |
| 190144 | 0xdc000 → 0xd4000 | 2 attempts | **aliased**, 8 copy waves | PID 1 |

The threshold is bounded by these two points: `0xd4000` works, `0xe8000` and `0xf0000` do not. `HEAP_STATE_WARN_ABOVE = 0xe0000` therefore warns from the baseline, before the first wave, and advises a game relaunch then a hard reboot.

Two behavior fixes:

- The `PRE_RELEASE_ABORT_WAVES` safeguard cut the campaign but not the run: the failed run burned **10 attempts and ~90 waves** while the first already carried the witness. The run now stops at the first attempt that reports `heapPressureExhausted`, with reboot advice.
- A game relaunch **frees part** of the state: `0xe8000` before, `0xdc000` after, and the next run succeeded. It is therefore not "nothing" as we had written after 182647/183337 (same `0xb8000` seven minutes apart): the relaunch returns the game's allocations to the service, without returning the service to its boot state. A hard reboot remains the only complete reset.

The copy plan of the successful run: 8 waves for 7 steps, of which 6 accepted on the first try, the best measured (versus 2.05 waves per step on average before). A single step was rejected, on `pre-release`.

## Direct mode passes 3/3 without a campaign, and the "one page" model is exact

`logs/20261130-191812-584Z.log`, direct + pin + 6 warmup waves, `BENCH_STOP_AFTER = "alias"`: **3/3 `alias-confirmed`** over three taps at the same offset, 23.3 waves per attempt (setup 25, copies 45).

Perfect correspondence between measurement and gate, over the 44 copy waves:

| fresh page allocated in the window | waves | accepted |
|---|---|---|
| ≥ 1 (`held - pre >= 0x4000`) | 21 | **21** |
| 0 (`0x690`) | 23 | **0** |

Page rate by wave type, all runs combined:

| run | copy waves with ≥ 1 page |
|---|---|
| canary 190144 | 7/8 (88%) |
| canary 191701 | 14/25 (56%) |
| direct 191812 | 21/44 (48%), warmup: 14/18 (78%) |
| canary 191059 | 7/23 (30%) |

Conclusion: direct warmup allocates pages *at least* as often as copy waves, so the groomer is not the weak link. The copy rate (~50%) is a property of the copy waves themselves, campaign or not: about two waves per step are needed in both modes.

Instrumentation bug found in this run: a pin wave was logged `gate=shape,...` while the pin was qualified. A pin wave **always fails** `pre-release` by construction; the pin consumes 6960 of the 12272 bytes returned by the group, below the minimum of 9728. The verdict of a pin wave is `pinFirstWaveQualified`, which the line now uses.

Consequence for what follows: direct mode no longer has a measured handicap on the alias. The open question is whether it carries the later stages (memory search, address, promotion), which never ran without a campaign.

## Cost of a failure: direct had no safeguard

`BENCH_STOP_AFTER = "off"` implies `benchMode = false`, so `attemptLimit = BASE_ATTEMPTS = 10`. The sweep taps cap nothing: they only raise the limit. A production run can therefore go to ten attempts in both modes.

| case | waves |
|---|---|
| direct, worst case (10 × (pin 5 + warmup 6 + 7×10 copies)) | 810 |
| canary, worst case (10 × (campaign 13 + 7×10 copies)) | 830 |
| canary in observed failure (185955) | ~100, 71 s, campaign guard active |
| direct in observed failure (183337, 3-attempt bench) | 62, guard absent |

The theoretical cap is the same, but the real behavior diverges: the canary stops at the first attempt that reports `heapPressureExhausted`, direct had nothing. Hence `COPY_PRESSURE_ABORT_WAVES = 12`: twelve consecutive copy waves without a fresh page stop the plan, then the run, with reboot advice. Twelve is twice the longest healthy series measured (five, run 191059 step 5), because a copy wave has a legitimate reason to miss; the manager returns a page on only ~50% of waves even when healthy.

Cost of a direct failure after this safeguard: ~2 copy steps instead of 7, i.e. about 25 to 30 waves for the first attempt, and immediate stop of the run.

**Removed on 2026-12-02.** The guard could not fire: `pressureMisses` caps at the copy budget per step (ten at the time, four today) and the threshold equals twelve. With equal floors, the branch that increments it is even unreachable: `window` already tests `pre-release` at the same floor, so a low `pre` is classified `window`. The constant, the counter and the `heap-pressure-exhausted` stop in `core.js` were removed; readback remains the only judge, and a dead state now costs the full attempt budget.

## The copy and address budgets are separate (2026-12-02)

`MAX_COPY_WAVES_PER_STEP = 5` and `MAX_ADDRESS_WAVES_PER_STEP = 5` bound the copy loop and the address/retirement stages respectively. The choice comes from the 1-2/12 runs, `0x600` floor: out of 467 accepted copy steps, 455 are at wave 1, 9 at wave 2, 2 at wave 3 and 1 at wave 4. No recent alias exceeded three waves; the only step at 4 is path recovery of `124318` a2, whose plan then fails at step 3. Five leaves one wave of margin over the observed maximum of both loops.

The 13 recoveries at 5-8 waves are all from **2026-11-30** (20:11 to 21:29), in canary campaign or direct with `warmup=6`, under the high floors `0x2600/0x2810`; the current low floor does not reach them. If the high arm returns, raise the budget with it: a cap at 5 loses recoveries at 6-8 waves.

## Direct mode does the full chain on the first try, in 8.6 s

`logs/20261130-192352-216Z.log`: **direct, without campaign, PID 1 on attempt 1**. `Pin: waves=3 · warmup=6` (`state=0x4000`), alias `7/7` in 15 copy waves, `MEMORY ADDRESS VERIFIED`, `USER STORAGE ACCESS VERIFIED`, 8.6 seconds total.

| path | attempt | waves | duration |
|---|---|---|---|
| direct 192352 | 1 | **24** | **8.6 s** |
| canary 184610 | 3 | ~55 | 16 s |
| canary 190144 | 2 | ~40 | 16 s |
| canary 191701 | 2 | ~45 | 25 s |

At comparable page rate, direct therefore halves the cost in waves and in time, because it has neither campaign nor flip phase. This is the first measurement that supports the hypothesis "direct is the best method if grooming holds": a pin qualified in 3 waves and 6 warmup waves suffice, with 5/6 warmup waves carrying a page.

Copy plan detail: 15 waves for 7 steps (1,1,1,2,6,1,3). Step 5 cost six waves, under the abort threshold of twelve, and step 7 three.

Instrumentation defect to fix someday: `before-alias=0x0` on the `ATTEMPT STATE` line, while `state=0x4000` everywhere else. Field 3 read by the probe can be null when it replies before the counter is filled. No consequence on decisions, but the line is ambiguous.

## Second direct run: PID 1 again on the first try, 8.0 s

`logs/20261130-192829-883Z.log`, same config: pin in 2 waves, 6 of warmup, alias `7/7` in 11 copy waves, PID 1 on attempt 1.

| direct run | pin | warmup (pages) | copies (pages) | waves | duration |
|---|---|---|---|---|---|
| 192352 | 3 | 5/6 | 7/15 | 24 | 8.6 s |
| 192829 | 2 | 2/6 | 7/11 | 20 | 8.0 s |

**The warmup page rate is not the predictor**: 5/6 in one run, 2/6 in the other, and both pass. Copy waves obtain their pages themselves (47% and 64%), and warmup therefore does something other than produce pages, probably moving allocation order or free-list state. Warmup tuning remains open, but its effect does not show in the page counter.

Production reliability, direct mode, first try: **2/2**, compared to canary on recent full runs (attempt 2, 2 then 3). Direct not only halved the cost, it also removed extra attempts.

## Third direct run: PID 1, but on the second attempt, and not because of the alias

`logs/20261130-193525-380Z.log`: **both** attempts aliased (`readback=aliased`, 23 then 15 waves). The first died at discovery:

    Memory search details: rounds=6 + 4 monitor; changed links=0; read error=none.
    Stopping reason: No qualified pointer candidates; skipping address qualification and promotion.

The second found `changed links=1`, a single candidate sufficed, and the chain went to `USER STORAGE ACCESS VERIFIED`.

Discovery yield, `changed links` per attempt: 6, 15, 0, 1. It is the only remaining failure mode of the direct path, and it is independent of the alias.

Reliability markers, three launches, direct mode:

| launch | attempt | alias | discovery | PID 1 |
|---|---|---|---|---|
| 192352 | 1 | aliased | 6 links | yes |
| 192829 | 1 | aliased | 15 links | yes |
| 193525 | 1 | aliased | **0 links** | no, retry |
| 193525 | 2 | aliased | 1 link | yes |

**The alias is 4/4 on the first try.** The retry concerns only the pointer search.

Detail that is not a cause: the line `6/8 storages prepared (attempted=7; stopped=storage-open-failed-at-7)` appears in **all** runs, successful as well as failed. The 7th opening always fails; it is a build constant, not a symptom. `MAX_EXTRA_NEIGHBORS = 8` and the loop stops at the first missing opening.

## Capture window: a score, zero IPC, zero decision

`scoreCaptureWindow` (in `src/core/steps/discovery.mjs`, exported for the test) walks the `captureReleaseBaseline` buffer already in memory and counts values that betray `fsp-srv` structures according to the owner model (T59: `0x4000` block size at `+0x28`, `0x5A0` table at `+0x50`, aligned block pointers in `[2^32, 2^39)`).

    WINDOW SCORE: sampled=0x40000 of 0x200000 · words=… · caps=… · tables=… · ptrs=… · blockPtrs=…

Settings: `WINDOW_SCORE_BYTES = 0x40000`, `WINDOW_SCORE_STRIDE = 0x10`. The score samples (32,000 reads) instead of traversing the full 2 MiB (262,000 reads); both constants exist to enlarge when the question asks for it. **Nothing reads this score**: it is in `verboseLog`, and a false positive would cost an entire attempt while sterile discovery represents only one attempt in four.

It is the measurement that will make the `+0x20` block placement comparable between two runs, which neither `counter5` nor `counter3` knows how to do (identical vector between the 20:23 full run and the 20:35 attempt 1, with opposite outcomes).

## First window score reference, and my prediction was half wrong

`logs/20261130-200354-340Z.log`, full direct run, **PID 1 on the first try**, 25 waves, 10.6 s (pin 4, warmup 6, copies 15: 1,5,1,1,3,1,3).

    WINDOW SCORE: sampled=0x40000 of 0x200000 · words=15360 · caps=2 · tables=0 · ptrs=261 · blockPtrs=7

Reading: the window delivers its full 2 MiB (`delivered=0x200000` on each round) and contains **261 canonical pointer-type values** out of 15,360 sampled words, but only 2 `0x4000` and **no** `0x5A0`.

So the window does carry heap with pointers, but **the T59 cache table geometry (capacity `0x4000`, table `0x5A0`) is not represented in the sample**. I had predicted non-negligible `caps`: wrong. The usable signal is `ptrs`, not descriptor markers.

Discovery of this run, per round (neighbor closed): `changed` = 3,3,1,1,2,3 and `candidates` = 2,3,1,1,2,2, i.e. 13 modified links and 11 candidates, the most fertile measured, and no monitor round was used.

Reliability of the direct path in production: **4 launches out of 4 up to PID 1**, of which 3 on the first try (1, 1, 2, 1 attempts), 20 to 38 waves.

Next step to validate the instrument before using it: enlarge `WINDOW_SCORE_BYTES` to `0x200000` on one run. If `caps` and `tables` remain at zero over the full 2 MiB, then it is the geometry derived from T59 that does not apply to this window, and the score must reduce to `ptrs`.

## The entire window does not contain the cache descriptors

`logs/20261130-201201-115Z.log`, score over the full 2 MiB:

    WINDOW SCORE: sampled=0x200000 of 0x200000 · words=130048 · caps=0 · tables=0 · ptrs=316 · blockPtrs=23

**Zero** `0x4000` capacity, **zero** `0x5A0` table, over the whole window, while discovery was fertile (PID 1 on the first try, 5/5 on direct launches). The descriptor geometry derived from T59 is therefore not in what the alias reads, normal: the read follows the block pointed to by `+0x20` then overflows onto heap, it does not walk the bucket tables.

The only usable signal is pointer density, and it is concentrated at the head: **1.70%** canonical values in the first 256 KiB versus **0.24%** overall, seven times more. The head sample was therefore the right choice, and `WINDOW_SCORE_BYTES` returned to `0x40000`.

Instrument status: it measures something (pointer density at the head of the window) but we still have **no sterile reference window** to know whether it discriminates. It remains under observation, without decision, and without further investment: the expected gain from pre-grooming is below the noise, while the copy floor A/B can return ~9 waves per run.

Direct reliability in production: 5 launches out of 5 up to PID 1, of which 4 on the first try. This run cost 38 waves (pin 2, warmup 6, copies 30: 4,7,2,2,8,3,4), the most expensive measured; the starting state was `0x128000`.

## Fix: the window gate rejects before the field gate

The first floor A/B **was inert**, and the log already said so: `rejects: window=5, cache=0` on each unresolved step. `checkWindow` (`wave.mjs:809`) tests `WINDOW_MINIMUM_CACHE_HELD` (0x2600) and feeds `wc.ok`, hence `result.window`; copy acceptance requires `wResult.window` **before** comparing `preReleaseUsed` to `FIELD_MINIMUM_CACHE_HELD` (0x2810). Lowering only the field floor therefore changed no decision; waves at `0x690` were already dead at 0x2600.

Fix: `CACHE_FLOOR_SCHEDULE` carries pairs `[window floor, field floor]`, resolved by `resolveCacheFloors` (pure, exported from `config.mjs`, tested by `tools/test-cache-floor.mjs`), and **both** constants are assigned on the attempt config. The run displays its arm:

    Cache floors: window=0x2600 · field=0x2810

The low arm uses `0x600` and not `0`, to accept waves at `0x690` (the real case under test) while refusing a probe that saw nothing at all.

Two review points not retained, with the reason:

- **"two boots, fixed floor"**: the measured inter-launch drift (`state=0x4000` at 20:03 versus `0x128000` at 20:12, i.e. 1168 blocks) is eight times larger than the intra-launch drift (142 blocks). Comparing two boots would therefore be noisier, not less. The cleanup bias exists, but the high/low/high/low alternation spreads it over both arms.
- **the non-idempotent helper**: fixed, it is pure and takes fallbacks as arguments.

## Second freeze, and it has nothing to do with the floor

`logs/20261130-202128-549Z.log` stops after 23 lines, but pay attention to what it shows:

    ======== ATTEMPT 1 ========
    Cache floors: window=0x2600 · field=0x2810     ← HIGH arm
    WAVE STATE: step=pin wave=1 pre=0x1b30 gate=shape,margin>=30+...
    WAVE STATE: step=pin wave=2 pre=0x1b90 gate=shape,... · wave=3 gate=accepted
    WAVE STATE: step=warmup wave=1 pre=0x690 gate=pre-release
    (nothing more)

The freeze is in the **high arm**, the one that succeeded five times in a row, and the low arm never started. So it is not `0x600` that broke something: it is the same intermittent freeze as `191059` (20:11, address phase), and it leaves the console in `STATE IS UNKNOWN` → hard reboot.

Count: **two freezes out of eleven direct launches** (~18%), both in a wave, with the configuration known to be good. It is the most important fact of the session: a freeze during a wave leaves `fsp-srv` in the middle of a transition, so it is a safety risk, not an annoyance.

Practical consequence: the floor A/B is suspended. An experiment that requires four attempts in a row cannot be concluded on a console that freezes one launch in five, and the crash destroys the comparison before the low arm has run. `CACHE_FLOOR_SCHEDULE` returned to empty, the payload to the production path, and the next useful measurement is the **freeze rate** on the config known to be good.

Detail observed in passing, to be compared with future runs: `c3` went from `0x230000` to `0x218000` on the three pin waves (-24 blocks), and the following warmup wave had `pre=0x690`, so zero pages.

## Wave phase markers, to locate the freeze

The log survives the freeze (it is written as it goes) but it only says the **last completed wave**. Between that line and the block, four blocking calls remain that nothing logs: `writeDirtyData`, `openReservationGroup` (59 sequential IPC), `prepareReleaseRequest` and `executeWave` (11 threads).

`WAVE_PHASE_MARKERS = true` (diagnostic, to set back to `false` for a production measurement) writes four lines per wave:

    WAVE PHASE: step=warmup wave=2 phase=start
    WAVE PHASE: step=warmup wave=2 phase=dirty-written
    WAVE PHASE: step=warmup wave=2 phase=group-held
    (then WAVE STATE … if the wave returned)

The last written marker therefore names the block, and the distinction is about safety, not curiosity: blocking **before** `executeWave` means no worker was in flight, while blocking after `group-held` means eleven threads suspended in `fsp-srv` with a group of 59 reservations held, the worst case of `BRICK_RISKS §1`.

Disabled by default because logging between two waves costs time and could disturb the state a production measurement seeks to observe.

## A freeze leaves a residue that costs the next attempt

`logs/20261130-202635-458Z.log`: PID 1 on **attempt 2**, but attempt 1 did not die from the heap:

    Could not prepare temporary save data.
    (reason=scratch-path-must-be-absent; detail=result=0x00000000)
    HOLE FALLBACK: initial=already-absent; delete=not-needed; commit=0x0/0x0 …
    STATE IS SAFE - continuing.

It is the residue of the 21:21 freeze: cleanup had never run, so `/hole` still existed. The payload refused it, the fallback path verified it absent, and attempt 2 left. The cost of a freeze is therefore also paid **on the next launch**, in one attempt. After hard reboot, `state` returns to `0x4000`.

Direct count in production: **6 launches out of 7 up to PID 1** (of which 4 on the first try), the seventh being the 21:21 freeze.

## The window score does not discriminate

Three fertile windows, three very different pointer densities:

| run | ptrs | blockPtrs | issue |
|---|---|---|---|
| 200354 | 261 | 7 | PID 1 |
| 201201 | 316 | 23 | PID 1 |
| 202635 | **77** | 22 | PID 1 |

A factor of four between two windows that both lead to promotion. There is therefore no usable density threshold, and the score remains what it is: an observation line without a decision. The window control track is closed for good; it would have no stable reference.

## The churn floor is not causal, and my "one page" conclusion is refuted

`logs/20261130-202916-922Z.log`, A/B over four attempts (three ran):

| attempt | arm | floors | copy waves | readback |
|---|---|---|---|---|
| 1 | high | `0x2600` / `0x2810` | 19 | aliased |
| 2 | **low** | `0x600` / `0x600` | **7** (one per step) | aliased |
| 3 | high | `0x2600` / `0x2810` | 12 | aliased |

In the low arm, five steps were **accepted with a churn of `0x690`, zero fresh pages** (steps 3, 4, 5 and two warmup waves), and the alias verified anyway. So:

- churn during the window **is not a condition** of landing;
- my conclusion "a fresh page is needed" was the very definition of the gate, not a measurement; it is refuted;
- the `pre-release` gate inherited from the reference rejects waves that work, and cost 5 to 12 waves per attempt.

Cost per attempt: **15 waves** in the low arm (pin 2 + warmup 6 + copies 7) versus 23 and 27 in the high arm.

Two honest caveats: only one low sample versus two high, and the low arm runs after attempt 1's cleanup (bias flagged by the review). The third sample is high and costs 12 waves, so the effect is not explained by cleanup alone.

Protocol detail: with a one-candidate scale and three taps, the sweep runs out after three attempts, so the fourth arm never ran.

Edge consequence not to forget: `PRE_RELEASE_ABORT_WAVES` and `COPY_PRESSURE_ABORT_WAVES` both counted `pre-release` rejections. With a low floor, the guard no longer triggers on a dead state; readback becomes the only judge, and a dead state would cost three attempts of 15 waves instead of a stop at the first. The second guard was removed on 2026-12-02; `PRE_RELEASE_ABORT_WAVES` belonged to the removed canary campaign.

## Expected exposure: the low floor without a guard is not a safety gain

Each wave is a unit of exposure (`BRICK_RISKS §1`), so what matters is the **expected exposure per launch**, not the cost of the happy case.

| configuration | successful run | dead state | expected (75 / 25) |
|---|---|---|---|
| high floor + `pre-release` guards | 27 waves | 4 to 12 (the guard cuts) | **22.3** |
| low floor, without guard | 16 | 3 × 15 = 45 | **23.3** |
| low floor + readback guard | 16 | 2 × 15 = 30 | **19.5** |

The low floor alone **trades 11 waves gained for 33 lost** when the state is dead: at equal failure rate, it is slightly worse. The share of degraded states is 25% in the logs (3 launches out of 12).

Hence `READBACK_FAILURE_ABORT_ATTEMPTS = 2`: two consecutive attempts whose readback returns `original` stop the run, with reboot advice. Two and not one, because run 184610 missed its first readback then aliased on the second attempt of the same launch; two in a row never recovered in the logs. With this guard, the low floor becomes a real gain: 19.5 versus 22.3 expected exposure waves, and the happy case drops from 27 to 16.

## Low floor in production: PID 1 on the first try, perfect copy plan

`logs/20261130-203328-034Z.log`, `window=0x600 · field=0x600`:

    Pin: waves=4 · warmup=6
    copy plan: [1,1,1,1,1,1,1] = 7 waves
    Cache alias readback=aliased
    MEMORY ADDRESS VERIFIED · USER STORAGE ACCESS VERIFIED · PID 1

**17 waves, 8.3 s**, versus 20 to 38 and 8 to 11 s with the high floor. The copy plan reaches its theoretical floor of seven waves, one per step, of which two accepted with a churn of `0x690` (zero pages). Address and promotion therefore pass with an alias placed on waves without churn: the `pre-release` gate inherited from the reference was indeed an over-conservative proxy, not a condition.

Window score of the same run: `ptrs=6`, the lowest value measured, with PID 1 at the end. One more point against this score as a predictor (77, 261, 316 and now 6, all fertile).

## Third freeze, and this time there is a pattern

`logs/20261130-203423-530Z.log`, low floor, stops after the **first warmup wave**:

    Pin: wave=1 gate=shape,... (rejected) · wave=2 gate=accepted
    WAVE STATE: step=warmup wave=1 gate=accepted pre=0x4690
    (nothing more)

Comparison with the 21:21 freeze (`202128`, high floor): it also stopped right after warmup wave 1, but that one had `pre=0x690` and was **rejected**. In both cases wave 1 is the last line and the next never returns, with opposite gate outcomes.

So: **two freezes out of two in the direct path fall at warmup wave 2**, and the third freeze (191059) was elsewhere, in the canary path address phase. It is no longer background noise spread at random, it is a precise point. Since the phase markers were off for the A/B, we do not know which of the four blocking calls failed; they are reactivated for the continuation.

Safety reminder: after a freeze, a **normal** reboot is exactly what `BRICK_RISKS` forbids, because a clean shutdown can trigger the flush of a dirty entry. Only hard reboot (15 s on the button) cuts power first.

## The low floor fails in some states, and the readback guard did its job

`logs/20261130-203609-483Z.log`, after hard reboot, floor `0x600`:

    T1: start=0x60000 · 16 waves · alias=original
    T2: start=0x50000 · 16 waves · alias=original
    The alias readback came back original on 2 consecutive attempts; stopping …
    STATE IS SAFE TO RESTART

The guard added an hour earlier triggered: **32 waves instead of 45**, and the run stopped with a clean state. It works.

And the page profile does not explain it:

| run | pages per step | issue |
|---|---|---|
| 203328 | `[1,0,1,1,0,1,1]` | aliased |
| 203609 T1 | `[0,0,1,2,0,0,1]` | original |
| 203609 T2 | `[1,1,1,1,0,0,1]` | original |

Attempt 2 has **the same page profile** as the successful run and it fails. The page count therefore predicts nothing, which definitively buries the model.

What this changes: the churn gate retains real value **in bad states**. In a good state it costs 5 to 12 waves for nothing (21:29 A/B), in
bad state it rejects and retries, and it is the retries that save the run. A **fixed** floor is therefore always the wrong choice on one side or the other.

Setting retained: **increasing** floor, `0x600` on the first attempt, `0x2600`/`0x2810` afterwards. The happy case pays 16 waves, the degraded case pays 16 then 25, and the readback guard bounds the whole at two failures.

## Increasing floor: the cheap arm suffices in the happy case

`logs/20261130-203940-305Z.log`, `CACHE_FLOOR_SCHEDULE = [[0x600,0x600],[0x2600,0x2810]]` with `CACHE_FLOOR_CLAMP_LAST = true`: **PID 1 on the first try, 16 waves, 8.1 s**. Copy plan `[1,1,1,1,1,1,1]`, seven waves, of which three with zero pages (`[0,1,1,1,0,1,0]`). Attempt 2 never ran.

Count of launches with floor `0x600` on the first attempt:

| run | starting `state` | waves | issue |
|---|---|---|---|
| 203328 | `0x11c000` | 17 | PID 1 |
| 203423 | `0x22c000` | n/a | freeze at warmup wave 2 |
| 203609 | `0x60000` / `0x50000` | 16 + 16 | readback `original` ×2, guard |
| 203940 | `0x10000` | 16 | PID 1 |

Two successes, one freeze, one full failure. The full failure is the only case where the strict floor could have helped, and that is what escalation covers: it has not yet been exercised in real conditions (no failed first attempt since it was put in place), so the `16 + 25` path remains to validate.

## Prefix displacement requires pre-priming the descriptors (2026-12-01)

The readback covers the 10 descriptors (`ALIAS_READBACK_SLOTS = 10`), not only slot 0. The 18-byte prefix rewrites the descriptor's key (`+0x00`, `+0x08`, `+0x10`) and leaves the block pointer `+0x20` intact (T59). The prime comes from the block read at offset 0, so from descriptor 0 alone: on a descriptor `k`, a read at `ALIAS_OFFSET + 0x4000k` returns `base_k + 0x4000k`, never the prime, unless the blocks are allocated in decreasing order (`base_k = base_0 - 0x4000k`).

A never-read slot has `base = 0`. After a shifted landing, the rewritten key covers `R_k` by its `0x4141…` size, so a raw read dereferences `0 + 0x4000k` in fsp-srv: FS module abort, not a JS exception. Under the "key compared to bucket" model, it is a miss and the read says nothing. The 90 readbacks in the logs (39 `aliased`, 51 `original`, zero `unexpected`) are compatible with both models.

Consequence: `captureReadbackBaselines` reads `R_1`…`R_9` before the copy to give each slot a valid block, and the readback compares each slot to its baseline after the copy. Verdict `displaced` + slot `k`, so `d = markerOffset - 0x90k`. Cost: 9 blocks of `0x4000` held before the copy, which can shift `d`; the first attempt measures it, the `-0x90k` correction repairs it. In a saturated state, these blocks can cost a neighbor opening at discovery.

The K=142 groom is disabled (`GROOM_FILL_BLOCKS = 0`): the four runs measure a net delta of `-0x14000` (5 blocks) then an exact return, so it does not build the 2.3 MiB pool it supposes. The `src/core/steps/groom.mjs` code remains in place for a test at verified dose.

## Address stage failure invalidated a dirty header and killed fsp-srv (2026-12-01)

`logs/20261201-122854-479Z.log`, attempt 2: alias `aliased`, two candidates, then the address read guards reject both (`Metadata: anchors=0`). The signed plan (`buildSignedCachePlan`) installs a `0x28` B header with `+0x10..+0x13 = 1`, so `+0x11` dirty, and `+0x20` points to the target RAM. Cleanup takes the "State A" path (candidate cache invalidation) for lack of a retained endpoint, and `IStorage::OperateRange` on a dirty entry **flushes** it instead of discarding it: no cleanup line appears anymore, fsp-srv dies in the call. This path had never been exercised (no `Address: rejected` in previous logs).

Guard added: `installAddressHeader` records `addressHeaderDirty` from byte `+0x11` (a shorter header preserves it), and `retireCandidateCacheAndClose` refuses invalidation without a retained endpoint: it logs `STATE IS UNSAFE` and requests a hard reboot. An address stage failure therefore now costs a reboot, not a crash. The primed readback is not the cause: it was `aliased`, so exited at slot 0 before the additional reads.

To investigate if address failures become frequent: restoring a clean key (18 B prefix, `+0x11 = 0`) before cleanup would cost seven waves and avoid the reboot, provided the copy lands on the same descriptor.

## The primed readback breaks promotion by the array signature (2026-12-01)

`logs/20261201-124318-214Z.log`, attempt 3: alias `aliased`, address stage verified (`MEMORY ADDRESS VERIFIED`, FSP root verified, PID read), then promotion fails on `no unique qualified retained cache array/owner pair` and cleanup raises the "dirty address header" guard.

Cause: the root scan recognizes the owned cache array by its **unused tail** (`isSafeCacheTail`: zeros or a known path) and the owner by `+0x20 = storageSize`, `+0x28 = 0x4000`, `+0x48 = array`, `+0x50 = 0x5A0`, `+0x58 = 10`, `+0x60 = 14`. Priming descriptors 1 to 9 fills this tail with valid keys and pointers, so the array is no longer recognized, `retainedPairKeys.length` equals 0, and `installRetainedEndpoint` refuses.

Consequence: `ALIAS_READBACK_SLOTS = 10` is reserved for the alias diagnostic alone (`BENCH_STOP_AFTER = "alias"`). A full run keeps `1`, otherwise promotion cannot succeed. The rest of the path is healthy: attempt 3 aliased in 8 waves, found 3 candidates and verified the address.

Field note: attempt 2 lost step 3 over 10 waves `changed=canary` (`path mismatch`), the already-known placement failure mode. And attempt 1 failed on `scratch-path-must-be-absent`, residue left by the skipped cleanup of the crashed run; HOLE FALLBACK cleaned it and attempt 2 left clean.

## Priming becomes compatible with promotion again (2026-12-01)

`isSafeCacheTailOrCleanEntries` (`src/core/helpers/util.mjs`) accepts, alongside the empty or path tail, a tail filled with **clean descriptors**: a `0x4000` size, a block-aligned offset in the storage, a canonical pointer and `+0x11 = 0`. The three call sites go through it: `scanRetainedNativeChunk`, `isRetainedArrayRecord` and `isInvalidRetainedCacheArraySnapshot`. Array identity remains entry 0 (the plan header), so the guard is not more permissive on identification; it only permits the zeroing of a tail that the readback filled. Bootstrap then zeroes the tail as before: the 9 primed blocks leak (144 KiB) but no dirty data is lost.

Consequence: `ALIAS_READBACK_SLOTS = 10` can run on a full run. To validate on console: a primed run must pass alias → discovery → address → promotion. If it still breaks, the message distinguishes the three guards: `no unique qualified retained cache array/owner pair` (scan), `retained bootstrap does not expose its recognized owned cache array` (snapshot) or `retained owner snapshot failed structural checks` (owner).

Then only: the correction loop `marker -= 0x90k` on a `displaced`. It corrects only landings **inside** the array (positive slot); `original` and `changed=canary` are misses of another type, which the marker does not repair.

Correction loop implemented: after a `displaced at descriptor k`, `nextMarkerOffset` moves the marker back by `k * 0x90` (floor `0x800`, the lower bound exercised by the direct sweep) and this override replaces the ladder tap for the following attempts. It applies only to positive slots: `original` and `changed=canary` keep the current marker, since they are misses of another type. Host test: `tools/test-marker-correction.mjs`.

## Primed run of 2026-12-01 16:46: promotion still without a pair (2026-12-01)

Attempt 1: `/hole` residue (`scratch-path-must-be-absent`), cleaned by fallback. Attempt 2: alias `aliased` at slot 0 (so **no `displaced`**, the correction loop did not fire), 7/7 steps, 21 candidates, 5 valid plans, verified address, then `no unique qualified retained cache array/owner pair`. The dirty header guard refused invalidation: mandatory reboot.

The message says neither whether pairs equal 0 or ≥2, nor whether the tail guard refused the array. Diagnostic added (verbose logs):

- `Root scan: cache arrays=N owners=M pairs=P · capture=... · anchor=...`;
- `Root scan: array[0]=... · owner[0]=...->...`;
- `Root scan: array at 0x... matched the plan header but its tail guard refused it · tail=...` (first 0x60 bytes of the tail: slot 0 then descriptor of slot 1);
- the promotion error now carries `(arrays=N owners=M pairs=P)`.

Expected reading: `arrays=0` without `tail=` line → the array is not in the capture (geometry), not the predicate; `tail=` present → the hex says which field refuses (`size`, `dirty`, `capacity`, pointer, fragment); `owners=0` → owner scan; `pairs=0` with arrays/owners → owner→array pointer.

## The blocker is the header, not the tail: arrays=0 (2026-12-01 16:56)

The instrumented run settles it: `arrays=0 owners=5 pairs=0`. The only two header matches (0x33c5f15a60 and +8) are **false positives**: their tail is a metadata table (0x80000, 0x80000, pointers, -1, 0x20…), not a sequence of descriptors. The tail guard correctly rejects them. The real array pointed to by owner[0] (0x33c5f39e00, in capture 0x33c5eee000..0x33c63c6000) **did not match the header guard**: the scan looks for entry 0 with the plan key, `+0x10 = 0` and `+0x18/+0x20/+0x28 = 0`.

So `isSafeCacheTailOrCleanEntries` is not the cause of this run. The suspect is the key / header placement: either entry 0 of the real array carries the plan's signed header (dirty, `+0x10 = 1`) that the guard refuses, or the plan's `readOffset` (hence the key) changed and no longer matches entry 0 of the array. The unprimed run of 30/11 passed with the same mode, and priming moves the observed pointers from which `buildLowerWindowPlan` derives the prefix: the key can therefore change without the tail being the cause.

Diagnostic added for the next run: `plan key=…` (the 0x28 bytes of the plan) and, for each owner (5 max), a targeted read of its array at `owner + 0x48`: `owner[i]=… array=… header=… slot1=…`. If the owner's array reads and looks like a cache (filled with clean descriptors), the track is to **pair by the owner pointer** instead of looking for the array by the plan key; the owner already has a strong signature.

## The real form of the cache entry (2026-12-01 17:02)

The probe on the array of `owner[4]` (0x1e81567000) gives the exact form:

- entry 0, the plan header that the FS normalizes: `+0x00`/`+0x08` = plan key, `+0x10 = 0`, `+0x11 = 1` (dirty), `+0x12/+0x13 = 1`, `+0x14..+0x17 = 0x41`, `+0x18/+0x20/+0x28 = 0`;
- entries 1..9, the primed reads: offset = `ALIAS_OFFSET + slot*0x4000` (slot 1 = 0x1404000), size = 0x4000, flags `01 00 01 00` (`+0x11 = 0`, clean), tag at `+0x18` (0x1d581), `+0x20/+0x28 = 0`, tail `0x30..0x90` = zeros.

So `base`/`capacity` are **not** at `+0x20/+0x28` in this array: these fields are zero. T59 mixed the owner signature (`+0x28 = 0x4000`, `+0x50 = 0x5A0`, `+0x58 = 10`) with the entry. This error caused the tail to be rejected by `isCleanCacheEntry` and produced `arrays=0`, not priming.

Fix: `isCleanCacheEntry` keeps only `size = 0x4000`, `+0x11 = 0` (clean), offset aligned to `0x4000` and within the storage. Host test updated with the observed form (`tools/test-cache-tail.mjs`). The next run must find the `owner[4]` array (`pairs=1`) and let promotion continue; if the tail is still refused, the probe now logs the 9 entries (offset/size/dirty) of each owner.

## Promotion validated with the primed array (2026-12-01 17:11)

Run `20261201-171130-525Z` passes the full chain. Attempt 1: `/hole` residue (`scratch-path-must-be-absent`) cleaned by fallback. Attempt 2: alias `aliased` at slot 0, 6 candidates, verified address, verified FSP root, then:

    Root scan: cache arrays=1 owners=5 pairs=1
    cache-retained-array step 1/1 accepted
    USER STORAGE ACCESS VERIFIED
    PID fields verified; User filesystem opened; root listing read(2 entries); restore=retained
    Cleanup complete (handlesClosed=17/17)
    fspSrv and candidate storage remain open

The corrected guard therefore accepts the primed tail (size 0x4000, `+0x11 = 0`, aligned offset) and the owner[4] -> array pair is unique. The two false positives (0x…15a60/68) remain refused. Bootstrap zeroes the 9 primed entries: 144 KiB of clean blocks leaked, no dirty data.

`restore=failed` was not a failure: the `promotedSessionRetained` path sets `outcome.restored = false` on purpose, since the elevated session is retained. The label is corrected to `restore=retained` (`getPromotionRestoreStatus`). Invalidation of `/hole/commit_data` still returns a non-null code (0x89b1fc02), but the fallback verifies `primary-cleanup-verified` and the run ends `Executed successfully`.

Next possible step: the production run stops at PID 1, so it never measures `displaced`. To exercise the calibration loop, a diagnostic run `BENCH_STOP_AFTER = "alias"` with 10 slots is needed; the sensor and correction are already in place. Before that, redo a normal run to confirm it starts without `/hole` residue (now that cleanup is safe) and that the `restore=retained` label appears.

## Five warmup waves: 4/6 alias-only (2026-12-02)

`logs/20261202-071929-212Z.log` uses five warmup waves per attempt and stops after readback. Six attempts reached the 7 copy steps and read the result: 4 `aliased`, 2 `original`, no `displaced`. Pins and warmups were qualified every time. Attempts 1 and 5 read `original`; attempt 1 retried step 7, attempt 6 step 2. Cleanup closed 17/17 handles and each attempt left the state safe.

The previous two-warmup run gave 3/4 `aliased`. These small samples, taken across different launches and heap states, do not show that five waves improve reliability. In this run, `before-alias` was `0` on attempts 1 and 2, with different readbacks (`original` then `aliased`); it was `0x8000` on attempts 3 to 6, with three successes and one failure. None of these counters alone suffices to predict the alias.

## Two warmup waves: second run 6/6 alias-only (2026-12-02)

`logs/20261202-072418-788Z.log` repeats the bench with two warmup waves and six attempt limits. The six readbacks are `aliased`; each attempt qualifies the pin, the two warmups and the seven copy steps. Attempt 1 step 4 required one extra copy wave. All cleanups close 17/17 handles and end `STATE IS SAFE TO RESTART`. The bench stops after readback, without memory search or promotion.

With the previous two-wave run (3/4), the observed cumulative result is 9/10. The five-wave run had 4/6. It is a favorable signal for two waves, not proof that two is more reliable: trials are few and the heap state changes from one attempt to the next.

## The cost of a content storage is reversible, and the array is lazy (2026-12-03)

`examples/heap-manipulation.mjs` measures counter 3 around safe manipulations (cmd 200, cmd 0, CloseHandle; no write, no flush possible, no wave). Two full passes on the console, result identical to the block, base `c3` stable at `0xb8000` then `0xbc000`:

| trial | consumed | residual |
|---|---|---|
| open alone, without read | `0x0` | `0x0` |
| 1 read of 16 B on a fresh storage | `0x18000` (6 blocks) | `0x0` |
| 10 reads on 10 distinct blocks | `0x3c000` (15 blocks) | `0x0` |
| 5 open+read+close cycles | `0x18000` (6 blocks) | `0x0` |
| 3 storages held + 1 read each | `0x48000` (18 blocks) | `0x0` |

Three consequences, one of which closes a track:

1. **`OpenContentStorage` alone costs nothing.** The `0x5A0` array and the cache blocks exist only at the first `IStorage::Read`. The `-0x18000` cost that the corpus attributed to `OPEN: label=candidate` is therefore the candidate's first read, not open.
2. **The first read costs 6 blocks, each additional block 1 block.** 1 read = 6, 10 reads = 6 + 9 = 15. `hold3read` is exactly additive (3 × 6 = 18).
3. **`residual` equals `0x0` everywhere: closing fully restores `c3`.** A drain that opens then closes before the waves therefore shifts **nothing** at wave time. This is consistent with the fact that drain runs never succeeded better than production.

`c5` (free heap) does not move on any trial: content cache blocks do not come out of `c5`. Only **holding** storages open during the waves would shift `c3`, at the price of `0x600` chunks that shift the `d = 0x2340` geometry.

Associated corpus, neutral marker `0x2340`, alias attempted only: `before-alias` in `[0x10000, 0x20000]` fails 9 times out of 9, everywhere else 83 to 100% (p ≈ 2·10⁻⁹). The band is narrower than the "0x8000-0x40000" buckets used until then.

## The N sweep: linear up to 30 blocks, cap at 35 (2026-12-03)

Same probe, one storage per trial, `N` distinct blocks read, two identical passes, base `c3` stable at `0xb8000`:

| N reads | consumed | blocks |
|---|---|---|
| 1 | `0x18000` | 6 |
| 5 | `0x28000` | 10 |
| 10 | `0x3c000` | 15 |
| 20 | `0x64000` | 25 |
| 30 | `0x8c000` | 35 |
| 40 | `0x8c000` | 35 |
| 60 | `0x8c000` | 35 |
| 1 (after the sweep) | `0x18000` | 6 |

The rule is `blocks = N + 5` as long as the cap is not reached, then **35 blocks (`0x8c000`) is a hard cap**: 40 and 60 reads consume no more. The `read1` control measurement at the end of the sweep gives back exactly 6 blocks, so the cap damages nothing: everything is returned on close.

Two readings remain possible for this cap, and the corpus does not separate them: a per-storage cap (one handle can hold only 35 blocks) or a pool floor (`c3` does not drop below `0x2c000`). The test that settles it is 3 storages × 20 reads: 35 blocks = pool floor, 75 = per-storage cap.

Operational consequence: 35 blocks = `0x8c000` covers the largest gap observed between a failing baseline (`0xf4000`) and the target (`≤ 0x7c000`), which equals `0x78000` = 30 blocks. The lever therefore reaches the whole measured range, with one handle and one `0x600` array. The dead band `[0x10000, 0x20000]` lies **below** the observed floor `0x2c000`, so strong consumption cannot fall back there.

## The cap is per storage, and exhausting the pool grows it for good (2026-12-03)

Third pass of the probe, several storages held at the same time. The run baseline was `0xb8000` at the start.

| trial | request | consumed | peak | residual |
|---|---|---|---|---|
| `hold1x20` | 25 blocks | `0x64000` (25b) | `0x54000` | `0x0` |
| `hold2x20` | 50 blocks | `0xb8000` (46b) | **`0x0`** | **`-0x10000`** |
| `hold3x20` | 75 blocks | `0xc8000` (50b) | **`0x0`** | **`-0x64000`** |
| `hold2x30` | 70 blocks | `0x118000` (70b) | `0x14000` | `0x0` |
| (2nd pass, baseline `0x12c000`) `hold3x20` | 75 blocks | `0x12c000` (75b) | `0x0` | `0x0` |

Two facts, and the second changes the reading of the counter:

1. **The 35-block cap of the previous sweep is per storage, not a pool floor.** `hold2x30` holds 70 blocks = 2 × 35, and `hold3x20` holds 75. One handle caps at 35 blocks; several handles add up.
2. **Exhausting the pool grows it, and closing does not undo the growth.** `hold2x20` touched `c3 = 0` then returned `0xc8000`, i.e. 4 blocks **more** than before (negative residual). `hold3x20` returned `0x12c000`, 25 blocks more. The next payload starts at `0x12c000`: growth crosses the end of the payload.

Consequence for reading the corpus: `c3` is not only a consumable reserve, it is also a **pool cap that grows under pressure**. A high baseline at the start of the payload (`0x94000` to `0xf4000` in failing runs, versus `0x4000` at rest and `0x14000` in successful runs) is explained by prior cache pressure. It is a credible mechanism for the network effect: network sysmodules read files, which pushes the pool, which shifts the alias.

Operational consequence: **the probe poisons the console for the exploit bench.** A trial whose held total exceeds the baseline permanently increases the baseline. Reboot before any run that must start from a known state.

## Cache conditioning breaks the copy wave trigger (2026-12-04)

Two bench runs, six attempts each, schedule `[off, target, target]`, stop after readback. The absolute target works: the `landing≈` prediction matches observation (`landing≈0x40000` → `before-alias=0x34000` and `0x30000`; `landing≈0x0` → `0x0` and `0x4000`). The rule `blocks = reads + 5` was verified again four times (22 reads → 27 blocks, 32 → 37).

But conditioning changes worker 12's result, hence the wave trigger:

| attempt | conditioning | trigger | result |
|---|---|---|---|
| 1, 4, 7, 10 | off | `0x2eec02` (expected) | **aliased** |
| 12 | off | `0x2eec02` | `original` |
| 2, 3, 5, 6, 8, 9, 11 | target reached | `0x2eea02` | gate rejects step 1/7, 5 waves, `alias=none` |
| 11 (bis) | target 0 | `0x2eec02` | 7 steps placed, `original` |

`EXPECTED_COPY_TRIGGER` equals `0x2eec02` and `triggerCanonical = triggerResult & 0x3FFFFF`, so `0x2eea02` fails the `triggerCanonical` gate and the wave is rejected before any readback. Seven conditioned attempts out of eight therefore never reached the alias, and the only one that reached it read `original`.

Most probable cause, unproven: each `ipcStorageRead` allocates a `0x2000` packet and conditioning makes 13 to 37 of them, which shifts the wave buffers allocated afterwards. The `0x200` gap between the two trigger values is consistent with an address shift, but it is only a hypothesis.

Consequence: the lever cannot be tested this way as long as the trigger is not stable. Conditioning returned to `[]` (production) and `BENCH_STOP_AFTER` to `"off"`.

## Block cost follows the number of calls, not the bytes (2026-12-04)

`examples/heap-manipulation.mjs`, pool raised to `0x110000` (68 blocks) for margin, one read per storage, two matching passes:

| size read | consumed |
|---|---|
| 16 B | 6 blocks |
| `0x4000` (1 block) | 5 blocks |
| `0x8000` (2 blocks) | 5 blocks |
| `0x28000` (10 blocks) | 5 blocks |
| `0x40000` (16 blocks) | 5 blocks |

So the complete law is **`blocks = 5 + calls`**: 5 fixed blocks per storage, then 1 block per `IStorage::Read` call, whatever the requested size. Previous sweeps verify it from the other side (`N` calls of 16 B → `N + 5`).

Consequence: the idea "one large read to consume a lot while disturbing little" is dead. Moving the pool by 30 blocks requires 25 calls, at any size, and each call allocates its own `0x2000` packet in the payload arena. Moving the arena is what broke the copy wave trigger. The two requirements, shifting `c3` by about thirty blocks and not touching the wave setup, are incompatible with the only safe primitive available.

The pool does not come back down on its own either: after a fresh boot it equals `0x4000` (1 block), and a request above the free amount makes it grow **up to the exact request** (measured on 2026-12-04: a round of 2×30 reads, 70 blocks requested, led 0x14000→0x118000 in a single round; the earlier reading "+17 per round" was this same growth-on-demand followed by rounds without effect). The probe now has a `growPool` phase that raises the pool before measuring, otherwise each trial saturates and measures only a cap.

## Sleep produces an alias-compatible boot; 13 reads kill the copy window (2026-12-04)

`logs/20261204-120101-125Z.log`: paired bench `[-1, 0]` on a sleep boot (c3=0xac000 at the probe, `logs/20261204-115310-704Z.log`), 8 attempts in 42 s, zero crash, 8 cleanups 17/17, `STATE IS SAFE TO RESTART` without hard reboot.

- **The sleep state is not the failure state.** The boot's witness attractor settles at 14-15 blocks (before-alias 0x38000-0x3c000) and the witness aliases 3/4 (the single miss is cold attempt 1: 75% = corpus baseline). A pool at 37-43 blocks therefore does not prevent the alias.
- **The conditioned arm is dead 4/4, without readback.** Dose 13 reads (state 0xa8000→0x60000, target 0x0): each arm burns its 5 waves at step 1/7 on `margin>=300,no-abort`, margins **-1230 to -2232 µs** (W1 finishes before W11 starts: overlap is inverted, not shrunk), trigger `0x2eea02` on all 20 waves, 0/7 steps. The witnesses of the same attempts display +934 to +1668 µs and `0x2eec02`. The ~3 ms swing is deterministic, not a draw.
- **The low level is innocent, it is the reads.** The transient N=1 run (`20261202-111825-187Z.log`) had aliased 6/6 at before-alias 0x0-0x8000 **without** conditioning reads; this bench fails 0/4 at the same levels **with** 13 reads. The "condition downward" lever is closed at both ends: small dose = does not reach the target on a large boot; dose ≥ 13 = dead window. Only the 0-2 read dose on a boot truly in the band remains open.
- **Consumption follows a cold/stable regime, not a boot habit.** First attempt of a run: 28-29 blocks (this boot 43→15, the user boot 37→8); all following ones: 22-23 blocks, measured on the three boots. The start drops by ~5 after the cold attempt. The stable landing therefore equals `start − 23` in the start ≥ 30 blocks regime. Correction of this run's first reading: the user boot's "29" was its cold attempt, not a consumption specific to its boot; comparing its attempt 1 to our stable attempts was a regime error.
- **Sleep overdoses the user state by ~6 blocks** (pre-run 43 versus 37; stable 37-38 versus 31). To reproduce their exact state: probe at c3 ∈ [0x8c000, 0x98000] (35-38 blocks) before launching; the cold attempt and the stable attempts then all land at ~8 blocks, in the band.

Resulting rule: do not retry a dose ≥ 13 reads to condition; the window death threshold is ≤ 13 and not bounded below. The full bench (8 attempts) now costs ~45 s of console time, so a multi-boot campaign is inexpensive.

## The dead band is innocent: a clean boot at 6 blocks aliases 4/4 (2026-12-04)

`logs/20261204-122356-803Z.log`, paired bench `[-1, 0]` on a boot poisoned by the probe (`logs/20261204-122341-072Z.log`: 1 → 34 blocks in 8 exact +4 steps, READY at 0x88000). The step-by-step poisoner works: the pool grows up to the exact request at any scale, no flat-rate credit observed.

- **The witness lands exactly in the band and aliases 4/4.** before-alias `0x18000` (6 blocks, the exact value of the failing dev run) on attempts 1/3/5, `0x14000` on the 7th; `aliased` everywhere, cold attempt included, margins +1072 to +1186 µs. The corpus band `0x10000-0x28000` (0/12 over 3 boots) is therefore **not causal**: an otherwise clean boot aliases there 100% of the time. The corpus association is a boot-state confound, not a level effect.
- **Conditioning is dead at dose 4 as well.** `PRE-PIN CACHE: 4 blocks held` (wanted = 33−24−5): 0/4 readback, 0/7 steps, same `margin>=300,no-abort` rejections, margins -1414..-2168 µs, trigger `0x2eea02`. The window death threshold is ≤ 4 reads in the attempt preamble. The "condition c3" lever is closed for good, and anyway useless now that the band is innocent.
- **The landing arithmetic is validated to the block.** The probe predicted "≈ 6 blocks cold, ≈ 6 stable" from 34 blocks; the bench landed at 6, 6, 6, 5. Full model confirmed: cold = start − 28, stable = start − 23, settle − 5.
- **What still distinguishes failing user boots**: they consume the same (23 blocks), land the same (8 blocks, in the band), and still miss (clean waves, miss=total, intact slots). The missing ingredient is invisible from the payload: free-list shifted by held system objects, reserve state, other. Neither sleep (43 blocks, aliases at 14-15) nor the probe (34 blocks, aliases at 6) reproduces it, and no available arm faithfully reproduces their signature (our held storages produce the canary collision, not the users' clean miss=total).
- **Consequence for delivery**: a diagnostic indexed on the band would be WRONG (our boot aliases there 100% of the time). The deliverable behavior remains clean stop after unusable readbacks, with prevention advice, airplane mode, verified by the user's own log. Do not spend more payload effort on the c3 level.

## c5 separates failing user boots from their own successes (2026-12-04)

Confirmation of option A first: a second paired run on the same boot brings readbacks in the band to **6/8 aliased (75%)**, the baseline rate, not the 0/12 of user boots. The dead band is innocent, doubly measured.

Extraction over the whole corpus (c5=b of the first wave of each attempt, neutral marker, alias≠none):

- **User failures live lower in free heap than their own successes.** First failure log: 0/3 at `c5=0x3691e0`. Second failure log: 0/3 at `0x37ab90`. The success family of the SAME console (six success logs): **8/9 at `0x381bb0`**. The intra-console failure/success gap: ~0x7000 (28 KiB) of extra fsp-srv heap held in the failing state.
- **Absolute c5 is not comparable between consoles**: the dev console lives at `0x397a40-0x3a4c50` (75% mixed). Only intra-console deltas count.
- **Counterexample to know**: `20261202-142345` (0/10, the original dead band) is at `c5=0x39dda0`; the dev console can fail at high c5. c5 is not a universal law; it is the best user-boot discriminator found to date.
- **Direction unknown**: airplane mode frees heap AND makes the alias succeed; low c5 may be a symptom of the network state, not the cause.

Resulting rules: read `c5` first in any user log (before c3); ask any failing user for a run of `examples/heap-sampler.mjs` (60 s, read-only); a c5 below the level of their own successful boots confirms the held state. A depth probe of the 0x600 free-list (same pattern as `probe-freelist.js`: one open+read per storage until the first +0xC000 step of c3) would measure directly what these boots hold: arrays are created on the first read, so each open+read consumes a 0x600 chunk and the first 3-page step says where the free-list runs out.

## The users' miss is clean; holding our objects produces the collision (2026-12-04, run 125440)

Fresh-carve paired bench on rebooted boot (`logs/20261204-125440-848Z.log`), drain mode `held` (open + read held through readback):

- Witness N=1: aliased. 5/5 held arms (7 storages held): `alias=original · miss=total`, canary FLIPPED (`0/7` → `7/8`, `6/7`, `7/7`) and `readfail=6-7`.
- Failing user boots show the same `miss=total` with canary INTACT (`0/7`, `0/8`) and `readfail=0`, verified on two user failure logs (3/3). Their write touches NO holdable object: it is an empty miss, not a collision.
- **Verdict: the user state is not constructible from the payload.** Every object we know how to hold (storage, array, canary) places itself in the write zone and produces the collision. Their ~30-48 KiB held are foreign objects not visible to fsp-srv (not IContentStorage). The "reproduce the user state" line is closed; the c5 + heap-sampler diagnostic remains the deliverable for failing users.
- **Cap discovered: the 9th OpenContentStorage on one session fails with `cmif 0x328e02`** (opens=8 then transport 0x0). One session holds no more than ~8 concurrent storages (pin, canary and baselines included). Corollaries: exhaustive exhaustion of the 0x600 free-list is unreachable through a single session, and useless, since the collision is already there at 7; and the c5 deficit held by users cannot be ~15 IContentStorage.

## Closure of the user boots case (2026-12-04)

The config is reverted to inert production: `BENCH_STOP_AFTER="off"`, `CONDITION_TARGET_SCHEDULE=[]`, `DRAIN_OPENS_SCHEDULE=[]`, `DRAIN_MODE="off"`, `DRAIN_MAX_OPENS=1`, `READBACK_FAILURE_ABORT_ATTEMPTS=3`, `RUN_INTENT=""` (auto-name). Drain mode `held` remains in the code as a documented instrument (src/core/config.mjs and src/core/steps/drain.mjs): it is the only reproducible "held objects" lever, and its result (collision, never empty miss) is already recorded above. The README now carries honest network prevention: verified airplane mode, 90DNS insufficient (conntest replies through). Final state: user failure is diagnosable (c5 + heap-sampler) but not reproducible from the payload; the constructive path remains carve-and-place (control placement rather than imitate their state).

## Our held arms held MORE c5 heap than failing users (2026-12-04, correction)

Open-by-open measurement of run 125440: each held storage costs exactly `c5=-0x1b30` (the session object, same value as the pin), constant over the 36 opens. Seven storages held at readback time: `-0xC090` (~49 KiB), plus the candidate, i.e. step lines at `c5=b0x390420`, about -0xD980 below the boot baseline. The intra-console c5 deficit of failing user boots is ~-0x7020 (28 KiB). **Our arms therefore exceeded their dose, and the verdict remains the collision, not their empty miss.** The discriminator is not the held quantity but the nature of the objects: seven identical objects placed by us line up in the write zone; their heterogeneous foreign objects leave that zone empty.

Reading correction in passing: the `-0x2FF0` of pin lines is the pin reservation group (59 × 0xD0), present in the witness too; it is not the storage cost. The ledger already knew it (`held = before - 0x2FF0`, `c5=-0x1b30` per open+read).

## Bench N caught a flip of d: one page, between two twin attempts (2026-12-05)

`logs/20261205-102531-297Z.log`, passive bench `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]`, `BENCH_STOP_AFTER = "alias"`, 10 attempts, stop after readback. Healthy boot: 91 waves, zero crash, 10 cleanups 17/17, all triggers `0x2eec02`, `STATE IS SAFE TO RESTART`.

Result per aim: `0x2340` 5/5 aliased, `0x1340` 1/5 (attempt 10), `displaced` 0. The 4 misses of `0x1340` prove the alternation is real (even attempts indeed aimed at the second aim).

**Attempt 10 is a real geometry event**, not a verdict artifact:

- canonical bytes (`5000…d0465528…`, slot 0): entry 0's key was rewritten by attempt 10's own copy;
- residue eliminated: attempt 9's cleanup carries `Candidate cache readback passed on a fresh storage`, a line that exists only if the reread on a fresh storage returns `original` after invalidation (`verifyInvalidatedCandidateCache` requires `freshAlias.state === "original"`). Only attempt 10's copy could recreate the alias;
- attempts 9 and 10 twins to the block: same opening profiles `0x48000→0x30000→0x8000`, same c5, same pages. The flip is invisible from all readable counters: it lives in region B, which neither c3 (region A) nor c5 measures;
- the shift equals exactly `0x1000` (one page), the granularity of the T74 page model. No chunk shift (`0x330`) has ever been observed on any aim.

Consequence: **`d` is per attempt, not per boot**. Two twin attempts 11 s apart lived at `0x2340` then `0x1340`. The ~85% cap reads as "state N = 2 occurs on some attempts", not "some boots are N = 2". The schedule `[0x2340, 0x1340]` covers both states and attempt 10 is its first direct proof; the "preflight gate" cannot rely on counters, blind to the flip.

The discriminator did not fire: the hit fell on the last attempt of the run, the following `0x2340` twin never ran. `BENCH_ATTEMPT_LIMIT = 12` since, so that any `0x1340` hit of even rank is followed by its twin in the same run: a twin that
misses = `d` remained flipped (the state persists); twin that hits = transient flip. In both cases the page model wins; it is the state dynamics that is measured.

To accumulate over other boots: flip frequency, and position of `0x1340` hits in opening profiles (run 1: the single hit is in high profile `0x8000`, one point only). Recipe and reading table in `llm/BENCH-N-VALIDATION.md`.

## Bench N run 2: zero second hit, and the calibrated aim misses in isolation (2026-12-05)

`logs/20261205-103210-112Z.log`, passive bench `[0x2340, 0x1340]` alternating, 12 attempts, high-pool boot (sleep regime, `before-alias=0x30000`). Zero crash, 12 cleanups 17/17, `STATE IS SAFE TO RESTART`.

Result: `0x2340` 4/6 (misses A3 and A11), `0x1340` 0/6, `displaced` 0. Two lessons:

1. **The calibrated aim misses too, and in isolation** (A3 between A1/A5 which hit, A11 after A9), with counters identical to the block to its neighbors (`0x70000→0x58000→0x30000`). The false miss of the calibrated aim is invisible in the counters, like the `0x1340` hit of run 1: excursions of `d` do not show up in any counter.
2. **The excursion visibly does not survive the next attempt**: after A3's miss, A4 aimed at `0x1340` and missed; a persistent `d = 0x1340` would have hit. Caveat on A11→A12: the regime changed between the two (pool -10 blocks, `start` 0x8c000→0x64000), so A12 is not a clean twin.

Cumulative of the two runs: `0x2340` 9/11 (82%, the corpus baseline), `0x1340` 1/11. The run 1 hit reads as a **single-attempt transient excursion**, caught by alternation coincidence. Design consequence: if excursions are rare and ephemeral, blind alternation brings nothing in production (one attempt in two spent on an aim at ~10%) and the fixed-aim retry already covers these states; the value of the two-aim schedule reduces to the case of a **durably** shifted `d`, which the dev console has never shown and whose candidates are the clean-failure user consoles.

Run 3 armed in identical aim pairs `[0x2340, 0x2340, 0x1340, 0x1340]` (limit 12): `0x2340` misses aggregated by pairs = durable state; isolated misses = confirmed ephemeral excursions; back-to-back `0x1340` = persistent `d = 0x1340` state, never observed. Recipe and tables in `llm/BENCH-N-VALIDATION.md`.

## Bench N run 3 (pairs): silent boot, and the campaign review closes on the dev console (2026-12-05)

`logs/20261205-103740-358Z.log`, schedule `[0x2340, 0x2340, 0x1340, 0x1340]`, 12 attempts, healthy boot, zero crash, 12 cleanups 17/17. `0x2340` 6/6 (HH/HH/HH), `0x1340` 0/6 (MM/MM/MM), `displaced` 0. No excursion during a probed attempt: no aggregated miss, no back-to-back `0x1340`.

**Campaign review, three boots, 35 attempts**: `0x2340` 15/18 (83%, corpus baseline, all misses isolated), `0x1340` 1/17 (~6%), `displaced` 0 everywhere. Established:

1. the page model is the only survivor (the only shift ever observed is exactly one page; no chunk, no off-grid hit);
2. `d` is per attempt and the excursion is rare (1 confirmed hit out of 35, plus two isolated `0x2340` misses compatible with an unconfirmed flip);
3. **no flipped state ever persisted**: zero aggregated miss, zero back-to-back.

Production consequence on this console: **the fixed aim and its retry remain the deliverable**; the two-aim schedule is not required (second aim at ~6%, it would slow the retry). The only open question, a durably shifted `d` in clean-failure users (`miss=total`, intact canary), is out of reach of the dev console: the passive bench must be deployed there to be decisive. Chasing a second `0x1340` hit on the dev console to get its twin would cost ~twenty boots at ~6% per probed attempt: bad ratio. The config has since been reverted to production.

## Direction retained after the N campaign: the short shot (2026-12-05)

The bench config is reverted to production (empty schedule, stop "off", limit 5, abort 3, production label). On the three measured boots, fixed aim and retry sufficed; a `0x1340` hit was observed once out of 35 attempts, with no observed persistence. Readback remains post-write: no known observable predicts placement before the shot, and each current step writes about `0x2040` bytes blindly.

The proposed work is the **short shot** ([llm/SHORT-SHOT-PLAN.md](SHORT-SHOT-PLAN.md)): test whether a first `IStorage::Read` of the candidate, moved into a wave, can create the cache array early enough to reduce the copy. `d = 0x340` and the exact guards/read/trigger order remain hypotheses: the code builds the wave infrastructure before S13, roles are hard-sized to 13 and send order does not prove allocation order on the FS side. The ideal model gives about `0x9F` bytes before the array and `0x12` on the descriptor; a miss could touch up to `0x353` bytes of unknown memory. M0 starts with the feasibility preflight and an alias-only bench; any composition change requires a new aim test (W10 lesson).

## Short shot: the `k = 4` geometry is established, `N` is the unknown (2026-12-05, T77)

Full note: [SHORT-SHOT-FEASIBILITY.md](SHORT-SHOT-FEASIBILITY.md). Plan and armed bench: [SHORT-SHOT-PLAN.md](SHORT-SHOT-PLAN.md). Static detail: `RE note T77` and claims `T77.*`.

- **Proven**: a fresh slab's cursor is set on the base and the chain goes up, so consecutive allocations go `0x000`, `0x330`, `0x660`, `0x990`, `0xCC0`. A full slab is unchained (`LAB_0020b2cc`) but keeps its pages as long as a chunk is held; pages return to the buddy only when the used counter falls back to zero.
- **Proven**: a request holds its `0x310` buffer for its whole duration (`FUN_000060c0`, allocation on entry, release on exit). The module has only two `0x310` allocation sites: this rename handler and a directory walk loop (`FUN_00182f40`).
- **Deduced**: `d = N*0x1000 - k*0x330` with `k = 4` is the only integer solution for the two measured distances (`0x2340` with `N = 3`, `0x1340` with `N = 2`). Chunk 4 is solid; `N` is the only variable.
- **Refuted**: the attribution in `S2-FS-ALLOCATOR.md` ("four chunks = two guards times a pair of paths") is wrong in its mechanism. A rename holds one buffer, not two. The number 4 remains right, its explanation not.
- **Unknown**: what fixes `N`. Between waves, the array is carved while none of our requests holds a chunk, so `N` reflects the game's FS activity. No counter covers region B. It is measurable by readback only.
- **Bench armed** (no run launched): production unchanged, `MARKER_OFFSET_SCHEDULE = [0x2340, 0x340]`, stop `"alias"`, limit 10, abort 0. `PAYLOAD_BYTES = 0x2800` keeps the five messages and the multi-buffer bug. A hit at `0x340` would prove that `N = 1` exists naturally; no low hit would mean that `N` must be built in a wave. Mandatory revert before any promotion run.

## Short shot reconnaissance run: N = 1 does not exist without building it (2026-12-05)

`logs/20261205-115106-707Z.log`, schedule `[0x2340, 0x340]`, ten attempts, production wave unchanged (`PAYLOAD_BYTES = 0x2800`, five messages, four fragments). Healthy boot: `0x2340` aliased 4/5, `0x340` aliased **0/5**, `displaced` 0, canary `0/7` on all ten attempts, `readfail=0`, ten cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The result**: out of five independent draws (each attempt reopens the candidate, so each attempt draws an `N`), four gave `N = 3` and another, attempt 7, missed `0x2340` without producing `displaced`. No draw gave `N = 1`. The observed excursion is therefore at most `N = 2`, consistent with the ~6% rate of the N campaign.
- **Consequence**: `N` cannot be unsealed from the inter-wave state. The array is carved at candidate opening, at an instant when none of our requests holds a `0x330` chunk, so `N` reflects the game's FS activity and remains at 3. Aiming at `0x340` cannot work as long as the read stays between waves: the plan's conclusion is confirmed by measurement.
- **The low shot is safe**: five misses at `0x340` with `miss=total`, intact canary and full cleanup. A miss at this aim writes `0x353` bytes and stops in the page above the buffer, where production writes `0x2352` bytes over three pages. The low aim can remain in a diagnostic schedule without measured risk.
- **Next step**: the candidate read must become a wave role, so that `N` is decided by our own requests instead of the background. It is step 1 of the plan, and it is now justified by a measurement, not by a hypothesis.

## The in-wave read works but does not move the array (2026-12-05)

`logs/20261205-120804-176Z.log`, `CANDIDATE_READ_IN_WAVE = true`, scale `[0x2340, 0x340, 0x1340]` over 12 attempts. Result: `0x2340` **4/4**, `0x340` **0/4**, `0x1340` **0/4**, zero `displaced`, zero `unavailable`. 84 copy waves for 12 times 7 steps, so **no retry**: each step hit on the first try when the aim was right. Twelve cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The mechanism works**: the line `read deferred to the first copy wave`, the absence of `candidate-read-mismatch` and the `aliased`/`original` verdicts (never `unavailable`) prove that the read left from the wave, that it returned the bytes of offset 0, and that S13 accepted them. The 12-worker role starts and joins without failure, and the trigger's `no-abort` did not trigger.
- **The geometry did not move**: `d = 0x2340` remains exact, while the array is now carved in the middle of the wave. Moving the read is therefore **necessary but not sufficient**.
- **The result spans two opposite regimes**: the previous run lived at `before-alias ≈ 0x8000`, this one at `0x98000`, with the same exact `d`. `N = 3` is therefore not a property of the heap state in the counters' sense: it is structural.
- **The trigger absorbs the priority shift**: it went from `base+10` to `base+11` to leave the rank to the read role, and the calibrated aim still hits 4/4. The rule "any new composition invalidates the aim" (W10) does not apply to this change.
- **The next lever is occupation of class `0x330`, not timing.** For the array to settle just above the guard slab, a fresh slab must be carved there in the same window, so the head slab must be full at guard time. As long as the wave reuses a partial slab, the array goes to the buddy head, wherever it is.

## Path length does not fix `d`: `k = 4` is not the fragment count (2026-12-05)

`logs/20261205-121630-077Z.log`, `PAYLOAD_BYTES = 0x1800` (three messages: two real pieces, two one-byte filler fragments), aims `[0x2340, 0x340, 0x660, 0x9A0]` over 12 attempts. Result: `0x2340` **3/3**, `0x340` 0/3, `0x660` 0/3, `0x9A0` 0/3, zero `displaced`, zero `unavailable`, twelve cleanups `17/17`, `STATE IS SAFE TO RESTART`.

- **The short path is indeed the one that ran**: at these aims the payload makes three pieces instead of five, and the server replies `0x2eec02` everywhere, so one-byte descriptors are accepted and the multi-buffer bug still triggers.
- **`d` did not move.** Reducing the path from `0x2800` to `0x1800` does not move the array by a page. The hypothesis "the four fragments fix `k`" is refuted in its path-length form.
- **Caveat not to forget**: the experiment changed the size of the pieces, not the number of requests. The four fragment roles still run, each with its path buffer. So the version "the four fragment requests occupy four `0x330` chunks" is not tested; it would require removing roles from the wave, which changes timing and invalidates the aim by construction.
- **Two waves rejected out of 86**, both for `overlap-missing:canary` and unrelated to the payload: the next wave is accepted with the same counters.

## `cmd 400` returns a class 2 object: the N=1 brick exists on our build (2026-12-05)

`logs/20261205-221806-251Z.log`, payload `examples/probe-object-class.mjs`, no failure, `Executed successfully`. Goal: check whether the command the so1anum fork uses for its one-page reservation exists on our side.

- **Measured**: `cmd 400` replies in both forms. In raw CMIF (`tag1=16`) it returns `sfco=0` and **a handle**; in domain command after `ConvertToDomain` it returns `sfco=0`, `objects=1`, id `0xC7`. It is indeed a persistent object, backed by a handle or a domain entry.
- **Measured**: the cost per object is **`0x20`** exactly, on two linear samples (8 objects → `0x100`, 16 → `0x200`, 32.00 bytes each). The read control has zero delta, so the measurement is not polluted by the read itself. `0x20` = class 2 in our table (`FS-S2-ALLOCATOR-REPORT.md` §2.1), so **1 page/slab, 128 chunks**: 128 objects make exactly `0x1000`. It is the fork's geometry, confirmed.
- **Measured**: 384 objects coexist without failure, spread over 8 domain sessions of 48 objects, in 6.2 s **counters included**. The drain therefore cannot hit a domain table limit at 48.
- **Refuted**: `c3` **does not see** the class 2 carve. 384 objects = 3 pages of chunks allocated and `c3` did not move once. Carve detection by `c3` in [`examples/probe-freelist.js`](../examples/probe-freelist.js) therefore does not generalize to this class; chunks per page come from the table read in the binary, not from a counter measurement.
- **Fixed (probe defect, not build)**: the first version measured release after closing the drain sessions, against a baseline taken with them open. The observed `-0xE00` was therefore the release of 8 sessions, i.e. **448 bytes per session**, not a leak. The probe now measures the return of objects before closing the sessions.
- **Open**: whether the freed class 2 page is the one the class 42 slab takes. It is an address question, no counter covers it: a wave at `0x340` with two guards and a two-piece path is needed.
- **Cost consequence**: at the measured rate (~4 ms per IPC), rebuilding 128 objects per wave would cost ~0.5 s sequentially. Release, however, is already in one IPC (closing the group's owner object); rebuilding must go through an RPC batch, like `pathBatch`, otherwise the per-wave cost eats the thread gain.

## The class 2 page is freed in a single IPC, and the owner costs 0x1c0 (2026-12-05)

`logs/20261205-223438-427Z.log`, payload `examples/class-page-bench.mjs`, `Executed successfully`. Goal: the class 2 page under the array must be freed in a race slot, so in **one** IPC, otherwise 128 closes cost ~0.5 s and eat the thread gain.

- **Measured, three times**: 128 × `cmd 400` charge **exactly `0x1000`** (each cycle `charged=4096`, owner id stable at `0x10e`). The group therefore fills exactly one page.
- **Measured**: closing the owner object returns **`0x11c0` = `0x1000` + `0x1c0`**. The `0x1c0` is the session's domain object, i.e. **14 chunks of `0x20`**, which leaves with the group. It is not the page: the page is `0x1000` out of the `0x11c0`.
- **Measured**: closing the 128 children **individually** after the wrap returns **0**. The wrap is therefore not a convenience, it is what makes release atomic; an unwrapped group is freed only by session closure.
- **Measured**: global delta `0`, so no leak; sessions and objects returned.
- **Fixed defect (bench, not build)**: the first version measured the return from a bracket taken **before** the wrap, and therefore read `0x11c0` while expecting `0x1000`. The "empty group" control now measures the owner cost, and the return is compared to `charge + ownerCost`.
- **Open**: whether the returned page is the one the `0x330` slab recovers, and whether it returns as a size 1 entry (a free neighbor would coalesce it). Address question, one more wave.
- **Measured (corrects an overly pessimistic estimate)**: rebuilding 128 objects costs **~32 ms** (`logs/20261205-223634-994Z.log`: cycle open at `35.640`, the previous measurement at `35.598`, minus two 5 ms settles), i.e. **~0.25 ms per IPC** and not ~4 ms as I had deduced from the probe (which was dominated by the 5 ms settles and log flush). Seven rebuild waves therefore cost ~0.22 s, not 0.5 s per wave: the batch is no longer a necessity, just a convenience.
- **Validated end to end**: `logs/20261205-223634-994Z.log`, `VERDICT: owner-release-works · cycles=3/3`, three cycles `charged=4096 · returned=4544 · page=4096 · domain=448`, global delta `0`.

## Page return arrives at the next allocation, and fsp-srv caps at ~18 entries (2026-12-06)

Two service measurements that change the way to build a wave.

- **Measured, reproducible after reboot**: closing 1953 class 2 objects returns `0x20`, not a page. The next allocation returns `0xF000` at once (the fifteen pages of the hole). Same thing at the synchronizer: opening 255 objects returns `+0x5E940`. The moment of return is therefore not closing but the next allocation, and it hesitates between the two (`3b`/`3c`: sometimes `−0x20` then `+0xF020`, sometimes `−0x3C60` then `+0x12C60`, same total `0xF000`). Consequence: a release placed too early in a wave sees its pages leave anywhere.
- **Measured consequence on page P**: filling the 127 free slots around the permanent costs exactly `0xFE0` **only** if a class 2 allocation took place just before to flush pending returns. Without it, the 127 children carve a fresh page (`0x1000`).
- **Measured**: the service refuses the 19th entry, and sessions and domain objects share the same table. Ten `cmd 200` targets plus eight already-open `cmd 2` make 18; the next replies `0x328E02` (`transport=0`). `ConvertToDomain` failed the same way at the 19th session. It is not a byte limit: mixing objects of `0x1C34` and `0x20` gives the same total. The fork pluralizes its `targetRoots` for this reason.
- **Measured**: `cmd 2` on a domain root costs `0x1C34` (the fork measures `0x1DA0`), provided the two-level form is sent (domain object in the header, internal CMIF). A flat packet replies `0x2` or `0xc8`.
- **Measurement trap**: the cost of an isolated `cmd 200` reads `−0x114`, because the allocation triggers the return of pending pages. A per-object cost is measured only on a group, after stabilization.
