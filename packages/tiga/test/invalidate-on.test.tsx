import { createRoot, createSignal, flush, Show } from "solid-js"
import { EventDispatcher, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  invalidateOn,
  render,
  rootOf,
  withTiga,
  type FrameRequestReason,
  type TigaElement,
} from "solid-tiga"

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
})

/** Mount under an owner, as <Canvas> does, and collect the loop's reasons. */
function mount(code: () => TigaElement) {
  const loop = createFrameLoop({ mode: "demand" })
  const reasons: string[] = []
  loop.trace((record) => {
    for (const request of record.requests) reasons.push(label(request.reason))
  })
  createRoot((d) => {
    dispose = d
    const { state } = createTigaState({
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      loop,
      renderer: () => undefined,
      dpr: 1,
    })
    render(withTiga(state, code), rootOf(new Scene()))
  })
  flush()
  loop.tick(0, () => {})
  reasons.length = 0
  return { loop, reasons }
}

function label(reason: FrameRequestReason): string {
  return reason.kind === "invalidate" ? `invalidate ${reason.source ?? ""}` : reason.kind
}

const controls = () => new EventDispatcher<{ change: object; end: object }>()

describe("invalidateOn", () => {
  it("asks for a named frame on each event, and stops when its component unmounts", () => {
    const target = controls()
    const [shown, setShown] = createSignal(true)
    function Controls() {
      invalidateOn(target as never)
      return null
    }
    const { loop, reasons } = mount(() => (
      <Show when={shown()}>
        <Controls />
      </Show>
    ))
    target.dispatchEvent({ type: "change" })
    expect(loop.pending).toBeGreaterThan(0)
    loop.tick(16, () => {})
    expect(reasons).toEqual(["invalidate EventDispatcher change"])
    setShown(false)
    flush()
    loop.tick(32, () => {})
    reasons.length = 0
    target.dispatchEvent({ type: "change" })
    expect(loop.pending).toBe(0)
  })

  it("works in a ref, with another event and a source name", () => {
    const target = controls()
    const { loop, reasons } = mount(() => (
      <group ref={() => invalidateOn(target as never, "end", "orbit")} />
    ))
    target.dispatchEvent({ type: "change" })
    expect(loop.pending).toBe(0)
    target.dispatchEvent({ type: "end" })
    loop.tick(16, () => {})
    expect(reasons).toEqual(["invalidate orbit"])
  })

  it("throws TIGA_E011 outside a <Canvas>", () => {
    expect(() => invalidateOn(controls() as never)).toThrow(/TIGA_E011/)
  })
})
