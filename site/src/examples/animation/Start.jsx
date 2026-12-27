import { createSignal } from "solid-js"
import { useFrame } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Button, Panel } from "../../scenes/controls.jsx"

function Spinner(props) {
  const [angle, setAngle] = createSignal(0)

  useFrame(
    ({ delta }) => {
      setAngle((a) => a + delta)
    },
    { running: () => props.playing },
  )

  return (
    <mesh rotation={[0.4, angle(), 0]}>
      <boxGeometry args={[1.8, 1.8, 1.8]} />
      <meshStandardMaterial color="#2387bc" />
    </mesh>
  )
}

export default function App() {
  const [playing, setPlaying] = createSignal(true)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <ambientLight intensity={1.5} />
        <directionalLight position={[-3, 6, 5]} intensity={2} />
        <Spinner playing={playing()} />
      </Canvas>
      <Panel>
        <Button onClick={() => setPlaying(!playing())}>
          {playing() ? "Pause" : "Play"}
        </Button>
      </Panel>
    </>
  )
}
