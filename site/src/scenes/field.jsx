import { createSignal } from "solid-js"
import { T, useFrame, useThree } from "solid-tiga"
import { Color, InstancedMesh, Object3D } from "three"

const step = 0.42
const life = 4.5 // seconds a ring lives
const speed = 4.2

/**
 * A frozen lake of blocks. The pointer drops rings that run outwards. Every
 * block is one instance of one mesh, and only moves while a ring is alive.
 */
export function Lake(props) {
  const { columns, rows } = props
  const count = columns * rows
  const spot = new Object3D()
  const low = new Color("#1d6fa3")
  const high = new Color("#e6f5ff")
  const tint = new Color()
  const three = useThree()
  // One ring to begin with, so there is something to see.
  const rings = [{ x: -2, z: 1, age: 0 }]
  const [alive, setAlive] = createSignal(true)
  let mesh
  let last

  function heightAt(x, z) {
    // A frozen swell, so the lake has a shape when it rests.
    let y = Math.sin(x * 0.55 + z * 0.3) * 0.22 + Math.sin(z * 0.7 - x * 0.2) * 0.16 + 0.1
    for (const ring of rings) {
      const far = Math.hypot(x - ring.x, z - ring.z)
      const front = far - ring.age * speed
      const fade = (1 - ring.age / life) ** 2
      y += Math.cos(front * 2.4) * Math.exp(-front * front * 0.55) * fade
    }
    return y
  }
  function place() {
    for (let i = 0; i < count; i++) {
      const x = ((i % columns) - (columns - 1) / 2) * step
      const z = (Math.floor(i / columns) - (rows - 1) / 2) * step
      const y = heightAt(x, z)
      spot.position.set(x, y * 0.75, z)
      spot.updateMatrix()
      mesh.setMatrixAt(i, spot.matrix)
      mesh.setColorAt(i, tint.lerpColors(low, high, Math.min(1, Math.max(0, y * 1.3 + 0.12))))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  }
  useFrame(
    ({ delta }) => {
      for (const ring of rings) ring.age += delta
      while (rings[0]?.age >= life) rings.shift()
      place()
      if (rings.length === 0) setAlive(false)
    },
    { running: alive, name: "lake" },
  )
  function drop({ point, eventObject }) {
    const { x, z } = eventObject.worldToLocal(point.clone())
    // A new ring for each step of the pointer, twelve at most.
    if (last && Math.hypot(x - last.x, z - last.z) < 1.1) return
    last = { x, z }
    rings.push({ x, z, age: 0 })
    if (rings.length > 12) rings.shift()
    setAlive(true)
    three.invalidate()
  }

  return (
    <>
      <T
        is={InstancedMesh}
        args={[undefined, undefined, count]}
        ref={(node) => {
          mesh = node.object
          place()
        }}
        frustumCulled={false}
        raycast={() => {}}
      >
        <boxGeometry args={[step * 0.88, 0.5, step * 0.88]} />
        <meshStandardMaterial roughness={0.45} />
      </T>
      {/* The pointer meets one flat box. Testing 4,032 blocks would be slower. */}
      <mesh onPointerMove={drop} onPointerDown={drop}>
        <boxGeometry args={[columns * step, 0.02, rows * step]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
    </>
  )
}
