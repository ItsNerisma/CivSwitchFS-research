# Voice contract for the comments pass (branch `docs/comment-voice`)

Local note (not versioned). It fixes what a comment rewrite is
allowed to do, so that batches stay consistent and easy to reread.

## Principle

Same technical fact, sentence a developer would write to a colleague. The
content is not rewritten, the phrasing and splitting are.

## Writing rules

1. Concrete subject, active verb. Name the real actor: the payload, the worker,
   `fsp-srv`, the caller, the loop, the `finally`. The passive voice remains only
   when the agent is unknown or irrelevant.
2. One idea per sentence. A sentence that stacks three facts separated by
   commas becomes two or three sentences, or a list.
3. Sequences in chronological order, with the explicit link: `first`, `then`,
   `only after`. A transaction comment reads like a recipe.
4. Simple verbs. `shows`, `keeps`, `drops`, `waits for`, `writes` replace
   `provides`, `ensures`, `facilitates`, `leverages`, `performs`.
5. Zero filler: `It is worth noting`, `Note that`, `Importantly`,
   `In order to`, `This ensures that`.
6. Zero empty adjectives: `robust`, `seamless`, `comprehensive`, `critical`.
7. No echo negation ("not just X, but Y"). State the positive.
8. Figures, offsets, sizes, paths, command ids, service names and
   identifier names are copied as is. Never rounded, never paraphrased.
9. What does not move: dividers `// ----- Name -----`, labels `S1` to
   `S22`, JSDoc blocks, the order of facts in a numbered sequence.
10. Layout: 4 spaces, 140 columns at most, no em dash or
    en dash (comma, colon or parentheses instead). A hex range keeps its plain hyphen (`0x40-0x60`).
11. Invent nothing. A false or stale comment is reported in the batch
    report, it is not fixed at random.

## Where the rewrite stops

- Forbidden to touch a code line, an identifier, a log string.
- No JSDoc added where there is none: that was the "missing
  contracts" intensity, set aside for this pass.
- A block that became longer than before must bring extra information (splitting,
  order), not chatter.

## Examples

Before:

```text
/*
 * Promotion only starts when every prerequisite is proven. The session and
 * the candidate handle are kept only after the User access proof succeeds.
 */
```

After:

```text
/*
 * Nothing gets promoted until every prerequisite holds. The session and the
 * candidate handle survive only if the User storage proof opens.
 */
```

Before:

```text
// readFsAddressBytes may prepend bytes from the start of its 0x28000-byte
// cache chunk even for a 0x40-0x60-byte object. The buffer must also hold
// the B descriptor and poison fill.
```

After:

```text
/*
 * readFsAddressBytes can prepend bytes from the start of its 0x28000-byte cache
 * chunk, even when the object is only 0x40-0x60 bytes. The buffer also has to
 * hold the B descriptor and the poison fill.
 */
```

## Batches

1. `src/core` root: `core.js`, `config.mjs`, `runtime.mjs`, `offsets.js`, `threads.js`, `log-format.mjs`.
2. `src/core/steps`: `setup.mjs`, `campaign.mjs`.
3. `src/core/steps`: `promotion.mjs`, `discovery.mjs`.
4. `src/core/steps`: `alias.mjs`, `cleanup.mjs`, `canary-stage.mjs`.
5. `src/core/ipc`: the seven files.
6. `src/core/wave` and `src/core/analysis`.
7. `src/core/helpers`.
8. `tools/` and `examples/`.

## Verification

Proof that only comments moved, then repository gate:

```sh
git diff -U0 -- src tools examples | grep -E '^[-+]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[-+]\s*(//|/\*|\*|\*/)'
npm run format -- <batch files>
npm run check
```
