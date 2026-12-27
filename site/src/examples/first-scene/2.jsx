import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { CylinderGeometry } from "three"

export default function App() {
  return (
    <Canvas
      fallback="webgl2"
      background="#dcebf5"
      camera={{ position: [0, 0.6, 8], fov: 40 }}
    >
      <group position={[-0.3, -0.7, 0]} rotation={[0, -0.45, 0]}>
        <Cabin />
      </group>
    </Canvas>
  )
}

function Cabin() {
  return (
    <>
      <mesh position={[0, 0.75, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <T is={CylinderGeometry} args={[1.5, 1.5, 2.4, 3]} />
        <meshBasicMaterial color="#0d4f7c" />
      </mesh>
      <Slab position={[0.74, 1.17, 0]} lean={30} length={2.9} />
      <Slab position={[-0.74, 1.17, 0]} lean={-30} length={2.9} />
      <Slab position={[-2, 0.56, 0.4]} lean={-30} length={1.4} />
      <mesh position={[0, 0.62, 1.2]}>
        <boxGeometry args={[0.6, 0.9, 0.06]} />
        <meshBasicMaterial color="#0a2744" />
      </mesh>
    </>
  )
}

function Slab(props) {
  return (
    <mesh
      position={props.position}
      rotation={[0, 0, (props.lean * Math.PI) / 180]}
    >
      <boxGeometry args={[0.16, props.length, props.length]} />
      <meshBasicMaterial color="#74bfe8" />
    </mesh>
  )
}
