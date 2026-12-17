// A render() under an owner (<Canvas> in its body, a portal) must not flush
// the app's queue there: an effect callback that writes a signal would run
// with the component as its scope, throw REACTIVE_WRITE_IN_OWNED_SCOPE and
// halt Solid. Seen with the solid-start-devtools dock, whose effects were
// queued when a portal mounted. Own file: a halt stops reactivity for the
// rest of the file.
import { createComponent, createEffect, createRoot, createSignal, flush } from "solid-js"
import { Scene } from "three"
import { describe, expect, it } from "vitest"
import { render, rootOf } from "solid-tiga"

describe("render() under an owner", () => {
  it("leaves queued effects to Solid's own flush, outside the component", () => {
    const [source, setSource] = createSignal(0)
    const [copy, setCopy] = createSignal(0)
    createRoot(() =>
      createEffect(source, (value) => {
        if (value) setCopy(value)
      }),
    )
    flush()
    const scene = new Scene()
    let unmount: (() => void) | undefined
    function Inner(): null {
      unmount = render(() => <group name="inner" />, rootOf(scene))
      return null
    }
    setSource(1)
    createRoot(() => createComponent(Inner, {}))
    flush()
    expect(copy()).toBe(1)
    expect(scene.getObjectByName("inner")).toBeDefined()
    unmount?.()
    flush()
    expect(scene.getObjectByName("inner")).toBeUndefined()
  })

  it("mounts at once at the top level, as before", () => {
    const scene = new Scene()
    const unmount = render(() => <group name="top" />, rootOf(scene))
    expect(scene.getObjectByName("top")).toBeDefined()
    unmount()
    expect(scene.getObjectByName("top")).toBeUndefined()
  })
})
