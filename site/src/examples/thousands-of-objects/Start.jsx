import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { InstancedMesh, Object3D } from "three"
import { Day } from "../../scenes/day.jsx"

const side = 10

function place(mesh) {
  const spot = new Object3D()
  for (let i = 0; i < side * side; i++) {
    const x = i % side
    const z = Math.floor(i / side)
    spot.position.set(
      x - 4.5,
      Math.sin(x * 0.7 + z * 0.5) * 0.5,
      z - 4.5,
    )
    spot.updateMatrix()
    mesh.setMatrixAt(i, spot.matrix)
  }
}

export default function App() {
  return (
    <Canvas
      fallback="webgl2"
      background="#e3edf4"
      camera={{ position: [0, 0, 13], fov: 45 }}
    >
      <Day />
      <group rotation={[0.6, 0.6, 0]}>
        <T
          is={InstancedMesh}
          args={[undefined, undefined, side * side]}
          ref={(node) => place(node.object)}
        >
          <boxGeometry args={[0.8, 0.8, 0.8]} />
          <meshStandardMaterial color="#2387bc" />
        </T>
      </group>
    </Canvas>
  )
}
