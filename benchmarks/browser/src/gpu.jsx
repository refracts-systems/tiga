import { For, onSettled } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"
import { useFrame } from "solid-tiga"

const N = 1500
const side = Math.ceil(Math.sqrt(N))
const positions = Array.from({ length: N }, (_, i) => {
  const x = (i % side) * 1.2 - ((side - 1) * 1.2) / 2
  const y = Math.floor(i / side) * 1.2 - ((side - 1) * 1.2) / 2
  return [x, y, 0]
})

function Hud() {
  let frames = 0
  let started = 0
  useFrame(() => {
    if (frames === 0) started = performance.now()
    frames++
    if (frames === 120) {
      const ms = (performance.now() - started) / 120
      const line = [
        `ua: ${navigator.userAgent}`,
        `N=${N}  ${ms.toFixed(2)} ms/frame`,
        `record adapter (chrome://gpu) + this ms/frame in results/SUMMARY.md`,
      ].join("\n")
      document.getElementById("hud").textContent = line
    }
  })
  return null
}

onSettled(() => {
  document.getElementById("hud").textContent = "WebGPU grid — measuring 120 frames…"
})

render(
  () => (
    <Canvas style={{ width: "100%", height: "100%" }} camera={{ position: [0, 0, 35], fov: 50 }}>
      <ambientLight intensity={0.9} />
      <Hud />
      <For each={positions}>
        {(position) => (
          <mesh position={position}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#f2c94c" />
          </mesh>
        )}
      </For>
    </Canvas>
  ),
  document.getElementById("app"),
)
