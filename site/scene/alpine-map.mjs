// Bake relief lighting in the terrain's own UVs. Each texel represents
// an area of rock or snow and stays fixed under camera movement.
import { writeFileSync } from "node:fs"
import { crc32, deflateSync } from "node:zlib"
import { rangeProfile, altitude, width, height, band, noise, smooth, texelX } from "./alpine.mjs"
const { min, max, abs, hypot, round, exp } = Math
const dy = altitude / (band - 8)
const bytes = Buffer.alloc((width + 1) * height)
const mix = (a, b, t) => a + (b - a) * t
const xAt = (i) => texelX((i + 0.5) / width)
const yAt = (j) => altitude - (j - 3.5) * dy
const saturate = (x) => min(1, max(0, x))
for (const layer of [0, 1]) {
  const { crest, relief } = rangeProfile(layer)
  const ridge = Float32Array.from({ length: width }, (_, i) => crest(xAt(i)))
  const z = new Float32Array(width * band)
  for (let j = 0; j < band; j++) {
    const y = yAt(j)
    for (let i = 0; i < width; i++) z[j * width + i] = relief(xAt(i), y, true)
  }
  for (let j = 0; j < band; j++) {
    const y = yAt(j)
    for (let i = 0; i < width; i++) {
      const x = xAt(i)
      const k = j * width + i
      const out = (j + layer * band) * (width + 1) + i + 1
      const d = ridge[i] - y
      // Leave a generous bleed above the mesh for filtering on the skyline.
      if (y < 2) {
        bytes[out] = 106
        continue
      }
      if (d < -0.75 || abs(x) > (layer ? 43 : 50) || j < 6) {
        bytes[out] = layer ? 42 : 52
        continue
      }
      const dx = (xAt(i + 1) - xAt(i - 1)) * 0.5
      const slopeX = (z[k + 1] - z[k - 1]) / (2 * dx)
      const slopeY = (z[k - width] - z[k + width]) / (2 * dy)
      const nx = (z[k - 5] - z[k + 5]) / (10 * dx)
      const ny = (z[k + 5 * width] - z[k - 5 * width]) / (10 * dy)
      const up = ny / hypot(nx, ny, 1)
      const curvature = (z[k - 7] + z[k + 7] + z[k + 6 * width] + z[k - 6 * width] - 4 * z[k]) * 0.9
      const aspect = -nx / hypot(nx, ny, 1)
      // Westerly winds leave a scoured rim and a drift immediately to the east.
      let lee = 0,
        shadow = 0
      for (const n of [3, 8, 14, 24, 38, 56, 80, 120]) {
        const r = n * dx
        if (i < n) continue
        if (y < ridge[i - n]) lee = max(lee, (z[k - n] - z[k]) / (r + 0.27))
        const rise = round((n * 0.62 * dx) / dy)
        if (j >= rise && yAt(j - rise) < ridge[i - n])
          shadow = max(shadow, (z[k - n - width * rise] - z[k] - 0.39 * r) / (0.11 + 0.12 * r))
      }
      const drift =
        0.15 * min(1, lee) + 0.09 * aspect - 0.17 * smooth(0.65, 0.03, d) * max(0, -aspect)
      const lip = 0.35 * smooth(0.39, 0, d) * smooth(-0.2, 0.42, aspect)
      const pocket = 0.11 * noise(x * 0.9 - y * 0.19, y * 0.51) + 0.065 * noise(x * 3.6, y * 2.7)
      const snowLine = 0.05 * noise(x * 13 + y * 2, y * 6)
      const load =
        up * 0.75 + curvature * 0.18 + drift + 0.144 * smooth(3, 11, y) + lip + pocket + snowLine
      const snow = smooth(0.47, 0.62, load)
      // Grazing light from the upper left. Snow softens the small rock normals.
      const u = mix(-slopeX, nx, 0.21 + 0.7 * snow)
      const v = mix(-slopeY, ny, 0.21 + 0.7 * snow)
      const moon =
        max(0, (-0.805 * u + 0.5 * v + 0.314) / hypot(u, v, 1)) * (1 - 0.82 * saturate(shadow))
      const ambient = 1 - 0.23 * saturate(curvature) - 0.11 * saturate(lee)
      const rock = 23 * ambient + moon * 64 + 9 * noise(x * 8, y * 4)
      const ice = 83 * ambient + moon * 123 + 9 * up
      const value = mix(rock, ice, snow)
      // Front-to-back integration through a shallow cold-air pool.
      // Its density varies across sheltered saddles, fading above the treeline.
      let tau = layer ? 0.16 : 0.61
      for (let t = 0; t < 6; t++) {
        const h = 4.32 + ((y - 4.32) * (t + 0.5)) / 6
        const bank = 3.45 + 0.48 * noise(x * 0.43, t * 0.55) + 0.77 * noise(x * 0.17, 4)
        tau += (layer ? 0.275 : 0.34) * exp(-max(0, h - bank) * 1.64) * smooth(0, 2, t)
      }
      const tone = mix(layer ? 97 : 126, value, exp(-tau))
      const level = mix(106, tone, smooth(2, 4, y))
      bytes[out] = round(min(246, max(0, level)) / 2) * 2
    }
  }
}
// A cool shadow-to-snow ramp lets one indexed PNG carry both depth layers.
const palette = Buffer.alloc(768)
for (let i = 0; i < 256; i++) {
  const mid = smooth(0, 85, i) * (1 - smooth(100, 236, i))
  palette[3 * i] = max(0, round(i * 0.94 - 23 * mid))
  palette[3 * i + 1] = min(255, round(i + 4 * mid))
  palette[3 * i + 2] = min(255, round(i + 13 + 22 * mid))
}
function uint(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
function chunk(id, data) {
  const block = Buffer.concat([Buffer.from(id), data])
  return Buffer.concat([uint(data.length), block, uint(crc32(block))])
}
const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  chunk("IHDR", Buffer.concat([uint(width), uint(height), Buffer.from([8, 3, 0, 0, 0])])),
  chunk("PLTE", palette),
  chunk("IDAT", deflateSync(bytes, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
])
writeFileSync(new URL("alpine.png", import.meta.url), png)
