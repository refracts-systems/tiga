import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import { color, mix } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { Panel, Slider } from "../../scenes/controls.jsx"

function Block(props) {
  const frost = useUniform(() => props.frost)

  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[2, 2, 2]} />
      <T
        is={MeshBasicNodeMaterial}
        colorNode={mix(color("#0d4f7c"), color("#e6f5ff"), frost)}
      />
    </mesh>
  )
}

export default function App() {
  const [frost, setFrost] = createSignal(0.4)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Block frost={frost()} />
      </Canvas>
      <Panel>
        <Slider label="frost" value={frost()} onInput={setFrost} />
      </Panel>
    </>
  )
}
