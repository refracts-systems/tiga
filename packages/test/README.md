# @solid-tiga/test

Headless WebGPU tests for [Tiga](https://github.com/refracts-systems/tiga) scenes, in plain Node.
`renderTest()` draws a scene on Dawn (the `webgpu` package) and reads the frame back.

```sh
npm install -D @solid-tiga/test@next webgpu
```

```tsx
import { renderTest } from "@solid-tiga/test"

const t = await renderTest(() => (
  <mesh>
    <boxGeometry args={[2, 2, 2]} />
    <meshBasicMaterial color="red" />
  </mesh>
))
await t.render()
t.pixel(0.5, 0.5) // [255, 0, 0, 255]
t.gpu() // { geometries, textures, programs }
t.snapshot() // the scene tree as text
await t.dispose()
```

On Linux without a GPU, install Mesa's lavapipe: `apt install mesa-vulkan-drivers`. Without an
adapter, `renderTest()` throws `TIGA_E007`. MIT licensed.
