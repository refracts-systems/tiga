// A record of GPU resets, so a driver that hung once is not handed the same
// work again on the next reload. JavaScript cannot see a hang coming: on a
// broken driver requestAdapter() returns a normal adapter, and the device is
// lost only after the GPU has frozen for about two seconds. What a page can do
// is remember it and wait for the user before trying again.
//
// Two things count as a reset of an adapter:
// - the device was lost for any reason but "destroyed" (which is our own
//   dispose), and
// - a start that never got through its first two seconds of frames: the page
//   or the browser died while the GPU was busy, so nothing reported the loss.
//   A page that left while its frames ran did not die, and neither did another
//   canvas that is starting on this page, or in another window of the site.
//
// A page cannot say that it died, so it says that it lives: a start holds a Web
// Lock, which the browser frees when the page dies. A start record whose lock
// nobody holds is a crash.

/** Adapter name → when it last reset, in ms since the epoch. */
export interface GpuResetState {
  resets: Record<string, number>
  /** A start still in its first two seconds, if any. */
  starting?: {
    adapter: string
    time: number
    /** The page it is on. Absent in records from 0.3.0 and before. */
    page?: string
    /** Which start on that page, so one canvas does not clear another's record. */
    id?: number
  }
}

/** Where the record lives. <Canvas> uses localStorage; tests use memory. */
export interface GpuResetLog {
  load(): GpuResetState
  save(state: GpuResetState): void
  /**
   * Say that the start `key` is on a page that lives, until release() or the
   * page's death. A start writes its record once `ready` resolves; it never
   * rejects. Without hold() and alive(), another page's start counts as dead.
   */
  hold?(key: string): GpuStartHold
  /** Whether a living page holds the start `key`. */
  alive?(key: string): Promise<boolean>
}

/** What GpuResetLog.hold() gives. */
export interface GpuStartHold {
  ready: Promise<void>
  release(): void
}

/** How long a reset blocks the next start of the same adapter. */
export const gpuResetBlockMs: number = 60 * 60 * 1000

/** How long a start runs frames before it counts as healthy. Windows resets a GPU after 2 s. */
export const gpuSettleMs: number = 2000

const storageKey = "solid-tiga:gpu-resets"

const empty = (): GpuResetState => ({ resets: {} })

/** A log kept in memory: what startCanvas() uses when it is given none. */
export function memoryGpuResetLog(): GpuResetLog {
  let state = empty()
  return {
    load: () => structuredClone(state),
    save: (next) => {
      state = structuredClone(next)
    },
  }
}

/**
 * The log <Canvas> uses: localStorage, or memory where storage is blocked. Web
 * Locks tell a living page's start from a dead one's; a page on plain http has none.
 */
export function storageGpuResetLog(): GpuResetLog {
  const storage = availableStorage()
  if (!storage) return memoryGpuResetLog()
  const locks = (globalThis.navigator as Navigator | undefined)?.locks as LockManager | undefined
  return {
    ...(locks ? startLocks(locks) : {}),
    load() {
      try {
        const parsed = JSON.parse(storage.getItem(storageKey) ?? "null") as GpuResetState | null
        return parsed?.resets && typeof parsed.resets === "object" ? parsed : empty()
      } catch {
        return empty()
      }
    },
    save(state) {
      try {
        storage.setItem(storageKey, JSON.stringify(state))
      } catch {
        // Full or blocked storage: the guard degrades to this page's lifetime.
      }
    },
  }
}

const lockName = (key: string): string => `solid-tiga:gpu-start:${key}`

function startLocks(locks: LockManager): Required<Pick<GpuResetLog, "hold" | "alive">> {
  return {
    hold(key) {
      let release: (() => void) | undefined
      const released = new Promise<void>((done) => (release = done))
      const ready = new Promise<void>((done) => {
        const granted = (): Promise<void> => {
          done()
          return released
        }
        // Refused: start without it, as where there are no locks.
        locks.request(lockName(key), granted).catch(() => done())
      })
      return { ready, release: () => release?.() }
    },
    async alive(key) {
      try {
        // Not request({ ifAvailable }): two pages that ask at once would see each other.
        const { held } = await locks.query()
        return held?.some((lock) => lock.name === lockName(key)) ?? false
      } catch {
        return false
      }
    },
  }
}

/**
 * Forget every recorded GPU reset, so the next <Canvas> starts. Call it from
 * a "Try anyway" button on TIGA_E015, then reset the <Errored>.
 */
export function clearGpuResets(log: GpuResetLog = storageGpuResetLog()): void {
  log.save(empty())
}

function availableStorage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    // Some privacy modes throw on access.
    return undefined
  }
}

/** A short adapter name for messages and the log: "amd gcn-5". */
export function adapterName(adapter: GPUAdapter): string {
  const info = (adapter as { info?: Partial<GPUAdapterInfo> }).info ?? {}
  const parts = [info.vendor, info.architecture, info.device].filter(Boolean)
  // Chrome often leaves vendor and architecture empty: then every adapter shares this name.
  return parts.length > 0 ? parts.join(" ") : "(unnamed by the browser)"
}
