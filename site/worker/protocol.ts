// The wire format between the landing page and a WorldRoom, shared by both
// sides. Every message is binary; byte 0 is its type.
//
// Clients never send Loro data. They send block edits as (x, y, z, id) and
// the room applies them to its own LoroDoc after checking every field, then
// broadcasts the resulting Loro update. So a client cannot add containers,
// out-of-range values or big payloads to the stored document.

/** The world is 4096 × 256 × 4096 blocks, stored in 32³ chunks. */
export const WORLD = { x: 4096, y: 256, z: 4096 } as const
export const CHUNK = 32
/** Block ids: 0 is air. */
export const BLOCKS = [
  "air",
  "grass",
  "dirt",
  "stone",
  "sand",
  "wood",
  "leaves",
  "glass",
  "brick",
  "water",
] as const
export const MAX_BLOCK: number = BLOCKS.length - 1

/** The only rooms that exist. The Worker rejects any other name, so the number of Durable Objects is fixed. */
export const ROOMS = ["world-1", "world-2", "world-3", "world-4"] as const
export type RoomName = (typeof ROOMS)[number]
export const isRoom = (name: string): name is RoomName =>
  (ROOMS as readonly string[]).includes(name)

/** Hard limits. Each one bounds what a visitor can cost. */
export const LIMITS = {
  /** Players who can edit and move; later arrivals watch. */
  players: 16,
  spectators: 32,
  /** Bytes per incoming message; more closes the socket. */
  messageBytes: 512,
  editsPerMessage: 64,
  /** Token buckets: steady rate per second and burst. Running dry closes the socket. */
  editRate: 10,
  editBurst: 20,
  poseRate: 6,
  poseBurst: 12,
  /** A player with no edit or pose for this long loses their slot to a new arrival, and is closed by the sweep. */
  idleMs: 180_000,
  sessionMs: 1_800_000,
  /** An IP closed for abuse cannot rejoin this room for this long. */
  banMs: 300_000,
  /** Blocks that differ from the generated terrain. Past this the room resets to the seed. */
  editedBlocks: 50_000,
  /** Edits are written to storage at most this often, in one row. */
  flushMs: 2_000,
  /** After this many update rows, the room writes one snapshot and drops them. */
  compactRows: 100,
  /** While anyone is connected the room wakes this often to close idle and expired sessions. */
  sweepMs: 60_000,
  /** The client closes its socket after the tab is hidden this long. */
  hiddenMs: 30_000,
  /** Clients send poses at most this often, and only after moving. */
  poseIntervalMs: 200,
} as const

export const Kind = {
  // client → room
  Hello: 1,
  Edit: 2,
  Pose: 3,
  // room → client
  Welcome: 10,
  Update: 11,
  Snapshot: 12,
  PeerPose: 13,
  Leave: 14,
  Notice: 15,
} as const
export type Kind = (typeof Kind)[keyof typeof Kind]

/** Close codes the client understands. */
export const Close = {
  Normal: 1000,
  Policy: 1008,
  TooBig: 1009,
  Full: 1013,
  Idle: 4000,
  SessionOver: 4001,
  Banned: 4002,
} as const

export interface BlockEdit {
  x: number
  y: number
  z: number
  id: number
}

export interface Pose {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export interface Welcome {
  id: number
  role: "player" | "spectator"
  room: RoomName
  players: Array<{ id: number; pose?: Pose }>
  editedBlocks: number
}

export interface Notice {
  kind: "reset" | "info"
  message: string
}

const EDIT_BYTES = 6
const text = new TextEncoder()
const untext = new TextDecoder()

export function inWorld(x: number, y: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    x >= 0 &&
    y >= 0 &&
    z >= 0 &&
    x < WORLD.x &&
    y < WORLD.y &&
    z < WORLD.z
  )
}

/** The Loro map that holds a block's chunk, and the key inside it. */
export function chunkKey(x: number, y: number, z: number): string {
  return `c:${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)},${Math.floor(z / CHUNK)}`
}
export function blockKey(x: number, y: number, z: number): string {
  const lx = x % CHUNK
  const ly = y % CHUNK
  const lz = z % CHUNK
  return String(lx + CHUNK * (ly + CHUNK * lz))
}
export function parseChunkKey(key: string): [number, number, number] | undefined {
  const match = /^c:(\d+),(\d+),(\d+)$/.exec(key)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined
}

export function frame(kind: Kind, body?: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + (body?.byteLength ?? 0))
  out[0] = kind
  if (body) out.set(body, 1)
  return out
}

export const encodeJson = (kind: Kind, value: unknown): Uint8Array =>
  frame(kind, text.encode(JSON.stringify(value)))
export const decodeJson = <T>(body: Uint8Array): T => JSON.parse(untext.decode(body)) as T

export function encodeEdits(edits: readonly BlockEdit[]): Uint8Array {
  const out = new Uint8Array(2 + edits.length * EDIT_BYTES)
  const view = new DataView(out.buffer)
  out[0] = Kind.Edit
  out[1] = edits.length
  edits.forEach((edit, i) => {
    const at = 2 + i * EDIT_BYTES
    view.setUint16(at, edit.x)
    view.setUint8(at + 2, edit.y)
    view.setUint16(at + 3, edit.z)
    view.setUint8(at + 5, edit.id)
  })
  return out
}

/** The edits in a message, or undefined when the message is malformed or any edit is out of range. */
export function decodeEdits(message: Uint8Array): BlockEdit[] | undefined {
  const count = message[1] ?? 0
  if (
    count === 0 ||
    count > LIMITS.editsPerMessage ||
    message.byteLength !== 2 + count * EDIT_BYTES
  )
    return undefined
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength)
  const edits: BlockEdit[] = []
  for (let i = 0; i < count; i++) {
    const at = 2 + i * EDIT_BYTES
    const edit = {
      x: view.getUint16(at),
      y: view.getUint8(at + 2),
      z: view.getUint16(at + 3),
      id: view.getUint8(at + 5),
    }
    if (!inWorld(edit.x, edit.y, edit.z) || edit.id > MAX_BLOCK) return undefined
    edits.push(edit)
  }
  return edits
}

const POSE_BYTES = 20

export function encodePose(pose: Pose): Uint8Array {
  const out = new Uint8Array(1 + POSE_BYTES)
  const view = new DataView(out.buffer)
  out[0] = Kind.Pose
  writePose(view, 1, pose)
  return out
}

export function decodePose(message: Uint8Array): Pose | undefined {
  if (message.byteLength !== 1 + POSE_BYTES) return undefined
  const pose = readPose(new DataView(message.buffer, message.byteOffset, message.byteLength), 1)
  const finite = Object.values(pose).every(Number.isFinite)
  const near =
    pose.x > -64 &&
    pose.x < WORLD.x + 64 &&
    pose.y > -64 &&
    pose.y < WORLD.y + 256 &&
    pose.z > -64 &&
    pose.z < WORLD.z + 64
  return finite && near ? pose : undefined
}

export function encodePeerPose(id: number, pose: Pose): Uint8Array {
  const out = new Uint8Array(3 + POSE_BYTES)
  const view = new DataView(out.buffer)
  out[0] = Kind.PeerPose
  view.setUint16(1, id)
  writePose(view, 3, pose)
  return out
}

export function decodePeerPose(message: Uint8Array): { id: number; pose: Pose } {
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength)
  return { id: view.getUint16(1), pose: readPose(view, 3) }
}

export function encodeLeave(id: number): Uint8Array {
  const out = new Uint8Array(3)
  out[0] = Kind.Leave
  new DataView(out.buffer).setUint16(1, id)
  return out
}

export const decodeLeave = (message: Uint8Array): number =>
  new DataView(message.buffer, message.byteOffset, message.byteLength).getUint16(1)

function writePose(view: DataView, at: number, pose: Pose): void {
  view.setFloat32(at, pose.x)
  view.setFloat32(at + 4, pose.y)
  view.setFloat32(at + 8, pose.z)
  view.setFloat32(at + 12, pose.yaw)
  view.setFloat32(at + 16, pose.pitch)
}

function readPose(view: DataView, at: number): Pose {
  return {
    x: view.getFloat32(at),
    y: view.getFloat32(at + 4),
    z: view.getFloat32(at + 8),
    yaw: view.getFloat32(at + 12),
    pitch: view.getFloat32(at + 16),
  }
}
