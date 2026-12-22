# Benchmarks (Phase 3)

Phase 3 measures Tiga; it does not grow the public API. Exit check: the published table in
[`results/SUMMARY.md`](results/SUMMARY.md).

## What to measure

| Area       | Folder                | Question                                                         |
| ---------- | --------------------- | ---------------------------------------------------------------- |
| Raycast    | `raycast/`            | Cost of pointer hits as interactive object count grows           |
| Scale      | `scale/`              | Thousands of Object3Ds / meshes: frame time, memory (`gpu()`)    |
| GPU        | `gpu/` + `browser/`   | Real adapters (not only Dawn / lavapipe): startup, sustained FPS |
| Touch      | `touch/` + `browser/` | Multi-touch / mobile-like input vs mouse on the same scenes      |
| Instancing | `instancing/`         | InstancedMesh via `<primitive>` vs one mesh per instance         |
| Native     | `native/`             | The same picture in WebGPU by hand, plain three.js and Tiga      |
| Updates    | `updates/`            | What one state change costs in Tiga, R3F, Threlte and TresJS     |
| R3F parity | `r3f/`                | Same scenes in Tiga and R3F, side by side numbers                |

## Layout

```
benchmarks/
  README.md
  lib/               # shared timing, scene builders, CSV writers
  raycast/           # Dawn: pointer / raycast cost
  scale/             # Dawn: thousands of objects
  instancing/        # Dawn: InstancedMesh vs many meshes
  native/            # Dawn: WebGPU by hand vs three.js vs Tiga
  updates/           # browser: state updates, four libraries; not in the workspace
  gpu/               # manual GPU procedure (points at browser/)
  touch/             # manual touch procedure (points at browser/)
  browser/           # Vite pages for gpu + touch
  r3f/               # Vite dual app: Tiga vs R3F
  results/           # published SUMMARY.md and raw CSVs
```

Dawn harnesses use `renderTest()` and run only via:

```sh
pnpm test:bench
```

Normal `pnpm test` does not include them. Browser apps stay private workspace packages
(`@solid-tiga/bench-r3f`, `@solid-tiga/bench-browser`); React / R3F are never dependencies of
`solid-tiga`.
