# payload-knobs-2026-12-14: the payload at all configurations, stopped

Frozen copy of `src/` at commit `2b27db0` (clean working tree, verified by diff) and of the payload built that day: `dist-core.js`, 350 816 bytes, sha256 `c69fca7087e38c30a9765e201189f10c8acc57673d6af5eb9263c6d18ffd62b4`.

## Why this copy exists

The findings and the root documents describe knobs and the branches they arm: c3 saturation (`SATURATION_LEAVE_C3`, ALLOC-83), amortized release (`COPY_RELEASE_EVERY_N_STEPS`, post-mortem of [`../../AMORTIZED-RELEASE-PROTOCOL.md`](../../AMORTIZED-RELEASE-PROTOCOL.md)), multiple copies per wave (`COPY_SENDS_PER_WAVE`, [`../../HANDOFF-SEVEN-COPIES-ONE-WAVE.md`](../../HANDOFF-SEVEN-COPIES-ONE-WAVE.md)), shot and guard ladders. After the production freeze, these paths disappear from the send payload; this folder remains the code that these texts cite. A finding that names a knob or a trial branch is read here, not in the live `src/`.

## What production keeps

The real path, frozen: the values that the findings qualified, verbose mode, and the page ladder formula. No trial branch travels in the production payload.

## Status

Stopped on 2026-12-14, one day before the unwrapping. This folder is not an instruction, in the sense of the archives [`README.md`](../README.md): rereading it to understand a decision is legitimate, executing it is not.

## The host tests

Three findings cite host tests as proof: `tools/test-log-state.mjs` (STATE, lines L4-L6), `tools/test-marker-correction.mjs` (PROMO) and `tools/test-cache-floor.mjs` (ALIAS, `resolveCacheFloors`). Their live versions lost the functions removed by the freeze, so the three files are copied under [`tools/`](tools/) at the same commit `2b27db0`, verified by diff.
