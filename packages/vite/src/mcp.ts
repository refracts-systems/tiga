// tiga-mcp: an MCP server inside the dev server, so a coding agent can read
// the scene the browser is drawing.
//
// The data lives in the page, so the server is a relay: the agent posts a
// tool call to /__tiga/mcp, the server sends it to an open page over Vite's
// HMR channel, and the page (connectMcp from @solid-tiga/web/mcp) answers.
// It speaks MCP's Streamable HTTP transport with plain JSON responses: no
// session, no stream, so it needs no dependency.

import { realpathSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { dirname, join, resolve as resolvePath, sep } from "node:path"
import type { Plugin, ViteDevServer } from "vite"

/** Where the dev server answers MCP. */
export const mcpPath = "/__tiga/mcp"

const MCP_MOUNT = "virtual:solid-tiga/mcp"
const RESOLVED_MCP_MOUNT = "\0" + MCP_MOUNT
const MCP_MOUNT_URL = "/@id/__x00__" + MCP_MOUNT

/** Protocol versions this server can speak. It answers in the client's when it knows it. */
const versions = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]
const latestVersion = "2025-06-18"

/**
 * A page is forgotten when its socket closes (a reload, a closed tab). This
 * is the fallback for a socket that never said so. Long, because Chrome
 * stretches a hidden tab's 5 s heartbeat to a minute.
 */
const pageTimeoutMs = 180_000
/** How long a page may take to answer, on top of a frame trace's own time. */
const replyTimeoutMs = 5000

interface Tool {
  name: string
  description: string
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] }
}

const pageArg = {
  page: {
    type: "number",
    description: "Which open tab, from list_pages. Needed only when more than one is open.",
  },
}
const canvasArg = {
  canvas: {
    type: "number",
    description: "Which <Canvas> on the page. Needed only when the page has more than one.",
  },
}

/** The tools, as tools/list gives them. All read only. */
export const mcpTools: readonly Tool[] = [
  {
    name: "list_pages",
    description:
      "The browser tabs open on this dev server that answer tiga-mcp: url, title, and whether hidden.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "scene_tree",
    description:
      'The three.js scene as an indented tree. Each line is `#id <tag> "name" (ThreeClass) in <Component> at file:line:column`; a bare class name is an object no Tiga element built. Geometry, materials and textures hang under their mesh. A uniform from useUniform() hangs under each material that uses it, as `#id uniform "name" (type) = value in <Component>, follows <the code its value comes from>`, or under the scene when no drawn material uses it (compute, a hidden mesh). Pass an id to inspect_object.',
    inputSchema: {
      type: "object",
      properties: {
        ...pageArg,
        ...canvasArg,
        depth: { type: "number", description: "Deepest level shown. Default 8." },
        maxNodes: { type: "number", description: "Most lines shown. Default 300." },
        parts: {
          type: "boolean",
          description: "List geometry, materials, textures and uniforms. Default true.",
        },
      },
    },
  },
  {
    name: "find_objects",
    description:
      'Objects whose name, three class, JSX tag, component or source file contains the query, one line each, as in scene_tree. "uniform" lists every uniform.',
    inputSchema: {
      type: "object",
      properties: {
        ...pageArg,
        ...canvasArg,
        query: { type: "string", description: "Text to look for, case ignored." },
      },
      required: ["query"],
    },
  },
  {
    name: "inspect_object",
    description:
      "One object as JSON: its props as written in JSX, and the values three holds now (transform, world position, material colour, geometry counts). Three objects in props are { ref: id }. For a uniform, props.value is what its signal gave last and values.value is what the shader gets.",
    inputSchema: {
      type: "object",
      properties: {
        ...pageArg,
        ...canvasArg,
        id: { type: "number", description: "The id from scene_tree or find_objects." },
      },
      required: ["id"],
    },
  },
  {
    name: "frame_trace",
    description:
      'Watch the frame loop for a while and say what asked for each frame: a prop Tiga set (`<mesh> position`), an element added or removed, invalidate() and its source, or the useFrame that kept the loop awake. Use it when a frameloop="demand" scene never rests.',
    inputSchema: {
      type: "object",
      properties: {
        ...pageArg,
        ...canvasArg,
        ms: { type: "number", description: "How long to watch, 50 to 10000. Default 1000." },
      },
    },
  },
  {
    name: "leaks",
    description:
      "Geometries, materials and textures that left the scene without dispose() since the page loaded, with the element and component that held them, and the renderer's GPU counts.",
    inputSchema: { type: "object", properties: { ...pageArg, ...canvasArg } },
  },
  {
    name: "renderer_stats",
    description:
      "Per canvas: WebGPU or WebGL 2 backend, frameloop, frame number, size, camera, and renderer.info (draw calls, triangles, geometries and textures on the GPU).",
    inputSchema: { type: "object", properties: { ...pageArg, ...canvasArg } },
  },
]

interface Page {
  id: number
  client: McpClient
  url: string
  title: string
  hidden: boolean
  seen: number
}

interface Pending {
  client: McpClient
  resolve(text: string): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

interface JsonRpcMessage {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

/** One page on the HMR channel: Vite's client, as far as the relay uses it. */
export interface McpClient {
  send(event: string, payload?: unknown): void
}

/** The part of Vite's server.hot the relay uses. */
export interface McpHot {
  on(event: string, listener: (data: never, client: McpClient) => void): void
}

/** Relays tool calls to pages. Exported for tests; tiga({ mcp: true }) makes one. */
export class McpRelay {
  readonly pages: Map<McpClient, Page> = new Map()
  private readonly pending = new Map<number, Pending>()
  private nextPage = 1
  private nextCall = 1

  constructor(
    hot: McpHot,
    private readonly now: () => number = Date.now,
  ) {
    hot.on("tiga:mcp:hello", (data: { url?: string; title?: string; hidden?: boolean }, client) => {
      const page = this.pages.get(client)
      const seen = this.now()
      if (page)
        Object.assign(page, {
          url: data.url ?? page.url,
          title: data.title ?? page.title,
          hidden: Boolean(data.hidden),
          seen,
        })
      else
        this.pages.set(client, {
          id: this.nextPage++,
          client,
          url: data.url ?? "",
          title: data.title ?? "",
          hidden: Boolean(data.hidden),
          seen,
        })
    })
    hot.on("vite:client:disconnect", (_data: never, client) => {
      const page = this.pages.get(client)
      this.pages.delete(client)
      for (const [id, call] of this.pending) {
        if (call.client !== client) continue
        this.pending.delete(id)
        clearTimeout(call.timer)
        const name = page ? this.describe(page) : "The page"
        call.reject(new Error(`${name} closed or reloaded before it answered. Call again.`))
      }
    })
    hot.on("tiga:mcp:reply", (data: { id: number; text?: string; error?: string }, client) => {
      const page = this.pages.get(client)
      if (page) page.seen = this.now()
      const call = this.pending.get(data.id)
      if (!call) return
      this.pending.delete(data.id)
      clearTimeout(call.timer)
      if (data.error !== undefined) call.reject(new Error(data.error))
      else call.resolve(data.text ?? "")
    })
  }

  /** Open pages, oldest first, after dropping the ones that went quiet. */
  open(): Page[] {
    const now = this.now()
    for (const [client, page] of this.pages)
      if (now - page.seen > pageTimeoutMs) this.pages.delete(client)
    return [...this.pages.values()]
  }

  private describe(page: Page): string {
    return `page ${page.id}: ${page.title ? `"${page.title}" ` : ""}${page.url}${page.hidden ? " (hidden tab)" : ""}`
  }

  /** Run one tool and return its text. Throws with a message for the agent. */
  async call(tool: string, args: Record<string, unknown>): Promise<string> {
    const pages = this.open()
    if (tool === "list_pages") {
      if (pages.length === 0) return "No page is open. Open the app in a browser."
      return pages.map((page) => this.describe(page)).join("\n")
    }
    if (!mcpTools.some((known) => known.name === tool)) throw new Error(`Unknown tool ${tool}.`)
    const { page: wanted, ...rest } = args
    let page: Page | undefined
    if (wanted !== undefined) {
      page = pages.find((open) => open.id === Number(wanted))
      if (!page)
        throw new Error(
          `No page ${String(wanted)}. Open: ${pages.map((open) => open.id).join(", ") || "none"}.`,
        )
    } else if (pages.length === 1) page = pages[0]
    else if (pages.length === 0)
      throw new Error("No page of this app is open. Open it in a browser, then call again.")
    else
      throw new Error(
        `${pages.length} pages are open; pass page:\n${pages.map((open) => this.describe(open)).join("\n")}`,
      )
    const target = page as Page
    const id = this.nextCall++
    const ms = tool === "frame_trace" ? Math.min(Number(rest["ms"] ?? 1000) || 1000, 10_000) : 0
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${this.describe(target)} did not answer in time. Is it still open?`))
      }, replyTimeoutMs + ms)
      this.pending.set(id, { client: target.client, resolve, reject, timer })
      target.client.send("tiga:mcp:call", { id, tool, args: rest })
    })
  }

  /** Answer one JSON-RPC request; undefined for a notification. */
  async handle(message: JsonRpcMessage): Promise<object | undefined> {
    if (typeof message !== "object" || message === null) return invalidRequest
    if (message.id === undefined || message.id === null) return undefined
    const id = message.id
    const ok = (result: object) => ({ jsonrpc: "2.0", id, result })
    switch (message.method) {
      case "initialize": {
        const asked = message.params?.["protocolVersion"]
        return ok({
          protocolVersion:
            typeof asked === "string" && versions.includes(asked) ? asked : latestVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "tiga", version: "0.3.0-beta.1" },
          instructions:
            "Reads the three.js scene of a Tiga (Solid + three.js) app open in the browser. Start with scene_tree or find_objects, then inspect_object. Ids reset when the page reloads.",
        })
      }
      case "ping":
        return ok({})
      case "tools/list":
        return ok({ tools: mcpTools })
      case "tools/call": {
        const name = String(message.params?.["name"] ?? "")
        const args = (message.params?.["arguments"] ?? {}) as Record<string, unknown>
        try {
          return ok({ content: [{ type: "text", text: await this.call(name, args) }] })
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error)
          return ok({ content: [{ type: "text", text }], isError: true })
        }
      }
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32_601, message: `Method not found: ${String(message.method)}` },
        }
    }
  }
}

/** The answer to JSON that is no JSON-RPC request, such as `null`. */
const invalidRequest = {
  jsonrpc: "2.0",
  id: null,
  error: { code: -32_600, message: "Invalid Request" },
}

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

/**
 * A browser on another site can post to localhost, and DNS rebinding can
 * give that site a localhost address. Agents send no Origin; a page that
 * does must be served from this machine.
 */
export function allowedOrigin(origin: string | undefined): boolean {
  if (origin === undefined || origin === "") return true
  try {
    const { hostname } = new URL(origin)
    return localHosts.has(hostname) || hostname.endsWith(".localhost")
  } catch {
    return false
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString("utf8")
}

function send(response: ServerResponse, status: number, body?: unknown): void {
  response.statusCode = status
  if (body === undefined) {
    response.end()
    return
  }
  response.setHeader("Content-Type", "application/json")
  response.end(JSON.stringify(body))
}

/** The HTTP side of the relay: one POST per JSON-RPC message or batch. */
export async function serveMcp(
  relay: McpRelay,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (!allowedOrigin(request.headers.origin)) {
    send(response, 403, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32_000, message: "Origin not allowed" },
    })
    return
  }
  if (request.method !== "POST") {
    // No server-sent stream: the client then only posts.
    response.setHeader("Allow", "POST")
    send(response, 405)
    return
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(await readBody(request))
  } catch {
    send(response, 400, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32_700, message: "Parse error" },
    })
    return
  }
  if (Array.isArray(parsed) && parsed.length === 0) {
    send(response, 400, invalidRequest)
    return
  }
  const batch = Array.isArray(parsed)
  const messages = (batch ? parsed : [parsed]) as JsonRpcMessage[]
  const answers = (await Promise.all(messages.map((message) => relay.handle(message)))).filter(
    (answer) => answer !== undefined,
  )
  if (answers.length === 0) send(response, 202)
  else send(response, 200, batch ? answers : answers[0])
}

/**
 * Whether the app has @solid-tiga/web from a registry. A linked one (a
 * workspace) is served from source, and bundling its /mcp entry would give the
 * page a second copy of solid-tiga.
 */
function installedWeb(root: string): boolean {
  for (let dir = root; ; dir = dirname(dir)) {
    try {
      return /[\\/]node_modules[\\/]/.test(
        realpathSync(join(dir, "node_modules", "@solid-tiga", "web")) + sep,
      )
    } catch {
      if (dirname(dir) === dir) return false
    }
  }
}

/** Dev only: the MCP route, and the page module that answers it. */
export function mcpPlugin(): Plugin {
  return {
    name: "solid-tiga:mcp",
    apply: "serve",
    // Vite scans the app's own imports, not the script added below. Found on
    // the first page load instead, it would optimize again and reload the page.
    config({ root }) {
      if (!installedWeb(resolvePath(root ?? "."))) return undefined
      return { optimizeDeps: { include: ["@solid-tiga/web/mcp"] } }
    },
    configureServer(server: ViteDevServer) {
      const relay = new McpRelay(server.hot as unknown as McpHot)
      ;(server as { tigaMcp?: McpRelay }).tigaMcp = relay
      server.middlewares.use(mcpPath, (request, response) => {
        serveMcp(relay, request, response).catch((error: unknown) => {
          // A client that hung up, say: never the dev server's end.
          server.config.logger.error(`tiga-mcp: ${String(error)}`)
          if (!response.writableEnded) send(response, 500)
        })
      })
      server.httpServer?.once("listening", () => {
        setTimeout(() => {
          const base = server.resolvedUrls?.local[0]
          if (!base) return
          // The route sits before Vite's base handling: at the root, whatever `base` is.
          const url = new URL(mcpPath, base).href
          server.config.logger.info(
            `  tiga-mcp: ${url}\n  For Claude Code: claude mcp add --transport http tiga ${url}`,
          )
        })
      })
    },
    resolveId(id) {
      return id === MCP_MOUNT ? RESOLVED_MCP_MOUNT : undefined
    },
    load(id) {
      if (id !== RESOLVED_MCP_MOUNT) return undefined
      return [
        `import { connectMcp } from "@solid-tiga/web/mcp"`,
        "if (import.meta.hot) connectMcp(import.meta.hot)",
      ].join("\n")
    },
    // Before the app's own module: a canvas reads the devtools hook when it mounts.
    transformIndexHtml() {
      return [
        { tag: "script", attrs: { type: "module", src: MCP_MOUNT_URL }, injectTo: "head-prepend" },
      ]
    },
  }
}
