import { describe, expect, it } from 'vitest';
import {
  DISCONNECT_GRACE_MS, STALL_CHECK_MS, STALL_TIMEOUT_MS, initMatch, MIN_MATCH_MS, nextAlarm, onAlarm, onDesync, onDisconnect, onJoin, onLeave, onPick,
  onRematch, onResult, armRematch, SELECT_MS, COUNTDOWN_MS, type Effect, type MatchState,
} from '../src/matchLogic';

const seat = (n: string) => ({ ticket: n.repeat(20) });
const rand = () => 0.1;
const kinds = (fx: Effect[]) => fx.map((e) => (e.k === 'send' ? (e.msg.t as string) : e.k));

function playing(): MatchState {
  const st = initMatch('room1234', false, [seat('a'), seat('b')], 0);
  onJoin(st, 0, 1);
  onJoin(st, 1, 2);
  onPick(st, 0, 'kael', 'neon_rooftop', 3, rand);
  onPick(st, 1, 'yumi', 'shibuya_skyrail', 4, rand);
  return st;
}
const start = (st: MatchState) => st.fightStart;

describe('match flow', () => {
  it('moves waiting -> select once both join, then starts immediately when both pick', () => {
    expect(COUNTDOWN_MS).toBe(0);
    const st = initMatch('room1234', true, [seat('a'), seat('b')], 0);
    expect(kinds(onJoin(st, 0, 1))).toEqual(['welcome']);
    expect(kinds(onJoin(st, 1, 2))).toEqual(['welcome', 'opp_here', 'select']);
    expect(st.phase).toBe('select');
    onPick(st, 0, 'kael', 'neon_rooftop', 3, rand);
    const fx = onPick(st, 1, 'yumi', 'shibuya_skyrail', 4, rand);
    expect(kinds(fx)).toContain('start');
    const startMsg = fx.find((e) => e.k === 'send' && e.msg.t === 'start');
    expect(startMsg).toMatchObject({ k: 'send', msg: { t: 'start', countdownMs: 0 } });
    expect(st.phase).toBe('playing');
    expect(st.fighters).toEqual(['kael', 'yumi']);
    expect(st.stage).toBe('neon_rooftop'); // rand 0.1 < 0.5 -> player 1's stage
    expect(st.fightStart).toBe(4);
    expect(st.stallCheck).toBe(4 + STALL_CHECK_MS);
  });
  it('fills random picks on select timeout and never picks kurogane', () => {
    for (let step = 0; step < 20; step++) {
      const r = () => step / 20;
      const st = initMatch('room1234', false, [seat('a'), seat('b')], 0);
      onJoin(st, 0, 1); onJoin(st, 1, 2);
      onPick(st, 0, 'kael', 'neon_rooftop', 3, r);
      const fx = onAlarm(st, 2 + SELECT_MS, r);
      expect(kinds(fx)).toContain('start');
      expect(st.seats[1].pick).not.toBeNull();
      expect(st.seats[1].pick!.fighter).not.toBe('kurogane');
    }
  });
  it('closes as no_show if the opponent never joins', () => {
    const st = initMatch('room1234', false, [seat('a'), seat('b')], 0);
    onJoin(st, 0, 1);
    expect(kinds(onAlarm(st, 31_000, rand))).toContain('close');
    expect(st.phase).toBe('closed');
  });
});

describe('results', () => {
  it('finalizes when both players agree', () => {
    const st = playing();
    const t = start(st) + MIN_MATCH_MS + 20_000;
    expect(onResult(st, 0, { w: 0, r: [2, 1], fr: 1500 }, t)).toEqual([]);
    const fx = onResult(st, 1, { w: 0, r: [2, 1], fr: 1510 }, t);
    expect(fx[0]).toMatchObject({ k: 'finalize', winner: 0, reason: 'ko' });
    expect(st.phase).toBe('results');
  });
  it('voids the game when reports disagree', () => {
    const st = playing();
    const t = start(st) + 30_000;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 3000 }, t);
    expect(onResult(st, 1, { w: 1, r: [0, 2], fr: 3000 }, t)[0]).toMatchObject({ winner: -1, reason: 'void' });
  });
  it('enforces MIN_MATCH_MS cleanly with zero worker countdown', () => {
    const st = playing();
    expect(st.fightStart).toBe(4);
    const tooEarly = st.fightStart + MIN_MATCH_MS - 1;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 400 }, tooEarly);
    expect(onResult(st, 1, { w: 0, r: [2, 0], fr: 400 }, tooEarly)[0]).toMatchObject({ reason: 'void' });

    const st2 = playing();
    const justEnough = st2.fightStart + MIN_MATCH_MS;
    onResult(st2, 0, { w: 1, r: [0, 2], fr: 480 }, justEnough);
    expect(onResult(st2, 1, { w: 1, r: [0, 2], fr: 480 }, justEnough)[0]).toMatchObject({
      k: 'finalize',
      winner: 1,
      reason: 'ko',
    });
  });
  it('voids implausibly fast results', () => {
    const st = playing();
    const t = start(st) + 1000;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 100 }, t);
    expect(onResult(st, 1, { w: 0, r: [2, 0], fr: 100 }, t)[0]).toMatchObject({ reason: 'void' });
  });
  it('voids when frame count exceeds what real time allows', () => {
    const st = playing();
    const t = start(st) + 10_000;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 60_000 }, t);
    expect(onResult(st, 1, { w: 0, r: [2, 0], fr: 60_000 }, t)[0]).toMatchObject({ reason: 'void' });
  });
  it('voids after the wait if only one side reports and the other stays silent', () => {
    const st = playing();
    const t = start(st) + 30_000;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 1800 }, t);
    expect(st.resultWait).not.toBeNull();
    expect(onAlarm(st, t + 11_000, rand)[0]).toMatchObject({ reason: 'void' });
  });
  it('requires both clients to report a desync', () => {
    const st = playing();
    expect(onDesync(st, 0)).toEqual([]);
    expect(onDesync(st, 1)[0]).toMatchObject({ reason: 'void' });
  });
});

describe('disconnect and forfeit', () => {
  it('forfeits to the remaining player after the grace period', () => {
    const st = playing();
    const t = start(st) + 5000;
    expect(kinds(onDisconnect(st, 1, t))).toEqual(['opp_disc']);
    expect(st.grace[1]).toBe(t + DISCONNECT_GRACE_MS);
    expect(nextAlarm(st)).toBeLessThanOrEqual(t + DISCONNECT_GRACE_MS);
    const fx = onAlarm(st, t + DISCONNECT_GRACE_MS, rand);
    expect(fx[0]).toMatchObject({ k: 'finalize', winner: 0, reason: 'forfeit' });
  });
  it('cancels the forfeit when the player reconnects in time', () => {
    const st = playing();
    const t = start(st) + 5000;
    onDisconnect(st, 1, t);
    expect(kinds(onJoin(st, 1, t + 3000))).toContain('welcome');
    expect(st.grace[1]).toBeNull();
    expect(onAlarm(st, t + DISCONNECT_GRACE_MS + 1, rand)).toEqual([]);
  });
  it('treats leaving mid-match as an immediate forfeit', () => {
    const st = playing();
    expect(onLeave(st, 0)[0]).toMatchObject({ k: 'finalize', winner: 1, reason: 'forfeit' });
  });
  it('voids when both players are gone', () => {
    const st = playing();
    const t = start(st) + 5000;
    onDisconnect(st, 0, t); onDisconnect(st, 1, t + 1);
    expect(onAlarm(st, t + DISCONNECT_GRACE_MS + 5, rand)[0]).toMatchObject({ reason: 'void' });
  });
});

describe('stalled player (backgrounded tab)', () => {
  it('forfeits a connected player who goes silent mid-fight', () => {
    const st = playing();
    const t = start(st) + STALL_TIMEOUT_MS + STALL_CHECK_MS + 1000;
    // Slot 0 kept sending, slot 1 went silent right after the countdown.
    const fx = onAlarm(st, t, rand, [t - 100, start(st) + 1000]);
    expect(fx[0]).toMatchObject({ k: 'finalize', winner: 0, reason: 'forfeit' });
    expect(st.phase).toBe('results');
  });
  it('does not forfeit while both are sending, or during the countdown', () => {
    const st = playing();
    const early = start(st) + STALL_CHECK_MS;
    expect(onAlarm(st, early, rand, [0, 0])).toEqual([]); // silence before the fight started does not count
    const t = start(st) + 60_000;
    st.stallCheck = t;
    expect(onAlarm(st, t, rand, [t - 50, t - 80])).toEqual([]);
    expect(st.stallCheck).toBe(t + STALL_CHECK_MS);
  });
  it('voids when both players are silent', () => {
    const st = playing();
    const t = start(st) + 2 * STALL_TIMEOUT_MS;
    st.stallCheck = t;
    expect(onAlarm(st, t, rand, [start(st), start(st)])[0]).toMatchObject({ winner: -1, reason: 'void' });
  });
});

describe('rematch', () => {
  function results() {
    const st = playing();
    const t = start(st) + 30_000;
    onResult(st, 0, { w: 0, r: [2, 0], fr: 1800 }, t);
    onResult(st, 1, { w: 0, r: [2, 0], fr: 1800 }, t);
    armRematch(st, t);
    return { st, t };
  }
  it('restarts only when both accept', () => {
    const { st, t } = results();
    expect(kinds(onRematch(st, 0, true, t + 1, rand))).toEqual(['rematch_state', 'rematch_state']);
    expect(st.phase).toBe('results');
    expect(kinds(onRematch(st, 1, true, t + 2, rand))).toEqual(['start']);
    expect(st.game).toBe(2);
    expect(st.phase).toBe('playing');
  });
  it('closes on decline and on timeout', () => {
    const a = results();
    expect(kinds(onRematch(a.st, 1, false, a.t + 1, rand))).toContain('close');
    const b = results();
    expect(kinds(onAlarm(b.st, b.t + 21_000, rand))).toContain('close');
  });
  it('closes immediately when the opponent disconnects during results', () => {
    const { st, t } = results();
    expect(kinds(onDisconnect(st, 1, t + 1))).toContain('close');
  });
});
