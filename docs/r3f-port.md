# R3F → Tiga port checklist

Every line that must change when porting a typical React Three Fiber scene
(lights, shadows, a glTF model, orbit controls, hover and click) to Tiga. The
automated exit check is `packages/test/test/r3f-parity-exit-check.test.tsx`.

What stayed the same after R3F parity work is not listed: JSX tags, `args`,
`attach`, pierced props, `dispose={null}`, `useGraph`, `useLoader` (including
arrays / preload), pointer event names, and `<Canvas>` option names.

| R3F                                                                                                          | Tiga                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `import { Canvas, useFrame, useThree, useLoader, useGraph, extend, createPortal } from '@react-three/fiber'` | `import { useFrame, useThree, useLoader, useGraph, extend, createPortal } from 'solid-tiga'` and `import { Canvas } from '@solid-tiga/web'`          |
| `import { Suspense } from 'react'`                                                                           | `import { Loading } from 'solid-js'`                                                                                                                 |
| `import { useState, useEffect } from 'react'`                                                                | `import { createSignal, createEffect } from 'solid-js'` — signals, not re-renders                                                                    |
| `function App() { const [selected, setSelected] = useState() ... }`                                          | `const [selected, setSelected] = createSignal()` — often module-level or in the component; read with `selected()`                                    |
| `useFrame((state, delta) => { mesh.rotation.y += delta })`                                                   | `const three = useThree()` in the body; `useFrame(({ delta }) => { mesh.rotation.y += delta })` then `three.invalidate()` under `frameloop="demand"` |
| `useThree(s => s.camera)` / `useThree(s => s.gl)`                                                            | `useThree().camera` / `useThree().renderer` (no selector; `renderer` may be `undefined` until ready)                                                 |
| `const { size } = useThree(); size.width`                                                                    | `const { size } = useThree(); size().width` — accessors                                                                                              |
| `ref={(mesh) => { … }}` / `useRef` on a mesh                                                                 | `ref={(node) => (mesh = node.object)}` — the ref is a `RendererNode`                                                                                 |
| `<Suspense fallback={null}>`                                                                                 | `<Loading fallback={null}>`                                                                                                                          |
| `const gltf = useLoader(GLTFLoader, url); gltf.scene`                                                        | `const gltf = useLoader(GLTFLoader, url); gltf().scene` — accessor                                                                                   |
| `const { nodes } = useGraph(gltf.scene)`                                                                     | `const graph = useGraph(() => gltf().scene); graph().nodes`                                                                                          |
| `items.map(item => <mesh key={item.id} />)`                                                                  | `<For each={items()}>{(item) => <mesh />}</For>`                                                                                                     |
| `<Instances>` / `<Instance>` from drei                                                                       | `const [Instances, Instance] = createInstances()`; for shared list state prefer `useInstances(() => items())` + `<primitive>`                        |
| `createPortal(<mesh />, group)` (returns an element)                                                         | `createPortal(() => <mesh />, group)` in the component body (returns `null`)                                                                         |
| `<Canvas shadows>`                                                                                           | the same name; WebGPU has no `"soft"` (PCF). Under `renderTest()`, set `t.renderer.shadowMap.enabled = true` yourself                                |
| OrbitControls as a drei component                                                                            | `extend({ OrbitControls })` then `<orbitControls args={[camera, element]} />`                                                                        |
| DOM / `<Html>` inside the canvas tree                                                                        | compile error — put DOM next to `<Canvas>`                                                                                                           |

Solid 2 rules that are not R3F API renames but break a port: write signals in handlers /
`onSettled` / timers (not in the component body); read props in JSX or a memo; effect apply
must not return a value (`(v) => { setX(v) }`, not `(v) => setX(v)`). See `AGENTS.md`.
