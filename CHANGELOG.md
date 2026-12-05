# Changelog

All packages release together at one version. Versions before 0.1 may break anything.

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
