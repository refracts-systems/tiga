// The block material on Dawn: the TSL shader compiles, and a grass block's
// side shows its grass strip at the top and dirt below.
import { renderTest } from "@solid-tiga/test"
import { BufferAttribute, BufferGeometry, Mesh, PerspectiveCamera } from "three"
import { describe, expect, it } from "vitest"
import { meshChunk, PAD, padIndex } from "../src/world/mesher.ts"
import { blockMaterial } from "../src/world/textures.ts"

function grassBlock(): Mesh {
  const volume = new Uint8Array(PAD * PAD * PAD)
  volume[padIndex(0, 0, 0)] = 1
  const built = meshChunk(volume)
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(built.positions, 3))
  geometry.setAttribute("color", new BufferAttribute(built.colors, 3))
  geometry.setAttribute("uv", new BufferAttribute(built.uvs, 2))
  geometry.setAttribute("tile", new BufferAttribute(built.tiles, 1))
  geometry.setIndex(new BufferAttribute(built.indices, 1))
  return new Mesh(geometry, blockMaterial())
}

describe("block textures", { timeout: 30_000 }, () => {
  it("draws a grass block's side with grass on top of dirt", async () => {
    // Looking at the +z face from one block away; fov 53.13° fits exactly one block.
    const camera = new PerspectiveCamera(2 * Math.atan(0.5) * (180 / Math.PI), 1, 0.1, 10)
    camera.position.set(0.5, 0.5, 2)
    const block = grassBlock()
    const t = await renderTest(() => <primitive object={block} />, {
      width: 64,
      height: 64,
      camera,
    })
    await t.render()
    const [topR, topG] = t.pixel(0.5, 0.06)
    const [bottomR, bottomG] = t.pixel(0.5, 0.75)
    expect({ top: topG > topR, bottom: bottomR > bottomG && bottomR > 20 }).toEqual({
      top: true,
      bottom: true,
    })
    await t.dispose()
  })
})
