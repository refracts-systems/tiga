# solid-tiga

Write three.js scenes as [Solid 2](https://github.com/solidjs/solid) JSX. Tiga is built on Solid's
universal renderer and WebGPU: your `<mesh>` is a real three.js `Mesh`, and a signal updates the
one property that reads it, with no diffing.

The API follows React Three Fiber where it can. 0.2 is stable: 0.2.x releases only fix bugs and
performance.

**Docs and a live demo:** [tiga.rickyraz.com](https://tiga.rickyraz.com)

## Install

```sh
npm install solid-tiga solid-js @solidjs/universal three
npm install @solid-tiga/web            # <Canvas> for the browser
npm install -D @solid-tiga/vite        # compiles DOM and Tiga JSX in one file
```

Tiga needs `solid-js` ^2.0.4 and `three` 0.187 or 0.188. Import from `solid-tiga`, never `tiga`.

## Example

In a browser app, put your scene inside `<Canvas>` from
[`@solid-tiga/web`](https://www.npmjs.com/package/@solid-tiga/web):

```tsx
import { Canvas } from "@solid-tiga/web"
import { createSignal } from "solid-js"

export default function App() {
  const [x, setX] = createSignal(0)
  return (
    <Canvas>
      <ambientLight />
      <mesh position={[x(), 0, 0]} onClick={() => setX((v) => v + 1)}>
        <boxGeometry />
        <meshStandardMaterial color="orange" />
      </mesh>
    </Canvas>
  )
}
```

Click the box and it moves. Only `position` changes: the component itself never runs again.

You can also render into a three.js scene you manage yourself:

```tsx
import { render, rootOf } from "solid-tiga"
import { Scene } from "three"

const scene = new Scene()
render(() => <mesh />, rootOf(scene))
```

## Things that differ from R3F

- A component body runs once. Props are live bindings, so signals do the updating.
- A `ref` gets Tiga's node: the three object is `node.object`.
- Classes outside the built-in list work through `<T is={OrbitControls} args={[camera, canvas]} />`,
  typed from the class, or through `extend({ OrbitControls })` and `<orbitControls />`. Objects you built yourself go in `<primitive object={...} />`, and Tiga never
  disposes them.
- `useLoader`, `useGraph`, `createPortal`, `dispose={null}` and dashed props (`position-x`) work as
  in R3F.
- For thousands of similar objects, use one `InstancedMesh` and write its matrices in `useFrame`,
  rather than thousands of `<mesh>` elements.
- `<Plugins use={[...]}>` runs a plugin for every element inside it, with props of its own
  (`<mesh rigidBody="dynamic">`). See [Architecture](https://tiga.rickyraz.com/docs/architecture/).
- A demand scene that won't stop drawing: `useThree().loop.trace()` says why each frame ran, and
  `watchWastedFrames()` names a `useFrame` that keeps the loop drawing the same picture.
- In dev, `watchLeaks({ scene }).check()` names geometries, materials and textures that left the scene
  without `dispose()`, and the element and component that held them.
- `createInspector()` gives the scene as JSON: every object with the tag, component and line that
  made it, and its props and current values, for a devtools panel or a coding agent. Each
  `useUniform()` is under the material that uses it, and `inspector.preview(id, prop, value)` edits
  the page live.
- Every error is a `TigaError` with a `TIGA_E###` code and a fix. Look codes up on the
  [errors page](https://tiga.rickyraz.com/docs/errors/).

The [R3F port guide](https://tiga.rickyraz.com/docs/r3f-port/) lists every line that changes.

## For coding agents

- [llms.txt](https://tiga.rickyraz.com/llms.txt): the whole API in one page.
- The Tiga skill ships in this package at `node_modules/solid-tiga/skills/solid-tiga/SKILL.md`:
  what each prop does inside the renderer, and the R3F habits that break.

MIT
