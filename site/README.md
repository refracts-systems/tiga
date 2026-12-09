# site

The source of [tiga.rickyraz.com](https://tiga.rickyraz.com): the landing page, the docs and
the demos. Private; never published to npm.

- `index.html`, `src/landing/`: the landing page, a Solid 2 + Tiga app.
- `scripts/docs.ts`: builds `/docs/<page>/` from the repo's Markdown (`docs/*.md`, the package
  READMEs, `CHANGELOG.md`, `benchmarks/results/SUMMARY.md`). Edit those files, not the
  generated `site/docs/`. Links between them become site links; links to other repo files go
  to GitHub.
- `pnpm build` also builds `examples/demos` into `dist/demos/`.

## Run

```sh
pnpm build                      # packages first, from the repo root
pnpm -C site dev                # http://localhost:5210
pnpm -C site build && pnpm -C site preview
```

## Deploy

From a machine logged in to Cloudflare (`cf auth login`):

```sh
pnpm -C site deploy
```

This runs `wrangler build` on `cloudflare.config.ts` and uploads the result with
`cf deploy --prebuilt`. Today the Worker serves static files only, so no request runs Worker
code or reaches a Durable Object.

## Cost limits

The account is on Workers Paid, where usage past the included amounts is billed. Two layers keep
the bill bounded:

1. In code: the multiplayer room (when it lands) caps rooms, players, message rates and sizes,
   session length and stored edits, and uses WebSocket hibernation, so an idle room costs
   nothing.
2. In the account: set a spending limit for Durable Objects in the Cloudflare dashboard
   ([spend management](https://developers.cloudflare.com/durable-objects/platform/spend-management/)),
   for example $10. A limit does not cut
   WebSockets that are already open, which is why the code limits come first.
