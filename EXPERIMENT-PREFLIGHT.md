# Preflight: what must be answered before spending a console

Two experiments were wasted for not doing this check: the trigger delay (capped by
the spacing gate) and the guard0 delay (rejected by the
shape gate). Both times, the failure mode was readable in the code before
the run. The six questions below are mandatory; if one has no
answer, the experiment is not ready.

## 1. Which gate can see this knob?

List the gates that measure a quantity the knob moves:
`shape` (overlapRoles must start before the trigger), `margin`
(W11 − W1 ≥ 300 µs), `no-abort` (spacingDecision, sampledCompleted,
sampledEarlyHole), `pre-release` (cache before/after the release),
`heap-restore` (counters around a wave), `pin-window` (pin in the canary span),
`pin-cost`, `paths`, `reserved === 59`. A knob absent from this list
is a knob that no gate constrains.

## 2. Does the gate require precisely what the knob removes?

`qualifyOverlap` requires that every `overlapRole` starts before the trigger. Delaying
a role therefore removes a condition that the gate requires: guaranteed rejection,
zero information. Check the direction of the requirement, not only its existence.

## 3. Is the observable produced before the gate?

`pages=` is written at group opening, inside the attempt, before
the copy: it survives a wave rejection. `readback=` exists only after seven
accepted steps: it survives nothing. Choose the observable according to what
remains readable when the experiment fails.

## 4. What is the reference, and with how many samples?

A reference from another boot is worth nothing if fsp-srv was relaunched. A
reference from the same session is worth a few minutes. And 8 attempts detect a
collapse (0/8), not a moderate shift: write it before, not after.

## 5. Can the arm fail at setup rather than at the test?

An arm that falls on `reservation-failed`, `pin-not-qualified` or
`payload-setup-failed` measures nothing. Verify that the arm setup is identical
to the reference setup, except for the variable.

## 6. What is the expected failure mode, and does it remain readable?

Write the table before the run: result → reading → next step, including the line
"everything is rejected". If a rejection cannot be distinguished from a miss, the experiment
cannot conclude.

## Lifecycle reminder

Any actor that holds handles (pin, ballast, group) must follow the pin lifecycle:
a field in `ctx`, closure on all exit paths, and a cleanup verdict that checks it. A
forgotten handle costs the right to retry, not only a wave.
