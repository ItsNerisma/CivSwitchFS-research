# Handoff: the seven copies in a single wave

State as of 2026-12-12, end of session. All work described here is **uncommitted** in the
`CivSwitchFS` tree, branch `main`.

## The goal

Install the 18-byte alias header (7 zeros) in **a single wave** instead of seven.
Each wave costs a 7 MiB dirty write, a commit, a reservation group and a join:
~265 ms per step, or ~1.9 s for the seven. The compressed form pays all of that only once.

The intermediate objective, achieved: that the copy wave be **functionally correct**
before talking about placement or time savings.

## Resumption of 2026-12-12: writes no longer go through write8

Step 1 below is done, not yet exercised on the console. `writePieceToBuffer` now writes
64-bit words (`write64`, via `payloadWordAt`) and the 0x42 padding too
(`fillBufferWithFiller`); only the 0 to 7 bytes that do not fill a word remain on
`write8`, so that the write stops exactly at the end of the piece. The buffers come from
`allocPage`, aligned 0x1000, and the offsets are multiples of 8.

```text
                          before       after
per 0x800 piece           2048 write8  256 write64
7 copies × 3 pieces       43 008       5 376      (÷8)
shipped form (5 pieces)   10 240       1 280      (÷8)
```

The fix does not touch the content: the host test `test-payload-split.mjs` verifies byte by
byte that the `/..\` header, the tail and the 0x42 filler land at the same place, and that no
write exceeds the slot the descriptor declares. This test incidentally revealed that its fake
buffers overlapped (0x9000 and 0x9010 for 0x800 chunks): the order of `write8` masked the
overlap, the 64-bit words exposed it. The test buffers are now spaced 0x2000 apart.

`test-marker-offset.mjs` received the same `write64` mock that re-splits into bytes. `npm run check`
is green (29 tests, 0 failures) with `COPY_SENDS_PER_WAVE = 1`; the bench setting is reset to 7.

**Pre-filling the buffers with 0x42 a single time at setup was set aside for now**:
at K=7 there is only one wave, so it moves the cost without reducing it (5,376 calls at setup
against 5,376 in the wave). It pays only for the shipped form, where it would replace 7 × 1,280
calls with a single setup.

## First run of the compressed form: the wave works, the shot misses

`logs/20261212-194112-826Z.log`, session `copies-write64`, one run, aim 0x1670, fresh boot.

```text
Copy replies     w2 0x320002 ×7 · w3 0x320002 ×7 · w12 0x2eec02 ×7   (21/21)
WAVE STATE       7 · gate=accepted · dose=4/4(8ch) · trigger=0x2eec02
Installation     7/7 steps · 1 wave · elapsed 0.3 s   (shipped form: 1.6 to 2.2 s)
Readback         original · miss=total · slots=1/1 intact · displaced=0
Cleanup          handlesClosed=17/17 · STATE IS SAFE TO RESTART
```

- **No more crash, no more hang in preparation.** Suspect #1 (43,008 `write8`) was the
  right one. The run goes to the end: pin, candidate, copy, readback, cleanup.
- **The wave is functionally complete**: the 21 requests leave, the 21 replies are
  the canonical codes, the dose is full at trigger start, and the installation is
  `accepted` then `7/7 steps`. This is the first time that this readback runs on this form.
- **The shot misses cleanly**: `original`, `miss=total`, no slot displaced. The marker
  is not where the candidate expects it; nothing was corrupted.

The miss cannot be attributed to compression with a single sample. The same shot
(run 3 · 4 guards · aim 0x1670) in shipped form, on the 12:26 boot, returned `aliased`,
`aliased`, `aliased`, then `original` in four attempts: the shot has its own variance, and
a fresh boot has a different landscape.

### Three attempts on one boot (`copies-3x`, 2026-12-12 20:44)

The session chained three runs without reboot (`the loader already answers, sending now` each
time), so three attempts on the same landscape, each with a fresh ladder starting at
`index 1` = run 3 · 0x1670.

```text
run 1  7/7 steps · 1 wave · 0.3 s · readback original   (pin 1 wave)
run 2  unqualified pin in 3 waves: no copy fired, no readback
run 3  7/7 steps · 1 wave · 0.3 s · readback original   (pin 2 waves)
```

With `194112`, that makes **three consecutive `original` readbacks** on the compressed form,
all at 0x1670, all with `dose=4/4(8ch)`, `slots=1/1 intact` and `displaced=0`. Run 2 is a
pin failure, not a copy measurement.

What this does not say: three attempts on a single boot are not worth three boots, and the
shipped form was not fired on that boot. The next test is therefore an **A/B on the same
boot**: one attempt in shipped form (`COPY_SENDS_PER_WAVE = 1`), one in compressed form
(`= 7`), same aim 0x1670. If shipped hits and compressed misses, compression changes
placement; if both miss, it is this boot that is not at N=3.

Mechanism suspected if the A/B indicts the form: the seven copies fire in ~0.3 s and each copy
allocates then returns a destination of `aim + 19` bytes in the FS heap, whereas the shipped
form interleaves a 7 MiB dirty write, a commit and a release between two copies. The aim law
was calibrated with this churn; without it, the destination of the 7th copy may land elsewhere.

### The A/B settled it (2026-12-12 21:18, one boot, two back-to-back runs)

Same boot, same shot (run 3 · 4 guards · 0x1670), same `start=0xb4000` and `before-alias=0x78000`
in both runs:

```text
K=1  aliased   · 7/7 steps · 7 waves  · 1.4 s · bytes=5000000000000000…
K=7  original  · 7/7 steps · 1 wave   · 0.3 s · slots=1/1 intact · dose=4/4
```

**Compression changes placement, not transport.** Both runs install 7/7 and get the full dose;
only the form decides the result. The mechanism is therefore not the aim law alone, nor the
destination: it is the **order of application** of the seven steps.

The header installs one NUL per copy, the steps go from longest to shortest, and each step
rewrites the shared prefix. A longer step that lands after a shorter step rewrites the
`42` over the zeros already laid down: the header is destroyed, hence `miss=total`. In shipped
form, it is the **wave join** that guarantees `effect(k)` before `send(k+1)`. The gate chain
guarantees only the order of the **sends**: `f2` and `f3` may have a copy ahead of the
trigger, so step 3 may be applied after step 5.

Candidate fix, one more gate: the trigger signals `copyGateC[k]` after its send of
copy k, and the first carrier waits for `copyGateC[k-1]` before sending copy k. The three
writes of a copy are then grouped in the FS queue, and the FIFO queue preserves the order
of the steps. The gate block has room: `copyGateA` +0xC00, `copyGateB` +0xD00,
`heldReadyGate` +0xE00, `copyGateC` +0xF00 (7 words).

> **Note (WAVE-40, WAVE-48).** WAVE-40 measures that the trigger starts AFTER completion of the
> guards (`copyUs` 4653 µs > `doneUs` 4576/4555); WAVE-48 measures 54% freezes on in-frame
> release, the safe form is the payload shot.

### Two fixes tried, two failures (2026-12-12 21:21 and 21:22)

1. **`copyGateC`**: the trigger signals a step boundary after each copy, the first
   carrier waits for it before sending the next. Host test extended (`test-guard-plan.mjs`
   checks `WAIT copyGateC[k-1]` and `SIGNAL copyGateC[k]`), `npm run check` green, then run:
   `7/7`, `0.3 s`, `readback=original`. The order of the sends was not the cause.
2. **200 ms gap per copy** (`COPY_STEP_GAP_NS`), to let the commit write queue
   drain as between two shipped waves: `7/7`, `1.7 s`, `readback=original` again. So it
   is not a queue timing problem either.

Both runs keep `miss=total`, `slots=1/1 intact`, and the candidate page **intact**:
the read at `ALIAS_OFFSET` returns the same `61df…` as after cleanup, and rereading on
fresh storage returns the original prefix `5000…`. The copy did not land in the candidate
page at all; it is not a corrupted header, it is a different placement.

Conclusion: what remains as a difference between the two forms is the **7 MiB dirty write
plus its commit per step** (six fewer in the compressed wave). Protocol
`RELEASE-AMORTIE-01` already says it: "the dirty write, the commit and the join remain per step".
Placement depends on it, not just guard parking. **K > 1 is refuted on this build**
until the aim law is re-measured for this form.


### Why it cannot work: the geometry of the run

The trigger copy buffer is not the payload: it is a **class-42 (0x330)** chunk taken
from the free run that W9's release just created under the descriptor array. The aim is
the distance between this chunk and the array, and the normalizer overflow crosses this distance
to place the 18 bytes on the entry.

```text
run freed by W9 : 59 × 0xD0 = 0x2FF0
low ────────────────────────────────────────────────────── high
[ guards 8 × 0x330 = 0x1980 ][ copy 0 ][ free 0x1340 ][ array ]
                              └────── 0x1670 = aim ──────▲
                                                        header
```

`0x2FF0 − 0x1980 = 0x1670`: the run leaves exactly the rung's aim above the guards.
Now each copy takes the next chunk, and the piece reassembly buffers (0x301, same
class 42) take the same chunks when they are dispatched after the release. The headers
of copies 1, 2, … therefore land at `array + 0x330`, `array + 0x660`, and
`7 × 0x330 = 0x1680 > 0x1670`: the seventh chunk does not even fit in the run.

Corollary: `readback=original` does not mean the entry is intact. The partial header from
step 1 (`42 42 40 01 …`) is there, but it is not a valid descriptor (the offset would be
0x01404242…), so reading at 0x1400000 falls back to the original file.

### Amortized release is refuted too (2026-12-12 20:34, session `release-amortie`)

Three runs, `COPY_RELEASE_EVERY_N_STEPS = 7`, one boot:

```text
run 1  step 1 own group · 2..7 ride · cache=0x5640→0x1660 · readback original · 1.7 s
run 2  step 1 own group · 2..7 ride · cache=0x1660          · readback original · 1.1 s
run 3  step 1 own group · 5 retries · 6..7 ride step 5      · readback original · 1.3 s
```

The seven steps are accepted at wave 1, the groups chain as planned, and the alias never
lands. Release is therefore not only guard parking: **it is what reforms the run**, and one run
serves one copy. Protocol `RELEASE-AMORTIE-01` is refuted on this build,
as `K > 1` was.

What remains possible for the "one wave" objective: **pipeline the group cycle from the
main thread** between two copies (open 59 reservations, release), so that each copy gets a
fresh run without paying the join or the dirty write. That is a design project, not a knob.

## The current form

`config.COPY_SENDS_PER_WAVE = K` (armed at 7) makes the trigger frame carry K copies.

```text
carrier 12 : piece 0 of each copy   (cmd 7)
carrier 2  : piece 1                (cmd 1002)
carrier 3  : piece 2                (cmd 1002)
→ 21 packets, one 0x800 descriptor per send, 7 sends per carrier

chain: frag2 signals copyGateA[k] before its send → frag3 waits for A[k], signals B[k],
       sends → the trigger waits for B[k], sends. The signal is BEFORE the send because a
       send blocks until the FS reply: signaling after would serialize the pieces.

held roles (canary + the 4 dose slots): TICK · SIGNAL(heldReadyGate + 4*role) · SEND.
The trigger waits for all these words then SLEEP(20 µs) before its first copy.
```

A retry is useless in this form: `maxWaves = segments.length > 1 ? 1 : 5` in
`runCopySendsWave`. Replaying would send the same seven copies back.

## What is proven, by the logs

Run `logs/20261212-193447-*.log`, one wave, aim 0x1670:

```text
WAVE STATE: step=7 wave=1 gate=margin>=300 · trigger=0x2eec02 · dose=4/4(8ch)
Copy replies: w2=… paquets=0x320002 ×7 · w3=… paquets=0x320002 ×7 · w12=…
```

- **The 21 requests leave and receive the right code.** The trigger returns `0x2eec02`, the
  canonical code of a successful copy (cf. ALIAS-41). The `cmd 1002` carriers return `0x320002`.
- **The dose is full**: 4 live slots, 8 chunks, with no clock patch.
- `shape`, `tails`, `no-abort` pass.

Three instrumentation bugs were fixed to get there, and they must be known:

1. `collectSpans` read a role's span at its **last** send. With seven copies, the whole
   analyzer looked at the 7th: `dose=0` and `shape` failed regardless of the plan. Fixed:
   `firstSendIndices`, from the first TICK before the first send to the TICK after the last.
2. Carriers reply in **their** packets, not in `REQ[role]`. `resultAt` read
   `REQ[index]` and found `0`, hence a `tails` failure on successful copies. Fixed:
   `input.resultPackets` → `read32(packet + 0x18) & 0x3FFFFF` in `analyzeWave`.
3. `trigger=0x7` was an artifact: the field read the K=1 trigger buffer, unused here.
   `0x7` is the request command word reread for lack of a reply in this buffer (ALIAS-41).

## The margin: do not rely on it in this form

`margin = bottleneck.end − tightest guard`. It returns an absurd value
(861 706 429 µs) in the copy frame: the ticks read are not on the same base. It
measures a relation of the shipped form, and the property it targeted is already covered by
`dose`, slot by slot, at trigger start.

A first fix was attempted (`margin>=300` passes when `dose` is full, only if
`input.collapsedCopies`). It crashed on `dose.liveCount` because `dose` was computed lower
in the function; the computation was moved up before the gates and `npm run check` is green
(29 tests, 0 failures). **This fix has not yet been exercised on the console.**

## The last crash, and what it is not (resolved: the write8 suspect was right, replaced by write64, see above)

Run `logs/20261212-193601-*.log`: the console falls during preparation, after the pin,
before the first copy wave (`copies=0`). This is not the wave: in the previous run,
the same wave had already fired and replied correctly.

The suspects, in order:

1. **43,008 `write8` calls** per wave: 21 pieces × 0x800 bytes written byte by byte
   in `configureCopyFrame`. This is the most likely candidate for a JS loop hang. Go
   through `write32`/`write64`, or through an `MCPY` from a buffer prepared once.
2. `resetWaveState` restores 21 packets + 21 backups, one `MCPY` of 0x1000 each.
3. The 8 abort guard `MCPY`s, whose lengths are patched according to the number of steps.

## Bench knobs armed at the time of the handoff (the config has been 1 since, see below)

> **Note of 2026-12-14.** Knobs armed at the time of the handoff; the config has been `1` since
> (`COPY_SENDS_PER_WAVE = 1`, cf. the bench knobs section, below).

```js
BENCH_STOP_AFTER = "alias"          // reset to "off"
BENCH_ATTEMPT_LIMIT = 1
COPY_SENDS_PER_WAVE = 7             // reset to 1 to ship
COPY_RELEASE_EVERY_N_STEPS = 1
SHOT_PLAN_HOLD_RUNG = false
```

`npm run check` requires `COPY_SENDS_PER_WAVE = 1`: two tests encode the contracts of the
shipped form (`test-shot-plan` on the overlap list, `test-guard-plan` on the plans). Go through
`sed` to re-arm 7 just before a send.

## Useful commands

```sh
sed -i 's/    var COPY_SENDS_PER_WAVE = 1;/    var COPY_SENDS_PER_WAVE = 7;/' src/core/config.mjs
npm run session -- --label <slug> --runs 1 --grep "Copy replies|readback=|ATTEMPT STATE|STATE IS SAFE|dose=|gate rejects" <console-ip>
```

Run the session in blocking mode, and read `logs/<stamp>.log`: `Copy replies` gives the codes per
packet, `WAVE STATE ... dose=` the dose, `DIRECT ALIAS SUMMARY` the final verdict.

## Next steps, in order

1. **The shipped form is the only one that aliases**: seven waves, one group per step. Both
   optimizations (one wave, one release for seven) are refuted by runs; the config has
   returned to `COPY_SENDS_PER_WAVE = 1`, `COPY_RELEASE_EVERY_N_STEPS = 1`, `COPY_STEP_GAP_NS = 0`.
2. If the "one wave" objective still holds: design the **pipelined group cycle** from
   the main thread between two copies. Each copy needs a fresh run; that is the only
   architecture that keeps one wave without lying about the geometry.
3. Otherwise, commit the shipped form and close the subject.
4. Fix `hold: true` in `resolveShotPlan` (see pitfalls) before any multi-attempt bench.
5. **Pre-send refusal** (idea validated, not implemented): sample the `roleDoneFlags` of the
   four guards after the `heldReadyGate` and exit by a zero copy length if a
   guard is already done. Three conditions: flags reset to zero (already true, the gate block
   is memset by the reset), read after the signals, refusal = no shot via the
   copy-to-length mechanism of `buildWaveFrames`. Read this patch in full before touching it.
5. **Pre-send refusal** (idea validated, not implemented): sample the `roleDoneFlags` of the
   four guards after the `heldReadyGate` and exit by a zero copy length if a
   guard is already done. Three conditions: flags reset to zero (already true, the gate block
   is memset by the reset), read after the signals, refusal = no shot via the
   copy-to-length mechanism of `buildWaveFrames`. Read this patch in full before touching it.

## Pitfalls learned, not to rediscover

- **A `RenameFile` consumes its source.** Replaying a guard's packet to re-park it
  returns `0x5` and parks nothing. It was `guardCopies`, removed. If re-parking becomes
  necessary, alternate two packets (A→B then B→A).
- **An IPC message carries no more than 0x1000 bytes of descriptors** (`0xCE01` otherwise). That is
  why the three pieces travel in three messages, one 0x800 descriptor each.
- **A send blocks until the FS reply**, but the reply can precede the effect (`cmd 10`
  returns in under 200 µs, cf. WAVE). So simultaneity of the pieces requires several
  threads, and it is the commit write queue, not an artificial delay, that parks the
  guards. Testing an anchor on `bottleneckDone` had been a mistake: `dose` stays 4/4 without it.
- **`payloadBytesForAim` imposes a minimum of two pieces.** At 0x1670 as at 0x670, a copy
  always spans at least two messages.
- **The working tree ladder no longer climbs.** `resolveShotPlan` (src/core.js) carries
  `hold: true` hardcoded, whereas HEAD has `hold: base.SHOT_PLAN_HOLD_RUNG === true`. With a
  `BENCH_ATTEMPT_LIMIT` greater than 1, each short stays on the first rung and the ladder
  never advances. No effect on single-attempt runs, but fix before any multi-attempt bench
  in the same run.
