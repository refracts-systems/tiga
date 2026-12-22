import { For } from "solid-js"
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type Object3D,
} from "three"
import type { TigaElement } from "solid-tiga"
import { gridPositions } from "../lib/scene.tsx"

// The grid of boxes as plain three.js and as Tiga JSX, for run.ts.

export const WIDTH = 512
export const HEIGHT = 288
export const COLOR = "#56ccf2"

export interface GridCase {
  n: number
  instanced: boolean
}

export const CASES: readonly GridCase[] = [
  { n: 1_000, instanced: false },
  { n: 5_000, instanced: false },
  { n: 10_000, instanced: false },
  { n: 10_000, instanced: true },
]

/** Far enough back that the whole grid is in view, so nothing is culled. */
export function cameraFor(n: number): PerspectiveCamera {
  const half = (Math.ceil(Math.sqrt(n)) * 1.2) / 2
  const camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 1000)
  camera.position.z = (half / Math.tan((25 * Math.PI) / 180)) * 1.05 + 1
  return camera
}

function instancedBoxes(n: number): InstancedMesh {
  const mesh = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ color: COLOR }),
    n,
  )
  const matrix = new Matrix4()
  gridPositions(n).forEach((position, i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(...position))
  })
  return mesh
}

export function TigaGrid(props: { n: number; instanced: boolean }): TigaElement {
  if (props.instanced) return <primitive object={instancedBoxes(props.n)} />
  return (
    <For each={gridPositions(props.n)}>
      {(position) => (
        <mesh position={position}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color={COLOR} />
        </mesh>
      )}
    </For>
  ) as unknown as TigaElement
}

/** The same scene in plain three: one geometry and one material per mesh, as in JSX. */
export function threeGrid(n: number, instanced: boolean): Scene {
  const scene = new Scene()
  scene.background = new Color(0x000000)
  const boxes: Object3D[] = instanced
    ? [instancedBoxes(n)]
    : gridPositions(n).map((position) => {
        const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: COLOR }))
        mesh.position.set(...position)
        return mesh
      })
  scene.add(...boxes)
  return scene
}
