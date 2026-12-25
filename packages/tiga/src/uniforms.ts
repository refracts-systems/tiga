import type { Scene } from "three"

// The uniforms useUniform() made, and what three compiled each one into, for
// createInspector(). Development only: useUniform() adds none in production.
// Its own module, so the inspector in the core entry brings no TSL with it.

/** One useUniform(), as the inspector needs it. */
export interface UniformRecord {
  /** three's uniform node: its `value` is what the shader gets. */
  readonly node: { value: unknown; name?: string }
  /** The TSL type, such as "float" or "color". */
  readonly type: string
  readonly name: string | undefined
  /** The component that called useUniform(), such as "<Lava>". */
  readonly component: string | undefined
  /** The scene of the <Canvas> or portal it was made in. */
  readonly scene: Scene
  /** The function it follows. */
  readonly source: () => unknown
  /** What `source` gave last. */
  given(): unknown
  /** Show `value` until `source` gives another. Throws as useUniform() does for a value it can't use. */
  preview(value: unknown): void
}

/** By node, in the order they were made. */
const records = new Map<object, UniformRecord>()

/** For each uniform, the graphs it was compiled into: see graphOf(). */
const graphs = new WeakMap<UniformRecord, Set<string>>()

const listeners = new Set<() => void>()
const notify = (): void => {
  for (const listener of listeners) listener()
}

/** Every uniform mounted now, by its node. */
export const uniforms: ReadonlyMap<object, UniformRecord> = records

/** Hear that a uniform came, went, or was compiled into a material. Returns a function that stops it. */
export function onUniforms(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * The TSL nodes a material holds, by prop: "colorNode:12 positionNode:40 ".
 * Empty for a material without any. three keys a compiled shader by these
 * ids, so materials with the same graph share one shader, and its uniforms.
 */
export function graphOf(material: object): string {
  let graph = ""
  for (const [prop, value] of Object.entries(material)) {
    const node = value as { isNode?: boolean; id?: number } | null | undefined
    if (node?.isNode) graph += `${prop}:${node.id} `
  }
  return graph
}

/** The uniforms three compiled into each graph, by graphOf(), in the order they were made. */
export function uniformsByGraph(): Map<string, UniformRecord[]> {
  const byGraph = new Map<string, UniformRecord[]>()
  for (const record of records.values()) {
    for (const graph of graphs.get(record) ?? []) {
      const found = byGraph.get(graph)
      if (found) found.push(record)
      else byGraph.set(graph, [record])
    }
  }
  return byGraph
}

type Generate = (builder: { material?: object | null }, output?: unknown) => unknown

/** Add a uniform. Returns a function that removes it. */
export function addUniform(record: UniformRecord): () => void {
  const node = record.node as unknown as { generate: Generate }
  const compiled = new Set<string>()
  // three calls generate() for each shader a node goes into. It is the only
  // moment that shows which material uses a uniform: one inside Fn() is not in
  // the material's graph. A material without nodes got here through the scene's
  // fog or lights, which belong to no material.
  const { generate } = node
  node.generate = function (builder, output) {
    const graph = builder.material ? graphOf(builder.material) : ""
    if (graph !== "" && !compiled.has(graph)) {
      compiled.add(graph)
      notify()
    }
    return generate.call(this, builder, output)
  }
  graphs.set(record, compiled)
  records.set(node, record)
  notify()
  return () => {
    records.delete(node)
    notify()
  }
}
