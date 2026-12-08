import { BoxGeometry, InstancedMesh, MeshBasicMaterial, Object3D } from "three"
import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { BoxGrid, gridPositions } from "../lib/scene.tsx"
import { CAPACITY_MS, statsExtra } from "../lib/stats.ts"
import { measureAdvance } from "../lib/time.ts"

const COUNTS = [1_000, 5_000, 10_000, 25_000, 50_000]
const SIZE = 256

function buildInstanced(n: number): InstancedMesh {
  const geometry = new BoxGeometry(1, 1, 1)
  const material = new MeshBasicMaterial({ color: "#56ccf2" })
  const mesh = new InstancedMesh(geometry, material, n)
  const dummy = new Object3D()
  for (const [i, position] of gridPositions(n).entries()) {
    dummy.position.set(...position)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  return mesh
}

function geometryDispose(mesh: InstancedMesh): void {
  mesh.geometry.dispose()
  const mat = mesh.material
  if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
  else mat.dispose()
}

describe("instancing bench (extreme protocol)", () => {
  beforeAll(() => resetCsv("instancing.csv"))
  let stopIndividual = false
  let stopInstanced = false
  for (const n of COUNTS) {
    it(`${n} individual meshes`, async () => {
      if (stopIndividual) return
      const t = await renderTest(() => <BoxGrid n={n} />, {
        width: SIZE,
        height: SIZE,
      })
      const stats = measureAdvance(t)
      const mem = t.gpu()
      appendCsv("instancing.csv", {
        name: "individual-meshes",
        N: n,
        frames: stats.n,
        msTotal: stats.msTotal,
        msPerFrame: stats.p50,
        geometries: mem.geometries,
        textures: mem.textures,
        adapter: "dawn",
        extra: statsExtra(stats),
      })
      expect(stats.p50).toBeGreaterThan(0)
      if (stats.p50 > CAPACITY_MS) stopIndividual = true
      await t.dispose()
    }, 600_000)

    it(`${n} InstancedMesh via primitive`, async () => {
      if (stopInstanced) return
      const mesh = buildInstanced(n)
      const t = await renderTest(() => <primitive object={mesh} />, {
        width: SIZE,
        height: SIZE,
      })
      const stats = measureAdvance(t)
      const mem = t.gpu()
      appendCsv("instancing.csv", {
        name: "instanced-mesh",
        N: n,
        frames: stats.n,
        msTotal: stats.msTotal,
        msPerFrame: stats.p50,
        geometries: mem.geometries,
        textures: mem.textures,
        adapter: "dawn",
        extra: statsExtra(stats),
      })
      expect(stats.p50).toBeGreaterThan(0)
      if (stats.p50 > CAPACITY_MS) stopInstanced = true
      await t.dispose()
      mesh.dispose()
      geometryDispose(mesh)
    }, 600_000)
  }
})
