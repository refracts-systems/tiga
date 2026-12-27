import { renderTest, type RenderTest } from "@solid-tiga/test"
import { PerspectiveCamera } from "three"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

// Every example a page shows, drawn for real. <Canvas> needs a browser, so here
// it hands its camera and children to renderTest(). The controls are DOM, so
// here they only remember what they were given, for the tests to use.
type CameraProps = { position?: [number, number, number]; fov?: number }
interface Control {
  kind: "button" | "slider"
  props: { onClick?: () => void; onInput?: (value: number) => void; max?: number }
}
const page = vi.hoisted(() => {
  const controls: Control[] = []
  const control = (kind: Control["kind"]) => (props: Control["props"]) => {
    controls.push({ kind, props })
    return null
  }
  return { camera: (): unknown => undefined, controls, control }
})
vi.mock("@solid-tiga/web", () => ({
  Canvas(props: { camera?: unknown; children?: unknown }) {
    page.camera = () => props.camera
    return props.children
  },
}))
vi.mock("../src/scenes/controls.jsx", () => {
  return {
    Panel: (props: { children?: unknown }) => {
      let inside = props.children
      while (typeof inside === "function") inside = inside()
      return null
    },
    Note: () => null,
    Button: page.control("button"),
    Slider: page.control("slider"),
  }
})

type Component = (props: { children?: unknown }) => unknown
const files = import.meta.glob<{ default: Component }>("../src/examples/*/*.jsx", { eager: true })
const example = (name: string): Component => {
  const file = files[`../src/examples/${name}.jsx`]
  if (!file) throw new Error(`no example ${name}`)
  return file.default
}

let t: RenderTest
beforeEach(() => {
  page.controls.length = 0
})
afterEach(async () => {
  await t.dispose()
  vi.unstubAllGlobals()
})

async function show(code: () => unknown): Promise<void> {
  const camera = new PerspectiveCamera(75, 1, 0.1, 1000)
  camera.position.z = 5
  t = await renderTest(code as Parameters<typeof renderTest>[0], {
    width: 160,
    height: 160,
    camera,
    frameloop: "demand",
  })
  const wanted = page.camera() as CameraProps | PerspectiveCamera | undefined
  if (wanted instanceof PerspectiveCamera) {
    camera.position.copy(wanted.position)
    camera.quaternion.copy(wanted.quaternion)
  } else if (wanted?.position) camera.position.set(...wanted.position)
  camera.fov = wanted?.fov ?? 75
  camera.updateProjectionMatrix()
}

/** A 16 by 16 grid of the picture. */
async function picture(): Promise<string[]> {
  await t.render()
  const at = Array.from({ length: 16 }, (_, i) => (i + 0.5) / 16)
  return at.flatMap((y) => at.map((x) => t.pixel(x, y).join()))
}

const steps = [1, 2, 3, 4, 5, 6, 7, 8]

describe("first scene", () => {
  test.each(steps)("step %i draws", async (n) => {
    const App = example(`first-scene/${n}`)
    await show(() => <App />)
    t.advance(2)
    expect(new Set(await picture()).size).toBeGreaterThan(1)
  })

  test.each([5, 6, 7, 8])("step %i: a click on the lantern changes the light", async (n) => {
    vi.stubGlobal("document", { body: { style: {} } })
    const App = example(`first-scene/${n}`)
    await show(() => <App />)
    t.advance(2)
    const ground = async (): Promise<number> => {
      await t.render()
      return t.pixel(0.75, 0.85)[0]
    }
    const before = await ground()
    // Where the lantern is on this square picture.
    t.click(0.685, 0.38)
    await t.render()
    expect(Math.abs((await ground()) - before)).toBeGreaterThan(20)
    vi.unstubAllGlobals()
  })

  test("the swing of step 6 comes to rest", async () => {
    vi.stubGlobal("document", { body: { style: {} } })
    const App = example("first-scene/6")
    await show(() => <App />)
    t.advance(5)
    t.click(0.685, 0.38)
    const drawn = t.advance(600)
    expect(drawn).toBeGreaterThan(200)
    expect(drawn).toBeLessThan(300)
    vi.unstubAllGlobals()
  })
})

describe("useFrame", () => {
  test.each(["Start", "Full"])("%s moves for three seconds, then rests", async (level) => {
    const App = example("use-frame/App")
    const Ride = example(`use-frame/${level}`)
    await show(() => (
      <App>
        <Ride />
      </App>
    ))
    t.advance(1)
    const before = await picture()
    const drawn = t.advance(600)
    expect(drawn).toBeGreaterThan(170)
    expect(drawn).toBeLessThan(200)
    expect(await picture()).not.toEqual(before)
  })
})

// Needs an <img>, a 2D canvas, a served file or OrbitControls' DOM: the browser sweep draws these.
const browserOnly = new Set([
  "elements/Full",
  "loading-files/Start",
  "loading-files/Full",
  "shared-texture/Start",
  "use-graph/Start",
  "any-three-class/Full",
  "invalidate-on/Start",
  "mixed/Full",
  "viewer/Full",
])

describe("every other example", () => {
  const names = Object.keys(files)
    .map((path) => path.replace("../src/examples/", "").replace(".jsx", ""))
    .filter((name) => !/^(first-scene|use-frame)\//.test(name) && !browserOnly.has(name))

  test.each(names)("%s draws, and so does each of its controls", async (name) => {
    vi.stubGlobal("document", { body: { style: {} } })
    vi.stubGlobal("innerWidth", 400)
    const App = example(name)
    await show(() => <App />)
    t.advance(slow.has(name) ? 120 : 3)
    const colours = new Set(await picture()).size
    expect(colours).toBeGreaterThan(oneColour.has(name) ? 0 : 1)
    for (const { kind, props } of page.controls) {
      if (kind === "slider") props.onInput?.(props.max ?? 1)
      else props.onClick?.()
      t.advance(3)
      await t.render()
    }
  })
})

// These grow from a single point.
const slow = new Set(["typegpu/Start", "typegpu/Full"])

// One colour until someone draws in it, or by design.
const oneColour = new Set(["use-three/Start"])
