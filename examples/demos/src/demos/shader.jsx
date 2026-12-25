// A TSL material driven by signals. useUniform() turns each signal into a
// uniform: the shader is compiled once, and a control writes one value. The
// loop is on demand, so nothing is drawn while no control moves. "flow" mounts
// a graph with `time` in it, which asks for frames while it is on screen: the
// frame counter runs, and stops again when flow is off.
import { createSignal, Show } from "solid-js"
import { T, useFrame } from "solid-tiga"
import { time, useUniform } from "solid-tiga/tsl"
import { float, mix, mx_noise_float, positionLocal, smoothstep } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"

const [cold, setCold] = createSignal("#1b2a49")
const [hot, setHot] = createSignal("#ff7a1a")
const [heat, setHeat] = createSignal(0.5)
const [grain, setGrain] = createSignal(2.5)
const [flow, setFlow] = createSignal(false)
const [frames, setFrames] = createSignal(0)

export const id = "shader"
export const title = "Shader uniforms"
export const summary =
  "A TSL noise material on signals. Each control writes one uniform through useUniform(), so the shader is compiled once however far you drag. Flow adds time to the graph: only then does the canvas keep drawing."

export const canvas = () => ({ frameloop: "demand" })

/** The surface's graph. `offset` is a node that moves the noise. Call it in a component body. */
function lavaNode(offset) {
  const coldColor = useUniform(cold)
  const hotColor = useUniform(hot)
  const level = useUniform(heat, { name: "heat" })
  const scale = useUniform(grain, { name: "grain" })

  const noise = mx_noise_float(positionLocal.mul(scale).add(offset)).mul(0.5).add(0.5)
  const glow = smoothstep(level.oneMinus().sub(0.15), level.oneMinus().add(0.15), noise)
  return mix(coldColor, hotColor, glow)
}

// A body runs once, so each builds its graph once.
function Still() {
  const surface = lavaNode(float(0))
  return <T is={MeshStandardNodeMaterial} colorNode={surface} roughness={0.6} />
}

function Flowing() {
  const surface = lavaNode(time.mul(0.3))
  return <T is={MeshStandardNodeMaterial} colorNode={surface} roughness={0.6} />
}

export function Scene() {
  // Counts frames without asking for one.
  useFrame(() => void setFrames((count) => count + 1), { autoInvalidate: false })
  return (
    <mesh>
      <sphereGeometry args={[1.8, 96, 64]} />
      <Show when={flow()} fallback={<Still />}>
        <Flowing />
      </Show>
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
      <label>
        <span>flow</span>
        <input
          type="checkbox"
          checked={flow()}
          onInput={(event) => setFlow(event.currentTarget.checked)}
        />
      </label>
      <p>
        frames drawn: <output>{frames()}</output>
      </p>
    </div>
  )
}
