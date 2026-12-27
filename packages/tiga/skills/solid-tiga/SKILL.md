---
name: solid-tiga
description: Primer for writing solid-tiga (Tiga) scenes, a three.js renderer for Solid 2. Use when writing, reviewing or porting Tiga JSX, or code from React Three Fiber. Covers what each prop does inside the renderer and the R3F habits that break here. Read node_modules/solid-js/skills/solid-2.0/SKILL.md first for Solid itself.
---

# Tiga for agents

Tiga is not React Three Fiber. The JSX looks the same (`<mesh>`, `args`, `attach`, `onClick`), so
an agent writes R3F out of habit, and most of it compiles. The bugs are in what runs when: a
component body runs once, a prop is a live binding, and a frame callback gets a different state.
Every name below is a `solid-tiga` export unless noted; `<Canvas>` is in `@solid-tiga/web`.

## Four rules

1. **A component runs once. Signals do the updating.**
   - Wrong: `const [x, setX] = useState(0)` and expecting the component to re-render.
   - Right: `const [x, setX] = createSignal(0)` and `<mesh position={[x(), 0, 0]} />`. No
     component runs again. Solid's compiler gives each JSX template one effect for all its
     reactive props, so a write re-reads them all, but only the props whose value changed reach
     three: `position` gets `set()`, the rest are skipped.
2. **Animate through signals first; mutate the object when you must.**
   - R3F habit: `setState` in `useFrame` is forbidden, so everything mutates refs.
   - Tiga: `useFrame(({ delta }) => setAngle((a) => a + delta), { autoInvalidate: false })`
     costs one prop write, not a re-render, and the demand loop stops by itself once the value
     stops changing.
   - Use a signal when something else reads the value too, such as a slider that follows the
     rotation. A value only the object uses is cheaper as a mutation: no write and no effect.
   - Mutating `mesh.rotation.y` also works: by default a mounted `useFrame` keeps the demand
     loop drawing, settled or not.
3. **A ref gets the renderer node, not the three object.**
   - Wrong: `ref={(mesh) => mesh.rotation.set(0, 1, 0)}`
   - Right: `ref={(node) => (mesh = node.object)}`, or keep `node` and read `node.object` when
     `args` can change (see `args` below).
   - A ref may read loaded data (`ref={(node) => use(gltf().scene)}`). If the data is still
     loading, Tiga runs the ref again once it lands, as R3F runs refs after Suspense. The ref runs
     with no owner: `useThree()` works there, other contexts and `onCleanup` do not (register
     cleanup in the component body).
4. **Many similar objects are a batch, not N `<mesh>` prop bindings.**
   - Per-object JSX (`<For>{() => <mesh position={[x(),0,0]} />}</For>`) is one Solid effect per
     dynamic prop per element. That is right for individual objects and wasteful for thousands
     that move together.
   - Mass / shared updates: build one `InstancedMesh`, write matrices in a single `useFrame`, show
     it with `<primitive object={mesh} />`. That is the 0.1 unit; drei-shaped `<Instances>`
     helpers are not in core (parked for later ecosystem packages).

## R3F → Tiga

Same as R3F for: pierced props (`position-x`), `dispose={null}`, `useGraph`, `useLoader` (string,
array, `.preload` / `.clear`), `<Canvas>` options (`camera`, `shadows`, `dpr`, `flat`, `linear`,
`orthographic`, `gl`), pointer events (including double click, context menu, wheel, capture), and
`createPortal(children, container)`: call it in the component body with a children function and an
Object3D or accessor; non-Scene containers get an injected Scene (parenting only; FBO / HUD
multi-pass comes later). Port checklist: [docs/r3f-port.md](https://github.com/refracts-systems/tiga/blob/main/docs/r3f-port.md).

Only the intentional differences stay in the table:

| R3F                                           | Tiga                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `useFrame((state, delta) => ...)`             | `useFrame(({ time, delta, frame }) => ..., phase?)`; phases `input fixed update late render` |
| `state.camera` inside `useFrame`              | `const three = useThree()` in the body, then `three.camera` in the callback                  |
| `useThree((s) => s.camera)` (store selector)  | `useThree().camera`: no selector; `size` / `viewport` are accessors (`size().width`)         |
| `useThree().gl`                               | `useThree().renderer`: getter, `undefined` until the renderer is ready                       |
| `ref={(mesh) => ...}` (the three object)      | `ref` is the renderer node: `ref={(node) => (mesh = node.object)}`                           |
| `<Suspense>` / `<ErrorBoundary>`              | Solid's `<Loading>` / `<Errored>`                                                            |
| `<Canvas>` wraps children in Suspense         | `<Canvas>` wraps them in `<Loading>`; `loading={...}` is the fallback                        |
| `items.map(... key=...)`                      | `<For each={items()}>{(item) => ...}</For>`                                                  |
| `frameloop="never"` + `advance()`             | dropped; use `"always"` or `"demand"` + `invalidate()`                                       |
| `<Html>` from drei, DOM inside a Tiga tag     | compile error: put DOM next to `<Canvas>`                                                    |
| `invalidate()` after most demand-mode changes | only after direct three mutations; prop changes ask for a frame on their own                 |

## What each prop does inside the renderer

The renderer ([renderer.ts](https://github.com/refracts-systems/tiga/blob/main/packages/tiga/src/renderer.ts)) applies a prop in one of these ways, in this order.

| Prop                       | Applied as                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| equal to the applied value | skipped. `[1, 0, 0]` again is equal (items compared with `Object.is`); no work, no frame          |
| `onClick` and other events | stored on the node; three never sees it. Reactive: `onClick={on() ? a : b}` swaps the handler     |
| `attach`                   | where the child goes: a path (`"material.map"`, `"material-0"`) or `(parent, self) => cleanup`    |
| `args`                     | constructor arguments. A change builds a new object; see below                                    |
| on `<primitive>`: `object` | the object to show. A new object takes over props and children; `undefined` shows nothing         |
| a dashed path              | pierced like R3F: `position-x` → `position.x`, `material-color` → `material.color`, then as below |
| a value with `set()`       | mutated in place: `position={[1, 2, 3]}` calls `position.set(1, 2, 3)`. Never replaced            |
| a number on a vector       | `setScalar()`: `scale={2}` sets every axis. A `Color` takes a number as hex instead               |
| anything else              | assigned: `object[name] = value`                                                                  |

Checks R3F does not make, each throws `TIGA_E008`:

- A short array or a string on a vector: `scale={[2]}`, `position="1 2 3"`. three would draw nothing.
- A color string three cannot parse: `color="bleu"`. three would warn and use black.

### `args`

- Anything reactive or read late works: `args={[three.camera]}`, `args={[size(), 1, 1]}`. Next to a
  `{...spread}`, or without `@solid-tiga/vite`, the class is first built with no arguments: put the
  value in a `const` before the JSX if the class can't take that. The same goes for `args` that
  still load: `<Show when={font()}>{(font) => <T is={Label} args={[font()]} />}</Show>`.
- Compared by value (`JSON.stringify`), so `args={[1, 1, 1]}` written again does not rebuild.
- A change builds a new object, copies position, rotation and scale, re-applies every prop, moves
  the children, and disposes the old object.
- A ref runs once. A variable that holds `node.object` keeps the old, disposed object. Keep the
  node and read `node.object` each time:

```jsx
let geometry
useFrame(() => {
  // geometry.object is the current BoxGeometry, rebuilt when size() changes
  label.textContent = geometry.object.parameters.width
})
return (
  <mesh>
    <boxGeometry ref={(node) => (geometry = node)} args={[size(), size(), size()]} />
  </mesh>
)
```

### Children and attach

- A material, geometry or texture with no `attach` goes to `material`, `geometry` or `map`.
- An Object3D goes into the parent's `children`, in JSX order (Tiga splices; `add()` would append).
- An object that is neither (controls, helpers) stays with Tiga only: built, held and disposed,
  never added to three. Connect it yourself. `<orbitControls args={[camera]} />` needs
  `controls.connect(element)` once the renderer exists.
- An Object3D inside a material or geometry throws `TIGA_E002`.

### Disposal

- Removing a node disposes what Tiga built under it, one microtask later. Solid may insert the same
  node again in that time (a `<Loading>` boundary showing its last content); then nothing is
  disposed.
- `<primitive>` objects and `useLoader()` results are not disposed by the element. `useLoader()`
  disposes its file when the last component using it unmounts. `dispose={null}` skips disposal for
  a Tiga-built element and its shadow subtree (gltfjsx meshes that share cached geometry).
- Do not call `dispose()` on objects Tiga built. Do dispose what you built in plain three and
  passed to `<primitive>`, in `onCleanup`.

## Classes outside the catalogue

- `<T is={TorusGeometry} args={[1, 0.3]} />` builds any class with no `extend()` and no type
  declaration. Props, `args`, events and `ref` follow the class.
- `@solid-tiga/vite` compiles an `is` that names an import (`is={Mesh}`, `is={THREE.Mesh}`) into
  a plain tag: one binding per prop, as fast as `<mesh>`. A dynamic `is` stays a component, about
  1.5× slower to mount, and rebuilds the object when the class changes.
- `createSignal(Mesh)` does not hold a class: Solid 2 treats a function as a derived signal. Use
  `createSignal({ Class: Mesh })` and `is={kind().Class}`.
- `extend({ OrbitControls })` still works and gives `<orbitControls>`.

## Plugins

- `<Plugins use={[plugin]}>` runs a `TigaPlugin` for every element inside, nested ones included.
  Use it for code that touches every object (physics, outlines, tooling) instead of wrapping each
  element in a component.
- `setup(node)` runs once per element, before its props, under the component that made it
  (`useThree()` works). It returns `{ prop, object, change, cleanup }`. `object` fires when `args`
  rebuild the three object; `change` hears every prop set, insert and removal; `cleanup` runs on disposal, and `setup` runs again if Solid inserts a
  held node again. Effects and `onCleanup` inside `setup` end when the element is disposed.
- Props in `props: [...]` belong to the plugin and never reach three. Declare their types in
  `interface TigaPluginProps`. A reserved name or a prop two plugins claim throws `TIGA_E021`.
- After changing an object outside a prop write, call `node.changed()`: the default demand loop
  draws nothing otherwise.
- `node.source` is where the element is written (with `tiga({ editor: true })`), and
  `node.component` the component that wrote it, such as `"<Box>"` (dev only).
- To read the scene as data, use `createInspector()`: put `inspector.plugin` in `<Plugins>`,
  then `inspector.tree()` and `inspector.inspect(id)` return JSON. Read values again on a timer:
  a `useFrame` that moves an object changes no prop, so `subscribe()` doesn't fire for it.
- `inspector.preview(id, prop, value)` shows a value on the page, for a slider in a dev panel. A
  `useUniform()` is in the tree as `kind: "uniform"` under each material that uses it (dev only), and
  its prop is `"value"`. The next change of the signal replaces a preview, so to keep a value, change
  the signal or the code: `uniform.follows` shows which, such as `() => props.heat`. It returns
  `false` for `args`, event handlers and a plugin's own props, which it can't preview.

## Reading the running scene

- With `tiga({ mcp: true })` in `vite.config`, the dev server serves tiga-mcp at `/__tiga/mcp`.
  Connected to it, ask `scene_tree` or `find_objects` for ids, then `inspect_object`; use
  `frame_trace` for a demand scene that keeps drawing and `leaks` after unmounting something.
  `find_objects` with `uniform` lists every `useUniform()` with its value and the code it follows.
  It reads the page open in the browser: ask the user to open it, and call again after a reload
  (ids reset).

## Editor

- `tiga({ editor: true })` plus `<Editor hot={import.meta.hot}>` from `@solid-tiga/web/editor`
  writes dragged transforms back into the source file, on the dev server only. `onSelect` gives
  the element and its material as targets with `read()`, `preview()` and `commit()`, for a
  panel that edits other literal props (color, roughness, wireframe).
- To keep an object draggable, give it literal props (`position={[0, 1, 0]}`). A computed value
  or an element inside `<For>` stays as written.

## WebGPU and WebGL 2

- `<Canvas>` is WebGPU only and throws `TIGA_E009` without it. `<Canvas fallback="webgl2">`
  draws with three's WebGL 2 backend instead.
- With the fallback, write shaders in TSL: `wgslFn` draws on WebGPU only, `glslFn` on WebGL 2 only,
  and `ShaderMaterial` on neither. A `gl` factory returns a `WebGPURenderer`, never a `WebGLRenderer`
  (`TIGA_E026`).
- Compute: `const positions = useStorage(count, "vec3")` and
  `useCompute(() => Fn(() => { ... })().compute(count), { phase: "fixed", running: playing })`, both
  from `solid-tiga/tsl`. `{ once: true }` seeds at mount. Don't call `instancedArray()` and
  `renderer.compute()` in a component yourself: nothing frees them. In a `fixed` pass the step is
  the constant 1/60, not `deltaTime`.
- Don't read a signal inside `Fn()`: three runs it later, so changes are ignored. Use `useUniform`.
- Compute needs WebGPU: on `fallback="webgl2"` both throw `TIGA_E024`. `useThree().backend` is not a
  signal and is `undefined` at first mount, so gate the component:
  `<Canvas onCreated={(state) => setGpu(state.backend === "webgpu")}>` and `<Show when={gpu()}>`.
- Drive a TSL shader with `useUniform` from `solid-tiga/tsl`: `const heat = useUniform(() =>
  props.heat)` in the component body, then use `heat` in the graph. It writes one value and asks
  for a frame. A string is a color, a number a float; pass the type otherwise
  (`useUniform(hex, "color")`).
- Don't read a signal inside the graph (`colorNode={color(tint())}`): each change makes a new node,
  and the material is compiled again. That is right for picking another graph, not for a value that
  moves.
- For a shader that moves on its own, import `time` or `deltaTime` from `solid-tiga/tsl`, not from
  `three/tsl`: three's ask for no frames, so a demand canvas stands still. Tiga's keep it drawing
  only while the material is on screen.
- TypeGPU needs no adapter: `toTSL(() => { "use gpu"; ... })` from `@typegpu/three` is a node like any
  other. Pass values in with `fromTSL(useUniform(() => props.heat), d.f32)`, never by reading a signal
  in the function, and pass Tiga's `time` the same way. Vite needs `typegpu()` from
  `unplugin-typegpu/vite`. Recipe:
  https://github.com/refracts-systems/tiga/blob/main/docs/typegpu.md
- A plain `uniform()` you write yourself needs `useThree().invalidate()`: Tiga doesn't see it.

## Frames

- `<Canvas>` runs `useFrame` callbacks in phases, with a `flush()` after each. A signal written in
  `update` reaches three before `late` runs; there is no frame of lag.
- On WebGPU, `<Canvas>` compiles the first frame's shaders before it draws; `useFrame` first runs after that, and
  `onCreated` before. Don't call `compileAsync()` for the whole scene yourself. Shadow maps and objects
  added later compile when drawn, which can freeze the page.
- `frameloop="demand"` (default) runs a frame when a prop changed, a node came or went, the
  canvas resized, a pointer handler ran, the device pixel ratio changed, or a mounted `useFrame`
  is running. It can't see `new TextureLoader().load()` landing (use `useLoader`), three's own
  TSL `time` (import it from `solid-tiga/tsl`), or a timer moving objects (call `invalidate()`). For the first two seconds after the canvas
  starts it also redraws every frame, without running `useFrame`. `frameloop="always"` runs every
  display frame.
- The Solid way: write signals in `useFrame` and pass `autoInvalidate: false`. A signal that
  feeds a prop asks for the next frame only when its value changes, so the loop runs while
  something moves and rests when it settles:

```jsx
useFrame(({ delta }) => setAngle((a) => Math.min(a + delta, target())), {
  autoInvalidate: false,
})
```

- By default (`autoInvalidate` true) every mounted `useFrame` outside `render` keeps the loop
  drawing, so code that mutates three objects directly works as in R3F. To animate only
  sometimes, pause it with `running`; a signal or an async memo both work, a pending one counts
  as paused, and turning it on wakes the loop:

```jsx
useFrame(({ delta }) => setAngle((a) => a + delta), { running: spin })
```

- The first frame after a rest gets a `delta` of at most 1/60 s, so `+= delta` carries on where
  it stopped. `time` counts the rest too: an animation that must not jump adds up `delta`.

- `autoInvalidate: false` is also right for a frame counter, and for `controls.update()` next to
  `invalidateOn(controls)`, which asks for a frame on each `"change"` and stops on unmount;
  otherwise demand mode never rests. Name your own `invalidate({ source: "socket" })` calls so
  `frame_trace` can tell them apart.
- When a demand scene won't rest, ask the loop why instead of guessing:

```jsx
const three = useThree()
three.loop.trace((record) => console.log(record.requests.map((r) => describeReason(r.reason))))
watchWastedFrames({
  loop: three.loop,
  scene: three.scene,
  camera: () => three.camera,
  onReport: (report) => console.warn(report.keptAwakeBy),
})
```

`keptAwakeBy` names the `useFrame` (its `name`, else where it was written). Don't write a
signal the scene reads from a trace listener: that asks for the next frame itself.

- Something built in a component and passed as a prop (`geometry={new BoxGeometry()}`, a
  texture) is yours to dispose in `onCleanup`; a child element (`<boxGeometry />`) Tiga disposes.
  To find the ones you missed, run `watchLeaks({ scene })` and call `check()` on a timer: each
  leak names what held it, such as `<mesh> geometry in <Box>`.

- A signal reset in `onCleanup` needs `createSignal(value, { ownedWrite: true })`: Solid 2.0.6
  throws `[REACTIVE_WRITE_IN_OWNED_SCOPE]` without it.
- Order callbacks in one phase by name: `useFrame(follow, { name: "camera", after: "physics" })`.
  A cycle throws `TIGA_E020`.
- Show a per-frame value (an FPS counter) in the DOM. Feeding it to a Tiga prop asks for a frame
  every frame, and demand mode never rests.

## Events

- Same order as R3F: nearest hit first, then each ancestor with a handler once.
  `event.stopPropagation()` stops the walk up and the objects behind.
- `event.object` is the mesh the ray hit; `event.eventObject` is the object whose handler runs. One
  `onClick` on a `<primitive>` or a `<group>` fires for every mesh inside it.
- Only objects with a handler are raycast, with their descendants.
- A click is a down and an up less than 6 px apart, so an orbit drag selects nothing.
  `onPointerMissed` on an element fires for a click that did not hit it. `<Canvas onPointerMissed>`
  fires for a click that hit nothing at all, for example to clear a selection.
- `onPointerMove` runs once per frame with the last position, so it needs no throttle. A drawing app
  reads the points between from `event.coalesced` (surface pixels, oldest first).
  `nativeEvent.preventDefault()` on a move does nothing: set the CSS `touch-action: none` on the
  canvas to stop a touch from scrolling.

## Errors

Every Tiga error has a `TIGA_E0xx` code, a fix and a section in [Errors](https://tiga.rickyraz.com/docs/errors/). Do not catch and
ignore one. `TIGA_E001` (unknown tag) names the nearest tag or the `extend()` call to add.
Errors name a `<T>` element as `<T is={PointLight}>`, even after `@solid-tiga/vite` compiled it
to a plain tag.

## Pointers

This file ships inside the npm package, so the links below point to the web, not to repo paths.

- [llms.txt](https://tiga.rickyraz.com/llms.txt): the whole API in one page.
- [Docs](https://tiga.rickyraz.com/docs/getting-started/): getting started, the R3F port guide,
  errors, troubleshooting.
- [AGENTS.md](https://github.com/refracts-systems/tiga/blob/main/AGENTS.md), "Writing a Tiga app with Solid 2": each rule with the failure it
  prevents.
- [Architecture](https://tiga.rickyraz.com/docs/architecture/): the frame loop, demand mode and the
  renderer.
- [Tests](https://github.com/refracts-systems/tiga/blob/main/packages/tiga/test): every behavior above, as a test. `renderTest()` from
  `@solid-tiga/test` draws on Dawn and reads pixels back, so you can test your own scenes the same
  way.
