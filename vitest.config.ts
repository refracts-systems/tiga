import { fileURLToPath } from "node:url"
import { defineConfig, type ViteUserConfig } from "vitest/config"
import typegpu from "unplugin-typegpu/vite"
import { solidUniversal } from "./scripts/solid-universal.ts"

const src = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

const config: ViteUserConfig = defineConfig({
  // TypeGPU compiles "use gpu" functions, for the tests that have them.
  plugins: [
    solidUniversal(),
    typegpu({ include: [/typegpu\.test\.tsx$/, /examples[\\/]flock[\\/]src[\\/]flock\.ts$/] }),
  ],
  ssr: { resolve: { conditions: ["browser", "development"] } },
  resolve: {
    conditions: ["browser", "development"],
    alias: [
      { find: /^solid-tiga$/, replacement: src("./packages/tiga/src/index.ts") },
      { find: /^@solid-tiga\/web$/, replacement: src("./packages/web/src/index.ts") },
      { find: /^@solid-tiga\/web\/editor$/, replacement: src("./packages/web/src/editor.ts") },
      { find: /^@solid-tiga\/web\/mcp$/, replacement: src("./packages/web/src/mcp.ts") },
      { find: /^@solid-tiga\/test$/, replacement: src("./packages/test/src/index.ts") },
      { find: /^@solid-tiga\/vite$/, replacement: src("./packages/vite/src/index.ts") },
      { find: /^solid-tiga\/resource$/, replacement: src("./packages/tiga/src/resource/index.ts") },
      { find: /^solid-tiga\/tsl$/, replacement: src("./packages/tiga/src/tsl/index.ts") },
      { find: /^solid-tiga\/errors$/, replacement: src("./packages/tiga/src/errors.ts") },
      // The "browser" condition above would pick loro's wasm-import build; Node needs its own.
      { find: /^loro-crdt$/, replacement: src("./site/node_modules/loro-crdt/nodejs/index.js") },
    ],
  },
  test: {
    include: [
      "packages/*/test/**/*.test.{ts,tsx}",
      "examples/*/test/**/*.test.{ts,tsx}",
      "site/test/**/*.test.{ts,tsx}",
    ],
    environment: "node",
    // Under the "node" condition solid-js resolves to its server (SSR) build,
    // where signals never update the renderer. Tiga always needs the client
    // build, so Solid is inlined (resolved by Vite, not by Node) with the
    // "browser" condition below. Outside Vitest: node --conditions=browser.
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
})

export default config
