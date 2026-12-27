import { createSignal, onCleanup, Show } from "solid-js"
import { invalidateOn, useFrame, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { Day } from "../../scenes/day.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Orbit(props) {
  const three = useThree()
  const controls = new OrbitControls(three.camera)
  controls.enableDamping = true

  if (props.asks) invalidateOn(controls)
  useFrame(
    ({ frame }) => {
      const element = three.renderer.domElement
      if (!controls.domElement) controls.connect(element)
      controls.update()
      props.onFrame(frame)
    },
    { autoInvalidate: false },
  )
  onCleanup(() => controls.domElement && controls.dispose())
  return null
}

export default function App() {
  const [asks, setAsks] = createSignal(true)
  const [frame, setFrame] = createSignal(0)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <mesh rotation={[0.4, 0.6, 0]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshStandardMaterial color="#2387bc" />
        </mesh>
        <Show when={asks()} fallback={<Orbit onFrame={setFrame} />}>
          <Orbit asks onFrame={setFrame} />
        </Show>
      </Canvas>
      <Panel>
        <Button on={asks()} onClick={() => setAsks(!asks())}>
          invalidateOn
        </Button>
        <Note>Drag the block. Frame {frame()}</Note>
      </Panel>
    </>
  )
}
