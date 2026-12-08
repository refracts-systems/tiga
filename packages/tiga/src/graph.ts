import { createMemo } from "solid-js"
import type { Material, Object3D } from "three"

// useGraph(object): named nodes and materials from an Object3D tree, as in R3F.
// Pass an accessor (`() => gltf().scene`) so Solid's async hold applies: the
// previous graph stays on screen until a new scene commits.

export interface ObjectMap {
  nodes: { [name: string]: Object3D }
  materials: { [name: string]: Material }
}

/** Walk `object` and index named Object3Ds and materials (R3F's buildGraph). */
export function buildGraph(object: Object3D): ObjectMap {
  const nodes: ObjectMap["nodes"] = {}
  const materials: ObjectMap["materials"] = {}
  object.traverse((child) => {
    if (child.name) nodes[child.name] = child
    const mesh = child as Object3D & {
      isMesh?: boolean
      material?: Material | Material[]
    }
    if (!mesh.isMesh || !mesh.material) return
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material?.name) materials[material.name] = material
    }
  })
  return { nodes, materials }
}

/**
 * Named `{ nodes, materials }` from an Object3D. Read as `graph().nodes.Body`.
 *
 *     const gltf = useLoader(GLTFLoader, url)
 *     const graph = useGraph(() => gltf().scene)
 */
export function useGraph(object: Object3D | (() => Object3D)): () => ObjectMap {
  const get = typeof object === "function" ? object : () => object
  return createMemo(() => buildGraph(get()))
}
