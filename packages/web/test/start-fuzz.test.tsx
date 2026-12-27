import { createSignal, Errored, flush, Show } from "solid-js"
import { NoToneMapping, PCFShadowMap, Scene, SRGBColorSpace } from "three"
import type { WebGPURenderer } from "three/webgpu"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Canvas, clearGpuResets, type CanvasProps, type CanvasState } from "@solid-tiga/web"
import { render, rootOf, TigaError, type TigaElement } from "solid-tiga"

// <Canvas> on browsers that misbehave: no WebGPU, a GPU that gives no device or
// loses it, no WebGL either, in any order, with retries, unmounts and hidden
// tabs in between. The browser is a stand-in that keeps the rules which matter:
// a canvas has one kind of context for life, and a lost one stays lost.
// A failure names its seed: put it in `seeds` to run only that one.

const seeds = Array.from({ length: 300 }, (_, i) => i + 1)

interface World {
  /** navigator.gpu.requestAdapter(): what it does. */
  adapter: "no navigator.gpu" | "null" | "rejects" | "throws" | "ok"
  /** What asking the adapter for a device does, inside three. */
  device: "ok" | "rejects" | "lost at once"
  webgl: "ok" | "none"
}
const healthy: World = { adapter: "ok", device: "ok", webgl: "ok" }

interface Context {
  kind: string
  lost: boolean
  isContextLost: () => boolean
  getExtension: () => { loseContext: () => void }
}

class FakeCanvas {
  style: Record<string, string> = {}
  className = ""
  clientWidth = 200
  clientHeight = 100
  context: Context | undefined
  setAttribute(): void {}
  removeAttribute(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
  getContext(kind: string): Context | null {
    if (this.context) return this.context.kind === kind ? this.context : null
    if (kind === "webgl2" && world.webgl === "none") return null
    const context: Context = {
      kind,
      lost: false,
      isContextLost: () => context.lost,
      getExtension: () => ({ loseContext: () => void (context.lost = true) }),
    }
    contexts.push(context)
    return (this.context = context)
  }
}

/** three's WebGPURenderer as far as starting goes, fallback included. */
class FakeRenderer {
  backend: { isWebGPUBackend?: boolean } = {}
  shadowMap = { enabled: false, type: PCFShadowMap }
  toneMapping = NoToneMapping
  toneMappingExposure = 1
  outputColorSpace = SRGBColorSpace
  info = { memory: { geometries: 0, textures: 0 } }
  ready = false
  disposed = 0
  frames = 0
  domElement: FakeCanvas
  private webgl: boolean
  onDeviceLost: (info: { reason: string | null; message: string }) => void = () => {}
  constructor(defaults: { canvas: HTMLCanvasElement; forceWebGL?: boolean }) {
    this.domElement = defaults.canvas as unknown as FakeCanvas
    this.webgl = defaults.forceWebGL === true
    renderers.push(this)
  }
  async init(): Promise<void> {
    this.backend = this.webgl ? {} : { isWebGPUBackend: true }
    if (!this.webgl) {
      await Promise.resolve()
      if (world.adapter !== "ok" || world.device === "rejects") this.backend = {}
      else if (world.device === "lost at once") {
        this.onDeviceLost({ reason: "unknown", message: "lost at once" })
      }
    }
    if (!this.backend.isWebGPUBackend) {
      const context = this.domElement.getContext("webgl2")
      if (!context) throw new TypeError("Cannot read properties of null")
      if (context.lost) throw new TypeError("Cannot read properties of null (reading '0')")
    } else if (!this.domElement.getContext("webgpu")) throw new TypeError("no webgpu context")
    await Promise.resolve()
    this.ready = true
  }
  getContext(): Context | undefined {
    return this.domElement.context
  }
  render(): void {
    if (this.disposed) throw new Error("drew after dispose()")
    this.frames++
  }
  setSize(): void {}
  setPixelRatio(): void {}
  dispose(): void {
    this.disposed++
  }
  lose(reason: string | null): void {
    if (!this.backend.isWebGPUBackend && this.domElement.context) {
      this.domElement.context.lost = true
    }
    this.onDeviceLost({ reason, message: "test" })
  }
}

let world: World = healthy
let contexts: Context[] = []
let renderers: FakeRenderer[] = []
let frames = new Map<number, (now: number) => void>()
let now = 0
let hidden = false
let onVisibility = new Set<() => void>()
const saved = new Map<string, PropertyDescriptor | undefined>()

beforeEach(() => {
  world = healthy
  contexts = []
  renderers = []
  frames = new Map()
  hidden = false
  onVisibility = new Set()
  let id = 0
  const storage = new Map<string, string>()
  const values: Record<string, unknown> = {
    document: {
      createElement: () => new FakeCanvas(),
      get visibilityState() {
        return hidden ? "hidden" : "visible"
      },
      addEventListener: (_: string, listener: () => void) => onVisibility.add(listener),
      removeEventListener: (_: string, listener: () => void) => onVisibility.delete(listener),
    },
    navigator: {
      get gpu() {
        if (world.adapter === "no navigator.gpu") return undefined
        return {
          requestAdapter() {
            if (world.adapter === "throws") throw new Error("blocked")
            if (world.adapter === "rejects") return Promise.reject(new Error("blocked"))
            return Promise.resolve(world.adapter === "ok" ? { info: { vendor: "test" } } : null)
          },
        }
      },
    },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
    },
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
    requestAnimationFrame: (callback: (now: number) => void) => {
      frames.set(++id, callback)
      return id
    },
    cancelAnimationFrame: (frame: number) => frames.delete(frame),
  }
  for (const [name, value] of Object.entries(values)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
})
afterEach(() => {
  for (const [name, old] of saved) {
    if (old) Object.defineProperty(globalThis, name, old)
    else delete (globalThis as Record<string, unknown>)[name]
  }
})

async function settle(turns = 25): Promise<void> {
  for (let i = 0; i < turns; i++) await Promise.resolve()
  flush()
}

function runFrames(count: number): void {
  for (let i = 0; i < count; i++) {
    const due = [...frames.values()]
    frames.clear()
    now += 16
    for (const frame of due) frame(now)
  }
}

/** The page: one <Canvas> in an <Errored> whose button retries. */
function page(props: Pick<CanvasProps, "fallback">) {
  const [shown, setShown] = createSignal(true)
  const errors: unknown[] = []
  let created: CanvasState | undefined
  let retry: (() => void) | undefined
  const Host = (): TigaElement => {
    // The canvas element is DOM; read it in a Tiga element so Errored sees the throw.
    const view = Canvas({
      ...props,
      frameloop: "always",
      gl: (defaults) => new FakeRenderer(defaults) as unknown as WebGPURenderer,
      onCreated: (state) => (created = state),
    }) as unknown as () => HTMLCanvasElement
    return (() => {
      view()
      return <group />
    }) as unknown as TigaElement
  }
  const dispose = render(
    () => (
      <Errored
        fallback={(error, reset) => {
          errors.push(error())
          retry = reset
          return null
        }}
      >
        <Show when={shown()}>
          <Host />
        </Show>
      </Errored>
    ),
    rootOf(new Scene()),
  )
  return {
    errors,
    dispose,
    get created() {
      return created
    },
    get failed() {
      return retry !== undefined
    },
    show(on: boolean) {
      setShown(on)
      flush()
    },
    /** A "Try anyway" button. */
    retry() {
      const again = retry
      retry = undefined
      created = undefined
      clearGpuResets()
      again?.()
      flush()
    },
    forget() {
      created = undefined
    },
  }
}

const live = (): FakeRenderer[] => renderers.filter((one) => one.ready && !one.disposed)
const openWebGL = (): number => contexts.filter((one) => one.kind === "webgl2" && !one.lost).length

/** What a start in this world has to end in. */
function expected(fallback: boolean): "webgpu" | "webgl2" | "TIGA_E009" | "TIGA_E010" {
  if (world.adapter === "ok" && world.device === "ok") return "webgpu"
  if (world.adapter === "ok" && world.device === "lost at once") return "TIGA_E010"
  return fallback && world.webgl === "ok" ? "webgl2" : "TIGA_E009"
}

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

describe("<Canvas> on browsers that misbehave", () => {
  it.each(["webgl2", undefined] as const)(
    "fallback=%s",
    async (fallback) => {
      let ran = 0
      for (const seed of seeds) {
        const next = random(seed)
        const pick = <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!
        const steps: string[] = []
        const must = (ok: boolean, what: string): void => {
          if (!ok) throw new Error(`${what} is wrong. Seed ${seed}: ${steps.join(" > ")}`)
        }
        const change = (): void => {
          world = {
            adapter: pick(["no navigator.gpu", "null", "rejects", "throws", "ok", "ok", "ok"]),
            device: pick(["ok", "ok", "rejects", "lost at once"]),
            webgl: pick(["ok", "ok", "ok", "none"]),
          }
          steps.push(`[${world.adapter}, device ${world.device}, webgl ${world.webgl}]`)
        }
        renderers = []
        contexts = []
        frames.clear()
        clearGpuResets()
        change()
        const t = page(fallback ? { fallback } : {})

        /** The start is over: it drew as it should, or said why not. */
        const check = async (): Promise<void> => {
          await settle()
          for (const error of t.errors) must(error instanceof TigaError, "the kind of error")
          const last = t.errors.at(-1) as TigaError | undefined
          must(
            Object.is(t.failed ? last?.code : t.created?.backend, expected(fallback === "webgl2")),
            "the outcome of the start",
          )
          if (t.created && !t.failed) {
            const [renderer] = live()
            const before = renderer!.frames
            runFrames(3)
            must(renderer!.frames > before, "the number of frames")
            must(
              Object.is(t.created.backend, renderer!.backend.isWebGPUBackend ? "webgpu" : "webgl2"),
              "the backend it names",
            )
          }
          must(Object.is(live().length, t.failed ? 0 : 1), "the number of live renderers")
        }
        await check()

        for (let i = 0; i < 8; i++) {
          const step = pick([
            "frames",
            "lose",
            "retry",
            "remount",
            "leave early",
            "late loss",
            "hide",
          ])
          steps.push(step)
          if (step === "frames") runFrames(Math.floor(next() * 200))
          else if (step === "hide") {
            for (hidden of [true, false]) for (const tell of onVisibility) tell()
            await settle()
          } else if (step === "lose" && !t.failed) {
            const count = t.errors.length
            live()[0]!.lose(pick(["unknown", null]))
            // A second report of the same loss is not a second error.
            renderers.at(-1)!.onDeviceLost({ reason: null, message: "again" })
            await settle()
            must(Object.is(t.errors.length, count + 1), "the number of errors")
            must(
              Object.is((t.errors.at(-1) as TigaError).code, "TIGA_E010"),
              "the error of a lost device",
            )
            must(live().length === 0, "a renderer that was not disposed: this")
          } else if (step === "retry" && t.failed) {
            change()
            t.retry()
            await check()
          } else if (step === "remount" || step === "leave early" || step === "late loss") {
            if (t.failed) continue
            const old = live()[0]!
            t.show(false)
            await settle()
            must(live().length === 0, "a renderer that was not disposed: this")
            must(Object.is(openWebGL(), 0), "a WebGL context that was not given back: this")
            // What the old device does now may not keep the next start back.
            if (step === "late loss") old.onDeviceLost({ reason: "unknown", message: "late" })
            t.forget()
            change()
            if (step === "leave early") {
              t.show(true)
              await settle(Math.floor(next() * 12))
              t.show(false)
              await settle()
              if (t.failed) t.retry()
              await settle()
              must(live().length === 0, "a renderer that was not disposed: this")
              t.forget()
              // Lost while it was mounted: that one does hold back the next start.
              clearGpuResets()
            }
            t.show(true)
            await check()
          }
        }

        // Whatever happened, a browser that works again draws after a retry.
        world = healthy
        steps.push("healthy")
        if (t.failed) {
          t.retry()
          await check()
        }
        t.dispose()
        await settle()
        must(live().length === 0, "a renderer that was not disposed: this")
        must(Object.is(openWebGL(), 0), "a WebGL context that was not given back: this")
        for (const one of renderers) must(one.disposed < 2, "a renderer disposed twice: this")
        ran++
      }
      expect(ran).toBe(seeds.length)
    },
    60_000,
  )
})
