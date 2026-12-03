import { createSignal, flush, Loading } from "solid-js"
import { Scene, Texture, type Mesh, type MeshBasicMaterial } from "three"
import { afterEach, describe, expect, it } from "vitest"
import { render, rootOf } from "solid-tiga"
import { createResourceCache, useResource, type ResourceCache } from "solid-tiga/resource"

// useResource() ties a cache reference to Solid's ownership tree: the
// component that read the resource holds it, and disposing that component
// releases it. These tests use plain three textures and no GPU.

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await microtask()
    flush()
  }
}

function textureLoader() {
  const pending = new Map<string, () => void>()
  const loads: string[] = []
  const disposed: string[] = []
  return {
    loads,
    disposed,
    load(key: string): Promise<Texture> {
      loads.push(key)
      return new Promise((resolve) => {
        pending.set(key, () => {
          const texture = new Texture()
          texture.name = key
          texture.addEventListener("dispose", () => disposed.push(key))
          resolve(texture)
        })
      })
    },
    finish(key: string) {
      pending.get(key)?.()
      pending.delete(key)
    },
  }
}

function Box(props: { cache: ResourceCache<Texture>; name: string; texture: string }) {
  const map = useResource(props.cache, () => props.texture)
  return (
    <mesh name={props.name}>
      <boxGeometry />
      <meshBasicMaterial map={map()} />
    </mesh>
  )
}

const mapOf = (scene: Scene, name: string): Texture | null => {
  const mesh = scene.getObjectByName(name) as Mesh<never, MeshBasicMaterial> | undefined
  return mesh?.material.map ?? null
}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe("useResource", () => {
  it("waits in <Loading>, then shares one texture between two meshes", async () => {
    const loader = textureLoader()
    const cache = createResourceCache({ load: loader.load })
    const scene = new Scene()
    unmount = render(
      () => (
        <group>
          <Loading fallback={<group name="fallback" />}>
            <Box cache={cache} name="a" texture="red" />
            <Box cache={cache} name="b" texture="red" />
          </Loading>
        </group>
      ),
      rootOf(scene),
    )
    flush()
    expect(scene.getObjectByName("fallback")).toBeDefined()
    expect(loader.loads).toEqual(["red"])

    loader.finish("red")
    await settle()
    expect(scene.getObjectByName("fallback")).toBeUndefined()
    expect(mapOf(scene, "a")?.name).toBe("red")
    expect(mapOf(scene, "a")).toBe(mapOf(scene, "b"))
    expect(cache.refs("red")).toBe(2)
  })

  it("disposes the texture only when the last mesh using it goes away", async () => {
    const loader = textureLoader()
    const cache = createResourceCache({ load: loader.load })
    const [showA, setShowA] = createSignal(true)
    const [showB, setShowB] = createSignal(true)
    const scene = new Scene()
    unmount = render(
      () => (
        <group>
          <Loading fallback={null}>
            {showA() ? <Box cache={cache} name="a" texture="red" /> : null}
            {showB() ? <Box cache={cache} name="b" texture="red" /> : null}
          </Loading>
        </group>
      ),
      rootOf(scene),
    )
    loader.finish("red")
    await settle()

    setShowA(false)
    await settle()
    expect(cache.refs("red")).toBe(1)
    expect(loader.disposed).toEqual([])

    setShowB(false)
    await settle()
    expect(cache.refs("red")).toBe(0)
    expect(loader.disposed).toEqual(["red"])
  })

  it("keeps the old texture on screen until the new one lands", async () => {
    const loader = textureLoader()
    const cache = createResourceCache({ load: loader.load })
    const [key, setKey] = createSignal("red")
    const scene = new Scene()
    unmount = render(
      () => (
        <group>
          <Loading fallback={null}>
            <Box cache={cache} name="a" texture={key()} />
          </Loading>
        </group>
      ),
      rootOf(scene),
    )
    loader.finish("red")
    await settle()
    expect(mapOf(scene, "a")?.name).toBe("red")

    setKey("green")
    await settle()
    expect(mapOf(scene, "a")?.name).toBe("red")
    expect(loader.disposed).toEqual([])

    loader.finish("green")
    await settle()
    expect(mapOf(scene, "a")?.name).toBe("green")
    expect(loader.disposed).toEqual(["red"])
  })

  it("releases everything when the whole scene unmounts", async () => {
    const loader = textureLoader()
    const cache = createResourceCache({ load: loader.load })
    const scene = new Scene()
    const dispose = render(
      () => (
        <group>
          <Loading fallback={null}>
            <Box cache={cache} name="a" texture="red" />
            <Box cache={cache} name="b" texture="blue" />
          </Loading>
        </group>
      ),
      rootOf(scene),
    )
    loader.finish("red")
    loader.finish("blue")
    await settle()
    dispose()
    await settle()
    expect(loader.disposed.toSorted()).toEqual(["blue", "red"])
    expect(cache.keys()).toEqual([])
  })
})
