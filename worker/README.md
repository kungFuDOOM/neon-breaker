# NEON BREAKER multiplayer worker

Cloudflare Worker + SQLite-backed Durable Objects for online 1v1. Runs on the **Workers Free plan**
(`new_sqlite_classes` migration, WebSocket Hibernation, alarms instead of long timers).

## Layout

| Piece | Role |
| --- | --- |
| `src/index.ts` | Router: CORS/origin check, `/health`, WebSocket upgrades |
| `src/lobby.ts` (`LobbyDO`, single instance `main`) | Quick Match queue and room codes for anonymous sockets (no accounts or player ids). State in SQLite (`src/store.ts`) |
| `src/match.ts` (`MatchDO`, one per match) | Input relay between the two players, match flow, result validation, rematch, disconnect/stall forfeit |
| `src/matchLogic.ts` | Pure match state machine (unit-tested) |
| `../src/multiplayer/shared/` | Protocol, room-code validation, matchmaking, lockstep. Shared with the game client |

SQLite tables (lobby DO): `queue`, `rooms`. Nothing about players or finished matches is persisted.

## Endpoints

- `GET /health` – liveness
- `GET /ws/lobby` – WebSocket: hello, quick-match queue, room codes
- `GET /ws/match/<room>` – WebSocket: one match (ticket issued by the lobby)

Browser origins allowed: `https://kungfudoom.github.io`, `https://neonbreaker.xyz`, `https://www.neonbreaker.xyz`, the iOS WKWebView scheme `nbapp://game`,
`capacitor://localhost`, `ionic://localhost`, `http(s)://localhost|127.0.0.1[:port]`, and the literal `null`
origin / no origin (native clients). Add more with the `EXTRA_ALLOWED_ORIGINS` var in `wrangler.toml`.

## Deploy

```bash
cd worker
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler prints the worker URL, `https://neon-breaker-multiplayer.<your-subdomain>.workers.dev`.
The WebSocket URL is the same host with `wss://`:

```
wss://neon-breaker-multiplayer.<your-subdomain>.workers.dev
```

Then point the game at it (build-time variable, read as `import.meta.env.VITE_MULTIPLAYER_WS_URL`):

- **GitHub Pages**: repo *Settings → Secrets and variables → Actions → Variables → New repository variable*
  named `VITE_MULTIPLAYER_WS_URL`. `deploy.yml` passes it to the build. Re-run the deploy workflow.
- **Local build**: `VITE_MULTIPLAYER_WS_URL=wss://… npm run build` or put it in `.env.production`.
- **iOS app**: same variable (the iOS workflows pass the repo variable through); locally run
  `VITE_MULTIPLAYER_WS_URL=wss://… ios/scripts/bundle-web.sh` (or build in Xcode with the variable exported),
  then rebuild the app so the bundled `www/` contains it.

If the variable is unset the game still builds; **Online** shows "Online is unavailable right now" and every
offline mode works as before. Production builds accept only `wss://`/`https://` URLs.

## Local development

```bash
cd worker && npm install && npx wrangler dev        # http://localhost:8787
# in the repo root:
npm run dev                                         # then open http://localhost:5173/?ws=ws://localhost:8787
```

The `?ws=` override (plain `ws://` allowed) only works in dev builds (`vite dev`).
Open the game in two browser windows to play yourself.

## Checks

```bash
npm run typecheck     # tsc --noEmit
npm test              # vitest (state machine, SQL store on node:sqlite, CORS, rate limiter)
npm run deploy:dry    # wrangler deploy --dry-run (validates config + bundle, deploys nothing)
```

## Design notes

- **Netcode**: deterministic lockstep with 5-frame input delay. Both clients run the identical fixed-step engine;
  the DO only relays inputs (sent on change + a small heartbeat), so it does almost no work and never runs the sim.
- **Cost on the free plan**: incoming WebSocket messages are billed 20:1 as requests; a fight is roughly 30 small
  messages/s per player, so budget around a few hundred matches a day on the free 100k requests/day limit.
  Idle sockets cost nothing (hibernation; ping/pong answered by `setWebSocketAutoResponse`).
- **Abuse protection**: per-socket token buckets, 1 KB lobby / 16 KB match frame limit, strict schema validation,
  room-code validation, per-match secret tickets (one per seat).
- **Result integrity**: the sim is client-side, so results are validated rather than simulated: both players must
  report the same winner and round score, plausibility checks on duration/frame count, desync reports from both
  sides void the game, and disagreements void it. Leaving or timing out = forfeit.
- **Stalls**: a connected player who sends no gameplay frames for 15 s mid-fight (backgrounded tab, frozen app)
  forfeits; if both are silent the game is voided. Checked by a 5 s alarm only while a fight is running.
- **Queue**: first come, first served; entries expire after 2 min.
