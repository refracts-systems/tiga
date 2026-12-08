# solid-tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid) on `@solidjs/universal`,
WebGPU first. Part of [Tiga](https://github.com/refracts-systems/tiga).

> **Beta `0.1.0-beta.1`** (`@next`). 0.1 API frozen. Agents: [llms.txt](https://github.com/refracts-systems/tiga/blob/main/llms.txt)
> → [skill](https://github.com/refracts-systems/tiga/blob/main/packages/tiga/skills/solid-tiga/SKILL.md)
> (also at `node_modules/solid-tiga/skills/solid-tiga/SKILL.md`).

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

**Agents / authors**

- Import `solid-tiga`, never `tiga`. Browser entry is `<Canvas>` from `@solid-tiga/web`; tests use
  `renderTest()` from `@solid-tiga/test`. JSX via `@solid-tiga/vite`.
- Component body runs once; props are live bindings. `ref` → renderer node; three object is
  `node.object`.
- `extend({ OrbitControls })` then `<orbitControls />`. Own objects: `<primitive object={…} />`
  (Tiga never disposes them).
- `useLoader(GLTFLoader, url)` / `useGraph` / `createPortal(() => …, container)` /
  `dispose={null}` / pierced props (`position-x`) work like R3F where listed in the skill.
- Many similar objects: one `InstancedMesh`, matrices in `useFrame`, `<primitive object={mesh} />`
  — not N `<mesh>` props. Shared textures: `solid-tiga/resource`.
- Errors are `TigaError` with `TIGA_E###` — see
  [docs/errors.md](https://github.com/refracts-systems/tiga/blob/main/docs/errors.md).

MIT
