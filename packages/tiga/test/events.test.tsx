import { createSignal, flush, Show } from "solid-js"
import { Group, Mesh, MeshBasicMaterial, BoxGeometry, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createEvents,
  render,
  rootOf,
  type ThreeEvent,
  type TigaElement,
  type TigaEvents,
  type TigaPointerInput,
} from "solid-tiga"

// Raycasting needs no GPU, so the event system is tested here in plain Node:
// a 100 x 100 surface, a camera at z = 5 looking at the origin, and boxes.

// An Object3D callback: assigned as a prop, not taken as an event.
const before = (): void => {}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

interface Setup {
  scene: Scene
  events: TigaEvents
  missed: TigaPointerInput[]
  /** How many inputs ran a handler: each asks for a frame. */
  handled: () => number
  /** Send one input at surface pixel (x, y); the centre is (50, 50). */
  send(type: TigaPointerInput["type"], x?: number, y?: number): void
  click(x?: number, y?: number): void
}

function setup(code: () => TigaElement): Setup {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  camera.lookAt(0, 0, 0)
  const missed: TigaPointerInput[] = []
  let handled = 0
  const events = createEvents({
    scene,
    camera: () => camera,
    size: () => ({ width: 100, height: 100 }),
    onPointerMissed: (input) => missed.push(input),
    onHandled: () => handled++,
  })
  unmount = render(code, rootOf(scene))
  const send = (type: TigaPointerInput["type"], x = 50, y = 50): void =>
    events.handle({ type, x, y, pointerId: 1, pointerType: "mouse", buttons: 0 })
  return {
    scene,
    events,
    missed,
    handled: () => handled,
    send,
    click(x = 50, y = 50) {
      send("down", x, y)
      send("up", x, y)
    },
  }
}

describe("pointer events", () => {
  it("asks for a frame after an input that ran a handler, and only then", () => {
    const { click, send, handled, scene } = setup(() => (
      <mesh
        name="box"
        onClick={(event) => {
          // A direct write: no prop sees it.
          event.object.position.y += 1
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    send("move", 1, 1)
    expect(handled()).toBe(0)
    click()
    // down and up run no handler of this mesh; the click does.
    expect(handled()).toBe(1)
    expect(scene.getObjectByName("box")?.position.y).toBe(1)
  })

  it("calls onClick with the hit, and flushes what the handler wrote", () => {
    const events: ThreeEvent<Mesh>[] = []
    const [color, setColor] = createSignal("red")
    let mesh: Mesh | undefined
    const t = setup(() => (
      <mesh
        ref={(node) => (mesh = node.object)}
        onClick={(event) => {
          events.push(event)
          setColor("blue")
        }}
      >
        <boxGeometry />
        <meshBasicMaterial color={color()} />
      </mesh>
    ))
    t.click()
    expect(events).toHaveLength(1)
    const [event] = events
    expect(event?.type).toBe("click")
    expect(event?.object).toBe(mesh)
    expect(event?.eventObject).toBe(mesh)
    expect(event?.point?.z).toBeCloseTo(0.5)
    expect(event?.pointer.toArray()).toEqual([0, 0])
    expect(((mesh as Mesh).material as MeshBasicMaterial).color.getHexString()).toBe("0000ff")
  })

  it("reaches objects behind, nearest first, until stopPropagation()", () => {
    const order: string[] = []
    const [stop, setStop] = createSignal(false)
    const t = setup(() => (
      <>
        <mesh position={[0, 0, -2]} onClick={() => order.push("back")}>
          <boxGeometry />
        </mesh>
        <mesh
          onClick={(event) => {
            order.push("front")
            if (stop()) event.stopPropagation()
          }}
        >
          <boxGeometry />
        </mesh>
      </>
    ))
    t.click()
    expect(order).toEqual(["front", "back"])
    setStop(true)
    flush()
    order.length = 0
    t.click()
    expect(order).toEqual(["front"])
  })

  it("bubbles to an ancestor once, with the hit object and its own eventObject", () => {
    const seen: [string, string][] = []
    const t = setup(() => (
      <group
        name="parent"
        onClick={(event) => seen.push([event.object.name, (event.eventObject as Group).name])}
      >
        <mesh name="a" position={[0, 0, 0]}>
          <boxGeometry />
        </mesh>
        <mesh name="b" position={[0, 0, -2]}>
          <boxGeometry />
        </mesh>
      </group>
    ))
    t.click()
    expect(seen).toEqual([["a", "parent"]])
  })

  it("reaches a <primitive>'s handler from a mesh inside the object", () => {
    const model = new Group()
    const inner = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    inner.name = "inner"
    model.add(inner)
    const hits: string[] = []
    const t = setup(() => (
      <primitive object={model} onClick={(event: ThreeEvent) => hits.push(event.object.name)} />
    ))
    t.click()
    expect(hits).toEqual(["inner"])
  })

  it("does not click after a drag, and reports clicks that hit nothing", () => {
    let clicks = 0
    let missedHere = 0
    const t = setup(() => (
      <mesh onClick={() => clicks++} onPointerMissed={() => missedHere++}>
        <boxGeometry />
      </mesh>
    ))
    t.send("down", 50, 50)
    t.send("up", 70, 50)
    expect(clicks).toBe(0)
    expect(t.missed).toHaveLength(0)

    t.click(2, 2)
    expect(clicks).toBe(0)
    expect(t.missed).toHaveLength(1)
    expect(missedHere).toBe(1)

    t.click()
    expect(clicks).toBe(1)
    expect(missedHere).toBe(1)
  })

  it("sends over, move and out as the pointer crosses an object", () => {
    const log: string[] = []
    const t = setup(() => (
      <mesh
        onPointerOver={() => log.push("over")}
        onPointerEnter={() => log.push("enter")}
        onPointerMove={() => log.push("move")}
        onPointerOut={() => log.push("out")}
        onPointerLeave={() => log.push("leave")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send("move", 50, 50)
    t.send("move", 51, 50)
    t.send("move", 2, 2)
    expect(log).toEqual(["over", "enter", "move", "move", "out", "leave"])
    log.length = 0
    t.send("move", 50, 50)
    t.send("leave")
    expect(log).toEqual(["over", "enter", "move", "out", "leave"])
  })

  it("keeps objects behind unhovered while the front one stops propagation", () => {
    const log: string[] = []
    const t = setup(() => (
      <>
        <mesh
          onPointerOver={(event) => {
            event.stopPropagation()
            log.push("over front")
          }}
        >
          <boxGeometry />
        </mesh>
        <mesh position={[0, 0, -2]} onPointerOver={() => log.push("over back")}>
          <boxGeometry />
        </mesh>
      </>
    ))
    t.send("move", 50, 50)
    t.send("move", 51, 50)
    t.send("move", 52, 50)
    expect(log).toEqual(["over front"])
  })

  it("sends out for the old object before over for the new one", () => {
    const log: string[] = []
    const t = setup(() => (
      <>
        <mesh
          position={[-1, 0, 0]}
          onPointerOver={() => log.push("over a")}
          onPointerOut={() => log.push("out a")}
        >
          <boxGeometry args={[0.8, 0.8, 0.8]} />
        </mesh>
        <mesh
          position={[1, 0, 0]}
          onPointerOver={() => log.push("over b")}
          onPointerOut={() => log.push("out b")}
        >
          <boxGeometry args={[0.8, 0.8, 0.8]} />
        </mesh>
      </>
    ))
    t.send("move", 30, 50)
    t.send("move", 70, 50)
    expect(log).toEqual(["over a", "out a", "over b"])
  })

  it("sends no out to an object that unmounted while hovered", async () => {
    const log: string[] = []
    const [shown, setShown] = createSignal(true)
    const t = setup(() => (
      <Show when={shown()}>
        <mesh onPointerOut={() => log.push("out")}>
          <boxGeometry />
        </mesh>
      </Show>
    ))
    t.send("move")
    setShown(false)
    flush()
    await Promise.resolve()
    t.send("move", 2, 2)
    expect(log).toEqual([])
  })

  it("handles events on a node inserted again after its disposal", async () => {
    const clicks: string[] = []
    const [shown, setShown] = createSignal(true)
    // One JSX node, held: <Show> removes it and inserts the same node again.
    const held = (
      <mesh name="held" onClick={() => clicks.push("held")}>
        <boxGeometry />
      </mesh>
    )
    const t = setup(() => <Show when={shown()}>{held}</Show>)
    t.click()
    setShown(false)
    flush()
    // Let the disposal microtask run before the node comes back.
    await Promise.resolve()
    setShown(true)
    flush()
    const mesh = t.scene.getObjectByName("held") as Mesh
    expect(mesh.geometry).toBeInstanceOf(BoxGeometry)
    t.click()
    expect(clicks).toEqual(["held", "held"])
  })

  it("skips invisible objects and objects without handlers", () => {
    const hits: string[] = []
    const [hidden, setHidden] = createSignal(false)
    const t = setup(() => (
      <>
        <mesh name="plain" position={[0, 0, 1]}>
          <boxGeometry />
        </mesh>
        <mesh name="hidden" visible={!hidden()} onClick={() => hits.push("hidden")}>
          <boxGeometry />
        </mesh>
        <mesh name="back" position={[0, 0, -2]} onClick={() => hits.push("back")}>
          <boxGeometry />
        </mesh>
      </>
    ))
    t.click()
    expect(hits).toEqual(["hidden", "back"])
    setHidden(true)
    flush()
    hits.length = 0
    t.click()
    expect(hits).toEqual(["back"])
  })

  it("swaps a handler when its prop changes, and keeps Object3D callbacks as props", () => {
    const log: string[] = []
    const [which, setWhich] = createSignal("first")
    let mesh: Mesh | undefined
    const t = setup(() => (
      <mesh
        ref={(node) => (mesh = node.object)}
        {...({ onBeforeRender: before } as object)}
        onClick={which() === "first" ? () => log.push("first") : () => log.push("second")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.click()
    setWhich("second")
    flush()
    t.click()
    expect(log).toEqual(["first", "second"])
    expect(mesh?.onBeforeRender).toBe(before)
    expect((mesh as unknown as Record<string, unknown>)["onClick"]).toBeUndefined()
  })
})
