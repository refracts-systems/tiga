import { createDeferred, createSignal, flush, isPending, Show } from "solid-js"
import { PerspectiveCamera, Scene, type Mesh } from "three"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  render,
  resetStats,
  rootOf,
  stats,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// dispose={null}: skip GPU disposal for this node and its shadow subtree
// (R3F / gltfjsx). Same mount helpers as pierced-props tests.

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

let dispose: (() => void) | undefined
beforeEach(() => resetStats())
afterEach(() => {
  dispose?.()
  dispose = undefined
})

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flush()
}

function server<T>() {
  const pending: Array<() => void> = []
  return {
    fetch: (value: T) => new Promise<T>((done) => pending.push(() => done(value))),
    release: () => pending.splice(0).forEach((done) => done()),
  }
}

function mount(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const loop = createFrameLoop()
  const tiga = createTigaState({ scene, camera, loop, renderer: () => undefined, dpr: 1 })
  dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  return scene
}

describe("dispose={null}", () => {
  it("keeps geometries and materials when a dispose={null} group unmounts", async () => {
    const [shown, setShown] = createSignal(true)
    mount(() => (
      <Show when={shown()}>
        <group dispose={null}>
          <mesh>
            <boxGeometry />
            <meshBasicMaterial />
          </mesh>
        </group>
      </Show>
    ))
    expect(stats.disposed).toBe(0)
    setShown(false)
    flush()
    await microtask()
    // Without dispose={null}: mesh + boxGeometry + meshBasicMaterial = 3.
    expect(stats.disposed).toBe(0)
  })

  it("disposes the subtree when dispose={null} is omitted", async () => {
    const [shown, setShown] = createSignal(true)
    mount(() => (
      <Show when={shown()}>
        <group>
          <mesh>
            <boxGeometry />
            <meshBasicMaterial />
          </mesh>
        </group>
      </Show>
    ))
    setShown(false)
    flush()
    await microtask()
    // group (if disposable) + mesh geometry + material (+ mesh if it gains dispose).
    expect(stats.disposed).toBeGreaterThanOrEqual(3)
  })

  it("uses the last committed dispose={null} when unmounting during a refetch hold", async () => {
    const api = server<null>()
    const [tick, setTick] = createSignal(0)
    const [shown, setShown] = createSignal(true)
    let first = true
    const keep = createDeferred(() => {
      tick()
      if (first) {
        first = false
        return null as null
      }
      return api.fetch(null)
    })
    mount(() => (
      <Show when={shown()}>
        <group dispose={keep()}>
          <mesh>
            <boxGeometry />
            <meshBasicMaterial />
          </mesh>
        </group>
      </Show>
    ))
    setTick(1)
    flush()
    expect(isPending(keep)).toBe(true)
    setShown(false)
    flush()
    await microtask()
    // Held value is still null → subtree not disposed.
    expect(stats.disposed).toBe(0)
    api.release()
    await settle()
  })

  it("updates a pierced sibling while dispose is deferred", async () => {
    const api = server<null>()
    const [tick, setTick] = createSignal(0)
    let first = true
    const keep = createDeferred(() => {
      tick()
      if (first) {
        first = false
        return null as null
      }
      return api.fetch(null)
    })
    const [x, setX] = createSignal(0)
    const scene = mount(() => (
      <group dispose={keep()}>
        <mesh name="m" position-x={x()} />
      </group>
    ))
    const mesh = scene.getObjectByName("m") as Mesh
    setTick(1)
    setX(3)
    flush()
    expect(isPending(keep)).toBe(true)
    expect(mesh.position.x).toBe(3)
    api.release()
    await settle()
  })
})
