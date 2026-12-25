import { createSignal } from "solid-js"
import { Mesh, PerspectiveCamera, Scene } from "three"
import type { WebGPURenderer } from "three/webgpu"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createTestAdapter } from "@solid-tiga/test"
import { startCanvas } from "@solid-tiga/web"
import {
  createFrameLoop,
  observeRootFor,
  render,
  rootOf,
  type FrameLoopMode,
  type ThreeEvent,
  type TigaElement,
} from "solid-tiga"

// <Canvas> gives a handler one pointer move per frame, the last one. A mouse
// can send ten in a frame, and each one was a raycast.

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  vi.restoreAllMocks()
})

/** A 100 x 100 canvas on a fixed clock. `ready: false` stops before the renderer is up. */
async function setup(code: () => TigaElement, mode: FrameLoopMode = "demand", ready = true) {
  const adapter = createTestAdapter()
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.z = 5
  const loop = createFrameLoop({ mode })
  const root = rootOf(scene)
  cleanups.push(observeRootFor(root, loop), render(code, root))
  const errors: unknown[] = []
  let draws = 0
  const stop = startCanvas({
    canvas: {} as HTMLCanvasElement,
    adapter,
    gpu: { requestAdapter: async () => ({}) } as unknown as GPU,
    scene,
    camera,
    loop,
    size: () => ({ width: 100, height: 100, dpr: 1 }),
    createRenderer: () =>
      ({
        backend: { isWebGPUBackend: true },
        init: async () => {},
        render: () => draws++,
        setSize() {},
        setPixelRatio() {},
        dispose() {},
      }) as unknown as WebGPURenderer,
    onError: (error) => errors.push(error),
  })
  cleanups.push(stop)
  if (ready) {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    // Past the two seconds a new canvas draws anyway, to where it rests.
    adapter.advance(200)
  }
  const raycasts = vi.spyOn(Mesh.prototype, "raycast")
  const start = draws
  const move = (x: number, y = 50, more: object = {}): void =>
    adapter.pointer({ type: "move", x, y, buttons: 0, ...more })
  return { adapter, scene, errors, raycasts, stop, move, draws: () => draws - start }
}

describe("pointer moves in <Canvas>", () => {
  it("gives a handler the last of 100 moves, with one raycast, before the frame draws", async () => {
    const got: ThreeEvent[] = []
    const t = await setup(() => (
      <mesh
        onPointerMove={(event) => {
          got.push(event)
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    const frames = vi.spyOn(t.adapter, "requestFrame")
    for (let i = 1; i <= 100; i++) t.move(40 + i / 10)
    expect(got).toHaveLength(0)
    t.adapter.advance()
    expect(frames).toHaveBeenCalledTimes(1)
    expect(got).toHaveLength(1)
    expect(got[0]?.x).toBe(50)
    expect(t.raycasts).toHaveBeenCalledTimes(1)
    expect(t.draws()).toBe(1)

    // Nothing waits any more: no second call, no second frame.
    t.adapter.advance(3)
    expect(got).toHaveLength(1)
    expect(t.draws()).toBe(1)
  })

  it("keeps the points between in event.coalesced, oldest first", async () => {
    const got: number[][] = []
    const overs: number[] = []
    const t = await setup(() => (
      <mesh
        onPointerOver={(event) => overs.push(event.coalesced.length)}
        onPointerMove={(event) => got.push(event.coalesced.map((point) => point.x))}
      >
        <boxGeometry />
      </mesh>
    ))
    for (const x of [48, 49, 50]) t.move(x)
    t.adapter.advance()
    t.move(51)
    t.adapter.advance()
    expect(got).toEqual([[48, 49, 50], [51]])
    expect(overs).toEqual([0])
  })

  it.each(["demand", "always"] as const)(
    "draws what a handler changed in the same frame (%s)",
    async (mode) => {
      const [x, setX] = createSignal(0)
      const drawn: number[] = []
      const t = await setup(
        () => (
          <mesh position={[x(), 0, 0]} onPointerMove={(event) => setX(event.x / 1000)}>
            <boxGeometry />
          </mesh>
        ),
        mode,
      )
      t.move(50)
      t.adapter.advance()
      drawn.push((t.scene.children[0] as Mesh).position.x, t.draws())
      expect(drawn).toEqual([0.05, 1])
    },
  )

  it("draws nothing for a move that runs no handler", async () => {
    const t = await setup(() => (
      <mesh onClick={() => {}}>
        <boxGeometry />
      </mesh>
    ))
    t.move(50)
    t.move(51)
    t.adapter.advance(3)
    expect(t.raycasts).toHaveBeenCalledTimes(1)
    expect(t.draws()).toBe(0)
  })

  it.each(["down", "up", "cancel", "leave", "wheel", "dblclick", "contextmenu"] as const)(
    "delivers a waiting move before %s",
    async (type) => {
      const got: string[] = []
      const t = await setup(() => (
        <mesh
          onPointerMove={(event) => got.push(`move ${event.x}`)}
          onPointerDown={() => got.push("down")}
          onPointerUp={() => got.push("up")}
          onPointerCancel={() => got.push("cancel")}
          onPointerLeave={() => got.push("leave")}
          onWheel={() => got.push("wheel")}
          onDoubleClick={() => got.push("dblclick")}
          onContextMenu={() => got.push("contextmenu")}
        >
          <boxGeometry />
        </mesh>
      ))
      // A double click and a context menu reach what was under the last down.
      t.adapter.pointer({ type: "down", x: 50, y: 50 })
      t.adapter.pointer({ type: "up", x: 50, y: 50 })
      got.length = 0
      t.move(49)
      t.move(51)
      t.adapter.pointer({ type, x: 51, y: 50 })
      expect(got.slice(0, 2)).toEqual(["move 51", type])
      const { length } = got
      t.adapter.advance()
      expect(got).toHaveLength(length)
    },
  )

  it("ends a drag where the pointer was released", async () => {
    let at = 0
    let dragging = false
    const t = await setup(() => (
      <mesh
        onPointerDown={(event) => {
          dragging = true
          event.target.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (dragging) at = event.x
        }}
        onLostPointerCapture={() => {
          dragging = false
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    t.adapter.pointer({ type: "down", x: 50, y: 50, buttons: 1 })
    for (let x = 51; x <= 97; x++) t.move(x, 50, { buttons: 1 })
    t.adapter.pointer({ type: "up", x: 97, y: 50 })
    expect(at).toBe(97)
    // A late move after the up must not drag on.
    t.move(20)
    t.adapter.advance()
    expect(at).toBe(97)
  })

  it("keeps one move for each finger, and for each state of the buttons", async () => {
    const got: string[] = []
    let last = 0
    const t = await setup(() => (
      <mesh
        onPointerMove={(event) => {
          got.push(`${event.pointerId}:${event.x}:${event.buttons}`)
          last = event.pointer.x
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    t.move(48, 50, { pointerId: 1 })
    t.move(52, 50, { pointerId: 2 })
    t.move(49, 50, { pointerId: 1 })
    t.adapter.advance()
    expect(got).toEqual(["2:52:0", "1:49:0"])
    // The finger that moved last is where useThree().pointer ends up.
    expect(last).toBeCloseTo(-0.02)

    // The right button pressed and released within one frame of a drag.
    got.length = 0
    for (const buttons of [1, 1, 3, 1, 1]) t.move(50, 50, { buttons })
    t.adapter.advance()
    expect(got).toEqual(["1:50:1", "1:50:3", "1:50:1"])
  })

  it("delivers at once while the renderer is still starting: no frame runs yet", async () => {
    const got: number[] = []
    const t = await setup(
      () => (
        <mesh onPointerMove={(event) => got.push(event.x)}>
          <boxGeometry />
        </mesh>
      ),
      "demand",
      false,
    )
    t.move(50)
    expect(got).toEqual([50])
  })

  it("reports a handler that throws once, and drops what waits when it stops", async () => {
    let calls = 0
    const t = await setup(() => (
      <mesh
        onPointerMove={() => {
          calls++
          throw new Error("bad move")
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    t.move(50)
    t.adapter.advance(3)
    expect(t.errors.map(String)).toEqual(["Error: bad move"])
    expect(calls).toBe(1)
  })

  it("runs a move that a handler sends itself in the next frame", async () => {
    const got: number[] = []
    const t = await setup(() => (
      <mesh
        onPointerMove={(event) => {
          got.push(event.x)
          if (got.length === 1) t.move(51)
        }}
      >
        <boxGeometry />
      </mesh>
    ))
    t.move(50)
    t.adapter.advance()
    expect(got).toEqual([50])
    t.adapter.advance()
    expect(got).toEqual([50, 51])
  })
})
