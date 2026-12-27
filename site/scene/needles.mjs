// Generate a cutout atlas for the boughs and far treeline, in texture space.
// Each twig grows from a parent stem. Snow accumulates along its upper side.
import { writeFileSync } from "node:fs"
import { crc32, deflateSync } from "node:zlib"

let seed = 863
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const { floor, ceil, sin, cos, sqrt, min, hypot } = Math
const size = 1024
const stride = 1 + 4 * size
const height = size + 128
const pixels = Buffer.alloc(stride * height)
const put = (x, y, r, g, b, alpha = 255) => {
  if (x < 0 || x >= size || y < 0 || y >= height) return
  const i = 1 + y * stride + x * 4
  pixels[i] = min(255, r)
  pixels[i + 1] = min(255, g)
  pixels[i + 2] = min(255, b)
  pixels[i + 3] = alpha
}
function spray(x, y, dx, dy, rad, v) {
  const n = ceil(hypot(dx, dy))
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const w = rad * (1 - t * 0.76)
    const a = x + dx * t,
      b = y + dy * t
    for (let j = floor(b - w); j <= b + w; j++)
      for (let k = floor(a - w); k <= a + w; k++) put(k, j, v * 0.47, v * 0.76, v)
  }
}
function sprig(x, y, a, length, shade) {
  const dx = length * cos(a),
    dy = length * sin(a)
  const w = length / 45
  spray(x, y, dx, dy, 1.6 * w, 38 * shade)
  for (let i = 0; i < 51; i++) {
    const t = random()
    const b = a + (i % 2 ? 1 : -1) * (0.34 + random() * 0.94)
    const n = (0.24 + random() * 0.41) * length * (1 - t * 0.54)
    spray(x + t * dx, y + t * dy, n * cos(b), n * sin(b), w * 0.42, (39 + random() * 75) * shade)
  }
}
// Trace the first supporting layer from above. Ignore isolated needles,
// then estimate the upward component of the local surface normal.
function drift(x, y, curve, load) {
  const rim = new Float32Array(512)
  for (let i = 0; i < 512; i++) {
    const stem = curve((i - 50) / 405) - y
    let hits = 0
    for (let j = 1; j <= stem; j++) {
      if (pixels[4 + (x + i) * 4 + (j + y) * stride]) hits++
      if (hits >= 5 || j >= stem - 1) {
        rim[i] = j
        break
      }
    }
  }
  const support = rim.map((_, i) => {
    let sum = 0
    for (let k = -25; k <= 25; k++) sum += rim[Math.max(0, min(511, i + k))] * (26 - Math.abs(k))
    return sum / 676
  })
  for (let i = 54; i < 476; i++) {
    const u = (i - 54) / 422
    const slope = (support[i + 10] - support[i - 10]) / 20
    const catchment = 1 / sqrt(1 + slope * slope)
    const shelter = min(1, u * 3.2) ** 1.7 * min(1, (1 - u) * 10)
    const wind = 0.93 + 0.19 * sin(i * 0.053 + y) + 0.07 * sin(i * 0.17 + x) + 0.13 * cos(i * 0.023)
    const thickness = load * shelter * wind * (5 + 12 * catchment ** 2)
    if (thickness < 1.8 || rim[i] === 0) continue
    const stem = curve((i - 50) / 405) - y
    let bottom = floor(stem)
    while (bottom < 252 && !pixels[4 + (x + i) * 4 + (bottom + y) * stride]) bottom++
    for (let j = bottom + 1; j < 254; j++)
      if (pixels[4 + (x + i) * 4 + (j + y) * stride]) bottom = j
    // The bottom of the wind crust stays inside the top 36% of each
    // occupied column. The lower fringe remains in front of the crust.
    const top = support[i] - 0.58 * thickness + 0.68 * sin(i * 0.43) + random() * 1.5
    const edge = support[i] + 5 + thickness * 0.56 + sin(i * 0.104 + y) * 1.77 + sin(i * 0.32)
    const floorY = min(stem - 3, top + (bottom - top) * 0.36, edge)
    if (floorY - top < 1.8 || support[i] > floorY) continue
    for (let j = Math.max(1, ceil(top)); j <= floorY; j++) {
      const t = (j - top) / (floorY - top)
      const p = 4 + (x + i) * 4 + (y + j) * stride
      const glare = catchment * (1 - t) ** 1.32
      const value = 107 + glare * 126 + 13 * sin(i * 0.084 + j * 0.15) + random() * 16 - 21 * t
      const fade = min(1, (floorY - j) / 4, (j - top + 0.4) / 1.5)
      const under = pixels[p]
      const shade = under ? pixels[p - 1] * (1 - fade) : 0
      put(
        x + i,
        y + j,
        value * 0.91 * fade + shade * 0.51,
        value * 0.96 * fade + shade * 0.78,
        value * fade + shade,
        under ? 255 : 255 * fade,
      )
    }
  }
}
// Four profiles, from exposed needles to a heavy snow load.
for (let n = 0; n < 4; n++) {
  const x = 512 * (n % 2) + 50,
    y = floor(n / 2) * 256 + 108
  const snow = [0, 0.38, 0.68, 1][n]
  const curve = (t) => y + sin(t * 2.69) * (13 + 5 * n) + t * 19 + 8 * sin(t * 10 + n)
  for (let i = 0; i < 60; i++) {
    const t = i / 60
    spray(x + 405 * t, curve(t), 7, curve(t + 1 / 60) - curve(t), 5 - 3 * t, 36)
  }
  for (const sign of [1, -1]) {
    for (let k = 0; k < 31; k++) {
      const t = random() * 0.94
      const l = (36 + random() * 54) * (1 - 0.58 * t)
      const a = sign * (0.43 + random() * 0.83)
      const sx = x + t * 405,
        sy = curve(t)
      for (let i = 0; i < 6; i++) {
        const u = i / 6
        sprig(
          sx + l * u * cos(a),
          sy + l * u * sin(a),
          a + random() * 1.2 - 0.6,
          l * (0.29 + random() * 0.22),
          (sign > 0 ? 0.67 : 1) * (0.65 + 0.35 * t) * (1 - 0.22 * snow),
        )
      }
    }
  }
  for (let i = 0; i < 100; i++) {
    const t = i / 100
    sprig(
      x + t * 405,
      curve(t),
      random() * 1.35 - 0.91,
      (34 + random() * 29) * (1 - 0.57 * t),
      (0.73 + 0.27 * t) * (1 - 0.29 * snow),
    )
  }
  if (n > 0) {
    drift(x - 50, y - 108, curve, snow)
    // Short foreground shoots break through the drift.
    for (let i = 0; i < 49; i++) {
      const t = 0.15 + random() * 0.81
      sprig(
        x + t * 405,
        curve(t) - 8 - random() * 11,
        -random() * 1.38,
        (15 + random() * 24) * (1 - 0.4 * t),
        0.83,
      )
    }
  }
}
// Resample the same branches in depth order for distant trees.
for (let n = 0; n < 4; n++) {
  const center = n * 256 + 128
  for (let j = 526; j < 1017; j++) spray(center, j, 1, 1, 1 + (j - 526) * 0.009, 54)
  for (let i = 0; i < 250; i++) {
    const t = i / 250
    const a = i * 2.39996
    const l = (19 + 89 * (1 - t)) * (0.55 + 0.53 * random()) * (1 - 0.31 * (n % 2))
    const w = l * (0.16 + 0.84 * Math.abs(cos(a)))
    const h = l * 0.76
    const row = min(3, floor(2.1 * random() + t * 2.3))
    const y = 960 - 426 * t + 11 * random()
    const light = 0.62 + 0.34 * t + 0.16 * cos(a)
    for (let j = 0; j < h; j++) {
      for (let k = 0; k < w; k++) {
        const u = k / w
        const sx = floor((row % 2) * 512 + u * 512),
          sy = floor(floor(row / 2) * 256 + (256 * j) / h)
        const p = 1 + sx * 4 + sy * stride
        if (pixels[p + 3] !== 255) continue
        const py = floor(y + j - h * 0.51 + l * u * (0.33 - 0.67 * t))
        put(
          floor(center + Math.sign(cos(a)) * k + sin(t * 9) * 3),
          py,
          pixels[p] * light,
          pixels[p + 1] * light,
          pixels[p + 2] * light,
        )
      }
    }
  }
}

// Extra strip for nearby boughs. The first tile is a thin, continuous
// mantle seen from above. The other two show individual needle fans.
for (let i = 14; i < 495; i++) {
  const u = (i - 14) / 481
  const w =
    (0.73 + 0.14 * sin(i * 0.035) + 0.056 * cos(i * 0.107) + 0.022 * cos(i * 0.314)) *
    min(1, u * 9, (1 - u) * 6) ** 0.42
  const center = 64 + 5 * sin(u * 17) + 2 * cos(u * 38)
  for (let j = 4; j < 124; j++) {
    const v = (j - center) / (55 * w)
    if (Math.abs(v) > 1) continue
    const f = 1 - v * v
    // Powder settles among the topmost needles. Break up the thin lip
    // in small drifting patches, without punching holes through the core.
    const curl = 0.047 * sin(0.107 * i + 0.23 * j) + 0.026 * sin(0.59 * i - 0.152 * j)
    const frost = Math.max(0, f + curl - 0.13 * (1 - f) * (1 + sin(0.059 * i + 0.86 * j)))
    const l =
      97 +
      102 * Math.sqrt(frost) +
      10 * sin(u * 22 + v) +
      random() * 17 +
      8 * sin(0.08 * i + 0.22 * j)
    put(i, 1024 + j, l * 0.87, l * 0.96, l, min(1, frost * 2.4) * 255)
  }
}
for (let k = 0; k < 2; k++) {
  const start = 512 + k * 256
  const axis = (t) => 1086 + 6 * sin(4 * t + k * 2) - t * 8
  for (let i = 0; i < 178; i++) {
    const t = i / 178
    spray(start + 12 + i, axis(t), 2, axis(t + 0.011) - axis(t), 2.6 - 1.7 * t, 66)
  }
  for (let i = 0; i < 230; i++) {
    const t = random()
    const a = (0.4 + 0.91 * random()) * (i % 2 ? 1 : -1)
    const l = (19 + random() * 36) * (1 - 0.24 * t)
    const x = start + 12 + t * 178
    const y = axis(t)
    const v = 56 + random() * 97
    for (let j = 0; j < l; j++) {
      const f = j / l
      const step = a - 0.14 * f
      const c = v * (0.58 + 0.42 * f)
      put(floor(x + cos(step) * j), floor(y + sin(step) * j), c * 0.48, c * 0.82, c)
    }
  }
}

function uint(n) {
  const a = Buffer.alloc(4)
  a.writeUInt32BE(n)
  return a
}
function chunk(id, content) {
  const data = Buffer.concat([Buffer.from(id), content])
  return Buffer.concat([uint(content.length), data, uint(crc32(data))])
}
writeFileSync(
  new URL("spruce.png", import.meta.url),
  Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([uint(size), uint(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk("IDAT", deflateSync(pixels, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]),
)
