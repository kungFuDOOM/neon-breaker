// Wire protocol between the NEON BREAKER client and the Cloudflare worker.
// JSON text frames, `t` = message type. Everything is validated on receipt (both directions).
// Lobby socket: /ws/lobby  (quick-match queue, room codes)   Match socket: /ws/match/<room>  (1v1 relay)

import { isValidRoomCode } from './roomCode';
import { isOnlineFighter, isOnlineStage } from './roster';

export const PROTOCOL_VERSION = 1;

/** Max accepted frame size in bytes/chars per socket kind. `inlog` resync frames are the only big ones. */
export const MAX_LOBBY_MESSAGE = 1024;
export const MAX_MATCH_MESSAGE = 16 * 1024;

export type Slot = 0 | 1;

// ---------- input mask ----------
export const INPUT_BITS = ['left', 'right', 'up', 'down', 'light', 'heavy', 'kick', 'special1', 'special2', 'super', 'throwBtn', 'exBtn'] as const;
export type InputBit = (typeof INPUT_BITS)[number];
export const INPUT_MASK_MAX = (1 << INPUT_BITS.length) - 1;

export function packInput(input: Partial<Record<InputBit, boolean | undefined>>): number {
  let m = 0;
  for (let i = 0; i < INPUT_BITS.length; i++) if (input[INPUT_BITS[i]]) m |= 1 << i;
  return m;
}
export function unpackInput(mask: number): Record<InputBit, boolean> {
  const out = {} as Record<InputBit, boolean>;
  for (let i = 0; i < INPUT_BITS.length; i++) out[INPUT_BITS[i]] = (mask & (1 << i)) !== 0;
  return out;
}

// ---------- client -> server ----------
export type LobbyClientMsg =
  | { t: 'hello'; v: number }
  | { t: 'q_join' }
  | { t: 'q_leave' }
  | { t: 'room_create' }
  | { t: 'room_join'; code: string }
  | { t: 'room_cancel' };

export type MatchClientMsg =
  | { t: 'mhello'; v: number; room: string; ticket: string }
  | { t: 'pick'; fighter: string; stage: string }
  | { t: 'in'; f: number; m: number }
  | { t: 'hb'; u: number }
  | { t: 'ck'; f: number; h: number }
  | { t: 'need'; from: number }
  | { t: 'inlog'; c: Array<[number, number]>; u: number }
  | { t: 'result'; w: Slot; r: [number, number]; fr: number }
  | { t: 'rematch'; yes: boolean }
  | { t: 'desync'; f: number }
  | { t: 'leave' };

// ---------- server -> client ----------
export type LobbyServerMsg =
  | { t: 'hello_ok' }
  | { t: 'queued'; timeoutMs: number }
  | { t: 'queue_left' }
  | { t: 'queue_timeout' }
  | { t: 'room_created'; code: string; ttlMs: number }
  | { t: 'room_closed'; reason: 'expired' | 'cancelled' | 'closed_by_mod' }
  | { t: 'matched'; room: string; ticket: string; slot: Slot; friend: boolean }
  | { t: 'error'; code: ErrorCode; msg: string };

export type ErrorCode =
  | 'bad_message'
  | 'bad_version'
  | 'bad_ticket'
  | 'bad_code'
  | 'no_room'
  | 'room_full'
  | 'own_room'
  | 'busy'
  | 'rate_limited'
  | 'too_large'
  | 'not_ready'
  | 'banned'
  | 'maintenance'
  | 'removed_by_mod'
  | 'internal';

export type MatchPhase = 'waiting' | 'select' | 'countdown' | 'playing' | 'results' | 'closed';

export type MatchServerMsg =
  | { t: 'welcome'; slot: Slot; phase: MatchPhase; deadline: number; game: number; friend: boolean }
  | { t: 'opp_here' }
  | { t: 'select'; deadline: number }
  | { t: 'opp_picked' }
  | { t: 'start'; game: number; fighters: [string, string]; stage: string; countdownMs: number }
  | { t: 'opp_disc'; graceMs: number }
  | { t: 'opp_back' }
  | { t: 'final'; game: number; winner: Slot | -1; reason: FinalReason }
  | { t: 'rematch_state'; mine: boolean; opp: boolean; deadline: number }
  | { t: 'closed'; reason: CloseReason }
  | { t: 'error'; code: ErrorCode; msg: string }
  // relayed verbatim from the opponent:
  | { t: 'in'; f: number; m: number }
  | { t: 'hb'; u: number }
  | { t: 'ck'; f: number; h: number }
  | { t: 'need'; from: number }
  | { t: 'inlog'; c: Array<[number, number]>; u: number };

export type FinalReason = 'ko' | 'forfeit' | 'void';
export type CloseReason = 'declined' | 'timeout' | 'opponent_left' | 'no_show' | 'done' | 'error' | 'closed_by_mod';

export const RELAYED_TYPES = ['in', 'hb', 'ck', 'need', 'inlog'] as const;

// ---------- validation ----------
export interface DecodeOk<T> { ok: true; msg: T }
export interface DecodeErr { ok: false; code: ErrorCode; msg: string }
export type Decoded<T> = DecodeOk<T> | DecodeErr;

const ROOM_RE = /^[A-Za-z0-9_-]{8,40}$/;
const TICKET_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_FRAME = 60 * 60 * 20; // 20 minutes of frames: anything above is garbage

export const isRoomId = (s: unknown): s is string => typeof s === 'string' && ROOM_RE.test(s);
const isTicket = (s: unknown): s is string => typeof s === 'string' && TICKET_RE.test(s);
const isFrame = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_FRAME;
const isMask = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= INPUT_MASK_MAX;
const isSlot = (s: unknown): s is Slot => s === 0 || s === 1;

const bad = (msg = 'Malformed message'): DecodeErr => ({ ok: false, code: 'bad_message', msg });

function parseObject(raw: unknown, maxLen: number): Decoded<Record<string, unknown>> {
  if (typeof raw !== 'string') return bad('Text frames only');
  if (raw.length > maxLen) return { ok: false, code: 'too_large', msg: 'Message too large' };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return bad('Invalid JSON');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad();
  if (typeof (v as { t?: unknown }).t !== 'string') return bad();
  return { ok: true, msg: v as Record<string, unknown> };
}

export function decodeLobbyClient(raw: unknown): Decoded<LobbyClientMsg> {
  const p = parseObject(raw, MAX_LOBBY_MESSAGE);
  if (!p.ok) return p;
  const m = p.msg;
  switch (m.t) {
    case 'hello':
      if (m.v !== PROTOCOL_VERSION) return { ok: false, code: 'bad_version', msg: 'Update the game to play online.' };
      return { ok: true, msg: { t: 'hello', v: PROTOCOL_VERSION } };
    case 'q_join':
    case 'q_leave':
    case 'room_create':
    case 'room_cancel':
      return { ok: true, msg: { t: m.t } };
    case 'room_join': {
      if (typeof m.code !== 'string') return bad();
      const code = m.code.toUpperCase().replace(/[\s-]+/g, '');
      if (!isValidRoomCode(code)) return { ok: false, code: 'bad_code', msg: 'That is not a valid room code.' };
      return { ok: true, msg: { t: 'room_join', code } };
    }
    default:
      return bad('Unknown message');
  }
}

export function decodeMatchClient(raw: unknown): Decoded<MatchClientMsg> {
  const p = parseObject(raw, MAX_MATCH_MESSAGE);
  if (!p.ok) return p;
  const m = p.msg;
  switch (m.t) {
    case 'mhello':
      if (m.v !== PROTOCOL_VERSION) return { ok: false, code: 'bad_version', msg: 'Update the game to play online.' };
      if (!isRoomId(m.room) || !isTicket(m.ticket)) return { ok: false, code: 'bad_ticket', msg: 'Invalid match credentials' };
      return { ok: true, msg: { t: 'mhello', v: PROTOCOL_VERSION, room: m.room, ticket: m.ticket } };
    case 'pick':
      return isOnlineFighter(m.fighter) && isOnlineStage(m.stage)
        ? { ok: true, msg: { t: 'pick', fighter: m.fighter, stage: m.stage } }
        : bad('Unknown fighter or stage');
    case 'in':
      return isFrame(m.f) && isMask(m.m) ? { ok: true, msg: { t: 'in', f: m.f, m: m.m } } : bad();
    case 'hb':
      return isFrame(m.u) ? { ok: true, msg: { t: 'hb', u: m.u } } : bad();
    case 'ck':
      return isFrame(m.f) && Number.isInteger(m.h) && (m.h as number) >= 0 && (m.h as number) <= 0xffffffff
        ? { ok: true, msg: { t: 'ck', f: m.f, h: m.h as number } }
        : bad();
    case 'need':
      return isFrame(m.from) ? { ok: true, msg: { t: 'need', from: m.from } } : bad();
    case 'inlog': {
      if (!Array.isArray(m.c) || m.c.length > 4000 || !isFrame(m.u)) return bad();
      const c: Array<[number, number]> = [];
      for (const e of m.c) {
        if (!Array.isArray(e) || e.length !== 2 || !isFrame(e[0]) || !isMask(e[1])) return bad();
        c.push([e[0], e[1]]);
      }
      return { ok: true, msg: { t: 'inlog', c, u: m.u } };
    }
    case 'result': {
      const r = m.r;
      if (!isSlot(m.w) || !Array.isArray(r) || r.length !== 2 || !isFrame(m.fr)) return bad();
      if (!Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < 0 || r[1] < 0 || r[0] > 5 || r[1] > 5) return bad();
      return { ok: true, msg: { t: 'result', w: m.w, r: [r[0], r[1]], fr: m.fr } };
    }
    case 'rematch':
      return typeof m.yes === 'boolean' ? { ok: true, msg: { t: 'rematch', yes: m.yes } } : bad();
    case 'desync':
      return isFrame(m.f) ? { ok: true, msg: { t: 'desync', f: m.f } } : bad();
    case 'leave':
      return { ok: true, msg: { t: 'leave' } };
    default:
      return bad('Unknown message');
  }
}

/** Client-side decode of server frames. Server frames are trusted for shape but still type-checked on `t`. */
export function decodeServer<T extends { t: string }>(raw: unknown): T | null {
  if (typeof raw !== 'string' || raw.length > 64 * 1024) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && typeof v.t === 'string' ? (v as T) : null;
  } catch {
    return null;
  }
}

export const encode = (msg: object): string => JSON.stringify(msg);
