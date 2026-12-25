import { tiga } from "@solid-tiga/vite"
import typegpu from "unplugin-typegpu/vite"
import { defineConfig } from "vite"

// typegpu() first: it reads the "use gpu" functions before the JSX is compiled.
export default defineConfig({
  plugins: [typegpu(), tiga()],
  // three is most of the bundle.
  build: { target: "es2023", chunkSizeWarningLimit: 1500 },
})
