import { createSignal, flush, Show } from "solid-js"
import { PerspectiveCamera, Scene, type Mesh } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  render,
  rootOf,
  TigaError,
  useFrame,
  useThree,
  withTiga,
  type FrameLoop,
  type FramePhase,
  type TigaElement,
  type TigaState,
} from "solid-tiga"

const noDraw = (): void => {}

// A component that needs a canvas, rendered without one.
function Lost(): TigaElement {
  useFrame(() => {})
  return <group />
}

describe("createFrameLoop", () => {
  it("runs the phases in order, with fixed steps between input and update", () => {
    const loop = createFrameLoop()
    const seen: string[] = []
    for (const phase of ["render", "late", "update", "fixed", "input"] as FramePhase[]) {
      loop.subscribe(() => void seen.push(phase), { phase })
    }
    loop.tick(0, noDraw)
    // The first frame has no delta, so no fixed step is due yet.
    expect(seen).toEqual(["input", "update", "late", "render"])
    seen.length = 0
    loop.tick(1000 / 30, noDraw)
    expect(seen).toEqual(["input", "fixed", "fixed", "update", "late", "render"])
  })

  it("reports time and delta in seconds, and counts frames", () => {
    const loop = createFrameLoop()
    const states: string[] = []
    loop.subscribe(({ time, delta, frame }) => void states.push(`${frame} ${time} ${delta}`))
    loop.tick(5000, noDraw)
    loop.tick(5250, noDraw)
    loop.tick(5500, noDraw)
    expect(states).toEqual(["0 0 0", "1 0.25 0.25", "2 0.5 0.25"])
  })

  it("gives fixed callbacks the fixed step, carries the remainder, and drops a long backlog", () => {
    const loop = createFrameLoop({ fixedStep: 0.1, maxFixedSteps: 3 })
    const deltas: number[] = []
    loop.subscribe(({ delta }) => void deltas.push(delta), { phase: "fixed" })
    loop.tick(0, noDraw)
    loop.tick(150, noDraw)
    expect(deltas).toEqual([0.1])
    // 50 ms carried over plus 50 ms: one more step.
    loop.tick(200, noDraw)
    expect(deltas).toEqual([0.1, 0.1])
    // Ten seconds away: three steps, the rest dropped rather than run next frame.
    loop.tick(10_200, noDraw)
    loop.tick(10_250, noDraw)
    expect(deltas).toHaveLength(5)
  })

  it("draws by default, and a render subscriber takes over until it leaves", () => {
    const loop = createFrameLoop()
    let draws = 0
    const draw = (): void => void draws++
    loop.tick(0, draw)
    const stop = loop.subscribe(() => {}, { phase: "render" })
    loop.tick(16, draw)
    stop()
    loop.tick(32, draw)
    expect(draws).toBe(2)
  })

  it("orders a phase by priority, then by subscription order", () => {
    const loop = createFrameLoop()
    const seen: string[] = []
    loop.subscribe(() => void seen.push("a"))
    loop.subscribe(() => void seen.push("late-priority"), { priority: 1 })
    loop.subscribe(() => void seen.push("b"))
    loop.subscribe(() => void seen.push("early"), { priority: -1 })
    loop.tick(0, noDraw)
    expect(seen).toEqual(["early", "a", "b", "late-priority"])
  })

  it("lets a callback unsubscribe itself mid-frame", () => {
    const loop = createFrameLoop()
    const seen: string[] = []
    const stop = loop.subscribe(() => {
      seen.push("once")
      stop()
    })
    loop.subscribe(() => void seen.push("always"))
    loop.tick(0, noDraw)
    loop.tick(16, noDraw)
    expect(seen).toEqual(["once", "always", "always"])
  })

  // solid-three#79: a signal written in one phase must reach three before the
  // next phase reads it, or a follow camera lags one frame behind.
  it("flushes after each phase, so late sees what update wrote", () => {
    const loop = createFrameLoop()
    const scene = new Scene()
    const [x, setX] = createSignal(0)
    const dispose = render(() => <mesh position={[x(), 0, 0]} />, rootOf(scene))
    const mesh = scene.children[0] as Mesh
    const followed: number[] = []
    loop.subscribe(({ frame }) => setX(frame + 1))
    loop.subscribe(() => void followed.push(mesh.position.x), { phase: "late" })
    loop.tick(0, noDraw)
    loop.tick(16, noDraw)
    expect(followed).toEqual([1, 2])
    dispose()
  })
})

function mount(code: () => TigaElement): {
  state: TigaState
  loop: FrameLoop
  dispose: () => void
} {
  const scene = new Scene()
  const loop = createFrameLoop()
  const state: TigaState = { scene, camera: new PerspectiveCamera(), loop, renderer: undefined }
  const dispose = render(withTiga(state, code), rootOf(scene))
  flush()
  return { state, loop, dispose }
}

describe("useFrame and useThree", () => {
  it("useFrame runs every frame while its component is mounted", () => {
    const [shown, setShown] = createSignal(true)
    let calls = 0
    function Spinner(): TigaElement {
      useFrame(() => void calls++)
      return <mesh />
    }
    const { loop, dispose } = mount(() => (
      <Show when={shown()}>
        <Spinner />
      </Show>
    ))
    loop.tick(0, noDraw)
    loop.tick(16, noDraw)
    expect(calls).toBe(2)
    setShown(false)
    flush()
    loop.tick(32, noDraw)
    expect(calls).toBe(2)
    dispose()
  })

  it("useFrame takes a phase name or options", () => {
    const seen: string[] = []
    function Parts(): TigaElement {
      useFrame(() => void seen.push("late"), "late")
      useFrame(() => void seen.push("update"), { priority: 5 })
      useFrame(() => void seen.push("first"), { phase: "update", priority: -5 })
      return <group />
    }
    const { loop, dispose } = mount(() => <Parts />)
    loop.tick(0, noDraw)
    expect(seen).toEqual(["first", "update", "late"])
    dispose()
  })

  it("useThree returns the state of the enclosing canvas", () => {
    let seen: TigaState | undefined
    function Probe(): TigaElement {
      seen = useThree()
      return <group />
    }
    const { state, dispose } = mount(() => <Probe />)
    expect(seen).toBe(state)
    dispose()
  })

  it("throws TIGA_E011 outside a canvas", () => {
    let error: unknown
    try {
      render(() => <Lost />, rootOf(new Scene()))
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(TigaError)
    expect((error as TigaError).code).toBe("TIGA_E011")
    expect((error as TigaError).message).toContain("useFrame() was called outside a <Canvas>")
  })
})
