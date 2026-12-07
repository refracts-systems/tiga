// @ts-nocheck: drives the demo app's own .jsx scenes.
import { createRenderEffect, createRoot, createSignal, flush, Show } from "solid-js"
import { PCFShadowMap, PerspectiveCamera, NoToneMapping, SRGBColorSpace } from "three"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createTestAdapter } from "@solid-tiga/test"
import { createCanvasSettings, startCanvas } from "@solid-tiga/web"
import { observeRoot, render, rootOf, withTiga } from "solid-tiga"
import * as demand from "../../../examples/demos/src/demos/demand.jsx"
import * as drag from "../../../examples/demos/src/demos/drag.jsx"
import * as events from "../../../examples/demos/src/demos/events.jsx"
import * as list from "../../../examples/demos/src/demos/list.jsx"
import * as parity from "../../../examples/demos/src/demos/parity.jsx"
import * as props from "../../../examples/demos/src/demos/props.jsx"

const element = () => {
  const node = {
    style: {},
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    getRootNode: () => node,
    ownerDocument: undefined,
    clientWidth: 400,
    clientHeight: 300,
  }
  node.ownerDocument = node
  return node
}

beforeEach(() => {
  vi.useFakeTimers()
  globalThis.document = { body: { style: {} } }
})
afterEach(() => {
  vi.useRealTimers()
  delete globalThis.document
})

function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

const scenes = [props, list, events, parity, drag, demand]

async function app(start) {
  const adapter = createTestAdapter()
  let ticks = 0
  const renderer = {
    backend: { isWebGPUBackend: true },
    shadowMap: { enabled: false, type: PCFShadowMap },
    toneMapping: NoToneMapping,
    toneMappingExposure: 1,
    outputColorSpace: SRGBColorSpace,
    domElement: element(),
    info: { memory: { geometries: 0, textures: 0 } },
    init: async () => {},
    render: () => void ticks++,
    setSize: () => {},
    setPixelRatio: () => {},
    dispose: () => {},
    onDeviceLost: () => {},
  }
  const [current, setCurrent] = createSignal(start)
  const canvas = () => current().canvas?.()
  let size = { width: 400, height: 300 }
  let stop
  createRoot(() => {
    // As examples/demos/src/viewport.jsx builds its <Canvas>.
    const camera = new PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(0, 1.5, 9)
    camera.lookAt(0, 0, 0)
    const settings = createCanvasSettings(
      {
        camera,
        background: "#14161c",
        get frameloop() {
          return canvas()?.frameloop ?? "always"
        },
        get flat() {
          return canvas()?.flat ?? false
        },
        get dpr() {
          return canvas()?.dpr ?? [1, 2]
        },
        get shadows() {
          return canvas()?.shadows ?? true
        },
      },
      { deviceDpr: () => 1 },
    )
    const [light, setLight] = createSignal()
    createRenderEffect(
      () => [light(), canvas()?.shadowRadius ?? 1],
      ([node, radius]) => {
        if (node) node.object.shadow.radius = radius
      },
    )
    const root = rootOf(settings.scene)
    observeRoot(root, () => settings.loop.invalidate())
    render(
      withTiga(settings.tiga.state, () => (
        <>
          <directionalLight ref={(node) => setLight(() => node)} castShadow />
          <ambientLight />
          <Show when={current()} keyed>
            {(demo) => <demo.Scene />}
          </Show>
        </>
      )),
      root,
    )
    stop = startCanvas({
      canvas: {},
      adapter,
      gpu: { requestAdapter: async () => ({}) },
      scene: settings.scene,
      camera: settings.camera,
      size: () => ({ ...size, dpr: settings.tiga.dpr() }),
      loop: settings.loop,
      state: settings.tiga,
      createRenderer: () => renderer,
      onCreated: (created) => settings.attach(created.renderer),
      onError: (error) => {
        throw error
      },
    })
  })
  flush()
  await vi.advanceTimersByTimeAsync(0)
  return {
    adapter,
    go: (demo) => setCurrent(demo),
    resize(next) {
      size = next
      adapter.resize()
    },
    ticks: () => ticks,
    stop: () => stop(),
  }
}

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "demand demo rests after random use, seed %i",
  async (seed) => {
    const rand = random(seed + 1)
    const pick = (items) => items[Math.floor(rand() * items.length)]
    const t = await app(pick(scenes))
    const log = []
    for (let step = 0; step < 30; step++) {
      const action = pick(["go", "go", "frames", "pointer", "resize", "timers"])
      log.push(action)
      if (action === "go") {
        const demo = pick(scenes)
        log.push(demo.id)
        t.go(demo)
        flush()
      } else if (action === "frames") t.adapter.advance(1 + Math.floor(rand() * 20))
      else if (action === "pointer") {
        t.adapter.pointer({
          type: pick([
            "move",
            "move",
            "down",
            "up",
            "leave",
            "wheel",
            "dblclick",
            "contextmenu",
            "cancel",
          ]),
          deltaY: 100,
          button: pick([0, 0, 2]),
          x: rand() * 400,
          y: rand() * 300,
        })
        flush()
      } else if (action === "resize")
        t.resize({ width: 200 + Math.floor(rand() * 400), height: 300 })
      else await vi.advanceTimersByTimeAsync(rand() * 1000)
    }
    // The user lands on the demand demo and leaves it alone.
    t.go(demand)
    flush()
    t.adapter.pointer({ type: "leave", x: 0, y: 0 })
    flush()
    await vi.advanceTimersByTimeAsync(2000)
    t.adapter.advance(400) // past the 2 s reset guard and any damping
    const before = t.ticks()
    t.adapter.advance(300)
    const extra = t.ticks() - before
    t.stop()
    expect({ extra, actions: log.join(" ") }).toMatchObject({ extra: 0 })
  },
)
