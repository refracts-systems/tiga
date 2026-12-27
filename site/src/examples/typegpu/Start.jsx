import { createSignal, Show } from "solid-js"
import { T } from "solid-tiga"
import { useCompute, useStorage } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import * as t3 from "@typegpu/three"
import { CircleGeometry, Mesh } from "three"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { d, std, tgpu } from "typegpu"
import { Panel, Slider } from "../../scenes/controls.jsx"

// A sheet of small hexagons, each with some water. Shifted rows, so six touch.
const wide = 129
const count = wide * wide
const around = tgpu.const(d.arrayOf(d.i32, 6), [
  1,
  wide,
  wide - 1,
  -1,
  -wide,
  1 - wide,
])
const place = (i) => {
  "use gpu"
  const column = d.f32(i % wide) - 64
  const row = std.floor(d.f32(i) / wide) - 64
  return d.vec3f(column + row * 0.5, row * 0.866, 0)
}

/** A round patch of damp air, with one frozen hexagon in the middle. */
function dampAir(water) {
  const damp = (_, i) => (Math.hypot(...place(i)) < 54 ? water : 0)
  return Float32Array.from({ length: count }, damp).fill(
    1,
    (count - 1) / 2,
    (count + 1) / 2,
  )
}

function Snowflake(props) {
  const cells = d.arrayOf(d.f32)
  const water = t3.fromTSL(
    useStorage(dampAir(props.water), "float"),
    cells,
  )
  const vapor = t3.fromTSL(useStorage(count, "float"), cells)

  // Water that touches ice is caught (-1). The rest floats as vapor.
  const settle = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    let ice = water.$[i] >= 1
    for (let n = 0; n < 6; n++) {
      ice = ice || water.$[i + around.$[n]] >= 1
    }
    vapor.$[i] = std.select(water.$[i], -1, ice)
  })
  // Vapor spreads to its neighbours. Where it was caught, the water adds up to ice.
  const spread = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    let near = d.f32(0)
    for (let n = 0; n < 6; n++) {
      near += std.max(vapor.$[i + around.$[n]], 0) / 6
    }
    const caught = std.select(0, water.$[i], vapor.$[i] < 0)
    water.$[i] = caught + std.mix(std.max(vapor.$[i], 0), near, 0.5)
  })
  for (let step = 0; step < 4; step++) {
    useCompute(() => settle.compute(count), { phase: "fixed" })
    useCompute(() => spread.compute(count), { phase: "fixed" })
  }

  const hexagon = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    const size = std.step(1, water.$[i])
    return std.mul(
      std.add(std.mul(t3.positionLocal.$, size), place(i)),
      0.05,
    )
  })
  return (
    <T is={Mesh} count={count} frustumCulled={false}>
      <T is={CircleGeometry} args={[0.6, 6, Math.PI / 6]} />
      <T
        is={MeshBasicNodeMaterial}
        color="#0d4f7c"
        positionNode={hexagon}
      />
    </T>
  )
}

export default function App() {
  const [water, setWater] = createSignal(0.5)
  return (
    <>
      <Canvas background="#e3edf4">
        <Show when={water()} keyed>
          {(amount) => <Snowflake water={amount} />}
        </Show>
      </Canvas>
      <Panel>
        <Slider
          label="water in the air"
          min={0.3}
          max={0.8}
          step={0.05}
          value={water()}
          onInput={setWater}
        />
      </Panel>
    </>
  )
}
