# Copy wave statistics: corpus 2026-12-09 and 2026-12-10

> **Caveat (2026-12-14).** The 16 P3 copies shot cold (`f=0`, `n=f+7`) are structural misses (WAVE-30/WAVE-32): exclude them from placement statistics; the law `n = f+9` holds in the warm state.

> **Reconciliation of 2026-12-14.** ALLOC-72 is reconciled on this corpus: **343 raw charges** (341 on n=3..13
> + 2 at n=0), 290 charges on 49 runs after deduplication; the original "345" was a double count of the
> two `n=0`, and the n=3 step is `0x8f0`, not `0x950`. The run totals in this document reproduce within
> ±1-2: the method does not specify whether charges are counted before or after deduplication, nor how
> n=0 charges are handled; see ALLOC-72 for details.

The numbers behind `WAVE-29`, `WAVE-30`, and `ALLOC-72`. Recorded on the evening of 2026-12-10 from the logs
of both days. No console was touched: everything comes from `logs/`, and the method is at the top
so the measurement can be replayed.

## Corpus and method

`logs/20261209-*.log` (111 files) and `logs/20261210-*.log` (238), 349 files total, 4 of them empty. Deduplication by
pair `(packet, arrival free)`, which separates the `relay`/`-persist` pairs of the same run → **327 unique
runs**, including **291 `Solver probe`**.

Two log formats coexist and are not read the same way:

| generation | window marker | shot lines |
|---|---|---|
| late (09) | `e3 mix 71: delta=... front` | `7 sweep: fTry=`, `7 wave: charge=`, `7 trigger:` |
| early (10) | `window start=... front@71` | `Sweeping f=`, `Checking the dose:`, `Triggering the copy:` |

The 09 corpus writes no `window` line: its fronts are read from the `mix` lines, and only
for the late chain. The 10 corpus writes no `mix`.

## Funnel

| day | runs | front at drain | victim placed | wave armed | copy shot | hit |
|---|---:|---:|---:|---:|---:|---:|
| 2026-12-09 | 94 | 60 | 0 | 8 | 5 | 0 |
| 2026-12-10 | 189 | 128 | 43 | 41 | 36 | 0 |
| **total** | **291** | **188** | **43** | **49** | **41** | **0** |

A **present** front is an upstream gatekeeper: 39/128 runs with a front place a victim (30%)
against 4/61 without a front (7%). Its **index** does not discriminate anything downstream (`ALLOC-71`).

## The dose scale

Across 345 sweep charges, the measurement is not continuous: it falls on steps spaced by
`0x330`, and the difference from the formula is jitter of `0..0x150`.

```text
charge = n × 0x330 − 0xA0        →   n = (charge + 0xA0) / 0x330
```

| n | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| step | 0x950 | 0xc20 | 0xf50 | 0x1280 | 0x15b0 | 0x18e0 | 0x1c10 | 0x1f40 | 0x2270 | 0x25a0 | 0x28d0 |
| measurements | 3 | 17 | 75 | 16 | 44 | 20 | 87 | 7 | 28 | 3 | 43 |

Off-step values are the same levels plus release jitter: `0x1610`/`0x1680`/`0x1690`
= n=7, `0x1c70`/`0x1c80`/`0x1ce0`/`0x1d60` = n=9, `0x29a0`/`0x2930` = n=13.

**Measurement collision.** `0x1000 = 5 × 0x330 + 0x10`: one page equals five chunks within 16 bytes,
under the jitter. The counter therefore cannot distinguish "one page + k chunks" from "k+5 chunks without
a page". The band `GATE_BANDS = [0x1500, 0x2100]` covers n = 7, 8, 9, 10; the aim accepts only one of them.

## The dose law

Across the 85 attempts in which all workers park, `n − f` takes only five values, and two
account for 80: **+7 (43 times)** and **+9 (37 times)**, 2 chunks apart, `0x660`, never a value
between them. The three remaining cases (n=4 ×3, +6 ×1, +8 ×1) are edges.

With the aim model (`T_hit = f + 4` chunks held, plus the 5 of the trigger), `n = f + 9` is the
right dose and `n = f + 7` is the short shot by two chunks.

| config | runs | n=f+7 | n=f+9 |
|---|---:|---:|---:|
| late chain of 09, last attempt of a descent | 3 at f=0 | 0 | 3 |
| P1 (12-10, 09:21→12:54) descent 6→0, last attempt | 6 at f=0 | 0 | 6 |
| P2 (13:25→15:08) ascent 0→6, two repetitions | 14 at f=0 | 9 | 5 |
| P3 (15:29→20:35) single cold shot | 11 at f=0 | 7 (+3 at n=4) | 1 |

In P2, where the code does not change from one attempt to the next, `f=0` (first attempt of the run) reads `n=7` nine
times out of fourteen, and `f=2`/`f=4` (preceded attempts) read `n=f+9`. The tie-breaker is whether an attempt has predecessors, not the code version.

## The 41 copies shot

The copy is sent on the **last** attempt of the sweep: the `Checking the dose` line repeats the charge of
that attempt, verified on 41/41 runs.

| config | copies | dose at shot | n at shot |
|---|---:|---|---|
| 09, descent 6→0 | 5 | 0x1c80 ×2, 0x1c10, 0x15b0, 0xf50 | n=9 ×3, n=7, n=5 |
| P1, descent 6→0 | 12 | 0x1c10 ×5, 0x1c80, 0xf50 ×4, 0xc20 ×2 | n=9 ×6, n=7, n=5 ×4, n=4 ×2 |
| P2, ascent 0→6 | 8 | 0x28d0 ×2, 0x2270 ×2, 0x18e0 ×2, 0xf50 ×2 | n=13 ×2, n=11 ×2, n=8 ×2, n=5 ×2 |
| P3, single cold shot | 16 | 0x1610 ×5, 0x1680 ×3, 0xcf0 ×2, 0xc20, 0x1100, 0x1d60, 0xf50, 0x30 ×2 | n=7 ×8, n=4 ×3, n=9, n=6, n=5, n=0 ×2 |

P2 shoots at `f=6`: the ascending sweep ends on the most expensive attempt. Out of the 41 copies, **10
carry n=9**: 3 on 09, 6 in P1, 1 in P3 (a `0x1d60`, at +0x150 jitter). The config deployed in
the evening therefore counts one, and it is an edge case.

The copy response code sorts low doses without instrumentation: `0x7` (3 runs) and
`0x2eea02` (4 runs) appear only on charges < 0x1000; `0x2eec02` covers all the rest.

## Tested correlations

Per attempt (n = 345, 48 runs), Spearman ρ:

| indicator | vs charge | vs in-band |
|---|---:|---:|
| full parking | **+0.69** | +0.20 |
| f | +0.32 | **−0.24** |
| holdUs | +0.32 | −0.10 |
| free at shot | +0.10 | −0.05 |
| drains (`mixLights`) | +0.07 | −0.07 |
| front of drain | **0.00** (n=312) | +0.01 |
| front of victim | **+0.03** (n=237) | +0.04 |
| c4 / c7 at arrival | +0.04 / +0.07 | +0.02 / −0.04 |

The front, drains, c4, and c7 are **run** values repeated on each attempt: their n
inflates with the number of attempts in the run and their ρ is only indicative. The next line, per shot run,
is the clean measurement.

Per shot run (n = 41): drain front +0.04 (n=37), victim front +0.10 (n=33), drains +0.12 (n=36),
c4 −0.02, c7 −0.03.

Splitting by phase flips the signs: drain front +0.38 in P1 against −0.21 in P3, drains
−0.31 against +0.52, which disqualifies these variables as predictors, not only as gates.

The only front signal that survives the split, and it is not worth a decision: in P3, a victim
front below 32 lights gives 2/6 shots in the band, against 6/9 above it (Fisher ≈ 0.3, and 3 of the
6 runs share a boot).

## What the corpus cannot tell

- **No success label.** 41 copies, 0 hits: everything above measures dose, geometry, or
  parking, never the hit. The correlations are on proxies, and the only verdict that
  counts remains `readback`.
- **Phase confounding.** Each config changes the sweep, the shot attempt, and the code path at the same
  time. P1 and P3 differ in sweep direction and number of attempts as much as in
  heap state.
- **Chained runs share state.** `fsp-srv` survives the game reboot: two consecutive runs
  are not two independent draws, and the clusters of neighboring fronts (30, 30, 31) come from that.
- **The dose line is late.** `Checking the dose` reports the last attempt; any statistic
  read on that line measures the sweep config, not the best attempt of the run.
- **Jitter rules out carve.** No `cmd 1009` reading can prove that a page was carved rather than five chunks consumed.
