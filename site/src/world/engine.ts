// The block world on the client: chunks streamed and meshed around the camera,
// the edits from the room laid over the generated terrain, fly controls,
// block picking, and the other players. Plain three.js objects under one
// Group, which <World> hands to Tiga with <primitive>.
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  type Material,
  MeshBasicMaterial,
  type PerspectiveCamera,
  Vector3,
} from "three"
import { CHUNK, WORLD, type BlockEdit, type Pose } from "../../worker/protocol.ts"
import { meshChunk, PAD, padIndex } from "./mesher.ts"
import { generated, height, WATER } from "./terrain.ts"

/** Chunks drawn around the camera, in each horizontal direction. */
const RADIUS = 7
/** Chunks meshed per frame at most, nearest first, so a frame never stalls on meshing. */
const MESH_BUDGET = 3
const REACH = 8
/** Blocks per second. */
const WALK = 5
const SPRINT = 8
const FLY = 20
const GRAVITY = 28
const JUMP = 8.6
/** The player's box around the eye: half width, eye above the feet, head above the eye. */
const HALF = 0.3
const EYE = 1.62
const HEAD = 0.18
/** Avatars closer than this to the camera are hidden, so you never look out from inside one. */
const NEAR_AVATAR = 1.2

interface Column {
  heights: Int16Array
  min: number
  max: number
}

interface Chunk {
  key: string
  cx: number
  cy: number
  cz: number
  mesh: Mesh | undefined
  dirty: boolean
  triangles: number
  /** Its cluster DAG is in the GPU arena, so the virtualized path draws it instead. */
  resident: boolean
}

interface Avatar {
  mesh: Group
  target: Pose
}

export interface WorldStats {
  chunks: number
  meshed: number
  pending: number
  /** Triangles of the greedy meshes on screen (chunks the virtualized path does not draw). */
  triangles: number
  /** Chunks drawn by the virtualized path. */
  resident: number
  edits: number
}

const key3 = (x: number, y: number, z: number): string => `${x},${y},${z}`
const floorDiv = (n: number): number => Math.floor(n / CHUNK)

export class VoxelWorld {
  readonly group: Group = new Group()
  readonly keys: Set<string> = new Set()
  yaw: number = -Math.PI / 4
  pitch: number = -0.35
  selected: number = 1
  canEdit: boolean = false
  onEdit: ((edit: BlockEdit) => void) | undefined
  /**
   * Each freshly built chunk volume (padded, as meshChunk reads it), handed
   * over for the cluster DAG; `priority` is higher for chunks nearer the
   * camera. The volume is not used again here, so it may be transferred.
   */
  onVolume:
    | ((
        key: string,
        volume: Uint8Array,
        priority: () => number,
        origin: [number, number, number],
      ) => void)
    | undefined
  /** A chunk left the streaming radius. */
  onUnload: ((key: string) => void) | undefined
  /**
   * A loaded chunk's blocks changed ("dirty"), its greedy mesh was rebuilt
   * ("meshed"), or the virtualized path took it over ("resident"). The
   * benchmark times edits with it.
   */
  onChunk: ((key: string, event: "dirty" | "meshed" | "resident") => void) | undefined

  #camera: PerspectiveCamera
  #material: Material
  #chunks = new Map<string, Chunk>()
  #columns = new Map<string, Column>()
  #edits = new Map<string, Map<number, number>>()
  #queue: Chunk[] = []
  #center = ""
  #highlight = new LineSegments(
    new EdgesGeometry(new BoxGeometry(1.004, 1.004, 1.004)),
    new LineBasicMaterial({ color: "#111" }),
  )
  #avatars = new Map<number, Avatar>()
  #target: { hit: [number, number, number]; prev: [number, number, number] } | undefined
  #moved = true

  /** Fly mode (F): no gravity, no collision. */
  flying: boolean = false
  #velocity = new Vector3()
  #onGround = false

  /** `material` draws the chunks: blockMaterial() from textures.ts in the browser. */
  constructor(
    camera: PerspectiveCamera,
    material: Material = new MeshBasicMaterial({ vertexColors: true }),
  ) {
    this.#camera = camera
    this.#material = material
    // Spread arrivals around the middle of the world, so two players never stand inside each other.
    const x = 2048 + Math.floor(Math.random() * 24) - 12
    const z = 2048 + Math.floor(Math.random() * 24) - 12
    camera.position.set(x + 0.5, Math.max(height(x, z), WATER) + 1 + EYE, z + 0.5)
    this.yaw = Math.random() * Math.PI * 2
    this.#highlight.visible = false
    this.group.add(this.#highlight)
  }

  /** The generated block at a point, with the room's edits on top. */
  block(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD.y || x < 0 || z < 0 || x >= WORLD.x || z >= WORLD.z) return 0
    const edit = this.#edits
      .get(key3(floorDiv(x), floorDiv(y), floorDiv(z)))
      ?.get(localIndex(x, y, z))
    return edit ?? generated(y, height(x, z))
  }

  get pose(): Pose | undefined {
    if (!this.#moved) return undefined
    this.#moved = false
    const p = this.#camera.position
    return { x: p.x, y: p.y, z: p.z, yaw: this.yaw, pitch: this.pitch }
  }

  /** Put the camera at a pose, as the benchmark's scripted flights do. Set `flying` first. */
  place(pose: Pose): void {
    this.#camera.position.set(pose.x, pose.y, pose.z)
    this.yaw = pose.yaw
    this.pitch = pose.pitch
    this.#moved = true
  }

  look(dx: number, dy: number): void {
    this.yaw -= dx * 0.0025
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * 0.0025))
    this.#moved = true
  }

  /** Break (button 0) or place (button 2) the block under the crosshair. */
  click(button: number): void {
    if (!this.canEdit || !this.#target) return
    const [x, y, z] = button === 0 ? this.#target.hit : this.#target.prev
    const id = button === 0 ? 0 : this.selected
    const p = this.#camera.position
    // Do not place a block inside the player's own body.
    const inside =
      x + 1 > p.x - HALF &&
      x < p.x + HALF &&
      z + 1 > p.z - HALF &&
      z < p.z + HALF &&
      y + 1 > p.y - EYE &&
      y < p.y + HEAD
    if (id !== 0 && inside) return
    if (y < 0 || y >= WORLD.y || x < 0 || z < 0 || x >= WORLD.x || z >= WORLD.z) return
    this.setBlocks([
      { chunk: [floorDiv(x), floorDiv(y), floorDiv(z)], index: localIndex(x, y, z), id },
    ])
    this.onEdit?.({ x, y, z, id })
  }

  /** Lay edits over the terrain and remesh the chunks they touch. */
  setBlocks(changes: Array<{ chunk: [number, number, number]; index: number; id: number }>): void {
    for (const { chunk, index, id } of changes) {
      const key = key3(...chunk)
      let blocks = this.#edits.get(key)
      if (!blocks) this.#edits.set(key, (blocks = new Map()))
      blocks.set(index, id)
      const lx = index % CHUNK
      const ly = Math.floor(index / CHUNK) % CHUNK
      const lz = Math.floor(index / CHUNK / CHUNK)
      // A block on a chunk's face also changes the neighbour's mesh.
      for (const [dx, dy, dz] of [
        [0, 0, 0],
        [lx === 0 ? -1 : lx === CHUNK - 1 ? 1 : 0, 0, 0],
        [0, ly === 0 ? -1 : ly === CHUNK - 1 ? 1 : 0, 0],
        [0, 0, lz === 0 ? -1 : lz === CHUNK - 1 ? 1 : 0],
      ] as const) {
        this.#dirty(chunk[0] + dx, chunk[1] + dy, chunk[2] + dz)
      }
    }
  }

  /** The room's world changed wholesale: forget every edit, then apply these. */
  replaceBlocks(all: Array<{ chunk: [number, number, number]; index: number; id: number }>): void {
    for (const key of this.#edits.keys()) {
      const [x, y, z] = key.split(",").map(Number) as [number, number, number]
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) this.#dirty(x + dx, y + dy, z + dz)
    }
    this.#edits.clear()
    this.setBlocks(all)
  }

  get editCount(): number {
    let n = 0
    for (const blocks of this.#edits.values()) n += blocks.size
    return n
  }

  update(delta: number): void {
    this.#move(Math.min(delta, 0.1))
    this.#stream()
    this.#meshSome()
    this.#pick()
    this.#moveAvatars(delta)
  }

  stats(): WorldStats {
    let meshed = 0
    let triangles = 0
    let resident = 0
    for (const chunk of this.#chunks.values()) {
      if (chunk.mesh) meshed++
      if (chunk.mesh?.visible) triangles += chunk.triangles
      if (chunk.resident) resident++
    }
    return {
      chunks: this.#chunks.size,
      meshed,
      pending: this.#queue.length,
      triangles,
      resident,
      edits: this.editCount,
    }
  }

  setAvatar(id: number, pose: Pose): void {
    let avatar = this.#avatars.get(id)
    if (!avatar) {
      avatar = { mesh: makeAvatar(id), target: pose }
      avatar.mesh.position.set(pose.x, pose.y, pose.z)
      this.#avatars.set(id, avatar)
      this.group.add(avatar.mesh)
    }
    avatar.target = pose
  }

  removeAvatar(id: number): void {
    const avatar = this.#avatars.get(id)
    if (!avatar) return
    this.group.remove(avatar.mesh)
    avatar.mesh.traverse((o) => o instanceof Mesh && o.geometry.dispose())
    this.#avatars.delete(id)
  }

  clearAvatars(): void {
    // Deleting the current entry while iterating a Map is safe.
    for (const id of this.#avatars.keys()) this.removeAvatar(id)
  }

  dispose(): void {
    for (const chunk of this.#chunks.values()) chunk.mesh?.geometry.dispose()
    this.clearAvatars()
    this.#material.dispose()
  }

  #move(delta: number): void {
    const k = this.keys
    const forward = new Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    const right = new Vector3(-forward.z, 0, forward.x)
    const wish = new Vector3()
    if (k.has("KeyW")) wish.add(forward)
    if (k.has("KeyS")) wish.sub(forward)
    if (k.has("KeyD")) wish.add(right)
    if (k.has("KeyA")) wish.sub(right)
    if (wish.lengthSq() > 0) wish.normalize()
    const p = this.#camera.position
    const before = p.clone()
    // Shift runs (Ctrl would make Ctrl+W close the tab).
    const shift = k.has("ShiftLeft") || k.has("ShiftRight")
    if (this.flying) {
      if (k.has("Space")) wish.y += 1
      if (shift) wish.y -= 1
      p.addScaledVector(wish, FLY * delta)
      this.#velocity.set(0, 0, 0)
    } else {
      const swimming =
        this.block(Math.floor(p.x), Math.floor(p.y - EYE + 0.2), Math.floor(p.z)) === 9
      const speed = (shift ? SPRINT : WALK) * (swimming ? 0.6 : 1)
      this.#velocity.x = wish.x * speed
      this.#velocity.z = wish.z * speed
      if (swimming) {
        this.#velocity.y = k.has("Space")
          ? 3
          : Math.max(this.#velocity.y - GRAVITY * 0.15 * delta, -2)
      } else {
        this.#velocity.y = Math.max(this.#velocity.y - GRAVITY * delta, -50)
        if (k.has("Space") && this.#onGround) this.#velocity.y = JUMP
      }
      // Small steps, one axis at a time, so a fast fall never passes through a block.
      const steps = Math.max(1, Math.ceil((this.#velocity.length() * delta) / 0.4))
      this.#onGround = false
      for (let i = 0; i < steps; i++) {
        for (const axis of ["x", "y", "z"] as const)
          this.#step(axis, (this.#velocity[axis] * delta) / steps)
      }
    }
    p.x = Math.max(1, Math.min(WORLD.x - 1, p.x))
    p.z = Math.max(1, Math.min(WORLD.z - 1, p.z))
    p.y = Math.max(1 + EYE, Math.min(WORLD.y + 64, p.y))
    if (p.distanceToSquared(before) > 1e-8) this.#moved = true
    this.#camera.rotation.set(this.pitch, this.yaw, 0, "YXZ")
  }

  /** Move along one axis and stop against the first solid block. */
  #step(axis: "x" | "y" | "z", amount: number): void {
    if (amount === 0) return
    const p = this.#camera.position
    p[axis] += amount
    if (!this.#collides(p)) return
    if (axis === "y") {
      // Snap the feet onto the block below, or the head under the block above.
      p.y =
        amount < 0 ? Math.floor(p.y - EYE) + 1 + EYE + 1e-4 : Math.floor(p.y + HEAD) - HEAD - 1e-4
      if (amount < 0) this.#onGround = true
    } else {
      p[axis] =
        amount > 0
          ? Math.floor(p[axis] + HALF) - HALF - 1e-4
          : Math.floor(p[axis] - HALF) + 1 + HALF + 1e-4
    }
    this.#velocity[axis] = 0
  }

  #collides(p: Vector3): boolean {
    for (let y = Math.floor(p.y - EYE); y <= Math.floor(p.y + HEAD - 1e-6); y++) {
      for (let z = Math.floor(p.z - HALF); z <= Math.floor(p.z + HALF - 1e-6); z++) {
        for (let x = Math.floor(p.x - HALF); x <= Math.floor(p.x + HALF - 1e-6); x++) {
          if (this.#solidAt(x, y, z)) return true
        }
      }
    }
    return false
  }

  #solidAt(x: number, y: number, z: number): boolean {
    const id = this.block(Math.floor(x), Math.floor(y), Math.floor(z))
    return id !== 0 && id !== 9
  }

  #column(cx: number, cz: number): Column {
    const key = `${cx},${cz}`
    let column = this.#columns.get(key)
    if (column) return column
    const heights = new Int16Array(PAD * PAD)
    let min = Infinity
    let max = -Infinity
    for (let z = -1; z <= CHUNK; z++) {
      for (let x = -1; x <= CHUNK; x++) {
        const h = height(cx * CHUNK + x, cz * CHUNK + z)
        heights[x + 1 + (z + 1) * PAD] = h
        min = Math.min(min, h)
        max = Math.max(max, h)
      }
    }
    column = { heights, min, max }
    this.#columns.set(key, column)
    return column
  }

  /** Keep chunks within RADIUS of the camera, drop the ones past it. */
  #stream(): void {
    const p = this.#camera.position
    const ccx = floorDiv(p.x)
    const ccz = floorDiv(p.z)
    const center = `${ccx},${ccz}`
    if (center === this.#center) return
    this.#center = center
    const wanted = new Set<string>()
    for (let dz = -RADIUS; dz <= RADIUS; dz++) {
      for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        if (dx * dx + dz * dz > RADIUS * RADIUS) continue
        const cx = ccx + dx
        const cz = ccz + dz
        if (cx < 0 || cz < 0 || cx * CHUNK >= WORLD.x || cz * CHUNK >= WORLD.z) continue
        const column = this.#column(cx, cz)
        const low = Math.min(column.min, WATER) - 1
        const high = Math.max(column.max, WATER) + 1
        for (let cy = 0; cy * CHUNK < WORLD.y; cy++) {
          const key = key3(cx, cy, cz)
          const surface = cy * CHUNK <= high && (cy + 1) * CHUNK > low
          if (!surface && !this.#edits.has(key)) continue
          wanted.add(key)
          if (!this.#chunks.has(key)) {
            const chunk: Chunk = {
              key,
              cx,
              cy,
              cz,
              mesh: undefined,
              dirty: true,
              triangles: 0,
              resident: false,
            }
            this.#chunks.set(key, chunk)
          }
        }
      }
    }
    for (const [key, chunk] of this.#chunks) {
      if (wanted.has(key)) continue
      if (chunk.mesh) {
        this.group.remove(chunk.mesh)
        chunk.mesh.geometry.dispose()
      }
      this.#chunks.delete(key)
      this.onUnload?.(key)
    }
    for (const key of this.#columns.keys()) {
      const [cx, cz] = key.split(",").map(Number) as [number, number]
      if (Math.abs(cx - ccx) > RADIUS + 2 || Math.abs(cz - ccz) > RADIUS + 2)
        this.#columns.delete(key)
    }
    this.#requeue()
  }

  #virtual = true

  /** Whether resident chunks are left to the virtualized path (V toggles it, to compare). */
  get virtual(): boolean {
    return this.#virtual
  }

  set virtual(on: boolean) {
    this.#virtual = on
    for (const chunk of this.#chunks.values())
      if (chunk.mesh) chunk.mesh.visible = !(on && chunk.resident)
  }

  /** Mark `key`'s DAG as in (or out of) the GPU arena; its greedy mesh hides while it is in. */
  setResident(key: string, resident: boolean): void {
    const chunk = this.#chunks.get(key)
    if (!chunk) return
    chunk.resident = resident
    if (resident) this.onChunk?.(key, "resident")
    if (chunk.mesh) chunk.mesh.visible = !(this.#virtual && resident)
  }

  /** Build every loaded chunk again, e.g. so a newly set onVolume sees them all. */
  remeshAll(): void {
    for (const chunk of this.#chunks.values()) chunk.dirty = true
    this.#requeue()
  }

  #requeue(): void {
    const p = this.#camera.position
    const distance = (c: Chunk): number =>
      (c.cx * CHUNK + 16 - p.x) ** 2 +
      (c.cy * CHUNK + 16 - p.y) ** 2 +
      (c.cz * CHUNK + 16 - p.z) ** 2
    this.#queue = [...this.#chunks.values()]
      .filter((c) => c.dirty)
      .toSorted((a, b) => distance(a) - distance(b))
  }

  #dirty(cx: number, cy: number, cz: number): void {
    const chunk = this.#chunks.get(key3(cx, cy, cz))
    if (chunk && !chunk.dirty) {
      chunk.dirty = true
      this.#queue.unshift(chunk)
      this.onChunk?.(chunk.key, "dirty")
    } else if (!chunk && this.#edits.has(key3(cx, cy, cz))) {
      // An edit in a chunk that had no surface (a tower in the sky): stream it in.
      this.#center = ""
    }
  }

  #meshSome(): void {
    let budget = MESH_BUDGET
    while (budget > 0 && this.#queue.length > 0) {
      const chunk = this.#queue.shift()!
      if (!chunk.dirty || this.#chunks.get(chunk.key) !== chunk) continue
      this.#build(chunk)
      budget--
    }
  }

  #build(chunk: Chunk): void {
    chunk.dirty = false
    const volume = new Uint8Array(PAD * PAD * PAD)
    const column = this.#column(chunk.cx, chunk.cz)
    const y0 = chunk.cy * CHUNK
    for (let z = -1; z <= CHUNK; z++) {
      for (let x = -1; x <= CHUNK; x++) {
        const h = column.heights[x + 1 + (z + 1) * PAD]!
        for (let y = -1; y <= CHUNK; y++)
          volume[padIndex(x, y, z)] = y0 + y < 0 ? 3 : generated(y0 + y, h)
      }
    }
    // The edits of this chunk and of the neighbours whose blocks touch its border.
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const blocks = this.#edits.get(key3(chunk.cx + dx, chunk.cy + dy, chunk.cz + dz))
          if (!blocks) continue
          for (const [index, id] of blocks) {
            const x = (index % CHUNK) + dx * CHUNK
            const y = (Math.floor(index / CHUNK) % CHUNK) + dy * CHUNK
            const z = Math.floor(index / CHUNK / CHUNK) + dz * CHUNK
            if (x >= -1 && x <= CHUNK && y >= -1 && y <= CHUNK && z >= -1 && z <= CHUNK)
              volume[padIndex(x, y, z)] = id
          }
        }
      }
    }
    const built = meshChunk(volume)
    if (this.onVolume) {
      const center = new Vector3((chunk.cx + 0.5) * CHUNK, y0 + CHUNK / 2, (chunk.cz + 0.5) * CHUNK)
      this.onVolume(chunk.key, volume, () => -this.#camera.position.distanceTo(center), [
        chunk.cx * CHUNK,
        y0,
        chunk.cz * CHUNK,
      ])
    }
    if (chunk.mesh) {
      this.group.remove(chunk.mesh)
      chunk.mesh.geometry.dispose()
      chunk.mesh = undefined
    }
    chunk.triangles = built.triangles
    this.onChunk?.(chunk.key, "meshed")
    if (built.triangles === 0) return
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new BufferAttribute(built.positions, 3))
    geometry.setAttribute("color", new BufferAttribute(built.colors, 3))
    geometry.setAttribute("uv", new BufferAttribute(built.uvs, 2))
    geometry.setAttribute("tile", new BufferAttribute(built.tiles, 1))
    geometry.setIndex(new BufferAttribute(built.indices, 1))
    geometry.computeBoundingSphere()
    const mesh = new Mesh(geometry, this.#material)
    mesh.position.set(chunk.cx * CHUNK, y0, chunk.cz * CHUNK)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    mesh.visible = !(this.#virtual && chunk.resident)
    chunk.mesh = mesh
    this.group.add(mesh)
  }

  /** The block under the crosshair: a voxel walk (Amanatides & Woo) along the view ray. */
  #pick(): void {
    const origin = this.#camera.position
    const dir = new Vector3(0, 0, -1).applyEuler(this.#camera.rotation)
    let x = Math.floor(origin.x)
    let y = Math.floor(origin.y)
    let z = Math.floor(origin.z)
    const step = [Math.sign(dir.x), Math.sign(dir.y), Math.sign(dir.z)]
    const delta = [Math.abs(1 / dir.x), Math.abs(1 / dir.y), Math.abs(1 / dir.z)]
    const t = [
      next(origin.x, dir.x, step[0]!),
      next(origin.y, dir.y, step[1]!),
      next(origin.z, dir.z, step[2]!),
    ]
    let prev: [number, number, number] = [x, y, z]
    this.#target = undefined
    for (let travelled = 0; travelled <= REACH;) {
      const id = this.block(x, y, z)
      if (id !== 0 && id !== 9) {
        this.#target = { hit: [x, y, z], prev }
        break
      }
      prev = [x, y, z]
      const axis = t[0]! < t[1]! ? (t[0]! < t[2]! ? 0 : 2) : t[1]! < t[2]! ? 1 : 2
      travelled = t[axis]!
      t[axis]! += delta[axis]!
      if (axis === 0) x += step[0]!
      else if (axis === 1) y += step[1]!
      else z += step[2]!
    }
    this.#highlight.visible = this.canEdit && this.#target !== undefined
    if (this.#target)
      this.#highlight.position.set(
        this.#target.hit[0] + 0.5,
        this.#target.hit[1] + 0.5,
        this.#target.hit[2] + 0.5,
      )
  }

  #moveAvatars(delta: number): void {
    const k = 1 - Math.exp(-delta * 12)
    for (const { mesh, target } of this.#avatars.values()) {
      mesh.position.x += (target.x - mesh.position.x) * k
      mesh.position.y += (target.y - mesh.position.y) * k
      mesh.position.z += (target.z - mesh.position.z) * k
      mesh.rotation.y = target.yaw
      mesh.visible = mesh.position.distanceTo(this.#camera.position) > NEAR_AVATAR
    }
  }
}

/** Distance along the ray to the first grid line on one axis. */
function next(origin: number, dir: number, step: number): number {
  return (step > 0 ? Math.floor(origin) + 1 - origin : origin - Math.floor(origin)) / Math.abs(dir)
}

export function localIndex(x: number, y: number, z: number): number {
  return (x % CHUNK) + CHUNK * ((y % CHUNK) + CHUNK * (z % CHUNK))
}

function makeAvatar(id: number): Group {
  const color = new Color().setHSL((((id * 0.618) % 1) + 1) % 1, 0.65, 0.55)
  const group = new Group()
  const body = new Mesh(new BoxGeometry(0.6, 1.2, 0.4), new MeshBasicMaterial({ color }))
  body.position.y = -1
  const head = new Mesh(
    new BoxGeometry(0.5, 0.5, 0.5),
    new MeshBasicMaterial({ color: color.clone().offsetHSL(0, 0, 0.15) }),
  )
  const visor = new Mesh(
    new BoxGeometry(0.4, 0.12, 0.05),
    new MeshBasicMaterial({ color: "#14161c" }),
  )
  visor.position.set(0, 0.05, -0.26)
  group.add(body, head, visor)
  return group
}
