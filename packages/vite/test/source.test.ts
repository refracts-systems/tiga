import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyEditorWrite,
  EditorState,
  parseSource,
  tagSources,
  writeSource,
} from "@solid-tiga/vite"
import { describe, expect, test } from "vitest"

const dom = new Set(["div", "span"])
const tag = (code: string): string => tagSources(code, "/a.jsx", "src/a.jsx", dom)?.code ?? ""
const sources = (code: string): string[] =>
  [...tag(code).matchAll(/__tigaSource="([^"]+)"/g)].map((m) => m[1] ?? "")

describe("tagSources", () => {
  test("tags Tiga tags and <T>, with the line and column of each", () => {
    const code = `import { T } from "solid-tiga"
const A = () => (
  <group>
    <T is={Mesh} />
  </group>
)`
    const found = sources(code).map((s) => parseSource(s))
    expect(found.map((s) => [s?.file, s?.line, s?.column])).toEqual([
      ["src/a.jsx", 3, 3],
      ["src/a.jsx", 4, 5],
    ])
    expect(tag(code)).toContain(`<group __tigaSource="src/a.jsx:3:3:`)
  })

  test("leaves DOM tags, components, fragments and a T from elsewhere alone", () => {
    const code = `import { T } from "./mine"
const A = () => <><div><span /></div><Box /><T /><mesh /></>`
    expect(sources(code)).toHaveLength(1)
    expect(tag(code)).toContain("<mesh __tigaSource=")
  })

  test("counts columns in UTF-16 after non-ASCII text", () => {
    const code = `// é 🎲\nconst a = <mesh />`
    expect(parseSource(sources(code)[0] ?? "")).toMatchObject({ line: 2, column: 11 })
  })

  test("returns nothing for a file without Tiga elements", () => {
    expect(tagSources(`const a = <div />`, "/a.jsx", "a.jsx", dom)).toBeUndefined()
  })
})

describe("writeSource", () => {
  const code = `const A = () => (
  <mesh position={[0, -1, 2]} scale={1} name="box">
    <boxGeometry />
  </mesh>
)`
  const at = { line: 2, column: 3, tag: "mesh" }

  test("overwrites literals and nothing else", () => {
    const out = writeSource(code, "/a.jsx", {
      ...at,
      props: { position: [1.23456, 0, -0], scale: 2 },
    })
    expect("code" in out && out.code).toBe(
      code.replace("[0, -1, 2]", "[1.2346, 0, 0]").replace("scale={1}", "scale={2}"),
    )
  })

  test("adds a missing attribute after the last one", () => {
    const out = writeSource(code, "/a.jsx", { ...at, props: { rotation: [0, 1.5, 0] } })
    expect("code" in out && out.code).toContain(`name="box" rotation={[0, 1.5, 0]}>`)
  })

  test("refuses an expression, a pierced prop, and a tag that moved", () => {
    const dynamic = `const A = () => <mesh position={pos()} />`
    expect(
      writeSource(dynamic, "/a.jsx", {
        line: 1,
        column: 17,
        tag: "mesh",
        props: { position: [1, 2, 3] },
      }),
    ).toEqual({ error: "<mesh> position is not a literal, so the editor leaves it alone" })
    const pierced = `const A = () => <mesh position-x={1} />`
    expect(
      writeSource(pierced, "/a.jsx", {
        line: 1,
        column: 17,
        tag: "mesh",
        props: { position: [1, 2, 3] },
      }),
    ).toEqual({ error: "<mesh> sets position-x, so position can't be written whole" })
    expect(writeSource(code, "/a.jsx", { ...at, line: 3, props: { scale: 2 } })).toEqual({
      error: "no <mesh> at 3:3 any more",
    })
  })
})

/** A temp project with one tagged file. */
async function setup(code: string) {
  const root = await mkdtemp(join(tmpdir(), "tiga-editor-"))
  await writeFile(join(root, "a.jsx"), code)
  const state = new EditorState(root)
  state.tagged.add("a.jsx")
  const tags = (tagSources(code, "/a.jsx", "a.jsx", dom)?.code ?? "").matchAll(
    /__tigaSource="([^"]+)"/g,
  )
  const read = () => readFile(join(root, "a.jsx"), "utf8")
  return { state, tagged: [...tags].map((m) => m[1] ?? ""), read }
}

describe("applyEditorWrite", () => {
  test("writes a tagged file and refuses an untagged one", async () => {
    const { state, tagged, read } = await setup(`const A = () => <mesh position={[0, 0, 0]} />\n`)
    const write = { source: tagged[0] ?? "", props: { position: [1, 2, 3] } }
    expect(await applyEditorWrite(new EditorState(state.root), write)).toMatchObject({
      error: /not in a tagged file/,
    })
    expect(await applyEditorWrite(state, write)).toEqual({ ok: true })
    expect(await read()).toContain("position={[1, 2, 3]}")
  })

  test("follows its own writes, so tags on the page stay usable", async () => {
    // Two elements on one line: a longer value for the first moves the second.
    const { state, tagged, read } = await setup(
      `const A = () => <><mesh position={[0, 0, 0]} /><mesh scale={1} /></>\n`,
    )
    const [first = "", second = ""] = tagged
    expect(
      await applyEditorWrite(state, { source: first, props: { position: [10.5, -2, 3.25] } }),
    ).toEqual({ ok: true })
    expect(await applyEditorWrite(state, { source: second, props: { scale: 2 } })).toEqual({
      ok: true,
    })
    expect(
      await applyEditorWrite(state, { source: first, props: { rotation: [0, 1, 0] } }),
    ).toEqual({ ok: true })
    expect(await read()).toBe(
      `const A = () => <><mesh position={[10.5, -2, 3.25]} rotation={[0, 1, 0]} /><mesh scale={2} /></>\n`,
    )
  })

  test("refuses a tag after someone else changed the file", async () => {
    const { state, tagged, read } = await setup(`const A = () => <mesh scale={1} />\n`)
    await writeFile(join(state.root, "a.jsx"), `\n${await read()}`)
    expect(
      await applyEditorWrite(state, { source: tagged[0] ?? "", props: { scale: 2 } }),
    ).toMatchObject({
      error: /changed since/,
    })
  })
})
