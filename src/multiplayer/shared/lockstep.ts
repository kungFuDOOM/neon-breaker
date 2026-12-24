// Delay-based deterministic lockstep for the fixed-step (60 Hz) combat engine.
//
// Both clients run the identical simulation. Inputs sampled at sim frame n are scheduled for frame n + DELAY
// and relayed (through the match Durable Object) to the opponent. A frame only advances when both players'
// inputs for it are known, so the sims can never diverge; a late packet just stalls the frame (no rollback).
//
// Bandwidth: a message is sent only when the pressed-button mask changes, plus a tiny heartbeat every
// HEARTBEAT_EVERY frames that extends the "inputs known up to" horizon while nothing changes.

export const INPUT_DELAY = 5;
export const HEARTBEAT_EVERY = 2;
export const CHECKSUM_EVERY = 120;

export type SyncOut =
  | { t: 'in'; f: number; m: number }
  | { t: 'hb'; u: number }
  | { t: 'ck'; f: number; h: number }
  | { t: 'need'; from: number }
  | { t: 'inlog'; c: Array<[number, number]>; u: number };

export interface LockstepOptions {
  delay?: number;
  heartbeatEvery?: number;
  checksumEvery?: number;
}

/** Piecewise-constant input timeline: mask in effect at a frame = last change at or before it. */
class Timeline {
  frames: number[] = [0];
  masks: number[] = [0];
  /** Inputs for frames 0..horizon are known. Starts at DELAY-1 (neutral warm-up frames). */
  horizon: number;
  private cursor = 0;

  constructor(horizon: number) {
    this.horizon = horizon;
  }

  get lastFrame(): number {
    return this.frames[this.frames.length - 1];
  }
  get lastMask(): number {
    return this.masks[this.masks.length - 1];
  }

  addChange(f: number, m: number): void {
    if (f <= this.lastFrame) return; // idempotent: duplicates/overlaps from resync are ignored
    this.frames.push(f);
    this.masks.push(m);
    if (f > this.horizon) this.horizon = f;
  }

  extend(u: number): void {
    if (u > this.horizon) this.horizon = u;
  }

  maskAt(f: number): number {
    // Frames are queried monotonically; the cursor makes this O(1) amortised.
    while (this.cursor + 1 < this.frames.length && this.frames[this.cursor + 1] <= f) this.cursor++;
    while (this.cursor > 0 && this.frames[this.cursor] > f) this.cursor--;
    return this.masks[this.cursor];
  }

  changesFrom(from: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < this.frames.length; i++) if (this.frames[i] >= from) out.push([this.frames[i], this.masks[i]]);
    return out;
  }
}

export interface TickResult {
  out: SyncOut[];
  /** [slot0 mask, slot1 mask] to feed stepGame, or null when stalled waiting for the opponent. */
  step: [number, number] | null;
  /** Sim frame that `step` belongs to (valid when step != null). */
  frame: number;
}

export class LockstepSync {
  readonly delay: number;
  private readonly hbEvery: number;
  private readonly ckEvery: number;
  private readonly local: Timeline;
  private readonly remote: Timeline;
  /** Next sim frame to simulate. */
  frame = 0;
  /** Highest frame for which a local input has been scheduled. */
  private scheduled: number;
  private localHashes = new Map<number, number>();
  private remoteHashes = new Map<number, number>();
  desyncFrame: number | null = null;
  stalledTicks = 0;

  constructor(readonly slot: 0 | 1, opts: LockstepOptions = {}) {
    this.delay = opts.delay ?? INPUT_DELAY;
    this.hbEvery = opts.heartbeatEvery ?? HEARTBEAT_EVERY;
    this.ckEvery = opts.checksumEvery ?? CHECKSUM_EVERY;
    this.local = new Timeline(this.delay - 1);
    this.remote = new Timeline(this.delay - 1);
    this.scheduled = this.delay - 1;
  }

  get remoteHorizon(): number {
    return this.remote.horizon;
  }

  /**
   * Called once per 60 Hz tick. `sample` is the local pressed-button mask right now. Always schedules the local
   * input for frame+delay (once), then reports whether frame `this.frame` can be simulated.
   */
  tick(sample: number): TickResult {
    const out: SyncOut[] = [];
    const target = this.frame + this.delay;
    if (this.scheduled < target) {
      this.scheduled = target;
      if (sample !== this.local.lastMask) {
        this.local.addChange(target, sample);
        out.push({ t: 'in', f: target, m: sample });
      } else {
        this.local.extend(target);
        if (target % this.hbEvery === 0) out.push({ t: 'hb', u: target });
      }
    }
    if (this.remote.horizon < this.frame) {
      this.stalledTicks++;
      return { out, step: null, frame: this.frame };
    }
    this.stalledTicks = 0;
    const mine = this.local.maskAt(this.frame);
    const theirs = this.remote.maskAt(this.frame);
    const step: [number, number] = this.slot === 0 ? [mine, theirs] : [theirs, mine];
    return { out, step, frame: this.frame };
  }

  /** Call after the simulation has actually advanced `frame`. `hash` is the post-step state hash. */
  commit(hash: number): SyncOut[] {
    const out: SyncOut[] = [];
    const done = this.frame;
    this.frame++;
    if (this.ckEvery > 0 && (done + 1) % this.ckEvery === 0) {
      this.localHashes.set(done + 1, hash);
      out.push({ t: 'ck', f: done + 1, h: hash });
      this.compare(done + 1);
      this.localHashes.delete(done + 1 - this.ckEvery * 4);
    }
    return out;
  }

  /** Feed a message relayed from the opponent. Returns messages to send back (e.g. answer to `need`). */
  receive(msg: SyncOut): SyncOut[] {
    switch (msg.t) {
      case 'in':
        this.remote.addChange(msg.f, msg.m);
        break;
      case 'hb':
        this.remote.extend(msg.u);
        break;
      case 'inlog':
        for (const [f, m] of msg.c) this.remote.addChange(f, m);
        this.remote.extend(msg.u);
        break;
      case 'need':
        return [{ t: 'inlog', c: this.local.changesFrom(msg.from), u: this.local.horizon }];
      case 'ck':
        this.remoteHashes.set(msg.f, msg.h);
        this.compare(msg.f);
        break;
    }
    return [];
  }

  /** Ask the opponent to resend everything after what we already have (used after a reconnect). */
  requestResync(): SyncOut {
    return { t: 'need', from: this.remote.horizon + 1 };
  }

  /** Our own change log, to hand to the opponent proactively after they reconnect. */
  buildInlog(from: number): SyncOut {
    return { t: 'inlog', c: this.local.changesFrom(from), u: this.local.horizon };
  }

  private compare(f: number): void {
    const l = this.localHashes.get(f);
    const r = this.remoteHashes.get(f);
    if (l === undefined || r === undefined) return;
    this.localHashes.delete(f);
    this.remoteHashes.delete(f);
    if (l !== r && this.desyncFrame === null) this.desyncFrame = f;
  }
}

/** FNV-1a over the simulation-relevant numbers (positions, health, meter, timers, phase). */
export function hashSimState(s: {
  frame: number;
  phase: string;
  roundNumber: number;
  roundWins: [number, number];
  roundTimerFrames: number;
  projectiles: unknown[];
  fighters: Array<{ x: number; y: number; vx: number; vy: number; health: number; superMeter: number; state: string; stateFrame: number; comboCount?: number }>;
}): number {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    const v = Math.round(n * 100) | 0;
    for (let i = 0; i < 4; i++) {
      h ^= (v >>> (i * 8)) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  const mixStr = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  mix(s.frame);
  mixStr(s.phase);
  mix(s.roundNumber);
  mix(s.roundWins[0]);
  mix(s.roundWins[1]);
  mix(s.roundTimerFrames);
  mix(s.projectiles.length);
  for (const f of s.fighters) {
    mix(f.x); mix(f.y); mix(f.vx); mix(f.vy); mix(f.health); mix(f.superMeter); mixStr(f.state); mix(f.stateFrame); mix(f.comboCount ?? 0);
  }
  return h >>> 0;
}
