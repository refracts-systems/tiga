// Frame attribution: loop.trace() says why each frame ran, and
// watchWastedFrames() finds a demand loop that keeps drawing the same picture.
import { createSignal, flush, Show } from "solid-js"
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  describeReason,
  observeRootFor,
  render,
  rootOf,
  watchWastedFrames,
  type FrameLoop,
  type FrameRecord,
  type WastedFramesReport,
} from "solid-tiga"

const frameMs = 1000 / 60

/** A platform: tick on every frame in "always" mode, only when asked in "demand". */
function platform(loop: FrameLoop, scene = new Scene()) {
  let now = 0
  const draw = (): void => scene.updateMatrixWorld()
  return {
    scene,
    run(seconds: number): number {
      let ran = 0
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        if (loop.mode === "always" || loop.pending > 0) {
          loop.tick(now, draw)
          ran++
        }
        now += frameMs
      }
      return ran
    },
  }
}

const traced = (loop: FrameLoop): FrameRecord[] => {
  const records: FrameRecord[] = []
  loop.trace((record) => records.push(record))
  return records
}

describe("loop.trace()", () => {
  it("costs nothing until someone listens", () => {
    const loop = createFrameLoop({ mode: "demand" })
    expect(loop.tracing).toBe(false)
    loop.invalidate()
    const records = traced(loop)
    expect(loop.tracing).toBe(true)
    platform(loop).run(0.1)
    // The ask before the trace started was never kept; the first frame says why it ran.
    expect(records.map((r) => r.requests.map((q) => q.reason.kind))).toEqual([["start"]])
  })

  it("keeps every ask, the coalesced ones too, with where it came from", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const records = traced(loop)
    const { run } = platform(loop)
    run(0.05)
    loop.invalidate()
    loop.invalidate(1, { kind: "invalidate", source: "resize" })
    expect(loop.pending).toBe(1)
    run(0.05)
    expect(records.at(-1)?.requests.map((q) => describeReason(q.reason))).toEqual([
      "invalidate()",
      "invalidate() for resize",
    ])
    expect(records.at(-1)?.requests.every((q) => !q.inFrame)).toBe(true)
    loop.mode = "always"
    run(0.02)
    expect(records.some((r) => r.requests.some((q) => q.reason.kind === "mode"))).toBe(true)
  })

  it("marks asks after a callback threw as made between frames", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const records = traced(loop)
    const stop = loop.subscribe(() => {
      throw new Error("boom")
    })
    expect(() => loop.tick(0, () => {})).toThrow("boom")
    stop()
    loop.invalidate()
    loop.tick(16, () => {})
    // The frame that threw never counted, so this one is still the first and lists "start" too.
    expect(records.at(-1)?.requests.at(-1)).toEqual({
      reason: { kind: "invalidate" },
      inFrame: false,
    })
  })

  it("marks asks made while a frame runs, and names the callback that kept it awake", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const records = traced(loop)
    loop.subscribe(() => {}, { autoInvalidate: true, name: "counter" })
    loop.subscribe(() => {}, { autoInvalidate: true })
    platform(loop).run(0.1)
    const last = records.at(-1)
    expect(last?.requests.every((q) => q.inFrame)).toBe(true)
    const kept = last?.requests.map((q) => (q.reason.kind === "keepAlive" ? q.reason.callback : ""))
    expect(kept?.[0]).toBe("counter")
    // Unnamed: where it was subscribed, in this file.
    expect(kept?.[1]).toMatch(/trace\.test\.tsx/)
  })

  it("names the prop, the insert and the removal Tiga made", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const scene = new Scene()
    const root = rootOf(scene)
    observeRootFor(root, loop)
    const records = traced(loop)
    const { run } = platform(loop, scene)
    const [x, setX] = createSignal(0)
    const [shown, setShown] = createSignal(true)
    const dispose = render(
      () => (
        <Show when={shown()}>
          <mesh position={[x(), 0, 0]} visible />
        </Show>
      ),
      root,
    )
    run(0.05)
    expect(records.at(-1)?.requests.map((q) => describeReason(q.reason))).toContain("insert <mesh>")
    setX(1)
    flush()
    run(0.05)
    expect(records.at(-1)?.requests.map((q) => describeReason(q.reason))).toEqual([
      "<mesh> position",
    ])
    setShown(false)
    flush()
    run(0.05)
    expect(records.at(-1)?.requests.map((q) => describeReason(q.reason))).toEqual(["remove <mesh>"])
    dispose()
  })
})

const watch = (loop: FrameLoop, scene: Scene): WastedFramesReport[] => {
  const reports: WastedFramesReport[] = []
  watchWastedFrames({ loop, scene, onReport: (report) => reports.push(report) })
  return reports
}

describe("watchWastedFrames()", () => {
  it("catches a useFrame that only counts and keeps a demand loop awake", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const { scene, run } = platform(loop)
    scene.add(new Mesh())
    const reports = watch(loop, scene)
    let frames = 0
    loop.subscribe(() => frames++, { autoInvalidate: true, name: "frame counter" })
    run(4)
    expect(frames).toBeGreaterThan(200)
    // Once per episode, however long it lasts.
    expect(reports).toHaveLength(1)
    expect(reports[0]?.keptAwakeBy[0]?.callback).toBe("frame counter")
    expect(reports[0]?.seconds).toBeGreaterThanOrEqual(2)
  })

  it("leaves a useFrame that turns a mesh alone: those frames draw something new", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const { scene, run } = platform(loop)
    const mesh = new Mesh()
    scene.add(mesh)
    const reports = watch(loop, scene)
    loop.subscribe(({ delta }) => (mesh.rotation.y += delta), { autoInvalidate: true })
    run(5)
    expect(reports).toEqual([])
  })

  it("leaves alone a useFrame that writes InstancedMesh matrices", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const { scene, run } = platform(loop)
    const mesh = new InstancedMesh(undefined, undefined, 4)
    scene.add(mesh)
    const reports = watch(loop, scene)
    const matrix = new Matrix4()
    loop.subscribe(
      ({ time }) => {
        for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, matrix.makeTranslation(i, time, 0))
        mesh.instanceMatrix.needsUpdate = true
      },
      { autoInvalidate: true },
    )
    run(5)
    expect(reports).toEqual([])
  })

  it("leaves alone a useFrame that moves a camera outside the scene", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const { scene, run } = platform(loop)
    const camera = new PerspectiveCamera()
    const reports: WastedFramesReport[] = []
    watchWastedFrames({ loop, scene, camera: () => camera, onReport: (r) => reports.push(r) })
    loop.subscribe(
      ({ time }) => {
        camera.position.x = Math.sin(time)
        camera.updateMatrixWorld()
      },
      { autoInvalidate: true },
    )
    run(5)
    expect(reports).toEqual([])
  })

  it("reports when a turning mesh stops but the loop keeps drawing", () => {
    const loop = createFrameLoop({ mode: "demand" })
    const { scene, run } = platform(loop)
    const mesh = new Mesh()
    scene.add(mesh)
    const reports = watch(loop, scene)
    let turning = true
    loop.subscribe(
      ({ delta }) => {
        if (turning) mesh.rotation.y += delta
      },
      { autoInvalidate: true, name: "spin" },
    )
    run(3)
    expect(reports).toEqual([])
    turning = false
    run(4)
    expect(reports).toHaveLength(1)
    expect(reports[0]?.keptAwakeBy[0]?.callback).toBe("spin")
  })

  it("says nothing about a loop that rests, or one in always mode", () => {
    const resting = createFrameLoop({ mode: "demand" })
    const a = platform(resting)
    const restingReports = watch(resting, a.scene)
    expect(a.run(4)).toBe(1)
    expect(restingReports).toEqual([])

    const always = createFrameLoop({ mode: "always" })
    const b = platform(always)
    const alwaysReports = watch(always, b.scene)
    always.subscribe(() => {}, { autoInvalidate: true })
    b.run(4)
    expect(alwaysReports).toEqual([])
  })
})
