// The site's Worker. Static files (the landing page, docs and demos) are served
// by Workers assets without running this code; only /api/* reaches it
// (runWorkerFirst in cloudflare.config.ts).
//
// GET /api/stats answers with each room's numbers, cached for 10 seconds.
//
// GET /api/room/<name> upgrades to a WebSocket in one of the four WorldRoom
// Durable Objects. The checks below run before a request can reach (and be
// billed to) a Durable Object: a fixed room list, the page's own origin, and a
// per-IP connection limit.
import { DurableObject } from "cloudflare:workers"
import { isRoom, ROOMS, type RoomName } from "./protocol.ts"
import { Room, type Attachment, type Conn, type RoomStats, type Store } from "./room.ts"

interface Env {
  ROOM: DurableObjectNamespace<WorldRoom>
  ASSETS: Fetcher
  /** New sockets per IP: 10 a minute. */
  CONNECT_LIMIT: RateLimit
}

const json = (status: number, body: unknown): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } })

/** A page served by this Worker, or one being developed on this machine. */
function allowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return false
  if (origin === new URL(request.url).origin) return true
  const { hostname } = new URL(origin)
  return hostname === "localhost" || hostname === "127.0.0.1"
}

/** Seconds a stats answer is reused, at the edge and inside this isolate. */
const STATS_TTL = 10

export interface SiteStats {
  at: string
  rooms: Array<{ name: RoomName } & RoomStats>
}

// The Cache API only works on a custom domain; on workers.dev and in
// `wrangler dev` this copy is what stops every request from waking four rooms.
let statsMemo: { until: number; body: string } | undefined

async function siteStats(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return json(405, { error: "GET only" })
  const now = Date.now()
  const headers = {
    "content-type": "application/json",
    "cache-control": `public, max-age=${STATS_TTL}`,
    "access-control-allow-origin": "*",
  }
  if (statsMemo && statsMemo.until > now) return new Response(statsMemo.body, { headers })
  // One cache key whatever the query string, so ?x=1 cannot skip the cache.
  const key = new Request(new URL("/api/stats", request.url).toString())
  const cache = (caches as unknown as { default: Cache }).default
  const cached = await cache.match(key)
  // A fresh Response, so the zone's browser cache TTL does not stretch the 10 s.
  if (cached) return new Response(cached.body, { headers })
  const rooms = await Promise.all(
    ROOMS.map(async (name) => ({ name, ...(await env.ROOM.getByName(name).stats(name)) })),
  )
  const body = JSON.stringify({ at: new Date(now).toISOString(), rooms } satisfies SiteStats)
  statsMemo = { until: now + STATS_TTL * 1000, body }
  const response = new Response(body, { headers })
  await cache.put(key, response.clone())
  return response
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/api/stats") return siteStats(request, env)
    const match = /^\/api\/room\/([^/]+)$/.exec(url.pathname)
    if (!match)
      return url.pathname.startsWith("/api/")
        ? json(404, { error: "not found" })
        : env.ASSETS.fetch(request)
    const name = match[1] ?? ""
    // Only the four fixed rooms exist, so no request can create a fifth Durable Object.
    if (!isRoom(name)) return json(404, { error: "no such room" })
    if (request.headers.get("upgrade") !== "websocket")
      return json(426, { error: "websocket only" })
    if (!allowedOrigin(request)) return json(403, { error: "origin not allowed" })
    const ip = request.headers.get("cf-connecting-ip") ?? "local"
    if (!(await env.CONNECT_LIMIT.limit({ key: ip })).success)
      return json(429, { error: "too many connections" })
    const forwarded = new Request(request)
    forwarded.headers.set("x-visitor", ip)
    return env.ROOM.getByName(name).fetch(forwarded)
  },
} satisfies ExportedHandler<Env>

/** One world. Sockets hibernate between messages, so an idle room bills no duration. */
export class WorldRoom extends DurableObject<Env> {
  #room: Room | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Heartbeats are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS snapshot (part INTEGER PRIMARY KEY, bytes BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS updates (seq INTEGER PRIMARY KEY AUTOINCREMENT, bytes BLOB NOT NULL);
      `)
    })
  }

  room(name?: RoomName): Room {
    if (this.#room) return this.#room
    const stored = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'name'")
      .toArray()[0]?.value
    const roomName = (name ?? stored ?? "world-1") as RoomName
    if (name && name !== stored)
      this.ctx.storage.sql.exec("INSERT OR REPLACE INTO meta VALUES ('name', ?)", name)
    this.#room = new Room(roomName, sqlStore(this.ctx.storage.sql), {
      now: () => Date.now(),
      conns: () =>
        this.ctx
          .getWebSockets()
          .filter((ws) => ws.readyState === WebSocket.OPEN)
          .map(conn),
      schedule: (at) => {
        void this.ctx.storage.getAlarm().then((current) => {
          if (current === null || current > at) return this.ctx.storage.setAlarm(at)
        })
      },
    })
    return this.#room
  }

  /** The room's numbers, without loading its doc. */
  stats(name: RoomName): RoomStats {
    return this.room(name).stats()
  }

  override async fetch(request: Request): Promise<Response> {
    const name = new URL(request.url).pathname.split("/").pop() ?? ""
    const room = this.room(isRoom(name) ? name : undefined)
    const admitted = room.admit(request.headers.get("x-visitor") ?? "local")
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    if ("refuse" in admitted) {
      // Accept only to say why, then close: the browser shows the reason.
      server.accept()
      server.close(admitted.refuse, admitted.reason)
    } else {
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment(admitted)
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  override webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): void {
    this.room().message(conn(ws), typeof message === "string" ? message : new Uint8Array(message))
  }

  override webSocketClose(ws: WebSocket): void {
    this.room().closed(conn(ws))
  }

  override webSocketError(ws: WebSocket): void {
    this.room().closed(conn(ws))
  }

  override alarm(): void {
    this.room().alarm()
  }
}

function conn(ws: WebSocket): Conn {
  return {
    send: (message) => {
      try {
        ws.send(message)
      } catch {
        // Closed between the check and the send.
      }
    },
    close: (code, reason) => ws.close(code, reason),
    get attachment() {
      return ws.deserializeAttachment() as Attachment
    },
    set attachment(value) {
      ws.serializeAttachment(value)
    },
  }
}

/** SQLite rows hold at most 2 MB, so a snapshot is split into parts. */
const PART = 1_000_000

function sqlStore(sql: SqlStorage): Store {
  return {
    load() {
      const parts = sql
        .exec<{ bytes: ArrayBuffer }>("SELECT bytes FROM snapshot ORDER BY part")
        .toArray()
      const updates = sql
        .exec<{ bytes: ArrayBuffer }>("SELECT bytes FROM updates ORDER BY seq")
        .toArray()
      const day = sql
        .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'day'")
        .toArray()[0]?.value
      let snapshot: Uint8Array | undefined
      if (parts.length > 0) {
        snapshot = new Uint8Array(parts.reduce((n, p) => n + p.bytes.byteLength, 0))
        let at = 0
        for (const part of parts) {
          snapshot.set(new Uint8Array(part.bytes), at)
          at += part.bytes.byteLength
        }
      }
      return {
        ...(snapshot ? { snapshot } : {}),
        updates: updates.map((u) => new Uint8Array(u.bytes)),
        ...(day ? { day } : {}),
      }
    },
    appendUpdate(update) {
      sql.exec("INSERT INTO updates (bytes) VALUES (?)", update)
    },
    compact(snapshot) {
      sql.exec("DELETE FROM updates")
      sql.exec("DELETE FROM snapshot")
      for (let at = 0, part = 0; at < snapshot.byteLength; at += PART, part++) {
        sql.exec("INSERT INTO snapshot VALUES (?, ?)", part, snapshot.subarray(at, at + PART))
      }
    },
    storedBytes() {
      const row = sql
        .exec<{ n: number | null }>(
          "SELECT (SELECT coalesce(sum(length(bytes)), 0) FROM snapshot) + (SELECT coalesce(sum(length(bytes)), 0) FROM updates) AS n",
        )
        .toArray()[0]
      return row?.n ?? 0
    },
    clear(day) {
      sql.exec("DELETE FROM updates")
      sql.exec("DELETE FROM snapshot")
      sql.exec("INSERT OR REPLACE INTO meta VALUES ('day', ?)", day)
    },
  }
}
