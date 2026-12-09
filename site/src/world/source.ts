// The full-detail source mesh of one chunk, the input of the cluster DAG:
// two triangles per visible block face, no merging. Vertices are welded by
// position (one per lattice point), so the simplifier sees one connected
// surface; what a face looks like (its block and corner occlusion) is kept
// per triangle instead of per vertex.
import { CHUNK } from "../../worker/protocol.ts"
import { cornerLevel, padIndex, quadTriangles } from "./mesher.ts"

export interface SourceMesh {
  /** Chunk-local lattice points, xyz. */
  positions: Float32Array
  /** Per vertex: the block of a face using it (tops win), for coarse levels that lost per-triangle data. */
  vertexBlock: Uint8Array
  indices: Uint32Array
  /**
   * Per triangle: block id in the low byte, then the occlusion (0–3) of its
   * three corners, two bits each.
   */
  triangleData: Uint16Array
}

const LATTICE = CHUNK + 1

export function buildSource(volume: Uint8Array): SourceMesh {
  const vertexOf = new Int32Array(LATTICE ** 3).fill(-1)
  const positions: number[] = []
  const vertexBlock: number[] = []
  const vertexTop: boolean[] = []
  const indices: number[] = []
  const triangleData: number[] = []
  const get = (x: number, y: number, z: number): number => volume[padIndex(x, y, z)]!

  const vertex = (x: number, y: number, z: number, id: number, top: boolean): number => {
    const key = x + LATTICE * (y + LATTICE * z)
    let index = vertexOf[key]!
    if (index < 0) {
      index = positions.length / 3
      vertexOf[key] = index
      positions.push(x, y, z)
      vertexBlock.push(id)
      vertexTop.push(top)
    } else if (top && !vertexTop[index]) {
      vertexBlock[index] = id
      vertexTop[index] = true
    }
    return index
  }

  for (let z = 0; z < CHUNK; z++) {
    for (let y = 0; y < CHUNK; y++) {
      for (let x = 0; x < CHUNK; x++) {
        const id = get(x, y, z)
        if (id === 0) continue
        for (let d = 0; d < 3; d++) {
          for (const sign of [1, -1]) {
            const n = [0, 0, 0]
            n[d] = sign
            const air = [x + n[0]!, y + n[1]!, z + n[2]!]
            if (get(air[0]!, air[1]!, air[2]!) !== 0) continue
            face(x, y, z, d, sign, id, air)
          }
        }
      }
    }
  }

  function face(
    x: number,
    y: number,
    z: number,
    d: number,
    sign: number,
    id: number,
    air: number[],
  ): void {
    const u = (d + 1) % 3
    const v = (d + 2) % 3
    const origin = [x, y, z]
    if (sign > 0) origin[d]! += 1
    const corners: number[] = []
    const ao: number[] = []
    for (const [cu, cv] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const p = [...origin]
      p[u]! += cu
      p[v]! += cv
      corners.push(vertex(p[0]!, p[1]!, p[2]!, id, d === 1 && sign > 0))
      ao.push(cornerLevel(volume, air, u, v, cu ? 1 : -1, cv ? 1 : -1))
    }
    // Same diagonal and winding as the greedy mesher.
    const order = quadTriangles(ao, sign > 0)
    for (let t = 0; t < 6; t += 3) {
      const k = [order[t]!, order[t + 1]!, order[t + 2]!]
      for (const c of k) indices.push(corners[c]!)
      triangleData.push(id | (ao[k[0]!]! << 8) | (ao[k[1]!]! << 10) | (ao[k[2]!]! << 12))
    }
  }

  return {
    positions: new Float32Array(positions),
    vertexBlock: new Uint8Array(vertexBlock),
    indices: new Uint32Array(indices),
    triangleData: new Uint16Array(triangleData),
  }
}
