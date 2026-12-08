import { fileURLToPath } from "node:url"
import { defineConfig, type ViteUserConfig } from "vitest/config"
import { solidUniversal } from "./scripts/solid-universal.ts"

const src = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

/** Phase 3 benches only. Normal pnpm test stays on packages test folders. */
const config: ViteUserConfig = defineConfig({
  plugins: [solidUniversal()],
  ssr: { resolve: { conditions: ["browser", "development"] } },
  resolve: {
    conditions: ["browser", "development"],
    alias: [
      { find: /^solid-tiga$/, replacement: src("./packages/tiga/src/index.ts") },
      { find: /^@solid-tiga\/web$/, replacement: src("./packages/web/src/index.ts") },
      { find: /^@solid-tiga\/test$/, replacement: src("./packages/test/src/index.ts") },
      { find: /^@solid-tiga\/vite$/, replacement: src("./packages/vite/src/index.ts") },
      { find: /^solid-tiga\/resource$/, replacement: src("./packages/tiga/src/resource/index.ts") },
      { find: /^solid-tiga\/errors$/, replacement: src("./packages/tiga/src/errors.ts") },
    ],
  },
  test: {
    include: ["benchmarks/**/*.bench.{ts,tsx}"],
    environment: "node",
    testTimeout: 600_000,
    hookTimeout: 120_000,
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
})

export default config
