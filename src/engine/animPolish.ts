import type { FighterId, MoveStrength, SpriteSheetKey, StageId } from './types';

export interface PoseTransform {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  rotate: number;
}

export interface SmearArcWindow {
  startAng: number;
  endAng: number;
  tipAng: number;
  thicknessScale: number;
}

export interface HitstopShakeOffset {
  x: number;
  y: number;
}

export type StageParticleMode =
  | 'rain'
  | 'sunset_drift'
  | 'foundry_rise'
  | 'astral_drift'
  | 'bangkok_sparks'
  | 'citadel_ash'
  | 'voltaic_sparks'
  | 'glacier_snow';

export type StageDustStyle = 'wet' | 'ember' | 'ice' | 'electric';

export interface StageAtmosphereProfile {
  /** Floor reflection sprite tint hex color (applied via offscreen source-atop). */
  reflectionTint: string;
  /** Strength of the tint applied to the mirrored floor reflection sprite (0..1). */
  reflectionTintAlpha: number;
  /** Base opacity of the mirrored floor reflection when grounded. */
  reflectionBaseAlpha: number;
  /** Subtle ambient stage-light ground bounce color beneath fighter feet. */
  groundBounceColor: string;
  /** Opacity of the subtle ambient ground bounce disc. */
  groundBounceAlpha: number;
  /** Horizontal direction of dominant stage key light (-1 = left, 0 = overhead, 1 = right). */
  keyLightDirX: -1 | 0 | 1;
  /** Directional 1-texel ambient rim highlight color cast by the stage onto fighters. */
  rimColor: string;
  /** Opacity of the directional stage rim highlight (bounded <= 0.28). */
  rimAlpha: number;
  /** Deep atmospheric tint used for subtle mid-ground fighter separation. */
  shadeTint: string;
  /** Stage-reactive ground dust cloud base fill hex color. */
  dustBaseColor: string;
  /** Stage-reactive ground dust underside shade hex color. */
  dustShadeColor: string;
  /** Stage-reactive ground dust highlight & spray/ember accent hex color. */
  dustAccentColor: string;
  /** Stage-reactive ground dust visual behavior (wet spray, ember ash, ice powder, electric). */
  dustStyle: StageDustStyle;
  /** Atmospheric particle motion mode. */
  particleMode: StageParticleMode;
  /** Horizontal drift multiplier for ambient particles. */
  driftVx: number;
  /** Vertical drift multiplier for ambient particles. */
  driftVy: number;
  /** Horizontal sway amplitude for ambient particles. */
  swayAmp: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Per-fighter grounded foot-anchor compensation in screen pixels (3x sprite scale).
 * Derived empirically from sprite sheet opaque pixel baselines (y=110 nominal):
 * - RAJA & KUROGANE grounded sheets sit at y=109 (1 sprite px = 3 screen px high).
 * - NYX & KAGE grounded knockdown/KO frame (`reactions[2]`) sits at y=104 (6 sprite px = 18 screen px high),
 *   so we add +10 on top of the standard knockdown +6 to seat them flush on GROUND_Y without floating.
 */
export function getFootAnchorOffsetY(
  fighterId: FighterId,
  sheet: SpriteSheetKey,
  frameIndex: number,
  grounded: boolean,
  isKnockdownOrKo: boolean,
): number {
  if (!grounded) return 0;

  // Intentionally airborne/leaping poses (e.g. jump / rising specials using specials[2]) stay untouched.
  if (sheet === 'specials' && frameIndex === 2) {
    return 0;
  }

  let extra = 0;

  if (fighterId === 'raja' || fighterId === 'kurogane') {
    extra += 3;
  }

  if (
    isKnockdownOrKo &&
    sheet === 'reactions' &&
    frameIndex === 2 &&
    (fighterId === 'nyx' || fighterId === 'kage')
  ) {
    extra += 10;
  }

  return extra;
}

/**
 * Crisp 5-frame horizontal pinch & rebound snap when a fighter flips facing (turnaround).
 */
export function computeTurnaroundTransform(
  framesRemaining: number,
  maxFrames = 5,
): { scaleX: number; scaleY: number; skewX: number } {
  if (framesRemaining <= 0 || maxFrames <= 0) {
    return { scaleX: 1, scaleY: 1, skewX: 0 };
  }
  const progress = clamp(1 - framesRemaining / maxFrames, 0, 1);
  // Pinch inward on frame 0..0.45, crisp micro-overshoot on 0.55..0.85, settle to 1.0
  let scaleX: number;
  if (progress < 0.45) {
    const u = progress / 0.45;
    scaleX = 0.8 + 0.2 * u;
  } else {
    const u = (progress - 0.45) / 0.55;
    scaleX = 1 + Math.sin(u * Math.PI) * 0.045;
  }
  const decay = 1 - progress;
  const scaleY = 1 + 0.03 * decay;
  const skewX = 0.08 * decay;
  return { scaleX, scaleY, skewX };
}

/**
 * Smooth 8-frame rise-up transition when standing back up from grounded knockdown/wakeup.
 */
export function computeWakeupTransform(
  framesRemaining: number,
  maxFrames = 8,
): { offsetY: number; scaleX: number; scaleY: number; skewX: number } {
  if (framesRemaining <= 0 || maxFrames <= 0) {
    return { offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0 };
  }
  const progress = clamp(1 - framesRemaining / maxFrames, 0, 1);
  // Ease out from low compressed crouch -> brief energetic vertical pop -> settle
  const inv = 1 - progress;
  const easeInv = inv * inv;
  // The pop starts from zero at 0.35, so the rise has no visible jump when it kicks in
  const pop = progress > 0.35 ? Math.sin(((progress - 0.35) / 0.65) * Math.PI) * 0.02 : 0;
  return {
    offsetY: Math.round((8 * easeInv - pop * 36) * 10) / 10,
    scaleX: 1 + 0.03 * easeInv - pop * 0.65,
    scaleY: 1 - 0.03 * easeInv + pop,
    skewX: -0.06 * easeInv,
  };
}

/**
 * Heavy ground-slam bounce & settle when landing into knockdown/KO from airborne.
 */
export function computeKnockdownSettleTransform(
  framesRemaining: number,
  maxFrames = 8,
): { offsetY: number; scaleX: number; scaleY: number } {
  if (framesRemaining <= 0 || maxFrames <= 0) {
    return { offsetY: 0, scaleX: 1, scaleY: 1 };
  }
  const progress = clamp(1 - framesRemaining / maxFrames, 0, 1);
  if (progress < 0.35) {
    // Hard floor slam compression
    const u = 1 - progress / 0.35;
    return {
      offsetY: 3 * u,
      scaleX: 1 + 0.03 * u,
      scaleY: 1 - 0.03 * u,
    };
  }
  // Subtle damped ground micro-bounce then settle flat
  const u = (progress - 0.35) / 0.65;
  const bounce = Math.sin(u * Math.PI) * (1 - u * 0.45);
  return {
    offsetY: -5.5 * bounce,
    scaleX: 1 - 0.02 * bounce,
    scaleY: 1 + 0.025 * bounce,
  };
}

/**
 * Crisp 4-frame upward stretch when transitioning from crouch / blockCrouch back to standing.
 */
export function computeCrouchExitTransform(
  framesRemaining: number,
  maxFrames = 4,
): { scaleX: number; scaleY: number } {
  if (framesRemaining <= 0 || maxFrames <= 0) {
    return { scaleX: 1, scaleY: 1 };
  }
  const t = clamp(framesRemaining / maxFrames, 0, 1);
  return {
    scaleX: 1 - 0.025 * t,
    scaleY: 1 + 0.03 * t,
  };
}

/**
 * Dynamic multi-phase dash procedural transform:
 * - Forward dash: burst launch stretch -> aggressive sprint lean -> end-of-dash brake brace.
 * - Backward dash: snappy low-hop parabolic arc & recoil lean -> clean grounded landing settle.
 */
export function computeDashTransform(
  direction: 'forward' | 'backward',
  stateFrame: number,
  remainingDashFrames: number,
  isBurstDash = false,
): PoseTransform {
  const f = Math.max(0, stateFrame);
  const rem = Math.max(0, remainingDashFrames);

  if (direction === 'forward') {
    const burstMul = isBurstDash ? 1.2 : 1.0;
    if (f <= 2) {
      // Explosive burst takeoff
      const launch = 1 - f / 3;
      return {
        offsetX: (8 + 4 * launch) * burstMul,
        offsetY: 0,
        scaleX: 1 + (0.018 + 0.008 * launch) * burstMul,
        scaleY: 1 - (0.018 + 0.006 * launch) * burstMul,
        skewX: -(0.19 + 0.05 * launch) * burstMul,
        rotate: 0,
      };
    }
    if (rem > 0 && rem <= 3) {
      // Crisp end-of-dash braking settle (lean back slightly to absorb momentum)
      const brake = 1 - rem / 4;
      // Carry the burst multiplier into the brake so burst dashes don't snap to a smaller pose
      const carry = (1 - brake) * burstMul;
      return {
        offsetX: 6 * carry,
        offsetY: 1 * brake,
        scaleX: 1 + 0.016 * carry + 0.012 * brake,
        scaleY: 1 - 0.016 * carry - 0.012 * brake,
        skewX: -0.17 * carry + 0.06 * brake,
        rotate: 0,
      };
    }
    return {
      offsetX: 6 * burstMul,
      offsetY: 0,
      scaleX: 1 + 0.018 * burstMul,
      scaleY: 1 - 0.018 * burstMul,
      skewX: -0.17 * burstMul,
      rotate: 0,
    };
  }

  // Backward dash: smooth parabolic micro-hop instead of instant static offsetY
  const totalEst = Math.max(8, f + rem);
  const u = clamp(f / totalEst, 0, 1);
  const hopArc = Math.sin(u * Math.PI);
  const launch = f <= 2 ? 1 - f / 3 : 0;
  return {
    offsetX: -6 - 3 * launch,
    offsetY: -7.5 * hopArc,
    scaleX: 1 + 0.018 * hopArc + 0.01 * launch,
    scaleY: 1 - 0.018 * hopArc - 0.01 * launch,
    skewX: 0.16 * (0.45 + 0.55 * hopArc),
    rotate: 0.03 * hopArc,
  };
}

/**
 * Subtle grounded stride rhythm synced to single-step walkStepPhase (0..1).
 * Keeps soles firmly planted on step contacts (phase 0 & 1) with a gentle 2.4px mid-stride lift at 0.5.
 */
export function computeWalkBob(
  direction: 'forward' | 'backward',
  stepPhase: number,
): { offsetY: number; skewX: number; scaleY: number } {
  const p = clamp(stepPhase, 0, 1);
  const lift = Math.sin(p * Math.PI);
  const baseSkew = direction === 'forward' ? -0.055 : 0.038;
  const skewMod = Math.sin(p * Math.PI * 2) * 0.014;
  return {
    offsetY: -2.4 * lift,
    skewX: baseSkew + skewMod,
    scaleY: 1 + 0.012 * lift,
  };
}

/**
 * Procedural pose transforms for tactical states that previously fell through to static neutral.
 */
export function computeSpecialStatePose(
  state: 'parry' | 'throwAttempt' | 'thrown' | 'throwTech',
  stateFrame: number,
  animTick: number,
): PoseTransform {
  const f = Math.max(0, stateFrame);
  switch (state) {
    case 'parry': {
      const pop = clamp(1 - f / 7, 0, 1);
      const ease = pop * pop;
      return {
        offsetX: 6 * ease,
        offsetY: 0,
        scaleX: 1 + 0.03 * ease,
        scaleY: 1 - 0.025 * ease,
        skewX: -0.11 * ease,
        rotate: -0.03 * ease,
      };
    }
    case 'throwAttempt': {
      const reach = f < 5 ? clamp((f + 1) / 5, 0, 1) : clamp(1 - (f - 5) / 10, 0, 1);
      return {
        offsetX: 10 * reach,
        offsetY: 1 * reach,
        scaleX: 1 + 0.025 * reach,
        scaleY: 1 - 0.02 * reach,
        skewX: -0.12 * reach,
        rotate: 0,
      };
    }
    case 'thrown': {
      const tremble = animTick % 2 === 0 ? 1 : -1;
      return {
        offsetX: tremble * 2.5,
        offsetY: -2,
        scaleX: 0.98,
        scaleY: 1.02,
        skewX: 0.07,
        rotate: 0.08 + tremble * 0.025,
      };
    }
    case 'throwTech': {
      const decay = clamp(1 - f / 12, 0, 1);
      const ease = decay * decay;
      return {
        offsetX: -10 * ease,
        offsetY: 0,
        scaleX: 1 - 0.025 * ease,
        scaleY: 1 + 0.025 * ease,
        skewX: 0.14 * ease,
        rotate: 0.05 * ease,
      };
    }
  }
}

/**
 * Smooth recovery carry for attacks so launchers, overheads, and sweeps settle naturally
 * from their active pose back to neutral instead of popping on recovery frame 0.
 */
export function computeAttackRecoveryPose(
  recProg: number,
  mult: number,
  kind: 'launcher' | 'overhead' | 'sweep' | 'standard',
): PoseTransform {
  const p = clamp(recProg, 0, 1);
  const ease = (1 - p) * (1 - p);
  const scaleMult = Math.min(mult, 1.15);
  // Subtle follow-through settle near the middle of recovery
  const settle = Math.sin(p * Math.PI) * 0.008 * scaleMult;

  switch (kind) {
    case 'launcher':
      return {
        offsetX: (4 + 2 * mult) * ease,
        offsetY: -6 * ease,
        scaleX: 1 - 0.02 * ease + settle,
        scaleY: 1 + 0.025 * ease - settle,
        skewX: -(0.05 + 0.02 * mult) * ease,
        rotate: 0,
      };
    case 'overhead':
      return {
        offsetX: 8 * ease,
        offsetY: 2 * ease,
        scaleX: 1 + 0.02 * ease - settle * 0.5,
        scaleY: 1 - 0.02 * ease + settle * 0.5,
        skewX: -0.1 * ease,
        rotate: 0,
      };
    case 'sweep':
      return {
        offsetX: 9 * ease,
        offsetY: 2.5 * ease,
        scaleX: 1 + 0.025 * ease,
        scaleY: 1 - 0.02 * ease,
        skewX: -0.095 * ease,
        rotate: 0,
      };
    case 'standard':
      return {
        offsetX: 4.5 * mult * ease,
        offsetY: 0,
        scaleX: 1 + 0.018 * scaleMult * ease - settle * 0.4,
        scaleY: 1 - 0.016 * scaleMult * ease + settle * 0.4,
        skewX: -0.045 * mult * ease,
        rotate: 0,
      };
  }
}

/**
 * Strength-scaled hitstop recoil micro-shake.
 * Defenders get crisp decaying impact tremor scaled to move weight (light vs heavy vs special vs super);
 * attackers get a subtle 1-2px recoil jolt on heavy/special/super contact for tactile weight.
 */
export function computeHitstopShake(
  hitstopFrames: number,
  hitstopPeak: number,
  animTick: number,
  strength: MoveStrength,
  role: 'defender' | 'attacker',
): HitstopShakeOffset {
  if (hitstopFrames <= 0) return { x: 0, y: 0 };

  const peak = Math.max(1, hitstopPeak, hitstopFrames);
  const ratio = clamp(hitstopFrames / peak, 0.25, 1);
  const sign = animTick % 2 === 0 ? 1 : -1;

  if (role === 'attacker') {
    if (strength === 'light') return { x: 0, y: 0 };
    const amp = strength === 'super' ? 2.4 : strength === 'special' ? 1.8 : 1.3;
    return {
      x: Math.round(sign * amp * ratio),
      y: 0,
    };
  }

  const baseAmp =
    strength === 'super'
      ? 6.5
      : strength === 'special'
        ? 5.2
        : strength === 'heavy'
          ? 4.0
          : 2.2;
  const ampX = baseAmp * (0.45 + 0.55 * ratio);
  const ampY =
    strength === 'light'
      ? 0
      : (strength === 'super' ? 2.2 : strength === 'special' ? 1.6 : 1.0) * ratio;

  return {
    x: Math.round(sign * ampX),
    y: ampY > 0 ? Math.round((animTick % 3 === 0 ? -1 : 1) * ampY) : 0,
  };
}

/**
 * Progressive arc-sweep windowing for weapon & limb smears.
 * As `progress` moves 0..1 across active+tail frames, the leading edge whips forward across
 * `[fullStart, fullEnd]` while the trailing edge chases behind, giving genuine slash motion.
 */
export function computeSmearArcWindow(
  fullStart: number,
  fullEnd: number,
  progress: number,
): SmearArcWindow {
  const p = clamp(progress, 0, 1);
  const span = fullEnd - fullStart;
  // Leading edge whips swiftly (reaches fullEnd by ~52% of smear life)
  const leadU = 1 - Math.pow(1 - clamp(p * 1.9, 0, 1), 2.4);
  // Trailing edge lingers then catches up cleanly on tail frames
  const tailU = Math.pow(clamp((p - 0.16) / 0.84, 0, 1), 1.65) * 0.72;
  const startAng = fullStart + span * tailU;
  const endAng = fullStart + span * Math.max(tailU + 0.18, leadU);
  const clampedEnd = span >= 0 ? Math.min(fullEnd, endAng) : Math.max(fullEnd, endAng);
  const thicknessScale = clamp(1.08 - p * 0.42, 0.55, 1.08);
  return {
    startAng,
    endAng: clampedEnd,
    tipAng: clampedEnd - span * 0.06,
    thicknessScale,
  };
}

/** Body opacity around each teleport of a move: fades out over 3 frames, back in over 3. */
export function sampleBlinkAlpha(
  move: { readonly teleports?: readonly { readonly frame: number }[] },
  moveFrame: number,
): number {
  let alpha = 1;
  for (const tp of move.teleports ?? []) {
    const d = moveFrame - tp.frame;
    const a = d < 0 ? (d >= -3 ? 0.15 - 0.25 * (d + 1) : 1) : d < 3 ? 0.3 + 0.25 * d : 1;
    alpha = Math.min(alpha, a);
  }
  return alpha;
}

/**
 * Tailored per-stage lighting, floor reflection tint, ambient ground bounce, and atmospheric
 * particle drift profiles across all 10 stages.
 */
export const STAGE_ATMOSPHERE_PROFILES: Readonly<Record<StageId, StageAtmosphereProfile>> = {
  neon_rooftop: {
    reflectionTint: '#48dcff',
    reflectionTintAlpha: 0.24,
    reflectionBaseAlpha: 0.19,
    groundBounceColor: 'rgba(0, 229, 255, 0.14)',
    groundBounceAlpha: 0.16,
    keyLightDirX: -1,
    rimColor: '#5ceeff',
    rimAlpha: 0.22,
    shadeTint: '#0b1938',
    dustBaseColor: '#88d8f8',
    dustShadeColor: '#141c30',
    dustAccentColor: '#d8f6ff',
    dustStyle: 'wet',
    particleMode: 'rain',
    driftVx: -1.8,
    driftVy: 1,
    swayAmp: 0,
  },
  shibuya_skyrail: {
    reflectionTint: '#ffb35c',
    reflectionTintAlpha: 0.34,
    reflectionBaseAlpha: 0.15,
    groundBounceColor: 'rgba(255, 174, 82, 0.16)',
    groundBounceAlpha: 0.18,
    keyLightDirX: -1,
    rimColor: '#ffc06b',
    rimAlpha: 0.24,
    shadeTint: '#261430',
    dustBaseColor: '#e8b882',
    dustShadeColor: '#24162c',
    dustAccentColor: '#ffe6b8',
    dustStyle: 'electric',
    particleMode: 'sunset_drift',
    driftVx: -0.65,
    driftVy: -0.45,
    swayAmp: 0.25,
  },
  ironclad_foundry: {
    reflectionTint: '#ff8a34',
    reflectionTintAlpha: 0.36,
    reflectionBaseAlpha: 0.15,
    groundBounceColor: 'rgba(255, 118, 36, 0.2)',
    groundBounceAlpha: 0.22,
    keyLightDirX: 0,
    rimColor: '#ffa84c',
    rimAlpha: 0.24,
    shadeTint: '#1f0c08',
    dustBaseColor: '#d98856',
    dustShadeColor: '#26120c',
    dustAccentColor: '#ffd27a',
    dustStyle: 'ember',
    particleMode: 'foundry_rise',
    driftVx: 0.12,
    driftVy: -1.15,
    swayAmp: 0.48,
  },
  astral_observatory: {
    reflectionTint: '#8be8ff',
    reflectionTintAlpha: 0.3,
    reflectionBaseAlpha: 0.2,
    groundBounceColor: 'rgba(139, 232, 255, 0.16)',
    groundBounceAlpha: 0.18,
    keyLightDirX: 0,
    rimColor: '#a6e9ff',
    rimAlpha: 0.22,
    shadeTint: '#111033',
    dustBaseColor: '#b4c8ff',
    dustShadeColor: '#16163a',
    dustAccentColor: '#e6f4ff',
    dustStyle: 'ice',
    particleMode: 'astral_drift',
    driftVx: 0.18,
    driftVy: -0.22,
    swayAmp: 0.35,
  },
  midnight_bamboo_shrine: {
    reflectionTint: '#4be8ad',
    reflectionTintAlpha: 0.28,
    reflectionBaseAlpha: 0.18,
    groundBounceColor: 'rgba(52, 232, 158, 0.14)',
    groundBounceAlpha: 0.16,
    keyLightDirX: 0,
    rimColor: '#6ef5c2',
    rimAlpha: 0.2,
    shadeTint: '#061a1c',
    dustBaseColor: '#7be0be',
    dustShadeColor: '#0e201e',
    dustAccentColor: '#d4fff0',
    dustStyle: 'wet',
    particleMode: 'rain',
    driftVx: -1.4,
    driftVy: 0.9,
    swayAmp: 0,
  },
  bangkok_neon_ring: {
    reflectionTint: '#ffbe48',
    reflectionTintAlpha: 0.3,
    reflectionBaseAlpha: 0.16,
    groundBounceColor: 'rgba(255, 188, 72, 0.17)',
    groundBounceAlpha: 0.19,
    keyLightDirX: 1,
    rimColor: '#ffd97d',
    rimAlpha: 0.23,
    shadeTint: '#1a0d24',
    dustBaseColor: '#e6c086',
    dustShadeColor: '#211328',
    dustAccentColor: '#fff0c4',
    dustStyle: 'electric',
    particleMode: 'bangkok_sparks',
    driftVx: -0.25,
    driftVy: -0.78,
    swayAmp: 0.32,
  },
  crimson_citadel: {
    reflectionTint: '#ff3b5c',
    reflectionTintAlpha: 0.34,
    reflectionBaseAlpha: 0.18,
    groundBounceColor: 'rgba(255, 42, 76, 0.18)',
    groundBounceAlpha: 0.2,
    keyLightDirX: 0,
    rimColor: '#ff526d',
    rimAlpha: 0.24,
    shadeTint: '#240710',
    dustBaseColor: '#c96874',
    dustShadeColor: '#260b14',
    dustAccentColor: '#ff96a8',
    dustStyle: 'ember',
    particleMode: 'citadel_ash',
    driftVx: -0.55,
    driftVy: 0.38,
    swayAmp: 0.42,
  },
  voltaic_turbine: {
    reflectionTint: '#39f5d4',
    reflectionTintAlpha: 0.32,
    reflectionBaseAlpha: 0.19,
    groundBounceColor: 'rgba(0, 245, 212, 0.16)',
    groundBounceAlpha: 0.18,
    keyLightDirX: 1,
    rimColor: '#48ffea',
    rimAlpha: 0.23,
    shadeTint: '#061c24',
    dustBaseColor: '#66edd8',
    dustShadeColor: '#0b2228',
    dustAccentColor: '#c8fff5',
    dustStyle: 'electric',
    particleMode: 'voltaic_sparks',
    driftVx: 0.15,
    driftVy: -0.95,
    swayAmp: 0.42,
  },
  glacier_sanctum: {
    reflectionTint: '#93e0ff',
    reflectionTintAlpha: 0.3,
    reflectionBaseAlpha: 0.2,
    groundBounceColor: 'rgba(125, 211, 252, 0.16)',
    groundBounceAlpha: 0.17,
    keyLightDirX: 1,
    rimColor: '#a5e4ff',
    rimAlpha: 0.22,
    shadeTint: '#0b1d38',
    dustBaseColor: '#bae6fd',
    dustShadeColor: '#112640',
    dustAccentColor: '#eff9ff',
    dustStyle: 'ice',
    particleMode: 'glacier_snow',
    driftVx: -0.42,
    driftVy: 0.55,
    swayAmp: 0.52,
  },
  kyoto_night_market: {
    reflectionTint: '#ff9648',
    reflectionTintAlpha: 0.32,
    reflectionBaseAlpha: 0.2,
    groundBounceColor: 'rgba(255, 118, 48, 0.16)',
    groundBounceAlpha: 0.18,
    keyLightDirX: 1,
    rimColor: '#ffa864',
    rimAlpha: 0.22,
    shadeTint: '#1e101c',
    dustBaseColor: '#e8b48c',
    dustShadeColor: '#24141c',
    dustAccentColor: '#ffe6c8',
    dustStyle: 'wet',
    particleMode: 'rain',
    driftVx: -1.5,
    driftVy: 0.95,
    swayAmp: 0,
  },
};

export function getStageAtmosphereProfile(stageId: StageId): StageAtmosphereProfile {
  return STAGE_ATMOSPHERE_PROFILES[stageId] ?? STAGE_ATMOSPHERE_PROFILES.neon_rooftop;
}
