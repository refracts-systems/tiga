// Resources a cache holds on purpose. A loaded texture leaves the scene when
// its last mesh unmounts, but useLoader keeps it until its references drop,
// so the leak watcher must not call it a leak. Filled when a load settles;
// a disposed resource is no longer a suspect anyway.

const retained = new WeakSet<object>()

const isResource = (value: unknown): value is object => {
  const thing = value as {
    isBufferGeometry?: boolean
    isMaterial?: boolean
    isTexture?: boolean
  } | null
  return (
    !!thing &&
    (thing.isBufferGeometry === true || thing.isMaterial === true || thing.isTexture === true)
  )
}

/**
 * Tell the leak watcher a cache of yours holds `value` on purpose: a
 * geometry, material or texture, or a loaded glTF result, whose meshes'
 * geometries, materials and textures all count. useLoader() does this itself.
 */
export function markRetained(value: unknown): void {
  if (isResource(value)) {
    retained.add(value)
    return
  }
  const scenes = (value as { scenes?: unknown[]; scene?: unknown } | null)?.scenes ?? [
    (value as { scene?: unknown } | null)?.scene,
  ]
  for (const scene of scenes) {
    const root = scene as { traverse?: (visit: (object: unknown) => void) => void } | undefined
    root?.traverse?.((object) => {
      const mesh = object as { geometry?: unknown; material?: unknown }
      if (isResource(mesh.geometry)) retained.add(mesh.geometry)
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        if (!isResource(material)) continue
        retained.add(material)
        for (const property of Object.values(material))
          if (isResource(property)) retained.add(property)
      }
    })
  }
}

/** True when a cache marked `value` with markRetained(). */
export function isRetained(value: object): boolean {
  return retained.has(value)
}

// The geometry and material three's constructors make when given none (new
// Mesh() builds both). Tiga replaces them with its children's; they are
// three's, tiny, and usually never drawn, so the watcher skips them.
const defaults = new WeakSet<object>()

/** Remember the resources `object`'s constructor made by itself. */
export function markDefaults(object: unknown): void {
  const holder = object as { geometry?: unknown; material?: unknown } | null
  if (!holder || typeof holder !== "object") return
  if (isResource(holder.geometry)) defaults.add(holder.geometry)
  if (isResource(holder.material)) defaults.add(holder.material)
}

/** True for a resource a three constructor made by itself. */
export function isDefault(value: object): boolean {
  return defaults.has(value)
}
