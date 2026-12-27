// Deterministic multi-phase throw choreography for all 10 fighters.
//
// Pure logic: no DOM, no canvas, no randomness, zero per-frame allocations when reusing
// sample structs. Drives synchronized attacker & victim poses, facing-relative transforms,
// torso-centered victim rotations, trailing motion ghosts, clone descriptors, camera framing,
// and mid-throw beat cues.
//
// Timeline convention:
//   - Frame 0..6 (THROW_TECH_WINDOW_CANONICAL = 7): Phase 0 ("clinch"), techable window.
//     Attacker stays grounded (y = 0) and victim starts at relX = 50, relY = 0 to match
//     grab connect placement with zero visual pop.
//   - Frame 7..duration-1: Untechable multi-phase choreography (setup -> apex -> slam).
//     All throws finish with the victim in front of the attacker (+attacker.facing) at
//     choreo.slamOffsetX (66..82) near ground level for seamless transition into knockdown.

import type { FighterId, SpriteSheetKey, VfxEventType } from './types';
import { getGroundedKnockdownFrameIndex } from './victoryEmote';

export const THROW_TECH_WINDOW_CANONICAL = 7;

/** Torso-center vertical pivot (px above feet) for clean aerial flips and inversions. */
export const THROW_TORSO_PIVOT_Y = -96;

/** Hard safety bounds for every sampled throw transform. */
export const THROW_BODY_LIMITS = {
  attackerOffsetX: 84,
  attackerOffsetY: 110,
  attackerRotate: Math.PI * 3.5,
  victimRelX: 110,
  victimRelYMin: -185,
  victimRelYMax: 10,
  victimRotate: Math.PI * 3.5,
  skewX: 0.45,
  scaleMin: 0.97,
  scaleMax: 1.03,
  camZoomMax: 1.22,
  maxGhosts: 6,
  maxShake: 14,
} as const;

export type ThrowStage = 'clinch' | 'setup' | 'apex' | 'slam';
export type ThrowEase = 'linear' | 'in' | 'out' | 'inOut' | 'snap';
export type ThrowVictimPoseKind = 'recoil' | 'airborne' | 'brace' | 'knockdown';
export type ThrowCloneKind = 'none' | 'shadow' | 'holo';

export type ThrowVfxStyle =
  | 'kael_blaze'
  | 'yumi_hurricanrana'
  | 'gaius_powerbomb'
  | 'nyx_grav'
  | 'kage_izuna'
  | 'raja_clinch'
  | 'volt_suplex'
  | 'hana_frost'
  | 'rexx_iaido'
  | 'kurogane_crush';

export interface ThrowPoseRef {
  readonly sheet: SpriteSheetKey;
  readonly frame: number;
}

/** Facing-relative attacker body keyframe (+x forward, -y up, +rot lean forward). */
export interface ThrowAttackerKey {
  readonly x: number;
  readonly y: number;
  readonly rot: number;
  readonly skew: number;
  readonly sx: number;
  readonly sy: number;
}

/**
 * Victim transform relative to attacker world anchor in attacker-facing space.
 * +relX is in front of attacker; -relY is above ground; pivotY is rotation pivot (px).
 */
export interface ThrowVictimKey {
  readonly relX: number;
  readonly relY: number;
  readonly rot: number;
  readonly skew: number;
  readonly sx: number;
  readonly sy: number;
  readonly pivotY: number;
  readonly struggleAmp: number;
}

/** Articulated clone descriptor (e.g. Kage shadow clone, Yumi holo phantom). */
export interface ThrowCloneSpec {
  readonly kind: Exclude<ThrowCloneKind, 'none'>;
  readonly pose: ThrowPoseRef;
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly fromAlpha: number;
  readonly toAlpha: number;
  /** +1 matches attacker facing, -1 faces opposite toward the victim. */
  readonly facingSign: 1 | -1;
  readonly inFront: boolean;
}

export interface ThrowPhaseSpec {
  readonly name: string;
  /** Inclusive start timeline frame. */
  readonly start: number;
  /** Exclusive end timeline frame. */
  readonly end: number;
  readonly stage: ThrowStage;
  /** Attacker sprite poses cycled across the phase, `poseHold` frames each. */
  readonly attackerPoses: readonly ThrowPoseRef[];
  readonly poseHold: number;
  readonly attackerFrom: ThrowAttackerKey;
  readonly attackerTo: ThrowAttackerKey;
  readonly victimFrom: ThrowVictimKey;
  readonly victimTo: ThrowVictimKey;
  readonly victimPose: ThrowVictimPoseKind;
  readonly victimInFront: boolean;
  readonly flipVictim: boolean;
  readonly ease: ThrowEase;
  readonly ghosts: number;
  readonly ghostSpacing: number;
  readonly ghostLift: number;
  readonly ghostAlpha: number;
  readonly clone?: ThrowCloneSpec;
  readonly camZoom: number;
  readonly camFocusX: number;
  readonly camFocusY: number;
  readonly shake: number;
  readonly vfxIntensity: number;
}

/** Mid-throw simulation impact/VFX cue fired strictly after the 7f tech window. */
export interface ThrowBeatSpec {
  readonly frame: number;
  readonly vfxType: VfxEventType;
  /** Facing-relative horizontal offset from attacker anchor (px). */
  readonly offsetX: number;
  /** Vertical offset relative to GROUND_Y (negative = above ground). */
  readonly offsetY: number;
  readonly shake: number;
  readonly shakeFrames: number;
  readonly shakeDirY: number;
  readonly afterimage: boolean;
}

export interface ThrowChoreography {
  readonly fighterId: FighterId;
  readonly moveName: string;
  readonly style: ThrowVfxStyle;
  readonly duration: number;
  readonly slamOffsetX: number;
  readonly slamHitstop: number;
  readonly slamShake: number;
  readonly slamVfxType: VfxEventType | null;
  readonly phases: readonly ThrowPhaseSpec[];
  readonly beats: readonly ThrowBeatSpec[];
}

/** Mutable, reusable per-frame throw choreography sample (zero allocations in hot loops). */
export interface ThrowAnimSample {
  active: boolean;
  attackerId: FighterId;
  victimId: FighterId;
  style: ThrowVfxStyle;
  moveName: string;
  choreo: ThrowChoreography | null;
  phase: ThrowPhaseSpec | null;
  timelineFrame: number;
  duration: number;
  stage: ThrowStage;
  phaseIndex: number;
  phaseName: string;
  /** 0..1 linear progress inside the current phase. */
  phaseProgress: number;
  /** 0..1 eased progress inside the current phase. */
  phaseEased: number;
  /** 0..1 progress across the full throw timeline. */
  totalProgress: number;
  /** True while inside the 7-frame clinch tech window (frames 0..6). */
  inTechWindow: boolean;

  // Attacker pose & local transform
  attackerSheet: SpriteSheetKey;
  attackerFrame: number;
  attackerOffsetX: number;
  attackerOffsetY: number;
  attackerRotate: number;
  attackerSkewX: number;
  attackerScaleX: number;
  attackerScaleY: number;

  // Victim pose & attacker-facing-relative transform
  victimSheet: SpriteSheetKey;
  victimFrame: number;
  victimPoseKind: ThrowVictimPoseKind;
  victimRelX: number;
  victimRelY: number;
  victimRotate: number;
  victimSkewX: number;
  victimScaleX: number;
  victimScaleY: number;
  victimPivotY: number;
  victimInFront: boolean;
  flipVictim: boolean;

  // Attacker motion ghosts
  ghostCount: number;
  ghostSpacing: number;
  ghostLift: number;
  ghostAlpha: number;

  // Articulated clone descriptor
  cloneActive: boolean;
  cloneKind: ThrowCloneKind;
  cloneSheet: SpriteSheetKey;
  cloneFrame: number;
  cloneRelX: number;
  cloneRelY: number;
  cloneAlpha: number;
  cloneFacingSign: 1 | -1;
  cloneInFront: boolean;

  // Camera & feel
  camZoom: number;
  camFocusX: number;
  camFocusY: number;
  shake: number;
  vfxIntensity: number;

  // Beat spec matching this exact timeline frame, or null
  activeBeat: ThrowBeatSpec | null;
}

/** Mutable, reusable trailing afterimage ghost sample for the throw attacker. */
export interface ThrowGhostSample {
  active: boolean;
  offsetX: number;
  offsetY: number;
  rotate: number;
  alpha: number;
  /** 0 = primary accent, 1 = secondary accent. */
  colorIndex: 0 | 1;
  sheet: SpriteSheetKey;
  frameIndex: number;
}

// ---------------------------------------------------------------------------
// Authoring helpers
// ---------------------------------------------------------------------------

type AttackSlot = 'jab' | 'heavy' | 'kick' | 'low';

const STANDARD_ATTACK_MAP: Readonly<Record<AttackSlot, number>> = {
  jab: 0,
  heavy: 1,
  kick: 2,
  low: 3,
};

const HANA_REXX_ATTACK_MAP: Readonly<Record<AttackSlot, number>> = {
  jab: 0,
  kick: 1,
  low: 2,
  heavy: 3,
};

function atkPose(fighterId: FighterId, slot: AttackSlot): ThrowPoseRef {
  const map = fighterId === 'hana' || fighterId === 'rexx' ? HANA_REXX_ATTACK_MAP : STANDARD_ATTACK_MAP;
  return { sheet: 'attacks', frame: map[slot] };
}

function spPose(frame: number): ThrowPoseRef {
  return { sheet: 'specials', frame };
}

function aKey(
  x: number,
  y: number,
  rot: number,
  skew: number,
  sx: number,
  sy: number,
): ThrowAttackerKey {
  return { x, y, rot, skew, sx, sy };
}

const A_NEUTRAL: ThrowAttackerKey = aKey(0, 0, 0, 0, 1, 1);

function vKey(
  relX: number,
  relY: number,
  rot: number,
  skew: number,
  sx: number,
  sy: number,
  struggleAmp = 0,
  pivotY = THROW_TORSO_PIVOT_Y,
): ThrowVictimKey {
  return { relX, relY, rot, skew, sx, sy, pivotY, struggleAmp };
}

const V_CLINCH_START: ThrowVictimKey = vKey(50, 0, 0, 0, 1, 1, 1.8);

interface PhaseInit {
  name: string;
  start: number;
  end: number;
  stage: ThrowStage;
  attackerPoses: readonly ThrowPoseRef[];
  poseHold?: number;
  attackerFrom: ThrowAttackerKey;
  attackerTo: ThrowAttackerKey;
  victimFrom: ThrowVictimKey;
  victimTo: ThrowVictimKey;
  victimPose: ThrowVictimPoseKind;
  victimInFront: boolean;
  flipVictim?: boolean;
  ease?: ThrowEase;
  ghosts?: number;
  ghostSpacing?: number;
  ghostLift?: number;
  ghostAlpha?: number;
  clone?: ThrowCloneSpec;
  camZoom: number;
  camFocusX: number;
  camFocusY: number;
  shake?: number;
  vfxIntensity: number;
}

function phase(p: PhaseInit): ThrowPhaseSpec {
  return {
    name: p.name,
    start: p.start,
    end: p.end,
    stage: p.stage,
    attackerPoses: p.attackerPoses,
    poseHold: Math.max(1, p.poseHold ?? p.end - p.start),
    attackerFrom: p.attackerFrom,
    attackerTo: p.attackerTo,
    victimFrom: p.victimFrom,
    victimTo: p.victimTo,
    victimPose: p.victimPose,
    victimInFront: p.victimInFront,
    flipVictim: p.flipVictim ?? false,
    ease: p.ease ?? 'out',
    ghosts: p.ghosts ?? 0,
    ghostSpacing: p.ghostSpacing ?? 0,
    ghostLift: p.ghostLift ?? 0,
    ghostAlpha: p.ghostAlpha ?? 0.55,
    clone: p.clone,
    camZoom: p.camZoom,
    camFocusX: p.camFocusX,
    camFocusY: p.camFocusY,
    shake: p.shake ?? 0,
    vfxIntensity: p.vfxIntensity,
  };
}

function beat(
  frame: number,
  vfxType: VfxEventType,
  offsetX: number,
  offsetY: number,
  shake: number,
  shakeFrames: number,
  shakeDirY: number,
  afterimage: boolean,
): ThrowBeatSpec {
  return { frame, vfxType, offsetX, offsetY, shake, shakeFrames, shakeDirY, afterimage };
}

// ---------------------------------------------------------------------------
// 10-Fighter Throw Choreographies
// ---------------------------------------------------------------------------

// 1. KAEL — BLAZE THROW (34f)
// Collar grab -> flaming knee strike -> overhead hoist -> neon shoulder slam
const KAEL_CLINCH_A = aKey(6, 0, 0.06, -0.05, 1.016, 0.99);
const KAEL_KNEE_A = aKey(16, -6, -0.06, -0.10, 1.017, 1.013);
const KAEL_HOIST_A = aKey(4, 0, -0.08, 0.06, 0.989, 1.022);
const KAEL_SLAM_A = aKey(22, 0, 0.16, -0.14, 1.022, 0.981);

const KAEL_CLINCH_V = vKey(46, -2, 0.05, 0.04, 0.984, 1.01, 2.2);
const KAEL_KNEE_V = vKey(52, -56, -0.38, 0.12, 0.981, 1.019, 2.0);
const KAEL_HOIST_V = vKey(16, -128, -Math.PI, 0.06, 0.983, 1.017, 1.2);
const KAEL_SLAM_V = vKey(72, -6, -Math.PI * 1.04, -0.10, 1.024, 0.976, 0);

const KAEL_THROW: ThrowChoreography = {
  fighterId: 'kael',
  moveName: 'BLAZE THROW',
  style: 'kael_blaze',
  duration: 34,
  slamOffsetX: 72,
  slamHitstop: 8,
  slamShake: 10,
  slamVfxType: 'flameBurst',
  phases: [
    phase({
      name: 'kael-collar-grab',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('kael', 'jab')],
      attackerFrom: A_NEUTRAL,
      attackerTo: KAEL_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: KAEL_CLINCH_V,
      victimPose: 'recoil',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.06,
      camFocusX: 28,
      camFocusY: -96,
      shake: 1,
      vfxIntensity: 0.4,
    }),
    phase({
      name: 'kael-flaming-knee',
      start: 7,
      end: 15,
      stage: 'setup',
      attackerPoses: [atkPose('kael', 'kick')],
      attackerFrom: KAEL_CLINCH_A,
      attackerTo: KAEL_KNEE_A,
      victimFrom: KAEL_CLINCH_V,
      victimTo: KAEL_KNEE_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'snap',
      ghosts: 2,
      ghostSpacing: 8,
      ghostLift: 2,
      ghostAlpha: 0.52,
      camZoom: 1.09,
      camFocusX: 34,
      camFocusY: -108,
      shake: 3,
      vfxIntensity: 0.78,
    }),
    phase({
      name: 'kael-overhead-hoist',
      start: 15,
      end: 25,
      stage: 'apex',
      attackerPoses: [spPose(1)],
      attackerFrom: KAEL_KNEE_A,
      attackerTo: KAEL_HOIST_A,
      victimFrom: KAEL_KNEE_V,
      victimTo: KAEL_HOIST_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 2,
      ghostSpacing: 7,
      ghostLift: 5,
      ghostAlpha: 0.56,
      camZoom: 1.12,
      camFocusX: 24,
      camFocusY: -136,
      shake: 2,
      vfxIntensity: 0.9,
    }),
    phase({
      name: 'kael-shoulder-slam',
      start: 25,
      end: 34,
      stage: 'slam',
      attackerPoses: [atkPose('kael', 'heavy')],
      attackerFrom: KAEL_HOIST_A,
      attackerTo: KAEL_SLAM_A,
      victimFrom: KAEL_HOIST_V,
      victimTo: KAEL_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 11,
      ghostLift: 2,
      ghostAlpha: 0.62,
      camZoom: 1.14,
      camFocusX: 46,
      camFocusY: -92,
      shake: 5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(11, 'flameBurst', 46, -70, 5, 6, -1, true),
  ],
};

// 2. YUMI — NEON FLIP (32f)
// Wrist lock -> flash-step vault onto shoulders -> aerial 360 hurricanrana -> scissor whip slam
const YUMI_CLINCH_A = aKey(8, 0, 0.08, -0.08, 1.02, 0.98);
const YUMI_VAULT_A = aKey(44, -76, -0.32, -0.14, 0.987, 1.019);
const YUMI_SPIN_A = aKey(18, -48, -Math.PI * 2, -0.12, 0.992, 1.017);
const YUMI_SLAM_FROM_A = aKey(18, -48, 0, -0.12, 0.992, 1.017);
const YUMI_SLAM_A = aKey(10, 0, 0.10, -0.12, 1.019, 0.981);

const YUMI_CLINCH_V = vKey(44, 0, 0.04, 0.04, 0.98, 1.01, 2.0);
const YUMI_VAULT_V = vKey(48, -18, -0.18, 0.08, 0.98, 1.02, 1.8);
const YUMI_SPIN_V = vKey(34, -116, -Math.PI * 1.35, 0.10, 0.982, 1.018, 1.2);
const YUMI_SLAM_V = vKey(76, -6, -Math.PI * 2.0, -0.08, 1.022, 0.978, 0);

const YUMI_THROW: ThrowChoreography = {
  fighterId: 'yumi',
  moveName: 'NEON FLIP',
  style: 'yumi_hurricanrana',
  duration: 32,
  slamOffsetX: 76,
  slamHitstop: 8,
  slamShake: 9,
  slamVfxType: 'slashTrail',
  phases: [
    phase({
      name: 'yumi-wrist-lock',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('yumi', 'jab')],
      attackerFrom: A_NEUTRAL,
      attackerTo: YUMI_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: YUMI_CLINCH_V,
      victimPose: 'brace',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.06,
      camFocusX: 28,
      camFocusY: -94,
      shake: 1,
      vfxIntensity: 0.42,
    }),
    phase({
      name: 'yumi-flash-vault',
      start: 7,
      end: 15,
      stage: 'setup',
      attackerPoses: [spPose(2)],
      attackerFrom: YUMI_CLINCH_A,
      attackerTo: YUMI_VAULT_A,
      victimFrom: YUMI_CLINCH_V,
      victimTo: YUMI_VAULT_V,
      victimPose: 'recoil',
      victimInFront: false,
      ease: 'snap',
      ghosts: 4,
      ghostSpacing: 12,
      ghostLift: 10,
      ghostAlpha: 0.64,
      clone: {
        kind: 'holo',
        pose: atkPose('yumi', 'jab'),
        fromX: 6,
        fromY: 0,
        toX: -12,
        toY: -6,
        fromAlpha: 0.72,
        toAlpha: 0.1,
        facingSign: 1,
        inFront: false,
      },
      camZoom: 1.10,
      camFocusX: 42,
      camFocusY: -124,
      shake: 2,
      vfxIntensity: 0.8,
    }),
    phase({
      name: 'yumi-hurricanrana-spin',
      start: 15,
      end: 24,
      stage: 'apex',
      attackerPoses: [spPose(2), atkPose('yumi', 'kick')],
      poseHold: 4,
      attackerFrom: YUMI_VAULT_A,
      attackerTo: YUMI_SPIN_A,
      victimFrom: YUMI_VAULT_V,
      victimTo: YUMI_SPIN_V,
      victimPose: 'airborne',
      victimInFront: true,
      flipVictim: true,
      ease: 'inOut',
      ghosts: 4,
      ghostSpacing: 10,
      ghostLift: 8,
      ghostAlpha: 0.68,
      clone: {
        kind: 'holo',
        pose: spPose(2),
        fromX: 48,
        fromY: -78,
        toX: 54,
        toY: -92,
        fromAlpha: 0.58,
        toAlpha: 0.08,
        facingSign: -1,
        inFront: false,
      },
      camZoom: 1.13,
      camFocusX: 38,
      camFocusY: -134,
      shake: 3,
      vfxIntensity: 0.95,
    }),
    phase({
      name: 'yumi-scissor-slam',
      start: 24,
      end: 32,
      stage: 'slam',
      attackerPoses: [atkPose('yumi', 'low')],
      attackerFrom: YUMI_SLAM_FROM_A,
      attackerTo: YUMI_SLAM_A,
      victimFrom: YUMI_SPIN_V,
      victimTo: YUMI_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 10,
      ghostLift: 4,
      ghostAlpha: 0.58,
      camZoom: 1.14,
      camFocusX: 48,
      camFocusY: -92,
      shake: 5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(10, 'shadowBlink', 40, -68, 3, 4, -1, true),
    beat(19, 'slashTrail', 42, -98, 4, 5, 0, true),
  ],
};

// 3. GAIUS — ONI SLAM (38f)
// Bear-hug crush -> towering two-hand hoist -> leaping powerbomb hang -> seismic powerbomb
const GAIUS_CLINCH_A = aKey(10, 0, 0.05, -0.04, 1.019, 0.987);
const GAIUS_CRUSH_A = aKey(4, 0, 0.03, 0.04, 1.023, 0.98);
const GAIUS_HOIST_A = aKey(4, 0, -0.07, 0.05, 0.995, 1.022);
const GAIUS_HANG_A = aKey(6, -24, -0.05, 0.02, 1, 1.018);
const GAIUS_SLAM_A = aKey(18, 0, 0.16, -0.14, 1.026, 0.974);

const GAIUS_CLINCH_V = vKey(38, -10, 0.05, 0.05, 0.981, 1.013, 3.0);
const GAIUS_CRUSH_V = vKey(36, -44, -0.25, 0.08, 0.971, 1.021, 3.4);
const GAIUS_HOIST_V = vKey(22, -168, -Math.PI, 0.04, 0.983, 1.017, 1.5);
const GAIUS_HANG_V = vKey(34, -154, -Math.PI * 0.95, 0.02, 0.983, 1.017, 1.0);
const GAIUS_SLAM_V = vKey(68, -4, -Math.PI, -0.10, 1.029, 0.971, 0);

const GAIUS_THROW: ThrowChoreography = {
  fighterId: 'gaius',
  moveName: 'ONI SLAM',
  style: 'gaius_powerbomb',
  duration: 38,
  slamOffsetX: 68,
  slamHitstop: 10,
  slamShake: 13,
  slamVfxType: 'mineDetonate',
  phases: [
    phase({
      name: 'gaius-bear-hug-clinch',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('gaius', 'heavy')],
      attackerFrom: A_NEUTRAL,
      attackerTo: GAIUS_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: GAIUS_CLINCH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'out',
      camZoom: 1.07,
      camFocusX: 26,
      camFocusY: -96,
      shake: 1.5,
      vfxIntensity: 0.48,
    }),
    phase({
      name: 'gaius-bear-hug-crush',
      start: 7,
      end: 15,
      stage: 'setup',
      attackerPoses: [atkPose('gaius', 'heavy'), spPose(3)],
      poseHold: 4,
      attackerFrom: GAIUS_CLINCH_A,
      attackerTo: GAIUS_CRUSH_A,
      victimFrom: GAIUS_CLINCH_V,
      victimTo: GAIUS_CRUSH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 1,
      ghostSpacing: 6,
      ghostLift: 0,
      ghostAlpha: 0.42,
      camZoom: 1.10,
      camFocusX: 26,
      camFocusY: -108,
      shake: 3.5,
      vfxIntensity: 0.78,
    }),
    phase({
      name: 'gaius-towering-hoist',
      start: 15,
      end: 22,
      stage: 'apex',
      attackerPoses: [spPose(3), spPose(1)],
      poseHold: 3,
      attackerFrom: GAIUS_CRUSH_A,
      attackerTo: GAIUS_HOIST_A,
      victimFrom: GAIUS_CRUSH_V,
      victimTo: GAIUS_HOIST_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'out',
      ghosts: 2,
      ghostSpacing: 6,
      ghostLift: 8,
      ghostAlpha: 0.54,
      camZoom: 1.13,
      camFocusX: 22,
      camFocusY: -150,
      shake: 2.5,
      vfxIntensity: 0.9,
    }),
    phase({
      name: 'gaius-powerbomb-hang',
      start: 22,
      end: 29,
      stage: 'apex',
      attackerPoses: [spPose(1), spPose(2)],
      poseHold: 4,
      attackerFrom: GAIUS_HOIST_A,
      attackerTo: GAIUS_HANG_A,
      victimFrom: GAIUS_HOIST_V,
      victimTo: GAIUS_HANG_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 3,
      ghostSpacing: 7,
      ghostLift: 10,
      ghostAlpha: 0.6,
      camZoom: 1.14,
      camFocusX: 28,
      camFocusY: -156,
      shake: 3,
      vfxIntensity: 0.95,
    }),
    phase({
      name: 'gaius-seismic-powerbomb',
      start: 29,
      end: 38,
      stage: 'slam',
      attackerPoses: [atkPose('gaius', 'low')],
      attackerFrom: GAIUS_HANG_A,
      attackerTo: GAIUS_SLAM_A,
      victimFrom: GAIUS_HANG_V,
      victimTo: GAIUS_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 9,
      ghostLift: -10,
      ghostAlpha: 0.64,
      camZoom: 1.14,
      camFocusX: 44,
      camFocusY: -88,
      shake: 7,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(10, 'hitSpark', 38, -64, 6, 7, 0, false),
    beat(22, 'flameBurst', 26, -150, 4, 5, -1, true),
  ],
};

// 4. NYX — GRAV PULSE (34f)
// Astral tether lock -> telekinetic levitation -> gravity crush squeeze -> astral ground slam
const NYX_CLINCH_A = aKey(-4, 0, -0.04, 0.04, 0.99, 1.01);
const NYX_LEV_A = aKey(-8, -14, -0.08, 0.06, 0.987, 1.017);
const NYX_CRUSH_A = aKey(-6, -16, -0.05, 0.04, 1.01, 1.016);
const NYX_SLAM_A = aKey(10, 0, 0.12, -0.12, 1.019, 0.987);

const NYX_CLINCH_V = vKey(56, -16, 0.04, -0.04, 0.98, 1.02, 2.2);
const NYX_LEV_V = vKey(64, -128, 0.28, -0.08, 0.983, 1.017, 2.8);
const NYX_CRUSH_V = vKey(68, -122, -0.36, 0.14, 1.02, 0.98, 3.6);
const NYX_SLAM_V = vKey(82, -6, -Math.PI * 0.52, -0.10, 1.026, 0.974, 0);

const NYX_THROW: ThrowChoreography = {
  fighterId: 'nyx',
  moveName: 'GRAV PULSE',
  style: 'nyx_grav',
  duration: 34,
  slamOffsetX: 82,
  slamHitstop: 8,
  slamShake: 10,
  slamVfxType: 'mineDetonate',
  phases: [
    phase({
      name: 'nyx-astral-tether',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [spPose(0)],
      attackerFrom: A_NEUTRAL,
      attackerTo: NYX_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: NYX_CLINCH_V,
      victimPose: 'brace',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.06,
      camFocusX: 34,
      camFocusY: -102,
      shake: 1,
      vfxIntensity: 0.48,
    }),
    phase({
      name: 'nyx-telekinetic-levitate',
      start: 7,
      end: 17,
      stage: 'setup',
      attackerPoses: [spPose(3)],
      attackerFrom: NYX_CLINCH_A,
      attackerTo: NYX_LEV_A,
      victimFrom: NYX_CLINCH_V,
      victimTo: NYX_LEV_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 2,
      ghostSpacing: 8,
      ghostLift: 6,
      ghostAlpha: 0.52,
      camZoom: 1.10,
      camFocusX: 40,
      camFocusY: -134,
      shake: 2,
      vfxIntensity: 0.82,
    }),
    phase({
      name: 'nyx-gravity-crush',
      start: 17,
      end: 25,
      stage: 'apex',
      attackerPoses: [spPose(3), spPose(1)],
      poseHold: 4,
      attackerFrom: NYX_LEV_A,
      attackerTo: NYX_CRUSH_A,
      victimFrom: NYX_LEV_V,
      victimTo: NYX_CRUSH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'snap',
      ghosts: 2,
      ghostSpacing: 6,
      ghostLift: 2,
      ghostAlpha: 0.56,
      camZoom: 1.13,
      camFocusX: 46,
      camFocusY: -136,
      shake: 4,
      vfxIntensity: 0.96,
    }),
    phase({
      name: 'nyx-astral-slam',
      start: 25,
      end: 34,
      stage: 'slam',
      attackerPoses: [atkPose('nyx', 'heavy')],
      attackerFrom: NYX_CRUSH_A,
      attackerTo: NYX_SLAM_A,
      victimFrom: NYX_CRUSH_V,
      victimTo: NYX_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 2,
      ghostSpacing: 10,
      ghostLift: 0,
      ghostAlpha: 0.58,
      camZoom: 1.14,
      camFocusX: 54,
      camFocusY: -94,
      shake: 5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(11, 'exFlash', 60, -86, 3, 4, -1, false),
    beat(21, 'mineDetonate', 68, -124, 6, 6, 0, true),
  ],
};

// 5. KAGE — SHADOW IZUNA (34f)
// Shadow-clone pin -> skyward vanish leap -> 540 corkscrew Izuna drop -> smoke-burst crater slam
const KAGE_CLINCH_A = aKey(10, 0, 0.07, -0.07, 1.01, 0.984);
const KAGE_LEAP_A = aKey(30, -82, -0.25, -0.10, 0.987, 1.019);
const KAGE_DROP_A = aKey(24, -18, -Math.PI * 2.0, -0.12, 0.993, 1.018);
const KAGE_SLAM_FROM_A = aKey(24, -18, 0, -0.12, 0.993, 1.018);
const KAGE_SLAM_A = aKey(8, 0, 0.10, -0.10, 1.022, 0.978);

const KAGE_CLINCH_V = vKey(48, 0, 0.04, 0.04, 0.98, 1.02, 2.4);
const KAGE_LEAP_V = vKey(36, -136, -Math.PI * 0.75, 0.08, 0.983, 1.017, 1.6);
const KAGE_DROP_V = vKey(58, -34, -Math.PI * 3.0, 0.06, 0.984, 1.019, 1.0);
const KAGE_SLAM_V = vKey(66, -4, -Math.PI * 3.0, -0.08, 1.026, 0.974, 0);

const KAGE_THROW: ThrowChoreography = {
  fighterId: 'kage',
  moveName: 'SHADOW IZUNA',
  style: 'kage_izuna',
  duration: 34,
  slamOffsetX: 66,
  slamHitstop: 9,
  slamShake: 11,
  slamVfxType: 'mineDetonate',
  phases: [
    phase({
      name: 'kage-shadow-clone-pin',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [spPose(0)],
      attackerFrom: A_NEUTRAL,
      attackerTo: KAGE_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: KAGE_CLINCH_V,
      victimPose: 'brace',
      victimInFront: true,
      ease: 'out',
      clone: {
        kind: 'shadow',
        pose: atkPose('kage', 'jab'),
        fromX: 78,
        fromY: 0,
        toX: 70,
        toY: 0,
        fromAlpha: 0.82,
        toAlpha: 0.86,
        facingSign: -1,
        inFront: false,
      },
      camZoom: 1.06,
      camFocusX: 34,
      camFocusY: -96,
      shake: 1,
      vfxIntensity: 0.5,
    }),
    phase({
      name: 'kage-skyward-leap',
      start: 7,
      end: 16,
      stage: 'setup',
      attackerPoses: [spPose(2)],
      attackerFrom: KAGE_CLINCH_A,
      attackerTo: KAGE_LEAP_A,
      victimFrom: KAGE_CLINCH_V,
      victimTo: KAGE_LEAP_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'out',
      ghosts: 4,
      ghostSpacing: 8,
      ghostLift: 14,
      ghostAlpha: 0.64,
      clone: {
        kind: 'shadow',
        pose: spPose(0),
        fromX: 70,
        fromY: 0,
        toX: 84,
        toY: -12,
        fromAlpha: 0.72,
        toAlpha: 0,
        facingSign: -1,
        inFront: false,
      },
      camZoom: 1.11,
      camFocusX: 34,
      camFocusY: -148,
      shake: 2.5,
      vfxIntensity: 0.84,
    }),
    phase({
      name: 'kage-izuna-corkscrew',
      start: 16,
      end: 26,
      stage: 'apex',
      attackerPoses: [spPose(2), spPose(1)],
      poseHold: 5,
      attackerFrom: KAGE_LEAP_A,
      attackerTo: KAGE_DROP_A,
      victimFrom: KAGE_LEAP_V,
      victimTo: KAGE_DROP_V,
      victimPose: 'airborne',
      victimInFront: true,
      flipVictim: true,
      ease: 'in',
      ghosts: 5,
      ghostSpacing: 7,
      ghostLift: -14,
      ghostAlpha: 0.68,
      camZoom: 1.14,
      camFocusX: 44,
      camFocusY: -124,
      shake: 4,
      vfxIntensity: 0.96,
    }),
    phase({
      name: 'kage-crater-slam',
      start: 26,
      end: 34,
      stage: 'slam',
      attackerPoses: [atkPose('kage', 'low')],
      attackerFrom: KAGE_SLAM_FROM_A,
      attackerTo: KAGE_SLAM_A,
      victimFrom: KAGE_DROP_V,
      victimTo: KAGE_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 9,
      ghostLift: -8,
      ghostAlpha: 0.58,
      camZoom: 1.14,
      camFocusX: 42,
      camFocusY: -88,
      shake: 6,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(9, 'shadowBlink', 48, -50, 4, 5, -1, true),
    beat(20, 'slashTrail', 44, -104, 5, 5, 1, true),
  ],
};

// 6. RAJA — CLINCH KNEE (34f)
// Thai plum clinch -> double knee strikes -> stepping elbow pivot -> elbow sweep throw
const RAJA_CLINCH_A = aKey(6, 0, 0.07, -0.06, 1.016, 0.99);
const RAJA_KNEE1_A = aKey(14, -6, -0.08, -0.10, 1.018, 1.007);
const RAJA_KNEE2_A = aKey(18, -14, -0.14, -0.12, 1.013, 1.019);
const RAJA_ELBOW_A = aKey(26, 0, 0.12, -0.10, 1.019, 0.987);
const RAJA_SLAM_A = aKey(16, 0, 0.18, -0.16, 1.022, 0.984);

const RAJA_CLINCH_V = vKey(42, 0, 0.06, 0.05, 0.983, 1.008, 2.5);
const RAJA_KNEE1_V = vKey(44, -28, -0.22, 0.10, 0.981, 1.019, 2.4);
const RAJA_KNEE2_V = vKey(48, -64, -0.46, 0.12, 0.981, 1.019, 2.0);
const RAJA_ELBOW_V = vKey(56, -72, -0.65, 0.10, 0.982, 1.018, 1.4);
const RAJA_SLAM_V = vKey(76, -6, -Math.PI * 0.55, -0.10, 1.024, 0.976, 0);

const RAJA_THROW: ThrowChoreography = {
  fighterId: 'raja',
  moveName: 'CLINCH KNEE',
  style: 'raja_clinch',
  duration: 34,
  slamOffsetX: 76,
  slamHitstop: 9,
  slamShake: 10,
  slamVfxType: 'flameBurst',
  phases: [
    phase({
      name: 'raja-plum-clinch',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('raja', 'jab')],
      attackerFrom: A_NEUTRAL,
      attackerTo: RAJA_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: RAJA_CLINCH_V,
      victimPose: 'brace',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.07,
      camFocusX: 26,
      camFocusY: -96,
      shake: 1,
      vfxIntensity: 0.44,
    }),
    phase({
      name: 'raja-knee-one',
      start: 7,
      end: 14,
      stage: 'setup',
      attackerPoses: [atkPose('raja', 'kick')],
      attackerFrom: RAJA_CLINCH_A,
      attackerTo: RAJA_KNEE1_A,
      victimFrom: RAJA_CLINCH_V,
      victimTo: RAJA_KNEE1_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'snap',
      ghosts: 2,
      ghostSpacing: 8,
      ghostLift: 3,
      ghostAlpha: 0.54,
      camZoom: 1.10,
      camFocusX: 30,
      camFocusY: -102,
      shake: 3,
      vfxIntensity: 0.78,
    }),
    phase({
      name: 'raja-tiger-knee-two',
      start: 14,
      end: 20,
      stage: 'setup',
      attackerPoses: [spPose(1)],
      attackerFrom: RAJA_KNEE1_A,
      attackerTo: RAJA_KNEE2_A,
      victimFrom: RAJA_KNEE1_V,
      victimTo: RAJA_KNEE2_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 9,
      ghostLift: 5,
      ghostAlpha: 0.62,
      camZoom: 1.12,
      camFocusX: 34,
      camFocusY: -116,
      shake: 4,
      vfxIntensity: 0.9,
    }),
    phase({
      name: 'raja-elbow-pivot',
      start: 20,
      end: 26,
      stage: 'apex',
      attackerPoses: [atkPose('raja', 'heavy')],
      attackerFrom: RAJA_KNEE2_A,
      attackerTo: RAJA_ELBOW_A,
      victimFrom: RAJA_KNEE2_V,
      victimTo: RAJA_ELBOW_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 2,
      ghostSpacing: 9,
      ghostLift: 2,
      ghostAlpha: 0.58,
      camZoom: 1.13,
      camFocusX: 40,
      camFocusY: -116,
      shake: 3,
      vfxIntensity: 0.92,
    }),
    phase({
      name: 'raja-elbow-sweep-throw',
      start: 26,
      end: 34,
      stage: 'slam',
      attackerPoses: [atkPose('raja', 'low'), spPose(0)],
      poseHold: 4,
      attackerFrom: RAJA_ELBOW_A,
      attackerTo: RAJA_SLAM_A,
      victimFrom: RAJA_ELBOW_V,
      victimTo: RAJA_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 11,
      ghostLift: 2,
      ghostAlpha: 0.62,
      camZoom: 1.14,
      camFocusX: 48,
      camFocusY: -92,
      shake: 5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(10, 'hitSpark', 42, -66, 5, 5, -1, true),
    beat(16, 'flameBurst', 44, -82, 6, 6, -1, true),
  ],
};

// 7. VOLT — VOLTAIC SLAM (36f)
// Electromagnet lock -> high-voltage lift -> spinning 270 lightning suplex -> high-voltage slam
const VOLT_CLINCH_A = aKey(8, 0, 0.05, -0.04, 1.018, 0.989);
const VOLT_LIFT_A = aKey(4, 0, -0.05, 0.04, 1.022, 0.989);
const VOLT_SUPLEX_A = aKey(16, -34, -Math.PI * 1.2, -0.08, 1, 1.018);
const VOLT_SLAM_A = aKey(14, 0, -Math.PI * 2.0, -0.12, 1.024, 0.976);

const VOLT_CLINCH_V = vKey(44, -6, 0.04, 0.04, 0.983, 1.013, 3.0);
const VOLT_LIFT_V = vKey(28, -94, -0.45, 0.08, 0.981, 1.019, 4.0);
const VOLT_SUPLEX_V = vKey(38, -148, -Math.PI * 1.5, 0.06, 0.982, 1.018, 2.2);
const VOLT_SLAM_V = vKey(74, -5, -Math.PI * 2.0, -0.10, 1.026, 0.974, 0);

const VOLT_THROW: ThrowChoreography = {
  fighterId: 'volt',
  moveName: 'VOLTAIC SLAM',
  style: 'volt_suplex',
  duration: 36,
  slamOffsetX: 74,
  slamHitstop: 10,
  slamShake: 12,
  slamVfxType: 'mineDetonate',
  phases: [
    phase({
      name: 'volt-electromagnet-lock',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('volt', 'heavy')],
      attackerFrom: A_NEUTRAL,
      attackerTo: VOLT_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: VOLT_CLINCH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'out',
      camZoom: 1.07,
      camFocusX: 28,
      camFocusY: -96,
      shake: 1.5,
      vfxIntensity: 0.5,
    }),
    phase({
      name: 'volt-high-voltage-lift',
      start: 7,
      end: 16,
      stage: 'setup',
      attackerPoses: [spPose(3)],
      attackerFrom: VOLT_CLINCH_A,
      attackerTo: VOLT_LIFT_A,
      victimFrom: VOLT_CLINCH_V,
      victimTo: VOLT_LIFT_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 2,
      ghostSpacing: 7,
      ghostLift: 4,
      ghostAlpha: 0.54,
      camZoom: 1.10,
      camFocusX: 24,
      camFocusY: -124,
      shake: 3.5,
      vfxIntensity: 0.84,
    }),
    phase({
      name: 'volt-lightning-suplex',
      start: 16,
      end: 27,
      stage: 'apex',
      attackerPoses: [spPose(2)],
      attackerFrom: VOLT_LIFT_A,
      attackerTo: VOLT_SUPLEX_A,
      victimFrom: VOLT_LIFT_V,
      victimTo: VOLT_SUPLEX_V,
      victimPose: 'airborne',
      victimInFront: true,
      flipVictim: true,
      ease: 'inOut',
      ghosts: 4,
      ghostSpacing: 10,
      ghostLift: 10,
      ghostAlpha: 0.66,
      camZoom: 1.14,
      camFocusX: 30,
      camFocusY: -146,
      shake: 4,
      vfxIntensity: 0.96,
    }),
    phase({
      name: 'volt-voltaic-slam',
      start: 27,
      end: 36,
      stage: 'slam',
      attackerPoses: [spPose(1)],
      attackerFrom: VOLT_SUPLEX_A,
      attackerTo: VOLT_SLAM_A,
      victimFrom: VOLT_SUPLEX_V,
      victimTo: VOLT_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 10,
      ghostLift: -8,
      ghostAlpha: 0.64,
      camZoom: 1.14,
      camFocusX: 46,
      camFocusY: -90,
      shake: 6.5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(12, 'exFlash', 40, -86, 5, 6, -1, false),
    beat(22, 'hitSpark', 32, -132, 5, 5, -1, true),
  ],
};

// 8. HANA — FROST REAP (34f)
// Respects HANA attackFrameMap: { jab: 0, kick: 1, low: 2, heavy: 3 }
// Naginata hook (attacks[3]) -> frost-bind freeze -> polearm vault arc -> ice-shatter throw
const HANA_CLINCH_A = aKey(8, 0, 0.06, -0.06, 1.02, 0.98);
const HANA_FREEZE_A = aKey(2, 0, -0.06, 0.05, 0.99, 1.016);
const HANA_VAULT_A = aKey(12, -18, -0.16, -0.08, 0.99, 1.019);
const HANA_SLAM_A = aKey(20, 0, 0.14, -0.12, 1.02, 0.983);

const HANA_CLINCH_V = vKey(48, 0, 0.04, 0.04, 0.98, 1.01, 2.0);
const HANA_FREEZE_V = vKey(52, -44, -0.14, 0.04, 0.982, 1.007, 0.6);
const HANA_VAULT_V = vKey(32, -132, -Math.PI * 0.95, 0.06, 0.983, 1.017, 0.8);
const HANA_SLAM_V = vKey(78, -6, -Math.PI * 1.12, -0.08, 1.024, 0.976, 0);

const HANA_THROW: ThrowChoreography = {
  fighterId: 'hana',
  moveName: 'FROST REAP',
  style: 'hana_frost',
  duration: 34,
  slamOffsetX: 78,
  slamHitstop: 8,
  slamShake: 10,
  slamVfxType: 'slashTrail',
  phases: [
    phase({
      name: 'hana-naginata-hook',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('hana', 'heavy')], // attacks[3]
      attackerFrom: A_NEUTRAL,
      attackerTo: HANA_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: HANA_CLINCH_V,
      victimPose: 'brace',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.06,
      camFocusX: 30,
      camFocusY: -96,
      shake: 1,
      vfxIntensity: 0.45,
    }),
    phase({
      name: 'hana-frost-bind',
      start: 7,
      end: 16,
      stage: 'setup',
      attackerPoses: [spPose(0)],
      attackerFrom: HANA_CLINCH_A,
      attackerTo: HANA_FREEZE_A,
      victimFrom: HANA_CLINCH_V,
      victimTo: HANA_FREEZE_V,
      victimPose: 'brace',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 1,
      ghostSpacing: 8,
      ghostLift: 2,
      ghostAlpha: 0.45,
      camZoom: 1.10,
      camFocusX: 34,
      camFocusY: -112,
      shake: 2,
      vfxIntensity: 0.82,
    }),
    phase({
      name: 'hana-polearm-vault',
      start: 16,
      end: 25,
      stage: 'apex',
      attackerPoses: [spPose(1)],
      attackerFrom: HANA_FREEZE_A,
      attackerTo: HANA_VAULT_A,
      victimFrom: HANA_FREEZE_V,
      victimTo: HANA_VAULT_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 3,
      ghostSpacing: 9,
      ghostLift: 6,
      ghostAlpha: 0.58,
      camZoom: 1.13,
      camFocusX: 30,
      camFocusY: -138,
      shake: 2.5,
      vfxIntensity: 0.92,
    }),
    phase({
      name: 'hana-ice-shatter-throw',
      start: 25,
      end: 34,
      stage: 'slam',
      attackerPoses: [atkPose('hana', 'kick'), atkPose('hana', 'heavy')], // attacks[1] -> attacks[3]
      poseHold: 4,
      attackerFrom: HANA_VAULT_A,
      attackerTo: HANA_SLAM_A,
      victimFrom: HANA_VAULT_V,
      victimTo: HANA_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 11,
      ghostLift: 2,
      ghostAlpha: 0.62,
      camZoom: 1.14,
      camFocusX: 50,
      camFocusY: -92,
      shake: 5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(12, 'exFlash', 52, -62, 4, 5, 0, false),
    beat(21, 'slashTrail', 40, -116, 4, 4, -1, true),
  ],
};

// 9. REXX — SOLAR SHOULDER THROW (34f)
// Respects REXX attackFrameMap: { jab: 0, kick: 1, low: 2, heavy: 3 }
// Hilt-strike clinch (attacks[0]) -> solar pop-up & iaido crouch (attacks[2]) ->
// blazing iaido slash-through (specials[0] -> attacks[3]) -> blazing flip crash (specials[3])
const REXX_CLINCH_A = aKey(10, 0, 0.07, -0.06, 1.016, 0.984);
const REXX_CROUCH_A = aKey(-6, 0, 0.14, 0.08, 1.011, 0.978);
const REXX_SLASH_A = aKey(58, -10, -0.12, -0.22, 1.019, 0.987);
const REXX_SLAM_A = aKey(14, 0, 0.06, -0.06, 1.016, 0.99);

const REXX_CLINCH_V = vKey(44, 0, 0.05, 0.05, 0.98, 1.02, 2.2);
const REXX_POP_V = vKey(54, -96, -0.52, 0.12, 0.982, 1.018, 1.6);
const REXX_SLASH_V = vKey(66, -104, -Math.PI * 1.15, 0.14, 0.978, 1.016, 2.2);
const REXX_SLAM_V = vKey(80, -6, -Math.PI * 1.95, -0.08, 1.024, 0.976, 0);

const REXX_THROW: ThrowChoreography = {
  fighterId: 'rexx',
  moveName: 'SOLAR SHOULDER THROW',
  style: 'rexx_iaido',
  duration: 34,
  slamOffsetX: 80,
  slamHitstop: 9,
  slamShake: 10,
  slamVfxType: 'flameBurst',
  phases: [
    phase({
      name: 'rexx-hilt-clinch',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('rexx', 'jab')], // attacks[0]
      attackerFrom: A_NEUTRAL,
      attackerTo: REXX_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: REXX_CLINCH_V,
      victimPose: 'brace',
      victimInFront: false,
      ease: 'out',
      camZoom: 1.06,
      camFocusX: 28,
      camFocusY: -96,
      shake: 1,
      vfxIntensity: 0.44,
    }),
    phase({
      name: 'rexx-solar-popup-iaido',
      start: 7,
      end: 16,
      stage: 'setup',
      attackerPoses: [atkPose('rexx', 'low')], // attacks[2]
      attackerFrom: REXX_CLINCH_A,
      attackerTo: REXX_CROUCH_A,
      victimFrom: REXX_CLINCH_V,
      victimTo: REXX_POP_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'out',
      ghosts: 2,
      ghostSpacing: 8,
      ghostLift: 2,
      ghostAlpha: 0.52,
      camZoom: 1.10,
      camFocusX: 34,
      camFocusY: -116,
      shake: 3,
      vfxIntensity: 0.8,
    }),
    phase({
      name: 'rexx-iaido-slash-through',
      start: 16,
      end: 25,
      stage: 'apex',
      attackerPoses: [spPose(0), atkPose('rexx', 'heavy')], // specials[0] -> attacks[3]
      poseHold: 4,
      attackerFrom: REXX_CROUCH_A,
      attackerTo: REXX_SLASH_A,
      victimFrom: REXX_POP_V,
      victimTo: REXX_SLASH_V,
      victimPose: 'recoil',
      victimInFront: false,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 13,
      ghostLift: 2,
      ghostAlpha: 0.68,
      camZoom: 1.13,
      camFocusX: 56,
      camFocusY: -120,
      shake: 4.5,
      vfxIntensity: 0.96,
    }),
    phase({
      name: 'rexx-blazing-flip-crash',
      start: 25,
      end: 34,
      stage: 'slam',
      attackerPoses: [spPose(3)],
      attackerFrom: REXX_SLASH_A,
      attackerTo: REXX_SLAM_A,
      victimFrom: REXX_SLASH_V,
      victimTo: REXX_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 10,
      ghostLift: 0,
      ghostAlpha: 0.58,
      camZoom: 1.14,
      camFocusX: 50,
      camFocusY: -94,
      shake: 5.5,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(9, 'hitSpark', 46, -68, 5, 5, -1, true),
    beat(20, 'slashTrail', 58, -92, 6, 6, 0, true),
  ],
};

// 10. KUROGANE — HILT SLAM (38f)
// One-handed throat grab -> imperious throat lift -> crimson energy crush -> ruthless ground smash
const KURO_CLINCH_A = aKey(6, 0, 0.04, -0.04, 1.016, 0.995);
const KURO_LIFT_A = aKey(2, 0, -0.05, 0.04, 1.003, 1.019);
const KURO_CRUSH_A = aKey(8, 0, -0.09, 0.06, 1.013, 1.019);
const KURO_SLAM_A = aKey(20, 0, 0.18, -0.15, 1.022, 0.978);

const KURO_CLINCH_V = vKey(48, -14, 0.04, 0.04, 0.983, 1.008, 2.6);
const KURO_LIFT_V = vKey(52, -112, 0.16, -0.06, 0.982, 1.014, 3.2);
const KURO_CRUSH_V = vKey(54, -118, -0.38, 0.14, 1.02, 0.98, 4.5);
const KURO_SLAM_V = vKey(70, -4, -Math.PI * 0.62, -0.10, 1.029, 0.971, 0);

const KUROGANE_THROW: ThrowChoreography = {
  fighterId: 'kurogane',
  moveName: 'HILT SLAM',
  style: 'kurogane_crush',
  duration: 38,
  slamOffsetX: 70,
  slamHitstop: 10,
  slamShake: 13,
  slamVfxType: 'flameBurst',
  phases: [
    phase({
      name: 'kurogane-throat-grab',
      start: 0,
      end: 7,
      stage: 'clinch',
      attackerPoses: [atkPose('kurogane', 'heavy')],
      attackerFrom: A_NEUTRAL,
      attackerTo: KURO_CLINCH_A,
      victimFrom: V_CLINCH_START,
      victimTo: KURO_CLINCH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'out',
      camZoom: 1.07,
      camFocusX: 30,
      camFocusY: -102,
      shake: 1.5,
      vfxIntensity: 0.5,
    }),
    phase({
      name: 'kurogane-throat-lift',
      start: 7,
      end: 17,
      stage: 'setup',
      attackerPoses: [spPose(3)],
      attackerFrom: KURO_CLINCH_A,
      attackerTo: KURO_LIFT_A,
      victimFrom: KURO_CLINCH_V,
      victimTo: KURO_LIFT_V,
      victimPose: 'airborne',
      victimInFront: true,
      ease: 'inOut',
      ghosts: 1,
      ghostSpacing: 6,
      ghostLift: 4,
      ghostAlpha: 0.45,
      camZoom: 1.11,
      camFocusX: 32,
      camFocusY: -132,
      shake: 2.5,
      vfxIntensity: 0.82,
    }),
    phase({
      name: 'kurogane-crimson-crush',
      start: 17,
      end: 27,
      stage: 'apex',
      attackerPoses: [spPose(3), spPose(1)],
      poseHold: 5,
      attackerFrom: KURO_LIFT_A,
      attackerTo: KURO_CRUSH_A,
      victimFrom: KURO_LIFT_V,
      victimTo: KURO_CRUSH_V,
      victimPose: 'recoil',
      victimInFront: true,
      ease: 'snap',
      ghosts: 2,
      ghostSpacing: 8,
      ghostLift: 2,
      ghostAlpha: 0.56,
      camZoom: 1.14,
      camFocusX: 36,
      camFocusY: -136,
      shake: 4.5,
      vfxIntensity: 0.96,
    }),
    phase({
      name: 'kurogane-ruthless-smash',
      start: 27,
      end: 38,
      stage: 'slam',
      attackerPoses: [spPose(1), atkPose('kurogane', 'heavy')],
      poseHold: 5,
      attackerFrom: KURO_CRUSH_A,
      attackerTo: KURO_SLAM_A,
      victimFrom: KURO_CRUSH_V,
      victimTo: KURO_SLAM_V,
      victimPose: 'knockdown',
      victimInFront: true,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 11,
      ghostLift: 0,
      ghostAlpha: 0.64,
      camZoom: 1.14,
      camFocusX: 46,
      camFocusY: -90,
      shake: 7,
      vfxIntensity: 1.0,
    }),
  ],
  beats: [
    beat(12, 'exFlash', 48, -96, 4, 5, -1, false),
    beat(21, 'flameBurst', 52, -116, 7, 7, 0, true),
  ],
};

export const THROW_CHOREOGRAPHIES: Readonly<Record<FighterId, ThrowChoreography>> = {
  kael: KAEL_THROW,
  yumi: YUMI_THROW,
  gaius: GAIUS_THROW,
  nyx: NYX_THROW,
  kage: KAGE_THROW,
  raja: RAJA_THROW,
  kurogane: KUROGANE_THROW,
  volt: VOLT_THROW,
  hana: HANA_THROW,
  rexx: REXX_THROW,
};

export function getThrowChoreography(fighterId: FighterId): ThrowChoreography {
  return THROW_CHOREOGRAPHIES[fighterId];
}

// ---------------------------------------------------------------------------
// Victim pose resolution (zero allocation)
// ---------------------------------------------------------------------------

const REACTION_POSES: readonly Readonly<{ sheet: SpriteSheetKey; frameIndex: number }>[] = [
  Object.freeze({ sheet: 'reactions' as SpriteSheetKey, frameIndex: 0 }),
  Object.freeze({ sheet: 'reactions' as SpriteSheetKey, frameIndex: 1 }),
  Object.freeze({ sheet: 'reactions' as SpriteSheetKey, frameIndex: 2 }),
  Object.freeze({ sheet: 'reactions' as SpriteSheetKey, frameIndex: 3 }),
];

/**
 * Resolves the victim's reaction sprite frame for a throw pose kind.
 * Uses `getGroundedKnockdownFrameIndex(victimId)` so NYX and KAGE map knockdown
 * to `reactions[3]` and airborne/launched to `reactions[2]`, while all other 8
 * fighters map knockdown to `reactions[2]` and airborne to `reactions[1]`.
 */
export function resolveVictimThrowPose(
  victimId: FighterId,
  kind: ThrowVictimPoseKind,
): { sheet: SpriteSheetKey; frameIndex: number } {
  switch (kind) {
    case 'brace':
      return REACTION_POSES[0];
    case 'recoil':
      return REACTION_POSES[1];
    case 'airborne':
      return victimId === 'nyx' || victimId === 'kage' ? REACTION_POSES[2] : REACTION_POSES[1];
    case 'knockdown':
      return REACTION_POSES[getGroundedKnockdownFrameIndex(victimId)];
  }
}

// ---------------------------------------------------------------------------
// Easing & Sampling
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function applyThrowEase(ease: ThrowEase, t: number): number {
  const u = clamp(t, 0, 1);
  switch (ease) {
    case 'linear':
      return u;
    case 'in':
      return u * u;
    case 'out':
      return 1 - (1 - u) * (1 - u);
    case 'inOut':
      return u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    case 'snap': {
      const v = 1 - u;
      return 1 - v * v * v * v;
    }
  }
}

function resetThrowSample(
  out: ThrowAnimSample,
  attackerId: FighterId,
  victimId: FighterId,
): void {
  const choreo = THROW_CHOREOGRAPHIES[attackerId] ?? KAEL_THROW;
  out.active = false;
  out.attackerId = attackerId;
  out.victimId = victimId;
  out.style = choreo.style;
  out.moveName = choreo.moveName;
  out.choreo = null;
  out.phase = null;
  out.timelineFrame = 0;
  out.duration = choreo.duration;
  out.stage = 'clinch';
  out.phaseIndex = -1;
  out.phaseName = '';
  out.phaseProgress = 0;
  out.phaseEased = 0;
  out.totalProgress = 0;
  out.inTechWindow = false;

  out.attackerSheet = 'idle';
  out.attackerFrame = 0;
  out.attackerOffsetX = 0;
  out.attackerOffsetY = 0;
  out.attackerRotate = 0;
  out.attackerSkewX = 0;
  out.attackerScaleX = 1;
  out.attackerScaleY = 1;

  out.victimSheet = 'reactions';
  out.victimFrame = 1;
  out.victimPoseKind = 'recoil';
  out.victimRelX = 50;
  out.victimRelY = 0;
  out.victimRotate = 0;
  out.victimSkewX = 0;
  out.victimScaleX = 1;
  out.victimScaleY = 1;
  out.victimPivotY = THROW_TORSO_PIVOT_Y;
  out.victimInFront = false;
  out.flipVictim = false;

  out.ghostCount = 0;
  out.ghostSpacing = 0;
  out.ghostLift = 0;
  out.ghostAlpha = 0;

  out.cloneActive = false;
  out.cloneKind = 'none';
  out.cloneSheet = 'idle';
  out.cloneFrame = 0;
  out.cloneRelX = 0;
  out.cloneRelY = 0;
  out.cloneAlpha = 0;
  out.cloneFacingSign = 1;
  out.cloneInFront = false;

  out.camZoom = 1;
  out.camFocusX = 0;
  out.camFocusY = 0;
  out.shake = 0;
  out.vfxIntensity = 0;

  out.activeBeat = null;
}

export function createThrowAnimSample(): ThrowAnimSample {
  const out = {} as ThrowAnimSample;
  resetThrowSample(out, 'kael', 'yumi');
  return out;
}

export function createThrowGhostSample(): ThrowGhostSample {
  return {
    active: false,
    offsetX: 0,
    offsetY: 0,
    rotate: 0,
    alpha: 0,
    colorIndex: 0,
    sheet: 'idle',
    frameIndex: 0,
  };
}

function findPhaseIndex(phases: readonly ThrowPhaseSpec[], tl: number): number {
  for (let i = 0; i < phases.length; i++) {
    if (tl >= phases[i].start && tl < phases[i].end) return i;
  }
  return -1;
}

function attackerPoseAt(p: ThrowPhaseSpec, tl: number): ThrowPoseRef {
  const local = Math.max(0, tl - p.start);
  const idx = Math.floor(local / p.poseHold) % p.attackerPoses.length;
  return p.attackerPoses[idx];
}

/**
 * Samples the synchronized throw choreography for `attackerId` throwing `victimId`
 * at `timelineFrame` (`0 .. duration - 1`). Pass a reusable `out` struct in hot render
 * loops for zero per-frame allocations.
 */
export function sampleThrowAnim(
  attackerId: FighterId,
  victimId: FighterId,
  timelineFrame: number,
  animTick: number,
  out: ThrowAnimSample = createThrowAnimSample(),
): ThrowAnimSample {
  resetThrowSample(out, attackerId, victimId);
  const choreo = THROW_CHOREOGRAPHIES[attackerId];
  if (!choreo || !Number.isFinite(timelineFrame)) return out;

  const tl = Math.floor(timelineFrame);
  if (tl < 0 || tl >= choreo.duration) return out;

  const idx = findPhaseIndex(choreo.phases, tl);
  if (idx < 0) return out;

  const p = choreo.phases[idx];
  const isFinalPhase = idx === choreo.phases.length - 1;
  const span = Math.max(1, p.end - p.start);
  // Final slam phase reaches prog = 1.0 on the closing frame (tl = duration - 1) so the
  // victim arrives at choreo.slamOffsetX right before knockdown launch with zero pop.
  const denom = isFinalPhase ? Math.max(1, span - 1) : span;
  const prog = clamp((tl - p.start) / denom, 0, 1);
  const eased = applyThrowEase(p.ease, prog);

  out.active = true;
  out.choreo = choreo;
  out.phase = p;
  out.timelineFrame = tl;
  out.duration = choreo.duration;
  out.stage = p.stage;
  out.phaseIndex = idx;
  out.phaseName = p.name;
  out.phaseProgress = prog;
  out.phaseEased = eased;
  out.totalProgress = choreo.duration > 1 ? clamp(tl / (choreo.duration - 1), 0, 1) : 1;
  out.inTechWindow = tl < THROW_TECH_WINDOW_CANONICAL;

  // Attacker pose & transform
  const aPose = attackerPoseAt(p, tl);
  out.attackerSheet = aPose.sheet;
  out.attackerFrame = aPose.frame;

  const L = THROW_BODY_LIMITS;
  out.attackerOffsetX = clamp(
    lerp(p.attackerFrom.x, p.attackerTo.x, eased),
    -L.attackerOffsetX,
    L.attackerOffsetX,
  );
  out.attackerOffsetY = clamp(
    lerp(p.attackerFrom.y, p.attackerTo.y, eased),
    -L.attackerOffsetY,
    L.attackerOffsetY,
  );
  out.attackerRotate = clamp(
    lerp(p.attackerFrom.rot, p.attackerTo.rot, eased),
    -L.attackerRotate,
    L.attackerRotate,
  );
  out.attackerSkewX = clamp(
    lerp(p.attackerFrom.skew, p.attackerTo.skew, eased),
    -L.skewX,
    L.skewX,
  );
  out.attackerScaleX = clamp(
    lerp(p.attackerFrom.sx, p.attackerTo.sx, eased),
    L.scaleMin,
    L.scaleMax,
  );
  out.attackerScaleY = clamp(
    lerp(p.attackerFrom.sy, p.attackerTo.sy, eased),
    L.scaleMin,
    L.scaleMax,
  );

  // Victim pose & transform
  const vPose = resolveVictimThrowPose(victimId, p.victimPose);
  out.victimSheet = vPose.sheet;
  out.victimFrame = vPose.frameIndex;
  out.victimPoseKind = p.victimPose;

  const tickInt = Number.isFinite(animTick) ? Math.floor(animTick) : 0;
  const struggleAmp = lerp(p.victimFrom.struggleAmp, p.victimTo.struggleAmp, eased);
  const trembleSign = (tickInt & 1) === 0 ? 1 : -1;
  const trembleX = struggleAmp * trembleSign;
  const trembleRot = struggleAmp * 0.012 * trembleSign;

  out.victimRelX = clamp(
    lerp(p.victimFrom.relX, p.victimTo.relX, eased) + trembleX,
    -L.victimRelX,
    L.victimRelX,
  );
  out.victimRelY = clamp(
    lerp(p.victimFrom.relY, p.victimTo.relY, eased),
    L.victimRelYMin,
    L.victimRelYMax,
  );
  out.victimRotate = clamp(
    lerp(p.victimFrom.rot, p.victimTo.rot, eased) + trembleRot,
    -L.victimRotate,
    L.victimRotate,
  );
  out.victimSkewX = clamp(
    lerp(p.victimFrom.skew, p.victimTo.skew, eased),
    -L.skewX,
    L.skewX,
  );
  out.victimScaleX = clamp(
    lerp(p.victimFrom.sx, p.victimTo.sx, eased),
    L.scaleMin,
    L.scaleMax,
  );
  out.victimScaleY = clamp(
    lerp(p.victimFrom.sy, p.victimTo.sy, eased),
    L.scaleMin,
    L.scaleMax,
  );
  out.victimPivotY = lerp(p.victimFrom.pivotY, p.victimTo.pivotY, eased);
  out.victimInFront = p.victimInFront;
  out.flipVictim = p.flipVictim;

  // Attacker motion ghosts
  out.ghostCount = Math.min(L.maxGhosts, p.ghosts);
  out.ghostSpacing = p.ghostSpacing;
  out.ghostLift = p.ghostLift;
  out.ghostAlpha = clamp(p.ghostAlpha, 0, 1);

  // Special clone descriptor
  if (p.clone) {
    const c = p.clone;
    const cAlpha = clamp(lerp(c.fromAlpha, c.toAlpha, eased), 0, 1);
    out.cloneActive = cAlpha > 0.01;
    out.cloneKind = c.kind;
    out.cloneSheet = c.pose.sheet;
    out.cloneFrame = c.pose.frame;
    out.cloneRelX = clamp(lerp(c.fromX, c.toX, eased), -L.victimRelX, L.victimRelX);
    out.cloneRelY = clamp(lerp(c.fromY, c.toY, eased), L.victimRelYMin, L.victimRelYMax);
    out.cloneAlpha = cAlpha;
    out.cloneFacingSign = c.facingSign;
    out.cloneInFront = c.inFront;
  }

  // Camera & feel
  out.camZoom = clamp(p.camZoom, 1, L.camZoomMax);
  out.camFocusX = p.camFocusX;
  out.camFocusY = p.camFocusY;
  out.shake = clamp(p.shake, 0, L.maxShake);
  out.vfxIntensity = clamp(p.vfxIntensity, 0, 1);

  // Mid-throw beat cue
  for (let b = 0; b < choreo.beats.length; b++) {
    if (choreo.beats[b].frame === tl) {
      out.activeBeat = choreo.beats[b];
      break;
    }
  }

  return out;
}

/**
 * Fills trailing attacker ghost `ghostIndex` (1-based: `1 .. sample.ghostCount`).
 * Out-of-range indices return an inactive ghost (`active = false, alpha = 0`).
 */
export function sampleThrowGhost(
  sample: ThrowAnimSample,
  ghostIndex: number,
  out: ThrowGhostSample = createThrowGhostSample(),
): ThrowGhostSample {
  const n = sample.ghostCount;
  if (
    !sample.active ||
    !sample.phase ||
    !Number.isFinite(ghostIndex) ||
    ghostIndex < 1 ||
    ghostIndex > n
  ) {
    out.active = false;
    out.offsetX = 0;
    out.offsetY = 0;
    out.rotate = 0;
    out.alpha = 0;
    out.colorIndex = 0;
    out.sheet = sample.attackerSheet;
    out.frameIndex = sample.attackerFrame;
    return out;
  }

  const k = Math.floor(ghostIndex);
  const p = sample.phase;
  out.active = true;
  out.offsetX = -k * sample.ghostSpacing;
  out.offsetY = k * sample.ghostLift;
  out.rotate = sample.attackerRotate;
  out.alpha = clamp(sample.ghostAlpha * (1 - (k - 1) / (n + 1)), 0, 1);
  out.colorIndex = k % 2 === 1 ? 0 : 1;

  const past = Math.max(p.start, sample.timelineFrame - k * Math.min(2, p.poseHold));
  const ref = attackerPoseAt(p, past);
  out.sheet = ref.sheet;
  out.frameIndex = ref.frame;
  return out;
}
