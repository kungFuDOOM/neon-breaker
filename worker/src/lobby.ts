// LobbyDO: a single global instance ("main") that owns the Quick Match queue and room codes. Sockets are
// anonymous: each connection gets a random id that lives only as long as the socket. Durable state lives in
// SQLite (see store.ts) so the object can hibernate; an alarm runs only while someone is waiting or a room is open.

import { DurableObject } from 'cloudflare:workers';
import {
  decodeLobbyClient, encode, MAX_LOBBY_MESSAGE,
  type ErrorCode, type LobbyClientMsg, type Slot,
} from '../../src/multiplayer/shared/protocol';
import { findPairs, isExpired, QUEUE_TIMEOUT_MS } from '../../src/multiplayer/shared/matchmaking';
import { generateRoomCode } from '../../src/multiplayer/shared/roomCode';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  type BanInfo, type ConnectionInfo, type LogEntry, type MatchInfo, type Overview, type QueueInfo, type RoomInfo,
} from '../../src/multiplayer/shared/adminTypes';
import type { AddBanResult } from './admin/api';
import { banRefusal, gateLobbyAction } from './admin/gate';
import { hashIp, ModStore } from './admin/modStore';
import { IP_HEADER, type Env } from './env';
import { LOBBY_LIMIT, MAX_VIOLATIONS, TokenBucket } from './ratelimit';
import { ROOM_TTL_MS, Store } from './store';
import { randomHex, randomInt } from './util';

/** `ip` is the salted hash of the client IP (never the raw address); it lives only as long as the socket. */
interface Attachment { cid: string; ready: boolean; ip?: string | null }

const TICK_MS = 5000;

export class LobbyDO extends DurableObject<Env> {
  private store: Store;
  private mod: ModStore;
  private buckets = new WeakMap<WebSocket, TokenBucket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.store = new Store(ctx.storage.sql);
    this.mod = new ModStore(ctx.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const rawIp = request.headers.get(IP_HEADER);
    const ip = rawIp ? await hashIp(this.salt(), rawIp) : null;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ cid: randomHex(12), ready: false, ip } satisfies Attachment);
    // Banned clients get a clean 'banned' error and are disconnected right away (a bare HTTP 403 would look like an outage).
    const ban = banRefusal(this.mod, ip, Date.now());
    if (ban) {
      this.err(pair[1], ban.code, ban.msg);
      try { pair[1].close(1008, 'banned'); } catch { /* ignore */ }
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // ----- socket helpers -----
  private att(ws: WebSocket): Attachment | null {
    return ws.deserializeAttachment() as Attachment | null;
  }
  private socketFor(cid: string): WebSocket | null {
    return this.ctx.getWebSockets().find((w) => this.att(w)?.cid === cid && w.readyState === WebSocket.OPEN) ?? null;
  }
  private send(ws: WebSocket | null, msg: object): void {
    try { ws?.send(encode(msg)); } catch { /* closing */ }
  }
  private err(ws: WebSocket, code: ErrorCode, msg: string): void {
    this.send(ws, { t: 'error', code, msg });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    let b = this.buckets.get(ws);
    if (!b) { b = new TokenBucket(LOBBY_LIMIT.capacity, LOBBY_LIMIT.refillPerSec, now); this.buckets.set(ws, b); }
    if (!b.take(now)) {
      if (b.violations > MAX_VIOLATIONS) ws.close(1008, 'rate limited');
      else this.err(ws, 'rate_limited', 'Slow down');
      return;
    }
    if (typeof data !== 'string' || data.length > MAX_LOBBY_MESSAGE) { ws.close(1009, 'too large'); return; }
    const dec = decodeLobbyClient(data);
    if (!dec.ok) {
      this.err(ws, dec.code, dec.msg);
      if (dec.code === 'bad_version') ws.close(1008, 'version');
      return;
    }
    const a = this.att(ws);
    if (!a) { ws.close(1011, 'no session'); return; }
    if (dec.msg.t === 'hello') {
      if (!a.ready) { ws.serializeAttachment({ ...a, ready: true } satisfies Attachment); this.send(ws, { t: 'hello_ok' }); }
      return;
    }
    if (!a.ready) { this.err(ws, 'not_ready', 'Say hello first'); return; }
    const refusal = gateLobbyAction(this.mod, a.ip ?? null, dec.msg.t, now);
    if (refusal) {
      this.err(ws, refusal.code, refusal.msg);
      if (refusal.code === 'banned') {
        this.dropSocket(ws);
        try { ws.close(1008, 'banned'); } catch { /* ignore */ }
      }
      return;
    }
    await this.dispatch(ws, a.cid, dec.msg, now);
  }

  private async dispatch(ws: WebSocket, cid: string, msg: LobbyClientMsg, now: number): Promise<void> {
    switch (msg.t) {
      case 'q_join': {
        if (this.store.roomOf(cid)) { this.err(ws, 'busy', 'Cancel your room first.'); break; }
        this.store.enqueue({ cid, since: now });
        this.send(ws, { t: 'queued', timeoutMs: QUEUE_TIMEOUT_MS });
        await this.tryMatch();
        break;
      }
      case 'q_leave':
        this.store.dequeue(cid);
        this.send(ws, { t: 'queue_left' });
        break;
      case 'room_create': {
        this.store.dequeue(cid);
        const old = this.store.roomOf(cid);
        if (old) this.store.deleteRoom(old);
        let code = '';
        for (let i = 0; i < 8; i++) {
          const c = generateRoomCode(randomInt);
          if (this.store.createRoom(c, cid, now)) { code = c; break; }
        }
        if (!code) { this.err(ws, 'internal', 'Could not create a room, try again.'); break; }
        this.send(ws, { t: 'room_created', code, ttlMs: ROOM_TTL_MS });
        break;
      }
      case 'room_cancel': {
        const code = this.store.roomOf(cid);
        if (code) this.store.deleteRoom(code);
        this.send(ws, { t: 'room_closed', reason: 'cancelled' });
        break;
      }
      case 'room_join': {
        const room = this.store.getRoom(msg.code);
        if (!room || room.created < now - ROOM_TTL_MS) { this.err(ws, 'no_room', 'No room with that code.'); break; }
        if (room.hostCid === cid) { this.err(ws, 'own_room', 'That is your own room code.'); break; }
        if (!this.socketFor(room.hostCid)) {
          this.store.deleteRoom(room.code);
          this.err(ws, 'no_room', 'That room is no longer open.');
          break;
        }
        this.store.deleteRoom(room.code);
        this.store.dequeue(cid);
        await this.createMatch(room.hostCid, cid, true);
        break;
      }
      default:
        break;
    }
    await this.arm(now);
  }

  async webSocketClose(ws: WebSocket): Promise<void> { this.dropSocket(ws); }
  async webSocketError(ws: WebSocket): Promise<void> { this.dropSocket(ws); }

  private dropSocket(ws: WebSocket): void {
    const cid = this.att(ws)?.cid;
    if (!cid) return;
    this.store.dequeue(cid);
    const room = this.store.roomOf(cid);
    if (room) this.store.deleteRoom(room);
  }

  // ----- matchmaking -----
  private async tryMatch(): Promise<void> {
    const entries = this.store.queueEntries().filter((e) => {
      if (this.socketFor(e.cid)) return true;
      this.store.dequeue(e.cid);
      return false;
    });
    for (const [a, b] of findPairs(entries)) {
      this.store.dequeue(a.cid);
      this.store.dequeue(b.cid);
      await this.createMatch(a.cid, b.cid, false);
    }
  }

  private async createMatch(cidA: string, cidB: string, friend: boolean): Promise<void> {
    // Random slot assignment (for rooms the host is not always P1).
    const [c0, c1] = randomInt(2) === 1 ? [cidB, cidA] : [cidA, cidB];
    const room = randomHex(16);
    const startedAt = Date.now();
    const tickets: [string, string] = [randomHex(16), randomHex(16)];
    try {
      await this.env.MATCH.get(this.env.MATCH.idFromName(room)).init({ room, friend, tickets });
    } catch {
      for (const c of [c0, c1]) this.send(this.socketFor(c), { t: 'error', code: 'internal', msg: 'Could not start the match.' });
      return;
    }
    this.mod.addMatch(room, friend, startedAt);
    ([0, 1] as Slot[]).forEach((slot) => {
      this.send(this.socketFor(slot === 0 ? c0 : c1), { t: 'matched', room, ticket: tickets[slot], slot, friend });
    });
  }

  // ----- alarms -----
  private async arm(now: number): Promise<void> {
    let at: number | null = this.store.queueEntries().length ? now + TICK_MS : null;
    const oldest = this.store.oldestRoomCreated();
    if (oldest !== null) {
      const t = oldest + ROOM_TTL_MS + 1;
      at = at === null ? t : Math.min(at, t);
    }
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(at);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const e of this.store.queueEntries()) {
      if (isExpired(e, now)) {
        this.store.dequeue(e.cid);
        this.send(this.socketFor(e.cid), { t: 'queue_timeout' });
      }
    }
    for (const r of this.store.expiredRooms(now)) {
      this.store.deleteRoom(r.code);
      this.send(this.socketFor(r.hostCid), { t: 'room_closed', reason: 'expired' });
    }
    await this.tryMatch();
    await this.arm(now);
  }

  // ===== moderation (called by the Worker admin API over RPC; see admin/api.ts) =====
  private salt(): string {
    return this.mod.salt(() => randomHex(16));
  }
  private sockets(): Array<{ ws: WebSocket; a: Attachment }> {
    const out: Array<{ ws: WebSocket; a: Attachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = this.att(ws);
      if (a) out.push({ ws, a });
    }
    return out;
  }
  private audit(action: string, target: string, detail = ''): void {
    this.mod.log(Date.now(), action, target, detail);
  }

  /** Used by the Worker before forwarding a /ws/match upgrade. */
  async isIpBanned(ip: string): Promise<boolean> {
    return this.mod.isBanned(await hashIp(this.salt(), ip), Date.now());
  }

  /** MatchDO tells the lobby when a match closes. */
  async matchEnded(room: string): Promise<void> {
    this.mod.removeMatch(room);
  }

  async overview(): Promise<Overview> {
    const now = Date.now();
    const matches = await this.matches();
    const m = this.mod.maintenance();
    return {
      maintenance: { on: m.on, message: m.message },
      counts: {
        sockets: this.ctx.getWebSockets().length,
        queue: this.store.queueEntries().length,
        rooms: this.store.openRooms(now).length,
        matches: matches.length,
        bans: this.mod.banCount(now),
      },
      log: this.mod.recentLog(10),
    };
  }

  async connections(): Promise<ConnectionInfo[]> {
    const queued = new Map(this.store.queueEntries().map((e) => [e.cid, e.since]));
    const rooms = new Map(this.store.openRooms(Date.now()).map((r) => [r.hostCid, r]));
    return this.sockets().slice(0, 200).map(({ a }): ConnectionInfo => {
      const room = rooms.get(a.cid);
      return {
        cid: a.cid.slice(0, 8),
        ipHash: a.ip ?? '',
        state: queued.has(a.cid) ? 'queued' : room ? 'hosting' : 'idle',
        room: room?.code ?? null,
        since: queued.get(a.cid) ?? room?.created ?? null,
      };
    });
  }

  async rooms(): Promise<RoomInfo[]> {
    return this.store.openRooms(Date.now()).map((r) => ({ code: r.code, host: r.hostCid.slice(0, 8), created: r.created }));
  }

  async closeRoom(code: string): Promise<{ closed: boolean }> {
    const room = this.store.getRoom(code);
    if (!room) return { closed: false };
    this.store.deleteRoom(code);
    this.send(this.socketFor(room.hostCid), { t: 'room_closed', reason: 'closed_by_mod' });
    this.audit('room.close', code, `host ${room.hostCid.slice(0, 8)}`);
    await this.arm(Date.now());
    return { closed: true };
  }

  async queue(): Promise<QueueInfo[]> {
    return this.store.queueEntries().map((e) => ({ cid: e.cid.slice(0, 8), since: e.since, connected: !!this.socketFor(e.cid) }));
  }

  async clearQueue(opts: { cid?: string; stale?: boolean }): Promise<{ removed: number }> {
    const now = Date.now();
    const entries = this.store.queueEntries();
    const targets = opts.stale
      ? entries.filter((e) => !this.socketFor(e.cid) || isExpired(e, now))
      : entries.filter((e) => !!opts.cid && e.cid.startsWith(opts.cid));
    if (!opts.stale && targets.length > 1) return { removed: 0 }; // ambiguous prefix: refuse rather than guess
    for (const e of targets) {
      this.store.dequeue(e.cid);
      this.send(this.socketFor(e.cid), { t: 'error', code: 'removed_by_mod', msg: 'A moderator removed you from the queue.' });
    }
    if (targets.length) this.audit('queue.clear', opts.stale ? 'stale' : targets[0].cid.slice(0, 8), `${targets.length} removed`);
    await this.arm(now);
    return { removed: targets.length };
  }

  async matches(): Promise<MatchInfo[]> {
    const now = Date.now();
    this.mod.pruneMatchesOlderThan(now - 3 * 3600_000);
    const rows = this.mod.matchRows();
    const info = await Promise.all(rows.map(async (r): Promise<MatchInfo | null> => {
      const base = { room: r.room, short: r.room.slice(0, 8), friend: r.friend, created: r.created };
      try {
        const st = await this.env.MATCH.get(this.env.MATCH.idFromName(r.room)).status();
        if (!st || st.phase === 'closed') { this.mod.removeMatch(r.room); return null; }
        return { ...base, phase: st.phase, players: st.players };
      } catch {
        return { ...base, phase: 'unknown', players: 0 };
      }
    }));
    return info.filter((m): m is MatchInfo => m !== null);
  }

  async closeMatch(room: string): Promise<{ closed: boolean }> {
    let closed = false;
    try { closed = await this.env.MATCH.get(this.env.MATCH.idFromName(room)).adminClose(); } catch { /* treat as not found */ }
    this.mod.removeMatch(room);
    if (closed) this.audit('match.close', room.slice(0, 8));
    return { closed };
  }

  async bans(): Promise<BanInfo[]> {
    return this.mod.listBans(Date.now());
  }

  async addBan(args: { target: { kind: 'ip' | 'hash'; value: string }; reason: string; durationMinutes: number | null }): Promise<AddBanResult> {
    const now = Date.now();
    let key: string;
    if (args.target.kind === 'ip') key = await hashIp(this.salt(), args.target.value);
    else {
      const v = args.target.value;
      const live = this.sockets().map((s) => s.a.ip).filter((h): h is string => !!h && h.startsWith(v));
      const known = this.mod.listBans(now).map((b) => b.key).filter((k) => k.startsWith(v));
      const all = [...new Set([...live, ...known])];
      if (all.length !== 1) return { ok: false, error: all.length ? 'ambiguous_hash' : 'unknown_hash' };
      key = all[0];
    }
    const until = args.durationMinutes === null ? null : now + args.durationMinutes * 60_000;
    this.mod.addBan(key, args.reason, now, until);
    let kicked = 0;
    for (const { ws, a } of this.sockets()) {
      if (a.ip !== key) continue;
      kicked++;
      this.dropSocket(ws);
      this.err(ws, 'banned', 'You are not allowed to play online.');
      try { ws.close(1008, 'banned'); } catch { /* ignore */ }
    }
    const label = args.durationMinutes === null ? 'permanent' : `${args.durationMinutes} min`;
    this.audit('ban.add', key.slice(0, 12), args.reason ? `${label}: ${args.reason}` : label);
    return { ok: true, key, kicked };
  }

  async removeBan(key: string): Promise<{ removed: boolean }> {
    const removed = this.mod.removeBan(key);
    if (removed) this.audit('ban.remove', key.slice(0, 12));
    return { removed };
  }

  async setMaintenance(on: boolean, message: string): Promise<{ on: boolean; message: string }> {
    this.mod.setMaintenance(on, message);
    this.audit(on ? 'maintenance.on' : 'maintenance.off', 'online', message);
    if (on) {
      // People still waiting in the queue are told, so nobody is matched while play is paused.
      for (const e of this.store.queueEntries()) {
        this.store.dequeue(e.cid);
        this.send(this.socketFor(e.cid), { t: 'error', code: 'maintenance', msg: message || DEFAULT_MAINTENANCE_MESSAGE });
      }
      await this.arm(Date.now());
    }
    return this.mod.maintenance();
  }

  async log(limit: number): Promise<LogEntry[]> {
    return this.mod.recentLog(limit);
  }
}
