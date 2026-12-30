import { describe, expect, it } from 'vitest';
import { computeAiInput, createAiState } from './ai';
import { createGameState, GATLING_CANCEL_MAP, stepGame } from './combat';
import {
  COMBO_TRIALS,
  createComboTrialProgress,
  getFighterComboTrials,
  notifyComboTrialReset,
  recordComboTrialHit,
  selectComboTrial,
  tickComboTrialBanner,
} from './comboTrials';
import { FIGHTERS, ROSTER_ORDER } from './fighters';
import {
  computeMoveFrameData,
  createInputHistoryState,
  createTrainingTracker,
  DEFAULT_INPUT_HISTORY_LIMIT,
  directionToArrow,
  DUMMY_GUARD_ORDER,
  formatFrameAdvantage,
  getDummyGuardLabel,
  nextDummyGuardMode,
  recordInputHistoryFrame,
  resetInputHistory,
  stepTrainingTracker,
} from './trainingData';
import {
  createDefaultTrainingConfig,
  createEmptyInput,
  type FighterId,
  type InputState,
  type NumpadDirection,
} from './types';

function makeInput(overrides: Partial<InputState> = {}): InputState {
  return { ...createEmptyInput(), ...overrides };
}

function stepTrainingFrames(
  state: ReturnType<typeof createGameState>,
  tracker: ReturnType<typeof createTrainingTracker>,
  ai: ReturnType<typeof createAiState>,
  frames: number,
  p1InputFn: (i: number) => InputState = () => createEmptyInput(),
): void {
  for (let i = 0; i < frames; i++) {
    const p1In = p1InputFn(i);
    const p2In = computeAiInput(state, 1, ai);
    stepGame(state, [p1In, p2In]);
    stepTrainingTracker(tracker, state, p1In);
  }
}

describe('Training Mode Frame Data', () => {
  it('defaults showFrameData to true in createDefaultTrainingConfig()', () => {
    const cfg = createDefaultTrainingConfig();
    expect(cfg.showFrameData).toBe(true);
    expect(cfg.dummyGuard).toBe('off');
  });

  it('computes canonical startup, active, recovery, and hit/block advantage across move types', () => {
    // Single-hit normal: Kael light (s=4, a=3, r=5, tot=12, hs=16, bs=10 => +8 / +2)
    const jab = computeMoveFrameData('kael', 'light', 'hit');
    expect(jab.startup).toBe(4);
    expect(jab.active).toBe(3);
    expect(jab.recovery).toBe(5);
    expect(jab.totalFrames).toBe(12);
    expect(jab.onHit).toBe(8);
    expect(jab.onBlock).toBe(2);
    expect(jab.onHitText).toBe('+8');
    expect(jab.onBlockText).toBe('+2');
    expect(jab.lastOutcome).toBe('hit');

    // Knockdown low: Kael sweep (s=7, a=5, r=18, tot=30, hs=26, bs=13, kd=true => KD / -10)
    const sweep = computeMoveFrameData('kael', 'sweep', 'block');
    expect(sweep.isKnockdown).toBe(true);
    expect(sweep.onHitText).toBe('KD');
    expect(sweep.onBlock).toBe(-10);
    expect(sweep.onBlockText).toBe('-10');

    // Unblockable throw: Kael throw
    const grab = computeMoveFrameData('kael', 'throw', 'hit');
    expect(grab.isThrow).toBe(true);
    expect(grab.onBlock).toBeNull();
    expect(grab.onBlockText).toBe('--');
    expect(grab.onHitText).toBe('KD');

    // Multi-hit special: Kael special2 (Rising Dragon)
    const dp = computeMoveFrameData('kael', 'special2', 'whiff');
    expect(dp.startup).toBe(4);
    expect(dp.totalFrames).toBe(42);
    expect(dp.isKnockdown).toBe(true);
    expect(dp.onHitText).toBe('KD');

    // Projectile special: Kael special1 (Ember Wave)
    const fireball = computeMoveFrameData('kael', 'special1', 'hit');
    expect(fireball.isProjectile).toBe(true);
    expect(fireball.startup).toBe(12);
    expect(fireball.totalFrames).toBe(39);

    // Nyx punishable specials (-10 on block)
    const nyxSp1 = computeMoveFrameData('nyx', 'special1', 'block');
    const nyxSp2 = computeMoveFrameData('nyx', 'special2', 'block');
    expect(nyxSp1.onBlock).toBe(-10);
    expect(nyxSp1.onBlockText).toBe('-10');
    expect(nyxSp2.onBlock).toBe(-10);
    expect(nyxSp2.onBlockText).toBe('-10');
  });

  it('formats frame advantage cleanly without em or en dashes', () => {
    expect(formatFrameAdvantage(5)).toBe('+5');
    expect(formatFrameAdvantage(0)).toBe('0');
    expect(formatFrameAdvantage(-7)).toBe('-7');
    expect(formatFrameAdvantage(3, { isKnockdown: true })).toBe('KD');
    expect(formatFrameAdvantage(null, { isUnblockable: true })).toBe('--');
  });

  it('tracks live whiff, hit, block, and projectile contact via TrainingTracker', () => {
    const state = createGameState('kael', 'yumi', {
      mode: 'training',
      skipIntro: true,
      trainingConfig: { dummyGuard: 'off' },
    });
    const tracker = createTrainingTracker('kael');
    const ai = createAiState('normal', 1);

    // Far apart -> whiff
    state.fighters[0].x = 200;
    state.fighters[1].x = 700;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ light: true }));
    stepTrainingFrames(state, tracker, ai, 12);
    expect(tracker.lastMoveData?.moveId).toBe('light');
    expect(tracker.lastMoveData?.lastOutcome).toBe('whiff');

    // Close range -> hit
    state.fighters[0].x = 400;
    state.fighters[1].x = 490;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ light: true }));
    stepTrainingFrames(state, tracker, ai, 10);
    expect(tracker.lastMoveData?.moveId).toBe('light');
    expect(tracker.lastMoveData?.lastOutcome).toBe('hit');

    // Switch dummy to always guard -> block
    state.trainingConfig.dummyGuard = 'always';
    stepTrainingFrames(state, tracker, ai, 35);
    state.fighters[0].x = 400;
    state.fighters[1].x = 490;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ heavy: true }));
    stepTrainingFrames(state, tracker, ai, 16);
    expect(tracker.lastMoveData?.moveId).toBe('heavy');
    expect(tracker.lastMoveData?.lastOutcome).toBe('block');

    // Projectile contact attribution -> special1
    state.trainingConfig.dummyGuard = 'off';
    stepTrainingFrames(state, tracker, ai, 30);
    state.fighters[0].x = 320;
    state.fighters[1].x = 540;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ special1: true }));
    stepTrainingFrames(state, tracker, ai, 45);
    expect(tracker.lastMoveData?.moveId).toBe('special1');
    expect(tracker.lastMoveData?.lastOutcome).toBe('hit');
  });
});

describe('Training Mode 3-State Guard (After First Hit)', () => {
  it('cycles guard mode off -> afterFirstHit -> always -> off with crisp labels', () => {
    expect(DUMMY_GUARD_ORDER).toEqual(['off', 'afterFirstHit', 'always']);
    expect(nextDummyGuardMode('off')).toBe('afterFirstHit');
    expect(nextDummyGuardMode('afterFirstHit')).toBe('always');
    expect(nextDummyGuardMode('always')).toBe('off');

    expect(getDummyGuardLabel('off')).toBe('GUARD: OFF');
    expect(getDummyGuardLabel('afterFirstHit')).toBe('GUARD: 1ST HIT');
    expect(getDummyGuardLabel('always')).toBe('GUARD: ALWAYS');
  });

  it('allows true combos, blocks dropped follow-ups (including lows), and resets even with autoRegenHp=false', () => {
    const state = createGameState('kael', 'yumi', {
      mode: 'training',
      skipIntro: true,
      trainingConfig: {
        dummyGuard: 'afterFirstHit',
        autoRegenHp: false,
      },
    });
    const tracker = createTrainingTracker('kael');
    const ai = createAiState('normal', 7);

    state.fighters[0].x = 400;
    state.fighters[1].x = 485;

    // 1. First hit connects unblocked and arms trainingGuardActive
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ light: true }));
    stepTrainingFrames(state, tracker, ai, 5);
    expect(state.fighters[0].comboCount).toBe(1);
    expect(state.fighters[1].trainingGuardActive).toBe(true);

    // 2. True cancel (light -> heavy) connects cleanly during hitstun
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ heavy: true }));
    stepTrainingFrames(state, tracker, ai, 14);
    expect(state.fighters[0].comboCount).toBe(2);
    expect(tracker.lastMoveData?.lastOutcome).toBe('hit');

    // 3. Wait just long enough for hitstun to end (combo drops), but < 30 idle frames
    let wait = 0;
    while (
      (state.fighters[1].state === 'hitstun' || state.fighters[1].comboHitsTaken > 0) &&
      wait < 45
    ) {
      stepTrainingFrames(state, tracker, ai, 1);
      wait++;
    }
    expect(state.fighters[1].trainingGuardActive).toBe(true);

    // 4. Dropped follow-up is blocked!
    state.fighters[0].x = 400;
    state.fighters[1].x = 485;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ light: true }));
    stepTrainingFrames(state, tracker, ai, 8);
    expect(tracker.lastMoveData?.lastOutcome).toBe('block');
    expect(state.fighters[1].state).toBe('blockStand');

    // 5. Dropped low attack (sweep) is crouch-blocked while guard is still armed
    stepTrainingFrames(state, tracker, ai, 12);
    state.fighters[0].x = 400;
    state.fighters[1].x = 490;
    stepTrainingFrames(state, tracker, ai, 1, () => makeInput({ down: true, kick: true }));
    stepTrainingFrames(state, tracker, ai, 12);
    expect(tracker.lastMoveData?.lastOutcome).toBe('block');
    expect(state.fighters[1].state).toBe('blockCrouch');

    // 6. Wait out blockstun + 30 neutral idle frames -> guard resets even with autoRegenHp=false
    stepTrainingFrames(state, tracker, ai, 55);
    expect(state.fighters[1].trainingGuardActive).toBe(false);
    expect(state.fighters[1].trainingGuardIdleFrames).toBe(0);
  });
});

describe('Training Mode Input History Tape', () => {
  it('accumulates hold counts, separates taps across neutral, and bounds length', () => {
    const history = createInputHistoryState(4);

    // Neutral does not create blank rows
    expect(recordInputHistoryFrame(history, makeInput())).toBe(false);
    expect(history.entries).toHaveLength(0);

    // Hold right for 3 frames -> single entry with frames=3
    expect(recordInputHistoryFrame(history, makeInput({ right: true }))).toBe(true);
    expect(recordInputHistoryFrame(history, makeInput({ right: true }))).toBe(true);
    expect(recordInputHistoryFrame(history, makeInput({ right: true }))).toBe(true);
    expect(history.entries).toHaveLength(1);
    expect(history.entries[0].direction).toBe(6);
    expect(history.entries[0].frames).toBe(3);

    // Neutral frame, then right again (double-tap dash) -> distinct second entry at index 0
    expect(recordInputHistoryFrame(history, makeInput())).toBe(false);
    expect(recordInputHistoryFrame(history, makeInput({ right: true }))).toBe(true);
    expect(history.entries).toHaveLength(2);
    expect(history.entries[0].direction).toBe(6);
    expect(history.entries[0].frames).toBe(1);
    expect(history.entries[1].frames).toBe(3);

    // Simultaneous diagonal + multi-button press
    recordInputHistoryFrame(history, makeInput({ down: true, right: true, light: true, kick: true }));
    expect(history.entries[0].direction).toBe(3);
    expect(history.entries[0].buttons).toEqual(['L', 'K']);

    // Evicts oldest past limit=4
    recordInputHistoryFrame(history, makeInput({ heavy: true }));
    recordInputHistoryFrame(history, makeInput({ special1: true }));
    expect(history.entries).toHaveLength(4);
    expect(history.entries[0].buttons).toEqual(['SP1']);

    // Reset clears entries
    resetInputHistory(history);
    expect(history.entries).toHaveLength(0);
    expect(DEFAULT_INPUT_HISTORY_LIMIT).toBe(14);
  });

  it('maps all 9 numpad directions to crisp arrows', () => {
    const expected: Record<NumpadDirection, string> = {
      1: '↙',
      2: '↓',
      3: '↘',
      4: '←',
      5: '•',
      6: '→',
      7: '↖',
      8: '↑',
      9: '↗',
    };
    for (const dir of [1, 2, 3, 4, 5, 6, 7, 8, 9] as NumpadDirection[]) {
      expect(directionToArrow(dir)).toBe(expected[dir]);
    }
  });
});

describe('Training Mode Combo Trials', () => {
  it('defines 3 fighter-authentic, legal-cancel trials for every fighter in ROSTER_ORDER', () => {
    const seenIds = new Set<string>();
    const forbiddenDash = /[\u2013\u2014]/;

    for (const fighterId of ROSTER_ORDER) {
      const trials = getFighterComboTrials(fighterId);
      expect(trials).toHaveLength(3);
      expect(COMBO_TRIALS[fighterId]).toBe(trials);

      const def = FIGHTERS[fighterId];
      for (const trial of trials) {
        expect(trial.fighterId).toBe(fighterId);
        expect(seenIds.has(trial.id)).toBe(false);
        seenIds.add(trial.id);
        expect(trial.title).not.toMatch(forbiddenDash);
        expect(trial.steps.length).toBeGreaterThanOrEqual(3);

        for (let i = 0; i < trial.steps.length; i++) {
          const step = trial.steps[i];
          const moveDef = def.moves[step.moveId];
          expect(moveDef).toBeDefined();
          expect(step.label).toBe(moveDef.displayName);
          expect(step.label).not.toMatch(forbiddenDash);
          expect(step.inputHint).not.toMatch(forbiddenDash);

          if (i > 0) {
            const prevMove = trial.steps[i - 1].moveId;
            const legalTargets = GATLING_CANCEL_MAP[prevMove];
            expect(
              legalTargets,
              `${fighterId} ${trial.id}: ${prevMove} -> ${step.moveId} must be legal in GATLING_CANCEL_MAP`,
            ).toContain(step.moveId);
          }
        }
      }
    }
    expect(seenIds.size).toBe(ROSTER_ORDER.length * 3);
  });

  it('tracks step progression, multi-hit tolerance, drop resets, completion, and switching', () => {
    const prog = createComboTrialProgress('kael', 0);
    // Kael Trial 1: light -> kick -> heavy -> special1
    expect(recordComboTrialHit(prog, 'light', 1)).toBe(true);
    expect(prog.completedSteps).toBe(1);

    // Multi-hit repeat of current move does not advance or reset
    expect(recordComboTrialHit(prog, 'light', 2)).toBe(false);
    expect(prog.completedSteps).toBe(1);

    expect(recordComboTrialHit(prog, 'kick', 2)).toBe(true);
    expect(prog.completedSteps).toBe(2);

    // Combo drop resets partial progress
    expect(notifyComboTrialReset(prog)).toBe(true);
    expect(prog.completedSteps).toBe(0);
    expect(notifyComboTrialReset(prog)).toBe(false);

    // Full clean execution clears trial
    recordComboTrialHit(prog, 'light', 1);
    recordComboTrialHit(prog, 'kick', 2);
    recordComboTrialHit(prog, 'heavy', 3);
    expect(recordComboTrialHit(prog, 'special1', 4)).toBe(true);
    expect(prog.cleared).toBe(true);
    expect(prog.clearedTrialIds).toContain('kael_trial_1');
    expect(prog.clearBannerFrames).toBe(120);

    // Tick banner down to 0
    for (let f = 0; f < 119; f++) {
      expect(tickComboTrialBanner(prog)).toBe(false);
    }
    expect(tickComboTrialBanner(prog)).toBe(true);
    expect(prog.clearBannerFrames).toBe(0);

    // Switch next & wrap around back to index 0, preserving cleared status
    selectComboTrial(prog, 1);
    expect(prog.trialIndex).toBe(1);
    expect(prog.cleared).toBe(false);
    selectComboTrial(prog, -1);
    expect(prog.trialIndex).toBe(0);
    expect(prog.cleared).toBe(true);
  });

  it('links and clears real trials inside the live combat engine', () => {
    const fightersToTest: Array<{ id: FighterId; trialIndex: number; inputs: Array<Partial<InputState>> }> = [
      {
        // Kael Trial 1: light -> kick -> heavy -> special1
        id: 'kael',
        trialIndex: 0,
        inputs: [{ light: true }, { kick: true }, { heavy: true }, { special1: true }],
      },
      {
        // Gaius Trial 1: light -> heavy -> special2
        id: 'gaius',
        trialIndex: 0,
        inputs: [{ light: true }, { heavy: true }, { special2: true }],
      },
      {
        // Nyx Trial 1: light -> kick -> heavy -> special1
        id: 'nyx',
        trialIndex: 0,
        inputs: [{ light: true }, { kick: true }, { heavy: true }, { special1: true }],
      },
    ];

    for (const scenario of fightersToTest) {
      const state = createGameState(scenario.id, 'yumi', {
        mode: 'training',
        skipIntro: true,
        trainingConfig: { dummyGuard: 'off' },
      });
      const tracker = createTrainingTracker(scenario.id);
      const ai = createAiState('normal', 42);
      state.fighters[0].x = 420;
      state.fighters[1].x = 490;

      for (const stepIn of scenario.inputs) {
        const beforeHits = state.fighters[0].comboCount;
        stepTrainingFrames(state, tracker, ai, 1, () => makeInput(stepIn));
        let safety = 0;
        while (state.fighters[0].comboCount === beforeHits && safety < 40) {
          stepTrainingFrames(state, tracker, ai, 1);
          safety++;
        }
        expect(
          state.fighters[0].comboCount,
          `${scenario.id} step should connect in combo`,
        ).toBeGreaterThan(beforeHits);
      }

      expect(tracker.trialProgress.cleared).toBe(true);
      expect(tracker.trialProgress.clearBannerFrames).toBeGreaterThan(0);
    }
  });
});
