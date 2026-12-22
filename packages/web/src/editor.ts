// <Editor>: select an object in the canvas, drag it with three's
// TransformControls, and write the new transform into the source file.
//
// Needs tiga({ editor: true }) from @solid-tiga/vite, which tags each element
// with where it is written, and the dev server's HMR channel:
//
//     <Canvas>
//       <Editor hot={import.meta.hot}>
//         <Scene />
//       </Editor>
//     </Canvas>
//
// W, E and R switch between move, rotate and scale. Escape deselects.
// Ctrl+Z (Cmd+Z) undoes the last write, in the page and in the file.
//
// Other props are edited from your own panel: onSelect gives the selected
// element and its parts (material, geometry), each able to read its literal
// props from the file and write one back.

import { createComponent, onCleanup } from "solid-js"
import {
  applyProps,
  Plugins,
  useFrame,
  useThree,
  type PluginNode,
  type TigaElement,
  type TigaPlugin,
} from "solid-tiga"
import { Object3D, Raycaster, Vector2, Vector3 } from "three"
import {
  TransformControls,
  type TransformControlsMode,
} from "three/addons/controls/TransformControls.js"

/** The part of Vite's `import.meta.hot` the editor uses. */
export interface EditorChannel {
  send(event: string, data?: unknown): void
  on(event: string, listener: (data: unknown) => void): void
  off?(event: string, listener: (data: unknown) => void): void
}

/** A value the editor writes: a number, a string, a boolean, or a list of numbers. */
export type EditorValue = number | string | boolean | readonly number[]

/** An element's props as the file writes them. */
export interface EditorLiterals {
  /** Props written as literals, as written: `color="orange"` stays "orange". A bare `castShadow` is true. */
  literals: Record<string, EditorValue>
  /** Props set some other way (`color={color()}`, a spread as "..."), which the editor leaves alone. */
  other: string[]
}

/** One element the selection holds: the selected one, or a part attached to it. */
export interface EditorTarget {
  readonly node: PluginNode
  /**
   * Why commit() would refuse every prop of this element, or undefined if it
   * can write: an element inside `<For>` draws more than one object.
   */
  readonly locked: string | undefined
  /** Its literal props as the file holds them now. Call it before commit(). */
  read(): Promise<EditorLiterals | { error: string }>
  /** Show `value` on the page only, as a slider moves. */
  preview(prop: string, value: EditorValue): void
  /**
   * Show `value` and write it to the file; Ctrl+Z undoes it. Only a prop
   * read() listed as a literal can be written: anything else is refused.
   */
  commit(prop: string, value: EditorValue): void
}

export interface EditorProps {
  /** `import.meta.hot`. Without it the editor still moves objects but writes nothing. */
  hot?: EditorChannel | undefined
  /** True while a drag is under way: turn your orbit controls off. */
  onDragChange?: (dragging: boolean) => void
  /**
   * The selection changed: the selected element first, then the parts
   * attached to its object (material, geometry) that are written in a file.
   * Empty when nothing is selected.
   */
  onSelect?: (targets: EditorTarget[]) => void
  /** The editor showed a new value: a commit, a write put back after an error, an undo. */
  onChange?: (node: PluginNode, prop: string, value: EditorValue) => void
  /** A write to the source file failed. Logged with console.warn when unset. */
  onError?: (message: string) => void
  children?: TigaElement
}

interface Written {
  source: string
  id?: number
  ok?: true
  error?: string
}

type Transform = "position" | "rotation" | "scale"
const transforms = new Set<string>(["position", "rotation", "scale"])

/** One edit: what it changed, and back to what. Values are exact; writes round them. */
interface Change {
  node: PluginNode
  prop: string
  before: EditorValue
  after: EditorValue
  /** Sent by Ctrl+Z: a failure puts `after` back, and success adds no history. */
  undo?: boolean
}

/** How long read() waits for the dev server. */
export const readTimeoutMs = 5000

const propOf: Record<TransformControlsMode, Transform> = {
  translate: "position",
  rotate: "rotation",
  scale: "scale",
}
/** Four decimals: a drag's transform. */
const round = (value: number): number => Math.round(value * 1e4) / 1e4
/** For other props: four significant digits below 1, so a `shadow-bias` of -0.00004 stays. */
const roundFine = (value: number): number =>
  Math.abs(value) < 1 ? Number(value.toPrecision(4)) : round(value)

/**
 * The smallest scale a drag can reach. TransformControls goes through 0 to
 * negative, and an object at scale 0 can't be seen or clicked again.
 */
export const minScale = 0.01

/** One drag can't make an object smaller than this share of its scale when the drag began. */
export const minScaleRatio = 0.1

/** One transform prop of `object`, as [x, y, z]. */
function valueOf(object: Object3D, prop: Transform): number[] {
  const { x, y, z } = object[prop]
  return [x, y, z]
}

/** Put `value` on `object`: a transform directly, anything else as Tiga applies a prop. */
function setValue(object: object, prop: string, value: EditorValue): void {
  if (object instanceof Object3D && transforms.has(prop) && Array.isArray(value)) {
    const [x = 0, y = 0, z = 0] = value as readonly number[]
    if (prop === "rotation") object.rotation.set(x, y, z)
    else object[prop as "position" | "scale"].set(x, y, z)
    return
  }
  applyProps(object, { [prop]: value })
}

/** `value` as the file gets it: numbers rounded. */
function written(prop: string, value: EditorValue): EditorValue {
  const rounded = transforms.has(prop) ? round : roundFine
  if (typeof value === "number") return rounded(value)
  if (Array.isArray(value)) return (value as readonly number[]).map(rounded)
  return value
}

/** Is `part` the material or geometry of `object`? */
function isPartOf(part: unknown, object: unknown): boolean {
  if (!part || !object || typeof object !== "object") return false
  const { material, geometry } = object as { material?: unknown; geometry?: unknown }
  return (
    part === geometry || part === material || (Array.isArray(material) && material.includes(part))
  )
}

/** How far from the camera a drag may take an object, as a share of camera.far. */
export const reachOfFar = 0.9
const scratch = new Vector3()
const scratch2 = new Vector3()

/** The smallest scale one drag may reach on an axis that started at `start`. */
const floorOf = (start: number): number => Math.max(minScale, Math.abs(start) * minScaleRatio)

/** Would the file hold the same for `a` and `b`? */
function same(prop: string, a: EditorValue, b: EditorValue): boolean {
  const [left, right] = [written(prop, a), written(prop, b)]
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      (left as readonly number[]).every((value, index) => value === right[index])
    )
  }
  return left === right
}

/** Edit the scene inside it in the browser, writing changes back to the source. */
export function Editor(props: EditorProps): TigaElement {
  const three = useThree()
  const nodes = new Set<PluginNode>()
  const plugin: TigaPlugin = {
    name: "editor",
    setup(node) {
      nodes.add(node)
      return {
        cleanup: () => {
          nodes.delete(node)
          // A remount (a save, an HMR update) leaves nothing to edit.
          if (node === selected || shown.includes(node)) select(undefined)
        },
      }
    },
  }

  let selected: PluginNode | undefined
  /** What onSelect was last given. */
  let shown: PluginNode[] = []
  let controls: TransformControls | undefined
  let helper: Object3D | undefined
  /** Removes the canvas and key listeners. connect() runs in a frame callback, which has no owner. */
  let disconnect: (() => void) | undefined
  const warn = (message: string): void => {
    if (props.onError) props.onError(message)
    // oxlint-disable-next-line no-console
    else console.warn(`[tiga editor] ${message}`)
  }

  /** The editable node that owns `object`, walking up from a raycast hit. */
  function nodeFor(object: Object3D | null): PluginNode | undefined {
    for (let at = object; at; at = at.parent) {
      if (at === helper) return undefined
      for (const node of nodes) if (node.object === at && node.source) return node
    }
    return undefined
  }

  function select(node: PluginNode | undefined): void {
    const again = node === selected
    selected = node
    if (node && node.object instanceof Object3D) controls?.attach(node.object)
    else controls?.detach()
    // A locked element shows the gizmo but can't be dragged: one drag would
    // move every copy. Say why once, on select, instead of after each drag.
    const locked = node ? lockOf(node) : undefined
    if (controls) controls.enabled = locked === undefined
    if (locked && !again) warn(locked)
    three.invalidate({ source: "editor" })
    if (!props.onSelect) return
    if (!node) {
      if (shown.length === 0) return
      shown = []
      props.onSelect([])
      return
    }
    const parts = [...nodes].filter(
      (other) => other !== node && other.source && isPartOf(other.object, node.object),
    )
    shown = [node, ...parts]
    props.onSelect(shown.map(targetOf))
  }

  /** Each node's literal values as the file holds them, from read() and the editor's own writes. */
  const inFile = new WeakMap<PluginNode, Map<string, EditorValue>>()
  let nextId = 1
  const reads = new Map<number, (result: EditorLiterals | { error: string }) => void>()

  function read(node: PluginNode): Promise<EditorLiterals | { error: string }> {
    const source = node.source
    const hot = props.hot
    if (!source || !hot) return Promise.resolve({ error: "no hot channel: nothing to read" })
    const id = nextId++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        reads.delete(id)
        resolve({ error: "the dev server did not answer" })
      }, readTimeoutMs)
      reads.set(id, (result) => {
        clearTimeout(timer)
        if (!("error" in result)) inFile.set(node, new Map(Object.entries(result.literals)))
        resolve(result)
      })
      hot.send("tiga:read", { source, id })
    })
  }

  function targetOf(node: PluginNode): EditorTarget {
    return {
      node,
      get locked() {
        return lockOf(node)
      },
      read: () => read(node),
      preview(prop, value) {
        if (node.object && typeof node.object === "object") setValue(node.object, prop, value)
        node.changed()
        three.invalidate({ source: "editor" })
      },
      commit(prop, value) {
        const before = inFile.get(node)?.get(prop)
        if (before === undefined) {
          warn(
            `<${node.tag}> ${prop} is not a literal in the file; read() lists what can be written`,
          )
          return
        }
        const change: Change = { node, prop, before, after: value }
        if (refuse(change)) return
        show(change, value)
        if (!same(prop, before, value)) send(change, value)
      },
    }
  }

  const onRead = (data: (EditorLiterals | { error: string }) & { id: number }): void => {
    const { id, ...result } = data
    const resolve = reads.get(id)
    reads.delete(id)
    resolve?.(result as EditorLiterals | { error: string })
  }

  /** The drag under way: the node, the prop and its value when the drag began. */
  let drag:
    | {
        node: PluginNode
        prop: Transform
        before: number[]
        scale: [number, number, number]
        lastSeen: Vector3
      }
    | undefined
  /** Writes sent and not answered yet, by request id. */
  const pending = new Map<number, Change>()
  /** Writes the server made, newest last, for Ctrl+Z. */
  const history: Change[] = []

  /** Show `value` on `change.node`, on the page only. */
  function show(change: Change, value: EditorValue): void {
    const object = change.node.object
    if (!object || typeof object !== "object") return
    setValue(object, change.prop, value)
    change.node.changed()
    three.invalidate({ source: "editor" })
    props.onChange?.(change.node, change.prop, value)
  }

  function send(change: Change, value: EditorValue): void {
    const source = change.node.source
    if (!source || !props.hot) return
    const id = nextId++
    pending.set(id, change)
    // The file holds it unless the server says otherwise.
    inFile.get(change.node)?.set(change.prop, value)
    const { prop } = change
    props.hot.send("tiga:write", {
      source,
      id,
      props: { [prop]: written(prop, value) },
      // The server sees by it that a {...spread} sets the prop, not the attribute.
      applied: { [prop]: change.node.props[prop] },
    })
  }

  /** Why nothing of `node` can be written, or undefined if it can. */
  function lockOf(node: PluginNode): string | undefined {
    const source = node.source
    // Written inside a list: one edit would change every item, even while the
    // list holds one.
    if (node.list)
      return `${source} is inside ${node.list}: one edit would change every item; not written`
    const copies = [...nodes].filter((other) => other.source === source).length
    if (copies > 1) {
      return `${source} draws ${copies} objects (a list or a reused component); not written`
    }
    if (!props.hot) {
      return "no hot channel: pass hot={import.meta.hot} to write changes to the source"
    }
    return undefined
  }

  /** Why `change` can't be written, after putting the page back; undefined if it can. */
  function refuse(change: Change): string | undefined {
    const refused = lockOf(change.node)
    if (refused) {
      // The page shows only what the file holds.
      show(change, change.before)
      warn(refused)
    }
    return refused
  }

  /** A drag ended: write it, or put the object back if it can't be written. */
  function finish(): void {
    const started = drag
    drag = undefined
    const object = started?.node.object
    if (!started?.node.source || !(object instanceof Object3D)) return
    const change: Change = {
      node: started.node,
      prop: started.prop,
      before: started.before,
      after: valueOf(object, started.prop),
    }
    if (same(change.prop, change.before, change.after) || refuse(change)) return
    props.onChange?.(change.node, change.prop, change.after)
    send(change, change.after)
  }

  /** Ctrl+Z: put the last written change back, on the page and in the file. */
  function undo(): void {
    const change = history.pop()
    if (!change || !nodes.has(change.node)) return
    show(change, change.before)
    send({ ...change, undo: true }, change.before)
  }

  const onWritten = (data: Written): void => {
    if (data.id === undefined) return
    const change = pending.get(data.id)
    pending.delete(data.id)
    if (!change) return
    if (data.error) {
      warn(data.error)
      const back = change.undo ? change.after : change.before
      inFile.get(change.node)?.set(change.prop, back)
      show(change, back)
    } else if (!change.undo) history.push(change)
  }

  function connect(element: HTMLElement): void {
    const made = new TransformControls(three.camera, element)
    controls = made
    helper = made.getHelper()
    three.scene.add(helper)
    made.addEventListener("change", () => {
      selected?.changed()
      three.invalidate({ source: "editor" })
    })
    made.addEventListener("objectChange", () => {
      const object = made.object
      if (!object || !drag) return
      if (made.mode === "translate") {
        // Near the axis that points at the camera, one pixel moves the object
        // a long way. Past the camera's far plane it isn't drawn at all, so it
        // stays at the last place it could still be seen.
        const far = (three.camera as { far?: number }).far
        const cameraAt = three.camera.getWorldPosition(scratch)
        const distance = object.getWorldPosition(scratch2).distanceTo(cameraAt)
        if (far !== undefined && distance > far * reachOfFar) object.position.copy(drag.lastSeen)
        else drag.lastSeen.copy(object.position)
        return
      }
      if (made.mode !== "scale") return
      const [x, y, z] = drag.scale
      const { scale } = object
      scale.set(
        Math.max(scale.x, floorOf(x)),
        Math.max(scale.y, floorOf(y)),
        Math.max(scale.z, floorOf(z)),
      )
    })
    made.addEventListener("dragging-changed", (event) => {
      const dragging = event.value as boolean
      props.onDragChange?.(dragging)
      const object = selected?.object
      if (dragging && selected && object instanceof Object3D) {
        const prop = propOf[made.mode]
        const { x, y, z } = object.scale
        drag = {
          node: selected,
          prop,
          before: valueOf(object, prop),
          scale: [x, y, z],
          lastSeen: object.position.clone(),
        }
      } else if (!dragging) finish()
    })

    const raycaster = new Raycaster()
    const pointer = new Vector2()
    let down: { x: number; y: number } | undefined
    const onDown = (event: PointerEvent): void => {
      down = made.axis === null ? { x: event.clientX, y: event.clientY } : undefined
    }
    const onUp = (event: PointerEvent): void => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) return
      const rect = element.getBoundingClientRect()
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, three.camera)
      const hit = raycaster
        .intersectObject(three.scene, true)
        .map((intersection) => nodeFor(intersection.object))
        .find((node) => node !== undefined)
      select(hit)
    }
    const onKey = (event: KeyboardEvent): void => {
      // Typing in a form field is not a command.
      const target = event.target as { closest?: (selector: string) => unknown } | null
      if (target?.closest?.("input, textarea, select, [contenteditable]")) return
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault()
        undo()
        return
      }
      // Caps Lock or Shift sends "E": the same command. Ctrl, Cmd or Alt with it is
      // a shortcut of the browser or the page, not a mode.
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const mode = (
        { w: "translate", e: "rotate", r: "scale" } as Record<string, TransformControlsMode>
      )[key]
      if (mode) made.setMode(mode)
      else if (event.key === "Escape") select(undefined)
      else return
      three.invalidate({ source: "editor" })
    }
    element.addEventListener("pointerdown", onDown)
    element.addEventListener("pointerup", onUp)
    // Keys go to the page the canvas is on; a canvas outside a document has none.
    const doc = element.ownerDocument as Document | null | undefined
    const keys = typeof doc?.addEventListener === "function" ? doc : undefined
    keys?.addEventListener("keydown", onKey)
    disconnect = () => {
      element.removeEventListener("pointerdown", onDown)
      element.removeEventListener("pointerup", onUp)
      keys?.removeEventListener("keydown", onKey)
    }
  }

  // The canvas exists only once <Canvas> has started WebGPU. <Canvas> may
  // also swap the camera; a new one is drawn before anyone can click on it,
  // so the gizmo follows it here, on the frame that first draws it.
  useFrame(
    () => {
      const element = three.renderer?.domElement
      if (!controls && element) connect(element)
      if (controls && controls.camera !== three.camera) {
        controls.camera = three.camera
        three.invalidate({ source: "editor" })
      }
    },
    { autoInvalidate: false },
  )
  props.hot?.on("tiga:written", onWritten as (data: unknown) => void)
  props.hot?.on("tiga:read", onRead as (data: unknown) => void)
  onCleanup(() => {
    props.hot?.off?.("tiga:written", onWritten as (data: unknown) => void)
    props.hot?.off?.("tiga:read", onRead as (data: unknown) => void)
    for (const resolve of reads.values()) resolve({ error: "the editor was unmounted" })
    reads.clear()
    disconnect?.()
    controls?.detach()
    controls?.dispose()
    helper?.removeFromParent()
  })

  return createComponent(Plugins, {
    use: [plugin],
    get children() {
      return props.children
    },
  }) as unknown as TigaElement
}
