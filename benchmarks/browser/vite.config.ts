import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [tiga()],
  cacheDir: "node_modules/.vite-browser",
  build: {
    target: "es2023",
    rollupOptions: {
      input: {
        gpu: "gpu.html",
        touch: "touch.html",
      },
    },
  },
  server: { port: 5182, strictPort: true },
})
