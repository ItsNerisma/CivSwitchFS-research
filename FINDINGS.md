# Critical findings (native process chain)

Hardware facts that change how to work. No session summaries. An entry stays here only if the
next agent must know it to avoid losing time or breaking the console.

This file is the index, not the corpus. Each fact lives in `findings/<domain>.md`, the file that owns the
question. On 2026-12-07, the single 4,490-line file was split into seven domains without rewriting the text of the
entries; the verbatim copy of the old file stays in
[`archives/FINDINGS-before-split-2026-12-07.md`](archives/FINDINGS-before-split-2026-12-07.md).

## The seven domains

| File | Entries | Question it answers |
|---|---:|---|
| [findings/allocator.md](findings/allocator.md) | 85 | how the FS S2 allocator splits, counts and caps |
| [findings/wave.md](findings/wave.md) | 48 | how a wave behaves and what it leaves behind |
| [findings/alias.md](findings/alias.md) | 48 | why the alias succeeds or fails, and how to prove it |
| [findings/state.md](findings/state.md) | 41 | is this run measurable in this state, or must it reboot |
| [findings/placement.md](findings/placement.md) | 48 | what geometry we target, and why that one |
| [findings/promotion.md](findings/promotion.md) | 17 | why promotion fails while the alias succeeds |
| [findings/platform.md](findings/platform.md) | 11 | is this even possible on this target |

## How to add a fact

One entry per fact: the title carries the claim, the body carries the proof and what the next agent must do with it. A
run narrative goes in the bench note; only the numbers that change a decision stay in the entry.

1. Choose the domain by the question the next agent will ask, not by the nature of the proof.
2. Write the entry at the top of the domain file, with the next ID and a line `ID · date · status`.
3. Add the line to the domain table here, in the same change.
4. Never renumber: an ID is a permanent reference.

## How to remove a fact

A fact that stops being true does not disappear silently, and it does not leave a "fix" entry next to
the old one either. The targeted entry is edited: status `refuted` or `obsolete`, a line that says what replaces it, and
the pointer to the claim that is right. The old file produced eleven twin entries of this kind, and the wrong one
was read first.

When two entries carry the same fact, or when one entry corrects another, the useful content is folded into the one
that survives and the other keeps its ID as a two-line stub, with `merged into` in its metadata line. Ten
entries were absorbed like this on 2026-12-07 in `alias` and `state`: the IDs stay valid references, and
the full text of the long versions stays in [`archives/`](archives/).

## Statuses

| Status | Meaning |
|---|---|
| `measured` | the entry names a console run (`logs/`) |
| `read` | the entry rests on analyzed S2 code, an RE report or Ghidra |
| `derived` | arithmetic on a measurement or on the code |
| `hypothesis` | unproven, to test |
| `fix` | the entry corrects an earlier fact |
| `corrected` | the entry was corrected in place |
| `refuted` | the entry carries a refuted conclusion |
| `obsolete` | the entry is kept for the trace only |
| `unqualified` | the entry does not name its source |

When an entry cites several proofs, the status keeps the strongest in this order: console run, code or
RE report, arithmetic, hypothesis. A `~` after the date indicates that the entry does not date its run and that the date comes from its
neighbors. A `?` replaces a missing date.

---

## Switch 2 FS allocator

| ID | Date | Fact | Status |
|---|---|---|---|
| [ALLOC-92](findings/allocator.md) | 2026-12-14 | The parking of a cycle = the 0x4000 blocks of the HIVE cache layers of the save (data [3,3,6,33], meta [3,6,33]), allocated in BM region A, T131.5 erratum. Delete **does not invalidate the data cache**: the flat post-teardown is served by **hits on recycled indices**, and BM eviction (FIFO, class thresholds >128 entries) only arms beyond ~2 Mio per class. Variance 12-28 pages: candidate map fragmentation at create (probe to falsify) | Static RE (T138) + measurement |
| [ALLOC-91](findings/allocator.md) | 2026-12-14 | **c3 is a free floor** (BM `+0xb8`, written on each allocation, reset to the current free on each cmd 1009 read, getters THEN clear): a real rise in free is readable only in the **following window without consumption**, two consecutive reads, only the second is honest. Field [4] = eviction counter, free oracle for stock probes | Static RE (T138) |
| [ALLOC-94](findings/allocator.md) | 2026-12-14 | Airplane mode toggled after loading releases ~80 pages (0x14000 -> 0x94000), an instant fat bench without sleep; and the window of a fresh boot **breathes** (0x0 -> 0x14000 in ~4 min of ebb, ±0x4000-0x14000 over seconds). A gate that decides re-polls, never a fixed number | measured |
| [ALLOC-93](findings/allocator.md) | 2026-12-14 | The two parkings **cannibalize** each other: the first create write-park after a live read-fill evacuated 0x28000 of the reads' work in one cycle (run net = the battery cap alone). The settle must run every time the reads ran; the rebound dies BEFORE the pin | measured |
| [ALLOC-92](findings/allocator.md) | 2026-12-14 | **Soft** parking (read cache: evicts in seconds, rebound +0x4000-0x14000 measured 3×) versus **hard** parking (committed files: held across all attempts). A drain is proven by what it holds at the shot, not by what it reaches; the polled settle (2 s, three motionless polls) is the translation into code | measured |
| [ALLOC-91](findings/allocator.md) | 2026-12-14 | **Read-fill**: reading the content (cmd 200, ~4744 Mio) parks the read cache, ~0.94 page/Mio average decreasing (5 at the window edge -> 0.6 at the bottom), unlimited budget against the ~44 Mio of the save. Safe: on a tight state, 64 Mio read without pool growth. The battery wall does not exist for this lever; anti-plateau guard for its marginal yield | measured |
| [ALLOC-90](findings/allocator.md) | 2026-12-14 | Game consumption is the only source of drain without battery or stock: ~1.5 page/min (fresh menu), ~2.7 (post-run boot), ~4-5 (sleep menu). Sleep regrows the heap (re-sleep read at 0xb4000). The wait-lever: 10 s polls + log heartbeat, exit on the band, cap 25 min, the sleep gap (~24-36 pages) closes in ~5-9 min | measured |
| [ALLOC-89](findings/allocator.md) | 2026-12-14 | The small-cycle tail (64 Kio) is **refuted**: ~0.5 page/Mio against ~2 for the 7 Mio, flat from batch 2, no fixed component per cycle. Its 128 metadata trees starved the pin: 2/6 unqualified armed, 0/6 disarmed (causal n=1). Disarmed; do not re-arm without a chunk budget | measured |
| [ALLOC-88](findings/allocator.md) | 2026-12-14 | The evictable stock **IS** the previous parking: on a post-teardown boot, the clean cache of deleted files (~50 Mio) serves creates, the battery (~44 Mio) can never exhaust it, 48 cycles recycled then 7 always-keep, all flat at 0x50000. Parking lives only on boots without history (fresh/sleep); the drain survives teardown but is inextensible in place | measured |
| [ALLOC-87](findings/allocator.md) | 2026-12-14 | The save is the drain's battery: ~60 Mio free, and temporary save preparation refuses under ~12 Mio (`insufficient-save-free-space; bytes=5931008; requiredMoreThan=12582912`), STATE UNKNOWN, hard reboot. Per-cycle free-space guard (16 Mio, 4 Mio margin): no more starvation afterward, the verdict names the stop | measured |
| [ALLOC-86](findings/allocator.md) | 2026-12-14 | The create→delete **recycles to zero**: cycle 1 −28 pages, cycles 3-48 strictly flat, deferred delete returns serve the next create. A drain by parking is monotone by construction (12-28 pages per 7 Mio cycle, variance), deletion belongs only to post-run teardown, and only re-reading c3 per cycle makes the yield predictable | measured |
| [ALLOC-85](findings/allocator.md) | 2026-12-14 | The class-42 stock of the sleep boot exceeds **24 chunks**: 12 renames guarded behind the write burst + solver commit (flights 19-25 ms, all 0x202) carve no page. The wave dose (8 chunks) cannot empty a list 3× deeper; scratch has never carved fresh on sleep shots. Emptying would not suffice: the fresh carve would land on the order-1 heads of the sleep state. Operational note: an object moved onto a clone session does not reopen (table without slot return), and the game at the menu drains the sleep window (~4-5 pages/min) | measured |
| [ALLOC-84](findings/allocator.md) | 2026-12-14 | 127 pages of class-2 pressure + 100 storage opens on a sleep boot: `c3` never moves, none of the 16 counters shows a carve, final drift is byte-identical. Opening a storage does not touch c3 (only the first read does). Burst B and the so1anum fork pressure are starved on sleep: no more payload lever. The selection policy is read in the module (corrected by ALLOC-68/T118), the remaining path is the runtime state (block layout, well depth, actor of the zone under V) | measured |
| [ALLOC-83](findings/allocator.md) | 2026-12-14 | The class-2 lever **does not reach** the c3 gauge: 12288 objects held (0x601c0 in c5) leave `c3=0x64000→0x64000` while the candidate carve takes `-0x18000` in the same window. The gauge responds to storage carves, not to the object flow: the saturation weapon can never reach its target, loose regime out of the payload's reach | measured |
| [ALLOC-82](findings/allocator.md) | 2026-12-11 | A class-42 chunk take is **invisible** to the free counter: `cmd 1009` only returns the heap bytes, so only a carved page moves it. Five short renames released one by one under a 29-31 ms commit never leave `±0xd0`, no `-0x330` nor `-0x660`: neither depth `f` nor the number of chunks held is readable through this path. Only reliable signature: the carve (`-0x1000`) | measured |
| [ALLOC-81](findings/allocator.md) | 2026-12-11 | Partition probe: a class-51 light on each population arena is served **cached 35 out of 35** times (7 arenas × 5 runs), at identical free level. The 20 sessions already held are 20 independent reserves never drawn, scope is not bounded by a single reserve's budget | measured |
| [ALLOC-80](findings/allocator.md) | 2026-12-11 | **Population is free in the room**: `pressureKeepBytes` refunds its cost to the keep, so the hold eats the difference and the window starts at the same level (40→20 groups: room 232→231, predicted +34 refuted). The room depends ONLY on `EARLY_KEEP_PAGES`. Geometry intact at 20 groups (3 exact ×5 runs, 4/5 victims), dose still with no measurable effect | measured |
| [ALLOC-79](findings/allocator.md) | 2026-12-11 | Class priming (180 lights opened then closed through the teardown path, level returned to the byte) before pass 1: aggregate over 8 runs: **6/8 fire the wave (75% against 40% without), 7/8 place a victim**, 7 fronts in 15 passes (49 to 228, median 130). Fisher p=0.29: clear direction, not established yet. The effect is an ATTAINABLE front, not an earlier one; the front at the end of the room still kills 1 run out of 8. Cost ~8 s, zero net bytes | measured |
| [ALLOC-78](findings/allocator.md) | 2026-12-11 | Correction of ALLOC-76: the mass close does not change the front RATE (17% ≈ 18%) but its INDEX, median 76 in pass 1, 58 in pass 2 (always preceded by a teardown), 0 and 0 in pass 3. That is the lever that matters, because a late front eats the wave margin (ALLOC-77). The hold releases nothing: it consumes | measured |
| [ALLOC-77](findings/allocator.md) | 2026-12-11 | 3-page pressure doubled (60→120, 17/20 sessions, room 215): the prediction "immediate front" fails (fronts at 46 and 228, none ≤20), rate 2/5 indistinguishable from 17%. Measured cost: a front at the end of the room costs 0xAC70 under the floor and kills the wave (`free=0x73190 < 0x78000`), planned margin 0x6000 too short. Room and pressure are paid in lights, 1:1 | measured |
| [ALLOC-76](findings/allocator.md) | 2026-12-10 | Room raised to 231 lights (short drain + keep 540): the mechanics work, conversion does NOT (231 cached without front; a certified crossing does not reduce the window stock). Controlled comparison: same free `0x217890`, run 1 drills 231 without front, run 2 front@13 -> victim + wave. The variable is the SHAPE of the bins, but the mass close is REFUTED as a lever: pass 2 (always preceded by a teardown) fronts at 17%, exactly the rate of pass 1 alone. Unidentified variable | measured |
| [ALLOC-75](findings/allocator.md) | 2026-12-10 | Success depends only on accessible stock against coverage: `S ≤ C` (the drain cancels out in the algebra, so the drain/hold/window split is indifferent); but the stock is PARTITIONED by session, run 1: drain front at 143 then the window serves 175 cached without front from another arena. Three runs of one boot: 143/76/175 lease, 247/0/146 lease, 276/0/117 front@70 -> victim + wave | measured |
| [ALLOC-74](findings/allocator.md) | 2026-12-10 | Freeze changes NOTHING: silence bench ~0.0 lights/s over 3 runs (14/15 threads paused) and the window gaps identically (175/172 cached, no-front, as without freeze), provision is not the game; a front is a CURSOR event on a bin, proven by our teardown (172 cached no-front -> front@36 after close/reopen). Run 2 flaw: crossing 399, the population pushes free under the window floor, 16 spins for nothing | measured |
| [ALLOC-72](findings/allocator.md) | 2026-12-10 | A wave charge is a NUMBER OF CHUNKS: `charge = n × 0x330 − 0xA0` over 343 measurements reconciled on 2026-12-14 (341 on n=3..13 + 2 at n=0; the original "345" was a double count, and the n=3 step is 0x8f0), and a page is worth 5 chunks + 0x10, so `cmd 1009` cannot distinguish "page + k chunks" from "k+5 chunks"; `[0x1500,0x2100]` covers n=7..10 while the aim accepts only one, so test `n == f + 9` and read the `Sweeping` lines, not the dose line | measured |
| [ALLOC-73](findings/allocator.md) | 2026-12-10 | `drain + hold + room = 394` lights to the light over 40 runs: a single budget, the crossing only moves the expense; drilling bounded at ~72/s and tap deducted at 68-73/s, the window loses a race on a tie, not a lack of budget (394→450 buys 0.8 s). Open: pass 1 provision (game versus unexhausted stock), settled by the silence bench | derived |
| [ALLOC-71](findings/allocator.md) | 2026-12-10 | The drain front is a RATE not a gate: ~42% at the end ≤ 199, ~16% ≥ 200, 0% ≥ 350 (125 early runs); each band has both outcomes, the 166 won AND lost the same day, the "196-265 never won" base of ALLOC-47 is refuted (wins at 208-313), no gate on the crossing, and "at the end" ≠ the goal (33 shots, all readback=original) | derived |
| [ALLOC-70](findings/allocator.md) | 2026-12-10 | A peak refusal (442 at the floor) heals WITHOUT a storm: full counter return at +2 ms (`stable`) but servable head ~64 at re-drain, the counter returns bytes, not service; the storm is no longer necessary for healing, and miss E persists out of band as in band | measured |
| [ALLOC-69](findings/allocator.md) | 2026-12-10 | Teardown returns everything at +2 ms (verdict `stable`, run 200522) and the next pass re-treadmills at the SAME cap (173 = its free floor), the treadmill is budget-vs-fill (≥ ~13 lights/s menu, low bound), not a landing; `CLOSE_SETTLE_FLOOR_MS` waits for nothing real on any channel, the "wait longer" track is dead by direct proof | measured |
| [ALLOC-68](findings/allocator.md) | 2026-12-10 | Extent selection is a best-fit on bins of **exact pages** 1..255: smallest bin ≥ request, LIFO head, split from the bottom with the residue reinserted at the head of the exact bin `S−R`; address and powers of two do not come into play before 256 pages. Corrects "smallest adequate order" (S2-FS-ALLOCATOR, T116) and T74.24. Consequence: a split plants its residue in front of every old block, and no counter reads the bins, a `settled` cannot separate the policies, the destination byte alone does | read |
| [ALLOC-67](findings/allocator.md) | 2026-12-10 | `cmd 1009` does not return a level: a one-sample bracket measures the difference of two minima, hence the `-0xfe0` of `single` and the `0xfe0` of the pin. `settledLevel` (two identical samples, 10 polls × 20 ms) is the only read of a level; applied to the carve/retire/fill/pin brackets, never to release (the settle would fall inside the wave's window), and `unread` instead of a refusal; the fork settles AND refuses | derived |
| [ALLOC-66](findings/allocator.md) | 2026-12-10 | The `0x4000` fill is not dosed by reads: 256 blocks read cost `0x18000` to the buffer manager (`c3`), `c5` sees none of it, `GROOM_FILL_BLOCKS` cannot dose through this path | measured |
| [ALLOC-65](findings/allocator.md) | 2026-12-10 | The fsp-srv session pool has no clean refusal: 38 sessions held (-0x1c0 each), the 39th killed the console with no error code | measured |
| [ALLOC-64](findings/allocator.md) | 2026-12-10 | The cmd 200 cap is ten objects per session and it is per session: a new arena opens the eleventh after `0x328e02` | measured |
| [ALLOC-63](findings/allocator.md) | 2026-12-10 | cmd 2 has no object cap (454 lights on ONE session, `drift=0x0`), but the front is NOT reproducible (268 then zero) and 454 is the arithmetic of the probe floor, arena rotation every ten lights is a cmd 200 artifact | measured |
| [ALLOC-62](findings/allocator.md) | 2026-12-10 | Session teardown: the return is complete in bytes and no page comes back, but servability is not reproducible (74-83% loss over 2 runs, 0% over 3): it is not a crossing lever, the mode belongs to the boot | measured |
| [ALLOC-61](findings/allocator.md) | 2026-12-10 | cmd 1009 returns the minimum free since the previous read: the rise of a close is full at +2 ms over 7 passes and 3 boots, the handoff's "400-500 ms deferred" is the counter interval, and the 3 s floor no longer has any measured basis | measured |
| [ALLOC-60](findings/allocator.md) | 2026-12-10 | Load window: the list request reads no content (no ReadFile in 0x21c000-0x223000, probes = OpenFile/GetFileSize/CloseFile); the churn in flight is double, coh icons (fresh IVFC stack per call, ALLOC-49 measured) and save headers parsed outside the list region, 0x4000 blocks freed at eviction; false drain completion by deferred closes = testable hypothesis | read |
| [ALLOC-59](findings/allocator.md) | 2026-12-09 | The CREST: the "standing" stock measured at 1-35 lights from the cap (the flats stopped exactly at the 440 bound, the treadmill re-ate our returns, slots emptied from the 1st run); law of 192 bytes: the hold-cure is dead (holding buys 192 o of net margin, ~730 would be needed, only game holds are profitable, paid out of window); the hostile boot did THE WHOLE CHAIN (194035: 3rd cycle -> crossing 363, hold skipped, front at 9, clean take 1, in-band dose, shot fired); PATTERN of parking: 1st line 0/5, 2nd 5/5 full (×3 runs) | measured |
| [ALLOC-58](findings/allocator.md) | 2026-12-09 | Fresh boot: the deep retry HEALED in-run (372 without front -> 500 ms poll -> 3 s storm -> crossing at 245, the storm shaved ~127 off the head); the take loop converted both families (0x8100→clean take 2 0x10; clean take 1 0x140); the wave ran with FULL parking 5/5 (first time) but off-band dose -> hit=-1, readback=original (WAVE-24: sits 1/8); crash at wave launch on the 2nd run (~1/10 boots, the known fragile zone) | measured |
| [ALLOC-57](findings/allocator.md) | 2026-12-09 | 2 sends on the 1.5 h churned boot: the deep retry is bounded by the STORM and the storm by the game BACKLOG, idle menu -> lean storm -> the re-drain re-eats our 372 returns without touching a slot; the poll is validated (batch pass, 0x3a1340) and the order fixed (poll = landing signal, THEN the storm); healing 145 decoded = recycled head (142+3), fresh lake ~412; refusal distinguishes the two regimes (return once, then reboot) | measured |
| [ALLOC-56](findings/allocator.md) | 2026-12-09 | 8 runs 2 boots: the early chain GRADUATED end to end (165849: hold pays, boundary e3:78, multi-anchor holds, recycle YES 0x140, wave FIRED, trigger launched), placement is RESOLVED; the missed shot is WAVE-24 (guards 0/2 parked, drainers 4/4); the recycle gate proven on 3 reads (fresh 0x8100 rejected, between 0x2c40 rejected, recycled 0x140 accepted); c3 = the game's churn (0x70000→0x1bd8000 in 6 s); the entry lake varies EVEN on full reboot (26/94/105 + a deep-372); chained runs are valid (drift=0 on 4 consecutive runs) | measured |
| [ALLOC-55](findings/allocator.md) | 2026-12-09 | Route 1.1 (3 boots): the lake makes ~400±50 chunks WHATEVER the crossing (11→444, 26→425, 117→386), a fixed tax ~3 Mo; frames eat at ~70/s NOT 640 (the server serializes the opens of a batch, timestamps 0.9 s/64) → the window race is 1.5-2× typically over budget, the only front was a second of silent tap; the 1.1 loop + the DEEP BOOT guard worked as designed; consequence: the hold pays the lake BY CONSTRUCTION (eating above the keep = its real job), the right order is hold → device P → window → wave, the "window is cheap" economics was an illusion at the lake level | measured |
| [ALLOC-54](findings/allocator.md) | 2026-12-09 | Coarse ec solver (log 162916): the lake makes ≥334 lights (~2.3 Mo) INDEPENDENT of the crossing (25→192, 117→334, the crossing empties another stock); the loop almost closed, e3 front at 52 (+0x5e90) after the re-eating of e1 returns, returns land in ~2 s (e2 read the flat free); recycle missed by a PIECE (the anchor took a chunk from the tap at ~40/s -> span killed -> fresh victim above -> check -> gate rejected ✓); budget law: lake + slack ≈ all the window's free, the coarse floor must leave the runway to the fine | measured |
| [ALLOC-53](findings/allocator.md) | 2026-12-09 | EARLY_VICTIM solver (3 boots): the device holds (retire/single/children exact ×3, P full at the head, cleanup drift=0) BUT the serial mini never empties the class-51 cache, 576 lights, zero front, EXACT consumption 192 × 0x1BC0 = 0x154000 per boot, all served cached, zero page engraved; the free counter COUNTS cached services (−0x1B48/light), the front = the span's pages on top; supply = the drain's echo + the non-pausable resistant one (~74 lights/s sustained); the late chain emptied this lake as a side effect (its hold held 300-480 lights), the measured route: coarse drain in native frames pointed at the window, then the fine mini + recycling | measured |
| [ALLOC-52](findings/allocator.md) | 2026-12-09 | Early-victim probe (3 boots, signs corrected): the window of the FIRST crossing cannot hold the fresh victim, the deferred queue refills the cache in tens of ms (victim = construction without pages ×3) and the class-42 slab never dries serially (24 opens held, +0x2c0 each, no page event; spawn carve=0x0 empty movers ×3); fresh victim measured ONCE in the window of a MINI-front (pages + c6-0x200, ~0x5fe0, run 153707 E2); carving P requires the wave's parking -> step 2; the c5-0x1b30/c6-0x200 signature is the construction cost, the fresh marker = the pages (corrects ALLOC-49); game reboot ≠ measurement reboot (81 → 259/283) | measured |
| [ALLOC-51](findings/allocator.md) | 2026-12-09 | Early-victim probe: the window racer is bigger than the model, frees land in the hooks (opens=-0x1080 in ~50 ms) and the non-pausable resistant one deposits under freeze faster than the retry mini-drain empties (32 lights without front, 2 runs); a CHAINED boot inherits the previous stock (fresh crossing 7 → 230 → 372 floor-stop ×3): a measurement boot = a reboot | measured |
| [ALLOC-50](findings/allocator.md) | 2026-12-09 | The best arrival boot (crossing 32) still dies at the fill floor, ~60-65 lights short: the COMPLETELY landed echo is arithmetically unlivable (deficit ~0.8 Mo); the hidden variable = the LANDING SPEED of our echo (deferred queue cadence of the server), falsifies "arrival predicts stock"; free predictor = the mix crossing (38 losing / 12 winning); options: grind (9 s/boot), slim the ~8000 reservations, redesign fork | measured |
| [ALLOC-49](findings/allocator.md) | 2026-12-09 | ROM probe: cmd 0xC8 = a NEW object per call (cold-cold, -0x1B30 x2, the exact signature of our victims), REAL coh churn, pin DEAD (nothing persistent), T128 falsified for the cmd-200 family; authorization granted; the filter absorbs | measured |
| [ALLOC-47](findings/allocator.md) | 2026-12-09 | Echo curve: SUB-SECOND lag (>=24 chunks at 0.3 s from crossing), the re-drain is dead by measurement; arrival PREDICTS stock (38->12 win, 163->103, 265->>=112 lose): one variable, server congestion (corroborated by ALLOC-48/T126), proposed admission control (~130) | measured, admission control refuted by ALLOC-71 (wins at 208-313, no gate on the crossing) |
| [ALLOC-48](findings/allocator.md) | 2026-12-09 | Menu regime without an IVFC component (F81): the list request holds only classes 3/4/7/20, the add-on is an init one-shot and `rom` holds the stack, the refcount lever is not armable from the menu | read |
| [ALLOC-46](findings/allocator.md) | 2026-12-09 | Attribution run: movers closed at the page level (nothing external); arithmetic points to the echo of our ~4600 opens (deferred returns, ~1/20), the mix runs short against its own echo; cures: pre-mix re-drain (2nd session for the cap), cut the volume | measured |
| [ALLOC-45](findings/allocator.md) | 2026-12-09 | Stillness bench by class: the frozen window is SILENT at rest, the resistant one is innocent, the pipeline deposit is ENDOGENOUS (our deferred returns); the fix lives in the pipeline order, not outside | measured, corrects the attribution of ALLOC-39/40/42/43 |
| [ALLOC-44](findings/allocator.md) | 2026-12-09 | PROTOCOL: no more cancel, the Gezine save launches no attempt; the narrative "storm = unwind of the cancel" (ALLOC-35/38) is historical; source of the deposit to re-attribute (boot/menu/save-list), static request retargeted (resolved by ALLOC-46) | operator statement |
| [ALLOC-43](findings/allocator.md) | 2026-12-09 | fsp-srv serializes cmd-1200: group parallelism is healthy but useless (~3.3 s server floor); fill race measured (R ~50/s, ~66 lights needed, cap 64 cut the line), cap 128, arrival lottery accepted | measured, attribution to the resistant one corrected by ALLOC-45 (endogenous deposit) |
| [ALLOC-42](findings/allocator.md) | 2026-12-09 | Pause of the resistant one refused forever (4 × 0xfa01, dead lever); first crossed mix + fill launched, died by cap 24 (not the floor), cap 64, the ~20/s x 1.2 s re-deposit is what the fill drains | measured, attribution to the resistant one corrected by ALLOC-45 |
| [ALLOC-41](findings/allocator.md) | 2026-12-09 | Group frames cut the JS half, not the server service (~2×, 5.2->4.3 s); stock ~155 versus budget ~91, decisive lever: retry the pause of the resistant one, parallelism is only worth ~3 s | measured |
| [ALLOC-40](findings/allocator.md) | 2026-12-09 | Grooming window 8.7 s of which groups 5.2 s: the resistant one's stock deposits in it (>=94 cold, >=159 hot versus budgets 108/159), PLACE-20 confirmed live, lever 1: groups in native, lever 2: starve the resistant one | measured, attribution to the resistant one corrected by ALLOC-45 |
| [ALLOC-39](findings/allocator.md) | 2026-12-09 | The freeze leaks through the resistant thread (0x2a81b6, rc 0xfa01): the FS state moves under freeze; the lead traps it in the unwind phase (mix 213/214 against 74 without lead), lead to reset to zero, thread to starve | measured, attribution corrected by ALLOC-45 (endogenous deposit, the thread is inert, STATE-34) |
| [ALLOC-38](findings/allocator.md) | 2026-12-09 | The loader decides the depth: cancel unloads the arena (fronts 133-150) or leaves it held (bare Gezine: 270-376); the storm is the in-flight unwind, measured >= 198 chunks x4 | measured, narrative "storm = unwind of the cancel" historicized by ALLOC-44 |
| [ALLOC-37](findings/allocator.md) | 2026-12-09 | Game-only reboot makes the entry front reliable (57-131 x4) but its aftermath kills the mix x4, the clock becomes the game's age again, the trough is to retest in this regime | measured |
| [ALLOC-36](findings/allocator.md) | 2026-12-09 | The A/B/C/D matrix refutes both clocks (A crosses at 126/132, B reads 372x2): lottery restored; the wall is the mix budget (needs 77-87+ against ~84-90); A2 goes to the sweep without freeze then hangs (4th hang, 1st without pause: the suspect is the wave machinery) | measured, refutes ALLOC-34's schedule and ALLOC-35's settle |
| [ALLOC-35](findings/allocator.md) | 2026-12-09 | Depth follows the settle of the cancelled persist: immediate send = 372 x3, +5 s = fronts at 73/206; the c7 arrival band fails; freeze during save flow hangs at native steps | measured, the law "the settle decides" is refuted by ALLOC-36 |
| [ALLOC-34](findings/allocator.md) | 2026-12-09 | The trough as a schedule does not hold: 61 / >=373 / >=373 at fixed timing, even 40 calm polls stay blind; only the arrival band predicts, only the drain measures | measured, "the arrival band predicts" is refuted by ALLOC-36 (low c7 blind too) |
| [ALLOC-33](findings/allocator.md) | 2026-12-09 | Polled c7 is a windowed rate, not a level: the gate fired on a lull (arena ≥ 372), and the post-drain freeze is safe (pause 14/15, clean resume, zero hang) | measured |
| [ALLOC-32](findings/allocator.md) | 2026-12-09 | The trough gate fires on c7=0x0 (shallow band, crossing at 61), and without freeze the mix loses against the pipeline ebb: 85 lights floor-stopped without front | measured |
| [ALLOC-31](findings/allocator.md) | 2026-12-08 | Save-load persists a deeper cache than the chat menu: persist is a bad depth lever | measured |
| [ALLOC-30](findings/allocator.md) | 2026-12-09 | A cmd 2 costs ~13.5 ms of serialized server work: the native batch changes nothing about the wall | measured |
| [ALLOC-29](findings/allocator.md) | 2026-12-08 | Cache depth is the game's lifetime: 125 chunks at immediate launch, more than 453 after five minutes | measured |
| [ALLOC-28](findings/allocator.md) | 2026-12-08 | Mode 3, tag and cursor: no internal rule allows skipping the class-51 inventory, the two creative tracks are closed | sourced |
| [ALLOC-27](findings/allocator.md) | 2026-12-08 | The spike pattern settles it: opening a storage consumes zero class-51 chunk, the 0x1B20 is not an array signature | measured |
| [ALLOC-26](findings/allocator.md) | 2026-12-08 | The IVFC construction is shared per mounted content: the multi-chunk drain by reopening does not exist | sourced |
| [ALLOC-25](findings/allocator.md) | 2026-12-08 | Content storages are a cycle, not a drain: 1 chunk per open, cap ~10 sessions, and closes return everything | measured |
| [ALLOC-24](findings/allocator.md) | 2026-12-08 | Emptied class-2 pages never return to the central heap through individual closes: the fork's law is session close | measured |
| [ALLOC-23](findings/allocator.md) | 2026-12-08 | The span class's arena is ~424 chunks and fixes the wave base at ~531 Ko: you pay the arena or the full sweep, not both | measured |
| [ALLOC-22](findings/allocator.md) | 2026-12-08 | The cheap inventory of the span class is deeper than the sustainable: 270 spans without a single page carve, the object cap bites before the bottom | measured |
| [ALLOC-21](findings/allocator.md) | 2026-12-09 | No command retains a class-42 chunk: OpenFile holds 0x28/0x40/0x138, the probe's six-open fill is inert on f | read |
| [ALLOC-20](findings/allocator.md) | 2026-12-08 | The slab page frees synchronously and parks at the buddy: used=5 unlinks and pins. "Parked" is refuted by ALLOC-68: the merged block is reinserted at the head of its bin; only a neighbor `≥ 0x100` pages is absorbed into the `≥ 256` bin | read, corrected by ALLOC-68 |
| [ALLOC-19](findings/allocator.md) | 2026-12-07 | The overflowing buffer stays class 42: the path copy of `0x353` is another allocation, class 43 | read |
| [ALLOC-18](findings/allocator.md) | 2026-12-07 | The carve does not make state reading safe: the `0x4000` cache block starts one page before the pool | measured |
| [ALLOC-17](findings/allocator.md) | 2026-12-07 | No `svcQueryProcessMemory` wrapper in the main text, the SDK or the FS module: the oracle route `#0x76` is closed | measured |
| [ALLOC-16](findings/allocator.md) | 2026-12-07 | The retained endpoint reads the heap, not the module image: class state remains out of reach | measured |
| [ALLOC-15](findings/allocator.md) | 2026-12-06 | Class-51 saturation carves well, but `c5` does not see it: global pool, 4 arrays/storage, hourly 18/19 transition | measured |
| [ALLOC-14](findings/allocator.md) | 2026-12-06 | Page return arrives at the next allocation, and fsp-srv caps at ~18 entries | unqualified |
| [ALLOC-13](findings/allocator.md) | 2026-12-05 | Switch 2 FS module analyzed: allocator, counters and placement formula | read |
| [ALLOC-12](findings/allocator.md) | 2026-12-05 | `cmd 400` returns a class-2 object: the N=1 brick exists on our build | measured |
| [ALLOC-11](findings/allocator.md) | 2026-12-05 | The class-2 page frees in a single IPC, and the owner costs 0x1c0 | measured |
| [ALLOC-10](findings/allocator.md) | 2026-12-04 | The block cost follows the number of calls, not the bytes | unqualified |
| [ALLOC-09](findings/allocator.md) | 2026-12-03 | Counter 3 is quantized at 0x4000 and the group of 59 never carves a slab | measured |
| [ALLOC-08](findings/allocator.md) | 2026-12-03 | fsp-srv is not single-threaded, and the shape gate becomes the mechanism | measured |
| [ALLOC-07](findings/allocator.md) | 2026-12-03 | The cost of a content storage is reversible, and the array is lazy | measured |
| [ALLOC-06](findings/allocator.md) | 2026-12-03 | N sweep: linear up to 30 blocks, cap at 35 | unqualified |
| [ALLOC-05](findings/allocator.md) | 2026-12-03 | The cap is per storage, and exhausting the pool grows it for good | measured |
| [ALLOC-04](findings/allocator.md) | 2026-12-02 | The L3.2 drain hits the cap of 9 concurrent storages | measured |
| [ALLOC-03](findings/allocator.md) | 2026-12-01 (date deduced from neighbors) | The size classes are known, and the pin does not go through a class | measured |
| [ALLOC-02](findings/allocator.md) | 2026-12-01 | The real shape of the cache entry | measured |
| [ALLOC-01](findings/allocator.md) | ? | Command 1200 follows the domain dispatcher per session | read |

## Wave behavior

| ID | Date | Fact | Status |
|---|---|---|---|
| [WAVE-48](findings/wave.md) | 2026-12-11 | 165 runs all on `core5`, grouped by the arming line: payload shot **14/140 = 10%** freezes, uniform in-frame release ~1/3 = 33%, in-frame **and** priority notch **7/13 = 54%**. Tested alone (`priosolo`), the notch does not freeze (0/3) and does not cost latency (`wakeUs=141`): in-frame release is the only established factor. Three runs do not distinguish 9% from 30%, so "no proof of harm". Never group by a post-shot field | measured |
| [WAVE-47](findings/wave.md) | 2026-12-11 | **Refuted**: `drains=` (lights opened at arming) does not separate frozen runs from clean runs over the day's 123 logs (medians 99 against 98, inverted tails). The 48/42 pair that motivated the hypothesis was a coincidence. Freezes group in time, which points back to the boot state | refuted |
| [WAVE-46](findings/wave.md) | 2026-12-11 | Multi-shot freezes on the run's **first** attempt as soon as `SWEEP_ATTEMPTS_PER_F >= 2`, despite waiting for completion bytes, the join and the last tick read. Removing the construction of the 4 drainers also freezes the first shot. The cause is not established: a freeze follows a parked run in 6 cases out of 12, against 20 out of 68 on clean runs (suggestive, not significant). One shot per execution remains the only measured safe form | measured |
| [WAVE-45](findings/wave.md) | 2026-12-11 | Last guard signals `FIRE_GATE` in its frame **and** trigger one notch below the guards (`scheduling=28,28,28,29`): `wakeUs` 10-27 µs over 3 runs, `parked=2/3`, zero freeze, against 165-283 µs through the payload and 2 freezes out of 3 at equal priority. The measured latency remains valid; the "production scheduling" safety is **refuted by WAVE-48** (in-frame release + notch: 7/13 = 54% freezes, the safe form is the payload shot at 10%) | measured, safety refuted by WAVE-48 |
| [WAVE-44](findings/wave.md) | 2026-12-11 | A guard handler's tenure stays at 250-305 µs whatever its path (absent or real file in the locked directory), its number (1-3) or its spacing, while the commit holds the mutex 13.8-25.8 ms. The rename returns `0x202` and does not wait for the lock. "Make the guard last longer" is not a lever | measured |
| [WAVE-43](findings/wave.md) | 2026-12-11 | `RELEASE_LEAD_NS = 15 ms` freezes the console at flush: the log stops at `drainers launched=1/1`, no `Sweeping` nor `Cleanup`. The guards allocate at flush, block on the save mutex, copies of the trigger queue, `cmd 10` waits for in-flight renames. The 2 ms lead is the only safe one | measured |
| [WAVE-42](findings/wave.md) | 2026-12-11 | Lowering the commit to `base + 1` does not move the trigger: the guards finish at 4.79/4.82 ms, the trigger leaves at 5.96 ms, `charges=0x8f0`/`dose=chunks` (page not carved) and the fire gate refuses (`path=blanked`, sends `0x2eea02`). The "lower the commit" path is negative | measured |
| [WAVE-41](findings/wave.md) | 2026-12-11 | `svcCreateThread` refuses the trigger at `base - 1` (`rc=0xe001`): the borrowed priority is the process floor. The trigger cannot go past the base; the commit must drop to `base + 1` or change core. The `prio1` run did not launch a trigger and its `readback=original` is trivial | measured |
| [WAVE-40](findings/wave.md) | 2026-12-11 | The 7-copy trigger starts **after** guard completion: `copyUs` starts at 4930/4653 µs while the guards finish at 4948/4906 and 4576/4555. The 7 sends last only 0.32-0.59 ms, so the delay is the trigger thread start (~2.7 ms after the fire gate), not the duration of the copies | measured |
| [WAVE-39](findings/wave.md) | 2026-12-11 | **Banded release** is resolved: 128 `CloseObject` from three native workers, requests restored from a table, return the page in **1.6 ms** (8 slices of 200 µs, page delta 3/3). The host cost ~38 ms for the same block. The U4 obstacle of the saturation design falls | measured |
| [WAVE-38](findings/wave.md) | 2026-12-11 | A rename on an **absent path holds its chunk ~2 ms**; the loop that measures it (2 ms sleep + counter read ~2 ms) costs 4, so **a sequential saturation accumulates nothing**: each handler returns its chunk before the next launch. The commit hold (29-31 ms) is alive but inoperative here. Closes the intermediate state "drainer, read, drainer"; the guards hold 4.5-6.1 ms (WAVE-35) | measured |
| [WAVE-37](findings/wave.md) | 2026-12-12 | The fire gate refuses shots without dose (20 logs: `guard-completed`/`hold-closed`): blanked path, the kernel refuses before allocating, NO scratch requested, their `readback=original` is trivial and their `dose` reads only the wave (drainer+guards+commit). Exclude these runs from miss statistics; removed the "inversion certified by dose" reading from WAVE-36 | measured |
| [WAVE-36](findings/wave.md) | 2026-12-12 | The "flushed" gate (release just before cmd 10) blocks handler start until the end of flush: drainer served [24.9→26.3], guards started ~25.7 (doneUs 27.1-27.8), the aim requires the reverse order. The scratch/guards order is NOT settled (all three shots refused, WAVE-37). Revert done on 2026-12-12: `RELEASE_LEAD_NS` restored, back to the 12:39 choreography (the only proven one) | measured |
| [WAVE-35](findings/wave.md) | 2026-12-12 | Guard parking lives on the dirty state placed INSIDE the wave: the ARM=64/WAVE=0 form (warm session, 13:00) reads hold 0.28-0.43 ms, parked 0/3, dose=chunks 3/3, no carve, the arm dirty state dies during the pipeline (writeback), cmd 10 alone was already refuted (WAVE-24); the guards are served at 4.5-6.1 ms during the write flow, the flush never holds them. Restore `COMMIT_WAVE_WRITES`; the drainer is innocent (d0:1 at 100% is its design, its window [2.05 ; 3.4 ms] covers guard arrival) | measured |
| [WAVE-34](findings/wave.md) | 2026-12-11 | The "worker that never arms" was a byte-read bug: the poll read slots 0..count-1 while the composition writes at the drainer index (odd f: index 3, address 0x6b8 against 0x6a0 read). The workers armed perfectly well; the guards added the same day rested on a false measurement; the earlier freezes (WAVE-31) are not explained | measured |
| [WAVE-33](findings/wave.md) | 2026-12-11 | Workers share their frames between attempts: the frame of an abandoned attempt is rewritten under it (use-after-free, memset stack) and the day's three software errors all die one step after a reuse; pulsing the gate does not wake the drainer. The proof "the orphan validates the next attempt" is corrected by WAVE-34 (poll read bug) | measured + read, proof 1 corrected by WAVE-34 |
| [WAVE-30](findings/wave.md) | 2026-12-10 | The first attempt of a run loads 2 fewer chunks: `n = f+7` when cold, `n = f+9` as soon as an attempt preceded it (85 attempts at full parking), the single-shot config at f=0 leaves `0x660` under the aim in 16 shots, and 10 copies still fired at `n=f+9` all missed | derived |
| [WAVE-31](findings/wave.md) | 2026-12-11 | 4 chained runs on one boot: the first 3 fire and clean, the 4th (front@13, recycle in 2 takes) **freezes the console at `Launching the wave`** with no error line and no cleanup. Normal free (0x1da250). Provisional protocol: **3 runs per boot maximum** | measured (1 occurrence); the "worker not armed, guard `action=skip`" explanation is **corrected by WAVE-34** (poll read bug, the workers armed); the freezes remain unexplained |
| [WAVE-32](findings/wave.md) | 2026-12-11 | The day's 26 waves all run at **one attempt, `f=0`, 0 drainer** (`SWEEP_MAX_F = 0`). WAVE-30 consequence 1 says this config **cannot fire correctly** (always fires cold). The 35 `readback=original` are explained this way, not by placement. The one-line diff is already written in `DECISIVE-RUN-PROTOCOL.md` and never applied | measured |
| [WAVE-29](findings/wave.md) | 2026-12-10 | The dose is cleared: three in-band doses (`0x1c10,-0x80`, `0x1c10,0xc20`), three missed shots with a recycled victim (`0xc0`, `0x10`): the miss is upstream, and the two deciding addresses (victim descriptor, guard page) are read nowhere | measured |
| [WAVE-28](findings/wave.md) | 2026-12-09 | The doneUs measure parking: drainers served in ~2.4-3.3 ms, guards held by the burst up to 13-16 ms; the fully parked f=6 reads original, parking cleared | measured |
| [WAVE-27](findings/wave.md) | 2026-12-09 | Parking is a race of the arrival queue: the drainers (launched first) complete and return their chunks before the scratch, their f is cancelled; instrument doneUs in the sweep line | measured |
| [WAVE-26](findings/wave.md) | 2026-12-08 | Class-42 page return waits for nothing: the head-return probe reads window +0xB0, requests +0x0 | measured |
| [WAVE-25](findings/wave.md) | 2026-12-07 | The fork composition parks 2/2: 56 dirty writes folded into the commit, 14 ms hold | measured |
| [WAVE-24](findings/wave.md) | 2026-12-07 | The 200 µs lead changes nothing: the guards do not get behind the charge | measured |
| [WAVE-23](findings/wave.md) | 2026-12-07 | The block-only release returns exactly P, and the carve has only P under the span | measured |
| [WAVE-22](findings/wave.md) | 2026-12-06 | T2: opening 6 neighbors before the wave breaks the production alias | measured |
| [WAVE-21](findings/wave.md) | 2026-12-06 | The guard wave reads 0xCC0, and the fork gap does not work without its commit | measured |
| [WAVE-20](findings/wave.md) | 2026-12-04 | Cache conditioning breaks the trigger of copy waves | measured |
| [WAVE-19](findings/wave.md) | 2026-12-03 | Five server workers, so delays remain the only cross-session order | read |
| [WAVE-18](findings/wave.md) | 2026-12-03 | No counter sees the 0x330 chunks, and the wave returns its footprint | measured |
| [WAVE-17](findings/wave.md) | 2026-12-03 | The 0 µs trigger and the 0x600 floor give 8 aliases out of 8 | measured |
| [WAVE-16](findings/wave.md) | 2026-12-03 | One more IPC in the wave prelude costs aliases | measured |
| [WAVE-15](findings/wave.md) | 2026-12-03 | The pin cost and tick frequency are no longer constants | measured |
| [WAVE-14](findings/wave.md) | 2026-12-02 | The derived marker is inert on the calibrated build | measured |
| [WAVE-13](findings/wave.md) | 2026-12-02 | The wave composition is part of the calibration | measured |
| [WAVE-12](findings/wave.md) | 2026-12-02 | The race is required by the shape gate, not by chance | measured |
| [WAVE-11](findings/wave.md) | 2026-12-02 | The open trace fixes the run geometry | measured |
| [WAVE-10](findings/wave.md) | 2026-12-02 | Copy and address budgets are separate | measured |
| [WAVE-09](findings/wave.md) | 2026-12-02 | Five warmup waves: 4/6 alias-only | measured |
| [WAVE-08](findings/wave.md) | 2026-12-02 | Two warmup waves: second run 6/6 alias-only | measured |
| [WAVE-07](findings/wave.md) | 2026-11-30 | The alias costs twelve waves and the heap reaches it reproducibly | measured |
| [WAVE-06](findings/wave.md) | 2026-11-19 | Removing the fillers (W7, W8) → 100% success | unqualified |
| [WAVE-05](findings/wave.md) | 2026-11-19 | The 4 fragments are essential | unqualified |
| [WAVE-04](findings/wave.md) | 2026-11-19 | Pre-reserve the group before the candidate storage | unqualified |
| [WAVE-03](findings/wave.md) | ? | Wave caps are per prefix, not per attempt | measured |
| [WAVE-02](findings/wave.md) | ? | Wave concurrency cannot be removed, only bounded | measured |
| [WAVE-01](findings/wave.md) | ? | The wave is already qualified without marker, and the lock is the data | unqualified |

## Cache alias

| ID | Date | Fact | Status |
|---|---|---|---|
| [ALIAS-47](findings/alias.md) | 2026-12-13 | An `aliased` readback proves the shot geometry, so a failure of the address step does not refute it: the loop freezes the config index and replays the same configuration twice (`HIT_REPLAY_ATTEMPTS = 2`) before the sweep resumes. Before, `LADDER_STOP_AFTER_HIT` stopped the run on this case | hypothesis |
| [ALIAS-46](findings/alias.md) | 2026-12-13 | **Measured**: holding the burst until cleanup aligns the header geometry with the alias -> `bucket period=passed`, `Address: passed`, **`USER STORAGE ACCESS VERIFIED`**, PID 1 promoted, user storage opened. Premature release shifted the header by `0x1000` | measured |
| [ALIAS-45](findings/alias.md) | 2026-12-13 | The full chain stops at bucket period qualification, **systematic on three fresh boots**. The readback at `0x28000` returns payload bytes (`42fc…`) and not the prime (`5000…`): the descriptor index is right, the delta is not. **Corrected by ALIAS-46**: the burst was released before the address headers, the `0x1000` shift explains the delta, holding the burst until cleanup qualifies the period and the chain passes (USER STORAGE ACCESS VERIFIED) | measured ×3, corrected by ALIAS-46 |
| [ALIAS-44](findings/alias.md) | 2026-12-10 | Reading `cmd 1009` between the two guard gates (JS) breaks parking: the second rename arrives in a hole between two blocks of the commit | measured |
| [ALIAS-43](findings/alias.md) | 2026-12-10 | Two healthy waves with fan-out 8 and protected hole: 0/8 aliased, 0/8 changed | measured |
| [ALIAS-42](findings/alias.md) | 2026-12-10 | The class-51 span is 3 pages and 8 chunks: the fan-out covers 8, and `k = 1` remains valid thanks to release | derived |
| [ALIAS-41](findings/alias.md) | 2026-12-10 | The seven copies reach the service and return the same CMIF result: the miss is downstream of the send | measured |
| [ALIAS-40](findings/alias.md) | 2026-12-10 | The readback reads two slices of the content storage: the constant pair is expected, the oracle already said `aliased` 431 times | measured |
| [ALIAS-39](findings/alias.md) | 2026-12-09 | The victim is alive and the alias still misses: single wall = the placement of nameVictim (the mix front chunk, not P+0x1000); the fix is the fill of PLACE-19, the "already coded in probe-loop" reference was premature, this file never existed, the code lives in the solver era | measured |
| [ALIAS-38](findings/alias.md) | 2026-12-09 | First full run end to end without hang: sweep f=6..0 healthy, readback=original x9, the alias now depends only on the victim chain (alive? placed where the aim writes?) | measured |
| [ALIAS-37](findings/alias.md) | 2026-12-04 | The alias lands in no readable array | measured |
| [ALIAS-36](findings/alias.md) | 2026-12-04 | (merged) The byte-level differential closes the window hole | measured |
| [ALIAS-35](findings/alias.md) | 2026-12-04 | Two held drains shift the alias deterministically, without dirtying anything | measured |
| [ALIAS-34](findings/alias.md) | 2026-12-02 | The canary holds the pin window, the bottleneck is too short to replace it | measured |
| [ALIAS-33](findings/alias.md) | 2026-12-02 | An alias miss touches no primed descriptor | measured |
| [ALIAS-32](findings/alias.md) | 2026-12-01 | The alias key must be aligned on the 0x4000 block | measured |
| [ALIAS-31](findings/alias.md) | 2026-12-01 | The blocker is bucket qualification, plus the alias | measured |
| [ALIAS-30](findings/alias.md) | 2026-12-01 | The cache floor was the only cause of `pre-release` rejections | measured |
| [ALIAS-29](findings/alias.md) | 2026-12-01 | The readback reads the ten slots and always returns slot 0 | measured |
| [ALIAS-28](findings/alias.md) | 2026-12-01 | Discovery is blind by coverage, not by eviction | measured |
| [ALIAS-27](findings/alias.md) | 2026-12-01 | The array pre-filter rejects the alias array itself | measured |
| [ALIAS-26](findings/alias.md) | 2026-12-01 | `pre-release` measures window churn, not group retention | corrected |
| [ALIAS-25](findings/alias.md) | 2026-12-01 | The marker cannot exceed 0x27EE with this geometry | hypothesis |
| [ALIAS-24](findings/alias.md) | 2026-12-01 | A probe at offset 0 after the first copy step cannot discriminate | derived |
| [ALIAS-23](findings/alias.md) | 2026-12-01 | (merged) In direct alias mode, the pin costs exactly 0x1B30 of free heap | measured |
| [ALIAS-22](findings/alias.md) | 2026-12-01 | Moving the prefix requires pre-priming the descriptors | measured |
| [ALIAS-21](findings/alias.md) | 2026-11-30 | The canary does not discriminate the offset; the readback does | measured |
| [ALIAS-20](findings/alias.md) | 2026-11-30 | (merged) The content read does not see the canary flip | measured |
| [ALIAS-19](findings/alias.md) | 2026-11-30 | (merged) In direct mode, no offset in [0x0800, 0x27C0] produces the alias | measured |
| [ALIAS-18](findings/alias.md) | 2026-11-30 | (merged) The cross-read clears the offset and the handle, not the allocation order | measured |
| [ALIAS-17](findings/alias.md) | 2026-11-30 | Allocation order was the cause, not the offset | measured |
| [ALIAS-16](findings/alias.md) | 2026-11-30 | The scale is derived from MARKER_OFFSET and the pin cost | corrected |
| [ALIAS-15](findings/alias.md) | 2026-11-30 | The alias in direct mode is not reproducible from one launch to the next | measured |
| [ALIAS-14](findings/alias.md) | 2026-11-30 | Direct costs ten times more per successful alias | measured |
| [ALIAS-13](findings/alias.md) | 2026-11-30 | (merged) What the logs cannot say: the return code of the copied path | measured |
| [ALIAS-12](findings/alias.md) | 2026-11-30 | The FS did not refuse the copies: the return is nominal | measured |
| [ALIAS-11](findings/alias.md) | 2026-11-30 | The warmup was the mechanics, not the canary gate | measured |
| [ALIAS-10](findings/alias.md) | 2026-11-30 | The copy plan does not lose its waves over time | measured |
| [ALIAS-09](findings/alias.md) | 2026-11-30 | A prefix at g lands on descriptor k if g = d + 0x90k | corrected |
| [ALIAS-08](findings/alias.md) | 2026-11-30 | (merged) Fix: `preReleaseUsed` measures window churn | measured |
| [ALIAS-07](findings/alias.md) | 2026-11-30 | Direct mode passes 3/3 without a campaign | measured |
| [ALIAS-06](findings/alias.md) | 2026-11-30 | Capture window: one score, zero IPC, zero decision | measured |
| [ALIAS-05](findings/alias.md) | 2026-11-30 | (merged) First reference of window score | measured |
| [ALIAS-04](findings/alias.md) | 2026-11-30 | The window does not contain the cache descriptors | measured |
| [ALIAS-03](findings/alias.md) | 2026-11-30 | The window gate rejects before the field gate | fix |
| [ALIAS-02](findings/alias.md) | ? | The poison false positive in `alias.mjs` commits the dirty state | unqualified |
| [ALIAS-01](findings/alias.md) | ? | The window score does not discriminate | measured |

## Boot state and degradation

| ID | Date | Fact | Status |
|---|---|---|---|
| [STATE-40](findings/state.md) | 2026-12-10 | Without freeze, 3 chained runs come out clean (3/3 `Executed successfully`, no hang) and the entry reads `0x3A15C0` exactly three times: the canonical plateau is the idle-menu parking, not a freeze artifact; the wave wall is unchanged (1 run arms, 2 drool) | measured |
| [STATE-39](findings/state.md) | 2026-12-09 | AutoSaveFrequency 0 disables autosave (UserOptions.txt, not AppOptions.txt); scheduler 0x20d300 returns if < 1; the LDN installer patches it | read |
| [STATE-38](findings/state.md) | 2026-12-09 | UI/Modding logs are active by default and target the save data (or the cache): the 8 MiB dirty budget can be shared with the logs; `EnableLogCollection 0` only cuts the attachment to bug reports | read |
| [STATE-37](findings/state.md) | 2026-12-10 | The victim fill is a measured budget consumer: ~30 lights after a mix of 73, 292 only financed 28, tail restored to 324 | measured |
| [STATE-36](findings/state.md) | 2026-12-09 | The crossing follows the measured law inventory < budget (16 runs); the dominant term is our own placement (>=130 cap-blind); retained path: phase-rolling acquisition loop, retry even on an entry drain without front (operator decision, contrary prediction recorded). The loop was never implemented (plan in archives); the path that replaced it is the burst ladder (PLACE-45/46) | measured + direction |
| [STATE-35](findings/state.md) | 2026-12-09 | Idle on the HOME menu counts in the trough: entry 25 on a fast send after a long pause outside the game; the wait can be passive, but the mix inventory (3b) remains decoupled from boot depth | measured |
| [STATE-41](findings/state.md) | 2026-12-13 | Thread freezing enters the chain behind `FREEZE_GAME_THREADS`: wrappers `svcGetThreadId` 0x25 and `svcSetThreadActivity` 0x32 found by `svc #imm ; ret` scan, shared walk with `borrowThreadScheduling`, thaw on all paths (promotion, copy, `finally`). Measured (session `freeze2`): 14 of 16 threads paused, 1 busy (`0x2a81b6` prio 59, the December resistant one), 14/14 returned, waves identical to the number; `svcGetThreadId` absent from this build, the design rests on `ResultBusy`. First published under ID STATE-35 by collision, renumbered to STATE-41 | measured |
| [STATE-34](findings/state.md) | 2026-12-09 | The frozen window is flat and the resistant thread (prio 59, c5, rc 0xfa01) is inert; attributing the mix's ~73 chunks to the 6r is refuted by the measured reordering: the need remains 44-117, unattributed | corrected |
| [STATE-33](findings/state.md) | 2026-12-09 | A freeze placed cold crosses the entire chain: 7 attempts, shot, resume, cleanup, but the arena still fills with ~73 chunks during the frozen pipeline | measured |
| [STATE-32](findings/state.md) | 2026-12-09 | The smoke menu empties the arena: idle time gives the lowest fronts (34, 27, 37), activity digs it (boot, transitions, persist 371+) | measured |
| [STATE-31](findings/state.md) | 2026-12-09 | Two drains, one inventory: the entry consumes 71/189/293, the mix finds 75/83/87 eight seconds later | measured |
| [STATE-30](findings/state.md) | 2026-12-09 | The game's ebb releases ~10 class-51 chunks per second during the pipeline: the entry boundary is stale at the mix | measured |
| [STATE-29](findings/state.md) | 2026-12-04 | The relay and persist are cleared: the variable is the FS history | measured |
| [STATE-28](findings/state.md) | 2026-12-04 | Two boots at state=0x4000, opposite verdicts | measured |
| [STATE-27](findings/state.md) | 2026-12-04 | Sleep does not break the alias; 13 reads kill the copy window | measured |
| [STATE-26](findings/state.md) | 2026-12-04 | The dead band is innocent | measured |
| [STATE-25](findings/state.md) | 2026-12-04 | c5 separates failing user boots from their own successes | measured |
| [STATE-24](findings/state.md) | 2026-12-04 | The users' miss is clean; holding our objects produces the collision | measured |
| [STATE-23](findings/state.md) | 2026-12-04 | Closing the user boots case | unqualified |
| [STATE-22](findings/state.md) | 2026-12-04 | (merged) Our arms held more c5 heap than failing users | measured |
| [STATE-21](findings/state.md) | 2026-12-02 | A death mid-wave forces a hard reboot on relaunch | measured |
| [STATE-20](findings/state.md) | 2026-12-02 | The cost of a failure is not bounded by the sweep | measured |
| [STATE-19](findings/state.md) | 2026-12-02 | The churn floor is not causal | refuted |
| [STATE-18](findings/state.md) | 2026-11-30 | The free heap level drifts from one launch to the next | measured |
| [STATE-17](findings/state.md) | 2026-11-30 | Bench instrumentation added after run 180616 | measured |
| [STATE-16](findings/state.md) | 2026-11-30 | It is the heap state that decides, not the pin in the wave | fix |
| [STATE-15](findings/state.md) | 2026-11-30 | The exploit degrades its own state | measured |
| [STATE-14](findings/state.md) | 2026-11-30 | (merged) History: the pin outside the wave | obsolete |
| [STATE-13](findings/state.md) | 2026-11-30 | The degraded state is not read in `pre-release` | refuted |
| [STATE-12](findings/state.md) | 2026-11-30 | State is a budget: a bench consumes it, a hard reboot returns it | measured |
| [STATE-11](findings/state.md) | 2026-11-30 | Direct mode is a measurement tool, not a shorter path | measured |
| [STATE-10](findings/state.md) | 2026-11-30 | State instrumentation: seven lines, zero extra IPC | measured |
| [STATE-09](findings/state.md) | 2026-11-30 | The state threshold is bounded at 0xe0000 | measured |
| [STATE-08](findings/state.md) | 2026-11-30 | Two freezes over eleven direct launches, all in a wave | measured |
| [STATE-07](findings/state.md) | 2026-11-30 | Phase markers name the blockage | measured |
| [STATE-06](findings/state.md) | 2026-11-30 | A freeze also costs the next launch's attempt | measured |
| [STATE-05](findings/state.md) | 2026-11-30 | Low floor in production: PID 1 on the first attempt, perfect copy plan | measured |
| [STATE-04](findings/state.md) | 2026-11-30 | Two freezes out of two fall at warmup wave 2 | measured |
| [STATE-03](findings/state.md) | 2026-11-30 | The low floor fails in some states, and the readback guard did its job | measured |
| [STATE-02](findings/state.md) | 2026-11-30 | Rising floor: the cheap arm suffices in the happy case | measured |
| [STATE-01](findings/state.md) | ? | The low floor without a guard is not a safety gain | derived |

## Buffer placement and d geometry

| ID | Date | Fact | Status |
|---|---|---|---|
| [PLACE-47](findings/placement.md) | 2026-12-14 | Sleep drains through the **FS consumption of region A**, and the hit validates the state, not the force: the game at the menu does ~1.5 page/min, but the probes' create/commit cycles did ~22/min, three quarters of the descent came from probe traffic. Passive: idle 60-90 min. Fast: an "active drain" arm through commit cycles (n=1 in favor, the hit followed a state drained this way; PLACE-37 had refuted the opens+reads mechanics) | measured, corrected |
| [PLACE-46](findings/placement.md) | 2026-12-13 | **The sweep climbs on complete proof**: an under-delivered wave places its buffer farther from the array, so its short proves that the dose was small, not that the run is big; 700 waves out of 4181 (16.7%) and 462 attempts out of 1268 (36.4%) carry at least one. Climbing requires a complete copy **and** at least one full-dose wave. Coverage raised to `Z = 7` with `B=5`, with `LADDER_CONFIRM_SHORTS = 6`: a climb after 5 shorts would give `(B=5, 0x1670)`, which crosses a proven 7-run | derived |
| [PLACE-48](findings/placement.md) | 2026-12-13 | Two boots with SD removed, two different Z (Z=2 hits at `burst=0`, Z=3 misses then hits at `burst=1`): neither the SD nor sleep nor the free level explains Z, the sweep must search on each attempt. Carries the correction of PLACE-31: `0x1670`/`0x2670` are expressible in multi-piece, not every aim is `N=1` | measured |
| [PLACE-45](findings/placement.md) | 2026-12-13 | **A burst after a hit is the only way to get under the dose**: the hit falls at `B = Z−2`, the over-carve at `B = Z−1`. The loop stopped the run on a hit only if promotion proved it, so an alias whose address phase failed fired `B+1`. `planNextAttemptConfig` now holds the index on a hit and on any verdict that is not a full short; the 1-page run remains, which over-carves on the first shot | derived |
| [PLACE-44](findings/placement.md) | 2026-12-13 | A large heap **hits**: `before-alias=0x74000` (29 blocks) and hit at `burst=1`, `REGIME` footprint identical between the attempt that misses and the one that hits. The loose regime changes the distribution of Z, it does not forbid it; the gate removed the same day would have refused this hit | measured |
| [PLACE-43](findings/placement.md) | 2026-12-13 | **Freeze works**: it was the one-second wait at arrival that broke everything. Without it and frozen, two fresh boots (normal radios then airplane mode+WiFi) → short `burst=0` then **hit at `burst=1`** each time, `FREEZE 14/16` and `THAW 14/14`. Freezing an already-churned heap freezes a layout the aim does not know | measured ×3, one of them with freeze **disarmed** (production config) |
| [PLACE-41](findings/placement.md) | 2026-12-13 | Freezing **before the pin** changes counter placement without changing their values: `REGIME` identical, same margins, same trigger, and the unfrozen one hits at `burst=1` in the open while the frozen one misses the six notches | measured, conclusion overturned by PLACE-43 (the culprit was the one-second wait) |
| [PLACE-40](findings/placement.md) | 2026-12-13 | Game frozen (14 threads paused, 1 busy), `before-alias=0x4000`, and **6 missed shots** from `burst=0` to `burst=4` + control: freeze does not place the array. Transparent to waves (`pre=0x4630`, `trigger=0x2eec02`), stability, not placement | measured |
| [PLACE-39](findings/placement.md) | 2026-12-13 | **Corrected**: a fresh session with WiFi active reads `start=0x14000` and hits at `burst=1`. The original conclusion ("the network transition does not release the heap") was wrong: the Switch airplane mode can keep WiFi, so the run never had a transition. The test with WiFi actually cut remains to be done | measured |
| [PLACE-42](findings/placement.md) | 2026-12-13 | Freeze is incompatible with the aim **when it lands after the second of wait** at arrival: 3 fresh boots, 18 frozen attempts, 0 hit, with `pre=0x4630`, `dose=4/4`, `trigger=0x2eec02`. The position (`start` or `alias-entry`) changes nothing, it is the copy environment, not the pin. PLACE-43 reconciled freeze and aim (`ARRIVAL_SETTLE_MS = 0`); freeze has been **armed in production** since (c042f8b) | measured, corrected by PLACE-43 |
| [PLACE-38](findings/placement.md) | 2026-12-13 | The loose regime comes from **sleep**, not from boot: a plain reboot does not show it, a boot with SD + sleep opens the page-heap (`start` 0x14000 → 0x98000, `before-alias` 1 → 22 blocks) and the state persists the whole session. Precondition: a fresh game session; the regime gate detected this regime and stopped the run (removed since, `1b22264`), the `REGIME` line remains a diagnostic | measured |
| [PLACE-37](findings/placement.md) | 2026-12-13 | Six held drains bring `before-alias` back to **0x4000**, the exact footprint of the seven shots that hit, and the shot at 0x670 still misses (7/7 steps, readback returned). The level is therefore not the lever: it is a correlate of the layout, and the drain moves V without controlling it. The pool grows by the way (`start` 0x98000 → 0xd0000) | measured |
| [PLACE-36](findings/placement.md) | 2026-12-13 | The `held` drain (4 storages) tightens the heap **without breaking the window**: `before-alias` 0x58000 → 0x14000, waves accepted, canary intact, copy absent from drains (identical digests). But 0/6 shots: the boots that hit read **one** free block, not five, and the drain moves V. The drain is the right level lever, not sufficient yet: at five storages (`before-alias=0x18000`, six blocks) the response is not monotone and nothing hits yet | measured |
| [PLACE-35](findings/placement.md) | 2026-12-13 | Conditioning by cache reads tightens the heap (`before-alias` 0x58000 → 0x38000) but **breaks the wave window**: `pre` drops from 0x4630 to 0x620, `window` rejects 5 waves per step, negative margin, non-canonical trigger `0x2eea02`, zero copy over six attempts. The lever is not neutral, it evicts the cache window the copy exploits. The object levers (drain) remain | measured |
| [PLACE-34](findings/placement.md) | 2026-12-13 | A boot on a loose heap (`before-alias=0x58000` ≈ 88 pages, against `0x4000` on the seven shots that hit) fails at **all** shots: burst 0,1,2,3,4,6,8 then control `0x1670`, eight `miss=total`, canary intact. Eight loaded pages do not move `d` by a byte, bursts eat fragments of a page, not the zone. So burst is a fine knob **inside** the conditioned regime, not a substitute for conditioning: the entry condition is `before-alias ≈ 0x4000`, and it is `CONDITION_TARGET_SCHEDULE` (empty) that must establish it | measured, rule and remedy corrected by PLACE-44 (a large heap hits) and PLACE-35 (conditioning breaks the window) |
| [PLACE-33](findings/placement.md) | 2026-12-13 | A class-2 page held before the group of 59 (`charged=0x1000`) makes `0x670` alias, and **the controlled A/B exists in a single boot**: on a different heap (free 0xb8000 instead of 0x14000, unidentified origin), `burst=0` returns `miss=total` then `burst=1` aliases, same heap, same aim, same dose. Balance: 7 shots, 7 hits. Two boots **with the same configuration** (SD removed) gave Z=2 (`burst=0` hits) and Z=3 (`burst=0` misses, `burst=1` hits), at the same free level `start`: Z varies from boot to boot and is not correlated with the free level, so the sweep must search on each attempt instead of measuring once. The group moves no page (`copy-group · pages=none`), so ALLOC-09 describes this path and not §4.1 of the allocator report. `0x670` exactly proves that the removed page is the lowest of the run (the buddy serves from the bottom, and best-fit makes the small run pass under V before the large free blocks) | measured |
| [PLACE-32](findings/placement.md) | 2026-12-13 | `0x670` fired three times on one boot (delivered ladder, 4 guards, 2-piece payload) returns three `miss=total`, short shot, Z = 3 pages, then `0x1670` aliases on the next attempt: the calibrated placement holds, so the miss at `0x670` is neither a degraded boot nor a dose problem. The shorter payload (one piece instead of two, one fewer class-54 slab) does not move Z; the only remaining lever is the class-2 burst that removes a page from the zone | measured |
| [PLACE-31](findings/placement.md) | 2026-12-11 | The danger of an aim is the `+0x20` start of a way (pointer + length of a valid entry), not crossing the array. Every distance is worth `N·0x10 mod 0x30`; every aim expressible by the trigger (`≤ 0xFED`) is `N=1`, so a cross against `N=1` starts at `+0x00` and a shot against `N≥2` is short: `0x340` is not the only safe aim, the family `0x340/0x670/0x940/0x9A0/0xC70/0xCD0/0xF40/0xFA0` is too. The first attempt is cold (`c=2`) → `0x9A0`; `0x340` is the hot aim (`c=4`). Non-over-carving bound `T ≤ 4`; short guard = class 41 (3 pages), so even dose | derived, "every aim ≤ 0xFED is N=1" corrected by PLACE-48 (the multi-piece transport carries `0x1670`/`0x2670`); `0x9A0` is a proposed unimplemented setting, the first delivered rung is `0x670` |
| [PLACE-30](findings/placement.md) | 2026-12-10 | Recycling delivers the LIFO head, not an index: "chunk 0" holds only because the boundary is the open read `front`, so it is the one that engraved a new slab whose cursor starts at chunk 0. The fork has no `recycleVictimChunk`; the quoted sentence is our log. The aim lands on chunk 0 of class 51 at `P+0x1000`, not on a chunk 4 (`P+0x2800`): `c = 4` names the source in stride `0x330`. `describeSlab` on the array returns the index and would settle it | derived |
| [PLACE-29](findings/placement.md) | 2026-12-10 | The best-fit rule is correct; it is the chain order that violates it. A 0xD0 group (3 pages) opened between the pressure and the edge plants a residue of 1 or 2 pages at the head of the bin that the edge consults, and can cut the hole into 3+3: the edge and P no longer take the bottom of the hole, without any `settled` moving (pressure `0x29340`, groups `0x3c400`, edge `0x5e0`, all exact). Test: invert groups and pressure, at equal constants, `settled` identical, `readback` must become `changed` or `aliased` if the mechanism is the cause | derived |
| [PLACE-28](findings/placement.md) | 2026-12-10 | The fork's pin is ours: 128 `cmd 400` objects of 0x20, one page, `check(beforeFree - heldFree === 0x1000)`. `pinAllocationBytes` (`0x3530`) is the cost of a `cmd 200`, so 3.32 pages and not 6.6. And the page that release returns is the one from the 128 reservation objects, never the pin's: at the fork too the pin holds a second page, so `P + 0x1000` means the same thing on both sides | sourced |
| [PLACE-27](findings/placement.md) | 2026-12-10 | The best-fit law carried from the fork does not describe our geometry: three hole sizes (10, 6 pages), two edge placements, 40 then 100 pages of pressure, seven `geometry=proven` + `readback=original`. The device remains in place and exact to the chunk, but pressure is not the lever. The 15:56 crash is a wave teardown, not a shot | refuted, corrected by PLACE-29 |
| [PLACE-26](findings/placement.md) | 2026-12-10 | Audit of the early chain: faithful to its design (hold, 600 ms dust cover, multi-anchor, three takes, pass settles), but `single` does not discriminate by construction, the pin holds a page that release never uses (settled it reads `0x1000 page` well), the adjacency law is a best-fit bet without pressure, and f=0 is another one | derived |
| [PLACE-25](findings/placement.md) | 2026-12-10 | The enumerated synchronizer invariant: the permanent one must occupy the last slot of the page (127), the only index that keeps it in the first fresh page for the 128 entry states; index 64 held only up to 64 holes (63 states out of 128 lost the page, so P dissolved at retire) | derived |
| [PLACE-24](findings/placement.md) | 2026-12-10 | The adjacency gate exists and returns a verdict per attempt (`release`, `churn`, `clones`, `dose`, `parking`). The four opening attempts of the day's crosses are proven (apply=0xfa0, churn=0x0, clones=0x20, one page in the window, parked=2/2) and all four miss. The only remaining link, the victim slab above P, is therefore wrong on this build: the fabricated hole becomes necessary | derived |
| [PLACE-23](findings/placement.md) | 2026-12-10 | Two adjacencies in LIFO: the victim slab must be the page above P, and the guard page must be P; the pipeline drives only a CLASS free, so nothing forces them. Clean f=0 misses on the day's best boot (drain 18, hold 369 objects), and both repetitions return the same level `free=-0xb0`: a repetition buys nothing | derived |
| [PLACE-22](findings/placement.md) | 2026-12-09 | Early-victim probe: the window opens and the economics hold (crossing 7, ~3.7 Mo remaining, §7 confirmed) BUT the §10 line "6 opens + getentry → fresh page" is false without the volume: held opens NEVER dry the class-42 freelist (24 opens, +0x2c0, zero page event, the solver worked on a slab pre-dried by the wave's parking); the victim at the first crossing is served cached (the echo refills the cache) and the fresh victim lives in a MINI-front window (measured once, 153707 E2); the serial carve of P is structurally out of reach -> step 2 (parking) | measured |
| [PLACE-21](findings/placement.md) | 2026-12-09 | The fill→victim handoff was undefended: fill transients (lag ~0.3-1 s) could steal the LIFO head in the 30-50 ms window (~2-5%/boot, silent), 600 ms dust cover BEFORE the close (the gate goes before the release, never after); no counter reads the chunk level, the only readable defense = time; zero budget cost under freeze; the 6r→fill handoff keeps its page poll | measured |
| [PLACE-20](findings/placement.md) | 2026-12-09 | The design's arithmetic is audited on paper: the PLACE-18 literal asks for ~503 lights and is not financeable (hold cap 480, session cap 499), the built design fits the three regimes (session 409-421/499), the binding constraint is the mix budget on a deep boot (~31 lights against an ~80-chunk ebb), fix `GROOM_TAIL_PAGES` 292 → 324; a deep `crossing=none` is not a volume problem | derived |
| [PLACE-19](findings/placement.md) | 2026-12-09 | The aim has no window, and a moved 6r broke recycling: the victim is named by a mini-crossing after release | sourced |
| [PLACE-18](findings/placement.md) | 2026-12-08 | The fork places its victim by a LATE phase mix, not by an emptied bin | sourced |
| [PLACE-17](findings/placement.md) | 2026-12-08 | The victim by carve is dead on this build: the aim has no target | contested |
| [PLACE-16](findings/placement.md) | 2026-12-06 | The absolute floor and the dose sweep at fixed aim | measured |
| [PLACE-15](findings/placement.md) | 2026-12-05 | The ladder with two shorts holds 4/4 at 0x1670, and the hold spoke | measured |
| [PLACE-14](findings/placement.md) | 2026-12-05 | The dose floor: a shot that cannot go past the array | measured |
| [PLACE-13](findings/placement.md) | 2026-12-05 | Bench A validated: the dose moves the buffer, and the short shot frees roles | measured |
| [PLACE-12](findings/placement.md) | 2026-12-05 | The 0x340 floor at c = 14 is blocked by the pin | measured |
| [PLACE-11](findings/placement.md) | 2026-12-05 | The wave is driven by the guard dose, no longer by the aim | measured |
| [PLACE-10](findings/placement.md) | 2026-12-05 | The flip of d has a mechanism: rewriting the list head of class 0x330 | measured |
| [PLACE-09](findings/placement.md) | 2026-12-05 | Bench N caught a flip of d: one page, between two twin attempts | measured |
| [PLACE-08](findings/placement.md) | 2026-12-05 | Bench N run 2: zero second hit, and the calibrated aim misses isolated | measured |
| [PLACE-07](findings/placement.md) | 2026-12-05 | Bench N run 3 (pairs): mute boot, and the campaign balance closes on the dev console | measured |
| [PLACE-06](findings/placement.md) | 2026-12-05 | Direction retained after the N campaign: the short shot | measured |
| [PLACE-05](findings/placement.md) | 2026-12-05 | Short shot: the `k = 4` geometry is established, `N` is the unknown | measured |
| [PLACE-04](findings/placement.md) | 2026-12-05 | Short-shot reconnaissance run: N = 1 does not exist without building it | measured |
| [PLACE-03](findings/placement.md) | 2026-12-05 | The read in the wave works but does not move the array | measured |
| [PLACE-02](findings/placement.md) | 2026-12-05 | Path length does not fix `d`: `k = 4` is not the fragment count | measured |
| [PLACE-01](findings/placement.md) | 2026-12-03 | Aim above the calibrated one crashes, and chunk counting is not predictive | measured |

## From alias to PID 1

| ID | Date | Fact | Status |
|---|---|---|---|
| [PROMO-18](findings/promotion.md) | 2026-12-14 | **Third promotion, first on a generated state**: the v2 gate closes the airplane+manip off-band state (272 Mio of reads → settle → 3 pinned cycles → 0x40000 exact, the canonical pair), hit on attempt 2, discovery **live and responding** (thaw-at-copy proven in production), USER STORAGE VERIFIED, promoted in 7.4 s. The remaining piece: candidate response is a property of the state (the mute airplane state cleanly skipped promotion), the retry unit is the attempt, never the round | measured |
| [PROMO-17](findings/promotion.md) | 2026-12-14 | Second death of discovery under freeze: after a clean hit, the run dies **silently** in memory search preparation (log ends at `Preparing memory search...`, no cleanup, 14 threads stay frozen, hard reboot). Fixed the same evening: the promoted 09:01 run ran frozen, the discovery half under freeze is **1/3 flaky**, not dead; thaw-at-copy (FREEZE_THAW_AFTER="copy") reopens the live window | measured, corrected |
| [PROMO-16](findings/promotion.md) | 2026-12-14 | First full-chain run **frozen** to reach the address step: alias and period pass, root identity fails and the header stays dirty (`UNSAFE`, hard reboot); both known promotions ran unfrozen | measured (1 occurrence) |
| [PROMO-15](findings/promotion.md) | 2026-12-02 | First successful hardware retirement of the pre-promotion endpoint | measured |
| [PROMO-14](findings/promotion.md) | 2026-12-02 | The six-attempt pre-promotion mode can leave a dirty header | measured |
| [PROMO-13](findings/promotion.md) | 2026-12-01 | Temporary save assembly fails once per launch | unqualified |
| [PROMO-12](findings/promotion.md) | 2026-12-01 | Address step failure invalidated a dirty header and killed fsp-srv | measured |
| [PROMO-11](findings/promotion.md) | 2026-12-01 | Primed readback breaks promotion through the array signature | measured |
| [PROMO-10](findings/promotion.md) | 2026-12-01 | Priming becomes compatible with promotion again | measured |
| [PROMO-09](findings/promotion.md) | 2026-12-01 | Primed run of 2026-12-01 16:46: promotion still without pair | measured |
| [PROMO-08](findings/promotion.md) | 2026-12-01 | The blocker is the header, not the tail: arrays=0 | measured |
| [PROMO-07](findings/promotion.md) | 2026-12-01 | Promotion validated with the primed array | measured |
| [PROMO-06](findings/promotion.md) | 2026-11-30 | The full chain ran with the current config | measured |
| [PROMO-05](findings/promotion.md) | 2026-11-30 | Direct mode does the full chain on the first try, in 8.6 s | measured |
| [PROMO-04](findings/promotion.md) | 2026-11-30 | Second direct run: PID 1 again on the first try, 8.0 s | measured |
| [PROMO-03](findings/promotion.md) | 2026-11-30 | Third direct run: PID 1, but on the second attempt, and not because of the alias | measured |
| [PROMO-02](findings/promotion.md) | 2026-11-29 | Three deterministic safeguards for FS acquisition | measured |
| [PROMO-01](findings/promotion.md) | ? | The absence of a dirty flag does not prove the absence of write-back | read |

## Platform limits

| ID | Date | Fact | Status |
|---|---|---|---|
| [PLAT-14](findings/platform.md) | 2026-12-14 | cmd 200 left its storage id byte as the allocPage residue (two fresh boots: result-0 without handle); and `sendIPC` returns a **BigInt**, `0n !== 0`, a success read as failure. Fixed in the core: field written, transport as Number | measured |
| [PLAT-13](findings/platform.md) | 2026-12-14 | The payload **survives a sleep cycle**: the wait polls resumed after wake, `setTimeout` crosses suspend/resume, so "sleep then read again" protocols are possible (n=1) | measured |
| [PLAT-12](findings/platform.md) | 2026-12-14 | The first long `await` (60 s of log silence) killed the run **silently**: death between the guard cycle and the verdict, no `waiting` printed, the previous IPC clean. Suspects: loader dropping a mute stream, or a long yield outside JS context survival. Discipline: 10 s polls + log heartbeat per poll, never leave the stream mute for tens of seconds (n=1, to confirm) | measured |
| [PLAT-11](findings/platform.md) | 2026-12-13 | `get_backing_store` returns `[obj+0x30]+[obj+0x28]`, i.e. 0x23b4_0000_0000 above the buffer: `read64` and `read_buffer` on it kill the process. The real address is `[obj+0x28]` alone; a HIPC B descriptor cannot carry it (39 bits, 0xd401) | measured |
| [PLAT-10](findings/platform.md) | 2026-12-13 | The FSP root scan (634 787 `read64`, 1.4 s) drops to 0.3 s and 43 reads via `addrof`: `captureBuf` repointed in a `Uint32Array` and a `Uint8Array`, knowing that the external pointer is **per view** and not per buffer | measured |
| [PLAT-09](findings/platform.md) | 2026-12-13 | One log line costs a frame: 16.2 ms in `await` against 0.7 ms without, ~2.6 s of a 9.7 s run. The logger only yields the frame once every 250 ms → 0.6 ms/line measured; end-to-end run 9.7 s → 6.0 s | measured |
| [PLAT-08](findings/platform.md) | 2026-12-09 | Pause primitives are qualified at runtime: the three static wrappers are read instruction by instruction, and the nn:os list holds 15 threads on 6 cores | measured |
| [PLAT-07](findings/platform.md) | 2026-12-09 | Civ7 `main` makes no kernel call and its ExeFS carries neither relocations nor symbols: the game IPC is out of static reach | measured |
| [PLAT-06](findings/platform.md) | 2026-12-04 | The S2 firmware NCA is an unsupported NHR0 format: three layers before the S2 FS code | read |
| [PLAT-05](findings/platform.md) | 2026-12-02 | c3/canary decoding requires the Switch 2 FS binary, blocked at that date; the module has been accessible from memory since 2026-12-05 (ALLOC-13), the static NHR0 path remains closed (PLAT-06) | read, obsolete (ALLOC-13) |
| [PLAT-04](findings/platform.md) | 2026-11-24 | The shared IPC worker frame must be restored before each send | unqualified |
| [PLAT-03](findings/platform.md) | 2026-11-22 | The kernel is not in the NCA | unqualified |
| [PLAT-02](findings/platform.md) | 2026-11-21 | The forks' 2 bricks were on cartridge | unqualified |
| [PLAT-01](findings/platform.md) | 2026-11-20 | Uncaught exceptions on the loader side are silent | unqualified |

14 entries do not name their source and carry `unqualified`. This is the remaining debt: each
entry must end with a readable status.
