import { Canvas } from "@solid-tiga/web"
import { World } from "../../scenes/flock/world.jsx"
import {
  birds,
  cohesion,
  flying,
  setBirds,
  setCohesion,
  setFlying,
} from "../../scenes/flock/state.js"
import { Button, Panel, Slider } from "../../scenes/controls.jsx"

export default function App() {
  return (
    <>
      <Canvas
        background="#e3edf4"
        camera={{ position: [0, 6, 19], fov: 50 }}
        shadows
        flat
      >
        <World />
      </Canvas>
      <Panel>
        <Slider
          label="birds"
          min={200}
          max={12_000}
          step={100}
          value={birds()}
          onInput={setBirds}
        />
        <Slider
          label="together"
          value={cohesion()}
          onInput={setCohesion}
        />
        <Button onClick={() => setFlying(!flying())}>
          {flying() ? "Pause" : "Fly"}
        </Button>
      </Panel>
    </>
  )
}
