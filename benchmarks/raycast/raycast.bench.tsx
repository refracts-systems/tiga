import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { BoxGrid } from "../lib/scene.tsx"
import { WARMUP_FRAMES, statsExtra } from "../lib/stats.ts"
import { measureAdvance, timeSync } from "../lib/time.ts"

const CLICKS = 5000
const COUNTS = [1_000, 5_000, 10_000, 25_000]

describe("raycast bench (extreme)", () => {
  beforeAll(() => resetCsv("raycast.csv"))
  for (const n of COUNTS) {
    it(`${CLICKS} clicks over ${n} interactive meshes`, async () => {
      let hits = 0
      const t = await renderTest(() => <BoxGrid n={n} interactive onClick={() => hits++} />, {
        width: 256,
        height: 256,
      })
      const stats = measureAdvance(t, { warmup: WARMUP_FRAMES, samples: 60 })
      const clickMs = timeSync(() => {
        for (let i = 0; i < CLICKS; i++) t.click(0.5, 0.5)
      })
      const mem = t.gpu()
      appendCsv("raycast.csv", {
        name: "raycast-center-clicks",
        N: n,
        frames: stats.n,
        msTotal: clickMs,
        msPerFrame: stats.p50,
        geometries: mem.geometries,
        textures: mem.textures,
        adapter: "dawn",
        extra: `clicks=${CLICKS};hits=${hits};ms_per_${CLICKS}_clicks=${clickMs.toFixed(2)};${statsExtra(stats)}`,
      })
      expect(clickMs).toBeGreaterThan(0)
      await t.dispose()
    }, 600_000)
  }
})
