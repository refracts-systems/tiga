# solid-tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on
`@solidjs/universal`, WebGPU first. Part of [Tiga](https://github.com/refracts-systems/tiga).

> **Alpha.** Phase 1 of the roadmap is done: the renderer, coded errors and shared resources.
> On main, not yet in a release: `useFrame`, `useThree` and the frame loop. Events and loaders
> arrive later in Phase 2. Expect breaking changes.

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

- `solid-tiga/resource`: `createResourceCache` and `useResource` share a texture or model between
  meshes and dispose it when the last owner goes.
- `solid-tiga/errors`: every error is a `TigaError` with a `TIGA_E###` code, a fix and often a
  hint. See [docs/errors.md](https://github.com/refracts-systems/tiga/blob/main/docs/errors.md).

Compile JSX with `@solid-tiga/vite`. Agents: read
[llms.txt](https://github.com/refracts-systems/tiga/blob/main/llms.txt). MIT licensed.
