import { For } from "solid-js"
import { T } from "solid-tiga"
import { ConeGeometry, CylinderGeometry, PointLight, TorusGeometry } from "three"

/** What a lantern is made of, from the bottom up. `lift` is how far it flies apart. */
const parts = [
  { name: "Base", at: 0.15, lift: 0, class: CylinderGeometry, args: [0.85, 1, 0.3, 6] },
  { name: "Candle", at: 0.68, lift: 0.45, class: CylinderGeometry, args: [0.2, 0.2, 0.76, 24] },
  { name: "Glass", at: 1.3, lift: 0.9, class: CylinderGeometry, args: [0.72, 0.72, 2, 6] },
  { name: "Roof", at: 2.6, lift: 1.35, class: ConeGeometry, args: [1.05, 0.7, 6] },
  { name: "Ring", at: 3.12, lift: 1.7, class: TorusGeometry, args: [0.24, 0.06, 12, 32] },
]

/** A lantern. `apart` runs from 0, whole, to 1, in pieces. */
export function Product(props) {
  return (
    <For each={parts}>
      {(part) => (
        <mesh
          name={part.name}
          position={[0, part.at + part.lift * props.apart, 0]}
          onClick={(event) => {
            event.stopPropagation()
            props.onPick(part.name)
          }}
          castShadow={part.name !== "Glass"}
        >
          <T is={part.class} args={part.args} />
          <Finish part={part.name} color={props.color} picked={props.picked === part.name} />
        </mesh>
      )}
    </For>
  )
}

function Finish(props) {
  const own = { Candle: "#fff3dc", Glass: "#cdeaf7" }
  return (
    <meshStandardMaterial
      color={own[props.part] ?? props.color}
      emissive={props.picked ? "#c26a1d" : props.part === "Candle" ? "#ffb45c" : "#000000"}
      emissiveIntensity={0.45}
      transparent={props.part === "Glass"}
      opacity={props.part === "Glass" ? 0.35 : 1}
      depthWrite={props.part !== "Glass"}
      roughness={0.5}
      flatShading={props.part !== "Ring"}
    />
  )
}

/** A white table with soft daylight, and the glow of the candle. */
export function Table(props) {
  return (
    <group position={[0, -1.7, 0]}>
      <ambientLight intensity={1.5} />
      <directionalLight
        position={[-4, 7, 5]}
        intensity={2.2}
        shadow-mapSize={[2048, 2048]}
        castShadow
      />
      <T is={PointLight} color="#ffb45c" intensity={4} position={[0, 1.6, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      {props.children}
    </group>
  )
}
