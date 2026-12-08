import { flush } from "solid-js"
import {
  framePhases,
  type FrameCallback,
  type FrameLoopMode,
  type FramePhase,
  type FrameState,
} from "./frame.ts"
import { clearChangeBatch } from "./renderer.ts"

// The frame loop: five phases per frame, a flush() after each phase and after
// each fixed step. The loop owns no clock and no renderer. A platform calls
// tick() from its own frame callback (requestAnimationFrame, a NativeScript
// view, a test's advance()) and passes the default draw, so the same loop runs
// in a browser, on a device and in Node.
//
// In "demand" mode the loop also counts the frames something asked for. A
// prop change in the scene, a resize or invalidate() asks for one; the
// platform runs tick() only while frames are pending. The loop never
// schedules frames itself: onInvalidate() tells the platform to.

export interface SubscribeOptions {
  /** Default `"update"`. */
  phase?: FramePhase
  /** Lower runs first within a phase. Default 0; ties run in subscription order. */
  priority?: number
}

export interface FrameLoop {
  /**
   * Run `callback` every frame in its phase. Returns a function that stops it.
   * A `render` subscriber takes over drawing: the default draw is skipped while
   * one exists.
   */
  subscribe(callback: FrameCallback, options?: SubscribeOptions): () => void
  /**
   * Run one frame. `now` is the platform's timestamp in milliseconds, such as
   * requestAnimationFrame's; `draw` is the default render.
   */
  tick(now: number, draw: () => void): void
  /** The state passed to the last frame's callbacks. */
  readonly state: Readonly<FrameState>
  /**
   * `"always"` runs a frame on every platform frame; `"demand"` only when one
   * was asked for. Setting it asks for a frame.
   */
  mode: FrameLoopMode
  /**
   * Ask for `frames` more frames (default 1, at most 60). Repeated calls before
   * a frame do not add up: three calls ask for one frame, not three. Tiga calls
   * it for every prop change and every node added or removed under a root, so
   * call it yourself only after changing a three object directly.
   */
  invalidate(frames?: number): void
  /** Frames asked for and not run yet. tick() takes one at its start. */
  readonly pending: number
  /** Call `listener` on every invalidate(). Returns a function that stops it. */
  onInvalidate(listener: () => void): () => void
}

export interface FrameLoopOptions {
  /** Seconds per `fixed` step. Default 1/60. */
  fixedStep?: number
  /**
   * Most `fixed` steps in one frame. After a long pause (a background tab, a
   * breakpoint) the rest of the backlog is dropped instead of run all at once.
   * Default 5.
   */
  maxFixedSteps?: number
  /** Default `"always"`. */
  mode?: FrameLoopMode
}

interface Subscriber {
  callback: FrameCallback
  priority: number
  order: number
}

export function createFrameLoop(options: FrameLoopOptions = {}): FrameLoop {
  const fixedStep = options.fixedStep ?? 1 / 60
  const maxFixedSteps = options.maxFixedSteps ?? 5
  const phases = new Map<FramePhase, Subscriber[]>(framePhases.map((phase) => [phase, []]))
  const state: FrameState = { time: 0, delta: 0, frame: 0 }
  let start: number | undefined
  let last = 0
  let backlog = 0
  let order = 0
  let mode: FrameLoopMode = options.mode ?? "always"
  // One frame to start with: the scene has never been drawn.
  let pending = 1
  const listeners = new Set<() => void>()

  const run = (phase: FramePhase, frame: FrameState): void => {
    // A copy: a callback may unsubscribe itself, or mount something that subscribes.
    for (const subscriber of (phases.get(phase) ?? []).slice()) subscriber.callback(frame)
    // Signal writes from this phase reach three before the next phase reads it.
    flush()
  }

  return {
    get state() {
      return state
    },

    get mode() {
      return mode
    },
    set mode(next) {
      if (next === mode) return
      mode = next
      this.invalidate()
    },

    get pending() {
      return pending
    },

    invalidate(frames = 1) {
      const next = Math.max(pending, Math.min(60, Math.max(1, Math.floor(frames))))
      // Coalesce: N prop updates in one flush share one ask when pending is set.
      if (next === pending) return
      pending = next
      for (const listener of listeners) listener()
    },

    onInvalidate(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    subscribe(callback, { phase = "update", priority = 0 } = {}) {
      const list = phases.get(phase) ?? []
      const subscriber: Subscriber = { callback, priority, order: order++ }
      list.push(subscriber)
      list.sort((a, b) => a.priority - b.priority || a.order - b.order)
      return () => {
        const index = list.indexOf(subscriber)
        if (index !== -1) list.splice(index, 1)
      }
    },

    tick(now, draw) {
      // Taken at the start, so a change made during this frame (a signal
      // written in useFrame) asks for the next one.
      if (pending > 0) pending--
      start ??= now
      state.delta = state.frame === 0 ? 0 : Math.max(0, (now - last) / 1000)
      state.time = (now - start) / 1000
      last = now
      // A new frame may ask for another; drop the previous flush's coalesce.
      clearChangeBatch()
      // Writes made between frames (DOM events, timers) land before input reads.
      flush()

      run("input", state)

      backlog += state.delta
      let steps = 0
      const fixed: FrameState = { ...state, delta: fixedStep }
      // The epsilon keeps 0.15 - 0.1 + 0.05 (0.0999…) from missing a step.
      while (backlog >= fixedStep - 1e-9 && steps < maxFixedSteps) {
        run("fixed", fixed)
        backlog -= fixedStep
        steps++
      }
      if (steps === maxFixedSteps) backlog = 0

      run("update", state)
      run("late", state)

      if (phases.get("render")?.length) run("render", state)
      else draw()

      state.frame++
    },
  }
}
