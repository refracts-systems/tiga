import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { IcosahedronGeometry, MeshPhysicalMaterial } from "three"
import { Day } from "../../scenes/day.jsx"

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <Day />
      <mesh rotation={[0.3, 0.5, 0]}>
        <T is={IcosahedronGeometry} args={[1.6, 1]} />
        <T
          is={MeshPhysicalMaterial}
          color="#2387bc"
          clearcoat={1}
          roughness={0.35}
          flatShading
        />
      </mesh>
    </Canvas>
  )
}
