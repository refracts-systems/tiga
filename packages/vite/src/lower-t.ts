// Compile-time lowering for <T is={Class}> from solid-tiga.
//
// At runtime <T> is a component: a memo on `is` and a spread of every other
// prop, one effect for all of them. When `is` names an import (`is={Mesh}`,
// `is={THREE.Mesh}`), the class can't change, so this pass rewrites the
// element into a plain tag before Solid compiles it:
//
//   <T is={TorusGeometry} args={[1, 0.3]} />
//   ->  <tiga-torus-geometry-1a2b3c args={[1, 0.3]} />
//       registerTag("tiga-torus-geometry-1a2b3c", TorusGeometry)
//
// Solid then compiles it like <mesh>: literal props and args go to
// createElement, every dynamic prop gets its own binding. A dynamic `is`
// (`is={kind().Class}`) stays a <T> component.

import { createHash } from "node:crypto"
import { dirname, resolve } from "node:path"
import MagicString, { type SourceMap } from "magic-string"
import { parseAst } from "vite"

export interface Node {
  type: string
  start: number
  end: number
  [key: string]: unknown
}

interface Binding {
  source: string
  imported: string
  namespace: boolean
}

/** Names a pattern declares: `a`, `{ a, b: c }`, `[a, ...rest]`, `a = 1`. */
function patternNames(node: Node | null | undefined, into: Set<string>): void {
  if (!node) return
  if (node.type === "Identifier") into.add(node["name"] as string)
  else if (node.type === "ObjectPattern") {
    for (const property of node["properties"] as Node[]) {
      patternNames((property["value"] as Node | undefined) ?? (property["argument"] as Node), into)
    }
  } else if (node.type === "ArrayPattern") {
    for (const element of node["elements"] as Array<Node | null>) patternNames(element, into)
  } else if (node.type === "RestElement") patternNames(node["argument"] as Node, into)
  else if (node.type === "AssignmentPattern") patternNames(node["left"] as Node, into)
}

/**
 * Every name the module declares outside its imports. A class import that
 * any scope redeclares is not lowered: telling which binding `is` reads
 * needs scope analysis, and the runtime <T> is always right.
 */
function declaredNames(body: Node[]): Set<string> {
  const names = new Set<string>()
  walk(body, (node) => {
    if (node.type === "VariableDeclarator") patternNames(node["id"] as Node, names)
    else if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      if (node["id"]) patternNames(node["id"] as Node, names)
      for (const param of node["params"] as Node[]) patternNames(param, names)
    } else if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      if (node["id"]) patternNames(node["id"] as Node, names)
    } else if (node.type === "CatchClause") patternNames(node["param"] as Node | null, names)
  })
  return names
}

const kebab = (name: string): string =>
  name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/[^a-zA-Z0-9-]/g, "-")
    .toLowerCase()

export function walk(node: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (node === null || typeof node !== "object") return
  const value = node as Node
  if (typeof value.type === "string") visit(value)
  for (const key in value) {
    if (key !== "start" && key !== "end" && key !== "type") walk(value[key], visit)
  }
}

/** Lowered code and its source map. */
export interface LoweredT {
  code: string
  map: SourceMap
}

/**
 * Rewrite each `<T is={Import}>` in `code` into a registered tag. Returns
 * undefined when there is nothing to lower.
 */
export function lowerT(code: string, id: string): LoweredT | undefined {
  if (!code.includes("solid-tiga") || !code.includes("is={")) return undefined
  const lang = id.endsWith(".tsx") ? "tsx" : "jsx"
  let ast: { body: Node[] }
  try {
    ast = parseAst(code, { lang }) as unknown as { body: Node[] }
  } catch {
    return undefined
  }

  const bindings = new Map<string, Binding>()
  let tLocal: string | undefined
  let lastImportEnd = 0
  for (const statement of ast.body) {
    if (statement.type !== "ImportDeclaration") continue
    lastImportEnd = statement.end
    const source = (statement["source"] as { value: string }).value
    for (const specifier of statement["specifiers"] as Node[]) {
      const local = (specifier["local"] as { name: string }).name
      if (specifier.type === "ImportNamespaceSpecifier") {
        bindings.set(local, { source, imported: "*", namespace: true })
        continue
      }
      const imported =
        specifier.type === "ImportDefaultSpecifier"
          ? "default"
          : ((specifier["imported"] as { name?: string; value?: string }).name ??
            (specifier["imported"] as { value: string }).value)
      if (source === "solid-tiga" && imported === "T") tLocal = local
      else bindings.set(local, { source, imported, namespace: false })
    }
  }
  if (tLocal === undefined) return undefined

  const shadowed = declaredNames(ast.body)
  const edits: Array<{ start: number; end: number; text: string }> = []
  const registered = new Map<string, { value: string; className: string }>()
  const where = (source: string): string =>
    source.startsWith(".") ? resolve(dirname(id), source) : source

  walk(ast.body, (node) => {
    if (node.type !== "JSXElement") return
    const opening = node["openingElement"] as Node
    const name = opening["name"] as Node
    if (name.type !== "JSXIdentifier" || name["name"] !== tLocal) return
    const attributes = opening["attributes"] as Node[]
    const is = attributes.find(
      (attribute) =>
        attribute.type === "JSXAttribute" && (attribute["name"] as Node)["name"] === "is",
    )
    const expression = (is?.["value"] as Node | undefined)?.["expression"] as Node | undefined
    if (!is || !expression) return

    let key: string | undefined
    let className: string | undefined
    if (expression.type === "Identifier") {
      if (shadowed.has(expression["name"] as string)) return
      const binding = bindings.get(expression["name"] as string)
      if (binding && !binding.namespace) {
        key = `${where(binding.source)}#${binding.imported}`
        className =
          binding.imported === "default" ? (expression["name"] as string) : binding.imported
      }
    } else if (
      expression.type === "MemberExpression" &&
      !expression["computed"] &&
      (expression["object"] as Node).type === "Identifier" &&
      (expression["property"] as Node).type === "Identifier"
    ) {
      const object = (expression["object"] as Node)["name"] as string
      const binding = shadowed.has(object) ? undefined : bindings.get(object)
      if (binding?.namespace) {
        className = (expression["property"] as Node)["name"] as string
        key = `${where(binding.source)}#${className}`
      }
    }
    if (key === undefined || className === undefined) return

    const hash = createHash("sha1").update(key).digest("hex").slice(0, 6)
    const tag = `tiga-${kebab(className)}-${hash}`
    registered.set(tag, { value: code.slice(expression.start, expression.end), className })
    edits.push({ start: name.start, end: name.end, text: tag })
    // The attribute and the space before it.
    let from = is.start
    while (from > 0 && /\s/.test(code[from - 1] ?? "")) from--
    edits.push({ start: from, end: is.end, text: "" })
    const closing = node["closingElement"] as Node | null
    if (closing) {
      const closingName = closing["name"] as Node
      edits.push({ start: closingName.start, end: closingName.end, text: tag })
    }
  })
  if (edits.length === 0) return undefined

  const out = new MagicString(code)
  for (const edit of edits) {
    if (edit.text === "") out.remove(edit.start, edit.end)
    else out.overwrite(edit.start, edit.end, edit.text)
  }
  const register = [...registered]
    .map(
      ([tag, { value, className }]) =>
        `__tigaRegisterTag(${JSON.stringify(tag)}, ${value}, ${JSON.stringify(className)}, { replace: true });`,
    )
    .join("\n")
  // After the imports, so the classes exist and every tag is bound before
  // any top-level render() in this module runs.
  out.appendLeft(
    lastImportEnd,
    `\nimport { registerTag as __tigaRegisterTag } from "solid-tiga";\n${register}\n`,
  )
  return { code: out.toString(), map: out.generateMap({ source: id, hires: true }) }
}
