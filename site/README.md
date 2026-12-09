# site

The source of [tiga.rickyraz.com](https://tiga.rickyraz.com): the landing page, the docs and
the demos. Private; never published to npm.

- `index.html`, `src/landing/`: the landing page, a Solid 2 + Tiga app.
- `scripts/docs.ts`: builds `/docs/<page>/` from the repo's Markdown (`docs/*.md`, the package
  READMEs, `CHANGELOG.md`, `benchmarks/results/SUMMARY.md`). Edit those files, not the
  generated `site/docs/`. Links between them become site links; links to other repo files go
  to GitHub.
- `pnpm build` also builds `examples/demos` into `dist/demos/`.
- `src/world/`: the live block world. The terrain comes from a seed on each client; only edits
  travel. Loro (`net.ts`) loads when the visitor presses Play.
- `worker/`: the Worker and the `WorldRoom` Durable Object. `room.ts` holds every rule and
  limit apart from Cloudflare (tested in `test/room.test.ts`); `index.ts` adapts it to
  Durable Objects; `protocol.ts` is the wire format and `LIMITS`.

## Run

```sh
pnpm build                      # packages first, from the repo root
pnpm -C site dev                # http://localhost:5210
pnpm -C site build && pnpm -C site preview
```

With the multiplayer room (Worker + Durable Objects on Miniflare):

```sh
pnpm -C site build && pnpm -C site exec wrangler dev --experimental-new-config --port 8790
```

Open http://localhost:8790 in two tabs. `pnpm -C site dev` also proxies `/api` to 8790.

## Deploy

From a machine logged in to Cloudflare (`cf auth login`):

```sh
pnpm -C site deploy
```

This runs `wrangler build` on `cloudflare.config.ts` and uploads the result with
`cf deploy --prebuilt`. Static files are served without running the Worker; only `/api/*`
does.

## Cost limits

The account is on Workers Paid, where usage past the included amounts is billed. Two layers keep
the bill bounded:

1. In code (`LIMITS` in `worker/protocol.ts`):
   - exactly four rooms; the Worker refuses any other name before reaching a Durable Object;
   - same-origin (or localhost) pages only, and 10 new sockets per IP a minute;
   - 16 players and 32 spectators per room; spectators cannot send;
   - token buckets on edits and poses; a flooding socket is closed, and its IP kept out for
     5 minutes;
   - 512-byte messages, at most 64 checked block edits each; clients never send Loro data;
   - edits written once per 2 s in one row, compacted to a snapshot every 100 rows;
   - 50 000 edited blocks per room, then a reset; a new UTC day also resets;
   - sessions end after 3 idle minutes or 30 minutes; a hidden tab closes its socket after 30 s;
   - WebSocket hibernation and auto-answered heartbeats, so a quiet room bills no duration.

   Worst case, four full rooms around the clock for a month, is about 50 M billed requests and
   1.3 M GB-s: under $20 on top of the plan. Normal use stays inside the included amounts.

2. In the account: set a spending limit for Durable Objects in the Cloudflare dashboard
   ([spend management](https://developers.cloudflare.com/durable-objects/platform/spend-management/)),
   for example $10. A limit does not cut
   WebSockets that are already open, which is why the code limits come first.
