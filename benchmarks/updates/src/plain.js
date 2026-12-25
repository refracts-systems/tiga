import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { uniform } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { bench, emptyRenderer, start } from "./harness.js"

// The floor: what a ref and useFrame() cost in any of the libraries.
void bench(({ n, shape }) => {
  const scene = new Scene()
  const uniforms = []
  const material = () => {
    if (shape !== "uniform") return new MeshBasicMaterial({ color: "#56ccf2" })
    const colorNode = uniform(0)
    uniforms.push(colorNode)
    return new MeshBasicNodeMaterial({ colorNode })
  }
  const meshes = start(n).map(({ x, y }) => {
    const mesh = new Mesh(new BoxGeometry(), material())
    mesh.position.set(x, y, 0)
    scene.add(mesh)
    return mesh
  })
  emptyRenderer().render(scene, new PerspectiveCamera())
  if (shape === "uniform") {
    return {
      one: (i, x) => {
        uniforms[i].value = x
      },
      all: (x) => {
        for (const each of uniforms) each.value = x
      },
    }
  }
  return {
    one: (i, x) => {
      meshes[i].position.x = x
    },
    all: (x) => {
      for (const mesh of meshes) mesh.position.x = x
    },
  }
})
