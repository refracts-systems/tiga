import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  applyEditorWrite,
  tiga,
  tigaSolidOptions,
  domTagsFor,
  clashingTags,
  type EditorState,
} from "@solid-tiga/vite"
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

describe("tiga() binding names", () => {
  test("names Tiga effects on the dev server, and not in a build", async () => {
    const server = await createServer({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga()],
      resolve: { alias },
      server: { middlewareMode: true, hmr: false, ws: false },
    })
    try {
      const code = (await server.transformRequest("/main.jsx"))?.code ?? ""
      expect(code).toContain('{ name: "mesh.position, meshBasicMaterial.color" }')
    } finally {
      await server.close()
    }
    const result = (await build({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga()],
      resolve: { alias },
      build: { write: false, minify: false },
    })) as Rollup.RollupOutput
    const chunk = result.output.find((o): o is Rollup.OutputChunk => o.type === "chunk")
    expect(chunk?.code).not.toContain('name: "mesh.position')
  }, 60_000)
})

// No dependency discovery: the optimizer writes into the temporary root while
// the test removes it.
const serveDock = (root: string, devtools?: boolean) =>
  createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [tiga(devtools === undefined ? {} : { devtools })],
    resolve: { alias },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
const page = "<!doctype html><html><body></body></html>"

describe("tiga({ devtools })", () => {
  test("devtools: true throws TIGA_E022 when the dock isn't installed", async () => {
    await expect(serveDock(fixture, true)).rejects.toThrow(/TIGA_E022/)
  })

  test("unset, it mounts nothing when the dock isn't installed", async () => {
    const server = await serveDock(fixture)
    try {
      expect(await server.transformIndexHtml("/index.html", page)).not.toContain("mountDevToolbar")
    } finally {
      await server.close()
    }
  }, 60_000)

  test("unset, it mounts the dock when the package is installed", async () => {
    const root = await mkdtemp(join(fixture, "..", "tmp-devtools-"))
    const dock = join(root, "node_modules", "@solidjs", "start-devtools")
    await mkdir(dock, { recursive: true })
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ devDependencies: { "@solidjs/start-devtools": "1.0.1" } }),
    )
    await writeFile(
      join(dock, "package.json"),
      JSON.stringify({ name: "@solidjs/start-devtools", type: "module", exports: "./index.js" }),
    )
    await writeFile(join(dock, "index.js"), "export function mountDevToolbar() {}\n")
    try {
      const server = await serveDock(root)
      try {
        const html = await server.transformIndexHtml("/index.html", page)
        const mountUrl = "/@id/__x00__virtual:solid-tiga/devtools"
        expect(html).toContain(`<script type="module" src="${mountUrl}"></script>`)
        // The browser can't load a bare specifier: Vite must have turned it into a URL.
        const mount = (await server.transformRequest("virtual:solid-tiga/devtools"))?.code ?? ""
        expect(mount).toContain("devtools.mountDevToolbar()")
        expect(mount).not.toContain('from "@solidjs/start-devtools"')
        expect(mount).toMatch(/from "\/[^"]*start-devtools[^"]*"/)
      } finally {
        await server.close()
      }
      const off = await serveDock(root, false)
      try {
        expect(await off.transformIndexHtml("/index.html", page)).not.toContain("mountDevToolbar")
      } finally {
        await off.close()
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    }
  }, 60_000)
})

describe("tiga({ editor: true })", () => {
  test("tags Tiga elements in dev, and nothing in a build", async () => {
    const server = await createServer({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga({ editor: true })],
      resolve: { alias },
      server: { middlewareMode: true, hmr: false, ws: false },
    })
    try {
      const code = (await server.transformRequest("/main.jsx"))?.code ?? ""
      expect(code).toMatch(/__tigaSource: "main\.jsx:14:5:[0-9a-f]{8}"/)
      expect(code).not.toMatch(/__tigaSource: "main\.jsx:2[0-9]:/)
    } finally {
      await server.close()
    }
    const result = (await build({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga({ editor: true })],
      resolve: { alias },
      build: { write: false, minify: false },
    })) as Rollup.RollupOutput
    const chunk = result.output.find((o): o is Rollup.OutputChunk => o.type === "chunk")
    expect(chunk?.code).toContain('"mesh"')
    expect(chunk?.code).not.toMatch(/__tigaSource: "/)
  }, 60_000)
})

describe("tiga({ editor: true }) on a dev server", () => {
  test("skips HMR for its own write, and the next transform has the new value", async () => {
    // Inside the repo, so solid-js resolves from the file.
    const root = await mkdtemp(join(fixture, "..", "tmp-editor-"))
    const file = join(root, "a.jsx")
    await writeFile(file, `export const A = () => <mesh position={[0, 0, 0]} />\n`)
    const server = await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga({ editor: true })],
      resolve: { alias },
      server: { middlewareMode: true, ws: false },
    })
    const sent: unknown[] = []
    const hot = server.environments.client.hot
    const send = hot.send.bind(hot)
    hot.send = ((...args: Parameters<typeof send>) => {
      sent.push(args[0])
      send(...args)
    }) as typeof hot.send
    const hmr = (): Promise<void> =>
      new Promise((done) => {
        server.watcher.emit("change", normalizePath(file))
        setTimeout(done, 200)
      })
    try {
      const first = (await server.transformRequest("/a.jsx"))?.code ?? ""
      const source = /__tigaSource: "([^"]+)"/.exec(first)?.[1] ?? ""
      expect(source).toMatch(/^a\.jsx:1:24:/)
      const plugin = server.config.plugins.find((p) => p.name === "solid-tiga:editor")
      expect(plugin).toBeDefined()

      // The editor's write: no update goes to the page.
      const state = (server as unknown as { tigaEditor?: EditorState }).tigaEditor
      expect(state).toBeDefined()
      if (!state) return
      expect(await applyEditorWrite(state, { source, props: { position: [1, 2, 3] } })).toEqual({
        ok: true,
      })
      await hmr()
      expect(sent.filter((payload) => (payload as { type?: string }).type === "update")).toEqual([])
      expect((await server.transformRequest("/a.jsx"))?.code).toMatch(/1,\s*2,\s*3/)

      // Anyone else's change still updates the page.
      await writeFile(file, `export const A = () => <mesh position={[4, 5, 6]} />\n`)
      await hmr()
      expect(
        sent.some((payload) =>
          ["update", "full-reload"].includes((payload as { type?: string }).type ?? ""),
        ),
      ).toBe(true)
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test("a deleted file is no error, whether the editor knew it or not", async () => {
    const root = await mkdtemp(join(fixture, "..", "tmp-editor-"))
    const file = join(root, "a.jsx")
    const other = join(root, "picture.png")
    await writeFile(file, `export const A = () => <mesh position={[0, 0, 0]} />\n`)
    await writeFile(other, "")
    const server = await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [tiga({ editor: true })],
      resolve: { alias },
      server: { middlewareMode: true, ws: false },
    })
    const errors: unknown[] = []
    const hot = server.environments.client.hot
    const send = hot.send.bind(hot)
    hot.send = ((...args: Parameters<typeof send>) => {
      const payload = args[0] as { type?: string; err?: { message: string } }
      if (payload.type === "error") errors.push(payload.err?.message)
      send(...args)
    }) as typeof hot.send
    const remove = async (path: string): Promise<void> => {
      await rm(path)
      server.watcher.emit("unlink", normalizePath(path))
      await new Promise((done) => setTimeout(done, 200))
    }
    try {
      const code = (await server.transformRequest("/a.jsx"))?.code ?? ""
      const source = /__tigaSource: "([^"]+)"/.exec(code)?.[1] ?? ""
      const state = (server as unknown as { tigaEditor: EditorState }).tigaEditor
      const wrote = await applyEditorWrite(state, { source, props: { position: [1, 2, 3] } })
      expect(wrote).toEqual({ ok: true })
      await remove(other)
      expect(errors).toEqual([])
      await remove(file)
      expect(errors).toEqual([])
      // The same text later is someone else's, so the page has to hear of it.
      expect(state.written.has("a.jsx")).toBe(false)
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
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
    expect(out).toMatch(
      /__tigaRegisterTag\("tiga-mesh-[0-9a-f]{6}", Mesh, "Mesh", \{ replace: true \}\)/,
    )
    expect(out).not.toMatch(/createComponent\w*\(T\b/)
  })
})
