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
  walk(body, (node) => {
    if (node.type !== "JSXOpeningElement") return
    const tag = tagNameOf(node)
    if (tag === undefined) return
    const intrinsic = /^[a-z]/.test(tag) && !domTags.has(tag)
    if (!intrinsic && tag !== t) return
    const { line, column } = lineColumn(code, node.start)
    const name = node["name"] as Node
    out.appendLeft(name.end, ` ${SOURCE_PROP}="${file}:${line}:${column}:${hash}"`)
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

/** A value the editor can write: a number, a string, or a list of numbers. */
export type SourceValue = number | string | readonly number[]

export interface SourceEdit {
  line: number
  column: number
  /** If given, the element's tag must still be this. */
  tag?: string
  props: Readonly<Record<string, SourceValue>>
}

/** One change writeSource made: `delta` characters more from offset `at` on. */
export interface Shift {
  at: number
  delta: number
}

export type WriteResult = { code: string; shifts: Shift[] } | { error: string }

const round = (value: number): string => {
  const rounded = Math.round(value * 1e4) / 1e4
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function format(value: SourceValue): string {
  if (typeof value === "number") return `{${round(value)}}`
  if (typeof value === "string") return JSON.stringify(value)
  return `{[${value.map(round).join(", ")}]}`
}

const nameOf = (attribute: Node): string =>
  ((attribute["name"] as Node)["name"] as string | undefined) ?? ""

/** A literal the editor may overwrite: 1, -1, "red", [0, -1, 2]. */
function isLiteral(node: Node): boolean {
  if (node.type === "Literal") {
    const value = node["value"]
    return typeof value === "number" || typeof value === "string"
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

/**
 * Write `edit.props` into the element that starts at `edit.line:edit.column`.
 * An attribute that holds a literal is overwritten; a missing one is added
 * after the last attribute. Anything else is refused with a reason, and the
 * file is left as it was.
 */
export function writeSource(code: string, id: string, edit: SourceEdit): WriteResult {
  const body = parse(code, id)
  if (!body) return { error: "the file does not parse" }
  const offset = offsetOf(code, edit.line, edit.column)
  let opening: Node | undefined
  walk(body, (node) => {
    if (node.type === "JSXOpeningElement" && node.start === offset) opening = node
  })
  const tag = opening ? tagNameOf(opening) : undefined
  if (!opening || tag === undefined || (edit.tag !== undefined && tag !== edit.tag)) {
    return { error: `no <${edit.tag ?? "element"}> at ${edit.line}:${edit.column} any more` }
  }
  const attributes = (opening["attributes"] as Node[]).filter(
    (attribute) => attribute.type === "JSXAttribute",
  )
  const out = new MagicString(code)
  const shifts: Shift[] = []
  for (const [prop, value] of Object.entries(edit.props)) {
    const pierced = attributes.find((attribute) => nameOf(attribute).startsWith(`${prop}-`))
    if (pierced) {
      return { error: `<${tag}> sets ${nameOf(pierced)}, so ${prop} can't be written whole` }
    }
    const attribute = attributes.find((candidate) => nameOf(candidate) === prop)
    if (!attribute) {
      const last = attributes.at(-1) ?? (opening["name"] as Node)
      const text = ` ${prop}=${format(value)}`
      out.appendLeft(last.end, text)
      shifts.push({ at: last.end, delta: text.length })
      continue
    }
    const current = attribute["value"] as Node | null
    const expression =
      current?.type === "JSXExpressionContainer" ? (current["expression"] as Node) : current
    if (!current || !expression || !isLiteral(expression)) {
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
  /** file → the content the editor last wrote, so its HMR updates can be skipped. */
  readonly written: Map<string, string> = new Map()

  constructor(root: string) {
    this.root = root
  }

  /**
   * True while the file holds what the editor last wrote. A watcher may
   * report one write more than once, so this stays true until the file holds
   * something else.
   */
  ownWrite(file: string, code: string): boolean {
    if (this.written.get(file) === code) return true
    this.written.delete(file)
    return false
  }
}

/** What <Editor> sends when a drag ends. */
export interface EditorWrite {
  /** The element's __tigaSource. */
  source: string
  props: Record<string, SourceValue>
}

/**
 * Check one write from <Editor> and apply it to the file on disk. Refuses a
 * file the editor pass did not tag, or one someone else changed since.
 */
export async function applyEditorWrite(
  state: EditorState,
  data: EditorWrite,
): Promise<{ ok: true } | { error: string }> {
  const where = parseSource(String(data.source))
  if (!where || !state.tagged.has(where.file)) {
    return { error: `${String(data.source)} is not in a tagged file` }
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
  const result = writeSource(code, path, { line, column, props: data.props })
  if ("error" in result) return result
  state.versions.set(`${where.file}:${now}`, {
    code,
    next: contentHash(result.code),
    shifts: result.shifts,
  })
  state.written.set(where.file, result.code)
  await writeFile(path, result.code)
  return { ok: true }
}
