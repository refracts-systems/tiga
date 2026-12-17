import { flush } from "solid-js"
import {
  framePhases,
  type FrameCallback,
  type FrameLoopMode,
  type FramePhase,
  type FrameState,
} from "./frame.ts"
import { TigaError } from "./errors.ts"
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
//
// Within a phase, callbacks run by name order first (`after` / `before`),
// then by priority, then in subscription order. A name nobody has yet is
// ignored until a subscriber takes it.

export interface SubscribeOptions {
  /** Default `"update"`. */
  phase?: FramePhase
  /** Lower runs first within a phase. Default 0; ties run in subscription order. */
  priority?: number
  /** A key that other callbacks in the same phase can order themselves against. */
  name?: string
  /** Run after the callbacks with these names. Wins over priority. */
  after?: string | readonly string[]
  /** Run before the callbacks with these names. Wins over priority. */
  before?: string | readonly string[]
  /**
   * Skip the callback while this returns false. A paused callback asks for
   * no frames. useFrame() takes a signal or an async memo here; a raw
   * subscribe() reads it outside any tracking scope, so give it a plain
   * function there.
   */
  running?: () => boolean
  /**
   * In demand mode, ask for the next frame after every frame this callback
   * ran in, so code that changes three objects directly keeps drawing.
   * Default false here; useFrame() defaults it to true outside `render`.
   */
  autoInvalidate?: boolean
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
  name: string | undefined
  after: readonly string[]
  before: readonly string[]
  running: (() => boolean) | undefined
  autoInvalidate: boolean
}

const list = (keys: string | readonly string[] | undefined): readonly string[] =>
  keys === undefined ? [] : typeof keys === "string" ? [keys] : keys

const active = (subscriber: Subscriber): boolean => subscriber.running?.() ?? true

/**
 * Orders one phase: by priority and subscription order, then moved so every
 * `after` / `before` edge holds. Throws TIGA_E020 on a cycle.
 */
function order(subscribers: Subscriber[], phase: FramePhase): Subscriber[] {
  const base = subscribers.toSorted((a, b) => a.priority - b.priority || a.order - b.order)
  if (!base.some((s) => s.after.length > 0 || s.before.length > 0)) return base
  const named = (key: string): Subscriber[] => base.filter((s) => s.name === key)
  // first[i] holds what must run before base[i].
  const first = new Map<Subscriber, Set<Subscriber>>(base.map((s) => [s, new Set()]))
  for (const s of base) {
    for (const key of s.after)
      for (const other of named(key)) if (other !== s) first.get(s)?.add(other)
    for (const key of s.before)
      for (const other of named(key)) if (other !== s) first.get(other)?.add(s)
  }
  const sorted: Subscriber[] = []
  const left = base.slice()
  while (left.length > 0) {
    // The earliest in base order whose dependencies already ran.
    const index = left.findIndex((s) => [...(first.get(s) ?? [])].every((d) => sorted.includes(d)))
    if (index === -1) {
      const names = left.map((s) => s.name ?? "(unnamed)").join(", ")
      throw new TigaError("TIGA_E020", `the ${phase} callbacks ${names} wait on each other`)
    }
    sorted.push(...left.splice(index, 1))
  }
  return sorted
}

export function createFrameLoop(options: FrameLoopOptions = {}): FrameLoop {
  const fixedStep = options.fixedStep ?? 1 / 60
  const maxFixedSteps = options.maxFixedSteps ?? 5
  const phases = new Map<FramePhase, Subscriber[]>(framePhases.map((phase) => [phase, []]))
  // Callbacks that keep a demand loop drawing, in any phase.
  const keepAlive = new Set<Subscriber>()
  const state: FrameState = { time: 0, delta: 0, frame: 0 }
  let start: number | undefined
  let last = 0
  let backlog = 0
  let count = 0
  let mode: FrameLoopMode = options.mode ?? "always"
  // One frame to start with: the scene has never been drawn.
  let pending = 1
  const listeners = new Set<() => void>()

  const run = (phase: FramePhase, frame: FrameState): void => {
    // A copy: a callback may unsubscribe itself, or mount something that subscribes.
    for (const subscriber of (phases.get(phase) ?? []).slice()) {
      if (active(subscriber)) subscriber.callback(frame)
    }
    // Signal writes from this phase reach three before the next phase reads it.
    flush()
  }

  const invalidate = (frames = 1): void => {
    const next = Math.max(pending, Math.min(60, Math.max(1, Math.floor(frames))))
    // Coalesce: N prop updates in one flush share one ask when pending is set.
    if (next === pending) return
    pending = next
    for (const listener of listeners) listener()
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
      invalidate()
    },

    get pending() {
      return pending
    },

    invalidate,

    onInvalidate(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    subscribe(callback, given = {}) {
      const phase = given.phase ?? "update"
      const subscriber: Subscriber = {
        callback,
        priority: given.priority ?? 0,
        order: count++,
        name: given.name,
        after: list(given.after),
        before: list(given.before),
        running: given.running,
        autoInvalidate: given.autoInvalidate ?? false,
      }
      const current = phases.get(phase) ?? []
      // Throws before anything changes when the new edges make a cycle.
      phases.set(phase, order([...current, subscriber], phase))
      if (subscriber.autoInvalidate) {
        keepAlive.add(subscriber)
        if (active(subscriber)) invalidate()
      }
      return () => {
        keepAlive.delete(subscriber)
        const remaining = (phases.get(phase) ?? []).filter((s) => s !== subscriber)
        phases.set(phase, order(remaining, phase))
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
      // After every phase, so a callback that unmounted itself this frame
      // no longer counts.
      if (mode === "demand")
        for (const subscriber of keepAlive) {
          if (active(subscriber)) {
            invalidate()
            break
          }
        }
    },
  }
}
