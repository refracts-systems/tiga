import { BoxGeometry, Scene, Texture, type Mesh } from "three"
import { expect, it, vi } from "vitest"
import { render, rootOf } from "solid-tiga"

// Applying a prop must not build the text of an error that didn't happen:
// JSON.stringify() on a geometry or a texture runs three's toJSON(), which
// copies every vertex, or draws the image into a canvas.

it("applies a geometry or a texture without serializing it", () => {
  const geometry = new BoxGeometry()
  const texture = new Texture()
  const spies = [vi.spyOn(geometry, "toJSON"), vi.spyOn(texture, "toJSON")]
  const scene = new Scene()
  const dispose = render(
    () => (
      <mesh geometry={geometry}>
        <meshStandardMaterial map={texture} />
      </mesh>
    ),
    rootOf(scene),
  )
  expect((scene.children[0] as Mesh).geometry).toBe(geometry)
  for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  dispose()
})

it("takes a value that points back at itself", () => {
  const body: { self?: unknown } = {}
  body.self = body
  const scene = new Scene()
  const dispose = render(() => <mesh userData={{ body }} />, rootOf(scene))
  expect(scene.children[0]?.userData["body"]).toBe(body)
  dispose()
})

it("still names a bad prop whose value can't be written as JSON", () => {
  const loop: unknown[] = [1]
  loop.push(loop)
  const show = () => render(() => <mesh position={loop as never} />, rootOf(new Scene()))
  expect(show).toThrow(/TIGA_E008[\s\S]*<mesh> position=/)
})
