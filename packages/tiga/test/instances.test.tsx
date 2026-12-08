import { createSignal, flush, For, resetErrorHalt, Show } from "solid-js"
import { InstancedMesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createInstances,
  createTigaState,
  render,
  rootOf,
  withTiga,
  type TigaElement,
  type TigaError,
} from "solid-tiga"

const [Instances, Instance] = createInstances()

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

describe("createInstances", () => {
  it("builds one InstancedMesh and syncs slot matrices", () => {
    const { scene, dispose, advance } = mount(() => (
      <Instances limit={8}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#56ccf2" />
        <Instance position={[1, 0, 0]} />
        <Instance position={[2, 0, 0]} scale={2} />
      </Instances>
    ))
    advance(2)
    const mesh = scene.children[0]
    expect(mesh).toBeInstanceOf(InstancedMesh)
    const instanced = mesh as InstancedMesh
    expect(instanced.count).toBe(2)
    expect(instanced.material).toBeInstanceOf(MeshBasicMaterial)
    dispose()
  })

  it("updates count when instances mount and unmount", () => {
    const [shown, setShown] = createSignal(true)
    const { scene, dispose, advance } = mount(() => (
      <Instances limit={8}>
        <boxGeometry />
        <meshBasicMaterial />
        <Instance position={[0, 0, 0]} />
        <Show when={shown()}>
          <Instance position={[1, 0, 0]} />
        </Show>
      </Instances>
    ))
    advance(1)
    expect((scene.children[0] as InstancedMesh).count).toBe(2)
    setShown(false)
    flush()
    advance(1)
    expect((scene.children[0] as InstancedMesh).count).toBe(1)
    dispose()
  })

  it("tracks a signal into many Instance slots", () => {
    const [x, setX] = createSignal(0)
    const items = [0, 1, 2]
    const { scene, dispose, advance } = mount(() => (
      <Instances limit={8}>
        <boxGeometry />
        <meshBasicMaterial />
        <For each={items}>{(i) => <Instance position={[x() + i, 0, 0]} />}</For>
      </Instances>
    ))
    advance(1)
    expect((scene.children[0] as InstancedMesh).count).toBe(3)
    setX(10)
    flush()
    advance(1)
    expect((scene.children[0] as InstancedMesh).count).toBe(3)
    dispose()
  })

  it("throws TIGA_E019 when Instance is outside Instances", () => {
    let code: string | undefined
    try {
      mount(() => <Instance position={[0, 0, 0]} />)
    } catch (error) {
      code = (error as TigaError).code
    }
    resetErrorHalt()
    expect(code).toBe("TIGA_E019")
  })
})
