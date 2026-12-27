// Shared by the Baku mesh pass and the offline texture pass. Coordinates
// follow the two original Y-up ridgelines. The camera looks towards -Z.
const { max, min, abs, sin, floor, exp } = Math
const saturate = (x) => min(1, max(0, x))
const blend = (a, b, t) => a + (b - a) * t
export function smooth(a, b, x) {
  const t = saturate((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
function hash(i, j) {
  let v = Math.imul(i, 374761393) + Math.imul(j, 668265263)
  v = Math.imul(v ^ (v >>> 13), 1274126177)
  return (v ^ (v >>> 16)) / 2147483648
}
export function noise(x, y) {
  const i = floor(x),
    j = floor(y)
  const t = smooth(0, 1, x - i)
  return blend(
    blend(hash(i, j), hash(i + 1, j), t),
    blend(hash(i, j + 1), hash(i + 1, j + 1), t),
    smooth(0, 1, y - j),
  )
}
const mound = (x, origin, r) => exp(-(((x - origin) / r) ** 2))
const seeds = [2282537237, 767830166]
export function rangeProfile(layer) {
  let seed = seeds[layer]
  const heights = Array.from({ length: 151 }, (_, i) => {
    const x = (i - 75) * 0.8
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (
      (layer ? 6.7 : 8) +
      1.54 * sin(x * 0.41 + layer * 3) +
      2.4 * sin(x * 0.18 - layer) +
      1.1 * sin(0.72 * x) +
      1.4 * (seed / 4294967296 - 0.5) +
      max(0, abs(x) - 10) * 0.146
    )
  })
  const profile = (x) => {
    const s = min(150, max(0, x / 0.8 + 75))
    const k = min(149, floor(s))
    return blend(heights[k], heights[k + 1], s - k)
  }
  // Keep the valleys, pull the two ridges away from the roof apex and
  // leave one dominant summit west of the chimney.
  const crest = (x) => {
    const p = profile(x) * 0.62 + 0.19 * (profile(x - 0.95) + profile(x + 0.95))
    const mass = layer
      ? -3.7 * mound(x, 11.6, 3.8) - 1.3 * mound(x, 16, 3) + 0.84 * mound(x, -5.9, 1.5)
      : 0.92 * mound(x, 1.52, 1.62) -
        0.88 * mound(x, 4.25, 1.6) -
        2.8 * mound(x, 15.3, 5.8) +
        0.85 * max(0, 1 - abs(x - 2.22) / 0.59) +
        0.78 * max(0, 1 - abs(x - 4.96) / 0.71)
    const cap =
      noise(x * 1.57, 31 + layer) * 0.24 +
      noise(x * 4.7, 49 + layer) * 0.17 +
      0.062 * noise(x * 9.1, 20 + layer)
    return p + mass + cap
  }
  // Broad spurs fan out below each summit. Changes in dip rotate the
  // smaller ribs together, keeping narrow channels connected downslope.
  const relief = (x, y, detail = false) => {
    const offset = layer * 32.17
    const v = y + offset
    const dip = 0.31 * noise(x * 0.12, offset + 17) - 0.21
    const u =
      x + dip * (10 - y) + 0.33 * noise(x * 0.6, v * 0.28) + 0.073 * noise(x * 2.3, v * 0.83)
    const stratum = y + 0.34 * u + 0.22 * noise(0.92 * x, 0.73 * v)
    const basin = layer ? mound(x, -5.3, 2.7) : mound(x, 5.8, 1.9)
    const rib = 1 - abs(noise(0.53 * u, 0.14 * v))
    const channel = abs(noise(1.39 * u + 0.26 * stratum, 0.26 * v))
    const spur = 1.42 * noise(0.22 * u, 0.084 * v) + 0.81 * rib - 0.45 * channel
    const hollow = basin * mound(y, 7.7, 3.9)
    const shelf = 0.085 * Math.tanh(4 * noise(0.52 * u, 1.42 * stratum + offset))
    const backbone = 0.8 * sin(x * 0.41) + 0.27 * (profile(x) - 8)
    // A tilted granite face breaks into two diverging ribs at the cirque.
    const f = 12 - y
    const buttress = (origin, rate, w) =>
      max(
        0,
        1 - abs(x - origin - f * rate + 0.09 * noise(1.5 * x, 2 * y)) / (w + 0.096 * max(0, f)),
      )
    const escarpment = layer
      ? 0.77 * buttress(-6.3, -0.23, 1.4)
      : 1.53 * buttress(2.26, 0.28, 0.45) +
        0.92 * buttress(1.96, -0.32, 0.64) +
        0.63 * buttress(5.05, 0.18, 0.37)
    const z =
      (layer ? -35 : -48) +
      (9 - y) * (0.71 + 0.14 * noise(x * 0.18, offset)) +
      backbone +
      spur +
      shelf -
      1.4 * hollow +
      escarpment
    if (!detail) return z
    const block = abs(noise(3.1 * u + v * 0.35, v * 1.12))
    const grain = abs(noise(u * 8.3, v * 2.52)) + 0.37 * noise(3.73 * u, stratum * 10.4)
    const seam = abs(noise(u * 14 + stratum * 0.94, v * 5.2))
    return (
      z +
      (0.21 * block + 0.073 * grain + 0.037 * seam + 0.022 * noise(x * 15, y * 8)) *
        (1 - 0.67 * hollow)
    )
  }
  return { crest, relief }
}
// The two map rows have a margin at their shared edge.
export const altitude = 17
export const band = 340
export const width = 2464
export const height = band * 2
// Give the sunlit faces more texels than the periphery behind the title.
export const texelX = (t) => 6 + 68 * (t - 0.5) + 192 * (t - 0.5) ** 3 - 24 * (t - 0.5) ** 2
export function mapUV(layer, x, y) {
  let lo = 0,
    hi = 1
  for (let i = 0; i < 19; i++) {
    const t = (lo + hi) / 2
    if (texelX(t) < x) lo = t
    else hi = t
  }
  return [
    (lo + hi) / 2,
    1 - (layer * band + 4 + (1 - saturate(y / altitude)) * (band - 8)) / height,
  ]
}
