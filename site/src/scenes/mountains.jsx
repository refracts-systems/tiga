import { T } from "solid-tiga"
import { ConeGeometry } from "three"

const peaks = [
  [-9.5, -4, 6.5, 7.6],
  [-4.6, -3, 4.8, 5.2],
  [-0.6, -4, 6, 6.6],
  [4.4, -3, 5, 5.4],
  [9.2, -4, 7, 7.8],
]
const pines = [-8.4, -7.3, -6.7, -5.2, -3.1, 2.6, 3.7, 5.9, 6.6, 7.9, 8.8]

/** Snowy peaks in moonlight, and a row of pines before them. */
export function Mountains() {
  return (
    <>
      <ambientLight color="#8fb6e6" intensity={1.3} />
      <directionalLight color="#dcecff" position={[-6, 5, 4]} intensity={2} />
      {peaks.map(([x, z, wide, tall]) => (
        <group position={[x, -5.6, z]} rotation={[0, x, 0]}>
          <mesh position={[0, tall / 2, 0]}>
            <T is={ConeGeometry} args={[wide * 0.72, tall, 5]} />
            <meshStandardMaterial color="#2a628f" flatShading />
          </mesh>
          <mesh position={[0, tall * 0.825 + 0.02, 0]}>
            <T is={ConeGeometry} args={[wide * 0.262, tall * 0.36, 5]} />
            <meshStandardMaterial color="#eaf4fb" flatShading />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -5.4, 0]}>
        <boxGeometry args={[40, 3, 6]} />
        <meshStandardMaterial color="#cfe2f0" />
      </mesh>
      {pines.map((x, i) => (
        <mesh position={[x, -3.4 + (i % 3) * 0.12, 2 + (i % 2) * 0.5]}>
          <T is={ConeGeometry} args={[0.34, 1.3 + (i % 3) * 0.3, 5]} />
          <meshStandardMaterial color="#174a5e" flatShading />
        </mesh>
      ))}
    </>
  )
}
