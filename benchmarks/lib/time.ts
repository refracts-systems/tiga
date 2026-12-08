import type { RenderTest } from "@solid-tiga/test"
import { SAMPLE_FRAMES, WARMUP_FRAMES, summarize, type FrameStats } from "./stats.ts"

/** Wall-clock ms for `advance(frames)` as one block (legacy mean). */
export function timeAdvance(
  t: RenderTest,
  frames: number,
): { msTotal: number; msPerFrame: number } {
  const start = process.hrtime.bigint()
  t.advance(frames)
  const msTotal = Number(process.hrtime.bigint() - start) / 1e6
  return { msTotal, msPerFrame: frames === 0 ? 0 : msTotal / frames }
}

/**
 * Warm-up then sample one advance(1) at a time.
 * Warm-up discards shader / JIT / first-upload cost; samples are steady-state.
 */
export function measureAdvance(
  t: RenderTest,
  options: { warmup?: number; samples?: number } = {},
): FrameStats {
  const warmup = options.warmup ?? WARMUP_FRAMES
  const samples = options.samples ?? SAMPLE_FRAMES
  if (warmup > 0) t.advance(warmup)
  const times: number[] = []
  for (let i = 0; i < samples; i++) {
    const start = process.hrtime.bigint()
    t.advance(1)
    times.push(Number(process.hrtime.bigint() - start) / 1e6)
  }
  return summarize(times)
}

/** Wall-clock ms for a sync body (clicks, setup). */
export function timeSync(run: () => void): number {
  const start = process.hrtime.bigint()
  run()
  return Number(process.hrtime.bigint() - start) / 1e6
}
