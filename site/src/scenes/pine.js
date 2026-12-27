import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from "three"

/** A pine in plain three.js. `userData.dispose()` frees what it made. */
export function buildPine() {
  const green = new MeshStandardMaterial({ color: "#1c5a6b", flatShading: true })
  const brown = new MeshStandardMaterial({ color: "#7d5233" })
  const pine = new Group()
  const trunk = new Mesh(new CylinderGeometry(0.16, 0.2, 0.7, 6), brown)
  trunk.position.y = 0.35
  pine.add(trunk)
  for (const [y, size] of [
    [1.1, 1.1],
    [1.9, 0.85],
    [2.6, 0.6],
  ]) {
    const cone = new Mesh(new ConeGeometry(size, 1.3, 7), green)
    cone.position.y = y
    pine.add(cone)
  }
  pine.userData.dispose = () => {
    for (const mesh of pine.children) mesh.geometry.dispose()
    green.dispose()
    brown.dispose()
  }
  return pine
}
