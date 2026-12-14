# The alias miss: analysis, unknowns and runtime coverage

> **Archived 2026-12-14.** Thesis "placement is the wall" superseded: WAVE-32 shows that the
> single-shot config f=0 cannot shoot straight, and ALIAS-46 (commit caac26f) shows the full
> chain that passes once the burst is held; the validated core "the miss is upstream of the
> dose" lives in WAVE-29.

`MISS-RUNTIME-01` · 2026-12-11 · static analysis and review of the day's logs. No console run
was launched for this document. It replaces no fact in [`findings/`](../FINDINGS.md): it
assembles them to answer a single question: **why the copy never aliases, and what can be
covered at runtime**.

Sources: 92 attempts from the 67 logs `20261211-*`, the full corpus `logs/2026*.log` for the
aim histogram, and the facts `WAVE-29/30/32`, `ALLOC-72/75/81`, `ALIAS-41/42/43`,
`PLACE-24/26/28/29`, plus [`FORK-GEOMETRY-COMPARISON.md`](../FORK-GEOMETRY-COMPARISON.md)
and [`SOLVER-GUIDELINES.md`](../SOLVER-GUIDELINES.md).

---

## 0. The answer

The copy fails for **three reasons**, and they do not explain one another:

1. **Placement is the established wall.** On 2026-12-10, three attempts gathered all visible
   premises (`apply=0xfa0`, `churn=0x0`, `clones=0x20`, `parked=2/2`, warm dose `n=9`) and
   all returned `original` (`PLACE-24`, `WAVE-29`). The `0x340` aim was correct there: `c=4`,
   page P was the right one. What was missing is the page above P: the victim's slab is not
   there. The `geometry=proven` verdict reads only P and the guards; it never reads the
   victim array's address.
2. **Today's first attempt no longer tests anything.** The code can mark `geometry=proven`
   only on the run's first attempt (`firstAttempt: step === 0` in `judgeAdjacency`), and
   `WAVE-30` measured that this first attempt is **cold**: `n = f+7`, two chunks fewer than
   the dose the `0x340` aim assumes. The day's 17 proven attempts are all in this case
   (`n≈7`, none at `n=9`). Their `original` therefore says nothing about placement: the aim
   is too high by `0x660` if the `c=2` reading is right. The warm attempts are `unread:release`.
   **The two useful conditions (warm dose and readable release) do not occur together in
   the current sweep.**
3. **The victim's array is one of the victim's four allocations, and recycling does not
   choose which one.** A `cmd 200` takes four `0x5A0` arrays (`ALLOC-15`, `ALLOC-49`,
   `EXPERIENCE-FRACTION-RENDUE` §"a returned chunk"). Recycling closes the *boundary* (a
   `cmd 2`, four arrays as well) and reopens the victim on the LIFO head. The release order
   of the four arrays is unknown, so the data array (the only one the readback consults)
   may land at chunk 1, 2 or 3, not at chunk 0. The `0x340` aim then sees nothing.

The following table summarizes the experimental state. **The hardest fact in the corpus**: the
`0x340` aim appears in 148 logs and 595 readback lines, without **a single** `aliased`; the
`0x2340` aim appears in 163 logs, of which 112 contain at least one `aliased`.

```text
                        readable release (1st attempt)    unreadable release (2nd+ attempts)
cold dose (n=f+7)       17 attempts (today) · 0           never observed
                        alias, the aim is wrong (c=2)
warm dose (n=f+9)       3 on 12-10 (14:25/14:26/14:56)    10+ attempts · 0 alias (WAVE-30)
                        + 6 first attempts at n=9        the release is not proven
                        · 0 alias: PLACEMENT IS WRONG

The "warm dose + readable release" cell is populated and misses: it is this cell that
condemns placement, not the aim nor the dose. The cold cell misses for another reason:
the aim does not match the c of the cold shot.
```

---

## 1. The chain as it runs

### 1.1 The pipeline

```mermaid
graph TB
    H["Hold under the keep<br/>eats the lake"] --> G["Gap + pressure + 20 0xD0 groups<br/>6 pages + 33 objects, closed"]
    G --> F["Fence 33 objects<br/>takes the bottom page"]
    F --> P["Carve page P<br/>128 cmd 400 objects"]
    P --> R["Retire 127 temporary<br/>keeps the permanent"]
    R --> FI["Fill 127 children<br/>P full"]
    FI --> PR["Prime 180 lights<br/>opened then closed"]
    PR --> W["Window: class 51 front<br/>boundary recycling"]
    W --> SF["Span fill 8 candidates<br/>cmd 200"]
    SF --> PIN["Pin class 2<br/>128 objects"]
    PIN --> REL["Wave release: closes P<br/>apply + kick"]
    REL --> GV["Guards 2 renames<br/>commit 56 writes"]
    GV --> TR["Trigger: 7 copies<br/>aim 0x340"]
    TR --> RB["Readback 8 storages<br/>offset 0x1400000"]
```

### 1.2 The four pages we confuse

All the difficulty lies in one word: "P". The code, the logs and the findings name four of
them, and **no instrument proves they are the same**:

| name | what it is | what proves it | what does not prove it |
|---|---|---|---|
| **P1** | the page the 128-object `cmd 400` burst carves | `Carving page P: settled=0x1000 exact` | a 0x1000 delta does not distinguish "new page" from "128 chunks taken from a partial slab" (`PLACE-26`) |
| **P2** | the page `apply` returns to the buddy | `release=0xfa0 apply=0xfa0` | 0xFA0 is one page minus the burst chunks; it does not say *which* one |
| **P3** | the page the guards carve | `dose=page` + `parked=2/2` + `release` in band | the `0xF00..0x1D00` band accepts one page *or* seven to ten chunks (`ALLOC-72`) |
| **P4** | the page under the victim array's slab | nothing | nothing, never read |

The `geometry=proven` verdict checks `P2 ≈ P3` (release, churn, clones, dose, parking). It
checks **neither P1 = P2**, **nor P4 = P3 + 0x1000**. This is exactly what
`COMPARAISON-GEOMETRIE-FORK` says: "the three openings satisfy the five premises and still
miss; the link the gate does not cover is that the victim's slab is the page just above".

### 1.3 The aim equation

`d = N·0x1000 + k·0x600 − c·0x330` (`HEAP-PLACEMENT-MODEL`, `SOLVER-GUIDELINES`).

| symbol | meaning | value targeted by `0x340` | what the corpus measured |
|---|---|---|---|
| `N` | free pages between the scratch page and the array slab | 1 | 3 in the 112 hits at `0x2340`; never 1 |
| `k` | chunk of the array in its slab | 0 | 0 in historical hits (direct open) |
| `c` | live class 42 chunks before the trigger scratch | 4 | 2 on the first attempt (`WAVE-30`) |
| `p` | path copy slabs (`0x353` → class 43, 3 pages) that take the bottom of the run | 0 | 0 observed, never proven |

```text
   P+0x000  ┌──────────┐
            │ fence    │  bottom page, 33 held objects
   P+0x1000 │ P        │  guards take c ∈ {2,3,4} chunks there
            ├──────────┤
            │ run      │  N free pages: the array slab must be above
            ├──────────┤
   A        │ array    │  k = 0..7 ; the copy must write here
            └──────────┘

   hit   : d = A − B = N·0x1000 + k·0x600 − c·0x330 = aim
   0x340 : N=1 k=0 c=4      (the solver target, never produced with c=4)
   0x9A0 : N=1 k=0 c=2      (the cold shot, if the slab is indeed above P)
   0x2340: N=3 k=0 c=4      (the production geometry, 112 logs)
```

### 1.4 The constraint that closes half the space

The trigger sends a path of length `aim + 0x13`. A descriptor length beyond `0x1000` is
refused by the transport (`0xCE01` on all seven sends, measured on 2026-12-10). So
**`aim ≤ 0xFED`**. The reachable aims that remain aligned on chunks (`0x330`) and on arrays
(`0x600`) are:

```text
0x340  (c=4, k=0)   0x670  (c=3, k=0)   0x940  (c=4, k=1)
0x9A0  (c=2, k=0)   0xCD0  (c=1, k=0)   0xF40  (c=4, k=2)
```

`0x1540` (c=4, k=3) exceeds `0xFED`: **if the victim's data array falls at chunk 3, no shot
can reach it on this build.** This is a first-order constraint, not a detail.

---

## 2. What the day's logs say

### 2.1 The tally

92 `Sweeping f=` lines in the 67 logs of 2026-12-11 (43 logs carry at least one attempt):

| verdict | attempts | reading |
|---|---:|---|
| `readback=original` | **92** | no alias |
| `geometry=proven` | 17 | release + dose + parking green |
| `refused:parking` | 18 | the guards completed too early |
| `refused:dose` | 7 | no page in the window |
| `refused:churn` | 1 | the close moved |
| `unread:release` | 49 | attempts 2+: the predecessor's page |

49 runs place a victim, 46 read the victim before the wave. **All readbacks return
`original`.**

The loads of the 17 proven attempts:

| load | count | `n` according to `n = (charge + 0xA0)/0x330` | reading |
|---|---:|---:|---|
| `0x1610` | 12 | 7.1 | cold (`WAVE-30`) |
| `0x1680` | 4 | 7.3 | cold + jitter |
| `0xFB0` | 1 | 5.0 | below the band |

**None of the 17 reads `0x1C10` (`n = 9`), the warm dose.** `WAVE-30` measures the first
attempt cold 9 times out of 14 (and 5 times warm); today it is cold 17 times out of 17.
The verdict can only prove the first attempt. The working reading is therefore:
`firstAttempt → n = f+7 → c = 2 → the 0x340 aim is 0x660 too high`, and no proven attempt
can touch `0x340`. **This is a derived hypothesis, not a measurement of `c`**: the two missing
chunks may be the scratch and one guard chunk (then `c=2`), or a counter transient (then
`c=4` and the aim remains good). The `0x9A0` shot of §4-S1 settles this reading, but it does
not test placement: the day's attempts are cold, so their `original` is mute on the page above P.

### 2.2 Placement has already been tested, and it failed

On 2026-12-10, three attempts of the early chain gather the visible premises (`apply=0xfa0`,
`churn=0x0`, `clones=0x20`, `parked=2/2`, dose `n=9`) and return `original` (`PLACE-24`,
`WAVE-29`, logs `132541-881Z`, `132623-377Z`, `145240-094Z`). The dose there is the one
`0x340` assumes, and page P is indeed the release's page. Those three condemn **placement**,
not the aim nor the dose. Six other first attempts of 2026-12-10 also read `n=9` with
`parked=2/2` and `original`: the same verdict.

`WAVE-30` consequence 3 goes in the same direction from the other end: **ten copies shot
at `n = f+9` all returned `original`**, with an `unread` release. The corrected dose is
therefore not enough.

```text
what we want to know                        what the corpus answered
────────────────────────────────────────    ─────────────────────────────────────────────
is placement good with c=4?                 NO: 3 warm proven attempts, 0 alias (12-10)
is placement good with c=2?                 never tested: we shoot 0x340, not 0x9A0
is the P geometry good?                     yes, 17 times today + 3 on 12-10
is the array above P?                       no direct read; the readback says no
does the 0x340 aim have a correct c?        yes on the 3 warm attempts of 12-10; no on the 17 cold
```

The missing cell is therefore not "warm dose + readable release": it exists, and it misses.
The missing cell is **"warm dose + readable release + construction that places the victim's
slab above P"**. This is a construction problem, not an aim problem.

### 2.3 The aim histogram, which does not forgive

Over the entire `logs/` corpus (2026-11-30 → 12-11):

| aim | logs that name it | logs with at least one `aliased` | reading |
|---|---:|---:|---|
| `0x2340` | 163 | **112** | the production geometry: `N=3`, `c=4` |
| `0x1670` | 17 | 12 | `N=2`, `c=3` (the dose ladder) |
| `0x670` | 18 | 10 | `N=1`, `c=3` |
| `0x1000` | 11 | 4 | `N=1`, `c=0` |
| **`0x340`** | **148** | **0** | `N=1`, `c=4`: never produced |
| `0x9A0` | 2 | 0 | never tried on a proven attempt |

`0x340` was shot from 2026-12-05 to 2026-12-11, across at least five different chains
(floor bench, late, early, solver), with varied compositions, and **never** aliased.
`0x2340` aliased 112 times. This is not a lottery: it is an unvalidated geometry change.

The `0x1000` and `0x1670` hits come from the production copy primitive (path fragments),
not from the solver trigger: the `aim ≤ 0xFED` constraint of §1.4 applies only to that
trigger. The comparison of the two columns remains valid for geometry, not for transport.

### 2.4 Priming moves the front

`ALLOC-79` added priming: 180 `cmd 2` lights opened then closed by the teardown path, just
before the window. Each light takes **four** `0x5A0` arrays
(`4 × 0x600 + 0x330 + 0x18 = 0x1B48`, `EXPERIENCE-FRACTION-RENDUE`). Derived:

```text
180 lights × 4 chunks = 720 chunks = 90 slabs of 3 pages = 270 pages
```

Priming runs **after P** (code order: hold → gap/pressure → fence → P → retire → fill →
prime → window). Its 90 slabs are therefore carved above P, then returned to the buddy on
close. The window front is the first class 51 allocation that carves; it takes **the head
of the 3-page bin**, that is, the last slab returned by priming, not the run left above P.
Priming buys a reachable front (`ALLOC-79`) by paying with the only placement the `0x340`
aim accepts.

This is not the only cause: the 5 proven misses of 2026-12-10 precede priming. But for
today's chain, it is a direct poison, and it is **measurable**: the front falls at 11-228
lights from the start of the window, and the window's `free` does not move (the pages are
returned). Priming is invisible to the counter.

### 2.5 The span fill does not fill a span of chunks

The fill opens **seven** `cmd 200` more than the victim, `delta=-0xbe40`, that is `0x1B2F`
per open. Each open takes four arrays. So eight storages = **32 chunks = four slabs**, not
"8 chunks of a span". The readback reads only the **data array** of each storage: the
victim's three other arrays are invisible. Two storages do fill the 8-chunk slab (4 + 4),
but they expose only **two** of these eight chunks to the readback: the victim's data array
and the first candidate's. The six other candidates are in other slabs; they cover their
data arrays, not chunks 1-3 or 5-7 of the victim's slab. A landing in those chunks is
therefore not read, regardless of the number of candidates.

---

## 3. The unknowns, by layer

Each entry carries: the mechanism, the available evidence, the runtime observable, and the
solution(s) that cover it (detailed in §4).

### L1: Page identity (P1, P2, P3, P4)

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U1 | P1 ≠ P2 | the 128-object burst is spread between a partial slab and page P (`PLACE-26`); closing the block empties a page that is not P1 | `settled=0x1000` does not discriminate | none |
| U2 | P2 ≠ P3 | a page allocation between apply and the guards takes the returned page (the kick, the commit, the game) | `churn=0x0` covers only the close→apply interval | load |
| U3 | P3 ≠ P4 − 0x1000 | the victim's slab is carved by the window, not by P | 17 proven + original | none |
| U4 | the 128-object block straddles two pages | the fence leaves 95 free chunks in its page; the burst fills them before carving P | derived from `settle=0xfe0` | the delta sees nothing |
| U5 | P1 is not "full" | the fork invariant requires 255 objects with the permanent at index 127 (`PLACE-25`); ours opens 128 | `PLACE-25`, `PLACE-26` | none |
| U6 | the kick absorbs the page | the kick opens 1 object and closes it; if the slab does not dissolve, the page remains | the code comments on it | `apply` / `kick` |
| U7 | apply returns a game page | apply opens up to 24 objects; the rise ≥ 0xD00 may come from churn | `ALLOC-69/70` | none |

**Why this is the heart.** The `0x340` aim makes sense only if the guards carve the page
**immediately under** the victim's slab. The verdict proves that the guards carve *a* page
returned by apply; it does not prove it is that one. The 17 `proven` + `original` are
therefore compatible with three readings: P3 is the right page but the array is elsewhere
(U3); P3 is not apply's page (U2); P2 is not P1 (U1). A single `warm + proven` attempt would
settle it, and it has never been run.

### L2: The victim's slab and array

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U8 | boundary slab address | the front takes the head of bin 3 (priming, game, our closes), not the run above P | `COMPARAISON`, §2.4 | none |
| U9 | boundary close returns the slab instead of recycling | if the anchors miss, `used=0` dissolves the slab; the victim then carves a new slab | the `+0x10` deltas are ambiguous | take delta |
| U10 | the release order of the 4 arrays | the victim's first array takes the LIFO head, so chunk 3 if close frees in order 0,1,2,3 | `PLACE-30` (recycling delivers the head, not an index) | none |
| U11 | the data array is not the first of the four | the copy forges an array the readback does not consult | `ALLOC-15`, `ALLOC-49` | readback silent |
| U12 | span fill takes 4 chunks per open | 8 storages = 4 slabs; candidates 2..8 are outside the targeted slab | the 0xBE40 delta | readback `changed` absent |
| U13 | the victim entry is evicted | the game or our reads fill set 0 between the copy and the readback | `STATE-27` (13 reads kill the window) | `original` |
| U14 | the targeted array is not the one we read | see U10/U11 | `ALIAS-43` | `original` |

**The fact that structures L2**: the production's direct victim, opened *without recycling*,
aliased `0x2340` at `k = 0` (112 logs). A direct open carves or takes chunk 0 of a new slab,
and its first array is there. Recycling, however, delivers **the LIFO head** (`PLACE-30`):
there is no reason it should be chunk 0. Recycling was introduced to fix placement; it
introduced the unknown `k` in exchange.

### L3: The wave: dose, scratch, workers

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U15 | `c` is not 4 | the first attempt is cold (`n=f+7`), so 2 fewer chunks in P | `WAVE-30`, 17/17 proven at `n≈7` | load + `Sweeping` |
| U16 | the guards do not carve a page | the class 42 stock serves the guards from cache; `dose=chunks` | `refused:dose` 7 times | load |
| U17 | the trigger path copy steals the page | `0x353` → class 43, 3-page slab, allocated **before** the scratch | `SOLVER-GUIDELINES` §class 43 | load +0x3000 |
| U18 | the commit disturbs the window | 56 dirty writes, 0x4000 blocks, hold 14 ms | `WAVE-25`, `w1/wN` | holdUs |
| U19 | drainers steal chunks | their arrival is asynchronous; a late drainer leaves the stock | `WAVE-27/28` | parked by role |
| U20 | the 7 successive scratches change `c` | the scratch is allocated/freed on each request; the LIFO brings it back, unless a guard completes in between | `ALIAS-41` | `doneUs` |
| U21 | reused worker / overwritten frame | an orphan validates the next attempt; frame and stack rewritten | `WAVE-33/34` | launched/polls |
| U22 | the `parked` snapshot is not the allocation window | the guard completes between the send and the flag copy | `WAVE-28` | doneUs |

### L4: The copy and cache semantics

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U23 | one of the 7 segments does not write its NUL | the header keeps a 0x42 where 0 is needed; the key is invalid | `ALIAS-41` (the 7 replies) | `writes=` |
| U24 | the header is written at the wrong offset | see the aim equation | `ALIAS-09` | readback |
| U25 | the lookup compares a 0x4000-aligned block | an unaligned offset never hits | `ALIAS-32` | readback |
| U26 | `valid=0` resolves by block id | the returned block is not the one at offset 0 | `RAPPORT-ALLOCATEUR` §3.2 | readback `changed` |
| U27 | the touched way is not way 0 of set 0 | the forged key is in a neighboring set, invisible at `0x1400000` | `ALIAS-09/29` | `changed` not read |
| U28 | the neighboring block is corrupted | the aim lands on `+0x18/+0x20/+0x28` of a way: pointer rewritten, fatal read | `ALIAS-22`, `RAPPORT` §3.2 | crash |

**Aim safety**: distances are combinations of `0x1000`, `0x600`, `0x330`. Modulo `0x30`,
`0x1000` equals `0x10`, so a shift of an **odd** number of pages places the write at `+0x10`
in a way and touches `+0x18/+0x20/+0x28`. The aims in the list
`0x340/0x670/0x940/0x9A0/0xCD0/0xF40` are all congruent to `0x340` modulo `0x30`: they forge
ways, never pointers. **A sweep in steps of `0x330` is safe; a sweep in steps of `0x1000`
is not.**

### L5: The readback

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U29 | the readback reads only set 0 | a landing at `+0x330m` forges a neighboring set; the read at `0x1400000` does not see it | `ALIAS-09/29` | `changed` absent |
| U30 | the readback reads only the data array | a hit in another of the 4 arrays is invisible | U11 | `original` |
| U31 | the readback reads only 8 storages | a landing in an anchor or a light is invisible | U12 | `original` |
| U32 | the control read evicts the forged key | the control at offset 0 misses and allocates a way in set 0 | production aliased 431 times, so not observed | `aliased` lost |
| U33 | an undelivered read leaves the poison | buffer not primed, `result=0` | `ALIAS-40` (fixed in the solver) | `isUntouchedRead` |
| U34 | the readback itself evicts | 8 reads pin 8 blocks of 0x4000 | `ALIAS-22/40` | free drop |

### L6: Boot state

| ID | unknown | failure mechanism | evidence | observable |
|---|---|---|---|---|
| U35 | game churn between placement and shot | class 51 refill, eviction, returned pages | `STATE-30`, `ALLOC-74` | none |
| U36 | the echo of our own closes lands in the window | deferred returns materialize at the next allocation | `ALLOC-61`, `ALLOC-69` | landing curve |
| U37 | the entry state is not canonical | the front and the lake vary per boot | `STATE-36`, `ALLOC-79` | entry `0x3A15C0` |
| U38 | state degrades between runs | cleanup returns the level but not the shape | `ALLOC-51`, `STATE-40` | drift |

---

## 4. The solutions, and what they are worth

Each solution is judged on four axes: what it covers, what it costs, what it risks, and the
prediction that falsifies it.

### S0: Make the measured attempt warm (protocol)

**Mechanism.** The cold deficit of `WAVE-30` comes from the run's first attempt. A throwaway
attempt before the measured attempt consumes it. Three forms, from cheapest to most reliable:

- **S0a, shot at `0x9A0`**: does not try to warm. If the first attempt is cold because
  `c=2`, the correct aim is `0x9A0`; one constant, three boots. This is a falsifier of the
  `c=2` reading, not a protocol.
- **S0b, parking-only wave**: a guards + trigger wave without copy, before construction, on
  a page that is not P. Cost ~35 ms. Risk: its guards carve a page, possibly the run intended
  for the victim; launch it before the gap. **Not proven**: nothing says a wave without
  release produces the same state as the previous attempt that warmed `WAVE-30`.
- **S0c, two full passes**: the entire early chain twice in the same payload. The first pass
  is the throwaway attempt (release + guards + trigger, readback ignored); the second rebuilds
  P′, places a victim, releases P′ and shoots. The second attempt is the **first of its sweep**
  (`firstAttempt=true`, readable release) and it is **preceded by a wave** (warm). Cost: ~2×
  the chain, ~20 s. Risk: the state after the first pass (cleanup returns the entry, `STATE-40`
  shows 3 chained runs clean) and the game refill between the two.

**What it covers**: U15, U22. **What it does not cover**: U3 (placement) nor U10 (the chunk).
The "warm dose + readable release" cell already exists (3 attempts of 12-10) and it misses:
S0 only makes future attempts readable, it cannot produce a hit on its own.

**Falsifiable prediction**: the measured attempt reads `n=9` and remains `geometry=proven`;
if it returns `aliased`, placement was good and the protocol was the only culprit. If it
returns `original`, placement is confirmed as the residual.

**Verdict**: necessary to interpret placement runs, not sufficient. Combine with S2/S3, do
not launch alone.

**Code state (2026-12-11)**: `EARLY_RETURN_RECARVE` is in place (anchors cut, dust cover at
0, single take, `recarved` gate on a negative delta). It is **false** by default: C+ is first
judged with the known recycling. The cold shot remains at `0x9A0` as long as the warm pass
does not exist.

### S1: Aim at what the dose does, not what we hope

**Mechanism.** The cold shot has `c = 2`, so the correct aim is `0x9A0`, not `0x340`. The warm
shot has `c = 4`, so `0x340`. The aim must be **chosen by the measured dose**, not fixed.

**Forms**:

- **S1a, one aim per regime**: `TRIGGER_AIM = 0x9A0` on the first attempt, `0x340` on a
  preceded attempt. This is a one-constant test, without a new composition.
- **S1b, multi-aim in the trigger, bounded**: the 7 requests carry different lengths and
  write the header at two aims in the same scratch. The window is not the commit hold (14 ms)
  but the life of the guards: their handlers complete at ~5,3 ms from the start of the commit,
  the trigger leaves at ~2 ms, so **~3 ms of budget**, and the seven current copies already
  consume ~2. A second aim costs 7 more requests (~2 ms): it fits at the limit, not two.
  Prefer one aim per boot.

**What it covers**: U15, U10 (partially), U27 (if the readback reads the touched set). **What
it does not cover**: U3 (N), U232.

**Prediction**: `0x9A0` on a proven cold attempt → `aliased` if `N=1` and `k=0`. `original`
→ `N≠1` or `k≠0` or U8.

**Verdict**: the best information/cost ratio in the document. Do it with S0.

### S2: Make recycling deterministic: the return-recarve

**Mechanism.** Current recycling keeps the slab alive with anchors, then relies on the
chunks' LIFO. The LIFO head is not chunk 0 (`PLACE-30`), and the order of the four arrays is
unknown (U10). The other mechanism is simpler: **let the slab dissolve and have the victim
re-carve it**.

```text
frame : close(boundary) ; open(victim)       // back-to-back, no dust cover

close  : used 4 → 0, the slab returns its 3 pages (deferred return)
open   : the class 51 request has no slab left ; the buddy returns the block
         3 pages (LIFO) ; the victim's 4 arrays take chunks 0..3
         → the data array is at chunk 0, by construction
```

The take delta says it: ~`-0x1B30` (the open cost: four arrays + the 0x330 chunk) for a
return-recarve, ~`0` for chunk recycling. The day's logs read `+0xc0` and `+0x10`: this is
recycling, not return-recarve. The anchors (`EARLY_ANCHOR_EXTRAS = 2`) are precisely what
prevents the return.

**What it covers**: U9, U10, U11 (if the data array is the first, which the 112 hits at
`k=0` from direct open suggest). **What it does not cover**: U3, U8.

**Risk**: the return is deferred; if the game materializes it before the open, the victim
carves elsewhere. The close+open frame is µs, so the risk is low. The returned slab may be
taken by another 3-page slab (priming). So S2 requires S3.

**Prediction**: the take delta becomes ~`-0x1680` and the readback switches to `aliased` if
`N=1`.

**Verdict**: do it if S0/S1 show that `k≠0`. This is the cleanest fix for `k`.

### S3: Do not poison the 3-page bin (priming and gap)

**Mechanism.** The window front takes the head of the 3-page bin. Three sources fill it:
priming (90 slabs), the game, and our own closes. Priming is ours and is placed after P; its
90 blocks are therefore freed after the run above P and pass in front of it.

**The displacement trap.** Moving priming *before* the gap is not enough: its 3-page blocks
are then free when the gap burst requests its pages one by one (class 2), and the buddy cuts
them into 1+2. The gap loses its contiguity, and P no longer carves in the right place.
Priming after P is there for the gap; moving it naively breaks the other half.

**The form that keeps both: the run anchor.**

```text
GAP_PAGES = 4 : burst 5 pages = fence 1 + P 1 + run 3 (exactly 3 pages)
   ... fence → P → fill
   1. a cmd 1200 group (class 13, 3-page slab) takes the run
      (the head of bin 3 is the run, P has just freed it)
   2. priming runs, unchanged ; its slabs carve elsewhere (the run is held)
   3. the group closes → the 3 pages return to bin 3, freed after priming
   4. the window front takes the run → victim slab at P+0x1000
```

The run is bounded by P (held) below and by pressure (held) above: when the group closes,
the 3 pages do not coalesce, they return as an exact 3-page block, at the head. Priming
keeps its position and its effect on the front rate; it can no longer be the head at the
front moment.

- **S3a**: `EARLY_PRIME_PASS_ONE = false` (one constant). Diagnostic only: the front rate
  drops (`ALLOC-79`: 40 % → 75 % with priming), and the game becomes the head provider again.
- **S3b**: the run anchor above, with priming unchanged.
- **S3c**: `GAP_PAGES = 4`, otherwise the run is 5 pages and the group may take a 3-page
  block from the game.

**What it covers**: U8, U3. **What it does not cover**: the game freeing a 3-page block
between the group close and the front (the window drills 50-230 lights). This is the residual
risk, the one the fork's extent pressure addresses. To reduce it, bring the front closer to
the run anchor (shorter window) or protect the bin.

**Prediction**: with S3b+S2, the first front carves `P+0x1000`; `0x340` on a proven warm
attempt aliases. The run anchor witness is its delta: 3 pages + 59 objects, and closing
returns 0x2FF0 + the 3 pages.

**Verdict**: essential for `N=1`, and it is the only form that keeps priming. The run anchor
costs one group, already available among the 20.

**Code state (2026-12-11)**: implemented in `examples/probe-solver.mjs` behind
`EARLY_RUN_ANCHOR = true` and `EARLY_RUN_ANCHOR_TOPUP = true`, with `GAP_PAGES = 4`. The group
opens after `fill`, the class 42 top-up and closing happen after priming. Return-recarve is
behind `EARLY_RETURN_RECARVE = false`: the first session tests C+ with current recycling,
then we switch to B.

### S4: The victim as first occupant, and the fork order

**Mechanism.** If the victim is the allocation that carves the slab, its first array is at
chunk 0, without recycling, without LIFO, without close order. The problem is that the
class 51 stock is large (the window serves 50-230 cached lights × 4 chunks = 200-920 chunks)
and `cmd 200` caps at ten objects per session (`ALLOC-64`). A drain by victims therefore
cannot empty the stock (40 victims = 160 chunks at best).

The viable variant is the **drain by lights before P, then a victim after P**:

```text
1. drain class 51 by lights (cmd 2, no cap) down to the front, lights held
2. an anchor fills the 4 free chunks of the front slab (the stock is empty)
3. gap + pressure + P (the class 2 world)
4. victim open: its slab request finds no free chunk left,
   it carves the run above P (head of bin 3) ; its first array is chunk 0
5. release of P, guards, trigger at 0x340
```

This is the fork order (P, then the targets), with our tools: the window (the drain) runs
**before** P, and the victim is the first class 51 allocation after P. The residual is the
game refill between step 1 and step 4 (~10 chunks/s × 1-2 s = 2-3 slabs): a loop of 2-3
victims, each bracketed (`cached` vs `fresh`), covers this refill. The "40 victims" version
remains dead due to the session cap.

**Verdict**: this is the structural version of S2/S3, without priming and without anchor.
Bigger than return-recarve, but it removes both the front address and the LIFO. Keep for
after B/C.

### S5: Broaden the readback (sets, storages, order)

**Mechanism.** The current readback reads `0x1400000` on 8 storages, that is set 0 of the
data array. Three broadenings, by order of return:

- **S5a, the victim's 10 sets**: read `0x1400000 + 0x4000·k`, `k = 0..9`. A landing at
  `+0x330m` forges set `(0x330m/0x4000)`; reading the right set returns `changed` (the way's
  block is not the one at offset 0) or `aliased`. Cost: 10 reads, 10 pinned blocks of 0x4000
  (160 Kio). This is the only instrument that names a landing outside set 0.
- **S5b, all held storages in set 0**: the victim, the 7 candidates, the 3 anchors, the
  window lights. Cost: ~30 reads, 480 Kio. Risk: the wave floor (0x78000) and eviction. Do it
  after the shot, not before.
- **S5c, alias-before-control order**: read the alias first, the control next, to avoid
  risking eviction of the forged way by the control (U32). Production reads the control first
  and aliased, so this is not necessary; it is insurance.

**What it covers**: U27, U29, U30, U31. **What it does not cover**: U3.

**Prediction**: on an `original` attempt, S5a returns at least one `changed` if the aim
landed in the victim's array; if it returns 10 `original`, the aim did not touch the array.

**Verdict**: essential as soon as we shoot an uncertain aim. This is the instrument that
turns a mute `original` into a relative address.

### S6: Return to the proven geometry: `0x2340` and the 3-page block

**Mechanism.** Production aliased 112 times with `N=3` and `c=4`. The geometry is built with
**a 3-page block** under the victim's slab, not one page:

```text
  ┌──────────────┐
  │ 3-page block │  held during victim open, then released
  ├──────────────┤
  │ slab 51      │  carved above the block (the block is occupied)
  └──────────────┘

  release of the 3-page block → the guards carve the bottom page (c=4)
  d = 3·0x1000 − 0xCC0 = 0x2340   (N=3, k=0, c=4)
```

The block can be a `cmd 1200` group of 59 objects (a class 13 slab is exactly 3 pages): the
`PRESSURE_GROUPS = 20` priming already holds twenty. It is enough to reserve one, open the
victim **while it is held**, then close it before the wave. This is the production
construction, and it is the only one with a hit trace.

**What it covers**: U0, U3, U8, U15. **What it costs**: the 3-page block (3 held pages) and
the `0x2340` aim whose path copy makes `0x2353` → class 43, 3-page slab (`p` competitor).
Production lived with it.

**Prediction**: if the 3-page block is the block the guards carve (release 0x3000? no:
closing a group returns 3 pages, apply would see `0x3000` and the `release` verdict would
refuse it), the readback aliases at `0x2340`. Careful: the current adjacency verdict refuses
a 3-page release (`ADJACENCY_RELEASE_CEILING = 0x1100`); a `0x2D00..0x3300` band would be
needed for this mode. This is a gate change, not a geometry change.

**Verdict**: the strongest plan B. If `0x340` does not pay after S0-S3, this is the route to
take again, with the adapted release band.

### S7: The fork apparatus (15 targets, pressure 12800, blockers 440)

**Mechanism.** `COMPARAISON-GEOMETRIE-FORK`: the fork does not measure the page, it
manufactures it. The three steps missing from the port are extent pressure (100 pages), the
440 blockers and the 255-object synchronizer. Cost: ~400 Kio, ~30 sessions (above the
measured cap `ALLOC-65`), an entry rejection at each deviation.

**What it covers**: U3, U5, U8, U35. **What it costs**: budget and complexity. **Verdict**:
the heavy route, to keep for after S0-S3/S6; it assumes giving up the rolling loop
(`STATE-36`).

### S8: Minimal instrumentation, to do in all cases

- **S8a**: bracket the victim open (two identical samples) to distinguish `cached` (~0x1B30)
  from `fresh` (~0x4B30). The current take delta is polluted by close.
- **S8b**: log the take verdict in clear: `recycle` (delta ~0) vs `return-recarve` (delta
  ~-0x1680) vs `page-return` (delta ~+0x3000).
- **S8c**: read the `Sweeping` line per attempt, never `Checking the dose` (last attempt,
  `WAVE-30` consequence 2).
- **S8d**: one run per boot for measurements (`ALLOC-51`), and entry `0x3A15C0` as census.

---

## 5. Execution order

The principle: **one unknown per boot**, and the cheapest first. Each run is a fresh boot,
with a warm measured attempt (S0) and one read per attempt on the `Sweeping` lines.

| run | change | attempts | what it answers | cost |
|---|---|---|---|---|
| **A** | priming cut (`EARLY_PRIME_PASS_ONE = false`), construction unchanged, aim `0x340` | 3 boots × 1 | is priming the poison of bin 3? | 1 constant |
| **B** | A + return-recarve (without anchors, without dust cover) | 3 boots × 1 | is `k` the recycling residual? | S2 |
| **C** | B + `GAP_PAGES = 4` and priming before the gap | 3 boots × 1 | is `N` the residual (the run above P)? | S3 |
| **D** | C + aim `0x940` (chunk 1) then `0xF40` (chunk 2) | 3 boots × 2 | is the data array at chunk 0, 1 or 2? | S1 |
| **E** | 10-set readback on A-D | n/a | where does the aim land exactly? | S5a |
| **F** | 3-page block + aim `0x2340` + release band `0x2D00..0x3300` | 3 boots × 1 | the production geometry recovered | S6 |
| **G** | the fork apparatus (15 targets, pressure, blockers) | several boots | the heavy route | S7 |

**A first**, because it is the only change that touches the identified mechanism (bin 3)
without touching the rest. If A aliases, priming was the cause of `N` and `0x340` was good.
If A misses, B tests the chunk, C tests the run, D tests the array index. Run F is the
proven fallback: if `0x340` does not pay after A-D, the `0x2340` geometry is the only one
with a hit trace (112 logs).

The `0x9A0` shot on a cold attempt (§4-S1) is not in the table: it is a falsifier of the
`c=2` reading, not a placement fix. It is worth one constant and 3 boots if we want to close
the `c` question before touching construction.

## 6. What not to do

- **Do not add offsets at random**: the 13 offsets of the historical scale have already been
  swept (`ALIAS-17/19`); allocation order was what decided.
- **Do not reintroduce a `cmd 1009` read between the two guards**: `ALIAS-44`, parking dies.
- **Do not read the heap via `fsMemory` before a first alias**: the endpoint is published by
  promotion; the "read allocator state" route is dead (`ALLOC-16/18`, three consoles).
- **Do not count on `svcQueryProcessMemory`**: no wrapper (`ALLOC-17`).
- **Do not bring the canary back as judge**: it is blind to the offset (`ALIAS-21`).
- **Do not read `Triggering the copy` for statistics**: it is the last attempt (`WAVE-30`).
- **Do not conclude from an `original` without reading the set and the storage**: the current
  readback reads only set 0 of the data array.

## 7. The doctrine corrections this document proposes

1. **`WAVE-32` and `WAVE-30` do not say the same thing.** `WAVE-32` explains the day's 35
   `original` by the cold shot; `WAVE-30` consequence 3 says ten warm copies also missed.
   Both are true: cold explains the **proven** attempts, warm-proven does not exist. The
   synthesis is the empty cell of §0.
2. **"The fan-out of 8 covers the span" is false at chunk level.** A `cmd 200` takes four
   arrays (0x1B30); eight storages = 32 chunks = four slabs. The fan-out covers the victim's
   slab through its first two storages; the rest is elsewhere.
3. **"VICTIM RECYCLED at P+0x1000" is a deduction, not a read** (`WAVE-29`). The take does
   not read the address; the delta does not distinguish recycling from return-recarve.
4. **The `0x340` aim has no experimental validation.** 148 logs, 595 readbacks, zero alias.
   It must either be validated with `c=2` (run A), or we return to `0x2340` (run F).

---

## 8. Evidence table

| claim | source | status |
|---|---|---|
| 92 attempts, 0 alias, 17 proven, 49 victims on 2026-12-11 | `logs/20261211-*.log` | measured |
| 12/17 proven at `0x1610` (n≈7), none at `0x1c10` (n=9) | `Sweeping f=` of the day | measured |
| `0x340`: 148 logs, 595 readbacks, 0 aliased | corpus `logs/` | measured |
| priming is after P in the code | order of `runEarlyVictimPlacement` | read |
| the guards complete at ~5.3 ms, the trigger leaves at ~2 ms | `doneUs=g0:5295`, `RELEASE_LEAD_NS=2ms` | measured + read |
| `0x2340`: 163 logs, 112 with aliased | corpus `logs/` | measured |
| the first attempt is cold, `n=f+7` | `WAVE-30` (85 attempts) | measured |
| 10 warm copies missed | `WAVE-30` consequence 3 | measured |
| `firstAttempt` = `step === 0`, only provable one | `examples/probe-solver-f.mjs` | read |
| a `cmd 200` takes 4 `0x5A0` arrays | `ALLOC-15/49`, `EXPERIENCE-FRACTION` | measured + derived |
| priming = 180 lights × 4 chunks = 270 pages | `EARLY_PRIME_LIGHTS`, `BIN` | derived |
| the front takes the head of bin 3 | `ALLOC-68`, `HEAP-PLACEMENT` §2.2 | read |
| recycling delivers the LIFO head, not an index | `PLACE-30` | derived |
| `aim ≤ 0xFED` (descriptor ≤ 0x1000) | comment `TRIGGER_AIM`, `0xCE01` | measured |
| `0x330`-spaced aims are way-aligned | modulo 0x30 arithmetic | derived |
