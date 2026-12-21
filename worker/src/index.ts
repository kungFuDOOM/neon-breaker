// Worker entry: CORS, health, WebSocket upgrades routed to the Durable Objects, and the moderator admin API.

import { isRoomId } from '../../src/multiplayer/shared/protocol';
import { ADMIN_PREFIX, handleAdmin, jsonResponse, type AdminBackend } from './admin/api';
import { adminCorsHeaders, corsHeaders, isOriginAllowed, parseExtraOrigins } from './cors';
import { IP_HEADER, LOBBY_NAME, type Env } from './env';

export { LobbyDO } from './lobby';
export { MatchDO } from './match';

const json = (body: unknown, status: number, headers: Record<string, string>): Response => jsonResponse(body, status, headers);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const extra = parseExtraOrigins(env.EXTRA_ALLOWED_ORIGINS);
    const isAdmin = url.pathname.startsWith(ADMIN_PREFIX);
    const cors = isAdmin ? adminCorsHeaders(origin, extra) : corsHeaders(origin, extra);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (!isOriginAllowed(origin, extra)) return json({ error: 'origin_not_allowed' }, 403, {});

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({ ok: true, service: 'neon-breaker-multiplayer', protocol: 1 }, 200, cors);
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? '';
    const lobby = () => env.LOBBY.get(env.LOBBY.idFromName(LOBBY_NAME));

    if (isAdmin) {
      return handleAdmin(request, env, lobby() as unknown as AdminBackend, cors, { ip });
    }

    if (url.pathname === '/ws/lobby') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected_websocket' }, 426, cors);
      // Hand the client IP to the lobby (overwriting anything the client sent). The DO hashes it immediately.
      const headers = new Headers(request.headers);
      headers.delete(IP_HEADER);
      if (ip) headers.set(IP_HEADER, ip);
      return lobby().fetch(new Request(request, { headers }));
    }

    const m = /^\/ws\/match\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (m) {
      if (!isRoomId(m[1])) return json({ error: 'bad_room' }, 400, cors);
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected_websocket' }, 426, cors);
      if (ip && (await lobby().isIpBanned(ip))) return json({ error: 'banned' }, 403, cors);
      return env.MATCH.get(env.MATCH.idFromName(m[1])).fetch(request);
    }

    return json({ error: 'not_found' }, 404, cors);
  },
} satisfies ExportedHandler<Env>;
