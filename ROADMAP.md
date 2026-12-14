# Roadmap: this project stops at exposing fspSrv

CivSwitchFS delivers the promotion of the fsp-srv session to PID 1 and exposes it
as `globalThis.fspSrv` for follow-up payloads. Its scope stops there.

The post-fspSrv work (retained endpoint, FS layout, native workers, then
NSO/NRO/ELF launch in a dedicated process) lives in the
CivSwitchNativeLoader project, with its own roadmap and its own findings:

- `CivSwitchNativeLoader/llm/ROADMAP.md`
- `CivSwitchNativeLoader/llm/FINDINGS.md`

History: the 2026-11-16 roadmap (milestones M0-M8, ns2jb replication) was
written here before the two projects split, then moved to
CivSwitchNativeLoader. This file is now only a pointer.

The hardware facts specific to CivSwitchFS (IPC worker frames, fork bricks,
extended path fragments) stay in this repository's `llm/FINDINGS.md`.

The placement model and the proposed wave structure are in
[`FS-S2-ALLOCATOR-REPORT.md`](FS-S2-ALLOCATOR-REPORT.md). The current
evidence lives in [`FLOOR-SWEEP.md`](FLOOR-SWEEP.md) (bannered),
[`SHOT-MODEL.md`](SHOT-MODEL.md) (bannered) and the placement/wave findings.
