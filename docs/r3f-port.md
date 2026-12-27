# R3F → Tiga port checklist

Every line that must change when porting a typical React Three Fiber scene
(lights, shadows, a glTF model, orbit controls, hover and click) to Tiga. The
automated exit check is `packages/test/test/r3f-parity-exit-check.test.tsx`.

What stayed the same after R3F parity work is not listed: JSX tags, `args`,
`attach`, pierced props, `dispose={null}`, `useGraph`, `useLoader` (including
arrays / preload), pointer event names, and `<Canvas>` option names.

| R3F                                                                                                          | Tiga                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `import { Canvas, useFrame, useThree, useLoader, useGraph, extend, createPortal } from '@react-three/fiber'` | `import { useFrame, useThree, useLoader, useGraph, extend, createPortal } from 'solid-tiga'` and `import { Canvas } from '@solid-tiga/web'` |
| `import { Suspense } from 'react'`                                                                           | `import { Loading } from 'solid-js'`                                                                                                        |
| `import { useState, useEffect } from 'react'`                                                                | `import { createSignal, createEffect } from 'solid-js'` — signals, not re-renders                                                           |
| `function App() { const [selected, setSelected] = useState() ... }`                                          | `const [selected, setSelected] = createSignal()` — often module-level or in the component; read with `selected()`                           |
| `useFrame((state, delta) => { mesh.rotation.y += delta })`                                                   | `useFrame(({ delta }) => { mesh.rotation.y += delta })`; a mounted `useFrame` keeps the default demand loop drawing                         |
| `useThree(s => s.camera)` / `useThree(s => s.gl)`                                                            | `useThree().camera` / `useThree().renderer` (no selector; `renderer` may be `undefined` until ready)                                        |
| `const { size } = useThree(); size.width`                                                                    | `const { size } = useThree(); size().width` — accessors                                                                                     |
| `ref={(mesh) => { … }}` / `useRef` on a mesh                                                                 | `ref={(node) => (mesh = node.object)}` — the ref is a `RendererNode`                                                                        |
| `position={vector}` with a `Vector3`                                                                         | `position={vector.toArray()}`; a `Vector3` is `TIGA_E008`                                                                                   |
| `<Canvas>` wraps its children in `<Suspense>`                                                                | `<Canvas>` wraps them in `<Loading>` too; its fallback is the `loading` prop                                                                |
| `<Suspense fallback={null}>`                                                                                 | `<Loading fallback={null}>`                                                                                                                 |
| `const gltf = useLoader(GLTFLoader, url); gltf.scene`                                                        | `const gltf = useLoader(GLTFLoader, url); gltf().scene` — accessor                                                                          |
| `const { nodes } = useGraph(gltf.scene)`                                                                     | `const graph = useGraph(() => gltf().scene); graph().nodes`                                                                                 |
| `items.map(item => <mesh key={item.id} />)`                                                                  | `<For each={items()}>{(item) => <mesh />}</For>`                                                                                            |
| `<Instances>` / `<Instance>` from drei                                                                       | not in 0.1 core — use `InstancedMesh` + `useFrame` + `<primitive>`; Phase 7 helpers later                                                   |
| `createPortal(<mesh />, group)` (returns an element)                                                         | `createPortal(() => <mesh />, group)` in the component body (returns `null`)                                                                |
| `onPointerMove` for every move the browser sends                                                             | once per frame with the last position; the moves between are in `event.coalesced`                                                           |
| `<Canvas shadows>`                                                                                           | the same name; WebGPU has no `"soft"` (PCF). Under `renderTest()`, set `t.renderer.shadowMap.enabled = true` yourself                       |
| OrbitControls as a drei component                                                                            | `<T is={OrbitControls} args={[camera]} />`, connected to the canvas on the first frame: see [OrbitControls](#orbitcontrols)                 |
| DOM / `<Html>` inside the canvas tree                                                                        | compile error — put DOM next to `<Canvas>`                                                                                                  |

Solid 2 rules that are not R3F API renames but break a port: write signals in handlers /
`onSettled` / timers (not in the component body); read props in JSX or a memo; effect apply
must not return a value (`(v) => { setX(v) }`, not `(v) => setX(v)`). See `AGENTS.md`.

## Demand mode: what Tiga can't see

`<Canvas>` defaults to `frameloop="demand"`. Tiga draws a frame when a prop it set changed, an
element came or went, the canvas resized, a pointer handler ran, the device pixel ratio changed
(browser zoom, another monitor), or a `useFrame` is mounted and running. Anything else that
changes the picture needs `useThree().invalidate()`, or the canvas shows the old frame.

These came up porting a product viewer written with R3F habits (the Viewer demo):

| Habit                                                  | In a demand canvas                                                                                      | Do this                                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `useFrame(() => controls.update())` for OrbitControls  | keeps the loop drawing every frame for as long as it is mounted                                         | `useFrame(() => controls.update(), { autoInvalidate: false })` and `invalidateOn(controls)` (a frame on each `"change"`)              |
| `new TextureLoader().load(url)` in a component         | a canvas redraws for its first two seconds; an image that lands later stays plain until something moves | `useLoader(TextureLoader, url)`, or call `invalidate()` in the loader's `onLoad`                                                      |
| a shader with three's TSL `time`                       | it only moves in frames that are drawn: still while nothing else changes                                | import `time` and `deltaTime` from `solid-tiga/tsl` (Tiga 0.3 or later): they keep the canvas drawing while the material is on screen |
| a timer, a socket or a worker that moves three objects | Tiga sees no prop change                                                                                | call `invalidate()` after the change, or write a signal the JSX reads                                                                 |

Event handlers that turn an object directly (`event.object.rotation.y += 0.5`) need nothing:
a handler that ran asks for a frame. To see what asked for each frame, or what keeps a canvas
awake, call tiga-mcp's `frame_trace`. Give your own calls a name, `invalidate({ source: "orbit" })`,
so the trace can tell them apart.

## OrbitControls

`useThree().renderer` is undefined until WebGPU has started, which is after your components mount. So
`args={[three.camera, three.renderer.domElement]}`, the R3F habit, throws
`Cannot read properties of undefined (reading 'domElement')`. Build the controls with the camera, and
connect them on the first frame:

```tsx
function Orbit() {
  const three = useThree()
  let controls: OrbitControls | undefined
  useFrame(
    () => {
      const element = three.renderer?.domElement
      if (controls && element && !controls.domElement) controls.connect(element)
      controls?.update()
    },
    { autoInvalidate: false },
  )
  return (
    <T
      is={OrbitControls}
      args={[three.camera]}
      ref={(node) => {
        controls = node.object
        invalidateOn(controls)
      }}
    />
  )
}
```

## Adding an object without a freeze

`<Canvas>` compiles the shaders of the first frame off the main thread. An object added later compiles
when it is first drawn, as in plain three.js, and a heavy new material can hold that frame. Compile it
first, and show the object when it is ready (WebGPU):

```tsx
function LateBall(props: { material: Material }) {
  const three = useThree()
  const ready = createMemo(async () => {
    const stand = new Mesh(new SphereGeometry(), props.material)
    await three.renderer!.compileAsync(stand, three.camera, three.scene)
    stand.geometry.dispose()
    return true
  })
  return (
    <Loading>
      <Show when={ready()}>
        <mesh material={props.material}>
          <sphereGeometry />
        </mesh>
      </Show>
    </Loading>
  )
}
```

Give `stand` the same kind of geometry as the object you show. An object whose material is already on
screen needs none of this. On WebGL 2 the promise never ends if the material is disposed while it
compiles, so with `fallback="webgl2"` skip the wait there: `if (three.backend === "webgpu")`.

Lights are different. One that mounts later changes the shader of every lit material, so the whole
scene compiles again, and `compileAsync()` does not prepare shadow maps. In a city of 196 blocks, a
second shadow light held the page for 2.8 s on an NVIDIA Ampere laptop GPU, in Tiga and in plain
three.js. Mount the light from the start and turn it up from 0:

```tsx
<directionalLight castShadow intensity={evening() ? 2.5 : 0} />
```

Its shadow map is drawn every frame even at 0, so do this for a light you will use.
