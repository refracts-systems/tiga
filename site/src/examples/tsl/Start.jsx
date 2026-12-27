import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import { color, mix, smoothstep, uv } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { Panel, Slider } from "../../scenes/controls.jsx"

function Snowline(props) {
  const line = useUniform(() => props.line)
  const snow = smoothstep(line, line.add(0.08), uv().y)

  return (
    <mesh rotation={[0.3, 0.6, 0]}>
      <boxGeometry args={[2.2, 2.2, 2.2]} />
      <T
        is={MeshBasicNodeMaterial}
        colorNode={mix(color("#0d4f7c"), color("#ffffff"), snow)}
      />
    </mesh>
  )
}

export default function App() {
  const [line, setLine] = createSignal(0.5)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Snowline line={line()} />
      </Canvas>
      <Panel>
        <Slider label="snow line" value={line()} onInput={setLine} />
      </Panel>
    </>
  )
}
