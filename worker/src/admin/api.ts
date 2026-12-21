// Admin HTTP API (/admin/api/*). Authenticates the moderator key, validates input, then calls the lobby (the
// AdminBackend, implemented by LobbyDO over RPC). Pure of Cloudflare runtime types so it is unit-testable.

import {
  classifyTarget, MAX_REASON_LEN, parseDuration,
  type BanInfo, type BanTarget, type ConnectionInfo, type LogEntry, type MatchInfo, type Overview, type QueueInfo, type RoomInfo,
} from '../../../src/multiplayer/shared/adminTypes';
import { isRoomId } from '../../../src/multiplayer/shared/protocol';
import { isValidRoomCode } from '../../../src/multiplayer/shared/roomCode';
import { bearerToken, FailLimiter, keyMatches, limiterKey } from './auth';

export type AddBanResult = { ok: true; key: string; kicked: number } | { ok: false; error: string };

export interface AdminBackend {
  overview(): Promise<Overview>;
  connections(): Promise<ConnectionInfo[]>;
  rooms(): Promise<RoomInfo[]>;
  closeRoom(code: string): Promise<{ closed: boolean }>;
  queue(): Promise<QueueInfo[]>;
  clearQueue(opts: { cid?: string; stale?: boolean }): Promise<{ removed: number }>;
  matches(): Promise<MatchInfo[]>;
  closeMatch(room: string): Promise<{ closed: boolean }>;
  bans(): Promise<BanInfo[]>;
  addBan(args: { target: BanTarget; reason: string; durationMinutes: number | null }): Promise<AddBanResult>;
  removeBan(key: string): Promise<{ removed: boolean }>;
  setMaintenance(on: boolean, message: string): Promise<{ on: boolean; message: string }>;
  log(limit: number): Promise<LogEntry[]>;
}

export interface AdminEnv { MOD_SECRET?: string }

/** Shared across requests within an isolate (best-effort brute-force slowdown). */
export const defaultLimiter = new FailLimiter();

export const ADMIN_PREFIX = '/admin/api/';
const MAX_BODY = 4096;
const HEX_PREFIX_RE = /^[0-9a-f]{4,32}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

type Json = Record<string, unknown>;

export function jsonResponse(body: unknown, status: number, headers: Record<string, string>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers, ...extra },
  });
}

async function readBody(request: Request): Promise<Json | 'bad'> {
  let text: string;
  try { text = await request.text(); } catch { return 'bad'; }
  if (text.length > MAX_BODY) return 'bad';
  if (!text.trim()) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : 'bad';
  } catch { return 'bad'; }
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);

export async function handleAdmin(
  request: Request,
  env: AdminEnv,
  backend: AdminBackend,
  cors: Record<string, string>,
  opts: { ip?: string; now?: number; limiter?: FailLimiter } = {},
): Promise<Response> {
  const now = opts.now ?? Date.now();
  const limiter = opts.limiter ?? defaultLimiter;
  const out = (body: Json, status = 200) => jsonResponse({ ...body, now }, status, cors);
  const fail = (error: string, status: number, extra: Json = {}) => out({ error, ...extra }, status);

  if (!env.MOD_SECRET) return fail('mod_not_configured', 503);

  const rl = await limiterKey(opts.ip ?? 'unknown');
  const wait = limiter.retryAfterSec(rl, now);
  if (wait > 0) return jsonResponse({ error: 'too_many_attempts', retryAfterSec: wait, now }, 429, cors, { 'Retry-After': String(wait) });

  const token = bearerToken(request.headers.get('Authorization'));
  if (!token || !(await keyMatches(token, env.MOD_SECRET))) {
    limiter.fail(rl, now);
    return fail('unauthorized', 401);
  }
  limiter.reset(rl);

  const path = new URL(request.url).pathname.slice(ADMIN_PREFIX.length).replace(/\/+$/, '');
  const method = request.method;
  const GET = new Set(['overview', 'connections', 'rooms', 'queue', 'matches', 'bans', 'log']);
  const POST = new Set(['rooms/close', 'queue/clear', 'matches/close', 'bans', 'bans/remove', 'maintenance']);
  if (!GET.has(path) && !POST.has(path)) return fail('not_found', 404);
  const isGet = method === 'GET' && GET.has(path);
  const isPost = method === 'POST' && POST.has(path);
  if (!isGet && !isPost) return fail('method_not_allowed', 405);

  let body: Json = {};
  if (method === 'POST') {
    const b = await readBody(request);
    if (b === 'bad') return fail('bad_request', 400);
    body = b;
  }

  const addBan = async (): Promise<Response> => {
    const target = typeof body.target === 'string' ? classifyTarget(body.target) : null;
    if (!target) return fail('bad_target', 400);
    const reason = str(body.reason ?? '', MAX_REASON_LEN);
    if (reason === null) return fail('bad_reason', 400);
    const minutes = parseDuration(body.durationMinutes);
    if (minutes === 'invalid') return fail('bad_duration', 400);
    const r = await backend.addBan({ target, reason: reason.trim(), durationMinutes: minutes });
    return r.ok ? out({ ok: true, key: r.key, kicked: r.kicked }) : fail(r.error, 400);
  };

  switch (path) {
    case 'overview': return out({ ...(await backend.overview()) });
    case 'connections': return out({ connections: await backend.connections() });
    case 'rooms': return out({ rooms: await backend.rooms() });
    case 'queue': return out({ queue: await backend.queue() });
    case 'matches': return out({ matches: await backend.matches() });
    case 'bans': return isGet ? out({ bans: await backend.bans() }) : addBan();
    case 'log': {
      const limit = Number(new URL(request.url).searchParams.get('limit') ?? 100);
      return out({ log: await backend.log(Number.isFinite(limit) ? limit : 100) });
    }

    case 'rooms/close': {
      const code = typeof body.code === 'string' ? body.code.toUpperCase().trim() : '';
      if (!isValidRoomCode(code)) return fail('bad_code', 400);
      const r = await backend.closeRoom(code);
      return r.closed ? out({ ok: true }) : fail('not_found', 404);
    }

    case 'queue/clear': {
      if (body.stale === true) return out({ ok: true, ...(await backend.clearQueue({ stale: true })) });
      const cid = typeof body.cid === 'string' ? body.cid.toLowerCase() : '';
      if (!HEX_PREFIX_RE.test(cid)) return fail('bad_request', 400);
      const r = await backend.clearQueue({ cid });
      return r.removed > 0 ? out({ ok: true, ...r }) : fail('not_found', 404);
    }

    case 'matches/close': {
      const room = typeof body.room === 'string' ? body.room : '';
      if (!isRoomId(room)) return fail('bad_request', 400);
      const r = await backend.closeMatch(room);
      return r.closed ? out({ ok: true }) : fail('not_found', 404);
    }

    case 'bans/remove': {
      const key = typeof body.key === 'string' ? body.key.toLowerCase() : '';
      if (!HASH_RE.test(key)) return fail('bad_request', 400);
      const r = await backend.removeBan(key);
      return r.removed ? out({ ok: true }) : fail('not_found', 404);
    }

    case 'maintenance': {
      if (typeof body.on !== 'boolean') return fail('bad_request', 400);
      const message = str(body.message ?? '', MAX_REASON_LEN);
      if (message === null) return fail('bad_message', 400);
      return out({ ok: true, maintenance: await backend.setMaintenance(body.on, message.trim()) });
    }

    default: return fail('not_found', 404);
  }
}
