import { createSignal, flush, Loading, Show } from "solid-js"
import {
  describeReason,
  useFrame,
  watchLeaks,
  watchWastedFrames,
  type WastedFramesReport,
} from "solid-tiga"
import { BoxGeometry, DataTexture, RGBAFormat, type Mesh, type Texture } from "three"
import { describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import type { TigaElement } from "solid-tiga"
import { createResourceCache, useResource } from "solid-tiga/resource"

// These tests draw real frames on Dawn (the `webgpu` package): on the GPU when
// there is one, on Mesa's lavapipe in CI. Pixels are read from an offscreen
// render target, so no browser or window is involved.

const red = [255, 0, 0, 255]
const blue = [0, 0, 255, 255]

function solidTexture(r: number, g: number, b: number): Texture {
  const texture = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat)
  texture.needsUpdate = true
  return texture
}

// Slides the box right by 1.5 units a second; after one second of frames it
// has left the centre.
function Slider(): TigaElement {
  let mesh: Mesh | undefined
  useFrame(({ delta }) => {
    if (mesh) mesh.position.x += 1.5 * delta
  })
  return (
    <mesh ref={(node) => (mesh = node.object)}>
      <boxGeometry />
      <meshBasicMaterial color="red" />
    </mesh>
  )
}

// The first renderTest() in a run loads Dawn and compiles shaders; on CI's
// software Vulkan (lavapipe) that took 1 to 5 s, past Vitest's 5 s default.
// Changes nothing on screen, and keeps the default autoInvalidate.
function Planted(): TigaElement {
  useFrame(() => {}, { name: "planted counter" })
  return null as unknown as TigaElement
}

// The planted leak: a geometry built in the body and passed as a prop.
function LeakyBox(): TigaElement {
  return (
    <mesh geometry={new BoxGeometry()}>
      <meshBasicMaterial />
    </mesh>
  )
}

// The same, unnamed: a trace names it by where it was written.
function Unnamed(): TigaElement {
  useFrame(() => {})
  return null as unknown as TigaElement
}

describe("renderTest", { timeout: 30_000 }, () => {
  it("draws a JSX scene and reads its pixels back", async () => {
    const t = await renderTest(
      () => (
        <mesh>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color="red" />
        </mesh>
      ),
      { background: "blue" },
    )
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    expect(t.pixel(0.02, 0.02)).toEqual(blue)
    await t.dispose()
  })

  it("shows a signal write in the next frame", async () => {
    const [color, setColor] = createSignal("red")
    const t = await renderTest(() => (
      <mesh>
        <boxGeometry args={[2, 2, 2]} />
        <meshBasicMaterial color={color()} />
      </mesh>
    ))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    setColor("lime")
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 255, 0, 255])
    await t.dispose()
  })

  it("moves an object when its position prop changes", async () => {
    const [x, setX] = createSignal(0)
    const t = await renderTest(() => (
      <mesh position={[x(), 0, 0]}>
        <boxGeometry />
        <meshBasicMaterial color="red" />
      </mesh>
    ))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    setX(3)
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 0, 0, 255])
    await t.dispose()
  })

  it("runs useFrame on advance() and draws what it moved", async () => {
    const t = await renderTest(() => <Slider />)
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    t.advance(61)
    expect(t.loop.state.frame).toBe(61)
    expect(t.snapshot()).toBe(
      "mesh geometry=BoxGeometry material=MeshBasicMaterial position=[1.5, 0, 0]",
    )
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 0, 0, 255])
    await t.dispose()
  })

  it("counts GPU resources and releases them when the node goes away", async () => {
    const [show, setShow] = createSignal(true)
    const t = await renderTest(() => (
      <group>
        {show() ? (
          <mesh>
            <boxGeometry />
            <meshBasicMaterial />
          </mesh>
        ) : null}
      </group>
    ))
    await t.render()
    expect(t.gpu().geometries).toBe(1)
    setShow(false)
    await t.render()
    // Tiga disposes one microtask after removal; three drops the GPU buffers then.
    await Promise.resolve()
    expect(t.gpu().geometries).toBe(0)
    await t.dispose()
  })

  it("prints the scene tree as text", async () => {
    const t = await renderTest(() => (
      <group name="ship" position={[0, 1, 0]}>
        <mesh scale={[2, 2, 2]}>
          <sphereGeometry />
          <meshStandardMaterial />
        </mesh>
      </group>
    ))
    expect(t.snapshot()).toBe(
      [
        'group name="ship" position=[0, 1, 0]',
        "  mesh geometry=SphereGeometry material=MeshStandardMaterial scale=[2, 2, 2]",
      ].join("\n"),
    )
    await t.dispose()
  })

  it("draws a cached texture and frees it on the GPU when the last user leaves", async () => {
    const cache = createResourceCache<Texture>({ load: async () => solidTexture(255, 0, 0) })
    const [show, setShow] = createSignal(true)
    function Box() {
      const map = useResource(cache, () => "red")
      return (
        <mesh>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial map={map()} />
        </mesh>
      )
    }
    const t = await renderTest(() => (
      <group>
        <Loading fallback={null}>{show() ? <Box /> : null}</Loading>
      </group>
    ))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    const withTexture = t.gpu().textures

    setShow(false)
    await t.render()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await t.render()
    expect(cache.keys()).toEqual([])
    expect(t.gpu().textures).toBe(withTexture - 1)
    await t.dispose()
  })

  it("clicks a mesh with click() and draws what its handler changed", async () => {
    const [selected, setSelected] = createSignal(false)
    const t = await renderTest(() => (
      <mesh onClick={() => setSelected((value) => !value)}>
        <boxGeometry args={[2, 2, 2]} />
        <meshBasicMaterial color={selected() ? "lime" : "red"} />
      </mesh>
    ))
    t.click(0.05, 0.05)
    expect(t.missed).toBe(1)
    t.click()
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 255, 0, 255])
    await t.dispose()
  })

  it("shows a loading box with no <Loading> of its own, as <Canvas> does", async () => {
    const cache = createResourceCache<Texture>({
      load: () => new Promise((resolve) => setTimeout(() => resolve(solidTexture(0, 0, 255)), 20)),
    })
    function Box() {
      const map = useResource(cache, () => "blue")
      return (
        <mesh name="box">
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial map={map()} />
        </mesh>
      )
    }
    const t = await renderTest(() => (
      <>
        <group name="floor" />
        <Box />
      </>
    ))
    expect(t.scene.children.map((child) => child.name)).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 40))
    flush()
    expect(t.scene.children.map((child) => child.name)).toEqual(["floor", "box"])
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(blue)
    await t.dispose()
  })

  it("runs only the frames a change asked for in demand mode", async () => {
    const [selected, setSelected] = createSignal(false)
    let updates = 0
    function Counter(): TigaElement {
      // Counts frames without asking for any.
      useFrame(() => void updates++, { autoInvalidate: false })
      return null as unknown as TigaElement
    }
    const t = await renderTest(
      () => (
        <mesh onClick={() => setSelected((value) => !value)}>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color={selected() ? "lime" : "red"} />
          <Counter />
        </mesh>
      ),
      { frameloop: "demand" },
    )
    // The first frame, then nothing: the scene is still.
    expect(t.advance(10)).toBe(1)
    t.click()
    expect(t.advance(10)).toBe(1)
    expect(updates).toBe(2)
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual([0, 255, 0, 255])
    await t.dispose()
  })

  it("traces why each frame ran and names a planted demand loop", async () => {
    const [color, setColor] = createSignal("red")
    const [planted, setPlanted] = createSignal(false)
    const t = await renderTest(
      () => (
        <mesh>
          <boxGeometry />
          <meshBasicMaterial color={color()} />
          <Show when={planted()}>
            <Planted />
          </Show>
        </mesh>
      ),
      { frameloop: "demand" },
    )
    const why: string[][] = []
    t.loop.trace((record) => why.push(record.requests.map((q) => describeReason(q.reason))))
    const reports: WastedFramesReport[] = []
    watchWastedFrames({
      loop: t.loop,
      scene: t.scene,
      camera: () => t.camera,
      onReport: (r) => reports.push(r),
    })
    t.advance(5)
    setColor("lime")
    flush()
    expect(t.advance(5)).toBe(1)
    expect(why.at(-1)).toEqual(["<meshBasicMaterial> color"])
    setPlanted(true)
    flush()
    t.advance(240)
    expect(reports).toHaveLength(1)
    expect(reports[0]?.keptAwakeBy.map((entry) => entry.callback)).toEqual(["planted counter"])
    setPlanted(false)
    flush()
    // Unmounted, the loop rests again.
    t.advance(2)
    expect(t.advance(10)).toBe(0)
    await t.dispose()
  })

  it("names an unnamed useFrame by the component that wrote it", async () => {
    const t = await renderTest(() => <Unnamed />, { frameloop: "demand" })
    const reports: WastedFramesReport[] = []
    watchWastedFrames({
      loop: t.loop,
      scene: t.scene,
      camera: () => t.camera,
      onReport: (r) => reports.push(r),
    })
    t.advance(240)
    expect(reports[0]?.keptAwakeBy[0]?.callback).toMatch(/Unnamed .*render\.test\.tsx/)
    await t.dispose()
  })

  it("finds the planted leak on Dawn, with the renderer's geometry count", async () => {
    const [shown, setShown] = createSignal(true)
    let time = 0
    const t = await renderTest(() => (
      <Show when={shown()}>
        <LeakyBox />
      </Show>
    ))
    const watcher = watchLeaks({
      scene: t.scene,
      memory: () => t.renderer.info.memory,
      now: () => time,
    })
    t.advance(1)
    await t.render()
    const before = t.renderer.info.memory.geometries
    expect(before).toBeGreaterThan(0)
    watcher.check()
    setShown(false)
    flush()
    await Promise.resolve()
    t.advance(1)
    await t.render()
    time += 2000
    const report = watcher.check()
    expect(report.leaks.map((leak) => leak.heldBy)).toEqual(["<mesh> geometry in <LeakyBox>"])
    // three still holds it on the GPU: nobody disposed it.
    expect(report.memory?.now.geometries).toBe(before)
    watcher.stop()
    await t.dispose()
  })

  it("frees a <boxGeometry> child on Dawn and reports nothing", async () => {
    const [shown, setShown] = createSignal(true)
    let time = 0
    const t = await renderTest(() => (
      <Show when={shown()}>
        <mesh>
          <boxGeometry />
          <meshBasicMaterial />
        </mesh>
      </Show>
    ))
    const watcher = watchLeaks({
      scene: t.scene,
      memory: () => t.renderer.info.memory,
      now: () => time,
    })
    t.advance(1)
    await t.render()
    const before = t.renderer.info.memory.geometries
    watcher.check()
    setShown(false)
    flush()
    await Promise.resolve()
    t.advance(1)
    await t.render()
    time += 2000
    const report = watcher.check()
    expect(report.leaks).toEqual([])
    // Tiga disposed it, so three let go of it: the count the planted leak keeps drops here.
    expect(report.memory?.now.geometries).toBe(before - 1)
    watcher.stop()
    await t.dispose()
  })
})
