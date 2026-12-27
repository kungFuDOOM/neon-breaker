// Regular chain / target combo presentation: which link of a chain a fighter is on, whether that
// link is an ender, and the escalating choreography (pose, arc, trail, light, callout) it earns.
//
// Pure and deterministic. The only thing the simulation stores is the optional `chainLink` counter
// on the fighter, which nothing in the simulation ever reads back: it exists for the renderer.

import type { FighterId, FighterState, MoveId, SpriteSheetKey } from './types';

// ---------------------------------------------------------------------------
// Link tracking
// ---------------------------------------------------------------------------

/** Normals that can open, continue or end a regular chain. */
const CHAIN_MOVES: ReadonlySet<MoveId> = new Set<MoveId>([
  'light',
  'light2',
  'light3',
  'crouchLight',
  'kick',
  'kick2',
  'kickFinisher',
  'heavy',
  'crouchHeavy',
  'sweep',
  'forwardLight',
  'forwardKick',
  'forwardHeavy',
  'jumpAttack',
  'airLight',
  'airKick',
  'airHeavy',
]);

/** Normals that end a chain when they are reached by cancelling another normal. */
const CHAIN_ENDERS: ReadonlySet<MoveId> = new Set<MoveId>([
  'light3',
  'kickFinisher',
  'heavy',
  'crouchHeavy',
  'sweep',
  'forwardLight',
  'forwardHeavy',
  'airHeavy',
]);

/** Dedicated target combo enders, announced by their own move name. */
const TARGET_COMBO_ENDERS: ReadonlySet<MoveId> = new Set<MoveId>(['light3', 'kickFinisher']);

/** Quick normals that read as "step 1" once they connect. Lone heavies keep their plain look. */
const CHAIN_OPENERS: ReadonlySet<MoveId> = new Set<MoveId>([
  'light',
  'crouchLight',
  'kick',
  'airLight',
]);

export type ChainTier = 'none' | 'opener' | 'link' | 'finisher';

export interface ChainLinkInfo {
  /** 1 for the first hit of a chain, 2 for the second, 3 and up after that. 0 = not a chain move. */
  step: number;
  tier: ChainTier;
  /** True when this move was cancelled into from another normal. */
  isChained: boolean;
  /** True when this move is chained and ends the string. */
  isFinisher: boolean;
}

export function isChainMove(moveId: MoveId | null | undefined): boolean {
  return moveId != null && CHAIN_MOVES.has(moveId);
}

/** Lowest link index a move can represent when no tracked counter is available. */
export function inferChainStep(
  moveId: MoveId | null,
  lightChainCount = 0,
  crouchLightChainCount = 0,
): number {
  switch (moveId) {
    case 'kickFinisher':
    case 'light3':
      return 3;
    case 'kick2':
    case 'light2':
      return 2;
    case 'light':
      return Math.max(1, lightChainCount);
    case 'crouchLight':
      return Math.max(1, crouchLightChainCount);
    default:
      return isChainMove(moveId) ? 1 : 0;
  }
}

/** Link index of a move that is about to start, given the move it replaces. */
export function nextChainLink(
  prevMove: MoveId | null,
  prevLink: number | undefined,
  moveId: MoveId,
  isCancel: boolean,
): number {
  if (!isChainMove(moveId)) return 0;
  if (!isCancel || !isChainMove(prevMove)) return 1;
  return Math.max(1, prevLink ?? inferChainStep(prevMove)) + 1;
}

export function chainTierFor(moveId: MoveId | null, step: number): ChainTier {
  if (!isChainMove(moveId) || step <= 0) return 'none';
  if (step === 1) return 'opener';
  return CHAIN_ENDERS.has(moveId as MoveId) ? 'finisher' : 'link';
}

type ChainFighter = Pick<FighterState, 'state' | 'currentMove'> &
  Partial<Pick<FighterState, 'chainLink' | 'lightChainCount' | 'crouchLightChainCount'>>;

/** Chain link the fighter's current attack represents. */
export function readChainLink(fighter: ChainFighter): ChainLinkInfo {
  const moveId = fighter.state === 'attack' ? fighter.currentMove : null;
  const step = isChainMove(moveId)
    ? fighter.chainLink ||
      inferChainStep(moveId, fighter.lightChainCount, fighter.crouchLightChainCount)
    : 0;
  const tier = chainTierFor(moveId, step);
  return {
    step,
    tier,
    isChained: tier === 'link' || tier === 'finisher',
    isFinisher: tier === 'finisher',
  };
}

/** True when a first hit should pick up the light "step 1" accent after it connects. */
export function isChainOpener(moveId: MoveId | null, tier: ChainTier): boolean {
  return tier === 'opener' && moveId !== null && CHAIN_OPENERS.has(moveId);
}

// ---------------------------------------------------------------------------
// Escalation
// ---------------------------------------------------------------------------

export interface ChainIntensity {
  /** Multiplier on the hit spark size. */
  sparkScale: number;
  /** Multiplier on the arc size. */
  arcScale: number;
  /** Stacked color layers in the motion arc. */
  arcLayers: number;
  /** Ticks the arc stays on screen. It keeps sweeping through hitstop. */
  arcLife: number;
  /** Expanding shock rings on impact. */
  rings: number;
  /** Impact burst radius in world pixels. */
  burstRadius: number;
  /** Ticks the impact burst stays on screen. */
  burstLife: number;
  /** Tapered rays in the impact burst. */
  rays: number;
  /** Afterimage opacity and lifetime in ticks. */
  trailAlpha: number;
  trailLife: number;
  /** Fighter-colored rim around the body while striking, 0..1. */
  rimAlpha: number;
  /** Extra camera zoom punched in on hit. */
  cameraPunch: number;
}

export type ChainIntensityKey = keyof ChainIntensity;

/** Indexed by escalation level: 0 none, 1 opener, 2 second link, 3 later links, 4 finisher. */
export const CHAIN_INTENSITY: readonly Readonly<ChainIntensity>[] = Object.freeze([
  Object.freeze({
    sparkScale: 1, arcScale: 0, arcLayers: 0, arcLife: 0, rings: 0, burstRadius: 0, burstLife: 0,
    rays: 0, trailAlpha: 0, trailLife: 0, rimAlpha: 0, cameraPunch: 0,
  }),
  Object.freeze({
    sparkScale: 1, arcScale: 0.8, arcLayers: 2, arcLife: 8, rings: 0, burstRadius: 0, burstLife: 0,
    rays: 0, trailAlpha: 0, trailLife: 0, rimAlpha: 0, cameraPunch: 0,
  }),
  Object.freeze({
    sparkScale: 1.16, arcScale: 1, arcLayers: 3, arcLife: 14, rings: 1, burstRadius: 46, burstLife: 12,
    rays: 4, trailAlpha: 0.4, trailLife: 7, rimAlpha: 0.34, cameraPunch: 0.006,
  }),
  Object.freeze({
    sparkScale: 1.26, arcScale: 1.06, arcLayers: 3, arcLife: 15, rings: 1, burstRadius: 54, burstLife: 13,
    rays: 6, trailAlpha: 0.46, trailLife: 8, rimAlpha: 0.42, cameraPunch: 0.01,
  }),
  Object.freeze({
    sparkScale: 1.45, arcScale: 1.14, arcLayers: 4, arcLife: 22, rings: 2, burstRadius: 92, burstLife: 20,
    rays: 10, trailAlpha: 0.62, trailLife: 13, rimAlpha: 0.7, cameraPunch: 0.024,
  }),
]);

export function chainLevel(step: number, tier: ChainTier): 0 | 1 | 2 | 3 | 4 {
  switch (tier) {
    case 'none':
      return 0;
    case 'opener':
      return 1;
    case 'link':
      return step >= 3 ? 3 : 2;
    case 'finisher':
      return 4;
  }
}

export function getChainIntensity(step: number, tier: ChainTier): Readonly<ChainIntensity> {
  return CHAIN_INTENSITY[chainLevel(step, tier)];
}

/** Finishers grow with the string behind them: a two-hit ender is smaller than a full route. */
export function chainFinisherPower(step: number): number {
  return Math.max(0.88, Math.min(1.12, 1 + (step - 3) * 0.12));
}

/** Largest hit spark multiplier once combo heat and chain escalation are combined. */
export const MAX_SPARK_SCALE = 2.2;

export function combineSparkScale(comboScale: number, chainScale: number): number {
  return Math.max(comboScale, Math.min(MAX_SPARK_SCALE, comboScale * chainScale));
}

// ---------------------------------------------------------------------------
// Choreography
// ---------------------------------------------------------------------------

export interface ChainPose {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  rotate: number;
}

/** Sweep of the limb or weapon around the body, in facing space (0 = forward, -PI/2 = up). */
export interface ChainArcShape {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tilt: number;
  from: number;
  to: number;
  /** Ribbon thickness at the head as a fraction of the radius. */
  width: number;
  /** Orbits the body: the part before 2*PI passes behind the fighter. */
  orbit?: boolean;
}

export type ChainStyle =
  | 'snap'
  | 'cross'
  | 'highKick'
  | 'spinKick'
  | 'lowJab'
  | 'knee'
  | 'hook'
  | 'cleave'
  | 'rising'
  | 'overhead'
  | 'whirl'
  | 'flip'
  | 'smash'
  | 'reap'
  | 'spike';

interface StyleSpec {
  windup: ChainPose;
  strike: ChainPose;
  /** Full turns around the vertical axis during startup. */
  turns?: number;
  /** Full somersault around the chest during startup. */
  somersault?: boolean;
  arc: ChainArcShape;
}

function pose(
  offsetX: number,
  offsetY: number,
  scaleX: number,
  scaleY: number,
  skewX: number,
  rotate: number,
): ChainPose {
  return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
}

const PI = Math.PI;

/** Positive rotation and negative skew both lean toward the opponent. */
const STYLES: Readonly<Record<ChainStyle, StyleSpec>> = {
  // Step 1: short snap, only drawn once the hit connects.
  snap: {
    windup: pose(0, 0, 1, 1, 0, 0),
    strike: pose(0, 0, 1, 1, 0, 0),
    arc: { cx: 34, cy: -100, rx: 66, ry: 48, tilt: 0, from: -0.9, to: 0.7, width: 0.2 },
  },

  // Links
  cross: {
    windup: pose(-8, 0, 1.02, 0.98, 0.1, -0.06),
    strike: pose(20, 0, 1.03, 0.975, -0.16, 0.06),
    arc: { cx: 24, cy: -106, rx: 88, ry: 62, tilt: 0.35, from: -1.95, to: 0.95, width: 0.26 },
  },
  highKick: {
    windup: pose(-8, 2, 1.02, 0.98, 0.08, -0.04),
    strike: pose(19, -5, 0.985, 1.025, -0.08, -0.1),
    arc: { cx: 22, cy: -112, rx: 92, ry: 90, tilt: 0, from: 1.15, to: -1.35, width: 0.26 },
  },
  spinKick: {
    windup: pose(-2, -8, 0.99, 1.015, 0.04, -0.05),
    strike: pose(23, -10, 1.025, 0.99, -0.09, -0.13),
    turns: 1,
    arc: {
      cx: 8, cy: -134, rx: 116, ry: 36, tilt: -0.14, from: PI * 0.95, to: PI * 2.6, width: 0.3, orbit: true,
    },
  },
  lowJab: {
    windup: pose(-7, 2, 1.02, 0.98, 0.08, 0),
    strike: pose(19, 2, 1.03, 0.975, -0.14, 0.03),
    arc: { cx: 20, cy: -32, rx: 100, ry: 30, tilt: 0, from: -1.5, to: 1, width: 0.32 },
  },
  knee: {
    windup: pose(-8, 2, 1.02, 0.98, 0.1, -0.05),
    strike: pose(25, -11, 0.985, 1.025, -0.14, 0.05),
    arc: { cx: 28, cy: -96, rx: 84, ry: 70, tilt: 0, from: 1.3, to: -0.95, width: 0.28 },
  },

  // Finishers
  hook: {
    windup: pose(-12, 3, 1.025, 0.975, 0.14, -0.11),
    strike: pose(27, -12, 1.025, 1.015, -0.12, -0.17),
    arc: { cx: 20, cy: -114, rx: 110, ry: 104, tilt: -0.2, from: 1.3, to: -2.1, width: 0.3 },
  },
  cleave: {
    windup: pose(-15, 0, 1.02, 0.98, 0.17, -0.15),
    strike: pose(33, -2, 1.03, 0.975, -0.2, 0.09),
    arc: { cx: 12, cy: -100, rx: 152, ry: 60, tilt: 0.16, from: -2.5, to: 1.25, width: 0.32 },
  },
  rising: {
    windup: pose(-10, 6, 1.03, 0.97, 0.08, -0.07),
    strike: pose(22, -36, 0.975, 1.03, -0.08, -0.13),
    arc: { cx: 18, cy: -116, rx: 118, ry: 134, tilt: 0, from: 1.4, to: -2.15, width: 0.32 },
  },
  overhead: {
    windup: pose(-12, -30, 0.975, 1.03, 0.06, -0.28),
    strike: pose(30, -3, 1.03, 0.975, -0.13, 0.18),
    arc: { cx: 14, cy: -112, rx: 130, ry: 126, tilt: 0, from: -2.75, to: 1.2, width: 0.32 },
  },
  whirl: {
    windup: pose(-4, -20, 0.985, 1.02, 0, -0.1),
    strike: pose(28, -24, 1.03, 1.01, -0.1, -0.2),
    turns: 1,
    arc: {
      cx: 6, cy: -132, rx: 146, ry: 50, tilt: -0.2, from: PI * 0.62, to: PI * 2.62, width: 0.36, orbit: true,
    },
  },
  flip: {
    windup: pose(2, -30, 0.985, 1.015, 0, 0),
    strike: pose(24, -12, 1.025, 1.01, -0.08, 0.12),
    somersault: true,
    arc: { cx: 14, cy: -104, rx: 124, ry: 122, tilt: 0, from: -3, to: 1.2, width: 0.3 },
  },
  smash: {
    windup: pose(-16, 1, 1.02, 0.98, 0.18, -0.12),
    strike: pose(36, -2, 1.03, 0.975, -0.2, 0.06),
    arc: { cx: 16, cy: -90, rx: 154, ry: 72, tilt: 0, from: -1.75, to: 1.45, width: 0.38 },
  },
  reap: {
    windup: pose(-4, 3, 1.025, 0.975, 0.04, 0),
    strike: pose(24, 3, 1.03, 0.975, -0.12, 0.02),
    turns: 1,
    arc: {
      cx: 4, cy: -24, rx: 150, ry: 28, tilt: 0, from: PI * 0.75, to: PI * 2.6, width: 0.42, orbit: true,
    },
  },
  spike: {
    windup: pose(-8, -10, 0.98, 1.025, 0.04, -0.38),
    strike: pose(20, 4, 1.025, 1.01, -0.08, 0.3),
    arc: { cx: 16, cy: -88, rx: 114, ry: 116, tilt: 0, from: -2.5, to: 1.45, width: 0.32 },
  },
};

interface SpriteFrameRef {
  sheet: SpriteSheetKey;
  frameIndex: number;
}

interface KickFinisherSpec {
  style: ChainStyle;
  windup: SpriteFrameRef;
  strike: SpriteFrameRef;
}

const attacks = (frameIndex: number): SpriteFrameRef => ({ sheet: 'attacks', frameIndex });
const specials = (frameIndex: number): SpriteFrameRef => ({ sheet: 'specials', frameIndex });

/** A > A > Y is every fighter's signature string, so each one ends it in their own way. */
const KICK_FINISHERS: Readonly<Record<FighterId, KickFinisherSpec>> = {
  kael: { style: 'rising', windup: attacks(3), strike: specials(1) },
  yumi: { style: 'overhead', windup: specials(1), strike: attacks(1) },
  gaius: { style: 'overhead', windup: specials(2), strike: specials(1) },
  nyx: { style: 'whirl', windup: specials(2), strike: attacks(2) },
  kage: { style: 'flip', windup: specials(2), strike: specials(2) },
  raja: { style: 'whirl', windup: specials(1), strike: attacks(2) },
  kurogane: { style: 'overhead', windup: specials(2), strike: specials(0) },
  volt: { style: 'smash', windup: specials(2), strike: specials(1) },
  hana: { style: 'cleave', windup: specials(2), strike: attacks(3) },
  rexx: { style: 'rising', windup: specials(0), strike: specials(1) },
};

export function getChainStyle(fighterId: FighterId, moveId: MoveId, tier: ChainTier): ChainStyle {
  if (tier === 'finisher') {
    switch (moveId) {
      case 'kickFinisher':
        return KICK_FINISHERS[fighterId].style;
      case 'light3':
        return 'hook';
      case 'crouchHeavy':
        return 'rising';
      case 'sweep':
        return 'reap';
      case 'forwardLight':
        return 'overhead';
      case 'forwardHeavy':
        return 'smash';
      case 'airHeavy':
        return 'spike';
      default:
        return 'cleave';
    }
  }
  if (tier === 'link') {
    switch (moveId) {
      case 'kick2':
      case 'airKick':
        return 'spinKick';
      case 'kick':
        return 'highKick';
      case 'crouchLight':
        return 'lowJab';
      case 'forwardKick':
        return 'knee';
      default:
        return 'cross';
    }
  }
  return 'snap';
}

/** Longer weapons and heavier limbs sweep a wider arc. */
const ARC_REACH: Readonly<Record<FighterId, number>> = {
  kael: 1,
  yumi: 1.04,
  gaius: 1.05,
  nyx: 1,
  kage: 0.98,
  raja: 1.02,
  kurogane: 1.12,
  volt: 1.04,
  hana: 1.14,
  rexx: 1.06,
};

/** Arc for a chain hit. Repeated cross links alternate direction, so strings never look looped. */
export function getChainArc(
  fighterId: FighterId,
  moveId: MoveId,
  step: number,
  tier: ChainTier,
): ChainArcShape {
  const style = getChainStyle(fighterId, moveId, tier);
  const base = STYLES[style].arc;
  const scale =
    getChainIntensity(step, tier).arcScale *
    ARC_REACH[fighterId] *
    (tier === 'finisher' ? chainFinisherPower(step) : 1);
  const mirrored = style === 'cross' && step % 2 === 1;
  const kickOpener = style === 'snap' && moveId === 'kick';
  const low = style === 'snap' && moveId === 'crouchLight';
  return {
    ...base,
    cy: low ? -30 : kickOpener ? -124 : base.cy,
    rx: base.rx * scale,
    ry: base.ry * scale * (low ? 0.5 : 1),
    tilt: mirrored ? -base.tilt : base.tilt,
    from: mirrored || kickOpener ? -base.from : base.from,
    to: mirrored || kickOpener ? -base.to : base.to,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const CHEST_HEIGHT = 92;
/** Narrowest the sprite gets mid-turn, so a spin never collapses to a line. */
const MIN_TURN_WIDTH = 0.34;
/** Share of the strike pose left when recovery takes over. */
const STRIKE_CARRY = 0.7;

export interface ChainTiming {
  moveFrame: number;
  startup: number;
  active: number;
  totalFrames: number;
}

/** Blends neutral toward `key` by `k`. */
function blendPose(key: ChainPose, k: number): ChainPose {
  return {
    offsetX: key.offsetX * k,
    offsetY: key.offsetY * k,
    scaleX: 1 + (key.scaleX - 1) * k,
    scaleY: 1 + (key.scaleY - 1) * k,
    skewX: key.skewX * k,
    rotate: key.rotate * k,
  };
}

/**
 * Body transform for a chained hit: quick load-up (with a spin or somersault where the move has
 * one), a full-extension strike on the first active frame so it is what hitstop holds on screen,
 * then an eased return to neutral.
 */
export function sampleChainPose(style: ChainStyle, timing: ChainTiming): ChainPose {
  const spec = STYLES[style];
  const startup = Math.max(1, timing.startup);
  const active = Math.max(1, timing.active);
  const total = Math.max(startup + active + 1, timing.totalFrames);
  const mf = Math.max(0, timing.moveFrame);

  if (mf < startup) {
    const u = mf / startup;
    const load = clamp01((mf + 1) / Math.max(1, startup * 0.6));
    const out = blendPose(spec.windup, load * (2 - load));
    if (spec.turns) {
      const c = Math.cos(u * PI * 2 * spec.turns);
      out.scaleX *= (c < 0 ? -1 : 1) * Math.max(MIN_TURN_WIDTH, Math.abs(c));
    }
    if (spec.somersault) {
      const a = u * PI * 2;
      out.rotate += a;
      // Pivot around the chest rather than the feet
      out.offsetX -= CHEST_HEIGHT * Math.sin(a);
      out.offsetY -= CHEST_HEIGHT * (1 - Math.cos(a));
    }
    return out;
  }

  if (mf < startup + active) {
    return blendPose(spec.strike, 1 - (1 - STRIKE_CARRY) * ((mf - startup) / active));
  }

  const p = clamp01((mf - startup - active) / (total - startup - active));
  return blendPose(spec.strike, STRIKE_CARRY * (1 - p) * (1 - p));
}

/** Forward lean (kicks lean back) a first hit picks up once it connects. */
export function chainOpenerLean(moveId: MoveId | null): number {
  return moveId === 'kick' ? -0.035 : 0.03;
}

/** Ticks after the active frames before a finisher drops back to the move's own sprite. */
const STRIKE_FRAME_HOLD = 6;

/** Sprite to show for a signature finisher, or null to use the move's regular animation. */
export function getChainSpriteFrame(
  fighterId: FighterId,
  moveId: MoveId,
  tier: ChainTier,
  timing: ChainTiming,
): Readonly<SpriteFrameRef> | null {
  if (tier !== 'finisher' || moveId !== 'kickFinisher') return null;
  const spec = KICK_FINISHERS[fighterId];
  if (timing.moveFrame < timing.startup) return spec.windup;
  if (timing.moveFrame < timing.startup + timing.active + STRIKE_FRAME_HOLD) return spec.strike;
  return null;
}

// ---------------------------------------------------------------------------
// Callout
// ---------------------------------------------------------------------------

export const CHAIN_CALLOUT_FALLBACK = 'CHAIN FINISH!';
export const CHAIN_CALLOUT_MAX_CHARS = 20;

/** Badge text for a finisher that landed, or '' for anything that should stay quiet. */
export function getChainCalloutText(
  moveId: MoveId | null,
  tier: ChainTier,
  displayName: string,
): string {
  if (tier !== 'finisher' || moveId === null) return '';
  const name = displayName.trim().toUpperCase();
  if (!TARGET_COMBO_ENDERS.has(moveId) || name.length === 0) return CHAIN_CALLOUT_FALLBACK;
  const text = `${name.replace(/!+$/, '')}!`;
  return text.length <= CHAIN_CALLOUT_MAX_CHARS ? text : CHAIN_CALLOUT_FALLBACK;
}
