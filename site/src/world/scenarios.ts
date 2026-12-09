// The five benchmark scenarios on the landing page. Each one drives the live
// world for a fixed script and returns a JSON report. Loaded on the first
// click of a scenario button.
import { LoroDoc } from "loro-crdt/web"
import type { BlockEdit, Pose, RoomName } from "../../worker/protocol.ts"
import {
  converged,
  EditLatency,
  type EditArea,
  flightPose,
  type Progress,
  SimEditors,
  START,
  startPose,
} from "./bench.ts"
import type { VoxelWorld } from "./engine.ts"
import { frameReport, type FrameClock, Gauge, summarize, type Summary } from "./measure.ts"
import { blocksOf, loadLoro, Net } from "./net.ts"
import { height, WATER } from "./terrain.ts"

export const SCENARIOS = [
  { name: "cold-join", title: "Cold Join", seconds: 0 },
  { name: "burst-edit", title: "Burst Edit", seconds: 20 },
  { name: "flight-stream", title: "Flight + Stream", seconds: 30 },
  { name: "steady-state", title: "Steady State", seconds: 30 },
  { name: "reconnect", title: "Reconnect", seconds: 30 },
  { name: "tiga-stress", title: "Tiga Stress", seconds: 75 },
] as const

export type ScenarioName = (typeof SCENARIOS)[number]["name"]

/** One reading of the world, taken a few times a second. */
export interface Snapshot extends Progress {
  /** Greedy-mesh triangles on screen. */
  greedyTriangles: number
  /** Cluster triangles the virtualized path drew last frame. */
  clusterTriangles: number
  /** Full-detail triangles of every chunk with a DAG. */
  sourceTriangles: number
  clusters: number
  arenaBytes: number
  arenaCapacity: number
  rejected: number
  cancelled: number
  bytesIn: number
  bytesOut: number
}

/** The controller from stress.jsx (createStress). */
export interface StressController {
  set(mode: {
    kind: "off" | "reactive" | "churn" | "async"
    items?: number[]
    imperative?: boolean
    step?: () => void
  }): void
  setItems(items: number[]): void
  updates: number[]
  settled: number[]
  errors: number
  mounted: number
  center: { x: number; y: number; z: number }
  group: unknown
  memory(): { geometries: number; textures: number } | undefined
}

export interface BenchHost {
  world: VoxelWorld
  clock: FrameClock
  snapshot(): Snapshot
  /** Start the DAG workers and the arena (what Play does), without joining. */
  start(): Promise<void>
  /** Join the current room without locking the pointer; resolves once open. */
  join(): Promise<Net>
  net(): Net | undefined
  room(): RoomName
  players(): number
  /** Called every frame before the world moves, while set. */
  drive: ((seconds: number) => void) | undefined
  /** Listeners for the main connection's catch-up after a (re)connect. */
  synced: Set<(sync: { ms: number; bytes: number; snapshot: boolean }) => void>
  adapter(): string
  virtualAvailable(): boolean
  occlusion(): boolean
  stress: StressController
  /** stress.jsx's imperative twin of the async case. */
  imperativeAsync(ids: number[]): Promise<{ settled: number[]; errors: number; clear(): void }>
}

export interface RunOptions {
  signal: AbortSignal
  /** A line for the HUD while the scenario runs. */
  progress(text: string): void
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

const round = (n: number, digits = 2): number => Number(n.toFixed(digits))

function rounded(s: Summary): Summary {
  return {
    n: s.n,
    mean: round(s.mean),
    p50: round(s.p50),
    p95: round(s.p95),
    p99: round(s.p99),
    max: round(s.max),
  }
}

/**
 * Samples the world four times a second while a scenario runs: pipeline
 * occupancy, queues, and the share of source triangles on screen.
 */
class Watch {
  inFlight = new Gauge()
  dagQueued = new Gauge()
  pending = new Gauge()
  activePercent = new Gauge()
  drawnTriangles = new Gauge()
  readonly first: Snapshot
  last: Snapshot
  #timer: ReturnType<typeof setInterval>
  hidden = false
  #onHidden = (): void => {
    if (document.hidden) this.hidden = true
  }

  constructor(private readonly host: BenchHost) {
    this.first = this.last = host.snapshot()
    this.#timer = setInterval(() => this.sample(), 250)
    document.addEventListener("visibilitychange", this.#onHidden)
  }

  sample(): Snapshot {
    const s = this.host.snapshot()
    this.last = s
    this.inFlight.add(s.dagInFlight)
    this.dagQueued.add(s.dagQueued)
    this.pending.add(s.pending)
    const drawn = (s.virtual ? s.clusterTriangles : 0) + s.greedyTriangles
    this.drawnTriangles.add(drawn)
    if (s.sourceTriangles > 0) this.activePercent.add((100 * drawn) / s.sourceTriangles)
    return s
  }

  stop(): Record<string, unknown> {
    clearInterval(this.#timer)
    document.removeEventListener("visibilitychange", this.#onHidden)
    const s = this.sample()
    return {
      pipeline: {
        dagInFlightMean: round(this.inFlight.mean),
        dagInFlightPeak: this.inFlight.peak,
        dagQueuedPeak: this.dagQueued.peak,
        meshPendingPeak: this.pending.peak,
        cancelled: s.cancelled - this.first.cancelled,
        arenaRejected: s.rejected - this.first.rejected,
      },
      triangles: {
        drawnMean: Math.round(this.drawnTriangles.mean),
        sourceAtEnd: s.sourceTriangles,
        activePercentMean: round(this.activePercent.mean, 3),
      },
      memory: { arenaBytes: s.arenaBytes, arenaCapacity: s.arenaCapacity, clusters: s.clusters },
      loro: { bytesIn: s.bytesIn - this.first.bytesIn, bytesOut: s.bytesOut - this.first.bytesOut },
      hidden: this.hidden,
    }
  }
}

/** Wait until the world has caught up (several readings in a row), or `limitMs` passes. */
async function settle(host: BenchHost, signal: AbortSignal, limitMs = 30_000): Promise<number> {
  const start = performance.now()
  let streak = 0
  while (performance.now() - start < limitMs) {
    const s = host.snapshot()
    streak = s.meshed > 0 && converged(s) ? streak + 1 : 0
    if (streak >= 4) return performance.now() - start
    await sleep(100, signal)
  }
  return -1
}

function header(host: BenchHost, name: ScenarioName): Record<string, unknown> {
  return {
    scenario: name,
    format: 1,
    startedAt: new Date().toISOString(),
    adapter: host.adapter(),
    userAgent: navigator.userAgent,
    screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
    renderer: host.virtualAvailable()
      ? host.snapshot().virtual
        ? "virtualized"
        : "greedy (virtualized switched off)"
      : "fallback: greedy meshes",
    occlusion: host.occlusion(),
    room: host.room(),
    online: host.net()?.open ? host.players() : 0,
  }
}

/** Fly to the start pose and hold the camera there. */
function holdStart(host: BenchHost): Pose {
  const pose = startPose()
  host.world.flying = true
  host.world.keys.clear()
  host.drive = () => host.world.place(pose)
  return pose
}

/**
 * Run simulated editors in `area()` every 100 ms for `seconds`, feeding their
 * blocks to the world. Afterwards the world goes back to the room's blocks.
 */
async function simulate(
  host: BenchHost,
  editors: number,
  rate: number,
  seconds: number,
  area: () => EditArea,
  { signal, progress }: RunOptions,
  label: string,
): Promise<Record<string, unknown>> {
  await loadLoro()
  const sim = new SimEditors(LoroDoc, editors, rate, 42)
  const latency = new EditLatency()
  const previous = host.world.onChunk
  host.world.onChunk = (key, event) => {
    previous?.(key, event)
    latency.event(key, event)
  }
  const merges: number[] = []
  const start = performance.now()
  try {
    while (performance.now() - start < seconds * 1000) {
      const tick = sim.step(0.1, area())
      merges.push(tick.mergeMs)
      host.world.setBlocks(tick.changes)
      progress(
        `${label} · ${((performance.now() - start) / 1000).toFixed(0)}/${seconds} s · ${sim.edits} edits`,
      )
      await sleep(100, signal)
    }
    // Let the last edits reach the screen before reading latencies.
    await settle(host, signal, 10_000)
  } finally {
    host.world.onChunk = previous
    const net = host.net()
    host.world.replaceBlocks(net ? blocksOf(net.doc) : [])
  }
  return {
    editors,
    editsPerSecondPerEditor: rate,
    edits: sim.edits,
    loroUpdateBytes: sim.bytes,
    loroBytesPerEdit: round(sim.bytes / Math.max(1, sim.edits)),
    mergeMs: rounded(summarize(merges)),
    editToMeshMs: rounded(summarize(latency.meshed)),
    editToResidentMs: rounded(summarize(latency.resident)),
  }
}

async function timed<T>(
  host: BenchHost,
  name: ScenarioName,
  run: () => Promise<T>,
): Promise<Record<string, unknown>> {
  const head = header(host, name)
  const watch = new Watch(host)
  const recording = host.clock.record()
  const start = performance.now()
  let body: T
  try {
    body = await run()
  } finally {
    host.drive = undefined
    host.world.flying = false
  }
  const frames = frameReport(recording.stop())
  return {
    ...head,
    durationMs: Math.round(performance.now() - start),
    frames: {
      ...frames,
      fps: round(frames.fps, 1),
      interval: rounded(frames.interval),
      cpu: rounded(frames.cpu),
      gpu: frames.gpu && rounded(frames.gpu),
    },
    ...watch.stop(),
    result: body,
  }
}

/** Cold Join: measured from navigation start, after a reload with ?bench=cold-join. */
export async function coldJoin(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  const { signal, progress } = options
  return timed(host, "cold-join", async () => {
    const marks: Record<string, number> = { scriptStart: round(performance.now(), 1) }
    const errors: string[] = []
    holdStart(host)
    const synced = new Promise<{ ms: number; bytes: number; snapshot: boolean }>((resolve) => {
      const once = (s: { ms: number; bytes: number; snapshot: boolean }): void => {
        host.synced.delete(once)
        resolve(s)
      }
      host.synced.add(once)
    })
    progress("Cold Join · loading")
    const started = host.start().then(() => (marks.workersReady = round(performance.now(), 1)))
    const joined = host
      .join()
      .then(() => (marks.roomOpen = round(performance.now(), 1)))
      .catch((error: unknown) => errors.push(String(error)))
    const firstChunk = (async () => {
      while (host.snapshot().meshed === 0) await sleep(16, signal)
      marks.firstChunk = round(performance.now(), 1)
    })()
    await Promise.all([started, firstChunk])
    progress("Cold Join · converging")
    await joined
    const sync = await Promise.race([synced, sleep(15_000, signal).then(() => undefined)])
    const settleMs = await settle(host, signal, 60_000)
    marks.converged = settleMs < 0 ? -1 : round(performance.now(), 1)
    return {
      note: "milliseconds since navigation start",
      marks,
      errors,
      catchUp: sync ? { ms: round(sync.ms, 1), bytes: sync.bytes, snapshot: sync.snapshot } : null,
    }
  })
}

export async function burstEdit(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  await host.start()
  const pose = holdStart(host)
  await settle(host, options.signal)
  return timed(host, "burst-edit", () =>
    // 30 editors on one 24×24 patch in front of the camera.
    simulate(
      host,
      30,
      4,
      20,
      () => ({ x: pose.x + 16, z: pose.z, radius: 12 }),
      options,
      "Burst Edit",
    ),
  )
}

export async function flightStream(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  await host.start()
  holdStart(host)
  await settle(host, options.signal)
  let t = 0
  return timed(host, "flight-stream", async () => {
    host.drive = (seconds) => {
      t += seconds
      host.world.place(flightPose(t))
    }
    // 10 editors 48 blocks ahead of the camera, moving with it.
    return simulate(
      host,
      10,
      4,
      30,
      () => {
        const p = flightPose(t)
        return { x: p.x + 48, z: p.z, radius: 12 }
      },
      options,
      "Flight + Stream",
    )
  })
}

export async function steadyState(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  await host.start()
  holdStart(host)
  await settle(host, options.signal)
  return timed(host, "steady-state", () =>
    // The camera holds still; 10 editors work 160 blocks behind it.
    simulate(
      host,
      10,
      4,
      30,
      () => ({ x: START.x - 160, z: START.z, radius: 12 }),
      options,
      "Steady State",
    ),
  )
}

/**
 * Reconnect: the main connection drops for 30 s while a second connection
 * from this tab places blocks in the room, then it comes back and catches
 * up. The helper removes its blocks at the end, so the room ends as it began.
 */
export async function reconnect(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  const { signal, progress } = options
  await host.start()
  const main = host.net()?.open ? host.net()! : await host.join()
  const pose = holdStart(host)
  await settle(host, signal)
  return timed(host, "reconnect", async () => {
    const placed: BlockEdit[] = []
    let ghost: Net | undefined
    try {
      main.disconnect()
      progress("Reconnect · offline, a helper edits the room")
      let role: string | undefined
      ghost = await Net.join(host.room(), {
        status() {},
        welcome: (w) => (role = w.role),
        blocks() {},
        replaced() {},
        pose() {},
        leave() {},
        notice() {},
      })
      const offlineAt = performance.now()
      for (let i = 0; performance.now() - offlineAt < 30_000; i++) {
        if (role === "player") {
          // A 6×6 tower, two blocks a tick, 20 blocks ahead of the camera.
          for (let k = 0; k < 2; k++) {
            const n = placed.length
            const x = Math.floor(pose.x) + 20 + (n % 6)
            const z = Math.floor(pose.z) - 3 + (Math.floor(n / 6) % 6)
            const y = Math.max(height(x, z), WATER) + 1 + Math.floor(n / 36)
            const edit = { x, y, z, id: 8 }
            placed.push(edit)
            ghost.edit(edit)
          }
        }
        ghost.flush(performance.now(), undefined)
        progress(
          `Reconnect · offline ${((performance.now() - offlineAt) / 1000).toFixed(0)}/30 s · helper placed ${placed.length}`,
        )
        await sleep(250, signal)
      }
      if (role !== "player") throw new Error("the room is full: the helper could not edit")
      ghost.flush(performance.now(), undefined)
      await sleep(500, signal)

      progress("Reconnect · catching up")
      const latency = new EditLatency()
      const previous = host.world.onChunk
      host.world.onChunk = (key, event) => {
        previous?.(key, event)
        latency.event(key, event)
      }
      const synced = new Promise<{ ms: number; bytes: number; snapshot: boolean }>((resolve) => {
        const once = (s: { ms: number; bytes: number; snapshot: boolean }): void => {
          host.synced.delete(once)
          resolve(s)
        }
        host.synced.add(once)
      })
      const back = performance.now()
      main.connect()
      const sync = await Promise.race([synced, sleep(15_000, signal).then(() => undefined)])
      const settleMs = await settle(host, signal, 20_000)
      host.world.onChunk = previous
      return {
        offlineMs: 30_000,
        helperEdits: placed.length,
        catchUp: sync
          ? { ms: round(sync.ms, 1), bytes: sync.bytes, snapshot: sync.snapshot }
          : null,
        reconnectToConvergedMs: settleMs < 0 ? -1 : round(performance.now() - back, 1),
        chunksRemeshed: latency.meshed.length,
        editToMeshMs: rounded(summarize(latency.meshed)),
        editToResidentMs: rounded(summarize(latency.resident)),
      }
    } finally {
      if (!main.open) main.connect()
      if (ghost) {
        // Take the tower down again, a message per tick within the edit bucket.
        const g = ghost
        const removals = placed.map((e) => ({ ...e, id: 0 }))
        for (const edit of removals) g.edit(edit)
        for (let i = 0; i <= Math.ceil(removals.length / 64); i++) {
          g.flush(performance.now(), undefined)
          await new Promise((r) => setTimeout(r, 200))
        }
        g.dispose()
      }
    }
  })
}

/**
 * Tiga Stress: the same scene work through Tiga JSX and through plain three.js
 * calls. Reactive props on thousands of meshes, a keyed <For> that mounts and
 * unmounts every frame, and per-chunk async loads under <Loading> and
 * <Errored>. All local: nothing reaches the room.
 */
export async function tigaStress(
  host: BenchHost,
  options: RunOptions,
): Promise<Record<string, unknown>> {
  const { signal, progress } = options
  await host.start()
  const pose = holdStart(host)
  await settle(host, signal)
  const s = host.stress
  s.center = { x: pose.x, y: pose.y - 1, z: pose.z }

  async function phase(
    label: string,
    mode: Parameters<StressController["set"]>[0],
    seconds: number,
  ): Promise<Record<string, unknown>> {
    progress(`Tiga Stress · ${label}`)
    const before = s.memory()
    s.set(mode)
    const recording = host.clock.record()
    await sleep(seconds * 1000, signal)
    const frames = frameReport(recording.stop())
    const updates = summarize(s.updates)
    const mounted = s.mounted
    s.set({ kind: "off" })
    // Tiga disposes a removed subtree one microtask later; give it a few frames.
    await sleep(300, signal)
    const after = s.memory()
    return {
      phase: label,
      fps: round(frames.fps, 1),
      frameP95: round(frames.interval.p95),
      cpuP50: round(frames.cpu.p50),
      hitches: frames.hitches,
      updateMs: rounded(updates),
      ...(mode.kind === "churn" ? { mounted, mountsPerSecond: Math.round(mounted / seconds) } : {}),
      geometryLeak: before && after ? after.geometries - before.geometries : null,
    }
  }

  return timed(host, "tiga-stress", async () => {
    const reactive: Array<Record<string, unknown>> = []
    for (const n of [1000, 5000, 10_000]) {
      const items = Array.from({ length: n }, (_, i) => i)
      reactive.push(await phase(`reactive ${n} JSX`, { kind: "reactive", items }, 4))
      reactive.push(
        await phase(`reactive ${n} imperative`, { kind: "reactive", items, imperative: true }, 4),
      )
    }

    const churn: Array<Record<string, unknown>> = []
    for (const imperative of [false, true]) {
      let next = 0
      const live = Array.from({ length: 2000 }, () => next++)
      const step = (): void => {
        live.splice(0, 100)
        for (let i = 0; i < 100; i++) live.push(next++)
        s.setItems([...live])
      }
      churn.push(
        await phase(
          `churn 2000 live, 100 swapped a frame, ${imperative ? "imperative" : "JSX"}`,
          { kind: "churn", items: [...live], step, imperative },
          6,
        ),
      )
    }

    // 500 chunks at once; 1 in 20 fails on purpose.
    const ids = Array.from({ length: 500 }, (_, i) => i)
    progress("Tiga Stress · async JSX (<Loading> + <Errored>)")
    const before = s.memory()
    const start = performance.now()
    s.set({ kind: "async", items: ids })
    while (s.settled.length + s.errors < ids.length && performance.now() - start < 15_000)
      await sleep(16, signal)
    const jsx = {
      allSettledMs: round(performance.now() - start, 1),
      settleMs: rounded(summarize(s.settled)),
      loaded: s.settled.length,
      errorsCaught: s.errors,
    }
    s.set({ kind: "off" })
    await sleep(300, signal)
    const jsxLeak = before && s.memory() ? s.memory()!.geometries - before.geometries : null
    progress("Tiga Stress · async imperative")
    const plainStart = performance.now()
    const plain = await host.imperativeAsync(ids)
    const imperative = {
      allSettledMs: round(performance.now() - plainStart, 1),
      settleMs: rounded(summarize(plain.settled)),
      loaded: plain.settled.length,
      errorsCaught: plain.errors,
    }
    plain.clear()
    return {
      reactive,
      churn,
      async: { chunks: ids.length, jsx: { ...jsx, geometryLeak: jsxLeak }, imperative },
    }
  })
}

export const RUN: Record<
  ScenarioName,
  (host: BenchHost, options: RunOptions) => Promise<Record<string, unknown>>
> = {
  "cold-join": coldJoin,
  "burst-edit": burstEdit,
  "flight-stream": flightStream,
  "steady-state": steadyState,
  reconnect,
  "tiga-stress": tigaStress,
}
