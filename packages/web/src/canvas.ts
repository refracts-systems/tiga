import { createRenderEffect, createSignal, onSettled, untrack } from "solid-js"
import {
  createEvents,
  createFrameLoop,
  observeRoot,
  render,
  rootOf,
  TigaError,
  withTiga,
  type FrameLoop,
  type FrameLoopMode,
  type PlatformAdapter,
  type SurfaceSize,
  type TigaElement,
  type TigaPointerInput,
} from "solid-tiga"
import { Color, PerspectiveCamera, Scene, type Camera, type ColorRepresentation } from "three"
import { WebGPURenderer } from "three/webgpu"
import { createWebAdapter } from "./adapter.ts"
import {
  adapterName,
  gpuResetBlockMs,
  gpuSettleMs,
  memoryGpuResetLog,
  storageGpuResetLog,
  type GpuResetLog,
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
}

export interface CanvasProps {
  /** Tiga JSX: the scene's contents. */
  children?: TigaElement
  /** Camera to render with. Default: perspective, 50° fov, at z = 5, looking at the origin. */
  camera?: Camera
  /** Scene background. Default: none, so the page shows through. */
  background?: ColorRepresentation
  /**
   * `"always"` (default) draws every display frame. `"demand"` draws only when
   * a prop changed, a node was added or removed, the canvas resized, or
   * `useThree().invalidate()` was called; a still scene costs no GPU time.
   */
  frameloop?: FrameLoopMode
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
  adapter: Pick<PlatformAdapter, "requestFrame" | "onResize" | "onPointer">
  /** `navigator.gpu`; undefined when the browser has no WebGPU. */
  gpu: GPU | undefined
  scene: Scene
  camera: Camera
  /** The canvas size in CSS pixels, and the device pixel ratio. */
  size: () => SurfaceSize
  /** The loop whose tick() runs each platform frame. Default: a new one. */
  loop?: FrameLoop
  /** Default: `new WebGPURenderer({ canvas, antialias: true })`. */
  createRenderer?: (canvas: HTMLCanvasElement) => WebGPURenderer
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
   * Called with TIGA_E009, TIGA_E010, or whatever init() or a frame callback
   * threw. The loop has stopped by then.
   */
  onError: (error: unknown) => void
}

const noop = (): void => {}

/**
 * Start a renderer and a frame loop on a canvas. Returns a function that stops
 * the loop and disposes the renderer; it is safe to call before start-up ends.
 */
export function startCanvas(options: StartCanvasOptions): () => void {
  const { canvas, adapter, scene, camera } = options
  const loop = options.loop ?? createFrameLoop()
  let renderer: WebGPURenderer | undefined
  let stopped = false
  let stopFrame = noop
  let stopResize = noop
  // A frame is requested and has not run yet.
  let scheduled = false
  const resetLog = options.resetLog ?? memoryGpuResetLog()
  const clock = options.now ?? Date.now
  // Set while this start is in its first gpuSettleMs of frames.
  let starting: { adapter: string; firstFrame: number | undefined } | undefined
  const settle = (): void => {
    if (!starting) return
    starting = undefined
    const state = resetLog.load()
    delete state.starting
    resetLog.save(state)
  }
  // Pointer events need no renderer: raycasting runs on the CPU.
  const events = createEvents({
    scene,
    camera: () => camera,
    size: options.size,
    onPointerMissed: (input) => options.onPointerMissed?.(input),
  })
  const stopPointer = adapter.onPointer((input) => {
    try {
      events.handle(input)
    } catch (error) {
      fail(error)
    }
  })

  const stop = (): void => {
    // A clean stop, or a failure that was not a reset: not a hang.
    settle()
    stopped = true
    stopFrame()
    stopResize()
    stopPointer()
    stopInvalidate()
    renderer?.dispose()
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
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    if (camera instanceof PerspectiveCamera) {
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    loop.invalidate()
  }

  const draw = (): void => renderer?.render(scene, camera)

  // In demand mode a frame runs only while one is pending. A start that has
  // not settled keeps drawing anyway: the reset guard needs gpuSettleMs of
  // frames to know the GPU survived, or the next load blocks it (TIGA_E015).
  const wanted = (): boolean => loop.mode === "always" || loop.pending > 0 || starting !== undefined

  const schedule = (): void => {
    if (scheduled || stopped || !renderer) return
    scheduled = true
    stopFrame = adapter.requestFrame(frame)
  }

  const frame = (now: number): void => {
    scheduled = false
    if (!renderer) return
    try {
      // The phases, a flush() after each, then the draw.
      if (wanted()) loop.tick(now, draw)
    } catch (error) {
      fail(error)
      return
    }
    if (starting) {
      starting.firstFrame ??= now
      if (now - starting.firstFrame >= gpuSettleMs) settle()
    }
    if (wanted()) schedule()
  }

  // A prop change, a resize, or useThree().invalidate().
  const stopInvalidate = loop.onInvalidate(schedule)

  const start = async (): Promise<void> => {
    // Without an adapter three falls back to WebGL without saying so, and
    // then fails on a canvas that already has a WebGPU context.
    if (!options.gpu) throw new TigaError("TIGA_E009", "this browser has no navigator.gpu")
    const gpuAdapter = await options.gpu.requestAdapter()
    if (!gpuAdapter) {
      throw new TigaError(
        "TIGA_E009",
        "navigator.gpu.requestAdapter() returned null, so the GPU is blocked or unavailable",
      )
    }
    if (stopped) return
    const name = adapterName(gpuAdapter)
    // An adapter that reset recently, or a start the page never finished
    // (it died while the GPU was busy), waits for the user.
    const state = resetLog.load()
    if (state.starting) {
      state.resets[state.starting.adapter] = state.starting.time
      delete state.starting
    }
    const last = state.resets[name]
    const time = clock()
    if (last !== undefined && time - last < gpuResetBlockMs) {
      resetLog.save(state)
      const minutes = Math.max(1, Math.round((time - last) / 60_000))
      throw new TigaError("TIGA_E015", `${name} reset ${minutes} min ago`)
    }
    state.starting = { adapter: name, time }
    resetLog.save(state)
    starting = { adapter: name, firstFrame: undefined }
    const next = options.createRenderer?.(canvas) ?? new WebGPURenderer({ canvas, antialias: true })
    await next.init()
    // Disposed only once init() is done: stop() during init() leaves it to here.
    if (stopped) return next.dispose()
    if (!(next.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
      next.dispose()
      throw new TigaError("TIGA_E009", `three's WebGPURenderer fell back to WebGL on ${name}`)
    }
    renderer = next
    // A driver reset (a Windows TDR, say) loses the device and the canvas goes blank.
    next.onDeviceLost = (info) => {
      // "destroyed" is a dispose() or device.destroy(), not the driver.
      if (info.reason !== "destroyed") {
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
    stopResize = adapter.onResize(resize)
    resize()
    options.onCreated?.({ renderer: next, scene, camera })
    // The first frame, whatever the mode: changes made before the renderer
    // existed asked for frames that could not run.
    schedule()
  }

  start().catch(fail)
  return stop
}

function defaultCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(50, 1, 0.1, 1000)
  camera.position.set(0, 0, 5)
  camera.lookAt(0, 0, 0)
  return camera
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
export function Canvas(props: CanvasProps): () => HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.style.display = "block"
  canvas.style.width = "100%"
  canvas.style.height = "100%"
  // Pointer and touch input goes to the scene, not to page scrolling.
  canvas.style.touchAction = "none"

  createRenderEffect(
    () => [props.class, props.id, props["aria-label"]] as const,
    ([className, id, label]) => {
      canvas.className = className ?? ""
      setAttribute(canvas, "id", id)
      setAttribute(canvas, "aria-label", label)
    },
  )

  const loop = createFrameLoop({ mode: untrack(() => props.frameloop) ?? "always" })
  createRenderEffect(
    () => props.frameloop,
    (mode) => {
      loop.mode = mode ?? "always"
    },
  )

  const scene = new Scene()
  createRenderEffect(
    () => props.background,
    (background) => {
      scene.background = background === undefined ? null : new Color(background)
      loop.invalidate()
    },
  )
  // The camera is read once: swapping cameras is not supported yet.
  const camera = untrack(() => props.camera) ?? defaultCamera()

  let renderer: WebGPURenderer | undefined
  const state = {
    scene,
    camera,
    loop,
    invalidate: (frames?: number) => loop.invalidate(frames),
    get renderer() {
      return renderer
    },
  }

  // render() makes a Solid root owned by this component. It must run in the
  // body: onSettled may not create reactive roots. withTiga() lets useFrame()
  // and useThree() in the children reach this canvas.
  const root = rootOf(scene)
  // Demand mode: anything Tiga changes in the scene asks for a frame.
  observeRoot(root, () => loop.invalidate())
  render(
    withTiga(state, () => props.children as TigaElement),
    root,
  )

  // An Error, wrapped so the signal stores it rather than calling it.
  const [failure, setFailure] = createSignal<{ error: unknown } | undefined>(undefined)

  onSettled(() => {
    const adapter = createWebAdapter(canvas)
    return startCanvas({
      canvas,
      adapter,
      gpu: "gpu" in navigator ? navigator.gpu : undefined,
      scene,
      camera,
      size: () => ({
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        dpr: globalThis.devicePixelRatio ?? 1,
      }),
      loop,
      onCreated: (created) => {
        renderer = created.renderer
        props.onCreated?.(created)
      },
      onPointerMissed: (input) => props.onPointerMissed?.(input),
      resetLog: storageGpuResetLog(),
      onError: (error) => {
        renderer = undefined
        setFailure({ error })
      },
    })
  })

  return () => {
    const failed = failure()
    if (failed) throw failed.error
    return canvas
  }
}

function setAttribute(element: Element, name: string, value: string | undefined): void {
  if (value === undefined) element.removeAttribute(name)
  else element.setAttribute(name, value)
}
