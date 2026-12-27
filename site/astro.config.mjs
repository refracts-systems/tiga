import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"
import { tiga } from "@solid-tiga/vite"
import typegpu from "unplugin-typegpu/vite"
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
const shaders = typegpu({ include: [/examples[\\/]typegpu[\\/]/, /scenes[\\/]flock[\\/]/] })

export default defineConfig({
  devToolbar: { enabled: false },
  integrations: [mdx()],
  markdown: { shikiConfig: { theme: "nord", transformers: [nordTransformer()] } },
  vite: {
    plugins: [guardedCanvas, shaders, tiga({ devtools: false })],
    build: { target: "es2023", chunkSizeWarningLimit: 1300 },
  },
})
