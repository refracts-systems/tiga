# @solid-tiga/test

Test your [Tiga](https://tiga.rickyraz.com) scenes in plain Node, with a real GPU pipeline.
`renderTest()` draws the scene on Dawn (the `webgpu` package) and gives you the pixels back.

## Install

```sh
npm install -D @solid-tiga/test webgpu
```

On Linux without a GPU, such as CI, install Mesa's software Vulkan driver:
`apt install mesa-vulkan-drivers`. Without any adapter, `renderTest()` throws `TIGA_E007`.

## Example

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

## Controlling time

Components in the scene can use `useFrame()` and `useThree()`. `t.advance(frames, stepMs)` runs
the frame loop on a fixed clock (1000 / 60 ms per frame by default), so your test decides when
time passes:

```tsx
const t = await renderTest(() => <Spinner />)
t.advance(60) // one second of frames: every phase, then the draw
await t.render() // now read the pixels
```

With `renderTest(code, { frameloop: "demand" })`, `advance()` skips frames nobody asked for and
returns how many it ran. Use it to check that a still scene really stays still.

## Pointer input

`t.click(x, y)` and `t.pointer(type, x, y)` send input to `onClick` and the other handlers, in the
same 0–1 coordinates as `pixel()`. `t.missed` counts clicks that hit nothing. Handlers run before
the call returns, also for a move, which `<Canvas>` delivers once per frame.

```tsx
t.click() // the centre
await t.render()
t.pixel(0.5, 0.5) // the selected colour
```

MIT
