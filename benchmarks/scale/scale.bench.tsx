import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { BoxGrid } from "../lib/scene.tsx"
import { CAPACITY_MS, statsExtra } from "../lib/stats.ts"
import { measureAdvance } from "../lib/time.ts"

/** Capacity ladder: stop one level past p50 > CAPACITY_MS. */
const COUNTS = [1_000, 5_000, 10_000, 25_000, 50_000]
const SIZE = 256

describe("scale bench (extreme protocol)", () => {
  beforeAll(() => resetCsv("scale.csv"))
  let stop = false
  for (const n of COUNTS) {
    it(`warm-up + 600 samples with ${n} meshes`, async () => {
      if (stop) return
      const t = await renderTest(() => <BoxGrid n={n} />, {
        width: SIZE,
        height: SIZE,
      })
      const stats = measureAdvance(t)
      const mem = t.gpu()
      appendCsv("scale.csv", {
        name: "scale-boxes",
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
      if (stats.p50 > CAPACITY_MS) stop = true
      await t.dispose()
    }, 600_000)
  }
})
