import { describe, expect, it } from 'vitest';
import { hashSimState } from '../multiplayer/shared/lockstep';
import {
  CHAIN_BADGE_HEIGHT,
  CHAIN_BADGE_LIFE,
  chainArcSweep,
  chainBadgeAlpha,
  chainBadgePop,
  chainBadgeWidth,
  createChainArc,
  createChainBurst,
  drawChainArc,
  drawChainBadge,
  drawChainBurst,
  pushBounded,
} from './chainVfx';
import { createGameState, stepGame } from './combat';
import { getChainLightSpec } from './combatLighting';
import {
  CHAIN_CALLOUT_FALLBACK,
  CHAIN_CALLOUT_MAX_CHARS,
  CHAIN_INTENSITY,
  chainFinisherPower,
  chainLevel,
  chainTierFor,
  combineSparkScale,
  getChainArc,
  getChainCalloutText,
  getChainIntensity,
  getChainSpriteFrame,
  getChainStyle,
  inferChainStep,
  isChainOpener,
  MAX_SPARK_SCALE,
  nextChainLink,
  readChainLink,
  sampleChainPose,
  type ChainIntensityKey,
  type ChainLinkInfo,
  type ChainStyle,
} from './comboChain';
import { COMBO_INTENSITY_TABLE } from './comboIntensity';
import { FIGHTER_LIST, ROSTER_ORDER } from './fighters';
import { CHAIN_BADGE_MAX_BOTTOM, chainBadgeLayout } from './hudPolish';
import { GlowSpriteCache } from './renderUtil';
import {
  createEmptyInput,
  STAGE_WIDTH,
  type FighterId,
  type GameState,
  type InputState,
  type MoveId,
} from './types';

function makeInput(partial: Partial<InputState> = {}): InputState {
  return { ...createEmptyInput(), ...partial };
}

interface RouteStep {
  input: Partial<InputState>;
  move: MoveId;
}

function startMatch(fighterId: FighterId, opponentId: FighterId = 'kael'): GameState {
  const state = createGameState(fighterId, opponentId, { skipIntro: true });
  state.fighters[0].x = 360;
  state.fighters[1].x = 431;
  return state;
}

/** Plays a cancel route on hit and returns the chain info read at each landed hit. */
function playRoute(
  fighterId: FighterId,
  route: RouteStep[],
  opponentId: FighterId = 'kael',
): ChainLinkInfo[] {
  const state = startMatch(fighterId, opponentId);
  const attacker = state.fighters[0];
  const seen: ChainLinkInfo[] = [];
  for (const step of route) {
    stepGame(state, [makeInput(step.input), makeInput()]);
    let landed = false;
    for (let i = 0; i < 48 && !landed; i++) {
      stepGame(state, [makeInput(), makeInput()]);
      landed =
        attacker.currentMove === step.move &&
        attacker.moveHitLanded &&
        attacker.chainLink === seen.length + 1;
    }
    expect(landed, `${fighterId} ${step.move} as link ${seen.length + 1}`).toBe(true);
    seen.push(readChainLink(attacker));
  }
  return seen;
}

const A: Partial<InputState> = { kick: true };
const X: Partial<InputState> = { light: true };
const Y: Partial<InputState> = { heavy: true };

describe('chain link tracking', () => {
  it('reads A > A > Y as opener, link 2 and finisher for every fighter', () => {
    for (const id of ROSTER_ORDER) {
      const seen = playRoute(
        id,
        [
          { input: A, move: 'kick' },
          { input: A, move: 'kick2' },
          { input: Y, move: 'kickFinisher' },
        ],
        'yumi',
      );
      expect(seen.map((s) => s.step)).toEqual([1, 2, 3]);
      expect(seen.map((s) => s.tier)).toEqual(['opener', 'link', 'finisher']);
      expect(seen.map((s) => s.isChained)).toEqual([false, true, true]);
      expect(seen.map((s) => s.isFinisher)).toEqual([false, false, true]);
    }
  });

  it('reads X > X as a plain link and the third X as the ender', () => {
    for (const id of ROSTER_ORDER) {
      const seen = playRoute(id, [
        { input: X, move: 'light' },
        { input: X, move: 'light2' },
        { input: X, move: 'light3' },
      ]);
      expect(seen.map((s) => s.tier)).toEqual(['opener', 'link', 'finisher']);
      expect(seen.map((s) => s.step)).toEqual([1, 2, 3]);
    }
  });

  it('reads the classic X > A > Y gatling with a chained kick and a heavy ender', () => {
    for (const id of ROSTER_ORDER) {
      const seen = playRoute(id, [
        { input: X, move: 'light' },
        { input: A, move: 'kick' },
        { input: Y, move: 'heavy' },
      ]);
      expect(seen.map((s) => s.tier)).toEqual(['opener', 'link', 'finisher']);
      expect(seen.map((s) => s.step)).toEqual([1, 2, 3]);
    }
  });

  it('follows the crouch chain into the launcher', () => {
    const seen = playRoute('kael', [
      { input: { down: true, light: true }, move: 'crouchLight' },
      { input: { down: true, light: true }, move: 'crouchLight' },
      { input: A, move: 'kick' },
      { input: { down: true, heavy: true }, move: 'crouchHeavy' },
    ]);
    expect(seen.map((s) => s.step)).toEqual([1, 2, 3, 4]);
    expect(seen.map((s) => s.tier)).toEqual(['opener', 'link', 'link', 'finisher']);
  });

  it('never marks a normal started from neutral as chained', () => {
    for (const [input, move] of [
      [A, 'kick'],
      [X, 'light'],
      [Y, 'heavy'],
    ] as Array<[Partial<InputState>, MoveId]>) {
      const state = startMatch('raja');
      stepGame(state, [makeInput(input), makeInput()]);
      expect(state.fighters[0].currentMove).toBe(move);
      const info = readChainLink(state.fighters[0]);
      expect(info).toEqual({ step: 1, tier: 'opener', isChained: false, isFinisher: false });
    }
  });

  it('counts links from the previous move and resets outside a chain', () => {
    expect(nextChainLink(null, undefined, 'light', false)).toBe(1);
    expect(nextChainLink('kick', 1, 'kick2', true)).toBe(2);
    expect(nextChainLink('kick2', 2, 'kickFinisher', true)).toBe(3);
    expect(nextChainLink('airLight', 1, 'airKick', true)).toBe(2);
    expect(nextChainLink('airKick', 2, 'airHeavy', true)).toBe(3);
    // Same move without a cancel is a fresh opener
    expect(nextChainLink('kick', 4, 'kick', false)).toBe(1);
    // Specials leave the chain, and nothing chains out of them
    expect(nextChainLink('kick2', 2, 'special1', true)).toBe(0);
    expect(nextChainLink('special1', 0, 'heavy', true)).toBe(1);
    // Missing counters fall back to what the move itself implies
    expect(nextChainLink('kick2', undefined, 'kickFinisher', true)).toBe(3);
  });

  it('infers a link from existing state when the counter is missing', () => {
    expect(inferChainStep('kickFinisher')).toBe(3);
    expect(inferChainStep('light3')).toBe(3);
    expect(inferChainStep('kick2')).toBe(2);
    expect(inferChainStep('light', 2)).toBe(2);
    expect(inferChainStep('crouchLight', 0, 2)).toBe(2);
    expect(inferChainStep('heavy')).toBe(1);
    expect(inferChainStep('super')).toBe(0);
    expect(inferChainStep(null)).toBe(0);
    expect(readChainLink({ state: 'attack', currentMove: 'kickFinisher' }).isFinisher).toBe(true);
  });

  it('ignores stale counters once the fighter stops attacking', () => {
    expect(readChainLink({ state: 'hitstun', currentMove: null, chainLink: 3 }).tier).toBe('none');
    expect(readChainLink({ state: 'idle', currentMove: 'kick2', chainLink: 2 }).step).toBe(0);
  });

  it('classifies enders only when they are chained into', () => {
    for (const move of ['heavy', 'crouchHeavy', 'sweep', 'forwardHeavy', 'airHeavy'] as MoveId[]) {
      expect(chainTierFor(move, 1)).toBe('opener');
      expect(chainTierFor(move, 2)).toBe('finisher');
    }
    expect(chainTierFor('forwardKick', 2)).toBe('link');
    expect(chainTierFor('special1', 2)).toBe('none');
  });

  it('keeps lone heavies plain and only accents quick openers', () => {
    expect(isChainOpener('kick', 'opener')).toBe(true);
    expect(isChainOpener('light', 'opener')).toBe(true);
    expect(isChainOpener('heavy', 'opener')).toBe(false);
    expect(isChainOpener('kick', 'link')).toBe(false);
    expect(isChainOpener(null, 'none')).toBe(false);
  });

  it('is never read by the simulation and stays out of the lockstep hash', () => {
    const plain = startMatch('yumi');
    const tampered = startMatch('yumi');
    const script: Record<number, Partial<InputState>> = { 1: A, 12: A, 30: Y, 80: X, 92: X, 104: Y };
    const strip = (s: GameState): string =>
      JSON.stringify(s, (key, value: unknown) => (key === 'chainLink' ? undefined : value));

    for (let frame = 1; frame <= 180; frame++) {
      tampered.fighters[0].chainLink = frame % 7;
      delete tampered.fighters[1].chainLink;
      stepGame(plain, [makeInput(script[frame]), makeInput()]);
      stepGame(tampered, [makeInput(script[frame]), makeInput()]);
      expect(hashSimState(tampered)).toBe(hashSimState(plain));
    }
    expect(strip(tampered)).toBe(strip(plain));
  });
});

describe('chain escalation', () => {
  it('maps steps and tiers onto rising levels', () => {
    expect(chainLevel(0, 'none')).toBe(0);
    expect(chainLevel(1, 'opener')).toBe(1);
    expect(chainLevel(2, 'link')).toBe(2);
    expect(chainLevel(5, 'link')).toBe(3);
    expect(chainLevel(2, 'finisher')).toBe(4);
  });

  it('never weakens any channel from one level to the next', () => {
    const keys = Object.keys(CHAIN_INTENSITY[0]) as ChainIntensityKey[];
    for (let i = 1; i < CHAIN_INTENSITY.length; i++) {
      for (const key of keys) {
        expect(CHAIN_INTENSITY[i][key], `${key} level ${i}`).toBeGreaterThanOrEqual(
          CHAIN_INTENSITY[i - 1][key],
        );
      }
    }
  });

  it('makes each step of a three-hit chain visibly stronger', () => {
    const one = getChainIntensity(1, 'opener');
    const two = getChainIntensity(2, 'link');
    const end = getChainIntensity(3, 'finisher');
    expect(one.sparkScale).toBe(1);
    for (const key of ['sparkScale', 'burstRadius', 'rings', 'rimAlpha', 'trailAlpha'] as const) {
      expect(two[key]).toBeGreaterThan(one[key]);
      expect(end[key]).toBeGreaterThan(two[key]);
    }
  });

  it('caps the combined spark size without ever shrinking combo heat', () => {
    expect(combineSparkScale(1, 1)).toBe(1);
    expect(combineSparkScale(1, 1.45)).toBeCloseTo(1.45);
    expect(combineSparkScale(2, 1.45)).toBe(MAX_SPARK_SCALE);
    expect(combineSparkScale(2.5, 1.45)).toBe(2.5);
  });

  it('grows finishers with the length of the string, within limits', () => {
    expect(chainFinisherPower(2)).toBeLessThan(chainFinisherPower(3));
    expect(chainFinisherPower(3)).toBe(1);
    expect(chainFinisherPower(4)).toBeGreaterThan(1);
    expect(chainFinisherPower(40)).toBeCloseTo(chainFinisherPower(4));
  });

  it('lights links softly, finishers brighter, and openers not at all', () => {
    expect(getChainLightSpec('none')).toBeNull();
    expect(getChainLightSpec('opener')).toBeNull();
    const link = getChainLightSpec('link')!;
    const finisher = getChainLightSpec('finisher')!;
    expect(finisher.radius).toBeGreaterThan(link.radius);
    expect(finisher.intensity).toBeGreaterThan(link.intensity);
    expect(finisher.intensity).toBeLessThan(1);
    // The event supplies the fighter's own accent
    expect(link.color).toBeNull();
    expect(finisher.color).toBeNull();
  });
});

const ALL_STYLES: ChainStyle[] = [
  'cross', 'highKick', 'spinKick', 'lowJab', 'knee', 'hook', 'cleave', 'rising', 'overhead',
  'whirl', 'flip', 'smash', 'reap', 'spike',
];
const TIMING = { startup: 8, active: 4, totalFrames: 26 };

describe('chain choreography', () => {
  it('gives the three hits of A > A > Y different motions for every fighter', () => {
    for (const id of ROSTER_ORDER) {
      const styles = [
        getChainStyle(id, 'kick', 'opener'),
        getChainStyle(id, 'kick2', 'link'),
        getChainStyle(id, 'kickFinisher', 'finisher'),
      ];
      expect(new Set(styles).size).toBe(3);
      const spin = getChainArc(id, 'kick2', 2, 'link');
      const ender = getChainArc(id, 'kickFinisher', 3, 'finisher');
      expect(ender.rx).toBeGreaterThan(spin.rx);
      expect(ender.ry).toBeGreaterThan(spin.ry);
    }
  });

  it('varies the A > A > Y ender across the roster', () => {
    const looks = ROSTER_ORDER.map((id) => {
      const frame = getChainSpriteFrame(id, 'kickFinisher', 'finisher', { ...TIMING, moveFrame: 8 });
      expect(frame).not.toBeNull();
      expect(frame!.frameIndex).toBeGreaterThanOrEqual(0);
      expect(frame!.frameIndex).toBeLessThan(4);
      return `${getChainStyle(id, 'kickFinisher', 'finisher')}:${frame!.sheet}:${frame!.frameIndex}`;
    });
    expect(new Set(looks).size).toBeGreaterThanOrEqual(5);
  });

  it('leaves sprite frames alone outside signature enders and late recovery', () => {
    const at = (moveFrame: number) => ({ ...TIMING, moveFrame });
    expect(getChainSpriteFrame('kael', 'kick2', 'link', at(8))).toBeNull();
    expect(getChainSpriteFrame('kael', 'heavy', 'finisher', at(8))).toBeNull();
    expect(getChainSpriteFrame('kael', 'kickFinisher', 'finisher', at(25))).toBeNull();
  });

  it('alternates repeated cross links so strings do not look looped', () => {
    const second = getChainArc('kael', 'light2', 2, 'link');
    const third = getChainArc('kael', 'light2', 3, 'link');
    expect(Math.sign(third.from)).toBe(-Math.sign(second.from));
    expect(Math.sign(third.to)).toBe(-Math.sign(second.to));
  });

  it('peaks on the first active frame, stays finite, and settles back to neutral', () => {
    for (const style of ALL_STYLES) {
      const strike = sampleChainPose(style, { ...TIMING, moveFrame: TIMING.startup });
      expect(strike.offsetX, style).toBeGreaterThan(12);
      for (let mf = 0; mf <= TIMING.totalFrames; mf++) {
        const p = sampleChainPose(style, { ...TIMING, moveFrame: mf });
        for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(p.scaleX), `${style} f${mf}`).toBeGreaterThan(0.3);
        expect(Math.abs(p.scaleX)).toBeLessThan(1.3);
        expect(p.scaleY).toBeGreaterThan(0.8);
        if (mf >= TIMING.startup) expect(p.offsetX).toBeLessThanOrEqual(strike.offsetX);
      }
      const end = sampleChainPose(style, { ...TIMING, moveFrame: TIMING.totalFrames });
      expect(end.offsetX).toBeCloseTo(0);
      expect(end.offsetY).toBeCloseTo(0);
      expect(end.rotate).toBeCloseTo(0);
      expect(end.scaleX).toBeCloseTo(1);
    }
  });

  it('turns spin kicks around and somersaults the flip ender during startup', () => {
    const mid = { ...TIMING, moveFrame: 4 };
    expect(sampleChainPose('spinKick', mid).scaleX).toBeLessThan(0);
    expect(sampleChainPose('whirl', mid).scaleX).toBeLessThan(0);
    expect(sampleChainPose('flip', mid).rotate).toBeCloseTo(Math.PI);
    expect(sampleChainPose('cross', mid).scaleX).toBeGreaterThan(0);
    // Both face the opponent again when the hit comes out
    const hit = { ...TIMING, moveFrame: 8 };
    expect(sampleChainPose('whirl', hit).scaleX).toBeGreaterThan(1);
    expect(Math.abs(sampleChainPose('flip', hit).rotate)).toBeLessThan(0.5);
  });

  it('lifts rising and whirling enders off the floor', () => {
    const hit = { ...TIMING, moveFrame: 8 };
    expect(sampleChainPose('rising', hit).offsetY).toBeLessThan(-20);
    expect(sampleChainPose('whirl', hit).offsetY).toBeLessThan(-20);
  });
});

describe('chain callout', () => {
  it('names target combo enders and keeps every name short', () => {
    for (const def of FIGHTER_LIST) {
      for (const id of ['kickFinisher', 'light3'] as const) {
        const name = def.moves[id].displayName;
        const text = getChainCalloutText(id, 'finisher', name);
        expect(text).toBe(`${name}!`);
        expect(text.length).toBeLessThanOrEqual(CHAIN_CALLOUT_MAX_CHARS);
      }
    }
  });

  it('uses the generic callout for gatling enders and unusable names', () => {
    expect(getChainCalloutText('heavy', 'finisher', 'EMBER STRAIGHT')).toBe(CHAIN_CALLOUT_FALLBACK);
    expect(getChainCalloutText('kickFinisher', 'finisher', '  ')).toBe(CHAIN_CALLOUT_FALLBACK);
    expect(getChainCalloutText('kickFinisher', 'finisher', 'X'.repeat(40))).toBe(
      CHAIN_CALLOUT_FALLBACK,
    );
    expect(getChainCalloutText('light3', 'finisher', 'Snap Hook!')).toBe('SNAP HOOK!');
  });

  it('stays quiet for openers, links and non-chain moves', () => {
    expect(getChainCalloutText('kick', 'opener', 'ROUNDHOUSE KICK')).toBe('');
    expect(getChainCalloutText('kick2', 'link', 'SPINNING BACK KICK')).toBe('');
    expect(getChainCalloutText(null, 'none', '')).toBe('');
  });

  it('seats the badge above the fighters without covering the hit count or damage', () => {
    const width = chainBadgeWidth(190, 5);
    for (const textScale of [1, 1.2, 1.4]) {
      for (const tier of COMBO_INTENSITY_TABLE) {
        // Resting footprint of the combo counter
        const counterY = Math.round(166 + (textScale - 1) * 60);
        const counterScale = tier.comboBadgeScale * textScale;
        const bottom = counterY + (tier.label ? 36 : 22) * counterScale;
        const layout = chainBadgeLayout(bottom, width, CHAIN_BADGE_HEIGHT, textScale, STAGE_WIDTH);
        const half = (CHAIN_BADGE_HEIGHT * layout.scale) / 2;
        expect(layout.y + half).toBeLessThanOrEqual(CHAIN_BADGE_MAX_BOTTOM + 0.001);
        expect(layout.y - half).toBeGreaterThan(counterY + 17 * counterScale);
        expect(width * layout.scale).toBeLessThanOrEqual(STAGE_WIDTH * 0.34 + 0.001);
      }
    }
  });

  it('pops in, holds, then fades out', () => {
    expect(chainBadgePop(0, false)).toBeGreaterThan(1.2);
    expect(chainBadgePop(8, false)).toBe(1);
    expect(chainBadgePop(0, true)).toBe(1);
    expect(chainBadgeAlpha(0)).toBe(1);
    expect(chainBadgeAlpha(CHAIN_BADGE_LIFE - 2)).toBeLessThan(0.5);
    expect(chainBadgeAlpha(CHAIN_BADGE_LIFE)).toBe(0);
  });
});

interface RecordedCall {
  name: string;
  args: unknown[];
}

/** Canvas stand-in that records calls and rejects values a real context would choke on. */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(props, {
    get:
      (_target, name) =>
      (...args: unknown[]) => {
        for (const a of args) {
          if (typeof a === 'number') expect(Number.isFinite(a), String(name)).toBe(true);
        }
        if (name === 'arc') expect(args[2] as number).toBeGreaterThanOrEqual(0);
        if (name === 'ellipse') {
          expect(args[2] as number).toBeGreaterThanOrEqual(0);
          expect(args[3] as number).toBeGreaterThanOrEqual(0);
        }
        calls.push({ name: String(name), args });
      },
    set: (target, name, value: unknown) => {
      if (name === 'globalAlpha') {
        expect(value as number).toBeGreaterThanOrEqual(0);
        expect(value as number).toBeLessThanOrEqual(1);
      }
      target[String(name)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function count(calls: RecordedCall[], name: string): number {
  return calls.filter((c) => c.name === name).length;
}

describe('chain effects drawing', () => {
  const fighterAt = (fighterId: FighterId) => ({
    playerIndex: 0 as const,
    fighterId,
    moveStartFrame: 10,
    x: 400,
    y: 476,
    facing: 1 as const,
  });

  it('draws every fighter and link cleanly over its whole life', () => {
    const cases: Array<[MoveId, number, 'opener' | 'link' | 'finisher']> = [
      ['kick', 1, 'opener'],
      ['kick2', 2, 'link'],
      ['light2', 2, 'link'],
      ['kickFinisher', 3, 'finisher'],
      ['heavy', 3, 'finisher'],
      ['sweep', 4, 'finisher'],
    ];
    for (const id of ROSTER_ORDER) {
      for (const [move, step, tier] of cases) {
        const arc = createChainArc(fighterAt(id), move, step, tier, '#facc15', '#fbbf24');
        const { ctx, calls } = recordingContext();
        for (; arc.age <= arc.maxAge; arc.age++) {
          drawChainArc(ctx, arc, 'back');
          drawChainArc(ctx, arc, 'front');
        }
        expect(count(calls, 'fill'), `${id} ${move}`).toBeGreaterThan(0);
        expect(count(calls, 'save')).toBe(count(calls, 'restore'));
      }
    }
 }, 20000);

  it('passes spinning arcs behind the body but keeps flat arcs in front', () => {
    const spin = createChainArc(fighterAt('kael'), 'kick2', 2, 'link', '#facc15', '#fbbf24');
    const flat = createChainArc(fighterAt('kael'), 'light2', 2, 'link', '#facc15', '#fbbf24');
    const behindSpin = recordingContext();
    const behindFlat = recordingContext();
    drawChainArc(behindSpin.ctx, spin, 'back');
    drawChainArc(behindFlat.ctx, flat, 'back');
    expect(count(behindSpin.calls, 'fill')).toBeGreaterThan(0);
    expect(behindFlat.calls).toHaveLength(0);
  });

  it('shows a wide arc on the contact frame so hitstop holds a readable strike', () => {
    const start = chainArcSweep(0);
    expect(start.tail).toBe(0);
    expect(start.head).toBeGreaterThan(0.4);
    let prev = start;
    for (let p = 0.05; p <= 1; p += 0.05) {
      const s = chainArcSweep(p);
      expect(s.head).toBeGreaterThanOrEqual(prev.head);
      expect(s.tail).toBeGreaterThanOrEqual(prev.tail);
      expect(s.tail).toBeLessThanOrEqual(s.head);
      prev = s;
    }
  });

  it('adds shock rings and a floor ring only on finishers', () => {
    const glows = new GlowSpriteCache(8, () => ({ getContext: () => null }) as unknown as HTMLCanvasElement);
    const link = recordingContext();
    const finisher = recordingContext();
    drawChainBurst(link.ctx, createChainBurst(420, 380, 1, 2, 'link', '#facc15', '#fbbf24'), glows);
    drawChainBurst(
      finisher.ctx,
      createChainBurst(420, 380, 1, 3, 'finisher', '#facc15', '#fbbf24'),
      glows,
    );
    expect(count(link.calls, 'arc')).toBe(1);
    expect(count(link.calls, 'ellipse')).toBe(0);
    expect(count(finisher.calls, 'arc')).toBeGreaterThan(1);
    expect(count(finisher.calls, 'ellipse')).toBe(1);
  });

  it('draws the badge once and nothing after it expires', () => {
    const live = recordingContext();
    const done = recordingContext();
    const badge = { text: 'BLAZE CRESCENT!', step: 3, color: '#facc15', age: 0 };
    drawChainBadge(live.ctx, badge, 0, 34, 220, 1, 180, false);
    drawChainBadge(done.ctx, { ...badge, age: CHAIN_BADGE_LIFE }, 1, 926, 220, 1, 180, false);
    expect(count(live.calls, 'fillText')).toBe(1);
    expect(done.calls).toHaveLength(0);
  });

  it('bounds effect lists by dropping the oldest entry', () => {
    const items = [1, 2, 3];
    pushBounded(items, 4, 3);
    expect(items).toEqual([2, 3, 4]);
    pushBounded(items, 5, 8);
    expect(items).toEqual([2, 3, 4, 5]);
  });
});
