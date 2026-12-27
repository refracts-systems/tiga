import { createComponent, flush, Loading } from "solid-js"
import {
  createEvents,
  createFrameLoop,
  createTigaState,
  observeRootFor,
  render,
  rootOf,
  TigaError,
  withTiga,
  type FrameLoop,
  type FrameLoopMode,
  type TigaElement,
  type TigaPointerInput,
} from "solid-tiga"
import {
  Color,
  PerspectiveCamera,
  RenderTarget,
  Scene,
  type Camera,
  type ColorRepresentation,
  type Object3D,
} from "three"
import { WebGPURenderer } from "three/webgpu"
import type * as WebGPUModule from "webgpu"

// renderTest() renders a Tiga scene headless, in plain Node, through Dawn:
// the WebGPU engine inside Chrome, shipped for Node as the `webgpu` package.
// It draws into an offscreen render target and reads the pixels back, so no
// canvas, browser or window is involved. Linux without a GPU needs Mesa's
// lavapipe (apt install mesa-vulkan-drivers); see TIGA_E007.

export interface RenderTestOptions {
  /** Target width in pixels. Default 64. */
  width?: number
  /** Target height in pixels. Default 64. */
  height?: number
  /** Camera to render with. Default: perspective, 50° fov, at z = 5, looking at the origin. */
  camera?: Camera
  /** Scene background. Default black. */
  background?: ColorRepresentation
  /**
   * `"demand"` makes advance() skip frames nobody asked for, as <Canvas
   * frameloop="demand"> does. Default `"always"`.
   */
  frameloop?: FrameLoopMode
}

/** What the renderer holds on the GPU, from three's `renderer.info.memory`. */
export interface GpuCounts {
  geometries: number
  textures: number
  programs: number
}

export type Rgba = [r: number, g: number, b: number, a: number]

export interface RenderTest {
  readonly scene: Scene
  readonly camera: Camera
  readonly renderer: WebGPURenderer
  /** The frame loop that useFrame() in the scene subscribes to. */
  readonly loop: FrameLoop
  /**
   * Run `count` frames of the loop, `step` milliseconds apart on a fixed clock
   * (default 1000 / 60): every phase, then the draw. Read pixels with render().
   * In demand mode a frame nobody asked for is skipped. Returns the frames run.
   */
  advance(count?: number, step?: number): number
  /**
   * Send one pointer input to the scene's onClick, onPointerOver and other
   * handlers. x and y run from 0 to 1, as in pixel(). Handlers run before it
   * returns, and their signal writes are flushed.
   */
  pointer(type: TigaPointerInput["type"], x?: number, y?: number): void
  /** A down then an up at (x, y): one click. Default: the centre. */
  click(x?: number, y?: number): void
  /** Clicks that hit no object with an onClick, as with <Canvas onPointerMissed>. */
  readonly missed: number
  /** Flush pending signal writes, draw one frame and read its pixels back. */
  render(): Promise<void>
  /**
   * The pixel at (x, y) of the last render, as 0–255 RGBA. x and y run from
   * 0 to 1, left to right and top to bottom; (0.5, 0.5) is the centre.
   */
  pixel(x: number, y: number): Rgba
  /** Geometries, textures and programs alive on the GPU right now. */
  gpu(): GpuCounts
  /** The scene tree as indented text: tags, names, geometry and material, non-default transforms. */
  snapshot(): string
  /** Unmount the scene, let disposal run, and release the GPU device. */
  dispose(): Promise<void>
}

interface Dawn {
  gpu: GPU
}

let dawn: Promise<Dawn> | undefined

// One Dawn instance per process: creating it loads the native module and
// enumerates adapters, which is the slow part. Each renderTest() still gets
// its own device, destroyed in dispose().
function loadDawn(): Promise<Dawn> {
  dawn ??= (async () => {
    let webgpu: typeof WebGPUModule
    try {
      webgpu = await import("webgpu")
    } catch {
      throw new TigaError("TIGA_E007", "the webgpu package is not installed")
    }
    // three reads GPUBufferUsage, GPUTextureUsage and friends as globals.
    const scope = globalThis as Record<string, unknown>
    for (const [name, value] of Object.entries(webgpu.globals)) {
      if (!(name in scope)) scope[name] = value
    }
    // three's FileLoader, and so useLoader(), reports progress with
    // ProgressEvent, which Node lacks.
    scope["ProgressEvent"] ??= class ProgressEvent extends Event {
      constructor(type: string, init: object = {}) {
        super(type)
        Object.assign(this, init)
      }
    }
    // three's compileAsync() waits for a frame after every 8 ms of work.
    scope["requestAnimationFrame"] ??= (callback: (now: number) => void) =>
      setTimeout(() => callback(performance.now()))
    scope["cancelAnimationFrame"] ??= clearTimeout
    return { gpu: webgpu.create([]) }
  })()
  return dawn
}

async function requestDevice(gpu: GPU): Promise<GPUDevice> {
  let adapter: GPUAdapter | null = null
  try {
    adapter = await gpu.requestAdapter()
  } catch (error) {
    throw new TigaError("TIGA_E007", error instanceof Error ? error.message : String(error))
  }
  if (!adapter) throw new TigaError("TIGA_E007", "Dawn returned no adapter")
  return adapter.requestDevice()
}

// three never needs a canvas when every frame goes to a render target, but its
// constructor and setSize() touch one. This is the least it reads.
function offscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = {
    width,
    height,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: () => null,
  }
  return canvas as unknown as HTMLCanvasElement
}

export async function renderTest(
  code: () => TigaElement,
  options: RenderTestOptions = {},
): Promise<RenderTest> {
  const width = options.width ?? 64
  const height = options.height ?? 64
  const { gpu } = await loadDawn()
  const device = await requestDevice(gpu)

  const renderer = new WebGPURenderer({
    canvas: offscreenCanvas(width, height),
    device,
    antialias: false,
  })
  await renderer.init()
  // three runs its own requestAnimationFrame loop from render(). Node has no
  // rAF, and Tiga drives frames itself, so the loop gets a context that hands its
  // callback over, to run before each frame: it counts the frame number, and
  // three updates lights only when that number moves. `_animation` is internal to three; pinned three version, see catalog.
  let threeFrame: ((now: number) => void) | undefined
  const internals = renderer as unknown as {
    _animation: { setContext(context: unknown): void }
  }
  // oxlint-disable-next-line no-underscore-dangle
  internals._animation.setContext({
    requestAnimationFrame(callback: (now: number) => void) {
      threeFrame = callback
      return 1
    },
    cancelAnimationFrame() {},
  })

  const scene = new Scene()
  scene.background = new Color(options.background ?? 0x000000)
  const camera = options.camera ?? defaultCamera(width / height)
  const target = new RenderTarget(width, height)
  let pixels: Uint8Array | undefined

  const loop = createFrameLoop({ mode: options.frameloop ?? "always" })
  let now = 0
  const draw = (): void => {
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
  }

  const tick = (): void => {
    threeFrame?.(now)
    loop.tick(now, draw)
  }

  const tiga = createTigaState({ scene, camera, loop, renderer: () => renderer, dpr: 1 })
  tiga.setSize(width, height)

  let missed = 0
  const events = createEvents({
    scene,
    camera: () => camera,
    size: () => ({ width, height }),
    onPointerMissed: () => missed++,
    pointer: tiga.state.pointer,
    // As <Canvas>: a handler may move an object directly, which no prop sees.
    onHandled: () => loop.invalidate(1, { kind: "invalidate", source: "event handler" }),
  })
  const pointer = (type: TigaPointerInput["type"], x = 0.5, y = 0.5): void =>
    events.handle({
      type,
      x: x * width,
      y: y * height,
      pointerId: 1,
      pointerType: "mouse",
      buttons: type === "down" || type === "move" ? 1 : 0,
    })

  const root = rootOf(scene)
  observeRootFor(root, loop)
  // Children sit in a <Loading>, as in <Canvas>, so a test sees what the app does.
  const unmount = render(
    withTiga(
      tiga.state,
      () =>
        createComponent(Loading, {
          get children() {
            return code()
          },
        }) as unknown as TigaElement,
    ),
    root,
  )
  flush()

  return {
    scene,
    camera,
    renderer,
    loop,

    get missed() {
      return missed
    },

    pointer,

    click(x = 0.5, y = 0.5) {
      pointer("down", x, y)
      pointer("up", x, y)
    },

    advance(count = 1, step = 1000 / 60) {
      let ran = 0
      for (let i = 0; i < count; i++) {
        if (loop.mode === "always" || loop.pending > 0) {
          tick()
          ran++
        }
        now += step
      }
      return ran
    },

    async render() {
      flush()
      threeFrame?.(now)
      draw()
      const data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)
      pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    },

    pixel(x, y) {
      if (!pixels) throw new Error("pixel() needs a frame: await t.render() first.")
      const px = Math.min(width - 1, Math.max(0, Math.floor(x * width)))
      const py = Math.min(height - 1, Math.max(0, Math.floor(y * height)))
      const i = (py * width + px) * 4
      return [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0, pixels[i + 3] ?? 0]
    },

    gpu() {
      const { geometries, textures, programs } = renderer.info.memory as unknown as GpuCounts
      return { geometries, textures, programs }
    },

    snapshot() {
      return scene.children.map((child) => describe(child, 0)).join("\n")
    },

    async dispose() {
      unmount()
      flush()
      // Tiga disposes removed objects one microtask after removal.
      await Promise.resolve()
      target.dispose()
      renderer.dispose()
      device.destroy()
    },
  }
}

function defaultCamera(aspect: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(50, aspect, 0.1, 100)
  camera.position.set(0, 0, 5)
  camera.lookAt(0, 0, 0)
  return camera
}

const round = (n: number): number => Math.round(n * 1000) / 1000

function describe(object: Object3D, depth: number): string {
  const tag = object.type.charAt(0).toLowerCase() + object.type.slice(1)
  const parts = [tag]
  if (object.name) parts.push(`name=${JSON.stringify(object.name)}`)
  const mesh = object as Object3D & {
    geometry?: { type: string }
    material?: { type: string } | { type: string }[]
  }
  if (mesh.geometry) parts.push(`geometry=${mesh.geometry.type}`)
  if (mesh.material) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    parts.push(`material=${materials.map((m) => m.type).join(",")}`)
  }
  const { position: p, rotation: r, scale: s } = object
  if (p.x || p.y || p.z) parts.push(`position=[${round(p.x)}, ${round(p.y)}, ${round(p.z)}]`)
  if (r.x || r.y || r.z) parts.push(`rotation=[${round(r.x)}, ${round(r.y)}, ${round(r.z)}]`)
  if (s.x !== 1 || s.y !== 1 || s.z !== 1) {
    parts.push(`scale=[${round(s.x)}, ${round(s.y)}, ${round(s.z)}]`)
  }
  if (!object.visible) parts.push("visible=false")
  const line = "  ".repeat(depth) + parts.join(" ")
  return [line, ...object.children.map((child) => describe(child, depth + 1))].join("\n")
}
