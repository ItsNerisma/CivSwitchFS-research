import assert from "node:assert/strict";
import {createFspIdentityConfig} from "../src/core/config.mjs";
import {
    classifyCanaryBudget,
    classifyMarkerCandidate,
    createMarkerCandidates,
    qualifiesBlindPositive
} from "../src/core/wave/marker-candidate.mjs";

const validMiss = {
    window: true,
    canaryResult: 0,
    canaryType: 1,
    observedCanaryRedirect: false,
    canaryRedirect: false,
    postCanaryHealth: {healthy: true},
    changedPaths: []
};

function analysis(overrides = {}) {
    return {
        ...validMiss,
        ...overrides,
        postCanaryHealth: {
            ...validMiss.postCanaryHealth,
            ...overrides.postCanaryHealth
        }
    };
}

assert.deepEqual(classifyMarkerCandidate(analysis({
    canaryType: 0,
    observedCanaryRedirect: true,
    canaryRedirect: true,
    changedPaths: ["canary"]
}), true), {action: "accept", reason: "qualified-canary-flip"});

assert.deepEqual(classifyMarkerCandidate(analysis({
    window: false,
    canaryType: 0,
    observedCanaryRedirect: true,
    changedPaths: ["canary"]
}), true), {action: "stop", reason: "observed-flip-was-not-qualified"});

assert.deepEqual(classifyMarkerCandidate(analysis(), true), {
    action: "advance",
    reason: "valid-negative-probe"
});

assert.deepEqual(classifyMarkerCandidate(analysis({
    canaryResult: 0xFFFFFFFF,
    canaryType: -1
}), true), {action: "stop", reason: "probe-was-not-valid"});

assert.deepEqual(classifyMarkerCandidate(analysis({
    changedPaths: ["filler0"]
}), true), {action: "stop", reason: "probe-was-not-valid"});

assert.deepEqual(classifyMarkerCandidate(analysis({
    postCanaryHealth: {healthy: false}
}), true), {action: "stop", reason: "probe-was-not-valid"});

assert.deepEqual(classifyMarkerCandidate(analysis(), false), {
    action: "stop",
    reason: "worker-or-analysis-state-uncertain"
});

assert.deepEqual(classifyMarkerCandidate(null, true), {
    action: "stop",
    reason: "worker-or-analysis-state-uncertain"
});

const config = createFspIdentityConfig();
const candidateSetup = createMarkerCandidates(config.MARKER_OFFSET,
                                              config.MARKER_SWEEP_MIN_OFFSET,
                                              config.MARKER_SWEEP_MAX_OFFSET,
                                              config.MARKER_SWEEP_STEP
);
assert.equal(candidateSetup.ok, true);
assert.deepEqual(candidateSetup.offsets, [
    0x2340,
    0x1500, 0x1700, 0x1900, 0x1B00, 0x1D00,
    0x1F00, 0x2100, 0x2300, 0x2500, 0x2700
]);
assert.equal(candidateSetup.offsets.length, 11);
assert.deepEqual(createMarkerCandidates(0x300, 0x300, 0xB00, 0x400), {
    ok: true,
    offsets: [0x300, 0x700, 0xB00]
});
assert.deepEqual(createMarkerCandidates(0x2340, 0x300, 0x2700, 0), {
    ok: false,
    error: "invalid-marker-sweep-range"
});

const canaryBudgetConfig = config;
assert.equal(config.MAX_CONTROL_WAVES + config.MAX_MARKER_PROBES,
             config.MAX_TOTAL_CANARY_WAVES);
assert.equal(candidateSetup.offsets.length + 1, config.MAX_MARKER_PROBES);
assert.deepEqual(classifyCanaryBudget({
    profile: "negative",
    totalWaves: 12,
    controlWaves: 12,
    markerProbes: 0,
    config: canaryBudgetConfig
}), {allowed: true, category: "control"});
assert.deepEqual(classifyCanaryBudget({
    profile: "negative",
    totalWaves: 13,
    controlWaves: 13,
    markerProbes: 0,
    config: canaryBudgetConfig
}), {allowed: false, reason: "control-budget-exhausted"});
assert.deepEqual(classifyCanaryBudget({
    profile: "positive",
    totalWaves: 24,
    controlWaves: 13,
    markerProbes: 11,
    config: canaryBudgetConfig
}), {allowed: true, category: "marker"});
assert.deepEqual(classifyCanaryBudget({
    profile: "positive",
    totalWaves: 25,
    controlWaves: 13,
    markerProbes: 12,
    config: canaryBudgetConfig
}), {allowed: false, reason: "total-wave-budget-exhausted"});
assert.deepEqual(classifyCanaryBudget({
    profile: "blind-positive",
    totalWaves: 17,
    controlWaves: 13,
    markerProbes: 12,
    config: canaryBudgetConfig
}), {allowed: false, reason: "marker-probe-budget-exhausted"});

const blindPositiveEvidence = {
    allTransportsValid: true,
    canaryTransportValid: true,
    canaryResult: 0,
    canaryType: 0,
    preCanaryHealth: {transport: 0, result: 0, type: 1, healthy: true},
    postCanaryHealth: {healthy: true},
    changedPaths: ["canary"]
};
assert.equal(qualifiesBlindPositive(blindPositiveEvidence), true);
assert.equal(qualifiesBlindPositive({
    ...blindPositiveEvidence,
    canaryType: -1
}), false);
assert.equal(qualifiesBlindPositive({
    ...blindPositiveEvidence,
    canaryResult: 0x2EEA02,
    canaryType: -1
}), true);
assert.equal(qualifiesBlindPositive({
    ...blindPositiveEvidence,
    changedPaths: ["canary", "filler0"]
}), false);
assert.equal(qualifiesBlindPositive({
    ...blindPositiveEvidence,
    canaryTransportValid: false
}), false);
assert.equal(qualifiesBlindPositive({
    ...blindPositiveEvidence,
    postCanaryHealth: {healthy: false}
}), false);

console.log("Marker candidate checks passed.");
