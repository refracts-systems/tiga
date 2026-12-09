// A fixed pool of DAG workers fed by the chunk pipeline. The build Lane's
// limit equals the pool size, so a free worker is always there when a job
// starts. A worker cannot stop mid-build: an aborted job's result is thrown
// away when it arrives, and only then does the worker count as free.
import type { ClusterDag } from "./dag.ts"
import type { DagReply, DagRequest } from "./dag.worker.ts"
import { unpackDag } from "./packed.ts"
import { createStream, streamChunk, type Stream } from "./pipeline.ts"

export interface DagStats {
  /** Chunks with a DAG built for their current blocks. */
  chunks: number
  clusters: number
  /** Full-detail triangles across those chunks. */
  sourceTriangles: number
  /** Triangles if every chunk drew only its coarsest clusters. */
  coarsestTriangles: number
  /** Mean worker build time, milliseconds. */
  buildMs: number
  inFlight: number
  peakInFlight: number
  queued: number
  cancelled: number
  workers: number
}

interface Slot {
  worker: Worker
  busy: boolean
}

const newWorker = (): Worker =>
  new Worker(new URL("./dag.worker.ts", import.meta.url), { type: "module" })

export class DagPool {
  readonly size: number
  #slots: Slot[]
  #waiting = new Map<number, (reply: DagReply) => void>()
  #nextId = 1
  #stream: Stream
  #jobs = new Map<string, AbortController>()
  #built = new Map<string, { clusters: number; source: number; coarsest: number }>()
  #ms = 0
  #builds = 0
  /** A chunk's DAG is ready (and still wanted). */
  onBuilt: ((key: string, dag: ClusterDag) => void) | undefined

  constructor(
    size = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)),
    create = newWorker,
  ) {
    this.size = size
    this.#slots = Array.from({ length: size }, () => {
      const slot: Slot = { worker: create(), busy: false }
      slot.worker.addEventListener("message", (event: MessageEvent<DagReply>) => {
        slot.busy = false
        const done = this.#waiting.get(event.data.id)
        this.#waiting.delete(event.data.id)
        done?.(event.data)
      })
      return slot
    })
    // Generation happens on the main thread before this, and the upload stage
    // arrives with the virtualized renderer, so only the build lane does work yet.
    this.#stream = createStream({ generate: 4, build: size, upload: 4, bytes: 64 << 20 })
  }

  /** Build `key`'s DAG from `volume`, replacing any build of it still in flight. */
  submit(key: string, volume: Uint8Array, priority: () => number): void {
    this.#jobs.get(key)?.abort()
    const controller = new AbortController()
    this.#jobs.set(key, controller)
    streamChunk(
      this.#stream,
      {
        generate: () => Promise.resolve(volume),
        build: (v, signal) => this.#build(v, signal),
        bytes: () => 0,
        upload: () => Promise.resolve(),
      },
      priority,
      controller.signal,
    ).then(
      (dag) => {
        if (this.#jobs.get(key) === controller) this.#jobs.delete(key)
        const roots = dag.clusters.filter((c) => c.parentError === Infinity)
        this.#built.set(key, {
          clusters: dag.clusters.length,
          source: dag.sourceTriangles,
          coarsest: roots.reduce((n, c) => n + c.indices.length / 3, 0),
        })
        this.onBuilt?.(key, dag)
      },
      () => {
        if (this.#jobs.get(key) === controller) this.#jobs.delete(key)
      },
    )
  }

  /** `key` left the world: stop its build and forget its DAG. */
  drop(key: string): void {
    this.#jobs.get(key)?.abort()
    this.#jobs.delete(key)
    this.#built.delete(key)
  }

  stats(): DagStats {
    let clusters = 0
    let sourceTriangles = 0
    let coarsestTriangles = 0
    for (const b of this.#built.values()) {
      clusters += b.clusters
      sourceTriangles += b.source
      coarsestTriangles += b.coarsest
    }
    const lane = this.#stream.build.stats
    return {
      chunks: this.#built.size,
      clusters,
      sourceTriangles,
      coarsestTriangles,
      buildMs: this.#builds ? this.#ms / this.#builds : 0,
      inFlight: lane.running,
      peakInFlight: lane.peak,
      queued: this.#stream.generate.stats.queued + lane.queued,
      cancelled: lane.cancelled + this.#stream.generate.stats.cancelled,
      workers: this.size,
    }
  }

  dispose(): void {
    for (const job of this.#jobs.values()) job.abort()
    for (const slot of this.#slots) slot.worker.terminate()
    this.#waiting.clear()
  }

  #build(volume: Uint8Array, signal: AbortSignal): Promise<ClusterDag> {
    const slot = this.#slots.find((s) => !s.busy)
    if (!slot) return Promise.reject(new Error("no free DAG worker"))
    slot.busy = true
    const id = this.#nextId++
    return new Promise<ClusterDag>((resolve, reject) => {
      this.#waiting.set(id, (reply) => {
        this.#ms += reply.ms
        this.#builds++
        if (signal.aborted) reject(signal.reason)
        else if (reply.error || !reply.dag) reject(new Error(reply.error ?? "DAG build failed"))
        else resolve(unpackDag(reply.dag))
      })
      const request: DagRequest = { id, volume }
      slot.worker.postMessage(request, [volume.buffer])
    })
  }
}
