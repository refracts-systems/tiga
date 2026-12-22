import { createSignal, flush, For, Show, type Accessor } from "solid-js"
import {
  Color,
  Mesh,
  type MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  type Camera,
  type Object3D,
} from "three"
import type { TransformControls } from "three/addons/controls/TransformControls.js"
import { afterEach, beforeEach, expect, it } from "vitest"
import {
  Editor,
  type EditorChannel,
  type EditorProps,
  type EditorTarget,
} from "@solid-tiga/web/editor"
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
    key(key: string, ctrlKey = false, altKey = false) {
      const event = { key, ctrlKey, metaKey: false, altKey, shiftKey: false, preventDefault() {} }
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

function mount(
  code: (hot: EditorChannel) => TigaElement,
  swap?: Accessor<Camera>,
  more: Partial<EditorProps> = {},
) {
  const sent: Array<[string, unknown]> = []
  const warnings: string[] = []
  const replies: Array<[string, (data: never) => void]> = []
  const hot: EditorChannel = {
    send: (event, data) => sent.push([event, data]),
    on: (event, listener) => replies.push([event, listener]),
  }
  /** The server's answer to the last write sent. */
  const answer = (data: { source: string; ok?: true; error?: string }) => {
    const last = sent.findLast(([event]) => event === "tiga:write")?.[1] as { id: number }
    reply("tiga:written", { ...data, id: last.id })
  }
  const reply = (event: string, data: unknown) => {
    for (const [name, listener] of replies) if (name === event) listener(data as never)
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
      <Editor hot={hot} onError={(message) => warnings.push(message)} {...more}>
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
  return { canvas, controls, sent, warnings, answer, reply, dragWith, loop }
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
    [
      "tiga:write",
      {
        source: "src/a.jsx:3:5:0123abcd",
        id: expect.any(Number),
        applied: expect.any(Object),
        props: { position: [1.2346, 0, -2] },
      },
    ],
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
    {
      source: "src/a.jsx:3:5:0123abcd",
      id: expect.any(Number),
      applied: expect.any(Object),
      props: { scale: [0.1, 0.1, 0.5] },
    },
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
    {
      source: "src/a.jsx:3:5:0123abcd",
      id: expect.any(Number),
      applied: expect.any(Object),
      props: { position: [0, 0, -50] },
    },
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

it("switches modes with W, E and R, with Caps Lock on too", () => {
  const { canvas, controls } = mount(() => (
    <mesh {...tagged(3)}>
      <boxGeometry />
    </mesh>
  ))
  canvas.click()
  canvas.key("e")
  expect(controls.mode).toBe("rotate")
  canvas.key("R")
  expect(controls.mode).toBe("scale")
  canvas.key("W")
  expect(controls.mode).toBe("translate")
  // A browser shortcut is not a mode.
  canvas.key("e", true)
  canvas.key("e", false, true)
  expect(controls.mode).toBe("translate")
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
    {
      source: "src/a.jsx:3:5:0123abcd",
      id: expect.any(Number),
      applied: expect.any(Object),
      props: { position: [0, 0, 0] },
    },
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
  // Said once, on select, and the gizmo can't be dragged.
  expect(warnings).toEqual([
    "src/a.jsx:9:5:0123abcd draws 2 objects (a list or a reused component); not written",
  ])
  expect(controls.enabled).toBe(false)
  canvas.click()
  expect(warnings).toHaveLength(1)
  // A drag that gets through anyway is still put back.
  warnings.length = 0
  const mesh = controls.object as Mesh
  const before = mesh.scale.x
  controls.setMode("scale")
  dragWith((object) => object.scale.set(3, 3, 3))
  expect(sent).toEqual([])
  expect(mesh.scale.x).toBe(before)
  expect(warnings).toHaveLength(1)
})

it("locks an element written inside <For> even while the list holds one", () => {
  let targets: EditorTarget[] = []
  const { canvas, controls, warnings } = mount(
    () => (
      <For each={[0]}>
        {() => (
          <mesh {...tagged(9)} {...{ __tigaList: "<For>" }}>
            <boxGeometry />
          </mesh>
        )}
      </For>
    ),
    undefined,
    { onSelect: (next) => (targets = next) },
  )
  canvas.click()
  const why =
    "src/a.jsx:9:5:0123abcd is inside <For>: one edit would change every item; not written"
  expect(controls.enabled).toBe(false)
  expect(warnings).toEqual([why])
  expect(targets[0]?.locked).toBe(why)
})

it("turns the gizmo back on for an element that can be written", () => {
  const [locked, setLocked] = createSignal(true)
  const { canvas, controls, warnings } = mount(() => (
    <Show
      when={locked()}
      fallback={
        <mesh {...tagged(3)}>
          <boxGeometry />
        </mesh>
      }
    >
      <For each={[0, 0.001]}>
        {(x) => (
          <mesh {...tagged(9)} position-x={x}>
            <boxGeometry />
          </mesh>
        )}
      </For>
    </Show>
  ))
  canvas.click()
  expect(controls.enabled).toBe(false)
  setLocked(false)
  flush()
  canvas.click()
  expect(controls.object).toBeDefined()
  expect(controls.enabled).toBe(true)
  expect(warnings).toHaveLength(1)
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

/** A mesh with a tagged material, selected; its targets as onSelect gave them. */
function selectMaterial() {
  let targets: EditorTarget[] = []
  const changes: Array<[string, unknown]> = []
  const mounted = mount(
    () => (
      <mesh {...tagged(3)}>
        <boxGeometry />
        <meshStandardMaterial {...tagged(5)} color="orange" roughness={1} />
      </mesh>
    ),
    undefined,
    {
      onSelect: (next) => (targets = next),
      onChange: (_node, prop, value) => changes.push([prop, value]),
    },
  )
  mounted.canvas.click()
  const material = targets[1]
  if (!material) throw new Error("no material target")
  /** Answer the last read with what the file holds. */
  const fileHolds = (literals: Record<string, unknown>, other: string[] = []) => {
    const last = mounted.sent.findLast(([event]) => event === "tiga:read")?.[1] as { id: number }
    mounted.reply("tiga:read", { id: last.id, literals, other })
  }
  const object = material.node.object as MeshStandardMaterial
  return { ...mounted, targets, material, object, fileHolds, changes }
}

it("offers the selected element and its tagged material", () => {
  const { targets } = selectMaterial()
  expect(targets.map((target) => target.node.tag)).toEqual(["mesh", "meshStandardMaterial"])
})

it("writes a material's color from a panel, and Ctrl+Z puts it back", async () => {
  const { material, object, sent, answer, fileHolds, canvas, changes } = selectMaterial()
  const reading = material.read()
  fileHolds({ color: "orange", roughness: 1 })
  expect(await reading).toEqual({ literals: { color: "orange", roughness: 1 }, other: [] })
  material.preview("roughness", 0.5)
  expect(object.roughness).toBe(0.5)
  expect(sent.filter(([event]) => event === "tiga:write")).toEqual([])
  material.commit("color", "red")
  expect(object.color.equals(new Color("red"))).toBe(true)
  expect(sent.at(-1)).toEqual([
    "tiga:write",
    {
      source: "src/a.jsx:5:5:0123abcd",
      id: expect.any(Number),
      applied: expect.any(Object),
      props: { color: "red" },
    },
  ])
  answer({ source: "src/a.jsx:5:5:0123abcd", ok: true })
  canvas.key("z", true)
  expect(object.color.equals(new Color("orange"))).toBe(true)
  expect(sent.at(-1)?.[1]).toMatchObject({ props: { color: "orange" } })
  expect(changes).toEqual([
    ["color", "red"],
    ["color", "orange"],
  ])
})

it("refuses to write a prop the file doesn't hold as a literal", async () => {
  const { material, sent, warnings, fileHolds } = selectMaterial()
  const reading = material.read()
  fileHolds({}, ["color"])
  await reading
  material.commit("color", "red")
  expect(sent.filter(([event]) => event === "tiga:write")).toEqual([])
  expect(warnings).toEqual([
    "<meshStandardMaterial> color is not a literal in the file; read() lists what can be written",
  ])
})

it("keeps a small value a panel commits, and says what the page was given", async () => {
  const { material, sent, fileHolds } = selectMaterial()
  const reading = material.read()
  fileHolds({ roughness: 1 })
  await reading
  material.commit("roughness", 0.000_04)
  expect(sent.at(-1)?.[1]).toMatchObject({
    props: { roughness: 0.000_04 },
    applied: { roughness: 1 },
  })
  material.commit("roughness", 0.000_02)
  expect(sent.at(-1)?.[1]).toMatchObject({ props: { roughness: 0.000_02 } })
})

it("puts back the write the server refused, not a later one", async () => {
  const { material, object, sent, reply, fileHolds } = selectMaterial()
  const reading = material.read()
  fileHolds({ roughness: 1, metalness: 0 })
  await reading
  material.commit("roughness", 0.5)
  const first = (sent.at(-1) as [string, { id: number }])[1].id
  material.commit("metalness", 0.25)
  reply("tiga:written", { source: "src/a.jsx:5:5:0123abcd", id: first, error: "nope" })
  expect(object.roughness).toBe(1)
  expect(object.metalness).toBe(0.25)
})

it("clears the selection when the selected element goes away", async () => {
  let targets: EditorTarget[] = [{} as EditorTarget]
  const [shown, setShown] = createSignal(true)
  const { canvas } = mount(
    () => (
      <Show when={shown()}>
        <mesh {...tagged(3)}>
          <boxGeometry />
        </mesh>
      </Show>
    ),
    undefined,
    { onSelect: (next) => (targets = next) },
  )
  canvas.click()
  expect(targets).toHaveLength(1)
  setShown(false)
  flush()
  // Disposal runs a microtask after the element leaves.
  await Promise.resolve()
  expect(targets).toEqual([])
})

it("says up front that an element inside <For> is locked", () => {
  let targets: EditorTarget[] = []
  const { canvas } = mount(
    () => (
      <For each={[0, 0.001]}>
        {(x) => (
          <mesh {...tagged(9)} position-x={x}>
            <boxGeometry />
          </mesh>
        )}
      </For>
    ),
    undefined,
    { onSelect: (next) => (targets = next) },
  )
  canvas.click()
  expect(targets[0]?.locked).toBe(
    "src/a.jsx:9:5:0123abcd draws 2 objects (a list or a reused component); not written",
  )
})

it("leaves a single element unlocked", () => {
  const { targets } = selectMaterial()
  expect(targets.map((target) => target.locked)).toEqual([undefined, undefined])
})

it("says up front that an element inside <For> is locked", () => {
  let targets: EditorTarget[] = []
  const { canvas } = mount(
    () => (
      <For each={[0, 0.001]}>
        {(x) => (
          <mesh {...tagged(9)} position-x={x}>
            <boxGeometry />
          </mesh>
        )}
      </For>
    ),
    undefined,
    { onSelect: (next) => (targets = next) },
  )
  canvas.click()
  expect(targets[0]?.locked).toBe(
    "src/a.jsx:9:5:0123abcd draws 2 objects (a list or a reused component); not written",
  )
})

it("leaves a single element unlocked", () => {
  const { targets } = selectMaterial()
  expect(targets.map((target) => target.locked)).toEqual([undefined, undefined])
})
