import { TigaError, type PlatformAdapter, type Surface, type TigaPointerInput } from "solid-tiga"

// The browser adapter: a <canvas> with a WebGPU context, ResizeObserver,
// DOM pointer events, requestAnimationFrame and fetch. <Canvas> (./canvas.ts)
// is built on this. CI runs it on a stand-in canvas (test/adapter.test.ts);
// a real browser is checked by hand.

const pointerTypes: Record<string, TigaPointerInput["pointerType"]> = {
  mouse: "mouse",
  pen: "pen",
  touch: "touch",
}

// [DOM event, Tiga input, passive]. As in R3F, wheel is passive, so
// nativeEvent.preventDefault() cannot stop the page scrolling; contextmenu
// is not, so it can hide the browser menu.
const pointerEvents: [string, TigaPointerInput["type"], boolean][] = [
  ["pointerdown", "down", true],
  ["pointermove", "move", true],
  ["pointerup", "up", true],
  ["pointercancel", "cancel", true],
  ["pointerleave", "leave", true],
  ["wheel", "wheel", true],
  ["dblclick", "dblclick", false],
  ["contextmenu", "contextmenu", false],
]

// dblclick is a MouseEvent with no pointerId; the mouse's pointer id is 1.
const mousePointerId = 1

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
      const listeners = pointerEvents.map(([domType, type, passive]) => {
        const listener = (event: MouseEvent): void => {
          const box = canvas.getBoundingClientRect()
          const input: TigaPointerInput = {
            type,
            pointerId: "pointerId" in event ? (event as PointerEvent).pointerId : mousePointerId,
            pointerType:
              "pointerType" in event
                ? (pointerTypes[(event as PointerEvent).pointerType] ?? "mouse")
                : "mouse",
            x: event.clientX - box.left,
            y: event.clientY - box.top,
            buttons: event.buttons,
            button: event.button,
            shiftKey: event.shiftKey,
            ctrlKey: event.ctrlKey,
            altKey: event.altKey,
            metaKey: event.metaKey,
            native: event,
          }
          if (event instanceof WheelEvent) {
            input.deltaX = event.deltaX
            input.deltaY = event.deltaY
          }
          callback(input)
        }
        canvas.addEventListener(domType, listener as EventListener, { passive })
        return () => canvas.removeEventListener(domType, listener as EventListener)
      })
      return () => {
        for (const stop of listeners) stop()
      }
    },

    capturePointer(pointerId) {
      // Throws when the pointer is no longer active (it went up already).
      try {
        canvas.setPointerCapture(pointerId)
      } catch {
        // Capture inside the canvas still works without it.
      }
    },

    releasePointer(pointerId) {
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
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
