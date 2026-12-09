// The chunk pipeline with hand-resolved promises and no timers: ordering,
// cancelling, concurrency limits and the byte budget.
import { describe, expect, it } from "vitest"
import { Budget, createStream, Lane, streamChunk } from "../src/world/pipeline.ts"

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}
function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
/** Let every settled promise's callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe("Lane", () => {
  it("runs at most `limit` jobs and picks the highest priority when a slot frees", async () => {
    const lane = new Lane("build", 2)
    const started: string[] = []
    const gates = new Map<string, Deferred<void>>()
    const job = (name: string) => () => {
      started.push(name)
      const gate = deferred()
      gates.set(name, gate)
      return gate.promise
    }
    const rank: Record<string, number> = { a: 1, b: 1, c: 1, d: 5 }
    for (const name of ["a", "b", "c", "d"]) void lane.run(job(name), () => rank[name]!)
    expect(started).toEqual(["a", "b"])
    // Priority is read at dequeue: c overtakes d after it was queued.
    rank.c = 9
    gates.get("a")!.resolve()
    await settle()
    expect(started).toEqual(["a", "b", "c"])
    expect(lane.stats).toMatchObject({ running: 2, peak: 2, queued: 1, done: 1 })
  })

  it("drops a queued job on abort and signals a running one", async () => {
    const lane = new Lane("generate", 1)
    const first = new AbortController()
    const second = new AbortController()
    let seen: AbortSignal | undefined
    const gate = deferred()
    const running = lane.run(
      (signal) => {
        seen = signal
        return gate.promise
      },
      undefined,
      first.signal,
    )
    const queued = lane.run(() => Promise.resolve("never"), undefined, second.signal)
    second.abort()
    await expect(queued).rejects.toMatchObject({ name: "AbortError" })
    first.abort()
    expect(seen?.aborted).toBe(true)
    gate.reject(seen!.reason)
    await expect(running).rejects.toMatchObject({ name: "AbortError" })
    expect(lane.stats).toMatchObject({ cancelled: 2, failed: 0, running: 0, queued: 0 })
  })
})

describe("Budget", () => {
  it("holds uploads back until bytes are released, first come first served", async () => {
    const budget = new Budget(100)
    const order: string[] = []
    await budget.acquire(60)
    const big = budget.acquire(80).then(() => order.push("big"))
    const small = budget.acquire(10).then(() => order.push("small"))
    await settle()
    expect(order).toEqual([])
    budget.release(60)
    await Promise.all([big, small])
    expect(order).toEqual(["big", "small"])
    expect(budget.peak).toBe(90)
  })

  it("lets one oversized request through when nothing else holds bytes", async () => {
    const budget = new Budget(10)
    await budget.acquire(50)
    expect(budget.used).toBe(50)
  })

  it("forgets a waiter whose signal aborts", async () => {
    const budget = new Budget(10)
    await budget.acquire(10)
    const controller = new AbortController()
    const waiting = budget.acquire(5, controller.signal)
    controller.abort()
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" })
    expect(budget.waiting).toBe(0)
  })
})

describe("streamChunk", () => {
  it("keeps the budget held until the GPU is done, and frees it on failure", async () => {
    const stream = createStream({ generate: 2, build: 2, upload: 4, bytes: 100 })
    const uploads = [deferred(), deferred()]
    let n = 0
    const steps = {
      generate: () => Promise.resolve(new Uint8Array(4)),
      build: (v: Uint8Array) => Promise.resolve({ size: 70, v }),
      bytes: (b: { size: number }) => b.size,
      upload: () => uploads[n++]!.promise,
    }
    const one = streamChunk(stream, steps, () => 1)
    const two = streamChunk(stream, steps, () => 1)
    await settle()
    // 70 + 70 > 100: the second upload waits for bytes.
    expect({ used: stream.budget.used, waiting: stream.budget.waiting, uploads: n }).toEqual({
      used: 70,
      waiting: 1,
      uploads: 1,
    })
    uploads[0]!.reject(new Error("device lost"))
    await expect(one).rejects.toThrow("device lost")
    await settle()
    expect(n).toBe(2)
    uploads[1]!.resolve()
    await expect(two).resolves.toMatchObject({ size: 70 })
    expect(stream.budget.used).toBe(0)
    expect(stream.upload.stats).toMatchObject({ done: 1, failed: 1 })
  })
})
