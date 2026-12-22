// Pure timing and layout helpers for combat HUD feedback: damage trail, combo punch, callout pop.

import type { CombatCalloutText } from './types';

export const COMBO_PUNCH_FRAMES = 12;

const TRAIL_HOLD_MS = 300;
/** Fraction of the remaining gap closed per second. */
const TRAIL_CATCHUP = 5.5;
/** Slowest drain speed, in health bars per second, so small gaps still close promptly. */
const TRAIL_MIN_SPEED = 0.14;

export interface DamageTrail {
  /** Trail end, 0..1 of the health bar. */
  ratio: number;
  /** Health ratio seen on the previous step. */
  health: number;
  holdMs: number;
}

export function createDamageTrail(): DamageTrail {
  return { ratio: 1, health: 1, holdMs: 0 };
}

export function resetDamageTrail(trail: DamageTrail): void {
  trail.ratio = 1;
  trail.health = 1;
  trail.holdMs = 0;
}

/**
 * Advances the delayed damage trail by real elapsed time, so it drains at the same speed on 60Hz
 * and 120Hz displays. Returns the health fraction lost since the previous step (0 when none).
 */
export function stepDamageTrail(trail: DamageTrail, health: number, dtMs: number): number {
  const lost = Math.max(0, trail.health - health);
  trail.health = health;

  if (lost > 0) {
    trail.holdMs = TRAIL_HOLD_MS;
  }
  if (trail.ratio <= health) {
    trail.ratio = health;
    trail.holdMs = 0;
    return lost;
  }
  if (trail.holdMs > 0) {
    trail.holdMs = Math.max(0, trail.holdMs - dtMs);
    return lost;
  }
  const dt = Math.max(0, dtMs) / 1000;
  const gap = trail.ratio - health;
  const eased = gap * (1 - Math.exp(-TRAIL_CATCHUP * dt));
  trail.ratio = Math.max(health, trail.ratio - Math.max(eased, TRAIL_MIN_SPEED * dt));
  return lost;
}

/**
 * Combo counter scale for a hit landed `framesLeft` ticks before the punch ends: slams in large,
 * dips slightly under full size, then settles at exactly 1.
 */
export function comboPunchScale(framesLeft: number, total = COMBO_PUNCH_FRAMES): number {
  if (framesLeft <= 0 || total <= 0) return 1;
  const t = Math.max(0, Math.min(1, 1 - framesLeft / total));
  return 1 + 0.46 * Math.exp(-5.2 * t) * Math.cos(t * Math.PI * 1.5) * (1 - t);
}

const EMPHASIZED: ReadonlySet<CombatCalloutText> = new Set<CombatCalloutText>([
  'COUNTER!',
  'PARRY!',
  'PUNISH!',
  'REVERSAL!',
]);

/** Callouts that change how a player should react get the larger, framed treatment. */
export function isEmphasizedCallout(text: CombatCalloutText): boolean {
  return EMPHASIZED.has(text);
}

/** Callout scale over its first ticks: a fast slam with a small settle for emphasized ones. */
export function calloutPopScale(elapsed: number, emphasized: boolean): number {
  const base = emphasized ? 1.3 : 1;
  const frames = emphasized ? 8 : 6;
  if (elapsed >= frames) return base;
  const u = Math.max(0, elapsed) / frames;
  const slam = (1 - u) * (1 - u);
  const settle = emphasized ? Math.sin(u * Math.PI) * -0.05 : 0;
  return base * (1 + (emphasized ? 0.55 : 0.38) * slam + settle);
}

/**
 * Extra scale for in-canvas text when the canvas is displayed small (phones in portrait), so
 * combo and callout text stays readable. Capped so it never crowds the fighters.
 */
export function canvasTextScale(displayedCssHeight: number): number {
  if (!Number.isFinite(displayedCssHeight) || displayedCssHeight <= 0) return 1;
  return Math.max(1, Math.min(1.4, 340 / displayedCssHeight));
}

/** Clamps a horizontally centered label so its full scaled width stays on screen. */
export function clampLabelX(x: number, halfWidth: number, canvasWidth: number, margin = 10): number {
  const min = halfWidth + margin;
  const max = canvasWidth - halfWidth - margin;
  if (min > max) return canvasWidth / 2;
  return x < min ? min : x > max ? max : x;
}
