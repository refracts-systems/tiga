// The Promise pipeline that streams chunks in: generate → build DAG (worker)
// → upload → resident. Each stage is a Lane with its own concurrency limit,
// and uploads also take bytes from a Budget, so the GPU queue never holds
// more than a set amount in flight.
//
// Priority is a function read when a job leaves the queue, not a number fixed
// when it entered: the camera keeps moving, and the nearest chunk now is not
// the nearest chunk of a second ago. Every job takes an AbortSignal; aborting
// drops a queued job at once and tells a running one to stop.

export interface LaneStats {
  queued: number
  running: number
  /** Most jobs running at once since the last reset. */
  peak: number
  done: number
  cancelled: number
  failed: number
}

interface Entry {
  priority: () => number
  start: () => void
}

const aborted = (signal: AbortSignal | undefined): unknown =>
  signal?.reason ?? new DOMException("The job was cancelled.", "AbortError")

/** One pipeline stage: runs at most `limit` jobs at once, highest priority first. */
export class Lane {
  readonly name: string
  readonly limit: number
  #queue: Entry[] = []
  #stats: LaneStats = { queued: 0, running: 0, peak: 0, done: 0, cancelled: 0, failed: 0 }

  constructor(name: string, limit: number) {
    this.name = name
    this.limit = limit
  }

  get stats(): LaneStats {
    return { ...this.#stats, queued: this.#queue.length }
  }

  resetPeak(): void {
    this.#stats.peak = this.#stats.running
  }

  /** Run `job` when a slot is free and nothing queued ranks higher. Higher priority runs first. */
  run<T>(
    job: (signal: AbortSignal) => Promise<T>,
    priority: () => number = () => 0,
    signal?: AbortSignal,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        this.#stats.cancelled++
        reject(aborted(signal))
        return
      }
      const onAbort = (): void => {
        const at = this.#queue.indexOf(entry)
        if (at >= 0) {
          this.#queue.splice(at, 1)
          this.#stats.cancelled++
          reject(aborted(signal))
        }
      }
      const entry: Entry = {
        priority,
        start: () => {
          signal?.removeEventListener("abort", onAbort)
          this.#stats.running++
          this.#stats.peak = Math.max(this.#stats.peak, this.#stats.running)
          const controller = new AbortController()
          const forward = (): void => controller.abort(aborted(signal))
          signal?.addEventListener("abort", forward, { once: true })
          job(controller.signal)
            .then(
              (value) => {
                this.#stats.done++
                resolve(value)
              },
              (error: unknown) => {
                if (signal?.aborted) this.#stats.cancelled++
                else this.#stats.failed++
                reject(error)
              },
            )
            .finally(() => {
              signal?.removeEventListener("abort", forward)
              this.#stats.running--
              this.#pump()
            })
        },
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      this.#queue.push(entry)
      this.#pump()
    })
  }

  #pump(): void {
    while (this.#stats.running < this.limit && this.#queue.length > 0) {
      let best = 0
      let rank = this.#queue[0]!.priority()
      for (let i = 1; i < this.#queue.length; i++) {
        const p = this.#queue[i]!.priority()
        if (p > rank) {
          best = i
          rank = p
        }
      }
      const [entry] = this.#queue.splice(best, 1)
      entry!.start()
    }
  }
}

/**
 * A byte budget: `acquire` waits until the bytes fit, `release` gives them
 * back. A request bigger than the whole budget still runs once nothing else
 * holds any, so one huge chunk cannot stall the pipeline.
 */
export class Budget {
  readonly capacity: number
  #used = 0
  #peak = 0
  #waiting: { bytes: number; grant: () => void }[] = []

  constructor(capacity: number) {
    this.capacity = capacity
  }

  get used(): number {
    return this.#used
  }

  get peak(): number {
    return this.#peak
  }

  get waiting(): number {
    return this.#waiting.length
  }

  acquire(bytes: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(aborted(signal))
    if (this.#waiting.length === 0 && this.#fits(bytes)) {
      this.#take(bytes)
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        bytes,
        grant: () => {
          signal?.removeEventListener("abort", onAbort)
          this.#take(bytes)
          resolve()
        },
      }
      const onAbort = (): void => {
        const at = this.#waiting.indexOf(waiter)
        if (at >= 0) this.#waiting.splice(at, 1)
        reject(aborted(signal))
        this.#grant()
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      this.#waiting.push(waiter)
    })
  }

  release(bytes: number): void {
    this.#used = Math.max(0, this.#used - bytes)
    this.#grant()
  }

  #fits(bytes: number): boolean {
    return this.#used === 0 || this.#used + bytes <= this.capacity
  }

  #take(bytes: number): void {
    this.#used += bytes
    this.#peak = Math.max(this.#peak, this.#used)
  }

  /** First come, first served: a big waiter at the head is not overtaken by small ones. */
  #grant(): void {
    while (this.#waiting.length > 0 && this.#fits(this.#waiting[0]!.bytes))
      this.#waiting.shift()!.grant()
  }
}

export interface StreamSteps<Volume, Built> {
  generate: (signal: AbortSignal) => Promise<Volume>
  build: (volume: Volume, signal: AbortSignal) => Promise<Built>
  bytes: (built: Built) => number
  /** Write to the GPU; resolves when the GPU has finished with the upload (onSubmittedWorkDone). */
  upload: (built: Built, signal: AbortSignal) => Promise<void>
}

export interface Stream {
  generate: Lane
  build: Lane
  upload: Lane
  budget: Budget
}

export function createStream(limits: {
  generate: number
  build: number
  upload: number
  bytes: number
}): Stream {
  return {
    generate: new Lane("generate", limits.generate),
    build: new Lane("build", limits.build),
    upload: new Lane("upload", limits.upload),
    budget: new Budget(limits.bytes),
  }
}

/** Take one chunk through every stage. The budget is held from before the upload until the GPU is done with it. */
export async function streamChunk<Volume, Built>(
  stream: Stream,
  steps: StreamSteps<Volume, Built>,
  priority: () => number,
  signal?: AbortSignal,
): Promise<Built> {
  const volume = await stream.generate.run(steps.generate, priority, signal)
  const built = await stream.build.run((s) => steps.build(volume, s), priority, signal)
  // A build cannot always stop midway (a worker runs to the end); its result is dropped here.
  signal?.throwIfAborted()
  const bytes = steps.bytes(built)
  await stream.budget.acquire(bytes, signal)
  try {
    await stream.upload.run((s) => steps.upload(built, s), priority, signal)
  } finally {
    stream.budget.release(bytes)
  }
  return built
}
