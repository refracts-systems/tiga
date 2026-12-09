// The connection to a WorldRoom. Loaded only when the visitor presses Play, so
// people who only read the landing page or the docs never download Loro's wasm.
import init, { LoroDoc, type LoroEventBatch } from "loro-crdt/web"
import wasmUrl from "loro-crdt/web/loro_wasm_bg.wasm?url"
import {
  Close,
  decodeJson,
  decodeLeave,
  decodePeerPose,
  encodeEdits,
  encodePose,
  frame,
  Kind,
  LIMITS,
  parseChunkKey,
  type BlockEdit,
  type Notice,
  type Pose,
  type RoomName,
  type Welcome,
} from "../../worker/protocol.ts"

export type Status = "connecting" | "open" | "closed"

export interface NetEvents {
  status(status: Status, reason?: string): void
  welcome(welcome: Welcome): void
  /** Blocks the room changed: chunk coordinates and their local index → id (0 is air). */
  blocks(changes: Array<{ chunk: [number, number, number]; index: number; id: number }>): void
  /** The room's world was replaced (a reset, or a resync): drop every edit and apply these. */
  replaced(all: Array<{ chunk: [number, number, number]; index: number; id: number }>): void
  pose(id: number, pose: Pose): void
  leave(id: number): void
  notice(notice: Notice): void
  /** The first update or snapshot after a (re)connect: what catching up took. */
  synced?(sync: { ms: number; bytes: number; snapshot: boolean }): void
}

export interface Traffic {
  bytesIn: number
  bytesOut: number
  messagesIn: number
  messagesOut: number
}

let loro: Promise<unknown> | undefined

/** Loro's wasm, loaded once. The benchmark's simulated editors use it without a room. */
export function loadLoro(): Promise<unknown> {
  loro ??= init({ module_or_path: wasmUrl })
  return loro
}

/** Heartbeats double as round-trip probes; the room answers them without waking. */
const PING_MS = 5_000

export class Net {
  doc: LoroDoc = new LoroDoc()
  traffic: Traffic = { bytesIn: 0, bytesOut: 0, messagesIn: 0, messagesOut: 0 }
  #ws: WebSocket | undefined
  #queue: BlockEdit[] = []
  #lastPose = 0
  #hiddenTimer: ReturnType<typeof setTimeout> | undefined
  #heartbeat: ReturnType<typeof setInterval> | undefined
  #wanted = false
  #unsubscribe: (() => void) | undefined
  /** Last heartbeat round trip, milliseconds. */
  rtt: number | undefined
  #pingAt = 0
  #syncFrom: { at: number; bytes: number } | undefined

  private constructor(
    readonly room: RoomName,
    private readonly on: NetEvents,
  ) {
    document.addEventListener("visibilitychange", this.#visibility)
  }

  static async join(room: RoomName, on: NetEvents): Promise<Net> {
    await loadLoro()
    const net = new Net(room, on)
    net.#subscribe()
    net.connect()
    return net
  }

  connect(): void {
    this.#wanted = true
    if (this.#ws && this.#ws.readyState <= WebSocket.OPEN) return
    const scheme = location.protocol === "https:" ? "wss" : "ws"
    const ws = new WebSocket(`${scheme}://${location.host}/api/room/${this.room}`)
    ws.binaryType = "arraybuffer"
    this.#ws = ws
    this.on.status("connecting")
    ws.addEventListener("open", () => {
      this.on.status("open")
      // What this tab already has, so a reconnect only downloads the difference.
      const version = this.doc.oplogVersion().encode()
      this.#syncFrom = { at: performance.now(), bytes: this.traffic.bytesIn }
      this.#ping(ws)
      this.#send(frame(Kind.Hello, this.doc.oplogVersion().length() > 0 ? version : undefined))
      // Heartbeats keep proxies from closing an idle socket; the room answers
      // them without waking up (setWebSocketAutoResponse).
      this.#heartbeat = setInterval(() => this.#ping(ws), PING_MS)
    })
    ws.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        if (event.data === "pong" && this.#pingAt) this.rtt = performance.now() - this.#pingAt
        return
      }
      const data = new Uint8Array(event.data as ArrayBuffer)
      this.traffic.bytesIn += data.byteLength
      this.traffic.messagesIn++
      this.#receive(data)
    })
    ws.addEventListener("close", (event) => {
      clearInterval(this.#heartbeat)
      if (this.#ws === ws) this.#ws = undefined
      this.on.status("closed", closeReason(event.code, event.reason))
    })
  }

  disconnect(): void {
    this.#wanted = false
    this.#ws?.close(Close.Normal, "bye")
  }

  dispose(): void {
    this.disconnect()
    document.removeEventListener("visibilitychange", this.#visibility)
    this.#unsubscribe?.()
  }

  get open(): boolean {
    return this.#ws?.readyState === WebSocket.OPEN
  }

  edit(edit: BlockEdit): void {
    this.#queue.push(edit)
  }

  /** Send queued edits (one message per frame at most) and the pose when it is due. */
  flush(now: number, pose: Pose | undefined): void {
    if (!this.open || document.hidden) return
    if (this.#queue.length > 0) {
      this.#send(encodeEdits(this.#queue.splice(0, LIMITS.editsPerMessage)))
    }
    if (pose && now - this.#lastPose >= LIMITS.poseIntervalMs) {
      this.#lastPose = now
      this.#send(encodePose(pose))
    }
  }

  #ping(ws: WebSocket): void {
    if (ws.readyState !== WebSocket.OPEN) return
    this.#pingAt = performance.now()
    ws.send("ping")
  }

  #synced(snapshot: boolean): void {
    const from = this.#syncFrom
    if (!from) return
    this.#syncFrom = undefined
    this.on.synced?.({
      ms: performance.now() - from.at,
      bytes: this.traffic.bytesIn - from.bytes,
      snapshot,
    })
  }

  #send(message: Uint8Array): void {
    if (!this.#ws || this.#ws.readyState !== WebSocket.OPEN) return
    this.#ws.send(message)
    this.traffic.bytesOut += message.byteLength
    this.traffic.messagesOut++
  }

  #receive(data: Uint8Array): void {
    const body = data.subarray(1)
    switch (data[0]) {
      case Kind.Welcome:
        return this.on.welcome(decodeJson<Welcome>(body))
      case Kind.Update:
        this.doc.import(body)
        return this.#synced(false)
      case Kind.Snapshot: {
        this.#unsubscribe?.()
        this.doc = new LoroDoc()
        this.doc.import(body)
        this.#subscribe()
        this.on.replaced(blocksOf(this.doc))
        return this.#synced(true)
      }
      case Kind.PeerPose: {
        const { id, pose } = decodePeerPose(data)
        return this.on.pose(id, pose)
      }
      case Kind.Leave:
        return this.on.leave(decodeLeave(data))
      case Kind.Notice:
        return this.on.notice(decodeJson<Notice>(body))
    }
  }

  #subscribe(): void {
    this.#unsubscribe = this.doc.subscribe((batch: LoroEventBatch) => {
      const changes: Array<{ chunk: [number, number, number]; index: number; id: number }> = []
      for (const event of batch.events) {
        if (event.diff.type !== "map") continue
        const chunk = parseChunkKey(
          String(event.target)
            .replace(/^cid:root-/, "")
            .replace(/:Map$/, ""),
        )
        if (!chunk) continue
        for (const [key, value] of Object.entries(event.diff.updated)) {
          changes.push({ chunk, index: Number(key), id: typeof value === "number" ? value : 0 })
        }
      }
      if (changes.length > 0) this.on.blocks(changes)
    })
  }

  // A hidden tab stops sending and, after LIMITS.hiddenMs, closes its socket:
  // a forgotten background tab must not hold a slot or keep a room awake.
  #visibility = (): void => {
    clearTimeout(this.#hiddenTimer)
    if (document.hidden) {
      this.#hiddenTimer = setTimeout(() => {
        const wanted = this.#wanted
        this.#ws?.close(Close.Normal, "tab hidden")
        this.#wanted = wanted
      }, LIMITS.hiddenMs)
    } else if (this.#wanted && !this.#ws) {
      this.connect()
    }
  }
}

export function blocksOf(
  doc: LoroDoc,
): Array<{ chunk: [number, number, number]; index: number; id: number }> {
  const all: Array<{ chunk: [number, number, number]; index: number; id: number }> = []
  for (const [name, blocks] of Object.entries(
    doc.toJSON() as Record<string, Record<string, number>>,
  )) {
    const chunk = parseChunkKey(name)
    if (!chunk) continue
    for (const [key, id] of Object.entries(blocks)) all.push({ chunk, index: Number(key), id })
  }
  return all
}

function closeReason(code: number, reason: string): string {
  if (reason) return reason
  if (code === Close.Full) return "room full"
  if (code === 1006) return "connection lost"
  return `closed (${code})`
}
