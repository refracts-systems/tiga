import { createSignal } from "solid-js"
import { describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"

// These tests draw real frames on Dawn (the `webgpu` package): on the GPU when
// there is one, on Mesa's lavapipe in CI. Pixels are read from an offscreen
// render target, so no browser or window is involved.

const red = [255, 0, 0, 255]
const blue = [0, 0, 255, 255]

describe("renderTest", () => {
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
})
