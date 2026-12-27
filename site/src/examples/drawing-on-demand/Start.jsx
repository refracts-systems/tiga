import { createSignal } from "solid-js"
import { useFrame } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Counter(props) {
  useFrame(({ frame }) => props.onFrame(frame), {
    autoInvalidate: false,
  })
  return null
}

export default function App() {
  const [turn, setTurn] = createSignal(0.6)
  const [frame, setFrame] = createSignal(0)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <mesh rotation={[0.4, turn(), 0]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color="#0d4f7c" />
        </mesh>
        <Counter onFrame={setFrame} />
      </Canvas>
      <Panel>
        <Button onClick={() => setTurn((t) => t + 0.3)}>
          Turn the block
        </Button>
        <Note>Frame {frame()}</Note>
      </Panel>
    </>
  )
}
