import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

// Cross-origin isolation gives performance.now() 5 µs steps instead of 100 µs.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
}

export default defineConfig({
  plugins: [tiga()],
  // native.html shares benchmarks/native, which would resolve these from the repo root.
  resolve: { dedupe: ["solid-js", "@solidjs/universal", "@solidjs/web", "solid-tiga", "three"] },
  cacheDir: "node_modules/.vite-browser",
  build: {
    target: "es2023",
    rollupOptions: {
      input: {
        gpu: "gpu.html",
        native: "native.html",
        touch: "touch.html",
      },
    },
  },
  server: { port: 5182, strictPort: true, headers },
  preview: { port: 5192, strictPort: true, headers },
})
