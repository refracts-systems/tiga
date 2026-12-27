import { Canvas } from "@solid-tiga/web"
import { Lake } from "../../scenes/field.jsx"

export default function App() {
  return (
    <Canvas
      fallback="webgl2"
      background="#16406b"
      camera={{ position: [0, 0, 20], fov: 40 }}
    >
      <ambientLight color="#9dc3e8" intensity={1.1} />
      <directionalLight
        color="#eaf4ff"
        position={[-6, 9, 4]}
        intensity={2.4}
      />
      <group position={[0, -0.6, 0]} rotation={[0.62, -0.5, 0]}>
        <Lake columns={72} rows={56} />
      </group>
    </Canvas>
  )
}
