// Deterministic multi-phase super attack choreography for all fighters.
//
// Pure logic: no DOM, no canvas, no randomness. The renderer samples this module every
// frame to drive the fighter's pose, body transform (lunge / lift / tilt / squash-stretch),
// afterimage ghosts, camera framing, extra render-only shake, impact frames and the
// bespoke VFX channels of each super. Gameplay (hitboxes, damage, meter, frame data)
// lives in fighters.ts / combat.ts and is never touched from here.
//
// Timeline convention ("tl"):
//   - During the global super-flash freeze, moveFrame stays at 0 while
//     state.superFlashFrames counts down N..1. That maps to tl = -N..-1.
//   - Once the freeze ends, tl = moveFrame (0..totalFrames-1).
// So a super is one continuous timeline from -flashFrames to totalFrames-1.
//
// The flash is a full ~1 second (60 frame) dramatic load-up in three beats:
//   Beat 1 (-60..-43): instant arena blackout, camera punch-zoom, inward energy vortex,
//                      contracting vacuum shock-ring, ground cracking, rising rumble.
//   Beat 2 (-42..-23): explosive power surge, cut-in banner whip-in & hold, concentric aura
//                      rings and rising energy pillars.
//   Beat 3 (-22..-1):  banner gone (fighter 100% visible), max-power coil, blinding core flare,
//                      converging screen-wide speedlines, pre-release impact flash at -2 / -1.

import { SUPER_FLASH_FRAMES } from './types';
import type { Facing, FighterId, SpriteSheetKey } from './types';

export type SuperStage = 'flash' | 'startup' | 'active' | 'finisher' | 'recovery';
export type SuperEase = 'linear' | 'in' | 'out' | 'inOut' | 'snap';
/**
 * Impact frame looks:
 * - white: brief white-hot screen flash.
 * - flash: inverted frame (dark screen, glowing white silhouettes, accent burst rays).
 * - ink: manga frame (paper-white screen, black silhouettes, crimson speed lines).
 */
export type SuperImpactStyle = 'white' | 'flash' | 'ink';
/** What an impact frame is synced to in the move's real frame data. */
export type SuperImpactSync = 'hit' | 'projectile' | 'flourish';

/** Local, facing-relative body transform. +x = forward, -y = up, +rot = lean forward. */
export interface SuperBodyKey {
  readonly x: number;
  readonly y: number;
  readonly rot: number;
  readonly skew: number;
  readonly sx: number;
  readonly sy: number;
}

export interface SuperPoseRef {
  readonly sheet: SpriteSheetKey;
  readonly frame: number;
}

export interface SuperJitter {
  readonly x: number;
  readonly y: number;
  readonly rot: number;
  /** Frames per half-cycle (square) or full cycle (sine). */
  readonly period: number;
  readonly wave: 'square' | 'sine';
}

export interface SuperCamera {
  readonly zoom: number;
  /** Facing-relative horizontal focus offset from the fighter (px). */
  readonly focusX: number;
  /** Vertical focus offset from the fighter's feet (px, negative = up). */
  readonly focusY: number;
  /** Camera follow lerp (0..1). */
  readonly lerp: number;
}

export interface SuperPhaseSpec {
  readonly name: string;
  /** Inclusive start timeline frame. */
  readonly start: number;
  /** Exclusive end timeline frame. */
  readonly end: number;
  readonly stage: SuperStage;
  /** Sprite poses cycled across the phase, `poseHold` frames each. */
  readonly poses: readonly SuperPoseRef[];
  readonly poseHold: number;
  readonly from: SuperBodyKey;
  readonly to: SuperBodyKey;
  readonly ease: SuperEase;
  readonly jitter?: SuperJitter;
  /** Forward thrust (px) added on each strike, decaying over the strike's life. */
  readonly snap?: number;
  readonly ghosts: number;
  /** Horizontal spacing (px) of each ghost behind the body. */
  readonly ghostSpacing: number;
  /** Vertical spacing (px) of each ghost (positive = trail below the body). */
  readonly ghostLift: number;
  readonly ghostAlpha: number;
  readonly cam: SuperCamera;
  /** Render-only screen shake amplitude (px). */
  readonly shake: number;
  /** Arena darkening / domain overlay strength (0..1). */
  readonly darken: number;
}

export interface SuperStrikeSpec {
  /** Timeline frame of the strike (synced to a real hit window or projectile spawn). */
  readonly frame: number;
  /** Local strike direction in radians (0 = forward, negative = upward). */
  readonly angle: number;
  /** Strike reach in px. */
  readonly reach: number;
  /** Local origin of the strike VFX. */
  readonly x: number;
  readonly y: number;
  /** Which limb / side (alternates for barrages). */
  readonly side: 1 | -1;
  /** VFX lifetime in frames. */
  readonly life: number;
}

export interface SuperImpactSpec {
  readonly frame: number;
  readonly style: SuperImpactStyle;
  /** 0..1 */
  readonly strength: number;
  /** Render ticks the impact frame stays on screen. */
  readonly duration: number;
  readonly sync: SuperImpactSync;
}

export interface SuperPalette {
  readonly primary: string;
  readonly secondary: string;
  /** Near-white core color. */
  readonly hot: string;
  /** Third signature color (embers, sakura, magma, ...). */
  readonly accent: string;
  /** Deep shadow color for domains, voids and ink. */
  readonly shadow: string;
}

/** Bespoke per-fighter VFX tuning consumed by the renderer. */
export interface SuperVfxTuning {
  /** Rings / orbits / talismans / blades drawn around the fighter. */
  readonly ringCount: number;
  /** Particles (embers, shards, petals, kunai) per layer. */
  readonly particleCount: number;
  /** Radius of the finisher burst (px). */
  readonly burstRadius: number;
  /** Forward reach of the signature finisher (px). */
  readonly reach: number;
  /** Rotation speed of orbiting VFX (radians per timeline frame). */
  readonly spinRate: number;
  /** Local (facing-relative) point of the climactic finisher impact. */
  readonly impactX: number;
  readonly impactY: number;
}

export interface SuperChoreography {
  readonly fighterId: FighterId;
  readonly moveName: string;
  readonly flashFrames: number;
  readonly totalFrames: number;
  readonly palette: SuperPalette;
  readonly vfx: SuperVfxTuning;
  readonly phases: readonly SuperPhaseSpec[];
  readonly strikes: readonly SuperStrikeSpec[];
  readonly impacts: readonly SuperImpactSpec[];
  /** Timeline frame of the climactic finisher impact. */
  readonly finisherFrame: number;
  /** Frames the finisher burst takes to fully expand. */
  readonly burstFrames: number;
}

/** Load-up beat boundaries on the canonical 60-frame flash timeline. */
export const SUPER_LOADUP_BEATS = {
  /** Beat 1 start: blackout, punch-zoom, vortex, vacuum ring, ground cracks. */
  blackout: -60,
  /** Beat 2 start: power surge, cut-in banner, aura rings, energy pillars. */
  surge: -42,
  /** Beat 3 start: banner gone, max-power climax, converging speedlines, core flare. */
  climax: -22,
  /** Pre-release impact flash frames (-2, -1) right before time snaps back. */
  releaseFlash: -2,
} as const;

/** Cut-in banner timing inside beat 2 (canonical frames). */
export const SUPER_BANNER_IN_FRAMES = 5;
export const SUPER_BANNER_OUT_FRAMES = 4;
/** Frames after the freeze during which the release eruption plays. */
export const SUPER_RELEASE_FRAMES = 12;

/** Deterministic load-up sample (all channels 0..1 unless noted). */
export interface SuperLoadup {
  /** True while inside the super freeze. */
  active: boolean;
  /** 0 = not loading, 1..3 = beat. */
  beat: 0 | 1 | 2 | 3;
  beatProgress: number;
  /** Canonical frames since activation (0..59). */
  elapsed: number;
  /** Arena blackout strength. */
  blackout: number;
  /** Deep edge vignette. */
  vignette: number;
  /** Camera punch-zoom kick (slams in on beat 1, re-kicks on the surge and the release). */
  punch: number;
  /** Inward-sucking energy vortex. */
  vortex: number;
  /** Vacuum shock-ring contraction (0 = wide, 1 = collapsed onto the fighter). */
  vacuumRing: number;
  /** Ground crack growth beneath the fighter. */
  crack: number;
  /** Rising tension rumble across the whole load-up. */
  rumble: number;
  /** Explosive power surge burst at the start of beat 2 (1 -> 0). */
  surge: number;
  /** Cut-in banner whip-in (0 -> 1). */
  bannerIn: number;
  /** Cut-in banner whip-off (0 -> 1; 1 = fully off-screen). */
  bannerOut: number;
  bannerVisible: boolean;
  /** Expanding concentric aura rings. */
  auraRings: number;
  /** Rising energy pillars. */
  pillars: number;
  /** Beat 3 climax progress. */
  climax: number;
  /** Converging screen-wide speedlines. */
  converge: number;
  /** Blinding core flare at the fighter's chest. */
  coreFlare: number;
  /** Glowing eyes / silhouette outline. */
  eyeGlow: number;
  /** Pre-release impact flash (0.55 at -2, 1 at -1). */
  releaseFlash: number;
}

/** Mutable, reusable per-fighter sample (zero allocations per frame). */
export interface SuperAnimFrame {
  active: boolean;
  fighterId: FighterId;
  choreo: SuperChoreography | null;
  phase: SuperPhaseSpec | null;
  timeline: number;
  stage: SuperStage;
  phaseIndex: number;
  phaseName: string;
  /** 0..1 linear progress inside the current phase. */
  phaseProgress: number;
  /** 0..1 eased progress inside the current phase. */
  phaseEased: number;
  /** 0..1 across flash + move. */
  totalProgress: number;
  /** 0..1 flash charge (1 after the flash). */
  charge: number;
  /** 0..1 aura / energy intensity. */
  aura: number;
  facing: Facing;
  // Pose
  sheet: SpriteSheetKey;
  frameIndex: number;
  // Local body transform
  offsetX: number;
  offsetY: number;
  rotate: number;
  skewX: number;
  scaleX: number;
  scaleY: number;
  /** offsetX in world space (offsetX * facing). */
  worldOffsetX: number;
  // Ghosts
  ghostCount: number;
  ghostSpacing: number;
  ghostLift: number;
  ghostAlpha: number;
  // Camera
  camZoom: number;
  camFocusX: number;
  camFocusY: number;
  camFocusWorldX: number;
  camLerp: number;
  // Feel
  shake: number;
  darken: number;
  /** Rotation angle for orbiting VFX (radians). */
  spin: number;
  // Strikes
  strikeIndex: number;
  strikeAge: number;
  /** 0..1 progress through the latest strike's life (1 = expired). */
  strikeT: number;
  strikeSide: 1 | -1;
  // Impact frames
  /** Timeline frame of the impact currently on screen, or -1. */
  impactKey: number;
  impactStyle: SuperImpactStyle;
  impactStrength: number;
  impactDuration: number;
  impactAge: number;
  // Finisher burst
  /** 0..1 burst expansion after finisherFrame. */
  burst: number;
  burstActive: boolean;
  /** Load-up beat sample (inactive after the freeze). */
  load: SuperLoadup;
  /** 0..1 release eruption right after the freeze snaps back (1 at tl 0, fading out). */
  release: number;
}

export interface SuperGhost {
  offsetX: number;
  offsetY: number;
  alpha: number;
  /** 0 = primary color, 1 = secondary color. */
  colorIndex: 0 | 1;
  sheet: SpriteSheetKey;
  frameIndex: number;
}

/** Hard limits every sampled body transform stays within. */
export const SUPER_BODY_LIMITS = {
  offsetX: 48,
  offsetY: 48,
  rotate: 0.45,
  skewX: 0.45,
  scaleMin: 0.97,
  scaleMax: 1.03,
} as const;

export const SUPER_MAX_GHOSTS = 6;
export const SUPER_MAX_ZOOM = 1.36;
export const SUPER_MAX_SHAKE = 12;

// ---------------------------------------------------------------------------
// Authoring helpers
// ---------------------------------------------------------------------------

function key(x: number, y: number, rot: number, skew: number, sx: number, sy: number): SuperBodyKey {
  return { x, y, rot, skew, sx, sy };
}

const NEUTRAL: SuperBodyKey = key(0, 0, 0, 0, 1, 1);

function pose(sheet: SpriteSheetKey, frame: number): SuperPoseRef {
  return { sheet, frame };
}

function cam(zoom: number, focusX: number, focusY: number, lerp = 0.16): SuperCamera {
  return { zoom, focusX, focusY, lerp };
}

interface PhaseInit {
  name: string;
  start: number;
  end: number;
  stage: SuperStage;
  poses: SuperPoseRef[];
  poseHold?: number;
  from: SuperBodyKey;
  to: SuperBodyKey;
  ease?: SuperEase;
  jitter?: SuperJitter;
  snap?: number;
  ghosts?: number;
  ghostSpacing?: number;
  ghostLift?: number;
  ghostAlpha?: number;
  cam: SuperCamera;
  shake?: number;
  darken?: number;
}

function phase(p: PhaseInit): SuperPhaseSpec {
  return {
    name: p.name,
    start: p.start,
    end: p.end,
    stage: p.stage,
    poses: p.poses,
    poseHold: Math.max(1, p.poseHold ?? p.end - p.start),
    from: p.from,
    to: p.to,
    ease: p.ease ?? 'out',
    jitter: p.jitter,
    snap: p.snap,
    ghosts: p.ghosts ?? 0,
    ghostSpacing: p.ghostSpacing ?? 0,
    ghostLift: p.ghostLift ?? 0,
    ghostAlpha: p.ghostAlpha ?? 0.6,
    cam: p.cam,
    shake: p.shake ?? 0,
    darken: p.darken ?? 0,
  };
}

function strike(
  frame: number,
  angle: number,
  reach: number,
  x: number,
  y: number,
  side: 1 | -1,
  life = 6,
): SuperStrikeSpec {
  return { frame, angle, reach, x, y, side, life };
}

function impact(
  frame: number,
  style: SuperImpactStyle,
  strength: number,
  duration: number,
  sync: SuperImpactSync,
): SuperImpactSpec {
  return { frame, style, strength, duration, sync };
}

const square = (x: number, y: number, rot: number, period: number): SuperJitter => ({
  x,
  y,
  rot,
  period,
  wave: 'square',
});
const sine = (x: number, y: number, rot: number, period: number): SuperJitter => ({
  x,
  y,
  rot,
  period,
  wave: 'sine',
});

// ---------------------------------------------------------------------------
// 1. KAEL — INFERNO METEOR
// hitWindows 6-11 / 12-17 / 18-24, infernoWave projectile at 23, total 52.
// ---------------------------------------------------------------------------
const KAEL_COIL = key(-6, 4, -0.04, 0.05, 1.015, 0.98);
const KAEL_IGNITE = key(-9, 6, -0.05, 0.07, 1.018, 0.977);
const KAEL_RELEASE = key(-12, 8, -0.06, 0.1, 1.019, 0.976);
const KAEL_DASH = key(12, 3, 0.06, -0.18, 1.024, 0.981);
const KAEL_RUSH_END = key(18, 2, 0.08, -0.18, 1.024, 0.983);
const KAEL_HELIX_END = key(14, -8, 0.0, -0.08, 1.016, 1.01);
const KAEL_METEOR_TOP = key(6, -36, -0.12, 0.04, 0.985, 1.03);
const KAEL_DETONATE_END = key(4, -10, -0.04, 0, 1, 1.017);

const KAEL_OVERLOAD = key(-14, 9, -0.07, 0.12, 1.022, 0.974);

const KAEL: SuperChoreography = {
  fighterId: 'kael',
  moveName: 'INFERNO METEOR',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 52,
  palette: {
    primary: '#facc15',
    secondary: '#fbbf24',
    hot: '#fff7d6',
    accent: '#ff5a1f',
    shadow: '#1a0802',
  },
  vfx: { ringCount: 3, particleCount: 16, burstRadius: 210, reach: 170, spinRate: 0.16, impactX: 104, impactY: -176 },
  phases: [
    phase({
      name: 'solar-coil',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: KAEL_COIL,
      cam: cam(1.36, 6, -116, 0.34),
      shake: 1.5,
    }),
    phase({
      name: 'chakra-ignite',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: KAEL_COIL,
      to: KAEL_IGNITE,
      jitter: square(1.5, 0, 0, 2),
      cam: cam(1.24, 10, -128, 0.14),
      shake: 3,
    }),
    phase({
      name: 'inferno-overload',
      start: SUPER_LOADUP_BEATS.climax,
      end: -3,
      stage: 'flash',
      poses: [pose('attacks', 3)],
      from: KAEL_IGNITE,
      to: KAEL_RELEASE,
      ease: 'in',
      jitter: square(2, 0, 0, 1),
      cam: cam(1.32, 0, -114, 0.2),
      shake: 4,
    }),
    phase({
      name: 'flare-release',
      start: -3,
      end: 0,
      stage: 'flash',
      poses: [pose('attacks', 3)],
      from: KAEL_RELEASE,
      to: KAEL_OVERLOAD,
      ease: 'in',
      cam: cam(1.36, 0, -110, 0.3),
      shake: 5.5,
    }),
    phase({
      name: 'plasma-dash',
      start: 0,
      end: 6,
      stage: 'startup',
      poses: [pose('attacks', 3)],
      from: KAEL_RELEASE,
      to: KAEL_DASH,
      ease: 'in',
      ghosts: 3,
      ghostSpacing: 22,
      ghostAlpha: 0.55,
      cam: cam(1.2, 60, -110),
      shake: 1,
    }),
    phase({
      name: 'plasma-rush',
      start: 6,
      end: 18,
      stage: 'active',
      poses: [pose('attacks', 0), pose('attacks', 1), pose('specials', 0), pose('attacks', 1)],
      poseHold: 2,
      from: KAEL_DASH,
      to: KAEL_RUSH_END,
      ease: 'linear',
      jitter: square(5, -2, 0.03, 2),
      snap: 10,
      ghosts: 4,
      ghostSpacing: 18,
      ghostAlpha: 0.6,
      cam: cam(1.24, 74, -116),
      shake: 2.5,
      darken: 0.2,
    }),
    phase({
      name: 'dragon-helix',
      start: 18,
      end: 22,
      stage: 'active',
      poses: [pose('specials', 0)],
      from: KAEL_RUSH_END,
      to: KAEL_HELIX_END,
      jitter: square(0, 0, 0.05, 1),
      ghosts: 5,
      ghostSpacing: 16,
      ghostAlpha: 0.66,
      cam: cam(1.26, 80, -124),
      shake: 3.5,
      darken: 0.3,
    }),
    phase({
      name: 'meteor-uppercut',
      start: 22,
      end: 30,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: key(12, -4, -0.02, 0, 0.986, 1.024),
      to: KAEL_METEOR_TOP,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 2,
      ghostLift: 14,
      ghostAlpha: 0.7,
      cam: cam(1.3, 70, -150, 0.2),
      shake: 5,
      darken: 0.45,
    }),
    phase({
      name: 'solar-detonation',
      start: 30,
      end: 38,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: KAEL_METEOR_TOP,
      to: KAEL_DETONATE_END,
      ease: 'in',
      ghosts: 2,
      ghostSpacing: 0,
      ghostLift: -10,
      ghostAlpha: 0.4,
      cam: cam(1.18, 90, -130),
      shake: 2.5,
      darken: 0.35,
    }),
    phase({
      name: 'ember-settle',
      start: 38,
      end: 52,
      stage: 'recovery',
      poses: [pose('specials', 0), pose('idle', 0)],
      poseHold: 8,
      from: KAEL_DETONATE_END,
      to: NEUTRAL,
      cam: cam(1.08, 30, -110, 0.1),
      shake: 0,
      darken: 0.2,
    }),
  ],
  strikes: [
    strike(6, -0.12, 128, 42, -150, 1, 5),
    strike(8, 0.1, 132, 44, -126, -1, 5),
    strike(10, -0.2, 136, 44, -160, 1, 5),
    strike(12, 0.04, 140, 46, -138, -1, 5),
    strike(14, -0.08, 140, 46, -148, 1, 5),
    strike(16, 0.12, 144, 46, -128, -1, 5),
    strike(18, 0, 150, 40, -140, 1, 6),
    strike(22, -1.25, 170, 36, -170, 1, 9),
  ],
  impacts: [
    impact(18, 'white', 0.55, 2, 'hit'),
    impact(23, 'flash', 1, 4, 'projectile'),
  ],
  finisherFrame: 23,
  burstFrames: 13,
};

// ---------------------------------------------------------------------------
// 2. YUMI — CYBER TEMPEST
// hitWindows 5-10 / 11-16 / 17-22 / 23-28 / 29-35, total 55.
// ---------------------------------------------------------------------------
const YUMI_CROUCH = key(-4, 8, 0, 0.04, 1.01, 0.976);
const YUMI_LOCK = key(-8, 10, 0.04, 0.07, 1.013, 0.974);
const YUMI_STEP = key(22, 0, 0.06, -0.26, 1.029, 0.979);
const YUMI_CROSS_END = key(20, -4, 0.04, -0.2, 1.024, 0.986);
const YUMI_BLOSSOM_START = key(28, -6, 0.1, -0.3, 1.03, 0.983);
const YUMI_BLOSSOM_END = key(14, 0, 0.04, -0.1, 1.017, 0.992);
const YUMI_SHEATHE = key(4, 2, -0.03, 0.04, 1.01, 0.984);

const YUMI_DRAW = key(-10, 11, 0.05, 0.09, 1.016, 0.971);

const YUMI: SuperChoreography = {
  fighterId: 'yumi',
  moveName: 'CYBER TEMPEST',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 55,
  palette: {
    primary: '#00e5ff',
    secondary: '#c04dff',
    hot: '#e8fdff',
    accent: '#ff7ad9',
    shadow: '#04081a',
  },
  vfx: { ringCount: 4, particleCount: 18, burstRadius: 200, reach: 230, spinRate: 0.09, impactX: 150, impactY: -128 },
  phases: [
    phase({
      name: 'iaido-crouch',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('attacks', 3)],
      from: NEUTRAL,
      to: YUMI_CROUCH,
      cam: cam(1.36, 20, -96, 0.34),
      shake: 1,
    }),
    phase({
      name: 'reticle-lock',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('attacks', 3)],
      from: YUMI_CROUCH,
      to: YUMI_LOCK,
      cam: cam(1.24, 40, -104, 0.14),
      shake: 2,
    }),
    phase({
      name: 'blade-glint',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('attacks', 3)],
      from: YUMI_LOCK,
      to: YUMI_DRAW,
      ease: 'in',
      jitter: square(1, 0, 0, 1),
      cam: cam(1.34, 36, -98, 0.22),
      shake: 3,
    }),
    phase({
      name: 'flash-step',
      start: 0,
      end: 5,
      stage: 'startup',
      poses: [pose('specials', 0)],
      from: YUMI_LOCK,
      to: YUMI_STEP,
      ease: 'in',
      ghosts: 4,
      ghostSpacing: 30,
      ghostAlpha: 0.6,
      cam: cam(1.18, 70, -110),
      shake: 1,
      darken: 0.15,
    }),
    phase({
      name: 'tempest-cross',
      start: 5,
      end: 29,
      stage: 'active',
      poses: [pose('specials', 0), pose('attacks', 1), pose('attacks', 2), pose('specials', 1)],
      poseHold: 6,
      from: YUMI_STEP,
      to: YUMI_CROSS_END,
      ease: 'linear',
      jitter: square(0, -6, 0.02, 6),
      snap: 14,
      ghosts: 5,
      ghostSpacing: 34,
      ghostAlpha: 0.62,
      cam: cam(1.18, 86, -116),
      shake: 2,
      darken: 0.3,
    }),
    phase({
      name: 'blossom-cross',
      start: 29,
      end: 36,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: YUMI_BLOSSOM_START,
      to: YUMI_BLOSSOM_END,
      ghosts: 6,
      ghostSpacing: 26,
      ghostAlpha: 0.7,
      cam: cam(1.28, 80, -120, 0.2),
      shake: 4,
      darken: 0.42,
    }),
    phase({
      name: 'sheathe-click',
      start: 36,
      end: 44,
      stage: 'finisher',
      poses: [pose('specials', 3)],
      from: YUMI_BLOSSOM_END,
      to: YUMI_SHEATHE,
      cam: cam(1.3, 30, -116, 0.18),
      shake: 1,
      darken: 0.38,
    }),
    phase({
      name: 'zanshin',
      start: 44,
      end: 55,
      stage: 'recovery',
      poses: [pose('idle', 0)],
      from: YUMI_SHEATHE,
      to: NEUTRAL,
      cam: cam(1.08, 30, -110, 0.1),
      darken: 0.22,
    }),
  ],
  strikes: [
    strike(5, -0.5, 200, 30, -120, 1, 7),
    strike(11, 0.7, 210, 30, -150, -1, 7),
    strike(17, -1.2, 190, 40, -90, 1, 7),
    strike(23, 0.18, 220, 20, -130, -1, 7),
    strike(29, -0.78, 240, 40, -130, 1, 9),
    strike(31, 0.78, 240, 40, -130, -1, 9),
  ],
  impacts: [
    impact(29, 'white', 0.6, 2, 'hit'),
    impact(40, 'flash', 1, 4, 'flourish'),
  ],
  finisherFrame: 40,
  burstFrames: 12,
};

// ---------------------------------------------------------------------------
// 3. GAIUS — EARTHSHAKER
// hitWindows 7-13 / 14-20 / 21-29, exSeismicWave projectile at 22, total 56.
// ---------------------------------------------------------------------------
const GAIUS_ROAR = key(0, -2, -0.05, 0.04, 1.022, 1.016);
const GAIUS_HEAT = key(-4, 0, -0.06, 0.06, 1.024, 1.01);
const GAIUS_RAISE = key(4, -14, -0.08, 0.04, 0.992, 1.029);
const GAIUS_SLAM = key(14, 10, 0.14, -0.12, 1.03, 0.97);
const GAIUS_SLAM_END = key(12, 8, 0.1, -0.08, 1.026, 0.974);
const GAIUS_FISSURE_END = key(14, 4, 0.06, -0.12, 1.024, 0.981);
const GAIUS_UPPER_TOP = key(8, -22, -0.14, 0.06, 0.989, 1.03);
const GAIUS_SHATTER_END = key(4, -4, -0.04, 0.02, 1.02, 1.02);

const GAIUS_COIL = key(-6, 4, -0.08, 0.08, 1.026, 0.987);

const GAIUS: SuperChoreography = {
  fighterId: 'gaius',
  moveName: 'EARTHSHAKER',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 56,
  palette: {
    primary: '#e63946',
    secondary: '#ffb703',
    hot: '#fff1c9',
    accent: '#ff6a00',
    shadow: '#160604',
  },
  vfx: { ringCount: 5, particleCount: 18, burstRadius: 230, reach: 340, spinRate: 0.05, impactX: 60, impactY: -150 },
  phases: [
    phase({
      name: 'oni-roar',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: GAIUS_ROAR,
      jitter: square(2, 0, 0, 2),
      cam: cam(1.34, 0, -100, 0.34),
      shake: 4,
    }),
    phase({
      name: 'superheat-vent',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: GAIUS_ROAR,
      to: GAIUS_HEAT,
      jitter: square(2.5, 1, 0, 2),
      cam: cam(1.24, 0, -116, 0.14),
      shake: 5,
    }),
    phase({
      name: 'magma-overload',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: GAIUS_HEAT,
      to: GAIUS_COIL,
      ease: 'in',
      jitter: square(3, 1, 0, 1),
      cam: cam(1.32, 0, -98, 0.2),
      shake: 6.5,
    }),
    phase({
      name: 'titan-raise',
      start: 0,
      end: 7,
      stage: 'startup',
      poses: [pose('reactions', 3)],
      from: GAIUS_HEAT,
      to: GAIUS_RAISE,
      ghosts: 2,
      ghostSpacing: 6,
      ghostLift: 6,
      ghostAlpha: 0.45,
      cam: cam(1.2, 20, -136),
      shake: 1.5,
    }),
    phase({
      name: 'tectonic-slam',
      start: 7,
      end: 14,
      stage: 'active',
      poses: [pose('attacks', 3)],
      from: GAIUS_SLAM,
      to: GAIUS_SLAM_END,
      ease: 'snap',
      ghosts: 3,
      ghostSpacing: 4,
      ghostLift: -14,
      ghostAlpha: 0.55,
      cam: cam(1.16, 70, -70, 0.2),
      shake: 7,
      darken: 0.25,
    }),
    phase({
      name: 'magma-fissure',
      start: 14,
      end: 21,
      stage: 'active',
      poses: [pose('specials', 0), pose('attacks', 0)],
      poseHold: 3,
      from: GAIUS_SLAM_END,
      to: GAIUS_FISSURE_END,
      jitter: square(2, 1, 0, 1),
      snap: 8,
      ghosts: 2,
      ghostSpacing: 14,
      ghostAlpha: 0.45,
      cam: cam(1.12, 130, -90),
      shake: 5,
      darken: 0.3,
    }),
    phase({
      name: 'ironclad-uppercut',
      start: 21,
      end: 30,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: key(10, 6, -0.02, 0, 1, 0.983),
      to: GAIUS_UPPER_TOP,
      ease: 'snap',
      ghosts: 4,
      ghostSpacing: 2,
      ghostLift: 12,
      ghostAlpha: 0.66,
      cam: cam(1.26, 60, -150, 0.2),
      shake: 9,
      darken: 0.45,
    }),
    phase({
      name: 'ground-shatter',
      start: 30,
      end: 40,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: GAIUS_UPPER_TOP,
      to: GAIUS_SHATTER_END,
      ease: 'in',
      ghosts: 1,
      ghostLift: -8,
      ghostAlpha: 0.35,
      cam: cam(1.14, 90, -110),
      shake: 4,
      darken: 0.35,
    }),
    phase({
      name: 'steam-settle',
      start: 40,
      end: 56,
      stage: 'recovery',
      poses: [pose('specials', 0), pose('idle', 0)],
      poseHold: 9,
      from: GAIUS_SHATTER_END,
      to: NEUTRAL,
      cam: cam(1.06, 30, -110, 0.1),
      darken: 0.18,
    }),
  ],
  strikes: [
    strike(7, 1.35, 140, 50, -60, 1, 8),
    strike(10, 1.2, 160, 60, -40, -1, 6),
    strike(14, 0, 300, 60, 0, 1, 8),
    strike(17, 0, 320, 80, 0, -1, 8),
    strike(21, -1.3, 180, 40, -150, 1, 9),
  ],
  impacts: [
    impact(7, 'white', 0.7, 2, 'hit'),
    impact(21, 'flash', 1, 4, 'hit'),
  ],
  finisherFrame: 21,
  burstFrames: 16,
};

// ---------------------------------------------------------------------------
// 4. NYX: STARFALL REQUIEM
// hitWindows 9-12 / 15-18 / 21-24 / 27-30 / 36-42, total 68. All melee, no projectile.
// ---------------------------------------------------------------------------
const NYX_LOTUS = key(0, -14, 0, 0, 1, 1.02);
const NYX_CONSTELLATION = key(0, -24, 0, 0, 1.02, 1.02);
const NYX_GLIDE = key(10, -16, 0.06, -0.16, 1.024, 0.986);
const NYX_WALTZ = key(8, -14, 0.02, -0.1, 1.018, 0.989);
const NYX_WALTZ_END = key(12, -14, 0.04, -0.12, 1.019, 0.987);
const NYX_ZENITH = key(-10, -26, -0.1, 0.1, 0.994, 1.019);
const NYX_STARFALL = key(26, -12, 0.12, -0.24, 1.03, 0.983);
const NYX_STARFALL_END = key(12, -4, 0.04, -0.08, 1.018, 0.989);

const NYX_ASCEND = key(0, -30, -0.02, 0.02, 1.017, 1.017);

const NYX: SuperChoreography = {
  fighterId: 'nyx',
  moveName: 'STARFALL REQUIEM',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 68,
  palette: {
    primary: '#c04dff',
    secondary: '#00e5ff',
    hot: '#f3e8ff',
    accent: '#ff5ad1',
    shadow: '#07021a',
  },
  vfx: { ringCount: 8, particleCount: 20, burstRadius: 210, reach: 190, spinRate: 0.12, impactX: 112, impactY: -128 },
  phases: [
    phase({
      name: 'astral-lotus',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: NYX_LOTUS,
      jitter: sine(0, 3, 0, 16),
      cam: cam(1.34, 10, -140, 0.34),
      shake: 0.5,
    }),
    phase({
      name: 'constellation-weave',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NYX_LOTUS,
      to: NYX_CONSTELLATION,
      jitter: sine(0, 3, 0, 16),
      cam: cam(1.24, 10, -154, 0.14),
      shake: 1,
    }),
    phase({
      name: 'eclipse-ascension',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NYX_CONSTELLATION,
      to: NYX_ASCEND,
      jitter: sine(0, 2, 0, 12),
      cam: cam(1.32, 10, -158, 0.2),
      shake: 2,
    }),
    phase({
      name: 'comet-glide',
      start: 0,
      end: 9,
      stage: 'startup',
      poses: [pose('specials', 0)],
      from: NYX_CONSTELLATION,
      to: NYX_GLIDE,
      ghosts: 4,
      ghostSpacing: 20,
      ghostAlpha: 0.5,
      cam: cam(1.2, 60, -126),
      shake: 1,
      darken: 0.35,
    }),
    phase({
      name: 'starblade-waltz',
      start: 9,
      end: 31,
      stage: 'active',
      // One pose per slash: strikes land at 9, 15, 21 and 27
      poses: [pose('specials', 2), pose('attacks', 1), pose('attacks', 2), pose('specials', 1)],
      poseHold: 6,
      from: NYX_WALTZ,
      to: NYX_WALTZ_END,
      ease: 'linear',
      snap: 12,
      ghosts: 3,
      ghostSpacing: 18,
      ghostAlpha: 0.5,
      cam: cam(1.2, 74, -120),
      shake: 2,
      darken: 0.42,
    }),
    phase({
      name: 'zenith-coil',
      start: 31,
      end: 36,
      stage: 'active',
      poses: [pose('specials', 3)],
      from: NYX_WALTZ_END,
      to: NYX_ZENITH,
      ghosts: 2,
      ghostSpacing: 8,
      ghostAlpha: 0.4,
      cam: cam(1.26, 70, -130, 0.2),
      shake: 1.5,
      darken: 0.55,
    }),
    phase({
      name: 'starfall-cut',
      start: 36,
      end: 50,
      stage: 'finisher',
      poses: [pose('specials', 2)],
      from: NYX_STARFALL,
      to: NYX_STARFALL_END,
      ghosts: 5,
      ghostSpacing: 24,
      ghostAlpha: 0.65,
      cam: cam(1.2, 90, -120, 0.2),
      shake: 5,
      darken: 0.5,
    }),
    phase({
      name: 'astral-descent',
      start: 50,
      end: 68,
      stage: 'recovery',
      poses: [pose('specials', 0), pose('idle', 0)],
      poseHold: 10,
      from: NYX_STARFALL_END,
      to: NEUTRAL,
      cam: cam(1.06, 40, -110, 0.1),
      darken: 0.25,
    }),
  ],
  strikes: [
    strike(9, 0.5, 150, 14, -116, 1),
    strike(15, -0.5, 156, 14, -116, -1),
    strike(21, 0.15, 160, 14, -120, 1),
    strike(27, -0.7, 164, 14, -120, -1),
    strike(36, 0.6, 190, 10, -128, 1, 10),
  ],
  impacts: [
    impact(9, 'white', 0.6, 2, 'hit'),
    impact(36, 'flash', 1, 3, 'hit'),
  ],
  finisherFrame: 36,
  burstFrames: 13,
};

// ---------------------------------------------------------------------------
// 5. KAGE — PHANTOM MIRAGE
// hitWindows 6-10 / 11-15 / 17-21 / 22-26 / 28-35, teleports 4 / 16 / 27, total 54.
// ---------------------------------------------------------------------------
const KAGE_SEAL = key(0, 4, 0, 0.02, 1.008, 0.983);
const KAGE_SMOKE = key(-4, 8, -0.02, 0.06, 1.014, 0.976);
const KAGE_VANISH = key(0, 14, 0, 0, 1.021, 0.97);
const KAGE_BLITZ = key(10, 0, 0.06, -0.22, 1.026, 0.982);
const KAGE_BLITZ_END = key(16, 0, 0.08, -0.24, 1.029, 0.979);
const KAGE_VORTEX = key(12, -6, 0.04, -0.14, 1.019, 0.987);
const KAGE_VORTEX_END = key(8, -2, 0.02, -0.1, 1.017, 0.992);
const KAGE_ECLIPSE = key(26, -10, 0.12, -0.3, 1.03, 0.982);
const KAGE_ECLIPSE_END = key(14, 0, 0.04, -0.12, 1.019, 0.987);

const KAGE_DOMAIN = key(-2, 6, -0.01, 0.04, 1.013, 0.981);

const KAGE: SuperChoreography = {
  fighterId: 'kage',
  moveName: 'PHANTOM MIRAGE',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 54,
  palette: {
    primary: '#10ff88',
    secondary: '#5b4bff',
    hot: '#eafff4',
    accent: '#b8ffdf',
    shadow: '#03100a',
  },
  vfx: { ringCount: 8, particleCount: 18, burstRadius: 230, reach: 380, spinRate: 0.32, impactX: 140, impactY: -132 },
  phases: [
    phase({
      name: 'kuji-in-seal',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: KAGE_SEAL,
      jitter: square(1, 0, 0, 3),
      cam: cam(1.36, 0, -110, 0.34),
      shake: 0.5,
    }),
    phase({
      name: 'shadow-domain',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: KAGE_SEAL,
      to: KAGE_DOMAIN,
      cam: cam(1.24, 0, -118, 0.14),
      shake: 1.5,
    }),
    phase({
      name: 'smoke-burst',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 0)],
      from: KAGE_DOMAIN,
      to: KAGE_SMOKE,
      ease: 'in',
      cam: cam(1.32, 0, -104, 0.22),
      shake: 2.5,
    }),
    phase({
      name: 'vanish',
      start: 0,
      end: 4,
      stage: 'startup',
      poses: [pose('specials', 0)],
      from: KAGE_SMOKE,
      to: KAGE_VANISH,
      ease: 'in',
      ghosts: 2,
      ghostSpacing: 10,
      ghostLift: 4,
      ghostAlpha: 0.4,
      cam: cam(1.2, 40, -110),
      darken: 0.25,
    }),
    phase({
      name: 'clone-blitz',
      start: 4,
      end: 16,
      stage: 'active',
      poses: [pose('specials', 1), pose('attacks', 1)],
      poseHold: 5,
      from: KAGE_BLITZ,
      to: KAGE_BLITZ_END,
      ease: 'linear',
      snap: 14,
      ghosts: 4,
      ghostSpacing: 28,
      ghostAlpha: 0.6,
      cam: cam(1.2, 50, -112),
      shake: 2,
      darken: 0.35,
    }),
    phase({
      name: 'shuriken-vortex',
      start: 16,
      end: 27,
      stage: 'active',
      poses: [pose('attacks', 2), pose('specials', 0), pose('attacks', 1)],
      poseHold: 4,
      from: KAGE_VORTEX,
      to: KAGE_VORTEX_END,
      ease: 'linear',
      jitter: square(0, 0, 0.06, 2),
      snap: 10,
      ghosts: 3,
      ghostSpacing: 20,
      ghostAlpha: 0.55,
      cam: cam(1.16, 60, -118),
      shake: 3,
      darken: 0.4,
    }),
    phase({
      name: 'eclipse-crescent',
      start: 27,
      end: 37,
      stage: 'finisher',
      poses: [pose('specials', 1)],
      from: KAGE_ECLIPSE,
      to: KAGE_ECLIPSE_END,
      ghosts: 6,
      ghostSpacing: 30,
      ghostAlpha: 0.7,
      cam: cam(1.28, 70, -124, 0.2),
      shake: 5,
      darken: 0.55,
    }),
    phase({
      name: 'shadow-settle',
      start: 37,
      end: 54,
      stage: 'recovery',
      poses: [pose('specials', 3), pose('idle', 0)],
      poseHold: 9,
      from: KAGE_ECLIPSE_END,
      to: NEUTRAL,
      cam: cam(1.06, 30, -110, 0.1),
      darken: 0.3,
    }),
  ],
  strikes: [
    strike(6, 0.55, 220, 30, -120, 1, 6),
    strike(11, -0.6, 220, 30, -120, -1, 6),
    strike(17, 2.4, 220, 40, -120, 1, 6),
    strike(22, -2.5, 220, 40, -120, -1, 6),
    strike(28, -0.35, 260, 30, -130, 1, 10),
  ],
  impacts: [
    impact(17, 'white', 0.45, 2, 'hit'),
    impact(28, 'ink', 1, 4, 'hit'),
  ],
  finisherFrame: 28,
  burstFrames: 12,
};

// ---------------------------------------------------------------------------
// 6. RAJA — EMPEROR'S NINE-LIMB FURY
// hitWindows 6-10 / 11-15 / 16-20 / 21-26 / 28-38, airborne launch at 28, total 58.
// ---------------------------------------------------------------------------
const RAJA_WAI = key(0, 2, -0.03, 0.02, 1.017, 0.992);
const RAJA_TIGER = key(-6, 8, 0.04, 0.06, 1.019, 0.976);
const RAJA_STALK = key(12, 2, 0.06, -0.18, 1.024, 0.986);
const RAJA_ELBOW_END = key(18, 0, 0.08, -0.18, 1.024, 0.983);
const RAJA_SPIN = key(14, -4, -0.1, 0, 1.017, 1);
const RAJA_SPIN_END = key(16, -8, 0.1, -0.06, 1.022, 0.995);
const RAJA_KNEE = key(20, -8, 0.08, -0.22, 1.029, 0.984);
const RAJA_KNEE_END = key(24, -14, 0.1, -0.24, 1.03, 0.981);
const RAJA_METEOR = key(10, -6, -0.12, 0.04, 0.984, 1.029);
const RAJA_METEOR_END = key(14, -4, 0.1, -0.1, 1.019, 0.987);

const RAJA_SPIRIT = key(-2, 4, 0, 0.04, 1.019, 0.987);

const RAJA: SuperChoreography = {
  fighterId: 'raja',
  moveName: "EMPEROR'S NINE-LIMB FURY",
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 58,
  palette: {
    primary: '#ff9500',
    secondary: '#e62e3d',
    hot: '#fff4c2',
    accent: '#ffd23f',
    shadow: '#1e0404',
  },
  vfx: { ringCount: 9, particleCount: 16, burstRadius: 220, reach: 190, spinRate: 0.42, impactX: 92, impactY: -200 },
  phases: [
    phase({
      name: 'wai-kru',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: RAJA_WAI,
      jitter: sine(3, 0, 0.04, 14),
      cam: cam(1.34, 0, -112, 0.34),
      shake: 1,
    }),
    phase({
      name: 'tiger-spirit',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: RAJA_WAI,
      to: RAJA_SPIRIT,
      jitter: sine(2, 0, 0.03, 10),
      cam: cam(1.22, 0, -140, 0.14),
      shake: 2.5,
    }),
    phase({
      name: 'tiger-stance',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: RAJA_SPIRIT,
      to: RAJA_TIGER,
      ease: 'in',
      jitter: square(1.5, 0, 0, 2),
      cam: cam(1.32, 0, -108, 0.22),
      shake: 3.5,
    }),
    phase({
      name: 'tiger-stalk',
      start: 0,
      end: 6,
      stage: 'startup',
      poses: [pose('attacks', 0)],
      from: RAJA_TIGER,
      to: RAJA_STALK,
      ease: 'in',
      ghosts: 3,
      ghostSpacing: 20,
      ghostAlpha: 0.5,
      cam: cam(1.2, 60, -112),
      shake: 1,
    }),
    phase({
      name: 'elbow-storm',
      start: 6,
      end: 16,
      stage: 'active',
      poses: [pose('attacks', 0), pose('attacks', 1)],
      poseHold: 5,
      from: RAJA_STALK,
      to: RAJA_ELBOW_END,
      ease: 'linear',
      jitter: square(3, -2, 0.03, 2),
      snap: 12,
      ghosts: 4,
      ghostSpacing: 22,
      ghostAlpha: 0.6,
      cam: cam(1.22, 74, -118),
      shake: 2.5,
      darken: 0.22,
    }),
    phase({
      name: 'roundhouse-arc',
      start: 16,
      end: 21,
      stage: 'active',
      poses: [pose('attacks', 2)],
      from: RAJA_SPIN,
      to: RAJA_SPIN_END,
      ease: 'inOut',
      ghosts: 5,
      ghostSpacing: 14,
      ghostAlpha: 0.62,
      cam: cam(1.22, 80, -124),
      shake: 3,
      darken: 0.28,
    }),
    phase({
      name: 'flying-knee',
      start: 21,
      end: 28,
      stage: 'active',
      poses: [pose('specials', 1)],
      from: RAJA_KNEE,
      to: RAJA_KNEE_END,
      snap: 10,
      ghosts: 5,
      ghostSpacing: 30,
      ghostAlpha: 0.66,
      cam: cam(1.24, 84, -128),
      shake: 3.5,
      darken: 0.32,
    }),
    phase({
      name: 'tiger-meteor-knee',
      start: 28,
      end: 41,
      stage: 'finisher',
      poses: [pose('specials', 2)],
      from: RAJA_METEOR,
      to: RAJA_METEOR_END,
      ghosts: 6,
      ghostSpacing: 4,
      ghostLift: 20,
      ghostAlpha: 0.7,
      cam: cam(1.22, 60, -190, 0.18),
      shake: 6,
      darken: 0.48,
    }),
    phase({
      name: 'mongkol-land',
      start: 41,
      end: 58,
      stage: 'recovery',
      poses: [pose('specials', 0), pose('specials', 3)],
      poseHold: 9,
      from: RAJA_METEOR_END,
      to: NEUTRAL,
      cam: cam(1.06, 30, -110, 0.1),
      darken: 0.22,
    }),
  ],
  strikes: [
    strike(6, -0.25, 120, 40, -160, 1, 5),
    strike(11, 0.25, 124, 40, -140, -1, 5),
    strike(16, 0.0, 150, 0, -150, 1, 6),
    strike(21, -0.35, 150, 40, -110, 1, 7),
    strike(28, -1.4, 220, 40, -110, 1, 12),
  ],
  impacts: [
    impact(21, 'white', 0.5, 2, 'hit'),
    impact(28, 'flash', 1, 4, 'hit'),
  ],
  finisherFrame: 28,
  burstFrames: 14,
};

// ---------------------------------------------------------------------------
// 7. KUROGANE — ECLIPSE JUDGMENT
// hitWindows 7-12 / 13-18 / 19-24 / 26-35, total 61.
// ---------------------------------------------------------------------------
const KURO_DOMAIN = key(0, 0, -0.02, 0.02, 1.017, 1.008);
const KURO_UNSHEATHE = key(-6, 6, 0.04, 0.06, 1.022, 0.978);
const KURO_DRAW = key(-10, 8, 0.06, 0.1, 1.024, 0.976);
const KURO_CRESCENT = key(22, 2, 0.1, -0.26, 1.03, 0.981);
const KURO_CRESCENT_END = key(14, 0, 0.06, -0.14, 1.022, 0.987);
const KURO_JET = key(6, -10, -0.08, 0.06, 0.989, 1.022);
const KURO_JET_TOP = key(16, -38, 0.12, -0.1, 1.017, 1.017);
const KURO_JUDGMENT = key(18, -30, 0.2, -0.16, 1.019, 1.019);
const KURO_JUDGMENT_END = key(14, 6, 0.16, -0.12, 1.026, 0.974);
const KURO_FADE_END = key(6, 2, 0.04, -0.04, 1.016, 0.99);

const KURO_COIL = key(-8, 7, 0.05, 0.08, 1.023, 0.977);

const KUROGANE: SuperChoreography = {
  fighterId: 'kurogane',
  moveName: 'ECLIPSE JUDGMENT',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 61,
  palette: {
    primary: '#ff1e42',
    secondary: '#f5b700',
    hot: '#fff2d0',
    accent: '#ff6a00',
    shadow: '#0a0206',
  },
  vfx: { ringCount: 5, particleCount: 14, burstRadius: 260, reach: 460, spinRate: 0.06, impactX: 96, impactY: -150 },
  phases: [
    phase({
      name: 'eclipse-domain',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: KURO_DOMAIN,
      cam: cam(1.34, 0, -128, 0.34),
      shake: 2,
    }),
    phase({
      name: 'odachi-unsheathe',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: KURO_DOMAIN,
      to: KURO_UNSHEATHE,
      jitter: square(2, 0, 0, 2),
      cam: cam(1.24, 10, -134, 0.14),
      shake: 3.5,
    }),
    phase({
      name: 'thruster-ignite',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: KURO_UNSHEATHE,
      to: KURO_COIL,
      ease: 'in',
      jitter: square(2.5, 0, 0, 1),
      cam: cam(1.32, 10, -122, 0.22),
      shake: 4.5,
    }),
    phase({
      name: 'thruster-draw',
      start: 0,
      end: 7,
      stage: 'startup',
      poses: [pose('specials', 3)],
      from: KURO_UNSHEATHE,
      to: KURO_DRAW,
      ease: 'in',
      ghosts: 2,
      ghostSpacing: 12,
      ghostAlpha: 0.45,
      cam: cam(1.2, 40, -116),
      shake: 1.5,
      darken: 0.55,
    }),
    phase({
      name: 'crescent-obliteration',
      start: 7,
      end: 19,
      stage: 'active',
      poses: [pose('specials', 1), pose('specials', 0)],
      poseHold: 6,
      from: KURO_CRESCENT,
      to: KURO_CRESCENT_END,
      ease: 'linear',
      snap: 16,
      ghosts: 5,
      ghostSpacing: 32,
      ghostAlpha: 0.62,
      cam: cam(1.12, 80, -116),
      shake: 3,
      darken: 0.62,
    }),
    phase({
      name: 'jet-cleave',
      start: 19,
      end: 26,
      stage: 'active',
      poses: [pose('specials', 2)],
      from: KURO_JET,
      to: KURO_JET_TOP,
      ghosts: 5,
      ghostSpacing: 16,
      ghostLift: 14,
      ghostAlpha: 0.62,
      cam: cam(1.22, 60, -160, 0.18),
      shake: 4,
      darken: 0.7,
    }),
    phase({
      name: 'judgment-pillar',
      start: 26,
      end: 37,
      stage: 'finisher',
      poses: [pose('attacks', 1)],
      from: KURO_JUDGMENT,
      to: KURO_JUDGMENT_END,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 4,
      ghostLift: -16,
      ghostAlpha: 0.68,
      cam: cam(1.3, 60, -130, 0.2),
      shake: 8,
      darken: 0.8,
    }),
    phase({
      name: 'eclipse-fade',
      start: 37,
      end: 47,
      stage: 'recovery',
      poses: [pose('specials', 1)],
      from: KURO_JUDGMENT_END,
      to: KURO_FADE_END,
      cam: cam(1.12, 40, -116, 0.12),
      shake: 1,
      darken: 0.5,
    }),
    phase({
      name: 'zanshin',
      start: 47,
      end: 61,
      stage: 'recovery',
      poses: [pose('idle', 0)],
      from: KURO_FADE_END,
      to: NEUTRAL,
      cam: cam(1.04, 20, -110, 0.1),
      darken: 0.2,
    }),
  ],
  strikes: [
    strike(7, 0.12, 420, 40, -110, 1, 10),
    strike(13, -0.18, 420, 40, -120, -1, 10),
    strike(19, 0.9, 260, 30, -170, 1, 8),
    strike(26, 1.5708, 300, 70, -300, 1, 11),
  ],
  impacts: [
    impact(19, 'ink', 0.8, 3, 'hit'),
    impact(26, 'ink', 1, 4, 'hit'),
  ],
  finisherFrame: 26,
  burstFrames: 12,
};

// ---------------------------------------------------------------------------
// 8. VOLT - MEGAVOLT OVERLOAD
// hitWindows 6-11 / 12-17 / 18-23 / 26-34, total 58.
// ---------------------------------------------------------------------------
const VOLT_COIL = key(-6, 5, 0.03, 0.05, 1.019, 0.978);
const VOLT_SURGE = key(-10, 7, 0.04, 0.07, 1.022, 0.976);
const VOLT_LOAD = key(-12, 8, 0.05, 0.09, 1.025, 0.975);
const VOLT_RUSH = key(18, 2, 0.1, -0.2, 1.029, 0.984);
const VOLT_BARRAGE_END = key(14, -4, 0.04, -0.1, 1.022, 0.995);
const VOLT_LEAP = key(10, -32, -0.06, 0.04, 0.989, 1.026);
const VOLT_DROP_END = key(18, 6, 0.14, -0.14, 1.029, 0.975);

const VOLT: SuperChoreography = {
  fighterId: 'volt',
  moveName: 'MEGAVOLT OVERLOAD',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 58,
  palette: {
    primary: '#00f5d4',
    secondary: '#39ff14',
    hot: '#ecfeff',
    accent: '#38bdf8',
    shadow: '#031317',
  },
  vfx: { ringCount: 4, particleCount: 16, burstRadius: 230, reach: 260, spinRate: 0.18, impactX: 88, impactY: -132 },
  phases: [
    phase({
      name: 'coil-charge',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: VOLT_COIL,
      cam: cam(1.34, 4, -122, 0.34),
      shake: 2,
    }),
    phase({
      name: 'arc-surge',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: VOLT_COIL,
      to: VOLT_SURGE,
      jitter: square(2, 0, 0, 2),
      cam: cam(1.24, 10, -128, 0.14),
      shake: 3.5,
    }),
    phase({
      name: 'storm-climax',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: VOLT_SURGE,
      to: VOLT_LOAD,
      ease: 'in',
      jitter: square(2.5, 0, 0, 1),
      cam: cam(1.32, 6, -118, 0.22),
      shake: 4.5,
    }),
    phase({
      name: 'turbine-rush',
      start: 0,
      end: 6,
      stage: 'startup',
      poses: [pose('specials', 2)],
      from: VOLT_LOAD,
      to: VOLT_RUSH,
      ease: 'in',
      ghosts: 3,
      ghostSpacing: 20,
      ghostAlpha: 0.54,
      cam: cam(1.18, 52, -112),
      shake: 2,
      darken: 0.5,
    }),
    phase({
      name: 'volt-barrage',
      start: 6,
      end: 24,
      stage: 'active',
      poses: [pose('specials', 0), pose('attacks', 1), pose('specials', 1)],
      poseHold: 6,
      from: VOLT_RUSH,
      to: VOLT_BARRAGE_END,
      ease: 'linear',
      snap: 16,
      ghosts: 5,
      ghostSpacing: 28,
      ghostAlpha: 0.64,
      cam: cam(1.14, 72, -118),
      shake: 4,
      darken: 0.62,
    }),
    phase({
      name: 'gigavolt-drop',
      start: 24,
      end: 38,
      stage: 'finisher',
      poses: [pose('specials', 1), pose('attacks', 1)],
      poseHold: 7,
      from: VOLT_LEAP,
      to: VOLT_DROP_END,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 8,
      ghostLift: -14,
      ghostAlpha: 0.68,
      cam: cam(1.28, 64, -138, 0.2),
      shake: 8,
      darken: 0.76,
    }),
    phase({
      name: 'ground-settle',
      start: 38,
      end: 58,
      stage: 'recovery',
      poses: [pose('specials', 3), pose('idle', 0)],
      poseHold: 10,
      from: VOLT_DROP_END,
      to: NEUTRAL,
      cam: cam(1.05, 24, -112, 0.1),
      darken: 0.22,
    }),
  ],
  strikes: [
    strike(6, -0.08, 175, 44, -124, 1, 6),
    strike(12, 0.1, 185, 48, -118, -1, 6),
    strike(18, -0.35, 195, 46, -136, 1, 7),
    strike(26, 0.25, 240, 82, -132, 1, 12),
  ],
  impacts: [
    impact(18, 'white', 0.6, 2, 'hit'),
    impact(26, 'flash', 1, 4, 'hit'),
  ],
  finisherFrame: 26,
  burstFrames: 12,
};

// ---------------------------------------------------------------------------
// 9. HANA - ABSOLUTE ZERO BLOSSOM
// hitWindows 6-11 / 12-17 / 18-23 / 25-33, total 56.
// ---------------------------------------------------------------------------
const HANA_STANCE = key(-4, 3, -0.02, 0.03, 1.013, 0.983);
const HANA_VEIL = key(-7, 5, -0.03, 0.05, 1.016, 0.981);
const HANA_COIL = key(-10, 6, -0.04, 0.07, 1.017, 0.98);
const HANA_SKATE = key(20, 2, 0.08, -0.22, 1.026, 0.985);
const HANA_FLURRY_END = key(16, -4, 0.04, -0.12, 1.019, 0.994);
const HANA_SPIRE = key(10, -30, -0.08, 0.04, 0.989, 1.026);
const HANA_SHATTER_END = key(14, 4, 0.1, -0.1, 1.022, 0.978);

const HANA: SuperChoreography = {
  fighterId: 'hana',
  moveName: 'ABSOLUTE ZERO BLOSSOM',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 56,
  palette: {
    primary: '#7dd3fc',
    secondary: '#c084fc',
    hot: '#f0f9ff',
    accent: '#38bdf8',
    shadow: '#081229',
  },
  vfx: { ringCount: 4, particleCount: 16, burstRadius: 235, reach: 300, spinRate: 0.12, impactX: 94, impactY: -144 },
  phases: [
    phase({
      name: 'frost-stance',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: HANA_STANCE,
      cam: cam(1.34, 4, -122, 0.34),
      shake: 1.5,
    }),
    phase({
      name: 'aurora-veil',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: HANA_STANCE,
      to: HANA_VEIL,
      jitter: sine(1.5, 1, 0, 4),
      cam: cam(1.24, 8, -128, 0.14),
      shake: 2.5,
    }),
    phase({
      name: 'blossom-climax',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 0)],
      from: HANA_VEIL,
      to: HANA_COIL,
      ease: 'in',
      jitter: square(2, 0, 0, 1),
      cam: cam(1.32, 6, -118, 0.22),
      shake: 4,
    }),
    phase({
      name: 'glacier-skate',
      start: 0,
      end: 6,
      stage: 'startup',
      poses: [pose('specials', 2)],
      from: HANA_COIL,
      to: HANA_SKATE,
      ease: 'in',
      ghosts: 4,
      ghostSpacing: 24,
      ghostAlpha: 0.56,
      cam: cam(1.18, 60, -110),
      shake: 1.5,
      darken: 0.48,
    }),
    phase({
      name: 'lotus-flurry',
      start: 6,
      end: 24,
      stage: 'active',
      poses: [pose('attacks', 0), pose('attacks', 3), pose('specials', 2)],
      poseHold: 6,
      from: HANA_SKATE,
      to: HANA_FLURRY_END,
      ease: 'linear',
      snap: 15,
      ghosts: 5,
      ghostSpacing: 30,
      ghostAlpha: 0.62,
      cam: cam(1.14, 78, -118),
      shake: 3,
      darken: 0.6,
    }),
    phase({
      name: 'zero-shatter',
      start: 24,
      end: 37,
      stage: 'finisher',
      poses: [pose('specials', 1), pose('attacks', 3)],
      poseHold: 7,
      from: HANA_SPIRE,
      to: HANA_SHATTER_END,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 10,
      ghostLift: 14,
      ghostAlpha: 0.66,
      cam: cam(1.28, 64, -148, 0.2),
      shake: 7,
      darken: 0.74,
    }),
    phase({
      name: 'frost-poise',
      start: 37,
      end: 56,
      stage: 'recovery',
      poses: [pose('specials', 3), pose('idle', 0)],
      poseHold: 10,
      from: HANA_SHATTER_END,
      to: NEUTRAL,
      cam: cam(1.04, 24, -112, 0.1),
      darken: 0.2,
    }),
  ],
  strikes: [
    strike(6, -0.06, 210, 48, -116, 1, 6),
    strike(12, 0.12, 225, 52, -124, -1, 6),
    strike(18, -0.28, 235, 54, -134, 1, 7),
    strike(25, -0.78, 280, 92, -144, 1, 12),
  ],
  impacts: [
    impact(18, 'white', 0.6, 2, 'hit'),
    impact(25, 'flash', 1, 4, 'hit'),
  ],
  finisherFrame: 25,
  burstFrames: 12,
};

// ---------------------------------------------------------------------------
// 10. REXX - AMATERASU OVERDRIVE
// hitWindows 6-11 / 12-17 / 18-23 / 26-34, total 58.
// ---------------------------------------------------------------------------
const REXX_SHEATHE = key(-6, 4, 0.03, 0.05, 1.016, 0.981);
const REXX_FLARE = key(-9, 6, 0.04, 0.07, 1.019, 0.978);
const REXX_IGNITE = key(-12, 7, 0.05, 0.09, 1.023, 0.977);
const REXX_DASH = key(22, 2, 0.1, -0.24, 1.029, 0.984);
const REXX_CUTS_END = key(16, -4, 0.05, -0.14, 1.022, 0.992);
const REXX_RISE = key(12, -30, -0.08, 0.05, 0.991, 1.026);
const REXX_CLEAVE_END = key(18, 5, 0.14, -0.14, 1.026, 0.978);

const REXX: SuperChoreography = {
  fighterId: 'rexx',
  moveName: 'AMATERASU OVERDRIVE',
  flashFrames: SUPER_FLASH_FRAMES,
  totalFrames: 58,
  palette: {
    primary: '#ff5722',
    secondary: '#ffd54f',
    hot: '#fff8dc',
    accent: '#ff9100',
    shadow: '#1a0604',
  },
  vfx: { ringCount: 4, particleCount: 16, burstRadius: 245, reach: 320, spinRate: 0.14, impactX: 90, impactY: -136 },
  phases: [
    phase({
      name: 'solar-sheathe',
      start: SUPER_LOADUP_BEATS.blackout,
      end: SUPER_LOADUP_BEATS.surge,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: NEUTRAL,
      to: REXX_SHEATHE,
      cam: cam(1.34, 6, -122, 0.34),
      shake: 2,
    }),
    phase({
      name: 'corona-flare',
      start: SUPER_LOADUP_BEATS.surge,
      end: SUPER_LOADUP_BEATS.climax,
      stage: 'flash',
      poses: [pose('specials', 3)],
      from: REXX_SHEATHE,
      to: REXX_FLARE,
      jitter: square(1.5, 0, 0, 2),
      cam: cam(1.24, 10, -128, 0.14),
      shake: 3.5,
    }),
    phase({
      name: 'eclipse-ignite',
      start: SUPER_LOADUP_BEATS.climax,
      end: 0,
      stage: 'flash',
      poses: [pose('specials', 0)],
      from: REXX_FLARE,
      to: REXX_IGNITE,
      ease: 'in',
      jitter: square(2.2, 0, 0, 1),
      cam: cam(1.32, 8, -118, 0.22),
      shake: 4.5,
    }),
    phase({
      name: 'ronin-dash',
      start: 0,
      end: 6,
      stage: 'startup',
      poses: [pose('specials', 2)],
      from: REXX_IGNITE,
      to: REXX_DASH,
      ease: 'in',
      ghosts: 4,
      ghostSpacing: 24,
      ghostAlpha: 0.56,
      cam: cam(1.18, 56, -112),
      shake: 2,
      darken: 0.52,
    }),
    phase({
      name: 'sunflare-cuts',
      start: 6,
      end: 24,
      stage: 'active',
      poses: [pose('specials', 2), pose('attacks', 3), pose('specials', 0)],
      poseHold: 6,
      from: REXX_DASH,
      to: REXX_CUTS_END,
      ease: 'linear',
      snap: 16,
      ghosts: 5,
      ghostSpacing: 30,
      ghostAlpha: 0.64,
      cam: cam(1.14, 78, -118),
      shake: 3.5,
      darken: 0.62,
    }),
    phase({
      name: 'amaterasu-cleave',
      start: 24,
      end: 38,
      stage: 'finisher',
      poses: [pose('specials', 1), pose('attacks', 3)],
      poseHold: 7,
      from: REXX_RISE,
      to: REXX_CLEAVE_END,
      ease: 'snap',
      ghosts: 5,
      ghostSpacing: 10,
      ghostLift: 14,
      ghostAlpha: 0.68,
      cam: cam(1.28, 66, -142, 0.2),
      shake: 8,
      darken: 0.78,
    }),
    phase({
      name: 'ember-sheathe',
      start: 38,
      end: 58,
      stage: 'recovery',
      poses: [pose('specials', 3), pose('idle', 0)],
      poseHold: 10,
      from: REXX_CLEAVE_END,
      to: NEUTRAL,
      cam: cam(1.04, 24, -112, 0.1),
      darken: 0.22,
    }),
  ],
  strikes: [
    strike(6, -0.14, 200, 46, -118, 1, 6),
    strike(12, 0.18, 215, 50, -126, -1, 6),
    strike(18, -0.42, 225, 52, -138, 1, 7),
    strike(26, 0.08, 285, 88, -136, 1, 12),
  ],
  impacts: [
    impact(18, 'white', 0.65, 2, 'hit'),
    impact(26, 'ink', 1, 4, 'hit'),
  ],
  finisherFrame: 26,
  burstFrames: 12,
};

export const SUPER_CHOREOGRAPHIES: Readonly<Record<FighterId, SuperChoreography>> = {
  kael: KAEL,
  yumi: YUMI,
  gaius: GAIUS,
  nyx: NYX,
  kage: KAGE,
  raja: RAJA,
  kurogane: KUROGANE,
  volt: VOLT,
  hana: HANA,
  rexx: REXX,
};

export function getSuperChoreography(fighterId: FighterId): SuperChoreography {
  return SUPER_CHOREOGRAPHIES[fighterId];
}

/** Continuous super timeline: -flashRemaining during the freeze, then moveFrame. */
export function superTimelineFrame(moveFrame: number, flashRemaining: number): number {
  return flashRemaining > 0 ? -flashRemaining : moveFrame;
}

// ---------------------------------------------------------------------------
// Sampling
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function applySuperEase(ease: SuperEase, t: number): number {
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

export function createSuperLoadup(): SuperLoadup {
  const out = {} as SuperLoadup;
  resetLoadup(out);
  return out;
}

function resetLoadup(out: SuperLoadup): void {
  out.active = false;
  out.beat = 0;
  out.beatProgress = 0;
  out.elapsed = 0;
  out.blackout = 0;
  out.vignette = 0;
  out.punch = 0;
  out.vortex = 0;
  out.vacuumRing = 0;
  out.crack = 0;
  out.rumble = 0;
  out.surge = 0;
  out.bannerIn = 0;
  out.bannerOut = 0;
  out.bannerVisible = false;
  out.auraRings = 0;
  out.pillars = 0;
  out.climax = 0;
  out.converge = 0;
  out.coreFlare = 0;
  out.eyeGlow = 0;
  out.releaseFlash = 0;
}

/**
 * Samples the three-beat super load-up at timeline frame `tl` (-flashFrames..-1) into `out`.
 * Beat boundaries are authored on the canonical 60-frame flash and scale proportionally for
 * other flash lengths. Outside the freeze `out.active` is false and every channel is 0.
 */
export function sampleSuperLoadup(
  tl: number,
  flashFrames: number = SUPER_FLASH_FRAMES,
  out: SuperLoadup = createSuperLoadup(),
): SuperLoadup {
  resetLoadup(out);
  const F = Math.max(1, Math.floor(flashFrames));
  const t = Math.floor(tl);
  if (!(t < 0 && t >= -F)) return out;
  const B = SUPER_LOADUP_BEATS;
  const C = -B.blackout; // canonical length (60)
  // Canonical elapsed frames since activation (0..C-1).
  const e = ((t + F) * C) / F;
  const b2 = B.surge + C; // 18
  const b3 = B.climax + C; // 38
  out.active = true;
  out.elapsed = e;
  out.beat = e < b2 ? 1 : e < b3 ? 2 : 3;
  out.beatProgress =
    out.beat === 1 ? e / b2 : out.beat === 2 ? (e - b2) / (b3 - b2) : (e - b3) / (C - b3);
  out.beatProgress = clamp(out.beatProgress, 0, 1);

  // Beat 1: instant blackout that deepens toward the climax, heavy vignette.
  out.blackout = clamp(0.82 + e * 0.09, 0, 1);
  out.vignette = clamp(0.55 + (e / C) * 0.45, 0, 1);
  out.rumble = clamp((e + 1) / C, 0, 1);
  out.crack = applySuperEase('out', clamp((e + 1) / 12, 0, 1));
  // Camera punch: slam on activation, re-kick on the surge, ramp into the release.
  const p1 = e < b2 ? 1 - e / b2 : 0;
  const p2 = e >= b2 && e < b2 + 8 ? 0.7 * (1 - (e - b2) / 8) : 0;
  const p3 = e >= b3 ? 0.35 + 0.65 * ((e - b3) / (C - b3)) ** 2 : 0;
  out.punch = clamp(Math.max(p1 * p1, p2, p3), 0, 1);
  // Vortex + vacuum ring suck inward through beat 1 and dissipate into the surge.
  if (e < b2) {
    out.vortex = applySuperEase('out', clamp((e + 1) / 8, 0, 1));
    out.vacuumRing = applySuperEase('in', clamp((e + 1) / b2, 0, 1));
  } else if (e < b2 + 8) {
    out.vortex = 1 - (e - b2) / 8;
    out.vacuumRing = 1;
  }

  // Beat 2: surge burst, banner whip-in / hold / whip-off, aura rings + pillars.
  if (e >= b2) {
    out.surge = clamp(1 - (e - b2) / 10, 0, 1);
    out.auraRings = applySuperEase('out', clamp((e - b2 + 1) / 12, 0, 1));
    out.pillars = applySuperEase('out', clamp((e - b2 + 1) / (b3 - b2), 0, 1));
    out.eyeGlow = clamp((e - b2 + 1) / 6, 0, 1);
    const outStart = b3 - SUPER_BANNER_OUT_FRAMES - 1;
    out.bannerIn = clamp((e - b2 + 1) / SUPER_BANNER_IN_FRAMES, 0, 1);
    out.bannerOut = clamp((e - outStart) / SUPER_BANNER_OUT_FRAMES, 0, 1);
    out.bannerVisible = e < b3 && out.bannerOut < 1;
  }

  // Beat 3: max-power climax, converging speedlines, blinding core flare, pre-release flash.
  if (e >= b3) {
    out.climax = out.beatProgress;
    out.converge = applySuperEase('in', clamp((e - b3 + 1) / (C - b3), 0, 1));
    out.coreFlare = clamp(0.3 + 0.7 * out.climax * out.climax, 0, 1);
    out.bannerIn = 1;
    out.bannerOut = 1;
    out.bannerVisible = false;
  }
  if (t === -1) out.releaseFlash = 1;
  else if (t === -2) out.releaseFlash = 0.55;
  return out;
}

export type SuperLoadupCue = 'surge' | 'climax' | 'release' | null;

/**
 * Audio / FX cue fired when the global flash counter steps from `prevRemaining` to `remaining`:
 * the beat-2 power surge, the beat-3 climax, or the release the instant time snaps back.
 */
export function superLoadupCue(
  prevRemaining: number,
  remaining: number,
  flashFrames: number = SUPER_FLASH_FRAMES,
): SuperLoadupCue {
  const F = Math.max(1, flashFrames);
  if (prevRemaining > 0 && remaining === 0 && prevRemaining <= 2) return 'release';
  if (remaining <= 0 || remaining >= prevRemaining) return null;
  const C = -SUPER_LOADUP_BEATS.blackout;
  const surgeAt = Math.round((-SUPER_LOADUP_BEATS.surge * F) / C);
  const climaxAt = Math.round((-SUPER_LOADUP_BEATS.climax * F) / C);
  if (prevRemaining > surgeAt && remaining <= surgeAt) return 'surge';
  if (prevRemaining > climaxAt && remaining <= climaxAt) return 'climax';
  return null;
}

export function createSuperAnimFrame(): SuperAnimFrame {
  const out = { load: createSuperLoadup() } as SuperAnimFrame;
  resetFrame(out, 'kael', 1);
  return out;
}

function resetFrame(out: SuperAnimFrame, fighterId: FighterId, facing: Facing): void {
  out.active = false;
  out.fighterId = fighterId;
  out.choreo = null;
  out.phase = null;
  out.timeline = 0;
  out.stage = 'recovery';
  out.phaseIndex = -1;
  out.phaseName = '';
  out.phaseProgress = 0;
  out.phaseEased = 0;
  out.totalProgress = 0;
  out.charge = 0;
  out.aura = 0;
  out.facing = facing;
  out.sheet = 'idle';
  out.frameIndex = 0;
  out.offsetX = 0;
  out.offsetY = 0;
  out.rotate = 0;
  out.skewX = 0;
  out.scaleX = 1;
  out.scaleY = 1;
  out.worldOffsetX = 0;
  out.ghostCount = 0;
  out.ghostSpacing = 0;
  out.ghostLift = 0;
  out.ghostAlpha = 0;
  out.camZoom = 1;
  out.camFocusX = 0;
  out.camFocusY = 0;
  out.camFocusWorldX = 0;
  out.camLerp = 0.1;
  out.shake = 0;
  out.darken = 0;
  out.spin = 0;
  out.strikeIndex = -1;
  out.strikeAge = 0;
  out.strikeT = 1;
  out.strikeSide = 1;
  out.impactKey = -1;
  out.impactStyle = 'white';
  out.impactStrength = 0;
  out.impactDuration = 0;
  out.impactAge = 0;
  out.burst = 0;
  out.burstActive = false;
  if (!out.load) out.load = createSuperLoadup();
  resetLoadup(out.load);
  out.release = 0;
}

function findPhaseIndex(phases: readonly SuperPhaseSpec[], tl: number): number {
  for (let i = 0; i < phases.length; i++) {
    if (tl >= phases[i].start && tl < phases[i].end) return i;
  }
  return -1;
}

function poseAt(p: SuperPhaseSpec, tl: number): SuperPoseRef {
  const local = Math.max(0, tl - p.start);
  return p.poses[Math.floor(local / p.poseHold) % p.poses.length];
}

/**
 * Samples the super choreography for `fighterId` into `out` (no allocations).
 * `flashRemaining` is the global super-flash counter when this fighter owns the flash, else 0.
 * When the timeline is outside the super, `out.active` is false and the transform is neutral.
 */
export function sampleSuperAnim(
  fighterId: FighterId,
  moveFrame: number,
  flashRemaining: number,
  facing: Facing,
  out: SuperAnimFrame,
): SuperAnimFrame {
  resetFrame(out, fighterId, facing);
  const choreo = SUPER_CHOREOGRAPHIES[fighterId];
  if (!choreo) return out;
  const tl = superTimelineFrame(Math.floor(moveFrame), Math.floor(flashRemaining));
  if (tl < -choreo.flashFrames || tl >= choreo.totalFrames) return out;
  const idx = findPhaseIndex(choreo.phases, tl);
  if (idx < 0) return out;

  const p = choreo.phases[idx];
  const prev = idx > 0 ? choreo.phases[idx - 1] : null;
  const span = Math.max(1, p.end - p.start);
  const prog = clamp((tl - p.start) / span, 0, 1);
  const eased = applySuperEase(p.ease, prog);

  out.active = true;
  out.choreo = choreo;
  out.phase = p;
  out.timeline = tl;
  out.stage = p.stage;
  out.phaseIndex = idx;
  out.phaseName = p.name;
  out.phaseProgress = prog;
  out.phaseEased = eased;
  out.totalProgress = clamp(
    (tl + choreo.flashFrames) / (choreo.flashFrames + choreo.totalFrames - 1),
    0,
    1,
  );
  out.charge = tl < 0 ? clamp((tl + choreo.flashFrames + 1) / choreo.flashFrames, 0, 1) : 1;
  out.aura =
    p.stage === 'flash'
      ? 0.35 + 0.65 * out.charge
      : p.stage === 'recovery'
        ? 0.85 * (1 - prog) * (1 - prog * 0.5)
        : 1;

  // Pose
  const ref = poseAt(p, tl);
  out.sheet = ref.sheet;
  out.frameIndex = ref.frame;

  // Body keyframe interpolation
  let x = p.from.x + (p.to.x - p.from.x) * eased;
  let y = p.from.y + (p.to.y - p.from.y) * eased;
  let rot = p.from.rot + (p.to.rot - p.from.rot) * eased;
  const skew = p.from.skew + (p.to.skew - p.from.skew) * eased;
  const sx = p.from.sx + (p.to.sx - p.from.sx) * eased;
  const sy = p.from.sy + (p.to.sy - p.from.sy) * eased;

  if (p.jitter) {
    const j = p.jitter;
    const local = tl - p.start;
    const w =
      j.wave === 'square'
        ? Math.floor(local / Math.max(1, j.period)) % 2 === 0
          ? 1
          : -1
        : Math.sin((local / Math.max(1, j.period)) * Math.PI * 2);
    x += j.x * w;
    y += j.y * w;
    rot += j.rot * w;
  }

  // Strike tracking (most recent strike at or before tl)
  for (let s = 0; s < choreo.strikes.length; s++) {
    const st = choreo.strikes[s];
    if (st.frame <= tl) {
      out.strikeIndex = s;
      out.strikeAge = tl - st.frame;
      out.strikeT = clamp(out.strikeAge / Math.max(1, st.life), 0, 1);
      out.strikeSide = st.side;
    }
  }
  if (p.snap && out.strikeIndex >= 0 && out.strikeT < 1) {
    const decay = 1 - out.strikeT;
    x += p.snap * decay * decay;
  }

  const L = SUPER_BODY_LIMITS;
  out.offsetX = clamp(x, -L.offsetX, L.offsetX);
  out.offsetY = clamp(y, -L.offsetY, L.offsetY);
  out.rotate = clamp(rot, -L.rotate, L.rotate);
  out.skewX = clamp(skew, -L.skewX, L.skewX);
  out.scaleX = clamp(sx, L.scaleMin, L.scaleMax);
  out.scaleY = clamp(sy, L.scaleMin, L.scaleMax);
  out.worldOffsetX = out.offsetX * facing;

  // Ghosts (fade out across recovery)
  out.ghostCount = Math.min(SUPER_MAX_GHOSTS, p.ghosts);
  out.ghostSpacing = p.ghostSpacing;
  out.ghostLift = p.ghostLift;
  out.ghostAlpha = p.ghostAlpha * (p.stage === 'recovery' ? 1 - prog : 1);

  // Camera
  out.camZoom = clamp(p.cam.zoom, 1, SUPER_MAX_ZOOM);
  out.camFocusX = p.cam.focusX;
  out.camFocusY = p.cam.focusY;
  out.camFocusWorldX = p.cam.focusX * facing;
  out.camLerp = p.cam.lerp;

  // Shake + darken blend in from the previous phase, and fade out through recovery.
  const blendIn = clamp((tl - p.start + 1) / 4, 0, 1);
  const prevShake = prev ? prev.shake : 0;
  const prevDarken = prev ? prev.darken : 0;
  let shake = prevShake + (p.shake - prevShake) * blendIn;
  let darken = prevDarken + (p.darken - prevDarken) * blendIn;
  if (idx === choreo.phases.length - 1) {
    shake *= 1 - prog;
    darken *= 1 - prog;
  }
  out.shake = clamp(shake, 0, SUPER_MAX_SHAKE);
  out.darken = clamp(darken, 0, 1);
  out.spin = (tl + choreo.flashFrames) * choreo.vfx.spinRate;

  // Impact frames
  for (let k = 0; k < choreo.impacts.length; k++) {
    const im = choreo.impacts[k];
    if (tl >= im.frame && tl < im.frame + im.duration) {
      out.impactKey = im.frame;
      out.impactStyle = im.style;
      out.impactStrength = im.strength;
      out.impactDuration = im.duration;
      out.impactAge = tl - im.frame;
    }
  }

  // Three-beat load-up during the freeze, then the release eruption as time snaps back.
  if (tl < 0) sampleSuperLoadup(tl, choreo.flashFrames, out.load);
  else if (tl < SUPER_RELEASE_FRAMES) out.release = 1 - tl / SUPER_RELEASE_FRAMES;

  // Finisher burst
  if (tl >= choreo.finisherFrame) {
    out.burst = clamp((tl - choreo.finisherFrame) / Math.max(1, choreo.burstFrames), 0, 1);
    out.burstActive = tl < choreo.finisherFrame + choreo.burstFrames;
  }

  return out;
}

export function createSuperGhost(): SuperGhost {
  return { offsetX: 0, offsetY: 0, alpha: 0, colorIndex: 0, sheet: 'idle', frameIndex: 0 };
}

/**
 * Fills ghost `k` (1-based, 1..frame.ghostCount) trailing the sampled body. Ghosts sit behind
 * the body along local -x (and optionally below/above it), fade with distance, alternate the
 * palette, and replay the phase's earlier poses for an articulated echo.
 */
export function sampleSuperGhost(frame: SuperAnimFrame, k: number, out: SuperGhost): SuperGhost {
  const n = frame.ghostCount;
  if (!frame.active || !frame.phase || k < 1 || k > n) {
    out.offsetX = 0;
    out.offsetY = 0;
    out.alpha = 0;
    out.colorIndex = 0;
    out.sheet = frame.sheet;
    out.frameIndex = frame.frameIndex;
    return out;
  }
  const p = frame.phase;
  out.offsetX = -k * frame.ghostSpacing;
  out.offsetY = k * frame.ghostLift;
  out.alpha = clamp(frame.ghostAlpha * (1 - (k - 1) / (n + 1)), 0, 1);
  out.colorIndex = k % 2 === 1 ? 0 : 1;
  const past = Math.max(p.start, frame.timeline - k * Math.min(2, p.poseHold));
  const ref = poseAt(p, past);
  out.sheet = ref.sheet;
  out.frameIndex = ref.frame;
  return out;
}
