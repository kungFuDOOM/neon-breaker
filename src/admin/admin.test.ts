import { describe, expect, it } from 'vitest';
import { BAN_DURATIONS, classifyTarget, parseDuration } from '../multiplayer/shared/adminTypes';
import { actionLabel, banUntilLabel, errorMessage, esc, fmtAge, fmtWhen, resolveApiBase, shortHash, stateLabel } from './format';
import { bansTable, logTable, matchesTable, playersTable, queueTable, roomsTable, statCards } from './views';

describe('format helpers', () => {
  it('escapes HTML', () => {
    expect(esc('<img src=x onerror="a()">&\'')).toBe('&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
    expect(esc(undefined)).toBe('');
  });

  it('formats ages', () => {
    expect(fmtAge(-5)).toBe('0s');
    expect(fmtAge(42_000)).toBe('42s');
    expect(fmtAge(185_000)).toBe('3m 05s');
    expect(fmtAge(2 * 3600_000 + 10 * 60_000)).toBe('2h 10m');
    expect(fmtAge(4 * 86400_000 + 3 * 3600_000)).toBe('4d 3h');
  });

  it('formats when', () => {
    const now = Date.UTC(2026, 11, 20, 12, 0, 0);
    expect(fmtWhen(now - 3000, now)).toBe('just now');
    expect(fmtWhen(now - 5 * 60_000, now)).toBe('5m ago');
    expect(fmtWhen(now - 3 * 3600_000, now)).toBe('3h ago');
    expect(fmtWhen(Date.UTC(2026, 10, 1, 8, 30), now)).toBe('2026-11-01 08:30 UTC');
  });

  it('labels ban expiry', () => {
    expect(banUntilLabel({ until: null }, 1000)).toBe('Permanent');
    expect(banUntilLabel({ until: 500 }, 1000)).toBe('Expired');
    expect(banUntilLabel({ until: 1000 + 90_000 }, 1000)).toBe('in 1m 30s');
  });

  it('shortens hashes and labels states', () => {
    expect(shortHash('abcdef0123456789abcdef')).toBe('abcdef012345');
    expect(shortHash('')).toBe('unknown');
    expect(stateLabel('hosting', 'ABC23')).toBe('hosting ABC23');
    expect(stateLabel('queued', null)).toBe('in queue');
    expect(stateLabel('idle', null)).toBe('idle');
    expect(actionLabel('ban.add')).toBe('Banned');
    expect(actionLabel('weird.thing')).toBe('weird.thing');
  });

  it('maps errors to readable text', () => {
    expect(errorMessage('unauthorized')).toMatch(/not valid/);
    expect(errorMessage('mod_not_configured')).toMatch(/MOD_SECRET/);
    expect(errorMessage(undefined, 0)).toMatch(/Could not reach/);
    expect(errorMessage('boom', 500)).toBe('Something went wrong (boom).');
  });
});

describe('resolveApiBase', () => {
  it('derives https from the configured wss url', () => {
    expect(resolveApiBase('wss://nb.example.workers.dev', null, false)).toBe('https://nb.example.workers.dev');
  });
  it('returns null when unconfigured or insecure in production', () => {
    expect(resolveApiBase('', null, false)).toBeNull();
    expect(resolveApiBase(undefined, null, false)).toBeNull();
    expect(resolveApiBase('ws://localhost:8787', null, false)).toBeNull();
  });
  it('honours the ?api= override in dev builds only', () => {
    expect(resolveApiBase('wss://nb.example.workers.dev', 'http://localhost:8787', true)).toBe('http://localhost:8787');
    expect(resolveApiBase('wss://nb.example.workers.dev', 'http://localhost:8787', false)).toBe('https://nb.example.workers.dev');
    expect(resolveApiBase('', 'http://localhost:8787', true)).toBe('http://localhost:8787');
  });
});

describe('ban target and duration parsing', () => {
  it('classifies IPs and hashes', () => {
    expect(classifyTarget(' 203.0.113.7 ')).toEqual({ kind: 'ip', value: '203.0.113.7' });
    expect(classifyTarget('2001:DB8::1')).toEqual({ kind: 'ip', value: '2001:db8::1' });
    expect(classifyTarget('a'.repeat(64))).toEqual({ kind: 'hash', value: 'a'.repeat(64) });
    expect(classifyTarget('0123abcd9f')).toEqual({ kind: 'hash', value: '0123abcd9f' });
  });
  it('rejects junk', () => {
    for (const bad of ['', 'hello', '999.1.1.1', '1.2.3', 'abc', '<script>']) expect(classifyTarget(bad)).toBeNull();
  });
  it('validates durations', () => {
    expect(parseDuration(undefined)).toBeNull();
    expect(parseDuration(null)).toBeNull();
    expect(parseDuration(60)).toBe(60);
    for (const bad of [0, -5, 1.5, '60', 1e9, NaN]) expect(parseDuration(bad)).toBe('invalid');
    expect(BAN_DURATIONS.map((d) => d.minutes)).toEqual([60, 1440, 10080, null]);
  });
});

describe('views', () => {
  const now = 1_000_000;
  it('renders stat cards with the paused state', () => {
    const html = statCards({ maintenance: { on: true, message: '' }, counts: { sockets: 3, queue: 1, rooms: 2, matches: 4, bans: 5 }, log: [] });
    expect(html).toContain('PAUSED');
    expect(html).toContain('Active matches');
    expect(html).toContain('>5<');
  });

  it('shows empty states', () => {
    for (const html of [playersTable([], now), roomsTable([], now), queueTable([], now), matchesTable([], now), bansTable([], now), logTable([], now)]) {
      expect(html).toContain('class="empty"');
    }
  });

  it('renders players with a ban button carrying the full hash', () => {
    const hash = 'f'.repeat(64);
    const html = playersTable([{ cid: 'abcd1234', ipHash: hash, state: 'hosting', room: 'ABC23', since: now - 5000 }], now);
    expect(html).toContain('hosting ABC23');
    expect(html).toContain(`data-id="${hash}"`);
    expect(html).toContain('data-act="ban-hash"');
  });

  it('escapes moderator-visible free text (ban reasons, log details)', () => {
    const bans = bansTable([{ key: 'a'.repeat(64), reason: '<b>x</b>', created: now, until: null }], now);
    expect(bans).not.toContain('<b>x</b>');
    expect(bans).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(bans).toContain('Permanent');
    const log = logTable([{ id: 1, at: now, action: 'ban.add', target: '<t>', detail: '"q"' }], now);
    expect(log).toContain('&lt;t&gt;');
    expect(log).toContain('&quot;q&quot;');
  });

  it('renders rooms, queue and matches actions', () => {
    expect(roomsTable([{ code: 'ABC23', host: 'h1', created: now - 1000 }], now)).toContain('data-act="close-room"');
    expect(queueTable([{ cid: 'c1', since: now - 1000, connected: false }], now)).toContain('gone');
    const m = matchesTable([{ room: 'r'.repeat(32), short: 'rrrrrrrr', friend: true, created: now - 1000, phase: 'playing', players: 2 }], now);
    expect(m).toContain('friend room');
    expect(m).toContain('2/2');
    expect(m).toContain('data-act="close-match"');
  });
});
