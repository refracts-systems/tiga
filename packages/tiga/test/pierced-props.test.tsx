import { createDeferred, createMemo, createSignal, flush, isPending } from "solid-js"
import { Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  applyProps,
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  withTiga,
  type TigaElement,
  type TigaError,
} from "solid-tiga"

// Pierced props: each dashed JSX attribute is its own Solid binding, resolved
// like R3F (position-x → position.x) and written with the same set() checks.

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
})

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

function server<T>() {
  const pending: Array<() => void> = []
  return {
    fetch: (value: T) => new Promise<T>((done) => pending.push(() => done(value))),
    release: () => pending.splice(0).forEach((done) => done()),
  }
}

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const loop = createFrameLoop()
  const tiga = createTigaState({ scene, camera, loop, renderer: () => undefined, dpr: 1 })
  dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  return scene
}

describe("pierced props", () => {
  it("sets position-x and leaves the other axes alone", () => {
    const scene = mount(() => <mesh name="m" position-x={1} position-y={2} />)
    const mesh = scene.getObjectByName("m") as Mesh
    expect(mesh.position.toArray()).toEqual([1, 2, 0])
  })

  it("updates only the pierced axis when its signal changes", () => {
    const [x, setX] = createSignal(0)
    const scene = mount(() => <mesh name="m" position-x={x()} />)
    const mesh = scene.getObjectByName("m") as Mesh
    mesh.position.y = 9
    setX(5)
    flush()
    expect(mesh.position.x).toBe(5)
    expect(mesh.position.y).toBe(9)
  })

  it("sets material-color through Color.set() after the material is attached", () => {
    // A signal so the pierce runs as an effect after the child material links.
    const [color, setColor] = createSignal("red")
    const scene = mount(() => (
      <mesh name="m" material-color={color()}>
        <meshBasicMaterial />
      </mesh>
    ))
    const mesh = scene.getObjectByName("m") as Mesh
    expect((mesh.material as MeshBasicMaterial).color.equals(new Color("red"))).toBe(true)
    setColor("blue")
    flush()
    expect((mesh.material as MeshBasicMaterial).color.equals(new Color("blue"))).toBe(true)
  })

  it("holds a pierced async value until the refetch resolves", async () => {
    const api = server<number>()
    const [id, setId] = createSignal(1)
    let first = true
    const x = createMemo(() => {
      const value = id() === 1 ? 1 : 4
      if (first) {
        first = false
        return value
      }
      return api.fetch(value)
    })
    const scene = mount(() => <mesh name="m" position-x={x()} />)
    const mesh = scene.getObjectByName("m") as Mesh
    expect(mesh.position.x).toBe(1)
    setId(2)
    flush()
    expect(mesh.position.x).toBe(1)
    api.release()
    await settle()
    expect(mesh.position.x).toBe(4)
  })

  it("keeps a sync pierce moving while a deferred pierce waits", async () => {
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
    const [y, setY] = createSignal(0)
    const scene = mount(() => <mesh name="m" scale-x={applied()} position-y={y()} />)
    const mesh = scene.getObjectByName("m") as Mesh
    setRadius(6)
    setY(2)
    flush()
    expect(isPending(applied)).toBe(true)
    expect(mesh.scale.x).toBe(1)
    expect(mesh.position.y).toBe(2)
    api.release()
    await settle()
    expect(mesh.scale.x).toBe(6)
  })

  it("throws TIGA_E008 for a bad color on a pierced path", () => {
    const mesh = new Mesh(undefined, new MeshBasicMaterial())
    let error: unknown
    try {
      applyProps(mesh, { "material-color": "bleu" })
    } catch (caught) {
      error = caught
    }
    expect((error as TigaError).code).toBe("TIGA_E008")
  })

  it("throws TIGA_E018 for a pierce path that does not exist", () => {
    let error: unknown
    try {
      applyProps(new Mesh(), { "foo-bar": 1 })
    } catch (caught) {
      error = caught
    }
    expect((error as TigaError).code).toBe("TIGA_E018")
  })

  it("prefers an exact hyphenated key on the object over piercing", () => {
    const camera = new PerspectiveCamera()
    const holder = Object.assign(camera, { "foo-bar": 0 })
    applyProps(holder, { "foo-bar": 7 })
    expect(holder["foo-bar"]).toBe(7)
  })

  it("applyProps pierces the same way as JSX", () => {
    const camera = new PerspectiveCamera()
    applyProps(camera, { "position-x": 2, "position-z": 5 })
    expect(camera.position.toArray()).toEqual([2, 0, 5])
  })
})
