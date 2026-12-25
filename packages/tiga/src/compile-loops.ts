import { ticking } from "./ticking.ts"

// Finds a material that is compiled again and again: a signal read inside a
// TSL graph, `colorNode={mix(a, b, heat())}`, makes a new node per change, and
// every new node is a compile.

/** New nodes in different frames within `span` that make a loop. A click or a one-off load stays below. */
const swaps = 5
/** Milliseconds. */
const span = 2000

interface Swaps {
  /** When the latest swaps came, oldest first. */
  times: number[]
  /** The frame of the last one: several swaps before one frame are one compile. */
  frame: number
}

const seen = new WeakMap<object, Swaps>()
const warned = new Set<string>()

/**
 * Note that `material` got another node, and warn once per place when that
 * keeps happening. `where` names the element and prop. Development only.
 */
export function noteNodeSwap(material: object, where: () => string): void {
  let entry = seen.get(material)
  if (!entry) seen.set(material, (entry = { times: [], frame: -1 }))
  if (entry.frame === ticking.frames) return
  entry.frame = ticking.frames
  const now = Date.now()
  entry.times.push(now)
  if (entry.times.length < swaps) return
  const first = entry.times.shift() ?? now
  if (now - first > span) return
  const place = where()
  if (warned.has(place)) return
  warned.add(place)
  // oxlint-disable-next-line no-console
  console.warn(
    `[tiga] ${place} got a new TSL node in ${swaps} frames within ${span / 1000} seconds, and ` +
      `each one compiles the shader again. Build the graph once in the component body and give it ` +
      `the changing value as a uniform: const value = useUniform(() => props.value), from ` +
      `"solid-tiga/tsl". See docs/troubleshooting.md.`,
  )
}
