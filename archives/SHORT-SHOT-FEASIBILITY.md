# Static evidence of the short shot

Taken from the Ghidra export of the FS S2 23.0.1 module (local artifact, outside the repository). Reports `T74` and `T77` provide the context; this note keeps only what decides the short shot geometry.

Statuses: **proven** (read in the code), **deduced** (algebra on a measurement), **refuted**, **unknown**.

---

### What is proven

**The cursor of a new slab starts at the base and the chain goes up.** In slab initialization (`FUN_0020afc0`, carve branch), the cursor is set to the base (`plVar3[5] = plVar3[3]`), the used counter is reset to zero, then the chain is built by writing the next address into each chunk (`*puVar5 = puVar5 + chunkSize`).

Consequence: consecutive allocations in a new slab occupy `0x000`, `0x330`, `0x660`, `0x990`, `0xCC0`. Chunk 4 is served only after four allocations.

**A full slab is unlinked but keeps its pages.** At the end of an allocation, if the new cursor is zero, the code goes through `LAB_0020b2cc` and removes the slab from its class list. Freeing (`FUN_0020ba20`) reinserts an unlinked slab at the head, and returns the pages to the buddy (`FUN_00207d10`) only when the used counter falls back to zero.

Consequence: a slab that contains a held chunk stays alive, at its address, and cannot be coalesced.

**A request holds its buffer for its whole duration.** `FUN_000060c0` allocates `0x310` on entry, passes the buffer to the three normalization helpers, and frees it on exit. The module contains only two `0x310` allocation sites: this rename handler, and `FUN_00182f40`, a directory traversal loop.

Consequence: holding a chunk is possible without a race, and the holding duration is that of the request.

---

### What is deduced

`d = N * 0x1000 - k * 0x330`, with `N` live slabs under the array and `k` the index of the buffer chunk.

The two measured distances fall on the same value of `k`:

| `d` measured | `N` | `k` | Uniqueness |
|---|---|---|---|
| `0x2340` | 3 | 4 | only integer solution with `N` from 1 to 4 |
| `0x1340` | 2 | 4 | only integer solution with `N = 2` |

Chunk 4 is therefore solid, and `N` is the only variable.

---

### What is refuted

`S2-FS-ALLOCATOR.md` attributes the four live chunks to "two guards times a pair of paths". The mechanism is wrong: a rename allocates **one** buffer and reuses it for its two paths, so two guards bring only two chunks. The figure 4 remains right, its explanation does not.

The two remaining chunks come from an unidentified path, probably the path buffers of the other requests in the wave.

---

### What is unknown

What sets `N`. Between waves, the array is carved while none of our requests holds a chunk, so `N` reflects the game's FS activity at that instant. No IPC counter covers the B region, and the module has no dispatch table to link a command to its allocations.

It is this unknown that step 0 of the plan measures, and that the target wave would remove by making `N` depend on our own requests.

---

### Consequence for the strategy

The short shot does not ask to win a race, it asks that a `0x330` slab be alive and full at the moment the array is carved, with the page above free. A slab held by four chunks is alive and non-coalescable; that is enough for the array to land at `+0x1000`.

The parameter to control is therefore `N`, and it is unobservable from the payload. Any design that claims to predict it must first be measured by readback.
