import { For, Show } from "solid-js"
import { T } from "solid-tiga"
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide } from "three"
import { Flock } from "./Flock.tsx"
import * as s from "./state.ts"

function Kite() {
  const shape = new BufferGeometry()
  shape.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        0, 1.1, 0, -0.75, 0.3, 0, 0, 0.3, 0.2, 0, 1.1, 0, 0, 0.3, 0.2, 0.75, 0.3, 0, -0.75, 0.3, 0,
        0, -1.2, 0, 0, 0.3, 0.2, 0, 0.3, 0.2, 0, -1.2, 0, 0.75, 0.3, 0,
      ]),
      3,
    ),
  )
  shape.computeVertexNormals()
  return (
    <group position={s.kite()} rotation={[0, 0, -0.3]}>
      <mesh castShadow>
        <primitive object={shape} attach="geometry" />
        <meshStandardMaterial color="#d8452e" side={DoubleSide} flatShading roughness={1} />
      </mesh>
      <For each={[0, 1, 2]}>
        {(i) => (
          <mesh position={[Math.sin(i * 2) * 0.12, -1.5 - i * 0.35, 0]} scale={[0.22, 0.09, 0.03]}>
            <boxGeometry />
            <meshStandardMaterial color="#d8452e" roughness={1} />
          </mesh>
        )}
      </For>
    </group>
  )
}

function TowerMesh(props: { tower: s.Tower }) {
  return (
    <group position={[props.tower.x, 0, props.tower.z]}>
      <mesh position={[0, props.tower.height / 2, 0]} castShadow receiveShadow>
        <T
          is={CylinderGeometry}
          args={[props.tower.radius * 0.8, props.tower.radius, props.tower.height, 6]}
        />
        <meshStandardMaterial color="#e9dcc3" flatShading roughness={1} />
      </mesh>
      <mesh position={[0, props.tower.height + 0.6, 0]} castShadow>
        <T is={ConeGeometry} args={[props.tower.radius * 1.05, 1.4, 6]} />
        <meshStandardMaterial color="#d8452e" flatShading roughness={1} />
      </mesh>
    </group>
  )
}

export function Scene() {
  return (
    <>
      <ambientLight intensity={1.3} />
      <directionalLight
        position={[-8, 22, 12]}
        intensity={2.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-camera-far={60}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[120, 60]} />
        <meshStandardMaterial color="#c9b48c" roughness={1} />
      </mesh>
      <For each={s.towers()}>{(tower) => <TowerMesh tower={tower} />}</For>
      <Kite />
      <Show when={s.birds() > 0}>
        <Flock />
      </Show>
      {/* Catches the pointer in front of the towers, and draws nothing. */}
      <mesh
        position={[0, 7, 0]}
        onPointerMove={({ point }) => {
          if (point) s.setKite([point.x, Math.max(point.y, 2), 0])
        }}
      >
        <planeGeometry args={[60, 30]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
    </>
  )
}
