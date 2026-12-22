/**
 * One picture, three ways, on one Dawn device: WebGPU by hand, plain three.js,
 * and Tiga. Native to three is what three's scene graph and materials cost;
 * three to Tiga is what Tiga costs.
 *
 * Two times per frame: `cpu`, until the frame is submitted, and `done`, until
 * the GPU finished it. Each frame waits for the GPU, so no queue builds up.
 * The three take turns in rounds, starting with another one each round.
 */
import { For } from "solid-js"
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type Object3D,
  type RenderTarget,
} from "three"
import { beforeAll, describe, expect, it } from "vitest"
import type { TigaElement } from "solid-tiga"
import { renderTest } from "@solid-tiga/test"
import { appendCsv, resetCsv } from "../lib/report.ts"
import { gridPositions } from "../lib/scene.tsx"
import { summarize } from "../lib/stats.ts"
import { nativeGrid } from "./grid.ts"

const CASES = [
  { n: 1_000, instanced: false },
  { n: 5_000, instanced: false },
  { n: 10_000, instanced: false },
  { n: 10_000, instanced: true },
]
const WIDTH = 512
const HEIGHT = 288
const ROUNDS = 3
const WARMUP = 20
const SAMPLES = 60
const FILE = "native.csv"
const COLOR = "#56ccf2"

/** Far enough back that the whole grid is in view, so nothing is culled. */
function cameraFor(n: number): PerspectiveCamera {
  const half = (Math.ceil(Math.sqrt(n)) * 1.2) / 2
  const camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 1000)
  camera.position.z = (half / Math.tan((25 * Math.PI) / 180)) * 1.05 + 1
  return camera
}

function instancedBoxes(n: number): InstancedMesh {
  const mesh = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ color: COLOR }),
    n,
  )
  const matrix = new Matrix4()
  gridPositions(n).forEach((position, i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(...position))
  })
  return mesh
}

function TigaGrid(props: { n: number; instanced: boolean }): TigaElement {
  if (props.instanced) return <primitive object={instancedBoxes(props.n)} />
  return (
    <For each={gridPositions(props.n)}>
      {(position) => (
        <mesh position={position}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color={COLOR} />
        </mesh>
      )}
    </For>
  ) as unknown as TigaElement
}

/** The same scene in plain three: one geometry and one material per mesh, as in JSX. */
function threeGrid(n: number, instanced: boolean): Scene {
  const scene = new Scene()
  scene.background = new Color(0x000000)
  const boxes: Object3D[] = instanced
    ? [instancedBoxes(n)]
    : gridPositions(n).map((position) => {
        const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: COLOR }))
        mesh.position.set(...position)
        return mesh
      })
  scene.add(...boxes)
  return scene
}

const num = (value: number): string => value.toFixed(3)

/** The share of pixels that differ by more than 2 of 255 in any channel. */
function difference(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length)
  let pixels = 0
  for (let i = 0; i < a.length; i += 4) {
    if ([0, 1, 2, 3].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 2)) pixels++
  }
  return pixels / (a.length / 4)
}

describe("native WebGPU, three and Tiga", () => {
  beforeAll(() => resetCsv(FILE))

  for (const { n, instanced } of CASES) {
    it(`${n} ${instanced ? "instances" : "meshes"}`, async () => {
      const camera = cameraFor(n)
      const t = await renderTest(() => <TigaGrid n={n} instanced={instanced} />, {
        width: WIDTH,
        height: HEIGHT,
        camera,
      })
      t.advance(1)
      const { device } = t.renderer.backend as unknown as { device: GPUDevice }
      const errors: string[] = []
      device.addEventListener("uncapturederror", (event) => {
        errors.push((event as GPUUncapturedErrorEvent).error.message)
      })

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
      const ways: Array<{ name: string; frame: () => void; cpu: number[]; done: number[] }> = [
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
        { name: "three", frame: () => t.renderer.render(scene, camera), cpu: [], done: [] },
        { name: "tiga", frame: () => void t.advance(1), cpu: [], done: [] },
      ]

      // The same picture and the same number of draws, or the times mean nothing.
      const pictures: Uint8Array[] = []
      const target = t.renderer.getRenderTarget() as RenderTarget
      for (const { name, frame } of ways) {
        // three adds up; it resets this from its own animation loop, which renderTest replaces.
        const before = t.renderer.info.render.drawCalls
        frame()
        if (name === "native") {
          pictures.push(await native.read())
          continue
        }
        expect(t.renderer.info.render.drawCalls - before).toBe(instanced ? 1 : n)
        const read = await t.renderer.readRenderTargetPixelsAsync(target, 0, 0, WIDTH, HEIGHT)
        pictures.push(new Uint8Array(read.buffer, read.byteOffset, WIDTH * HEIGHT * 4))
      }
      expect(pictures[1]!.some((value, i) => i % 4 === 2 && value > 100)).toBe(true)
      expect(difference(pictures[1]!, pictures[2]!)).toBe(0)
      expect(difference(pictures[0]!, pictures[1]!)).toBeLessThan(0.001)

      for (let round = 0; round < ROUNDS; round++) {
        for (let turn = 0; turn < ways.length; turn++) {
          const way = ways[(round + turn) % ways.length]!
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
      }
      expect(errors).toEqual([])

      for (const { name, cpu, done } of ways) {
        const [c, d] = [summarize(cpu), summarize(done)]
        appendCsv(FILE, {
          name: `${name}${instanced ? "-instanced" : ""}`,
          N: n,
          frames: c.n,
          msTotal: d.msTotal,
          msPerFrame: c.p50,
          geometries: t.gpu().geometries,
          textures: t.gpu().textures,
          adapter: "dawn",
          extra: `rounds=${ROUNDS};warmup=${WARMUP};cpu_p50=${num(c.p50)};cpu_p95=${num(c.p95)};done_p50=${num(d.p50)};done_p95=${num(d.p95)}`,
        })
      }
      await t.dispose()
    }, 600_000)
  }
})
