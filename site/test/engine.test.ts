import { PerspectiveCamera } from "three"
import { describe, expect, it } from "vitest"
import { VoxelWorld } from "../src/world/engine.ts"
import { height, WATER } from "../src/world/terrain.ts"

const settle = (world: VoxelWorld, frames = 240): void => {
  for (let i = 0; i < frames; i++) world.update(1 / 60)
}

describe("walking", () => {
  it("falls onto the ground and stands on it", () => {
    const camera = new PerspectiveCamera()
    const world = new VoxelWorld(camera)
    camera.position.y += 20
    settle(world)
    const ground = Math.max(
      height(Math.floor(camera.position.x), Math.floor(camera.position.z)),
      WATER,
    )
    // Feet on the top block (or floating in water at sea level).
    expect(camera.position.y - 1.62).toBeGreaterThan(ground - 1)
    expect(camera.position.y - 1.62).toBeLessThan(ground + 1.01)
  })

  it("cannot walk through a wall, and jumps one block", () => {
    const camera = new PerspectiveCamera()
    const world = new VoxelWorld(camera)
    settle(world)
    const x = Math.floor(camera.position.x)
    const z = Math.floor(camera.position.z)
    const feet = Math.floor(camera.position.y - 1.62)
    // A wall three blocks high across the way forward (-z).
    const wall = []
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = 0; dy < 3; dy++) wall.push({ x: x + dx, y: feet + dy, z: z - 2, id: 8 })
    world.setBlocks(
      wall.map((b) => ({
        chunk: [b.x >> 5, b.y >> 5, b.z >> 5] as [number, number, number],
        index: (b.x & 31) + 32 * ((b.y & 31) + 32 * (b.z & 31)),
        id: b.id,
      })),
    )
    world.yaw = 0
    world.keys.add("KeyW")
    settle(world, 120)
    expect(camera.position.z).toBeGreaterThan(z - 1)

    world.keys.clear()
    const before = camera.position.y
    world.keys.add("Space")
    world.update(1 / 60)
    world.keys.clear()
    let top = before
    for (let i = 0; i < 60; i++) {
      world.update(1 / 60)
      top = Math.max(top, camera.position.y)
    }
    expect(top - before).toBeGreaterThan(1)
    expect(top - before).toBeLessThan(1.6)
  })
})
