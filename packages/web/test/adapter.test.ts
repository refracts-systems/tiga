import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { TigaPointerInput } from "solid-tiga"
import { createWebAdapter } from "@solid-tiga/web"

// The browser side of <Canvas>, on a stand-in canvas: a real EventTarget with
// a box and a fixed set of captured pointers.

class FakeCanvas extends EventTarget {
  clientWidth = 300
  clientHeight = 150
  readonly captured = new Set<number>()
  context: unknown = {}
  getContext(kind: string): unknown {
    return kind === "webgpu" ? this.context : null
  }
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 10, top: 20 }
  }
  setPointerCapture(id: number): void {
    // As a browser does for a pointer that already went up.
    if (id === 99) throw new Error("NotFoundError")
    this.captured.add(id)
  }
  hasPointerCapture(id: number): boolean {
    return this.captured.has(id)
  }
  releasePointerCapture(id: number): void {
    if (!this.captured.delete(id)) throw new Error("NotFoundError")
  }
}

/** Node has no WheelEvent; the adapter only asks whether an event is one. */
class FakeWheelEvent extends Event {}

const observers: FakeObserver[] = []
class FakeObserver {
  observed: unknown
  constructor(readonly callback: () => void) {
    observers.push(this)
  }
  observe(target: unknown): void {
    this.observed = target
  }
  disconnect(): void {
    this.observed = undefined
  }
}

let canvas: FakeCanvas
const adapterOf = () => createWebAdapter(canvas as unknown as HTMLCanvasElement)

beforeEach(() => {
  canvas = new FakeCanvas()
  observers.length = 0
  vi.stubGlobal("WheelEvent", FakeWheelEvent)
  vi.stubGlobal("ResizeObserver", FakeObserver)
})
afterEach(() => vi.unstubAllGlobals())

/** Dispatch a DOM event with these fields, and return it. */
function send(type: string, fields: object = {}, Kind: typeof Event = Event): Event {
  const event = Object.assign(new Kind(type, { cancelable: true }), {
    clientX: 60,
    clientY: 70,
    buttons: 1,
    button: 0,
    shiftKey: false,
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    ...fields,
  })
  canvas.dispatchEvent(event)
  return event
}

describe("surface", () => {
  it("gives the WebGPU context, and the size as it is when asked", async () => {
    vi.stubGlobal("devicePixelRatio", 2)
    const surface = await adapterOf().createSurface({})
    expect(surface.context).toBe(canvas.context)
    expect(surface.size()).toEqual({ width: 300, height: 150, dpr: 2 })
    canvas.clientWidth = 500
    vi.stubGlobal("devicePixelRatio", undefined)
    expect(surface.size()).toEqual({ width: 500, height: 150, dpr: 1 })
  })

  it("throws TIGA_E005 without a WebGPU context", async () => {
    canvas.context = null
    await expect(adapterOf().createSurface({})).rejects.toThrow(/TIGA_E005/)
  })

  it("reports a resize until it is stopped", () => {
    const resized = vi.fn<() => void>()
    const stop = adapterOf().onResize(resized)
    expect(observers[0]?.observed).toBe(canvas)
    observers[0]?.callback()
    expect(resized).toHaveBeenCalledTimes(1)
    stop()
    expect(observers[0]?.observed).toBeUndefined()
  })
})

describe("pointer input", () => {
  it("measures from the canvas's corner and keeps buttons, keys and the DOM event", () => {
    const inputs: TigaPointerInput[] = []
    adapterOf().onPointer?.((input) => inputs.push(input))
    const event = send("pointerdown", { pointerId: 7, pointerType: "touch" })
    expect(inputs).toEqual([
      {
        type: "down",
        pointerId: 7,
        pointerType: "touch",
        x: 50,
        y: 50,
        buttons: 1,
        button: 0,
        shiftKey: false,
        ctrlKey: true,
        altKey: false,
        metaKey: false,
        native: event,
      },
    ])
  })

  it("maps each DOM event to one input, and stops when told", () => {
    const seen: string[] = []
    const stop = adapterOf().onPointer?.((input) => seen.push(input.type))
    const all = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave"]
    for (const type of [...all, "wheel", "dblclick", "contextmenu"]) send(type)
    const expected = ["down", "move", "up", "cancel", "leave", "wheel", "dblclick", "contextmenu"]
    expect(seen).toEqual(expected)
    stop?.()
    for (const type of all) send(type)
    expect(seen).toEqual(expected)
  })

  it("takes a dblclick, and a pointer type it doesn't know, as the mouse", () => {
    const inputs: TigaPointerInput[] = []
    adapterOf().onPointer?.((input) => inputs.push(input))
    send("dblclick")
    send("pointermove", { pointerId: 3, pointerType: "" })
    expect(inputs.map((input) => [input.pointerId, input.pointerType])).toEqual([
      [1, "mouse"],
      [3, "mouse"],
    ])
  })

  it("adds the scroll distance to a wheel only", () => {
    const inputs: TigaPointerInput[] = []
    adapterOf().onPointer?.((input) => inputs.push(input))
    send("wheel", { deltaX: 1, deltaY: -40 }, FakeWheelEvent)
    send("pointermove", { deltaY: 5 })
    expect(inputs.map((input) => input.deltaY)).toEqual([-40, undefined])
  })

  it("lets a handler hide the browser menu, but not stop the page scrolling", () => {
    adapterOf().onPointer?.((input) => (input.native as Event).preventDefault())
    expect(send("contextmenu").defaultPrevented).toBe(true)
    expect(send("wheel", {}, FakeWheelEvent).defaultPrevented).toBe(false)
  })

  it("captures and releases a pointer, also one that is gone", () => {
    const adapter = adapterOf()
    adapter.capturePointer?.(1)
    expect(canvas.captured.has(1)).toBe(true)
    adapter.releasePointer?.(1)
    expect(canvas.captured.has(1)).toBe(false)
    expect(() => adapter.capturePointer?.(99)).not.toThrow()
    expect(() => adapter.releasePointer?.(99)).not.toThrow()
  })
})

describe("frames and assets", () => {
  it("asks the browser for a frame, and cancels it", () => {
    const cancel = vi.fn<(id: number) => void>()
    vi.stubGlobal("requestAnimationFrame", (callback: (now: number) => void) => {
      callback(16)
      return 5
    })
    vi.stubGlobal("cancelAnimationFrame", cancel)
    const frame = vi.fn<(now: number) => void>()
    const stop = adapterOf().requestFrame(frame)
    expect(frame).toHaveBeenCalledWith(16)
    stop()
    expect(cancel).toHaveBeenCalledWith(5)
  })

  it("loads an image as a bitmap, and anything else as bytes", async () => {
    vi.stubGlobal("createImageBitmap", async (blob: Blob) => ({ bitmap: blob.type }))
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith(".png")
        ? new Response("x", { headers: { "content-type": "image/png" } })
        : new Response(new Uint8Array([1, 2, 3])),
    )
    const adapter = adapterOf()
    expect(await adapter.loadAsset("/a.png")).toEqual({ bitmap: "image/png" })
    expect(new Uint8Array((await adapter.loadAsset("/a.bin")) as ArrayBuffer)).toEqual(
      new Uint8Array([1, 2, 3]),
    )
  })

  it("names the URL and status of a failed load", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }))
    await expect(adapterOf().loadAsset("/gone.glb")).rejects.toThrow(/\/gone\.glb.*404/)
  })
})
