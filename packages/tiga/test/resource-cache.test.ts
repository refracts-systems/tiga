import { describe, expect, it } from "vitest"
import { createResourceCache } from "solid-tiga/resource"

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

interface Fake {
  key: string
  disposed: boolean
  dispose(): void
}

function fake(key: string): Fake {
  return {
    key,
    disposed: false,
    dispose() {
      this.disposed = true
    },
  }
}

// A loader whose loads finish only when the test says so.
function deferredLoader() {
  const pending = new Map<string, { resolve: (v: Fake) => void; reject: (e: Error) => void }>()
  return {
    load: (key: string) =>
      new Promise<Fake>((resolve, reject) => pending.set(key, { resolve, reject })),
    finish(key: string) {
      pending.get(key)?.resolve(fake(key))
      pending.delete(key)
    },
    fail(key: string) {
      pending.get(key)?.reject(new Error(`cannot load ${key}`))
      pending.delete(key)
    },
  }
}

describe("createResourceCache", () => {
  it("shares one load between users of the same key", async () => {
    const cache = createResourceCache({ load: fake })
    const a = cache.acquire("red")
    const b = cache.acquire("red")
    expect(await a.promise).toBe(await b.promise)
    expect(cache.stats).toMatchObject({ loads: 1, hits: 1 })
    expect(cache.refs("red")).toBe(2)
  })

  it("disposes once the last user releases, one microtask later", async () => {
    const cache = createResourceCache({ load: fake })
    const a = cache.acquire("red")
    const b = cache.acquire("red")
    const value = await a.promise
    a.release()
    await microtask()
    expect(value.disposed).toBe(false)
    b.release()
    expect(value.disposed).toBe(false)
    await microtask()
    expect(value.disposed).toBe(true)
    expect(cache.keys()).toEqual([])
    expect(cache.stats.disposed).toBe(1)
  })

  it("keeps the resource when it is released and acquired in the same tick", async () => {
    const cache = createResourceCache({ load: fake })
    const a = cache.acquire("red")
    const value = await a.promise
    a.release()
    const b = cache.acquire("red")
    await microtask()
    expect(value.disposed).toBe(false)
    expect(await b.promise).toBe(value)
    expect(cache.stats.loads).toBe(1)
  })

  it("ignores a second release of the same handle", async () => {
    const cache = createResourceCache({ load: fake })
    const a = cache.acquire("red")
    const b = cache.acquire("red")
    await a.promise
    a.release()
    a.release()
    await microtask()
    expect(cache.refs("red")).toBe(1)
    b.release()
  })

  it("disposes a resource that arrives after every user left", async () => {
    const loader = deferredLoader()
    const cache = createResourceCache({ load: loader.load })
    const a = cache.acquire("red")
    a.release()
    await microtask()
    expect(cache.keys()).toEqual([])
    loader.finish("red")
    const value = await a.promise
    expect(value.disposed).toBe(true)
    expect(cache.stats.lateDisposed).toBe(1)
  })

  it("forgets a failed load so the next acquire retries", async () => {
    const loader = deferredLoader()
    const cache = createResourceCache({ load: loader.load })
    const a = cache.acquire("red")
    loader.fail("red")
    await expect(a.promise).rejects.toThrow("cannot load red")
    expect(cache.keys()).toEqual([])
    const b = cache.acquire("red")
    loader.finish("red")
    expect((await b.promise).key).toBe("red")
    expect(cache.stats).toMatchObject({ loads: 2, failed: 1 })
  })

  it("uses a custom dispose", async () => {
    const disposed: string[] = []
    const cache = createResourceCache({ load: (key) => key, dispose: (v) => disposed.push(v) })
    const a = cache.acquire("red")
    await a.promise
    a.release()
    await microtask()
    expect(disposed).toEqual(["red"])
  })
})
