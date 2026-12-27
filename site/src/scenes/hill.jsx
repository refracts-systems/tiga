import { Show } from "solid-js"
import { T } from "solid-tiga"
import { Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, PointLight, Shape } from "three"

const smooth = (t) => t * t * (3 - 2 * t)

/** The height of the hill at `x`. */
const height = (x) => 3.4 * (1 - smooth(Math.min(1, Math.max(0, (x + 4.6) / 7.6))))

/** Where the sled is at `way`, from 0 at the top to 1 at the cabin. Slow, fast, slow. */
function place(way) {
  const x = -4.8 + 7.3 * smooth(way)
  const slope = (height(x + 0.1) - height(x - 0.1)) / 0.2
  return { x, y: height(x), angle: Math.atan(slope) }
}

/** Points the camera at the sled, from the side and a little above. */
export function follow(camera, way) {
  const { x, y } = place(way)
  camera.position.set(x * 0.72 + 1.7, y * 0.75 + 2.3, 9.2)
  camera.lookAt(x * 0.72 + 0.7, y * 0.75 + 1.5, 0)
}

export function Sled(props) {
  const spot = () => place(props.at)
  return (
    <group position={[spot().x, spot().y, 0]} rotation={[0, 0, spot().angle]}>
      <Runners color="#c98d5a" />
      <mesh position={[-0.12, 0.42, 0]}>
        <boxGeometry args={[0.42, 0.34, 0.4]} />
        <meshStandardMaterial color="#74bfe8" />
      </mesh>
      <mesh position={[0.36, 0.42, 0]}>
        <boxGeometry args={[0.13, 0.2, 0.13]} />
        <meshBasicMaterial color="#ffd59a" />
      </mesh>
      <T is={PointLight} color="#ffb45c" intensity={5} position={[0.45, 0.7, 0.35]} />
      {props.children}
    </group>
  )
}

function Runners(props) {
  const material = () => (
    <meshStandardMaterial
      color={props.color}
      transparent={props.opacity !== undefined}
      opacity={props.opacity ?? 1}
    />
  )
  return (
    <>
      <mesh position={[0, 0.22, 0]}>
        <boxGeometry args={[1, 0.07, 0.5]} />
        {material()}
      </mesh>
      <mesh position={[0.05, 0.05, 0.19]}>
        <boxGeometry args={[1.15, 0.06, 0.06]} />
        {material()}
      </mesh>
      <mesh position={[0.05, 0.05, -0.19]}>
        <boxGeometry args={[1.15, 0.06, 0.06]} />
        {material()}
      </mesh>
    </>
  )
}

/** A trace of the sled every fifth of a second: far apart means fast. */
export function Tracks(props) {
  const stamps = Array.from({ length: 15 }, (_, i) => i / 15)
  return stamps.map((way) => {
    const { x, y, angle } = place(way)
    return (
      <Show when={props.until > way + 0.03}>
        <group position={[x, y, 0]} rotation={[0, 0, angle]}>
          <Runners color="#8fd2e8" opacity={0.42} />
        </group>
      </Show>
    )
  })
}

// The side of the hill, cut from a sheet 5 units thick.
const outline = new Shape()
outline.moveTo(-14, -3)
for (let x = -14; x <= 14; x += 0.25) outline.lineTo(x, height(x))
outline.lineTo(14, -3)

const trees = [
  [-6.2, -1.5, 1.5],
  [-3.7, -1.7, 1.1],
  [-1.5, -1.6, 1.4],
  [0.5, -1.9, 1],
  [2.1, -1.6, 1.3],
  [6.6, -1.4, 1.6],
]

export function Hill(props) {
  return (
    <>
      <T is={Color} attach="background" args={["#2a5488"]} />
      <mesh position={[0, 0, -2.5]}>
        <T is={ExtrudeGeometry} args={[outline, { depth: 4, bevelEnabled: false }]} />
        <meshStandardMaterial color="#c3d9ea" flatShading />
      </mesh>
      <mesh position={[-7, -1, -13]}>
        <T is={ConeGeometry} args={[8, 9, 4]} />
        <meshStandardMaterial color="#1d4d75" flatShading />
      </mesh>
      <mesh position={[5, -2, -15]}>
        <T is={ConeGeometry} args={[9, 10, 4]} />
        <meshStandardMaterial color="#17406a" flatShading />
      </mesh>
      {trees.map(([x, z, size]) => (
        <mesh position={[x, height(x) + size / 2, z]}>
          <T is={ConeGeometry} args={[size * 0.32, size, 5]} />
          <meshStandardMaterial color="#1c5a6b" flatShading />
        </mesh>
      ))}
      <Cabin />
      {props.children}
    </>
  )
}

/** The cabin from the tutorial: a three-sided cylinder under two slabs. */
function Cabin() {
  return (
    <group position={[4.9, 0, -0.7]} rotation={[0, -0.45, 0]} scale={0.72}>
      <mesh position={[0, 0.75, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <T is={CylinderGeometry} args={[1.5, 1.5, 2.4, 3]} />
        <meshStandardMaterial color="#0d4f7c" flatShading />
      </mesh>
      <mesh position={[0.74, 1.17, 0]} rotation={[0, 0, Math.PI / 6]}>
        <boxGeometry args={[0.16, 2.9, 2.9]} />
        <meshStandardMaterial color="#74bfe8" />
      </mesh>
      <mesh position={[-0.74, 1.17, 0]} rotation={[0, 0, -Math.PI / 6]}>
        <boxGeometry args={[0.16, 2.9, 2.9]} />
        <meshStandardMaterial color="#74bfe8" />
      </mesh>
      <mesh position={[0, 0.62, 1.2]}>
        <boxGeometry args={[0.6, 0.9, 0.06]} />
        <meshBasicMaterial color="#ffcf87" />
      </mesh>
      <T is={PointLight} color="#ffb45c" intensity={7} position={[0, 0.8, 2.3]} />
    </group>
  )
}
