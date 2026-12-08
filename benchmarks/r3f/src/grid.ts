/** Shared grid + measurement protocol for Tiga and R3F scenes. */

/** Discard first frames (JIT, shader compile, uploads). */
export const WARMUP_FRAMES = 120
/** Steady-state samples after warm-up (~10 s at 60 Hz). */
export const SAMPLE_FRAMES = 600
export const DEFAULT_N = 5000
/** Capacity ladder query: ?n=1000,5000,10000,25000 */
export const DEFAULT_LADDER = [1000, 5000, 10_000, 25_000]

export function gridPositions(n: number, spacing = 1.2): Array<[number, number, number]> {
  const side = Math.ceil(Math.sqrt(n))
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < n; i++) {
    const x = (i % side) * spacing - ((side - 1) * spacing) / 2
    const y = Math.floor(i / side) * spacing - ((side - 1) * spacing) / 2
    out.push([x, y, 0])
  }
  return out
}

export function readN(): number {
  const q = new URLSearchParams(location.search).get("n")
  const n = q ? Number(q) : DEFAULT_N
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_N
}

export function readLadder(): number[] {
  const q = new URLSearchParams(location.search).get("ladder")
  if (q === "1" || q === "true") return DEFAULT_LADDER
  if (!q) return [readN()]
  return q
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
    .map((n) => Math.floor(n))
}

export type FrameStats = {
  n: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
  msTotal: number
}

export type BenchPayload = {
  name: string
  N: number
  warmup: number
  frames: number
  msTotal: number
  msPerFrame: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
  adapter: string
  protocol: string
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const i = Math.min(sorted.length - 1, Math.floor(sorted.length * p))
  return sorted[i]!
}

export function summarize(samples: number[]): FrameStats {
  const sorted = samples.toSorted((a, b) => a - b)
  const msTotal = samples.reduce((a, b) => a + b, 0)
  return {
    n: samples.length,
    mean: samples.length === 0 ? 0 : msTotal / samples.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.length === 0 ? 0 : sorted[sorted.length - 1]!,
    msTotal,
  }
}

export function showHud(text: string): void {
  const el = document.getElementById("hud")
  if (el) el.textContent = text
}

export function downloadJson(payload: BenchPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = `${payload.name}-n${payload.N}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Collect rAF deltas: warm-up discarded, then SAMPLE_FRAMES intervals. */
export function makeFrameSampler(onDone: (stats: FrameStats, samples: number[]) => void): {
  tick: () => void
} {
  let phase: "warmup" | "sample" = "warmup"
  let count = 0
  let last = 0
  const samples: number[] = []
  return {
    tick() {
      const now = performance.now()
      if (last === 0) {
        last = now
        return
      }
      const dt = now - last
      last = now
      if (phase === "warmup") {
        count++
        if (count >= WARMUP_FRAMES) {
          phase = "sample"
          count = 0
          showHud(`sampling ${SAMPLE_FRAMES} frames…`)
        }
        return
      }
      samples.push(dt)
      count++
      if (count >= SAMPLE_FRAMES) {
        onDone(summarize(samples), samples)
      }
    },
  }
}

export function finishPayload(
  name: string,
  n: number,
  stats: FrameStats,
  adapter: string,
): BenchPayload {
  return {
    name,
    N: n,
    warmup: WARMUP_FRAMES,
    frames: stats.n,
    msTotal: stats.msTotal,
    msPerFrame: stats.p50,
    mean: stats.mean,
    p50: stats.p50,
    p95: stats.p95,
    p99: stats.p99,
    max: stats.max,
    adapter,
    protocol: `warmup=${WARMUP_FRAMES};samples=${SAMPLE_FRAMES};metric=raf-interval-ms;report=p50`,
  }
}
