// The virtualized path on Dawn: the cull shader keeps the same clusters as its
// CPU twin, and the picture matches the greedy meshes of the same chunks.
import { renderTest } from "@solid-tiga/test"
import {
  BufferAttribute,
  BufferGeometry,
  Frustum,
  Group,
  Matrix4,
  Mesh,
  PerspectiveCamera,
} from "three"
import { beforeAll, describe, expect, it } from "vitest"
import { CHUNK } from "../worker/protocol.ts"
import { ClusterArena, selectClusters } from "../src/world/arena.ts"
import { buildDag, dagReady } from "../src/world/dag.ts"
import { meshChunk, PAD, padIndex } from "../src/world/mesher.ts"
import { buildSource } from "../src/world/source.ts"
import { generated, height } from "../src/world/terrain.ts"
import { blockMaterial } from "../src/world/textures.ts"
import { VirtualGeometry } from "../src/world/virtual.ts"

const SIZE = 96
const BASE = Math.floor(height(2048, 2048) / CHUNK) * CHUNK - CHUNK

/** The 2 × 2 × 3 chunks around (2048, 2048): volume and world origin. */
function chunks(): { volume: Uint8Array; origin: [number, number, number] }[] {
  const out: { volume: Uint8Array; origin: [number, number, number] }[] = []
  for (const cx of [0, 1])
    for (const cz of [0, 1])
      for (const cy of [0, 1, 2]) {
        const origin: [number, number, number] = [
          2016 + cx * CHUNK,
          BASE + cy * CHUNK,
          2016 + cz * CHUNK,
        ]
        const v = new Uint8Array(PAD * PAD * PAD)
        for (let z = -1; z <= CHUNK; z++)
          for (let y = -1; y <= CHUNK; y++)
            for (let x = -1; x <= CHUNK; x++)
              v[padIndex(x, y, z)] = generated(origin[1] + y, height(origin[0] + x, origin[2] + z))
        out.push({ volume: v, origin })
      }
  return out
}

function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 1, 0.1, 500)
  c.position.set(2048 - 40, height(2048, 2048) + 30, 2048 - 40)
  c.lookAt(2048, height(2048, 2048) - 4, 2048)
  c.updateMatrixWorld()
  return c
}

async function pixels(
  object: Group | Mesh,
  before?: (t: Awaited<ReturnType<typeof renderTest>>) => void,
) {
  const t = await renderTest(() => <primitive object={object} />, {
    width: SIZE,
    height: SIZE,
    camera: camera(),
  })
  before?.(t)
  await t.render()
  const out: [number, number, number, number][] = []
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) out.push(t.pixel((x + 0.5) / SIZE, (y + 0.5) / SIZE))
  return { t, out }
}

beforeAll(() => dagReady())

describe("virtualized geometry", { timeout: 120_000 }, () => {
  it("culls like the CPU and draws what the greedy mesher draws", async () => {
    const arena = new ClusterArena({ vertices: 1 << 17, indices: 1 << 20, clusters: 1 << 13 })
    const greedy = new Group()
    const material = blockMaterial()
    for (const { volume, origin } of chunks()) {
      arena.insert(origin.join(","), origin, buildDag(buildSource(volume)))
      const built = meshChunk(volume)
      if (built.triangles === 0) continue
      const geometry = new BufferGeometry()
      geometry.setAttribute("position", new BufferAttribute(built.positions, 3))
      geometry.setAttribute("color", new BufferAttribute(built.colors, 3))
      geometry.setAttribute("uv", new BufferAttribute(built.uvs, 2))
      geometry.setAttribute("tile", new BufferAttribute(built.tiles, 1))
      geometry.setIndex(new BufferAttribute(built.indices, 1))
      const mesh = new Mesh(geometry, material)
      mesh.position.set(...origin)
      greedy.add(mesh)
    }
    const virtual = new VirtualGeometry(arena)

    const v = await pixels(virtual.mesh, (t) => virtual.update(t.renderer, camera(), SIZE))
    const drawn = await virtual.drawnClusters(v.t.renderer)
    await v.t.dispose()
    const g = await pixels(greedy)
    await g.t.dispose()

    // The GPU kept the clusters the CPU twin keeps.
    const cam = camera()
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    )
    const expected = selectClusters(arena, {
      eye: [cam.position.x, cam.position.y, cam.position.z],
      planes: frustum.planes.map((p) => [p.normal.x, p.normal.y, p.normal.z, p.constant] as const),
      pixelScale: SIZE / (2 * Math.tan((60 * Math.PI) / 360)),
      threshold: 1,
    })
    expect(drawn).toBeGreaterThan(0)
    expect(Math.abs(drawn - expected.length)).toBeLessThanOrEqual(Math.ceil(expected.length * 0.02))

    // Same picture: nearly every pixel covered by both, colors close on average.
    let both = 0
    let diff = 0
    let covered = 0
    for (let i = 0; i < v.out.length; i++) {
      const a = v.out[i]!
      const b = g.out[i]!
      const inA = a[0] + a[1] + a[2] > 0
      const inB = b[0] + b[1] + b[2] > 0
      if (inB) covered++
      if (inA && inB) {
        both++
        diff += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3
      }
    }
    expect({ coverage: both / covered > 0.97, meanDiff: diff / both < 20 }).toEqual({
      coverage: true,
      meanDiff: true,
    })
    virtual.dispose()
  })
})
