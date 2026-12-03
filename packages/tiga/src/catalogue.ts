import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
} from "three"

// The three.js classes Tiga can create, by JSX tag. The renderer reads this
// object at runtime and jsx.ts reads its type, so a tag type-checks exactly
// when the renderer can build it. extend() (planned, Phase 2) adds to it.
export const catalogue: {
  scene: typeof Scene
  group: typeof Group
  mesh: typeof Mesh
  perspectiveCamera: typeof PerspectiveCamera
  ambientLight: typeof AmbientLight
  directionalLight: typeof DirectionalLight
  boxGeometry: typeof BoxGeometry
  sphereGeometry: typeof SphereGeometry
  planeGeometry: typeof PlaneGeometry
  meshBasicMaterial: typeof MeshBasicMaterial
  meshStandardMaterial: typeof MeshStandardMaterial
} = {
  scene: Scene,
  group: Group,
  mesh: Mesh,
  perspectiveCamera: PerspectiveCamera,
  ambientLight: AmbientLight,
  directionalLight: DirectionalLight,
  boxGeometry: BoxGeometry,
  sphereGeometry: SphereGeometry,
  planeGeometry: PlaneGeometry,
  meshBasicMaterial: MeshBasicMaterial,
  meshStandardMaterial: MeshStandardMaterial,
}

export type Catalogue = typeof catalogue
