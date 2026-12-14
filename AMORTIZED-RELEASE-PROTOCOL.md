# Protocol: one release for seven copy waves

> **REFUTED on 2026-12-12.** The amortized release session reads `readback=original`, `N = 7` is refuted
> on this build and the code ships `COPY_RELEASE_EVERY_N_STEPS = 1` (src/core/config.mjs:1332;
> HANDOFF-COPIES-UNE-VAGUE §release).

`RELEASE-AMORTIE-01` · 2026-12-12 · **implemented, not measured** (at the time of the protocol, refuted
for `N = 7`, see the banner)

Production writes the alias header in seven steps, and each step pays for its own group cycle:
open 59 reservations on a fresh session, release them in the wave, close the group. Seven cycles per
attempt, six of them for nothing if the seven steps pass on the first try.

`COPY_RELEASE_EVERY_N_STEPS` lets the release of a single group serve N accepted steps.

## What the knob changes

```text
per step, today                  with N = 7
──────────────────────          ──────────
dirty write 7 MiB               dirty write 7 MiB      (per wave, unchanged)
reset frames → wave             reset frames → wave
open 59 reservations   ×7       open 59 reservations   ×1
release in-wave (W9)   ×7       release in-wave (W9)   ×1
close group            ×7       close group            ×1
```

The gain is the group cycle, **not** the wave: the dirty write, the commit and the join remain per
step, because the commit write queue is what parks the guards (WAVE-35).

Two mechanisms carry the knob:

- **The release-free wave must raise `groupReleasedGate` itself.** The guards and the trigger
  wait for it, and role 9 raises it after its `send`. A second plan set
  (`buildPlans({releaseFree: true})`) keeps role 9's three counter probes (without them
  `preReleaseUsed` falls to `null` and the `pre-release-below-minimum` gate rejects the wave) and
  replaces its release send with the signal.
- **A rejected step pays for its own release.** The run that a release materializes is consumed by
  the wave that fired on it: a retry on an exhausted run would fail on placement, not on what
  it measures. The retry therefore opens a new group, which brings the cost back to today's.

The two plan sets share the packets: only the frames and their backups are built twice (~26 pages).

## What the run must read

Per step, the existing line is enough:

```text
Memory alias step 3/7 accepted after 1 waves · margin=… · cache=0x650 · trigger=0x2eec02
```

The log also carries one line per step, which says the form that ran:

```text
Copy group: step 1/7 opens its own group and releases it.
Copy group: step 2/7 rides the release of step 1/7.
Copy group: step 4/7 retries on its own group and releases it.
```

| field | what it says |
|---|---|
| `accepted after 1 waves` | the step passed its first wave: the amortized release served |
| `accepted after 2+ waves` | the release run was exhausted or placement failed: the retry paid for a group |
| `trigger=0x2eec02` | the expected reply code of the copy, identical to today's steps |
| `cache=0x…` | `preReleaseUsed`: ≥ `FIELD_MINIMUM_CACHE_HELD` (0x2600), otherwise the gate says so |

The knob succeeded if the seven steps are accepted at wave 1 **and** the final readback
installs the alias (`readback=aliased`, `7/7 steps`), with a step time lower than that of the current
form: the reference of 2026-12-07 is `1.6s` for 7 steps, ~215 ms per step.

## The protocol

1. **Normalized boot** as in [`DECISIVE-RUN-PROTOCOL.md`](DECISIVE-RUN-PROTOCOL.md) §protocol, and
   always: do not chain two runs in the same boot, the heap state is shared (ALLOC-51).
2. **Stop after the alias.** `BENCH_STOP_AFTER = "alias"`: the attempt stops at the readback, without
   discovery or promotion, and does not move the heap of the next attempt. Six attempts per run
   (`BENCH_ATTEMPT_LIMIT`), a single boot.
3. **One run per boot**, `npm run send -- --save-logs <console-ip>`.
4. **Record** the seven `Memory alias step N/7` lines of each attempt, the
   `Safe shot read back` lines of the ladder and the final `Cache alias installed` line.

The two lines armed in [src/core/config.mjs](../src/core/config.mjs):

```js
var BENCH_STOP_AFTER = "alias";        /* was "off": revert before any promotion run */
var COPY_RELEASE_EVERY_N_STEPS = 7;    /* was 1: the product, one release per step */
```

N = 7 was armed at the time of the protocol because the retry pays for its own release: if the released run does not survive
the next wave, the step is rejected, opens a new group and moves to its wave 2. Installation
still succeeds, two waves per step at worst, and the log names the step where the run died.

## What the ladder spends

`SHOT_PLAN_MODE = "ladder"`, 4 guards = 8 chunks, `LADDER_CONFIRM_SHORTS = 2`:

| attempt | aim | guards | expected reading |
|---|---:|---:|---|
| 1 | 0x670 | 4 (8 chunks) | short by construction: the run makes 3 pages, its aim is 0x1670 |
| 2 | 0x670 | 4 | second short, the rung is confirmed and the ladder climbs |
| 3 | 0x1670 | 4 | first shot that can alias (rung measured 7/8 on 2026-12-05) |
| 4-6 | 0x1670 | 4 | held by `LADDER_HOLD_AFTER_HIT` after a hit |

Two stops that count as data: a `displaced` readback ends the run
(`STOP_ON_DISPLACED_READBACK`: the run made 2 pages), and an attempt without readback does not climb
the ladder; a broken mechanism would leave the six attempts at 0x670.

## What the run cannot say

- The time gained per step is not the only reading: three boots are worth more than one, and the
  variance of the group cycle (session, domain, 59 objects) is not measured here.
- A success at N = 2 does not prove N = 7: between the two, the only thing that changes is the number
  of waves sharing the same released run.
- A failure does not say *where* the run was taken: neither the free counter (ALLOC-82) nor the readback
  names the scratch chunk. The page placement probe will be needed to decide between
  "run consumed" and "run shifted by one page".
