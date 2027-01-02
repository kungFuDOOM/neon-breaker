import { describe, expect, it } from 'vitest';
import { createGameState, stepGame } from './combat';
import type { ControlLabelContext } from './controlLabels';
import {
  ADVANCED_TUTORIAL_STEPS,
  computeTutorialDummyInput,
  configureTutorialStep,
  createTutorialSession,
  getCurrentTutorialStep,
  getTutorialPrompt,
  getTutorialSteps,
  stepTutorial,
  TUTORIAL_CELEBRATION_FRAMES,
  TUTORIAL_STEPS,
  type TutorialTrackId,
} from './tutorial';
import { createEmptyInput, EX_METER_COST, MAX_SUPER_METER, type InputState } from './types';

function createTutorialArena(track: TutorialTrackId = 'basics') {
  const state = createGameState('kael', 'yumi', {
    mode: 'tutorial',
    skipIntro: true,
    stageId: 'neon_rooftop',
  });
  const session = createTutorialSession(track);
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
    const { state, session } = createTutorialArena('basics');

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

  it('completes the full 5-step Advanced Tutorial flow from Basic Combo through Super Combo', () => {
    const { state, session } = createTutorialArena('advanced');

    // --- Step 1: BASIC COMBO (Light > Heavy > Special in one unbroken combo) ---
    expect(getCurrentTutorialStep(session).id).toBe('basicCombo');
    let sawStage1 = false;
    let sawStage2 = false;
    let basicComboCompleted = false;
    let pressedHeavy = false;
    let pressedSpecial = false;

    for (let i = 0; i < 120; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), light: true };
      } else if (session.comboStage === 1 && !pressedHeavy) {
        p1 = { ...createEmptyInput(), heavy: true };
        pressedHeavy = true;
      } else if (session.comboStage === 2 && !pressedSpecial) {
        p1 = { ...createEmptyInput(), special1: true };
        pressedSpecial = true;
      }

      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (session.comboStage === 1) sawStage1 = true;
      if (session.comboStage === 2) sawStage2 = true;
      if (res.stepCompleted) {
        basicComboCompleted = true;
        break;
      }
    }
    expect(sawStage1).toBe(true);
    expect(sawStage2).toBe(true);
    expect(basicComboCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 2: SPECIAL CANCEL (Heavy canceled directly into Special 2 on hit) ---
    expect(getCurrentTutorialStep(session).id).toBe('specialCancel');
    let specialCancelCompleted = false;
    let canceledSpecial = false;
    for (let i = 0; i < 100; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), heavy: true };
      } else if (state.fighters[0].moveConnected && !canceledSpecial) {
        p1 = { ...createEmptyInput(), special2: true };
        canceledSpecial = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        specialCancelCompleted = true;
        break;
      }
    }
    expect(specialCancelCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 3: EX MOVE (starts at 50% meter; completes via touch chord Y+B) ---
    expect(getCurrentTutorialStep(session).id).toBe('exMove');
    expect(state.fighters[0].superMeter).toBe(EX_METER_COST);
    let exCompleted = false;
    for (let i = 0; i < 90; i++) {
      // Touch chord: Heavy (Y) + Special 1 (B) triggers EX Special 1
      const p1: InputState =
        i === 2 ? { ...createEmptyInput(), heavy: true, special1: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        exCompleted = true;
        break;
      }
    }
    expect(exCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 4: THROW TECH (breaks opponent's grab via touch chord X+A) ---
    expect(getCurrentTutorialStep(session).id).toBe('throwTech');
    let sawGrabTelegraph = false;
    let throwTechCompleted = false;
    for (let i = 0; i < 140; i++) {
      const p2 = computeTutorialDummyInput(session, state);
      if (session.dummyTelegraphFrames > 0) {
        sawGrabTelegraph = true;
      }
      // React with touch throw chord (Light + Kick) once dummy initiates grab / enters throwAttempt
      const dummyGrabbing =
        p2.throwBtn || state.fighters[1].state === 'throwAttempt' || state.fighters[0].state === 'thrown';
      const p1: InputState = dummyGrabbing
        ? { ...createEmptyInput(), light: true, kick: true }
        : createEmptyInput();
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        throwTechCompleted = true;
        break;
      }
    }
    expect(sawGrabTelegraph).toBe(true);
    expect(throwTechCompleted).toBe(true);
    expect(advanceCelebration(session, state).advanced).toBe(true);

    // --- Step 5: SUPER COMBO (Heavy canceled into Super completes the track) ---
    expect(getCurrentTutorialStep(session).id).toBe('superCombo');
    expect(state.fighters[0].superMeter).toBe(MAX_SUPER_METER);
    let superComboCompleted = false;
    let canceledIntoSuper = false;
    for (let i = 0; i < 200; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), heavy: true };
      } else if (state.fighters[0].moveConnected && !canceledIntoSuper) {
        p1 = { ...createEmptyInput(), super: true };
        canceledIntoSuper = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        superComboCompleted = true;
        break;
      }
    }
    expect(superComboCompleted).toBe(true);
    expect(advanceCelebration(session, state).finished).toBe(true);
    expect(session.phase).toBe('complete');
  });

  it('rejects non-canceled specials on specialCancel and accepts canceled projectile specials', () => {
    const { state, session } = createTutorialArena('advanced');
    session.stepIndex = 1; // specialCancel
    configureTutorialStep(session, state);

    // Land a heavy normal, wait until P1 fully returns to idle, then fire special1 -> MUST NOT PASS
    let heavyDone = false;
    let firedLateSpecial = false;
    let completed = false;
    for (let i = 0; i < 120; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), heavy: true };
      } else if (!heavyDone && i > 10 && state.fighters[0].state === 'idle') {
        heavyDone = true;
      } else if (heavyDone && !firedLateSpecial) {
        p1 = { ...createEmptyInput(), special1: true };
        firedLateSpecial = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        completed = true;
        break;
      }
    }
    expect(heavyDone).toBe(true);
    expect(firedLateSpecial).toBe(true);
    expect(completed).toBe(false);
    expect(session.phase).toBe('active');

    // Now cancel a fresh heavy directly into projectile special1 -> MUST PASS
    configureTutorialStep(session, state);
    let canceled = false;
    for (let i = 0; i < 100; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), heavy: true };
      } else if (state.fighters[0].moveConnected && !canceled) {
        p1 = { ...createEmptyInput(), special1: true };
        canceled = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
  });

  it('rejects dropped combos on basicCombo and allows Light > Kick > Heavy > Special', () => {
    const { state, session } = createTutorialArena('advanced');
    session.stepIndex = 0; // basicCombo
    configureTutorialStep(session, state);

    // Hit light, wait for combo to drop, then hit heavy -> comboStage must reset and NOT reach 2
    for (let i = 0; i < 65; i++) {
      const p1: InputState =
        i === 1
          ? { ...createEmptyInput(), light: true }
          : i === 45
            ? { ...createEmptyInput(), heavy: true }
            : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      stepTutorial(session, state);
    }
    expect(session.comboStage).toBe(0);
    expect(session.phase).toBe('active');

    // Now chain Light > Kick > Heavy > Special1 in one unbroken combo -> MUST PASS
    configureTutorialStep(session, state);
    let pressedKick = false;
    let pressedHeavy = false;
    let pressedSpecial = false;
    let completed = false;
    for (let i = 0; i < 120; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), light: true };
      } else if (state.fighters[0].comboCount === 1 && !pressedKick) {
        p1 = { ...createEmptyInput(), kick: true };
        pressedKick = true;
      } else if (state.fighters[0].comboCount === 2 && !pressedHeavy) {
        p1 = { ...createEmptyInput(), heavy: true };
        pressedHeavy = true;
      } else if (session.comboStage === 2 && !pressedSpecial) {
        p1 = { ...createEmptyInput(), special1: true };
        pressedSpecial = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
  });

  it('auto-refills EX meter to 50% on exMove and accepts exBtn + special1', () => {
    const { state, session } = createTutorialArena('advanced');
    session.stepIndex = 2; // exMove
    configureTutorialStep(session, state);

    // Deplete meter (simulating a whiffed EX move) and verify refill back to 50%
    state.fighters[0].superMeter = 0;
    for (let i = 0; i < 45; i++) {
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [createEmptyInput(), p2]);
      stepTutorial(session, state);
    }
    expect(state.fighters[0].superMeter).toBe(EX_METER_COST);

    // Land EX Special via exBtn + special1
    let completed = false;
    for (let i = 0; i < 90; i++) {
      const p1: InputState =
        i === 2 ? { ...createEmptyInput(), exBtn: true, special1: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
  });

  it('completes throwTech using dedicated throwBtn as well as touch chord', () => {
    const { state, session } = createTutorialArena('advanced');
    session.stepIndex = 3; // throwTech
    configureTutorialStep(session, state);

    let completed = false;
    for (let i = 0; i < 140; i++) {
      const p2 = computeTutorialDummyInput(session, state);
      const dummyGrabbing =
        p2.throwBtn || state.fighters[1].state === 'throwAttempt' || state.fighters[0].state === 'thrown';
      const p1: InputState = dummyGrabbing
        ? { ...createEmptyInput(), throwBtn: true }
        : createEmptyInput();
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
  });

  it('rejects raw multi-hit Super on superCombo, warns player, refills meter, and accepts Special > Super', () => {
    const { state, session } = createTutorialArena('advanced');
    session.stepIndex = 4; // superCombo
    configureTutorialStep(session, state);

    // Fire a RAW Super (no preceding normal or special) -> MUST NOT PASS even though Super is multi-hit
    let rawCompleted = false;
    let sawWarning = false;
    for (let i = 0; i < 180; i++) {
      const p1: InputState = i === 2 ? { ...createEmptyInput(), super: true } : createEmptyInput();
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (session.rawSuperWarningFrames > 0) sawWarning = true;
      if (res.stepCompleted) {
        rawCompleted = true;
        break;
      }
    }
    expect(rawCompleted).toBe(false);
    expect(sawWarning).toBe(true);
    expect(session.phase).toBe('active');

    // Idle after raw Super -> meter must auto-refill back to 100%
    for (let i = 0; i < 60; i++) {
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [createEmptyInput(), p2]);
      stepTutorial(session, state);
    }
    expect(state.fighters[0].superMeter).toBe(MAX_SUPER_METER);

    // Now combo Special 1 (grounded projectile) -> Super -> MUST PASS
    configureTutorialStep(session, state);
    let comboCompleted = false;
    let canceledIntoSuper = false;
    for (let i = 0; i < 200; i++) {
      let p1 = createEmptyInput();
      if (i === 1) {
        p1 = { ...createEmptyInput(), special1: true };
      } else if (state.fighters[0].moveConnected && !canceledIntoSuper) {
        p1 = { ...createEmptyInput(), super: true };
        canceledIntoSuper = true;
      }
      const p2 = computeTutorialDummyInput(session, state);
      stepGame(state, [p1, p2]);
      const res = stepTutorial(session, state);
      if (res.stepCompleted) {
        comboCompleted = true;
        break;
      }
    }
    expect(comboCompleted).toBe(true);
  });

  it('detects melee special (special2) on the Special step and refills Super meter after a whiff', () => {
    const { state, session } = createTutorialArena('basics');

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

  it('renders device-aware tutorial prompts for both tracks with zero em/en dashes and touch-safe chips', () => {
    const contexts: ControlLabelContext[] = [
      { device: 'keyboard', layout: 'standard', mode: 'tutorial' },
      { device: 'keyboard', layout: 'classic', mode: 'tutorial' },
      { device: 'gamepad', layout: 'standard', mode: 'tutorial' },
      { device: 'touch', layout: 'standard', mode: 'tutorial' },
    ];
    const tracks: TutorialTrackId[] = ['basics', 'advanced'];
    const dashRe = /[—–]/;

    expect(TUTORIAL_STEPS).toHaveLength(6);
    expect(ADVANCED_TUTORIAL_STEPS).toHaveLength(5);

    for (const track of tracks) {
      const steps = getTutorialSteps(track);
      for (const ctx of contexts) {
        const session = createTutorialSession(track);
        for (let i = 0; i < steps.length; i++) {
          session.stepIndex = i;
          const prompt = getTutorialPrompt(session, ctx);
          expect(prompt.track).toBe(track);
          expect(prompt.totalSteps).toBe(steps.length);
          expect(prompt.trackLabel).not.toMatch(dashRe);
          expect(prompt.title).not.toMatch(dashRe);
          expect(prompt.instruction).not.toMatch(dashRe);
          expect(prompt.detail).not.toMatch(dashRe);
          expect(steps[i].successText).not.toMatch(dashRe);
          expect(prompt.chips.length).toBeGreaterThan(0);
          if (ctx.device === 'touch') {
            expect(prompt.instruction).not.toMatch(/\b(LB|RB|LT|RT)\b/);
            expect(prompt.detail).not.toMatch(/\b(LB|RB|LT|RT)\b/);
            expect(prompt.chips.join(' ')).not.toMatch(/\b(LB|RB|LT|RT)\b/);
          }
        }
      }
    }

    // Verify Basics Super chips per device
    const basicsSession = createTutorialSession('basics');
    basicsSession.stepIndex = 5;
    expect(getTutorialPrompt(basicsSession, contexts[0]).chips).toEqual(['O']);
    expect(getTutorialPrompt(basicsSession, contexts[1]).chips).toEqual(['D']);
    expect(getTutorialPrompt(basicsSession, contexts[2]).chips).toEqual(['RT']);
    expect(getTutorialPrompt(basicsSession, contexts[3]).chips).toEqual(['SUPER']);

    // Verify Advanced key chips across keyboard (standard/classic), gamepad, and touch
    const advSession = createTutorialSession('advanced');
    advSession.stepIndex = 0; // basicCombo
    expect(getTutorialPrompt(advSession, contexts[0]).chips).toEqual(['J', 'K', 'U']);
    expect(getTutorialPrompt(advSession, contexts[1]).chips).toEqual(['Z', 'X', 'A']);
    expect(getTutorialPrompt(advSession, contexts[2]).chips).toEqual(['X', 'Y', 'B']);
    expect(getTutorialPrompt(advSession, contexts[3]).chips).toEqual(['X', 'Y', 'B']);

    advSession.stepIndex = 2; // exMove
    expect(getTutorialPrompt(advSession, contexts[0]).chips).toEqual(['H + U']);
    expect(getTutorialPrompt(advSession, contexts[1]).chips).toEqual(['H + A']);
    expect(getTutorialPrompt(advSession, contexts[2]).chips).toEqual(['LT + B']);
    expect(getTutorialPrompt(advSession, contexts[3]).chips).toEqual(['Y + B']);

    advSession.stepIndex = 3; // throwTech
    expect(getTutorialPrompt(advSession, contexts[0]).chips).toEqual(['Y / J+L']);
    expect(getTutorialPrompt(advSession, contexts[1]).chips).toEqual(['Y / Z+C']);
    expect(getTutorialPrompt(advSession, contexts[2]).chips).toEqual(['LB / X+A']);
    expect(getTutorialPrompt(advSession, contexts[3]).chips).toEqual(['X + A']);

    advSession.stepIndex = 4; // superCombo
    expect(getTutorialPrompt(advSession, contexts[0]).chips).toEqual(['K', '>', 'O']);
    expect(getTutorialPrompt(advSession, contexts[1]).chips).toEqual(['X', '>', 'D']);
    expect(getTutorialPrompt(advSession, contexts[2]).chips).toEqual(['Y', '>', 'RT']);
    expect(getTutorialPrompt(advSession, contexts[3]).chips).toEqual(['Y', '>', 'SUPER']);
  });
});
