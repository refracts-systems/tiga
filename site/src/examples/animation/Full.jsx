import { createSignal } from "solid-js"
import { useFrame, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Button, Panel } from "../../scenes/controls.jsx"
import { follow, Hill, Sled, Tracks } from "../../scenes/hill.jsx"

function Ride(props) {
  const [way, setWay] = createSignal(0)

  useFrame(
    ({ delta }) => {
      setWay((w) => Math.min(1, w + delta / 5))
    },
    { running: () => props.playing && way() < 1 },
  )

  const three = useThree()
  useFrame(() => follow(three.camera, way()), {
    phase: "late",
    autoInvalidate: false,
  })

  return (
    <Hill>
      <Tracks until={way()} />
      <Sled at={way()} />
    </Hill>
  )
}

export default function App() {
  const [playing, setPlaying] = createSignal(true)

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#2a5488"
        camera={{ position: [0, 0, 7], fov: 38 }}
      >
        <ambientLight color="#7fa5d8" intensity={1} />
        <directionalLight
          color="#cfe3ff"
          position={[-3, 6, 5]}
          intensity={2}
        />
        <Ride playing={playing()} />
      </Canvas>
      <Panel>
        <Button onClick={() => setPlaying(!playing())}>
          {playing() ? "Pause" : "Play"}
        </Button>
      </Panel>
    </>
  )
}
