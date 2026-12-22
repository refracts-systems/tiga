/**
 * One picture, three ways, on one Dawn device: WebGPU by hand, plain three.js,
 * and Tiga. Native to three is what three's scene graph and materials cost;
 * three to Tiga is what Tiga costs.
 *
 * Two times per frame: `cpu`, until the frame is submitted, and `done`, until
 * the GPU finished it. Each frame waits for the GPU, so no queue builds up.
 * The three take turns in rounds, starting with another one each round.
 */
import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { ROUNDS, runCase, WARMUP } from "./run.ts"
import { cameraFor, CASES, HEIGHT, TigaGrid, WIDTH } from "./scene.tsx"

const FILE = "native.csv"

const num = (value: number): string => value.toFixed(3)

describe("native WebGPU, three and Tiga", () => {
  beforeAll(() => resetCsv(FILE))

  for (const { n, instanced } of CASES) {
    it(`${n} ${instanced ? "instances" : "meshes"}`, async () => {
      const camera = cameraFor(n)
      const t = await renderTest(() => <TigaGrid n={n} instanced={instanced} />, {
        width: WIDTH,
        height: HEIGHT,
        camera,
      })
      // One frame first: renderTest sets its render target on its first draw.
      t.advance(1)
      const results = await runCase({
        n,
        instanced,
        camera,
        renderer: t.renderer,
        tigaFrame: () => void t.advance(1),
      })
      expect(results).toHaveLength(3)
      for (const { name, cpu, done } of results) {
        appendCsv(FILE, {
          name: `${name}${instanced ? "-instanced" : ""}`,
          N: n,
          frames: cpu.n,
          msTotal: done.msTotal,
          msPerFrame: cpu.p50,
          geometries: t.gpu().geometries,
          textures: t.gpu().textures,
          adapter: "dawn",
          extra: `rounds=${ROUNDS};warmup=${WARMUP};cpu_p50=${num(cpu.p50)};cpu_p95=${num(cpu.p95)};done_p50=${num(done.p50)};done_p95=${num(done.p95)}`,
        })
      }
      await t.dispose()
    }, 600_000)
  }
})
