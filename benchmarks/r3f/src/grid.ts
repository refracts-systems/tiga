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
  /** JS time inside requestAnimationFrame callbacks per frame (render submission, not GPU). */
  cpuP50: number
  cpuP95: number
  /** The page went hidden while sampling: rAF paused, so the run is not valid. */
  hidden: boolean
}

// CPU per frame: the time spent in every rAF callback of one frame. The rAF
// interval also waits on the GPU, so a frame whose CPU time is far below its
// interval is GPU-bound.
let frameTime = -1
let frameCpu = 0
let lastFrameCpu = 0
let pageHidden = false
const cpuSamples: number[] = []

/** Call before the canvas starts. */
export function instrumentFrames(): void {
  const raf = globalThis.requestAnimationFrame.bind(globalThis)
  globalThis.requestAnimationFrame = (callback) =>
    raf((time) => {
      if (time !== frameTime) {
        lastFrameCpu = frameCpu
        frameCpu = 0
        frameTime = time
      }
      const start = performance.now()
      try {
        callback(time)
      } finally {
        frameCpu += performance.now() - start
      }
    })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") pageHidden = true
  })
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

function button(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button")
  b.textContent = label
  b.style.cssText = "margin-right:8px;padding:4px 10px;font:inherit"
  b.addEventListener("click", onClick)
  return b
}

/**
 * Shows the result on the page, with Save and Copy buttons, and tries to save
 * it too. Chrome may block a download that no click started (or ask first on a
 * new port), so the buttons are the reliable path.
 */
export function downloadJson(payload: BenchPayload): void {
  const text = JSON.stringify(payload, null, 2)
  const save = (): void => {
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }))
    a.download = `${payload.name}-n${payload.N}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const panel = document.createElement("div")
  panel.style.cssText =
    "position:absolute;right:12px;top:12px;z-index:2;max-width:420px;padding:10px;" +
    "background:#0e1014ee;border:1px solid #3a4256;border-radius:6px;font:12px/1.4 ui-monospace,monospace"
  const pre = document.createElement("pre")
  pre.textContent = text
  pre.style.cssText = "margin:0 0 8px;white-space:pre-wrap;user-select:text"
  const copy = button("Copy", () => {
    void navigator.clipboard.writeText(text).then(() => (copy.textContent = "Copied"))
  })
  panel.append(pre, button("Save JSON", save), copy)
  document.body.append(panel)
  save()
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
        if (count % 10 === 0) showHud(`warm-up ${count}/${WARMUP_FRAMES} frames…`)
        if (count >= WARMUP_FRAMES) {
          phase = "sample"
          count = 0
          showHud(`sampling ${SAMPLE_FRAMES} frames…`)
        }
        return
      }
      samples.push(dt)
      cpuSamples.push(lastFrameCpu)
      count++
      if (count % 60 === 0) showHud(`sampling ${count}/${SAMPLE_FRAMES} frames…`)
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
  const cpu = summarize(cpuSamples)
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
    cpuP50: cpu.p50,
    cpuP95: cpu.p95,
    hidden: pageHidden,
  }
}

function showError(error: unknown): void {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  showHud(`ERROR ${text}`)
}

/** Puts uncaught errors in the HUD: a run that stops otherwise looks stuck in warm-up. */
export function reportErrors(): void {
  instrumentFrames()
  globalThis.addEventListener("error", (event) => showError(event.error ?? event.message))
  globalThis.addEventListener("unhandledrejection", (event) => showError(event.reason))
}
