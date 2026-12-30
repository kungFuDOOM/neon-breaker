import { describe, expect, it } from 'vitest';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './ai';
import { createGameState, stepGame } from './combat';
import { KAEL_DEF } from './fighters';
import { createEmptyInput, GameState, InputState, MAX_HEALTH } from './types';

function makeInput(partial: Partial<InputState> = {}): InputState {
  return { ...createEmptyInput(), ...partial };
}

/**
 * Sets up a fighting state with P1 and P2 in close throw range and executes P1's grab
 * until P2 enters the `thrown` state with a fresh 7-frame throw tech window.
 */
function setupGrabbedCpu(): GameState {
  const state = createGameState('kael', 'yumi', { skipIntro: true, mode: 'cpu' });
  state.fighters[0].x = 400;
  state.fighters[1].x = 455;
  stepGame(state, [makeInput({ throwBtn: true }), makeInput()]);
  for (let i = 0; i < 12 && state.fighters[1].state !== 'thrown'; i++) {
    stepGame(state, [makeInput(), makeInput()]);
  }
  expect(state.fighters[1].state).toBe('thrown');
  expect(state.fighters[1].throwTechWindowFrames).toBe(7);
  return state;
}

/**
 * Finds a deterministic seed for `difficulty` whose first grab roll either succeeds or fails.
 */
function findSeedWithRollOutcome(difficulty: AiDifficulty, wantTech: boolean): number {
  for (let i = 1; i <= 500; i++) {
    const seed = (i * 0x9e3779b1) >>> 0;
    const state = setupGrabbedCpu();
    const ai = createAiState(difficulty, seed);
    const out = computeAiInput(state, 1, ai);
    if (out.throwBtn === wantTech) {
      return seed;
    }
  }
  throw new Error(`Could not find seed with wantTech=${wantTech} for ${difficulty}`);
}

/**
 * Steps through an active grab's 7-frame throw tech window while the CPU runs `computeAiInput`.
 * Returns true if the CPU teched the throw, false if the grab held past the window.
 */
function resolveGrabTechWindow(state: GameState, ai: AiState): boolean {
  for (let i = 0; i < 10; i++) {
    const cpuInput = computeAiInput(state, 1, ai);
    stepGame(state, [makeInput(), cpuInput]);
    if (state.fighters[1].state === 'throwTech') {
      return true;
    }
    if (state.fighters[1].state !== 'thrown') {
      return false;
    }
    if (state.fighters[1].throwTechWindowFrames === 0) {
      return false;
    }
  }
  return false;
}

describe('CPU throw tech single-roll defense', () => {
  it('rolls exactly once per grab across the 7-frame tech window and completes throw damage on a failed roll', () => {
    const failSeed = findSeedWithRollOutcome('hard', false);
    const state = setupGrabbedCpu();
    const ai = createAiState('hard', failSeed);
    const initialRng = ai.rngState;

    // Frame 1 of the tech window: consumes exactly one RNG roll and fails.
    const frame1Input = computeAiInput(state, 1, ai);
    const rngAfterFrame1 = ai.rngState;
    expect(rngAfterFrame1).not.toBe(initialRng);
    expect(ai.throwTechRolled).toBe(true);
    expect(ai.throwTechPending).toBe(false);
    expect(frame1Input.throwBtn).toBe(false);
    stepGame(state, [makeInput(), frame1Input]);

    // Frames 2 through 7 of the tech window: RNG must not advance and throwBtn must stay false.
    for (let frame = 2; frame <= 7; frame++) {
      expect(state.fighters[1].state).toBe('thrown');
      const cpuInput = computeAiInput(state, 1, ai);
      expect(ai.rngState).toBe(rngAfterFrame1);
      expect(cpuInput.throwBtn).toBe(false);
      stepGame(state, [makeInput(), cpuInput]);
    }

    // Let the throw slam finish and confirm full throw damage landed with no tech.
    for (let i = 0; i < 50 && state.fighters[1].state === 'thrown'; i++) {
      const cpuInput = computeAiInput(state, 1, ai);
      expect(ai.rngState).toBe(rngAfterFrame1);
      expect(cpuInput.throwBtn).toBe(false);
      stepGame(state, [makeInput(), cpuInput]);
    }

    expect(state.fighters[1].state).toBe('knockdown');
    expect(state.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.throw.damage);
  });

  it('resets throwTechRolled after a grab resolves so a subsequent grab gets a fresh roll', () => {
    const failSeed = findSeedWithRollOutcome('hard', false);
    const state = setupGrabbedCpu();
    const ai = createAiState('hard', failSeed);

    // Grab 1 fails its single roll and slams P2 into knockdown, then P2 recovers.
    expect(resolveGrabTechWindow(state, ai)).toBe(false);
    const rngAfterGrab1 = ai.rngState;
    for (
      let i = 0;
      i < 160 &&
      (state.fighters[1].state === 'thrown' || state.fighters[1].state === 'knockdown');
      i++
    ) {
      const cpuInput = computeAiInput(state, 1, ai);
      stepGame(state, [makeInput(), cpuInput]);
    }
    expect(state.fighters[1].state).not.toBe('thrown');
    expect(state.fighters[1].state).not.toBe('knockdown');
    expect(ai.throwTechRolled).toBe(false);
    expect(ai.throwTechPending).toBe(false);

    // Wait out wakeup invincibility so the second grab can connect cleanly.
    for (let i = 0; i < 30 && state.fighters[1].invincibleFrames > 0; i++) {
      const cpuInput = computeAiInput(state, 1, ai);
      stepGame(state, [makeInput(), cpuInput]);
    }
    expect(ai.throwTechRolled).toBe(false);

    // Set up Grab 2 using the same AiState and confirm a fresh roll happens on frame 1.
    state.fighters[0].x = 400;
    state.fighters[1].x = 455;
    state.fighters[0].state = 'idle';
    state.fighters[1].state = 'idle';
    state.fighters[0].facing = 1;
    state.fighters[1].facing = -1;
    stepGame(state, [makeInput({ throwBtn: true }), makeInput()]);
    for (let i = 0; i < 12 && state.fighters[1].state !== 'thrown'; i++) {
      stepGame(state, [makeInput(), makeInput()]);
    }
    expect(state.fighters[1].state).toBe('thrown');
    expect(state.fighters[1].throwTechWindowFrames).toBe(7);

    const rngBeforeGrab2 = ai.rngState;
    computeAiInput(state, 1, ai);
    expect(ai.throwTechRolled).toBe(true);
    expect(ai.rngState).not.toBe(rngBeforeGrab2);
    expect(ai.rngState).not.toBe(rngAfterGrab1);
  });

  it('clears stale dashSequence/queuedButton and still techs cleanly on a succeeding roll', () => {
    const techSeed = findSeedWithRollOutcome('hard', true);
    const state = setupGrabbedCpu();
    const ai = createAiState('hard', techSeed);
    ai.dashSequence = ['forward', 'none', 'forward'];
    ai.queuedButton = 'light';

    const cpuInput = computeAiInput(state, 1, ai);
    expect(ai.dashSequence).toHaveLength(0);
    expect(ai.queuedButton).toBeNull();
    expect(cpuInput.throwBtn).toBe(true);

    stepGame(state, [makeInput(), cpuInput]);
    expect(state.fighters[1].state).toBe('throwTech');
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
  });

  it('delivers a rising-edge throw tech on frame 2 without re-rolling if prevInput.throwBtn was already held', () => {
    const techSeed = findSeedWithRollOutcome('hard', true);
    const state = setupGrabbedCpu();
    const ai = createAiState('hard', techSeed);
    state.fighters[1].prevInput = makeInput({ throwBtn: true });

    // Frame 1: single roll succeeds, holds throwTechPending while releasing throwBtn.
    const frame1 = computeAiInput(state, 1, ai);
    const rngAfterFrame1 = ai.rngState;
    expect(ai.throwTechRolled).toBe(true);
    expect(ai.throwTechPending).toBe(true);
    expect(frame1.throwBtn).toBe(false);
    stepGame(state, [makeInput(), frame1]);
    expect(state.fighters[1].state).toBe('thrown');
    expect(state.fighters[1].prevInput.throwBtn).toBe(false);

    // Frame 2: emits rising-edge throwBtn without advancing RNG and techs the grab.
    const frame2 = computeAiInput(state, 1, ai);
    expect(ai.rngState).toBe(rngAfterFrame1);
    expect(ai.throwTechPending).toBe(false);
    expect(frame2.throwBtn).toBe(true);
    stepGame(state, [makeInput(), frame2]);
    expect(state.fighters[1].state).toBe('throwTech');
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
  });

  it('matches target empirical throw tech rates across 1,000 grabs per difficulty (Easy 10%, Arcade 30%, Master 55%)', () => {
    const trials = 1000;
    const expectations: Array<{
      difficulty: AiDifficulty;
      min: number;
      max: number;
    }> = [
      { difficulty: 'easy', min: 0.06, max: 0.14 },
      { difficulty: 'normal', min: 0.25, max: 0.35 },
      { difficulty: 'hard', min: 0.5, max: 0.6 },
    ];

    for (const { difficulty, min, max } of expectations) {
      let techs = 0;
      for (let i = 0; i < trials; i++) {
        const state = setupGrabbedCpu();
        // Spread deterministic seeds across the 32-bit range so trials are independent.
        const seed = ((i + 1) * 0x9e3779b1) >>> 0;
        const ai = createAiState(difficulty, seed);
        if (resolveGrabTechWindow(state, ai)) {
          techs += 1;
        }
      }
      const rate = techs / trials;
      expect(rate, `${difficulty} tech rate (${techs}/${trials})`).toBeGreaterThanOrEqual(min);
      expect(rate, `${difficulty} tech rate (${techs}/${trials})`).toBeLessThanOrEqual(max);
    }
  });
});
