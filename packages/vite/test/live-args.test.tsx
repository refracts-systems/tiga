import { wrapLiveArgs } from "@solid-tiga/vite"
import { createMemo, createSignal, Errored, flush, Loading, Show, type Accessor } from "solid-js"
import { extend, render, rootOf, type ElementProps, type RendererNode } from "solid-tiga"
import { BufferGeometry, PerspectiveCamera, Scene, type Mesh } from "three"
import { afterEach, describe, expect, test } from "vitest"

const wrap = (code: string): string => wrapLiveArgs(code, "/a.tsx", new Set(["div"]))?.code ?? code

describe("wrapLiveArgs", () => {
  test("wraps args that read something", () => {
    expect(wrap("const a = <orbitControls args={[three.camera]} />")).toBe(
      "const a = <orbitControls args={() => ([three.camera])} />",
    )
    expect(wrap("const a = <boxGeometry args={[size(), 1, -1]} />")).toContain(
      "() => ([size(), 1, -1])",
    )
    expect(wrap("const a = <boxGeometry args={props.args as Args} />")).toContain(
      "() => (props.args as Args)",
    )
  })

  test.each([
    "const a = <boxGeometry args={[1, -1, size]} />",
    "const a = <boxGeometry args={args} />",
    "const a = <boxGeometry args={/* @static */ [size()]} />",
    "const a = <boxGeometry {...rest} args={[size()]} />",
    "const a = <Thing args={[size()]} />",
    "const a = <Lib.Thing args={[size()]} />",
    "const a = <div args={[size()]} />",
    "const a = <mesh args={} />",
    "const a = <mesh args={[size()} />",
  ])("leaves %s alone", (code) => {
    expect(wrapLiveArgs(code, "/a.tsx", new Set(["div"]))).toBeUndefined()
  })
})

let built: unknown[][] = []
let disposed = 0
/** Like OrbitControls: throws without its camera. */
class Needy {
  camera: PerspectiveCamera
  constructor(...args: unknown[]) {
    built.push(args)
    this.camera = args[0] as PerspectiveCamera
    void this.camera.position.x
  }
  dispose(): void {
    disposed++
  }
}
class SizedGeometry extends BufferGeometry {
  size: number
  constructor(...args: number[]) {
    super()
    built.push(args)
    this.size = args[0] ?? 0
  }
}
extend({ Needy, SizedGeometry })
declare module "solid-tiga" {
  interface TigaElements {
    needy: ElementProps<typeof Needy>
    sizedGeometry: ElementProps<typeof SizedGeometry>
  }
}

let stop: (() => void) | undefined
const mount = (view: () => unknown): Scene => {
  built = []
  disposed = 0
  const scene = new Scene()
  stop = render(view as never, rootOf(scene))
  flush()
  return scene
}
afterEach(() => stop?.())

const later = <V,>(value: V): Accessor<V> =>
  createMemo(async () => {
    await new Promise((done) => setTimeout(done, 5))
    return value
  })
const landed = async (): Promise<void> => {
  await new Promise((done) => setTimeout(done, 40))
  flush()
}

const Late = () => {
  const size = later(3)
  return (
    <mesh>
      <sizedGeometry args={[size()]} />
    </mesh>
  )
}

describe("an element with live args", () => {
  test("is built once, with its args, before its ref runs", () => {
    const three = { camera: new PerspectiveCamera() }
    let seen: unknown
    mount(() => <needy args={[three.camera]} ref={(node) => (seen = node.object)} />)
    expect(built).toEqual([[three.camera]])
    expect((seen as Needy).camera).toBe(three.camera)
    expect(disposed).toBe(0)
  })

  test("is built again when a signal in its args changes, and not for an equal value", () => {
    const [size, setSize] = createSignal(1)
    let node: RendererNode | undefined
    mount(() => (
      <mesh>
        <sizedGeometry ref={(self) => (node = self as never)} args={[Math.floor(size())]} />
      </mesh>
    ))
    expect(built).toEqual([[1]])
    const parent = (node as unknown as { parent: { object: { geometry: unknown } } }).parent
    expect((parent.object.geometry as SizedGeometry).size).toBe(1)
    setSize(1.5)
    flush()
    expect(built).toEqual([[1]])
    setSize(2)
    flush()
    expect(built).toEqual([[1], [2]])
    expect((parent.object.geometry as SizedGeometry).size).toBe(2)
  })

  test("is built without args that still load, then again with them", async () => {
    const scene = mount(() => (
      <Loading fallback={<group />}>
        <Late />
      </Loading>
    ))
    await landed()
    expect(built).toEqual([[], [3]])
    expect((scene.children[0] as Mesh).geometry).toMatchObject({ size: 3 })
  })

  test("args that throw reach <Errored>, not what the class throws without them", () => {
    const three = {} as { renderer?: { camera: PerspectiveCamera } }
    const errors: string[] = []
    mount(() => (
      <Errored fallback={(error) => (errors.push(String(error())), (<group />))}>
        <needy args={[three.renderer!.camera]} />
      </Errored>
    ))
    expect(errors.join()).toContain("reading 'camera'")
    expect(errors.join()).not.toContain("reading 'position'")
    expect(built).toEqual([])
  })

  test("a class that needs args that still load goes inside <Show>", async () => {
    const camera = new PerspectiveCamera()
    const View = () => {
      const loaded = later(camera)
      return <Show when={loaded()}>{(ready) => <needy args={[ready()]} />}</Show>
    }
    mount(() => (
      <Loading fallback={<group />}>
        <View />
      </Loading>
    ))
    expect(built).toEqual([])
    await landed()
    expect(built).toEqual([[camera]])
  })
})
