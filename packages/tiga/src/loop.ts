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
import { ticking } from "./ticking.ts"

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

/** Why a frame was asked for. */
export type FrameRequestReason =
  /** The first frame: the scene has never been drawn. */
  | { kind: "start" }
  /** `loop.mode` changed. */
  | { kind: "mode" }
  /** Tiga changed the scene: a prop set, a node inserted or removed, a plugin's `node.changed()`. */
  | { kind: "change"; change: "prop" | "insert" | "remove" | "plugin"; tag: string; prop?: string }
  /** `invalidate()`: from app code, or from a platform with a `source` such as `"resize"`. */
  | { kind: "invalidate"; source?: string }
  /** A callback with `autoInvalidate` ran, so it asked for the next frame. */
  | { kind: "keepAlive"; callback: string }
  /** A callback with `autoInvalidate` was subscribed. */
  | { kind: "subscribe"; callback: string }
  /** A shader drawn this frame uses `time` or `deltaTime` from solid-tiga/tsl. */
  | { kind: "shader"; node: string }
  /** A `useCompute()` pass ran this frame: its `name`, or where it is. */
  | { kind: "compute"; pass: string }
  /** A paused `useFrame` was turned back on. */
  | { kind: "resume"; callback: string }

/** One ask for a frame, as `trace()` reports it. */
export interface FrameRequest {
  reason: FrameRequestReason
  /** Asked for while a frame ran (a frame callback, or a flush inside one), not between frames. */
  inFrame: boolean
}

/** Options for `invalidate()`. */
export interface InvalidateOptions {
  /** Frames to ask for. Default 1. */
  frames?: number
  /** Names the caller in frame traces: `invalidate() for orbit`. */
  source?: string
}

/** Turn `invalidate()`'s argument into the loop's frames and reason. */
export function invalidateArgs(
  arg: number | InvalidateOptions | undefined,
): [frames: number | undefined, reason: FrameRequestReason | undefined] {
  if (arg === undefined || typeof arg === "number") return [arg, undefined]
  return [
    arg.frames,
    arg.source === undefined ? undefined : { kind: "invalidate", source: arg.source },
  ]
}

/** What `trace()` reports after each frame: the asks that led to it. */
export interface FrameRecord {
  /** The frame's number, as `state.frame` was while it ran. */
  frame: number
  /** `state.time` of the frame, in seconds. */
  time: number
  mode: FrameLoopMode
  /**
   * Every ask since the previous frame started, coalesced ones included, in
   * order. Empty in `"always"` mode when nothing asked. At most
   * `maxTracedRequests`; `dropped` counts the rest.
   */
  requests: FrameRequest[]
  dropped: number
}

/** Longest `delta` of the first frame after a demand loop rested, in seconds. */
const restDelta = 1 / 60

/** Most asks one `FrameRecord` lists. */
export const maxTracedRequests = 256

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
  /**
   * True while a `render` subscriber draws, so tick() skips the default draw.
   * @internal For platform packages.
   */
  readonly takenOver: boolean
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
  invalidate(frames?: number, reason?: FrameRequestReason): void
  /** Frames asked for and not run yet. tick() takes one at its start. */
  readonly pending: number
  /** Call `listener` on every invalidate(). Returns a function that stops it. */
  onInvalidate(listener: () => void): () => void
  /**
   * Call `listener` after every frame with why it ran. Costs nothing while
   * no one listens. The listener gets plain data: don't write signals the
   * scene reads from it, or the trace itself keeps a demand loop awake.
   * Returns a function that stops it.
   */
  trace(listener: (record: FrameRecord) => void): () => void
  /** True while a `trace()` listener is attached. */
  readonly tracing: boolean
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
  /** Where it was subscribed, in dev: read only to name an unnamed callback in a trace. */
  site: Error | undefined
  /** labelOf(), once a trace asked for it. */
  label: string | undefined
}

// Call sites cost a stack capture per subscribe, so only dev builds keep them.
const captureSites: boolean = process.env.NODE_ENV !== "production"

// Frames that belong to the frame loop, Solid or a bundler, not to the app.
const internalFrame =
  /solid-tiga|packages[\\/]tiga[\\/](?:src|dist)[\\/]|@solidjs|solid-js|node_modules|node:internal|<anonymous>/

/** The first stack frame of `error` in app code, such as `Spin (src/props.jsx:22:3)`. */
export function callSite(error: Error | undefined): string | undefined {
  const lines = error?.stack?.split("\n").slice(1) ?? []
  for (const line of lines) {
    const text = line.trim().replace(/^at /, "")
    if (text && !internalFrame.test(text)) return text
  }
  return undefined
}

/** How a trace names a callback: its `name`, else where it was subscribed. */
export const callbackLabel = (name: string | undefined, site: Error | undefined): string =>
  name ?? callSite(site) ?? "(unnamed callback)"

const labelOf = (subscriber: Subscriber): string =>
  (subscriber.label ??= callbackLabel(subscriber.name, subscriber.site))

/** An Error that records where a callback was subscribed, in dev builds. */
export const subscribedHere = (): Error | undefined =>
  captureSites ? new Error("subscribed here") : undefined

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
  // A demand loop ran its last frame with nothing pending: the time until the
  // next one is a rest, not a slow frame.
  let rested = false
  let count = 0
  let mode: FrameLoopMode = options.mode ?? "always"
  // One frame to start with: the scene has never been drawn.
  let pending = 1
  const listeners = new Set<() => void>()
  const tracers = new Set<(record: FrameRecord) => void>()
  let requests: FrameRequest[] = []
  let dropped = 0
  let inFrame = false

  const note = (reason: FrameRequestReason): void => {
    if (requests.length < maxTracedRequests) requests.push({ reason, inFrame })
    else dropped++
  }

  const run = (phase: FramePhase, frame: FrameState): void => {
    // A copy: a callback may unsubscribe itself, or mount something that subscribes.
    for (const subscriber of (phases.get(phase) ?? []).slice()) {
      if (active(subscriber)) subscriber.callback(frame)
    }
    // Signal writes from this phase reach three before the next phase reads it.
    flush()
  }

  const invalidate = (frames = 1, reason?: FrameRequestReason): void => {
    // Before the coalesce below: a second ask in the same frame is still a reason.
    if (tracers.size > 0) note(reason ?? { kind: "invalidate" })
    // As a raw event listener it gets the event: anything but a number means one frame.
    const wanted = Number.isNaN(Number(frames)) ? 1 : Math.floor(Number(frames))
    const next = Math.max(pending, Math.min(60, Math.max(1, wanted)))
    // Coalesce: N prop updates in one flush share one ask when pending is set.
    if (next === pending) return
    pending = next
    for (const listener of listeners) listener()
  }

  const loop: FrameLoop = {
    get state() {
      return state
    },

    get mode() {
      return mode
    },
    set mode(next) {
      if (next === mode) return
      mode = next
      invalidate(1, { kind: "mode" })
    },

    get takenOver() {
      return (phases.get("render")?.length ?? 0) > 0
    },

    get pending() {
      return pending
    },

    invalidate,

    onInvalidate(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    get tracing() {
      return tracers.size > 0
    },

    trace(listener) {
      tracers.add(listener)
      return () => {
        tracers.delete(listener)
        if (tracers.size === 0) {
          requests = []
          dropped = 0
        }
      }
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
        // V8 formats the stack only when it is read: cheap until a trace names it.
        site: given.autoInvalidate ? subscribedHere() : undefined,
        label: undefined,
      }
      const current = phases.get(phase) ?? []
      // Throws before anything changes when the new edges make a cycle.
      phases.set(phase, order([...current, subscriber], phase))
      if (subscriber.autoInvalidate) {
        keepAlive.add(subscriber)
        if (active(subscriber)) {
          invalidate(
            1,
            tracers.size > 0 ? { kind: "subscribe", callback: labelOf(subscriber) } : undefined,
          )
        }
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
      // The asks that led here; asks from now on lead to the next frame.
      const asked = requests
      const askedDropped = dropped
      requests = []
      dropped = 0
      if (tracers.size > 0 && state.frame === 0)
        asked.unshift({ reason: { kind: "start" }, inFrame: false })
      start ??= now
      const elapsed = state.frame === 0 ? 0 : Math.max(0, (now - last) / 1000)
      // Else `rotation.y += delta` jumps by however long the loop rested.
      state.delta = rested ? Math.min(elapsed, restDelta) : elapsed
      state.time = (now - start) / 1000
      last = now
      // A new frame may ask for another; drop the previous flush's coalesce.
      clearChangeBatch()
      // Writes made between frames (DOM events, timers) land before input reads.
      flush()
      const frame = state.frame
      // From here on, an ask comes from the frame itself.
      inFrame = true
      const outer = ticking.loop
      ticking.loop = loop
      ticking.frames++
      try {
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

        if (loop.takenOver) run("render", state)
        else draw()

        state.frame++
        // After every phase, so a callback that unmounted itself this frame
        // no longer counts. A trace names every one, not only the first.
        if (mode === "demand")
          for (const subscriber of keepAlive) {
            if (!active(subscriber)) continue
            if (tracers.size === 0) {
              invalidate()
              break
            }
            invalidate(1, { kind: "keepAlive", callback: labelOf(subscriber) })
          }
      } finally {
        // Even when a callback threw: later asks come from outside a frame.
        inFrame = false
        ticking.loop = outer
        rested = mode === "demand" && pending === 0
      }
      if (tracers.size > 0) {
        const record: FrameRecord = {
          frame,
          time: state.time,
          mode,
          requests: asked,
          dropped: askedDropped,
        }
        // A tracer may stop itself while it runs: iterate a snapshot.
        for (const tracer of Array.from(tracers)) tracer(record)
      }
    },
  }
  return loop
}
