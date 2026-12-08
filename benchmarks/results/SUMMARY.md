# Phase 3 benchmark summary

Results for `0.1.0-beta.1`. Extreme / steady-state protocol. Profile rows from commit `0a97000`;
earlier Dawn / browser rows from `4148de7` tree measurements (see CSVs for per-row `commit`).

## Method

Warm-up + multi-second samples + percentiles (not a short mean-only burst):

| knob             | value                                                                  | why                                              |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------------------ |
| warm-up          | 120 frames                                                             | discard JIT, first shader compile, first uploads |
| samples          | 600 frames (~10 s at 60 Hz)                                            | steady-state; enough for p95/p99                 |
| report           | p50 (also mean, p95, p99, max)                                         | p50 = typical cost; p99/max = hitches            |
| Dawn canvas      | 256×256                                                                | fixed size across Dawn runs                      |
| browser          | `dpr=1`, `antialias=false`, `flat`, `powerPreference=high-performance` | same knobs on both stacks                        |
| capacity ladder  | stop past p50 > 100 ms                                                 | capacity ceiling for scale sweeps                |
| metric (browser) | rAF interval ms                                                        | wall frame pacing; not GPU timestamp queries     |
| backends         | Tiga = WebGPU, R3F = WebGL                                             | different APIs; compare with that constraint     |

Dawn: `pnpm test:bench` → per-frame `advance(1)` after warm-up.  
Browser: `pnpm -C benchmarks/r3f dev:tiga|dev:r3f` → `?n=5000` / `?n=10000`.

Raw CSVs: [`scale.csv`](scale.csv), [`raycast.csv`](raycast.csv), [`instancing.csv`](instancing.csv),
[`use-instances.csv`](use-instances.csv), [`profile.csv`](profile.csv), [`r3f.csv`](r3f.csv),
[`gpu.csv`](gpu.csv), [`touch.csv`](touch.csv).

## Scale (Dawn) — individual meshes

p50 ms/frame after warm-up 120 + 600 samples.

| N      | p50    | p95    | p99    | max    | geometries |
| ------ | ------ | ------ | ------ | ------ | ---------- |
| 1 000  | 1.522  | 2.722  | 3.503  | 5.206  | 36         |
| 5 000  | 6.822  | 9.159  | 12.419 | 23.690 | 25         |
| 10 000 | 10.422 | 14.104 | 16.327 | 18.288 | 36         |
| 25 000 | 23.462 | 31.566 | 34.338 | 53.469 | 25         |
| 50 000 | 45.563 | 56.528 | 66.887 | 79.265 | 36         |

50k stayed under 100 ms p50 on this host (ladder did not stop early).

## Instancing (Dawn) — individual vs `InstancedMesh`

| mode       | N      | p50    | p95    | p99    |
| ---------- | ------ | ------ | ------ | ------ |
| individual | 1 000  | 1.758  | 2.946  | 3.621  |
| instanced  | 1 000  | 0.332  | 0.486  | 0.653  |
| individual | 5 000  | 9.572  | 12.565 | 16.919 |
| instanced  | 5 000  | 0.282  | 0.477  | 2.170  |
| individual | 10 000 | 15.785 | 20.059 | 24.060 |
| instanced  | 10 000 | 0.314  | 1.185  | 2.083  |
| individual | 25 000 | 35.787 | 43.846 | 52.396 |
| instanced  | 25 000 | 0.415  | 0.900  | 1.249  |
| individual | 50 000 | 60.736 | 78.291 | 87.993 |
| instanced  | 50 000 | 0.562  | 1.239  | 1.631  |

At 50k, instanced p50 is ~108× lower than individual (0.56 vs 60.7 ms).

## `useInstances` (Dawn) — API vs N meshes

Same protocol as above; `useInstances` writes one `InstancedMesh` from a reactive list
(`benchmarks/instancing/use-instances.bench.tsx`, commit `6374c48`).

| mode               | N      | p50    | p95    | p99    | geometries |
| ------------------ | ------ | ------ | ------ | ------ | ---------- |
| individual meshes  | 1 000  | 0.794  | 1.993  | 2.736  | 36         |
| `useInstances`     | 1 000  | 0.361  | 0.544  | 0.811  | 1          |
| individual meshes  | 5 000  | 5.378  | 7.700  | 8.902  | 25         |
| `useInstances`     | 5 000  | 0.626  | 0.993  | 1.468  | 1          |
| individual meshes  | 10 000 | 10.188 | 13.489 | 15.654 | 36         |
| `useInstances`     | 10 000 | 1.563  | 2.195  | 2.807  | 1          |

At 10k, `useInstances` p50 is ~6.5× lower than N meshes (1.56 vs 10.2 ms). Raw
`InstancedMesh` via `<primitive>` stays cheaper still (see table above); the API pays one
`useFrame` pass to sync matrices from the list.

## Raycast (Dawn) — 5000 center clicks

Warm-up 120 + 60 frame samples for scene cost; click cost is wall ms for 5000 `click`s.

| N      | ms / 5000 clicks | hits | scene p50 |
| ------ | ---------------- | ---- | --------- |
| 1 000  | 3316.95          | 0    | 1.758     |
| 5 000  | 61999.04         | 5000 | 7.662     |
| 10 000 | 95865.58         | 0    | 12.217    |
| 25 000 | 212693.42        | 5000 | 17.182    |

## R3F compare (browser)

Same grid, warm-up 120 + 600 rAF samples, fixed DPR/antialias. Tiga WebGPU vs R3F WebGL.

| stack | N      | p50   | p95   | p99   | max    | adapter        |
| ----- | ------ | ----- | ----- | ----- | ------ | -------------- |
| tiga  | 5 000  | 35.90 | 44.70 | 50.30 | 61.90  | browser-webgpu |
| r3f   | 5 000  | 22.90 | 33.30 | 34.20 | 40.80  | browser-webgl  |
| tiga  | 10 000 | 52.20 | 63.10 | 75.30 | 80.60  | browser-webgpu |
| r3f   | 10 000 | 39.80 | 49.50 | 59.10 | 111.80 | browser-webgl  |

Tiga p50 / R3F p50 ≈ 1.57× at 5k and ≈ 1.31× at 10k on this host. At 10k, R3F max (111.8) exceeds Tiga max (80.6). Backends differ (WebGPU vs WebGL); equal-backend runs are needed before attributing the gap to the renderer alone.

## Profile breakdown (Dawn)

Harness: `benchmarks/profile/profile.bench.tsx`. Warm-up 120 + 600 samples where applicable.
Units: p50 ms per frame or per prop flush; raycast column is ms per click.

**After** = coalesced root `onChange` / `invalidate` + `TIGA_E008` `toArray` checks only when
`NODE_ENV !== "production"` (bench run with `NODE_ENV=production`).

| N      | frame-static (after) | prop-apply (before) | prop-apply (after) | Δ    | raycast / click (after) |
| ------ | -------------------- | ------------------- | ------------------ | ---- | ----------------------- |
| 1 000  | 1.790                | 3.684               | 2.620              | −29% | 1.125                   |
| 5 000  | 6.508                | 21.992              | 16.296             | −26% | 9.768                   |
| 10 000 | 11.270               | 44.548              | 41.294             | −7%  | 23.489                  |

Empty frame loop remains ≈ 0.4 ms. Prop apply is still ~3× a static frame at 10k: Solid’s N
render effects and `Vector3.set` dominate; coalesce + skipping prod `toArray` help most at
1k–5k. Updating a large grid through JSX props each frame still pays that path; `ref` +
`useFrame` mutation or `InstancedMesh` avoids N bindings (see `AGENTS.md`).

## GPU / touch (manual)

Harness rows in [`gpu.csv`](gpu.csv) and [`touch.csv`](touch.csv). Fill additional discrete / integrated adapter rows from local runs.

## How to refresh

```sh
pnpm test:bench
pnpm test:bench -- benchmarks/profile/profile.bench.tsx
pnpm -C benchmarks/r3f dev:tiga   # ?n=5000 or 10000
pnpm -C benchmarks/r3f dev:r3f
```
