import { createSignal, flush, For, Loading, Show } from "solid-js"
import {
  createInspector,
  createPortal,
  describeReason,
  Plugins,
  T,
  useThree,
  type Inspector,
  type InspectorNode,
  type TigaPlugin,
  type TigaElement,
} from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import {
  BoxGeometry,
  DataTexture,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Material,
  type Scene,
  type Texture,
} from "three"
import {
  color,
  densityFogFactor,
  Fn,
  fog,
  instanceIndex,
  materialColor,
  materialReference,
  mix,
  mx_noise_float,
  positionLocal,
  vec3,
} from "three/tsl"
import {
  MeshBasicNodeMaterial,
  NodeMaterialInstance,
  type Node,
  type UniformNode,
} from "three/webgpu"
import { afterEach, describe, expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

const slow = { timeout: 60_000 }
const none = null as unknown as TigaElement

const mounted: RenderTest[] = []
afterEach(async () => {
  for (const t of mounted.splice(0)) await t.dispose()
})

/** Mount `code` under an inspector on a demand canvas, and draw until it rests. */
async function mount(
  code: () => TigaElement,
  inspector: Inspector = createInspector(),
): Promise<{ t: RenderTest; inspector: Inspector }> {
  const t = await renderTest(() => <Plugins use={[inspector.plugin]}>{code()}</Plugins>, {
    frameloop: "demand",
  })
  mounted.push(t)
  await t.render()
  rest(t)
  return { t, inspector }
}

/** Draw until the loop rests, and count the frames. */
function rest(t: RenderTest): number {
  let frames = 0
  while (frames < 20 && t.advance() > 0) frames++
  return frames
}

function* every(node: InspectorNode | undefined): Generator<InspectorNode> {
  if (!node) return
  yield node
  for (const child of node.children) yield* every(child)
}

/** The first node with this name. */
function named(node: InspectorNode | undefined, name: string): InspectorNode {
  for (const at of every(node)) if (at.name === name) return at
  throw new Error(`no "${name}" in the tree`)
}

const uniformsOf = (node: InspectorNode | undefined): string[] =>
  (node?.children ?? []).filter((at) => at.kind === "uniform").map((at) => at.name ?? "?")

/** The uniforms listed under the material of the mesh called `name`. */
const under = (node: InspectorNode | undefined, name: string): string[] =>
  uniformsOf(named(node, name).children.find((at) => at.kind === "material"))

type Float = UniformNode<"float">
type Color = Node<"vec3"> | Node<"color">

/** A graph that reads `value` inside Fn(), where a walk of the graph would not find it. */
const red = (value: Float): Node<"vec3"> => Fn(() => vec3(value, 0, 0))()
const level = { now: 0.5 }
const half = (name: string): Float => useUniform(() => level.now, { name })

function Painted(props: { name: string; node: Color; visible?: boolean }): TigaElement {
  return (
    <mesh name={props.name} visible={props.visible ?? true}>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={props.node} />
    </mesh>
  )
}

function Frame(props: { children: TigaElement }): TigaElement {
  return <group>{props.children}</group>
}

function Same(): TigaElement {
  const node = red(half("same"))
  return (
    <mesh name="same">
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={node} />
    </mesh>
  )
}

/** Children of another component. */
function Wrapped(): TigaElement {
  const node = red(half("wrapped"))
  return (
    <Frame>
      <mesh name="wrapped">
        <boxGeometry />
        <T is={MeshBasicNodeMaterial} colorNode={node} />
      </mesh>
    </Frame>
  )
}

/** Made here, used in two other components. */
function Lifted(): TigaElement {
  const wind = half("wind")
  return (
    <>
      <Painted name="grass" node={red(wind)} />
      <Painted name="tree" node={red(wind)} />
    </>
  )
}

/** Two materials, one of which uses the uniform. */
function Two(): TigaElement {
  const node = red(half("glow"))
  return (
    <>
      <Painted name="engine" node={node} />
      <Painted name="hull" node={color("blue")} />
    </>
  )
}

/** A material no element built. */
function Own(): TigaElement {
  const material = new MeshBasicNodeMaterial()
  material.colorNode = red(half("own"))
  return (
    <mesh name="own" material={material}>
      <boxGeometry />
    </mesh>
  )
}

/** three takes nodes on its classic materials too, and turns them into node materials. */
function Classic(): TigaElement {
  const nodes = { colorNode: red(half("classic")) }
  return (
    <>
      <mesh name="classic">
        <boxGeometry />
        <meshBasicMaterial {...nodes} />
      </mesh>
      <mesh name="classic, same graph">
        <boxGeometry />
        <meshBasicMaterial {...nodes} />
      </mesh>
      <mesh name="classic, no graph">
        <boxGeometry />
        <meshBasicMaterial />
      </mesh>
    </>
  )
}

/** One graph on several materials: three compiles it once and shares the shader. */
function Listed(): TigaElement {
  const node = red(half("listed"))
  return (
    <Loading>
      <For each={[1, 2]}>{(index) => <Painted name={`listed ${index}`} node={node} />}</For>
    </Loading>
  )
}

/** Outside Fn(), beside a node that gets a child of its own while three compiles. */
function Reference(): TigaElement {
  const opacity = materialReference("opacity", "float") as unknown as Node<"float">
  return <Painted name="reference" node={vec3(opacity.mul(half("reference")))} />
}

/** Two instances of one node material. */
function Instances(): TigaElement {
  const shared = new MeshBasicNodeMaterial()
  shared.colorNode = red(half("instance"))
  const [a, b] = [new NodeMaterialInstance(shared), new NodeMaterialInstance(shared)]
  return (
    <>
      <mesh name="instance a" material={a as unknown as Material}>
        <boxGeometry />
      </mesh>
      <mesh name="instance b" material={b as unknown as Material}>
        <boxGeometry />
      </mesh>
    </>
  )
}

/** Used by a compute pass, which has no material. */
function Sum(): TigaElement {
  const add = half("for compute")
  const sums = useStorage(4)
  useCompute(
    () =>
      Fn(() => {
        sums.element(instanceIndex).assign(add)
      })().compute(4),
    { once: true },
  )
  return none
}

function Unused(): TigaElement {
  half("unused")
  return none
}

/** In the scene's fog, which three compiles into every material. */
function Fog(): TigaElement {
  const density = half("density")
  const scene = useThree().scene as Scene & { fogNode: unknown }
  scene.fogNode = fog(color("white"), densityFogFactor(density))
  return none
}

/** In no material. */
function Loose(props: { name: string }): TigaElement {
  half(props.name)
  return <group name={`${props.name} group`} />
}

function At(): TigaElement {
  half("level")
  useUniform(() => [1, 2, 3] as const, { name: "at" })
  useUniform(() => "#ff8000", { name: "tint" })
  useUniform(() => new Matrix4().makeTranslation(7, 8, 9), { name: "place" })
  return <group />
}

const microtask = (): Promise<void> => Promise.resolve()

describe("useUniform() in the inspector", () => {
  it("lists a uniform under every material that uses it, and no other", slow, async () => {
    const { inspector } = await mount(() => (
      <>
        <Same />
        <Wrapped />
        <Lifted />
        <Two />
        <Own />
        <Classic />
        <Listed />
        <Reference />
        <Instances />
      </>
    ))
    const tree = inspector.tree()
    const meshes = [...every(tree)].filter((node) => node.type === "Mesh")
    expect(Object.fromEntries(meshes.map(({ name = "?" }) => [name, under(tree, name)]))).toEqual({
      same: ["same"],
      wrapped: ["wrapped"],
      grass: ["wind"],
      tree: ["wind"],
      engine: ["glow"],
      hull: [],
      own: ["own"],
      classic: ["classic"],
      "classic, same graph": ["classic"],
      "classic, no graph": [],
      "listed 1": ["listed"],
      "listed 2": ["listed"],
      reference: ["reference"],
      "instance a": ["instance"],
      "instance b": ["instance"],
    })
    // Every one found its material, so none is left for the scene.
    expect(uniformsOf(tree)).toEqual([])
    const [grass, tree2] = ["grass", "tree"].map((name) => named(named(tree, name), "wind"))
    expect(grass?.id).toBe(tree2?.id)
    expect(grass).toEqual({
      id: grass?.id,
      kind: "uniform",
      type: "float",
      name: "wind",
      uniform: { component: "<Lifted>", follows: "() => level.now" },
      children: [],
    })
    expect(JSON.parse(JSON.stringify(tree))).toEqual(tree)
  })

  it("lists under the scene what no material uses", slow, async () => {
    const { inspector } = await mount(() => (
      <group>
        <Sum />
        <Unused />
        <Same />
      </group>
    ))
    const tree = inspector.tree()
    expect(uniformsOf(tree)).toEqual(["for compute", "unused"])
    const unused = named(tree, "unused")
    expect(inspector.inspect(unused.id)?.path).toEqual([tree?.id])
    // The canvas's own list: a part of the scene has only what its materials use.
    const scene = inspector.objectOf(tree?.id ?? -1) as RenderTest["scene"]
    expect(uniformsOf(inspector.tree(scene.children[0]))).toEqual([])
  })

  it("lists a portal's uniforms in the canvas it is drawn in", slow, async () => {
    const target = new Group()
    const Portal = (): TigaElement => {
      createPortal(
        () => (
          <>
            <Loose name="portaled" />
            <Same />
          </>
        ),
        target,
      )
      return <primitive object={target} />
    }
    const { inspector, t } = await mount(() => <Portal />)
    // createPortal() mounts in a microtask.
    await microtask()
    rest(t)
    expect(uniformsOf(inspector.tree())).toEqual(["portaled"])
    expect(under(inspector.tree(), "same")).toEqual(["same"])
  })

  it("does not list a uniform of the scene's fog under a material", slow, async () => {
    const { inspector } = await mount(() => (
      <>
        <Fog />
        <mesh name="plain">
          <boxGeometry />
          <T is={MeshBasicNodeMaterial} />
        </mesh>
        <mesh name="classic">
          <boxGeometry />
          <meshBasicMaterial />
        </mesh>
      </>
    ))
    const tree = inspector.tree()
    expect([under(tree, "plain"), under(tree, "classic")]).toEqual([[], []])
    expect(uniformsOf(tree)).toEqual(["density"])
  })

  it("moves a uniform under its material when that is first drawn, and says so", slow, async () => {
    const [visible, setVisible] = createSignal(false)
    const Hidden = (): TigaElement => {
      const node = red(half("hidden"))
      return <Painted name="box" visible={visible()} node={node} />
    }
    const { inspector, t } = await mount(() => <Hidden />)
    expect(uniformsOf(inspector.tree())).toEqual(["hidden"])
    expect(under(inspector.tree(), "box")).toEqual([])

    setVisible(true)
    flush()
    await microtask()
    let calls = 0
    inspector.subscribe(() => calls++)
    rest(t)
    await microtask()
    expect(calls).toBe(1)
    expect(uniformsOf(inspector.tree())).toEqual([])
    expect(under(inspector.tree(), "box")).toEqual(["hidden"])
  })

  it("drops a uniform when its material gets another graph", slow, async () => {
    const [on, setOn] = createSignal(true)
    const Swap = (): TigaElement => {
      const [node, other] = [red(half("first")), red(half("second"))]
      return <Painted name="box" node={on() ? node : other} />
    }
    const { inspector, t } = await mount(() => <Swap />)
    expect([under(inspector.tree(), "box"), uniformsOf(inspector.tree())]).toEqual([
      ["first"],
      ["second"],
    ])
    setOn(false)
    flush()
    rest(t)
    expect([under(inspector.tree(), "box"), uniformsOf(inspector.tree())]).toEqual([
      ["second"],
      ["first"],
    ])
  })

  it("keeps canvases apart, and forgets a uniform with its component", slow, async () => {
    const [shown, setShown] = createSignal(true)
    const inspector = createInspector()
    const one = await mount(
      () => (
        <Show when={shown()}>
          <Loose name="one" />
        </Show>
      ),
      inspector,
    )
    const two = await mount(() => <Loose name="two" />, inspector)
    expect(uniformsOf(inspector.tree(one.t.scene))).toEqual(["one"])
    expect(uniformsOf(inspector.tree(two.t.scene))).toEqual(["two"])

    let calls = 0
    const stop = inspector.subscribe(() => calls++)
    setShown(false)
    flush()
    await microtask()
    expect(calls).toBe(1)
    expect(uniformsOf(inspector.tree(one.t.scene))).toEqual([])
    stop()
    setShown(true)
    flush()
    await microtask()
    expect(calls).toBe(1)
    expect(uniformsOf(inspector.tree(one.t.scene))).toEqual(["one"])
  })
})

describe("inspector.preview()", () => {
  it("shows the code a uniform follows, on one line and cut to fit", slow, async () => {
    const [heat] = createSignal(0)
    const Follow = (): TigaElement => {
      // A signal passed as it is has no code of yours to show.
      useUniform(heat, { name: "signal" })
      useUniform(
        () => {
          const [first, second, third] = [heat(), heat() * 2, heat() * 3]
          return Math.max(first, second, third, level.now, level.now * 2)
        },
        { name: "long" },
      )
      return <group />
    }
    const { inspector } = await mount(() => <Follow />)
    const tree = inspector.tree()
    expect(named(tree, "signal").uniform).toEqual({ component: "<Follow>" })
    const { follows = "" } = named(tree, "long").uniform ?? {}
    expect(follows).toMatch(/^\(\) => \{ const \[first, second, third\] = .*…$/)
    expect(follows).toHaveLength(80)
  })

  it("shows a uniform's value until its signal changes", slow, async () => {
    const [heat, setHeat] = createSignal(0)
    const Lava = (): TigaElement => {
      const node = red(useUniform(() => heat(), { name: "heat" }))
      return <Painted name="box" node={node} />
    }
    const { inspector, t } = await mount(() => <Lava />)
    const { id } = named(inspector.tree(), "heat")
    const values = (): unknown[] => {
      const detail = inspector.inspect(id)
      return [detail?.props["value"], detail?.values["value"], t.pixel(0.5, 0.5)[0]]
    }
    expect(values()).toEqual([0, 0, 0])

    const reasons: string[] = []
    const stop = t.loop.trace((record) =>
      reasons.push(...record.requests.map((request) => describeReason(request.reason))),
    )
    expect(inspector.preview(id, "value", 1)).toBe(true)
    expect(rest(t)).toBe(1)
    expect(reasons).toEqual(["invalidate() for inspector"])
    await t.render()
    expect(values()).toEqual([0, 1, 255])

    // The same value again draws nothing.
    inspector.preview(id, "value", 1)
    expect(rest(t)).toBe(0)

    setHeat(0.2)
    flush()
    expect(rest(t)).toBe(1)
    await t.render()
    expect(values()).toEqual([0.2, 0.2, 51])
    stop()
  })

  it("sets a prop of anything in the tree, until its signal changes", slow, async () => {
    const [tint, setTint] = createSignal("red")
    const loaded = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    loaded.name = "loaded"
    const { inspector, t } = await mount(() => (
      <>
        <mesh name="box">
          <boxGeometry />
          <meshBasicMaterial color={tint()} />
        </mesh>
        <primitive object={loaded} />
      </>
    ))
    const material = (name: string): number =>
      named(inspector.tree(), name).children.find((node) => node.kind === "material")?.id ?? -1
    const colors = (): unknown[] => {
      const detail = inspector.inspect(material("box"))
      return [detail?.props["color"], detail?.values["color"]]
    }
    expect(inspector.preview(material("box"), "color", "blue")).toBe(true)
    expect(rest(t)).toBe(1)
    // What the code says, and what three holds.
    expect(colors()).toEqual(["red", "#0000ff"])
    setTint("lime")
    flush()
    expect(rest(t)).toBe(1)
    expect(colors()).toEqual(["lime", "#00ff00"])

    // No element built the inside of a <primitive>: it is drawn all the same.
    inspector.preview(material("loaded"), "color", "yellow")
    expect(rest(t)).toBe(1)
    expect(loaded.material.color.getHexString()).toBe("ffff00")
    const { id } = named(inspector.tree(), "loaded")
    expect(() => inspector.preview(id, "position", "up")).toThrow("TIGA_E008")

    // Nothing to show: Tiga acts on these itself, and three holds no value.
    const box = named(inspector.tree(), "box")
    const geometry = box.children.find((node) => node.kind === "geometry")?.id ?? -1
    expect(inspector.preview(geometry, "args", [2, 2, 2])).toBe(false)
    expect(inspector.preview(box.id, "children", [])).toBe(false)
    expect(inspector.preview(box.id, "onClick", null)).toBe(false)
    expect(rest(t)).toBe(0)
  })

  it("leaves a plugin's own prop to the plugin", slow, async () => {
    const heard: unknown[] = []
    const physics: TigaPlugin = {
      name: "physics",
      props: ["mass"],
      setup: () => ({ prop: (_name, value) => heard.push(value) }),
    }
    const { inspector, t } = await mount(() => (
      <Plugins use={[physics]}>
        <mesh name="box" {...{ mass: 1 }}>
          <boxGeometry />
          <meshBasicMaterial {...{ mass: 1 }} />
        </mesh>
      </Plugins>
    ))
    heard.length = 0
    for (const kind of ["object", "material"]) {
      const node = [...every(named(inspector.tree(), "box"))].find((at) => at.kind === kind)
      const id = node?.id ?? -1
      expect(inspector.inspect(id)?.props["mass"]).toBe(1)
      expect(inspector.preview(id, "mass", 2)).toBe(false)
      expect(inspector.objectOf(id)).not.toHaveProperty("mass")
    }
    expect(heard).toEqual([])
    expect(rest(t)).toBe(0)
  })

  it("asks the canvas that draws it for a frame, and no other", slow, async () => {
    const loaded = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    const inspector = createInspector()
    const one = await mount(
      () => (
        <group name="part">
          <primitive object={loaded} />
        </group>
      ),
      inspector,
    )
    const two = await mount(() => <Loose name="two" />, inspector)
    // Asked through a part of the first canvas, not its scene.
    const part = one.t.scene.getObjectByName("part")
    const material = [...every(inspector.tree(part))].find((node) => node.kind === "material")
    expect(inspector.preview(material?.id ?? -1, "color", "yellow", part)).toBe(true)
    expect([rest(one.t), rest(two.t)]).toEqual([1, 0])
  })

  it("refuses what the uniform can't hold, and keeps drawing what it held", slow, async () => {
    const { inspector, t } = await mount(() => <At />)
    const id = (name: string): number => named(inspector.tree(), name).id
    const value = (name: string): unknown => inspector.inspect(id(name))?.values["value"]

    expect(() => inspector.preview(id("level"), "value", "high")).toThrow(/TIGA_E023.*level/)
    expect(() => inspector.preview(id("level"), "value", Number.NaN)).toThrow("TIGA_E008")
    expect(() => inspector.preview(id("at"), "value", [4, 5])).toThrow("TIGA_E023")
    expect(() => inspector.preview(id("at"), "value", [4, Number.NaN, 6])).toThrow("TIGA_E008")
    expect(() => inspector.preview(id("tint"), "value", "#ff80")).toThrow("TIGA_E008")
    expect([value("level"), value("at"), value("tint")]).toEqual([0.5, [1, 2, 3], "#ff8000"])
    expect(value("place")).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 8, 9, 1])
    expect(rest(t)).toBe(0)

    inspector.preview(id("at"), "value", [4, 5, 6])
    inspector.preview(id("tint"), "value", "blue")
    expect([value("at"), value("tint")]).toEqual([[4, 5, 6], "#0000ff"])
    expect(inspector.preview(id("level"), "name", "x")).toBe(false)
    expect(inspector.preview(-1, "value", 1)).toBe(false)
  })
})

/** One texel per colour, in a row. */
function texels(...colors: [number, number, number][]): DataTexture {
  const data = new Uint8Array(colors.flatMap((rgb) => [...rgb, 255]))
  const texture = new DataTexture(data, colors.length, 1)
  texture.needsUpdate = true
  return texture
}

/** A texture mixed with noise. The uniforms are read inside Fn(), so the graph alone hides them. */
function Surface(props: { mix: number; scale: number; map: Texture }): TigaElement {
  const amount = useUniform(() => props.mix, { name: "mix" })
  const scale = useUniform(() => props.scale, { name: "noise scale" })
  const node = Fn(() => {
    const noise = mx_noise_float(positionLocal.mul(scale)).mul(0.5).add(0.5)
    return mix(materialColor.rgb, vec3(noise), amount)
  })()
  return (
    <mesh name="surface">
      <boxGeometry args={[2, 2, 2]} />
      <T is={MeshBasicNodeMaterial} map={props.map} colorNode={node} />
    </mesh>
  )
}

// docs/roadmap.md, Phase 6: "a Blender-style material (mix, noise, texture)
// edited live in the inspector".
it("Phase 6 exit check: mix, noise scale and texture edited in the inspector", slow, async () => {
  const stripes = texels([255, 0, 0], [0, 0, 255])
  const { inspector, t } = await mount(() => <Surface mix={0} scale={2} map={stripes} />)
  let compiles = 0
  const { debug } = t.renderer as unknown as { debug: { onNodeBuilderCreated: () => void } }
  debug.onNodeBuilderCreated = () => compiles++

  const material = named(inspector.tree(), "surface").children.find(
    (node) => node.kind === "material",
  )
  const id = (match: (node: InspectorNode) => boolean): number =>
    material?.children.find(match)?.id ?? -1
  const amount = id((node) => node.name === "mix")
  const scale = id((node) => node.name === "noise scale")
  const map = id((node) => node.attach === "map")
  const row = async (): Promise<number[][]> => {
    // The edit alone asks for the frame.
    expect(rest(t)).toBe(1)
    await t.render()
    return [0.3, 0.4, 0.6, 0.7].map((x) => t.pixel(x, 0.45).slice(0, 3))
  }
  const [red_, blue, green] = [
    [255, 0, 0],
    [0, 0, 255],
    [0, 255, 0],
  ]

  inspector.preview(amount, "value", 1)
  const coarse = await row()
  // Only noise now: grey, and not the same everywhere.
  for (const [r, g, b] of coarse) expect([g, b]).toEqual([r, r])
  expect(new Set(coarse.map(String)).size).toBeGreaterThan(1)

  inspector.preview(scale, "value", 9)
  expect(await row()).not.toEqual(coarse)

  inspector.preview(amount, "value", 0)
  expect(await row()).toEqual([red_, red_, blue, blue])

  inspector.preview(map, "offset", [0.5, 0])
  expect(await row()).toEqual([blue, blue, blue, blue])

  inspector.preview(material?.id ?? -1, "map", texels([0, 255, 0]))
  expect(await row()).toEqual([green, green, green, green])

  expect(compiles).toBe(0)
})
