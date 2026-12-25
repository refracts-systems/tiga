import { createSignal, flush } from "solid-js"
import { applyProps, T, type TigaElement } from "solid-tiga"
import { color } from "three/tsl"
import {
  DataTexture,
  type Mesh,
  MeshBasicNodeMaterial,
  type Node,
  type Texture,
} from "three/webgpu"
import { describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"

// three compiles a material for the textures and nodes it has when it is first
// drawn, and looks at them again only when the material's version changes.

const white = [255, 255, 255, 255]
const red = [255, 0, 0, 255]
const green = [0, 255, 0, 255]

function texture(r: number, g: number, b: number): Texture {
  const made = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  made.needsUpdate = true
  return made
}

describe("a texture prop", () => {
  it("is drawn when it comes late, swapped without a compile, and goes with null", async () => {
    const [map, setMap] = createSignal<Texture | null>(null)
    let material: { version: number } | undefined
    const t = await renderTest(
      () =>
        (
          <mesh>
            <boxGeometry />
            <meshBasicMaterial ref={(made) => (material = made.object)} map={map()} />
          </mesh>
        ) as TigaElement,
    )
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(white)
    const { programs } = t.gpu()

    setMap(texture(255, 0, 0))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)

    const { version } = material!
    setMap(texture(0, 255, 0))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(green)
    expect(material!.version).toBe(version)

    setMap(null)
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(white)
    expect(t.gpu().programs).toBe(programs)

    // And again: the second round takes the same path.
    setMap(texture(255, 0, 0))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    await t.dispose()
  })

  it("works through a pierced prop and applyProps()", async () => {
    const [map, setMap] = createSignal<Texture | null>(null)
    let mesh: Mesh | undefined
    const t = await renderTest(
      () =>
        (
          <mesh ref={(made) => (mesh = made.object)} material-map={map()}>
            <boxGeometry />
            <meshBasicMaterial />
          </mesh>
        ) as TigaElement,
    )
    await t.render()
    setMap(texture(255, 0, 0))
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(red)
    setMap(null)
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(white)

    applyProps(mesh!.material as object, { map: texture(0, 255, 0) })
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(green)
    applyProps(mesh!.material as object, { map: null })
    await t.render()
    expect(t.pixel(0.5, 0.5)).toEqual(white)
    await t.dispose()
  })
})

it("draws a node prop that comes late, and stops drawing one set to null", async () => {
  const [node, setNode] = createSignal<Node<"color"> | null>(null)
  const t = await renderTest(
    () =>
      (
        <mesh>
          <boxGeometry />
          <T is={MeshBasicNodeMaterial} colorNode={node()} />
        </mesh>
      ) as TigaElement,
  )
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(white)
  setNode(color("red"))
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(red)
  setNode(null)
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(white)
  await t.dispose()
})

it("does not touch the version for a write that changes neither", () => {
  const material = new MeshBasicNodeMaterial()
  const held = texture(255, 0, 0)
  applyProps(material, { map: held })
  const { version } = material
  applyProps(material, { map: held, opacity: 0.5, color: "red", colorNode: null })
  flush()
  expect(material.version).toBe(version)
})
