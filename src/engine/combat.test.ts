import { describe, expect, it } from 'vitest';
import { computeAiInput, createAiState } from './ai';
import {
  createGameState,
  getHurtbox,
  getPushbox,
  rectsOverlap,
  rematch,
  stepGame,
} from './combat';
import { KAEL_DEF, YUMI_DEF } from './fighters';
import {
  createEmptyInput,
  GameState,
  GROUND_Y,
  HITSTOP_BY_STRENGTH,
  InputState,
  KO_SLOWMO_FRAMES,
  MAX_HEALTH,
  MAX_SUPER_METER,
  ROUND_END_FRAMES,
  ROUND_INTRO_FRAMES,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
} from './types';

function makeInput(partial: Partial<InputState> = {}): InputState {
  return { ...createEmptyInput(), ...partial };
}

function runFrames(
  state: GameState,
  count: number,
  p1: Partial<InputState> = {},
  p2: Partial<InputState> = {},
): void {
  const in1 = makeInput(p1);
  const in2 = makeInput(p2);
  for (let i = 0; i < count; i++) {
    stepGame(state, [in1, in2]);
  }
}

describe('Movement, Pushboxes, Wall Bounds, and Auto-Facing', () => {
  it('walks forward/backward, crouches, and completes a crisp jump arc', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    const startX = state.fighters[0].x;

    runFrames(state, 10, { right: true });
    expect(state.fighters[0].x).toBeGreaterThan(startX + 35);
    expect(state.fighters[0].state).toBe('walkForward');

    const afterFwdX = state.fighters[0].x;
    runFrames(state, 10, { left: true });
    expect(state.fighters[0].x).toBeLessThan(afterFwdX - 25);
    expect(state.fighters[0].state).toBe('walkBackward');

    runFrames(state, 3, { down: true });
    expect(state.fighters[0].state).toBe('crouch');

    // Jump upward and verify airborne peak then clean landing at GROUND_Y.
    stepGame(state, [makeInput({ up: true }), makeInput()]);
    expect(state.fighters[0].grounded).toBe(false);
    expect(state.fighters[0].y).toBeLessThan(GROUND_Y);

    let minY = state.fighters[0].y;
    for (let i = 0; i < 60; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      minY = Math.min(minY, state.fighters[0].y);
    }
    expect(minY).toBeLessThan(GROUND_Y - 120);
    expect(state.fighters[0].grounded).toBe(true);
    expect(state.fighters[0].y).toBe(GROUND_Y);
    expect(state.fighters[0].state).toBe('idle');
  });

  it('prevents pushbox overlap and respects stage walls including corner squeeze', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 460;

    // Walk both fighters directly into each other.
    runFrames(state, 40, { right: true }, { left: true });
    expect(rectsOverlap(getPushbox(state.fighters[0]), getPushbox(state.fighters[1]))).toBe(
      false,
    );

    // Push P2 all the way to the right stage wall.
    state.fighters[0].x = STAGE_RIGHT_BOUND - 80;
    state.fighters[1].x = STAGE_RIGHT_BOUND - 10;
    runFrames(state, 40, { right: true }, {});

    expect(state.fighters[1].x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
    expect(state.fighters[0].x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
    expect(rectsOverlap(getPushbox(state.fighters[0]), getPushbox(state.fighters[1]))).toBe(
      false,
    );
  });

  it('auto-faces when jumping over the opponent and landing on the opposite side', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 420;
    state.fighters[1].x = 480;
    expect(state.fighters[0].facing).toBe(1);
    expect(state.fighters[1].facing).toBe(-1);

    // Jump forward over P2.
    stepGame(state, [makeInput({ up: true, right: true }), makeInput()]);
    runFrames(state, 55, {}, {});

    expect(state.fighters[0].grounded).toBe(true);
    expect(state.fighters[0].x).toBeGreaterThan(state.fighters[1].x);
    expect(state.fighters[0].facing).toBe(-1);
    expect(state.fighters[1].facing).toBe(1);
  });
});

describe('Normals, Hitstop, Combo Counter, and Damage Scaling', () => {
  it('lands Light Jab with exact damage, 4f hitstop, meter gain, and hitSpark VFX', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 480;

    stepGame(state, [makeInput({ light: true }), makeInput()]);
    let sawHitSpark = false;
    let peakHitstop = 0;

    for (let i = 0; i < 10; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      peakHitstop = Math.max(peakHitstop, state.hitstopFrames);
      if (state.vfxEvents.some((e) => e.type === 'hitSpark')) {
        sawHitSpark = true;
      }
    }

    expect(state.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.light.damage);
    expect(peakHitstop).toBe(HITSTOP_BY_STRENGTH.light);
    expect(sawHitSpark).toBe(true);
    expect(state.fighters[0].comboCount).toBe(1);
    expect(state.fighters[0].superMeter).toBeGreaterThan(0);
    expect(state.fighters[1].superMeter).toBeGreaterThan(0);
  });

  it('lands Heavy Straight with 7f hitstop and chains into a scaled multi-hit combo', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 475;

    // Trigger Heavy Straight.
    stepGame(state, [makeInput({ heavy: true }), makeInput()]);
    let hitConnected = false;
    let recordedHitstop = 0;

    for (let i = 0; i < 15; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[0].moveConnected) {
        hitConnected = true;
        recordedHitstop = state.hitstopFrames;
        break;
      }
    }

    expect(hitConnected).toBe(true);
    expect(recordedHitstop).toBe(HITSTOP_BY_STRENGTH.heavy);
    expect(state.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.heavy.damage);

    // Wait out hitstop, then cancel Heavy into Special 2 (Rising Dragon, 2 hits).
    runFrames(state, recordedHitstop);
    stepGame(state, [makeInput({ special2: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('special2');

    // Run until Rising Dragon hits connect.
    runFrames(state, 35);

    expect(state.fighters[0].comboCount).toBeGreaterThanOrEqual(2);
    const totalDamage = MAX_HEALTH - state.fighters[1].health;
    // Heavy (90) + Rising Dragon hit 1 (65 * 0.9 = 59) + hit 2 (65 * 0.8 = 52) = 201 < unscaled 220.
    expect(totalDamage).toBeGreaterThan(KAEL_DEF.moves.heavy.damage);
    expect(totalDamage).toBeLessThan(
      KAEL_DEF.moves.heavy.damage + KAEL_DEF.moves.special2.damage,
    );
  });
});

describe('Blocking (High/Low Guard) and Chip Damage', () => {
  it('blocks mid/high normals with zero chip damage and emits blockSpark', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 480;

    // P2 holds right (back relative to facing -1) to stand-block Kael's Heavy Straight.
    stepGame(state, [makeInput({ heavy: true }), makeInput({ right: true })]);
    let sawBlockSpark = false;
    let sawBlockState = false;

    for (let i = 0; i < 15; i++) {
      stepGame(state, [makeInput(), makeInput({ right: true })]);
      if (state.vfxEvents.some((e) => e.type === 'blockSpark')) sawBlockSpark = true;
      if (state.fighters[1].state === 'blockStand') sawBlockState = true;
    }

    expect(sawBlockSpark).toBe(true);
    expect(sawBlockState).toBe(true);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
  });

  it('requires crouch-block for lows (sweep) and stand-block for overheads (jumpAttack)', () => {
    // 1. Low sweep hits stand-blocking defender.
    const standState = createGameState('kael', 'yumi', { skipIntro: true });
    standState.fighters[0].x = 400;
    standState.fighters[1].x = 480;
    stepGame(standState, [makeInput({ down: true, kick: true }), makeInput({ right: true })]);
    runFrames(standState, 14, {}, { right: true });
    expect(standState.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.sweep.damage);

    // 2. Low sweep is blocked with 0 damage by crouch-blocking defender.
    const crouchState = createGameState('kael', 'yumi', { skipIntro: true });
    crouchState.fighters[0].x = 400;
    crouchState.fighters[1].x = 480;
    stepGame(crouchState, [
      makeInput({ down: true, kick: true }),
      makeInput({ right: true, down: true }),
    ]);
    runFrames(crouchState, 14, {}, { right: true, down: true });
    expect(crouchState.fighters[1].health).toBe(MAX_HEALTH);

    // 3. Jumping overhead hits crouch-blocking defender.
    const overheadHit = createGameState('kael', 'yumi', { skipIntro: true });
    overheadHit.fighters[0].x = 425;
    overheadHit.fighters[0].y = GROUND_Y - 55;
    overheadHit.fighters[0].grounded = false;
    overheadHit.fighters[0].state = 'jump';
    overheadHit.fighters[1].x = 485;
    stepGame(overheadHit, [makeInput({ kick: true }), makeInput({ right: true, down: true })]);
    runFrames(overheadHit, 10, {}, { right: true, down: true });
    expect(overheadHit.fighters[1].health).toBe(
      MAX_HEALTH - KAEL_DEF.moves.jumpAttack.damage,
    );

    // 4. Jumping overhead is blocked by stand-blocking defender.
    const overheadBlocked = createGameState('kael', 'yumi', { skipIntro: true });
    overheadBlocked.fighters[0].x = 425;
    overheadBlocked.fighters[0].y = GROUND_Y - 55;
    overheadBlocked.fighters[0].grounded = false;
    overheadBlocked.fighters[0].state = 'jump';
    overheadBlocked.fighters[1].x = 485;
    stepGame(overheadBlocked, [makeInput({ kick: true }), makeInput({ right: true })]);
    runFrames(overheadBlocked, 10, {}, { right: true });
    expect(overheadBlocked.fighters[1].health).toBe(MAX_HEALTH);
  });

  it('applies chip damage when blocking specials', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 300;
    state.fighters[1].x = 520;

    stepGame(state, [makeInput({ special1: true }), makeInput({ right: true })]);
    let sawBlockSpark = false;
    for (let i = 0; i < 70; i++) {
      stepGame(state, [makeInput(), makeInput({ right: true })]);
      if (state.vfxEvents.some((e) => e.type === 'blockSpark')) {
        sawBlockSpark = true;
      }
    }

    expect(sawBlockSpark).toBe(true);
    expect(state.fighters[1].health).toBe(
      MAX_HEALTH - KAEL_DEF.moves.special1.chipDamage,
    );
  });

  it('applies corner pushback to the attacker when the defender is pinned at the wall', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[1].x = STAGE_RIGHT_BOUND;
    state.fighters[0].x = STAGE_RIGHT_BOUND - 70;
    const attackerStartX = state.fighters[0].x;

    stepGame(state, [makeInput({ heavy: true }), makeInput({ right: true })]);
    runFrames(state, 20, {}, { right: true });

    expect(state.fighters[0].x).toBeLessThan(attackerStartX - 10);
  });
});

describe('Motion Inputs, Special Cancels, Invincibility, and Projectiles', () => {
  it('triggers Special 1 via QCF (236 + attack) and Special 2 via DP (623 + attack) motion buffers', () => {
    const qcfState = createGameState('kael', 'yumi', { skipIntro: true });
    stepGame(qcfState, [makeInput({ down: true }), makeInput()]);
    stepGame(qcfState, [makeInput({ down: true, right: true }), makeInput()]);
    stepGame(qcfState, [makeInput({ right: true, light: true }), makeInput()]);
    expect(qcfState.fighters[0].state).toBe('attack');
    expect(qcfState.fighters[0].currentMove).toBe('special1');

    const dpState = createGameState('kael', 'yumi', { skipIntro: true });
    stepGame(dpState, [makeInput({ right: true }), makeInput()]);
    stepGame(dpState, [makeInput({ down: true }), makeInput()]);
    stepGame(dpState, [makeInput({ down: true, right: true, heavy: true }), makeInput()]);
    expect(dpState.fighters[0].state).toBe('attack');
    expect(dpState.fighters[0].currentMove).toBe('special2');
  });

  it('cancels Special 1 hit into Super when meter is full', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 380;
    state.fighters[1].x = 465;
    state.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(state, [makeInput({ special1: true }), makeInput()]);
    for (let i = 0; i < 20; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[0].moveConnected) break;
    }
    expect(state.fighters[0].moveConnected).toBe(true);

    runFrames(state, state.hitstopFrames);
    stepGame(state, [makeInput({ super: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('super');
    expect(state.superFlashFrames).toBe(KAEL_DEF.moves.super.superFlashFrames);
    expect(state.fighters[0].superMeter).toBe(0);
  });

  it('cancels Heavy normal on hit into Special 1 projectile and combos', () => {
    const state = createGameState('yumi', 'kael', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 480;

    stepGame(state, [makeInput({ heavy: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[0].moveConnected) break;
    }
    expect(state.fighters[0].moveConnected).toBe(true);

    // Wait out hitstop, then cancel directly into Phase Slash (special1).
    runFrames(state, state.hitstopFrames);
    stepGame(state, [makeInput({ special1: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('special1');

    runFrames(state, 25);
    expect(state.fighters[0].comboCount).toBe(2);
    const expectedDamage =
      YUMI_DEF.moves.heavy.damage + Math.round(YUMI_DEF.moves.special1.damage * 0.9);
    expect(state.fighters[1].health).toBe(MAX_HEALTH - expectedDamage);
  });

  it('gives Rising Dragon startup invincibility via Up+Special shortcut', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    stepGame(state, [makeInput({ up: true, special1: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('special2');
    expect(getHurtbox(state.fighters[0])).toBeNull();
  });

  it('spawns fireball projectile that hits opponent and clashes with opposing projectiles', () => {
    // 1. Direct fireball hit.
    const hitState = createGameState('kael', 'yumi', { skipIntro: true });
    hitState.fighters[0].x = 260;
    hitState.fighters[1].x = 600;

    stepGame(hitState, [makeInput({ special1: true }), makeInput()]);
    runFrames(hitState, 14);
    expect(hitState.projectiles.length).toBe(1);

    let peakHitstop = 0;
    for (let i = 0; i < 50; i++) {
      stepGame(hitState, [makeInput(), makeInput()]);
      peakHitstop = Math.max(peakHitstop, hitState.hitstopFrames);
    }
    expect(hitState.fighters[1].health).toBe(
      MAX_HEALTH - KAEL_DEF.moves.special1.damage,
    );
    expect(peakHitstop).toBe(HITSTOP_BY_STRENGTH.special);
    expect(hitState.projectiles.length).toBe(0);

    // 2. Opposing projectiles clash and neutralize each other.
    const clashState = createGameState('kael', 'yumi', { skipIntro: true });
    clashState.fighters[0].x = 240;
    clashState.fighters[1].x = 720;

    stepGame(clashState, [makeInput({ special1: true }), makeInput({ special1: true })]);
    let clashed = false;
    for (let i = 0; i < 60; i++) {
      stepGame(clashState, [makeInput(), makeInput()]);
      if (clashState.vfxEvents.some((e) => e.type === 'projectileClash')) {
        clashed = true;
      }
    }
    expect(clashed).toBe(true);
    expect(clashState.projectiles.length).toBe(0);
    expect(clashState.fighters[0].health).toBe(MAX_HEALTH);
    expect(clashState.fighters[1].health).toBe(MAX_HEALTH);
  });
});

describe('Super Meter, Super Flash, and Multi-Hit Supers', () => {
  it('does not activate Super below 100 meter', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].superMeter = 99;

    stepGame(state, [makeInput({ super: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBeNull();
    expect(state.superFlashFrames).toBe(0);
  });

  it('consumes 100 meter, triggers Super Flash freeze, and lands Kael Inferno Meteor multi-hit + wave', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 380;
    state.fighters[1].x = 490;
    state.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(state, [makeInput({ super: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('super');
    expect(state.fighters[0].superMeter).toBe(0);
    expect(state.superFlashFrames).toBe(KAEL_DEF.moves.super.superFlashFrames);
    expect(state.superFlashOwner).toBe(0);
    expect(state.superFlashMoveName).toBe('INFERNO METEOR');
    expect(state.vfxEvents.some((e) => e.type === 'superFlash')).toBe(true);

    // During super flash freeze, defender does not take damage yet.
    const posBefore = state.fighters[0].x;
    runFrames(state, 10);
    expect(state.fighters[0].x).toBe(posBefore);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);

    // Run through the rest of flash + full super rush + inferno wave.
    runFrames(state, 140);
    expect(state.superFlashFrames).toBe(0);
    expect(state.fighters[1].health).toBeLessThan(MAX_HEALTH - 200);
  });

  it('executes Yumi Cyber Tempest multi-hit omni-slash super', () => {
    const state = createGameState('yumi', 'kael', { skipIntro: true });
    state.fighters[0].x = 380;
    state.fighters[1].x = 480;
    state.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(state, [makeInput({ super: true }), makeInput()]);
    expect(state.superFlashMoveName).toBe('CYBER TEMPEST');

    let peakCombo = 0;
    for (let i = 0; i < 140; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      peakCombo = Math.max(peakCombo, state.fighters[0].comboCount);
    }

    expect(peakCombo).toBeGreaterThanOrEqual(4);
    expect(state.fighters[1].health).toBeLessThan(MAX_HEALTH - 200);
  });
});

describe('Round Progression, KO Slow-Mo, Perfect Callout, and Rematch', () => {
  it('runs Round Intro -> Fighting -> KO Slow-Mo -> Perfect Round 1 -> Round 2 -> Match Win -> Rematch', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: false });

    // Round 1 intro starts with "ROUND 1" and transitions to "FIGHT!" then fighting.
    expect(state.phase).toBe('roundIntro');
    expect(state.bannerText).toBe('ROUND 1');
    runFrames(state, 70);
    expect(state.banner).toBe('fight');
    expect(state.bannerText).toBe('FIGHT!');
    runFrames(state, ROUND_INTRO_FRAMES - 70);
    expect(state.phase).toBe('fighting');

    // Bring P2 to low HP so a single Heavy finishes with a PERFECT!
    state.fighters[0].x = 400;
    state.fighters[1].x = 475;
    state.fighters[1].health = 40;
    state.fighters[0].superMeter = 65;

    stepGame(state, [makeInput({ heavy: true }), makeInput()]);
    for (let i = 0; i < 15; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.phase === 'koSlowMo') break;
    }

    expect(state.phase).toBe('koSlowMo');
    expect(state.koSlowMoFrames).toBe(KO_SLOWMO_FRAMES);
    expect(state.bannerText).toBe('K.O.!');
    expect(state.bannerSubtext).toBe('PERFECT!');
    expect(state.perfectRound).toBe(true);
    expect(state.fighters[1].state).toBe('ko');

    // Step through KO slow-mo -> transitions to roundEnd with 1-0 round win.
    runFrames(state, KO_SLOWMO_FRAMES);
    expect(state.phase).toBe('roundEnd');
    expect(state.roundWins).toEqual([1, 0]);
    expect(state.fighters[0].state).toBe('victory');

    // Wait out roundEnd -> transitions to Round 2 intro, preserving super meter!
    runFrames(state, ROUND_END_FRAMES);
    expect(state.roundNumber).toBe(2);
    expect(state.phase).toBe('roundIntro');
    expect(state.bannerText).toBe('ROUND 2');
    expect(state.fighters[0].health).toBe(MAX_HEALTH);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
    expect(state.fighters[0].superMeter).toBeGreaterThanOrEqual(65);

    // Finish Round 2 intro and win Round 2 -> matchEnd!
    runFrames(state, ROUND_INTRO_FRAMES);
    expect(state.phase).toBe('fighting');
    state.fighters[0].x = 400;
    state.fighters[1].x = 475;
    state.fighters[1].health = 30;

    stepGame(state, [makeInput({ light: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.phase === 'koSlowMo') break;
    }
    expect(state.phase).toBe('koSlowMo');

    runFrames(state, KO_SLOWMO_FRAMES);
    expect(state.phase).toBe('matchEnd');
    expect(state.roundWins).toEqual([2, 0]);
    expect(state.matchWinner).toBe(0);
    expect(state.fighters[0].state).toBe('victory');

    // Clean rematch resets everything.
    rematch(state);
    expect(state.roundNumber).toBe(1);
    expect(state.roundWins).toEqual([0, 0]);
    expect(state.matchWinner).toBeNull();
    expect(state.phase).toBe('roundIntro');
    expect(state.fighters[0].health).toBe(MAX_HEALTH);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
    expect(state.fighters[0].superMeter).toBe(0);
    expect(state.fighters[1].superMeter).toBe(0);
  });
});

describe('Deterministic Fair CPU Opponent AI', () => {
  it('plays active footsies, attacks, stays within bounds, and is 100% deterministic', () => {
    const runSimulation = () => {
      const state = createGameState('kael', 'yumi', { skipIntro: true });
      const ai1 = createAiState('normal', 12345);
      const ai2 = createAiState('normal', 67890);

      for (let i = 0; i < 600; i++) {
        const in1 = computeAiInput(state, 0, ai1);
        const in2 = computeAiInput(state, 1, ai2);
        stepGame(state, [in1, in2]);

        for (const f of state.fighters) {
          expect(Number.isNaN(f.x)).toBe(false);
          expect(Number.isNaN(f.y)).toBe(false);
          expect(f.x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
          expect(f.x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
        }
      }
      return state;
    };

    const runA = runSimulation();
    const runB = runSimulation();

    // Determinism check.
    expect(runA.fighters[0].health).toBe(runB.fighters[0].health);
    expect(runA.fighters[1].health).toBe(runB.fighters[1].health);
    expect(runA.fighters[0].x).toBe(runB.fighters[0].x);
    expect(runA.fighters[1].x).toBe(runB.fighters[1].x);

    // Activity check: fighters actually engaged and dealt damage / built meter.
    const totalDamageDealt =
      MAX_HEALTH - runA.fighters[0].health + (MAX_HEALTH - runA.fighters[1].health);
    expect(totalDamageDealt).toBeGreaterThan(0);
  });
});
