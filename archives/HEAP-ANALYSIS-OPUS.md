# Heap grooming analysis: Opus

Analysis of the last 5 runs (2026-11-30, 22:47 to 23:21) to identify the
sources of placement instability and propose leads toward a deterministic
heap solver.

Sources: `logs/20261130-214744-910Z.log` to `logs/20261130-222110-237Z.log`,
`HOW_IT_WORKS.md`, `llm/HEAP-ADAPTIVITY.md`, `llm/DETERMINISTIC_SETUP.md`,
`src/core/config.mjs`, `src/core/steps/groom.mjs`.

---

## Summary table of the 5 runs

| # | Log | Config | c5 baseline | starting state | Attempts | Outcome |
|---|---|---|---|---|---|---|
| 1 | `214744` | floors ref (0x2600/0x2810), no groom | `0x3a8470` | `0x2c000` | 3 × 0/7 (pre-release) | **TOTAL FAILURE** |
| 2 | `214940` | floors ref (0x2600/0x2810), no groom | `0x3a15c0` | `0x14000` | 3 × 0/7 (pre-release) | **TOTAL FAILURE** |
| 3 | `215241` | low floors (0x600/0x600), no groom, alias bench | `0x3a8470` | `0x1c000` | 1 original, 2 aliased | **66% alias** |
| 4 | `215613` | low floors (0x600/0x600), no groom, full run | `0x3a8470` | `0x2c000` | 1 aliased → PID 1 | **SUCCESS 1st attempt** |
| 5 | `221819` | low floors (0x600/0x600), groom K=142, full run | `0x3a15c0` | `0xb8000` | 1 aliased → PID 1 | **SUCCESS 1st attempt** |
| 6 | `222110` | low floors (0x600/0x600), groom K=142, full run | `0x3a8470` | `0x17c000` | 1 path-mismatch, 1 aliased+0 candidates, 2 original → stop | **FAILURE** |

---

## The three independent problems

### Problem A: the `pre-release` gate with the reference thresholds (resolved)

The measured churn (`pre`) is systematically `0x690` or `0x700` across the 5 runs.
The `counter5` delta between `pre-release` and `after-release` is always
about 1680 bytes.

- Reference threshold `0x2600` (9,728): 100% rejection, 60 copy waves
  failed on the first 2 runs, zero accepted.
- Low threshold `0x600` (1,536): 100% immediate acceptance (1 wave per step),
  7/7 on every attempt.

The reference threshold had been calibrated on runs where churn reached
`0x4690`. Here churn is always at `0x690`: the gate does not measure whether
the write will land, it only measures whether the group of 59 freed enough
pages in the `counter5` pool. Lowering the threshold does not make the copy less
reliable, the waves were rejected for nothing.

The gate compares `held[5] - pre[5]`, a `counter5` delta during the window.
The group of 59 objects of `0xD0` lives in the `counter5` pool, not in the
content cache. When the heap is cold (few prior allocations), freeing
the group moves only about `0x690` bytes in that counter. The
runs with `0x4690` churn probably had a hotter heap state where
slabs were fragmented.

Conclusion: the low threshold `0x600` is the right choice. The reference thresholds are
a dead gate that rejects working waves.

### Problem B: placement, `readback=original` (the central problem)

| Run | Attempt | 7/7 copied? | Readback | Discovery |
|---|---|---|---|---|
| `215241` | 1 | yes | **original** | - |
| `215241` | 2 | yes | aliased | - |
| `215241` | 3 | yes | aliased | - |
| `215613` | 1 | yes | aliased | yes → PID 1 |
| `222110` | 2 | yes | aliased | 0 candidates |
| `222110` | 3 | yes | **original** | - |
| `222110` | 4 | yes | **original** | - |

The 7 copy steps pass, the 18 prefix bytes are sent by the
race, timing is good, but the bytes do not land on the expected
descriptor. The readback at `ALIAS_OFFSET` reads the original file bytes, not
the aliased prefix.

The cache descriptor array has 10 slots of `0x90`, indexed by
`(offset >> 14) % 10`. The current readback reads only slot 0
(`ALIAS_OFFSET`). If the 18 bytes land on a slot k ≠ 0, the readback
misses them. The prefix may be there, just not in the right place.

The distance `d` between the overflow buffer (`0x301` bytes) and the descriptor
array depends on two independent free lists:

- The buffer is in the size class `~0x330`.
- The array is in the size class `~0x5A0`.

The groom controls the array position (by draining the `0x5A0` free list) but
not the buffer position (class `0x330`). Placement remains non-deterministic even
with the groom: we control only one half of the equation.

### Problem C: the canary path-mismatch with the groom (new)

Run `222110`, attempt 1: the 10 copy waves of step 1/7 are all
rejected with `changed=canary`. The canary flipped during the copy waves,
which should not happen (only warmup/positive waves normally cause the
flip).

- Without groom (runs 3, 4): `changed=-` on all copy waves, the
  canary never moves.
- With groom (run 6, attempt 1): `changed=canary` on the 10 waves, the
  canary flips on every copy.
- With groom (run 6, attempt 2): `changed=-`, the canary no longer moves.

The groom read 142 cache blocks in the content, which probably loaded
path cache entries. When the copy then runs the race, the path cache is in a different state, and the overflow spills
onto the canary path instead of just the descriptor. It is a side effect
of the groom that did not exist without it.

---

## Creative leads for a heap solver

### Lead 1 (immediate impact): multi-bucket readback

The most profitable lead. HEAP-ADAPTIVITY.md already identifies it without
implementing it.

Instead of reading 16 bytes at `ALIAS_OFFSET`, read 16 bytes at
`ALIAS_OFFSET + k × 0x4000` for k = 0..9. One of the 10 slots may contain
the prefix. If slot `k` matches, use
`ALIAS_OFFSET + k × 0x4000` as the read offset for discovery.

Why this changes everything: if placement "misses" 50% of the time but in
that 50% half lands on another slot, the multi-bucket readback
turns a 50% rate into 75%. If the 10 slots cover all cases, we
may climb to 90%+.

Cost: 10 reads of 16 bytes, nothing in time, nothing in waves.

Bonus: even when slot k ≠ 0, we know `d = g - 0x90k`, which gives a
direct measurement of the buffer-array distance for that boot. This data feeds the
solver.

### Lead 2 (creative): drain the buffer class, not just the array

The current groom drains class `0x5A0` (the descriptor array) via cache
reads. But the overflow buffer is in class `~0x330`. Draining
both classes would make both allocations predictable.

How to drain class `0x330`: the `0x301` buffer is allocated by
`GetEntryType` for long paths. Sending N `GetEntryType` requests with
different long paths (all ending in nonexistent names) would force N
allocations of `~0x330`, each taken from the free list. The replies free
the buffers, but between request and reply, the buffer is held.

The catch: these buffers are transient (allocated and freed in the same call).
They cannot be "pinned" like cache entries. But the free list can still be
drained: if we send N concurrent requests (via the existing workers), N buffers
are allocated at the same time. The N buffers consume the first N chunks of the free list,
and the N+1th allocation (the real copy) comes
from a fresh slab, at a predictable address.

This is G7 of HEAP-ADAPTIVITY.md: "If the free list is LIFO of depth one,
the buffer always takes back the last freed chunk, so its address is stable
per boot."

### Lead 3 (architectural): separate grooming from placement

The current groom is fire-and-forget: we fill K blocks, invalidate, hope. The
fundamental problem is that the groom does not measure its effect on
placement.

Idea: an adaptive groom that works like a closed-loop controller:

1. Do the groom with K₀ = 0 blocks (no groom).
2. Install the alias (7 waves).
3. Do the multi-bucket readback (10 slots).
4. If a slot matches → success, record the k found.
5. If no slot matches → invalidate, increment K, restart from 1.

The optimal K is discovered empirically in 1 to 3 attempts. Each attempt
costs only 7 waves + 10 reads (a few seconds), not a full cycle
of 15 waves + cleanup.

The advantage: the groom is driven by the result, not by a fixed parameter. On
a boot where K=0 works (run 4: success without groom), it wastes no wave.
On a boot where K=142 is needed, it converges in a few iterations.

### Lead 4 (speculative): two-level grooming

Instead of draining 142 blocks of the same size:

- Level 1: drain the free list of class `0x5A0` (the array), on the order of
  10-20 simultaneous storage opens.
- Level 2: drain the free list of class `~0x330` (the buffer), via
  concurrent GetEntryType requests.

If both drains execute before the candidate opens, the first
allocation of each class after the drain comes from a fresh slab. Since
fresh slabs are allocated sequentially by the parent allocator, the distance `d`
between the two allocations is predictable from the slab geometry.

This is the "short horizon model" of HEAP-ADAPTIVITY.md: "drain the classes
concerned so that each allocation comes from a fresh slab, then compute the
addresses of the fresh slabs from the page geometry. History disappears, the model becomes short."

### Lead 5 (simple): diagnose before grooming

Before touching grooming, a simple experiment would answer the
fundamental question: when the readback says `original`, is the prefix on
another slot, or did it land nowhere?

Temporarily modify the readback to read the 10 slots, and log the
content of each. If a slot contains the prefix, the problem is solved by
lead 1. If no slot contains the prefix, the problem is deeper
(the write never reached the descriptor array at all).

Cost: zero extra wave, 9 more reads of 16 bytes at readback time. Settles between "placement misses the address" and "placement misses the whole object".

---

## Prioritized summary

| Priority | Lead | Cost | Expected impact |
|---|---|---|---|
| P0 | Multi-bucket readback (lead 5 as diagnosis, lead 1 in production) | 9 reads of 16 bytes | Turns `original` into `aliased`, measures `d` for each boot |
| P1 | Low thresholds confirmed (0x600/0x600) | Already done | Eliminates 100% of `pre-release` rejections |
| P2 | Adaptive groom (lead 3) | A few attempts of 7 waves | Finds the right K without over-grooming |
| P3 | Dual-class drain (lead 4) | Research + implementation | Makes `d` computable if the free lists are short |
| P4 | Drain of the 0x330 buffer (lead 2) | Experimental | Controls the second half of the equation |

The key: the multi-slot diagnosis (P0) is almost free and settles between two
fundamentally different hypotheses. As long as we do not know whether the prefix
lands "in the wrong place in the array" or "not in the array at all", we
cannot choose intelligently between leads 2-4.

---

## Additional observations on the K=142 groom

The groom log shows an interesting pattern:

```
GROOM: blocks=142/142 · fill c3=0x154000→0x140000 · invalidate c3=0x140000→0x154000
```

- The fill consumes `0x14000` of counter3 (5 slab pages for 142 blocks, or
  about 28 blocks per slab page).
- Invalidation restores exactly the same `0x14000`: it is a wash in terms
  of counter3.
- `counter5` does not move at all during the groom (`0x3a17b0 → 0x3a17b0`): the
  cache blocks are in a pool separate from counter5.

The groom therefore does not degrade the cumulative state (counter3 returns to the same level),
but it restructures the free list of class `0x5A0`: the 142 entries are
now at the head of the free list in LIFO order. The candidate opened next
takes the most recently freed entry.

The fact that the groom is neutral on counter3 but introduces problem C
(canary path-mismatch) suggests that its side effect on the path cache is
more important than its primary effect on the descriptor free list.
