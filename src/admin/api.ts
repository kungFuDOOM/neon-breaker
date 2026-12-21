// Browser client for the Worker admin API. The moderator key is kept in sessionStorage only (cleared on sign out)
// and sent as `Authorization: Bearer <key>`; it is never put in a URL or logged.

import type { BanInfo, ConnectionInfo, LogEntry, MatchInfo, Overview, QueueInfo, RoomInfo } from '../multiplayer/shared/adminTypes';
import { resolveApiBase } from './format';

const KEY_STORE = 'nb_mod_key';

export function getApiBase(): string | null {
  const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};
  const dev = env.DEV === true;
  const configured = typeof env.VITE_MULTIPLAYER_WS_URL === 'string' ? env.VITE_MULTIPLAYER_WS_URL : '';
  const override = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('api') : null;
  return resolveApiBase(configured, override, dev);
}

export const loadKey = (): string => { try { return sessionStorage.getItem(KEY_STORE) ?? ''; } catch { return ''; } };
export const saveKey = (k: string): void => { try { sessionStorage.setItem(KEY_STORE, k); } catch { /* ignore */ } };
export const clearKey = (): void => { try { sessionStorage.removeItem(KEY_STORE); } catch { /* ignore */ } };

export class AdminError extends Error {
  constructor(readonly status: number, readonly code: string | undefined) {
    super(code ?? `http_${status}`);
  }
}

type Body = Record<string, unknown>;

export class AdminClient {
  constructor(private readonly base: string, private readonly key: string) {}

  private async call<T>(path: string, method: 'GET' | 'POST', body?: Body): Promise<T & { now: number }> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/admin/api/${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new AdminError(0, undefined);
    }
    let data: Record<string, unknown> = {};
    try { data = (await res.json()) as Record<string, unknown>; } catch { /* non-JSON */ }
    if (!res.ok) throw new AdminError(res.status, typeof data.error === 'string' ? data.error : undefined);
    return data as T & { now: number };
  }

  overview = () => this.call<Overview>('overview', 'GET');
  connections = () => this.call<{ connections: ConnectionInfo[] }>('connections', 'GET');
  rooms = () => this.call<{ rooms: RoomInfo[] }>('rooms', 'GET');
  queue = () => this.call<{ queue: QueueInfo[] }>('queue', 'GET');
  matches = () => this.call<{ matches: MatchInfo[] }>('matches', 'GET');
  bans = () => this.call<{ bans: BanInfo[] }>('bans', 'GET');
  log = (limit = 100) => this.call<{ log: LogEntry[] }>(`log?limit=${limit}`, 'GET');

  closeRoom = (code: string) => this.call<object>('rooms/close', 'POST', { code });
  clearQueue = (opts: { cid?: string; stale?: boolean }) => this.call<{ removed: number }>('queue/clear', 'POST', opts);
  closeMatch = (room: string) => this.call<object>('matches/close', 'POST', { room });
  addBan = (target: string, reason: string, durationMinutes: number | null) =>
    this.call<{ key: string; kicked: number }>('bans', 'POST', { target, reason, ...(durationMinutes === null ? {} : { durationMinutes }) });
  removeBan = (key: string) => this.call<object>('bans/remove', 'POST', { key });
  setMaintenance = (on: boolean, message: string) => this.call<object>('maintenance', 'POST', { on, message });
}
