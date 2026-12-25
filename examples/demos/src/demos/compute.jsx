// Particles on the GPU. useStorage() makes the buffers, useCompute() seeds
// them once and moves them in the fixed phase, and the sprite's shader reads
// the same buffers: no position ever comes back to JavaScript. Paused, the
// canvas rests. Restart remounts the component, which frees both buffers and
// both pipelines: the storage counter goes back to the same number.
import { createSignal, Show } from "solid-js"
import { T, useFrame, useThree } from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import { color, cross, float, Fn, hash, instanceIndex, length, mix, vec3 } from "three/tsl"
import { AdditiveBlending, Sprite, SpriteNodeMaterial } from "three/webgpu"

const count = 20_000
/** The loop's fixed step, in seconds. */
const dt = 1 / 60

const [playing, setPlaying] = createSignal(true)
const [pull, setPull] = createSignal(1.5)
const [round, setRound] = createSignal(1)
const [stats, setStats] = createSignal({ frames: 0, bytes: 0 })

export const id = "compute"
export const title = "Compute particles"
export const summary =
  "20,000 particles moved by a compute shader in the fixed phase. Pause it and the canvas rests; restart it and the old buffers are freed. Needs WebGPU: with ?webgl it throws TIGA_E024."

export const canvas = () => ({ frameloop: "demand" })

/** 0 to 1, different for each particle and `offset`. */
const random = (offset) => hash(instanceIndex.add(count * offset))

function Particles() {
  const positions = useStorage(count, "vec3")
  const velocities = useStorage(count, "vec3")
  const strength = useUniform(pull, { name: "pull" })

  useCompute(
    () =>
      Fn(() => {
        const radius = random(1).sqrt().mul(2.6).add(0.3)
        // Three arms, loose at the edge.
        const arm = random(2)
          .mul(3)
          .floor()
          .mul((Math.PI * 2) / 3)
        const angle = arm.add(radius.mul(1.2)).add(random(3).sub(0.5).mul(0.7))
        const height = random(4).sub(0.5).mul(0.3)
        const at = vec3(angle.cos().mul(radius), height, angle.sin().mul(radius))
        positions.element(instanceIndex).assign(at)
        // The speed of a circular orbit at pull 1.5.
        const speed = radius.mul(1.5).div(radius.add(0.3)).sqrt()
        velocities.element(instanceIndex).assign(cross(vec3(0, 1, 0), at.normalize()).mul(speed))
      })().compute(count),
    { once: true, name: "seed" },
  )

  useCompute(
    () =>
      Fn(() => {
        const at = positions.element(instanceIndex)
        const velocity = velocities.element(instanceIndex)
        const toCentre = at
          .normalize()
          .negate()
          .mul(strength.div(length(at).add(0.3)))
        velocity.addAssign(toCentre.mul(dt))
        at.addAssign(velocity.mul(dt))
      })().compute(count),
    { phase: "fixed", running: playing, name: "step" },
  )

  // Plain nodes, built once with the component.
  const distance = length(positions.element(instanceIndex))
  const tint = mix(color("#ffb066"), color("#3355ff"), distance.div(2.6).saturate())
  return (
    <T is={Sprite} count={count} frustumCulled={false}>
      <T
        is={SpriteNodeMaterial}
        positionNode={positions.element(instanceIndex)}
        scaleNode={float(0.025)}
        colorNode={tint}
        opacity={0.45}
        transparent
        blending={AdditiveBlending}
        depthWrite={false}
      />
    </T>
  )
}

function Stats() {
  const three = useThree()
  useFrame(
    ({ frame }) => {
      setStats({ frames: frame, bytes: three.renderer.info.memory.storageAttributesSize })
    },
    { phase: "late", autoInvalidate: false },
  )
  return null
}

export function Scene() {
  return (
    <>
      <Show when={round()} keyed>
        <group rotation={[0.7, 0, 0.2]}>
          <Particles />
        </group>
      </Show>
      <Stats />
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <label>
        <span>playing</span>
        <input
          type="checkbox"
          checked={playing()}
          onInput={(event) => setPlaying(event.currentTarget.checked)}
        />
      </label>
      <label>
        <span>pull</span>
        <input
          type="range"
          min={0}
          max={6}
          step={0.01}
          value={pull()}
          onInput={(event) => setPull(Number(event.currentTarget.value))}
        />
        <output>{pull().toFixed(2)}</output>
      </label>
      <button type="button" onClick={() => setRound((n) => n + 1)}>
        Restart
      </button>
      <p>
        frames drawn: <output>{stats().frames}</output>
      </p>
      <p>
        storage on the GPU: <output>{(stats().bytes / 1024).toFixed(0)} KiB</output>
      </p>
    </div>
  )
}
