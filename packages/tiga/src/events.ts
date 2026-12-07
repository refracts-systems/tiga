import { flush } from "solid-js"
import {
  Raycaster,
  Vector2,
  type Camera,
  type Face,
  type Intersection,
  type Object3D,
  type Ray,
  type Vector3,
} from "three"
import type { EventName } from "./event-names.ts"
import type { TigaPointerInput } from "./platform.ts"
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
//   nothing.

/** What a handler receives. */
export interface ThreeEvent<T = Object3D> {
  /** "click", "pointerdown", "pointerover" and so on. */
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
  /** The pointer in normalized device coordinates, -1 to 1. */
  pointer: Vector2
  pointerId: number
  pointerType: TigaPointerInput["pointerType"]
  /** Surface pixels from the top left corner. */
  x: number
  y: number
  buttons: number
  /** Stop this event: no ancestors, no objects behind. */
  stopPropagation(): void
  readonly stopped: boolean
}

export interface EventsOptions {
  scene: Object3D
  camera: () => Camera
  /** The surface size in the same pixels as the input. */
  size: () => { width: number; height: number }
  /** A click hit no object with an onClick. */
  onPointerMissed?: (input: TigaPointerInput) => void
  /** Written in place with the pointer in normalized device coordinates: useThree().pointer. */
  pointer?: Vector2 | undefined
  /** Pixels the pointer may move between down and up and still click. Default 6. */
  clickDistance?: number
}

export interface TigaEvents {
  /** Feed one pointer input. Handlers run synchronously, with a flush() after. */
  handle(input: TigaPointerInput): void
}

interface Target {
  instance: Instance
  hit: Intersection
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
}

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

/** Create the event system for one scene. <Canvas> and renderTest() each make one. */
export function createEvents(options: EventsOptions): TigaEvents {
  const { scene } = options
  const clickDistance = options.clickDistance ?? 6
  const raycaster = new Raycaster()
  const pointer = options.pointer ?? new Vector2()
  // Per pointer: what is hovered, and whether it stopped propagation on enter.
  const hovered = new Map<number, Map<Instance, boolean>>()
  const downs = new Map<number, Down>()

  const intersect = (input: TigaPointerInput): Intersection[] => {
    const { width, height } = options.size()
    if (width === 0 || height === 0) return []
    pointer.set((input.x / width) * 2 - 1, -(input.y / height) * 2 + 1)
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

  /** From each hit up to the scene, every Instance with a handler, once, nearest first. */
  const targetsOf = (hits: Intersection[]): Target[] => {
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
    return targets
  }

  const makeEvent = (
    name: EventName,
    input: TigaPointerInput,
    hits: Intersection[],
    state: { stopped: boolean },
  ) => {
    return (instance: Instance, hit: Intersection | undefined): ThreeEvent => ({
      type: domType[name],
      object: hit?.object ?? instance.object,
      eventObject: instance.object,
      point: hit?.point,
      distance: hit?.distance,
      uv: hit?.uv,
      face: hit?.face,
      intersections: hits,
      ray: raycaster.ray,
      pointer: pointer.clone(),
      pointerId: input.pointerId,
      pointerType: input.pointerType,
      x: input.x,
      y: input.y,
      buttons: input.buttons,
      stopPropagation() {
        state.stopped = true
      },
      get stopped() {
        return state.stopped
      },
    })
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

  /** Over and enter for new targets, move for all, out and leave for the ones left behind. */
  /**
   * Out and leave for what the pointer left, then over and enter for what it
   * reached, then move. An object that stopped propagation when it was
   * entered keeps hiding the objects behind it until the pointer leaves it.
   */
  const hover = (input: TigaPointerInput, targets: Target[], hits: Intersection[]): void => {
    const before = hovered.get(input.pointerId) ?? new Map<Instance, boolean>()
    const under = new Set(targets.map((target) => target.instance))
    leave(input, before, under, hits)
    const now = new Map<Instance, boolean>()
    const state = { stopped: false }
    const over = makeEvent("onPointerOver", input, hits, state)
    const enter = makeEvent("onPointerEnter", input, hits, state)
    const move = makeEvent("onPointerMove", input, hits, state)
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

  const click = (input: TigaPointerInput, targets: Target[], hits: Intersection[]): void => {
    const down = downs.get(input.pointerId)
    downs.delete(input.pointerId)
    if (!down || Math.hypot(input.x - down.x, input.y - down.y) > clickDistance) return
    const clicked = deliver("onClick", targets, input, hits, down.targets)
    // onPointerMissed on an object: a click landed, and not on this object.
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
    if (![...clicked].some((instance) => instance.handlers.onClick)) {
      options.onPointerMissed?.(input)
    }
  }

  return {
    handle(input) {
      flush()
      if (input.type === "leave" || input.type === "cancel") {
        const before = hovered.get(input.pointerId)
        hovered.delete(input.pointerId)
        downs.delete(input.pointerId)
        if (before) leave(input, before, new Set(), [])
        flush()
        return
      }
      const hits = intersect(input)
      const targets = targetsOf(hits)
      hover(input, targets, hits)
      if (input.type === "down") {
        const reached = deliver("onPointerDown", targets, input, hits)
        // Every target under the pointer may click, not only the ones that
        // had an onPointerDown.
        for (const { instance } of targets) reached.add(instance)
        downs.set(input.pointerId, { x: input.x, y: input.y, targets: reached })
      } else if (input.type === "up") {
        deliver("onPointerUp", targets, input, hits)
        click(input, targets, hits)
      }
      flush()
    },
  }
}
