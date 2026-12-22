import { flush } from "solid-js"
import { EventDispatcher, PerspectiveCamera, Scene, type Mesh } from "three"
import { expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  invalidateOn,
  observeRootFor,
  render,
  rootOf,
  useFrame,
  useThree,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// The claims in docs/migrating-0.2.md, on a demand loop wired as <Canvas>
// wires it. Its third point, the <Loading> in <Canvas>, is in canvas-loading.test.tsx.

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const loop = createFrameLoop({ mode: "demand" })
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
  })
  const root = rootOf(scene)
  observeRootFor(root, loop)
  const dispose = render(withTiga(state, code), root)
  flush()
  let now = 0
  /** Frames drawn, at most `most`. */
  const drawn = (most: number): number => {
    let frames = 0
    for (; frames < most && loop.pending > 0; frames++) loop.tick((now += 16), () => {})
    return frames
  }
  return { scene, drawn, dispose }
}

it("keeps drawing for a mounted useFrame that turns a mesh", () => {
  let mesh: Mesh | undefined
  function Spin(): TigaElement {
    useFrame(({ delta }) => {
      if (mesh) mesh.rotation.y += delta
    })
    return <mesh ref={(node: { object: Mesh }) => (mesh = node.object)} />
  }
  const t = mount(() => <Spin />)
  expect(t.drawn(30)).toBe(30)
  expect(mesh?.rotation.y).toBeGreaterThan(0)
  t.dispose()
})

it("draws a change from outside only after invalidate()", () => {
  let message: ((x: number) => void) | undefined
  function Remote(): TigaElement {
    const { invalidate } = useThree()
    let mesh: Mesh | undefined
    message = (x) => {
      mesh?.position.setX(x)
      if (x > 1) invalidate()
    }
    return <mesh ref={(node: { object: Mesh }) => (mesh = node.object)} />
  }
  const t = mount(() => <Remote />)
  t.drawn(30)
  message?.(1)
  expect(t.drawn(30)).toBe(0)
  message?.(2)
  expect(t.drawn(30)).toBe(1)
  t.dispose()
})

it("rests with autoInvalidate: false, and draws once for each change of the controls", () => {
  const controls = new EventDispatcher<{ change: object }>()
  function Controls(): TigaElement {
    useFrame(() => {}, { autoInvalidate: false })
    invalidateOn(controls)
    return <group />
  }
  const t = mount(() => <Controls />)
  expect(t.drawn(30)).toBeLessThan(5)
  controls.dispatchEvent({ type: "change" })
  expect(t.drawn(30)).toBe(1)
  t.dispose()
})
