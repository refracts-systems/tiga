import { createEffect, createSignal, onCleanup } from "solid-js"
import { T, useFrame } from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import * as t3 from "@typegpu/three"
import { BufferAttribute, BufferGeometry, Mesh } from "three"
import { MeshStandardNodeMaterial } from "three/webgpu"
import { d, std, tgpu } from "typegpu"

// A sheet of small hexagons, each with some water. Shifted rows, so six touch.
const wide = 193
const count = wide * wide
const around = tgpu.const(d.arrayOf(d.i32, 6), [1, wide, wide - 1, -1, -wide, 1 - wide])
/** Hexagons from the middle to the end of the damp air. */
const reach = 82
/** Rounds of the rules in each step of the frame loop. */
const rounds = 8
/** Steps after which nothing moves any more. */
const enough = 900

const place = (i) => {
  "use gpu"
  const column = d.f32(i % wide) - (wide - 1) / 2
  const row = std.floor(d.f32(i) / wide) - (wide - 1) / 2
  return d.vec2f(column + row * 0.5, row * 0.866)
}

/**
 * One hexagon of ice, open below: the middle, six corners on top, six under
 * them. `corner` counts the corners, and is -1 in the middle. z is 1 on top.
 */
function hexagon() {
  const corners = [0, 1, 2, 3, 4, 5]
  const ring = (z) =>
    corners.flatMap((k) => {
      const angle = ((k + 0.5) * Math.PI) / 3
      return [Math.cos(angle) * 0.58, Math.sin(angle) * 0.58, z]
    })
  const position = new Float32Array([0, 0, 1, ...ring(1), ...ring(0)])
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(position, 3))
  geometry.setAttribute(
    "corner",
    new BufferAttribute(new Float32Array([-1, ...corners, ...corners]), 1),
  )
  geometry.setIndex(
    corners.flatMap((k) => {
      const [a, b] = [k + 1, ((k + 1) % 6) + 1]
      return [0, a, b, a, a + 6, b, b, a + 6, b + 6]
    }),
  )
  return geometry
}

/**
 * A snowflake that grows until the air is dry, about 10 units wide. `thaw`
 * turns its rim back into vapor, and `breath` is a spot that
 * adds some: x and y from -1 to 1, and 1 while it blows.
 */
export function Snowflake(props) {
  const cells = d.arrayOf(d.f32)
  const water = t3.fromTSL(useStorage(count, "float"), cells)
  const vapor = t3.fromTSL(useStorage(count, "float"), cells)
  const height = t3.fromTSL(useStorage(count, "float"), cells)
  // Signals reach the functions below as uniforms. Nothing compiles again.
  const damp = t3.fromTSL(
    useUniform(() => props.water),
    d.f32,
  )
  const thaw = t3.fromTSL(
    useUniform(() => (props.thaw ? 1 : 0)),
    d.f32,
  )
  const breath = t3.fromTSL(
    useUniform(() => {
      const [x, y, on] = props.breath
      return [x * reach, y * reach, on]
    }),
    d.vec3f,
  )

  // A round patch of damp air, with one frozen hexagon in the middle.
  const begin = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    const far = std.length(place(i))
    height.$[i] = 0
    water.$[i] = std.select(0, damp.$, far < reach) + std.select(0, 1, far < 0.5)
  })
  // Water that touches ice is caught (-1). The rest floats as vapor.
  const settle = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    const own = water.$[i] >= 1
    let ice = d.f32(0)
    for (let n = 0; n < 6; n++) {
      ice += std.step(1, water.$[i + around.$[n]])
    }
    // The sheet has an edge, which the ice must not reach.
    let caught = own || (ice > 0 && std.length(place(i)) < reach + 6)
    // In a thaw nothing new freezes, and what sticks out lets go.
    if (thaw.$ > 0.5) caught = own && (ice > 3 || std.length(place(i)) < 4)
    vapor.$[i] = std.select(water.$[i], -1, caught)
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
    const free = std.mix(std.max(vapor.$[i], 0), near, 0.5)
    const away = std.length(std.sub(place(i), breath.$.xy))
    const added = std.select(0, breath.$.z * 0.01, away < 7 && vapor.$[i] >= 0 && free < 0.6)
    water.$[i] = caught + free + added
  })
  // Ice is as high as its neighbours and a little more, so wide parts rise.
  const rise = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    let near = d.f32(0)
    for (let n = 0; n < 6; n++) {
      near += height.$[i + around.$[n]] / 6
    }
    height.$[i] = std.select(0, near + 0.12, water.$[i] >= 1)
  })

  const [moving, setMoving] = createSignal(true)
  let steps = 0
  createEffect(
    () => [props.water, props.thaw, props.breath],
    () => {
      steps = 0
      setMoving(true)
    },
  )
  useFrame(
    () => {
      if (++steps > enough) setMoving(false)
    },
    { phase: "fixed", running: moving },
  )
  // Reading the signal here runs it again for another amount.
  useCompute(
    () => {
      void props.water
      return begin.compute(count)
    },
    { once: true },
  )
  const options = { phase: "fixed", running: moving }
  for (let round = 0; round < rounds; round++) {
    useCompute(() => settle.compute(count), options)
    useCompute(() => spread.compute(count), options)
  }
  useCompute(() => rise.compute(count), options)

  const corner = t3.attribute("corner", d.f32)
  const surface = t3.toTSL(() => {
    "use gpu"
    const i = d.i32(t3.instanceIndex.$)
    const point = t3.positionLocal.$
    // A corner is shared by three hexagons, so all three put it at one height.
    let top = height.$[i]
    if (corner.$ > -0.5) {
      const k = d.i32(corner.$ + 0.5)
      const both = height.$[i + around.$[k]] + height.$[i + around.$[(k + 1) % 6]]
      top = (top + both) / 3
    }
    const shown = std.step(1, water.$[i])
    const flat = std.add(std.mul(point.xy, shown), place(i))
    return std.mul(d.vec3f(flat, (point.z * (top * 5 + 1.4) - 1) * shown), 5 / reach)
  })
  const tint = t3.toTSL(() => {
    "use gpu"
    const high = std.smoothstep(0.1, 0.9, height.$[t3.instanceIndex.$])
    return d.vec4f(std.mix(d.vec3f(0.1, 0.42, 0.72), d.vec3f(0.92, 0.97, 1), high), 1)
  })

  const shape = hexagon()
  onCleanup(() => queueMicrotask(() => shape.dispose()))
  return (
    <T
      is={Mesh}
      geometry={shape}
      count={count}
      frustumCulled={false}
      castShadow
      receiveShadow
      raycast={() => {}}
    >
      <T
        is={MeshStandardNodeMaterial}
        positionNode={surface}
        colorNode={tint}
        flatShading
        roughness={0.6}
      />
    </T>
  )
}
