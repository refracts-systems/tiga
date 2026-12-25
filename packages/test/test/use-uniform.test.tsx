import { createMemo, createSignal, Errored, flush, Loading } from "solid-js"
import { describeReason, T, TigaError, useFrame, type TigaElement } from "solid-tiga"
import { useUniform, type UniformType } from "solid-tiga/tsl"
import { Color, Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "three"
import { Fn, uniform, vec3 } from "three/tsl"
import { MeshBasicNodeMaterial, type Node } from "three/webgpu"
import { describe, expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

/** A box in the colour a component's uniforms make. */
function Box(props: { node: () => Node<"vec3"> | Node<"color"> }): TigaElement {
  // Built once: the body of a component does not run again.
  const node = props.node()
  return (
    <mesh>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={node} />
    </mesh>
  )
}

/** Mount `node` and draw until the demand loop rests. */
async function mount(node: () => Node<"vec3"> | Node<"color">): Promise<RenderTest> {
  const t = await renderTest(() => <Box node={node} />, { frameloop: "demand" })
  await t.render()
  while (t.advance() > 0);
  return t
}

/** The node useUniform() makes, without drawing it. */
async function made<N>(use: () => N): Promise<{ node: N; t: RenderTest }> {
  let node: N | undefined
  const Probe = (): TigaElement => {
    node = use()
    return null as unknown as TigaElement
  }
  const t = await renderTest(() => <Probe />, { frameloop: "demand" })
  while (t.advance() > 0);
  return { node: node as N, t }
}

/** The TSL type and the value's class of what useUniform() makes. */
async function types(use: () => unknown): Promise<unknown> {
  const { node, t } = await made(use)
  await t.dispose()
  const { nodeType, value } = node as { nodeType: string; value: unknown }
  return [nodeType, (value as object).constructor.name]
}

function Bad(props: { use: () => unknown }): TigaElement {
  props.use()
  return null as unknown as TigaElement
}

/** The message of the TigaError a component throws for `use`. */
async function thrown(use: () => unknown): Promise<string> {
  let message = "nothing"
  const t = await renderTest(() => (
    <Errored
      fallback={(error) => {
        const cause = error() as Error
        message = cause instanceof TigaError ? cause.message : String(cause)
        return null as unknown as TigaElement
      }}
    >
      <Bad use={use} />
    </Errored>
  ))
  await t.dispose()
  return message
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

/** Never called: tsc checks it. */
function wrong(): void {
  // @ts-expect-error a string is not a vector
  useUniform(() => "red", "vec3")
  // @ts-expect-error three numbers for a vec2
  useUniform(() => [1, 2, 3] as const, "vec2")
  // @ts-expect-error a uniform is not a plain object
  useUniform(() => ({ r: 1 }))
}

const slow = { timeout: 60_000 }

describe("useUniform", () => {
  it("draws a signal's new value without compiling again", slow, async () => {
    const [heat, setHeat] = createSignal(0)
    // Inside Fn(), which three runs only when it compiles.
    const t = await mount(() => {
      const node = useUniform(heat)
      return Fn(() => vec3(node, 0, 0))()
    })
    expect(t.pixel(0.5, 0.5)).toEqual([0, 0, 0, 255])
    const { programs } = t.gpu()

    for (let i = 1; i <= 100; i++) {
      setHeat(i / 100)
      flush()
      expect(t.advance(3)).toBe(1)
    }
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([255, 0, 0, 255])
    expect(t.gpu().programs).toBe(programs)
    await t.dispose()
  })

  it("draws a color given as a prop would take it", slow, async () => {
    const [tint, setTint] = createSignal<string>("red")
    const t = await mount(() => useUniform(tint))
    expect(t.pixel(0.5, 0.5)).toEqual([255, 0, 0, 255])
    setTint("#0000ff")
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 0, 255, 255])
    await t.dispose()
  })

  it("asks for a frame by name, and only when the value changed", async () => {
    const [at, setAt] = createSignal<readonly [number, number, number]>([1, 2, 3])
    const { node, t } = await made(() => useUniform(at, { name: "target" }))
    const reasons: string[] = []
    t.loop.trace((record) => reasons.push(...record.requests.map((r) => describeReason(r.reason))))

    setAt([1, 2, 3])
    flush()
    expect(t.advance()).toBe(0)

    setAt([4, 5, 6])
    flush()
    expect(t.advance()).toBe(1)
    expect(node.value.toArray()).toEqual([4, 5, 6])
    expect(reasons).toEqual(["invalidate() for uniform target in <Probe>"])
    await t.dispose()
  })

  it("has a useFrame write before the same frame draws", async () => {
    const [heat, setHeat] = createSignal(0)
    const seen: number[] = []
    let go = false
    const { t } = await made(() => {
      const node = useUniform(heat)
      useFrame(() => void (go && setHeat((value) => value + 1)), { autoInvalidate: false })
      useFrame(() => void seen.push(node.value), { phase: "late", autoInvalidate: false })
      return node
    })
    seen.length = 0
    go = true
    t.loop.invalidate()
    t.advance(1)
    t.advance(1)
    expect(seen).toEqual([1, 2])
    await t.dispose()
  })

  it("takes the type from the first value, or as given", async () => {
    expect(await types(() => useUniform(() => 1))).toEqual(["float", "Number"])
    expect(await types(() => useUniform(() => true))).toEqual(["bool", "Boolean"])
    expect(await types(() => useUniform(() => "red"))).toEqual(["color", "Color"])
    expect(await types(() => useUniform(() => [1, 2] as const))).toEqual(["vec2", "Vector2"])
    expect(await types(() => useUniform(() => new Matrix4()))).toEqual(["mat4", "Matrix4"])
    expect(await types(() => useUniform(() => 0xff0000, "color"))).toEqual(["color", "Color"])
    expect(await types(() => useUniform(() => 2, "vec3"))).toEqual(["vec3", "Vector3"])
    expect(await types(() => useUniform(() => undefined, "int"))).toEqual(["int", "Number"])
  })

  // Every type, so that none is only declared.
  const values: { [T in UniformType]: [unknown, unknown] } = {
    float: [0.5, 1.5],
    int: [1, 2],
    uint: [1, 2],
    bool: [false, true],
    color: ["red", 0x0000ff],
    vec2: [[1, 2], new Vector2(3, 4)],
    ivec2: [
      [1, 2],
      [3, 4],
    ],
    uvec2: [
      [1, 2],
      [3, 4],
    ],
    vec3: [[1, 2, 3], 4],
    ivec3: [
      [1, 2, 3],
      [4, 5, 6],
    ],
    uvec3: [
      [1, 2, 3],
      [4, 5, 6],
    ],
    vec4: [[1, 2, 3, 4], new Vector4(5, 6, 7, 8)],
    ivec4: [
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ],
    uvec4: [
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ],
    mat3: [new Matrix3(), new Matrix3().makeScale(2, 3)],
    mat4: [new Matrix4(), new Matrix4().makeScale(2, 3, 4)],
  }
  it.each(Object.entries(values))("follows a %s", async (type, [first, second]) => {
    const [value, setValue] = createSignal<unknown>(first, { equals: false })
    const { node, t } = await made(() => useUniform(value as () => number, type as "float"))
    expect((node as unknown as { nodeType: string }).nodeType).toBe(type)
    const print = (): string => JSON.stringify(node.value)
    const before = print()

    setValue(() => second)
    flush()
    expect(print()).not.toBe(before)
    expect(t.advance(3)).toBe(1)

    setValue(() => second)
    flush()
    expect(t.advance(3)).toBe(0)
    await t.dispose()
  })

  it("copies a vector, so the source's own never changes", async () => {
    const first = new Vector3(1, 1, 1)
    const [at, setAt] = createSignal(first)
    const { node, t } = await made(() => useUniform(at))
    setAt(new Vector3(2, 2, 2))
    flush()
    expect(node.value.toArray()).toEqual([2, 2, 2])
    expect(first.toArray()).toEqual([1, 1, 1])
    await t.dispose()
  })

  it("keeps the last value for undefined", async () => {
    const [heat, setHeat] = createSignal<number | undefined>(0.5)
    const { node, t } = await made(() => useUniform(heat))
    setHeat(undefined)
    flush()
    expect(node.value).toBe(0.5)
    expect(t.advance()).toBe(0)
    await t.dispose()
  })

  it("throws TIGA_E008 for a value it can't hold", async () => {
    expect(await thrown(() => useUniform(() => "rde", { name: "tint" }))).toContain(
      'TIGA_E008: uniform tint in <Bad> = "rde" is not a value',
    )
    expect(await thrown(() => useUniform(() => Number.NaN))).toContain("TIGA_E008")
  })

  it("throws TIGA_E023 for a value of another type", async () => {
    expect(await thrown(() => useUniform(() => undefined as unknown as number))).toContain(
      "TIGA_E023: uniform in <Bad> = undefined",
    )
    expect(await thrown(() => useUniform(() => [1, 2] as never, "vec3"))).toContain(
      "TIGA_E023: uniform in <Bad> (vec3) = [1,2]",
    )
    expect(await thrown(() => useUniform(() => [1, 2, 3] as never, "vec2"))).toContain("TIGA_E023")
    expect(await thrown(() => useUniform(() => new Color() as never, "vec3"))).toContain(
      "TIGA_E023",
    )
    expect(await thrown(() => useUniform(() => 1 as never, "mat4"))).toContain("TIGA_E023")
    expect(await thrown(() => useUniform(() => "red" as never, "float"))).toContain("TIGA_E023")
  })

  it.each([
    ["an unknown color", "red", "rde", 'TIGA_E008: uniform in <Bad> = "rde"'],
    ["a longer array", [1, 2], [1, 2, 3], "TIGA_E023: uniform in <Bad> (vec2) = [1,2,3]"],
    ["another type", 1, "red", 'TIGA_E023: uniform in <Bad> (float) = "red"'],
  ])("sends %s later on to <Errored>", async (_, first, later, expected) => {
    const [value, setValue] = createSignal<unknown>(first)
    let message = "nothing"
    const t = await renderTest(() => (
      <Errored
        fallback={(error) => {
          message = String(error())
          return null as unknown as TigaElement
        }}
      >
        <Bad use={() => useUniform(value as () => number)} />
      </Errored>
    ))
    expect(message).toBe("nothing")
    setValue(() => later)
    flush()
    expect(message).toContain(expected)
    await t.dispose()
  })

  it("sends an error from the source later on to <Errored>, as a prop does", async () => {
    const [ok, setOk] = createSignal(true)
    let message = "nothing"
    const source = (): number => {
      if (ok()) return 1
      throw new Error("source failed")
    }
    const t = await renderTest(() => (
      <Errored
        fallback={(error) => {
          message = String(error())
          return null as unknown as TigaElement
        }}
      >
        <Bad use={() => useUniform(source)} />
      </Errored>
    ))
    setOk(false)
    flush()
    expect(message).toContain("source failed")
    await t.dispose()
  })

  it("throws TIGA_E011 outside a canvas", () => {
    expect(() => useUniform(() => 1)).toThrow("TIGA_E011")
  })

  it("waits for an async value under <Loading>, then keeps the last one", async () => {
    let answer: ((value: number) => void) | undefined
    const [id, setId] = createSignal(1)
    let node: { value: number } | undefined
    const Loaded = (): TigaElement => {
      const heat = createMemo(() => {
        id()
        return new Promise<number>((done) => (answer = done))
      })
      const Inner = (): TigaElement => {
        node = useUniform(heat)
        return (<group name="ready" />) as TigaElement
      }
      return (
        <Loading fallback={<group name="waiting" />}>
          <Inner />
        </Loading>
      )
    }
    const t = await renderTest(() => <Loaded />)
    expect(t.snapshot()).toContain("waiting")
    answer?.(0.25)
    await settle()
    expect(t.snapshot()).toContain("ready")
    expect(node?.value).toBe(0.25)

    setId(2)
    await settle()
    expect(node?.value).toBe(0.25)
    answer?.(0.75)
    await settle()
    expect(node?.value).toBe(0.75)
    await t.dispose()
  })

  it("stops following when its component goes", async () => {
    const [heat, setHeat] = createSignal(0)
    const { node, t } = await made(() => useUniform(heat))
    await t.dispose()
    setHeat(1)
    flush()
    expect(node.value).toBe(0)
  })

  it("refuses a value of the wrong type in TypeScript", () => {
    expect(wrong).toBeTypeOf("function")
  })

  it("is a plain uniform node", async () => {
    const { node, t } = await made(() => useUniform(() => 1))
    expect(node.constructor).toBe(uniform(1).constructor)
    await t.dispose()
  })
})
