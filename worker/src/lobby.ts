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
import type { Env } from './env';
import { LOBBY_LIMIT, MAX_VIOLATIONS, TokenBucket } from './ratelimit';
import { ROOM_TTL_MS, Store } from './store';
import { randomHex, randomInt } from './util';

interface Attachment { cid: string; ready: boolean }

const TICK_MS = 5000;

export class LobbyDO extends DurableObject<Env> {
  private store: Store;
  private buckets = new WeakMap<WebSocket, TokenBucket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.store = new Store(ctx.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ cid: randomHex(12), ready: false } satisfies Attachment);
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
    const tickets: [string, string] = [randomHex(16), randomHex(16)];
    try {
      await this.env.MATCH.get(this.env.MATCH.idFromName(room)).init({ room, friend, tickets });
    } catch {
      for (const c of [c0, c1]) this.send(this.socketFor(c), { t: 'error', code: 'internal', msg: 'Could not start the match.' });
      return;
    }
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
}
