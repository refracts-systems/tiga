import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

// One plugin: DOM tags compile for @solidjs/web, every other tag for solid-tiga.
export default defineConfig({
  plugins: [tiga()],
  // three is most of the bundle; the demos do not split it.
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
})
