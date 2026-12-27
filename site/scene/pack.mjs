// Baku maps the preview's Emission node to emissiveTexture. glTF viewers
// need a masked base color texture to discard the gaps between needles.
import { readFileSync, writeFileSync } from "node:fs"

const file = readFileSync(process.argv[2])
const offset = 20 + file.readUInt32LE(12)
const model = JSON.parse(file.toString("utf8", 20, offset))
const needles = model.materials.find((m) => m.name === "Frosted spruce")
if (!needles?.emissiveTexture) throw new Error("Expected a packed spruce atlas from Blender")
model.extensionsUsed = ["KHR_materials_unlit", "KHR_mesh_quantization"]
model.extensionsRequired = ["KHR_mesh_quantization"]
const snowRoughness = needles.pbrMetallicRoughness.roughnessFactor
const peaks = model.materials.find((m) => m.name === "Rock and ice")
// Baku also discovers the grain tile in the preview shader. The site
// already loads it for several meshes, so only embed the two colour maps.
const maps = [needles, peaks].map((m) => model.textures[m.emissiveTexture.index])
model.images = maps.map((t) => model.images[t.source])
model.textures = maps.map((t, source) => ({ ...t, source }))
for (const material of model.materials) {
  material.extensions = { KHR_materials_unlit: {} }
  material.pbrMetallicRoughness = { baseColorFactor: [1, 1, 1, 1] }
  delete material.emissiveTexture
  delete material.emissiveFactor
}
needles.pbrMetallicRoughness.baseColorTexture = { index: 0 }
peaks.pbrMetallicRoughness.baseColorTexture = { index: 1 }
needles.pbrMetallicRoughness.roughnessFactor = snowRoughness
needles.alphaMode = "MASK"
needles.alphaCutoff = 0.36
// The emissive export fills the transparent texels with opaque black.
// Preserve Baku's mesh data and restore the original RGBA atlas.
const atlas = readFileSync(new URL("spruce.png", import.meta.url))
const image =
  model.images[model.textures[needles.pbrMetallicRoughness.baseColorTexture.index].source]
// The forest and distant ridges use baked lighting without normal maps.
// Drop unused vectors to make room for the denser relief on the front ridge.
const chunks = []
const accessors = []
const views = []
let length = 0
function append(bytes, target) {
  const view = views.length
  views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target })
  const padding = (4 - (bytes.length % 4)) % 4
  chunks.push(bytes, Buffer.alloc(padding))
  length += bytes.length + padding
  return view
}
function copy(index, attribute, mesh) {
  const forest = mesh === "Firs"
  const timber = mesh === "Chalet"
  const a = model.accessors[index]
  const v = model.bufferViews[a.bufferView]
  const start = offset + 8 + (v.byteOffset ?? 0)
  // Signed normalized SHORT with 4-byte vertex alignment. The tree node
  // restores the original metres, with less than half a millimetre of error.
  if (forest && attribute === "POSITION") {
    const scale = 32767 / 32
    const points = Buffer.alloc(a.count * 8)
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < 3; k++) {
        const value = file.readFloatLE(start + (a.byteOffset ?? 0) + 12 * i + 4 * k)
        points.writeInt16LE(Math.round(value * scale), 8 * i + 2 * k)
      }
    }
    const view = append(points, v.target)
    views[view].byteStride = 8
    const encode = (value) => Math.round(value * scale)
    accessors.push({
      bufferView: view,
      count: a.count,
      type: "VEC3",
      componentType: 5122,
      normalized: true,
      min: a.min.map(encode),
      max: a.max.map(encode),
    })
    return accessors.length - 1
  }
  if (timber && attribute === "NORMAL") {
    const normals = Buffer.alloc(a.count * 4)
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < 3; k++) {
        const value = file.readFloatLE(start + (a.byteOffset ?? 0) + 12 * i + 4 * k)
        normals.writeInt8(Math.round(value * 127), 4 * i + k)
      }
    }
    const view = append(normals, v.target)
    views[view].byteStride = 4
    accessors.push({
      bufferView: view,
      count: a.count,
      type: "VEC3",
      componentType: 5120,
      normalized: true,
    })
    return accessors.length - 1
  }
  const baked = forest || mesh === "Summits" || mesh === "Foothills"
  // glTF normalized attributes keep UV precision on the atlas. Use 16-bit
  // linear color for the ground and cabin, 8-bit tints on textured surfaces.
  if (
    a.componentType === 5126 &&
    (attribute === "COLOR_0" || (attribute === "TEXCOORD_0" && baked))
  ) {
    const uv = attribute === "TEXCOORD_0"
    const width = uv || !baked ? 2 : 1
    const channels = uv ? 2 : 4
    const values = Buffer.alloc(a.count * width * channels, 255)
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < (uv ? 2 : 3); c++) {
        const f = file.readFloatLE(start + (a.byteOffset ?? 0) + 4 * (i * (uv ? 2 : 3) + c))
        const n = Math.round(Math.min(1, Math.max(0, f)) * (width === 1 ? 255 : 65535))
        values.writeUIntLE(n, width * (i * channels + c), width)
      }
    }
    accessors.push({
      bufferView: append(values, v.target),
      count: a.count,
      componentType: width === 1 ? 5121 : 5123,
      normalized: true,
      type: uv ? "VEC2" : "VEC4",
    })
    return accessors.length - 1
  }
  const view = append(file.subarray(start, start + v.byteLength), v.target)
  accessors.push({ ...a, bufferView: view })
  return accessors.length - 1
}
for (const [i, mesh] of model.meshes.entries()) {
  const forest = mesh.name === "Firs"
  if (forest) model.nodes.find((n) => n.mesh === i).scale = [32, 32, 32]
  for (const primitive of mesh.primitives) {
    const attrs = {}
    for (const [key, index] of Object.entries(primitive.attributes)) {
      if (key === "TANGENT" || (key === "NORMAL" && mesh.name !== "Chalet")) continue
      attrs[key] = copy(index, key, mesh.name)
    }
    primitive.attributes = attrs
    primitive.indices = copy(primitive.indices)
  }
}
image.bufferView = append(atlas)
const mountainImage =
  model.images[model.textures[peaks.pbrMetallicRoughness.baseColorTexture.index].source]
mountainImage.bufferView = append(readFileSync(new URL("alpine.png", import.meta.url)))
model.accessors = accessors
model.bufferViews = views
const blob = Buffer.concat(chunks)
model.buffers[0].byteLength = blob.length
const json = Buffer.from(JSON.stringify(model))
const header = Buffer.alloc(20 + Math.ceil(json.length / 4) * 4, 32)
file.copy(header, 0, 0, 20)
json.copy(header, 20)
header.writeUInt32LE(header.length + 8 + blob.length, 8)
header.writeUInt32LE(header.length - 20, 12)
const binary = file.subarray(offset, offset + 8)
binary.writeUInt32LE(blob.length, 0)
writeFileSync(
  new URL("../public/winter.glb", import.meta.url),
  Buffer.concat([header, binary, blob]),
)
