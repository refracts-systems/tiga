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

import { createComponent, onCleanup } from "solid-js"
import {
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
  on(event: string, listener: (data: never) => void): void
  off?(event: string, listener: (data: never) => void): void
}

export interface EditorProps {
  /** `import.meta.hot`. Without it the editor still moves objects but writes nothing. */
  hot?: EditorChannel | undefined
  /** True while a drag is under way: turn your orbit controls off. */
  onDragChange?: (dragging: boolean) => void
  /** A write to the source file failed. Logged with console.warn when unset. */
  onError?: (message: string) => void
  children?: TigaElement
}

interface Written {
  source: string
  ok?: true
  error?: string
}

type Prop = "position" | "rotation" | "scale"

/** One drag: what it changed, and back to what. Values are exact; writes round them. */
interface Change {
  node: PluginNode
  prop: Prop
  before: number[]
  after: number[]
  /** Sent by Ctrl+Z: a failure puts `after` back, and success adds no history. */
  undo?: boolean
}

const propOf: Record<TransformControlsMode, Prop> = {
  translate: "position",
  rotate: "rotation",
  scale: "scale",
}
const round = (value: number): number => Math.round(value * 1e4) / 1e4

/**
 * The smallest scale a drag can reach. TransformControls goes through 0 to
 * negative, and an object at scale 0 can't be seen or clicked again.
 */
export const minScale = 0.01

/** One drag can't make an object smaller than this share of its scale when the drag began. */
export const minScaleRatio = 0.1

/** One transform prop of `object`, as [x, y, z]. */
function valueOf(object: Object3D, prop: Prop): number[] {
  const { x, y, z } = object[prop]
  return [x, y, z]
}

function setValue(object: Object3D, prop: Prop, [x = 0, y = 0, z = 0]: readonly number[]): void {
  if (prop === "rotation") object.rotation.set(x, y, z)
  else object[prop].set(x, y, z)
}

/** How far from the camera a drag may take an object, as a share of camera.far. */
export const reachOfFar = 0.9
const scratch = new Vector3()
const scratch2 = new Vector3()

/** The smallest scale one drag may reach on an axis that started at `start`. */
const floorOf = (start: number): number => Math.max(minScale, Math.abs(start) * minScaleRatio)

const same = (a: readonly number[], b: readonly number[]): boolean =>
  a.every((value, index) => round(value) === round(b[index] ?? Number.NaN))

/** Edit the scene inside it in the browser, writing changes back to the source. */
export function Editor(props: EditorProps): TigaElement {
  const three = useThree()
  const nodes = new Set<PluginNode>()
  const plugin: TigaPlugin = {
    name: "editor",
    setup(node) {
      nodes.add(node)
      return { cleanup: () => nodes.delete(node) }
    },
  }

  let selected: PluginNode | undefined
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
    selected = node
    if (node && node.object instanceof Object3D) controls?.attach(node.object)
    else controls?.detach()
    three.invalidate()
  }

  /** The drag under way: the node, the prop and its value when the drag began. */
  let drag:
    | (Omit<Change, "after"> & { scale: [number, number, number]; lastSeen: Vector3 })
    | undefined
  /** Writes sent and not answered yet, by source. */
  const pending = new Map<string, Change>()
  /** Writes the server made, newest last, for Ctrl+Z. */
  const history: Change[] = []

  /** Put `change.node` back to `value`, on the page only. */
  function show(change: Change, value: readonly number[]): void {
    if (!(change.node.object instanceof Object3D)) return
    setValue(change.node.object, change.prop, value)
    change.node.changed()
    three.invalidate()
  }

  function send(change: Change, value: readonly number[]): void {
    const source = change.node.source
    if (!source || !props.hot) return
    pending.set(source, change)
    props.hot.send("tiga:write", { source, props: { [change.prop]: value.map(round) } })
  }

  /** A drag ended: write it, or put the object back if it can't be written. */
  function finish(): void {
    const started = drag
    drag = undefined
    const object = started?.node.object
    if (!started?.node.source || !(object instanceof Object3D)) return
    const change: Change = { ...started, after: valueOf(object, started.prop) }
    if (same(change.before, change.after)) return
    const source = started.node.source
    const copies = [...nodes].filter((other) => other.source === source).length
    let refused: string | undefined
    if (copies > 1) {
      refused = `${source} draws ${copies} objects (a list or a reused component); not written`
    } else if (!props.hot) {
      refused = "no hot channel: pass hot={import.meta.hot} to write changes to the source"
    }
    if (refused) {
      // The page shows only what the file holds.
      show(change, change.before)
      warn(refused)
      return
    }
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
    const change = pending.get(data.source)
    pending.delete(data.source)
    if (data.error) {
      warn(data.error)
      if (change) show(change, change.undo ? change.after : change.before)
    } else if (change && !change.undo) history.push(change)
  }

  function connect(element: HTMLElement): void {
    const made = new TransformControls(three.camera, element)
    controls = made
    helper = made.getHelper()
    three.scene.add(helper)
    made.addEventListener("change", () => {
      selected?.changed()
      three.invalidate()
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
      const mode = ({ w: "translate", e: "rotate", r: "scale" } as const)[event.key]
      if (mode) made.setMode(mode)
      else if (event.key === "Escape") select(undefined)
      else return
      three.invalidate()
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
        three.invalidate()
      }
    },
    { autoInvalidate: false },
  )
  props.hot?.on("tiga:written", onWritten as (data: never) => void)
  onCleanup(() => {
    props.hot?.off?.("tiga:written", onWritten as (data: never) => void)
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
