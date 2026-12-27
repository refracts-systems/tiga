import { createSignal } from "solid-js"
import { useFrame } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Cabin, Lantern, Night, Snow } from "../../scenes/cabin.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Counter(props) {
  useFrame(({ frame }) => props.onFrame(frame), {
    autoInvalidate: false,
  })
  return null
}

export default function App() {
  const [falling, setFalling] = createSignal(true)
  const [lit, setLit] = createSignal(true)
  const [frame, setFrame] = createSignal(0)

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#0f2a4d"
        camera={{ position: [0, 0.6, 8], fov: 40 }}
      >
        <Night>
          <Cabin lit={lit()} />
          <Lantern lit={lit()} onPush={() => setLit(!lit())} />
          <Snow falling={falling()} />
        </Night>
        <Counter onFrame={setFrame} />
      </Canvas>
      <Panel>
        <Button onClick={() => setFalling(!falling())}>
          {falling() ? "Stop the snow" : "Let it snow"}
        </Button>
        <Note>Frame {frame()}</Note>
      </Panel>
    </>
  )
}
