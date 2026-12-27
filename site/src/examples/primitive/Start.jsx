import { createSignal, onCleanup } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Day } from "../../scenes/day.jsx"
import { buildPine } from "../../scenes/pine.js"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [turn, setTurn] = createSignal(0)
  const pine = buildPine() // a Group made in plain three.js
  onCleanup(() => pine.userData.dispose())

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <primitive
          object={pine}
          position={[0, -1.7, 0]}
          rotation={[0.15, turn(), 0]}
        />
      </Canvas>
      <Panel>
        <Button onClick={() => setTurn((t) => t + 0.5)}>Turn it</Button>
      </Panel>
    </>
  )
}
