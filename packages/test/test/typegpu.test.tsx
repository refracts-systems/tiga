import * as t3 from "@typegpu/three"
import { createSignal, flush } from "solid-js"
import { T, type TigaElement } from "solid-tiga"
import { time, useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import { d, std } from "typegpu"
import { MeshBasicNodeMaterial, type Node } from "three/webgpu"
import { expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// The recipe in docs/typegpu.md: a shader written in TypeScript with TypeGPU,
// fed by Tiga's nodes. Tiga has no adapter for it, so this is what notices when
// one side changes.

const slow = { timeout: 60_000 }

/** 0 to 1. A render target keeps the shader's linear value. */
const pixel = (t: RenderTest, x: number): number[] =>
  t
    .pixel(x, 0.5)
    .slice(0, 3)
    .map((channel) => Math.round((channel / 255) * 10) / 10)

function Wipe(props: { edge: number }): TigaElement {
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
    <mesh scale={20}>
      <planeGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={surface as Node<"vec4">} />
    </mesh>
  )
}

it("draws a TypeGPU function that reads a signal, compiled once", slow, async () => {
  const [edge, setEdge] = createSignal(0.4)
  const t = await renderTest(() => <Wipe edge={edge()} />, { frameloop: "demand" })
  await t.render()
  while (t.advance() > 0);
  let built = 0
  const { debug } = t.renderer as unknown as { debug: { onNodeBuilderCreated: () => void } }
  debug.onNodeBuilderCreated = () => built++
  expect(pixel(t, 0.5)).toEqual([1, 0, 1])

  setEdge(0.6)
  flush()
  // The signal alone asks for the frame.
  expect(t.advance()).toBeGreaterThan(0)
  await t.render()
  expect(pixel(t, 0.5)).toEqual([0, 0, 1])
  expect(built).toBe(0)
  await t.dispose()
})

/** Four cells that grow by `speed` a second; the material shows one. */
function Cells(props: { speed: number }): TigaElement {
  const heights = t3.fromTSL(useStorage(4, "float"), d.arrayOf(d.f32))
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
        .compute(4),
    { phase: "fixed" },
  )
  const surface = t3.toTSL(() => {
    "use gpu"
    return d.vec4f(heights.$[2]!, 0, 0, 1)
  })
  return (
    <mesh>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={surface as Node<"vec4">} />
    </mesh>
  )
}

it("runs a TypeGPU function in useCompute(), on a useStorage() buffer", slow, async () => {
  const [speed, setSpeed] = createSignal(1.5)
  const t = await renderTest(() => <Cells speed={speed()} />)
  // The first frame has no delta, so 32 steps.
  t.advance(33)
  await t.render()
  expect(pixel(t, 0.5)).toEqual([0.8, 0, 0])
  setSpeed(-1.5)
  flush()
  t.advance(16)
  await t.render()
  expect(pixel(t, 0.5)).toEqual([0.4, 0, 0])
  await t.dispose()
})

/** Frames a demand canvas draws in 30 display frames, with `clock` in the shader. */
async function framesWith(clock: Node<"float">): Promise<number> {
  const seconds = t3.fromTSL(clock, d.f32)
  const surface = t3.toTSL(() => {
    "use gpu"
    return d.vec4f(std.fract(seconds.$), 0, 0, 1)
  })
  const t = await renderTest(
    () => (
      <mesh>
        <boxGeometry />
        <T is={MeshBasicNodeMaterial} colorNode={surface as Node<"vec4">} />
      </mesh>
    ),
    { frameloop: "demand" },
  )
  await t.render()
  let drawn = 0
  for (let i = 0; i < 30; i++) if (t.advance() > 0) drawn++
  await t.dispose()
  return drawn
}

it("keeps a demand canvas drawing with Tiga's time, not with TypeGPU's", slow, async () => {
  expect(await framesWith(time)).toBe(30)
  expect(await framesWith(t3.time.node as Node<"float">)).toBeLessThan(5)
})
