import { describe, expect, it } from 'vitest';
import { handleAdmin, type AdminBackend } from '../src/admin/api';
import { bearerToken, FailLimiter, keyMatches } from '../src/admin/auth';
import { banRefusal, gateLobbyAction } from '../src/admin/gate';
import { hashIp, ModStore } from '../src/admin/modStore';
import { adminCorsHeaders, corsHeaders } from '../src/cors';
import { memorySql } from './sqlite';

const SECRET = 'correct horse battery staple';
const url = (path: string) => `https://worker.example/admin/api/${path}`;
const req = (path: string, init: { method?: string; key?: string | null; body?: unknown } = {}) =>
  new Request(url(path), {
    method: init.method ?? 'GET',
    headers: {
      ...(init.key === null ? {} : { Authorization: `Bearer ${init.key ?? SECRET}` }),
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

function fakeBackend(): AdminBackend & { calls: Array<[string, unknown]> } {
  const calls: Array<[string, unknown]> = [];
  const rec = <T>(name: string, ret: T) => async (arg?: unknown): Promise<T> => { calls.push([name, arg]); return ret; };
  return {
    calls,
    overview: rec('overview', { maintenance: { on: false, message: '' }, counts: { sockets: 2, queue: 1, rooms: 1, matches: 1, bans: 0 }, log: [] }),
    connections: rec('connections', [{ cid: 'abcd1234', ipHash: 'f'.repeat(64), state: 'idle' as const, room: null, since: null }]),
    rooms: rec('rooms', [{ code: 'ABC23', host: 'h', created: 1 }]),
    closeRoom: rec('closeRoom', { closed: true }),
    queue: rec('queue', [{ cid: 'abcd1234', since: 1, connected: true }]),
    clearQueue: rec('clearQueue', { removed: 1 }),
    matches: rec('matches', [{ room: 'r'.repeat(32), short: 'rrrrrrrr', friend: false, created: 1, phase: 'playing', players: 2 }]),
    closeMatch: rec('closeMatch', { closed: true }),
    bans: rec('bans', []),
    addBan: rec('addBan', { ok: true as const, key: 'k'.repeat(64), kicked: 0 }),
    removeBan: rec('removeBan', { removed: true }),
    setMaintenance: (async (on: boolean, message: string) => { calls.push(['setMaintenance', { on, message }]); return { on, message }; }) as AdminBackend['setMaintenance'],
    log: rec('log', []),
  };
}

const call = (r: Request, backend = fakeBackend(), env: { MOD_SECRET?: string } = { MOD_SECRET: SECRET }, ip = `10.0.0.${Math.floor(Math.random() * 250)}`) =>
  handleAdmin(r, env, backend, { 'Access-Control-Allow-Origin': 'https://neonbreaker.xyz' }, { ip, limiter: new FailLimiter() });

describe('admin auth', () => {
  it('compares keys with hashing (length-independent) and rejects wrong ones', async () => {
    expect(await keyMatches(SECRET, SECRET)).toBe(true);
    expect(await keyMatches('x', SECRET)).toBe(false);
    expect(await keyMatches(SECRET + 'x', SECRET)).toBe(false);
    expect(await keyMatches('', SECRET)).toBe(false);
  });

  it('parses bearer tokens', () => {
    expect(bearerToken('Bearer abc')).toBe('abc');
    expect(bearerToken('bearer  abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });

  it('503 mod_not_configured on every endpoint when MOD_SECRET is unset', async () => {
    for (const p of ['overview', 'rooms', 'queue', 'matches', 'bans', 'log', 'connections']) {
      const res = await call(req(p), fakeBackend(), {});
      expect(res.status).toBe(503);
      expect((await res.json() as { error: string }).error).toBe('mod_not_configured');
    }
    expect((await call(req('maintenance', { method: 'POST', body: { on: true } }), fakeBackend(), { MOD_SECRET: '' })).status).toBe(503);
  });

  it('401 for a missing or wrong key and never reaches the backend', async () => {
    const b = fakeBackend();
    expect((await call(req('overview', { key: null }), b)).status).toBe(401);
    const wrong = await call(req('overview', { key: 'nope' }), b);
    expect(wrong.status).toBe(401);
    const text = await wrong.text();
    expect(text).not.toContain('nope');
    expect(text).not.toContain(SECRET);
    expect(b.calls).toHaveLength(0);
  });

  it('200 with the right key', async () => {
    const res = await call(req('overview'));
    expect(res.status).toBe(200);
    const j = await res.json() as { counts: { sockets: number }; now: number };
    expect(j.counts.sockets).toBe(2);
    expect(typeof j.now).toBe('number');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://neonbreaker.xyz');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('rate-limits repeated failures per client, even for the right key afterwards', async () => {
    const limiter = new FailLimiter(3, 60_000);
    const b = fakeBackend();
    const go = (key: string, now: number) => handleAdmin(req('overview', { key }), { MOD_SECRET: SECRET }, b, {}, { ip: '9.9.9.9', now, limiter });
    for (let i = 0; i < 3; i++) expect((await go('bad', 1000 + i)).status).toBe(401);
    const blocked = await go(SECRET, 2000);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
    // another client is unaffected, and the block lifts after the window
    expect((await handleAdmin(req('overview'), { MOD_SECRET: SECRET }, b, {}, { ip: '8.8.8.8', now: 2000, limiter })).status).toBe(200);
    expect((await go(SECRET, 1000 + 61_000)).status).toBe(200);
  });

  it('a success clears the failure count', async () => {
    const limiter = new FailLimiter(3, 60_000);
    const go = (key: string) => handleAdmin(req('overview', { key }), { MOD_SECRET: SECRET }, fakeBackend(), {}, { ip: '7.7.7.7', now: 5, limiter });
    await go('bad'); await go('bad');
    expect((await go(SECRET)).status).toBe(200);
    await go('bad'); await go('bad');
    expect((await go(SECRET)).status).toBe(200);
  });
});

describe('admin endpoints', () => {
  it('lists: connections, rooms, queue, matches, bans, log', async () => {
    const b = fakeBackend();
    expect(((await (await call(req('connections'), b)).json()) as { connections: unknown[] }).connections).toHaveLength(1);
    expect(((await (await call(req('rooms'), b)).json()) as { rooms: unknown[] }).rooms).toHaveLength(1);
    expect(((await (await call(req('queue'), b)).json()) as { queue: unknown[] }).queue).toHaveLength(1);
    expect(((await (await call(req('matches'), b)).json()) as { matches: unknown[] }).matches).toHaveLength(1);
    expect(((await (await call(req('bans'), b)).json()) as { bans: unknown[] }).bans).toEqual([]);
    await call(req('log?limit=25'), b);
    expect(b.calls.find(([n]) => n === 'log')?.[1]).toBe(25);
  });

  it('rooms/close validates the code', async () => {
    const b = fakeBackend();
    expect((await call(req('rooms/close', { method: 'POST', body: { code: 'abc23' } }), b)).status).toBe(200);
    expect(b.calls.find(([n]) => n === 'closeRoom')?.[1]).toBe('ABC23');
    expect((await call(req('rooms/close', { method: 'POST', body: { code: 'OOOOO' } }), b)).status).toBe(400);
    expect((await call(req('rooms/close', { method: 'POST', body: {} }), b)).status).toBe(400);
  });

  it('rooms/close returns 404 when the room is gone', async () => {
    const b = fakeBackend();
    b.closeRoom = async () => ({ closed: false });
    expect((await call(req('rooms/close', { method: 'POST', body: { code: 'ABC23' } }), b)).status).toBe(404);
  });

  it('queue/clear accepts a cid or stale:true', async () => {
    const b = fakeBackend();
    expect((await call(req('queue/clear', { method: 'POST', body: { stale: true } }), b)).status).toBe(200);
    expect(b.calls.find(([n]) => n === 'clearQueue')?.[1]).toEqual({ stale: true });
    expect((await call(req('queue/clear', { method: 'POST', body: { cid: 'ABCD1234' } }), b)).status).toBe(200);
    expect(b.calls.filter(([n]) => n === 'clearQueue')[1][1]).toEqual({ cid: 'abcd1234' });
    expect((await call(req('queue/clear', { method: 'POST', body: { cid: 'zz' } }), b)).status).toBe(400);
    expect((await call(req('queue/clear', { method: 'POST', body: {} }), b)).status).toBe(400);
  });

  it('matches/close validates the room id', async () => {
    const b = fakeBackend();
    expect((await call(req('matches/close', { method: 'POST', body: { room: 'r'.repeat(32) } }), b)).status).toBe(200);
    expect((await call(req('matches/close', { method: 'POST', body: { room: 'bad room!' } }), b)).status).toBe(400);
  });

  it('bans: add (ip or hash), validation, remove', async () => {
    const b = fakeBackend();
    const ok = await call(req('bans', { method: 'POST', body: { target: '203.0.113.7', reason: ' spam ', durationMinutes: 60 } }), b);
    expect(ok.status).toBe(200);
    expect(b.calls.find(([n]) => n === 'addBan')?.[1]).toEqual({ target: { kind: 'ip', value: '203.0.113.7' }, reason: 'spam', durationMinutes: 60 });
    // permanent when no duration
    await call(req('bans', { method: 'POST', body: { target: 'a'.repeat(64) } }), b);
    expect(b.calls.filter(([n]) => n === 'addBan')[1][1]).toEqual({ target: { kind: 'hash', value: 'a'.repeat(64) }, reason: '', durationMinutes: null });
    expect((await call(req('bans', { method: 'POST', body: { target: 'not an ip' } }), b)).status).toBe(400);
    expect((await call(req('bans', { method: 'POST', body: { target: '1.2.3.4', durationMinutes: -1 } }), b)).status).toBe(400);
    expect((await call(req('bans', { method: 'POST', body: { target: '1.2.3.4', reason: 'x'.repeat(500) } }), b)).status).toBe(400);
    expect((await call(req('bans/remove', { method: 'POST', body: { key: 'k'.repeat(64) } }), b)).status).toBe(400); // not hex
    expect((await call(req('bans/remove', { method: 'POST', body: { key: 'a'.repeat(64) } }), b)).status).toBe(200);
  });

  it('bans: backend errors surface as 400 with a code', async () => {
    const b = fakeBackend();
    b.addBan = async () => ({ ok: false, error: 'unknown_hash' });
    const res = await call(req('bans', { method: 'POST', body: { target: 'abcdef0123' } }), b);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('unknown_hash');
  });

  it('maintenance: toggles with a message', async () => {
    const b = fakeBackend();
    const res = await call(req('maintenance', { method: 'POST', body: { on: true, message: 'Back at 5' } }), b);
    expect(res.status).toBe(200);
    expect(b.calls.find(([n]) => n === 'setMaintenance')?.[1]).toEqual({ on: true, message: 'Back at 5' });
    expect((await call(req('maintenance', { method: 'POST', body: { on: 'yes' } }), b)).status).toBe(400);
  });

  it('rejects unknown paths, wrong methods and bad bodies', async () => {
    expect((await call(req('nope'))).status).toBe(404);
    expect((await call(req('overview', { method: 'POST', body: {} }))).status).toBe(405);
    expect((await call(req('rooms/close'))).status).toBe(405);
    const bad = new Request(url('bans'), { method: 'POST', headers: { Authorization: `Bearer ${SECRET}` }, body: '{not json' });
    expect((await call(bad)).status).toBe(400);
  });
});

describe('admin CORS', () => {
  it('allows POST + Authorization for admin routes only, with the same origin allow-list', () => {
    const admin = adminCorsHeaders('https://neonbreaker.xyz');
    expect(admin['Access-Control-Allow-Methods']).toBe('GET, POST, OPTIONS');
    expect(admin['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(admin['Access-Control-Allow-Origin']).toBe('https://neonbreaker.xyz');
    const normal = corsHeaders('https://neonbreaker.xyz');
    expect(normal['Access-Control-Allow-Methods']).toBe('GET, OPTIONS');
    expect(normal['Access-Control-Allow-Headers']).toBe('Content-Type');
    expect(adminCorsHeaders('https://evil.example')['Access-Control-Allow-Origin']).toBeUndefined();
    expect(adminCorsHeaders('https://kungfudoom.github.io')['Access-Control-Allow-Origin']).toBe('https://kungfudoom.github.io');
  });
});

describe('ModStore', () => {
  it('hashes IPs with a salt and never stores the raw address', async () => {
    const sql = memorySql();
    const mod = new ModStore(sql);
    const salt = mod.salt(() => 'salt-one');
    expect(mod.salt(() => 'ignored')).toBe('salt-one'); // generated once
    const h = await hashIp(salt, '203.0.113.7');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(await hashIp(salt, ' 203.0.113.7 '));
    expect(h).not.toBe(await hashIp('salt-two', '203.0.113.7'));
    mod.addBan(h, 'spam', 1000, null);
    mod.log(1000, 'ban.add', h.slice(0, 12), 'permanent: spam');
    const dump = JSON.stringify(['bans', 'settings', 'mod_log', 'matches', 'queue'].map((t) => {
      try { return sql.exec(`SELECT * FROM ${t}`).toArray(); } catch { return []; }
    }));
    expect(dump).not.toContain('203.0.113.7');
  });

  it('timed bans expire and are cleaned; permanent ones stay', () => {
    const mod = new ModStore(memorySql());
    mod.addBan('a'.repeat(64), 'r', 0, 5000);
    mod.addBan('b'.repeat(64), 'r', 0, null);
    expect(mod.isBanned('a'.repeat(64), 4999)).toBe(true);
    expect(mod.isBanned('a'.repeat(64), 5000)).toBe(false);
    expect(mod.banCount(6000)).toBe(1);
    expect(mod.listBans(6000).map((b) => b.key)).toEqual(['b'.repeat(64)]);
    expect(mod.isBanned('b'.repeat(64), 1e12)).toBe(true);
    expect(mod.isBanned(null, 0)).toBe(false);
    expect(mod.removeBan('b'.repeat(64))).toBe(true);
    expect(mod.removeBan('b'.repeat(64))).toBe(false);
  });

  it('persists maintenance and keeps a bounded audit log, newest first', () => {
    const mod = new ModStore(memorySql());
    expect(mod.maintenance()).toEqual({ on: false, message: '' });
    mod.setMaintenance(true, 'brb');
    expect(mod.maintenance()).toEqual({ on: true, message: 'brb' });
    for (let i = 0; i < 520; i++) mod.log(i, 'room.close', `R${i}`);
    const all = mod.recentLog(1000);
    expect(all).toHaveLength(500);
    expect(all[0].target).toBe('R519');
    expect(mod.recentLog(3).map((e) => e.target)).toEqual(['R519', 'R518', 'R517']);
  });

  it('tracks active matches', () => {
    const mod = new ModStore(memorySql());
    mod.addMatch('room1', true, 10);
    mod.addMatch('room2', false, 20);
    expect(mod.matchRows().map((m) => [m.room, m.friend])).toEqual([['room2', false], ['room1', true]]);
    mod.removeMatch('room1');
    mod.pruneMatchesOlderThan(100);
    expect(mod.matchRows()).toEqual([]);
  });
});

describe('admission gate', () => {
  it('refuses banned clients on every gated action and on socket admission', () => {
    const mod = new ModStore(memorySql());
    mod.addBan('h'.repeat(64), 'r', 0, null);
    for (const a of ['q_join', 'room_create', 'room_join']) {
      expect(gateLobbyAction(mod, 'h'.repeat(64), a, 1)?.code).toBe('banned');
      expect(gateLobbyAction(mod, 'g'.repeat(64), a, 1)).toBeNull();
    }
    expect(gateLobbyAction(mod, 'h'.repeat(64), 'q_leave', 1)).toBeNull(); // leaving is always allowed
    expect(banRefusal(mod, 'h'.repeat(64), 1)?.code).toBe('banned');
    expect(banRefusal(mod, null, 1)).toBeNull();
  });

  it('refuses new play during maintenance with the custom or default message, and lets people leave', () => {
    const mod = new ModStore(memorySql());
    mod.setMaintenance(true, '');
    expect(gateLobbyAction(mod, null, 'q_join', 1)).toEqual({ code: 'maintenance', msg: 'Online play is paused for maintenance.' });
    mod.setMaintenance(true, 'Back at 5');
    expect(gateLobbyAction(mod, null, 'room_create', 1)?.msg).toBe('Back at 5');
    expect(gateLobbyAction(mod, null, 'room_cancel', 1)).toBeNull();
    mod.setMaintenance(false, '');
    expect(gateLobbyAction(mod, null, 'q_join', 1)).toBeNull();
  });

  it('an expired ban no longer blocks', () => {
    const mod = new ModStore(memorySql());
    mod.addBan('h'.repeat(64), 'r', 0, 100);
    expect(gateLobbyAction(mod, 'h'.repeat(64), 'q_join', 99)?.code).toBe('banned');
    expect(gateLobbyAction(mod, 'h'.repeat(64), 'q_join', 100)).toBeNull();
  });
});
