import { createSignal, onCleanup } from "solid-js"
import { useFrame, useThree, watchWastedFrames } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Day } from "../../scenes/day.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Idle(props) {
  // Does nothing, and still asks for every frame.
  useFrame(() => {}, { name: "idle", running: () => props.on })
  return null
}

function Watch(props) {
  const three = useThree()
  onCleanup(
    watchWastedFrames({
      loop: three.loop,
      scene: three.scene,
      camera: () => three.camera,
      onReport: (report) => props.onReport(report),
    }),
  )
  return null
}

export default function App() {
  const [on, setOn] = createSignal(true)
  const [report, setReport] = createSignal()
  const text = () =>
    report()
      ? `${report().frames} frames of the same picture.\nKept awake by: ` +
        report()
          .keptAwakeBy.map((by) => by.callback)
          .join(", ")
      : "Watching. A report takes about three seconds."

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <mesh rotation={[0.4, 0.6, 0]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshStandardMaterial color="#2387bc" />
        </mesh>
        <Idle on={on()} />
        <Watch onReport={setReport} />
      </Canvas>
      <Panel>
        <Button onClick={() => setOn(!on())}>
          {on() ? "Pause the callback" : "Run it again"}
        </Button>
        <Note lines>{text()}</Note>
      </Panel>
    </>
  )
}
