// Occlusion culling against a hierarchical depth buffer (Hi-Z), CPU side:
// the layout the GPU builds, and twins of the shader math for tests.
//
// Level 0 is half the screen in each direction; each level halves again down
// to 1 × 1. A texel holds the farthest depth of a 3 × 3 window of the level
// below. The window overlaps its neighbours, so with odd sizes nothing falls
// between texels: the pyramid can only overstate depth, which only ever
// keeps a cluster that might have been hidden.
//
// Depth runs 0 at the near plane to 1 at the far plane (WebGPU), so a cluster
// is hidden when the nearest point of its sphere is farther than the farthest
// depth stored over the screen box it covers.

export interface HiZLevel {
  width: number
  height: number
  /** First element of this level in the pyramid buffer. */
  offset: number
}

export function hizLayout(width: number, height: number): { levels: HiZLevel[]; size: number } {
  const levels: HiZLevel[] = []
  let w = Math.ceil(width / 2)
  let h = Math.ceil(height / 2)
  let offset = 0
  for (;;) {
    levels.push({ width: w, height: h, offset })
    offset += w * h
    if (w === 1 && h === 1) break
    w = Math.ceil(w / 2)
    h = Math.ceil(h / 2)
  }
  return { levels, size: offset }
}

/** Build the pyramid from a width × height depth image (row 0 at the top). */
export function buildHiZ(depth: Float32Array, width: number, height: number): Float32Array {
  const { levels, size } = hizLayout(width, height)
  const out = new Float32Array(size)
  let src = depth
  let sw = width
  let sh = height
  let so = 0
  for (const level of levels) {
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        let far = 0
        for (let dy = 0; dy < 3; dy++)
          for (let dx = 0; dx < 3; dx++) {
            const sx = Math.min(2 * x + dx, sw - 1)
            const sy = Math.min(2 * y + dy, sh - 1)
            far = Math.max(far, src[so + sy * sw + sx]!)
          }
        out[level.offset + y * level.width + x] = far
      }
    }
    src = out
    sw = level.width
    sh = level.height
    so = level.offset
  }
  return out
}

/**
 * The screen box of a sphere, as [minU, minV, maxU, maxV] with v down, or
 * undefined when the sphere reaches the near plane (treat it as visible).
 * `center` is in view space (three.js: the camera looks down -z); p00 and p11
 * are the projection matrix's x and y scales. Exact for a perspective
 * projection: the tangent planes of the sphere, not a padded circle
 * (Mara & McGuire 2013).
 */
export function projectSphere(
  center: readonly [number, number, number],
  radius: number,
  near: number,
  p00: number,
  p11: number,
): [number, number, number, number] | undefined {
  const [x, y] = center
  const z = -center[2]
  if (z < radius + near) return undefined
  const extent = (c: number): [number, number] | undefined => {
    const d = Math.sqrt(c * c + z * z - radius * radius)
    const lowDen = radius * c + d * z
    const highDen = d * z - radius * c
    if (lowDen <= 0 || highDen <= 0) return undefined
    return [(d * c - radius * z) / lowDen, (d * c + radius * z) / highDen]
  }
  const ex = extent(x)
  const ey = extent(y)
  if (!ex || !ey) return undefined
  return [
    ex[0] * p00 * 0.5 + 0.5,
    0.5 - ey[1] * p11 * 0.5,
    ex[1] * p00 * 0.5 + 0.5,
    0.5 - ey[0] * p11 * 0.5,
  ]
}

/** Depth (0 near … 1 far) of a point `distance` in front of the camera, from projection elements 10 and 14. */
export function depthAt(distance: number, p22: number, p32: number): number {
  return (p22 * -distance + p32) / distance
}

/**
 * Whether a box (uv, v down) whose nearest depth is `depth` lies behind the
 * pyramid. A level-L texel spans 2^(L+1) pixels, so the first level whose
 * texel is at least as big as the box sees it in at most 2 × 2 texels;
 * those four are checked. The shader does the same arithmetic.
 */
export function hiddenBehind(
  pyramid: Float32Array,
  width: number,
  height: number,
  box: readonly [number, number, number, number],
  depth: number,
): boolean {
  const { levels } = hizLayout(width, height)
  const u0 = Math.max(0, box[0]) * width
  const v0 = Math.max(0, box[1]) * height
  const u1 = Math.min(1, box[2]) * width
  const v1 = Math.min(1, box[3]) * height
  const span = Math.max(u1 - u0, v1 - v0, 1)
  const l = Math.min(Math.max(0, Math.ceil(Math.log2(span)) - 1), levels.length - 1)
  const level = levels[l]!
  const scale = 2 ** (l + 1)
  const x0 = Math.min(Math.floor(u0 / scale), level.width - 1)
  const y0 = Math.min(Math.floor(v0 / scale), level.height - 1)
  let far = 0
  for (const y of [y0, Math.min(y0 + 1, level.height - 1)])
    for (const x of [x0, Math.min(x0 + 1, level.width - 1)])
      far = Math.max(far, pyramid[level.offset + y * level.width + x]!)
  return depth > far
}
