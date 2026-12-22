import { flush } from "solid-js"
import {
  createFrameLoop,
  createTigaState,
  observeRootFor,
  render,
  rootOf,
  withTiga,
} from "solid-tiga"
import { Color, RenderTarget, Scene } from "three"
import { WebGPURenderer } from "three/webgpu"
import { runCase, type RunOptions, type WayResult } from "../../native/run.ts"
import { cameraFor, HEIGHT, TigaGrid, WIDTH, type GridCase } from "../../native/scene.tsx"

export interface CaseResult extends GridCase {
  adapter: string
  results: WayResult[]
}

/** Sets up Tiga as renderTest() does, on the browser's GPU, and times one case. */
export async function browserCase(
  { n, instanced }: GridCase,
  onTurn: NonNullable<RunOptions["onTurn"]>,
): Promise<CaseResult> {
  const renderer = new WebGPURenderer({ antialias: false, powerPreference: "high-performance" })
  await renderer.init()
  const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean; device: GPUDevice }
  if (!backend.isWebGPUBackend) throw new Error("This browser has no WebGPU adapter.")
  const { device } = backend
  let ended = false
  const lost = device.lost.then((info) => {
    if (ended) return new Promise<never>(() => {})
    throw new Error(`The GPU device was lost: ${info.message || info.reason}`)
  })

  const target = new RenderTarget(WIDTH, HEIGHT)
  renderer.setRenderTarget(target)
  const camera = cameraFor(n)
  const scene = new Scene()
  scene.background = new Color(0x000000)
  const loop = createFrameLoop({ mode: "always" })
  const tiga = createTigaState({ scene, camera, loop, renderer: () => renderer, dpr: 1 })
  tiga.setSize(WIDTH, HEIGHT)
  const root = rootOf(scene)
  observeRootFor(root, loop)
  const unmount = render(
    withTiga(tiga.state, () => TigaGrid({ n, instanced })),
    root,
  )
  flush()

  let now = 0
  const draw = (): void => void renderer.render(scene, camera)
  const tigaFrame = (): void => {
    loop.tick(now, draw)
    now += 1000 / 60
  }
  try {
    const run = runCase({ n, instanced, renderer, camera, tigaFrame, onTurn })
    const results = await Promise.race([run, lost])
    const { vendor, architecture, description } = device.adapterInfo
    const adapter = [vendor, architecture, description].filter(Boolean).join(" ")
    return { n, instanced, adapter: adapter || "unknown", results }
  } finally {
    ended = true
    unmount()
    flush()
    await Promise.resolve()
    target.dispose()
    renderer.dispose()
    device.destroy()
  }
}
