import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Cabin, Lantern, Night, Snow } from "../../scenes/cabin.jsx"

export default function App() {
  const [warm, setWarm] = createSignal(true)

  return (
    <Canvas
      fallback="webgl2"
      background="#0f2a4d"
      camera={{ position: [0, 0.6, 8], fov: 40 }}
    >
      <Night>
        <Cabin lit={warm()} />
        <Lantern lit={warm()} onPush={() => setWarm(!warm())} />
        <Snow />
      </Night>
    </Canvas>
  )
}
