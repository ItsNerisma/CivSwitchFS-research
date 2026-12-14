# Why the Stage 2 acquisition of so1anum/ns2jb is deterministic

Analysis of `https://gitlab.com/so1anum/ns2jb` at commit `462ef1d`, compared with our
pipeline (`src/core/`), with the numbers from both repositories. Goal: understand the
mechanism before porting it.

The local read-only copy lives in `llm/resources/ns2jb-so1anum/`, at the same commit
`462ef1d`. It is the reference for everything related to grooming and placement.

Statuses used, as in the other notes in `llm/`:

| Status | Meaning |
|---|---|
| **measured** | read in the fork code, or measured on our console |
| **derived** | arithmetic on a measurement, redone here |
| **hypothesis** | reading consistent with the code, not yet proven on console |
| **to redo** | fork constant tied to its FS edition, to re-measure on our side |

---

### 1. The sentence that sums it all up

Our wave bets on the size of the free hole below the descriptor array (`runPages` is 2, 3, or 4
depending on the population), then checks *afterward* whether the buffer landed in the
right place. The fork no longer bets: it **manufactures a one-page hole**, places it just
below the array, then **measures before shooting** that the four guard chunks are indeed alive in that
page. The buffer-to-array distance goes from `0x2340` to `0x340` because the run goes from
three pages to one.

Three ideas carry the rest:

1. **Eliminate the unknown instead of measuring it.** The allocator's entry state is
   never known, but a strategy whose result is *invariant* over every possible entry
   state does not need to know it.
2. **Exhaust to make it unique.** After consuming all short extents, only one free page
   remains possible: the one just released. A new span therefore cannot be elsewhere.
3. **Measure before acting, and cancel without writing anything.** A `cmd 1009` request just
   before the trigger proves that the allocator state is exactly the expected one. If the
   measurement differs, the trigger cancels itself with zero bytes, without a copy, hence without
   consequence.

---

### 2. The primitive is the same as ours

Both exploits use the same bug and the same sizes. The fork did not find another
flaw: it changed the way the destination is placed.

| Element | Ours | Fork |
|---|---|---|
| Trigger | path `/..\` + padding, `cmd 7` (OpenFile) | identical, `cmd 7` |
| Normalizer scratch | `0x301`, class 42, chunk `0x330` | identical |
| Descriptor array | `0x5A0`, class 51, chunk `0x600` | identical |
| Guards | `cmd 5` (RenameFile), 2 paths of `0x301` | `cmd 5`, 2 paths of `0x301` |
| Forged header | 18 bytes (`offset`, 8 bytes, `flags`) | 18 bytes, same fields |
| Alias offset | `0x1400000` | `0x1400000` |
| Run target | 2 to 4 pages, unknown | 1 page, manufactured |
| Aim | `0x2340` | `0x340` |
| Guard chunks | 4 in flight | 4 in flight, provoked |

In other words: same primitive, same guard dose, same formula. Only the **place of the
run** changes, and that is where all the determinism is decided.

The calculation linking the two, already present on our side in
[config.mjs](../src/core/config.mjs) (`predictMarkerOffset`, `isSafeDose`):

```
distance = (runPages - carvedPages) * 0x1000 + arrayChunk * 0x600 - chunkIndex * 0x330
```

with `carvedPages = floor(guardChunks / 5)` and `chunkIndex = guardChunks % 5`.

| Case | runPages | guardChunks | carvedPages | chunkIndex | distance |
|---|---|---|---|---|---|
| Ours (calibrated, measured) | 3 | 4 | 0 | 4 | `0x3000 - 0xCC0 = 0x2340` |
| Fork (constructed) | 1 | 4 | 0 | 4 | `0x1000 - 0xCC0 = 0x340` |

`0xCC0` is the position of the fifth chunk of a class 42 page: four chunks of
`0x330` occupy `0xCC0`, the fifth fits between `0xCC0` and `0xFF0`, and `0x10` of slack remains. This position is not a hypothesis: it is the only solution of the
placement equation documented in [HEAP-PLACEMENT-MODEL.md](HEAP-PLACEMENT-MODEL.md)
for `d = 0x2340`, and it is taken as is by the fork.

---

### 3. Allocator vocabulary

Three levels, and they must be distinguished to understand why exhaustion works.

```text
central heap                     pages free or assigned to classes
  ┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐
  │ page │ page │ page │ page │ page │ page │ page │   1 page = 0x1000
  └──────┴──────┴──────┴──────┴──────┴──────┴──────┘
              ▲
              │ a span = N contiguous pages assigned to ONE class
              ▼
  class 42 span (chunk 0x330)       class 51 span (chunk 0x600)
  ┌──────┬──────┬──────┬──────┬────┐    ┌──────┬──────┐
  │ c0   │ c1   │ c2   │ c3   │ c4 │    │ c0   │ c1   │
  └──────┴──────┴──────┴──────┴────┘    └──────┴──────┘
   5 chunks of 0x330, 0x10 slack        2 chunks of 0x600
              ▲
              │ class free-list, LIFO
              ▼
  a freed chunk is pushed to the head, the next allocation takes it
```

Three properties do all the work:

- **A class fills its chunks in order, and returns them LIFO.** The last freed
  is the first reassigned. This is what makes the free order as important as
  the allocation order.
- **An empty page returns to the central heap.** As long as a single chunk of a page is alive,
  the page stays in its span. Hence the care to fill a page *exactly*.
- **The central heap serves from bottom to top.** A new span is cut from the bottom of the
  first large enough free run. Hence the interest in blocking everything below.

Class 2 (chunks of `0x20`) is the fork's control lever: 128 chunks per page,
so a page fills and empties in a single operation, with an exact count.

---

### 4. Why page exhaustion makes placement deterministic

#### 4.1 The three unknowns

Before any wave, three things are not known:

| Unknown | Range | Why it varies |
|---|---|---|
| Holes already free in class 2 | 0 to 127 chunks | the FS lived before us |
| Size of the free run below the array | 2 to 4 pages (measured on our side) | depends on the population and previous waves |
| Background allocations (BCAT) | 0 or `-0xe040` | a content download can trigger |

The fork does not try to measure these values. It builds a state where they no longer have an
effect, and it **rejects** the entry when they still fall outside the known domain.

#### 4.2 The synchronizer invariant

The core is a sequence of 255 class 2 allocations, with a permanent object placed in the middle:

```text
opens:         127 temporary | 1 permanent | 127 temporary
               └─ indices 0..126 ┘ index 127     └─ indices 128..254 ─┘

releases:      the 254 temporary ones, one by one
               └─ the permanent one remains alone, at index 127 ─┘
```

The non-obvious point: **whatever** the number of holes already present in the current
page (`priorHoles`, from 0 to 127), the permanent object falls in the *first fresh
page*, that is, the page whose slots start at `priorHoles`. The repository proves it by
enumeration in `test.cjs`:

```js
for (let priorHoles = 0; priorHoles < perPage; priorHoles++) {
    const firstFreshStart = priorHoles;            // first fresh page
    const firstFreshEnd = firstFreshStart + perPage - 1;
    assert.ok(profile.permanentIndex >= firstFreshStart);   // 127 >= priorHoles
    assert.ok(profile.permanentIndex <= firstFreshEnd);     // 127 <= priorHoles+127
}
```

Both inequalities hold for every `priorHoles` from 0 to 127. This is a proof over the set of
entry states, not a measurement.

```text
priorHoles = 0                       priorHoles = 100
┌──────┬──────┬──────┐               ┌──────┬──────┬──────┐
│<-- fresh page 0 -->│  page 1      │  partial page │<-- fresh page 1 -->│
│ 0 .. 127  (P is here)│             │ 0..99  │ slot 100 .. 227 │
└──────┬──────┴──────┘               └────────┴──────┬───────┘
       │ permanent = 127                            │ permanent = 127
       ▼                                            ▼
  in the first fresh page                    in the first fresh page
```

Then 127 permanent children fill the page *exactly* (127 free slots plus
the permanent object). The page becomes full, so no class 2 allocation can touch it anymore, and its later release will return it to the central heap in a single block.

That is where the switch happens: **we no longer look for where the page is, we hold it.**

#### 4.3 Exhaust the short extents

A three-page free run can be anywhere, and a new span would be cut there
at random. The fork removes it through pressure:

```text
before:   central heap = [ 3 free pages ] [ 2 pages ] [ 1 page ] [ 4 pages ]
pressure:  12800 class 2 allocations = exactly 100 pages
after:   central heap = no short run remains; partial pages remain
          from populations, and 440 "blockers" objects prevent merging
```

`EXTENT_PRESSURE_OBJECTS = 128 × 100`. The associated test verifies the invariant: for every
`priorHoles` from 0 to 127, the pressure consumes exactly 100 fresh pages and leaves
`priorHoles` holes at the end. In other words, the pressure does not change the allocator
phase, it only removes competitors.

The 440 blockers objects are there for the same reason as our group's 59: a
live neighbor prevents a neighboring span from emptying, hence from merging with the run we want
to keep unique.

#### 4.4 The full span of targets

The target is a class 51 object (`0x5A0`, chunk `0x600`). The fork opens 15 of them,
which fills an entire span. Each open is framed by a measurement: free memory must drop
by `0x3530` exactly, otherwise `rejectAllocatorInterference` stops everything.

```text
class 51 span (15 targets)
┌──────┬──────┬──────┬─────┬──────┐
│ #1   │ #2   │ #3   │ ... │ #15  │   each open: -0x3530 exactly
└──────┴──────┴──────┴─────┴──────┘
   ▲                            ▲
   cmd 2 (light)               cmd 200 (heavy)
   0x1DA0                      0x3530
```

The phase mix (`light` then `heavy`) consumes a partial span *before*
opening the target, so the target starts on a span boundary. The fork provides
two profiles (`ordinary` 4+35, `stable-bcat` 3+5) and refuses any unrecognized state.

#### 4.5 The verification discipline

Everything is measured. Each step follows the same pattern:

```mermaid
graph LR
    A[settledMemory<br/>two identical reads<br/>20 ms apart] --> B[allocation<br/>at the exact number]
    B --> C[settledExpectedMemory<br/>expected free = free before - bytes]
    C -->|equal| D[next step]
    C -->|different| E[rejectAllocatorInterference<br/>cleanup + restart Stage 2]
```

What the oracle concretely provides:

- `stable`: two identical `cmd 1009` samples. If they differ, a foreign allocation
  is in progress, and the fork refuses to continue.
- `exact delta`: the number of bytes consumed must be exactly the expected one. A
  difference of `0xe040` is interpreted as BCAT entry, not noise.
- `low-water`: the return value is the *minimum free memory since the last
  read*. After releasing 254 objects of `0x20`, reading `0x2FC0` (`= 382 × 0x20`)
  proves that no page was returned to the central heap. This is a page-level assertion
  obtained with a chunk-level counter.

Magnitudes, for scale:

| Constant | Value |
|---|---|
| `memorySettlePolls` × interval | 100 × 20 ms |
| `reservationAccountingPollLimit` × delay | 16 × 10 ms |
| Stage 2 attempt (pipeline) | 10, with rollback proven before each resume |
| expected free entry (`tmp`) | `0x368F40` (to redo) |
| expected free entry (`save`) | `0x36FF60` (to redo) |
| BCAT difference | `0xE040` |

---

### 5. Why the wave composition makes the copy deterministic

#### 5.1 Five roles, five reasons

The wave is not a random grouped shot: it is a sequence ordered by gates, where
each role exists for a mechanical reason.

| Role | What it sends | Why it exists |
|---|---|---|
| `release` | a group `CloseObject` on the owner handle | returns page P to the central heap, just before the guards |
| `commit` | 8 one-byte writes (64 in held mode) in distinct `0x4000` blocks | holds the FS save mutex, hence serializes neighbors and stabilizes the state |
| `guard0` | `cmd 5`, two paths of `0x301` | occupies two `0x330` chunks in P |
| `guard1` | `cmd 5`, two paths of `0x301` | occupies two more chunks: four in total |
| `trigger` | `cmd 7`, path of `0x353` with the header at `0x340` | allocates the fifth chunk of P and overflows by `0x13` bytes into the array page |

Plus two accounting `cmd 1009` requests sent by the trigger worker itself, one
to reset the counter to zero, one to read the deciding value.

The repository comment justifies `commit` better than a theory: "Touching distinct 16 KiB
blocks with minimal writes holds the save mutex continuously, according to the FS
direct hooks, without paying for a large contiguous write."

#### 5.2 The exact choreography

Everything is driven by a single native worker, with two guard workers that remain
blocked in the kernel. The durations are repository constants.

```mermaid
sequenceDiagram
    participant T as worker trigger
    participant F as fsp-srv
    participant C as worker commit
    participant G as workers guard0/1
    T->>F: CloseObject of the group (release)  [tick releaseStart/End]
    Note over T: sleep 8 ms (releaseSettleDelayNs)
    T->>C: signal commitRelease
    C->>F: spaced dirty writes (save mutex held)
    C->>T: signal commitLaunched
    Note over T: sleep 2 ms (releaseLeadDelayNs)
    T->>G: signal groupReleased
    G->>F: cmd 5, 2 x 0x301 (4 chunks occupied)
    Note over T: sleep 2 ms (guardAccountingDelayNs)
    T->>F: cmd 1009 (low-water reset)
    T->>F: cmd 1009 (decisive read)
    Note over T: free == beforeFree - 0xCC0 ?
    alt measurement matches
        T->>F: cmd 7, path of 0x353 (overflow into the array)
    else measurement does not match
        Note over T: memcpy(trigger[0], zero, 1)<br/>the path becomes empty, no copy
    end
```

What matters is not the "race" but **the state in which the guards are frozen**:
they are in the FS handler, their two buffers allocated, the request not yet
resolved. The trigger inserts itself at that precise moment, and the end ordering (guard end
after trigger end) is verified afterward by each worker's ticks.

The order predicates, extracted from the program compiler, are checked one by one:

```text
commit.start  < trigger.start        guard0.start < trigger.start
trigger.end   < commit.end           trigger.end  < guard0.end
guard1.start  < trigger.start        trigger.end  < guard1.end
release.end   < guard0.start         release.end  < guard1.start
```

#### 5.3 The `0xCC0` gate

> **Confirmed on 2026-12-06 on console, after fixing a probe bug.**
> `guardAccountingCharge = 0xcc0` is indeed a hard-coded literal
> (`probe-reserved-gap.cjs`, line 153), but the value is exactly **2 × 0x660**.
> A rename of two paths of `0x301` charges **`0x660`** in `c5`, that is two chunks of
> `0x330`, and two guards therefore charge `0xcc0`. The count of the initial version was
> right, its justification was wrong.
>
> The bug that masked this result: `readAllocationCounters` reads `cmd 1009` twice and
> returns the second response, whereas each read resets the counters to zero. The first
> response is the only one covering the measured window, the second covers an empty interval.
> Any probe measuring a transient allocation must read **once** before and
> once after. The initial version of this section
> claimed that `0xCC0` proves that the two guards hold their four chunks. That is false,
> or at least not demonstrated. The fork itself writes in its code that these requests
> "cannot establish the placement of the guards by address". The probe
> `examples/probe-guard-dose.mjs` shows that a rename of two paths absent from `0x301`
> charges **none** of the sixteen `cmd 1009` counters on our build, whereas a
> `cmd 200` open loaded in the same probe charges `0x1CF0` and returns exactly
> `0x1CF0`. The gate is therefore a global window check, not a proof of
> placement, and the `0xCC0` probably comes from `commit` (8 dirty writes) rather than
> from the guards. The two arms `frag` and `commit8` of the probe must decide.

This is the central point of determinism, and it is a very telling number:

```
guardAccountingCharge = 0xCC0 = 4 × 0x330 = 4 class 42 chunks
```

Immediately before the trigger, the worker compares the free memory read by `cmd 1009` to
three accepted values: `beforeFree - 0xCC0`, `- 0xCC0 - 0x70`, and `- 0xCC0 - 0xB0` (the
`0x70` and `0xB0` are the request's own transient allocations). If none matches, the trigger cancels itself.

This single measurement proves three things at once:

1. the `release` did happen and nothing took its place;
2. the two guards hold their four chunks, so their handlers are still open;
3. no foreign allocation came in between.

And it *constrains the destination*: the trigger is the fifth class 42
allocation since `release`, so it takes the fifth chunk of the page, hence offset `0xCC0`,
hence the header lands at `0x1000`, hence on the first byte of the array.

```text
page P returned by release          after the 2 guards             at the trigger moment
┌────┬────┬────┬────┬────┐           ┌────┬────┬────┬────┬────┐      ┌────┬────┬────┬────┬────┐
│ .  │ .  │ .  │ .  │ .  │           │ g0 │ g0 │ g1 │ g1 │ .  │      │ g0 │ g0 │ g1 │ g1 │ tr │
└────┴────┴────┴────┴────┘           └────┴────┴────┴────┴────┘      └────┴────┴────┴────┴────┘
0   330  660  990  CC0               chunkIndex 0..3 occupied        the trigger takes CC0
                                     expected free = before - 0xCC0    then writes 0x13 bytes
                                                                       into the next page

next page (class 51):  ┌───────────────────────────────┐
                       │ 0x5A0 of the array, header at 0 │
                       └───────────────────────────────┘
                          ▲ the 18 header bytes arrive here
```

#### 5.4 Cancellation without a branch

An interesting implementation detail for a port: the fork does not write a branch to cancel.
It computes a decision equal to 0 or 1, then uses it as the **copy length**:

```js
// 0 bytes if the decision is 0, 1 byte if it is 1
memcpy(triggerInput, zeroByte, decision)
```

If the decision is 1, the first byte of the path becomes `0x00`, so the path is empty
and the normalizer has nothing to copy. It is an `if` transformed into a multiplication,
which allows compiling it into a block-native program without introducing a jump. The same
trick is used for `compoundTriggerRunFlag` and for stopping the worker.

Our `spacingDecision` / `completedDecision` is in the same spirit, but on our side the
decision goes back to the host to choose the next wave. What matters is the latency difference:
a host round trip costs milliseconds, the gate must decide in microseconds.

#### 5.5 What the wave does not prove

To be honest: the `0xCC0` gate proves *how much* was allocated, not *where*. The "where" rests
on the placement argument of section 4: P is the only free page, so any new span is P. The
two together give certainty; the gate alone would not suffice.

Semantic verification comes afterward, and it too is not approximate. After the accepted wave,
the candidate reads `0x1400000` and compares with the content of offset `0`:

```text
readStorage(storage, 16, 0)          -> primeBytes   (normal content)
readStorage(storage, 16, 0x1400000)  -> must differ (forged entry active)
```

The fifteen targets are seeded the same way, only one must respond, and the fork repeats the
wave until only one matches (`selectTargetOwner`). A semantic miss after an accepted
wave is treated as an uncertain terminal state, not as an ordinary failure: it is the only case where the write destination is unknown.

---

### 6. The complete process, up to the alias copy

```mermaid
graph TB
    A[0. entry census<br/>cmd 1009] --> B[1. conditioning<br/>8 light + 8 heavy + replacement]
    B --> C[2. population<br/>8 groups of 59 in class 13<br/>11 class 2 parking pages]
    C --> D[3. manufactured hole<br/>15 pages + boundary opened then closed]
    D --> E[4. pressure 100 pages<br/>+ 440 blockers]
    E --> F[5. page P<br/>synchronizer 255 / 127]
    F --> G[6. targets<br/>15 x cmd 200, full span]
    G --> H[7. wave<br/>release, commit, guards, 0xCC0 gate, trigger]
    H --> I[8. qualification<br/>read 0x1400000, target selection]
    I --> J[9. signed header<br/>address plan, memory channel]
```

#### 0. Entry census

Two `cmd 1009` reads 20 ms apart, with a prior reset (the counter being a low-water,
the previous interval must be flushed). Two accepted values:
`0x368F40` (`tmp`) or `0x36FF60` (`save`), the second minus `0xE040` for the BCAT profile.
Everything else stops before placement. The fork comment is explicit: "100
qualified clean starts converged on one exact value per edition".

#### 1. Dependency conditioning

Opening domain roots (448 bytes each), then 8 `cmd 2` objects (`0x1DA0`) and
8 `cmd 200` objects (`0x3530`), a replacement of one heavy by one light, closing of the
warm-up population. The goal is to fix the phase of the class 51 span in which
the target will fall: the remains of a partial span are consumed before opening the real target.

#### 2. Population and manufactured hole

```text
8 groups of 59 class 13 objects (0xD0) = 473 objects
   59 × 0xD0 = 0x2FF0, almost three pages: each group drains a three-page fragment,
   plus 1 anchor object so the group does not empty completely

11 class 2 parking pages (11 × 128 = 1408 objects)
   one full page per group, hence releasable in one block
```

Then the hole: an uninterrupted burst of `15 pages + 33 objects` is opened and
immediately closed. A contiguous hole of fifteen class 2 pages remains, with a
partial boundary of 33 objects reopened. The 33 objects prevent merging with what
is below.

#### 3. Pressure and blockers

12800 allocations (`100 × 128`), then 440 retained objects. After this step, no
short free run exists: the next new span can only be cut in a precise place,
and the blockers prevent partial pages from joining.

#### 4. Page P

The synchronizer described in 4.2 runs here. Result: a full class 2 page,
held by a permanent object and 127 children, whose position is the *first fresh
page* whatever the entry state. This page is the one that will be returned by
`release` and will become the one-page run.

#### 5. The targets

15 `cmd 200` opens fill a complete class 51 span. Since P is occupied at
that moment, the span can only be cut **above** P, and its first chunk
falls on page `P + 0x1000`. It is this constraint, not a measurement, that places
the array at `0x340` from the future wave's buffer.

```text
increasing addresses ──────────────────────────────────────────►

  ┌──────────────┬────────────────────────────────┬───────────────┐
  │  page P      │  page P + 0x1000               │  pages ...    │
  │  class 2     │  class 51 span, chunk 0        │               │
  │  128 objects │  0x5A0 array, header at 0      │  12 other     │
  │  0x20        │  (then chunk 1 at +0x600)      │  targets      │
  └──────────────┴────────────────────────────────┴───────────────┘
        ▲                      ▲
        │ release returns page │ the trigger overflow writes here
        │                      │
```

#### 6. The wave

Release, commit, guards, `0xCC0` gate, trigger, ticks, order predicates. See 5.2.

The wave's data paths are also prepared in advance, in a small
native program: an `0x800` buffer per field, a descriptor table patched field
by field, all executed by a resident VM with a worker pool reused between waves.

#### 7. The alias copy, field by field

The header is 18 bytes and breaks down into seven useful fields. The fork writes them in
several copies, each preceded by a selection read to know where it landed.

```text
0x12-byte prefix written by the leak wave:
  +0x00  u64  offset  = 0x1400000
  +0x08  u64  padding 0x4141414141414141
  +0x10  u8   flags   = 1

what the read at 0x1400000 then returns:
  the content of page P, that is our own path
```

Hence the name: the cache table believes it has the block at offset `0x1400000`, it actually
returns page P, which we know. This is a controlled alias on a page we wrote.

Two subtleties to remember for a port:

- `nulWrites` splits the write into several steps, because the path cannot
  contain a null byte in the middle. We write up to the last non-null byte, and
  rely on the zero already present in place. The end of the path leaves `dirty = 0` and
  preserves the real handle.
- Each copy step is a 4-byte field, and the descriptor table is patched
  between two steps: the trigger path changes length and content, but always in the
  same place in the buffer.

#### 8. The signed header, and beyond

Once the alias is in place, the fork no longer needs the wave to read and write: it
forges a 0x28-byte header that turns an offset read into arbitrary access
(`base + readOffset - offset = target`), and it computes it on the fly for any
target address (`signed-cache-plan.cjs`, `lower-window.cjs`). It is a negative `offset`,
a huge `range`, and a chosen `base`.

Two amusing constraints appear there, and they come from the vector: since the bytes
go through a path, the header must be **valid UTF-8** without `0x00`, without `/` and
without `\`. For that the fork embeds a table of seeds (`universal-header-table.cjs`)
from an exhaustive walk of all heap bases aligned on 2 MiB, with the note that
no reachable target is left without a header after the additions.

This part is outside the requested scope. It is cited to locate the boundary: the
alias copy is the last step that depends on placement, everything else becomes deterministic
by construction, since the address is chosen in the header.

---

### 7. Proven, derived, hypothesis

| Claim | Status | What establishes it |
|---|---|---|
| `d = (runPages - carvedPages) * 0x1000 + k*0x600 - c*0x330` | **derived + measured** | our allocator model, reproduces `0x2340` and `0x1340` |
| the fork gets `0x340` with the same `guardChunks = 4` | **derived** | `0x340 = 0x1000 - 4*0x330`, and `markerOffset = 0x340` in the code |
| the fork's run is one page | **derived** | `isSafeDose` requires `floor(guardChunks/5) = runPages - 1`, hence `runPages = 1` with 4 chunks |
| page P is the page just below the array | **strong hypothesis** | the synchronizer anchors it before opening the target, name `TARGET_ADJACENT`, `0x340` has no other solution |
| the guards hold 4 live chunks | **refuted on 2026-12-06** | the `0xCC0` gate does not measure path buffers: a rename of two absent paths charges 0 on the sixteen counters |
| `cmd 1009` returns a low-water since the last read | **measured (fork)** | comment of `sampleEntryBaseline`, used as reset then read |
| the entry values `0x368F40` / `0x36FF60` hold for our build | **to redo** | constants of their edition, tied to their host application |
| `0x3530` for `cmd 200` vs our `0x1B30` | **to explain** | our two measurements are on different roots/sessions |
| the gate proves the buffer's address | **false** | it proves the allocated amount, not the location |
| a semantic miss is benign | **false** | after an accepted wave, the destination is unknown: uncertain terminal state |

The most fragile point of the complete reasoning is the chain "P occupied implies class
51 span at `P + 0x1000`". It holds if, and only if, the bottom of the free run is
exactly `P + 0x1000` at the time the targets are opened. That is what steps 2 to 4 manufacture (manufactured hole, pressure, blockers), but no line in the repository
measures it directly. Verify this first during a port, because everything else depends on it.

---

### 8. Transposition on our side

#### 8.1 What we already have

This is more advanced than expected. Our repository already contains the essence of the reasoning, as
constants and pure functions:

| Element | Where |
|---|---|
| Guard dose, distance formula, `isSafeDose`, `predictMarkerOffset` | [config.mjs](../src/core/config.mjs) |
| `cmd 5` guards with two paths of `0x301` | [setup.mjs](../src/core/steps/setup.mjs) |
| Native workers, gates, `WAIT`/`SIGNAL`/`SLEEP`/`TICK`/`SEND` | [orchestration.js](../src/core/wave/orchestration.js) |
| Raw threads via `svcCreateThread`, per-core affinity | [threads.js](../src/core/threads.js) |
| `cmd 1009` counter used per wave | [setup.mjs](../src/core/steps/setup.mjs) |
| Reservation group and group release | [reservation.js](../src/core/wave/reservation.js) |
| Memory channel after alias | [promotion.mjs](../src/core/steps/promotion.mjs) |

In other words, the two most expensive building blocks (native thread surgery and
allocator reasoning) already exist on our side.

#### 8.2 What is missing

| Missing piece | Why needed | Difficulty |
|---|---|---|
| Placement stage | manufacture a one-page run instead of suffering it | medium, mechanical |
| Entry census | refuse an unrecognized state instead of shooting into it | low |
| Class 2 synchronizer | the invariant that anchors P | low, it is arithmetic |
| Accounting gate in the worker | decide before the shot, not after | medium: requires native logic |
| Branchless cancellation | avoid the host round trip | low: a computed copy length |
| Run identity | check that P is indeed the run page | medium, it is the missing measurement |
| Signed header and address plan | replace the calibrated aim with a calculation | low, the fork code is portable |

#### 8.3 Proposed work order

1. **Measure before coding.** Instrument `cmd 1009` on our configuration, record the
   entry value, the cost of `cmd 200` and `cmd 2` on our roots, and check whether the
   four-chunk delta (`0xCC0`) is observable on our side. Without these three numbers, nothing
   is calibrated.
2. **Port the synchronizer invariant** as a pure function, with the enumeration test (0 to
   127 holes). This is console-free code, hence free to write and review.
3. **Build the accounting gate** in an existing wave, observation mode only: read
   the two `cmd 1009`, log the value, decide nothing. We measure the
   distribution before using it as a condition.
4. **Port the placement stage** with the entry census and refusal of unknown state,
   keeping the current `0x2340` aim as a safety net.
5. **Switch the aim** to the derived value (`0x340`) when measurement 3 confirms that
   the four chunks are indeed alive, and measurement 1 confirms the sizes.

#### 8.4 The risks, stated plainly

- **Our host is not theirs.** The entry constants depend on the host
  application and its use of the FS (SmileBASIC versus Civilization VII). Nothing guarantees that
  `0x368F40` or `0x3530` reproduce on our side. Everything is re-measurable with the same
  oracle, but it is console work, not desk work.
- **The fork's determinism is probabilistic in the weak sense.** It depends on a canonical entry
  state and refuses everything else. On a host that dirties the FS more, the
  refusal rate can become the main problem. The fork assumes: ten attempts with proven
  rollback are better than one attempt leaving an uncertain state.
- **The chain "page P then span above" remains to be proven** on our build. If it
  breaks, everything else falls, and we will have to either force the central heap, or
  return to an aim derived from the observed run.
- **Native logic is the real work.** The fork has a resident block VM with
  branches, which makes the gate and the seven-field sequences comfortable. We have
  linear frames. The branchless version of the gate is feasible, but the multi-field
  selection loop will require either a minimal VM or precompiled frames per case.

---

### 9. Appendix: fork constants

Extract from `engine/switch2/memory/probe-reserved-gap.cjs`, `stage2-placement.cjs`,
`stage2-target-saturation.cjs` and `stage2-reservation-plan.cjs`.

| Constant | Value | Role |
|---|---|---|
| `markerOffset` | `0x340` | position of the header in the path |
| `cacheReadSize` | `0x100000` | candidate validation read |
| `aliasOffset` | `0x1400000` | forged offset in the cache table |
| `fieldCopies` / `maxFieldSequence` | 1 / 7 | fields per wave and per transaction |
| `fieldCopyAttemptFactor` | 24 | max waves per field (`0x2000` ledger) |
| `PAGE_OBJECTS` | 128 | `0x20` chunks per page |
| `EXTENT_PRESSURE_OBJECTS` | 12800 | 100 pressure pages |
| `SYNCHRONIZER` | 383 objects, permanent 255 | group synchronizer |
| `TARGET_ADJACENT_SYNCHRONIZER` | 255 objects, permanent 127 | anchor of page P |
| `SYNCHRONIZER_LOW_WATER_BYTES` | `0x2FC0` | proof that no page is returned |
| `TARGETS` | 15 | full class 51 span |
| `PHASE_LIGHT` / `PHASE_HEAVY` | 4 / 35 (3 / 5 in BCAT) | phase conditioning |
| `pinAllocationBytes` | `0x3530` | cost of a `cmd 200` |
| `dataFilesystemAllocationBytes` | `0x1DA0` | cost of a `cmd 2` |
| `target roots` | 448 | cost of a domain root |
| `fragmentObjectsPerSpan` | 59 | class 13 objects per group |
| `manufacturedGapGroups` | 15 | pages of the manufactured hole |
| `gapBoundaryExtraObjects` | 28 (`tmp`) / 33 (`save`) | hole boundary |
| `reservationBlockerObjects` | 440 | anticipates span merging |
| `guardAccountingCharge` | `0xCC0` | 4 chunks of `0x330` |
| `releaseSettleDelayNs` | 8 ms | after release |
| `releaseLeadDelayNs` | 2 ms | before the guards |
| `triggerDelayNs` | 2 ms | before accounting |
| `memorySettlePolls` × interval | 100 × 20 ms | oracle stability |
| free entry `tmp` / `save` | `0x368F40` / `0x36FF60` | entry census |
| `BCAT_ALLOCATION_BYTES` | `0xE040` | known background allocation |
| `OUTCOME_BYTES` | 48 | one ledger line per wave |

And on our side, the numbers to compare:

| Constant | Value | File |
|---|---|---|
| `SLOT_SIZE` / pin | `0x800` / `0x1B30` (fork pin: 128 `cmd 400` objects = one page, `0x1000`; `0x1B30` is the cost of a `cmd 200`, PLACE-28) | [HOW_IT_WORKS.md](../HOW_IT_WORKS.md) |
| calibrated aim | `0x2340` | [HOW_IT_WORKS.md](../HOW_IT_WORKS.md) |
| reservation group | 59 × `0xD0` = `0x2FF0` | [reservation.js](../src/core/wave/reservation.js) |
| `PAYLOAD_BYTES` | `0x2800` | [HOW_IT_WORKS.md](../HOW_IT_WORKS.md) |
| observed run | 2, 3, or 4 pages | [BENCH-SHOT-PLAN.md](archives/BENCH-SHOT-PLAN.md) |

---

### 10. What the fork leaves open: `f`

The fork makes placement almost deterministic because it removes unknowns one by one,
but one remains that it does not handle: `f`, the number of free chunks left
by the previous wave in the class 51 head slab. It is the same `f` that
[`FLOOR-SWEEP.md`](FLOOR-SWEEP.md) handles: `a = f` sweep in the model (section 3.7), drain
in production.

**measured**, in the fork code: target saturation assumes a class 51 span
starting on a clean boundary. Phase conditioning (`light` then `heavy`)
recognizes only two entry states, `ordinary` and `stable-bcat`, distinguished by the `0xE040`
difference. The `probe-reserved-gap.cjs` comment is explicit: "Unknown
clean-entry populations stop before placement". An unrecognized state stops Stage 2, it
does not correct it.

**derived**: a partially free head slab (`f` from 1 to 7) is precisely an intermediate
state between two clean entries, and the fork has no lever whose result
is invariant on this count. Its strategy is therefore an `f = 0` obtained by saturating an entire
span, not coverage of `f`.

**on our side, as of 2026-12-06**: the complement is a drain, not another
saturation. [`src/core/steps/drain.mjs`](../src/core/steps/drain.mjs) consumes free
`0x600` arrays until it sees two new-slab steps, then stops there: the `f` slots of the
head slab are gone before the candidate opens. The first session saturates at the eighth
content storage (`cmif 0x328e02`), so the drain continues on a cloned root when the pool is global. This is the coverage of `f` that the fork lacks. The class 42 cousin
(drainers instead of arrays) is prototyped in
`examples/probe-solver-f.mjs`, host-only for now (solver branch file, `experiments/solanum-port-attempt`, absent from `main`).

Consequence for a port: take the fork grooming for the part "remove short extents and manufacture the page", and keep the drain for the part the fork refuses to cover. The two do not replace each other, they complement each other.
