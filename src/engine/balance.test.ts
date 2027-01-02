import { describe, expect, it } from 'vitest';
import { createGameState, stepGame } from './combat';
import {
  ARCADE_FINAL_BOSS_ID,
  FIGHTER_LIST,
  GAIUS_DEF,
  KAEL_DEF,
  KAGE_DEF,
  KUROGANE_DEF,
  NYX_DEF,
  RAJA_DEF,
  ROSTER_ORDER,
  VOLT_DEF,
} from './fighters';
import { isOnlineFighter, ONLINE_FIGHTERS } from '../multiplayer/shared/roster';
import { createEmptyInput, InputState, MAX_SUPER_METER, MoveDefinition } from './types';

function makeInput(partial: Partial<InputState> = {}): InputState {
  return { ...createEmptyInput(), ...partial };
}

function getMaxHitboxReach(move: MoveDefinition): number {
  const fromWindows = move.hitWindows.reduce(
    (max, w) => Math.max(max, w.hitbox.offsetX + w.hitbox.width / 2),
    0,
  );
  const fromMain = move.hitbox ? move.hitbox.offsetX + move.hitbox.width / 2 : 0;
  return Math.max(fromWindows, fromMain);
}

function getTotalRawMoveDamage(move: MoveDefinition): number {
  const winDmg = move.hitWindows.reduce((sum, w) => sum + w.damage, 0);
  const projDmg = move.projectile ? move.projectile.damage * move.projectile.maxHits : 0;
  const extraProjDmg = (move.extraProjectiles ?? []).reduce(
    (sum, p) => sum + p.damage * p.maxHits,
    0,
  );
  return winDmg + projDmg + extraProjDmg;
}

const REGULAR_FIGHTERS = FIGHTER_LIST.filter((f) => f.id !== ARCADE_FINAL_BOSS_ID);

describe('Roster Balance Invariants', () => {
  it('keeps roster HP within tight bounds while preserving archetype ordering', () => {
    const regularHps = REGULAR_FIGHTERS.map((f) => f.maxHealth);
    const minRegularHp = Math.min(...regularHps);
    const maxRegularHp = Math.max(...regularHps);

    expect(minRegularHp).toBeGreaterThanOrEqual(950);
    expect(maxRegularHp).toBeLessThanOrEqual(1080);
    expect(maxRegularHp - minRegularHp).toBeLessThanOrEqual(120);

    // Kurogane is toned down from 1080 to 1030 while staying above standard 1000 baseline.
    expect(KUROGANE_DEF.maxHealth).toBe(1030);
    expect(KUROGANE_DEF.maxHealth).toBeGreaterThanOrEqual(KAEL_DEF.maxHealth);
    expect(KUROGANE_DEF.maxHealth).toBeLessThanOrEqual(1040);

    // Heavy bruisers remain at the top of the HP band, nimble ninja at the bottom.
    expect(GAIUS_DEF.maxHealth).toBe(maxRegularHp);
    expect(GAIUS_DEF.maxHealth).toBeGreaterThan(VOLT_DEF.maxHealth);
    expect(VOLT_DEF.maxHealth).toBeGreaterThan(KAEL_DEF.maxHealth);
    expect(KAGE_DEF.maxHealth).toBe(minRegularHp);
    expect(KAGE_DEF.maxHealth).toBeLessThan(NYX_DEF.maxHealth);
  });

  it('keeps regular cast core normal and super damage in a competitive band', () => {
    const lightDmgs = REGULAR_FIGHTERS.map((f) => f.moves.light.damage);
    const heavyDmgs = REGULAR_FIGHTERS.map((f) => f.moves.heavy.damage);
    const superDmgs = REGULAR_FIGHTERS.map((f) => f.moves.super.damage);

    expect(Math.max(...lightDmgs) - Math.min(...lightDmgs)).toBeLessThanOrEqual(12);
    expect(Math.max(...heavyDmgs) - Math.min(...heavyDmgs)).toBeLessThanOrEqual(25);
    expect(Math.max(...superDmgs) - Math.min(...superDmgs)).toBeLessThanOrEqual(50);
  });

  it('tones down Kurogane HP, core damage, blade reach, and super range while keeping boss feel', () => {
    // Toned-down damage caps (reduced from old 60/115/135/100/155/375 values)
    expect(KUROGANE_DEF.moves.light.damage).toBeLessThanOrEqual(50);
    expect(KUROGANE_DEF.moves.kick.damage).toBeLessThanOrEqual(105);
    expect(KUROGANE_DEF.moves.heavy.damage).toBeLessThanOrEqual(120);
    expect(KUROGANE_DEF.moves.sweep.damage).toBeLessThanOrEqual(92);
    expect(KUROGANE_DEF.moves.special1.damage).toBeLessThanOrEqual(95);
    expect(KUROGANE_DEF.moves.special2.damage).toBeLessThanOrEqual(142);
    expect(KUROGANE_DEF.moves.exSpecial1.damage).toBeLessThanOrEqual(150);
    expect(KUROGANE_DEF.moves.exSpecial2.damage).toBeLessThanOrEqual(170);
    expect(KUROGANE_DEF.moves.super.damage).toBeLessThanOrEqual(350);

    // Toned-down blade reach (reduced from old 154/182/175/178/166/184 values)
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.light)).toBeLessThanOrEqual(132);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.kick)).toBeLessThanOrEqual(152);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.heavy)).toBeLessThanOrEqual(152);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.sweep)).toBeLessThanOrEqual(152);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.special2)).toBeLessThanOrEqual(148);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.exSpecial2)).toBeLessThanOrEqual(156);

    // Still feels boss-strong relative to baseline Kael
    expect(KUROGANE_DEF.moves.heavy.damage).toBeGreaterThan(KAEL_DEF.moves.heavy.damage);
    expect(getMaxHitboxReach(KUROGANE_DEF.moves.heavy)).toBeGreaterThan(
      getMaxHitboxReach(KAEL_DEF.moves.heavy),
    );
    expect(KUROGANE_DEF.moves.heavy.recovery).toBeGreaterThan(KAEL_DEF.moves.heavy.recovery);

    // Eclipse Judgment is no longer full-arena (width 880 / reach 840 -> width <= 360 / reach <= 360)
    const superMove = KUROGANE_DEF.moves.super;
    expect(superMove.hitbox!.width).toBeLessThanOrEqual(360);
    expect(getMaxHitboxReach(superMove)).toBeLessThanOrEqual(360);
    for (const win of superMove.hitWindows) {
      expect(win.hitbox.width).toBeLessThanOrEqual(360);
      expect(win.hitbox.offsetX + win.hitbox.width / 2).toBeLessThanOrEqual(360);
    }

    // Still has the longest direct hitbox among supers
    const maxRegularSuperReach = Math.max(
      ...REGULAR_FIGHTERS.map((f) => getMaxHitboxReach(f.moves.super)),
    );
    expect(getMaxHitboxReach(superMove)).toBeGreaterThan(maxRegularSuperReach);
  });

  it('verifies Kurogane Eclipse Judgment connects at mid-to-long range and whiffs from full screen', () => {
    const midState = createGameState('kurogane', 'raja', { skipIntro: true, mode: 'vsCpu' });
    midState.fighters[0].x = 240;
    midState.fighters[1].x = 520;
    midState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(midState, [makeInput({ super: true }), makeInput()]);
    for (let i = 0; i < 150; i++) {
      stepGame(midState, [makeInput(), makeInput()]);
    }
    expect(midState.fighters[1].health).toBeLessThan(RAJA_DEF.maxHealth - 220);

    const fullScreenState = createGameState('kurogane', 'raja', { skipIntro: true, mode: 'local2p' });
    fullScreenState.fighters[0].x = 120;
    fullScreenState.fighters[1].x = 800;
    fullScreenState.fighters[0].superMeter = MAX_SUPER_METER;

    stepGame(fullScreenState, [makeInput({ super: true }), makeInput()]);
    for (let i = 0; i < 150; i++) {
      stepGame(fullScreenState, [makeInput(), makeInput()]);
    }
    expect(fullScreenState.fighters[1].health).toBe(RAJA_DEF.maxHealth);
  });

  it('applies balanced Kurogane values in VS CPU and 2P Local while keeping him excluded online', () => {
    expect(ROSTER_ORDER).toContain('kurogane');
    expect(ONLINE_FIGHTERS).not.toContain('kurogane');
    expect(isOnlineFighter('kurogane')).toBe(false);

    const vsCpu = createGameState('kurogane', 'kael', { skipIntro: true, mode: 'vsCpu' });
    const local2p = createGameState('kael', 'kurogane', { skipIntro: true, mode: 'local2p' });
    expect(vsCpu.fighters[0].maxHealth).toBe(KUROGANE_DEF.maxHealth);
    expect(local2p.fighters[1].maxHealth).toBe(KUROGANE_DEF.maxHealth);
  });

  it('buffs Kage HP, damage, and special recovery while preserving his nimble ninja identity', () => {
    expect(KAGE_DEF.maxHealth).toBeGreaterThanOrEqual(960);
    expect(KAGE_DEF.moves.light.damage).toBeGreaterThanOrEqual(41);
    expect(KAGE_DEF.moves.heavy.damage).toBeGreaterThanOrEqual(88);
    expect(KAGE_DEF.moves.kick.damage).toBeGreaterThanOrEqual(88);
    expect(KAGE_DEF.moves.crouchHeavy.damage).toBeGreaterThanOrEqual(82);
    expect(KAGE_DEF.moves.sweep.damage).toBeGreaterThanOrEqual(76);
    expect(KAGE_DEF.moves.special1.damage).toBeGreaterThanOrEqual(86);
    expect(KAGE_DEF.moves.special1.recovery).toBeLessThanOrEqual(13);
    expect(KAGE_DEF.moves.special2.damage).toBeGreaterThanOrEqual(118);
    expect(KAGE_DEF.moves.super.damage).toBeGreaterThanOrEqual(326);

    // Nimble ninja identity: fastest walk speed in the roster and 3f jab startup
    const maxWalkSpeed = Math.max(...FIGHTER_LIST.map((f) => f.walkForwardSpeed));
    expect(KAGE_DEF.walkForwardSpeed).toBe(maxWalkSpeed);
    expect(KAGE_DEF.moves.light.startup).toBe(3);
  });

  it('trims Gaius slightly while preserving his heavy power bruiser identity', () => {
    expect(GAIUS_DEF.maxHealth).toBe(1070);
    expect(GAIUS_DEF.moves.light.damage).toBeLessThanOrEqual(52);
    expect(GAIUS_DEF.moves.heavy.damage).toBeLessThanOrEqual(110);
    expect(GAIUS_DEF.moves.kick.damage).toBeLessThanOrEqual(100);
    expect(GAIUS_DEF.moves.throw.damage).toBeLessThanOrEqual(140);
    expect(GAIUS_DEF.moves.special2.damage).toBeLessThanOrEqual(130);
    expect(GAIUS_DEF.moves.super.damage).toBeLessThanOrEqual(345);
    expect(getTotalRawMoveDamage(GAIUS_DEF.moves.super)).toBeLessThanOrEqual(370);

    // Heavy bruiser identity preserved: highest HP & highest regular heavy normal damage
    const maxRegularHeavy = Math.max(...REGULAR_FIGHTERS.map((f) => f.moves.heavy.damage));
    expect(GAIUS_DEF.moves.heavy.damage).toBe(maxRegularHeavy);
    expect(GAIUS_DEF.moves.special2.armorFrames).toBeDefined();
    expect(GAIUS_DEF.moves.heavy.wallBounce).toBe(true);
  });

  it('trims Volt slightly while preserving his fast electric grappler identity', () => {
    expect(VOLT_DEF.maxHealth).toBe(1050);
    expect(VOLT_DEF.moves.light.damage).toBeLessThanOrEqual(48);
    expect(VOLT_DEF.moves.light.recovery).toBeGreaterThanOrEqual(6);
    expect(VOLT_DEF.moves.kick.damage).toBeLessThanOrEqual(94);
    expect(VOLT_DEF.moves.kick.recovery).toBeGreaterThanOrEqual(11);
    expect(VOLT_DEF.moves.heavy.damage).toBeLessThanOrEqual(102);
    expect(VOLT_DEF.moves.throw.damage).toBeLessThanOrEqual(140);
    expect(VOLT_DEF.moves.special2.damage).toBeLessThanOrEqual(132);
    expect(VOLT_DEF.moves.special2.startup).toBeGreaterThanOrEqual(8);
    expect(VOLT_DEF.moves.super.damage).toBeLessThanOrEqual(338);

    // Electric grappler/rushdown identity preserved: top throw damage & range, faster than Gaius
    const maxRegularThrowDmg = Math.max(...REGULAR_FIGHTERS.map((f) => f.moves.throw.damage));
    const maxRegularThrowRange = Math.max(
      ...REGULAR_FIGHTERS.map((f) => f.moves.throw.throwRange ?? 0),
    );
    expect(VOLT_DEF.moves.throw.damage).toBe(maxRegularThrowDmg);
    expect(VOLT_DEF.moves.throw.throwRange).toBe(maxRegularThrowRange);
    expect(VOLT_DEF.walkForwardSpeed).toBeGreaterThan(GAIUS_DEF.walkForwardSpeed);
  });
});
