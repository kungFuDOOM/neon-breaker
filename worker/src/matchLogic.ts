// Pure state machine for a 1v1 match room. The MatchDO persists `MatchState`, feeds events in, and executes
// the returned effects (send / finalize / close). No clocks or randomness inside: callers pass `now` and `rand`.

import type { CloseReason, FinalReason, Slot } from '../../src/multiplayer/shared/protocol';
import { ONLINE_FIGHTERS, ONLINE_STAGES } from '../../src/multiplayer/shared/roster';

export const JOIN_TIMEOUT_MS = 30_000;
export const SELECT_MS = 30_000;
export const COUNTDOWN_MS = 3_500;
export const DISCONNECT_GRACE_MS = 20_000;
export const REMATCH_MS = 20_000;
export const RESULT_WAIT_MS = 10_000;
export const MAX_MATCH_MS = 12 * 60_000;
export const MIN_MATCH_MS = 8_000;
/** A connected player who sends nothing for this long mid-fight (e.g. a backgrounded tab) forfeits. */
export const STALL_TIMEOUT_MS = 15_000;
export const STALL_CHECK_MS = 5_000;

export type Phase = 'waiting' | 'select' | 'playing' | 'results' | 'closed';

export interface PlayerSeat {
  ticket: string;
  joined: boolean;
  connected: boolean;
  pick: { fighter: string; stage: string } | null;
  rematch: boolean | null;
  report: { w: Slot; r: [number, number]; fr: number } | null;
}

export interface MatchState {
  room: string;
  friend: boolean;
  game: number;
  phase: Phase;
  seats: [PlayerSeat, PlayerSeat];
  fighters: [string, string] | null;
  stage: string | null;
  /** When the current game's countdown ends and the fight begins (epoch ms). */
  fightStart: number;
  gameStarted: number;
  /** Phase deadline (select / rematch / join / max-duration). */
  deadline: number | null;
  grace: [number | null, number | null];
  resultWait: number | null;
  /** Next time the fight is checked for a stalled (silent) player. */
  stallCheck: number | null;
  /** Per-slot desync reports; a game is only voided when BOTH clients report one. */
  desync: [boolean, boolean];
}

export type Effect =
  | { k: 'send'; to: Slot | 'both'; msg: Record<string, unknown> }
  | { k: 'finalize'; game: number; winner: Slot | -1; reason: FinalReason; rounds: [number, number]; started: number }
  | { k: 'close'; reason: CloseReason };

export interface InitSeat {
  ticket: string;
}

export function initMatch(room: string, friend: boolean, seats: [InitSeat, InitSeat], now: number): MatchState {
  const mk = (s: InitSeat): PlayerSeat => ({ ...s, joined: false, connected: false, pick: null, rematch: null, report: null });
  return {
    room, friend, game: 1, phase: 'waiting', seats: [mk(seats[0]), mk(seats[1])],
    fighters: null, stage: null, fightStart: 0, gameStarted: 0,
    deadline: now + JOIN_TIMEOUT_MS, grace: [null, null], resultWait: null, stallCheck: null, desync: [false, false],
  };
}

const other = (s: Slot): Slot => (s === 0 ? 1 : 0);

export function nextAlarm(st: MatchState): number | null {
  if (st.phase === 'closed') return null;
  const c = [st.deadline, st.grace[0], st.grace[1], st.resultWait, st.stallCheck].filter((x): x is number => x !== null);
  return c.length ? Math.min(...c) : null;
}

export function onJoin(st: MatchState, slot: Slot, now: number): Effect[] {
  const fx: Effect[] = [];
  const seat = st.seats[slot];
  seat.joined = true;
  seat.connected = true;
  const wasAway = st.grace[slot] !== null;
  st.grace[slot] = null;
  fx.push({
    k: 'send', to: slot,
    msg: {
      t: 'welcome', slot, phase: st.phase,
      deadline: st.deadline ?? 0, game: st.game, friend: st.friend,
      ...(st.phase === 'playing' && st.fighters ? { fighters: st.fighters, stage: st.stage, fightStart: st.fightStart } : {}),
    },
  });
  if (st.seats[other(slot)].connected) fx.push({ k: 'send', to: other(slot), msg: { t: wasAway ? 'opp_back' : 'opp_here' } });
  if (st.phase === 'waiting' && st.seats[0].joined && st.seats[1].joined) {
    st.phase = 'select';
    st.deadline = now + SELECT_MS;
    fx.push({ k: 'send', to: 'both', msg: { t: 'select', deadline: st.deadline } });
  } else if (st.phase === 'select') {
    fx.push({ k: 'send', to: slot, msg: { t: 'select', deadline: st.deadline ?? 0 } });
    if (st.seats[other(slot)].pick) fx.push({ k: 'send', to: slot, msg: { t: 'opp_picked' } });
  }
  return fx;
}

function startGame(st: MatchState, now: number, rand: () => number): Effect[] {
  const [a, b] = st.seats;
  if (!st.fighters || !st.stage) {
    st.fighters = [a.pick!.fighter, b.pick!.fighter];
    // Stage: coin flip between the two picks (fair, and keeps both players' choice relevant).
    st.stage = rand() < 0.5 ? a.pick!.stage : b.pick!.stage;
  }
  st.phase = 'playing';
  st.gameStarted = now;
  st.fightStart = now + COUNTDOWN_MS;
  st.deadline = st.fightStart + MAX_MATCH_MS;
  st.resultWait = null;
  st.stallCheck = st.fightStart + STALL_CHECK_MS;
  st.desync = [false, false];
  for (const s of st.seats) { s.report = null; s.rematch = null; }
  return [{ k: 'send', to: 'both', msg: { t: 'start', game: st.game, fighters: st.fighters, stage: st.stage, countdownMs: COUNTDOWN_MS } }];
}

export function onPick(st: MatchState, slot: Slot, fighter: string, stage: string, now: number, rand: () => number): Effect[] {
  if (st.phase !== 'select' || st.seats[slot].pick) return [];
  st.seats[slot].pick = { fighter, stage };
  const fx: Effect[] = [{ k: 'send', to: other(slot), msg: { t: 'opp_picked' } }];
  if (st.seats[0].pick && st.seats[1].pick) fx.push(...startGame(st, now, rand));
  return fx;
}

function finalize(st: MatchState, winner: Slot | -1, reason: FinalReason, rounds: [number, number]): Effect[] {
  if (st.phase !== 'playing') return [];
  const game = st.game;
  const started = st.gameStarted;
  st.phase = 'results';
  st.resultWait = null;
  st.stallCheck = null;
  st.grace = [null, null];
  st.deadline = null; // set by caller wrapper after `final` goes out (see armRematch)
  for (const s of st.seats) s.rematch = null;
  return [{ k: 'finalize', game, winner, reason, rounds, started }];
}

/** Called by the DO once the `final` messages are sent: opens the rematch window. */
export function armRematch(st: MatchState, now: number): Effect[] {
  if (st.phase !== 'results') return [];
  st.deadline = now + REMATCH_MS;
  return [];
}

export function validateReport(st: MatchState, rep: { w: Slot; r: [number, number]; fr: number }, now: number): boolean {
  const elapsed = now - st.fightStart;
  if (elapsed < MIN_MATCH_MS) return false;
  // The sim cannot run faster than 60 fps; allow slack for countdown skew and clock error.
  if (rep.fr > ((elapsed + 3000) / 1000) * 60 * 1.15) return false;
  const [a, b] = rep.r;
  return (rep.w === 0 ? a > b : b > a) && Math.max(a, b) >= 1;
}

export function onResult(st: MatchState, slot: Slot, rep: { w: Slot; r: [number, number]; fr: number }, now: number): Effect[] {
  if (st.phase !== 'playing' || st.seats[slot].report) return [];
  st.seats[slot].report = rep;
  const o = st.seats[other(slot)];
  const mine = st.seats[slot].report!;
  if (o.report) {
    const same = o.report.w === mine.w && o.report.r[0] === mine.r[0] && o.report.r[1] === mine.r[1];
    return same && validateReport(st, mine, now) ? finalize(st, mine.w, 'ko', mine.r) : finalize(st, -1, 'void', mine.r);
  }
  if (!o.connected) return validateReport(st, mine, now) ? finalize(st, mine.w, 'ko', mine.r) : finalize(st, -1, 'void', mine.r);
  st.resultWait = now + RESULT_WAIT_MS;
  return [];
}

export function onDisconnect(st: MatchState, slot: Slot, now: number): Effect[] {
  const seat = st.seats[slot];
  if (!seat.connected || st.phase === 'closed') return [];
  seat.connected = false;
  if (st.phase === 'results') return closeMatch(st, 'opponent_left');
  st.grace[slot] = now + DISCONNECT_GRACE_MS;
  return [{ k: 'send', to: other(slot), msg: { t: 'opp_disc', graceMs: DISCONNECT_GRACE_MS } }];
}

export function onDesync(st: MatchState, slot: Slot): Effect[] {
  if (st.phase !== 'playing') return [];
  st.desync[slot] = true;
  return st.desync[0] && st.desync[1] ? finalize(st, -1, 'void', [0, 0]) : [];
}

export function onLeave(st: MatchState, slot: Slot): Effect[] {
  if (st.phase === 'playing') {
    const o = st.seats[other(slot)];
    return finalize(st, other(slot), 'forfeit', [o.report?.r[0] ?? 0, o.report?.r[1] ?? 0]);
  }
  if (st.phase === 'results') return closeMatch(st, 'declined');
  return closeMatch(st, 'opponent_left');
}

export function onRematch(st: MatchState, slot: Slot, yes: boolean, now: number, rand: () => number): Effect[] {
  if (st.phase !== 'results') return [];
  if (!yes) return closeMatch(st, 'declined');
  st.seats[slot].rematch = true;
  if (st.seats[0].rematch && st.seats[1].rematch) {
    st.game++;
    return startGame(st, now, rand);
  }
  return [
    { k: 'send', to: slot, msg: { t: 'rematch_state', mine: true, opp: !!st.seats[other(slot)].rematch, deadline: st.deadline ?? 0 } },
    { k: 'send', to: other(slot), msg: { t: 'rematch_state', mine: false, opp: true, deadline: st.deadline ?? 0 } },
  ];
}

export function closeMatch(st: MatchState, reason: CloseReason): Effect[] {
  if (st.phase === 'closed') return [];
  st.phase = 'closed';
  st.deadline = null; st.grace = [null, null]; st.resultWait = null; st.stallCheck = null;
  return [{ k: 'send', to: 'both', msg: { t: 'closed', reason } }, { k: 'close', reason }];
}

/**
 * `lastSeen[slot]` = when that player last sent a relayed gameplay frame (in-memory in the DO). A connected
 * player who goes silent mid-fight (backgrounded tab, frozen app) forfeits instead of stalling the opponent forever.
 */
export function onAlarm(st: MatchState, now: number, rand: () => number, lastSeen: [number, number] = [now, now]): Effect[] {
  if (st.phase === 'closed') return [];
  // Disconnect grace expiry
  for (const slot of [0, 1] as Slot[]) {
    const g = st.grace[slot];
    if (g !== null && g <= now) {
      st.grace[slot] = null;
      if (st.phase === 'playing') {
        const o = st.seats[other(slot)];
        if (!o.connected) return finalize(st, -1, 'void', [0, 0]);
        return finalize(st, other(slot), 'forfeit', [o.report?.r[0] ?? 0, o.report?.r[1] ?? 0]);
      }
      return closeMatch(st, st.phase === 'select' || st.phase === 'waiting' ? 'no_show' : 'opponent_left');
    }
  }
  if (st.stallCheck !== null && st.stallCheck <= now && st.phase === 'playing') {
    st.stallCheck = now + STALL_CHECK_MS;
    // Once anyone has reported the result the fight is over; the result timers cover the rest.
    if (!st.seats[0].report && !st.seats[1].report) {
      const stale = ([0, 1] as Slot[]).map(
        (s) => st.seats[s].connected && now - Math.max(lastSeen[s], st.fightStart) > STALL_TIMEOUT_MS,
      );
      if (stale[0] && stale[1]) return finalize(st, -1, 'void', [0, 0]);
      if (stale[0]) return finalize(st, 1, 'forfeit', [0, 0]);
      if (stale[1]) return finalize(st, 0, 'forfeit', [0, 0]);
    }
  }
  if (st.resultWait !== null && st.resultWait <= now && st.phase === 'playing') {
    const rep = st.seats[0].report ?? st.seats[1].report;
    const slot = st.seats[0].report ? 0 : 1;
    // Only one side reported and the other stayed silent while connected: trust nothing, void the game.
    void slot;
    return finalize(st, -1, 'void', rep?.r ?? [0, 0]);
  }
  if (st.deadline !== null && st.deadline <= now) {
    switch (st.phase) {
      case 'waiting':
        return closeMatch(st, 'no_show');
      case 'select': {
        for (const s of st.seats) {
          if (!s.pick) {
            s.pick = {
              fighter: ONLINE_FIGHTERS[Math.floor(rand() * ONLINE_FIGHTERS.length)],
              stage: ONLINE_STAGES[Math.floor(rand() * ONLINE_STAGES.length)],
            };
          }
        }
        return startGame(st, now, rand);
      }
      case 'playing':
        return finalize(st, -1, 'void', [0, 0]);
      case 'results':
        return closeMatch(st, 'timeout');
    }
  }
  return [];
}
