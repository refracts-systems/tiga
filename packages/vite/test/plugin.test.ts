import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import { tiga, tigaSolidOptions, domTagsFor, clashingTags } from "@solid-tiga/vite"
import { build, createServer, type Rollup } from "vite"
import { describe, expect, test } from "vitest"

const compile = (code: string, options = {}): string =>
  transform(code, { filename: "a.jsx", ...tigaSolidOptions(options) }).code

const fixture = fileURLToPath(new URL("./fixture", import.meta.url))
const src = (path: string): string => fileURLToPath(new URL(path, import.meta.url))
const alias = [
  { find: /^solid-tiga$/, replacement: src("../../tiga/src/index.ts") },
  { find: /^solid-tiga\/errors$/, replacement: src("../../tiga/src/errors.ts") },
]

describe("tigaSolidOptions", () => {
  test("routes DOM, SVG and MathML tags to @solidjs/web and the rest to tiga", () => {
    const out = compile(`
      const A = () => <div><svg><path d="M0" /></svg><math><mi>x</mi></math></div>
      const B = () => <mesh><boxGeometry /></mesh>
    `)
    expect(out).toMatch(/import \{ template as [\w$]+ \} from "@solidjs\/web"/)
    expect(out).toMatch(/import \{ createElement as [\w$]+ \} from "solid-tiga"/)
    expect(out).toContain('("mesh")')
    expect(out).not.toMatch(/createElement\w*\("div"\)/)
  })

  test("a DOM-only file compiles as plain Solid DOM output", () => {
    const out = compile(`const A = () => <div><span>hi</span></div>`)
    expect(out).toContain('from "@solidjs/web"')
    expect(out).not.toContain('from "solid-tiga"')
  })

  test("a Tiga-only file imports nothing from @solidjs/web", () => {
    const out = compile(`const B = () => <group><mesh /></group>`)
    expect(out).toContain('from "solid-tiga"')
    expect(out).not.toContain("@solidjs/web")
  })

  test("components bridge the renderers: Tiga children inside a DOM parent", () => {
    const out = compile(`const A = () => <div><Canvas><mesh /></Canvas></div>`)
    expect(out).toContain('from "@solidjs/web"')
    expect(out).toContain('("mesh")')
  })

  test("a DOM tag directly inside a Tiga tag fails at compile time", () => {
    expect(() => compile(`const B = () => <mesh><div /></mesh>`)).toThrow(
      /<div> is not supported in <mesh>/,
    )
  })

  test("clashing tags compile for the DOM unless listed in tigaTags", () => {
    expect(clashingTags).toEqual(["audio", "line", "path", "source"])
    expect(compile(`const L = () => <line />`)).toContain("@solidjs/web")
    const out = compile(`const L = () => <line />`, { tigaTags: ["line"] })
    expect(out).toContain('("line")')
    expect(out).not.toContain("@solidjs/web")
  })

  test("domTags adds custom elements to the DOM side", () => {
    expect(() => compile(`const A = () => <div><my-el /></div>`)).toThrow(
      /<my-el> is not supported in <div>/,
    )
    expect(domTagsFor({ domTags: ["my-el"] })).toContain("my-el")
    expect(compile(`const A = () => <div><my-el /></div>`, { domTags: ["my-el"] })).not.toContain(
      'from "solid-tiga"',
    )
  })

  test("dom: false compiles every tag for tiga, for platforms with no DOM", () => {
    expect(tigaSolidOptions({ dom: false })).toEqual({
      generate: "universal",
      moduleName: "solid-tiga",
    })
    const out = compile(`const A = () => <div />`, { dom: false })
    expect(out).toContain('from "solid-tiga"')
    expect(out).not.toContain("@solidjs/web")
  })

  test("solid options passed by the user win", () => {
    expect(tigaSolidOptions({ solid: { moduleName: "my-tiga" } }).moduleName).toBe("my-tiga")
  })
})

describe("tiga()", () => {
  test("rejects ssr and start with TIGA_E006", () => {
    expect(() => tiga({ ssr: true } as never)).toThrow(/TIGA_E006: .*ssr/)
    expect(() => tiga({ start: true } as never)).toThrow(/TIGA_E006: .*start/)
  })

  test("a production build of a mixed file imports both renderers", async () => {
    const result = (await build({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga()],
      resolve: { alias },
      build: { write: false, minify: false },
    })) as Rollup.RollupOutput
    const chunk = result.output.find((o): o is Rollup.OutputChunk => o.type === "chunk")
    expect(chunk).toBeDefined()
    const code = chunk?.code ?? ""
    // DOM template for the HUD, Tiga createElement for the scene.
    expect(code).toContain(
      '<div class=hud><button>grow</button><svg width=10 height=10><path d="M0 0L10 10">',
    )
    expect(code).toContain('"boxGeometry"')
    expect(code).toContain('"meshBasicMaterial"')
  }, 60_000)

  test("the dev server transforms a mixed file", async () => {
    const server = await createServer({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga()],
      resolve: { alias },
      server: { middlewareMode: true, hmr: false, ws: false },
    })
    try {
      const result = await server.transformRequest("/main.jsx")
      const code = result?.code ?? ""
      expect(code).toMatch(/from "\/[^"]*@solidjs[/_]web[^"]*"/)
      expect(code).toContain('"mesh"')
    } finally {
      await server.close()
    }
  }, 60_000)
})
