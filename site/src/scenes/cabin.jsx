import { createSignal } from "solid-js"
import { T, useFrame } from "solid-tiga"
import { CylinderGeometry, InstancedMesh, Object3D, PointLight } from "three"

/** The cabin, the lantern and the snow of the tutorial, ready to use. */
export function Cabin(props) {
  return (
    <>
      <mesh position={[0, 0.75, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <T is={CylinderGeometry} args={[1.5, 1.5, 2.4, 3]} />
        <meshStandardMaterial color="#0d4f7c" flatShading />
      </mesh>
      <Roof position={[0.74, 1.17, 0]} lean={30} length={2.9} />
      <Roof position={[-0.74, 1.17, 0]} lean={-30} length={2.9} />
      <Roof position={[-2, 0.56, 0.4]} lean={-30} length={1.4} />
      <mesh position={[0, 0.62, 1.2]}>
        <boxGeometry args={[0.6, 0.9, 0.06]} />
        <meshBasicMaterial color={props.lit ? "#ffcf87" : "#0a2744"} />
      </mesh>
    </>
  )
}

function Roof(props) {
  return (
    <mesh
      position={props.position}
      rotation={[0, 0, (props.lean * Math.PI) / 180]}
      castShadow
      receiveShadow
    >
      <boxGeometry args={[0.16, props.length, props.length]} />
      <meshStandardMaterial color="#74bfe8" />
    </mesh>
  )
}

/** Swings after each push. */
export function Lantern(props) {
  const [time, setTime] = createSignal(4)
  const swinging = () => time() < 4
  const angle = () => 0.6 * Math.sin(5 * time()) * (1 - time() / 4) ** 2
  useFrame(({ delta }) => setTime((t) => Math.min(4, t + delta)), { running: swinging })
  return (
    <group position={[2.1, 0, 1.4]}>
      <mesh position={[0.3, 1.1, 0]} castShadow>
        <boxGeometry args={[0.1, 2.2, 0.1]} />
        <meshStandardMaterial color="#5d4436" />
      </mesh>
      <mesh position={[0.05, 2.15, 0]}>
        <boxGeometry args={[0.6, 0.08, 0.08]} />
        <meshStandardMaterial color="#5d4436" />
      </mesh>
      <group
        position={[-0.2, 2.1, 0]}
        rotation={[0, 0, angle()]}
        onClick={() => {
          setTime(0)
          props.onPush?.()
        }}
      >
        <mesh position={[0, -0.36, 0]}>
          <boxGeometry args={[0.34, 0.46, 0.34]} />
          <meshBasicMaterial color={props.lit ? "#ffe2b0" : "#a87440"} />
        </mesh>
        <T
          is={PointLight}
          color="#ffb45c"
          intensity={props.lit ? 22 : 0}
          position={[0, -0.36, 0]}
        />
      </group>
    </group>
  )
}

/** Falling snow. It rests while `falling` is false. */
export function Snow(props) {
  const count = 600
  const drops = Array.from({ length: count }, () => [
    Math.random() * 12 - 6,
    Math.random() * 6,
    Math.random() * 10 - 5,
  ])
  const spot = new Object3D()
  let mesh
  function place(delta) {
    drops.forEach((drop, i) => {
      drop[1] = (drop[1] - delta * 0.6 + 6) % 6
      spot.position.set(...drop)
      spot.updateMatrix()
      mesh.setMatrixAt(i, spot.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  }
  useFrame(({ delta }) => place(delta), { running: () => props.falling ?? true, name: "snow" })
  return (
    <T
      is={InstancedMesh}
      ref={(node) => {
        mesh = node.object
        place(0)
      }}
      args={[undefined, undefined, count]}
      frustumCulled={false}
    >
      <sphereGeometry args={[0.022, 6, 5]} />
      <meshBasicMaterial color="#ffffff" />
    </T>
  )
}

/** Moonlight and snowy ground, with the scene turned a little to the side. */
export function Night(props) {
  return (
    <>
      <ambientLight color="#7fa5d8" intensity={0.8} />
      <directionalLight color="#a9c8f5" position={[-4, 6, 3]} intensity={0.9} />
      <group position={[-0.3, -0.7, 0]} rotation={[0, -0.45, 0]}>
        <mesh position={[0, -0.1, 0]} receiveShadow>
          <boxGeometry args={[40, 0.2, 40]} />
          <meshStandardMaterial color="#dcebf5" />
        </mesh>
        {props.children}
      </group>
    </>
  )
}
