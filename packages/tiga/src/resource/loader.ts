import { createEffect, createMemo, onCleanup } from "solid-js"
import { TigaError } from "../errors.ts"
import { createResourceCache, type ResourceCache, type ResourceHandle } from "./cache.ts"

// useLoader(GLTFLoader, url): three's loaders behind the ref-counted resource
// cache. One cache per loader class, keyed by URL, so two components that load
// the same file share one result, and it is disposed one microtask after the
// last of them unmounts. A failed load is retried with backoff; when every
// attempt fails, the accessor throws TIGA_E016 to the nearest <Errored>, and
// the failure leaves the cache, so resetting the boundary loads again.

/** Anything with three's Loader shape: TextureLoader, GLTFLoader, your own. */
export interface LoaderLike<T> {
  loadAsync(url: string): Promise<T>
}

// oxlint-disable-next-line typescript/no-explicit-any
export type LoaderClass<T = any> = new (...args: any[]) => LoaderLike<T>

/** What a loader class's loadAsync() resolves to. */
export type LoadedBy<L extends LoaderClass> = Awaited<ReturnType<InstanceType<L>["loadAsync"]>>

export interface LoaderOptions<L extends LoaderClass> {
  /** Configure a new loader before it loads, e.g. `(gltf) => gltf.setDRACOLoader(draco)`. */
  extend?: (loader: InstanceType<L>) => void
  /** Attempts after the first one fails. Default 2. HTTP 4xx other than 408 and 429 is not retried. */
  retries?: number
  /** Milliseconds to wait before retry `attempt` (0-based). Default 300, 600, 1200, ... */
  delay?: (attempt: number) => number
}

const caches = new WeakMap<LoaderClass, ResourceCache<unknown>>()

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A failed HTTP status that another attempt will not fix. */
function permanent(error: unknown): boolean {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status
  return (
    typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429
  )
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Load `url` with a fresh loader, retrying as `options` says. Throws TIGA_E016. */
export async function loadWithRetry<L extends LoaderClass>(
  Loader: L,
  url: string,
  options: LoaderOptions<L> = {},
): Promise<LoadedBy<L>> {
  const retries = options.retries ?? 2
  const delay = options.delay ?? ((attempt: number) => 300 * 2 ** attempt)
  let last: unknown
  let attempts = 0
  for (let attempt = 0; attempt <= retries; attempt++) {
    attempts++
    try {
      const loader = new Loader() as InstanceType<L>
      options.extend?.(loader)
      return (await loader.loadAsync(url)) as LoadedBy<L>
    } catch (error) {
      last = error
      if (permanent(error) || attempt === retries) break
      await sleep(delay(attempt))
    }
  }
  const tries = attempts === 1 ? "1 attempt" : `${attempts} attempts`
  const failure = new TigaError(
    "TIGA_E016",
    `${Loader.name || "a loader"} could not load "${url}" in ${tries}: ${messageOf(last)}`,
  )
  ;(failure as { cause?: unknown }).cause = last
  throw failure
}

/**
 * Free what a loaded value holds on the GPU: dispose() when it has one, and
 * for a glTF result, every geometry, material, texture and skeleton in its
 * scenes, and each object that holds GPU data itself: a light with a shadow
 * map, an InstancedMesh.
 */
export function disposeLoaded(value: unknown): void {
  const disposable = value as { dispose?: () => void } | null | undefined
  if (typeof disposable?.dispose === "function") {
    disposable.dispose()
    return
  }
  const scenes = (value as { scenes?: unknown[]; scene?: unknown } | null)?.scenes ?? [
    (value as { scene?: unknown } | null)?.scene,
  ]
  const seen = new Set<unknown>()
  const free = (thing: unknown): void => {
    const resource = thing as { dispose?: () => void } | null | undefined
    if (!resource || seen.has(resource) || typeof resource.dispose !== "function") return
    seen.add(resource)
    resource.dispose()
  }
  for (const scene of scenes) {
    const root = scene as { traverse?: (visit: (object: unknown) => void) => void } | undefined
    root?.traverse?.((object) => {
      const mesh = object as { geometry?: unknown; material?: unknown; skeleton?: unknown }
      free(object)
      free(mesh.geometry)
      // three 0.188 keeps the bones in a texture of the skeleton.
      free(mesh.skeleton)
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        if (!material) continue
        // Textures hang off a material's properties: map, normalMap, ...
        for (const property of Object.values(material as object)) {
          if ((property as { isTexture?: boolean } | null)?.isTexture) free(property)
        }
        free(material)
      }
    })
  }
}

function cacheFor<L extends LoaderClass>(
  Loader: L,
  options: LoaderOptions<L>,
): ResourceCache<LoadedBy<L>> {
  let cache = caches.get(Loader)
  if (!cache) {
    // The first caller's options configure the class's cache: keep them the
    // same for every useLoader() of one loader class.
    cache = createResourceCache({
      load: (url) => loadWithRetry(Loader, url, options),
      dispose: disposeLoaded,
    })
    caches.set(Loader, cache)
  }
  return cache as ResourceCache<LoadedBy<L>>
}

/** Preload retains: released only by `useLoader.clear`. */
const preloads = new WeakMap<LoaderClass, Map<string, ResourceHandle<unknown>>>()

function preloadMap(Loader: LoaderClass): Map<string, ResourceHandle<unknown>> {
  let map = preloads.get(Loader)
  if (!map) {
    map = new Map()
    preloads.set(Loader, map)
  }
  return map
}

type UrlInput = string | string[] | (() => string) | (() => string[])

/** Warm the cache before a component mounts. Release with `useLoader.clear`. */
function preloadLoader<L extends LoaderClass>(
  Loader: L,
  url: string | string[],
  options: LoaderOptions<L> = {},
): void {
  const cache = cacheFor(Loader, options)
  const map = preloadMap(Loader)
  for (const key of Array.isArray(url) ? url : [url]) {
    if (map.has(key)) continue
    map.set(key, cache.acquire(key) as ResourceHandle<unknown>)
  }
}

/** Drop preload retains for `url` so unused entries can dispose. */
function clearLoader<L extends LoaderClass>(Loader: L, url: string | string[]): void {
  const map = preloads.get(Loader)
  if (!map) return
  for (const key of Array.isArray(url) ? url : [url]) {
    const handle = map.get(key)
    if (!handle) continue
    map.delete(key)
    handle.release()
  }
}

function useLoaderImpl<L extends LoaderClass>(
  Loader: L,
  url: UrlInput,
  options: LoaderOptions<L> = {},
): (() => LoadedBy<L>) | (() => LoadedBy<L>[]) {
  const cache = cacheFor(Loader, options)
  let committed: ResourceHandle<LoadedBy<L>>[] | undefined
  const batch = createMemo(async () => {
    const raw = typeof url === "function" ? url() : url
    const multi = Array.isArray(raw)
    const keys = multi ? raw : [raw]
    const handles = keys.map((key) => cache.acquire(key))
    onCleanup(() => {
      for (const handle of handles) {
        if (!committed?.includes(handle)) handle.release()
      }
    })
    await Promise.all(handles.map((handle) => handle.promise))
    return { handles, multi }
  })
  createEffect(
    () => batch(),
    (next) => {
      committed = next.handles
      return () => {
        for (const handle of next.handles) handle.release()
      }
    },
  )
  return () => {
    const { handles, multi } = batch()
    const values = handles.map((handle) => handle.value as LoadedBy<L>)
    return multi ? values : values[0]!
  }
}

/**
 * Load a file with a three.js loader inside a component:
 *
 *     const gltf = useLoader(GLTFLoader, "/models/robot.glb")
 *     <primitive object={gltf().scene} />
 *
 * Pass an array of URLs to load several files; the accessor returns an array
 * and holds the previous list until every new URL has loaded. The accessor is
 * pending until the file has loaded, so a `<Loading>` boundary shows its
 * fallback; a load that fails every retry throws TIGA_E016 to `<Errored>`.
 * Components that load the same URL with the same loader share one result; it
 * is disposed when the last of them unmounts. A three object has one parent,
 * so show a shared model once, or clone it.
 */
export const useLoader: {
  <L extends LoaderClass>(
    Loader: L,
    url: string | (() => string),
    options?: LoaderOptions<L>,
  ): () => LoadedBy<L>
  <L extends LoaderClass>(
    Loader: L,
    url: string[] | (() => string[]),
    options?: LoaderOptions<L>,
  ): () => LoadedBy<L>[]
  preload: <L extends LoaderClass>(
    Loader: L,
    url: string | string[],
    options?: LoaderOptions<L>,
  ) => void
  clear: <L extends LoaderClass>(Loader: L, url: string | string[]) => void
} = Object.assign(useLoaderImpl, { preload: preloadLoader, clear: clearLoader })
