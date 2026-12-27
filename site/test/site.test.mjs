import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { MeshoptDecoder } from "meshoptimizer/decoder"
import { format } from "oxfmt"
import sharp from "sharp"
import { PerspectiveCamera, Vector3 } from "three"
import {
  cachedView,
  damp,
  desktop,
  frameCamera,
  portrait as tallFrame,
  skyStops,
  softwareRendering,
} from "../src/camera.mjs"
import { brand, cardOf, install, markdownOf, moved, pages, release, site } from "../src/library.mjs"
import { demos } from "../src/demos.mjs"
import { find } from "../src/search.mjs"
import { errorsPage } from "../scripts/make-errors.mjs"
import { added, excerpt } from "../src/stage/code.mjs"
import { blueHour } from "../src/nord.mjs"
import { stroke } from "../src/stroke.mjs"
import { height, mapUV, rangeProfile, texelX, width } from "../scene/alpine.mjs"
import { winterLut } from "../src/film.mjs"
import { auroraInset, auroraProfile } from "../src/weather.mjs"
import {
  snowAnimation,
  snowCount,
  snowDrift,
  snowLight,
  snowProfile,
  snowVisibility,
} from "../src/snow.mjs"

/** Everything the pages under `dir` say. */
function textOf(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((file) => /\.mdx?$/.test(file))
    .map((file) => readFileSync(join(dir, file), "utf8"))
    .join("\n")
}

/** What each package of the installed release exports, from its type files. */
function released() {
  const types = {
    "solid-tiga": "node_modules/solid-tiga/dist/index.d.ts",
    "solid-tiga/resource": "node_modules/solid-tiga/dist/resource/index.d.ts",
    "solid-tiga/tsl": "node_modules/solid-tiga/dist/tsl/index.d.ts",
    "@solid-tiga/web": "node_modules/@solid-tiga/web/dist/index.d.ts",
    "@solid-tiga/web/editor": "node_modules/@solid-tiga/web/dist/editor.d.ts",
    "@solid-tiga/vite": "node_modules/@solid-tiga/vite/dist/index.d.ts",
  }
  const exported = Object.fromEntries(
    Object.entries(types).map(([name, file]) => {
      const code = readFileSync(file, "utf8")
      const own = [...code.matchAll(/^export declare (?:function|const|class) (\w+)/gm)]
      const lists = [...code.matchAll(/^export \{([^}]+)\}/gm)].flatMap(([, list]) =>
        list
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item && !item.startsWith("type "))
          .map((item) => item.split(" as ").at(-1)),
      )
      return [name, [...new Set([...own.map(([, id]) => id), ...lists])]]
    }),
  )
  // The site does not install this one: its tests use the source.
  exported["@solid-tiga/test"] = ["renderTest", "createTestAdapter"]
  return exported
}

function glBackend(name) {
  return {
    gl: {
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 37446 }),
      getParameter: (key) => (key === 37446 ? name : "WebGL 2"),
    },
  }
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test("software renderers can cache the first still before the first pointer move", () => {
  assert.equal(softwareRendering(glBackend("ANGLE (Google, Vulkan, SwiftShader Device)")), true)
  assert.equal(softwareRendering(glBackend("Mesa llvmpipe")), true)
  assert.equal(softwareRendering(glBackend("ANGLE (AMD, Radeon)")), false)
  assert.equal(softwareRendering({ device: { adapterInfo: { isFallbackAdapter: true } } }), true)
  assert.equal(softwareRendering({ device: {} }), false)
  assert.equal(
    softwareRendering({ gl: { getExtension: () => null, getParameter: () => "WebGL 2" } }),
    false,
  )
})

test("snow keeps ticking without camera messages and resumes without skipping ahead", () => {
  const samples = []
  const frames = new Map()
  let id = 0
  const update = snowAnimation((view, clock) => samples.push([view.dx, clock]), {
    requestAnimationFrame(fn) {
      frames.set(++id, fn)
      return id
    },
    cancelAnimationFrame(key) {
      frames.delete(key)
    },
  })
  function tick(now) {
    assert.equal(frames.size, 1)
    const [fn] = frames.values()
    frames.clear()
    fn(now)
  }
  const view = { dx: 0, active: true, paused: false, enabled: true }
  update(view)
  tick(20)
  tick(36)
  tick(52)
  update({ ...view, dx: 0.2 })
  update({ ...view, dx: 0.3 })
  tick(68)
  assert.deepEqual(samples, [
    [0, 0],
    [0, 0.016],
    [0, 0.032],
    [0.3, 0.048],
  ])
  for (const stop of [{ paused: true }, { enabled: false }, { active: false }]) {
    update({ ...view, ...stop })
    assert.equal(frames.size, 0)
    update(view)
    tick(5000)
    assert.equal(samples.at(-1)[1], 0.048)
  }
})

test("the cached camera keeps both edges covered without cropping the resting view", () => {
  for (const phone of [false, true]) {
    assert.deepEqual(cachedView(0, 0, 0, phone), { x: -0, y: 0, scale: 1 })
    for (const pointer of [-1, 0, 1]) {
      for (const scroll of [0, 0.2, 1]) {
        const { x, y, scale } = cachedView(pointer, pointer, scroll, phone)
        assert.ok(scale <= 1.024)
        assert.ok(scale >= 1 + 2 * Math.abs(x))
        assert.ok(scale >= 1 + 2 * Math.abs(y))
      }
    }
  }
})

test("the transparent WebP captures cover the full camera field", () => {
  for (const [name, frame] of [
    ["winter", desktop],
    ["winter-small", tallFrame],
  ]) {
    const image = readFileSync(`public/${name}.webp`)
    assert.equal(image.toString("ascii", 8, 16), "WEBPVP8X")
    const w = image.readUIntLE(24, 3) + 1
    const h = image.readUIntLE(27, 3) + 1
    assert.equal(w * frame.height, h * frame.width)
  }
})

test("the first camera frame matches the unstretched poster at every crop", () => {
  for (const [w, h, frame] of [
    [1440, 880, desktop],
    [1024, 850, desktop],
    [2560, 1080, desktop],
    [768, 1024, tallFrame],
    [390, 844, tallFrame],
    [320, 900, tallFrame],
  ]) {
    const poster = new PerspectiveCamera(46, frame.width / frame.height)
    const camera = new PerspectiveCamera(46, w / h)
    frameCamera(poster, frame, 0, 0, 0, true)
    frameCamera(camera, frame, 0, 0, 0)
    const scale = Math.max(
      w / frame.width,
      h / frame.height,
      Math.min(w / frame.minWidth, h / frame.minHeight),
    )
    for (const point of [
      new Vector3(5, 7, 3),
      new Vector3(1.78, 1, 5.7),
      new Vector3(12, 6, -25),
    ]) {
      const still = point.clone().project(poster)
      const live = point.clone().project(camera)
      const px = (still.x / 2 + 0.5 - frame.anchorX) * frame.width * scale + frame.anchorX * w
      const py = (0.5 - still.y / 2 - frame.anchorY) * frame.height * scale + frame.anchorY * h
      assert.ok(Math.abs(px - (live.x / 2 + 0.5) * w) < 0.01)
      assert.ok(Math.abs(py - (0.5 - live.y / 2) * h) < 0.01)
    }
  }
})

test("the camera eases in and settles without overshoot across frame rates", () => {
  for (const fps of [24, 60, 120]) {
    const axis = { value: 0, velocity: 0 }
    for (let i = 1; i <= fps * 2; i++) {
      const previous = axis.value
      const x = damp(axis, 1, 1 / fps, 6)
      assert.ok(x >= previous && x <= 1)
      if (i === fps / 2) assert.ok(Math.abs(x - 0.801) < 0.001)
    }
    assert.equal(axis.value, 1)
    assert.equal(axis.velocity, 0)
  }
})

test("mouse and scroll keep the cabin stable with stronger parallax nearby", () => {
  const camera = new PerspectiveCamera(46, 1440 / 880)
  const cabin = new Vector3(5.55, 1.93, 1.76)
  const lamp = new Vector3(5.75, 0.79, 7.32)
  frameCamera(camera, desktop, 0, 0, 0)
  const center = cabin.clone().project(camera)
  const foreground = lamp.clone().project(camera)
  frameCamera(camera, desktop, 1, 1, 0)
  const movement = cabin.clone().project(camera).sub(center)
  assert.ok(movement.x < 0 && Math.abs(movement.x) * 720 < 6)
  assert.ok(Math.abs(movement.y) * 440 < 4)
  assert.ok(lamp.clone().project(camera).x - foreground.x < movement.x)
  frameCamera(camera, desktop, 0, 0, 1)
  const shift = cabin.clone().project(camera).sub(center)
  assert.ok(Math.abs(shift.x) * 720 < 12 && Math.abs(shift.y) * 440 < 12)
})

function flakesPerMegapixel(w, h, portrait) {
  return (snowCount(w, h, portrait) * 1e6) / (w * h)
}

test("snow density follows area and stays lower on phones", () => {
  const phone = flakesPerMegapixel(390, 844, true)
  assert.ok(Math.abs(flakesPerMegapixel(320, 650, true) - phone) < 3)
  assert.ok(phone < flakesPerMegapixel(1440, 880, false))
  assert.ok(snowCount(3840, 2160, false) <= 620)
})

test("closer snow moves faster with more parallax and softer focus", () => {
  for (const portrait of [false, true]) {
    const far = snowProfile(0, 0.5, 0.5, portrait)
    const mid = snowProfile(0.5, 0.5, 0.5, portrait)
    const near = snowProfile(1, 0.5, 0.5, portrait)
    assert.ok(far.depth > mid.depth && mid.depth > near.depth)
    for (const key of ["diameter", "parallax", "fall"]) {
      assert.ok(far[key] < mid[key] && mid[key] < near[key])
      assert.ok(snowProfile(1, 1, 1, true)[key] < snowProfile(1, 1, 1, false)[key])
    }
    assert.ok(!mid.soft && near.soft && near.alpha < mid.alpha)
    assert.ok(snowProfile(1, 1, 1, portrait).fall < (portrait ? 44 : 58))
  }
})

test("only flakes in the light pool catch the warmth of a lantern", () => {
  const lights = [{ position: { x: 1, y: -2, z: -14 }, power: 1.16 }]
  assert.equal(snowLight(1, -2, 14, lights), 1)
  assert.ok(snowLight(1, -2, 15, lights) > snowLight(1, -2, 16, lights))
  assert.equal(snowLight(1, -2, 24, lights), 0)
  assert.equal(snowLight(5, -2, 14, lights), 0)
  assert.equal(snowLight(1, -2, 14, []), 0)
})

test("the shared wind stays gentle throughout a long session", () => {
  for (const start of [0, 3600]) {
    let min = Infinity,
      max = -Infinity
    for (let i = 0; i < 1200; i++) {
      const t = start + i / 10
      const drift = (snowDrift(t + 0.1) - snowDrift(t)) * 10
      min = Math.min(min, drift)
      max = Math.max(max, drift)
    }
    assert.ok(min > 0 && max < 0.5 && max - min > 0.2)
  }
})

test("snow fades near both reading areas and recovers over the cabin", () => {
  const boxes = [
    { left: 20, right: 370, top: 112, bottom: 391 },
    { left: 20, right: 370, top: 880, bottom: 1140 },
  ]
  const visibility = (y) => snowVisibility(190, y, boxes, 52)
  assert.ok(visibility(230) < 0.2)
  assert.equal(visibility(230), visibility(230 + 844))
  assert.ok(visibility(391) < visibility(417) && visibility(417) < visibility(443))
  assert.equal(visibility(570), 1)
})

test("short phones keep the aurora between the actions and the cabin", () => {
  assert.equal(auroraInset(391, 844), 0)
  for (const h of [650, 667]) {
    const buttonBottom = 329
    const inset = auroraInset(buttonBottom, h)
    for (let t = 0; t <= 120; t++) {
      const y = auroraProfile(0.67, t, true).edge + inset
      assert.ok(y * h > buttonBottom + 12)
      assert.ok(y < 0.55)
    }
  }
})

test("the aurora drifts slowly between the reading area and the roof", () => {
  // Sample two minutes at the desktop and mobile landing camera positions.
  for (const { portrait, height: viewportHeight, top, bottom, speed } of [
    { portrait: false, height: 880, top: 125, bottom: 235, speed: 2 },
    { portrait: true, height: 844, top: 403, bottom: 465, speed: 0.7 },
  ]) {
    for (const x of [0.55, 0.64, 0.7, 0.78, 0.88, 0.96]) {
      const column = auroraProfile(x, 0, portrait)
      const initial = column.edge
      let travel = 0
      for (let t = 1; t <= 120; t++) {
        const last = column.edge
        auroraProfile(x, t, portrait, column)
        const y = column.edge * viewportHeight
        assert.ok(y > top && y < bottom)
        assert.ok(Math.abs(column.edge - last) * viewportHeight < speed)
        travel = Math.max(travel, Math.abs(column.edge - initial) * viewportHeight)
      }
      assert.ok(travel > 1, "The band should still move when animation is enabled")
    }
  }
})

test("the print curve preserves neutral shadows and separates bright window tones", () => {
  const lut = winterLut()
  try {
    const { data, width: n, height: h, depth } = lut.image
    assert.equal(n, h)
    assert.equal(n, depth)
    const sample = (r, g, b) => {
      const start = 4 * ((b * n + g) * n + r)
      return data.subarray(start, start + 3)
    }
    assert.deepEqual(sample(0, 0, 0), new Uint8Array(3))
    let last = 0
    for (let i = 1; i < n; i++) {
      const [r, g, b] = sample(i, i, i)
      assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 4)
      assert.ok(r >= last)
      last = r
    }
    const white = Math.floor((n - 1) / 1.5)
    assert.ok(sample(white, white, white)[0] < last - 8)
    const [r, g, b] = sample(n - 1, white, white >> 1)
    assert.ok(r > g && g > b)
  } finally {
    lut.dispose()
  }
})

test("the standalone Lygia bake reaches the site without a runtime GLSL fetch", () => {
  const tile = readFileSync("dist/winter-grain.png")
  assert.ok(tile.equals(readFileSync("public/winter-grain.png")))
  assert.equal(tile.readUInt32BE(16), 256)
  assert.equal(tile.readUInt32BE(20), 256)
  assert.ok([2, 6].includes(tile[25]), "The noise fields require separate RGB channels")
  assert.ok(tile.length < 220 * 1024)
  assert.ok(!existsSync("dist/scene/materials.html"))
})

test("the migration replay retains moves without calling the handler for each", () => {
  const old = stroke("old")
  const last = stroke("last")
  const all = stroke("all")
  assert.equal(old.calls, 32)
  assert.equal(last.calls, 4)
  assert.equal(last.kept, 4)
  assert.equal(all.calls, 4)
  assert.equal(all.kept, 32)
  assert.deepEqual(all.points, old.points)
  assert.deepEqual(
    last.points,
    [0, 8, 16, 24, 32].map((i) => old.points[i]),
  )
})

test("the site and installation guide use the same stable Tiga release", () => {
  assert.match(release, /^\d+\.\d+\.\d+$/)
  const home = readFileSync("dist/index.html", "utf8")
  assert.ok(home.includes(`v${release}`))
  assert.ok(home.includes(`/tiga/blob/v${release}/LICENSE`))
  const upgrade = readFileSync("dist/learn/upgrading/index.html", "utf8")
  assert.ok(upgrade.includes(`@solid-tiga/test@${release}`))
  assert.doesNotMatch(home + upgrade, /0\.3\.0-beta\b/)
  for (const name of ["solid-tiga", "@solid-tiga/vite", "@solid-tiga/web"]) {
    const version = JSON.parse(
      readFileSync("node_modules/" + name + "/package.json", "utf8"),
    ).version
    assert.equal(version, release)
    assert.ok(install.includes(name + "@" + version))
  }
})

test("the Blender export has a separate snow surface and illuminated mesh", () => {
  const glb = readFileSync("public/winter.glb")
  assert.equal(glb.toString("ascii", 0, 4), "glTF")
  assert.equal(glb.readUInt32LE(4), 2)
  assert.equal(glb.readUInt32LE(8), glb.length)
  const scene = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)))
  assert.match(scene.asset.generator, /Baku/)
  assert.ok(glb.length < 3 * 1024 * 1024, "Keep the landing model below 3 MiB")
  assert.equal(scene.cameras?.length ?? 0, 0, "The preview camera stays in Blender")
  assert.equal(scene.meshes.length, 6)
  for (const name of ["Chalet", "Firelight", "Firs", "Foothills", "Snowfield", "Summits"]) {
    const node = scene.nodes.find((n) => n.name === name)
    assert.ok(node, name)
    const attributes = scene.meshes[node.mesh].primitives[0].attributes
    const vertices = scene.accessors[attributes.POSITION].count
    assert.ok(vertices > 0)
    assert.equal(scene.accessors[attributes.COLOR_0].count, vertices)
  }
})

test("the GLB preserves the transparent cutouts on both levels of the forest", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const atlas = readFileSync("scene/spruce.png")
  for (const name of ["Firs", "Foothills"]) {
    const part = scene.meshes.find((m) => m.name === name).primitives[0]
    assert.equal(
      scene.accessors[part.attributes.TEXCOORD_0].count,
      scene.accessors[part.attributes.POSITION].count,
    )
    const mat = scene.materials[part.material]
    assert.equal(mat.alphaMode, "MASK")
    const index = mat.pbrMetallicRoughness.baseColorTexture.index
    const image = scene.images[scene.textures[index].source]
    const view = scene.bufferViews[image.bufferView]
    const start = end + 8 + view.byteOffset
    assert.ok(
      atlas.equals(glb.subarray(start, start + view.byteLength)),
      name + " lost its source atlas",
    )
  }
})

test("the near boughs keep the raised snow surface and fine needle sprays", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const firs = scene.nodes.find((n) => n.name === "Firs")
  const pine = scene.meshes[firs.mesh].primitives[0]
  const mat = scene.materials[pine.material]
  const roughness = mat.pbrMetallicRoughness.roughnessFactor
  assert.ok(roughness >= 0.85 && roughness <= 0.95)
  const points = scene.accessors[pine.attributes.POSITION]
  assert.ok(points.normalized)
  assert.equal(points.componentType, 5122)
  const treeHeight = (points.max[1] / 32767) * firs.scale[1]
  assert.ok(treeHeight > 8 && treeHeight < 14, "Restore world metres after quantization")
  const atlas = readFileSync("scene/spruce.png")
  const h = atlas.readUInt32BE(20)
  assert.equal(h, 1152)
  const texels = (name) => {
    const mesh = scene.meshes.find((m) => m.name === name)
    const coords = scene.accessors[mesh.primitives[0].attributes.TEXCOORD_0]
    const view = scene.bufferViews[coords.bufferView]
    const start = end + 8 + view.byteOffset
    const compact = coords.componentType === 5123
    const read = (i) =>
      compact ? glb.readUInt16LE(start + 2 * i) / 65535 : glb.readFloatLE(start + 4 * i)
    return Array.from({ length: coords.count }, (_, i) => [read(2 * i), read(2 * i + 1)])
  }
  const near = texels("Firs")
  assert.ok(
    near.some(([u, v]) => v * h > 1024 && u < 0.5),
    "Missing top snow",
  )
  assert.ok(
    near.some(([u, v]) => v * h > 1024 && u > 0.5),
    "Missing secondary needles",
  )
  assert.ok(
    texels("Foothills").every(([, v]) => v * h >= 512 && v * h <= 1024),
    "Distant trees must stay inside their atlas row",
  )
})

test("both mountain ranges use the same relief coordinates in Blender and glTF", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const part = scene.meshes.find((mesh) => mesh.name === "Summits").primitives[0]
  const atlas = readFileSync("scene/alpine.png")
  const index = scene.materials[part.material].pbrMetallicRoughness.baseColorTexture.index
  const view = scene.bufferViews[scene.images[scene.textures[index].source].bufferView]
  const start = end + 8 + view.byteOffset
  assert.ok(atlas.equals(glb.subarray(start, start + view.byteLength)))
  assert.equal(atlas.readUInt32BE(16), width)
  assert.equal(atlas.readUInt32BE(20), height)

  const pos = scene.accessors[part.attributes.POSITION]
  const uv = scene.accessors[part.attributes.TEXCOORD_0]
  assert.equal(uv.count, pos.count)
  assert.equal(uv.componentType, 5123)
  assert.ok(uv.normalized)
  const offset = (a) => end + 8 + scene.bufferViews[a.bufferView].byteOffset + (a.byteOffset ?? 0)
  const ranges = [rangeProfile(0), rangeProfile(1)]
  const samples = [0, 0]
  for (let i = 0; i < pos.count; i += 13) {
    const p = offset(pos) + i * 12
    const x = glb.readFloatLE(p),
      y = glb.readFloatLE(p + 4),
      z = glb.readFloatLE(p + 8)
    if (Math.abs(x) > 45 || y < 0) continue
    const u = glb.readUInt16LE(offset(uv) + 4 * i) / 65535
    const v = glb.readUInt16LE(offset(uv) + 4 * i + 2) / 65535
    const layer = v < 0.5 ? 0 : 1
    samples[layer]++
    assert.ok(Math.abs(ranges[layer].relief(x, y) - z) < 0.001)
    assert.ok(Math.abs(texelX(u) - x) < 0.003)
    assert.ok(Math.abs(mapUV(layer, x, y)[1] - (1 - v)) < 1 / 65535)
  }
  assert.ok(samples.every((count) => count > 0))
})

test("the boot prints leave no open seams in the ground mesh", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const part = scene.meshes.find((mesh) => mesh.name === "Snowfield").primitives[0]
  const indices = scene.accessors[part.indices]
  assert.equal(indices.componentType, 5123)
  const start =
    end + 8 + scene.bufferViews[indices.bufferView].byteOffset + (indices.byteOffset ?? 0)
  const edges = new Map()
  const corner = (i) => glb.readUInt16LE(start + 2 * i)
  for (let i = 0; i < indices.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = corner(i + j),
        b = corner(i + ((j + 1) % 3))
      const edge = Math.min(a, b) * 65536 + Math.max(a, b)
      edges.set(edge, (edges.get(edge) ?? 0) + 1)
    }
  }
  const counts = [...edges.values()]
  assert.ok(counts.every((n) => n <= 2))
  // Refinement stays inside the 101 by 59 base grid.
  assert.ok(indices.count > 101 * 59 * 6)
  assert.equal(counts.filter((n) => n === 1).length, 2 * (101 + 59))
})

test("timber has directional UVs and the Cycles spill is available offline", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const attrs = scene.meshes.find((m) => m.name === "Chalet").primitives[0].attributes
  assert.equal(scene.accessors[attrs.TEXCOORD_0].count, scene.accessors[attrs.NORMAL].count)
  const spill = readFileSync("dist/snow-light.png")
  assert.equal(spill.readUInt32BE(16), 512)
  assert.equal(spill.readUInt32BE(20), 512)
})

test("cabin grain is shared and the sawn ends keep their own UVs", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const part = scene.meshes.find((m) => m.name === "Chalet").primitives[0]
  assert.equal(scene.images.length, 2, "Only the forest and alpine atlas belong in the GLB")
  assert.equal(scene.materials[part.material].emissiveTexture, undefined)
  const uv = scene.accessors[part.attributes.TEXCOORD_0]
  const start = end + 8 + scene.bufferViews[uv.bufferView].byteOffset + (uv.byteOffset ?? 0)
  const cuts = []
  for (let i = 0; i < uv.count; i++) {
    const u = glb.readFloatLE(start + i * 8)
    if (u > 21) cuts.push([u - 24, glb.readFloatLE(start + i * 8 + 4) - 1])
  }
  assert.ok(cuts.length > 0)
  assert.ok(
    cuts.every(([u, v]) => Math.hypot(u, v) < 0.5),
    "Centre the rings after the glTF V flip",
  )
})

test("a narrow ledge cuts across the snow on the visible pitch", () => {
  const glb = readFileSync("public/winter.glb")
  const end = 20 + glb.readUInt32LE(12)
  const scene = JSON.parse(glb.toString("utf8", 20, end))
  const part = scene.meshes.find((m) => m.name === "Chalet").primitives[0]
  const offset = (a) => end + 8 + scene.bufferViews[a.bufferView].byteOffset + (a.byteOffset ?? 0)
  const positions = offset(scene.accessors[part.attributes.POSITION])
  const indices = scene.accessors[part.indices]
  assert.equal(indices.componentType, 5123)
  const start = offset(indices)
  const point = (i) => {
    const address = positions + glb.readUInt16LE(start + i * 2) * 12
    const x = glb.readFloatLE(address) - 7
    const y = glb.readFloatLE(address + 4)
    const z = glb.readFloatLE(address + 8)
    return { u: 0.82 * x + 0.572 * z, y, depth: 0.82 * z - 0.572 * x }
  }
  const ledge = new Set()
  for (let i = 0; i < indices.count; i++) {
    const a = point(i)
    if (a.depth < 0 || a.depth > 3 || a.u < 1 || a.u > 1.8 || a.y < 4) continue
    const b = point(i % 3 === 2 ? i - 2 : i + 1)
    // A drop steeper than the roof over less than 2 cm of horizontal run.
    if (
      Math.abs(a.depth - b.depth) < 0.001 &&
      Math.abs(a.u - b.u) < 0.02 &&
      Math.abs(a.y - b.y) > 0.055
    )
      ledge.add(Math.round(a.depth * 10))
  }
  assert.ok(ledge.size >= 4, "The fracture should extend over multiple cross sections")
})

test("every code block of every page uses the Nord theme in the site's palette", () => {
  const palette = new Set(Object.values(blueHour))
  for (const href of ["/", ...pages.map((p) => p.href)]) {
    const html = readFileSync("dist" + href + "index.html", "utf8")
    for (const [tag] of html.matchAll(/<pre[^>]*>/g)) {
      assert.match(tag, /class="astro-code nord"/, href)
      assert.match(tag, new RegExp("background-color:" + blueHour["#2e3440"]), href)
    }
    for (const [, hex] of html.matchAll(/<span style="color:(#\w+)/g)) {
      assert.ok(palette.has(hex), href + hex)
    }
  }
})

test("the code palette stays readable on its background", () => {
  const { "#2e3440": background, ...inks } = blueHour
  for (const ink of Object.values(inks)) {
    assert.ok((luminance(ink) + 0.05) / (luminance(background) + 0.05) >= 4.5, ink)
  }
})

test("the page paints the same sky as the canvas before any script runs", () => {
  const html = readFileSync("dist/index.html", "utf8")
  for (const portraitMode of [false, true]) {
    for (const [at, hex] of skyStops(portraitMode)) {
      assert.ok(html.includes(`${hex} ${(at * 100).toFixed(2)}%`), hex)
    }
  }
})

test("the built guides, article anchors and local assets resolve", () => {
  for (const href of ["/", brand.href, ...pages.map((p) => p.href)]) {
    const html = readFileSync("dist" + href + "index.html", "utf8")
    for (const [, target] of html.matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
      if (target.startsWith("#")) {
        assert.ok(html.includes('id="' + target.slice(1) + '"'), href + target)
      } else {
        const [path, anchor] = target.split("#")
        const file = "dist" + path + (path.endsWith("/") ? "index.html" : "")
        assert.ok(existsSync(file), href + " links to " + target)
        if (anchor && !path.startsWith("/demos/")) {
          // The editor's addresses end in a version of the example.
          const id = path.startsWith("/play/") ? `"id":"${anchor}"` : `id="${anchor}"`
          assert.ok(readFileSync(file, "utf8").includes(id), href + " to " + target)
        }
      }
    }
  }
})

test("every page has a summary and says what comes next", () => {
  for (const { href } of pages) {
    const html = readFileSync("dist" + href + "index.html", "utf8")
    assert.ok(/<p class="lead">[^<]{20,}/.test(html), href)
    if (href.split("/").length > 3 && !href.startsWith("/demos/"))
      assert.ok(html.includes(`<a class="next"`), href)
  }
})

test("the error page is docs/errors.md, with an anchor for every code", async () => {
  const page = readFileSync("src/content/core/errors.md", "utf8").replaceAll("\r\n", "\n")
  const { code } = await format("errors.md", errorsPage(), { printWidth: 100 })
  assert.equal(page, code, "Run node scripts/make-errors.mjs and pnpm fmt")
  const html = readFileSync("dist/core/errors/index.html", "utf8")
  const codes = readFileSync("../packages/tiga/src/errors.ts", "utf8").match(/TIGA_E\d+(?=:)/g)
  assert.ok(codes.length > 20)
  for (const name of codes) assert.ok(html.includes(`id="${name.toLowerCase()}"`), name)
})

// What an app does not need: for other renderers, platforms and tools, or named
// on the page of what returns or takes it.
const inside = new Set(
  `SOURCE_PROP LIST_PROP stats resetStats Instance clearChangeBatch effect memo createComponent
  createElement createTextNode insertNode insert spread setProp mergeProps applyRef ref
  describeInstance observeRoot calculateDpr getCurrentViewport createTigaState setDevtoolsHook
  withDevtools markRetained isRetained sceneSample buildGraph callSite catalogue createEvents
  createFrameLoop errors eventNames framePhases maxTracedRequests registerTag disposeLoaded
  loadWithRetry memoryGpuResetLog applyShadows backgroundStyle webglAdapterName readTimeoutMs
  minScale minScaleRatio reachOfFar lowerT wrapLiveArgs mcpPath mcpTools McpRelay allowedOrigin
  serveMcp nameBindings tagSources parseSource readLiterals writeSource EditorState
  applyEditorWrite applyEditorRead`.split(/\s+/),
)

test("every export has a page, or is listed as one an app does not need", () => {
  const docs = textOf("src/content")
  const missing = Object.entries(released())
    .flatMap(([from, names]) => names.map((name) => [from, name]))
    .filter(([, name]) => !inside.has(name) && !new RegExp(`\\b${name}\\b`).test(docs))
  assert.deepEqual(missing, [])
})

test("the code on every page imports only what the release exports", () => {
  const exported = released()
  let seen = 0
  for (const dir of ["src/content", "src/examples", "src/scenes"]) {
    for (const file of readdirSync(dir, { recursive: true })) {
      if (!/\.(mdx?|jsx?|tsx?)$/.test(file)) continue
      const code = readFileSync(join(dir, file), "utf8")
      for (const [, names, from] of code.matchAll(
        /import \{([^}]+)\} from "((?:@solid-tiga|solid-tiga)[^"]*)"/g,
      )) {
        assert.ok(exported[from], `${file} imports from ${from}`)
        for (const name of names.split(",").map((n) => n.trim().split(" ")[0])) {
          if (!name || name === "type") continue
          seen++
          assert.ok(exported[from].includes(name), `${file}: ${name} is not in ${from}`)
        }
      }
    }
  }
  assert.ok(seen > 100)
})

test("every page is also Markdown, with nothing left of its components", () => {
  const index = readFileSync("dist/llms.txt", "utf8")
  const bundle = readFileSync("dist/llms-full.txt", "utf8")
  for (const { href, tab } of pages) {
    const file = "dist" + markdownOf(href)
    const text = readFileSync(file, "utf8")
    const html = readFileSync("dist" + href + "index.html", "utf8")
    assert.ok(
      html.includes(
        `type="text/markdown" title="This page as Markdown" href="${markdownOf(href)}"`,
      ),
      href,
    )
    assert.ok(index.includes(`(${site}${markdownOf(href)}): `), `llms.txt lists ${href}`)
    assert.equal(bundle.includes(`\nurl: ${site}${href}\n`), tab !== "demos", href)
    const prose = text.replaceAll(/^ *```[\s\S]*?^ *```$/gm, "")
    assert.doesNotMatch(
      prose,
      /^\s*(<|import |export |\/>)/m,
      `${href}: teach src/markdown.mjs this component`,
    )
    assert.doesNotMatch(prose, /\]\(\/|\]\(undefined|: undefined$/m, href)
    for (const [, target] of prose.matchAll(/\]\(https:\/\/solid-tiga\.xyz(\/[^)#]*)/g)) {
      assert.ok(existsSync("dist" + target.replace(/\/$/, "/index.html")), `${href} to ${target}`)
    }
    if (html.includes("data-stage=")) assert.ok(text.includes("```jsx"), href)
  }
  const map = readFileSync("dist/sitemap.xml", "utf8")
  assert.ok(pages.every(({ href }) => map.includes(`<loc>${site}${href}</loc>`)))
})

const openGlb = (path) => {
  const file = readFileSync(path)
  const start = file.readUInt32LE(12) + 28
  return { model: JSON.parse(file.toString("utf8", 20, start - 8)), data: file.subarray(start) }
}
const slice = (data, { byteOffset = 0, byteLength }) =>
  data.subarray(byteOffset, byteOffset + byteLength)
const pixels = (picture) => sharp(picture).ensureAlpha().raw().toBuffer()

test("the scene the page loads is the one in public/, only smaller", async () => {
  await MeshoptDecoder.ready
  const full = openGlb("public/winter.glb")
  const small = openGlb("src/assets/winter.glb")
  assert.deepEqual(small.model.meshes, full.model.meshes)
  assert.deepEqual(small.model.nodes, full.model.nodes)
  assert.deepEqual(small.model.accessors, full.model.accessors)
  for (const [i, view] of full.model.bufferViews.entries()) {
    const before = slice(full.data, view)
    const packed = small.model.bufferViews[i].extensions?.EXT_meshopt_compression
    if (!packed) {
      const after = slice(small.data, small.model.bufferViews[i])
      assert.ok((await pixels(before)).equals(await pixels(after)), `picture in view ${i}`)
      continue
    }
    const after = Buffer.alloc(before.length)
    const { count, byteStride, mode } = packed
    MeshoptDecoder.decodeGltfBuffer(after, count, byteStride, slice(small.data, packed), mode)
    // The packer may start a triangle at another of its corners.
    const corners = (bytes) =>
      Array.from({ length: count / 3 }, (_, t) => {
        const [a, b, c] = [0, 1, 2].map((k) => bytes.readUInt16LE((t * 3 + k) * 2))
        const least = Math.min(a, b, c)
        return least === a ? [a, b, c] : least === b ? [b, c, a] : [c, a, b]
      }).join()
    if (mode === "TRIANGLES") assert.ok(corners(after) === corners(before), `view ${i}`)
    else assert.ok(after.equals(before), `view ${i}`)
  }
  for (const name of ["snow-light", "winter-grain"]) {
    const [before, after] = [`public/${name}.png`, `src/assets/${name}.webp`]
    assert.ok((await pixels(before)).equals(await pixels(after)), name)
  }
})

test("a shared link shows a title, a text and a picture", async () => {
  for (const { href } of [{ href: "/" }, brand, ...pages]) {
    const html = readFileSync("dist" + href + "index.html", "utf8")
    const said = (name) => new RegExp(`property="og:${name}" content="([^"]+)"`).exec(html)?.[1]
    assert.ok(said("title") && said("description") && said("image:alt"), href)
    assert.equal(said("url"), site + href)
    assert.equal(said("image"), site + cardOf(href))
  }
  for (const href of ["/", ...demos.map((demo) => demo.href)]) {
    const card = await sharp("dist" + cardOf(href)).metadata()
    assert.deepEqual([card.width, card.height], [1200, 630], "Run node scripts/make-cards.mjs")
  }
})

test("the READMEs and the skill link to pages and headings of this site", () => {
  const from = ["README.md", "packages/tiga/skills/solid-tiga/SKILL.md"].concat(
    ["tiga", "web", "vite", "test"].map((name) => `packages/${name}/README.md`),
  )
  let count = 0
  for (const file of from) {
    const text = readFileSync("../" + file, "utf8")
    for (const [, path, id] of text.matchAll(
      /https:\/\/solid-tiga\.xyz(\/[^)#"\s]*)?(?:#([^)"\s]*))?/g,
    )) {
      count++
      // Old addresses keep working, but only the ones `moved` knows.
      if (!path || path === "/llms.txt" || Object.hasOwn(moved, path)) continue
      const page = "dist" + path + "index.html"
      assert.ok(existsSync(page), `${file} links to ${path}`)
      if (id) assert.ok(readFileSync(page, "utf8").includes(`id="${id}"`), `${file}: ${path}#${id}`)
    }
  }
  assert.ok(count > 40)
})

test("the host gets its headers, its redirects and a page for lost readers", () => {
  const redirects = readFileSync("dist/_redirects", "utf8")
  for (const [from, to] of Object.entries(moved)) {
    assert.ok(redirects.includes(`${from} ${to} 301\n`), from)
    assert.ok(redirects.includes(`${from.slice(0, -1)} ${to} 301\n`), from)
  }
  assert.ok(existsSync("dist/_headers"))
  assert.match(readFileSync("dist/404.html", "utf8"), /noindex/)
})

test("old reference addresses lead to their new pages", () => {
  for (const [from, to] of Object.entries(moved)) {
    assert.ok(readFileSync("dist" + from + "index.html", "utf8").includes(to), from)
    if (to.startsWith("/")) assert.ok(existsSync("dist" + to + "index.html"), to)
  }
})

test("a change marks only its new lines, and an excerpt keeps their neighbours", () => {
  const before = "a\nb\nc\nd\ne"
  const after = "a\n  b\nnew\nc\nd\ne"
  assert.deepEqual(added(before, after), [3])
  assert.deepEqual([...excerpt(after, [3])].toSorted(), [2, 3, 4])
})

test("every example has a still to show before it draws", () => {
  for (const example of readdirSync("src/examples")) {
    for (const file of readdirSync(`src/examples/${example}`)) {
      if (!/^(Start|Full)\.jsx$/.test(file)) continue
      const name = `${example}-${file.slice(0, -4)}`
      assert.ok(existsSync(`dist/stills/${name}.webp`), name)
    }
  }
  for (let step = 1; step <= 8; step++) {
    assert.ok(existsSync(`dist/stills/first-scene-${step}.webp`), String(step))
  }
})

test("package tabs stay off the home page", () => {
  assert.doesNotMatch(readFileSync("dist/index.html", "utf8"), /class="packages"/)
  assert.match(readFileSync("dist/core/use-frame/index.html", "utf8"), /class="packages"/)
})

test("the search finds pages, error codes and symptoms", () => {
  const entries = JSON.parse(readFileSync("dist/search.json", "utf8"))
  const first = (query) => find(entries, query)[0]?.href
  assert.equal(first("useFrame"), "/core/use-frame/")
  assert.equal(first("tiga_e009"), "/core/errors/#tiga_e009")
  assert.equal(first("orbit controls"), "/learn/any-three-class/")
  assert.equal(first("flock"), "/demos/flock/")
  assert.equal(first("logo"), "/brand/")
  assert.ok(find(entries, "ERESOLVE").length > 0)
  assert.ok(find(entries, "black").some((entry) => entry.kind === "symptom"))
  assert.deepEqual(find(entries, "xyzzy"), [])
  const html = new Map()
  for (const { href, title } of entries) {
    assert.ok(title, href)
    const [path, anchor] = href.split("#")
    if (!html.has(path)) html.set(path, readFileSync(`dist${path}index.html`, "utf8"))
    if (anchor) assert.ok(html.get(path).includes(`id="${anchor}"`), href)
  }
})

test("every demo has a picture and a page that names its parts", () => {
  for (const { id, href, still, title, webgpu, example } of demos) {
    assert.ok(existsSync("dist" + still), still)
    const page = readFileSync(`dist${href}index.html`, "utf8")
    assert.ok(page.includes(title) && page.includes("What it uses"), href)
    if (example) assert.equal(/data-needs-gpu="[^"]*Full/.test(page), webgpu, `${id}: WebGPU`)
  }
  const gallery = readFileSync("dist/demos/index.html", "utf8")
  assert.equal(gallery.match(/<li id=/g).length, demos.length)
})
