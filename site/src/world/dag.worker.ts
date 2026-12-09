// Builds a chunk's cluster DAG off the main thread: the volume comes in, the
// packed DAG goes back, both transferred rather than copied.
import { buildDag, dagReady } from "./dag.ts"
import { packDag, transferables } from "./packed.ts"
import { buildSource } from "./source.ts"

export interface DagRequest {
  id: number
  volume: Uint8Array
}

export interface DagReply {
  id: number
  dag?: ReturnType<typeof packDag>
  error?: string
  /** Build time in the worker, milliseconds. */
  ms: number
}

const ready = dagReady()

globalThis.addEventListener("message", (event: MessageEvent<DagRequest>) => {
  const { id, volume } = event.data
  void ready.then(() => {
    const start = performance.now()
    try {
      const dag = packDag(buildDag(buildSource(volume)))
      const reply: DagReply = { id, dag, ms: performance.now() - start }
      globalThis.postMessage(reply, { transfer: transferables(dag) })
    } catch (error) {
      const reply: DagReply = { id, error: String(error), ms: performance.now() - start }
      globalThis.postMessage(reply, { transfer: [] })
    }
  })
})
