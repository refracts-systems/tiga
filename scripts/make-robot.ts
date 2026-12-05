// Writes examples/demos/public/models/robot.glb: a small model made of named
// boxes, for the loader demo and the Phase 2 exit check. The repo has no
// third-party models, so this builds one from three's BoxGeometry and writes
// binary glTF by hand. Run: node scripts/make-robot.ts
import { writeFileSync } from "node:fs"
import { BoxGeometry } from "three"

interface Part {
  name: string
  size: [number, number, number]
  position: [number, number, number]
  material: number
}

const materials = [
  {
    name: "body",
    pbrMetallicRoughness: {
      baseColorFactor: [0.56, 0.7, 1, 1],
      metallicFactor: 0.1,
      roughnessFactor: 0.5,
    },
  },
  {
    name: "trim",
    pbrMetallicRoughness: {
      baseColorFactor: [0.95, 0.6, 0.29, 1],
      metallicFactor: 0.1,
      roughnessFactor: 0.45,
    },
  },
]

const parts: Part[] = [
  { name: "body", size: [1.2, 1.3, 0.8], position: [0, 1.25, 0], material: 0 },
  { name: "head", size: [0.8, 0.6, 0.7], position: [0, 2.25, 0], material: 1 },
  { name: "left-arm", size: [0.3, 1, 0.3], position: [-0.8, 1.3, 0], material: 1 },
  { name: "right-arm", size: [0.3, 1, 0.3], position: [0.8, 1.3, 0], material: 1 },
  { name: "left-leg", size: [0.35, 0.6, 0.35], position: [-0.3, 0.3, 0], material: 0 },
  { name: "right-leg", size: [0.35, 0.6, 0.35], position: [0.3, 0.3, 0], material: 0 },
]

const chunks: Uint8Array[] = []
let byteLength = 0
const bufferViews: object[] = []
const accessors: object[] = []

function addView(data: Float32Array | Uint16Array, target: number): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4)
  padded.set(bytes)
  bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length, target })
  chunks.push(padded)
  byteLength += padded.length
  return bufferViews.length - 1
}

function addAccessor(
  data: Float32Array | Uint16Array,
  type: "VEC3" | "SCALAR",
  target: number,
): number {
  const view = addView(data, target)
  const accessor: Record<string, unknown> = {
    bufferView: view,
    componentType: data instanceof Float32Array ? 5126 : 5123,
    count: type === "VEC3" ? data.length / 3 : data.length,
    type,
  }
  if (type === "VEC3") {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < data.length; i++) {
      const axis = i % 3
      min[axis] = Math.min(min[axis] ?? 0, data[i] ?? 0)
      max[axis] = Math.max(max[axis] ?? 0, data[i] ?? 0)
    }
    accessor["min"] = min
    accessor["max"] = max
  }
  accessors.push(accessor)
  return accessors.length - 1
}

const meshes = parts.map((part) => {
  const box = new BoxGeometry(...part.size)
  const position = addAccessor(box.getAttribute("position").array as Float32Array, "VEC3", 34962)
  const normal = addAccessor(box.getAttribute("normal").array as Float32Array, "VEC3", 34962)
  const indices = addAccessor(new Uint16Array(box.getIndex()?.array ?? []), "SCALAR", 34963)
  return {
    name: part.name,
    primitives: [
      { attributes: { POSITION: position, NORMAL: normal }, indices, material: part.material },
    ],
  }
})

const json = {
  asset: { version: "2.0", generator: "tiga scripts/make-robot.ts" },
  scene: 0,
  scenes: [{ name: "robot", nodes: parts.map((_, i) => i) }],
  nodes: parts.map((part, i) => ({ name: part.name, mesh: i, translation: part.position })),
  meshes,
  materials,
  accessors,
  bufferViews,
  buffers: [{ byteLength }],
}

const encoder = new TextEncoder()
const jsonBytes = encoder.encode(JSON.stringify(json))
const jsonChunk = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4).fill(0x20)
jsonChunk.set(jsonBytes)
const bin = new Uint8Array(byteLength)
let offset = 0
for (const chunk of chunks) {
  bin.set(chunk, offset)
  offset += chunk.length
}

const total = 12 + 8 + jsonChunk.length + 8 + bin.length
const glb = new Uint8Array(total)
const view = new DataView(glb.buffer)
view.setUint32(0, 0x46546c67, true) // "glTF"
view.setUint32(4, 2, true)
view.setUint32(8, total, true)
view.setUint32(12, jsonChunk.length, true)
view.setUint32(16, 0x4e4f534a, true) // "JSON"
glb.set(jsonChunk, 20)
const binStart = 20 + jsonChunk.length
view.setUint32(binStart, bin.length, true)
view.setUint32(binStart + 4, 0x004e4942, true) // "BIN"
glb.set(bin, binStart + 8)

const out = new URL("../examples/demos/public/models/robot.glb", import.meta.url)
writeFileSync(out, glb)
console.log(`wrote ${out.pathname} (${total} bytes)`)
