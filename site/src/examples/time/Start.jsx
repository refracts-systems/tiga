import { createSignal, Show } from "solid-js"
import { T } from "solid-tiga"
import { time } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import { positionLocal, sin, vec3 } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"
import { Day } from "../../scenes/day.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

function Flag() {
  const x = positionLocal.x
  const wave = sin(x.mul(2.5).sub(time.mul(4)))
  const loose = x.add(1.8).mul(0.12) // the left edge stays put

  return (
    <mesh rotation={[0, -0.4, 0]}>
      <planeGeometry args={[3.6, 2, 60, 1]} />
      <T
        is={MeshStandardNodeMaterial}
        color="#c98d5a"
        positionNode={positionLocal.add(vec3(0, 0, wave.mul(loose)))}
        side={2}
      />
    </mesh>
  )
}

export default function App() {
  const [visible, setVisible] = createSignal(true)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <Show when={visible()}>
          <Flag />
        </Show>
      </Canvas>
      <Panel>
        <Button onClick={() => setVisible(!visible())}>
          {visible() ? "Take the flag down" : "Put it up"}
        </Button>
      </Panel>
    </>
  )
}
