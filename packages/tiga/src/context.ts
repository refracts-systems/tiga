import {
  createComponent,
  createContext,
  createEffect,
  getOwner,
  onCleanup,
  runWithOwner,
  useContext,
  type Accessor,
} from "solid-js"
import type { Camera, Scene, Vector2 } from "three"
import type { WebGPURenderer } from "three/webgpu"
import { detachedOwner } from "./detached.ts"
import { TigaError } from "./errors.ts"
import type { FrameCallback } from "./frame.ts"
import type { TigaElement } from "./jsx.ts"
import {
  callbackLabel,
  subscribedHere,
  type FrameLoop,
  type InvalidateOptions,
  type SubscribeOptions,
} from "./loop.ts"
import type { Dpr, Size, TigaClock, Viewport } from "./state.ts"

// What a scene's components can reach: the scene, its camera, the renderer and
// the frame loop. <Canvas> and renderTest() provide it around their children.

export interface TigaState {
  scene: Scene
  /** The camera being drawn with. <Canvas> may swap it: read it where you use it. */
  readonly camera: Camera
  /** Undefined until the renderer has started. */
  readonly renderer: WebGPURenderer | undefined
  /**
   * Which of three's backends draws: "webgpu", or "webgl2" when <Canvas
   * fallback="webgl2"> stepped in. Compute and storage buffers need "webgpu".
   * Undefined until the renderer has started.
   */
  readonly backend: "webgpu" | "webgl2" | undefined
  loop: FrameLoop
  /**
   * Ask for a frame in `frameloop="demand"` (the same as loop.invalidate()).
   * Prop changes ask on their own; call it after changing a three object
   * directly, such as `mesh.rotation.y += delta` or an OrbitControls "change".
   * Pass `{ source: "orbit" }` to name the caller in frame traces.
   */
  invalidate(frames?: number | InvalidateOptions): void
  /**
   * The surface in CSS pixels. An accessor, so it survives destructuring:
   * `const { size } = useThree()`, then `size().width` in JSX or a memo.
   */
  size: Accessor<Size>
  /** The camera's view at the origin in world units, from size, dpr and the camera's fov or zoom. */
  viewport: Accessor<Viewport>
  /** The pointer in normalized device coordinates (-1 to 1), updated in place. Not reactive. */
  pointer: Vector2
  /** The loop's time: `clock.elapsedTime`, `clock.getDelta()`. */
  clock: TigaClock
  /** Set the pixel ratio: a number, or `[min, max]` to clamp the device's. */
  setDpr(dpr: Dpr): void
}

const TigaContext = createContext<TigaState | undefined>(undefined, { name: "Tiga" })

/**
 * Wrap scene code so useThree() and useFrame() inside it reach `state`.
 * For platform packages: <Canvas> and renderTest() call it.
 */
export function withTiga(state: TigaState, code: () => TigaElement): () => TigaElement {
  return () =>
    createComponent(TigaContext, {
      value: state,
      get children() {
        return code()
      },
    }) as unknown as TigaElement
}

/** Something three objects use to send events: controls, a texture, a mixer. */
export interface EventTarget3 {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/**
 * Ask for a frame each time `target` sends `type` (default `"change"`), for
 * things that move the scene without a prop: OrbitControls, TransformControls.
 * Traces name it `invalidate() for OrbitControls change`. Call it while
 * setting up a component or in a ref, inside <Canvas>. In a component it stops
 * when the component unmounts; it also returns a function that stops it.
 */
export function invalidateOn(target: EventTarget3, type = "change", source?: string): () => void {
  const state = stateFor("invalidateOn()")
  const name = source ?? `${target.constructor?.name ?? "object"} ${type}`
  const listener = (): void => state.invalidate({ source: name })
  target.addEventListener(type, listener)
  let stopped = false
  const stop = (): void => {
    if (stopped) return
    stopped = true
    target.removeEventListener(type, listener)
  }
  if (getOwner()) onCleanup(stop)
  return stop
}

/** The scene, camera, renderer and frame loop of the enclosing <Canvas>. */
export function useThree(): TigaState {
  return stateFor("useThree()")
}

/**
 * Run `callback` every frame while the calling component is mounted.
 *
 * `options` is a phase name or `{ phase, priority, name, after, before,
 * running, autoInvalidate }`; the default phase is `"update"`. A `"render"`
 * callback takes over drawing from <Canvas>.
 *
 * In demand mode a mounted useFrame keeps asking for frames, so changing a
 * three object directly in it keeps drawing. Pass `running={signal}` to
 * pause it, or `autoInvalidate: false` when it only writes signals: then the
 * loop stops once they settle.
 */
export function useFrame(
  callback: FrameCallback,
  options?: SubscribeOptions["phase"] | SubscribeOptions,
): void {
  const state = stateFor("useFrame()")
  const given = typeof options === "string" ? { phase: options } : (options ?? {})
  const autoInvalidate = given.autoInvalidate ?? (given.phase ?? "update") !== "render"
  const running = given.running
  // The loop reads `running` every frame, outside any tracking scope, where
  // Solid 2 refuses a pending async value. So the accessor is read here, in
  // an effect, and the loop reads the last value it settled on. Until the
  // first value arrives (an async flag still loading), the callback waits.
  let on = false
  // Where this useFrame was written, so a trace names a resume as it names the frames it keeps.
  const site = running && autoInvalidate && given.name === undefined ? subscribedHere() : undefined
  if (running) {
    createEffect(running, (next) => {
      on = next
      // A paused callback asks for nothing, so an idle demand loop would
      // never notice it resume: ask for a frame when it does.
      if (next && autoInvalidate) {
        state.loop.invalidate(
          1,
          state.loop.tracing
            ? { kind: "resume", callback: callbackLabel(given.name, site) }
            : undefined,
        )
      }
    })
  }
  const subscribe: SubscribeOptions = {
    ...given,
    autoInvalidate,
    ...(running ? { running: () => on } : {}),
  }
  onCleanup(state.loop.subscribe(callback, subscribe))
}

// Solid 2's useContext() throws its own error when no provider is above the
// caller, and returns the default (undefined) in some owner-less calls. Both
// mean the same thing here.
/** The enclosing scene's state, or TIGA_E011 naming `hook`. For Tiga's own hooks. */
export function stateFor(hook: string): TigaState {
  let state: TigaState | undefined
  try {
    state = useContext(TigaContext)
  } catch {
    state = undefined
  }
  const owner = detachedOwner()
  if (!state && owner) state = runWithOwner(owner, () => useContext(TigaContext))
  if (!state) throw new TigaError("TIGA_E011", hook)
  return state
}
