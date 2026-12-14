# Shot model: the three conditions for a successful alias

> **Banner 2026-12-14: three-condition model outdated on two premises.** The 6-open fill does NOT empty class 42 (no open retains a class 42 chunk, ALLOC-21; the mini never empties the cache, ALLOC-53); the production aim is not `0x2340` but `0x670` with burst ladder (config, PLACE-45/46); the "buddy order" question is answered: best-fit on exact page bins (ALLOC-68/PLACE-33); two conditions are added: no burst after a hit (PLACE-45) and the sweep climb requires a complete copy plus a full-dose wave (PLACE-46).

What must be true for the path-buffer overflow to rewrite a cache descriptor.
This document is the dependency tree; the arithmetic lives in
[`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md) and
[`FLOOR-SWEEP.md`](FLOOR-SWEEP.md). The findings that back each claim are cited
inline.

---

## The shot in one sentence

The trigger's path normalizer allocates a scratch buffer (class 42, `0x330`) at
address **S**. The overflow writes 18 bytes at **S − aim**. The victim's
descriptor array (class 51, `0x600`) sits at address **V**. The alias happens
iff the write lands on the array:

```
S − V = aim         (the mother condition)
```

Three sub-conditions must hold simultaneously for this equation to be satisfied.
If any one fails, `readback=original`, or worse.

---

## Condition A: V is at a known address

The victim's descriptor array is a class-51 slab carved from the page heap
during the hunt. Its address V depends on:

```
V known
├── The front lands at a predictable page
│   ├── The hold ate the class-51 lake down to the keep level
│   │   └── holdKeepBytes = max(doseKeep, roomFloor)
│   │       dose: EARLY_HOLD_DOSE_LIGHTS × LIGHT_BYTES (geometry-sized)
│   │       room: enough lights left for the hunt window
│   ├── Priming churned the bins (ALLOC-79: rate ×2.5, not index)
│   │   └── 180 lights opened then closed through the teardown path
│   └── The buddy allocator gave 3 contiguous pages HERE
│       └── Determined by the buddy's freelist order  ← OPEN QUESTION
│           (gap + pressure prepare the space, but which block
│            the buddy picks is an allocator-internal decision)
│
├── The victim recycled into chunk 0 of that slab
│   ├── The boundary was closed → its chunk returned to LIFO head
│   ├── The heavy open (cmd 200) took the LIFO head = chunk 0
│   │   └── Gate: 0 < recycle delta < 0x2000
│   ├── No dust landed on the LIFO head during the handoff
│   │   └── VICTIM_HANDOFF_SETTLE_MS = 600 (dust cover)
│   └── Anchors kept the span alive through the boundary close
│       └── EARLY_ANCHOR_EXTRAS = 2
│
└── chunk 0 of the slab = V  (by construction: a fresh carve
    starts its cursor at chunk 0)
```

**What we control:** hold level, priming, gap/pressure geometry, dust cover,
anchor count.

**What we do NOT control:** which 3-page block the buddy allocator picks for
the slab carve. This is the **adjacency** between the victim's slab and the
page P that the scratch will land in.

---

## Condition B: S is at a known address

The scratch buffer is allocated when fsp-srv normalizes the trigger's path.
Its address S depends on:

```
S known
├── The scratch must land in PAGE P
│   ├── P is at the head of the buddy's page freelist
│   │   ├── Release returned P and nothing else
│   │   │   └── Only P's slab was closed (127 children + permanent)
│   │   │       Not the fine burst, not the parking pages (WAVE-23)
│   │   ├── Kick materialized the deferred page (ALLOC-14)
│   │   │   └── openBurst(1) + close → page becomes physically free
│   │   └── No other page was freed between release and trigger
│   │       └── churn ≤ 0x800, clones ≤ 0x800
│   │
│   └── The class-42 freelist is EMPTY before the trigger
│       → forces a slab carve from the page heap → takes P
│       ├── The fill (6 file opens) consumed the residual stock  (false: ALLOC-21, ALLOC-53, see banner)
│       └── The guards consumed their c chunks from the same slab
│           └── c = 4 for aim 0x340 (FLOOR-SWEEP)
│
└── S is at chunk c in P's slab
    └── The trigger is the (c+1)th allocation = chunk index c
        (chunks 0..c-1 held by the guards)
```

**What we control:** release composition, kick, fill count, guard count, commit
timing (the window in which guards must arrive).

**What we do NOT control:** whether another allocation sneaks in between
release and trigger (the commit + timing window manages this race, but it's
probabilistic).

---

## Condition C: aim matches the actual distance

```
aim = V − S = N·0x1000 − c·0x330

where:
  N = number of pages between V's slab base and P's slab base
  c = guard chunks consumed before the scratch in P's slab
```

For the solver: `aim = 0x340`, requiring `N = 1, c = 4`.
For production: `aim = 0x2340`, requiring `N = 3, c = 4`. *(obsolete: see banner, `0x670` with burst ladder, PLACE-45/46)*

**N is the critical unknown.** It depends on the buddy allocator's internal
freelist ordering. If the buddy gives the victim's slab at page X and P at
page X − 0x1000, then N = 1 and aim 0x340 works. If the buddy gives P at
page X − 0x3000, then N = 3 and aim 0x2340 works. Any other N = miss.

**c is controlled** by the guard count and the fill. c = 4 is the only value
that works with a 1-page slab (5 chunks per slab, 4 guards + 1 scratch).

---

## The dependency tree (visual summary)

```
              S − V = aim
             ╱      │      ╲
            V       S      aim
           ╱ ╲     ╱ ╲       │
       front  recycle  P  class-42   N·0x1000 − c·0x330
        │       │      │   empty        │          │
       hold   LIFO  release  fill       N          c
        │       │      │      │         │          │
      lake    dust   P only  guards   BUDDY      guards
        │    cover     │      │      ORDER        (=4)
     priming   │     kick   commit    ???
               │             │
            anchors       timing
                          window
```

The entire right side (S, aim, c) is well-understood and controlled.
The entire left side (V) is well-understood and controlled EXCEPT for one
thing: which page the buddy allocator assigns to the victim's slab carve,
which determines N.

---

## The open question: buddy order

Everything converges on one unknown: **the buddy allocator's freelist ordering
determines N, which determines whether aim hits or misses.**

Evidence that N is not what we expect:

- PLACE-24: 4 shots with geometry=proven, all readback=original. The page
  above P is not the victim's slab.
- WAVE-29: 10 shots at correct dose, all original. Dose is necessary but
  not sufficient.
- WAVE-32: 44 waves fired on 2026-12-11, 0 aliases. The chain works up to
  the shot; the shot misses.

The falsifiable test (PLACE-29): invert groups/pressure ordering to change
which block the buddy picks. **Not yet executed.**

The definitive approach: **reverse-engineer the buddy allocator** in fsp-srv
to understand its freelist ordering. The allocator's global lock is at
`DAT_7100fd2b90` (ALLOC-08/13). The slab carve path is in the decompiled
source (RE notes, outside the repository). Reading the buddy's block-selection logic
would tell us:

1. Is the freelist LIFO, FIFO, address-ordered, or size-ordered?
2. After the gap/pressure/release sequence, which 3-page block does the
   buddy hand out for the next slab carve?
3. Can we predict or control N by shaping the gap/pressure differently?

This is the path forward: not more timing tuning, but understanding the
allocator's page-selection policy.

---

## References

- [`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md): the `d` formula,
  `k=0 c=4` proof, the three hypotheses for chunk holders.
- [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md): aim `0x340` as the absolute floor,
  dose sweep, `T_hit = f + 5(N-1) + 4`.
- [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md): slab
  structure, class sizes, allocator internals from RE.
- `llm/findings/placement.md`: PLACE-24 (4 proven misses), PLACE-29
  (invert test).
- `llm/findings/wave.md`: WAVE-29 (dose necessary not sufficient),
  WAVE-32 (0/44 aliases).
