import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"
import { tiga } from "@solid-tiga/vite"
import typegpu from "unplugin-typegpu/vite"
import { build } from "vite"
import { moved } from "./src/library.mjs"
import { nordTransformer } from "./src/nord.mjs"

// The examples in src/examples import Canvas from @solid-tiga/web, as a
// reader's app does. Here they get the site's guarded one.
const guardedCanvas = {
  name: "site:guarded-canvas",
  enforce: "pre",
  resolveId(id, importer = "") {
    if (id === "@solid-tiga/web" && /[\\/]src[\\/]examples[\\/]/.test(importer)) {
      return fileURLToPath(new URL("./src/stage/canvas.jsx", import.meta.url)).replaceAll("\\", "/")
    }
  },
}

// The scene entry points run in the browser. Astro only renders the reading surface.
// Only these files hold "use gpu" functions. typegpu() reads them before the JSX
// is compiled.
const shaders = typegpu({
  include: [/examples[\\/]typegpu[\\/]/, /scenes[\\/](?:flock[\\/]|snowflake)/],
})

const at = (path) => fileURLToPath(new URL(path, import.meta.url))

// Babel loads two of Node's modules, and needs next to nothing of them in a browser.
const nothing = at("./src/play/nothing.cjs")
const alias = { assert: nothing, path: nothing }

// The page that draws what you type at /play/. It offers whole packages, all of
// three among them, so it is a build of its own: in the site's build, the other
// pages would share those chunks and load far more than they use.
const playFrame = {
  name: "site:play-frame",
  hooks: {
    "astro:config:setup"({ command, injectRoute }) {
      if (command !== "dev") return
      injectRoute({ pattern: "/play/frame", entrypoint: "./src/play/frame.astro" })
    },
    async "astro:build:done"({ dir }) {
      await build({
        configFile: false,
        root: at("./src/play"),
        base: "/play/frame/",
        publicDir: false,
        logLevel: "warn",
        plugins: [tiga({ devtools: false })],
        // Solid's development build: it names the mistakes that the other one
        // lets pass, as the reader's own dev server does.
        resolve: { conditions: ["development", "module", "browser"] },
        build: {
          target: "es2023",
          outDir: join(fileURLToPath(dir), "play/frame"),
          emptyOutDir: true,
          chunkSizeWarningLimit: 2000,
        },
      })
    },
  },
}

// Cloudflare answers the old addresses with a redirect of its own, before it looks
// at src/pages/[...old].astro, which does it on any other host.
const redirects = {
  name: "site:redirects",
  hooks: {
    "astro:build:done"({ dir }) {
      const lines = Object.entries(moved).flatMap(([from, to]) => [
        `${from} ${to} 301`,
        `${from.slice(0, -1)} ${to} 301`,
      ])
      writeFileSync(join(fileURLToPath(dir), "_redirects"), `${lines.join("\n")}\n`)
    },
  },
}

export default defineConfig({
  devToolbar: { enabled: false },
  integrations: [mdx(), playFrame, redirects],
  markdown: { shikiConfig: { theme: "nord", transformers: [nordTransformer()] } },
  vite: {
    resolve: { alias },
    plugins: [guardedCanvas, shaders, tiga({ devtools: false })],
    build: { target: "es2023", chunkSizeWarningLimit: 1300 },
  },
})
