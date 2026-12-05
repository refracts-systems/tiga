# solid-tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on
`@solidjs/universal`, WebGPU first. Part of [Tiga](https://github.com/refracts-systems/tiga).

> **Alpha.** Phase 1 of the roadmap is done: the renderer, coded errors and shared resources.
> 0.0.1-alpha.1 added the frame loop, `useFrame` and `useThree`; 0.0.1-alpha.2 adds `extend()`,
> `<primitive>`, attach paths and pointer events. `useLoader()` (unreleased) loads glTF and other files. Expect breaking changes.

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

- `extend({ OrbitControls })` adds a class outside the catalogue as `<orbitControls>`, and
  `<primitive object={gltf.scene} />` shows an object you already have. `attach` takes paths such
  as `"material.map"`. Object3D elements take `onClick`, `onPointerOver` and the other pointer
  events (since 0.0.1-alpha.2).
- `useLoader(GLTFLoader, url)` loads a file with a three loader, retries failures, shares the
  result per URL and disposes it with its last user (unreleased, next alpha).
- `solid-tiga/resource`: `createResourceCache` and `useResource` share a texture or model between
  meshes and dispose it when the last owner goes.
- `solid-tiga/errors`: every error is a `TigaError` with a `TIGA_E###` code, a fix and often a
  hint. See [docs/errors.md](https://github.com/refracts-systems/tiga/blob/main/docs/errors.md).

Compile JSX with `@solid-tiga/vite`. Agents: read
[llms.txt](https://github.com/refracts-systems/tiga/blob/main/llms.txt). MIT licensed.
