// Compile-time pass for `args` that read something: `args={[size(), 1, 1]}`,
// `args={[three.camera]}`.
//
// Solid compiles such a prop into an effect, which runs after createElement.
// The class would be built once without arguments and again with them: a class
// that needs its arguments throws, and a ref keeps the first, disposed object.
// This pass wraps the expression in a function, which Solid passes to
// createElement as it is:
//
//   <orbitControls args={[three.camera]} />
//   ->  <orbitControls args={() => ([three.camera])} />
//
// createElement calls it in an effect of its own, takes the first value for
// the constructor, and rebuilds the object when a later one differs.

import MagicString, { type SourceMap } from "magic-string"
import { parseAst } from "vite"
import { walk, type Node } from "./lower-t.ts"

/** Whether Solid already hands this expression to createElement. */
function isStatic(node: Node | null): boolean {
  switch (node?.type) {
    case undefined:
    case "Literal":
    case "Identifier":
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return true
    case "UnaryExpression":
      return isStatic(node["argument"] as Node)
    case "ArrayExpression":
      return (node["elements"] as Array<Node | null>).every(isStatic)
    default:
      return false
  }
}

/** Code with its live `args` wrapped, and its source map. */
export interface WrappedArgs {
  code: string
  map: SourceMap
}

/**
 * Wrap each `args={...}` on a Tiga element that reads something into a
 * function. Returns undefined when there is none. Elements with a spread are
 * left alone: Solid sets all of their props after createElement.
 */
export function wrapLiveArgs(
  code: string,
  id: string,
  domTags: ReadonlySet<string> = new Set(),
): WrappedArgs | undefined {
  if (!code.includes("args={")) return undefined
  let ast: { body: Node[] }
  try {
    ast = parseAst(code, { lang: id.endsWith(".tsx") ? "tsx" : "jsx" }) as unknown as {
      body: Node[]
    }
  } catch {
    return undefined
  }
  const out = new MagicString(code)
  walk(ast.body, (node) => {
    if (node.type !== "JSXOpeningElement") return
    const name = node["name"] as Node
    const tag = name["name"] as string
    // A component gets its own `args` prop, whatever it means there.
    if (name.type !== "JSXIdentifier" || !/^[a-z]/.test(tag) || domTags.has(tag)) return
    const attributes = node["attributes"] as Node[]
    if (attributes.some((attribute) => attribute.type === "JSXSpreadAttribute")) return
    const args = attributes.find((attribute) => (attribute["name"] as Node)["name"] === "args")
    const container = args?.["value"] as Node | null | undefined
    const expression = container?.["expression"] as Node | undefined
    if (!container || !expression || expression.type === "JSXEmptyExpression") return
    // `/* @static */` asks Solid to read it once.
    if (code.slice(container.start, expression.start).includes("@")) return
    if (isStatic(expression)) return
    out.appendLeft(expression.start, "() => (").appendRight(expression.end, ")")
  })
  if (!out.hasChanged()) return undefined
  return { code: out.toString(), map: out.generateMap({ source: id, hires: true }) }
}
