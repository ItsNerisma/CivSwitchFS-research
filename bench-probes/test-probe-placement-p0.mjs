/* Host-side tests for placement-probe send routing and readback qualification. */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./probe-placement.mjs", import.meta.url), "utf8");
const memory = new Map();
const packetCalls = [];
const PACKET = 0x1000n;
const OUTPUT = 0x123456789ABn;
const SEND = "send";
let transportResult = 0;
let protocolMagic = 0x4F434653;
let responseAt = 0x20;
let cmifResult = 0;
let fillDomainOutput = false;
let directRead = {error: 0, transport: 0, protocolOk: true};

function extractFunction(name) {
    const sourceFunction = source.match(new RegExp("function " + name + "\\([\\s\\S]*?\\n}"))?.[0];

    assert.ok(sourceFunction, "function " + name + " was not found");

    return sourceFunction;
}

const context = vm.createContext({
    ALIAS_OFFSET: 0x1400000,
    CMIF_MAGIC: 0x49434653,
    DOMAIN_BOX: 0x20,
    IPC_SEND_DISPATCHER: SEND,
    PACKET_BYTES: 0x2000,
    READBACK_BYTES: 16,
    READBACK_POISON: 0xA5,
    SFCO_MAGIC: 0x4F434653,
    GADGET_MEMSET: "memset",
    prepPacket: (packet, tag0, tag1, words) => {
        packetCalls.push({packet, tag0, tag1, words});

        for (let offset = 0n; offset < 0x200n; offset += 8n) {
            memory.set(packet + offset, 0n);
        }

        memory.set(packet, BigInt(tag0));
        memory.set(packet + 4n, BigInt(tag1));
    },
    write32: (address, value) => memory.set(address, BigInt(value) & 0xFFFFFFFFn),
    write64: (address, value) => memory.set(address, BigInt(value) & 0xFFFFFFFFFFFFFFFFn),
    read32: address => memory.get(address) ?? 0n,
    read8: address => memory.get(address) ?? 0n,
    call_rop: (gadget, address, value, count) => {
        assert.equal(gadget, "memset");

        for (let index = 0; index < Number(count); index++) {
            memory.set(address + BigInt(index), BigInt(value) & 0xFFn);
        }
    },
    sendIPC: (session, packet) => {
        assert.equal(session, 77);
        memory.set(packet + BigInt(responseAt), BigInt(protocolMagic));

        if (fillDomainOutput && transportResult === 0) {
            const descriptorFlags = memory.get(packet + 16n) ?? 0n;
            const output = memory.get(packet + 12n) |
                (((descriptorFlags >> 28n) & 0xFn) << 32n) |
                (((descriptorFlags >> 2n) & 0x7n) << 36n);

            for (let index = 0; index < 16; index++) {
                memory.set(output + BigInt(index), BigInt(0x20 + index));
            }
        }

        return transportResult;
    },
    cmifReply: () => ({at: responseAt, result: cmifResult}),
    ipcStorageRead: (handle, offset, size, output) => {
        assert.equal(handle, 42);
        assert.equal(size, 16);

        if (directRead.fill) {
            for (let index = 0; index < size; index++) {
                memory.set(output + BigInt(index), BigInt(0x10 + index));
            }
        }

        return directRead;
    }
});

const functionNames = [
    "prepareDomainStorageReadPacket",
    "readDomainStorage",
    "isSuccessfulStorageRead",
    "readStorageHex",
    "hasCompleteReadback",
    "classifyReadback",
    "summarizeReadbacks",
    "planTriggerSends"
];
vm.runInContext(functionNames.map(extractFunction).join("\n") + `
        this.prepareDomainStorageReadPacket = prepareDomainStorageReadPacket;
        this.readDomainStorage = readDomainStorage;
        this.isSuccessfulStorageRead = isSuccessfulStorageRead;
        this.readStorageHex = readStorageHex;
        this.classifyReadback = classifyReadback;
        this.summarizeReadbacks = summarizeReadbacks;
        this.planTriggerSends = planTriggerSends;
    `, context);

// ----- Domain IStorage::Read request encoding -----

context.prepareDomainStorageReadPacket(PACKET, 0x1234, 0x1400000, 16, OUTPUT);

const request = packetCalls.at(-1);
assert.equal(request.tag0, 4 | (1 << 24));
assert.equal(request.tag1, 0x10);
assert.equal(memory.get(PACKET + 8n), 16n);
assert.equal(memory.get(PACKET + 12n), 0x456789ABn);
assert.equal(memory.get(PACKET + 16n), BigInt((1 | (0x2 << 2) | (0x3 << 28)) >>> 0));
assert.equal(memory.get(PACKET + 0x20n), BigInt(1 | (0x20 << 16)));
assert.equal(memory.get(PACKET + 0x24n), 0x1234n);
assert.equal(memory.get(PACKET + 0x30n), 0x49434653n);
assert.equal(memory.get(PACKET + 0x38n), 0n);
assert.equal(memory.get(PACKET + 0x40n), 0x1400000n);
assert.equal(memory.get(PACKET + 0x48n), 16n);

// ----- Domain transport, CMIF and SFCO must all be valid -----

function assertReadResult(result, error, transport, protocolOk) {
    assert.equal(result.error, error);
    assert.equal(result.transport, transport);
    assert.equal(result.protocolOk, protocolOk);
}

transportResult = 0x123;
assertReadResult(context.readDomainStorage(77, 0x1234, 0, 16, OUTPUT, PACKET),
                 0x123, 0x123, false);

transportResult = 0;
protocolMagic = 0;
assert.equal(context.readDomainStorage(77, 0x1234, 0, 16, OUTPUT, PACKET).protocolOk, false);

protocolMagic = 0x4F434653;
responseAt = 0x3000;
assert.equal(context.readDomainStorage(77, 0x1234, 0, 16, OUTPUT, PACKET).protocolOk, false);

responseAt = 0x20;
cmifResult = 0x123;
assertReadResult(context.readDomainStorage(77, 0x1234, 0, 16, OUTPUT, PACKET),
                 0x123, 0, true);

cmifResult = 0;
assertReadResult(context.readDomainStorage(77, 0x1234, 0, 16, OUTPUT, PACKET),
                 0, 0, true);

// ----- A successful reply still needs to replace the poisoned output -----

const readBuffer = 0x8000n;
directRead = {error: 0, transport: 0, protocolOk: false};
assert.equal(context.readStorageHex({kind: "session", handle: 42}, 0, readBuffer, PACKET), null);

directRead = {error: 0, transport: 1, protocolOk: true};
assert.equal(context.readStorageHex({kind: "session", handle: 42}, 0, readBuffer, PACKET), null);

directRead = {error: 0x123, transport: 0, protocolOk: true};
assert.equal(context.readStorageHex({kind: "session", handle: 42}, 0, readBuffer, PACKET), null);

directRead = {error: 0, transport: 0, protocolOk: true};
assert.equal(context.readStorageHex({kind: "session", handle: 42}, 0, readBuffer, PACKET), null,
             "an untouched poisoned buffer is unreadable, even after an SFCO success");

directRead = {error: 0, transport: 0, protocolOk: true, fill: true};
assert.equal(context.readStorageHex({kind: "session", handle: 42}, 0, readBuffer, PACKET),
             "101112131415161718191a1b1c1d1e1f");

fillDomainOutput = true;
assert.equal(context.readStorageHex({kind: "domain", session: 77, object: 0x1234},
                                    0, readBuffer, PACKET),
             "202122232425262728292a2b2c2d2e2f");
fillDomainOutput = false;

// ----- Verdicts distinguish alias, unchanged, changed and unreadable -----

const before = {control: "control-before", alias: "alias-before"};
assert.equal(context.classifyReadback(before, before), "original");
assert.equal(context.classifyReadback(before, {control: "control-after", alias: "control-after"}),
             "aliased");
assert.equal(context.classifyReadback(before, {control: "control-before", alias: "changed"}),
             "changed");
assert.equal(context.classifyReadback(before, {control: "control-before", alias: null}),
             "unreadable");
assert.equal(context.summarizeReadbacks([]), "skipped");
assert.equal(context.summarizeReadbacks(["original", "changed"]), "changed");
assert.equal(context.summarizeReadbacks(["original", "unreadable"]), "unreadable");
assert.equal(context.summarizeReadbacks(["unreadable", "aliased"]), "aliased");

// ----- The two accounting sends, seven copy sends and post-send sample route correctly -----

const steps = [
    {fn: "wait"},
    {fn: SEND},
    {fn: SEND}
];
const triggerStart = steps.length;

for (let index = 0; index < 7; index++) {
    steps.push({fn: "signal"}, {fn: "signal"}, {fn: SEND});
}

const triggerEnd = steps.length;
steps.push({fn: SEND});

const plan = context.planTriggerSends(steps, triggerStart, triggerEnd, 42, 84);
assert.deepEqual(Array.from(plan.indexes), [1, 2, 5, 8, 11, 14, 17, 20, 23, 24]);
assert.deepEqual(Array.from(plan.handles), [42, 42, 84, 84, 84, 84, 84, 84, 84, 42]);

const doseOnly = context.planTriggerSends([{fn: SEND}, {fn: SEND}], 1, 1, 42, 84);
assert.deepEqual(Array.from(doseOnly.indexes), [0, 1]);
assert.deepEqual(Array.from(doseOnly.handles), [42, 42]);

console.log("placement probe P0 routing and readback tests passed");
