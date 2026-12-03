import { describe, expect, it } from "vitest"
import { createTestAdapter } from "@solid-tiga/test"
import { TigaError } from "solid-tiga"

describe("test adapter", () => {
  it("runs frames only when advanced, on a fixed clock", () => {
    const adapter = createTestAdapter()
    const times: number[] = []
    const loop = (time: number): void => {
      times.push(time)
      adapter.requestFrame(loop)
    }
    adapter.requestFrame(loop)
    expect(times).toEqual([])
    adapter.advance(3, 10)
    expect(times).toEqual([10, 20, 30])
  })

  it("cancels a requested frame", () => {
    const adapter = createTestAdapter()
    let ran = false
    const cancel = adapter.requestFrame(() => (ran = true))
    cancel()
    adapter.advance()
    expect(ran).toBe(false)
  })

  it("delivers scripted pointers with defaults filled in", () => {
    const adapter = createTestAdapter()
    const seen: string[] = []
    const stop = adapter.onPointer((e) => seen.push(`${e.type}:${e.pointerId}:${e.x},${e.y}`))
    adapter.pointer({ type: "down", x: 4, y: 8 })
    stop()
    adapter.pointer({ type: "up", x: 4, y: 8 })
    expect(seen).toEqual(["down:1:4,8"])
  })

  it("refuses a GPU surface with a coded error", async () => {
    await expect(createTestAdapter().createSurface(null)).rejects.toBeInstanceOf(TigaError)
  })
})
