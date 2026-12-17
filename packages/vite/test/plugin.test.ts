import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import { tiga, tigaSolidOptions, domTagsFor, clashingTags } from "@solid-tiga/vite"
import { build, createServer, normalizePath, type Rollup } from "vite"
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

  test("@solidjs/compiler imports the DOM setProperty from solid-tiga (upstream bug)", () => {
    // Raw compiler output (2.0.3 and 2.0.4): with generate: "dynamic", the
    // setProperty that <select value> needs follows the top-level moduleName
    // instead of the dom renderer's. tiga() rewrites the import. When this
    // test fails, the compiler is fixed and the rewrite can go.
    const out = compile(`const A = () => <select value={v()} />`)
    expect(out).toMatch(/import \{ setProperty as [\w$]+ \} from "solid-tiga"/)
  })
})

// Serves `code` as /case.jsx and returns it as tiga()'s plugins leave it,
// before Vite rewrites the import specifiers.
const transformWithTiga = async (code: string, options = {}): Promise<string> => {
  const id = normalizePath(`${fixture}/case.jsx`)
  let out = ""
  const server = await createServer({
    root: fixture,
    configFile: false,
    logLevel: "silent",
    plugins: [
      tiga(options),
      {
        name: "case",
        enforce: "pre",
        resolveId: (source) => (source === "/case.jsx" ? id : undefined),
        load: (path) => (path === id ? code : undefined),
        transform(result, path) {
          if (path === id) out = result
        },
      },
    ],
    resolve: { alias },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    await server.transformRequest("/case.jsx")
    return out
  } finally {
    await server.close()
  }
}

const importsFrom = (code: string, module: string): string[] =>
  [...code.matchAll(/import \{ (\w+) as [\w$]+ \} from "([^"]+)"/g)]
    .filter((m) => m[2] === module)
    .map((m) => m[1] ?? "")

describe("tiga() and reactive DOM properties", () => {
  const cases = [
    `<select value={v()} />`,
    `<select value={v()}><option value={v()} selected={v()}>a</option></select>`,
    `<input value={v()} />`,
    `<input checked={v()} />`,
    `<input defaultValue={v()} />`,
    `<textarea value={v()} />`,
    `<option selected={v()} />`,
    `<><select value={v()} /><mesh position={v()} /></>`,
  ]

  test.each(cases)("%s imports only names solid-tiga exports", async (jsx) => {
    const tigaExports = Object.keys(await import("../../tiga/src/index.ts"))
    const out = await transformWithTiga(`const A = () => ${jsx}`)
    for (const name of importsFrom(out, "solid-tiga")) expect(tigaExports).toContain(name)
    expect(importsFrom(out, "@solidjs/web")).toContain("template")
  })

  test("setProperty comes from @solidjs/web, once, next to Tiga's setProp", async () => {
    const out = await transformWithTiga(
      `const A = () => <><select value={v()} /><mesh position={v()} /></>`,
    )
    expect(importsFrom(out, "@solidjs/web")).toContain("setProperty")
    expect(importsFrom(out, "solid-tiga")).not.toContain("setProperty")
    expect(out.match(/import \{ setProperty as /g)).toHaveLength(1)
    expect(importsFrom(out, "solid-tiga")).toContain("setProp")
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
    expect(code).toContain("<select><option value=orange>orange</option>")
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

describe("tiga() and <T is>", () => {
  test("compiles a static `is` like a catalogue tag, with one binding per prop", async () => {
    const out = await transformWithTiga(`
      import { T } from "solid-tiga"
      import { Mesh, TorusGeometry } from "three"
      export const a = () => (
        <T is={Mesh} position={[x(), 0, 0]}>
          <T is={TorusGeometry} args={[1, 0.3]} />
        </T>
      )
    `)
    expect(out).toMatch(/createElement\w*\("tiga-mesh-[0-9a-f]{6}"\)/)
    expect(out).toMatch(/createElement\w*\("tiga-torus-geometry-[0-9a-f]{6}", \{\s*args:/)
    expect(out).toMatch(/setProp\w*\([\w$]+, "position"/)
    expect(out).toMatch(/__tigaRegisterTag\("tiga-mesh-[0-9a-f]{6}", Mesh, "Mesh"\)/)
    expect(out).not.toMatch(/createComponent\w*\(T\b/)
  })
})
