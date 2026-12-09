// The pieces of the benchmark scenarios that need no GPU and no network:
// scripted camera paths, the convergence test, simulated editors, and edit
// latency tracking. scenarios.ts runs them against the live world.
import type { LoroDoc } from "loro-crdt"
import { blockKey, CHUNK, chunkKey, type Pose } from "../../worker/protocol.ts"
import { HOTBAR } from "./blocks.ts"
import { height, WATER } from "./terrain.ts"

/** Every scenario starts here, so runs on different visits compare. */
export const START = { x: 2048.5, z: 2048.5 } as const

/** Eye height above the ground at a column, never below the water. */
export const groundEye = (x: number, z: number): number =>
  Math.max(height(Math.floor(x), Math.floor(z)), WATER) + 2.6

/** The fixed start pose: standing at START, looking along +x and slightly down. */
export function startPose(): Pose {
  return {
    x: START.x,
    y: groundEye(START.x, START.z) + 6,
    z: START.z,
    yaw: -Math.PI / 2,
    pitch: -0.25,
  }
}

/** Blocks per second of the scripted flight. Faster than running, slower than the streaming radius per second. */
export const FLIGHT_SPEED = 24
/** Above the highest hill (about y 108). */
export const FLIGHT_ALTITUDE = 128

/**
 * The Flight + Stream path at `t` seconds: east along x at a fixed speed and
 * altitude, weaving along z, facing where it goes.
 */
export function flightPose(t: number): Pose {
  const x = START.x + FLIGHT_SPEED * t
  const z = START.z + 40 * Math.sin(t / 4)
  const dx = FLIGHT_SPEED
  const dz = 10 * Math.cos(t / 4)
  // yaw 0 looks along -z; -π/2 along +x.
  return { x, y: FLIGHT_ALTITUDE, z, yaw: Math.atan2(-dx, -dz), pitch: -0.3 }
}

export interface Progress {
  /** Chunks waiting for a greedy mesh. */
  pending: number
  meshed: number
  resident: number
  dagQueued: number
  dagInFlight: number
  /** The virtualized path is drawing (WebGPU, not switched off). */
  virtual: boolean
}

/**
 * The world has caught up: no chunk waits for a mesh, no DAG build is
 * queued or running, and on the virtualized path every meshed chunk is resident.
 */
export function converged(p: Progress): boolean {
  if (p.pending > 0 || p.dagQueued > 0 || p.dagInFlight > 0) return false
  return !p.virtual || p.resident >= p.meshed
}

/** A small seeded generator (mulberry32), so simulated edits repeat run to run. */
export function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface BlockChange {
  chunk: [number, number, number]
  index: number
  id: number
}

export interface EditArea {
  x: number
  z: number
  /** Half the side of the square the editors work in. */
  radius: number
}

export interface SimTick {
  changes: BlockChange[]
  /** Bytes of the Loro updates the editors produced this tick. */
  bytes: number
  /** Time to merge them into the shared doc, milliseconds. */
  mergeMs: number
}

/**
 * Simulated editors, each its own Loro peer, all working on the same area.
 * Their updates merge into one shared doc, as a room would merge them; none
 * of it goes over the network, so a benchmark run costs nothing on the server.
 * `Doc` is LoroDoc from whichever Loro build the caller loaded.
 */
export class SimEditors {
  readonly shared: LoroDoc
  #peers: Array<{ doc: LoroDoc; from: ReturnType<LoroDoc["oplogVersion"]>; debt: number }>
  #rand: () => number
  edits = 0
  bytes = 0

  constructor(
    Doc: new () => LoroDoc,
    count: number,
    /** Edits per second per editor. */
    readonly rate: number,
    seed = 1,
  ) {
    this.shared = new Doc()
    this.#rand = random(seed)
    this.#peers = Array.from({ length: count }, (_, i) => {
      const doc = new Doc()
      doc.setPeerId(BigInt(1000 + i))
      return { doc, from: doc.oplogVersion(), debt: 0 }
    })
  }

  /** Let `seconds` pass: each editor makes its share of edits in `area`. */
  step(seconds: number, area: EditArea): SimTick {
    const updates: Uint8Array[] = []
    const changes: BlockChange[] = []
    for (const peer of this.#peers) {
      peer.debt += this.rate * seconds
      let made = false
      while (peer.debt >= 1) {
        peer.debt -= 1
        const x = Math.floor(area.x + (this.#rand() * 2 - 1) * area.radius)
        const z = Math.floor(area.z + (this.#rand() * 2 - 1) * area.radius)
        const y = Math.max(height(x, z), WATER) + 1 + Math.floor(this.#rand() * 6)
        // One edit in four removes; removing air keeps the terrain as it was.
        const id = this.#rand() < 0.25 ? 0 : HOTBAR[Math.floor(this.#rand() * HOTBAR.length)]!
        peer.doc.getMap(chunkKey(x, y, z)).set(blockKey(x, y, z), id)
        changes.push({
          chunk: [Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)],
          index: Number(blockKey(x, y, z)),
          id,
        })
        made = true
      }
      if (!made) continue
      peer.doc.commit()
      const update = peer.doc.export({ mode: "update", from: peer.from })
      peer.from = peer.doc.oplogVersion()
      updates.push(update)
    }
    const start = performance.now()
    if (updates.length > 0) this.shared.importBatch(updates)
    const mergeMs = performance.now() - start
    const bytes = updates.reduce((n, u) => n + u.byteLength, 0)
    this.edits += changes.length
    this.bytes += bytes
    return { changes, bytes, mergeMs }
  }
}

/**
 * Times edits from the moment their chunk is marked dirty to its new greedy
 * mesh ("meshed") and to its DAG going resident in the GPU arena ("resident").
 */
export class EditLatency {
  meshed: number[] = []
  resident: number[] = []
  #dirty = new Map<string, number>()
  #waitingResident = new Map<string, number>()

  constructor(private readonly now: () => number = () => performance.now()) {}

  event(key: string, event: "dirty" | "meshed" | "resident"): void {
    const t = this.now()
    if (event === "dirty") {
      if (!this.#dirty.has(key)) this.#dirty.set(key, t)
    } else if (event === "meshed") {
      const since = this.#dirty.get(key)
      if (since === undefined) return
      this.#dirty.delete(key)
      this.meshed.push(t - since)
      this.#waitingResident.set(key, since)
    } else {
      const since = this.#waitingResident.get(key)
      if (since === undefined) return
      this.#waitingResident.delete(key)
      this.resident.push(t - since)
    }
  }
}
