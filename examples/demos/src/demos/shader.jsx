// A TSL material driven by signals. useUniform() turns each signal into a
// uniform: the shader is compiled once, and a control writes one value. The
// loop is on demand, so nothing is drawn while no control moves.
import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { mix, mx_noise_float, positionLocal, smoothstep } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"

const [cold, setCold] = createSignal("#1b2a49")
const [hot, setHot] = createSignal("#ff7a1a")
const [heat, setHeat] = createSignal(0.5)
const [grain, setGrain] = createSignal(2.5)

export const id = "shader"
export const title = "Shader uniforms"
export const summary =
  "A TSL noise material on signals. Each control writes one uniform through useUniform(), so the shader is compiled once however far you drag."

function Lava() {
  const coldColor = useUniform(cold)
  const hotColor = useUniform(hot)
  const level = useUniform(heat, { name: "heat" })
  const scale = useUniform(grain, { name: "grain" })

  // The body runs once, so the graph is built once.
  const noise = mx_noise_float(positionLocal.mul(scale)).mul(0.5).add(0.5)
  const glow = smoothstep(level.oneMinus().sub(0.15), level.oneMinus().add(0.15), noise)
  const surface = mix(coldColor, hotColor, glow)
  return <T is={MeshStandardNodeMaterial} colorNode={surface} roughness={0.6} />
}

export function Scene() {
  return (
    <mesh>
      <sphereGeometry args={[1.8, 96, 64]} />
      <Lava />
    </mesh>
  )
}

function Range(props) {
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={0.01}
        value={props.value}
        onInput={(event) => props.onInput(Number(event.currentTarget.value))}
      />
      <output>{props.value.toFixed(2)}</output>
    </label>
  )
}

function Swatch(props) {
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="color"
        value={props.value}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
    </label>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <Range label="heat" min={0} max={1} value={heat()} onInput={setHeat} />
      <Range label="grain" min={0.5} max={8} value={grain()} onInput={setGrain} />
      <Swatch label="cold" value={cold()} onInput={setCold} />
      <Swatch label="hot" value={hot()} onInput={setHot} />
    </div>
  )
}
