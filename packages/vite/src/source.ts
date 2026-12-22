// The editor's two compile-time halves, dev only (`tiga({ editor: true })`):
//
// tagSources() adds __tigaSource="file:line:column:hash" to each Tiga element,
// so the running scene knows where every object is written.
//
// writeSource() puts a value the editor changed (a dragged position) back into
// that element's attribute in the file on disk. It only rewrites literals:
// `position={[0, 1, 0]}` can change, `position={pos()}` can't.

import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import MagicString, { type SourceMap } from "magic-string"
import { parseAst } from "vite"
import { walk, type Node } from "./lower-t.ts"

const SOURCE_PROP = "__tigaSource"
/** Marks an element written inside a list callback: one edit would change every item. */
const LIST_PROP = "__tigaList"

/** Solid's components that call their children once per item. */
const listComponents = new Set(["For", "Index", "Repeat"])

/** Visit each node with its ancestors, innermost last. */
function walkUp(
  node: unknown,
  visit: (node: Node, up: readonly Node[]) => void,
  up: Node[] = [],
): void {
  if (Array.isArray(node)) {
    for (const item of node) walkUp(item, visit, up)
    return
  }
  if (node === null || typeof node !== "object") return
  const value = node as Node
  const typed = typeof value.type === "string"
  if (typed) visit(value, up)
  if (typed) up.push(value)
  for (const key in value) {
    if (key !== "start" && key !== "end" && key !== "type") walkUp(value[key], visit, up)
  }
  if (typed) up.pop()
}

/**
 * The list an element is written in, from its ancestors: "<For>" when it sits
 * in the function a <For>, <Index> or <Repeat> calls per item, ".map()" in the
 * callback of an array's map. Undefined outside any list.
 */
function listOf(up: readonly Node[]): string | undefined {
  for (let i = up.length - 1; i > 0; i--) {
    const fn = up[i]!
    if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") continue
    const parent = up[i - 1]!
    if (parent.type === "JSXExpressionContainer") {
      const element = up[i - 2]
      if (element?.type !== "JSXElement") continue
      const name = tagNameOf(element["openingElement"] as Node)
      if (name !== undefined && listComponents.has(name)) return `<${name}>`
    } else if (parent.type === "CallExpression") {
      const callee = parent["callee"] as Node
      const property = callee.type === "MemberExpression" ? (callee["property"] as Node) : undefined
      const method = property?.type === "Identifier" ? (property["name"] as string) : undefined
      if ((method === "map" || method === "flatMap") && (parent["arguments"] as Node[])[0] === fn) {
        return `.${method}()`
      }
    }
  }
  return undefined
}

/** First 8 hex digits of the file's SHA-1: the version of the file a tag points into. */
export function contentHash(code: string): string {
  return createHash("sha1").update(code).digest("hex").slice(0, 8)
}

function parse(code: string, id: string): Node[] | undefined {
  try {
    const lang = id.endsWith(".tsx") ? "tsx" : "jsx"
    return (parseAst(code, { lang }) as unknown as { body: Node[] }).body
  } catch {
    return undefined
  }
}

/** Offset → 1-based line and column. */
function lineColumn(code: string, offset: number): { line: number; column: number } {
  let line = 1
  let start = 0
  for (let i = code.indexOf("\n"); i !== -1 && i < offset; i = code.indexOf("\n", i + 1)) {
    line++
    start = i + 1
  }
  return { line, column: offset - start + 1 }
}

/** 1-based line and column → offset, or -1 past the end. */
function offsetOf(code: string, line: number, column: number): number {
  let start = 0
  for (let l = 1; l < line; l++) {
    const next = code.indexOf("\n", start)
    if (next === -1) return -1
    start = next + 1
  }
  return start + column - 1
}

/** The local name `T` is imported under from solid-tiga, if any. */
function localT(body: Node[]): string | undefined {
  for (const statement of body) {
    if (statement.type !== "ImportDeclaration") continue
    if ((statement["source"] as { value: string }).value !== "solid-tiga") continue
    for (const specifier of statement["specifiers"] as Node[]) {
      const imported = specifier["imported"] as { name?: string } | undefined
      if (imported?.name === "T") return (specifier["local"] as { name: string }).name
    }
  }
  return undefined
}

function tagNameOf(opening: Node): string | undefined {
  const name = opening["name"] as Node
  return name.type === "JSXIdentifier" ? (name["name"] as string) : undefined
}

export interface TaggedSource {
  code: string
  map: SourceMap
}

/**
 * Add `__tigaSource` to every Tiga element in `code`: lower-case tags not in
 * `domTags`, and `<T>` from solid-tiga. Components, fragments and DOM tags
 * are left alone. `file` is what the tag records, usually the path from the
 * project root.
 */
export function tagSources(
  code: string,
  id: string,
  file: string,
  domTags: ReadonlySet<string>,
): TaggedSource | undefined {
  if (!code.includes("<")) return undefined
  const body = parse(code, id)
  if (!body) return undefined
  const t = localT(body)
  const hash = contentHash(code)
  const out = new MagicString(code)
  let tagged = 0
  walkUp(body, (node, up) => {
    if (node.type !== "JSXOpeningElement") return
    const tag = tagNameOf(node)
    if (tag === undefined) return
    const intrinsic = /^[a-z]/.test(tag) && !domTags.has(tag)
    if (!intrinsic && tag !== t) return
    const { line, column } = lineColumn(code, node.start)
    const name = node["name"] as Node
    const list = listOf(up)
    const marks = list === undefined ? "" : ` ${LIST_PROP}="${list}"`
    // After the type arguments, if any: <T<typeof Mesh> is={Mesh}>.
    const end = (node["typeArguments"] as Node | null | undefined)?.end ?? name.end
    out.appendLeft(end, ` ${SOURCE_PROP}="${file}:${line}:${column}:${hash}"${marks}`)
    tagged++
  })
  if (tagged === 0) return undefined
  return { code: out.toString(), map: out.generateMap({ source: id, hires: true }) }
}

/** "file:line:column:hash" → its parts. The file may itself contain colons (C:/...). */
export function parseSource(
  source: string,
): { file: string; line: number; column: number; hash: string } | undefined {
  const match = /^(.*):(\d+):(\d+):([0-9a-f]{8})$/.exec(source)
  if (!match) return undefined
  const [, file = "", line = "0", column = "0", hash = ""] = match
  return { file, line: Number(line), column: Number(column), hash }
}

/** A value the editor can write: a number, a string, a boolean, or a list of numbers. */
export type SourceValue = number | string | boolean | readonly number[]

export interface SourceEdit {
  line: number
  column: number
  /** If given, the element's tag must still be this. */
  tag?: string
  props: Readonly<Record<string, SourceValue>>
  /**
   * Props that may be added when the element doesn't set them. Default: any.
   * The editor adds only transforms: an attribute added before a
   * `{...props}` spread would be overridden by it at runtime.
   */
  add?: readonly string[]
}

/** One change writeSource made: `delta` characters more from offset `at` on. */
export interface Shift {
  at: number
  delta: number
}

export type WriteResult = { code: string; shifts: Shift[] } | { error: string }

/**
 * Four decimals, and four significant digits for anything smaller: a
 * shadow-bias of -0.00004 must not become 0. Below 1e-10 it is float noise.
 */
function round(value: number): string {
  const size = Math.abs(value)
  if (size < 1e-10) return "0"
  const decimals = Math.min(20, Math.max(4, 3 - Math.floor(Math.log10(size))))
  return String(Number(value.toFixed(decimals)))
}

/** Can `value` be written? It came as JSON from the page, where NaN turns into null. */
function isSourceValue(value: unknown): value is SourceValue {
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => Number.isFinite(item))
  return typeof value === "string" || typeof value === "boolean"
}

/**
 * A JSX attribute string has no escapes, and decodes HTML entities: one
 * that needs an escape, or holds an &, goes in braces, where JSON's
 * escapes are JavaScript's.
 */
function format(value: SourceValue): string {
  if (typeof value === "number") return `{${round(value)}}`
  if (typeof value === "boolean") return `{${String(value)}}`
  if (typeof value === "string") {
    // Plain only when JSON needs no escape for it: a tab or another control
    // character would be read back as a backslash and a letter.
    const json = JSON.stringify(value)
    return json === `"${value}"` && !value.includes("&") ? json : `{${json}}`
  }
  return `{[${value.map(round).join(", ")}]}`
}

const nameOf = (attribute: Node): string =>
  ((attribute["name"] as Node)["name"] as string | undefined) ?? ""

/** A literal the editor may overwrite: 1, -1, "red", true, [0, -1, 2]. */
function isLiteral(node: Node): boolean {
  if (node.type === "Literal") {
    const value = node["value"]
    return typeof value === "number" || typeof value === "string" || typeof value === "boolean"
  }
  if (node.type === "UnaryExpression") {
    return node["operator"] === "-" && isLiteral(node["argument"] as Node)
  }
  if (node.type === "ArrayExpression") {
    return (node["elements"] as Array<Node | null>).every(
      (element) => element !== null && element.type !== "ArrayExpression" && isLiteral(element),
    )
  }
  return false
}

/** The value of a literal isLiteral() accepted. */
function literalValue(node: Node): SourceValue {
  if (node.type === "Literal") return node["value"] as number | string | boolean
  if (node.type === "UnaryExpression") return -(literalValue(node["argument"] as Node) as number)
  return (node["elements"] as Node[]).map((element) => literalValue(element) as number)
}

/** The opening tag at line:column, or why there is none. */
function openingAt(
  code: string,
  id: string,
  at: { line: number; column: number; tag?: string },
): { opening: Node; tag: string; attributes: Node[] } | { error: string } {
  const body = parse(code, id)
  if (!body) return { error: "the file does not parse" }
  const offset = offsetOf(code, at.line, at.column)
  let opening: Node | undefined
  walk(body, (node) => {
    if (node.type === "JSXOpeningElement" && node.start === offset) opening = node
  })
  const tag = opening ? tagNameOf(opening) : undefined
  if (!opening || tag === undefined || (at.tag !== undefined && tag !== at.tag)) {
    return { error: `no <${at.tag ?? "element"}> at ${at.line}:${at.column} any more` }
  }
  const attributes = (opening["attributes"] as Node[]).filter(
    (attribute) => attribute.type === "JSXAttribute",
  )
  return { opening, tag, attributes }
}

/** What an element sets: its literal props by value, and the names of the rest. */
export interface ElementLiterals {
  /** Props written as literals, as written: `"red"` stays a string. A bare `castShadow` is true. */
  literals: Record<string, SourceValue>
  /** Props set some other way (`position={pos()}`, a spread), which the editor leaves alone. */
  other: string[]
}

/** Read the literal props of the element that starts at line:column. */
export function readLiterals(
  code: string,
  id: string,
  at: { line: number; column: number; tag?: string },
): ElementLiterals | { error: string } {
  const found = openingAt(code, id, at)
  if ("error" in found) return found
  const literals: Record<string, SourceValue> = {}
  const other: string[] = []
  for (const attribute of found.opening["attributes"] as Node[]) {
    if (attribute.type !== "JSXAttribute") {
      other.push("...")
      continue
    }
    const name = nameOf(attribute)
    if (name === SOURCE_PROP) continue
    const current = attribute["value"] as Node | null
    if (current === null) {
      literals[name] = true
      continue
    }
    const expression =
      current.type === "JSXExpressionContainer" ? (current["expression"] as Node) : current
    if (isLiteral(expression)) literals[name] = literalValue(expression)
    else other.push(name)
  }
  return { literals, other }
}

/**
 * Write `edit.props` into the element that starts at `edit.line:edit.column`.
 * An attribute that holds a literal is overwritten; a missing one is added
 * after the last attribute. Anything else is refused with a reason, and the
 * file is left as it was.
 */
export function writeSource(code: string, id: string, edit: SourceEdit): WriteResult {
  const found = openingAt(code, id, edit)
  if ("error" in found) return found
  const { opening, tag, attributes } = found
  const out = new MagicString(code)
  const shifts: Shift[] = []
  for (const [prop, value] of Object.entries(edit.props)) {
    const pierced = attributes.find((attribute) => nameOf(attribute).startsWith(`${prop}-`))
    if (pierced) {
      return { error: `<${tag}> sets ${nameOf(pierced)}, so ${prop} can't be written whole` }
    }
    const attribute = attributes.find((candidate) => nameOf(candidate) === prop)
    if (!attribute) {
      if (edit.add && !edit.add.includes(prop)) {
        return { error: `<${tag}> doesn't set ${prop}; add it in the file to edit it here` }
      }
      const last =
        attributes.at(-1) ??
        (opening["typeArguments"] as Node | null | undefined) ??
        (opening["name"] as Node)
      const text = ` ${prop}=${format(value)}`
      out.appendLeft(last.end, text)
      shifts.push({ at: last.end, delta: text.length })
      continue
    }
    const current = attribute["value"] as Node | null
    if (current === null) {
      // A bare `castShadow`: true. Write the value out.
      const text = `${prop}=${format(value)}`
      out.overwrite(attribute.start, attribute.end, text)
      shifts.push({ at: attribute.end, delta: text.length - (attribute.end - attribute.start) })
      continue
    }
    const expression =
      current.type === "JSXExpressionContainer" ? (current["expression"] as Node) : current
    if (!expression || !isLiteral(expression)) {
      return { error: `<${tag}> ${prop} is not a literal, so the editor leaves it alone` }
    }
    const text = format(value)
    out.overwrite(current.start, current.end, text)
    shifts.push({ at: current.end, delta: text.length - (current.end - current.start) })
  }
  return { code: out.toString(), shifts }
}

/** An offset in one version of a file, moved past the shifts that made the next. */
function shifted(offset: number, shifts: readonly Shift[]): number {
  let moved = offset
  for (const shift of shifts) if (shift.at <= offset) moved += shift.delta
  return moved
}

interface Version {
  code: string
  next: string
  shifts: Shift[]
}

/**
 * What the dev server remembers between editor writes. After a write it
 * skips the HMR update (the page already shows the new value), so elements
 * on the page keep tags that point into the file as it was. `versions` leads
 * from each of those old hashes to the file on disk now.
 */
export class EditorState {
  readonly root: string
  /** Files the tagging pass has seen, relative to root. */
  readonly tagged: Set<string> = new Set()
  /** "file:hash" → the file at that hash and how the next write changed it. */
  readonly versions: Map<string, Version> = new Map()
  /**
   * file → what the editor wrote to it, oldest first, until the watcher has
   * seen it: its HMR updates are skipped. Two quick writes can both be on
   * disk before the watcher reports the first.
   */
  readonly written: Map<string, string[]> = new Map()
  /** file → the last write or read queued on it. */
  readonly queue: Map<string, Promise<void>> = new Map()

  constructor(root: string) {
    this.root = root
  }

  /** Remember that the editor wrote `code` to `file`. */
  wrote(file: string, code: string): void {
    this.written.set(file, [...(this.written.get(file) ?? []), code])
  }

  /**
   * True while the file holds something the editor wrote. A watcher may
   * report one write more than once, so this stays true until the file holds
   * something else; writes older than the one seen are forgotten.
   */
  ownWrite(file: string, code: string): boolean {
    const mine = this.written.get(file) ?? []
    const at = mine.indexOf(code)
    if (at === -1) {
      this.written.delete(file)
      return false
    }
    this.written.set(file, mine.slice(at))
    return true
  }
}

/** What <Editor> sends when a drag ends or a prop is set. */
export interface EditorWrite {
  /** The element's __tigaSource. */
  source: string
  props: Record<string, SourceValue>
  /**
   * What JSX last gave the element for these props. When it isn't what the
   * element's own attribute says, a `{...spread}` set it, and the write is refused.
   */
  applied?: Record<string, unknown>
  /** Echoed in the answer, so the editor matches it to its write. */
  id?: number
}

/** Props the editor never writes: renderer policy, handlers, and `args` (a rebuild the page wouldn't show). */
const unwritable = new Set([
  SOURCE_PROP,
  LIST_PROP,
  "args",
  "attach",
  "children",
  "dispose",
  "key",
  "object",
  "ref",
])
/** A JSX attribute name, dashed ones (`material-color`) included. */
const propName = /^[A-Za-z_$][\w$]*(?:-[\w$]+)*$/
/** What the editor may add to an element that doesn't set it yet. */
const addable = ["position", "rotation", "scale"]

/** Why the editor may not write `prop`, or undefined if it may. */
function refused(prop: string): string | undefined {
  if (!propName.test(prop)) return `${JSON.stringify(prop)} is not a prop name`
  if (unwritable.has(prop) || /^on[A-Z]/.test(prop)) return `the editor doesn't write ${prop}`
  return undefined
}

/** Where a tag points in the file on disk now, following the editor's own writes. */
async function locate(
  state: EditorState,
  source: unknown,
): Promise<
  { file: string; path: string; code: string; line: number; column: number } | { error: string }
> {
  const where = parseSource(String(source))
  if (!where || !state.tagged.has(where.file)) {
    return { error: `${String(source)} is not in a tagged file` }
  }
  const path = resolve(state.root, where.file)
  const code = await readFile(path, "utf8")
  const now = contentHash(code)
  let { line, column } = where
  if (where.hash !== now) {
    // Follow the editor's own writes from the tagged version to this one.
    let hash = where.hash
    let version = state.versions.get(`${where.file}:${hash}`)
    if (!version) return { error: `${where.file} changed since this element was tagged` }
    let offset = offsetOf(version.code, line, column)
    while (version && hash !== now) {
      offset = shifted(offset, version.shifts)
      hash = version.next
      version = hash === now ? undefined : state.versions.get(`${where.file}:${hash}`)
    }
    if (hash !== now) return { error: `${where.file} changed since this element was tagged` }
    ;({ line, column } = lineColumn(code, offset))
  }
  return { file: where.file, path, code, line, column }
}

/** The prop a `{...spread}` sets instead of the element's own attribute, if one of `data.props` is. */
function spreadProp(state: EditorState, data: EditorWrite, code: string): string | undefined {
  const where = parseSource(data.source)
  if (!where || !data.applied) return undefined
  // The page runs the version its tags point into, not what the editor wrote since.
  const tagged = state.versions.get(`${where.file}:${where.hash}`)?.code ?? code
  const written = readLiterals(tagged, where.file, where)
  if ("error" in written || !written.other.includes("...")) return undefined
  return Object.keys(data.props).find((prop) => {
    const applied = data.applied?.[prop]
    if (applied === undefined || written.other.includes(prop)) return false
    return JSON.stringify(applied) !== JSON.stringify(written.literals[prop])
  })
}

/**
 * `task`, with anything it throws as an error for the editor: a file that
 * was renamed or is read only must not take the dev server down.
 */
async function answered<T>(task: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await task()
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** Run `task` after every earlier task on `file`: two writes must not both read the old file. */
function queued<T>(state: EditorState, file: string, task: () => Promise<T>): Promise<T> {
  const previous = state.queue.get(file) ?? Promise.resolve()
  const next = previous.then(task, task)
  const settled = next.then(
    () => undefined,
    () => undefined,
  )
  state.queue.set(file, settled)
  void settled.then(() => {
    if (state.queue.get(file) === settled) state.queue.delete(file)
  })
  return next
}

/**
 * Check one write from <Editor> and apply it to the file on disk. Refuses a
 * file the editor pass did not tag, or one someone else changed since.
 */
export async function applyEditorWrite(
  state: EditorState,
  data: EditorWrite,
): Promise<{ ok: true } | { error: string }> {
  for (const [prop, value] of Object.entries(data?.props ?? {})) {
    const reason = refused(prop)
    if (reason) return { error: reason }
    if (!isSourceValue(value)) {
      return { error: `${prop} can't be written: ${JSON.stringify(value)} is not a value to write` }
    }
  }
  const file = parseSource(String(data?.source))?.file ?? ""
  const write = async (): Promise<{ ok: true } | { error: string }> => {
    const found = await locate(state, data?.source)
    if ("error" in found) return found
    const { path, code, line, column } = found
    const spread = spreadProp(state, data, code)
    if (spread !== undefined) {
      return { error: `a {...spread} sets ${spread} here, so changing it would do nothing` }
    }
    const result = writeSource(code, path, { line, column, props: data.props, add: addable })
    if ("error" in result) return result
    state.versions.set(`${found.file}:${contentHash(code)}`, {
      code,
      next: contentHash(result.code),
      shifts: result.shifts,
    })
    state.wrote(found.file, result.code)
    await writeFile(path, result.code)
    return { ok: true }
  }
  return await queued(state, file, () => answered(write))
}

/** Read the literal props of the element a tag points at, for the editor's props panel. */
export async function applyEditorRead(
  state: EditorState,
  data: { source: string },
): Promise<ElementLiterals | { error: string }> {
  const file = parseSource(String(data?.source))?.file ?? ""
  const read = async (): Promise<ElementLiterals | { error: string }> => {
    const found = await locate(state, data?.source)
    if ("error" in found) return found
    const result = readLiterals(found.code, found.path, found)
    if ("error" in result) return result
    // Only what the editor would write.
    for (const name of Object.keys(result.literals)) {
      if (refused(name)) {
        delete result.literals[name]
        result.other.push(name)
      }
    }
    return result
  }
  return await queued(state, file, () => answered(read))
}
