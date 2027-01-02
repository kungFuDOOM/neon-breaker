import { describe, expect, it } from 'vitest';
import { computeAiInput, createAiState } from './ai';
import {
  createGameState,
  GATLING_CANCEL_MAP,
  getHurtbox,
  getPushbox,
  localBoxToRect,
  rectsOverlap,
  rematch,
  resetRound,
  stepGame,
} from './combat';
import {
  ARCADE_FINAL_BOSS_ID,
  buildArcadeLadder,
  FIGHTER_LIST,
  FIGHTERS,
  GAIUS_DEF,
  HANA_DEF,
  KAEL_DEF,
  KAGE_DEF,
  KUROGANE_DEF,
  NYX_DEF,
  RAJA_DEF,
  REXX_DEF,
  ROSTER_ORDER,
  VOLT_DEF,
  YUMI_DEF,
} from './fighters';
import {
  BURST_DASH_METER_COST,
  createEmptyInput,
  EX_FOLLOWUP_METER_COST,
  EX_METER_COST,
  GameState,
  GROUND_Y,
  HITSTOP_BY_STRENGTH,
  INPUT_BUFFER_FRAMES,
  InputState,
  KO_SLOWMO_FRAMES,
  MAX_HEALTH,
  MAX_SUPER_METER,
  ROUND_END_FRAMES,
  ROUND_INTRO_FRAMES,
  ROUND_TIME_SECONDS,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
  VfxEventType,
} from './types';
import { getThrowChoreography, THROW_TECH_WINDOW_CANONICAL } from './throwAnim';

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
  it('registers Gaius in FIGHTERS and FIGHTER_LIST with POWER stats, 1070 HP, and wider boxes', () => {
    expect(FIGHTER_LIST.map((f) => f.id)).toEqual([
      'kael',
      'yumi',
      'gaius',
      'nyx',
      'kage',
      'raja',
      'volt',
      'hana',
      'rexx',
      'kurogane',
    ]);
    expect(ROSTER_ORDER).toEqual([
      'kael',
      'yumi',
      'gaius',
      'nyx',
      'kage',
      'raja',
      'volt',
      'hana',
      'rexx',
      'kurogane',
    ]);
    expect(FIGHTERS.gaius).toBe(GAIUS_DEF);
    expect(GAIUS_DEF.archetype).toBe('POWER');
    expect(GAIUS_DEF.maxHealth).toBe(1070);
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
    expect(state.fighters[0].health).toBe(1070);
    expect(state.fighters[0].maxHealth).toBe(1070);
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

    runFrames(throwState, 45, {}, { right: true });
    expect(throwState.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.throw.damage);

    // 2. Throw via light + kick simultaneous shortcut also works.
    const lkThrow = createGameState('yumi', 'kael', { skipIntro: true });
    lkThrow.fighters[0].x = 400;
    lkThrow.fighters[1].x = 470;
    stepGame(lkThrow, [makeInput({ light: true, kick: true }), makeInput({ right: true, down: true })]);
    expect(lkThrow.fighters[0].state).toBe('throwAttempt');
    runFrames(lkThrow, 45, {}, { right: true, down: true });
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

describe('Wave 1 Unit 2: Fighter 4 (NYX) & Fighter 5 (KAGE)', () => {
  it('registers NYX and KAGE with exact stats, colors, HP, and snappy boosted walk speeds', () => {
    expect(FIGHTERS.nyx).toBe(NYX_DEF);
    expect(FIGHTERS.kage).toBe(KAGE_DEF);

    expect(NYX_DEF.title).toBe('NEON PULSE');
    expect(NYX_DEF.archetype).toBe('DUELIST');
    expect(NYX_DEF.accentColor).toBe('#c04dff');
    expect(NYX_DEF.secondaryColor).toBe('#00e5ff');
    expect(NYX_DEF.stats).toEqual({ power: 4, speed: 4, range: 4 });
    expect(NYX_DEF.maxHealth).toBe(980);
    expect(NYX_DEF.walkForwardSpeed).toBe(6.2);
    expect(NYX_DEF.walkBackwardSpeed).toBe(4.6);

    expect(KAGE_DEF.title).toBe('SHADOW FANG');
    expect(KAGE_DEF.archetype).toBe('NINJA');
    expect(KAGE_DEF.accentColor).toBe('#10ff88');
    expect(KAGE_DEF.secondaryColor).toBe('#5b4bff');
    expect(KAGE_DEF.stats).toEqual({ power: 3, speed: 5, range: 3 });
    expect(KAGE_DEF.maxHealth).toBe(960);
    expect(KAGE_DEF.walkForwardSpeed).toBe(7.4);
    expect(KAGE_DEF.walkBackwardSpeed).toBe(6.2);

    // Verify snappy boosted fighter walk speeds in live simulation
    const speedState = createGameState('kage', 'nyx', { skipIntro: true });
    speedState.fighters[0].x = 220;
    speedState.fighters[1].x = 740;
    const kageStart = speedState.fighters[0].x;
    const nyxStart = speedState.fighters[1].x;

    runFrames(speedState, 10, { right: true }, { left: true });
    const kageDelta = speedState.fighters[0].x - kageStart;
    const nyxDelta = nyxStart - speedState.fighters[1].x;

    expect(kageDelta).toBeCloseTo(KAGE_DEF.walkForwardSpeed * 10, 1);
    expect(nyxDelta).toBeCloseTo(NYX_DEF.walkForwardSpeed * 10, 1);
    expect(kageDelta).toBeGreaterThan(nyxDelta);
    expect(KAEL_DEF.walkForwardSpeed).toBeGreaterThanOrEqual(6.0);
    expect(YUMI_DEF.walkForwardSpeed).toBeGreaterThanOrEqual(6.8);
  });

  it('teleports KAGE behind opponent with facing flip on Shadow Blink and lands Crescent Dive Kick & Phantom Mirage', () => {
    // 1. Shadow Blink (special1): teleports Kage behind opponent clamped in bounds, flips facing, and lands ambush slash!
    const blinkState = createGameState('kage', 'nyx', { skipIntro: true });
    blinkState.fighters[0].x = 280;
    blinkState.fighters[1].x = 520;
    expect(blinkState.fighters[0].facing).toBe(1);

    stepGame(blinkState, [makeInput({ special1: true }), makeInput()]);
    let sawBlinkVfx = false;
    let teleportedBehind = false;
    let flippedFacing = false;

    for (let i = 0; i < 20; i++) {
      stepGame(blinkState, [makeInput(), makeInput()]);
      if (blinkState.vfxEvents.some((e) => e.type === 'shadowBlink')) {
        sawBlinkVfx = true;
      }
      if (blinkState.fighters[0].x > blinkState.fighters[1].x) {
        teleportedBehind = true;
        if (blinkState.fighters[0].facing === -1) {
          flippedFacing = true;
        }
      }
    }

    expect(sawBlinkVfx).toBe(true);
    expect(teleportedBehind).toBe(true);
    expect(flippedFacing).toBe(true);
    expect(blinkState.fighters[0].x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
    expect(blinkState.fighters[0].x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
    expect(blinkState.fighters[1].health).toBe(NYX_DEF.maxHealth - KAGE_DEF.moves.special1.damage);

    // 2. Crescent Dive Kick (special2): leaps airborne then dives downward-forward and hits opponent!
    const diveState = createGameState('kage', 'nyx', { skipIntro: true });
    diveState.fighters[0].x = 320;
    diveState.fighters[1].x = 465;

    stepGame(diveState, [makeInput({ special2: true }), makeInput()]);
    let minY = GROUND_Y;
    let sawDownwardDive = false;
    for (let i = 0; i < 42; i++) {
      stepGame(diveState, [makeInput(), makeInput()]);
      minY = Math.min(minY, diveState.fighters[0].y);
      if (!diveState.fighters[0].grounded && diveState.fighters[0].vy > 6 && diveState.fighters[0].vx > 8) {
        sawDownwardDive = true;
      }
    }

    expect(minY).toBeLessThan(GROUND_Y - 35);
    expect(sawDownwardDive).toBe(true);
    expect(diveState.fighters[0].x).toBeGreaterThan(380);
    expect(diveState.fighters[1].health).toBeLessThan(NYX_DEF.maxHealth);

    // 3. Phantom Mirage Super: omnislash teleport flurry across opponent with portrait cut-in!
    const superState = createGameState('kage', 'nyx', { skipIntro: true });
    superState.fighters[0].x = 340;
    superState.fighters[1].x = 500;
    superState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(superState, [makeInput({ super: true }), makeInput()]);
    expect(superState.superFlashMoveName).toBe('PHANTOM MIRAGE');
    let peakCombo = 0;
    for (let i = 0; i < 140; i++) {
      stepGame(superState, [makeInput(), makeInput()]);
      peakCombo = Math.max(peakCombo, superState.fighters[0].comboCount);
    }
    expect(peakCombo).toBeGreaterThanOrEqual(4);
    expect(superState.fighters[1].health).toBeLessThan(NYX_DEF.maxHealth - 200);
  });

  it('runs deterministic CPU AI match between NYX (duelist) and KAGE (ninja) within bounds', () => {
    const state = createGameState('nyx', 'kage', { skipIntro: true });
    const aiNyx = createAiState('hard', 44444);
    const aiKage = createAiState('hard', 55555);

    for (let i = 0; i < 480; i++) {
      const in1 = computeAiInput(state, 0, aiNyx);
      const in2 = computeAiInput(state, 1, aiKage);
      stepGame(state, [in1, in2]);
      for (const f of state.fighters) {
        expect(Number.isNaN(f.x)).toBe(false);
        expect(Number.isNaN(f.y)).toBe(false);
        expect(f.x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
        expect(f.x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
      }
    }

    const totalDamage =
      NYX_DEF.maxHealth - state.fighters[0].health + (KAGE_DEF.maxHealth - state.fighters[1].health);
    expect(totalDamage).toBeGreaterThan(0);
  });
});

describe('Wave 2 Unit 1: Fighter 6 (RAJA) & Fighter 7 (KUROGANE)', () => {
  it('registers RAJA and KUROGANE in the 10-fighter roster with exact archetypes, HP, and walk speeds', () => {
    expect(FIGHTERS.raja).toBe(RAJA_DEF);
    expect(FIGHTERS.kurogane).toBe(KUROGANE_DEF);
    expect(ROSTER_ORDER).toHaveLength(10);

    expect(RAJA_DEF.title).toBe('IRON TIGER');
    expect(RAJA_DEF.archetype).toBe('MUAY THAI');
    expect(RAJA_DEF.maxHealth).toBe(1040);
    expect(RAJA_DEF.walkForwardSpeed).toBe(6.2);
    expect(RAJA_DEF.walkBackwardSpeed).toBe(5.0);
    expect(RAJA_DEF.moves.kick.hitbox!.width).toBeGreaterThan(KAEL_DEF.moves.kick.hitbox!.width);

    expect(KUROGANE_DEF.title).toBe('MECHA RONIN');
    expect(KUROGANE_DEF.archetype).toBe('BOSS');
    expect(KUROGANE_DEF.maxHealth).toBe(1030);
    expect(KUROGANE_DEF.walkForwardSpeed).toBe(5.2);
    expect(KUROGANE_DEF.walkBackwardSpeed).toBe(4.2);
    // Boss design: huge Odachi hitboxes & high damage balanced by longer whiff recovery
    expect(KUROGANE_DEF.moves.heavy.hitHeight).toBe('overhead');
    expect(KUROGANE_DEF.moves.heavy.damage).toBeGreaterThan(KAEL_DEF.moves.heavy.damage);
    expect(KUROGANE_DEF.moves.heavy.recovery).toBeGreaterThan(KAEL_DEF.moves.heavy.recovery);
    expect(KUROGANE_DEF.moves.special2.recovery).toBeGreaterThan(
      KUROGANE_DEF.moves.special2.blockstun,
    );
  });

  it('executes RAJA Tiger Knee Crush, armored EX Tiger Knee with Wall Bounce, Cyclone Elbow, and Nine-Limb Fury', () => {
    // 1. Tiger Knee Crush (special1): fast lunging flying knee closes space & hits hard.
    const kneeState = createGameState('raja', 'kael', { skipIntro: true });
    kneeState.fighters[0].x = 320;
    kneeState.fighters[1].x = 490;
    stepGame(kneeState, [makeInput({ special1: true }), makeInput()]);
    let sawFlameBurst = false;
    for (let i = 0; i < 36; i++) {
      stepGame(kneeState, [makeInput(), makeInput()]);
      if (kneeState.vfxEvents.some((e) => e.type === 'flameBurst')) sawFlameBurst = true;
    }
    expect(sawFlameBurst).toBe(true);
    expect(kneeState.fighters[0].x).toBeGreaterThan(390);
    expect(kneeState.fighters[1].health).toBe(MAX_HEALTH - RAJA_DEF.moves.special1.damage);

    // 2. EX Tiger Knee (exSpecial1): armored startup absorbs incoming jab and causes corner Wall Bounce!
    const exKneeState = createGameState('raja', 'kael', { skipIntro: true });
    exKneeState.fighters[1].x = STAGE_RIGHT_BOUND - 45;
    exKneeState.fighters[0].x = STAGE_RIGHT_BOUND - 135;
    exKneeState.fighters[0].superMeter = EX_METER_COST;

    stepGame(exKneeState, [makeInput({ exBtn: true, special1: true }), makeInput({ light: true })]);
    expect(exKneeState.fighters[0].currentMove).toBe('exSpecial1');
    expect(exKneeState.fighters[0].superMeter).toBe(0);

    let sawArmorHit = false;
    let sawWallBounce = false;
    for (let i = 0; i < 36; i++) {
      stepGame(exKneeState, [makeInput(), makeInput()]);
      if (exKneeState.vfxEvents.some((e) => e.type === 'armorHit')) sawArmorHit = true;
      if (exKneeState.fighters[1].state === 'wallBounce') sawWallBounce = true;
    }
    expect(sawArmorHit).toBe(true);
    expect(sawWallBounce).toBe(true);

    // 3. Cyclone Elbow (special2): advancing multi-hit knee-into-roundhouse combo.
    const cycloneState = createGameState('raja', 'kael', { skipIntro: true });
    cycloneState.fighters[0].x = 380;
    cycloneState.fighters[1].x = 465;
    stepGame(cycloneState, [makeInput({ special2: true }), makeInput()]);
    let peakCombo = 0;
    for (let i = 0; i < 55; i++) {
      stepGame(cycloneState, [makeInput(), makeInput()]);
      peakCombo = Math.max(peakCombo, cycloneState.fighters[0].comboCount);
    }
    expect(peakCombo).toBeGreaterThanOrEqual(2);
    expect(cycloneState.fighters[1].health).toBeLessThan(MAX_HEALTH - 95);

    // 4. Emperor's Nine-Limb Fury (super): portrait cut-in, multi-hit rush, skyward flaming tiger knee!
    const superState = createGameState('raja', 'kael', { skipIntro: true });
    superState.fighters[0].x = 360;
    superState.fighters[1].x = 470;
    superState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(superState, [makeInput({ super: true }), makeInput()]);
    expect(superState.superFlashMoveName).toBe("EMPEROR'S NINE-LIMB FURY");
    let superPeakCombo = 0;
    let minY = GROUND_Y;
    for (let i = 0; i < 150; i++) {
      stepGame(superState, [makeInput(), makeInput()]);
      superPeakCombo = Math.max(superPeakCombo, superState.fighters[0].comboCount);
      minY = Math.min(minY, superState.fighters[0].y);
    }
    expect(superPeakCombo).toBeGreaterThanOrEqual(4);
    expect(minY).toBeLessThan(GROUND_Y - 60);
    expect(superState.fighters[1].health).toBeLessThan(MAX_HEALTH - 220);
  });

  it('executes KUROGANE Crimson Crescent, armored EX Crimson Horizon, invulnerable EX Void Iaijutsu, and mid-to-long Eclipse Judgment', () => {
    // 1. Crimson Crescent (special1): fires giant 'crimsonCrescent' wave across mid-to-long range.
    const waveState = createGameState('kurogane', 'raja', { skipIntro: true });
    waveState.fighters[0].x = 240;
    waveState.fighters[1].x = 640;
    stepGame(waveState, [makeInput({ special1: true }), makeInput()]);
    runFrames(waveState, 16);
    expect(waveState.projectiles.length).toBe(1);
    expect(waveState.projectiles[0].visualType).toBe('crimsonCrescent');
    runFrames(waveState, 50);
    expect(waveState.fighters[1].health).toBe(
      RAJA_DEF.maxHealth - KUROGANE_DEF.moves.special1.damage,
    );

    // 2. EX Crimson Horizon (exSpecial1): armored startup firing 3-hit 'exCrimsonHorizon' shockwave.
    const exWaveState = createGameState('kurogane', 'raja', { skipIntro: true });
    exWaveState.fighters[0].x = 380;
    exWaveState.fighters[1].x = 465;
    exWaveState.fighters[0].superMeter = EX_METER_COST;
    stepGame(exWaveState, [makeInput({ exBtn: true, special1: true }), makeInput({ light: true })]);
    let sawArmor = false;
    let sawExProj = false;
    for (let i = 0; i < 45; i++) {
      stepGame(exWaveState, [makeInput(), makeInput()]);
      if (exWaveState.vfxEvents.some((e) => e.type === 'armorHit')) sawArmor = true;
      if (exWaveState.projectiles.some((p) => p.visualType === 'exCrimsonHorizon')) {
        sawExProj = true;
      }
    }
    expect(sawArmor).toBe(true);
    expect(sawExProj).toBe(true);
    expect(exWaveState.fighters[1].health).toBeLessThan(RAJA_DEF.maxHealth - 100);

    // 3. EX Void Iaijutsu (exSpecial2): invulnerable startup + super-speed forward iai-dash cleave with wallBounce.
    const iaiState = createGameState('kurogane', 'raja', { skipIntro: true });
    iaiState.fighters[1].x = STAGE_RIGHT_BOUND - 45;
    iaiState.fighters[0].x = STAGE_RIGHT_BOUND - 190;
    iaiState.fighters[0].superMeter = EX_METER_COST;

    stepGame(iaiState, [makeInput({ exBtn: true, special2: true }), makeInput()]);
    expect(iaiState.fighters[0].currentMove).toBe('exSpecial2');
    expect(getHurtbox(iaiState.fighters[0])).toBeNull(); // Invulnerable startup!

    let sawWallBounce = false;
    for (let i = 0; i < 40; i++) {
      stepGame(iaiState, [makeInput(), makeInput()]);
      if (iaiState.fighters[1].state === 'wallBounce') sawWallBounce = true;
    }
    expect(sawWallBounce).toBe(true);
    expect(iaiState.fighters[1].health).toBeLessThan(RAJA_DEF.maxHealth - 130);

    // 4. Eclipse Judgment (super): long-range iai-cut hits at mid-to-far range (~280px) but whiffs from full arena (680px).
    const eclipseState = createGameState('kurogane', 'raja', { skipIntro: true });
    eclipseState.fighters[0].x = 240;
    eclipseState.fighters[1].x = 520; // 280px away - long mid-screen range
    eclipseState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(eclipseState, [makeInput({ super: true }), makeInput()]);
    expect(eclipseState.superFlashMoveName).toBe('ECLIPSE JUDGMENT');
    let eclipsePeakCombo = 0;
    let sawSlashTrail = false;
    for (let i = 0; i < 150; i++) {
      stepGame(eclipseState, [makeInput(), makeInput()]);
      eclipsePeakCombo = Math.max(eclipsePeakCombo, eclipseState.fighters[0].comboCount);
      if (eclipseState.vfxEvents.some((e) => e.type === 'slashTrail')) sawSlashTrail = true;
    }
    expect(sawSlashTrail).toBe(true);
    expect(eclipsePeakCombo).toBeGreaterThanOrEqual(4);
    expect(eclipseState.fighters[1].health).toBeLessThan(RAJA_DEF.maxHealth - 250);

    const farEclipseState = createGameState('kurogane', 'raja', { skipIntro: true });
    farEclipseState.fighters[0].x = 120;
    farEclipseState.fighters[1].x = 800; // 680px away - full arena should whiff
    farEclipseState.fighters[0].superMeter = MAX_SUPER_METER;
    stepGame(farEclipseState, [makeInput({ super: true }), makeInput()]);
    runFrames(farEclipseState, 150);
    expect(farEclipseState.fighters[1].health).toBe(RAJA_DEF.maxHealth);
  });

  it('runs deterministic CPU AI match between RAJA (MUAY THAI) and KUROGANE (BOSS) within bounds', () => {
    const state = createGameState('raja', 'kurogane', { skipIntro: true });
    const aiRaja = createAiState('hard', 13579);
    const aiKurogane = createAiState('hard', 24680);

    for (let i = 0; i < 480; i++) {
      const in1 = computeAiInput(state, 0, aiRaja);
      const in2 = computeAiInput(state, 1, aiKurogane);
      stepGame(state, [in1, in2]);
      for (const f of state.fighters) {
        expect(Number.isNaN(f.x)).toBe(false);
        expect(Number.isNaN(f.y)).toBe(false);
        expect(f.x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
        expect(f.x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
      }
    }

    const totalDamage =
      RAJA_DEF.maxHealth -
      state.fighters[0].health +
      (KUROGANE_DEF.maxHealth - state.fighters[1].health);
    expect(totalDamage).toBeGreaterThan(0);
  });
});

describe('Wave 2 Unit 2: Arcade Final Boss Ladder & 10-Fighter Move Lists', () => {
  it('buildArcadeLadder() always places KUROGANE as the final boss with no duplicate non-boss stages for every selectable fighter', () => {
    expect(ARCADE_FINAL_BOSS_ID).toBe('kurogane');

    for (const playerId of ROSTER_ORDER) {
      const ladder = buildArcadeLadder(playerId);
      const nonBossStages = ladder.slice(0, -1);

      // KUROGANE is ALWAYS the final match of Arcade Mode
      expect(ladder[ladder.length - 1]).toBe('kurogane');

      // No duplicate non-boss stages, and KUROGANE never appears early
      expect(new Set(nonBossStages).size).toBe(nonBossStages.length);
      expect(nonBossStages).not.toContain('kurogane');
      expect(nonBossStages).not.toContain(playerId);

      if (playerId === 'kurogane') {
        // Shadow boss mirror final match after all 9 other fighters
        expect(ladder).toEqual([
          'kael',
          'yumi',
          'gaius',
          'nyx',
          'kage',
          'raja',
          'volt',
          'hana',
          'rexx',
          'kurogane',
        ]);
      } else {
        // Every non-player, non-boss fighter once, followed by KUROGANE
        expect(ladder).toHaveLength(ROSTER_ORDER.length - 1);
        expect(ladder).not.toContain(playerId);
      }
    }

    // Explicit check for RAJA's ladder
    expect(buildArcadeLadder('raja')).toEqual([
      'kael',
      'yumi',
      'gaius',
      'nyx',
      'kage',
      'volt',
      'hana',
      'rexx',
      'kurogane',
    ]);
  });

  it('includes complete Move List entries for RAJA ("IRON TIGER") and KUROGANE ("MECHA RONIN")', () => {
    const rajaNames = RAJA_DEF.moveList.map((m) => m.name);
    expect(RAJA_DEF.title).toBe('IRON TIGER');
    expect(rajaNames).toContain('TIGER KNEE CRUSH');
    expect(rajaNames).toContain('CYCLONE ELBOW');
    expect(rajaNames).toContain('EX TIGER KNEE');
    expect(rajaNames).toContain('EX CYCLONE BARRAGE');
    expect(rajaNames).toContain("EMPEROR'S NINE-LIMB FURY");

    const kuroganeNames = KUROGANE_DEF.moveList.map((m) => m.name);
    expect(KUROGANE_DEF.title).toBe('MECHA RONIN');
    expect(kuroganeNames).toContain('CRIMSON CRESCENT');
    expect(kuroganeNames).toContain('IAIJUTSU DIMENSION SLASH');
    expect(kuroganeNames).toContain('EX CRIMSON HORIZON');
    expect(kuroganeNames).toContain('EX VOID IAIJUTSU');
    expect(kuroganeNames).toContain('ECLIPSE JUDGMENT');
  });
});

describe('NEON BREAKER v3 Combat Feel, Gatling Chains, Launcher Juggles & 8f Input Buffer', () => {
  it('enforces blazing-fast responsive frame data across all 10 fighters, crisp 3f light hitstop, and dedicated crouchHeavy launchers', () => {
    expect(INPUT_BUFFER_FRAMES).toBe(8);
    expect(HITSTOP_BY_STRENGTH).toEqual({
      light: 3,
      heavy: 7,
      special: 9,
      super: 12,
    });

    for (const def of FIGHTER_LIST) {
      // Light: 3-4f startup, 3f active, 5-6f recovery
      expect(def.moves.light.startup).toBeGreaterThanOrEqual(3);
      expect(def.moves.light.startup).toBeLessThanOrEqual(4);
      expect(def.moves.light.active).toBe(3);
      expect(def.moves.light.recovery).toBeGreaterThanOrEqual(5);
      expect(def.moves.light.recovery).toBeLessThanOrEqual(6);

      // Kick: 5-7f startup, 3-4f active, 9-12f recovery
      expect(def.moves.kick.startup).toBeGreaterThanOrEqual(5);
      expect(def.moves.kick.startup).toBeLessThanOrEqual(7);
      expect(def.moves.kick.active).toBeGreaterThanOrEqual(3);
      expect(def.moves.kick.active).toBeLessThanOrEqual(4);
      expect(def.moves.kick.recovery).toBeGreaterThanOrEqual(9);
      expect(def.moves.kick.recovery).toBeLessThanOrEqual(12);

      // Heavy: 7-9f startup, 4f active, 10-13f recovery
      expect(def.moves.heavy.startup).toBeGreaterThanOrEqual(7);
      expect(def.moves.heavy.startup).toBeLessThanOrEqual(9);
      expect(def.moves.heavy.active).toBe(4);
      expect(def.moves.heavy.recovery).toBeGreaterThanOrEqual(10);
      expect(def.moves.heavy.recovery).toBeLessThanOrEqual(13);

      // crouchHeavy (↓ + H): dedicated air-pop launcher
      const ch = def.moves.crouchHeavy;
      expect(ch).toBeDefined();
      expect(ch.launcher).toBe(true);
      expect(ch.knockdown).toBe(false);
      expect(ch.knockbackY).toBeLessThanOrEqual(-13.0);
      expect(ch.cancelInto).toEqual(['special', 'super']);

      // Move list entries for crouchHeavy (↓ + Y) and sweep (↓ + A) using consistent Xbox labels
      const chEntry = def.moveList.find((m) => m.id === 'crouchHeavy');
      const sweepEntry = def.moveList.find((m) => m.id === 'sweep');
      expect(chEntry?.input).toBe('↓ + Y');
      expect(sweepEntry?.input).toBe('↓ + A');

      // At least one EX special marked as launcher with juggle-friendly air velocity
      const exLaunchers = [def.moves.exSpecial1, def.moves.exSpecial2].filter(
        (m) => m.launcher === true,
      );
      expect(exLaunchers.length).toBeGreaterThanOrEqual(1);
      for (const ex of exLaunchers) {
        expect(ex.knockdown).toBe(false);
        expect(ex.knockbackY).toBeLessThanOrEqual(-12.0);
      }
    }

    // Boss balance check preserved
    expect(KUROGANE_DEF.moves.heavy.recovery).toBeGreaterThan(KAEL_DEF.moves.heavy.recovery);

    // Explicit Gatling cancel tree checks
    expect(GATLING_CANCEL_MAP.light).toEqual(
      expect.arrayContaining([
        'light2',
        'kick',
        'heavy',
        'crouchHeavy',
        'sweep',
        'special1',
        'special2',
        'exSpecial1',
        'exSpecial2',
        'super',
      ]),
    );
    expect(GATLING_CANCEL_MAP.special1).toEqual(
      expect.arrayContaining(['special2', 'specialFwd', 'specialDown', 'exFollowup', 'exSpecial1', 'exSpecial2', 'super']),
    );
    expect(GATLING_CANCEL_MAP.exSpecial1).toEqual(['super']);
  });

  it('chains a full anime gatling combo L -> L -> K -> H -> Special -> Super seamlessly via auto forward micro-step', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 340;
    state.fighters[1].x = 415;
    state.fighters[0].superMeter = MAX_SUPER_METER;

    const waitForConnect = (expectedMove: string, maxFrames = 30) => {
      for (let i = 0; i < maxFrames; i++) {
        stepGame(state, [makeInput(), makeInput()]);
        if (state.fighters[0].currentMove === expectedMove && state.fighters[0].moveConnected) {
          return true;
        }
      }
      return false;
    };

    const bufferCancelDuringHitstop = (cancelInput: Partial<InputState>, expectedMove: string) => {
      const prevStartFrame = state.fighters[0].moveStartFrame;
      // Press cancel input while in hitstop (or right on hit), then release and let it fire right out of hitstop
      stepGame(state, [makeInput(cancelInput), makeInput()]);
      for (let i = 0; i < 12; i++) {
        if (
          state.fighters[0].currentMove === expectedMove &&
          state.fighters[0].moveStartFrame > prevStartFrame
        ) {
          return true;
        }
        stepGame(state, [makeInput(), makeInput()]);
        if (
          state.fighters[0].currentMove === expectedMove &&
          state.fighters[0].moveStartFrame > prevStartFrame
        ) {
          return true;
        }
      }
      return (
        state.fighters[0].currentMove === expectedMove &&
        state.fighters[0].moveStartFrame > prevStartFrame
      );
    };

    // 1. First Light (L)
    stepGame(state, [makeInput({ light: true }), makeInput()]);
    expect(state.fighters[0].currentMove).toBe('light');
    expect(state.fighters[0].lightChainCount).toBe(1);
    expect(waitForConnect('light')).toBe(true);
    expect(state.fighters[0].comboCount).toBe(1);
    expect(state.fighters[1].lastHitDir).toBe(1);

    // 2. Chain into 2nd Light (X -> X => light2) with forward micro-step
    expect(bufferCancelDuringHitstop({ light: true }, 'light2')).toBe(true);
    expect(state.fighters[0].lightChainCount).toBe(2);
    expect(state.fighters[0].vx).toBeGreaterThan(0); // Forward micro-step applied!
    expect(waitForConnect('light2')).toBe(true);
    expect(state.fighters[0].comboCount).toBe(2);

    // 3. Chain into Kick (A) with stronger forward micro-step
    expect(bufferCancelDuringHitstop({ kick: true }, 'kick')).toBe(true);
    expect(state.fighters[0].vx).toBeGreaterThan(4.5);
    expect(waitForConnect('kick')).toBe(true);
    expect(state.fighters[0].comboCount).toBe(3);

    // 4. Chain into Heavy (H) with forward micro-step
    expect(bufferCancelDuringHitstop({ heavy: true }, 'heavy')).toBe(true);
    expect(state.fighters[0].vx).toBeGreaterThan(6.0);
    expect(waitForConnect('heavy')).toBe(true);
    expect(state.fighters[0].comboCount).toBe(4);

    // 5. Cancel Heavy into Special 1 (Ember Wave)
    expect(bufferCancelDuringHitstop({ special1: true }, 'special1')).toBe(true);
    expect(waitForConnect('special1', 35)).toBe(true);
    expect(state.fighters[0].comboCount).toBe(5);

    // 6. Cancel Special 1 into Super (Inferno Meteor)
    expect(bufferCancelDuringHitstop({ super: true }, 'super')).toBe(true);
    expect(state.superFlashFrames).toBe(KAEL_DEF.moves.super.superFlashFrames);

    let peakCombo = state.fighters[0].comboCount;
    for (let i = 0; i < 140; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      peakCombo = Math.max(peakCombo, state.fighters[0].comboCount);
    }

    // Full L -> L -> K -> H -> Special1 -> Super connected seamlessly!
    expect(peakCombo).toBeGreaterThanOrEqual(7);
    expect(state.fighters[1].health).toBeLessThan(MAX_HEALTH - 350);
  });

  it('connects L -> L -> K -> H -> crouchHeavy gatling chains across all 10 fighters and supports special -> exSpecial -> super cancels', () => {
    for (const def of FIGHTER_LIST) {
      const state = createGameState(def.id, 'kael', { skipIntro: true });
      state.fighters[0].x = 340;
      state.fighters[1].x = 415;

      const waitConnect = (expectedMove: string, maxFrames = 24) => {
        for (let i = 0; i < maxFrames; i++) {
          stepGame(state, [makeInput(), makeInput()]);
          if (state.fighters[0].currentMove === expectedMove && state.fighters[0].moveConnected) {
            return true;
          }
        }
        return false;
      };

      const cancelInto = (cancelInput: Partial<InputState>, expectedMove: string) => {
        const prevStart = state.fighters[0].moveStartFrame;
        stepGame(state, [makeInput(cancelInput), makeInput()]);
        for (let i = 0; i < 12; i++) {
          if (
            state.fighters[0].currentMove === expectedMove &&
            state.fighters[0].moveStartFrame > prevStart
          ) {
            return true;
          }
          stepGame(state, [makeInput(), makeInput()]);
          if (
            state.fighters[0].currentMove === expectedMove &&
            state.fighters[0].moveStartFrame > prevStart
          ) {
            return true;
          }
        }
        return false;
      };

      stepGame(state, [makeInput({ light: true }), makeInput()]);
      expect(waitConnect('light'), `${def.id} 1st light`).toBe(true);

      expect(cancelInto({ light: true }, 'light2'), `${def.id} X->X (light2)`).toBe(true);
      expect(waitConnect('light2'), `${def.id} 2nd light`).toBe(true);

      expect(cancelInto({ kick: true }, 'kick'), `${def.id} L->K`).toBe(true);
      expect(waitConnect('kick'), `${def.id} kick`).toBe(true);

      expect(cancelInto({ heavy: true }, 'heavy'), `${def.id} K->H`).toBe(true);
      expect(waitConnect('heavy'), `${def.id} heavy`).toBe(true);

      expect(cancelInto({ down: true, heavy: true }, 'crouchHeavy'), `${def.id} H->2H`).toBe(true);
      expect(waitConnect('crouchHeavy'), `${def.id} crouchHeavy`).toBe(true);

      expect(state.fighters[0].comboCount, `${def.id} 5-hit gatling combo`).toBe(5);
      expect(state.fighters[1].grounded, `${def.id} launched airborne`).toBe(false);
    }

    // Verify special1 -> exSpecial1 -> super cancel path works on hit
    const exChain = createGameState('kael', 'yumi', { skipIntro: true });
    exChain.fighters[0].x = 380;
    exChain.fighters[1].x = 460;
    exChain.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(exChain, [makeInput({ special1: true }), makeInput()]);
    for (let i = 0; i < 25; i++) {
      stepGame(exChain, [makeInput(), makeInput()]);
      if (exChain.fighters[0].moveConnected) break;
    }
    expect(exChain.fighters[0].moveConnected).toBe(true);
    stepGame(exChain, [makeInput({ exBtn: true, special1: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      if (exChain.fighters[0].currentMove === 'exSpecial1') break;
      stepGame(exChain, [makeInput(), makeInput()]);
    }
    expect(exChain.fighters[0].currentMove).toBe('exSpecial1');
    expect(exChain.fighters[0].superMeter).toBe(50);

    // Refill meter to 100 and confirm exSpecial1 -> super cancel on hit
    exChain.fighters[0].superMeter = MAX_SUPER_METER;
    for (let i = 0; i < 25; i++) {
      stepGame(exChain, [makeInput(), makeInput()]);
      if (exChain.fighters[0].moveConnected) break;
    }
    expect(exChain.fighters[0].moveConnected).toBe(true);
    stepGame(exChain, [makeInput({ super: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      if (exChain.fighters[0].currentMove === 'super') break;
      stepGame(exChain, [makeInput(), makeInput()]);
    }
    expect(exChain.fighters[0].currentMove).toBe('super');
  });

  it('launches airborne with crouchHeavy (↓ + H), juggles into Special and Super, tracks juggleCount, and resets on touchdown', () => {
    // 1. crouchHeavy (↓ + H) -> Special 2 (Rising Dragon) juggle
    const specialJuggle = createGameState('kael', 'yumi', { skipIntro: true });
    specialJuggle.fighters[0].x = 400;
    specialJuggle.fighters[1].x = 472;

    stepGame(specialJuggle, [makeInput({ down: true, heavy: true }), makeInput()]);
    expect(specialJuggle.fighters[0].currentMove).toBe('crouchHeavy');

    // Wait for crouchHeavy to launch Yumi airborne
    for (let i = 0; i < 12; i++) {
      stepGame(specialJuggle, [makeInput(), makeInput()]);
      if (specialJuggle.fighters[0].moveConnected) break;
    }
    expect(specialJuggle.fighters[0].moveConnected).toBe(true);
    expect(specialJuggle.fighters[1].grounded).toBe(false);
    expect(specialJuggle.fighters[1].vy).toBeLessThan(-10);
    expect(specialJuggle.fighters[1].state).toBe('hitstun');
    expect(specialJuggle.fighters[1].lastHitDir).toBe(1);

    // Cancel crouchHeavy into Rising Dragon (special2) to juggle airborne opponent
    stepGame(specialJuggle, [makeInput({ special2: true }), makeInput()]);
    let peakJuggle = 0;
    let peakCombo = 0;
    for (let i = 0; i < 80; i++) {
      stepGame(specialJuggle, [makeInput(), makeInput()]);
      peakJuggle = Math.max(peakJuggle, specialJuggle.fighters[1].juggleCount);
      peakCombo = Math.max(peakCombo, specialJuggle.fighters[0].comboCount);
    }
    expect(peakJuggle).toBeGreaterThanOrEqual(1);
    expect(peakCombo).toBeGreaterThanOrEqual(2);
    // After landing, juggleCount resets cleanly to 0
    expect(specialJuggle.fighters[1].grounded).toBe(true);
    expect(specialJuggle.fighters[1].juggleCount).toBe(0);

    // 2. crouchHeavy (↓ + H) -> Super juggle
    const superJuggle = createGameState('kael', 'yumi', { skipIntro: true });
    superJuggle.fighters[0].x = 400;
    superJuggle.fighters[1].x = 470;
    superJuggle.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(superJuggle, [makeInput({ down: true, heavy: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      stepGame(superJuggle, [makeInput(), makeInput()]);
      if (superJuggle.fighters[0].moveConnected) break;
    }
    expect(superJuggle.fighters[1].grounded).toBe(false);

    // Cancel directly into Super during hitstop
    stepGame(superJuggle, [makeInput({ super: true }), makeInput()]);
    let superPeakJuggle = 0;
    let superPeakCombo = 0;
    for (let i = 0; i < 150; i++) {
      stepGame(superJuggle, [makeInput(), makeInput()]);
      superPeakJuggle = Math.max(superPeakJuggle, superJuggle.fighters[1].juggleCount);
      superPeakCombo = Math.max(superPeakCombo, superJuggle.fighters[0].comboCount);
    }
    expect(superPeakJuggle).toBeGreaterThanOrEqual(2);
    expect(superPeakCombo).toBeGreaterThanOrEqual(4);
    expect(superJuggle.fighters[1].grounded).toBe(true);
    expect(superJuggle.fighters[1].juggleCount).toBe(0);

    // 3. Round reset re-initializes lightChainCount, moveStartFrame, juggleCount, lastHitDir
    resetRound(superJuggle, { skipIntro: true });
    for (const f of superJuggle.fighters) {
      expect(f.lightChainCount).toBe(0);
      expect(f.moveStartFrame).toBe(0);
      expect(f.juggleCount).toBe(0);
      expect(f.lastHitDir).toBe(1);
    }
  });

  it('buffers inputs cleanly across an 8-frame window (surviving full 7f heavy hitstop) and expires after 8 frames', () => {
    // 1. Input pressed on impact / 1st frame of 7f heavy hitstop fires cleanly right after hitstop!
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 475;

    stepGame(state, [makeInput({ heavy: true }), makeInput()]);
    for (let i = 0; i < 12; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.hitstopFrames > 0) break;
    }
    expect(state.hitstopFrames).toBe(HITSTOP_BY_STRENGTH.heavy); // 7f

    // Press special2 on the VERY FIRST frame of 7f hitstop (7 frames before hitstop ends -> within 8f buffer!)
    stepGame(state, [makeInput({ special2: true }), makeInput()]);
    // Release and step through the remaining 6 hitstop frames + 1 execution frame
    runFrames(state, 7);
    expect(state.fighters[0].currentMove).toBe('special2');

    // 2. Input buffered 10 frames before recovery ends (> 8f window) expires and does NOT fire!
    const expireState = createGameState('kael', 'yumi', { skipIntro: true });
    expireState.fighters[0].x = 200;
    expireState.fighters[1].x = 700; // Out of range so heavy whiffs (7+4+10 = 21 total frames)
    stepGame(expireState, [makeInput({ heavy: true }), makeInput()]);
    runFrames(expireState, 8);
    // Press light at moveFrame 8 (13 frames before recovery finishes -> expires after 8f)
    stepGame(expireState, [makeInput({ light: true }), makeInput()]);
    runFrames(expireState, 16);
    expect(expireState.fighters[0].currentMove).toBeNull();
    expect(expireState.fighters[0].state).toBe('idle');
  });
});

describe('Hitbox Alignment: hurtboxes cover full visible sprite', () => {
  const topOf = (b: { offsetY: number; height: number }) => -(b.offsetY - b.height / 2);
  const bottomOf = (b: { offsetY: number; height: number }) => -(b.offsetY + b.height / 2);

  it('standing hurtbox top matches each fighter sprite height', () => {
    for (const def of FIGHTER_LIST) {
      const top = topOf(def.hurtboxStand);
      if (def.id === 'kage') {
        // Kage fights from a low ninja stance (~174 world units tall).
        expect(top).toBeGreaterThanOrEqual(170);
        expect(top).toBeLessThanOrEqual(190);
      } else if (def.id === 'raja') {
        expect(top).toBeGreaterThanOrEqual(265);
      } else {
        expect(top).toBeGreaterThanOrEqual(200);
      }
      expect(bottomOf(def.hurtboxStand)).toBeLessThanOrEqual(0);
    }
  });

  it('crouch hurtbox is shorter than standing hurtbox for every fighter', () => {
    for (const def of FIGHTER_LIST) {
      expect(def.hurtboxCrouch.height).toBeLessThan(def.hurtboxStand.height);
    }
  });

  it("every fighter's standing normals overlap Kage's and Raja's standing hurtboxes", () => {
    const meleeIds = ['light', 'heavy', 'kick'] as const;
    const targets = FIGHTER_LIST.filter((d) => d.id === 'kage' || d.id === 'raja');
    expect(targets.length).toBe(2);
    for (const def of FIGHTER_LIST) {
      for (const moveId of meleeIds) {
        const move = def.moves[moveId];
        expect(move.hitWindows.length).toBeGreaterThan(0);
        for (const win of move.hitWindows) {
          for (const target of targets) {
            const attacker = { x: 400, y: GROUND_Y, facing: 1 as const };
            const defender = { x: 470, y: GROUND_Y, facing: -1 as const };
            const hitRect = localBoxToRect(attacker as never, win.hitbox);
            const hurtRect = localBoxToRect(defender as never, target.hurtboxStand);
            expect(rectsOverlap(hitRect, hurtRect)).toBe(true);
          }
        }
      }
    }
  });

  it("every fighter's sweep and crouching low attacks still reach Kage's low stance", () => {
    const lowIds = ['sweep', 'crouchLight'] as const;
    const kage = FIGHTER_LIST.find((d) => d.id === 'kage')!;
    for (const def of FIGHTER_LIST) {
      for (const moveId of lowIds) {
        const move = def.moves[moveId];
        if (!move) continue;
        for (const win of move.hitWindows) {
          const attacker = { x: 400, y: GROUND_Y, facing: 1 as const };
          const defender = { x: 470, y: GROUND_Y, facing: -1 as const };
          const hitRect = localBoxToRect(attacker as never, win.hitbox);
          const hurtRect = localBoxToRect(defender as never, kage.hurtboxStand);
          expect(rectsOverlap(hitRect, hurtRect)).toBe(true);
        }
      }
    }
  });
});

describe('Deliverables 1 & 2: Expanded Ground/Air Combos, Command Normals, Air Rave & Special Cancels', () => {
  function waitForMoveHit(state: GameState, expectedMove: string, maxFrames = 32): boolean {
    for (let i = 0; i < maxFrames; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[0].currentMove === expectedMove && state.fighters[0].moveHitLanded) {
        return true;
      }
    }
    return false;
  }

  function cancelIntoMove(
    state: GameState,
    cancelInput: Partial<InputState>,
    expectedMove: string,
    maxFrames = 14,
  ): boolean {
    const prevStart = state.fighters[0].moveStartFrame;
    stepGame(state, [makeInput(cancelInput), makeInput()]);
    for (let i = 0; i < maxFrames; i++) {
      if (
        state.fighters[0].currentMove === expectedMove &&
        state.fighters[0].moveStartFrame > prevStart
      ) {
        return true;
      }
      stepGame(state, [makeInput(), makeInput()]);
      if (
        state.fighters[0].currentMove === expectedMove &&
        state.fighters[0].moveStartFrame > prevStart
      ) {
        return true;
      }
    }
    return false;
  }

  it('executes X -> X -> X light 3-hit rapid string (light -> light2 -> light3) with distinct frame data and caps at 3 hits across all 10 fighters', () => {
    for (const def of FIGHTER_LIST) {
      // Distinct frame data, hitstop, damage, and pushback across the 3-hit string
      expect(def.moves.light2.damage).toBeGreaterThan(def.moves.light.damage);
      expect(def.moves.light3.damage).toBeGreaterThan(def.moves.light2.damage);
      expect(def.moves.light2.hitstop).toBeGreaterThan(def.moves.light.hitstop);
      expect(def.moves.light3.hitstop).toBeGreaterThan(def.moves.light2.hitstop);
      expect(def.moves.light3.knockbackX).toBeGreaterThan(def.moves.light2.knockbackX);

      const state = createGameState(def.id, 'kael', { skipIntro: true });
      state.fighters[0].x = 360;
      state.fighters[1].x = 430;

      stepGame(state, [makeInput({ light: true }), makeInput()]);
      expect(state.fighters[0].currentMove).toBe('light');
      expect(waitForMoveHit(state, 'light'), `${def.id} X1 hit`).toBe(true);

      expect(cancelIntoMove(state, { light: true }, 'light2'), `${def.id} X->X`).toBe(true);
      expect(state.fighters[0].lightChainCount).toBe(2);
      expect(waitForMoveHit(state, 'light2'), `${def.id} X2 hit`).toBe(true);

      expect(cancelIntoMove(state, { light: true }, 'light3'), `${def.id} X->X->X`).toBe(true);
      expect(state.fighters[0].lightChainCount).toBe(3);
      expect(waitForMoveHit(state, 'light3'), `${def.id} X3 hit`).toBe(true);
      expect(state.fighters[0].comboCount).toBe(3);

      // 4th X press does not loop infinitely into another light
      const thirdStart = state.fighters[0].moveStartFrame;
      stepGame(state, [makeInput({ light: true }), makeInput()]);
      runFrames(state, 8);
      expect(state.fighters[0].moveStartFrame).toBe(thirdStart);
    }
  });

  it('executes A -> A -> Y kick target string (kick -> kick2 -> kickFinisher) across all 10 fighters', () => {
    for (const def of FIGHTER_LIST) {
      const state = createGameState(def.id, 'yumi', { skipIntro: true });
      state.fighters[0].x = 360;
      state.fighters[1].x = 432;

      stepGame(state, [makeInput({ kick: true }), makeInput()]);
      expect(state.fighters[0].currentMove).toBe('kick');
      expect(waitForMoveHit(state, 'kick'), `${def.id} A1 hit`).toBe(true);

      expect(cancelIntoMove(state, { kick: true }, 'kick2'), `${def.id} A->A`).toBe(true);
      expect(waitForMoveHit(state, 'kick2'), `${def.id} A2 hit`).toBe(true);

      expect(cancelIntoMove(state, { heavy: true }, 'kickFinisher'), `${def.id} A->A->Y`).toBe(
        true,
      );
      expect(waitForMoveHit(state, 'kickFinisher'), `${def.id} A->A->Y hit`).toBe(true);
      expect(state.fighters[0].comboCount).toBe(3);
      expect(state.fighters[1].state).toBe('knockdown');
    }
  });

  it('executes X -> A -> Y classic gatling and Down+X -> Down+X -> A -> Down+Y low-into-launcher chain across all 10 fighters', () => {
    for (const def of FIGHTER_LIST) {
      // 1. Classic X -> A -> Y gatling
      const gatling = createGameState(def.id, 'kael', { skipIntro: true });
      gatling.fighters[0].x = 360;
      gatling.fighters[1].x = 432;

      stepGame(gatling, [makeInput({ light: true }), makeInput()]);
      expect(waitForMoveHit(gatling, 'light'), `${def.id} X hit`).toBe(true);
      expect(cancelIntoMove(gatling, { kick: true }, 'kick'), `${def.id} X->A`).toBe(true);
      expect(waitForMoveHit(gatling, 'kick'), `${def.id} A hit`).toBe(true);
      expect(cancelIntoMove(gatling, { heavy: true }, 'heavy'), `${def.id} A->Y`).toBe(true);
      expect(waitForMoveHit(gatling, 'heavy'), `${def.id} Y hit`).toBe(true);
      expect(gatling.fighters[0].comboCount).toBe(3);

      // 2. Low starter into launcher: Down+X -> Down+X -> A -> Down+Y
      const lowChain = createGameState(def.id, 'kael', { skipIntro: true });
      lowChain.fighters[0].x = 360;
      lowChain.fighters[1].x = 430;

      stepGame(lowChain, [makeInput({ down: true, light: true }), makeInput()]);
      expect(lowChain.fighters[0].currentMove).toBe('crouchLight');
      expect(def.moves.crouchLight.hitHeight).toBe('low');
      expect(waitForMoveHit(lowChain, 'crouchLight'), `${def.id} 2X #1 hit`).toBe(true);

      expect(
        cancelIntoMove(lowChain, { down: true, light: true }, 'crouchLight'),
        `${def.id} 2X->2X`,
      ).toBe(true);
      expect(lowChain.fighters[0].crouchLightChainCount).toBe(2);
      expect(waitForMoveHit(lowChain, 'crouchLight'), `${def.id} 2X #2 hit`).toBe(true);

      expect(cancelIntoMove(lowChain, { kick: true }, 'kick'), `${def.id} 2X->A`).toBe(true);
      expect(waitForMoveHit(lowChain, 'kick'), `${def.id} A hit`).toBe(true);

      expect(
        cancelIntoMove(lowChain, { down: true, heavy: true }, 'crouchHeavy'),
        `${def.id} A->2Y`,
      ).toBe(true);
      expect(waitForMoveHit(lowChain, 'crouchHeavy'), `${def.id} 2Y launcher hit`).toBe(true);
      expect(lowChain.fighters[0].comboCount).toBe(4);
      expect(lowChain.fighters[1].grounded).toBe(false);
    }
  });

  it('executes directional command normals: Forward+X overhead breaks crouch block, Forward+A lunges, Forward+Y triggers wall bounce, Down+A sweeps, Down+Y launches', () => {
    // 1. Forward + X: Overhead breaks crouch block, blocked by stand block
    const ovhBreak = createGameState('kael', 'yumi', { skipIntro: true });
    ovhBreak.fighters[0].x = 400;
    ovhBreak.fighters[1].x = 480;
    stepGame(ovhBreak, [
      makeInput({ right: true, light: true }),
      makeInput({ right: true, down: true }), // P2 crouch-blocking
    ]);
    expect(ovhBreak.fighters[0].currentMove).toBe('forwardLight');
    expect(KAEL_DEF.moves.forwardLight.hitHeight).toBe('overhead');
    runFrames(ovhBreak, 20, {}, { right: true, down: true });
    expect(ovhBreak.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.forwardLight.damage);

    const ovhBlocked = createGameState('kael', 'yumi', { skipIntro: true });
    ovhBlocked.fighters[0].x = 400;
    ovhBlocked.fighters[1].x = 480;
    stepGame(ovhBlocked, [
      makeInput({ right: true, light: true }),
      makeInput({ right: true }), // P2 stand-blocking
    ]);
    runFrames(ovhBlocked, 20, {}, { right: true });
    expect(ovhBlocked.fighters[1].health).toBe(MAX_HEALTH);

    // 2. Forward + A: Lunging step kick advances forward and hits cleanly
    const fwdKick = createGameState('raja', 'kael', { skipIntro: true });
    fwdKick.fighters[0].x = 380;
    fwdKick.fighters[1].x = 490;
    const startX = fwdKick.fighters[0].x;
    stepGame(fwdKick, [makeInput({ right: true, kick: true }), makeInput()]);
    expect(fwdKick.fighters[0].currentMove).toBe('forwardKick');
    runFrames(fwdKick, 18);
    expect(fwdKick.fighters[0].x).toBeGreaterThan(startX + 18);
    expect(fwdKick.fighters[1].health).toBe(MAX_HEALTH - RAJA_DEF.moves.forwardKick.damage);

    // 3. Forward + Y: Heavy smash launches horizontally toward corner and triggers wall bounce!
    const wallSmash = createGameState('kael', 'yumi', { skipIntro: true });
    wallSmash.fighters[0].x = STAGE_RIGHT_BOUND - 240;
    wallSmash.fighters[1].x = STAGE_RIGHT_BOUND - 155; // Outside instant 110px corner zone -> flies into wall!
    stepGame(wallSmash, [makeInput({ right: true, heavy: true }), makeInput()]);
    expect(wallSmash.fighters[0].currentMove).toBe('forwardHeavy');
    let sawWallBounce = false;
    let sawWallVfx = false;
    for (let i = 0; i < 40; i++) {
      stepGame(wallSmash, [makeInput(), makeInput()]);
      if (wallSmash.fighters[1].state === 'wallBounce') sawWallBounce = true;
      if (wallSmash.vfxEvents.some((e) => e.type === 'wallBounce')) sawWallVfx = true;
    }
    expect(sawWallBounce).toBe(true);
    expect(sawWallVfx).toBe(true);
    expect(wallSmash.callouts.some((c) => c.text === 'WALL BOUNCE!')).toBe(true);

    // 4. Down + A: Low sweep causes hard knockdown
    const sweepState = createGameState('yumi', 'kael', { skipIntro: true });
    sweepState.fighters[0].x = 400;
    sweepState.fighters[1].x = 480;
    stepGame(sweepState, [makeInput({ down: true, kick: true }), makeInput()]);
    expect(sweepState.fighters[0].currentMove).toBe('sweep');
    expect(waitForMoveHit(sweepState, 'sweep')).toBe(true);
    expect(sweepState.fighters[1].state).toBe('knockdown');

    // 5. Down + Y: Anti-air / air-pop launcher is jumpCancelable and pops opponent high
    const launchState = createGameState('kurogane', 'kael', { skipIntro: true });
    launchState.fighters[0].x = 400;
    launchState.fighters[1].x = 485;
    stepGame(launchState, [makeInput({ down: true, heavy: true }), makeInput()]);
    expect(launchState.fighters[0].currentMove).toBe('crouchHeavy');
    expect(KUROGANE_DEF.moves.crouchHeavy.jumpCancelable).toBe(true);
    expect(waitForMoveHit(launchState, 'crouchHeavy')).toBe(true);
    expect(launchState.fighters[1].grounded).toBe(false);
    expect(launchState.fighters[1].vy).toBeLessThan(-10);
  });

  it('executes Jump-Cancel Air Rave (Down+Y -> Up -> j.X -> j.A -> j.Y -> Air B / Air RB) reliably across all 10 fighters', () => {
    for (const def of FIGHTER_LIST) {
      const airFinisherBtn: 'special1' | 'special2' =
        def.id === 'gaius' || def.id === 'raja' ? 'special2' : 'special1';
      const expectedAirSpecial =
        airFinisherBtn === 'special2' ? 'airSpecial2' : 'airSpecial1';

      const state = createGameState(def.id, 'kael', { skipIntro: true });
      state.fighters[0].x = 380;
      state.fighters[1].x = 455;

      // 1. Land Down + Y launcher
      stepGame(state, [makeInput({ down: true, heavy: true }), makeInput()]);
      expect(waitForMoveHit(state, 'crouchHeavy'), `${def.id} 2Y hit`).toBe(true);

      // 2. Press Up during hitstop to Jump-Cancel into air chase!
      stepGame(state, [makeInput({ up: true }), makeInput()]);
      let sawJumpCancelVfx = false;
      for (let i = 0; i < 12; i++) {
        stepGame(state, [makeInput(), makeInput()]);
        if (state.vfxEvents.some((e) => e.type === 'jumpCancel')) sawJumpCancelVfx = true;
        if (!state.fighters[0].grounded && state.fighters[0].state === 'jump') break;
      }
      expect(sawJumpCancelVfx, `${def.id} jumpCancel VFX`).toBe(true);
      expect(state.fighters[0].grounded, `${def.id} airborne after jump cancel`).toBe(false);

      // Rise briefly toward launched opponent, then chain j.X -> j.A -> j.Y -> Air Special!
      runFrames(state, 4);
      stepGame(state, [makeInput({ light: true }), makeInput()]);
      expect(state.fighters[0].currentMove, `${def.id} j.X`).toBe('airLight');
      expect(waitForMoveHit(state, 'airLight'), `${def.id} j.X hit`).toBe(true);

      expect(cancelIntoMove(state, { kick: true }, 'airKick'), `${def.id} j.X->j.A`).toBe(true);
      expect(waitForMoveHit(state, 'airKick'), `${def.id} j.A hit`).toBe(true);

      expect(cancelIntoMove(state, { heavy: true }, 'airHeavy'), `${def.id} j.A->j.Y`).toBe(true);
      expect(waitForMoveHit(state, 'airHeavy'), `${def.id} j.Y hit`).toBe(true);

      expect(
        cancelIntoMove(state, { [airFinisherBtn]: true }, expectedAirSpecial),
        `${def.id} j.Y->${expectedAirSpecial}`,
      ).toBe(true);
      expect(
        waitForMoveHit(state, expectedAirSpecial, 28),
        `${def.id} ${expectedAirSpecial} hit`,
      ).toBe(true);

      expect(state.fighters[0].comboCount, `${def.id} full 5-hit Air Rave`).toBeGreaterThanOrEqual(
        5,
      );
    }
  });

  it('supports Special-to-Special Rekka cancels (B -> RB and RB -> B) while preventing infinite loops', () => {
    // 1. B -> RB (Kael special1 Ember Wave hit -> special2 Rising Dragon)
    const bToRb = createGameState('kael', 'yumi', { skipIntro: true });
    bToRb.fighters[0].x = 380;
    bToRb.fighters[1].x = 460;
    stepGame(bToRb, [makeInput({ special1: true }), makeInput()]);
    expect(waitForMoveHit(bToRb, 'special1', 24)).toBe(true);
    expect(cancelIntoMove(bToRb, { special2: true }, 'special2')).toBe(true);
    expect(bToRb.fighters[0].specialCancelsUsed).toBe(1);
    expect(waitForMoveHit(bToRb, 'special2', 20)).toBe(true);
    expect(bToRb.fighters[0].comboCount).toBeGreaterThanOrEqual(2);

    // 2. RB -> B (Raja special2 Cyclone Elbow hit -> special1 Tiger Knee Crush)
    const rbToB = createGameState('raja', 'kael', { skipIntro: true });
    rbToB.fighters[0].x = 380;
    rbToB.fighters[1].x = 460;
    stepGame(rbToB, [makeInput({ special2: true }), makeInput()]);
    expect(waitForMoveHit(rbToB, 'special2', 20)).toBe(true);
    expect(cancelIntoMove(rbToB, { special1: true }, 'special1')).toBe(true);
    expect(rbToB.fighters[0].specialCancelsUsed).toBe(1);
    expect(waitForMoveHit(rbToB, 'special1', 24)).toBe(true);
    expect(rbToB.fighters[0].comboCount).toBeGreaterThanOrEqual(2);

    // 3. Cannot loop back into an already-used special (RB -> B -> RB blocked cleanly!)
    const beforeLoopStart = rbToB.fighters[0].moveStartFrame;
    stepGame(rbToB, [makeInput({ special2: true }), makeInput()]);
    runFrames(rbToB, 10);
    expect(rbToB.fighters[0].currentMove).not.toBe('special2');
    expect(rbToB.fighters[0].moveStartFrame).toBe(beforeLoopStart);
  });

  it('executes Directional Special variants (Forward+B, Down-Forward+B) and Air Specials (Air B, Air RB) across all 10 fighters', () => {
    for (const def of FIGHTER_LIST) {
      // Forward + B (specialFwd)
      const fwdSp = createGameState(def.id, 'kael', { skipIntro: true });
      fwdSp.fighters[0].x = 350;
      fwdSp.fighters[1].x = 455;
      stepGame(fwdSp, [makeInput({ right: true, special1: true }), makeInput()]);
      expect(fwdSp.fighters[0].currentMove, `${def.id} Fwd+B`).toBe('specialFwd');
      expect(waitForMoveHit(fwdSp, 'specialFwd', 25), `${def.id} Fwd+B hit`).toBe(true);

      // Down-Forward + B (specialDown; plain Down + B is now Special 2)
      const downSp = createGameState(def.id, 'kael', { skipIntro: true });
      downSp.fighters[0].x = 380;
      downSp.fighters[1].x = 455;
      stepGame(downSp, [makeInput({ down: true, right: true, special1: true }), makeInput()]);
      expect(downSp.fighters[0].currentMove, `${def.id} Down-Fwd+B`).toBe('specialDown');
      expect(waitForMoveHit(downSp, 'specialDown', 25), `${def.id} Down-Fwd+B hit`).toBe(true);

      // Air B (airSpecial1) & Air RB (airSpecial2)
      const airB = createGameState(def.id, 'kael', { skipIntro: true });
      airB.fighters[0].y = GROUND_Y - 90;
      airB.fighters[0].grounded = false;
      airB.fighters[0].state = 'jump';
      stepGame(airB, [makeInput({ special1: true }), makeInput()]);
      expect(airB.fighters[0].currentMove, `${def.id} Air B`).toBe('airSpecial1');

      const airRb = createGameState(def.id, 'kael', { skipIntro: true });
      airRb.fighters[0].y = GROUND_Y - 90;
      airRb.fighters[0].grounded = false;
      airRb.fighters[0].state = 'jump';
      stepGame(airRb, [makeInput({ special2: true }), makeInput()]);
      expect(airRb.fighters[0].currentMove, `${def.id} Air RB`).toBe('airSpecial2');
    }
  });

  it('cancels Special hit into armored EX Follow-up (LT, 25 meter) and cancels into Super (RT, 100 meter)', () => {
    // 1. Special (Forward+B) -> LT EX Follow-up spending 25 meter
    const exState = createGameState('yumi', 'kael', { skipIntro: true });
    exState.fighters[0].x = 360;
    exState.fighters[1].x = 455;
    exState.fighters[0].superMeter = 40;

    stepGame(exState, [makeInput({ right: true, special1: true }), makeInput()]);
    expect(waitForMoveHit(exState, 'specialFwd', 20)).toBe(true);
    const meterBeforeEx = exState.fighters[0].superMeter;

    expect(cancelIntoMove(exState, { exBtn: true }, 'exFollowup')).toBe(true);
    expect(exState.fighters[0].superMeter).toBe(meterBeforeEx - EX_FOLLOWUP_METER_COST);
    expect(exState.fighters[0].armorHitsRemaining).toBeGreaterThanOrEqual(1);
    expect(exState.callouts.some((c) => c.text === 'EX!')).toBe(true);
    expect(waitForMoveHit(exState, 'exFollowup', 20)).toBe(true);
    expect(exState.fighters[0].comboCount).toBe(2);

    // 2. EX Follow-up hit -> Super Cancel (RT, 100 meter)
    exState.fighters[0].superMeter = MAX_SUPER_METER;
    expect(cancelIntoMove(exState, { super: true }, 'super')).toBe(true);
    expect(exState.superFlashFrames).toBe(YUMI_DEF.moves.super.superFlashFrames);
    expect(exState.fighters[0].superMeter).toBe(0);
  });

  it('executes Burst Dash Cancel (25 meter) via Forward+LT and via double-tap Forward on hit of Heavy/Special to extend combos', () => {
    // 1. Method A: Heavy hit -> Forward + LT (25 meter) -> Burst Dash Cancel -> X combo extension!
    const chordState = createGameState('kael', 'yumi', { skipIntro: true });
    chordState.fighters[0].x = 360;
    chordState.fighters[1].x = 435;
    chordState.fighters[0].superMeter = 40;

    stepGame(chordState, [makeInput({ heavy: true }), makeInput()]);
    expect(waitForMoveHit(chordState, 'heavy', 18)).toBe(true);
    const meterBeforeBurst = chordState.fighters[0].superMeter;

    // Buffer Forward + LT during Heavy hitstop
    stepGame(chordState, [makeInput({ right: true, exBtn: true }), makeInput()]);
    let sawBurstVfx = false;
    for (let i = 0; i < 12; i++) {
      stepGame(chordState, [makeInput(), makeInput()]);
      if (chordState.vfxEvents.some((e) => e.type === 'burstDash')) sawBurstVfx = true;
      if (chordState.fighters[0].state === 'dashForward' && chordState.fighters[0].isBurstDash) {
        break;
      }
    }

    expect(chordState.fighters[0].state).toBe('dashForward');
    expect(chordState.fighters[0].isBurstDash).toBe(true);
    expect(chordState.fighters[0].superMeter).toBe(meterBeforeBurst - BURST_DASH_METER_COST);
    expect(sawBurstVfx).toBe(true);
    expect(chordState.callouts.some((c) => c.text === 'BURST DASH!')).toBe(true);

    // Extend combo directly out of Burst Dash with Light Jab!
    runFrames(chordState, 2);
    stepGame(chordState, [makeInput({ light: true }), makeInput()]);
    expect(chordState.fighters[0].currentMove).toBe('light');
    expect(waitForMoveHit(chordState, 'light', 12)).toBe(true);
    expect(chordState.fighters[0].comboCount).toBe(2);

    // 2. Method B: Special hit -> double-tap Forward (2x->, 25 meter) -> Burst Dash Cancel!
    const tapState = createGameState('raja', 'kael', { skipIntro: true });
    tapState.fighters[0].x = 360;
    tapState.fighters[1].x = 455;
    tapState.fighters[0].superMeter = 50;

    stepGame(tapState, [makeInput({ right: true, special1: true }), makeInput()]);
    expect(waitForMoveHit(tapState, 'specialFwd', 20)).toBe(true);
    const meterBeforeTapBurst = tapState.fighters[0].superMeter;

    // Wait out hitstop or tap during hitstop: right -> neutral -> right
    stepGame(tapState, [makeInput({ right: true }), makeInput()]);
    stepGame(tapState, [makeInput(), makeInput()]);
    stepGame(tapState, [makeInput({ right: true }), makeInput()]);
    let sawTapBurst = false;
    for (let i = 0; i < 12; i++) {
      if (tapState.fighters[0].state === 'dashForward' && tapState.fighters[0].isBurstDash) {
        sawTapBurst = true;
        break;
      }
      stepGame(tapState, [makeInput(), makeInput()]);
      if (tapState.fighters[0].state === 'dashForward' && tapState.fighters[0].isBurstDash) {
        sawTapBurst = true;
        break;
      }
    }
    expect(sawTapBurst).toBe(true);
    expect(tapState.fighters[0].superMeter).toBe(meterBeforeTapBurst - BURST_DASH_METER_COST);
  });
});

describe('Clean 4-button touch shortcuts (X+A Throw, Back/Down+B SP2, Y+B EX Follow-up)', () => {
  function closeState(p1 = 'kael' as const): GameState {
    const state = createGameState(p1, 'yumi', { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 470;
    return state;
  }

  function waitForHit(state: GameState, move: string, maxFrames = 30): boolean {
    for (let i = 0; i < maxFrames; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      if (state.fighters[0].currentMove === move && state.fighters[0].moveHitLanded) return true;
    }
    return false;
  }

  it('X + A pressed on the same frame triggers Throw (touch two-finger chord)', () => {
    const state = closeState();
    stepGame(state, [makeInput({ light: true, kick: true }), makeInput()]);
    expect(state.fighters[0].state).toBe('throwAttempt');
    expect(state.fighters[0].currentMove).toBe('throw');
    runFrames(state, 45);
    expect(state.fighters[1].health).toBe(MAX_HEALTH - KAEL_DEF.moves.throw.damage);
  });

  it('X then A within the leniency window converts the Light into Throw (startup or blocked)', () => {
    // Opponent idle (jab still in startup) and opponent crouch-blocking (jab gets blocked first).
    for (const p2Hold of [{}, { right: true, down: true }] as Array<Partial<InputState>>) {
      for (const gap of [1, 2, 3, 5, 6]) {
        if (!('right' in p2Hold) && gap > 2) continue; // vs idle, a 4f jab would hit first
        const state = closeState();
        // Tap X and release it (separate finger taps), then tap A `gap` frames after X.
        stepGame(state, [makeInput({ light: true }), makeInput(p2Hold)]);
        expect(state.fighters[0].currentMove).toBe('light');
        for (let i = 1; i < gap; i++) stepGame(state, [makeInput(), makeInput(p2Hold)]);
        stepGame(state, [makeInput({ kick: true }), makeInput(p2Hold)]);
        let threw = false;
        for (let i = 0; i < 6 && !threw; i++) {
          if (state.fighters[0].currentMove === 'throw') threw = true;
          else stepGame(state, [makeInput(), makeInput(p2Hold)]);
        }
        const label = `gap ${gap} ${JSON.stringify(p2Hold)}`;
        expect(threw, label).toBe(true);
        runFrames(state, 40, {}, p2Hold);
        expect(state.fighters[1].health, label).toBeLessThanOrEqual(
          MAX_HEALTH - KAEL_DEF.moves.throw.damage,
        );
      }
    }

    // A first then X (reverse order) also throws, and holding X while A arrives late throws.
    const reverse = closeState();
    stepGame(reverse, [makeInput({ kick: true }), makeInput()]);
    stepGame(reverse, [makeInput({ light: true }), makeInput()]);
    expect(reverse.fighters[0].state).toBe('throwAttempt');

    const held = closeState();
    stepGame(held, [makeInput({ light: true }), makeInput()]);
    stepGame(held, [makeInput({ light: true }), makeInput()]);
    stepGame(held, [makeInput({ light: true, kick: true }), makeInput()]);
    expect(held.fighters[0].state).toBe('throwAttempt');
  });

  it('X then A outside the window, or after X connects, does not throw (X > A string kept)', () => {
    const late = createGameState('kael', 'yumi', { skipIntro: true });
    late.fighters[0].x = 200;
    late.fighters[1].x = 700;
    stepGame(late, [makeInput({ light: true }), makeInput()]);
    runFrames(late, 7);
    stepGame(late, [makeInput({ kick: true }), makeInput()]);
    expect(late.fighters[0].state).not.toBe('throwAttempt');
    expect(late.vfxEvents.some((e) => e.type === 'throwTech')).toBe(false);

    // On hit, X > A target string still chains into Kick rather than being eaten by Throw.
    const combo = createGameState('kael', 'yumi', { skipIntro: true });
    combo.fighters[0].x = 380;
    combo.fighters[1].x = 450;
    stepGame(combo, [makeInput({ light: true }), makeInput()]);
    expect(waitForHit(combo, 'light', 10)).toBe(true);
    stepGame(combo, [makeInput({ kick: true }), makeInput()]);
    let sawKick = false;
    for (let i = 0; i < 12 && !sawKick; i++) {
      if (combo.fighters[0].currentMove === 'kick') sawKick = true;
      else stepGame(combo, [makeInput(), makeInput()]);
    }
    expect(sawKick).toBe(true);
    expect(combo.fighters[0].state).not.toBe('throwAttempt');
  });

  it('LB throw button still throws', () => {
    const state = closeState();
    stepGame(state, [makeInput({ throwBtn: true }), makeInput()]);
    expect(state.fighters[0].state).toBe('throwAttempt');
  });

  it('Back + B and Down + B give Special 2 for P1 (facing right) and P2 (facing left)', () => {
    const cases: Array<[string, Partial<InputState>]> = [
      ['Back+B', { left: true, special1: true }],
      ['Down+B', { down: true, special1: true }],
      ['Down-Back+B', { down: true, left: true, special1: true }],
      ['Up+B', { up: true, special1: true }],
    ];
    for (const [label, p1Input] of cases) {
      const state = createGameState('kael', 'yumi', { skipIntro: true });
      expect(state.fighters[0].facing).toBe(1);
      stepGame(state, [makeInput(p1Input), makeInput()]);
      expect(state.fighters[0].currentMove, `P1 ${label}`).toBe('special2');
    }

    // P2 faces left, so Back = Right.
    const p2Back = createGameState('yumi', 'kael', { skipIntro: true, mode: 'local2p' });
    expect(p2Back.fighters[1].facing).toBe(-1);
    stepGame(p2Back, [makeInput(), makeInput({ right: true, special1: true })]);
    expect(p2Back.fighters[1].currentMove).toBe('special2');

    const p2Down = createGameState('yumi', 'kael', { skipIntro: true, mode: 'local2p' });
    stepGame(p2Down, [makeInput(), makeInput({ down: true, special1: true })]);
    expect(p2Down.fighters[1].currentMove).toBe('special2');

    // P2 Forward (= Left) + B is still the Forward special, neutral B still Special 1.
    const p2Fwd = createGameState('yumi', 'kael', { skipIntro: true, mode: 'local2p' });
    stepGame(p2Fwd, [makeInput(), makeInput({ left: true, special1: true })]);
    expect(p2Fwd.fighters[1].currentMove).toBe('specialFwd');

    const neutral = createGameState('kael', 'yumi', { skipIntro: true });
    stepGame(neutral, [makeInput({ special1: true }), makeInput()]);
    expect(neutral.fighters[0].currentMove).toBe('special1');
  });

  it('holding Back to block, then pressing B, gives Special 2', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 380;
    state.fighters[1].x = 460;
    // P2 jabs while P1 holds back and blocks it.
    stepGame(state, [makeInput({ left: true }), makeInput({ light: true })]);
    let blocked = false;
    for (let i = 0; i < 20; i++) {
      stepGame(state, [makeInput({ left: true }), makeInput()]);
      const inBlock = state.fighters[0].state.startsWith('block');
      if (inBlock) blocked = true;
      // Press B (still holding Back) on the last blockstun frames so it buffers out of block.
      if (blocked && state.fighters[0].blockstunFrames <= 2) break;
    }
    expect(blocked).toBe(true);
    stepGame(state, [makeInput({ left: true, special1: true }), makeInput()]);
    let sawSp2 = false;
    for (let i = 0; i < INPUT_BUFFER_FRAMES && !sawSp2; i++) {
      if (state.fighters[0].currentMove === 'special2') sawSp2 = true;
      else stepGame(state, [makeInput({ left: true }), makeInput()]);
    }
    expect(sawSp2).toBe(true);
  });

  it('pressing B again during a Special hit continues the Rekka chain', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.fighters[0].x = 380;
    state.fighters[1].x = 460;
    stepGame(state, [makeInput({ special1: true }), makeInput()]);
    expect(waitForHit(state, 'special1', 24)).toBe(true);
    const prevStart = state.fighters[0].moveStartFrame;
    stepGame(state, [makeInput({ special1: true }), makeInput()]);
    let chained = false;
    for (let i = 0; i < 14 && !chained; i++) {
      const f = state.fighters[0];
      if (f.moveStartFrame > prevStart && f.currentMove !== 'special1') chained = true;
      else stepGame(state, [makeInput(), makeInput()]);
    }
    expect(chained).toBe(true);
    expect(state.fighters[0].specialCancelsUsed).toBe(1);
  });

  it('Y + B on a Special hit with >= 25 meter triggers the EX Follow-up', () => {
    const state = createGameState('yumi', 'kael', { skipIntro: true });
    state.fighters[0].x = 360;
    state.fighters[1].x = 455;
    state.fighters[0].superMeter = 40;
    stepGame(state, [makeInput({ right: true, special1: true }), makeInput()]);
    expect(waitForHit(state, 'specialFwd', 20)).toBe(true);
    const meterBefore = state.fighters[0].superMeter;

    stepGame(state, [makeInput({ heavy: true, special1: true }), makeInput()]);
    let sawEx = false;
    for (let i = 0; i < 14 && !sawEx; i++) {
      if (state.fighters[0].currentMove === 'exFollowup') sawEx = true;
      else stepGame(state, [makeInput(), makeInput()]);
    }
    expect(sawEx).toBe(true);
    expect(state.fighters[0].superMeter).toBe(meterBefore - EX_FOLLOWUP_METER_COST);

    // Without enough meter, Y + B does not produce the EX Follow-up.
    const broke = createGameState('yumi', 'kael', { skipIntro: true });
    broke.fighters[0].x = 360;
    broke.fighters[1].x = 455;
    broke.fighters[0].superMeter = 0;
    stepGame(broke, [makeInput({ right: true, special1: true }), makeInput()]);
    expect(waitForHit(broke, 'specialFwd', 20)).toBe(true);
    broke.fighters[0].superMeter = EX_FOLLOWUP_METER_COST - 1;
    stepGame(broke, [makeInput({ heavy: true, special1: true }), makeInput()]);
    runFrames(broke, 12);
    expect(broke.fighters[0].currentMove).not.toBe('exFollowup');
  });

  it('Back/Down/Down-Back/Up + Y+B on ground triggers EX Special 2 with >= 50 meter and mirrors for P2', () => {
    const p1Cases: Array<[string, Partial<InputState>]> = [
      ['Back+Y+B', { left: true, heavy: true, special1: true }],
      ['Down+Y+B', { down: true, heavy: true, special1: true }],
      ['Down-Back+Y+B', { down: true, left: true, heavy: true, special1: true }],
      ['Up+Y+B', { up: true, heavy: true, special1: true }],
    ];
    for (const [label, p1Input] of p1Cases) {
      const state = createGameState('kael', 'yumi', { skipIntro: true });
      state.fighters[0].superMeter = EX_METER_COST + 15;
      stepGame(state, [makeInput(p1Input), makeInput()]);
      expect(state.fighters[0].currentMove, `P1 ${label}`).toBe('exSpecial2');
      expect(state.fighters[0].superMeter, `P1 ${label} meter`).toBe(15);
    }

    // P2 faces left, so Back = Right.
    const p2Cases: Array<[string, Partial<InputState>]> = [
      ['P2 Right+Y+B', { right: true, heavy: true, special1: true }],
      ['P2 Down+Y+B', { down: true, heavy: true, special1: true }],
      ['P2 Down-Right+Y+B', { down: true, right: true, heavy: true, special1: true }],
      ['P2 Up+Y+B', { up: true, heavy: true, special1: true }],
    ];
    for (const [label, p2Input] of p2Cases) {
      const state = createGameState('yumi', 'kael', { skipIntro: true, mode: 'local2p' });
      expect(state.fighters[1].facing).toBe(-1);
      state.fighters[1].superMeter = EX_METER_COST;
      stepGame(state, [makeInput(), makeInput(p2Input)]);
      expect(state.fighters[1].currentMove, label).toBe('exSpecial2');
      expect(state.fighters[1].superMeter, `${label} meter`).toBe(0);
    }
  });

  it('preserves existing EX Special 1, EX Follow-up, <50 meter fallback, and gamepad EX Special 2 chords', () => {
    // Neutral Y+B, Forward + Y+B, and Down-Forward + Y+B remain EX Special 1.
    const ex1Cases: Array<[string, Partial<InputState>]> = [
      ['Neutral Y+B', { heavy: true, special1: true }],
      ['Forward+Y+B', { right: true, heavy: true, special1: true }],
      ['Down-Forward+Y+B', { down: true, right: true, heavy: true, special1: true }],
    ];
    for (const [label, p1Input] of ex1Cases) {
      const state = createGameState('kael', 'yumi', { skipIntro: true });
      state.fighters[0].superMeter = EX_METER_COST;
      stepGame(state, [makeInput(p1Input), makeInput()]);
      expect(state.fighters[0].currentMove, label).toBe('exSpecial1');
      expect(state.fighters[0].superMeter, `${label} meter`).toBe(0);
    }

    // Back/Down + Y+B on a Special hit with >= 25 meter still prioritizes EX Follow-up.
    const followup = createGameState('yumi', 'kael', { skipIntro: true });
    followup.fighters[0].x = 360;
    followup.fighters[1].x = 455;
    followup.fighters[0].superMeter = EX_METER_COST;
    stepGame(followup, [makeInput({ right: true, special1: true }), makeInput()]);
    expect(waitForHit(followup, 'specialFwd', 20)).toBe(true);
    const meterBefore = followup.fighters[0].superMeter;
    stepGame(followup, [makeInput({ left: true, heavy: true, special1: true }), makeInput()]);
    let sawFollowup = false;
    for (let i = 0; i < 14 && !sawFollowup; i++) {
      if (followup.fighters[0].currentMove === 'exFollowup') sawFollowup = true;
      else stepGame(followup, [makeInput(), makeInput()]);
    }
    expect(sawFollowup).toBe(true);
    expect(followup.fighters[0].superMeter).toBe(meterBefore - EX_FOLLOWUP_METER_COST);

    // Back/Down + Y+B with < 50 meter falls back to regular special2 without spending meter.
    for (const dir of [{ left: true }, { down: true }] as Array<Partial<InputState>>) {
      const low = createGameState('kael', 'yumi', { skipIntro: true });
      low.fighters[0].superMeter = EX_METER_COST - 1;
      stepGame(low, [makeInput({ ...dir, heavy: true, special1: true }), makeInput()]);
      expect(low.fighters[0].currentMove).toBe('special2');
      expect(low.fighters[0].superMeter).toBeGreaterThanOrEqual(EX_METER_COST - 1);
    }

    // Gamepad/keyboard LT+RB and Y+RB still trigger EX Special 2.
    for (const [label, padInput] of [
      ['LT+RB', { exBtn: true, special2: true }],
      ['Y+RB', { heavy: true, special2: true }],
    ] as Array<[string, Partial<InputState>]>) {
      const state = createGameState('kael', 'yumi', { skipIntro: true });
      state.fighters[0].superMeter = EX_METER_COST;
      stepGame(state, [makeInput(padInput), makeInput()]);
      expect(state.fighters[0].currentMove, label).toBe('exSpecial2');
      expect(state.fighters[0].superMeter, `${label} meter`).toBe(0);
    }
  });

  it('airborne Down/Back/Up + Y+B triggers EX Special 2 for fighters whose exSpecial2 is not groundOnly (Kage)', () => {
    expect(KAGE_DEF.moves.exSpecial2.groundOnly).toBe(false);

    function makeAirborne(p1: 'kage' | 'yumi', p2: 'kage' | 'yumi', mode: 'cpu' | 'local2p' = 'cpu'): GameState {
      const state = createGameState(p1, p2, { skipIntro: true, mode });
      const idx = p1 === 'kage' ? 0 : 1;
      state.fighters[idx].grounded = false;
      state.fighters[idx].state = 'jump';
      state.fighters[idx].y = GROUND_Y - 110;
      state.fighters[idx].vy = -2;
      state.fighters[idx].superMeter = EX_METER_COST;
      return state;
    }

    const airEx2Cases: Array<[string, Partial<InputState>]> = [
      ['Air Down+Y+B', { down: true, heavy: true, special1: true }],
      ['Air Back+Y+B', { left: true, heavy: true, special1: true }],
      ['Air Up+Y+B', { up: true, heavy: true, special1: true }],
    ];
    for (const [label, p1Input] of airEx2Cases) {
      const state = makeAirborne('kage', 'yumi');
      stepGame(state, [makeInput(p1Input), makeInput()]);
      expect(state.fighters[0].currentMove, label).toBe('exSpecial2');
      expect(state.fighters[0].superMeter, `${label} meter`).toBe(0);
    }

    // P2 facing left: Right + Y+B airborne triggers EX Special 2.
    const p2Air = makeAirborne('yumi', 'kage', 'local2p');
    expect(p2Air.fighters[1].facing).toBe(-1);
    stepGame(p2Air, [makeInput(), makeInput({ right: true, heavy: true, special1: true })]);
    expect(p2Air.fighters[1].currentMove).toBe('exSpecial2');
    expect(p2Air.fighters[1].superMeter).toBe(0);

    // Neutral Y+B and Forward + Y+B airborne do not trigger EX Special 2.
    for (const [label, p1Input] of [
      ['Air Neutral Y+B', { heavy: true, special1: true }],
      ['Air Forward+Y+B', { right: true, heavy: true, special1: true }],
    ] as Array<[string, Partial<InputState>]>) {
      const state = makeAirborne('kage', 'yumi');
      stepGame(state, [makeInput(p1Input), makeInput()]);
      expect(state.fighters[0].currentMove, label).not.toBe('exSpecial2');
      expect(state.fighters[0].superMeter, `${label} meter`).toBeGreaterThanOrEqual(EX_METER_COST);
    }
  });

  it('airborne Down+B and Back+B trigger Air Special 2 across all 10 fighters while Neutral/Forward/Up+B remain Air Special 1', () => {
    const airSp2Inputs: Array<[string, Partial<InputState>]> = [
      ['Down+B', { down: true, special1: true }],
      ['Back+B', { left: true, special1: true }],
      ['Down-Back+B', { down: true, left: true, special1: true }],
      ['Down-Forward+B', { down: true, right: true, special1: true }],
    ];
    const airSp1Inputs: Array<[string, Partial<InputState>]> = [
      ['Neutral B', { special1: true }],
      ['Forward+B', { right: true, special1: true }],
      ['Up+B', { up: true, special1: true }],
    ];

    for (const def of FIGHTER_LIST) {
      for (const [label, p1Input] of airSp2Inputs) {
        const state = createGameState(def.id, 'kael', { skipIntro: true });
        state.fighters[0].grounded = false;
        state.fighters[0].state = 'jump';
        state.fighters[0].y = GROUND_Y - 100;
        state.fighters[0].vy = -2;
        stepGame(state, [makeInput(p1Input), makeInput()]);
        expect(state.fighters[0].currentMove, `${def.id} ${label}`).toBe('airSpecial2');
      }

      for (const [label, p1Input] of airSp1Inputs) {
        const state = createGameState(def.id, 'kael', { skipIntro: true });
        state.fighters[0].grounded = false;
        state.fighters[0].state = 'jump';
        state.fighters[0].y = GROUND_Y - 100;
        state.fighters[0].vy = -2;
        stepGame(state, [makeInput(p1Input), makeInput()]);
        expect(state.fighters[0].currentMove, `${def.id} ${label}`).toBe('airSpecial1');
      }
    }

    // P2 facing left: Right + B in the air triggers Air Special 2; Left + B triggers Air Special 1.
    const p2Sp2 = createGameState('kael', 'yumi', { skipIntro: true, mode: 'local2p' });
    p2Sp2.fighters[1].grounded = false;
    p2Sp2.fighters[1].state = 'jump';
    p2Sp2.fighters[1].y = GROUND_Y - 100;
    p2Sp2.fighters[1].vy = -2;
    stepGame(p2Sp2, [makeInput(), makeInput({ right: true, special1: true })]);
    expect(p2Sp2.fighters[1].currentMove).toBe('airSpecial2');

    const p2Sp1 = createGameState('kael', 'yumi', { skipIntro: true, mode: 'local2p' });
    p2Sp1.fighters[1].grounded = false;
    p2Sp1.fighters[1].state = 'jump';
    p2Sp1.fighters[1].y = GROUND_Y - 100;
    p2Sp1.fighters[1].vy = -2;
    stepGame(p2Sp1, [makeInput(), makeInput({ left: true, special1: true })]);
    expect(p2Sp1.fighters[1].currentMove).toBe('airSpecial1');

    // Gamepad/keyboard Air RB (special2) still triggers Air Special 2.
    const airRb = createGameState('kael', 'yumi', { skipIntro: true });
    airRb.fighters[0].grounded = false;
    airRb.fighters[0].state = 'jump';
    airRb.fighters[0].y = GROUND_Y - 100;
    airRb.fighters[0].vy = -2;
    stepGame(airRb, [makeInput({ special2: true }), makeInput()]);
    expect(airRb.fighters[0].currentMove).toBe('airSpecial2');
  });
});


describe('Winner standing victory state guarantees', () => {
  it('forces the winner cleanly out of knockdown/hitstun/airborne into standing victory on KO and match end', () => {
    const state = createGameState('nyx', 'kage', { skipIntro: true });
    state.roundWins = [1, 0]; // Next win ends the match
    const [winner, loser] = state.fighters;

    // Simulate a trade/lingering knockdown state on the winning fighter as loser hits 0 HP
    winner.health = 420;
    winner.state = 'knockdown';
    winner.knockdownFrames = 32;
    winner.hitstunFrames = 14;
    winner.y = GROUND_Y - 40;
    winner.vy = -5;
    winner.grounded = false;
    loser.health = 0;

    // Step through KO trigger + full koSlowMo into matchEnd
    runFrames(state, 105);

    expect(state.phase).toBe('matchEnd');
    expect(state.matchWinner).toBe(0);
    expect(winner.state).toBe('victory');
    expect(winner.grounded).toBe(true);
    expect(winner.y).toBe(GROUND_Y);
    expect(winner.vy).toBe(0);
    expect(winner.knockdownFrames).toBe(0);
    expect(winner.hitstunFrames).toBe(0);
    expect(winner.wallBounceFrames).toBe(0);
    expect(winner.thrownFrames).toBe(0);
    expect(state.projectiles).toHaveLength(0);
  });

  it('prevents an in-flight enemy projectile during koSlowMo from knocking down or killing the round winner', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    const [winner, loser] = state.fighters;
    winner.x = 340;
    loser.x = 460;
    winner.health = 60;
    loser.health = 0;

    // Step 1 frame to trigger koSlowMo with P1 as winner
    stepGame(state, [makeInput(), makeInput()]);
    expect(state.phase).toBe('koSlowMo');
    expect(state.roundWinner).toBe(0);

    // Inject an enemy knockdown projectile right on top of the winner during koSlowMo
    state.projectiles.push({
      id: 999,
      owner: 1,
      x: winner.x,
      y: winner.y - 60,
      vx: -8,
      vy: 0,
      facing: -1,
      width: 48,
      height: 48,
      damage: 120,
      chipDamage: 20,
      hitstun: 24,
      blockstun: 14,
      knockbackX: 8,
      knockbackY: -6,
      knockdown: true,
      hitHeight: 'mid',
      hitstop: 8,
      strength: 'special',
      meterGainOnHit: 0,
      meterGainOnBlock: 0,
      hitsRemaining: 1,
      hitInterval: 4,
      hitCooldown: 0,
      age: 0,
      lifetime: 60,
      color: '#00f5d4',
      active: true,
      visualType: 'arcWhip',
    });

    runFrames(state, 100);
    expect(state.phase).toBe('roundEnd');
    expect(winner.health).toBe(60);
    expect(winner.state).toBe('victory');
    expect(winner.grounded).toBe(true);
    expect(winner.y).toBe(GROUND_Y);
    expect(winner.knockdownFrames).toBe(0);
  });

  it('forces a knocked-down fighter who wins via Time Over into a clean standing victory state', () => {
    const state = createGameState('kage', 'gaius', { skipIntro: true });
    const [winner, loser] = state.fighters;
    winner.health = 650;
    loser.health = 300;
    winner.state = 'knockdown';
    winner.knockdownFrames = 28;
    winner.grounded = true;
    state.roundTimerFrames = 1;

    stepGame(state, [makeInput(), makeInput()]);

    expect(state.phase).toBe('roundEnd');
    expect(state.roundWinner).toBe(0);
    expect(winner.state).toBe('victory');
    expect(winner.grounded).toBe(true);
    expect(winner.y).toBe(GROUND_Y);
    expect(winner.knockdownFrames).toBe(0);
    expect(winner.hitstunFrames).toBe(0);
  });
});

describe('Wave 3 Fighters: VOLT, HANA, and REXX', () => {
  it('registers VOLT, HANA, and REXX with distinct archetypes, stats, throw/poke reach, and home stages', () => {
    expect(FIGHTERS.volt).toBe(VOLT_DEF);
    expect(FIGHTERS.hana).toBe(HANA_DEF);
    expect(FIGHTERS.rexx).toBe(REXX_DEF);

    expect(VOLT_DEF.title).toBe('STORM CIRCUIT');
    expect(VOLT_DEF.archetype).toBe('GRAPPLER');
    expect(VOLT_DEF.homeStageId).toBe('voltaic_turbine');
    expect(VOLT_DEF.maxHealth).toBe(1050);
    expect(VOLT_DEF.moves.throw.throwRange).toBeGreaterThan(KAEL_DEF.moves.throw.throwRange!);

    expect(HANA_DEF.title).toBe('FROST LOTUS');
    expect(HANA_DEF.archetype).toBe('POKE');
    expect(HANA_DEF.homeStageId).toBe('glacier_sanctum');
    expect(HANA_DEF.maxHealth).toBe(980);
    expect(HANA_DEF.moves.heavy.hitbox!.width).toBeGreaterThan(KAEL_DEF.moves.heavy.hitbox!.width);

    expect(REXX_DEF.title).toBe('SOLAR RONIN');
    expect(REXX_DEF.archetype).toBe('STRIKER');
    expect(REXX_DEF.homeStageId).toBe('kyoto_night_market');
    expect(REXX_DEF.maxHealth).toBe(1000);
    expect(REXX_DEF.walkForwardSpeed).toBeGreaterThan(KAEL_DEF.walkForwardSpeed);
  });

  it('executes projectile specials, EX specials, and supers for VOLT, HANA, and REXX', () => {
    const cases = [
      { id: 'volt', proj: 'voltaicOrb', exProj: 'exVoltaicOrb' },
      { id: 'hana', proj: 'iceLance', exProj: 'exIceLance' },
      { id: 'rexx', proj: 'solarWave', exProj: 'exSolarWave' },
    ] as const;

    for (const c of cases) {
      // Base special1 projectile hits opponent
      const spState = createGameState(c.id, 'kael', { skipIntro: true });
      spState.fighters[0].x = 260;
      spState.fighters[1].x = 540;
      stepGame(spState, [makeInput({ special1: true }), makeInput()]);
      runFrames(spState, 16);
      expect(spState.projectiles.some((p) => p.visualType === c.proj), c.id).toBe(true);
      runFrames(spState, 45);
      expect(spState.fighters[1].health, c.id).toBeLessThan(MAX_HEALTH);

      // EX special1 spends 50 meter and spawns EX projectile
      const exState = createGameState(c.id, 'kael', { skipIntro: true });
      exState.fighters[0].x = 260;
      exState.fighters[1].x = 540;
      exState.fighters[0].superMeter = EX_METER_COST;
      stepGame(exState, [makeInput({ special1: true, exBtn: true }), makeInput()]);
      runFrames(exState, 16);
      expect(exState.fighters[0].superMeter, c.id).toBe(0);
      expect(exState.projectiles.some((p) => p.visualType === c.exProj), c.id).toBe(true);

      // Super spends 100 meter and connects cleanly at close range
      const supState = createGameState(c.id, 'kael', { skipIntro: true });
      supState.fighters[0].x = 380;
      supState.fighters[1].x = 470;
      supState.fighters[0].superMeter = MAX_SUPER_METER;
      stepGame(supState, [makeInput({ super: true }), makeInput()]);
      expect(supState.fighters[0].superMeter, c.id).toBe(0);
      expect(supState.superFlashFrames, c.id).toBeGreaterThan(0);
      runFrames(supState, 130);
      expect(supState.fighters[1].health, c.id).toBeLessThan(MAX_HEALTH - 150);
    }
  });

  it('runs deterministic CPU matches featuring VOLT, HANA, and REXX within stage bounds', () => {
    const pairs: Array<['volt' | 'hana' | 'rexx', 'volt' | 'hana' | 'rexx']> = [
      ['volt', 'hana'],
      ['hana', 'rexx'],
      ['rexx', 'volt'],
    ];
    for (const [p1, p2] of pairs) {
      const state = createGameState(p1, p2, { skipIntro: true });
      const ai1 = createAiState('hard', 1337);
      const ai2 = createAiState('hard', 4242);
      for (let i = 0; i < 360; i++) {
        stepGame(state, [computeAiInput(state, 0, ai1), computeAiInput(state, 1, ai2)]);
        for (const f of state.fighters) {
          expect(Number.isFinite(f.x)).toBe(true);
          expect(f.x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
          expect(f.x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
        }
      }
      const totalDmg =
        state.fighters[0].maxHealth -
        state.fighters[0].health +
        (state.fighters[1].maxHealth - state.fighters[1].health);
      expect(totalDmg).toBeGreaterThan(0);
    }
  });
});

describe('10-Fighter Throw Choreography Timing, Tech Window & Beat Cues', () => {
  function connectGrab(attackerId: (typeof ROSTER_ORDER)[number], defenderId: (typeof ROSTER_ORDER)[number] = 'kael'): GameState {
    const state = createGameState(attackerId, defenderId, { skipIntro: true });
    state.fighters[0].x = 400;
    state.fighters[1].x = 468;
    state.firstAttackAwarded = true;

    stepGame(state, [makeInput({ throwBtn: true }), makeInput()]);
    expect(state.fighters[0].state).toBe('throwAttempt');

    const startup = FIGHTERS[attackerId].moves.throw.startup;
    runFrames(state, startup);

    expect(state.fighters[0].throwGrabConnected).toBe(true);
    expect(state.fighters[0].stateFrame).toBe(0);
    expect(state.fighters[1].state).toBe('thrown');
    expect(state.fighters[1].stateFrame).toBe(0);
    expect(state.fighters[1].throwTechWindowFrames).toBe(THROW_TECH_WINDOW_CANONICAL);
    expect(state.fighters[1].thrownFrames).toBe(getThrowChoreography(attackerId).duration);
    return state;
  }

  it('allows throw tech throughout the 7-frame clinch window (including frame 7) with 0 damage', () => {
    for (const techFrame of [1, 4, THROW_TECH_WINDOW_CANONICAL]) {
      const state = connectGrab('kael', 'yumi');
      runFrames(state, techFrame - 1);
      expect(state.fighters[1].state).toBe('thrown');

      stepGame(state, [makeInput(), makeInput({ throwBtn: true })]);
      expect(state.fighters[0].state, `tech at frame ${techFrame}`).toBe('throwTech');
      expect(state.fighters[1].state, `tech at frame ${techFrame}`).toBe('throwTech');
      expect(state.fighters[0].throwGrabConnected).toBe(false);
      expect(state.vfxEvents.some((e) => e.type === 'throwTech')).toBe(true);
      expect(state.callouts.some((c) => c.text === 'TECH!')).toBe(true);

      runFrames(state, 20);
      expect(state.fighters[0].health).toBe(MAX_HEALTH);
      expect(state.fighters[1].health).toBe(MAX_HEALTH);
    }
  });

  it('rejects late throw tech attempts after frame 7 and completes the throw to full damage', () => {
    for (const lateAttempt of [
      { frame: THROW_TECH_WINDOW_CANONICAL + 1, input: { throwBtn: true } },
      { frame: 12, input: { light: true, kick: true } },
    ]) {
      const state = connectGrab('gaius', 'yumi');
      const choreo = getThrowChoreography('gaius');

      // Advance into the untechable cinematic phase past frame 7.
      runFrames(state, lateAttempt.frame - 1);
      expect(state.fighters[1].state).toBe('thrown');
      expect(state.fighters[1].throwTechWindowFrames).toBe(0);

      // Defender presses throw late -> rejected!
      stepGame(state, [makeInput(), makeInput(lateAttempt.input)]);
      expect(state.fighters[0].state).toBe('throwAttempt');
      expect(state.fighters[0].throwGrabConnected).toBe(true);
      expect(state.fighters[1].state).toBe('thrown');
      expect(state.vfxEvents.some((e) => e.type === 'throwTech')).toBe(false);
      expect(state.callouts.some((c) => c.text === 'TECH!')).toBe(false);

      // Run remaining frames to slam completion.
      runFrames(state, choreo.duration - lateAttempt.frame);
      expect(state.fighters[1].state).toBe('knockdown');
      expect(state.fighters[1].thrownFrames).toBe(0);
      expect(state.fighters[1].health).toBe(MAX_HEALTH - GAIUS_DEF.moves.throw.damage);
      expect(state.fighters[0].state).toBe('idle');
      expect(state.fighters[0].throwGrabConnected).toBe(false);
    }
  });

  it('completes full per-fighter throw duration, slam alignment, exact damage, meter, hitstop, and slam VFX for all 10 fighters', () => {
    for (const fighterId of ROSTER_ORDER) {
      const defenderId = fighterId === 'kael' ? 'yumi' : 'kael';
      const state = connectGrab(fighterId, defenderId);
      const def = FIGHTERS[fighterId];
      const move = def.moves.throw;
      const choreo = getThrowChoreography(fighterId);
      const startHealth = state.fighters[1].health;
      const attackerStartX = state.fighters[0].x;
      const attackerStartMeter = state.fighters[0].superMeter;

      // Advance through all frames prior to slam completion: victim remains thrown with 0 damage taken.
      for (let f = 1; f < choreo.duration; f++) {
        stepGame(state, [makeInput(), makeInput()]);
        expect(state.fighters[0].stateFrame, `${fighterId}@${f} attacker sync`).toBe(f);
        expect(state.fighters[1].stateFrame, `${fighterId}@${f} defender sync`).toBe(f);
        expect(state.fighters[1].state, `${fighterId}@${f} still thrown`).toBe('thrown');
        expect(state.fighters[1].thrownFrames, `${fighterId}@${f} countdown`).toBe(
          choreo.duration - f,
        );
        expect(state.fighters[1].health, `${fighterId}@${f} no early damage`).toBe(startHealth);
      }

      // Final frame fires completeThrowSlam.
      stepGame(state, [makeInput(), makeInput()]);
      expect(state.fighters[1].state, `${fighterId} slam knockdown`).toBe('knockdown');
      expect(state.fighters[1].thrownFrames, `${fighterId} thrownFrames cleared`).toBe(0);
      expect(state.fighters[1].throwTechWindowFrames, `${fighterId} techWindow cleared`).toBe(0);
      expect(state.fighters[1].knockdownFrames, `${fighterId} knockdown duration`).toBe(32);
      expect(state.fighters[1].vx, `${fighterId} knockbackX`).toBe(move.knockbackX);
      expect(state.fighters[1].vy, `${fighterId} knockbackY`).toBe(move.knockbackY);
      expect(state.fighters[1].grounded, `${fighterId} launched`).toBe(false);
      expect(state.fighters[1].x, `${fighterId} slamOffsetX alignment`).toBe(
        attackerStartX + choreo.slamOffsetX,
      );
      expect(state.fighters[1].health, `${fighterId} exact damage`).toBe(
        startHealth - move.damage,
      );
      expect(state.fighters[0].superMeter, `${fighterId} exact meter gain`).toBe(
        attackerStartMeter + move.meterGainOnHit,
      );
      expect(state.fighters[1].superMeter, `${fighterId} defender meter gain`).toBe(6);
      expect(state.fighters[0].state, `${fighterId} attacker idle`).toBe('idle');
      expect(state.fighters[0].throwGrabConnected, `${fighterId} grab flag cleared`).toBe(false);
      expect(state.hitstopFrames, `${fighterId} slam hitstop`).toBeGreaterThanOrEqual(
        choreo.slamHitstop,
      );
      expect(state.screenShake.intensity, `${fighterId} slam shake`).toBeGreaterThanOrEqual(
        choreo.slamShake,
      );

      const slamVfxTypes = state.vfxEvents.map((e) => e.type);
      expect(slamVfxTypes, `${fighterId} slam hitSpark`).toContain('hitSpark');
      expect(slamVfxTypes, `${fighterId} slam dust`).toContain('dust');
      if (choreo.slamVfxType) {
        expect(slamVfxTypes, `${fighterId} slam signature VFX`).toContain(choreo.slamVfxType);
      }
    }
  });

  it('fires mid-throw beat VFX, screen shake, defender flash, and afterimages on exact beat frames for all 10 fighters', () => {
    for (const fighterId of ROSTER_ORDER) {
      const defenderId = fighterId === 'yumi' ? 'kael' : 'yumi';
      const state = connectGrab(fighterId, defenderId);
      const choreo = getThrowChoreography(fighterId);
      const firedBeats: Array<{ frame: number; type: VfxEventType }> = [];

      for (let f = 1; f < choreo.duration; f++) {
        const afterimagesBefore = state.afterimages.length;
        stepGame(state, [makeInput(), makeInput()]);

        if (f < THROW_TECH_WINDOW_CANONICAL) {
          expect(state.vfxEvents.length, `${fighterId}@${f} no clinch beats`).toBe(0);
        }

        const expectedBeat = choreo.beats.find((b) => b.frame === f);
        if (expectedBeat) {
          const matching = state.vfxEvents.find((e) => e.type === expectedBeat.vfxType);
          expect(matching, `${fighterId}@${f} missing ${expectedBeat.vfxType}`).toBeDefined();
          expect(
            state.screenShake.intensity,
            `${fighterId}@${f} beat shake`,
          ).toBeGreaterThanOrEqual(expectedBeat.shake);
          expect(state.screenShake.frames, `${fighterId}@${f} beat shakeFrames`).toBeGreaterThan(0);
          expect(state.fighters[1].flashTimer, `${fighterId}@${f} defender flash`).toBeGreaterThan(0);
          if (expectedBeat.afterimage) {
            expect(
              state.afterimages.length,
              `${fighterId}@${f} beat afterimage`,
            ).toBeGreaterThan(afterimagesBefore);
          }
          firedBeats.push({ frame: f, type: expectedBeat.vfxType });
        }
      }

      expect(firedBeats, `${fighterId} all beats fired`).toEqual(
        choreo.beats.map((b) => ({ frame: b.frame, type: b.vfxType })),
      );
    }
  });
});

