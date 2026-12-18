// The scene as data, for an inspector panel, a test or a coding agent.
//
// createInspector() returns a plugin. Put it in <Plugins> around the scene,
// and it learns what three alone can't tell: which JSX tag built each
// object, which component wrote it, the line it is on, and the props it was
// given. tree() then walks the three scene, as the renderer draws it, and
// puts that on each object. Objects no element built (the inside of a
// <primitive>, a helper added by hand) appear too, without an `element`.
//
// Everything it returns is plain JSON, so it can cross to a devtools panel
// or an MCP server as it is. Values are read when you ask: an object moved in
// useFrame changes no prop, so subscribe() only says the shape or the props
// changed, and a panel showing a transform reads it again on its own clock.

import type { Object3D } from "three"
import { tagName } from "./catalogue.ts"
import { useThree } from "./context.ts"
import { LIST_PROP, SOURCE_PROP, type PluginNode, type TigaPlugin } from "./plugins.ts"

/** A value as the inspector shows it: JSON, with three objects by reference. */
export type InspectorValue =
  | null
  | boolean
  | number
  | string
  | InspectorValue[]
  | { ref: number; type: string }
  | { fn: string }
  | { type: string; length?: number }
  | { [key: string]: InspectorValue }

/** What a JSX element adds to an object: where it came from. */
export interface InspectorElement {
  /** The JSX tag: `mesh`, or `T is={PointLight}`. */
  tag: string
  /** The component that wrote it, such as `<Box>`. Dev only. */
  component?: string
  /** `file:line:column`, from `tiga({ editor: true })`. */
  source?: string
}

/** One object in the tree. */
export interface InspectorNode {
  /** Stable while the element lives, even when `args` rebuild its object. */
  id: number
  /** `object` for anything in the scene graph; the others hang off an object. */
  kind: "object" | "geometry" | "material" | "texture"
  /** The three class: `Mesh`, `BoxGeometry`. */
  type: string
  /** The object's `name`, when it has one. */
  name?: string
  /** Where it sits on its parent when it is not a child: `geometry`, `material`, `map`. */
  attach?: string
  /** Undefined for objects no Tiga element built. */
  element?: InspectorElement
  /** Object3D.visible; absent for geometry, materials and textures. */
  visible?: boolean
  children: InspectorNode[]
}

/** One object in full: what was written, and what three holds now. */
export interface InspectorDetail extends Omit<InspectorNode, "children"> {
  /** The props as last applied by Tiga. Empty for objects no element built. */
  props: Record<string, InspectorValue>
  /** Read from the three object at the time of the call. */
  values: Record<string, InspectorValue>
  /** The ids from the root down to this object's parent. */
  path: number[]
}

export interface Inspector {
  /** Put this in `<Plugins use={[inspector.plugin]}>` around the scene. */
  readonly plugin: TigaPlugin
  /** The tree under `root`, the scene of the first element seen when omitted. */
  tree(root?: Object3D): InspectorNode | undefined
  /** One object by id, with its props and current values. */
  inspect(id: number, root?: Object3D): InspectorDetail | undefined
  /** The three object behind an id, to highlight or log it. */
  objectOf(id: number, root?: Object3D): object | undefined
  /**
   * Hear that an element was added, removed, or got a new prop or object.
   * Calls are batched to one per microtask. Returns a function that stops it.
   */
  subscribe(listener: () => void): () => void
}

type Thing = object & {
  type?: string
  name?: string
  visible?: boolean
  isObject3D?: boolean
  isBufferGeometry?: boolean
  isMaterial?: boolean
  isTexture?: boolean
  isScene?: boolean
  children?: Thing[]
  geometry?: Thing
  material?: Thing | Thing[]
  background?: unknown
  environment?: unknown
  fog?: unknown
}

/** Keys worth showing, by kind, when the object has them. */
const objectKeys = [
  "position",
  "rotation",
  "scale",
  "visible",
  "castShadow",
  "receiveShadow",
  "frustumCulled",
  "renderOrder",
  "layers",
  "count",
  "color",
  "intensity",
  "distance",
  "angle",
  "penumbra",
  "decay",
  "fov",
  "zoom",
  "near",
  "far",
  "left",
  "right",
  "top",
  "bottom",
]
const materialKeys = [
  "color",
  "emissive",
  "emissiveIntensity",
  "roughness",
  "metalness",
  "opacity",
  "transparent",
  "wireframe",
  "side",
  "flatShading",
  "vertexColors",
  "alphaTest",
  "depthTest",
  "depthWrite",
  "visible",
]
const textureKeys = [
  "colorSpace",
  "wrapS",
  "wrapT",
  "repeat",
  "offset",
  "rotation",
  "flipY",
  "generateMipmaps",
  "anisotropy",
]

const kindOf = (thing: Thing): InspectorNode["kind"] | undefined => {
  if (thing.isObject3D) return "object"
  if (thing.isBufferGeometry) return "geometry"
  if (thing.isMaterial) return "material"
  if (thing.isTexture) return "texture"
  return undefined
}

const typeOf = (thing: object): string =>
  (thing as Thing).type ?? (thing.constructor as { name?: string } | undefined)?.name ?? "Object"

/** `file:line:column:hash` to `file:line:column`. */
const sourceOf = (source: string | undefined): string | undefined =>
  source === undefined ? undefined : source.split(":").slice(0, -1).join(":")

/** What hangs off `thing` without being a child: geometry, materials, textures, backgrounds. */
function partsOf(thing: Thing): [string, Thing][] {
  const parts: [string, Thing][] = []
  const add = (key: string, value: unknown): void => {
    if (value && typeof value === "object" && kindOf(value as Thing))
      parts.push([key, value as Thing])
  }
  if (thing.isObject3D) {
    add("geometry", thing.geometry)
    if (Array.isArray(thing.material))
      thing.material.forEach((material, index) => add(`material-${index}`, material))
    else add("material", thing.material)
    if (thing.isScene) {
      add("background", thing.background)
      add("environment", thing.environment)
    }
  } else if (thing.isMaterial) {
    for (const [key, value] of Object.entries(thing))
      if ((value as Thing | null)?.isTexture) add(key, value)
  }
  return parts
}

/** Build a new inspector. Each one keeps its own ids. */
export function createInspector(): Inspector {
  /** The element behind each three object Tiga built under the plugin. */
  const nodeOf = new WeakMap<object, PluginNode>()
  /** Ids, keyed by element when there is one, so a rebuilt object keeps its id. */
  const ids = new WeakMap<object, number>()
  let nextId = 1
  let scene: WeakRef<Object3D> | undefined
  const listeners = new Set<() => void>()
  let queued = false

  const notify = (): void => {
    if (queued || listeners.size === 0) return
    queued = true
    queueMicrotask(() => {
      queued = false
      for (const listener of listeners) listener()
    })
  }

  const idOf = (thing: object): number => {
    const key = nodeOf.get(thing) ?? thing
    let id = ids.get(key)
    if (id === undefined) {
      id = nextId++
      ids.set(key, id)
    }
    return id
  }

  const see = (node: PluginNode, object: unknown): void => {
    if (object && typeof object === "object") nodeOf.set(object, node)
  }

  const plugin: TigaPlugin = {
    name: "inspector",
    setup(node) {
      // The latest scene wins: a <Canvas> mounted again has a new one.
      try {
        scene = new WeakRef(useThree().scene)
      } catch {
        // Outside a <Canvas>: tree() needs a root then.
      }
      see(node, node.object)
      notify()
      return {
        object(next, previous) {
          if (previous && typeof previous === "object" && nodeOf.get(previous) === node)
            nodeOf.delete(previous)
          see(node, next)
          notify()
        },
        change: notify,
        cleanup() {
          const object = node.object
          if (object && typeof object === "object" && nodeOf.get(object) === node)
            nodeOf.delete(object)
          // Disposal follows a removal, which changed() already announced.
        },
      }
    },
  }

  const elementOf = (thing: object): InspectorElement | undefined => {
    const node = nodeOf.get(thing)
    if (!node) return undefined
    const element: InspectorElement = { tag: tagName(node.tag) }
    const component = node.component
    if (component) element.component = component
    const source = sourceOf(node.source)
    if (source) element.source = source
    return element
  }

  function walk(
    thing: Thing,
    attach: string | undefined,
    visit?: (thing: Thing, path: number[]) => boolean,
    path: number[] = [],
    seen = new Set<object>(),
  ): InspectorNode | undefined {
    const kind = kindOf(thing)
    if (!kind || seen.has(thing)) return undefined
    // An object has one parent; a geometry or material shared by many
    // meshes is listed under each, with the same id.
    if (kind === "object") seen.add(thing)
    const id = idOf(thing)
    if (visit?.(thing, path)) return undefined
    const node: InspectorNode = { id, kind, type: typeOf(thing), children: [] }
    if (thing.name) node.name = thing.name
    if (attach) node.attach = attach
    const element = elementOf(thing)
    if (element) node.element = element
    if (kind === "object") node.visible = thing.visible !== false
    const below = [...path, id]
    for (const [key, part] of partsOf(thing)) {
      const child = walk(part, key, visit, below, seen)
      if (child) node.children.push(child)
    }
    for (const object of thing.children ?? []) {
      const child = walk(object, undefined, visit, below, seen)
      if (child) node.children.push(child)
    }
    return node
  }

  const rootOr = (root: Object3D | undefined): Thing | undefined => {
    if (root) return root as Thing
    // A portal's scene hangs under an object of the canvas scene: climb to the top.
    let top = scene?.deref()
    while (top?.parent) top = top.parent
    return top as Thing | undefined
  }

  function find(id: number, root?: Object3D): { thing: Thing; path: number[] } | undefined {
    const start = rootOr(root)
    if (!start) return undefined
    let found: { thing: Thing; path: number[] } | undefined
    walk(start, undefined, (thing, path) => {
      if (found) return true
      if (idOf(thing) === id) found = { thing, path }
      return found !== undefined
    })
    return found
  }

  function serialize(value: unknown, depth = 0): InspectorValue | undefined {
    if (value === undefined) return undefined
    if (value === null) return null
    if (typeof value === "number") return Number.isFinite(value) ? value : String(value)
    if (typeof value === "boolean" || typeof value === "string") return value
    if (typeof value === "function") return { fn: (value as { name?: string }).name || "anonymous" }
    if (typeof value !== "object") return String(value)
    const thing = value as Thing & {
      isColor?: boolean
      isEuler?: boolean
      isVector2?: boolean
      isVector3?: boolean
      isVector4?: boolean
      isQuaternion?: boolean
      isLayers?: boolean
      mask?: number
      x?: number
      y?: number
      z?: number
      getHexString?: () => string
      toArray?: () => unknown[]
    }
    if (kindOf(thing)) return { ref: idOf(thing), type: typeOf(thing) }
    if (thing.isColor && thing.getHexString) return `#${thing.getHexString()}`
    if (thing.isEuler) return [thing.x ?? 0, thing.y ?? 0, thing.z ?? 0]
    if (thing.isLayers) return thing.mask ?? 0
    if (
      (thing.isVector2 || thing.isVector3 || thing.isVector4 || thing.isQuaternion) &&
      thing.toArray
    )
      return thing.toArray() as number[]
    if (ArrayBuffer.isView(value))
      return { type: typeOf(value), length: (value as unknown as ArrayLike<unknown>).length }
    if (Array.isArray(value)) {
      if (value.length > 16 || depth > 2) return { type: "Array", length: value.length }
      return value.map((item) => serialize(item, depth + 1) ?? null)
    }
    const proto = Object.getPrototypeOf(value) as object | null
    if ((proto === Object.prototype || proto === null) && depth < 2) {
      const out: Record<string, InspectorValue> = {}
      for (const [key, item] of Object.entries(value)) {
        const shown = serialize(item, depth + 1)
        if (shown !== undefined) out[key] = shown
      }
      return out
    }
    return { type: typeOf(value) }
  }

  function valuesOf(thing: Thing): Record<string, InspectorValue> {
    const values: Record<string, InspectorValue> = {}
    const read = (keys: readonly string[]): void => {
      for (const key of keys) {
        const shown = serialize((thing as Record<string, unknown>)[key])
        if (shown !== undefined) values[key] = shown
      }
    }
    if (thing.isObject3D) {
      read(objectKeys)
      const world = thing as Thing & {
        updateWorldMatrix?: (parents: boolean, children: boolean) => void
        matrixWorld?: { elements: number[] }
      }
      world.updateWorldMatrix?.(true, false)
      const elements = world.matrixWorld?.elements
      if (elements) values["worldPosition"] = [elements[12], elements[13], elements[14]] as number[]
    } else if (thing.isBufferGeometry) {
      const geometry = thing as Thing & {
        attributes?: Record<string, { count: number }>
        index?: { count: number } | null
        groups?: unknown[]
        parameters?: unknown
      }
      const vertices = geometry.attributes?.["position"]?.count ?? 0
      values["vertices"] = vertices
      values["triangles"] = Math.floor((geometry.index?.count ?? vertices) / 3)
      values["indexed"] = Boolean(geometry.index)
      values["attributes"] = Object.keys(geometry.attributes ?? {})
      values["groups"] = geometry.groups?.length ?? 0
      const parameters = serialize(geometry.parameters)
      if (parameters !== undefined) values["parameters"] = parameters
    } else if (thing.isMaterial) {
      read(materialKeys)
    } else if (thing.isTexture) {
      read(textureKeys)
      const image = (thing as { image?: { width?: number; height?: number } | null }).image
      if (image?.width !== undefined) values["width"] = image.width
      if (image?.height !== undefined) values["height"] = image.height
    }
    return values
  }

  return {
    plugin,
    tree(root) {
      const start = rootOr(root)
      return start ? walk(start, undefined) : undefined
    },
    inspect(id, root) {
      const found = find(id, root)
      if (!found) return undefined
      const { thing, path } = found
      const parent = path.length > 0 ? find(path.at(-1) as number, root)?.thing : undefined
      const kind = kindOf(thing) as InspectorNode["kind"]
      const detail: InspectorDetail = {
        id,
        kind,
        type: typeOf(thing),
        props: {},
        values: valuesOf(thing),
        path,
      }
      if (thing.name) detail.name = thing.name
      if (parent) {
        const attach = partsOf(parent).find(([, part]) => part === thing)?.[0]
        if (attach) detail.attach = attach
      }
      const element = elementOf(thing)
      if (element) detail.element = element
      if (kind === "object") detail.visible = thing.visible !== false
      const node = nodeOf.get(thing)
      for (const [key, value] of Object.entries(node?.props ?? {})) {
        if (key === SOURCE_PROP || key === LIST_PROP || key === "children") continue
        const shown = serialize(value)
        if (shown !== undefined) detail.props[key] = shown
      }
      return detail
    },
    objectOf(id, root) {
      return find(id, root)?.thing
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
