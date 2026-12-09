import { resolve } from "node:path"
import { tiga } from "@solid-tiga/vite"
import { defineConfig, type UserConfig } from "vite"
import { docs, SITE } from "./scripts/docs.ts"

// The landing page (/) is a Solid 2 + Tiga app; /docs/* are pages built from
// the repo's Markdown by ./scripts/docs.ts, which adds them as inputs.
const config: UserConfig = defineConfig({
  plugins: [tiga(), docs()],
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { index: resolve(SITE, "index.html") } },
  },
  // In dev, /api/* (the room WebSockets) goes to `wrangler dev` on 8790.
  server: {
    port: 5210,
    strictPort: true,
    proxy: { "/api": { target: "http://localhost:8790", ws: true } },
  },
})
export default config
