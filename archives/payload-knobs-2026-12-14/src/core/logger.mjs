let verboseLogging = false;

/*
 * How often a log line is allowed to yield to the game's frame loop.
 *
 * `globalThis.log` returns a promise that settles on the next display frame, and every call site
 * awaits it, so a line used to cost 16.2 ms -- one frame -- while the write itself costs 0.7 ms.
 * A run writes about a hundred and sixty lines, which spent roughly 2.6 s of a 9 s payload
 * waiting for a panel to repaint (measured on the console, session `logcost-ab`).
 *
 * The line still lands in the DOM when it is written, so the panel and the PC-side capture keep
 * their order and their timing; only the yield is paced. Yielding every 250 ms keeps the game's
 * frame loop pumping four times a second during a run while cutting the cost by about four.
 */
const LOG_FRAME_YIELD_MS = 250;

let lastLogYieldAt = 0;

export function setVerboseLogging(enabled) {
    const previous = verboseLogging;
    verboseLogging = enabled === true;
    return previous;
}

export function isVerboseLogging() {
    return verboseLogging;
}

/**
 * Write one log line and yield to the game's frame loop at a bounded rate.
 *
 * The promise the loader returns is settled on the next display frame. Callers await it, so
 * returning it on every line would make every line a frame; returning a resolved promise on all
 * but every `LOG_FRAME_YIELD_MS` keeps both the ordering of the writes and a live game loop.
 *
 * @param {string} message Line to write.
 * @returns {Promise<void>} Resolves at once, or with the frame once the pacing allows one.
 */
export function log(message) {
    const pending = globalThis.log(message);

    if (!pending || typeof pending.then !== "function") {
        return Promise.resolve();
    }

    if (typeof pending.catch === "function") {
        pending.catch(() => {});
    }

    const now = Date.now();

    if (now - lastLogYieldAt < LOG_FRAME_YIELD_MS) {
        return Promise.resolve();
    }

    lastLogYieldAt = now;
    return Promise.resolve(pending).catch(() => {});
}

/**
 * Write a line that must be on screen before the next phase starts.
 *
 * A paced line can be painted up to one pacing window late, which is invisible while lines keep
 * coming and very visible before a long stretch that leaves the game no slice: the copy waves, the
 * cleanup, a ROP-heavy step. A milestone therefore always yields one frame, and it also resets the
 * pacing clock so the diagnostic lines right after it do not pay a second wait.
 *
 * Use it for the steps a run crosses once: attempt header, pin and candidate readiness, the alias
 * verdict, the stopping reason, the safety status. Repeated lines -- wave states, copy steps, group
 * traces -- stay on the paced path.
 *
 * The loader's patched log paces its own frame wait, so its returned promise is usually already
 * resolved by the time a milestone follows a line. The overlay therefore exposes
 * `log.requestFrame`, which this function uses instead: it waits one real frame, still bounded by
 * the single frame-loop probe, and resolves at once when the loop is dead. A run without the
 * overlay has no such hook and pays no frame at all.
 *
 * @param {string} message Line to write.
 * @returns {Promise<void>} Resolves once the frame carrying the line has been presented, or once
 *     the overlay reports that no frame is available.
 */
export async function logMilestone(message) {
    const pending = globalThis.log(message);

    lastLogYieldAt = Date.now();

    /* The frame below may replace the write promise, so its rejection is swallowed here too. */
    if (pending && typeof pending.catch === "function") {
        pending.catch(() => {});
    }

    let frameRequest = null;

    try {
        if (typeof globalThis.log?.requestFrame === "function") {
            frameRequest = globalThis.log.requestFrame();
        }
    } catch {}

    const wait = frameRequest || pending;

    if (!wait || typeof wait.then !== "function") {
        return;
    }

    await Promise.resolve(wait).catch(() => {});
}

export async function verboseLog(message) {
    if (!verboseLogging || !message) {
        return;
    }

    await log(message);
}
