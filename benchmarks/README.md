# Benchmarks (Phase 3)

Phase 3 measures Tiga; it does not grow the public API. Exit check: a **published
benchmark table** (see `docs/roadmap.md`).

## What to measure

| Area | Folder | Question |
| ---- | ------ | -------- |
| Raycast | `raycast/` | Cost of pointer hits as interactive object count grows |
| Scale | `scale/` | Thousands of Object3Ds / meshes: frame time, memory (`gpu()`) |
| GPU | `gpu/` | Real adapters (not only Dawn / lavapipe): startup, sustained FPS |
| Touch | `touch/` | Multi-touch / mobile-like input vs mouse on the same scenes |
| Instancing | `instancing/` | InstancedMesh paths vs one mesh per instance |
| R3F parity | `r3f/` | Same scenes in Tiga and R3F, side by side numbers |

## Layout

```
benchmarks/
  README.md
  raycast/           # pointer / raycast cost
  scale/             # thousands of objects
  gpu/               # real GPU adapters
  touch/             # touch vs mouse
  instancing/        # InstancedMesh vs many meshes
  r3f/               # Tiga vs R3F same scenes
  results/           # published tables and raw runs
```

Each area folder holds its harness (Vite app, Node `renderTest` script, or both) as
it is written. Keep library code under `packages/`; this tree is measurement-only.

## Results

Published tables go in `results/` (markdown or CSV). Link the latest summary from the
roadmap Phase 3 exit check when it exists.
