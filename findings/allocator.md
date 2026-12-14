# Switch 2 FS Allocator

What the Switch 2 FS module does with memory: size classes, `c3` and `c5` counters, expHeap pool,
storage caps, cost of an object.

<!-- NOTE 2026-12-14 (end of RE session): the ALLOC-91/92 entries below anchor today's measurements in
static RE (T138, the RE notes). They do not refute anything measured. -->

Index of all facts and their statuses: [`../FINDINGS.md`](../FINDINGS.md). IDs were fixed on 2026-12-07
and never renumber. The order is broadly newest first, a few insertion inversions remain; the
authoritative index is [`../FINDINGS.md`](../FINDINGS.md).

The status qualifies the strongest proof the entry cites, not its conclusion. Statuses `corrective`,
`corrected`, `refuted` and `obsolete` mark an entry that contradicts or replaces an earlier fact: read
it before applying the one it targets.

> **Generation note (2026-12-14).** Entries from December 08 to 12 that cite constants absent from
> `main` (`EARLY_KEEP_PAGES`, `PRESSURE_GROUPS`, `GROOM_TAIL_PAGES`, `CLOSE_SETTLE_FLOOR_MS`, …)
> describe the **solver generation**: its code lives on branch `test/determinism` (publication planned
> under the name `experiments/solanum-port-attempt`) and was never committed to `main`. Current
> repository code is `src/core/` (production chain). Measurements remain valid; the injunctions
> "restore X / X is alive" apply only to the solver branch.

<!-- toc -->

## The read-fill: reading game content parks its cache, ~0.94 page/Mio on a decreasing average, budget ~4.7 Gio (2026-12-14)

`ALLOC-91` · 2026-12-14 · measured (`logs/20261214-123225-907Z.log` airplane fat state 0x94000, 64 Mio
curve; `-122854`/`-123134` tight states)

**The fact.** Opening the content storage (cmd 200, ~4744 Mio) and reading into it parks the content
read in the buffer manager cache (region A): on a fat state, 64 Mio read took 0x94000 → 0x58000. The
curve decreases: ~5 pages/Mio at the soft edge of the fat window, ~1.7 in the middle, ~0.6 at the
bottom; measured average yield is ~0.94 page/Mio, against ~2 pages/Mio for write-park cycles walled at
~44 Mio of save. On a tight state, reads consume the last window then spin in place (pinned at 0x0, 64
Mio) **without ever growing the pool**; the lever is safe by construction. A plateau guard (four flat
polls → hand over) bounds the phase when its marginal yield dies.

**The consequence.** The save battery wall does not exist for this lever: a deep sleep (~180 pages)
costs ~200-360 Mio of reads, a few minutes of IPC, zero save bytes. The storage closes before attempts
(PLACE-37 discipline). Block size changes nothing (yield is driven by bytes read, not calls); guard
patience does: during sleep, a 16 Mio flat cut the phase and we will not know whether there was more to
take.

---

## Soft parking against hard parking: the read cache evicts in seconds, the committed file holds until the shot (2026-12-14)

`ALLOC-92` · 2026-12-14 · measured (logs `20261214-123621-108Z.log`, `-123724-529Z.log`,
`-123843-826Z.log`, three measured rebounds)

**The fact.** Read parking is **evictable**: as soon as game traffic wants room, the level rises from
+0x4000 to +0x14000 in a few seconds (three runs in a row, the rebound every time). Parking from
write-park cycles is **tied to committed files**: pinned states stayed pinned across all attempts. The
gate therefore separates the two roles: reads close fast, settle watches the rebound (2 s poll, verdict
at three still polls, 30 s cap), cycles pin what remains.

**The consequence.** A drain is proven not at the level it reaches but at the one it **holds** at shot
time. Any phase relying on read cache must go through a settle before anything trusts its landing.

---

## The two parkings cannibalize each other: the first write-park cycle after a live read-fill evacuates the read work in one go (2026-12-14)

`ALLOC-93` · 2026-12-14 · measured (logs `20261214-125955-516Z.log`, sleep 0xa4000, cycle 1: 0x70000 →
0x98000)

**The fact.** During sleep, reads closed 0xa40000 → 0x70000 (52 pages), the guard cut them on a flat, and
the battery took over; its **first** create evacuated 0x28000 (40 pages) of the reads' soft parking in a
single cycle. Run net: 68 pages (0xa4000 → 0x60000), exactly the battery-alone cap measured in the
morning; the reads' contribution was eaten before the shot. The evening promoter run had escaped the
trap by luck: its settle had let the rebound land before the battery.

**The consequence.** Settle must run **every time reads have run** (band reached or not): rebound dies
first, then pin leans on an already stabilized state; otherwise the battery re-parks ground already
paid for. Both parkings live in the same cache arena: never write-park while a live read-fill holds the
level.

---

## Airplane mode is a fat-state generator: the network toggle releases ~80 pages, and the window of a fresh boot breathes by itself (2026-12-14)

`ALLOC-94` · 2026-12-14 · measured (logs `20261214-123225-907Z.log`: 0x14000 → 0x94000 after toggle;
`-123134`: 0x0 → 0x14000 in ~4 min between two runs)

**The fact.** Two short-term pool dynamics, found while testing without sleep: (1) toggling airplane mode
**after** loading the game releases the network stack caches; the window jumped from 0x14000 to 0x94000,
an instant fat test bench without a sleep cycle; (2) a fresh boot's window **breathes**; between two
runs ~4 min apart, the level rose from 0x0 to 0x14000 by itself (~5 pages/min of reflux), then attempts
re-consume it. The level moves by ±0x4000-0x14000 on scales from seconds to minutes, driven by the
game's FS cycle.

**The consequence.** A fat test state takes seconds (airplane mode) instead of a 15 min sleep cycle; it
is the bench that produced the hit and the evening promotion. And no level read is frozen: a gate that
decides must re-poll (settle is the translation), never trust a number older than a few seconds.

---

## c3 is a free floor, not a counter: a real rise in free requires a read window with no consumption (2026-12-14)

`ALLOC-91` · 2026-12-14 · static RE (T138, `RE note T138`)

**The fact.** Field [3] of the cmd 1009 report is the `+0xb8` of the region A buffer manager: the
**minimum free observed since the previous clear**, written at each successful allocation (`0x18455c` in
`FUN_001844c0`, the only site outside clear), reset to current free at each read (getters THEN clear in
the handler). A read therefore cannot rise above the floor set by the previous one: if free really
rises, the **next** window, without consumption, shows it, and only that one.

**The consequence.** Measurement discipline for any probe asking "did free rise" (release, teardown,
sleep): **two consecutive reads with no consumption between them; only the second is honest**.
Conversely, a flat over ONE window after a release proves nothing (watermark lag alone produces it);
the flat over 47 more windows (ALLOC-88) proves retention. Field [4] of the report is the buffer manager
eviction counter: non-zero, it signs a real shortage served by eviction over the window, a free oracle
for stock probes.

---

## A cycle's parking is the save layer cache: delete invalidates nothing, stock serves through hits on recycled indices (2026-12-14)

`ALLOC-92` · 2026-12-14 · static RE (T138) + measurement (ALLOC-86 to 88, not refuted anew)

**The fact.** Each 0x4000 block cached by the save HIVE layers (data [3,3,6,33] slots, meta [3,6,33])
is a region A page allocated to the buffer manager (`0x1bda60`, erratum T131.5: not expHeap). Commit
flush keeps the recorded ranges; **delete removes the directory entry and returns the clusters, but
invalidates no data cache entry**; the pages remain held. BM eviction policy is FIFO by insertion with
a double class threshold (refcount > 128 entries AND total ≥ victim + 32 Kio): a stock < ~2 Mio is
**never** evictable. The post-teardown flat is therefore explained by **hits**: freed clusters are
reassigned to following creates, which fall on still-live cache entries and allocate no fresh page.

**The consequence.** The parking lever cannot return through a better keep/recycle rule (confirms
ALLOC-88 with the mechanism): on a boot with history, creates are served by the orphan cache as long as
indices recycle. Yield per cycle = **distinct** metadata pages (extent chain in the allocation table,
directory, hash nodes); the data cache rolls over ≤33 slots and does not accumulate. The 12-28 page
variance has as main candidate the cluster map fragmentation at create time (scattered chain = more
distinct table pages): the pre-fragmentation probe settles it, not RE.

---

## Game consumption is the only drain source without battery or stock: the wait-lever (2026-12-14)

`ALLOC-90` · 2026-12-14 · measured (all day, `logs/20261214-104930` to `logs/20261214-115857`, three
distinct contexts)

**The fact.** Three rates across three contexts: fresh menu ~1.5 page/min (32 pages in 21 min);
post-run boot ~2.7 pages/min (0x58000→0x50000 in ~3 min, despite live evictable stock, ALLOC-88);
sleep menu ~4-5 pages/min (ALLOC-85: 0xa0000→0x28000 in ~26 min). Sleep regrows the heap over time: a
re-sleep reads 0xb4000, the heaviest ever measured; time spent in sleep plays against the drain, not for
it. The wait-lever coded on these rates: after parked cycles, poll every 10 s with a log beat per poll
(PLAT-12), exit on band, cap 25 min, fresh boot never reached (no-op at entry).

**The consequence.** The residual gap of a sleep after battery (~24-36 pages) closes in ~5-9 min at
sleep rate: it is the only measured path to the calibrated pair (start=0x40000 → before-alias=0x4000)
on out-of-band states, and it spends nothing: no held page, no Mio of save, the gate sleeps and rereads.

---

## The small-cycle queue is refuted: ~0.5 page/Mio, and its 128 metadata trees starve the pin (2026-12-14)

`ALLOC-89` · 2026-12-14 · measured (logs `20261214-113650-810Z.log` queue armed;
`logs/20261214-113938-313Z.log` disarmed)

**The fact.** The density bet, many small create+write+commit cycles (64 Kio) yielding more pages per
Mio of battery, fell: batch 1 returned 4 pages, batches 2 to 10 strictly flat, i.e. ~0.5 page/Mio
against ~2 for 7 Mio cycles. Parking has no fixed per-cycle component at this size. And a causal side
effect: queue armed, 2 of 6 attempts failed to qualify the pin (`pin state frozen`); queue disarmed the
next run, 0 of 6; the 128 metadata trees ate the chunk stock the pin carves from.

**The consequence.** The queue is disarmed (`REGIME_TAIL_ENABLED = false`, code kept, locked by its
comment). Do not rearm without a bounded chunk budget: class-42 stock is the carve source of both pin
and shot (ALLOC-85), and file metadata consumes it at at least one tree per file. Large-cycle density
(~2 pages/Mio) remains the only measured one.

---

## The evictable stock IS the previous parking: the parking lever is dead on any post-run boot (2026-12-14)

`ALLOC-88` · 2026-12-14 · measured (logs `20261214-113938-313Z.log` then `20261214-114441-536Z.log`,
same boot left standing)

**The fact.** After teardown (which deletes parked files), the gate reads 0x50000: the drain survived,
returned pages land at following allocations, not in the free counter. But no cycle yields anymore: 48
recycled cycles flat (113938), then 7 keep-always cycles, 49 Mio parked, still flat (114441). The clean
cache of deleted files, the evictable stock, serves creates in place of the pool, and its size is the
previous run's total parking (~50 Mio): the useful battery (~44 Mio under the guard) can never exhaust
it. Recycling per cycle worsens the lock: each delete returns cache to stock.

**The consequence.** Parking is a lever only on boots without parking history, fresh or sleep, where
cycles yield from the first (105231, 111921). On a post-run boot, only game consumption still lowers
(ALLOC-90). No keep/recycle rule changes this verdict: the limit is structural, not implementation, and
the next agent must not retry parking on an already drained boot.

---

## The save is the drain battery: ~60 Mio free, and attempts require >12 Mio or refuse (2026-12-14)

`ALLOC-87` · 2026-12-14 · measured (logs `20261214-105407-757Z.log`, named refusal of temporary save
preparation)

**The fact.** Eight absorption cycles parked 56 Mio on a save that has only ~60 Mio free: preparation of
the attempts' temporary save refused (`insufficient-save-free-space; bytes=5931008;
requiredMoreThan=12582912`) and the run exited `STATE IS UNKNOWN` (hard reboot). The free-space guard,
checked at each parked cycle (first 24 Mio, lowered to 16 Mio: margin = 4 Mio above the measured need),
removes that failure class: guarded runs afterward suffered no starvation, and the `save-space guard`
verdict names the stop honestly.

**The consequence.** The budget of a parking drain is the save's free space minus the ~12 Mio of the
attempts' temporary save, about six 7 Mio cycles at full open. Any design that spends the save must
guard each cycle, and the gate's startup purge (`recovered a leftover drain tree`) returns the battery
after a crash that short-circuited teardown.

---

## create→delete recycles to zero: a parking drain deletes after the run, never per cycle (2026-12-14)

`ALLOC-86` · 2026-12-14 · measured (logs `20261214-104930-497Z.log`, 48 cycles, first real execution of
the gate)

**The fact.** Cycle 1 returned 0x1c000 (28 pages), cycle 2 four pages, cycles 3 to 48 strictly zero at
0x8c000: the deferred returns of each cycle's delete serve exactly the next create (ALLOC-14); after the
first cycle lag, net yield cancels. The fix (do not delete per cycle, keep parked files, teardown after
attempts) validated on the next run: 72 pages in 6 cycles, each cycle yielding from the first
(`logs/20261214-105231-160Z.log`, then 68 pages at `logs/20261214-111921-949Z.log`).

**The consequence.** Any FS parking drain is monotone by construction: the yield of 7 Mio keep-always
cycles is ~12-28 pages per cycle (a variance, not a constant), deleting parked files belongs only to
teardown, and only rereading c3 after each cycle makes yield knowable; no model predicts it, the gate
measures it.

---

## The class-42 stock on a sleep boot exceeds 24 chunks: the dose cannot empty it (2026-12-14)

`ALLOC-85` · 2026-12-14 · measured (logs `20261214-102004-275Z.log`, probe-class42-stock, worktree of
`test/determinism`)

**The fact.** The stock probe parks K renames (2 class-42 chunks held each) behind the burst of 56
dirty writes + solver cmd 10 (the verbatim recipe: parking comes from the request queue the burst
builds, cmd 10 then holds the mutex ~20-25 ms, measured flight 19-25 ms per storm). Ascending sweep
K=1..12 on a sleep boot: **12 valid storms, all renames at 0x202, no page carved**, c5 strictly flat
across 24 chunks held concurrently. On a fresh boot, the wave dose (8 chunks) empties the stock; on
sleep, the stock exceeds 24, 3× the fresh depth, at the cap of what the handler pool (12 workers × 2
chunks) can hold simultaneously.

**The consequence.** The class-42 stock is a confirmed thief of sleep shots: the dose never empties the
partial slab list, so the trigger scratch never carved fresh; the write lands in a hole of a stale slab
and the aim dies without any page moving. But emptying it would not suffice: the fresh carve would fall
on the order-1 head of the buddy, a block freed by sleep (ALLOC-84, the policy read in the module:
smallest adequate order, LIFO head). The two walls stack; the sleep regime is causally closed layer by
layer: class-2 (well ≥127 pages), class-42 (stock > 24), pages (sleep heads), level (correlate,
PLACE-37). Fresh sessions only, now a theorem of the model.

**Two operational facts of the probe.** (1) The third `ipcOpenFile` of an object moved onto a clone
session fails: the object table does not return the slot on close; a file handle is reused, not
reopened; blocks re-salted by write (zero option) arm each commit without open. (2) Between probe runs,
the game at the menu consumes the sleep window by itself: c3 went from 0xa0000 to 0x28000 in ~26 min
(~4-5 pages/min). Prolonged post-sleep idle could reintegrate the fresh domain; the REGIME gate would
say so (`before=0x4000`), and it is the only free experiment left for the sleep regime.

---

## One hundred twenty-seven pages of class-2 pressure: no page carve, no countermeasure in the 16 counters (2026-12-14)

`ALLOC-84` · 2026-12-14 · measured (logs `20261214-095423-535Z.log`, probe-buddy-bins-v2 on a sleep
boot + six loose attempts)

**The fact.** The deterministic-era bins probe (branch `test/determinism`, worktree `local working copy (outside repository)`) emptied ~16,250 cmd 400 objects (127 pages of c5 footprint, arena 1 at 14,976
objects, arena 2 refused at ~1,382 by `transport=0x25a0b`, the domain limit ~16K) then opened 100
content storages on 10 sessions. Throughout the run: `c5` drops by exactly 0x20 per object and `c6` by
0x200 per storage; **`c3` never moves**, and none of the 16 counters shows a page carve. The final drift
makes the starting state byte-identical (`c3: 0xa0000→0xa0000`, `delta=0x0`). Opening a storage does not
touch c3: only the first **read** carves the window (the candidate's `-0x18000`, ALLOC-07).

**The consequence.** The class-2 hole population absorbs ≥127 pages of demand without forcing a fresh
carve: 96 on a virgin sleep boot earlier the same morning (ALLOC-83), 127 on a loaded sleep boot. The
`BURST_PAGE_SCHEDULE` therefore cannot move geometry in the sleep regime at any reachable dose; the
fork so1anum extent pressure (ANALYSE-NS2JB-DETERMINISTE §4.3, 12,800 allocations to remove competitors)
is starved by the same well: any deterministic revival for sleep requires a pressure vehicle that
reaches page level, and the only measured one is the first read (drain family, refuted for aim control
by PLACE-37). The sleep regime has no payload lever left. The causal basis now exists in the RE code:
the selection policy is read in the module, reading corrected by ALLOC-68 (T118): exact-page bins
1..255, smallest bin ≥ request, LIFO head, bottom split, and not "smallest adequate order" as T116
said; a class slab carves only when its partial slab list is **empty**; and `c3` is the buffer manager
free peak (region A), it does not see region B where the shot lives. Sleep leaves a class-2 partial
slab list of at least 127 pages (measured above): any class-2 request is served by these holes, never
by a page carve, so the burst's held pages never descend into the zone below V and `d` never moves. The
"buddy order" question of SHOT-MODEL is answered by the policy; what is missing is the runtime state
(block layout, true well depth, and the actor that creates the zone below V, open even on fresh boot,
PLACE-33 correction of report §4.1).

**The method remains available.** The probe runs from the branch worktree (`npm run send -- --entry
examples/probe-buddy-bins-v2.mjs --save-logs <ip>`): read-only, safety floor at 0x7E000, arena
rotation, verified drift. It measures the absorption depth of any boot state in three minutes.

---

## The class-2 lever does not reach the c3 gauge: twelve thousand held objects do not lower the level (2026-12-14)

`ALLOC-83` · 2026-12-14 · measured (logs `20261214-091835-386Z.log`, loose regime made by sleep,
saturation armed at 96 pages)

**The fact.** The saturation bench ([SATURATION-PROTOCOL.md](../SATURATION-PROTOCOL.md)) loaded its
full budget on every attempt, 96 batches of 128 cmd 400 objects, i.e. 12288 objects held through the
copies, `charged=0x601c0` in c5, on a loose boot whose level read `before-alias=0x64000` (96 pages
above fresh, `start=0xa0000`). Counter 3 did not move a quantum: `c3=0x64000→0x64000 ·
stop=pages-charged` on all six attempts. On the same trial, the candidate carve lowered c3 by
`-0x18000` (`state=0x84000→0x6c000`): the gauge responds to storage carves, never to the class-2
object flow. The sweep ran its six canary shorts intact, 42 waves accepted, margins 766-1742 µs; pin and
copies did not get out of phase, the miss is purely spatial (PLACE-34 reproduced with saturation armed).

**The consequence.** The saturation weapon can never engage its target: on a fresh boot the level
already reads the target (logged no-op), on a loose boot the lever does not move the gauge; the
`stop=pages-charged` is the honest stop of a budget consumed for nothing. Only storage carves lower c3,
and 0x60000 of relief would require about forty more open storages, the territory of ALLOC-65's fatal
cap: the loose regime remains out of payload reach, fresh sessions only. `SATURATION_LEAVE_C3 = 0`
disarms the weapon and the sweep becomes byte-identical to the pre-bench build.

---

## Taking a class-42 chunk is invisible to the counter: `cmd 1009` sees only carves (2026-12-11)

`ALLOC-82` · 2026-12-11 · measured (logs `20261211-132510`, `-132602`, `-132619`, `-132859`,
`-132959`, `-133017`)

**The fact.** Five short renames launched one by one in a wave, a free counter read between two
launches, with a 29-31 ms commit in flight:

```
Saturating the free list: launch=0 delta=-0x420 free=0xc68f0 reply=0x0 done=1
Saturating the free list: launch=1 delta= 0x60 free=0xc6950 reply=0x0 done=1
Saturating the free list: launch=2 delta= 0x70 free=0xc69c0 reply=0x0 done=1
Saturating the free list: launch=3 delta= 0x00 free=0xc69c0 reply=0x0 done=1
Saturating the free list: launch=4 delta=-0xd0 free=0xc68f0 reply=0x0 done=1
```

No `-0x330`, no `-0x660`, ever. The `-0x420` of the first launch is the request transient, under one
page. The delta does not leave the `±0xd0` band afterward, although all five handlers were served
(`reply=0x0`, `done=1`).

**The reason.** `cmd 1009` returns free heap bytes. A chunk taken from an **already carved** slab moves
no byte of the central heap: only a carved page does. So a free counter at this point can distinguish
only two states, "nothing" and "one page (or more) was carved". Neither taking a chunk, nor the number
of held chunks, nor depth `f` can be read through this path.

**What this breaks.** Any law like "`delta ≈ -0x330` per launch" or "`-0x660` for a long drainer". The
`-0x3000` of the saturation design (`DESIGN-SATURATION-F0` §4) cannot serve as a comparison threshold
either: a page carve is worth `-0x1000`, and that is the only available signature. Sign and amplitude
read; count does not.

**Consequence for the next agent.** Do not build stock measurement on `cmd 1009`. A protocol that needs
to count chunks must go through the class counter (`c5`) and its minima, or give up counting. The only
reliable event remains the **carve**, that is a transition "the list was empty at that instant".

---

## Population tables serve class-51 chunks: 20 unexploited reserves, measured 35 times out of 35 (2026-12-11)

`ALLOC-81` · 2026-12-11 · measured (partition probe, logs `075456-718Z` to `075746-901Z`)

**The fact.** A class-51 light opened on each population arena, one by one, classified against the
free counter:

```text
Probing the population's partitions: 7 cached of 7 arenas -- cached,cached,cached,cached,cached,cached,cached
```

**5 runs, 35 probes, 35 `cached`.** All population tables serve span-class chunks from their own state.
They are therefore **20 independent reserves** the pipeline has never drawn from: every light it has
opened so far went to the main arena or a window arena.

**Why it works, and why we had not seen it.** The probe runs after the run outcome is decided, and the
window level is identical before and after (`window start=0x20f950`, room 227, unchanged): served chunks
do come from another partition, not the main reserve. This is direct confirmation of ALLOC-75, which had
only the hint of the drain fronting at 143 then the window serving 175 cached on another arena.

**The lever this opens.** A pass that pulls from a population arena faces a *different* stock at an
*identical* free level. In other words, the window range is no longer bounded by
`(entry − floor)/0x1C48` applied to a single reserve: each arena is one more draw from a distinct
stock, and we hold twenty. The next step to write is the multi-partition pass: open some lights on the
population arenas before concluding "no-front", then classify.

**Honest reserve.** The probe proves stock exists on these tables; it does not prove it is large enough
to carry a front, nor that the front lands there at `P+0x1000`; the gap geometry is tuned for the main
arena. The first experiment must therefore measure the front *per partition* before rewiring placement
onto it.

---

## The population is FREE in room: keep refunds it and hold pays; room depends only on `EARLY_KEEP_PAGES` (2026-12-11)

`ALLOC-80` · 2026-12-11 · measured (20 groups, logs `073951-811Z` to `074228-878Z`)

**The false prediction, and what it taught.** `PRESSURE_GROUPS` 40 → 20 was supposed to yield 34
lights of room. Result: room went from **232 to 231** lights. The window entry level even *dropped*
(`0x2184d0` → `0x215af0`, −10,720 bytes).

**The reason is in one line of code**, and it holds for the whole population:

```
holdKeepBytes = EARLY_KEEP_PAGES * 0x1000 + pressureKeepBytes
pressureKeepBytes = PRESSURE_PAGES*0x1000 + PRESSURE_GROUPS*GROUP_PAGE_BYTES + arenas*session
```

Removing 20 groups removes 60 pages from `keep` (`0x29ce00` → `0x260a80`). Hold, which eats everything
down to keep, therefore eats **34 more lights**, and the window starts at the same level. Measuring
population as a room cost is a mistake: **keep refunds it entirely and hold pays.** Population is free
in room; it costs only server time and sessions.

**Corollary, and this is the real law.** Room depends on only one number: `EARLY_KEEP_PAGES` (540 → 232
lights, measured, two different configurations). Everything else (drain, hold, pages, groups) cancels.
Increasing room requires **raising keep**, which leaves the lake fuller at the window (their clearing
dose is `entry − keep`), and hold must keep enough to bite: beyond ~660 pages only about ten lights
would remain to it, and the lake would no longer be emptied.

**Geometry, however, held at 20 groups.** The three exact ones are present in all five runs (`Fencing
the gap: settled=0x5e0 exact`, `Carving page P: 0x1000 exact`, `Filling page P: 0xfe0 exact`) and **4
runs out of 5 place the victim at `P+0x1000`**. The fired-wave rate stays in the noise (3/5, against
6/8 at 40 groups). The group dose therefore still has no measurable effect, neither on geometry nor on
rate, and it cannot have any on room.

**Consequence.** Never again present population as a budget to recover: it is already free. The only
room lever is `EARLY_KEEP_PAGES`, bounded by hold's clearing need. The open question is therefore "what
hold dose suffices to empty the lake", not "how to recover room".

---

## Priming the class with a mass close before pass 1 makes the front reachable: 3 runs out of 3 fire their wave (2026-12-11)

`ALLOC-79` · 2026-12-11 · measured (logs `072120-436Z`, `072212-678Z`, `072229-941Z`)

**The fact.** Primed with 180 lights opened then closed **through the teardown path** (3 s settle +
landing watch) just before the window: **3 runs out of 3 place a victim and fire their wave**, against
1/3 the day before and 1/2 in the previous session (3/8 without priming over the day).

| run | priming | passes | front | outcome |
|---|---|---|---|---|
| 1 | `180/180`, `0x2184d0 -> 0x2184d0` | 1 | **front@116**, end `0x141cd0` | wave fired |
| 2 | same | 1 | **front@98**, end `0x1655c0` | wave fired |
| 3 | same | 2 | p1 no-front, **p2 front@190**, end `0xc3030` | wave fired |

3 fronts out of 4 passes the first time, then **4 out of 11** on the next five runs (logs
`072420-916Z` to `072703-069Z`). Aggregated over both primed sessions:

| | with priming | without priming (day, comparable config) |
|---|---:|---:|
| runs that place a victim | **7/8 (88%)** | 3/5 (60%) |
| runs that **fire the wave** | **6/8 (75%)** | 2/5 (40%) |
| passes that front | 7/15 (47%) | 3/11 (27%) |

Fisher gives p = 0.29 on the wave and p = 0.51 on the victim: **the doubling is real in direction, not
yet statistically established.** The operational effect, *reaching the wave*, goes from 40% to 75%.

**What priming does, and what it does not do.** It does not shift the front to the very first lights:
the fronts fall at 98, 116, 190. What it changes matters more: **it makes the front reachable at all.**
Without priming, pass 1 drills its 232 lights of room without ever fronting; with it, pass 1 fronts at
98-116, that is *before* the end of the room, and 0x7 to 0xc0 0000 of margin remains for placement then
for the wave floor. That remainder is what lets the wave fire, where ALLOC-77 showed that a front at the
room edge killed it.

**The level is returned exactly**, and that is what makes the test readable: `returned=0x13dd20
expected=0x13e2a0`, `toTarget=0x0`, `landing verdict=stable flat=+5ms`, `free 0x2184d0 -> 0x2184d0`.
Priming therefore adds no coverage; it only churns the class bins.

**The two failure modes that remain, over 8 primed runs.** (1) No front over 4 passes (run 3 of the
five, and run 3 of the previous session). (2) A front **at the room edge**: `front@228` twice, one of
which misses the wave floor (`free=0x72d90 < 0x78000`); that is exactly the mode ALLOC-77 described,
and priming does not fix it. Priming makes the front likely, not early: the seven fronts range from 49
to 228, median 130.

**Consequence for the continuation.** The lock "reach the wave consistently" has a lever: this mass
close, cost ~8 s and zero net bytes. To confirm on more runs, and compare with the variant "close
lights that served" (the 163 chunks of drain and hold) if we want to understand *why* a fresh batch
suffices. On the hit side, nothing moves: the three runs read `readback=original hit=-1`, with
`parked=2/2 guards=2/2` on run 1; so E's miss is not a wave preparation defect.

---

## The mass close does not change the front RATE, it shifts its INDEX, and index is what decides the wave (2026-12-11)

`ALLOC-78` · 2026-12-11 · measured (141 logs, 49 fronts dated by pass)

**The correction to ALLOC-76.** ALLOC-76 concluded "the mass close is refuted as a lever" on a census
of **rate**: 16 fronts out of 93 pass 2, i.e. 17% against 17% in pass 1. That was the wrong variable.
Looking at front **position**, teardown has a clear and strong effect:

| pass | preceded by teardown | n | front median | fronts ≤ 60 lights |
|---|---|---:|---:|---:|
| 1 | no | 26 | **76** | 7/26 (**27%**) |
| 2 | yes, always | 21 | **58** | 11/21 (**52%**) |
| 3 | yes, twice | 2 | **0** | 2/2 (100%) |

Both pass 3 fronts fell at **index 0**. And the pass 2 sample is *conditioned* on pass 1 failure (hence
on larger stock), which makes the observed effect stronger than the raw number, not weaker.

**Why this is the lever that matters.** ALLOC-77 showed that a front at the room edge kills the wave:
the front costs 0x5790 then placement 0x9330, i.e. 0xAC70 of non-light spending under the floor, against
0x6000 of planned margin. A front at index 20 leaves the margin intact; a front at 228 eats it.
**Shifting the index from 76 to 58, and to 0 after two teardowns, shifts the distribution to the right
side of the threshold.**

**What is not the lever, however: hold.** Hold **consumes and keeps**; it releases nothing. What
releases is a *close*: the teardown of a failed pass, closing the gap burst, retirement of P
temporaries. Confusing the two inverts the sign of the effect. "Increasing hold" produces no release,
gains no room (D + H is constant) and eats the wave margin.

**Consequence for the continuation.** Priming the window with a mass close *before the first pass* has
never been tried: the pipeline has release only between passes. Candidates already in hand are the held
lights of drain and hold (~156 chunks), or a dedicated openable-closable batch. Falsifiable
prediction: the pass 1 front median must drop from ~76 toward ~58 or less.

---

## Pressure on 3-page slabs doubled (60 → 120 pages): the clean prediction fails, the rate rises without being distinguishable, and the cost is measured; a front at the room edge eats the wave floor (2026-12-11)

`ALLOC-77` · 2026-12-11 · measured (logs `065759-048Z`, `065912-073Z`, `065925-153Z`)

**The dose arrived exactly.** `PRESSURE_GROUPS` 20 → 40 and `PRESSURE_PAGES` 40 → 20: `groups=40
objects=2360 pages=120`, sessions **17/20** (the five group arenas were paid by the five page arenas),
room **215 lights** against 231 the day before. The `SESSION_CEILING` of 20 is the constraint that set
the dose, not taste: at 60 groups it would have taken 25 sessions.

**The clean prediction fails.** The buddy hypothesis said: if three-page extents are occupied, the
front must come **immediately**. Five passes, two fronts: **front@46** (preceded by pass 1 teardown,
hence the effect already known at 17%) and **front@228**, i.e. at the end of the room. No front in the
first 20 lights. The "immediate front" shape the day before had shown (`front@13`) does not reproduce.

**The rate rises but proves nothing.** 2 fronts out of 5 passes (40%) against 25/125 (17%) in the
corpus. With n = 5, the confidence interval goes from 5% to 85%: indistinguishable. Operationally, 1
run out of 3 fired its wave, exactly like the day before.

**The cost is measured, and it is the real result.** Run 2: the victim is placed (`front@228`) then
`PIPELINE: free=0x73190 is under the wave floor 0x78000, the wave is skipped`; **0x4e70 is missing**.
The front costs 0x5790 (`carved a fresh page`), placement 0x9330, i.e. 0xAC70 of non-light spending
under the window floor. The planned margin between the two floors is `MIX_FINE_FLOOR_BYTES −
WAVE_FREE_FLOOR_BYTES = 0x6000`: it is too short by 0x4C70 **as soon as the front falls in the last
three lights of the room**.

**Consequence for the continuation.** This failure mode is not repairable by the floor: raising the
window by 0xAC70 prevents the front from falling so close to the edge, so it removes it instead of
saving it. It is structural to the strategy "drill to the floor when stock ≈ room". The only exit
remains **room > stock + 3 lights**, which leads back to the core problem: room and pressure are paid in
the same currency, one light for one light.

---

## Same free, two outcomes: 231 cached without front against front@13; room is not the variable, the SHAPE of the bins is, and a mass close just before the window makes it front very early (2026-12-10)

`ALLOC-76` · 2026-12-10 · measured (logs `213230-746Z`, `213324-753Z`, `213337-052Z`, short drain +
keep 540), **corrected by ALLOC-78**: the mass close does not change the front rate (17% ≈ 18%), it
shifts its index (median 76 in pass 1, 58 in pass 2, 0 in pass 3), and index is what decides the wave;
the title above keeps the original observation, the current conclusion is that of ALLOC-78

**The room lever worked, mechanically.** With `SHORT_ENTRY_DRAIN` (floor `0x2f0000`) and
`EARLY_KEEP_PAGES = 540`: drain 100 lights without front, hold 63, window start `0x217890`, **231
lights of room** against 117-175 the day before, exactly the announced arithmetic. Hold reaches the new
keep (`bulk=63/63`, `146/146`), no FATAL.

**And it converted nothing.** Run 1: the window drills its **231 cached without any front**, stops at
the floor, the same treadmill 35% farther. Run 3: the drain fronted (weak lake certified!), hold ate
146, and the window still drilled **228 cached without front**. The stock the window faces therefore
exceeds 231, and a certified drain crossing does not reduce it (ALLOC-75 confirmed). **Raising `C` is a
real lever but not the lever.**

**The controlled comparison.** Runs 1 and 2: same boot, same drain (100, no front), same hold (63
bulk), **same window start `0x217890`**, same population. Run 1 drills 231 cached without front. Run 2
drills **14 lights and fronts at 13**, victim recycled, wave fired. The only difference is what came
before: run 1 closed its window arena (231 lights returned) at the end of its pass.

**What this establishes, and what it does not prove.** Two states strictly identical in bytes can give
"immediate front" or "no front": **the variable is not the free quantity.** On the other hand the mass
close is NOT the mechanism: census over the whole corpus, the pass 2 of a window is *always* preceded
by the teardown of pass 1, and it fronts at **17%** (16 fronts / 93 runs where pass 1 had failed),
exactly the rate of pass 1 alone (25/125, 17%). The two spectacular cases (front@13, front@36) were the
tail of that distribution, not a law. **"Prime the bins with a mass close" is refuted as a RATE
lever**; see `ALLOC-78`: it does not change the rate, but it clearly shifts the front index, and index
is what decides the wave.

**Consequence for the continuation.** Placement is *proven*: as soon as the front arrives early, the
rest of the chain follows (run 2: victim at `P+0x1000`, wave fired). But the variable that decides
front arrival is **not identified**: neither free, nor drain crossing, nor our closes command it. And
keep the orders of magnitude in mind: this rate governs reaching the wave, not the hit; the 33 runs that
fired all read `readback=original` (WAVE-29).

---

## Success depends only on one number, accessible stock against the 394-light coverage, and the drain/hold/window split changes nothing there; but stock is PARTITIONED by session, so one drain's front says nothing about the stock another arena can serve (2026-12-10)

`ALLOC-75` · 2026-12-10 · measured (logs `211745-177Z`, `211846-813Z`, `211916-441Z`) + derived

**The three runs, on one boot.**

| run | drain | hold | room | front | outcome |
|---|---|---|---|---|---|
| 1 (fresh) | 143 | 76 | 175 | none | bail |
| 2 | 247 | 0 | 146 | none | bail |
| 3 | 276 | 0 | 117 | **70** | **victim + wave** |

`drain + hold + room` = 394, 393, 393: the ALLOC-73 invariant still holds.

**The algebra.** Drain, hold and window eat the **same stock** and spend the **same coverage**. Let `S`
be stock and `C = 394` the coverage: the window finds a front if `S − D − H ≤ R`, and since
`R = C − D − H`, the condition becomes **`S ≤ C`**; the drain cancels out. **The split between the
three steps is therefore irrelevant to success**; it only decides where the front appears. Reallocating
budget from one step to another cannot convert a run.

**The contradiction that reveals the partition.** Run 1: the drain **fronts at 143** (it therefore
"exhausted" the stock) and the window then serves **175 cached chunks without front**, from another
arena (disposable session, EXP-POP-01). An exhausted stock does not reappear: the class therefore holds
**several tables**, and one session's front says nothing about what another can serve (ALLOC-15:
"global pool, 4 arrays/storage"). The successive fronts 143 → 175+ → 146+ → 70 are **partition**
boundaries, not stock readings.

**Consequence for the continuation.** Only two levers, and neither is a split: (1) raise `C`, 68 floor
lights + 37 population = +15% coverage at best; (2) **pull from more partitions**, the window has never
opened on more than one or two arenas while stock is spread out. That is the lead to pursue, not budget
dosing.

---

## Freeze changes nothing: the frozen arena is silent and the window bails identically; provision is not the game, and a front is a cursor event on a bin, not a stock reading (2026-12-10)

`ALLOC-74` · 2026-12-10 · measured (logs `210714-471Z`, `211119-618Z`, `211140-085Z`; silence bench
armed the same day)

**The bench.** Three runs, freeze taken at 14/15 threads, thread `0x2a81b6` refusing as always
(`rc=0xfa01`, prio 59, core 5, ALLOC-42). The silence bench, just after freeze and before any alloc:
`+500ms:0x50` then `+1000ms:0x0`, i.e. **~0.0 lights/s on all three runs**. The frozen arena is
**silent**. ALLOC-45 is confirmed by direct measurement; ALLOC-51 ("the resister deposits ~74/s under
freeze") is refuted in this configuration.

**The negative result, which is the real result.** Despite the silence, the window behaves **exactly**
as without freeze: 175 lights (run 1) and 172 (run 3), `cached=175`/`cached=172`, `between=0`, **no
front**, stop at the floor, against the 171/172 cached no-front of the non-frozen runs of the same day.
Freeze does not move the window by one light. **The provision the window faces is therefore not a game
deposit.**

**Consequence: a front is a cursor event.** The early chain closes no class-51 before pass 1 (drain
holds its lights, population is class 2 and 0xD0), the game is frozen, and yet the window serves 175
chunks as `cached` while the drain had just fronted at 155. The stock was there, available, and the
front did not exhaust it: a front signals that a **bin/cursor** no longer has the requested size, not
that the class is empty (ALLOC-68: best-fit selection by exact-page bin).

**The proof from our own teardown.** Run 3: pass 1 → 172 cached, no front. Pass 1 closes its arena (172
lights returned, `returned=0x12fcc0`); pass 2 → **front@36**, and the victim is recycled. The same heap,
a few seconds later, gives a front at 36 instead of never: it is the **shape** of the free list that
decides, not the quantity. This explains why retry heals (ALLOC-70: close/reopen, no storm), why budget
does not constrain (ALLOC-73) and why crossing does not predict (ALLOC-71).

**The defect of run 2, to fix.** Deep crossing of 399: drain stops at `0xd5500` (56 lights of room),
hold can do nothing (free < keep), then population (gap + pressure + groups) pushes free to `0x74510`,
**below the window floor `0x7e000`**. The window never drills: its resume gate (`0xde000`) refuses, it
spins **16 times at 400 ms** printing "the batch pass has not landed yet", then declares `no victim`.
The run is dead by construction, but costs 10 s and masks the cause. Population must be dosed (or
skipped) according to the room left after drain, and the window must exit immediately when free is
already below its floor.

**The live control, three runs later.** The six bench windows (two per run, three runs, freeze disarmed)
read the same as frozen: `+500ms:0x50` then `+1000ms:-0xc0`, i.e. **~0.0 lights/s**, on a fresh boot as
on two chained runs. The menu does not deposit **live** either. One reservation about the instrument:
the bench reads the free counter, and the lake is not visible there (identical entry
`0x3a15c0`/`0x3997a0` while the drain crossing went 143 → 247 → 276 on those same three runs,
ALLOC-75). A flat bench therefore does not prove the absence of deposit: it proves the absence of
deposit **at heap level**.

**Consequence for the continuation.** Stop looking for a faucet: freeze is disarmed
(`PAUSE_GAME_THREADS = false`), it costs the hang gamble for zero measured effect. The lever is the
**shape of the free list** when the window drills, and the only tool that ever moved it in our logs is
our own close/reopen.

---

## Wave charge is a number of chunks: `charge = n × 0x330 − 0xA0` over 343 measurements, and one page is worth 5 chunks + 0x10; `cmd 1009` therefore cannot prove a carve (2026-12-10)

`ALLOC-72` · 2026-12-10 · measured (343 `Sweeping` charges over the raw 09+10 corpus, 2 of them at n=0;
290 charges over 49 unique runs after deduplication; reconciled 2026-12-14, see the note at the end of
the entry; table and method in [`WAVE-STATISTICS.md`](../WAVE-STATISTICS.md))

**The scale.** No charge falls between two levels: deviation from the formula is jitter from `0` to
`0x150`.

```text
n          3      4      5      6      7      8      9     10     11     12     13
level  0x8f0  0xc20  0xf50  0x1280 0x15b0 0x18e0 0x1c10 0x1f40 0x2270 0x25a0 0x28d0
measurements   3     17     76     15     45     20     86      7     28      2     42    (+ 2 charges at n=0, `0x30`)
```

Off-level values are the same levels plus release jitter: `0x1610`/`0x1680`/`0x1690` = n=7,
`0x1c70`/`0x1c80`/`0x1ce0`/`0x1d60` = n=9, `0x29a0`/`0x2930` = n=13.

> **Reconciliation of 2026-12-14 (corpus replayed, command kept in the session).** The raw 09+10 corpus
> total is **343** sweep lines: 341 on n=3..13 plus **2 charges at n=0** (`charges=0x30`,
> `logs/20261210-194416-506Z.log:58` and `logs/20261210-194704-173Z.log:50`); the original title's
> "345" was a double count of those two lines. Nuances: 53 lines are duplicated in a `-persist` log;
> after deduplication by (packet, arrival free), the corpus is 290 charges over 49 runs. The n=3 level
> is `0x8f0` (the `0x950` in the original table was a typo: `n×0x330−0xA0` at n=3 gives `0x8f0`); a
> charge measured at `0x950` is therefore `+0x60` of jitter, and a charge at `0x1100`
> (`logs/20261210-191442-987Z.log:51`) is `−0x180` under the n=6 level, outside the 0..0x150 jitter.

**The collision.** `0x1000 = 5 × 0x330 + 0x10`: one page is worth five chunks to sixteen bytes, under
jitter. "One page + k chunks" and "k+5 chunks without a page" are therefore the same reading, and no
`cmd 1009` measurement can settle the carve premise. `GATE_BANDS = [0x1500, 0x2100]` covers n = 7, 8, 9
and 10; the aim accepts only one.

- **Consequence 1, test the level, not the band.** `n == f + 9` (or `n ∈ {f+7, f+9}` while the WAVE-30
  deficit exists) reads the dose. In P3, 9 of 16 shots are "in-band" and only one is at n=9: the band
  signaled nothing, and three of the four shots it accepts leave 1-2 chunks from the aim.
- **Consequence 2, jitter comes from release.** It rises to `+0x150` on a line judged full (`0x1d60`),
  which forbids reading a level to the byte from the sweep line alone. An off-level charge does not
  condemn the shot: it asks for the neighboring `Sweeping` line.

---

## The early chain coverage is a constant 394 lights: budget is not what stops the window, and drilling is bounded at ~72 lights/s on the server side (2026-12-10)

`ALLOC-73` · 2026-12-10 · derived (40 runs from the logs of `2026-12-10`, durations and counts read
from the `Holding below the keep`, `Draining the span arena` and `Hunting the boundary` lines)

**The invariant.** Over 40 consecutive runs, `drain + hold + room = 394` lights to the light (e.g.
19+204+171, 274+0+120, 325+0+69). The three steps draw from a **single** budget, and crossing only
moves spending between them. Arithmetic: entry `0x3a15c0` − window floor `0x7e000` = 3.29 Mo = 453
lights, minus 59 lights of construction overhead (population 37, page P, anchor, fence). "Budget" is
therefore not a setting but a **result**: only floor, overhead and free entry move it.

**The race.** Drilling is bounded at **~72 lights/s** (13.8 ms per serialized `cmd 2`, ALLOC-30),
measured over four passes (68.7 to 72.8). ~~Assuming zero stock after a certified crossing (ALLOC-59),
observed fronts give a deduced fill of 68.7-71.5/s on winning runs, and ≥ 73/s on a run that bails.~~
**Refuted by ALLOC-74**: freeze makes the arena silent (flat bench over 1.5 s, 3 runs) and the window
bails identically. There is no game faucet at ~70/s; the "zero stock after a certified crossing"
hypothesis is false: the front does not exhaust stock. What survives: drilling bounded at ~72/s, and
the fact that budget is not the constraint.

**What is not settled: two candidates for pass 1 provision.** ~~The early chain closes no class-51
object before the first pass [...] Two explanations hold: (a) the game deposits (~16-34/s during
construction); (b) the front does not exhaust stock [...]~~ **Settled by ALLOC-74: (b).** The game is
cleared by the silence bench; the stock is the class's own, and a front is a cursor event on a bin, not
a stock reading.

**Consequence for passes.** Pass 1 faces what the game or the class provides; pass 2 faces **our own
echo** (teardown of the pass 1 arena has just returned its chunks, ALLOC-45/46).
`EARLY_WINDOW_FLOOR_BUDGET = 2` therefore makes a pass re-drill against ourselves: one longer single
pass, or an immediate bail, is preferable to two passes.

---

## The entry drain front is a rate, not a gate: ~42% at the end ≤ 199, ~16% ≥ 200, 0% ≥ 350; the "196-265 never won" basis of the admission rule is refuted by the full corpus (2026-12-10)

`ALLOC-71` · 2026-12-10 · derived (sweep of the 141 logs of 2026-12-10: 125 early-chain runs + 16
late-chain refusals)

**The histogram.** Entry drain front × wave fired, 125 early runs: ≤ 199 → 20 won / 28 missed (~42%);
≥ 200 → 9/46 (~16%); ≥ 350 → 0/8; no-front refusal → 4/26 (~15%, all four win through retry). Every band
below 350 contains both outcomes.

**The refutation.** The calibration of ALLOC-47 ("the band 196-265 never won in six samples") is dead:
the corpus counts wins at 208, 214, 258, 274, 277, 289, 302, 307 and 313. The same index **166 won**
(log `200642`) **and lost** (log `191430`) on the same day; a variable with a double verdict is not a
gate.

**And index does not predict dose either.** Over 345 charges measured across 48 runs, ρ(drain front,
charge) = 0.00 (n=312) and ρ(victim front, charge) = 0.03 (n=237); per fired run, +0.04 and +0.10 over
41 copies. Phase splitting flips the signs (+0.38 in P1, −0.21 in P3): index is neither a gate nor a
predictor. Dose reads on `f` and on the age of an attempt (`WAVE-30`).

**The mechanism.** Crossing photographs the lake at drain time; the window faces the lake **plus**
construction fill (13-35 chunks/s, ALLOC-69) **plus** the close reservability calendar (ALLOC-70).
Consequence: no crossing gate is defensible with this data, and the refusal must not rearm on its
six-sample basis.

**The target.** "Going all the way" is not the goal: the 33 runs that reached the wave all read
`readback=original`. No hit predictor is testable as long as E has not moved (zero occurrences in the
corpus).

---

## A crest refusal heals without a storm: the servable head after 442 per-object closes is ~64, not 442; the counter returns bytes, not service (2026-12-10)

`ALLOC-70` · 2026-12-10 · measured (log `203544-795Z`, runs `203437-331Z` and `203525-969Z` for
neighboring passes)

**The measurement.** Run 3, fresh boot then two chained runs: the entry drain floor-stops at **442
lights** at the early floor (ALLOC-59's crest, stock ~441-475), no front. `closePassAndMeasure` returns
`0x30c680` **full at +2 ms**, verdict `stable`, flat ± 0xC0 for 3 s, the exact ALLOC-61 scenario
replicated by the instrument. **No storm**: `EARLY_DEEP_RETRY_EAT_MS = 0`, "0 s of game time moved the
counter by 0x0", the curve never descends. Re-drain **crosses at 64**: the servable head 3.4 s after
442 per-object closes was ~64, not 442.

**Consequence 1.** The storm is not NECESSARY for healing. ALLOC-56/58 measured it healing WITH a
storm; here it heals without one. The deep-retry comment ("the cure's agent is the game's catch-up
storm") is incomplete: healing can come from deferred return; the servable head lands in waves, and
re-drain crosses against what has landed.

**Consequence 2.** **Counter** return and the class **servable** stock are two quantities (the heart of
ALLOC-69, new face): the counter says "442 returned", the drain says "64 servable". Close frees
accounting immediately; re-entry into the servable list follows its own calendar, unmeasured
(yesterday the window re-ate its 173 immediately; today re-drain sees only 64 of 442; the calendar
varies, the variable is open).

**Consequence 3.** A pass that "returns" N chunks never rereads as "the N are servable": only the next
pass measures the head, and it is the one that decides the front.

**The chain finished.** Victim placed (take 1 read `0x7fe0`, the slab returned to the buddy, then clean
take 2 `0x10`: the multi-anchor net saved recycle), wave fired, dose **off-band** (`0xf50,-0x10`),
`readback=original`; E's miss persists off-band as in-band (WAVE-29 reinforced: 27 runs, two dose bands,
same verdict).

---

## Session teardown returns everything at +2 ms and holds: the window treadmill is a budget cap, not a landing (2026-12-10)

`ALLOC-69` · 2026-12-10 · measured (logs `200522-481Z`, `200642-277Z`, `200654-639Z`; the
`classifyLanding` instrument armed the same day)

**The measurement.** The landing verdict (`classifyLanding`, `examples/probe-solver-f.mjs`, armed to
separate the two regimes) fired once: floor-stop 1 of run `200522`, a **whole teardown** of 173 lights.
The return is **full at the second sample, at +2 ms** (rise `0x131900` of `0x131ca8` expected, verdict
"chunks only"), then **flat ± 0xC0 for 3 s**; 0xC0 is the counter's own jitter, and the `0x7fe0`
transient at +400 ms is recovered before the end. Verdict `stable`: nothing in flight, nothing eaten.
**ALLOC-61 holds for both channels**; session close lands like object close.

**The treadmill decoded.** Pass 2 restarts at the starting level (± 0xC0, `0x1b06d0`) and re-treadmills
anyway: passes 1 and 2 stop **at exactly 173 lights both times**, and `(0x1b0510 − 0x7e000) / 0x1C48 =
173.9`; the free floor caps the pass at its own budget. The window never measured the lake's depth, it
measured the size of its wallet twice. The entry crossing was at 98: **≥ 76 chunks of net provision
entered during the ~6 s of construction, i.e. ≥ ~13 lights/s in idle menu regime**, a lower bound,
against the sustained 74/s of the Load window (ALLOC-53). Neither `c7` arrival nor entry crossing
predicts the window provision: they see the game's stock, not our construction fill on top.

**Consequence 1.** `CLOSE_SETTLE_FLOOR_MS` awaits nothing real on **any** channel. The comment that
defends it ("the class settles later") cites a measured behavioral effect (1/5 against 3/5 crossings)
but its mechanism is false: everything that can be returned is returned at +2 ms. The only live
hypothesis for the 3/5 effect is live game time; the game eats the returned head during the floor, like
the storm of deep retry.

**Consequence 2.** The "we do not wait long enough for memory to come back" lead is **dead by direct
proof**, teardown channel included. A landing-driven gate will save no window: it buys only a faucet
saving (~3.4 s × ~13/s ≈ 45 chunks per floor-stop), which counts only for the 1-35 crest of ALLOC-59.

**Consequence 3.** The designated lever is the budget-vs-fill economy of ALLOC-50, visible again:
shorten construction (each second before the window is worth ~13 chunks of lake) or pay the lake before
hold. Budget does not rise for free: `MIX_FINE_FLOOR_BYTES` = wave floor + 0x6000 protects the wave
slack.

**The chained runs.** `200642` and `200654` (crossing 166/141, victim take 1/2, wave fired, `drift=0x0`)
exercised **no** release→wait transition: their cleanliness is the regime (shallow lake inherited from
the 19:47 runs) plus end-of-run recovery, not a code gain. The final miss (`readback=original`, 7
identical writes) did not move: enigma E remains the blocker, the wait question is closed.

---

## Extent selection is a best-fit over exact-page bins, LIFO head, bottom split; address never counts under 256 pages (2026-12-10)

`ALLOC-68` · 2026-12-10 · read (T118: `0x209180` selection, `0x208980` split, `0x20a7b0..0x20a7c4`
insertion, `0x209c50` coalescence; flat image `dedd49fe…`)

**The rule.** A request for `R` pages starts from the smallest non-empty bin whose **exact page count**
is `≥ R`, and takes the block at the **head** of that bin. Bins run from 1 to 255 pages
(`state+0x58+(n−1)*8`, bit `n−1` of `state+0x858`), plus a single bin for `≥ 256` (`state+0x850`, bit
`0xff`). Insertion is LIFO at the head in all bins. For `R < 256`, allocation takes the **bottom** of
the block and residue `S−R` is reinserted at the head of bin `S−R`, hence **above**; for `R ≥ 256` it
takes the top and the residue stays at the bottom. Only bin `0xff` is scanned: smallest `pages ≥ R`,
tie = lowest address. Release coalesces immediately with both neighbors and reinserts the merged
block at the head of its exact bin.

```text
bin 1    [ block 1 page  ]  ← head: the last released
bin 2    [ block 2 pages ]
bin 3    [ block 3 pages ]  ← request R = 3: takes this one (or the smallest bin ≥ 3)
bin 4    [ block 4 pages ]

split 4 → 3 + 1 : 3 pages served at the bottom, 1 free page reinserted at the head of bin 1
```

**What this corrects.** (1) "Smallest adequate order" from
[`../S2-FS-ALLOCATOR.md`](../S2-FS-ALLOCATOR.md) and T116: these are not power-of-two orders, but exact
sizes; a 3-page block exists and serves a 3-page request with no residue. (2) T74.24: lowest address is
not the criterion of bins < 256, the LIFO head is; address only breaks ties for the `≥ 256` bin.

**Consequence for the next agent.**

- Size dominates, address order does not count. A 3-page request prefers *any* 3-page extent to a 4-page
  or larger extent, wherever it is. No pressure on smaller bins changes that choice: only the number of
  3-page extents counts.
- A split **plants** its residue at the head of its bin. After a `4 → 3+1`, the free page is the first
  thing a 1-page request sees, before any older block. Pressure empties bins only if it exceeds what
  splits have just replanted there.
- **No counter reads the bins.** `cmd 1009` exposes for expHeap only `exp_heap_peak_free_size` (index
  5); a `settled` measures consumed bytes, not the chosen block. Two selection policies return the same
  `settled`; only the destination byte (the readback) separates them.

**The fork relies on it, and says so.** `stage2-reservation-plan.cjs` reasons "at most one complete
temporary page is returned below it, which is too small for the three-page target", an argument of
best-fit and split; `consumeShortReservationExtent` holds blockers to prevent coalescence. Its 12,800
class-2 objects equal 100 requests of 1 page, hence exactly one sweep of bins 1..k. None of its
decisions assumes address order.

**Files.** `RE note T118` (the source),
[`../FS-S2-ALLOCATOR-REPORT.md`](../FS-S2-ALLOCATOR-REPORT.md) §2.2 (earlier version, less
precise), `llm/resources/ns2jb-so1anum/engine/switch2/memory/stage2-reservation-plan.cjs`.

---

## cmd 1009 does not return a level: a one-sample bracket measures the difference of two minima, and bounded settle is the only level read (2026-12-10)

`ALLOC-67` · 2026-12-10 · derived (ALLOC-61 for semantics, logs `135652` and `132623` for signs)

- **The mechanism.** Each `cmd 1009` read returns the **minimum free since the previous read**, then
  resets the counter to zero. So a bracket `before.free - after.free` does not measure the operation
  cost: it measures `min(interval 1) - min(interval 2)`. Equality with cost is true only if the
  minimum of each interval falls on its bound, i.e. if the heap is calm. As soon as the previous
  interval plunged lower than the current level, the delta absorbs the gap, and the sign can invert.
- **The proof, already in the logs.** The `single` probe of the early chain (one object open, hence an
  expected cost of `0x20`) reads **`-0xfe0` on every run**: the minimum of the carve interval is
  `0xfe0` below the level, and the delta renders it as a gain. The pin reads `0xfe0` in all runs, and
  its comment interpreted it as "the slab still had one page of free slots" while the amount is that
  of 127 chunks. Both readings were taken for heap facts for two days.
- **The adopted policy.** `settledLevel` (pure, `examples/probe-solver-f.mjs`): two identical
  consecutive samples, cap `SETTLE_MAX_POLLS = 10` polls at `SETTLE_POLL_MS = 20`, and transition count
  (`moved`) as a churn measure. The solver applies it to the four early-chain brackets: carve
  (`0x1000`), retire (`0xfe0`), fill (`0xfe0`), pin (`0x1000`). Release, however, is **not** settled:
  settle between kick and guards would fall in the wave window, where two polls are worth two faucet
  chunks on the head that release exists to own. Its bracket remains a band (`0xD00..0x1100`).
- **The difference from the fork, not to lose.** The fork settles **and refuses**: entry census against
  `0x368F40`/`0x36FF60`, `rejectAllocatorInterference` and Stage 2 restart if state is not canonical.
  We settle and refuse only to read: a bracket that does not settle returns `unread`, never a refusal.
  That is what keeps the project requirement, work on any entry, while the fork settle assumes a
  canonical entry.
- **The field (3 runs, 15:15).** The host settles quickly: brackets come out in **2 to 4 polls** (20-60
  ms), `moved` 0 to 3. The four readings become stable from run to run:

```text
carve   settled=0x1000 exact      (3/3)   one page
retire  settled=0x-fe0            (3/3)   127 chunks returned, negative because a close RELEASES
single  settled=0x20              (3/3)   one chunk, plus the -0xfe0 artifact
fill    settled=0xfe0 exact       (3/3)   the 127 children retake the slots
pin     settled=0x1000 page       (3/3)   the reservation page IS carved
```

The pin `0xfe0` was therefore the interval, not a slab with 127 holes: the gate now has an answer, and
it says the reservation is a full page. `retire` reads negative by convention (`before - after`, and a
close raises free); the comparison expects `-0xfe0`.

**Files.** `settledLevel` and constants in `examples/probe-solver-f.mjs`, `settleFree` /
`settleBracket` / `describeSettled*` in `examples/probe-solver.mjs`, host cases in
`tools/test-solver-settle.mjs`.

---

## cmd 2 has no object cap: 454 lights on one session, but the front is not reproducible and 454 is the arithmetic of the chosen floor (2026-12-10)

`ALLOC-63` · 2026-12-10 · measured (logs `20261210-140941-007Z` and `20261210-141218-938Z`,
`examples/probe-drain-capacity.mjs` pass A)

- **No object cap**: 454 `cmd 2` opened on **one** domain-converted session, two runs in a row, zero
  refusal, flat delta `0x1c40`, transport 0. The `0x328e02` cap at ten objects is a property of **cmd
  200**, not of the domain path; the arena rotation every ten lights in the solver is a cmd 200
  measurement artifact.
- **The front itself is not reproducible**: 15:09 run, one front at the 268th (`delta=0x9c20`); 15:12
  run, **zero front on the 454** (the only delta above cost is `0x1c50`, 0x10 of jitter, under the
  probe threshold). The class free stock is therefore not a stable depth, which confirms the
  variability of ALLOC-55/59. My sentence "the lake makes ~267 chunks", drawn from the first run
  alone, was a one-sample generalization.
- **454 is the probe floor, not the service**: `(0x3a15c0 - 0x7e000 - 0x1c40) / 0x1c40 = 454`, and
  both runs stop at `free=0x7fa80`, identical. The only non-arbitrary budget cap is the freeze
  measured at `~0x67000`, which the probe does not approach.
- **What is stable**: one light costs `0x1c40`, one session carries at least 454, budget is the term
  that decides, and close returns exactly the baseline (`drift=0x0` on both runs).
- **The limit**: two runs, one boot. The front may reappear on a more churned boot (ALLOC-55:
  11→444, 26→425, 117→386); it is budget that gives the count, not the class.

---

## The cmd 200 cap is ten objects per session, and it is per session: the second session opens the eleventh object (2026-12-10)

`ALLOC-64` · 2026-12-10 · measured (log `20261210-140301-599Z`,
`examples/probe-drain-capacity.mjs` passes A and B)

- Ten content storage opens, flat delta `0x1b30`, then `0x328e02` at the eleventh, transport 0.
- **`split=per-session`**: a fresh arena opens the same object immediately after the refusal. The
  question left open by ALLOC-25 ("per session or global") is closed: it is per session, and it is the
  number of sessions that buys objects.
- Consequence: the storage drain keeps its rotation (`DRAIN_MAIN_SESSION_LIMIT`, spill), and A1
  (parallel drain) does have margin to take on the session side, but see ALLOC-65 for the price of
  that margin, and ALLOC-63 for the vehicle that does not need it.

---

## The fsp-srv session pool has no clean refusal: 38 sessions held, the 39th killed the console (2026-12-10)

`ALLOC-65` · 2026-12-10 · measured (log `20261210-140301-599Z`, pass D)

- 38 sessions opened and held, `-0x1c0` free each, without any refusal; the 39th does not appear in
  the log: no `CAP sessions` line, no summary, no drift. The console crashed mid-scale.
- **Operational consequence**: stop scaling the session pool to measure it. The usable count is
  deduced (59 clients for the whole service, minus what the game and applets hold) and any load that
  pushes must cap then yield.
- **Limit**: 38 is this boot's residue, not a constant; the log does not say whether death is
  client-side (handle table) or server-side (pool). The only solid fact is that there is no error code
  to read: the next request kills.

---

## The groom `0x4000` fill is not dosed by reads: 256 blocks read cost `0x18000` at the buffer manager, and `c5` sees none of it (2026-12-10)

`ALLOC-66` · 2026-12-10 · measured (logs `20261210-140301-599Z`, `20261210-140941-007Z`,
`20261210-141218-938Z`, pass C)

- **`c5` sees nothing**: 256 distinct `0x4000` blocks read on the process content storage, free `c5`
  constant, delta `0x0` at each read. The block belongs to the buffer manager (region A), whose
  counter is `c3` (index 3).
- **`c3` is not a per-read cost**: 15:09 run, `c3` starts at `0x14000`; 15:12 run, `c3` starts at
  `0x1d2c000` (29 Mo) and its minimum drops to `0x1d14000`. Two states two orders of magnitude apart,
  three minutes apart, and **`heldBuf=0x18000` on the 256 reads** in the second: 4 Mo read cost 96 Ko,
  six blocks, not 256.
- **The consequence**: reading a content storage does not allocate a block per read; it is served by
  the storage's existing cache or by a shared buffer. `GROOM_FILL_BLOCKS` therefore cannot dose the
  buffer manager through reads: at 128 blocks the purchased dose stays on the order of `0x18000`,
  whatever the requested value.
- **The limit**: the read that dropped `c3` from `0x14000` to 0 in the 15:09 run was a transient state
  of the buffer manager (the game was reading), not a cap. The probe stopped after two blocks on a
  ratio rule: artifact, corrected (it follows the minimum of `c3`).

---

## Session teardown is not a lever: the same bulk release returned 74-83% of the population unservable on 2 runs and 0% on 3 others; the mode belongs to the boot (2026-12-10)

`ALLOC-62` · 2026-12-10 · measured (logs `125318`, `125416`, `132047`, `132156`, `132211`)

Protocol: two disposable arenas opened before hold. Pass 1 opens its lights on arena 0 and, if it stops
at the floor without front, its lights are returned by a session `closeHandle`, one IPC that destroys
the whole domain table instead of N object closes. Pass 2 re-mines on arena 1.

| run | pass 1 | teardown returned / expected | pass 2 | loss |
|---|---:|---|---:|---:|
| 13:53 | 144 lights, floor | `0xfe5c0` / `0xfe880` | 38 lights then front | 106 lights (74%) |
| 13:54 | 198 lights, floor | `0x15da80` / `0x15dfb0` | 34 lights then front | 164 lights (83%) |
| 14:21 | 149 lights, floor | `0x107300` / `0x1075e8` | 149 lights, floor | 0% |
| 14:21 again | 163 lights, floor | `0x11fdc0` / `0x1201d8` | 163 lights, floor | 0% |
| 14:22 | 82 lights, floor | `0x90d80` / `0x90f10` | 82 lights, floor | 0% |

- **Return is complete in bytes in all five cases**: the gap is jitter and transients, and no page
  comes back (`toTarget` is `0x100` to `0x1c0`, against `0x3000` per dissolved slab).
- **Servability of the return, however, is not a property of teardown**: the same bulk release left
  74 and 83% of chunks counted free and unservable on the two runs of the first boot, and 0% on the
  three runs of the second. The mode therefore belongs to the class-51 state the boot gives, not to
  the release path. My first reading ("the contrast is sharp, 2 out of 2") was too strong: it
  generalized two runs from a single boot.
- **Consequence**: teardown is not the crossing lever. The day's rate remains a lottery whatever the
  release mode: 4 crossings out of 8 pipeline runs. What it brings for sure is release in one IPC and
  no returned page, so the aim invariant is preserved.
- **Limit**: restricting a class-51 state asynchrony to one boot is not proven either, only observed.
  What is missing is a read of the population that does not go through the counter, and it does not
  exist.

---

## cmd 1009 returns the minimum free since the previous read, not a level: close return is synchronous, and the "400-500 ms deferred" was the counter interval (2026-12-10)

`ALLOC-61` · 2026-12-10 · measured (logs `124322`, `124615`, `124733`, `125318`, `125416`)

- **Semantics**: `cmd 1009 = GetAndClearMemoryReportInfo`, counters reset to zero at each read,
  each value is the minimum free since the previous read. The direction is deduced from the running
  solver: an open lowers free and the `before/after` delta equals its measured cost. A maximum would
  make all open deltas null, and no `cached` / `front` classification would work.
- **The curve**: after closes, a series of samples at 0, 2, 5, 10, 20, 50, 100, 200, 400 and 1000 ms.
  On passes of 144, 149, 198 and 442 lights (7 passes, 3 boots), the rise is at the **second sample,
  at +2 ms**, and equals the full amount (`0xfe5c0`, `0x107140`, `0x15d980`, `0x30c680`). The first
  sample is 0 by construction: it returns the minimum of the interval containing the dip before
  closes.
- **Consequence 1**: handoff point 4 ("closes return, but deferred by ~400-500 ms") is an artifact.
  Return happens during closes; the counter cannot show it before the second sample.
- **Consequence 2**: the 3 s floor (`CLOSE_SETTLE_FLOOR_MS`) has no measured basis. It stays in place
  as long as no other fact justifies it, but it does not "let the class settle": it waits for a
  counter that has already returned. **[Obsolete value: the solver moved to 1 s on 2026-12-11
  (`1c780ff`) and the constant no longer exists on `main`; see the generation note at the head of the
  domain.]**
- **Consequence 3, for method**: any landing read must take at least two samples, and the first after
  an operation belongs to the previous interval. A `landed=poll 1` measures the same latency of one
  interval, not the service speed.

---

## The Load window: the list request reads no content; in-flight churn is double, coh icons (IVFC stack per call, ALLOC-49) and save headers (0x4000 blocks at eviction) (2026-12-10)

`ALLOC-60` · 2026-12-10 · read

*(Number assigned in collision correction: the entry was filed under "ALLOC-50", already taken by the
fill wall of 2026-12-09; the newcomer takes the next free number, per the fixed-ID rule.)*

Static verification requested by the operator (Research repository, read-only, following the question
"who perturbs the drain during the Load window"):

- **The list request reads no file content**: save region `0x21c000-0x223000` contains no BL to the
  `nn::fs::ReadFile` stubs (`0x346eb40`/`0x346eb60`, scan of the region's 7168 instructions); per-
  candidate probes (`0x7cb3d0`, `0x7cb640`) only do `OpenFile`/`GetFileSize`/`GetEntryType`/
  `CloseFile`. The codec `currentTurnDate` record (magic `fe 5a 61 e8`) is therefore parsed by the
  GameCore layer elsewhere, through read wrappers `0x7ca200`/`0x7ca370`/`0x7cac80`: the read exists
  (XSS proves it dynamically, the `currentTurnDate` string has neither adrp nor relocation) but it is
  not in the list machine and its exact route remains unlocalized.
- **Icons read content per resource**: the renoir reader `0x1cfc3ec` calls `ReadFile` at `0x1cfca48`
  (mount `"coh"` → open → read → unmount per file) and cards bind `civIconUrl`/`leaderIconUrl` in
  `fs://game/...` (`model-save-load.js`). ALLOC-49 measured the server cost: NEW IVFC stack per call
  (`cmd 0xC8`, `c5 -0x1B30`), dies at close (`+0x1B30` deferred ~1 s), a true class-51 actor, pin
  dead, the lottery share is absorbed by the admission filter.
- **The class of data reads is the `0x4000` block**: cache miss ⇒ a page-native `0x4000` block (T131
  l.31-32), same buddy heap as slabs; freed at eviction/close, so in flight during the pipeline. Holds
  for the header of each save read by GameCore and for each 0x4000 window read by icons.
- **Consequence**: page-level churn of the Load window comes from asset reads (coh icons + save
  headers), not from the list request; ALLOC-48 holds. Its amplitude follows the number of saves and
  icons, not a timer. The drain stop signal (`|Δc3| = 0x3000` exact, `isArrayClassSlabSignal`) cannot
  be falsely triggered by an isolated `0x4000` miss, but deferred frees (coh closes `+0x1B30`, tail of
  add-on mounts `0x514c60`) materialize at the next open (ALLOC-14/46) and can supply the `0x3000`
  steps that the drain reads as fresh slabs: the false-completion scenario of an entry drain through
  this queue is a testable hypothesis.

---

## The measured crest: the "standing" stock was 1-35 lights from the cap (flat stops stopped EXACTLY at bound 440), the 192-byte law kills hold-cure (holding one light buys 192 bytes of net margin; ~730 would be needed), and the MOST HOSTILE boot of the day ran the ENTIRE chain after floor 0x94000 + 3 cycles (2026-12-09)

`ALLOC-59` · 2026-12-09 · measured (logs `183456`-`184130` flat, `194035` the complete ride)

- **The treadmill decoded**: flat refusals re-ate OUR OWN returns (the LIFO head); the slots had been
  emptied from the first run of the boot. The ~441-475 chunk "standing lake": flat stops stopped right
  at the floor bound (440), so the real overrun is ~1-35 lights, A CREST, NOT A MOUNTAIN.
- **The 192-byte law (hold-cure autopsied)**: holding one light costs 0x1B48 of budget and saves
  0x1C48 of certification → 192 bytes of net credit per light → the ~250 Ko crest would require ~730
  held lights. The profitable holdings are the GAME's, paid outside our budget window; the exact
  mechanism behind "the game must have lived".
- **Run 194035 (the hostile boot, after auto sleep!)**: 3rd retry cycle → crossing at 363 (the trough
  caught) → hold SKIPPED (free < keep, razor arithmetic) → front at 9 lights → clean take 1 (0x140) →
  victim → wave → IN-BAND dose → shot fired (readback=original, WAVE-24).
- **Parking has a PATTERN**: sweep line 1 = always 0/5 (retry), line 2 = 5/5 FULL (3rd time in a row).
  The first attempt is a warm-up pass, to dig into on the WAVE-24 side.

---

## Deep retry HEALED the boot IN-RUN: 372 without front → poll 500 ms → 3 s storm → crossing at 245 (the storm shaved ~127 off the head), and the run placed a victim at clean take 1 (0x140) before dying at wave launch (2026-12-09)

`ALLOC-58` · 2026-12-09 · measured (logs `180044`, `180124`, fresh boot)

- **In-run cure is VALIDATED end to end**: deep entry (372, no front) → poll detected landing in 500 ms
  → storm ate ~127 chunks off the recycled head → re-drain crossed at 245 (head 372−127 + slots). The
  poll-then-storm sequence is the right one; manual resend is now automated in the run.
- **The take loop saved a run** (180044): take 1 read 0x8100 (check; the deposit skipped the queue),
  take 2 took 0x10 → VICTIM. The next run (180124): clean take 1 (0x140) on the first try. Both
  misfire families were converted.
- **The wave ran through once** (180044): parking FULL 5/5 on the second line (first time in the whole
  series!), dose off-band (0xf50 under band 0x1500..0x2100), weak shot away: hit=-1, readback=original.
  WAVE-24 remains the wall: seated 1 time out of 8.
- **The crash (180124)**: died at launch of the first wave attempt, the known fragility zone (freeze +
  dose + ROP). Frequency: 1 crash per ~10 boots in the series; nothing is lost, the log carries
  everything up to the line before.

---

## Deep retry is bounded by the STORM, and the storm by the game BACKLOG: idle menu → lean storm → re-drain eats our own returns again without ever touching slots; the crossing at 145 of the "healing" was the reduced recycled head (142+3); the fresh lake makes ~412 (2026-12-09)

`ALLOC-57` · 2026-12-09 · measured (logs `175608`, `175722`, 2 sends on the 1.5 h churned boot)

- **Poll works**: the budget lands in one batch pass (`0x3a1340` recovered), but the window order was
  inverted (175608: the storm ran during flight, refreeze right at landing, kitchen swept before
  arrival). Corrected: poll = the landing signal, THEN 3 s of storm on the landed stock.
- **Retry is bounded by the storm, the storm by backlog**: on an idle menu (1.5 h uptime), the catch-up
  storm has NOTHING to burn; re-drain ate all 372 recycled chunks again without touching a slot
  (`crossing=none` guaranteed by construction). The 165839→165849 healing decoded: crossing at 145 =
  remaining recycled head (372−230 ≈ 142) + ~3 slots; the fresh lake makes ~412, the 400 law confirmed
  to the chunk.
- **Cure power = the storm alone**: re-drain eats the head first (LIFO, our own returns); it reaches
  slots only if the storm shaved the head below 372. Churned boots (slots ≥ 378 after two drains) are
  out of in-run reach, so the refusal message now distinguishes the two regimes (resend once, then
  reboot).
- **Consequence for "re-groom until shot"**: within the run, the window already re-grooms (4 attempts,
  re-derived geometry); between runs, cure is bounded; the missing link is the SHOT itself (WAVE-24,
  the parking). A wave-level retry would be the next lever.

---

## The early chain is GRADUATED end to end (hold→fixture→boundary→multi-anchor→recycle yes 0x140→wave FIRED→trigger launched→readback=original); placement is RESOLVED, the rest is the wave itself (WAVE-24: guards 0/2 parked, drainers 4/4); and entry state varies EVEN on full reboot (2026-12-09)

`ALLOC-56` · 2026-12-09 · measured (8 runs, 2 full boots, logs `165508`→`165849`)

- **Run 165849 ran the whole chain for the first time**: hold paid the lake (109+125), boundary came
  at e3:78 (+0x8000), multi-anchor held the span, **recycle was YES (delta=0x140)**, the victim got
  chunk 0 at P+0x1000, the wave armed and FIRED (fire=2/2, commit launched), the sweep descended 6
  levels, the trigger launched (post=0x15b0 in-band)... and readback=original, hit=-1, changed=0/1.
  **Placement is no longer the problem.**
- **The recycle gate proved itself on three readings**: 0x8100 (fresh, 165508) rejected; 0x2c40
  (between, 165807) rejected; 0x140 (recycled, 165849) accepted ✓.
- **The missing shot is the wave itself, not the chain**: `7 parked: guards=1,1 drainers=0,0,0,0`; the
  renames of the 4 drainers were in flight (parked ✓) but the 2 guards had already returned (0/2):
  WAVE-24, the same "parked=1/4 whatever the lead" that the late chain measured. The K-array never
  aliased the victim (hit=-1).
- **c3 is the game's churn counter, not ours**: 0x70000 → 0x1bd8000 between two runs 6 s apart (the
  game runs between sends); it then ramps +0x5-0xc8000/run. The drain's "deep boot" (c3=0x10bc000+) =
  the freshly reloaded game.
- **Entry lake varies EVEN on full reboot**: crossings 26/94/105 on the three full reboots, including
  ONE deep at 372 without front (165755). "Full reboot = clean entry" is dead: depth depends on the
  game's history since boot.
- **Chained runs are valid measurements**: drift=0 on the WHOLE chain (4 runs in a row, same boot,
  without relaunching the game), cleanup recovered=yes on each run, the state recooks between sends
  (the game refills the lake). The convention "one measurement = one full reboot" (ALLOC-51) was
  prudent for the probe; the solver can chain.
- **Measured log-only admission**: crossing=199, the boot continued and produced a cheap measurement
  (no victim that run, no damage).
- **The resend that heals had an agent: the CATCH-UP STORM of thaw**: the game frozen ~5-6 s by the
  deep drain woke up with a full queue and ate ~230 recycled chunks in the 3.9 s window measured
  between logs (17:58:46.000→49.913); the burst is front-loaded (STATE-33 had measured it as danger,
  now it is the incinerator). In-run retry (commit 8424e3c, wait 5 s) reproduces the window: thaw, let
  the storm pass, refreeze, re-drain.

---

## The lake makes ~400±50 chunks (~2.7-3.1 Mo) whatever the crossing (11→444, 26→425, 117→386), and frames eat at ~70 lights/s, NOT 640: the server serializes the opens of a batch; the race window is 1.5-2× above the typical budget, and hold is the only eater that pays the lake by doing its real work (2026-12-09)

`ALLOC-55` · 2026-12-09 · measured (3 route 1.1 boots, logs `164055`/`164146`/`164230` + `162916`)

- **Depth does not correlate with ANYTHING measurable at entry**: crossing 11 → lake ≥444; crossing 26
  → lake ≥425; crossing 117 → lake ~386. Crossing certifies a slice; the lake is the standing stock of
  the arena, a FIXED TAX of about 3 Mo on any chain that wants to cross the edge.
- **Frames do NOT change server throughput**: coarse batch timestamps (0.82-0.92 s per 64 lights =
  ~70/s); the server serializes the opens of a batch; frames free the JS thread, not throughput. The
  race (400 chunks at ~70/s against the ~10-40/s faucet) takes 7-13 s; the floor budget leaves ~6 s.
  **Lost 1.5-2× on typical boots.** The single front (162916 e3) was one second of silent faucet,
  weather, not engineering.
- **Route 1.1 worked as designed**: free floor-declined passes (e2/e4 at 0 lights ✓), recycled passes
  at 41/60 lights ✓, the DEEP BOOT guard cleanly refused the deep game reboot (164146: 372 lights
  without front → "Reboot and resend" ✓).
- **The structural consequence**: the window cannot pay the lake AND keep the wave slack (lake 3 +
  slack 0.5 + runway 0.7 ≈ 4.2 Mo > window 2.9-3.7). Hold, by contrast, pays the lake BY
  CONSTRUCTION: it eats everything above keep doing its real work (the trim), and keep (~1.9 Mo) leaves
  the drained window a comfortable runway (~200 lights of room) against the faucet alone. **The right
  order: hold → P fixture → window → wave.** The "early victim = cheap window" economy was an illusion
  at the lake level: the tax exists whatever the position, only the bill moves.

---

## The window lake makes ~334 chunks (~2.3 Mo) independently of crossing, and the coarse→release→re-carve loop WORKED: front at e3 (52 lights), recycle missed by one piece (the anchor, ~40/s at the jet); the window budget becomes lake + slack ≈ everything (2026-12-09)

`ALLOC-54` · 2026-12-09 · measured (log `162916`, EARLY_VICTIM solver + ec coarse)

- **The lake is DEEP**: coarse ate 4 batches (256 lights, flat delta 0x71020 = 64×0x1C40 each, zero
  page) then the floor stopped it; e1 ate 78 more down to THE floor, **≥334 lights served without
  ever carving**. Depth (~200-350) is MEASURED on the six boots and DOES NOT CORRELATE with crossing
  (25→192 served; 117→334): crossing empties one stock, the lake is ANOTHER. Source unidentified;
  candidates: partial span slots of the arena (~270 measured once), a slow-release reserve, the c3
  pool (0x74000 seen at the oracle). Echo + faucet explain only ~50-100 of it.
- **The loop almost closed**: e1 floor-starved → its closes return ~78 chunks → e2 read free as FLAT
  (returns land only in ~2 s, measured here) → e3 ate the returns + faucet again and **fronted at 52
  (+0x5e90, a real fresh span)**. Route 1's release/re-carve works: the lake edge is reachable.
- **The recycle missed by one piece**: `6 victim delta=0x8100 recycled=check`; the anchor took a
  faucet chunk instead of slot 1 of the boundary span (at ~40 chunks/s, a chunk lands in the ~13 ms
  between boundary and anchor ≈ one thrown piece) → closing boundary killed the span → the victim
  carved fresh above. **The gate caught the rat** (check → reject → close → retry): measurement
  discipline saved a false placement.
- **The window budget law**: lake (~2.3 Mo) + wave slack (0x78000) + fine runway ≈ ALL free in the
  window (2.9 Mo on this boot); the coarse floor guard must leave the fine phase its runway, otherwise
  it eats down to the slack and the fine phase opens 0 lights (measured: e2 = 0 lights, the floor
  refuses everything).

---

## The early-victim window is a lake fed by a faucet: the serial mini (576 lights, 3 boots) never empties the class-51 cache, and the free counter COUNTS hidden services (−0x1B48 per light), the front = pages of the span ABOVE (2026-12-09)

`ALLOC-53` · 2026-12-09 · measured (3 EARLY_VICTIM boots, logs `161147`/`161306`/`161348`, solver),
attribution of supply to the "non-pausable resister" is refuted by ALLOC-74 (arena silent under
freeze, endogenous deposit); the hidden cost law (192 × 0x1BC0 per boot) remains valid

- **The fixture holds, the premise holds**: 3/3 boots, retire exact (+0xfe0), single 0x20 served
  cached (P slots reachable), children exact (0xfe0). P is full and at the head; arming and cleanup
  work (drift=0, recovered=yes/1).
- **The mini cannot certify**: 9 attempts × 64 lights, zero front, and arithmetic settles it: the
  three minis consume EXACTLY 192 × 0x1BC0 = 0x154000 per boot (crossings 25/128/144, the SAME total),
  so **each light served a cached chunk, ZERO page carved**: the class-51 cache never emptied under
  freeze in the window position.
- **The free counter counts hidden services**: a light served from cache reads −0x1B48 + transient at
  the counter; the front signature is NOT the absence of cost but the span pages ABOVE (≥ +0x800 over
  the expected cost, the classifier law confirmed). This corrects the reading of "cached = invisible"
  probes: the transitive scratch of a getentry nets to zero in its bracket; held construction does not
  net.
- **Supply**: the drain echo + the non-pausable resisting thread; the stock sustains ~74 lights/s (13.5
  ms/light) for 4.3 s. The late chain emptied this lake BY SIDE EFFECT: its hold held 300-480 lights
  that ate the cache before the mix, and its crossing at 13 lights was cheap for that reason. The early
  chain has no hold before its window; its mini faces the full lake.
- **Consequence for the early chain**: the serial mini is a spoon against a faucet. The measured route:
  the coarse pre-drain of the late chain (native frames ~640 lights/s, per-batch front detection,
  `coarseDrainLights` has all of that) pointed at the window position, THEN the fine mini + recycling.
  Budget ~0.5-1 Mo held (the lake + the faucet during emptying); the §7 arithmetic survives.

---

## The first-crossing window cannot hold the fresh victim: the deferred queue refills the cache in tens of ms and the class-42 slab never dries serially; the fresh victim lives in a mini-front window (2026-12-09)

`ALLOC-52` · 2026-12-09 · measured (3 boots, logs `153627`-`153752`, v3 probe reread with signs
corrected)

- **The racer map at the window, measured three boots in a row**: (1) serial spawn reads `carve=0x0`
  with EMPTY movers: transient scratch is served from a live freelist then returned without trace, and
  NOTHING dries that freelist serially: 24 held opens read `+0x2c0` each without ANY page event;
  deferred returns (the scratches of our own drain and census, the deposits of resister `0x2a81b6`)
  keep it inhabited. The carve of P requires the wave parking (simultaneous in-flight scratches); no
  serial proof possible, the question moves to step 2. (2) The victim opened at the first crossing
  reads `c5 -0x1b30, c6 -0x200` WITHOUT pages three times; the drain echo refills the class-51 cache
  before the victim opens (tens of ms).
- **The fresh victim measured once, in a mini-front window**: run `153707`, E2 just after a mini
  front at 27 lights, the victim consumes `~0x5fe0` (pages above construction, `c6 -0x200`), the first
  fresh service ever read in this chain. The bracket is polluted by the mini tail (c0/c3/c9 move), but
  pages + construction signature read. PLACE-19 ("the victim is named by a mini-crossing") holds for
  the early chain: the victim overlaps a mini-front, not the big crossing.
- **The probe bug (corrected before reading)**: `sampleDelta` of v3 probe was inverted
  (`after−before`) against the solver convention (`before−after`, positive consumption); the nine
  `adjacency=broken` verdicts were verdicts of a blind instrument (the gates could only accept returns
  and reject carves); the reread data with corrected signs produced the two points above.
- **Game reboot ≠ measurement reboot**: crossing 81 (full reboot), 259 and 283 (game reboot only); the
  stock survives in fsp-srv, a system process; ALLOC-51 clarified.

---

## The early-victim retry loses against the non-pausable resister, and a chained boot is not a measurement boot: 32-light mini-drain without front, crossing 7 → 230 → 372 floor-stop (2026-12-09)

`ALLOC-51` · 2026-12-09 · measured (5 chained runs, logs `151608`-`151645`), attribution to the
resisting thread **refuted by ALLOC-74** (the frozen arena is silent, deposit is endogenous: ALLOC-45,
STATE-34); the measured rate and the rule "one measurement boot = one reboot" remain valid

- **The window racer is bigger than the design model** (§3: "the only racer is the drain echo"): frees
  land DURING the brackets (`opens=-0x1080` in ~50 ms on the fresh boot), and the resisting thread
  `0x2a81b6` (prio 59, core 5, non-pausable, ALLOC-42) keeps depositing under freeze; its rate feeds
  the class-51 cache faster than the retry mini-drain empties it (32 lights without front, two runs).
  The FIRST-attempt window (~100 ms after crossing) remains the right target; settle+mini retry is
  under-dosed against this racer; the v2 probe raises the cap to 64 lights, the real remedy is
  elsewhere (starve the resister, ALLOC-40 lever 2, or count only on the first attempt).
- **A chained run inherits the previous stock**: cleanup returns its lights to the class-51 cache and
  the resister deposits during the frozen window → crossing 7 (fresh boot), 230 (first chained), then
  372 floor-stop "DEEP BOOT" three times. **One measurement boot = one reboot**: the echo of a
  previous probe is not a measurable state.

---

## The menu regime has no IVFC component: the list request touches only classes 3/4/7/20, the only possible class-51 churn at arrival is the tail of boot/session mounts (2026-12-09)

`ALLOC-48` · 2026-12-09 · read

*(Number assigned in collision correction: the entry was filed under "ALLOC-46", already taken by
the afternoon attribution run; the newcomer takes the next free number, per the fixed-ID rule.
Update the F81 cross-ref on the Research side.)*

Static answer to the ALLOC-44 request (detail, addresses and limits in `F81` of the Research
repository):

- **The list request is one-shot, not periodic**: `OpenDirectory` + `ReadDirectory` 64 entries, then
  per candidate `OpenFile(mode 1)` / `GetFileSize` / `CloseFile`. On the server side, an open holds
  `0x1B0` strides (cl3/4/20), a requested directory `0xD0` (cl2/4/7). **No class 51** on this path.
  The only timers of the recovered core UI modules are the promo carousel (no FS).
- **No content is mounted/unmounted periodically**: `rom`, `save`, `cache` are mounted once at boot
  (`0x51f470`) and held; the add-on query (`0x514c60`) mounts each `aco<id>` then unmounts it in the
  same loop, from platform init (`0x3e810`), not from the list request. The Coherent romfs reader
  (`0x1cfc3ec`) mounts `"coh"` per read, but the content is the gamecard and the IVFC construction is
  shared per mounted content (T128): the held `rom` mount keeps the stack hot.
- **The only S2 dispatch deferral is the retry family**: the dispatcher tests `(res & 0x1ff)==10` and
  `((res>>9)&0x1ffc)-800 < 100` (modules 800..899), leaves the request without `SFCO`, the outer loop
  requeues it. The 12 S2 workers execute handlers inline (T126); the 20-50 ops/s seen under freeze is
  compatible with the backlog, not with a timer.
- **Consequence**: the IVFC refcount lever is **not armable** in this regime. The exogenous arrival of
  ALLOC-45 (38-283) cannot come from the list request; the only IVFC source of the window is the tail
  of boot/session mounts (cold content mounts + add-ons mounted then unmounted at init), not a
  periodic menu actor. To arm an IVFC lever, one must oneself own the last ref of a mounted content
  (controlled mount/close), not wait for the menu.
  The file writer of this regime is the UI/Modding logs active by default (STATE-38): cl3/4/20 handles
  and dirty data, no class 51.

Single reserve: if the content cache key (`FUN_00121400`) were the mount **name** and not the content,
`"coh"` would be a cold entry and each `fs://game` icon would rebuild `4×0x5A0`. T128/T130 say "shared
per mounted content"; runtime test: `c5` around an icon read, `~0x240` if shared, `~0x1A40` if cold.

**Reserve RESOLVED (2026-12-09, ALLOC-49)**: the "name or content" question was badly posed; the SDK
structure (the name is purely client-side, `fsa::Register`) reduced it to "shared object or per-call",
and the ROM probe measured: **per-call, cold-cold, -0x1B30 twice**. The coh churn is real, the key does
not exist, and T128 is falsified for the cmd-200 family.

Consequence for the next agent: stop looking for a periodic actor in the Load window; the question
"what content opens/closes" is closed (none). If the IVFC lever returns, it goes through an owned
mount, not through the menu.

---

## The best arrival boot ever seen (crossing 32) still dies at the fill floor, ~60-65 lights short: the COMPLETELY landed echo is arithmetically unlivable, and the hidden variable is landing SPEED, not arrival depth (2026-12-09)

`ALLOC-50` · 2026-12-09 · measured (log `144105`)

Run `144105`: arrival crossing **32** (the shallowest ever seen, c7=0x7, admitted without hesitation),
and yet the deepest late stock ever measured (~220 chunks: drain 32 + batches 128 + mix 38 + 6r tail
~30). The fill had to eat ~105 lights (expected 6r return ~72 chunks + residual capacity of the
witness slab ~30, cap 128 sized for that) with a budget of 0x42bb0 (~15 lights), subsidized by the 6r
drapery (+0x8C00) up to 42 lights; then the 0x7E000 floor stopped it. Real gap: **~60-65 lights (~470
Ko)**, not the 0x910 that reading the floor suggests.

- **Falsification**: ALLOC-47's "arrival predicts stock" is DEAD as a mechanism; crossing 32 with
  stock ~220 refutes it. What predicts is the **landing cadence of our own echo** (the server deferred
  queue). Fast server (fresh boot, little congestion) → everything lands before the mix → complete
  stock → arithmetic deficit (~0.8 Mo). Slow server → spread out → the mix crosses low → the fill
  finishes. `123041` won because its echo was only half landed (~120) at the fill.
- **The wall arithmetic**: structure ~1.9 Mo + eating the complete echo ~2.9 Mo (~220 x 0x1C60) = 4.8
  Mo to spend against 4.0 Mo available (entry 3.8 + the 6r return). **The pipeline is underwater
  against its own complete echo; the winning window is the slow-landing band.**
- **Free live predictor**: the MIX crossing (38 here, 12 at 123041) measures landed stock at the
  moment it matters; if no gain appears beyond ~15-20, that is the next admission threshold, readable
  in every log without building anything.
- **The options**: (1) the grind (9 s/boot, each log calibrates the mix threshold); (2) slim the
  ~8000 reservations (hole 1953, burst 3456, span 3328, parking 1408); the echo comes from THOSE
  opens, each slice cut reduces stock proportionally; (3) the fork redesign (force the span boundary
  instead of emptying the cache), removing all stock consumption, so batches/mix/fill would no longer
  exist.

---

## The ROM probe: cmd 0xC8 builds a NEW object per call (cold-cold, -0x1B30 twice), the coh churn is REAL, the pin is dead, T128 falsified for the family (2026-12-09)

`ALLOC-49` · 2026-12-09 · measured

Probe `probe-rom-object` (log `141213`): the SDK static chain had given the command (MountRom's ROM
acquisition = proxy vtable +0x1F0 -> stub 0xbfb04 -> cmd 0xC8 (200), zero argument, the IFileSystem
returned as a moved handle; the mount NAME is purely client-side, `fsa::Register`). Two calls, counters
around:

- **call 1**: handle granted (0x410a8); authorization holds (the game PID carries it, the game mounts
  its own ROM at boot). Cost: `c5 -0x1B30, c6 -0x200`, the EXACT SIGNATURE of our victims
  (0x1B20/0x1B30 = 4x0x5A0 + strides): two independent measurements, the same count.
- **close 1**: `+0x1B30` within the second; the object DIES with its last handle, its IVFC stack
  returns (deferred, ~1 s).
- **call 2**: `-0x1B30` again, **NEW object per call**. No sharing, no cache, no singleton.
- **Measured correction (2026-12-09, logs `153627`-`153752`, early-victim probe)**: the signature
  `c5 -0x1B30, c6 -0x200` is the CONSTRUCTION COST, not proof of a fresh page; the early victim read
  exactly this signature three boots in a row WITHOUT pages above (chunk served from a live pool);
  the fresh marker is the pages above (`-0x3000`, total ~`-0x4B30`). "New object per call" holds (c6
  moves on each call); "fresh" required the pages.
- **Consequence 1: the coh churn is REAL**: each icon read by the Coherent reader rebuilds its stack
  and releases it, a true class-51 actor whose cargo lands in arrival depth (the drain swallows it)
  and whose in-flight remainder feeds the early train.
- **Consequence 2: the pin is dead**: objects being per-call, holding a handle pins OUR object, not
  the game's; coh cycles will always build fresh. Nothing persistent to pin.
- **Consequence 3: T128 falsified for the cmd-200 family**: the boot `rom` mount holds ITS stack, but
  coh calls do NOT share it; "IVFC construction shared per mounted content" does not hold for the ROM
  family.
- **Consequence 4: it absorbs**: churn being irreparable by us (we do not touch the game UI), its
  lottery share is covered by the admission filter (crossings > 180 rejected); icon-light boots arrive
  shallow and hunt.

Verified live: cmd 0xC8 authorization from our session = granted (the game PID carries it, as for all
our IPC).

---

## The echo curve: the lag is SHORT (sub-second, >=24 chunks 0.3 s after crossing), re-drain is dead by measurement; arrival PREDICTS stock, a single variable: server congestion (2026-12-09)

`ALLOC-47` · 2026-12-09 · measured, admission control on the crossing **refuted by ALLOC-71** (wins at
208-313, the "196-265 never won" band is dead, no gate on the crossing); the echo curve and sub-second
lag remain valid

Run `132635` (curve build: probes armed, freeze disarmed; the design tests the parallel session, the
living game at menu is measured nil). Eight depth readings:

- **The lag is short**: 0.3 s after the drain crossing (empty cache, ~6 fresh span leftovers), the
  probe reads >=24 chunks. The echo of our opens returns in under a second. Pre-mix re-drain is
  definitively DEAD: a ~3 s re-drain would hunt against its own echo returning in real time; the
  argument "the lag plays for us" was false, and the "drain after the salvo" version falls with it:
  growth is CONTINUOUS (24 -> ... -> >=127 -> >=112), not a bounded salvo. Only volume remains.
- **Arrival predicts stock, CORRECTED (refuted as a clean predictor)**: the initial three-point fit
  (38->12 won, 163->103 lost, 265->>=112 lost) was overfit; the two badly mapped boots break it:
  `123041` crossing 148 WON its mix (stock at slab ~140, eaten by batches), and `122101` crossing 99
  LOST by one light (stock >=182). The mechanism (server congestion, corroborated by ALLOC-48/T126)
  holds, but crossing is a NOISY PROXY, not an oracle. The admission rule becomes an extremes filter:
  boundary 180 (band 196-265: zero wins in six samples; band 38-163: two wins in four).
- **Run artifact, expected**: the probes themselves ate the budget (their closes are deferred, free
  did not recover, the mix died at the floor); a diagnostic run says nothing about crossing odds,
  only about the curve. Caps 24 saturate in this regime; the two floor-limited probes (127, 112) read
  the true depth.
- **Operational consequence, admission control recalibrated**: first production run (`133517`, save
  without logs): crossing 196 -> clean exit by the rule, the filter works mechanically. Boundary moved
  from 130 (overfit) to **180** (extremes filter). Note: this first logs-off run did NOT read lower
  than the deep band; one sample, the distribution will settle it.

**Mechanism correction (2026-12-09 evening, rereading winning runs)**: stock is NOT small on winning
boots (the "12" was the mix residue AFTER the batches: stock at the slab was ~140 even there). Landed
stock VARIES with server cadence (falsified by ALLOC-50: crossing 32 + stock ~220; the budget-theft
mechanism remains valid for boots where echo has landed). Total produced stock is roughly CONSTANT
(~140-215 = our own echo, ~1/21 to 1/33 of our ~4600 opens) (~140-215 = our own echo, ~1/21 to 1/33 of
our ~4600 opens); what varies and decides is the **BUDGET**: each drain light holds -0x1C60 of free
space, so deep arrival STEALS budget (265 crossings ~1.5 Mo) that the mix and fill must cross with.
The wall: budget (remaining after drain) < stock (our echo). The filter stays exactly right; its
mechanism is budget theft, not stock supply. With a single save on the console (the operator), menu
enumeration is already minimal and the "save list" lever is moot: arrival variance is the boot's
deposition curve.

- **Corroborated by static (ALLOC-48/T126)**: the 12 S2 workers execute handlers inline, and the
  20-50 ops/s seen under freeze is "compatible with the backlog, not with a timer"; server congestion
  is indeed the single variable behind BOTH arrival and echo.
- **Combines with the log lever (F82/STATE-38)**: if UI logger writes feed server congestion, cutting
  UILogLevel & co shifts the WHOLE distribution down, and the admission filter would then accept a
  larger share of boots.

---

## The attribution run: movers close at the page level (nothing external), and the arithmetic points to the echo of our own opens; the mix runs against its own transients (2026-12-09)

`ALLOC-46` · 2026-12-09 · measured

Run `131025` (probe-solver instrumented: class counters at each step boundary):

- **Page layer**: c5 (= the free counter; baseline = the recount within jitter) closes EXACTLY on the
  consumption of our steps at each boundary (hole -0xf420, hold -0x18f00, sync -0x1b1c0, parking
  -0xafe0). No non-our movement during the whole pipeline; freeze is watertight at page level, bench
  and solver agree.
- **Other counter layer**: c3/c6/c9 move only at our boundaries (drain+arm, hold, slab+batches+mix
  window). Nothing external.
- **Cache layer, the discovery**: counters are blind to cached chunk traffic (an internal free-list
  moves no counter), but arithmetic settles it: the drain crossed at 163 (empty cache), our ~4600
  grooming opens, then 215 CACHED chunks consumed (batches 128 + mix 71 + fill 16) without any close
  of ours returning class-51 in volume and without any external actor. **The deposit = the deferred
  returns of our own opens' transients** (~1 cached chunk per ~20 opens), landed during the pipeline.
  Status: derived (the volume closes; the mechanism is that of deferred delays, ALLOC-14/20/31), to
  confirm through the depth curve (inventory probes between steps).
- **The mix runs against its own echo**: this closes all mysteries: crossing at 12 on clean boots
  (the echo had not landed, the deferred lag), frames inefficiency (echo follows open VOLUME, not
  time), silent bench at rest (no opens, no echo), per-boot lottery (salvo landing timing vs our
  pipeline).

Consequence for the next agent, the cures, in order of value:

1. **Re-drain just before the mix** (the lag plays for us: it eats landed stock, and ITS own echo does
   not land before the mix starts), STATE-33's original idea. Measurable caveat: held lights count
   against the per-session object cap (~499; the run already holds ~418 lights on the arena session),
   so the re-drain must open on a SECOND session to dodge the cap (class-51 cache is shared across
   sessions, a cmd-2 on any session consumes it).
2. **Cut grooming volume**: each ~20 opens saved = 1 less chunk of stock at the mix. Candidates by
   size: hole 1953, parking 1408, groups 472.
3. **Measure the echo curve**: inventory probes (`probeSpanInventory`, non-destructive) between steps;
   the depth curve confirms landing and names the steps that pay the most echo.

---

## The stillness bench reads the classes: the frozen window is SILENT at rest, the pipeline deposit is ENDOGENOUS, our own deferred returns (2026-12-09)

`ALLOC-45` · 2026-12-09 · measured

Run `130201` (probe-freeze-idle extended to class counters, 10 s freeze without pipeline): the free
counter is flat, and **no class counter moves** except a single drop `c3=-0x10000` coincident with a
page dip `-0x8000`, two `0x8000` dips in 10 s, the signature of the one-off header reader (0x4000
blocks in the buddy), negligible.

- **The resisting thread is INNOCENT at rest**: not paused during the whole window, it deposited
  nothing in the 51 cache. The log writer (candidate 3 of F79): absent. The list request (candidate
  1): nothing. The only live actor is the sporadic reader (candidate 2), ~2 page reads per 10 s.
- **Consequence: the deposit is ENDOGENOUS**: the 155-212 stock that the mix pays during the pipeline
  has no external source at rest, so it comes from OUR own opens/closes whose deferred returns land as
  cached chunks (or server reactions to our traffic; both branches are us). This closes the two
  mysteries of the external story: the stock does not follow elapsed time (the native group port
  changed nothing ✓) because it follows OUR step volume; and the per-boot "rate" (20-50/s) was the
  shape of our return salvos, not an actor's rhythm.
- **This is the "flat" branch of STATE-33's original design**, which the bench of the time could not
  read (it had only the free counter, blind to cached chunks): the refill is ours. The fix lives IN
  the pipeline: order the returns, or re-drain just before the mix.
- **Scope (operator objection, accepted)**: the endogenous claim covers ONLY the deposit between drain
  crossing and mix. **The arrival, the entry drain lottery (38-283), remains exogenous**: the drain
  hunts game state BEFORE our first open (boot, save read, menu), ALLOC-36 unchanged, and the bench
  says nothing about it since it runs AFTER arrival, at rest. Never conflate the two: two phenomena,
  two actors, two levers. The IVFC share of that arrival is the tail of boot/session mounts, not the
  list request: see ALLOC-46.
- **Honest limits of the bench**: it runs at rest (an actor reacting to OUR traffic remains invisible,
  but such an actor is still "us-triggered"), it lasts 10 s (a slow-period actor could be missed; the
  2 dips suggest the sporadic reader rhythm), and counters read running TOTALS (deposit will read there
  as DROPS of the 51 family during the pipeline; the bench c3 drop was exactly a release event, so the
  instrument works).
- **Next measurement**: sample class counters BETWEEN solver steps; a run attributes deposit to its
  source steps (the hole? the sync? the slab? the exchanges?), then re-drain or reordering targets the
  right step.

Attribution correction: ALLOC-39/40/42/43 attributed deposit to the resisting thread and its "phase";
the measurements remain (deposit exists during the pipeline) but the ACTOR is endogenous. The resister
has no FS activity of its own at rest; its pause refusal (0xfa01) remains a fact, but it is not the
source of deposit.

---

## Protocol: no more cancel, the Gezine save launches no attempt; the current regime's deposit is NOT the unwind of a canceled load (2026-12-09)

`ALLOC-44` · 2026-12-09 · operator declaration

The operator changed entry save: the Gezine save triggers the loader WITHOUT launching a game-load
attempt. The current protocol: game reboot -> menu -> load the Gezine save (the chat-XSS takes
control of V8, no game attempt) -> send. **There is no cancel anymore**, so there is no canceled load
unwind to invoke.

- **What this falsifies in the vocabulary**: the causal story "the storm = the unwind of cancel"
  (ALLOC-35/38) is HISTORICAL: true for loader-project runs that canceled save-load, false for the
  current regime. The measurements remain valid for their runs; the causal reading does not transfer.
- **The source of current deposit must be reattributed**: candidates are boot after-effect (ALLOC-37),
  menu save-list enumeration (F79: readdir + OpenFile per candidate, one IDirectory 0xD0 + 0x1B0 held)
  and reading the Gezine save itself, all processed by the fsp-srv deferred return queue at 20-50
  ops/s during our freeze.
- **Consequence for the static request (resolved by ALLOC-46)**: the question "what does cancel
  unmount" is dead. The answer: the MENU regime mounts/unmounts no periodic IVFC content; the list
  request holds only classes 3/4/7/20, the add-on is mounted/unmounted at platform init, and the
  Coherent romfs reader shares the stack with the held `rom` mount. The IVFC refcount lever is
  therefore **not armable** in this regime (detail and addresses: `F81` of the Research repository).
- **Timeline resolved (operator, 2026-12-09)**: the switch to the Gezine save fell around
  **11:50-12:00**. Boundary: the 11:52/11:53 pair (`115212`/`115300`, drains 283/236) is on the line;
  everything after `120605` (12:06) is the no-cancel regime. So the ENTIRE afternoon campaign (group
  frames, fill, parallel, the mix crossed at 12 lights, the race at ~50/s) belongs to the no-cancel
  regime: the reattribution of deposit source applies to the whole set.
- **The operator observation that corroborates**: after the switch, the initial drain crossed "a
  little later"; the first post-switch readings (283/236/231) are deeper than the last old-regime
  crossing (249), which confirms the ALLOC-38 mechanism: without cancel, the arena arrives more
  loaded. The following readings (38/99/209/148/230) show that the no-cancel regime is above all MORE
  VARIABLE, the arrival lottery.

---

## fsp-srv serializes cmd-1200: group parallelism is mechanically sound but economically nil; the fill race measured closely (2026-12-09)

`ALLOC-43` · 2026-12-09 · measured

Three rebooted runs (`122926`, `123041`, `123154`) with the parallel port armed:
`mode=frames-parallel` 3/3, zero decline, green validations. The port is sound and the serial
fallback never served.

- **The group wall remains ~3.3 s**: the eight frames together do no better than serial frames (walls
  3.1-4.4 s). 472 opens x ~7 ms: **fsp-srv processes cmd-1200 serially**, likely a global lock on
  service object creation. The grooming window does not shrink through groups; ~3.3 s is the server
  floor. Group parallelism is a closed door, with the proof.
- **The fill race, measured closely** (log `123041`, the most advanced run in the probe's history):
  mix crossed at 12 lights (clean arrival), 6r, fill launched, and died by CAP 64 while free was still
  0x10750 above the floor (budget ~87). Arithmetic: the resister deposits there at **R ~50/s**
  (against ~20/s the day before, per-boot lottery), the fill drains at 74/s, touching bottom costs
  `D x 74/(74-R)` lights; with D ~19 (leftovers ~6 + 6r deposit ~13), it took **~66 lights**. The cap
  cut on that line.
- Fix: cap 128 (the floor remains the real stop). At R ~50/s the fill wins slowly (net 24/s) but it
  wins within its budget in this regime.

Consequence for the next agent: deposit no longer has a lever (pause dead, ALLOC-42; low priority
during our IPC blocks; window pinned to the server, ALLOC-43). The campaign is an arrival lottery:
clean boots (mix crossing quickly) lead to the fill, and the fill now has the cap and budget to win
its race. Each crossed run is a ticket; the readback will say whether the AND holds.

---

## The pause retry refuses forever (4 x 0xfa01); the mix finally crosses, and the fill dies by my cap, not by the floor (2026-12-09)

`ALLOC-42` · 2026-12-09 · measured

Run `121804`: the pause retry of the resister refuses its four rounds (`0xfa01` on all four). **The
pause lever is dead**, the thread cannot be paused, period. But the run goes farther than the whole
campaign:

- **Drain crossed at 38** (favorable boot: free at arrival 0x35a9e0, two `0c` batches passed), **mix
  crossed** (`crossing=yes` at ~45 lights: 44 cached + the front), first crossed mix since `112158`,
  then 6r, then the fill launched for the first time in the probe's history with a crossed mix ahead
  of it.
- **The fill died by the cap, not by the floor**: stopped at 24 lights (my `FILL_MAX_LIGHTS = 24`,
  set for "the mix span leftovers ~6-8") while free was still 0x15cb0 ABOVE the 0x7E000 floor. What
  the fill really drains: the resister's re-deposit during the ~1.2 s between mix crossing and fill
  (~20 chunks/s, ~24 chunks) + the fresh span leftovers (~6) ≈ 30. The cap exit was silent, hence no
  stop line in the log.
- The wave was fundable (free 0x93cb0 > wave floor 0x78000): only the victim was missing.

Fix applied the same day: cap raised to 64 (the floor remains the real stop, the cap is only a drift
guard) and a `6f:` note names the exit without front (cap or floor) for rereading.

Follow-up (2026-12-09, same day): parallelism of group frames is ported, `openReservationGroupsNative`:
the eight sessions stay serial (conversion + root copy, ~0.4 s), the eight cmd-1200 frames launch
TOGETHER, counter bracket AGGREGATED (one exact delta 472 x 208 around the eight), serial wrap at the
end. Any failure closes everything and DECLINES: the serial frame loop takes over, so a server-side
concurrency cap cannot waste the run. The operator's objection ("we already tried?"): not for groups,
but the caps measured earlier (ALLOC-04: 10th concurrent IStorage open, 11th raw session) are the law
of STORAGES; our 8 group sessions already coexist in serial code, only open timing changes. The
unknown is fsp-srv dispatch concurrency, and the wave (13 workers on distinct sessions each run) is
the precedent that concurrent sends hold.

---

## Frames cut the JS half of the group, not server service time: ~2x, not ~10x, and the stock remains (2026-12-09)

`ALLOC-41` · 2026-12-09 · measured

Run `120605` (cold, group frames armed): `mode=frames`, 472 objects, all validations green, wave
armed; the port is mechanically sound. But:

- **Groups 5.2 s -> 4.3 s** (~2x), not the hoped-for fraction of a second. Per-open cmd-1200 latency is
  server-side (~7-14 ms of object creation in fsp-srv): the frame removes JS preparation and parse
  (the half), not service time. The commit's "56 writes in 16.6 ms" shape does not transfer: those
  are writes on an open file, not object creations; each frame send waits for its reply, the ROP
  chain is serial by construction.
- **The mix floor-stops again**: stock ≈ 155 (batch 64 + mix ~76 + fill 15, bottomless cache) against
  a late budget ≈ 91. The 7.0 s window at ~20 chunks/s deposit: frames cut only ~1 s of stock (~20
  chunks).
- **The operator's objection about borrowThreadScheduling**: verified. The function is pure read
  (walks the nn::os list, two query SVCs per node, takes the lowest numeric priority); pinning and
  priority setting live in `createRawWorker`/`startRawWorker` and apply only to the new raw thread.

Consequence for the next agent: parallelizing the 8 frames (independent sessions, counter bracket
AGGREGATED around the eight, per-group deltas would pollute each other) is worth only ~3 s less stock
(~155 -> ~90 against budget 91: knife pulled). The decisive lever is deposit itself: retry the
resister pause (rc 0xfa01 refusal at arrival = probably mid-syscall; spaced retry, logged rc). If it
lands early, deposit stops and the mix crosses with margin.

---

## The grooming window measures 8.7 s and the groups make 5.2 of it: the resisting thread's stock deposits entirely there, the mix pays (2026-12-09)

`ALLOC-40` · 2026-12-09 · measured

Runs `115212` (cold) and `115300` (hot), freeze without lead: drains crossed at 283 and 236, but
mixes floor-stopped without front (`victim=none`, wave skipped cleanly).

- **The mechanism, measured**: after the drain crossing (empty cache), the resisting thread
  (`0x2a81b6`, ALLOC-39) deposits its unwind stock in the cache during the 8.7 s of grooming
  (~7-18 chunks/s). Batch `0c` drains 64 of them without knowing, the mix inherits the rest, and
  floor-stops.
- **Stocks vs late budgets**: 12:21 stock ~74, budget ~74 -> crosses (the lottery). Cold: stock >= 94
  (still >= 14 cached at fill), budget 108 (64+30+14) -> floor-stop. Hot: stock >= 159, budget 159
  (64+81+14) -> floor-stop. Stock and budget move together with boot depth: the PLACE-20 prediction
  ("the binding constraint is the late mix budget on deep boots") is confirmed live, and budget
  chasing remains dead.
- **The window breaks down**: groups = 5.2 s (472 serial opens, ~10 ms each), hole + hold + sync +
  page P + children + slab = ~3.5 s. Groups are the largest exposure window to deposit, and they are
  class-13: their opens do not even touch the span cache, they are ONLY exposure time.

Consequence for the next agent: two levers, in decreasing size: (1) move the 472 group opens to
native frames (the `batchOpenLights` pattern: templates + frames, 64 opens in ~0.7 s), the window
falls to ~3.5 s and deposited stock drops by ~60%; (2) starve the resisting thread by priority
(`SVC_SetThreadPriority` imported) or pause it earlier. Do not rearm the lead (ALLOC-39) or chase
budgets.

Update (2026-12-09, same day): lever 1 is ported, `openReservationGroupNative` in `probe-solver`:
session, conversion, root copy and wrap stay on the payload thread, the 59 cmd-1200 opens run in a
frame (template identical to the light batch, only the command word differs), and the counter
bracket tightens from ~590 ms to ~20 ms (the delta is more reliable, not less). Serial remains as
fallback if `borrowThreadScheduling` fails.

---

## Freeze leaks through the resisting thread: FS state keeps moving during the "frozen" pipeline, and the lead traps it in the release phase (2026-12-09)

`ALLOC-39` · 2026-12-09 · measured

Three frozen runs: `112158` (no lead), `114138` and `114227` (1.5 s lead, cold and hot boot).

- **The lead pays its due to the drain**: crossings at 139 and 157 (against 249 without lead); the
  after-effect finished allocating, the subsidy came back. `freeze lead` line: the free trend is tiny
  (`-0x280`), the subsidy lives in the cache, invisible to the counter.
- **But the mix burned 213 and 214 cached lights UNDER FREEZE**; nothing can deposit that in a frozen
  arena. The leak has a name: thread `0x2a81b6` (p59, c5), which refuses pause on every run
  (`rc=0xfa01`, 14/15). It keeps doing its FS work throughout the pipeline, and the lead changed its
  phase: without lead it was caught **in the middle of allocating** (consuming; the `112158` mix
  faced only 74 chunks, its own leftovers), with the lead it finished allocating and found itself
  **in the middle of unwind**, so the mix inherits the whole deposit (213+).
- Both boots (cold and hot) read almost the same count (213/214): it is the unwind stock at freeze
  time, not a boot variance.
- The fill never had its chance: without a mix front, its 16-light hunt (the post-6r budget) drowned
  in the still-deep cache, `victim=none`, wave skipped cleanly.

Consequence for the next agent: the best measured regime remains freeze WITHOUT lead (drain 249
"expensive" but closed, mix at 74 against a thread that consumes), and it is also the only
configuration where the fill never ran with a crossed mix. The lead is a 110-light saving at drain
paid 140 at the mix: reset it to zero. The resisting thread is now the named enemy: identify it, or
starve it by priority (`SVC_SetThreadPriority` is already imported) if pause refuses it forever.

**Attribution correction (2026-12-09, ALLOC-45)**: the class stillness bench shows the resister
INNOCENT at rest (10 s unpaused, zero class-51 deposit); the pipeline deposit is endogenous (our own
deferred returns). The named enemy changes: it is not the thread, it is the echo of our own steps.

---

## The loader decides depth: cancel empties the arena (fronts 133-150), the bare Gezine loader leaves it held (270-376), and the storm of our protocol is measured >= 198 chunks (2026-12-09)

`ALLOC-38` · 2026-12-09 · measured

- **Four loader-project boots** (lights-only conditioning + tail 480, logs 105904-110607): entry fronts
  133-150, the mix burns **197-198 lights without front, four times**. The budget line is exhausted:
  the storm spreads along with the hunt itself (198 lights ≈ 2.7 s of additional deposit during the
  hunt).
- **Two bare Gezine loader boots** (CivSwitchLDN persist, logs 110808 and 110917): entry front 376
  (`DEEP BOOT`) and 270; the arena remains held by game state.
- **Causal reading of the differences** (code analysis, `persist/core.js`): **cancel** ≫ wait >
  visual. Our flow cancels the save-load: the session unloads, deferred returns unfold
  (ALLOC-31/14/20), the arena arrives empty. The bare loader does not cancel: the state remains held.
  The "forced wait" is boot paced by the lazyLog display frames (each awaited log waits for a frame)
  plus the `sleep(2000)` of network paths; it gives the unwind time to progress before the payload
  arrives. The log visual never touches FS: it is the pacing mechanism, nothing else.
- **Consequence**: shallow-entry and the mix storm are **the same process**, the cancel unwind in
  flight, seen at two instants. Game state at payload arrival is an engineering variable, and our
  protocol already exploits it.

**Correction (2026-12-09 evening, ALLOC-44)**: the protocol changed; the operator moved to the Gezine
save, which launches NO attempt; there is no cancel anymore. The causal reading above ("the storm =
the unwind of cancel") is historical: true for the loader-project runs measured here, false for the
current regime. The source of current deposit is reattributed in ALLOC-44.

Remaining levers toward a sweep: cut another ~2 s of exposure (batch hole/sync/parking into native
frames, the coarse drain pattern exists), or freeze, blocked on a hang whose unbounded-gates
hypothesis has just fallen: `waitForWaveGate` is sliced into `WAVE_SLICES` and worker `waveWait` has
a 5 s timeout, the cause of the hang remains open.

---

## Game-only reboot makes the entry front reliable (57-131 on four boots), and its boot after-effect is the reflux that kills the mix (2026-12-09)

`ALLOC-37` · 2026-12-09 · measured

Four game-only reboot boots, without console reboot (logs 103806/103850/103933/104023), immediate send
after cancel.

- **Entry front < 132 on 4/4** (114, 121, 131, 57; 57 is the shallowest ever measured). The
  console-reboot entry lottery (27-372+) no longer exists: the dying game takes its FS sessions and
  objects with it, the inherited arena empties.
- **But 4/4 die at the late mix**, floor-stopped at one or two lights from the floor (`0x7f980`,
  `0x7e010`, `0x7f450`, `0x7f4f0`). The boot after-effect of the young game repaints the arena during
  the ~8 s pipeline: shallow entry and big reflux are the same storm, seen at drain then at mix.
- **The clock becomes clean again**: on console reboot, the state carried the entire console session
  and no clock predicted it (ALLOC-36). On game-only reboot, the variable is the game's age; the
  U-curve of ALLOC-29 should become reproducible again.

Consequence for the next agent: the protocol to test is "game-only reboot, wait 60-120 s at the menu
(the trough), save + cancel, send"; it would target both ends at once (shallow entry AND storm over),
and that combination unlocks sweeps, hence parking doneUs (WAVE-27). The budget-chase alternative
(grow GROOM_TAIL again) fights the symptom; the trough attacks the cause.

---

## The A/B/C/D matrix refutes both clocks: depth becomes a lottery again, the wall becomes the mix budget again, and the whole chain holds without freeze (2026-12-09)

`ALLOC-36` · 2026-12-09 · measured

Eight controlled runs (logs `A/B/C/D-20261209-0955..1004`), zero console dwell, freeze disarmed, gate
disarmed:

| arm | pre-save 5 s | post-cancel 5 s | drain verdicts |
|---|---|---|---|
| A | no | no | **126 front, 132 front** |
| B | no | yes | **372 none, 372 none** |
| C | yes | no | 368 none, **324 front** |
| D | yes | yes | **27 front, 62 front** |

- **Both clocks are refuted.** That same morning, immediate send read 372×3 and the 5 s wait read
  fronts; the controlled matrix reverses both (A crosses, B is deep). Neither the wait at the game
  menu before save nor the wait after cancel predicts depth. The per-boot lottery of ALLOC-34 is
  restored; the settle story of ALLOC-35 was a coincidence (corrected in place).
- **The wall becomes the mix budget again, not frozen.** Four runs out of five with an entry front
  die at the late mix, floor-stopped at one or two lights from their need: needs 77-87+ against
  budget ~84-90 (`A1 87 without front`, `C2 77`, `D1 84`, `D2 85`, against A2 crossed at 70). Game
  reflux during the ~8 s pipeline remains the killer of good boots: exactly the "one light short"
  that the PLACE-20 audit had quantified on the trough regime.
- **A2 goes farthest without freeze, and hangs at sweep**: entry front at 132, late mix crossed at
  70, `victim=open`, 6r `back=0x1A1C0`, wave fired five times (`readback=original` x5, f=6 parked 5/5
  on retry), then the log stops at `fTry=3`, without result or cleanup. The correction matters: the
  chain survives up to the wave machinery, and **the hang is not freeze**, fourth occurrence, the
  first without pause armed. The common suspect of the four hangs is the native wave machinery
  (arming, light batch, sweep), not freeze; the victim question (ALLOC-31) remains the open failure.
- The `DEEP BOOT` exit replied cleanly 4/4 (B×2, C1, plus the 15 s run of the morning).

Consequence for the next agent: `GROOM_TAIL_PAGES` 292 -> 324 becomes the immediate decision; the +18
mix budget lights cover the 84-87 needs measured here, without touching wave floors (the constant's
comment promises it, the PLACE-20 audit calculates it, four boots have just paid for it). Depth is
played as a lottery: the operator protocol has no clock line left to hold, each boot is a ticket.

---

## Depth follows the settle of the canceled persist, not the menu: the operator's two clocks, and freeze on save flow hangs at native steps (2026-12-09)

`ALLOC-35` · 2026-12-09 · measured

Seven morning runs (logs 093009 to 094155), operator protocol revealed: each launch loads the
prepared save (persist attempt) then cancels it before sending, a variable no run had controlled,
while ALLOC-31 already measured persist as ~5x deeper.

- **Immediate send after cancel: 3/3 deep**: 372 lights, zero front (093009, 093125, 093240), arrival
  `c7=0x6` nevertheless: the arrival band falls with it.
- **~5 s wait after cancel: early fronts**: 73 lights (093543), 206 (093657), a third unlogged front
  (operator account: no hang; the relay did not capture it).
- **15 s of console menu then the same process: deep** (094155, arrival `c7=0x15`, 372 without
  front), n=1, consistent with the dwell hypothesis but not decisive.
- **The freeze hang on save flow**: the three frozen runs with a recent cancel died at a native step,
  two between `0 plan` and `wave armed` (wave arming), one at the hold `batchOpenLights`, while the
  morning frozen runs (no recent save flow) finished cleanly. No `resume-guard` line: the JS thread
  is blocked, not dead by exception; the game remained closable normally. The 0c windows read the
  game calm (`-0x120`/`-0xA0` over 6 s), so it is not a freeze during a storm.

~~Consequence for the next agent: the firing protocol gains a line, "cancel the attempt, wait ~5 s,
send"~~: refuted the same day by the controlled matrix A/B/C/D (`ALLOC-36`): immediate send (arm A)
crossed at 126/132 and the 5 s wait (arm B) read 372×2, the exact opposite of the morning. Neither
the wait before save nor the wait after cancel predicts depth: the per-boot lottery of ALLOC-34 is
restored, the settle story was a coincidence. The measured mechanism (deferred returns, ALLOC-14/20)
remains true but produces no usable clock. The hang remains an open failure: before rearming freeze
on this flow, first test the same process without freeze (the settle windows read ~0 reflux, freeze
may no longer be necessary); otherwise, diagnose arming from the log.

---

## The trough as schedule does not hold: depth at fixed timing is a per-boot lottery (61 / >=373 / >=373), and ten seconds of sustained calm remain blind (2026-12-09)

`ALLOC-34` · 2026-12-09 · measured

Three morning boots, comparable timing, same payload (gate + freeze armed).

- run `logs/20261209-085717-877Z.log`: arrival `c7=0x6`, drain crossed at **61 lights**, the
  shallowest ever measured.
- run `logs/20261209-090219-711Z.log`: arrival `c7=0xa`, **372 lights all cached**, floor `0x110700`,
  zero front.
- run `logs/20261209-092008-914Z.log`: arrival `c7=0xd`, gate v2 compliant (40/40 calm polls
  `c7=0x0`, free `0x3A15C0`), **372 lights without front**, same verdict.

All three read `free=0x3A15C0` and no poll distinguishes them. The U-curve of ALLOC-29 (two points,
two boots of the same session) confused the time trend with the per-boot lottery: at fixed timing,
the gap between boots (61 against >=373) dominates the trend. **Run 1's schedule was not a trough, it
was a lucky boot.**

What survives:

- ~~**the ARRIVAL band predicts** (3/3 this morning...)~~ Fell the same afternoon: three boots with
  arrival `c7=0x6` read 372 lights without front (logs 093009/093125/093240), the same band that had
  read 61 in the morning. A high `c7` (`>= 0x10`) remains a reliable deep signal; a low `c7` says
  nothing more. See
  [`ALLOC-35`](#depth-follows-the-settle-of-the-canceled-persist-not-the-menu-the-operators-two-clocks-and-freeze-on-save-flow-hangs-at-native-steps-2026-12-09).
- **calm, even sustained, is not a level oracle**: only the drain is.

Consequence (implemented): the gate now only avoids starting in the middle of a burst (uniform short
calm), and the pipeline exits as soon as the entry drain does not cross. A deep boot returns its
verdict in ~6 s instead of a doomed frozen wave. The lottery is played reboot after reboot; long
waiting as a substitute for reboot remains an operator experiment, not a policy.

Open hypothesis (untested, operator account of 2026-12-09): the two deep morning boots would have
been launched after a long wait on the **console** menu (home), the shallow one not. That is a clock
no run has measured (ALLOC-29 never controlled launch conditions, only the send instant), and a
mechanism exists: the fork itself carried a `stable-bcat` entry profile (background allocation
`0xE040`), and an idle console can trigger BCAT/notifications whose state survives game launch. To
test with controlled boot pairs (immediate launch vs N minutes of home menu); the 6 s verdict makes
the series affordable.

---

## c7 read in a poll is a windowed rate, not a level: gate v1 fired on a lull of a deep boot, and post-drain freeze is operationally safe (2026-12-09)

`ALLOC-33` · 2026-12-09 · measured

Log `logs/20261209-090219-711Z.log`, gate v1 (launch on a single silent poll), freeze armed.

- **The same reading, two worlds.** Arrival `c7=0xa` (mid-deep band), first poll at 0.25 s:
  `c7=0x0`, `free=0x3A15C0`, the exact reading of run 085717, whose arena emptied in 61 lights. Here
  the entry drain consumed **372 lights all `cached`** and stopped at the floor (`0x110700`)
  **without a front**: the arena was deep. `c7` counts allocation events of the window since the last
  read: `0x0` says "calm now", never "shallow". No counter reads the level; the entry free value was
  `0x3A15C0` in both runs.
- **Gate consequence**: ~~v2 requires sustained silence before firing (8 polls = 2 s; 40 polls = 10 s
  when arrival read `>= 0x9`), and the entry drain remains the only level oracle; its crossing is the
  verdict, the acquisition loop is the recourse for deep boots.~~ Run 092008 put this rule to the
  test: 40 calm polls on a deep boot, same verdict. Calm is not a level oracle, only an anti-burst;
  gate v3 simplifies and the early exit of a deep boot settles it: see
  [`ALLOC-34`](#the-trough-as-schedule-does-not-hold-depth-at-fixed-timing-is-a-per-boot-lottery-61--373--373-and-ten-seconds-of-sustained-calm-remain-blind-2026-12-09).
- **Post-drain freeze is operationally safe, measured**: pause 14/15 (one thread resists, handle
  `0x2a81b6` p59 c5, rc `0xfa01`), live window of 6 s (the living game consumed ~`0x7E0`), whole
  pipeline under freeze without hang, `resume failures=0`, cleanup recovered. STATE-33 did not
  occur; the risk of run 2 is qualified.
- **The deep-boot budget of PLACE-20 reproduced to the light**: floor-limited drain (372, `0x110700`),
  zero hold (keep 319 pages > free ~208), 31-light mix floor-stopped without front, 6r `back=0x1A1A0`,
  wave skipped cleanly, cleanup recovered.

---

## The trough gate fires immediately on c7=0x0, and without freeze the mix faces the whole reflux: 85 lights floor-stopped without a single front (2026-12-09)

`ALLOC-32` · 2026-12-09 · measured

Log `logs/20261209-085717-877Z.log`, trough gate armed (poll 250 ms, launch c7 <= 0x8), freeze
disarmed.

- **`c7=0x0` read at ARRIVAL of a shallow boot**: canonical full entry `0x3A15C0`, entry drain crossed
  at **61 lights** (front `0x5860`), the shallowest measured. ~~The c7 map extends: `0x0` -> ~61,
  `0x6-0x8` -> 71-89, `0x9-0xa` -> 188-293, `0x10+` -> 372.~~ The map holds for the ARRIVAL band
  (correlated with boot, ALLOC-29), not for an isolated poll: run 090219 read `c7=0x0` in a poll on a
  deep boot (arena ≥ 372). A polled c7 is a windowed rate, not a level, see
  [`ALLOC-33`](#c7-read-in-a-poll-is-a-windowed-rate-not-a-level-gate-v1-fired-on-a-lull-of-a-deep-boot-and-post-drain-freeze-is-operationally-safe-2026-12-09).
- **Construction is byte-exact up to the fill of P**: parking `-0xAFE0`, hole `-0xF420`, edge
  applying the deferred return (`+0xF020`, the ALLOC-14 signature), P and its 127 children exact
  (`0xFE0`), 6r returning the 26 pages in one poll (`back=0x1A1A0`).
- **The failure is the predicted reflux**: between the crossed drain and the mix, ~8 s of pipeline
  returned more chunks to the arena than it contained at entry; the mix opened **85 lights all
  `cached`** and stopped at the floor (`0x7E6C0` for `0x7E000`) without a single front. At ~10
  chunks/s (STATE-30), 8 s make ~80 chunks against the 61 emptied: the mix budget (~85 lights, all
  the slab->floor gap) fell exactly on the reflux. The PLACE-20 audit had announced it to one light.
- The pin `MISMATCH` (`0xF20` against `0x1000`) is not a defect: it is the page minus the `0xE0` of
  the 7 chunks returned in 6a.

Consequence for the next agent: on a shallow boot without freeze, the mix loses anyway against
pipeline repaint. The only lever holding the drained state through the ~8 s is post-drain freeze
(`PAUSE_GAME_THREADS = true`, `DRAIN_WINDOW_MS` window of 6 s before placement): it is the next run
of the matrix, all its prerequisites are already armed (adaptive kick, finally guard). Freeze "from
the start" remains run 3, with its STATE-33 risk.

---

## Save-load persists a deeper cache than the chat menu: persist is a poor depth lever (2026-12-08)

`ALLOC-31` · 2026-12-08 · measured

The persist trigger (loading the prepared save) sends the payload out in the middle of FS loading
work: the class-51 arena there is ~5 times deeper than at the chat menu launched quickly after boot.
The entry drain consumes 372 lights without ever crossing in persist
(`logs/20261208-181343-709Z-persist.log`, 19:14), while the same code in chat crosses at 71 lights
(`logs/20261208-182028-148Z.log`, 19:20) then goes all the way: victim=open, wave, trigger. Persist
also fails at the mix (46 lights, crossing=none) because save loading repaints the cache during the
pipeline (~3x the idle-menu rate). Replay of the three persist runs confirms the variance: the
recount is 0x3a8470 then 0x3a15c0, the chat value, so the persist depth advantage is not reproducible.

- **Consequence**: the t≈0 regime sought through persist already exists in chat, launching quickly
  after boot (71 chunks, consistent with ALLOC-29). Persist now serves only for reliable launch,
  never for drain budget. The current blocker is elsewhere: the readback=original, the victim dead at
  read time.

## A cmd 2 costs ~13.5 ms of serialized server work: the native batch changes nothing about the wall (2026-12-09)

`ALLOC-30` · 2026-12-09 · measured

The probe hold, same volume, two emitters: the JS loop opens 341 lights in ~4.2-4.5 s
(`logs/20261208-154315-529Z.log:42-46`, `logs/20261208-155014-877Z.log:18-19`), chained native frames
(`batchOpenLights`) open the same 341 lights in 4.60 s
(`logs/20261208-160243-229Z.log:18-19`). The batch path is proven live on this run by the 17:00 one
(`logs/20261208-160017-516Z.log:19`, `batch: slot 1 failed at opened=1`) and the code has no fallback
to the JS loop when the batch path succeeds. Each `cmd 2` therefore costs ~13.5 ms of serialized
server work on the session, whatever the emitter; the JS chain weighs only ~1 ms per light.

- **Explicit refutation**: the "Grooming optimization" table of `SOLVER-GUIDELINES.md` ("the same
  frames bring it to a fraction of a second") is dead for throughput. Batch keeps a single value: the
  JS thread no longer occupies the game loop during the hold.
- **Hold consequence**: speeding up no longer goes through transport. Remaining: parallelism across
  sessions (do mounts serialize on a global lock? a single experiment settles it) and another
  per-page lever.
- **Mix consequence**: the fine step (~14.5 ms = light + `sampleFree`) is also server-bounded; the
  gain of a faster mix comes from its length (boundary frozen by pause or early launch), not from its
  emitter.

---

## Cache depth is the game's lifetime: 125 chunks at immediate launch, more than 453 after five minutes (2026-12-08)

`ALLOC-29` · 2026-12-08 · measured

Two v2 probe boots with the same protocol, only the delay before launch differs.

- **Early boot** (log 20261208-153258-567Z): the payload is sent as soon as the game reaches the
  menu. The class-51 drain crosses at 125 lights. The shallowest depth ever measured on this project,
  by a factor of 3.
- **Late boot** (log 20261208-153105-821Z): five minutes of menu before sending. The drain runs 453
  lights to the floor without crossing. The deepest depth ever measured. All intermediate boots of
  the session (305 to 445+) were iterative boots, several minutes after reboot: the distribution is
  explained.
- **Budget consequence**: the drain in the early regime costs 125 x 0x1C60 (~0.9 Mo) instead of 3.2
  Mo. The wave base recovers ~2.3 Mo: about thirty sweep attempts above the freeze floor, for seven
  needed. The question "how many attempts can we pay for" (ALLOC-23) is resolved by the launch
  regime, not by budget.
- **Counter #7 of the cmd 1009 report**: 0x9 at early boot, 0x66 at late boot. It follows game state;
  it is not a direct depth count (early reads 9 for depth 125), but it is the candidate predictor for
  a probe without drain. Counters #4 (0x370 vs 0x397) and #5 (free, constant) are less correlated
  or not at all.
- The free counter is definitively blind to the problem: 0x397c30 (early) against 0x3903c0 (late),
  nearly identical, while depth tripled.

Consequence for the chain: the firing protocol becomes "reboot, launch the payload immediately". The
persist regime (direct launch at game boot) should be even shallower. The 7-second probe remains the
calibration tool, and counter #7 could one day replace it with an instant read.

> Corrected on 2026-12-09 by [`ALLOC-34`](#the-trough-as-schedule-does-not-hold-depth-at-fixed-timing-is-a-per-boot-lottery-61--373--373-and-ten-seconds-of-sustained-calm-remain-blind-2026-12-09):
> the time trend exists (the 5-minute side reads again), but the gap between boots at fixed timing
> (61 against >=373 the same morning) dominates the trend. The "trough as schedule" is not usable;
> only the entry drain measures the level.

---

## Mode 3, tag and cursor validity: the three internal rules allow no inventory skip, the two creative leads are closed (2026-12-08)

`ALLOC-28` · 2026-12-08 · sourced

Report T129 (outside repository).

- **Lead 1 closed**: mode (`+0x13`) and tag (`+0x14`) are written only at the BIRTH of a slab
  (0x20b1e8, 0x20b6ec); no path marks an existing slab. The only allocator that would set mode 3 (the
  thread heap, `FUN_00205470`) is dead code in this build (`heap_wrapper+1 = 0`, set by `strh 1` at
  init). Marking = creating, and creating is exactly the extension we would want to provoke.
- **Lead 2 closed**: the cursor is a LIFO STACK of free chunks (T129.2: creation chains chunks,
  allocation pops, free pushes and reinserts at the head). The validity test (T129.3) requires base
  <= cursor < end, aligned, bitmap bit free; a failure is a trap. The invariant (T129.4): no free
  chunk exists outside a valid cursor; an allocated-then-released slab reinserts itself and serves
  from its rebuilt stack. The "extension despite the inventory" scenario has no state in which to
  exist.
- **Consequence**: forcing class 51 extension requires consuming the entire free inventory. No
  internal rule of the build bypasses the drain. The only untested path is a direct write into the
  allocator state, an exploit primitive outside IPC.
- **New invariant for the wave (T129.11)**: if extension fails (no run >= 3 pages in the buddy), the
  allocator serves the class-51 request from classes 52..56, larger strides: the array would land
  outside the groomed hole. The hole must remain >= 3 pages when the victim opens. Our chain already
  satisfies it (~0x78000 free at that moment), but any future additional pressure must respect this
  bound.
- **H1 (open hypothesis of the report)**: releasing chunk 0 of a FULL slab that the payload owns
  reinserts the slab at the head and the next allocation serves exactly that chunk 0, page-aligned,
  without extension. The precondition (owning chunk 0 of a full slab) nevertheless requires having
  created that slab through an extension; it is a re-placement tool, not an entry door.
- Arithmetic correction (T129.12): 8 chunks per 3-page slab; ~445 free chunks require >= 56 partial
  slabs, not ~19.

Consequence for design: all static IPC doors are now either closed with proof (T128, T129, the spike
pattern) or out of reach. What remains is the lifetime/depth correlation to measure (the v2 probe in
7 s), the lottery of shallow depths (305 and 385 measured), and in the very long term a write
primitive in the FS process.

---

## The spike pattern settles it: opening a storage consumes ZERO class-51 chunks, the 0x1B20 is not an array signature (2026-12-08)

`ALLOC-27` · 2026-12-08 · measured

The v2 probe (`examples/probe-storage-drain.mjs`, log 20261208-151817-920Z).

- **The method**: empty the class-51 cache in lights (boundary measured at 305 chunks on this boot),
  hold the lights, then open ten cmd 200 storages and read the delta pattern. If a storage took
  class-51 chunks, they would come from the 7 remaining cursor chunks of the boundary slab, and each
  overrun would load a 0x3000 extension: a spike.
- **The verdict**: no spike on ten opens. The first costs 0x1A70 (the shared_ptr copy machinery, the
  exact path T128 described), the next nine cost 0x10 each. K = 0. The static reading of T128 wins,
  the reserve of ALLOC-26 (the 0x1B20 as 4 x 0x600 + 0x320 signature) is closed: the 0x1B20 of opens
  on full cache is per-open machinery, not class-51 chunks.
- **The corrected T128 wire works**: cmd 110 in 9 words, clean transport (no more 0x25A0B, the session
  survives), result 0xDCB20002 for ID 0 from the game, a permission or mount gate that static had not
  predicted, to elucidate if cmd 110 becomes useful.
- **Cache depth varies even more than thought**: 305 chunks on this boot, against 385 (14:46) and
  more than 445 (15:18). Same protocol, three worlds. The probe measures a boot's depth in ~7
  seconds, making it the probing tool for the lottery.

Consequence: the one-chunk-per-light drain remains the only known mechanism, and no storage command
will improve it. Remaining doors are manipulation of the slab list
(`llm/archives/CLASS-51-POSITION-CONTROL-RESEARCH.md`, mode 3 and cursor leads) and the lottery of
shallow depths, whose probe now gives the distribution.

---

## The IVFC construction is shared per mounted content: the multi-chunk drain by reopening does not exist (2026-12-08)

`ALLOC-26` · 2026-12-08 · sourced

Report T128 (outside repository).

- The 0x5A0 arrays are built only by the layer constructor
  (`0xdd1f0/0xdd4e0 -> 0x1c8ba0/... -> 0x1c0820/0x1bc1d0`), reached from MOUNT constructors. The
  factory returns a pair (object, refcount); cmd 110/200 handlers only copy a shared_ptr from the
  per-process cache (`FUN_0x121400`, key = owner). Reopening a storage never rebuilds the layers;
  rebuild requires the last refcount to fall (unmount) or an invalidation.
- The cmd 110 wire corrected by the same reading: 9 words (u16@+2 = 0x14), u32 ID at +0x20 IN the
  declared region, SFCI magic at +0x10, command at +0x18. From a game, ID 0 is the only one exempt
  from the owner range check (`0x7000007` deferred otherwise). The 0x25A0B rejection observed on
  console is an SDK replacement of kernel code 0xF601 (session not acknowledged), not an FS reply:
  our 8-word wire declared too short.
- Open reserve: the -0x1B20 measured per open is exactly 4x0x600 + 0x320, signature of four class-51
  chunks, incompatible with the static cmd 200 path (zero class-51 allocation on the server side). A
  measurement must settle it: open cmd 200, close, then open a distinct content mount and compare
  deltas.

Consequence: no known command consumes K class-51 chunks per open. The one-chunk-per-object drain
(domain lights) remains the only known mechanism, and position research continues through
manipulation of the slab list (mode 3, tag, cursor validity: see
`llm/archives/CLASS-51-POSITION-CONTROL-RESEARCH.md`).

---

## Content storages are a cycle, not a drain: 1 chunk per open, cap ~10 sessions, and closes return everything (2026-12-08)

`ALLOC-25` · 2026-12-08 · measured

The probe `examples/probe-storage-drain.mjs` (log 20261208-145658-768Z).

- **The control curve**: ten consecutive cmd 200 opens, flat delta -0x1B20 each, no construction
  spike. The IVFC construction (the K 0x5A0 arrays per layer, T127) was paid once, the game did it
  at boot mounting its RomFS, and our opens take a session on already-built content: one class-51
  chunk (the storage object), never the K arrays. The fork price 0x3530 vs our 0x1B20 is probably
  the cost of ITS initial construction, not a per-open advantage.
- **The cap**: the 11th raw session fails. ~10 concurrent IStorage sessions, the same rule as
  `heavyCapacity: 10 per pool` of the fork. The domain path inherits the ~10 cap per domain session
  (0x328E02), and the ~27 session process cap bounds any storage drain at ~270 chunks, below cache
  depth (~445).
- **The cycle**: closing the ten returns exactly their cost (free back to baseline +0x230
  transients). Chunks return to the class-51 cache, LIFO. Hold 10, close, reopen: the pump recycles
  the same chunks, the cache never shrinks.
- **The cmd 110 wire**: format identical to cmd 200 + argument at +0x20 and the same declared size =
  transport rejection 0x25A0B and FSP SESSION DEAD (all following sends fail). The handler reads
  beyond the transmitted region; never guess a wire, read it in the disassembled handler.

Consequence: among known objects, the cmd 2 light in a domain remains the ONLY scalable holder
(499/session, one chunk held each); the current drain is already optimal in known efficiency.
Multi-chunk hope rests entirely on the per-open construction question (next RE T127), not on another
storage command.

---

## The span class arena makes ~424 chunks and sets the wave base at ~531 Ko: you pay the arena OR the full sweep, not both (2026-12-08)

`ALLOC-23` · 2026-12-08 · measured

Two instrumented drain+mix boots (logs 14:20 and 14:26).

- **Depth**: the arena consumed before crossing ≈ 424 chunks (317 drain + 8 conditioning + 13 hold +
  86 mix at 14:26; 372 + 8 + 33 at 14:20, variance ~11 chunks per boot). Each chunk ≈ 0x1C60. The
  14:26 mix stopped ONE light short of crossing (0x816a0 against a floor at 0x80000).
- **The arithmetic closes**: entry 3.76 Mo = arena (~2.77 Mo, invariable, it is the game's state) +
  grooming (~0.46 Mo) + **base ~0.53 Mo, fixed by subtraction**. The floor only redistributes who
  consumes the arena (drain, hold, mix); the total is the total. The historical wave ran at 970 Ko
  and survives 7 attempts; freeze at 14:20 at 600 Ko after 3 (each attempt leaks ~0x10000, the
  service working floor is ~0x67000); at 531 Ko it will hold 2-3 attempts.
- **The Mo myth is dead**: charges counted during the wave read ~0x2950; the 64 dirty blocks of
  commit never touch the free counter. The block cache lives outside the counter. The actual consumer
  of the 256 keep pages was never identified (blind tuning of GROOM_TAIL).

Consequence: placement and budget are two independent dimensions. Fix placement first; the question
"how many attempts can we pay for" is settled only after seeing whether f counts (the 12:40 covered
all f with dead placement, it learned nothing about f). A reduced base does not prevent the hit, it
reduces the coverage of the f lottery.

---
## Drained class-2 pages never return to the central heap through individual closes: the +0x1AFE0 of 12:33 was the chunks, and the fork's rule is session close (2026-12-08)

`ALLOC-24` · 2026-12-08 · measured

- **The negative**: closing 3328 objects one by one (3328 CloseSession) returns ONE page (back=0x1080
  against ~0x1A000 held), and the single wake changes nothing (retested at 14:26). No class-2 page
  has ever been observed returning to the central heap in our logs.
- **The reread**: the +0x1afe0 of the 5c0 of 12:33, which I took for proof of lazy page release, is
  **3455 x 0x20 exactly**, the chunks returning to the counter. Never pages.
- **The fork's rule**: its wave releases P by "group CloseObject on the owner handle", closing the
  SESSION, one operation, server destruction of all its objects at once. Our primitives always had
  it: `openReservationGroup` opens a dedicated session and its close is `closeHandle(group.session)`.

Consequence: span-room now lives on its own session (separate burst), and 6r closes the session in
one handle. If teardown returns the pages (back≈0x1A000), the whole design closes; otherwise the
remaining option is the never-carved span-room (burst reduced to P alone, the pages above remain
central free from the start).

---
## The cheap inventory of the span class is deeper than the sustainable one: 270 spans without a single page carve, and the object cap bites before the bottom (2026-12-08)

`ALLOC-22` · 2026-12-08 · measured

Three instrumented drain boots (`probe-solver.mjs`, `drainSpanClass` loop, commits `1a0266a`..`0a5f67e`).

- **90 spans at step 6** (log 13:17): ten on the main arena, spill to a fresh arena at each cap
  `0x328e02`; the cap follows the session table, not the save (a spill starts over for ten more).
  Each open reads `cached`: delta ~0x1b20, never a page charge.
- **270 spans at entry** (log 13:40): 1.86 Mo consumed (270 × 0x1b20 + 26 arenas ≈ 0x1CDDF0), still
  `cached`, no `front`. The stop comes from the 27th `createArena` failing: ~27 fsp sessions per
  process. With ~10 storages per session, **~270 held spans is the absolute cap, reached before the
  bottom of the inventory**.
- **Two freeze modes**: the loop that crosses its floor (drain 89, counter ~0x67000, log 13:24) and
  the pipeline armed on a heap drained by half (freeze just after `wave armed`, log 13:40). The plan
  recalculates properly after the drain (`pages=467` against 929 healthy), the arm passes; it is the
  service that gives up.

Consequence for the next agent: the page-level carve of a span cannot be forced by draining. The
cheap inventory (~half of free heap) exceeds the sustainable one, and the object cap bites first. Do
not retry a drain to produce a `front`. The nature of the inventory (recycled blocks vs large free
extent of the class) remains open, but both readings condemn the drain equally.

---

| ID | Date | Status | Fact |
|---|---|---|---|
| ALLOC-21 | 2026-12-09 | read | No command holds a class-42 chunk: `OpenFile` holds 0x28/0x40/0x138, the probe's six-open fill is inert on f |
| ALLOC-20 | 2026-12-08 | read, corrected by ALLOC-68 | The slab page is released synchronously and the block is reinserted at the head of its exact bin (no "buddy parking": used=5 unchains and pins, cf. ALLOC-68/T118) |
| ALLOC-19 | 2026-12-07 | read | The overflowing buffer remains class 42: the `0x353` path copy is another allocation, class 43 |
| ALLOC-18 | 2026-12-07 | measured | Carve does not make state read safe: the `0x4000` cache block starts one page before the pool |
| ALLOC-17 | 2026-12-07 | measured | No `svcQueryProcessMemory` wrapper in main text, SDK or FS module: the `#0x76` oracle route is closed |
| ALLOC-16 | 2026-12-07 | measured | The retained endpoint reads the heap, not the module image: class state stays out of reach |
| ALLOC-15 | 2026-12-06 | measured | Class 51 saturation carves fine, but `c5` does not see it: global pool, 4 arrays/storage, 18/19 transition time-based |
| ALLOC-14 | 2026-12-06 | unqualified | Page return arrives at the next allocation, and fsp-srv caps at ~18 entries |
| ALLOC-13 | 2026-12-05 | read | Switch 2 FS module analyzed: allocator, counters and placement formula |
| ALLOC-12 | 2026-12-05 | measured | `cmd 400` returns a class-2 object: the N=1 brick exists on our build |
| ALLOC-11 | 2026-12-05 | measured | The class-2 page is released in a single IPC, and the owner costs 0x1c0 |
| ALLOC-10 | 2026-12-04 | unqualified | Block cost follows the number of calls, not the bytes |
| ALLOC-09 | 2026-12-03 | measured | Counter 3 is quantized to 0x4000 and the group of 59 never carves a slab |
| ALLOC-08 | 2026-12-03 | measured | fsp-srv is not single-threaded, and the shape gate becomes the mechanism |
| ALLOC-07 | 2026-12-03 | measured | The cost of a content storage is reversible, and the array is lazy |
| ALLOC-06 | 2026-12-03 | unqualified | The N sweep: linear up to 30 blocks, cap at 35 |
| ALLOC-05 | 2026-12-03 | measured | The cap is per storage, and exhausting the pool grows it for good |
| ALLOC-04 | 2026-12-02 | measured | The L3.2 drain hits the cap of 9 concurrent storages |
| ALLOC-03 | 2026-12-01 (date inferred from neighbors) | measured | Size classes are known, and the pin does not go through a class |
| ALLOC-02 | 2026-12-01 | measured | The real shape of the cache entry |
| ALLOC-01 | ? | read | Command 1200 follows the domain dispatcher per session |

---
## No command holds a class-42 chunk: OpenFile holds 0x28/0x40/0x138, the probe's six-open fill is inert on f (2026-12-09)

`ALLOC-21` · 2026-12-09 · read

`OpenFile` chain (cmd 8) read in the decompiled S2 23.0.1 module (RE note T124; slot `+0x58` of vtable
`0x2B1E30`, impl `FUN_0x1045b0`). T124 also corrects the base vtable of T120: `0x2AD9E8`, not
`0x2AD8E8` (offset 0x100).

- **The IFile session stores no path.** Open holds exactly three objects until close: session `0x28`
  (class 3), driver `0x40` (class 4) and `SaveDataFileImpl` `0x138` (class 20). The normalized path is
  freed on return (`0x104850`), and mode (1/2/3) changes none of these sizes. `OpenDirectory` (cmd 9)
  follows the same shape (`0x20`/`0x40`/`0x70`), zero class 42.
- **The probe's six-open fill does not touch class 42, even transiently.** The `fill` paths are ~0x10
  bytes: normalizer `FUN_0006a730` sizes its buffer from path length (class 2/3), and the `0x301`
  scratch of `FUN_0006be40` exists only on the `\..\\` pattern. The `probe-solver.mjs` comment saying
  the opens "occupy the chunks still free" is refuted; the one saying "the fills are transient" was
  optimistic: they are inert on f. The f=5 reading of `WAVE-25` was therefore never contradicted by
  the fill.
- **Consequence for the next agent: the class-42 holder does not exist on the IPC side.** With `T115`
  (no construction command allocates persistent class 42) and T124 (open/openDirectory neither), all
  known class-42 sites in the module are transient: scratch `0x301` and normalized `0x310`, freed
  before return. A "held" class-42 chunk can come only from a request still in flight. Absorbing f
  outside the wave therefore has no IPC brick; the upstream path of `ALLOC-20` remains (class-2
  synchronizer + extent pressure) or the multi-boot lottery. Do not retry a fill through held opens.
- **Console falsification signature**: six held opens must read `c5 ≈ −0x9C0` (three objects per open,
  no chunk 42); `−0x1CE0` would say a 0x330 path is held and would invalidate T124.

## The slab page is released synchronously and parked in the buddy: used=5 unchains and pins, the class never keeps 5 free chunks (2026-12-08), title corrected by ALLOC-68

`ALLOC-20` · 2026-12-08 · read, **the "parking" is refuted by ALLOC-68** (T118 fact 6): the block
merged with a following neighbor under 0x100 pages is indeed reinserted at the head of its bin. The
only four returns without relink are neighbors `≥ 0x100` pages, absorbed into the bin `≥ 256`. The
returned page is therefore in the bins at the next allocation, not parked.

Lifecycle of a class-42 slab read in the decompiled S2 23.0.1 module (RE note T114, chain
`FUN_0x20ba20` → `FUN_0x207d10` → `FUN_0x209c50`; artifacts at the agent, 6 Mio pool at
`module+0xad9000`, class-42 list head at `module+0xad99c8`).

- **Release is synchronous**: `FUN_0x20ba20` decrements `used`; at zero, the slab is unchained and
  the page returned in the same call. The "deferred return at the next allocation" measured in
  `ALLOC-14` is therefore a **bin visibility** artifact, not a timer: when only the *following*
  neighbor of the returned block is free and is under 0x100 pages, `FUN_0x209c50` merges upward and
  reinserts the merged block at the head of its bin (`0x209c50` → `0x20a940` → `0x20aad8` →
  `0x20ab2c`, T118 fact 6). No "parking" outside bins for this case.
- **used=5 → unchaining**: the cursor of a new slab serves chunks 0→4 in increasing order; once the
  5th chunk is taken, the slab unchains, its page remains committed and **unallocatable**. That is
  the only path to f=0: fill, never release.
- **A linked slab cannot carry 5 free chunks** (`used=0` ⇒ release): the "head slab f=5" of `WAVE-25`
  actually reads as 5 free chunks spread over at least two partial slabs. The count arithmetic holds
  (4 guards + 1 pad served without carve, 6th request carves); the geography is sparser than the
  model.
- **Our own multi-page carves do not consume a freed 1p page**: the content storage array (0x5A0)
  falls in class 51 (3 pages), the 0x358 path copy in class 43 (3 pages, `ALLOC-19`); the 0x4000
  cache lives in region A, outside the class pool.
Consequence for the next agent: the target wave (guards on P0-P3, trigger at P4) requires the
class-42 list to be empty **before** the guards, that is 5 chunks held in addition to the wave,
outside the 5-worker budget (`WAVE-19`). No persistent holder identified, neither in the vendored
fork nor in the module; the upstream construction remains (class-2 synchronizer + extent pressure,
gate `0xCC0`) or the assumed multi-boot lottery.

## The overflowing buffer remains class 42: the 0x353 path copy is another allocation, class 43 (2026-12-07)

`ALLOC-19` · 2026-12-07 · read

Blocker lifted from the [solver plan](../HEAP-SOLVER-PLAN.md). The plan said the trigger at
`aim = 0x340` fell into class 43 because its path is `0x353` bytes. That is true of the **path
copy**, false of the **overflowing buffer**: both allocations coexist in the same request and have
neither the same size nor the same class.

**The table, reread from the flattened image** (`fsp_srv_flat.bin`, load base `0x4fb42000000`). Size
to class: `B[0x269a14 + ceil(size/16)]`, 171 entries, classes 0 to 56. Pages per slab and stride: a
4-byte record per class, `u16` pages at `0x269ad4 + 4c`, `u16` stride at `0x269ad6 + 4c`. Chunks per
slab = `pages << 12 / stride`.

| class | stride | pages/slab | chunks/slab |
|---:|---:|---:|---:|
| 41 | `0x300` | 3 | 16 |
| 42 | `0x330` | 1 | 5 |
| 43 | `0x360` | 3 | 14 |
| 44 | `0x380` | 2 | 9 |
| 51 | `0x600` | 3 | 8 |

**The three buffers of a path request, in allocation order.**

1. `FUN_0006a730` @`0x6a730` sizes the path copy from the declared length:
   `uVar3 = (param_1[3] + delta + 7) & ~7`, with `delta` in `{0, 1, 2}` depending on flags. At
   `0x353` this gives `0x358`, so **class 43**: 3-page slab, 14 chunks.
2. `FUN_0006be40` @`0x6bf0c`, branch for pattern `/..\\`, requests a **constant**
   `FUN_000694c0(0x301)`, so **class 42**: 1 page, 5 chunks. It is the one that overflows: the loop
   writes `pcVar7[uVar10]` up to the NUL without a bound, then sets `pcVar7[uVar10] = 0`.
3. Buffer destination `param_1` of `FUN_0006be40` is bounded by `param_4` before each write, so it
   does not overflow.

It is buffer 2 that the aim measures, and the production model always said so:
[`../../src/core/config.mjs`](../../src/core/config.mjs) comments the 0x301 scratch as class 42 and
the two measured rules (`0x2340`, `0x1340`) reproduce it.

**Why the measured geometry still holds.** Both allocations are in the same heap, but a class-43 slab
is 3 pages, and a 3-page request goes through order 2 of the buddy, i.e. a 4-page block. A run of 1
to 3 pages therefore cannot serve the path copy: it takes another free block, and `p = 0` in
`d = (N - p) * 0x1000 + k * 0x600 - c * 0x330`. At `N = 4` it can take the bottom of the run and
leave a page just under the array, which gives `c = 0` and `d = 0x1000`: a short miss. The floor
survives both cases, because the array of a larger run can never be less than
`0x1000 - 4 * 0x330 = 0x340` from the chunk.

**The premise, pushed to the end, refutes itself.** If the overflowing buffer really were class 43,
its slab would cover 3 pages and 14 chunks; the shortest possible shot would be
`0x3000 - 13 * 0x360 = 0x420` with 13 chunks held, i.e. 7 guards, outside the 12-worker pool, and
the calibrated wave that hits at 85% would never hit. The fork observation (`0x359` in class 42)
does not distinguish the two readings: a constant `0x301` scratch falls in class 42 there in the
same way, so it does not prove a different table.

**Useful margin at the floor.** With `delta = 2`, the copy stays in class 43 up to `aim = 0x34B` and
switches to class 44 (`0x380`, 2 pages) at `0x34C`: the floor therefore has 11 bytes of margin above
it.

**What remains open.** The `dip=0x1050` of the placement probe (`logs/20261206-130626-064Z.log`) is
not explained by this reading: neither `0x330` nor `0x360` divides it, and `c5` counts chunk strides,
not slab carves. It therefore does not prove the trigger class. Measurement that settles it: four
separate waves on the same boot (guards only, trigger only, reader only, empty), each with two
`cmd 1009` reads, to obtain the stride each role adds.

**For the next agent.** Keep `aim = 0x340`, guards in class 42 and the `N = 1` construction: phase 1
of the plan can resume without re-deriving the table. A `-0x360` in the window would signal the path
copy live at shot time; that does not change the floor, only `p` in the model.

Repro: on `analyzed FS module (outside repository)`, read `B[0x269a14+((s+0xf)>>4)]`,
`struct.unpack_from("<H", B, 0x269ad6+c*4)` and `struct.unpack_from("<H", B, 0x269ad4+c*4)`; the body
of `FUN_0006a730`, of `FUN_0006be40` and site `0x6bf0c` are in `the Ghidra export of the FS module`.

## Carve does not make state read safe: the 0x4000 cache block starts one page before the pool (2026-12-07)

`ALLOC-18` · 2026-12-07 · measured

The "carve then read" test was run on console. The opens pass, the state read kills the FS server.

- **Run** `logs/20261207-131704-586Z.log`: `Carved 12 storage(s) on 3 session(s)` then `Reading the
  class-pool state at 0x5e220d5000+0xa40 through the retained endpoint.` and nothing more. The carve
  itself is healthy (12 `cmd 200` on 3 sessions); the read is what kills.
- **Measured fact**: after 12 class-51 opens, reading state at `pool.start` still kills FS. The
  hypothesis "the new 3-page slab falls just after the state and maps the block" is refuted.
- **Mechanism hypothesis (not measured)**: the endpoint is a storage cache of `0x4000` blocks.
  `pool.start` is `moduleBase + 0xad9000`, i.e. `...d5000` on this boot; the cache block containing
  it starts at `...d4000`, **one page before the heap**, in the `.bss` gap that the expHeap never
  touches. No carve after the state can commit that page. The same arithmetic explains the three
  deaths on 2026-12-07 at `pool+0xA10`: `...d5A10` is in block `...d4000`.
- **Same family as two already-written NativeLoader facts**: `llm/findings/fs-process-map.md` notes
  that the derived seed `rootVptr -> SDK page` landed in an unmapped hole and faulted the server
  (runs 3-4), and that the domain table is not readable beyond one page (boot 4, run 34). The rule
  was already "prove the mapping, bound the read to one proven page". Carve violated it with a
  `0x4000` block whose aligned start falls before the pool. `llm/findings/vehicle-kaihen.md` already
  warned that the endpoint reads `0x4000` chunks; it failed to connect that warning to an address not
  aligned on `0x4000`.
- **Code.** `src/native/`, `examples/probe-fs-bss.mjs`, `examples/probe-fs-bss-carve.mjs` and
  `tools/test-native-probe.mjs` were deleted on 2026-12-07. The state parser lives in
  `CivSwitchNativeLoader/src/core/helpers/fs-allocator-state.mjs`.
- **Consequence**: do not relaunch the state read through the endpoint, nor the carve that precedes
  it. The `IStorage` primitive with a `0x4000` block cannot read an address whose aligned `0x4000`
  bytes include an uncommitted page. The state dump belongs to the **NRO** path (`proofNro` + `#0x76`),
  not the game payload; otherwise another primitive is needed (game-side mapping, `dmnt`, or a
  `0x1000` cache block if the FS accepts it), not another grooming.

## No svcQueryProcessMemory wrapper in the main text, the SDK or the FS module (2026-12-07)

`ALLOC-17` · 2026-12-07 · measured

The `.bss` probe scanned the whole main text of Civ7 and found neither wrapper nor instruction:

- **Run** `logs/20261207-130928-657Z.log`: `Scanning main text at 0x7b50406000 for 0x3471000 bytes`,
  then `Found 0 exact svcQueryProcessMemory wrapper(s) in the main region and no svc #0x76
  instruction`. No endpoint read, `Executed successfully`: the FS server did not move.
- **SDK**: the NativeLoader scan
  (`CivSwitchNativeLoader/llm/payload/scan-main-query-process-memory-stub.mjs`) had already returned
  zero on the `0x602000` bytes of SDK text.
- **FS module**: `fsp_srv_flat.bin` contains **no** occurrence of the `svc #0x76` encoding
  (`c10e00d4`) or the exact wrapper signature (local scan of 2026-12-07).
- **Already known on the NativeLoader side**: `llm/ROADMAP.md` (lines 773-778) notes: "Closed lead:
  the search for `svcQueryProcessMemory` is closed for Civ7 SDK text (`0x602000` B) and main text
  (`0x3471000` B): no `svc #0x76` or exact wrapper appears there". Lines 1065-1067 add that the local
  Application NPDM has bit `0x76` **clear**, that the RO has it, and that `proofNro` runs in the
  game. The CivSwitchFS scan therefore confirms an already-recorded fact; it was not a new lead.

**Code.** `src/native/` and `examples/probe-fs-bss.mjs` were deleted on 2026-12-07. The pure state
parser now lives in `CivSwitchNativeLoader/src/core/helpers/fs-allocator-state.mjs`, with
`fs-allocator.mjs`; it takes a `read` callback and no longer depends on the oracle.

**Consequence.** The `svcQueryProcessMemory` route through a wrapper is closed on 23.0.1, at two
levels: no wrapper in the game, and the Application NPDM does not have the bit. The path intended
by NativeLoader is the **NRO** (`proofNro`), not the game payload. Do not rerun this scan (it costs
~20 s and cannot find anything) and do not port `#0x76` into CivSwitchFS. The probe stops cleanly
before any read, so its failure costs no reboot.

## The retained endpoint reads the heap, not the module image: class state stays out of reach (2026-12-07)

`ALLOC-16` · 2026-12-07 · measured

Three console runs killed on the same attempt: reading the class allocator state in the module
`.bss`, through the retained memory endpoint. Logs `20261207-103152-540Z`, `-110418-936Z` and
`-110346-233Z`. Each time the abort is in the FS process, V8 sees nothing.

- **Class state is at image offset `0xad9000`**, not at `DAT_011e13b0` (T109, S2 fact:
  `FUN_002052e0(&DAT_002ba130, 0xad9000, 0x600000, 0)`, slab lists at `state+0x878+class*8`).
  `DAT_011e13b0` is the region B manager of 26 Mio (`FUN_00183a40`, `0x1a00000`/`0x1000`). My first
  attempt read that one: 7.4 Mio off.
- **The vtable anchor is good, provided it is rounded to the page.** `rootVptr` ends in `0x420` on
  **two different boots** (`0x65b34b1420`, `0x47a0cb1420`), while the flat binary places the root
  vtable at `0x2b5400` (ends in `0x400`). So `moduleBase = floor((rootVptr − 0x2b5400)/0x1000) ×
  0x1000`. On boot `0x47a…` the three corroborations line up: `array − poolStart = 0x292000`
  (page-aligned, as chunk 0 requires), `object` in the pool, `manager` at `base+0x10DD0E8`, which is
  `0x40E8` after the end of pool `+0x10D9000`.
- **Measured rule: the retained endpoint reads the heap, not the module image.** The same runs read
  the class-51 slab (heap) about ten times without weakening, then die on the first `.bss` read:
  `base+0x11e1DC0` with the wrong base, then `base+0xad9A10` with the right one, on two different
  bases. The NSO declares `.bss = 0xf44808` and the address falls in that span: either the real span
  is not the header one, or the module mapping is not readable through this path. A shape guard does
  not prove the mapping, and a bracket derived from the same unverified offsets guards nothing.
- **`SVC #0x76 QueryProcessMemory` is the missing oracle**, but it requires the native stubs of
  CivSwitchNativeLoader (`llm/payload/probe-fs-process-memory-map.mjs`), not this payload. Until we
  have it, no image address can be read without risking the server.
- **Practical consequence**: do not retry a `.bss` read through the endpoint.
  `examples/heap-oracle.mjs` keeps `READ_ALLOCATOR_STATE = false` and settles for the `map` line
  (rootVptr, low 12 bits, heap anchor), which reads nothing; `probeStateHead` remains in
  `src/core/helpers/fs-allocator.mjs`, documented as unusable.
- **What the probe really measures**: the two `cmd 200` of an op/diff harness do not touch the
  watched slab (free-list `1>6>7>5>4>3>2` unchanged before, during and after), so the class-51
  free-list head is elsewhere. Measured three times.

## Class 51 saturation carves fine, but `c5` does not see it: global pool, 4 arrays/storage, 18/19 transition is time-based (2026-12-06, RE T109)

`ALLOC-15` · 2026-12-06 · measured

Three T1 runs, from smallest to largest:

- `logs/20261206-164941-682Z.log`: 6 roots, 4 `cmd 2` + 35 `cmd 200` kept, 7 primers, 15 targets.
  `front=0`, 15/15 `delta=0x1A40 cached`, 57 heavy objects live.
- `logs/20261206-165117-784Z.log`: 10 roots, 45 targets. `front=0`, 45/45 `cached`: 18×`0x1A40`,
  1×`0x1AE0`, 26×`0x1B20`, 87 heavy objects live.
- `logs/20261206-165215-558Z.log`: 14 roots, 90 targets. `front=0`, 90/90 `cached`: same pattern,
  18×`0x1A40`, 1×`0x1AE0`, 71×`0x1B20`, 132 heavy objects live.

But RE of the FS module (report T109, `RE note T109`, claims T109.1-T109.8) settles it: **counter
`c5` cannot see a slab carve**, and the targets were probably already forcing slabs.

- **Class 51 confirmed**: `0x269a14[0x5A] = 51`, stride `0x600`, 3 pages/slab, 8 chunks.
  `FUN_0x1bc1d0 (~AllocCacheArray)` and `FUN_0x1c0820 (~BuildStorageLayers)`. A `cmd 200` allocates
  **four arrays** (one per layer, 5 layers), not one.
- **Global pool**: a single 6 Mio expHeap at `0xad9000`; free-list per class global, not per domain
  or session. The 14 roots draw from the same bin.
- **`c5` is a chunk counter, not a slab counter**: `FUN_0x115190 (~AccountedNew)` subtracts
  `FUN_0x2051a0 (~ChunkCost)` from the page of the pointer; the buddy carve
  (`FUN_0x20afc0 (~ClassAlloc)` → `FUN_0x208980`) does not touch `c5`. A new slab adds nothing to
  `c5`: `front`/`cached` is a **false negative**. The 132 targets force ≥62 slabs (186 pages), so
  saturation was probably already working.
- **The 18/19 transition is time-based**: +645/+643 ms after the start of T1, +443/+442 ms after the
  first normalization, independent of per-target cadence (7.20/6.89/6.54 ms); the 6/15 run stops at
  +540 ms and does not see it (negative control). The jump is a composition of small chunks
  (`0x240/0x2E0/0x320/0x330`), not a page.
- **The production candidate is page-backed because its layer 0 array is at chunk 0 of its slab**
  (`k=0`), not because the pool would be separate. Neither the domain wrapper nor the session
  changes the allocator.
- **Next test**: a `0x1670` readback (4 guards) after saturation + 1-2 targets must alias if `k=0`.
  Otherwise, the question is `m=1` (the target span above P), not saturation. Confirm H1 (time-based
  mode) with a 200 ms sleep before the loop or a 4+10/4+70 pre-phase; the post-flip cost is
  `0x1B20/0x1B30`.

## Page return arrives at the next allocation, and fsp-srv caps at ~18 entries (2026-12-06)

`ALLOC-14` · 2026-12-06 · unqualified: the "at the next allocation" return timing is a bin visibility
artifact (ALLOC-20: reinsertion at the head of the exact bin) and the complete return is measured at
+2 ms after close (ALLOC-61); the ~18-entry cap remains valid

Two service measurements that change how to build a wave.

- **Measured, reproducible after reboot**: closing 1953 class-2 objects returns `0x20`, not a page.
  The next allocation returns `0xF000` at once (the fifteen pages of the hole). Same thing at the
  synchronizer: opening 255 objects returns `+0x5E940`. The return moment is therefore not close but
  the next allocation, and it hesitates between the two (`3b`/`3c`: sometimes `−0x20` then
  `+0xF020`, sometimes `−0x3C60` then `+0x12C60`, same total `0xF000`). Consequence: a release
  placed too early in a wave sees its pages go anywhere.
- **Measured consequence on page P**: filling the 127 free slots around the permanent one costs
  exactly `0xFE0` **only** if a class-2 allocation took place just before to purge returns. Without
  it, the 127 children carve a new page (`0x1000`).
- **Measured**: the service refuses the 19th entry, and sessions and domain objects share the same
  table. Ten `cmd 200` targets plus eight `cmd 2` already open make 18; the next replies `0x328E02`
  (`transport=0`). `ConvertToDomain` failed the same way at the 19th session. It is not a byte
  limit: mixing objects of `0x1C34` and `0x20` gives the same total. The fork pluralizes its
  `targetRoots` for this reason.
- **Measured**: `cmd 2` on a domain root costs `0x1C34` (the fork measures `0x1DA0`), provided the
  two-level shape is sent (domain object in the header, internal CMIF). A flat packet replies
  `0x2` or `0xc8`.
- **Measurement trap**: the cost of an isolated `cmd 200` reads `−0x114`, because the allocation
  triggers return of pending pages. A per-object cost is measured only on a group, after settling.

## Switch 2 FS module analyzed: allocator, counters and placement formula (2026-12-05)

`ALLOC-13` · 2026-12-05 · read, **corrected by ALLOC-68**: page selection is not a buddy of
power-of-two orders ("smallest adequate order", T116) but a best-fit over exact-page bins 1..255,
LIFO head, bottom split (T118); the rest of the map (classes, counters, slabs) remains valid

Consolidated state, intended for session resumption. Detailed, reproducible report: `RE note T74`;
claims `T74.1` to `T74.30` in the RE notes index. Readable, pedagogical version, with the layer
diagram and step-by-step derivation: [`S2-FS-ALLOCATOR.md`](../S2-FS-ALLOCATOR.md).

**Artifact**: `analyzed FS module (outside repository)`, fsp-srv S2 23.0.1 module extracted by memory read
(relocations applied, **load base `0x4fb42000000`**), 2,855,168 bytes, plus the Ghidra export
(5,917 functions) and `fsp_srv_flat.bin` (flattened image). Identity verified by content:
`fsp-srv`/`fsp-pr`/`fsp-ldr` registration, CMIF tokens, S1 dispatch idiom
(`0x8000c00000000060`), S2 save strings. The NPDM is absent (module only).

### Allocation architecture (read in the S2 code, no more "S1 proxy")

Three layers: accounting wrapper `FUN_00115190` → class/slab allocator (`FUN_0020afc0` allocates,
`FUN_0020ba20` releases, `FUN_0020b500` multi-chunks) → page buddy
(`FUN_00208980`/`FUN_00209360`).

- **Class tables**: sizes @ `0x269ad6` (u16), pages per slab @ `0x269ad4`, and size→class @
  `0x269a14` (one byte per 16 requested bytes). **57 classes** from `0x10` to `0xaa0`. The three
  useful classes: **`0xd0` → 3 pages / 59 chunks**, **`0x330` → 1 page / 5 chunks**,
  **`0x600` → 3 pages / 8 chunks**.
- **Slab geometry**: `count = pages << 12 / size`. A new slab chains its free chunks from bottom
  to top and cursor `+0x28` serves them in order → **consecutive allocations = consecutive chunks**.
- **Release**: `FUN_0020ba20` clears the bitmap bit then **pushes the chunk to the head of the
  cursor** → **LIFO** free-list for recycled chunks (the S1 of T66.3 said "pops the lowest":
  divergence). An emptied slab is unchained and its pages returned (`FUN_00207d10`).
- **Buddy** (`FUN_00209180` + `FUN_00208980`): bitmap of free orders at `+0x858`, lists per order
  at `+0x58 + order*8`. Selection = **smallest adequate order**, then **list head (LIFO)**; for
  large orders, lowest address. Split: **allocation takes the bottom of the block** and the free
  residue is placed **above** (`base + requested_pages`). A 3-page request goes through order 2
  (4 pages) and gives 3 + 1. **[Corrected by ALLOC-68 (T118): the bins are exact pages 1..255, not
  power-of-two orders. A 3-page request takes the 3-page bin if it exists, and the residue of a
  split is reinserted at the head of the exact bin; the "order 2" model above is obsolete.]**
- **Allocator state** (0xa40 bytes at the head of the region, `FUN_00208570`): `+0x00` page count,
  `+0x08` meta/page (8 B), `+0x10` class/page (1 B), `+0x878` slab list heads per class. Slab:
  `+0x10` used, `+0x12` class, `+0x14` counter, `+0x18` base, `+0x20` count, `+0x28` cursor,
  `+0x30` bitmap.
- **Process memory**: region pool of **72 Mio** (`FUN_00215300`, grows by system call, **best-fit +
  split** allocator `FUN_00215620`). **Region A = 32 Mio, `0x4000` pages** = **buffer manager**
  budget. **Region B = 26 Mio, `0x1000` pages** = **class allocator** region (`FUN_00208570` splits
  into `param_3 >> 0xc`), hence that of the `0x330`/`0x600`/`0xd0` slabs, i.e. of the copy buffer
  and the array. Plus `"expHeap"` 6 Mio @`0xad9000` (object `0x10d9008`) and static heap 8.06 Mio
  @`0x2bb000` (backing for `"bufferPool"`, heap `0x2ba160`).
- **Concurrency**: `FUN_001aeca0` creates `nn.fs.WorkerThreadPool` with **12 workers** (0x228 B
  each, 0x8000 stack taken from a 0x60000 buffer), against 5 on S1 (T67.1). The "single-threaded
  contradiction" of the placement model is closed.

### The payload counters have a name (cmd 1009 resolved)

**cmd 1009 = `GetAndClearMemoryReportInfo`**, returning `nn::fs::MemoryReportInfo` (documented by
libnx `fsGetAndClearMemoryReportInfo` and by SwitchBrew). Counters are **reset to zero at each
read**: each value is the peak *since the previous call*, hence the payload's double read.

| payload counter | field | pool |
|---|---|---|
| `c3` (`state`) | `buffer_manager_peak_free_size` | buffer manager, region A (page 0x4000) |
| `c4` | `buffer_manager_retried_count` | same |
| `c5` | `exp_heap_peak_free_size` | `"expHeap"` 6 Mio @`0xad9000` |
| `counter[0]` | `pooled_buffer_peak_free_size` | pooled buffer (0x16ec000) |
| `counter[6]` | `buffer_pool_peak_free_size` | `"bufferPool"` on the 8.06 Mio |
| `c9` | `buffer_manager_peak_total_allocatable_size` | buffer manager: `0x1f48000` = 2002 pages of 0x4000 |

The buffer manager is an object with page-budget accounting, vtable `0x2a8178`: granularity `+0x08`,
base `+0x18`, free `+0x30`, tracked total `+0xa0`, free floors `+0xb8`/`+0xc0`, counter `+0xc8`,
lock `+0xd0`. `FUN_001847c0` registers a range by rounding the size to `ceil(size/granularity)`
then **to a power of two**; `FUN_00184f10` is clear (`+0xc8=0`, `+0xb8=+0x30`, `+0xc0=+0xa0+0x30`);
getters `0x184d90`/`0x184e10`/`0x184e90`.

**Reading consequence**: `c3` is not a carved-page counter but a **free peak** (pressure). Low peak
= buffer manager under pressure = alias wins; high peak = no pressure = alias holds nothing. The
empirical correlation of the placement model (`0x4000`-`0x40000` aliased, `0xb8000` did not)
becomes causal.

### The result that unlocks placement

Class `0x330` is that of **path/name buffers**: `0x310` for rename (`FUN_000060c0`, which resolves
two paths) and for the directory input buffer, `0x301` for the standard request path buffer. **The
copy buffer therefore shares its slabs with every path buffer in flight**: that is the race
mechanism, and the explanation for the weight of the W10 rename pair.

Combining the model arithmetic (buffer = 5th chunk of a one-page `0x330` slab, offset `0xCC0`;
`0x600` array at chunk 0 of its slab) with buddy policy (allocation from the bottom), we get:

```
d = N * 0x1000 - 0xCC0        N = number of 0x330 class slabs live
                              before allocation of the 0x600 array
```

- `N = 3` → **`0x2340`**, exactly the calibrated value from the corpus
- `N = 2` → **`0x1340`**, within payload reach (`< 0x2800`) and never tried
- `N = 4` → `0x3340`, out of reach

**Two retrospective explanations**: (a) the guard-count arm of 2026-12-03 aimed at `0x2670` =
`0x2340 + 0x330`, an offset of one **chunk**, while `d` moves by **pages**, so no aim of that type
could touch; (b) a variable `N` from one boot to the next explains the ~85% cap (the boots where
`N = 3`).

**Manipulation lever**: a rename consumes one `0x330` chunk (5 per slab), so the number of
renames/paths in flight drives `N`, hence `d`. Incremental filling and LIFO release make the
control calculable rather than empirical.

### What is not statically resolvable

- **No dispatch table** in the module: four negative scans (absolute pointers, relative i32 offsets
  in `.text`/`.rodata`/`.data`, `{id, handler}` tables, byte table). FS dispatch is entirely by
  **interface vtable** (T4.4/T7.7), hence the absence of direct callers on all methods. Do not
  retry these scans.
- Still open, out of scope: U2 (close/invalidate semantics, `IStorage` OperateRange) and U3 (layout
  of cache entry metadata, `saveDataIxrDb` init lines 324381-324557).

### Where to start next session

1. **Validate the formula on console**: open/close renames to count `0x330` slabs, and verify that
   the aim switches between `0x2340` (N=3) and `0x1340` (N=2). That is the only thing separating
   derivation from a tool.
2. **Payload**: `MARKER_OFFSET_SCHEDULE = [0x2340, 0x1340]` (empty today, so only one aim tried);
   then a pre-flight gate that refuses to arm a wave when the predicted `d` matches no available
   aim.
3. **Pressure gate**: `c3` (buffer manager) and `c5` (expHeap) are readable at each attempt; a high
   free peak means the race is lost in advance, stop and ask for a hard reboot instead of burning
   ten attempts.

## `cmd 400` returns a class-2 object: the N=1 brick exists on our build (2026-12-05)

`ALLOC-12` · 2026-12-05 · measured

`logs/20261205-221806-251Z.log`, payload `examples/probe-object-class.mjs`, no failure,
`Executed successfully`. Goal: verify whether the command the so1anum fork uses for its one-page
reservation exists here.

- **Measured**: `cmd 400` replies in both forms. In raw CMIF (`tag1=16`) it returns `sfco=0` and
  **one handle**; as a domain command after `ConvertToDomain` it returns `sfco=0`, `objects=1`, ID
  `0xC7`. It is indeed a persistent object, backed by a handle or by a domain entry.
- **Measured**: the per-object cost is **`0x20`** exactly, on two linear samples (8 objects →
  `0x100`, 16 → `0x200`, 32.00 bytes each). The read control is at zero delta, so the measurement
  is not polluted by the read itself. `0x20` = class 2 in our table (`FS-S2-ALLOCATOR-REPORT.md`
  §2.1), so **1 page/slab, 128 chunks**: 128 objects make exactly `0x1000`. That is the fork's
  geometry, confirmed.
- **Measured**: 384 objects coexist without failure, spread over 8 domain sessions with 48 objects
  each, in 6.2 s **counters included**. The drain therefore cannot hit a domain table limit at 48.
- **Refuted**: `c3` **does not see** the class-2 carve. 384 objects = 3 pages of chunks allocated
  and `c3` did not move once. Carve detection through `c3` in
  [`examples/probe-freelist.js`](../../examples/probe-freelist.js) therefore does not generalize to
  this class; chunks per page comes from the table read in the binary, not from a counter
  measurement.
- **Corrected (probe defect, not build)**: the first version measured release after closing the
  drain sessions, against a baseline taken with them open. The observed `-0xE00` was therefore the
  release of 8 sessions, **448 bytes per session**, not a leak. The probe now measures object
  return before closing sessions.
- **Open**: whether the released class-2 page is the one the class-42 slab takes. It is an address
  question, no counter covers it: it needs a wave at `0x340` with two guards and a two-piece path.
- **Cost consequence**: at the measured rate (~4 ms per IPC), rebuilding 128 objects per wave
  would cost ~0.5 s sequentially. Release is already in a single IPC (closing the group owner
  object); rebuilding must go through an RPC batch, like `pathBatch`, otherwise the per-wave cost
  eats the thread gain.

## The class-2 page is released in a single IPC, and the owner costs 0x1c0 (2026-12-05)

`ALLOC-11` · 2026-12-05 · measured

`logs/20261205-223438-427Z.log`, payload `examples/class-page-bench.mjs`, `Executed successfully`.
Goal: the class-2 page under the array must be released into a race slot, so in **one** IPC,
otherwise 128 closes cost ~0.5 s and eat the thread gain.

- **Measured, three times**: 128 × `cmd 400` charge **exactly `0x1000`** (each cycle `charged=4096`,
  owner ID stable at `0x10e`). The group therefore fills a page exactly.
- **Measured**: closing the owner object returns **`0x11c0` = `0x1000` + `0x1c0`**. The `0x1c0` is
  the session domain object, i.e. **14 chunks of `0x20`**, which leaves with the group. It is not
  the page: the page is `0x1000` out of the `0x11c0`.
- **Measured**: closing the 128 children **individually** after wrap returns **0**. Wrap is
  therefore not a convenience, it is what makes release atomic; an unwrapped group is released
  only by closing the session.
- **Measured**: global delta `0`, so no leak, sessions and objects returned.
- **Defect corrected (bench, not build)**: the first version measured the return from a bracket
  taken **before** wrap, and therefore read `0x11c0` while expecting `0x1000`. The "empty group"
  control now measures the owner cost, and the return is compared to `charge + ownerCost`.
- **Open**: whether the returned page is the one the `0x330` slab picks up, and whether it comes
  back as a size-1 entry (a free neighbor would coalesce it). Question of address, one more wave.
- **Measured (corrects an overly pessimistic estimate)**: rebuilding 128 objects costs **~32 ms**
  (`logs/20261205-223634-994Z.log`: cycle open at `35.640`, previous measurement at `35.598`,
  minus two 5 ms settles), i.e. **~0.25 ms per IPC** and not ~4 ms as I had deduced from the probe
  (which was dominated by the 5 ms settles and log flush). Seven rebuild waves therefore cost
  ~0.22 s, not 0.5 s per wave: batch is no longer a necessity, just a convenience.
- **Validated end to end**: `logs/20261205-223634-994Z.log`, `VERDICT: owner-release-works ·
  cycles=3/3`, three cycles `charged=4096 · returned=4544 · page=4096 · domain=448`, global delta
  `0`.

## Block cost follows the number of calls, not the bytes (2026-12-04)

`ALLOC-10` · 2026-12-04 · unqualified

`examples/heap-manipulation.mjs`, pool grown to `0x110000` (68 blocks) for margin, a single read
per storage, two matching passes:

| size read | consumed |
|---|---|
| 16 B | 6 blocks |
| `0x4000` (1 block) | 5 blocks |
| `0x8000` (2 blocks) | 5 blocks |
| `0x28000` (10 blocks) | 5 blocks |
| `0x40000` (16 blocks) | 5 blocks |

So the complete rule is **`blocks = 5 + calls`**: 5 fixed blocks per storage, then 1 block per
`IStorage::Read` call, whatever the requested size. Earlier sweeps verify it from the other side
(`N` calls of 16 B → `N + 5`).

Consequence: the idea "one large read to consume a lot while disturbing little" is dead. Moving
the pool by 30 blocks takes 25 calls, at any size, and each call allocates its own `0x2000`
packet in the payload arena. Moving the arena is what broke the copy-wave trigger. The two
requirements, shift `c3` by about thirty blocks and do not touch wave setup, are incompatible with
the only safe primitive available.

The pool also does not shrink by itself: after a fresh boot it is `0x4000` (1 block), and a
request above the free amount grows it **up to the exact request** (measured 2026-12-04: a round
of 2×30 reads, 70 blocks requested, took 0x14000→0x118000 in a single round; the earlier "+17 per
round" reading was this same growth-on-demand followed by rounds with no effect). The probe now
has a `growPool` phase that raises the pool before measuring, otherwise each trial saturates and
measures only a cap.

## Counter 3 is quantized to 0x4000 and the group of 59 never carves a slab (2026-12-03)

`ALLOC-09` · 2026-12-03 · measured

Two aggregations over the 4651 `WAVE STATE` lines in `logs/` change how to read a wave:

- `c3` at creation of the group of 59 (`h-b`) is `0x0` on **4646 waves out of 4651**, and `0x4000`
  on the other five. The group therefore never carves a slab: class `0xD0` always has a reserve of
  free chunks, and release returns chunks to the class free-list, not pages to the page heap.
- All observed `c3` steps are multiples of `0x4000`, including in the release → end window (`a-p`,
  flat on 4473 waves). A carve of one to three pages is smaller than a step: flatness of `c3` does
  not prove that no page was carved, it proves that no 16 Kio event took place.

Working consequences: no `c3 +3p` guard can condition creation of the group (it would reject the
whole corpus); `c3` serves to see large events (`candidate -0x18000`, `readback-baselines
-0x28000`), not the geometry of 1 to 3 pages. Do not restart a placement lead on the flatness of
`c3` alone. Detail and the two remaining arithmetic readings are in
[`HEAP-PLACEMENT-MODEL.md`](../HEAP-PLACEMENT-MODEL.md).

## fsp-srv is not single-threaded, and the shape gate becomes the mechanism (2026-12-03)

`ALLOC-08` · 2026-12-03 · measured

`HOW_IT_WORKS.md` and `WAVE-MECHANICS.md` claimed that `fsp-srv` processes its queue in order,
single-threaded. Three facts in the repository say otherwise: the allocator is under a global
lock (`DAT_7100fd2b90`), the slot table under a lock, and reference counters use `ldaxr/stlxr`;
`FINDINGS` explicitly says that BC saves allow overlap while `DirectorySaveDataFileSystem` refuses
it because `m_accessor_mutex` serializes; and the `trigger delay = 0 µs` arm aliases 3/3 while
the `2000 µs` arm is rejected 5/5 by `no-abort` (`logs/20261202-154843-324Z.log`). Aggregated
over the whole corpus: 6 aliases on 8 attempts at `0 µs`, none rejected; 8 rejections on 8 at
`2000 µs`.

Consequence: guard path chunks can be live during copy, and receive order no longer determines
execution order. That is what the only arithmetic solution for `d = 0x2340` requires: the `0x330`
slab is one page of five chunks, the buffer is the fifth (offset `0xCC0`), so **four `0x330`
chunks are live** at allocation time, and the array is chunk 0 of a slab located exactly three
pages above the base of that page. The "two-page slab, nine chunks" variant yields no solution
(`0x330 * 9 = 0x1CB0`, not `0x1CC0`): it is withdrawn. Detail in
[`HEAP-PLACEMENT-MODEL.md`](../HEAP-PLACEMENT-MODEL.md).

The holder of the four chunks is not identified, and the test through the aim is closed: two
chunks removed predict `0x29A0`, beyond payload reach (`0x27ED`), and a shift of `0x330` is not a
multiple of `0x90`, so a shifted aim falls **inside** the array if the model is wrong. The only
reachable test is `0x2670` (one chunk less) in the arm without W10, already measured at 0/10 on
`0x2340`. The trade-off and the risk are in
[`HEAP-PLACEMENT-MODEL.md`](../HEAP-PLACEMENT-MODEL.md).

## The cost of a content storage is reversible, and the array is lazy (2026-12-03)

`ALLOC-07` · 2026-12-03 · measured

`examples/heap-manipulation.mjs` measures counter 3 around safe manipulations (cmd 200, cmd 0,
CloseHandle; no write, no possible flush, no wave). Two complete passes on the console, result
identical to the block, base `c3` stable at `0xb8000` then `0xbc000`:

| trial | consumed | residual |
|---|---|---|
| open only, no read | `0x0` | `0x0` |
| 1 read of 16 B on a new storage | `0x18000` (6 blocks) | `0x0` |
| 10 reads on 10 distinct blocks | `0x3c000` (15 blocks) | `0x0` |
| 5 open+read+close cycles | `0x18000` (6 blocks) | `0x0` |
| 3 held storages + 1 read each | `0x48000` (18 blocks) | `0x0` |

Three consequences, one of which closes a lead:

1. **`OpenContentStorage` alone costs nothing.** The `0x5A0` array and the cache blocks exist only
   on the first `IStorage::Read`. The `-0x18000` cost that the corpus attributed to
   `OPEN: label=candidate` is therefore the candidate's first read, not the open.
2. **The first read costs 6 blocks, each additional block 1 block.** 1 read = 6, 10 reads = 6 + 9
   = 15. `hold3read` is exactly additive (3 × 6 = 18).
3. **`residual` is `0x0` everywhere: close fully restores `c3`.** A drain that opens then closes
   before the waves therefore moves **nothing** at wave time. That is consistent with the fact
   that drain runs never did better than production.

`c5` (free heap) moves on no trial: content cache blocks do not come out of `c5`. Only **holding**
storages open during the waves would shift `c3`, at the price of `0x600` chunks that shift the
geometry of `d = 0x2340`.

Associated corpus, neutral marker `0x2340`, alias attempted only: `before-alias` in
`[0x10000, 0x20000]` fails 9 times out of 9, everywhere else 83 to 100% (p ≈ 2·10⁻⁹). The band
is narrower than the "0x8000-0x40000" buckets used until then.

## The N sweep: linear up to 30 blocks, cap at 35 (2026-12-03)

`ALLOC-06` · 2026-12-03 · unqualified

Same probe, one storage per trial, `N` distinct blocks read, two identical passes, `c3` baseline
stable at `0xb8000`:

| N reads | consumed | blocks |
|---|---|---|
| 1 | `0x18000` | 6 |
| 5 | `0x28000` | 10 |
| 10 | `0x3c000` | 15 |
| 20 | `0x64000` | 25 |
| 30 | `0x8c000` | 35 |
| 40 | `0x8c000` | 35 |
| 60 | `0x8c000` | 35 |
| 1 (after the sweep) | `0x18000` | 6 |

The rule is `blocks = N + 5` until the cap is reached, then **35 blocks (`0x8c000`) is a hard
cap**: 40 and 60 reads consume no more. The `read1` control measurement at the end of the sweep
gives exactly 6 blocks again, so the cap damages nothing: everything is returned at close.

Two readings remain possible for this cap, and the corpus does not separate them: a per-storage
cap (one handle can hold only 35 blocks) or a pool floor (`c3` does not drop below `0x2c000`).
The test that settles it is 3 storages × 20 reads: 35 blocks = pool floor, 75 = per-storage cap.

Operational consequence: 35 blocks = `0x8c000` covers the highest gap observed between a failing
baseline (`0xf4000`) and the target (`≤ 0x7c000`), which is `0x78000` = 30 blocks. The lever
therefore reaches the whole measured range, with a single handle and a single `0x600` array. The
dead band `[0x10000, 0x20000]` lies **below** the observed floor `0x2c000`, so strong consumption
cannot fall back into it.

## The cap is per storage, and exhausting the pool grows it for good (2026-12-03)

`ALLOC-05` · 2026-12-03 · measured

Third pass of the probe, several storages held at the same time. The run baseline was `0xb8000`
at the start.

| trial | request | consumed | peak | residual |
|---|---|---|---|---|
| `hold1x20` | 25 blocks | `0x64000` (25b) | `0x54000` | `0x0` |
| `hold2x20` | 50 blocks | `0xb8000` (46b) | **`0x0`** | **`-0x10000`** |
| `hold3x20` | 75 blocks | `0xc8000` (50b) | **`0x0`** | **`-0x64000`** |
| `hold2x30` | 70 blocks | `0x118000` (70b) | `0x14000` | `0x0` |
| (2nd pass, baseline `0x12c000`) `hold3x20` | 75 blocks | `0x12c000` (75b) | `0x0` | `0x0` |

Two facts, and the second changes how the counter reads:

1. **The 35-block cap of the previous sweep is per storage, not a pool floor.** `hold2x30` holds
   70 blocks = 2 × 35, and `hold3x20` holds 75. One handle caps at 35 blocks; several handles add
   up.
2. **Exhausting the pool grows it, and close does not undo the growth.** `hold2x20` touched
   `c3 = 0` then returned `0xc8000`, 4 blocks **more** than before (negative residual).
   `hold3x20` returned `0x12c000`, 25 blocks more. The next payload starts at `0x12c000`: the
   growth survives the end of the payload.

Consequence for reading the corpus: `c3` is not only a consumable reserve, it is also a **pool
cap that grows under pressure**. A high baseline at the start of the payload (`0x94000` to
`0xf4000` in failing runs, against `0x4000` at rest and `0x14000` in successful runs) is
explained by earlier cache pressure. It is a credible mechanism for the network effect: network
sysmodules read files, which pushes the pool, which shifts the alias.

Operational consequence: **the probe poisons the console for the exploit bench.** A trial whose
held total exceeds the baseline raises the baseline permanently. Reboot before any run that must
start from a known state.

## The L3.2 drain hits the cap of 9 concurrent storages

`ALLOC-04` · 2026-12-02 · measured

First console run of the drain (`logs/20261202-095749-815Z.log`, `DRAIN_MODE="on"`,
six attempts): all six stop on `verdict=storage-open-failed` at the eighth drained open,
`deltas=+0x0` on the seven successful ones. The mechanism and its safeguards held: stop before
the candidate, cleanup 24/24, clean next attempt, same verdict six times.

- The 0x600 free-list is **deeper than 7**: the seven opens all consumed a free chunk without
  ever carving a slab. The morning bound (≥ 3) rises to > 7, out of reach of a single session.
- The cap was already known from the discovery phase: the 47 `storages prepared` lines of all
  logs all say `6/8 … stopped=storage-open-failed-at-7`. The **tenth** concurrent open of a
  content storage on the root session fails, always, whatever the state (drain: storage +
  auxiliary + 7 = 9 open; discovery: 3 + 6 = 9 too).
- The c3 level does not empty the 0x600 free-list: attempts 4-6 warm up to 0xbc000 and the
  seven opens still find free chunks. Free-list depth and watermark are independent.

Follow-up (2026-12-02, same day):

- The raw error code of the failed open is logged (`openContentStorageDiagnostic`,
  `open-error=` field of the `DRAIN:` line).
- `DRAIN_MODE` has three values: `off`, `strict` (stop before candidate, measurement mode) and
  `best-effort` (consumes what it can and continues toward the candidate, zero opens included).
  Best-effort makes the drain **passing** on any firmware, cap or not: the candidate position
  becomes different but coherent, and a single run will measure whether the calibrated `d`
  survives the shift.
- Hunting another 0x600 class vehicle on the S1 KIP is a dead end (`RE note T61`): no
  established 0x5A0 request site, path buffers are transient, `OpenContentStorage` allocates
  only 0x20. The alternative vehicle requires the S2 binary.
- **The very premise of the drain is weakened by T61**: nothing proves that opening a content
  storage allocates the 0x5A0 array; the open costs `c5=-0x1b30`, the same value as the counted
  reservation of the pin, which an entry in FINDINGS already describes as "a counted cost, not
  a footprint". The array may be created **lazily on the first read**, not at open. In that
  case the drain run consumed no 0x600 chunk and the conclusion "depth > 7" is conditional, not
  established.
  Free discriminator on the next best-effort run: compare the `OPEN: label=candidate` line with
  the morning one at the same c3 level. Identical means the 7 opens moved nothing (lazy arrays).
  If so, the correct drain variant is open **+ a small read per storage** to force creation of
  the array (at the price of block fills, the risk the L3.2 plan anticipated).
- Remaining levers without the S2 binary: the multi-session drain (test of per-session versus
  global cap), then the variant with reads if arrays are lazy.

Second run (`logs/20261202-102615-408Z.log`, best-effort, 6 attempts):

- The refusal of the 10th storage is a real service result: transport 0x0, cmif **0x328e02**,
  identical six times. Module 2 (FS), description 6471: absent from the public S1 table
  (Atmosphère names 6450 `PortAcceptableCountLimited` and 6709 `OpenCountLimit`, the gap
  6466-6599 is unnamed): likely an S2/23.x addition. The exact name remains to be confirmed;
  the behavioral attribution (cap on concurrent opens, 9th opens, 10th refused, reproducible on
  all runs and both code paths) is solid.
- Best-effort as implemented sabotaged itself: the 7 drained handles occupied the whole budget,
  so the **candidate** was refused in turn (`candidate-storage-open-failed`), zero copy waves on
  six attempts. Corrected the same day: on any incomplete termination in best-effort, the drain
  yields one handle (`yielded=1` in the `DRAIN:` line); the freed slot is exactly the candidate's.
  Strict never yields.
- The drained opens still do not move c3: twelve attempts accumulated over two runs, `state`
  identical before/after. If the 0x600 array is created on the first read, the readless drain
  consumes nothing; the discriminator (`OPEN: label=candidate` line after drain) awaits the next
  run.
- Hint for "per session": the game also holds open storages, and our session still admits
  exactly 9 concurrent ones; a global cap would count them. That leans per-session (or per
  storage-ID); the multi-session test remains the discriminator.

Third run (`logs/20261202-104031-882Z.log`, best-effort with yield, 6 attempts): the
experimental verdict falls:

- **The drain without reads does not consume class 0x600.** The candidates of attempts 2-6 cost
  `-0x18000/-24p`, **identical to the non-drained regime**, and c3 did not move a notch during
  the 7 opens. Open does not create the array: it is created on the first read (hypothesis T61
  confirmed on the behavior side). The readless drain is therefore **useless for its goal**;
  the correct variant requires open + one read per storage.
- Anomaly on the first open: candidate 1 at `-0x1c000/-28p` with `c5=-0x1bf0` (+0xc0 vs
  `-0x1b30`), the only divergence, unexplained.
- **The drained regime poisons the window**: 0/6 alias, 41 copy waves all rejected on
  `changed=canary` (the canary collision, same signature as the morning attempt 3, but
  systematic), 5 waves burned at step 1/7 per attempt. The volume held by the 6 handles is
  visible in the before-alias: `c5=0x3905e0` against `0x39a900` in non-drained, i.e.
  `-0xa320 = 6 × 0x1b30`.
- Confounded with the **state level**: baseline 0xcc000 (record), warm-up at 0x9c000-0xa4000,
  but the earlier success at 0xdc000 (threshold lore) would rather clear the level alone.
  Discriminator: a control run **drain off at the same state level**, then a reboot + drained
  run. If the control passes, the drain is the poison; if it also fails, it is the accumulated
  state of the day (each run leaves the watermark higher: 0x60000 in the morning → 0xcc000 at
  11:40).
- The c3 chain also closes in the drained regime: 0xa4000 → -0x8000 (control fills) → -0x18000
  (candidate) → -0x28000 (baselines) → 0x5c000. The cost of control fills varies with the level
  (0x2000 at 0x8c000-0x90000, 0x8000 at 0x9c000-0xa4000): another non-proportional c3 step.

Transient run (`logs/20261202-105318-118Z.log`, 2 attempts before guard stop): three major
results:

- **Read is the real consumer.** Each open+read costs exactly `-0x18000/-24p` of c3, the very
  signature of the candidate's open+prime bracket. The candidate's `-24p` is decoded: it is the
  read (array creation + block fill, drawdown of the buffer manager reserve), not the open. Five
  reads empty the reserve from 0x84000 to 0xc000, the sixth yields -12p, the seventh +0x0
  (reserve exhausted). Release restores it (before-alias 0x8c000). `c5=-0x1b30` per open+read,
  unchanged: read consumes no accounted volume.
- **Release kills the poison.** Zero rejected waves, zero canary collision in copy, 7/7 steps at
  one wave each, twice: the healthiest copy phase ever measured.
- **Placement is now deterministic and shifted.** 0/2 alias, both `original/total`, slots 9/9
  intact: with 6 chunks consumed by the reads, the candidate array sits at chunk #7 of the
  free-list, and `d=0x2340` no longer matches. Variance is dead, systematically wrong as
  predicted. The "2 useless readbacks in a row" guard stopped the run cleanly.
- Anomalies: `c9` moved once (0x1f48000 → 0x1f40000, first variation of the day, during the
  attempt emptied to zero); attempt 1 emptied the reserve completely (0x84000→0x0), attempt 2
  only to 0x24000 (higher start, 0xcc000).

Cross-check of 2026-12-02 (independent unanchored reading + red team): the miss of the transient
run keeps **two live hypotheses** that nothing separates yet: the candidate position shift (LIFO
arithmetic: ~chunk #7), or the post-release state of the pools (6 arrays + blocks returned before
waves). No log observes the array address. The claim "readless open consumes nothing" remains a
strong inference (c3 is a watermark, not an inventory), and the level rule keeps one measured
exception (`-0x1c000` at c3=0x9c000 in the 10:40 run).

Both opinions converge on the decision: **the Level 2 sweep is premature.** The miss is `total`
(slots 9/9 intact), not `displaced`: the plan gate ("no serial sweep without observed
displaced") is not crossed, and a shift of unknown magnitude can exceed the 0x5A0 band of the
sweep. Discriminating and cheaper move: the **dose-response in N** (`DRAIN_MAX_OPENS` = 1, then
2, 3) on a fresh state. If the miss follows N, the position/pools hypothesis gains structure and
the sweep centers intelligently; if N=1 already misses (N=1 ≈ neutral position: the only read
handle is returned at once), the transient cycle itself breaks the landing and the sweep would
have gone into the void.

Strategic consequence: the transient drain is a **functional placement control primitive**:
N read storages shift the candidate array by about N free-list positions, deterministically,
without poisoning waves. But calibrating the new `d` is not the solved problem yet: first the
dose-response, then decide on the sweep (Level 2) accordingly.

Control run (`logs/20261202-104342-160Z.log`, drain off, **same level**: warm-up 0xa4000,
baseline 0xb8000): **5/6 aliased (83.3%), zero rejected copy waves**. The 12 `changed=canary`
are all warm-up waves (normal). The drained regime at the same level: 0/6, 41/41 waves in canary
collision.

**Verdict: the poison is the drain, not the state.** The drained handles held during copy break
the window; level 0xa4000 is cleared (29 of the 30 copy waves rejected on canary collision;
correction to the 2026-12-02 cross-check: the initial "41/41" also counted the 12 warm-up waves,
whose `changed=canary` is normal). The readless storage vehicle is dead on all three fronts: it
does not consume class 0x600 (arrays created on the first read, cf. T61), it poisons the window
when held, and it is capped at ~7 handles. Any continuation goes through a **transient variant
with reads**: open + read N storages (arrays and blocks consumed), candidate (position N+1), then
close the N storages BEFORE the waves (no more volume held during copy). Without proof that this
variant lands, L3.2 parks, in line with the plan logic (Level 3 was only to follow if the Level 2
sweep was insufficient, and no `displaced` has ever been observed over 119 attempts).

Transient run N=1 (`logs/20261202-111825-187Z.log`, `DRAIN_MAX_OPENS = 1`, guard at 4 readbacks,
six attempts): the cycle is cleared, and the credit is flat:

- **N=1 is neutral to the digit.** The candidate opens at the exact `state=` the drain saw
  (`0x48000` five times, `0x44000` once): the `close` credits before the candidate opens, so the
  budget is that of a drain-off run. 6/6 `aliased`, zero rejected wave, zero server refusal, 7/7
  steps on each attempt, `STATE IS SAFE TO RESTART`. The open+read+close round trip therefore
  does not break the landing: the N=6 run's miss comes from **depth**, not from the cycle.
- **Throughput is real, credit is flat-rate.** Attempt 1, reserve already exhausted (baseline
  0x14000, `pin-group` 0x0→0x0): read debits only `0x4000` and `close` still credits `0x18000`
  (candidate opened at 0x18000 on a reserve left at 0x0). On a low budget, the round trip
  manufactures margin. Never read a dose as a sum of deltas: compare the `state=` before the
  candidate opens with the entry budget; the expected gap for N is `-(N-1) × 0x18000`.
- **The alias lands at c3=0** (`before-alias` 0x0, 0x8000, 0x4000). No minimum level is
  required: the c3 level is not the placement variable in any sense.
- Statistics: 6/6 against a base of 5/6, `P(6/6 | 83%) = 0.33`. This run proves absence of
  degradation, not an improvement.
- Next step: `DRAIN_MAX_OPENS = 2`. Prediction verifiable in the log: `drain-1` and `drain-2` at
  `-0x18000`, yield of 1, candidate opened at `entry − 0x18000`, and the line
  `DRAIN: released 1 storages` must appear. 6/6 expected if the dose is tolerated; a drop
  confirms that churn cannot serve as a depth lever.

Transient run N=2 (`logs/20261202-112613-804Z.log`, `DRAIN_MAX_OPENS = 2`): the dose passes,
copy breaks, and the previous verdict falls:

- The four plumbing controls hold across the six attempts: `drain-1` and `drain-2` at
  `-0x18000`, yield of one charge, candidate opened at `E - 0x18000`, line
  `DRAIN: released 1 storages` present. The knob does what it announces.
- **The copy phase is destroyed**: 2 steps installed out of 42 possible, 35 waves for six
  attempts, all failed steps rejected on `changed=canary -1/0x…eea02`, five waves out of five.
  No readback: the run ends `no-readback=6`.
- **Correction of the verdict "the poison is the held drain"**. At N=2, nothing is held during
  the waves (the `released` line precedes copy) and the window remains poisoned. The poison is
  the **candidate position**, not live sessions; the reading of `104031` was confounded by the
  fact that the readless drain moved nothing there, the only difference then being the held
  handles.
- **The answer is not monotonic**: 0 charges (N=1) → clean copy, 6/6 `aliased`; 1 charge (N=2)
  → canary collision on all waves; 6 charges (N=7, `105318`) → clean copy, `original` 2/2. The
  candidate shift is therefore **quantized**, and the "clean and wrong" point exists: that is
  the configuration to calibrate in `d`, not the neutral regime.
- **Level** explains nothing: the clean cases cover `before-alias` 0x0 to 0x90000, the broken case
  sits at 0x18000. Only the shift remains.
- Protocol hole: no readback disarms the guard (`consecutiveReadbackFailures` counts only
  `original` and `displaced`, `src/core.js:252`), so a configuration that does not install copy
  burns its six attempts without being able to stop.

Transient run N=3 (`logs/20261202-113341-312Z.log`, `DRAIN_MAX_OPENS = 3`): the ramp is over,
copy is clean and the shift saturates:

- 4 attempts, **28/28 copy waves accepted** (one per step, 7/7 everywhere), 4/4 `original`,
  `slots=9/9 intact`, `miss=total`. The guard at 4 readbacks arms for the first time: the run
  stops by itself after four attempts.
- **The shift saturates at two charges.** N=3 and N=7 (`105318`) are indistinguishable: clean
  copy, `original/total`. The measured response is therefore: 0 charges = correct, 1 charge =
  canary collision, **≥ 2 charges = placed elsewhere**. Raising N teaches nothing more; the map
  is complete.
- **`miss=total` says more than an offset shift.** The readback covers the **ten** descriptors of
  the entry, indexed by `(offset >> 14) % 10` (`config.mjs:160`); none moved (`slots=9/9
  intact`). The copy therefore wrote **outside the candidate entry**, not at a nearby offset in
  the same block. Corollary: `d` will not be measured with another readback; it needs a
  heap-side probe.
- Probe implemented on 2026-12-02 (`helpers/alias-probe.mjs`, called only on the miss path):
  `findCacheAliasPrefix` rereads the **ten whole blocks** of `ALIAS_OFFSET` (`0x4000` each, not
  16 bytes) and looks there for the 18-byte prefix that copy inserts, `CACHE_ALIAS_PREFIX`
  (`00 00 40 01`, eight `41`, then `01 00`). The `ALIAS PREFIX:` line returns `block`, `offset`,
  `delta` and `descriptors` on a hit, `absent · blocks=10/10` otherwise. Tested hypothesis: copy
  wrote **in the page the readback knows how to read**, but not at `MARKER_OFFSET`. An `absent`
  kills that hypothesis and places copy out of reach of the candidate handle; `d` will then
  require another probe, not one more readback offset.
- Probe verdict (`logs/20261202-114943-814Z.log`, N=3): **4/4 `absent · blocks=10/10`**, and 4/4
  `Storage handle cross-read: state=unchanged`. The hypothesis "copy wrote in the candidate page,
  at another descriptor" is **dead**: copy is invisible from the two only handles readable after
  copy. `absent` is therefore the calibrated negative witness of a miss, not a probe failure.
- Origin still possible: the **entry of a released storage**. Cache metadata survives `close`,
  the handle disappears, so the page becomes unreadable. Discriminator: at N=2, do not release
  the drains before copy and reread their `ALIAS_OFFSET` (ten blocks) after copy. If one shows
  the alias, placement becomes deterministic *and* readable; if they remain unchanged, churn is
  unobservable by construction and L3.2 closes on that finding.
- Nominal credit, third confirmation: attempt 1, three closes credit `0x48000` while the reads
  debited only `0x4000` (`before-alias` ends at `0x30000`). On a low budget, churn manufactures
  margin; c3 never reads as a sum of deltas.

## Size classes are known, and the pin does not go through a class

`ALLOC-03` · 2026-12-01 (date inferred from neighboring entries) · measured

The Ghidra export `0x1FA18C:96` and `0x1FA24C:192`
(`ghidra/logs/FS_23.0.1_allocator.log`) contains both tables in clear text. The first is a
range table indexed by `(size + 0xF) >> 4`, the second a class table with 4-byte entries
`{u16 pages, u16 chunk}`, read at `+2` by `0x19E640`.

| Request | Class | Chunk | Pages per slab | Chunks per slab |
|---|---|---|---|---|
| `0x301` (path buffer) | `0x2A` | `0x330` | 1 | 5 |
| `0x5A0` (cache array, path node) | `0x33` | `0x600` | 3 | 8 |
| `0xD0` (`cmd 1200` object) | `0x0D` | `0xD0` | 3 | 59 |

The largest class is `0xAA0`. Above `0xBF0` of aligned size, `0x19E640` skips classes and calls
`0x1A06D0` with `ceil(size / 0x1000)` pages.

Three consequences:

- The 6960-byte pin is above the threshold: it takes no chunk, it reserves **two pages**,
  `0x2000` of address space. The delta `PINNING_ALLOCATION_BYTES = 0x1B30` is a counted cost, not
  a footprint.
- `0x310` is the residue of the buffer chunk (`0x330 - 0x20`), not a distance to a block end.
- `0x500` is not a class; the table jumps from `0x490` to `0x4C0` then `0x550`. It reads as the
  rounding remainder between the pin's two pages and its counted cost: `0x2000 - 0x1B30 + 0x30`.
  There is no object to look for.

So `0x310 + 0x500 + 0x1B30 = 0x2340` is exact in arithmetic and wrong in mechanics: it is not a
chain of three contiguous allocations. The no-pin mode (`0x810`) is another allocation
configuration, not the same one minus the pin.

`T55`, `T56` and `T59` state "slabs 2 pages" for class `0x330`. The table says 1. The independent
check is class `0xD0`: value 3 is what makes `59 × 0xD0 = 0x2FF0` fall into a 3-page slab.
## The real shape of the cache entry (2026-12-01 17:02)

`ALLOC-02` · 2026-12-01 · measured

The probe on the `owner[4]` array (0x1e81567000) gives the exact shape:

- entry 0, the plan header that FS normalizes: `+0x00`/`+0x08` = plan key,
  `+0x10 = 0`, `+0x11 = 1` (dirty), `+0x12/+0x13 = 1`, `+0x14..+0x17 = 0x41`,
  `+0x18/+0x20/+0x28 = 0`;
- entries 1..9, primed reads: offset = `ALIAS_OFFSET + slot*0x4000`
  (slot 1 = 0x1404000), size = 0x4000, flags `01 00 01 00` (`+0x11 = 0`, clean), tag at
  `+0x18` (0x1d581), `+0x20/+0x28 = 0`, tail `0x30..0x90` = zeros.

So `base`/`capacity` are **not** at `+0x20/+0x28` in this array: those fields are zero. T59
mixed the owner signature (`+0x28 = 0x4000`, `+0x50 = 0x5A0`, `+0x58 = 10`) with the entry.
That error is what made `isCleanCacheEntry` reject the tail and produced `arrays=0`, not
priming.

Correction: `isCleanCacheEntry` keeps only `size = 0x4000`, `+0x11 = 0` (clean), offset aligned
on `0x4000` and within the storage. Host test updated with the observed shape
(`tools/test-cache-tail.mjs`). The next run must find the `owner[4]` array (`pairs=1`) and let
promotion continue; if the tail is still refused, the probe now logs the 9 entries
(offset/size/dirty) of each owner.
## Command 1200 follows the domain dispatcher per session

`ALLOC-01` · unknown date · read

The CivSwitchFS packet is a type 4 HIPC request containing a type 1 domain message, the root
object at offset `0x14`, then `SFCI` at `0x20` and command `1200` at `0x28`
(`src/core/wave/reservation.js`). In FS 23.0.1, `FS_RouteHipcRequest` routes this type 4 to
`FS_LockAndParseDomainMessage` with the session's own dispatch pair, at offsets `+0x70` and
`+0x78`. `FUN_71001c3270` is slot `+8` of the server vtable at `0x248548`, installed on the
static backend instance `0xEEABB8`. It calls `FUN_7100003db0`, which returns a free slot of
stride `0x88`; the function tests 60 flags indexed 1 to 60 and writes the pair at offsets
`+0x70/+0x78`, then `*param_3` at `+0x80`. The root registration `fsp-srv` also goes through
`FUN_71001c3270` via `FUN_71001c2d50`, which reserves a slot and leaves 59 for domain objects;
this reconciles the capacity `0x3B` reported by T7. In loop `FUN_7100003840`, the type 2 event
goes to `FUN_71001c3cc0`; if the context has an object at `+0x68`, this function calls the
server slot `+8` (`FUN_71001c3270`) with the pair at offsets `+0x68/+0x70` and an identifier
from `FUN_71001c2d20()`. It then attaches the created context. The producer of this
preexisting pair remains unknown; this is distinct from normal root creation. F45 reports 59
successful replies with a domain object and a delta `0x2FF0`. Dispatch and the output callback
now establish that a successful `cmd 1200` creates exactly one `0xD0` object and returns it to
the serializer; `59 × 0xD0 = 0x2FF0`. This delta therefore maps directly to the 59 objects, not
to the slot structures of stride `0x88`.
The `cmd 1200` handler is now identified by the actual dispatch. The pre-domain pair of the
`fsp-srv` service uses vtable `0x2485d0`, whose first slot is `FUN_7100005470`; this wrapper
extracts the SFCI ID then calls `FUN_7100005580`. For IDs 1 to `0x514`, this dispatcher indexes
the byte table `.rodata.1` at `0x1e0551`. ID 1200 uses index 1199 (`0x4af`), whose byte at
`0x1e0a00` is `0x4b`; the corresponding branch, `0x71000056d0`, jumps directly to
`FUN_7100013260`. The separate branch `0x578` is command 1400. Thus, `FUN_7100013260` is
confirmed as the `cmd 1200` handler, not only a candidate.

In this handler, virtual method `+0x448` on the service object passes through
`FUN_7100085ef0` → `FUN_710009f190` → `FUN_71000b4620` → `FUN_71000b7ec0`. The last one calls
`FUN_7100056010(0xd0)`, initializes an object with its vtable at `0x24e6f8`, and returns it as a
pair of references out of `+0x448`. `FUN_7100013260` then transfers this pair to the response
context through its virtual slot `+0x38` (the local pointer goes back to zero: this is an
ownership transfer, not a copy). On failure, or if the transfer does not take place, release
goes through the object's slot `+8`.

The lifecycle is also traced. The object starts with its counter at `+0xC8` initialized to 1.
Slot `+8` of its vtable (`FUN_71000b7fa0`) decrements this counter atomically; at the last owner,
it releases the internal references via `FUN_71000b8050`, then returns the `0xD0` bytes to
`FUN_7100056080`. Allocation and release go under the global lock `DAT_7100fd2b90`; small-block
management also holds the heap lock.

Allocation goes through `PTR_FUN_7100258068` → `FUN_71000561b0` → `FUN_710019ac60` →
`FUN_710019dfc0`. At startup, `FUN_7100000970` requests `0x1800000` from the memory manager,
reserves a `0x200000` region via `FUN_71001a9cd0`, then initializes the global allocator on it
via `FUN_710019ac10`. The default path of `FUN_710019dfc0` uses the internal heap of this region;
`0xD0` is served by the size-class allocator (`FUN_71001a2e00`, alignment `0x10`). The region's
physical address is a runtime result kept in `DAT_7100a2a9e0`. This path does not call the 8
Mio allocator `DAT_7100fd2bd8` of T39; a possible sharing of backing lower in the memory manager
is not demonstrated.

The capacity of 59 is now consistent with the slot pool. `FUN_7100003db0` searches for a place
among 60 flags, indexed from 1 to 60 and spaced by `0x88`; `FUN_71001c3270` calls it for each
registered service pair. The root construction of `fsp-srv` also goes through `FUN_71001c2d50`
→ `FUN_71001c3270`, so it takes a slot and leaves 59 places for objects returned by `cmd 1200`.
Insertion is attached under the locks of `FUN_71001c3010`; slot release goes through server slot
`+0x18` (`FUN_71000042e0`). The exact count of 59 successes and delta `0x2FF0` are thus explained
by two distinct structures: 59 slots of `0x88` and 59 objects of `0xD0`.

The fresh read-only Ghidra pass did not create a function at `0x13260` and found no direct code
xref to this wrapper. The proof comes from walking the indirect dispatch, not from a direct xref
or the FDE/unwind entry. `FUN_71001c3940` passes a null input pair to `FUN_71001c39a0`; this does
not prove that fields `+0x68/+0x70` of the event object are themselves null. `FUN_7100004630`
(vtable slot `+0x38`) reserves one of the three static events, spaced by `0x78`, without clearing
these fields. `FUN_71001c3890`, which marks a type 2 event, is called only by `FUN_71001c39a0`,
itself called by `FUN_71001c3940`. The static xrefs of `FUN_71001c3940` lead to the `fsp-srv` and
`fsp-pr` registrations in `FUN_71000032a0`, as well as to `fsp-ldr` in `FUN_7100003cf0`; their
arguments do not provide the pair. The source of the non-null pair tested by `FUN_71001c3cc0`
therefore remains unidentified. Do not conclude that it is null from the single null argument of
`FUN_71001c3940`.
The non-null pair path observed in `FUN_71001c3cc0` remains distinct from the root registration
proven above; its producer is not identified. This does not prevent tracing `cmd 1200`, which
already follows the pre-domain root pair `0x2485d0` and its output callback.

Consequence for analysis: the rejection of unknown commands by the IFSP demux `FUN_710001ecb0`
(limit 501) does not prove that `1200` is rejected. The confirmed backend path is
`FS_ProcessBackendMessage` (`FUN_71001c3b60`) → `FS_InvokeCmifRequestHandler` (`FUN_71001c4ee0`)
→ `FS_RouteHipcRequest` (`FUN_71001c30b0`). For type 4/6 HIPC messages, the router loads the
session's dispatch pair at offsets `+0x70/+0x78`, then `FS_LockAndParseDomainMessage`
(`FUN_71001c2e40`) calls that pair. The first slot of vtable `0x2485d0` is `FUN_7100005470`,
which routes to the table dispatcher `FUN_7100005580`; entry 1200 there jumps to
`FUN_7100013260`.

Distinct from type 5 HIPC control: `FS_HandleCmifMessage` (`FUN_71001c3360`) also calls
`FUN_71001c2e40`, but with a static pair leading to `FS_ResolveCmifDomainRequest`
(`FUN_71001c50d0`); its demux `FUN_71001c51e0` handles only IDs 0 to 4. The other control
handler, `FS_HandleDomainInterfaceRequest` (`FUN_7100018360`), goes through
`FS_ConvertDomainObjectType` (`FUN_7100018470`), which handles 0, 1, 0x10 and 0x11. None of these
control demuxes is the demonstrated `1200` handler.

The `CmifDomainServer` vtable (RTTI at `0x254c98`) now clarifies dispatch after conversion to a
domain. `FUN_71001c4bf0` gets an available identifier via `FUN_71001c6120` (removal from the free
list), then registers the preexisting session pair (`+0x70/+0x78`) in the object table via
`FUN_71001c63e0`, and then replaces the session pair with the domain server object and its
secondary vtable at `0x254c80`. For a type 1 domain message, `FUN_71001c5930` retrieves the object
and its vtable by identifier via `FUN_71001c6670`, then calls the first slot of that vtable with
the CMIF request. So `1200` follows the pre-domain pair stored for the root identifier;
`FUN_71001c5930` is the routing wrapper, not the handler. The producer of the root pair is also
established: the type 2 event of registration `fsp-srv` (type 0, created by `FUN_71001c3940`)
goes through server slot `+0x30` to `FUN_71000043c0`; this function creates the object via
`FUN_7100084d00`, associates vtable `0x2485d0`, then calls `FUN_71001c2d50`, which goes through
slot `+8` (`FUN_71001c3270`) to install the pair in the session slot. The type 2 event branch
that already carries a non-null pair remains a distinct path; its producer is not identified.

The `FindSwitches` scan found 26 resolved switches; its heuristics and earlier targeted scans did
not expose dispatch `0x4B0`, because it is a destination table relative to `FUN_7100005580`, not
a classic decompiled switch. The corresponding entry was resolved separately from byte `0x4b` of
`.rodata.1` at `0x1e0a00`. `FindIndexedCall` had found only TLS cleanup calls at `0x1AA240`.
`FUN_71000120d0` (`0x120d0`) prepares a response of at least `0x90` bytes and places 16 qwords in
it after a virtual call at offset `+0x3E8`, a form compatible with `cmd 1009`. No static link
associates it with that ID; it is an oracle candidate, not an identified handler.
The next step is to trace the lifetime of the object allocated by the confirmed `cmd 1200` branch,
its references, its pool and its synchronization operations; the handler and root pair are now
localized.
