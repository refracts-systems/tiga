import { createRenderEffect, createRoot, createSignal } from "solid-js"
import {
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Texture,
} from "three"
import type { WebGPURenderer } from "three/webgpu"
import { describe, expect, it } from "vitest"
import { createTestAdapter } from "@solid-tiga/test"
import {
  clearGpuResets,
  memoryGpuResetLog,
  startCanvas,
  webglAdapterName,
  type RendererDefaults,
  type StartCanvasOptions,
} from "@solid-tiga/web"
import { createFrameLoop, createTigaState, TigaError } from "solid-tiga"

// startCanvas() is <Canvas> without the DOM: the start-up checks, the frame
// loop, resizing and disposal. These tests drive it with the test adapter and a
// stand-in renderer, so they cover the order of the checks and what happens on
// each failure. Real WebGPU drawing is covered by @solid-tiga/test's renderTest().

interface FakeRenderer {
  backend: { isWebGPUBackend?: boolean }
  init: () => Promise<void>
  render: () => void
  setSize: (width: number, height: number) => void
  setPixelRatio: (dpr: number) => void
  dispose: () => void
  onDeviceLost: (info: { reason: string | null; message: string }) => void
  log: string[]
}

function fakeRenderer(webgpu = true): FakeRenderer {
  const log: string[] = []
  return {
    backend: webgpu ? { isWebGPUBackend: true } : {},
    log,
    init: async () => void log.push("init"),
    render: () => void log.push("render"),
    setSize: (width, height) => void log.push(`size ${width}x${height}`),
    setPixelRatio: (dpr) => void log.push(`dpr ${dpr}`),
    dispose: () => void log.push("dispose"),
    onDeviceLost: () => {},
  }
}

const gpuWith = (adapter: object | null): GPU =>
  ({ requestAdapter: async () => adapter }) as unknown as GPU

let pages = 0

/** One canvas, on a page of its own unless `page` says otherwise. */
function setup(overrides: Partial<StartCanvasOptions> & { renderer?: FakeRenderer } = {}) {
  const adapter = createTestAdapter()
  const renderer = overrides.renderer ?? fakeRenderer()
  const errors: unknown[] = []
  const created: unknown[] = []
  const camera = new PerspectiveCamera()
  let size = { width: 200, height: 100, dpr: 2 }
  const stop = startCanvas({
    canvas: {} as HTMLCanvasElement,
    adapter,
    gpu: gpuWith({}),
    scene: new Scene(),
    camera,
    size: () => size,
    createRenderer: () => renderer as unknown as WebGPURenderer,
    onCreated: (state) => created.push(state),
    onError: (error) => errors.push(error),
    page: `page ${++pages}`,
    ...overrides,
  })
  const resize = (next: typeof size): void => {
    size = next
    adapter.resize()
  }
  return { adapter, renderer, errors, created, camera, stop, resize }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: (() => void) | undefined
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve: () => resolve?.() }
}

// Start-up awaits requestAdapter() and init(); let those settle.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

const codeOf = (error: unknown): string | undefined =>
  error instanceof TigaError ? error.code : undefined

describe("startCanvas", () => {
  it("sizes the renderer, calls onCreated, then draws once per platform frame", async () => {
    const t = setup()
    await settle()
    expect(t.errors).toEqual([])
    expect(t.created).toHaveLength(1)
    expect(t.camera.aspect).toBe(2)
    // The first frame waits for the platform, which supplies its timestamp.
    expect(t.renderer.log).toEqual(["init", "dpr 2", "size 200x100"])
    t.adapter.advance(3)
    expect(t.renderer.log.filter((entry) => entry === "render")).toHaveLength(3)
    t.stop()
  })

  it("follows resizes and skips a zero size", async () => {
    const t = setup()
    await settle()
    t.resize({ width: 300, height: 300, dpr: 1 })
    expect(t.camera.aspect).toBe(1)
    expect(t.renderer.log).toContain("size 300x300")
    t.resize({ width: 0, height: 0, dpr: 1 })
    expect(t.renderer.log).not.toContain("size 0x0")
    t.stop()
  })

  it("asks for no frame when a resize keeps the same size", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    const t = setup({ loop })
    await settle()
    t.adapter.advance(5)
    expect(loop.pending).toBe(0)
    const sizes = t.renderer.log.filter((entry) => entry.startsWith("size")).length
    t.resize({ width: 200, height: 100, dpr: 2 })
    expect(loop.pending).toBe(0)
    expect(t.renderer.log.filter((entry) => entry.startsWith("size"))).toHaveLength(sizes)
    t.resize({ width: 201, height: 100, dpr: 2 })
    expect(loop.pending).toBe(1)
    t.stop()
  })

  it("fits an orthographic frustum to the canvas in pixels, unless the camera is manual", async () => {
    const camera = new OrthographicCamera(-1, 1, 1, -1)
    const t = setup({ camera })
    await settle()
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-100, 100, 50, -50])
    t.stop()

    const manual = Object.assign(new OrthographicCamera(-1, 1, 1, -1), { manual: true })
    const kept = setup({ camera: manual })
    await settle()
    expect([manual.left, manual.right]).toEqual([-1, 1])
    kept.stop()
  })

  it("fits a camera swapped in through the accessor on the next frame", async () => {
    let camera: PerspectiveCamera | OrthographicCamera = new PerspectiveCamera()
    const t = setup({ camera: () => camera })
    await settle()
    t.adapter.advance(1)
    const next = new OrthographicCamera()
    camera = next
    t.adapter.advance(1)
    expect([next.left, next.right, next.top, next.bottom]).toEqual([-100, 100, 50, -50])
    t.stop()
  })

  it("asks for a high-performance adapter and passes R3F's defaults to a renderer factory", async () => {
    const asked: unknown[] = []
    const gpu = {
      requestAdapter: async (options: unknown) => (asked.push(options), {}),
    } as unknown as GPU
    const received: unknown[] = []
    const renderer = fakeRenderer()
    const t = setup({
      gpu,
      // An async factory, as in R3F's WebGPU recipe.
      createRenderer: async (defaults) => {
        received.push(defaults)
        return renderer as unknown as WebGPURenderer
      },
    })
    await settle()
    await settle()
    expect(asked).toEqual([{ powerPreference: "high-performance" }])
    expect(received).toEqual([
      { canvas: {}, antialias: true, alpha: true, powerPreference: "high-performance" },
    ])
    expect(t.created).toHaveLength(1)
    t.stop()
  })

  it("feeds size, pointer and dpr changes to the useThree() state", async () => {
    const loop = createFrameLoop()
    const camera = new PerspectiveCamera()
    const tiga = createTigaState({
      scene: new Scene(),
      camera,
      loop,
      renderer: () => undefined,
      dpr: 2,
    })
    let dprRead = 0
    const t = setup({
      camera,
      loop,
      state: tiga,
      size: () => {
        dprRead++
        return { width: 200, height: 100, dpr: tiga.dpr() }
      },
    })
    await settle()
    expect(tiga.state.size()).toEqual({ width: 200, height: 100, top: 0, left: 0 })
    t.adapter.pointer({ type: "move", x: 150, y: 25 })
    expect(tiga.state.pointer.toArray()).toEqual([0.5, 0.5])
    const before = dprRead
    tiga.state.setDpr(1)
    expect(dprRead).toBe(before + 1)
    expect(t.renderer.log.at(-2)).toBe("dpr 1")
    t.stop()
  })

  it("flushes signal writes before each frame", async () => {
    const [x, setX] = createSignal(0)
    let applied = 0
    const unmount = createRoot((dispose) => {
      createRenderEffect(x, (value) => {
        applied = value
      })
      return dispose
    })
    const renderer = fakeRenderer()
    const seen: number[] = []
    renderer.render = () => void seen.push(applied)
    const t = setup({ renderer })
    await settle()
    t.adapter.advance()
    // Written between frames, with no flush() of its own: the frame must flush it.
    setX(5)
    t.adapter.advance()
    expect(seen).toEqual([0, 5])
    t.stop()
    unmount()
  })

  it("throws TIGA_E009 when the browser has no navigator.gpu", async () => {
    const t = setup({ gpu: undefined })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E009"])
    expect(String(t.errors[0])).toContain("no navigator.gpu")
    expect(t.renderer.log).toEqual([])
  })

  it("throws TIGA_E009 before creating a renderer when requestAdapter() gives null", async () => {
    const t = setup({ gpu: gpuWith(null) })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E009"])
    expect(String(t.errors[0])).toContain("requestAdapter() returned null")
    expect(t.renderer.log).toEqual([])
  })

  it("throws TIGA_E009 and disposes the renderer when three falls back to WebGL", async () => {
    const t = setup({ renderer: fakeRenderer(false) })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E009"])
    expect(String(t.errors[0])).toContain("fell back to WebGL")
    expect(t.renderer.log).toEqual(["init", "dispose"])
    expect(t.created).toEqual([])
  })

  it("stops the loop and throws TIGA_E010 when the device is lost", async () => {
    const t = setup()
    await settle()
    t.adapter.advance()
    t.renderer.onDeviceLost({ reason: "unknown", message: "DXGI_ERROR_DEVICE_HUNG" })
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E010"])
    expect(String(t.errors[0])).toContain("DXGI_ERROR_DEVICE_HUNG")
    const renders = t.renderer.log.filter((entry) => entry === "render").length
    t.adapter.advance(3)
    expect(t.renderer.log.filter((entry) => entry === "render")).toHaveLength(renders)
    expect(t.renderer.log.at(-1)).toBe("dispose")
  })

  it("throws TIGA_E010 when the device is lost while the renderer starts", async () => {
    const renderer = fakeRenderer()
    renderer.init = async () => renderer.onDeviceLost({ reason: "unknown", message: "at once" })
    const t = setup({ renderer })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E010"])
    expect(t.created).toEqual([])
    expect(t.renderer.log).toEqual(["dispose"])
  })

  it("takes no notice of a device lost after stop()", async () => {
    const resetLog = memoryGpuResetLog()
    const t = setup({ resetLog })
    await settle()
    t.stop()
    t.renderer.onDeviceLost({ reason: "unknown", message: "late" })
    expect(t.errors).toEqual([])
    expect(resetLog.load().resets).toEqual({})
  })

  it("throws TIGA_E026 when the gl prop makes three's WebGLRenderer", async () => {
    // A minifier renames the class, so the name comes from three's own flag.
    class dg {
      isWebGLRenderer = true
    }
    const t = setup({ createRenderer: () => new dg() as unknown as WebGPURenderer })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E026"])
    expect(String(t.errors[0])).toContain("made three's WebGLRenderer")
    const none = setup({ createRenderer: async () => undefined as unknown as WebGPURenderer })
    await settle()
    expect(none.errors.map(codeOf)).toEqual(["TIGA_E026"])
  })

  it("passes on what init() throws", async () => {
    const renderer = fakeRenderer()
    renderer.init = async () => {
      throw new Error("no device")
    }
    const t = setup({ renderer })
    await settle()
    expect(t.errors.map(String)).toEqual(["Error: no device"])
  })

  it("stops drawing and disposes the renderer on stop()", async () => {
    const t = setup()
    await settle()
    t.adapter.advance()
    t.stop()
    t.adapter.advance(3)
    expect(t.renderer.log.filter((entry) => entry === "render")).toHaveLength(1)
    expect(t.renderer.log.at(-1)).toBe("dispose")
    t.resize({ width: 50, height: 50, dpr: 1 })
    expect(t.renderer.log).not.toContain("size 50x50")
  })

  it("creates no renderer when stopped before the adapter answers", async () => {
    const t = setup()
    t.stop()
    await settle()
    expect(t.renderer.log).toEqual([])
    expect(t.created).toEqual([])
    expect(t.errors).toEqual([])
  })

  it("disposes the renderer once init() ends when stopped during init()", async () => {
    const renderer = fakeRenderer()
    const init = deferred()
    renderer.init = () => init.promise
    const t = setup({ renderer })
    await settle()
    t.stop()
    expect(renderer.log).toEqual([])
    init.resolve()
    await settle()
    expect(renderer.log).toEqual(["dispose"])
    expect(t.created).toEqual([])
    expect(t.errors).toEqual([])
  })

  it("runs the loop it is given, and a render subscriber replaces the draw", async () => {
    const loop = createFrameLoop()
    const phases: string[] = []
    loop.subscribe(() => void phases.push("update"))
    const t = setup({ loop })
    await settle()
    t.adapter.advance()
    expect(phases).toEqual(["update"])
    expect(t.renderer.log.at(-1)).toBe("render")
    const stopTakeover = loop.subscribe(() => void phases.push("render"), { phase: "render" })
    t.adapter.advance()
    expect(phases).toEqual(["update", "update", "render"])
    expect(t.renderer.log.filter((entry) => entry === "render")).toHaveLength(1)
    stopTakeover()
    t.stop()
  })

  it("stops and reports an error thrown by a frame callback", async () => {
    const loop = createFrameLoop()
    loop.subscribe(() => {
      throw new Error("bad frame")
    })
    const t = setup({ loop })
    await settle()
    t.adapter.advance(3)
    expect(t.errors.map(String)).toEqual(["Error: bad frame"])
    expect(t.renderer.log.at(-1)).toBe("dispose")
  })

  it("sends pointer input to the scene from the start, and stops listening on stop()", () => {
    const missed: unknown[] = []
    const t = setup({ onPointerMissed: (input) => missed.push(input) })
    // An empty scene: every click misses. No await: events need no renderer.
    t.adapter.pointer({ type: "down", x: 100, y: 50 })
    t.adapter.pointer({ type: "up", x: 100, y: 50 })
    expect(missed).toHaveLength(1)
    t.stop()
    t.adapter.pointer({ type: "down", x: 100, y: 50 })
    t.adapter.pointer({ type: "up", x: 100, y: 50 })
    expect(missed).toHaveLength(1)
  })
})

// An adapter as Chrome reports a Radeon integrated GPU.
const noop = (): void => {}

/** A stand-in for document.visibilityState and its change event. */
function visibility(hidden: boolean) {
  let listener: () => void = noop
  const set = (next: boolean): void => {
    hidden = next
    listener()
  }
  return {
    hidden: () => hidden,
    onChange: (next: () => void) => {
      listener = next
      return noop
    },
    show: () => set(false),
    hide: () => set(true),
  }
}

/** A stand-in for the window's pagehide event. */
function pageHide() {
  let listener: () => void = noop
  return {
    onPageHide: (next: () => void) => {
      listener = next
      return () => {}
    },
    hide: () => listener(),
  }
}

const amd = { info: { vendor: "amd", architecture: "gcn-5", device: "" } }
const lose = (t: ReturnType<typeof setup>, reason = "unknown"): void =>
  t.renderer.onDeviceLost({ reason, message: "DXGI_ERROR_DEVICE_HUNG" })

const renders = (renderer: FakeRenderer): number =>
  renderer.log.filter((entry) => entry === "render").length

describe("demand mode", () => {
  it("draws only frames that were asked for, once the start settles", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    const t = setup({ loop })
    await settle()
    // The reset guard draws every frame until the start settles (2 s).
    t.adapter.advance(125)
    const start = renders(t.renderer)
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(start)
    loop.invalidate()
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(start + 1)
    loop.invalidate(3)
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(start + 4)
    t.resize({ width: 300, height: 300, dpr: 1 })
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(start + 5)
    t.stop()
  })

  it("draws every frame again once switched to always", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    const t = setup({ loop })
    await settle()
    t.adapter.advance(125)
    const start = renders(t.renderer)
    loop.mode = "always"
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(start + 5)
    t.stop()
  })

  it("keeps drawing until the start settles, so a still scene is not taken for a hang", async () => {
    const resetLog = memoryGpuResetLog()
    const t = setup({ loop: createFrameLoop({ mode: "demand" }), resetLog, gpu: gpuWith(amd) })
    await settle()
    t.adapter.advance(125)
    expect(resetLog.load().starting).toBeUndefined()
    const drawn = renders(t.renderer)
    t.adapter.advance(10)
    expect(renders(t.renderer)).toBe(drawn)
    t.stop()
    const next = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(next.errors).toEqual([])
    next.stop()
  })

  it("runs no frame callbacks for the reset guard's frames: they only draw", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    let callbacks = 0
    loop.subscribe(() => void callbacks++)
    const t = setup({ loop })
    await settle()
    t.adapter.advance(125)
    // Every frame drew for the guard; only the asked-for ones (the first
    // frame and the start-up resize) ran useFrame.
    expect(renders(t.renderer)).toBeGreaterThanOrEqual(120)
    expect(callbacks).toBeLessThanOrEqual(2)
    t.stop()
  })

  it("asks for nothing after stop()", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    const t = setup({ loop })
    await settle()
    t.stop()
    loop.invalidate()
    t.adapter.advance(5)
    expect(renders(t.renderer)).toBe(0)
  })
})

describe("GPU reset guard", () => {
  it("names the adapter in TIGA_E010 and refuses that adapter with TIGA_E015 next time", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    first.adapter.advance()
    lose(first)
    expect(String(first.errors[0])).toContain("(adapter: amd gcn-5)")

    now += 5 * 60_000
    const second = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(second.errors.map(codeOf)).toEqual(["TIGA_E015"])
    expect(String(second.errors[0])).toContain("amd gcn-5 reset 5 min ago")
    // Refused before any GPU work: no renderer was created.
    expect(second.renderer.log).toEqual([])
  })

  it("writes no start record from a hidden page, so another tab is not blocked", async () => {
    const resetLog = memoryGpuResetLog()
    const page = visibility(true)
    // A background tab: Vite reloaded it, and its frames never run.
    const background = setup({ gpu: gpuWith(amd), resetLog, visibility: page })
    await settle()
    expect(resetLog.load().starting).toBeUndefined()
    // The tab in front starts normally.
    const front = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(front.errors).toEqual([])
    front.stop()
    // Shown later, the background tab guards its start then.
    page.show()
    expect(resetLog.load().starting?.adapter).toBe("amd gcn-5")
    background.adapter.advance(125)
    expect(resetLog.load().starting).toBeUndefined()
    background.stop()
  })

  it("gives up its start record when hidden before the start settles", async () => {
    const resetLog = memoryGpuResetLog()
    const page = visibility(false)
    const t = setup({ gpu: gpuWith(amd), resetLog, visibility: page })
    await settle()
    t.adapter.advance(3)
    expect(resetLog.load().starting).toBeDefined()
    page.hide()
    expect(resetLog.load().starting).toBeUndefined()
    t.stop()
  })

  it("says how long ago in seconds under a minute", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    first.adapter.advance()
    lose(first)
    now += 40_000
    const second = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(String(second.errors[0])).toContain("amd gcn-5 reset 40 s ago")
  })

  it("leaves no reset behind when the page reloads while its frames still run", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const { onPageHide, hide } = pageHide()
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now, onPageHide })
    await settle()
    for (let i = 0; i < 30; i++) {
      now += 16
      first.adapter.advance()
    }
    // A reload half a second in: the page never ran stop(), but pagehide fired.
    hide()
    expect(resetLog.load().starting).toBeUndefined()
    const next = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(next.errors).toEqual([])
    next.stop()
  })

  it("leaves no reset behind when pages reload before or during their first frames", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    // A dev server that reloads twice, or a reader who clicks through pages.
    for (const frames of [0, 1, 9, 0]) {
      const { onPageHide, hide } = pageHide()
      const t = setup({ gpu: gpuWith(amd), resetLog, now: () => now, onPageHide })
      // oxlint-disable-next-line no-await-in-loop -- one page after the other.
      await settle()
      expect(t.errors).toEqual([])
      now += 400 // slow to start, with nothing drawn yet
      for (let i = 0; i < frames; i++) {
        now += 16
        t.adapter.advance()
      }
      hide()
    }
    expect(resetLog.load()).toEqual({ resets: {} })
  })

  it("counts a hang at the first frame, when the user reloads the page", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const { onPageHide, hide } = pageHide()
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now, onPageHide })
    await settle()
    first.adapter.advance()
    now += 1000
    hide()
    const next = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(next.errors.map(codeOf)).toEqual(["TIGA_E015"])
  })

  it("starts two canvases on one page, and guards each on its own", async () => {
    const resetLog = memoryGpuResetLog()
    const first = setup({ gpu: gpuWith(amd), resetLog, page: "one" })
    const second = setup({ gpu: gpuWith(amd), resetLog, page: "one" })
    await settle()
    expect([...first.errors, ...second.errors]).toEqual([])
    first.stop()
    expect(resetLog.load().starting).toBeDefined()
    // The page dies before the second one ran two seconds.
    const next = setup({ gpu: gpuWith(amd), resetLog, page: "two" })
    await settle()
    expect(next.errors.map(codeOf)).toEqual(["TIGA_E015"])
  })

  it("still counts a start whose frames stalled before the page went away", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const { onPageHide, hide } = pageHide()
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now, onPageHide })
    await settle()
    for (let i = 0; i < 30; i++) {
      now += 16
      first.adapter.advance()
    }
    // The GPU hangs: no frame for a second, then the user reloads.
    now += 1000
    hide()
    const next = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(codeOf(next.errors[0])).toBe("TIGA_E015")
  })

  it("starts again after clearGpuResets() or once the hour is over", async () => {
    const resetLog = memoryGpuResetLog()
    let now = 1_000_000
    const first = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    lose(first)

    clearGpuResets(resetLog)
    const cleared = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(cleared.errors).toEqual([])
    lose(cleared)

    now += 61 * 60_000
    const later = setup({ gpu: gpuWith(amd), resetLog, now: () => now })
    await settle()
    expect(later.errors).toEqual([])
    later.stop()
  })

  it("does not count our own dispose as a reset", async () => {
    const resetLog = memoryGpuResetLog()
    const first = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    lose(first, "destroyed")
    const second = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(second.errors).toEqual([])
    second.stop()
  })

  it("counts a start the page never finished, and not one that ran two seconds", async () => {
    const resetLog = memoryGpuResetLog()
    // A page that died mid-start: it saved its start and never stopped.
    setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    const next = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(next.errors.map(codeOf)).toEqual(["TIGA_E015"])

    const healthyLog = memoryGpuResetLog()
    const healthy = setup({ gpu: gpuWith(amd), resetLog: healthyLog })
    await settle()
    healthy.adapter.advance(125)
    expect(healthyLog.load().starting).toBeUndefined()
    const after = setup({ gpu: gpuWith(amd), resetLog: healthyLog })
    await settle()
    expect(after.errors).toEqual([])
    after.stop()
  })

  it("clears its start on a clean stop", async () => {
    const resetLog = memoryGpuResetLog()
    const first = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    first.stop()
    const second = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(second.errors).toEqual([])
    second.stop()
  })
})

/** A start whose renderer factory records the defaults it got. */
function fallbackSetup(overrides: Partial<StartCanvasOptions> & { renderer?: FakeRenderer }) {
  const renderer = overrides.renderer ?? fakeRenderer(false)
  const asked: RendererDefaults[] = []
  const t = setup({
    fallback: "webgl2",
    renderer,
    createRenderer: (defaults) => {
      asked.push(defaults)
      return renderer as unknown as WebGPURenderer
    },
    ...overrides,
  })
  return { ...t, asked }
}

describe('fallback="webgl2"', () => {
  it("builds on WebGL 2 when the browser has no navigator.gpu, and draws", async () => {
    const t = fallbackSetup({ gpu: undefined })
    await settle()
    expect(t.errors).toEqual([])
    expect(t.asked[0]?.forceWebGL).toBe(true)
    expect(t.created.map((state) => (state as { backend: string }).backend)).toEqual(["webgl2"])
    t.adapter.advance(2)
    expect(renders(t.renderer)).toBe(2)
    t.stop()
  })

  it("builds on WebGL 2 when requestAdapter() gives null", async () => {
    const t = fallbackSetup({ gpu: gpuWith(null) })
    await settle()
    expect(t.errors).toEqual([])
    expect(t.asked[0]?.forceWebGL).toBe(true)
    t.stop()
  })

  it("stays on WebGPU when there is an adapter", async () => {
    const t = fallbackSetup({ renderer: fakeRenderer(true) })
    await settle()
    expect(t.asked[0]?.forceWebGL).toBeUndefined()
    expect(t.created.map((state) => (state as { backend: string }).backend)).toEqual(["webgpu"])
    t.stop()
  })

  it("draws when the adapter gives no device and three moves to WebGL by itself", async () => {
    const t = fallbackSetup({ renderer: fakeRenderer(false) })
    await settle()
    expect(t.errors).toEqual([])
    expect(t.created.map((state) => (state as { backend: string }).backend)).toEqual(["webgl2"])
    t.stop()
  })

  it.each([
    ["rejects", async () => Promise.reject(new Error("blocked"))],
    [
      "throws",
      () => {
        throw new Error("blocked")
      },
    ],
  ])("builds on WebGL 2 when requestAdapter() %s, or says so without it", async (_, ask) => {
    const gpu = { requestAdapter: ask } as unknown as GPU
    const t = fallbackSetup({ gpu })
    await settle()
    expect(t.errors).toEqual([])
    expect(t.asked[0]?.forceWebGL).toBe(true)
    t.stop()
    const without = setup({ gpu })
    await settle()
    expect(without.errors.map(codeOf)).toEqual(["TIGA_E009"])
    expect(String(without.errors[0])).toContain("requestAdapter() failed: blocked")
  })

  it("throws TIGA_E009 when WebGL 2 does not start either", async () => {
    const renderer = fakeRenderer(false)
    renderer.init = async () => {
      throw new TypeError("Cannot read properties of null")
    }
    const t = fallbackSetup({ gpu: undefined, renderer })
    await settle()
    expect(t.errors.map(codeOf)).toEqual(["TIGA_E009"])
    expect(String(t.errors[0])).toContain("no navigator.gpu; WebGL 2 did not start either")
  })

  it("names the backend that draws, not the one that was asked for", async () => {
    // A gl factory that leaves forceWebGL out.
    const t = fallbackSetup({ gpu: undefined, renderer: fakeRenderer(true) })
    await settle()
    expect(t.created.map((state) => (state as { backend: string }).backend)).toEqual(["webgpu"])
    t.stop()
  })

  it("does not hold back the next start for a context lost later on", async () => {
    // A browser takes contexts away for its own reasons: a phone's page in the background.
    const resetLog = memoryGpuResetLog()
    const first = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    first.adapter.advance(200)
    first.renderer.onDeviceLost({ reason: null, message: "context lost" })
    expect(first.errors.map(codeOf)).toEqual(["TIGA_E010"])
    const second = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    expect(second.errors).toEqual([])
    second.stop()
  })

  it("gives the WebGL context back only when the canvas is thrown away", async () => {
    for (const disposableCanvas of [true, false]) {
      let lost = 0
      const canvas = {} as HTMLCanvasElement
      const renderer = Object.assign(fakeRenderer(false), {
        domElement: canvas,
        getContext: () => ({
          isContextLost: () => false,
          getExtension: () => ({ loseContext: () => lost++ }),
        }),
      })
      const t = fallbackSetup({ canvas, gpu: undefined, renderer, disposableCanvas })
      await settle()
      t.stop()
      expect(lost).toBe(disposableCanvas ? 1 : 0)
    }
  })

  it("reports a lost WebGL context as TIGA_E010, and guards the next WebGL start", async () => {
    const resetLog = memoryGpuResetLog()
    const first = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    first.adapter.advance()
    // three's WebGL backend passes webglcontextlost on with reason null.
    first.renderer.onDeviceLost({ reason: null, message: "context lost" })
    expect(first.errors.map(codeOf)).toEqual(["TIGA_E010"])
    expect(String(first.errors[0])).toContain(`(adapter: ${webglAdapterName})`)
    const second = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    expect(second.errors.map(codeOf)).toEqual(["TIGA_E015"])
  })

  it("does not count its own dispose as a reset", async () => {
    const resetLog = memoryGpuResetLog()
    const first = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    first.stop()
    const second = fallbackSetup({ gpu: undefined, resetLog })
    await settle()
    expect(second.errors).toEqual([])
    second.stop()
  })

  it("does not fall back from an adapter refused with TIGA_E015: it is the same GPU", async () => {
    const resetLog = memoryGpuResetLog()
    const first = setup({ gpu: gpuWith(amd), resetLog })
    await settle()
    first.adapter.advance()
    lose(first)
    const second = fallbackSetup({ gpu: gpuWith(amd), resetLog })
    await settle()
    expect(second.errors.map(codeOf)).toEqual(["TIGA_E015"])
    expect(second.asked).toEqual([])
  })
})

/** A renderer whose compileAsync() ends when the test says so. */
function compiling(overrides: Parameters<typeof setup>[0] = {}) {
  const compile = deferred()
  const renderer = Object.assign(fakeRenderer(), {
    compileAsync: async () => {
      renderer.log.push("compile")
      await compile.promise
    },
  })
  return { t: setup({ renderer, ...overrides }), compile, renderer }
}

describe("compiling before the first frame", () => {
  it("runs no frame until the shaders are ready, then starts the clock", async () => {
    const loop = createFrameLoop({ mode: "demand" })
    const frames: { time: number; delta: number }[] = []
    loop.subscribe(({ time, delta }) => void frames.push({ time, delta }))
    const { t, compile, renderer } = compiling({ loop })
    await settle()
    t.adapter.advance(30)
    expect(renderer.log.filter((entry) => entry === "compile")).toHaveLength(1)
    expect(renders(renderer)).toBe(0)
    expect(frames).toEqual([])
    // Asked for meanwhile: still drawn, and still one compile.
    loop.invalidate(2)
    compile.resolve()
    await settle()
    t.adapter.advance(1)
    expect(renders(renderer)).toBe(1)
    expect(frames).toEqual([{ time: 0, delta: 0 }])
    t.adapter.advance(5)
    expect(frames).toHaveLength(2)
    expect(renderer.log.filter((entry) => entry === "compile")).toHaveLength(1)
    t.stop()
  })

  it("compiles what onCreated wrote", async () => {
    const [x, setX] = createSignal(0)
    let applied = 0
    const unmount = createRoot((dispose) => {
      createRenderEffect(x, (value) => {
        applied = value
      })
      return dispose
    })
    let seen: number | undefined
    const renderer = Object.assign(fakeRenderer(), {
      compileAsync: async () => void (seen = applied),
    })
    const t = setup({ renderer, onCreated: () => void setX(5) })
    await settle()
    t.adapter.advance()
    expect(seen).toBe(5)
    t.stop()
    unmount()
  })

  it("draws when the compile fails", async () => {
    const renderer = Object.assign(fakeRenderer(), {
      compileAsync: async () => {
        throw new Error("no compile")
      },
    })
    const t = setup({ renderer })
    await settle()
    t.adapter.advance()
    await settle()
    t.adapter.advance()
    expect(renders(renderer)).toBe(1)
    expect(t.errors).toEqual([])
    t.stop()
  })

  it("disposes the renderer once the compile ends when stopped during it", async () => {
    const { t, compile, renderer } = compiling()
    await settle()
    t.adapter.advance()
    t.stop()
    expect(renderer.log).not.toContain("dispose")
    compile.resolve()
    await settle()
    t.adapter.advance(3)
    expect(renderer.log.filter((entry) => entry === "dispose")).toHaveLength(1)
    expect(renders(renderer)).toBe(0)
  })

  it("leaves no reset behind when the page reloads during the compile", async () => {
    const resetLog = memoryGpuResetLog()
    const { onPageHide, hide } = pageHide()
    const { t } = compiling({ gpu: gpuWith(amd), resetLog, onPageHide })
    await settle()
    t.adapter.advance()
    expect(resetLog.load().starting).toBeDefined()
    hide()
    expect(resetLog.load().starting).toBeUndefined()
  })

  it("disposes again what was removed during the compile, which three uploads late", async () => {
    const scene = new Scene()
    const kept = new Mesh(new BufferGeometry(), new MeshBasicMaterial())
    const map = new Texture()
    const gone = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ map }))
    scene.add(kept, gone)
    const { t, compile } = compiling({ scene })
    await settle()
    t.adapter.advance()
    scene.remove(gone)
    const freed: unknown[] = []
    for (const each of [gone.geometry, gone.material, map]) each.dispose()
    for (const each of [gone.geometry, gone.material, map, kept.geometry, kept.material])
      (each as BufferGeometry).addEventListener("dispose", ({ target }) => void freed.push(target))
    compile.resolve()
    await settle()
    expect(new Set(freed)).toEqual(new Set([gone.geometry, gone.material, map]))
    expect(freed).toHaveLength(3)
    t.stop()
  })

  it("does not draw early when the tab is hidden and shown during the compile", async () => {
    const page = visibility(false)
    const { t, compile, renderer } = compiling({ visibility: page })
    await settle()
    t.adapter.advance()
    page.hide()
    page.show()
    t.adapter.advance(3)
    expect(renders(renderer)).toBe(0)
    compile.resolve()
    await settle()
    t.adapter.advance()
    expect(renders(renderer)).toBe(1)
    t.stop()
  })

  it("draws at once on WebGL 2, where a removed object would leave the compile waiting", async () => {
    const renderer = Object.assign(fakeRenderer(false), {
      compileAsync: () => (renderer.log.push("compile"), new Promise<void>(() => {})),
    })
    const t = setup({ gpu: undefined, fallback: "webgl2", renderer })
    await settle()
    t.adapter.advance()
    expect(t.errors).toEqual([])
    expect(renderer.log).not.toContain("compile")
    expect(renders(renderer)).toBe(1)
    t.stop()
  })

  it("does not compile for a render subscriber, which draws into its own targets", async () => {
    const loop = createFrameLoop()
    let drawn = 0
    loop.subscribe(() => void drawn++, { phase: "render" })
    const { t, renderer } = compiling({ loop })
    await settle()
    t.adapter.advance()
    expect(drawn).toBe(1)
    expect(renderer.log).not.toContain("compile")
    t.stop()
  })
})
