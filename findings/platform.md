# Platform limits

What the loader, the firmware and the cartridge forbid or make silent.

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs are frozen as of 2026-12-07 and
never renumber. The order generally goes from most recent at the top, a few insertion inversions remain; the index that
is authoritative is [`../FINDINGS.md`](../FINDINGS.md).

The status qualifies the strongest evidence the entry cites, not its conclusion. The statuses `fix`, `corrected`,
`refuted` and `obsolete` indicate an entry that contradicts or replaces an earlier fact: read it before applying
the one it targets.

<!-- toc -->

| ID | Date | Status | Fact |
|---|---|---|---|
| PLAT-14 | 2026-12-14 | measured | Two traps of cmd 200 (openContentStorage): its single input byte (the storage id) was left with allocPage residue; two fresh boots returned result-0 without the handle being displaced until the field was written; and `sendIPC` returns a **BigInt**: `transport !== 0` is true for 0n, a success was read as a failure. Both fixed in the core (`ipc/storage.js`): field written at +0x20, transport wrapped in Number |
| PLAT-13 | 2026-12-14 | measured, n=1 | The payload **survives a sleep cycle**: the polls of an in-progress wait resumed after wake, the `setTimeout` crosses suspend/resume. A payload can sleep through a sleep cycle and continue reading; "let sleep then reread" protocols are possible |
| PLAT-12 | 2026-12-14 | measured, n=1 | The first long `await` of the run (60 s of log silence) killed the payload **silently**: death between the guard cycle and the verdict, no `waiting` printed, all prior IPC clean (`logs/20261214-115857`). Suspects: a loader that drops a silent stream, or a JS context that does not survive a long yield. Discipline in place: 10 s polls and one log heartbeat per poll; never leave the stream silent for tens of seconds (confirmation expected from the next wait run) |
| PLAT-11 | 2026-12-13 | measured | `get_backing_store` returns `[obj+0x30]+[obj+0x28]`, that is 0x23b4_0000_0000 above the buffer: touching it kills the process. The address is `[obj+0x28]` alone, and a B descriptor cannot carry it (39 bits, reply 0xd401) |
| PLAT-10 | 2026-12-13 | measured | FSP root scan is 99% `scanRootDomainChunkPrefiltered` (634,787 `read64`). A `Uint32Array` repointed onto `captureBuf` via `addrof` scans at 0.17 µs/word versus 1.46: 1.4 s becomes 110 ms, without copying or patching the loader |
| PLAT-09 | 2026-12-13 | measured | A log line costs one frame (16.2 ms when `await`ed, 0.7 ms without): ~2.6 s of a 9.7 s run. The logger now yields the frame only once every 250 ms, and the end-to-end run goes from 9.7 s to 6.0 s |
| PLAT-08 | 2026-12-09 | measured | Pause primitives are qualified at runtime: the three static wrappers read word for word, and the nn:os list carries 15 threads on 6 cores |
| PLAT-07 | 2026-12-09 | measured | Civ7 `main` makes no kernel call and its ExeFS carries neither relocations nor symbols: the game's IPC is out of static reach |
| PLAT-06 | 2026-12-04 | read | The S2 firmware NCA is an unsupported NHR0 format: three layers before the S2 FS code |
| PLAT-05 | 2026-12-02 | read, obsolete (ALLOC-13) | c3/canary decoding requires the Switch 2 FS binary, blocked as of 2026-12-02; the module is accessible from memory since 2026-12-05 (ALLOC-13), the NHR0 static route remains closed (PLAT-06) |
| PLAT-04 | 2026-11-24 | unqualified | The shared IPC worker frame must be restored before each send |
| PLAT-03 | 2026-11-22 | unqualified | The kernel is not in the NCAs |
| PLAT-02 | 2026-11-21 | unqualified | The 2 bricks from the forks were on cartridge |
| PLAT-01 | 2026-11-20 | unqualified | Uncaught exceptions on the loader side are silent |

---
## A V8 backing store cannot be a destination: `get_backing_store` is off by 0x23b4_0000_0000, and the B descriptor stops at 39 bits (2026-12-13)

`PLAT-11` · 2026-12-13 · measured (`logs/20261213-132238-747Z.log`, `logs/20261213-122313-107Z.log`; five boots lost)

The loader's `get_backing_store` returns `[obj+0x30] + [obj+0x28]`. On a real typed array, reading
8 bytes at `+0x30` brings in a neighboring field in its high 32 bits, and the sum falls outside any mapped
page:

```text
ADDROF offset0: object=0x3b0027f6a8 · external=0xec1f07008 · baseLow=0x0 · baseHigh=0x23b4 · data=0xec1f07008
ADDROF offset100: object=0x3b00042398 · external=0xec1f07108 · baseLow=0x0 · baseHigh=0x23b4 · data=0xec1f07108
ADDROF: delta=0x100 (want 0x100) · usable=true
REPOINT: base=0x23b400000000
```

- **The data address is `[obj+0x28]` alone** when `base_pointer` is 0, which is the case for a
  simple view on an `ArrayBuffer`. It lives in the game heap, next to the `allocPage` buffers
  (`external=0xec1f07008` against `native sample=0xec130e000`).
- **What the bug costs**: `read64`, `read8` and `read_buffer` on the returned address kill the process
  without a word, because it is unmapped. The loader's only internal call concerns its own
  `fake_rop`, whose `base_pointer` it sets to zero (`payloads/core.js:475-484`, then `:790`): the sum
  was never exercised on a native array.
- **IPC does not bypass it**: `prepareIpcStorageReadPacket` (`src/core/ipc/storage.js:122`) encodes
  the address in 32 + 3 + 4 bits, or 39 bits, and the kernel replies `0xd401` with a transport error (not
  an SFCO result, hence `protocolOk=undefined`) as soon as an address higher than that is passed to it. A backing
  store of this build is above 2^39: it will never be an IPC buffer.
- **To do**: never dereference the `get_backing_store` address. Derive a buffer address
  via `read64(addrof(view) + 0x28n)`.

---
## The FSP root scan fits in one function, and two typed views make it 4.7× faster (2026-12-13)

`PLAT-10` · 2026-12-13 · measured (`logs/20261213-132459-608Z.log` for the probe, `logs/20261213-135642-385Z.log`
and `logs/20261213-140052-503Z.log` for the in-place version)

The scan cost 1.4 s (`FSP root: … scan=1.4s · chunks=31 · reads=634787`), and 99% of that time was
`scanRootDomainChunkPrefiltered`: 634,787 `read64` calls (1.46 µs) plus its BigInt loop body.
It costs **0.3 s** today, with **43** native reads instead of 634,787, and the complete run
went from 7.4 s to 6.1 s on the same day. The candidates, owners and arrays found are unchanged on
every run (`candidates=1`, `owners=5`, `pairs=1`).

```text
FSP root: verified · candidates=1 · PID=read · scan=0.4s · total=1.1s
  chunks=31 · reads=43 · path=view+bytes · phases tail=0.0s view=0.2s
```

| step | `reads` | `view` | `tail` | `scan` |
|---|---|---|---|---|
| original `read64` | 634,787 | - | - | 1.4 s |
| 32-bit word view | 58,326 | 0.6 s | 0.3 s | 1.0 s |
| + delta prefilter | 43 | 0.3 s | 0.3 s | 0.6 s |
| + 32-bit predicates + byte view | 43 | 0.3 s | 0.0 s | 0.5 s |
| + "high word" filter | 43 | 0.2 s | 0.0 s | 0.3 s |

`/!\` **The external pointer is per view, not per buffer.** A `Uint8Array` built on the same
`ArrayBuffer` as a repointed `Uint32Array` **does not follow**: it keeps its own
`+0x28`/`+0x30` pair, and the scan then reads a blank buffer, so zeros, without crash and without error. Each
view must be repointed and each pair restored. The log says it: `path=view` means the byte
view did not follow, `path=view+bytes` that it does.

- **The recipe**: `addrof`, `addrof_compressed`, `addrof_unstable` and `cage_base` are in scope in
  both injection modes, because the payload is evaluated in the core function body
  (`payloads/core.js:1364`). Throwaway `Uint32Array` and `Uint8Array`, `write64(addrof(view)+0x28n,
  captureBuf)`, `write64(+0x30n, 0n)` for each, markers written then read back as a self-test, the
  scan, then restoration of the four fields; otherwise V8 frees a buffer it does not own when
  the arrays are collected.
- **A single repoint is enough**: `captureBuf` is allocated once for the 31 chunks of the root capture, not
  one buffer per chunk.
- **What the view changes in the code**: a 64-bit word becomes two `Uint32Array` reads, and a
  `read64` disappears each time a half comparison is enough. The delta `second - first == 0x58`
  and the record headers are decided in 32 bits with explicit carry propagation; a BigInt is
  built only on a retained candidate.
- **The boundary is pure JS, not memory**: `scanRetainedBoundary` validated 195 candidates per
  chunk with `readU64LE`, eight shift-and-or steps per qword, or 9.7 ms per chunk. The same
  questions asked in 32-bit halves, plus the bytes read in the view instead of `copyNativeBytes`,
  bring the cost to measurable zero.
- **Only one word in ten is plausible**: filtering on the high half before reading the low half
  saves one read on 91% of the 20,477 offsets. The owner test remains unconditional,
  it concerns the word at `+0x20`, independent of the first word of the record.
- **`cage_base` moves on every boot** (`0x200000000` then `0x3b00000000` depending on runs): read it,
  never hardcode it.

**The ceiling, so the next agent does not look for a gain that no longer exists.** On a
6.1 s run, only 0.2 s of JS loop remains. The rest is IPC or frame-timed races:
memory search preparation 0.30 s, six discovery rounds 0.28 s, cache and metadata waves 0.73 s,
promotion and cleanup 0.39 s, and ~3.9 s of pin and copy before the alias. The discovery scan is not
a candidate: `CONTROL_SIZE = 0x4000` over `CACHE_READ_SIZE = 0x200000` gives 128 blocks per round, or
256 `read64` and 0.37 ms; the 47 ms of a round are the 2 MiB ROP `memset`, the IPC read and the
neighbor's `closeHandle`.

---
## A log line costs one frame, and `await` made it 2.6 s per run (2026-12-13)

`PLAT-09` · 2026-12-13 · measured (`logs/session-logcost-ab-20261213-1142*.out`, two probe runs)

`globalThis.log`, provided by the loader, yields a promise that resolves on the **next frame**. All
payload calls are `await log(...)`, so each line yielded control back to the game and
waited for a render:

```text
LOG COST: awaited 20 lines in 324 ms (16.2 ms/line); unawaited 20 lines in 13 ms (0.7 ms/line)
```

- **The cost is in the wait, not in the write**: 0.7 ms to write the line (DOM + PC echo),
  16.2 ms as soon as the promise is awaited. One 60 Hz frame.
- **What it cost**: a run writes ~158 lines, or **~2.6 s out of a 9.7 s payload**, a
  quarter of the run waiting for a panel nobody reads when `--save-logs` captures everything on the PC side.
- **The fix**: `logger.mjs` now yields the frame promise only once every 250 ms. Lines
  are still written in order and at the same time, only the wait is staggered. Measured
  after: `awaited 20 lines in 12 ms (0.6 ms/line)`, or 27× less per line and ~2.4 s saved
  per run. The game keeps four breathing frames per second.
- **The loader's visual panel is not patched**: `installLoaderLogPatch` exits early when
  `log.clear` exists, and that is the case here. The DOM optimizations of `visuals.mjs` (style applied at
  creation instead of every line, `scrollTop` without reading `scrollHeight`) therefore serve the fallback path,
  not the development run.

**End to end, same work** (two attempts, `burst=0` short then hit at `burst=1`):

| session | duration |
|---|---|
| `logcost` (before, 2 attempts + hit) | **9709 ms** |
| `nogate` (after, 2 attempts + hit) | **5986 ms** |

3.7 s less, including ~0.5 s of freeze and ~0.6 s of probe that the first run still paid: the
logger's net gain is the ~2.6 s calculated, verified by measurement. An end-to-end run went from
9.7 s to 6.0 s.

A lever remains if we want to go further: **write fewer lines**. The copy phase
produces three per step (`WAVE STATE`, `Memory alias step`, `Copy group`), or 21 per attempt, with
significant information overlap.

---
## Pause primitives are qualified at runtime: the three static wrappers read word for word, and the nn:os list carries 15 threads on 6 cores (2026-12-09)

`PLAT-08` · 2026-12-09 · measured

The three wrappers recovered from the SDK static analysis (llm/GROOMING-RACE-RESEARCH.md §6.1,
carried into `offsets.js`) are verified on console on every run: `SetThreadPriority=ok
GetThreadId=ok SetThreadActivity=ok` in the `threads:` lines of logs
`20261208-182028-148Z.log` and `20261208-182608-059Z.log`.

- **The path is open.** `svcGetThreadId(0xFFFF8000)` returns our own tid (self=0x39b then
  0x3bb on the next boot), the nn:os enumeration counts **15 threads** spread over six cores
  (0:2, 1:4, 2:5, 3:1, 4:1, 5:2), and the instruction words of the three wrappers match
  exactly in the binary (`svc #0x0D` at +0x168b74, `#0x25` at +0x168c74, `#0x32` at +0x168d0c).
- **The pause has still not been fired**: `PAUSE_GAME_THREADS` is off. This fact qualifies the
  mechanism (offsets, enumeration, self-exclusion, kernel self-refusal), not the effect of the freeze
  on the game watchdog, which remains the role of the E3 runs of the protocol.
- Application cores 0 to 5 confirmed at runtime: the Switch 2 indeed exposes six
  cores to games, which public documentation did not say.

---

## Civ7 `main` makes no kernel call and its ExeFS carries neither relocations nor symbols: the game's IPC is out of static reach (2026-12-09)

`PLAT-07` · 2026-12-09 · measured

The game module was analyzed off-console (local project, outside repository): NSO0 v0 named
`Civ7_NX64_NVN_FinalRelease` (text `0x3470560`, rodata `0x1742774`, data `0x238b84`, bss `0x3f1a47c`). These sizes
match exactly the window scanned by `ALLOC-17` (`0x3471000` bytes at `0x7b50406000`), so it is the same build
as the one running on the tested console.

- **No `svc` anywhere in the text.** Scanning the `0x3470560` bytes returns **0** `svc` instructions (control: 203,762
  `ret`, 165,238 `blr`), and zero `svc #0x21` patterns (SendSyncRequest). The entire kernel layer, IPC included, therefore lives in
  the sibling `sdk` module (module `nnSdk`), not in the game code: outgoing calls from `main` are indirect
  (`blr` via vtable or GOT slot), never an `svc`.
- **The FS client is in `sdk`, not in `main`.** The `fsp-srv`/`fsp-ldr` literals are absent from `main`'s rodata and
  present in `sdk`, which carries hundreds of live `_ZN2nn2fs*` names (`FileStorage`, `MountRom`,
  `CanMountRom`, `QueryRange`…) where `main` keeps only 28, all RTTI without a code reference.
- **The extracted ExeFS allows neither relocations nor symbols.** The file is exactly header + three segments
  (`0x252f5db`), without dynsym, dynstr or `.rela`, and the module header is not in it: relocation tables are not
  in the artifact. String xrefs by `adrp`+`add` still work (1,131 of the 1,164 `__FILE__` paths
  resolved), but RTTI pointers remain unrelocated zeros: neither vtables nor typeinfo are readable.

**Consequence.** Do not try to follow Civ7 FS calls from these artifacts: the chain stops at the unrelocated GOT slot,
on the `main` side, and the 28 `nn::fs` names in its rodata lead nowhere. What remains usable in the
binary is the subsystem map by `__FILE__` (`CivTech/Libs/FileSystem/File_Catalog*`,
`App/DNA/DNAUserSaveData.cpp`, `CoherentGameface .../ResourceLoading/*`). Attributing the game's FS churn requires either a
**relocated** memory image of `main` (data/rodata after loading), or a console measurement.

---
## The S2 firmware NCA is an unsupported NHR0 format: three layers before the S2 FS code (2026-12-04)

`PLAT-06` · 2026-12-04 · read

T73 report (outside repository) + in-house hexdump diagnosis: the S2 FS candidate (Title `0400000000000819`, NCA `ea0f3bfa…b3d3`, 5.2 MiB, plaintext CNMT linking it to the title) fails in standard NCA tools in November 2026 ("Invalid NCA header"), while the S1 control (`NCA3`) passes. The hexdump settles what T73 could not: **plaintext magic `NHR0` (version `01`) at +0x200**, a header format S1 does not have (its header starts with `NCA3` at that place); region 0x400+ (readable on S1) is encrypted here. It is a **new header format**, not just a missing read step: standard NCA tools will never recognize these NCAs without adaptation.

- **Title 0819 is almost certainly the firmware NCA (package2 + KIP, including FS), the analogue of the S1 0819-81x NCAs**: the exefs of the available sysmodules do **not** carry 0819, and 5.2 MiB matches a package2 blob. The accessible sysmodules therefore do not give the FS module.
- **Three layers before the S2 FS code**: NHR0 parser (layout reversed from the hexdump), S2 encryption (header + content + package2, not public), then INI1/KIP. Public web research on NHR0 and S2 NCA tools gave nothing indexed; the S2 scene lives under other names (SunriseOS already a secondary source in T3.2).
- **The scene does not solve the header format (web watch, 2026-12-04)**: no usable public solution. **Updated route hierarchy**: (1) RAM read of the FS module via the `fsMemory` endpoint; the `.text` is already readable in its process, without an extra step; (2) on-console mount of the BootImagePackage if the promoted session allows it (package2 layer to plan behind); (3) NHR0 static route, closed to this day.
- **The scene-independent route remains RAM**: on a good boot, the retained `fsMemory` endpoint reads/writes at chosen addresses of the FS process. If its range covers the .text section of the module (not only the heap), the FS code would be read from memory; reading the module from memory becomes possible again. Concretely: read a known heap object via the endpoint, extract a vtable pointer from it (it points into the .text, RTTI technique of the T-series), derive the module base, then read in blocks. Careful: blind read outside mapped regions = diagnostic death of the FS process (range-scan rule).

## c3/canary decoding requires the Switch 2 FS binary; static access remained blocked on 2026-12-02

`PLAT-05` · 2026-12-02 · read, **obsolete since 2026-12-05**: the S2 FS module is accessible and decompiled since (ALLOC-13, module recovered from memory, the "RAM read" route ranked by PLAT-06); the NHR0 static route remains closed, but the binary is no longer blocked

Tried on 2026-12-02 on the S1 KIP as proxy (`RE note T60`:
no handler for cmd 1009 in the S1 dispatchers, T57 had already
noted it; only candidate `FUN_0x120d0` which serializes 16 qwords via
`[impl+0x3E8]`, with no proven link to the id. Cmd 7 (canary) reaches the
`0x138a0` dispatcher case 7 → `GetEntryType`, but enumerating the
returns does not exclude `0x94eeea02` statically). Re-check of the S2 module: NCA headers still invalid in the available
tools.

Client clue in favor of the overwritten frame for the canary: the failed
values all share the suffix `…eea02` with the pin trigger `0x2eea02`;
a legal error code would not contain this pattern.

Consequence: do not retry the S1 decoding of cmd 1009. The solver advances
on measured constants (stable to the byte) and S1 class tables (T55) as a mechanism model. The real unblock is a Switch 2 module access problem: tooling capable of the NCA S2 format.

## The shared IPC worker frame must be restored before each send (2026-11-24)

`PLAT-04` · 2026-11-24 · unqualified

The bounded `sendIPC` (since 251ff57) reuses a single ROP frame for all
sends. Without restoration from a pristine copy, the first call
succeeds but the **second fails at the first clone**
(`save-filesystem-clone-failed`), because the frame was dirtied by the first
worker. Confirmed by A/B on console: aa03fd7 (direct `call_rop`) passes in
the same state, the worker build fails. The fix restores the frame via
`GADGET_MEMCPY` from a backup built once, the same contract as
`resetWaveState` between waves. Any modification to the shared IPC worker
must keep this backup/restoration. `cloneObject` now records
`transport/result/moves` in `failureDetail`: a clone failure reads
immediately as "nonzero transport = failed syscall" vs "zero transport
+ nonzero result = real service error reply".

## The kernel is not in the NCAs (2026-11-22)

`PLAT-03` · 2026-11-22 · unqualified

The accessible S2 firmware packages contain neither the kernel nor `pm`,
`loader`, `sm`, `fs`, `spl`, `boot`: they cover only
sysmodules and applets. On Horizon the kernel is a section of `package2`,
in the System partition, loaded before all userland: `fs` cannot
open it, a raw read of the partition is needed. Do not restart a
"kernel" search in those folders.

NPDMs, however, are usable: their three permission blocks (fs access, service access,
kernel caps) are readable. This research moved to
`CivSwitchNativeLoader/llm/` (ANALYSIS-23.0.1.md, npdm-permissions.txt,
payload/bis-probe.mjs): that is the leading repository, and its core is the one that must bundle the BIS probe.

Atmosphère 1.12.2 covers 23.5.0: its code is a structural reference
valid for 23.x, to verify offset by offset on `package2` before use.

## The 2 bricks from the forks were on cartridge (2026-11-21)

`PLAT-02` · 2026-11-21 · unqualified

The two consoles bricked by forks (before 70875fb) were running on
cartridge. Direct consequence: the argument "read-only media, the
writeback cannot land" is never enough to conclude that a state
is safe. The main suspect becomes the race window itself
(corruption delivered by ANOTHER service to its own destination, a path
that does not go through the game media at all). Never treat the
cartridge as a guarantee, and do not weaken UNSAFE verdicts
on that basis. The exact mechanism of the bricks remains unknown.

## Uncaught exceptions on the loader side are silent (2026-11-20)

`PLAT-01` · 2026-11-20 · unqualified

A script evaluated by the loader that throws without try/catch produces **zero
bytes** on the socket: the connection closes cleanly and the loader re-arms. Impossible to distinguish a JS error from a loader that never
evaluated the script. That is why `makePayload` (tools/bundle.mjs) wraps
every payload in a try/catch that logs `PAYLOAD ERROR`. Any script sent
raw by a PC tool must be wrapped the same way, see
`runWrapped` in tools/persist.mjs, and a `log(...)` probe at the start of the
script allows the bisect "evaluated but threw" vs "never evaluated".
Typical symptom: `The loader did not confirm the operation:` followed by nothing.
