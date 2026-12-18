import { createMemo, createRoot, flush, Loading } from "solid-js"
import { Group, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  useThree,
  withTiga,
  type TigaElement,
} from "solid-tiga"
import { useLoader } from "solid-tiga/resource"

// A ref runs as its element is made, which can be before async data in the
// same component has landed. Reading that data in the ref must wait for it,
// as R3F's refs wait for Suspense, and never make the component again.

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Stops a ref that would loop after this many runs, so the test fails instead of hanging. */
const CAP = 50

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
})

/** Mount under an owner, as <Canvas> does. */
function mount(code: () => TigaElement): Scene {
  const scene = new Scene()
  createRoot((d) => {
    dispose = d
    const { state } = createTigaState({
      scene,
      camera: new PerspectiveCamera(),
      loop: createFrameLoop({ mode: "demand" }),
      renderer: () => undefined,
      dpr: 1,
    })
    render(withTiga(state, code), rootOf(scene))
  })
  return scene
}

let loads = 0
class SlowLoader {
  async loadAsync(url: string): Promise<{ scene: Group; dispose(): void }> {
    loads++
    await sleep(20)
    const scene = new Group()
    scene.name = url
    return { scene, dispose() {} }
  }
}

describe("a ref that reads async data", () => {
  for (const loading of [false, true]) {
    it(`waits for useLoader once, without making the component again (<Loading> ${loading})`, async () => {
      loads = 0
      let made = 0
      let reads = 0
      let seen: unknown
      let timerRan = false
      setTimeout(() => (timerRan = true), 5)
      const url = `robot-${loading}.glb`
      function Robot() {
        made++
        const model = useLoader(SlowLoader, url)
        return (
          <primitive
            object={model().scene}
            dispose={null}
            ref={(node: { object: unknown }) => {
              if (++reads > CAP) return
              seen = model().scene === node.object
            }}
          />
        )
      }
      const scene = mount(() =>
        loading ? (
          <Loading>
            <Robot />
          </Loading>
        ) : (
          <Robot />
        ),
      )
      await sleep(80)
      flush()
      expect(timerRan).toBe(true)
      expect(made).toBe(1)
      expect(loads).toBe(1)
      expect(reads).toBeLessThanOrEqual(2)
      expect(seen).toBe(true)
      expect(scene.getObjectByName(url)).toBeDefined()
    })
  }

  it("waits for an async memo made in the same component", async () => {
    let made = 0
    let reads = 0
    let seen: string | undefined
    function Label() {
      made++
      const text = createMemo(async () => {
        await sleep(20)
        return "ready"
      })
      return (
        <group
          name={text()}
          ref={() => {
            if (++reads > CAP) return
            seen = text()
          }}
        />
      )
    }
    const scene = mount(() => <Label />)
    await sleep(80)
    flush()
    expect(made).toBe(1)
    expect(seen).toBe("ready")
    expect(scene.getObjectByName("ready")).toBeDefined()
  })

  it("still reads context in a ref", () => {
    let camera: unknown
    mount(() => <group ref={() => (camera = useThree().camera)} />)
    expect(camera).toBeInstanceOf(PerspectiveCamera)
  })
})
