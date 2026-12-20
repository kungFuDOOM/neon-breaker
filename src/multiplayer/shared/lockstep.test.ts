import { describe, expect, it } from 'vitest';
import { createGameState, stepGame } from '../../engine/combat';
import type { InputState } from '../../engine/types';
import { hashSimState, LockstepSync, type SyncOut } from './lockstep';
import { packInput, unpackInput } from './protocol';

/** Deterministic pseudo-random button script per player. */
function scriptMask(seed: number, frame: number): number {
  let x = (seed * 2654435761 + Math.floor(frame / 7) * 40503) >>> 0;
  x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  return x & 0xfff & (frame % 5 === 0 ? 0xff : 0xfff);
}

interface Peer { sync: LockstepSync; state: ReturnType<typeof createGameState>; inbox: SyncOut[]; seed: number }

function makePeer(slot: 0 | 1, seed: number): Peer {
  return { sync: new LockstepSync(slot), state: createGameState('kael', 'yumi', { mode: 'local2p', stageId: 'neon_rooftop' }), inbox: [], seed };
}

/** Runs both peers over a simulated network with the given one-way latency (in ticks) and per-peer stall pattern. */
function run(frames: number, latency: number, opts: { dropTicks?: (tick: number) => boolean } = {}) {
  const a = makePeer(0, 11);
  const b = makePeer(1, 99);
  const wire: Array<{ at: number; to: Peer; msg: SyncOut }> = [];
  const sendTo = (tick: number, to: Peer, out: SyncOut[]) => out.forEach((msg) => wire.push({ at: tick + latency, to, msg }));
  let tick = 0;
  while ((a.sync.frame < frames || b.sync.frame < frames) && tick < frames * 20) {
    for (let i = wire.length - 1; i >= 0; i--) {
      if (wire[i].at <= tick) {
        const { to, msg } = wire[i];
        wire.splice(i, 1);
        const other = to === a ? b : a;
        // preserve ordering: handled below by sorting
        sendTo(tick, other, to.sync.receive(msg));
      }
    }
    for (const p of [a, b]) {
      const other = p === a ? b : a;
      if (p.sync.frame >= frames) continue;
      if (opts.dropTicks?.(tick) && p === b) continue; // b hangs this tick (no sample, no step)
      const r = p.sync.tick(scriptMask(p.seed, p.sync.frame));
      sendTo(tick, other, r.out);
      if (r.step) {
        const inputs = [unpackInput(r.step[0]), unpackInput(r.step[1])] as unknown as [InputState, InputState];
        stepGame(p.state, inputs);
        sendTo(tick, other, p.sync.commit(hashSimState(p.state)));
      }
    }
    tick++;
  }
  return { a, b, ticks: tick };
}

describe('lockstep', () => {
  it('keeps two simulations identical with latency (real combat engine)', () => {
    const { a, b } = run(900, 3);
    expect(a.sync.frame).toBe(900);
    expect(b.sync.frame).toBe(900);
    expect(hashSimState(a.state)).toBe(hashSimState(b.state));
    expect(a.sync.desyncFrame).toBeNull();
    expect(b.sync.desyncFrame).toBeNull();
    // something actually happened (not two idle fighters)
    expect(a.state.fighters[0].x !== 240 || a.state.fighters[0].health < a.state.fighters[0].maxHealth || a.state.fighters[1].health < a.state.fighters[1].maxHealth).toBe(true);
  });
  it('stays in sync when one side stalls for a while', () => {
    const { a, b } = run(600, 2, { dropTicks: (t) => t > 100 && t < 160 });
    expect(a.sync.frame).toBe(600);
    expect(hashSimState(a.state)).toBe(hashSimState(b.state));
  });
  it('does not advance until the opponent input is known', () => {
    const s = new LockstepSync(0);
    // delay = 5: frames 0..4 are known neutral; frame 5 needs the remote
    for (let f = 0; f < 5; f++) {
      const r = s.tick(0);
      expect(r.step).not.toBeNull();
      s.commit(0);
    }
    expect(s.tick(0).step).toBeNull();
    s.receive({ t: 'hb', u: 5 });
    expect(s.tick(0).step).not.toBeNull();
  });
  it('sends changes immediately and heartbeats otherwise', () => {
    const s = new LockstepSync(0);
    expect(s.tick(packInput({ left: true })).out).toEqual([{ t: 'in', f: 5, m: 1 }]);
    s.commit(0);
    const outs: SyncOut[] = [];
    for (let i = 0; i < 4; i++) { outs.push(...s.tick(1).out); s.receive({ t: 'hb', u: 99 }); s.commit(0); }
    expect(outs.every((m) => m.t === 'hb')).toBe(true);
    expect(outs.length).toBeGreaterThan(0);
    expect(outs.length).toBeLessThan(4);
  });
  it('detects a checksum mismatch', () => {
    const s = new LockstepSync(0, { checksumEvery: 4 });
    s.receive({ t: 'hb', u: 100 });
    for (let i = 0; i < 4; i++) { s.tick(0); s.commit(111); }
    s.receive({ t: 'ck', f: 4, h: 222 });
    expect(s.desyncFrame).toBe(4);
  });
  it('recovers lost messages through need/inlog', () => {
    const sender = new LockstepSync(1);
    const receiver = new LockstepSync(0);
    const masks = [0, 0, 0, 4, 4, 4, 4, 4, 4, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0];
    const delivered: SyncOut[] = [];
    masks.forEach((m, i) => {
      const out = sender.tick(m).out;
      sender.commit(0);
      if (i < 5) delivered.push(...out); // everything after this is "lost" in a disconnect
    });
    delivered.forEach((m) => receiver.receive(m));
    expect(receiver.remoteHorizon).toBeLessThan(24);
    sender.receive(receiver.requestResync()).forEach((m) => receiver.receive(m));
    expect(receiver.remoteHorizon).toBe(24); // last scheduled frame 19 + delay 5
    // After resync the receiver reproduces the sender's mask timeline: step it through frames 0..24.
    const seen: number[] = [];
    for (let f = 0; f <= 24; f++) {
      const r = receiver.tick(0);
      expect(r.step).not.toBeNull();
      seen.push(r.step![1]);
      receiver.commit(0);
    }
    const expected = Array.from({ length: 25 }, (_, f) => (f < 5 ? 0 : masks[f - 5]));
    expect(seen).toEqual(expected);
  });
});
