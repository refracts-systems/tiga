import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { GridHelper } from "three"
import { Orbit } from "../../scenes/orbit.jsx"
import { Cabin, Lantern, Night } from "../../scenes/cabin.jsx"

export default function App() {
  const [lit, setLit] = createSignal(true)

  return (
    <Canvas
      fallback="webgl2"
      background="#0f2a4d"
      camera={{ position: [0, 0.6, 8], fov: 40 }}
    >
      <Orbit />
      <Night>
        <T
          is={GridHelper}
          args={[20, 20, "#2387bc", "#9fc3da"]}
          position={[0, 0.01, 0]}
        />
        <Cabin lit={lit()} />
        <Lantern lit={lit()} onPush={() => setLit(!lit())} />
      </Night>
    </Canvas>
  )
}
