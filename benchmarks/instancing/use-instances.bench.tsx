/**
 * useInstances (one binding → InstancedMesh) vs N individual meshes.
 */
import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { useInstances } from "solid-tiga"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { BoxGrid, gridPositions } from "../lib/scene.tsx"
import { statsExtra } from "../lib/stats.ts"
import { measureAdvance } from "../lib/time.ts"

const COUNTS = [1_000, 5_000, 10_000]
const SIZE = 256

function UseInstancesGrid(props: { n: number }) {
  const items = () =>
    gridPositions(props.n).map((position) => ({
      position,
    }))
  const mesh = useInstances(items, { limit: props.n })
  return <primitive object={mesh} />
}

describe("useInstances vs individual meshes", () => {
  beforeAll(() => {
    // Append to instancing.csv without wiping the InstancedMesh primitive rows.
    // Use a dedicated file for the API comparison.
    resetCsv("use-instances.csv")
  })

  for (const n of COUNTS) {
    it(
      `${n} individual meshes`,
      async () => {
        const t = await renderTest(() => <BoxGrid n={n} />, {
          width: SIZE,
          height: SIZE,
        })
        const stats = measureAdvance(t)
        appendCsv("use-instances.csv", {
          name: "individual-meshes",
          N: n,
          frames: stats.n,
          msTotal: stats.msTotal,
          msPerFrame: stats.p50,
          geometries: t.gpu().geometries,
          textures: t.gpu().textures,
          adapter: "dawn",
          extra: statsExtra(stats),
        })
        expect(stats.p50).toBeGreaterThan(0)
        await t.dispose()
      },
      300_000,
    )

    it(
      `${n} useInstances`,
      async () => {
        const t = await renderTest(() => <UseInstancesGrid n={n} />, {
          width: SIZE,
          height: SIZE,
        })
        const stats = measureAdvance(t)
        appendCsv("use-instances.csv", {
          name: "use-instances",
          N: n,
          frames: stats.n,
          msTotal: stats.msTotal,
          msPerFrame: stats.p50,
          geometries: t.gpu().geometries,
          textures: t.gpu().textures,
          adapter: "dawn",
          extra: statsExtra(stats),
        })
        expect(stats.p50).toBeGreaterThan(0)
        await t.dispose()
      },
      300_000,
    )
  }
})
