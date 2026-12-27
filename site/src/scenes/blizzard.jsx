import { T } from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import {
  color,
  exp,
  float,
  Fn,
  hash,
  instanceIndex,
  length,
  mix,
  mod,
  smoothstep,
  vec3,
} from "three/tsl"
import { Sprite, SpriteNodeMaterial } from "three/webgpu"

const wide = 22
const tall = 12
const deep = 5
const dt = 1 / 60

/** Snow in a wind, swirling round `spot`. Two buffers, moved on the GPU. */
export function Blizzard(props) {
  const { count } = props
  const flakes = useStorage(count, "vec3")
  const winds = useStorage(count, "vec3")
  const flake = flakes.element(instanceIndex)
  const wind = winds.element(instanceIndex)
  const spot = useUniform(() => props.spot, { name: "spot" })
  const own = hash(instanceIndex.add(count * 3))

  const scatter = Fn(() => {
    flake.assign(
      vec3(
        hash(instanceIndex).sub(0.5).mul(wide),
        hash(instanceIndex.add(count)).sub(0.5).mul(tall),
        hash(instanceIndex.add(count * 2))
          .sub(0.5)
          .mul(deep),
      ),
    )
    wind.assign(vec3(0))
  })

  const blow = Fn(() => {
    const away = flake.sub(spot)
    const far = length(away.xy).add(0.15)
    const near = exp(far.mul(far).mul(-0.16))
    // Round the pointer, and a little towards it, so the eye stays open.
    const round = vec3(away.y.negate(), away.x, 0).div(far).mul(near).mul(7)
    const pull = away.div(far).mul(far.sub(1.3)).mul(near).mul(-3.2)
    const drift = vec3(own.mul(0.9).add(0.5), own.mul(-0.8).sub(0.45), 0)
    wind.assign(mix(wind, drift.add(round).add(pull), float(0.06)))
    const next = flake.add(wind.mul(dt))
    // What leaves on one side comes back on the other.
    const x = mod(next.x.add(wide / 2), wide).sub(wide / 2)
    const y = mod(next.y.add(tall / 2), tall).sub(tall / 2)
    const z = next.z.clamp(-deep / 2, deep / 2)
    flake.assign(vec3(x, y, z))
  })

  useCompute(() => scatter().compute(count), { once: true, name: "scatter" })
  useCompute(() => blow().compute(count), {
    phase: "fixed",
    running: () => props.blowing,
    name: "blow",
  })

  const pace = smoothstep(1, 6, length(wind))
  return (
    <T is={Sprite} count={count} frustumCulled={false} raycast={() => {}}>
      <T
        is={SpriteNodeMaterial}
        positionNode={flake}
        colorNode={mix(color("#74bfe8"), color("#ffffff"), pace.add(own.mul(0.35)))}
        scaleNode={own.mul(0.022).add(0.014)}
      />
    </T>
  )
}
