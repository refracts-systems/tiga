import { createSignal, Show } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Note, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [backend, setBackend] = createSignal()

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        onCreated={(state) => setBackend(state.backend)}
      >
        <mesh rotation={[0.4, 0.6, 0]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color="#0d4f7c" />
        </mesh>
      </Canvas>
      <Panel>
        <Show when={backend()} fallback={<Note>Starting</Note>}>
          <Note>Your browser draws this with {backend()}.</Note>
        </Show>
      </Panel>
    </>
  )
}
