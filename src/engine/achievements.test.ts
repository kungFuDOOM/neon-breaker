import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENTS_STORAGE_KEY,
  AchievementsStore,
  ARCADE_SPEEDRUN_TARGET_MS,
  evaluateAchievementStatuses,
  type AchievementContext,
  type AchievementId,
  type AchievementsStorage,
} from './achievements';
import { DailyChallengeStore } from './dailyChallenge';
import { ROSTER_ORDER } from './fighters';
import { ProgressStore } from './progress';
import { RecordsStore } from './records';

function memoryStorage(initial: Record<string, string> = {}): AchievementsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

function emptyContext(): AchievementContext {
  return {
    records: new RecordsStore(null).getData(),
    progress: new ProgressStore(null).getData(),
    daily: new DailyChallengeStore(null).getData(),
  };
}

function isMet(ctx: AchievementContext, id: AchievementId): boolean {
  const status = evaluateAchievementStatuses(ctx).find((s) => s.def.id === id);
  if (!status) throw new Error(`Missing achievement ${id}`);
  return status.unlocked;
}

describe('Achievements catalog & thresholds', () => {
  it('defines 18 unique medals with clean copy and zero em/en dashes', () => {
    expect(ACHIEVEMENTS).toHaveLength(18);
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(18);

    for (const def of ACHIEVEMENTS) {
      expect(def.target).toBeGreaterThanOrEqual(1);
      expect(def.title).not.toMatch(/[\u2013\u2014]/);
      expect(def.description).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('keeps all 18 achievements locked on a brand-new profile', () => {
    const statuses = evaluateAchievementStatuses(emptyContext());
    expect(statuses.every((s) => !s.unlocked)).toBe(true);
  });

  it('unlocks each of the 18 achievements at its exact threshold', () => {
    // 1. first_victory
    const ctxWin = emptyContext();
    expect(isMet(ctxWin, 'first_victory')).toBe(false);
    ctxWin.records.fighters.kael = { wins: 1, losses: 0, draws: 0, survivalBest: 0 };
    expect(isMet(ctxWin, 'first_victory')).toBe(true);

    // 2-4. arcade_clear_1, arcade_clear_3, arcade_clear_all
    const ctxArc = emptyContext();
    const prog = new ProgressStore(null);
    prog.recordArcadeClear(ROSTER_ORDER[0], 300_000);
    ctxArc.progress = prog.getData();
    expect(isMet(ctxArc, 'arcade_clear_1')).toBe(true);
    expect(isMet(ctxArc, 'arcade_clear_3')).toBe(false);

    prog.recordArcadeClear(ROSTER_ORDER[1], 300_000);
    ctxArc.progress = prog.getData();
    expect(isMet(ctxArc, 'arcade_clear_3')).toBe(false);
    prog.recordArcadeClear(ROSTER_ORDER[2], 300_000);
    ctxArc.progress = prog.getData();
    expect(isMet(ctxArc, 'arcade_clear_3')).toBe(true);
    expect(isMet(ctxArc, 'arcade_clear_all')).toBe(false);

    for (let i = 3; i < ROSTER_ORDER.length; i++) {
      prog.recordArcadeClear(ROSTER_ORDER[i], 300_000);
    }
    ctxArc.progress = prog.getData();
    expect(isMet(ctxArc, 'arcade_clear_all')).toBe(true);

    // 5. arcade_speedrun (< 4:00)
    const ctxSpeed = emptyContext();
    const progSpeed = new ProgressStore(null);
    progSpeed.recordArcadeClear('kael', ARCADE_SPEEDRUN_TARGET_MS);
    ctxSpeed.progress = progSpeed.getData();
    expect(isMet(ctxSpeed, 'arcade_speedrun')).toBe(false);
    progSpeed.recordArcadeClear('kael', ARCADE_SPEEDRUN_TARGET_MS - 1);
    ctxSpeed.progress = progSpeed.getData();
    expect(isMet(ctxSpeed, 'arcade_speedrun')).toBe(true);

    // 6. arcade_no_continue
    const ctxNoCont = emptyContext();
    expect(isMet(ctxNoCont, 'arcade_no_continue')).toBe(false);
    ctxNoCont.records.arcadeNoContinueClears = 1;
    expect(isMet(ctxNoCont, 'arcade_no_continue')).toBe(true);

    // 7-8. survival_5, survival_10
    const ctxSurv = emptyContext();
    ctxSurv.progress.survivalBest = 4;
    expect(isMet(ctxSurv, 'survival_5')).toBe(false);
    ctxSurv.progress.survivalBest = 5;
    expect(isMet(ctxSurv, 'survival_5')).toBe(true);
    expect(isMet(ctxSurv, 'survival_10')).toBe(false);
    ctxSurv.progress.survivalBest = 10;
    expect(isMet(ctxSurv, 'survival_10')).toBe(true);

    // 9. perfect_round_1
    const ctxPerf = emptyContext();
    expect(isMet(ctxPerf, 'perfect_round_1')).toBe(false);
    ctxPerf.records.combat.perfectRounds = 1;
    expect(isMet(ctxPerf, 'perfect_round_1')).toBe(true);

    // 10-11. parry_5, parry_25
    const ctxParry = emptyContext();
    ctxParry.records.combat.totalParries = 4;
    expect(isMet(ctxParry, 'parry_5')).toBe(false);
    ctxParry.records.combat.totalParries = 5;
    expect(isMet(ctxParry, 'parry_5')).toBe(true);
    expect(isMet(ctxParry, 'parry_25')).toBe(false);
    ctxParry.records.combat.totalParries = 25;
    expect(isMet(ctxParry, 'parry_25')).toBe(true);

    // 12. super_finish_1
    const ctxSuper = emptyContext();
    expect(isMet(ctxSuper, 'super_finish_1')).toBe(false);
    ctxSuper.records.combat.superFinishes = 1;
    expect(isMet(ctxSuper, 'super_finish_1')).toBe(true);

    // 13. combo_6
    const ctxCombo = emptyContext();
    ctxCombo.records.combat.maxCombo = 5;
    expect(isMet(ctxCombo, 'combo_6')).toBe(false);
    ctxCombo.records.combat.maxCombo = 6;
    expect(isMet(ctxCombo, 'combo_6')).toBe(true);

    // 14. tutorial_clear
    const ctxTut = emptyContext();
    expect(isMet(ctxTut, 'tutorial_clear')).toBe(false);
    ctxTut.records.tutorialCompleted = true;
    expect(isMet(ctxTut, 'tutorial_clear')).toBe(true);

    // 15-16. combo_trial_1, combo_trial_5
    const ctxTrials = emptyContext();
    expect(isMet(ctxTrials, 'combo_trial_1')).toBe(false);
    ctxTrials.records.clearedTrialIds = ['kael_trial_1'];
    expect(isMet(ctxTrials, 'combo_trial_1')).toBe(true);
    expect(isMet(ctxTrials, 'combo_trial_5')).toBe(false);
    ctxTrials.records.clearedTrialIds = [
      'kael_trial_1',
      'kael_trial_2',
      'yumi_trial_1',
      'gaius_trial_1',
      'nyx_trial_1',
    ];
    expect(isMet(ctxTrials, 'combo_trial_5')).toBe(true);

    // 17-18. daily_1, daily_streak_3
    const ctxDaily = emptyContext();
    const dailyStore = new DailyChallengeStore(null);
    dailyStore.recordCompletion('2026-09-01');
    ctxDaily.daily = dailyStore.getData();
    expect(isMet(ctxDaily, 'daily_1')).toBe(true);
    expect(isMet(ctxDaily, 'daily_streak_3')).toBe(false);
    dailyStore.recordCompletion('2026-09-02');
    dailyStore.recordCompletion('2026-09-03');
    ctxDaily.daily = dailyStore.getData();
    expect(isMet(ctxDaily, 'daily_streak_3')).toBe(true);
  });
});

describe('AchievementsStore persistence & deduplication', () => {
  it('returns only newly unlocked medals on sync and never re-emits them after reload', () => {
    const storage = memoryStorage();
    const store = new AchievementsStore(storage);
    const ctx = emptyContext();

    expect(store.sync(ctx, 1000)).toEqual([]);

    ctx.records.fighters.kael = { wins: 1, losses: 0, draws: 0, survivalBest: 0 };
    ctx.records.combat.perfectRounds = 1;
    const firstUnlock = store.sync(ctx, 2000);
    expect(firstUnlock.map((a) => a.id)).toEqual(['first_victory', 'perfect_round_1']);
    expect(store.getUnlockedCount()).toBe(2);

    // Second sync with same context emits nothing.
    expect(store.sync(ctx, 3000)).toEqual([]);

    // Reload from storage: previously unlocked medals stay unlocked and do not fire again.
    const reloaded = new AchievementsStore(storage);
    expect(reloaded.getUnlockedCount()).toBe(2);
    expect(reloaded.isUnlocked('first_victory')).toBe(true);
    expect(reloaded.sync(ctx, 4000)).toEqual([]);

    // Unlocking a third medal only emits the new one.
    ctx.records.tutorialCompleted = true;
    const nextUnlock = reloaded.sync(ctx, 5000);
    expect(nextUnlock.map((a) => a.id)).toEqual(['tutorial_clear']);
    expect(reloaded.getUnlockedCount()).toBe(3);
  });

  it('recovers from malformed storage and keeps earliest unlock timestamps across tabs', () => {
    const broken = memoryStorage({ [ACHIEVEMENTS_STORAGE_KEY]: 'not-json' });
    const recovered = new AchievementsStore(broken);
    expect(recovered.getUnlockedCount()).toBe(0);

    const shared = memoryStorage();
    const tabA = new AchievementsStore(shared);
    const tabB = new AchievementsStore(shared);

    const ctxA = emptyContext();
    ctxA.records.tutorialCompleted = true;
    tabA.sync(ctxA, 1500);

    const ctxB = emptyContext();
    ctxB.records.combat.superFinishes = 1;
    tabB.sync(ctxB, 2500);

    expect(tabB.isUnlocked('tutorial_clear')).toBe(true);
    expect(tabB.isUnlocked('super_finish_1')).toBe(true);
    expect(tabB.getData().unlockedAt.tutorial_clear).toBe(1500);
    expect(tabB.getData().unlockedAt.super_finish_1).toBe(2500);
  });
});
