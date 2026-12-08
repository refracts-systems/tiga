import { onCleanup, type Accessor } from "solid-js"
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three"
import { useFrame } from "./context.ts"
import type { InstanceTransform } from "./instances.tsx"

// One Solid-owned InstancedMesh driven by a list accessor. Reading items()
// once per frame is a single reactive dependency for the collection — not N
// JSX prop bindings.

const scratchPosition = new Vector3()
const scratchRotation = new Euler()
const scratchQuaternion = new Quaternion()
const scratchScale = new Vector3(1, 1, 1)
const scratchMatrix = new Matrix4()
const scratchColor = new Color()

export type InstanceItem = InstanceTransform

export type UseInstancesOptions = {
  limit?: number | undefined
  geometry?: BufferGeometry | undefined
  material?: Material | undefined
  /** When true, dispose geometry/material on cleanup if this hook created them. */
  dispose?: boolean | undefined
}

/**
 * Build an `InstancedMesh` updated from `items` in one `useFrame` (no per-item
 * JSX bindings). Return it into the scene with `<primitive object={mesh} />`.
 *
 *     const items = createMemo(() => ...)
 *     const mesh = useInstances(items, { limit: 5000 })
 *     return <primitive object={mesh} />
 */
export function useInstances(
  items: Accessor<readonly InstanceItem[]>,
  options: UseInstancesOptions = {},
): InstancedMesh {
  const limit = Math.max(1, Math.floor(options.limit ?? 1000))
  const ownedGeometry = options.geometry === undefined
  const ownedMaterial = options.material === undefined
  const geometry = options.geometry ?? new BoxGeometry(1, 1, 1)
  const material = options.material ?? new MeshBasicMaterial()
  const mesh = new InstancedMesh(geometry, material, limit)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false

  useFrame(() => {
    const list = items()
    const n = Math.min(list.length, limit)
    let colored = false
    for (let i = 0; i < n; i++) {
      const item = list[i]!
      if (typeof item.position === "number") scratchPosition.setScalar(item.position)
      else if (item.position)
        scratchPosition.set(item.position[0], item.position[1], item.position[2])
      else scratchPosition.set(0, 0, 0)

      if (item.rotation) scratchRotation.set(item.rotation[0], item.rotation[1], item.rotation[2])
      else scratchRotation.set(0, 0, 0)

      if (typeof item.scale === "number") scratchScale.setScalar(item.scale)
      else if (item.scale) scratchScale.set(item.scale[0], item.scale[1], item.scale[2])
      else scratchScale.set(1, 1, 1)

      scratchQuaternion.setFromEuler(scratchRotation)
      scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale)
      mesh.setMatrixAt(i, scratchMatrix)

      if (item.color !== undefined) {
        scratchColor.set(item.color as string & number)
        mesh.setColorAt(i, scratchColor)
        colored = true
      }
    }
    mesh.count = n
    mesh.instanceMatrix.needsUpdate = true
    if (colored && mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  onCleanup(() => {
    mesh.dispose()
    if (ownedGeometry || options.dispose) geometry.dispose()
    if (ownedMaterial || options.dispose) {
      if (Array.isArray(material)) material.forEach((m) => m.dispose())
      else material.dispose()
    }
  })

  return mesh
}
