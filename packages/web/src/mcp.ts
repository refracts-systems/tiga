// The page side of tiga-mcp: what a coding agent asks the dev server, the
// dev server asks this page, over Vite's HMR channel.
//
// tiga({ mcp: true }) from @solid-tiga/vite loads this before the app and
// calls connectMcp(import.meta.hot). It sets the devtools hook, so every
// <Canvas> mounts an inspector around its scene and starts a leak watcher,
// and it answers each tool call with text an agent can read.

import {
  createInspector,
  describeReason,
  setDevtoolsHook,
  watchLeaks,
  type DevtoolsHook,
  type FrameRecord,
  type InspectorNode,
  type InspectorValue,
  type LeakEntry,
  type TigaState,
} from "solid-tiga"

/** The part of Vite's `import.meta.hot` the page uses. */
export interface McpChannel {
  send(event: string, data?: unknown): void
  on(event: string, listener: (data: unknown) => void): void
}

export interface McpPage {
  /** Set it with setDevtoolsHook() before the first canvas mounts. */
  readonly hook: DevtoolsHook
  /** Answer one tool call. Throws with a message for the agent when it can't. */
  answer(tool: string, args: Record<string, unknown>): Promise<string>
}

export interface McpPageOptions {
  /** False while the tab is hidden: the browser runs no frames then. */
  visible?: () => boolean
  /** Wait `ms` milliseconds. Default setTimeout. */
  wait?: (ms: number) => Promise<void>
}

interface Mounted {
  id: number
  state: TigaState
  leaks: ReturnType<typeof watchLeaks>
  /**
   * Every leak reported so far, as one line per kind with a count: check()
   * reports each leak once, an agent may ask twice, and a geometry built on
   * every render leaks the same way many times.
   */
  leaked: Map<string, number>
}

const defaultDepth = 8
const defaultMaxNodes = 300
const maxFound = 100
const maxTraceMs = 10_000
const maxLeakLines = 30

/** One line for a leak, the same for every leak of its kind. */
function describeLeak(leak: LeakEntry): string {
  const notes = [
    leak.primitive ? "inside a <primitive>, so yours to dispose" : "",
    leak.collected ? "garbage-collected without dispose()" : "",
  ].filter(Boolean)
  return `${leak.type}, held by ${leak.heldBy}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`
}

const numberArg = (args: Record<string, unknown>, name: string): number | undefined => {
  const value = args[name]
  if (value === undefined || value === null) return undefined
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${name} must be a number, not ${String(value)}`)
  return number
}

/** A value on one line, its numbers without the tail of a float. */
const show = (value: InspectorValue | undefined): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "number" ? Number(part.toPrecision(6)) : part,
  )

/**
 * One tree row: `#12 <mesh> "box" (Mesh) in <Box> at src/box.jsx:4:5`, or for
 * a uniform `#15 uniform "heat" (float) = 0.4 in <Lava>, follows () => props.heat`.
 */
function describeNode(node: InspectorNode, value?: InspectorValue): string {
  let text = `#${node.id} `
  if (node.kind === "uniform") {
    text += "uniform"
    if (node.name) text += ` "${node.name}"`
    text += ` (${node.type}) = ${show(value)}`
    if (node.uniform?.component) text += ` in ${node.uniform.component}`
    if (node.uniform?.follows) text += `, follows ${node.uniform.follows}`
    return text
  }
  if (node.attach) text += `${node.attach}: `
  text += node.element ? `<${node.element.tag}>` : node.type
  if (node.name) text += ` "${node.name}"`
  if (node.element) text += ` (${node.type})`
  if (node.visible === false) text += " hidden"
  if (node.element?.component) text += ` in ${node.element.component}`
  if (node.element?.source) text += ` at ${node.element.source}`
  return text
}

function countNodes(node: InspectorNode): number {
  let count = 1
  for (const child of node.children) count += countNodes(child)
  return count
}

const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** The tool calls a page answers. */
export function createMcpPage(options: McpPageOptions = {}): McpPage {
  const visible = options.visible ?? (() => true)
  const wait = options.wait ?? defaultWait
  // One inspector for the page, so ids are unique across its canvases.
  const inspector = createInspector()
  const mounted = new Map<number, Mounted>()
  let nextId = 1

  const hook: DevtoolsHook = {
    plugins: [inspector.plugin],
    canvas(state) {
      const id = nextId++
      const leaks = watchLeaks({
        scene: state.scene,
        memory: () => state.renderer?.info.memory ?? { geometries: 0, textures: 0 },
      })
      mounted.set(id, { id, state, leaks, leaked: new Map() })
      return () => {
        leaks.stop()
        mounted.delete(id)
      }
    },
  }

  /** A tree row for a node of `canvas`. A uniform's shows its value, which the tree doesn't hold. */
  const row = (node: InspectorNode, canvas: Mounted): string =>
    describeNode(
      node,
      node.kind === "uniform"
        ? inspector.inspect(node.id, canvas.state.scene)?.values["value"]
        : undefined,
    )

  const ids = (): string => [...mounted.keys()].join(", ")

  /** The canvas a call means: the one given, or the only one. */
  function pick(args: Record<string, unknown>): Mounted {
    const wanted = numberArg(args, "canvas")
    if (mounted.size === 0) throw new Error("No <Canvas> is mounted on this page.")
    if (wanted !== undefined) {
      const found = mounted.get(wanted)
      if (!found) throw new Error(`No canvas ${wanted}. This page has canvas ${ids()}.`)
      return found
    }
    if (mounted.size > 1)
      throw new Error(`This page has ${mounted.size} canvases (${ids()}): pass canvas.`)
    return mounted.values().next().value as Mounted
  }

  /** The canvases a call covers: the one given, or all of them. */
  function chosen(args: Record<string, unknown>): Mounted[] {
    if (args["canvas"] !== undefined) return [pick(args)]
    if (mounted.size === 0) throw new Error("No <Canvas> is mounted on this page.")
    return [...mounted.values()]
  }

  function sceneTree(args: Record<string, unknown>): string {
    const canvas = pick(args)
    const tree = inspector.tree(canvas.state.scene)
    if (!tree) return "The scene is empty."
    const depth = numberArg(args, "depth") ?? defaultDepth
    const maxNodes = numberArg(args, "maxNodes") ?? defaultMaxNodes
    const parts = args["parts"] !== false
    const lines: string[] = []
    let shown = 0
    let deeper = 0
    const total = countNodes(tree)
    const walk = (node: InspectorNode, level: number): void => {
      if (shown >= maxNodes) return
      lines.push(`${"  ".repeat(level)}${row(node, canvas)}`)
      shown++
      for (const child of node.children) {
        if (!parts && child.kind !== "object") continue
        if (level + 1 > depth) {
          deeper += countNodes(child)
          continue
        }
        walk(child, level + 1)
      }
    }
    walk(tree, 0)
    const notes: string[] = []
    if (deeper > 0) notes.push(`${deeper} objects below depth ${depth} not shown (raise depth)`)
    const cut = total - shown - deeper
    if (shown >= maxNodes && cut > 0)
      notes.push(`${cut} more objects not shown (raise maxNodes, or use find_objects)`)
    const head = `Canvas ${canvas.id}: ${total} objects. <tag> marks what a Tiga element built; a bare three class was built by three or your code.`
    return [head, ...lines, ...notes.map((note) => `… ${note}`)].join("\n")
  }

  function findObjects(args: Record<string, unknown>): string {
    const query = String(args["query"] ?? "")
      .trim()
      .toLowerCase()
    if (!query) throw new Error("Pass query: part of a name, three class, tag, component or file.")
    const found: string[] = []
    let more = 0
    for (const canvas of chosen(args)) {
      const tree = inspector.tree(canvas.state.scene)
      const visit = (node: InspectorNode): void => {
        const haystack = [
          node.name,
          node.type,
          node.element?.tag,
          node.element?.component,
          node.element?.source,
          node.uniform && "uniform",
          node.uniform?.component,
          node.uniform?.follows,
        ]
        if (haystack.some((text) => text?.toLowerCase().includes(query))) {
          if (found.length < maxFound)
            found.push(`${mounted.size > 1 ? `canvas ${canvas.id} ` : ""}${row(node, canvas)}`)
          else more++
        }
        for (const child of node.children) visit(child)
      }
      if (tree) visit(tree)
    }
    if (found.length === 0) return `Nothing matches "${query}".`
    if (more > 0) found.push(`… ${more} more`)
    return found.join("\n")
  }

  function inspectObject(args: Record<string, unknown>): string {
    const id = numberArg(args, "id")
    if (id === undefined) throw new Error("Pass id, from scene_tree or find_objects.")
    for (const canvas of chosen(args)) {
      const detail = inspector.inspect(id, canvas.state.scene)
      if (detail) return JSON.stringify(detail, undefined, 2)
    }
    throw new Error(`No object #${id}. Ids reset when the page reloads: call scene_tree again.`)
  }

  async function frameTrace(args: Record<string, unknown>): Promise<string> {
    const canvas = pick(args)
    const ms = Math.min(Math.max(numberArg(args, "ms") ?? 1000, 50), maxTraceMs)
    const records: FrameRecord[] = []
    const stop = canvas.state.loop.trace((record) => records.push(record))
    try {
      await wait(ms)
    } finally {
      stop()
    }
    const mode = canvas.state.loop.mode
    if (records.length === 0) {
      if (!visible())
        return `No frames in ${ms} ms: the tab is hidden, and the browser runs no frames there. Show the tab and call again.`
      return mode === "demand"
        ? `No frames in ${ms} ms: the demand loop is resting, as it should when nothing changes.`
        : `No frames in ${ms} ms (frameloop="${mode}").`
    }
    const counts = new Map<string, number>()
    let quiet = 0
    let always = 0
    for (const record of records) {
      if (record.requests.length === 0) {
        if (record.mode === "always") always++
        else quiet++
      }
      for (const request of record.requests) {
        const key = `${describeReason(request.reason)}${request.inFrame ? " (asked during a frame)" : ""}`
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    const lines = [
      `${records.length} frames in ${ms} ms (frameloop="${mode}"). What asked for them:`,
    ]
    for (const [reason, count] of [...counts].toSorted((a, b) => b[1] - a[1]))
      lines.push(`  ${count}× ${reason}`)
    if (always > 0) lines.push(`  ${always} frames drawn because frameloop was "always"`)
    if (quiet > 0) lines.push(`  ${quiet} frames nobody asked for`)
    if (!visible()) lines.push("The tab is hidden now, so frames may have stopped part way.")
    return lines.join("\n")
  }

  function checkLeaks(args: Record<string, unknown>): string {
    const lines: string[] = []
    for (const canvas of chosen(args)) {
      const report = canvas.leaks.check()
      for (const leak of report.leaks) {
        const line = describeLeak(leak)
        canvas.leaked.set(line, (canvas.leaked.get(line) ?? 0) + 1)
      }
      const name = mounted.size > 1 ? `Canvas ${canvas.id}: ` : ""
      if (canvas.leaked.size === 0) {
        lines.push(
          `${name}no leaks since the page loaded. ${report.reachable} resources in the scene.`,
        )
      } else {
        const kinds = [...canvas.leaked].toSorted((a, b) => b[1] - a[1])
        const total = kinds.reduce((sum, [, count]) => sum + count, 0)
        lines.push(`${name}${total} resources left the scene without dispose():`)
        for (const [line, count] of kinds.slice(0, maxLeakLines))
          lines.push(`  ${count > 1 ? `${count}× ` : ""}${line}`)
        if (kinds.length > maxLeakLines) lines.push(`  … ${kinds.length - maxLeakLines} more kinds`)
      }
      if (report.memory)
        lines.push(
          `  GPU now: ${report.memory.now.geometries} geometries, ${report.memory.now.textures} textures (at load: ${report.memory.start.geometries}, ${report.memory.start.textures})`,
        )
    }
    return lines.join("\n")
  }

  function rendererStats(args: Record<string, unknown>): string {
    const stats = chosen(args).map(({ id, state }) => {
      const info = state.renderer?.info
      const size = state.size()
      return {
        canvas: id,
        backend: state.backend ?? "starting",
        frameloop: state.loop.mode,
        frame: state.loop.state.frame,
        size: { width: size.width, height: size.height },
        camera: state.camera.type,
        memory: info ? { ...info.memory } : undefined,
        render: info
          ? {
              drawCalls: info.render.drawCalls,
              triangles: info.render.triangles,
              points: info.render.points,
              lines: info.render.lines,
            }
          : undefined,
      }
    })
    return JSON.stringify({ hidden: !visible(), canvases: stats }, undefined, 2)
  }

  return {
    hook,
    async answer(tool, args) {
      switch (tool) {
        case "scene_tree":
          return sceneTree(args)
        case "find_objects":
          return findObjects(args)
        case "inspect_object":
          return inspectObject(args)
        case "frame_trace":
          return await frameTrace(args)
        case "leaks":
          return checkLeaks(args)
        case "renderer_stats":
          return rendererStats(args)
        default:
          throw new Error(`Unknown tool ${tool}.`)
      }
    },
  }
}

/** What the dev server sends: one tool call. */
interface McpCall {
  id: number
  tool: string
  args?: Record<string, unknown>
}

/** How often a page says it is still open. The server forgets one silent for three times this. */
export const mcpHeartbeatMs = 5000

/**
 * Answer tiga-mcp calls on this page. `tiga({ mcp: true })` calls it
 * before the app's own code; call it yourself only without that option.
 */
export function connectMcp(hot: McpChannel): McpPage {
  const doc = (globalThis as { document?: Document }).document
  const visible = (): boolean => doc?.visibilityState !== "hidden"
  const page = createMcpPage({ visible })
  setDevtoolsHook(page.hook)
  const hello = (): void => {
    hot.send("tiga:mcp:hello", {
      url: globalThis.location?.href ?? "",
      title: doc?.title ?? "",
      hidden: !visible(),
    })
  }
  // This module runs before Vite's client connects, and a send that early is
  // dropped: say hello again once the socket is up, and after each reconnect.
  hot.on("vite:ws:connect", hello)
  hello()
  setInterval(hello, mcpHeartbeatMs)
  doc?.addEventListener("visibilitychange", hello)
  hot.on("tiga:mcp:call", (async (call: McpCall) => {
    try {
      const text = await page.answer(call.tool, call.args ?? {})
      hot.send("tiga:mcp:reply", { id: call.id, text })
    } catch (error) {
      hot.send("tiga:mcp:reply", {
        id: call.id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }) as (data: unknown) => void)
  return page
}
