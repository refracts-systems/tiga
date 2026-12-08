# Architecture

This is the in-repo summary of the Tiga roadmap and spec. Where they disagree, update this file in
the same change as the code.

## Goal

The abstractions R3F gives React (a JSX scene graph, frame hooks, pointer events, loaders), for
Solid 2, with an engine's habits (frame phases, an inspector, node materials) and WebGPU from the
first release. Tiga matches R3F's API where it can, not its runtime.

## Layers

| Layer | Name           | What it is                                                                           | Package                                                     |
| ----- | -------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| L0    | Renderer       | `@solidjs/universal` renderer over real three objects: props, args, attach, disposal | `solid-tiga`                                                |
| L1    | Runtime        | `<Canvas>`, frame loop, events, resources, platform adapters                         | `solid-tiga`, `@solid-tiga/web`, `@solid-tiga/nativescript` |
| L2    | Devtools       | scene tree, inspector, profiler, why-it-rendered, leak check, `tiga-mcp`             | planned                                                     |
| L3    | Node materials | TSL and TypeGPU functions as reactive JSX                                            | planned                                                     |
| L4    | Ecosystem      | helpers, physics, post, `@solid-tiga/tanstack`                                       | planned                                                     |
| L5    | Editor         | a scene editor built from the devtools panels                                        | long term                                                   |

## Packages

The split copies Solid 2: `solid-js` holds the core and has no platform subpath, and
`@solidjs/web` and `@solidjs/universal` are separate packages with `solid-js` as a peer.

| Package                    | Holds                                                                 | Peers                                                        | Solid 2 counterpart    |
| -------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------- |
| `solid-tiga`               | renderer, catalogue, JSX types, errors, frame loop, events, resources | `solid-js`, `@solidjs/universal`, `three`                    | `solid-js`             |
| `@solid-tiga/web`          | browser adapter and its `<Canvas>`                                    | `solid-tiga`                                                 | `@solidjs/web`         |
| `@solid-tiga/nativescript` | NativeScript adapter and its `<Canvas>`                               | `solid-tiga`, `@nativescript/core`, `@nativescript/canvas`   | none                   |
| `@solid-tiga/test`         | headless adapter, `renderTest`                                        | `solid-tiga`                                                 | none                   |
| `@solid-tiga/vite`         | Vite plugin: DOM and Tiga JSX in one file                             | `solid-tiga`, `@solidjs/vite-plugin`, `@solidjs/web`, `vite` | `@solidjs/vite-plugin` |

Rules: `solid-tiga` imports nothing from a platform (oxlint checks it). An app installs `solid-tiga` plus one
platform package. All packages release at one version.

## Renderer (L0)

- Tags come from a **catalogue** object (`packages/tiga/src/catalogue.ts`). The JSX types are
  derived from its type, so a tag type-checks exactly when the renderer can build it.
- Solid holds an `Instance`, not the three object. The instances form a **shadow tree**, because
  materials and geometries never appear in `Object3D.children` but Solid still needs a parent and a
  next sibling for every node.
- **Props:** a property whose value has `set()` (Vector3, Euler, Color) is mutated with
  `set(...value)`; anything else is assigned. Dashed names pierce like R3F (`position-x`,
  `material-color`): each is its own Solid binding, so an async memo holds only that leaf. `args`
  are constructor arguments; a later change to `args` rebuilds the object in place and moves props
  and children over. `attach` names the parent property, or a path into it (`material.map`,
  `material-0`), or is a function that attaches by hand and returns a cleanup; materials, geometries
  and textures default to `material`, `geometry` and `map`. Any other object that is not an Object3D
  (controls, helpers) stays in the shadow tree and is still disposed with it.
- **Catalogue:** `extend({ Name })` adds a class at runtime under the tag `name`; the
  `TigaElements` interface carries its types. `<primitive object>` shows an object Tiga did not
  build: a new `object` moves props and children to it, and disposal never touches it.
- **Batches:** Solid binds one dynamic JSX prop per element. Mass / shared updates use a different
  unit: `useInstances(items, opts)` owns one `InstancedMesh` and writes matrices in a single
  `useFrame`; `createInstances()` pairs `<Instances>` / `<Instance>` for declarative slots on the
  same GPU batch. Per-object `<mesh>` props stay the model for individuals.
- **Order:** an Object3D child is spliced before its next Object3D sibling, so JSX order is scene
  order.
- **Disposal:** one microtask after `removeNode`, if nothing inserted the node again, Tiga disposes
  everything in that subtree that it constructed. `dispose={null}` skips that for the node and its
  shadow subtree (shared glTF resources). `<primitive>` objects are never disposed.
- **Resources:** `solid-tiga/resource` holds values that many nodes share. `createResourceCache`
  counts references per key and disposes a value one microtask after the count reaches zero, so a
  same-tick remount keeps it; a value that arrives after every user left is disposed on arrival.
  `useResource(cache, key)` takes a reference inside the current owner and releases it when the
  owner goes or the key changes, after the new value has landed. `useLoader(Loader, url | url[])`
  is one cache per three loader class, keyed by URL (array form holds the previous list until every
  new URL loads); `useLoader.preload` / `.clear` warm and release retains. `useGraph` indexes a
  scene's named nodes and materials. The cache imports neither Solid nor three.

## Platform adapters (L1)

Platform code sits behind a `PlatformAdapter` (`packages/tiga/src/platform.ts`), which provides
five things. In `@solid-tiga/web`, `startCanvas()` holds the renderer start-up, resizing and the
frame loop and reaches the platform only through the adapter, so tests drive it with the test
adapter; `<Canvas>` adds the `<canvas>` element around it.

| Adapter provides | `@solid-tiga/web`                    | `@solid-tiga/nativescript`                  | `@solid-tiga/test`   |
| ---------------- | ------------------------------------ | ------------------------------------------- | -------------------- |
| surface, context | `<canvas>` + `getContext("webgpu")`  | `@nativescript/canvas` view, WebGPU context | none yet (TIGA_E005) |
| size and DPR     | `ResizeObserver`, `devicePixelRatio` | layout events, screen scale                 | `resize()`           |
| pointer input    | DOM pointer events                   | touch events, one `pointerId` per finger    | `pointer()`          |
| frame scheduling | `requestAnimationFrame`              | the canvas view's frame callback            | `advance()`          |
| asset I/O        | `fetch`, `createImageBitmap`         | NativeScript file and HTTP APIs             | stub in the test     |

## Pointer events (L1, Phase 2)

The platform adapter reports pointer input in surface pixels (`onPointer`); `createEvents()` in
`solid-tiga` turns it into handler calls. `<Canvas>` and `renderTest()` each make one per scene.

- **Handlers live on the node.** The renderer keeps `onClick` and the other event props on the
  Instance, not on the three object, and keeps a set of the Instances that have one. Only those
  objects, with their descendants, are raycast, on the CPU, when input arrives.
- **Walk up three's tree.** Each hit walks up `Object3D.parent` to the scene, so a mesh inside a
  `<primitive>` model reaches the primitive's handler even though it has no Instance.
- **R3F order.** Nearest hit first, then its ancestors with handlers, then the hits behind; each
  handler once per event. `stopPropagation()` stops all of it. Hover keeps that stop until the
  pointer leaves the object that stopped it.
- **Clicks.** A click is a down and an up on the same object with less than 6 px of movement, so a
  drag of orbit controls selects nothing. A click elsewhere fires `onPointerMissed`.
- **Flush.** `flush()` runs before and after each input, as at frame phase boundaries.

## Frame loop (L1, Phase 2)

| Phase    | Runs                                | Use for                                    |
| -------- | ----------------------------------- | ------------------------------------------ |
| `input`  | once per frame                      | pointer and keyboard state                 |
| `fixed`  | 0..n times at a fixed step (1/60 s) | physics                                    |
| `update` | once per frame                      | game logic, animation (`useFrame` default) |
| `late`   | once per frame                      | follow cameras, constraints                |
| `render` | once per frame                      | draw; a subscriber here can take over      |

**Flush at every phase boundary.** The loop calls `flush()` after each phase and after each
`fixed` step. A signal written in `update` then reaches three before `late` reads it. Flushing only
before `render` leaves `late` one frame behind, the lag reproduced in solid-three#79.

`createFrameLoop()` (`packages/tiga/src/loop.ts`) owns no clock and no renderer. A platform calls
`loop.tick(now, draw)` from its own frame callback: `<Canvas>` from `requestAnimationFrame`,
`renderTest()` from `advance()` on a fixed clock. `useFrame(callback, phase)` subscribes for as
long as the calling component lives, and `useThree()` returns the scene, camera, renderer and
loop; both read a context that `withTiga()` provides. `createPortal(children, container)` mounts a
second `render()` root into another Object3D (injecting a Scene when needed) under that context
with `scene` swapped; FBO / multi-pass portals wait for Phase 7. `fixed` runs at most 5 steps a frame and drops
the rest of a backlog, so a background tab does not come back to a burst of physics.

**Demand mode.** `<Canvas frameloop="demand">` runs a frame only when one is pending. The renderer
tells the root (`observeRoot()`) when it applies a prop whose value changed, recreates an object,
or adds or removes a node; the platform turns that into `loop.invalidate()`. Equal values are
skipped (`[1, 0, 0]` again), and event handlers and text never count. A signal written in
`useFrame` reaches a prop in the phase's flush, which asks for the next frame, so animation through
signals keeps the loop running and stops when the value stops changing. A direct three change (an
OrbitControls camera) is invisible to the graph and calls `invalidate()`. `tick()` takes its
pending frame at the start, so a change during the frame asks for another. A start draws every frame
until it settles, for the GPU reset guard.

## What Tiga takes from Solid 2's graph

| Solid 2 structure | What Tiga uses it for                                                                                                | Phase |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- | ----- |
| ownership tree    | disposal: an owner going away releases the objects and resources it created, children first                          | 1     |
| dirty tracking    | `frameloop="demand"` with no manual `invalidate()`: only a prop effect that applies a changed value requests a frame | 2     |
| graph edges       | devtools' why-it-rendered walks from a three prop back to the signal write                                           | 5     |

Runtime code never reads Solid's internals. Only devtools may, through `solid-js/internal`, pinned to
an exact Solid version and checked at startup.

## Agent-friendly by design

- Every error has a code, a fix and a docs section (`docs/errors.md`). A misspelt tag names the
  nearest one, and a prop value three would silently draw wrong throws `TIGA_E008`.
- JSX types come from the runtime catalogue, so an agent gets a type error, not a runtime surprise.
- `renderTest()` from `@solid-tiga/test` draws a scene headless on Dawn and reads pixels, GPU
  counters and a scene snapshot back, so an agent can check its own change.
- `llms.txt` at the repo root lists what an agent must know and where to read more; `tiga-mcp`
  is planned (Phase 5).

## Compiler

`@solidjs/compiler` is Solid's native Oxc JSX compiler. With `generate: "universal"` and
`moduleName: "solid-tiga"`, JSX becomes calls on Tiga's renderer.

`@solid-tiga/vite` wraps `@solidjs/vite-plugin` and compiles with `generate: "dynamic"`: tags in the
`dom` renderer's `elements` list (Solid's `DOMElements`, `SVGElements` and `MathMLElements`)
compile to `@solidjs/web`, and every other tag compiles to `solid-tiga`. A component such as `<Canvas>`
bridges the two; a DOM tag directly inside a Tiga tag is a compile error.

- **Clashes.** `audio`, `line`, `path` and `source` are DOM or SVG tags and three class names.
  They compile for the DOM unless the app lists them in `tigaTags`.
- **Custom elements** (`my-widget`) are not in Solid's lists and go in `domTags`.
- **No DOM.** `dom: false` compiles everything with `generate: "universal"` (NativeScript).
- **Client only.** The compiler accepts only the `dom` override in dynamic mode and has no server
  output for it, so `ssr` and `start` throw `TIGA_E006`.

Whether NativeScript tags and Tiga tags can share a file is still open: dynamic mode rejects any
override other than `dom`.

## Worker simulations (L4, planned)

Target: a renderer-neutral simulation, such as a Rust soft-body crate compiled to WebAssembly with
128-bit SIMD (`wasm32` `simd128`, or ARM NEON natively), runs on a dedicated Web Worker, and Tiga
shows its result at 60 fps without per-vertex work on the main thread. The reference is
[Forged's Squishies](https://casestudies.forged.build/lab-squishies/): 13,785 tetrahedra, 16 XPBD
substeps per 60 Hz tick in 4 to 7.5 ms on one worker, skin vertices rebuilt from the cage.

Tiga does not ship a physics engine. It specifies the bridge, `@solid-tiga/worker`, so any crate
that follows its protocol plugs in:

- **Bulk data skips the graph.** Positions and normals are typed arrays written into
  `BufferAttribute`s or GPU storage buffers. Signals carry coarse state only: the grabbed body,
  material parameters, gravity, solver stats. A signal per vertex would put 10⁴ to 10⁵ nodes in
  Solid's graph every frame.
- **Transport.** With cross-origin isolation (COOP and COEP headers), a `SharedArrayBuffer` holds a
  triple buffer and an atomic index of the newest complete frame, so neither side waits. Without
  it, transferable `ArrayBuffer`s ping-pong through `postMessage`, one frame later. The bridge
  picks one and reports which.
- **Clock.** The worker owns the simulation clock (fixed step, substeps) and never waits for the
  main thread. The main thread reads the newest frame in `update` and may interpolate between the
  last two in `late`.
- **Input.** Pointer events already carry `point`, `face` and `uv`; the bridge turns them into
  commands (grab, drag, release, impulse) posted in the `input` phase and applied at the next
  substep.
- **Upload.** Only changed ranges are marked for upload. Rebuilding a render mesh from cage
  barycentrics runs as a WebGPU compute pass (Phase 6), not on the CPU.
- **Lifetime.** The worker and its WebAssembly memory belong to the component that started them,
  through the ref-counted resource cache: unmounting terminates the worker and frees its GPU
  buffers.
- **Errors.** A worker that throws or dies, or WebAssembly without SIMD (Safari before 16.4), gets
  a coded error for `<Errored>`; a crate may ship a scalar build as the fallback.
- **Tests.** Node runs WebAssembly SIMD, so the same crate runs inside `renderTest()`. A `step(n)`
  drives it in-thread for deterministic pixels.
- **NativeScript.** The adapter loads the native build (NEON) behind the same command protocol.

```tsx
// Sketch, not an API yet.
const sim = useWorkerSim(() => new Worker(new URL("./gel.worker.ts", import.meta.url), { type: "module" }))
<mesh onPointerDown={(event) => sim.send({ grab: event.point })}>
  <simGeometry source={sim} body={0} />
  <meshPhysicalMaterial transmission={1} />
</mesh>
```

## Non-goals

- Running React code or drei components as is.
- Solid 1 support (solid-three 0.2 covers Solid 1).
- Full R3F parity before 0.1.
- A custom scene file format: JSX stays the source of truth, even for the editor.
- A framework-agnostic core with React, Vue or Svelte bindings.

## Open questions

- Should `ref` receive the three object instead of the node?
- Which NativeScript Solid 2 package and version does the mobile adapter build against?
- Does `@solidjs/compiler`'s `renderers` option route NativeScript and Tiga tags in one file?
- With TanStack Query, does Query's `gcTime` or Tiga's ref count own an asset's lifetime?
- Worker simulations: is cross-origin isolation acceptable as the default, given that it blocks
  cross-origin embeds without CORP headers? Should the bridge own the GPU storage buffers, or
  hand typed arrays to user code?
