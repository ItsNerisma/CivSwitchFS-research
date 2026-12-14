// Measure what one path request costs the FS allocator, per descriptor length.
//
// Usage: npm run send -- --entry llm/bench-probes/probe-path-classes.mjs <console-ip>
//
// The placement port needs to know which class a path copy lands in: a 0x303 copy is served
// by the 0x330 class, and the trigger's path is longer than that. This probe measures the
// charge of a batch of identical requests for a ladder of descriptor lengths, in both path
// forms the payload uses: the plain one and the `..\` one that forces the normaliser branch.
//
// Every path is absent, so each request allocates its copy, answers 0x202 or 0x2eec02, and
// writes nothing. A batch is sent twice per length: the first batch is what flushes the page
// returns the previous allocations left pending, and the second is the measurement.

import coreRuntime from "../../src/core/runtime.mjs";

const {
    allocPage,
    applyCmifContext,
    beginAllocationTracking,
    cloneObject,
    closeHandle,
    cmifReply,
    endAllocationTracking,
    freeTrackedAllocations,
    getMountHandle,
    normalizedPath,
    openFspSession,
    prepPacket,
    read64,
    sendIPC,
    waitMs,
    writeStr,
    writeXDesc,
    log
} = coreRuntime;

const PACKET_BYTES = 0x2000;
const MEMORY_REPORT_CMD = 1009;
const CMIF_MAGIC = 0x49434653;
const GETENTRY_CMD = 7;
const COUNTER_COUNT = 16;
const FREE_COUNTER_INDEX = 5;
const GROUP_COPIES = 8;
const SETTLE_MS = 5;
/* Class boundaries live inside this range: 0x303 is served by 0x330, a longer copy is not. */
const LENGTHS = [0x2F0, 0x2FE, 0x300, 0x310, 0x32E, 0x330, 0x340, 0x350, 0x360, 0x370, 0x800];
const FORMS = ["dotdot", "plain"];
const FORM_DIR = "/NS2_CLASS";
const PATH_HEADROOM = 0x100;

function hex(value) {
    return "0x" + Number(value).toString(16);
}

function failure(stage, detail) {
    return {ok: false, stage, detail};
}

/*
 * One cmd 1009 request per sample. Each read clears the counters, so a sample covers its own
 * interval and the free-byte low-water of that interval is the scalar this probe charges
 * against.
 */
function sampleFree(session, packet) {
    prepPacket(packet, 4, 8, [[16, CMIF_MAGIC], [24, MEMORY_REPORT_CMD]]);

    const transport = Number(sendIPC(session, packet)) >>> 0;

    if (transport !== 0) {
        return failure("transport", "transport=" + hex(transport));
    }

    const reply = cmifReply(packet);

    if (reply.result !== 0) {
        return failure("result", "result=" + hex(reply.result));
    }

    const start = Number(reply.data);

    if (!Number.isInteger(start) || start < 0x10 || start + COUNTER_COUNT * 8 > PACKET_BYTES) {
        return failure("bounds", "counter block at " + hex(start) + " outside the packet");
    }

    return {ok: true, free: Number(read64(packet + BigInt(start + FREE_COUNTER_INDEX * 8)))};
}

/*
 * The two path forms. `dotdot` is the prefix that sends the server through the branch which
 * copies the path into its own allocation; `plain` is the same absent chain without it.
 */
function pathText(form, length) {
    if (form === "dotdot") {
        return "/..\\" + "B".repeat(length - 6);
    }

    return normalizedPath(FORM_DIR + "/absent", length - 1);
}

function buildGetEntryPacket(packet, source, length) {
    prepPacket(packet, (4 | (1 << 16)) >>> 0, 8, [[16, CMIF_MAGIC], [24, GETENTRY_CMD]]);
    writeXDesc(packet, 8, source, length);
    applyCmifContext(packet, 9);
}

/* One batch of identical requests. Returns the last reply so the caller can trust the shape. */
function runBatch(session, packet, source, length) {
    let result = 0;

    for (let copy = 0; copy < GROUP_COPIES; copy++) {
        buildGetEntryPacket(packet, source, length);
        sendIPC(session, packet);
        result = Number(cmifReply(packet).result) >>> 0;
    }

    return result;
}

export async function run() {
    await log("==============================");
    await log("Path class probe");
    await log("==============================");
    await log("Scope: absent paths only; no write, no commit, no copy trigger.");

    const tracker = beginAllocationTracking();

    if (!tracker) {
        await log("FATAL: could not initialize allocation tracking.");
        return;
    }

    const mount = getMountHandle("save");
    const counterSession = mount ? openFspSession() : 0;
    const session = mount ? cloneObject(mount.handle, mount.objId) : 0;
    const packet = allocPage(PACKET_BYTES);
    const source = allocPage(Math.max(...LENGTHS) * 2 + PATH_HEADROOM);

    if (!counterSession || !session || !packet || !source) {
        await log("FATAL: could not prepare the path session or the counter session.");
        return;
    }

    const entry = sampleFree(counterSession, packet);

    if (!entry.ok) {
        await log("FATAL: entry counters (" + entry.stage + ": " + entry.detail + ")");
        return;
    }

    await log("entry free=" + hex(entry.free) + " copies per batch=" + GROUP_COPIES +
        " lengths=" + LENGTHS.map(hex).join(","));

    for (const form of FORMS) {
        for (const length of LENGTHS) {
            writeStr(source, pathText(form, length));

            const runs = [];

            /*
             * Two batches per length. The first one pays for the page returns the previous
             * lengths left pending, which is the trap that makes a singleton look free.
             */
            for (let batch = 0; batch < 2; batch++) {
                await waitMs(SETTLE_MS);
                sampleFree(counterSession, packet);

                const before = sampleFree(counterSession, packet);

                if (!before.ok) {
                    runs.push("before-" + before.detail);
                    continue;
                }

                const reply = runBatch(session, packet, source, length);
                const after = sampleFree(counterSession, packet);

                if (!after.ok) {
                    runs.push("after-" + after.detail);
                    continue;
                }

                const delta = before.free - after.free;

                runs.push("d=" + hex(delta) + " per=" + hex(Math.round(delta / GROUP_COPIES)) +
                    " r=" + hex(reply));
            }

            await log(form + " len=" + hex(length) + " " + runs.join(" "));
        }
    }

    const final = sampleFree(counterSession, packet);

    if (final.ok) {
        await log("final free=" + hex(final.free) + " entry=" + hex(entry.free) +
            " drift=" + hex(final.free - entry.free));
    }

    closeHandle(session);
    closeHandle(counterSession);
    freeTrackedAllocations(tracker);
    endAllocationTracking(tracker);
    await log("Cleanup complete.");
}
