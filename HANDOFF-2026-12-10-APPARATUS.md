# Handoff, 2026-12-10, the apparatus evening

> **Note of 2026-12-14.** Handoff of 2026-12-10 at HEAD `7e8c8b3` (solver branch): the order
> population → hold → groups → edge coded that day is refuted by PLACE-27/29 (it is the order
> pressure → groups → edge that violates best-fit; see PLACE-29 for the mechanism); the
> miss statistics of this corpus are reread with WAVE-37 (shots refused by the fire gate
> have a trivial readback).

Resume notes for a fresh session. Read this file first, then `llm/README.md` if routing is needed.
Everything below is measured unless stated otherwise; the logs are in `logs/`, the facts in
`llm/findings/`.

## Where the research stands, in three sentences

The early chain builds the fork apparatus and measures it: hole, edge, 100 pages of pressure,
page P, recycled victim, pin, release, guards. **Seven `geometry=proven` with `readback=original`**
(proven misses) against zero hits, including with pressure scaled to the exact fork scale.
Four of the five investigation leads answer that our apparatus is right (extent rule, aim,
chunk 0 direction, pin): only the second adjacency premise and the readback measurement remain.

## What is coded (HEAD `7e8c8b3`)

| commit | what |
|---|---|
| `23e266c` | the population (hole + pressure) goes **after** the hold, otherwise the hold opens nothing |
| `67e2db0` | the hold `keep` pays for the population, and the brackets count `0x1C0` per session |
| `bd15a57` | second lever: 20 `cmd 1200` groups of 59 objects (60 pages) + 40 `cmd 400` pages = 100 pages |
| `b92aa6b` | hole reduced to **6 pages**, edge moved **after** the pressure and the groups |
| `a9812e0` | per-worker log of the wave: `done=` and `replyRaw=` |
| `a75fc20` | **a single attempt, f=0** (`SWEEP_MAX_F = 0`, `SWEEP_ATTEMPTS_PER_F = 1`) |
| `7e8c8b3` | **one reply slot per copy**, labeled by `step.end` → field `writes=` |

`npm run check` green, 37 test files, bundle ~155 KB.

## The five openings: the answers

Files: [`OPEN-QUESTIONS.md`](archives/OPEN-QUESTIONS.md) (answers at the head of each section),
[`LEAD-A-ANSWER.md`](LEAD-A-ANSWER.md), facts `ALLOC-68`, `PLACE-28`, `PLACE-29`, `PLACE-30`.

- **A, extent rule: our model is correct.** Smallest non-empty bin `≥ R`, head = last
  freed (LIFO), split takes the bottom and reinserts the `S−R` remainder **at the head of bin `S−R`**, coalescence
  immediate and bilateral, bins = exact number of pages 1..255, `≥ 256` scanned. Not powers
  of two. Pool = 6 MiB expHeap at `module+0xad9000`, not the B region.
  **To keep for what follows**: the remainder of a split goes back to the head of a smaller bin, so a
  pressure leaves a *staircase* of remainders that the 3-page front would prefer to the hole block.
  That is the next angle if geometry comes back to the table.
- **B, the class 51 slab is 3 pages, `0x600`, 8 chunks** (`0x3000 / 0x600`, console proof
  chunk 7 alive). The 10 chunks of the paper were wrong. **`c = 4` is not an index in the victim
  slab**: it is the index of the trigger buffer in its class 42 slab (1 page, 5 chunks
  of `0x330`), `aim = 0x1000 − 4 × 0x330 = 0x340`, and the aim lands on **chunk 0 of slab 51 at
  `P + 0x1000`**, margin `0x2AE`. Our shot aims at the right byte.
- **C, closed.** `recycleVictimChunk` exists in no fork; the quoted sentence is our log.
  "chunk 0" = the recycled chunk (LIFO head) and it coincides with chunk 0 in address, because
  the boundary is the open classified `front`, therefore the one that carved a new slab.
- **D, the pin is identical on both sides**: 128 `cmd 400` objects of 0x20 = one page, refused
  otherwise. `P + 0x1000` means the same thing. `pinAllocationBytes = 0x3530` is a **misleading
  name**: it is a `cmd 200`, 3.32 pages. The pin leaves the suspects.
  Falsifiable prediction: removing the pin step must change neither `charges`, nor `dose`, nor
  `readback`.
- **E, not yet read.** This is the only open lead: the readback is identical character for character
  over 24 runs (`reply=0x2eec02 … alias=61df639c95ac6d…`), which is suspicious for a measurement
  supposed to depend on the heap.

## Next step, in order

1. **Read answer E** at the head of `archives/OPEN-QUESTIONS.md` §E (it may have been filled in since).
2. **Three runs**: `npm run example:probe-solver:logs -- --wait-ready <console-ip>` (IP
   `<console-ip>:9026`, 2 s between runs, console reboot between campaigns; never launch
   `send`/`persist` without explicit request).
3. **Interpret `writes=`** on the single run line:

   ```text
   Sweeping f=0 repeat=0/1  parked=N/2  done=g0:1,g1:1  replyRaw=...
   writes=e17:…,e7:…,e6:…,e5:…,e4:…,e1:…,e0:…  readback=…  geometry=…
   ```

   - seven identical non-zero values → the seven copies return the same, the miss is not there;
   - one different value → that is the faulty copy, and the `readback=original` is explained;
   - seven zeros → the offset of the first word is not the right one (like `replyRaw`), it needs calibration.

4. **Known residue to settle**: `joined=1/1/1/1/1/1/1` displays **7** joins while the trigger
   carries **9** sends (7 copies + 2 counters). Understand which ones are not expected before
   concluding anything about the copies.

## Useful constants from `examples/probe-solver.mjs`

`TRIGGER_AIM = 0x340`, `TRIGGER_ALIAS_PREFIX` (18 bytes, 7 copies at ends 17,7,6,5,4,1,0),
`GAP_PAGES = 6`, `GAP_EDGE = 33`, `PRESSURE_PAGES = 40`, `PRESSURE_GROUPS = 20` (59 objects,
`GROUP_CMD = 1200`), `EARLY_KEEP_PAGES = 441`, `SESSION_CEILING = 20`, `SWEEP_MAX_F = 0`,
`SWEEP_ATTEMPTS_PER_F = 1`, `SETTLE_MAX_POLLS = 10`, `SETTLE_POLL_MS = 20`, `SESSION_BYTES = 0x1C0`,
`PAGE_OBJECTS = 128`, `OBJECT_BYTES = 0x20`, `WAVE_GUARDS = 2`, `WAVE_MAX_DRAINERS = 4`.

Measured budgets: 27 arenas then freeze, 39 held sessions kill the console, `cmd 400` = 499
objects/session, `cmd 2` = 454 lights/session, `cmd 1009` returns a **minimum since the previous
read** (always ≥ 2 identical samples for a level).

## Console fragilities, learned the hard way

- ~1/10 boots freeze at wave launch.
- A wave that leaves with less than 16 KB of margin above the floor dies (15:56: `f=5`).
- The 15:56 run produced a full sweep and its summary, then **died at wave teardown**,
  not during a shot. A run without a wave finishes cleanly. To investigate if this repeats:
  it is what prevents chaining runs.
- Guard parking is a draw per boot: without it the attempt is `refused:parking` and says
  nothing. `SWEEP_PARKING_RETRIES = 0` currently, to set to 1 if sampling remains poor.

## Console protocol

Reboot **console** (power-cycle if frozen), load the save, say go. Runs:
`npm run example:probe-solver:logs -- --wait-ready <console-ip>`, 2 s between runs.
Do not touch local artifacts. `llm/resources/` is read-only.
`llm/` is **outside git**: the docs are not committed.

## Tree state

HEAD `7e8c8b3`. Files from the other session not committed, do not commit:
`.oxlintrc.json`, `package.json`, `src/core/ipc/sessions.js`, `examples/probe-drain-capacity.mjs`.
