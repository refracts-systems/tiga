import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

// One plugin: DOM tags compile for @solidjs/web, every other tag for solid-tiga.
// editor: true tags elements with their source in dev, for the Editor demo.
// mcp: true serves tiga-mcp at /__tiga/mcp in dev, so a coding agent can read the scene.
export default defineConfig({
  plugins: [tiga({ editor: true, mcp: true })],
  // three is most of the bundle; the demos do not split it.
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
})
