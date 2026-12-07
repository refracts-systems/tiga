import { createSignal, flush, Show } from "solid-js"
import {
  BoxGeometry,
  EventDispatcher,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
} from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  catalogue,
  type ExtendedElements,
  extend,
  render,
  resetStats,
  rootOf,
  stats,
  TigaError,
} from "solid-tiga"

// A plain class with no Object3D: stands in for OrbitControls in Node.
class Controls extends EventDispatcher {
  disposed = 0
  enabled = true
  constructor(readonly camera?: Object3D) {
    super()
  }
  dispose(): void {
    this.disposed++
  }
}
class Marker extends Object3D {}

declare module "solid-tiga" {
  interface TigaElements extends ExtendedElements<{
    Controls: typeof Controls
    Marker: typeof Marker
    Texture: typeof Texture
    OrbitControls: typeof OrbitControls
  }> {}
}

// Module state: the catalogue keeps these for every test in this file.
extend({ Controls, Marker, Texture, OrbitControls })

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

let unmount: (() => void) | undefined
beforeEach(() => resetStats())
afterEach(() => {
  unmount?.()
  unmount = undefined
})

function caught(code: () => void): TigaError {
  try {
    code()
  } catch (error) {
    if (error instanceof TigaError) return error
    throw error
  }
  throw new Error("expected a TigaError")
}

describe("extend()", () => {
  it("registers a class under its name with a lower-case first letter", () => {
    expect((catalogue as Record<string, unknown>)["controls"]).toBe(Controls)
    const scene = new Scene()
    let controls: Controls | undefined
    unmount = render(
      () => (
        <>
          <marker name="m" />
          <controls args={[scene]} enabled={false} ref={(node) => (controls = node.object)} />
        </>
      ),
      rootOf(scene),
    )
    expect(scene.children[0]).toBeInstanceOf(Marker)
    expect(controls?.camera).toBe(scene)
    expect(controls?.enabled).toBe(false)
    // A plain object with nowhere to attach stays out of the scene graph.
    expect(scene.children).toHaveLength(1)
  })

  it("disposes an extended object on unmount", async () => {
    let controls: Controls | undefined
    const [shown, setShown] = createSignal(true)
    unmount = render(
      () => (
        <Show when={shown()}>
          <controls ref={(node) => (controls = node.object)} />
        </Show>
      ),
      rootOf(new Scene()),
    )
    setShown(false)
    flush()
    await microtask()
    expect(controls?.disposed).toBe(1)
  })

  it("still releases the subtree when a dispose() throws, and reports TIGA_E017", async () => {
    // three's OrbitControls.dispose() throws when it was never connect()ed.
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const [shown, setShown] = createSignal(true)
    let geometry: BoxGeometry | undefined
    const disposed = vi.fn<() => void>()
    unmount = render(
      () => (
        <Show when={shown()}>
          <group>
            <orbitControls args={[new PerspectiveCamera()]} />
            <mesh>
              <boxGeometry
                ref={(node: { object: BoxGeometry }) => {
                  geometry = node.object
                  geometry.addEventListener("dispose", disposed)
                }}
              />
            </mesh>
          </group>
        </Show>
      ),
      rootOf(new Scene()),
    )
    flush()
    expect(geometry).toBeDefined()
    setShown(false)
    flush()
    await microtask()
    expect(disposed).toHaveBeenCalledOnce()
    expect(errors).toHaveBeenCalledOnce()
    const reported = errors.mock.calls[0]?.[0] as TigaError
    expect(reported.code).toBe("TIGA_E017")
    expect(reported.message).toContain("<orbitControls>")
    expect((reported.cause as Error).message).toContain("removeEventListener")
    errors.mockRestore()
  })

  it("throws TIGA_E014 for a value that is not a class", () => {
    const error = caught(() => extend({ Broken: undefined as never }))
    expect(error.code).toBe("TIGA_E014")
    expect(error.message).toContain("Broken")
  })

  it("suggests extend() for an unknown tag with no close match", () => {
    const error = caught(() =>
      render(
        // @ts-expect-error: the point is a tag nobody registered
        () => <transformControlsWidget />,
        rootOf(new Scene()),
      ),
    )
    expect(error.code).toBe("TIGA_E001")
    expect(error.hint).toContain("extend({ TransformControlsWidget })")
  })
})

describe("<primitive>", () => {
  it("shows an object it did not build, and never disposes it", async () => {
    const scene = new Scene()
    const geometry = new BoxGeometry()
    const model = new Mesh(geometry, new MeshBasicMaterial())
    let disposed = 0
    geometry.addEventListener("dispose", () => disposed++)
    const [shown, setShown] = createSignal(true)
    unmount = render(
      () => (
        <Show when={shown()}>
          <primitive object={model} position={[1, 2, 3]}>
            <marker name="child" />
          </primitive>
        </Show>
      ),
      rootOf(scene),
    )
    expect(scene.children[0]).toBe(model)
    expect(model.position.toArray()).toEqual([1, 2, 3])
    expect(model.children[0]?.name).toBe("child")
    setShown(false)
    flush()
    await microtask()
    expect(scene.children).toHaveLength(0)
    expect(disposed).toBe(0)
    expect(stats.created).toBe(1) // only the <marker>
  })

  it("moves props, children and its place to a new object", () => {
    const scene = new Scene()
    const first = new Group()
    const second = new Group()
    const [object, setObject] = createSignal<Object3D>(first)
    unmount = render(
      () => (
        <>
          <primitive object={object()} scale={2}>
            <marker />
          </primitive>
          <marker name="after" />
        </>
      ),
      rootOf(scene),
    )
    setObject(second)
    flush()
    expect(scene.children[0]).toBe(second)
    expect(scene.children[1]?.name).toBe("after")
    expect(second.scale.x).toBe(2)
    expect(second.children[0]).toBeInstanceOf(Marker)
    expect(first.children).toHaveLength(0)
    expect(first.parent).toBeNull()
  })

  it("throws TIGA_E013 for a value that is not an object", () => {
    const error = caught(() =>
      render(() => <primitive object={"scene" as never} />, rootOf(new Scene())),
    )
    expect(error.code).toBe("TIGA_E013")
  })

  it("shows nothing until the object arrives, and nothing after it goes", () => {
    const scene = new Scene()
    const model = new Group()
    const [object, setObject] = createSignal<Group | undefined>(undefined)
    unmount = render(
      () => (
        <primitive object={object()} position={[0, 1, 0]}>
          <marker />
        </primitive>
      ),
      rootOf(scene),
    )
    expect(scene.children).toHaveLength(0)
    setObject(model)
    flush()
    expect(scene.children[0]).toBe(model)
    expect(model.position.y).toBe(1)
    expect(model.children).toHaveLength(1)
    setObject(undefined)
    flush()
    expect(scene.children).toHaveLength(0)
    expect(model.children).toHaveLength(0)
  })
})

describe("attach", () => {
  it("follows a dotted path and restores the old value on unmount", async () => {
    const scene = new Scene()
    const [shown, setShown] = createSignal(true)
    let mesh: Mesh | undefined
    unmount = render(
      () => (
        <mesh ref={(node) => (mesh = node.object)}>
          <meshBasicMaterial />
          <Show when={shown()}>
            <texture attach="material.map" name="tex" />
          </Show>
        </mesh>
      ),
      rootOf(scene),
    )
    const material = mesh?.material as MeshBasicMaterial
    expect(material.map?.name).toBe("tex")
    setShown(false)
    flush()
    await microtask()
    expect(material.map).toBeNull()
  })

  it("reads a dash as a path separator and a number as an array index", () => {
    const scene = new Scene()
    const holder = new Group() as Group & { slots: unknown[] }
    holder.slots = [undefined, undefined]
    unmount = render(
      () => (
        <primitive object={holder}>
          <texture attach="slots-1" name="second" />
        </primitive>
      ),
      rootOf(scene),
    )
    expect((holder.slots[1] as Texture).name).toBe("second")
  })

  it("calls a function attach and its cleanup", async () => {
    const scene = new Scene()
    const calls: string[] = []
    const [shown, setShown] = createSignal(true)
    unmount = render(
      () => (
        <group name="parent">
          <Show when={shown()}>
            <marker
              attach={(parent: Group, self: Marker) => {
                calls.push(`attach ${parent.name}`)
                parent.userData["marker"] = self
                return () => calls.push("detach")
              }}
            />
          </Show>
        </group>
      ),
      rootOf(scene),
    )
    const group = scene.children[0] as Group
    expect(calls).toEqual(["attach parent"])
    expect(group.userData["marker"]).toBeInstanceOf(Marker)
    expect(group.children).toHaveLength(0)
    setShown(false)
    flush()
    expect(calls).toEqual(["attach parent", "detach"])
  })

  it("throws TIGA_E012 when the path runs into nothing", () => {
    const error = caught(() =>
      render(
        () => (
          <group>
            <texture attach="material.map" />
          </group>
        ),
        rootOf(new Scene()),
      ),
    )
    expect(error.code).toBe("TIGA_E012")
    expect(error.message).toContain("group.material is undefined")
  })
})
