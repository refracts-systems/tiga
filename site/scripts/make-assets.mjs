// Makes public/models/cabin.glb and public/textures/*.svg, so the examples that
// load files need no asset from anyone else. Run: node scripts/make-assets.mjs
import { mkdirSync, writeFileSync } from "node:fs"
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from "three"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"

// The exporter reads Blobs with a FileReader, which Node does not have.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend?.()
  }
}

const cabin = new Group()
cabin.name = "Cabin"
function part(name, color, geometry, position, rotation = [0, 0, 0]) {
  const material = new MeshStandardMaterial({ color, roughness: 0.8 })
  material.name = name
  const mesh = new Mesh(geometry, material)
  mesh.name = name
  mesh.position.set(...position)
  mesh.rotation.set(...rotation)
  cabin.add(mesh)
}
const lean = Math.PI / 6
const body = new CylinderGeometry(1.5, 1.5, 2.4, 3).toNonIndexed()
body.computeVertexNormals()
part("Walls", "#0d4f7c", body, [0, 0.75, 0], [-Math.PI / 2, 0, 0])
part("RoofRight", "#74bfe8", new BoxGeometry(0.16, 2.9, 2.9), [0.74, 1.17, 0], [0, 0, lean])
part("RoofLeft", "#74bfe8", new BoxGeometry(0.16, 2.9, 2.9), [-0.74, 1.17, 0], [0, 0, -lean])
part("Door", "#c98d5a", new BoxGeometry(0.6, 0.9, 0.08), [0, 0.45, 1.2])
part("Window", "#abc4d7", new BoxGeometry(0.42, 0.42, 0.08), [0, 1.35, 1.2])
part("Chimney", "#46657b", new BoxGeometry(0.32, 1, 0.32), [0.7, 2, -0.7])

mkdirSync("public/models", { recursive: true })
mkdirSync("public/textures", { recursive: true })
const glb = await new GLTFExporter().parseAsync(cabin, { binary: true })
writeFileSync("public/models/cabin.glb", Buffer.from(glb))

const svg = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${content}</svg>\n`
const planks = Array.from({ length: 8 }, (_, i) => {
  const tone = ["#c98d5a", "#b97e4e", "#d19a69", "#c08656"][i % 4]
  const seam = 90 + ((i * 173) % 330)
  return `<rect y="${i * 64}" width="512" height="61" fill="${tone}"/><rect x="${seam}" y="${i * 64}" width="4" height="61" fill="#7d5233"/>`
})
const wood = `<rect width="512" height="512" fill="#7d5233"/>${planks.join("")}`
const cracks =
  "M0 130L120 170L190 60L330 110L512 40M120 170L150 330L60 512M150 330L300 390L340 512M330 110L390 260L512 300M390 260L300 390"
const ice = `<rect width="512" height="512" fill="#9fd4f0"/><path d="${cracks}" fill="none" stroke="#fafcff" stroke-width="7"/><path d="${cracks}" transform="translate(5 6)" fill="none" stroke="#4a9fd0" stroke-width="3"/>`
writeFileSync("public/textures/wood.svg", svg(wood))
writeFileSync("public/textures/ice.svg", svg(ice))
