// Greedy meshing of one 32³ chunk with per-vertex ambient occlusion.
//
// Neighbouring faces with the same block, direction and corner occlusion
// merge into one quad, so a flat field of grass is a handful of triangles
// instead of two per block face. Occlusion follows Mikola Lysenko's
// "Ambient occlusion for Minecraft-like worlds" (0fps.net, 2013): each corner
// darkens with the solid blocks beside it, and quads only merge when their
// corners match, which keeps the merge exact.
import { CHUNK } from "../../worker/protocol.ts"
import { tileFor } from "./tiles.ts"

/** Padded volume: the chunk plus a one-block border, so faces on the edge know their neighbour. */
export const PAD: number = CHUNK + 2
export const padIndex = (x: number, y: number, z: number): number =>
  x + 1 + (y + 1) * PAD + (z + 1) * PAD * PAD

export interface ChunkMesh {
  positions: Float32Array
  /** Light per vertex (face direction × occlusion), the same in r, g and b. */
  colors: Float32Array
  /** Texture coordinates in blocks: whole numbers at block edges, so the shader repeats the tile. */
  uvs: Float32Array
  /** The atlas tile of each vertex's face. */
  tiles: Float32Array
  indices: Uint32Array
  triangles: number
}

/** Light per face direction: +x, +y, +z, then -x, -y, -z. Top full, bottom half, sides between. */
const SHADE = [0.8, 1, 0.7, 0.8, 0.5, 0.7]
/** Light by occlusion level: 0 is a corner boxed in on both sides, 3 is open. */
const AO = [0.45, 0.62, 0.8, 1]

/** Water does not cast occlusion, so the shore stays bright. */
const solid = (id: number): boolean => id !== 0 && id !== 9

/**
 * Occlusion level (0 boxed in … 3 open) of one face corner, seen from the
 * empty cell `air` in front of the face; `su` and `sv` (±1) pick the corner
 * along the face's u and v axes.
 */
export function cornerLevel(
  volume: Uint8Array,
  air: readonly number[],
  u: number,
  v: number,
  su: number,
  sv: number,
): number {
  const at = (p: number[]): number => (solid(volume[padIndex(p[0]!, p[1]!, p[2]!)]!) ? 1 : 0)
  const side1 = [...air]
  side1[u]! += su
  const side2 = [...air]
  side2[v]! += sv
  const corner = [...side1]
  corner[v]! += sv
  const s1 = at(side1)
  const s2 = at(side2)
  return s1 && s2 ? 0 : 3 - (s1 + s2 + at(corner))
}

/** The diagonal to split a quad along, given its corner levels in quad order: the 0fps "flip" rule. */
export function quadTriangles(levels: readonly number[], front: boolean): number[] {
  const flip = levels[0]! + levels[2]! < levels[1]! + levels[3]!
  const tri = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3]
  return front ? tri : [tri[0]!, tri[2]!, tri[1]!, tri[3]!, tri[5]!, tri[4]!]
}

export function meshChunk(volume: Uint8Array): ChunkMesh {
  const positions: number[] = []
  const colors: number[] = []
  const uvs: number[] = []
  const tiles: number[] = []
  const indices: number[] = []
  const mask = new Int32Array(CHUNK * CHUNK)
  const x = [0, 0, 0]
  const q = [0, 0, 0]
  const get = (px: number, py: number, pz: number): number => volume[padIndex(px, py, pz)]!

  /**
   * Occlusion of a face's four corners, packed two bits each, looking from the
   * empty cell `air` in front of the face. Corners: (u-, v-), (u+, v-), (u+, v+), (u-, v+).
   */
  function occlusion(air: number[], u: number, v: number): number {
    let packed = 0
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const
    corners.forEach(([su, sv], i) => {
      packed |= cornerLevel(volume, air, u, v, su, sv) << (i * 2)
    })
    return packed
  }

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3
    const v = (d + 2) % 3
    q[0] = q[1] = q[2] = 0
    q[d] = 1
    for (x[d] = -1; x[d]! < CHUNK; x[d]!++) {
      // Which faces lie between slice x[d] and x[d] + 1, which way they point,
      // and how their corners are occluded. Positive keys face +d, negative -d.
      let n = 0
      for (x[v] = 0; x[v]! < CHUNK; x[v]!++) {
        for (x[u] = 0; x[u]! < CHUNK; x[u]!++, n++) {
          const a = get(x[0]!, x[1]!, x[2]!)
          const ahead = [x[0]! + q[0]!, x[1]! + q[1]!, x[2]! + q[2]!]
          const b = get(ahead[0]!, ahead[1]!, ahead[2]!)
          if (a !== 0 && b === 0 && x[d]! >= 0) mask[n] = a | (occlusion(ahead, u, v) << 8)
          else if (a === 0 && b !== 0 && x[d]! + 1 < CHUNK)
            mask[n] = -(b | (occlusion([...x], u, v) << 8))
          else mask[n] = 0
        }
      }
      x[d]!++
      // Grow each face into the widest, then tallest, rectangle of the same key.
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
    key: number,
  ): void {
    const id = key & 0xff
    const base = positions.length / 3
    const corners = [
      [p[0]!, p[1]!, p[2]!],
      [p[0]! + du[0]!, p[1]! + du[1]!, p[2]! + du[2]!],
      [p[0]! + du[0]! + dv[0]!, p[1]! + du[1]! + dv[1]!, p[2]! + du[2]! + dv[2]!],
      [p[0]! + dv[0]!, p[1]! + dv[1]!, p[2]! + dv[2]!],
    ]
    const shade = SHADE[front ? d : d + 3]!
    const tile = tileFor(id, d === 1 ? (front ? "top" : "bottom") : "side")
    const ao = [0, 1, 2, 3].map((i) => (key >> (8 + i * 2)) & 3)
    corners.forEach((corner, i) => {
      positions.push(corner[0]!, corner[1]!, corner[2]!)
      const light = shade * AO[ao[i]!]!
      colors.push(light, light, light)
      // Tops tile on x/z; sides tile with v up the y axis, so a texture's top row is the block's top.
      if (d === 1) uvs.push(corner[0]!, corner[2]!)
      else uvs.push(d === 0 ? corner[2]! : corner[0]!, corner[1]!)
      tiles.push(tile)
    })
    // Split along the diagonal whose corners are closer in light, or the
    // occlusion gradient shows the two triangles.
    for (const k of quadTriangles(ao, front)) indices.push(base + k)
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    uvs: new Float32Array(uvs),
    tiles: new Float32Array(tiles),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
  }
}
