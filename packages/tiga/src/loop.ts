import { flush } from "solid-js"
import { framePhases, type FrameCallback, type FramePhase, type FrameState } from "./frame.ts"

// The frame loop: five phases per frame, a flush() after each phase and after
// each fixed step. The loop owns no clock and no renderer. A platform calls
// tick() from its own frame callback (requestAnimationFrame, a NativeScript
// view, a test's advance()) and passes the default draw, so the same loop runs
// in a browser, on a device and in Node.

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
      start ??= now
      state.delta = state.frame === 0 ? 0 : Math.max(0, (now - last) / 1000)
      state.time = (now - start) / 1000
      last = now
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
