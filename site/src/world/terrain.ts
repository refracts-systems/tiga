// The generated world every room starts from: a deterministic function of the
// seed, computed on each client, so only edits travel and get stored.
import { WORLD } from "../../worker/protocol.ts"

export const SEED = 0x7167a
export const WATER = 38

function hash(x: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ SEED
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const smooth = (t: number): number => t * t * (3 - 2 * t)

function valueNoise(x: number, z: number): number {
  const x0 = Math.floor(x)
  const z0 = Math.floor(z)
  const tx = smooth(x - x0)
  const tz = smooth(z - z0)
  const a = hash(x0, z0)
  const b = hash(x0 + 1, z0)
  const c = hash(x0, z0 + 1)
  const d = hash(x0 + 1, z0 + 1)
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz
}

function fbm(x: number, z: number): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < 5; i++) {
    sum += amp * valueNoise(x * freq, z * freq)
    amp *= 0.5
    freq *= 2
  }
  return sum
}

/** Height of the ground column at (x, z): the y of its top block. */
export function height(x: number, z: number): number {
  const hills = fbm(x / 160, z / 160)
  const ridges = Math.abs(fbm(x / 420 + 31, z / 420 - 17) - 0.5) * 2
  return Math.max(1, Math.min(WORLD.y - 2, Math.round(18 + hills * 52 + (1 - ridges) * 38)))
}

/** The generated block at (x, y, z), given the column's height. */
export function generated(y: number, h: number): number {
  if (y > h) return y <= WATER ? 9 : 0
  if (y === h) return h <= WATER + 1 ? 4 : h > 96 ? 3 : 1
  if (y > h - 4) return h <= WATER + 1 ? 4 : 2
  return 3
}
