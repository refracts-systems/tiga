import { T } from "solid-tiga"
import { useStorage, useCompute } from "solid-tiga/tsl"
import { Fn, hash, instanceIndex, vec3, color, mix, length, float } from "three/tsl"
import { Sprite, SpriteNodeMaterial } from "three/webgpu"

// One buffer shared by the simulation and the drawing shader.
export function Particles(props) {
  const count = 20_000
  const positions = useStorage(count, "vec3")
  const point = positions.element(instanceIndex)
  const random = hash(instanceIndex)
  useCompute(
    () =>
      Fn(() => {
        const angle = random.mul(Math.PI * 2)
        const radius = hash(instanceIndex.add(count)).sqrt().mul(2.55)
        const height = hash(instanceIndex.add(count * 2))
          .sub(0.5)
          .mul(0.38)
        point.assign(vec3(angle.cos().mul(radius), angle.sin().mul(radius), height))
      })().compute(count),
    { once: true, name: "seed" },
  )

  useCompute(
    () =>
      Fn(() => {
        const angle = float(0.019).div(length(point.xy).add(0.2))
        const x = point.x.mul(angle.cos()).sub(point.y.mul(angle.sin()))
        const y = point.y.mul(angle.cos()).add(point.x.mul(angle.sin()))
        point.assign(vec3(x, y, point.z))
      })().compute(count),
    { phase: "fixed", running: () => props.playing(), name: "orbit" },
  )

  return (
    <group rotation={[0.52, 0, 0.3]}>
      <T is={Sprite} count={count} frustumCulled={false}>
        <T
          is={SpriteNodeMaterial}
          positionNode={point}
          colorNode={mix(color("#74bfe8"), color("#fafcff"), random)}
          scaleNode={float(0.023)}
        />
      </T>
    </group>
  )
}
