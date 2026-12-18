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
import { FIGHTER_LIST, FIGHTERS, GAIUS_DEF, KAEL_DEF, YUMI_DEF } from './fighters';
import {
  createEmptyInput,
  EX_METER_COST,
  GameState,
  GROUND_Y,
  HITSTOP_BY_STRENGTH,
  InputState,
  KO_SLOWMO_FRAMES,
  MAX_HEALTH,
  MAX_SUPER_METER,
  ROUND_END_FRAMES,
  ROUND_INTRO_FRAMES,
  ROUND_TIME_SECONDS,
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

  it('plays Gaius cleanly on hard difficulty and stays idle or auto-guards in training mode', () => {
    const vsState = createGameState('gaius', 'yumi', { skipIntro: true });
    const ai1 = createAiState('hard', 77777);
    const ai2 = createAiState('hard', 88888);

    for (let i = 0; i < 420; i++) {
      const in1 = computeAiInput(vsState, 0, ai1);
      const in2 = computeAiInput(vsState, 1, ai2);
      stepGame(vsState, [in1, in2]);
    }
    const damageDone =
      GAIUS_DEF.maxHealth - vsState.fighters[0].health + (MAX_HEALTH - vsState.fighters[1].health);
    expect(damageDone).toBeGreaterThan(0);

    // Training mode passive dummy.
    const trainIdle = createGameState('kael', 'gaius', {
      mode: 'training',
      trainingConfig: { dummyGuard: 'off' },
    });
    const dummyAi = createAiState('hard', 101);
    const idleInput = computeAiInput(trainIdle, 1, dummyAi);
    expect(idleInput.left).toBe(false);
    expect(idleInput.right).toBe(false);
    expect(idleInput.light).toBe(false);
    expect(idleInput.special1).toBe(false);

    // Training mode afterFirstHit dummy guard.
    const trainGuard = createGameState('kael', 'gaius', {
      mode: 'training',
      trainingConfig: { dummyGuard: 'afterFirstHit' },
    });
    trainGuard.fighters[0].x = 400;
    trainGuard.fighters[1].x = 480;
    // Before first hit, dummy does not guard.
    expect(computeAiInput(trainGuard, 1, dummyAi).right).toBe(false);
    stepGame(trainGuard, [makeInput({ light: true }), computeAiInput(trainGuard, 1, dummyAi)]);
    for (let i = 0; i < 12; i++) {
      stepGame(trainGuard, [makeInput(), computeAiInput(trainGuard, 1, dummyAi)]);
    }
    expect(trainGuard.fighters[1].trainingGuardActive).toBe(true);
    expect(computeAiInput(trainGuard, 1, dummyAi).right).toBe(true);
  });
});

describe('Fighter 3: GAIUS "IRON ONI"', () => {
  it('registers Gaius in FIGHTERS and FIGHTER_LIST with POWER stats, 1120 HP, and wider boxes', () => {
    expect(FIGHTER_LIST.map((f) => f.id)).toEqual(['kael', 'yumi', 'gaius']);
    expect(FIGHTERS.gaius).toBe(GAIUS_DEF);
    expect(GAIUS_DEF.archetype).toBe('POWER');
    expect(GAIUS_DEF.maxHealth).toBe(1120);
    expect(GAIUS_DEF.accentColor).toBe('#e63946');
    expect(GAIUS_DEF.secondaryColor).toBe('#ffb703');
    expect(GAIUS_DEF.pushbox.width).toBeGreaterThan(KAEL_DEF.pushbox.width);
    expect(GAIUS_DEF.hurtboxStand.width).toBeGreaterThan(KAEL_DEF.hurtboxStand.width);
    for (const def of FIGHTER_LIST) {
      expect(def.moveList.length).toBeGreaterThanOrEqual(8);
      expect(def.stats.power).toBeGreaterThanOrEqual(1);
      expect(def.stats.power).toBeLessThanOrEqual(5);
    }

    const state = createGameState('gaius', 'kael', { skipIntro: true });
    expect(state.fighters[0].health).toBe(1120);
    expect(state.fighters[0].maxHealth).toBe(1120);
  });

  it('launches Seismic Slam ground shockwave, armored Oni Charge, and Earthshaker Super', () => {
    // 1. Seismic Slam (special1) spawns 'seismicWave' projectile and hits opponent.
    const slamState = createGameState('gaius', 'kael', { skipIntro: true });
    slamState.fighters[0].x = 260;
    slamState.fighters[1].x = 560;
    stepGame(slamState, [makeInput({ special1: true }), makeInput()]);
    runFrames(slamState, 15);
    expect(slamState.projectiles.length).toBe(1);
    expect(slamState.projectiles[0].visualType).toBe('seismicWave');
    runFrames(slamState, 45);
    expect(slamState.fighters[1].health).toBe(MAX_HEALTH - GAIUS_DEF.moves.special1.damage);

    // 2. Oni Charge (special2) super armor absorbs an incoming light jab and charges through!
    const chargeState = createGameState('gaius', 'kael', { skipIntro: true });
    chargeState.fighters[0].x = 400;
    chargeState.fighters[1].x = 495;
    stepGame(chargeState, [makeInput({ special2: true }), makeInput({ light: true })]);
    let sawArmorHit = false;
    for (let i = 0; i < 30; i++) {
      stepGame(chargeState, [makeInput(), makeInput()]);
      if (chargeState.vfxEvents.some((e) => e.type === 'armorHit')) {
        sawArmorHit = true;
      }
    }
    expect(sawArmorHit).toBe(true);
    expect(chargeState.fighters[1].health).toBeLessThan(MAX_HEALTH - 100);

    // 3. Earthshaker (super) spends 100 meter, flashes EARTHSHAKER, and deals massive multi-hit damage.
    const superState = createGameState('gaius', 'kael', { skipIntro: true });
    superState.fighters[0].x = 380;
    superState.fighters[1].x = 490;
    superState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(superState, [makeInput({ super: true }), makeInput()]);
    expect(superState.fighters[0].superMeter).toBe(0);
    expect(superState.superFlashMoveName).toBe('EARTHSHAKER');
    runFrames(superState, 130);
    expect(superState.fighters[1].health).toBeLessThan(MAX_HEALTH - 240);
  });
});

describe('NEON BREAKER v2 Core Combat Mechanics', () => {
  it('executes Forward Dash and Backdash with dust puffs, afterimages, and 8f backdash strike invulnerability', () => {
    // 1. Forward Dash via double-tap right within 14 frames.
    const fwdState = createGameState('kael', 'yumi', { skipIntro: true });
    const startX = fwdState.fighters[0].x;
    stepGame(fwdState, [makeInput({ right: true }), makeInput()]);
    stepGame(fwdState, [makeInput(), makeInput()]);
    stepGame(fwdState, [makeInput({ right: true }), makeInput()]);

    expect(fwdState.fighters[0].state).toBe('dashForward');
    expect(fwdState.dustPuffs.length).toBeGreaterThan(0);
    expect(fwdState.afterimages.length).toBeGreaterThan(0);

    runFrames(fwdState, 12);
    expect(fwdState.fighters[0].x).toBeGreaterThan(startX + 90);
    expect(fwdState.fighters[0].state).toBe('idle');

    // 2. Backdash via double-tap left: grants 8f strike invulnerability so incoming punch whiffs!
    const backState = createGameState('kael', 'yumi', { skipIntro: true });
    backState.fighters[0].x = 400;
    backState.fighters[1].x = 472;

    // P1 prepares a double-tap left while P2 throws a fast 3f light attack.
    stepGame(backState, [makeInput({ left: true }), makeInput()]);
    stepGame(backState, [makeInput(), makeInput()]);
    stepGame(backState, [makeInput({ left: true }), makeInput({ light: true })]);

    expect(backState.fighters[0].state).toBe('dashBackward');
    expect(getHurtbox(backState.fighters[0])).toBeNull();
    expect(backState.afterimages.length).toBeGreaterThan(0);
    expect(backState.dustPuffs.length).toBeGreaterThan(0);

    // Run through the attack's active frames (frames 3..6) while P1 is strike-invulnerable.
    runFrames(backState, 8);
    expect(backState.fighters[0].health).toBe(MAX_HEALTH);
    // After 8f invulnerability expires, hurtbox returns during recovery of backdash.
    expect(getHurtbox(backState.fighters[0])).not.toBeNull();
  });

  it('triggers Perfect Parry on fresh forward tap within 6f for 0 damage, +15 meter, 8f hitstop, and PARRY! callout', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 480;

    // P1 starts Heavy Straight (7f startup).
    stepGame(state, [makeInput({ heavy: true }), makeInput()]);
    // Advance 4 frames, then P2 taps forward (left for facing -1) 3 frames before impact!
    runFrames(state, 4);
    stepGame(state, [makeInput(), makeInput({ left: true })]);

    let sawParrySpark = false;
    let sawParryState = false;
    let peakHitstop = 0;

    for (let i = 0; i < 8; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      peakHitstop = Math.max(peakHitstop, state.hitstopFrames);
      if (state.vfxEvents.some((e) => e.type === 'parrySpark')) sawParrySpark = true;
      if (state.fighters[1].state === 'parry') sawParryState = true;
    }

    expect(sawParryState).toBe(true);
    expect(sawParrySpark).toBe(true);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
    expect(state.fighters[1].superMeter).toBe(15);
    expect(peakHitstop).toBeGreaterThanOrEqual(8);
    expect(state.callouts.some((c) => c.text === 'PARRY!')).toBe(true);

    // Holding forward continuously long before the attack should NOT parry.
    const heldState = createGameState('kael', 'yumi', { skipIntro: true });
    heldState.fighters[0].x = 380;
    heldState.fighters[1].x = 475;
    runFrames(heldState, 10, {}, { left: true });
    stepGame(heldState, [makeInput({ light: true }), makeInput({ left: true })]);
    runFrames(heldState, 8, {}, { left: true });
    expect(heldState.fighters[1].health).toBeLessThan(MAX_HEALTH);
  });

  it('throws blocking opponents and cancels into throwTech with TECH! callout when defender techs within 7f', () => {
    // 1. Throw beats a blocking opponent!
    const throwState = createGameState('kael', 'yumi', { skipIntro: true });
    throwState.fighters[0].x = 400;
    throwState.fighters[1].x = 470;

    // P2 holds right (blocking), P1 presses throwBtn.
    stepGame(throwState, [makeInput({ throwBtn: true }), makeInput({ right: true })]);
    expect(throwState.fighters[0].state).toBe('throwAttempt');

    runFrames(throwState, 20, {}, { right: true });
    expect(throwState.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.throw.damage);

    // 2. Throw via light + kick simultaneous shortcut also works.
    const lkThrow = createGameState('yumi', 'kael', { skipIntro: true });
    lkThrow.fighters[0].x = 400;
    lkThrow.fighters[1].x = 470;
    stepGame(lkThrow, [makeInput({ light: true, kick: true }), makeInput({ right: true, down: true })]);
    expect(lkThrow.fighters[0].state).toBe('throwAttempt');
    runFrames(lkThrow, 20, {}, { right: true, down: true });
    expect(lkThrow.fighters[1].health).toBe(MAX_HEALTH - YUMI_DEF.moves.throw.damage);

    // 3. Throw Tech: defender presses throw 3 frames after grab connects -> TECH!, 0 damage, pushed apart!
    const techState = createGameState('kael', 'yumi', { skipIntro: true });
    techState.fighters[0].x = 400;
    techState.fighters[1].x = 468;

    stepGame(techState, [makeInput({ throwBtn: true }), makeInput()]);
    // Wait until grab connects on frame 4, then 3 frames later P2 techs!
    runFrames(techState, 6);
    expect(techState.fighters[1].state).toBe('thrown');
    const distBeforeTech = Math.abs(techState.fighters[1].x - techState.fighters[0].x);

    stepGame(techState, [makeInput(), makeInput({ throwBtn: true })]);
    expect(techState.fighters[0].state).toBe('throwTech');
    expect(techState.fighters[1].state).toBe('throwTech');
    expect(techState.vfxEvents.some((e) => e.type === 'throwTech')).toBe(true);
    expect(techState.callouts.some((c) => c.text === 'TECH!')).toBe(true);

    runFrames(techState, 20);
    expect(techState.fighters[0].health).toBe(MAX_HEALTH);
    expect(techState.fighters[1].health).toBe(MAX_HEALTH);
    expect(Math.abs(techState.fighters[1].x - techState.fighters[0].x)).toBeGreaterThan(
      distBeforeTech + 40,
    );
  });

  it('executes EX Specials spending 50 meter, spawning golden afterimages and EX! callout', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 300;
    state.fighters[1].x = 560;
    state.fighters[0].superMeter = 75;

    stepGame(state, [makeInput({ exBtn: true, special1: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('exSpecial1');
    expect(state.fighters[0].superMeter).toBe(75 - EX_METER_COST);
    expect(state.callouts.some((c) => c.text === 'EX!')).toBe(true);
    expect(state.afterimages.some((g) => g.color === '#ffd700')).toBe(true);

    runFrames(state, 12);
    expect(state.projectiles.length).toBe(1);
    expect(state.projectiles[0].visualType).toBe('exEmberWave');
    expect(state.projectiles[0].hitsRemaining).toBe(2);

    // Also verify heavy + special2 shortcut triggers exSpecial2 when meter >= 50.
    const ex2State = createGameState('yumi', 'kael', { skipIntro: true });
    ex2State.fighters[0].superMeter = 50;
    stepGame(ex2State, [makeInput({ heavy: true, special2: true }), makeInput()]);
    expect(ex2State.fighters[0].currentMove).toBe('exSpecial2');
    expect(ex2State.fighters[0].superMeter).toBe(0);
    expect(ex2State.callouts.some((c) => c.text === 'EX!')).toBe(true);
  });

  it('triggers Counter Hit (1.15x damage, +4 hitstop, +6 hitstun, COUNTER!), Punish, First Attack, and 6f input buffer', () => {
    // 1. Counter Hit: Yumi 3f light hits Gaius during 9f heavy startup.
    const counterState = createGameState('yumi', 'gaius', { skipIntro: true });
    counterState.fighters[0].x = 400;
    counterState.fighters[1].x = 480;

    stepGame(counterState, [makeInput({ light: true }), makeInput({ heavy: true })]);
    let peakHitstop = 0;
    let sawCounterHitstun = 0;
    for (let i = 0; i < 8; i++) {
      stepGame(counterState, [makeInput(), makeInput()]);
      peakHitstop = Math.max(peakHitstop, counterState.hitstopFrames);
      if (counterState.fighters[1].state === 'hitstun') {
        sawCounterHitstun = Math.max(sawCounterHitstun, counterState.fighters[1].hitstunFrames);
      }
    }

    const expectedCounterDmg = Math.round(YUMI_DEF.moves.light.damage * 1.15);
    expect(counterState.fighters[1].health).toBe(GAIUS_DEF.maxHealth - expectedCounterDmg);
    expect(peakHitstop).toBe(HITSTOP_BY_STRENGTH.light + 4);
    expect(sawCounterHitstun).toBeGreaterThanOrEqual(YUMI_DEF.moves.light.hitstun + 5);
    expect(counterState.callouts.some((c) => c.text === 'COUNTER!')).toBe(true);
    expect(counterState.callouts.some((c) => c.text === 'FIRST ATTACK!')).toBe(true);

    // 2. Punish: hitting opponent during move recovery emits PUNISH! callout.
    const punishState = createGameState('yumi', 'gaius', { skipIntro: true });
    punishState.fighters[0].x = 300;
    punishState.fighters[1].x = 500;
    // Gaius whiffs sweep (8f startup + 5f active + 19f recovery) out of range.
    stepGame(punishState, [makeInput(), makeInput({ down: true, kick: true })]);
    runFrames(punishState, 14);
    // Now Gaius is in recovery; Yumi steps in and punishes with light.
    punishState.fighters[0].x = 435;
    stepGame(punishState, [makeInput({ light: true }), makeInput()]);
    runFrames(punishState, 6);
    expect(punishState.callouts.some((c) => c.text === 'PUNISH!')).toBe(true);

    // 3. 6-frame Input Buffer: press special2 DURING hitstop, release, and verify cancel fires right after hitstop!
    const bufState = createGameState('kael', 'yumi', { skipIntro: true });
    bufState.fighters[0].x = 400;
    bufState.fighters[1].x = 475;
    stepGame(bufState, [makeInput({ heavy: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      stepGame(bufState, [makeInput(), makeInput()]);
      if (bufState.hitstopFrames > 0) break;
    }
    expect(bufState.hitstopFrames).toBeGreaterThan(2);
    // Press special2 2 frames before hitstop ends, then release.
    runFrames(bufState, bufState.hitstopFrames - 2);
    stepGame(bufState, [makeInput({ special2: true }), makeInput()]);
    // Release and step through remaining hitstop + 1 frame.
    runFrames(bufState, 3);
    expect(bufState.fighters[0].currentMove).toBe('special2');
  });

  it('triggers Corner Wall Bounce once per combo when wallBounce move hits near stage wall', () => {
    const state = createGameState('gaius', 'kael', { skipIntro: true });
    state.fighters[1].x = STAGE_RIGHT_BOUND - 40;
    state.fighters[0].x = STAGE_RIGHT_BOUND - 130;

    stepGame(state, [makeInput({ special2: true }), makeInput()]);
    let sawWallBounce = false;
    let reboundVx = 0;
    let reboundVy = 0;

    for (let i = 0; i < 25; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[1].state === 'wallBounce') {
        sawWallBounce = true;
        reboundVx = state.fighters[1].vx;
        reboundVy = state.fighters[1].vy;
        break;
      }
    }

    expect(sawWallBounce).toBe(true);
    expect(reboundVx).toBeLessThan(0); // Bounced inward away from right wall
    expect(reboundVy).toBeLessThan(0); // Launched upward for juggle follow-ups
    expect(state.fighters[1].wallBounceUsed).toBe(true);
    expect(state.callouts.some((c) => c.text === 'WALL BOUNCE!')).toBe(true);
    expect(getHurtbox(state.fighters[1])).not.toBeNull(); // Juggleable!
  });

  it('keeps timer infinite and regenerates defender HP (60f) and meter (90f) in Training Mode', () => {
    const state = createGameState('kael', 'yumi', { mode: 'training' });
    expect(state.phase).toBe('fighting');
    expect(state.roundTimerSeconds).toBe(ROUND_TIME_SECONDS);

    // Spend 50 meter on an EX move and deal damage to P2.
    state.fighters[0].x = 400;
    state.fighters[1].x = 475;
    state.fighters[0].superMeter = 100;

    stepGame(state, [makeInput({ exBtn: true, special2: true }), makeInput()]);
    expect(state.fighters[0].superMeter).toBe(50);

    // Let EX Rising Dragon connect and finish, plus let P2 recover from knockdown.
    runFrames(state, 90);
    expect(state.roundTimerSeconds).toBe(ROUND_TIME_SECONDS);
    expect(state.fighters[1].health).toBeLessThan(MAX_HEALTH);

    // Wait 95 idle frames -> P2 HP should regenerate back to full (60f delay + regen) and P1 meter back to 100 (90f delay + refill).
    runFrames(state, 120);
    expect(state.roundTimerSeconds).toBe(ROUND_TIME_SECONDS);
    expect(state.fighters[1].health).toBe(MAX_HEALTH);
    expect(state.fighters[0].superMeter).toBe(MAX_SUPER_METER);
  });
});
