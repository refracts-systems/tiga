import { lowerT as lowerWithMap } from "@solid-tiga/vite"
import { describe, expect, test } from "vitest"

const lowerT = (code: string, id: string): string | undefined => lowerWithMap(code, id)?.code

const head = `import { T } from "solid-tiga"\nimport { Mesh, TorusGeometry } from "three"\n`
const tagsIn = (code: string): string[] =>
  [...code.matchAll(/<(tiga-[\w-]+)/g)].map((m) => m[1] ?? "")

describe("lowerT", () => {
  test("turns <T is={Import}> into a registered tag and drops `is`", () => {
    const out = lowerT(
      `${head}const a = <T is={Mesh} name="m"><T is={TorusGeometry} /></T>`,
      "/a.jsx",
    )
    expect(out).toMatch(/<tiga-mesh-[0-9a-f]{6} name="m">/)
    expect(out).toMatch(/<\/tiga-mesh-[0-9a-f]{6}>/)
    expect(out).toMatch(/<tiga-torus-geometry-[0-9a-f]{6} \/>/)
    expect(out).not.toContain("is={")
    expect(out).toContain('import { registerTag as __tigaRegisterTag } from "solid-tiga"')
    expect(out).toMatch(
      /__tigaRegisterTag\("tiga-mesh-[0-9a-f]{6}", Mesh, "Mesh", \{ replace: true \}\);/,
    )
  })

  test("registers after the imports, before other top-level code", () => {
    const out = lowerT(`${head}render(() => <T is={Mesh} />, root)`, "/a.jsx") ?? ""
    expect(out.indexOf("__tigaRegisterTag(")).toBeGreaterThan(out.indexOf('from "three"'))
    expect(out.indexOf("__tigaRegisterTag(")).toBeLessThan(out.indexOf("render("))
  })

  test("lowers namespace members and default imports", () => {
    const out = lowerT(
      `import { T } from "solid-tiga"\nimport * as THREE from "three"\nimport Knot from "./knot.js"\n` +
        `const a = <><T is={THREE.PointLight} /><T is={Knot} /></>`,
      "/src/a.jsx",
    )
    expect(tagsIn(out ?? "")).toEqual([
      expect.stringMatching(/^tiga-point-light-/),
      expect.stringMatching(/^tiga-knot-/),
    ])
  })

  test("gives a class one tag across files, and same-named local classes different tags", () => {
    const a = tagsIn(lowerT(`${head}const a = <T is={Mesh} />`, "/src/a.jsx") ?? "")
    const b = tagsIn(
      lowerT(
        `import { T } from "solid-tiga"\nimport * as THREE from "three"\nconst b = <T is={THREE.Mesh} />`,
        "/lib/b.tsx",
      ) ?? "",
    )
    expect(a).toEqual(b)
    const local = (dir: string): string[] =>
      tagsIn(
        lowerT(
          `import { T } from "solid-tiga"\nimport { Knot } from "./knot.js"\nconst k = <T is={Knot} />`,
          `${dir}/x.jsx`,
        ) ?? "",
      )
    expect(local("/one")).not.toEqual(local("/two"))
  })

  test("leaves a dynamic `is` as the <T> component", () => {
    const code = `${head}const a = <T is={kind().Class} />`
    expect(lowerT(code, "/a.jsx")).toBeUndefined()
  })

  test("follows an aliased import, and ignores a T from elsewhere", () => {
    expect(
      tagsIn(
        lowerT(
          `import { T as Three } from "solid-tiga"\nimport { Mesh } from "three"\nconst a = <Three is={Mesh} />`,
          "/a.jsx",
        ) ?? "",
      ),
    ).toHaveLength(1)
    expect(
      lowerT(
        `import { T } from "./my-t"\nimport { Mesh } from "three"\nconst a = <T is={Mesh} />`,
        "/a.jsx",
      ),
    ).toBeUndefined()
  })

  test("parses TypeScript in .tsx files", () => {
    const out = lowerT(
      `${head}const a = (n: number): unknown => <T<typeof Mesh> is={Mesh} position={[n as number, 0, 0]} />`,
      "/a.tsx",
    )
    expect(tagsIn(out ?? "")).toHaveLength(1)
  })

  test("skips a class name that any scope declares again", () => {
    const code = `${head}function Knot() { const Mesh = Group; return <T is={Mesh} /> }`
    expect(lowerT(code, "/a.jsx")).toBeUndefined()
    const ns = `import { T } from "solid-tiga"\nimport * as THREE from "three"\nconst f = (THREE) => <T is={THREE.Mesh} />`
    expect(lowerT(ns, "/a.jsx")).toBeUndefined()
  })

  test("returns a source map that points the moved code back", () => {
    const code = `${head}export const a = <T is={Mesh} name="m" />`
    const out = lowerWithMap(code, "/src/a.jsx")
    expect(out?.map.sources).toEqual(["/src/a.jsx"])
    expect(out?.map.mappings.length).toBeGreaterThan(0)
  })

  test("passes the class name for errors", () => {
    expect(lowerT(`${head}const a = <T is={Mesh} />`, "/a.jsx")).toMatch(
      /__tigaRegisterTag\("tiga-mesh-[0-9a-f]{6}", Mesh, "Mesh", \{ replace: true \}\)/,
    )
  })
})
