// Combo-length intensity scaling: the longer the combo, the more intense the animations & VFX.
//
// Pure, deterministic and allocation-free on the hot path. Driven by the live combo hit count
// (normals, specials and supers all count). The renderer and super VFX sample this module to
// escalate hit sparks, shockwaves, smears, afterimages, auras, speedlines, arena heat tint,
// camera punch-zoom, render shake, manga impact frames, super VFX scale and the combo badge.
// Gameplay only consumes `hitstopBonus` (a small, symmetric extra freeze on long combos).

export type ComboTier = 0 | 1 | 2 | 3 | 4;

export const COMBO_MAX_TIER: ComboTier = 4;

/** Minimum hit count to reach each tier: base 1-2, HEATED 3-5, BLAZING 6-9, OVERDRIVE 10-14, GODLIKE 15+. */
export const COMBO_TIER_MIN_HITS: readonly [number, number, number, number, number] = [0, 3, 6, 10, 15];

/** Tier names (debug / docs). */
export const COMBO_TIER_NAMES: readonly [string, string, string, string, string] = [
  'BASE',
  'HEATED',
  'BLAZING',
  'OVERDRIVE',
  'GODLIKE',
];

/** On-screen tier callouts drawn under the combo counter. */
export const COMBO_TIER_LABELS: readonly [string, string, string, string, string] = [
  '',
  'HEATED',
  'BLAZING',
  'OVERDRIVE',
  'MAX!',
];

export interface ComboIntensity {
  tier: ComboTier;
  /** Callout label ('' at tier 0). */
  label: string;
  /** Multiplier on hit spark radius. */
  sparkScale: number;
  /** Extra radial impact streaks per hit spark. */
  sparkStreakBonus: number;
  /** Extra spray particles per hit spark. */
  sparkParticleBonus: number;
  /** Multiplier on shockwave ring radius. */
  shockwaveScale: number;
  /** Concentric shockwave rings per hit spark. */
  shockwaveRings: number;
  /** 0..1 strength of attack smears / motion trails. */
  trailIntensity: number;
  /** Motion afterimage echoes kept alive behind the attacker during normals. */
  afterimageCount: number;
  /** 0..1 aura glow around the attacker. */
  auraAlpha: number;
  /** 0..1 dynamic edge speedline opacity. */
  speedlineAlpha: number;
  /** 0..1 arena vignette darkening. */
  vignetteDarken: number;
  /** 0..1 arena heat tint opacity. */
  heatTintAlpha: number;
  /** Extra camera zoom punched in on each hit (fraction, e.g. 0.03 = +3%). */
  cameraPunchZoom: number;
  /** Multiplier on rendered impact screen shake. */
  shakeMultiplier: number;
  /** 0..1 chance (deterministic per hit number) of a manga impact frame. */
  impactFlashChance: number;
  /** Render ticks a combo manga impact frame stays on screen. */
  impactFlashDuration: number;
  /** Multiplier on the whole super VFX layer size. */
  superVfxScale: number;
  /** Multiplier on super particle density. */
  superParticleMultiplier: number;
  /** Multiplier on super finisher burst size / impact frame strength. */
  superFinisherBoost: number;
  /** Multiplier on the combo badge size. */
  comboBadgeScale: number;
  /** Number of glow layers on the combo badge (0..4). */
  glowTier: number;
  /** Extra gameplay hitstop frames on hit (applies to both fighters equally). */
  hitstopBonus: number;
  /** Signature tier glow colors. */
  primaryColor: string;
  secondaryColor: string;
}

type NumericKey = Exclude<
  {
    [K in keyof ComboIntensity]: ComboIntensity[K] extends number ? K : never;
  }[keyof ComboIntensity],
  'tier'
>;

/** Every numeric channel that escalates with tier (all are non-decreasing tier over tier). */
export const COMBO_NUMERIC_KEYS: readonly NumericKey[] = [
  'sparkScale',
  'sparkStreakBonus',
  'sparkParticleBonus',
  'shockwaveScale',
  'shockwaveRings',
  'trailIntensity',
  'afterimageCount',
  'auraAlpha',
  'speedlineAlpha',
  'vignetteDarken',
  'heatTintAlpha',
  'cameraPunchZoom',
  'shakeMultiplier',
  'impactFlashChance',
  'impactFlashDuration',
  'superVfxScale',
  'superParticleMultiplier',
  'superFinisherBoost',
  'comboBadgeScale',
  'glowTier',
  'hitstopBonus',
];

/** Hard ceilings so even GODLIKE stays readable, fair and 60 FPS friendly. */
export const COMBO_INTENSITY_CAPS = {
  sparkScale: 2,
  shockwaveScale: 2.2,
  afterimageCount: 6,
  alpha: 0.65,
  cameraPunchZoom: 0.05,
  shakeMultiplier: 1.8,
  impactFlashDuration: 3,
  superVfxScale: 1.3,
  superParticleMultiplier: 2,
  superFinisherBoost: 1.5,
  comboBadgeScale: 1.5,
  hitstopBonus: 2,
} as const;

function tierEntry(e: ComboIntensity): Readonly<ComboIntensity> {
  return Object.freeze(e);
}

/** Per-tier tuning table (frozen; safe to share). */
export const COMBO_INTENSITY_TABLE: readonly Readonly<ComboIntensity>[] = Object.freeze([
  tierEntry({
    tier: 0,
    label: COMBO_TIER_LABELS[0],
    sparkScale: 1,
    sparkStreakBonus: 0,
    sparkParticleBonus: 0,
    shockwaveScale: 1,
    shockwaveRings: 1,
    trailIntensity: 0,
    afterimageCount: 0,
    auraAlpha: 0,
    speedlineAlpha: 0,
    vignetteDarken: 0,
    heatTintAlpha: 0,
    cameraPunchZoom: 0,
    shakeMultiplier: 1,
    impactFlashChance: 0,
    impactFlashDuration: 0,
    superVfxScale: 1,
    superParticleMultiplier: 1,
    superFinisherBoost: 1,
    comboBadgeScale: 1,
    glowTier: 0,
    hitstopBonus: 0,
    primaryColor: '#ffe066',
    secondaryColor: '#ffffff',
  }),
  tierEntry({
    tier: 1,
    label: COMBO_TIER_LABELS[1],
    sparkScale: 1.16,
    sparkStreakBonus: 2,
    sparkParticleBonus: 3,
    shockwaveScale: 1.18,
    shockwaveRings: 1,
    trailIntensity: 0.4,
    afterimageCount: 2,
    auraAlpha: 0.16,
    speedlineAlpha: 0.08,
    vignetteDarken: 0.08,
    heatTintAlpha: 0.03,
    cameraPunchZoom: 0.012,
    shakeMultiplier: 1.1,
    impactFlashChance: 0,
    impactFlashDuration: 0,
    superVfxScale: 1.05,
    superParticleMultiplier: 1.15,
    superFinisherBoost: 1.08,
    comboBadgeScale: 1.08,
    glowTier: 1,
    hitstopBonus: 0,
    primaryColor: '#ff9f1c',
    secondaryColor: '#ffd166',
  }),
  tierEntry({
    tier: 2,
    label: COMBO_TIER_LABELS[2],
    sparkScale: 1.36,
    sparkStreakBonus: 4,
    sparkParticleBonus: 6,
    shockwaveScale: 1.42,
    shockwaveRings: 2,
    trailIntensity: 0.62,
    afterimageCount: 3,
    auraAlpha: 0.3,
    speedlineAlpha: 0.16,
    vignetteDarken: 0.16,
    heatTintAlpha: 0.055,
    cameraPunchZoom: 0.022,
    shakeMultiplier: 1.25,
    impactFlashChance: 0,
    impactFlashDuration: 0,
    superVfxScale: 1.12,
    superParticleMultiplier: 1.35,
    superFinisherBoost: 1.18,
    comboBadgeScale: 1.18,
    glowTier: 2,
    hitstopBonus: 0,
    primaryColor: '#ff4d1a',
    secondaryColor: '#ffb703',
  }),
  tierEntry({
    tier: 3,
    label: COMBO_TIER_LABELS[3],
    sparkScale: 1.6,
    sparkStreakBonus: 6,
    sparkParticleBonus: 9,
    shockwaveScale: 1.75,
    shockwaveRings: 3,
    trailIntensity: 0.84,
    afterimageCount: 4,
    auraAlpha: 0.44,
    speedlineAlpha: 0.26,
    vignetteDarken: 0.26,
    heatTintAlpha: 0.08,
    cameraPunchZoom: 0.034,
    shakeMultiplier: 1.45,
    impactFlashChance: 0.4,
    impactFlashDuration: 2,
    superVfxScale: 1.2,
    superParticleMultiplier: 1.65,
    superFinisherBoost: 1.32,
    comboBadgeScale: 1.3,
    glowTier: 3,
    hitstopBonus: 1,
    primaryColor: '#00e5ff',
    secondaryColor: '#c04dff',
  }),
  tierEntry({
    tier: 4,
    label: COMBO_TIER_LABELS[4],
    sparkScale: 1.88,
    sparkStreakBonus: 9,
    sparkParticleBonus: 14,
    shockwaveScale: 2.1,
    shockwaveRings: 4,
    trailIntensity: 1,
    afterimageCount: 6,
    auraAlpha: 0.6,
    speedlineAlpha: 0.36,
    vignetteDarken: 0.36,
    heatTintAlpha: 0.11,
    cameraPunchZoom: 0.048,
    shakeMultiplier: 1.7,
    impactFlashChance: 0.65,
    impactFlashDuration: 3,
    superVfxScale: 1.3,
    superParticleMultiplier: 2,
    superFinisherBoost: 1.5,
    comboBadgeScale: 1.45,
    glowTier: 4,
    hitstopBonus: 2,
    primaryColor: '#ffd700',
    secondaryColor: '#fff4c2',
  }),
]);

function sanitizeHits(hits: number): number {
  return Number.isFinite(hits) && hits > 0 ? Math.floor(hits) : 0;
}

/** Combo tier for a hit count (1-2 -> 0, 3-5 -> 1, 6-9 -> 2, 10-14 -> 3, 15+ -> 4). */
export function comboTier(hits: number): ComboTier {
  const h = sanitizeHits(hits);
  if (h >= COMBO_TIER_MIN_HITS[4]) return 4;
  if (h >= COMBO_TIER_MIN_HITS[3]) return 3;
  if (h >= COMBO_TIER_MIN_HITS[2]) return 2;
  if (h >= COMBO_TIER_MIN_HITS[1]) return 1;
  return 0;
}

/** Frozen tuning entry for a hit count (no allocation). */
export function getComboIntensity(hits: number): Readonly<ComboIntensity> {
  return COMBO_INTENSITY_TABLE[comboTier(hits)];
}

/** 0..1 progress from the current tier's threshold toward the next one (1 at max tier). */
export function comboTierProgress(hits: number): number {
  const h = sanitizeHits(hits);
  const t = comboTier(h);
  if (t >= COMBO_MAX_TIER) return 1;
  const lo = COMBO_TIER_MIN_HITS[t];
  const hi = COMBO_TIER_MIN_HITS[t + 1];
  return Math.min(1, Math.max(0, (h - lo) / (hi - lo)));
}

/** Small symmetric hitstop bonus on long combos (+1 OVERDRIVE, +2 GODLIKE). */
export function comboHitstopBonus(hits: number): number {
  return getComboIntensity(hits).hitstopBonus;
}

/** True when the hit count just reached a new tier (3, 6, 10, 15). */
export function isComboTierEntry(hits: number): boolean {
  const h = sanitizeHits(hits);
  return h > 0 && comboTier(h) > comboTier(h - 1);
}

function hash01(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Deterministic manga impact-frame trigger for combo hit `hits`: always on entering OVERDRIVE
 * or GODLIKE, otherwise by the tier's chance hashed from the hit number. Never below tier 3.
 */
export function shouldComboImpactFlash(hits: number): boolean {
  const h = sanitizeHits(hits);
  const e = getComboIntensity(h);
  if (e.impactFlashChance <= 0) return false;
  if (isComboTierEntry(h)) return true;
  return hash01(h * 3.17 + 1) < e.impactFlashChance;
}

/**
 * Hits that drive a super's VFX: the combo the super was chained from, or the live combo the
 * super itself builds, whichever is longer.
 */
export function superComboHits(hitsAtActivation: number, liveHits: number): number {
  return Math.max(sanitizeHits(hitsAtActivation), sanitizeHits(liveHits));
}

/** Mutable intensity sample for continuous (smoothed) heat levels. */
export function createComboIntensity(): ComboIntensity {
  return { ...COMBO_INTENSITY_TABLE[0] };
}

/**
 * Samples a continuous heat `level` (0..4, fractional) into `out` by interpolating every numeric
 * channel between neighbouring tiers. Colors / label follow the nearest lower tier. No allocation.
 */
export function sampleComboIntensity(level: number, out: ComboIntensity): ComboIntensity {
  const l = Number.isFinite(level) ? Math.min(COMBO_MAX_TIER, Math.max(0, level)) : 0;
  const lo = Math.floor(l) as ComboTier;
  const hi = Math.min(COMBO_MAX_TIER, lo + 1) as ComboTier;
  const f = l - lo;
  const a = COMBO_INTENSITY_TABLE[lo];
  const b = COMBO_INTENSITY_TABLE[hi];
  for (let i = 0; i < COMBO_NUMERIC_KEYS.length; i++) {
    const k = COMBO_NUMERIC_KEYS[i];
    out[k] = a[k] + (b[k] - a[k]) * f;
  }
  out.tier = lo;
  out.label = a.label;
  out.primaryColor = a.primaryColor;
  out.secondaryColor = a.secondaryColor;
  return out;
}

/** Heat smoothing: rises fast toward a higher tier, cools down slowly after the combo drops. */
export const COMBO_HEAT_RISE = 0.25;
export const COMBO_HEAT_DECAY = 0.035;

/** Advances the smoothed heat level one render tick toward `targetTier` (deterministic). */
export function stepComboHeat(current: number, targetTier: number): number {
  const c = Number.isFinite(current) ? Math.min(COMBO_MAX_TIER, Math.max(0, current)) : 0;
  const t = Math.min(COMBO_MAX_TIER, Math.max(0, targetTier));
  if (c < t) return Math.min(t, c + COMBO_HEAT_RISE);
  if (c > t) return Math.max(t, c - COMBO_HEAT_DECAY);
  return c;
}
