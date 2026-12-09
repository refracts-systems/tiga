import { bindings, defineConfig, exports, triggers } from "cf/config"

// tiga.rickyraz.com: static files from ./dist (see wrangler.config.ts) and,
// under /api/*, the Worker in ./worker with four WorldRoom Durable Objects.
// The cost limits live in worker/protocol.ts (LIMITS) and worker/index.ts.
export default defineConfig({
  worker: {
    name: "solid-tiga-site",
    compatibilityDate: "2026-11-15",
    entrypoint: "./worker/index.ts",
    assets: { notFoundHandling: "404-page", runWorkerFirst: ["/api/*"] },
    env: {
      ASSETS: bindings.assets(),
      ROOM: bindings.durableObject({ worker: "solid-tiga-site", exportName: "WorldRoom" }),
      // Checked in the Worker before a socket reaches a Durable Object. The
      // namespace ids must differ from other Workers on the account (rickyraz-site
      // uses 1001 and 1002), or they share counters.
      CONNECT_LIMIT: bindings.rateLimit({ namespace: "2101", simple: { limit: 10, period: 60 } }),
    },
    exports: { WorldRoom: exports.durableObject({ storage: "sqlite" }) },
    // Needs a proxied DNS record for tiga in the rickyraz.com zone (AAAA 100::).
    triggers: [triggers.fetch({ pattern: "tiga.rickyraz.com/*", zone: "rickyraz.com" })],
  },
})
