# Phase 3 benchmark summary

Updated with an extreme / steady-state protocol (`0.1.0-beta.1` trees). Commit `20bc6cd`.

## Method (serious protocol)

Aligned with common WebGPU / engine harness practice (warm-up + multi-second sample +
percentiles, not a single mean over a short burst):

| knob             | value                                                                  | why                                                                                                 |
| ---------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| warm-up          | 120 frames                                                             | discard JIT, first shader compile, first uploads                                                    |
| samples          | 600 frames (~10 s at 60 Hz)                                            | steady-state; enough for p95/p99                                                                    |
| report           | **p50** (also mean, p95, p99, max)                                     | p50 = typical; p99/max = hitches                                                                    |
| Dawn canvas      | 256×256                                                                | fixed size; not 64×64 toy                                                                           |
| browser          | `dpr=1`, `antialias=false`, `flat`, `powerPreference=high-performance` | same knobs on both stacks                                                                           |
| capacity ladder  | stop past p50 > 100 ms                                                 | see [endel/webgpu-webgl-benchmarks](https://github.com/endel/webgpu-webgl-benchmarks) style ladders |
| metric (browser) | rAF interval ms                                                        | wall frame pacing under the browser; **not** GPU timestamp queries                                  |
| backends         | Tiga = WebGPU, R3F = WebGL                                             | not a pure API A/B; read with that caveat                                                           |

Dawn: `pnpm test:bench` → per-frame `advance(1)` after warm-up.  
Browser: `pnpm -C benchmarks/r3f dev:tiga|dev:r3f` → `?n=5000` / `?n=10000`.

Raw CSVs: [`scale.csv`](scale.csv), [`raycast.csv`](raycast.csv), [`instancing.csv`](instancing.csv),
[`profile.csv`](profile.csv), [`r3f.csv`](r3f.csv), [`gpu.csv`](gpu.csv), [`touch.csv`](touch.csv).

## Scale (Dawn) — individual meshes

p50 ms/frame after warm-up 120 + 600 samples.

| N      | p50    | p95    | p99    | max    | geometries |
| ------ | ------ | ------ | ------ | ------ | ---------- |
| 1 000  | 1.522  | 2.722  | 3.503  | 5.206  | 36         |
| 5 000  | 6.822  | 9.159  | 12.419 | 23.690 | 25         |
| 10 000 | 10.422 | 14.104 | 16.327 | 18.288 | 36         |
| 25 000 | 23.462 | 31.566 | 34.338 | 53.469 | 25         |
| 50 000 | 45.563 | 56.528 | 66.887 | 79.265 | 36         |

Ceiling: 50k still under 100 ms p50 on this host (no early stop).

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

At 50k, instancing is ~**108×** faster on p50 (0.56 vs 60.7 ms).

## Raycast (Dawn) — 5000 center clicks

Warm-up 120 + 60 frame samples for scene cost; click cost is wall ms for 5000 `click`s.

| N      | ms / 5000 clicks | hits | scene p50 |
| ------ | ---------------- | ---- | --------- |
| 1 000  | 3316.95          | 0    | 1.758     |
| 5 000  | 61999.04         | 5000 | 7.662     |
| 10 000 | 95865.58         | 0    | 12.217    |
| 25 000 | 212693.42        | 5000 | 17.182    |

## R3F compare (browser, extreme protocol)

Same grid, warm-up 120 + 600 rAF samples, fixed DPR/antialias. Tiga WebGPU vs R3F WebGL.

| stack | N      | p50   | p95   | p99   | max    | adapter        |
| ----- | ------ | ----- | ----- | ----- | ------ | -------------- |
| tiga  | 5 000  | 35.90 | 44.70 | 50.30 | 61.90  | browser-webgpu |
| r3f   | 5 000  | 22.90 | 33.30 | 34.20 | 40.80  | browser-webgl  |
| tiga  | 10 000 | 52.20 | 63.10 | 75.30 | 80.60  | browser-webgpu |
| r3f   | 10 000 | 39.80 | 49.50 | 59.10 | 111.80 | browser-webgl  |

On this agent browser: Tiga p50 is **higher** (slower) than R3F at both N — ~1.57× at 5k, ~1.31× at 10k.
R3F’s max hitch at 10k (111.8) is worse than Tiga’s (80.6). Different backends; not a pure renderer
overhead claim until both run WebGPU (or both WebGL) on the same adapter.

## Profile breakdown (Dawn) — where the time goes

Isolating harness in `benchmarks/profile/profile.bench.tsx` (commit `4148de7`+). Same warm-up /
600 samples where applicable. Units: **p50 ms** (frame or one prop flush); raycast is **ms per
click**.

| N | frame-empty | frame-static | prop-apply (signal+flush) | raycast / click |
| --- | --- | --- | --- | --- |
| 0 | 0.444 | — | — | — |
| 1 000 | — | 1.783 | 3.684 | 1.362 |
| 5 000 | — | 6.965 | 21.992 | 14.568 |
| 10 000 | — | 14.759 | 44.548 | 25.311 |

Reading (at 10k meshes):

1. **Empty frame loop** is cheap (~0.4 ms) — phases + flush + empty draw are not the story.
2. **Static N meshes** (~15 ms) is mostly “keep N Object3Ds in the scene and draw them”.
3. **Prop apply is the dominant reactive cost** (~45 ms): one shared signal → `flush()` → N
   position bindings. ~**3×** a static frame at the same N. This is the path a `useFrame` that
   writes JSX props pays every frame.
4. **Raycast** is expensive when interactive (~25 ms/click at 10k with handlers on every mesh).
   Scale with interactive object count, not with “is the loop slow”.

Implication for the R3F disappointment: a grid that updates through Solid props each frame pays
**prop-apply + draw**. Instancing (or mutating three objects in `useFrame` without JSX props)
avoids the N-binding flush. See AGENTS: take the object from `ref` and rotate it in `useFrame`.

## GPU / touch (manual)

Earlier harness rows remain in [`gpu.csv`](gpu.csv) / [`touch.csv`](touch.csv). Re-run locally on
discrete vs integrated GPUs for production claims.

## How to refresh

```sh
pnpm test:bench
pnpm test:bench -- benchmarks/profile/profile.bench.tsx
pnpm -C benchmarks/r3f dev:tiga   # ?n=5000 or 10000
pnpm -C benchmarks/r3f dev:r3f
```
