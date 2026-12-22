/**
 * Where a static frame's time goes, on one renderer and with the browser
 * compare's camera (fov 50 at z = 80, 16:9), which sees most of the boxes: Tiga's
 * whole frame (advance: phases, flushes, draw), three's render() of the scene
 * Tiga built, and three's render() of the same grid built without Tiga.
 */
import { For } from "solid-js"
import { AmbientLight, BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { gridPositions } from "../lib/scene.tsx"
import {
  SAMPLE_FRAMES,
  statsExtra,
  summarize,
  WARMUP_FRAMES,
  type FrameStats,
} from "../lib/stats.ts"
import { measureAdvance } from "../lib/time.ts"

const COUNTS = [5_000, 10_000]
const WIDTH = 512
const HEIGHT = 288

function browserCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 1000)
  camera.position.z = 80
  return camera
}

function StaticGrid(props: { n: number }) {
  return (
    <>
      <ambientLight intensity={0.5} />
      <For each={gridPositions(props.n)}>
        {(position) => (
          <mesh position={position}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#56ccf2" />
          </mesh>
        )}
      </For>
    </>
  )
}

/** The same grid as plain three: one geometry and one material per mesh, as in JSX. */
function rawGrid(n: number): Scene {
  const scene = new Scene()
  scene.add(new AmbientLight(0xffffff, 0.5))
  for (const position of gridPositions(n)) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: "#56ccf2" }))
    mesh.position.set(...position)
    scene.add(mesh)
  }
  return scene
}

function measure(run: () => void): FrameStats {
  for (let i = 0; i < WARMUP_FRAMES; i++) run()
  const times: number[] = []
  for (let i = 0; i < SAMPLE_FRAMES; i++) {
    const start = process.hrtime.bigint()
    run()
    times.push(Number(process.hrtime.bigint() - start) / 1e6)
  }
  return summarize(times)
}

describe("frame split, browser camera", () => {
  beforeAll(() => resetCsv("split.csv"))

  for (const n of COUNTS) {
    it(`${n} static meshes, all in view`, async () => {
      const camera = browserCamera()
      const t = await renderTest(() => <StaticGrid n={n} />, {
        width: WIDTH,
        height: HEIGHT,
        camera,
      })
      // One frame first: renderTest configures the canvas on its first draw.
      t.advance(1)
      const raw = rawGrid(n)
      // Raw first and last, so warm-up order does not favour either scene.
      const rows: Array<[string, FrameStats, number]> = []
      const row = (name: string, stats: FrameStats): void => {
        rows.push([name, stats, t.gpu().geometries])
      }
      row(
        "three-render-raw-scene",
        measure(() => t.renderer.render(raw, camera)),
      )
      row("tiga-advance", measureAdvance(t))
      row(
        "three-render-tiga-scene",
        measure(() => t.renderer.render(t.scene, camera)),
      )
      row(
        "three-render-raw-scene-again",
        measure(() => t.renderer.render(raw, camera)),
      )
      for (const [name, stats, geometries] of rows) {
        appendCsv("split.csv", {
          name,
          N: n,
          frames: stats.n,
          msTotal: stats.msTotal,
          msPerFrame: stats.p50,
          geometries,
          textures: t.gpu().textures,
          adapter: "dawn",
          extra: statsExtra(stats),
        })
        expect(stats.p50).toBeGreaterThan(0)
      }
      await t.dispose()
    }, 600_000)
  }
})
