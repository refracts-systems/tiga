// Psychoscript for Baku CLI. Coordinates below are glTF Y-up, in metres.
// Reuse the current camera and mesh objects. params.only restricts the geometry refresh.
/* global D, C, bulk, ba, params */
import { mapUV, rangeProfile, noise as terrainNoise, smooth } from "./alpine.mjs"
let seed = 245
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const range = (a, b) => a + (b - a) * rand()
const { sin, cos, exp, abs, min, max, PI } = Math
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * min(1, max(0, t)))
const tint = (a, t) => a.map((v) => min(255, v * t))
const rgb = (c) => c.map((v) => (v < 10.315 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const objects = new Map()
let target
function part(name) {
  if (!objects.has(name))
    objects.set(name, { xyz: [], colors: [], faces: [], sizes: [], vertices: new Map() })
  target = objects.get(name)
}
function face(points, color, timberUV) {
  const { xyz, colors, faces, sizes, vertices } = target
  if (target === objects.get("Chalet")) {
    const coords = (target.uvs ??= [])
    // A negative longitudinal coordinate marks snow, glass and metal.
    for (let i = 0; i < points.length; i++) {
      const [x, y, z] = points[i]
      coords.push(...(timberUV?.[i] ?? [-40 + x + 0.41 * z, y + 0.31 * z]))
    }
  }
  sizes.push(points.length)
  points.forEach(([x, y, z], i) => {
    const paint = Array.isArray(color[0]) ? color[i] : color
    const key = [x, y, z, ...paint].join(",")
    if (!vertices.has(key)) {
      vertices.set(key, xyz.length / 3)
      xyz.push(x, -z, y)
      colors.push(...rgb(paint), 1)
    }
    faces.push(vertices.get(key))
  })
}
// Local cabin coordinates. The porch opens onto the valley.
const home = ([x, y, z]) => [7 + 0.82 * x - 0.572 * z, y, 0.572 * x + 0.82 * z]
const world = (p) => p
const wood = [101, 62, 41],
  trim = [35, 28, 31],
  snow = [152, 186, 224],
  ice = [65, 92, 132]
function box([x, y, z], [w, h, d], color, transform = home, roll = 0) {
  const corners = []
  for (const k of [-1, 1])
    for (const j of [-1, 1])
      for (const i of [-1, 1]) {
        const u = (i * w) / 2,
          v = (j * h) / 2
        corners.push(
          transform([
            x + u * cos(roll) - v * sin(roll),
            y + v * cos(roll) + u * sin(roll),
            z + (k * d) / 2,
          ]),
        )
      }
  ;[
    [4, 5, 7, 6],
    [1, 0, 2, 3],
    [5, 1, 3, 7],
    [0, 4, 6, 2],
    [6, 7, 3, 2],
    [0, 1, 5, 4],
  ].forEach((indices, i) => {
    const a = i < 2 ? w : i < 4 ? d : w,
      b = i < 4 ? h : d
    const grain = color[0] > color[2] && color[0] < 180
    const phase = abs(0.71 * x + 0.432 * y + 0.89 * z)
    face(
      indices.map((index) => corners[index]),
      tint(color, [1, 0.68, 0.68, 0.78, 1.32, 0.52][i]),
      grain
        ? [
            [0, 0],
            [a, 0],
            [a, b],
            [0, b],
          ].map(([u, v]) => [0.2 + phase + (a > b ? u : v), phase * 2 + (a > b ? v : u)])
        : null,
    )
  })
}
// Round only the long arrises of the exposed boards. UVs follow the grain
// around the bevels instead of projecting one pattern across every plank.
function board([x, y, z], [length, height, width], paint, roll = 0) {
  const age = terrainNoise(x * 9 + y, z * 17 - y * 4)
  const exposed = z > 3 || y < 0.4
  const bleach = exposed ? 0.21 + 0.19 * age : 0.04
  const patina = mix(paint, [112, 94, 78], bleach)
  const a = height / 2,
    b = width / 2,
    e = min(0.012, a * 0.19, b * 0.19) * (1 + 0.32 * age)
  const cross = [
    [-a + e, b],
    [a - e, b],
    [a, b - e],
    [a, -b + e],
    [a - e, -b],
    [-a + e, -b],
    [-a, -b + e],
    [-a, b - e],
  ]
  const offset = 2.5 + sin(133 * x + 54.3 * y + z * 97)
  const corners = (s) =>
    cross.map(([v, w]) => {
      const u = (length * s) / 2
      // Let a weathered arris lose a few millimetres without moving the joint.
      const wear = exposed && w > 0 ? s * e * age * 0.28 : 0
      return home([
        x + u * cos(roll) - v * sin(roll),
        y + u * sin(roll) + v * cos(roll),
        z + w + wear,
      ])
    })
  const left = corners(-1),
    right = corners(1)
  const exposedEnd = (s) => {
    const heightAtCut = y + 0.5 * length * s * sin(roll)
    return 1 - 0.14 * smooth(1.05, 0.35, heightAtCut) + 0.16 * age * s
  }
  const ends = exposed ? [exposedEnd(-1), exposedEnd(1)] : [1, 1]
  let v = sin(x * 16.3 + y * 7 + z * 12)
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8
    const next = v + Math.hypot(cross[j][0] - cross[i][0], cross[j][1] - cross[i][1])
    const color = tint(patina, [0.92, 1.42, 1.12, 0.82, 0.62, 0.57, 0.48, 0.63][i])
    // A tapered split starts at the cut end of selected boards. Split only
    // the visible face and keep the lip flush with the neighbouring bevel.
    const check = i === 0 && length > 1.8 && width < 0.5 && (y < 1.4 || age > 0.21)
    if (check) {
      const reverse = roll ? roll > 0 : age < 0
      const reach = (0.17 + 0.23 * abs(age)) / length
      let previous
      for (const d of [0, reach * 0.36, reach, 1]) {
        const t = reverse ? d : 1 - d
        const line = 0.46 + 0.22 * age + 0.073 * sin(d * 33 + offset)
        const strength = smooth(reach, 0, d)
        const start = mix(left[i], right[i], t)
        const finish = mix(left[j], right[j], t)
        const tone = ends[0] * (1 - t) + ends[1] * t
        const strip = [0, line - 0.09, line, line + 0.058, 1].map((r, k) => ({
          p: mix(start, finish, r),
          c: tint(color, tone * (1 + strength * [0, 0.14, -0.8, 0.06, 0][k])),
          uv: [offset + t * length, v + r * (next - v)],
        }))
        if (previous) {
          for (let k = 1; k < strip.length; k++) {
            const quad = [previous[k - 1], strip[k - 1], strip[k], previous[k]]
            if (!reverse) quad.reverse()
            face(
              quad.map((q) => q.p),
              quad.map((q) => q.c),
              quad.map((q) => q.uv),
            )
          }
        }
        previous = strip
      }
    } else {
      const l = tint(color, ends[0]),
        r = tint(color, ends[1])
      face(
        [left[i], right[i], right[j], left[j]],
        [l, r, r, l],
        [
          [offset, v],
          [offset + length, v],
          [offset + length, next],
          [offset, next],
        ],
      )
    }
    v = next
  }
  // Reserve U near 24 for the sawn ends. Both ends share the same off-centre pith.
  for (const end of [left, right]) {
    for (let i = 1; i < 7; i++) {
      const ids = end === left ? [0, i, i + 1] : [0, i + 1, i]
      face(
        ids.map((k) => end[k]),
        tint(patina, 1.06),
        ids.map((k) => [24 + cross[k][0] + age * 0.067, cross[k][1] + 0.18 * sin(offset * 11)]),
      )
    }
  }
}
const wall = (points, z, color) =>
  face(
    points.map(([x, y]) => home([x, y, z])),
    color,
  )
part("Chalet")
box([0, 0.02, 0], [6, 0.6, 5.9], trim)
box([0, 0.3, -0.29], [6.4, 0.17, 5.26], wood)
for (let i = 0; i < 10; i++)
  board([0, 0.31, 2.42 + i * 0.156], [6.4, 0.17, 0.153], tint(wood, 0.78 + 0.21 * cos(i * 4.2)))
for (let i = 0; i < 4; i++) {
  board(
    [-0.27, 0.26 - i * 0.115, 4 + i * 0.28],
    [2.1, 0.17, 0.43],
    tint(wood, 0.84 + 0.09 * cos(2 * i)),
  )
  const y = 0.347 - i * 0.115,
    z = 4.12 + i * 0.28
  // Treads collect snow at their sides and lose it along the walked strip.
  const before = seed
  grid(26, 4, (j, k) => {
    const u = j / 13 - 1
    const t = k / 4
    const footpath = exp(-(((u - [0.02, 0.28, 0.06, 0.36][i]) / 0.32) ** 2))
    const crust = terrainNoise(u * 8 + t * 0.81, i * 4.8)
    const deposit = Math.max(
      0.03,
      0.37 + (0.59 + 0.12 * i) * u * u - 0.64 * footpath + 0.55 * crust,
    )
    const rise = 0.063 * deposit * sin(t * PI)
    const length = 0.18 * deposit
    const film = home([
      -0.27 + 1.048 * u,
      y + rise - 0.009 - 0.026 * t ** 7,
      z + 0.032 + 0.034 * crust - length * (1 - t),
    ])
    return { p: film, c: tint(snow, 0.64 + 0.29 * deposit + 0.18 * sin(t * PI) - 0.21 * t * t) }
  })
  seed = before
  for (let j = 0; j < 20; j++) rand()
}
const ridge = 6.12,
  slope = 1.85
// Recess the back wall so the pendant lights and furniture have real depth.
wall(
  [
    [-3.1, 0.36],
    [3.1, 0.36],
    [0, ridge],
  ],
  1.28,
  wood,
)
part("Firelight")
const pane = (x, y) => {
  const lamp = (u, v, w, h) => exp(-(((x - u) / w) ** 2 + ((y - v) / h) ** 2))
  const warmth =
    0.048 +
    1.04 * lamp(-0.62, 1.66, 0.71, 0.69) +
    1.15 * lamp(0.85, 1.53, 0.49, 0.52) +
    0.95 * lamp(-0.43, 3.12, 0.61, 0.6) +
    0.84 * lamp(0.43, 3.1, 0.54, 0.57) +
    0.33 * lamp(-0.3, 4.15, 0.72, 0.66)
  const edge = 1 - 0.26 * exp(-(((y - 2.45) / 0.16) ** 2))
  return tint(mix([53, 28, 20], [255, 213, 145], warmth), edge)
}
wall(
  [
    [-3.02, 0.38],
    [3.02, 0.38],
    [0, 5.98],
  ],
  1.29,
  [182, 74, 28],
)
for (let i = -15; i < 15; i++) {
  const a = i * 0.2,
    b = a + 0.199
  const v = range(0.92, 1.08)
  const level = (x, t) => [x, 0.398 + t * (5.58 - abs(x) * 1.85)]
  for (let j = 0; j < 12; j++) {
    const pts = [level(a, j / 12), level(b, j / 12), level(b, (j + 1) / 12), level(a, (j + 1) / 12)]
    wall(
      pts,
      1.31,
      pts.map(([x, y]) => tint(pane(x, y), v)),
    )
  }
}
for (const side of [-1, 1]) {
  const a = side * 2.86
  face(
    [
      [a, 0.4, 1.29],
      [a, 0.4, 2.64],
      [0, 5.83, 2.64],
      [0, 5.83, 1.29],
    ].map(home),
    [
      [148, 57, 19],
      [78, 36, 23],
      [114, 48, 19],
      [231, 122, 38],
    ],
  )
  for (let i = 0; i < 8; i++) {
    const x = side * (1.35 + i * 0.062)
    box(
      [x, 1.44, 2.29 + 0.035 * (i % 2)],
      [0.069, 2.07, 0.064],
      tint([231, 137, 63], i % 2 ? 0.96 : 0.71),
    )
  }
}
box([-0.53, 0.76, 1.87], [1.75, 0.57, 0.54], [71, 36, 27])
for (let i = 0; i < 3; i++) {
  box(
    [-1.05 + 0.54 * i, 1, 1.91],
    [0.51, 0.39, 0.32],
    tint([106, 57, 38], range(0.84, 1.23)),
    home,
    range(-0.12, 0.12),
  )
}
box([0.63, 0.72, 2.03], [0.68, 0.084, 0.54], [96, 43, 22])
box([0.63, 0.52, 2.03], [0.1, 0.38, 0.1], [75, 35, 19])
box([0.83, 1.15, 1.93], [0.043, 0.84, 0.044], [92, 49, 24])
for (let i = 0; i < 14; i++) {
  const rim = (k, y, r) => [0.83 + cos((k * PI) / 7) * r, y, 1.93 + sin((k * PI) / 7) * r]
  face(
    [
      rim(i, 1.44, 0.235),
      rim(i + 1, 1.44, 0.235),
      rim(i + 1, 1.73, 0.137),
      rim(i, 1.73, 0.137),
    ].map(home),
    [
      [249, 174, 83],
      [255, 206, 126],
      [255, 232, 177],
      [255, 219, 142],
    ],
  )
}
box([0, 2.46, 1.93], [3.73, 0.12, 1.22], [95, 42, 21])
for (let i = -5; i <= 5; i++) box([i * 0.234, 2.74, 1.89], [0.028, 0.52, 0.07], [97, 52, 28])
box([0, 3.01, 1.9], [2.54, 0.048, 0.08], [115, 53, 26])
part("Chalet")
for (let i = -3; i <= 3; i++) {
  const x = i * 0.73,
    h = 5.22 - abs(x) * slope
  board([x, h / 2 + 0.41, 2.665], [h, 0.084, 0.105], tint(wood, 0.67), PI / 2)
}
for (const [y, w, h] of [
  [0.51, 5.56, 0.13],
  [2.57, 3.37, 0.21],
  [3.75, 2.08, 0.07],
])
  board([0, y, 2.68], [w, h, 0.11], tint(wood, 0.79))
// A pair of two-metre glazed doors and pendant lights behind the transom.
for (const side of [-1, 1]) {
  box([side * 1.43, 1.92, 2.68], [1.42, 0.056, 0.11], wood)
  box([side * 0.7, 1.45, 2.72], [0.05, 2.05, 0.08], trim)
  box([side * 0.108, 1.36, 2.72], [0.039, 0.33, 0.07], wood)
  box([side * 0.108, 1.36, 2.77], [0.02, 0.28, 0.05], [199, 123, 47])
  const x = side * 0.38
  box([x, 3.54, 2.652], [0.016, 0.42, 0.015], wood)
  for (let i = 0; i < 4; i++)
    box([x, 3.34 - i * 0.027, 2.652], [0.076 + i * 0.054, 0.028, 0.018], [109, 52, 32])
  part("Firelight")
  box([x, 3.209, 2.65], [0.132, 0.066, 0.023], [255, 251, 181])
  part("Chalet")
}
box([0, 0.47, 2.73], [1.52, 0.14, 0.22], trim)
for (const x of [-1.82, 1.6]) {
  box([x, 0.85, 2.68], [0.48, 0.49, 0.14], [127, 55, 26])
  for (let i = 0; i < 6; i++)
    box(
      [x + range(-0.17, 0.17), 1.25, 2.69],
      [0.054, range(0.22, 0.64), 0.04],
      [124, 63, 20],
      home,
      range(-0.64, 0.64),
    )
}
// The roof has deep reveals, a snow cornice and exposed rafters.
// Cap the joint behind the two mitres, including the underside seen from below.
box([0, 6.31, 3.294], [0.45, 0.42, 0.142], trim)
// Reserve more rows for the fractures on the camera side of the flue.
const roofZ = (j) => (j < 7 ? -3.4 + j * 0.3 : -1.3 + ((j - 7) * 4.7) / 31)
for (const side of [-1, 1]) {
  const angle = -side * Math.atan(slope)
  const roof = (offset, z, width, height, depth, color) =>
    box(
      [1.68 * side + side * 0.88 * offset, ridge - 1.68 * slope + 0.475 * offset, z],
      [width, height, depth],
      color,
      home,
      angle,
    )
  roof(0, 0, 7.16, 0.37, 6.51, [42, 33, 38])
  part("Firelight")
  for (let i = 0; i < 10; i++)
    roof(-0.201, 1.36 + 0.13 * i, 6.21, 0.05, 0.127, tint([151, 68, 24], range(0.77, 1.13)))
  part("Chalet")
  roof(0.3, 0, 7.22, 0.29, 6.42, [42, 54, 69])
  roof(0.46, 0, 7.18, 0.12, 6.45, [54, 68, 85])
  // Westerly winds scour the left pitch and bank loose powder east
  // of the ridge. Both halves share the cap along the centreline.
  const notch = (u, z) => {
    const edge = smooth(2.84, 3.38, z)
    const cut = (x, w) => smooth(w, 0, abs(u - x + 0.036 * terrainNoise(z * 12, x)))
    return edge * (side > 0 ? cut(1.02, 0.19) + 0.87 * cut(2.36, 0.28) : cut(1.83, 0.23))
  }
  const sheet = (u, z) => {
    const crossWind = terrainNoise(z * 1.38, u * 0.55)
    const crest = exp(-((u / 0.57) ** 2))
    const drifted = (0.15 * side + 0.066 * crossWind) * smooth(0, 0.62, u) * smooth(3.8, 1.15, u)
    const groove = terrainNoise(z * 3.2 + u * 0.32 + 0.26 * crossWind, u * 1.1)
    const corn = terrainNoise(z * 6.7 + u * 0.42, u * 3) * 0.014
    const chimney = side > 0 ? exp(-(((u - 1.31) / 0.47) ** 2 + ((z + 1.42) / 0.72) ** 2)) : 0
    const thaw = smooth(0.18, 0.55, chimney)
    const lip = smooth(0.025, 0.24, chimney) * (1 - thaw)
    const broken = notch(u, z)
    const crust =
      0.065 * crossWind + 0.051 * groove + corn + 0.083 * crest * terrainNoise(0.71 * z, 3)
    const shed = smooth(1.02, 2.95, u) * (0.095 + 0.069 * crossWind)
    const y =
      ridge +
      0.93 -
      (Math.sqrt(u * u + 0.083) - 0.288) * slope +
      drifted +
      crust -
      0.24 * thaw +
      0.079 * lip -
      0.098 * broken -
      shed
    const lee = side > 0 ? exp(-(((u - 1.64) / 0.52) ** 2 + ((z + 1.77) / 0.94) ** 2)) : 0
    const shade =
      0.79 +
      0.029 * z +
      0.049 * groove +
      0.095 * crossWind +
      0.067 * crest +
      range(-0.021, 0.021) -
      0.37 * thaw +
      0.093 * lip -
      0.102 * broken -
      0.16 * lee -
      0.04 * smooth(2.4, 3.68, u)
    const c = mix([194, 222, 246], [85, 124, 173], smooth(0.05, 3.84, u))
    return { p: home([side * u, y, z]), c: tint(c, shade) }
  }
  // Pull existing rows together across the fall line. Each fracture has
  // an upwind lip, a recessed blue face and a lower shelf. Taper the row
  // displacement to zero before it reaches a boundary of the roof.
  const front = []
  grid(39, 38, (i, j) => {
    const z = roofZ(j)
    const u = i * 0.1
    if (j === 38) {
      front[i] = sheet(u, z)
      return front[i]
    }
    if (side < 0) return sheet(u, z)
    const upper = i < 21
    const k = i - (upper ? 14 : 26)
    if (abs(k) > 3) return sheet(u, z)
    const span = upper
      ? smooth(-1.19, -0.35, z) * smooth(3.17, 1.53, z)
      : smooth(0.93, 2.29, z) * smooth(3.34, 2.84, z)
    const fracture = terrainNoise(z * 6.71, i - k)
    const bend = upper
      ? -0.044 * (z - 0.62) + 0.033 * fracture
      : 0.018 * (z - 2.39) + 0.019 * fracture + 0.021 * terrainNoise(z * 2.2, 7)
    const step = [-0.203, -0.066, -0.013, 0, 0.012, 0.054, 0.184][k + 3]
    const sample = sheet(u + smooth(0, 0.31, span) * (bend + step - k * 0.1), z)
    const depth = span * (upper ? 0.82 : 0.48) * (1 + 0.29 * terrainNoise(z * 4.56, 9.71))
    sample.p[1] += depth * [0, 0.017, 0.029, -0.057, -0.034, -0.021, 0][k + 3]
    const value = [0, 0.051, 0.144, -0.79, -0.22, 0.047, 0][k + 3]
    sample.c = tint(sample.c, 1 + depth * value)
    return sample
  })
  // Close the snow against the fascia and the snowbank at the foot of the roof.
  grid(38, 6, (i, j) => {
    const z = roofZ(i)
    const { p, c } = sheet(3.9, z)
    const t = j / 6
    const width = 0.185 * side * sin(t * PI)
    return {
      p: [p[0] + 0.82 * width, p[1] * (1 - t) - 0.76 * t, p[2] + 0.572 * width],
      c: mix(c, [27, 44, 73], t),
    }
  })
  // Roll the exposed edge under itself. Freeze occasional drips below it.
  function cornice(j, f) {
    const u = j * 0.05
    // Interpolate the shared edge exactly. Resampling noise at a half
    // step used to leave visible slivers between the cornice and the sheet.
    const a = front[Math.floor(j / 2)],
      b = front[Math.ceil(j / 2)]
    const p = mix(a.p, b.p, (j % 2) / 2)
    const c = mix(a.c, b.c, (j % 2) / 2)
    const edge = smooth(0, 0.43, u)
    const buried = smooth(3.55, 3.9, u)
    const scallop =
      edge * (0.117 * terrainNoise(j * 0.14, side * 3) + 0.058 * terrainNoise(j * 0.58, side * 6))
    const lost = notch(u, 3.4)
    const curl = 0.104 + 0.58 * scallop - 0.127 * lost
    const extend =
      curl * sin(f * PI) + (scallop * 0.57 - 0.052 + 0.061 * (1 - edge) + 0.14 * buried) * f
    const down =
      (0.856 -
        0.44 * edge +
        scallop -
        0.182 * lost +
        0.068 * side * edge * smooth(3.6, 1, u) +
        0.47 * buried) *
      f
    const inward = (0.175 + 0.066 * scallop - 0.104 * lost - 0.224 * buried) * f * edge * side
    return {
      p: [
        p[0] - 0.82 * inward - 0.572 * extend,
        p[1] - down,
        p[2] - 0.572 * inward + 0.82 * extend,
      ],
      c: mix(tint(c, 1 + 0.153 * sin(f * PI)), [38, 64, 92], f ** (1.65 - lost * 0.71)),
    }
  }
  grid(78, 5, (i, j) => cornice(i, j / 5))
  for (let k = 0; k < 42; k++) {
    const j = range(3, 74),
      v = cornice(j, 0.72).p
    const w = range(0.006, 0.02)
    face(
      [
        [v[0] - w, v[1], v[2]],
        [v[0] + w, v[1], v[2]],
        [v[0], v[1] - range(0.056, 0.245), v[2]],
      ],
      [snow, ice, [104, 122, 144]],
    )
  }
  roof(-0.03, 3.285, 7.16, 0.31, 0.15, tint(trim, 0.8))
  for (let i = 0; i < 5; i++) {
    const offset = -0.124 + i * 0.099
    board(
      [1.68 * side + side * 0.88 * offset, ridge - 1.68 * slope + 0.475 * offset, 3.352],
      [7.16, 0.096, 0.056],
      tint(wood, range(0.76, 1.17)),
      angle,
    )
  }
  roof(-0.24, 2.79, 6.24, 0.13, 0.4, [131, 60, 30])
  part("Firelight")
  for (let j = 0; j < 18; j++) {
    const u = j * 0.176 + 0.09
    const heat = terrainNoise(j * 1.78, 4.3 * side)
    const radius = 0.029 + heat * 0.005
    const bulb = (a, r) =>
      home([side * u + cos(a) * r, ridge - u * slope - 0.1 + sin(a) * r, 3.413])
    const light = tint([255, 215 + 16 * heat, 112 + 25 * heat], 0.94 + 0.13 * heat)
    for (let i = 0; i < 8; i++) {
      const a = (i * PI) / 4
      face(
        [bulb(0, 0), bulb(a, radius), bulb(a + PI / 4, radius)],
        [light, tint(light, 0.77), tint(light, 0.77)],
      )
    }
  }
  part("Chalet")
  box([side * 3.32, -0.2, 0], [0.29, 0.73, 6.5], trim)
  for (let j = -3; j <= 3; j++) box([3.16 * side, -0.08, j], [0.22, 1.08, 0.14], wood)
}
for (let i = 0; i < 16; i++) {
  const soot = smooth(8, 15, i)
  box(
    [1.31, 5.43 + 0.085 * i, -1.42],
    [0.65 + 0.012 * sin(i * 7), 0.072, 0.73],
    tint(mix([69, 78, 94], [39, 42, 52], soot), range(0.81, 1.2)),
  )
}
box([1.31, 5.49, -1.42], [0.63, 2.58, 0.72], [39, 48, 74])
box([1.31, 6.8, -1.42], [0.83, 0.21, 0.92], trim)
grid(8, 8, (i, j) => {
  const u = (i - 4) / 4,
    v = (j - 4) / 4
  return {
    p: home([
      1.31 + u * 0.417,
      6.91 + 0.17 * (1 - u * u) * (1 - v * v) * (1 + u) + range(0, 0.039),
      -1.42 + v * 0.461,
    ]),
    c: tint(snow, 0.96 + 0.13 * v - 0.21 * u),
  }
})
for (const s of [-1, 1]) {
  for (let i = 0; i < 6; i++) {
    const x = s * (1.16 + i * 0.39)
    board([x, 0.82, 3.87], [0.93, 0.084, 0.084], wood, PI / 2)
  }
  board([s * 2.13, 1.29, 3.87], [2.07, 0.105, 0.12], wood)
  grid(22, 4, (i, j) => {
    const a = (j * PI) / 4
    const grip = s > 0 ? smooth(0.83, 4.7, abs(i - 2)) : smooth(0, 2.66, i + 1)
    const pile = 0.093 + 0.044 * terrainNoise(i * 0.41, s * 3.5) + range(0, 0.019)
    return {
      p: home([
        s * (1.09 + (i * 2.08) / 22),
        1.324 + sin(a) * pile * grip,
        3.87 + cos(a) * (0.04 + 0.041 * grip),
      ]),
      c: tint(snow, 0.5 + 0.51 * sin(a)),
    }
  })
  box([s * 3.1, 1.28, 0.44], [0.1, 0.12, 6.94], wood)
  box([s * 3.1, 1.366, 0.44], [0.15, 0.09, 6.94], ice)
  for (let i = 0; i < 12; i++) box([s * 3.1, 0.83, 3.86 - i * 0.61], [0.08, 0.89, 0.08], wood)
}
const drift = (x, z) =>
  0.29 * sin(0.51 * x + 0.36 * z) +
  0.14 * cos(0.78 * x - 0.43 * z) +
  0.11 * sin(x * 0.8 + z * 0.87) +
  0.034 * sin(x * 3.9 + sin(z * 2)) * cos(z * 2.4) +
  0.016 * cos(z * 4.6 - x * 2.1)
const ground = (x, z) => {
  const f = min(1, Math.hypot(x - 7, z) / 6)
  const bank = 0.42 * exp(-(((x - 8.46) / 1.66) ** 2 + ((z - 4.6) / 1.49) ** 2))
  return -0.21 + bank + drift(x, z) * f + 0.012 * max(0, z - 3) ** 2 + max(0, abs(x - 3) - 8) * 0.28
}
const trail = (z) => 4.25 + 1.52 * sin((z - 4) * 0.76) - 0.55 * (z - 4)
const lamps = [
  [1.78, 5.7],
  [5.75, 7.2],
]
const grove = [
  [11.5, 2, 8.55, 0.95],
  [12.3, 4.7, 7, 0.76],
  [10.4, 6, 5.78, 0.93],
  [9.32, 6.56, 3.61, 0.86],
  [8.8, 7.59, 2.7, 0.51],
  [1.08, 1.7, 4.32, 0.68],
  [2.27, 1.44, 2.85, 0.89],
  [-0.4, 2.7, 3.74, 0.73],
  [-2, 4, 2.71, 0.77],
  [-7, 7, 3.7, 0.43],
  [-10, 6, 6, 0.71],
  [-12, 5, 9.8, 0.73],
  [-14, 3, 7.7, 0.85],
  [8.2, 10.7, 3.8, 0.31],
  [-5.9, 10, 3.08, 0.28],
]
// Project the existing boot trail into the snow surface itself.
const prints = []
for (let i = 0, z = 4.19; z < 11.6; i++) {
  const turn = Math.atan(1.52 * 0.76 * cos((z - 4) * 0.76) - 0.55)
  const step = (i % 2 ? 0.107 : -0.107) + 0.038 * sin(i * 2.8)
  prints.push({
    x: trail(z) + step * cos(turn),
    z: z - step * sin(turn),
    c: cos(turn),
    s: sin(turn),
  })
  z += (0.49 + 0.059 * sin(i * 1.48)) * cos(turn)
}
part("Snowfield")
function field(x, z) {
  let y = ground(x, z)
  const slopeX = (ground(x + 0.16, z) - ground(x - 0.16, z)) / 0.32
  const slopeZ = (ground(x, z + 0.16) - ground(x, z - 0.16)) / 0.32
  const moon = 0.54 + 0.69 * slopeX + 0.37 * slopeZ + 0.12 * sin(1.3 * x + z * 1.4)
  let c = mix([31, 50, 87], [140, 184, 219], moon)
  c = mix(c, [32, 51, 91], (z - 7) / 6)
  c = mix(c, [31, 58, 112], 0.64 * exp(-(((x - 9) / 5) ** 2 + ((z - 1.7) / 3) ** 2)))
  c = mix(c, [103, 137, 167], 0.3 * exp(-(((x - trail(z)) / 0.9) ** 2)))
  // Bake soft contact shadows into the point colors, including the uphill side of the steps.
  let occlusion = 0
  for (const [tx, tz, h] of grove) {
    const d = ((x - tx - 0.13 * h) ** 2 + (z - tz + 0.054 * h) ** 2) / (0.24 * h) ** 2
    const shade = ((x - tx - 0.21 * h) / (0.4 * h)) ** 2 + ((z - tz + 0.08 * h) / (0.092 * h)) ** 2
    occlusion = max(occlusion, 0.96 * exp(-d), 0.73 * exp(-shade))
  }
  const side = (x - 7) * 0.82 + z * 0.572
  const depth = -(x - 7) * 0.572 + z * 0.82
  const edge = max(0, abs(side) - 3.57) ** 2 + max(0, abs(depth) - 3.55) ** 2
  c = mix(c, [16, 34, 72], max(occlusion, 0.92 * exp(-edge * 1.9)))
  const gust = terrainNoise(x * 2.1 + z * 0.31, z * 4.6)
  const fluting = terrainNoise(x * 1.7, z * 8 + 0.6 * gust)
  const bank = smooth(1.55, 0.28, Math.hypot(x - 8.3, z - 4.65))
  y += 0.021 * gust + 0.016 * fluting + 0.082 * bank
  c = tint(c, 1 + 0.047 * gust + 0.082 * fluting - 0.13 * bank)
  for (const lamp of lamps) {
    const d = Math.hypot(x - lamp[0], z - lamp[1])
    y += 0.06 * smooth(0.51, 0.06, d)
    c = tint(c, 1 - 0.4 * smooth(0.44, 0.08, d))
  }
  for (const boot of prints) {
    const dz = z - boot.z,
      dx = x - boot.x
    if (abs(dx) > 0.28 || abs(dz) > 0.28) continue
    const v = (dx * boot.s + dz * boot.c) / 0.152
    const u = (dx * boot.c - dz * boot.s) / (0.069 - 0.008 * v + 0.003 * gust)
    const radius = (abs(u) ** 2.5 + abs(v) ** 3) ** (1 / 2.7)
    const cavity = smooth(1.14, 0.58, radius)
    const rim = exp(-(((radius - 1.17) / 0.211) ** 2))
    const heel = smooth(0.26, 0.4, v)
    const tread = 0.007 * cos(v * 27) * cavity
    y += 0.022 * rim - (0.069 + 0.014 * heel) * cavity + tread
    c = mix(c, [27, 44, 73], cavity * 0.91)
    c = tint(c, 1 + 0.21 * rim + 0.16 * u * rim + 0.15 * cavity * cos(24 * v))
  }
  return { p: [x, y, z], c }
}
// Bisect only edges near prints. Both adjoining faces split a shared
// edge by exactly the same criterion to avoid cracks across the boundary.
function powderFace(a, b, c) {
  const points = [a, b, c]
  let edge = -1,
    longest = 0.042
  for (let k = 0; k < 3; k++) {
    const [x, , z] = points[k].p
    const [tx, , tz] = points[(k + 1) % 3].p
    const len = Math.hypot(tx - x, tz - z)
    if (len <= longest) continue
    const mx = (x + tx) * 0.5,
      mz = (z + tz) * 0.5
    if (prints.some((boot) => Math.hypot(mx - boot.x, mz - boot.z) < 0.181 + 0.34 * len)) {
      edge = k
      longest = len
    }
  }
  if (edge < 0) {
    face(
      points.map((t) => t.p),
      points.map((t) => t.c),
    )
    return
  }
  const start = points[edge],
    end = points[(edge + 1) % 3],
    opposite = points[(edge + 2) % 3]
  const mid = field((start.p[0] + end.p[0]) * 0.5, (start.p[2] + end.p[2]) * 0.5)
  powderFace(start, mid, opposite)
  powderFace(mid, end, opposite)
}
function grid(nx, ny, sample, project) {
  let previous
  for (let j = 0; j <= ny; j++) {
    const row = Array.from({ length: nx + 1 }, (_, i) => sample(i, j))
    if (previous)
      for (let i = 1; i <= nx; i++) {
        const cell = [previous[i - 1], row[i - 1], row[i], previous[i]]
        if (rand() < 0.5) cell.push(cell.shift())
        for (const a of [
          [0, 1, 2],
          [0, 2, 3],
        ]) {
          if (target === objects.get("Snowfield")) {
            powderFace(...a.map((k) => cell[k]))
            continue
          }
          const points = a.map((k) => cell[k].p)
          face(
            points,
            a.map((k) => cell[k].c),
          )
          if (project) for (const p of points) (target.uvs ??= []).push(...project(p))
        }
      }
    previous = row
  }
}
seed = 371
grid(101, 59, (i, j) =>
  field(i * 0.38 - 18 + range(-0.06, 0.06), j * 0.37 - 7 + range(-0.07, 0.07)),
)
part("Chalet")
for (const [x, z] of lamps) {
  const y = ground(x, z)
  box([x, y + 0.35, z], [0.085, 1.04, 0.085], wood, world)
  box([x, y + 0.87, z], [0.27, 0.09, 0.27], trim, world)
  box([x, y + 1.21, z], [0.32, 0.038, 0.32], trim, world)
  for (let j = 0; j < 12; j++) {
    const ring = (k, r, v) => [x + r * cos((k * PI) / 6), y + v, z + r * sin((k * PI) / 6)]
    face(
      [
        ring(j, 0.216, 1.218),
        ring(j + 1, 0.216, 1.218),
        ring(j + 1, 0.05, 1.34),
        ring(j, 0.05, 1.34),
      ],
      tint(trim, 1.3 + 0.46 * cos((j * PI) / 6)),
    )
    const edge = (k) => ring(k, 0.193 + 0.009 * sin(k * 3), 1.27 + 0.025 * sin(k * 2.2))
    face([edge(j), edge(j + 1), ring(j, 0, 1.39)], [ice, snow, [183, 218, 249]])
  }
  box([x, y + 1.394, z], [0.062, 0.082, 0.062], trim, world)
  for (const i of [-1, 1])
    for (const j of [-1, 1])
      box([x + 0.11 * i, y + 1.04, z + 0.11 * j], [0.026, 0.31, 0.026], wood, world)
  box([x, y + 0.08, z], [0.19, 0.21, 0.19], trim, world)
  part("Firelight")
  for (let k = 0; k < 10; k++) {
    const i = k / 10
    box(
      [x, y + 0.93 + i * 0.275, z],
      [0.203, 0.028, 0.203],
      mix([241, 130, 34], [255, 245, 177], sin(i * PI)),
      world,
    )
  }
  part("Chalet")
}
// Boughs radiate in an irregular spiral. Each has its own droop, azimuth and snow load.
function foliage(points, colors, x, y, w, h) {
  face(points, colors)
  const uv = (target.uvs ??= [])
  for (const [s, t] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ])
    uv.push((x + s * w) / 1024, 1 - (y + t * h) / 1152)
}
function distantTree(x, y, z, h, tintColor) {
  const w = h * range(0.21, 0.32)
  const lean = range(-0.034, 0.034) * h
  foliage(
    [
      [x - w + lean, y + h, z],
      [x + w + lean, y + h, z],
      [x + w, y, z],
      [x - w, y, z],
    ],
    [tintColor, tintColor, tint(tintColor, 0.53), tint(tintColor, 0.53)],
    Math.floor(rand() * 4) * 256 + 1,
    513,
    254,
    510,
  )
}
function fir(x, z, originalHeight, light) {
  const h = originalHeight * range(0.91, 1.09)
  const y = ground(x, z) - 0.16
  const lean = range(-0.067, 0.067) * h
  const r = range(0.175, 0.245)
  const count = Math.floor((86 + 8 * h) * range(0.86, 1.22))
  const base = range(0.074, 0.21)
  const side = range(0, 2 * PI)
  const core = [123, 107, 86]
  const gap = range(0.23, 0.76)
  const winter = range(0.63, 1.05)
  const whorls = range(9, 16)
  // The opaque texel below the branches covers the tapering trunk.
  foliage(
    [
      [x + lean - 0.01, y + h, z],
      [x + lean + 0.01, y + h, z],
      [x + h * 0.021, y, z],
      [x - h * 0.021, y, z],
    ],
    core,
    128,
    990,
    0.2,
    0.2,
  )
  for (let i = 0; i < count; i++) {
    const level = (i + rand() * 0.75) / count
    const t = min(1, level + 0.009 * sin(level * whorls * 2 * PI) + range(-0.007, 0.007))
    const angle = i * 2.39996 + range(-0.53, 0.53) + side
    const a = cos(angle),
      b = sin(angle)
    const bend = t * (1 - base) + base
    const ox = x + lean * bend,
      oy = y + h * bend
    // A missing sector leaves a gap across several adjacent whorls.
    const damaged = abs(t - gap) < 0.049 && cos(angle - side) > 0.41
    if ((damaged && rand() < 0.68) || rand() < 0.054) continue
    const broken = damaged || rand() < 0.063
    const exposure = 0.53 + 0.28 * cos(angle + 0.7) + 0.19 * sin(21 * t + side)
    const length =
      h *
      r *
      (1 - 0.97 * t) ** 0.73 *
      (broken ? range(0.16, 0.44) : range(0.71, 1.31)) *
      (0.93 + 0.15 * sin(t * 24 + side))
    const pitch = range(0.015, 0.33) - 0.94 * t ** 4 + (broken ? 0.51 : 0)
    // Projected catchment of the shoot. Snow slides off near-vertical leaders.
    const retention = (1 + pitch * pitch) ** -2.7
    const load = broken
      ? 0
      : Math.floor(
          min(
            3,
            max(0, (1.15 + 1.65 * t + exposure * 1.65 + range(-0.85, 0.84)) * winter * retention),
          ),
        )
    const sag = length * load * (0.039 + 0.055 * (1 - t))
    const drop = length * pitch + sag * 0.73
    const height = length * range(0.48, 0.76)
    const tip = [ox + length * a, oy - drop, z + length * b]
    const twist = range(-0.47, 0.47)
    const q = 0.67 + light * (0.3 + 0.19 * t - 0.22 * a) + range(-0.13, 0.095)
    const end = tint([183, 219, 247], q)
    const root = tint(end, 0.47 + 0.21 * t)
    const start = [ox - 0.12 * length * a, oy, z - 0.12 * length * b]
    const along = (u) => {
      const at = mix(start, tip, u)
      at[1] -= 4 * u * (1 - u) * sag * 0.49
      return at
    }
    // Anchor each card to the bent stem. Random rolls expose the needle
    // clusters edge-on as well as head-on. Only the upright layer holds snow.
    const shoot = (
      from,
      to,
      azimuth,
      roll,
      cardHeight,
      tile,
      baseColor,
      tipColor,
      u0 = 0,
      u1 = 1,
    ) => {
      const normal = [sin(roll) * sin(azimuth), cos(roll), -sin(roll) * cos(azimuth)]
      const lift = (p, d) => p.map((v, k) => v + normal[k] * cardHeight * d)
      foliage(
        [lift(from, 0.42), lift(to, 0.42), lift(to, -0.58), lift(from, -0.58)],
        [baseColor, tipColor, tint(tipColor, 0.74), tint(baseColor, 0.7)],
        (tile % 2) * 512 + 1 + u0 * 510,
        Math.floor(tile / 2) * 256 + 1,
        510 * (u1 - u0),
        254,
      )
    }
    // More than one plane is visible at the nearest tree line. Roll a
    // separate top surface over the needles here, keeping the sides bare.
    const near = x > 0 && x < 11 && z > 4.5 && z < 9
    const close = near && !broken && length > 0.24 && (b > -0.18 || a < -0.5)
    const front = close && z > 6.3 && a < 0.45
    const profile = close ? 0 : load
    if (sag > 0.026 && (near || length > 0.9)) {
      const mid = along(0.54)
      const shade = mix(root, end, 0.57)
      shoot(start, mid, angle, twist, height, profile, root, shade, 0, 0.54)
      shoot(mid, tip, angle, twist, height, profile, shade, end, 0.54, 1)
    } else shoot(start, tip, angle, twist, height, profile, root, end)
    // Use a separate sequence for understory detail to preserve the spiral.
    const keep = seed
    const layers = broken ? 0 : near ? 3 : length > 0.29 && abs(x) < 12 ? 2 : 1
    for (let k = 0; k < layers; k++) {
      const sign = k % 2 ? -1 : 1
      const azimuth = angle + sign * range(0.12, 0.6)
      const roll = sign * range(0.52, 1.43)
      const u = k === 2 ? range(0.39, 0.57) : range(0.04, 0.26)
      const anchor = along(u)
      const size = length * range(0.73, 1.12) * (1 - u)
      const v = along(min(1, u + size / length))
      const endPoint = [
        anchor[0] + cos(azimuth) * size,
        v[1] + size * range(-0.16, 0.085),
        anchor[2] + sin(azimuth) * size,
      ]
      shoot(
        anchor,
        endPoint,
        azimuth,
        roll,
        size * range(0.46, 0.78),
        0,
        tint(root, 0.78),
        tint(end, range(0.7, 0.96)),
      )
    }
    if (close) {
      const radius = height * (0.118 + 0.011 * load)
      const at = (u, v, rise) => {
        const [cx, cy, cz] = along(u)
        return [cx + b * v, cy + rise, cz - a * v]
      }
      if (load) {
        const steps = front ? 9 : 4
        const segments = front ? 4 : 2
        const rows = []
        const offset = range(0.19, 0.36)
        const reach = range(0.81, 0.95) - offset
        const bank = range(-0.022, 0.022)
        for (let j = 0; j <= steps; j++) {
          const fraction = j / steps
          const u = offset + reach * fraction
          const taper = sin(PI * fraction) ** 0.64
          const width = radius * (0.9 + load * 0.15) * (0.61 + 0.39 * taper) * range(0.85, 1.12)
          const top =
            height *
            (0.063 -
              0.064 * fraction +
              0.028 * sin(u * 11 + angle) +
              0.013 * load +
              0.071 * taper +
              range(-0.012, 0.012))
          const lateral = height * 0.024 * sin(8 * u + angle)
          rows.push(
            Array.from({ length: segments + 1 }, (_, k) => {
              const s = (k / segments) * 2 - 1
              const edge = abs(s) ** 2.3
              const elevation =
                top -
                edge * height * (0.046 + 0.012 * load) +
                s * bank * height +
                range(-0.006, 0.006) * height
              return {
                p: at(u, width * s + lateral, elevation),
                c: tint(
                  mix(root, end, 0.58 + 0.42 * fraction),
                  (0.64 + 0.32 * taper) * (1 - 0.49 * edge) * range(0.92, 1.04),
                ),
              }
            }),
          )
        }
        for (let j = 0; j < steps; j++) {
          for (let k = 0; k < segments; k++) {
            const patch = [rows[j][k], rows[j + 1][k], rows[j + 1][k + 1], rows[j][k + 1]]
            foliage(
              patch.map((v) => v.p),
              patch.map((v) => v.c),
              1 + (510 * j) / steps,
              1025 + (126 * k) / segments,
              510 / steps,
              126 / segments,
            )
          }
        }
      }
      // Short sprays pass through the upper crust and continue around
      // both sides of the bough. Each has a different tilt and length.
      const fans = front ? 25 : 7
      for (let j = 0; j < fans; j++) {
        const u = 0.21 + (0.65 * (j + rand())) / fans
        const s = j % 2 ? 1 : -1
        const rise = range(-0.032, 0.159) * height
        const d = range(0.086, 0.31)
        const yaw = range(0.12, 0.48) * height * s
        const v = at(u, s * radius * 0.17, rise)
        const fanTip = at(min(0.99, u + d), yaw, rise + height * range(-0.21, 0.066))
        const roll = range(-1.43, 1.43)
        const fan = (center, dir) => [
          center[0] + dir * b * sin(roll),
          center[1] + dir * cos(roll),
          center[2] - dir * a * sin(roll),
        ]
        const halfSpan = height * range(0.069, 0.15)
        const tipTint = tint(end, range(0.85, 1.19))
        foliage(
          [fan(v, halfSpan), fan(fanTip, halfSpan), fan(fanTip, -halfSpan), fan(v, -halfSpan)],
          [root, tipTint, tipTint, root],
          513 + 256 * (j % 2),
          1025,
          254,
          126,
        )
      }
    }
    seed = keep
    // Split the exposed tips in another plane. Secondary shoots are
    // sparser and carry less snow beneath the primary bough.
    if (!broken && rand() < 0.32 && length > 0.31) {
      const toward = angle + (rand() < 0.5 ? -1 : 1) * range(0.54, 1.35)
      const fork = along(range(0.43, 0.77))
      const size = length * range(0.29, 0.58)
      const fall = range(-0.2, 0.56)
      const endPoint = [
        fork[0] + cos(toward) * size,
        fork[1] - size * fall,
        fork[2] + sin(toward) * size,
      ]
      shoot(
        fork,
        endPoint,
        toward,
        -twist * 0.84,
        size * (0.55 + 0.16 * cos(angle)),
        abs(fall) > 0.32 ? 0 : max(0, load - 1),
        root,
        end,
      )
    }
  }
}
seed = 3656541835
part("Firs")
for (const [x, z, h, v] of grove) fir(x, z, h, v)
for (const [x, z, h] of [
  [-3, 2.2, 5.12],
  [-1, 1.7, 2.33],
  [1.56, 0.14, 5.32],
  [10.32, 4.61, 4.8],
  [13.71, 1.16, 7.43],
])
  fir(x, z, h, 0.74)
seed = 3012915923
for (let i = 0; i < 115; i++) {
  const x = range(-21, 21),
    z = range(-7, -2.6)
  if (x > 3.7 && x < 11 && z > -5) continue
  const h = range(2.5, 5.13) + max(0, abs(x) - 9) * 0.34
  distantTree(x, ground(x, z) - 0.28, z, h, tint([120, 158, 218], range(0.58, 1.08)))
}
part("Foothills")
for (let row = 0; row < 3; row++) {
  for (let i = 0; i <= 180; i++) {
    const x = i * 0.39 - 35,
      z = -19 + row * 4 + rand()
    const top =
      2.7 - row * 0.32 + 1.42 * cos(0.22 * x + row) + 0.45 * sin(x * 0.57) + range(0.1, 1.25)
    distantTree(x, -4, z, top + 4, tint([100, 143, 193], range(0.7, 1.1)))
  }
}
// Retain both mountain ranges. Concentrate vertices along their silhouettes
// and put small fractures and grazing shadows in the shared surface map.
part("Summits")
for (const layer of [0, 1]) {
  const { crest, relief } = rangeProfile(layer)
  const columns = layer ? 400 : 334
  const rows = layer ? 12 : 9
  grid(
    columns,
    rows,
    (col, row) => {
      const u = (2 * col) / columns - 1
      const x = 44 * u + 16 * u ** 5
      const peak = crest(x)
      const y = peak - (peak + 4.1) * (row / rows) ** 1.21
      return { p: [x, y, relief(x, y)], c: [255, 255, 255] }
    },
    ([x, y]) => mapUV(layer, x, y),
  )
}
for (const [name, data] of objects) {
  if (params.only && !params.only.includes(name)) continue
  const current = D.objects.get(name)
  if (!current) {
    const ob = D.objects.new(name, D.meshes.new(name))
    C.scene.collection.objects.link(ob)
  }
  await bulk.mesh_upload({
    object: name,
    positions: new Float32Array(data.xyz),
    face_vertices: new Int32Array(data.faces),
    face_sizes: new Int32Array(data.sizes),
    colors: new Float32Array(data.colors),
    color_domain: "POINT",
    ...(data.uvs ? { uvs: new Float32Array(data.uvs) } : {}),
    smooth: true,
  })
}
if (!C.scene.camera) {
  const lens = D.cameras.new("Winter")
  const camera = D.objects.new("Landing", lens)
  C.scene.collection.objects.link(camera)
  C.scene.camera = camera
  camera.location = [7 - 0.214 * 28.8, -21, 4.32]
  camera.rotation_euler = [PI / 2, 0, 0]
  lens.lens = (36 * 21) / 28.8
  C.scene.render.resolution_x = 1440
  C.scene.render.resolution_y = 880
  C.scene.render.film_transparent = true
  C.scene.view_settings.view_transform = "Standard"
}
function previewMaterial(name, isFoliage = false) {
  const mat = D.materials.get(name) ?? D.materials.new(name)
  const { nodes, links } = mat.node_tree
  nodes.clear()
  const node = (type, x, y = 0) => {
    const n = nodes.new("ShaderNode" + type)
    n.location = [x, y]
    return n
  }
  const pigment = node("VertexColor", -850)
  pigment.layer_name = "Color"
  const emission = node("Emission", -320)
  const output = node("OutputMaterial", 180)
  if (name === "Rock and ice") {
    const map = node("TexImage", -710)
    const old = D.images.get("Alpine relief")
    if (params.alpine) {
      if (old) old.name = "Prior relief"
      map.image = D.images.load(params.alpine)
      map.image.name = "Alpine relief"
      map.image.pack()
      if (old && old.users === 0) D.images.remove(old)
    } else map.image = old
    map.extension = "EXTEND"
    links.new(map.outputs[0], emission.inputs[0])
    links.new(emission.outputs[0], output.inputs[0])
  } else if (isFoliage) {
    const texture = node("TexImage", -870, 310)
    const previous = D.images.get("Winter boughs")
    if (params.spruce) {
      if (previous) previous.name = "Prior boughs"
      texture.image = D.images.load(params.spruce)
      texture.image.name = "Winter boughs"
      texture.image.pack()
      if (previous && previous.users === 0) D.images.remove(previous)
    } else texture.image = previous
    const scale = node("MixRGB", -525)
    scale.blend_type = "MULTIPLY"
    scale.inputs[0].default_value = 1
    links.new(pigment.outputs[0], scale.inputs[1])
    links.new(texture.outputs[0], scale.inputs[2])
    const position = node("NewGeometry", -1130, -310)
    const separate = node("SeparateXYZ", -900, -310)
    links.new(position.outputs[0], separate.inputs[0])
    const depth = node("MapRange", -685, -305)
    depth.inputs[1].default_value = -1.8
    depth.inputs[2].default_value = 20
    depth.inputs[3].default_value = 0.007
    depth.inputs[4].default_value = 0.72
    links.new(separate.outputs[1], depth.inputs[0])
    const haze = node("MixRGB", -495, -292)
    haze.inputs[2].default_value = [0.061, 0.158, 0.29, 1]
    links.new(depth.outputs[0], haze.inputs[0])
    links.new(scale.outputs[0], haze.inputs[1])
    links.new(haze.outputs[0], emission.inputs[0])
    const transparent = node("BsdfTransparent", -320, 200)
    const mask = node("MixShader", -75)
    // The edge of a crossed needle card has no visible width. Fade it
    // at grazing incidence so the neighbouring sprays take over.
    const facing = node("VectorMath", -860, -610)
    facing.operation = "DOT_PRODUCT"
    links.new(position.outputs.get("Normal"), facing.inputs[0])
    links.new(position.outputs.get("Incoming"), facing.inputs[1])
    const fade = node("MapRange", -625, -640)
    fade.inputs[1].default_value = 0.025
    fade.inputs[2].default_value = 0.205
    const both = node("Math", -775, -800)
    both.operation = "ABSOLUTE"
    links.new(facing.outputs.get("Value"), both.inputs[0])
    links.new(both.outputs[0], fade.inputs[0])
    const alpha = node("Math", -387, -552)
    alpha.operation = "MULTIPLY"
    links.new(texture.outputs[1], alpha.inputs[0])
    links.new(fade.outputs[0], alpha.inputs[1])
    links.new(alpha.outputs[0], mask.inputs[0])
    links.new(transparent.outputs[0], mask.inputs[1])
    // The red channel separates snow from blue-green needles. The alpha
    // cutout applies to both the baked sky fill and the scattered light.
    const snowMask = node("MapRange", -550, 515)
    const split = node("SeparateXYZ", -710, 495)
    links.new(texture.outputs[0], split.inputs[0])
    links.new(split.outputs[0], snowMask.inputs[0])
    snowMask.inputs[1].default_value = 0.033
    snowMask.inputs[2].default_value = 0.13
    const crust = node("BsdfPrincipled", -240, 540)
    crust.name = "Fir snow"
    crust.inputs.get("Roughness").default_value = 0.89
    crust.inputs.get("Subsurface Weight").default_value = 0.055
    crust.inputs.get("Subsurface Scale").default_value = 0.006
    crust.inputs.get("Specular IOR Level").default_value = 0.18
    links.new(scale.outputs[0], crust.inputs.get("Base Color"))
    const balance = node("MixShader", 260, 190)
    links.new(snowMask.outputs[0], balance.inputs[0])
    links.new(emission.outputs[0], balance.inputs[1])
    const litSnow = node("AddShader", 155, 450)
    links.new(emission.outputs[0], litSnow.inputs[0])
    links.new(crust.outputs[0], litSnow.inputs[1])
    links.new(litSnow.outputs[0], balance.inputs[2])
    links.new(balance.outputs[0], mask.inputs[2])
    links.new(mask.outputs[0], output.inputs[0])
  } else {
    const p = node("NewGeometry", -1200, -350)
    const noise = node("TexNoise", -970, -320)
    noise.inputs.get("Scale").default_value = 6.7
    noise.inputs.get("Detail").default_value = 7
    noise.inputs.get("Roughness").default_value = 0.79
    links.new(p.outputs[0], noise.inputs[0])
    const rangeNode = node("MapRange", -732, -320)
    rangeNode.inputs[3].default_value = 0.09
    rangeNode.inputs[4].default_value = 1.82
    const cabin = name === "Polar night"
    let surfaceMask
    if (cabin) {
      const uv = node("UVMap", -1750, 220)
      const separate = node("SeparateXYZ", -1500, 520)
      links.new(uv.outputs[0], separate.inputs[0])
      const isWood = node("Math", -1280, 550)
      isWood.operation = "GREATER_THAN"
      isWood.inputs[1].default_value = 0
      links.new(separate.outputs[0], isWood.inputs[0])
      surfaceMask = isWood.outputs[0]
      const vector = node("VectorMath", -1460, 220)
      vector.operation = "MULTIPLY"
      // The packed Lygia tile is data. Reverse V to match glTF UV export.
      vector.inputs[1].default_value = [0.43, -0.85, 1]
      links.new(uv.outputs[0], vector.inputs[0])
      const timber = node("TexImage", -1260, 180)
      const old = D.images.get("Winter grain")
      if (params.grain) {
        if (old) old.name = "Prior grain"
        timber.image = D.images.load(params.grain)
        timber.image.name = "Winter grain"
        timber.image.colorspace_settings.name = "Non-Color"
        timber.image.pack()
        if (old && old.users === 0) D.images.remove(old)
      } else timber.image = old
      links.new(vector.outputs[0], timber.inputs[0])
      const grain = node("SeparateXYZ", -1030, 200)
      links.new(timber.outputs[0], grain.inputs[0])
      const select = node("MixRGB", -970, 250)
      links.new(isWood.outputs[0], select.inputs[0])
      links.new(noise.outputs[0], select.inputs[1])
      links.new(grain.outputs[2], select.inputs[2])
      links.new(select.outputs[0], rangeNode.inputs[0])
      const base = node("MapRange", -720, 450)
      base.inputs[3].default_value = 1
      base.inputs[4].default_value = 0.27
      links.new(isWood.outputs[0], base.inputs[0])
      links.new(base.outputs[0], emission.inputs[1])
    } else links.new(noise.outputs[0], rangeNode.inputs[0])
    const surface = node("MixRGB", -545)
    surface.blend_type = "MULTIPLY"
    surface.inputs[0].default_value = name === "Cabin lights" ? 0.22 : 1
    links.new(pigment.outputs[0], surface.inputs[1])
    links.new(rangeNode.outputs[0], surface.inputs[2])
    links.new(surface.outputs[0], emission.inputs[0])
    if (name === "Drifts" || name === "Polar night") {
      const diffuse = node("BsdfPrincipled", -260, -250)
      diffuse.inputs.get("Roughness").default_value = 0.91
      diffuse.inputs.get("Subsurface Weight").default_value = 0.035
      diffuse.inputs.get("Subsurface Scale").default_value = 0.009
      const add = node("AddShader", -30)
      if (!cabin) {
        emission.name = "Sky fill"
        diffuse.inputs[0].default_value = [0.71, 0.79, 0.91, 1]
      } else {
        links.new(surface.outputs[0], diffuse.inputs.get("Base Color"))
        const finish = node("MapRange", -514, -584)
        finish.inputs[3].default_value = 0.89
        finish.inputs[4].default_value = 0.57
        links.new(surfaceMask, finish.inputs[0])
        links.new(finish.outputs[0], diffuse.inputs.get("Roughness"))
        const translucent = node("MapRange", -425, -832)
        translucent.inputs[3].default_value = 0.045
        translucent.inputs[4].default_value = 0
        links.new(surfaceMask, translucent.inputs[0])
        links.new(translucent.outputs[0], diffuse.inputs.get("Subsurface Weight"))
        diffuse.inputs.get("Specular IOR Level").default_value = 0.17
        const bump = node("Bump", -504, -310)
        bump.inputs.get("Distance").default_value = 0.003
        bump.inputs.get("Strength").default_value = 0.34
        links.new(rangeNode.outputs[0], bump.inputs.get("Height"))
        links.new(bump.outputs[0], diffuse.inputs.get("Normal"))
      }
      links.new(emission.outputs[0], add.inputs[0])
      links.new(diffuse.outputs[0], add.inputs[1])
      links.new(add.outputs[0], output.inputs[0])
    } else {
      // A thin reflective coat preserves the lit room through the glass.
      const coat = node("BsdfPrincipled", -265, -220)
      coat.inputs.get("Base Color").default_value = [0.012, 0.026, 0.054, 1]
      coat.inputs.get("Roughness").default_value = 0.36
      coat.inputs.get("Specular IOR Level").default_value = 0.064
      coat.inputs.get("IOR").default_value = 1.49
      const add = node("AddShader", 0, 0)
      links.new(emission.outputs[0], add.inputs[0])
      links.new(coat.outputs[0], add.inputs[1])
      links.new(add.outputs[0], output.inputs[0])
    }
  }
  return mat
}
const daylight = previewMaterial("Polar night")
const windows = previewMaterial("Cabin lights")
const needles = previewMaterial("Frosted spruce", true)
const summits = previewMaterial("Rock and ice")
const powder = previewMaterial("Drifts")
// Capture the spill and cast shadows for the web snow material with snow-light.mjs.
function point(name, [x, y, z], energy, radius) {
  const lamp = D.lights.get(name) ?? D.lights.new(name, "POINT")
  let ob = D.objects.get(name)
  if (!ob) {
    ob = D.objects.new(name, lamp)
    C.scene.collection.objects.link(ob)
  }
  lamp.color = [1, 0.387, 0.114]
  lamp.energy = energy
  lamp.shadow_soft_size = radius
  ob.location = [x, -z, y]
}
point("Porch", home([-0.18, 1.93, 2.27]), 440, 0.36)
point("Front steps", home([-0.25, 1.22, 4.58]), 21, 0.61)
for (const [x, z] of lamps) point("Lantern " + x, [x, ground(x, z) + 0.87, z + 0.09], 43, 0.28)
C.scene.cycles.transparent_max_bounces = 64
C.scene.cycles.max_bounces = 1
C.scene.render.engine = "CYCLES"
C.scene.cycles.samples = 12
for (const name of objects.keys()) {
  const slots = D.objects.get(name).data.materials
  slots.clear()
  slots.append(
    name === "Firs" || name === "Foothills"
      ? needles
      : name === "Firelight"
        ? windows
        : name === "Summits"
          ? summits
          : name === "Snowfield"
            ? powder
            : daylight,
  )
}
const result = await ba.export.glb({ path: params.glb, objects: [...objects.keys()] })
await ba.session.save({ path: params.blend, compress: true })
return result
