// The range allocator, the GPU arena's bookkeeping, and the CPU twin of the
// cull shader: from any camera, the clusters it picks meet without cracks.
import { beforeAll, describe, expect, it } from "vitest"
import { CHUNK } from "../worker/protocol.ts"
import { RangeAllocator } from "../src/world/allocator.ts"
import { ClusterArena, selectClusters, type View } from "../src/world/arena.ts"
import { buildDag, dagReady } from "../src/world/dag.ts"
import { PAD, padIndex } from "../src/world/mesher.ts"
import { buildSource } from "../src/world/source.ts"
import { generated, height } from "../src/world/terrain.ts"

function hills(ox: number, oz: number, y0: number): Uint8Array {
  const v = new Uint8Array(PAD * PAD * PAD)
  for (let z = -1; z <= CHUNK; z++)
    for (let y = -1; y <= CHUNK; y++)
      for (let x = -1; x <= CHUNK; x++)
        v[padIndex(x, y, z)] = generated(y0 + y, height(ox + x, oz + z))
  return v
}

/** Open edges of the drawn triangles, as pairs of arena vertex positions (so different chunks compare). */
function openEdges(arena: ClusterArena, slots: number[]): Set<string> {
  const clusters = arena.clusters.array as Float32Array
  const indices = arena.indices.array as Uint32Array
  const vertices = arena.vertices.array as Float32Array
  const point = (i: number): string =>
    `${vertices[i * 4]},${vertices[i * 4 + 1]},${vertices[i * 4 + 2]}`
  const count = new Map<string, number>()
  for (const slot of slots) {
    const first = clusters[slot * 12 + 10]!
    const n = clusters[slot * 12 + 11]! * 3
    for (let k = 0; k < n; k += 3) {
      for (let e = 0; e < 3; e++) {
        const a = point(indices[first + k + e]!)
        const b = point(indices[first + k + ((e + 1) % 3)]!)
        const key = a < b ? `${a}|${b}` : `${b}|${a}`
        count.set(key, (count.get(key) ?? 0) + 1)
      }
    }
  }
  return new Set([...count].filter(([, n]) => n === 1).map(([key]) => key))
}

const view = (eye: [number, number, number], threshold = 1): View => ({
  eye,
  planes: [],
  pixelScale: 540,
  threshold,
})

beforeAll(() => dagReady())

describe("RangeAllocator", () => {
  it("reuses freed space and merges neighbours", () => {
    const a = new RangeAllocator(100)
    const x = a.alloc(30)
    const y = a.alloc(30)
    const z = a.alloc(30)
    expect([x, y, z, a.alloc(20)]).toEqual([0, 30, 60, -1])
    a.free(y, 30)
    a.free(x, 30)
    expect(a.alloc(55)).toBe(0)
    a.free(0, 55)
    a.free(z, 30)
    expect({ used: a.used, end: a.end, whole: a.alloc(100) }).toEqual({ used: 0, end: 0, whole: 0 })
  })
})

describe("ClusterArena", { timeout: 60_000 }, () => {
  it("stores, rejects when full, and frees chunks", () => {
    const dag = buildDag(buildSource(hills(2048, 2048, height(2064, 2064) - 16)))
    // Room for one and a half chunks.
    const indexCount = dag.clusters.reduce((n, c) => n + c.indices.length, 0)
    const small = new ClusterArena({
      vertices: Math.ceil((dag.positions.length / 3) * 1.5),
      indices: Math.ceil(indexCount * 1.5),
      clusters: Math.ceil(dag.clusters.length * 1.5),
    })
    expect(small.insert("a", [0, 0, 0], dag)).toBe(true)
    const before = small.stats()
    expect(small.insert("b", [32, 0, 0], dag)).toBe(false)
    expect(small.stats()).toMatchObject({ chunks: 1, rejected: 1 })
    small.remove("a")
    expect(small.stats()).toMatchObject({ chunks: 0, clusters: 0, bytes: 0 })
    expect(small.insert("b", [32, 0, 0], dag)).toBe(true)
    expect(small.stats().clusters).toBe(before.clusters)
  })

  it("picks a crack-free cut from any camera, coarser with distance", () => {
    const arena = new ClusterArena({ vertices: 1 << 16, indices: 1 << 19, clusters: 4096 })
    const y0 = height(2064, 2064) - 16
    const dag = buildDag(buildSource(hills(2048, 2048, y0)))
    arena.insert("c", [2048, y0, 2048], dag)
    const full = Array.from({ length: arena.clusterEnd }, (_, slot) => slot).filter(
      (slot) => (arena.clusters.array as Float32Array)[slot * 12 + 8] === 0,
    )
    const rim = openEdges(arena, full)
    const triangles = (slots: number[]): number =>
      slots.reduce((n, s) => n + (arena.clusters.array as Float32Array)[s * 12 + 11]!, 0)
    let last = Infinity
    for (const distance of [5, 20, 60, 150, 400, 2000]) {
      for (const [dx, dz] of [
        [1, 0],
        [0.6, 0.8],
        [-0.3, -0.95],
      ] as const) {
        const eye: [number, number, number] = [2064 + dx * distance, y0 + 30, 2064 + dz * distance]
        const slots = selectClusters(arena, view(eye))
        expect(openEdges(arena, slots)).toEqual(rim)
      }
      const drawn = triangles(selectClusters(arena, view([2064 + distance, y0 + 30, 2064])))
      expect(drawn).toBeLessThanOrEqual(last)
      last = drawn
    }
    expect(last).toBeLessThan(dag.sourceTriangles / 4)
  })
})
