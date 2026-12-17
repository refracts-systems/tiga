import { flush } from "solid-js"
import { OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from "three"
import { describe, expect, it } from "vitest"
import {
  applyProps,
  calculateDpr,
  createFrameLoop,
  createTigaState,
  getCurrentViewport,
  render,
  rootOf,
  type TigaError,
  useThree,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// The useThree() state every platform builds with createTigaState(): R3F's
// size, viewport, pointer, clock and setDpr, as accessors where they change.

describe("calculateDpr", () => {
  it("clamps the device ratio into [min, max], or uses a fixed number", () => {
    expect(calculateDpr([1, 2], 3)).toBe(2)
    expect(calculateDpr([1, 2], 0.5)).toBe(1)
    expect(calculateDpr([1, 2], 1.5)).toBe(1.5)
    expect(calculateDpr(1.25, 3)).toBe(1.25)
  })
})

describe("getCurrentViewport", () => {
  it("gives a perspective camera's view at the origin in world units", () => {
    const camera = new PerspectiveCamera(90, 2, 0.1, 100)
    camera.position.set(0, 0, 5)
    const viewport = getCurrentViewport(camera, { width: 200, height: 100 }, 2)
    // tan(45°) = 1, so the height at distance 5 is 10.
    expect(viewport.height).toBeCloseTo(10)
    expect(viewport.width).toBeCloseTo(20)
    expect(viewport.factor).toBeCloseTo(10)
    expect(viewport.distance).toBeCloseTo(5)
    expect(viewport.aspect).toBe(2)
    expect(viewport.dpr).toBe(2)
  })

  it("divides an orthographic camera's pixel size by its zoom", () => {
    const camera = new OrthographicCamera()
    camera.zoom = 4
    camera.position.set(0, 0, 3)
    const viewport = getCurrentViewport(camera, { width: 200, height: 100 }, 1, new Vector3())
    expect([viewport.width, viewport.height, viewport.factor]).toEqual([50, 25, 1])
  })
})

// Destructured at the top, as R3F code does: size and viewport are accessors.
function Floor(): TigaElement {
  const { size, viewport } = useThree()
  return <mesh name="floor" scale={[viewport().width, 1, size().height / 100]} />
}

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera(90, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  const loop = createFrameLoop()
  const tiga = createTigaState({ scene, camera, loop, renderer: () => undefined, dpr: 1 })
  const dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  return { scene, loop, tiga, dispose }
}

describe("createTigaState", () => {
  it("names the backend the renderer drew with, once there is one", () => {
    let renderer: unknown
    const { state } = createTigaState({
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      loop: createFrameLoop(),
      renderer: () => renderer as never,
    })
    expect(state.backend).toBeUndefined()
    renderer = { backend: { isWebGPUBackend: true } }
    expect(state.backend).toBe("webgpu")
    renderer = { backend: { isWebGLBackend: true } }
    expect(state.backend).toBe("webgl2")
  })

  it("keeps size reactive after destructuring, as R3F code writes it", () => {
    const { scene, tiga, dispose } = mount(() => <Floor />)
    tiga.setSize(100, 100)
    flush()
    const floor = scene.getObjectByName("floor")
    expect(floor?.scale.x).toBeCloseTo(10)
    expect(floor?.scale.z).toBe(1)
    tiga.setSize(200, 300)
    flush()
    expect(floor?.scale.x).toBeCloseTo(10 * (200 / 300))
    expect(floor?.scale.z).toBe(3)
    dispose()
  })

  it("resolves setDpr() at once for the platform and tells it", () => {
    const { tiga, dispose } = mount(() => <group />)
    let told = 0
    tiga.onDpr(() => void told++)
    tiga.state.setDpr(2)
    expect(tiga.dpr()).toBe(2)
    tiga.state.setDpr(2)
    expect(told).toBe(1)
    flush()
    expect(tiga.state.viewport().dpr).toBe(2)
    dispose()
  })

  it("runs the clock on the loop's time", () => {
    const { tiga, loop, dispose } = mount(() => <group />)
    const seen: number[] = []
    loop.subscribe(() => void seen.push(tiga.state.clock.elapsedTime))
    loop.tick(1000, () => {})
    loop.tick(1500, () => {})
    expect(seen).toEqual([0, 0.5])
    expect(tiga.state.clock.getDelta()).toBe(0.5)
    dispose()
  })
})

describe("applyProps", () => {
  it("sets props on an object you hold the way JSX does, with the same checks", () => {
    const camera = new PerspectiveCamera()
    applyProps(camera, { position: [1, 2, 3], fov: 60, onClick: () => {} })
    expect(camera.position.toArray()).toEqual([1, 2, 3])
    expect(camera.fov).toBe(60)
    expect("onClick" in camera).toBe(false)
    let error: unknown
    try {
      applyProps(camera, { position: [1] })
    } catch (caught) {
      error = caught
    }
    expect((error as TigaError).code).toBe("TIGA_E008")
  })
})
