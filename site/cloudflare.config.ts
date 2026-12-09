import { defineConfig } from "cf/config"

// tiga.rickyraz.com. Stage 1 serves only static files (the landing page, the
// docs and the demos from ./dist, see wrangler.config.ts), so no request runs
// Worker code or bills a Durable Object. The multiplayer room adds the Worker
// entry, the WorldRoom Durable Object and its rate limits; the deploy to the
// custom domain adds a fetch trigger on the rickyraz.com zone.
export default defineConfig({
  worker: {
    name: "solid-tiga-site",
    compatibilityDate: "2026-11-15",
    assets: { notFoundHandling: "404-page" },
  },
})
