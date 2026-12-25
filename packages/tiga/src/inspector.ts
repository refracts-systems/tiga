// The scene as data, for an inspector panel, a test or a coding agent.
//
// createInspector() returns a plugin. Put it in <Plugins> around the scene,
// and it learns what three alone can't tell: which JSX tag built each
// object, which component wrote it, the line it is on, and the props it was
// given. tree() then walks the three scene, as the renderer draws it, and
// puts that on each object. Objects no element built (the inside of a
// <primitive>, a helper added by hand) appear too, without an `element`.
//
// The uniforms useUniform() made are in the tree too, under each material that
// three compiled them into.
//
// Everything it returns is plain JSON, so it can cross to a devtools panel
// or an MCP server as it is. Values are read when you ask: an object moved in
// useFrame changes no prop, so subscribe() only says the shape or the props
// changed, and a panel showing a transform reads it again on its own clock.

import type { Object3D } from "three"
import { tagName, typeName } from "./catalogue.ts"
import { useThree, type TigaState } from "./context.ts"
import {
  currentScope,
  isReserved,
  LIST_PROP,
  SOURCE_PROP,
  type PluginNode,
  type PluginScope,
  type TigaPlugin,
} from "./plugins.ts"
import { applyProps } from "./renderer.ts"
import { graphOf, onUniforms, uniforms, uniformsByGraph, type UniformRecord } from "./uniforms.ts"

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

/** What useUniform() adds to a uniform: where its value comes from. */
export interface InspectorUniform {
  /** The component that called useUniform(), such as `<Lava>`. */
  component?: string
  /**
   * The code of the function it follows, such as `() => props.heat`: change
   * that to change the value for good. Absent for a signal passed as it is.
   */
  follows?: string
}

/** One object in the tree. */
export interface InspectorNode {
  /** Stable while the element lives, even when `args` rebuild its object. */
  id: number
  /**
   * `object` for anything in the scene graph; the others hang off an object.
   * A `uniform` is one useUniform() made, in development only. It is under
   * each material that uses it, once three has drawn it. One that no material
   * uses yet (for compute, on a hidden mesh) is under the scene.
   */
  kind: "object" | "geometry" | "material" | "texture" | "uniform"
  /** The three class: `Mesh`, `BoxGeometry`. A uniform's TSL type: `float`, `color`. */
  type: string
  /** The object's `name`, or the one given to useUniform(), when it has one. */
  name?: string
  /** Where it sits on its parent when it is not a child: `geometry`, `material`, `map`. */
  attach?: string
  /** Undefined for objects no Tiga element built. */
  element?: InspectorElement
  /** On a uniform only. */
  uniform?: InspectorUniform
  /** Object3D.visible; absent for everything else. */
  visible?: boolean
  children: InspectorNode[]
}

/** One object in full: what was written, and what three holds now. */
export interface InspectorDetail extends Omit<InspectorNode, "children"> {
  /**
   * The props as last applied by Tiga. Empty for objects no element built.
   * For a uniform, `value`: what its signal gave last.
   */
  props: Record<string, InspectorValue>
  /** Read from the three object at the time of the call. A uniform's `value` is what the shader gets. */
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
   * Show `value` on the page, as a slider moves, and ask for a frame: any
   * prop of an object, geometry, material or texture, set as JSX sets it, or
   * the `"value"` of a uniform. The code keeps what it says, and the next
   * change of the signal behind the prop or uniform replaces the preview.
   *
   * False when nothing has this id, or three holds no value for the prop:
   * `args`, `children`, an event handler, a plugin's own prop. Throws the
   * TigaError a prop or useUniform() would throw for a value three can't use.
   */
  preview(id: number, prop: string, value: unknown, root?: Object3D): boolean
  /**
   * Hear that an element was added, removed, or got a new prop or object, and
   * that a uniform came, went or was first drawn. A uniform's value moves
   * without a call, as an object in useFrame does: read it again on a clock.
   * Calls are batched to one per microtask. Returns a function that stops it.
   */
  subscribe(listener: () => void): () => void
}

type Thing = object & {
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

/** A function's code on one line, cut to fit a tree row. Undefined for a bound one, such as a signal. */
function codeOf(fn: () => unknown): string | undefined {
  const code = String(fn).replace(/\s+/g, " ")
  if (code.includes("[native code]")) return undefined
  return code.length > 80 ? `${code.slice(0, 79)}…` : code
}

/** The scene an object is drawn in: a portal's scene hangs under an object of the canvas's. */
function topOf(object: Object3D): Object3D {
  let top = object
  while (top.parent) top = top.parent
  return top
}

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
  /** The props other plugins own on each element: three never gets those. */
  const ownedOn = new WeakMap<PluginNode, PluginScope["owners"]>()
  /** Ids, keyed by element when there is one, so a rebuilt object keeps its id. */
  const ids = new WeakMap<object, number>()
  let nextId = 1
  let scene: WeakRef<Object3D> | undefined
  /** The canvas or portal behind each scene, to ask it for a frame. */
  const states = new WeakMap<Object3D, TigaState>()
  const listeners = new Set<() => void>()
  /** Uniforms are heard only while someone listens, so an inspector nobody stops holds nothing. */
  let stopUniforms: (() => void) | undefined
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
        const three = useThree()
        scene = new WeakRef(three.scene)
        states.set(three.scene, three)
      } catch {
        // Outside a <Canvas>: tree() needs a root then.
      }
      const owners = currentScope()?.scope.owners
      if (owners) ownedOn.set(node, owners)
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

  /** What the tree and inspect() both say of a thing. */
  function describe(
    thing: Thing,
    attach: string | undefined,
  ): Omit<InspectorNode, "children"> | undefined {
    const uniform = uniforms.get(thing)
    const kind = uniform ? "uniform" : kindOf(thing)
    if (!kind) return undefined
    const node: Omit<InspectorNode, "children"> = {
      id: idOf(thing),
      kind,
      type: uniform?.type ?? typeName(thing),
    }
    const name = uniform?.name ?? thing.name
    if (name) node.name = name
    if (attach) node.attach = attach
    const element = elementOf(thing)
    if (element) node.element = element
    if (uniform) {
      node.uniform = {}
      if (uniform.component) node.uniform.component = uniform.component
      const follows = codeOf(uniform.source)
      if (follows) node.uniform.follows = follows
    }
    if (kind === "object") node.visible = thing.visible !== false
    return node
  }

  interface Walk {
    /** Called for each thing; true skips what is under it. */
    visit?: ((thing: Thing, path: number[]) => boolean) | undefined
    /** Objects met: an object has one parent, so it is listed once. */
    seen: Set<object>
    /** The uniforms in each material's graph. */
    byGraph: Map<string, UniformRecord[]>
    /** Uniforms listed under a material. */
    placed: Set<UniformRecord>
  }

  function step(
    thing: Thing,
    attach: string | undefined,
    path: number[],
    walk: Walk,
  ): InspectorNode | undefined {
    if (walk.seen.has(thing)) return undefined
    const head = describe(thing, attach)
    if (!head) return undefined
    // A geometry, material or uniform shared by many meshes is listed under
    // each, with the same id.
    if (head.kind === "object") walk.seen.add(thing)
    if (walk.visit?.(thing, path)) return undefined
    const node: InspectorNode = { ...head, children: [] }
    const below = [...path, node.id]
    const add = (part: Thing, key?: string): void => {
      const child = step(part, key, below, walk)
      if (child) node.children.push(child)
    }
    for (const [key, part] of partsOf(thing)) add(part, key)
    if (head.kind === "material" && walk.byGraph.size > 0) {
      for (const uniform of walk.byGraph.get(graphOf(thing)) ?? []) {
        walk.placed.add(uniform)
        add(uniform.node as Thing)
      }
    }
    for (const object of thing.children ?? []) add(object)
    return node
  }

  /** The tree under `start`, then the uniforms made in its canvas that no material here uses. */
  function walkFrom(start: Thing, visit?: Walk["visit"]): InspectorNode | undefined {
    const walk: Walk = {
      visit,
      seen: new Set(),
      byGraph: uniformsByGraph(),
      placed: new Set(),
    }
    const tree = step(start, undefined, [], walk)
    for (const uniform of uniforms.values()) {
      if (walk.placed.has(uniform)) continue
      if (uniform.scene !== (start as object) && topOf(uniform.scene) !== (start as object))
        continue
      const child = step(uniform.node as Thing, undefined, [idOf(start)], walk)
      if (child) tree?.children.push(child)
    }
    return tree
  }

  const rootOr = (root: Object3D | undefined): Thing | undefined => {
    if (root) return root as Thing
    const seen = scene?.deref()
    return seen && (topOf(seen) as Thing)
  }

  function find(id: number, root?: Object3D): { thing: Thing; path: number[] } | undefined {
    const start = rootOr(root)
    if (!start) return undefined
    let found: { thing: Thing; path: number[] } | undefined
    walkFrom(start, (thing, path) => {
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
      isMatrix3?: boolean
      isMatrix4?: boolean
      mask?: number
      x?: number
      y?: number
      z?: number
      getHexString?: () => string
      toArray?: () => unknown[]
    }
    // Only what the tree lists: a uniform of your own, or any other TSL node, has no id there.
    const uniform = uniforms.get(thing)
    if (uniform) return { ref: idOf(thing), type: uniform.type }
    if (kindOf(thing)) return { ref: idOf(thing), type: typeName(thing) }
    if (thing.isColor && thing.getHexString) return `#${thing.getHexString()}`
    if (thing.isEuler) return [thing.x ?? 0, thing.y ?? 0, thing.z ?? 0]
    if (thing.isLayers) return thing.mask ?? 0
    if (
      (thing.isVector2 ||
        thing.isVector3 ||
        thing.isVector4 ||
        thing.isQuaternion ||
        thing.isMatrix3 ||
        thing.isMatrix4) &&
      thing.toArray
    )
      return thing.toArray() as number[]
    if (ArrayBuffer.isView(value))
      return { type: typeName(value), length: (value as unknown as ArrayLike<unknown>).length }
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
    return { type: typeName(value) }
  }

  function valuesOf(thing: Thing): Record<string, InspectorValue> {
    const values: Record<string, InspectorValue> = {}
    const uniform = uniforms.get(thing)
    if (uniform) {
      const now = serialize(uniform.node.value)
      if (now !== undefined) values["value"] = now
      return values
    }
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
      return start ? walkFrom(start) : undefined
    },
    inspect(id, root) {
      const found = find(id, root)
      if (!found) return undefined
      const { thing, path } = found
      const parent = path.length > 0 ? find(path.at(-1) as number, root)?.thing : undefined
      const attach = parent && partsOf(parent).find(([, part]) => part === thing)?.[0]
      const head = describe(thing, attach)
      if (!head) return undefined
      const detail: InspectorDetail = { ...head, props: {}, values: valuesOf(thing), path }
      const given = serialize(uniforms.get(thing)?.given())
      if (given !== undefined) detail.props["value"] = given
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
    preview(id, prop, value, root) {
      const thing = find(id, root)?.thing
      if (!thing || isReserved(prop)) return false
      const uniform = uniforms.get(thing)
      if (uniform) {
        if (prop !== "value") return false
        uniform.preview(value)
        return true
      }
      const node = nodeOf.get(thing)
      if (node && ownedOn.get(node)?.has(prop)) return false
      applyProps(thing, { [prop]: value })
      node?.changed()
      // What no element built, such as the inside of a <primitive>, still needs a frame.
      const top = rootOr(root) as Object3D | undefined
      const seen = scene?.deref()
      const three = (top && states.get(topOf(top))) ?? (seen && states.get(seen))
      three?.invalidate({ source: "inspector" })
      return true
    },
    subscribe(listener) {
      listeners.add(listener)
      stopUniforms ??= onUniforms(notify)
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        stopUniforms?.()
        stopUniforms = undefined
      }
    },
  }
}
