// SQLite persistence for the Lobby DO: the Quick Match queue and open room codes. Nothing else is stored:
// no accounts, no player ids, no match history. Takes a minimal SqlLike so it runs on Durable Object
// SqlStorage in production and node:sqlite in tests.

import type { QueueEntry } from '../../src/multiplayer/shared/matchmaking';

export interface SqlLike {
  exec(query: string, ...bindings: unknown[]): { toArray(): Array<Record<string, unknown>> };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS queue (cid TEXT PRIMARY KEY, since INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, host_cid TEXT NOT NULL, created INTEGER NOT NULL)`,
];

export const ROOM_TTL_MS = 10 * 60 * 1000;

const num = (v: unknown): number => Number(v ?? 0);

export class Store {
  constructor(private readonly sql: SqlLike) {
    for (const s of SCHEMA) sql.exec(s);
  }

  // ----- queue -----
  enqueue(e: QueueEntry): void {
    this.sql.exec('INSERT OR REPLACE INTO queue (cid, since) VALUES (?, ?)', e.cid, e.since);
  }
  dequeue(cid: string): boolean {
    const had = this.sql.exec('SELECT 1 AS x FROM queue WHERE cid = ?', cid).toArray().length > 0;
    this.sql.exec('DELETE FROM queue WHERE cid = ?', cid);
    return had;
  }
  queueEntries(): QueueEntry[] {
    return this.sql.exec('SELECT cid, since FROM queue').toArray().map((r) => ({ cid: String(r.cid), since: num(r.since) }));
  }

  // ----- rooms -----
  createRoom(code: string, hostCid: string, now: number): boolean {
    if (this.sql.exec('SELECT 1 AS x FROM rooms WHERE code = ?', code).toArray().length > 0) return false;
    this.sql.exec('INSERT INTO rooms (code, host_cid, created) VALUES (?, ?, ?)', code, hostCid, now);
    return true;
  }
  getRoom(code: string): { code: string; hostCid: string; created: number } | null {
    const r = this.sql.exec('SELECT code, host_cid, created FROM rooms WHERE code = ?', code).toArray()[0];
    return r ? { code: String(r.code), hostCid: String(r.host_cid), created: num(r.created) } : null;
  }
  roomOf(hostCid: string): string | null {
    const r = this.sql.exec('SELECT code FROM rooms WHERE host_cid = ?', hostCid).toArray()[0];
    return r ? String(r.code) : null;
  }
  deleteRoom(code: string): void {
    this.sql.exec('DELETE FROM rooms WHERE code = ?', code);
  }
  expiredRooms(now: number): Array<{ code: string; hostCid: string }> {
    return this.sql.exec('SELECT code, host_cid FROM rooms WHERE created < ?', now - ROOM_TTL_MS).toArray().map((r) => ({
      code: String(r.code), hostCid: String(r.host_cid),
    }));
  }
  /** Rooms that have not passed their TTL yet (an expired one may linger until the next alarm). */
  openRooms(now: number): Array<{ code: string; hostCid: string; created: number }> {
    return this.sql.exec('SELECT code, host_cid, created FROM rooms WHERE created >= ? ORDER BY created DESC', now - ROOM_TTL_MS).toArray().map((r) => ({
      code: String(r.code), hostCid: String(r.host_cid), created: num(r.created),
    }));
  }
  oldestRoomCreated(): number | null {
    const r = this.sql.exec('SELECT MIN(created) AS c FROM rooms').toArray()[0];
    return r && r.c != null ? num(r.c) : null;
  }
}
