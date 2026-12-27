import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import * as t3 from "@typegpu/three"
import { d, std } from "typegpu"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { Panel, Slider } from "../../scenes/controls.jsx"

function Snowline(props) {
  const line = t3.fromTSL(
    useUniform(() => props.line),
    d.f32,
  )
  const uv = t3.uv()
  const surface = t3.toTSL(() => {
    "use gpu"
    const snow = std.smoothstep(line.$, line.$ + 0.08, uv.$.y)
    const ice = d.vec3f(0.004, 0.08, 0.2)
    return d.vec4f(std.mix(ice, d.vec3f(1), snow), 1)
  })

  return (
    <mesh rotation={[0.3, 0.6, 0]}>
      <boxGeometry args={[2.2, 2.2, 2.2]} />
      <T is={MeshBasicNodeMaterial} colorNode={surface} />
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
