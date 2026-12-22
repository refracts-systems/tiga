import { Errored, flush } from "solid-js"
import { Group, Scene } from "three"
import { afterEach, beforeEach, expect, it } from "vitest"
import { Canvas, type CanvasProps } from "@solid-tiga/web"
import { render, rootOf, useThree, type TigaElement } from "solid-tiga"
import { useLoader } from "solid-tiga/resource"

// <Canvas> in Node with just enough of a document (no WebGPU, so the start
// fails quietly into onError). What matters here is the Solid side: a file
// that loads in the scene must not hold the app around the canvas.

const realNavigator = globalThis.navigator
beforeEach(() => {
  const canvas = {
    style: {},
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
  }
  Object.assign(globalThis, { document: { createElement: () => canvas } })
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} })
})
afterEach(() => {
  delete (globalThis as { document?: unknown }).document
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: realNavigator })
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
class SlowLoader {
  async loadAsync(url: string): Promise<{ scene: Group; dispose(): void }> {
    await sleep(20)
    const scene = new Group()
    scene.name = url
    return { scene, dispose() {} }
  }
}

const names = (scene: Scene | undefined) => scene?.children.map((child) => child.name).join(",")

function Model() {
  const gltf = useLoader(SlowLoader as never, "robot")
  return <primitive object={(gltf() as { scene: Group }).scene} />
}

function setup(props: Partial<CanvasProps> = {}) {
  let inner: Scene | undefined
  function Grab() {
    inner = useThree().scene
    return null
  }
  // The page around the canvas, here a Tiga root standing in for the DOM app.
  function Host(): TigaElement {
    const view = Canvas({
      ...props,
      get children() {
        return [<Grab />, <group name="floor" />, <Model />] as unknown as TigaElement
      },
    } as CanvasProps) as unknown as () => HTMLCanvasElement
    // No WebGPU here: reading the element throws TIGA_E009, caught beside it.
    const Element = (() => {
      view()
      return null
    }) as unknown as () => TigaElement
    return (
      <>
        <group name="canvas-element" />
        <Errored fallback={null}>
          <Element />
        </Errored>
      </>
    )
  }
  const page = new Scene()
  const dispose = render(
    () => (
      <>
        <group name="hud" />
        <Host />
      </>
    ),
    rootOf(page),
  )
  flush()
  return { page, inner: () => inner, dispose }
}

it("shows the page around the canvas while the scene loads a file", async () => {
  const { page, inner, dispose } = setup()
  expect(names(page)).toBe("hud,canvas-element")
  expect(names(inner())).toBe("")
  await sleep(40)
  flush()
  expect(names(inner())).toBe("floor,robot")
  dispose()
})

it("shows the loading prop in the scene until the file lands", async () => {
  const { inner, dispose } = setup({ loading: <group name="spinner" /> })
  expect(names(inner())).toBe("spinner")
  await sleep(40)
  flush()
  expect(names(inner())).toBe("floor,robot")
  dispose()
})
