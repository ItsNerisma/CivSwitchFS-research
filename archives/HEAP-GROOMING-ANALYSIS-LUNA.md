# Heap grooming analysis, luna

Static analysis of the five latest launches available in `logs/`, carried out on 2026-11-30 from the traces and the present code. No code or dump was modified. The goal is to distinguish what the runs demonstrate from what they leave open, then to propose the measurements that would give the most information about placement.

---

### Summary

The traces do not yet show that the K=142 groom improves stability. One K=142 launch reaches PID 1, but the next does not reproduce the outcome: out of four attempts, only one confirms the alias, and that window yields no candidate. Runs without groom also give mixed results, with a complete alias and a successful full run. The sample therefore does not allow attributing a gain or a loss to the groom.

The most useful result is elsewhere: "alias confirmed" and "useful memory window" are two distinct steps. In one K=142 run, the readback confirms the alias, but discovery reports zero modified links and zero candidates. The next diagnosis should therefore locate which cache slot was touched, instead of treating the readback of the single current slot as a complete verdict.

The groom does execute 142 reads according to its plan, but the counters show only a transient drop of `0x14000`, that is five blocks of `0x4000`. That does not prove it has no effect on free-list order. It means the logs do not prove a durable filling of 142 blocks.

---

### Run scope

| Log | Setting | Observed result |
|---|---|---|
| [20261130-214940-914Z.log](../../logs/20261130-214940-914Z.log) | Without groom, thresholds `0x2600/0x2810` | Three attempts rejected on `pre-release=0x690`. Timing margins are good, but copies are not accepted. This run does not measure alias landing. |
| [20261130-215241-054Z.log](../../logs/20261130-215241-054Z.log) | Without groom, thresholds `0x600/0x600`, stop after readback | Seven copies accepted on each attempt. Readback `original`, then `aliased`, `aliased`, that is two confirmed aliases out of three readbacks. |
| [20261130-215613-848Z.log](../../logs/20261130-215613-848Z.log) | Without groom, thresholds `0x600/0x600`, full run | Alias confirmed, eleven candidates found, address verified and User access obtained. |
| [20261130-221819-170Z.log](../../logs/20261130-221819-170Z.log) | K=142, thresholds `0x600/0x600`, full run | Alias confirmed, eight candidates found, address verified and User access obtained. |
| [20261130-222110-237Z.log](../../logs/20261130-222110-237Z.log) | K=142, thresholds `0x600/0x600`, full run | Four attempts: one fails on `changed-path`, one confirms the alias but finds no candidate, then two `original` readbacks. |

These runs are not independent repetitions of the same state. Successive attempts consume waves and commits, and heap state persists beyond a game restart. The K=0 versus K=142 comparison is therefore indicative, not causal.

---

### What the traces separate

#### Wave qualification does not predict landing

The reference-threshold run is blocked before copy because `0x690` is below `0x2600`, while margins generally exceed the time floor. With thresholds lowered to `0x600`, the seven steps can be accepted, but some readbacks remain `original`. An accepted wave indicates that its guards passed, not that the copy reached the intended descriptor.

The canary can also change during rejected waves. In the first attempt of [20261130-222110-237Z.log](../../logs/20261130-222110-237Z.log), `changed-path` prevents continuing a copy while the path has changed. This guard identifies a defect other than placement and must not be confused with a simple lack of churn.

#### A positive readback does not guarantee a fertile discovery window

In the second attempt of [20261130-222110-237Z.log](../../logs/20261130-222110-237Z.log), the readback indicates `aliased`. Discovery nevertheless reports `changed=0` and `candidates=0` on the six release rounds as well as the four watch rounds. The descriptor may have been modified without the examined window containing the sought FSP objects.

The generic score is not enough to settle it. This attempt shows `ptrs=280` and `blockPtrs=131`, but no candidate link changes. We must distinguish the alias write, the location of its window and the identity of the objects found.

---

### What K=142 actually measured

The code of [src/core/steps/groom.mjs](../../src/core/steps/groom.mjs) plans 142 reads of `0x4000` bytes, then invalidates the full range of the auxiliary storage. The size returned by `GetSize` and displayed in the logs is `0x1288ba0f8`, about 4.98 GB. The 142-block plan covers only `0x238000` bytes.

The `GROOM` lines of the two K=142 logs each show a drop of `counter3` by `0x14000` during filling, then its return to the starting value after invalidation. `counter5` does not move in those lines. The measured drop represents five blocks of `0x4000`, while 142 successful reads would correspond to `0x238000` of requested data.

The difference may come from entries evicted or reused during reads, from an effect spread over other counters, or from the fact that the counters do not represent a direct number of retained buffers. Current traces do not allow choosing among these explanations. The `blocks=142/142` message verifies the plan size and its execution without declared error. It does not prove that 142 blocks remain allocated at the same time.

Invalidation restores the counter, which is compatible with the groom mechanism. The same net delta does not, however, prove that free-list order is unchanged: the allocator can recover the same free amount while having a different order. That order is not observed in the logs.

Finally, the read of the candidate storage occurs after the groom. The traces then show an additional drop of `counter3` by `0x20000` before the alias. This intermediate step can consume or reorder the freed blocks. It remains to be demonstrated that the target allocation actually reuses the blocks freed by the auxiliary handle, rather than merely assuming the two handles share the relevant pool.

---

### Hypotheses to distinguish

1. **The groom acts on free-list order, but not on free volume.** The counters would return normally after invalidation, while the candidate would take a different address. Per-slot readback and an address witness should vary with K or with the read order.
2. **The cache retains only a few blocks at a time.** The `0x14000` delta would reflect a cap or reuse during the 142 reads. Counters per batch of reads would show whether the drop caps at five blocks.
3. **The auxiliary storage and the candidate do not reuse the same data pool.** In that case, the groom can allocate and free buffers without controlling the location of the candidate allocation. The sharing between handles must be tested before increasing K.
4. **The alias sometimes lands on a descriptor other than the one read by the current readback.** That case would make some `original` appear as false negatives. The model in [llm/HEAP-ADAPTIVITY.md](HEAP-ADAPTIVITY.md) describes ten `0x90`-byte descriptors, indexed by bucket, but the full scan remains to be validated on console.
5. **The descriptor is correctly modified, but the 2 MiB window misses the useful objects.** The `aliased` case with zero candidates is compatible with this hypothesis. We need a placement observable, not only a pointer score.

---

### Next priority measurement: scan the ten buckets

The current readback checks `ALIAS_OFFSET`, hence a single bucket. The model in [llm/HEAP-ADAPTIVITY.md](HEAP-ADAPTIVITY.md) gives an index `(offset >> 14) % 10` for ten slots. Control reads at `ALIAS_OFFSET + k × 0x4000`, for `k` from 0 to 9, could distinguish "nothing landed" from "the overwrite is visible in another slot" and locate the touched slot.

This measurement takes priority over an increase in K: it improves the oracle without adding a new copy wave. A reference read must be kept before the copies, the ten results compared after, and each read verified to correspond to the expected slot. The model indicates a testable lead, not yet proof that ten reads suffice in all conditions.

---

### Recommended experimental protocol

1. **Measure the groom dose.** Log the counter vector before the reads, at fixed intervals during filling, after filling and after invalidation. Also record the number of successful reads and the offset reached. This will tell whether the `0x14000` delta is a cap, a recycling or a limit of the observable.
2. **Verify sharing between handles.** Compare the behavior of a candidate read with and without auxiliary groom, in comparable starting states. Look for an allocation signal indicating whether the candidate takes the released blocks.
3. **Add multi-bucket readback as a diagnostic.** For each attempt where copies are accepted, record the results of the ten offsets and compare them with the control bytes. Do not treat `original` readbacks as equivalent before establishing this coverage.
4. **Compare modest doses before K=142.** Test K=0, then a few small doses, then a high dose. Keep the read order identical at first. Test increasing versus decreasing order only after measuring the dose effect.
5. **Separate starting states.** Trials of the same session are not independent. To compare doses, use starting states restored by hard reboot and keep the build, save, floors, pin, warmup and offset constant. Do not directly compare successive attempts as if they started from the same heap.
6. **Evaluate two separate rates.** Compute the confirmed-alias readback rate among accepted copies, then the useful-discovery rate among confirmed aliases. A groom can act on one without acting on the other.

---

### Conclusion

K=142 is a useful trial, but not a stabilization result. The traces show one complete success and a non-repetition, while the groom signal attests only a small transient variation of `counter3`. The most important uncertainty is now measurable: **which descriptor was touched, and does the candidate storage take the blocks freed by the auxiliary storage?** The ten-bucket readback and batch instrumentation should answer these questions before designing a placement solver.
