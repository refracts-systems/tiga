// Cluster DAG of one chunk, for virtualized geometry (Nanite-style LOD).
//
// Level 0 cuts the full-detail source mesh into clusters of at most 124
// triangles. Each later level groups up to four neighbouring clusters,
// simplifies the group to half its triangles with every vertex another group
// also uses held still, and cuts the result into new clusters. Because the
// shared vertices never move, any mix of levels meets without cracks.
//
// Error and bounds belong to a group, not a cluster: every cluster made from
// group G carries G's error and sphere as its own, and every cluster G
// consumed carries them as its parent's. The renderer draws a cluster when
//   own error ≤ threshold < parent error
// (both projected to the screen), and siblings always agree.
//
// Level 0 clusters keep per-triangle data (block id and corner occlusion).
// Coarser levels lose it in simplification: they color from `vertexBlock`
// and draw without occlusion.
import { MeshoptClusterizer, MeshoptSimplifier } from "meshoptimizer"
import type { SourceMesh } from "./source.ts"

export { CLUSTER_TRIANGLES, CLUSTER_VERTICES } from "./packed.ts"
import { CLUSTER_TRIANGLES, CLUSTER_VERTICES } from "./packed.ts"
/** Clusters per group before simplifying. */
const GROUP = 4
/** A group that keeps more than this share of its triangles is done: its clusters become roots. */
const STALL = 0.85

/** x, y, z, radius. */
export type Sphere = [number, number, number, number]

export interface DagCluster {
  /** Triangles, as indices into the source mesh's vertices. */
  indices: Uint32Array
  level: number
  error: number
  sphere: Sphere
  /** Infinity for a root: nothing coarser replaces it. */
  parentError: number
  parentSphere: Sphere
  /**
   * Level 0 only, one entry per triangle: block id in the low byte, then the
   * occlusion level (0–3) of its corners in index order, two bits each.
   */
  triangleData?: Uint16Array
}

export interface ClusterDag {
  positions: Float32Array
  vertexBlock: Uint8Array
  clusters: DagCluster[]
  sourceTriangles: number
}

/** Resolves once meshoptimizer's wasm is ready, in a page, a worker or Node. */
export function dagReady(): Promise<void> {
  return Promise.all([MeshoptClusterizer.ready, MeshoptSimplifier.ready]).then(() => undefined)
}

/** The smallest-ish sphere holding all `spheres` (Ritter-style: centroid, then the farthest reach). */
export function enclose(spheres: readonly Sphere[]): Sphere {
  let cx = 0
  let cy = 0
  let cz = 0
  for (const s of spheres) {
    cx += s[0]
    cy += s[1]
    cz += s[2]
  }
  cx /= spheres.length
  cy /= spheres.length
  cz /= spheres.length
  let r = 0
  for (const s of spheres) r = Math.max(r, Math.hypot(s[0] - cx, s[1] - cy, s[2] - cz) + s[3])
  return [cx, cy, cz, r]
}

function boundsOf(indices: Uint32Array, positions: Float32Array): Sphere {
  const b = MeshoptClusterizer.computeClusterBounds(indices, positions, 3)
  return [b.centerX, b.centerY, b.centerZ, b.radius]
}

/** Cut a triangle list into clusters; returns each cluster's triangles as source vertex indices. */
function clusterize(indices: Uint32Array, positions: Float32Array): Uint32Array[] {
  const buffers = MeshoptClusterizer.buildMeshlets(
    indices,
    positions,
    3,
    CLUSTER_VERTICES,
    CLUSTER_TRIANGLES,
  )
  const out: Uint32Array[] = []
  for (let i = 0; i < buffers.meshletCount; i++) {
    const m = MeshoptClusterizer.extractMeshlet(buffers, i)
    const tri = new Uint32Array(m.triangles.length)
    for (let k = 0; k < m.triangles.length; k++) tri[k] = m.vertices[m.triangles[k]!]!
    out.push(tri)
  }
  return out
}

const triangleKey = (a: number, b: number, c: number): string => {
  const s = [a, b, c].toSorted((x, y) => x - y)
  return `${s[0]},${s[1]},${s[2]}`
}

export function buildDag(source: SourceMesh): ClusterDag {
  const { positions } = source
  const vertexCount = positions.length / 3
  const clusters: DagCluster[] = []
  const triangles = source.indices.length / 3
  if (triangles === 0)
    return { positions, vertexBlock: source.vertexBlock, clusters, sourceTriangles: 0 }

  // Welded voxel faces never repeat a vertex triple, so it identifies the source triangle.
  const sourceOf = new Map<string, number>()
  for (let t = 0; t < triangles; t++) {
    const i = t * 3
    sourceOf.set(triangleKey(source.indices[i]!, source.indices[i + 1]!, source.indices[i + 2]!), t)
  }
  /** The source data of a triangle, with its corner levels reordered to match the vertex order given. */
  const dataFor = (a: number, b: number, c: number): number => {
    const t = sourceOf.get(triangleKey(a, b, c))!
    const d = source.triangleData[t]!
    const level = (v: number): number => {
      const k = [0, 1, 2].find((j) => source.indices[t * 3 + j] === v)!
      return (d >> (8 + k * 2)) & 3
    }
    return (d & 0xff) | (level(a) << 8) | (level(b) << 10) | (level(c) << 12)
  }

  let frontier: number[] = []
  for (const indices of clusterize(source.indices, positions)) {
    const data = new Uint16Array(indices.length / 3)
    for (let t = 0; t < data.length; t++) {
      data[t] = dataFor(indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!)
    }
    frontier.push(clusters.length)
    clusters.push({
      indices,
      level: 0,
      error: 0,
      sphere: boundsOf(indices, positions),
      parentError: Infinity,
      parentSphere: [0, 0, 0, 0],
      triangleData: data,
    })
  }

  const noAttributes = new Float32Array(0)
  const lock = new Uint8Array(vertexCount)
  // Which live clusters use each vertex: the frontier, plus roots of groups
  // that stopped shrinking, whose vertices must stay put for their neighbours.
  const users = new Map<number, number[]>()
  const stalled: number[] = []
  let open = new Set<number>()

  for (let level = 1; frontier.length > 1; level++) {
    users.clear()
    open = new Set(frontier)
    for (const id of [...frontier, ...stalled]) {
      for (const v of new Set(clusters[id]!.indices)) {
        const list = users.get(v)
        if (list) list.push(id)
        else users.set(v, [id])
      }
    }
    const next: number[] = []
    const taken = new Set<number>()
    for (const seed of frontier) {
      if (taken.has(seed)) continue
      const group = growGroup(seed, taken)
      const made = simplifyGroup(group, level)
      next.push(...made)
    }
    if (next.length === 0 || next.length >= frontier.length) break
    frontier = next
  }

  /** Greedy grouping: keep adding the free neighbour that shares the most vertices with the group. */
  function growGroup(seed: number, taken: Set<number>): number[] {
    const group = [seed]
    taken.add(seed)
    while (group.length < GROUP) {
      const shared = new Map<number, number>()
      for (const id of group) {
        for (const v of new Set(clusters[id]!.indices)) {
          for (const other of users.get(v) ?? []) {
            if (open.has(other) && !taken.has(other))
              shared.set(other, (shared.get(other) ?? 0) + 1)
          }
        }
      }
      let best = -1
      let most = 0
      for (const [id, count] of shared) {
        if (count > most) {
          best = id
          most = count
        }
      }
      if (best < 0) break
      group.push(best)
      taken.add(best)
    }
    return group
  }

  /** Simplify one group; returns the new clusters, or none when the group would not shrink. */
  function simplifyGroup(group: number[], level: number): number[] {
    const merged = new Uint32Array(group.reduce((n, id) => n + clusters[id]!.indices.length, 0))
    let at = 0
    const inGroup = new Set(group)
    for (const id of group) {
      merged.set(clusters[id]!.indices, at)
      at += clusters[id]!.indices.length
    }
    // Hold every vertex some cluster outside the group also uses.
    const locked: number[] = []
    for (const v of new Set(merged)) {
      if ((users.get(v) ?? []).some((other) => !inGroup.has(other))) {
        lock[v] = 1
        locked.push(v)
      }
    }
    const target = Math.floor(merged.length / 6) * 3
    const [simplified, error] = MeshoptSimplifier.simplifyWithAttributes(
      merged,
      positions,
      3,
      noAttributes,
      0,
      [],
      lock,
      target,
      Number.MAX_VALUE,
      ["LockBorder", "Sparse", "ErrorAbsolute"],
    )
    for (const v of locked) lock[v] = 0
    if (simplified.length === 0 || simplified.length > merged.length * STALL) {
      stalled.push(...group)
      return []
    }

    const children = group.map((id) => clusters[id]!)
    const groupError = Math.max(error, ...children.map((c) => c.error))
    const groupSphere = enclose(children.map((c) => c.sphere))
    for (const child of children) {
      child.parentError = groupError
      child.parentSphere = groupSphere
    }
    const made: number[] = []
    for (const indices of clusterize(simplified, positions)) {
      made.push(clusters.length)
      clusters.push({
        indices,
        level,
        error: groupError,
        sphere: groupSphere,
        parentError: Infinity,
        parentSphere: [0, 0, 0, 0],
      })
    }
    return made
  }

  return { positions, vertexBlock: source.vertexBlock, clusters, sourceTriangles: triangles }
}

/**
 * The clusters to draw at an error threshold, ignoring the camera: own error
 * at most `threshold`, parent error above it. The renderer does the same test
 * with errors projected to pixels; this form is for tests and debugging.
 */
export function cut(dag: ClusterDag, threshold: number): DagCluster[] {
  return dag.clusters.filter((c) => c.error <= threshold && c.parentError > threshold)
}
