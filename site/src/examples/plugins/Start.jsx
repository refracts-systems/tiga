import { createSignal } from "solid-js"
import { Plugins } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Day } from "../../scenes/day.jsx"
import { Panel, Slider } from "../../scenes/controls.jsx"

const glow = {
  name: "glow",
  props: ["glow"],
  setup(node) {
    if (node.tag !== "meshStandardMaterial") return
    return {
      prop(name, value) {
        node.object.emissive.set("#ff8a2b")
        node.object.emissiveIntensity = value ?? 0
        node.changed()
      },
    }
  },
}

export default function App() {
  const [heat, setHeat] = createSignal(0.4)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Plugins use={[glow]}>
          <Day />
          <mesh position={[-1.3, 0, 0]} rotation={[0.4, 0.6, 0]}>
            <boxGeometry args={[1.6, 1.6, 1.6]} />
            <meshStandardMaterial color="#7d5233" />
          </mesh>
          <mesh position={[1.3, 0, 0]} rotation={[0.4, 0.6, 0]}>
            <boxGeometry args={[1.6, 1.6, 1.6]} />
            <meshStandardMaterial color="#7d5233" glow={heat()} />
          </mesh>
        </Plugins>
      </Canvas>
      <Panel>
        <Slider label="glow" value={heat()} onInput={setHeat} />
      </Panel>
    </>
  )
}
