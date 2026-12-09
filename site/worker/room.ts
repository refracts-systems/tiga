// The rules of a world room, apart from Cloudflare: the Durable Object in
// index.ts hands sockets, storage and time to this class, and the tests hand
// it fakes. Every limit that bounds the bill is enforced here.
import { LoroDoc, VersionVector } from "loro-crdt"
import {
  type BlockEdit,
  blockKey,
  chunkKey,
  Close,
  decodeEdits,
  decodePose,
  encodeJson,
  encodeLeave,
  encodePeerPose,
  frame,
  Kind,
  LIMITS,
  type Notice,
  type Pose,
  type RoomName,
  type Welcome,
} from "./protocol.ts"

interface Bucket {
  tokens: number
  at: number
}

/** What a socket keeps across hibernation (Cloudflare caps it at 2 KB). */
export interface Attachment {
  id: number
  role: "player" | "spectator"
  ip: string
  joinedAt: number
  activeAt: number
  hello: boolean
  edit: Bucket
  pose: Bucket
  last?: Pose
}

export interface Conn {
  send(message: Uint8Array): void
  close(code: number, reason: string): void
  attachment: Attachment
}

/** Room storage. Synchronous, like a Durable Object's SQLite. Each method call is one or a few row writes. */
export interface Store {
  /** The snapshot, then the updates written after it, in order. */
  load(): { snapshot?: Uint8Array; updates: Uint8Array[]; day?: string }
  appendUpdate(update: Uint8Array): void
  /** Replace everything with one snapshot. */
  compact(snapshot: Uint8Array): void
  clear(day: string): void
  /** Bytes of the snapshot and update rows, read without loading the doc. */
  storedBytes(): number
}

export interface Host {
  now(): number
  /** Every open socket of this room (not ones already closing). */
  conns(): Conn[]
  /** Ask for alarm() at or before this time. */
  schedule(at: number): void
}

export interface RoomStats {
  players: number
  spectators: number
  /** Blocks that differ from the seed; null while the doc is not loaded (a room that just woke). */
  editedBlocks: number | null
  /** Block edits in the last minute. Kept in memory, so it restarts at 0 when the object is evicted. */
  editsPerMinute: number
  storedBytes: number
}

/** Counts events in a sliding minute, in one-second buckets. */
export class MinuteRate {
  #buckets = new Uint32Array(60)
  #second = 0

  add(now: number, count = 1): void {
    this.#advance(now)
    this.#buckets[this.#second % 60]! += count
  }

  total(now: number): number {
    this.#advance(now)
    let sum = 0
    for (const n of this.#buckets) sum += n
    return sum
  }

  #advance(now: number): void {
    const second = Math.floor(now / 1000)
    if (second <= this.#second) return
    // Clear the buckets that the minute moved past since the last call.
    for (let s = Math.max(this.#second + 1, second - 59); s <= second; s++)
      this.#buckets[s % 60] = 0
    this.#second = second
  }
}

const day = (now: number): string => new Date(now).toISOString().slice(0, 10)

export class Room {
  #doc: LoroDoc | undefined
  #edited = 0
  /** Version of the doc as last written to storage. */
  #flushed: VersionVector | undefined
  #rows = 0
  #flushAt: number | undefined
  #bans = new Map<string, number>()
  #rate = new MinuteRate()

  constructor(
    readonly name: RoomName,
    private readonly store: Store,
    private readonly host: Host,
  ) {}

  /** The doc, loaded from storage on first use after a wake. A new UTC day starts from the seed. */
  get doc(): LoroDoc {
    if (this.#doc) return this.#doc
    const saved = this.store.load()
    const today = day(this.host.now())
    const doc = new LoroDoc()
    if (saved.day !== today) {
      this.store.clear(today)
    } else {
      if (saved.snapshot) doc.import(saved.snapshot)
      if (saved.updates.length > 0) doc.importBatch(saved.updates)
      this.#rows = saved.updates.length
    }
    this.#doc = doc
    this.#flushed = doc.oplogVersion()
    this.#edited = countEdited(doc)
    return doc
  }

  stats(): RoomStats {
    const conns = this.host.conns()
    return {
      players: conns.filter((c) => c.attachment.role === "player").length,
      spectators: conns.filter((c) => c.attachment.role === "spectator").length,
      editedBlocks: this.#doc ? this.#edited : null,
      editsPerMinute: this.#rate.total(this.host.now()),
      storedBytes: this.store.storedBytes(),
    }
  }

  /**
   * A new socket's attachment, or a close code when it may not join. Players
   * idle past LIMITS.idleMs give up their slot to the newcomer.
   */
  admit(ip: string): Attachment | { refuse: number; reason: string } {
    const now = this.host.now()
    const banned = this.#bans.get(ip)
    if (banned !== undefined && banned > now)
      return { refuse: Close.Banned, reason: "closed for flooding; try again later" }
    const conns = this.host.conns()
    let players = conns.filter((c) => c.attachment.role === "player")
    if (players.length >= LIMITS.players) {
      for (const idle of players.filter((c) => now - c.attachment.activeAt > LIMITS.idleMs)) {
        this.#drop(idle, Close.Idle, "idle")
      }
      players = this.host.conns().filter((c) => c.attachment.role === "player")
    }
    const spectators = conns.filter((c) => c.attachment.role === "spectator").length
    const role =
      players.length < LIMITS.players
        ? "player"
        : spectators < LIMITS.spectators
          ? "spectator"
          : undefined
    if (!role) return { refuse: Close.Full, reason: "room full" }
    const taken = new Set(conns.map((c) => c.attachment.id))
    let id = 1
    while (taken.has(id)) id++
    const full = { tokens: 0, at: now }
    this.host.schedule(now + LIMITS.sweepMs)
    return {
      id,
      role,
      ip,
      joinedAt: now,
      activeAt: now,
      hello: false,
      edit: { ...full, tokens: LIMITS.editBurst },
      pose: { ...full, tokens: LIMITS.poseBurst },
    }
  }

  message(conn: Conn, data: Uint8Array | string): void {
    const a = conn.attachment
    const now = this.host.now()
    if (typeof data === "string") return this.#drop(conn, Close.Policy, "binary messages only")
    if (data.byteLength > LIMITS.messageBytes)
      return this.#abuse(conn, Close.TooBig, "message too big")
    if (now - a.joinedAt > LIMITS.sessionMs)
      return this.#drop(conn, Close.SessionOver, "session over; reload to play again")
    switch (data[0]) {
      case Kind.Hello:
        if (a.hello) return this.#abuse(conn, Close.Policy, "hello twice")
        a.hello = true
        conn.attachment = a
        return this.#hello(conn, data.subarray(1))
      case Kind.Edit: {
        if (a.role !== "player" || !a.hello) return this.#abuse(conn, Close.Policy, "not a player")
        if (!take(a.edit, now, LIMITS.editRate, LIMITS.editBurst))
          return this.#abuse(conn, Close.Policy, "editing too fast")
        const edits = decodeEdits(data)
        if (!edits) return this.#abuse(conn, Close.Policy, "bad edit")
        a.activeAt = now
        conn.attachment = a
        return this.#edit(edits)
      }
      case Kind.Pose: {
        if (a.role !== "player" || !a.hello) return this.#abuse(conn, Close.Policy, "not a player")
        if (!take(a.pose, now, LIMITS.poseRate, LIMITS.poseBurst))
          return this.#abuse(conn, Close.Policy, "moving too fast")
        const pose = decodePose(data)
        if (!pose) return this.#abuse(conn, Close.Policy, "bad pose")
        a.activeAt = now
        a.last = pose
        conn.attachment = a
        return this.#broadcast(encodePeerPose(a.id, pose), conn)
      }
      default:
        return this.#abuse(conn, Close.Policy, "unknown message")
    }
  }

  closed(conn: Conn): void {
    if (conn.attachment.role === "player") this.#broadcast(encodeLeave(conn.attachment.id), conn)
  }

  /** Flush buffered edits, close idle and expired sessions, and book the next wake. */
  alarm(): void {
    const now = this.host.now()
    if (this.#flushAt !== undefined) this.flush()
    for (const conn of this.host.conns()) {
      const a = conn.attachment
      if (now - a.joinedAt > LIMITS.sessionMs)
        this.#drop(conn, Close.SessionOver, "session over; reload to play again")
      else if (now - a.activeAt > LIMITS.idleMs) this.#drop(conn, Close.Idle, "idle")
    }
    if (this.#doc && day(now) !== day(now - LIMITS.sweepMs))
      this.reset("A new day: the world is back to its seed.")
    if (this.host.conns().length > 0) this.host.schedule(now + LIMITS.sweepMs)
  }

  /** Write the edits since the last flush as one row; past LIMITS.compactRows rows, one snapshot replaces them. */
  flush(): void {
    this.#flushAt = undefined
    const doc = this.#doc
    if (!doc || !this.#flushed) return
    const version = doc.oplogVersion()
    if (version.compare(this.#flushed) === 0) return
    if (this.#rows + 1 >= LIMITS.compactRows) {
      this.store.compact(doc.export({ mode: "snapshot" }))
      this.#rows = 0
    } else {
      this.store.appendUpdate(doc.export({ mode: "update", from: this.#flushed }))
      this.#rows++
    }
    this.#flushed = version
  }

  /** Back to the seed: empty storage, an empty doc, and every client told to start over. */
  reset(message: string): void {
    this.store.clear(day(this.host.now()))
    this.#doc = new LoroDoc()
    this.#flushed = this.#doc.oplogVersion()
    this.#edited = 0
    this.#rows = 0
    this.#flushAt = undefined
    const snapshot = frame(Kind.Snapshot, this.#doc.export({ mode: "snapshot" }))
    const notice = encodeJson(Kind.Notice, { kind: "reset", message } satisfies Notice)
    for (const conn of this.host.conns()) {
      if (!conn.attachment.hello) continue
      conn.send(snapshot)
      conn.send(notice)
    }
  }

  #hello(conn: Conn, version: Uint8Array): void {
    const doc = this.doc
    const a = conn.attachment
    const players = this.host
      .conns()
      .filter((c) => c !== conn && c.attachment.role === "player")
      .map((c) =>
        c.attachment.last
          ? { id: c.attachment.id, pose: c.attachment.last }
          : { id: c.attachment.id },
      )
    const welcome: Welcome = {
      id: a.id,
      role: a.role,
      room: this.name,
      players,
      editedBlocks: this.#edited,
    }
    conn.send(encodeJson(Kind.Welcome, welcome))
    // A client that has seen everything it claims gets only what it lacks. One
    // that claims more than the room has (edits lost before a flush) or sends
    // nothing starts over from a snapshot.
    let known: VersionVector | undefined
    try {
      known = version.byteLength > 0 ? VersionVector.decode(version) : undefined
    } catch {
      known = undefined
    }
    const order = known ? doc.oplogVersion().compare(known) : undefined
    if (known && order !== undefined && order >= 0) {
      conn.send(frame(Kind.Update, doc.export({ mode: "update", from: known })))
    } else {
      conn.send(frame(Kind.Snapshot, doc.export({ mode: "snapshot" })))
    }
  }

  #edit(edits: BlockEdit[]): void {
    const doc = this.doc
    const before = doc.oplogVersion()
    for (const { x, y, z, id } of edits) {
      const chunk = doc.getMap(chunkKey(x, y, z))
      const key = blockKey(x, y, z)
      if (chunk.get(key) === undefined) this.#edited++
      chunk.set(key, id)
    }
    doc.commit()
    this.#rate.add(this.host.now(), edits.length)
    if (this.#edited > LIMITS.editedBlocks) {
      this.reset(
        `The world reached ${LIMITS.editedBlocks} edited blocks and went back to its seed.`,
      )
      return
    }
    this.#broadcast(frame(Kind.Update, doc.export({ mode: "update", from: before })))
    if (this.#flushAt === undefined) {
      this.#flushAt = this.host.now() + LIMITS.flushMs
      this.host.schedule(this.#flushAt)
    }
  }

  #broadcast(message: Uint8Array, except?: Conn): void {
    for (const conn of this.host.conns()) {
      if (conn !== except && conn.attachment.hello) conn.send(message)
    }
  }

  /** Close a socket that broke a rule on purpose or by flooding, and keep its IP out for a while. */
  #abuse(conn: Conn, code: number, reason: string): void {
    this.#bans.set(conn.attachment.ip, this.host.now() + LIMITS.banMs)
    this.#drop(conn, code, reason)
  }

  #drop(conn: Conn, code: number, reason: string): void {
    this.closed(conn)
    conn.close(code, reason)
  }
}

/** Refill a token bucket and take one token. False when it is empty. */
export function take(bucket: Bucket, now: number, rate: number, burst: number): boolean {
  bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * rate)
  bucket.at = now
  if (bucket.tokens < 1) return false
  bucket.tokens -= 1
  return true
}

function countEdited(doc: LoroDoc): number {
  let count = 0
  for (const chunk of Object.values(doc.toJSON() as Record<string, Record<string, number>>))
    count += Object.keys(chunk).length
  return count
}
