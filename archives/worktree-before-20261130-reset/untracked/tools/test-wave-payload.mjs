import assert from "node:assert/strict";
import {createFspIdentityConfig} from "../src/core/config.mjs";

const memory = new Map();
const descriptors = [];

globalThis.__CIVSWITCH_CORE_API__ = {
    write8(address, value) {
        memory.set(address.toString(), Number(value));
    },
    writeXDesc(request, descriptorIndex, address, length) {
        descriptors.push({
            request: request.toString(),
            descriptorIndex,
            address: address.toString(),
            length
        });
    }
};

const {configurePayload, configureProfile, nulWrites} =
    await import("../src/core/helpers/wave.mjs");
const config = createFspIdentityConfig();
const markerOffset = 0x2340;
const triggerBuf = 0x10000n;
const fragmentBufs = [0x20000n, 0x22000n, 0x24000n, 0x26000n];
const REQ = Array.from({length: 13}, (_, index) => BigInt(0x40000 + index * 0x2000));
const selectedDir = "/hole/selected";

function resetCapture() {
    memory.clear();
    descriptors.length = 0;
}

function readBytes(address, length) {
    const bytes = [];

    for (let index = 0; index < length; index++) {
        const value = memory.get((address + BigInt(index)).toString());
        assert.notEqual(value, undefined, "payload byte was not written");
        bytes.push(value);
    }

    return bytes;
}

function readConfiguredPayload(length) {
    const payload = [];
    let copied = 0;

    for (let piece = 0; copied < length; piece++) {
        const pieceLength = Math.min(config.SLOT_SIZE, length - copied);
        const buffer = piece === 0 ? triggerBuf : fragmentBufs[piece - 1];
        payload.push(...readBytes(buffer, pieceLength));
        copied += pieceLength;
    }

    return payload;
}

function assertFragmentLayout(payloadLength) {
    const fragmentCount = Math.ceil(payloadLength / config.SLOT_SIZE) - 1;
    assert.ok(fragmentCount <= fragmentBufs.length, "payload exceeds fragment buffers");
    assert.equal(descriptors.length, fragmentCount);

    for (let index = 0; index < fragmentCount; index++) {
        const expectedLength = Math.min(config.SLOT_SIZE,
                                        payloadLength - (index + 1) * config.SLOT_SIZE);
        assert.equal(descriptors[index].request, REQ[index + 2].toString());
        assert.equal(descriptors[index].descriptorIndex, 8);
        assert.equal(descriptors[index].address, fragmentBufs[index].toString());
        assert.equal(descriptors[index].length, expectedLength);
    }
}

function makeReferencePositivePayload(offset = markerOffset) {
    const payloadLength = Math.max(config.EXTENT_SIZE + 1, offset + selectedDir.length + 1);
    const payload = new Array(payloadLength).fill(0x42);
    payload[payload.length - 1] = 0;

    for (let index = config.POSITIVE_FILL_SEGMENT; index < offset;
        index += config.POSITIVE_FILL_SEGMENT + 1) {
        payload[index] = 0x2F;
    }

    for (let index = 0; index < selectedDir.length; index++) {
        payload[offset + index] = selectedDir.charCodeAt(index);
    }

    for (let index = offset + selectedDir.length; index < payloadLength - 1; index++) {
        payload[index] = 0x2F;
    }

    for (let index = 0; index < 4; index++) {
        payload[index] = "/..\\".charCodeAt(index);
    }

    return payload;
}

function makeReferenceCopyPayload(tailBytes) {
    const payload = new Array(markerOffset + tailBytes.length + 1).fill(0x42);
    payload[0] = 0x2F;
    payload[1] = 0x2E;
    payload[2] = 0x2E;
    payload[3] = 0x5C;

    for (let index = 0; index < tailBytes.length; index++) {
        payload[markerOffset + index] = tailBytes[index];
    }

    payload[payload.length - 1] = 0;
    return payload;
}

const positiveLength = config.EXTENT_SIZE + 1;
resetCapture();
const positiveResult = configureProfile("positive", {
    config,
    markerOffset,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(positiveResult.configured, true);
const positivePayload = readConfiguredPayload(positiveLength);
assert.deepEqual(positivePayload, makeReferencePositivePayload());
assert.deepEqual(positivePayload.slice(markerOffset, markerOffset + selectedDir.length),
                 Array.from(selectedDir, character => character.charCodeAt(0)));
assert.equal(positivePayload[positiveLength - 1], 0);
assertFragmentLayout(positiveLength);

const lowMarkerOffset = 0x300;
resetCapture();
const lowMarkerResult = configureProfile("positive", {
    config,
    markerOffset: lowMarkerOffset,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(lowMarkerResult.configured, true);
assert.deepEqual(readConfiguredPayload(positiveLength),
                 makeReferencePositivePayload(lowMarkerOffset));
assertFragmentLayout(positiveLength);

const highMarkerOffset = 0x2700;
const highMarkerLength = Math.max(positiveLength, highMarkerOffset + selectedDir.length + 1);
resetCapture();
const highMarkerResult = configureProfile("positive", {
    config,
    markerOffset: highMarkerOffset,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(highMarkerResult.configured, true);
const highMarkerPayload = readConfiguredPayload(highMarkerLength);
assert.deepEqual(highMarkerPayload, makeReferencePositivePayload(highMarkerOffset));
assert.equal(highMarkerPayload[highMarkerLength - 1], 0);
assert.ok(highMarkerLength <= config.SLOT_SIZE * (fragmentBufs.length + 1));
assertFragmentLayout(highMarkerLength);

resetCapture();
const unsupportedHighMarker = configureProfile("positive", {
    config,
    markerOffset: 0x2B00,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(unsupportedHighMarker.configured, false);
assert.equal(memory.size, 0);
assert.equal(descriptors.length, 0);

resetCapture();
const blindPositiveResult = configureProfile("blind-positive", {
    config,
    markerOffset,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(blindPositiveResult.configured, true);
const blindPositivePayload = readConfiguredPayload(positiveLength);
const expectedBlindPayload = new Array(positiveLength).fill(0x42);
expectedBlindPayload[0] = 0x2F; // /
expectedBlindPayload[1] = 0x2E; // .
expectedBlindPayload[2] = 0x2E; // .
expectedBlindPayload[3] = 0x5C; // backslash — the overflow trigger
expectedBlindPayload[positiveLength - 1] = 0;
assert.deepEqual(blindPositivePayload, expectedBlindPayload);
assert.deepEqual(blindPositivePayload.slice(0, 4), [0x2F, 0x2E, 0x2E, 0x5C]);
assertFragmentLayout(positiveLength);

for (const step of nulWrites(config.CACHE_ALIAS_PREFIX)) {
    resetCapture();
    const payloadLength = markerOffset + step.bytes.length + 1;
    const result = configurePayload(step.bytes, {
        config,
        markerOffset,
        REQ,
        fragmentBufs,
        triggerBuf
    });
    assert.equal(result.configured, true);
    const payload = readConfiguredPayload(payloadLength);
    assert.deepEqual(payload, makeReferenceCopyPayload(step.bytes));
    assert.deepEqual(payload.slice(markerOffset, markerOffset + step.bytes.length), step.bytes);
    assert.equal(payload[payload.length - 1], 0);
    assertFragmentLayout(payloadLength);
}

resetCapture();
const invalidProfile = configureProfile("positive", {
    config,
    markerOffset: config.SLOT_SIZE * (fragmentBufs.length + 1) - selectedDir.length,
    REQ,
    SCRATCH_DIR: "/hole",
    extentTotal: positiveLength,
    fragmentBufs,
    segments: [],
    selectedDir,
    triggerBuf
});
assert.equal(invalidProfile.configured, false);
assert.equal(memory.size, 0);
assert.equal(descriptors.length, 0);

resetCapture();
const invalidCopy = configurePayload([0x41], {
    config,
    markerOffset: config.SLOT_SIZE * (fragmentBufs.length + 1),
    REQ,
    fragmentBufs,
    triggerBuf
});
assert.equal(invalidCopy.configured, false);
assert.equal(memory.size, 0);
assert.equal(descriptors.length, 0);

console.log("Wave payload layout checks passed.");
