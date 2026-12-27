import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Panel, Slider } from "../../scenes/controls.jsx"

export default function App() {
  const [fov, setFov] = createSignal(50)

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ position: [0, 0, 6], fov: fov() }}
      >
        <mesh rotation={[0.4, 0.6, 0]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color="#0d4f7c" />
        </mesh>
      </Canvas>
      <Panel>
        <Slider
          label="fov"
          min={20}
          max={100}
          value={fov()}
          onInput={setFov}
        />
      </Panel>
    </>
  )
}
