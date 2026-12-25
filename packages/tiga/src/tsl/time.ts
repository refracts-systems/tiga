import { renderGroup, uniform } from "three/tsl"
import type { NodeFrame, UniformNode, WebGPURenderer } from "three/webgpu"
import type { FrameLoop } from "../loop.ts"
import { ticking } from "../ticking.ts"

// three's own `time` reads performance.now() and asks for nothing, so under
// frameloop="demand" a shader that uses it stands still. These read the frame
// loop, and ask it for the next frame each time three updates them: three does
// that only for what it draws, so a culled or unmounted material lets the
// canvas rest.

/** The loop that last drew with a renderer, for a draw outside a frame: a test's render(), a screenshot. */
const loops = new WeakMap<WebGPURenderer, FrameLoop>()

/**
 * The tick a loop was last asked in: one ask per frame, however many materials
 * use a node. Not state.frame, which stays the same after a draw that threw.
 */
const asked = new WeakMap<FrameLoop, number>()

/** The loop that is drawing `frame`, after asking it for one more. */
function follow(frame: NodeFrame, node: string): FrameLoop | undefined {
  const renderer = frame.renderer as WebGPURenderer | null
  const loop = ticking.loop
  if (!loop) return renderer ? loops.get(renderer) : undefined
  if (renderer) loops.set(renderer, loop)
  if (loop.mode === "demand" && asked.get(loop) !== ticking.frames) {
    asked.set(loop, ticking.frames)
    loop.invalidate(1, loop.tracing ? { kind: "shader", node } : undefined)
  }
  return loop
}

/**
 * Seconds since the canvas's first frame, as `useFrame`'s `time`. For shaders
 * that move on their own: `sin(time)`.
 *
 * Under `frameloop="demand"` it keeps the canvas drawing while something on
 * screen uses it. One node works in every canvas, each on its own clock, and
 * renderTest() steps it by a fixed amount. Import it from "solid-tiga/tsl":
 * three's own `time` asks for no frames.
 */
export const time: UniformNode<"float"> = /*@__PURE__*/ uniform(0)
  .setGroup(renderGroup)
  .onRenderUpdate((frame) => follow(frame, "time")?.state.time ?? 0)

/** Seconds since the previous frame, as `useFrame`'s `delta`. Asks for frames as `time` does. */
export const deltaTime: UniformNode<"float"> = /*@__PURE__*/ uniform(0)
  .setGroup(renderGroup)
  .onRenderUpdate((frame) => follow(frame, "deltaTime")?.state.delta ?? 0)
