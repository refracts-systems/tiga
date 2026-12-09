// The flat transfer form of a cluster DAG. Kept apart from dag.ts so the main
// thread can unpack a worker's result without loading meshoptimizer.
import type { ClusterDag, DagCluster } from "./dag.ts"

/** Cluster size limits; here rather than in dag.ts so the renderer can read them without meshoptimizer. */
export const CLUSTER_VERTICES = 64
export const CLUSTER_TRIANGLES = 124

/** Floats per cluster in a packed DAG: offset, count, level, error, sphere (4), parent error, parent sphere (4). */
const META = 14

/** A DAG as a few flat arrays, so a worker can hand it over without copying. */
export interface PackedDag {
  positions: Float32Array
  vertexBlock: Uint8Array
  indices: Uint32Array
  meta: Float32Array
  /** Level 0 clusters' triangle data, in cluster order. */
  triangleData: Uint16Array
  sourceTriangles: number
}

export function packDag(dag: ClusterDag): PackedDag {
  const total = dag.clusters.reduce((n, c) => n + c.indices.length, 0)
  const indices = new Uint32Array(total)
  const meta = new Float32Array(dag.clusters.length * META)
  const data: number[] = []
  let at = 0
  dag.clusters.forEach((c, i) => {
    indices.set(c.indices, at)
    meta.set(
      [at, c.indices.length, c.level, c.error, ...c.sphere, c.parentError, ...c.parentSphere],
      i * META,
    )
    at += c.indices.length
    if (c.triangleData) data.push(...c.triangleData)
  })
  return {
    positions: dag.positions,
    vertexBlock: dag.vertexBlock,
    indices,
    meta,
    triangleData: new Uint16Array(data),
    sourceTriangles: dag.sourceTriangles,
  }
}

export function unpackDag(packed: PackedDag): ClusterDag {
  const clusters: DagCluster[] = []
  let data = 0
  for (let i = 0; i < packed.meta.length; i += META) {
    const m = packed.meta
    const indices = packed.indices.subarray(m[i]!, m[i]! + m[i + 1]!)
    const cluster: DagCluster = {
      indices,
      level: m[i + 2]!,
      error: m[i + 3]!,
      sphere: [m[i + 4]!, m[i + 5]!, m[i + 6]!, m[i + 7]!],
      parentError: m[i + 8]!,
      parentSphere: [m[i + 9]!, m[i + 10]!, m[i + 11]!, m[i + 12]!],
    }
    if (cluster.level === 0) {
      cluster.triangleData = packed.triangleData.subarray(data, data + indices.length / 3)
      data += indices.length / 3
    }
    clusters.push(cluster)
  }
  return {
    positions: packed.positions,
    vertexBlock: packed.vertexBlock,
    clusters,
    sourceTriangles: packed.sourceTriangles,
  }
}

/** The buffers a packed DAG owns, for a transfer list. */
export const transferables = (p: PackedDag): ArrayBuffer[] =>
  [p.positions, p.vertexBlock, p.indices, p.meta, p.triangleData].map(
    (a) => a.buffer as ArrayBuffer,
  )
