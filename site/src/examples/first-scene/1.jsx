import { Canvas } from "@solid-tiga/web"

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#dcebf5">
      <mesh rotation={[0.4, 0.6, 0]}>
        <boxGeometry args={[1.4, 1.4, 1.4]} />
        <meshBasicMaterial color="#0d4f7c" />
      </mesh>
    </Canvas>
  )
}
