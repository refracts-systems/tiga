import { createRenderer, type Renderer } from "@solidjs/universal"
import {
  createRenderEffect,
  createRoot,
  Errored,
  flush,
  For,
  getOwner,
  Loading,
  Match,
  NotReadyError,
  onSettled,
  Repeat,
  Reveal,
  runWithOwner,
  Show,
  Switch,
  untrack,
  type Owner,
} from "solid-js"
import { Object3D } from "three"
import { catalogue, classOf, tagName } from "./catalogue.ts"
import {
  LIST_PROP,
  SOURCE_PROP,
  currentScope,
  pluginScopes,
  type PluginHooks,
  type PluginNode,
  type PluginScope,
  type TigaPlugin,
} from "./plugins.ts"
import { runDetached } from "./detached.ts"
import { TigaError } from "./errors.ts"
import { noteNodeSwap } from "./compile-loops.ts"
import { markDefaults } from "./retained.ts"
import { checkPropValues, printValue, setInPlace, type Settable } from "./set-value.ts"
import { isEventName, type EventHandler, type EventName } from "./event-names.ts"
import type { TigaElement } from "./jsx.ts"

// A universal renderer for real three.js objects, ported from the
// solid-cross-renderer-order experiment. @solidjs/universal leaves the
// catalogue, constructor args, attach, disposal and child order to us.

// three objects are typed per tag at the JSX boundary (jsx.ts). Inside the
// renderer they are handled by duck typing, as three itself does (isMaterial,
// isObject3D), so `any` is deliberate here and nowhere else.
// oxlint-disable-next-line typescript/no-explicit-any
type ThreeObject = any

/** Counters for tests and the planned leak check. Reset with resetStats(). */
export const stats: {
  created: number
  recreated: number
  disposed: number
  cancelledDisposals: number
  revived: number
} = { created: 0, recreated: 0, disposed: 0, cancelledDisposals: 0, revived: 0 }

export function resetStats(): void {
  stats.created = 0
  stats.recreated = 0
  stats.disposed = 0
  stats.cancelledDisposals = 0
  stats.revived = 0
}

/** Where a child went: a property it replaced, or what a function attach returned. */
type Attachment =
  | { target: ThreeObject; key: string; previous: unknown }
  | { cleanup: (() => void) | undefined }

/** attach={(parent, self) => ...}: put self anywhere, return how to take it out. */
type AttachFunction = (parent: ThreeObject, self: ThreeObject) => unknown

/**
 * The node Solid holds. It wraps the three object and keeps the shadow tree:
 * a material or geometry never appears in Object3D.children, but Solid still
 * needs a parent and a next sibling for every node.
 */
export class Instance {
  readonly tag: string
  object: ThreeObject
  parent: Instance | undefined = undefined
  children: Instance[] = []
  props: Record<string, unknown> = {}
  attachment: Attachment | undefined = undefined
  pendingDispose = false
  /** Disposed, but kept whole: Solid may insert the same node again (see revive()). */
  disposed = false
  /** False for <primitive>: Tiga did not build the object, so it never disposes it. */
  owned = true
  /** onClick, onPointerOver and the rest. Kept here; three never sees them. */
  handlers: Partial<Record<EventName, EventHandler>> = {}
  /** On a root: called when anything under it changes. See observeRoot(). */
  onChange: (() => void) | undefined = undefined
  /** On a root: hears every change, before `onChange` coalesces them. */
  onTrace: ChangeTrace | undefined = undefined
  /** In dev: the Solid owner that created this element, for the leak watcher's labels. */
  createdIn: Owner | null | undefined = undefined
  /** The <Plugins> this element was created under; undefined for almost every app. */
  plugins: PluginState | undefined = undefined

  constructor(tag: string, object: ThreeObject) {
    this.tag = tag
    this.object = object
  }
}

/**
 * The Instance behind an Object3D, for the event system's walk up from a hit and
 * for leak reports. Geometries and materials stay out: nothing looks them up, and
 * as keys here they made three's render() about 5% slower at 5 000 meshes (Chrome).
 */
export const instanceOf: WeakMap<object, Instance> = new WeakMap()

/** Instances with at least one event handler: the only objects the event system raycasts. */
export const interactive: Set<Instance> = new Set()

/**
 * Roots that already ran `onChange` since the last frame boundary.
 * Many `setProperty` calls in one Solid flush share one notify.
 */
const changeDirty = new Set<Instance>()

/**
 * Clear coalesced change notifies. The frame loop and event system call this
 * at each boundary so the next flush can ask for a frame again.
 */
export function clearChangeBatch(): void {
  changeDirty.clear()
}

/** What changed under a root, for a frame trace. `node` is what changed. */
export type ChangeTrace = (
  change: "prop" | "insert" | "remove" | "plugin",
  node: Instance,
  prop: string | undefined,
) => void

/** Hear every change under any root: see observeChanges(). */
const changeListeners = new Set<(root: Instance, node: Instance, change: ChangeKind) => void>()

type ChangeKind = "prop" | "insert" | "remove" | "plugin"

/**
 * Hear every change Tiga makes under any root, with the root, the node that
 * changed and how. The leak watcher uses it to see resources as they enter
 * a scene, before anything could dispose them. Returns a function that stops it.
 */
export function observeChanges(
  listener: (root: Instance, node: Instance, change: ChangeKind) => void,
): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

/** Elements whose plugins are hearing a change now. */
const hearing = new Set<Instance>()

/** Tell the root above `node` that something visible changed: demand mode draws a frame. */
function changed(
  node: Instance,
  change: "prop" | "insert" | "remove" | "plugin" = "prop",
  prop?: string,
  subject: Instance = node,
): void {
  let root = node
  while (root.parent) root = root.parent
  // Before the coalesce: a trace wants every change, not the first of a batch.
  root.onTrace?.(change, subject, prop)
  if (changeListeners.size > 0)
    for (const listener of changeListeners) listener(root, subject, change)
  if (subject.plugins !== undefined && !hearing.has(subject)) {
    // A plugin that calls node.changed() from its change hook would hear itself forever.
    hearing.add(subject)
    try {
      for (const hooks of subject.plugins.hooks.values()) hooks.change?.(change, prop)
    } finally {
      hearing.delete(subject)
    }
  }
  if (!root.onChange) return
  if (changeDirty.has(root)) return
  changeDirty.add(root)
  root.onChange()
}

interface PluginState {
  scope: PluginScope
  owner: Owner | null
  hooks: Map<TigaPlugin, PluginHooks>
  /** Ends what setup() made (effects, onCleanup): disposal runs it, after the cleanup hooks. */
  dispose: (() => void) | undefined
}

/** In createElement, before any prop: join the <Plugins> scope, if any. */
function joinPlugins(instance: Instance): void {
  const found = currentScope()
  if (!found) return
  instance.plugins = {
    scope: found.scope,
    owner: found.owner,
    hooks: new Map(),
    dispose: undefined,
  }
  setupPlugins(instance)
}

function setupPlugins(instance: Instance): void {
  const state = instance.plugins
  if (!state) return
  const node: PluginNode = {
    get tag() {
      return instance.tag
    },
    get object() {
      return instance.object
    },
    get props() {
      return instance.props
    },
    get source() {
      const source = instance.props[SOURCE_PROP]
      return typeof source === "string" ? source : undefined
    },
    get list() {
      const list = instance.props[LIST_PROP]
      return typeof list === "string" ? list : undefined
    },
    get component() {
      return componentOf(instance)
    },
    changed: () => changed(instance, "plugin"),
  }
  // Under the component that created the element, outside any effect: an
  // element's setup runs once, not again whenever a prop's effect re-runs.
  // In a root of its own, so what setup makes ends with the element: a held
  // element inserted again runs setup anew, and its old effects must not
  // pile up under the component, or outlive one that is already disposed
  // (whose cleanup has run, so nothing would ever end them).
  runWithOwner(state.owner, () =>
    createRoot((dispose) => {
      state.dispose = dispose
      untrack(() => {
        for (const plugin of state.scope.plugins) {
          const hooks = plugin.setup?.(node)
          if (hooks) state.hooks.set(plugin, hooks)
        }
      })
    }),
  )
}

/** The plugin that owns prop `name` on this element, if any. */
function ownerOf(instance: Instance, name: string): TigaPlugin | undefined {
  return instance.plugins?.scope.owners.get(name)
}

function pluginsSawObject(instance: Instance, previous: unknown): void {
  for (const hooks of instance.plugins?.hooks.values() ?? []) {
    hooks.object?.(instance.object, previous)
  }
}

function track(instance: Instance): Instance {
  if (instance.object?.isObject3D) instanceOf.set(instance.object, instance)
  return instance
}

function setHandler(instance: Instance, name: EventName, value: unknown): void {
  if (typeof value === "function") instance.handlers[name] = value as EventHandler
  else delete instance.handlers[name]
  if (Object.keys(instance.handlers).length > 0) interactive.add(instance)
  else interactive.delete(instance)
}

const TEXT = "#text"
const PRIMITIVE = "primitive"

function construct(tag: string, args: unknown): ThreeObject {
  const Constructor = classOf(tag) as (new (...a: unknown[]) => unknown) | undefined
  if (!Constructor) {
    const near = nearestTag(tag)
    const hint = near
      ? `Did you mean <${near}>?`
      : `If it is your own class, register it: extend({ ${tag.charAt(0).toUpperCase()}${tag.slice(1)} }).`
    throw new TigaError("TIGA_E001", tag, hint)
  }
  stats.created++
  return new Constructor(...(Array.isArray(args) ? args : []))
}

/** The property a non-Object3D child attaches to when no `attach` prop is set. */
function defaultAttach(object: ThreeObject): string | undefined {
  if (object.isMaterial) return "material"
  if (object.isBufferGeometry) return "geometry"
  if (object.isTexture) return "map"
  return undefined
}

/**
 * Follow an attach path to the object that holds the last key. "material.map",
 * "material-map" and "material.0" (an array index) all work; dashes are the
 * R3F spelling.
 */
function resolveAttach(parent: Instance, child: Instance, path: string): [ThreeObject, string] {
  const keys = path.split(/[.-]/)
  const last = keys.pop() ?? ""
  let target = parent.object
  let walked = tagName(parent.tag)
  for (const key of keys) {
    target = target[key]
    walked += `.${key}`
    if (target === null || (typeof target !== "object" && typeof target !== "function")) {
      throw new TigaError(
        "TIGA_E012",
        `<${tagName(child.tag)} attach="${path}">: ${walked} is ${String(target)}`,
      )
    }
  }
  if (last === "")
    throw new TigaError("TIGA_E012", `<${tagName(child.tag)} attach="${path}">: the path is empty`)
  return [target, last]
}

/** Put child.object into parent.object, at the position the shadow tree gives. */
function link(parent: Instance, child: Instance): void {
  // A <primitive> waiting for its object prop, or a text node: nothing to link yet.
  if (!child.object || !parent.object) return
  const attach = child.props["attach"]
  if (typeof attach === "function") {
    const cleanup = (attach as AttachFunction)(parent.object, child.object)
    child.attachment = {
      cleanup: typeof cleanup === "function" ? (cleanup as () => void) : undefined,
    }
    return
  }
  const path =
    typeof attach === "string"
      ? attach
      : child.object.isObject3D
        ? undefined
        : defaultAttach(child.object)
  if (path) {
    const [target, key] = resolveAttach(parent, child, path)
    child.attachment = { target, key, previous: target[key] }
    target[key] = child.object
    if (target.isMaterial) target.needsUpdate = true
    return
  }
  // Controls, helpers and other plain objects with nowhere to attach stay in
  // the shadow tree only: Tiga builds and disposes them, three never sees them.
  if (!child.object.isObject3D) return
  if (!parent.object.isObject3D) {
    throw new TigaError("TIGA_E002", `<${tagName(child.tag)}> inside <${tagName(parent.tag)}>`)
  }
  // Object3D.add() always appends. Find the next Object3D sibling in the
  // shadow tree, splice before it, then fire the events add() would fire.
  child.object.removeFromParent()
  const siblings = parent.children
  let before: ThreeObject
  for (let i = siblings.indexOf(child) + 1; i < siblings.length; i++) {
    const candidate = siblings[i]?.object
    if (candidate?.isObject3D && candidate.parent === parent.object) {
      before = candidate
      break
    }
  }
  const list: ThreeObject[] = parent.object.children
  const index = before ? list.indexOf(before) : list.length
  list.splice(index, 0, child.object)
  child.object.parent = parent.object
  child.object.dispatchEvent({ type: "added" })
  parent.object.dispatchEvent({ type: "childadded", child: child.object })
}

function unlink(child: Instance): void {
  const attachment = child.attachment
  if (attachment) {
    child.attachment = undefined
    if ("cleanup" in attachment) {
      attachment.cleanup?.()
      return
    }
    const { target, key, previous } = attachment
    if (target[key] === child.object) target[key] = previous
    if (target.isMaterial) target.needsUpdate = true
  } else if (child.object?.isObject3D) {
    child.object.removeFromParent()
  }
}

/** Release what this subtree created. Objects Tiga did not construct are left alone. */
// The subtree keeps its shape: children stay linked to their parents, and the
// root was unlinked by removeNode. Solid can insert a removed node again after
// this ran (an <Errored> reset shows the last content of a <Loading> again),
// and revive() then needs the node whole.
//
// A dispose() that throws (three's OrbitControls, never connected) is caught,
// so the rest of the subtree is still released; the failures are reported
// once, as TIGA_E017, after the walk.
function disposeTree(
  instance: Instance,
  failures: [string, unknown][] = [],
  skip = false,
): [string, unknown][] {
  // dispose={null} (R3F / gltfjsx): keep this node and its shadow subtree on the GPU.
  const skipHere = skip || instance.props.dispose === null
  for (const child of instance.children) disposeTree(child, failures, skipHere)
  if (instance.disposed) return failures
  instance.disposed = true
  if (
    !skipHere &&
    instance.owned &&
    typeof instance.object?.dispose === "function" &&
    !instance.object.isScene
  ) {
    try {
      instance.object.dispose()
      stats.disposed++
    } catch (error) {
      failures.push([instance.tag, error])
    }
  }
  interactive.delete(instance)
  if (instance.plugins) {
    for (const [plugin, hooks] of instance.plugins.hooks) {
      try {
        hooks.cleanup?.()
      } catch (error) {
        failures.push([`${instance.tag} (plugin ${plugin.name})`, error])
      }
    }
    instance.plugins.hooks.clear()
    const dispose = instance.plugins.dispose
    instance.plugins.dispose = undefined
    try {
      dispose?.()
    } catch (error) {
      failures.push([`${instance.tag} (plugin setup)`, error])
    }
  }
  return failures
}

/** Disposal runs in a microtask, with no <Errored> above it: report to the console. */
function reportDisposeFailures(failures: [string, unknown][]): void {
  if (failures.length === 0) return
  const detail = failures
    .map(
      ([tag, error]) =>
        `<${tagName(tag)}>: ${error instanceof Error ? error.message : String(error)}`,
    )
    .join("; ")
  const cause = failures.length === 1 ? failures[0]?.[1] : failures.map(([, error]) => error)
  const error = new TigaError("TIGA_E017", detail)
  ;(error as { cause?: unknown }).cause = cause
  // oxlint-disable-next-line no-console
  console.error(error)
}

/**
 * A disposed node was inserted again: register its handlers again. three
 * uploads a disposed geometry, material or texture anew the next time it is
 * drawn, so the objects themselves need nothing.
 */
function revive(instance: Instance): void {
  if (!instance.disposed) return
  instance.disposed = false
  stats.revived++
  if (Object.keys(instance.handlers).length > 0) interactive.add(instance)
  if (instance.plugins) {
    setupPlugins(instance)
    for (const [name, value] of Object.entries(instance.props)) {
      const plugin = ownerOf(instance, name)
      if (plugin) instance.plugins.hooks.get(plugin)?.prop?.(name, value)
    }
  }
  for (const child of instance.children) revive(child)
}

// removeNode() is not "gone forever": a held JSX node can be inserted again.
// Wait one microtask; if nothing re-inserted it, dispose it.
function scheduleDispose(instance: Instance): void {
  instance.pendingDispose = true
  queueMicrotask(() => {
    if (!instance.pendingDispose) return
    instance.pendingDispose = false
    reportDisposeFailures(disposeTree(instance))
  })
}

/**
 * Follow a pierced prop path (R3F spelling). "position-x" → position.x,
 * "material-color" → material.color. An exact key on the object wins first
 * (a three field that itself contains a dash).
 */
function resolvePierce(
  instance: Instance,
  object: ThreeObject,
  name: string,
  value: unknown,
): { root: ThreeObject; key: string; current: unknown } {
  if (!name.includes("-") || name in object) {
    return { root: object, key: name, current: object[name] }
  }
  const parts = name.split("-")
  let root: ThreeObject = object
  let key = parts[0] ?? ""
  let current: unknown = object
  let walked = ""
  for (const part of parts) {
    if (current === null || (typeof current !== "object" && typeof current !== "function")) {
      throw new TigaError(
        "TIGA_E018",
        `${describeProp(instance, name, value)}: ${walked || `<object>`} is ${String(current)}, so "${part}" has nowhere to go`,
      )
    }
    key = part
    root = current as ThreeObject
    current = root[key]
    walked = walked ? `${walked}.${key}` : key
  }
  return { root, key, current }
}

/**
 * Material props three builds into the shader without watching them. The rest
 * are uniforms, pipeline state three compares for every draw (wireframe,
 * depthTest), or have a setter that asks for a new shader (alphaTest, clearcoat).
 */
const shaderFlags = new Set([
  "alphaHash",
  "alphaToCoverage",
  "blending",
  "combine",
  "flatShading",
  "fog",
  "lights",
  "normalMapType",
  "premultipliedAlpha",
  "side",
  "sizeAttenuation",
  "transparent",
  "vertexColors",
])

/**
 * Whether a material's `key` going from `before` to `after` needs another shader.
 * three compiles a material for the flags, textures and nodes it has, and checks
 * them again only when `needsUpdate` is set: until then a late map is not drawn,
 * and a removed one throws. A TSL node is part of the shader, so any other node
 * counts. A texture is only bound to it, so one replacing another does not.
 */
function changesShader(key: string, before: ThreeObject, after: ThreeObject): boolean {
  if (shaderFlags.has(key) || before?.isNode || after?.isNode) return true
  return Boolean(before?.isTexture) !== Boolean(after?.isTexture)
}

/** Write one prop onto a resolved root/key, with set() / assign and TIGA_E008. */
function writeProp(
  instance: Instance,
  name: string,
  root: ThreeObject,
  key: string,
  current: unknown,
  value: unknown,
): void {
  const target = current as ThreeObject | undefined
  if (target && typeof target.set === "function" && !target.isTexture && !target.isNode) {
    // Vector3, Euler, Color and friends: mutate in place, never replace.
    if (!setInPlace(target as Settable, value)) {
      throw new TigaError("TIGA_E008", describeProp(instance, name, value))
    }
  } else {
    root[key] = value
    if (root.isMaterial && value !== current && changesShader(key, current, value)) {
      root.needsUpdate = true
      if (checkPropValues && target?.isNode && (value as ThreeObject)?.isNode) {
        noteNodeSwap(root, () => describeInstance(instance, name))
      }
    }
  }
}

function applyProp(instance: Instance, name: string, value: unknown): void {
  instance.props[name] = value
  if (instance.plugins !== undefined) {
    const plugin = ownerOf(instance, name)
    if (plugin) {
      instance.plugins.hooks.get(plugin)?.prop?.(name, value)
      return
    }
  }
  // Event handlers stay on the Instance. onBeforeRender and the other
  // Object3D callbacks are not in the list, so they are assigned as usual.
  if (isEventName(name)) {
    setHandler(instance, name, value)
    return
  }
  // attach, dispose={null} and the editor's source tag are renderer policy, not three fields.
  if (name === "attach" || name === "dispose" || name === SOURCE_PROP || name === LIST_PROP) return
  const object = instance.object
  // A <primitive> before its object arrives: the prop is applied on arrival.
  if (object === undefined) return
  // R3F skips undefined: keep the last applied leaf, still remember the key.
  if (value === undefined) return
  const { root, key, current } = resolvePierce(instance, object, name, value)
  writeProp(instance, name, root, key, current, value)
}

/**
 * A prop as an error shows it. Only for an error about to be thrown: writing a
 * geometry or a texture as JSON copies all of it.
 */
function describeProp(instance: Instance, name: string, value: unknown): string {
  const text = printValue(value)
  return `<${tagName(instance.tag)}> ${name}=${typeof value === "string" ? text : `{${text}}`}`
}

/** The catalogue tag closest to a misspelt one, if any is close enough to be a typo. */
function nearestTag(tag: string): string | undefined {
  const lower = tag.toLowerCase()
  let best: string | undefined
  let bestDistance = Math.max(2, Math.floor(tag.length / 4)) + 1
  for (const candidate of [...Object.keys(catalogue), PRIMITIVE]) {
    if (candidate.toLowerCase() === lower) return candidate
    const distance = editDistance(lower, candidate.toLowerCase())
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost)
    }
    row = next
  }
  return row[b.length] ?? 0
}

/** `args` changed after construction: build a new object and move everything over. */
function recreate(instance: Instance, args: unknown): void {
  const old = instance.object
  const parent = instance.parent
  const wasLinked = parent && (instance.attachment || old.parent === parent.object)
  if (wasLinked) unlink(instance)
  instance.object = construct(instance.tag, args)
  track(instance)
  stats.recreated++
  for (const [name, value] of Object.entries(instance.props)) {
    if (name !== "args" && !ownerOf(instance, name)) applyProp(instance, name, value)
  }
  pluginsSawObject(instance, old)
  for (const child of instance.children) {
    unlink(child)
    link(instance, child)
  }
  if (old.isObject3D) {
    instance.object.position.copy(old.position)
    instance.object.quaternion.copy(old.quaternion)
    instance.object.scale.copy(old.scale)
  }
  if (wasLinked && parent) link(parent, instance)
  // dispose={null}: keep the previous args object (shared GPU resources).
  if (instance.props.dispose !== null && typeof old.dispose === "function") {
    old.dispose()
    stats.disposed++
  }
}

/** <primitive object={...}> got a new object: move props, children and the link to it. */
function swapPrimitive(instance: Instance, object: unknown): void {
  instance.props["object"] = object
  if (object === instance.object) return
  // undefined or null shows nothing yet: object={gltf()?.scene} while it loads.
  const next = object ?? undefined
  if (next !== undefined && typeof next !== "object") {
    throw new TigaError("TIGA_E013", describeProp(instance, "object", object))
  }
  const parent = instance.parent
  if (parent) unlink(instance)
  for (const child of instance.children) unlink(child)
  const previous = instance.object
  instance.object = next
  pluginsSawObject(instance, previous)
  if (next === undefined) return
  track(instance)
  for (const [name, value] of Object.entries(instance.props)) {
    if (name !== "object" && name !== "args" && !ownerOf(instance, name)) {
      applyProp(instance, name, value)
    }
  }
  for (const child of instance.children) link(instance, child)
  if (parent) link(parent, instance)
}

const sameArgs = (a: unknown, b: unknown): boolean =>
  sameValue(a, b) || JSON.stringify(a) === JSON.stringify(b)

/** The element's `args` have a value: rebuild its object if they differ. */
function setArgs(node: Instance, value: unknown): void {
  const before = node.props["args"]
  node.props["args"] = value
  if (before !== undefined && sameArgs(before, value)) return
  if (before === undefined && !(Array.isArray(value) && value.length > 0)) return
  recreate(node, value)
}

/**
 * `args` that read something arrive as a function (@solid-tiga/vite wraps
 * them), so the first object already gets them. Follows them from then on.
 * While they still load, the object is built without them, then rebuilt.
 * When they throw, that error goes on: Solid keeps it for the <Errored>, and a
 * class built without its args would throw another one over it.
 */
function constructLive(tag: string, read: () => unknown): Instance {
  let node: Instance | undefined
  let args: unknown
  let failure: { error: unknown } | undefined
  createRenderEffect(
    () => {
      failure = undefined
      try {
        return (args = read())
      } catch (error) {
        if (!(error instanceof NotReadyError)) failure = { error }
        throw error
      }
    },
    (value) => {
      if (!node || node.props["args"] === value) return
      changed(node, "prop", "args")
      setArgs(node, value)
    },
    { name: `${tag}.args` },
  )
  if (failure) throw failure.error
  node = new Instance(tag, construct(tag, args))
  node.props["args"] = args
  return node
}

/** Equal, or arrays of equal items: [1, 0, 0] and a new [1, 0, 0]. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((item, i) => Object.is(item, b[i]))
}

const renderer: Renderer<Instance> = createRenderer<Instance>({
  createElement(tag, staticProps) {
    if (tag === PRIMITIVE) {
      // The object is the user's: a loaded glTF scene, a controls instance.
      // `object={gltf.scene}` is not a literal, so it usually arrives later.
      const instance = new Instance(tag, undefined)
      instance.owned = false
      if (checkPropValues) instance.createdIn = getOwner()
      if (pluginScopes > 0) joinPlugins(instance)
      for (const [name, value] of Object.entries(staticProps ?? {})) {
        if (name === "object") swapPrimitive(instance, value)
        else applyProp(instance, name, value)
      }
      return instance
    }
    // Only literal props arrive here, and `args` as a function when they read
    // something. Compiled without @solid-tiga/vite, `args={[size(), 1, 1]}`
    // arrives later through setProperty, after the object was built without.
    const args = staticProps?.["args"]
    const instance = track(
      typeof args === "function"
        ? constructLive(tag, args as () => unknown)
        : new Instance(tag, construct(tag, args)),
    )
    if (checkPropValues) {
      instance.createdIn = getOwner()
      markDefaults(instance.object)
    }
    if (pluginScopes > 0) joinPlugins(instance)
    for (const [name, value] of Object.entries(staticProps ?? {})) {
      if (name !== "args") applyProp(instance, name, value)
      else if (typeof value !== "function") instance.props["args"] = value
    }
    return instance
  },
  createTextNode(text) {
    // three has no text nodes, but Solid needs them for whitespace and markers.
    const instance = new Instance(TEXT, undefined)
    instance.props["text"] = text
    return instance
  },
  isTextNode: (node) => node.tag === TEXT,
  replaceText(node, text) {
    node.props["text"] = text
  },
  setProperty(node, name, value) {
    // An effect that reads several signals sets all of its props again when
    // one changes, and `position={[x(), 0, 0]}` is a new array every time.
    // A value equal to the one applied is skipped, so it costs no work and,
    // in demand mode, no frame.
    if (name !== "args" && name in node.props && sameValue(node.props[name], value)) return
    // A handler swap changes nothing on screen; everything else here does.
    if (!isEventName(name)) changed(node, "prop", name)
    if (node.tag === PRIMITIVE && name === "object") {
      swapPrimitive(node, value)
      return
    }
    if (name === "args") {
      setArgs(node, value)
      return
    }
    if (name === "attach" && node.parent && value !== node.props["attach"]) {
      const parent = node.parent
      unlink(node)
      node.props["attach"] = value
      if (parent) link(parent, node)
      return
    }
    applyProp(node, name, value)
  },
  getParentNode: (node) => node.parent,
  getFirstChild: (node) => node.children[0],
  getNextSibling(node) {
    const siblings = node.parent?.children
    return siblings?.[siblings.indexOf(node) + 1]
  },
  insertNode(parent, node, anchor) {
    if (!(node instanceof Instance)) throw new TigaError("TIGA_E003", String(node))
    if (node === anchor) return
    if (node.pendingDispose) {
      node.pendingDispose = false
      stats.cancelledDisposals++
    }
    revive(node)
    if (node.parent) {
      const old = node.parent.children
      old.splice(old.indexOf(node), 1)
      unlink(node)
    }
    const index = anchor == null ? parent.children.length : parent.children.indexOf(anchor)
    parent.children.splice(index, 0, node)
    node.parent = parent
    if (node.tag !== TEXT && parent.tag !== TEXT) {
      link(parent, node)
      changed(node, "insert")
    }
  },
  removeNode,
})

function removeNode(parent: Instance, node: Instance): void {
  const index = parent.children.indexOf(node)
  if (index >= 0) parent.children.splice(index, 1)
  node.parent = undefined
  if (node.tag === TEXT) return
  unlink(node)
  changed(parent, "remove", undefined, node)
  scheduleDispose(node)
}

/** The nodes an inserted value put under `parent`, as universal's render tracks them. */
function mountedNodes(parent: Instance, value: unknown, out: Instance[] = []): Instance[] {
  if (Array.isArray(value)) for (const item of value) mountedNodes(parent, item, out)
  else if (value instanceof Instance) out.push(value)
  else if ((typeof value === "string" || typeof value === "number") && parent.children[0])
    out.push(parent.children[0])
  return out
}

// The names compiled JSX imports from "solid-tiga". @solidjs/compiler decides which
// of these a file uses, so all of them stay exported.
/**
 * Render JSX into a root made with rootOf(). Returns a function that unmounts
 * and disposes everything the render created.
 */
export function render(code: () => TigaElement, root: Instance): () => void {
  if (!(root instanceof Instance)) throw new TigaError("TIGA_E004", String(root))
  // universal's render(), except for its closing flush(). Under an owner
  // (<Canvas> in its body, a portal), that flush would run every effect
  // queued anywhere in the app with this owner as the current scope, so an
  // effect callback's write counts as a write in an owned scope
  // (REACTIVE_WRITE_IN_OWNED_SCOPE) and halts Solid. Solid flushes on its own
  // there. At the top level the mount stays synchronous, as before.
  const flushNow = getOwner() === null
  let dispose: (() => void) | undefined
  let disposed = false
  let mounted: Instance[] = []
  const unmountNodes = (): void => {
    for (const node of mounted) if (node.parent === root) removeNode(root, node)
    mounted = []
  }
  try {
    createRoot((done) => {
      dispose = done
      const tree = code()
      const insert = renderer.insert as (
        parent: Instance,
        value: () => unknown,
        marker: undefined,
        initial: undefined,
        options: { schedule: boolean; name: string; onUpdate: (value: unknown) => void },
      ) => void
      insert(root, () => tree, undefined, undefined, {
        schedule: true,
        name: "renderer render",
        onUpdate: (value) => (mounted = mountedNodes(root, value)),
      })
    })
    if (flushNow) flush()
  } catch (error) {
    dispose?.()
    unmountNodes()
    throw error
  }
  return () => {
    if (disposed) return
    disposed = true
    dispose?.()
    unmountNodes()
  }
}
export const effect: Renderer<Instance>["effect"] = renderer.effect
export const memo: Renderer<Instance>["memo"] = renderer.memo
export const createComponent: Renderer<Instance>["createComponent"] = renderer.createComponent
export const createElement: Renderer<Instance>["createElement"] = renderer.createElement
export const createTextNode: Renderer<Instance>["createTextNode"] = renderer.createTextNode
export const insertNode: Renderer<Instance>["insertNode"] = renderer.insertNode
export const insert: Renderer<Instance>["insert"] = renderer.insert
export const spread: Renderer<Instance>["spread"] = renderer.spread
export const setProp: Renderer<Instance>["setProp"] = renderer.setProp
export const mergeProps: Renderer<Instance>["mergeProps"] = renderer.mergeProps
export const applyRef: Renderer<Instance>["applyRef"] = renderer.applyRef
/**
 * A ref runs as the element is made, which can be before async data under it
 * has landed. A ref that reads such a value would throw NotReady into the
 * component that is being made: Solid makes the component again, and its
 * ref throws again, a loop that never yields. R3F runs refs after Suspense
 * resolves, so R3F code reads loaded data in refs. Do the same: a ref that
 * hits a pending read runs again once its scope has settled.
 */
export const ref: Renderer<Instance>["ref"] = (fn, element) => {
  const attempt = (): void => {
    try {
      runDetached(() => renderer.ref(fn, element))
    } catch (error) {
      if (!(error instanceof NotReadyError) || !getOwner()) throw error
      onSettled(attempt)
    }
  }
  attempt()
}

/**
 * Set props on a three object you hold, the way JSX props are set: vectors
 * and colors through set(), a number on a vector through setScalar(), the rest
 * assigned, with the same TIGA_E008 checks. As R3F's applyProps().
 * Event handlers and `attach` have no meaning here and are ignored.
 */
export function applyProps(object: object, props: Record<string, unknown>): void {
  const instance = new Instance("object", object)
  for (const [name, value] of Object.entries(props)) {
    if (name !== "attach" && name !== "args" && name !== "dispose" && !isEventName(name)) {
      applyProp(instance, name, value)
    }
  }
}

/**
 * Call `listener` whenever something visible changes under `root`: a prop
 * applied, an args recreate, a node added or removed. Event handlers and text
 * do not count. A platform's demand mode passes its loop's invalidate().
 * Returns a function that stops it. One listener per root.
 *
 * `trace`, when given, hears every change with what changed, including the
 * ones `listener` hears only once per batch. A platform passes it to its
 * loop's trace.
 */
/**
 * Where an element was written, for a dev report: `<mesh> in <Box>`, with
 * the file and line when `tiga({ editor: true })` tagged it. Reads Solid's
 * dev-only owner names, so production builds give the tag alone.
 */
// Solid 2's dev-only owner fields (solid-js observedComponent).
const OWNER_NAME = "_name"
const OWNER_PARENT = "_parent"
const OWNER_COMPONENT = "_component"

/** Tiga components that render children written elsewhere. */
const tigaWrappers = new Set(["<Plugins>", "<Canvas>", "<Editor>", "<T>"])

/** Solid's control flow, which renders children written elsewhere too. Dev only. */
const solidFlow: readonly { name: string }[] =
  process.env.NODE_ENV !== "production"
    ? [For, Repeat, Show, Switch, Match, Errored, Loading, Reveal]
    : []

/**
 * Whether `owner` is one of Solid's flow components. Told by the function, so
 * your own <Switch> keeps its name. Solid also names the memo inside <For>
 * "<For>": that one, and its "observe" build, have only the name to go by.
 */
function isSolidFlow(owner: Record<string, unknown>, name: string): boolean {
  const made = (owner[OWNER_COMPONENT] as { fn?: unknown } | undefined)?.fn
  return solidFlow.some((flow) => (made ? flow === made : `<${flow.name}>` === name))
}

/** The component that created `instance`, such as "<Box>". Dev only: undefined in production. */
export function componentOf(instance: Instance): string | undefined {
  return componentNameOf(instance.createdIn)
}

/** The component `from` belongs to, such as "<Box>". Dev only: undefined in production. */
export function componentNameOf(from: Owner | null | undefined): string | undefined {
  // Solid 2 names a component's owner "<Box>" in dev. Private fields: read with care.
  let owner = from as Record<string, unknown> | null | undefined
  for (let depth = 0; owner && depth < 50; depth++) {
    const name = owner[OWNER_NAME]
    // Components are capitalised; Solid also names owners such as "<provider>".
    // <For> and Tiga's own wrappers render your children, so the author is further up.
    if (
      typeof name === "string" &&
      /^<[A-Z]/.test(name) &&
      !tigaWrappers.has(name) &&
      !isSolidFlow(owner, name)
    ) {
      return name
    }
    owner = owner[OWNER_PARENT] as typeof owner
  }
  return undefined
}

export function describeInstance(instance: Instance, part?: string): string {
  let text = part ? `<${tagName(instance.tag)}> ${part}` : `<${tagName(instance.tag)}>`
  const component = componentOf(instance)
  if (component) text += ` in ${component}`
  // "file:line:column:hash", from tiga({ editor: true }): show file:line.
  const source = instance.props[SOURCE_PROP]
  if (typeof source === "string") text += ` (${source.split(":").slice(0, -2).join(":")})`
  return text
}

export function observeRoot(root: Instance, listener: () => void, trace?: ChangeTrace): () => void {
  root.onChange = listener
  root.onTrace = trace
  return () => {
    if (root.onChange === listener) root.onChange = undefined
    if (root.onTrace === trace) root.onTrace = undefined
  }
}

/**
 * The `observeRoot()` pair for a frame loop: every change asks for a frame,
 * and while the loop traces, each one is named in the trace.
 */
export function observeRootFor(root: Instance, loop: FrameLoopLike): () => void {
  return observeRoot(
    root,
    // While tracing, the trace below already asked, with the reason.
    () => {
      if (!loop.tracing) loop.invalidate()
    },
    (change, node, prop) => {
      // One boolean when nobody traces: the tag is named only for a trace.
      if (!loop.tracing) return
      const tag = tagName(node.tag)
      loop.invalidate(
        1,
        prop === undefined
          ? { kind: "change", change, tag }
          : { kind: "change", change, tag, prop },
      )
    },
  )
}

/** The part of a FrameLoop observeRootFor() needs; loop.ts imports this module. */
interface FrameLoopLike {
  readonly tracing: boolean
  invalidate(
    frames?: number,
    reason?: {
      kind: "change"
      change: "prop" | "insert" | "remove" | "plugin"
      tag: string
      prop?: string
    },
  ): void
}

/** Wrap a three object you already own (usually the Scene) as a render() root. */
export function rootOf(object: Object3D, tag = "root"): Instance {
  if (!(object instanceof Object3D)) throw new TigaError("TIGA_E004", String(object))
  return track(new Instance(tag, object))
}
