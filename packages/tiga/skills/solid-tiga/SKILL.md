---
name: solid-tiga
description: Primer for writing solid-tiga (Tiga) scenes, a three.js renderer for Solid 2. Use when writing, reviewing or porting Tiga JSX, or code from React Three Fiber. Covers what each prop does inside the renderer and the R3F habits that break here. Read node_modules/solid-js/skills/solid-2.0/SKILL.md first for Solid itself.
---

# Tiga for agents

Tiga is not React Three Fiber. The JSX looks the same (`<mesh>`, `args`, `attach`, `onClick`), so
an agent writes R3F out of habit, and most of it compiles. The bugs are in what runs when: a
component body runs once, a prop is a live binding, and a frame callback gets a different state.
Every name below is a `solid-tiga` export unless noted; `<Canvas>` is in `@solid-tiga/web`.

## Three rules

1. **A component runs once. Signals do the updating.**
   - Wrong: `const [x, setX] = useState(0)` and expecting the component to re-render.
   - Right: `const [x, setX] = createSignal(0)` and `<mesh position={[x(), 0, 0]} />`. Only that
     prop's effect re-runs.
2. **Animate through signals or through the object. Both are fine.**
   - R3F habit: `setState` in `useFrame` is forbidden, so everything mutates refs.
   - Tiga: `useFrame(({ delta }) => setAngle((a) => a + delta))` costs one prop write, not a
     re-render. Mutating `mesh.rotation.y` also works; under `frameloop="demand"` it needs
     `invalidate()`.
3. **A ref gets the renderer node, not the three object.**
   - Wrong: `ref={(mesh) => mesh.rotation.set(0, 1, 0)}`
   - Right: `ref={(node) => (mesh = node.object)}`, or keep `node` and read `node.object` when
     `args` can change (see `args` below).

## R3F → Tiga

| R3F                                                                                   | Tiga                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useFrame((state, delta) => ...)`                                                     | `useFrame(({ time, delta, frame }) => ..., phase?)`: frame timing only                                                                                                                                                                                                                                                                                                                         |
| `state.camera` inside `useFrame`                                                      | `const three = useThree()` in the body, then `three.camera` in the callback                                                                                                                                                                                                                                                                                                                    |
| `useThree((s) => s.camera)` (a store selector)                                        | `useThree().camera`: a plain object, not reactive                                                                                                                                                                                                                                                                                                                                              |
| `useThree().gl`                                                                       | `useThree().renderer`: a getter, `undefined` until WebGPU is ready; read it in a frame                                                                                                                                                                                                                                                                                                         |
| `const { size, viewport } = useThree()`                                               | the same, but they are accessors: `size().width`, `viewport().width`                                                                                                                                                                                                                                                                                                                           |
| `state.clock.elapsedTime`, `state.pointer`                                            | `useThree().clock.elapsedTime` (the loop's time), `useThree().pointer`                                                                                                                                                                                                                                                                                                                         |
| `useFrame(cb, priority)`                                                              | `useFrame(cb, { phase, priority })`; phases `input fixed update late render`                                                                                                                                                                                                                                                                                                                   |
| `<Canvas camera={{ position: [0, 0, 5] }}>`                                           | the same, or a `Camera` you made. Defaults match R3F: fov 75, z = 5                                                                                                                                                                                                                                                                                                                            |
| `<Canvas gl={...} shadows dpr={...} flat linear orthographic>`                        | the same. `gl` builds a WebGPURenderer; `shadows` has no `"soft"` on WebGPU (it uses PCF); every prop is reactive and may be an async memo; changing `shadows` recompiles materials                                                                                                                                                                                                            |
| `<Suspense>`                                                                          | `<Loading fallback={...}>` from `solid-js`                                                                                                                                                                                                                                                                                                                                                     |
| `<ErrorBoundary>`                                                                     | `<Errored fallback={(error, reset) => ...}>`                                                                                                                                                                                                                                                                                                                                                   |
| `const gltf = useLoader(GLTFLoader, url)`                                             | `const gltf = useLoader(GLTFLoader, url)` from `solid-tiga/resource`, read as `gltf()`                                                                                                                                                                                                                                                                                                         |
| `items.map((item) => <mesh key={item.id} />)`                                         | `<For each={items()}>{(item) => <mesh />}</For>`                                                                                                                                                                                                                                                                                                                                               |
| `position-x={1}` (pierced props)                                                      | the same. Each dashed prop is its own Solid binding (`position-x={x()}` updates only x). Async memos hold the leaf until they resolve. Bad paths throw `TIGA_E018`                                                                                                                                                                                                                                                                                              |
| `dispose={null}`                                                                      | the same: skip disposal for this node and its shadow subtree (gltfjsx). `<primitive>` is still never disposed                                                                                                                                                                                                                                                                                  |
| `useGraph(object)` / `useGraph(() => scene)`                                          | returns an accessor: `graph().nodes`, `graph().materials`. Pass an accessor so async hold applies                                                                                                                                                                                                                                                                                              |
| `useLoader(Loader, [a, b])` / `useLoader.preload` / `.clear`                          | array returns `() => Loaded[]` and holds the previous list until every URL loads; `preload` warms the cache; `clear` drops preload retains                                                                                                                                                                                                                                                     |
| `onDoubleClick`, `onWheel`, `onContextMenu`, `onPointerCancel`                        | the same. Double click and context menu reach only objects under the last down; wheel is passive, so `nativeEvent.preventDefault()` cannot stop the page scrolling                                                                                                                                                                                                                             |
| `event.nativeEvent`, `event.delta`, `event.target.setPointerCapture(event.pointerId)` | the same, but `nativeEvent` is typed narrowly (`type`, `preventDefault()`, `stopPropagation()`): cast it to `PointerEvent` for other DOM fields. `event.shiftKey` and the other modifier keys are on the event. Capture ends on pointer up with `onLostPointerCapture`. A handler may call an `action` with a `createOptimistic` guess: the guess shows at once, Tiga never awaits the promise |
| `invalidate()` after most changes in demand mode                                      | needed only for direct three changes; prop changes ask for a frame on their own                                                                                                                                                                                                                                                                                                                |
| `<Html>` from drei, DOM inside the scene                                              | a compile error. Put DOM next to `<Canvas>`, not inside a Tiga tag                                                                                                                                                                                                                                                                                                                             |

## What each prop does inside the renderer

The renderer (`packages/tiga/src/renderer.ts`) applies a prop in one of these ways, in this order.

| Prop                       | Applied as                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| equal to the applied value | skipped. `[1, 0, 0]` again is equal (items compared with `Object.is`); no work, no frame       |
| `onClick` and other events | stored on the node; three never sees it. Reactive: `onClick={on() ? a : b}` swaps the handler  |
| `attach`                   | where the child goes: a path (`"material.map"`, `"material-0"`) or `(parent, self) => cleanup` |
| `args`                     | constructor arguments. A change builds a new object; see below                                 |
| on `<primitive>`: `object` | the object to show. A new object takes over props and children; `undefined` shows nothing      |
| a dashed path              | pierced like R3F: `position-x` → `position.x`, `material-color` → `material.color`, then as below |
| a value with `set()`       | mutated in place: `position={[1, 2, 3]}` calls `position.set(1, 2, 3)`. Never replaced         |
| a number on a vector       | `setScalar()`: `scale={2}` sets every axis. A `Color` takes a number as hex instead            |
| anything else              | assigned: `object[name] = value`                                                               |

Checks R3F does not make, each throws `TIGA_E008`:

- A short array or a string on a vector: `scale={[2]}`, `position="1 2 3"`. three would draw nothing.
- A color string three cannot parse: `color="bleu"`. three would warn and use black.

### `args`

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

## Frames

- `<Canvas>` runs `useFrame` callbacks in phases, with a `flush()` after each. A signal written in
  `update` reaches three before `late` runs; there is no frame of lag.
- `frameloop="always"` (default) runs every display frame. `frameloop="demand"` runs a frame only
  when a prop changed, a node came or went, or the canvas resized. For the first two seconds after
  the canvas starts it also redraws every frame, without running `useFrame`.
- In demand mode a resting loop runs no `useFrame`. A callback that waits for a flag never sees
  the flag change. Call `useThree().invalidate()` when you set it:

```jsx
const three = useThree()
createEffect(spin, (on) => {
  if (on) three.invalidate()
})
useFrame(({ delta }) => {
  if (spin()) setAngle((a) => a + delta)
})
```

- Show a per-frame value (an FPS counter) in the DOM. Feeding it to a Tiga prop asks for a frame
  every frame, and demand mode never rests.

## Events

- Same order as R3F: nearest hit first, then each ancestor with a handler once.
  `event.stopPropagation()` stops the walk up and the objects behind.
- `event.object` is the mesh the ray hit; `event.eventObject` is the object whose handler runs. One
  `onClick` on a `<primitive>` or a `<group>` fires for every mesh inside it.
- Only objects with a handler are raycast, with their descendants.
- A click is a down and an up less than 6 px apart, so an orbit drag selects nothing.
  `onPointerMissed` on an element fires for a click that did not hit it.

## Errors

Every Tiga error has a `TIGA_E0xx` code, a fix and a section in `docs/errors.md`. Do not catch and
ignore one. `TIGA_E001` (unknown tag) names the nearest tag or the `extend()` call to add.

## Pointers

- `llms.txt` at the repo root: the API in one page.
- `AGENTS.md`, "Writing a Tiga app with Solid 2": each rule with the failure it prevents.
- `docs/architecture.md`: the frame loop, demand mode and the renderer.
- Tests show every behavior above: `packages/tiga/test/*.test.tsx`; `renderTest()` from
  `@solid-tiga/test` draws on Dawn and reads pixels back.
