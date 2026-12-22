import { mkdtemp, readFile, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyEditorRead,
  applyEditorWrite,
  EditorState,
  parseSource,
  readLiterals,
  tagSources,
  writeSource,
} from "@solid-tiga/vite"
import { parseAst } from "vite"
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

  test("keeps a <T> with type arguments valid", () => {
    const code = `import { T } from "solid-tiga"\nconst a = <T<typeof Mesh> is={Mesh} />`
    const out = tagSources(code, "/a.tsx", "a.tsx", dom)?.code ?? ""
    expect(out).toContain(`<T<typeof Mesh> __tigaSource="a.tsx:2:11:`)
    expect(() => parseAst(out, { lang: "tsx" })).not.toThrow()
  })

  test("counts columns in UTF-16 after non-ASCII text", () => {
    const code = `// é 🎲\nconst a = <mesh />`
    expect(parseSource(sources(code)[0] ?? "")).toMatchObject({ line: 2, column: 11 })
  })

  test("marks elements written inside a list callback", () => {
    const code = `const A = () => (
  <group>
    <For each={xs()} fallback={<mesh name="none" />}>
      {(x) => (
        <mesh>
          <boxGeometry />
        </mesh>
      )}
    </For>
    <Index each={ys()}>{(y) => <points />}</Index>
    {zs.map((z) => <line />)}
    <mesh onClick={() => setOpen(true)} />
  </group>
)`
    const lists = [
      ...tag(code).matchAll(/<(\w+) __tigaSource="[^"]+"(?: __tigaList="([^"]+)")?/g),
    ].map((m) => `${m[1]} ${m[2] ?? "-"}`)
    expect(lists).toEqual([
      "group -",
      "mesh -", // the fallback shows once
      "mesh <For>",
      "boxGeometry <For>",
      "points <Index>",
      "line .map()",
      "mesh -", // a handler is not a list
    ])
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

  test("keeps small numbers, and drops float noise", () => {
    const light = `const A = () => <directionalLight shadow-bias={-0.0005} />`
    const write = (value: number) => {
      const props = { "shadow-bias": value }
      const out = writeSource(light, "/a.jsx", { line: 1, column: 17, props })
      return "code" in out ? /bias=\{(.*?)\}/.exec(out.code)?.[1] : out.error
    }
    expect(write(-0.000_04)).toBe("-0.00004")
    expect(write(0.000_012_347)).toBe("0.00001235")
    expect(write(0.1 + 0.2)).toBe("0.3")
    expect(write(1.2e-16)).toBe("0")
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

describe("literals beyond transforms", () => {
  const material = `const A = () => <meshStandardMaterial color="orange" roughness={0.5} wireframe transparent={false} map={tex} {...rest} />`
  const at = { line: 1, column: 17, tag: "meshStandardMaterial" }
  const write = (props: Record<string, number | string | boolean>, add?: string[]) => {
    const out = writeSource(material, "/a.jsx", { ...at, props, ...(add ? { add } : {}) })
    return "code" in out ? out.code : out.error
  }

  test("reads literals as written, and names the rest", () => {
    expect(readLiterals(material, "/a.jsx", at)).toEqual({
      literals: { color: "orange", roughness: 0.5, wireframe: true, transparent: false },
      other: ["map", "..."],
    })
  })

  test("writes booleans, a bare one included", () => {
    expect(write({ wireframe: false, transparent: true })).toContain(
      `wireframe={false} transparent={true}`,
    )
  })

  test("writes any string so the file still parses and holds it", () => {
    for (const text of [
      `say "hi"`,
      "back\\slash",
      "two\nlines",
      "a &amp; b",
      "tab\there",
      "plain",
    ]) {
      const code = write({ color: text })
      const ast = parseAst(code, { lang: "jsx" }) as unknown as { body: unknown[] }
      expect(ast.body).toHaveLength(1)
      const read = readLiterals(code, "/a.jsx", at)
      expect("literals" in read && read.literals["color"]).toBe(text)
    }
  })

  test("adds only the props it is allowed to add", () => {
    expect(write({ metalness: 1 }, ["position"])).toBe(
      "<meshStandardMaterial> doesn't set metalness; add it in the file to edit it here",
    )
  })
})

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

describe("applyEditorWrite checks", () => {
  test("refuses a prop name that isn't one, and props the editor never writes", async () => {
    const { state, tagged } = await setup(`const A = () => <mesh scale={1} />\n`)
    const source = tagged[0] ?? ""
    for (const prop of ["a={1} b", "args", "onClick", "ref", "__tigaSource"]) {
      expect(await applyEditorWrite(state, { source, props: { [prop]: 1 } })).toHaveProperty(
        "error",
      )
    }
  })

  test("answers with an error when the file is gone, and forgets nothing it needs", async () => {
    const { state, tagged } = await setup(`const A = () => <mesh scale={1} />\n`)
    const source = tagged[0] ?? ""
    await unlink(join(state.root, "a.jsx"))
    expect(await applyEditorWrite(state, { source, props: { scale: 2 } })).toMatchObject({
      error: /a\.jsx/,
    })
    expect(await applyEditorRead(state, { source })).toMatchObject({ error: /a\.jsx/ })
  })

  test("refuses a value it can't write, such as the null JSON makes of NaN", async () => {
    const code = `const A = () => <mesh scale={1} position={[0, 0, 0]} />\n`
    const { state, tagged, read } = await setup(code)
    const source = tagged[0] ?? ""
    for (const props of [{ scale: null }, { position: [null, 1, 2] }, { scale: { x: 1 } }]) {
      expect(await applyEditorWrite(state, { source, props: props as never })).toMatchObject({
        error: /can't be written/,
      })
    }
    expect(await applyEditorWrite(state, null as never)).toHaveProperty("error")
    expect(await read()).toBe(code)
  })

  test("refuses a prop that a spread sets on the page, now and after its own writes", async () => {
    const { state, tagged, read } = await setup(
      `const A = (p) => <><mesh {...p} /><mesh scale={1} {...p} /></>\n`,
    )
    const [bare = "", literal = ""] = tagged
    const spread = { error: /spread/ }
    // p sets position: an attribute before the spread would do nothing.
    expect(
      await applyEditorWrite(state, {
        source: bare,
        props: { position: [1, 2, 3] },
        applied: { position: [0, 1, 0] },
      }),
    ).toMatchObject(spread)
    expect(
      await applyEditorWrite(state, {
        source: literal,
        props: { scale: 3 },
        applied: { scale: 2 },
      }),
    ).toMatchObject(spread)
    // p sets neither: both land, twice.
    for (const scale of [4, 5]) {
      expect(
        await applyEditorWrite(state, { source: literal, props: { scale }, applied: { scale: 1 } }),
      ).toEqual({ ok: true })
      expect(await applyEditorWrite(state, { source: bare, props: { scale } })).toEqual({
        ok: true,
      })
    }
    expect(await read()).toBe(
      `const A = (p) => <><mesh scale={5} {...p} /><mesh scale={5} {...p} /></>\n`,
    )
  })

  test("adds transforms, but not other props", async () => {
    const { state, tagged, read } = await setup(`const A = () => <mesh scale={1} />\n`)
    const source = tagged[0] ?? ""
    expect(await applyEditorWrite(state, { source, props: { visible: false } })).toMatchObject({
      error: /doesn't set visible/,
    })
    expect(await applyEditorWrite(state, { source, props: { position: [1, 0, 0] } })).toEqual({
      ok: true,
    })
    expect(await read()).toBe(`const A = () => <mesh scale={1} position={[1, 0, 0]} />\n`)
  })

  test("lands two writes sent together, one after the other", async () => {
    const { state, tagged, read } = await setup(
      `const A = () => <meshStandardMaterial color="orange" roughness={1} />\n`,
    )
    const source = tagged[0] ?? ""
    const both = await Promise.all([
      applyEditorWrite(state, { source, props: { color: "red" } }),
      applyEditorWrite(state, { source, props: { roughness: 0.25 } }),
    ])
    expect(both).toEqual([{ ok: true }, { ok: true }])
    expect(await read()).toBe(
      `const A = () => <meshStandardMaterial color="red" roughness={0.25} />\n`,
    )
  })

  test("knows both of two quick writes as its own, so neither reloads the page", async () => {
    const { state, tagged, read } = await setup(`const A = () => <mesh scale={1} />\n`)
    const source = tagged[0] ?? ""
    await applyEditorWrite(state, { source, props: { scale: 2 } })
    const first = await read()
    await applyEditorWrite(state, { source, props: { scale: 3 } })
    const second = await read()
    expect(state.ownWrite("a.jsx", first)).toBe(true)
    expect(state.ownWrite("a.jsx", first)).toBe(true)
    expect(state.ownWrite("a.jsx", second)).toBe(true)
    expect(state.ownWrite("a.jsx", first)).toBe(false)
    expect(state.ownWrite("a.jsx", "someone else")).toBe(false)
  })

  test("reads an element's literals after its own writes moved it", async () => {
    const { state, tagged } = await setup(
      `const A = () => <><mesh position={[0, 0, 0]} /><meshBasicMaterial color="red" args={[x]} /></>\n`,
    )
    const [first = "", second = ""] = tagged
    await applyEditorWrite(state, { source: first, props: { position: [10.5, -2, 3.25] } })
    expect(await applyEditorRead(state, { source: second })).toEqual({
      literals: { color: "red" },
      other: ["args"],
    })
  })
})
