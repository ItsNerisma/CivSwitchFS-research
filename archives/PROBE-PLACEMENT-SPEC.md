# Placement probe spec (P1 to P4)

Separate probe, for measurement purposes, to settle the hypotheses of the deterministic
placement port from `so1anum/ns2jb`. None of these trials must modify the production
pipeline: they are separate entries, like [probe-freelist.js](../../examples/probe-freelist.js).

Statuses: **measured**, **derived**, **hypothesis**, **to settle**.

---

### 1. Probe contract

Each trial follows the same contract, so that its result is interpretable:

1. One variable per trial. No wave that changes two things at once.
2. A byte-by-byte oracle (`cmd 1009`, free memory), not the page counters
   (`c3`), which are quantized to `0x4000` and therefore do not see a returned page.
3. An expected value written **before** the measurement, and an explicit acceptance criterion.
4. No copy shot before P4, and P4 only if P2 and P3 are accepted.
5. Every opened object is closed again, and the return to initial `free` is verified.

What the probe does not do: it does not modify `src/core.js`, it does not touch
`persist/`, and it changes no constant in `config.mjs`. If a trial is conclusive,
the production change is a separate, reviewed change.

---

### 2. The hypotheses to settle

| # | Hypothesis | Status | Trial |
|---|---|---|---|
| H1 | A group of 128 objects of `0x20` fills one page exactly and closing it returns exactly one page | **measured** 2026-12-05, see 2bis | P2, redone |
| H2 | We have a per-object allocation primitive of `0x20`, whose cost is exactly `0x20` | **measured**: `cmd 400`, see 2bis | P1, closed |
| H3 | Two `cmd 5` guards on two paths of `0x301` cost exactly `0xCC0` and remain in flight for the duration of the trigger | **to settle** | P3 |
| H4 | The synchronizer invariant (permanent in the first fresh page, for `priorHoles` from 0 to 127) holds with the primitive found in H2 | **derived**, to confirm | P2, redone |
| H5 | The class-51 span of a `cmd 200` target starts immediately above the returned page | **hypothesis** | P4 |
| H6 | The derived aim `0x340` hits the array on our build | **hypothesis** | P4 |
| H7 | The entry state is reproducible from one boot to the next, or classifiable into a small number of values | **to settle** | P1 |

---

### 2bis. Already measured on our build, do not redo

Three entries in [FINDINGS.md](../FINDINGS.md) cover P1 and the first half of P2. They date from
2026-12-05 and cite their log.

| Fact | Value | Log |
|---|---|---|
| `cmd 400` responds and returns a persistent object, in raw CMIF (a handle) as in domain command (an id) | `sfco=0`, `objects=1` | `20261205-221806-251Z` |
| per-object cost of `cmd 400` | `0x20` exact, class 2 | same |
| 128 × `cmd 400` load one page exactly | `0x1000`, three cycles | `20261205-223438-427Z` |
| owner close | returns `0x11c0` = page `0x1000` + domain `0x1c0` | same |
| freeing the 128 children individually after wrap | returns `0`, the wrap is what makes the free atomic | same |
| global delta after closing sessions and objects | `0` | same |
| rebuild of 128 objects | ~32 ms, or ~0.25 ms per IPC | `20261205-223634-994Z` |

What remains open according to FINDINGS, and is not covered by a counter measurement:

- whether the returned class-2 page is the one that the class-42 slab reclaims;
- whether the page returns as a size-1 entry, without a free neighbor coalescing it;
- the real dose of the guards, which is the subject of P3.

The oracle is already identified on both sides: `cmd 1009` = `GetAndClearMemoryReportInfo`,
counter reset to zero on each read, and index 5 (`exp_heap_peak_free_size`) is exactly
the scalar the fork reads (`MEMORY_FREE = data + 5*8`).

---

### 3. P1, adaptive entry census

Goal: not depend on fixed values like `0x368F40` / `0x36FF60`, while
keeping the ability to detect background interference.

#### 3.1 What we measure

| Measurement | Command | What it gives |
|---|---|---|
| entry `free` | `cmd 1009`, two reads 20 ms apart | starting value, and its stability |
| `low-water` of the interval | `cmd 1009` right after a reset | the minimum observed between two reads |
| cost of a domain root | `cmd 1009` before / after | base constant |
| `cmd 200` cost | same | our expected `0x1B30`, to confirm |
| `cmd 2` cost | same | to measure |
| cost of candidate `0x20` primitives | same | H2 |

#### 3.2 The adaptive design

The census must not be an `if (free == constant)`. Three levels:

```text
level 1 : classifier
    free_entry -> { profile : canonical, canonical + known_bg_delta, unknown }
    the profile is not a green light, it is a label

level 2 : delta contract
    each step checks  free_after == free_before - expected_bytes
    the contract is relative: it does not depend on the starting value

level 3 : carried background delta
    if a known delta appears (BCAT type), it is stored and replayed at each
    wave restoration, as their group.backgroundDelta does
```

Practical consequence: an unknown boot no longer stops the probe, it opens a **learning
mode**. We record the value, run the sequence, and look at whether the expected
deltas hold. If yes, the value enters the list of known profiles. If not,
we have learned something about the structure, not just about the bytes.

The guardrail to keep: an *unknown* background delta during the window of a wave remains
a reason to abort, because it can change the structure and not just the total.

#### 3.3 Acceptance criterion

- `free` stable over 100 reads 20 ms apart, at entry.
- The measured costs are reproducible over three consecutive boots, to the byte.
- We have a named profile, with its values, written in the report.

---

### 4. P2, the page return (the central trial)

Goal: prove that we know how to **fill one page exactly and return it in one block**, which
is the basic building block of the one-page run.

#### 4.1 Procedure

```text
1. measure free_0 (cmd 1009, stable)
2. open N = 128 objects of 0x20 under a single owner
3. measure free_1; expected: free_0 - 128 * 0x20 = free_0 - 0x1000
4. close the owner (a single group close)
5. measure free_2; expected: free_2 == free_0
6. repeat 3 times; verify that the three cycles give the same free_2
```

The delicate point is step 5. Two reads are enough only if the interval is empty:
a group of 128 objects may be served by several partial pages instead of a single
fresh page. That is why the test is done *twice in a row*: the first cycle consumes
the holes, the second must be clean. If only the second cycle is exact, we have measured the
number of holes, which is also information (and it is the input to invariant 4.2).

#### 4.2 Variants that matter

| Variant | What it adds |
|---|---|
| 2 groups of 128 chained | is the second page adjacent to the first? (not directly observable, but the exact return of both pages is) |
| group of 127 then 1 | the synchronizer invariant: the permanent falls in the first fresh page |
| group of 255 with permanent at 127 | H4 in its exact form |
| 3 different boots | are H1 and H4 independent of the entry state |

#### 4.3 Acceptance criterion

- `free_2 == free_0` to the byte on the second cycle, three times in a row.
- `free_1 == free_0 - 0x1000` to the byte.
- The `low-water` read after closing equals `free_0` (no further allocation).
- The same sequence gives the same result on three boots.

#### 4.4 What P2 refutes if it fails

If `free_2 != free_0`, then the page is not returned in one block, so no one-page run
exists, so the fork's entire placement chain is inapplicable as is, and
either another granularity or another anchor is needed.

---

### 5. P3, the guard dose

Goal: observe `0xCC0`, and prove that two guards hold their four chunks.

#### 5.1 Procedure

```text
1. measure free_0
2. open a group of 128 objects (page P), measure free_1 = free_0 - 0x1000
3. close the group, let it settle, measure free_2 = free_0
4. launch two cmd 5 guards (two paths of 0x301 each) in parallel
5. while they are in flight, read cmd 1009
6. wait for the guards to finish, read cmd 1009
```

#### 5.2 Acceptance criterion

- During flight: `free == free_0 - 0xCC0` (`0xCC0 = 4 * 0x330`), tolerating the
  `0x70` and `0xB0` transients of the measurement request itself.
- After the end: exact return to `free_0`.
- Repeatable: at least 5 waves out of 5.

#### 5.3 What P3 settles

- If `0xCC0` appears: the guard dose is confirmed on our build, and
  `chunkIndex = 4` is no longer a derivation.
- If another value appears: the number of chunks per guard is different here,
  and that value replaces `0xCC0` in the gate and in `d`.

---

### 6. P4, the single shot

Precondition: P2 and P3 accepted. A single field, a single wave, one readback.

#### 6.1 Setup

| Parameter | Value | Origin |
|---|---|---|
| guard dose | 2 guards, 2 paths of `0x301` | P3 |
| aim | `0x340` | derived from `0x1000 - 4*0x330` |
| path length | `0x340 + 0x12 + 1 = 0x353` | aim + header + NUL |
| copy | one field (`0x12` useful bytes) | reduces the surface |
| readback | `readStorage(16, 0x1400000)` compared to `readStorage(16, 0)` | semantics |

#### 6.2 Decision tree

```mermaid
graph TB
    A[wave accepted] --> B{readback 0x1400000<br/>different from offset 0?}
    B -->|yes| C[adjacency confirmed<br/>H5 and H6 true]
    B -->|no| D{is the free<br/>restoration exact?}
    D -->|yes| E[the copy did not happen<br/>or wrote elsewhere without breaking]
    D -->|no| F[uncertain state<br/>full cleanup, no blind retry]
```

#### 6.3 The asymmetry of risk, to remember before sweeping

With 4 live chunks, the reachable distances are `0x1000 - c*0x330`:

| `c` | aim | If the real distance is `0x340` |
|---|---|---|
| 4 | `0x340` | hits |
| 3 | `0x670` | writes `0x330` bytes **beyond** the array |
| 2 | `0x9A0` | writes `0x660` beyond |
| 1 | `0xCD0` | writes `0x990` beyond |
| 0 | `0x1000` | writes `0xCC0` beyond |

An aim **shorter** than the distance is a harmless miss (the write stays in our
page). An aim **longer** crosses the array and writes into its neighbor. That is why we
do not sweep upward: we build `0x340`, and if it misses we measure before withdrawing.

---

### 7. Reproducibility: what we can claim

| Result | What we can say |
|---|---|
| 3 consecutive successes | nothing statistical, but the sequence is reproducible within a session |
| 10 consecutive successes | compatible with a 26% failure rate (95% bound) |
| 20 consecutive successes | failure rate below 15% |
| 60 consecutive successes | failure rate below 5% |

Two rules:

- **The useful counter is across boots, not within a session.** Repeating in the same
  session shares the allocator state and measures almost nothing.
- **A construction argument is worth more than 60 runs.** The 60 runs measure a rate.
  The construction explains why. If the only justification is "20 out of 20", we have
  a rate, not a model, and the next build can break it without warning.

---

### 8. What the probe cannot prove

- **The adjacency of H5 before the shot.** Nothing in user space gives the address of
  page P or of the array. The only proof is the readback after, so *after*
  the write. That is the irreducible unknown of the design, and that is why the shot must
  stay as small as possible (`0x13` bytes).
- **Entry stability on another build.** Different firmware can change the
  classes, object sizes and entry values. All probe constants
  are measurements, not truths.
- **The safety of a miss.** A miss after an accepted wave is not a clean failure: the
  destination is unknown. The fork treats this case as `placementUncertain` and refuses to
  replay without a full cleanup. We must copy this discipline.

---

### 9. Implementation

| Element | Where |
|---|---|
| Probe entry | `examples/probe-placement.mjs`, launched by `npm run send -- --entry examples/probe-placement.mjs <ip>` |
| Template followed | [probe-freelist.js](../../examples/probe-freelist.js): groups, counters, clean close |
| Oracle | `cmd 1009` (free byte by byte), not `readAllocationCounters` (`c3` quantized to `0x4000`) |
| Sessions and IPC | reuse `src/core/ipc/sessions.js` and `src/core/ipc/filesystem.js` |
| Report | JSON per trial, plus one conclusion line per hypothesis |
| Forbidden | touching `src/core.js`, `persist/`, `llm/resources/` |

The `0x20` primitive is known: `cmd 400`, measured at `0x20` per object on our build (see
2bis). The remaining question is not its name but its stability under load, so P2
redone with it settles the question.
