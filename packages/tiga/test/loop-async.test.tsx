import { createMemo, createSignal, flush } from "solid-js"
import { PerspectiveCamera, Scene } from "three"
import { describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  useFrame,
  withTiga,
  type FrameLoop,
  type TigaElement,
} from "solid-tiga"

// Solid 2 async memos as useFrame's `running`: a flag that comes from a
// server must not crash the loop while it loads.

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const loop = createFrameLoop({ mode: "demand" })
  const tiga = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
    dpr: 1,
  })
  const dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  return { loop, dispose }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

function drain(loop: FrameLoop, limit = 10): number {
  let ran = 0
  while (loop.pending > 0 && ran < limit) {
    loop.tick(ran * 16, () => {})
    ran++
  }
  return ran
}

describe("running from an async memo", () => {
  it("treats a pending flag as paused, then runs once it resolves", async () => {
    let release: ((value: boolean) => void) | undefined
    const [id, setId] = createSignal(0)
    const on = createMemo(() =>
      id() === 0 ? new Promise<boolean>((done) => (release = done)) : true,
    )
    let calls = 0
    function Spin(): TigaElement {
      useFrame(() => void calls++, { running: on })
      return null as unknown as TigaElement
    }
    const { loop, dispose } = mount(() => <Spin />)
    expect(() => drain(loop, 10)).not.toThrow()
    expect(calls).toBe(0)
    release?.(true)
    await settle()
    expect(loop.pending).toBeGreaterThan(0)
    drain(loop, 5)
    expect(calls).toBe(5)
    // A refetch: the last value holds meanwhile.
    setId(1)
    flush()
    drain(loop, 3)
    expect(calls).toBe(8)
    dispose()
  })
})
