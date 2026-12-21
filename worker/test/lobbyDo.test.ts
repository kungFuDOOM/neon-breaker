// Drives the real LobbyDO and the Worker entry against in-memory fakes (SQLite via node:sqlite, fake sockets).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IP_HEADER } from '../src/env';
import worker from '../src/index';
import { LobbyDO } from '../src/lobby';
import { memorySql } from './sqlite';

class FakeWs {
  sent: Array<Record<string, unknown>> = [];
  closed: { code?: number; reason?: string } | null = null;
  readyState = 1;
  private att: unknown = null;
  send(s: string): void { this.sent.push(JSON.parse(s)); }
  close(code?: number, reason?: string): void { this.closed = { code, reason }; }
  serializeAttachment(v: unknown): void { this.att = v; }
  deserializeAttachment(): unknown { return this.att; }
  last(t: string): Record<string, unknown> | undefined { return [...this.sent].reverse().find((m) => m.t === t); }
}

class FakeResponse {
  status: number;
  webSocket: unknown;
  constructor(_body: unknown, init: { status?: number; webSocket?: unknown } = {}) { this.status = init.status ?? 200; this.webSocket = init.webSocket; }
}

const RealResponse = globalThis.Response;
beforeEach(() => {
  vi.stubGlobal('WebSocketRequestResponsePair', class { constructor(readonly a: string, readonly b: string) {} });
  vi.stubGlobal('WebSocketPair', class { 0 = new FakeWs(); 1 = new FakeWs(); });
});
afterEach(() => { vi.unstubAllGlobals(); });

const hello = JSON.stringify({ t: 'hello', v: 1 });
const msg = (t: string, extra: object = {}) => JSON.stringify({ t, ...extra });

function setup() {
  const sockets: FakeWs[] = [];
  const sql = memorySql();
  const matchStub = {
    init: vi.fn(async () => {}),
    status: vi.fn(async () => ({ phase: 'playing', players: 2 })),
    adminClose: vi.fn(async () => true),
  };
  const env = { MATCH: { idFromName: (n: string) => n, get: () => matchStub } };
  const ctx = {
    storage: { sql, setAlarm: vi.fn(async () => {}), deleteAlarm: vi.fn(async () => {}) },
    setWebSocketAutoResponse: () => {},
    acceptWebSocket: (ws: FakeWs) => { sockets.push(ws); },
    getWebSockets: () => sockets,
  };
  const lobby = new LobbyDO(ctx as never, env as never);
  const connect = async (ip: string | null, opts: { hello?: boolean } = {}): Promise<FakeWs> => {
    const headers: Record<string, string> = { Upgrade: 'websocket' };
    if (ip) headers[IP_HEADER] = ip;
    // Node's Response rejects status 101, so only for the upgrade call Response is swapped for a stand-in.
    vi.stubGlobal('Response', FakeResponse);
    try {
      await lobby.fetch(new Request('https://w.example/ws/lobby', { headers }));
    } finally {
      vi.stubGlobal('Response', RealResponse);
    }
    const ws = sockets[sockets.length - 1];
    if (opts.hello !== false) await lobby.webSocketMessage(ws as never, hello);
    return ws;
  };
  const say = (ws: FakeWs, t: string, extra: object = {}) => lobby.webSocketMessage(ws as never, msg(t, extra));
  return { lobby, sockets, sql, matchStub, connect, say };
}

describe('LobbyDO bans', () => {
  it('stores only a hash of the IP: in the ban table, the socket attachment and the log', async () => {
    const { lobby, sql, connect } = setup();
    const ws = await connect('203.0.113.7');
    const att = ws.deserializeAttachment() as { ip: string };
    expect(att.ip).toMatch(/^[0-9a-f]{64}$/);
    await lobby.addBan({ target: { kind: 'ip', value: '198.51.100.9' }, reason: 'spam', durationMinutes: null });
    const dump = JSON.stringify(['bans', 'settings', 'mod_log', 'queue', 'rooms', 'matches'].map((t) => sql.exec(`SELECT * FROM ${t}`).toArray()));
    expect(dump).not.toContain('203.0.113.7');
    expect(dump).not.toContain('198.51.100.9');
    expect(JSON.stringify(att)).not.toContain('203.0.113.7');
  });

  it('refuses a banned IP on the lobby upgrade with a clean banned error, then closes', async () => {
    const { lobby, connect } = setup();
    const r = await lobby.addBan({ target: { kind: 'ip', value: '6.6.6.6' }, reason: 'abuse', durationMinutes: 60 });
    expect(r.ok).toBe(true);
    const ws = await connect('6.6.6.6', { hello: false });
    expect(ws.last('error')).toMatchObject({ code: 'banned' });
    expect(ws.closed?.code).toBe(1008);
    // other addresses are fine
    const ok = await connect('7.7.7.7');
    expect(ok.last('hello_ok')).toBeTruthy();
    expect(ok.closed).toBeNull();
  });

  it('isIpBanned (used for /ws/match upgrades) reflects bans and their expiry', async () => {
    const { lobby } = setup();
    expect(await lobby.isIpBanned('6.6.6.6')).toBe(false);
    await lobby.addBan({ target: { kind: 'ip', value: '6.6.6.6' }, reason: '', durationMinutes: 1 });
    expect(await lobby.isIpBanned('6.6.6.6')).toBe(true);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    expect(await lobby.isIpBanned('6.6.6.6')).toBe(false);
    vi.useRealTimers();
  });

  it('banning by the hash shown in the live list kicks the connected player and blocks their actions', async () => {
    const { lobby, connect, say } = setup();
    const ws = await connect('5.5.5.5');
    const other = await connect('4.4.4.4');
    const conns = await lobby.connections();
    expect(conns).toHaveLength(2);
    const mine = conns.find((c) => c.cid === (ws.deserializeAttachment() as { cid: string }).cid.slice(0, 8))!;
    const r = await lobby.addBan({ target: { kind: 'hash', value: mine.ipHash.slice(0, 16) }, reason: 'x', durationMinutes: 1440 });
    expect(r).toMatchObject({ ok: true, kicked: 1 });
    expect(ws.last('error')).toMatchObject({ code: 'banned' });
    expect(ws.closed?.reason).toBe('banned');
    expect(other.closed).toBeNull();
    // even if a socket lingers, q_join / room_create / room_join are refused
    for (const [t, extra] of [['q_join', {}], ['room_create', {}], ['room_join', { code: 'ABC23' }]] as Array<[string, object]>) {
      ws.sent.length = 0;
      await say(ws, t, extra);
      expect(ws.last('error')).toMatchObject({ code: 'banned' });
      expect(ws.last('queued')).toBeUndefined();
      expect(ws.last('room_created')).toBeUndefined();
    }
    expect(await lobby.queue()).toEqual([]);
  });

  it('rejects unknown/ambiguous hashes and lifts bans', async () => {
    const { lobby, connect } = setup();
    await connect('5.5.5.5');
    expect(await lobby.addBan({ target: { kind: 'hash', value: 'deadbeefdeadbeef' }, reason: '', durationMinutes: null })).toEqual({ ok: false, error: 'unknown_hash' });
    const r = await lobby.addBan({ target: { kind: 'ip', value: '9.9.9.9' }, reason: 'r', durationMinutes: null });
    if (!r.ok) throw new Error('expected ok');
    expect((await lobby.bans()).map((b) => b.key)).toEqual([r.key]);
    expect(await lobby.removeBan(r.key)).toEqual({ removed: true });
    expect(await lobby.removeBan(r.key)).toEqual({ removed: false });
    expect(await lobby.isIpBanned('9.9.9.9')).toBe(false);
  });
});

describe('LobbyDO maintenance', () => {
  it('refuses q_join / room_create / room_join with a clean notice, lets people leave, and resumes', async () => {
    const { lobby, connect, say } = setup();
    const a = await connect('1.1.1.1');
    await lobby.setMaintenance(true, 'Back at 5');
    for (const [t, extra] of [['q_join', {}], ['room_create', {}], ['room_join', { code: 'ABC23' }]] as Array<[string, object]>) {
      a.sent.length = 0;
      await say(a, t, extra);
      expect(a.last('error')).toMatchObject({ code: 'maintenance', msg: 'Back at 5' });
    }
    a.sent.length = 0;
    await say(a, 'q_leave');
    expect(a.last('queue_left')).toBeTruthy();
    await lobby.setMaintenance(true, '');
    a.sent.length = 0;
    await say(a, 'q_join');
    expect(a.last('error')).toMatchObject({ code: 'maintenance', msg: 'Online play is paused for maintenance.' });

    await lobby.setMaintenance(false, '');
    a.sent.length = 0;
    await say(a, 'q_join');
    expect(a.last('queued')).toBeTruthy();
    expect((await lobby.overview()).maintenance.on).toBe(false);
  });

  it('turning maintenance on tells queued players and empties the queue', async () => {
    const { lobby, connect, say } = setup();
    const a = await connect('1.1.1.1');
    await say(a, 'q_join');
    expect(await lobby.queue()).toHaveLength(1);
    await lobby.setMaintenance(true, 'Updating');
    expect(a.last('error')).toMatchObject({ code: 'maintenance', msg: 'Updating' });
    expect(await lobby.queue()).toEqual([]);
    expect((await lobby.overview()).maintenance).toEqual({ on: true, message: 'Updating' });
  });
});

describe('LobbyDO admin operations', () => {
  it('rooms: lists, closes with room_closed closed_by_mod, and logs', async () => {
    const { lobby, connect, say } = setup();
    const host = await connect('1.1.1.1');
    await say(host, 'room_create');
    const code = (host.last('room_created') as { code: string }).code;
    expect((await lobby.rooms()).map((r) => r.code)).toEqual([code]);
    expect((await lobby.connections()).find((c) => c.state === 'hosting')?.room).toBe(code);
    expect(await lobby.closeRoom(code)).toEqual({ closed: true });
    expect(host.last('room_closed')).toMatchObject({ reason: 'closed_by_mod' });
    expect(await lobby.rooms()).toEqual([]);
    expect(await lobby.closeRoom(code)).toEqual({ closed: false });
    expect((await lobby.log(10))[0]).toMatchObject({ action: 'room.close', target: code });
  });

  it('queue: remove one by short cid (and notify), clear stale', async () => {
    const { lobby, sockets, connect, say } = setup();
    const a = await connect('1.1.1.1');
    await say(a, 'q_join');
    const [entry] = await lobby.queue();
    expect(entry.connected).toBe(true);
    expect(await lobby.clearQueue({ cid: 'zzzzzzzz' })).toEqual({ removed: 0 });
    expect(await lobby.clearQueue({ cid: entry.cid })).toEqual({ removed: 1 });
    expect(a.last('error')).toMatchObject({ code: 'removed_by_mod' });

    const b = await connect('2.2.2.2');
    await say(b, 'q_join');
    b.readyState = 3; // socket vanished without a close event
    sockets.splice(sockets.indexOf(b), 1);
    expect((await lobby.queue())[0].connected).toBe(false);
    expect(await lobby.clearQueue({ stale: true })).toEqual({ removed: 1 });
    expect(await lobby.queue()).toEqual([]);
    expect((await lobby.log(10)).map((e) => e.action)).toEqual(['queue.clear', 'queue.clear']);
  });

  it('matches: recorded on pairing, listed with phase, ended by the match, closed by a moderator', async () => {
    const { lobby, matchStub, connect, say } = setup();
    const a = await connect('1.1.1.1');
    const b = await connect('2.2.2.2');
    await say(a, 'q_join');
    await say(b, 'q_join');
    const matched = a.last('matched') as { room: string };
    expect(matched).toBeTruthy();
    const list = await lobby.matches();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ room: matched.room, friend: false, phase: 'playing', players: 2 });
    expect((await lobby.overview()).counts.matches).toBe(1);

    expect(await lobby.closeMatch(matched.room)).toEqual({ closed: true });
    expect(matchStub.adminClose).toHaveBeenCalled();
    expect(await lobby.matches()).toEqual([]);
    expect((await lobby.log(5))[0]).toMatchObject({ action: 'match.close' });
  });

  it('matches: dropped from the list when the match reports it ended or its status is closed', async () => {
    const { lobby, matchStub, connect, say } = setup();
    const a = await connect('1.1.1.1');
    const b = await connect('2.2.2.2');
    await say(a, 'q_join');
    await say(b, 'q_join');
    const room = (a.last('matched') as { room: string }).room;
    await lobby.matchEnded(room);
    expect(await lobby.matches()).toEqual([]);

    await say(a, 'room_create');
    const code = (a.last('room_created') as { code: string }).code;
    await say(b, 'room_join', { code });
    expect(await lobby.matches()).toHaveLength(1);
    matchStub.status.mockResolvedValueOnce({ phase: 'closed', players: 0 });
    expect(await lobby.matches()).toEqual([]);
  });

  it('overview counts everything and carries the recent log', async () => {
    const { lobby, connect, say } = setup();
    const a = await connect('1.1.1.1');
    await connect('2.2.2.2');
    await say(a, 'room_create');
    await lobby.addBan({ target: { kind: 'ip', value: '3.3.3.3' }, reason: 'r', durationMinutes: 60 });
    const o = await lobby.overview();
    expect(o.counts).toEqual({ sockets: 2, queue: 0, rooms: 1, matches: 0, bans: 1 });
    expect(o.log[0]).toMatchObject({ action: 'ban.add' });
    expect(JSON.stringify(o)).not.toContain('3.3.3.3');
  });

  it('every moderation action writes an audit row', async () => {
    const { lobby, connect, say } = setup();
    const a = await connect('1.1.1.1');
    await say(a, 'room_create');
    await lobby.closeRoom((a.last('room_created') as { code: string }).code);
    const ban = await lobby.addBan({ target: { kind: 'ip', value: '3.3.3.3' }, reason: 'r', durationMinutes: null });
    if (!ban.ok) throw new Error('ban failed');
    await lobby.removeBan(ban.key);
    await lobby.setMaintenance(true, 'x');
    await lobby.setMaintenance(false, '');
    expect((await lobby.log(20)).map((e) => e.action).reverse()).toEqual(['room.close', 'ban.add', 'ban.remove', 'maintenance.on', 'maintenance.off']);
  });
});

// ----- Worker entry -----
describe('Worker entry', () => {
  function entryEnv(over: { secret?: string; banned?: string[] } = {}) {
    const lobbyStub = {
      fetch: vi.fn(async (r: Request) => ({ status: 101, ip: r.headers.get(IP_HEADER), upgrade: r.headers.get('Upgrade') })),
      isIpBanned: vi.fn(async (ip: string) => (over.banned ?? []).includes(ip)),
      overview: vi.fn(async () => ({ maintenance: { on: false, message: '' }, counts: { sockets: 0, queue: 0, rooms: 0, matches: 0, bans: 0 }, log: [] })),
    };
    const matchStub = { fetch: vi.fn(async () => ({ status: 101 })) };
    const env = {
      LOBBY: { idFromName: (n: string) => n, get: () => lobbyStub },
      MATCH: { idFromName: (n: string) => n, get: () => matchStub },
      MOD_SECRET: over.secret,
    };
    return { env: env as never, lobbyStub, matchStub };
  }
  const ROOM = 'a'.repeat(32);
  const ws = (path: string, headers: Record<string, string> = {}) =>
    new RealRequest(`https://w.example${path}`, { headers: { Upgrade: 'websocket', ...headers } });
  const RealRequest = Request;

  it('refuses /ws/match upgrades from banned IPs (403) and forwards others', async () => {
    const { env, matchStub } = entryEnv({ banned: ['6.6.6.6'] });
    const denied = await worker.fetch(ws(`/ws/match/${ROOM}`, { 'CF-Connecting-IP': '6.6.6.6' }), env);
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { error: string }).error).toBe('banned');
    expect(matchStub.fetch).not.toHaveBeenCalled();
    await worker.fetch(ws(`/ws/match/${ROOM}`, { 'CF-Connecting-IP': '7.7.7.7' }), env);
    expect(matchStub.fetch).toHaveBeenCalledTimes(1);
  });

  it('hands the real client IP to the lobby, overwriting any spoofed internal header', async () => {
    const { env, lobbyStub } = entryEnv();
    await worker.fetch(ws('/ws/lobby', { 'CF-Connecting-IP': '7.7.7.7', [IP_HEADER]: '1.2.3.4' }), env);
    const forwarded = lobbyStub.fetch.mock.calls[0][0];
    expect(forwarded.headers.get(IP_HEADER)).toBe('7.7.7.7');
    await worker.fetch(ws('/ws/lobby', { [IP_HEADER]: '1.2.3.4' }), env);
    expect(lobbyStub.fetch.mock.calls[1][0].headers.get(IP_HEADER)).toBeNull();
  });

  it('admin: 503 without a secret, 401 with a wrong key, 200 with the right one', async () => {
    const get = (key: string | null, ip: string, env: never) =>
      worker.fetch(new RealRequest('https://w.example/admin/api/overview', { headers: { Origin: 'https://neonbreaker.xyz', 'CF-Connecting-IP': ip, ...(key ? { Authorization: `Bearer ${key}` } : {}) } }), env);
    expect((await get('k', '10.1.0.1', entryEnv().env)).status).toBe(503);
    const { env } = entryEnv({ secret: 'k3y' });
    expect((await get('wrong', '10.1.0.2', env)).status).toBe(401);
    expect((await get(null, '10.1.0.3', env)).status).toBe(401);
    const ok = await get('k3y', '10.1.0.4', env);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://neonbreaker.xyz');
  });

  it('admin preflight allows POST + Authorization for allowed origins only; other origins are refused', async () => {
    const { env } = entryEnv({ secret: 'k3y' });
    const pre = await worker.fetch(new RealRequest('https://w.example/admin/api/bans', { method: 'OPTIONS', headers: { Origin: 'https://kungfudoom.github.io' } }), env);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(pre.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    const evil = await worker.fetch(new RealRequest('https://w.example/admin/api/overview', { headers: { Origin: 'https://evil.example', Authorization: 'Bearer k3y' } }), env);
    expect(evil.status).toBe(403);
    // the normal (non-admin) preflight is unchanged
    const normal = await worker.fetch(new RealRequest('https://w.example/health', { method: 'OPTIONS', headers: { Origin: 'https://neonbreaker.xyz' } }), env);
    expect(normal.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS');
  });

  it('admin rate limits brute-force attempts per IP', async () => {
    const { env } = entryEnv({ secret: 'k3y' });
    const bad = () => worker.fetch(new RealRequest('https://w.example/admin/api/overview', { headers: { 'CF-Connecting-IP': '10.9.9.9', Authorization: 'Bearer nope' } }), env);
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await bad()).status);
    expect(codes.slice(0, 8)).toEqual(Array(8).fill(401));
    expect(codes.slice(8)).toEqual([429, 429]);
  });
});
