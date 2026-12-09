import { LoroDoc } from "loro-crdt"
import { describe, expect, it } from "vitest"
import { blockKey, chunkKey, WORLD } from "../worker/protocol.ts"
import {
  converged,
  EditLatency,
  FLIGHT_ALTITUDE,
  FLIGHT_SPEED,
  flightPose,
  random,
  SimEditors,
  START,
  startPose,
} from "../src/world/bench.ts"
import { frameReport, summarize } from "../src/world/measure.ts"
import { height } from "../src/world/terrain.ts"

describe("flight path", () => {
  it("moves at a fixed speed, stays in the world, and above the hills", () => {
    for (let t = 0; t < 30; t += 0.25) {
      const a = flightPose(t)
      const b = flightPose(t + 0.01)
      const speed = Math.hypot(b.x - a.x, b.z - a.z) / 0.01
      expect(speed).toBeGreaterThanOrEqual(FLIGHT_SPEED)
      expect(speed).toBeLessThan(FLIGHT_SPEED * 1.1)
      expect(a.x).toBeLessThan(WORLD.x - 1)
      expect(a.y).toBe(FLIGHT_ALTITUDE)
      expect(height(Math.floor(a.x), Math.floor(a.z))).toBeLessThan(FLIGHT_ALTITUDE - 4)
    }
  })

  it("faces where it goes", () => {
    const a = flightPose(3)
    const b = flightPose(3.01)
    const forward = [-Math.sin(a.yaw), -Math.cos(a.yaw)]
    const move = [b.x - a.x, b.z - a.z]
    const cos = (forward[0]! * move[0]! + forward[1]! * move[1]!) / Math.hypot(move[0]!, move[1]!)
    expect(cos).toBeGreaterThan(0.999)
  })

  it("starts every run from the same pose", () => {
    expect(startPose()).toEqual(startPose())
    expect(startPose().x).toBe(START.x)
  })
})

describe("converged", () => {
  const done = { pending: 0, meshed: 40, resident: 40, dagQueued: 0, dagInFlight: 0, virtual: true }
  it("waits for meshes, DAG builds and residency", () => {
    expect(converged(done)).toBe(true)
    expect(converged({ ...done, pending: 1 })).toBe(false)
    expect(converged({ ...done, dagQueued: 2 })).toBe(false)
    expect(converged({ ...done, dagInFlight: 1 })).toBe(false)
    expect(converged({ ...done, resident: 39 })).toBe(false)
    expect(converged({ ...done, resident: 0, virtual: false })).toBe(true)
  })
})

describe("SimEditors", () => {
  it("makes the asked number of edits, merges them, and repeats with a seed", () => {
    const area = { x: 2048, z: 2048, radius: 8 }
    const sim = new SimEditors(LoroDoc, 10, 5, 7)
    let changes = 0
    for (let i = 0; i < 20; i++) changes += sim.step(0.1, area).changes.length
    expect(changes).toBe(10 * 5 * 2)
    expect(sim.edits).toBe(changes)
    expect(sim.bytes).toBeGreaterThan(0)

    const again = new SimEditors(LoroDoc, 10, 5, 7)
    for (let i = 0; i < 20; i++) again.step(0.1, area)
    expect(again.shared.toJSON()).toEqual(sim.shared.toJSON())
  })

  it("edits inside the area, above the ground, with room keys", () => {
    const sim = new SimEditors(LoroDoc, 4, 10, 3)
    const { changes } = sim.step(1, { x: 1000, z: 3000, radius: 6 })
    expect(changes.length).toBe(40)
    const keys = Object.keys(sim.shared.toJSON() as object)
    for (const c of changes) {
      expect(c.chunk[0]).toBeGreaterThanOrEqual(Math.floor((1000 - 6) / 32))
      expect(c.chunk[0]).toBeLessThanOrEqual(Math.floor((1000 + 6) / 32))
      expect(keys).toContain(`c:${c.chunk.join(",")}`)
    }
    expect(chunkKey(1000, 50, 3000)).toMatch(/^c:/)
    expect(Number(blockKey(1, 1, 1))).toBe(1 + 32 + 1024)
  })
})

describe("EditLatency", () => {
  it("times dirty → meshed → resident per chunk", () => {
    let now = 0
    const latency = new EditLatency(() => now)
    latency.event("a", "dirty")
    now = 5
    latency.event("a", "dirty")
    now = 12
    latency.event("a", "meshed")
    latency.event("b", "meshed")
    now = 50
    latency.event("a", "resident")
    latency.event("a", "resident")
    expect(latency.meshed).toEqual([12])
    expect(latency.resident).toEqual([50])
  })
})

describe("measure", () => {
  it("summarizes frames and counts hitches", () => {
    const report = frameReport([
      { interval: 16, cpu: 2, gpu: undefined },
      { interval: 17, cpu: 3, gpu: undefined },
      { interval: 50, cpu: 4, gpu: undefined },
    ])
    expect(report.hitches).toBe(1)
    expect(report.gpu).toBeNull()
    expect(report.fps).toBeCloseTo(3000 / 83)
    expect(summarize([3, 1, 2]).p50).toBe(2)
    expect(random(1)()).toBe(random(1)())
  })
})
