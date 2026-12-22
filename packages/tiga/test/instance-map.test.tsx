import { flush } from "solid-js"
import { Scene, type Material, type Mesh } from "three"
import { expect, it } from "vitest"
import { render, rootOf } from "solid-tiga"
import { instanceOf } from "../src/renderer.ts"

it("maps scene objects to their element, not geometries and materials", () => {
  const scene = new Scene()
  const unmount = render(
    () => (
      <mesh>
        <boxGeometry />
        <meshBasicMaterial />
      </mesh>
    ),
    rootOf(scene),
  )
  flush()
  const mesh = scene.children[0] as Mesh
  expect(instanceOf.get(scene)).toBeDefined()
  expect(instanceOf.get(mesh)?.object).toBe(mesh)
  // As keys they slow three's render(); see instanceOf.
  expect(instanceOf.has(mesh.geometry)).toBe(false)
  expect(instanceOf.has(mesh.material as Material)).toBe(false)
  unmount()
})
