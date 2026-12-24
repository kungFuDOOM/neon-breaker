// Dynamic combat lighting model: a small fixed pool of short-lived colored lights plus the pure
// falloff math that decides how strongly each one touches the floor and the fighters. The
// renderer paints them with pre-rendered glow sprites; nothing in here draws or allocates per frame.

import type { ChainTier } from './comboChain';
import { GROUND_Y } from './types';
import type { MoveStrength, ProjectileVisualType, VfxEventType } from './types';

/** Transient lights alive at once (hits, parries, counters, KO). */
export const MAX_POOLED_LIGHTS = 8;
/** Lights painted in a single frame, including projectile and aura lights. */
export const MAX_FRAME_LIGHTS = 10;
/** Projectiles that may cast light in a single frame. */
export const MAX_PROJECTILE_LIGHTS = 4;
/** Lights relighting one fighter sprite in a single frame. */
export const MAX_LIGHTS_PER_FIGHTER = 2;

/** Height of a fighter's chest above their feet, used as the sprite's light-sampling point. */
export const FIGHTER_CHEST_HEIGHT = 100;

export interface LightSpec {
  /** Fixed light color, or null to use the color carried by the triggering event. */
  color: string | null;
  /** Reach in world pixels. */
  radius: number;
  /** Peak level, 0..1. */
  intensity: number;
  /** Lifetime in 60Hz ticks. */
  life: number;
}

export interface PooledLight {
  active: boolean;
  x: number;
  y: number;
  color: string;
  radius: number;
  intensity: number;
  age: number;
  life: number;
}

export interface FrameLight {
  x: number;
  y: number;
  color: string;
  radius: number;
  /** Current level after its envelope, 0..1. */
  level: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const HIT_LIGHTS: Readonly<Record<MoveStrength, LightSpec>> = {
  light: { color: null, radius: 120, intensity: 0.32, life: 7 },
  heavy: { color: null, radius: 190, intensity: 0.58, life: 11 },
  special: { color: null, radius: 230, intensity: 0.72, life: 13 },
  super: { color: null, radius: 320, intensity: 0.95, life: 17 },
};

const EVENT_LIGHTS: Readonly<Partial<Record<VfxEventType, LightSpec>>> = {
  blockSpark: { color: '#52ebff', radius: 130, intensity: 0.34, life: 8 },
  parrySpark: { color: '#5cf4ff', radius: 290, intensity: 0.95, life: 16 },
  throwTech: { color: null, radius: 170, intensity: 0.5, life: 11 },
  wallBounce: { color: null, radius: 230, intensity: 0.68, life: 13 },
  exFlash: { color: '#ffd700', radius: 270, intensity: 0.82, life: 16 },
  armorHit: { color: null, radius: 170, intensity: 0.5, life: 10 },
  superFlash: { color: null, radius: 360, intensity: 0.9, life: 20 },
  koBurst: { color: null, radius: 420, intensity: 1, life: 26 },
  projectileClash: { color: null, radius: 260, intensity: 0.85, life: 14 },
  slashTrail: { color: null, radius: 230, intensity: 0.62, life: 12 },
  flameBurst: { color: null, radius: 240, intensity: 0.7, life: 14 },
  mineDetonate: { color: null, radius: 280, intensity: 0.9, life: 16 },
  shadowBlink: { color: null, radius: 160, intensity: 0.45, life: 11 },
  burstDash: { color: '#00f5ff', radius: 200, intensity: 0.55, life: 12 },
};

/** Crimson flare for counter hits (spawned from the COUNTER! callout). */
export const COUNTER_LIGHT: Readonly<LightSpec> = {
  color: '#ff3b45',
  radius: 280,
  intensity: 0.92,
  life: 16,
};

const CHAIN_LINK_LIGHT: Readonly<LightSpec> = {
  color: null,
  radius: 150,
  intensity: 0.36,
  life: 8,
};
const CHAIN_FINISHER_LIGHT: Readonly<LightSpec> = {
  color: null,
  radius: 270,
  intensity: 0.68,
  life: 15,
};

/** Extra accent light for a chained hit, or null for openers and moves outside a chain. */
export function getChainLightSpec(tier: ChainTier): Readonly<LightSpec> | null {
  if (tier === 'finisher') return CHAIN_FINISHER_LIGHT;
  return tier === 'link' ? CHAIN_LINK_LIGHT : null;
}

/** Light cast by a combat VFX event, or null when the event should stay unlit. */
export function getEventLightSpec(
  type: VfxEventType,
  strength: MoveStrength,
): Readonly<LightSpec> | null {
  if (type === 'hitSpark') return HIT_LIGHTS[strength] ?? HIT_LIGHTS.heavy;
  return EVENT_LIGHTS[type] ?? null;
}

export interface ProjectileLightSpec {
  color: string;
  radius: number;
  intensity: number;
}

export const PROJECTILE_LIGHTS: Readonly<Record<ProjectileVisualType, ProjectileLightSpec>> = {
  emberWave: { color: '#ff7a24', radius: 170, intensity: 0.55 },
  exEmberWave: { color: '#ffb81f', radius: 210, intensity: 0.72 },
  infernoWave: { color: '#ff6a1a', radius: 280, intensity: 0.92 },
  phaseSlash: { color: '#00e5ff', radius: 170, intensity: 0.52 },
  exPhaseSlash: { color: '#39f0ff', radius: 210, intensity: 0.7 },
  seismicWave: { color: '#ff5a1f', radius: 170, intensity: 0.55 },
  exSeismicWave: { color: '#ffa62b', radius: 210, intensity: 0.72 },
  plasmaRailbeam: { color: '#7d8bff', radius: 190, intensity: 0.58 },
  exPlasmaRailbeam: { color: '#b98cff', radius: 230, intensity: 0.76 },
  arcMine: { color: '#a45cff', radius: 120, intensity: 0.36 },
  exArcMine: { color: '#ffd04a', radius: 140, intensity: 0.46 },
  orbitalSingularity: { color: '#a05cff', radius: 300, intensity: 0.95 },
  crimsonCrescent: { color: '#ff2a4c', radius: 190, intensity: 0.6 },
  exCrimsonHorizon: { color: '#ff5a3c', radius: 230, intensity: 0.78 },
  voltaicOrb: { color: '#00f5d4', radius: 175, intensity: 0.56 },
  exVoltaicOrb: { color: '#39ff14', radius: 215, intensity: 0.74 },
  iceLance: { color: '#7dd3fc', radius: 180, intensity: 0.54 },
  exIceLance: { color: '#c084fc', radius: 220, intensity: 0.74 },
  solarWave: { color: '#ff5722', radius: 185, intensity: 0.58 },
  exSolarWave: { color: '#ffd54f', radius: 225, intensity: 0.76 },
};

/** Fades a projectile's light in over its first frames and adds a gentle energy flicker. */
export function projectileLightPulse(age: number): number {
  const rampIn = clamp01((age + 1) / 4);
  return rampIn * (0.92 + 0.08 * Math.sin(age * 0.7));
}

/** Snap-on light envelope: full for two ticks, then a quadratic fall to zero at `life`. */
export function lightEnvelope(age: number, life: number): number {
  if (age < 0 || life <= 0 || age >= life) return 0;
  const hold = Math.min(2, life * 0.25);
  if (age <= hold) return 1;
  const u = (age - hold) / (life - hold);
  return (1 - u) * (1 - u);
}

/** Smooth radial falloff: 1 at the light, 0 at and beyond `radius`. */
export function lightFalloff(distance: number, radius: number): number {
  if (radius <= 0) return 0;
  const d = Math.abs(distance) / radius;
  if (d >= 1) return 0;
  const k = 1 - d * d;
  return k * k;
}

/** How strongly a light at height `y` pools on the arena floor. */
export function floorLightStrength(y: number, radius: number): number {
  return lightFalloff(Math.max(0, GROUND_Y - y), radius * 1.5);
}

/** How strongly a light reaches a fighter standing (or jumping) with their feet at (fx, fy). */
export function fighterLightStrength(
  light: Readonly<FrameLight>,
  fx: number,
  fy: number,
): number {
  const dx = light.x - fx;
  const dy = light.y - (fy - FIGHTER_CHEST_HEIGHT);
  return light.level * lightFalloff(Math.sqrt(dx * dx + dy * dy), light.radius * 1.35);
}

/** Fixed-capacity pool of transient lights. When full, the dimmest light gives up its slot. */
export class CombatLightPool {
  readonly lights: readonly PooledLight[];

  constructor(capacity = MAX_POOLED_LIGHTS) {
    this.lights = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      color: '#ffffff',
      radius: 0,
      intensity: 0,
      age: 0,
      life: 1,
    }));
  }

  spawn(spec: Readonly<LightSpec>, x: number, y: number, eventColor = '#ffffff'): void {
    let slot = this.lights[0];
    let slotLevel = Infinity;
    for (const l of this.lights) {
      const level = l.active ? l.intensity * lightEnvelope(l.age, l.life) : -1;
      if (level < slotLevel) {
        slot = l;
        slotLevel = level;
      }
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.color = spec.color ?? eventColor;
    slot.radius = spec.radius;
    slot.intensity = spec.intensity;
    slot.age = 0;
    slot.life = spec.life;
  }

  advance(): void {
    for (const l of this.lights) {
      if (!l.active) continue;
      l.age += 1;
      if (l.age >= l.life) l.active = false;
    }
  }

  reset(): void {
    for (const l of this.lights) l.active = false;
  }
}

/** Reusable per-frame light list, rebuilt every render without allocating. */
export class FrameLightList {
  count = 0;
  readonly items: readonly FrameLight[];

  constructor(capacity = MAX_FRAME_LIGHTS) {
    this.items = Array.from({ length: capacity }, () => ({
      x: 0,
      y: 0,
      color: '#ffffff',
      radius: 0,
      level: 0,
    }));
  }

  clear(): void {
    this.count = 0;
  }

  /** Adds a light. Once full, it only replaces a dimmer one. */
  push(x: number, y: number, color: string, radius: number, level: number): void {
    if (level <= 0.02 || radius <= 0) return;
    let slot: FrameLight;
    if (this.count < this.items.length) {
      slot = this.items[this.count++];
    } else {
      slot = this.items[0];
      for (const l of this.items) if (l.level < slot.level) slot = l;
      if (slot.level >= level) return;
    }
    slot.x = x;
    slot.y = y;
    slot.color = color;
    slot.radius = radius;
    slot.level = Math.min(1, level);
  }

  pushPool(pool: CombatLightPool): void {
    for (const l of pool.lights) {
      if (l.active) {
        this.push(l.x, l.y, l.color, l.radius, l.intensity * lightEnvelope(l.age, l.life));
      }
    }
  }
}

/**
 * Writes the indices of the strongest lights reaching a fighter into `out` (strongest first)
 * and returns how many were written. Lights too weak to notice are skipped.
 */
export function selectFighterLights(
  list: FrameLightList,
  fx: number,
  fy: number,
  out: number[],
  max = MAX_LIGHTS_PER_FIGHTER,
): number {
  let found = 0;
  for (let i = 0; i < list.count; i++) {
    const s = fighterLightStrength(list.items[i], fx, fy);
    if (s < 0.04) continue;
    let at = found;
    while (at > 0 && fighterLightStrength(list.items[out[at - 1]], fx, fy) < s) at -= 1;
    if (at >= max) continue;
    for (let k = Math.min(found, max - 1); k > at; k--) out[k] = out[k - 1];
    out[at] = i;
    if (found < max) found += 1;
  }
  return found;
}

export interface KoBeat {
  /** White impact flash, 0..1. */
  flash: number;
  /** Arena blackout around the defeated fighter, 0..1. */
  darkness: number;
  /** Overhead spotlight, 0..1. */
  spotlight: number;
}

export function createKoBeat(): KoBeat {
  return { flash: 0, darkness: 0, spotlight: 0 };
}

/**
 * KO lighting beat over the slow-motion window: a crisp flash, a fast blackout, a spotlight that
 * snaps on with a one-frame stutter, then everything eases back out before the round banner.
 */
export function sampleKoBeat(frame: number, totalFrames: number, out: KoBeat): KoBeat {
  if (frame < 0 || totalFrames <= 0 || frame >= totalFrames) {
    out.flash = 0;
    out.darkness = 0;
    out.spotlight = 0;
    return out;
  }
  out.flash = frame < 2 ? 1 : clamp01(1 - (frame - 2) / 7) ** 2;

  const fadeOutStart = totalFrames * 0.72;
  const fadeOut = frame <= fadeOutStart
    ? 1
    : clamp01(1 - (frame - fadeOutStart) / (totalFrames - fadeOutStart));

  const ramp = clamp01((frame - 3) / 10);
  out.darkness = ramp * (2 - ramp) * fadeOut;
  // On, off for a frame, then on for good.
  out.spotlight = (frame < 9 || frame === 11 ? 0 : clamp01((frame - 7) / 6)) * fadeOut;
  return out;
}
