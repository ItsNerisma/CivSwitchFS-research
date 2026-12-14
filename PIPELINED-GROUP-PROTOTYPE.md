# Prototype: pipelined reservation group

`PIPELINE-GROUPE-01` · 2026-12-12 · **design, then S0 prototype committed on branch `backup/pipeline-s0-20261212`, never merged, `COPY_PIPELINED_GROUPS` off by default**

Objective: keep the seven copies in a single wave (~0.3 s) while giving each copy
a fresh reservation run, the only known condition for its copy buffer to land at
the calibrated distance. Context: [`HANDOFF-SEVEN-COPIES-ONE-WAVE.md`](HANDOFF-SEVEN-COPIES-ONE-WAVE.md),
`RELEASE-AMORTIE-01` and the two refutations of 2026-12-12.

---

## 1. What the geometry imposes

```text
release (59 × 0xD0)  →  run of 0x2FF0 under the array
guards (8 × 0x330)   →  carve 0x1980
copy buffer          →  chunk 0x330, at 0x1670 from the array  (= the aim of the rung)
```

Three consequences, all verified by the runs of 2026-12-12:

1. **One release per copy.** One run carries one calibrated copy chunk; the second chunk
   shifts by 0x330 and its header lands at `array + 0x330`.
2. **The guards must re-carve per copy.** Without their 0x1980, the run leaves 0x2FF0 free and
   the aim exits the payload (0x1800). The carve is therefore part of the aim, not only of the dose.
3. **`RenameFile` consumes its source.** Re-parking requires two alternating packets (S→D then D→S),
   each restored from its backup before reissue (`MCPY` in the worker program).

## 2. What remains open

- **Does the run reform at the same place** when a second group is allocated then freed after
  the first? Nothing proves it. This is the central hypothesis of the prototype.
- **The guard chunks must be returned between two copies.** They are held by the commit queue
  (~6 ms per write, WAVE-35). Since the copies are spaced ~40 ms apart, the queue has time to
  drain; but 4 guards × 7 copies = 28 renames on a single queue, that needs measuring.
- **Cost of reopening.** 59 `cmd 1200` ≈ 11 ms per copy (measurement `RECHERCHE-COURSE-GROOMING`
  §3.3: 128 objects in 25 ms). It must fit within the latency of a copy, otherwise it adds to it.

## 3. Architecture

The main thread is available: `executeWave` polls the worker frames in a JS loop, without blocking.
That is where group opening is wired in.

```text
main thread (executeWave poll loop)
  reads copyGateC[k] (memory)          copy k has replied
  opens group k+1 (59 cmd 1200)        ~11 ms
  patches release packet k+1           handle = session of group k+1
  patches the arg of send k+1
  SIGNAL(groupReadyGate[k+1])

role 9
  for each copy k : WAIT(groupReadyGate[k]) → SEND(release k) → SIGNAL(releasedGate[k])

guards (7, 8, 10, 11)
  for each copy k : WAIT(releasedGate[k]) → SLEEP(dose) → MCPY(packet, backup) → SEND
                     alternating packets A (S→D) and B (D→S)

trigger (12)
  for each copy k : WAIT(releasedGate[k]) → WAIT(guardLaunchedGate[k]) → SEND → SIGNAL(copyGateC[k])
```

Imposed order: `copyGateC[k-1]` → group k → `releasedGate[k]` → guards k → `guardLaunchedGate[k]`
→ trigger k → `copyGateC[k]`. No cycle.

## 4. Breakdown

| stage | content | what the run proves | stop if |
|---|---|---|---|
| S0 | `onPoll` in `executeWave`, groups opened on the fly, 7 release packets, `groupReadyGate`, role 9 in a loop. Guards unchanged (a single carve). | per-copy release passes, the wave joins, the release codes are good, no deadlock | the wave does not join or a release returns something other than 0 |
| S1 | guards in a loop per copy, alternating packets, `guardLaunchedGate[k]` | the geometry is reformed: `readback=aliased` | two runs at 0x1670 return `original` |
| S2 | `dose`, `tails` and `shape` per copy in `analyzeWave` | the gates measure each copy instead of the last | - |

Stage S1 is the only one that answers the gain question: if the alias lands, the form holds in
~0.3 to 0.4 s against 1.4 to 2.1 s. S0 alone only costs the wiring.

## 5. Risks

- **Run position.** Seven live groups occupy the class 42 slabs; the release of group k
  does not necessarily form the same run as the release of a group opened just before the wave. If
  S1 fails, the variant is to open only *one* group ahead (double buffering rather than 7).
- **Commit queue.** If the guard chunks are not returned between two copies, the run is
  consumed and the aim drifts. The symptom is a `dose` that drops copy after copy.
- **Diagnostics.** `collectSpans` and `analyzeWave` read one send per role; seven copies per
  carrier and four guards at seven renames require the same overhaul as the one done for
  the carriers during the move to K = 7 (`firstSendIndices`).

## 6. Prerequisites

- Dedicated branch: the shipped form is committed at `2eb160b`. `COPY_PIPELINED_GROUPS` lives only on branch `backup/pipeline-s0-20261212` (neither `main` nor `test/determinism`), prototype on backup branch, off by default, never merged.
- One boot per run, `BENCH_STOP_AFTER = "alias"`, one shot at 0x1670.
- Success criterion: `Cache alias readback=aliased` with `elapsed` under 0.6 s.

## 7. S1 result (2026-12-12)

The prototype runs end to end, without hang or deadlock, and returns `original` twice.

```text
logs/20261212-223209-950Z.log   gate=accepted · 7/7 · dose=4/4(8ch) · 0.5 s · readback=original · miss=total
logs/20261212-223236-698Z.log   gate=accepted · 7/7 · dose=4/4(8ch) · 0.5 s · readback=original · miss=total
```

What was paid along the way, and remains true for S2:

- **Groups do not open from the poll loop.** The first attempt blocked the main
  thread in `openReservationGroupCycle` during the wave: no more poll, so no more 15 s timeout,
  so no more cleanup. The seven groups now open before the wave (~11 ms each).
- **The trigger must cover the phase.** `firstSendIndices` gave each non-carrier role its
  *last* send: the trigger covered only copy 6 and `dose` fell to 0/4. The trigger and the
  guards now take their first send; only role 9 stays on the last (its pin/clear/pre probes open the plan).
- **`shape` and `no-abort` measure the delivered schedule, not the copy.** In the pipelined form the
  trigger leaves after the release and the first guard rename: the canary and the commit have already
  replied (`abort=1,1,1`). The two gates are neutralized for `COPY_PIPELINED_GROUPS`, the
  samples remain in the `WAVE STATE` line.

And what remains open:

- **The aim law does not hold.** The release of each group does form a run, the guards there do
  carve 8 chunks (`dose=4/4` at each copy, canonical codes everywhere), but the trigger chunk
  does not land at `array - 0x1670`: `miss=total`, original page intact. Seven live groups,
  that is 413 class 42 objects, move the run relative to the form measured with a single
  group. That is the "run position" risk hypothesis, confirmed on the symptom side.

Conclusion: the time gain is real (0.5 s against 1.4 to 2.1 s) but it is useless as long as
the geometry is not re-derived. S2 must measure the run position copy by copy (c5/c9 counters
before and after each release) and deduce the copy aim from it, or open only one group ahead. The prototype stays behind `COPY_PIPELINED_GROUPS`, off by default, prototype on backup branch (`backup/pipeline-s0-20261212`), never merged (neither `main` nor `test/determinism`).
