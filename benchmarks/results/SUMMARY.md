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
[`profile.csv`](profile.csv), [`native.csv`](native.csv), [`native-browser.csv`](native-browser.csv), [`updates.csv`](updates.csv), [`r3f.csv`](r3f.csv), [`gpu.csv`](gpu.csv), [`touch.csv`](touch.csv).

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

Caveat: these rows used renderTest's default camera on a 256×256 canvas, which sees a few dozen
boxes (the `geometries` column); the rest are frustum-culled. They measure scene traversal and
culling at N objects, not drawing N objects. The frame split below draws the whole grid.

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

At 50k, instanced p50 is ~108× lower than individual (0.56 vs 60.7 ms). Phase 3 measures the
GPU unit (`InstancedMesh` via `<primitive>`), not a helper API. Declarative instance helpers
wait for Phase 7; 0.1 teaches `useFrame` + matrix writes instead.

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

## R3F compare, same backend (browser)

Both on WebGPU: R3F builds three's `WebGPURenderer` through its async `gl` factory
(`r3f.html?backend=webgpu`). Production builds (`preview:*`), same knobs as above, one laptop,
two sessions on 2026-12-09. `cpu` is JS time inside rAF callbacks per frame.

| stack      | N      | session | p50   | p95   | max     | cpu p50 |
| ---------- | ------ | ------- | ----- | ----- | ------- | ------- |
| tiga       | 5 000  | a       | 28.70 | 42.40 | 11919.3 | –       |
| r3f-webgpu | 5 000  | a       | 22.90 | 26.00 | 36.2    | –       |
| tiga       | 10 000 | a       | 41.50 | 46.10 | 2786.7  | –       |
| r3f-webgpu | 10 000 | a       | 32.70 | 35.50 | 38.9    | –       |
| tiga       | 5 000  | b       | 26.30 | 30.50 | 47.5    | 26.10   |
| r3f-webgpu | 5 000  | b       | 22.30 | 25.70 | 37.9    | 22.10   |
| tiga       | 10 000 | b       | 39.40 | 43.70 | 56.6    | 39.20   |
| r3f-webgpu | 10 000 | b       | 53.30 | 70.90 | 89.4    | 38.60   |

- At 5k Tiga is 15–25% slower in both sessions; at 10k it was 27% slower in session a and 26%
  faster in session b. R3F's own 10k p50 moved from 32.7 to 53.3 ms between sessions, so
  run-to-run spread on this laptop is as large as the gap.
- Session a's Tiga runs stalled for seconds (the tab likely lost focus; hidden pages were not
  flagged yet). p50 is kept; max and mean are not comparable.
- CPU per frame is about the whole interval: these frames are bound by JS submitting draws, not
  by the GPU.
- Dawn, most boxes drawn (89% at 5k, 64% at 10k; the rest fall outside the camera) ([`split.csv`](split.csv), `benchmarks/profile/split.bench.tsx`, fov 50
  at z = 80, 512×288): three renders the scene Tiga built 3–7% slower than the same grid built
  in plain three (5k: 61.5 vs 59.5 ms; 10k: 94.6 vs 88.8 ms), and Tiga's frame loop adds about
  1–2 ms on top. The cost is per object: in an earlier culled run, Tiga's meshes stayed slower when
  moved into a fresh scene, and plain meshes stayed fast inside Tiga's scene. It is
  not in the loop or the API.
- Verdict for beta: no benchmark forces an API break. The per-object render gap is a
  performance item to chase in beta.

## Native WebGPU, three.js and Tiga (browser)

The bench below, on Chrome 159 with an NVIDIA (Ampere) laptop GPU, 2026-12-22, production build:
`pnpm -C benchmarks/browser native`. CPU ms per frame until the submit, p50
([`native-browser.csv`](native-browser.csv)):

| scene                    | native | three.js | Tiga  | Tiga / three.js |
| ------------------------ | ------ | -------- | ----- | --------------- |
| 1 000 meshes, first run  | 0.45   | 3.21     | 3.76  | 1.17            |
| 1 000 meshes, second run | 0.51   | 3.91     | 3.86  | 0.99            |
| 5 000 meshes             | 2.41   | 22.76    | 27.41 | 1.20            |
| 10 000 meshes            | 4.40   | 47.79    | 55.48 | 1.16            |
| 10 000 instances, 1 draw | 0.035  | 0.090    | 0.095 | 1.06            |

- Tiga's frames cost 16–20% more CPU than plain three.js at 5 000 and 10 000 meshes, about 0.8–0.9 µs
  per mesh. At 1 000 the two runs disagree.
- three.js takes 7 to 11 times the CPU of WebGPU by hand here, against about 2 in Node: Chrome's
  WebGPU calls cost far less than Node's, so three's own work is most of the frame.
- With instancing Tiga and three.js are one timer step (5 µs) apart.
- Part of the gap was Tiga's object-to-element `WeakMap`, which held every geometry and material though
  nothing looked them up. The 0.2.0 build against one without those entries, 5 000 meshes, five
  passes in the same Chrome: 1.10 and 1.05 times plain three.js on average, with plain three.js against
  itself at 0.99. The build without them was faster in every pass. The table above is 0.2.0.
- What is left is open. Tiga's frame loop, its scene object, replacing the default geometry and
  material that `new Mesh()` makes, and other objects allocated between meshes made no measurable
  difference.

## Native WebGPU, three.js and Tiga (Dawn)

The same picture three ways on one device: WebGPU by hand, plain three.js, and Tiga 0.2.0. From
native to three is what three's scene graph and materials cost; from three to Tiga is what Tiga
costs. `benchmarks/native/native.bench.tsx`, 512×288, `NODE_ENV=production`, Ryzen 5 5600H, two
runs on 2026-12-22 ([`native.csv`](native.csv) holds the second). CPU ms per frame until the
submit, p50, run 1 / run 2:

| scene                       | native      | three.js      | Tiga          |
| --------------------------- | ----------- | ------------- | ------------- |
| 1 000 meshes, 1 000 draws   | 6.0 / 5.5   | 13.9 / 12.4   | 14.6 / 12.7   |
| 5 000 meshes, 5 000 draws   | 31.2 / 30.9 | 70.0 / 65.0   | 65.2 / 67.3   |
| 10 000 meshes, 10 000 draws | 64.0 / 63.2 | 142.6 / 146.4 | 137.8 / 140.3 |
| 10 000 instances, 1 draw    | 0.24 / 0.18 | 0.29 / 0.22   | 0.30 / 0.23   |

- Tiga and plain three.js are within 7% of each other, in both directions. That does not make them
  equal: Node's slow WebGPU calls hide the gap that the browser shows above.
- With one draw per box, a hand-written renderer needs a bit under half of three's CPU time.
- With instancing the three are within 0.1 ms. The number of draws decides, not the library.
- Read the ratios, not the milliseconds. In Node every WebGPU call crosses a native binding: native's
  four calls per box take about 6 µs. A browser has other call costs, so its ratios can differ too.
- The scene is still, and native does no culling, sorting or matrix updates. It is a floor, not a
  renderer you would ship. Changing props is in the profile below.
- The bench checks that all three draw the same pixels and that three and Tiga make the same
  number of draws, and waits for the GPU after each frame.

## State updates: Tiga, R3F, Threlte and TresJS (browser)

From a state write until the three.js object holds the new value, in µs, without drawing. Chrome 159,
Ryzen 5 5600H, 2026-12-25, median of three passes ([`updates.csv`](updates.csv)). Tiga 0.3.0-beta.1,
React Three Fiber 9.8.2 on React 19.3.1, Threlte 8.7.0 on Svelte 5.63.0, TresJS 5.13.0 on Vue 3.5.48.
[`../updates`](../updates/README.md) says what is held equal.

The page ran three times. The tables show the third run, with most other programs closed; the ranges
below hold in all three. The fastest library was the same in every case and pass. The second and
third runs agree closely. In the first, one mesh changing took Tiga up to twice as long, and a prop
took TresJS about half as long at 3 000 meshes. Why is not known.

**Props.** `position.x` follows the value. "Local" keeps it in each mesh's component, "lifted" in one
list in the parent.

| 1 000 meshes      | one, local | one, lifted | all, local | all, lifted |
| ----------------- | ---------- | ----------- | ---------- | ----------- |
| three.js, by hand | 0.06       | 0.06        | 4.8        | 4.9         |
| Tiga              | 1.7        | 2.1         | 497        | 847         |
| TresJS            | 7.0        | 9.6         | 5 815      | 6 730       |
| Threlte           | 11         | 14          | 835        | 1 890       |
| R3F, `memo`       | 117        | 244         | 1 825      | 1 842       |
| R3F, no `memo`    | –          | 1 413       | –          | 1 840       |

| 3 000 meshes      | one, local | one, lifted | all, local | all, lifted |
| ----------------- | ---------- | ----------- | ---------- | ----------- |
| three.js, by hand | 0.09       | 0.09        | 17         | 18          |
| Tiga              | 1.9        | 2.7         | 1 678      | 2 775       |
| TresJS            | 16         | 21          | 39 885     | 46 650      |
| Threlte           | 64         | 75          | 5 860      | 10 720      |
| R3F, `memo`       | 334        | 716         | 6 330      | 6 245       |
| R3F, no `memo`    | –          | 4 340       | –          | 5 905       |

**Shader uniforms.** Each mesh's component holds the value and a TSL uniform follows it: `useUniform()`
in Tiga, an effect or a watcher in the others.

|                   | 1 000, one | 1 000, all | 3 000, one | 3 000, all |
| ----------------- | ---------- | ---------- | ---------- | ---------- |
| three.js, by hand | 0.05       | 1.9        | 0.05       | 7.3        |
| Tiga              | 1.1        | 196        | 1.2        | 569        |
| TresJS            | 0.6        | 249        | 0.68       | 831        |
| Threlte           | 9.4        | 354        | 65         | 1 430      |
| R3F               | 167        | 2 155      | 424        | 9 015      |

- **Props:** Tiga was the fastest library in every case and pass.
- **Uniforms, all change:** Tiga was the fastest. TresJS takes 1.3 to 2.2 times as long, Threlte 1.8
  to 3, R3F 11 to 19.
- **Uniforms, one changes:** TresJS was the fastest in every pass: 0.6 to 0.8 µs, Tiga 1.1 to 2.5. A
  Vue watcher writes the uniform without rendering its component; a prop in the template renders it.
- **One prop changes:** Tiga's cost hardly grows with the number of meshes, 1.7 to 1.9 µs local and
  2.1 to 2.7 µs lifted. TresJS takes 1.8 to 8 times as long, Threlte 4 to 41, R3F with `memo` 41 to 329.
- **All props change at once:** R3F takes 2 to 4 times as long as Tiga, Threlte 2 to 4, TresJS 6 to 26.
- Changing all meshes by hand costs about a hundredth of any library's update, or less. For thousands
  of objects every frame, use a ref and `useFrame`, or one `InstancedMesh`.
- This is not frame time. A 60 Hz frame has 16 700 µs, so one mesh changing fits in every library here.
- Threlte took 10 to 38 s to mount 3 000 meshes in this page, the others well under one. Why is not
  known, and the page may be at fault, so it is not a result.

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
`useFrame` mutation or one `InstancedMesh` avoids N bindings (see skill / architecture).

## GPU / touch (manual)

Harness rows in [`gpu.csv`](gpu.csv) and [`touch.csv`](touch.csv). Fill additional discrete / integrated adapter rows from local runs.

## How to refresh

`pnpm test:bench` runs every bench and rewrites every CSV here; to run one file, pass it to
vitest directly as below (`pnpm test:bench -- <file>` still runs them all).

```sh
pnpm test:bench
pnpm exec vitest run --config vitest.bench.config.ts benchmarks/profile/profile.bench.tsx
pnpm -C benchmarks/r3f dev:tiga   # ?n=5000 or 10000
pnpm -C benchmarks/r3f dev:r3f
```
