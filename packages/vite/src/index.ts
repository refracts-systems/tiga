// @solid-tiga/vite: compile Solid JSX so one file can hold both DOM and Tiga elements.
//
// Solid's compiler routes each tag at compile time. With generate: "dynamic",
// tags listed in the "dom" renderer compile to @solidjs/web (template, insert)
// and every other tag compiles to Tiga (createElement, insertNode). Nesting a
// tag of one renderer directly inside the other is a compile error, so a
// <div> inside a <mesh> fails the build instead of failing at runtime.

import solid, { type Options as SolidPluginOptions, type SolidOptions } from "@solidjs/vite-plugin"
import { DOMElements, MathMLElements, SVGElements } from "@solidjs/web"
import { TigaError } from "solid-tiga/errors"
import { readFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative } from "node:path"
import type { Plugin } from "vite"
import { wrapLiveArgs } from "./live-args.ts"
import { lowerT } from "./lower-t.ts"
import { mcpPlugin } from "./mcp.ts"
import { nameBindings } from "./names.ts"
import {
  applyEditorRead,
  applyEditorWrite,
  EditorState,
  tagSources,
  type EditorWrite,
} from "./source.ts"

export { lowerT, type LoweredT } from "./lower-t.ts"
export { wrapLiveArgs, type WrappedArgs } from "./live-args.ts"
export {
  allowedOrigin,
  McpRelay,
  mcpPath,
  mcpTools,
  serveMcp,
  type McpClient,
  type McpHot,
} from "./mcp.ts"
export { nameBindings, type NamedBindings } from "./names.ts"
export {
  applyEditorRead,
  applyEditorWrite,
  EditorState,
  readLiterals,
  type ElementLiterals,
  parseSource,
  type EditorWrite,
  type Shift,
  tagSources,
  writeSource,
  type SourceEdit,
  type SourceValue,
  type TaggedSource,
  type WriteResult,
} from "./source.ts"

/**
 * DOM, SVG and MathML tag names that are also three.js class names. They
 * compile for the DOM unless listed in `tigaTags`.
 */
export const clashingTags: readonly string[] = ["audio", "line", "path", "source"]

export interface TigaPluginOptions extends Omit<Partial<SolidPluginOptions>, "ssr" | "start"> {
  /**
   * Compile DOM tags with `@solidjs/web` next to Tiga tags (`generate: "dynamic"`).
   * Set `false` where there is no DOM, such as NativeScript: every tag then
   * compiles for Tiga (`generate: "universal"`). Default `true`.
   */
  dom?: boolean
  /** Extra tags to compile for the DOM, such as custom elements (`my-widget`). */
  domTags?: readonly string[]
  /**
   * Tags to compile for Tiga even though the DOM, SVG or MathML has them too,
   * such as `line` for `THREE.Line`. See `clashingTags`.
   */
  tigaTags?: readonly string[]
  /**
   * Dev server only: tag every Tiga element with where it is written, and let
   * `<Editor>` from `@solid-tiga/web/editor` write dragged transforms back
   * into the file. Builds and `vite preview` are unchanged. Default `false`.
   */
  editor?: boolean
  /**
   * Dev server only: mount the solid-start-devtools dock
   * (`@solidjs/start-devtools`) in the page, as SolidStart does. Unset, it
   * mounts when the app's package.json lists the package; `true` throws
   * TIGA_E022 when it doesn't; `false` never mounts it.
   */
  devtools?: boolean
  /**
   * Dev server only: serve tiga-mcp at `/__tiga/mcp`, so a coding agent can
   * read the scene an open page draws (scene tree, objects, frame reasons,
   * leaks). Needs `@solid-tiga/web`. Every canvas then mounts an inspector,
   * which costs a little per element in dev; builds are unchanged.
   */
  mcp?: boolean
}

/** The tags compiled for the DOM under these options, sorted. */
export function domTagsFor(options: TigaPluginOptions = {}): string[] {
  const tags = new Set<string>([...DOMElements, ...SVGElements, ...MathMLElements])
  for (const tag of options.domTags ?? []) tags.add(tag)
  for (const tag of options.tigaTags ?? []) tags.delete(tag)
  return [...tags].toSorted()
}

/**
 * The `@solidjs/compiler` options Tiga needs. Use this to configure
 * `@solidjs/vite-plugin` (or another Solid integration) yourself; most apps
 * want `tiga()` instead.
 */
export function tigaSolidOptions(options: TigaPluginOptions = {}): SolidOptions {
  if (options.dom === false) {
    return { generate: "universal", moduleName: "solid-tiga", ...options.solid }
  }
  return {
    generate: "dynamic",
    moduleName: "solid-tiga",
    renderers: [{ name: "dom", moduleName: "@solidjs/web", elements: domTagsFor(options) }],
    ...options.solid,
  }
}

/**
 * Vite plugin for Tiga apps. Wraps `@solidjs/vite-plugin` and sets the
 * compiler so DOM and Tiga JSX can share a file. Client builds only: `ssr`
 * and `start` throw TIGA_E006.
 */
export function tiga(options: TigaPluginOptions = {}): Plugin[] {
  for (const option of ["ssr", "start"]) {
    if (option in options && (options as Record<string, unknown>)[option]) {
      throw new TigaError("TIGA_E006", option)
    }
  }
  const {
    dom: _dom,
    domTags: _domTags,
    tigaTags: _tigaTags,
    editor,
    devtools,
    mcp,
    ...rest
  } = options
  const solidOptions = tigaSolidOptions(options)
  const plugins = [
    ...(editor ? [editorPlugin(options)] : []),
    lowerTPlugin(),
    liveArgsPlugin(options),
    ...solid({ ...rest, solid: solidOptions }),
    bindingNamesPlugin(solidOptions.moduleName ?? "solid-tiga"),
    ...(devtools === false ? [] : [devtoolsPlugin(devtools === true)]),
    ...(mcp ? [mcpPlugin()] : []),
  ]
  if (solidOptions.generate !== "dynamic" || !solidOptions.moduleName) return plugins
  return [...plugins, domHelperImports(solidOptions.moduleName)]
}

/** The server's answer: "tiga:written". */
export type EditorWritten =
  | { source: string; id?: number; ok: true }
  | { source: string; id?: number; error: string }

/**
 * Dev only. Tags Tiga elements with their source position, before any other
 * pass moves the code, and writes edits from <Editor> back to disk. Edits
 * come over Vite's HMR channel, never over HTTP, so another site open in the
 * browser can't post one.
 */
function editorPlugin(options: TigaPluginOptions): Plugin {
  const domTags = new Set(options.dom === false ? [] : domTagsFor(options))
  let state = new EditorState(process.cwd())
  return {
    name: "solid-tiga:editor",
    enforce: "pre",
    apply: "serve",
    configResolved(config) {
      state = new EditorState(config.root)
    },
    transform(code, id) {
      const path = id.split("?")[0] ?? id
      if (!/\.[jt]sx$/.test(path) || path.includes("/node_modules/")) return undefined
      // Positions must point into the file on disk, so tag only code no
      // earlier pass has changed.
      let disk: string
      try {
        disk = readFileSync(path, "utf8")
      } catch {
        return undefined
      }
      if (disk !== code) return undefined
      const file = relative(state.root, path).replaceAll("\\", "/")
      if (file.startsWith("..") || isAbsolute(file)) return undefined
      state.tagged.add(file)
      return tagSources(code, path, file, domTags)
    },
    // The page already shows what the editor wrote: no remount, so the
    // selection and the scene's state stay. Vite still drops its cached
    // transform of the file, so a reload gets the new values.
    async hotUpdate({ type, file, read }) {
      if (this.environment.name !== "client") return undefined
      const relativeFile = relative(state.root, file).replaceAll("\\", "/")
      // A deleted file can't be read, and Vite shows a failed read as an error.
      if (type === "delete") state.written.delete(relativeFile)
      if (!state.written.has(relativeFile)) return undefined
      return state.ownWrite(relativeFile, await read()) ? [] : undefined
    },
    configureServer(server) {
      // For tests and tools: the state behind this server's editor.
      ;(server as { tigaEditor?: EditorState }).tigaEditor = state
      server.hot.on("tiga:write", async (data: EditorWrite, client) => {
        const result = await applyEditorWrite(state, data)
        client.send("tiga:written", { source: data?.source, id: data?.id, ...result })
      })
      // The props panel asks what an element sets as literals.
      server.hot.on("tiga:read", async (data: { source: string; id: number }, client) => {
        const result = await applyEditorRead(state, data)
        client.send("tiga:read", { id: data?.id, ...result })
      })
    },
  }
}

/**
 * Dev only. Names the effects Solid compiled for Tiga elements
 * (`mesh.position`), so devtools and diagnostics can tell them apart.
 */
function bindingNamesPlugin(moduleName: string): Plugin {
  return {
    name: "solid-tiga:binding-names",
    enforce: "post",
    apply: "serve",
    transform(code, id) {
      const path = id.split("?")[0] ?? id
      if (!/\.[jt]sx$/.test(path) || path.includes("/node_modules/")) return undefined
      return nameBindings(code, path, moduleName)
    },
  }
}

/** The dock's devtools package. */
const DEVTOOLS_PACKAGE = "@solidjs/start-devtools"
/** The module that mounts the dock, and the URL the page loads it from. */
const DEVTOOLS_MOUNT = "virtual:solid-tiga/devtools"
const RESOLVED_DEVTOOLS_MOUNT = "\0" + DEVTOOLS_MOUNT
const DEVTOOLS_MOUNT_URL = "/@id/__x00__" + DEVTOOLS_MOUNT
/** Where the dock asks to open a file (its `OPEN_IN_EDITOR_PATH`). */
const DOCK_OPEN_IN_EDITOR = "/__solid/devtools/open-in-editor"

/**
 * Whether the app lists the dock: the nearest package.json above `root`
 * depends on it. Resolving the package instead would also find a copy that
 * only a dependency installed (pnpm's NODE_PATH, an optional peer), as
 * @solidjs/vite-plugin's own check avoids.
 */
function listsDevtools(root: string): boolean {
  for (let dir = root; ; dir = dirname(dir)) {
    let text: string | undefined
    try {
      text = readFileSync(join(dir, "package.json"), "utf8")
    } catch {
      text = undefined
    }
    if (text !== undefined) {
      const manifest = JSON.parse(text) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      return Boolean(
        manifest.dependencies?.[DEVTOOLS_PACKAGE] ?? manifest.devDependencies?.[DEVTOOLS_PACKAGE],
      )
    }
    if (dirname(dir) === dir) return false
  }
}

/**
 * Dev only. Mounts the solid-start-devtools dock in apps outside SolidStart,
 * where @solidjs/vite-plugin does not. "Open in editor" goes to Vite's own
 * `/__open-in-editor`.
 */
function devtoolsPlugin(required: boolean): Plugin {
  let installed = false
  return {
    name: "solid-tiga:devtools",
    apply: "serve",
    configResolved(config) {
      installed = listsDevtools(config.root)
      if (required && !installed) throw new TigaError("TIGA_E022", config.root)
    },
    configureServer(server) {
      if (!installed) return
      server.middlewares.use((request, _response, next) => {
        if (request.url?.startsWith(DOCK_OPEN_IN_EDITOR)) {
          request.url = "/__open-in-editor" + request.url.slice(DOCK_OPEN_IN_EDITOR.length)
        }
        next()
      })
    },
    // A module Vite serves, not an inline script: import analysis then turns
    // the bare import into a URL, and the module gets its own import.meta.hot.
    resolveId(id) {
      return id === DEVTOOLS_MOUNT ? RESOLVED_DEVTOOLS_MOUNT : undefined
    },
    load(id) {
      if (id !== RESOLVED_DEVTOOLS_MOUNT) return undefined
      return [
        `import * as devtools from "${DEVTOOLS_PACKAGE}"`,
        "if (import.meta.hot && devtools.connectDevServer) devtools.connectDevServer(import.meta.hot)",
        "devtools.mountDevToolbar()",
      ].join("\n")
    },
    transformIndexHtml() {
      if (!installed) return undefined
      return [
        {
          tag: "script",
          attrs: { type: "module", src: DEVTOOLS_MOUNT_URL },
          injectTo: "body",
        },
      ]
    },
  }
}

/** Lowers <T is={Import}> to a registered tag before Solid compiles the file. */
function lowerTPlugin(): Plugin {
  return {
    name: "solid-tiga:lower-t",
    enforce: "pre",
    transform(code, id) {
      if (!/\.[jt]sx$/.test(id.split("?")[0] ?? "") || id.includes("/node_modules/"))
        return undefined
      return lowerT(code, id.split("?")[0] ?? id)
    },
  }
}

/** Hands `args` that read something to the constructor, not to a later rebuild. */
function liveArgsPlugin(options: TigaPluginOptions): Plugin {
  const domTags = new Set(options.dom === false ? [] : domTagsFor(options))
  return {
    name: "solid-tiga:live-args",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0] ?? id
      if (!/\.[jt]sx$/.test(path) || path.includes("/node_modules/")) return undefined
      return wrapLiveArgs(code, path, domTags)
    },
  }
}

// DOM helpers that @solidjs/compiler (2.0.3, 2.0.4) imports from the
// top-level moduleName under generate: "dynamic" instead of from the dom
// renderer's. solid-tiga does not export them, so the build fails with
// MISSING_EXPORT. `<select value={x()}>` is the known case.
const misroutedDomHelpers = ["setProperty"]

/**
 * Moves each misrouted DOM helper import to @solidjs/web. The old import is
 * blanked with spaces of the same length and the new one appended at the end
 * (imports are hoisted), so no position moves and the source map stays valid.
 */
function domHelperImports(moduleName: string): Plugin {
  const from = JSON.stringify(moduleName).replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(
    `^import \\{ (${misroutedDomHelpers.join("|")}) as ([\\w$]+) \\} from ${from};?$`,
    "gm",
  )
  return {
    name: "solid-tiga:dom-helper-imports",
    enforce: "pre",
    transform(code) {
      if (!code.includes("import { setProperty as ")) return undefined
      const moved: string[] = []
      const next = code.replaceAll(pattern, (line, name: string, local: string) => {
        moved.push(`import { ${name} as ${local} } from "@solidjs/web";`)
        return " ".repeat(line.length)
      })
      if (moved.length === 0) return undefined
      return { code: `${next}\n${moved.join("\n")}\n`, map: null }
    },
  }
}

export default tiga
