// The GPU arena: fixed-size storage buffers that hold every resident chunk's
// cluster DAG, so one compute pass and one indirect draw cover the world.
//
//   vertices   vec4 per vertex: world x, y, z, and the vertex's block id
//   indices    u32 per corner: an index into vertices
//   triangles  u32 per triangle (indices / 3): level 0 data (block id, corner
//              occlusion) with bit 16 set, or 0 for coarser levels
//   clusters   3 × vec4 per cluster: sphere; parent sphere; error, parent
//              error, first index, triangle count (0 marks a free slot)
//
// Each chunk takes one range in each buffer. Writes go through update ranges,
// so an insert uploads only its own bytes.
import { StorageBufferAttribute } from "three/webgpu"
import { RangeAllocator } from "./allocator.ts"
import type { ClusterDag } from "./dag.ts"

export interface ArenaLimits {
  vertices: number
  indices: number
  clusters: number
}

/** About 60 MB of GPU memory: room for several hundred chunks at every level. */
export const DEFAULT_LIMITS: ArenaLimits = {
  vertices: 1 << 20,
  indices: 8 << 20,
  clusters: 1 << 16,
}

/** The parent error of a root. Finite, and tested for directly: shaders never do arithmetic on it. */
export const NO_PARENT: number = 3e38
/** Set in a triangle's entry when it carries level 0 data. */
export const LEVEL0: number = 1 << 16

interface Entry {
  vertices: number
  vertexCount: number
  indices: number
  indexCount: number
  clusters: number
  clusterCount: number
  triangles: number
}

export interface ArenaStats {
  chunks: number
  clusters: number
  /** Triangles stored across every level. */
  triangles: number
  /** Full-detail triangles of the resident chunks. */
  sourceTriangles: number
  bytes: number
  capacityBytes: number
  /** Chunks that did not fit and stay on the greedy mesh. */
  rejected: number
}

export class ClusterArena {
  readonly limits: ArenaLimits
  readonly vertices: StorageBufferAttribute
  readonly indices: StorageBufferAttribute
  readonly triangles: StorageBufferAttribute
  readonly clusters: StorageBufferAttribute
  #vertexAlloc: RangeAllocator
  #indexAlloc: RangeAllocator
  #clusterAlloc: RangeAllocator
  #entries = new Map<string, Entry & { source: number }>()
  #rejected = 0

  constructor(limits: ArenaLimits = DEFAULT_LIMITS) {
    this.limits = limits
    this.vertices = new StorageBufferAttribute(new Float32Array(limits.vertices * 4), 4)
    this.indices = new StorageBufferAttribute(new Uint32Array(limits.indices), 1)
    this.triangles = new StorageBufferAttribute(new Uint32Array(Math.ceil(limits.indices / 3)), 1)
    this.clusters = new StorageBufferAttribute(new Float32Array(limits.clusters * 12), 4)
    this.#vertexAlloc = new RangeAllocator(limits.vertices)
    this.#indexAlloc = new RangeAllocator(limits.indices)
    this.#clusterAlloc = new RangeAllocator(limits.clusters)
  }

  /** One past the highest cluster slot in use: how far the cull pass has to look. */
  get clusterEnd(): number {
    return this.#clusterAlloc.end
  }

  has(key: string): boolean {
    return this.#entries.has(key)
  }

  /** Store `dag` (chunk-local positions) at `origin`. False when it does not fit; nothing is stored then. */
  insert(key: string, origin: readonly [number, number, number], dag: ClusterDag): boolean {
    this.remove(key)
    const vertexCount = dag.positions.length / 3
    const indexCount = dag.clusters.reduce((n, c) => n + c.indices.length, 0)
    const clusterCount = dag.clusters.length
    if (clusterCount === 0) return false
    const v = this.#vertexAlloc.alloc(vertexCount)
    const i = v < 0 ? -1 : this.#indexAlloc.alloc(indexCount)
    const c = i < 0 ? -1 : this.#clusterAlloc.alloc(clusterCount)
    if (c < 0) {
      if (v >= 0) this.#vertexAlloc.free(v, vertexCount)
      if (i >= 0) this.#indexAlloc.free(i, indexCount)
      this.#rejected++
      return false
    }
    const [ox, oy, oz] = origin

    const vertices = this.vertices.array as Float32Array
    for (let k = 0; k < vertexCount; k++) {
      vertices[(v + k) * 4] = dag.positions[k * 3]! + ox
      vertices[(v + k) * 4 + 1] = dag.positions[k * 3 + 1]! + oy
      vertices[(v + k) * 4 + 2] = dag.positions[k * 3 + 2]! + oz
      vertices[(v + k) * 4 + 3] = dag.vertexBlock[k]!
    }
    const indices = this.indices.array as Uint32Array
    const triangles = this.triangles.array as Uint32Array
    const clusters = this.clusters.array as Float32Array
    let at = i
    dag.clusters.forEach((cluster, n) => {
      for (let k = 0; k < cluster.indices.length; k++) indices[at + k] = cluster.indices[k]! + v
      const count = cluster.indices.length / 3
      for (let t = 0; t < count; t++) {
        triangles[at / 3 + t] = cluster.triangleData ? cluster.triangleData[t]! | LEVEL0 : 0
      }
      const [sx, sy, sz, sr] = cluster.sphere
      const [px, py, pz, pr] = cluster.parentSphere
      const root = cluster.parentError === Infinity
      clusters.set(
        [
          sx + ox,
          sy + oy,
          sz + oz,
          sr,
          root ? sx + ox : px + ox,
          root ? sy + oy : py + oy,
          root ? sz + oz : pz + oz,
          root ? sr : pr,
          cluster.error,
          root ? NO_PARENT : cluster.parentError,
          at,
          count,
        ],
        (c + n) * 12,
      )
      at += cluster.indices.length
    })

    this.vertices.addUpdateRange(v * 4, vertexCount * 4)
    this.vertices.needsUpdate = true
    this.indices.addUpdateRange(i, indexCount)
    this.indices.needsUpdate = true
    this.triangles.addUpdateRange(i / 3, indexCount / 3)
    this.triangles.needsUpdate = true
    this.clusters.addUpdateRange(c * 12, clusterCount * 12)
    this.clusters.needsUpdate = true
    this.#entries.set(key, {
      vertices: v,
      vertexCount,
      indices: i,
      indexCount,
      clusters: c,
      clusterCount,
      triangles: indexCount / 3,
      source: dag.sourceTriangles,
    })
    return true
  }

  remove(key: string): void {
    const entry = this.#entries.get(key)
    if (!entry) return
    this.#entries.delete(key)
    this.#vertexAlloc.free(entry.vertices, entry.vertexCount)
    this.#indexAlloc.free(entry.indices, entry.indexCount)
    this.#clusterAlloc.free(entry.clusters, entry.clusterCount)
    // A zero triangle count marks the slots free for the cull pass.
    const clusters = this.clusters.array as Float32Array
    for (let n = 0; n < entry.clusterCount; n++) clusters[(entry.clusters + n) * 12 + 11] = 0
    this.clusters.addUpdateRange(entry.clusters * 12, entry.clusterCount * 12)
    this.clusters.needsUpdate = true
  }

  stats(): ArenaStats {
    let clusters = 0
    let triangles = 0
    let sourceTriangles = 0
    for (const e of this.#entries.values()) {
      clusters += e.clusterCount
      triangles += e.triangles
      sourceTriangles += e.source
    }
    const bytes =
      this.#vertexAlloc.used * 16 +
      this.#indexAlloc.used * 4 +
      (this.#indexAlloc.used / 3) * 4 +
      this.#clusterAlloc.used * 48
    const capacityBytes =
      this.limits.vertices * 16 +
      this.limits.indices * 4 +
      Math.ceil(this.limits.indices / 3) * 4 +
      this.limits.clusters * 48
    return {
      chunks: this.#entries.size,
      clusters,
      triangles,
      sourceTriangles,
      bytes,
      capacityBytes,
      rejected: this.#rejected,
    }
  }
}

export interface View {
  /** Camera position. */
  eye: readonly [number, number, number]
  /** Frustum planes as (normal, constant); a point p is inside when n·p + d ≥ 0 for all. */
  planes: readonly (readonly [number, number, number, number])[]
  /** Pixels per world unit at distance 1: viewport height / (2 tan(fov / 2)). */
  pixelScale: number
  /** Allowed error on screen, pixels. */
  threshold: number
}

/** Screen error, in pixels, of `error` world units on a sphere seen from `eye`. */
export function projectedError(
  error: number,
  sphere: ArrayLike<number>,
  at: number,
  view: View,
): number {
  const dx = sphere[at]! - view.eye[0]
  const dy = sphere[at + 1]! - view.eye[1]
  const dz = sphere[at + 2]! - view.eye[2]
  const distance = Math.max(Math.hypot(dx, dy, dz) - sphere[at + 3]!, 0.1)
  return (error * view.pixelScale) / distance
}

/**
 * The cluster slots to draw: the CPU twin of the cull compute shader, for
 * tests and for checking the GPU's answer.
 */
export function selectClusters(arena: ClusterArena, view: View): number[] {
  const data = arena.clusters.array as Float32Array
  const out: number[] = []
  for (let slot = 0; slot < arena.clusterEnd; slot++) {
    const at = slot * 12
    if (data[at + 11] === 0) continue
    if (projectedError(data[at + 8]!, data, at, view) > view.threshold) continue
    const root = data[at + 9]! >= NO_PARENT
    if (!root && projectedError(data[at + 9]!, data, at + 4, view) <= view.threshold) continue
    const r = data[at + 3]!
    if (
      view.planes.some(
        (p) => p[0] * data[at]! + p[1] * data[at + 1]! + p[2] * data[at + 2]! + p[3] < -r,
      )
    )
      continue
    out.push(slot)
  }
  return out
}
