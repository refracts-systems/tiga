import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Day } from "../../scenes/day.jsx"
import { Note, Panel } from "../../scenes/controls.jsx"

const lines = (event) => {
  const { x, y, z } = event.point ?? { x: 0, y: 0, z: 0 }
  return [
    `type        ${event.type}`,
    `object      ${event.object.name}`,
    `eventObject ${event.eventObject.name}`,
    `point       ${[x, y, z].map((n) => n.toFixed(2)).join("  ")}`,
    `x, y        ${Math.round(event.x)}, ${Math.round(event.y)}`,
    `buttons     ${event.buttons}`,
    `coalesced   ${event.coalesced.length}`,
  ].join("\n")
}

export default function App() {
  const [text, setText] = createSignal("Point at a shape, or click it.")
  const show = (event) => setText(lines(event))

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <group
          name="pair"
          position={[0, 0.6, 0]}
          rotation={[0.3, 0.5, 0]}
          onPointerMove={show}
          onClick={show}
          onWheel={show}
        >
          <mesh name="box" position={[-1.2, 0, 0]}>
            <boxGeometry args={[1.5, 1.5, 1.5]} />
            <meshStandardMaterial color="#2387bc" />
          </mesh>
          <mesh name="ball" position={[1.2, 0, 0]}>
            <sphereGeometry args={[0.9, 32, 16]} />
            <meshStandardMaterial color="#c98d5a" />
          </mesh>
        </group>
      </Canvas>
      <Panel>
        <Note lines>{text()}</Note>
      </Panel>
    </>
  )
}
