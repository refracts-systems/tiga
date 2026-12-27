import { T } from "solid-tiga"
import { time, useUniform } from "solid-tiga/tsl"
import {
  abs,
  color,
  exp,
  float,
  hash,
  floor,
  fract,
  length,
  mix,
  mx_noise_float,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"

/**
 * One curtain of light: a sharp lower edge that wanders with the noise, rays
 * that run upwards from it, and a slow fade towards the top.
 */
function curtain(at, seed, low, tall) {
  const clock = time.mul(0.05).add(seed)
  const wave = mx_noise_float(vec3(at.x.mul(1.1), clock, seed)).mul(0.17)
  const ripple = mx_noise_float(vec3(at.x.mul(4.5), clock.mul(2), seed)).mul(0.035)
  const above = at.y.sub(low).sub(wave).sub(ripple)
  const edge = smoothstep(0, 0.035, above)
  const fade = exp(above.max(0).div(tall).negate())
  const rays = mx_noise_float(vec3(at.x.mul(22).add(wave.mul(30)), clock.mul(3), seed))
  const patch = mx_noise_float(vec3(at.x.mul(0.9), clock.mul(1.4), seed + 9))
  return edge
    .mul(fade)
    .mul(rays.mul(0.45).add(0.7))
    .mul(smoothstep(-0.45, 0.35, patch))
}

/** A few hundred stars, one in some of the cells of a grid. */
function stars(at) {
  const cell = at.mul(vec2(70, 34))
  const id = floor(cell)
  const chance = hash(id.x.add(id.y.mul(157)))
  const middle = vec2(hash(id.x.add(id.y.mul(311))), hash(id.x.mul(3).add(id.y.mul(97))))
  const far = length(fract(cell).sub(middle.mul(0.6).add(0.2)))
  return smoothstep(0.09, 0.02, far).mul(chance.greaterThan(0.86).select(chance, 0))
}

/** The night sky. `strength` and `tint` are uniforms, so a change compiles nothing. */
export function Aurora(props) {
  const strength = useUniform(() => props.strength, { name: "strength" })
  const tint = useUniform(() => props.tint, { name: "tint" })
  const at = uv()

  const back = curtain(at, 3.1, 0.52, 0.2).mul(0.55)
  const front = curtain(at, 7.7, 0.4, 0.15)
  const height = smoothstep(0.38, 0.85, at.y)
  const light = mix(tint, color("#7a7bff"), height)
  const night = mix(color("#24578c"), color("#0a1f42"), smoothstep(0.2, 0.9, at.y))
  const glow = tint.mul(exp(abs(at.y.sub(0.45)).mul(-7))).mul(0.16)
  const sky = night
    .add(stars(at).mul(0.9))
    .add(light.mul(back.add(front)).mul(strength).mul(1.25))
    .add(glow.mul(strength).mul(float(1)))

  return (
    <mesh position={[0, 1.4, -6]}>
      <planeGeometry args={[42, 15]} />
      <T is={MeshBasicNodeMaterial} colorNode={sky} />
    </mesh>
  )
}
