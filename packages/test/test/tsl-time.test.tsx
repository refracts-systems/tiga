import { createSignal, flush, Show } from "solid-js"
import {
  describeReason,
  T,
  useFrame,
  watchWastedFrames,
  type TigaElement,
  type WastedFramesReport,
} from "solid-tiga"
import { deltaTime, time, useUniform } from "solid-tiga/tsl"
import type { Mesh } from "three"
import { color, float, mix, vec3 } from "three/tsl"
import { MeshBasicNodeMaterial, type Node } from "three/webgpu"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

const slow = { timeout: 60_000 }

/** Red grows with the canvas's time: black at 0, full after one second. */
const clockRed = vec3(time, 0, 0)

function Box(props: { node: Node<"vec3">; at?: number }): TigaElement {
  return (
    <mesh position={[props.at ?? 0, 0, 0]}>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={props.node} />
    </mesh>
  )
}

const demand = (code: () => TigaElement): Promise<RenderTest> =>
  renderTest(code, { frameloop: "demand" })

/** The centre pixel's red, 0 to 1. A render target keeps the shader's linear value. */
const red = (t: RenderTest): number => t.pixel(0.5, 0.5)[0] / 255

/** Write `values` to the material's node, one per frame. */
async function change(node: (value: number) => Node, values: number[]): Promise<void> {
  const [value, setValue] = createSignal(0)
  const Lava = (): TigaElement =>
    (<T is={MeshBasicNodeMaterial} colorNode={node(value()) as Node<"color">} />) as TigaElement
  const t = await demand(() => (
    <mesh>
      <boxGeometry />
      <Lava />
    </mesh>
  ))
  for (const next of values) {
    setValue(next)
    flush()
    t.advance()
  }
  await t.dispose()
}

/** Never called: tsc checks it. */
const typed = (): TigaElement => (
  <>
    <T is={MeshBasicNodeMaterial} colorNode={clockRed} opacityNode={time} />
    {/* @ts-expect-error a number is not a node */}
    <T is={MeshBasicNodeMaterial} colorNode={1} />
  </>
)

const Still = (): TigaElement =>
  (<T is={MeshBasicNodeMaterial} colorNode={vec3(0, 1, 0)} />) as TigaElement
const Moving = (): TigaElement =>
  (<T is={MeshBasicNodeMaterial} colorNode={vec3(time.mul(0).add(1), 0, 0)} />) as TigaElement

describe("time", () => {
  it("keeps a demand canvas drawing, on the loop's clock", slow, async () => {
    const t = await demand(() => <Box node={clockRed} />)
    expect(t.advance(31)).toBe(31)
    expect(t.loop.state.time).toBeCloseTo(0.5)
    await t.render()
    expect(red(t)).toBeCloseTo(0.5, 1)

    // The same frames give the same pixels.
    const again = await demand(() => <Box node={clockRed} />)
    again.advance(31)
    await again.render()
    expect(again.pixel(0.5, 0.5)).toEqual(t.pixel(0.5, 0.5))
    await t.dispose()
    await again.dispose()
  })

  it("lets the canvas rest once nothing drawn uses it", slow, async () => {
    const [x, setX] = createSignal(0)
    const [on, setOn] = createSignal(true)
    const t = await demand(() => (
      <Show when={on()}>
        <Box node={clockRed} at={x()} />
      </Show>
    ))
    expect(t.advance(10)).toBe(10)

    // Out of view: one frame to find that out.
    setX(1000)
    flush()
    expect(t.advance(10)).toBeLessThanOrEqual(2)
    setX(0)
    flush()
    expect(t.advance(10)).toBe(10)

    setOn(false)
    flush()
    expect(t.advance(10)).toBeLessThanOrEqual(2)
    await t.dispose()
  })

  it("runs on each canvas's own clock", slow, async () => {
    const a = await demand(() => <Box node={clockRed} />)
    const b = await demand(() => <Box node={clockRed} />)
    a.advance(46)
    b.advance(16)
    // Drawn outside a frame, one after the other.
    await a.render()
    await b.render()
    expect(red(a)).toBeCloseTo(0.75, 1)
    expect(red(b)).toBeCloseTo(0.25, 1)
    await a.dispose()
    await b.dispose()
  })

  it("asks for nothing in an always loop", slow, async () => {
    const t = await renderTest(() => <Box node={clockRed} />)
    t.advance(5)
    expect(t.loop.pending).toBe(0)
    await t.dispose()
  })

  it("asks once per frame and names itself", slow, async () => {
    const t = await demand(() => (
      <>
        <Box node={clockRed} at={-0.5} />
        <Box node={vec3(0, time, deltaTime)} at={0.5} />
      </>
    ))
    t.advance(3)
    const reasons: string[][] = []
    t.loop.trace((r) => reasons.push(r.requests.map((q) => describeReason(q.reason))))
    t.advance(3)
    expect(reasons.at(-1)).toEqual(["time in a shader"])
    await t.dispose()
  })

  it("gives the frame's delta", slow, async () => {
    const t = await demand(() => <Box node={vec3(deltaTime, 0, 0)} />)
    t.advance(3, 500)
    await t.render()
    expect(red(t)).toBeCloseTo(0.5, 1)
    await t.dispose()
  })

  it("asks for nothing when drawn outside a frame", slow, async () => {
    const [on, setOn] = createSignal(true)
    const t = await demand(() => <Box node={clockRed} at={on() ? 0 : 1000} />)
    t.advance(3)
    setOn(false)
    flush()
    while (t.advance() > 0);
    ;(t.scene.children[0] as Mesh).position.x = 0
    await t.render()
    expect(t.loop.pending).toBe(0)
    await t.dispose()
  })

  it("keeps going after a draw that throws", slow, async () => {
    const t = await demand(() => <Box node={clockRed} />)
    t.advance(2)
    const draw = (): void => t.renderer.render(t.scene, t.camera)
    expect(() =>
      t.loop.tick(100, () => {
        draw()
        throw new Error("draw failed")
      }),
    ).toThrow("draw failed")
    t.loop.tick(116, draw)
    expect(t.loop.pending).toBe(1)
    await t.dispose()
  })

  it("starts and stops when a mesh changes material", slow, async () => {
    const [flow, setFlow] = createSignal(false)
    const t = await demand(() => (
      <mesh>
        <boxGeometry />
        <Show when={flow()} fallback={<Still />}>
          <Moving />
        </Show>
      </mesh>
    ))
    while (t.advance() > 0);
    for (const on of [true, false, true, false]) {
      setFlow(on)
      flush()
      const frames = t.advance(10)
      // Off: one frame for the change, and one the last `time` asked for.
      expect(frames === 10 || frames <= 2).toBe(true)
      expect(frames === 10).toBe(on)
      await t.render()
      expect(t.pixel(0.5, 0.5)).toEqual(on ? [255, 0, 0, 255] : [0, 255, 0, 255])
    }
    await t.dispose()
  })

  it("is not reported by watchWastedFrames()", slow, async () => {
    const reports: WastedFramesReport[] = []
    const run = async (node: Node<"vec3">): Promise<number> => {
      reports.length = 0
      const Idle = (): TigaElement => {
        useFrame(() => {})
        return (<Box node={node} />) as TigaElement
      }
      const t = await demand(() => <Idle />)
      const stop = watchWastedFrames({
        loop: t.loop,
        scene: t.scene,
        onReport: (report) => reports.push(report),
      })
      t.advance(300)
      stop()
      await t.dispose()
      return reports.length
    }
    expect(await run(clockRed)).toBe(0)
    // The same scene with nothing moving is.
    expect(await run(vec3(1, 0, 0))).toBe(1)
  })
})

describe("compile loop warning", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  afterEach(() => warn.mockClear())

  it("warns once for a graph built from a signal", slow, async () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1)
    await change((v) => mix(color("red"), color("blue"), float(v / 20)), values)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(
      /^\[tiga\] <T is=\{MeshBasicNodeMaterial\}> colorNode in <Lava> got a new TSL node in 5 frames .*useUniform/,
    )
  })

  it("stays quiet for a swap, and for a uniform", slow, async () => {
    await change((v) => color(v ? "red" : "blue"), [1])
    const [heat, setHeat] = createSignal(0)
    const Quiet = (): TigaElement => {
      const level = useUniform(heat)
      return (<Box node={vec3(level, 0, 0)} />) as TigaElement
    }
    const t = await demand(() => <Quiet />)
    for (let i = 1; i <= 20; i++) {
      setHeat(i / 20)
      flush()
      t.advance()
    }
    await t.dispose()
    expect(warn).not.toHaveBeenCalled()
  })
})

it("types node props as three does", () => {
  expect(typed).toBeTypeOf("function")
})
