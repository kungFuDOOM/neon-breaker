import { describe, expect, it } from 'vitest';
import { computeAiInput, createAiState, type AiDifficulty } from './ai';
import { sampleBlinkAlpha } from './animPolish';
import { createGameState, stepGame } from './combat';
import { FIGHTERS, NYX_DEF, ROSTER_ORDER } from './fighters';
import {
  createEmptyInput,
  EX_METER_COST,
  type FighterId,
  type GameState,
  type InputState,
  MAX_SUPER_METER,
  type MoveId,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
} from './types';

type SpecialId = 'special1' | 'special2' | 'exSpecial1' | 'exSpecial2' | 'super';

const PRESS: Record<SpecialId, Partial<InputState>> = {
  special1: { special1: true },
  special2: { special2: true },
  exSpecial1: { exBtn: true, special1: true },
  exSpecial2: { exBtn: true, special2: true },
  super: { super: true },
};
const SPECIAL_IDS = Object.keys(PRESS) as SpecialId[];

const input = (p: Partial<InputState> = {}): InputState => ({ ...createEmptyInput(), ...p });

function duel(dist: number, center = 480, foe: FighterId = 'kael'): GameState {
  const state = createGameState('nyx', foe, { skipIntro: true });
  state.fighters[0].x = center - dist / 2;
  state.fighters[1].x = center + dist / 2;
  state.fighters[0].superMeter = MAX_SUPER_METER;
  return state;
}

/** Starts a move, then runs until Nyx recovers. `foe` may react to the live state. */
function perform(
  state: GameState,
  id: SpecialId,
  foe: (s: GameState) => Partial<InputState> = () => ({}),
): { peakCombo: number; peakProjectiles: number } {
  let peakCombo = 0;
  let peakProjectiles = 0;
  for (let i = 0; i < 260; i++) {
    stepGame(state, [input(i === 0 ? PRESS[id] : {}), input(foe(state))]);
    if (i === 0) expect(state.fighters[0].currentMove).toBe(id);
    peakCombo = Math.max(peakCombo, state.fighters[0].comboCount);
    peakProjectiles = Math.max(peakProjectiles, state.projectiles.length);
    if (state.superFlashFrames === 0 && state.fighters[0].state !== 'attack') break;
  }
  return { peakCombo, peakProjectiles };
}

const holdBack = (s: GameState): Partial<InputState> =>
  s.fighters[0].x < s.fighters[1].x ? { right: true } : { left: true };

describe('NYX kit: no mines, no projectiles', () => {
  it('has no projectile or trap on any move', () => {
    for (const move of Object.values(NYX_DEF.moves)) {
      expect(move.projectile, move.id).toBeUndefined();
      expect(move.extraProjectiles, move.id).toBeUndefined();
      if (!move.isThrow) expect(move.hitWindows.length, move.id).toBeGreaterThan(0);
    }
  });

  it('never describes mines, traps, beams or a zoner role', () => {
    const text = [
      NYX_DEF.title,
      NYX_DEF.archetype,
      ...NYX_DEF.moveList.flatMap((m) => [m.name, m.description]),
      ...Object.values(NYX_DEF.moves).flatMap((m) => [m.name, m.displayName]),
    ].join(' | ');
    expect(text).not.toMatch(/\bmines?\b|\btraps?\b|beam|railgun|laser|cannon|projectile|snare|zoner|singularity/i);
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(NYX_DEF.archetype).toBe('DUELIST');
  });

  it('lists every new special with a name that matches the move itself', () => {
    const names: Record<SpecialId, string> = {
      special1: 'STARLIGHT CRESCENT',
      special2: 'ECLIPSE STEP',
      exSpecial1: 'EX TWIN CRESCENT',
      exSpecial2: 'EX TOTAL ECLIPSE',
      super: 'STARFALL REQUIEM',
    };
    for (const id of SPECIAL_IDS) {
      expect(NYX_DEF.moves[id].displayName).toBe(names[id]);
      expect(NYX_DEF.moveList.find((m) => m.id === id)?.name).toBe(names[id]);
    }
    expect(NYX_DEF.moves.exSpecial1.meterCost).toBe(EX_METER_COST);
    expect(NYX_DEF.moves.exSpecial2.meterCost).toBe(EX_METER_COST);
    expect(NYX_DEF.moves.super.meterCost).toBe(100);
  });
});

describe('NYX kit: frame data and counterplay', () => {
  it('has the intended startup / active / recovery on every special', () => {
    const expected: Record<SpecialId, [number, number, number]> = {
      special1: [11, 4, 23],
      special2: [17, 4, 21],
      exSpecial1: [9, 11, 21],
      exSpecial2: [15, 11, 22],
      super: [9, 33, 26],
    };
    for (const id of SPECIAL_IDS) {
      const m = NYX_DEF.moves[id];
      expect([m.startup, m.active, m.recovery], id).toEqual(expected[id]);
      expect(m.totalFrames, id).toBe(m.startup + m.active + m.recovery);
      expect(m.hitWindows[0].startFrame, id).toBe(m.startup);
      expect(m.hitWindows[m.hitWindows.length - 1].endFrame, id).toBe(m.startup + m.active);
      expect(m.hitWindows.reduce((sum, w) => sum + w.damage, 0), id).toBe(m.damage);
      expect(m.hitWindows.reduce((sum, w) => sum + w.chipDamage, 0), id).toBe(m.chipDamage);
    }
  });

  it('keeps invulnerability short and never covers the recovery', () => {
    expect(NYX_DEF.moves.special1.invincibleFrames).toBeUndefined();
    expect(NYX_DEF.moves.exSpecial1.invincibleFrames).toBeUndefined();
    expect(NYX_DEF.moves.super.invincibleFrames).toEqual({ start: 0, end: 10 });
    for (const id of ['special2', 'exSpecial2'] as const) {
      const m = NYX_DEF.moves[id];
      const inv = m.invincibleFrames!;
      expect(inv.start).toBeGreaterThan(0);
      expect(inv.end - inv.start).toBeLessThanOrEqual(7);
      // At least 4 vulnerable frames between reappearing and striking
      expect(m.startup - inv.end).toBeGreaterThanOrEqual(4);
    }
  });

  it('lands every special as a melee hit without spawning anything', () => {
    for (const id of SPECIAL_IDS) {
      const state = duel(150);
      const { peakCombo, peakProjectiles } = perform(state, id);
      expect(peakProjectiles, id).toBe(0);
      expect(peakCombo, id).toBe(NYX_DEF.moves[id].hitWindows.length);
      expect(state.fighters[1].health, id).toBeLessThanOrEqual(FIGHTERS.kael.maxHealth - 90);
    }
  });

  it('connects the whole super on every fighter for real but not absurd damage', () => {
    for (const foe of ROSTER_ORDER) {
      const state = duel(180, 480, foe);
      expect(perform(state, 'super').peakCombo, foe).toBe(5);
      const dealt = FIGHTERS[foe].maxHealth - state.fighters[1].health;
      expect(dealt, foe).toBeGreaterThan(200);
      expect(dealt, foe).toBeLessThan(300);
    }
  });

  it('cannot reach across the screen with anything', () => {
    for (const id of SPECIAL_IDS) {
      const state = duel(480);
      perform(state, id);
      expect(state.fighters[1].health, id).toBe(FIGHTERS.kael.maxHealth);
    }
  });

  it('is clearly minus when blocked, so every special can be punished', () => {
    const expected: Record<SpecialId, number> = {
      special1: -10,
      special2: -10,
      exSpecial1: -8,
      exSpecial2: -10,
      super: -14,
    };
    for (const id of SPECIAL_IDS) {
      const state = duel(id === 'exSpecial2' ? 200 : 100);
      let nyxFree = -1;
      let foeFree = -1;
      for (let i = 0; i < 260; i++) {
        stepGame(state, [input(i === 0 ? PRESS[id] : {}), input(holdBack(state))]);
        const [nyx, foe] = state.fighters;
        if (foe.state === 'blockStand') foeFree = state.frame + 1;
        if (i > 1 && state.superFlashFrames === 0 && nyxFree < 0 && nyx.state !== 'attack') {
          nyxFree = state.frame;
        }
      }
      expect(state.fighters[1].health, id).toBe(
        FIGHTERS.kael.maxHealth - NYX_DEF.moves[id].chipDamage,
      );
      expect(foeFree - nyxFree, id).toBe(expected[id]);
    }
  });

  it('gives every fighter a meterless punish after blocking any special', () => {
    const buttons: Partial<InputState>[] = [
      { kick: true },
      { down: true, kick: true },
      { heavy: true },
      { special2: true },
    ];
    const spacing: Record<SpecialId, number> = {
      special1: 80,
      special2: 120,
      exSpecial1: 80,
      exSpecial2: 200,
      super: 100,
    };
    /** The foe blocks, then presses one button the moment they can. Nyx blocks as soon as she can. */
    const punishes = (id: SpecialId, foeId: FighterId, button: Partial<InputState>): boolean => {
      const state = duel(spacing[id], 480, foeId);
      let blocked = false;
      let freeFrames = 0;
      for (let i = 0; i < 200; i++) {
        const [nyx, foe] = state.fighters;
        if (foe.state === 'blockStand') blocked = true;
        else if (blocked) freeFrames += 1;
        const nyxGuard = nyx.x < foe.x ? { left: true } : { right: true };
        const nyxInput = i === 0 ? PRESS[id] : nyx.state !== 'attack' ? nyxGuard : {};
        const foeInput = freeFrames === 0 ? holdBack(state) : freeFrames === 1 ? button : {};
        const healthBefore = nyx.health;
        stepGame(state, [input(nyxInput), input(foeInput)]);
        if (nyx.health < healthBefore) {
          return blocked && nyx.state !== 'blockStand' && nyx.state !== 'blockCrouch';
        }
      }
      return false;
    };
    for (const id of SPECIAL_IDS) {
      for (const foeId of ROSTER_ORDER) {
        expect(buttons.some((b) => punishes(id, foeId, b)), `${foeId} vs ${id}`).toBe(true);
      }
    }
  });

  it('leaves time to walk in and punish a whiffed crescent', () => {
    // 260px out the slash misses, and there is time to walk in and land a heavy
    const whiffed = duel(260);
    let punished = false;
    for (let i = 0; i < 60 && !punished; i++) {
      const [nyx, foe] = whiffed.fighters;
      const act = i < 12 ? {} : Math.abs(foe.x - nyx.x) < 150 ? { heavy: true } : { left: true };
      const nyxInput = i === 0 ? PRESS.special1 : nyx.state !== 'attack' ? { left: true } : {};
      stepGame(whiffed, [input(nyxInput), input(act)]);
      punished = nyx.health < NYX_DEF.maxHealth && nyx.state !== 'blockStand';
    }
    expect(whiffed.fighters[1].health).toBe(FIGHTERS.kael.maxHealth);
    expect(punished).toBe(true);
  });
});

describe('NYX blink rules', () => {
  /** Runs a blink and returns the position right before and right after it fires. */
  function blink(state: GameState, id: 'special2' | 'exSpecial2') {
    const frame = NYX_DEF.moves[id].teleports![0].frame;
    const nyx = state.fighters[0];
    let before = nyx.x;
    for (let i = 0; i < 40; i++) {
      before = nyx.x;
      stepGame(state, [input(i === 0 ? PRESS[id] : {}), input()]);
      if (nyx.moveFrame === frame) break;
    }
    return { before, after: nyx.x };
  }

  it('Eclipse Step moves toward the foe, stops in front, and keeps facing them', () => {
    for (const dist of [60, 90, 140, 200, 260, 330, 600]) {
      const state = duel(dist);
      const foeX = state.fighters[1].x;
      const { before, after } = blink(state, 'special2');
      expect(after, `${dist}`).toBeGreaterThanOrEqual(before);
      expect(after - before, `${dist}`).toBeLessThanOrEqual(190);
      expect(after, `${dist}`).toBeLessThan(foeX);
      expect(state.fighters[0].facing).toBe(1);
    }
  });

  it('EX Total Eclipse crosses up in range, but falls short in front when too far', () => {
    const near = duel(200);
    const foeX = near.fighters[1].x;
    expect(blink(near, 'exSpecial2').after).toBeGreaterThan(foeX);
    expect(near.fighters[0].facing).toBe(-1);

    const far = duel(420);
    const { before, after } = blink(far, 'exSpecial2');
    expect(after).toBeLessThan(far.fighters[1].x);
    expect(after - before).toBeLessThanOrEqual(280);
    expect(after).toBeGreaterThan(before);
    expect(far.fighters[0].facing).toBe(1);
  });

  it('works mirrored and in both corners without leaving the stage or overlapping the foe', () => {
    for (const id of ['special2', 'exSpecial2'] as const) {
      for (const wall of [STAGE_LEFT_BOUND, STAGE_RIGHT_BOUND]) {
        const inward = wall === STAGE_LEFT_BOUND ? 1 : -1;
        for (const nyxCornered of [true, false]) {
          for (const gap of [56, 120, 210]) {
            const state = duel(200);
            state.fighters[nyxCornered ? 0 : 1].x = wall;
            state.fighters[nyxCornered ? 1 : 0].x = wall + inward * gap;
            for (let i = 0; i < 70; i++) {
              stepGame(state, [input(i === 1 ? PRESS[id] : {}), input()]);
              const [nyx, foe] = state.fighters;
              for (const f of [nyx, foe]) {
                expect(f.x).toBeGreaterThanOrEqual(STAGE_LEFT_BOUND);
                expect(f.x).toBeLessThanOrEqual(STAGE_RIGHT_BOUND);
              }
              if (foe.grounded) expect(Math.abs(nyx.x - foe.x)).toBeGreaterThan(40);
              if (nyx.state === 'attack' && nyx.moveFrame === NYX_DEF.moves[id].startup) {
                expect(nyx.facing).toBe(foe.x > nyx.x ? 1 : -1);
              }
            }
            expect(state.fighters[1].health).toBeLessThan(FIGHTERS.kael.maxHealth);
          }
        }
      }
    }
  });

  it('leaves the unlimited teleport of KAGE untouched', () => {
    expect(FIGHTERS.kage.moves.special1.teleports![0].maxTravel).toBeUndefined();
    const state = createGameState('kage', 'nyx', { skipIntro: true });
    state.fighters[0].x = 160;
    state.fighters[1].x = 760;
    for (let i = 0; i < 9; i++) stepGame(state, [input(i === 0 ? { special1: true } : {}), input()]);
    expect(state.fighters[0].x).toBeGreaterThan(760);
  });

  it('fades the body out into the blink and back in after it', () => {
    const move = NYX_DEF.moves.special2;
    const at = (f: number) => sampleBlinkAlpha(move, f);
    const tp = move.teleports![0].frame;
    expect(at(tp - 4)).toBe(1);
    expect(at(tp - 1)).toBeLessThan(at(tp - 2));
    expect(at(tp)).toBeLessThan(at(tp + 2));
    expect(at(tp + 3)).toBe(1);
    expect(sampleBlinkAlpha(NYX_DEF.moves.special1, tp)).toBe(1);
  });
});

describe('NYX CPU: fights at mid range instead of running away', () => {
  interface Profile {
    frames: number;
    back: number;
    forward: number;
    midOrCloser: number;
    longestRetreat: number;
    backdashes: number;
    projectiles: number;
    moves: Partial<Record<MoveId, number>>;
    wins: number;
    matches: number;
  }

  function profile(difficulty: AiDifficulty, foes: readonly FighterId[], seeds: number): Profile {
    const p: Profile = {
      frames: 0,
      back: 0,
      forward: 0,
      midOrCloser: 0,
      longestRetreat: 0,
      backdashes: 0,
      projectiles: 0,
      moves: {},
      wins: 0,
      matches: 0,
    };
    for (const foeId of foes) {
      for (let seed = 1; seed <= seeds; seed++) {
        const state = createGameState('nyx', foeId, { skipIntro: true });
        const aiNyx = createAiState(difficulty, seed * 7919 + 11);
        const aiFoe = createAiState(difficulty, seed * 104729 + 3);
        let retreat = 0;
        let lastMove = -1;
        let prevState = '';
        for (let i = 0; i < 99 * 60 && state.phase === 'fighting'; i++) {
          stepGame(state, [computeAiInput(state, 0, aiNyx), computeAiInput(state, 1, aiFoe)]);
          const [nyx, foe] = state.fighters;
          p.frames += 1;
          if (nyx.state === 'walkBackward') p.back += 1;
          if (nyx.state === 'walkForward') p.forward += 1;
          if (nyx.state === 'dashBackward' && prevState !== 'dashBackward') p.backdashes += 1;
          prevState = nyx.state;
          // Holding back is also how a fighter blocks, so only count it while the foe is not attacking
          const guarding = foe.state === 'attack' || state.superFlashFrames > 0;
          retreat = nyx.state !== 'walkBackward' ? 0 : guarding ? retreat : retreat + 1;
          p.longestRetreat = Math.max(p.longestRetreat, retreat);
          if (Math.abs(nyx.x - foe.x) <= 260) p.midOrCloser += 1;
          p.projectiles += state.projectiles.filter((q) => q.owner === 0).length;
          if (nyx.currentMove && nyx.moveStartFrame !== lastMove) {
            lastMove = nyx.moveStartFrame;
            p.moves[nyx.currentMove] = (p.moves[nyx.currentMove] ?? 0) + 1;
          }
        }
        const [nyx, foe] = state.fighters;
        if (nyx.health / nyx.maxHealth > foe.health / foe.maxHealth) p.wins += 1;
        p.matches += 1;
      }
    }
    return p;
  }

  const foes = ROSTER_ORDER.filter((id) => id !== 'nyx');

  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    it(`stays engaged on ${difficulty}: no projectiles, little retreat, varied offense, beatable`, () => {
      const p = profile(difficulty, foes, 6);
      expect(p.projectiles).toBe(0);
      expect(p.back / p.frames).toBeLessThan(0.1);
      expect(p.back).toBeLessThan(p.forward * 1.2);
      expect(p.longestRetreat).toBeLessThan(45);
      expect(p.backdashes / p.matches).toBeLessThan(1.5);
      expect(p.midOrCloser / p.frames).toBeGreaterThan(0.8);

      const total = Object.values(p.moves).reduce((a, b) => a + b, 0);
      const count = (...ids: MoveId[]) => ids.reduce((n, id) => n + (p.moves[id] ?? 0), 0);
      expect(count('heavy', 'kick', 'sweep', 'light')).toBeGreaterThan(total * 0.25);
      expect(count('special1')).toBeGreaterThan(0);
      expect(count('special2')).toBeGreaterThan(0);
      // The blink is a surprise, not the plan
      expect(count('special2', 'exSpecial2')).toBeLessThan(total * 0.25);

      expect(p.wins / p.matches).toBeGreaterThan(0.2);
      expect(p.wins / p.matches).toBeLessThan(0.65);
    });
  }

  it('walks or dashes in from full screen against an idle foe instead of holding its ground', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const state = createGameState('nyx', 'kael', { skipIntro: true });
      state.fighters[0].x = STAGE_LEFT_BOUND + 20;
      state.fighters[1].x = STAGE_RIGHT_BOUND - 20;
      const ai = createAiState('normal', seed * 31);
      let engagedAt = -1;
      for (let i = 0; i < 360 && engagedAt < 0; i++) {
        stepGame(state, [computeAiInput(state, 0, ai), input()]);
        if (Math.abs(state.fighters[0].x - state.fighters[1].x) < 220) engagedAt = i;
      }
      expect(engagedAt, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('answers jump-ins with an anti-air instead of a backdash, but not every time', () => {
    let antiAirs = 0;
    let backdashes = 0;
    let jumpHits = 0;
    const tries = 60;
    for (let seed = 1; seed <= tries; seed++) {
      const state = duel(190);
      state.fighters[0].superMeter = 0;
      const ai = createAiState('hard', seed * 613);
      let acted = false;
      for (let i = 0; i < 48; i++) {
        const foe = state.fighters[1];
        const jumpIn = i === 0 ? { up: true, left: true } : { kick: foe.vy > 4 };
        stepGame(state, [computeAiInput(state, 0, ai), input(jumpIn)]);
        const nyx = state.fighters[0];
        if (!foe.grounded && (nyx.currentMove === 'crouchHeavy' || nyx.currentMove === 'kick')) acted = true;
        if (!foe.grounded && nyx.state === 'dashBackward') backdashes += 1;
      }
      if (acted) antiAirs += 1;
      if (state.fighters[0].health < NYX_DEF.maxHealth) jumpHits += 1;
    }
    expect(antiAirs).toBeGreaterThan(tries * 0.25);
    expect(antiAirs).toBeLessThan(tries);
    expect(backdashes).toBeLessThan(tries);
    expect(jumpHits).toBeGreaterThan(0);
  });
});
