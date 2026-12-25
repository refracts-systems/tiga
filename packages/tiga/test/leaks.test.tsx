// The leak watcher: resources that leave the scene without dispose() are
// reported with what held them; what Tiga disposes, a cache keeps or
// dispose={null} keeps is not.
import { createSignal, flush, Loading, onCleanup, Show } from "solid-js"
import {
  BoxGeometry,
  Mesh,
  RenderTarget,
  MeshBasicMaterial,
  Scene,
  SphereGeometry,
  Texture,
  type BufferGeometry,
} from "three"
import { describe, expect, it } from "vitest"
import { markRetained, render, rootOf, watchLeaks, type TigaElement } from "solid-tiga"
import { useLoader } from "solid-tiga/resource"

/** Loads a Texture per url, as TextureLoader would. */
class FakeTextureLoader {
  async loadAsync(url: string): Promise<Texture> {
    const texture = new Texture()
    texture.name = url
    return texture
  }
}

function Textured(): TigaElement {
  const texture = useLoader(FakeTextureLoader, () => "wood.png")
  return (
    <mesh>
      <meshBasicMaterial map={texture()} />
    </mesh>
  )
}

/** A scene, a clock the test moves, and a toggle that mounts `content`. */
function setup(content: () => TigaElement, initially = true) {
  const scene = new Scene()
  const root = rootOf(scene)
  const [shown, setShown] = createSignal(initially)
  let time = 0
  const dispose = render(
    () => (
      <Show when={shown()}>
        <>{content()}</>
      </Show>
    ),
    root,
  )
  const watcher = watchLeaks({ scene, grace: 1000, now: () => time })
  return {
    scene,
    watcher,
    dispose,
    show(): void {
      setShown(true)
      flush()
    },
    /** Unmount, let the dispose microtask run, then move the clock. */
    async hide(): Promise<void> {
      setShown(false)
      flush()
      await Promise.resolve()
      await Promise.resolve()
    },
    later(ms: number): void {
      time += ms
    },
  }
}

function LeakyBox(): TigaElement {
  // Built here, passed as a prop: Tiga didn't build it, so it never disposes it.
  return <mesh geometry={new BoxGeometry()} />
}

// Disposes what it built when it unmounts.
function Careful(): TigaElement {
  const geometry = new BoxGeometry()
  onCleanup(() => geometry.dispose())
  return <mesh geometry={geometry} />
}

describe("watchLeaks()", () => {
  it("reports a geometry passed as a prop and never disposed, with its component", async () => {
    const t = setup(() => <LeakyBox />)
    expect(t.watcher.check().leaks).toEqual([])
    await t.hide()
    // Within the grace period: maybe it comes back.
    t.later(500)
    expect(t.watcher.check().leaks).toEqual([])
    t.later(600)
    const { leaks } = t.watcher.check()
    expect(leaks).toEqual([
      {
        kind: "geometry",
        type: "BoxGeometry",
        heldBy: "<mesh> geometry in <LeakyBox>",
        primitive: false,
        collected: false,
      },
    ])
    // Once per leak.
    t.later(5000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("catches a leak mounted and unmounted between two checks", async () => {
    const t = setup(() => <LeakyBox />, false)
    // Mounted after the watcher started, gone before any check: the insert recorded it.
    t.show()
    await t.hide()
    t.later(1100)
    expect(t.watcher.check().leaks.map((leak) => leak.heldBy)).toEqual([
      "<mesh> geometry in <LeakyBox>",
    ])
    t.dispose()
  })

  it("hears a dispose in onCleanup for something mounted after watching began", async () => {
    const t = setup(() => <Careful />, false)
    t.show()
    await t.hide()
    t.later(2000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("stops hearing changes after stop()", async () => {
    const t = setup(() => <LeakyBox />, false)
    t.watcher.stop()
    t.show()
    await t.hide()
    t.later(1100)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("leaves alone what Tiga builds and disposes", async () => {
    const t = setup(() => (
      <mesh>
        <boxGeometry />
        <meshBasicMaterial />
      </mesh>
    ))
    expect(t.watcher.check().reachable).toBe(2)
    await t.hide()
    t.later(2000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("leaves alone a resource disposed in onCleanup", async () => {
    const t = setup(() => <Careful />)
    t.watcher.check()
    await t.hide()
    t.later(2000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("names a texture by the material property that held it", async () => {
    const t = setup(() => (
      <mesh>
        <boxGeometry />
        <meshBasicMaterial map={new Texture()} />
      </mesh>
    ))
    t.watcher.check()
    await t.hide()
    t.later(2000)
    const { leaks } = t.watcher.check()
    // By its class: a texture's own `type` is a number.
    expect(leaks.map((leak) => [leak.kind, leak.type, leak.heldBy])).toEqual([
      ["texture", "Texture", "<meshBasicMaterial> map"],
    ])
    t.dispose()
  })

  it("leaves alone what a cache keeps, and what dispose={null} keeps", async () => {
    const cached = new Texture()
    markRetained(cached)
    const kept = new BoxGeometry()
    const t = setup(() => (
      <>
        <mesh>
          <meshBasicMaterial map={cached} />
        </mesh>
        <mesh dispose={null} geometry={kept} />
      </>
    ))
    t.watcher.check()
    await t.hide()
    t.later(2000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("leaves alone a useLoader texture another mesh still uses, then frees it with the last", async () => {
    const scene = new Scene()
    const [first, setFirst] = createSignal(true)
    const [second, setSecond] = createSignal(true)
    let time = 0
    const dispose = render(
      () => (
        <Loading>
          <Show when={first()}>
            <Textured />
          </Show>
          <Show when={second()}>
            <Textured />
          </Show>
        </Loading>
      ),
      rootOf(scene),
    )
    const watcher = watchLeaks({ scene, now: () => time })
    await new Promise((resolve) => setTimeout(resolve, 10))
    flush()
    // Two materials, one shared texture, and the two default geometries of new Mesh().
    expect(watcher.check().reachable).toBe(5)
    setFirst(false)
    flush()
    await new Promise((resolve) => setTimeout(resolve, 0))
    time += 2000
    expect(watcher.check().leaks).toEqual([])
    setSecond(false)
    flush()
    await new Promise((resolve) => setTimeout(resolve, 0))
    time += 2000
    expect(watcher.check().leaks).toEqual([])
    dispose()
  })

  it("leaves alone a texture useLoader.preload keeps after its last mesh unmounts", async () => {
    useLoader.preload(FakeTextureLoader, "wood.png")
    await new Promise((resolve) => setTimeout(resolve, 10))
    const t = setup(() => (
      <Loading>
        <Textured />
      </Loading>
    ))
    await new Promise((resolve) => setTimeout(resolve, 10))
    flush()
    const texture = (t.scene.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>).material.map
    expect(texture?.name).toBe("wood.png")
    t.watcher.check()
    await t.hide()
    t.later(2000)
    // Still in the cache: preload holds it until useLoader.clear.
    expect(t.watcher.check().leaks).toEqual([])
    let disposed = false
    texture?.addEventListener("dispose", () => (disposed = true))
    useLoader.clear(FakeTextureLoader, "wood.png")
    await Promise.resolve()
    await Promise.resolve()
    expect(disposed).toBe(true)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("counts a render target's texture freed when the target is disposed", async () => {
    const target = new RenderTarget(4, 4)
    const t = setup(() => (
      <mesh>
        <meshBasicMaterial map={target.texture} />
      </mesh>
    ))
    t.watcher.check()
    await t.hide()
    target.dispose()
    t.later(2000)
    expect(t.watcher.check().leaks).toEqual([])
    t.dispose()
  })

  it("waits out a swap and back, and reports only what was left behind", async () => {
    const a = new BoxGeometry()
    const b = new SphereGeometry()
    const [geometry, setGeometry] = createSignal<BufferGeometry>(a)
    const t = setup(() => <mesh geometry={geometry()} />)
    t.watcher.check()
    setGeometry(b)
    flush()
    t.later(500)
    t.watcher.check()
    setGeometry(a)
    flush()
    t.later(500)
    expect(t.watcher.check().leaks).toEqual([])
    t.later(1000)
    expect(t.watcher.check().leaks.map((leak) => leak.type)).toEqual(["SphereGeometry"])
    t.dispose()
  })

  it("marks what a <primitive> held as yours to dispose", async () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    const t = setup(() => <primitive object={mesh} />)
    t.watcher.check()
    await t.hide()
    t.later(2000)
    const { leaks } = t.watcher.check()
    expect(leaks.map((leak) => [leak.kind, leak.primitive])).toEqual([
      ["geometry", true],
      ["material", true],
    ])
    expect(leaks[0]?.heldBy).toBe("<primitive> geometry")
    t.dispose()
  })

  it("reports the renderer's counts when given them", () => {
    let geometries = 3
    const scene = new Scene()
    const watcher = watchLeaks({ scene, memory: () => ({ geometries, textures: 1 }) })
    geometries = 5
    expect(watcher.check().memory).toEqual({
      start: { geometries: 3, textures: 1 },
      now: { geometries: 5, textures: 1 },
    })
    watcher.stop()
  })
})
