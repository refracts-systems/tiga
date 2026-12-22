import { BoxGeometry, Color, Matrix4, type PerspectiveCamera, type RenderTarget } from "three"
import type { WebGPURenderer } from "three/webgpu"
import { gridPositions } from "../lib/scene.tsx"
import { summarize, type FrameStats } from "../lib/stats.ts"
import { nativeGrid } from "./grid.ts"
import { COLOR, HEIGHT, threeGrid, WIDTH, type GridCase } from "./scene.tsx"

// One case of the native bench, the same in Node (native.bench.tsx) and in the
// browser (benchmarks/browser/native.html).

export const ROUNDS = 3
export const WARMUP = 20
export const SAMPLES = 60

export type WayName = "native" | "three" | "tiga"

export interface WayResult {
  name: WayName
  /** Until the frame is submitted. */
  cpu: FrameStats
  /** Until the GPU finished it. */
  done: FrameStats
  /** RGBA bytes of one frame. */
  picture: Uint8Array<ArrayBuffer>
}

export interface RunOptions extends GridCase {
  renderer: WebGPURenderer
  camera: PerspectiveCamera
  /** Draws one whole Tiga frame into the renderer's current target. */
  tigaFrame: () => void
  /** Called before each turn; may wait, for example to let a page repaint. */
  onTurn?: (name: WayName, turn: number, turns: number) => Promise<void> | void
}

/** The share of pixels that differ by more than 2 of 255 in any channel. */
function difference(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return 1
  let pixels = 0
  for (let i = 0; i < a.length; i += 4) {
    if ([0, 1, 2, 3].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 2)) pixels++
  }
  return pixels / (a.length / 4)
}

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error(message)
}

/** Times the three ways. Throws if they do not draw the same picture with the same draws. */
export async function runCase(options: RunOptions): Promise<WayResult[]> {
  const { renderer, camera, n, instanced } = options
  const { device } = renderer.backend as unknown as { device: GPUDevice }
  const errors: string[] = []
  const onError = (event: Event): void => {
    errors.push((event as GPUUncapturedErrorEvent).error.message)
  }
  device.addEventListener("uncapturederror", onError)

  const scene = threeGrid(n, instanced)
  const box = new BoxGeometry(1, 1, 1)
  const color = new Color(COLOR)
  const native = nativeGrid({
    device,
    width: WIDTH,
    height: HEIGHT,
    vertices: new Float32Array(box.getAttribute("position").array),
    indices: new Uint16Array(box.getIndex()!.array),
    positions: gridPositions(n),
    color: [color.r, color.g, color.b],
    instanced,
  })
  const viewProjection = new Matrix4()
  const ways: Array<{ name: WayName; frame: () => void; cpu: number[]; done: number[] }> = [
    {
      name: "native",
      frame: () => {
        camera.updateMatrixWorld()
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        native.render(viewProjection)
      },
      cpu: [],
      done: [],
    },
    { name: "three", frame: () => void renderer.render(scene, camera), cpu: [], done: [] },
    { name: "tiga", frame: options.tigaFrame, cpu: [], done: [] },
  ]

  // The same picture and the same number of draws, or the times mean nothing.
  const pictures: Uint8Array<ArrayBuffer>[] = []
  const target = renderer.getRenderTarget() as RenderTarget
  for (const { name, frame } of ways) {
    // three adds up, and resets this only from its own animation loop.
    const before = renderer.info.render.drawCalls
    frame()
    if (name === "native") {
      pictures.push(new Uint8Array(await native.read()))
      continue
    }
    const draws = renderer.info.render.drawCalls - before
    check(draws === (instanced ? 1 : n), `${name} made ${draws} draws`)
    const read = await renderer.readRenderTargetPixelsAsync(target, 0, 0, WIDTH, HEIGHT)
    pictures.push(new Uint8Array(new Uint8Array(read.buffer, read.byteOffset, WIDTH * HEIGHT * 4)))
  }
  const [byHand, three, tiga] = pictures as [Uint8Array, Uint8Array, Uint8Array]
  check(
    three.some((value, i) => i % 4 === 2 && value > 100),
    "the picture is empty",
  )
  check(difference(three, tiga) === 0, "three and Tiga draw different pictures")
  check(difference(byHand, three) < 0.001, "native and three draw different pictures")

  const turns = ROUNDS * ways.length
  for (let turn = 0; turn < turns; turn++) {
    // Each round starts with another way, so warm-up order favours none.
    const round = Math.floor(turn / ways.length)
    const way = ways[(round + turn) % ways.length]!
    await options.onTurn?.(way.name, turn, turns)
    for (let i = -WARMUP; i < SAMPLES; i++) {
      const start = performance.now()
      way.frame()
      const submitted = performance.now()
      await device.queue.onSubmittedWorkDone()
      if (i < 0) continue
      way.cpu.push(submitted - start)
      way.done.push(performance.now() - start)
    }
  }
  device.removeEventListener("uncapturederror", onError)
  check(errors.length === 0, errors[0] ?? "")

  return ways.map(({ name, cpu, done }, i) => ({
    name,
    cpu: summarize(cpu),
    done: summarize(done),
    picture: pictures[i]!,
  }))
}
