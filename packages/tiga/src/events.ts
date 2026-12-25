import { flush } from "solid-js"
import { clearChangeBatch } from "./renderer.ts"
import {
  Raycaster,
  Vector2,
  Vector3,
  type Camera,
  type Face,
  type Intersection,
  type Object3D,
  type Ray,
} from "three"
import type { EventName } from "./event-names.ts"
import type { TigaNativeEvent, TigaPointerInput } from "./platform.ts"
import { instanceOf, interactive, type Instance } from "./renderer.ts"

// Pointer events for Tiga elements: onClick={...} on a mesh. A platform
// adapter supplies pointer input in surface pixels; this file turns it into a
// ray from the camera, intersects the objects that have handlers, and calls
// the handlers from the nearest hit outwards.
//
// - Only objects with a handler are raycast, with their descendants, so a
//   handler on a <primitive> or a group fires for any mesh inside it.
// - Each hit walks up three's parent chain, so a hit on a mesh inside a loaded
//   model reaches the handler on the model's <primitive>.
// - As in R3F, an event reaches every object under the pointer, nearest first,
//   and each ancestor with a handler once. stopPropagation() stops both the
//   walk up and the objects behind.
// - A click is a down and an up on the same object with the pointer moved
//   less than `clickDistance` pixels, so dragging orbit controls selects
//   nothing. Double click and context menu come from the platform, and as in
//   R3F reach only objects that were under the pointer at its last down.
// - Wheel, double click and context menu change no hover state.
// - Moves can wait: a platform that passes onMoveWaiting gets one move per
//   pointer per frame, the last one, when it calls deliverMoves(). Any other
//   input delivers the waiting moves first, so the order holds.
// - An object that calls event.target.setPointerCapture(event.pointerId) gets
//   that pointer's events even when the ray misses it, and keeps its hover,
//   until it releases or the pointer goes up or is cancelled. Then it gets
//   onLostPointerCapture.
//
// Handlers run synchronously with a flush() before and after, so a signal a
// handler writes (a hover color, or a guess from createOptimistic inside an
// action) reaches three before the next frame. Tiga never awaits what a
// handler returns: a rejected action is the handler's to catch.

/** The capture methods R3F puts on event.target, bound to the object whose handler runs. */
export interface PointerCaptureTarget {
  setPointerCapture(pointerId: number): void
  releasePointerCapture(pointerId: number): void
  hasPointerCapture(pointerId: number): boolean
}

/** What a handler receives. */
export interface ThreeEvent<T = Object3D> {
  /** "click", "pointerdown", "wheel", "dblclick", "contextmenu" and so on. */
  type: string
  /** The object the ray hit: a mesh, possibly deep inside eventObject. */
  object: Object3D
  /** The object whose handler is running. */
  eventObject: T
  /** Undefined for out, leave and missed events, which have no hit. */
  point: Vector3 | undefined
  distance: number | undefined
  uv: Vector2 | undefined
  face: Face | null | undefined
  /** Every hit under the pointer, nearest first. */
  intersections: Intersection[]
  ray: Ray
  camera: Camera
  /** The pointer unprojected at NDC depth 0, in world space, as in R3F. */
  unprojectedPoint: Vector3
  /** The pointer in normalized device coordinates, -1 to 1. */
  pointer: Vector2
  pointerId: number
  pointerType: TigaPointerInput["pointerType"]
  /** Surface pixels from the top left corner. */
  x: number
  y: number
  buttons: number
  /** The button that changed: 0 main, 2 secondary. */
  button: number
  /** Modifier keys held, for multi-select and the like. */
  shiftKey: boolean
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  /**
   * Pixels from the last pointer down, for click, double click and context
   * menu; 0 for every other event. As in R3F.
   */
  delta: number
  /** Wheel distance; 0 for other events. */
  deltaX: number
  deltaY: number
  /**
   * On a move: every move the platform sent since the last one delivered,
   * oldest first, this one included. In <Canvas> a handler gets one move per
   * frame, so a drawing app reads the points between from here, in surface
   * pixels. Empty for other events.
   */
  coalesced: readonly TigaPointerInput[]
  /** The platform's event: a DOM PointerEvent, MouseEvent or WheelEvent on the web. */
  nativeEvent: TigaNativeEvent
  /** Pointer capture for eventObject. */
  target: PointerCaptureTarget
  currentTarget: PointerCaptureTarget
  /** Stop this event: no ancestors, no objects behind. */
  stopPropagation(): void
  readonly stopped: boolean
}

export interface EventsOptions {
  scene: Object3D
  camera: () => Camera
  /** The surface size in the same pixels as the input. */
  size: () => { width: number; height: number }
  /** A click, double click or context menu hit no object with that handler. */
  onPointerMissed?: (input: TigaPointerInput) => void
  /** Written in place with the pointer in normalized device coordinates: useThree().pointer. */
  pointer?: Vector2 | undefined
  /** Pixels the pointer may move between down and up and still click. Default 6. */
  clickDistance?: number
  /** The platform's capture, so input keeps coming after the pointer leaves the surface. */
  capturePointer?: ((pointerId: number) => void) | undefined
  releasePointer?: ((pointerId: number) => void) | undefined
  /**
   * A handler ran for this input. A platform asks its loop for a frame here,
   * so a handler that moves an object directly (`e.object.position.y += 1`)
   * is drawn in frameloop="demand" too. A prop it set asks for one anyway.
   */
  onHandled?: (() => void) | undefined
  /**
   * Hold moves until deliverMoves(), instead of a raycast for each: a mouse can
   * send ten in one frame. Called for every move held; the platform asks for a
   * frame here, and calls deliverMoves() at its start, before the loop's
   * phases. Left out, a move is delivered at once.
   */
  onMoveWaiting?: (() => void) | undefined
}

export interface TigaEvents {
  /**
   * Feed one pointer input. Handlers run synchronously, with a flush() after,
   * except for a move under `onMoveWaiting`.
   */
  handle(input: TigaPointerInput): void
  /** Deliver the last waiting move of each pointer. Does nothing when none waits. */
  deliverMoves(): void
  /** A move waits for deliverMoves(). */
  readonly moveWaiting: boolean
}

interface Target {
  instance: Instance
  hit: Intersection | undefined
}

interface Down {
  x: number
  y: number
  targets: Set<Instance>
}

const domType: Record<EventName, string> = {
  onClick: "click",
  onPointerDown: "pointerdown",
  onPointerUp: "pointerup",
  onPointerMove: "pointermove",
  onPointerOver: "pointerover",
  onPointerOut: "pointerout",
  onPointerEnter: "pointerenter",
  onPointerLeave: "pointerleave",
  onPointerMissed: "pointermissed",
  onPointerCancel: "pointercancel",
  onDoubleClick: "dblclick",
  onContextMenu: "contextmenu",
  onWheel: "wheel",
  onLostPointerCapture: "lostpointercapture",
}

const clickLike = new Set<EventName>(["onClick", "onDoubleClick", "onContextMenu"])

function attachedTo(object: Object3D, root: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (node === root) return true
  }
  return false
}

function visible(object: Object3D, root: Object3D): boolean {
  for (let node: Object3D | null = object; node && node !== root; node = node.parent) {
    if (!node.visible) return false
  }
  return true
}

/** For platforms that pass no event of their own. */
function syntheticEvent(type: string): TigaNativeEvent {
  return { type, preventDefault() {}, stopPropagation() {} }
}

/** Create the event system for one scene. <Canvas> and renderTest() each make one. */
export function createEvents(options: EventsOptions): TigaEvents {
  const { scene } = options
  const clickDistance = options.clickDistance ?? 6
  const raycaster = new Raycaster()
  const pointer = options.pointer ?? new Vector2()
  // Per pointer: what is hovered, and whether it stopped propagation on enter.
  const hovered = new Map<number, Map<Instance, boolean>>()
  // Per pointer: the down a click is waiting for. Cleared by the up.
  const downs = new Map<number, Down>()
  // Per pointer: the last down, kept for double click and context menu,
  // which the platform sends after the up.
  const lastDown = new Map<number, Down>()
  // Per pointer: the objects holding it, with the hit they captured on.
  const captured = new Map<number, Map<Instance, Intersection | undefined>>()
  // Per pointer: the moves since the last one delivered, oldest first.
  const waiting = new Map<number, TigaPointerInput[]>()
  /** A handler ran during the current handle(). */
  let ran = false

  /** Put `pointer` where the input is. False on a surface without a size. */
  const point = (input: TigaPointerInput): boolean => {
    const { width, height } = options.size()
    if (width === 0 || height === 0) return false
    pointer.set((input.x / width) * 2 - 1, -(input.y / height) * 2 + 1)
    return true
  }

  const intersect = (input: TigaPointerInput): Intersection[] => {
    if (!point(input)) return []
    const camera = options.camera()
    // A prop change since the last frame has not reached matrixWorld yet.
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    raycaster.setFromCamera(pointer, camera)
    const roots: Object3D[] = []
    for (const instance of interactive) {
      const object = instance.object as Object3D | undefined
      if (object?.isObject3D && attachedTo(object, scene)) roots.push(object)
    }
    if (roots.length === 0) return []
    // A root inside another root is hit twice: keep the nearest hit per object.
    const seen = new Set<Object3D>()
    return raycaster.intersectObjects(roots, true).filter((hit) => {
      if (seen.has(hit.object) || !visible(hit.object, scene)) return false
      seen.add(hit.object)
      return true
    })
  }

  /**
   * From each hit up to the scene, every Instance with a handler, once,
   * nearest first; then the objects holding this pointer that the ray missed.
   */
  const targetsOf = (hits: Intersection[], pointerId: number): Target[] => {
    const targets: Target[] = []
    const seen = new Set<Instance>()
    for (const hit of hits) {
      for (let node: Object3D | null = hit.object; node && node !== scene; node = node.parent) {
        const instance = instanceOf.get(node)
        if (instance && interactive.has(instance) && !seen.has(instance)) {
          seen.add(instance)
          targets.push({ instance, hit })
        }
      }
    }
    for (const [instance, hit] of captured.get(pointerId) ?? []) {
      if (!seen.has(instance) && interactive.has(instance)) targets.push({ instance, hit })
    }
    return targets
  }

  const release = (pointerId: number, instance: Instance, input: TigaPointerInput): void => {
    const holders = captured.get(pointerId)
    if (!holders?.has(instance)) return
    holders.delete(instance)
    if (holders.size === 0) {
      captured.delete(pointerId)
      options.releasePointer?.(pointerId)
    }
    const lost = makeEvent("onLostPointerCapture", input, [], { stopped: false })
    if (interactive.has(instance))
      instance.handlers.onLostPointerCapture?.(lost(instance, undefined))
  }

  const releaseAll = (input: TigaPointerInput): boolean => {
    const holders = captured.get(input.pointerId)
    if (!holders) return false
    for (const instance of Array.from(holders.keys())) release(input.pointerId, instance, input)
    return true
  }

  const makeEvent = (
    name: EventName,
    input: TigaPointerInput,
    hits: Intersection[],
    state: { stopped: boolean },
    moves?: readonly TigaPointerInput[],
  ) => {
    const camera = options.camera()
    const ndc = pointer.clone()
    const unprojectedPoint = new Vector3(ndc.x, ndc.y, 0).unproject(camera)
    const down = lastDown.get(input.pointerId)
    const delta =
      clickLike.has(name) && down ? Math.round(Math.hypot(input.x - down.x, input.y - down.y)) : 0
    const nativeEvent = input.native ?? syntheticEvent(domType[name])
    const coalesced = name === "onPointerMove" ? (moves ?? [input]) : []
    // Called only for a handler that exists: `handlers.onX?.(make(...))`.
    return (instance: Instance, hit: Intersection | undefined): ThreeEvent => {
      ran = true
      const target: PointerCaptureTarget = {
        setPointerCapture(pointerId) {
          let holders = captured.get(pointerId)
          if (!holders) {
            holders = new Map()
            captured.set(pointerId, holders)
            options.capturePointer?.(pointerId)
          }
          holders.set(instance, hit)
        },
        releasePointerCapture: (pointerId) => release(pointerId, instance, input),
        hasPointerCapture: (pointerId) => captured.get(pointerId)?.has(instance) ?? false,
      }
      return {
        type: domType[name],
        object: hit?.object ?? instance.object,
        eventObject: instance.object,
        point: hit?.point,
        distance: hit?.distance,
        uv: hit?.uv,
        face: hit?.face,
        intersections: hits,
        ray: raycaster.ray,
        camera,
        unprojectedPoint,
        pointer: ndc.clone(),
        pointerId: input.pointerId,
        pointerType: input.pointerType,
        x: input.x,
        y: input.y,
        buttons: input.buttons,
        button: input.button ?? 0,
        shiftKey: input.shiftKey ?? false,
        ctrlKey: input.ctrlKey ?? false,
        altKey: input.altKey ?? false,
        metaKey: input.metaKey ?? false,
        delta,
        deltaX: input.deltaX ?? 0,
        deltaY: input.deltaY ?? 0,
        coalesced,
        nativeEvent,
        target,
        currentTarget: target,
        stopPropagation() {
          state.stopped = true
        },
        get stopped() {
          return state.stopped
        },
      }
    }
  }

  /** Call `name` on each target in order until one stops it. Returns who got it. */
  const deliver = (
    name: EventName,
    targets: Target[],
    input: TigaPointerInput,
    hits: Intersection[],
    only?: Set<Instance>,
  ): Set<Instance> => {
    const state = { stopped: false }
    const event = makeEvent(name, input, hits, state)
    const reached = new Set<Instance>()
    for (const { instance, hit } of targets) {
      if (only && !only.has(instance)) continue
      reached.add(instance)
      instance.handlers[name]?.(event(instance, hit))
      if (state.stopped) break
    }
    return reached
  }

  /**
   * Out and leave for what the pointer left, then over and enter for what it
   * reached, then move. An object that stopped propagation when it was
   * entered keeps hiding the objects behind it until the pointer leaves it.
   */
  const hover = (
    input: TigaPointerInput,
    targets: Target[],
    hits: Intersection[],
    moves?: readonly TigaPointerInput[],
  ): void => {
    const before = hovered.get(input.pointerId) ?? new Map<Instance, boolean>()
    const under = new Set(targets.map((target) => target.instance))
    leave(input, before, under, hits)
    const now = new Map<Instance, boolean>()
    const state = { stopped: false }
    const over = makeEvent("onPointerOver", input, hits, state)
    const enter = makeEvent("onPointerEnter", input, hits, state)
    const move = makeEvent("onPointerMove", input, hits, state, moves)
    for (const { instance, hit } of targets) {
      const stoppedBefore = before.get(instance)
      if (stoppedBefore === undefined) {
        instance.handlers.onPointerOver?.(over(instance, hit))
        instance.handlers.onPointerEnter?.(enter(instance, hit))
      }
      const stoppedOnEnter = stoppedBefore ?? state.stopped
      if (input.type === "move") instance.handlers.onPointerMove?.(move(instance, hit))
      now.set(instance, stoppedOnEnter)
      if (state.stopped || stoppedOnEnter) break
    }
    // Hovered before, still under the pointer, but now behind a stop.
    leave(input, before, new Set(now.keys()), hits)
    hovered.set(input.pointerId, now)
  }

  /** Out and leave for every instance in `before` that is not in `still`. */
  const leave = (
    input: TigaPointerInput,
    before: Map<Instance, boolean>,
    still: Set<Instance>,
    hits: Intersection[],
  ): void => {
    const state = { stopped: false }
    const out = makeEvent("onPointerOut", input, hits, state)
    const left = makeEvent("onPointerLeave", input, hits, state)
    for (const instance of before.keys()) {
      // Unmounted since the last event: its handlers must not run.
      if (still.has(instance) || !interactive.has(instance)) continue
      before.delete(instance)
      instance.handlers.onPointerOut?.(out(instance, undefined))
      instance.handlers.onPointerLeave?.(left(instance, undefined))
    }
  }

  /**
   * A click, double click or context menu: the targets under the last down,
   * then onPointerMissed on every object it missed, and on the canvas when no
   * object took it.
   */
  const clickTo = (
    name: "onClick" | "onDoubleClick" | "onContextMenu",
    down: Down,
    input: TigaPointerInput,
    targets: Target[],
    hits: Intersection[],
  ): void => {
    if (Math.hypot(input.x - down.x, input.y - down.y) > clickDistance) return
    const reached = deliver(name, targets, input, hits, down.targets)
    // onPointerMissed on an object: it landed, and not on this object.
    const under = new Set(targets.map((target) => target.instance))
    const missed = makeEvent("onPointerMissed", input, hits, { stopped: false })
    // A copy: a handler may unmount an object, which edits the set.
    for (const instance of Array.from(interactive)) {
      if (under.has(instance) || !instance.handlers.onPointerMissed) continue
      const object = instance.object as Object3D | undefined
      if (object?.isObject3D && attachedTo(object, scene)) {
        instance.handlers.onPointerMissed(missed(instance, undefined))
      }
    }
    if (![...reached].some((instance) => instance.handlers[name])) {
      options.onPointerMissed?.(input)
    }
  }

  const run = (input: TigaPointerInput, moves?: readonly TigaPointerInput[]): void => {
    ran = false
    try {
      handleInput(input, moves)
    } finally {
      if (ran) options.onHandled?.()
    }
  }

  const deliverMove = (pointerId: number): void => {
    const moves = waiting.get(pointerId)
    const last = moves?.at(-1)
    // Taken out first: a handler that throws must not get the move again.
    waiting.delete(pointerId)
    if (last) run(last, moves)
  }

  const deliverMoves = (): void => {
    for (const pointerId of Array.from(waiting.keys())) deliverMove(pointerId)
  }

  return {
    handle(input) {
      if (input.type !== "move" || !options.onMoveWaiting) {
        deliverMoves()
        run(input)
        return
      }
      // A second button pressed or released during a press comes as a move, as
      // in the DOM: keep one move for each state of the buttons.
      if (waiting.get(input.pointerId)?.at(-1)?.buttons !== input.buttons) {
        deliverMove(input.pointerId)
      }
      const moves = waiting.get(input.pointerId) ?? []
      moves.push(input)
      // To the end: the pointer that moved last is delivered last, and
      // useThree().pointer is where it is.
      waiting.delete(input.pointerId)
      waiting.set(input.pointerId, moves)
      // useThree().pointer needs no raycast, so it does not wait.
      point(input)
      options.onMoveWaiting()
    },
    deliverMoves,
    get moveWaiting() {
      return waiting.size > 0
    },
  }

  function handleInput(input: TigaPointerInput, moves?: readonly TigaPointerInput[]): void {
    clearChangeBatch()
    flush()
    if (input.type === "leave") {
      // An object holding the pointer keeps its hover until it lets go.
      const before = hovered.get(input.pointerId)
      const holders = new Set(captured.get(input.pointerId)?.keys())
      if (before) leave(input, before, holders, [])
      if (holders.size === 0) {
        hovered.delete(input.pointerId)
        downs.delete(input.pointerId)
      }
      flush()
      return
    }
    const hits = intersect(input)
    const targets = targetsOf(hits, input.pointerId)
    switch (input.type) {
      case "wheel":
        deliver("onWheel", targets, input, hits)
        break
      case "dblclick":
      case "contextmenu": {
        const down = lastDown.get(input.pointerId)
        const name = input.type === "dblclick" ? "onDoubleClick" : "onContextMenu"
        if (down) clickTo(name, down, input, targets, hits)
        break
      }
      case "cancel": {
        deliver("onPointerCancel", targets, input, hits)
        downs.delete(input.pointerId)
        releaseAll(input)
        const before = hovered.get(input.pointerId)
        hovered.delete(input.pointerId)
        if (before) leave(input, before, new Set(), [])
        break
      }
      default: {
        hover(input, targets, hits, moves)
        if (input.type === "down") {
          const reached = deliver("onPointerDown", targets, input, hits)
          // Every target under the pointer may click, not only the ones
          // that had an onPointerDown.
          for (const { instance } of targets) reached.add(instance)
          const down = { x: input.x, y: input.y, targets: reached }
          downs.set(input.pointerId, down)
          lastDown.set(input.pointerId, down)
        } else if (input.type === "up") {
          deliver("onPointerUp", targets, input, hits)
          const down = downs.get(input.pointerId)
          downs.delete(input.pointerId)
          // As in the DOM, only the main button clicks; a secondary one
          // makes a context menu instead.
          if (down && (input.button ?? 0) === 0) clickTo("onClick", down, input, targets, hits)
          // Capture ends with the up. A holder the ray misses loses its hover.
          if (releaseAll(input)) hover(input, targetsOf(hits, input.pointerId), hits)
        }
      }
    }
    flush()
  }
}
