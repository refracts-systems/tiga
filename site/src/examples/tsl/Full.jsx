import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Aurora } from "../../scenes/aurora.jsx"
import { Mountains } from "../../scenes/mountains.jsx"
import { Button, Panel, Slider } from "../../scenes/controls.jsx"

export default function App() {
  const [strength, setStrength] = createSignal(0.8)
  const [tint, setTint] = createSignal("#5ff2b0")

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#0f2a4d"
        camera={{ position: [0, 0, 10], fov: 50 }}
        flat
      >
        <Aurora strength={strength()} tint={tint()} />
        <Mountains />
      </Canvas>
      <Panel>
        <Slider
          label="strength"
          value={strength()}
          onInput={setStrength}
        />
        <Button
          on={tint() === "#5ff2b0"}
          onClick={() => setTint("#5ff2b0")}
        >
          Green
        </Button>
        <Button
          on={tint() === "#ff8ac2"}
          onClick={() => setTint("#ff8ac2")}
        >
          Pink
        </Button>
      </Panel>
    </>
  )
}
