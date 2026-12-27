// Writes the copies of the winter scene that the page loads, from the files in
// public/. Nothing is lost: the vertices are packed with meshopt, and the
// pictures are lossless WebP. Cloudflare does not compress a .glb, so the size
// on disk is the size a visitor downloads.
import { readFileSync, writeFileSync } from "node:fs"
import { MeshoptEncoder } from "meshoptimizer/encoder"
import sharp from "sharp"

const at = (path) => new URL(path, import.meta.url)
// `exact` keeps the colour under transparent pixels, which mipmaps blend in.
const webp = (png) =>
  sharp(png).webp({ lossless: true, quality: 100, effort: 6, exact: true }).toBuffer()

await MeshoptEncoder.ready
const file = readFileSync(at("../public/winter.glb"))
const jsonLength = file.readUInt32LE(12)
const model = JSON.parse(file.toString("utf8", 20, 20 + jsonLength))
const data = file.subarray(28 + jsonLength)
const indices = new Set(
  model.meshes.flatMap((mesh) =>
    mesh.primitives.map((part) => model.accessors[part.indices].bufferView),
  ),
)

const chunks = []
let length = 0
function append(bytes) {
  const byteOffset = length
  const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4)
  chunks.push(bytes, padding)
  length += bytes.length + padding.length
  return { buffer: 0, byteOffset, byteLength: bytes.length }
}

for (const [i, view] of model.bufferViews.entries()) {
  const start = view.byteOffset ?? 0
  const bytes = data.subarray(start, start + view.byteLength)
  const image = model.images.find((picture) => picture.bufferView === i)
  if (image) {
    model.bufferViews[i] = append(await webp(bytes))
    image.mimeType = "image/webp"
    continue
  }
  const { count } = model.accessors.find((accessor) => accessor.bufferView === i)
  const mode = indices.has(i) ? "TRIANGLES" : "ATTRIBUTES"
  const byteStride = view.byteLength / count
  const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, byteStride, mode)
  // The view describes the unpacked bytes, in a buffer that is not in the file.
  view.buffer = 1
  view.extensions = {
    EXT_meshopt_compression: { ...append(Buffer.from(packed)), byteStride, count, mode },
  }
}
for (const texture of model.textures) {
  texture.extensions = { EXT_texture_webp: { source: texture.source } }
  delete texture.source
}
model.buffers = [
  { byteLength: length },
  { byteLength: data.length, extensions: { EXT_meshopt_compression: { fallback: true } } },
]
for (const list of ["extensionsUsed", "extensionsRequired"]) {
  model[list].push("EXT_meshopt_compression", "EXT_texture_webp")
}

let json = Buffer.from(JSON.stringify(model))
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")])
const head = Buffer.alloc(20)
head.write("glTF")
head.writeUInt32LE(2, 4)
head.writeUInt32LE(28 + json.length + length, 8)
head.writeUInt32LE(json.length, 12)
head.write("JSON", 16)
const binary = Buffer.alloc(8)
binary.writeUInt32LE(length, 0)
binary.write("BIN\0", 4)
writeFileSync(at("../src/assets/winter.glb"), Buffer.concat([head, json, binary, ...chunks]))
for (const name of ["snow-light", "winter-grain"]) {
  writeFileSync(
    at(`../src/assets/${name}.webp`),
    await webp(readFileSync(at(`../public/${name}.png`))),
  )
}
