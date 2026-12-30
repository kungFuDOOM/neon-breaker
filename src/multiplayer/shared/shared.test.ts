import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from '../../engine/fighters';
import { STAGE_LIST } from '../../engine/stages';
import { findPairs, isExpired, QUEUE_TIMEOUT_MS, type QueueEntry } from './matchmaking';
import {
  decodeLobbyClient, decodeMatchClient, INPUT_BITS, MAX_LOBBY_MESSAGE, packInput, unpackInput,
} from './protocol';
import { generateRoomCode, isValidRoomCode, parseRoomCode, ROOM_CODE_ALPHABET } from './roomCode';
import { isOnlineFighter, ONLINE_FIGHTERS, ONLINE_STAGES } from './roster';
import { resolveServer } from '../config';

describe('roster ids match the engine', () => {
  it('fighters exclude Kurogane online while keeping him in local ROSTER_ORDER', () => {
    expect(ROSTER_ORDER).toContain('kurogane');
    expect(ONLINE_FIGHTERS).not.toContain('kurogane');
    expect(isOnlineFighter('kurogane')).toBe(false);
    expect([...ONLINE_FIGHTERS].sort()).toEqual(
      ROSTER_ORDER.filter((id) => id !== 'kurogane').sort(),
    );
    expect([...ONLINE_STAGES].sort()).toEqual(STAGE_LIST.map((s) => s.id).sort());
  });
});

describe('room codes', () => {
  it('excludes ambiguous characters', () => {
    for (const c of '01OIL') expect(ROOM_CODE_ALPHABET.includes(c)).toBe(false);
  });
  it('generates valid codes', () => {
    for (let i = 0; i < 200; i++) expect(isValidRoomCode(generateRoomCode((m) => Math.floor(Math.random() * m)))).toBe(true);
  });
  it('parses case-insensitively and strips separators', () => {
    expect(parseRoomCode(' ab-c 23 ')).toBe('ABC23');
    expect(parseRoomCode('abc2')).toBeNull();
    expect(parseRoomCode('ABC0O')).toBeNull();
    expect(parseRoomCode('ABC23X')).toBeNull();
  });
});

describe('matchmaking', () => {
  const e = (cid: string, since: number): QueueEntry => ({ cid, since });
  it('pairs the longest waiters first, two at a time', () => {
    const pairs = findPairs([e('c', 3), e('a', 1), e('d', 4), e('b', 2), e('x', 5)]);
    expect(pairs.map(([p, q]) => [p.cid, q.cid])).toEqual([['a', 'b'], ['c', 'd']]);
    expect(findPairs([e('a', 1)])).toEqual([]);
  });
  it('expires old entries', () => {
    expect(isExpired(e('a', 0), QUEUE_TIMEOUT_MS)).toBe(true);
    expect(isExpired(e('a', 0), QUEUE_TIMEOUT_MS - 1)).toBe(false);
  });
});

describe('protocol validation', () => {
  it('accepts a valid lobby hello', () => {
    expect(decodeLobbyClient(JSON.stringify({ t: 'hello', v: 1 }))).toMatchObject({ ok: true, msg: { t: 'hello' } });
    expect(decodeLobbyClient(JSON.stringify({ t: 'q_join' }))).toMatchObject({ ok: true, msg: { t: 'q_join' } });
  });
  it('rejects bad version, json, size and unknown types', () => {
    const bad = (o: object) => decodeLobbyClient(JSON.stringify(o));
    expect(bad({ t: 'hello', v: 99 })).toMatchObject({ ok: false, code: 'bad_version' });
    expect(decodeLobbyClient('{not json')).toMatchObject({ ok: false, code: 'bad_message' });
    expect(decodeLobbyClient('x'.repeat(MAX_LOBBY_MESSAGE + 1))).toMatchObject({ ok: false, code: 'too_large' });
    expect(bad({ t: 'set_handle', handle: 'abc' })).toMatchObject({ ok: false });
    expect(bad({ t: 'drop_tables' })).toMatchObject({ ok: false });
    expect(decodeLobbyClient(new ArrayBuffer(4))).toMatchObject({ ok: false });
  });
  it('normalises and validates room codes', () => {
    expect(decodeLobbyClient(JSON.stringify({ t: 'room_join', code: 'abc-23' }))).toMatchObject({ ok: true, msg: { code: 'ABC23' } });
    expect(decodeLobbyClient(JSON.stringify({ t: 'room_join', code: 'ABCO1' }))).toMatchObject({ ok: false, code: 'bad_code' });
  });
  it('validates match messages', () => {
    const d = (o: object) => decodeMatchClient(JSON.stringify(o));
    expect(d({ t: 'in', f: 10, m: 5 })).toMatchObject({ ok: true });
    expect(d({ t: 'in', f: -1, m: 5 }).ok).toBe(false);
    expect(d({ t: 'in', f: 1.5, m: 5 }).ok).toBe(false);
    expect(d({ t: 'in', f: 1, m: 1 << 12 }).ok).toBe(false);
    expect(d({ t: 'pick', fighter: 'kael', stage: 'neon_rooftop' }).ok).toBe(true);
    expect(d({ t: 'pick', fighter: 'volt', stage: 'voltaic_turbine' }).ok).toBe(true);
    expect(d({ t: 'pick', fighter: 'hana', stage: 'glacier_sanctum' }).ok).toBe(true);
    expect(d({ t: 'pick', fighter: 'rexx', stage: 'kyoto_night_market' }).ok).toBe(true);
    expect(d({ t: 'pick', fighter: 'kurogane', stage: 'neon_rooftop' }).ok).toBe(false);
    expect(d({ t: 'pick', fighter: 'hax', stage: 'neon_rooftop' }).ok).toBe(false);
    expect(d({ t: 'result', w: 0, r: [2, 1], fr: 3000 }).ok).toBe(true);
    expect(d({ t: 'result', w: 2, r: [2, 1], fr: 3000 }).ok).toBe(false);
    expect(d({ t: 'result', w: 0, r: [9, 1], fr: 3000 }).ok).toBe(false);
    expect(d({ t: 'inlog', c: [[1, 2], [5, 0]], u: 9 }).ok).toBe(true);
    expect(d({ t: 'inlog', c: [[1]], u: 9 }).ok).toBe(false);
    expect(d({ t: 'mhello', v: 1, room: 'r'.repeat(32), ticket: 't'.repeat(32) }).ok).toBe(true);
    expect(d({ t: 'mhello', v: 1, room: 'r'.repeat(32), ticket: 'x' }).ok).toBe(false);
  });
  it('packs and unpacks input masks losslessly', () => {
    const input: Record<string, boolean> = {};
    INPUT_BITS.forEach((b, i) => { input[b] = i % 2 === 0; });
    expect(unpackInput(packInput(input))).toEqual(input);
    expect(packInput({})).toBe(0);
  });
});

describe('server url resolution', () => {
  it('rejects unset and insecure production urls', () => {
    expect(resolveServer(undefined, { allowInsecure: false })).toBeNull();
    expect(resolveServer('', { allowInsecure: false })).toBeNull();
    expect(resolveServer('ws://example.com', { allowInsecure: false })).toBeNull();
    expect(resolveServer('not a url', { allowInsecure: true })).toBeNull();
    expect(resolveServer('javascript:alert(1)', { allowInsecure: true })).toBeNull();
  });
  it('derives ws and http bases', () => {
    expect(resolveServer('wss://x.workers.dev/', { allowInsecure: false })).toEqual({ ws: 'wss://x.workers.dev', http: 'https://x.workers.dev' });
    expect(resolveServer('https://x.workers.dev', { allowInsecure: false })?.ws).toBe('wss://x.workers.dev');
    expect(resolveServer('ws://localhost:8787', { allowInsecure: true })).toEqual({ ws: 'ws://localhost:8787', http: 'http://localhost:8787' });
  });
});
