# Handoff: the storm, the floors, and the state of class 51 (2026-12-10)

> **Archived on 2026-12-14.** Lessons of this handoff absorbed by the findings: closes returned at +2 ms (ALLOC-61), attribution of the endogenous deposit (ALLOC-62/45), recovery without storm (ALLOC-70), disposable session measured (FRACTION-RETURNED-EXPERIMENT.md).

> **Update of 2026-12-10, session 2.** Three points fell on the same day. The
> "deferred by ~400-500 ms" of closes (point 4) is the `cmd 1009` interval, not the
> service: the return is full at +2 ms (ALLOC-61). The disposable session of the drain was
> measured: 74-83% of a pass population becomes counted free and unservable, and
> the next pass crosses at 34-39 lights (ALLOC-62). The wave fired three times with a dose
> in the band without a hit, each time on a victim recycled cleanly (WAVE-29). Detail
> and next experiments: [`FRACTION-RETURNED-EXPERIMENT.md`](../FRACTION-RETURNED-EXPERIMENT.md).

Session of 2026-12-10, two console boots, ~45 solver runs and 3 storm probe runs.
Everything that follows is measured on console unless stated otherwise.

## What is established

1. **The non-pausable thread has a name: `1x_unblock`, priority 59, core 5.** `svcSetThreadActivity`
   refuses `0xfa01` on handle `0x2a81b6` at every window (15/15 over two boots, only the tid
   changes). Priority 59 = the second-to-last in the list: a low-priority helper, consistent with
   a thread that must run to unblock a kernel wait.
2. **It is not the eater.** 204 s of fasting freeze, lake standing before it, zero chunks consumed.
   The full thread list is named in the logs (`AK::*`, `mxc_proc0/1`,
   `AsyncWorker1`/`MainWorker1`, `Logger`).
3. **The deep retry storm does not exist on an idle menu.** Ten windows of 3 s of thawed game
   moved the counter by `0xC0` in total (jitter), that is zero chunks. The narrative "catch-up ate the landed stock" is dead. `EARLY_DEEP_RETRY_EAT_MS = 0` since.
4. **Closes return, but deferred by ~400-500 ms.** 442 closes → `returned=0x0` read immediately,
   then `+0x30C5C0` at the first poll at 500 ms, that is the full cost (`0x30D450` expected).
   Any measurement taken immediately after a close is therefore false.
5. **`c5` does not distinguish the two release modes.** Chunk returned to its partial slab:
   +`0x600`. Slab emptied, 3 pages to the buddy: +`0x600` per chunk too (`0x3000 / 8`). The real state of
   class 51 is invisible to the counter; only the crossing reads it.
6. **`c3` is the only input counter that moves**: `0x14000` → `0x1D24000` then plateau, while
   `c5`, `c0`, `c6`, `c9` are motionless to the bit. 30 MB does not fit in 6 MiB of FS
   heap, so it is not the cache: unexplained.
7. **Rebooting the game does not reset the heap to zero, only the console reboot does.** `fsp-srv` is
   a system service: it survives game restarts, so accumulated stock remains. Proof: the
   13:03 run (game reboot) has the same input values as the 13:00 run (console reboot) but
   the window fails twice instead of collapsing.
8. **Refusal poisoned the next run**: the "lake outlasted" path exited without
   `reconcileHeap`, the heap stayed at the floor, and 9 of the 13 chained runs arrived at `0x94d80`
   without measuring anything. Fixed; after the fix, 14 consecutive refusals all recovered
   (`drift=0x0` or `-0xc0`) and each following run arrived healthy.
9. **The native victim handoff works**: take 1 at `0x6280` rejected, take 2 at `0x10` accepted,
   `chunk 0 at P+0x1000`. The transport index correction (the close is at step 1, the open at 3)
   is in place but not yet reread on console.
10. **The floor is not the lever.** Lowering the floor pair by `0x6000` (+3 lights)
    changed nothing: the window stops at its budget, not under a population threshold.

## The current model

```
the window crosses  ⟺  free chunk population of the class  <  window budget
budget              ≈  (free left by the pipeline − floor) / 0x1C48   →  192 to 201 lights
population          ≈  58, 67, 87, 126, 146, 153, 163, 177, 194 when it collapses
                       ≥ 195 otherwise
```

What decides is therefore a **collapse** of the class between two passes, not a margin. It falls
about once in three to once in five, regardless of:

- the wait after closes (poll 400 ms: 1/5; timer 3 s: 3/5 then 1/5, the 3/5 was luck);
- the order of closes (reverse: 2/7, before: 0/19, p ≈ 0.06, suggestive, not conclusive);
- the floor (see point 10).

**What the model does not cover: why one pass empties the class and the other does not.** The most probable hypothesis is *slab purity*: a slab whose 8 chunks
belong to us empties at `used == 0` and returns its 3 pages; a slab shared with the game keeps a chunk
and remains partial. But nothing proves it, and `c5` cannot see it.

## The next experiment, specified

**A disposable session for drain lights.** If the shared content stack (T128/T130) retains
chunks until the last holder, closing the session must make the population fall back to zero and
make the crossing reproducible; that is what `closeHandle(arena.session)` already does at the end of a
run, and it is the only thing that has ever returned anything measurable.

- **where**: `saturateSpanClass` opens today on `arena.session`. Open the drain lights on
  a dedicated arena, close it as a block between two passes, then re-mine.
- **prediction**: the pass following the close crosses at 0-8 lights (like `front@0` of the
  13:00 run and the `58`, `67`, `87` of the 3/5 series).
- **measurement**: `landed=poll N` + the depth of the next crossing, in the log.
- **risk**: the aim targets `P + 0x1000`; changing session can change the address where the fresh
  slab is carved. To validate on a fresh boot, with a clean rollback.
- **plan B**: force a complete emptying by a burst of opens until exhaustion, then return.

## Campaign protocol (measured)

- **Three consecutive runs per reboot, 2 s between the end of a run and the sending of the next.**
  The external unknown (the game's churn during loading) makes the boot vary from one run to
  another: an isolated point is worth nothing, and three runs in the same session compare with each other.
- **Console reboot** between campaigns, never a game reboot.
- The loader appears after the save loads: `npm run send -- --wait-ready …` so as not to
  miss the window (build once, poll the port every 300 ms, fire on the first response).
- `--relay <pc-ip>` + `npm run relay` for long runs: the send socket cuts at 240 s.
- Three dry runs in a row = dead boot, reboot.
- The wave freezes about 1 time in 10 (known fragility zone, ALLOC-58). A freeze is not a
  floor problem: the frozen run had 1.4 MB free.

## Code state

- `examples/probe-solver.mjs`: `EARLY_DEEP_RETRY_EAT_MS = 0`, `PAUSE_GAME_THREADS = false`, native
  victim handoff, exit by session close, `reconcileHeap` on the refusal path,
  pass instrumentation (`window start/lights/cached/between/front/end`) and
  `closePassAndMeasure` (landing poll + 3 s floor).
- `examples/probe-storm.mjs`: the storm probe, three phases (names, fasting, fed).
- `tools/send.mjs`: `--wait-ready`.
- Session commits: `7835d05` (visuals), `3fadf6f` (send), `9a0f7df` (storm), `7c7990f` (a1),
  `19cea9b` (solver). Clean tree, `npm run check` green.

## Logs to reread

| log | what it contains |
|---|---|
| `logs/20261210-120054-802Z.log` | the fresh boot that passes grooming with a front at index 0 |
| `logs/20261210-121715-803Z.log` … `-121857-475Z.log` | the 3/5 series, pass 2 crossing at 58/87/67 |
| `logs/20261210-121857-475Z.log` | the freeze mid-wave, `after-fill=0x15dc40`, 1.4 MB free |
| `logs/20261210-110706-717Z-persist.log` | 30 runs of the same boot: 7 crossings then 14 refusals |
| `logs/20261210-102214-488Z.log`, `-102823-003Z.log`, `-103727-034Z.log` | the storm probe, 306 s of freeze, 0xC0 eaten |

## Open questions, in order of value

1. **Why one pass empties the class and not the other**: it is the lock of all placement.
2. **`c3`** (0x14000 → 0x1D24000): the `cmd 1009` handler will name it. It is also the lead for
   a level oracle, which `c5` and `c7` cannot give (ALLOC-33).
3. **The wave**: dose off-band (`0xf50,-0x80` against `0x1500..0x2100`) even with `parked=5/5`,
   WAVE-24. It is the last obstacle before a hit, and grooming passed 3 times today.
4. **The wave freeze (~1/10)**: correlated with the known fragility, or with something else?

## Documentation debt

Nothing from this session is in `llm/findings/`. There are three entries to write:
`1x_unblock` + the flat sweep; the ~500 ms deferral + `c5`'s blindness on the two release
modes; the population ratchet with its measured crossings. This handoff can serve as a
source, and the next entry will take ID `ALLOC-61`.
