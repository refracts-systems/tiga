// First-fit range allocator over a fixed span, with neighbouring free ranges
// merged on free. The arena keeps one per GPU buffer.

export class RangeAllocator {
  readonly capacity: number
  /** Free ranges as [start, size], sorted by start, never touching. */
  #free: [number, number][]
  #used = 0
  /** One past the highest allocated element. */
  #end = 0

  constructor(capacity: number) {
    this.capacity = capacity
    this.#free = capacity > 0 ? [[0, capacity]] : []
  }

  get used(): number {
    return this.#used
  }

  get end(): number {
    return this.#end
  }

  /** The start of a free range of `size`, or -1 when none is big enough. */
  alloc(size: number): number {
    if (size <= 0) return 0
    const at = this.#free.findIndex(([, free]) => free >= size)
    if (at < 0) return -1
    const range = this.#free[at]!
    const start = range[0]
    if (range[1] === size) this.#free.splice(at, 1)
    else {
      range[0] += size
      range[1] -= size
    }
    this.#used += size
    this.#end = Math.max(this.#end, start + size)
    return start
  }

  free(start: number, size: number): void {
    if (size <= 0) return
    this.#used -= size
    let at = this.#free.findIndex(([s]) => s > start)
    if (at < 0) at = this.#free.length
    this.#free.splice(at, 0, [start, size])
    // Merge with the next range, then with the previous one.
    const next = this.#free[at + 1]
    if (next && start + size === next[0]) {
      this.#free[at]![1] += next[1]
      this.#free.splice(at + 1, 1)
    }
    const prev = this.#free[at - 1]
    if (prev && prev[0] + prev[1] === start) {
      prev[1] += this.#free[at]![1]
      this.#free.splice(at, 1)
    }
    const last = this.#free.at(-1)
    if (last && last[0] + last[1] === this.capacity) this.#end = Math.min(this.#end, last[0])
  }
}
