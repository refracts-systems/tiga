import { fileURLToPath } from "node:url"
import type { AddressInfo } from "node:net"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { allowedOrigin, McpRelay, mcpPath, mcpTools, tiga, type McpClient } from "@solid-tiga/vite"
import { createServer } from "vite"
import { afterEach, describe, expect, test, vi } from "vitest"

const fixture = fileURLToPath(new URL("./fixture", import.meta.url))

/** A fake server.hot: tests emit what pages send. */
function fakeHot() {
  const listeners = new Map<string, (data: never, client: McpClient) => void>()
  return {
    on: (event: string, listener: (data: never, client: McpClient) => void) =>
      listeners.set(event, listener),
    emit: (event: string, data: unknown, client: McpClient) =>
      listeners.get(event)?.(data as never, client),
  }
}

/** A page that answers every call after `answer` runs. */
function fakePage(hot: ReturnType<typeof fakeHot>, answer?: (tool: string) => string) {
  const calls: { id: number; tool: string; args: Record<string, unknown> }[] = []
  const client: McpClient = {
    send(event, payload) {
      if (event !== "tiga:mcp:call") return
      const call = payload as (typeof calls)[number]
      calls.push(call)
      if (answer)
        queueMicrotask(() =>
          hot.emit("tiga:mcp:reply", { id: call.id, text: answer(call.tool) }, client),
        )
    },
  }
  return { client, calls }
}

afterEach(() => {
  vi.useRealTimers()
})

describe("allowedOrigin", () => {
  test("lets agents (no Origin) and pages on this machine in, and keeps other sites out", () => {
    expect(allowedOrigin(undefined)).toBe(true)
    expect(allowedOrigin("http://localhost:5173")).toBe(true)
    expect(allowedOrigin("http://127.0.0.1:5173")).toBe(true)
    expect(allowedOrigin("http://[::1]:5173")).toBe(true)
    expect(allowedOrigin("http://app.localhost")).toBe(true)
    expect(allowedOrigin("https://evil.example")).toBe(false)
    expect(allowedOrigin("http://localhost.evil.example")).toBe(false)
    expect(allowedOrigin("not a url")).toBe(false)
  })
})

describe("McpRelay", () => {
  test("fails a call as soon as its page goes away", async () => {
    const hot = fakeHot()
    const relay = new McpRelay(hot)
    const page = fakePage(hot)
    hot.emit("tiga:mcp:hello", { url: "http://localhost:5173/" }, page.client)
    const call = relay.call("leaks", {})
    hot.emit("vite:client:disconnect", undefined, page.client)
    await expect(call).rejects.toThrow(/closed or reloaded/)
  })

  test("says no page is open", async () => {
    const relay = new McpRelay(fakeHot())
    await expect(relay.call("scene_tree", {})).rejects.toThrow(/No page of this app is open/)
    expect(await relay.call("list_pages", {})).toContain("No page is open")
  })

  test("sends a call to the open page and returns its answer", async () => {
    const hot = fakeHot()
    const relay = new McpRelay(hot)
    const page = fakePage(hot, (tool) => `answer to ${tool}`)
    hot.emit("tiga:mcp:hello", { url: "http://localhost:5173/", title: "Demo" }, page.client)
    expect(await relay.call("scene_tree", { depth: 2 })).toBe("answer to scene_tree")
    expect(page.calls[0]).toMatchObject({ tool: "scene_tree", args: { depth: 2 } })
    expect(await relay.call("list_pages", {})).toBe('page 1: "Demo" http://localhost:5173/')
    await expect(relay.call("nope", {})).rejects.toThrow(/Unknown tool/)
  })

  test("asks which page when two are open, and forgets a silent one", async () => {
    let now = 0
    const hot = fakeHot()
    const relay = new McpRelay(hot, () => now)
    const one = fakePage(hot, () => "one")
    const two = fakePage(hot, () => "two")
    hot.emit("tiga:mcp:hello", { url: "/a" }, one.client)
    hot.emit("tiga:mcp:hello", { url: "/b", hidden: true }, two.client)
    await expect(relay.call("leaks", {})).rejects.toThrow(/2 pages are open; pass page/)
    expect(await relay.call("leaks", { page: 2 })).toBe("two")
    // The page arg stays on the server.
    expect(two.calls[0]?.args).toEqual({})
    await expect(relay.call("leaks", { page: 9 })).rejects.toThrow(/No page 9/)
    now = 100_000
    hot.emit("tiga:mcp:hello", { url: "/b" }, two.client)
    now = 200_000
    expect(await relay.call("leaks", {})).toBe("two")
  })

  test("forgets a page whose socket closed, so a reload needs no page arg", async () => {
    const hot = fakeHot()
    const relay = new McpRelay(hot)
    const before = fakePage(hot, () => "before")
    const after = fakePage(hot, () => "after")
    hot.emit("tiga:mcp:hello", { url: "/" }, before.client)
    hot.emit("vite:client:disconnect", undefined, before.client)
    hot.emit("tiga:mcp:hello", { url: "/" }, after.client)
    expect(await relay.call("scene_tree", {})).toBe("after")
  })

  test("passes a page's error on, and gives up on a page that never answers", async () => {
    vi.useFakeTimers()
    const hot = fakeHot()
    const relay = new McpRelay(hot)
    const silent = fakePage(hot)
    hot.emit("tiga:mcp:hello", { url: "/" }, silent.client)
    const waiting = relay.call("frame_trace", { ms: 2000 })
    // Caught now, so the rejection is never unhandled while the timers run.
    const outcome = waiting.then(
      () => "answered",
      (error: Error) => error.message,
    )
    await vi.advanceTimersByTimeAsync(6999)
    hot.emit("tiga:mcp:reply", { id: 99, text: "for nobody" }, silent.client)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toMatch(/did not answer in time/)

    const erring = relay.call("leaks", {})
    hot.emit(
      "tiga:mcp:reply",
      { id: silent.calls[1]?.id, error: "No <Canvas> is mounted" },
      silent.client,
    )
    await expect(erring).rejects.toThrow("No <Canvas> is mounted")
  })

  test("answers JSON-RPC: initialize, tools, errors as results, notifications", async () => {
    const relay = new McpRelay(fakeHot())
    const init = (await relay.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    })) as { result: { protocolVersion: string; capabilities: object } }
    expect(init.result.protocolVersion).toBe("2025-03-26")
    expect(init.result.capabilities).toEqual({ tools: {} })
    expect(
      await relay.handle({ jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeUndefined()
    const call = (await relay.handle({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "scene_tree", arguments: {} },
    })) as { result: { isError: boolean } }
    expect(call.result.isError).toBe(true)
    const unknown = (await relay.handle({ jsonrpc: "2.0", id: 3, method: "resources/list" })) as {
      error: { code: number }
    }
    expect(unknown.error.code).toBe(-32_601)
  })
})

describe("tiga({ mcp: true })", () => {
  test("serves MCP on the dev server, relayed to a page over the HMR socket", async () => {
    const server = await createServer({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga({ mcp: true })],
      server: { port: 0, host: "127.0.0.1" },
    })
    await server.listen()
    const { port } = server.httpServer!.address() as AddressInfo
    const base = `http://127.0.0.1:${port}`
    // A page: Vite's HMR socket, answering tiga:mcp:call as connectMcp() does.
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/?token=${server.config.webSocketToken}`,
      "vite-hmr",
    )
    const client = new Client({ name: "test", version: "1.0.0" })
    try {
      await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve)
        socket.addEventListener("error", reject)
      })
      const send = (event: string, data: unknown) =>
        socket.send(JSON.stringify({ type: "custom", event, data }))
      socket.addEventListener("message", (message) => {
        const payload = JSON.parse(String(message.data)) as {
          type: string
          event?: string
          data?: { id: number; tool: string }
        }
        if (payload.type === "custom" && payload.event === "tiga:mcp:call" && payload.data)
          send("tiga:mcp:reply", {
            id: payload.data.id,
            text: `#1 Scene (from ${payload.data.tool})`,
          })
      })
      send("tiga:mcp:hello", { url: `${base}/`, title: "Fixture" })
      // The hello crosses the socket before the first call.
      await vi.waitFor(async () => {
        const pages = (await (
          await fetch(`${base}${mcpPath}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "list_pages", arguments: {} },
            }),
          })
        ).json()) as { result: { content: { text: string }[] } }
        expect(pages.result.content[0]?.text).toContain("Fixture")
      })

      await client.connect(new StreamableHTTPClientTransport(new URL(`${base}${mcpPath}`)))
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toEqual(mcpTools.map((tool) => tool.name))
      const result = (await client.callTool({ name: "scene_tree", arguments: {} })) as {
        content: { text: string }[]
      }
      expect(result.content[0]?.text).toBe("#1 Scene (from scene_tree)")

      // JSON that is not a request gets an error, and the server lives on.
      for (const body of ["null", "1", "[null]", "[]"]) {
        const bad = await fetch(`${base}${mcpPath}`, { method: "POST", body })
        expect(JSON.stringify(await bad.json())).toContain("-32600")
      }

      // Another site in the browser can't reach it.
      const blocked = await fetch(`${base}${mcpPath}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })
      expect(blocked.status).toBe(403)

      // The page module loads before the app's own.
      const html = await server.transformIndexHtml(
        "/index.html",
        "<html><head></head><body></body></html>",
      )
      expect(html).toMatch(
        /<head>\s*<script type="module" src="\/@id\/__x00__virtual:solid-tiga\/mcp">/,
      )
    } finally {
      await client.close()
      socket.close()
      await server.close()
    }
  })
})
