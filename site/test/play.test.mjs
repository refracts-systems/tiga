import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { tigaSolidOptions } from "@solid-tiga/vite"
import { compile, compileAll } from "../src/play/compile.js"
import { packagesOf, resolve } from "../src/play/modules.js"
import { filesOf, read } from "../src/stage/code.mjs"

const options = tigaSolidOptions()
const offered = [
  ...readFileSync("src/play/imports.js", "utf8").matchAll(/^ {2}"?([@\w./-]+)"?: \(\) =>/gm),
].map(([, name]) => name)

test("the editor compiles every example, and offers all that they import", async () => {
  const needed = new Set()
  for (const example of readdirSync("src/examples")) {
    for (const file of readdirSync(`src/examples/${example}`)) {
      const files = Object.fromEntries(
        filesOf(example, file.slice(0, -4)).map((path) => [path, read(path)]),
      )
      // oxlint-disable-next-line no-await-in-loop -- one compiler.
      const bodies = await compileAll(files, options)
      for (const name of packagesOf(bodies)) needed.add(name)
    }
  }
  assert.ok(needed.size > 8)
  assert.deepEqual(
    [...needed].filter((name) => !offered.includes(name)),
    [],
  )
})

test("scene tags go to solid-tiga and page tags to @solidjs/web", () => {
  const body = compile(
    `export default () => <><mesh position={[x(), 0, 0]} /><input value={x()} /></>`,
    options,
  )
  const [, scene] = /var (\w+) = require\("solid-tiga"\)/.exec(body)
  const [, page] = /var (\w+) = require\("@solidjs\/web"\)/.exec(body)
  assert.match(body, new RegExp(`${scene}\\.createElement\\)\\("mesh"`))
  assert.match(body, new RegExp(`${page}\\.template\\)`))
  // solid-tiga has no setProperty.
  assert.doesNotMatch(body, new RegExp(`${scene}\\.setProperty`))
})

test("args that read a signal become a function, as with @solid-tiga/vite", () => {
  assert.match(
    compile(`export default () => <boxGeometry args={[size(), 1, 1]} />`, options),
    /args: \(\) => \[size\(\), 1, 1\]/,
  )
  assert.match(
    compile(`export default () => <boxGeometry args={[2, 1, 1]} />`, options),
    /args: \[2, 1, 1\]/,
  )
})

test("an error names its file and line", async () => {
  const files = { "a.jsx": "const a = 1", "b.jsx": "const a = 1\n\nconst b = <mesh><mesh>" }
  await assert.rejects(compileAll(files, options), { path: "b.jsx", line: 3 })
  assert.throws(() => compile("const a = <mesh", options), {
    line: 1,
    message: /^Unexpected token/,
  })
})

test("an import path is read from the file that has it", () => {
  assert.equal(resolve("examples/t/Full.jsx", "../../scenes/a.jsx"), "scenes/a.jsx")
  assert.equal(resolve("scenes/flock/a.jsx", "./b.js"), "scenes/flock/b.js")
})
