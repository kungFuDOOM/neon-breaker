import { describe, expect, it } from 'vitest';
import { buildArcadeLadder, getFighterDef } from './fighters';
import { PALETTE_ORDER, type PaletteId } from './palettes';
import { ProgressStore } from './progress';
import {
  applyArcadeFightResult,
  ARCADE_RUN_STORAGE_KEY,
  buildArcadeStageSequence,
  createArcadeRunSave,
  createSurvivalRunSave,
  formatArcadeResumeSubtitle,
  formatSurvivalResumeSubtitle,
  parseSavedArcadeRun,
  parseSavedSurvivalRun,
  prepareArcadeResume,
  resolveSavedPalette,
  RUN_SAVE_VERSION,
  RunSaveCoordinator,
  RunSaveStore,
  SURVIVAL_RUN_STORAGE_KEY,
  toSurvivalRun,
  type RunSaveStorage,
} from './runSave';
import { createSurvivalRun, getSurvivalEncounter } from './survival';
import { FPS } from './types';

function createMemoryStorage(): RunSaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createThrowingStorage(): RunSaveStorage {
  return {
    getItem: () => {
      throw new Error('storage blocked');
    },
    setItem: () => {
      throw new Error('quota exceeded');
    },
    removeItem: () => {
      throw new Error('storage blocked');
    },
  };
}

describe('runSave serialization, validation, and storage safety', () => {
  it('round-trips regular (9-fight) and kurogane (10-fight) Arcade saves', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);

    const kaelRun = createArcadeRunSave({
      runId: 'arc-kael-1',
      fighterId: 'kael',
      palette: 'ex',
      difficulty: 'hard',
      ladderIndex: 3,
      fightFrames: 4200,
      roundsWon: 6,
      roundsLost: 1,
      continuesUsed: 1,
      awaitingContinue: false,
      clearCountAtStart: 2,
      now: 1700000000000,
    });
    expect(kaelRun.ladder.length).toBe(9);
    expect(kaelRun.stages.length).toBe(9);
    store.saveArcadeRun(kaelRun);
    expect(store.loadArcadeRun()).toEqual(kaelRun);

    const kuroRun = createArcadeRunSave({
      runId: 'arc-kuro-1',
      fighterId: 'kurogane',
      palette: 'gold',
      difficulty: 'normal',
      ladderIndex: 9,
      fightFrames: 9000,
      roundsWon: 18,
      roundsLost: 3,
      continuesUsed: 0,
      awaitingContinue: true,
      clearCountAtStart: 10,
      now: 1700000001000,
    });
    expect(kuroRun.ladder.length).toBe(10);
    expect(kuroRun.stages.length).toBe(10);
    store.saveArcadeRun(kuroRun);
    expect(store.loadArcadeRun()).toEqual(kuroRun);
  });

  it('round-trips Survival saves independently of Arcade saves', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);

    const arcade = createArcadeRunSave({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      clearCountAtStart: 0,
      now: 1000,
    });
    const surRun = createSurvivalRun('yumi', 4242);
    const savedSur = createSurvivalRunSave(surRun, 'overdrive', true, {
      runId: 'sur-yumi-1',
      now: 2000,
    });

    store.saveArcadeRun(arcade);
    store.saveSurvivalRun(savedSur);

    expect(store.loadArcadeRun()?.runId).toBe(arcade.runId);
    expect(store.loadSurvivalRun()).toEqual(savedSur);
    expect(toSurvivalRun(savedSur)).toEqual(surRun);

    store.clearArcadeRun();
    expect(store.loadArcadeRun()).toBeNull();
    expect(store.loadSurvivalRun()).toEqual(savedSur);
  });

  it('rejects corrupt, outdated, or out-of-bounds Arcade saves', () => {
    const valid = createArcadeRunSave({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      clearCountAtStart: 0,
      now: 1000,
    });

    expect(parseSavedArcadeRun(null)).toBeNull();
    expect(parseSavedArcadeRun('')).toBeNull();
    expect(parseSavedArcadeRun('{broken json')).toBeNull();
    expect(parseSavedArcadeRun('[]')).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, version: 0 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, version: RUN_SAVE_VERSION + 1 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, runId: '' }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, fighterId: 'unknown' }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, palette: 'platinum' }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, difficulty: 'insane' }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, ladder: valid.ladder.slice(0, 5) }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, stages: valid.stages.slice(0, 5) }))).toBeNull();
    expect(
      parseSavedArcadeRun(JSON.stringify({ ...valid, stages: ['invalid_stage', ...valid.stages.slice(1)] })),
    ).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, ladderIndex: -1 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, ladderIndex: 9 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, ladderIndex: 1.5 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, fightFrames: -5 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, roundsWon: 2.3 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, continuesUsed: -1 }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, awaitingContinue: 'yes' }))).toBeNull();
    expect(parseSavedArcadeRun(JSON.stringify({ ...valid, pendingEnding: true }))).toBeNull();
  });

  it('rejects corrupt or out-of-bounds Survival saves', () => {
    const surRun = createSurvivalRun('kael', 99);
    const valid = createSurvivalRunSave(surRun, 'default', false, { runId: 'sur-1', now: 1000 });
    const maxHp = getFighterDef('kael').maxHealth;

    expect(parseSavedSurvivalRun(null)).toBeNull();
    expect(parseSavedSurvivalRun('not-json')).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, version: 2 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, fighterId: 'ghost' }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, order: valid.order.slice(0, 3) }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, index: valid.order.length }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, health: 0 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, health: maxHp + 1 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, lastHeal: maxHp + 10 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, streak: -1 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, cycle: -1 }))).toBeNull();
    expect(parseSavedSurvivalRun(JSON.stringify({ ...valid, seed: 12.34 }))).toBeNull();
  });

  it('handles null or throwing storage gracefully without throwing', () => {
    const nullStore = new RunSaveStore(null);
    const sample = createArcadeRunSave({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      clearCountAtStart: 0,
      now: 1000,
    });
    expect(nullStore.loadArcadeRun()).toBeNull();
    expect(() => nullStore.saveArcadeRun(sample)).not.toThrow();
    expect(() => nullStore.clearArcadeRun()).not.toThrow();

    const throwingStore = new RunSaveStore(createThrowingStorage());
    expect(throwingStore.loadArcadeRun()).toBeNull();
    expect(throwingStore.loadSurvivalRun()).toBeNull();
    expect(() => throwingStore.saveArcadeRun(sample)).not.toThrow();
    expect(() => throwingStore.clearArcadeRun()).not.toThrow();
    expect(() => throwingStore.clearSurvivalRun()).not.toThrow();
  });

  it('clamps locked mastery palettes to default while preserving unlocked tiers', () => {
    const storage = createMemoryStorage();
    const progress = new ProgressStore(storage);
    // 0 clears: only 'default' unlocked
    for (const tier of PALETTE_ORDER) {
      const resolved = resolveSavedPalette('kael', tier, (id, pal) => progress.isTierUnlocked(id, pal));
      expect(resolved).toBe('default');
    }

    // Unlock 3 clears -> ex and overdrive unlocked, apex and gold still locked
    progress.recordArcadeClear('kael', 60000);
    progress.recordArcadeClear('kael', 59000);
    progress.recordArcadeClear('kael', 58000);

    const check = (id: 'kael', pal: PaletteId) => progress.isTierUnlocked(id, pal);
    expect(resolveSavedPalette('kael', 'default', check)).toBe('default');
    expect(resolveSavedPalette('kael', 'ex', check)).toBe('ex');
    expect(resolveSavedPalette('kael', 'overdrive', check)).toBe('overdrive');
    expect(resolveSavedPalette('kael', 'apex', check)).toBe('default');
    expect(resolveSavedPalette('kael', 'gold', check)).toBe('default');
  });

  it('formats resume subtitles accurately with zero em or en dashes', () => {
    const kaelRun = createArcadeRunSave({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      ladderIndex: 3,
      clearCountAtStart: 0,
      now: 1000,
    });
    const kuroRun = createArcadeRunSave({
      fighterId: 'kurogane',
      palette: 'default',
      difficulty: 'hard',
      ladderIndex: 9,
      clearCountAtStart: 0,
      now: 1000,
    });
    const pendingEndingRun = createArcadeRunSave({
      fighterId: 'nyx',
      palette: 'default',
      difficulty: 'normal',
      ladderIndex: 8,
      pendingEnding: true,
      clearSummary: {
        timeMs: 90000,
        bestTimeMs: 90000,
        isNewBestTime: true,
        clears: 1,
        highestNewlyUnlocked: 'ex',
        exNewlyUnlocked: true,
        winQuote: 'Victory.',
      },
      clearCountAtStart: 0,
      now: 1000,
    });
    const surRun = createSurvivalRunSave(
      { ...createSurvivalRun('yumi', 7), streak: 4, index: 4 },
      'default',
      false,
      { now: 1000 },
    );

    const samples = [
      formatArcadeResumeSubtitle(kaelRun, false),
      formatArcadeResumeSubtitle(kaelRun, true),
      formatArcadeResumeSubtitle(kuroRun, false),
      formatArcadeResumeSubtitle(pendingEndingRun, false),
      formatSurvivalResumeSubtitle(surRun),
    ];

    expect(samples[0]).toBe('KAEL · Resume at Fight 4 of 9 (Round 1)');
    expect(samples[1]).toBe('KAEL · Resume at Fight 4 of 9');
    expect(samples[2]).toBe('KUROGANE · Resume at Fight 10 of 10 (Round 1)');
    expect(samples[3]).toBe('NYX · Watch Ending');
    expect(samples[4]).toBe('YUMI · Resume at Fight 5 (Streak 4)');

    for (const text of samples) {
      expect(text).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe('RunSaveCoordinator integration (main.ts persistence flows)', () => {
  it('saves Arcade progress across fights, advances without double-counting, and resumes cleanly', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);
    const progress = new ProgressStore(storage);
    let clock = 1000;
    const coord = new RunSaveCoordinator(store, progress, () => (clock += 100));

    const ladder = buildArcadeLadder('kael');
    const stages = buildArcadeStageSequence(ladder);

    // Start new Arcade run
    const started = coord.startNewArcadeRun({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      ladder,
      stages,
    });
    expect(started.ladderIndex).toBe(0);
    expect(storage.map.has(ARCADE_RUN_STORAGE_KEY)).toBe(true);

    // Win Fight 1 (2-1, 1800 frames)
    const fight1 = coord.recordArcadeFightEnd({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      arcadeStage: 1,
      ladder,
      stages,
      fightFrames: 1800,
      roundsWonBeforeFight: 0,
      roundsLostBeforeFight: 0,
      continuesUsed: 0,
      matchWinner: 0,
      roundWins: [2, 1],
      winQuoteText: 'Onward.',
    });
    expect(fight1.outcome).toBe('advance');
    expect(fight1.clearResult).toBeNull();
    // Immediately persisted at Fight 2 (ladderIndex = 1)
    expect(store.loadArcadeRun()?.ladderIndex).toBe(1);
    expect(store.loadArcadeRun()?.roundsWon).toBe(2);
    expect(store.loadArcadeRun()?.roundsLost).toBe(1);

    // Hide while on Stage Clear modal or during ArcadeMapScene travel preserves Fight 2
    coord.persistActiveArcadeRun({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      arcadeStage: 1,
      ladder,
      stages,
      fightFrames: 1800,
      roundsWon: 2,
      roundsLost: 1,
      continuesUsed: 0,
      canAdvanceStage: true,
      inTravel: true,
    });
    expect(store.loadArcadeRun()?.ladderIndex).toBe(1);

    // Simulate reload with a fresh coordinator reading the same storage
    const afterReload = new RunSaveCoordinator(new RunSaveStore(storage), new ProgressStore(storage));
    const resumed = afterReload.resumeArcadeRun();
    expect(resumed?.kind).toBe('fight');
    if (resumed?.kind === 'fight') {
      expect(resumed.stageNumber).toBe(2);
      expect(resumed.run.ladderIndex).toBe(1);
      expect(resumed.run.roundsWon).toBe(2);
      expect(resumed.run.roundsLost).toBe(1);
      expect(resumed.run.fightFrames).toBe(1800);
    }
  });

  it('handles Arcade final boss win: records clear once, replays pending ending without re-clearing, clears on ending finish, and never resurrects', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);
    const progress = new ProgressStore(storage);
    const coord = new RunSaveCoordinator(store, progress, () => 5000);

    const ladder = buildArcadeLadder('kael');
    const stages = buildArcadeStageSequence(ladder);
    coord.startNewArcadeRun({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      ladder,
      stages,
    });

    // Final boss win (Fight 9 of 9)
    const fightFrames = 60 * FPS; // 60s
    const winRes = coord.recordArcadeFightEnd({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      arcadeStage: ladder.length,
      ladder,
      stages,
      fightFrames,
      roundsWonBeforeFight: 16,
      roundsLostBeforeFight: 2,
      continuesUsed: 0,
      matchWinner: 0,
      roundWins: [2, 0],
      winQuoteText: 'Final blow landed.',
    });

    expect(winRes.outcome).toBe('cleared');
    expect(winRes.clearResult?.clears).toBe(1);
    expect(winRes.clearResult?.exNewlyUnlocked).toBe(true);
    expect(progress.getClearCount('kael')).toBe(1);

    // Pending ending checkpoint is retained until the ending finishes or is skipped
    const pendingSave = store.loadArcadeRun();
    expect(pendingSave?.pendingEnding).toBe(true);
    expect(pendingSave?.clearSummary?.clears).toBe(1);

    // Late hide-time persist during victory pose or cutscene must not overwrite pendingEnding or reactivate fight
    expect(
      coord.persistActiveArcadeRun({
        fighterId: 'kael',
        palette: 'default',
        difficulty: 'normal',
        arcadeStage: ladder.length,
        ladder,
        stages,
        fightFrames,
        roundsWon: 18,
        roundsLost: 2,
        continuesUsed: 0,
      }),
    ).toBeNull();

    // Simulate reload before watching ending: resuming replays ONLY the ending and NEVER records another clear!
    const reloadedProgress = new ProgressStore(storage);
    const reloadedCoord = new RunSaveCoordinator(new RunSaveStore(storage), reloadedProgress);
    const resumeEnding = reloadedCoord.resumeArcadeRun();
    expect(resumeEnding?.kind).toBe('ending');
    expect(reloadedProgress.getClearCount('kael')).toBe(1);

    // Ending finishes or is skipped -> clears saved run permanently and marks ending watched
    reloadedCoord.finishArcadeEnding('kael');
    expect(reloadedCoord.loadArcadeRun()).toBeNull();
    expect(storage.map.has(ARCADE_RUN_STORAGE_KEY)).toBe(false);
    expect(reloadedProgress.isEndingUnlocked('kael')).toBe(true);
    expect(reloadedProgress.getClearCount('kael')).toBe(1);

    // Late hide/save after ending finishes must NEVER resurrect the cleared save
    expect(
      reloadedCoord.persistActiveArcadeRun({
        fighterId: 'kael',
        palette: 'default',
        difficulty: 'normal',
        arcadeStage: ladder.length,
        ladder,
        stages,
        fightFrames,
        roundsWon: 18,
        roundsLost: 2,
        continuesUsed: 0,
      }),
    ).toBeNull();
    expect(storage.map.has(ARCADE_RUN_STORAGE_KEY)).toBe(false);
  });

  it('handles Arcade loss -> Continue vs declined Continue and Abandon', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);
    const progress = new ProgressStore(storage);
    const coord = new RunSaveCoordinator(store, progress, () => 9000);

    const ladder = buildArcadeLadder('yumi');
    const stages = buildArcadeStageSequence(ladder);
    coord.startNewArcadeRun({
      fighterId: 'yumi',
      palette: 'default',
      difficulty: 'normal',
      ladder,
      stages,
    });

    // Loss on Fight 3
    const loss = coord.recordArcadeFightEnd({
      fighterId: 'yumi',
      palette: 'default',
      difficulty: 'normal',
      arcadeStage: 3,
      ladder,
      stages,
      fightFrames: 3000,
      roundsWonBeforeFight: 4,
      roundsLostBeforeFight: 0,
      continuesUsed: 0,
      matchWinner: 1,
      roundWins: [1, 2],
      winQuoteText: '',
    });
    expect(loss.outcome).toBe('loss');
    expect(store.loadArcadeRun()?.awaitingContinue).toBe(true);
    expect(store.loadArcadeRun()?.ladderIndex).toBe(2);

    // Resuming from an awaitingContinue save increments continuesUsed and keeps Fight 3
    const resumed = prepareArcadeResume(store.loadArcadeRun()!, () => true, 9500);
    expect(resumed.kind).toBe('fight');
    if (resumed.kind === 'fight') {
      expect(resumed.stageNumber).toBe(3);
      expect(resumed.run.continuesUsed).toBe(1);
      expect(resumed.run.awaitingContinue).toBe(false);
    }

    // Declining Continue clears the save immediately and prevents resurrection
    coord.declineArcadeContinue();
    expect(store.loadArcadeRun()).toBeNull();
    expect(
      coord.persistActiveArcadeRun({
        fighterId: 'yumi',
        palette: 'default',
        difficulty: 'normal',
        arcadeStage: 3,
        ladder,
        stages,
        fightFrames: 3000,
        roundsWon: 5,
        roundsLost: 2,
        continuesUsed: 0,
      }),
    ).toBeNull();
    expect(store.loadArcadeRun()).toBeNull();

    // Abandon from Title clears save without wiping ProgressStore unlocks
    progress.recordArcadeClear('yumi', 75000);
    coord.startNewArcadeRun({
      fighterId: 'yumi',
      palette: 'ex',
      difficulty: 'hard',
      ladder,
      stages,
    });
    expect(store.loadArcadeRun()).not.toBeNull();
    coord.abandonArcadeRun();
    expect(store.loadArcadeRun()).toBeNull();
    expect(progress.getClearCount('yumi')).toBe(1);
  });

  it('handles Survival progression (including Boss Rush), resume, loss clearing, and abandon', () => {
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);
    const progress = new ProgressStore(storage);
    const coord = new RunSaveCoordinator(store, progress, () => 12000);

    let run = createSurvivalRun('kael', 777);
    coord.startNewSurvivalRun(run, 'default', false);
    expect(storage.map.has(SURVIVAL_RUN_STORAGE_KEY)).toBe(true);

    // Advance into Boss Rush (Wave 3)
    for (let i = 0; i < 6; i += 1) {
      const res = coord.recordSurvivalFightEnd({
        run,
        palette: 'default',
        matchWinner: 0,
        remainingHealth: 600,
        previousNewRecord: false,
      });
      expect(res.outcome).toBe('win');
      run = res.nextRun;
    }
    expect(getSurvivalEncounter(run).isBossRush).toBe(true);
    expect(progress.getSurvivalBest()).toBe(6);

    // Save & Quit from Boss Rush, reload, and resume cleanly
    coord.saveAndQuitSurvival(run, 'default', true);
    const reloaded = new RunSaveCoordinator(new RunSaveStore(storage), new ProgressStore(storage));
    const resumed = reloaded.resumeSurvivalRun();
    expect(resumed).not.toBeNull();
    expect(resumed!.run.streak).toBe(6);
    expect(resumed!.run.health).toBe(run.health);
    expect(getSurvivalEncounter(resumed!.run).isBossRush).toBe(true);

    // Loss (Game Over) immediately clears Survival save and prevents resurrection
    const over = reloaded.recordSurvivalFightEnd({
      run: resumed!.run,
      palette: resumed!.effectivePalette,
      matchWinner: 1,
      remainingHealth: 0,
      previousNewRecord: true,
    });
    expect(over.outcome).toBe('over');
    expect(store.loadSurvivalRun()).toBeNull();
    expect(reloaded.persistActiveSurvivalRun(resumed!.run, 'default', true)).toBeNull();
    expect(store.loadSurvivalRun()).toBeNull();
    expect(progress.getSurvivalBest()).toBe(6);
  });

  it('pure applyArcadeFightResult handles advance, cleared, and loss transitions', () => {
    const start = createArcadeRunSave({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      ladderIndex: 0,
      clearCountAtStart: 0,
      now: 100,
    });
    const adv = applyArcadeFightResult(start, {
      matchWinner: 0,
      roundWins: [2, 0],
      fightFrames: 900,
      now: 200,
    });
    expect(adv.outcome).toBe('advance');
    expect(adv.nextRun.ladderIndex).toBe(1);

    const loss = applyArcadeFightResult(adv.nextRun, {
      matchWinner: 'draw',
      roundWins: [1, 1],
      fightFrames: 1800,
      now: 300,
    });
    expect(loss.outcome).toBe('loss');
    expect(loss.nextRun.awaitingContinue).toBe(true);
    expect(loss.nextRun.ladderIndex).toBe(1);
  });
});
