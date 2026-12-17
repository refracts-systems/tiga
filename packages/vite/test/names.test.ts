import { transform } from "@solidjs/compiler"
import { nameBindings, tigaSolidOptions } from "@solid-tiga/vite"
import { describe, expect, test } from "vitest"

const compile = (code: string, options = {}): string =>
  transform(code, { filename: "a.jsx", ...tigaSolidOptions(options) }).code

const named = (code: string, options = {}): string | undefined =>
  nameBindings(compile(code, options), "a.jsx")?.code

describe("nameBindings", () => {
  test("names a Tiga element's effect by tag and prop, as the DOM output would", () => {
    const code = named(`export const A = (p) => <mesh position={p.pos} rotation-y={p.r()} />`)
    expect(code).toContain(`{ name: "mesh.position, mesh.rotation-y" }`)
  })

  test("lists every element of a template, since the compiler gives a template one effect", () => {
    const code = named(
      `export const A = (p) => <mesh visible={p.v}><meshBasicMaterial color={p.c} /></mesh>`,
    )
    expect(code).toContain(`{ name: "mesh.visible, meshBasicMaterial.color" }`)
  })

  test("leaves DOM effects alone: they come from @solidjs/web, and the compiler names them", () => {
    const code = named(`export const A = (p) => <><div title={p.t} /><mesh visible={p.v} /></>`)
    expect(code).toContain(`{ name: "mesh.visible" }`)
    expect(code?.match(/\{ name: /g)).toHaveLength(1)
  })

  test("works for universal output too", () => {
    const code = named(`export const A = (p) => <mesh visible={p.v} />`, { dom: false })
    expect(code).toContain(`{ name: "mesh.visible" }`)
  })

  test("returns undefined when nothing is reactive", () => {
    expect(named(`export const A = () => <mesh visible />`)).toBeUndefined()
    expect(nameBindings(`export const x = 1`, "a.js")).toBeUndefined()
  })

  test("keeps a source map", () => {
    const result = nameBindings(compile(`export const A = (p) => <mesh visible={p.v} />`), "a.jsx")
    expect(result?.map.sources).toEqual(["a.jsx"])
  })
})
