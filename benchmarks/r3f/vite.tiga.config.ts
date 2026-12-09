import { resolve } from "node:path"
import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [tiga()],
  root: ".",
  cacheDir: "node_modules/.vite-tiga",
  build: {
    outDir: "dist-tiga",
    target: "es2023",
    rollupOptions: {
      input: {
        tiga: resolve(import.meta.dirname, "tiga.html"),
      },
    },
  },
  server: { port: 5180, strictPort: true },
  preview: { port: 5190, strictPort: true },
})
