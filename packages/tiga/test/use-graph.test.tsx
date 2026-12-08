import { createDeferred, createMemo, createSignal, flush, isPending } from "solid-js"
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
} from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  buildGraph,
  createFrameLoop,
  createTigaState,
  render,
  rootOf,
  useGraph,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// useGraph: named nodes/materials. Accessor input follows Solid async hold,
// same patterns as pierced-props tests.

let dispose: (() => void) | undefined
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

function namedScene(bodyName = "Body", metalName = "Metal"): Group {
  const root = new Group()
  root.name = "Root"
  const body = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ name: metalName }))
  body.name = bodyName
  root.add(body)
  return root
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

describe("buildGraph / useGraph", () => {
  it("indexes named nodes and materials", () => {
    const root = namedScene()
    const { nodes, materials } = buildGraph(root)
    expect(nodes.Root).toBe(root)
    expect(nodes.Body).toBe(root.children[0])
    expect(materials.Metal).toBe((root.children[0] as Mesh).material)
  })

  it("rebuilds when the scene accessor changes", () => {
    const [root, setRoot] = createSignal(namedScene("A", "MatA"))
    let graph!: () => ReturnType<typeof buildGraph>
    mount(() => {
      graph = useGraph(() => root())
      return <group />
    })
    expect(graph().nodes.A).toBeDefined()
    expect(graph().materials.MatA).toBeDefined()
    setRoot(namedScene("B", "MatB"))
    flush()
    expect(graph().nodes.B).toBeDefined()
    expect(graph().nodes.A).toBeUndefined()
    expect(graph().materials.MatB).toBeDefined()
  })

  it("holds the previous graph while an async scene refetch waits", async () => {
    const api = server<Group>()
    const [id, setId] = createSignal(1)
    let first = true
    const sceneOf = createMemo(() => {
      const next = namedScene(id() === 1 ? "One" : "Two", "M")
      if (first) {
        first = false
        return next
      }
      return api.fetch(next)
    })
    let graph!: () => ReturnType<typeof buildGraph>
    mount(() => {
      graph = useGraph(() => sceneOf())
      return <group />
    })
    expect(graph().nodes.One).toBeDefined()
    setId(2)
    flush()
    expect(graph().nodes.One).toBeDefined()
    expect(graph().nodes.Two).toBeUndefined()
    api.release()
    await settle()
    expect(graph().nodes.Two).toBeDefined()
    expect(graph().nodes.One).toBeUndefined()
  })

  it("keeps a pierced prop moving while the graph scene is deferred", async () => {
    const api = server<Group>()
    const [tick, setTick] = createSignal(0)
    let first = true
    const sceneOf = createDeferred(() => {
      tick()
      if (first) {
        first = false
        return namedScene()
      }
      return api.fetch(namedScene("Next", "M2"))
    })
    const [x, setX] = createSignal(0)
    let graph!: () => ReturnType<typeof buildGraph>
    const scene = mount(() => {
      graph = useGraph(() => sceneOf())
      return <mesh name="sync" position-x={x()} />
    })
    setTick(1)
    setX(4)
    flush()
    expect(isPending(sceneOf)).toBe(true)
    expect(graph().nodes.Body).toBeDefined()
    expect((scene.getObjectByName("sync") as Mesh).position.x).toBe(4)
    api.release()
    await settle()
    expect(graph().nodes.Next).toBeDefined()
  })
})
