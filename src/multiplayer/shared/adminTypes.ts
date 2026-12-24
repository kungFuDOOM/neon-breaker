// Types and pure helpers shared by the moderation page (src/admin) and the Worker admin API (worker/src/admin).
// Plain `type` aliases (not interfaces) so they stay serializable over Durable Object RPC.

export type ConnectionInfo = {
  cid: string; // short (8 hex)
  ipHash: string; // full salted SHA-256 hex of the client IP (never the IP itself)
  state: 'idle' | 'queued' | 'hosting';
  room: string | null; // room code when hosting
  since: number | null; // queue join / room created time
};

export type RoomInfo = { code: string; host: string; created: number };
export type QueueInfo = { cid: string; since: number; connected: boolean };
export type MatchInfo = { room: string; short: string; friend: boolean; created: number; phase: string; players: number };
export type BanInfo = { key: string; reason: string; created: number; until: number | null };
export type LogEntry = { id: number; at: number; action: string; target: string; detail: string };

export type Overview = {
  maintenance: { on: boolean; message: string };
  counts: { sockets: number; queue: number; rooms: number; matches: number; bans: number };
  log: LogEntry[];
};

export type BanTarget = { kind: 'ip' | 'hash'; value: string };

export const BAN_DURATIONS: Array<{ label: string; minutes: number | null }> = [
  { label: '1 hour', minutes: 60 },
  { label: '24 hours', minutes: 24 * 60 },
  { label: '7 days', minutes: 7 * 24 * 60 },
  { label: 'Permanent', minutes: null },
];

export const MAX_BAN_MINUTES = 5 * 365 * 24 * 60;
export const MAX_REASON_LEN = 200;
export const DEFAULT_MAINTENANCE_MESSAGE = 'Online play is paused for maintenance.';

const HEX_RE = /^[0-9a-f]{8,64}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-f:.]{2,45}$/;

/** Decides whether a moderator-typed target is a raw IP or an ip-hash (full or prefix) from the live list. */
export function classifyTarget(raw: string): BanTarget | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  const m4 = IPV4_RE.exec(v);
  if (m4) return m4.slice(1).every((n) => Number(n) <= 255) ? { kind: 'ip', value: v } : null;
  if (v.includes(':')) return IPV6_RE.test(v) && v.split(':').length >= 3 ? { kind: 'ip', value: v } : null;
  if (HEX_RE.test(v)) return { kind: 'hash', value: v };
  return null;
}

/** Validates a ban duration. undefined/null = permanent. Returns the minutes (or null) or the string 'invalid'. */
export function parseDuration(v: unknown): number | null | 'invalid' {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_BAN_MINUTES) return 'invalid';
  return v;
}
