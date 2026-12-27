import { Canvas } from "@solid-tiga/web"

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <ambientLight intensity={1.5} />
      <directionalLight position={[-3, 6, 5]} intensity={2} />
      <group rotation-y={0.6}>
        <mesh position-x={-1.1}>
          <boxGeometry args={[1.6, 1.6, 1.6]} />
          <meshStandardMaterial color="#2387bc" />
        </mesh>
        <mesh position-x={1.1}>
          <sphereGeometry args={[0.9, 32, 16]} />
          <meshStandardMaterial color="#c98d5a" />
        </mesh>
      </group>
    </Canvas>
  )
}
