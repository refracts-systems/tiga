import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { TorusGeometry } from "three"
import { Day } from "../../scenes/day.jsx"
import { Panel, Slider } from "../../scenes/controls.jsx"

export default function App() {
  const [tube, setTube] = createSignal(0.5)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <mesh rotation={[0.5, 0.5, 0]}>
          <T is={TorusGeometry} args={[1.4, tube(), 24, 64]} />
          <meshStandardMaterial color="#2387bc" />
        </mesh>
      </Canvas>
      <Panel>
        <Slider
          label="tube"
          min={0.1}
          max={0.8}
          value={tube()}
          onInput={setTube}
        />
      </Panel>
    </>
  )
}
