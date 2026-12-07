import { createDeferred, createMemo, createSignal, flush, For, isPending } from "solid-js"
import { Color, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// Solid 2 async memos as element props: data from a server lands on three
// objects when the promise resolves, and the old values hold meanwhile.

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const loop = createFrameLoop()
  const tiga = createTigaState({ scene, camera, loop, renderer: () => undefined, dpr: 1 })
  const dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  return { scene, dispose }
}

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

/** A fake fetch: each call waits until the test calls the returned release(). */
function server<T>() {
  const pending: Array<() => void> = []
  return {
    fetch: (value: T) => new Promise<T>((done) => pending.push(() => done(value))),
    release: () => pending.splice(0).forEach((done) => done()),
  }
}

describe("async element props", () => {
  it("holds position and color until a refetch resolves", async () => {
    const api = server<{ x: number; color: string }>()
    const [id, setId] = createSignal(1)
    let first = true
    const unit = createMemo(() => {
      const value = id() === 1 ? { x: 1, color: "red" } : { x: 4, color: "blue" }
      if (first) {
        first = false
        return value
      }
      return api.fetch(value)
    })
    const { scene, dispose } = mount(() => (
      <mesh name="unit" position={[unit().x, 0, 0]}>
        <meshBasicMaterial color={unit().color} />
      </mesh>
    ))
    const mesh = scene.getObjectByName("unit") as Mesh
    const material = mesh.material as MeshBasicMaterial
    expect(mesh.position.x).toBe(1)
    expect(material.color.equals(new Color("red"))).toBe(true)

    setId(2)
    flush()
    // Loading: the old values stay on screen.
    expect(mesh.position.x).toBe(1)
    expect(material.color.equals(new Color("red"))).toBe(true)

    api.release()
    await settle()
    expect(mesh.position.x).toBe(4)
    expect(material.color.equals(new Color("blue"))).toBe(true)
    dispose()
  })

  it("adds a mesh once its first async value resolves", async () => {
    const api = server<number>()
    const height = createMemo(() => api.fetch(3))
    const { scene, dispose } = mount(() => <mesh name="tower" scale={[1, height(), 1]} />)
    api.release()
    await settle()
    expect(scene.getObjectByName("tower")?.scale.y).toBe(3)
    dispose()
  })

  it("builds one mesh per fetched item and removes the ones that go", async () => {
    const api = server<string[]>()
    const [page, setPage] = createSignal(1)
    const items = createMemo(() => api.fetch(page() === 1 ? ["a", "b", "c"] : ["c", "d"]))
    const { scene, dispose } = mount(() => (
      <For each={items()}>{(name) => <mesh name={name} />}</For>
    ))
    api.release()
    await settle()
    expect(scene.children.map((child) => child.name)).toEqual(["a", "b", "c"])

    setPage(2)
    flush()
    expect(scene.children.map((child) => child.name)).toEqual(["a", "b", "c"])
    api.release()
    await settle()
    expect(scene.children.map((child) => child.name)).toEqual(["c", "d"])
    dispose()
  })

  it("with createDeferred, other props move on while a refetch waits", async () => {
    const api = server<number>()
    const [radius, setRadius] = createSignal(1)
    let first = true
    const applied = createDeferred(() => {
      const value = radius()
      if (first) {
        first = false
        return value
      }
      return api.fetch(value)
    })
    const [x, setX] = createSignal(0)
    const { scene, dispose } = mount(() => (
      <>
        <mesh name="slow" scale={[applied(), 1, 1]} />
        <mesh name="fast" position={[x(), 0, 0]} />
      </>
    ))
    setRadius(6)
    setX(2)
    flush()
    expect(isPending(applied)).toBe(true)
    expect(scene.getObjectByName("slow")?.scale.x).toBe(1)
    expect(scene.getObjectByName("fast")?.position.x).toBe(2)

    api.release()
    await settle()
    expect(scene.getObjectByName("slow")?.scale.x).toBe(6)
    dispose()
  })
})
