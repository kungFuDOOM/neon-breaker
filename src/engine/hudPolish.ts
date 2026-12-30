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

/** Lowest edge a chain badge may reach: just above the heads of standing fighters. */
export const CHAIN_BADGE_MAX_BOTTOM = 278;
const CHAIN_BADGE_GAP = 7;
/** Share of the canvas width a badge may span, so it stays clear of the center of the arena. */
const CHAIN_BADGE_MAX_SPAN = 0.34;

export interface ChainBadgeLayout {
  /** Vertical center. */
  y: number;
  scale: number;
}

/**
 * Seats the chain finisher badge directly under the combo counter. When a big, phone-scaled
 * counter leaves too little room above the fighters, the badge slides up over the counter's
 * bottom label row instead of dropping lower, so the hit count and damage stay readable.
 */
export function chainBadgeLayout(
  counterBottom: number,
  badgeWidth: number,
  badgeHeight: number,
  textScale: number,
  canvasWidth: number,
): ChainBadgeLayout {
  const widthScale = (canvasWidth * CHAIN_BADGE_MAX_SPAN) / Math.max(1, badgeWidth);
  const scale = Math.min(textScale, widthScale);
  const height = badgeHeight * scale;
  const top = Math.min(counterBottom + CHAIN_BADGE_GAP, CHAIN_BADGE_MAX_BOTTOM - height);
  return { y: top + height / 2, scale };
}

/** Clamps a horizontally centered label so its full scaled width stays on screen. */
export function clampLabelX(x: number, halfWidth: number, canvasWidth: number, margin = 10): number {
  const min = halfWidth + margin;
  const max = canvasWidth - halfWidth - margin;
  if (min > max) return canvasWidth / 2;
  return x < min ? min : x > max ? max : x;
}

export interface FrameTimelineSegments {
  startupPct: number;
  activePct: number;
  recoveryPct: number;
}

/**
 * Computes proportional Startup / Active / Recovery bar percentages for the Training Frame Data
 * timeline. Always returns finite, non-negative percentages that never produce NaN.
 */
export function computeFrameTimelineSegments(
  startup: number,
  active: number,
  recovery: number,
): FrameTimelineSegments {
  const s = Number.isFinite(startup) && startup > 0 ? startup : 0;
  const a = Number.isFinite(active) && active > 0 ? active : 0;
  const r = Number.isFinite(recovery) && recovery > 0 ? recovery : 0;
  const total = s + a + r;
  if (total <= 0) {
    return { startupPct: 0, activePct: 0, recoveryPct: 0 };
  }
  const startupPct = Math.round((s / total) * 10000) / 100;
  const activePct = Math.round((a / total) * 10000) / 100;
  const recoveryPct = Math.max(0, Math.round((100 - startupPct - activePct) * 100) / 100);
  return { startupPct, activePct, recoveryPct };
}

/** Clamps a 0..100 slider percentage into a clean CSS percentage string (e.g. "65%"). */
export function formatSliderPct(pct: number): string {
  if (!Number.isFinite(pct)) return '0%';
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  return `${clamped}%`;
}

export interface SliderStyleTarget {
  value: string;
  style: { setProperty(name: string, value: string): void };
}

/** Syncs both an input slider's numeric value and its `--slider-pct` CSS custom property. */
export function syncVolumeSliderVisual(slider: SliderStyleTarget, pct: number): string {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
  const formatted = `${clamped}%`;
  slider.value = String(clamped);
  slider.style.setProperty('--slider-pct', formatted);
  return formatted;
}
