// Greedy meshing of one 32³ chunk: neighbouring faces with the same block and
// direction merge into one quad, so a flat field of grass is a handful of
// triangles instead of two per block face.
import { CHUNK } from "../../worker/protocol.ts"
import { COLORS } from "./blocks.ts"

/** Padded volume: the chunk plus a one-block border, so faces on the edge know their neighbour. */
export const PAD: number = CHUNK + 2
export const padIndex = (x: number, y: number, z: number): number =>
  x + 1 + (y + 1) * PAD + (z + 1) * PAD * PAD

export interface ChunkMesh {
  positions: Float32Array
  colors: Float32Array
  indices: Uint32Array
  triangles: number
}

/** Light per face direction: +x, +y, +z, then -x, -y, -z. */
const SHADE = [0.8, 1, 0.68, 0.76, 0.55, 0.64]

export function meshChunk(volume: Uint8Array): ChunkMesh {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const mask = new Int16Array(CHUNK * CHUNK)
  const x = [0, 0, 0]
  const q = [0, 0, 0]
  const at = (p: number[]): number => volume[padIndex(p[0]!, p[1]!, p[2]!)]!

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3
    const v = (d + 2) % 3
    q[0] = q[1] = q[2] = 0
    q[d] = 1
    for (x[d] = -1; x[d]! < CHUNK; x[d]!++) {
      // Which faces lie between slice x[d] and x[d] + 1, and which way they point.
      let n = 0
      for (x[v] = 0; x[v]! < CHUNK; x[v]!++) {
        for (x[u] = 0; x[u]! < CHUNK; x[u]!++, n++) {
          const a = at(x)
          const b = volume[padIndex(x[0]! + q[0]!, x[1]! + q[1]!, x[2]! + q[2]!)]!
          mask[n] =
            a !== 0 && b === 0 && x[d]! >= 0 ? a : a === 0 && b !== 0 && x[d]! + 1 < CHUNK ? -b : 0
        }
      }
      x[d]!++
      // Grow each face into the widest, then tallest, rectangle of the same kind.
      n = 0
      for (let j = 0; j < CHUNK; j++) {
        for (let i = 0; i < CHUNK;) {
          const c = mask[n]!
          if (c === 0) {
            i++
            n++
            continue
          }
          let w = 1
          while (i + w < CHUNK && mask[n + w] === c) w++
          let h = 1
          grow: for (; j + h < CHUNK; h++) {
            for (let k = 0; k < w; k++) if (mask[n + k + h * CHUNK] !== c) break grow
          }
          x[u] = i
          x[v] = j
          const du = [0, 0, 0]
          const dv = [0, 0, 0]
          du[u] = w
          dv[v] = h
          quad(x, du, dv, c > 0, d, Math.abs(c))
          for (let l = 0; l < h; l++) for (let k = 0; k < w; k++) mask[n + k + l * CHUNK] = 0
          i += w
          n += w
        }
      }
      x[d]!--
    }
  }

  function quad(
    p: number[],
    du: number[],
    dv: number[],
    front: boolean,
    d: number,
    id: number,
  ): void {
    const base = positions.length / 3
    const corners = [
      [p[0]!, p[1]!, p[2]!],
      [p[0]! + du[0]!, p[1]! + du[1]!, p[2]! + du[2]!],
      [p[0]! + du[0]! + dv[0]!, p[1]! + du[1]! + dv[1]!, p[2]! + du[2]! + dv[2]!],
      [p[0]! + dv[0]!, p[1]! + dv[1]!, p[2]! + dv[2]!],
    ]
    const [r, g, b] = COLORS[id] ?? [1, 0, 1]
    const shade = SHADE[front ? d : d + 3]!
    for (const corner of corners) {
      positions.push(corner[0]!, corner[1]!, corner[2]!)
      colors.push(r * shade, g * shade, b * shade)
    }
    if (front) indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
  }
}
