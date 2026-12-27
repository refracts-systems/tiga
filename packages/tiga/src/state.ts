import { createRenderEffect, createSignal } from "solid-js"
import { Vector2, Vector3, type Camera, type Scene } from "three"
import type { WebGPURenderer } from "three/webgpu"
import type { TigaState } from "./context.ts"
import { invalidateArgs, type FrameLoop } from "./loop.ts"

// The state useThree() returns, built in one place for every platform:
// <Canvas>, renderTest() and, later, NativeScript. Size, viewport and dpr are
// accessors backed by signals, so `const { size } = useThree()` keeps working
// after destructuring and `size().width` in JSX follows a resize. The pointer
// is a Vector2 that the event system writes in place, and the clock follows
// the frame loop's time, as R3F's state.pointer and state.clock do.

/** A fixed pixel ratio, or `[min, max]` to clamp the device's. R3F's default is `[1, 2]`. */
export type Dpr = number | [min: number, max: number]

/** The drawing surface in CSS pixels. */
export interface Size {
  width: number
  height: number
  top: number
  left: number
}

/** The camera's view in world units, at `distance` from the target (the origin by default). */
export interface Viewport {
  width: number
  height: number
  /** Screen pixels per world unit. */
  factor: number
  /** From the camera to the target. */
  distance: number
  aspect: number
  /** The resolved pixel ratio. */
  dpr: number
}

/** Frame time from the loop; deterministic under renderTest(). three's Clock is deprecated since r183. */
export interface TigaClock {
  /** Seconds since the loop's first frame. */
  readonly elapsedTime: number
  /** Seconds between the last two frames. */
  readonly delta: number
  getElapsedTime(): number
  getDelta(): number
}

/** Clamp the device ratio into `[min, max]`, or use a fixed number. */
export function calculateDpr(dpr: Dpr, device: number): number {
  return Array.isArray(dpr) ? Math.min(Math.max(dpr[0], device), dpr[1]) : dpr
}

const origin = new Vector3()
const scratch = new Vector3()

/**
 * The camera's view at `target`, in world units: what fills the screen at that
 * distance. An orthographic camera divides the pixel size by its zoom.
 */
export function getCurrentViewport(
  camera: Camera,
  size: Pick<Size, "width" | "height">,
  dpr = 1,
  target: Vector3 = origin,
): Viewport {
  const { width, height } = size
  const aspect = height === 0 ? 0 : width / height
  const distance = camera.getWorldPosition(scratch).distanceTo(target)
  const ortho = camera as Camera & { isOrthographicCamera?: boolean; zoom: number }
  if (ortho.isOrthographicCamera) {
    return {
      width: width / ortho.zoom,
      height: height / ortho.zoom,
      factor: 1,
      distance,
      aspect,
      dpr,
    }
  }
  const fov = ((camera as Camera & { fov?: number }).fov ?? 50) * (Math.PI / 180)
  const h = 2 * Math.tan(fov / 2) * distance
  const w = h * aspect
  return { width: w, height: h, factor: w === 0 ? 0 : width / w, distance, aspect, dpr }
}

export interface TigaStateOptions {
  scene: Scene
  /** The camera, or an accessor when the platform can swap it. */
  camera: Camera | (() => Camera)
  loop: FrameLoop
  /** The renderer once it exists. */
  renderer: () => WebGPURenderer | undefined
  /**
   * Default `[1, 2]`. An accessor is followed: useThree() has the new ratio in
   * the flush that changed it. setDpr() holds until the accessor changes again.
   * Needs an owner.
   */
  dpr?: Dpr | (() => Dpr)
  /** The device's pixel ratio, read when dpr is resolved. Default 1. */
  deviceDpr?: () => number
}

/** What a platform keeps to drive the state it hands to withTiga(). */
export interface TigaStateController {
  state: TigaState
  /** The surface was resized: update size, then the viewport follows. */
  setSize(width: number, height: number, top?: number, left?: number): void
  /** The resolved pixel ratio, current even before the next flush. Not reactive. */
  dpr: () => number
  /** Called after setDpr() changes the ratio, so the platform resizes the renderer. */
  onDpr(listener: () => void): () => void
  /** Stop following the loop's clock. */
  dispose(): void
}

/** Build the state useThree() returns. Platforms call this; apps do not. */
export function createTigaState(options: TigaStateOptions): TigaStateController {
  const { scene, loop } = options
  const camera =
    typeof options.camera === "function" ? options.camera : () => options.camera as Camera
  const device = options.deviceDpr ?? (() => 1)
  const [size, setSizeSignal] = createSignal<Size>(
    { width: 0, height: 0, top: 0, left: 0 },
    {
      equals: (a, b) =>
        a.width === b.width && a.height === b.height && a.top === b.top && a.left === b.left,
    },
  )
  // Solid 2 holds a signal write until the next flush, and the platform
  // resizes right after setDpr(): it reads `current`, JSX reads the signal.
  const source = options.dpr ?? [1, 2]
  // An accessor may wait for an async memo, so it is not read here.
  let current = calculateDpr(typeof source === "function" ? [1, 2] : source, device())
  const [dpr, setDprSignal] =
    typeof source === "function"
      ? createSignal(() => calculateDpr(source(), device()))
      : createSignal(current)
  const listeners = new Set<() => void>()
  const apply = (resolved: number): void => {
    if (resolved === current) return
    current = resolved
    for (const listener of listeners) listener()
  }
  if (typeof source === "function") createRenderEffect(dpr, apply)

  let elapsed = 0
  let delta = 0
  const clock: TigaClock = {
    get elapsedTime() {
      return elapsed
    },
    get delta() {
      return delta
    },
    getElapsedTime: () => elapsed,
    getDelta: () => delta,
  }
  // First in the first phase, so every callback reads this frame's time.
  const stopClock = loop.subscribe(
    (frame) => {
      elapsed = frame.time
      delta = frame.delta
    },
    { phase: "input", priority: Number.NEGATIVE_INFINITY },
  )

  const state: TigaState = {
    scene,
    get camera() {
      return camera()
    },
    loop,
    get renderer() {
      return options.renderer()
    },
    get backend() {
      const renderer = options.renderer()
      if (!renderer) return undefined
      return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
        ? "webgpu"
        : "webgl2"
    },
    invalidate: (arg) => loop.invalidate(...invalidateArgs(arg)),
    size,
    viewport: () => getCurrentViewport(camera(), size(), dpr()),
    pointer: new Vector2(),
    clock,
    setDpr(next) {
      const resolved = calculateDpr(next, device())
      if (resolved === current) return
      setDprSignal(resolved)
      apply(resolved)
    },
  }

  return {
    state,
    dpr: () => current,
    setSize(width, height, top = 0, left = 0) {
      setSizeSignal({ width, height, top, left })
    },
    onDpr(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose: stopClock,
  }
}
