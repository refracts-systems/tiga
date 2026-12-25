import { grid, pipelines } from "@typegpu/kit"
import { randf } from "@typegpu/noise"
import { d, std, tgpu, type TgpuRoot } from "typegpu"
import { maxTowers } from "./state.ts"

// The simulation, on TypeGPU Kit. It knows nothing of Solid or three: it gets a
// TypeGPU root and two buffers, and moves birds in them. The kit's neighbour
// grid sorts the birds into cells each step, so a bird reads only those near it.

const workgroup = 64
/** World units a bird sees its neighbours within. */
const sight = 1.1
/** Enough neighbours to steer by; the kit's walk starts at random, so stopping early favours no side. */
const enough = 40
const low = d.vec3f(-15, 1, -9)
const size = d.vec3f(30, 13, 16)
const slowest = 2.5
const fastest = 6

const Settings = d.struct({
  count: d.u32,
  separation: d.f32,
  alignment: d.f32,
  cohesion: d.f32,
  kite: d.vec3f,
  towerCount: d.u32,
  /** x, z, radius, height. */
  towers: d.arrayOf(d.vec4f, maxTowers),
})
export type FlockSettings = d.InferInput<typeof Settings>

/** What a bird knows of another. */
const Seen = d.struct({ position: d.vec3f, velocity: d.vec3f })

export function createFlock(
  root: TgpuRoot,
  options: {
    capacity: number
    positions: GPUBuffer
    velocities: GPUBuffer
    settings: FlockSettings
  },
) {
  const { capacity } = options
  const rows = d.arrayOf(d.vec4f, capacity)
  /** Position, and 1. */
  const positions = root.createMutable(rows, options.positions)
  /** Velocity, and how far the wings have beaten. */
  const velocities = root.createMutable(rows, options.velocities)
  const settings = root.createUniform(Settings, options.settings)
  const dt = root.createUniform(d.f32, 0)

  const cells = grid.create(root, {
    capacity,
    low,
    size,
    sight,
    item: Seen,
    alive: (i: number) => {
      "use gpu"
      return i < settings.$.count
    },
    position: (i: number) => {
      "use gpu"
      return positions.$[i]!.xyz
    },
    itemOf: (i: number) => {
      "use gpu"
      return Seen({ position: positions.$[i]!.xyz, velocity: velocities.$[i]!.xyz })
    },
  })

  const steer = tgpu.computeFn({
    workgroupSize: [workgroup],
    in: { gid: d.builtin.globalInvocationId },
  })(({ gid }) => {
    "use gpu"
    const i = gid.x
    if (i >= settings.$.count) return
    const position = d.vec3f(positions.$[i]!.xyz)
    const velocity = d.vec3f(velocities.$[i]!.xyz)
    randf.seed4(d.vec4f(position, d.f32(i)))

    let away = d.vec3f()
    let heading = d.vec3f()
    let centre = d.vec3f()
    let mates = d.f32(0)
    const walk = cells.walk(position)
    for (let r = d.u32(0); r < grid.RANGES; r++) {
      const range = cells.range(walk, r)
      for (let j = d.u32(0); j < range.count; j++) {
        if (mates >= enough) break
        const other = cells.neighbour(range, j)
        const offset = std.sub(other.position, position)
        const near = std.dot(offset, offset)
        if (near > sight * sight || near < 1e-6) continue
        away = std.sub(away, std.div(offset, near + 0.02))
        heading = std.add(heading, other.velocity)
        centre = std.add(centre, offset)
        mates += 1
      }
    }

    let force = std.mul(away, settings.$.separation * 0.6)
    if (mates > 0) {
      const matched = std.sub(std.div(heading, mates), velocity)
      force = std.add(force, std.mul(matched, settings.$.alignment * 5))
      force = std.add(force, std.mul(std.div(centre, mates), settings.$.cohesion * 14))
    }

    // Round the middle of the sky, and back from its edges.
    force = std.add(force, d.vec3f(position.z * -0.12, 0, position.x * 0.12))
    const inside = std.clamp(position, std.add(low, 2), std.sub(std.add(low, size), 2))
    force = std.add(force, std.mul(std.sub(inside, position), 9))

    const fear = std.sub(position, settings.$.kite)
    const threat = std.length(fear)
    if (threat < 3.5) {
      force = std.add(force, std.mul(fear, (70 * (1 - threat / 3.5)) / std.max(threat, 0.1)))
    }

    for (let t = d.u32(0); t < settings.$.towerCount; t++) {
      const tower = settings.$.towers[t]!
      if (position.y > tower.w + 0.8) continue
      const side = std.sub(position.xz, tower.xy)
      const gap = std.length(side) - tower.z
      if (gap < 1.4) {
        const push = std.mul(side, (45 * (1.4 - gap)) / std.max(std.length(side), 0.1))
        force = std.add(force, d.vec3f(push.x, 0, push.y))
      }
    }
    force = std.add(force, std.mul(randf.inUnitSphere(), 2))

    const pushed = std.add(velocity, std.mul(force, dt.$))
    const speed = std.max(std.length(pushed), 1e-4)
    const next = std.mul(pushed, std.clamp(speed, slowest, fastest) / speed)
    // Climbing beats the wings faster than gliding down.
    const beat = velocities.$[i]!.w + dt.$ * std.clamp(9 + next.y * 3, 3, 18)
    velocities.$[i] = d.vec4f(next, beat)
    positions.$[i] = d.vec4f(std.add(position, std.mul(next, dt.$)), 1)
  })
  const steering = root.createComputePipeline({ compute: steer })

  return {
    /** Compile without holding up the page. */
    ready: () => pipelines.compile([cells, steering]),
    set: (next: FlockSettings) => settings.write(next),
    /** Move `count` birds by `seconds`, and hand the work to the GPU. */
    step(count: number, seconds: number) {
      dt.write(seconds)
      const encoder = root.createCommandEncoder()
      const pass = encoder.beginComputePass()
      cells.sort(pass)
      pass.setPipeline(steering)
      pass.dispatchWorkgroups(Math.ceil(count / workgroup))
      pass.end()
      encoder.submit()
    },
    destroy: () => cells.destroy(),
  }
}
