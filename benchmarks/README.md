# Benchmarks (Phase 3)

Phase 3 measures Tiga; it does not grow the public API. Exit check: a **published
benchmark table** (see `docs/roadmap.md`).

## What to measure

| Area | Question |
| ---- | -------- |
| Raycast | Cost of pointer hits as interactive object count grows |
| Scale | Thousands of Object3Ds / meshes: frame time, memory (`gpu()`) |
| GPU | Real adapters (not only Dawn / lavapipe): startup, sustained FPS |
| Touch | Multi-touch / mobile-like input vs mouse on the same scenes |
| Instancing | InstancedMesh paths vs one mesh per instance |
| R3F parity | Same scenes in Tiga and R3F, side by side numbers |

## Layout

```
benchmarks/
  README.md          # this file
  results/           # tables and raw runs (publish the summary table)
```

Harnesses (Vite app, Node `renderTest` scripts, R3F comparison) land here as they are
written. Keep packages under `packages/`; this folder stays measurement-only.

## Results

Published tables go in `results/` (markdown or CSV). Link the latest summary from the
roadmap Phase 3 exit check when it exists.
