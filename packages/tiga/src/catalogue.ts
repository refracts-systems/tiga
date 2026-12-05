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
import { TigaError } from "./errors.ts"

// The three.js classes Tiga can create, by JSX tag. The renderer reads this
// object at runtime and jsx.ts reads its type, so a tag type-checks exactly
// when the renderer can build it. extend() adds to it at runtime; the
// TigaElements interface in jsx.ts is where an app adds the matching types.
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

// oxlint-disable-next-line typescript/no-explicit-any
type Constructor = new (...args: any[]) => unknown

/**
 * Register classes the catalogue lacks, such as OrbitControls or your own.
 * The tag is the name with a lower-case first letter:
 * `extend({ OrbitControls })` makes `<orbitControls>`. Call it once, before
 * the first render() that uses the tag. Add the types with ExtendedElements.
 */
export function extend(classes: Record<string, Constructor>): void {
  for (const [name, value] of Object.entries(classes)) {
    if (typeof value !== "function") {
      throw new TigaError("TIGA_E014", `extend({ ${name}: ${String(value)} })`)
    }
    const tag = name.charAt(0).toLowerCase() + name.slice(1)
    ;(catalogue as Record<string, Constructor>)[tag] = value
  }
}
