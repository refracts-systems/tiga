import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

// Reads the files the examples run, so the code on a page is the code that runs.

export const read = (path) => readFileSync(`src/${path}`, "utf8").trimEnd()
export const lines = (code) => code.split("\n").length

/** The 1-based line numbers of `after` that `before` does not have, in order. */
export function added(before, after) {
  const a = before.split("\n").map((l) => l.trim())
  const b = after.split("\n").map((l) => l.trim())
  const common = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const fresh = []
  let i = 0
  for (let j = 0; j < b.length;) {
    if (i < a.length && a[i] === b[j]) {
      i++
      j++
    } else if (i < a.length && common[i + 1][j] >= common[i][j + 1]) i++
    else fresh.push(++j)
  }
  return fresh.filter((line) => b[line - 1] !== "")
}

/** The line numbers to show for a change: the added lines, with `around` lines of context. */
export function excerpt(code, fresh, around = 1) {
  const total = lines(code)
  const keep = new Set()
  for (const line of fresh) {
    for (let n = line - around; n <= line + around; n++) if (n >= 1 && n <= total) keep.add(n)
  }
  // A single hidden line reads better shown.
  for (let n = 2; n < total; n++) if (keep.has(n - 1) && keep.has(n + 1)) keep.add(n)
  return keep
}

/** An example's own file, then the scenery it imports, and what that imports. */
export function filesOf(example, level) {
  const files = [`examples/${example}/${level}.jsx`]
  if (existsSync(`src/examples/${example}/App.jsx`)) files.push(`examples/${example}/App.jsx`)
  for (const file of files) {
    for (const [, path] of read(file).matchAll(/from "(\.\.?\/[^"]+)"/g)) {
      const found = join(dirname(file), path).replaceAll("\\", "/")
      if (!files.includes(found)) files.push(found)
    }
  }
  return files
}
