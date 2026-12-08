import {
  createComponent,
  createContext,
  createEffect,
  onCleanup,
  useContext,
} from "solid-js"
import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three"
import { useFrame } from "./context.ts"
import { TigaError } from "./errors.ts"
import type { TigaElement } from "./jsx.ts"

// Declarative instancing: one InstancedMesh (GPU batch) + Solid nodes for
// mount/identity. Hot path: one useFrame writes every slot into instanceMatrix.
// Per-instance JSX props still create Solid bindings; shared mass updates
// belong on useInstances() instead.

const scratchQuaternion = new Quaternion()
const scratchMatrix = new Matrix4()

export type InstanceTransform = {
  position?: [number, number, number] | number | undefined
  rotation?: [number, number, number] | undefined
  scale?: [number, number, number] | number | undefined
  color?: string | number | undefined
}

export type InstanceSlot = {
  position: Vector3
  rotation: Euler
  scale: Vector3
  color: Color
  hasColor: boolean
}

export type InstancesContextValue = {
  register(slot: InstanceSlot): () => void
}

export type InstancesProps = {
  limit?: number | undefined
  range?: number | undefined
  children?: TigaElement | TigaElement[] | undefined
}

export type InstanceProps = InstanceTransform

function applyPosition(target: Vector3, value: InstanceTransform["position"]): void {
  if (value === undefined) return
  if (typeof value === "number") target.setScalar(value)
  else target.set(value[0], value[1], value[2])
}

function applyScale(target: Vector3, value: InstanceTransform["scale"]): void {
  if (value === undefined) return
  if (typeof value === "number") target.setScalar(value)
  else target.set(value[0], value[1], value[2])
}

function applyRotation(target: Euler, value: InstanceTransform["rotation"]): void {
  if (value === undefined) return
  target.set(value[0], value[1], value[2])
}

function applyColor(target: Color, value: InstanceTransform["color"]): void {
  if (value === undefined) return
  target.set(value as string & number)
}

function writeSlot(slot: InstanceSlot, props: InstanceTransform): void {
  applyPosition(slot.position, props.position)
  applyRotation(slot.rotation, props.rotation)
  applyScale(slot.scale, props.scale)
  if (props.color !== undefined) {
    applyColor(slot.color, props.color)
    slot.hasColor = true
  }
}

function composeMatrix(slot: InstanceSlot): Matrix4 {
  scratchQuaternion.setFromEuler(slot.rotation)
  return scratchMatrix.compose(slot.position, scratchQuaternion, slot.scale)
}

/**
 * Build a paired `<Instances>` provider and `<Instance>` slot component.
 * Each call returns a dedicated pair (nested / multiple batches).
 *
 *     const [Instances, Instance] = createInstances()
 *     <Instances limit={1000}>
 *       <boxGeometry />
 *       <meshBasicMaterial />
 *       <For each={items()}>{(item) => <Instance position={item.position} />}</For>
 *     </Instances>
 */
export function createInstances(): [
  (props: InstancesProps) => TigaElement,
  (props: InstanceProps) => TigaElement,
] {
  // Context is the provider component in Solid 2 (no .Provider).
  const InstancesContext = createContext<InstancesContextValue | null>(null)

  function Instances(props: InstancesProps): TigaElement {
    const limit = Math.max(1, Math.floor(props.limit ?? 1000))
    const mesh = new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), limit)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false

    const slots: InstanceSlot[] = []
    const api: InstancesContextValue = {
      register(slot) {
        slots.push(slot)
        return () => {
          const i = slots.indexOf(slot)
          if (i >= 0) slots.splice(i, 1)
        }
      },
    }

    useFrame(() => {
      const max = Math.min(slots.length, limit)
      const draw =
        props.range !== undefined ? Math.min(max, Math.max(0, Math.floor(props.range))) : max
      let colored = false
      for (let i = 0; i < draw; i++) {
        const slot = slots[i]!
        mesh.setMatrixAt(i, composeMatrix(slot))
        if (slot.hasColor) {
          mesh.setColorAt(i, slot.color)
          colored = true
        }
      }
      mesh.count = draw
      mesh.instanceMatrix.needsUpdate = true
      if (colored && mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    })

    onCleanup(() => {
      mesh.dispose()
    })

    return createComponent(InstancesContext, {
      value: api,
      get children() {
        return <primitive object={mesh}>{props.children}</primitive>
      },
    }) as unknown as TigaElement
  }

  function Instance(props: InstanceProps): TigaElement {
    const api = useContext(InstancesContext)
    if (!api) throw new TigaError("TIGA_E019", "<Instance>")

    const slot: InstanceSlot = {
      position: new Vector3(),
      rotation: new Euler(),
      scale: new Vector3(1, 1, 1),
      color: new Color(1, 1, 1),
      hasColor: false,
    }
    onCleanup(api.register(slot))

    createEffect(
      () => ({
        position: props.position,
        rotation: props.rotation,
        scale: props.scale,
        color: props.color,
      }),
      (next) => {
        writeSlot(slot, next)
      },
    )

    return null as unknown as TigaElement
  }

  return [Instances, Instance]
}
