// Fighter color palettes: default look plus Arcade mastery tiers (EX, Overdrive, Apex, 24K Gold).

import type { FighterId } from './types';

export type PaletteId = 'default' | 'ex' | 'overdrive' | 'apex' | 'gold';

export type PaletteShortLabel = 'DEF' | 'EX' | 'T3' | 'T5' | 'GOLD';

export type PaletteVisualTier = 0 | 1 | 3 | 5 | 10;

export const PALETTE_ORDER: readonly PaletteId[] = ['default', 'ex', 'overdrive', 'apex', 'gold'];

export interface MasteryTierMeta {
  id: PaletteId;
  /** Display name for this tier or fighter colorway. */
  name: string;
  shortLabel: PaletteShortLabel;
  requiredClears: PaletteVisualTier;
  accentColor: string;
  secondaryColor: string;
  /** Three representative swatch colors for Character Select. */
  swatch: readonly [string, string, string];
}

export type FighterPaletteMeta = MasteryTierMeta;

export interface ExPalette {
  /** Short display name, e.g. "AZURE FLAME". */
  name: string;
  /** Accent colors that replace the fighter's own accents in UI while the EX look is worn. */
  accentColor: string;
  secondaryColor: string;
  /** Main colors of the look, for the Character Select swatch. */
  swatch: readonly [string, string, string];
}

export const MASTERY_TIERS: Record<PaletteId, MasteryTierMeta> = {
  default: {
    id: 'default',
    name: 'DEFAULT',
    shortLabel: 'DEF',
    requiredClears: 0,
    accentColor: '#94a3b8',
    secondaryColor: '#e2e8f0',
    swatch: ['#94a3b8', '#475569', '#e2e8f0'],
  },
  ex: {
    id: 'ex',
    name: 'EX STYLE',
    shortLabel: 'EX',
    requiredClears: 1,
    accentColor: '#38bdf8',
    secondaryColor: '#a5f3fc',
    swatch: ['#38bdf8', '#0284c7', '#e0f2fe'],
  },
  overdrive: {
    id: 'overdrive',
    name: 'OVERDRIVE',
    shortLabel: 'T3',
    requiredClears: 3,
    accentColor: '#ff2442',
    secondaryColor: '#dce6f2',
    swatch: ['#151720', '#ff2442', '#dce6f2'],
  },
  apex: {
    id: 'apex',
    name: 'APEX EVOLVED',
    shortLabel: 'T5',
    requiredClears: 5,
    accentColor: '#a855ff',
    secondaryColor: '#22f2ff',
    swatch: ['#a855ff', '#22f2ff', '#1b1436'],
  },
  gold: {
    id: 'gold',
    name: '24K FORGED GOLD',
    shortLabel: 'GOLD',
    requiredClears: 10,
    accentColor: '#ffd740',
    secondaryColor: '#fff2b8',
    swatch: ['#ffd740', '#a36b10', '#fff2b8'],
  },
};

const PALETTE_VISUAL_TIERS: Record<PaletteId, PaletteVisualTier> = {
  default: 0,
  ex: 1,
  overdrive: 3,
  apex: 5,
  gold: 10,
};

export function getPaletteVisualTier(paletteId: PaletteId): PaletteVisualTier {
  return PALETTE_VISUAL_TIERS[paletteId];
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

type FighterLookSeed = Pick<FighterPaletteMeta, 'name' | 'accentColor' | 'secondaryColor' | 'swatch'>;

const DEFAULT_LOOKS: Record<FighterId, FighterLookSeed> = {
  kael: {
    name: 'BLAZE FIST',
    accentColor: '#facc15',
    secondaryColor: '#fbbf24',
    swatch: ['#facc15', '#ff6b1a', '#24242e'],
  },
  yumi: {
    name: 'CYBER EDGE',
    accentColor: '#00e5ff',
    secondaryColor: '#c04dff',
    swatch: ['#00e5ff', '#c04dff', '#eef4ff'],
  },
  gaius: {
    name: 'IRON ONI',
    accentColor: '#e63946',
    secondaryColor: '#ffb703',
    swatch: ['#e63946', '#ffb703', '#232838'],
  },
  nyx: {
    name: 'VOID PULSE',
    accentColor: '#c04dff',
    secondaryColor: '#00e5ff',
    swatch: ['#c04dff', '#00e5ff', '#1e1633'],
  },
  kage: {
    name: 'SHADOW FANG',
    accentColor: '#10ff88',
    secondaryColor: '#5b4bff',
    swatch: ['#10ff88', '#5b4bff', '#141926'],
  },
  raja: {
    name: 'IRON TIGER',
    accentColor: '#ff9500',
    secondaryColor: '#e62e3d',
    swatch: ['#ff9500', '#e62e3d', '#2b1814'],
  },
  volt: {
    name: 'STORM CIRCUIT',
    accentColor: '#00f5d4',
    secondaryColor: '#39ff14',
    swatch: ['#00f5d4', '#39ff14', '#16262e'],
  },
  hana: {
    name: 'FROST LOTUS',
    accentColor: '#7dd3fc',
    secondaryColor: '#c084fc',
    swatch: ['#7dd3fc', '#c084fc', '#242240'],
  },
  rexx: {
    name: 'SOLAR RONIN',
    accentColor: '#ff5722',
    secondaryColor: '#ffd54f',
    swatch: ['#ff5722', '#ffd54f', '#2b1b16'],
  },
  kurogane: {
    name: 'MECHA RONIN',
    accentColor: '#ff1e42',
    secondaryColor: '#f5b700',
    swatch: ['#ff1e42', '#f5b700', '#20242c'],
  },
};

/** Tier 3 (3 Arcade clears): high-contrast obsidian, crimson, electric, and chrome battle-gear. */
const OVERDRIVE_LOOKS: Record<FighterId, FighterLookSeed> = {
  kael: {
    name: 'CRIMSON VANGUARD',
    accentColor: '#ff2442',
    secondaryColor: '#e6edf7',
    swatch: ['#181820', '#ff2442', '#d8e0ec'],
  },
  yumi: {
    name: 'OBSIDIAN VALKYRIE',
    accentColor: '#ff1e56',
    secondaryColor: '#c9d6e8',
    swatch: ['#14151c', '#ff1e56', '#c9d6e8'],
  },
  gaius: {
    name: 'CARBON JUGGERNAUT',
    accentColor: '#ff2a40',
    secondaryColor: '#d2dce8',
    swatch: ['#16171d', '#ff2a40', '#b8c4d4'],
  },
  nyx: {
    name: 'BLOOD SYNTH',
    accentColor: '#ff1f6a',
    secondaryColor: '#dfe8f5',
    swatch: ['#15141c', '#ff1f6a', '#dfe8f5'],
  },
  kage: {
    name: 'ONYX REAPER',
    accentColor: '#ff1744',
    secondaryColor: '#cfd8e6',
    swatch: ['#101218', '#ff1744', '#cfd8e6'],
  },
  raja: {
    name: 'OBSIDIAN CLAW',
    accentColor: '#ff2e4c',
    secondaryColor: '#e2e8f0',
    swatch: ['#17161d', '#ff2e4c', '#d8e0eb'],
  },
  volt: {
    name: 'REDLINE SURGE',
    accentColor: '#ff2442',
    secondaryColor: '#dbe6f2',
    swatch: ['#14151c', '#ff2442', '#dbe6f2'],
  },
  hana: {
    name: 'CRIMSON ECLIPSE',
    accentColor: '#ff2e55',
    secondaryColor: '#e6edf8',
    swatch: ['#18141e', '#ff2e55', '#e6edf8'],
  },
  rexx: {
    name: 'OBSIDIAN RONIN',
    accentColor: '#ff1f3d',
    secondaryColor: '#dde6f2',
    swatch: ['#14141b', '#ff1f3d', '#dde6f2'],
  },
  kurogane: {
    name: 'CHROME WARLORD',
    accentColor: '#ff1744',
    secondaryColor: '#e2ecf7',
    swatch: ['#14161d', '#ff1744', '#d4dfec'],
  },
};

/** Tier 5 (5 Arcade clears): evolved fighter looks with luminous weapon, trim, and energy accents. */
const APEX_LOOKS: Record<FighterId, FighterLookSeed> = {
  kael: {
    name: 'SOLAR SUPERNOVA',
    accentColor: '#c850ff',
    secondaryColor: '#5ef2ff',
    swatch: ['#c850ff', '#5ef2ff', '#1b1136'],
  },
  yumi: {
    name: 'ASTRAL SERAPH',
    accentColor: '#18ffb2',
    secondaryColor: '#9d6bff',
    swatch: ['#18ffb2', '#9d6bff', '#f0faff'],
  },
  gaius: {
    name: 'TITAN OVERLORD',
    accentColor: '#38b6ff',
    secondaryColor: '#ff6b35',
    swatch: ['#38b6ff', '#1e3a8a', '#ff6b35'],
  },
  nyx: {
    name: 'PRISM ECLIPSE',
    accentColor: '#00ffa6',
    secondaryColor: '#8c52ff',
    swatch: ['#00ffa6', '#8c52ff', '#e8fff7'],
  },
  kage: {
    name: 'PHANTOM VOLT',
    accentColor: '#22e5ff',
    secondaryColor: '#c77dff',
    swatch: ['#22e5ff', '#c77dff', '#181438'],
  },
  raja: {
    name: 'CELESTIAL TIGER',
    accentColor: '#00e0ff',
    secondaryColor: '#ffe066',
    swatch: ['#00e0ff', '#1b2b6b', '#ffe066'],
  },
  volt: {
    name: 'HYPERION ARC',
    accentColor: '#a855ff',
    secondaryColor: '#38f6ff',
    swatch: ['#a855ff', '#38f6ff', '#1a1236'],
  },
  hana: {
    name: 'CELESTIAL AURORA',
    accentColor: '#2effc8',
    secondaryColor: '#f472ff',
    swatch: ['#2effc8', '#f472ff', '#1b2a42'],
  },
  rexx: {
    name: 'ECLIPSE SHOGUN',
    accentColor: '#00f5b8',
    secondaryColor: '#b565ff',
    swatch: ['#00f5b8', '#b565ff', '#161b33'],
  },
  kurogane: {
    name: 'OMEGA SHOGUN',
    accentColor: '#b94dff',
    secondaryColor: '#3ef2ff',
    swatch: ['#b94dff', '#3ef2ff', '#251a3d'],
  },
};

/** Tier 10 (10 Arcade clears): forged 24K metallic gold treatment per fighter. */
const GOLD_LOOKS: Record<FighterId, FighterLookSeed> = {
  kael: {
    name: '24K SOVEREIGN',
    accentColor: '#ffd84d',
    secondaryColor: '#fff2b2',
    swatch: ['#ffd84d', '#b87d14', '#fff2b2'],
  },
  yumi: {
    name: 'GILDED EDGE',
    accentColor: '#ffdf6b',
    secondaryColor: '#fff4c4',
    swatch: ['#ffdf6b', '#a87012', '#fff4c4'],
  },
  gaius: {
    name: '24K COLOSSUS',
    accentColor: '#f5c542',
    secondaryColor: '#ffedb3',
    swatch: ['#f5c542', '#945f0e', '#ffedb3'],
  },
  nyx: {
    name: 'AUREATE PULSE',
    accentColor: '#ffd24c',
    secondaryColor: '#fff0ba',
    swatch: ['#ffd24c', '#ad7214', '#fff0ba'],
  },
  kage: {
    name: 'GILDED PHANTOM',
    accentColor: '#f7ca45',
    secondaryColor: '#ffefba',
    swatch: ['#f7ca45', '#996410', '#ffefba'],
  },
  raja: {
    name: '24K MAHARAJA',
    accentColor: '#ffc933',
    secondaryColor: '#fff0b3',
    swatch: ['#ffc933', '#9e680f', '#fff0b3'],
  },
  volt: {
    name: '24K OVERLOAD',
    accentColor: '#ffd94a',
    secondaryColor: '#fff4bd',
    swatch: ['#ffd94a', '#a66e10', '#fff4bd'],
  },
  hana: {
    name: 'GILDED LOTUS',
    accentColor: '#ffe066',
    secondaryColor: '#fff6cc',
    swatch: ['#ffe066', '#ab7414', '#fff6cc'],
  },
  rexx: {
    name: 'SOLAR EMPEROR',
    accentColor: '#ffd23f',
    secondaryColor: '#fff1b8',
    swatch: ['#ffd23f', '#a6690e', '#fff1b8'],
  },
  kurogane: {
    name: '24K SHOGUN',
    accentColor: '#ffd740',
    secondaryColor: '#fff2b5',
    swatch: ['#ffd740', '#9c630c', '#fff2b5'],
  },
};

function buildPaletteMeta(paletteId: PaletteId, seed: FighterLookSeed): FighterPaletteMeta {
  const tier = MASTERY_TIERS[paletteId];
  return {
    id: paletteId,
    name: seed.name,
    shortLabel: tier.shortLabel,
    requiredClears: tier.requiredClears,
    accentColor: seed.accentColor,
    secondaryColor: seed.secondaryColor,
    swatch: seed.swatch,
  };
}

function buildFighterPalettes(fighterId: FighterId): Record<PaletteId, FighterPaletteMeta> {
  return {
    default: buildPaletteMeta('default', DEFAULT_LOOKS[fighterId]),
    ex: buildPaletteMeta('ex', EX_PALETTES[fighterId]),
    overdrive: buildPaletteMeta('overdrive', OVERDRIVE_LOOKS[fighterId]),
    apex: buildPaletteMeta('apex', APEX_LOOKS[fighterId]),
    gold: buildPaletteMeta('gold', GOLD_LOOKS[fighterId]),
  };
}

export const FIGHTER_PALETTES: Record<FighterId, Record<PaletteId, FighterPaletteMeta>> = {
  kael: buildFighterPalettes('kael'),
  yumi: buildFighterPalettes('yumi'),
  gaius: buildFighterPalettes('gaius'),
  nyx: buildFighterPalettes('nyx'),
  kage: buildFighterPalettes('kage'),
  raja: buildFighterPalettes('raja'),
  volt: buildFighterPalettes('volt'),
  hana: buildFighterPalettes('hana'),
  rexx: buildFighterPalettes('rexx'),
  kurogane: buildFighterPalettes('kurogane'),
};

export function getFighterPalette(fighterId: FighterId, paletteId: PaletteId): FighterPaletteMeta {
  return FIGHTER_PALETTES[fighterId][paletteId];
}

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
  /** Pixels that keep their color: natural skin tones, mostly. */
  protect?: readonly SourceRange[];
}

const HUE_FEATHER = 5;
const LIGHT_FEATHER = 0.08;
const CHROMA_FEATHER = 0.06;

const SKIN_GUARD: SourceRange = { hue: [12, 36], light: [0.42, 0.92], chroma: [0.12, 0.68] };

const EX_RECOLOR_PLANS: Record<FighterId, RecolorPlan> = {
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

const OVERDRIVE_RECOLOR_PLANS: Record<FighterId, RecolorPlan> = {
  kael: {
    rules: [
      { hue: [39, 70], to: 352, keep: 0.25, sat: 1.15, lift: 0.9 },
      { hue: [320, 9], chroma: [0.12, 1], to: 215, keep: 0.1, sat: 0.18, lift: 0.75 },
      { hue: [9, 39], chroma: [0.76, 1], to: 356, keep: 0.2, sat: 1.2 },
      { hue: [190, 270], to: 230, keep: 0.1, sat: 0.2, lift: 0.55 },
    ],
    protect: [SKIN_GUARD],
  },
  yumi: {
    rules: [
      { hue: [165, 218], chroma: [0.12, 1], to: 348, keep: 0.25, sat: 1.2, lift: 1.05 },
      { hue: [218, 310], chroma: [0.05, 1], to: 230, keep: 0.1, sat: 0.18, lift: 0.45 },
      { chroma: [0, 0.12], light: [0.35, 1], to: 215, sat: 0.2, tint: 0.12, lift: 0.85 },
    ],
    protect: [SKIN_GUARD],
  },
  gaius: {
    rules: [
      { hue: [325, 14], chroma: [0.12, 1], to: 354, keep: 0.2, sat: 1.25, lift: 1.1 },
      { hue: [190, 290], to: 220, keep: 0.1, sat: 0.12, lift: 0.5 },
      { hue: [35, 68], to: 210, keep: 0.1, sat: 0.12, lift: 1.4 },
    ],
    protect: [SKIN_GUARD],
  },
  nyx: {
    rules: [
      { hue: [225, 335], chroma: [0.22, 1], to: 342, keep: 0.2, sat: 1.25, lift: 1.05 },
      { hue: [225, 335], chroma: [0, 0.16], to: 240, keep: 0.1, sat: 0.12, lift: 0.45 },
      { hue: [165, 220], to: 205, keep: 0.1, sat: 0.2, lift: 1.65 },
      { chroma: [0, 0.1], light: [0.35, 1], to: 220, sat: 0.15, tint: 0.1 },
    ],
    protect: [SKIN_GUARD],
  },
  kage: {
    rules: [
      { hue: [90, 185], chroma: [0.1, 1], to: 350, keep: 0.2, sat: 1.25, lift: 1.05 },
      { hue: [190, 335], to: 220, keep: 0.1, sat: 0.14, lift: 0.55 },
    ],
    protect: [SKIN_GUARD],
  },
  raja: {
    rules: [
      { hue: [320, 7], chroma: [0.12, 1], to: 225, keep: 0.1, sat: 0.16, lift: 0.42 },
      { hue: [36, 70], to: 352, keep: 0.25, sat: 1.2, lift: 1.05 },
      { hue: [190, 270], to: 215, keep: 0.1, sat: 0.15, lift: 1.5 },
    ],
    protect: [SKIN_GUARD],
  },
  volt: {
    rules: [
      { hue: [100, 280], light: [0.5, 1], to: 352, keep: 0.15, sat: 1.3, lift: 1.05 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0.3, 1], to: 346, sat: 1.25, lift: 1.1 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0, 0.24], to: 225, sat: 0.12, lift: 0.55 },
    ],
    protect: [SKIN_GUARD],
  },
  hana: {
    rules: [
      { hue: [165, 290], light: [0.5, 1], to: 348, keep: 0.2, sat: 1.25, lift: 1.05 },
      { hue: [165, 290], light: [0, 0.5], to: 235, keep: 0.1, sat: 0.18, lift: 0.48 },
    ],
    protect: [SKIN_GUARD],
  },
  rexx: {
    rules: [
      { hue: [33, 75], to: 215, keep: 0.1, sat: 0.18, lift: 1.25 },
      { hue: [9, 39], chroma: [0.76, 1], to: 352, keep: 0.2, sat: 1.25 },
      { hue: [325, 10], chroma: [0.1, 1], to: 350, keep: 0.2, sat: 1.2, lift: 0.9 },
      { hue: [10, 33], chroma: [0.16, 0.7], light: [0, 0.42], to: 225, sat: 0.14, lift: 0.55 },
      { hue: [10, 33], chroma: [0, 0.1], to: 220, keep: 0.1, sat: 0.15, lift: 0.65 },
    ],
    protect: [{ hue: [12, 32], light: [0.5, 1], chroma: [0, 0.7] }, SKIN_GUARD],
  },
  kurogane: {
    rules: [
      { hue: [315, 14], chroma: [0.08, 1], to: 352, keep: 0.2, sat: 1.3, lift: 1.1 },
      { hue: [34, 68], to: 212, keep: 0.1, sat: 0.16, lift: 1.35 },
      { hue: [190, 265], to: 225, keep: 0.1, sat: 0.12, lift: 0.55 },
    ],
  },
};

const APEX_RECOLOR_PLANS: Record<FighterId, RecolorPlan> = {
  kael: {
    rules: [
      { hue: [39, 70], to: 282, keep: 0.35, sat: 1.15, lift: 1.15 },
      { hue: [320, 9], chroma: [0.12, 1], to: 188, keep: 0.25, sat: 1.15, lift: 1.4 },
      { hue: [9, 39], chroma: [0.76, 1], to: 306, keep: 0.25, sat: 1.2, lift: 1.15 },
    ],
    protect: [SKIN_GUARD],
  },
  yumi: {
    rules: [
      { hue: [165, 218], chroma: [0.12, 1], to: 158, keep: 0.3, sat: 1.2, lift: 1.2 },
      { hue: [218, 310], chroma: [0.05, 1], to: 266, keep: 0.35, sat: 1.25, lift: 1.15 },
      { chroma: [0, 0.12], light: [0.35, 1], to: 195, sat: 0.6, tint: 0.35, lift: 1.25 },
    ],
    protect: [SKIN_GUARD],
  },
  gaius: {
    rules: [
      { hue: [325, 14], chroma: [0.12, 1], to: 212, keep: 0.35, sat: 1.2, lift: 1.15 },
      { hue: [190, 290], to: 228, keep: 0.25, sat: 0.85, lift: 1.2 },
      { hue: [35, 68], to: 24, keep: 0.25, sat: 1.25, lift: 1.25 },
    ],
    protect: [SKIN_GUARD],
  },
  nyx: {
    rules: [
      { hue: [225, 335], chroma: [0.22, 1], to: 162, keep: 0.25, sat: 1.3, lift: 1.25 },
      { hue: [225, 335], chroma: [0, 0.16], to: 238, keep: 0.2, sat: 0.7, lift: 0.85 },
      { hue: [165, 220], to: 274, keep: 0.2, sat: 1.25, lift: 1.2 },
      { chroma: [0, 0.1], light: [0.35, 1], to: 175, tint: 0.45, lift: 1.2 },
    ],
    protect: [SKIN_GUARD],
  },
  kage: {
    rules: [
      { hue: [90, 185], chroma: [0.1, 1], to: 192, keep: 0.25, sat: 1.25, lift: 1.25 },
      { hue: [190, 335], to: 272, keep: 0.3, sat: 0.95, lift: 1.35 },
    ],
    protect: [SKIN_GUARD],
  },
  raja: {
    rules: [
      { hue: [320, 7], chroma: [0.12, 1], to: 206, keep: 0.35, sat: 1.2, lift: 1.2 },
      { hue: [36, 70], to: 164, keep: 0.3, sat: 1.15, lift: 1.2 },
    ],
    protect: [SKIN_GUARD],
  },
  volt: {
    rules: [
      { hue: [100, 280], light: [0.5, 1], to: 276, keep: 0.2, sat: 1.3, lift: 1.15 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0.3, 1], to: 256, sat: 1.25, lift: 1.25 },
      { hue: [100, 280], light: [0, 0.5], chroma: [0, 0.24], to: 232, sat: 0.45, lift: 1.2 },
    ],
    protect: [SKIN_GUARD],
  },
  hana: {
    rules: [
      { hue: [165, 290], light: [0.5, 1], to: 162, keep: 0.25, sat: 1.25, lift: 1.15 },
      { hue: [165, 290], light: [0, 0.5], to: 294, keep: 0.25, sat: 1.15, lift: 1.15 },
    ],
    protect: [SKIN_GUARD],
  },
  rexx: {
    rules: [
      { hue: [33, 75], to: 164, keep: 0.35, sat: 1.2, lift: 1.15 },
      { hue: [9, 39], chroma: [0.76, 1], to: 184, keep: 0.25, sat: 1.2 },
      { hue: [325, 10], chroma: [0.1, 1], to: 274, keep: 0.3, sat: 1.15, lift: 1.2 },
      { hue: [10, 33], chroma: [0.16, 0.7], light: [0, 0.42], to: 242, sat: 0.65, lift: 1.1 },
      { hue: [10, 33], chroma: [0, 0.1], to: 235, keep: 0.2, sat: 0.45, lift: 1.1 },
    ],
    protect: [{ hue: [12, 32], light: [0.5, 1], chroma: [0, 0.7] }, SKIN_GUARD],
  },
  kurogane: {
    rules: [
      { hue: [315, 14], chroma: [0.08, 1], to: 278, keep: 0.3, sat: 1.25, lift: 1.2 },
      { hue: [34, 68], to: 186, keep: 0.25, sat: 1.2, lift: 1.2 },
      { hue: [190, 265], to: 248, keep: 0.2, sat: 0.45, lift: 1.25 },
    ],
  },
};

const TIER_RECOLOR_PLANS: Record<'ex' | 'overdrive' | 'apex', Record<FighterId, RecolorPlan>> = {
  ex: EX_RECOLOR_PLANS,
  overdrive: OVERDRIVE_RECOLOR_PLANS,
  apex: APEX_RECOLOR_PLANS,
};

/**
 * Multi-stop forged 24K metallic gold luminance ramp:
 * obsidian ink outlines -> dark bronze shadows -> burnished gold midtones ->
 * radiant 24K gold -> bright champagne specular highlights.
 */
const GOLD_RAMP: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 4, 3, 2],
  [0.06, 14, 9, 4],
  [0.16, 54, 34, 11],
  [0.34, 138, 92, 21],
  [0.56, 220, 166, 38],
  [0.78, 249, 214, 94],
  [0.92, 255, 242, 184],
  [1.0, 255, 252, 232],
];

/** Subtle per-fighter alloy warmth/sheen offset applied strictly to midtones. */
const GOLD_ALLOY_TINT: Record<FighterId, readonly [number, number, number]> = {
  kael: [4, -1, -2],
  yumi: [0, 3, 6],
  gaius: [2, -4, -4],
  nyx: [3, 1, 5],
  kage: [-2, 1, 3],
  raja: [5, -1, -3],
  volt: [1, 4, 2],
  hana: [-1, 4, 7],
  rexx: [5, 0, -2],
  kurogane: [-2, -2, 0],
};

function clampByte(value: number): number {
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
}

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

function sampleGoldRamp(t: number): [number, number, number] {
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  for (let i = 1; i < GOLD_RAMP.length; i += 1) {
    const prev = GOLD_RAMP[i - 1];
    const next = GOLD_RAMP[i];
    if (clamped <= next[0]) {
      const span = next[0] - prev[0];
      const f = span > 0 ? (clamped - prev[0]) / span : 0;
      return [
        prev[1] + (next[1] - prev[1]) * f,
        prev[2] + (next[2] - prev[2]) * f,
        prev[3] + (next[3] - prev[3]) * f,
      ];
    }
  }
  const last = GOLD_RAMP[GOLD_RAMP.length - 1];
  return [last[1], last[2], last[3]];
}

function remapGoldPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  fighterId?: FighterId,
): [number, number, number, number] {
  if (a === 0) return [r, g, b, a];

  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const chroma = max - min;
  const luma = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;

  // Preserve crisp dark pixel outlines without washing them out.
  if (luma <= 0.045 && max <= 0.07) {
    const [or, og, ob] = sampleGoldRamp(luma);
    return [clampByte(or), clampByte(og), clampByte(ob), a];
  }

  // Gentle metallic S-curve for sculpted specular contrast, plus subtle chroma detail separation.
  const shaped =
    luma < 0.5
      ? 0.5 * Math.pow(2 * luma, 1.08)
      : 1 - 0.5 * Math.pow(2 * (1 - luma), 1.08);
  const midWeight = Math.sin(Math.PI * luma);
  const detailShift = (chroma - 0.3) * 0.055 * midWeight;
  const t = Math.max(0, Math.min(1, shaped + detailShift));

  let [outR, outG, outB] = sampleGoldRamp(t);
  if (fighterId) {
    const tint = GOLD_ALLOY_TINT[fighterId];
    if (tint) {
      outR += tint[0] * midWeight;
      outG += tint[1] * midWeight;
      outB += tint[2] * midWeight;
    }
  }

  return [clampByte(outR), clampByte(outG), clampByte(outB), a];
}

function remapPlanPixel(
  plan: RecolorPlan,
  rByte: number,
  gByte: number,
  bByte: number,
  aByte: number,
): [number, number, number, number] {
  if (aByte === 0) return [rByte, gByte, bByte, aByte];
  const r = rByte / 255;
  const g = gByte / 255;
  const b = bByte / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const c = max - min;
  const l = (max + min) / 2;
  if (max === 0 || min === 1) return [rByte, gByte, bByte, aByte];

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
  if (total === 0) return [rByte, gByte, bByte, aByte];

  // Overlapping rules average out; a partial match blends with the original color.
  const mix = Math.min(1, total) * (1 - guard);
  return [
    clampByte(rByte * (1 - mix) + (outR / total) * mix),
    clampByte(gByte * (1 - mix) + (outG / total) * mix),
    clampByte(bByte * (1 - mix) + (outB / total) * mix),
    aByte,
  ];
}

function applyRecolorPlan(plan: RecolorPlan | undefined, rgba: Uint8ClampedArray): void {
  if (!plan) return;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const [r, g, b] = remapPlanPixel(plan, rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
  }
}

/** Pure single-pixel remapper usable directly in Node tests without a DOM canvas. */
export function remapPixelRgba(
  fighterId: FighterId,
  paletteId: PaletteId,
  r: number,
  g: number,
  b: number,
  a: number,
): [number, number, number, number] {
  if (paletteId === 'default' || a === 0) return [r, g, b, a];
  if (paletteId === 'gold') return remapGoldPixel(r, g, b, a, fighterId);
  const plan = TIER_RECOLOR_PLANS[paletteId]?.[fighterId];
  if (!plan) return [r, g, b, a];
  return remapPlanPixel(plan, r, g, b, a);
}

/** Recolors RGBA pixels in place into forged 24K metallic gold. Alpha is never changed. */
export function applyGoldPalette(rgba: Uint8ClampedArray, fighterId?: FighterId): void {
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const [r, g, b] = remapGoldPixel(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3], fighterId);
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
  }
}

/** Recolors RGBA pixels in place into the fighter's EX look. Alpha is never changed. */
export function applyExPalette(fighterId: FighterId, rgba: Uint8ClampedArray): void {
  applyRecolorPlan(EX_RECOLOR_PLANS[fighterId], rgba);
}

/** Recolors an RGBA pixel buffer in place for any mastery palette tier. Alpha is never changed. */
export function applyPaletteToRgba(
  fighterId: FighterId,
  paletteId: PaletteId,
  rgba: Uint8ClampedArray,
): void {
  if (paletteId === 'default') return;
  if (paletteId === 'gold') {
    applyGoldPalette(rgba, fighterId);
    return;
  }
  applyRecolorPlan(TIER_RECOLOR_PLANS[paletteId]?.[fighterId], rgba);
}

/** Pure pixel-buffer helper for ImageData-like objects; works in both browser and Node tests. */
export function applyPaletteToImageData<T extends { data: Uint8ClampedArray }>(
  fighterId: FighterId,
  paletteId: PaletteId,
  imageData: T,
): T {
  applyPaletteToRgba(fighterId, paletteId, imageData.data);
  return imageData;
}

function getSourceDimensions(source: CanvasImageSource): { width: number; height: number } {
  if ('naturalWidth' in source && source.naturalWidth > 0) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  if ('videoWidth' in source && source.videoWidth > 0) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if ('displayWidth' in source && source.displayWidth > 0) {
    return { width: source.displayWidth, height: source.displayHeight };
  }
  if ('width' in source && 'height' in source) {
    const width = typeof source.width === 'number' ? source.width : source.width.baseVal.value;
    const height = typeof source.height === 'number' ? source.height : source.height.baseVal.value;
    return { width, height };
  }
  return { width: 0, height: 0 };
}

/** Renders a CanvasImageSource onto a new HTMLCanvasElement with the requested palette applied. */
export function applyPalette(
  fighterId: FighterId,
  paletteId: PaletteId,
  source: CanvasImageSource,
): HTMLCanvasElement {
  const { width, height } = getSourceDimensions(source);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || width <= 0 || height <= 0) return canvas;
  ctx.drawImage(source, 0, 0);
  if (paletteId === 'default') return canvas;
  try {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyPaletteToImageData(fighterId, paletteId, pixels);
    ctx.putImageData(pixels, 0, 0);
  } catch {
    // Tainted or unreadable canvas: return the unmodified drawn source.
  }
  return canvas;
}

function normalizePaletteChoice(choice: boolean | PaletteId): PaletteId {
  if (typeof choice === 'boolean') return choice ? 'ex' : 'default';
  return choice;
}

/** Picks the palettes both sides wear. Mirror matches always end up with two different looks. */
export function resolveMatchPalettes(
  p1: FighterId,
  p2: FighterId,
  p1Choice: boolean | PaletteId,
  p2Choice: boolean | PaletteId,
): [PaletteId, PaletteId] {
  const first = normalizePaletteChoice(p1Choice);
  const second = normalizePaletteChoice(p2Choice);
  if (p1 === p2 && first === second) {
    return [first, first === 'default' ? 'ex' : 'default'];
  }
  return [first, second];
}
