import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three"
import { bench, emptyRenderer, start } from "./harness.js"

// The floor: what a ref and useFrame() cost in any of the libraries.
void bench(({ n }) => {
  const scene = new Scene()
  const meshes = start(n).map(({ x, y }) => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ color: "#56ccf2" }))
    mesh.position.set(x, y, 0)
    scene.add(mesh)
    return mesh
  })
  emptyRenderer().render(scene, new PerspectiveCamera())
  return {
    one: (i, x) => {
      meshes[i].position.x = x
    },
    all: (x) => {
      for (const mesh of meshes) mesh.position.x = x
    },
  }
})
