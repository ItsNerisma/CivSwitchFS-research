# Handoff: deterministic placement port

> **Construction of 2026-12-06, superseded (note of 2026-12-14).** The single target `0x340` without sweeping (l.119) is replaced by the burst ladder `0x670/0x1670` (PLACE-45/46, config `LADDER_*`); the ~18 entry cap (l.144) is corrected by ALLOC-64 (ten objects per session) and ALLOC-65 (the session pool, fatal cap at the 39th); the chain order of this port was redoctored by the redesign (`REDESIGN-VICTIME-TOT`).

State as of 2026-12-06. This file is made to resume work without rereading the history.

## Objective

Port the deterministic placement of the `so1anum/ns2jb` fork (`stage2-placement.cjs`) into
CivSwitchFS, prove that the trigger buffer lands at the predicted address, then shoot a
single copy with the `0x340` aim.

The target comes from a subtraction, not a bet: `d = 0x1000 − 4 × 0x330`. A full page is
returned in one block, four guard chunks take `0xCC0` at the start of that block, the trigger
buffer takes the next `0x330`, and the descriptor array header lands on `P + 0x1000`.

## Where the code stands

`examples/probe-placement.mjs` contains the full shaping pipeline and it runs:

| step | measurement | reference |
|---|---:|---:|
| 0 census | `free=0x3A15C0` | stable after reboot |
| 1 conditioning (8 `cmd 2` + 8 `cmd 200`) | `−0x1BD30` | `8×0x1C34 + 8×0x1B30` |
| 2 population (8 groups of 59) | `−0x17250` | `472 × 0xD0 = 0x17240` |
| 2b parking (11 pages) | `−0xAFE0` | `11 × 0x1000` |
| 3 hole (1953 objects) | `−0xF420` | `1953 × 0x20 = 0xF408` |
| 4 pressure (12800) | `−0x64000` | exact |
| 5 synchronizer (255/127) | `−0x20` | chunk-level |
| 5c fill (127 children) | `−0xFE0` | exact, so in the permanent's page |
| 5d release of P | `kick=+0x1000` | the page leaves in one block |
| 6 targets | 10 then `0x328E02` | entry cap |

All these values are reproducible to the byte, including after a console reboot. The
starting heap does not depend on history.

Step 7, the wave, has run since 2026-12-06 and the gate opened on three consecutive runs
(`logs/20261206-125427-912Z.log`, `125445`, `125455`). It executes after step 6, on the same
heap, and breaks down as follows:

| time | what happens | reading |
|---|---|---|
| before the window | 2 save session clones, 3 worker frames, 3 stacks, 5 packets, 4 path buffers | `wave armed` |
| 1 | closing of the 127 children and the permanent of P, in band | `close=0x0` |
| 2 | a class 2 allocation, the kick that returns the page | `kick=+0x1000` |
| 3 | `cmd 1009` read, this is the window base | |
| 4 | `SIGNAL(GATE_GROUP_RELEASED)`: two renames at 0 µs and 50 µs, a reader sampling at 20, 40, 60, 80, 100 and 130 µs | `live=` |
| 5 | read 1 just after the samples, read 2 at 1.3 ms | `first=`, `second=` |
| 6 | `dip = base − min(read 1, read 2)`, hence the dose and the gate | `dose=`, `gate=` |

Measurement of 2026-12-06, 5 runs out of 6 with the current setting: `dip=0xCC0`, `dose=two`,
`gate=open`, `replies=0x202,0x202`, `joined=1/1/1`, second read at `+0x20` (nothing else in
the window). The sixth reads `0x660`: the gate remains a race.

The kick remains **before** the base read: without it, the `+0x1000` page return falls into
the window and cancels the dose. This is the only order that gives a readable dip, and that
is why the wave absorbs measurement 5d instead of following it.

The fork commit has been ported since 2026-12-06 and it runs: 64 dirty blocks written before
shaping, `cmd 10` in the window, lead of 2 ms. Measurement: `live=2,2,2,2` and `guards=0/0`,
so both handlers remain parked while the reader finishes at 1.4 ms. The dose is a state. In
exchange, the flush returns memory into the window and the dip is no longer `0xCC0`
(`first=0xD90`, `second=0x16B0`), so the gate must move to the fork form: two `cmd 1009` sent
by the trigger worker, compared to `0xCC0` plus the transients.

The trigger has been written since 2026-12-06 and it runs: fourth worker on the same gate,
80 µs sleep, `cmd 7` with a descriptor of `0x351`. Its first run
(`logs/20261206-130626-064Z.log`) answered `0x2eec02` and the readback `original`, with two
traps noted: its copy is **class 43** and carves its own page, so it does not take the fifth
chunk of P as the geometry above assumes; and the readback candidate must be a handle, which
shifts shaping by `0x530` if it is opened before the pipeline. The buffer geometry is
therefore to be re-derived from the class table before the next shot (see FINDINGS).

**Resolved 2026-12-07** by [`ALLOC-19`](findings/allocator.md): the `0x353` bytes are the
path copy, class 43, a transient allocation; the overflowing buffer is the constant `0x301`
scratch, class 42, so the geometry above holds. The `dip=0x1050` of this run remains
unexplained and proves nothing about the trigger class.

## Reading a wave

Three lines are expected:

```text
wave armed: guards=2 signal=0x… scheduling=28/5
7 wave release: close=0x0 kick=0x1000 chunks=128 closes=0/128 kick-open=1/1
7 wave: live=2,2,2,2,2,2,0 max=2/2 dip=0xcc0 first=0xcc0 second=0x20 dose=two gate=open replies=0x202,0x202 reader=6 joined=1/1/1
```

`live` is the number of handlers in flight at each sample, six before the first read and one
after. A handler counts when its **start** byte is set and its **completion** byte is not.
Both are necessary: without the start, a guard not yet signaled looks like a parked guard,
and the gate opens on a false positive (measured 2026-12-06, `live=2/2` at 20 µs for a guard
that leaves at 50 µs).

| `dose` | `gate` | what it means |
|---|---|---|
| `two` | `open` | both handlers hold their chunks at the same instant, the gate is open |
| `two` | `open-late` | same dip, but the reader arrived after the end of the first handler; the low-water proves the overlap, not the `live` witness |
| `one` | `closed` | the guards serialize, the page is not framed as the shot requires, we do not shoot |
| `page` | `carve-only` | the class 42 slab was carved in the window: `0x1000` of page, the dose is not readable in chunks |
| `none` | `inconclusive` | nothing moved: lost signal, dead worker, or resolved paths |

A `dose=page` is not a placement failure, it is another state: class 42 had no free chunk
left and carved a new page. In this case, it is the kick of the next wave or measurement 5d
that say where the page went, not the dip.

## The next work

If the gate opens, the rest is three additions, in this order:

1. **The trigger replaces the reader.** The reader worker already has the right shape: gate,
   delay, reads. The fork makes it decide on the spot, without a branch, by writing zero
   bytes in the path when the measurement does not land right
   (`memcpy(input, zeroByte, decision)`). Here the decision may stay on the PC side or the
   payload side, but it must not cost a multi-millisecond wall-clock round-trip.
2. **The trigger takes the fork form**: buffer of `aim + tail + 1` bytes (`0x359`), `..\` at
   the head, forged header written at offset `aim` *inside* the buffer. The aim is a distance,
   not a copy length. This is what `fieldPayload` does in `stage2-cache-channel.cjs`.
3. **The target remains single: `0x340`.** No aim sweep: the port targets a construction, and
   a run that does not alias is a short (hence safe) miss that says the construction is wrong
   by at least one page, not that we should try `0x1340`. **(Superseded: the burst ladder
   `0x670/0x1670` replaces the single target, PLACE-45/46. See the banner.)**
3. **Qualification** rereads `0x1400000` and compares to the content of offset `0`. Only
   after a semantic hit do we know the header landed where it should.

The wave criterion, to respect before any shot:

```text
dose=two  gate=open        gate open, the trigger can be written
dose=one  gate=closed      the guards serialize, do not shoot
```

## What has been learned and changes the work

**Returning a page happens at the next allocation, not at close.** Closing the 1953 hole
objects returns nothing (`−0x20`); the allocation after returns `0xF000` at once. Same for the
synchronizer: opening the 255 objects returns `+0x5E940`. That is why the fork places its
release in the wave, just before the trigger.

**Filling page P requires a class 2 allocation just before.** Without it, the 127 children
carve a new page (`0x1000`); with it, they cost exactly `0xFE0` and take the free cells around
the permanent. The fork diagram does not mention this trigger.

**The cap is ~18 entries, shared between sessions and domain objects.** Ten `cmd 200` targets
on an arena plus 8 `cmd 2` already open give 18; the next answers `0x328E02`.
`ConvertToDomain` failed the same way at the 19th session. The "10" is not a limit in itself.
The fork speaks of `targetRoots[0]` and `targetRoots[1]` in the plural: it is this cap that it
bypasses. **(Corrected by ALLOC-64 and ALLOC-65. See the banner.)**

**`cmd 2` on a domain root exists and costs `0x1C34`** (the fork measures `0x1DA0`). The
two-level packet form is needed:
`prepPacket(..., [[16,1],[18,0x10],[20,root],[32,CMIF],[40,cmd]])` plus
`write16(packet + 0x12, 16)`. A flat packet answers `0x2` or `0xc8`.

**A per-object cost measured on a singleton is worth nothing.** `cmd 200` alone reads
`−0x114`: the allocation triggers the return of pending pages and drowns the cost. Only group
deltas after stabilization are reliable.

**`GetEntryType` cannot prove that class 42 carves a page.** It frees its chunk before
answering, so five calls reuse the same chunk. Measurement made: `chunks=5 cost=−0xCF0`,
uninterpretable. Proof of carving requires concurrent holders, that is, the guards.

**`c5` sees the dose when the window contains the handlers.** The dose probe read `0x640`
regardless of the number of guards because it read after their return; production reads
`dose=4/4(8ch)` claimed for `ret=3690(17ch)` returned because its window also contains the pin
and the trigger copy. The placement wave, however, frames only the guard machinery:
`dip=0xCC0` over three runs. A dip remains a window measurement, not an address proof: it is
the readback that decides placement.

**Renaming two `0x301` paths charges `0x640`** when running alone, that is the `0x310` object
and a `0x330` copy (measurement `rename1`/`rename2` of 2026-12-06). Two renames together are
worth `0xCC0`, and that is what the wave measures.

**A missing-path rename answers in less than 100 µs.** The fork's 150/300 µs gap assumes the
commit holds the save mutex; without it, the first handler has already returned when the
second leaves, and the window sees only one guard (`live=0/2` at 400 µs, measured). The wave
therefore leaves at 0 and 50 µs.

**The pin and priority ladder guarantee order, not dose.** Assigning one priority per role
(`priority + index`, as production does) makes guard1 leave once guard0 is blocked in its
`send`, and the server then serves them one after the other: `0x660` over 3 runs out of 3 with
0 µs gap, `0x990` over 4 runs out of 6 with 50 µs. The three workers must be left at equal
priority (`WAVE_ORDERED_PRIORITIES = false`) to recover `0xCC0`, 5 runs out of 6. The dose
needs simultaneous arrivals: that is why the fork can afford order, its commit holds the
mutex while both guards park.

**The gate remains a race.** 5 openings out of 6 with the current setting. Production will
have to repeat the wave until it opens, like `selectTargetOwner`.

**Packet shape does not change the dose.** The fork's `buildDomainRenamePacket`, sent inline
on the save mount, charges `0x640` and answers `0x202`, exactly like production's flat CMIF
packet. The wave uses the flat form with a context: it is the only one of the two proven from
a native worker on this build, and the handler allocates the same buffers.

**The FS heap is not the payload heap.** `cmd 1009` reads `fsp-srv`'s free memory. Payload
frames, stacks and packets cost nothing to this heap; only sessions (`0x1C0` each) and the
server's internal allocations are visible there. A preparation allocation placed before
shaping therefore does not move the deltas of steps 1 to 6, it only shifts the absolute values
by `0x380` for the two guard clones.

**Production is healthy.** Full run of the day: 24.6 s, attempt 4, `0x1670`, `aliased`,
`miss=hit`, `handlesClosed=17/17`. The `0x1670` rung corresponds to `c = 8` in the distance
law, which confirms that eight chunks were actually held.

## Rules not to break

- Never send a command to the console without explicit request.
- Do not touch the sizes: page `128 × 0x20`, paths `0x301`, group `0xD0`, 7 MiB dirty.
- One `cmd 1009` read per sample; `readAllocationCounters` reads twice and returns the second
  reply.
- The probe must never write a path or shoot a copy as long as the dose gate is not open.
- The kick remains before the base read. Moved after, the page return masks the dose.
- A `dose=page`, `gate=open-late` or `gate=inconclusive` does not read as an open gate: it is
  reread in the full log before touching the trigger.
- In-flight guards hold the save mutex. A worker that does not answer leaves the FS session
  unusable until reboot, so the probe must never chain a copy after a `joined=0`.
- One wave per boot: the four guard chunks consume P. Gate stability is measured between runs,
  and a run with `gate=closed` does not mean the wave is wrong.
- The `live` witness requires the start byte before each `send`. Without it, a guard not yet
  gone counts as an in-flight guard and the gate opens for nothing.

## Files

- `examples/probe-solver.mjs` (2026-12-07): the same shaping reduced to the solver path, shot
  at `0x340`, 5 workers, decision in the payload. It is the phase 1 base.
- `examples/probe-placement.mjs` (removed from the tree): shaping 0→6, `runGroomingPipeline`,
  `openDomainCommand`, `describeStep`, `runConstructionOrder` (carve test, documented negative
  conclusion), then wave 7 (`preparePlacementWave`, `runPlacementWave`, `classifyWaveDose`,
  `describeWaveGate`).
- `examples/probe-guard-dose.mjs`: worker machine and dose arms, where
  `waveWait`/`waveSleep`/`waveSend`/`waveMarkDone` and `buildRawFrame` come from.
- `llm/archives/PROBE-PLACEMENT-SPEC.md`: specification P1 to P4.
- `llm/NS2JB-DETERMINISTIC-ANALYSIS.md`: reading of the fork.
- `src/core/config.mjs`: `describeDose`, `describeCounterDose`, `planShotComposition`.
- `src/core/helpers/wave.mjs`, `src/core/log-format.mjs`: dose span + `ret` counter.
- `tools/test-guard-plan.mjs`: tests of the pure dose functions.

`npm run check` passes: 27 tests, 0 failures.
