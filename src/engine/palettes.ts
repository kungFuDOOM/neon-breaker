// Fighter color palettes: the default look plus one unlockable EX look per fighter.

import type { FighterId } from './types';

export type PaletteId = 'default' | 'ex';

export interface ExPalette {
  /** Short display name, e.g. "AZURE FLAME". */
  name: string;
  /** Accent colors that replace the fighter's own accents in UI while the EX look is worn. */
  accentColor: string;
  secondaryColor: string;
  /** Main colors of the look, for the Character Select swatch. */
  swatch: readonly [string, string, string];
}

export const EX_PALETTES: Record<FighterId, ExPalette> = {
  kael: {
    name: 'AZURE FLAME',
    accentColor: '#3b9dff',
    secondaryColor: '#7fe3ff',
    swatch: ['#2f86f5', '#5cc9e8', '#14264d'],
  },
  yumi: {
    name: 'SAKURA EDGE',
    accentColor: '#ff5fae',
    secondaryColor: '#ffc2dd',
    swatch: ['#ff5fae', '#ffd3e6', '#4a1d4f'],
  },
  gaius: {
    name: 'JADE ONI',
    accentColor: '#1fd18a',
    secondaryColor: '#e0b05a',
    swatch: ['#12a86b', '#6b5238', '#7df0bd'],
  },
  nyx: {
    name: 'SOLAR PULSE',
    accentColor: '#ffb02e',
    secondaryColor: '#ff5a36',
    swatch: ['#f0a020', '#ff5a36', '#fff0cf'],
  },
  kage: {
    name: 'CRIMSON SNOW',
    accentColor: '#ff3355',
    secondaryColor: '#d6e2f2',
    swatch: ['#c3cfe0', '#e8203f', '#6f7c94'],
  },
  raja: {
    name: 'ROYAL TIGER',
    accentColor: '#a35bff',
    secondaryColor: '#5ff0d0',
    swatch: ['#7a2fe0', '#4fdcc0', '#c79bff'],
  },
  volt: {
    name: 'HAZARD LINE',
    accentColor: '#f2f23a',
    secondaryColor: '#a8d91f',
    swatch: ['#f2f060', '#3d3d2a', '#b5c92a'],
  },
  hana: {
    name: 'MAPLE LOTUS',
    accentColor: '#ff7a4d',
    secondaryColor: '#ffc9a3',
    swatch: ['#ffdcc2', '#8f2038', '#ff8a4f'],
  },
  rexx: {
    name: 'LUNAR RONIN',
    accentColor: '#6fd6ff',
    secondaryColor: '#7f86ff',
    swatch: ['#7fdcff', '#3a43b8', '#1d2747'],
  },
  kurogane: {
    name: 'GHOST SHOGUN',
    accentColor: '#19e6cf',
    secondaryColor: '#b8fff2',
    swatch: ['#0fa898', '#8dfbea', '#3b4650'],
  },
};

type Range = readonly [number, number];

/**
 * One recolor step. Pixels inside the source ranges move to the target hue. Edges are feathered,
 * so neighbouring shades blend instead of flipping between rules.
 */
interface RecolorRule {
  /** Source hue range in degrees; may wrap past 360. Omit for "any hue". */
  hue?: Range;
  /** Source lightness range, 0..1. */
  light?: Range;
  /** Source colorfulness range (max - min channel), 0..1. */
  chroma?: Range;
  /** Target hue in degrees. */
  to: number;
  /** Share of the source hue variation kept around the target. */
  keep?: number;
  /** Saturation multiplier. */
  sat?: number;
  /** Saturation floor, used to tint neutral greys. */
  tint?: number;
  /** Lightness strength: above 1 brightens, below 1 darkens. Black and white stay put. */
  lift?: number;
}

type SourceRange = Pick<RecolorRule, 'hue' | 'light' | 'chroma'>;

interface RecolorPlan {
  rules: readonly RecolorRule[];
  /** Pixels that keep their color: skin, mostly. */
  protect?: readonly SourceRange[];
}

const HUE_FEATHER = 5;
const LIGHT_FEATHER = 0.08;
const CHROMA_FEATHER = 0.06;

const RECOLOR_PLANS: Record<FighterId, RecolorPlan> = {
  kael: {
    rules: [
      { hue: [39, 70], to: 214, keep: 0.5, sat: 0.95 },
      { hue: [320, 9], chroma: [0.12, 1], to: 195, keep: 0.3, sat: 0.95, lift: 2.2 },
      // Flames share the skin's hue but are far more vivid.
      { hue: [9, 39], chroma: [0.76, 1], to: 204, keep: 0.3 },
    ],
  },
  yumi: {
    rules: [
      { hue: [165, 218], chroma: [0.12, 1], to: 330, keep: 0.4, sat: 1.1, lift: 1.1 },
      { hue: [218, 310], chroma: [0.05, 1], to: 292, keep: 0.3, sat: 1.1, lift: 1.1 },
      { chroma: [0, 0.12], light: [0.35, 1], to: 335, sat: 1, tint: 0.55 },
    ],
  },
  gaius: {
    rules: [
      { hue: [325, 14], chroma: [0.12, 1], to: 154, keep: 0.4, sat: 0.95 },
      { hue: [190, 290], to: 160, keep: 0.1, sat: 0.35 },
    ],
  },
  nyx: {
    rules: [
      { hue: [225, 335], chroma: [0.22, 1], to: 40, keep: 0.1, sat: 1.4, lift: 1.7 },
      { hue: [225, 335], chroma: [0, 0.16], to: 20, keep: 0.1, sat: 0.6 },
      { hue: [165, 220], to: 12, keep: 0.15, sat: 1.15 },
      { chroma: [0, 0.1], light: [0.35, 1], to: 40, tint: 0.5 },
    ],
  },
  kage: {
    rules: [
      { hue: [90, 185], chroma: [0.1, 1], to: 352, keep: 0.2, sat: 1.1 },
      { hue: [190, 335], to: 216, keep: 0.1, sat: 0.4, lift: 4 },
    ],
  },
  raja: {
    rules: [
      { hue: [320, 7], chroma: [0.12, 1], to: 268, keep: 0.5, sat: 0.95, lift: 1.1 },
      { hue: [36, 70], to: 168, keep: 0.5, sat: 0.85 },
    ],
  },
  volt: {
    rules: [
      { hue: [100, 280], light: [0.5, 1], to: 60, keep: 0.1, sat: 1.3 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0.3, 1], to: 54, sat: 1.4, lift: 1.4 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0, 0.24], to: 50, sat: 0.3, lift: 0.9 },
    ],
  },
  hana: {
    rules: [
      { hue: [165, 290], light: [0.5, 1], to: 24, keep: 0.2, sat: 1.3 },
      { hue: [165, 290], light: [0, 0.5], to: 350, keep: 0.2, sat: 1.4 },
    ],
  },
  rexx: {
    rules: [
      { hue: [33, 75], to: 288, keep: 0.6, sat: 1 },
      { hue: [9, 39], chroma: [0.76, 1], to: 276, keep: 0.3 },
      { hue: [325, 10], chroma: [0.1, 1], to: 256, keep: 0.3, sat: 0.9, lift: 1.4 },
      { hue: [10, 33], chroma: [0.16, 0.7], light: [0, 0.42], to: 225, sat: 0.3, lift: 2.4 },
      { hue: [10, 33], chroma: [0, 0.1], to: 240, keep: 0.2, sat: 0.6 },
    ],
    protect: [{ hue: [12, 32], light: [0.5, 1], chroma: [0, 0.7] }],
  },
  kurogane: {
    rules: [{ hue: [315, 14], chroma: [0.08, 1], to: 174, keep: 0.4, sat: 1, lift: 1.05 }],
  },
};

/** 1 inside the range, falling to 0 over the feather distance outside it. */
function rangeWeight(value: number, range: Range | undefined, feather: number): number {
  if (!range) return 1;
  const outside = Math.max(range[0] - value, value - range[1], 0);
  return Math.max(0, 1 - outside / feather);
}

function hueSpan(range: Range): number {
  return (range[1] - range[0] + 360) % 360;
}

/** Signed shortest distance between two hues, -180..180. */
function hueDelta(hue: number, from: number): number {
  return ((hue - from + 540) % 360) - 180;
}

function hueWeight(hue: number, range: Range | undefined): number {
  if (!range) return 1;
  const half = hueSpan(range) / 2;
  const outside = Math.abs(hueDelta(hue, range[0] + half)) - half;
  return outside <= 0 ? 1 : Math.max(0, 1 - outside / HUE_FEATHER);
}

function matchWeight(source: SourceRange, h: number, l: number, c: number): number {
  const w = hueWeight(h, source.hue);
  if (w === 0) return 0;
  return (
    w * rangeWeight(l, source.light, LIGHT_FEATHER) * rangeWeight(c, source.chroma, CHROMA_FEATHER)
  );
}

/** One RGB channel (0..255) of an HSL color; n is 0 for red, 8 for green, 4 for blue. */
function hslChannel(n: number, h: number, s: number, l: number): number {
  const k = (n + h / 30) % 12;
  return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
}

/** Recolors RGBA pixels in place into the fighter's EX look. Alpha is never changed. */
export function applyExPalette(fighterId: FighterId, rgba: Uint8ClampedArray): void {
  const plan = RECOLOR_PLANS[fighterId];
  if (!plan) return;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const r = rgba[i] / 255;
    const g = rgba[i + 1] / 255;
    const b = rgba[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const c = max - min;
    const l = (max + min) / 2;
    if (max === 0 || min === 1) continue;

    let h = 0;
    if (c > 0) {
      if (max === r) h = ((g - b) / c + 6) % 6;
      else if (max === g) h = (b - r) / c + 2;
      else h = (r - g) / c + 4;
      h *= 60;
    }
    const s = c / (1 - Math.abs(2 * l - 1));

    let guard = 0;
    for (const range of plan.protect ?? []) guard = Math.max(guard, matchWeight(range, h, l, c));

    let total = 0;
    let outR = 0;
    let outG = 0;
    let outB = 0;
    for (const rule of plan.rules) {
      const w = matchWeight(rule, h, l, c);
      if (w === 0) continue;
      const drift = rule.hue ? hueDelta(h, rule.hue[0] + hueSpan(rule.hue) / 2) : 0;
      const hue = (rule.to + drift * (rule.keep ?? 0) + 720) % 360;
      const sat = Math.min(1, Math.max(s * (rule.sat ?? 1), rule.tint ?? 0));
      const light = 1 - Math.pow(1 - l, rule.lift ?? 1);
      outR += w * hslChannel(0, hue, sat, light);
      outG += w * hslChannel(8, hue, sat, light);
      outB += w * hslChannel(4, hue, sat, light);
      total += w;
    }
    if (total === 0) continue;

    // Overlapping rules average out; a partial match blends with the original color.
    const mix = Math.min(1, total) * (1 - guard);
    rgba[i] = rgba[i] * (1 - mix) + (outR / total) * mix;
    rgba[i + 1] = rgba[i + 1] * (1 - mix) + (outG / total) * mix;
    rgba[i + 2] = rgba[i + 2] * (1 - mix) + (outB / total) * mix;
  }
}

/** Picks the palettes both sides wear. Mirror matches always end up with two different looks. */
export function resolveMatchPalettes(
  p1: FighterId,
  p2: FighterId,
  p1WantsEx: boolean,
  p2WantsEx: boolean,
): [PaletteId, PaletteId] {
  const first: PaletteId = p1WantsEx ? 'ex' : 'default';
  if (p1 === p2) return [first, p1WantsEx ? 'default' : 'ex'];
  return [first, p2WantsEx ? 'ex' : 'default'];
}
