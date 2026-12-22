import { tiga } from "@solid-tiga/vite"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import react from "@vitejs/plugin-react"
import vue from "@vitejs/plugin-vue"
import { templateCompilerOptions } from "@tresjs/core"
import { defineConfig } from "vite"

const plugins = {
  tiga: () => [tiga()],
  r3f: () => [react()],
  threlte: () => [svelte()],
  tres: () => [vue(templateCompilerOptions)],
}

// Cross-origin isolation gives performance.now() 5 µs steps instead of 100 µs.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
}

export default defineConfig(({ mode }) => ({
  // Relative, so each build works from its own folder.
  base: "./",
  plugins: plugins[mode]?.() ?? [],
  resolve: { dedupe: ["three"] },
  build: {
    target: "es2023",
    emptyOutDir: false,
    chunkSizeWarningLimit: 4000,
    // One folder per library; the start page, and vite preview, use dist itself.
    outDir: mode in plugins || mode === "plain" ? `dist/${mode}` : "dist",
    rollupOptions: { input: mode === "home" ? "index.html" : `${mode}.html` },
  },
  preview: { port: 5193, strictPort: true, headers },
}))
