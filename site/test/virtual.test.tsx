// The virtualized path on Dawn: the cull shader keeps the clusters its CPU
// twin keeps, Hi-Z hides clusters behind hills, and the resolved picture
// matches the greedy meshes of the same chunks either way.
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
const SIDE = 4
const X0 = 2048 - (SIDE / 2) * CHUNK
const BASE = Math.floor(height(2048, 2048) / CHUNK) * CHUNK - CHUNK

type Rgba = [number, number, number, number]

/** The camera: low over one corner, looking along +z across the hills. */
const EYE: [number, number, number] = [X0 + 40, height(X0 + 40, X0 + 2) + 3, X0 + 2]

function add(
  arena: ClusterArena,
  greedy: Group,
  material: ReturnType<typeof blockMaterial>,
  origin: [number, number, number],
  v: Uint8Array,
): void {
  arena.insert(origin.join(","), origin, buildDag(buildSource(v)))
  const built = meshChunk(v)
  if (built.triangles === 0) return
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

function world(): { arena: ClusterArena; greedy: Group } {
  const arena = new ClusterArena({ vertices: 1 << 19, indices: 1 << 22, clusters: 1 << 15 })
  const greedy = new Group()
  const material = blockMaterial()
  for (let cx = 0; cx < SIDE; cx++)
    for (let cz = 0; cz < SIDE; cz++)
      for (let cy = 0; cy < 3; cy++) {
        const origin: [number, number, number] = [
          X0 + cx * CHUNK,
          BASE + cy * CHUNK,
          X0 + cz * CHUNK,
        ]
        const v = new Uint8Array(PAD * PAD * PAD)
        for (let z = -1; z <= CHUNK; z++)
          for (let y = -1; y <= CHUNK; y++)
            for (let x = -1; x <= CHUNK; x++)
              v[padIndex(x, y, z)] = generated(origin[1] + y, height(origin[0] + x, origin[2] + z))
        add(arena, greedy, material, origin, v)
      }
  // A stone wall 6 blocks ahead, filling the view: the hills behind it are hidden.
  const wall = new Uint8Array(PAD * PAD * PAD)
  for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) wall[padIndex(x, y, 0)] = 3
  add(arena, greedy, material, [EYE[0] - 16, EYE[1] - 16, EYE[2] + 6], wall)
  return { arena, greedy }
}

function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 1, 0.1, 500)
  c.position.set(...EYE)
  c.lookAt(EYE[0], EYE[1] - 2, EYE[2] + 40)
  c.updateMatrixWorld()
  return c
}

async function draw(object: Group | Mesh, virtual?: VirtualGeometry) {
  const cam = camera()
  const t = await renderTest(() => <primitive object={object} />, {
    width: SIZE,
    height: SIZE,
    camera: cam,
  })
  // Three frames: the first finds what is visible, the next ones draw it in
  // phase A and keep testing the rest.
  for (let frame = 0; frame < 3; frame++) {
    virtual?.update(t.renderer, cam, SIZE, SIZE)
    await t.render()
  }
  const out: Rgba[] = []
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) out.push(t.pixel((x + 0.5) / SIZE, (y + 0.5) / SIZE))
  const stats = virtual ? await virtual.stats(t.renderer) : undefined
  await t.dispose()
  return { out, stats }
}

function compare(a: Rgba[], b: Rgba[]): { coverage: number; meanDiff: number } {
  let both = 0
  let covered = 0
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    const inA = a[i]![0] + a[i]![1] + a[i]![2] > 0
    const inB = b[i]![0] + b[i]![1] + b[i]![2] > 0
    if (inB) covered++
    if (inA && inB) {
      both++
      diff +=
        (Math.abs(a[i]![0] - b[i]![0]) +
          Math.abs(a[i]![1] - b[i]![1]) +
          Math.abs(a[i]![2] - b[i]![2])) /
        3
    }
  }
  return { coverage: both / covered, meanDiff: diff / both }
}

beforeAll(() => dagReady())

describe("virtualized geometry", { timeout: 300_000 }, () => {
  it("culls like the CPU, hides clusters behind hills, and draws what the greedy mesher draws", async () => {
    const { arena, greedy } = world()
    const reference = (await draw(greedy)).out

    const cam = camera()
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    )
    const selected = selectClusters(arena, {
      eye: [cam.position.x, cam.position.y, cam.position.z],
      planes: frustum.planes.map((p) => [p.normal.x, p.normal.y, p.normal.z, p.constant] as const),
      pixelScale: SIZE / (2 * Math.tan((60 * Math.PI) / 360)),
      threshold: 1,
    })
    const expected = selected.length
    const data = arena.clusters.array as Float32Array
    const expectedTriangles = selected.reduce((n, slot) => n + data[slot * 12 + 11]!, 0)

    const plain = new VirtualGeometry(arena)
    plain.occlusion = false
    const off = await draw(plain.mesh, plain)
    plain.dispose()
    expect(off.stats!.drawnB).toBe(0)
    expect(Math.abs(off.stats!.drawnA - expected)).toBeLessThanOrEqual(Math.ceil(expected * 0.02))
    expect(Math.abs(off.stats!.triangles - expectedTriangles)).toBeLessThanOrEqual(
      Math.ceil(expectedTriangles * 0.02),
    )
    const offMatch = compare(off.out, reference)

    const culled = new VirtualGeometry(arena)
    const on = await draw(culled.mesh, culled)
    culled.dispose()
    const onMatch = compare(on.out, reference)
    const drawn = on.stats!.drawnA + on.stats!.drawnB

    expect({
      off: offMatch.coverage > 0.97 && offMatch.meanDiff < 20,
      on: onMatch.coverage > 0.97 && onMatch.meanDiff < 20,
      hidden: on.stats!.occluded > 0,
      fewer: drawn < expected / 2,
    }).toEqual({ off: true, on: true, hidden: true, fewer: true })
  })
})
