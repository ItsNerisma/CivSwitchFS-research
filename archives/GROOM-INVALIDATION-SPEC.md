# Grooming by invalidation spec

Recipient: the implementing agent. Goal: place the candidate block in the
content cache region, instead of the free list left by the game history,
by filling then invalidating K blocks before S13.

Non-goals: this is neither a solver, nor an address guarantee, nor a replacement
for the alias readback. The groom is a best-effort optimization, it never decides
the fate of an attempt.

---

## 1. Mechanism

The FS heap is a non-moving native allocator. The candidate prime
(`ipcStorageRead(candidateHandle, 0, 16, ...)`) allocates the `0x4000` block that the
descriptor points to at `+0x20`. The 2 MiB window after this block is what
discovery scans. If the block falls in a zone without FS objects, the window is
sterile.

Groom sequence, after escalation (pin and warmup) and before the S13 reads:

```text
open an auxiliary storage on the candidate content
  → read K blocks of 0x4000 (fill, the buffer manager drops)
  → ipcStorageInvalidate(aux, 0, size)   (free, the pool becomes the free list)
  → close the auxiliary
  → normal S13: control read, candidate open, prime
```

The S13 control read reads offset 0 on `storageHandle` and, if the cache is shared
by content, allocates the block from the pool. The candidate prime reuses this block if the
cache is shared by content, or allocates a second one from the same pool otherwise. In
both cases, the candidate block comes from the freed pool.

## 2. Why it can work

1. The failure mode is the block's region, not the descriptor offset. The groom acts on
   the free list at prime time, which is the placement variable.
2. The freed pool is the FS data zone, not an arbitrary hole. FS objects
   are allocated in the same heap.
3. The dose dominates fragmentation. 142 blocks make 2.3 MiB out of a 4.5 MiB heap. A
   small fill would be lost in the initial free list.
4. Discovery is itself a groom: its 2 MiB of reads fill the cache,
   cleanup frees it, and the next attempt inherits it. The pre-groom causes this
   effect before the first discovery.

Limits not to hide: the pool normalizes the region, not the address. Adjacency between
the content cache and the FS objects is a hypothesis. The free-list policy
(LIFO, FIFO, by address) is not known. The experiment will settle it.

## 3. Risk delta

The primitive already exists: cleanup invalidates the candidate storage
(`src/core/steps/cleanup.mjs:119`) and gets `result=0x00000000`. The groom does not
expose a new kernel path, it moves the operation earlier and onto another
handle.

The safety invariant is written in `src/core/ipc/storage.js:32`: do not invalidate a
handle that has written since the last cache modification, otherwise invalidation can
turn the drop into a flush. The groom respects this invariant by construction: its
auxiliary handle only reads.

| New risk | Mitigation |
|---|---|
| Forced re-reads by the game, hence heap perturbation | synchronous, short operation (about 0.2 s), c3/c5 deltas logged, readback as judge |
| Eviction of the canary path node | the groom runs before the copy, watch `canary=` and `changed=` on the first wave |
| Leaked auxiliary handle | `closeHandle` in a `finally`, never added to `ctx.handles` |
| Invalidation on a dirty entry | auxiliary handle read-only, never the candidate handle or `storageHandle` |
| The pool is not used by the allocator | efficiency risk, not safety, discovery says so |
| Time cost | 142 reads of 16 KiB, comparable to the discovery read |

Forbidden:

- invalidate the candidate handle after the alias, it is dirty;
- invalidate `storageHandle`, it may be dirty;
- invalidate `/hole/commit_data`, the file path returns `...fc02` and it is the dirty file;
- call the groom between `group.held` and `preStats`, reading the counters would break
  `preReleaseUsed`.

Summary: no new class of memory risk if the rules hold. The groom suppresses blind
placement, which is the dominant failure, and adds a bounded state perturbation,
one handle and time. It is fail-open: it never blocks the attempt.

## 4. Design

### 4.1 Config

In `src/core/config.mjs`, near the cache constants, and in the returned object:

```js
var GROOM_FILL_BLOCKS = 0;        // 0 disables the groom
var GROOM_BLOCK_SIZE = 0x4000;    // one cache block
```

The default value is `0`, so no behavior change. The experiment sets
`142`, the observed cleanup size. The sweep uses `0, 64, 128, 142`.

### 4.2 Module

New file `src/core/steps/groom.mjs`. Two exports:

```js
export function planGroom({blocks, size, blockSize});
export async function groomContentCache({config, pktBuf, rootSession, io});
```

`planGroom` is pure: it returns `{count, offsets, range}`, caps `blocks` at
`Math.floor(size / blockSize)`, and ignores `blocks <= 0`. This is what the host test
covers.

`groomContentCache` orchestrates the IPC. `io` is optional and falls back to the runtime
bindings, so the test can inject a fake. It reuses `coreRuntime` like
`cleanup.mjs`: `openContentStorage`, `ipcStorageGetSize`, `ipcStorageRead`,
`ipcStorageInvalidate`, `closeHandle`, `allocPage`, `readAllocationCounters`.

### 4.3 Insertion point

`src/core.js`, `prepareCandidatePhase`, right after
`await log("Preparing candidate storage...")` and before the call to
`prepareCandidateStorage` (around line 999):

```js
if (directMode && config.GROOM_FILL_BLOCKS > 0) {
    const groom = await groomContentCache({
        config, pktBuf: ctx.pktBuf, rootSession: handles.rootSession
    });
    await log(formatGroomMessage(groom));
}
```

The groom touches neither `candidateReady`, nor `workerStateSafe`, nor `failureReason`. It
opens its own handle on the candidate content with
`openContentStorage(handles.rootSession)`, exactly like `prepareCandidateStorage`.

### 4.4 Sequence and counters

1. `aux = openContentStorage(rootSession)`. If `aux === 0`, return `{ok:false, error:"open-failed"}`.
2. `size = ipcStorageGetSize(aux)`. If `error !== 0` or `size <= 0`, close and fail.
3. `plan = planGroom({blocks: config.GROOM_FILL_BLOCKS, size, blockSize: config.GROOM_BLOCK_SIZE})`.
4. Read `plan.count` blocks with `ipcStorageRead(aux, offset, blockSize, buf)`. A single buffer
   of `blockSize`, memset once to `0xA5`. If a read returns `error !== 0`,
   close and fail.
5. `countersAfterFill = readAllocationCounters(rootSession, pktBuf)`.
6. `invalidation = ipcStorageInvalidate(aux, 0, size)`. If `error !== 0`, close and
   fail, without retrying.
7. `countersAfterInvalidate = readAllocationCounters(rootSession, pktBuf)`.
8. `closeHandle(aux)` in a `finally`.

Expected deltas: the fill lowers `c3` by `count × 0x4000` if the buffer manager
serves, otherwise `c5` carries the drop. Invalidation raises the same pool, and may raise
more if the cache contained other entries. The prime cost remains measured by the
existing S13 `allocCost` on `c5`.

### 4.5 Log

One line, in `verboseLog`, only when the groom is active. The formatter
`formatGroomMessage` lives in `src/core/log-format.mjs`, next to `formatStepState`,
and the host test imports it from there. Illustrative values, the real deltas depend on the
pool:

```text
GROOM: blocks=142/142 · size=0x700000 · fill c3=0x164000→0x0 c5=0x3a8470→0x3a3470 · invalidate c3=0x0→0x238000 result=0x00000000 transport=0x00000000 · handle-closed=1
```

The fill can be served by `c3` then by `c5`, and invalidation can raise more than
the fill if the cache contained other entries. The line shows both deltas, it does not
assume them.

On failure:

```text
GROOM: fill failed at block 37/142 error=0x... · handle-closed=1 · continuing without the groom
```

Missing values are written `unavailable`, as in the baseline. Do not reuse
the `cache=` field, which designates `preReleaseUsed` on copy lines.

### 4.6 Failure and cleanup

The groom is best-effort. Any error closes the handle and returns `{ok:false, error}`.
The caller logs and continues to S13. The groom must never turn an optimization failure
into an attempt failure, and it must never retry invalidation on
another handle.

## 5. Host tests

New `tools/test-groom.mjs`, modeled on `tools/test-window-score.mjs`:
`globalThis.__CIVSWITCH_CORE_API__`, dynamic import, `node:assert/strict`.

Cases covered:

- `planGroom` with `blocks=0` returns `count=0`;
- `blocks` larger than `size / blockSize` is capped;
- the offsets are increasing and the range is `[0, size]`;
- `groomContentCache` with a fake `io`: number of reads, offsets, invalidation
  range, `closeHandle` called once on success;
- a failed read closes the handle and does not call invalidation;
- a failed invalidation closes the handle and returns `ok:false`;
- `formatGroomMessage` returns the expected fields and `unavailable` when a counter
  is missing.

## 6. Experiment protocol

Floor `0x600`/`0x600` (proven in the 20:29 run), offset `0x2340`, warmup `6,6,6`,
full run to discovery.

| Boot | `GROOM_FILL_BLOCKS` | Role |
|---|---|---|
| A | `0` | control, first attempt of a fresh boot |
| B | `142` | cache pool, first attempt of a fresh boot |

The K=0 control must be the **first attempt of a fresh boot**. After a discovery,
cleanup has already freed the cache, so K=0 measures an already groomed heap and no longer answers the
question.

Metrics: `changed links`, number of candidates, window score, groom `c3`/`c5` deltas,
alias readback. The verdict is the number of candidates, the score does not rank yield.

Interpretation:

- B fertile, A sterile: the mechanism is proven;
- both fertile: the initial state was good, repeat on a boot where K=0 is sterile;
- both sterile: the cache is not adjacent to the objects, or the window does not
  cover them, change target or size.

If the first pair is ambiguous, sweep `0, 64, 128, 142` on fresh boots, and
reverse the fill order (decreasing offsets) to test the free-list policy.

## 7. Acceptance criteria

- `npm run check` passes.
- `node tools/test-groom.mjs` passes.
- A console run with `GROOM_FILL_BLOCKS=142` emits the `GROOM` line, the readback remains
  `aliased`, discovery runs, and the cleanup handle count does not change.
- The fill and invalidation `c3` deltas are on the order of
  `count × 0x4000`, within 10%, or the line explains why they are not.
- No write is issued on the groom handle, no invalidation on the
  candidate handle or `storageHandle`.

## 8. Open questions

- Free-list policy: LIFO, FIFO or by address. The fill order will tell.
- Cache shared by content or by handle: changes who allocates the candidate block.
- Real adjacency between the content cache and the FS objects.
- Optimal K and interaction with the low floor, which already changes the number of
  `0x4000` blocks allocated during the copy.
- Effect of the fill on the canary path node, already unstable during warmup.
