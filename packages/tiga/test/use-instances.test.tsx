import { createSignal, flush } from "solid-js"
import { PerspectiveCamera, Scene, type InstancedMesh } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  useInstances,
  withTiga,
  type TigaElement,
} from "solid-tiga"

function mount(code: () => TigaElement): {
  scene: Scene
  dispose: () => void
  advance: (n?: number) => void
} {
  const scene = new Scene()
  const loop = createFrameLoop()
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
  })
  const dispose = render(withTiga(state, code), rootOf(scene))
  flush()
  return {
    scene,
    dispose,
    advance(n = 1) {
      for (let i = 0; i < n; i++) loop.tick(i * 16, () => {})
    },
  }
}

describe("useInstances", () => {
  it("builds one InstancedMesh from a list accessor", () => {
    const [items, setItems] = createSignal([
      { position: [0, 0, 0] as [number, number, number] },
      { position: [1, 0, 0] as [number, number, number] },
    ])
    let mesh: InstancedMesh | undefined
    const { scene, dispose, advance } = mount(() => {
      mesh = useInstances(items, { limit: 16 })
      return <primitive object={mesh} />
    })
    advance(1)
    expect(scene.children[0]).toBe(mesh)
    expect(mesh!.count).toBe(2)
    setItems([{ position: [0, 0, 0] }, { position: [1, 0, 0] }, { position: [2, 0, 0] }])
    flush()
    advance(1)
    expect(mesh!.count).toBe(3)
    dispose()
  })
})
