import type { FrameLoop } from "./loop.ts"

/**
 * The frame running now. Its own module, so shader nodes and the renderer can
 * read it without importing the loop.
 */
export const ticking: {
  /** The loop whose tick() is on the stack: three calls a TSL node's update from inside it. */
  loop: FrameLoop | undefined
  /** Frames started, by every loop. */
  frames: number
} = { loop: undefined, frames: 0 }
