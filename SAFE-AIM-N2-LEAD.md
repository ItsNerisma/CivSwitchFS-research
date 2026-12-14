# Lead: safe aim 0x670 by forcing N=2

`PISTE-AIM-SAFE-N2` · 2026-12-12 · **first bench done 2026-12-13, burst tested on 12-13** (PLACE-33: `0x670` aliases with one page held, 7 shots 7 hits; PLACE-44: large heap, hit at `burst=1`)

> **Control result (2026-12-13, `logs/20261213-095503-746Z.log`).** The delivered ladder now starts
> on `0x670` (`LADDER_START_RUNG = 0`, three shorts, then a single rung `0x1670`,
> `0x2670` removed). One boot: `0x670` returns `miss=total` three times, `0x1670` aliases on the
> next attempt. So Z = 3 pages on this build, prediction 1 of §8 is confirmed, and the shorter
> payload does not shift the zone (PLACE-32).
>
> **Burst result (2026-12-13, `logs/20261213-100300-108Z.log`).** One class 2 page held
> before the group (`BURST_PAGE_SCHEDULE = [1, 2, 3, 0]`) and **`0x670` aliases on the first
> attempt**: `charged=0x1000`, `miss=hit`, canary intact, 42 s. The gap with the control is
> exactly `0x1000`. The group does not move any page (`pages=none`), so ALLOC-09 describes this
> path and §4.1 of the allocator report is corrected (PLACE-33). Still to measure: the rate over
> several boots, the burst having been fired only once. **[Measured since: PLACE-33 (controlled A/B) and PLACE-48 (7 shots, 7 hits over two boots).]**
> To reconcile before coding: §4 says "N=1 → miss safe", whereas `isShotSafeAcrossRuns`
> classifies a one-page run as over-carve.

Objective: replace the ladder (0x670→0x1670→0x2670) with a single shot at 0x670
that is **safe across all runs** and force N=2 by held consumption of isolated pages.
Expected result: zero risk of crossing the array, 2.5× shorter write, no ladder.

Dependencies: [`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md) §2.2-§5,
[`SHOT-MODEL.md`](SHOT-MODEL.md), [`HEAP-PLACEMENT-MODEL.md`](HEAP-PLACEMENT-MODEL.md),
[`DETERMINISTIC-GROOMING-SOLUTION.md`](DETERMINISTIC-GROOMING-SOLUTION.md).

---

## 0. Strategy summary

The zone below V is not always 3 pages: Z varies per boot (PLACE-33: Z=2 and Z=3 on two boots with SD removed), and the `BURST_PAGE_SCHEDULE` sweep searches on each attempt. Production fires
at aim 0x1670 (N=3, g=4). If N≠3, the header crosses V → risk.

This lead replaces N=3 with N=2 by consuming 1 page of the zone with held class-2
bursts, then fires at aim 0x670 (g=4), which is **guaranteed safe** whatever the
actual N (`isShotSafeAcrossRuns` → `ok: true`).

---

## 1. Why 0x670 is safe

```
aim = (runPages - carvedPages) × 0x1000 - chunkIndex × 0x330
    = (2 - 1) × 0x1000 - 3 × 0x330
    = 0x1000 - 0x990
    = 0x670

guardChunks = 8 (g=4)
carvedPages = floor(8/5) = 1
chunkIndex  = 8 % 5 = 3
```

Verification of `isShotSafeAcrossRuns({aim: 0x670, guardChunks: 8, targetRunPages: 2})`:
for every observed run (2, 3, 4), a miss at 0x670 writes **below V** (free zone).
No run causes a crossing of the array.

Comparison with production (aim 0x1670): a miss when N=2 writes **in the
array** → risk of descriptor corruption.

---

## 2. Buffer destination: a hidden advantage

The trigger allocates a destination buffer of `aim + 19` bytes (`FUN_00205898`).

| aim | destination | allocation | page consumed |
|-----|-------------|------------|----------------|
| 0x670 | 0x683 | **class** (< 0xBF0) | no |
| 0x1670 | 0x1683 | page heap (> 0xBF0) | **yes** |
| 0x2670 | 0x2683 | page heap | **yes** |

Production consumes a buddy page on each shot via the destination. That
page potentially comes from the zone below V, disturbing N. With aim 0x670, the
destination buffer is served by the class allocator → zero disturbance.

---

## 3. Mechanism: force N=2 by held bursts

### The problem

The zone is 3 pages → N=3. For N=2, 1 page of the zone must be consumed.
The buddy takes the **smallest adequate zone** (RAPPORT §2.2). If isolated pages
exist elsewhere, the buddy gives them first → the zone stays at 3 pages.

### The solution

Consume the isolated pages one by one with class-2 bursts (128 objects = exactly 1 page),
held for the whole sequence. When the isolated pages are exhausted,
the next burst consumes 1 page of the zone → N=2.

```
initial state: zone (3 pages) + K isolated pages

burst 1 → consumes isolated page #1
burst 2 → consumes isolated page #2
...
burst K → consumes isolated page #K
burst K+1 → no more isolated pages → consumes 1 page of the zone → N=2
```

### Cost per burst

- 128 class-2 objects = 1 page = 4 KiB
- 1 session
- ~25 ms (measured RECHERCHE §3.3: 128 × 0.19 ms)

### Estimate of K

Under pause (svc 0x32) + fresh boot: K ≈ 1-3 (few isolated pages).
Old boot without pause: K ≈ 5+ (more residues).

---

## 4. Error tolerance (why N=2 and not N=1)

```
N=2 (aim 0x670, g=4):
  too few bursts   → N=3  → safe miss (writes below V)
  just right bursts → N=2 → hit ✓
  too many bursts  → N=1  → safe miss (writes below V)

N=1 (aim 0x340, g=2):
  too few bursts   → N=2  → safe miss
  just right bursts → N=1 → hit ✓
  too many bursts  → N=0  → guards carve ELSEWHERE → wave lost
```

N=2 tolerates one burst too many or too few. N=1 tolerates nothing: one burst too many
sets N=0 and the guards leave the zone.

---

## 5. Protocol

```
1. Pause threads (svc 0x32)                           : freezes the landscape
2. Class-51 drain (9 storages, held mode)             : existing
3. Open candidate                                     : existing

4. Loop (max 5 iterations):
   a. Open burst of 128 class-2 on dedicated session (keep open)
   b. Open group of 59 → release → zone below V
   c. Shot at 0x670 (g=4)
   d. If aliased → done ✓
   e. If miss → burst ate 1 page (isolated or zone)
      → next round, 1 fewer obstacle
   f. Back to (a)

5. Fallback: shot at 0x1670 (classic N=3, same risk as prod)
6. Close burst sessions → pages returned → clean state
```

### Budget

| resource | current prod | this lead (K=3) |
|-----------|---------------|-------------------|
| sessions | ~12 | ~16 (12 + 4 bursts) |
| pages held | ~27 (drain) | ~31 (drain + 4 bursts) |
| setup time | ~5 s | ~5.1 s (+100 ms bursts) |
| aims | 3 (ladder) | 1 (0x670) |
| write per hit | 0x1682 bytes | 0x682 bytes |
| miss = damage | **potential** | **never** |

---

## 6. Comparison with production

| axis | production (ladder) | this lead |
|-----|---------------------|-------------|
| miss safety | ✗ 0x1670 crosses V if N=2 | ✓ 0x670 safe across all runs |
| destination | page heap → page consumed | class → 0 page |
| write | 0x1682 bytes | 0x682 bytes (2.5× less) |
| ladder | 3 rungs (increasing risk) | 1 single aim |
| hit rate | ~85% (N=3 not guaranteed) | ~100% if bursts converge |
| complexity | SHOT_PLAN_MODE=ladder | burst loop + single shot |
| fallback | none (3rd rung = last) | 0x1670 (= current prod) |

---

## 7. Identified, unresolved flaws

| # | flaw | impact | mitigation |
|---|--------|--------|------------|
| F1 | the burst does not go into the zone (isolated page intercepts) | N stays 3, safe miss | each burst consumes 1 isolated → converges |
| F2 | too many isolated pages (K > 5) | session cap reached | fallback to 0x1670 |
| F3 | the zone is not the smallest ≥1 page after the bursts | guards carve outside the zone | same problem as prod, same rate |
| F4 | under pause, the landscape is frozen but K is unknown | blind dosing | the loop increments, no need to know K |
| F5 | does the held burst survive through the whole sequence? | page returned prematurely | dedicated session, no implicit close |

---

## 8. Falsifiable predictions (first bench)

1. A shot at 0x670 (g=4) without burst → miss, readback=original (N=3, expected). **Confirmed three
   times on 2026-12-13, on one boot, with `miss=total` and canary intact.**
2. After 1-4 held bursts + shot at 0x670 → aliased (N=2 reached).
3. The number of bursts needed correlates with boot age (fresh boot → 1-2,
   old boot → 3+).
4. Each miss at 0x670 → readback=original, **never** counter corruption
   (proof of safety).
5. The c5 after a miss shows an allocation in the free zone (not in the
   array).

---

## 9. Test priority

The user starts by testing the **7 waves in one release** (multi-wave
session), which is orthogonal and faster to validate. This lead comes after
as an improvement to the composition of each wave.

When multi-wave works, the bench for this lead:
- 1 run without burst, aim 0x670 → confirm the safe miss
- 1 run with 1 burst, aim 0x670 → observe if N changes
- 1 run with 3 bursts, aim 0x670 → observe convergence
- compare the c5 of each run to trace where the burst carved
