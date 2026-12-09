import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react()],
  root: ".",
  cacheDir: "node_modules/.vite-r3f",
  optimizeDeps: {
    include: ["react", "react-dom", "react/jsx-runtime", "@react-three/fiber", "three"],
  },
  build: {
    outDir: "dist-r3f",
    target: "es2023",
    rollupOptions: {
      input: {
        r3f: resolve(import.meta.dirname, "r3f.html"),
      },
    },
  },
  server: { port: 5181, strictPort: true },
  preview: { port: 5191, strictPort: true },
})
