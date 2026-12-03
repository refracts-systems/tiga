import { createEffect, createMemo, onCleanup } from "solid-js"
import type { ResourceCache, ResourceHandle } from "./cache.ts"

/**
 * Read a cached resource inside a component. The accessor is pending, so a
 * `<Loading>` boundary catches it, until the resource for `key()` has loaded.
 *
 * The reference follows Solid's ownership tree: it is released when the
 * component's owner is disposed, so user code never calls `dispose()`.
 * When `key()` changes, Solid keeps the old content on screen until the new
 * resource lands, so the old reference is released only once the new one is
 * committed. A handle that is never committed (the key changed again before
 * it loaded) is released as soon as it is superseded.
 */
export function useResource<V>(cache: ResourceCache<V>, key: () => string): () => V {
  let committed: ResourceHandle<V> | undefined
  const handle = createMemo(async () => {
    const h = cache.acquire(key())
    onCleanup(() => {
      if (h !== committed) h.release()
    })
    await h.promise
    return h
  })
  createEffect(
    () => handle(),
    (h) => {
      committed = h
      return () => h.release()
    },
  )
  return () => handle().value as V
}
