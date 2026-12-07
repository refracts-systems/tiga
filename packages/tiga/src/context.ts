import { createComponent, createContext, onCleanup, useContext } from "solid-js"
import type { Camera, Scene } from "three"
import type { WebGPURenderer } from "three/webgpu"
import { TigaError } from "./errors.ts"
import type { FrameCallback } from "./frame.ts"
import type { TigaElement } from "./jsx.ts"
import type { FrameLoop, SubscribeOptions } from "./loop.ts"

// What a scene's components can reach: the scene, its camera, the renderer and
// the frame loop. <Canvas> and renderTest() provide it around their children.

export interface TigaState {
  scene: Scene
  camera: Camera
  /** Undefined until the renderer has started. */
  readonly renderer: WebGPURenderer | undefined
  loop: FrameLoop
  /**
   * Ask for a frame in `frameloop="demand"` (the same as loop.invalidate()).
   * Prop changes ask on their own; call it after changing a three object
   * directly, such as `mesh.rotation.y += delta` or an OrbitControls "change".
   */
  invalidate(frames?: number): void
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

/** The scene, camera, renderer and frame loop of the enclosing <Canvas>. */
export function useThree(): TigaState {
  return stateFor("useThree()")
}

/**
 * Run `callback` every frame while the calling component is mounted.
 *
 * `options` is a phase name or `{ phase, priority }`; the default phase is
 * `"update"`. A `"render"` callback takes over drawing from <Canvas>.
 */
export function useFrame(
  callback: FrameCallback,
  options?: SubscribeOptions["phase"] | SubscribeOptions,
): void {
  const state = stateFor("useFrame()")
  const subscribe = typeof options === "string" ? { phase: options } : options
  onCleanup(state.loop.subscribe(callback, subscribe))
}

// Solid 2's useContext() throws its own error when no provider is above the
// caller, and returns the default (undefined) in some owner-less calls. Both
// mean the same thing here.
function stateFor(hook: string): TigaState {
  let state: TigaState | undefined
  try {
    state = useContext(TigaContext)
  } catch {
    state = undefined
  }
  if (!state) throw new TigaError("TIGA_E011", hook)
  return state
}
