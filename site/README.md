# site

The source of [tiga.rickyraz.com](https://tiga.rickyraz.com): the landing page, the docs and
the demos. Private; never published to npm.

- `index.html`, `src/landing/`: the landing page, a Solid 2 + Tiga app.
- `scripts/docs.ts`: builds `/docs/<page>/` from the repo's Markdown (`docs/*.md`, the package
  READMEs, `CHANGELOG.md`, `benchmarks/results/SUMMARY.md`). Edit those files, not the
  generated `site/docs/`. Links between them become site links; links to other repo files go
  to GitHub.
- `pnpm build` also builds `examples/demos` into `dist/demos/`.
- `src/world/scenarios.ts`, `bench.ts`, `measure.ts`: the five benchmark scenarios behind the
  world's Benchmark buttons. Each run ends in a JSON report (Copy / Save). Cold Join reloads the
  page with `?bench=cold-join` and measures from navigation start.
  `stress.jsx` is the Tiga Stress scene: the same work through Tiga JSX and through plain
  three.js calls, run entirely in the page.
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

The Worker answers on the route `tiga.rickyraz.com/*`. The route needs a proxied DNS record in
the rickyraz.com zone: `AAAA tiga 100::` (a placeholder address; Cloudflare's proxy hands the
request to the Worker). The zone's browser cache TTL would stretch `/api/stats` to hours, so the
Worker builds a fresh response with `max-age=10` even on a cache hit.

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
   - WebSocket hibernation and auto-answered heartbeats, so a quiet room bills no duration. The
     heartbeat runs every 5 s and doubles as the HUD's round-trip time: 0.2 messages a second per
     player, next to 5 poses;
   - `GET /api/stats` asks the four rooms for their numbers at most once per 10 s: from the edge
     cache on the custom domain, and from a copy inside the Worker isolate elsewhere. Reading
     the numbers never loads a room's doc;
   - the benchmark scenarios run their simulated editors in the browser, with no traffic to the
     room. Only Reconnect uses the room: a second socket from the same tab places about 240
     blocks at 4 messages a second, then removes them.

   Worst case, four full rooms around the clock for a month, is about 50 M billed requests and
   1.3 M GB-s: under $20 on top of the plan. Normal use stays inside the included amounts.

2. In the account: set a spending limit for Durable Objects in the Cloudflare dashboard
   ([spend management](https://developers.cloudflare.com/durable-objects/platform/spend-management/)),
   for example $10. A limit does not cut
   WebSockets that are already open, which is why the code limits come first.
