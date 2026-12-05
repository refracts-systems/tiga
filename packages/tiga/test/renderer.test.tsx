import { createSignal, flush } from "solid-js"
import { BoxGeometry, Mesh, MeshBasicMaterial, Scene } from "three"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { render, resetStats, rootOf, stats, TigaError } from "solid-tiga"

// These tests run in plain Node with no GPU. They prove the whole path:
// .tsx -> oxc-transform -> @solidjs/compiler (universal) -> tiga renderer -> three.

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

let dispose: (() => void) | undefined
beforeEach(() => resetStats())
afterEach(() => {
  dispose?.()
  dispose = undefined
})

describe("renderer", () => {
  it("creates three objects from JSX and applies props", () => {
    const scene = new Scene()
    dispose = render(
      () => (
        <mesh position={[1, 2, 3]}>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color="orange" />
        </mesh>
      ),
      rootOf(scene),
    )
    const mesh = scene.children[0]
    expect(mesh).toBeInstanceOf(Mesh)
    expect(mesh?.position.toArray()).toEqual([1, 2, 3])
    expect((mesh as Mesh).geometry).toBeInstanceOf(BoxGeometry)
    expect(((mesh as Mesh).geometry as BoxGeometry).parameters.width).toBe(2)
    expect((mesh as Mesh).material).toBeInstanceOf(MeshBasicMaterial)
  })

  it("sets every axis from a single number, but keeps a number Color as hex", () => {
    const scene = new Scene()
    const [size, setSize] = createSignal(1.5)
    dispose = render(
      () => (
        <mesh scale={size()}>
          <meshBasicMaterial color={0xff0000} />
        </mesh>
      ),
      rootOf(scene),
    )
    const mesh = scene.children[0] as Mesh<BoxGeometry, MeshBasicMaterial>
    expect(mesh.scale.toArray()).toEqual([1.5, 1.5, 1.5])
    setSize(2)
    flush()
    expect(mesh.scale.toArray()).toEqual([2, 2, 2])
    expect(mesh.material.color.getHex()).toBe(0xff0000)
  })

  it("updates a prop when its signal changes, after flush()", () => {
    const scene = new Scene()
    const [x, setX] = createSignal(0)
    dispose = render(() => <mesh position={[x(), 0, 0]} />, rootOf(scene))
    setX(5)
    flush()
    expect(scene.children[0]?.position.x).toBe(5)
  })

  it("disposes what it created one microtask after removal", async () => {
    const scene = new Scene()
    const [show, setShow] = createSignal(true)
    dispose = render(
      () => (
        <group>
          {show() ? (
            <mesh>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          ) : null}
        </group>
      ),
      rootOf(scene),
    )
    const group = scene.children[0]
    expect(group?.children).toHaveLength(1)
    setShow(false)
    flush()
    expect(stats.disposed).toBe(0)
    await microtask()
    expect(group?.children).toHaveLength(0)
    // The mesh, its geometry and its material.
    expect(stats.disposed).toBe(3)
  })

  it("throws a coded error for a tag outside the catalogue", () => {
    const scene = new Scene()
    let error: unknown
    try {
      // @ts-expect-error: <teapot> is not in the catalogue, and the types say so.
      dispose = render(() => <teapot />, rootOf(scene))
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(TigaError)
    expect((error as TigaError).code).toBe("TIGA_E001")
    expect((error as TigaError).message).toContain("docs/errors.md#tiga_e001")
  })

  it("names the nearest catalogue tag when a tag is misspelt", () => {
    const scene = new Scene()
    // @ts-expect-error: the typo the planted-error demo uses.
    const attempt = (): void => void render(() => <boxGeometri />, rootOf(scene))
    expect(attempt).toThrow("Did you mean <boxGeometry>?")
    const error = catchError(attempt)
    expect(error.code).toBe("TIGA_E001")
    expect(error.hint).toBe("Did you mean <boxGeometry>?")
  })

  it("points to extend() when no tag is close", () => {
    const scene = new Scene()
    // @ts-expect-error: not a catalogue tag.
    const error = catchError(() => void render(() => <teapot />, rootOf(scene)))
    expect(error.hint).toBe("If it is your own class, register it: extend({ Teapot }).")
  })

  it("throws TIGA_E008 for a prop value set() cannot use", () => {
    const scene = new Scene()
    // One value in an array leaves y undefined. (three keeps z when only z is
    // missing, so [1, 2] is fine.)
    // @ts-expect-error: a Vector3 takes three numbers.
    const short = catchError(() => void render(() => <mesh scale={[2]} />, rootOf(scene)))
    expect(short.code).toBe("TIGA_E008")
    expect(short.message).toContain("<mesh> scale={[2]}")
    // @ts-expect-error: a Vector3 does not parse strings.
    const text = catchError(() => void render(() => <mesh position="1 2 3" />, rootOf(scene)))
    expect(text.code).toBe("TIGA_E008")
    // Only an Euler may have a non-number fourth part (its order); a quaternion's w may not.
    const quaternion = catchError(
      // @ts-expect-error: a Quaternion takes four numbers.
      () => void render(() => <mesh quaternion={[0, 0, 0]} />, rootOf(scene)),
    )
    expect(quaternion.code).toBe("TIGA_E008")
    expect(() => render(() => <mesh rotation={[0, 1, 0, "YXZ"]} />, rootOf(scene))()).not.toThrow()
  })

  it("throws TIGA_E008 for a color name three does not know", () => {
    const scene = new Scene()
    const error = catchError(
      () => void render(() => <meshBasicMaterial color="oranje" />, rootOf(scene)),
    )
    expect(error.code).toBe("TIGA_E008")
    expect(error.message).toContain('<meshBasicMaterial> color="oranje"')
    // Names, hex strings and CSS functions still work.
    for (const color of ["orange", "#f2994a", "rgb(255, 0, 0)", "hsl(0, 100%, 50%)"]) {
      expect(() => render(() => <meshBasicMaterial color={color} />, rootOf(scene))()).not.toThrow()
    }
  })
})

function catchError(attempt: () => void): TigaError {
  try {
    attempt()
  } catch (error) {
    if (error instanceof TigaError) return error
    throw error
  }
  throw new Error("expected a TigaError, nothing was thrown")
}
