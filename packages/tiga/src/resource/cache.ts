// A reference-counted cache for loaded resources: textures, geometries,
// parsed models. It imports neither solid-js nor three, so the same cache can
// back useResource(), a TanStack Query adapter, or imperative code.
//
// acquire(key) returns a handle and adds one reference. The first acquire
// starts the load; later ones share it. handle.release() drops the reference.
// At zero references the resource is disposed one microtask later, so a
// release followed by an acquire of the same key in the same tick (a remount,
// a keyed move) keeps the resource instead of loading it again. If every user
// leaves while the load is still pending, the resource is disposed the moment
// it arrives. A failed load leaves the cache, so the next acquire retries.

import { markRetained } from "../retained.ts"

export interface ResourceHandle<V> {
  readonly key: string
  /** Settles when the load does. Rejects when it fails. */
  readonly promise: Promise<V>
  /** The loaded value, or undefined while pending or after a failure. */
  readonly value: V | undefined
  /** Drop this handle's reference. Calling it twice is a no-op. */
  release(): void
}

export interface ResourceCacheStats {
  /** Loads started. */
  loads: number
  /** Acquires that shared an existing entry. */
  hits: number
  /** Resources disposed. */
  disposed: number
  /** Of those, resources that arrived after every user had left. */
  lateDisposed: number
  /** Loads that rejected. */
  failed: number
}

export interface ResourceCache<V> {
  acquire(key: string): ResourceHandle<V>
  /** Live references to `key`; 0 when it is not cached. */
  refs(key: string): number
  /** Keys with an entry: loading, loaded, or waiting for their disposal microtask. */
  keys(): string[]
  readonly stats: ResourceCacheStats
}

export interface ResourceCacheOptions<V> {
  load: (key: string) => V | Promise<V>
  /** Defaults to calling `value.dispose()` when it has one. */
  dispose?: (value: V) => void
}

interface Entry<V> {
  key: string
  refs: number
  promise: Promise<V>
  value: V | undefined
  settled: boolean
  dead: boolean
}

function defaultDispose(value: unknown): void {
  const disposable = value as { dispose?: () => void } | null | undefined
  if (typeof disposable?.dispose === "function") disposable.dispose()
}

export function createResourceCache<V>(options: ResourceCacheOptions<V>): ResourceCache<V> {
  const dispose = options.dispose ?? defaultDispose
  const entries = new Map<string, Entry<V>>()
  const stats: ResourceCacheStats = { loads: 0, hits: 0, disposed: 0, lateDisposed: 0, failed: 0 }

  function destroy(entry: Entry<V>): void {
    entries.delete(entry.key)
    entry.dead = true
    if (entry.settled && entry.value !== undefined) {
      dispose(entry.value)
      stats.disposed++
    }
  }

  function create(key: string): Entry<V> {
    stats.loads++
    const entry = { key, refs: 0, value: undefined, settled: false, dead: false } as Entry<V>
    // The load starts now, not a microtask later; a synchronous throw becomes a rejection.
    let started: Promise<V>
    try {
      started = Promise.resolve(options.load(key))
    } catch (error) {
      started = Promise.reject(error)
    }
    entry.promise = started.then(
      (value) => {
        entry.value = value
        entry.settled = true
        // Held on purpose until its references drop: not a leak while it waits.
        markRetained(value)
        if (entry.dead) {
          dispose(value)
          stats.disposed++
          stats.lateDisposed++
        }
        return value
      },
      (error: unknown) => {
        stats.failed++
        entry.settled = true
        if (entries.get(key) === entry) entries.delete(key)
        entry.dead = true
        throw error
      },
    )
    // A failure is reported through every handle's promise; this stops Node
    // from also calling it unhandled when no handle awaits it.
    entry.promise.catch(() => {})
    entries.set(key, entry)
    return entry
  }

  function acquire(key: string): ResourceHandle<V> {
    let entry = entries.get(key)
    if (entry) stats.hits++
    else entry = create(key)
    const held = entry
    held.refs++
    let released = false
    return {
      key,
      promise: held.promise,
      get value() {
        return held.value
      },
      release() {
        if (released) return
        released = true
        if (--held.refs > 0) return
        queueMicrotask(() => {
          if (held.refs === 0 && !held.dead) destroy(held)
        })
      },
    }
  }

  return {
    acquire,
    stats,
    refs: (key) => entries.get(key)?.refs ?? 0,
    keys: () => [...entries.keys()],
  }
}
