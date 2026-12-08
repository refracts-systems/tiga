import { readFileSync } from "node:fs"
import { createSignal, Errored, flush, Loading, Show } from "solid-js"
import { type Mesh, PerspectiveCamera, Scene } from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { afterEach, describe, expect, it } from "vitest"
import { createEvents, render, rootOf, TigaError, type ThreeEvent } from "solid-tiga"
import { loadWithRetry, useLoader } from "solid-tiga/resource"

// Loaders run in plain Node: a fake loader for retries and sharing, and
// three's real GLTFLoader on the demo's robot.glb, passed as a data: URL
// because Node's fetch reads data: URLs but not files.

const robot = `data:model/gltf-binary;base64,${readFileSync(
  new URL("../../../examples/demos/public/models/robot.glb", import.meta.url),
).toString("base64")}`

// three's FileLoader reports progress with ProgressEvent, which Node lacks.
;(globalThis as Record<string, unknown>)["ProgressEvent"] ??= class extends Event {
  constructor(type: string, init: object = {}) {
    super(type)
    Object.assign(this, init)
  }
}

const notFound = (): Error => Object.assign(new Error("404"), { response: { status: 404 } })

const noDelay = (): number => 0

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

/** Flush and let timers and fetches run until `done()` or a second passes. */
async function waitFor(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) {
    flush()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  flush()
  if (!done()) throw new Error("waitFor: timed out")
}

/** A loader class whose loads fail `failures` times, then return `url!`. */
function flaky(failures: number, error: () => unknown = () => new Error("network down")) {
  const calls: string[] = []
  const values: { url: string; disposed: number }[] = []
  class Flaky {
    async loadAsync(url: string): Promise<{ url: string; dispose(): void; disposed: number }> {
      calls.push(url)
      if (calls.length <= failures) throw error()
      const value = {
        url: `${url}!`,
        disposed: 0,
        dispose() {
          this.disposed++
        },
      }
      values.push(value)
      return value
    }
  }
  return { Flaky, calls, values }
}

describe("loadWithRetry", () => {
  it("retries a failed load and returns the first success", async () => {
    const { Flaky, calls } = flaky(2)
    const value = await loadWithRetry(Flaky, "a.bin", { delay: noDelay })
    expect(value.url).toBe("a.bin!")
    expect(calls).toHaveLength(3)
  })

  it("throws TIGA_E016 with the URL, the attempts and the last error as cause", async () => {
    const { Flaky, calls } = flaky(9)
    const error = await loadWithRetry(Flaky, "a.bin", { retries: 1, delay: noDelay }).catch(
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(TigaError)
    expect((error as TigaError).code).toBe("TIGA_E016")
    expect((error as TigaError).message).toContain(
      'Flaky could not load "a.bin" in 2 attempts: network down',
    )
    expect(((error as Error).cause as Error).message).toBe("network down")
    expect(calls).toHaveLength(2)
  })

  it("does not retry a 404", async () => {
    const { Flaky, calls } = flaky(9, notFound)
    const error = await loadWithRetry(Flaky, "gone.bin", { delay: noDelay }).catch(
      (caught: unknown) => caught,
    )
    expect((error as TigaError).message).toContain("in 1 attempt:")
    expect(calls).toHaveLength(1)
  })
})

describe("useLoader", () => {
  it("loads a glTF model into a <primitive>, with events on its meshes", async () => {
    const scene = new Scene()
    const camera = new PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.set(0, 0, 6)
    camera.lookAt(0, 0, 0)
    const clicked: string[] = []
    function Robot() {
      const gltf = useLoader(GLTFLoader, robot)
      return (
        <primitive
          object={gltf().scene}
          position={[0, -1.25, 0]}
          onClick={(event: ThreeEvent) => clicked.push(event.object.name)}
        />
      )
    }
    unmount = render(
      () => (
        <Loading fallback={<group name="loading" />}>
          <Robot />
        </Loading>
      ),
      rootOf(scene),
    )
    expect(scene.getObjectByName("loading")).toBeDefined()
    await waitFor(() => scene.getObjectByName("head") !== undefined)
    expect(scene.getObjectByName("loading")).toBeUndefined()
    const names: string[] = []
    scene.traverse((object) => (object as Mesh).isMesh && names.push(object.name))
    expect(names).toEqual(["body", "head", "left-arm", "right-arm", "left-leg", "right-leg"])

    const events = createEvents({
      scene,
      camera: () => camera,
      size: () => ({ width: 100, height: 100 }),
    })
    for (const type of ["down", "up"] as const) {
      events.handle({ type, x: 50, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0 })
    }
    expect(clicked).toEqual(["body"])
  })

  it("loads a URL once for every component that asks, and disposes it after the last", async () => {
    const { Flaky, calls, values } = flaky(0)
    const scene = new Scene()
    const [count, setCount] = createSignal(2)
    function User() {
      const value = useLoader(Flaky, "shared.bin")
      return <group name={value().url} />
    }
    unmount = render(
      () => (
        <Loading fallback={null}>
          <Show when={count() > 0}>
            <User />
          </Show>
          <Show when={count() > 1}>
            <User />
          </Show>
        </Loading>
      ),
      rootOf(scene),
    )
    await waitFor(() => scene.children.length === 2)
    expect(scene.children.map((child) => child.name)).toEqual(["shared.bin!", "shared.bin!"])
    expect(calls).toEqual(["shared.bin"])
    setCount(1)
    flush()
    await Promise.resolve()
    expect(values[0]?.disposed).toBe(0)
    setCount(0)
    flush()
    await Promise.resolve()
    expect(values[0]?.disposed).toBe(1)
  })

  it("throws TIGA_E016 to <Errored> when every attempt fails, and loads again on reset", async () => {
    const { Flaky, calls } = flaky(3)
    const scene = new Scene()
    let caught: unknown
    let retry: (() => void) | undefined
    function User() {
      const value = useLoader(Flaky, "flaky.bin", { retries: 2, delay: noDelay })
      return <group name={value().url} />
    }
    unmount = render(
      () => (
        <Errored
          fallback={(error, reset) => {
            caught = error()
            retry = reset
            return null
          }}
        >
          <Loading fallback={null}>
            <User />
          </Loading>
        </Errored>
      ),
      rootOf(scene),
    )
    await waitFor(() => caught !== undefined)
    expect((caught as TigaError).code).toBe("TIGA_E016")
    expect(calls).toHaveLength(3)
    retry?.()
    await waitFor(() => scene.getObjectByName("flaky.bin!") !== undefined)
    expect(calls).toHaveLength(4)
  })

  it("keeps a model hoverable after an <Errored> reset shows it again", async () => {
    const scene = new Scene()
    const camera = new PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.set(0, 0, 6)
    camera.lookAt(0, 0, 0)
    const [broken, setBroken] = createSignal(false)
    let caught: unknown
    let retry: (() => void) | undefined
    const moves: string[] = []
    function Robot() {
      const gltf = useLoader(
        GLTFLoader,
        () => (broken() ? "data:model/gltf-binary;base64,AAAA" : robot),
        {
          delay: noDelay,
        },
      )
      return (
        <primitive
          object={gltf().scene}
          position={[0, -1.25, 0]}
          onPointerMove={(event: ThreeEvent) => moves.push(event.object.name)}
        />
      )
    }
    unmount = render(
      () => (
        <Errored
          fallback={(error, reset) => {
            caught = error()
            retry = reset
            return null
          }}
        >
          <Loading fallback={null}>
            <Robot />
          </Loading>
        </Errored>
      ),
      rootOf(scene),
    )
    const events = createEvents({
      scene,
      camera: () => camera,
      size: () => ({ width: 100, height: 100 }),
    })
    const move = (x: number): void =>
      events.handle({ type: "move", x, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0 })
    await waitFor(() => scene.getObjectByName("head") !== undefined)

    setBroken(true)
    await waitFor(() => caught !== undefined)
    // Past the removed node's disposal microtask.
    await new Promise((resolve) => setTimeout(resolve, 10))
    setBroken(false)
    retry?.()
    await waitFor(() => scene.getObjectByName("head") !== undefined)
    move(50)
    move(51)
    expect(moves).toEqual(["body", "body"])
  })

  it("loads an array of URLs and holds the previous pair while refetching", async () => {
    const { Flaky, calls, values } = flaky(0)
    const scene = new Scene()
    const [page, setPage] = createSignal(1)
    function Pair() {
      const pair = useLoader(Flaky, () =>
        page() === 1 ? ["a.bin", "b.bin"] : ["b.bin", "c.bin"],
      )
      return (
        <group name={pair()[0]!.url}>
          <group name={pair()[1]!.url} />
        </group>
      )
    }
    unmount = render(
      () => (
        <Loading fallback={null}>
          <Pair />
        </Loading>
      ),
      rootOf(scene),
    )
    await waitFor(
      () =>
        scene.getObjectByName("a.bin!") !== undefined &&
        scene.getObjectByName("b.bin!") !== undefined,
    )
    expect(calls).toEqual(["a.bin", "b.bin"])
    setPage(2)
    flush()
    // Hold: previous pair stays until both new loads settle.
    expect(scene.getObjectByName("a.bin!")).toBeDefined()
    expect(scene.getObjectByName("b.bin!")).toBeDefined()
    expect(values[0]?.disposed).toBe(0)
    await waitFor(
      () =>
        scene.getObjectByName("c.bin!") !== undefined &&
        scene.getObjectByName("a.bin!") === undefined,
    )
    expect(calls).toEqual(["a.bin", "b.bin", "c.bin"])
    // a.bin dropped out of the list: released after the new pair commits.
    await Promise.resolve()
    expect(values[0]?.disposed).toBe(1)
  })

  it("preload warms the cache and clear releases the retain", async () => {
    const { Flaky, calls, values } = flaky(0)
    useLoader.preload(Flaky, "warm.bin", { delay: noDelay })
    await waitFor(() => calls.length === 1)
    expect(values[0]?.url).toBe("warm.bin!")
    const scene = new Scene()
    function User() {
      const value = useLoader(Flaky, "warm.bin")
      return <group name={value().url} />
    }
    unmount = render(
      () => (
        <Loading fallback={null}>
          <User />
        </Loading>
      ),
      rootOf(scene),
    )
    await waitFor(() => scene.getObjectByName("warm.bin!") !== undefined)
    // Second acquire shared the preload; no second load.
    expect(calls).toEqual(["warm.bin"])
    unmount()
    unmount = undefined
    flush()
    await Promise.resolve()
    // Preload retain still holds the entry.
    expect(values[0]?.disposed).toBe(0)
    useLoader.clear(Flaky, "warm.bin")
    await Promise.resolve()
    expect(values[0]?.disposed).toBe(1)
  })
})
