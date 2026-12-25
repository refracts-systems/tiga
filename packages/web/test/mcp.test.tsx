import { createSignal, flush } from "solid-js"
import { BoxGeometry, DataTexture, EventDispatcher, PerspectiveCamera, Scene } from "three"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFrameLoop,
  createTigaState,
  invalidateOn,
  observeRootFor,
  render,
  rootOf,
  setDevtoolsHook,
  withDevtools,
  useThree,
  withTiga,
  type TigaElement,
  type TigaState,
} from "solid-tiga"
import { connectMcp, createMcpPage, type McpPage } from "@solid-tiga/web/mcp"
import { useUniform } from "solid-tiga/tsl"

const unmounts: (() => void)[] = []
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount()
  setDevtoolsHook(undefined)
})

/** Mount scene code as <Canvas> does, with the page's hook set. */
function mountCanvas(page: McpPage, code: () => TigaElement) {
  setDevtoolsHook(page.hook)
  const scene = new Scene()
  const loop = createFrameLoop({ mode: "demand" })
  const { state } = createTigaState({
    scene,
    camera: new PerspectiveCamera(),
    loop,
    renderer: () => undefined,
    dpr: 1,
  })
  const root = rootOf(scene)
  observeRootFor(root, loop)
  unmounts.push(render(withTiga(state, withDevtools(state, code)), root))
  flush()
  return { scene, loop }
}

function Box(props: { name: string }) {
  return (
    <mesh name={props.name} position={[1, 2, 3]}>
      <boxGeometry />
      <meshBasicMaterial color="red" />
    </mesh>
  )
}

function Lava(props: { heat: number }) {
  useUniform(() => props.heat, { name: "heat" })
  useUniform(() => "red")
  return <group name="lava" />
}

const now = () => Promise.resolve()

describe("tiga-mcp page", () => {
  it("lists the scene with ids, tags and components", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => <Box name="box" />)
    const tree = await page.answer("scene_tree", {})
    expect(tree).toMatch(/^Canvas 1: \d+ objects/)
    expect(tree).toMatch(/#\d+ Scene/)
    expect(tree).toMatch(/#\d+ <mesh> "box" \(Mesh\) in <Box>/)
    expect(tree).toMatch(/#\d+ geometry: <boxGeometry> \(BoxGeometry\)/)
    const noParts = await page.answer("scene_tree", { parts: false })
    expect(noParts).not.toContain("geometry:")
  })

  it("caps the tree and says what it left out", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => (
      <>
        <Box name="a" />
        <Box name="b" />
        <Box name="c" />
      </>
    ))
    const shallow = await page.answer("scene_tree", { depth: 0 })
    expect(shallow.split("\n")).toHaveLength(3)
    expect(shallow).toContain("objects below depth 0 not shown")
    const short = await page.answer("scene_tree", { maxNodes: 2 })
    expect(short).toContain("more objects not shown")
  })

  it("finds objects and inspects one by id", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => <Box name="crate" />)
    const found = await page.answer("find_objects", { query: "CRATE" })
    const id = Number(/#(\d+)/.exec(found)?.[1])
    expect(found).toContain('<mesh> "crate"')
    const detail = JSON.parse(await page.answer("inspect_object", { id })) as {
      props: Record<string, unknown>
      values: Record<string, unknown>
    }
    expect(detail.props["position"]).toEqual([1, 2, 3])
    expect(detail.values["worldPosition"]).toEqual([1, 2, 3])
    await expect(page.answer("inspect_object", { id: 9999 })).rejects.toThrow(/Ids reset/)
    await expect(page.answer("find_objects", {})).rejects.toThrow(/Pass query/)
    expect(await page.answer("find_objects", { query: "nothing" })).toContain("Nothing matches")
  })

  it("finds objects in a scene with a texture", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => (
      <mesh>
        <meshBasicMaterial map={new DataTexture()} />
      </mesh>
    ))
    expect(await page.answer("find_objects", { query: "datatexture" })).toMatch(
      /^#\d+ map: DataTexture$/,
    )
    expect(await page.answer("find_objects", { query: "nothing" })).toContain("nothing")
  })

  it("lists uniforms with their value, and finds them", async () => {
    const page = createMcpPage({ wait: now })
    const [heat, setHeat] = createSignal(0.1)
    mountCanvas(page, () => <Lava heat={heat() * 3} />)
    const rows = async (): Promise<string[]> =>
      (await page.answer("find_objects", { query: "uniform" })).split("\n")
    // Nothing draws here, so no material uses them yet: they are under the scene.
    expect(await page.answer("scene_tree", {})).toMatch(
      /\n {2}#\d+ uniform "heat" \(float\) = 0\.3 /,
    )
    expect(await page.answer("scene_tree", { parts: false })).not.toContain("uniform")
    expect(await rows()).toEqual([
      expect.stringMatching(
        /^#\d+ uniform "heat" \(float\) = 0\.3 in <Lava>, follows \(\) => props\.heat$/,
      ),
      expect.stringMatching(
        /^#\d+ uniform \(color\) = "#ff0000" in <Lava>, follows \(\) => "red"$/,
      ),
    ])
    expect(await page.answer("find_objects", { query: "props.heat" })).toContain('"heat"')

    setHeat(0.2)
    flush()
    const [first = ""] = await rows()
    expect(first).toContain("= 0.6 in")
    const detail = JSON.parse(
      await page.answer("inspect_object", { id: Number(/#(\d+)/.exec(first)?.[1]) }),
    ) as Record<string, unknown>
    expect(detail).toMatchObject({ kind: "uniform", type: "float", name: "heat" })
    expect(detail["props"]).toEqual(detail["values"])
  })

  it("says what asked for frames, and that a resting loop asks for none", async () => {
    let tick: (() => void) | undefined
    const page = createMcpPage({
      // The frames run while the trace waits.
      wait: () => {
        tick?.()
        return Promise.resolve()
      },
    })
    const { loop } = mountCanvas(page, () => <Box name="box" />)
    tick = () => {
      loop.invalidate(1, { kind: "invalidate", source: "test" })
      loop.tick(16, () => {})
    }
    const busy = await page.answer("frame_trace", { ms: 100 })
    expect(busy).toContain('1 frames in 100 ms (frameloop="demand")')
    expect(busy).toContain("1× invalidate() for test")
    tick = undefined
    expect(await page.answer("frame_trace", { ms: 100 })).toContain("demand loop is resting")
  })

  it("counts frames drawn in always mode apart from frames nobody asked for", async () => {
    let tick: (() => void) | undefined
    const page = createMcpPage({
      wait: () => {
        tick?.()
        return Promise.resolve()
      },
    })
    const { loop } = mountCanvas(page, () => <Box name="box" />)
    // A demo canvas that starts in "always", then a scene that wants "demand".
    loop.mode = "always"
    loop.tick(0, () => {})
    tick = () => {
      loop.tick(16, () => {})
      loop.tick(32, () => {})
      loop.mode = "demand"
      loop.tick(48, () => {})
    }
    const trace = await page.answer("frame_trace", { ms: 100 })
    expect(trace).toContain('2 frames drawn because frameloop was "always"')
    expect(trace).not.toMatch(/\d+ frames nobody asked for/)
  })

  it("names the caller of invalidate({ source }) and of invalidateOn()", async () => {
    let tick: (() => void) | undefined
    const page = createMcpPage({
      wait: () => {
        tick?.()
        return Promise.resolve()
      },
    })
    const controls = new EventDispatcher<{ change: object }>()
    let three!: TigaState
    let stop!: () => void
    const { loop } = mountCanvas(page, () => {
      three = useThree()
      stop = invalidateOn(controls)
      return null
    })
    tick = () => {
      three.invalidate({ source: "orbit" })
      loop.tick(16, () => {})
      controls.dispatchEvent({ type: "change" })
      loop.tick(32, () => {})
    }
    const trace = await page.answer("frame_trace", { ms: 100 })
    expect(trace).toContain("1× invalidate() for orbit")
    expect(trace).toContain("1× invalidate() for EventDispatcher change")
    stop()
    tick = () => {
      controls.dispatchEvent({ type: "change" })
      loop.tick(48, () => {})
    }
    expect(await page.answer("frame_trace", { ms: 100 })).not.toContain("EventDispatcher change")
  })

  it("says a hidden tab runs no frames", async () => {
    const page = createMcpPage({ wait: now, visible: () => false })
    mountCanvas(page, () => <Box name="box" />)
    expect(await page.answer("frame_trace", {})).toContain("the tab is hidden")
  })

  it("reports leaks every time it is asked", async () => {
    const page = createMcpPage({ wait: now })
    // A geometry built outside Tiga and passed as a prop: Tiga never disposes it.
    const geometries = [new BoxGeometry(), new BoxGeometry()]
    const [shown, setShown] = createSignal(true)
    mountCanvas(page, () =>
      shown() ? geometries.map((geometry) => <mesh geometry={geometry} />) : null,
    )
    expect(await page.answer("leaks", {})).toContain("no leaks since the page loaded")
    setShown(false)
    flush()
    await Promise.resolve()
    // watchLeaks uses performance.now(): wait past its one-second grace.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const first = await page.answer("leaks", {})
    // Two leaks of one kind make one line with a count.
    expect(first).toContain("2 resources left the scene")
    expect(first).toContain("2× BoxGeometry, held by <mesh> geometry")
    expect(await page.answer("leaks", {})).toBe(first)
  })

  it("asks which canvas when there are two, and lists stats", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => <Box name="one" />)
    mountCanvas(page, () => <Box name="two" />)
    await expect(page.answer("scene_tree", {})).rejects.toThrow(/2 canvases \(1, 2\): pass canvas/)
    expect(await page.answer("scene_tree", { canvas: 2 })).toContain('"two"')
    await expect(page.answer("scene_tree", { canvas: 5 })).rejects.toThrow(/No canvas 5/)
    const stats = JSON.parse(await page.answer("renderer_stats", {})) as {
      canvases: { canvas: number; backend: string; frameloop: string }[]
    }
    expect(
      stats.canvases.map((canvas) => [canvas.canvas, canvas.backend, canvas.frameloop]),
    ).toEqual([
      [1, "starting", "demand"],
      [2, "starting", "demand"],
    ])
  })

  it("forgets a canvas when it unmounts", async () => {
    const page = createMcpPage({ wait: now })
    mountCanvas(page, () => <Box name="box" />)
    unmounts.pop()?.()
    await expect(page.answer("scene_tree", {})).rejects.toThrow(/No <Canvas> is mounted/)
  })

  it("answers calls over the hot channel", async () => {
    const sent: [string, unknown][] = []
    const listeners = new Map<string, (data: unknown) => void>()
    const page = connectMcp({
      send: (event, data) => sent.push([event, data]),
      on: (event, listener) => listeners.set(event, listener),
    })
    expect(sent[0]?.[0]).toBe("tiga:mcp:hello")
    mountCanvas(page, () => <Box name="box" />)
    const call = listeners.get("tiga:mcp:call") as (data: unknown) => Promise<void>
    await call({ id: 7, tool: "find_objects", args: { query: "box" } })
    await call({ id: 8, tool: "nope" })
    expect(sent.slice(1)).toEqual([
      ["tiga:mcp:reply", { id: 7, text: expect.stringContaining('<mesh> "box"') }],
      ["tiga:mcp:reply", { id: 8, error: "Unknown tool nope." }],
    ])
  })
})
