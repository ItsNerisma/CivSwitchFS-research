# Counter instrumentation spec

Recipient: the agent implementing it. Objective: measure the transfer function
`waves -> counter3` on the real path, without changing a decision, without adding a
wave, without adding an IPC read.

Design decision: all requested values are **already captured** by
`analyzeWave` (`counterVector: {before, held, pre, after}`) and by `group`. There is therefore
nothing more to read, only to format and log.

Field map, already documented in `src/core/helpers/wave.mjs:836`:

| Field | Meaning |
|---|---|
| 3, 4, 9 | content cache buffer manager |
| 5 | exp heap |

`state=` always designates field 3. That is the convention of the existing baseline line
(`src/core.js:1609`), do not change it.

Forbidden to rename `cache=`: on copy lines, `cache=` is `preReleaseUsed`,
not a counter. It is the easiest confusion to introduce.

---

## L1. Attempt baseline (already logged, to complete)

Status: always logged. Insertion point: `src/core.js`, the function that emits
`"Heap baseline: counter5=..."` around line 1609.

Add two fields, reusing the vector already read and the same format helper as
`counter5` (missing value = `unavailable`):

```text
Heap baseline: counter5=0x3a15c0 · state=0x8c000 · c4=0x0 · c9=0x1f48000
```

Data: `heapBaseline[5]`, `heapBaseline[3]`, `heapBaseline[4]`, `heapBaseline[9]`.

## L2. End of the pin phase and warm-up (always)

Status: always logged. Insertion point: `src/core.js`, `formatDirectPinDetails`
(around line 1023), and `installDirectPin` in `src/core/steps/alias.mjs` to
bring the value back up.

Add `state=` and `c9=` from the **last** `counterVector.after` of the phase:

```text
Pin: waves=2 · warmup=6 · qualified=yes · cost=6960B (expected 6960) · state=0x8c000 · c9=0x1f48000
```

That is the state that enters the copy. If the phase produced no analyzed wave,
write `state=unavailable · c9=unavailable` and do not throw.

Implementation: `installDirectPin` returns a `stateAfter` field (16-element array or
`null`) copied from the last `wResult.counterVector.after`; `formatDirectPinDetails` formats it. Do not reread `cmd 1009` to obtain it.

## L3. Before alias (already logged, to complete)

Status: always logged. Insertion point: `src/core.js:1755`,
`logHeapStateBeforeAlias`.

The function already reads the full vector and only uses index 5. Add the three
fields, separator `;` like the existing line:

```text
Heap before memory alias: counter5=0x39a900; delta-vs-attempt-start=-0x6cc0; state=0x8c000; c4=0x0; c9=0x1f48000
```

## L4. Accepted copy step (verbose)

Status: `verboseLog`. Insertion point: `src/core/steps/alias.mjs:870`,
`formatAcceptedCopyWaveDetails`, at the end of the function.

```text
Memory alias step 3/7 accepted after 2 waves · margin=1259/300µs · cache=0x8690 · trigger=0x2eec02 · state=0x8c000
```

Data: `result.counterVector.after[3]`. If absent, add nothing rather than
`state=unavailable`, to avoid polluting old lines.

## L5. Rejected step diagnosis (verbose, one line per step)

Status: `verboseLog`, a single line per step, the one that already exists. Insertion
point: `src/core/steps/alias.mjs:657`, line
`"Memory alias diagnostics: copy step ..."`, and the line `"Memory alias step ... rejected
after ..."` if it is simpler to reach.

Add `state=` from the step's last `counterVector.after`:

```text
Memory alias diagnostics: copy step 2/7 after 5 waves · gate rejects: pre-release=5 · margin=1092..1538µs · rejects: window=5, cache=0, changed-path=0 · state=0x8c000.
```

That is what links the pressure witness (`pre-release`) to the cache state.

## L6. State chain per wave (verbose, one line per analyzed wave)

Status: `verboseLog`. New line, emitted right after `analyzeWave` and after the acceptance
calculation, in the copy loop, and if possible also in the pin and warm-up loop.

```text
WAVE STATE: step=2/7 wave=3 gate=pre-release c3=b0x8c000,h0x98000,p0x94000,a0x8c000 c5=b0x3a15c0,h0x39a900,p0x39a000,a0x39a900
```

Conventions:

- `b`, `h`, `p`, `a` = `counterVector.before`, `held`, `pre`, `after`, in that order.
- `gate=accepted` when the wave is accepted, otherwise the first key of `rejections`
  alone. If the list exceeds three keys, join with `,` without spaces.
- `step=` is `3/7` for a copy, `pin` for the first pin wave,
  `warmup` for the following ones.
- `wave=` is the attempt index within the step, starting at 1.

That is the line that carries the transfer function: `b -> h` isolates the effect of the group of
59, `h -> p` the effect of the pin and concurrent churn, `p -> a` the effect of the release.

## L7. Attempt record (always, one line per attempt)

Status: always logged, at the end of the attempt, where the attempt result is
assembled (in `runTrackedAttempt` or right after). Read nothing more: use
`ctx.heapBaseline`, the L3 vector, the last `after` of the copy phase,
`aliasReadbackState`, `aliasStepsCompleted` and the already held wave counter.

```text
ATTEMPT STATE: attempt=3 warmup=6 start=0x94000 before-alias=0x8c000 end=0x8c000 alias=aliased steps=7 waves=22
```

That is the line that builds the cross-launch table: state at start, state at copy entry,
state at exit, verdict.

---

## Hard constraints

1. **No `cmd 1009` read added.** The four snapshots already exist. If a read became
   necessary, go through `readAllocationCounters` (two passes), never through a raw
   read: the first pass resets the peaks to zero.
2. **Never a read between `group.held` and `preStats`.** That would break
   `preReleaseUsed` and the `pre-release` gate.
3. **Log after the join**, never between SEND and the return of a wave.
4. **Do not touch the copy path**: neither the number of waves, nor the order of steps,
   nor the gates. Instrumentation observes, it does not decide.
5. **No new wave.** If a line lacks data, write `unavailable`.

## Style

- Log strings are in English, like the rest of the file.
- Separator ` · ` for existing lines, `;` when the line already uses it.
- Hex in lowercase `0x`, without leading zeros, via `toString(16)`.
- No unhandled `null` value: `unavailable`.
- Shared formatters go in `src/core/log-format.mjs`. The two affected local formatters
  (`formatAcceptedCopyWaveDetails`, `formatDirectPinDetails`) stay where they are.
- After editing: `npm run format -- <files>`, review the diff, then `npm run check`.

## Tests

- One host test per new formatter, with a synthetic `counterVector`, asserting the exact
  string (same approach as `tools/test-marker-offset.mjs`).
- Update `tools/test-direct-alias.mjs` if `installDirectPin` changes its return
  signature.
- Non-regression check: in non-verbose mode, only L1, L2, L3 and L7 appear, and the
  number of waves does not change on an A/B run.

## Definition of done

- [ ] the seven lines exist, with the exact keys above
- [ ] no IPC read added, no wave added
- [ ] `npm run check` passes, including the size cap
- [ ] `grep -c "WAVE STATE"` equals the number of analyzed waves in verbose mode
- [ ] a non-verbose run shows only L1, L2, L3 and L7 in addition
- [ ] host tests cover the formatters
