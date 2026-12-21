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
| `src/admin/` | Moderation: `api.ts` (HTTP admin API), `auth.ts` (key check + brute-force limiter), `modStore.ts` (bans, settings, audit log, active matches), `gate.ts` (ban/maintenance admission rules) |

SQLite tables (lobby DO): `queue`, `rooms`, plus for moderation `bans`, `settings`, `mod_log`, `matches`.
Nothing about players or finished matches is persisted; a ban stores only a salted hash of the IP (never the address).

## Endpoints

- `GET /health` – liveness
- `GET /ws/lobby` – WebSocket: hello, quick-match queue, room codes
- `GET /ws/match/<room>` – WebSocket: one match (ticket issued by the lobby)
- `/admin/api/*` – moderation API (see [Moderation](#moderation-admin-api--page))

Browser origins allowed: `https://kungfudoom.github.io`, `https://neonbreaker.xyz`, `https://www.neonbreaker.xyz`, the iOS WKWebView scheme `nbapp://game`,
`capacitor://localhost`, `ionic://localhost`, `http(s)://localhost|127.0.0.1[:port]`, and the literal `null`
origin / no origin (native clients). Add more with the `EXTRA_ALLOWED_ORIGINS` var in `wrangler.toml`.

## Moderation (admin API + page)

The moderation page is a separate static page built with the game (`npm run build` in the repo root runs the game
build, then `vite build --config vite.admin.config.ts` as `postbuild`). It is served at
`https://kungfudoom.github.io/neon-breaker/admin.html` (also on neonbreaker.xyz), is `noindex`, and is not linked from the game.
It signs in with a single **moderator key** and talks to this Worker's `/admin/api/*`.

### Set the key (never commit it)

```bash
cd worker
npx wrangler secret put MOD_SECRET     # paste a long random key when prompted
npx wrangler deploy
```

Until `MOD_SECRET` is set, every admin endpoint answers `503 {"error":"mod_not_configured"}`.
For local dev copy `.dev.vars.example` to `.dev.vars` (gitignored) and run `npx wrangler dev`; open the page from the
root dev server at `http://localhost:5173/admin.html?api=http://localhost:8787` (`?api=` works in dev builds only).

### Auth and limits

Send `Authorization: Bearer <key>`. Both sides are SHA-256 hashed before a constant-time compare (length does not leak).
After 8 wrong keys within 10 minutes a client gets `429` (in-memory, per isolate, keyed by a hash of the IP).
The key is never logged or echoed. CORS for `/admin/api/*` additionally allows `POST` and `Authorization`, with the same origin allow-list.
The page keeps the key in `sessionStorage` only (cleared on Sign out).

### Endpoints (all JSON; responses include `now`)

| Method + path | Body | Purpose |
| --- | --- | --- |
| `GET /admin/api/overview` | | maintenance state, counts (sockets, queue, rooms, matches, bans), recent log |
| `GET /admin/api/connections` | | live lobby connections: short id, ip hash, state (idle / queued / hosting) |
| `GET /admin/api/rooms` | | open room codes with age |
| `POST /admin/api/rooms/close` | `{code}` | close a room; the host gets `room_closed` (`closed_by_mod`) |
| `GET /admin/api/queue` | | queued entries (short id, waiting since) |
| `POST /admin/api/queue/clear` | `{cid}` or `{stale:true}` | remove one entry (short id) or all stale ones; players get `removed_by_mod` |
| `GET /admin/api/matches` | | active matches (friend/quick, phase, players, age) |
| `POST /admin/api/matches/close` | `{room}` | end a match; both players get `closed` (`closed_by_mod`) |
| `GET /admin/api/bans` | | active bans (expired ones are cleaned) |
| `POST /admin/api/bans` | `{target, reason?, durationMinutes?}` | `target` is a raw IP (hashed server-side) or an ip hash / unique prefix from the connections list; no duration = permanent |
| `POST /admin/api/bans/remove` | `{key}` | lift a ban |
| `POST /admin/api/maintenance` | `{on, message?}` | pause/resume new online play |
| `GET /admin/api/log?limit=` | | audit log (newest first, last 500 kept) |

### Enforcement

- **Bans** key on `SHA-256(salt:ip)`; the salt is a random value stored in the lobby's SQLite `settings`. Raw IPs are never persisted
  (the hash sits in the socket attachment only while connected). A banned client is refused on `/ws/match` upgrades (HTTP 403)
  and on `/ws/lobby` (the socket is accepted just long enough to send `{t:'error',code:'banned'}` so the game can show a clean
  message, then closed). `q_join`, `room_create` and `room_join` are also refused per action. Banning a live hash disconnects it.
- **Maintenance** refuses new `q_join` / `room_create` / `room_join` with `{code:'maintenance'}` and empties the queue; running
  matches finish. Persisted in `settings`.
- Old clients receive the new error codes / close reasons as ordinary `error` / `closed` messages and just show the server's text.
- No new alarms or timers: moderation is request-driven, so it stays Free-plan friendly.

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
npm test              # vitest (state machine, SQL stores on node:sqlite, CORS, rate limiter, admin API/auth, LobbyDO bans + maintenance)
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
