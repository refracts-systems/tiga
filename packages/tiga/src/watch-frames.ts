// Finds a demand loop that keeps drawing a scene that doesn't change.
//
// A demand loop that never rests is not a bug by itself: a useFrame that
// turns a mesh keeps it awake on purpose. The bug is a loop that keeps
// itself awake while nothing on screen moves, such as a useFrame that only
// counts frames and leaves autoInvalidate on. So the watcher looks for frames
// asked for only from inside earlier frames, for `after` seconds, and then
// compares what the scene looks like twice, `sample` seconds apart. Equal
// samples mean the frames drew the same picture again.
//
// It sees transforms, visibility, materials and lights. A change it can't
// see (a TSL uniform, a texture drawn into) looks like no change, so the
// report says what kept the loop awake and leaves the verdict to you. The
// exceptions are `time` and useCompute() from solid-tiga/tsl: they say that they
// ran, so those frames count as moving.

import type { Camera, Object3D } from "three"
import type { FrameLoop, FrameRecord, FrameRequestReason } from "./loop.ts"

/** A demand loop that drew the same picture for `seconds`. */
export interface WastedFramesReport {
  /** Frames drawn since the loop last rested. */
  frames: number
  /** Seconds since the loop last rested. */
  seconds: number
  /**
   * The callbacks whose `autoInvalidate` asked for those frames, most first:
   * their `name`, or where they were subscribed.
   */
  keptAwakeBy: { callback: string; frames: number }[]
  /** Every other reason those frames were asked for, most first. */
  reasons: { reason: string; count: number }[]
}

export interface WatchFramesOptions {
  loop: FrameLoop
  /** The scene the loop draws. */
  scene: Object3D
  /** The camera it draws with, when it is not in the scene. */
  camera?: () => Camera | undefined
  /** Seconds a loop may keep itself awake before its frames are compared. Default 2. */
  after?: number
  /** Seconds between the two pictures compared. Default 0.5. */
  sample?: number
  /** Called once per episode, when the frames turn out the same. */
  onReport: (report: WastedFramesReport) => void
}

/** A short text for a reason, as reports list them. */
export function describeReason(reason: FrameRequestReason): string {
  switch (reason.kind) {
    case "change":
      return reason.prop === undefined
        ? `${reason.change} <${reason.tag}>`
        : `<${reason.tag}> ${reason.prop}`
    case "invalidate":
      return reason.source === undefined ? "invalidate()" : `invalidate() for ${reason.source}`
    case "keepAlive":
    case "subscribe":
    case "resume":
      return `${reason.kind} ${reason.callback}`
    case "shader":
      return `${reason.node} in a shader`
    case "compute":
      return `compute ${reason.pass}`
    default:
      return reason.kind
  }
}

type Versioned = { version?: number }
type ColorLike = { r: number; g: number; b: number }

const isTexture = (value: unknown): value is Versioned =>
  typeof value === "object" &&
  value !== null &&
  (value as { isTexture?: boolean }).isTexture === true

/**
 * What the scene looks like, as numbers: equal samples, same picture. Reads
 * world matrices, visibility, buffer and texture versions, instance counts,
 * draw ranges, material values and lights. Pass `camera` when it is not in
 * the scene. Meant for a sample every half second, not every frame.
 */
export function sceneSample(scene: Object3D, camera?: Camera): number[] {
  const out: number[] = []
  const color = (value: ColorLike | undefined): void => {
    if (value && typeof value.r === "number") out.push(value.r, value.g, value.b)
  }
  const visit = (object: Object3D): void => {
    out.push(object.visible ? 1 : 0, ...object.matrixWorld.elements)
    const holder = object as Object3D & {
      geometry?: {
        attributes?: Record<string, Versioned>
        index?: Versioned | null
        drawRange?: { start: number; count: number }
      }
      material?: unknown
      count?: number
      instanceMatrix?: Versioned
      instanceColor?: Versioned | null
      intensity?: number
      color?: ColorLike
      morphTargetInfluences?: number[]
    }
    if (typeof holder.count === "number") out.push(holder.count)
    out.push(holder.instanceMatrix?.version ?? -1, holder.instanceColor?.version ?? -1)
    if (typeof holder.intensity === "number") out.push(holder.intensity)
    color(holder.color)
    if (holder.morphTargetInfluences) out.push(...holder.morphTargetInfluences)
    const geometry = holder.geometry
    if (geometry) {
      for (const attribute of Object.values(geometry.attributes ?? {}))
        out.push(attribute.version ?? 0)
      out.push(geometry.index?.version ?? -1)
      if (geometry.drawRange) out.push(geometry.drawRange.start, geometry.drawRange.count)
    }
    const materials = Array.isArray(holder.material) ? holder.material : [holder.material]
    for (const material of materials) {
      if (!material || typeof material !== "object") continue
      const m = material as Versioned & { opacity?: number; visible?: boolean; color?: ColorLike }
      out.push(m.version ?? 0, m.opacity ?? 1, m.visible === false ? 0 : 1)
      color(m.color)
      // Maps and other textures: a video or canvas texture bumps its version.
      for (const value of Object.values(m)) if (isTexture(value)) out.push(value.version ?? 0)
    }
  }
  scene.traverse(visit)
  if (camera && camera.parent === null) {
    visit(camera)
    out.push(...camera.projectionMatrix.elements)
  }
  return out
}

const sameSample = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]))

const tally = (counts: Map<string, number>, key: string): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1)
}

const sorted = (counts: Map<string, number>): [string, number][] =>
  [...counts].toSorted((a, b) => b[1] - a[1])

/**
 * Watch `loop` for a demand loop that keeps drawing the same picture, and
 * call `onReport` once per episode. Traces the loop while it runs. Returns a
 * function that stops it.
 */
export function watchWastedFrames(options: WatchFramesOptions): () => void {
  const after = options.after ?? 2
  const sample = options.sample ?? 0.5
  let start: number | undefined
  let frames = 0
  let reported = false
  let lastSample: { time: number; values: number[] } | undefined
  const keptAwake = new Map<string, number>()
  const reasons = new Map<string, number>()

  const reset = (): void => {
    start = undefined
    frames = 0
    reported = false
    lastSample = undefined
    keptAwake.clear()
    reasons.clear()
  }

  const onFrame = (record: FrameRecord): void => {
    // Only a demand loop rests, and only a frame nobody outside it asked for
    // is the loop keeping itself awake. A shader on `time` and a compute pass
    // make a new picture each frame, which the samples below can't see.
    const selfAsked =
      record.mode === "demand" &&
      record.requests.length > 0 &&
      record.requests.every((request) => request.inFrame) &&
      !record.requests.some(({ reason }) => reason.kind === "shader" || reason.kind === "compute")
    if (!selfAsked) {
      reset()
      return
    }
    start ??= record.time
    frames++
    for (const { reason } of record.requests) {
      if (reason.kind === "keepAlive") tally(keptAwake, reason.callback)
      else tally(reasons, describeReason(reason))
    }
    if (reported || record.time - start < after) return
    if (lastSample && record.time - lastSample.time < sample) return
    const values = sceneSample(options.scene, options.camera?.())
    if (lastSample && !sameSample(lastSample.values, values)) {
      // The picture moves: these frames were worth drawing. Count afresh.
      start = record.time
      frames = 0
      keptAwake.clear()
      reasons.clear()
    } else if (lastSample) {
      reported = true
      options.onReport({
        frames,
        seconds: record.time - start,
        keptAwakeBy: sorted(keptAwake).map(([callback, count]) => ({ callback, frames: count })),
        reasons: sorted(reasons).map(([reason, count]) => ({ reason, count })),
      })
      return
    }
    lastSample = { time: record.time, values }
  }

  return options.loop.trace(onFrame)
}
