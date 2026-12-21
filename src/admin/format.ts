// Pure helpers for the moderation page (no DOM): escaping, time formatting, labels, error text, server URL.

import { resolveServer } from '../multiplayer/config';
import type { BanInfo } from '../multiplayer/shared/adminTypes';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** "42s", "3m 05s", "2h 10m", "4d 3h". */
export function fmtAge(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Relative time for log/ban rows: "just now", "5m ago", "3h ago", else an ISO-style date (UTC). */
export function fmtWhen(ts: number, now: number): string {
  const d = now - ts;
  if (d < 10_000) return 'just now';
  if (d < 24 * 3600_000) return `${fmtAge(d).split(' ')[0]} ago`;
  return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export const shortHash = (h: string, n = 12): string => (h ? h.slice(0, n) : 'unknown');

/** What the ban list shows in its "Until" column. */
export function banUntilLabel(b: Pick<BanInfo, 'until'>, now: number): string {
  if (b.until === null) return 'Permanent';
  if (b.until <= now) return 'Expired';
  return `in ${fmtAge(b.until - now)}`;
}

export function stateLabel(state: string, room: string | null): string {
  if (state === 'hosting') return room ? `hosting ${room}` : 'hosting a room';
  if (state === 'queued') return 'in queue';
  return 'idle';
}

const ACTIONS: Record<string, string> = {
  'room.close': 'Closed room',
  'queue.clear': 'Cleared queue',
  'match.close': 'Closed match',
  'ban.add': 'Banned',
  'ban.remove': 'Unbanned',
  'maintenance.on': 'Paused online play',
  'maintenance.off': 'Resumed online play',
};
export const actionLabel = (a: string): string => ACTIONS[a] ?? a;

const ERRORS: Record<string, string> = {
  unauthorized: 'That moderator key is not valid.',
  mod_not_configured: 'Moderation is not set up on the server yet (no MOD_SECRET secret).',
  too_many_attempts: 'Too many wrong keys. Wait a few minutes and try again.',
  origin_not_allowed: 'This page\u2019s address is not allowed by the server.',
  bad_target: 'Enter an IP address or the ip hash from the Players tab.',
  bad_reason: 'That reason is too long.',
  bad_duration: 'Pick a valid ban duration.',
  unknown_hash: 'No connected player or ban matches that hash.',
  ambiguous_hash: 'That hash matches more than one entry. Paste more of it.',
  not_found: 'That item no longer exists (it may have just ended).',
  bad_request: 'The server rejected that request.',
};
export function errorMessage(code: string | undefined, status = 0): string {
  if (code && ERRORS[code]) return ERRORS[code];
  if (status === 0) return 'Could not reach the server. Check the connection and try again.';
  return `Something went wrong (${code ?? status}).`;
}

/**
 * Worker base URL (https) for the admin API: derived from the build-time multiplayer URL (wss -> https). A `?api=`
 * override is honoured in dev builds only (same rule as the game's `?ws=`), so plain http://localhost works locally.
 */
export function resolveApiBase(configured: string | undefined | null, override: string | null | undefined, dev: boolean): string | null {
  const raw = dev && override ? override : configured;
  return resolveServer(raw, { allowInsecure: dev })?.http ?? null;
}
