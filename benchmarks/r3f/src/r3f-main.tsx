import { Canvas, useFrame } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import { createRoot } from "react-dom/client"
import { WebGPURenderer } from "three/webgpu"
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
  type BenchPayload,
} from "./grid.ts"

reportErrors()
const n = readN()
// ?backend=webgpu runs R3F on three's WebGPURenderer (R3F's async gl recipe),
// so Tiga and R3F can be compared on the same backend.
const webgpu = new URLSearchParams(location.search).get("backend") === "webgpu"
const stack = webgpu ? "R3F WebGPU" : "R3F WebGL"

function Runner() {
  const done = useRef(false)
  const sampler = useRef(
    makeFrameSampler((stats) => {
      if (done.current) return
      done.current = true
      const payload: BenchPayload = finishPayload(
        webgpu ? "r3f-compare-r3f-webgpu" : "r3f-compare-r3f",
        n,
        stats,
        webgpu ? "browser-webgpu" : "browser-webgl",
      )
      showHud(
        [
          `${stack} N=${n}`,
          `p50 ${stats.p50.toFixed(2)}  p95 ${stats.p95.toFixed(2)}  p99 ${stats.p99.toFixed(2)}`,
          `mean ${stats.mean.toFixed(2)}  max ${stats.max.toFixed(2)}  (ms/frame)`,
          `cpu p50 ${payload.cpuP50.toFixed(2)}  p95 ${payload.cpuP95.toFixed(2)}${payload.hidden ? "  HIDDEN: run again" : ""}`,
          `warmup ${WARMUP_FRAMES} + samples ${SAMPLE_FRAMES}`,
        ].join("\n"),
      )
      downloadJson(payload)
      ;(window as unknown as { tigaBenchResult?: BenchPayload }).tigaBenchResult = payload
    }),
  )
  useFrame(() => {
    sampler.current.tick()
  })
  return null
}

function Boxes() {
  const positions = useMemo(() => gridPositions(n), [])
  return (
    <>
      {positions.map((position, i) => (
        <mesh key={i} position={position}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#56ccf2" />
        </mesh>
      ))}
    </>
  )
}

showHud(`${stack} N=${n} — warm-up ${WARMUP_FRAMES}…`)

createRoot(document.getElementById("root")!).render(
  <Canvas
    style={{ width: "100%", height: "100%" }}
    dpr={1}
    flat
    gl={
      webgpu
        ? async (defaults) => {
            const renderer = new WebGPURenderer({
              canvas: defaults.canvas as HTMLCanvasElement,
              antialias: false,
              powerPreference: "high-performance",
            })
            await renderer.init()
            return renderer as never
          }
        : { antialias: false, powerPreference: "high-performance" }
    }
    camera={{ position: [0, 0, 80], fov: 50 }}
  >
    <ambientLight intensity={0.8} />
    <Runner />
    <Boxes />
  </Canvas>,
)
