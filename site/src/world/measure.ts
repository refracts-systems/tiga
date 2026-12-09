// Frame timing for the HUD and the benchmark scenarios. summarize() follows
// benchmarks/r3f/src/grid.ts; the site keeps its own copy because it is a
// separate workspace package.

export interface Summary {
  n: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!
}

export function summarize(samples: readonly number[]): Summary {
  const sorted = samples.toSorted((a, b) => a - b)
  const total = samples.reduce((a, b) => a + b, 0)
  return {
    n: samples.length,
    mean: samples.length === 0 ? 0 : total / samples.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.length === 0 ? 0 : sorted[sorted.length - 1]!,
  }
}

/** A frame longer than this is a visible stall. */
export const HITCH_MS = 40

export interface FrameSample {
  /** Time since the previous frame. */
  interval: number
  /** JavaScript time inside this frame's requestAnimationFrame callbacks. */
  cpu: number
  /** GPU time of the render and compute passes, when timestamp queries exist. */
  gpu: number | undefined
}

/**
 * Collects one sample per animation frame. install() wraps
 * requestAnimationFrame so every callback of a frame adds to its CPU time;
 * the frame interval also waits on the GPU, so a frame whose CPU time is far
 * below its interval is GPU-bound.
 */
export class FrameClock {
  /** Every frame since start, for the HUD. */
  frames = 0
  hitches = 0
  gpu: number | undefined
  #time = -1
  #cpu = 0
  #recordings = new Set<FrameSample[]>()
  #installed = false

  install(): void {
    if (this.#installed) return
    this.#installed = true
    const raf = globalThis.requestAnimationFrame.bind(globalThis)
    globalThis.requestAnimationFrame = (callback) =>
      raf((time) => {
        if (time !== this.#time) this.#frame(time)
        const start = performance.now()
        try {
          callback(time)
        } finally {
          this.#cpu += performance.now() - start
        }
      })
  }

  /** Start keeping samples; stop() returns them. Several recordings may overlap. */
  record(): { stop(): FrameSample[] } {
    const samples: FrameSample[] = []
    this.#recordings.add(samples)
    return {
      stop: () => {
        this.#recordings.delete(samples)
        return samples
      },
    }
  }

  #frame(time: number): void {
    if (this.#time >= 0) {
      const sample = { interval: time - this.#time, cpu: this.#cpu, gpu: this.gpu }
      this.frames++
      if (sample.interval > HITCH_MS) this.hitches++
      for (const samples of this.#recordings) samples.push(sample)
    }
    this.#time = time
    this.#cpu = 0
  }
}

export interface FrameReport {
  frames: number
  fps: number
  interval: Summary
  cpu: Summary
  gpu: Summary | null
  hitches: number
}

export function frameReport(samples: readonly FrameSample[]): FrameReport {
  const intervals = samples.map((s) => s.interval)
  const gpu = samples.flatMap((s) => (s.gpu === undefined ? [] : [s.gpu]))
  const total = intervals.reduce((a, b) => a + b, 0)
  return {
    frames: samples.length,
    fps: total > 0 ? (samples.length * 1000) / total : 0,
    interval: summarize(intervals),
    cpu: summarize(samples.map((s) => s.cpu)),
    gpu: gpu.length > 0 ? summarize(gpu) : null,
    hitches: intervals.filter((t) => t > HITCH_MS).length,
  }
}

/** Averages a value sampled at a fixed rate (lane occupancy, queue depth). */
export class Gauge {
  #sum = 0
  #n = 0
  peak = 0

  add(value: number): void {
    this.#sum += value
    this.#n++
    if (value > this.peak) this.peak = value
  }

  get mean(): number {
    return this.#n === 0 ? 0 : this.#sum / this.#n
  }
}
