import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Slab } from "../../scenes/slab.jsx"
import { Panel, Slider } from "../../scenes/controls.jsx"

export default function App() {
  const [lift, setLift] = createSignal(0.5)

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ fov: 50 }}
      >
        <ambientLight intensity={1.5} />
        <directionalLight position={[-3, 6, 5]} intensity={2} />
        <Slab position={[-1.5, 0, 0]} />
        <Slab position={[0, 0, 0]} />
        <Slab position={[1.5, lift(), 0]} />
      </Canvas>
      <Panel>
        <Slider
          label="lift"
          min={-1}
          max={1}
          step={0.01}
          value={lift()}
          onInput={setLift}
        />
      </Panel>
    </>
  )
}
