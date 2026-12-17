// Debug names for the effects Solid's compiler emits for Tiga elements.
//
// @solidjs/compiler names each binding effect it emits (`span.class`) for DOM
// output only. For Tiga it emits `effect(compute, apply)` with no options, so
// solid-start-devtools and Solid's diagnostics show every prop update as an
// anonymous effect. This pass reads the compiled code and adds the name the
// DOM output would carry: `mesh.position, mesh.rotation-y`.

import MagicString, { type SourceMap } from "magic-string"
import { parseAst } from "vite"
import { walk, type Node } from "./lower-t.ts"

/** Named code and its source map. */
export interface NamedBindings {
  code: string
  map: SourceMap
}

/** The local names of solid-tiga's renderer exports this module imports. */
function rendererImports(ast: Node, moduleName: string): Map<string, string> {
  const locals = new Map<string, string>()
  for (const statement of ast["body"] as Node[]) {
    if (statement.type !== "ImportDeclaration") continue
    if ((statement["source"] as { value?: unknown }).value !== moduleName) continue
    for (const specifier of statement["specifiers"] as Node[]) {
      if (specifier.type !== "ImportSpecifier") continue
      const imported = (specifier["imported"] as { name?: string }).name
      if (imported) locals.set(imported, (specifier["local"] as { name: string }).name)
    }
  }
  return locals
}

const calleeName = (call: Node): string | undefined => {
  const callee = call["callee"] as Node | undefined
  return callee?.type === "Identifier" ? (callee["name"] as string) : undefined
}

const stringArgument = (call: Node, index: number): string | undefined => {
  const argument = (call["arguments"] as Node[])[index]
  return argument?.type === "Literal" && typeof argument["value"] === "string"
    ? argument["value"]
    : undefined
}

/**
 * Add `{ name }` to each binding effect of a Tiga element in compiled code.
 * Returns undefined when there is nothing to name. Effects that already have
 * options are left alone.
 */
export function nameBindings(
  code: string,
  id: string,
  moduleName = "solid-tiga",
): NamedBindings | undefined {
  if (!code.includes(moduleName) || !code.includes("effect as ")) return undefined
  let ast: Node
  try {
    ast = parseAst(code) as unknown as Node
  } catch {
    return undefined
  }
  const imports = rendererImports(ast, moduleName)
  const effect = imports.get("effect")
  const createElement = imports.get("createElement")
  const setProp = imports.get("setProp")
  if (!effect || !createElement || !setProp) return undefined

  // `var _el$ = createElement("mesh", ...)`: which tag each element variable holds.
  const tags = new Map<string, string>()
  walk(ast, (node) => {
    if (node.type !== "VariableDeclarator") return
    const init = node["init"] as Node | null
    const target = node["id"] as Node
    if (init?.type !== "CallExpression" || target.type !== "Identifier") return
    if (calleeName(init) !== createElement) return
    const tag = stringArgument(init, 0)
    if (tag) tags.set(target["name"] as string, tag)
  })

  const out = new MagicString(code)
  let named = false
  walk(ast, (node) => {
    if (node.type !== "CallExpression" || calleeName(node) !== effect) return
    const args = node["arguments"] as Node[]
    const apply = args[1]
    if (args.length !== 2 || !apply) return
    const names: string[] = []
    walk(apply, (inner) => {
      if (inner.type !== "CallExpression" || calleeName(inner) !== setProp) return
      const element = (inner["arguments"] as Node[])[0]
      const prop = stringArgument(inner, 1)
      const tag = element?.type === "Identifier" ? tags.get(element["name"] as string) : undefined
      if (tag && prop) names.push(`${tag}.${prop}`)
    })
    if (names.length === 0) return
    out.appendLeft(apply.end, `, { name: ${JSON.stringify(names.join(", "))} }`)
    named = true
  })
  if (!named) return undefined
  return { code: out.toString(), map: out.generateMap({ source: id, hires: true }) }
}
