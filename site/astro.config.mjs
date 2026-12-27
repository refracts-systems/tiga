import { defineConfig } from "astro/config"
import { tiga } from "@solid-tiga/vite"

// The scene entry points run in the browser. Astro only renders the reading surface.
export default defineConfig({
  devToolbar: { enabled: false },
  vite: {
    plugins: [tiga({ devtools: false })],
    build: { target: "es2023", chunkSizeWarningLimit: 1300 },
  },
})
