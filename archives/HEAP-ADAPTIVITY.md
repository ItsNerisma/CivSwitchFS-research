# Placement adaptivity: state, grooming, solver

State as of 2026-11-30, after the 20:18 and 20:23 direct runs. This document replaces the
hypotheses of `llm/DETERMINISTIC_SETUP.md` on offset sweeping, and complements
`DETERMINISTIC_IMPLEMENTATION.md` (which remains the reference for steps S1 to S20). It does
not modify payload behavior.

Sources:

- `logs/20261130-180044-150Z.log`: three attempts, `original`, 7/7 steps.
- `logs/20261130-180616-062Z.log`: three attempts, `aliased`, 7/7 steps.
- `logs/20261130-175104-427Z.log`: the seven ladder offsets, 0/7.
- `logs/20261130-182647-205Z.log` and `logs/20261130-183337-*.log`: failures after degradation.
- `logs/20261130-191812-584Z.log`: direct run, three aliases, transfer function by wave type.
- `logs/20261130-192352-216Z.log`: full direct run, alias, discovery, PID 1.
- `RE note T59`: cache descriptor.
- `RE note T55`: classes, slabs, bins.
- `RE note T56`: 59 group, slabs.

---

## Hypothesis state (20:24)

| Hypothesis | Status | Evidence |
|---|---|---|
| The `pre-release` churn is binary | confirmed | `cache` is `0x4690` or more when accepted, `0x690` to `0x740` when rejected |
| Churn is necessary to land | refuted 2026-12-01 | floor `0x600`, churn `0x690`, 42 waves accepted in a row, alias and promotion in one attempt |
| `counter3` predicts the outcome | refuted | successes at `0x0`, `0x4000`, `0x1d4000` and `0x214000`, known failures between these extremes |
| The direct path reaches PID 1 without campaign | validated | run `192352`, 24 waves, User opened, `fspSrv` kept |
| Warmup moves `counter3` | refuted | flat over 6 waves, three attempts, run `191812` |
| The pin costs 5 to 7 pages of `counter3` | measured | `h -> p` = `-0x1c000` then `-0x14000`, without return |
| Candidate preparation costs 8 pages | measured | `0x1f8000` to `0x1d8000`, three times |
| One attempt leaks 2 pages | measured | baseline `0x214000`, `0x20c000`, `0x208000` |
| `d` is additive | arithmetic true, mechanics false | `0x310 + 0x500 + 0x1B30 = 0x2340`: chunk residual, rounding remainder, counted cost. Not three contiguous objects |
| Placement is a second factor | open | 31 qualified waves without flip, run `185955` |
| The readback covers the 10 slots | yes since 2026-12-01 | `inspectCandidateCacheAlias` scans the 10 descriptors, slots 1 to 9 pre-primed before the copy; verdict `displaced` and `d = markerOffset - 0x90k` |
| The readback reads the 10 slots on success | fixed 2026-12-01 | it returned at confirmed slot 0; `slots=9/9 intact` now visible, thirteen aliases |
| Blind discovery comes from an eviction | unsupported | continuous yield 0 to 17 links, an eviction would be binary; `aliased` probe at all three points over two runs |

---

## What the runs establish

| Run | Field 3 (`counter3`) | Pin | Warmup | Alias |
|---|---|---|---|---|
| `180044` | `0x98000` | in wave | 0 | 0/3 |
| `180616` | `0x94000` → `0x8c000` | in wave | 6 | 3/3 |
| `175104` | `0x98000` | in wave | 0 | 0/7 offsets |
| `182647` | `0xb8000` | sequential | 6, 0, 0 | 0/3 |
| `183337` | `0xb8000` | in wave | 6, 0, 0 | 0/3 |

Four facts come out of it, and two correct earlier conclusions.

1. **`accepted` does not prove the write landed.** Wave gates measure scheduling window
   quality, not target position. An attempt can spend 12 to 18 dirty waves before learning
   it wrote beside the target.

2. **State is cumulative and the exploit is what degrades it.** Between the successful
   19:06 run and the first 19:26 failure, `counter3` went from `0x8c000` to `0xb8000`.
   The successful run itself moved it: three aliases installed then removed, 69 waves, their
   7 Mio commits.

3. **A game relaunch resets nothing.** `fsp-srv` survives the game relaunch; only a hard
   reboot puts it back in the fresh state. `182647` and `183337` are seven minutes apart and
   share the same `0xb8000`.

4. **Pressure is needed per step.** The run that aliased had 2.05 copy waves per step, the
   one that failed 1.48. The 9 rejections observed over 21 steps are all `pre-release`, none
   `margin`, none `paths`. So the copy plan does not lose its waves on time, it loses them on
   an allocation state, and a `pre-release` rejection is a pressure witness, not waste.

Reading conclusion, 20:20: `counter3` is not a gate. It depends on the boot (cache more or
less cold), it drops with work, and direct run `191812` succeeds 3/3 at `0x1d4000` and
`0x214000`, above all the thresholds we had assumed. What remains solid is the `counter5`
churn measured by `pre-release`, and the fact that it does not guarantee placement.

---

## 20:00 and 20:01 runs: the variable changes

Two runs, same build, same displayed configuration: `mode=canary campaign`, `offset=0x2340`,
`ladder=1`, `warmup=6,0,0`, `pin=wave`. Instrumentation L1, L3, L6 and L7 is active in both.

| Run | Attempts | `counter3` baseline | wave `counter3` | Accepted churn | Outcome |
|---|---|---|---|---|---|
| `185955` | 10 | `0xf0000` then `0xe8000` | `0xd4000` | `0x4690` | 0 flip, 0 alias |
| `190144` | 2 | `0xdc000` then `0xd4000` | `0xc0000` | `0x4690` | 1 flip, alias, PID 1 |

### Churn is binary, but it is measured on `counter5`

All accepted waves are `cache=0x4690` or more (`0x8670`, `0x8690`). All `pre-release`
rejected waves are `0x690`, `0x700` or `0x740`. `cache=` is `held[5] - pre[5]`, so a
`counter5` counter, not `counter3`. The `0x4000` gap is a 16 Kio block passed by that counter
during the window.

Direct run `191812` clarifies the link: all waves that show a `counter3` drop in `pre` are
accepted, but the reverse is false. Accepted waves with `cache=0x4690` or `0x8690` have no
`counter3` drop. The `counter3` channel is therefore a subset of the `counter5` channel, not
its equal. The gate reads only `counter5`, and the `190144` coincidence (`counter3` drop on
waves at `0x4690`) was only a case where both pools allocated the same block.

### Churn is necessary, not sufficient

Run `185955` contains 31 positive waves, many with `win=1` and `churn=0x4690`, and zero
flip. Placement is therefore a second, independent factor, and it is not readable in
`counter3`. This run is a canary placement failure, not a window failure.

### `counter3`: the monotonic hypothesis, refuted since

The reading that followed the 19:xx runs compared baselines and concluded "lower is better",
with a scale per mode. It is kept here for the record, but run `191812` refutes it: 3/3 alias
at `0x1d4000` and `0x214000`, above all the cited values.

| Mode | Known successes | Known failures |
|---|---|---|
| direct | `0x94000` (180616), `0x214000`, `0x20c000`, `0x208000` (191812) | `0x98000` (180044, 175104), `0xb8000` (182647, 183337) |
| canary | `0xd4000` (190144 a2) | `0xdc000` (190144 a1), `0xe8000` and `0xf0000` (185955) |

`counter3` is a boot counter, comparable only within a session, and even there it does not
separate: the three attempts of `191812` have different baselines and all succeed.
`HEAP_STATE_WARN_ABOVE = 0xe0000` is wrong in both directions, too permissive on known
failures and triggered on the `191812` successes. Remove it, or replace it with a relative
measurement.

`state=` remains a useful fingerprint to correlate, not a gate. The gate that has evidence is
`counter5` churn.

### The game reboot changes the state, it does not reset it

The baseline went from `0xf0000` (run 1) to `0xdc000` (run 2) after a game reboot, and run 2
finished completely. But the reboot was not enough: the first attempt of run 2 failed on
churn (`0x690`), and the second succeeded after cleanup and invalidation. The reboot moves
the state, and the attempt boundary also moves it. Neither "a game reboot is enough", nor "it
is useless".

### The full run was in canary mode

`mode=canary campaign`, `pin=wave`, and `warmup=0` on both attempts: warmup is a function of
direct mode. In the successful run, it is the canary campaign and candidate preparation that
brought `counter3` down from `0xd4000` to `0xa0000`. The direct mode conclusions do not
transfer.

### Details of the successful run

- Alias at `counter3=0xa0000`, 8 copy waves for 7 steps, all accepted at `state=0xa0000`.
- One single copy wave rejected: step 2, wave 1, `pre-release`, without a `0x4000` drop.
- Discovery: address verified, 1 metadata page, FSP root verified, User opened, PIDs verified.
- `restore=failed` on the PIDs, and invalidating `/hole/commit_data` returns `0x9f31fc02`,
  non-zero. Two safety points to investigate.

### Consequence for the scope witness

The canary correctly refused run 1, but it cost 13 waves per attempt over 10, about 130
waves for no new information after the first positive waves. A two-positive-wave witness
would have stopped in two waves per attempt. The flip rate per positive wave measured
elsewhere is 50 to 77 %, so two waves miss a correct placement in 5 to 25 % of cases. This
is a trade-off to measure, not to assume.

### Direct run of 20:18: the transfer function

`logs/20261130-191812-584Z.log`, `mode=direct alias`, `warmup=6,6,6`, `pin=wave`,
`offset=0x2340`, stop after alias. Three attempts, three `aliased` aliases.

| Wave type | `b -> h` | `h -> p` | `p -> a` | Permanent effect |
|---|---|---|---|---|
| pin (first wave) | 0 | `-0x1c000` then `-0x14000` | 0 | 5 to 7 pages |
| warmup | 0 | 0 or `-0x4000` | 0 or `+0x4000` | 0 |
| copy | 0 | 0 or `-0x4000` | 0 or `+0x4000` | 0 |
| candidate preparation | out of wave | | | 8 pages |
| attempt boundary | | | | 2 pages |

Four readings.

1. **The 59 group does not touch `counter3`.** `b -> h` is zero everywhere. The group lives
   in the `counter5` pool, not in the content cache.
2. **The pin is the only permanent cost per attempt**: 5 to 7 pages, without return. It is
   the first wave, the one that writes the 7 Mio dirty data and opens the pin.
3. **Warmup is flat on `counter3`.** Six waves, three attempts, no net variation. It
   therefore does not act as a servo on this counter. If it has an effect, it is elsewhere,
   and nothing in this run shows it.
4. **Candidate preparation costs 8 pages**, on each attempt, and the attempt boundary leaks
   2. These costs do not correlate with the outcome.

Direct consequence: `HEAP_STATE_WARN_ABOVE = 0xe0000` would have warned on the three
successful attempts. It must be removed or made relative to the boot baseline.

And the copy cost does not come from `counter3`: 12, 13 then 20 waves, with `pre-release`
rejections at constant `counter3`, followed by an accepted wave at the same `counter3`. The
gate is stochastic on `counter5`, and retries are what cross it.

### Full direct run of 20:23: the path without campaign reaches PID 1

`logs/20261130-192352-216Z.log`, `mode=direct alias`, `warmup=6,6,6`, `pin=wave`,
`offset=0x2340`, stop after promotion. One attempt, 24 waves, and the entire pipeline: alias
`aliased`, 6 candidates, verified address, FSP root, User opened, PID 1, `fspSrv` kept. The
run's question, "does the path without campaign reach PID 1", has a positive answer.

The hard point: `counter3` is `0x4000` at baseline and `0x0` before the alias. The content
cache is saturated, no free page, and the alias works. With run `191812` at `0x214000`, both
extremes of the counter are successes. `counter3` is not an indicator in any direction, and
`HEAP_STATE_WARN_ABOVE` must disappear.

What exhaustion really changes: discovery opens only 6 neighboring storages out of 8
(`storage-open-failed-at-7`), and the address is verified anyway. The state limits discovery
resources, not the alias.

The cost stayed in the gate: 8 waves rejected out of 15, all `pre-release`, all at constant
`counter3`, with `cache=0x690` against `0x4690` or `0x8670` for the accepted ones. Step 5
consumed 6 waves. The A/B on `FIELD_MINIMUM_CACHE_HELD` remains the most profitable
experiment.

---

## The sweep is self-destructive

Three reasons, two of them arithmetic.

**Bounded range.** The marker is limited to `0x27EE` by the payload geometry (5 pieces of
`SLOT_SIZE 0x800`). The gap between fresh and degraded state (`0x8c000` against `0x98000`,
then `0xb8000`) is at least `0xC000`, that is 4.7 times the window. No ladder value can
express it. The sweep covers only micro-shifts, and the only proven micro-shift (the pin,
`0x1B30`) is already handled by construction: the pin is allocated before candidate open.

**Cost that digs the hole.** A ladder tap costs one attempt, that is a pin phase plus seven
copy steps plus cleanup, on the order of twenty waves and their commits. The seven offsets
of `175104` therefore spent about 150 waves in a state they were making permanent. The sweep
cannot cover the shift, and it causes it.

**Signal thrown away.** The real structure is an array of 10 descriptors of `0x90` (`0x5A0`),
indexed by `(offset >> 14) % 10` (T59). A prefix written at `g` lands on descriptor `k` only
if `g = d + 0x90k`. The current readback always reads `ALIAS_OFFSET`, therefore always slot 0.
A landing on slots 1 to 9 is invisible and counted as `original`.

**Inoperative knob.** `0x28000 >> 14 = 10`, and `10 % 10 = 0`. Adding
`ALIAS_OFFSET_BUCKET_BYTES` preserves the bucket index. To change slot, `+0x4000` is needed.
As is, `ALIAS_OFFSET_BUCKETS` tests range coverage, not the link between heap position and
bucket index.

---

## Cache structure and useful arithmetic

According to T59, on the S2 reference qualified on console:

| Offset | Width | Field |
|---|---|---|
| `+0x00` | 8 | logical offset, signed i64 |
| `+0x08` | 8 | size or range, u64 |
| `+0x10` | 1 | flag A (1 in the data descriptor) |
| `+0x11` | 1 | dirty, 0 means clean |
| `+0x12` | 1 | flag C |
| `+0x13` to `+0x1F` | `0xD` | tail not written by the alias |
| `+0x20` | 8 | block base pointer |
| `+0x28` | 8 | block capacity, `0x4000` |
| `+0x30` | `0x60` | key or path tail |

The array has 10 entries of `0x90`, that is `0x5A0`. The lookup uses the range
(`base + readOffset - offset`), not an exact key, so a giant size covers every read in the
same bucket.

Useful formulas:

- bucket of `R`: `((R >> 14) % 10)`, and `R_k = ALIAS_OFFSET + 0x4000k` for slot `k`.
- landing on descriptor `k`: `d = g - 0x90k`.
- with pin, `d = 0x2340`; without pin, `d = 0x810`; the difference equals exactly
  `PINNING_ALLOCATION_BYTES` (`0x1B30`), and `0x310 + 0x500 + 0x1B30 = 0x2340`.
  The addition is exact across two independent runs: the three objects are adjacent in page
  space. The decomposition `0x310` (buffer) + `0x500` (unknown allocation) + `0x1B30` (pin)
  is a hypothesis, not a proof.

  **Corrected 2026-12-01:** the hypothesis fell, and it was badly posed in both directions.
  The allocation tables are now read in clear (see `llm/FINDINGS.md`, "The size classes are
  known"): `0x310` is the residual of the `0x330` chunk minus its header, `0x500` is no class
  and reads as the rounding remainder `0x2000 - 0x1B30 + 0x30`, and the pin takes no chunk at
  all, it reserves two pages. The three numbers remain exact, the "three adjacent objects"
  reading is false. The pinless mode is not the same configuration minus the pin.

Documentation correction: dirty is at `+0x11`, not `+0x10`. The prefix writes `0x01` at
`+0x10` (flag A) and `NUL` at `+0x11`, so the alias is installed clean. This is the code's
intent (no flush on invalidation), but the comments in `src/core/config.mjs` and
`src/core/ipc/storage.js` say the opposite.

---

## What is computable, measurable or out of reach

| Quantity | Status | Basis |
|---|---|---|
| `EXTENT_SIZE` | computed | derived from the marker and `SLOT_SIZE` |
| number of fragments | computed | `ceil(extent / SLOT_SIZE) - 1` |
| size of a `cmd 1200` object | measured once | counter 5 delta |
| pin shift `0x1B30` | measured, stable | two runs, exact delta |
| `d` after a landing | computed | `d = g - 0x90k` |
| bucket and read offset of a slot | computed | `(R >> 14) % 10` |
| working `counter3` band | hypothesis | monotonic per mode, boundary between `0x94000` and `0x98000` in direct, between `0xd4000` and `0xdc000` in canary |
| transfer from waves to `counter3` | to measure | one wave per step, unknown |
| `0x810` without pin | unexplained | an allocation or a slab artifact |
| absolute address of the array | not computable without an inventory | depends on history |
| absolute address of the buffer | not computable | runtime allocation (T55.4) |

What is missing is therefore not a formula on `d`, it is a **transfer function**: how many
allocations move `counter3` by how much, and in which direction. This is measurable in one
session with the counter logged before and after each wave.

---

## Heap grooming catalog

### G0. Budget of the degrading operations

**Mechanism.** Each wave rewrites 7 Mio of dirty data and runs a commit. The successful run
consumed 69 of them before pushing `counter3` from `0x8c000` to `0xb8000`, and this state
does not return without a hard reboot. The lever is therefore not a chunk to place, it is a
number of waves not to spend.

**Observable.** `counter3` before and after each wave, plus the cumulative commit counter.

**Test.** Measure `counter3` before and after an isolated wave, on a fresh state. If a single
wave moves it, the budget is counted in waves and we must win in one attempt.

### G1. Warmup as servo (refuted for `counter3`, direct mode)

`DIRECT_WARMUP_SCHEDULE = [6, 0, 0]` had accompanied a successful direct run, but run
`191812` shows that six warmup waves leave `counter3` strictly flat, over three attempts. On
this counter, warmup is not a servo. If it acts, it is on `counter5` or on allocation order,
and no measurement shows it yet.

In canary mode, `warmup=0`: it is the campaign that shapes the heap, not warmup. Do not apply
this lead to canary without a separate measurement.

**Test.** Log `counter3` after each warmup wave, over three launches. If the relation is
monotonic, warmup becomes computable (`n` waves to reach the target). If it is not, the lead
dies.

### G2. Drain the array class (`0x5A0`)

**Mechanism.** Open enough storages to consume the class's free chunks. When the free-list
is empty, the next allocation carves a fresh chunk in the current slab, or a new slab from
the parent. Draining removes history.

**Observable.** Each new slab is seen on `counter5` or `counter3` by a step of `0x2000` or
`0x3000`. The number of opens before the step gives the free-list depth, without firmware
instrumentation.

**Cost.** N arrays of `0x5A0`, N blocks of `0x4000`, N owners. The heap is `0x480000`, so
about a hundred storages at most.

**Risk.** Each storage evicts the other entries from its array. Cleanup must close all
handles.

**Test.** Open 8 then 16 storages, read the vector after each open, check the step, then try
the alias. If `d` moves, draining moves the class.

### G3. Ballast on class `0xD0` (the group anchor)

**Mechanism.** Keep `k` groups of 59 objects open to consume the parent's 3-page slabs. The
next wave's slab comes from a reproducibly chosen block (smallest fit, tie by address, T55).

**Observable.** `counter3` drops by `0x3000` per slab consumed, to verify.

**Cost.** `59k` objects, `k` domain sessions, nothing else.

**Risk.** Changes the race heap shape. The finding "removing an allocation of 6960 o cancels
the race" shows the sensitivity. And the `cmd 1200` handler is still not located (T46, T57).

**Test.** Ballast of 4 groups, read `counter3` again, try the alias at `0x2340`. If the value
reaches the right band but the alias fails, the correlation is not causal.

### G4. Class reuse between path node and array

**Mechanism.** The path node and the array are both chunks of `0x5A0` (T59). A node freed
just before candidate open is taken in LIFO by the array: the array occupies the node's
chunk.

**Observable.** The canary flip proves the overflow reaches the path node zone. If the array
reuses this chunk, flip and alias become correlated.

**Risk.** The path cache capacity and its eviction policy are unknown. Forcing a release is
not proven.

### G5. Steer the parent bins

**Mechanism.** The parent chooses the smallest fitting block, tie by address (T55).
Allocating and freeing blocks of chosen sizes shifts this choice.

**Observable.** The steps of `counter5` and `counter3`.

**Risk.** We do not choose the size requested by FS, only the number of objects.

### G6. Coalescence

**Mechanism.** Free two adjacent slabs so the parent merges them into a larger block, which
changes the bin chosen next.

**Observable.** A step of `0x5000` on the counters.

**Risk.** Indirect control, coalescence not proven on this heap.

### G7. New slab for the buffer class (`0x330`)

The path buffer is transient, it cannot be held. If the class free-list is a depth-one LIFO,
the buffer always takes the last freed chunk, so its address is stable per boot. This
hypothesis would move the variable to the array, and it is testable: two aliases in the same
boot with different path sequences. If `d` does not move, the buffer is stable.

### G8. Multiple sessions

Opening storages from another root clone adds arrays in the same class, useful to drain
without touching the race session. The existing cross-read shows that each handle holds its
own array, at a distinct position.

---

## Toward a solver

The word covers two very different things.

### Weak solver: a control loop

This is the realistic lead, and it does not need the firmware inventory.

- **observed state**: the 16 counters, pin presence, free-list depth deduced from slab steps,
  the multi-bucket readback verdict.
- **actuator**: warmup waves, ballast storages, 59 groups, the pin.
- **target**: `counter3` in the `0x8c000` band or below, and measured `d`.
- **stop condition**: as soon as the target is reached, or as soon as `counter3` rises (state
  degrades, we stop instead of continuing).
- **oracle**: scan of the 10 buckets, plus the canary witness.

It is a controller, not a symbolic solver. It turns "guessing an offset" into "bringing a
measurable variable into a known band", and each decision is verified on a counter or a
readback.

### Strong solver: predict `d` without measurement

It needs an allocator model: classes (tables `0x1FA18C` and `0x1FA24C`), slabs per class,
LIFO free-lists, parent bins with bitmap and smallest-fitting-block choice (T55). With this
model and the complete inventory of allocations in a sequence, `d` is computable. The blocker
is the inventory: the handlers of `cmd 200`, `1200`, `1002` and `1009` are not located (T46,
T57). Without them, the model produces hypotheses.

Three ways around it, in order of cost:

1. **Tabular model**: learn `vector -> verdict` on real launches. This is not a solver, it is
   a classifier, and it is enough for the gatekeeper and the control loop.
2. **Short-horizon model**: drain the involved classes so each allocation comes from a new
   slab, then compute the new slab addresses from page geometry. History disappears, the
   model becomes short.
3. **Full model**: locate the handlers and replay the allocation sequence. The only path to
   an absolute prediction on an unknown firmware.

### Proposed MVP, off console

A Node script that encodes the classes and slabs of T55, simulates an action sequence,
predicts `d` modulo slab size with explicit uncertainty, then replays the sequences of runs
`180044`, `180616` and `175104` and compares the prediction against the verdicts. If it
explains the three runs, it can search for a sequence that places `d` below `0x27EE`. If it
does not explain them, the inventory is what is missing.

---

## Recommended plan

1. **Log without deciding**: full vector at three instants (attempt start, after each warmup
   wave, before the first copy), plus the verdict and number of steps. Objective: measure the
   G1 transfer function and the cost of a wave (G0).
2. **Budget gatekeeper**, not a state threshold: churn (`pre-release`) and the degradation
   observed between attempts are the only gates with evidence. `counter3` remains a
   fingerprint to correlate, not a decision.
3. **Multi-bucket readback**: implemented 2026-12-01, with pre-priming of slots 1 to 9 before
   the copy. The raw scan alone cannot see the prime on another slot (the prefix rewrites the
   key, not the block pointer) and dereferences `base=0` on an empty slot. Cost: 9 blocks of
   `0x4000` held before the copy, so `d` may shift; the measured slot gives
   `d = markerOffset - 0x90k`.
4. **Warmup: stop investing in it** as long as no measurement shows an effect. Run `191812`
   shows it flat on `counter3`; if it acts, it is elsewhere. Keep `[6,0,0]` or zero, but
   without expecting placement from it.
5. **Scope witness**: one positive wave before the seven copies, stop if the flip does not
   come.
6. **Ballast** (G3) only if the transfer function is monotonic and ballast reaches the band
   without going through waves.
7. **Adjacency**, in parallel: the only lead that removes the race.

Metrics: waves per verified alias, `counter3` per wave, commits per alias, and rate of
sessions stopped by the gatekeeper. A gatekeeper that stops a recoverable session is a cost,
not a victory.

---

## Proven dead ends

**Single-wave signed prefix for the copy path.** It would reduce waves per step, therefore
pressure, and the pressure finding says pressure is what makes the copy land. The signed plan
remains good for the address step, not for the copy.

**Periodic spray.** A period-`0x10` pattern gives the same 8 bytes for the offset field and
for the `+0x20` pointer, so `base = offset`: the read address equals the logical offset,
itself bounded by storage size. The `fs` heap is not reachable.

**Signed prefix as bootstrap.** It requires a target native address, and `src/core/offsets.js`
contains only offsets relative to `sdk_base`, the game SDK.

**Lower the wave cap by prefix, or remove the fragments.** Already refuted by F51, F53 and
the finding "the 4 fragments are indispensable".

**Remove copy rejections.** They are the pressure witness, not waste.

---

## Open questions

- **Is churn necessary?** Lower `FIELD_MINIMUM_CACHE_HELD` to `0x690` on a fresh boot and
  compare alias rate and wave count. This is the only way to know if the gate rejects usable
  waves.
- **What cost in pages per wave type?** Answered by `191812`: pin 5 to 7, candidate 8,
  attempt 2, warmup 0.
- **What does `0x810` contain?** An allocation of `0x500` plus the `0x310` buffer, or a
  single chunk. List the `GetEntryType` handler allocations between the `0x301` buffer and
  the array, with sizes and order.
- **Is the buffer stable per boot?** Test G7.
- **Does the canary flip follow the array?** Test G4.
- **Does ballast move `counter3` without going through waves?** Test G3.
- **What is the second placement factor?** Churn qualifies the wave but does not guarantee
  the flip (run `185955`). Look for an observable correlated with the flip at qualified
  window in `cnt.*`, the timings and `heapDelta`.
- **Is `restore=failed` on the PIDs acceptable?** Do the three identity objects keep the value
  1, and does the retained endpoint stay alive?
- **Why does invalidation return a non-zero code?** `0x9f31fc02` and `0xee71fc02`. This
  proves nothing about safety, but it changes the reading of cleanup.
