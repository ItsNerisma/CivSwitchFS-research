> **Corrected 2026-12-12/13.** The 59 group never carves a page (ALLOC-09, PLACE-33); guard
> parking lives off the dirty data placed IN the wave (WAVE-35); the drainers return their chunks
> before the scratch, a queue race (WAVE-27); sequential saturation accumulates nothing (WAVE-38);
> fsp-srv is not single-threaded (ALLOC-08). Read this document as the 2026-12-05 state.
>
> **Historical correction of 2026-12-05.** Three claims of this document are refuted by
> [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md) and reports `T74` to `T78`:
>
> 1. "`d = pinCost + SLOT_SIZE + 0x10`" is a numerical coincidence. `d` is measured in
>    pages between two slabs of the **same** class allocator.
> 2. "the 59-reservation hole is a block of pages that the buffer consumes" is false in
>    its form: the buffer (class 42) never takes a chunk of the group (class 13). The
>    group returns a **zone of 3 pages** to the buddy, and that is the zone in which the
>    buffer's slab is carved. **Refuted** by ALLOC-09/PLACE-33: the group carves no page.
> 3. "the buffer lands in the hole" and "the pin occupies the distance" are not the
>    mechanisms: the buffer is the next chunk of the head slab of its class, and the distance
>    comes from the number of pages the guards consumed in the zone.
>
> The role, gate, fragmentation and NUL protocol diagrams remain accurate.

# Wave mechanics and cache-alias installation

How the exploit turns a path normalization bug into a controlled heap write,
one wave at a time. All values are for firmware 23.0.1, Civ VII 1.0.0,
production wave composition (11 active workers).

---

### What the exploit achieves

The exploit rewrites one entry in fsp-srv's content-storage cache so that a
read at offset `0x1400000` returns the bytes from offset `0` plus the 2 MiB of
heap that follow. That rewritten entry is the **cache alias**. Through it,
discovery finds the root filesystem object, the NCA, and the save backend,
then promotes the stored PID to `1`.

```
  rewrite descriptor ──► cache alias ──► IStorage::Read ──► find FS ──► PID = 1
  array entry                            returns heap       objects
```

---

### The target: the descriptor array

When fsp-srv opens a content storage (`OpenContentStorage`, cmd 200), it
allocates a **descriptor array** of `0x5A0` bytes on its heap. This array
holds 10 cache entries. Each entry says "at offset X in the file, I have
block Y in memory."

The exploit rewrites one entry so it says "at offset `0x1400000`, I have the
block from offset `0`." A subsequent `IStorage::Read` at `0x1400000` hits this
entry and returns the wrong block, plus adjacent heap memory.

Normal IPC commands cannot reach the descriptor array. It is internal to
fsp-srv. The only way to write to it is through the heap, by exploiting the
path normalization bug.

---

### The write mechanism: path buffer overflow

The FS path normalizer has a bug triggered by the `/..\` prefix on a
multi-buffer path. The normalizer allocates a heap buffer and copies the
normalized path into it, but the copy overshoots the buffer's allocation.
The excess bytes land in adjacent heap memory.

```
  Path bytes (0x2441 total, attacker-controlled)
  ┌─────────────────────────────────────────────────────────────────┐
  │                                                                 │
  │  0x0000  /..\             triggers the normalization bug        │
  │  0x0004  BBBBBBBBBBB...   filler (0x42)                         │
  │    ...   BBBBBBBBBBB...   overwrites buffer, gap, pin           │
  │    ...   BBBBBBBBBBB...   none of this matters                  │
  │  0x2340  ██ alias hdr ██  18 bytes that rewrite the cache entry │
  │  0x2352  BBB...NUL        end of filler                         │
  │                                                                 │
  └─────────────────────────────────────────────────────────────────┘
                   ▲
                   │
        only these 18 bytes matter
```

---

### The heap layout

Three allocations sit next to each other on fsp-srv's heap. Their relative
positions are deterministic for a given firmware and wave composition.

```
  ◄──────────────────────── d = 0x2340 ────────────────────────────►

  ┌──────────────────────┬──────────┬──────────────────┬───────────┐
  │                      │          │                  │           │
  │    path buffer       │   gap    │       pin        │   desc    │
  │                      │          │                  │   array   │
  │   (normalized copy   │  0x810   │  0x1B30 (6,960)  │   0x5A0   │
  │    placed in freed   │          │                  │           │
  │    reservation hole) │          │  OpenContent-    │  10 cache │
  │                      │          │  Storage handle  │  entries  │
  │                      │          │  kept open       │  (target) │
  │                      │          │                  │           │
  └──────────────────────┴──────────┴──────────────────┴───────────┘
   low addresses                                     high addresses

  d = pinCost (0x1B30) + SLOT_SIZE (0x800) + 0x10 = 0x2340
```

The distance `d = 0x2340` is the number of bytes the path must cover before
the alias header lands on the descriptor array. The gap (`0x810`) and the pin
(`0x1B30`) sit between the buffer and the target. The path must be long enough
to overflow through both.

---

### The pin: anchoring the descriptor array

The pin is an `OpenContentStorage` (cmd 200) whose handle is kept open across
all waves. It serves three roles at once:

1. **Anchor**: the descriptor array is part of the storage's cache. Closing
   the storage frees the array. The pin keeps it alive between waves.
2. **Distance**: the pin's allocation (`0x1B30` bytes) is part of `d`. Its
   size determines where the marker must be placed in the path.
3. **Health reference**: the heap counters (cmd 1009) verify the pin costs
   exactly 6,960 bytes. A mismatch rejects the wave.

The pin must be opened **before** the candidate storage. The allocation order
on the heap determines `d`:

```
  Correct order                           Wrong order
  ─────────────────────────────           ─────────────────────────────
  1. open pin        → pos A on heap      1. open candidate  → pos A on heap
  2. open candidate  → pos B on heap      2. open pin        → pos B on heap

  heap: [pin][array]                      heap: [array][pin]
  array is AFTER pin                      array is BEFORE pin
  d = 0x2340 ✅                            d = ??? ❌
```

This is why the pin wave runs first (see "The full sequence" below).

---

### The hole: 59 reservations

The exploit needs the path buffer to land at a specific heap address (exactly
`d` bytes before the descriptor array). To control where the allocator places
the buffer, the exploit creates a **hole** of known size and position.

Before each wave, the main thread allocates 59 domain objects via
`CloneObject` (cmd 1200). Each costs `0xD0` (208) bytes on fsp-srv's heap.
Allocated in a burst, they form a contiguous block.

```
  ① Before the wave: 59 reservations are alive

  ┌──────┬──────┬──────┬──────┬─ ─ ─ ─┬──────┬────────┬──────────┬───────────┐
  │  r0  │  r1  │  r2  │  r3  │       │  r58 │  gap   │   pin    │   desc    │
  │ 0xD0 │ 0xD0 │ 0xD0 │ 0xD0 │  ...  │ 0xD0 │ 0x810  │  0x1B30  │   array   │
  └──────┴──────┴──────┴──────┴─ ─ ─ ─┴──────┴────────┴──────────┴───────────┘
  ◄────────── 59 × 0xD0 = 0x2FF0 ──────────►


  ② During the wave: W9 frees all 59, creating the hole

  ┌─────────────────────────────────────────┬────────┬──────────┬───────────┐
  │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│        │          │           │
  │░░░░░░░░░░░░░░ FREE HOLE ░░░░░░░░░░░░░░░│  gap   │   pin    │   desc    │
  │░░░░░░░░░░░░░░ 0x2FF0 bytes ░░░░░░░░░░░░│ 0x810  │  0x1B30  │   array   │
  │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│        │          │  (alive)  │
  └─────────────────────────────────────────┴────────┴──────────┴───────────┘


  ③ The normalizer allocates the path buffer in the hole

  ┌─────────────────────────────────────────┬────────┬──────────┬───────────┐
  │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│        │          │███████████│
  │▓▓▓▓▓▓▓▓▓▓ path buffer ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│  gap   │   pin    │█ MARKER ██│
  │▓▓▓▓▓▓▓▓▓▓ 0x2800 bytes ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│ 0x810  │  0x1B30  │█ writes ██│
  │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│        │          │███████████│
  └─────────────────────────────────────────┴────────┴──────────┴───────────┘
  │◄──── buffer: 0x2800 ────►│                                   │
  │                          │                                   │
  │◄─────────────────── overflow: reaches d = 0x2340 ───────────►│
```

The buffer (`0x2800`) fits in the hole (`0x2FF0`) with `0x1F0` bytes to spare.
The heap counters (cmd 1009) verify that the 59 reservations cost exactly
`59 × 0xD0 = 0x2FF0` bytes. A mismatch rejects the wave before the trigger
fires.

The reservations are **not** part of the long path. They are separate IPC
objects that exist only to shape the heap. No worker is needed to create
them (the main thread does it before the wave). One worker (W9) frees them
all during the wave.

---

### Why the path needs fragments

The path is `0x2441` bytes (5 pieces of `0x800`). HIPC limits each message to
2 X descriptors of `0x800` bytes. A single message can carry at most `0x1000`
bytes of path data. Five separate messages deliver the full path:

```
  ┌───────────┬────────┬─────────────────┬──────────────────────────────────┐
  │  Message  │ Worker │    Content      │  Covers path offset             │
  ├───────────┼────────┼─────────────────┼──────────────────────────────────┤
  │  cmd 1002 │  W2    │  fragment 0     │  0x0800 .. 0x0FFF   (filler)    │
  │  cmd 1002 │  W3    │  fragment 1     │  0x1000 .. 0x17FF   (filler)    │
  │  cmd 1002 │  W4    │  fragment 2     │  0x1800 .. 0x1FFF   (filler)    │
  │  cmd 1002 │  W5    │  fragment 3     │  0x2000 .. 0x27FF   (marker!)   │
  │  cmd 7    │  W12   │  trigger head   │  0x0000 .. 0x07FF   (/..\)      │
  └───────────┴────────┴─────────────────┴──────────────────────────────────┘

  Path assembled in fsp-srv receive buffer:

  piece 0      piece 1      piece 2      piece 3      piece 4
  (trigger)    (frag 0)     (frag 1)     (frag 2)     (frag 3)
  ┌──────────┬────────────┬────────────┬────────────┬────────────┐
  │/..\BBBBB │ BBBBBBBBBB │ BBBBBBBBBB │ BBBBBBBBBB │ BBB██BB NUL│
  │  0x800   │   0x800    │   0x800    │   0x800    │   0x800    │
  └──────────┴────────────┴────────────┴────────────┴────────────┘
  0x0000                                             0x2340 ▲
                                                     marker │
```

The fragments carry no useful data. They are padding so the path is long
enough to reach offset `0x2340`.

---

### The wave: one timed run of the arrangement

A wave is a single attempt to land the buffer in the hole. Each wave creates
a fresh hole, fires the race, and checks the result. The exploit runs
multiple waves to install the full alias.

Note (2026-12-03): the 59 reservations are served from free chunks of the
`0xD0` class and never carve a page, so read "hole" as a chunk-level hole.
Read the pipeline below as the send order, not as a server execution order;
see [`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md).

#### Server-side ordering

fsp-srv serves several requests at once, each on a server thread, and the
shared paths are serialised inside the service by the allocator lock
(`DAT_7100fd2b90`), the slot table lock and the per-accessor mutexes. The
exploit controls the order in which the requests are received, and which
of them are still pending when the trigger runs:

```
  fsp-srv message queue during a wave
  ┌────────────────────────────────────────────────────────────────┐
  │                                                                │
  │  ┌─────────────────────────────────────────────────────────┐   │
  │  │  W0: commit (7 MiB dirty write)                        │   │
  │  │  Blocks the server for ~3 ms. While this processes,    │   │
  │  │  all other workers queue their messages behind it.      │   │
  │  └────────────────────────┬────────────────────────────────┘   │
  │                           ▼                                    │
  │  ┌─────────────────────────────────────────────────────────┐   │
  │  │  W2-W5: fragments (cmd 1002 × 4)                       │   │
  │  │  Deliver path pieces to the receive buffer.            │   │
  │  └────────────────────────┬────────────────────────────────┘   │
  │                           ▼                                    │
  │  ┌─────────────────────────────────────────────────────────┐   │
  │  │  W9: release (CloseObject on the 59-reservation group) │   │
  │  │  Frees the 59 chunks back to the 0xD0 class.           │   │
  │  └────────────────────────┬────────────────────────────────┘   │
  │                           ▼                                    │
  │  ┌─────────────────────────────────────────────────────────┐   │
  │  │  W12: trigger (GetEntryType with /..\  path)            │   │
  │  │  Normalizer copies path → buffer overflows → alias.     │   │
  │  └────────────────────────┬────────────────────────────────┘   │
  │                           ▼                                    │
  │  ┌─────────────────────────────────────────────────────────┐   │
  │  │  W1: bottleneck (IStorage::Read 64 KiB)                │   │
  │  │  W6: canary (GetEntryType, 1440-char path)             │   │
  │  │  Temporal gate and post-wave diagnostic.                │   │
  │  └─────────────────────────────────────────────────────────┘   │
  │                                                                │
  └────────────────────────────────────────────────────────────────┘

  The commit blocks the server long enough for all workers to queue.
  When it finishes, the queued requests run in send order: fragments,
  then release, then the guards, then the trigger. Timing control = queue
  ordering, not wall-clock precision.
```

> **Note (WAVE-27, WAVE-35, ALLOC-08).** "Run in send order" is an intention: send order does
> not prove execution order. fsp-srv is not single-threaded (ALLOC-08), the drainers return
> their chunks before the scratch in a queue race (WAVE-27), and guard parking depends on the
> dirty data placed IN the wave (WAVE-35).

#### Worker roles and timing

All workers run on the same pinned CPU core. Their priorities determine which
runs first when multiple are runnable. Their delays stagger the sends so they
arrive at the server in the right order.

```
  ┌────────┬───────────────────┬──────────┬─────────────────────────────────┐
  │ Worker │ Role              │ Delay    │ What it does                    │
  ├────────┼───────────────────┼──────────┼─────────────────────────────────┤
  │ W0     │ commit            │    0 µs  │ 7 MiB dirty write, blocks srv  │
  │ W1     │ bottleneck        │  300 µs  │ IStorage::Read 64 KiB          │
  │ W2     │ fragment 0        │  350 µs  │ cmd 1002, path piece 1         │
  │ W3     │ fragment 1        │  450 µs  │ cmd 1002, path piece 2         │
  │ W4     │ fragment 2        │  550 µs  │ cmd 1002, path piece 3         │
  │ W5     │ fragment 3        │  650 µs  │ cmd 1002, path piece 4         │
  │ W6     │ canary            │ 1000 µs  │ GetEntryType, diagnostic       │
  │ W7-W8  │ (inactive)        │   n/a    │ disabled, inert SLEEP(0)       │
  │ W9     │ pin and release   │ 1700 µs  │ pin + counters + free 59       │
  │ W10-11 │ guards            │ (gated)  │ RenameFile, signal trigger     │
  │ W12    │ trigger           │ (gated)  │ GetEntryType with /..\  path   │
  └────────┴───────────────────┴──────────┴─────────────────────────────────┘

  W12 does not use a simple delay. It waits for W9's group release,
  then for W11's guard signal, then sleeps the trigger delay.
  This chain ties the trigger to the release reply, not to a clock.
```

---

### The copy process: 7 waves for 18 bytes

The alias header is 18 bytes, but it contains 7 NUL (`0x00`) bytes. The
normalizer stops copying at each NUL (it treats NUL as a string terminator).
So each wave can only write up to the next NUL.

```
  Alias header (18 bytes):

  byte:   50  00  00  00  00  00  00  00  d0  46  55  28  01  00  00  00  00  00
  index:   0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15  16  17
               ^^  ^^  ^^  ^^  ^^  ^^                      ^^  ^^  ^^  ^^  ^^
               │   │   │   │   │   │                       │   │   │   │   │
               └───┴───┴───┴───┴───┴── NUL bytes ──────────┴───┴───┴───┴───┘
```

The `nulWrites` function splits the header into copy steps. Each step writes
all bytes from the start up to (and including) the next NUL:

```
  ┌──────┬────────────────────────────────────────────────────┬──────────┐
  │ Step │ Bytes written so far                               │ Ends at  │
  ├──────┼────────────────────────────────────────────────────┼──────────┤
  │   1  │ 50 00                                              │ index 1  │
  │   2  │ 50 00 00                                           │ index 2  │
  │   3  │ 50 00 00 00                                        │ index 3  │
  │   4  │ 50 00 00 00 00                                     │ index 4  │
  │   5  │ 50 00 00 00 00 00                                  │ index 5  │
  │   6  │ 50 00 00 00 00 00 00                               │ index 6  │
  │   7  │ 50 00 00 00 00 00 00 00 d0 46 55 28 01 00 00 00 00 │ index 16 │
  │      │ 00                                                 │          │
  └──────┴────────────────────────────────────────────────────┴──────────┘
```

Each step takes one wave (sometimes more if the wave fails). The descriptor
array accumulates the bytes across waves because the pin keeps it alive:

```
  Descriptor array entry (first bytes) across waves:

  After pin wave : [.. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..]
                    original data, untouched

  After step 1   : [50 00 .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..]
                    ^^^^

  After step 2   : [50 00 00 .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..]
                          ^^

  After step 3   : [50 00 00 00 .. .. .. .. .. .. .. .. .. .. .. .. .. ..]
                             ^^

  After step 4   : [50 00 00 00 00 .. .. .. .. .. .. .. .. .. .. .. .. ..]
                                ^^

  After step 5   : [50 00 00 00 00 00 .. .. .. .. .. .. .. .. .. .. .. ..]
                                   ^^

  After step 6   : [50 00 00 00 00 00 00 .. .. .. .. .. .. .. .. .. .. ..]
                                      ^^

  After step 7   : [50 00 00 00 00 00 00 00 d0 46 55 28 01 00 00 00 00 00]
                                         ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                                         alias header complete ✅
```

---

### The full sequence

```
  ┌─────────────────────────────────────────────────────────────────────┐
  │                                                                     │
  │  PHASE 1: PIN WAVE                                                  │
  │  ───────────────────────────────────────────────────────────────     │
  │  main thread  → create 59 reservations                              │
  │  wave fires   → W9 opens pin, reads counters, frees 59             │
  │  verify       → pin costs 6,960 bytes? counters match?             │
  │  result       → pin handle saved for all future waves               │
  │                                                                     │
  ├─────────────────────────────────────────────────────────────────────┤
  │                                                                     │
  │  PHASE 2: OPEN CANDIDATE                                            │
  │  ───────────────────────────────────────────────────────────────     │
  │  OpenContentStorage (cmd 200) for the target content                │
  │  descriptor array allocated AFTER the pin on the heap               │
  │  d = 0x2340 is now locked in                                        │
  │                                                                     │
  ├─────────────────────────────────────────────────────────────────────┤
  │                                                                     │
  │  PHASE 3: COPY WAVES (×7)                                          │
  │  ───────────────────────────────────────────────────────────────     │
  │  for each of 7 steps:                                               │
  │      main thread  → create 59 NEW reservations                      │
  │      wave fires   → W9 frees 59 → hole                             │
  │                   → W2-W5 deliver fragments                         │
  │                   → W12 trigger fires → buffer in hole              │
  │                   → path bytes overflow into descriptor array       │
  │                   → normalizer copies up to next NUL                │
  │      verify       → canary, health checks, readback                 │
  │      if failed    → descriptor array untouched, retry with          │
  │                     fresh hole (same step)                          │
  │      if success   → next step                                       │
  │                                                                     │
  ├─────────────────────────────────────────────────────────────────────┤
  │                                                                     │
  │  PHASE 4: ALIAS COMPLETE                                            │
  │  ───────────────────────────────────────────────────────────────     │
  │  descriptor array entry says offset 0x1400000 → block 0            │
  │  IStorage::Read at 0x1400000 returns heap bytes                     │
  │  discovery begins                                                   │
  │                                                                     │
  └─────────────────────────────────────────────────────────────────────┘
```

---

### What is deterministic vs. what is not

```
  ┌──────────────────────────────────┬────────┬──────────────────────────┐
  │ Aspect                           │ Determ │ Why                      │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Distance d = 0x2340              │  YES   │ Derived from pinCost     │
  │                                  │        │ + gap, both measured     │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Alias header content             │  YES   │ Fixed bytes for the      │
  │                                  │        │ target cache entry       │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Server message ordering          │  YES   │ Single-threaded queue,   │
  │                                  │        │ commit blocks            │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Allocation order (pin            │  YES   │ Enforced by code         │
  │ before candidate)                │        │ sequence                 │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Path buffer landing in the hole  │   NO   │ Depends on heap state    │
  │                                  │        │ during the race          │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Hole integrity (no intruder)     │   NO   │ Another process could    │
  │                                  │        │ allocate in the hole     │
  ├──────────────────────────────────┼────────┼──────────────────────────┤
  │ Buffer alignment in the hole     │   NO   │ Allocator placement      │
  │                                  │        │ within 0x2FF0 of space   │
  └──────────────────────────────────┴────────┴──────────────────────────┘
```

> **Note (ALLOC-08, WAVE-27/35).** The "Server message ordering" column says "single-threaded
> queue": that is the 2026-12-05 state. fsp-srv is not single-threaded (ALLOC-08), and send
> order remains an intention, not execution order (WAVE-27/35).

The ~75% success rate per wave reflects the probabilistic factors. The
deterministic parts never fail. When a wave fails, the descriptor array is
untouched (the bytes landed somewhere else), and the next wave retries with a
fresh hole.

---

### When a wave fails

A failed wave means the buffer landed at the wrong address. The alias header
bytes wrote into an **unknown heap location** instead of the descriptor array.

```
  Successful wave:                      Failed wave:
  ┌──────────────────┬──────────┐       ┌──────────────────┬──────────┐
  │                  │          │       │                  │          │
  │   path buffer    │  desc    │       │   path buffer    │  desc    │
  │                  │  array   │       │   (elsewhere)    │  array   │
  │   ▓▓▓▓▓▓▓▓▓▓▓▓  │  █████  │       │                  │          │
  │   filler......   │  MARKER │       │   ▓▓▓▓▓▓▓▓▓▓▓▓  │ (intact) │
  │   ...............│  writes │       │   marker writes  │          │
  │                  │  here ✅ │       │   elsewhere ❌   │          │
  └──────────────────┴──────────┘       └──────────────────┴──────────┘
```

Possible consequences of a miss:

- The bytes hit free memory: no damage.
- The bytes hit an inert buffer (string, padding): no visible effect.
- The bytes hit a live object's metadata (size, pointer, vtable): fsp-srv
  could crash or behave incorrectly later.

The exploit detects damage with post-wave checks:

```
  ┌──────────────────────────────────────────────────────────────────┐
  │  Post-wave safety checks                                        │
  ├──────────────────────────────────────────────────────────────────┤
  │  1. Canary (W6)       verify GetEntryType still responds        │
  │  2. Health check      verify certain FS paths still resolve     │
  │  3. Counter check     verify heap counters are still coherent   │
  │  4. Safety assessment if checks fail, stop and evaluate         │
  │                       whether a restart is safe                 │
  └──────────────────────────────────────────────────────────────────┘
```

These checks catch symptoms, not all corruption. A field corrupted in a
rarely-used object could remain silent and cause a crash minutes later. Each
failed wave is a blind write to a random heap location, and the risk
accumulates with retries.

---

### How d = 0x2340 was found

The offset was not reverse-engineered from the fsp-srv binary. It was
measured empirically, then explained after the fact.

1. **Measure pinCost**: read heap counters (cmd 1009) before and after
   `OpenContentStorage`. Difference = 6,960 bytes (`0x1B30`).

2. **Sweep marker offsets on console**: 13 values tested from `0x0800` to
   `0x27C0`. Only `0x2340` produced a valid alias.

```
  ┌──────────┬────────────┐    ┌──────────┬────────────┐
  │  Offset  │   Result   │    │  Offset  │   Result   │
  ├──────────┼────────────┤    ├──────────┼────────────┤
  │  0x0800  │  original  │    │  0x2320  │  original  │
  │  0x0810  │  original  │    │  0x2330  │  original  │
  │  0x0820  │  original  │    │  0x2340  │  aliased ✅│
  │  0x0E00  │  original  │    │  0x2350  │  original  │
  │  0x0ED0  │  original  │    │  0x2360  │  original  │
  │  0x15A0  │  original  │    │  0x27C0  │  original  │
  │  0x1C70  │  original  │    │          │            │
  └──────────┴────────────┘    └──────────┴────────────┘
```

3. **Explain the formula**: `0x2340 = 0x1B30 + 0x800 + 0x10` matches
   `pinCost + SLOT_SIZE + header_slack`. The model fits the data on 23.0.1
   but has not been validated on another firmware build.

Changing the wave composition (number of workers, roles, timing) may shift the
heap layout and invalidate `d`. Any such change requires a new aim sweep on
console.
