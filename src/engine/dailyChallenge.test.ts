import { describe, expect, it } from 'vitest';
import { createGameState, resetRound } from './combat';
import {
  DAILY_MODIFIER_ORDER,
  DAILY_STORAGE_KEY,
  DailyChallengeStore,
  evaluateDailyChallengeResult,
  generateDailyChallenge,
  getLocalDateKey,
  hashDateKey,
  isConsecutiveDateKey,
  isValidDateKey,
  type DailyStorage,
} from './dailyChallenge';
import { ROSTER_ORDER } from './fighters';
import { getArcadeStageForOpponent } from './stages';

function memoryStorage(initial: Record<string, string> = {}): DailyStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

function addDaysUtc(year: number, month: number, day: number, offset: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + offset));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

describe('Daily Challenge deterministic seeding & rules', () => {
  it('formats local dates as zero-padded YYYY-MM-DD and validates calendar dates', () => {
    expect(getLocalDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(getLocalDateKey(new Date(2026, 11, 31))).toBe('2026-12-31');

    expect(isValidDateKey('2026-04-15')).toBe(true);
    expect(isValidDateKey('2024-02-29')).toBe(true);
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2026-04-31')).toBe(false);
    expect(isValidDateKey('not-a-date')).toBe(false);
    expect(isValidDateKey(null)).toBe(false);
  });

  it('produces identical challenges for the same date and varies across dates', () => {
    const first = generateDailyChallenge('2026-07-19');
    const second = generateDailyChallenge('2026-07-19');
    expect(first).toEqual(second);
    expect(hashDateKey('2026-07-19')).toBe(hashDateKey('2026-07-19'));
    expect(hashDateKey('2026-07-19')).not.toBe(hashDateKey('2026-07-20'));
  });

  it('never generates mirror matches and exercises all 4 modifiers across 365 days', () => {
    const seenFighters = new Set<string>();
    const seenOpponents = new Set<string>();
    const seenModifiers = new Set<string>();

    for (let i = 0; i < 365; i++) {
      const dateKey = addDaysUtc(2026, 1, 1, i);
      const spec = generateDailyChallenge(dateKey);
      expect(spec.dateKey).toBe(dateKey);
      expect(ROSTER_ORDER).toContain(spec.fighterId);
      expect(ROSTER_ORDER).toContain(spec.opponentId);
      expect(spec.fighterId).not.toBe(spec.opponentId);
      expect(spec.stageId).toBe(getArcadeStageForOpponent(spec.opponentId));
      expect(spec.difficulty).toBe('normal');
      // Never use em or en dashes in user-facing copy.
      expect(spec.modifierTitle).not.toMatch(/[\u2013\u2014]/);
      expect(spec.modifierShort).not.toMatch(/[\u2013\u2014]/);
      expect(spec.modifierDesc).not.toMatch(/[\u2013\u2014]/);

      seenFighters.add(spec.fighterId);
      seenOpponents.add(spec.opponentId);
      seenModifiers.add(spec.modifierId);
    }

    expect(seenFighters.size).toBe(ROSTER_ORDER.length);
    expect(seenOpponents.size).toBe(ROSTER_ORDER.length);
    expect(seenModifiers.size).toBe(DAILY_MODIFIER_ORDER.length);
  });

  it('applies roundConfig rules in createGameState and preserves them across resetRound', () => {
    // Low health start (50% HP)
    const lowHp = createGameState('kael', 'yumi', {
      mode: 'vsCpu',
      roundConfig: { p1StartHealthRatio: 0.5 },
    });
    expect(lowHp.fighters[0].health).toBe(Math.round(lowHp.fighters[0].maxHealth * 0.5));
    resetRound(lowHp);
    expect(lowHp.fighters[0].health).toBe(Math.round(lowHp.fighters[0].maxHealth * 0.5));

    // Blitz timer (35s)
    const blitz = createGameState('kael', 'yumi', {
      mode: 'vsCpu',
      roundConfig: { roundTimeSeconds: 35 },
    });
    expect(blitz.roundTimerSeconds).toBe(35);
    expect(blitz.roundTimerFrames).toBe(35 * 60);
    resetRound(blitz);
    expect(blitz.roundTimerSeconds).toBe(35);

    // Super finisher (50% starting meter floor)
    const superFin = createGameState('kael', 'yumi', {
      mode: 'vsCpu',
      roundConfig: { p1StartMeter: 50 },
    });
    expect(superFin.fighters[0].superMeter).toBe(50);
    superFin.fighters[0].superMeter = 20;
    resetRound(superFin);
    expect(superFin.fighters[0].superMeter).toBe(50);
    superFin.fighters[0].superMeter = 85;
    resetRound(superFin);
    expect(superFin.fighters[0].superMeter).toBe(85);

    // Iron gauntlet (1 round, 135% P2 HP)
    const baseYumi = createGameState('kael', 'yumi', { mode: 'vsCpu' }).fighters[1].maxHealth;
    const iron = createGameState('kael', 'yumi', {
      mode: 'vsCpu',
      roundsToWin: 1,
      roundConfig: { p2HealthScale: 1.35 },
    });
    expect(iron.roundsToWin).toBe(1);
    expect(iron.fighters[1].maxHealth).toBe(Math.round(baseYumi * 1.35));
    expect(iron.fighters[1].health).toBe(iron.fighters[1].maxHealth);
  });

  it('evaluates standard and super_finish daily challenge outcomes accurately', () => {
    let superSpec = generateDailyChallenge('2026-01-01');
    let normalSpec = generateDailyChallenge('2026-01-01');
    for (let i = 0; i < 60; i++) {
      const candidate = generateDailyChallenge(addDaysUtc(2026, 1, 1, i));
      if (candidate.requiresSuperFinish) superSpec = candidate;
      else normalSpec = candidate;
    }
    expect(superSpec.requiresSuperFinish).toBe(true);
    expect(normalSpec.requiresSuperFinish).toBe(false);

    expect(
      evaluateDailyChallengeResult(normalSpec, { matchWinner: 0, finalRoundWonBySuper: false }),
    ).toEqual({ completed: true, reason: 'cleared' });
    expect(
      evaluateDailyChallengeResult(normalSpec, { matchWinner: 1, finalRoundWonBySuper: false }),
    ).toEqual({ completed: false, reason: 'lost' });
    expect(
      evaluateDailyChallengeResult(normalSpec, { matchWinner: 'draw', finalRoundWonBySuper: false }),
    ).toEqual({ completed: false, reason: 'lost' });

    expect(
      evaluateDailyChallengeResult(superSpec, { matchWinner: 0, finalRoundWonBySuper: false }),
    ).toEqual({ completed: false, reason: 'missed_super_finish' });
    expect(
      evaluateDailyChallengeResult(superSpec, { matchWinner: 0, finalRoundWonBySuper: true }),
    ).toEqual({ completed: true, reason: 'cleared' });
  });
});

describe('DailyChallengeStore streak & persistence', () => {
  it('checks consecutive days safely across DST transitions and leap years', () => {
    expect(isConsecutiveDateKey('2026-03-07', '2026-03-08')).toBe(true);
    expect(isConsecutiveDateKey('2026-03-08', '2026-03-09')).toBe(true);
    expect(isConsecutiveDateKey('2026-11-01', '2026-11-02')).toBe(true);
    expect(isConsecutiveDateKey('2024-02-28', '2024-02-29')).toBe(true);
    expect(isConsecutiveDateKey('2024-02-29', '2024-03-01')).toBe(true);
    expect(isConsecutiveDateKey('2026-03-08', '2026-03-10')).toBe(false);
    expect(isConsecutiveDateKey('2026-03-09', '2026-03-08')).toBe(false);
  });

  it('tracks consecutive-day streaks, idempotent same-day clears, and missed-day resets', () => {
    const storage = memoryStorage();
    const store = new DailyChallengeStore(storage);

    const r1 = store.recordCompletion('2026-05-01');
    expect(r1).toEqual({
      newlyCompleted: true,
      currentStreak: 1,
      bestStreak: 1,
      totalCompletions: 1,
    });
    expect(store.isCompleted('2026-05-01')).toBe(true);

    // Repeating same day is idempotent.
    const r1Repeat = store.recordCompletion('2026-05-01');
    expect(r1Repeat.newlyCompleted).toBe(false);
    expect(r1Repeat.currentStreak).toBe(1);
    expect(r1Repeat.totalCompletions).toBe(1);

    // Next consecutive day increments streak.
    const r2 = store.recordCompletion('2026-05-02');
    expect(r2).toEqual({
      newlyCompleted: true,
      currentStreak: 2,
      bestStreak: 2,
      totalCompletions: 2,
    });
    // Effective streak stays 2 today (05-02) and tomorrow (05-03), resets on 05-04.
    expect(store.getEffectiveStreak('2026-05-02')).toBe(2);
    expect(store.getEffectiveStreak('2026-05-03')).toBe(2);
    expect(store.getEffectiveStreak('2026-05-04')).toBe(0);

    // Completing after a missed day resets current streak to 1 while preserving bestStreak = 2.
    const r3 = store.recordCompletion('2026-05-05');
    expect(r3).toEqual({
      newlyCompleted: true,
      currentStreak: 1,
      bestStreak: 2,
      totalCompletions: 3,
    });

    // Reload preserves everything.
    const reloaded = new DailyChallengeStore(storage);
    expect(reloaded.getTotalCompletions()).toBe(3);
    expect(reloaded.getBestStreak()).toBe(2);
    expect(reloaded.getEffectiveStreak('2026-05-05')).toBe(1);
  });

  it('recovers from malformed storage and merges completions across tabs', () => {
    const broken = memoryStorage({ [DAILY_STORAGE_KEY]: '{not valid json' });
    const recovered = new DailyChallengeStore(broken);
    expect(recovered.getTotalCompletions()).toBe(0);
    expect(recovered.getBestStreak()).toBe(0);

    const shared = memoryStorage();
    const tabA = new DailyChallengeStore(shared);
    const tabB = new DailyChallengeStore(shared);
    tabA.recordCompletion('2026-08-01');
    tabB.recordCompletion('2026-08-02');
    expect(tabB.getTotalCompletions()).toBe(2);
    expect(tabB.getEffectiveStreak('2026-08-02')).toBe(2);
  });
});
