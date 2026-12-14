/** Build the hint-first candidate list followed by the configured exact-offset grid. */
export function createMarkerCandidates(hintOffset, minimumOffset, maximumOffset, step) {
    if (!isValidMarkerSweepRange(hintOffset, minimumOffset, maximumOffset, step)) {
        return {ok: false, error: "invalid-marker-sweep-range"};
    }

    const offsets = [hintOffset];

    for (let offset = minimumOffset; offset <= maximumOffset; offset += step) {
        if (offset !== hintOffset) {
            offsets.push(offset);
        }
    }

    return {ok: true, offsets};
}

function isValidMarkerSweepRange(hintOffset, minimumOffset, maximumOffset, step) {
    return Number.isSafeInteger(hintOffset) && Number.isSafeInteger(minimumOffset) &&
        Number.isSafeInteger(maximumOffset) && Number.isSafeInteger(step) &&
        minimumOffset >= 0 && maximumOffset >= minimumOffset && step > 0 &&
        hintOffset >= minimumOffset && hintOffset <= maximumOffset;
}

/** Enforce the total, control, and marker-probe budgets before a wave starts. */
export function classifyCanaryBudget({profile, totalWaves, controlWaves, markerProbes, config}) {
    if (totalWaves >= config.MAX_TOTAL_CANARY_WAVES) {
        return {allowed: false, reason: "total-wave-budget-exhausted"};
    }

    const isMarkerProbe = profile === "blind-positive" || profile === "positive";

    if (isMarkerProbe && markerProbes >= config.MAX_MARKER_PROBES) {
        return {allowed: false, reason: "marker-probe-budget-exhausted"};
    }

    if (!isMarkerProbe && controlWaves >= config.MAX_CONTROL_WAVES) {
        return {allowed: false, reason: "control-budget-exhausted"};
    }

    return {allowed: true, category: isMarkerProbe ? "marker" : "control"};
}

/** Require the blind overflow probe to change only the canary from its healthy pre-wave state. */
export function qualifiesBlindPositive(analysis) {
    if (!analysis || typeof analysis !== "object") {
        return false;
    }

    const preCanary = analysis.preCanaryHealth;
    const postCanary = analysis.postCanaryHealth;
    const hasKnownTypeChange = Number.isInteger(analysis.canaryType) &&
        analysis.canaryType >= 0 && analysis.canaryType !== preCanary?.type;
    const hasResultChange = analysis.canaryResult !== preCanary?.result;

    return analysis.allTransportsValid === true &&
        analysis.canaryTransportValid === true &&
        analysis.canaryResult !== 0xFFFFFFFF &&
        preCanary?.healthy === true && preCanary.transport === 0 &&
        preCanary.result === 0 && preCanary.type === 1 &&
        postCanary?.healthy === true &&
        Array.isArray(analysis.changedPaths) &&
        analysis.changedPaths.length === 1 && analysis.changedPaths[0] === "canary" &&
        (hasResultChange || hasKnownTypeChange);
}

/**
 * Classify one marker probe without changing campaign state.
 *
 * `workerStateSafe` comes from wave execution; the remaining evidence comes from
 * `analyzeWave`. A miss advances only when every gate passed and both canary
 * observations confirm that the file stayed a file.
 */
export function classifyMarkerCandidate(analysis, workerStateSafe) {
    if (workerStateSafe !== true || !analysis || typeof analysis !== "object") {
        return {action: "stop", reason: "worker-or-analysis-state-uncertain"};
    }

    if (isQualifiedMarkerFlip(analysis)) {
        return {action: "accept", reason: "qualified-canary-flip"};
    }

    if (analysis.observedCanaryRedirect === true ||
        analysis.canaryRedirect === true) {
        return {action: "stop", reason: "observed-flip-was-not-qualified"};
    }

    if (isValidMarkerMiss(analysis)) {
        return {action: "advance", reason: "valid-negative-probe"};
    }

    return {action: "stop", reason: "probe-was-not-valid"};
}

function isQualifiedMarkerFlip(analysis) {
    return analysis.window === true &&
        analysis.canaryResult === 0 &&
        analysis.canaryType === 0 &&
        analysis.observedCanaryRedirect === true &&
        analysis.canaryRedirect === true &&
        analysis.postCanaryHealth?.healthy === true &&
        Array.isArray(analysis.changedPaths) &&
        analysis.changedPaths.length === 1 &&
        analysis.changedPaths[0] === "canary";
}

function isValidMarkerMiss(analysis) {
    return analysis.window === true &&
        analysis.canaryResult === 0 &&
        analysis.canaryType === 1 &&
        analysis.observedCanaryRedirect === false &&
        analysis.canaryRedirect === false &&
        analysis.postCanaryHealth?.healthy === true &&
        Array.isArray(analysis.changedPaths) &&
        analysis.changedPaths.length === 0;
}
