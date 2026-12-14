# Design: force `f = 0` by held saturation of class 42

`DESIGN-SATURATION-F0` · 2026-12-12 · **refuted by measurement on 2026-12-11** (two sessions, six console runs).
The document stays here for the record: §4 describes a law that the counter cannot read, §3 a protocol that
handler hold time does not allow. See the verdict below before reading the rest.

Objective: make the class 42 free list **empty** when the guards allocate, for every input `f`
(0 to ~10 measured), instead of calibrating a predrain per boot. Constraint kept from the discussion:
[`PARKING-WAVE-ANALYSIS.md`](PARKING-WAVE-ANALYSIS.md) §6 and §10, `ALLOC-20`/`ALLOC-21`, `WAVE-35`/`WAVE-36`.

---

## 0. Measured verdict (2026-12-11): constructible, not practicable

Six runs over two sessions, one run per boot when the boot allowed it, with the native release role written and the
saturation loop in place. Three facts kill the protocol, and a fourth bounds what remains possible.

| §6 prediction | Result | Proof |
|---|---|---|
| 1. the carve is visible at short `f+1` (`delta ≈ -0x3000`) | **no**, no carve in 5 launches | `delta` remain within `±0xd0` |
| a served short charges `-0x330` to the counter | **no**: taking a chunk is invisible | [ALLOC-82](findings/allocator.md) |
| the saturators hold through the loop | **no**: handler ~2 ms, loop 4 ms | [WAVE-38](findings/wave.md) |
| 2. the sequential loop empties the list | **no**: each chunk is returned before the next launch | same |
| the batched release costs too much | **false**: 1.6 ms | [WAVE-39](findings/wave.md) |

**The chain that remains true.** The native release (128 `CloseObject`, three workers, prepared request table) returns
the page in 1.6 ms and works 3 times out of 3 ([WAVE-39](findings/wave.md)). The refusal protocol (blanked path,
release, guards, join) runs without crash or orphan thread, recovery `drift=0`. These are reusable assets.

**The chain that does not.** Saturating by renames assumes two things of which neither is true: that taking a
chunk is readable ([ALLOC-82](findings/allocator.md)) and that a handler holds longer than the loop that
launches it ([WAVE-38](findings/wave.md)). The intermediate state "drain, read, drain" is closed. Only the
fully simultaneous wave remains, whose margin is 0.2 to 0.4 ms on a hold that varies from 11.9 to 25 ms from one boot to
another, a margin, not a hypothesis.

**U3 and U4 of §5 are therefore settled**: U4 (the release) was overestimated, it is resolved; U3 (the parking
duration) was underestimated, it is decisive.

---

## 1. The only possible holder

`ALLOC-21`: no IPC command retains a class 42 chunk. The only handlers that allocate them are the
**path normalizers of a rename** (`0x301`, two copies), and they return them on completion. A JS `sendIPC`
blocks until the response: its chunks are transient (`topUpClass42`). Therefore:

> a class 42 chunk remains held only by a **rename still in flight in the service**, that is, a native worker
> whose `send` has not returned.

That is the basic building block of any saturation. It already exists: the drainers.

Two forms, two exact counts:

| form | source 0x301 | destination | class 42 chunks held |
|---|---|---|---|
| long drainer | yes | 0x301 | **2** |
| short drainer | yes | < 0x2FF (class 41) | **1** |

---

## 2. The roles of the saturating wave

| role | sends | gate | what it holds / does |
|---|---|---|---|
| `commit` | 56 one-byte `cmd 3` writes, then `cmd 10` | `GATE_COMMIT_RELEASE` | the save mutex; it holds the handlers of the saturators and the guards |
| `saturator i` | `cmd 5`, source 0x301, short destination | `GATE_SATURATE_i` | 1 class 42 chunk each (short form) |
| `release` | closing of the block (128 handles, or the reservation group) | none (host) | returns page P to the central heap |
| `guard 0/1` | `cmd 5`, two 0x301 paths | `GATE_GROUP_RELEASED` | 2 chunks each: P0..P3 |
| `trigger` | 7 header installations + 2 counter reads | `GATE_GROUP_RELEASED`, `FIRE_GATE` | P4 (the scratch), then the copy |

The host (JS) drives the gates, launches the saturators one by one, reads the counter between two launches, performs the
release, then frees the guards.

---

## 3. The host sequence

```text
arm: commit, guards, trigger, and the saturator frames (max count)
open GATE_COMMIT_RELEASE ; wait for commit launched
saturation loop (short form):
    i = 0
    while i < MAX_SATURATORS:
        open GATE_SATURATE_i ; wait for launched_i
        delta = sampleFree() - previous
        if delta <= -0x2000 :            // a PAGE was just carved
            carves = i ; break
        i++
    if no page carved: refuse the shot (unknown state)
    // the carved page: the short that caused it took 1 chunk, 4 remain
    launch 4 more shorts (next GATE_SATURATE)
    // free list empty, all chunks held by in-flight renames
release: close the block (P returned to the central heap)
open GATE_GROUP_RELEASED ; wait for the 2 guards launched
fire FIRE_GATE ; the trigger copies
```

The counter is read by `sampleFree` (the arena free counter), not by `cmd 1009`: on our build, the
class counters do not see a rename's chunks (probe of 2026-12-06, taken up in
[`NS2JB-DETERMINISTIC-ANALYSIS.md`](NS2JB-DETERMINISTIC-ANALYSIS.md) §5.3).

---

## 4. Why we reach `f = 0` whatever `f` is

Each short takes **exactly one** chunk from the free list. As long as the list is not empty, the allocation comes from a
page already assigned to the class: **the heap free counter does not move** (delta 0, invisible). When the list is
empty, the next allocation **carves a page**: the central heap loses 0x3000, that is the only visible event.

```text
input f   shorts that take        short that carves   filler shorts   final state
   0      -                      1                   4               empty
   1      s1 (1)                 s2                  4               empty
   2      s1,s2 (2)              s3                  4               empty
   5      s1..s5 (5)             s6                  4               empty
   k      k                      k+1                 4               empty (k+5 shorts)
```

After the short that carves, the new page has 5 chunks: it took 1, **4** remain. The next 4 shorts
take them one by one (delta 0 each). The terminal state is the same for every `f`:

```text
class 42 free list  : 0 free chunk
held in flight      : the f input chunks + the 5 chunks of the carved page
page P              : returned by the release, most recent page
guards              : the list is empty -> carve a page -> P ; P0..P3
trigger             : P4
```

The number of saturators depends on `f` (`f + 5`), **the state does not**: that is the invariant we are looking for, and that is what the
fork refuses to cover (it rejects unknown input populations).

### Why shorts and not longs

Longs hold 2 chunks and would divide the count by two, but they create an ambiguity at the carve: a long that
finds 1 free chunk takes the first from the list and carves for the second (the page keeps 4 free), or finds the
list empty and takes both from the page (the page keeps 3). The host cannot distinguish the two cases, because the
chunks are not visible to the counter. Shorts remove the ambiguity: each short = 1 chunk, the carve is
always caused by a short that takes 1, the page always keeps 4.

---

## 5. Technical constraints

### Resolved / already measured

| constraint | state |
|---|---|
| a rename holds 2 (long) or 1 (short) class 42 chunk | measured, `planDrainComposition`, `DRAIN_CHUNKS_PER_LONG/SHORT` |
| handlers hold behind the commit | measured, `WAVE-35`/`WAVE-36` (doneUs 4.5-6.1 ms, then 2.5-3.3 ms after the commit under gate) |
| the release returns P and the kick materializes it | measured, `ADAPTIVE_RELEASE_KICK`, `RELEASE_APPLY_JUMP_BYTES=0xD00` |
| a class's chunks are invisible to the heap free counter | derived from the model + `WAVE-35` (chunk charges are not page deltas) |

### Design obstacles and their outcome

| # | constraint | why it is blocking |
|---|---|---|
| U1 | **worker budget** | the short form costs `f + 5` saturators (up to 15 for `f=10`), plus 2 guards, the commit, the trigger, the release. Each worker = one frame + a 64 KiB stack; the domain table and `SESSION_CEILING=20` limit the held clones. The long/short mix reduces the count but reintroduces the carve ambiguity. |
| U2 | **counter visibility** | only page carves are visible (`-0x3000`); chunks are not, and `cmd 1009` is blind on our build. Saturation therefore cannot verify "empty list" directly: it relies on the carve + the known count (4), and on the fact that no foreign allocation interposes. The game's background noise can produce a false carve. |
| U3 | **parking duration** | the saturators must stay held from the first launch until the guards, across `f+5` launches + reads + the release (128 closes). The commit burst is ~10-16 ms; the margin is not measured for this sequence. |
| U4 | **release primitive** | **resolved by WAVE-39** (native batched release, 1.6 ms, 128 CloseObject on three workers). |
| U5 | **P identity without extent pressure** | the list is empty, P returned, the guards carve *a* page; nothing guarantees it is P if the central heap has other free pages lower. The fork obtains it by pressure (100 pages) + 440 blockers. Our kick only materializes the block's page. |
| U6 | **foreign class 42 allocations** | the game/FS can allocate class 42 during the loop. The fork has a stability oracle (`cmd 1009`, two identical reads) and refuses otherwise. Our equivalent is `sampleFree`, coarser. |
| U7 | **saturator launch/join** | a worker whose `send` is parked cannot be joined: the saturators must be pre-armed with dedicated frames/stack, not relaunched. The memory cost and the console's actual thread count are not established. |
| U8 | **trigger copy window** | even once `f=0` is forced, the trigger copy shares the save mutex with the guards (`WAVE-36`). Parking the 4 chunks remains a race; saturation does not remove it. |

---

## 6. Falsifiable predictions of the first test

1. the carve is visible at short `f+1` (`delta ≈ -0x3000`), whatever the boot;
2. after the 4 filler shorts, the guards' charge reads **page** (`0x1680`-`0x1c10`), not `chunks`;
3. if no carve appears within `MAX_SATURATORS`, the state is unknown: the shot must be refused, not attempted;
4. if the charge remains `chunks` with a carve observed and the 4 shorts passed, then it is U3/U5 (the release or
   P identity), not saturation.
