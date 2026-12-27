import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"

export default function App() {
  const [over, setOver] = createSignal(false)
  const [warm, setWarm] = createSignal(false)

  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <mesh
        rotation={[0.4, 0.6, 0]}
        scale={over() ? 1.15 : 1}
        onPointerOver={() => setOver(true)}
        onPointerOut={() => setOver(false)}
        onClick={() => setWarm(!warm())}
      >
        <boxGeometry args={[2, 2, 2]} />
        <meshBasicMaterial color={warm() ? "#c98d5a" : "#0d4f7c"} />
      </mesh>
    </Canvas>
  )
}
