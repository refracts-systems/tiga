import { extend } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { TorusKnotGeometry } from "three"
import { Day } from "../../scenes/day.jsx"

extend({ TorusKnotGeometry })

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <Day />
      <mesh rotation={[0.2, 0.4, 0]}>
        <torusKnotGeometry args={[1.1, 0.36, 128, 24]} />
        <meshStandardMaterial color="#2387bc" />
      </mesh>
    </Canvas>
  )
}
