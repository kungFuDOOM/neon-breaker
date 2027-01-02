import { describe, expect, it } from 'vitest';
import { createGameState } from './combat';
import { DailyChallengeStore } from './dailyChallenge';
import { ROSTER_ORDER } from './fighters';
import { ProgressStore } from './progress';
import {
  buildRecordsSummary,
  formatWinRate,
  getMostUsedFighter,
  MatchTelemetryTracker,
  RECORDS_STORAGE_KEY,
  RecordsStore,
  type RecordsStorage,
} from './records';

function memoryStorage(initial: Record<string, string> = {}): RecordsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('RecordsStore & summary calculations', () => {
  it('formats win rates cleanly', () => {
    expect(formatWinRate(0, 0)).toBe('--');
    expect(formatWinRate(3, 0)).toBe('100%');
    expect(formatWinRate(0, 4)).toBe('0%');
    expect(formatWinRate(2, 1)).toBe('67%');
  });

  it('tracks per-fighter wins, losses, draws, survival best, and lifetime combat stats', () => {
    const storage = memoryStorage();
    const store = new RecordsStore(storage);

    store.recordMatchOutcome('kael', 'win');
    store.recordMatchOutcome('kael', 'win');
    store.recordMatchOutcome('kael', 'loss');
    store.recordMatchOutcome('kael', 'draw');
    store.recordSurvivalBest('kael', 4);
    store.recordSurvivalBest('kael', 2); // never downgrades

    store.recordCombatStats({ parries: 3, perfectRounds: 1, superFinishes: 2, maxCombo: 7 });
    store.recordCombatStats({ parries: 2, maxCombo: 5 }); // maxCombo stays 7

    expect(store.recordClearedTrial('kael_trial_1')).toBe(true);
    expect(store.recordClearedTrial('kael_trial_1')).toBe(false);
    expect(store.recordTutorialCompleted()).toBe(true);
    expect(store.recordTutorialCompleted()).toBe(false);
    expect(store.recordArcadeNoContinueClear()).toBe(1);

    const reloaded = new RecordsStore(storage);
    expect(reloaded.getFighterRecord('kael')).toEqual({
      wins: 2,
      losses: 1,
      draws: 1,
      survivalBest: 4,
    });
    expect(reloaded.getData().combat).toEqual({
      totalParries: 5,
      perfectRounds: 1,
      superFinishes: 2,
      maxCombo: 7,
    });
    expect(reloaded.getData().clearedTrialIds).toEqual(['kael_trial_1']);
    expect(reloaded.getData().tutorialCompleted).toBe(true);
    expect(reloaded.getData().arcadeNoContinueClears).toBe(1);
  });

  it('selects most-used fighter by total matches and tie-breaks by wins, Arcade clears, and roster order', () => {
    const store = new RecordsStore(null);
    const progress = new ProgressStore(null);
    expect(getMostUsedFighter(store.getData(), progress.getData())).toBeNull();

    store.recordMatchOutcome('yumi', 'win');
    store.recordMatchOutcome('yumi', 'loss');
    store.recordMatchOutcome('nyx', 'win');
    store.recordMatchOutcome('nyx', 'win');
    // Both have 2 matches; nyx has 2 wins vs yumi's 1 win.
    expect(getMostUsedFighter(store.getData(), progress.getData())).toBe('nyx');

    // Add an Arcade clear for yumi and match nyx's 2 wins (now yumi has 3 matches -> wins outright).
    store.recordMatchOutcome('yumi', 'win');
    expect(getMostUsedFighter(store.getData(), progress.getData())).toBe('yumi');

    // Give nyx 1 loss so both have 3 matches and 2 wins; tie-break by Arcade clears.
    store.recordMatchOutcome('nyx', 'loss');
    progress.recordArcadeClear('nyx', 190_000);
    expect(getMostUsedFighter(store.getData(), progress.getData())).toBe('nyx');
  });

  it('builds a full 10-fighter summary merging Records, Progress, and Daily Challenge stores', () => {
    const records = new RecordsStore(null);
    const progress = new ProgressStore(null);
    const daily = new DailyChallengeStore(null);

    records.recordMatchOutcome('kael', 'win');
    records.recordMatchOutcome('kael', 'win');
    records.recordMatchOutcome('yumi', 'loss');
    records.recordSurvivalBest('kael', 6);
    records.recordCombatStats({ parries: 9, perfectRounds: 2, superFinishes: 1, maxCombo: 8 });
    progress.recordArcadeClear('kael', 125_430);
    progress.recordSurvivalStreak(6);
    daily.recordCompletion('2026-06-10');
    daily.recordCompletion('2026-06-11');

    const summary = buildRecordsSummary(
      records.getData(),
      progress.getData(),
      daily.getData(),
      '2026-06-11',
    );

    expect(summary.fighters).toHaveLength(ROSTER_ORDER.length);
    expect(summary.overview.totalWins).toBe(2);
    expect(summary.overview.totalLosses).toBe(1);
    expect(summary.overview.winRateText).toBe('67%');
    expect(summary.overview.mostUsedFighter).toBe('kael');
    expect(summary.overview.mostUsedMatches).toBe(2);
    expect(summary.overview.survivalBest).toBe(6);
    expect(summary.overview.dailyStreak).toBe(2);
    expect(summary.overview.dailyTotal).toBe(2);
    expect(summary.overview.arcadeTotalClears).toBe(1);
    expect(summary.overview.fightersClearedCount).toBe(1);

    const kaelRow = summary.fighters.find((f) => f.fighterId === 'kael')!;
    expect(kaelRow.wins).toBe(2);
    expect(kaelRow.arcadeClears).toBe(1);
    expect(kaelRow.bestArcadeTimeText).toBe('2:05.43');
    expect(kaelRow.survivalBest).toBe(6);
    expect(kaelRow.masteryBadge).toBe('★1');
  });

  it('recovers from corrupted JSON and merges concurrent tabs', () => {
    const broken = memoryStorage({ [RECORDS_STORAGE_KEY]: 'corrupted{{' });
    const recovered = new RecordsStore(broken);
    expect(recovered.getFighterRecord('kael').wins).toBe(0);

    const shared = memoryStorage();
    const tabA = new RecordsStore(shared);
    const tabB = new RecordsStore(shared);
    tabA.recordMatchOutcome('kael', 'win');
    tabA.recordClearedTrial('kael_trial_1');
    tabB.recordMatchOutcome('yumi', 'win');
    tabB.recordClearedTrial('yumi_trial_1');

    expect(tabB.getFighterRecord('kael').wins).toBe(1);
    expect(tabB.getFighterRecord('yumi').wins).toBe(1);
    expect(tabB.getData().clearedTrialIds).toEqual(['kael_trial_1', 'yumi_trial_1']);
  });
});

describe('MatchTelemetryTracker', () => {
  it('detects P1 parries once per event, peak combo, perfect rounds, and Super KO finishes', () => {
    const tracker = new MatchTelemetryTracker();
    const state = createGameState('kael', 'yumi', { skipIntro: true, mode: 'vsCpu' });

    // Emit P1 parry and P2 parry; only P1 counts, and duplicate tick with same event ID does not double count.
    state.vfxEvents.push(
      { id: 101, type: 'parrySpark', x: 300, y: 400, owner: 0, frame: 10 },
      { id: 102, type: 'parrySpark', x: 600, y: 400, owner: 1, frame: 10 },
    );
    state.fighters[0].comboCount = 4;
    const step1 = tracker.observeStep('fighting', state);
    expect(step1).toEqual({
      parriesDelta: 1,
      perfectRoundAwarded: false,
      superKoAwarded: false,
      newComboPeak: 4,
    });

    const step2 = tracker.observeStep('fighting', state);
    expect(step2.parriesDelta).toBe(0);
    expect(step2.newComboPeak).toBeNull();

    // Round 1 KO via Super Move with Perfect health.
    state.phase = 'koSlowMo';
    state.roundWinner = 0;
    state.perfectRound = true;
    state.fighters[0].lastContactMoveId = 'super';
    const koStep = tracker.observeStep('fighting', state);
    expect(koStep.perfectRoundAwarded).toBe(true);
    expect(koStep.superKoAwarded).toBe(true);
    expect(tracker.didLastRoundWinBySuper()).toBe(true);

    // Subsequent transition from koSlowMo -> roundEnd does not double award.
    state.phase = 'roundEnd';
    const afterKo = tracker.observeStep('koSlowMo', state);
    expect(afterKo.perfectRoundAwarded).toBe(false);
    expect(afterKo.superKoAwarded).toBe(false);

    // Round 2 Time Over win without Super clears didLastRoundWinBySuper.
    state.roundNumber = 2;
    state.phase = 'roundIntro';
    tracker.observeStep('roundEnd', state);
    state.phase = 'matchEnd';
    state.roundWinner = 0;
    state.perfectRound = false;
    state.fighters[0].currentMove = null;
    state.fighters[0].lastContactMoveId = 'heavy';
    const timeOver = tracker.observeStep('fighting', state);
    expect(timeOver.superKoAwarded).toBe(false);
    expect(tracker.didLastRoundWinBySuper()).toBe(false);
  });
});
