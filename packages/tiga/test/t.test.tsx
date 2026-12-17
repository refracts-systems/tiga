import { createMemo, createSignal, flush, Show } from "solid-js"
import {
  type BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Scene,
  TorusGeometry,
} from "three"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  catalogue,
  createEvents,
  render,
  resetStats,
  rootOf,
  stats,
  registerTag,
  T,
  type ThreeEvent,
  TigaError,
} from "solid-tiga"
import { tagOf } from "../src/catalogue.ts"

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

let unmount: (() => void) | undefined
beforeEach(() => resetStats())
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe("<T is>", () => {
  it("builds any class with its args once, and attaches children like a tag", () => {
    const scene = new Scene()
    unmount = render(
      () => (
        <T is={Mesh} name="knot">
          <T is={TorusGeometry} args={[1, 0.3, 8, 16]} />
          <meshBasicMaterial color="red" />
        </T>
      ),
      rootOf(scene),
    )
    const mesh = scene.getObjectByName("knot") as Mesh
    expect(mesh).toBeInstanceOf(Mesh)
    expect(mesh.geometry).toBeInstanceOf(TorusGeometry)
    expect((mesh.geometry as TorusGeometry).parameters.radius).toBe(1)
    expect(mesh.material).toBeInstanceOf(MeshBasicMaterial)
    // Mesh, torus, material: the torus was not built once without args first.
    expect(stats.created).toBe(3)
    expect(stats.recreated).toBe(0)
  })

  it("adds no tag to the catalogue", () => {
    const before = Object.keys(catalogue).length
    unmount = render(() => <T is={PointLight} />, rootOf(new Scene()))
    expect(Object.keys(catalogue)).toHaveLength(before)
  })

  it("updates props from signals, and gives ref the node", () => {
    const scene = new Scene()
    const [intensity, setIntensity] = createSignal(1)
    let light: PointLight | undefined
    unmount = render(
      () => (
        <T
          is={PointLight}
          intensity={intensity()}
          position={[0, 2, 0]}
          ref={(node) => (light = node.object)}
        />
      ),
      rootOf(scene),
    )
    expect(light).toBeInstanceOf(PointLight)
    expect(light?.position.y).toBe(2)
    setIntensity(3)
    flush()
    expect(light?.intensity).toBe(3)
    expect(scene.children).toEqual([light])
  })

  it("rebuilds when args change", () => {
    const scene = new Scene()
    const [radius, setRadius] = createSignal(1)
    let mesh: Mesh | undefined
    unmount = render(
      () => (
        <mesh ref={(node) => (mesh = node.object)}>
          <T is={TorusGeometry} args={[radius(), 0.3]} />
        </mesh>
      ),
      rootOf(scene),
    )
    const first = mesh?.geometry
    setRadius(2)
    flush()
    expect(mesh?.geometry).not.toBe(first)
    expect((mesh?.geometry as TorusGeometry | undefined)?.parameters.radius).toBe(2)
  })

  it("handles pointer events like a tag", () => {
    const scene = new Scene()
    const camera = new PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.set(0, 0, 5)
    camera.lookAt(0, 0, 0)
    const events = createEvents({
      scene,
      camera: () => camera,
      size: () => ({ width: 100, height: 100 }),
    })
    const clicked: ThreeEvent<Mesh>[] = []
    unmount = render(
      () => (
        <T is={Mesh} onClick={(event) => clicked.push(event)}>
          <boxGeometry />
          <meshBasicMaterial />
        </T>
      ),
      rootOf(scene),
    )
    scene.updateMatrixWorld()
    events.handle({ type: "down", x: 50, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0 })
    events.handle({ type: "up", x: 50, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0 })
    expect(clicked).toHaveLength(1)
    expect(clicked[0]?.eventObject).toBeInstanceOf(Mesh)
  })

  it("disposes on unmount", async () => {
    const [shown, setShown] = createSignal(true)
    let geometry: TorusGeometry | undefined
    unmount = render(
      () => (
        <Show when={shown()}>
          <mesh>
            <T is={TorusGeometry} ref={(node) => (geometry = node.object)} />
          </mesh>
        </Show>
      ),
      rootOf(new Scene()),
    )
    const spy = vi.spyOn(geometry as BufferGeometry, "dispose")
    setShown(false)
    flush()
    await microtask()
    expect(spy).toHaveBeenCalledOnce()
  })

  it("builds a new object when `is` changes, and disposes the old one", async () => {
    const scene = new Scene()
    // Solid 2 treats createSignal(fn) as a derived signal, and a class is a
    // function: keep the class in an object.
    const [kind, setKind] = createSignal<{ Class: typeof Object3D }>({ Class: Group })
    unmount = render(() => <T is={kind().Class} name="swap" />, rootOf(scene))
    const first = scene.getObjectByName("swap")
    expect(first).toBeInstanceOf(Group)
    setKind({ Class: Mesh })
    flush()
    await microtask()
    const second = scene.getObjectByName("swap")
    expect(second).toBeInstanceOf(Mesh)
    expect(scene.children).toEqual([second])
  })

  it("gives a class one tag, and two classes with one name two tags", () => {
    class Thing extends Object3D {}
    const A = Thing
    const B = class extends Object3D {}
    Object.defineProperty(B, "name", { value: "Thing" })
    expect(tagOf(A)).toBe(tagOf(A))
    expect(tagOf(A)).not.toBe(tagOf(B))
    expect(tagOf(B)).toMatch(/^T\.Thing#\d+$/)
  })
})

describe("<T is> with async values", () => {
  it("holds a prop until a refetch resolves, as a tag does", async () => {
    const waiting: Array<() => void> = []
    const [id, setId] = createSignal(1)
    let first = true
    const x = createMemo(() => {
      const value = id() === 1 ? 1 : 4
      if (first) {
        first = false
        return value
      }
      return new Promise<number>((done) => waiting.push(() => done(value)))
    })
    const scene = new Scene()
    unmount = render(() => <T is={Group} name="g" position={[x(), 0, 0]} />, rootOf(scene))
    flush()
    const group = scene.getObjectByName("g")
    expect(group?.position.x).toBe(1)
    setId(2)
    flush()
    expect(group?.position.x).toBe(1)
    for (const done of waiting.splice(0)) done()
    await settle()
    expect(group?.position.x).toBe(4)
  })

  it("adds the object once an async `is` resolves", async () => {
    let release: ((value: { Class: typeof Object3D }) => void) | undefined
    const kind = createMemo(
      () => new Promise<{ Class: typeof Object3D }>((done) => (release = done)),
    )
    const scene = new Scene()
    unmount = render(() => <T is={kind().Class} name="late" />, rootOf(scene))
    flush()
    expect(scene.getObjectByName("late")).toBeUndefined()
    release?.({ Class: Mesh })
    await settle()
    expect(scene.getObjectByName("late")).toBeInstanceOf(Mesh)
  })
})

describe("registerTag", () => {
  it("builds a tag @solid-tiga/vite compiled from <T is>", () => {
    registerTag("tiga-knot-test", TorusGeometry)
    let mesh: Mesh | undefined
    unmount = render(
      () => (
        <mesh ref={(node) => (mesh = node.object)}>
          {/* @ts-expect-error a compiled tag has no JSX type */}
          <tiga-knot-test args={[2, 0.3]} />
        </mesh>
      ),
      rootOf(new Scene()),
    )
    expect((mesh?.geometry as TorusGeometry | undefined)?.parameters.radius).toBe(2)
    expect(stats.recreated).toBe(0)
  })

  it("refuses to bind one tag to two classes", () => {
    registerTag("tiga-twice-test", Group)
    expect(() => registerTag("tiga-twice-test", Group)).not.toThrow()
    expect(() => registerTag("tiga-twice-test", Mesh)).toThrow(TigaError)
  })

  it("moves a compiled tag to the class HMR loaded again, for new elements only", () => {
    registerTag("tiga-hmr-test", Group, "Wobbly")
    const scene = new Scene()
    const [second, setSecond] = createSignal(false)
    unmount = render(
      () => (
        <>
          {/* @ts-expect-error a compiled tag has no JSX type */}
          <tiga-hmr-test name="before" />
          <Show when={second()}>
            {/* @ts-expect-error a compiled tag has no JSX type */}
            <tiga-hmr-test name="after" />
          </Show>
        </>
      ),
      rootOf(scene),
    )
    // The module that defines the class ran again: same import, new class.
    registerTag("tiga-hmr-test", Mesh, "Wobbly", { replace: true })
    setSecond(true)
    flush()
    expect(scene.getObjectByName("before")).not.toBeInstanceOf(Mesh)
    expect(scene.getObjectByName("after")).toBeInstanceOf(Mesh)
  })
})

// Last: a throw during render halts Solid's reactive system for the rest of
// the file.
describe("<T is> errors", () => {
  it("throws TIGA_E014 when `is` is not a class", () => {
    expect(() =>
      render(
        // @ts-expect-error not a class
        () => <T is={"mesh"} />,
        rootOf(new Scene()),
      ),
    ).toThrow(TigaError)
  })
})
