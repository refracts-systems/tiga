import { createSignal, Errored, flush, Show } from "solid-js"
import {
  createFrameLoop,
  createTigaState,
  describeReason,
  render,
  rootOf,
  T,
  useFrame,
  watchWastedFrames,
  withTiga,
  type FrameLoop,
  type TigaElement,
} from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import { PerspectiveCamera, Scene } from "three"
import { float, Fn, instanceIndex, uint, vec3 } from "three/tsl"
import {
  MeshBasicNodeMaterial,
  type ComputeNode,
  type StorageBufferNode,
  type WebGPURenderer,
} from "three/webgpu"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

const slow = { timeout: 60_000 }
const N = 8
type Floats = StorageBufferNode<"float">

const none = null as unknown as TigaElement

const add = (buffer: Floats, amount: number): ComputeNode =>
  Fn(() => {
    buffer.element(instanceIndex).addAssign(float(amount))
  })().compute(N)

/** The first element on the GPU. */
async function first(t: RenderTest, buffer: Floats | undefined): Promise<number> {
  const bytes = await t.renderer.getArrayBufferAsync(buffer!.value)
  return new Float32Array(bytes as ArrayBuffer)[0]!
}

const storageBytes = (t: RenderTest): number =>
  (t.renderer.info.memory as unknown as { storageAttributesSize: number }).storageAttributesSize

const demand = (code: () => TigaElement): Promise<RenderTest> =>
  renderTest(code, { frameloop: "demand" })

const Particles = (): TigaElement => {
  const value = useStorage(N)
  useCompute(() => add(value, 1 / 64), { phase: "fixed" })
  return (
    <mesh>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={vec3(value.element(uint(3)), 0, 0)} />
    </mesh>
  )
}
/** Red after 32 fixed steps. */
const run = async (): Promise<number> => {
  const t = await renderTest(() => <Particles />)
  // The first frame has no delta, so no step.
  t.advance(33)
  await t.render()
  const red = t.pixel(0.5, 0.5)[0]
  await t.dispose()
  return red
}

const Vectors = (): TigaElement => {
  const buffer = useStorage(1000, "vec3")
  useCompute(() =>
    Fn(() => {
      buffer.element(instanceIndex).assign(vec3(1, 2, 3))
    })().compute(1000),
  )
  return none
}

const Seed = (): TigaElement => {
  const buffer = useStorage(N)
  useCompute(() => add(buffer, 1), { once: true, name: "seed" })
  return none
}

describe("useCompute", () => {
  it("runs every frame, and once before them", slow, async () => {
    let buffer: Floats | undefined
    const Sum = (): TigaElement => {
      buffer = useStorage(N)
      useCompute(() => add(buffer!, 100), { once: true })
      useCompute(() => add(buffer!, 1))
      return none
    }
    const t = await renderTest(() => <Sum />)
    t.advance(3)
    expect(await first(t, buffer)).toBe(103)
    await t.dispose()
  })

  it("draws what fixed steps computed, the same each run", slow, async () => {
    const red = await run()
    expect(red / 255).toBeCloseTo(0.5, 2)
    expect(await run()).toBe(red)
  })

  it("frees its buffers and pipelines when it unmounts", slow, async () => {
    const [on, setOn] = createSignal(true)
    const t = await renderTest(() => (
      <Show when={on()}>
        <Vectors />
      </Show>
    ))
    t.advance(2)
    expect(storageBytes(t)).toBeGreaterThanOrEqual(12_000)
    const { programs } = t.gpu()
    setOn(false)
    flush()
    await Promise.resolve()
    expect(storageBytes(t)).toBe(0)
    expect(t.gpu().programs).toBe(programs - 1)
    await t.dispose()
  })

  it("keeps a held element's data while it is out of the scene", slow, async () => {
    const [on, setOn] = createSignal(true)
    let buffer: Floats | undefined
    const Holder = (): TigaElement => {
      buffer = useStorage(new Float32Array(N).fill(7))
      useCompute(() => add(buffer!, 1), { once: true })
      const held = (<group />) as TigaElement
      return (<Show when={on()}>{held}</Show>) as TigaElement
    }
    const t = await renderTest(() => <Holder />)
    t.advance()
    for (const next of [false, true]) {
      setOn(next)
      flush()
      await Promise.resolve()
      t.advance()
    }
    expect(await first(t, buffer)).toBe(8)
    await t.dispose()
  })

  it("keeps a demand canvas awake while it runs, and lets it rest while paused", slow, async () => {
    const [playing, setPlaying] = createSignal(true)
    let buffer: Floats | undefined
    const Sum = (): TigaElement => {
      buffer = useStorage(N)
      useCompute(() => add(buffer!, 1), { running: playing })
      return none
    }
    const t = await demand(() => <Sum />)
    expect(t.advance(10)).toBe(10)
    setPlaying(false)
    flush()
    expect(t.advance(10)).toBeLessThanOrEqual(1)
    const sum = await first(t, buffer)
    setPlaying(true)
    flush()
    expect(t.advance(10)).toBe(10)
    expect(await first(t, buffer)).toBe(sum + 10)
    await t.dispose()
  })

  it("rests after once, and names it in a trace", slow, async () => {
    const [on, setOn] = createSignal(false)
    const t = await demand(() => (
      <Show when={on()}>
        <Seed />
      </Show>
    ))
    while (t.advance() > 0);
    const reasons: string[] = []
    t.loop.trace((r) => reasons.push(...r.requests.map((q) => describeReason(q.reason))))
    setOn(true)
    flush()
    expect(t.advance(10)).toBe(1)
    expect(reasons).toContain("invalidate() for seed (useCompute() in <Seed>)")
    await t.dispose()
  })

  it("seeds what mounts during a frame before that frame draws", slow, async () => {
    const [on, setOn] = createSignal(false)
    let buffer: Floats | undefined
    const Late = (): TigaElement => {
      buffer = useStorage(N)
      useCompute(() => add(buffer!, 1), { once: true })
      return none
    }
    const Parent = (): TigaElement => {
      useFrame(() => void setOn(true))
      return (
        <Show when={on()}>
          <Late />
        </Show>
      )
    }
    const t = await renderTest(() => <Parent />)
    t.advance(1)
    expect(await first(t, buffer)).toBe(1)
    t.advance(3)
    expect(await first(t, buffer)).toBe(1)
    await t.dispose()
  })

  it(
    "follows useUniform() without a new pipeline, and compiles again for a signal",
    slow,
    async () => {
      const [amount, setAmount] = createSignal(1)
      const [scale, setScale] = createSignal(1)
      let buffer: Floats | undefined
      const Sum = (): TigaElement => {
        buffer = useStorage(N)
        const by = useUniform(amount)
        useCompute(() => {
          const factor = scale()
          return Fn(() => {
            buffer!.element(instanceIndex).assign(by.mul(factor))
          })().compute(N)
        })
        return none
      }
      const t = await renderTest(() => <Sum />)
      t.advance()
      const { programs } = t.gpu()
      setAmount(5)
      flush()
      t.advance()
      expect(await first(t, buffer)).toBe(5)
      setScale(2)
      flush()
      await Promise.resolve()
      t.advance()
      expect(await first(t, buffer)).toBe(10)
      // The old pipeline is gone.
      expect(t.gpu().programs).toBe(programs)
      await t.dispose()
    },
  )
})

/** Mount under a loop whose renderer is `renderer()`, as <Canvas> does. Returns what <Errored> got. */
function mountOn(
  renderer: () => unknown,
  use: () => void,
): { loop: FrameLoop; error: () => string } {
  const loop = createFrameLoop()
  let error = ""
  const Bad = (): TigaElement => {
    use()
    return none
  }
  const scene = new Scene()
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => renderer() as WebGPURenderer | undefined,
    dpr: 1,
  })
  render(
    withTiga(state, () => (
      <Errored
        fallback={(e) => {
          error = String(e())
          return none
        }}
      >
        <Bad />
      </Errored>
    )),
    rootOf(scene),
  )
  flush()
  return { loop, error: () => error }
}

const noCount = (): ComputeNode => Fn(() => {})() as never

const gpu = () => ({ backend: { isWebGPUBackend: true }, compute: vi.fn<() => void>() })

describe("compute errors", () => {
  const webgl = { backend: { isWebGPUBackend: false } }

  it("throws TIGA_E024 on WebGL 2", () => {
    expect(
      mountOn(
        () => webgl,
        () => void useStorage(N),
      ).error(),
    ).toContain("TIGA_E024: useStorage() in <Bad> needs WebGPU")
    expect(
      mountOn(
        () => webgl,
        () => useCompute(() => none as never),
      ).error(),
    ).toContain("TIGA_E024: useCompute() in <Bad>")
  })

  it("throws TIGA_E024 in the first frame when the renderer starts later", () => {
    let renderer: unknown
    const { loop, error } = mountOn(
      () => renderer,
      () => void useStorage(N),
    )
    expect(error()).toBe("")
    renderer = webgl
    expect(() => loop.tick(0, () => {})).toThrow("TIGA_E024")
  })

  it("seeds again on a new renderer, and checks it too", () => {
    const [a, b] = [gpu(), gpu()]
    let renderer: unknown
    const { loop } = mountOn(
      () => renderer,
      () => {
        const buffer = useStorage(N)
        useCompute(() => add(buffer, 1), { once: true })
      },
    )
    // As <Canvas> after a lost device: the children stay, the renderer is another.
    for (const next of [a, a, b, b]) {
      renderer = next
      loop.tick(0, () => {})
    }
    expect(a.compute).toHaveBeenCalledTimes(1)
    expect(b.compute).toHaveBeenCalledTimes(1)
    renderer = webgl
    expect(() => loop.tick(0, () => {})).toThrow("TIGA_E024")
  })

  it("throws TIGA_E025 for a function that returns no compute node", () => {
    expect(
      mountOn(
        () => undefined,
        () => useCompute(noCount),
      ).error(),
    ).toMatch(/TIGA_E025: useCompute\(\) in <Bad> got a \w+, not a compute node/)
    expect(
      mountOn(
        () => undefined,
        () => useCompute(() => undefined as never),
      ).error(),
    ).toContain("got undefined")
  })

  it("throws TIGA_E011 outside a canvas", () => {
    expect(() => useStorage(N)).toThrow("TIGA_E011")
    expect(() => useCompute(() => none as never)).toThrow("TIGA_E011")
  })
})

const Steps = (): TigaElement => {
  const buffer = useStorage(N)
  useCompute(() => add(buffer, 1), { phase: "fixed", name: "step" })
  return none
}

it("is not reported by watchWastedFrames() while it runs", slow, async () => {
  const t = await demand(() => <Steps />)
  const reports: unknown[] = []
  const reasons = new Set<string>()
  watchWastedFrames({ loop: t.loop, scene: t.scene, onReport: (report) => reports.push(report) })
  t.loop.trace((r) => r.requests.forEach((q) => reasons.add(describeReason(q.reason))))
  t.advance(300)
  expect(reports).toEqual([])
  expect(reasons).toContain("compute step")
  await t.dispose()
})

describe("a compute built from a moving signal", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  afterEach(() => warn.mockClear())

  it("is reported once", slow, async () => {
    const [value, setValue] = createSignal(0)
    const Loop = (): TigaElement => {
      const buffer = useStorage(N)
      useCompute(() => add(buffer, value()))
      return none
    }
    const t = await renderTest(() => <Loop />)
    for (let i = 1; i <= 10; i++) {
      setValue(i)
      flush()
      t.advance()
    }
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain("useCompute() in <Loop> got a new TSL node")
    await t.dispose()
  })
})

/** Never called: tsc checks it. */
function typed(): void {
  const vectors: StorageBufferNode<"vec3"> = useStorage(N, "vec3")
  useStorage(new Uint32Array(N), "uint")
  // @ts-expect-error floats for a uint buffer
  useStorage(new Float32Array(N), "uint")
  // @ts-expect-error once takes no phase
  useCompute(() => add(vectors as never, 1), { once: true, phase: "late" })
  // @ts-expect-error a render callback draws the canvas
  useCompute(() => add(vectors as never, 1), { phase: "render" })
}
it("types buffers and options", () => {
  expect(typed).toBeTypeOf("function")
})
