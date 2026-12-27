import { createMemo, createRenderEffect, createRoot, createSignal, flush } from "solid-js"
import {
  ACESFilmicToneMapping,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  VSMShadowMap,
  Color,
  type Camera,
} from "three"
import type { WebGPURenderer } from "three/webgpu"
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"
import {
  backgroundStyle,
  createCanvasSettings,
  type CanvasSettings,
  type CanvasSettingsProps,
  watchDeviceDpr,
} from "@solid-tiga/web"

// <Canvas>'s props without the DOM. Every prop may come from a signal or a
// Solid 2 async memo, so settings fetched from a server apply when they land.

function fakeRenderer() {
  return {
    shadowMap: { enabled: false, type: PCFShadowMap, transmitted: false },
    toneMapping: NoToneMapping,
    toneMappingExposure: 1,
    outputColorSpace: SRGBColorSpace,
    alpha: true,
  }
}

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
})

function mount(props: CanvasSettingsProps): CanvasSettings {
  return createRoot((done) => {
    dispose = done
    return createCanvasSettings(props)
  })
}

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

describe("createCanvasSettings", () => {
  it("applies R3F's defaults: ACES tone mapping, sRGB output, no shadows, a 75° camera at z = 5", () => {
    const settings = mount({})
    flush()
    const renderer = fakeRenderer()
    settings.attach(renderer as unknown as WebGPURenderer)
    expect(renderer.toneMapping).toBe(ACESFilmicToneMapping)
    expect(renderer.outputColorSpace).toBe(SRGBColorSpace)
    expect(renderer.shadowMap.enabled).toBe(false)
    const camera = settings.camera() as PerspectiveCamera
    expect([camera.fov, camera.near, camera.far, camera.position.z]).toEqual([75, 0.1, 1000, 5])
  })

  it("applies shadows, flat and linear from an async memo once it resolves", async () => {
    let resolve: (() => void) | undefined
    const fetched = createRoot(() =>
      createMemo(async () => {
        await new Promise<void>((done) => (resolve = done))
        return { shadows: "variance" as const, flat: true, linear: true }
      }),
    )
    const settings = mount({
      get shadows() {
        return fetched().shadows
      },
      get flat() {
        return fetched().flat
      },
      get linear() {
        return fetched().linear
      },
    })
    const material = new MeshBasicMaterial()
    settings.scene.add(new Mesh(undefined, material))
    flush()
    const renderer = fakeRenderer()
    settings.attach(renderer as unknown as WebGPURenderer)
    // Still loading: the defaults hold.
    expect(renderer.shadowMap.enabled).toBe(false)
    expect(renderer.toneMapping).toBe(ACESFilmicToneMapping)
    const version = material.version

    resolve?.()
    await settle()
    expect(renderer.shadowMap).toMatchObject({ enabled: true, type: VSMShadowMap })
    expect(renderer.toneMapping).toBe(NoToneMapping)
    expect(renderer.outputColorSpace).toBe(LinearSRGBColorSpace)
    // Turning shadows on rebuilds the materials that compiled without them.
    expect(material.version).toBeGreaterThan(version)
  })

  it("turns shadows off again, and keeps gl properties in sync", () => {
    const [shadows, setShadows] = createSignal<boolean>(true)
    const [exposure, setExposure] = createSignal(1)
    const settings = mount({
      get shadows() {
        return shadows()
      },
      get gl() {
        return { toneMappingExposure: exposure() }
      },
    })
    flush()
    const renderer = fakeRenderer()
    settings.attach(renderer as unknown as WebGPURenderer)
    expect(renderer.shadowMap).toMatchObject({ enabled: true, type: PCFShadowMap })
    setShadows(false)
    setExposure(1.5)
    flush()
    expect(renderer.shadowMap.enabled).toBe(false)
    expect(renderer.toneMappingExposure).toBe(1.5)
  })

  it("swaps cameras: props on its own camera, orthographic, or one you made", () => {
    const mine = new PerspectiveCamera(30)
    const [camera, setCamera] = createSignal<Camera | Record<string, unknown>>({
      position: [0, 2, 8],
      fov: 60,
    })
    const [orthographic, setOrthographic] = createSignal(false)
    const settings = mount({
      get camera() {
        return camera()
      },
      get orthographic() {
        return orthographic()
      },
    })
    flush()
    const own = settings.camera() as PerspectiveCamera
    expect(own.fov).toBe(60)
    expect(own.position.toArray()).toEqual([0, 2, 8])
    expect(settings.tiga.state.camera).toBe(own)

    setOrthographic(true)
    flush()
    expect(settings.camera()).toBeInstanceOf(OrthographicCamera)
    expect(settings.camera().position.toArray()).toEqual([0, 2, 8])

    setCamera(mine)
    flush()
    expect(settings.camera()).toBe(mine)
    expect(settings.tiga.state.camera).toBe(mine)
  })

  it("marks its camera manual when the props set an aspect or a frustum side", () => {
    const settings = mount({ camera: { aspect: 2 } })
    flush()
    expect((settings.camera() as Camera & { manual?: boolean }).manual).toBe(true)
  })

  it("leaves the background to CSS under a transparent clear, which tone mapping cannot darken", () => {
    const [background, setBackground] = createSignal<string | undefined>("#14161c")
    const settings = mount({
      get background() {
        return background()
      },
    })
    flush()
    settings.attach(fakeRenderer() as unknown as WebGPURenderer)
    expect(settings.scene.background).toBeNull()
    expect(backgroundStyle("#14161c")).toBe("rgb(20,22,28)")
    expect(backgroundStyle(undefined)).toBe("")
    // A child's <color attach="background"> stays.
    const own = new Color("red")
    settings.scene.background = own
    setBackground("#000")
    flush()
    expect(settings.scene.background).toBe(own)
  })

  it("puts the background in the scene for an opaque renderer", () => {
    const [background, setBackground] = createSignal<string | undefined>("#14161c")
    const settings = mount({
      get background() {
        return background()
      },
    })
    flush()
    settings.attach({ ...fakeRenderer(), alpha: false } as unknown as WebGPURenderer)
    expect((settings.scene.background as Color).getHexString()).toBe("14161c")
    setBackground(undefined)
    flush()
    expect(settings.scene.background).toBeNull()
  })
})

describe("device pixel ratio", () => {
  it("reaches useThree() in the same flush as the prop, and Solid does not warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const [dpr, setDpr] = createSignal(1)
    const seen: string[] = []
    const settings = createRoot((done) => {
      dispose = done
      const made = createCanvasSettings({
        get dpr() {
          return dpr()
        },
      })
      createRenderEffect(
        () => `${dpr()} ${made.tiga.state.viewport().dpr}`,
        (both) => void seen.push(both),
      )
      return made
    })
    flush()
    seen.length = 0
    for (const next of [2, 1, 1.5]) {
      setDpr(next)
      flush()
      expect(settings.tiga.dpr()).toBe(next)
    }
    expect(seen).toEqual(["2 2", "1 1", "1.5 1.5"])
    expect(warn.mock.calls).toEqual([])
  })

  it("follows setDpr() until the prop changes again", () => {
    const [dpr, setDpr] = createSignal(1)
    const settings = createRoot((done) => {
      dispose = done
      return createCanvasSettings({
        get dpr() {
          return dpr()
        },
      })
    })
    flush()
    let resized = 0
    settings.tiga.onDpr(() => resized++)
    settings.tiga.state.setDpr(2)
    expect(settings.tiga.dpr()).toBe(2)
    flush()
    expect(settings.tiga.state.viewport().dpr).toBe(2)
    expect(resized).toBe(1)
    setDpr(1.5)
    flush()
    expect(settings.tiga.dpr()).toBe(1.5)
    expect(settings.tiga.state.viewport().dpr).toBe(1.5)
    expect(resized).toBe(2)
  })

  it("takes the prop from an async memo, and the default until it lands", async () => {
    const settings = createRoot((done) => {
      dispose = done
      const dpr = createMemo(async () => 3)
      return createCanvasSettings({
        get dpr() {
          return dpr()
        },
      })
    })
    expect(settings.tiga.dpr()).toBe(1)
    for (let i = 0; i < 10; i++) await Promise.resolve()
    flush()
    expect(settings.tiga.dpr()).toBe(3)
    expect(settings.tiga.state.viewport().dpr).toBe(3)
  })

  it("works the dpr prop out again when the device ratio changes", () => {
    let device = 1
    const settings = createRoot((done) => {
      dispose = done
      return createCanvasSettings({ dpr: [1, 2] }, { deviceDpr: () => device })
    })
    let resized = 0
    settings.tiga.onDpr(() => resized++)
    expect(settings.tiga.dpr()).toBe(1)
    // Browser zoom to 150%: no prop changed, only the device.
    device = 1.5
    settings.deviceDprChanged()
    expect(settings.tiga.dpr()).toBe(1.5)
    expect(resized).toBe(1)
    // Past the prop's range: clamped, as at the start.
    device = 3
    settings.deviceDprChanged()
    expect(settings.tiga.dpr()).toBe(2)
    settings.deviceDprChanged()
    expect(resized).toBe(2)
  })

  it("watches window.devicePixelRatio through matchMedia, one ratio at a time", () => {
    const queries: Array<{ media: string; listeners: Set<() => void> }> = []
    const saved = {
      matchMedia: globalThis.matchMedia,
      devicePixelRatio: globalThis.devicePixelRatio,
    }
    Object.assign(globalThis, {
      devicePixelRatio: 1,
      matchMedia: (media: string) => {
        const query = { media, listeners: new Set<() => void>() }
        queries.push(query)
        return {
          addEventListener: (_: string, listener: () => void) => query.listeners.add(listener),
          removeEventListener: (_: string, listener: () => void) =>
            query.listeners.delete(listener),
        }
      },
    })
    try {
      let changes = 0
      const stop = watchDeviceDpr(() => changes++)
      expect(queries.map((query) => query.media)).toEqual(["(resolution: 1dppx)"])
      ;(globalThis as { devicePixelRatio: number }).devicePixelRatio = 2
      for (const listener of Array.from(queries[0]?.listeners ?? [])) listener()
      expect(changes).toBe(1)
      expect(queries.map((query) => query.media)).toEqual([
        "(resolution: 1dppx)",
        "(resolution: 2dppx)",
      ])
      expect(queries[0]?.listeners.size).toBe(0)
      stop()
      expect(queries[1]?.listeners.size).toBe(0)
    } finally {
      Object.assign(globalThis, saved)
    }
  })
})
