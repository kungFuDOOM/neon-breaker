import { describe, expect, it } from 'vitest';
import { createGameState, stepGame } from './combat';
import type { ControlLabelContext } from './controlLabels';
import {
  computeTutorialDummyInput,
  configureTutorialStep,
  createTutorialSession,
  getCurrentTutorialStep,
  getTutorialPrompt,
  stepTutorial,
  TUTORIAL_CELEBRATION_FRAMES,
  TUTORIAL_STEPS,
} from './tutorial';
import { createEmptyInput, MAX_SUPER_METER, type InputState } from './types';

function createTutorialArena() {
  const state = createGameState('kael', 'yumi', {
    mode: 'tutorial',
    skipIntro: true,
    stageId: 'neon_rooftop',
  });
  const session = createTutorialSession();
  configureTutorialStep(session, state);
  return { state, session };
}

function advanceCelebration(
  session: ReturnType<typeof createTutorialSession>,
  state: ReturnType<typeof createGameState>,
): { advanced: boolean; finished: boolean } {
  let advanced = false;
  let finished = false;
  for (let i = 0; i < TUTORIAL_CELEBRATION_FRAMES + 5; i++) {
    const p2Input = computeTutorialDummyInput(session, state);
    stepGame(state, [createEmptyInput(), p2Input]);
    const res = stepTutorial(session, state);
    if (res.advanced) {
      advanced = true;
      break;
    }
    if (res.finished) {
      finished = true;
      break;
    }
  }
  return { advanced, finished };
}

describe('tutorial simulation', () => {
  it('completes the full 6-step Guided Basics flow from Move through Super', () => {
    const { state, session } = createTutorialArena();

    // --- Step 1: MOVE (requires BOTH left and right movement) ---
    expect(getCurrentTutorialStep(session).id).toBe('move');
    for (let i = 0; i < 14; i++) {
      const p1: InputState = { ...createEmptyInput(), right: true };
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      stepTutorial(session, state);
    }
    expect(session.movedRight).toBe(true);
    expect(session.movedLeft).toBe(false);
    expect(session.phase).toBe('active');

    let moveCompleted = false;
    for (let i = 0; i < 25; i++) {
      const p1: InputState = { ...createEmptyInput(), left: true };
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        moveCompleted = true;
        break;
      }
    }
    expect(moveCompleted).toBe(true);
    expect(session.phase).toBe('celebrating');
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 2: BLOCK ---
    expect(getCurrentTutorialStep(session).id).toBe('block');
    let blockCompleted = false;
    for (let i = 0; i < 140; i++) {
      const p1: InputState = { ...createEmptyInput(), left: true };
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        blockCompleted = true;
        break;
      }
    }
    expect(blockCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 3: THROW ---
    expect(getCurrentTutorialStep(session).id).toBe('throw');
    expect(state.trainingConfig.dummyGuard).toBe('always');
    let throwCompleted = false;
    for (let i = 0; i < 90; i++) {
      const dist = Math.abs(state.fighters[1].x - state.fighters[0].x);
      const p1: InputState =
        dist > 78
          ? { ...createEmptyInput(), right: true }
          : { ...createEmptyInput(), throwBtn: i % 10 === 0 };
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        throwCompleted = true;
        break;
      }
    }
    expect(throwCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 4: SPECIAL (projectile special1) ---
    expect(getCurrentTutorialStep(session).id).toBe('special');
    let specialCompleted = false;
    for (let i = 0; i < 90; i++) {
      const p1: InputState = i === 2 ? { ...createEmptyInput(), special1: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        specialCompleted = true;
        break;
      }
    }
    expect(specialCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 5: PARRY ---
    expect(getCurrentTutorialStep(session).id).toBe('parry');
    let parryCompleted = false;
    for (let i = 0; i < 160; i++) {
      // Tap forward right when dummy enters active swing frames
      const p2Attacking = state.fighters[1].state === 'attack';
      const tapForward = p2Attacking && state.fighters[1].moveFrame >= 4 && state.fighters[1].moveFrame <= 9;
      const p1: InputState = { ...createEmptyInput(), right: tapForward && i % 2 === 0 };
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        parryCompleted = true;
        break;
      }
    }
    expect(parryCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 6: SUPER ---
    expect(getCurrentTutorialStep(session).id).toBe('super');
    expect(state.fighters[0].superMeter).toBe(MAX_SUPER_METER);
    let superCompleted = false;
    for (let i = 0; i < 180; i++) {
      const p1: InputState = i === 2 ? { ...createEmptyInput(), super: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        superCompleted = true;
        break;
      }
    }
    expect(superCompleted).toBe(true);
    expect(advanceCelebration(session, state).finished).toBe(true);
    expect(session.phase).toBe('complete');
  });

  it('detects melee special (special2) on the Special step and refills Super meter after a whiff', () => {
    const { state, session } = createTutorialArena();

    // Jump directly to Special step and test melee special2
    session.stepIndex = 3;
    configureTutorialStep(session, state);
    state.fighters[0].x = 460;
    state.fighters[1].x = 520;

    let meleeSpecialHit = false;
    for (let i = 0; i < 60; i++) {
      const p1: InputState = i === 1 ? { ...createEmptyInput(), special2: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        meleeSpecialHit = true;
        break;
      }
    }
    expect(meleeSpecialHit).toBe(true);

    // Jump to Super step, deplete meter, and verify auto-refill prevents soft-lock
    session.stepIndex = 5;
    configureTutorialStep(session, state);
    state.fighters[0].superMeter = 0;
    for (let i = 0; i < 45; i++) {
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [createEmptyInput(), p2]);
      stepTutorial(session, state);
    }
    expect(state.fighters[0].superMeter).toBe(MAX_SUPER_METER);
  });

  it('renders device-aware tutorial prompts for every step with zero em/en dashes', () => {
    const contexts: ControlLabelContext[] = [
      { device: 'keyboard', layout: 'standard', mode: 'tutorial' },
      { device: 'keyboard', layout: 'classic', mode: 'tutorial' },
      { device: 'gamepad', layout: 'standard', mode: 'tutorial' },
      { device: 'touch', layout: 'standard', mode: 'tutorial' },
    ];
    const dashRe = /[—–]/;

    for (const ctx of contexts) {
      const session = createTutorialSession();
      for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
        session.stepIndex = i;
        const prompt = getTutorialPrompt(session, ctx);
        expect(prompt.title).not.toMatch(dashRe);
        expect(prompt.instruction).not.toMatch(dashRe);
        expect(prompt.detail).not.toMatch(dashRe);
        expect(prompt.chips.length).toBeGreaterThan(0);
        if (ctx.device === 'touch') {
          expect(prompt.instruction).not.toMatch(/\b(LB|RB|LT|RT)\b/);
          expect(prompt.chips.join(' ')).not.toMatch(/\b(LB|RB|LT|RT)\b/);
        }
      }
    }

    const session = createTutorialSession();
    session.stepIndex = 5;
    expect(getTutorialPrompt(session, contexts[0]).chips).toEqual(['O']);
    expect(getTutorialPrompt(session, contexts[1]).chips).toEqual(['D']);
    expect(getTutorialPrompt(session, contexts[2]).chips).toEqual(['RT']);
    expect(getTutorialPrompt(session, contexts[3]).chips).toEqual(['SUPER']);
  });
});
