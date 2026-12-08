/** Steady-state timing protocol used by Phase 3 extreme benches. */
export const WARMUP_FRAMES = 120
export const SAMPLE_FRAMES = 600
/** Stop capacity ladder once median frame cost exceeds this (ms). */
export const CAPACITY_MS = 100

export type FrameStats = {
  n: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
  msTotal: number
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const i = Math.min(sorted.length - 1, Math.floor(sorted.length * p))
  return sorted[i]!
}

/** Summarize per-frame samples (ms). Ranks use floor, no interpolation. */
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

export function statsExtra(stats: FrameStats): string {
  return `warmup=${WARMUP_FRAMES};samples=${stats.n};mean=${stats.mean.toFixed(3)};p50=${stats.p50.toFixed(3)};p95=${stats.p95.toFixed(3)};p99=${stats.p99.toFixed(3)};max=${stats.max.toFixed(3)}`
}
