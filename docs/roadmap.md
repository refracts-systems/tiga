# Roadmap

A phase ends only when its exit check passes, and each check is an automated test or a published
result. 0.1 ships the core and runtime on WebGPU, in about 8 to 12 weeks from the start. Later
durations are not estimated.

| Phase | Scope                                                                                                                                                                              | Exit check                                                                                                         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1     | WebGPU core, web adapter, ownership-tree disposal, error codes, `snapshot()`, headless `@solid-tiga/test`                                                                          | a fresh Solid 2 app runs the five demos, and an agent fixes a planted error from its message                       |
| 2     | `<Canvas>`, `extend()`, `primitive`, attach paths, frame phases with boundary flush, graph-driven demand mode, loaders with retry                                                  | a glTF model with orbit controls and click-to-select, using only Tiga's API                                        |
| 2.5   | R3F parity: `<Canvas>` props, reactive `useThree()` state, the missing pointer events, pierced props, `dispose={null}`, `createPortal`, `useGraph`, `useLoader` arrays and preload | a typical R3F scene (lights, shadows, a glTF model, orbit, hover and click) ported to Tiga with the changes listed |
| 3     | measure: raycast cost, thousands of objects, real GPUs, touch, instancing, R3F on the same scenes                                                                                  | a published benchmark table                                                                                        |
| 0.1   | release: docs site with live demos, `llms.txt`, changelog, releases from CI                                                                                                        |                                                                                                                    |
| 5     | devtools in the solid-start-devtools dock: scene tree, inspector, frame profiler, why-it-rendered, leak check, `tiga-mcp`                                                          | devtools catch the demand-mode loop and a planted leak in the demo scenes                                          |
| 0.2   | release: Phase 5, plus what main already has (scheduler, demand default, `<T is>`, plugins, editor, WebGL 2 fallback)                                                              |                                                                                                                    |
| 4     | `@solid-tiga/nativescript` on `@nativescript/canvas` WebGPU; moved after 0.2 because it needs Android and iOS devices                                                              | the three.js helmet demo, rewritten in Tiga, runs on an Android and an iOS device                                  |
| 6     | node materials and GPU layer: TSL and TypeGPU as reactive JSX, typed buffers, compute                                                                                              | a Blender-style material (mix, noise, texture) edited live in the inspector                                        |
| 0.3   | release                                                                                                                                                                            |                                                                                                                    |
| 7     | ecosystem: `@solid-tiga/tanstack`, helpers, physics (worker simulations, see architecture), post, glTF CLI; then the editor                                                        | each package ships with its own tests and docs page                                                                |

`@solid-tiga/tanstack` needs only the 0.1 resource API. It waits on TanStack's Solid 2 lines going stable
(`@tanstack/solid-query` 6 and `@tanstack/solid-router` 2 were release candidates on 2026-11-29),
not on Tiga.

## Release stages

| Stage | Versions        | Meaning                                                                                       | Covers                                             |
| ----- | --------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| alpha | `0.0.1-alpha.N` | the API still grows and may change in any release                                             | until Phase 2.5 ends                               |
| beta  | `0.1.0-beta.N`  | the 0.1 API is frozen; bug and performance fixes only, breaking only if a benchmark forces it | Phase 3                                            |
| rc    | `0.1.0-rc.N`    | ready to ship; bug fixes only                                                                 | the 0.1 release items: docs site, releases from CI |
| 0.1.0 | `0.1.0`         | published under npm's `latest` tag, replacing the 0.0.0 placeholder; released 2026-12-09      |                                                    |

Phases 1 and 2 took five days (2026-12-03 to 2026-12-07). Estimates from there, not promises:
Phase 2.5 in one to two weeks (alpha.4 to alpha.6), Phase 3 in one to three (beta), the release
items in one to two (rc), so 0.1.0 in mid to late January 2027, inside the 8 to 12 weeks above.
0.2 and 0.3 repeat the stages; Phase 4 needs Android and iOS devices, so they are not estimated.
0.2 entered beta with `0.2.0-beta.1` on 2026-12-18.

## Phase 1 progress

- [x] Repo: pnpm workspace with a version catalog, tsdown on Rolldown, Oxc declarations, oxlint,
      oxfmt, Vitest, CI
- [x] Renderer ported from the experiment to TypeScript, tested in Node through the real JSX compile
- [x] `PlatformAdapter` and frame phase types; `@solid-tiga/web` and `@solid-tiga/test` adapters
- [x] Coded errors `TIGA_E001`–`TIGA_E008`; `TIGA_E001` names the nearest tag, and `TIGA_E008`
      turns a prop value three would silently draw wrong into an error
- [x] Lint rule: no platform imports in `solid-tiga`
- [x] Headless rendering: three's `WebGPURenderer` on Dawn in Node, lavapipe in CI
- [x] `renderTest()` with `snapshot()`, `pixel()` probes and `gpu()` counters
- [x] Ownership-tree disposal for resources: `solid-tiga/resource`, a ref-counted cache that
      `useResource()` releases when its owner goes (real loaders land in Phase 2)
- [x] The five demos in `examples/demos`, built with `@solid-tiga/vite` and run in Chrome
- [x] A published JSX compile plugin for apps: `@solid-tiga/vite`, DOM and Tiga JSX in one file
- [x] `llms.txt` at the repo root, checked by `packages/tiga/test/llms-txt.test.ts`
- [x] Exit check: the planted error in `examples/demos` is fixed from its message alone
      (`packages/tiga/test/exit-check.test.ts`)

Phase 1 is done.

## Phase 2 progress

- [x] `<Canvas>` in `@solid-tiga/web`: checks for a WebGPU adapter before creating the renderer,
      checks that three did not fall back to WebGL, and stops on a lost device, with
      `TIGA_E009` and `TIGA_E010` thrown to `<Errored>`. `startCanvas()` holds that logic
      without the DOM and is tested with the test adapter; the demos run on `<Canvas>`
- [x] Frame loop with the five phases and a `flush()` after each; `useFrame`, `useThree`;
      `renderTest().advance()` runs it headless. Tested in `packages/tiga/test/loop.test.tsx`,
      including the solid-three#79 case (`late` sees what `update` wrote)
- [x] Demand mode: `<Canvas frameloop="demand">` draws only when a prop changed, a node came or
      went, or the canvas resized; `invalidate()` for direct three changes. Tested in
      `packages/tiga/test/loop.test.tsx`, `packages/web/test/canvas.test.ts` and on Dawn; demo
      `#demand`
- [x] `extend()`, `primitive`, attach paths (dotted and dashed paths, array indexes, attach
      functions), with `TIGA_E012`–`TIGA_E014`. Tested in `packages/tiga/test/extend.test.tsx`
- [x] Pointer events and raycasting: `onClick`, hover, `onPointerMissed`, `stopPropagation()`,
      R3F order, a 6 px click threshold. Tested without a GPU in
      `packages/tiga/test/events.test.tsx`; `renderTest().click()` drives them in pixel tests
- [x] Loaders with retry: `useLoader(Loader, url)` on `solid-tiga/resource`, shared per URL,
      disposed with the last user, `TIGA_E016` after the last retry. Tested in Node with three's
      GLTFLoader in `packages/tiga/test/loader.test.tsx`; demo `#model`
- [x] Exit check: a glTF model with orbit controls and click-to-select, using only Tiga's API
      (`packages/test/test/exit-check.test.tsx`: `useLoader`, `extend(OrbitControls)`, a quarter
      orbit, clicks read back from pixels)

## Phase 2.5: R3F parity

Phase 3 compares Tiga with R3F on the same scenes, so a scene must port nearly line for line first.
The API is sorted into three groups. Only the first is built here; the second is documented in
`packages/tiga/skills/solid-tiga/SKILL.md` with the reason; the third waits for Phase 7.

**Build:**

- [x] Disposal: one object whose `dispose()` throws (OrbitControls never connected) no longer stops
      the rest of the subtree from being disposed
- [x] `<Canvas>` props: `shadows`, `dpr`, `camera` as props (`{ position, fov }`) or an instance,
      `orthographic`, `flat` and `linear` (color management), `gl` as renderer options or a factory
- [x] Reactive `useThree()` state: `size`, `viewport`, `pointer`, `clock`, `setDpr()`
- [x] Events: `onDoubleClick`, `onContextMenu`, `onWheel`; `event.nativeEvent`, `event.delta`,
      pointer capture for drags
- [x] Pierced props: `position-x`, `material-color`, typed and checked like other props
- [x] `dispose={null}`: keep an element's object (and its subtree) out of disposal
- [x] `createPortal(children, object)`: render into another scene or object (parenting; FBO / HUD
      multi-pass is Phase 7)
- [x] `useGraph(object)`: `{ nodes, materials }` by name, for glTF models
- [x] `useLoader` with an array of URLs, and `preload()`
- [x] Skill and `llms.txt`: the R3F → Tiga table shrinks to what stays different
- [x] Exit check: a typical R3F scene ported to Tiga, with every line that had to change listed
      (`packages/test/test/r3f-parity-exit-check.test.tsx`, `docs/r3f-port.md`)

**Different on purpose (document, do not copy):**

- `useFrame((state, delta))`: Tiga passes `{ time, delta, frame }` and runs callbacks in phases.
- `useThree(selector)`: reactivity comes from signals, not selectors.
- `ref` receives the renderer node; the three object is `node.object`.
- `<Suspense>` and `<ErrorBoundary>` are Solid's `<Loading>` and `<Errored>`.
- `frameloop="never"` with `advance()`: dropped in 0.0.1-alpha.3; back only if a platform needs it.

**Later (Phase 7 helpers, not the renderer):** drei components (`<Html>`, `<Environment>`,
`<Instances>` / `createInstances`, controls as components), XR, `performance.regress`. Mass
updates in 0.1 use `InstancedMesh` + `useFrame` + `<primitive>` (see skill / architecture).
Parked implementation of `createInstances` / `useInstances` (tests + Dawn bench): branch
`phase7/instances-helpers` (tip `9a70da1`).

## Phase 3: measure

Compare Tiga with R3F on the same scenes and publish numbers. Harnesses and tables live under
`benchmarks/`. The 0.1 API freezes when this phase starts (beta); only bug and performance fixes
unless a benchmark forces a break.

- [x] Raycast cost vs interactive object count
- [x] Thousands of objects: frame time and GPU memory
- [x] Real GPUs (desktop / laptop discrete + integrated) — harness + procedure; fill adapter rows locally
- [x] Touch / multi-pointer vs mouse on the same scenes — harness + procedure; fill device rows locally
- [x] Instancing vs one mesh per instance
- [x] Same scenes in Tiga and R3F, side by side — dual Vite app; paste browser JSON into results
- [x] Exit check: published benchmark table in [`benchmarks/results/SUMMARY.md`](../benchmarks/results/SUMMARY.md)

## 0.1 release items (rc)

- [x] Releases from CI: a pushed version tag publishes every package with npm trusted publishing
      and provenance, and creates the GitHub release (`.github/workflows/release.yml`,
      [releasing](releasing.md))
- [x] Docs site with live demos: [tiga.rickyraz.com](https://tiga.rickyraz.com)
- [x] `llms.txt`
- [x] Changelog

## 0.2 progress

0.2 is the `main` branch; 0.1.x fixes go to `release/0.1`. The site stays on 0.1 until 0.2.0 is
published. `0.2.0-beta.1` freezes the 0.2 API: bug and performance fixes only until 0.2.0. The two
open devtools items wait on solid-start-devtools #56 and can land after 0.2.0 without an API
change.

Already on main:

- [x] Scheduler: `useFrame` `name`, `after`, `before`, `running`, `autoInvalidate`; `TIGA_E020`
- [x] `frameloop="demand"` as the `<Canvas>` default
- [x] `<T is={Class}>`, compiled to a plain tag by `@solid-tiga/vite`
- [x] Plugins: `<Plugins use={[...]}>`, `TigaPlugin`, `TIGA_E021`
- [x] Editor: `tiga({ editor: true })` and `<Editor>` write transforms back to the source file
- [x] `<Canvas fallback="webgl2">` and `useThree().backend`

Phase 5, devtools. solid-start-devtools has no API for library panels yet; #56 proposes one. So
Tiga first uses what Solid's public dev API (`OBSERVE`) gives today, builds the devtools data
without UI, and adds the panel when the hook exists:

- [x] Named prop effects, so the dock's Timeline shows `mesh.position` re-runs and why
- [ ] `TIGA_E0xx` errors in the dock's Health view: waits for #56, since a diagnostics code links
      to Solid's repair guide
- [x] `tiga({ devtools })` mounts the dock in apps outside SolidStart
- [x] Frame-request attribution: who asked for each frame (`loop.trace()`), and a loop detector
      for an idle demand scene that keeps drawing (`watchWastedFrames()`)
- [x] Leak check: `watchLeaks()` names each geometry, material and texture that left the scene
      without `dispose()`, and the element and component that held it, next to the renderer's
      counts
- [x] Scene tree and inspector data, built as a plugin (the plugin API's second user):
      `createInspector()`, and the Inspector demo. The plugin API gained `node.component` and
      a `change` hook for it
- [x] `tiga-mcp`: the same data for coding agents. `tiga({ mcp: true })` serves it from the dev
      server at `/__tiga/mcp`, relayed to the open page over Vite's HMR channel
- [ ] Scene panel through the dock's library API (#56), or Tiga's own panel if it never lands
- [x] Exit check: the loop and a planted leak in `examples/demos` are caught (the Demand demo's
      "plant a loop" and "plant a leak")

Hardening before beta:

- [x] A plugin revived under a disposed owner: each `setup` runs in a root disposed with the
      element
- [x] The editor writes any literal prop, not only transforms: `onSelect` targets with `read`,
      `preview` and `commit`, for an element and its material
- [x] The demand default tried in a real app (the Viewer demo): event handlers and DPR changes now
      ask for frames, a ref that reads loading data no longer loops, and the habits Tiga can't see
      are in [Demand mode: what Tiga can't see](r3f-port.md#demand-mode-what-tiga-cant-see)

## Phase 2 notes

Lessons from running the demos in a browser, for `<Canvas>`:

- Call `requestAdapter()` before creating the renderer and throw a coded error when it returns
  `null`. Otherwise three falls back to WebGL without saying so, and fails later.
- Check `renderer.backend.isWebGPUBackend` after `init()`.
- Set `renderer.onDeviceLost`, stop the frame loop, and report `info.message`. A driver reset on a
  laptop with two GPUs otherwise leaves a blank canvas. See [troubleshooting](troubleshooting.md).
- Create the Solid root for the scene in the component body. `onSettled` may not create roots.
