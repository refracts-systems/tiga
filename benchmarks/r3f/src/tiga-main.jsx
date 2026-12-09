import { Errored, For, onSettled } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"
import { useFrame } from "solid-tiga"
import {
  SAMPLE_FRAMES,
  WARMUP_FRAMES,
  downloadJson,
  finishPayload,
  gridPositions,
  makeFrameSampler,
  readN,
  reportErrors,
  showHud,
} from "./grid.ts"

reportErrors()
const n = readN()
const positions = gridPositions(n)

function Runner() {
  let done = false
  const sampler = makeFrameSampler((stats) => {
    if (done) return
    done = true
    const payload = finishPayload(
      "r3f-compare-tiga",
      n,
      stats,
      navigator.gpu ? "browser-webgpu" : "unknown",
    )
    showHud(
      [
        `Tiga N=${n}`,
        `p50 ${stats.p50.toFixed(2)}  p95 ${stats.p95.toFixed(2)}  p99 ${stats.p99.toFixed(2)}`,
        `mean ${stats.mean.toFixed(2)}  max ${stats.max.toFixed(2)}  (ms/frame)`,
        `cpu p50 ${payload.cpuP50.toFixed(2)}  p95 ${payload.cpuP95.toFixed(2)}${payload.hidden ? "  HIDDEN: run again" : ""}`,
        `warmup ${WARMUP_FRAMES} + samples ${SAMPLE_FRAMES}`,
      ].join("\n"),
    )
    downloadJson(payload)
    window.tigaBenchResult = payload
  })
  useFrame(() => {
    sampler.tick()
  })
  return null
}

function Scene() {
  return (
    <>
      <ambientLight intensity={0.8} />
      <Runner />
      <For each={positions}>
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

onSettled(() => {
  showHud(`Tiga N=${n} — warm-up ${WARMUP_FRAMES}…`)
})

// <Canvas> throws TIGA_E009, E010 and E015 to the nearest <Errored>.
const failed = (error) => {
  const e = error()
  showHud(`ERROR ${e?.code ?? ""} ${e?.message ?? String(e)}`)
  return null
}

render(
  () => (
    <Errored fallback={failed}>
      <Canvas
        style={{ width: "100%", height: "100%" }}
        dpr={1}
        flat
        gl={{ antialias: false }}
        powerPreference="high-performance"
        camera={{ position: [0, 0, 80], fov: 50 }}
      >
        <Scene />
      </Canvas>
    </Errored>
  ),
  document.getElementById("app"),
)
