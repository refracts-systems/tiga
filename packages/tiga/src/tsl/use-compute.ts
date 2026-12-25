import { createRenderEffect, getOwner, onCleanup } from "solid-js"
import { instancedArray } from "three/tsl"
import type { ComputeNode, StorageBufferNode } from "three/webgpu"
import { noteNodeSwap } from "../compile-loops.ts"
import { stateFor, useFrame, type TigaState } from "../context.ts"
import { TigaError } from "../errors.ts"
import type { FramePhase } from "../frame.ts"
import type { SubscribeOptions } from "../loop.ts"
import { componentNameOf } from "../renderer.ts"
import { checkPropValues } from "../set-value.ts"
import { ticking } from "../ticking.ts"

// Compute shaders whose buffers and pipelines go with the component. three
// frees neither by itself: a compute node and its buffers stay on the GPU
// until someone calls dispose().

/** Each storage type and the array that can fill it. */
interface StorageArrays {
  float: Float32Array
  int: Int32Array
  uint: Uint32Array
  vec2: Float32Array
  ivec2: Int32Array
  uvec2: Uint32Array
  vec3: Float32Array
  ivec3: Int32Array
  uvec3: Uint32Array
  vec4: Float32Array
  ivec4: Int32Array
  uvec4: Uint32Array
}

export type StorageType = keyof StorageArrays

/** Run every frame, as useFrame() does. Every option but `once` is useFrame's. */
export interface ComputeFrameOptions extends Omit<SubscribeOptions, "phase"> {
  /** Default `"update"`. `"fixed"` runs once per fixed step. */
  phase?: Exclude<FramePhase, "render">
  once?: false
}

/** Run when the component mounts, before anything draws, and again when the compute changes. */
export interface ComputeOnceOptions {
  once: true
  /** Names the compute in frame traces. */
  name?: string
}

export type ComputeOptions = ComputeFrameOptions | ComputeOnceOptions

/** `hook in <Component>`: how errors and traces name a call. */
function place(hook: string): string {
  const component = componentNameOf(getOwner())
  return component ? `${hook} in ${component}` : hook
}

/**
 * Throw TIGA_E024 on three's WebGL 2 backend. It runs compute as transform
 * feedback, where every index means the element's own: reading a neighbour or
 * writing another slot gives wrong numbers and no error.
 */
function needWebGPU(state: TigaState, where: string): void {
  let checked: TigaState["renderer"]
  const check = (): void => {
    if (state.renderer === checked) return
    checked = state.renderer
    if (state.backend === "webgl2") throw new TigaError("TIGA_E024", where)
  }
  check()
  // <Canvas> mounts its children before the renderer has started, and builds
  // another one after a lost device: ask in every frame.
  onCleanup(state.loop.subscribe(check, { phase: "input", priority: -Infinity }))
}

/**
 * A GPU buffer for compute shaders, freed one microtask after the component
 * goes. `count` elements of `type` (default `"float"`), or a typed array with
 * their first values.
 *
 * ```tsx
 * const positions = useStorage(100_000, "vec3")
 * ```
 *
 * It is three's `instancedArray()`: `positions.element(instanceIndex)` in
 * `Fn()` and in materials. The size is fixed. WebGPU only: TIGA_E024 on
 * `<Canvas fallback="webgl2">`.
 */
export function useStorage(count: number | Float32Array): StorageBufferNode<"float">
export function useStorage<T extends StorageType>(
  count: number | StorageArrays[T],
  type: T,
): StorageBufferNode<T>
export function useStorage(
  count: number | StorageArrays[StorageType],
  type: StorageType = "float",
): StorageBufferNode<StorageType> {
  needWebGPU(stateFor("useStorage()"), place("useStorage()"))
  const node = instancedArray(count as number, type as "float")
  // With the elements that draw it, which Tiga disposes one microtask after they go.
  onCleanup(() => queueMicrotask(() => node.value.dispose()))
  return node as unknown as StorageBufferNode<StorageType>
}

/**
 * Run a compute shader while the component is mounted, and free its pipeline
 * after. `build` returns three's compute node:
 *
 * ```tsx
 * useCompute(() => seed(positions).compute(count), { once: true })
 * useCompute(() => step(positions).compute(count), { phase: "fixed", running: playing })
 * ```
 *
 * `once` runs it when the component mounts, before anything draws. Otherwise
 * it runs every frame, in the `"update"` phase unless you name another, and
 * takes useFrame()'s options. In demand mode a running compute keeps the
 * canvas drawing; paused with `running`, it lets it rest.
 *
 * `build` is tracked: a signal read in it, outside `Fn()`, compiles the shader
 * again. Inside `Fn()` it is read once and never followed, because three runs
 * that part later. Give a value that moves to the shader with useUniform().
 */
export function useCompute(build: () => ComputeNode, options: ComputeOptions = {}): void {
  const state = stateFor("useCompute()")
  const where = place("useCompute()")
  needWebGPU(state, where)
  let node: ComputeNode | undefined
  /** The renderer the node last ran on. */
  let ranOn: TigaState["renderer"]
  let asked = -1

  const dispatch = (): void => {
    const { renderer } = state
    if (!node || !renderer) return
    ranOn = renderer
    renderer.compute(node)
  }

  const swaps = {}
  // A render effect, as a prop: its errors reach <Errored>. createEffect() only logs them.
  createRenderEffect(
    () => {
      const built: ComputeNode | undefined = build()
      if (built?.isComputeNode) return built
      throw new TigaError("TIGA_E025", `${where} got ${kindOf(built)}`)
    },
    (next, previous) => {
      if (previous && checkPropValues) noteNodeSwap(swaps, () => where)
      node = next
      if (options.once) {
        ranOn = undefined
        // At once when it can: something mounted during a frame draws in that frame.
        dispatch()
        state.invalidate({ source: options.name ? `${options.name} (${where})` : where })
      }
      return () => {
        node = undefined
        queueMicrotask(() => next.dispose())
      }
    },
  )

  if (options.once) {
    // Before any other callback of the first frame, when the renderer had not started. And again
    // on another renderer, after a lost device: its buffers start from their first values.
    const first = (): void => {
      if (state.renderer !== ranOn) dispatch()
    }
    onCleanup(state.loop.subscribe(first, { phase: "input", priority: -Infinity }))
  } else {
    const { once: _, ...frame } = options
    const { loop } = state
    const run = (): void => {
      dispatch()
      // useFrame() asks for the next frame. This says why: a buffer moved, which
      // watchWastedFrames() can't see. Once per frame, however many fixed steps.
      if (!loop.tracing || loop.mode !== "demand" || frame.autoInvalidate === false) return
      if (asked === ticking.frames) return
      asked = ticking.frames
      loop.invalidate(1, { kind: "compute", pass: options.name ?? where })
    }
    useFrame(run, frame)
  }
}

/** What `build` returned, for an error. Not its JSON: a node graph is huge. */
function kindOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value)
  return `a ${(value as { type?: string }).type ?? value.constructor.name}`
}
