import { TigaError, type PlatformAdapter, type Surface, type TigaPointerInput } from "solid-tiga"

// The browser adapter: a <canvas> with a WebGPU context, ResizeObserver,
// DOM pointer events, requestAnimationFrame and fetch. <Canvas> (./canvas.ts)
// is built on this. Not yet exercised in CI: WebGPU in CI is an
// open question in docs/roadmap.md.

const pointerTypes: Record<string, TigaPointerInput["pointerType"]> = {
  mouse: "mouse",
  pen: "pen",
  touch: "touch",
}

const pointerEvents: [string, TigaPointerInput["type"]][] = [
  ["pointerdown", "down"],
  ["pointermove", "move"],
  ["pointerup", "up"],
  ["pointercancel", "cancel"],
  ["pointerleave", "leave"],
]

export function createWebAdapter(canvas: HTMLCanvasElement): PlatformAdapter {
  return {
    name: "web",

    async createSurface(): Promise<Surface> {
      const context = canvas.getContext("webgpu")
      if (!context) throw new TigaError("TIGA_E005", "a WebGPU canvas context in this browser")
      return {
        context,
        size: () => ({
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          dpr: globalThis.devicePixelRatio ?? 1,
        }),
      }
    },

    onResize(callback) {
      const observer = new ResizeObserver(() => callback())
      observer.observe(canvas)
      return () => observer.disconnect()
    },

    onPointer(callback) {
      const listeners = pointerEvents.map(([domType, type]) => {
        const listener = (event: PointerEvent): void => {
          const box = canvas.getBoundingClientRect()
          callback({
            type,
            pointerId: event.pointerId,
            pointerType: pointerTypes[event.pointerType] ?? "mouse",
            x: event.clientX - box.left,
            y: event.clientY - box.top,
            buttons: event.buttons,
          })
        }
        canvas.addEventListener(domType, listener as EventListener)
        return () => canvas.removeEventListener(domType, listener as EventListener)
      })
      return () => {
        for (const stop of listeners) stop()
      }
    },

    requestFrame(callback) {
      const id = requestAnimationFrame(callback)
      return () => cancelAnimationFrame(id)
    },

    async loadAsset(url) {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Loading ${url} failed: HTTP ${response.status}`)
      const type = response.headers.get("content-type") ?? ""
      if (type.startsWith("image/")) return createImageBitmap(await response.blob())
      return response.arrayBuffer()
    },
  }
}
