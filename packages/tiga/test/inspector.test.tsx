import { createContext, createSignal, flush, Show } from "solid-js"
import {
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
} from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createInspector,
  createPortal,
  createTigaState,
  observeRoot,
  Plugins,
  render,
  rootOf,
  withTiga,
  type Inspector,
  type InspectorNode,
  type PluginNode,
  type TigaElement,
  type TigaPlugin,
} from "solid-tiga"

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

function mount(inspector: Inspector, code: () => TigaElement) {
  const scene = new Scene()
  const loop = createFrameLoop({ mode: "demand" })
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
    dpr: 1,
  })
  const root = rootOf(scene)
  observeRoot(root, () => loop.invalidate())
  unmount = render(
    withTiga(state, () => <Plugins use={[inspector.plugin]}>{code()}</Plugins>),
    root,
  )
  flush()
  return { scene }
}

/** The first node in the tree that matches. */
function findNode(
  node: InspectorNode | undefined,
  match: (node: InspectorNode) => boolean,
): InspectorNode | undefined {
  if (!node) return undefined
  if (match(node)) return node
  for (const child of node.children) {
    const found = findNode(child, match)
    if (found) return found
  }
  return undefined
}

const Theme = createContext("dark")
function Lights() {
  return (
    <Theme value="light">
      <ambientLight name="ambient" />
    </Theme>
  )
}

/** Children passed through <Plugins> still belong to the component that wrote them. */
function Wrapped() {
  return (
    <Plugins use={[]}>
      <ambientLight name="wrapped" />
    </Plugins>
  )
}

const named = (name: string) => (node: InspectorNode) => node.name === name
// Named, so the inspector shows it as { fn: "select" }.
function select() {}
const microtask = () => new Promise<void>((resolve) => queueMicrotask(resolve))

function Box(props: { name: string; color?: string }) {
  return (
    <mesh name={props.name} position={[1, 2, 3]}>
      <boxGeometry args={[1, 2, 3]} />
      <meshBasicMaterial color={props.color ?? "red"} />
    </mesh>
  )
}

describe("createInspector", () => {
  it("walks the scene and names the element, component and parts of each object", () => {
    const inspector = createInspector()
    mount(inspector, () => <Box name="box" />)
    const tree = inspector.tree()
    expect(tree?.type).toBe("Scene")
    // The scene is the root the renderer made, not an element.
    expect(tree?.element).toBeUndefined()
    const box = findNode(tree, named("box"))
    expect(box).toMatchObject({
      kind: "object",
      type: "Mesh",
      visible: true,
      element: { tag: "mesh", component: "<Box>" },
    })
    expect(box?.children.map((child) => [child.attach, child.kind, child.type])).toEqual([
      ["geometry", "geometry", "BoxGeometry"],
      ["material", "material", "MeshBasicMaterial"],
    ])
    expect(box?.children[0]?.element?.tag).toBe("boxGeometry")
  })

  it("names the component, not a context provider between them", () => {
    const inspector = createInspector()
    mount(inspector, () => <Lights />)
    expect(findNode(inspector.tree(), named("ambient"))?.element?.component).toBe("<Lights>")
  })

  it("names the component that wrote an element passed through <Plugins>", () => {
    const inspector = createInspector()
    mount(inspector, () => <Wrapped />)
    expect(findNode(inspector.tree(), named("wrapped"))?.element?.component).toBe("<Wrapped>")
  })

  it("lists objects no element built, without an element", () => {
    const inspector = createInspector()
    const loaded = new Group()
    loaded.name = "loaded"
    const inside = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    inside.name = "inside"
    loaded.add(inside)
    mount(inspector, () => <primitive object={loaded} />)
    const tree = inspector.tree()
    expect(findNode(tree, named("loaded"))?.element?.tag).toBe("primitive")
    const found = findNode(tree, named("inside"))
    expect(found?.type).toBe("Mesh")
    expect(found?.element).toBeUndefined()
    expect(found?.children.map((child) => child.attach)).toEqual(["geometry", "material"])
  })

  it("gives props as JSON and reads values when asked", () => {
    const inspector = createInspector()
    const { scene } = mount(inspector, () => (
      <mesh name="box" position={[1, 2, 3]} rotation-y={0.5} scale={2} onClick={select}>
        <boxGeometry args={[1, 2, 3]} />
        <meshStandardMaterial color="#ff0000" roughness={0.25} />
      </mesh>
    ))
    const box = findNode(inspector.tree(), named("box"))
    const detail = inspector.inspect(box?.id ?? -1)
    expect(detail?.props).toEqual({
      name: "box",
      position: [1, 2, 3],
      "rotation-y": 0.5,
      scale: 2,
      onClick: { fn: "select" },
    })
    expect(detail?.values["position"]).toEqual([1, 2, 3])
    expect(detail?.values["scale"]).toEqual([2, 2, 2])
    expect(detail?.path).toEqual([inspector.tree()?.id])

    // useFrame moves objects without a prop: inspect() reads what three holds now.
    scene.getObjectByName("box")?.position.set(4, 5, 6)
    expect(inspector.inspect(box?.id ?? -1)?.values["worldPosition"]).toEqual([4, 5, 6])

    const [geometry, material] = box?.children ?? []
    const shape = inspector.inspect(geometry?.id ?? -1)
    expect(shape?.attach).toBe("geometry")
    expect(shape?.props).toEqual({ args: [1, 2, 3] })
    expect(shape?.values).toMatchObject({ vertices: 24, triangles: 12, indexed: true })
    expect(shape?.values["parameters"]).toMatchObject({ width: 1, height: 2, depth: 3 })
    expect(inspector.inspect(material?.id ?? -1)?.values).toMatchObject({
      color: "#ff0000",
      roughness: 0.25,
    })
    // All of it survives JSON, for a devtools panel or an MCP server.
    expect(JSON.parse(JSON.stringify(detail))).toEqual(detail)
  })

  it("names a texture by its class: its `type` is a number", () => {
    const inspector = createInspector()
    mount(inspector, () => (
      <mesh>
        <meshBasicMaterial map={new DataTexture()} />
      </mesh>
    ))
    const texture = findNode(inspector.tree(), (node) => node.kind === "texture")
    expect(texture?.type).toBe("DataTexture")
    const material = findNode(inspector.tree(), (node) => node.kind === "material")
    expect(inspector.inspect(material?.id ?? -1)?.props["map"]).toEqual({
      ref: texture?.id,
      type: "DataTexture",
    })
  })

  it("refers to three objects in props by id", () => {
    const inspector = createInspector()
    const geometry = new BoxGeometry()
    mount(inspector, () => <mesh name="box" geometry={geometry} />)
    const box = findNode(inspector.tree(), named("box"))
    const ref = inspector.inspect(box?.id ?? -1)?.props["geometry"]
    expect(ref).toEqual({ ref: box?.children[0]?.id, type: "BoxGeometry" })
    expect(inspector.objectOf(box?.children[0]?.id ?? -1)).toBe(geometry)
  })

  it("keeps an element's id when args rebuild its object", () => {
    const inspector = createInspector()
    const [size, setSize] = createSignal(1)
    const { scene } = mount(inspector, () => (
      <mesh name="box">
        <boxGeometry args={[size(), 1, 1]} />
      </mesh>
    ))
    const mesh = scene.getObjectByName("box") as Mesh
    const before = mesh.geometry
    const id = findNode(inspector.tree(), named("box"))?.children[0]?.id
    setSize(2)
    flush()
    expect(mesh.geometry).not.toBe(before)
    const after = findNode(inspector.tree(), named("box"))?.children[0]
    expect(after?.id).toBe(id)
    expect(after?.element?.tag).toBe("boxGeometry")
  })

  it("says when elements come, go or change, once per batch", async () => {
    const inspector = createInspector()
    const [shown, setShown] = createSignal(true)
    const [color, setColor] = createSignal("red")
    mount(inspector, () => (
      <Show when={shown()}>
        <Box name="box" color={color()} />
      </Show>
    ))
    let calls = 0
    const stop = inspector.subscribe(() => calls++)
    setColor("blue")
    flush()
    await microtask()
    expect(calls).toBe(1)
    setShown(false)
    flush()
    await microtask()
    expect(calls).toBe(2)
    expect(findNode(inspector.tree(), named("box"))).toBeUndefined()
    setShown(true)
    flush()
    await microtask()
    expect(calls).toBe(3)
    stop()
    setColor("green")
    flush()
    await microtask()
    expect(calls).toBe(3)
  })

  it("lists a held element once after it is inserted again", () => {
    const inspector = createInspector()
    const [first, setFirst] = createSignal(true)
    mount(inspector, () => {
      const held = <mesh name="held" />
      return (
        <>
          <group name="a">{first() ? held : null}</group>
          <group name="b">{first() ? null : held}</group>
        </>
      )
    })
    setFirst(false)
    flush()
    const tree = inspector.tree()
    const count = (node: InspectorNode | undefined): number =>
      node ? (node.name === "held" ? 1 : 0) + node.children.reduce((n, c) => n + count(c), 0) : 0
    expect(count(tree)).toBe(1)
    expect(findNode(findNode(tree, named("b")), named("held"))?.element?.tag).toBe("mesh")
  })

  it("lists a shared geometry under each mesh, with one id", () => {
    const inspector = createInspector()
    const geometry = new BoxGeometry()
    mount(inspector, () => (
      <>
        <mesh name="one" geometry={geometry} />
        <mesh name="two" geometry={geometry} />
      </>
    ))
    const tree = inspector.tree()
    const one = findNode(tree, named("one"))?.children[0]
    const two = findNode(tree, named("two"))?.children[0]
    expect(one?.type).toBe("BoxGeometry")
    expect(two?.id).toBe(one?.id)
  })

  it("lists an element again after it was disposed and inserted again", async () => {
    const inspector = createInspector()
    const [shown, setShown] = createSignal(true)
    mount(inspector, () => {
      const held = <mesh name="held" />
      return <group name="a">{shown() ? held : null}</group>
    })
    setShown(false)
    flush()
    // Disposal runs a microtask after removal; inserting again runs setup anew.
    await microtask()
    await microtask()
    setShown(true)
    flush()
    const found = findNode(inspector.tree(), named("held"))
    expect(found?.element?.tag).toBe("mesh")
  })

  it("follows a portal to where its children are drawn", async () => {
    const inspector = createInspector()
    const target = new Group()
    target.name = "target"
    mount(inspector, () => (
      <>
        <primitive object={target} />
        {createPortal(
          () => (
            <mesh name="portaled" />
          ),
          target,
        )}
      </>
    ))
    // createPortal mounts in a microtask.
    await microtask()
    flush()
    const found = findNode(findNode(inspector.tree(), named("target")), named("portaled"))
    expect(found?.element?.tag).toBe("mesh")
  })

  it("works beside another plugin in nested <Plugins>", () => {
    const inspector = createInspector()
    const seen: PluginNode[] = []
    const other: TigaPlugin = {
      name: "other",
      setup: (node) => {
        seen.push(node)
      },
    }
    mount(inspector, () => (
      <Plugins use={[other]}>
        <mesh name="both" />
      </Plugins>
    ))
    expect(seen.map((node) => node.tag)).toEqual(["mesh"])
    expect(findNode(inspector.tree(), named("both"))?.element?.tag).toBe("mesh")
  })

  it("needs a root outside a <Canvas>", () => {
    const inspector = createInspector()
    const scene = new Scene()
    unmount = render(
      () => (
        <Plugins use={[inspector.plugin]}>
          <mesh name="free" />
        </Plugins>
      ),
      rootOf(scene),
    )
    flush()
    expect(inspector.tree()).toBeUndefined()
    expect(findNode(inspector.tree(scene), named("free"))?.element?.tag).toBe("mesh")
  })
})
