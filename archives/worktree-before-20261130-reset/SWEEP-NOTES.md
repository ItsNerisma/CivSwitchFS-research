# Marker sweep archive

This archive preserves the pre-reset worktree. `tracked.patch` contains every tracked-file change against the recorded `HEAD`. The `untracked/` directory preserves all four untracked files, including the deterministic implementation guide. The live guide remains at the repository root.

## Why the canary sweep is being removed

Hardware runs documented in `llm/FINDINGS.md` on 2026-11-30 showed the same canary flip rate at marker offsets `0x2100` and `0x2340` (2/5). The overflow fills the CacheEntry area with `/` regardless of the selected marker offset. A canary flip therefore cannot identify a valid offset.

The alias readback does distinguish the tested offsets: at `0x2100`, the pipeline completed its field copies but readback showed the original bytes rather than the alias. That makes readback a candidate discriminator, not proof that trying many offsets is safe or affordable.

## Preserved implementation

The archived patch and source snapshot include the marker parameterization, candidate-grid helper, canary probing logic, and associated tests. They are historical material, not approved implementation. In particular, do not restore the canary-based candidate classification as an offset-selection signal.

## Questions for the next implementation pass

1. Can a differential storage read distinguish a useful cache change before the full alias-copy sequence, or does it only report the final alias state?
2. Does the double-poison read reliably prove that the service wrote the receive buffer on this IPC path?
3. What is the minimum safe work required to test one offset? The guide estimates 10 to 30 overflow waves per candidate, up to 300 for the grid. Each retry also needs an explicit cleanup and uncertain-state policy.
4. Should marker parameterization be reintroduced as a separate, small change with `0x2340` as the default, before adding any discovery loop?

No console operation was run as part of this archive or reset.
