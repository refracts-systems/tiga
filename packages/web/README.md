# @solid-tiga/web

The browser platform adapter for [Tiga](https://github.com/refracts-systems/tiga), a three.js
renderer for Solid 2. `<Canvas>` creates three's `WebGPURenderer`, a scene,
a camera and a frame loop, and renders its Tiga JSX children into the scene.
`createWebAdapter(canvas)` gives a WebGPU surface, resize events, pointer input,
`requestAnimationFrame` scheduling and asset loading.

> **Alpha.** `<Canvas>` is on main and not yet in an npm release; 0.0.1-alpha.0 has only
> `createWebAdapter`. Expect breaking changes.

```sh
npm install @solid-tiga/web@next solid-tiga@next
```

```tsx
import { Errored } from "solid-js"
import { Canvas } from "@solid-tiga/web"

export function App() {
  return (
    <Errored fallback={(error) => <p>{String(error())}</p>}>
      <Canvas background="#14161c">
        <ambientLight />
        <mesh>
          <boxGeometry />
          <meshStandardMaterial color="orange" />
        </mesh>
      </Canvas>
    </Errored>
  )
}
```

Compile the file with `@solid-tiga/vite`, so the DOM and Tiga JSX in it each go to the right
renderer. `<Canvas>` takes `camera` (default: perspective, 50° fov, at z = 5), `background`,
`onCreated({ renderer, scene, camera })`, `class`, `id` and `aria-label`. It throws `TIGA_E009` when
the browser has no WebGPU and `TIGA_E010` when the device is lost, both to the nearest `<Errored>`.

MIT licensed.
