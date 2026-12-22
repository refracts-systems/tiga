// Frame phases, in the order they run each frame. The loop is in ./loop.ts.
//
// Rule: the loop calls flush() after every phase, and after every `fixed`
// step, so a signal written in one phase reaches three.js before the next
// phase reads it. Flushing only before `render` would leave `late` one frame
// behind (the lag reproduced in solid-three#79).

export const framePhases: readonly ["input", "fixed", "update", "late", "render"] = [
  "input",
  "fixed",
  "update",
  "late",
  "render",
]

/**
 * - `input`: once per frame, pointer and keyboard state
 * - `fixed`: 0..n times at a fixed step (default 1/60 s), physics
 * - `update`: once per frame, game logic and animation (the default for useFrame)
 * - `late`: once per frame, follow cameras and constraints
 * - `render`: once per frame, draws; a subscriber here can take over rendering
 */
export type FramePhase = (typeof framePhases)[number]

export interface FrameState {
  /** Seconds since the loop started. */
  time: number
  /**
   * Seconds since the previous frame; for `fixed`, the fixed step. The first
   * frame after a demand loop rested gets at most 1/60, so adding `delta` up
   * never jumps by the length of the rest. `time` does count the rest.
   */
  delta: number
  /** Frames since the loop started. */
  frame: number
}

export type FrameCallback = (state: FrameState) => void

/** `"always"`: a frame on every platform frame. `"demand"`: only when something changed. */
export type FrameLoopMode = "always" | "demand"
