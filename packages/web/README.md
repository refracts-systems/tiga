# @solid-tiga/web

The browser platform adapter for [Tiga](https://github.com/refracts-systems/tiga), a three.js
renderer for Solid 2. `<Canvas>` creates three's `WebGPURenderer`, a scene,
a camera and a frame loop, and renders its Tiga JSX children into the scene.
`createWebAdapter(canvas)` gives a WebGPU surface, resize events, pointer input,
`requestAnimationFrame` scheduling and asset loading.

> **Alpha.** `<Canvas>` needs 0.0.1-alpha.1 or later; 0.0.1-alpha.0 had only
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
renderer. `<Canvas>` takes `camera` (default: perspective, 75° fov, at z = 5), `background` (the canvas's CSS
background under a transparent clear, so tone mapping does not darken it),
`onCreated({ renderer, scene, camera })`, `onPointerMissed` (a click hit nothing), `frameloop`,
`orthographic`, `dpr`, `shadows`, `flat`, `linear`, `gl` (as in R3F; `camera` may also be props),
`class`, `id` and `aria-label`. Every prop is reactive and may come from an async memo; the old
value holds until it resolves. With `frameloop="demand"` it draws only when a prop changed, a node
came or went, or the canvas resized; call `useThree().invalidate()` after changing a three object
directly. Pointer input on the canvas reaches `onClick` and the other handlers on Tiga
elements. It throws `TIGA_E009` when
the browser has no WebGPU and `TIGA_E010` when the device is lost, both to the nearest `<Errored>`.
After a device loss it refuses that GPU adapter for an hour with `TIGA_E015`, so a reload does not
hang a broken driver again; `clearGpuResets()` lets the user try anyway.

MIT licensed.
