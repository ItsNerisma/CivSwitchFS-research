# T2: readback of the neighbors before the wave

## Question

RE T109 showed that `c5` does not see class-51 slabs and that the production
candidate is page-backed because its layer-0 array is at chunk 0 of its slab.
T2 tests the consequence: if six neighbor storages are opened before the wave,
do their class-51 arrays share the candidate's span, and which of the six is at `k=0`?

## Setup

`T2_READBACK_NEIGHBORS = 6` in `src/core/config.mjs`.

1. Production opens the pin and the candidate as usual.
2. `openT2Neighbors` opens six `cmd 200` on the root session right after the candidate,
   before the hole and the wave. They are in `handles.extraStorages`.
3. The wave and the `0x670`/`0x1670` ladder run unchanged.
4. `prepareReleaseNeighbors` does not reopen the neighbors: it primes them (16 reads of
   `0x4000`) and returns the list to discovery.
5. `logT2NeighborReadbacks` reads `ALIAS_OFFSET` on each neighbor and writes
   `T2 NEIGHBOR i: <state> · bytes=<hex>`.

## Run

Fresh boot, airplane mode, one run per boot.

```sh
npm run send -- --save-logs <console-ip>
```

If cleanup says `recovered=no`, reboot before another run.

## Expected lines

- `T2 NEIGHBORS: opened 6/6 before the wave.` (or fewer if the session cap hits)
- `T2 NEIGHBOR 0: unchanged · bytes=...` for each neighbor
- `Alias readback: ...` on the candidate, then `T2 NEIGHBOR` if the wave copied
- `Neighbor scan: changed=...` in discovery

## Verdicts

| Line | Reading | Next step |
|---|---|---|
| a `T2 NEIGHBOR i: aliased` | neighbor i shares the span and receives the header | neighbor i is at `k=0`; adjust target selection |
| all `unchanged`, candidate `aliased` | `k=0` confirmed for the candidate, the neighbors are distinct arrays | the span is shared but the header touches only one array; discovery must see their `changed` on close |
| all `unchanged`, candidate `original`/`displaced` | the wave did not reach the span | check the ladder and the aim, not saturation |
| `T2 NEIGHBORS: opened 0/6` | the session cap rejects the neighbors | lower to 4 or 5, or open on a clone session |
| `T2 NEIGHBOR i: unavailable` | the read failed | check `ALIAS_OFFSET` and the handle |

## Run result (2026-12-06)

`logs/20261206-171023-231Z.log` : five attempts, `T2 NEIGHBORS: opened 6/6` on each,
candidate `+0x1b30`, pin 6960, 7/7 copy steps, but the alias readback is `original`
everywhere : 0x670 (attempts 1-2), 0x1670 (3-4), 0x2670 (5), `miss=total`. The lines
`T2 NEIGHBOR` do not come out : the memory search is skipped when the alias is `original`.
Attempt 5 moves the canary (`readfail=5`) : hard reboot before the next run.

The six neighbors (24 class-51 arrays) are not free : production aliased
4/4 at 0x1670 without them. Opening them before the wave moves the candidate's span, and the
ladder no longer bites. T2 therefore does not prove `k=0` : it first has to find an alias again.

## After the run

Hard reboot (the canary moved), then set `T2_READBACK_NEIGHBORS = 0` for production.
For a next T2, try 2-3 neighbors, or open them after the pin and before the candidate.
T2 does not change class-51 saturation; it only checks whether neighbors opened
before the wave share the candidate's span.
