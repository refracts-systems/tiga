// Block textures: 16 × 16 pixel tiles drawn here from noise (no image files,
// no assets from other games), in one 256 × 16 atlas. The material repeats a
// tile once per block across a greedy quad.
import { attribute, dFdx, dFdy, float, fract, texture, vec2, vertexColor } from "three/tsl"
import { SLOTS, TILE } from "./tiles.ts"
import {
  DataTexture,
  MeshBasicNodeMaterial,
  NearestFilter,
  NearestMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three/webgpu"

const SIZE = 16

type RGB = [number, number, number]

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x + 31 * seed, 0x27d4eb2d) ^ Math.imul(y + 17 * seed, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k]

/** One pixel of a tile, in sRGB 0–255. Row 0 is the top of the tile. */
function pixel(tile: number, x: number, y: number): RGB {
  const n = hash(x, y, tile)
  const grass: RGB = [96, 168, 72]
  const dirt: RGB = [134, 96, 67]
  switch (tile) {
    case TILE.grassTop:
      return scale(grass, 0.82 + n * 0.3)
    case TILE.grassSide: {
      // A ragged strip of grass over dirt.
      const edge = 3 + Math.floor(hash(x, 0, 99) * 2.5)
      return y < edge ? scale(grass, 0.82 + n * 0.25) : scale(dirt, 0.82 + n * 0.28)
    }
    case TILE.dirt:
      return scale(n > 0.93 ? [110, 78, 54] : dirt, 0.84 + hash(x >> 1, y >> 1, 7) * 0.28)
    case TILE.stone: {
      const blotch = hash(x >> 2, y >> 1, 5) > 0.7 ? 0.82 : 1
      return scale([128, 128, 132], (0.8 + n * 0.28) * blotch)
    }
    case TILE.sand:
      return scale([219, 206, 152], 0.9 + n * 0.14)
    case TILE.woodSide: {
      const stripe = x % 4 === 0 ? 0.78 : 1
      return scale([116, 86, 52], (0.86 + hash(x, y >> 2, 3) * 0.2) * stripe)
    }
    case TILE.woodTop: {
      const r = Math.hypot(x - 7.5, y - 7.5)
      const ring = Math.floor(r) % 3 === 0 ? 0.8 : 1
      return r > 7 ? [100, 74, 44] : scale([170, 136, 88], ring * (0.92 + n * 0.12))
    }
    case TILE.leaves:
      return n > 0.82 ? [36, 74, 32] : scale([62, 128, 50], 0.8 + n * 0.35)
    case TILE.glass: {
      const frame = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1
      const streak = (x + y === 5 || x + y === 6 || x + y === 11) && x > 1 && y > 1
      return frame ? [205, 230, 240] : streak ? [238, 248, 252] : [160, 205, 225]
    }
    case TILE.brick: {
      const row = Math.floor(y / 4)
      const mortar = y % 4 === 3 || (x + (row % 2) * 4) % 8 === 7
      return mortar ? [196, 188, 176] : scale([156, 74, 58], 0.86 + n * 0.22)
    }
    case TILE.water:
      return mix([50, 96, 190], [72, 124, 214], hash(x >> 1, y, 11) * (0.6 + 0.4 * n))
    default:
      return [255, 0, 255]
  }
}

/** A TSL node of any type: the typings cannot follow swizzles and math across helpers. */
// oxlint-disable-next-line typescript/no-explicit-any
export type TslNode = any

let shared: DataTexture | undefined
/** The block atlas, made once and shared by both materials. */
export function atlas(): DataTexture {
  if (shared) return shared
  const width = SIZE * SLOTS
  const data = new Uint8Array(width * SIZE * 4)
  for (let tile = 0; tile < SLOTS; tile++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const [r, g, b] = pixel(tile, x, y)
        const at = (y * width + tile * SIZE + x) * 4
        data[at] = Math.max(0, Math.min(255, Math.round(r)))
        data[at + 1] = Math.max(0, Math.min(255, Math.round(g)))
        data[at + 2] = Math.max(0, Math.min(255, Math.round(b)))
        data[at + 3] = 255
      }
    }
  }
  const map = new DataTexture(data, width, SIZE)
  map.colorSpace = SRGBColorSpace
  map.magFilter = NearestFilter
  map.minFilter = NearestMipmapLinearFilter
  map.wrapS = map.wrapT = RepeatWrapping
  map.generateMipmaps = true
  map.needsUpdate = true
  shared = map
  return map
}

/**
 * The atlas color at block coordinates `blockUv` (whole numbers at block
 * edges) in tile `tile`. fract() repeats the tile per block; v flips so the
 * tile's row 0 sits at the block's top.
 */
export function tileColor(map: DataTexture, uv: TslNode, tile: TslNode, lod?: TslNode): TslNode {
  const local = vec2(fract(uv.x), float(1).sub(fract(uv.y)))
  const inset = local.mul(0.996).add(0.002)
  const atlasUv = vec2(inset.x.add(tile).div(SLOTS), inset.y)
  // A caller without screen derivatives (a full-screen resolve pass) gives the level itself.
  if (lod !== undefined) return texture(map, atlasUv).level(lod).rgb
  // Mip level from the unwrapped coordinates: fract() jumps at block edges and
  // would otherwise pick the smallest mip there, drawing a seam on every edge.
  const scaleUv = vec2(1 / SLOTS, 1)
  return texture(map, atlasUv).grad(dFdx(uv).mul(scaleUv), dFdy(uv).mul(scaleUv)).rgb
}

/**
 * The chunk material: the block's tile, repeated per block, times the vertex
 * light (face direction and corner occlusion) baked by the mesher.
 */
export function blockMaterial(): MeshBasicNodeMaterial {
  const color = tileColor(atlas(), attribute("uv", "vec2"), attribute("tile", "float"))
  const material = new MeshBasicNodeMaterial()
  material.colorNode = color.mul(vertexColor())
  return material
}
