import { createRenderEffect, onCleanup } from "solid-js"
import { T, useFrame, useThree } from "solid-tiga"
import { useStorage, useUniform } from "solid-tiga/tsl"
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh } from "three"
import { cross, instanceIndex, mix, normalize, positionLocal, sin, vec3, vec4 } from "three/tsl"
import { MeshStandardNodeMaterial, type StorageBufferNode } from "three/webgpu"
import { tgpu } from "typegpu"
import { createFlock, type FlockSettings } from "./flock.ts"
import * as s from "./state.ts"

/** What the kit needs of three's WebGPU backend. Both are three internals, which can change. */
interface Backend {
  device: GPUDevice
  get(object: object): { buffer?: GPUBuffer }
}

/** A sheet folded once: two wings and a tail, nose towards +z. */
function paperBird(): BufferGeometry {
  const nose = [0, 0, 0.2]
  const back = [0, 0.02, -0.12]
  const tail = [0, 0.05, -0.24]
  const triangles = [
    [nose, back, [-0.24, 0.02, -0.1]],
    [nose, [0.24, 0.02, -0.1], back],
    [back, [0.05, 0.02, -0.24], tail],
    [back, tail, [-0.05, 0.02, -0.24]],
  ]
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(triangles.flat(2)), 3))
  return geometry
}

/** Random birds across the sky, each with its own wing beat. */
function start(): { positions: Float32Array; velocities: Float32Array } {
  const positions = new Float32Array(s.maxBirds * 4)
  const velocities = new Float32Array(s.maxBirds * 4)
  for (let i = 0; i < s.maxBirds; i++) {
    const angle = Math.random() * Math.PI * 2
    positions.set(
      [(Math.random() - 0.5) * 24, 3 + Math.random() * 9, (Math.random() - 0.5) * 11 - 1, 1],
      i * 4,
    )
    velocities.set([Math.cos(angle) * 3, 0, Math.sin(angle) * 3, Math.random() * 6], i * 4)
  }
  return { positions, velocities }
}

/** Every signal the simulation follows. */
const settings = (): FlockSettings => {
  const towers = s.towers()
  return {
    count: s.birds(),
    separation: s.separation(),
    alignment: s.alignment(),
    cohesion: s.cohesion(),
    kite: s.kite(),
    towerCount: towers.length,
    towers: Array.from({ length: s.maxTowers }, (_, i) => {
      const tower = towers[i]
      return tower ? [tower.x, tower.z, tower.radius, tower.height] : [0, 0, 0, 0]
    }) as FlockSettings["towers"],
  }
}

/**
 * The bridge. Tiga owns the two buffers and draws from them; the kit moves the
 * birds inside them, on the same device, with no copy and no trip to the CPU.
 */
export function Flock() {
  const three = useThree()
  const first = start()
  const positions = useStorage(first.positions, "vec4")
  const velocities = useStorage(first.velocities, "vec4")

  let latest: FlockSettings | undefined
  let flock: ReturnType<typeof createFlock> | undefined
  let ready = false
  let gone = false
  let failure: unknown

  // A signal that changes writes one uniform. Nothing compiles again.
  createRenderEffect(settings, (next) => {
    latest = next
    flock?.set(next)
  })

  const build = (): void => {
    const backend = three.renderer?.backend as unknown as Backend | undefined
    const buffer = (node: StorageBufferNode<"vec4">) => backend?.get(node.value).buffer
    const [at, going] = [buffer(positions), buffer(velocities)]
    // three makes the buffers when it first draws with them.
    if (!backend || !at || !going || !latest) return
    const root = tgpu.initFromDevice({ device: backend.device })
    const made = createFlock(root, {
      capacity: s.maxBirds,
      positions: at,
      velocities: going,
      settings: latest,
    })
    flock = made
    made.ready().then(
      () => {
        ready = !gone
      },
      (error: unknown) => {
        failure = error
      },
    )
  }

  useFrame(
    ({ delta }) => {
      // Thrown in a frame, so it reaches <Errored>.
      if (failure) throw failure
      if (!flock) build()
      if (!flock || !ready) return
      // Before three draws, so this frame shows the step.
      flock.step(s.birds(), Math.min(delta, 1 / 30))
      s.counters.steps++
    },
    { name: "flock", running: s.flying },
  )
  onCleanup(() => {
    gone = true
    ready = false
    flock?.destroy()
  })

  // Turn the sheet along its flight and beat its wings, in the vertex shader.
  const velocity = velocities.element(instanceIndex)
  const forward = normalize(velocity.xyz)
  const right = normalize(cross(vec3(0, 1, 0), forward))
  const up = cross(forward, right)
  const lift = positionLocal.x.abs().mul(sin(velocity.w)).mul(0.9)
  const position = positions
    .element(instanceIndex)
    .xyz.add(right.mul(positionLocal.x))
    .add(up.mul(positionLocal.y.add(lift)))
    .add(forward.mul(positionLocal.z))
  const ink = useUniform(() => new Color(s.ink()), { name: "ink" })
  // One bird in five is left white.
  const white = instanceIndex.mod(5).equal(0)
  const paper = vec4(mix(ink, vec3(0.95, 0.93, 0.88), white.select(1, 0)), 1)

  const sheet = paperBird()
  onCleanup(() => queueMicrotask(() => sheet.dispose()))
  return (
    <T is={Mesh} geometry={sheet} count={s.birds()} frustumCulled={false} castShadow>
      <T
        is={MeshStandardNodeMaterial}
        positionNode={position}
        colorNode={paper}
        side={DoubleSide}
        flatShading
        roughness={1}
      />
    </T>
  )
}
