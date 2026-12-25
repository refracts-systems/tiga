import { go, load, save, steps } from "./plan.js"

const SAMPLES = 60
const WARMUP_MS = 400
const SAMPLE_MS = 2

// No library may reach for a GPU here: everything draws on the empty renderer below.
Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true })
HTMLCanvasElement.prototype.getContext = () => {
  throw new Error("a library asked for a canvas context; it should use the empty renderer")
}

const nothing = () => {}
let scene
/** What the four libraries call on a renderer, doing nothing. It learns the scene from render(). */
export function emptyRenderer(canvas = document.createElement("canvas")) {
  let request = 0
  return {
    isWebGLRenderer: true,
    domElement: canvas,
    backend: {},
    capabilities: {},
    info: { render: {}, memory: {}, reset: nothing },
    shadowMap: {},
    renderLists: { dispose: nothing },
    xr: {
      addEventListener: nothing,
      removeEventListener: nothing,
      setAnimationLoop: nothing,
      isPresenting: false,
    },
    init: async () => {},
    setPixelRatio: nothing,
    getPixelRatio: () => 1,
    setSize: (width, height) => {
      canvas.width = width
      canvas.height = height
    },
    setClearColor: nothing,
    setClearAlpha: nothing,
    // Threlte runs its frames from here.
    setAnimationLoop(callback) {
      cancelAnimationFrame(request)
      const run = (time) => {
        request = requestAnimationFrame(run)
        callback(time)
      }
      if (callback) request = requestAnimationFrame(run)
    },
    forceContextLoss: nothing,
    addEventListener: nothing,
    removeEventListener: nothing,
    dispose: nothing,
    render(next) {
      scene = next
    },
  }
}

/** Where each mesh starts. Only x changes, or its uniform. */
export const start = (n) =>
  Array.from({ length: n }, (_, i) => ({ x: i % 100, y: Math.floor(i / 100) }))

function meshes() {
  const found = []
  scene?.traverse((object) => object.isMesh && found.push(object))
  return found
}

function check(ok, message) {
  if (!ok) throw new Error(message)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function summary(values, updates) {
  const sorted = values.toSorted((a, b) => a - b)
  return {
    p50: sorted[sorted.length >> 1],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    updates,
  }
}

/**
 * `mount({ n, shape, id, app })` returns `one(i, x)` and `all(x)`. Each writes
 * state and returns once the library applied it, or a promise for that.
 */
export async function bench(mount) {
  const status = document.getElementById("status")
  const step = Number(new URLSearchParams(location.search).get("step") ?? 0)
  const { pass, n, shape, id } = steps[step]
  // Says what it is doing, and lets the page show it: some steps are slow.
  const phases = []
  const phase = async (text) => {
    phases.push([text, Math.round(performance.now())])
    status.textContent = `${step + 1} of ${steps.length}: ${id}, ${n} meshes, ${shape}: ${text}`
    await wait(20)
  }
  let hidden = document.hidden
  document.addEventListener("visibilitychange", () => (hidden ||= document.hidden))
  try {
    await phase("mounting")
    const { one, all } = await mount({ n, shape, id, app: document.getElementById("app") })
    for (let i = 0; i < 200 && meshes().length < n; i++) await wait(50)
    const before = meshes()
    check(before.length === n, `${before.length} of ${n} meshes mounted`)
    // Mesh i of the state, whatever order the library mounted in.
    const byPlace = new Map(before.map((mesh) => [`${mesh.position.x},${mesh.position.y}`, mesh]))
    const target = start(n).map(({ x, y }) => byPlace.get(`${x},${y}`))
    check(target.every(Boolean), "a mesh is not where its state puts it")
    check(
      before.every((mesh) => mesh.geometry.type === "BoxGeometry" && mesh.material.color),
      "a mesh has no box or material",
    )

    // What an update changes: the mesh's own uniform, or its x.
    const read =
      shape === "uniform" ? (mesh) => mesh.material.colorNode.value : (mesh) => mesh.position.x
    if (shape === "uniform") {
      const nodes = new Set(before.map((mesh) => mesh.material.colorNode))
      check(nodes.size === n, "meshes share a uniform")
    }

    let value = 1000
    let index = 0
    const nextIndex = () => (index = (index + 7919) % n)
    const updateOne = () => one(nextIndex(), ++value)
    const updateAll = () => all(++value)
    // Every kind of update must land, on the same objects, and nowhere else.
    const verify = async () => {
      for (let i = 0; i < 20; i++) {
        const old = target.map(read)
        await updateOne()
        check(read(target[index]) === value, `one: mesh ${index} did not get ${value}`)
        check(
          target.every((mesh, j) => j === index || read(mesh) === old[j]),
          "one: another mesh changed",
        )
        await updateAll()
        check(
          target.every((mesh) => read(mesh) === value),
          `all: not every mesh got ${value}`,
        )
      }
      const after = new Set(meshes())
      check(after.size === n && target.every((mesh) => after.has(mesh)), "meshes were recreated")
    }

    const measure = async (update) => {
      for (const until = performance.now() + WARMUP_MS; performance.now() < until;) await update()
      let updates = 1
      for (;;) {
        const begin = performance.now()
        for (let i = 0; i < updates; i++) await update()
        if (performance.now() - begin >= SAMPLE_MS) break
        updates *= 2
      }
      const samples = []
      for (let i = 0; i < SAMPLES; i++) {
        // A macrotask between samples: the library's own frame request runs here, off the clock.
        await wait(0)
        const begin = performance.now()
        for (let j = 0; j < updates; j++) await update()
        samples.push(((performance.now() - begin) * 1000) / updates)
      }
      return summary(samples, updates)
    }

    await phase("checking")
    await verify()
    await phase("timing one")
    const oneCost = await measure(updateOne)
    await phase("timing all")
    const allCost = await measure(updateAll)
    await phase("checking again")
    await verify()
    await phase("done")
    const result = { one: oneCost, all: allCost, phases }
    check(!hidden, "the tab was hidden, which slows it down")
    save([...load().slice(0, step), { pass, n, shape, id, ...result }])
    go(step + 1, "../")
  } catch (error) {
    status.textContent = `Stopped at ${id}, ${n} meshes, ${shape}: ${error instanceof Error ? error.message : String(error)}`
    throw error
  }
}
