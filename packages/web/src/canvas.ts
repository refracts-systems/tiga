import {
  createComponent,
  createRenderEffect,
  createSignal,
  flush,
  Loading,
  onSettled,
  type Element as SolidElement,
} from "solid-js"
import {
  createEvents,
  createFrameLoop,
  observeRootFor,
  render,
  rootOf,
  TigaError,
  withDevtools,
  withTiga,
  type FrameLoop,
  type PlatformAdapter,
  type SurfaceSize,
  type TigaElement,
  type TigaPointerInput,
  type TigaStateController,
} from "solid-tiga"
import {
  OrthographicCamera,
  PerspectiveCamera,
  type BufferGeometry,
  type Camera,
  type Material,
  type Mesh,
  type Scene,
  type Texture,
} from "three"
import { WebGPURenderer } from "three/webgpu"
import { createWebAdapter } from "./adapter.ts"
import {
  backgroundStyle,
  createCanvasSettings,
  type CanvasSettingsProps,
  type RendererDefaults,
  type RendererFactory,
} from "./settings.ts"
import {
  adapterName,
  gpuResetBlockMs,
  gpuSettleMs,
  memoryGpuResetLog,
  storageGpuResetLog,
  type GpuResetLog,
  type GpuStartHold,
} from "./gpu-resets.ts"

// <Canvas>: a <canvas> element, three's WebGPURenderer, a scene, a camera and
// a frame loop. Its children are Tiga JSX, rendered into the scene under a
// Solid root this component owns, so unmounting <Canvas> unmounts the scene
// and Tiga disposes what it made.
//
// The start-up order follows what broke in the Phase 1 demos (docs/roadmap.md,
// "Phase 2 notes"): ask for an adapter before creating the renderer, check
// that three did not fall back to WebGL, and treat a lost device as an error.
// startCanvas() holds that logic without touching the DOM, so tests drive it
// with the test adapter.

/** What <Canvas> made, for `onCreated`. */
export interface CanvasState {
  renderer: WebGPURenderer
  scene: Scene
  camera: Camera
  /** "webgl2" when `fallback` stepped in because the browser had no WebGPU. */
  backend: RendererBackend
}

/** Which of three's backends draws: WebGPU, or WebGL 2 through `fallback="webgl2"`. */
export type RendererBackend = "webgpu" | "webgl2"

/** The key the reset guard records WebGL 2 starts under: there is no GPUAdapter to name. */
export const webglAdapterName = "WebGL 2"

export interface CanvasProps extends CanvasSettingsProps {
  /**
   * `"webgl2"`: draw with three's WebGL 2 backend when the browser has no
   * WebGPU, instead of throwing TIGA_E009. TSL materials work on both;
   * compute and storage buffers need WebGPU, so check
   * `useThree().backend` before using them. Default: WebGPU only.
   */
  fallback?: "webgl2"
  /** Tiga JSX: the scene's contents. */
  children?: TigaElement
  /**
   * Tiga JSX shown in the scene until the first files the children load
   * (`useLoader`, async memos) have landed. The children sit in a `<Loading>`
   * boundary, as R3F wraps them in `<Suspense>`, so a model loading in the scene
   * never holds the page around the canvas. Default: nothing.
   */
  loading?: TigaElement
  /** Called once the renderer is ready, before the first frame. */
  onCreated?: (state: CanvasState) => void
  /** A click hit no object with an onClick: clear a selection here. */
  onPointerMissed?: (input: TigaPointerInput) => void
  class?: string
  id?: string
  "aria-label"?: string
}

export interface StartCanvasOptions {
  canvas: HTMLCanvasElement
  /**
   * The canvas is thrown away with its renderer, so give its WebGL context back
   * at once. A page has about 16; past that the browser takes the oldest away,
   * which may be one still in use. Default false: a canvas whose context was
   * given back cannot draw again.
   */
  disposableCanvas?: boolean
  adapter: Pick<
    PlatformAdapter,
    "requestFrame" | "onResize" | "onPointer" | "capturePointer" | "releasePointer"
  >
  /** `navigator.gpu`; undefined when the browser has no WebGPU. */
  gpu: GPU | undefined
  scene: Scene
  /** The camera, or an accessor when it can be swapped; a new camera is resized on the next frame. */
  camera: Camera | (() => Camera)
  /** The canvas size in CSS pixels, and the device pixel ratio. */
  size: () => SurfaceSize
  /** The loop whose tick() runs each platform frame. Default: a new one. */
  loop?: FrameLoop
  /** Default: `new WebGPURenderer(defaults)`. init() runs after it, once. */
  createRenderer?: RendererFactory | undefined
  /** Asked of navigator.gpu.requestAdapter() and the renderer. Default `"high-performance"`. */
  powerPreference?: GPUPowerPreference
  /**
   * `"webgl2"`: when the browser has no WebGPU (no navigator.gpu, no
   * adapter, or no device), draw with three's WebGL 2 backend instead of
   * throwing TIGA_E009. Unset: TIGA_E009.
   */
  fallback?: "webgl2" | undefined
  /** useThree() state: resizes set its size, the pointer goes into it, setDpr() resizes. */
  state?: TigaStateController
  onCreated?: (state: CanvasState) => void
  /** A click hit no object with an onClick. */
  onPointerMissed?: (input: TigaPointerInput) => void
  /**
   * Where GPU resets are recorded (./gpu-resets.ts). An adapter that reset in
   * the last hour throws TIGA_E015 instead of starting. Default: memory.
   */
  resetLog?: GpuResetLog
  /** Wall clock for the reset log, in ms. Default: Date.now. */
  now?: () => number
  /**
   * Calls the listener when the page goes away (a reload, a link). Default:
   * the window's "pagehide" event. A start that had drawn nothing yet, or whose
   * frames were still running, did not hang, so a reload in the first two
   * seconds is not a reset.
   */
  onPageHide?: (listener: () => void) => () => void
  /**
   * Names the page in the reset log, so two canvases that start together do not
   * take each other for a crash. Default: a random name for this page.
   */
  page?: string
  /**
   * Whether the page is hidden, and a way to hear when that changes. Default:
   * the document's visibilityState. A hidden page runs no frames, so the reset
   * guard waits until it is shown.
   */
  visibility?: PageVisibility
  /**
   * Called with TIGA_E009, TIGA_E010, or whatever init() or a frame callback
   * threw. The loop has stopped by then.
   */
  onError: (error: unknown) => void
}

const noop = (): void => {}

/**
 * Call `listener` when window.devicePixelRatio changes: browser zoom, or the
 * window moved to a screen with another ratio. A move between screens with
 * the same CSS size fires no resize, so without this the canvas stays at the
 * old ratio, blurry or oversized.
 */
export function watchDeviceDpr(listener: () => void): () => void {
  const media = globalThis.matchMedia as typeof globalThis.matchMedia | undefined
  if (typeof media !== "function") return noop
  let query: MediaQueryList | undefined
  const stop = (): void => query?.removeEventListener("change", changed)
  // A query matches one ratio; when it stops matching, watch the new one.
  const listen = (): void => {
    query = media(`(resolution: ${globalThis.devicePixelRatio ?? 1}dppx)`)
    query.addEventListener("change", changed)
  }
  function changed(): void {
    stop()
    listen()
    listener()
  }
  listen()
  return stop
}

// At a page exit, frames count as running when the last one ended this recently.
// A GPU hang stalls them.
const healthyGapMs = 250

// Not crypto.randomUUID(): it is missing on http pages other than localhost.
const thisPage: string = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
let starts = 0

export interface PageVisibility {
  hidden(): boolean
  onChange(listener: () => void): () => void
}

function documentVisibility(): PageVisibility {
  const doc = globalThis.document as Document | undefined
  if (typeof doc?.addEventListener !== "function")
    return { hidden: () => false, onChange: () => noop }
  return {
    hidden: () => doc.visibilityState === "hidden",
    onChange(listener) {
      doc.addEventListener("visibilitychange", listener)
      return () => doc.removeEventListener("visibilitychange", listener)
    },
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** "40 s ago", "12 min ago". */
function ago(ms: number): string {
  return ms < 60_000
    ? `${Math.max(0, Math.round(ms / 1000))} s ago`
    : `${Math.round(ms / 60_000)} min ago`
}

function onWindowHide(listener: () => void): () => void {
  if (typeof globalThis.addEventListener !== "function") return noop
  globalThis.addEventListener("pagehide", listener)
  return () => globalThis.removeEventListener("pagehide", listener)
}

/**
 * Watch what `scene` uses for a dispose(). A compile holds a list of the
 * objects it started with, so one removed meanwhile goes to the GPU after its
 * dispose() and stays there. The function this returns disposes those again.
 */
function watchDisposals(scene: Scene): () => void {
  const used = new Set<BufferGeometry | Material | Texture>()
  scene.traverse((object) => {
    const { geometry, material } = object as Partial<Mesh>
    if (geometry) used.add(geometry)
    for (const each of Array.isArray(material) ? material : material ? [material] : []) {
      used.add(each)
      for (const value of Object.values(each)) {
        if ((value as Texture | null)?.isTexture) used.add(value as Texture)
      }
    }
  })
  const disposed = new Set<BufferGeometry | Material | Texture>()
  const note = (event: { target: unknown }): void =>
    void disposed.add(event.target as BufferGeometry | Material | Texture)
  // One "dispose" event, but three types it per class.
  for (const each of used) (each as BufferGeometry).addEventListener("dispose", note)
  return () => {
    for (const each of used) (each as BufferGeometry).removeEventListener("dispose", note)
    for (const each of disposed) each.dispose()
  }
}

/**
 * Start a renderer and a frame loop on a canvas. Returns a function that stops
 * the loop and disposes the renderer; it is safe to call before start-up ends.
 */
export function startCanvas(options: StartCanvasOptions): () => void {
  const { canvas, adapter, scene } = options
  const cameraOf =
    typeof options.camera === "function" ? options.camera : () => options.camera as Camera
  // The camera the last resize fitted, and the size it fitted it to.
  let sized: Camera | undefined
  let sizedTo = ""
  const loop = options.loop ?? createFrameLoop()
  let renderer: WebGPURenderer | undefined
  let stopped = false
  let stopFrame = noop
  let stopResize = noop
  // A frame is requested and has not run yet.
  let scheduled = false
  // The scene's shaders are compiling, before the first frame: no frame runs.
  let compiled = false
  let compiling = false
  const resetLog = options.resetLog ?? memoryGpuResetLog()
  const clock = options.now ?? Date.now
  // Frames this start ran, and when the last one ran (wall clock).
  let framesRun = 0
  let lastFrameAt = Number.NEGATIVE_INFINITY
  // Set while this start is in its first gpuSettleMs of frames.
  let starting: { adapter: string; firstFrame: number | undefined } | undefined
  const page = options.page ?? thisPage
  const id = ++starts
  // Tells other windows that this start's page lives. Kept while the page is
  // hidden, because guard() runs again when it is shown.
  let hold: GpuStartHold | undefined
  const release = (): void => {
    hold?.release()
    hold = undefined
  }
  const settle = (): void => {
    if (!starting) return
    starting = undefined
    const state = resetLog.load()
    // Another canvas may have written its own start over this one.
    if (state.starting?.page !== page || state.starting.id !== id) return
    delete state.starting
    resetLog.save(state)
  }
  // A hidden page runs no frames, so it could never finish its start: it
  // writes no record until it is shown, and gives its record up when hidden.
  // Otherwise a background tab (Vite reloads every open tab) would leave a
  // record that the visible tab takes for a crash.
  const visibility = options.visibility ?? documentVisibility()
  let healthy = false
  let unguarded: string | undefined
  const guard = (name: string): void => {
    if (healthy || stopped) return
    if (visibility.hidden()) {
      unguarded = name
      return
    }
    unguarded = undefined
    const state = resetLog.load()
    state.starting = { adapter: name, time: clock(), page, id }
    resetLog.save(state)
    starting = { adapter: name, firstFrame: undefined }
  }
  // A start another page never finished, because it died while the GPU was busy.
  // A start on this page is a second <Canvas>, not a crash: this code is still
  // running. So is the code of a page that holds its start.
  const deadStart = async (): Promise<string | undefined> => {
    const other = resetLog.load().starting
    if (!other || other.page === page) return undefined
    const key = `${other.page}:${other.id}`
    return (await resetLog.alive?.(key)) ? undefined : key
  }
  // An adapter that reset recently, or whose start died, waits for the user.
  // The caller checks `stopped` after it.
  const admit = async (name: string): Promise<void> => {
    // Held before the record is written: a record without its hold is a crash.
    hold ??= resetLog.hold?.(`${page}:${id}`)
    if (hold) await hold.ready
    const dead = await deadStart()
    if (stopped) return
    // Loaded again, and no await from here on: other windows write to it too.
    const state = resetLog.load()
    const other = state.starting
    // It may have settled meanwhile, or another start may have taken its place.
    if (other && dead === `${other.page}:${other.id}`) {
      state.resets[other.adapter] = other.time
      delete state.starting
      resetLog.save(state)
    }
    const last = state.resets[name]
    const time = clock()
    if (last !== undefined && time - last < gpuResetBlockMs) {
      throw new TigaError("TIGA_E015", `${name} reset ${ago(time - last)}`)
    }
    guard(name)
  }
  const stopVisibility = visibility.onChange(() => {
    if (visibility.hidden()) {
      if (!starting) return
      const name = starting.adapter
      settle()
      unguarded = name
    } else if (unguarded) {
      guard(unguarded)
      schedule()
    }
  })
  // Pointer events need no renderer: raycasting runs on the CPU.
  const events = createEvents({
    scene,
    camera: cameraOf,
    size: options.size,
    onPointerMissed: (input) => options.onPointerMissed?.(input),
    pointer: options.state?.state.pointer,
    capturePointer: adapter.capturePointer?.bind(adapter),
    releasePointer: adapter.releasePointer?.bind(adapter),
    // A handler may move an object directly, which no prop sees.
    onHandled: () =>
      loop.invalidate(
        1,
        loop.tracing ? { kind: "invalidate", source: "event handler" } : undefined,
      ),
    // One raycast per frame, not per move. No frame runs before the scene is ready.
    onMoveWaiting: () => (renderer && !compiling ? schedule() : events.deliverMoves()),
  })
  const stopDpr = options.state?.onDpr(() => resize()) ?? noop
  // A page that leaves while its frames still run did not hang: a hung GPU
  // stalls them. So a reload in the first two seconds leaves no reset behind.
  const stopPageHide = (options.onPageHide ?? onWindowHide)(() => {
    // Before the first frame, nothing was drawn that could hang.
    if (framesRun === 0 || clock() - lastFrameAt < healthyGapMs) settle()
    // Also when the record stays: the next page must find it without its hold.
    release()
  })
  const stopPointer = adapter.onPointer((input) => {
    try {
      events.handle(input)
    } catch (error) {
      fail(error)
    }
  })

  const discard = (unwanted: WebGPURenderer): void => {
    unwanted.dispose()
    if (!options.disposableCanvas || unwanted.domElement !== canvas) return
    if ((unwanted.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) return
    const gl = unwanted.getContext() as WebGL2RenderingContext | null
    if (gl && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext()
  }

  const stop = (): void => {
    // A clean stop, or a failure that was not a reset: not a hang.
    settle()
    release()
    stopped = true
    stopFrame()
    stopResize()
    stopPointer()
    stopDpr()
    stopPageHide()
    stopVisibility()
    stopInvalidate()
    // three has no way to stop a compile: precompile() disposes once it ends.
    if (!compiling && renderer) discard(renderer)
    renderer = undefined
  }

  const fail = (error: unknown): void => {
    if (stopped) return
    stop()
    options.onError(error)
  }

  const resize = (): void => {
    const { width, height, dpr } = options.size()
    if (!renderer || width === 0 || height === 0) return
    // Nothing to fit: a resize callback with the same size asks for no frame.
    // A layout that shifts back and forth (a scrollbar) otherwise draws forever.
    const key = `${width}x${height}@${dpr}`
    if (key === sizedTo && sized === cameraOf()) return
    // For a trace: what changed, so a resize that keeps coming says why.
    const from = sizedTo
    sizedTo = key
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    options.state?.setSize(width, height)
    const camera = cameraOf()
    sized = camera
    // As in R3F: a camera marked manual keeps its own aspect or frustum.
    if (!(camera as Camera & { manual?: boolean }).manual) {
      if (camera instanceof PerspectiveCamera) {
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      } else if (camera instanceof OrthographicCamera) {
        camera.left = width / -2
        camera.right = width / 2
        camera.top = height / 2
        camera.bottom = height / -2
        camera.updateProjectionMatrix()
      }
    }
    loop.invalidate(
      1,
      loop.tracing
        ? {
            kind: "invalidate",
            source: from === key ? "resize (camera)" : `resize ${from || "start"} → ${key}`,
          }
        : undefined,
    )
  }

  const draw = (): void => {
    if (cameraOf() !== sized) resize()
    renderer?.render(scene, cameraOf())
  }

  // In demand mode a frame runs only while one is pending.
  const ticking = (): boolean => loop.mode === "always" || loop.pending > 0
  // A start that has not settled keeps the GPU drawing anyway: the reset guard
  // needs gpuSettleMs of frames to know the GPU survived, or the next load
  // blocks it (TIGA_E015). Those frames only draw: useFrame does not run.
  const wanted = (): boolean => ticking() || starting !== undefined || events.moveWaiting

  const schedule = (): void => {
    if (scheduled || stopped || compiling || !renderer) return
    scheduled = true
    stopFrame = adapter.requestFrame(frame)
  }

  // The browser compiles a scene's shaders side by side here, off the main
  // thread. Left to the first draw, it compiles them one by one while the page
  // is frozen. It runs before the first tick, so the clock starts, and useFrame
  // first runs, with the frame that shows. Later objects compile when drawn:
  // waiting would show a <Show> late. A `render` subscriber draws into targets
  // of its own, which this cannot know. Not on WebGL 2: there three polls a
  // program until it is linked, and one deleted meanwhile (its material was
  // disposed) never is, so compileAsync() never ends and nothing would show.
  const precompile = (): boolean => {
    if (compiled || !renderer) return false
    compiled = true
    const target = renderer
    const { isWebGPUBackend } = target.backend as { isWebGPUBackend?: boolean }
    if (!isWebGPUBackend || loop.takenOver || typeof target.compileAsync !== "function")
      return false
    // What onCreated wrote is part of the first frame.
    flush()
    if (stopped) return true
    if (cameraOf() !== sized) resize()
    compiling = true
    const freeAgain = watchDisposals(scene)
    const done = (): void => {
      compiling = false
      freeAgain()
      if (stopped) discard(target)
      else schedule()
    }
    // A scene that fails to compile fails again in the draw, which reports it.
    target.compileAsync(scene, cameraOf()).then(done, done)
    return true
  }

  const frame = (now: number): void => {
    try {
      // Before the phases, so what a handler changed is drawn in this frame. A
      // demand loop that no handler asked for a frame draws nothing. While
      // `scheduled` is still set, that ask does not schedule a second frame.
      if (renderer) events.deliverMoves()
      scheduled = false
      // Also when a handler unmounted this canvas.
      if (!renderer || precompile()) return
      // The phases, a flush() after each, then the draw.
      if (ticking()) loop.tick(now, draw)
      else if (starting) draw()
    } catch (error) {
      fail(error)
      return
    }
    framesRun++
    lastFrameAt = clock()
    if (starting) {
      starting.firstFrame ??= now
      if (now - starting.firstFrame >= gpuSettleMs) {
        healthy = true
        settle()
        release()
      }
    }
    if (wanted()) schedule()
  }

  // A prop change, a resize, or useThree().invalidate().
  const stopInvalidate = loop.onInvalidate(schedule)

  const start = async (): Promise<void> => {
    // Without an adapter three falls back to WebGL without saying so, and
    // then fails on a canvas that already has a WebGPU context. So the
    // choice is made here, before any renderer touches the canvas.
    const powerPreference = options.powerPreference ?? "high-performance"
    let gpuAdapter: GPUAdapter | null = null
    let why = "this browser has no navigator.gpu"
    if (options.gpu) {
      why = "navigator.gpu.requestAdapter() returned null, so the GPU is blocked or unavailable"
      try {
        gpuAdapter = await options.gpu.requestAdapter({ powerPreference })
      } catch (error) {
        why = `navigator.gpu.requestAdapter() failed: ${messageOf(error)}`
      }
    }
    if (stopped) return
    const webgl = !gpuAdapter
    if (webgl && options.fallback !== "webgl2") throw new TigaError("TIGA_E009", why)
    // A WebGL 2 start uses the same GPU, so it goes through the same reset
    // guard, under one name: WebGL gives no adapter to tell GPUs apart.
    let name = gpuAdapter ? adapterName(gpuAdapter) : webglAdapterName
    await admit(name)
    if (stopped) return
    const defaults: RendererDefaults = {
      canvas,
      antialias: true,
      alpha: true,
      powerPreference,
      ...(webgl ? { forceWebGL: true } : {}),
    }
    const next = await (options.createRenderer?.(defaults) ?? new WebGPURenderer(defaults))
    if (typeof (next as WebGPURenderer | undefined)?.init !== "function") {
      const made = next as { isWebGLRenderer?: boolean } | undefined
      throw new TigaError(
        "TIGA_E026",
        made?.isWebGLRenderer ? "three's WebGLRenderer" : (made?.constructor.name ?? String(made)),
      )
    }
    const drawsWebGPU = (): boolean =>
      (next.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
    // A driver reset (a Windows TDR, say) loses the device and the canvas goes
    // blank. Set before init(), because a device can be lost while it is made.
    next.onDeviceLost = (info) => {
      // Nothing of a stopped canvas may hold back the next start.
      if (stopped) return
      // "destroyed" is a dispose() or device.destroy(), not the driver. And a
      // browser takes WebGL contexts away for its own reasons (a phone's page
      // in the background, too many canvases), so there only a loss in the
      // first seconds, when a hang shows, counts as a reset.
      if (info.reason !== "destroyed" && (drawsWebGPU() || starting)) {
        const lost = resetLog.load()
        lost.resets[name] = clock()
        delete lost.starting
        resetLog.save(lost)
        starting = undefined
      }
      fail(
        new TigaError(
          "TIGA_E010",
          `${info.reason ?? "unknown reason"}, ${info.message} (adapter: ${name})`,
        ),
      )
    }
    try {
      // A no-op when a factory already awaited it.
      await next.init()
    } catch (error) {
      // three falls back to WebGL when it gets no device. No WebGL either: its
      // error is a TypeError about null, which says nothing.
      if (drawsWebGPU()) throw error
      if (gpuAdapter) why = `${name} gave no device`
      throw new TigaError("TIGA_E009", `${why}; WebGL 2 did not start either: ${messageOf(error)}`)
    }
    // Disposed only once init() is done: stop() during init() leaves it to here.
    if (stopped) return discard(next)
    if (!webgl && !drawsWebGPU()) {
      // An adapter answered but gave no device, so three moved to WebGL by itself.
      if (options.fallback !== "webgl2") {
        discard(next)
        throw new TigaError("TIGA_E009", `three's WebGPURenderer fell back to WebGL on ${name}`)
      }
      settle()
      name = webglAdapterName
      try {
        await admit(name)
      } catch (error) {
        discard(next)
        throw error
      }
      if (stopped) return discard(next)
    }
    renderer = next
    // A new renderer has no size yet, whatever the last one was fitted to.
    sizedTo = ""
    stopResize = adapter.onResize(resize)
    resize()
    options.onCreated?.({
      renderer: next,
      scene,
      camera: cameraOf(),
      backend: drawsWebGPU() ? "webgpu" : "webgl2",
    })
    // The first frame, whatever the mode: changes made before the renderer
    // existed asked for frames that could not run.
    schedule()
  }

  start().catch(fail)
  return stop
}

/**
 * A WebGPU canvas whose children are Tiga JSX.
 *
 * ```tsx
 * <Canvas camera={camera} background="#14161c">
 *   <mesh>
 *     <boxGeometry />
 *     <meshStandardMaterial color="orange" />
 *   </mesh>
 * </Canvas>
 * ```
 *
 * Components inside it can call useFrame() and useThree() from `solid-tiga`.
 * Start-up and device errors (TIGA_E009, TIGA_E010), and errors thrown by
 * frame callbacks, go to the nearest `<Errored>`, which also unmounts the canvas.
 */
export function Canvas(props: CanvasProps): SolidElement {
  let background = ""
  let attributes: readonly (string | undefined)[] = []
  const dress = (): void => {
    const [className, id, label] = attributes
    canvas.style.background = background
    canvas.className = className ?? ""
    setAttribute(canvas, "id", id)
    setAttribute(canvas, "aria-label", label)
  }
  let canvas = makeCanvas()

  // The background shows through the transparent clear, before the first
  // frame too, so a reload does not flash a second colour.
  createRenderEffect(
    () => props.background,
    (value) => {
      background = backgroundStyle(value)
      dress()
    },
  )

  createRenderEffect(
    () => [props.class, props.id, props["aria-label"]] as const,
    (values) => {
      attributes = values
      dress()
    },
  )

  const settings = createCanvasSettings(props, {
    deviceDpr: () => globalThis.devicePixelRatio ?? 1,
  })
  const { scene, loop, tiga } = settings
  const state = tiga.state

  // render() makes a Solid root owned by this component. It must run in the
  // body: onSettled may not create reactive roots. withTiga() lets useFrame()
  // and useThree() in the children reach this canvas. Without the <Loading>,
  // a file the scene loads would defer the mount of the app's root: the page
  // around the canvas, and the canvas element itself, until the file landed.
  const root = rootOf(scene)
  // Demand mode: anything Tiga changes in the scene asks for a frame.
  observeRootFor(root, loop)
  render(
    withTiga(
      state,
      withDevtools(
        state,
        () =>
          createComponent(Loading, {
            get fallback() {
              return props.loading
            },
            get children() {
              return props.children
            },
          }) as unknown as TigaElement,
      ),
    ),
    root,
  )

  // An Error, wrapped so the signal stores it rather than calling it.
  const [failure, setFailure] = createSignal<{ error: unknown } | undefined>(undefined)

  let stopStart = noop
  const begin = (): void => {
    const adapter = createWebAdapter(canvas)
    stopStart = startCanvas({
      canvas,
      disposableCanvas: true,
      adapter,
      gpu: "gpu" in navigator ? navigator.gpu : undefined,
      scene,
      camera: settings.camera,
      size: () => ({
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        dpr: tiga.dpr(),
      }),
      loop,
      state: tiga,
      createRenderer: settings.createRenderer,
      fallback: props.fallback,
      onCreated: (created) => {
        settings.attach(created.renderer)
        props.onCreated?.(created)
      },
      onPointerMissed: (input) => props.onPointerMissed?.(input),
      resetLog: storageGpuResetLog(),
      onError: (error) => {
        settings.detach()
        setFailure({ error })
      },
    })
  }
  onSettled(() => {
    begin()
    const stopDeviceDpr = watchDeviceDpr(() => settings.deviceDprChanged())
    return () => {
      stopDeviceDpr()
      stopStart()
    }
  })

  // <Errored>'s reset() runs this again with the failure still set: that is
  // the retry ("Try anyway"), so start again. On a new canvas: the old one
  // keeps the context it had, and gives neither another kind nor a lost one back.
  let thrown: { error: unknown } | undefined
  const view = (): HTMLCanvasElement => {
    const failed = failure()
    if (failed && failed !== thrown) {
      thrown = failed
      throw failed.error
    }
    if (failed) {
      canvas = makeCanvas()
      dress()
      queueMicrotask(() => {
        setFailure(undefined)
        begin()
      })
    }
    return canvas
  }
  // Solid calls a function it is given as an element; its Element type leaves functions out.
  return view as unknown as SolidElement
}

function makeCanvas(): HTMLCanvasElement {
  const made = document.createElement("canvas")
  made.style.display = "block"
  made.style.width = "100%"
  made.style.height = "100%"
  // Pointer and touch input goes to the scene, not to page scrolling.
  made.style.touchAction = "none"
  return made
}

function setAttribute(element: Element, name: string, value: string | undefined): void {
  if (value === undefined) element.removeAttribute(name)
  else element.setAttribute(name, value)
}
