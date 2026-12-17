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

import { createComponent, onCleanup } from "solid-js"
import {
  Plugins,
  useFrame,
  useThree,
  type PluginNode,
  type TigaElement,
  type TigaPlugin,
} from "solid-tiga"
import { Object3D, Raycaster, Vector2 } from "three"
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

const propOf: Record<TransformControlsMode, "position" | "rotation" | "scale"> = {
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

/** The written value of one transform prop of `object`. */
function valueOf(object: Object3D, prop: "position" | "rotation" | "scale"): number[] {
  const { x, y, z } = object[prop]
  return [round(x), round(y), round(z)]
}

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

  function write(): void {
    const node = selected
    if (!node?.source || !(node.object instanceof Object3D) || !controls) return
    const copies = [...nodes].filter((other) => other.source === node.source).length
    if (copies > 1) {
      warn(`${node.source} draws ${copies} objects (a list or a reused component); not written`)
      return
    }
    if (!props.hot) {
      warn("no hot channel: pass hot={import.meta.hot} to write changes to the source")
      return
    }
    const prop = propOf[controls.mode]
    props.hot.send("tiga:write", {
      source: node.source,
      props: { [prop]: valueOf(node.object, prop) },
    })
  }

  const onWritten = (data: Written): void => {
    if (data.error) warn(data.error)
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
      if (made.mode !== "scale" || !object) return
      const { scale } = object
      scale.set(
        Math.max(scale.x, minScale),
        Math.max(scale.y, minScale),
        Math.max(scale.z, minScale),
      )
    })
    made.addEventListener("dragging-changed", (event) => {
      props.onDragChange?.(event.value as boolean)
      if (!event.value) write()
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
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))
        return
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

  // The canvas exists only once <Canvas> has started WebGPU.
  useFrame(
    () => {
      const element = three.renderer?.domElement
      if (!controls && element) connect(element)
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
