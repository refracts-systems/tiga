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

// Classes passed to <T is={...}>, by the private tag Tiga gives each one.
// They stay out of the catalogue, so <T> never adds a JSX tag.
const byTag = new Map<string, Constructor>()
const tags = new WeakMap<Constructor, string>()
// What errors call a <T> tag: `<T is={PointLight}>` instead of its tag.
const shown = new Map<string, string>()

/** What three calls an object: its `type`, else its class. A texture's `type` is a number, its data type. */
export function typeName(thing: object): string {
  const { type } = thing as { type?: unknown }
  if (typeof type === "string") return type
  return (thing.constructor as { name?: string } | undefined)?.name ?? "Object"
}

/** How an error names a tag: `mesh`, or `T is={PointLight}` for a <T> tag. */
export function tagName(tag: string): string {
  return shown.get(tag) ?? tag
}

/**
 * The tag <T is={Class}> builds with: "T.PointLight", or "T.PointLight#2"
 * for a second class with the same name. The same class always gets the
 * same tag.
 */
export function tagOf(Class: Constructor): string {
  if (typeof Class !== "function") throw new TigaError("TIGA_E014", `<T is={${String(Class)}}>`)
  let tag = tags.get(Class)
  if (tag !== undefined) return tag
  const base = `T.${Class.name || "anonymous"}`
  tag = base
  for (let n = 2; byTag.has(tag); n++) tag = `${base}#${n}`
  byTag.set(tag, Class)
  tags.set(Class, tag)
  shown.set(tag, `T is={${Class.name || "anonymous"}}`)
  return tag
}

/**
 * For @solid-tiga/vite: bind a tag it compiled `<T is={Class}>` into. The
 * plugin turns a static `is` into a plain tag, so the element gets one
 * binding per prop like a catalogue tag, and registers the class here when
 * the module loads.
 *
 * `replace: true` lets a tag move to another class. The plugin passes it:
 * its tag names one import of one file, so a new class under the same tag is
 * that import after HMR ran its module again. Elements built before keep
 * their objects; new ones use the new class.
 */
export function registerTag(
  tag: string,
  Class: Constructor,
  name: string = Class.name,
  options: { replace?: boolean } = {},
): void {
  if (typeof Class !== "function") throw new TigaError("TIGA_E014", `<T is={${String(Class)}}>`)
  const known = byTag.get(tag)
  if (known === Class) return
  if (known !== undefined && !options.replace) {
    throw new TigaError("TIGA_E014", `${tag} is already ${known.name}`)
  }
  byTag.set(tag, Class)
  shown.set(tag, `T is={${name || "anonymous"}}`)
}

/** The class behind a tag: the catalogue's, or one given to <T is>. */
export function classOf(tag: string): Constructor | undefined {
  return (catalogue as Record<string, Constructor | undefined>)[tag] ?? byTag.get(tag)
}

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
