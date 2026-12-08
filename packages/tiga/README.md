# solid-tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on
`@solidjs/universal`, WebGPU first. Part of [Tiga](https://github.com/refracts-systems/tiga).

> **Beta.** 0.1.0-beta.1 freezes the 0.1 API after Phase 3 measurement. Mass / shared updates are
> one `InstancedMesh` written in `useFrame` and shown with `<primitive>` — not N `<mesh>` prop
> bindings; drei-shaped `<Instances>` helpers are Phase 7, not this package. Earlier: R3F parity
> in alpha.4 (pierced props, `dispose={null}`, `useGraph`, `useLoader` arrays/preload,
> `createPortal`), frame loop (alpha.1), `extend` / pointer events (alpha.2), demand mode
> (alpha.3).

```sh
npm install solid-tiga@next solid-js @solidjs/universal three
```

```tsx
import { createSignal } from "solid-js"
import { Scene } from "three"
import { render, rootOf } from "solid-tiga"

const scene = new Scene()
const [x, setX] = createSignal(0)

render(
  () => (
    <mesh position={[x(), 0, 0]} scale={2}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="orange" />
    </mesh>
  ),
  rootOf(scene),
)
```

Draw `scene` with three's `WebGPURenderer`; a signal write updates the one property that read it.

- In the browser, wrap the scene in `<Canvas>` from `@solid-tiga/web` (WebGPU, resize, pointers,
  frame loop). Headless: `renderTest()` from `@solid-tiga/test`.
- `extend({ OrbitControls })` adds a class outside the catalogue as `<orbitControls>`, and
  `<primitive object={gltf.scene} />` shows an object you already have (including an
  `InstancedMesh` you drive yourself). `attach` takes paths such as `"material.map"`. Object3D
  elements take `onClick`, `onPointerOver` and the other pointer events.
- `useLoader(GLTFLoader, url)` loads a file with a three loader, retries failures, shares the
  result per URL and disposes it with its last user.
- `solid-tiga/resource`: `createResourceCache` and `useResource` share a texture or model between
  meshes and dispose it when the last owner goes.
- `solid-tiga/errors`: every error is a `TigaError` with a `TIGA_E###` code, a fix and often a
  hint. See [docs/errors.md](https://github.com/refracts-systems/tiga/blob/main/docs/errors.md).

Compile JSX with `@solid-tiga/vite`. Agents: read
[llms.txt](https://github.com/refracts-systems/tiga/blob/main/llms.txt) and the shipped
[skill](https://github.com/refracts-systems/tiga/blob/main/packages/tiga/skills/solid-tiga/SKILL.md).
MIT licensed.
