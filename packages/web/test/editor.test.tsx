import { flush, For } from "solid-js"
import { Mesh, PerspectiveCamera, Scene, type Object3D } from "three"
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
    ownerDocument: { pointerLockElement: null },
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

function mount(code: (hot: EditorChannel) => TigaElement) {
  const sent: Array<[string, unknown]> = []
  const warnings: string[] = []
  const hot: EditorChannel = { send: (event, data) => sent.push([event, data]), on() {} }
  const canvas = fakeCanvas()
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  camera.updateMatrixWorld()
  const loop = createFrameLoop({ mode: "always" })
  const { state } = createTigaState({
    scene,
    camera,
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
  return { canvas, controls, sent, warnings }
}

const tagged = (line: number) => ({ __tigaSource: `src/a.jsx:${line}:5:0123abcd` })

it("selects the clicked element and writes its position when a drag ends", () => {
  const { canvas, controls, sent } = mount(() => (
    <group>
      <mesh {...tagged(3)}>
        <boxGeometry />
      </mesh>
    </group>
  ))
  canvas.click()
  const mesh = controls.object as Mesh
  expect(mesh).toBeInstanceOf(Mesh)
  mesh.position.set(1.234_567, 0, -2)
  controls.dispatchEvent({ type: "dragging-changed", value: false })
  expect(sent).toEqual([
    ["tiga:write", { source: "src/a.jsx:3:5:0123abcd", props: { position: [1.2346, 0, -2] } }],
  ])
})

it("keeps a scale drag above minScale, so the object stays visible", () => {
  const { canvas, controls, sent } = mount(() => (
    <mesh {...tagged(5)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  controls.setMode("scale")
  const mesh = controls.object as Mesh
  mesh.scale.set(0, -2, 0.5)
  controls.dispatchEvent({ type: "objectChange" })
  controls.dispatchEvent({ type: "dragging-changed", value: false })
  expect(sent.at(-1)).toEqual([
    "tiga:write",
    { source: "src/a.jsx:5:5:0123abcd", props: { scale: [0.01, 0.01, 0.5] } },
  ])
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

it("refuses to write an element that draws more than one object", () => {
  const { canvas, controls, sent, warnings } = mount(() => (
    <For each={[0, 0.001]}>
      {(x) => (
        <mesh {...tagged(9)} position-x={x}>
          <boxGeometry />
        </mesh>
      )}
    </For>
  ))
  canvas.click()
  controls.dispatchEvent({ type: "dragging-changed", value: false })
  expect(sent).toEqual([])
  expect(warnings).toEqual([
    "src/a.jsx:9:5:0123abcd draws 2 objects (a list or a reused component); not written",
  ])
})

it("removes its canvas listeners on unmount", () => {
  const { canvas } = mount(() => <mesh {...tagged(1)} />)
  expect(canvas.count()).toBeGreaterThan(0)
  unmount?.()
  unmount = undefined
  expect(canvas.count()).toBe(0)
})
