import { action, createDeferred, createMemo, createOptimistic, createSignal, flush } from "solid-js"
import { Color, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createEvents,
  createFrameLoop,
  observeRoot,
  render,
  rootOf,
  type ThreeEvent,
  type TigaElement,
  type TigaPointerInput,
} from "solid-tiga"

// R3F's other events (double click, context menu, wheel, cancel), the event
// fields R3F code reads (delta, nativeEvent, deltaY), pointer capture, and
// handlers written the Solid 2 way: actions with optimistic guesses, and
// reads of async values that are still loading.

const noop = (): void => {}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

function setup(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  const missed: TigaPointerInput[] = []
  const held: string[] = []
  const events = createEvents({
    scene,
    camera: () => camera,
    size: () => ({ width: 100, height: 100 }),
    onPointerMissed: (input) => missed.push(input),
    capturePointer: (id) => held.push(`capture ${id}`),
    releasePointer: (id) => held.push(`release ${id}`),
  })
  const loop = createFrameLoop({ mode: "demand" })
  const root = rootOf(scene)
  observeRoot(root, () => loop.invalidate())
  unmount = render(code, root)
  flush()
  while (loop.pending > 0) loop.tick(0, () => {})
  const send = (input: Partial<TigaPointerInput> & Pick<TigaPointerInput, "type">): void =>
    events.handle({ x: 50, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0, ...input })
  return { scene, loop, missed, held, send }
}

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  flush()
}

const colorOf = (scene: Scene, name: string): Color =>
  ((scene.getObjectByName(name) as Mesh).material as MeshBasicMaterial).color

describe("R3F's other events", () => {
  it("double click and context menu reach objects under the last down, with delta", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh
        onDoubleClick={(event) => got.push(`dbl ${event.delta}`)}
        onContextMenu={(event) => got.push(`menu ${event.button} ${event.delta}`)}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "up" })
    t.send({ type: "dblclick", x: 52 })
    t.send({ type: "down", button: 2 })
    t.send({ type: "up", button: 2 })
    t.send({ type: "contextmenu", button: 2, x: 51 })
    expect(got).toEqual(["dbl 2", "menu 2 1"])
  })

  it("clicks only with the main button: a right click is a context menu", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh
        onClick={(event) => got.push(`click shift=${event.shiftKey}`)}
        onContextMenu={() => got.push("menu")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down", button: 2 })
    t.send({ type: "up", button: 2 })
    t.send({ type: "contextmenu", button: 2 })
    t.send({ type: "down", shiftKey: true })
    t.send({ type: "up", shiftKey: true })
    expect(got).toEqual(["menu", "click shift=true"])
    expect(t.missed).toEqual([])
  })

  it("misses a double click that started on empty space, and tells the canvas", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh onDoubleClick={() => got.push("dbl")} onPointerMissed={() => got.push("missed")}>
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down", x: 2, y: 2 })
    t.send({ type: "up", x: 2, y: 2 })
    t.send({ type: "dblclick", x: 2, y: 2 })
    // The click and the double click both missed the box.
    expect(got).toEqual(["missed", "missed"])
    expect(t.missed.map((input) => input.type)).toEqual(["up", "dblclick"])
  })

  it("passes the wheel distance and the platform event, and leaves hover alone", () => {
    const got: string[] = []
    const native = { type: "wheel", preventDefault() {}, stopPropagation() {} }
    const t = setup(() => (
      <mesh
        onWheel={(event) => got.push(`wheel ${event.deltaY} ${event.nativeEvent === native}`)}
        onPointerOver={() => got.push("over")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "wheel", deltaY: 120, native })
    expect(got).toEqual(["wheel 120 true"])
  })

  it("gives a stand-in nativeEvent where the platform has none", () => {
    let event: ThreeEvent | undefined
    const t = setup(() => (
      <mesh onClick={(e) => (event = e)}>
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "up" })
    expect(event?.nativeEvent.type).toBe("click")
    expect(() => event?.nativeEvent.preventDefault()).not.toThrow()
    // NDC depth 0 lies between the near and far planes.
    expect(event?.unprojectedPoint.z).toBeLessThan(4.9)
    expect(event?.unprojectedPoint.z).toBeGreaterThan(0)
  })

  it("sends onPointerCancel and leaves what was hovered", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh onPointerCancel={() => got.push("cancel")} onPointerOut={() => got.push("out")}>
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "move" })
    t.send({ type: "cancel" })
    expect(got).toEqual(["cancel", "out"])
  })
})

describe("pointer capture", () => {
  it("keeps sending a held pointer's moves to the object, then releases on up", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh
        name="box"
        onPointerDown={(event) => event.target.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => got.push(`move ${event.x} ${event.target.hasPointerCapture(1)}`)}
        onPointerOut={() => got.push("out")}
        onPointerUp={() => got.push("up")}
        onLostPointerCapture={() => got.push("lost")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down" })
    // Far off the box: the ray misses, but the box holds the pointer.
    t.send({ type: "move", x: 95, y: 95 })
    t.send({ type: "up", x: 95, y: 95 })
    t.send({ type: "move", x: 96, y: 95 })
    expect(got).toEqual(["move 95 true", "up", "lost", "out"])
    expect(t.held).toEqual(["capture 1", "release 1"])
  })

  it("releases when the handler asks, and keeps hover while held when the pointer leaves", () => {
    const got: string[] = []
    const t = setup(() => (
      <mesh
        onPointerDown={(event) => event.target.setPointerCapture(event.pointerId)}
        onPointerOut={() => got.push("out")}
        onClick={(event) => {
          got.push(`click held ${event.target.hasPointerCapture(1)}`)
        }}
        onLostPointerCapture={() => got.push("lost")}
      >
        <boxGeometry />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "leave" })
    expect(got).toEqual([])
    t.send({ type: "up" })
    expect(got).toEqual(["click held true", "lost"])
  })
})

describe("handlers the Solid 2 way", () => {
  it("shows an action's optimistic guess at once and keeps the saved value", async () => {
    let respond: () => void = noop
    const [saved, setSaved] = createSignal("red")
    const [color, setColor] = createOptimistic(() => saved())
    const save = action(function* (next: string) {
      setColor(next)
      yield new Promise<void>((done) => (respond = done))
      setSaved(next)
    })
    const t = setup(() => (
      <mesh name="box" onClick={() => void save("blue")}>
        <boxGeometry />
        <meshBasicMaterial color={color()} />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "up" })
    expect(colorOf(t.scene, "box").equals(new Color("blue"))).toBe(true)
    // In demand mode the guess asked for a frame.
    expect(t.loop.pending).toBeGreaterThan(0)
    while (t.loop.pending > 0) t.loop.tick(0, () => {})

    respond()
    await settle()
    expect(saved()).toBe("blue")
    expect(colorOf(t.scene, "box").equals(new Color("blue"))).toBe(true)
  })

  it("reverts the guess when the action fails, and asks for a frame to show it", async () => {
    let refuse: (error: Error) => void = noop
    const errors: string[] = []
    const [saved] = createSignal("red")
    const [color, setColor] = createOptimistic(() => saved())
    const save = action(function* () {
      setColor("blue")
      yield new Promise<void>((_, reject) => (refuse = reject))
    })
    const t = setup(() => (
      <mesh
        name="box"
        onClick={() => {
          save().catch((error: Error) => errors.push(error.message))
        }}
      >
        <boxGeometry />
        <meshBasicMaterial color={color()} />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "up" })
    while (t.loop.pending > 0) t.loop.tick(0, () => {})
    refuse(new Error("offline"))
    await settle()
    expect(errors).toEqual(["offline"])
    expect(colorOf(t.scene, "box").equals(new Color("red"))).toBe(true)
    expect(t.loop.pending).toBeGreaterThan(0)
  })

  it("applies hover at once while an action waits", async () => {
    let respond: () => void = noop
    const [hovered, setHovered] = createSignal(false)
    const wait = action(function* () {
      yield new Promise<void>((done) => (respond = done))
    })
    const t = setup(() => (
      <mesh
        name="box"
        onClick={() => void wait()}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        <boxGeometry />
        <meshBasicMaterial color={hovered() ? "yellow" : "gray"} />
      </mesh>
    ))
    t.send({ type: "down" })
    t.send({ type: "up" })
    t.send({ type: "move", x: 95, y: 95 })
    expect(colorOf(t.scene, "box").equals(new Color("gray"))).toBe(true)
    t.send({ type: "move" })
    expect(colorOf(t.scene, "box").equals(new Color("yellow"))).toBe(true)
    respond()
    await settle()
  })

  it("reads the last value of a loading memo or deferred without throwing", () => {
    const [id, setId] = createSignal(0)
    const memo = createMemo(() => (id() === 0 ? "first" : new Promise<string>(() => {})))
    const deferred = createDeferred(() => (id() === 0 ? "first" : new Promise<string>(() => {})))
    const got: string[] = []
    const t = setup(() => (
      <mesh onClick={() => got.push(`${memo()} ${deferred()}`)}>
        <boxGeometry />
      </mesh>
    ))
    setId(1)
    flush()
    t.send({ type: "down" })
    t.send({ type: "up" })
    expect(got).toEqual(["first first"])
  })
})
