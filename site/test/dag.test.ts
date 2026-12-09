// The source mesh and the cluster DAG built from it. The crack check needs no
// rendering: simplification only removes vertices from the source's index
// space, so two clusters meet cleanly exactly when they use the same edges.
import { beforeAll, describe, expect, it } from "vitest"
import { CHUNK } from "../worker/protocol.ts"
import { buildDag, cut, dagReady, type ClusterDag, type DagCluster } from "../src/world/dag.ts"
import { PAD, padIndex } from "../src/world/mesher.ts"
import { packDag, unpackDag } from "../src/world/packed.ts"
import { buildSource } from "../src/world/source.ts"
import { generated, height } from "../src/world/terrain.ts"

function volume(fill: (x: number, y: number, z: number) => number): Uint8Array {
  const v = new Uint8Array(PAD * PAD * PAD)
  for (let z = -1; z <= CHUNK; z++)
    for (let y = -1; y <= CHUNK; y++)
      for (let x = -1; x <= CHUNK; x++) v[padIndex(x, y, z)] = fill(x, y, z)
  return v
}

/** A chunk of the real terrain, placed so its surface runs through the middle. */
function hills(ox: number, oz: number): Uint8Array {
  const y0 = height(ox + 16, oz + 16) - 16
  return volume((x, y, z) => generated(y0 + y, height(ox + x, oz + z)))
}

const flat = (): Uint8Array => volume((_x, y) => (y < 12 ? 3 : 0))

/** Edges (as sorted vertex pairs) used by exactly one triangle: the open rim of a surface. */
function openEdges(triangleLists: readonly Uint32Array[]): Set<string> {
  const count = new Map<string, number>()
  for (const indices of triangleLists) {
    for (let t = 0; t < indices.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = indices[t + e]!
        const b = indices[t + ((e + 1) % 3)]!
        const key = a < b ? `${a},${b}` : `${b},${a}`
        count.set(key, (count.get(key) ?? 0) + 1)
      }
    }
  }
  return new Set([...count].filter(([, n]) => n === 1).map(([key]) => key))
}

const thresholds = (dag: ClusterDag): number[] => {
  const errors = [...new Set(dag.clusters.map((c) => c.error))].toSorted((a, b) => a - b)
  return [...errors, ...errors.map((e) => e + 0.01), Math.max(...errors) * 10 + 1]
}

const inside = (outer: DagCluster["sphere"], inner: DagCluster["sphere"]): boolean =>
  Math.hypot(outer[0] - inner[0], outer[1] - inner[1], outer[2] - inner[2]) + inner[3] <=
  outer[3] + 1e-4

beforeAll(() => dagReady())

describe("source mesh", () => {
  it("welds one block into 8 vertices and 12 outward triangles", () => {
    const source = buildSource(volume((x, y, z) => (x === 3 && y === 4 && z === 5 ? 3 : 0)))
    expect(source.positions.length / 3).toBe(8)
    expect(source.indices.length / 3).toBe(12)
    // Every face's normal points away from the block's centre.
    const p = source.positions
    let outward = 0
    for (let t = 0; t < source.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => source.indices[t + k]! * 3)
      const e1 = [p[b!]! - p[a!]!, p[b! + 1]! - p[a! + 1]!, p[b! + 2]! - p[a! + 2]!]
      const e2 = [p[c!]! - p[a!]!, p[c! + 1]! - p[a! + 1]!, p[c! + 2]! - p[a! + 2]!]
      const n = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ]
      const mid = [
        (p[a!]! + p[b!]! + p[c!]!) / 3 - 3.5,
        (p[a! + 1]! + p[b! + 1]! + p[c! + 1]!) / 3 - 4.5,
        (p[a! + 2]! + p[b! + 2]! + p[c! + 2]!) / 3 - 5.5,
      ]
      if (n[0]! * mid[0]! + n[1]! * mid[1]! + n[2]! * mid[2]! > 0) outward++
    }
    expect(outward).toBe(12)
    // Block id in the low byte; an open block's corners are all fully lit (3).
    expect(source.triangleData.every((d) => (d & 0xff) === 3 && d >> 8 === 0b111111)).toBe(true)
  })
})

describe("cluster DAG", { timeout: 60_000 }, () => {
  for (const [name, make] of [
    ["hilly", () => hills(2048, 2048)],
    ["flat", flat],
  ] as const) {
    it(`builds a crack-free, monotone DAG for a ${name} chunk`, () => {
      const source = buildSource(make())
      const dag = buildDag(source)
      const levels = Math.max(...dag.clusters.map((c) => c.level))
      expect(levels).toBeGreaterThanOrEqual(2)

      for (const c of dag.clusters) {
        expect(c.indices.length / 3).toBeLessThanOrEqual(124)
        expect(c.parentError).toBeGreaterThanOrEqual(c.error)
        expect(c.parentError === Infinity || inside(c.parentSphere, c.sphere)).toBe(true)
      }

      const rim = openEdges([source.indices])
      const fullTriangles = source.indices.length / 3
      let coarsest = fullTriangles
      for (const threshold of thresholds(dag)) {
        const drawn = cut(dag, threshold)
        expect(openEdges(drawn.map((c) => c.indices))).toEqual(rim)
        coarsest = Math.min(
          coarsest,
          drawn.reduce((n, c) => n + c.indices.length / 3, 0),
        )
      }
      // At threshold 0 the full detail shows; the coarsest cut is much smaller.
      expect(cut(dag, -1)).toHaveLength(0)
      expect(coarsest).toBeLessThan(fullTriangles / 2)
    })
  }

  it("keeps per-triangle data on level 0 only", () => {
    const dag = buildDag(buildSource(hills(1000, 3000)))
    for (const c of dag.clusters) expect(c.triangleData === undefined).toBe(c.level > 0)
  })
})

describe("packed DAG", () => {
  it("round-trips through the flat transfer form", async () => {
    await dagReady()
    const dag = buildDag(buildSource(hills(300, 700)))
    const back = unpackDag(packDag(dag))
    expect(
      back.clusters.map((c) => [
        c.level,
        c.error,
        c.parentError,
        c.indices.length,
        c.triangleData?.length,
      ]),
    ).toEqual(
      dag.clusters.map((c) => [
        c.level,
        Math.fround(c.error),
        Math.fround(c.parentError),
        c.indices.length,
        c.triangleData?.length,
      ]),
    )
    expect([...back.clusters[0]!.indices]).toEqual([...dag.clusters[0]!.indices])
  })
})
