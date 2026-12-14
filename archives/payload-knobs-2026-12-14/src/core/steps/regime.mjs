/*
 * The regime gate: read the buffer-manager level (counter 3) before the attempts, and when it
 * sits above the calibrated band, pull it down with bounded dirty-write cycles.
 *
 * The empirical band is 0x4000: in the clean production corpus (2026-12-13/14 runs plus the
 * build-3 testers) every alias hit reads `before-alias` at that level, while no sleep-fat
 * boot ever hit above it (ALLOC-84/85 explain why: the sleep's stale partial slabs absorb
 * the class-2 demand and its freed blocks sit at the buddy's order heads). One measured
 * exception: a GROWN pool (irreversible extension after heavy payload traffic) promoted at
 * 0x1a8000 (logs/20261213-120418) — growth appends fresh pages at the carve frontier, the
 * exact opposite of the sleep's stale inserts, so the gate treats its cap being exhausted as
 * a verdict to log, not a reason to refuse the attempts.
 *
 * The drain cycle is the consumption that restored the hit domain on 2026-12-14 (PLACE-47,
 * validated by the probe traffic before the hit): one pre-allocated file, one dirty write,
 * one commit -- and NO per-cycle delete. The first real gate run (logs/20261214-104930)
 * measured why: with create-then-delete, the deferred returns of each cycle's delete serve
 * exactly the next cycle's create, and the net yield falls to zero after one cycle's lag
 * (cycle 1 drained 0x1c000, cycles 3-48 drained nothing at all). Without the delete, every
 * cycle parks its blocks in the buffer manager (region A, the domain of counter 3) for good,
 * and the level descends monotonically: ~28 pages per 7 MiB cycle, the run's teardown returns
 * them when the level no longer matters. Held-storage drains are NOT this: they reach the
 * level and displace the victim instead of fixing the disposition (PLACE-37), so this arm
 * never holds storages.
 *
 * Each cycle rides its own session clone: a session's object table does not return moved
 * slots on close (measured 2026-12-14, the third file open on one session fails), so the
 * cycles rotate clones instead of reopening on a shared handle.
 *
 * The gate opens and closes its own sessions, so the per-attempt session discipline of the
 * loop is untouched. When the cap is exhausted without reaching the band, the attempts still
 * run: the corpus says an out-of-band run misses cleanly, and the grown-pool exception keeps
 * its chance. The verdict line carries whichever ending.
 */

import {formatHeapCounter} from "../log-format.mjs";
import {isVerboseLogging, log, verboseLog} from "../logger.mjs";

const REGIME_DIR = "/NS2_REGIME";

/**
 * Sleep the gate's poll interval without blocking the game: the wait lever works BECAUSE the
 * game keeps running and consuming, so the sleep must yield the JS thread. Returns null when
 * the runtime has no timer, and the caller treats that as a named stop rather than spinning.
 *
 * @param {number} ms Milliseconds to yield.
 * @returns {Promise<void>|null} The promise to await, or null when no timer exists.
 */
function sleepMs(ms) {
    if (typeof globalThis.setTimeout !== "function") {
        return null;
    }

    return new Promise((resolve) => {
        globalThis.setTimeout(resolve, ms);
    });
}

/**
 * Run the regime gate: read the level, drain it into the band when it sits above, and name
 * the ending. Zero cycles when the boot already reads the band, which keeps fresh sessions
 * byte-identical to the pre-gate build.
 *
 * @param {object} input The gate's inputs.
 * @param {object} input.config Run configuration (REGIME_* knobs).
 * @returns {Promise<object>} `{ok, skipped?, level, cycles, drained, reachedBand, error?}`;
 *   `ok: false` only for setup failures the run should stop on, never for a level verdict.
 */
export async function runRegimeGate({config} = {}) {
    if (config.REGIME_GATE_ENABLED !== true) {
        return {ok: true, skipped: "off", level: null, cycles: 0, drained: 0, reachedBand: true};
    }

    const target = config.REGIME_TARGET_C3;

    if (!Number.isInteger(target) || target < 0) {
        return {ok: true, skipped: "bad-target", level: null, cycles: 0, drained: 0, reachedBand: true};
    }

    const rootSession = openFspSession();

    if (!rootSession) {
        return {ok: false, error: "fsp-session-open-failed", level: null, cycles: 0, drained: 0,
            reachedBand: false};
    }

    const pktBuf = allocPage(0x2000);

    if (!pktBuf) {
        closeHandle(rootSession);
        return {ok: false, error: "gate-packet-buffer", level: null, cycles: 0, drained: 0,
            reachedBand: false};
    }

    const saveMount = getMountHandle("save");

    if (!saveMount) {
        closeHandle(rootSession);
        return {ok: false, error: "save-mount-unavailable", level: null, cycles: 0, drained: 0,
            reachedBand: false};
    }

    /* A run that died before its teardown leaves its drain files parked on the save across
     * the reboot, so the gate returns them before any band verdict: a fresh post-crash boot
     * reads an in-band level while its battery is still eaten, and without this purge the
     * leftovers would accumulate crash after crash. The purge happens after a reboot in
     * practice (a mid-run death forces one), so the returned pages are not in the pool and
     * nothing feeds back into the cycles. An absent directory answers the delete with a path
     * error, which is the clean case: nothing to recover, no commit to flush. */
    const purgeSession = cloneObject(saveMount.handle, saveMount.objId);

    if (purgeSession) {
        const purge = ipcDeleteDirectoryRecursivelyChecked(purgeSession, REGIME_DIR);

        if (purge.transport === 0 && purge.result === 0) {
            const purgeCommit = ipcCommitChecked(purgeSession);

            if (isVerboseLogging()) {
                await verboseLog("REGIME GATE: purge commit=" +
                    (purgeCommit.transport === 0 && purgeCommit.result === 0 ? "0" :
                        purgeCommit.transport + "/" + purgeCommit.result) + ".");
            }
        }

        closeHandle(purgeSession);
    }

    const before = readAllocationCounters(rootSession, pktBuf);
    const levelStart = before ? Number(before[3]) : null;

    if (!Number.isFinite(levelStart)) {
        closeHandle(rootSession);
        return {ok: false, error: "counters-unavailable", level: null, cycles: 0, drained: 0,
            reachedBand: false};
    }

    if (levelStart <= target) {
        await log("The heap window already sits in the shot band; the attempts run unaided.");

        if (isVerboseLogging()) {
            await verboseLog("REGIME GATE: level=" + formatHeapCounter(levelStart) + " target=" +
                formatHeapCounter(target) + ", no phase to run.");
        }

        closeHandle(rootSession);
        return {ok: true, level: levelStart, cycles: 0, drained: 0, reachedBand: true};
    }

    await log("The heap window sits " + (levelStart - target) / 0x1000 +
        " pages above the shot band; closing it before the attempts.");

    if (isVerboseLogging()) {
        await verboseLog("REGIME GATE: level=" + formatHeapCounter(levelStart) + " target=" +
            formatHeapCounter(target) + ".");
    }

    /*
     * The read-fill phase runs first: its budget is the game's 4.7-GiB content storage rather
     * than the save's ~44 usable MiB, so a fat window's bulk belongs to the reads. The
     * write-park battery and the wait stay behind it as the closers when the reads' decaying
     * yield stalls short of the band.
     */
    let readFillBytes = 0;

    let readFillEnd = levelStart;

    if (config.REGIME_READFILL_ENABLED === true) {
        const phaseResult = await runReadFillPhase({rootSession, pktBuf, target, levelStart, config});

        readFillBytes = phaseResult.bytesRead;

        if (Number.isFinite(phaseResult.level)) {
            readFillEnd = phaseResult.level;
        }

        /*
         * The read-fill's landing is soft: its cache is evictable, and the game's breathing
         * pushed it back +0x4000 to +0x14000 within seconds on both 2026-12-14 runs
         * (logs/20261214-123621, -123724), so the level settles before anything trusts the
         * landing. The heartbeat keeps the log stream warm through the pause (the PLAT-12
         * discipline), and a bounced level falls through to the battery, whose committed
         * files are the hard parking that holds through the attempts.
         */
        /*
         * The settle is polled, not a fixed sleep: the bounce is the game's traffic evicting
         * the reads' soft parking, and it shows in the level itself, so the gate watches the
         * level until it stops moving -- three consecutive still polls -- instead of guessing
         * a window. The cap bounds a state that never stills, and every poll logs, so the
         * stream never goes silent (the PLAT-12 discipline).
         *
         * The settle runs whenever the reads ran, band claimed or stalled: the 2026-12-14
         * sleep run handed a still-soft read cache to the battery and its first create
         * evicted 0x28000 of the reads' parking in one cycle (logs/20261214-125955) --
         * the two parkings live in the same cache arena, and the bounce has to land before
         * the pin starts or the battery re-parks ground the reads already paid for.
         */
        if (readFillBytes > 0) {
            await log("Letting the window settle before pinning it...");

            let settleLevel = readFillEnd;
            let stillPolls = 0;

            for (let poll = 0; poll < 15; poll++) {
                const tick = sleepMs(1000);

                if (!tick) {
                    break;
                }

                await tick;

                const afterSettle = readAllocationCounters(rootSession, pktBuf);

                if (!afterSettle || !Number.isFinite(Number(afterSettle[3]))) {
                    break;
                }

                const nextSettle = Number(afterSettle[3]);
                const moved = Math.abs(nextSettle - settleLevel);

                settleLevel = nextSettle;

                if (isVerboseLogging()) {
                    await verboseLog("REGIME GATE: settle poll · level " +
                        formatHeapCounter(settleLevel) + ".");
                }

                if (moved < 0x1000) {
                    stillPolls++;

                    if (stillPolls >= 3) {
                        break;
                    }
                } else {
                    stillPolls = 0;
                }
            }

            readFillEnd = settleLevel;
        }
    }

    const writeBytes = Number.isInteger(config.REGIME_DRAIN_FILE_BYTES)
        ? config.REGIME_DRAIN_FILE_BYTES : 0;
    const writeBuf = writeBytes > 0 ? allocPage(writeBytes) : 0;
    const writePkt = allocPage(0x2000);

    if (!writeBuf || !writePkt) {
        closeHandle(rootSession);
        return {ok: false, error: "drain-buffers", level: levelStart, cycles: 0, drained: 0,
            reachedBand: false};
    }

    const maxCycles = Number.isInteger(config.REGIME_DRAIN_MAX_CYCLES)
        ? config.REGIME_DRAIN_MAX_CYCLES : 0;

    let level = readFillEnd;
    let cycles = 0;
    let error = null;
    let guardStop = false;

    for (; cycles < maxCycles && level > target && !guardStop; cycles++) {
        const session = cloneObject(saveMount.handle, saveMount.objId);

        if (!session) {
            error = "cycle-clone-failed";
            break;
        }

        const cycle = runDrainCycle({session, cycleIndex: cycles, writeBytes, writeBuf, writePkt});

        if (!cycle.ok) {
            closeHandle(session);
            error = "cycle-" + String(cycle.error);
            break;
        }

        const after = readAllocationCounters(rootSession, pktBuf);
        const next = after ? Number(after[3]) : null;

        if (!Number.isFinite(next)) {
            closeHandle(session);
            error = "counters-unavailable";
            break;
        }

        /*
         * Every cycle keeps its file, yield or not. A zero-yield cycle on a post-teardown
         * boot is being served by the buffer manager's evictable stock -- the deleted drain
         * tree's clean cache -- and keeping the file spends that stock: after enough parked
         * MiB it runs out and the creates force fresh pool pages again, the only measured
         * way below the stock's floor. The 2026-12-14 run measured the failure of the other
         * rule: 48 cycles recycled at a flat 0x50000 because each recycle handed the file's
         * cache straight back to the stock (logs/20261214-113938). The save-space guard
         * bounds the spending on every cycle, so a floor that never opens costs battery
         * only, never the attempts' temp-save margin (the pre-guard starvation parked
         * 56 MiB: bytes=5931008 under requiredMoreThan=12582912).
         */
        const space = ipcFreeSpace(session, "/");

        if (space.error !== 0 || space.bytes < config.REGIME_DRAIN_SAVE_GUARD_BYTES) {
            guardStop = true;
        }

        closeHandle(session);

        if (isVerboseLogging()) {
            await verboseLog("REGIME GATE: cycle " + (cycles + 1) + "/" + maxCycles + " level " +
                formatHeapCounter(level) + " -> " + formatHeapCounter(next) +
                (guardStop ? " parked, save-space guard" : " parked"));
        }

        level = next;
    }

    /*
     * The small-cycle tail, the density arm for the deep sleep: the 7 MiB battery measures
     * ~1.7 pool pages per parked MiB, so a full sleep (~108 pages) outruns the save's free
     * space and the big cycles stall ~36 pages short (save-space guard at 0x64000,
     * logs/20261214-111921). Two measured facts shape the tail: creates alone do not park
     * (the 2026-12-14 stock probe needed one-byte writes, and the same run's create-only
     * rounds would have moved nothing), and the big cycles' yield varies 4-20 pages per
     * identical file, which says the parking has a fixed per-cycle component. So the tail
     * repeats the proven create+write+commit shape in small: each cycle parks its own
     * metadata and blocks, the batch reads the level after its cycles, and the density
     * question -- how much of the yield is per-cycle rather than per-byte -- gets its answer
     * live from the log. The tail's own guard sits lower than the big battery's: the big
     * cycles stop at 24 MiB free, the tail spends down to 16 MiB, and the attempts keep
     * their measured 12 MiB temp-save margin either way.
     */
    let tailBatches = 0;
    let tailStop = null;

    if (!error && config.REGIME_TAIL_ENABLED === true && level > target) {
        for (; tailBatches < config.REGIME_TAIL_MAX_BATCHES; tailBatches++) {
            const batch = runTailBatch({saveMount, rootSession, pktBuf, batchIndex: tailBatches,
                writeBuf, writePkt, config});

            /* The failure check comes before the assignment: a failed batch carries a null
             * level, and letting it into the loop's state would poison the verdict lines. */
            if (!batch.ok || !Number.isFinite(batch.level)) {
                tailStop = "batch-" + String(batch.error);
                break;
            }

            level = batch.level;

            await log("REGIME GATE: tail batch " + (tailBatches + 1) + "/" +
                config.REGIME_TAIL_MAX_BATCHES + " level " + formatHeapCounter(level) +
                ", " + config.REGIME_TAIL_CYCLES_PER_BATCH + " small cycles");

            if (level <= target) {
                tailStop = "band";
                break;
            }

            if (batch.guardStop) {
                tailStop = "save-space guard";
                break;
            }
        }
    }

    /*
     * The wait lever, the only drain source that spends neither battery nor stock: the game
     * itself consumes the window while the payload idles. Measured twice on 2026-12-14 --
     * ~1.5 pages per minute at the menu on the clean boot, ~2.7 on the post-run boot where
     * the parking lever is structurally dead (the evictable stock IS the previous parking,
     * so the battery can never out-spend it, logs/20261214-114441). A poll a minute, the
     * band as the exit, a time cap for a state the game cannot close.
     */
    let waitSeconds = 0;
    let waitStop = null;

    if (!error && config.REGIME_WAIT_ENABLED === true && level > target) {
        const pollSeconds = Number.isInteger(config.REGIME_WAIT_POLL_SECONDS)
            ? config.REGIME_WAIT_POLL_SECONDS : 60;
        const maxSeconds = Number.isInteger(config.REGIME_WAIT_MAX_SECONDS)
            ? config.REGIME_WAIT_MAX_SECONDS : 1500;

        for (; waitSeconds < maxSeconds && level > target; waitSeconds += pollSeconds) {
            const slept = sleepMs(pollSeconds * 1000);

            if (!slept) {
                waitStop = "no-timer";
                break;
            }

            await slept;

            const afterWait = readAllocationCounters(rootSession, pktBuf);
            const nextWait = afterWait ? Number(afterWait[3]) : null;

            if (!Number.isFinite(nextWait)) {
                waitStop = "counters-unavailable";
                break;
            }

            level = nextWait;

            await log("REGIME GATE: waiting for the game, " + Math.round((waitSeconds + pollSeconds) / 60) +
                " min, level " + formatHeapCounter(level));

            if (level <= target) {
                waitStop = "band";
                break;
            }
        }
    }

    const drained = levelStart - level;
    const reachedBand = level <= target;

    if (reachedBand) {
        await log("The heap window is closed; the shot runs in its calibrated state.");

        if (isVerboseLogging()) {
            const tailSuffix = tailBatches > 0 ? " and " + tailBatches + " tail batch(es)" : "";
            const readSuffix = readFillBytes > 0
                ? Math.round(readFillBytes / 0x100000) + " MiB of reads" : "";
            const waitSuffix = waitStop === "band"
                ? ", the game closed the last " + Math.round(waitSeconds / 60) + " min" : "";
            const middle = [readSuffix, String(cycles) + " cycle(s)"]
                .filter(part => part !== "").join(" + ");

            await verboseLog("REGIME GATE: reached the band at " + formatHeapCounter(level) +
                " after " + middle + tailSuffix + waitSuffix + ", drained " +
                formatHeapCounter(drained) + ".");
        }
    } else {
        const stopName = guardStop ? "save-space guard" : "cap exhausted";
        const stopSuffix = (error ? ", stop=" + String(error) : "") +
            (readFillBytes > 0 ? ", read-fill " + Math.round(readFillBytes / 0x100000) + " MiB" : "") +
            (tailBatches > 0 ? ", tail " + tailBatches + " batch(es), stop=" +
                String(tailStop) : "") +
            (waitSeconds > 0 ? ", wait " + Math.round(waitSeconds / 60) + " min, stop=" +
                String(waitStop) : "");

        await log("The window did not fully close (" + (level - target) / 0x1000 +
            " pages left); the attempts run anyway -- a miss is expected and harmless, and a reboot resets the state.");

        if (isVerboseLogging()) {
            await verboseLog("REGIME GATE: " + stopName + " at " + formatHeapCounter(level) + " after " +
                cycles + " cycle(s), drained " + formatHeapCounter(drained) + stopSuffix +
                ". A grown pool can still hit (logs/20261213-120418).");
        }
    }

    closeHandle(rootSession);
    return {ok: true, level, cycles, tailBatches, waitSeconds, drained, reachedBand, error};
}

/**
 * One tail batch: small create+write+commit cycles, each on a session of its own (the write
 * opens the file, and a session clone tolerates only a couple of opens, so one cycle per
 * clone), then one level read for the whole batch. The write reuses the big buffer's head,
 * so the batch allocates nothing new.
 *
 * @param {object} input The batch's inputs.
 * @param {object} input.saveMount The save mount handle and object id, for session clones.
 * @param {object} input.rootSession The gate's counter-reading session.
 * @param {number} input.pktBuf The counter packet buffer.
 * @param {number} input.batchIndex The batch's index, for unique file names.
 * @param {number} input.writeBuf The pre-allocated write buffer (the batch reads its head).
 * @param {number} input.writePkt The pre-allocated write packet buffer.
 * @param {object} input.config Run configuration (REGIME_TAIL_* knobs).
 * @returns {object} `{ok, level, guardStop, error}`: the level after the batch, and the
 *   space guard's verdict read before the batch's last close.
 */
function runTailBatch({saveMount, rootSession, pktBuf, batchIndex, writeBuf, writePkt, config}) {
    const writeBytes = Number.isInteger(config.REGIME_TAIL_FILE_BYTES)
        ? config.REGIME_TAIL_FILE_BYTES : 0;
    let guardStop = false;

    for (let i = 0; i < config.REGIME_TAIL_CYCLES_PER_BATCH; i++) {
        const session = cloneObject(saveMount.handle, saveMount.objId);

        if (!session) {
            return {ok: false, level: null, guardStop, error: "clone-failed"};
        }

        const dirRc = ipcCreateDirectory(session, REGIME_DIR);

        if (dirRc !== 0 && (dirRc & 0x3FFFFF) !== 0x402) {
            closeHandle(session);
            return {ok: false, level: null, guardStop, error: "mkdir=" + dirRc};
        }

        const filePath = REGIME_DIR + "/t" + (batchIndex * config.REGIME_TAIL_CYCLES_PER_BATCH + i);

        if (ipcCreateFile(session, filePath, writeBytes) !== 0) {
            closeHandle(session);
            return {ok: false, level: null, guardStop, error: "create"};
        }

        if (!writeDirtyData(session, filePath, writeBytes, writeBuf, writePkt)) {
            closeHandle(session);
            return {ok: false, level: null, guardStop, error: "write"};
        }

        const commit = ipcCommitChecked(session);

        if (commit.transport !== 0 || commit.result !== 0) {
            closeHandle(session);
            return {ok: false, level: null, guardStop, error: "commit=" +
                commit.transport + "/" + commit.result};
        }

        if (i + 1 === config.REGIME_TAIL_CYCLES_PER_BATCH) {
            const space = ipcFreeSpace(session, "/");

            if (space.error !== 0 || space.bytes < config.REGIME_TAIL_SAVE_GUARD_BYTES) {
                guardStop = true;
            }
        }

        closeHandle(session);
    }

    const after = readAllocationCounters(rootSession, pktBuf);

    if (!after) {
        return {ok: false, level: null, guardStop, error: "counters-unavailable"};
    }

    return {ok: true, level: Number(after[3]), guardStop, error: null};
}

/**
 * The read-fill phase: park the game's own content in the buffer manager's cache by reading
 * it, the drain with no save budget and no evictable-stock opponent (measured 2026-12-14 on
 * the airplane-fat state, logs/20261214-123225: ~0.94 pool pages per MiB read on average,
 * decaying from ~5 at a fat window's edge to ~0.6 as it tightens, against the write-park's
 * ~2 pages per MiB walled at ~44 usable MiB of save). The storage closes before the phase
 * returns, so nothing is ever held through a shot (the PLACE-37 discipline).
 *
 * @param {object} input The phase's inputs.
 * @param {number} input.rootSession The gate's counter-reading session.
 * @param {number} input.pktBuf The counter packet buffer.
 * @param {number} input.target The band's level.
 * @param {number} input.levelStart The level the phase starts from.
 * @param {object} input.config Run configuration (REGIME_READFILL_* knobs).
 * @returns {Promise<object>} `{level, bytesRead, error}`: the level after the reads, the bytes
 *   read, and a named error when the storage or the reads failed to open at all.
 */
async function runReadFillPhase({rootSession, pktBuf, target, levelStart, config}) {
    const opened = openContentStorageDiagnostic(rootSession);

    if (!opened.handle) {
        await log("The read pass is unavailable (no content storage); the parked cycles close the window instead.");
        return {level: levelStart, bytesRead: 0, error: "open"};
    }

    const sized = ipcStorageGetSize(opened.handle);

    if (sized.error !== 0 || !Number.isFinite(sized.size) || sized.size <= 0) {
        closeHandle(opened.handle);
        await log("REGIME GATE: read-fill skipped, GetSize " + sized.error + ".");
        return {level: levelStart, bytesRead: 0, error: "size"};
    }

    const blockBytes = Number.isInteger(config.REGIME_READFILL_BLOCK_BYTES)
        ? config.REGIME_READFILL_BLOCK_BYTES : 0;
    const readBuf = blockBytes > 0 ? allocPage(blockBytes) : 0;

    if (!readBuf) {
        closeHandle(opened.handle);
        await log("REGIME GATE: read-fill skipped, no read buffer.");
        return {level: levelStart, bytesRead: 0, error: "buffer"};
    }

    const budget = Math.min(config.REGIME_READFILL_MAX_BYTES, sized.size);
    let readBytes = 0;
    let level = levelStart;
    let failures = 0;

    /* The marginal-yield guard: the reads' yield decays with the window, and the promoting
     * run burned ~200 of its 272 MiB at a flat level (logs/20261214-124439: the net of the
     * whole phase matched what three battery cycles pinned). Four consecutive polls without
     * a page of movement mean the reads are done and the closers behind earn their turn. */
    let flatPolls = 0;

    while (readBytes < budget && level > target) {
        const block = Math.min(blockBytes, budget - readBytes);
        const result = ipcStorageRead(opened.handle, readBytes, block, readBuf);

        if (result.error !== 0) {
            failures++;

            if (failures >= 4) {
                await log("The read pass stopped early (four failed reads); pinning what remains.");
                break;
            }
        } else {
            failures = 0;
        }

        readBytes += block;

        /* Near the band the poll tightens: at the fat window's edge a 4-MiB step overshot
         * the target by 0x8000 (logs/20261214-123621: 0x4c000 -> 0x38000 for a 0x40000
         * target), and the calibrated pair wants a tight landing, so inside 0x10000 of the
         * target every MiB gets its own counter read. */
        const nearBand = level - target < 0x10000;
        const pollBytes = nearBand ? 0x100000 : config.REGIME_READFILL_POLL_BYTES;

        if (readBytes % pollBytes < blockBytes) {
            const after = readAllocationCounters(rootSession, pktBuf);
            const next = after ? Number(after[3]) : null;

            if (!Number.isFinite(next)) {
                await log("REGIME GATE: read-fill stopped, counters unavailable.");
                break;
            }

            if (level - next < 0x1000) {
                flatPolls++;
            } else {
                flatPolls = 0;
            }

            level = next;

            if (isVerboseLogging()) {
                await verboseLog("REGIME GATE: read-fill " + Math.floor(readBytes / 0x100000) +
                    " MiB · level " + formatHeapCounter(level));
            } else if (readBytes % 0x1000000 < config.REGIME_READFILL_POLL_BYTES) {
                /* The heartbeat keeps the stream warm through minutes of reads (PLAT-12):
                 * one functional line every 16 MiB in the normal mode. */
                const pagesLeft = (level - target) / 0x1000;

                if (pagesLeft > 0) {
                    await log("Closing the heap window: " + pagesLeft + " pages left.");
                }
            }

            if (flatPolls >= 4) {
                await log("The reads gave what they had; pinning what remains.");
                break;
            }
        }
    }

    closeHandle(opened.handle);

    return {level, bytesRead: readBytes, error: null};
}

/**
 * One drain cycle on its own session: create the scratch directory, pre-allocate the file,
 * dirty it with one write, flush it with a commit, then remove the tree. The pre-allocation
 * parks cache blocks in the buffer manager and the delete's page returns are deferred, so the
 * cycle's net effect on the window is consumption (measured 2026-12-14: the probe traffic of
 * this shape pulled a sleep boot from 0x84000 to 0x28000 in a few minutes).
 *
 * @param {object} input The cycle's inputs.
 * @param {number} input.session Session handle for the cycle; closed by the caller.
 * @param {number} input.writeBytes Dirty file size in bytes.
 * @param {number} input.writeBuf Pre-filled buffer of at least `writeBytes` bytes.
 * @param {number} input.writePkt Packet buffer from `allocPage(0x2000)`.
 * @returns {object} `{ok: true}` or `{ok: false, error}`; the session is never left with a
 *   half-built tree, because the caller closes the clone whatever the ending.
 */
function runDrainCycle({session, cycleIndex, writeBytes, writeBuf, writePkt}) {
    const dirRc = ipcCreateDirectory(session, REGIME_DIR);

    if (dirRc !== 0 && (dirRc & 0x3FFFFF) !== 0x402) {
        return {ok: false, error: "mkdir=" + dirRc};
    }

    /* A distinct name per cycle: a create on an existing file answers nonzero, and the files
     * stay until the run's teardown returns them, so each cycle needs its own. */
    const filePath = REGIME_DIR + "/drain" + cycleIndex;
    const fileRc = ipcCreateFile(session, filePath, writeBytes);

    if (fileRc !== 0) {
        return {ok: false, error: "create=" + fileRc};
    }

    if (!writeDirtyData(session, filePath, writeBytes, writeBuf, writePkt)) {
        return {ok: false, error: "write"};
    }

    const commit = ipcCommitChecked(session);

    if (commit.transport !== 0 || commit.result !== 0) {
        return {ok: false, error: "commit=" + commit.transport + "/" + commit.result};
    }

    return {ok: true};
}


/**
 * Return the drain files to the save after the attempts, when the window level no longer
 * matters: one recursive delete and one commit on a session of its own. The deferred page
 * returns land in a finished run instead of feeding the next cycle's create, which is the
 * recycling the monotonic cycle exists to avoid.
 *
 * @param {object} input The teardown's inputs.
 * @param {object} input.config Run configuration (REGIME_* knobs).
 * @returns {Promise<void>} The verdict is logged, never thrown: a teardown failure leaves
 *   committed files on the save, which the next run's gate cleans by design.
 */
export async function cleanupRegimeDrain({config} = {}) {
    if (config.REGIME_GATE_ENABLED !== true) {
        return;
    }

    const rootSession = openFspSession();

    if (!rootSession) {
        await log("REGIME DRAIN: teardown skipped, no session for the save cleanup.");
        return;
    }

    const saveMount = getMountHandle("save");

    if (!saveMount) {
        closeHandle(rootSession);
        await log("REGIME DRAIN: teardown skipped, no save mount.");
        return;
    }

    const session = cloneObject(saveMount.handle, saveMount.objId);

    if (session) {
        const deletion = ipcDeleteDirectoryRecursivelyChecked(session, REGIME_DIR);

        /* An absent directory is the no-op run's clean case, not a failure: nothing parked,
         * nothing to return, and saying so on every fresh run would be noise. */
        if (deletion.transport !== 0 || deletion.result !== 0) {
            const rc = deletion.transport !== 0 ? deletion.transport : deletion.result;

            if ((rc & 0x3FFFFF) !== 0x202) {
                await log("REGIME DRAIN: teardown delete answered " + deletion.transport + "/" +
                    deletion.result + ", the files stay for the next run's gate.");
            }
        } else {
            const commit = ipcCommitChecked(session);

            if (isVerboseLogging()) {
                await verboseLog("REGIME GATE: teardown commit=" +
                    (commit.transport === 0 && commit.result === 0 ? "0" :
                        commit.transport + "/" + commit.result) + ".");
            }

            await log("The drain's parked files were returned to the save.");
        }

        closeHandle(session);
    }

    closeHandle(rootSession);
}
