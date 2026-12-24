// MatchDO: one Durable Object per 1v1 match (casual: nothing is rated or recorded). Relays lockstep inputs between the two players and runs the
// match flow (select -> countdown/fight -> results -> rematch) via the pure state machine in matchLogic.ts.
// Uses the WebSocket Hibernation API: idle rooms hold no memory/duration. Timeouts are alarms.

import { DurableObject } from 'cloudflare:workers';
import {
  decodeMatchClient, encode, MAX_MATCH_MESSAGE, RELAYED_TYPES,
  type MatchClientMsg, type Slot,
} from '../../src/multiplayer/shared/protocol';
import { LOBBY_NAME, type Env } from './env';
import {
  armRematch, closeMatch, initMatch, nextAlarm, onAlarm, onDesync, onDisconnect, onJoin, onLeave, onPick, onRematch, onResult,
  type Effect, type InitSeat, type MatchState,
} from './matchLogic';
import { MATCH_LIMIT, MAX_VIOLATIONS, TokenBucket } from './ratelimit';
import { timingSafeEqual } from './util';

interface Attachment { slot: Slot | null }

export interface MatchInit {
  room: string;
  friend: boolean;
  tickets: [string, string];
}

export class MatchDO extends DurableObject<Env> {
  private st: MatchState | null = null;
  /** When each player last sent a gameplay frame. In memory only; reset whenever the DO wakes. */
  private lastSeen: [number, number] = [Date.now(), Date.now()];
  private buckets = new WeakMap<WebSocket, TokenBucket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.st = (await ctx.storage.get<MatchState>('st')) ?? null;
    });
  }

  /** RPC from LobbyDO right after pairing. */
  async init(args: MatchInit): Promise<void> {
    if (this.st) return;
    this.st = initMatch(args.room, args.friend, [{ ticket: args.tickets[0] }, { ticket: args.tickets[1] }] as [InitSeat, InitSeat], Date.now());
    await this.save();
  }

  /** RPC from LobbyDO (moderation list): current phase and how many players are connected. */
  async status(): Promise<{ phase: string; players: number } | null> {
    if (!this.st) return null;
    return { phase: this.st.phase, players: ([0, 1] as Slot[]).filter((s) => this.socketFor(s) !== null).length };
  }

  /** RPC from LobbyDO: a moderator terminates the match. Both players get `closed` with reason `closed_by_mod`. */
  async adminClose(): Promise<boolean> {
    if (!this.st || this.st.phase === 'closed') return false;
    await this.run(closeMatch(this.st, 'closed_by_mod'), Date.now());
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    if (!this.st || this.st.phase === 'closed') return new Response('No such match', { status: 404 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ slot: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private slotOf(ws: WebSocket): Slot | null {
    return (ws.deserializeAttachment() as Attachment | null)?.slot ?? null;
  }

  private socketFor(slot: Slot): WebSocket | null {
    for (const ws of this.ctx.getWebSockets()) if (this.slotOf(ws) === slot && ws.readyState === WebSocket.OPEN) return ws;
    return null;
  }

  private send(ws: WebSocket | null, msg: object): void {
    try { ws?.send(encode(msg)); } catch { /* socket closing */ }
  }

  private async save(): Promise<void> {
    if (!this.st) return;
    await this.ctx.storage.put('st', this.st);
    const at = nextAlarm(this.st);
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1));
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    let bucket = this.buckets.get(ws);
    if (!bucket) { bucket = new TokenBucket(MATCH_LIMIT.capacity, MATCH_LIMIT.refillPerSec, now); this.buckets.set(ws, bucket); }
    if (!bucket.take(now)) {
      if (bucket.violations > MAX_VIOLATIONS) ws.close(1008, 'rate limited');
      else this.send(ws, { t: 'error', code: 'rate_limited', msg: 'Slow down' });
      return;
    }
    if (typeof data !== 'string' || data.length > MAX_MATCH_MESSAGE) { ws.close(1009, 'too large'); return; }
    const dec = decodeMatchClient(data);
    if (!dec.ok) { this.send(ws, { t: 'error', code: dec.code, msg: dec.msg }); return; }
    const st = this.st;
    if (!st || st.phase === 'closed') { ws.close(1000, 'closed'); return; }
    const msg = dec.msg;
    const slot = this.slotOf(ws);

    if (msg.t === 'mhello') {
      if (slot !== null) return;
      await this.handleHello(ws, msg, now);
      return;
    }
    if (slot === null) { this.send(ws, { t: 'error', code: 'not_ready', msg: 'Say hello first' }); return; }

    if ((RELAYED_TYPES as readonly string[]).includes(msg.t)) {
      if (st.phase !== 'playing') return;
      this.lastSeen[slot] = now;
      this.send(this.socketFor(slot === 0 ? 1 : 0), msg); // relay verbatim
      return;
    }
    const rand = Math.random;
    let fx: Effect[] = [];
    switch (msg.t) {
      case 'pick': fx = onPick(st, slot, msg.fighter, msg.stage, now, rand); break;
      case 'result': fx = onResult(st, slot, { w: msg.w, r: msg.r, fr: msg.fr }, now); break;
      case 'rematch': fx = onRematch(st, slot, msg.yes, now, rand); break;
      case 'leave': fx = onLeave(st, slot); break;
      case 'desync':
        // Both clients must report a mismatched simulation before the game is voided.
        fx = onDesync(st, slot);
        break;
      default: break;
    }
    await this.run(fx, now);
  }

  private async handleHello(ws: WebSocket, msg: Extract<MatchClientMsg, { t: 'mhello' }>, now: number): Promise<void> {
    const st = this.st!;
    const idx = st.seats.findIndex((s) => timingSafeEqual(s.ticket, msg.ticket));
    if (msg.room !== st.room || idx < 0) {
      this.send(ws, { t: 'error', code: 'bad_ticket', msg: 'Not part of this match' });
      ws.close(1008, 'bad ticket');
      return;
    }
    const slot = idx as Slot;
    const old = this.socketFor(slot);
    if (old && old !== ws) { // a reconnect replaces the stale socket
      old.serializeAttachment({ slot: null } satisfies Attachment);
      try { old.close(1000, 'replaced'); } catch { /* ignore */ }
    }
    ws.serializeAttachment({ slot } satisfies Attachment);
    this.lastSeen[slot] = now;
    await this.run(onJoin(st, slot, now), now);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropSocket(ws);
  }
  async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropSocket(ws);
  }

  private async dropSocket(ws: WebSocket): Promise<void> {
    const slot = this.slotOf(ws);
    const st = this.st;
    if (slot === null || !st) return;
    const cur = this.socketFor(slot);
    if (cur !== null && cur !== ws) return;
    ws.serializeAttachment({ slot: null } satisfies Attachment);
    await this.run(onDisconnect(st, slot, Date.now()), Date.now());
  }

  async alarm(): Promise<void> {
    if (!this.st) return;
    const now = Date.now();
    await this.run(onAlarm(this.st, now, Math.random, this.lastSeen), now);
  }

  private async run(fx: Effect[], now: number): Promise<void> {
    for (const e of fx) {
      if (e.k === 'send') {
        const targets: Slot[] = e.to === 'both' ? [0, 1] : [e.to];
        for (const t of targets) this.send(this.socketFor(t), e.msg);
      } else if (e.k === 'finalize') {
        this.finalize(e, now);
      } else if (e.k === 'close') {
        for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, e.reason); } catch { /* ignore */ } }
      }
    }
    await this.save();
    if (this.st?.phase === 'closed') await this.tellLobbyClosed();
  }

  /** Lets the lobby drop this match from its active list (best effort; the lobby also re-checks status on demand). */
  private async tellLobbyClosed(): Promise<void> {
    if (!this.st) return;
    try { await this.env.LOBBY.get(this.env.LOBBY.idFromName(LOBBY_NAME)).matchEnded(this.st.room); } catch { /* best effort */ }
  }

  private finalize(e: Extract<Effect, { k: 'finalize' }>, now: number): void {
    const st = this.st!;
    for (const slot of [0, 1] as Slot[]) {
      this.send(this.socketFor(slot), { t: 'final', game: e.game, winner: e.winner, reason: e.reason });
    }
    armRematch(st, now);
    // Rematch window opens immediately for whoever is still connected.
    for (const slot of [0, 1] as Slot[]) {
      this.send(this.socketFor(slot), { t: 'rematch_state', mine: false, opp: false, deadline: st.deadline ?? 0 });
    }
  }
}
