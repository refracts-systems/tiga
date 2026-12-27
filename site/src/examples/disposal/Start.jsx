import { createSignal, Show } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [visible, setVisible] = createSignal(true)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Show when={visible()}>
          <mesh rotation={[0.4, 0.6, 0]}>
            <boxGeometry args={[2, 2, 2]} />
            <meshBasicMaterial color="#0d4f7c" />
          </mesh>
        </Show>
      </Canvas>
      <Panel>
        <Button onClick={() => setVisible(!visible())}>
          {visible() ? "Remove the block" : "Bring it back"}
        </Button>
      </Panel>
    </>
  )
}
