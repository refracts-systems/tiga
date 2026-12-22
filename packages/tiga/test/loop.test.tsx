import { createSignal, flush, Show } from "solid-js"
import { PerspectiveCamera, Scene, type Mesh } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  observeRoot,
  render,
  rootOf,
  TigaError,
  useFrame,
  useThree,
  withTiga,
  type FrameLoop,
  type FramePhase,
  type FrameState,
  type TigaElement,
  type TigaState,
} from "solid-tiga"

const noDraw = (): void => {}

// Runs one frame of a loop that `setup` subscribed to, and returns what ran.
const ranIn = (setup: (loop: FrameLoop, log: string[]) => void): string[] => {
  const loop = createFrameLoop()
  const ran: string[] = []
  setup(loop, ran)
  loop.tick(0, noDraw)
  return ran
}

// Draws by itself: a render callback.
function Draw(): TigaElement {
  useFrame(() => {}, "render")
  return <group />
}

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

function mount(
  code: () => TigaElement,
  loop: FrameLoop = createFrameLoop(),
): {
  state: TigaState
  loop: FrameLoop
  dispose: () => void
} {
  const scene = new Scene()
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
  })
  const root = rootOf(scene)
  observeRoot(root, () => loop.invalidate())
  const dispose = render(withTiga(state, code), root)
  flush()
  return { state, loop, dispose }
}

/** Run frames while any are pending, at most `limit`; returns how many ran. */
function drain(loop: FrameLoop, limit = 10): number {
  let ran = 0
  while (loop.pending > 0 && ran < limit) {
    loop.tick(ran * 16, noDraw)
    ran++
  }
  return ran
}

describe("demand mode", () => {
  it("counts pending frames: repeated asks before a frame make one, invalidate(n) makes n", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const asked: number[] = []
    loop.onInvalidate(() => void asked.push(loop.pending))
    // The scene has never been drawn.
    expect(loop.pending).toBe(1)
    loop.tick(0, noDraw)
    expect(loop.pending).toBe(0)
    loop.invalidate()
    loop.invalidate()
    loop.invalidate()
    expect(loop.pending).toBe(1)
    loop.invalidate(3)
    expect(loop.pending).toBe(3)
    loop.invalidate(500)
    expect(loop.pending).toBe(60)
    // Same pending value does not re-notify listeners (coalesced).
    expect(asked).toEqual([1, 3, 60])
  })

  it("notifies observeRoot once when many props update in one flush", () => {
    const [x, setX] = createSignal(0)
    let changes = 0
    const scene = new Scene()
    const loop = createFrameLoop({ mode: "demand" })
    const { state } = createTigaState({
      scene,
      camera: new PerspectiveCamera(),
      loop,
      renderer: () => undefined,
    })
    const root = rootOf(scene)
    observeRoot(root, () => {
      changes++
      loop.invalidate()
    })
    const dispose = render(
      withTiga(state, () => (
        <>
          <mesh position={[x(), 0, 0]} />
          <mesh position={[x(), 1, 0]} />
          <mesh position={[x(), 2, 0]} />
        </>
      )),
      root,
    )
    flush()
    const afterMount = changes
    drain(loop)
    setX(1)
    flush()
    // Three position bindings, one onChange.
    expect(changes - afterMount).toBe(1)
    dispose()
  })

  it("asks for a frame when a prop changes, a node mounts or unmounts, but not for a handler", () => {
    const [x, setX] = createSignal(0)
    const [shown, setShown] = createSignal(true)
    // Wrapped: createSignal(fn) would make a derived signal.
    const [handler, setHandler] = createSignal({ click: () => {} })
    const { loop, dispose } = mount(
      () => (
        <group position={[x(), 0, 0]} onClick={handler().click}>
          <Show when={shown()}>
            <mesh />
          </Show>
        </group>
      ),
      createFrameLoop({ mode: "demand" }),
    )
    drain(loop)
    expect(loop.pending).toBe(0)

    setHandler({ click: () => {} })
    flush()
    expect(loop.pending).toBe(0)

    setX(1)
    flush()
    expect(loop.pending).toBe(1)
    drain(loop)

    setShown(false)
    flush()
    expect(loop.pending).toBe(1)
    drain(loop)

    setShown(true)
    flush()
    expect(loop.pending).toBe(1)
    dispose()
  })

  it("keeps running while useFrame writes a changing signal, and stops when it settles", () => {
    const [angle, setAngle] = createSignal(0)
    function Spinner(): TigaElement {
      // Turns for five frames, then holds still.
      useFrame(({ frame }) => setAngle(Math.min(frame + 1, 5) * 0.1), { autoInvalidate: false })
      return <mesh rotation={[0, angle(), 0]} />
    }
    const { loop, dispose } = mount(() => <Spinner />, createFrameLoop({ mode: "demand" }))
    // Frames 0 to 4 write a new angle, each asking for the next frame. Frame 5
    // writes the angle frame 4 wrote, so nothing asks for frame 6.
    expect(drain(loop, 50)).toBe(6)
    expect(loop.pending).toBe(0)
    dispose()
  })

  it("gives a normal delta to the first frame after a rest, so nothing jumps", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const seen: FrameState[] = []
    const steps: number[] = []
    loop.subscribe((state) => void seen.push({ ...state }))
    loop.subscribe(({ delta }) => void steps.push(delta), { phase: "fixed" })
    loop.invalidate(2)
    loop.tick(0, noDraw)
    loop.tick(50, noDraw)
    // Two frames in a row: the real time between them.
    expect(seen.at(-1)?.delta).toBeCloseTo(0.05)
    expect(loop.pending).toBe(0)
    steps.length = 0
    // Rested for 30 s.
    loop.invalidate(2)
    loop.tick(30_050, noDraw)
    expect(seen.at(-1)?.delta).toBeCloseTo(1 / 60)
    expect(steps.length).toBeLessThanOrEqual(2)
    // time still follows the clock, and the next frame is measured again.
    expect(seen.at(-1)?.time).toBeCloseTo(30.05)
    loop.tick(30_080, noDraw)
    expect(seen.at(-1)?.delta).toBeCloseTo(0.03)
  })

  it("does not jump when a paused useFrame resumes", () => {
    const [on, setOn] = createSignal(true)
    let angle = 0
    function Spin(): TigaElement {
      useFrame(({ delta }) => void (angle += delta), { running: on })
      return <mesh />
    }
    const { loop, dispose } = mount(() => <Spin />, createFrameLoop({ mode: "demand" }))
    loop.tick(0, noDraw)
    loop.tick(16, noDraw)
    setOn(false)
    flush()
    let now = 32
    for (; loop.pending > 0; now += 16) loop.tick(now, noDraw)
    const paused = angle
    setOn(true)
    flush()
    loop.tick(now + 60_000, noDraw)
    expect(angle - paused).toBeLessThan(0.02)
    dispose()
  })

  it("keeps the real delta in always mode, after any gap", () => {
    const loop = createFrameLoop()
    const deltas: number[] = []
    loop.subscribe(({ delta }) => void deltas.push(delta))
    loop.tick(0, noDraw)
    loop.tick(2000, noDraw)
    expect(deltas).toEqual([0, 2])
  })

  it("takes anything but a number as one frame, so invalidate works as a listener", () => {
    const loop = createFrameLoop({ mode: "demand" })
    loop.tick(0, noDraw)
    const listener = loop.invalidate as (event: unknown) => void
    for (const given of [{ type: "change" }, Number.NaN, null]) {
      listener(given)
      expect(loop.pending).toBe(1)
      loop.tick(16, noDraw)
      expect(loop.pending).toBe(0)
    }
  })

  it("needs invalidate() after a direct three change", () => {
    let mesh: Mesh | undefined
    let state: TigaState | undefined
    function Grab(): TigaElement {
      state = useThree()
      return <mesh ref={(node: { object: Mesh }) => (mesh = node.object)} />
    }
    const { loop, dispose } = mount(() => <Grab />, createFrameLoop({ mode: "demand" }))
    drain(loop)
    mesh?.rotation.set(0, 1, 0)
    expect(loop.pending).toBe(0)
    state?.invalidate()
    expect(loop.pending).toBe(1)
    dispose()
  })

  it("keeps drawing while a useFrame is mounted, so direct three changes show", () => {
    let mesh: Mesh | undefined
    function Spin(): TigaElement {
      useFrame(({ delta }) => {
        if (mesh) mesh.rotation.y += delta
      })
      return <mesh ref={(node: { object: Mesh }) => (mesh = node.object)} />
    }
    const [shown, setShown] = createSignal(true)
    const { loop, dispose } = mount(
      () => (
        <Show when={shown()}>
          <Spin />
        </Show>
      ),
      createFrameLoop({ mode: "demand" }),
    )
    expect(drain(loop, 30)).toBe(30)
    expect(loop.pending).toBe(1)
    setShown(false)
    flush()
    // The unmount asks for one last frame, then nothing keeps the loop going.
    drain(loop, 30)
    expect(loop.pending).toBe(0)
    dispose()
  })

  it("idles when nothing but the clock is subscribed", () => {
    const { loop, dispose } = mount(() => <mesh />, createFrameLoop({ mode: "demand" }))
    expect(drain(loop, 30)).toBeLessThan(5)
    expect(loop.pending).toBe(0)
    dispose()
  })

  it("does not keep drawing for a render callback", () => {
    const { loop, dispose } = mount(() => <Draw />, createFrameLoop({ mode: "demand" }))
    expect(drain(loop, 30)).toBeLessThan(5)
    dispose()
  })

  it("pauses a callback while running() is false, and wakes the loop when it turns true", () => {
    const [on, setOn] = createSignal(true)
    let calls = 0
    function Spin(): TigaElement {
      useFrame(() => void calls++, { running: on })
      return <group />
    }
    const { loop, dispose } = mount(() => <Spin />, createFrameLoop({ mode: "demand" }))
    expect(drain(loop, 10)).toBe(10)
    expect(calls).toBe(10)
    setOn(false)
    flush()
    drain(loop, 10)
    expect(loop.pending).toBe(0)
    const paused = calls
    setOn(true)
    flush()
    expect(loop.pending).toBe(1)
    drain(loop, 5)
    expect(calls).toBe(paused + 5)
    dispose()
  })

  it("asks for a frame when the mode changes", () => {
    const loop = createFrameLoop({ mode: "demand" })
    loop.tick(0, noDraw)
    loop.mode = "always"
    expect(loop.pending).toBe(1)
  })
})

describe("ordering by name", () => {
  it("runs a callback after the names it lists, whatever the priority or order", () => {
    const ran = ranIn((loop, log) => {
      loop.subscribe(() => void log.push("camera"), { name: "camera", after: "physics" })
      loop.subscribe(() => void log.push("input"), { name: "input", priority: 5 })
      loop.subscribe(() => void log.push("physics"), { name: "physics", priority: 10 })
    })
    expect(ran).toEqual(["input", "physics", "camera"])
  })

  it("runs a callback before the names it lists", () => {
    const ran = ranIn((loop, log) => {
      loop.subscribe(() => void log.push("a"), { name: "a" })
      loop.subscribe(() => void log.push("b"), { name: "b", before: ["a"] })
    })
    expect(ran).toEqual(["b", "a"])
  })

  it("ignores a name nobody has yet, and honours it once someone takes it", () => {
    const loop = createFrameLoop()
    const ran: string[] = []
    loop.subscribe(() => void ran.push("late"), { name: "late", after: "early" })
    loop.tick(0, noDraw)
    expect(ran).toEqual(["late"])
    loop.subscribe(() => void ran.push("early"), { name: "early", priority: 99 })
    ran.length = 0
    loop.tick(16, noDraw)
    expect(ran).toEqual(["early", "late"])
  })

  it("only orders callbacks within one phase", () => {
    const ran = ranIn((loop, log) => {
      loop.subscribe(() => void log.push("late"), { phase: "late", name: "follow" })
      loop.subscribe(() => void log.push("update"), { after: "follow" })
    })
    expect(ran).toEqual(["update", "late"])
  })

  it("throws TIGA_E020 on a cycle and keeps the phase as it was", () => {
    const loop = createFrameLoop()
    const ran: string[] = []
    loop.subscribe(() => void ran.push("a"), { name: "a", after: "b" })
    expect(() => loop.subscribe(() => void ran.push("b"), { name: "b", after: "a" })).toThrow(
      expect.objectContaining({ code: "TIGA_E020" }) as Error,
    )
    loop.tick(0, noDraw)
    expect(ran).toEqual(["a"])
  })
})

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
