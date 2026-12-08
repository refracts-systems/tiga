/**
 * Isolate where scale cost goes: frame loop+draw, prop apply (signal→three),
 * and raycast/clicks. Same warm-up / sample protocol as the extreme benches.
 */
import { createSignal, flush, For } from "solid-js"
import { beforeAll, describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { clearChangeBatch } from "solid-tiga"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { gridPositions } from "../lib/scene.tsx"
import { SAMPLE_FRAMES, statsExtra, summarize, WARMUP_FRAMES } from "../lib/stats.ts"
import { measureAdvance, timeSync } from "../lib/time.ts"

const COUNTS = [1_000, 5_000, 10_000]
const SIZE = 256
const CLICKS = 2000
const PROP_SAMPLES = SAMPLE_FRAMES

function EmptyScene() {
  return <ambientLight intensity={0.5} />
}

function StaticGrid(props: { n: number }) {
  const cells = () => gridPositions(props.n)
  return (
    <>
      <ambientLight intensity={0.5} />
      <For each={cells()}>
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

function ReactiveGrid(props: { n: number; tick: () => number }) {
  const cells = () => gridPositions(props.n)
  return (
    <>
      <ambientLight intensity={0.5} />
      <For each={cells()}>
        {(position) => (
          <mesh position={[position[0] + props.tick(), position[1], position[2]]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#56ccf2" />
          </mesh>
        )}
      </For>
    </>
  )
}

function InteractiveGrid(props: { n: number; onHit: () => void }) {
  const cells = () => gridPositions(props.n)
  return (
    <>
      <ambientLight intensity={0.5} />
      <For each={cells()}>
        {(position) => (
          <mesh position={position} onClick={() => props.onHit()}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#56ccf2" />
          </mesh>
        )}
      </For>
    </>
  )
}

describe("profile breakdown", () => {
  beforeAll(() => resetCsv("profile.csv"))

  it("frame loop + draw, empty scene (baseline)", async () => {
    const t = await renderTest(() => <EmptyScene />, { width: SIZE, height: SIZE })
    const stats = measureAdvance(t)
    appendCsv("profile.csv", {
      name: "frame-empty",
      N: 0,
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
  }, 300_000)

  for (const n of COUNTS) {
    it(`frame loop + draw, ${n} static meshes`, async () => {
      const t = await renderTest(() => <StaticGrid n={n} />, { width: SIZE, height: SIZE })
      const stats = measureAdvance(t)
      appendCsv("profile.csv", {
        name: "frame-static",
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
    }, 300_000)

    it(`prop apply only, ${n} meshes (signal + flush, no advance)`, async () => {
      const [tick, setTick] = createSignal(0)
      const t = await renderTest(() => <ReactiveGrid n={n} tick={tick} />, {
        width: SIZE,
        height: SIZE,
      })
      // Mount + compile path out of the timed window.
      t.advance(WARMUP_FRAMES)
      flush()
      const samples: number[] = []
      for (let i = 0; i < PROP_SAMPLES; i++) {
        // Frame boundary: each sample measures N bindings → one onChange.
        clearChangeBatch()
        const start = process.hrtime.bigint()
        setTick((i + 1) * 0.001)
        flush()
        samples.push(Number(process.hrtime.bigint() - start) / 1e6)
      }
      const stats = summarize(samples)
      appendCsv("profile.csv", {
        name: "prop-apply",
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
    }, 300_000)

    it(`raycast/clicks only, ${n} interactive meshes`, async () => {
      let hits = 0
      const t = await renderTest(() => <InteractiveGrid n={n} onHit={() => hits++} />, {
        width: SIZE,
        height: SIZE,
      })
      t.advance(WARMUP_FRAMES)
      const clickMs = timeSync(() => {
        for (let i = 0; i < CLICKS; i++) t.click(0.5, 0.5)
      })
      const perClick = clickMs / CLICKS
      appendCsv("profile.csv", {
        name: "raycast-clicks",
        N: n,
        frames: CLICKS,
        msTotal: clickMs,
        msPerFrame: perClick,
        geometries: t.gpu().geometries,
        textures: t.gpu().textures,
        adapter: "dawn",
        extra: `clicks=${CLICKS};hits=${hits};ms_per_click=${perClick.toFixed(4)}`,
      })
      expect(clickMs).toBeGreaterThan(0)
      await t.dispose()
    }, 300_000)
  }
})
