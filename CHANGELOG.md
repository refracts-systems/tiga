# Changelog

All packages release together at one version. Versions before 0.1 may break anything.

## 0.0.1-alpha.3 (2026-12-07)

Phase 2 is done: loaders with retry, demand mode, a GPU reset guard, the exit check, and an agent
skill for code coming from React Three Fiber. Published to npm under the `next` tag.

### Agent skill

- `solid-tiga` ships `skills/solid-tiga/SKILL.md`: what each prop does inside the renderer, a
  React Three Fiber to Tiga table, and the habits that break here (`useFrame` state, refs after an
  `args` rebuild, pierced props, demand mode). `skill.test.tsx` checks its tags, error codes, paths
  and two of its claims.

### Demand mode

- `<Canvas frameloop="demand">` draws only when something changed: a prop applied with a new value,
  a node added or removed, a resize, or the background. A still scene runs no frames and costs no
  GPU time. The graph asks for frames, so a signal written in `useFrame` keeps the loop going for
  as long as its value changes, with no `invalidate()` call. Change a three object directly (an
  OrbitControls camera, `mesh.rotation.y += delta`) and call `useThree().invalidate()`. The
  default stays `"always"`.
- The frame loop gains `mode`, `invalidate(frames?)`, `pending` and `onInvalidate()`;
  `createFrameLoop({ mode })`. `TigaState` gains `invalidate()`, and `observeRoot(root, listener)`
  reports changes under a `rootOf()` root.
- A start keeps drawing every frame until it settles (two seconds), so the GPU reset guard does not
  take a still scene for an unfinished start.
- A prop set again to an equal value (a new `[1, 0, 0]` for the same position) is skipped, so an
  effect that reads several signals no longer re-applies the props that did not change.
- Breaking: `FrameLoopMode` is `"always" | "demand"`; `"never"` was typed but never ran.
- `renderTest({ frameloop: "demand" })`: `advance()` skips frames nobody asked for and returns the
  number it ran.
- Demo "Demand mode": a frame counter that stops when the scene is still, a spin that keeps it
  running, and a switch between `demand` and `always`. The shared orbit controls call
  `invalidate()` on "change".

### Phase 2 exit check

- `packages/test/test/exit-check.test.tsx`: a glTF model loaded with `useLoader`, `extend(OrbitControls)`,
  click-to-select read back from pixels, a drag that does not click, a quarter orbit that puts an
  arm under the pointer, and a click on empty space that clears the selection.

### @solid-tiga/test

- `renderTest()` provides `ProgressEvent` in Node, so three's loaders and `useLoader()` work in it.

### solid-tiga

- `useLoader(Loader, url, { extend, retries, delay })` loads a file with any three loader class.
  The result is pending for `<Loading>`, shared per URL and loader, and disposed with its last user,
  geometries, materials and textures of a glTF included. Failures retry twice with backoff (HTTP 4xx
  is not retried), then throw `TIGA_E016`. Also `loadWithRetry()` and `disposeLoaded()` from
  `solid-tiga/resource`.
- Fix: a node that Solid inserted again after Tiga had disposed it (an `<Errored>` reset showing a
  `<Loading>` boundary's last content) lost its pointer events, and a mesh lost its geometry and
  material links. Disposal now keeps the subtree whole and a re-insert revives it.

### @solid-tiga/web

- GPU reset guard: when the device is lost by the driver (any reason but `destroyed`), or a start
  never got through its first two seconds of frames because the page died, `<Canvas>` records the
  adapter in localStorage. For an hour it then throws `TIGA_E015` on that adapter instead of
  handing the driver the same work, so a reload or a hot update does not hang the GPU again.
  `clearGpuResets()` forgets the record; `startCanvas()` takes `resetLog` and `now`.
- `TIGA_E009` and `TIGA_E010` name the adapter, such as `amd gcn-5`.

### Repo

- The demos show "Try anyway" on `TIGA_E015`.
- Demo "glTF model": `useLoader(GLTFLoader)`, click a part to select it, orbit controls, and a
  missing file for `TIGA_E016`. `scripts/make-robot.ts` writes its model.
- Troubleshooting: why the start-up checks pass on a GPU whose driver hangs, and how to move the
  Claude desktop app (or any app that embeds a browser) to the discrete GPU.

## 0.0.1-alpha.2 (2026-12-05)

Phase 2 continues: classes and objects from outside the catalogue, and pointer events. Published
to npm under the `next` tag.

### solid-tiga

- `extend({ OrbitControls })` registers classes outside the catalogue under a lower-case tag
  (`<orbitControls>`); `ExtendedElements` and the `TigaElements` interface type them.
- `<primitive object={...}>` shows an object Tiga did not build, such as a loaded glTF scene. A new
  `object` moves props and children to it; `undefined` shows nothing yet; Tiga never disposes it.
- `attach` takes paths (`material.map`, `material-0`) and functions `(parent, self) => cleanup`.
- Objects that are not Object3D and have nowhere to attach (controls, helpers) no longer throw
  `TIGA_E002`; Tiga holds and disposes them.
- New errors: `TIGA_E012` (attach path), `TIGA_E013` (primitive object), `TIGA_E014` (extend
  value). `TIGA_E001` names the `extend()` call when no catalogue tag is close.
- Pointer events: `onClick`, `onPointerDown/Up/Move/Over/Out/Enter/Leave` and `onPointerMissed`
  on Object3D elements and `<primitive>`. `createEvents()` raycasts only objects with handlers,
  delivers in R3F order with `stopPropagation()`, and needs a click to move less than 6 px.
  `TigaPointerInput` gains a `"leave"` type.

### @solid-tiga/web

- `<Canvas>` sends pointer input to the scene and takes `onPointerMissed`; the adapter reports
  `pointerleave`.

### @solid-tiga/test

- `renderTest()` gains `click(x, y)`, `pointer(type, x, y)` and `missed`.

### Repo

- Demo "Extend & primitive": OrbitControls and CanvasTexture through `extend()`, models built in
  plain three in `<primitive>`, a label texture at `attach="material.map"` and a beacon placed by an
  attach function.
- Demo "Pointer events": hover, click to select and click away to clear, on nine boxes with orbit
  controls.

## 0.0.1-alpha.1 (2026-12-05)

Phase 2 begins: a canvas and a frame loop. Published to npm under the `next` tag; `latest` stays
on the 0.0.0 placeholder.

### solid-tiga

- Frame loop: `createFrameLoop()` runs `input`, `fixed` (0..5 steps of 1/60 s), `update`, `late` and
  `render` each frame, with a `flush()` after every phase and fixed step.
- `useFrame(callback, phase | { phase, priority })` and `useThree()`; `TIGA_E011` when either is
  called outside `<Canvas>` or `renderTest()`.

### @solid-tiga/test

- `renderTest()` provides the frame loop: `t.advance(frames, stepMs)` runs it on a fixed clock,
  `t.loop` is the loop.

### @solid-tiga/web

- `<Canvas>`: a WebGPU canvas whose children are Tiga JSX. It creates the renderer, scene, camera
  and frame loop, and throws `TIGA_E009` (no WebGPU, or three fell back to WebGL) and `TIGA_E010`
  (device lost) to the nearest `<Errored>`. `startCanvas()` is the same logic without the DOM.

### Repo

- The demos run on `<Canvas>`; the props demo spins with `useFrame`.
- A stack diagram in the README, a Phase 2 checklist in the roadmap, and docs for agents on
  `ref` (it gets Tiga's node: the three object is `node.object`).

## 0.0.1-alpha.0 (2026-12-03)

The first release with code in it: Phase 1 of the [roadmap](docs/roadmap.md). Published to npm
under the `next` tag; `latest` stays on the 0.0.0 placeholder.

### solid-tiga

- A three.js renderer on `@solidjs/universal`. JSX tags come from a catalogue that also types
  them. Props are applied straight to three objects: `set()` for vectors, eulers and colors
  (one number sets every axis), `args` for constructor arguments, `attach` for the parent
  property.
- Disposal follows ownership: Tiga disposes what it created one microtask after removal, so a
  node moved in the same tick survives.
- `solid-tiga/resource`: `createResourceCache` shares one load per key and disposes the value
  after the last reference goes. `useResource` holds a reference for as long as its owner lives.
- Coded errors `TIGA_E001`–`TIGA_E008`, each with a fix and a docs section. A misspelt tag names
  the nearest one (`Did you mean <boxGeometry>?`, also on `error.hint`). `TIGA_E008` throws for
  prop values three would draw wrong without an error.
- `PlatformAdapter` and frame phase types.

### @solid-tiga/web

- `createWebAdapter(canvas)`: WebGPU surface, resize, pointer input, frame scheduling, asset
  loading.

### @solid-tiga/test

- `renderTest()` draws a scene headless on Dawn and reads back pixels, GPU memory counters and a
  scene snapshot.
- `createTestAdapter()` for tests that drive the adapter by hand.

### @solid-tiga/vite

- `tiga()` compiles DOM and Tiga JSX in one file (`generate: "dynamic"`). It has `tigaTags`,
  `domTags` and `dom: false` options. Client builds only: `ssr` and `start` throw `TIGA_E006`.

### Repo

- Five demos in `examples/demos`, `llms.txt` for agents, and a Phase 1 exit check that fixes the
  planted error from its message alone.

Not yet: `<Canvas>`, frame loop, `useFrame`, events and loaders (Phase 2).
