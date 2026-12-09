import { LoroDoc } from "loro-crdt"
import { describe, expect, it } from "vitest"
import {
  Close,
  decodeJson,
  encodeEdits,
  encodePose,
  frame,
  isRoom,
  Kind,
  LIMITS,
  type BlockEdit,
  type Welcome,
} from "../worker/protocol.ts"
import { MinuteRate, Room, type Attachment, type Conn, type Store } from "../worker/room.ts"

class FakeConn implements Conn {
  sent: Uint8Array[] = []
  closedWith: { code: number; reason: string } | undefined
  constructor(public attachment: Attachment) {}
  send(message: Uint8Array): void {
    this.sent.push(message)
  }
  close(code: number, reason: string): void {
    this.closedWith = { code, reason }
  }
  of(kind: number): Uint8Array[] {
    return this.sent.filter((m) => m[0] === kind)
  }
}

class MemoryStore implements Store {
  snapshot: Uint8Array | undefined
  updates: Uint8Array[] = []
  day: string | undefined
  writes = 0
  load() {
    return {
      ...(this.snapshot ? { snapshot: this.snapshot } : {}),
      updates: [...this.updates],
      ...(this.day ? { day: this.day } : {}),
    }
  }
  appendUpdate(update: Uint8Array): void {
    this.updates.push(update)
    this.writes++
  }
  compact(snapshot: Uint8Array): void {
    this.snapshot = snapshot
    this.updates = []
    this.writes++
  }
  storedBytes(): number {
    return (this.snapshot?.byteLength ?? 0) + this.updates.reduce((n, u) => n + u.byteLength, 0)
  }
  clear(day: string): void {
    this.snapshot = undefined
    this.updates = []
    this.day = day
    this.writes++
  }
}

function setup(start = Date.UTC(2026, 11, 9, 12)) {
  let now = start
  const conns: FakeConn[] = []
  const alarms: number[] = []
  const store = new MemoryStore()
  const room = new Room("world-1", store, {
    now: () => now,
    conns: () => conns.filter((c) => !c.closedWith),
    schedule: (at) => alarms.push(at),
  })
  const join = (ip = "1.1.1.1", hello = true): FakeConn => {
    const admitted = room.admit(ip)
    if ("refuse" in admitted) throw new Error(admitted.reason)
    const conn = new FakeConn(admitted)
    conns.push(conn)
    if (hello) room.message(conn, frame(Kind.Hello))
    return conn
  }
  return { room, store, conns, alarms, join, tick: (ms: number) => (now += ms), now: () => now }
}

const edit = (x: number, y: number, z: number, id: number): BlockEdit => ({ x, y, z, id })
const welcome = (conn: FakeConn): Welcome =>
  decodeJson<Welcome>(conn.of(Kind.Welcome)[0]!.subarray(1))

/** A client doc fed with everything the room sent it. */
function clientDoc(conn: FakeConn): LoroDoc {
  const doc = new LoroDoc()
  for (const m of conn.sent) {
    if (m[0] === Kind.Snapshot || m[0] === Kind.Update) doc.import(m.subarray(1))
  }
  return doc
}

describe("room whitelist", () => {
  it("knows only the four fixed rooms", () => {
    expect(["world-1", "world-4"].map(isRoom)).toEqual([true, true])
    expect(["world-5", "", "../world-1", "world-1/x", "WORLD-1", "__proto__"].map(isRoom)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ])
  })
})

describe("room", () => {
  it("syncs edits to every player through Loro updates", () => {
    const { room, join } = setup()
    const a = join()
    const b = join("2.2.2.2")
    room.message(a, encodeEdits([edit(10, 70, 12, 3), edit(11, 70, 12, 0)]))
    const seen = clientDoc(b).toJSON() as Record<string, Record<string, number>>
    expect(
      Object.values(seen)
        .flatMap((c) => Object.values(c))
        .toSorted(),
    ).toEqual([0, 3])
    expect(welcome(a).role).toBe("player")
  })

  it("sends a returning client only what it lacks, and a snapshot when it claims more", () => {
    const { room, join } = setup()
    const a = join()
    room.message(a, encodeEdits([edit(1, 1, 1, 2)]))
    const doc = clientDoc(a)
    room.message(a, encodeEdits([edit(2, 1, 1, 2)]))
    const back = join("3.3.3.3", false)
    room.message(back, frame(Kind.Hello, doc.oplogVersion().encode()))
    expect(back.of(Kind.Update)).toHaveLength(1)
    expect(back.of(Kind.Snapshot)).toHaveLength(0)

    const stranger = new LoroDoc()
    stranger.getMap("c:0,0,0").set("1", 1)
    stranger.commit()
    const odd = join("4.4.4.4", false)
    room.message(odd, frame(Kind.Hello, stranger.oplogVersion().encode()))
    expect(odd.of(Kind.Snapshot)).toHaveLength(1)
  })

  it("makes the 17th visitor a spectator who cannot write", () => {
    const { room, join } = setup()
    for (let i = 0; i < LIMITS.players; i++) join(`10.0.0.${i}`)
    const extra = join("10.0.1.1")
    expect(welcome(extra).role).toBe("spectator")
    room.message(extra, encodeEdits([edit(1, 1, 1, 1)]))
    expect(extra.closedWith?.code).toBe(Close.Policy)
  })

  it("refuses visitors past the spectator cap", () => {
    const { room, join } = setup()
    for (let i = 0; i < LIMITS.players + LIMITS.spectators; i++) join(`10.0.${i >> 8}.${i & 255}`)
    expect(room.admit("9.9.9.9")).toMatchObject({ refuse: Close.Full })
  })

  it("gives an idle player's slot to a newcomer", () => {
    const { join, tick } = setup()
    const first = join("10.0.0.0")
    for (let i = 1; i < LIMITS.players; i++) join(`10.0.0.${i}`)
    tick(LIMITS.idleMs + 1)
    const late = join("10.0.1.1")
    expect(welcome(late).role).toBe("player")
    expect(first.closedWith?.code).toBe(Close.Idle)
  })

  it("closes a flooding socket instead of dropping messages, and keeps its IP out", () => {
    const { room, join } = setup()
    const a = join("6.6.6.6")
    for (let i = 0; i <= LIMITS.editBurst; i++) room.message(a, encodeEdits([edit(i, 1, 1, 1)]))
    expect(a.closedWith?.code).toBe(Close.Policy)
    expect(room.admit("6.6.6.6")).toMatchObject({ refuse: Close.Banned })
  })

  it("closes on poses faster than the limit", () => {
    const { room, join } = setup()
    const a = join()
    for (let i = 0; i <= LIMITS.poseBurst; i++)
      room.message(a, encodePose({ x: 1, y: 80, z: 1, yaw: 0, pitch: 0 }))
    expect(a.closedWith?.code).toBe(Close.Policy)
  })

  it("rejects malformed and out-of-range edits", () => {
    const bad = [
      encodeEdits([edit(1, 1, 1, 99)]),
      encodeEdits([edit(5000, 1, 1, 1)]),
      frame(Kind.Edit, new Uint8Array([1, 0, 0])),
      new Uint8Array(LIMITS.messageBytes + 1),
      frame(Kind.Pose, new Uint8Array(20).fill(255)),
    ]
    for (const message of bad) {
      const { room, join } = setup()
      const a = join()
      room.message(a, message)
      expect({ kind: message[0], closed: a.closedWith !== undefined }).toEqual({
        kind: message[0],
        closed: true,
      })
    }
    const { room, join } = setup()
    const a = join()
    room.message(a, "hello as text")
    expect(a.closedWith?.code).toBe(Close.Policy)
  })

  it("writes one row per flush however many edits came in", () => {
    const { room, store, join, tick } = setup()
    const players = Array.from({ length: 8 }, (_, i) => join(`10.0.0.${i}`))
    for (let round = 0; round < 10; round++) {
      for (const p of players) room.message(p, encodeEdits([edit(round, 2, players.indexOf(p), 1)]))
      tick(100)
    }
    expect(store.writes).toBe(1) // the day stamp on first load
    room.alarm()
    expect(store.writes).toBe(2)
    expect(store.updates).toHaveLength(1)
    room.alarm()
    expect(store.writes).toBe(2)
  })

  it("compacts update rows into one snapshot and reloads the same world", () => {
    const { room, store, join, tick } = setup()
    const a = join()
    for (let i = 0; i < LIMITS.compactRows + 5; i++) {
      tick(1000)
      room.message(a, encodeEdits([edit(i, 3, 3, 4)]))
      room.flush()
    }
    expect(store.snapshot).toBeDefined()
    expect(store.updates.length).toBeLessThan(LIMITS.compactRows)
    const reloaded = new Room("world-1", store, {
      now: () => Date.UTC(2026, 11, 9, 13),
      conns: () => [],
      schedule: () => {},
    })
    expect(reloaded.doc.toJSON()).toEqual(room.doc.toJSON())
  })

  it("resets to the seed past the edited-block cap", () => {
    const { room, join, tick } = setup()
    const editors = Array.from({ length: 16 }, (_, i) => join(`10.1.0.${i}`))
    let n = 0
    outer: for (let round = 0; ; round++) {
      for (const p of editors) {
        const edits = Array.from({ length: LIMITS.editsPerMessage }, () => {
          const i = n++
          return edit(i % 4096, 10 + Math.floor(i / 4096 / 4096), Math.floor(i / 4096) % 4096, 2)
        })
        room.message(p, encodeEdits(edits))
        if (n > LIMITS.editedBlocks) break outer
      }
      tick(1000)
    }
    expect(room.stats().editedBlocks).toBeLessThanOrEqual(LIMITS.editsPerMessage)
    expect(editors[0]!.of(Kind.Notice).length).toBeGreaterThan(0)
  })

  it("starts a new UTC day from the seed", () => {
    const { room, store, join } = setup()
    const a = join()
    room.message(a, encodeEdits([edit(1, 1, 1, 1)]))
    room.flush()
    const tomorrow = new Room("world-1", store, {
      now: () => Date.UTC(2026, 11, 10, 1),
      conns: () => [],
      schedule: () => {},
    })
    expect(tomorrow.stats().editedBlocks).toBeNull()
    expect(tomorrow.doc.toJSON()).toEqual({})
  })

  it("ends sessions after the session cap", () => {
    const { room, join, tick } = setup()
    const a = join()
    tick(LIMITS.sessionMs + 1)
    room.alarm()
    expect(a.closedWith?.code).toBe(Close.SessionOver)
  })

  it("reports stats without loading the doc", () => {
    const { room, store, join, tick } = setup()
    const a = join()
    room.message(a, encodeEdits([edit(1, 1, 1, 1), edit(2, 1, 1, 1)]))
    tick(1000)
    room.message(a, encodeEdits([edit(3, 1, 1, 1)]))
    room.flush()
    expect(room.stats()).toMatchObject({ players: 1, editedBlocks: 3, editsPerMinute: 3 })
    expect(room.stats().storedBytes).toBeGreaterThan(0)
    tick(61_000)
    expect(room.stats().editsPerMinute).toBe(0)

    const woken = new Room("world-1", store, {
      now: () => Date.UTC(2026, 11, 9, 13),
      conns: () => [],
      schedule: () => {},
    })
    let loads = 0
    const load = store.load.bind(store)
    store.load = () => (loads++, load())
    expect(woken.stats()).toMatchObject({ editedBlocks: null, storedBytes: store.storedBytes() })
    expect(loads).toBe(0)
  })
})

describe("MinuteRate", () => {
  it("counts a sliding minute", () => {
    const rate = new MinuteRate()
    const t = 1_700_000_000_000
    rate.add(t, 5)
    rate.add(t + 30_000, 2)
    expect(rate.total(t + 59_000)).toBe(7)
    expect(rate.total(t + 60_000)).toBe(2)
    expect(rate.total(t + 90_000)).toBe(0)
    rate.add(t + 10 * 60_000)
    expect(rate.total(t + 10 * 60_000)).toBe(1)
  })
})
