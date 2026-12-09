// Stand-in for the multiplayer world until it lands: a small block island
// drawn as one InstancedMesh, turning slowly. Needs WebGPU; without it the
// <Errored> fallback says so.
import { Errored } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { useFrame } from "solid-tiga"
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
} from "three"

const SIZE = 40
const colors = {
  grass: new Color("#5fd38d"),
  dirt: new Color("#c08a5a"),
  stone: new Color("#7d8596"),
  water: new Color("#4f7fd9"),
}

function height(x, z) {
  const d = Math.hypot(x - SIZE / 2, z - SIZE / 2) / (SIZE / 2)
  const wave = Math.sin(x * 0.35) * 1.6 + Math.cos(z * 0.3) * 1.4 + Math.sin((x + z) * 0.15) * 2
  return Math.max(0, Math.round((1 - d) * 7 + wave))
}

function island() {
  const cells = []
  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const h = height(x, z)
      if (h === 0) {
        cells.push([x, 0, z, colors.water])
        continue
      }
      for (let y = Math.max(1, h - 2); y <= h; y++) {
        cells.push([x, y, z, y === h ? colors.grass : y > h - 2 ? colors.dirt : colors.stone])
      }
    }
  }
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial(), cells.length)
  const at = new Object3D()
  cells.forEach(([x, y, z, color], i) => {
    at.position.set(x - SIZE / 2, y, z - SIZE / 2)
    at.updateMatrix()
    mesh.setMatrixAt(i, at.matrix)
    mesh.setColorAt(i, color)
  })
  return mesh
}

function Island() {
  const mesh = island()
  let group
  useFrame(({ delta }) => {
    if (group) group.object.rotation.y += delta * 0.08
  })
  return (
    <group ref={(node) => (group = node)}>
      <primitive object={mesh} />
    </group>
  )
}

const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500)
camera.position.set(34, 30, 34)
camera.lookAt(0, 2, 0)

export function WorldPreview() {
  return (
    <div class="world-view block">
      <Errored
        fallback={(error) => (
          <div class="no-gpu">
            <b>This world needs WebGPU.</b>
            <span>{String(error()?.message ?? error())}</span>
          </div>
        )}
      >
        <Canvas camera={camera} background="#14161c" aria-label="Block world preview">
          <ambientLight intensity={0.7} />
          <directionalLight position={[20, 40, 10]} intensity={1.6} />
          <Island />
        </Canvas>
      </Errored>
      <p class="soon">Multiplayer, streaming and the benchmark panel land here next.</p>
    </div>
  )
}
