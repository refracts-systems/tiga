import { TigaError, type PlatformAdapter, type TigaPointerInput } from "solid-tiga"

// The headless adapter: a fixed clock, frames that run only when a test
// advances them, and scripted pointers. It is also the check that `solid-tiga`
// needs nothing from a platform: the core runs in plain Node through it.
// renderTest() (./render.ts) draws a scene on Dawn and reads it back.

export interface TestAdapter extends PlatformAdapter {
  /** Run the pending frame callbacks `frames` times, `step` ms apart. */
  advance(frames?: number, step?: number): void
  /** Deliver a pointer event to every onPointer listener. */
  pointer(event: Partial<TigaPointerInput> & Pick<TigaPointerInput, "type" | "x" | "y">): void
  /** Fire every onResize listener. */
  resize(): void
  /** Milliseconds on the fixed clock. */
  readonly now: number
  /** Pointer ids the event system holds with capturePointer(), in order. */
  readonly captured: readonly number[]
}

export function createTestAdapter(): TestAdapter {
  let now = 0
  const captured = new Set<number>()
  let frameCallbacks: ((time: number) => void)[] = []
  const pointerListeners = new Set<(event: TigaPointerInput) => void>()
  const resizeListeners = new Set<() => void>()

  return {
    name: "test",
    get now() {
      return now
    },

    async createSurface() {
      throw new TigaError("TIGA_E005", "a GPU surface (draw headless with renderTest() instead)")
    },

    onResize(callback) {
      resizeListeners.add(callback)
      return () => resizeListeners.delete(callback)
    },

    onPointer(callback) {
      pointerListeners.add(callback)
      return () => pointerListeners.delete(callback)
    },

    get captured() {
      return [...captured]
    },

    capturePointer(pointerId) {
      captured.add(pointerId)
    },

    releasePointer(pointerId) {
      captured.delete(pointerId)
    },

    requestFrame(callback) {
      frameCallbacks.push(callback)
      return () => {
        frameCallbacks = frameCallbacks.filter((pending) => pending !== callback)
      }
    },

    async loadAsset(url) {
      throw new TigaError("TIGA_E005", `asset loading (${url}); stub it in the test instead`)
    },

    advance(frames = 1, step = 1000 / 60) {
      for (let i = 0; i < frames; i++) {
        now += step
        const due = frameCallbacks
        frameCallbacks = []
        for (const callback of due) callback(now)
      }
    },

    pointer(event) {
      const full: TigaPointerInput = { pointerId: 1, pointerType: "mouse", buttons: 0, ...event }
      for (const listener of pointerListeners) listener(full)
    },

    resize() {
      for (const listener of resizeListeners) listener()
    },
  }
}

export {
  renderTest,
  type GpuCounts,
  type RenderTest,
  type RenderTestOptions,
  type Rgba,
} from "./render.ts"
