import { describe, expect, it } from "vitest"
import { CHUNK } from "../worker/protocol.ts"
import { meshChunk, PAD, padIndex } from "../src/world/mesher.ts"

function volume(fill: (x: number, y: number, z: number) => number): Uint8Array {
  const v = new Uint8Array(PAD * PAD * PAD)
  for (let z = -1; z <= CHUNK; z++)
    for (let y = -1; y <= CHUNK; y++)
      for (let x = -1; x <= CHUNK; x++) v[padIndex(x, y, z)] = fill(x, y, z)
  return v
}

/** Signed volume of a closed mesh: positive when every triangle faces outward. */
function signedVolume(mesh: ReturnType<typeof meshChunk>): number {
  let sum = 0
  const p = mesh.positions
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [mesh.indices[t]! * 3, mesh.indices[t + 1]! * 3, mesh.indices[t + 2]! * 3]
    sum +=
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) -
      p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) +
      p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
  }
  return sum / 6
}

const inside = (n: number): boolean => n >= 0 && n < CHUNK

describe("greedy mesher", () => {
  it("draws one block as 12 outward triangles", () => {
    const mesh = meshChunk(volume((x, y, z) => (x === 3 && y === 4 && z === 5 ? 1 : 0)))
    expect(mesh.triangles).toBe(12)
    expect(signedVolume(mesh)).toBeCloseTo(1)
  })

  it("merges a solid chunk into six faces", () => {
    const mesh = meshChunk(volume((x, y, z) => (inside(x) && inside(y) && inside(z) ? 3 : 0)))
    expect(mesh.triangles).toBe(12)
    expect(signedVolume(mesh)).toBeCloseTo(CHUNK ** 3)
  })

  it("does not merge different blocks, and skips faces hidden by a neighbour chunk", () => {
    const two = meshChunk(
      volume((x, y, z) => (y === 0 && z === 0 && (x === 0 || x === 1) ? x + 1 : 0)),
    )
    expect(two.triangles).toBe(20)
    const covered = meshChunk(
      volume((x, y, z) =>
        y === 0 && z === 0 && x === 0 ? 1 : x === -1 && y === 0 && z === 0 ? 2 : 0,
      ),
    )
    expect(covered.triangles).toBe(10)
  })

  it("darkens corners next to solid blocks and keeps open faces bright", () => {
    // A block on a floor: its sides' bottom corners touch the floor.
    const mesh = meshChunk(
      volume((x, y, z) => (y === 0 || (x === 5 && y === 1 && z === 5) ? 3 : 0)),
    )
    let dark = 0
    let bright = 0
    for (let i = 0; i < mesh.colors.length; i += 3) {
      const y = mesh.positions[i + 1]!
      const light = mesh.colors[i]!
      if (y === 1 && light < 0.6) dark++
      if (y === 2 && light === 1) bright++
    }
    expect(dark).toBeGreaterThan(0)
    expect(bright).toBe(4)
    expect(mesh.uvs).toHaveLength((mesh.positions.length / 3) * 2)
    expect(mesh.tiles).toHaveLength(mesh.positions.length / 3)
  })
})
