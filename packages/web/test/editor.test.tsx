import { createSignal, flush, For, type Accessor } from "solid-js"
import { Mesh, PerspectiveCamera, Scene, type Camera, type Object3D } from "three"
import type { TransformControls } from "three/addons/controls/TransformControls.js"
import { afterEach, beforeEach, expect, it } from "vitest"
import { Editor, type EditorChannel } from "@solid-tiga/web/editor"
import {
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// <Editor> in Node: a stand-in canvas element records listeners, so the test
// can click it. What tiga({ editor: true }) would add is passed by hand.

type Listener = (event: unknown) => void

function fakeCanvas() {
  const listeners = new Map<string, Listener[]>()
  return {
    style: {},
    ownerDocument: {
      pointerLockElement: null,
      addEventListener(type: string, listener: Listener) {
        listeners.set(`doc:${type}`, [...(listeners.get(`doc:${type}`) ?? []), listener])
      },
      removeEventListener(type: string, listener: Listener) {
        listeners.set(
          `doc:${type}`,
          (listeners.get(`doc:${type}`) ?? []).filter((l) => l !== listener),
        )
      },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    addEventListener(type: string, listener: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((l) => l !== listener),
      )
    },
    /** Listeners still attached, of every type. */
    count: () => [...listeners.values()].reduce((sum, list) => sum + list.length, 0),
    setPointerCapture() {},
    releasePointerCapture() {},
    /** A click with no movement, at the middle of the canvas. */
    key(key: string, ctrlKey = false) {
      const event = { key, ctrlKey, metaKey: false, shiftKey: false, preventDefault() {} }
      for (const listener of listeners.get("doc:keydown") ?? []) listener(event)
    },
    click() {
      const event = { clientX: 50, clientY: 50, pointerId: 1, button: 0, pointerType: "mouse" }
      for (const type of ["pointerdown", "pointerup"]) {
        for (const listener of listeners.get(type) ?? []) listener(event)
      }
    },
  }
}

let unmount: (() => void) | undefined
// TransformControls reads document.pointerLockElement on each press.
beforeEach(() => {
  Object.assign(globalThis, { document: { pointerLockElement: null } })
})
afterEach(() => {
  unmount?.()
  unmount = undefined
  delete (globalThis as { document?: unknown }).document
})

function mount(code: (hot: EditorChannel) => TigaElement, swap?: Accessor<Camera>) {
  const sent: Array<[string, unknown]> = []
  const warnings: string[] = []
  const replies: Array<(data: never) => void> = []
  const hot: EditorChannel = {
    send: (event, data) => sent.push([event, data]),
    on: (_event, listener) => replies.push(listener),
  }
  /** The server's answer to a write. */
  const answer = (data: { source: string; ok?: true; error?: string }) => {
    for (const reply of replies) reply(data as never)
  }
  const canvas = fakeCanvas()
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  camera.updateMatrixWorld()
  const loop = createFrameLoop({ mode: "always" })
  const { state } = createTigaState({
    scene,
    camera: swap ?? camera,
    loop,
    renderer: () => ({ domElement: canvas }) as never,
    dpr: 1,
  })
  unmount = render(
    withTiga(state, () => (
      <Editor hot={hot} onError={(message) => warnings.push(message)}>
        {code(hot)}
      </Editor>
    )),
    rootOf(scene),
  )
  flush()
  loop.tick(0, () => {})
  scene.updateMatrixWorld(true)
  const controls = (
    scene.children.find((child) => "controls" in child) as
      | (Object3D & { controls: TransformControls })
      | undefined
  )?.controls
  if (!controls) throw new Error("the editor did not connect")
  /** A drag from start to end, with `move` changing the object in between. */
  const dragWith = (move: (object: Mesh) => void) => {
    controls.dispatchEvent({ type: "dragging-changed", value: true })
    move(controls.object as Mesh)
    controls.dispatchEvent({ type: "objectChange" })
    controls.dispatchEvent({ type: "dragging-changed", value: false })
  }
  return { canvas, controls, sent, warnings, answer, dragWith, loop }
}

const tagged = (line: number) => ({ __tigaSource: `src/a.jsx:${line}:5:0123abcd` })

it("selects the clicked element and writes its position when a drag ends", () => {
  const { canvas, controls, sent, dragWith } = mount(() => (
    <group>
      <mesh {...tagged(3)}>
        <boxGeometry />
      </mesh>
    </group>
  ))
  canvas.click()
  expect(controls.object).toBeInstanceOf(Mesh)
  dragWith((mesh) => mesh.position.set(1.234_567, 0, -2))
  expect(sent).toEqual([
    ["tiga:write", { source: "src/a.jsx:3:5:0123abcd", props: { position: [1.2346, 0, -2] } }],
  ])
})

it("stops one scale drag at a tenth of where it began, so the object stays visible", () => {
  const { canvas, controls, sent, dragWith } = mount(() => (
    <mesh {...tagged(3)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  controls.setMode("scale")
  dragWith((mesh) => mesh.scale.set(0, -2, 0.5))
  expect(sent.at(-1)).toEqual([
    "tiga:write",
    { source: "src/a.jsx:3:5:0123abcd", props: { scale: [0.1, 0.1, 0.5] } },
  ])
})

it("keeps a dragged object nearer than the camera's far plane", () => {
  const { canvas, controls, sent, dragWith } = mount(() => (
    <mesh {...tagged(3)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  // The camera is at z = 5 with far = 100: z = -50 is in sight, z = -500 is not.
  dragWith((mesh) => {
    mesh.position.set(0, 0, -50)
    controls.dispatchEvent({ type: "objectChange" })
    mesh.position.set(0, 0, -500)
  })
  expect(sent.at(-1)).toEqual([
    "tiga:write",
    { source: "src/a.jsx:3:5:0123abcd", props: { position: [0, 0, -50] } },
  ])
})

it("puts the object back when the server refuses the write", () => {
  const { canvas, controls, answer, dragWith, warnings } = mount(() => (
    <mesh {...tagged(3)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  dragWith((mesh) => mesh.position.set(3, 0, 0))
  answer({ source: "src/a.jsx:3:5:0123abcd", error: "<mesh> position is not a literal" })
  expect((controls.object as Mesh).position.x).toBe(0)
  expect(warnings).toEqual(["<mesh> position is not a literal"])
})

it("undoes the last write with Ctrl+Z, on the page and in the file", () => {
  const { canvas, controls, sent, answer, dragWith } = mount(() => (
    <mesh {...tagged(3)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  dragWith((mesh) => mesh.position.set(2, 0, 0))
  answer({ source: "src/a.jsx:3:5:0123abcd", ok: true })
  canvas.key("z", true)
  expect((controls.object as Mesh).position.x).toBe(0)
  expect(sent.at(-1)).toEqual([
    "tiga:write",
    { source: "src/a.jsx:3:5:0123abcd", props: { position: [0, 0, 0] } },
  ])
  // Nothing left to undo.
  answer({ source: "src/a.jsx:3:5:0123abcd", ok: true })
  canvas.key("z", true)
  expect(sent).toHaveLength(2)
})

it("skips an object without a source and selects its tagged parent", () => {
  const { canvas, controls } = mount(() => (
    <group {...tagged(7)} name="parent">
      <mesh>
        <boxGeometry />
      </mesh>
    </group>
  ))
  canvas.click()
  expect(controls.object?.name).toBe("parent")
})

it("refuses to write an element that draws more than one object, and puts it back", () => {
  const { canvas, controls, sent, warnings, dragWith } = mount(() => (
    <For each={[0, 0.001]}>
      {(x) => (
        <mesh {...tagged(9)} position-x={x}>
          <boxGeometry />
        </mesh>
      )}
    </For>
  ))
  canvas.click()
  const mesh = controls.object as Mesh
  const before = mesh.scale.x
  controls.setMode("scale")
  dragWith((object) => object.scale.set(3, 3, 3))
  expect(sent).toEqual([])
  expect(mesh.scale.x).toBe(before)
  expect(warnings).toEqual([
    "src/a.jsx:9:5:0123abcd draws 2 objects (a list or a reused component); not written",
  ])
})

it("follows the camera when <Canvas> swaps it", () => {
  const first = new PerspectiveCamera()
  const second = new PerspectiveCamera()
  const [camera, setCamera] = createSignal<Camera>(first)
  const { controls, loop } = mount(() => <mesh {...tagged(1)} />, camera)
  expect(controls.camera).toBe(first)
  setCamera(second)
  flush()
  loop.tick(16, () => {})
  expect(controls.camera).toBe(second)
})

it("removes its canvas listeners on unmount", () => {
  const { canvas } = mount(() => <mesh {...tagged(1)} />)
  expect(canvas.count()).toBeGreaterThan(0)
  unmount?.()
  unmount = undefined
  expect(canvas.count()).toBe(0)
})
