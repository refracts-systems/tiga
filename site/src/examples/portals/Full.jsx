import { createSignal } from "solid-js"
import { createPortal, useFrame, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Group } from "three"
import { follow, Hill, Sled } from "../../scenes/hill.jsx"
import { Balloon } from "../../scenes/balloon.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

const hook = new Group() // rides on the sled
const post = new Group() // stands at the cabin

function Ride(props) {
  const [way, setWay] = createSignal(0)
  const three = useThree()
  useFrame(
    ({ delta }) => {
      setWay((w) => (w + delta / 8) % 1)
    },
    { running: () => props.playing },
  )
  useFrame(() => follow(three.camera, way()), {
    phase: "late",
    autoInvalidate: false,
  })

  createPortal(
    () => <Balloon />,
    () => (props.aboard ? hook : post),
  )

  return (
    <Hill>
      <Sled at={way()}>
        <primitive object={hook} position={[-0.3, 0.6, 0]} />
      </Sled>
      <primitive object={post} position={[2.9, 0, 0.9]}>
        {/* A stone holds the string while the sled is away. */}
        <mesh visible={!props.aboard} position={[0, 0.1, 0]}>
          <boxGeometry args={[0.34, 0.2, 0.34]} />
          <meshStandardMaterial color="#c98d5a" />
        </mesh>
      </primitive>
    </Hill>
  )
}

export default function App() {
  const [aboard, setAboard] = createSignal(true)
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
        <Ride playing={playing()} aboard={aboard()} />
      </Canvas>
      <Panel>
        <Button onClick={() => setAboard(!aboard())}>
          {aboard() ? "Leave the balloon" : "Take it along"}
        </Button>
        <Button onClick={() => setPlaying(!playing())}>
          {playing() ? "Pause" : "Play"}
        </Button>
      </Panel>
    </>
  )
}
