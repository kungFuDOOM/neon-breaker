// SQLite persistence for moderation (lives in the Lobby DO next to the queue/rooms tables): bans keyed by a salted
// hash of the client IP (raw IPs are never stored), settings (maintenance + the hash salt), an audit log and the
// list of matches the lobby created. Takes the same minimal SqlLike as store.ts so it runs on node:sqlite in tests.

import type { BanInfo, LogEntry } from '../../../src/multiplayer/shared/adminTypes';
import type { SqlLike } from '../store';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS bans (key TEXT PRIMARY KEY, reason TEXT NOT NULL, created INTEGER NOT NULL, until INTEGER)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mod_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS matches (room TEXT PRIMARY KEY, friend INTEGER NOT NULL, created INTEGER NOT NULL)`,
];

export const LOG_KEEP = 500;
const num = (v: unknown): number => Number(v ?? 0);

/** Salted SHA-256 of an IP, hex. The only form in which an address is ever kept (and only in the ban table / socket attachment). */
export async function hashIp(salt: string, ip: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${ip.trim().toLowerCase()}`);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class ModStore {
  constructor(private readonly sql: SqlLike) {
    for (const s of SCHEMA) sql.exec(s);
  }

  // ----- settings -----
  getSetting(k: string): string | null {
    const r = this.sql.exec('SELECT v FROM settings WHERE k = ?', k).toArray()[0];
    return r ? String(r.v) : null;
  }
  setSetting(k: string, v: string): void {
    this.sql.exec('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)', k, v);
  }
  /** Stored random salt for IP hashes; generated once. `gen` supplies the random hex. */
  salt(gen: () => string): string {
    let s = this.getSetting('salt');
    if (!s) { s = gen(); this.setSetting('salt', s); }
    return s;
  }
  maintenance(): { on: boolean; message: string } {
    return { on: this.getSetting('maintenance') === '1', message: this.getSetting('maintenance_msg') ?? '' };
  }
  setMaintenance(on: boolean, message: string): void {
    this.setSetting('maintenance', on ? '1' : '0');
    this.setSetting('maintenance_msg', message);
  }

  // ----- bans -----
  addBan(key: string, reason: string, now: number, until: number | null): void {
    this.sql.exec('INSERT OR REPLACE INTO bans (key, reason, created, until) VALUES (?, ?, ?, ?)', key, reason, now, until);
  }
  removeBan(key: string): boolean {
    const had = this.sql.exec('SELECT 1 AS x FROM bans WHERE key = ?', key).toArray().length > 0;
    this.sql.exec('DELETE FROM bans WHERE key = ?', key);
    return had;
  }
  /** The active ban for this key, ignoring (and cleaning up) an expired one. */
  getBan(key: string, now: number): BanInfo | null {
    const r = this.sql.exec('SELECT key, reason, created, until FROM bans WHERE key = ?', key).toArray()[0];
    if (!r) return null;
    const until = r.until == null ? null : num(r.until);
    if (until !== null && until <= now) { this.sql.exec('DELETE FROM bans WHERE key = ?', key); return null; }
    return { key: String(r.key), reason: String(r.reason), created: num(r.created), until };
  }
  isBanned(key: string | null | undefined, now: number): boolean {
    return !!key && this.getBan(key, now) !== null;
  }
  purgeExpiredBans(now: number): void {
    this.sql.exec('DELETE FROM bans WHERE until IS NOT NULL AND until <= ?', now);
  }
  listBans(now: number): BanInfo[] {
    this.purgeExpiredBans(now);
    return this.sql.exec('SELECT key, reason, created, until FROM bans ORDER BY created DESC').toArray().map((r) => ({
      key: String(r.key), reason: String(r.reason), created: num(r.created), until: r.until == null ? null : num(r.until),
    }));
  }
  banCount(now: number): number {
    this.purgeExpiredBans(now);
    return num(this.sql.exec('SELECT COUNT(*) AS n FROM bans').toArray()[0]?.n);
  }

  // ----- audit log -----
  log(now: number, action: string, target: string, detail = ''): void {
    this.sql.exec('INSERT INTO mod_log (at, action, target, detail) VALUES (?, ?, ?, ?)', now, action, target, detail);
    this.sql.exec('DELETE FROM mod_log WHERE id <= (SELECT MAX(id) FROM mod_log) - ?', LOG_KEEP);
  }
  recentLog(limit: number): LogEntry[] {
    const n = Math.max(1, Math.min(LOG_KEEP, Math.floor(limit) || 50));
    return this.sql.exec('SELECT id, at, action, target, detail FROM mod_log ORDER BY id DESC LIMIT ?', n).toArray().map((r) => ({
      id: num(r.id), at: num(r.at), action: String(r.action), target: String(r.target), detail: String(r.detail),
    }));
  }

  // ----- active matches (recorded by the lobby when it creates them) -----
  addMatch(room: string, friend: boolean, now: number): void {
    this.sql.exec('INSERT OR REPLACE INTO matches (room, friend, created) VALUES (?, ?, ?)', room, friend ? 1 : 0, now);
  }
  removeMatch(room: string): void {
    this.sql.exec('DELETE FROM matches WHERE room = ?', room);
  }
  matchRows(): Array<{ room: string; friend: boolean; created: number }> {
    return this.sql.exec('SELECT room, friend, created FROM matches ORDER BY created DESC LIMIT 100').toArray().map((r) => ({
      room: String(r.room), friend: num(r.friend) === 1, created: num(r.created),
    }));
  }
  pruneMatchesOlderThan(ts: number): void {
    this.sql.exec('DELETE FROM matches WHERE created < ?', ts);
  }
}
