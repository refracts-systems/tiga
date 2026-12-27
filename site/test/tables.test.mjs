import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

/** The members of `interface name` in a type file, without those it inherits. */
function members(file, name) {
  const code = readFileSync(file, "utf8")
  const body = new RegExp(`interface ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(code)
  assert.ok(body, `${name} is in ${file}`)
  return [...body[1].matchAll(/^ {2}(?:readonly )?"?([\w-]+)"?(?:\?|\(|:)/gm)].map(([, key]) => key)
}

/** The names in the first column of the tables of a page, under these headings. */
function rows(page, headings) {
  const text = readFileSync(`src/content/${page}.mdx`, "utf8")
  return headings.flatMap((heading) => {
    const section = text.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0]
    assert.ok(section, `${page} has "${heading}"`)
    return [...section.matchAll(/^\| (`[^|]+) \|/gm)].flatMap(([, cell]) =>
      [...cell.matchAll(/`([\w-]+)[^`]*`/g)].map(([, key]) => key),
    )
  })
}

const web = "node_modules/@solid-tiga/web/dist/index.d.ts"
const tables = [
  {
    page: "web/canvas",
    headings: ["What the scene looks like", "How it draws", "What it tells you", "The element"],
    has: [...members(web, "CanvasProps"), ...members(web, "CanvasSettingsProps")],
    inside: ["children"],
  },
  {
    page: "web/start-canvas",
    headings: ["Options"],
    has: members(web, "StartCanvasOptions"),
    // For tests of the package itself.
    inside: ["now", "onPageHide", "visibility"],
  },
  {
    page: "editor/editor",
    headings: ["Props"],
    has: members("node_modules/@solid-tiga/web/dist/editor.d.ts", "EditorProps"),
    inside: ["children"],
  },
  {
    page: "vite/tiga",
    headings: ["Options"],
    has: members("node_modules/@solid-tiga/vite/dist/index.d.ts", "TigaPluginOptions"),
    inside: [],
  },
  {
    page: "test/render-test",
    headings: ["Options"],
    // The site does not install this package. It releases in step with the others.
    has: members("../packages/test/src/render.ts", "RenderTestOptions"),
    inside: [],
  },
]

for (const { page, headings, has, inside } of tables) {
  test(`the tables of ${page} name every prop, and only those that exist`, () => {
    assert.ok(has.length > 3)
    assert.deepEqual([...rows(page, headings), ...inside].toSorted(), has.toSorted())
  })
}
