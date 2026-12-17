import { createEffect, createSignal, flush, onCleanup, Show } from "solid-js"
import { BoxGeometry, PerspectiveCamera, Scene, type Mesh } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  observeRoot,
  Plugins,
  render,
  rootOf,
  useThree,
  withTiga,
  type PluginNode,
  type TigaElement,
  type TigaPlugin,
} from "solid-tiga"

declare module "solid-tiga" {
  interface TigaPluginProps {
    spin?: number
    label?: string
  }
}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

/** A plugin that records every hook call, for one prop. */
function recorder(name: string, prop: "spin" | "label") {
  const log: string[] = []
  const nodes: PluginNode[] = []
  const plugin: TigaPlugin = {
    name,
    props: [prop],
    setup(node) {
      nodes.push(node)
      log.push(`setup ${node.tag}`)
      return {
        prop: (key, value) => log.push(`${key}=${String(value)}`),
        object: (next, previous) => log.push(`object ${next === previous ? "same" : "new"}`),
        cleanup: () => log.push(`cleanup ${node.tag}`),
      }
    },
  }
  return { plugin, log, nodes }
}

function mount(code: () => TigaElement) {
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
  unmount = render(withTiga(state, code), root)
  flush()
  return { scene, loop }
}

describe("<Plugins>", () => {
  it("runs setup for each element inside, before its props, and owns its props", () => {
    const spin = recorder("spin", "spin")
    const [speed, setSpeed] = createSignal(1)
    const { scene } = mount(() => (
      <>
        <Plugins use={[spin.plugin]}>
          <mesh name="in" spin={speed()}>
            <boxGeometry />
          </mesh>
        </Plugins>
        <mesh name="out" />
      </>
    ))
    expect(spin.log).toEqual(["setup mesh", "setup boxGeometry", "spin=1"])
    // The plugin's prop never reaches three.
    expect("spin" in (scene.getObjectByName("in") as object)).toBe(false)
    setSpeed(2)
    flush()
    expect(spin.log.at(-1)).toBe("spin=2")
    expect(spin.nodes[0]?.props["spin"]).toBe(2)
  })

  it("passes a literal prop through createElement", () => {
    const label = recorder("label", "label")
    mount(() => (
      <Plugins use={[label.plugin]}>
        <group label="static" />
      </Plugins>
    ))
    expect(label.log).toEqual(["setup group", "label=static"])
  })

  it("adds the plugins of a nested <Plugins> to the outer ones", () => {
    const spin = recorder("spin", "spin")
    const label = recorder("label", "label")
    mount(() => (
      <Plugins use={[spin.plugin]}>
        <group name="a" />
        <Plugins use={[label.plugin, spin.plugin]}>
          <group name="b" label="x" spin={3} />
        </Plugins>
      </Plugins>
    ))
    expect(spin.log).toEqual(["setup group", "setup group", "spin=3"])
    expect(label.log).toEqual(["setup group", "label=x"])
  })

  it("tells the plugin when args rebuild the object", () => {
    const spin = recorder("spin", "spin")
    const [size, setSize] = createSignal(1)
    mount(() => (
      <Plugins use={[spin.plugin]}>
        <mesh>
          <boxGeometry args={[size(), 1, 1]} spin={1} />
        </mesh>
      </Plugins>
    ))
    spin.log.length = 0
    setSize(2)
    flush()
    // The claimed prop is not replayed on the new object; the plugin hears of the swap.
    expect(spin.log).toEqual(["object new"])
    expect(spin.nodes[1]?.object).toBeInstanceOf(BoxGeometry)
  })

  it("cleans up on dispose, and runs setup again for a held node inserted again", async () => {
    const spin = recorder("spin", "spin")
    const [shown, setShown] = createSignal(true)
    function Held(): TigaElement {
      const held = <mesh name="held" spin={5} />
      return <Show when={shown()}>{held}</Show>
    }
    mount(() => (
      <Plugins use={[spin.plugin]}>
        <Held />
      </Plugins>
    ))
    expect(spin.log).toEqual(["setup mesh", "spin=5"])
    setShown(false)
    flush()
    await Promise.resolve()
    expect(spin.log.at(-1)).toBe("cleanup mesh")
    setShown(true)
    flush()
    expect(spin.log).toEqual(["setup mesh", "spin=5", "cleanup mesh", "setup mesh", "spin=5"])
  })

  it("runs setup under the creating component, so useThree() works", () => {
    let seen: Scene | undefined
    const plugin: TigaPlugin = {
      name: "scene",
      setup() {
        seen = useThree().scene
      },
    }
    const { scene } = mount(() => (
      <Plugins use={[plugin]}>
        <group />
      </Plugins>
    ))
    expect(seen).toBe(scene)
  })

  it("lets a plugin ask for a frame after moving the object itself", () => {
    let node: PluginNode | undefined
    const plugin: TigaPlugin = {
      name: "mover",
      setup(n) {
        node = n
      },
    }
    const { loop } = mount(() => (
      <Plugins use={[plugin]}>
        <mesh />
      </Plugins>
    ))
    while (loop.pending > 0) loop.tick(0, () => {})
    if (!node) throw new Error("setup did not run")
    ;(node.object as Mesh).position.x = 3
    node.changed()
    expect(loop.pending).toBe(1)
  })

  it("does nothing for elements when no <Plugins> is mounted", () => {
    const spin = recorder("spin", "spin")
    mount(() => <mesh />)
    expect(spin.log).toEqual([])
  })

  it("names the component and hears every change through change()", () => {
    const log: string[] = []
    const components: (string | undefined)[] = []
    const plugin: TigaPlugin = {
      name: "watch",
      setup(node) {
        return {
          change: (change, prop) => {
            components.push(node.component)
            log.push(prop === undefined ? `${node.tag} ${change}` : `${node.tag} ${change} ${prop}`)
          },
        }
      },
    }
    const [x, setX] = createSignal(0)
    const [shown, setShown] = createSignal(true)
    function Ball(): TigaElement {
      return <mesh position-x={x()} />
    }
    mount(() => (
      <Plugins use={[plugin]}>
        <Show when={shown()}>
          <Ball />
        </Show>
      </Plugins>
    ))
    // A reactive prop is first set before the element is inserted.
    expect(log).toEqual(["mesh prop position-x", "mesh insert"])
    setX(1)
    flush()
    expect(log.at(-1)).toBe("mesh prop position-x")
    setShown(false)
    flush()
    expect(log.at(-1)).toBe("mesh remove")
    expect(new Set(components)).toEqual(new Set(["<Ball>"]))
  })

  it("does not hear its own node.changed() from the change hook", () => {
    let heard = 0
    const plugin: TigaPlugin = {
      name: "echo",
      setup: (node) => ({
        change: () => {
          heard++
          node.changed()
        },
      }),
    }
    const [x, setX] = createSignal(0)
    mount(() => (
      <Plugins use={[plugin]}>
        <mesh position-x={x()} />
      </Plugins>
    ))
    heard = 0
    setX(1)
    flush()
    expect(heard).toBe(1)
  })

  it("ends what setup made with the element, so re-inserting a held node piles up nothing", async () => {
    let live = 0
    let runs = 0
    const [name, setName] = createSignal("a")
    const plugin: TigaPlugin = {
      name: "effects",
      setup() {
        live++
        onCleanup(() => live--)
        createEffect(
          () => name(),
          () => {
            runs++
          },
        )
      },
    }
    const [shown, setShown] = createSignal(true)
    function Held(): TigaElement {
      const held = <mesh />
      return <Show when={shown()}>{held}</Show>
    }
    mount(() => (
      <Plugins use={[plugin]}>
        <Held />
      </Plugins>
    ))
    for (let cycle = 0; cycle < 3; cycle++) {
      setShown(false)
      flush()
      await Promise.resolve()
      setShown(true)
      flush()
    }
    expect(live).toBe(1)
    runs = 0
    setName("b")
    flush()
    // One setup is alive, so one effect hears the prop.
    expect(runs).toBe(1)
  })

  it("ends setup with the element when it is revived after its component was disposed", async () => {
    const log: string[] = []
    let scene: Scene | undefined
    const plugin: TigaPlugin = {
      name: "late",
      setup() {
        scene = useThree().scene
        log.push("setup")
        onCleanup(() => log.push("ended"))
      },
    }
    let held: TigaElement | undefined
    const [maker, setMaker] = createSignal(true)
    const [placed, setPlaced] = createSignal(false)
    function Maker(): TigaElement {
      held = <mesh name="held" />
      return null as unknown as TigaElement
    }
    const mounted = mount(() => (
      <Plugins use={[plugin]}>
        <Show when={maker()}>
          <Maker />
        </Show>
        <Show when={placed()}>{held}</Show>
      </Plugins>
    ))
    setPlaced(true)
    flush()
    setPlaced(false)
    flush()
    await Promise.resolve()
    setMaker(false)
    flush()
    log.length = 0
    scene = undefined
    // Inserted again after <Maker> is gone: setup runs under its disposed owner.
    setPlaced(true)
    flush()
    expect(log).toEqual(["setup"])
    expect(scene).toBe(mounted.scene)
    setPlaced(false)
    flush()
    await Promise.resolve()
    // Nothing else would end it: <Maker>'s cleanup already ran.
    expect(log).toEqual(["setup", "ended"])
  })
})
