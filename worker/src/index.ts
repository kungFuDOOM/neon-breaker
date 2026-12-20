// Worker entry: CORS, health, and WebSocket upgrades routed to the Durable Objects.

import { isRoomId } from '../../src/multiplayer/shared/protocol';
import { corsHeaders, isOriginAllowed, parseExtraOrigins } from './cors';
import { LOBBY_NAME, type Env } from './env';

export { LobbyDO } from './lobby';
export { MatchDO } from './match';

const json = (body: unknown, status: number, headers: Record<string, string>): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const extra = parseExtraOrigins(env.EXTRA_ALLOWED_ORIGINS);
    const cors = corsHeaders(origin, extra);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (!isOriginAllowed(origin, extra)) return json({ error: 'origin_not_allowed' }, 403, {});

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({ ok: true, service: 'neon-breaker-multiplayer', protocol: 1 }, 200, cors);
    }

    if (url.pathname === '/ws/lobby') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected_websocket' }, 426, cors);
      return env.LOBBY.get(env.LOBBY.idFromName(LOBBY_NAME)).fetch(request);
    }

    const m = /^\/ws\/match\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (m) {
      if (!isRoomId(m[1])) return json({ error: 'bad_room' }, 400, cors);
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected_websocket' }, 426, cors);
      return env.MATCH.get(env.MATCH.idFromName(m[1])).fetch(request);
    }

    return json({ error: 'not_found' }, 404, cors);
  },
} satisfies ExportedHandler<Env>;
