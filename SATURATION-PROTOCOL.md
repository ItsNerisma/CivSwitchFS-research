# Saturation bench protocol: load the pages before the sweep

`SATURATION-01` · 2026-12-13 · protocol, code shipped and armed at the time of the bench; the arm has since been disarmed, `SATURATION_LEAVE_C3 = 0`. This document does not touch the console
by itself: the run starts only on explicit request from the operator (repository rule), and
sleep as well as reboot remain the operator's job.

**2026-12-14 verdict: refuted on the loose regime, the arm is disarmed** (`SATURATION_LEAVE_C3 = 0`).
The run `logs/20261214-091835-386Z.log` produced the regime (`before-alias=0x64000`), loaded the full
budget (96 batches, 12288 held objects), and counter 3 did not move by a quantum while the
candidate carve took `-0x18000` in the same window: the class-2 lever does not reach the gauge
(ALLOC-83). The sweep read six shorts, canary intact, without phase shift of the pin or the copies. Arms 2
and 3 of this protocol are dead: any `leave` target is unreachable since the level does not respond
to the lever. The document remains as the record of why, and the anchor point of ALLOC-83.

## What the run measures

The direct chain never misses for the wrong reasons on a fresh session: Z is 2-3, the
`BURST_PAGE_SCHEDULE` sweep touches notches 0-1 and promotion follows (ALIAS-46). The only
**total** failure mode measured is the loose regime: after a sleep, the page-heap returns dozens of
blocks (`before-alias` 1 block → 22-29, PLACE-38) and every page the sweep holds is stolen by a
fragment elsewhere before reaching the run under the array (PLACE-34: eight pages loaded, `d`
did not move, 0/8).

The bench attacks this regime with the same class-2 object but at conditioning dose: **load
held pages until counter 3 reads the target level, before the sweep holds its own**. Fragments are
consumed first (best-fit: smallest block ≥ request), so the remaining pages that the sweep can
remove can only come from the run under V. The sweep then has only one or two notches of
uncertainty instead of an open lottery.

```mermaid
graph TB
    S["Saturation load<br/>128 cmd-400 per page, held"] --> L{"c3 reaches 0x4000 ?"}
    L -->|yes, surviving pages = the run| H["Sweep converges<br/>hit at burst 0-2"]
    L -->|no, survivors elsewhere| M["Six full shorts<br/>sweep exhausted"]
    G["stop=pool-growth-suspected<br/>or named refusal"] --> R["Read, do not chain<br/>on this boot"]
```

The underlying question remains spatial, and no counter reads it (the "buddy order ???" in
[`SHOT-MODEL.md`](SHOT-MODEL.md)): after the load, **are the surviving free pages those of
the run under V?** That is exactly what the readback verdict settles, in both directions.

## What was armed (state of 2026-12-13)

Code shipped on 2026-12-13, `npm run check` green (lint, format, payload 337 986 bytes, 33 host
tests), the arm has since been disarmed, see the banner:

- `openClassPageSaturation` in [src/core/helpers/class-page.mjs](../src/core/helpers/class-page.mjs):
  one session, one owner, batches of 128 objects with counter reads after each. Observable
  stops only: target reached, page cap, short batch (named refusal, everything is closed),
  or level that jumps upward by more than 0x8000 between two batches (the pool growth
  signature, ALLOC-05; the measured jumps are extents, PLACE-37).
- Wired in [src/core/steps/alias.mjs](../src/core/steps/alias.mjs), **after opening the
  candidate and before the first reservation group**: a page loaded before the candidate
  would move array V itself. The entry stays held through the address header copies
  (ALIAS-46) and the attempt cleanup releases it (`CLASS PAGE: … released`).
- [src/core/config.mjs](../src/core/config.mjs): `SATURATION_LEAVE_C3 = 0x4000` (the
  `before-alias` level of the seven shots that hit; brought back to `0` since, see the banner),
  `SATURATION_MAX_PAGES = 110` (the entries table holds
  ~112 pages per session, RECHERCHE-COURSE-GROOMING §3.3). `RUN_INTENT` names the bench and the
  `Settings:` line carries `saturation=leave 0x4000 · max 110 pages`.

Two safety properties to know before launching:

- **A fresh boot pays nothing.** The level there already reads `0x4000`, the load returns `pages=0` and the log
  says `already at the target; the sweep runs unaided`: the attempt chains exactly as in
  production. The bench can therefore remain armed without touching the calibrated path.
- **The load also drains the free class-2 chunks**, so the sweep load check
  (`charged=0x1000` expected per page) passes after it; before it, a fat class-2 freelist
  caused the sweep bursts to be refused.

The cost: ~0.19 ms per object (measured), so 84 pages ≈ 10 700 objects ≈ 2 s of IPC per attempt on
a loose boot, zero on a fresh boot. One more session, far from the deadly cap of ALLOC-65.

## The run protocol

1. **Create the loose regime** (reproducible, PLACE-38): boot the console, launch Civ VII,
   let the menu appear, put the console to sleep, wake it. This is the state that opened
   the page-heap in the `n2-*` sessions.
2. **Check the precondition in the first log**: the `REGIME:` line must read
   `before=0x40000` or more. A boot that reads `before=0x4000` is not the bench (saturation
   logs as a no-op there): the sleep did not take, do it again.
3. **Launch the session** from the PC, with the console remaining in its post-sleep state:

```bash
npm run session -- --label sat-loose --runs 3 <console-ip>
```

The useful grep for the reading:

```bash
grep -E "SATURATION|REGIME:|ATTEMPT STATE|WAVE STATE|USER STORAGE|STATE IS" logs/session-sat-loose-*.out
```

4. **Three runs maximum on this boot** (WAVE-31 protocol), then hard reboot. The three runs
   each reload their saturation (cleanup returns the pages), so runs 2 and 3 measure
   repeatability on the same increasingly loaded state: if `start` rises between runs, it is
   pool growth being paid for (PLACE-37), and that is a reading, not an incident.

A free control already exists in the corpus: PLACE-34 measured 0/8 on this same regime without
saturation. No need to redo it; if a fresh control is wanted, set
`SATURATION_LEAVE_C3 = 0` for one run.

## Reading the log, verdict by verdict

| Log reading | Verdict | Next step |
|---|---|---|
| `SATURATION: N page(s) held · c3=…→0x4000 · stop=target-reached`, then hit at `burst=0..2` | **GO**: the survivors are the run | Production: decide whether to keep the arm armed (no-op on a fresh boot), measure the rate on separate boots |
| Six full shorts, canary intact, canonical `pre=0x4630` | **NO-GO spatial**: the survivors are not under V | Arm 2: `SATURATION_LEAVE_C3 = 0x8000` on a **new** loose boot; if both arms read short, buddy selection does not follow and the lead closes for this build |
| `WAVE STATE` with `pre=0x620` (or waves rejected `window`) | The load broke the wave window (the PLACE-35 signature, unexpected from an object lever) | Stop, record, set `SATURATION_LEAVE_C3 = 0` back |
| `stop=pool-growth-suspected` | The pool grew during the load (ALLOC-05) | The run still measures; do not chain further runs on this boot, the growth is irreversible for the session |
| `saturation-short-batch:…/128` | The real entries cap is lower than documented | Clean refusal, everything is closed; record the batch number, that is the cap measurement |
| `c3` does not drop, `zero-charge` = all batches | The free space of the loose boot is not in the c3 gauge, or the class-2 freelist is fat | Reading to report before any second arm |

The usual health lines remain the secondary judges: `canary=0/7`, `trigger=0x2eec02`,
`STATE IS SAFE TO RESTART` at each run end, `USER STORAGE ACCESS VERIFIED` if the chain goes to the
end.

## What the bench cannot say

- The hit rate **on fresh boots**: saturation is a no-op there, the measurement would be empty. The
  bench only speaks of the loose regime.
- The position of the surviving pages, if the verdict is negative: no counter reads it
  (ALLOC-16/17/18 closed the oracle path on the payload side). The question then goes up to the NRO path
  of CivSwitchNativeLoader.
- The effect on an even more open heap (post-drain, `start=0xd0000`): the 110-page cap may
  leave residue there; it is a possible third arm, not a prerequisite.

## Safety

All refusal paths close their session in place (short batch, lost counters, open error)
and the copy never leaves with an uncounted load: `copyFailureReason =
saturation-…` cuts the phase before the first wave. The attempt cleanup returns the held pages
and the log names them. A freeze during the load (no precedent: the deadly cap of ALLOC-65
concerned the number of **sessions**, and the load opens only one) is handled by hard reboot
as usual.
