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

Components in the scene can call `useFrame()` and `useThree()`. `t.advance(frames, stepMs)` runs
the frame loop on a fixed clock (default 1000 / 60 ms a frame), so a test controls time:

```tsx
const t = await renderTest(() => <Spinner />)
t.advance(60) // one second of frames: every phase, then the draw
await t.render() // read the pixels
```

With `renderTest(code, { frameloop: "demand" })`, `advance()` skips the frames nobody asked for and
returns how many it ran, so a test can check that a still scene stays still.

`t.click(x, y)` and `t.pointer(type, x, y)` send pointer input, in the same 0–1 coordinates as
`pixel()`, to `onClick` and the other handlers; `t.missed` counts clicks that hit nothing:

```tsx
t.click() // the centre
await t.render()
t.pixel(0.5, 0.5) // the selected colour
```

On Linux without a GPU, install Mesa's lavapipe: `apt install mesa-vulkan-drivers`. Without an
adapter, `renderTest()` throws `TIGA_E007`. MIT licensed.
