// Finds GPU resources that left the scene without dispose().
//
// Tiga disposes what it builds: an unmounted <boxGeometry> is freed. What it
// doesn't build is yours: `<mesh geometry={new BoxGeometry()}>`, a texture
// made in a component, a <primitive>'s insides. three keeps those on the GPU
// until someone calls dispose(), and nothing in the scene points at them any
// more, so nobody ever will.
//
// The watcher walks what the scene can reach on every check(): Tiga's element
// tree under the scene and three's own children, with each mesh's geometry,
// materials and their textures, and the scene's background and environment.
// A resource it saw before that is no longer reachable, not disposed, not
// held by a cache (useLoader, markRetained()) and gone for longer than
// `grace` is reported once, with the element and component that last held it.
// It holds resources through WeakRefs, so watching never keeps one alive.

import type { Object3D } from "three"
import { isDefault, isRetained } from "./retained.ts"
import { describeInstance, instanceOf, observeChanges, type Instance } from "./renderer.ts"

type Resource = object & {
  isBufferGeometry?: boolean
  isMaterial?: boolean
  isTexture?: boolean
  type?: string
  name?: string
  addEventListener?: (type: "dispose", listener: () => void) => void
  removeEventListener?: (type: "dispose", listener: () => void) => void
}

/** One resource that left the scene without dispose(). */
export interface LeakEntry {
  /** `"geometry"`, `"material"` or `"texture"`. */
  kind: "geometry" | "material" | "texture"
  /** The three class, such as `BoxGeometry`, with its `name` when it has one. */
  type: string
  /** What last held it: `<mesh> geometry in <Box>`. */
  heldBy: string
  /** Held under `<primitive>`: an object you passed in, so yours to dispose. */
  primitive: boolean
  /** The garbage collector freed the object before dispose() ran, so the renderer's counts never drop for it. */
  collected: boolean
}

export interface LeakReport {
  /** Resources reported for the first time by this check. */
  leaks: LeakEntry[]
  /** Resources the scene reaches now. */
  reachable: number
  /** The renderer's counts now and when watching started, when `memory` was given. */
  memory?: { start: GpuCounts; now: GpuCounts }
}

export interface GpuCounts {
  geometries: number
  textures: number
}

export interface WatchLeaksOptions {
  /** The scene to watch: its Tiga elements and three children. */
  scene: Object3D
  /** The renderer's live counts, such as `() => renderer.info.memory`. Reported, not judged. */
  memory?: () => GpuCounts
  /** Milliseconds a resource may stay out of the scene before it counts. Default 1000. */
  grace?: number
  /** The clock, in milliseconds. Default `performance.now()`. */
  now?: () => number
}

interface Record {
  ref: WeakRef<Resource>
  kind: LeakEntry["kind"]
  type: string
  /** What last held it, named when it changes. Weak: the holder keeps the resource alive. */
  holderKey: WeakRef<object>
  part: string | undefined
  heldBy: string
  primitive: boolean
  /** Under dispose={null}: kept on purpose. */
  kept: boolean
  /** A cache holds it, or a three constructor made it: never a leak, even once collected. */
  excluded: boolean
  disposed: boolean
  /** The render target that frees this texture, when it is one's. */
  target?: Resource | undefined
  lastSeen: number
  reported: boolean
  onDispose: () => void
}

const kindOf = (value: unknown): LeakEntry["kind"] | undefined => {
  const resource = value as Resource | null | undefined
  if (!resource || typeof resource !== "object") return undefined
  if (resource.isBufferGeometry) return "geometry"
  if (resource.isMaterial) return "material"
  if (resource.isTexture) return "texture"
  return undefined
}

const typeOf = (resource: Resource): string => {
  const type = resource.type ?? resource.constructor?.name ?? "Object"
  return resource.name ? `${type} "${resource.name}"` : type
}

interface Holder {
  /** The element or object that holds it; records keep only a WeakRef to it. */
  key: object
  /** Names the holder, with the part that held the resource: `<mesh> geometry in <Box>`. */
  describe: (part?: string) => string
  primitive: boolean
  kept: boolean
}

const sceneHolder = (scene: object): Holder => ({
  key: scene,
  describe: (part) => (part ? `scene ${part}` : "scene"),
  primitive: false,
  kept: false,
})

const objectName = (object: Object3D): string =>
  `${object.type}${object.name ? ` "${object.name}"` : ""}`

/**
 * Watch `scene` for GPU resources that leave it without dispose(). Call
 * `check()` when you want a report (on an interval, or after unmounting
 * something in a test); `stop()` lets go of every resource it watches.
 */
export function watchLeaks(options: WatchLeaksOptions): {
  check(): LeakReport
  stop(): void
} {
  const grace = options.grace ?? 1000
  const now = options.now ?? (() => performance.now())
  // Keyed weakly, iterated through WeakRefs: a Map keyed by the resource
  // would keep every one alive.
  const byResource = new WeakMap<Resource, Record>()
  const records = new Set<Record>()
  const start = options.memory ? { ...options.memory() } : undefined

  const see = (
    value: unknown,
    holder: Holder,
    part: string | undefined,
    seen: Set<Resource>,
    time: number,
  ): void => {
    const kind = kindOf(value)
    if (!kind) return
    const resource = value as Resource
    if (seen.has(resource)) return
    seen.add(resource)
    let record = byResource.get(resource)
    if (!record) {
      const fresh: Record = {
        ref: new WeakRef(resource),
        kind,
        type: typeOf(resource),
        holderKey: new WeakRef(holder.key),
        part,
        heldBy: holder.describe(part),
        primitive: holder.primitive,
        kept: holder.kept,
        excluded: false,
        disposed: false,
        lastSeen: time,
        reported: false,
        onDispose: () => {
          fresh.disposed = true
        },
      }
      resource.addEventListener?.("dispose", fresh.onDispose)
      // A render target's texture is freed by the target's dispose(), which
      // fires on the target, not on the texture.
      fresh.target = (
        resource as { isRenderTargetTexture?: boolean; renderTarget?: Resource | null }
      ).isRenderTargetTexture
        ? ((resource as { renderTarget?: Resource | null }).renderTarget ?? undefined)
        : undefined
      fresh.target?.addEventListener?.("dispose", fresh.onDispose)
      record = fresh
      byResource.set(resource, record)
      records.add(record)
    }
    // Reachable again: three uploads a disposed resource anew when it draws.
    record.disposed = false
    record.reported = false
    record.lastSeen = time
    // Named again only when the holder changed: describing every one on every check costs.
    if (record.holderKey.deref() !== holder.key || record.part !== part) {
      record.holderKey = new WeakRef(holder.key)
      record.part = part
      record.heldBy = holder.describe(part)
    }
    record.primitive = holder.primitive
    record.kept = holder.kept
    // Asked while it is alive: once collected, nothing can be asked.
    record.excluded = isRetained(resource) || isDefault(resource)
    if (kind === "material") {
      // Textures hang off a material's properties: map, normalMap, ...
      for (const [key, property] of Object.entries(resource)) {
        if (kindOf(property) === "texture") {
          see(property, holder, part ? `${part}.${key}` : key, seen, time)
        }
      }
    }
  }

  const visitObject = (
    object: Object3D,
    holder: Holder,
    seen: Set<Resource>,
    time: number,
  ): void => {
    const holding = object as Object3D & { geometry?: unknown; material?: unknown }
    see(holding.geometry, holder, "geometry", seen, time)
    const materials = Array.isArray(holding.material) ? holding.material : [holding.material]
    for (const material of materials) see(material, holder, "material", seen, time)
  }

  // Tiga's tree: it names elements and components, and it reaches what
  // attach put outside three's children.
  const walk = (
    instance: Instance,
    primitive: boolean,
    kept: boolean,
    seen: Set<Resource>,
    time: number,
  ): void => {
    if (instance.disposed) return
    const holder: Holder = {
      key: instance,
      describe: (part) => describeInstance(instance, part),
      primitive: primitive || !instance.owned,
      kept: kept || instance.props["dispose"] === null,
    }
    // Children first, so a <meshBasicMaterial> names its own texture
    // before the mesh that holds the material does.
    for (const child of instance.children) walk(child, holder.primitive, holder.kept, seen, time)
    const object = instance.object as unknown
    if (kindOf(object)) see(object, holder, undefined, seen, time)
    else if (object && typeof object === "object" && "isObject3D" in object) {
      visitObject(object as Object3D, holder, seen, time)
      // A <primitive>'s insides, which Tiga's tree doesn't list.
      if (!instance.owned) {
        ;(object as Object3D).traverse((inner) => {
          if (inner === object) return
          visitObject(
            inner,
            {
              key: inner,
              describe: (part) => {
                const name = `${objectName(inner)}${part ? ` ${part}` : ""}`
                return `${name} inside ${describeInstance(instance)}`
              },
              primitive: true,
              kept: holder.kept,
            },
            seen,
            time,
          )
        })
      }
    }
  }

  // Resources entering the scene: recorded now, with a dispose listener,
  // so one mounted and unmounted between two checks is still seen, and one
  // disposed in onCleanup (which runs before Tiga removes the node) is heard.
  const stopChanges = observeChanges((root, node, change) => {
    if (root.object !== options.scene || change === "remove") return
    let kept = false
    let primitive = false
    for (let at: Instance | undefined = node.parent; at; at = at.parent) {
      if (at.props["dispose"] === null) kept = true
      if (!at.owned) primitive = true
    }
    const time = now()
    // A prop set touches only this node; an insert brings its whole subtree.
    if (change === "insert") walk(node, primitive, kept, new Set(), time)
    else {
      const holder: Holder = {
        key: node,
        describe: (part) => describeInstance(node, part),
        primitive: primitive || !node.owned,
        kept: kept || node.props["dispose"] === null,
      }
      const object = node.object as unknown
      const seen = new Set<Resource>()
      if (kindOf(object)) see(object, holder, undefined, seen, time)
      else if (object && typeof object === "object" && "isObject3D" in object) {
        visitObject(object as Object3D, holder, seen, time)
      }
    }
  })

  const reach = (time: number): Set<Resource> => {
    const seen = new Set<Resource>()
    const scene = options.scene as Object3D & { background?: unknown; environment?: unknown }
    see(scene.background, sceneHolder(scene), "background", seen, time)
    see(scene.environment, sceneHolder(scene), "environment", seen, time)
    const root = instanceOf.get(options.scene)
    if (root) walk(root, false, false, seen, time)
    // Then three's graph: a <primitive>'s insides, and anything added by hand.
    options.scene.traverse((object) => {
      // The nearest Tiga element above: a <primitive> makes its insides yours.
      let owner: Object3D | null = object
      let instance: Instance | undefined
      while (owner && !(instance = instanceOf.get(owner))) owner = owner.parent
      const found = instance
      const describe = (part?: string): string => {
        const self = part ? `${objectName(object)} ${part}` : objectName(object)
        if (!found) return self
        if (owner === object) return describeInstance(found, part)
        return `${self} inside ${describeInstance(found)}`
      }
      visitObject(
        object,
        { key: object, describe, primitive: found ? !found.owned : false, kept: false },
        seen,
        time,
      )
    })
    return seen
  }

  const entry = (record: Record, collected: boolean): LeakEntry => ({
    kind: record.kind,
    type: record.type,
    heldBy: record.heldBy,
    primitive: record.primitive,
    collected,
  })

  return {
    check() {
      const time = now()
      const seen = reach(time)
      const leaks: LeakEntry[] = []
      for (const record of records) {
        const alive = record.ref.deref()
        if (alive && seen.has(alive)) continue
        if (record.disposed) {
          // Freed: forget it. It comes back as a new record if it returns.
          alive?.removeEventListener?.("dispose", record.onDispose)
          record.target?.removeEventListener?.("dispose", record.onDispose)
          records.delete(record)
          if (alive) byResource.delete(alive)
          continue
        }
        // A cache may retain it after it was seen: ask again while it is alive.
        if (alive && (isRetained(alive) || isDefault(alive))) record.excluded = true
        if (!alive) {
          // Collected without dispose(): the renderer never heard it go.
          records.delete(record)
          if (!record.reported && !record.kept && !record.excluded) leaks.push(entry(record, true))
          continue
        }
        if (record.kept || record.excluded) continue
        if (record.reported || time - record.lastSeen < grace) continue
        record.reported = true
        leaks.push(entry(record, false))
      }
      const report: LeakReport = { leaks, reachable: seen.size }
      if (start && options.memory) report.memory = { start, now: { ...options.memory() } }
      return report
    },
    stop() {
      stopChanges()
      for (const record of records) {
        record.ref.deref()?.removeEventListener?.("dispose", record.onDispose)
        record.target?.removeEventListener?.("dispose", record.onDispose)
      }
      records.clear()
    },
  }
}
