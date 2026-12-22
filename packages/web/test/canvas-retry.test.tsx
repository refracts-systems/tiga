import { Errored, flush } from "solid-js"
import { Scene } from "three"
import { afterEach, beforeEach, expect, it } from "vitest"
import { Canvas } from "@solid-tiga/web"
import { render, rootOf, type TigaError, type TigaElement } from "solid-tiga"

// <Canvas> in Node, with just enough of a document: it has no WebGPU, so each
// start fails with TIGA_E009. That is enough to check that <Errored>'s reset()
// ("Try anyway" in the demos) really starts the canvas again.

let starts = 0
const realNavigator = globalThis.navigator
beforeEach(() => {
  starts = 0
  const canvas = {
    style: {},
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
  }
  Object.assign(globalThis, { document: { createElement: () => canvas } })
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      get gpu() {
        starts++
        return undefined
      },
    },
  })
})
afterEach(() => {
  delete (globalThis as { document?: unknown }).document
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: realNavigator })
})

/** The canvas element is DOM; read it in a Tiga element so Errored sees the throw. */
function Host(): TigaElement {
  const view = Canvas({}) as unknown as () => HTMLCanvasElement
  return (() => {
    view()
    return <group />
  }) as unknown as TigaElement
}

/** Let promises settle, then flush. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  flush()
}

it("starts the canvas again when <Errored> resets", async () => {
  const codes: string[] = []
  let retry: (() => void) | undefined
  const dispose = render(
    () => (
      <Errored
        fallback={(error, reset) => {
          const caught = error() as TigaError
          codes.push(caught.code ?? String(caught))
          retry = reset
          return null
        }}
      >
        <Host />
      </Errored>
    ),
    rootOf(new Scene()),
  )
  await settle()
  expect(starts).toBe(1)
  expect(codes).toEqual(["TIGA_E009"])

  retry?.()
  flush()
  await settle()
  expect(starts).toBe(2)
  dispose()
})
