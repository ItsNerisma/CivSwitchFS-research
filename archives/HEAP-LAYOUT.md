# Heap layout during the cache-alias race

Reference diagram for the fsp-srv heap geometry that makes the cache alias
work. All offsets are for firmware 23.0.1, Civ VII 1.0.0, with the production
wave composition (11 active workers).

## What is deterministic vs. what is not

**Deterministic** (same firmware, same wave composition, same allocation order):
- The *relative* layout: buffer → gap → pin → descriptor array
- The distance `d = 0x2340` from buffer start to the descriptor array
- The decomposition: `d = pinCost (0x1B30) + SLOT_SIZE (0x800) + 0x10`
- The pin cost (6,960 bytes), measured via cmd 1009 heap counters

**Not deterministic** (depends on the race):
- Whether the freed reservation space is reused for the path buffer
- Whether the trigger's `GetEntryType` IPC is processed during the right window
- The absolute heap addresses (shift between game launches)

## Heap before the wave

W9 opens the persistent pin (`OpenContentStorage`, cmd 200) on the first wave.
The 59 reservation objects are still alive.

```
Low addresses                                                     High addresses
      │                                                                │
      ▼                                                                ▼
┌─────────────────────────────────────────┬───────┬────────┬───────────┐
│  59 reservation objects (59 × 0xD0)     │  gap  │  pin   │ desc array│
│  = 0x2FF0 bytes of heap                 │ 0x810 │ 0x1B30 │   0x5A0   │
│  kept alive by open handles             │       │        │ 10 entries│
└─────────────────────────────────────────┴───────┴────────┴───────────┘
                                                   ▲
                                                   │
                                          OpenContentStorage
                                          handle kept open
                                          across all waves
```

## Heap during the race (wave fires)

W9 closes the 59 reservation handles. The normalizer allocates the path buffer
in the freed space. The path bytes overflow past the buffer into adjacent heap.

```
Low addresses                                                     High addresses
      │                                                                │
      ▼                                                                ▼
┌─────────────────────────────────────────┬───────┬────────┬───────────┐
│▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│░░░░░░░│████████│▓MARKER▓▓▓│
│  path buffer (normalized copy)          │  gap  │  pin   │ desc array│
│  the trigger's 0x2441 bytes land here   │ 0x810 │ 0x1B30 │   0x5A0   │
└─────────────────────────────────────────┴───────┴────────┴───────────┘
│                                                            │
│◄──────────── d = 0x2340 ──────────────────────────────────►│
│                                                            │
│  path bytes written by the normalizer                      │
│  ════════════════════════════════════════════════════►      │
│  0x0000: /..\   (triggers the normalization bug)           │
│  0x0004: BBBBB  (filler, overwrites buffer itself)         │
│    ....: BBBBB  (filler, overwrites gap — free memory)     │
│    ....: BBBBB  (filler, overwrites pin — survives)        │
│  0x2340: alias header (18 bytes that rewrite the entry)    │
│  0x2352: BBB..NUL (rest of filler)                         │
│                                                            │
│  ONLY the 18 bytes at 0x2340 matter.                       │
│  Everything before is collateral damage that happens       │
│  not to break anything critical.                           │
```

## Why the path needs fragments

HIPC limits each message to ≤2 X descriptors of ≤0x800 bytes. To deliver
0x2441 bytes of path, the payload sends 5 IPC messages:

```
Message    Worker   Bytes         Heap coverage
─────────  ──────   ────────────  ─────────────────────────
cmd 1002   W2       piece 1/4     buffer offset 0x0800-0x0FFF  (filler)
cmd 1002   W3       piece 2/4     buffer offset 0x1000-0x17FF  (filler)
cmd 1002   W4       piece 3/4     buffer offset 0x1800-0x1FFF  (filler)
cmd 1002   W5       piece 4/4     buffer offset 0x2000-0x27FF  (contains marker)
cmd 7      W12      piece 0/4     buffer offset 0x0000-0x07FF  (/..\  + filler)
                     ▲ trigger
```

The fragments carry no useful data themselves — they are padding to extend the
arm so the marker at offset 0x2340 reaches the descriptor array.

## Why the pin cannot be removed or resized

The pin serves three roles simultaneously:

1. **Anchor**: keeps the descriptor array alive between waves (7 waves needed
   to install the full alias, one NUL byte per wave)
2. **Distance**: its size (0x1B30) is part of `d` — removing it would change
   where the marker must land
3. **Health reference**: cmd 1009 counters verify the pin costs exactly 6,960
   bytes; a mismatch rejects the wave

The pin is between the buffer and the target. Making it larger increases `d`,
requiring a longer path (more fragments). Making it smaller decreases `d` but
is not under our control — `OpenContentStorage` allocates what it allocates.

## Calibration procedure

`d` was found empirically, not by reverse engineering fsp-srv:

1. Measure `pinCost` via cmd 1009 heap counters (before/after `OpenContentStorage`)
2. Sweep marker offsets on console (13 values from 0x0800 to 0x27C0)
3. Only 0x2340 produced `readback "aliased"` — all others gave `"original"`
4. Decomposition: `0x2340 = 0x1B30 + 0x800 + 0x10` matches the measurement
5. The formula `pinCost + SLOT_SIZE + 0x10` is a model that fits the data on
   23.0.1 but has never been proven on another build

Changing the wave composition (number of workers, roles, timing) may change the
heap layout and invalidate `d`. Any such change requires a new aim sweep.
