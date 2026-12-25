# Shaders in TypeScript with TypeGPU

[TypeGPU](https://docs.swmansion.com/TypeGPU/) compiles a TypeScript function marked `"use gpu"` to
WGSL. Its `@typegpu/three` package turns such a function into a TSL node, and Tiga takes any TSL
node. There is no Tiga adapter to install: this page is the whole recipe. TSL alone
(`solid-tiga/tsl`) does the same job without it, so use TypeGPU when you prefer to write shaders as
typed functions.

Tested with `typegpu` 0.12.12, `@typegpu/three` 0.12.2 and three 0.187, by
[`typegpu.test.tsx`](../packages/test/test/typegpu.test.tsx). TypeGPU is before 1.0, so pin its
versions. `solid-tiga/tsl` needs Tiga 0.3, for now on npm's `next` tag:
[how to upgrade](migrating-0.3.md).

## Set up

```sh
npm install typegpu @typegpu/three @typegpu/gl
npm install -D unplugin-typegpu
```

```ts
// vite.config.ts
import { tiga } from "@solid-tiga/vite"
import typegpu from "unplugin-typegpu/vite"
import { defineConfig } from "vite"

export default defineConfig({ plugins: [typegpu(), tiga()] })
```

## A material

`fromTSL()` hands a node to the function, and `toTSL()` hands the function back as a node. Read a
value with `.$`:

```tsx
import * as t3 from "@typegpu/three"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { d, std } from "typegpu"
import { MeshBasicNodeMaterial, type Node } from "three/webgpu"

function Wipe(props: { edge: number }) {
  const edge = t3.fromTSL(
    useUniform(() => props.edge),
    d.f32,
  )
  const uv = t3.uv()
  const surface = t3.toTSL(() => {
    "use gpu"
    return d.vec4f(std.step(edge.$, uv.$.x), 0, 1, 1)
  })
  return (
    <mesh>
      <planeGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={surface as Node<"vec4">} />
    </mesh>
  )
}
```

A change of `props.edge` writes one uniform and asks for a frame; nothing compiles again. The cast is
for TypeScript: `toTSL()` returns a node without its type.

- **Don't read a signal or a prop inside the function.** It becomes shader code once. Pass the value
  with `useUniform()`.
- **Take `time` from `solid-tiga/tsl`:** `t3.fromTSL(time, d.f32)`. `t3.time` is three's own, which
  asks for no frames, so a demand canvas stands still.

## Compute

`useStorage()` and `useCompute()` free the buffer and the pipeline with the component. Don't use
`t3.instancedArray()` for that: nothing frees it. WebGPU only, as every compute in Tiga
([TIGA_E024](errors.md#tiga_e024)).

```tsx
import { useCompute, useStorage } from "solid-tiga/tsl"

const count = 1000
const heights = t3.fromTSL(useStorage(count, "float"), d.arrayOf(d.f32))
const speed = t3.fromTSL(
  useUniform(() => props.speed),
  d.f32,
)

useCompute(
  () =>
    t3
      .toTSL(() => {
        "use gpu"
        const i = t3.instanceIndex.$
        heights.$[i] = heights.$[i]! + speed.$ / 60
      })
      .compute(count),
  { phase: "fixed" },
)
```

In a `fixed` pass the step is always 1/60 of a second.

## TypeGPU Kit

[TypeGPU Kit](https://docs.swmansion.com/typegpu-kit/) (`@typegpu/kit`) has ready GPU modules: a
neighbour grid, sorting, particles. They run beside Tiga on three's device, and write into the
buffers `useStorage()` makes:

```ts
const backend = useThree().renderer.backend as unknown as {
  device: GPUDevice
  get(object: object): { buffer?: GPUBuffer }
}
const root = tgpu.initFromDevice({ device: backend.device })
const birds = root.createMutable(d.arrayOf(d.vec4f, count), backend.get(positions.value).buffer!)
```

- Run this in `useFrame`: the renderer is there by then, and the buffer once three has drawn with it.
- Store `vec4`, not `vec3`: three pads a `vec3` buffer to four numbers.
- Submit the kit's work in `useFrame`, before Tiga draws. Free what the kit made in `onCleanup`.
- `backend.device` and `backend.get()` are three internals, and can change.

[`examples/flock`](../examples/flock) is a whole app built this way: thousands of birds that avoid the
pointer.
