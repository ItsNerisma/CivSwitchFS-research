# Pipeline map

> **Archived on 2026-12-14.** Map of the old production pipeline; `src/core/steps/canary.mjs` has been deleted and `groom.mjs`/`drain.mjs` are not in it; the real pipeline is the seven steps of `src/core/steps/` (alias, cleanup, discovery, drain, groom, promotion, setup).

A single page to answer "where does step S14 live". The numbering already exists
in the code comments (`// S14: Cache alias installation.`).
This map indexes it and freezes it.

Maintenance rule: a pipeline step is a function whose header comment
carries its number. If you move, rename or add a step, you
update this page in the same change. A step missing here is a
documentation bug.

---

### Overview

```mermaid
graph TB
    S1[S1 to S5<br/>sessions, scratch, handles] --> S6[S6 to S10<br/>buffers, requests, waves]
    S6 --> S11[S11 canary loop]
    S11 -->|canary qualified| S13[S13 post-canary candidate]
    S11 -->|otherwise| STOP[stopAndCleanup]
    S13 --> S14[S14 cache alias]
    S14 --> S15[S15 to S17<br/>neighbors and pointers]
    S15 --> S18[S18 address qualification<br/>S19 reads in its loop]
    S18 --> S20[S20 PID promotion<br/>and kept endpoint]
    S20 --> S21[S21 candidate cache retirement]
    S21 --> S22[S22 final cleanup]
```

---

### The step table

| Step | Role | File | Function | Verifiable output |
|---|---|---|---|---|
| S1 | Borrow raw thread scheduling | [setup.mjs](../../src/core/steps/setup.mjs) | `borrowRawThreadScheduling` | `rawScheduling` with a priority covering 13 workers |
| S2 | Root session and two save clones | [setup.mjs](../../src/core/steps/setup.mjs) | `openFspSessions` | `handles` with `rootSession`, `savedHandle`, `temporaryHandle`, plus `pktBuf` |
| S3 | Scratch tree `/hole` | [setup.mjs](../../src/core/steps/setup.mjs) | `createScratchTree` | `SCRATCH_DIR`, `dirtyFilePath`, segments, canary paths |
| S4 | Primary IStorage and its clones | [setup.mjs](../../src/core/steps/setup.mjs) | `openStorageAndClones` | `storageHandle`, `rootClones`, `saveClones` |
| S5 | Trigger handles | [setup.mjs](../../src/core/steps/setup.mjs) | `openTriggerHandles` | `triggerHandle`, `extentTriggerHandle` (`pinHandle` arrives in S11) |
| S6 | Packet and load buffers | [setup.mjs](../../src/core/steps/setup.mjs) | `allocatePacketBuffers` | canary, fragment, guard, trigger, extent buffers |
| S7 | Role IPC packets | [setup.mjs](../../src/core/steps/setup.mjs) | `buildIpcRequests` | `REQ`, `clearPkt`, `pinPkt`, `prePkt`, one packet per role |
| S8 | Check of path pairs | [setup.mjs](../../src/core/steps/setup.mjs) | `checkPathPair` | `auxiliaryStorageHandle`, validated temporary paths |
| S9 | Packet CMIF contexts | [setup.mjs](../../src/core/steps/setup.mjs) | `applyCmifContexts` | `REQ` ready to send |
| S10 | Wave infrastructure | [setup.mjs](../../src/core/steps/setup.mjs) | `prepareWaveInfrastructure` | frames, gates, `sendIndices`, worker resources |
| S11 | Canary wave loop | [canary.mjs](../../src/core/steps/canary.mjs) | `runCanaryStage` then `runCanaryCampaign` | `canaryQualified`, `workerStateSafe`, `wavesJoined` |
| S13 | Post-canary candidate and control reads | [alias.mjs](../../src/core/steps/alias.mjs) | `preparePostCanaryCandidate` | `candidateHandle`, `primeHex`, `aliasControlHex` |
| S14 | Cache alias installation | [alias.mjs](../../src/core/steps/alias.mjs) | `installCacheAlias` | `aliasInstalled`, `copyWavesTotal`, `wavesJoined` |
| S15 | Open and prime the release neighbors | [discovery.mjs](../../src/core/steps/discovery.mjs) | `prepareReleaseNeighbors` | `eligible`, `extraStorages`, `attemptedStorages` |
| S16 | Capture the initial cache window | [discovery.mjs](../../src/core/steps/discovery.mjs) | `captureReleaseBaseline` | baseline snapshot before any close |
| S17 | Close the neighbors, find the pointers | [discovery.mjs](../../src/core/steps/discovery.mjs) | `releaseNeighborsAndFindPointers` | `pointerCandidates` with force and `changedLink` |
| S18 | Qualify the address plan by reading | [discovery.mjs](../../src/core/steps/discovery.mjs) | `qualifyAddressPlan` | `addressPlan`, `addressReadVerified`, `verifiedIdentityTargets` |
| S19 | Read and verify identity in the S18 loop | [discovery.mjs](../../src/core/steps/discovery.mjs) | in `qualifyAddressPlan` | root, nca and save identity read and compared, without writing |
| S20 | Promote the PIDs and test User | [promotion.mjs](../../src/core/steps/promotion.mjs) | `runPromotionStep` then `runPromotionAndUserStorageProbe` | `promoted`, `openedUserFs`, `listedUserRoot`, `globalThis.fspSrv` |
| S21 | Verify and retire the candidate cache | [cleanup.mjs](../../src/core/steps/cleanup.mjs) | `retireCandidateCacheAndClose` | `candidateCacheRetired`, `workerStateSafe`, `workersQuiesced` |
| S22 | Final cleanup | [cleanup.mjs](../../src/core/steps/cleanup.mjs) | `cleanupScratchAndHandles` | `cleanupVerified`, verdict unsafe or safe |

---

### Actual call order

[src/core.js](../../src/core.js), function `runPayload`, calls the steps in
this exact order. The exit branches are skipped steps, not
detours:

```text
S1  S2  S3  S4  S5  S6  S7  S8  S9  S10
S11  -> if the canary does not flip        : S22 (stopAndCleanup)
S13  -> if the candidate is not qualified  : S21 then S22
S14  -> if the alias is not installed      : S21 then S22
S15  S16  S17  S18
S20  -> if promotion is not retained       : S21 then S22
S21  S22
```

The returns do not all have the same contract. `ok: false` signals that an
operation could not be carried out, but `ok: true` does not always mean
that business qualification succeeded. For example, S14 can return
`{ok: true, aliasInstalled: false, copyFailureReason}`, and S18 can return
`{ok: true, addressReadVerified: false, addressFailureReason}`. S11 exposes
`canaryQualified` separately in its result, and S20 returns
`promotionAttempted` and `promotionOutcome` without an `ok` field.

These steps also perform IPC, allocate or close handles, and
can modify the scratch files. The caller decides what follows by
reading the qualification fields and keeping the returned resources;
`runPayload` orchestrates this transition and the associated cleanup branch.

---

### The two numbering special cases

**S12 does not exist.** The numbering jumps from S11 to S13, with no trace in the
code, in this document or in the git history. The most likely hypothesis
is a step from the reference version that merged with S13 (the candidate
and its control reads are described together in the header of
`preparePostCanaryCandidate`). As long as this is not settled: do not reuse
the number, do not renumber, and do not guess. A documented hole costs less
than a renumbering.

**S19 is not a function.** S19 is a read and verify step that
lives inside the S18 candidate loop
(`inspectFspIdentityTargetsReadOnly`). No host-side memory endpoint is
used: reads go through the candidate IStorage path and
comparisons stay in the payload. That is why it has no
line of its own in `runPayload`. If one day it becomes a function, it
gets a name and this page changes.

---

### What each step proves

The pipeline does not "try" things, it accumulates evidence. The left
column is the target state, the right one is what establishes it:

| Evidence | Established by |
|---|---|
| The fsp-srv sessions are ours | S2, clones compared to the root session |
| The race delivered the normalized path | S11, `canaryQualified` on a qualified window |
| The cache points where we want | S14, header reread matching `primeHex` |
| The target is the right one | S17 then S18 and S19: pointers, address plan, identity reread |
| The PIDs are those of a PID 1 | S20, write then reread of the three identity objects |
| The elevated session is usable | S20, opening User and listing `/` |
| The state is safe for a reboot | S21 and S22, `formatUnsafeState` if and only if not safe |
