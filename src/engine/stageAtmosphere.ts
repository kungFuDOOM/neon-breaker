// Live stage atmosphere: glows pinned to the light sources painted in each backdrop, wet-floor
// sheen, light shafts, haze, and two depth layers of ambient particles. Particle pools are fixed
// size and every glow is a pre-rendered sprite, so nothing here allocates per frame.

import { getStageAtmosphereProfile } from './animPolish';
import { drawGlow, GradientCache, tintedRgba, type GlowSpriteCache } from './renderUtil';
import { GROUND_Y, STAGE_HEIGHT, STAGE_WIDTH } from './types';
import type { StageId } from './types';

/** All stage backdrops share this pixel size; light anchors below use its coordinates. */
export const STAGE_ART_WIDTH = 1280;
export const STAGE_ART_HEIGHT = 720;

export const MAX_BACK_MOTES = 32;
export const MAX_FRONT_MOTES = 14;
const GLINT_COUNT = 16;

// Hoisted stage landmark coordinate tables (zero per-frame allocations)
const ROOFTOP_BOKEH_COLORS: readonly string[] = ['#00e5ff', '#ff4fb0', '#c94dff', '#ff4a3a'];
const KYOTO_BOKEH_COLORS: readonly string[] = ['#ff7a34', '#ffbe78', '#38bdf8', '#c084fc'];
const NEON_BILLBOARDS: ReadonlyArray<readonly [number, number, number, number, string]> = [
  [164, 122, 58, 184, '#6cf4ff'],
  [332, 114, 46, 124, '#e28fff'],
  [812, 178, 44, 100, '#6cf4ff'],
  [954, 114, 72, 186, '#ff80cf'],
];
const FOUNDRY_POURS: ReadonlyArray<readonly [number, number, number, number]> = [
  [262, 268, 452, 22],
  [641, 214, 434, 28],
  [1020, 268, 452, 22],
];
const BANGKOK_SIGNS: ReadonlyArray<readonly [number, number, number, number, string]> = [
  [378, 108, 46, 146, '#ff6a98'],
  [866, 134, 56, 134, '#ff8050'],
];
const CITADEL_PEAKS: ReadonlyArray<readonly [number, number]> = [
  [147, 232],
  [1128, 206],
];
const GLACIER_CURTAIN_COLORS: readonly string[] = ['#34d399', '#7dd3fc'];
const GLACIER_AURORA_COLORS: readonly string[] = ['#34d399', '#7dd3fc', '#a78bfa'];
const KYOTO_CARTS: readonly number[] = [472, 822];
const KYOTO_ALLEY_SIGNS: ReadonlyArray<readonly [number, number, number, number, string]> = [
  [282, 198, 26, 44, '#6ad8ff'],
  [766, 308, 22, 42, '#d8a6ff'],
];
const ROOFTOP_RIPPLE_COLORS: readonly string[] = ['#00e5ff', '#d14dff', '#ff4fb0'];
const ASTRAL_PILLARS: ReadonlyArray<readonly [number, number]> = [
  [165, 290],
  [1122, 290],
];
const SHRINE_LANTERN_HALOS: ReadonlyArray<readonly [number, number, string]> = [
  [76, 366, '#3cf0a0'],
  [376, 366, '#ff9a4a'],
  [901, 366, '#3cf0a0'],
  [1205, 366, '#ff9a4a'],
];
const BANGKOK_OUTER_LANTERNS: ReadonlyArray<readonly [number, number]> = [
  [98, 247],
  [229, 287],
  [1047, 287],
  [1183, 247],
];
const CITADEL_SPIRES: ReadonlyArray<readonly [number, number]> = [
  [147, 224],
  [286, 182],
  [994, 182],
  [1128, 198],
];
const KYOTO_OUTER_LANTERNS: ReadonlyArray<readonly [number, number]> = [
  [170, 278],
  [280, 290],
  [1046, 304],
  [1186, 272],
];

/** Where the backdrop art landed in world space this frame (uniform scale). */
export interface ArtTransform {
  x: number;
  y: number;
  scale: number;
}

export interface AtmosphereFrame {
  /** Render tick (60Hz). */
  tick: number;
  /** World-space horizontal extents, including edge padding. */
  left: number;
  right: number;
  camX: number;
  art: ArtTransform;
  /** 0..1 surge after heavy hits, tinted with `reactiveColor`. */
  reactive: number;
  reactiveColor: string;
  /** 0..1 lightning flash currently lighting the sky and wet floor. */
  lightning: number;
  /** Reduced-motion mode: no strobes, fewer particles. */
  calm: boolean;
  /** Compact/mobile lite mode: trims heavier foreground glints and landmarks to sustain 60fps. */
  lite?: boolean;
}

/** A glow over a lamp, sign, moon or furnace painted in the art. */
export interface StageLamp {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
  /** 0 = steady, 1 = restless flame. */
  flicker: number;
}

/** A vertical reflection streak on the arena floor. */
export interface FloorSheen {
  x: number;
  halfWidth: number;
  color: string;
  alpha: number;
}

export type MoteKind = 'rain' | 'ember' | 'star' | 'leaf' | 'ash' | 'dust';

export interface MoteLayer {
  kind: MoteKind;
  count: number;
  colors: readonly string[];
  vx: number;
  vy: number;
  sway: number;
  minSize: number;
  maxSize: number;
  alpha: number;
  top: number;
  bottom: number;
  /** Camera parallax: 0 moves with the arena, higher values slide faster. */
  depth: number;
}

export interface StageScene {
  lamps: readonly StageLamp[];
  sheen: readonly FloorSheen[];
  /** Strength of floor reflections and glints, 0..1. */
  wetness: number;
  back: MoteLayer;
  front: MoteLayer;
  /** Low haze drifting across the very front of the arena floor. */
  hazeColor: string;
  hazeAlpha: number;
}

function lampRow(
  points: ReadonlyArray<readonly [x: number, y: number]>,
  radius: number,
  color: string,
  alpha: number,
  flicker: number,
): StageLamp[] {
  return points.map(([x, y]) => ({ x, y, radius, color, alpha, flicker }));
}

function sheenRow(
  xs: readonly number[],
  halfWidth: number,
  color: string,
  alpha: number,
): FloorSheen[] {
  return xs.map((x) => ({ x, halfWidth, color, alpha }));
}

export const STAGE_SCENES: Readonly<Record<StageId, StageScene>> = {
  // Rain-soaked rooftop: billboard glow above, neon smeared across the wet stone below.
  neon_rooftop: {
    lamps: [
      { x: 192, y: 212, radius: 130, color: '#00e5ff', alpha: 0.13, flicker: 0.35 },
      { x: 355, y: 173, radius: 100, color: '#c94dff', alpha: 0.12, flicker: 0.45 },
      { x: 833, y: 228, radius: 95, color: '#00e5ff', alpha: 0.12, flicker: 0.4 },
      { x: 988, y: 208, radius: 130, color: '#ff4fb0', alpha: 0.13, flicker: 0.35 },
      { x: 684, y: 86, radius: 120, color: '#cfe0ff', alpha: 0.08, flicker: 0 },
      ...lampRow([[110, 408], [300, 408], [503, 408], [776, 408], [990, 408], [1162, 408]], 52, '#ff4a3a', 0.13, 0.3),
    ],
    sheen: [
      ...sheenRow([180, 838], 44, '#00d8ff', 0.17),
      ...sheenRow([362, 986], 48, '#d14dff', 0.17),
      ...sheenRow([112, 500, 778, 1162], 34, '#ff4a4a', 0.13),
      { x: 684, halfWidth: 56, color: '#b9d2ff', alpha: 0.1 },
    ],
    wetness: 1,
    back: {
      kind: 'rain', count: 30, colors: ['#7fb8e8', '#6aa0ff'], vx: -1.2, vy: 9, sway: 0,
      minSize: 7, maxSize: 12, alpha: 0.2, top: -20, bottom: 372, depth: 0.12,
    },
    front: {
      kind: 'rain', count: 14, colors: ['#8ff4ff', '#f0a8ff'], vx: -5.2, vy: 27, sway: 0,
      minSize: 34, maxSize: 56, alpha: 0.17, top: -60, bottom: STAGE_HEIGHT + 20, depth: 0.7,
    },
    hazeColor: '#4a86d8',
    hazeAlpha: 0.07,
  },

  // Dry sunset platform: low sun bloom, sign glow, and sparks blown along by passing trains.
  shibuya_skyrail: {
    lamps: [
      { x: 558, y: 350, radius: 190, color: '#ffb347', alpha: 0.17, flicker: 0 },
      { x: 177, y: 262, radius: 90, color: '#ff6a2a', alpha: 0.13, flicker: 0.45 },
      { x: 262, y: 260, radius: 86, color: '#d86bff', alpha: 0.13, flicker: 0.4 },
      { x: 729, y: 312, radius: 98, color: '#ff4a2a', alpha: 0.14, flicker: 0.45 },
      { x: 1250, y: 368, radius: 60, color: '#ff5fc0', alpha: 0.1, flicker: 0.5 },
    ],
    sheen: [
      { x: 558, halfWidth: 120, color: '#ffa24a', alpha: 0.13 },
      ...sheenRow([177, 729], 60, '#ff6a3a', 0.08),
      { x: 262, halfWidth: 54, color: '#c86bff', alpha: 0.07 },
    ],
    wetness: 0.4,
    back: {
      kind: 'dust', count: 18, colors: ['#ffc46b', '#ff8a5c'], vx: -0.5, vy: -0.12, sway: 0.25,
      minSize: 2, maxSize: 3, alpha: 0.42, top: 150, bottom: 420, depth: 0.15,
    },
    front: {
      kind: 'ember', count: 9, colors: ['#ffb14a', '#ff7a4a'], vx: -2.6, vy: -0.3, sway: 0.5,
      minSize: 3, maxSize: 5, alpha: 0.42, top: 40, bottom: STAGE_HEIGHT + 10, depth: 0.6,
    },
    hazeColor: '#ff9a5c',
    hazeAlpha: 0.055,
  },

  // Three molten pours feeding the pool behind the arena.
  ironclad_foundry: {
    lamps: [
      { x: 641, y: 320, radius: 190, color: '#ff8a26', alpha: 0.17, flicker: 0.7 },
      { x: 265, y: 365, radius: 160, color: '#ff7a1e', alpha: 0.16, flicker: 0.75 },
      { x: 1020, y: 365, radius: 160, color: '#ff7a1e', alpha: 0.16, flicker: 0.75 },
      { x: 641, y: 432, radius: 120, color: '#ffc04a', alpha: 0.12, flicker: 0.9 },
    ],
    sheen: [
      { x: 641, halfWidth: 74, color: '#ff7a24', alpha: 0.2 },
      ...sheenRow([268, 1012], 60, '#ff6a1c', 0.18),
    ],
    wetness: 0.55,
    back: {
      kind: 'ember', count: 30, colors: ['#ff8a2a', '#ffd166', '#ff5a1c'], vx: 0.1, vy: -1.5, sway: 0.55,
      minSize: 2, maxSize: 3, alpha: 0.8, top: 40, bottom: 400, depth: 0.12,
    },
    front: {
      kind: 'ember', count: 12, colors: ['#ff9a34', '#ffce5c'], vx: 0.3, vy: -2.4, sway: 0.9,
      minSize: 3, maxSize: 6, alpha: 0.6, top: -10, bottom: STAGE_HEIGHT + 10, depth: 0.6,
    },
    hazeColor: '#ff6a24',
    hazeAlpha: 0.075,
  },

  // Crystal glow and moonlight under a slowly turning sky.
  astral_observatory: {
    lamps: [
      { x: 641, y: 177, radius: 170, color: '#ffe9b8', alpha: 0.12, flicker: 0 },
      { x: 165, y: 300, radius: 150, color: '#5a8cff', alpha: 0.13, flicker: 0.2 },
      { x: 1122, y: 300, radius: 150, color: '#5a8cff', alpha: 0.13, flicker: 0.2 },
      { x: 352, y: 370, radius: 90, color: '#5ad0ff', alpha: 0.1, flicker: 0.2 },
      { x: 930, y: 370, radius: 90, color: '#5ad0ff', alpha: 0.1, flicker: 0.2 },
    ],
    sheen: [
      { x: 641, halfWidth: 60, color: '#d8dcff', alpha: 0.12 },
      ...sheenRow([180, 1110], 60, '#7a5cff', 0.17),
      ...sheenRow([368, 922], 40, '#3fb8ff', 0.14),
    ],
    wetness: 0.8,
    back: {
      kind: 'star', count: 32, colors: ['#ffffff', '#a8e4ff', '#d0b4ff'], vx: 0.05, vy: 0, sway: 0,
      minSize: 1, maxSize: 3, alpha: 0.85, top: -10, bottom: 300, depth: 0.04,
    },
    front: {
      kind: 'star', count: 10, colors: ['#8fe8ff', '#c79bff'], vx: 0.3, vy: -0.35, sway: 0.3,
      minSize: 2, maxSize: 4, alpha: 0.5, top: 10, bottom: STAGE_HEIGHT + 10, depth: 0.5,
    },
    hazeColor: '#6a6cff',
    hazeAlpha: 0.065,
  },

  // Green and amber paper lanterns, ground mist, and leaves coming down from the canopy.
  midnight_bamboo_shrine: {
    lamps: [
      ...lampRow([[76, 366], [376, 366], [901, 366], [1205, 366]], 74, '#3cf0a0', 0.15, 0.35),
      ...lampRow([[190, 352], [273, 366], [480, 366], [797, 366], [1005, 366], [1090, 352]], 74, '#ff9a4a', 0.15, 0.5),
    ],
    sheen: [
      ...sheenRow([76, 370, 901, 1206], 38, '#34d890', 0.16),
      ...sheenRow([190, 482, 797, 1010], 38, '#ff7a3a', 0.15),
      { x: 641, halfWidth: 52, color: '#9ab4ff', alpha: 0.08 },
    ],
    wetness: 0.9,
    back: {
      kind: 'leaf', count: 14, colors: ['#3f8f5c', '#5cb878', '#2f6f4a'], vx: -0.55, vy: 0.75, sway: 0.9,
      minSize: 5, maxSize: 7, alpha: 0.6, top: -20, bottom: 440, depth: 0.15,
    },
    front: {
      kind: 'leaf', count: 9, colors: ['#5fd08a', '#8fe0a0'], vx: -1.2, vy: 1.5, sway: 1.5,
      minSize: 9, maxSize: 13, alpha: 0.5, top: -30, bottom: STAGE_HEIGHT + 20, depth: 0.65,
    },
    hazeColor: '#7fd8c0',
    hazeAlpha: 0.07,
  },

  // Stadium floodlights over an open-air ring strung with red lanterns.
  bangkok_neon_ring: {
    lamps: [
      ...lampRow([[240, 48], [1040, 48]], 150, '#ffe0a0', 0.2, 0.08),
      { x: 400, y: 172, radius: 90, color: '#ff4060', alpha: 0.11, flicker: 0.45 },
      { x: 893, y: 205, radius: 90, color: '#ff4a3a', alpha: 0.11, flicker: 0.45 },
      ...lampRow([[98, 247], [229, 287], [386, 333], [571, 363], [708, 362], [893, 333], [1047, 287], [1183, 247]], 50, '#ff4030', 0.12, 0.3),
    ],
    sheen: [
      { x: 672, halfWidth: 60, color: '#ffd890', alpha: 0.13 },
      ...sheenRow([100, 232, 395, 508], 34, '#ff4a34', 0.12),
      ...sheenRow([780, 893, 1046, 1180], 34, '#ff4a34', 0.12),
    ],
    wetness: 0.7,
    back: {
      kind: 'dust', count: 22, colors: ['#ffe2a8', '#ffb870'], vx: 0.12, vy: -0.25, sway: 0.35,
      minSize: 2, maxSize: 3, alpha: 0.45, top: 40, bottom: 430, depth: 0.12,
    },
    front: {
      kind: 'dust', count: 9, colors: ['#ffd890', '#ff9a6a'], vx: -0.4, vy: -0.5, sway: 0.5,
      minSize: 3, maxSize: 5, alpha: 0.36, top: 10, bottom: STAGE_HEIGHT + 10, depth: 0.55,
    },
    hazeColor: '#ffb060',
    hazeAlpha: 0.06,
  },

  // Blood moon over erupting peaks, ash falling through distant red lightning.
  crimson_citadel: {
    lamps: [
      { x: 640, y: 128, radius: 230, color: '#ff3040', alpha: 0.17, flicker: 0.06 },
      ...lampRow([[147, 235], [1128, 208]], 100, '#ff5a20', 0.17, 0.85),
      ...lampRow([[212, 452], [1070, 452]], 80, '#ff4a2a', 0.17, 0.5),
      { x: 640, y: 428, radius: 74, color: '#ff3a24', alpha: 0.15, flicker: 0.8 },
    ],
    sheen: [
      { x: 640, halfWidth: 70, color: '#ff2c40', alpha: 0.18 },
      ...sheenRow([212, 1062], 44, '#ff4a30', 0.16),
    ],
    wetness: 0.65,
    back: {
      kind: 'ash', count: 28, colors: ['#8a5a62', '#ff5a4a', '#6a4a54'], vx: -0.5, vy: 0.6, sway: 0.45,
      minSize: 2, maxSize: 3, alpha: 0.6, top: -10, bottom: 440, depth: 0.12,
    },
    front: {
      kind: 'ash', count: 12, colors: ['#b07a80', '#ff6a50'], vx: -1.4, vy: 1.3, sway: 0.8,
      minSize: 3, maxSize: 6, alpha: 0.45, top: -20, bottom: STAGE_HEIGHT + 10, depth: 0.6,
    },
    hazeColor: '#c02038',
    hazeAlpha: 0.075,
  },

  // High-voltage generator hall with twin Tesla coils and emerald pit discharge.
  voltaic_turbine: {
    lamps: [
      ...lampRow([[176, 240], [344, 280], [936, 280], [1104, 240]], 125, '#00f5d4', 0.17, 0.75),
      ...lampRow([[300, 460], [640, 480], [980, 460]], 135, '#39ff14', 0.14, 0.45),
      { x: 640, y: 72, radius: 165, color: '#7dd3fc', alpha: 0.1, flicker: 0.1 },
    ],
    sheen: [
      ...sheenRow([176, 344, 936, 1104], 44, '#00f5d4', 0.17),
      ...sheenRow([490, 640, 790], 54, '#39ff14', 0.14),
    ],
    wetness: 0.9,
    back: {
      kind: 'ember', count: 24, colors: ['#00f5d4', '#39ff14', '#a5f3fc'], vx: 0.14, vy: -0.9, sway: 0.55,
      minSize: 2, maxSize: 3, alpha: 0.75, top: 40, bottom: 420, depth: 0.12,
    },
    front: {
      kind: 'ember', count: 10, colors: ['#00f5d4', '#39ff14', '#d9fff8'], vx: 0.28, vy: -1.6, sway: 0.85,
      minSize: 3, maxSize: 5, alpha: 0.56, top: -10, bottom: STAGE_HEIGHT + 10, depth: 0.6,
    },
    hazeColor: '#00d9b8',
    hazeAlpha: 0.065,
  },

  // Frozen pagoda courtyard beneath aurora ribbons and drifting snow crystals.
  glacier_sanctum: {
    lamps: [
      ...lampRow([[192, 230], [324, 120], [348, 256], [530, 210]], 86, '#7dd3fc', 0.15, 0.25),
      { x: 964, y: 210, radius: 145, color: '#93c5fd', alpha: 0.16, flicker: 0.15 },
      { x: 730, y: 145, radius: 200, color: '#a78bfa', alpha: 0.14, flicker: 0.1 },
      ...lampRow([[215, 456], [496, 456], [940, 456]], 64, '#38bdf8', 0.12, 0.2),
    ],
    sheen: [
      ...sheenRow([200, 496, 730, 960], 58, '#7dd3fc', 0.15),
    ],
    wetness: 0.75,
    back: {
      kind: 'star', count: 28, colors: ['#e0f2fe', '#7dd3fc', '#d8b4fe'], vx: -0.35, vy: 0.55, sway: 0.5,
      minSize: 2, maxSize: 3, alpha: 0.72, top: -20, bottom: 430, depth: 0.1,
    },
    front: {
      kind: 'dust', count: 12, colors: ['#ffffff', '#bae6fd'], vx: -0.8, vy: 1.05, sway: 0.8,
      minSize: 2, maxSize: 4, alpha: 0.48, top: -20, bottom: STAGE_HEIGHT + 10, depth: 0.6,
    },
    hazeColor: '#7dd3fc',
    hazeAlpha: 0.06,
  },

  // Rain-slick lantern alley glowing with warm vermilion paper lanterns and neon signs.
  kyoto_night_market: {
    lamps: [
      ...lampRow(
        [[170, 278], [280, 290], [376, 294], [556, 348], [740, 348], [938, 318], [1046, 304], [1186, 272]],
        66,
        '#ff6a2a',
        0.15,
        0.45,
      ),
      { x: 934, y: 182, radius: 115, color: '#ff4a3a', alpha: 0.14, flicker: 0.2 },
      { x: 294, y: 218, radius: 84, color: '#38bdf8', alpha: 0.11, flicker: 0.35 },
      { x: 776, y: 326, radius: 78, color: '#c084fc', alpha: 0.11, flicker: 0.35 },
    ],
    sheen: [
      ...sheenRow([170, 376, 556, 740, 938, 1180], 40, '#ff7a34', 0.16),
      { x: 294, halfWidth: 36, color: '#38bdf8', alpha: 0.12 },
      { x: 776, halfWidth: 34, color: '#c084fc', alpha: 0.11 },
    ],
    wetness: 1,
    back: {
      kind: 'rain', count: 30, colors: ['#9cc4e8', '#ffb380'], vx: -1.1, vy: 8.8, sway: 0,
      minSize: 7, maxSize: 12, alpha: 0.2, top: -20, bottom: 380, depth: 0.12,
    },
    front: {
      kind: 'rain', count: 14, colors: ['#d4ecff', '#ffbe86'], vx: -4.6, vy: 26, sway: 0,
      minSize: 32, maxSize: 52, alpha: 0.17, top: -60, bottom: STAGE_HEIGHT + 20, depth: 0.7,
    },
    hazeColor: '#ff8a4c',
    hazeAlpha: 0.065,
  },
};

export interface Mote {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic 0..1 hash, so atmosphere never touches the simulation's randomness. */
export function hash01(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Wraps x into [left, right). */
export function wrapX(x: number, left: number, right: number): number {
  const span = right - left;
  if (span <= 0) return left;
  return ((((x - left) % span) + span) % span) + left;
}

/**
 * Opacity multiplier for foreground particles at height y. Full strength near the top and bottom
 * of the frame, thinned out across the band where fighters stand so silhouettes stay clear.
 */
export function foregroundAlpha(y: number): number {
  const bandTop = 200;
  const bandBottom = GROUND_Y - 16;
  const edge = 60;
  const above = clamp01((bandTop - y) / edge);
  const below = clamp01((y - bandBottom) / 30);
  return 0.35 + 0.65 * Math.max(above, below);
}

/** Lightning flash level: a double strobe normally, a single soft swell in calm mode. */
export function lightningStrobe(charge: number, calm: boolean): number {
  if (charge <= 0.02) return 0;
  if (calm) return charge * 0.3;
  const lit = charge > 0.56 || (charge > 0.24 && charge < 0.42);
  return lit ? charge : charge * 0.35;
}

/** Lamp brightness multiplier at a tick (never negative, never above 1). */
export function lampFlicker(tick: number, seed: number, flicker: number): number {
  const slow = 0.5 + 0.5 * Math.sin(tick * 0.045 + seed * 1.7);
  const fast = 0.5 + 0.5 * Math.sin(tick * 0.31 + seed * 5.3) * Math.sin(tick * 0.173 + seed);
  return 1 - 0.18 * slow - 0.32 * clamp01(flicker) * fast;
}

export function seedMotes(motes: readonly Mote[], layer: MoteLayer, left: number, right: number): void {
  for (let i = 0; i < motes.length; i++) {
    const m = motes[i];
    m.x = left + hash01(i * 3.1 + 1) * (right - left);
    m.y = layer.top + hash01(i * 5.7 + 2) * (layer.bottom - layer.top);
    m.size = Math.round(layer.minSize + hash01(i * 7.3 + 3) * (layer.maxSize - layer.minSize));
    m.speed = 0.7 + hash01(i * 11.9 + 4) * 0.6;
    m.phase = hash01(i * 13.7 + 5) * Math.PI * 2;
  }
}

/** Moves a mote one tick and wraps it back into its layer's bounds. */
export function advanceMote(
  m: Mote,
  layer: MoteLayer,
  tick: number,
  left: number,
  right: number,
  speed: number,
): void {
  const sway = layer.sway === 0 ? 0 : Math.sin(tick * 0.04 + m.phase) * layer.sway;
  m.x = wrapX(m.x + (layer.vx * m.speed + sway) * speed, left, right);
  m.y += layer.vy * m.speed * speed;
  const span = layer.bottom - layer.top;
  if (m.y > layer.bottom) {
    m.y -= span;
    m.x = wrapX(m.x + 173, left, right);
  } else if (m.y < layer.top) {
    m.y += span;
    m.x = wrapX(m.x + 191, left, right);
  }
}

function createMotes(count: number): Mote[] {
  return Array.from({ length: count }, () => ({ x: 0, y: 0, size: 1, speed: 1, phase: 0 }));
}

export class StageAtmosphere {
  private readonly back = createMotes(MAX_BACK_MOTES);
  private readonly front = createMotes(MAX_FRONT_MOTES);
  private stageId: StageId | null = null;
  private left = 0;
  private right = 0;

  constructor(
    private readonly glows: GlowSpriteCache,
    private readonly gradients: GradientCache = new GradientCache(32),
  ) {}

  /** Advances ambient particles one tick, reseeding them when the stage or viewport changes. */
  advance(stageId: StageId, tick: number, left: number, right: number, speed: number): void {
    const scene = STAGE_SCENES[stageId];
    if (this.stageId !== stageId || this.left !== left || this.right !== right) {
      this.stageId = stageId;
      this.left = left;
      this.right = right;
      seedMotes(this.back, scene.back, left, right);
      seedMotes(this.front, scene.front, left, right);
    }
    for (let i = 0; i < scene.back.count; i++) {
      advanceMote(this.back[i], scene.back, tick, left, right, speed);
    }
    for (let i = 0; i < scene.front.count; i++) {
      advanceMote(this.front[i], scene.front, tick, left, right, speed);
    }
  }

  /** Everything behind the fighters: subtle depth band, lamp glow, landmarks, floor sheen, far motes. */
  drawBack(ctx: CanvasRenderingContext2D, stageId: StageId, f: AtmosphereFrame): void {
    const scene = STAGE_SCENES[stageId];
    this.drawHorizonSeparation(ctx, stageId, f);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.drawLamps(ctx, scene, f);
    this.drawStageFeature(ctx, stageId, f);
    this.drawSheen(ctx, scene, f);
    ctx.restore();

    ctx.save();
    if (this.stageId === stageId) this.drawMotes(ctx, this.back, scene.back, f, false);
    ctx.restore();
  }

  /** Foreground layer: low haze below the feet, parallax depth accents outside the combat band, near motes. */
  drawFront(ctx: CanvasRenderingContext2D, stageId: StageId, f: AtmosphereFrame): void {
    const scene = STAGE_SCENES[stageId];
    ctx.save();
    const haze = this.glows.soft(scene.hazeColor);
    const shift = (STAGE_WIDTH / 2 - f.camX) * 0.6;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const drift = f.tick * (0.22 + i * 0.07) + i * 410;
      // Wrap beyond the edges so a puff is fully off-screen when it jumps back.
      const x = wrapX(drift + shift, f.left - 300, f.right + 300);
      drawGlow(ctx, haze, x, STAGE_HEIGHT + 8, 290, 44, scene.hazeAlpha);
    }
    ctx.restore();

    this.drawForegroundDepthFrame(ctx, stageId, f);

    ctx.save();
    if (this.stageId === stageId) this.drawMotes(ctx, this.front, scene.front, f, true);
    ctx.restore();
  }

  /**
   * Restrained deep-tinted separation band across the mid-ground horizon (y = 215..428).
   * Pushes busy painted fences/architecture gently behind the fighters without washing out the art.
   */
  private drawHorizonSeparation(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    f: AtmosphereFrame,
  ): void {
    const profile = getStageAtmosphereProfile(stageId);
    const peakAlpha =
      stageId === 'neon_rooftop' || stageId === 'kyoto_night_market'
        ? 0.09
        : stageId === 'glacier_sanctum' || stageId === 'shibuya_skyrail'
          ? 0.075
          : 0.065;
    const grad = this.gradients.get(`horizon:${stageId}:${profile.shadeTint}`, ctx, (c) => {
      const g = c.createLinearGradient(0, 215, 0, 428);
      g.addColorStop(0, tintedRgba(profile.shadeTint, 0));
      g.addColorStop(0.45, tintedRgba(profile.shadeTint, peakAlpha));
      g.addColorStop(0.82, tintedRgba(profile.shadeTint, peakAlpha * 0.85));
      g.addColorStop(1, tintedRgba(profile.shadeTint, 0));
      return g;
    });
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(f.left, 215, f.right - f.left, 213);
    ctx.restore();
  }

  /**
   * Faster-moving foreground parallax accents (depth = 0.42) strictly outside the combat corridor
   * (below GROUND_Y + 20 or tucked into the extreme upper outer corners) for layered stage depth.
   */
  private drawForegroundDepthFrame(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    f: AtmosphereFrame,
  ): void {
    const shift = (STAGE_WIDTH / 2 - f.camX) * 0.42;
    const width = f.right - f.left;
    const span = width + 360;
    const leftEdge = f.left - 180;
    const sway = Math.sin(f.tick * (f.calm ? 0.012 : 0.024));
    const lite = Boolean(f.calm || f.lite);

    ctx.save();
    switch (stageId) {
      case 'neon_rooftop':
      case 'kyoto_night_market': {
        // Out-of-focus wet-ledge neon bokeh discs strictly below the arena floor line
        ctx.globalCompositeOperation = 'lighter';
        const colors =
          stageId === 'neon_rooftop' ? ROOFTOP_BOKEH_COLORS : KYOTO_BOKEH_COLORS;
        const bokehCount = lite ? 3 : 6;
        for (let i = 0; i < bokehCount; i++) {
          const bx = wrapX(leftEdge + hash01(i * 11 + 3) * span + shift, leftEdge, leftEdge + span);
          const by = GROUND_Y + 42 + (i % 3) * 8;
          const pulse = 0.72 + 0.28 * Math.sin(f.tick * 0.04 + i * 1.9);
          drawGlow(ctx, this.glows.soft(colors[i % colors.length]), bx, by, 44 + (i % 2) * 18, 14, 0.11 * pulse);
        }
        // Subtle foreground rain splash glints along the very front stone kerb
        if (!lite) {
          ctx.fillStyle = stageId === 'neon_rooftop' ? '#9be8ff' : '#ffd4a6';
          for (let i = 0; i < 4; i++) {
            const phase = (f.tick + i * 19) % 44;
            if (phase >= 6) continue;
            const seed = Math.floor((f.tick + i * 19) / 44) * 13 + i * 29;
            const sx = Math.round(wrapX(f.left + hash01(seed) * width + shift * 0.6, f.left, f.right));
            const sy = GROUND_Y + 34 + (i % 2) * 10;
            ctx.globalAlpha = (1 - phase / 6) * 0.34;
            ctx.fillRect(sx - 2 - phase, sy - phase, 2, 2);
            ctx.fillRect(sx + 1 + phase, sy - phase, 2, 2);
          }
          // Crisp wet-cobble horizontal neon shimmer streaks along the bottom kerb
          for (let i = 0; i < 4; i++) {
            const rx = Math.round(wrapX(leftEdge + hash01(i * 23 + 5) * span + shift * 0.85, leftEdge, leftEdge + span));
            const ry = GROUND_Y + 38 + (i % 3) * 6;
            const rw = 22 + (i % 2) * 14;
            const sh = 0.5 + 0.5 * Math.sin(f.tick * 0.08 + i * 2.1);
            ctx.fillStyle = colors[i % colors.length];
            ctx.globalAlpha = 0.16 + sh * 0.14;
            ctx.fillRect(rx, ry, rw, 2);
          }
        }
        break;
      }

      case 'shibuya_skyrail': {
        // Passing foreground steel rail posts along the extreme bottom platform rim + warm rim glint
        ctx.fillStyle = '#090b18';
        ctx.globalAlpha = 0.34;
        const postSpacing = 260;
        for (let i = 0; i < 6; i++) {
          const px = Math.round(wrapX(i * postSpacing + shift, leftEdge, leftEdge + span));
          ctx.fillRect(px, GROUND_Y + 40, 12, STAGE_HEIGHT - GROUND_Y + 24);
          ctx.fillRect(px - 6, GROUND_Y + 40, 24, 5);
        }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const gx = wrapX(leftEdge + (i * 0.34 + 0.12) * span + shift, leftEdge, leftEdge + span);
          drawGlow(ctx, this.glows.soft('#ffb347'), gx, GROUND_Y + 52, 92, 16, 0.11);
        }
        // Subtle safety-strip amber chevron glints strictly below the feet
        if (!lite) {
          ctx.fillStyle = '#ffbe55';
          for (let i = 0; i < 5; i++) {
            const cx = Math.round(wrapX(i * 210 + shift * 0.75 + f.tick * 0.8, leftEdge, leftEdge + span));
            const pulse = 0.5 + 0.5 * Math.sin(f.tick * 0.07 - i * 1.1);
            ctx.globalAlpha = 0.14 + pulse * 0.14;
            ctx.fillRect(cx, GROUND_Y + 44, 14, 2);
            ctx.fillRect(cx + 4, GROUND_Y + 47, 10, 2);
          }
        }
        break;
      }

      case 'ironclad_foundry': {
        // Dark steel girder brackets tucked in extreme top corners + gentle swaying overhead chains/hooks
        ctx.fillStyle = '#080506';
        ctx.globalAlpha = 0.36;
        ctx.beginPath();
        ctx.moveTo(f.left, -10);
        ctx.lineTo(f.left + 115 + shift * 0.25, -10);
        ctx.lineTo(f.left, 62);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(f.right, -10);
        ctx.lineTo(f.right - 115 + shift * 0.25, -10);
        ctx.lineTo(f.right, 62);
        ctx.closePath();
        ctx.fill();

        // Gentle swaying overhead chain & hook silhouettes in upper outer corners (strictly outside combat band)
        ctx.strokeStyle = '#0a0607';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.42;
        for (let side = -1; side <= 1; side += 2) {
          const anchorX = side < 0 ? f.left + 44 + shift * 0.2 : f.right - 44 + shift * 0.2;
          const chainLen = side < 0 ? 84 : 74;
          const tipX = anchorX + sway * (side < 0 ? 7 : -6);
          ctx.beginPath();
          ctx.moveTo(Math.round(anchorX), -6);
          ctx.lineTo(Math.round(tipX), chainLen);
          ctx.stroke();
          // Compact industrial link ticks & J-hook silhouette
          const links = lite ? 3 : 5;
          for (let l = 1; l <= links; l++) {
            const t = l / (links + 1);
            const lx = Math.round(anchorX + (tipX - anchorX) * t);
            const ly = Math.round(-6 + (chainLen + 6) * t);
            ctx.fillRect(lx - 3, ly - 1, 6, 3);
          }
          ctx.beginPath();
          ctx.arc(Math.round(tipX), chainLen + 7, 7, -Math.PI * 0.4, Math.PI * 1.15);
          ctx.stroke();
        }

        ctx.globalCompositeOperation = 'lighter';
        const heatCount = lite ? 3 : 5;
        for (let i = 0; i < heatCount; i++) {
          const bx = wrapX(leftEdge + hash01(i * 19 + 7) * span + shift, leftEdge, leftEdge + span);
          const pulse = 0.7 + 0.3 * Math.sin(f.tick * 0.06 + i * 2.3);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? '#ff7a1e' : '#ffc04a'), bx, GROUND_Y + 50, 58, 16, 0.12 * pulse);
        }
        break;
      }

      case 'astral_observatory':
      case 'glacier_sanctum': {
        // Drifting crystal/star glints in extreme upper corners and along the front floor apron
        ctx.globalCompositeOperation = 'lighter';
        const cA = stageId === 'astral_observatory' ? '#9ae8ff' : '#bae6fd';
        const cB = stageId === 'astral_observatory' ? '#c084fc' : '#a78bfa';
        const count = lite ? 3 : 6;
        for (let i = 0; i < count; i++) {
          const bx = wrapX(leftEdge + hash01(i * 13 + 9) * span + shift, leftEdge, leftEdge + span);
          const isTop = i < 2;
          const by = isTop ? 26 + i * 22 : GROUND_Y + 46 + (i % 2) * 8;
          const tw = 0.55 + 0.45 * Math.sin(f.tick * 0.05 + i * 2.1);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? cA : cB), bx, by, isTop ? 30 : 48, isTop ? 14 : 13, 0.12 * tw);
        }
        // Frosted / astral crystalline facet glints tucked along extreme bottom apron
        if (!lite) {
          for (let i = 0; i < 4; i++) {
            const fx = Math.round(wrapX(leftEdge + hash01(i * 29 + 4) * span + shift * 0.8, leftEdge, leftEdge + span));
            const fy = GROUND_Y + 40 + (i % 2) * 10;
            const tw = 0.5 + 0.5 * Math.sin(f.tick * 0.08 + i * 1.8);
            ctx.fillStyle = i % 2 === 0 ? '#ffffff' : cA;
            ctx.globalAlpha = 0.24 * tw;
            ctx.fillRect(fx - 3, fy, 7, 1);
            ctx.fillRect(fx, fy - 3, 1, 7);
          }
        }
        break;
      }

      case 'midnight_bamboo_shrine': {
        // Swaying bamboo leaf silhouettes tucked strictly into the extreme top-left and top-right corners
        ctx.fillStyle = '#04120e';
        ctx.globalAlpha = 0.42;
        for (let side = -1; side <= 1; side += 2) {
          const baseX = side < 0 ? f.left + 8 + shift * 0.25 : f.right - 8 + shift * 0.25;
          for (let k = 0; k < 3; k++) {
            const lx = baseX - side * (k * 26);
            const ly = -4 + k * 14;
            const tipX = lx - side * (56 - k * 10) + sway * (6 + k * 2);
            const tipY = ly + 36 + k * 8;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            ctx.quadraticCurveTo((lx + tipX) * 0.5, ly + 8, tipX, tipY);
            ctx.quadraticCurveTo((lx + tipX) * 0.5, ly + 22, lx, ly + 10);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 4; i++) {
          const gx = wrapX(leftEdge + (i * 0.26 + 0.1) * span + shift, leftEdge, leftEdge + span);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? '#3cf0a0' : '#ff9a4a'), gx, GROUND_Y + 50, 56, 14, 0.09);
        }
        // Subtle drifting shrine firefly glints strictly along bottom apron
        if (!lite) {
          for (let i = 0; i < 3; i++) {
            const fx = Math.round(wrapX(leftEdge + (i * 0.31 + 0.15) * span + shift + Math.sin(f.tick * 0.03 + i * 2) * 18, leftEdge, leftEdge + span));
            const fy = Math.round(GROUND_Y + 42 + Math.cos(f.tick * 0.04 + i * 1.7) * 6);
            const blink = 0.5 + 0.5 * Math.sin(f.tick * 0.09 + i * 2.4);
            ctx.fillStyle = i % 2 === 0 ? '#8affcf' : '#ffd494';
            ctx.globalAlpha = 0.38 * blink;
            ctx.fillRect(fx - 1, fy - 1, 3, 3);
          }
        }
        break;
      }

      case 'bangkok_neon_ring': {
        // Warm stadium spotlight flare bokeh along extreme upper edge and bottom ring apron
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 4; i++) {
          const bx = wrapX(leftEdge + (i * 0.25 + 0.08) * span + shift, leftEdge, leftEdge + span);
          const by = i < 2 ? 26 + i * 16 : GROUND_Y + 48 + (i % 2) * 8;
          const pulse = 0.72 + 0.28 * Math.sin(f.tick * 0.045 + i * 1.7);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? '#ffe0a0' : '#ff4d6d'), bx, by, 54, 15, 0.11 * pulse);
        }
        // Crisp ring-apron marquee bulb chasers strictly along the bottom edge
        if (!lite) {
          for (let i = 0; i < 6; i++) {
            const mx = Math.round(wrapX(i * 190 + shift * 0.8, leftEdge, leftEdge + span));
            const wave = 0.5 + 0.5 * Math.sin(f.tick * 0.09 - i * 1.05);
            ctx.fillStyle = i % 2 === 0 ? '#ffe0a0' : '#ff5272';
            ctx.globalAlpha = 0.18 + wave * 0.22;
            ctx.fillRect(mx - 4, GROUND_Y + 44, 8, 2);
          }
        }
        break;
      }

      case 'crimson_citadel': {
        // Dark citadel pennant wisps at the extreme upper corners + deep crimson ember bokeh along bottom rim
        ctx.fillStyle = '#120307';
        ctx.globalAlpha = 0.4;
        for (let side = -1; side <= 1; side += 2) {
          const bx = side < 0 ? f.left + 16 + shift * 0.25 : f.right - 16 + shift * 0.25;
          const tailX = bx - side * 54 + sway * 9;
          ctx.beginPath();
          ctx.moveTo(bx, -8);
          ctx.lineTo(bx - side * 34, -8);
          ctx.lineTo(tailX, 58);
          ctx.lineTo(bx - side * 12, 44);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 4; i++) {
          const gx = wrapX(leftEdge + (i * 0.27 + 0.1) * span + shift, leftEdge, leftEdge + span);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? '#ff2a4d' : '#ff6a34'), gx, GROUND_Y + 50, 62, 15, 0.11);
        }
        // Pulsing floor rune embers along extreme bottom rim
        if (!lite) {
          for (let i = 0; i < 4; i++) {
            const rx = Math.round(wrapX(leftEdge + (i * 0.25 + 0.14) * span + shift * 0.85, leftEdge, leftEdge + span));
            const pulse = 0.5 + 0.5 * Math.sin(f.tick * 0.065 + i * 1.9);
            ctx.fillStyle = i % 2 === 0 ? '#ff4d6a' : '#ff9a52';
            ctx.globalAlpha = 0.2 * pulse;
            ctx.fillRect(rx - 6, GROUND_Y + 46, 12, 2);
          }
        }
        break;
      }

      case 'voltaic_turbine': {
        // Cyan-emerald generator floor-grate plasma vents pulsing subtly along the front apron
        ctx.globalCompositeOperation = 'lighter';
        const ventCount = lite ? 3 : 5;
        for (let i = 0; i < ventCount; i++) {
          const gx = wrapX(leftEdge + (i * 0.21 + 0.06) * span + shift, leftEdge, leftEdge + span);
          const pulse = 0.7 + 0.3 * Math.sin(f.tick * 0.06 + i * 1.6);
          const color = i % 2 === 0 ? '#00f5d4' : '#39ff14';
          drawGlow(ctx, this.glows.soft(color), gx, GROUND_Y + 48, 56, 14, 0.11 * pulse);
          // Crisp plasma floor-grate vent slats strictly below GROUND_Y + 34
          ctx.fillStyle = color;
          ctx.globalAlpha = (0.14 + pulse * 0.14) * (lite ? 0.7 : 1);
          const vx = Math.round(gx - 18);
          ctx.fillRect(vx, GROUND_Y + 38, 36, 2);
          if (!lite) {
            ctx.fillRect(vx + 4, GROUND_Y + 43, 28, 2);
            ctx.fillRect(vx + 8, GROUND_Y + 48, 20, 2);
          }
        }
        break;
      }
    }
    ctx.restore();
  }

  private drawLamps(ctx: CanvasRenderingContext2D, scene: StageScene, f: AtmosphereFrame): void {
    const { x, y, scale } = f.art;
    for (let i = 0; i < scene.lamps.length; i++) {
      const lamp = scene.lamps[i];
      const lx = x + lamp.x * scale;
      const ly = y + lamp.y * scale;
      const r = lamp.radius * scale;
      const level = lamp.alpha * lampFlicker(f.tick, i + 1, f.calm ? 0 : lamp.flicker);
      drawGlow(ctx, this.glows.soft(lamp.color), lx, ly, r, r, level + f.reactive * 0.12);
      // Every other lamp also catches the color of the hit that shook the arena.
      if (f.reactive > 0.02 && i % 2 === 0) {
        const surge = f.calm ? 0.12 : 0.26;
        drawGlow(ctx, this.glows.soft(f.reactiveColor), lx, ly, r * 1.25, r * 1.25, f.reactive * surge);
      }
    }
  }

  private drawSheen(ctx: CanvasRenderingContext2D, scene: StageScene, f: AtmosphereFrame): void {
    const { x, y, scale } = f.art;
    const boost = f.reactive * 0.05 + f.lightning * 0.14;
    for (let i = 0; i < scene.sheen.length; i++) {
      const s = scene.sheen[i];
      const wobble = Math.sin(f.tick * 0.035 + i * 1.9);
      const sx = x + s.x * scale + wobble * 2;
      const sy = y + 585 * scale;
      const rx = s.halfWidth * scale * (1 + wobble * 0.08);
      const alpha = s.alpha * (0.85 + wobble * 0.15) + boost * scene.wetness;
      drawGlow(ctx, this.glows.soft(s.color), sx, sy, rx, 100 * scale, alpha);
      // Tight specular core streak on wet/polished stages for richer tile depth
      if (scene.wetness >= 0.55) {
        drawGlow(ctx, this.glows.soft(s.color), sx, y + 566 * scale, rx * 0.36, 56 * scale, alpha * 0.42);
      }
    }

    // Pixel glints winking across the wet tiles.
    const width = f.right - f.left;
    for (let i = 0; i < GLINT_COUNT; i++) {
      const phase = f.tick * 0.018 + hash01(i + 60) * 10;
      const cell = Math.floor(phase);
      const a = Math.sin((phase - cell) * Math.PI) * 0.34 * scene.wetness;
      if (a <= 0.02) continue;
      const near = hash01(i * 17 + cell * 3.7);
      const gx = f.left + hash01(i * 31 + cell * 17) * width;
      const gy = y + (505 + near * 165) * scale;
      ctx.globalAlpha = a;
      ctx.fillStyle = scene.sheen[i % scene.sheen.length].color;
      ctx.fillRect(Math.round(gx), Math.round(gy), Math.round(5 + near * 10), 2);
    }
  }

  private drawStageFeature(ctx: CanvasRenderingContext2D, stageId: StageId, f: AtmosphereFrame): void {
    const { x, y, scale } = f.art;
    const pulse = 0.5 + 0.5 * Math.sin(f.tick * 0.045);
    const sway = Math.sin(f.tick * 0.018);
    const cx = x + 640 * scale;
    const lite = Boolean(f.calm || f.lite);

    switch (stageId) {
      case 'neon_rooftop': {
        // City light trapped in the rain haze over the skyline.
        drawGlow(ctx, this.glows.soft('#5a5cff'), cx, y + 330 * scale, 780 * scale, 110 * scale, 0.07 + pulse * 0.02);
        // Distant gliding neon-lit skyline drone/blimp beacon cruising high above the combat corridor
        const blimpU = (f.tick * (f.calm ? 0.0005 : 0.0014) + 0.18) % 1;
        const blimpX = x + (80 + blimpU * 1120) * scale;
        const blimpY = y + (78 + Math.sin(f.tick * 0.022) * 5) * scale;
        drawGlow(ctx, this.glows.soft('#00e5ff'), blimpX, blimpY, 34 * scale, 12 * scale, 0.11 + pulse * 0.04);
        ctx.fillStyle = '#0e1a36';
        ctx.globalAlpha = 0.42;
        ctx.fillRect(Math.round(blimpX - 15 * scale), Math.round(blimpY - 3 * scale), Math.max(8, Math.round(30 * scale)), Math.max(3, Math.round(6 * scale)));
        const beaconOn = f.calm ? 0.6 : 0.35 + 0.65 * Math.max(0, Math.sin(f.tick * 0.14));
        ctx.fillStyle = '#ff3b6b';
        ctx.globalAlpha = 0.28 + beaconOn * 0.45;
        ctx.fillRect(Math.round(blimpX + 12 * scale), Math.round(blimpY - 1 * scale), 3, 2);
        ctx.fillStyle = '#7ef6ff';
        ctx.globalAlpha = 0.24 + pulse * 0.22;
        ctx.fillRect(Math.round(blimpX - 10 * scale), Math.round(blimpY), Math.max(4, Math.round(16 * scale)), 1);

        // Two distant rain-skyline searchlight cones sweeping slowly through the night clouds
        const sweepA = Math.sin(f.tick * (f.calm ? 0.005 : 0.011)) * 120 * scale;
        const sweepB = Math.cos(f.tick * (f.calm ? 0.004 : 0.009) + 1.2) * 110 * scale;
        fillShaft(ctx, x + 280 * scale + sweepA, -10, 48 * scale, x + 240 * scale, y + 360 * scale, 14 * scale, '#7adfff', 0.045 + pulse * 0.01);
        fillShaft(ctx, x + 980 * scale + sweepB, -10, 48 * scale, x + 1020 * scale, y + 360 * scale, 14 * scale, '#f08cff', 0.042 + pulse * 0.01);
        // Subtle slow holographic scan-bar drift over the painted left/right neon billboards
        const scanRate = f.calm ? 0.004 : 0.011;
        for (let i = 0; i < NEON_BILLBOARDS.length; i++) {
          const [bx, by, bw, bh, color] = NEON_BILLBOARDS[i];
          const u = (f.tick * scanRate + i * 0.27) % 1;
          const sy = y + (by + u * bh) * scale;
          const sx = x + bx * scale;
          const sw = bw * scale;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.09 + pulse * 0.03;
          ctx.fillRect(Math.round(sx), Math.round(sy - 5 * scale), Math.round(sw), Math.max(2, Math.round(8 * scale)));
          ctx.globalAlpha = 0.18;
          ctx.fillRect(Math.round(sx), Math.round(sy), Math.round(sw), Math.max(1, Math.round(2 * scale)));
        }
        // Sharper wet-tile horizontal neon reflection ripples along the rain-slick rooftop tiles
        const rippleCount = lite ? 3 : 6;
        for (let i = 0; i < rippleCount; i++) {
          const rx = x + (140 + i * 196 + Math.sin(f.tick * 0.045 + i * 1.7) * 14) * scale;
          const ry = y + (522 + (i % 3) * 32) * scale;
          const rw = (36 + (i % 2) * 20) * scale;
          const shimmer = 0.5 + 0.5 * Math.sin(f.tick * 0.09 + i * 2.3);
          ctx.fillStyle = ROOFTOP_RIPPLE_COLORS[i % ROOFTOP_RIPPLE_COLORS.length];
          ctx.globalAlpha = 0.1 + shimmer * 0.1 + f.lightning * 0.08;
          ctx.fillRect(Math.round(rx - rw * 0.5), Math.round(ry), Math.round(rw), 2);
        }
        break;
      }

      case 'shibuya_skyrail': {
        // Warm sunset haze riding the horizon plus shimmering solar horizon streaks
        drawGlow(ctx, this.glows.soft('#ff7a3a'), cx + sway * 30, y + 400 * scale, 820 * scale, 80 * scale, 0.09 + pulse * 0.03);
        const sunX = x + 558 * scale;
        const sunY = y + 350 * scale;
        for (let i = 0; i < 3; i++) {
          const shift = Math.sin(f.tick * 0.03 + i * 2.1) * 14 * scale;
          const w = (86 + i * 44) * scale;
          ctx.fillStyle = i === 0 ? '#fff0b8' : '#ffb862';
          ctx.globalAlpha = 0.08 + pulse * 0.03;
          ctx.fillRect(Math.round(sunX - w * 0.5 + shift), Math.round(sunY + (i - 1) * 7 * scale), Math.round(w), Math.max(1, Math.round(2 * scale)));
        }
        // Overhead catenary power-line spark pulse gliding along the gantry cables
        const wireU = (f.tick * (f.calm ? 0.004 : 0.014)) % 1;
        const wireX = x + (120 + wireU * 1040) * scale;
        const wireY = y + (176 + Math.sin(wireU * Math.PI * 3) * 4) * scale;
        drawGlow(ctx, this.glows.soft('#7ae8ff'), wireX, wireY, 24 * scale, 10 * scale, f.calm ? 0.1 : 0.22);
        ctx.fillStyle = '#e8ffff';
        ctx.globalAlpha = f.calm ? 0.18 : 0.42;
        ctx.fillRect(Math.round(wireX - 6 * scale), Math.round(wireY - 1), Math.round(12 * scale), 2);
        // Secondary upper catenary cable glint streaking smoothly across the top skyrail span
        if (!lite) {
          const glintU = (1 - ((f.tick * 0.018 + 0.42) % 1));
          const gx = x + (90 + glintU * 1100) * scale;
          const gy = y + (128 + Math.sin(glintU * Math.PI * 2) * 3) * scale;
          ctx.fillStyle = '#ffe6a8';
          ctx.globalAlpha = 0.28 + pulse * 0.14;
          ctx.fillRect(Math.round(gx - 12 * scale), Math.round(gy), Math.round(24 * scale), 2);
        }
        // Synchronized platform edge safety beacon LED wave + crisp safety-strip chevron pulse
        for (let i = 0; i < 8; i++) {
          const bx = x + (152 + i * 140) * scale;
          const by = y + 490 * scale;
          const wave = 0.5 + 0.5 * Math.sin(f.tick * 0.06 - i * 0.75);
          drawGlow(ctx, this.glows.soft('#ff4a3a'), bx, by, 16 * scale, 10 * scale, 0.08 + wave * 0.1);
          if (!lite) {
            ctx.fillStyle = '#ffd166';
            ctx.globalAlpha = 0.12 + wave * 0.16;
            ctx.fillRect(Math.round(bx - 10 * scale), Math.round(by + 16 * scale), Math.max(6, Math.round(18 * scale)), 2);
          }
        }
        break;
      }

      case 'ironclad_foundry': {
        // Under-glow of the molten pool, heat shafts, and live cascading lava-pour ribbons
        const surge = f.calm ? pulse : lampFlicker(f.tick, 9, 1);
        drawGlow(ctx, this.glows.soft('#ff6a1c'), cx, y + 474 * scale, 760 * scale, 74 * scale, 0.16 + surge * 0.09 + f.reactive * 0.08);
        const flowSpeed = f.calm ? 0.006 : 0.018;
        for (let i = 0; i < FOUNDRY_POURS.length; i++) {
          const [artX, topArtY, botArtY, pourW] = FOUNDRY_POURS[i];
          const px = x + artX * scale;
          const drift = Math.sin(f.tick * 0.03 + i * 2.1) * 8;
          fillShaft(ctx, px + drift, y + 180 * scale, 54, px, GROUND_Y - 14, 34, '#ff9838', 0.04 + pulse * 0.022 + f.reactive * 0.04);
          // Cascading incandescent molten flow highlights sliding down each waterfall
          const spanY = botArtY - topArtY;
          for (let band = 0; band < 3; band++) {
            const u = (f.tick * flowSpeed + i * 0.31 + band * 0.333) % 1;
            const by = y + (topArtY + u * spanY) * scale;
            const bandAlpha = Math.sin(u * Math.PI) * (0.2 + surge * 0.08);
            ctx.fillStyle = band === 0 ? '#fff0a8' : '#ffb444';
            ctx.globalAlpha = bandAlpha;
            ctx.fillRect(
              Math.round(px - pourW * 0.35 * scale),
              Math.round(by),
              Math.max(4, Math.round(pourW * 0.7 * scale)),
              Math.max(4, Math.round(18 * scale)),
            );
          }
          // Pulsing splash crest glow where the pour strikes the slag basin
          const splashPulse = 0.5 + 0.5 * Math.sin(f.tick * 0.1 + i * 2.2);
          drawGlow(ctx, this.glows.soft('#ffd066'), px, y + botArtY * scale, 42 * scale, 18 * scale, 0.14 + splashPulse * 0.08 + f.reactive * 0.05);
        }
        // Rising forge heat-wave sparks curling upward along the back furnace lip
        const lipSparks = lite ? 3 : 6;
        for (let i = 0; i < lipSparks; i++) {
          const u = (f.tick * (f.calm ? 0.005 : 0.015) + i * 0.17) % 1;
          const sx = x + (170 + i * 184 + Math.sin(u * 6 + i * 1.9) * 18) * scale;
          const sy = y + (468 - u * 54) * scale;
          ctx.fillStyle = i % 2 === 0 ? '#ffe08a' : '#ff7b29';
          ctx.globalAlpha = Math.sin(u * Math.PI) * 0.44;
          ctx.fillRect(Math.round(sx), Math.round(sy), 3, 2);
        }
        break;
      }

      case 'astral_observatory': {
        // Nebula clouds drifting at different depths behind the orrery.
        const span = f.right - f.left + 700;
        for (let i = 0; i < 3; i++) {
          const nx = f.left - 350 + ((hash01(i + 3) * span + f.tick * (0.1 + i * 0.05)) % span);
          const color = i === 1 ? '#3f7dff' : '#9a4dff';
          drawGlow(ctx, this.glows.soft(color), nx, y + (120 + i * 95) * scale, 330, 84, 0.1 + 0.03 * Math.sin(f.tick * 0.02 + i * 2));
        }
        // Rotating concentric astrolabe rings, subtle rotating rune ticks, and orbiting starlight nodes
        const ox = x + 641 * scale;
        const oy = y + 177 * scale;
        const spin = f.tick * (f.calm ? 0.0025 : 0.0065);
        ctx.lineWidth = 1.4;
        const tickCount = lite ? 4 : 8;
        for (let ring = 0; ring < 2; ring++) {
          const rx = (ring === 0 ? 196 : 292) * scale;
          const ry = (ring === 0 ? 58 : 88) * scale;
          const dir = ring === 0 ? 1 : -1;
          const startAng = spin * dir + ring * 1.4;
          ctx.strokeStyle = ring === 0 ? '#7dd3fc' : '#ffd891';
          ctx.globalAlpha = 0.14 + pulse * 0.05 + f.reactive * 0.06;
          ctx.beginPath();
          ctx.ellipse(ox, oy, rx, ry, 0, startAng, startAng + Math.PI * 0.72);
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(ox, oy, rx, ry, 0, startAng + Math.PI, startAng + Math.PI * 1.72);
          ctx.stroke();
          // Subtle rotating rune ticks riding each astrolabe ellipse
          ctx.fillStyle = ring === 0 ? '#bae6fd' : '#ffe8a8';
          ctx.globalAlpha = 0.16 + pulse * 0.08;
          for (let t = 0; t < tickCount; t++) {
            const ang = startAng + (t * Math.PI * 2) / tickCount;
            const tx = Math.round(ox + Math.cos(ang) * rx);
            const ty = Math.round(oy + Math.sin(ang) * ry);
            ctx.fillRect(tx - 1, ty - 1, 3, 2);
          }
          // Orbiting celestial node bead
          const nx = ox + Math.cos(startAng) * rx;
          const ny = oy + Math.sin(startAng) * ry;
          drawGlow(ctx, this.glows.soft(ring === 0 ? '#a8ecff' : '#ffe6a8'), nx, ny, 14 * scale, 14 * scale, 0.24 + pulse * 0.08);
        }
        // Slow-orbiting crystalline prism motes flanking the outer left & right crystal pillars
        const prismCount = lite ? 2 : 3;
        for (let p = 0; p < ASTRAL_PILLARS.length; p++) {
          const px = x + ASTRAL_PILLARS[p][0] * scale;
          const py = y + ASTRAL_PILLARS[p][1] * scale;
          for (let m = 0; m < prismCount; m++) {
            const ang = f.tick * (f.calm ? 0.008 : 0.02) * (p === 0 ? 1 : -1) + m * ((Math.PI * 2) / prismCount);
            const mx = px + Math.cos(ang) * 44 * scale;
            const my = py + Math.sin(ang) * 26 * scale - m * 14 * scale;
            const tw = 0.55 + 0.45 * Math.sin(f.tick * 0.06 + m * 2.1 + p);
            drawGlow(ctx, this.glows.soft(m % 2 === 0 ? '#7dd3fc' : '#c084fc'), mx, my, 12 * scale, 12 * scale, 0.14 * tw);
            ctx.fillStyle = '#e8f8ff';
            ctx.globalAlpha = 0.34 * tw;
            ctx.fillRect(Math.round(mx - 1), Math.round(my - 1), 3, 3);
          }
        }
        for (let i = -1; i <= 1; i++) {
          fillShaft(ctx, cx + i * 110 + sway * 16, -10, 24, cx + i * 210 + sway * 26, GROUND_Y, 64, '#7dd3fc', 0.036 + pulse * 0.02 + f.reactive * 0.03);
        }
        if (!f.calm) this.drawShootingStar(ctx, f);
        break;
      }

      case 'midnight_bamboo_shrine': {
        // Angled soft moonlight shafts piercing the canopy through the central torii gap
        for (let i = -1; i <= 1; i++) {
          const topX = cx + i * 96 - 48 * scale + sway * 14;
          const botX = cx + i * 126 + 34 * scale + sway * 18;
          fillShaft(ctx, topX, -10, 24 * scale, botX, GROUND_Y, 66 * scale, '#9ee8df', 0.03 + pulse * 0.015 + f.reactive * 0.025);
        }
        // Ground mist rolling out through the torii gate.
        const mist = this.glows.soft('#8fdcc8');
        for (let i = 0; i < 6; i++) {
          const dir = i % 2 === 0 ? 1 : -1;
          const mx = wrapX(i * 290 + dir * f.tick * (0.18 + i * 0.03), f.left - 280, f.right + 280);
          drawGlow(ctx, mist, mx, y + (446 + (i % 3) * 16) * scale, 270, 36, 0.085);
        }
        // Drifting outer stone-lantern breathing glow halos + subtle spirit wisps
        for (let i = 0; i < SHRINE_LANTERN_HALOS.length; i++) {
          const [lx, ly, color] = SHRINE_LANTERN_HALOS[i];
          const bob = Math.sin(f.tick * 0.035 + i * 1.9) * 3 * scale;
          const haloPulse = 0.65 + 0.35 * Math.sin(f.tick * 0.055 + i * 2.1);
          drawGlow(ctx, this.glows.soft(color), x + lx * scale, y + ly * scale + bob, 36 * scale, 28 * scale, 0.09 * haloPulse);
        }
        // Subtle drifting shrine spirit wisps near the stone lanterns
        for (let i = 0; i < 4; i++) {
          const base = i < 2 ? 220 + i * 150 : 900 + (i - 2) * 160;
          const wx = x + base * scale + Math.sin(f.tick * 0.024 + i * 2.3) * 26 * scale;
          const wy = y + (342 + Math.cos(f.tick * 0.031 + i * 1.7) * 18) * scale;
          const wa = 0.14 + 0.1 * Math.sin(f.tick * 0.07 + i * 3.1);
          drawGlow(ctx, this.glows.soft(i % 2 === 0 ? '#5cf2b8' : '#ffb86c'), wx, wy, 14 * scale, 14 * scale, wa);
        }
        break;
      }

      case 'bangkok_neon_ring': {
        // Floodlight cones sweeping the canvas, with haze hanging in the beams.
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? 1 : -1;
          const fx = x + (i === 0 ? 240 : 1040) * scale;
          const target = STAGE_WIDTH / 2 + side * (30 + sway * 90);
          fillShaft(ctx, fx, y + 48 * scale, 16, target, GROUND_Y + 6, 150, '#ffd573', 0.05 + pulse * 0.014 + f.reactive * 0.04);
          fillShaft(ctx, fx, y + 48 * scale, 8, target, GROUND_Y + 6, 74, '#fff0c4', 0.035 + f.reactive * 0.03);
          drawGlow(ctx, this.glows.soft('#ffe0a0'), target, GROUND_Y + 6, 170, 26, 0.1);
        }
        // Gentle full-moon atmospheric halo over center ring
        drawGlow(ctx, this.glows.soft('#fff2cc'), x + 672 * scale, y + 86 * scale, 92 * scale, 92 * scale, 0.075 + pulse * 0.025);
        // Drifting warm halos on the outer overhead ring string lanterns
        for (let i = 0; i < BANGKOK_OUTER_LANTERNS.length; i++) {
          const [lx, ly] = BANGKOK_OUTER_LANTERNS[i];
          const swingX = Math.sin(f.tick * 0.03 + i * 1.4) * 3 * scale;
          const lp = 0.65 + 0.35 * Math.sin(f.tick * 0.06 + i * 2.1);
          drawGlow(ctx, this.glows.soft('#ff5a42'), x + lx * scale + swingX, y + ly * scale, 32 * scale, 32 * scale, 0.09 * lp);
        }
        // Animated neon scan pulses rippling down the left & right dragon/fighter billboards
        const scanSpeed = f.calm ? 0.005 : 0.013;
        for (let i = 0; i < BANGKOK_SIGNS.length; i++) {
          const [sx, sy, sw, sh, color] = BANGKOK_SIGNS[i];
          const u = (f.tick * scanSpeed + i * 0.45) % 1;
          const py = y + (sy + u * sh) * scale;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.11 + pulse * 0.04;
          ctx.fillRect(Math.round(x + sx * scale), Math.round(py - 4 * scale), Math.round(sw * scale), Math.max(2, Math.round(7 * scale)));
          ctx.globalAlpha = 0.2;
          ctx.fillRect(Math.round(x + sx * scale), Math.round(py), Math.round(sw * scale), Math.max(1, Math.round(2 * scale)));
        }
        const haze = this.glows.soft('#ffbe78');
        for (let i = 0; i < 3; i++) {
          const hx = wrapX(i * 520 + f.tick * (0.16 + i * 0.05), f.left - 320, f.right + 320);
          drawGlow(ctx, haze, hx, y + (170 + i * 70) * scale, 310, 46, 0.06);
        }
        if (!f.calm) this.drawCrowdFlashes(ctx, f);
        break;
      }

      case 'crimson_citadel': {
        // Moonbeam falling onto center stage + breathing blood-moon corona halo
        fillShaft(ctx, cx, y + 128 * scale, 46, cx + sway * 14, GROUND_Y, 168, '#ff2a4d', 0.045 + pulse * 0.022 + f.reactive * 0.04);
        const moonX = x + 640 * scale;
        const moonY = y + 128 * scale;
        ctx.strokeStyle = '#ff4d6a';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.09 + pulse * 0.05 + f.reactive * 0.06;
        ctx.beginPath();
        ctx.arc(moonX, moonY, (112 + pulse * 10) * scale, 0, Math.PI * 2);
        ctx.stroke();
        // Distant outer citadel spire crimson pulses
        for (let s = 0; s < CITADEL_SPIRES.length; s++) {
          const spx = x + CITADEL_SPIRES[s][0] * scale;
          const spy = y + CITADEL_SPIRES[s][1] * scale;
          const spPulse = 0.5 + 0.5 * Math.sin(f.tick * 0.055 + s * 1.7);
          drawGlow(ctx, this.glows.soft('#ff3555'), spx, spy, 28 * scale, 22 * scale, 0.08 + spPulse * 0.07);
        }
        // Erupting twin volcanic peak magma pulses & rising plume sparks
        for (let p = 0; p < CITADEL_PEAKS.length; p++) {
          const px = x + CITADEL_PEAKS[p][0] * scale;
          const py = y + CITADEL_PEAKS[p][1] * scale;
          const ventPulse = 0.5 + 0.5 * Math.sin(f.tick * 0.08 + p * 2.4);
          drawGlow(ctx, this.glows.soft('#ff6a28'), px, py - 12 * scale, 56 * scale, 36 * scale, 0.1 + ventPulse * 0.07);
          for (let e = 0; e < 3; e++) {
            const u = (f.tick * (f.calm ? 0.005 : 0.016) + p * 0.4 + e * 0.333) % 1;
            const ex = px + Math.sin(u * 5 + e * 2.1 + p) * 14 * scale;
            const ey = py - u * 64 * scale;
            ctx.fillStyle = e === 0 ? '#ffd080' : '#ff5a30';
            ctx.globalAlpha = Math.sin(u * Math.PI) * 0.48;
            ctx.fillRect(Math.round(ex), Math.round(ey), 3, 3);
          }
        }
        // Flickering crimson altar flames inside the central fortress doorway
        const altarX = x + 640 * scale;
        const altarY = y + 432 * scale;
        for (let fl = -1; fl <= 1; fl++) {
          const fh = (20 + 10 * Math.sin(f.tick * (f.calm ? 0.05 : 0.18) + fl * 2.1)) * scale;
          const fx = altarX + fl * 9 * scale + Math.sin(f.tick * 0.14 + fl) * 2 * scale;
          ctx.fillStyle = fl === 0 ? '#ff9a62' : '#ff3248';
          ctx.globalAlpha = 0.22 + pulse * 0.08;
          ctx.beginPath();
          ctx.moveTo(fx - 6 * scale, altarY);
          ctx.lineTo(fx, altarY - fh);
          ctx.lineTo(fx + 6 * scale, altarY);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }

      case 'voltaic_turbine': {
        // Rising green-cyan generator under-glow along pit and alternating Tesla coil arc pulses.
        const surge = f.calm ? pulse : lampFlicker(f.tick, 13, 0.85);
        drawGlow(ctx, this.glows.soft('#39ff14'), cx, y + 478 * scale, 720 * scale, 66 * scale, 0.13 + surge * 0.07 + f.reactive * 0.07);
        drawGlow(ctx, this.glows.soft('#00f5d4'), cx, y + 462 * scale, 540 * scale, 54 * scale, 0.08 + pulse * 0.04 + f.lightning * 0.08);
        const leftPulse = 0.5 + 0.5 * Math.sin(f.tick * 0.09);
        const rightPulse = 0.5 + 0.5 * Math.sin(f.tick * 0.09 + Math.PI);
        const leftAlpha = (f.calm ? 0.06 : 0.07 + leftPulse * 0.08) + f.reactive * 0.06;
        const rightAlpha = (f.calm ? 0.06 : 0.07 + rightPulse * 0.08) + f.reactive * 0.06;
        drawGlow(ctx, this.glows.soft('#00f5d4'), x + 260 * scale, y + 258 * scale, 165 * scale, 92 * scale, leftAlpha);
        drawGlow(ctx, this.glows.soft('#00f5d4'), x + 1020 * scale, y + 258 * scale, 165 * scale, 92 * scale, rightAlpha);
        // Crisp coil capacitor charge rings pulsing around the twin outer Tesla coil heads
        const ringU = (f.tick * (f.calm ? 0.008 : 0.022)) % 1;
        const ringEnv = Math.sin(ringU * Math.PI);
        ctx.strokeStyle = '#6bffec';
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = ringEnv * (f.calm ? 0.16 : 0.34) + f.reactive * 0.08;
        const coilRx = (18 + ringU * 26) * scale;
        const coilRy = (8 + ringU * 11) * scale;
        ctx.beginPath();
        ctx.ellipse(x + 176 * scale, y + 198 * scale, coilRx, coilRy, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(x + 1104 * scale, y + 198 * scale, coilRx, coilRy, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Deterministic jagged cyan-emerald arc filaments bridging twin Tesla coils (softened in calm mode)
        const arcStep = Math.floor(f.tick / (f.calm ? 24 : 5));
        this.drawTeslaArc(ctx, x + 176 * scale, y + 198 * scale, x + 344 * scale, y + 248 * scale, arcStep + 1, f.calm ? 0.12 : 0.24 + leftPulse * 0.16);
        this.drawTeslaArc(ctx, x + 1104 * scale, y + 198 * scale, x + 936 * scale, y + 248 * scale, arcStep + 19, f.calm ? 0.12 : 0.24 + rightPulse * 0.16);
        break;
      }

      case 'glacier_sanctum': {
        // Smooth two-band undulating aurora curtains across the cavern sky opening
        for (let band = 0; band < 2; band++) {
          const bandBaseY = y + (78 + band * 34) * scale;
          const segCount = 12;
          const startX = x + (565 + band * 18) * scale;
          const segW = (330 / segCount) * scale;
          for (let s = 0; s < segCount; s++) {
            const u = s / (segCount - 1);
            const env = Math.sin(u * Math.PI);
            const wave = Math.sin(f.tick * (f.calm ? 0.012 : 0.028) + s * 0.62 + band * 2.1);
            const sy = bandBaseY + wave * 14 * scale;
            const sh = (46 + 18 * Math.cos(f.tick * 0.02 + s * 0.5 + band)) * scale;
            ctx.fillStyle = band === 0 ? GLACIER_CURTAIN_COLORS[0] : s % 3 === 0 ? '#a78bfa' : GLACIER_CURTAIN_COLORS[1];
            ctx.globalAlpha = env * (0.055 + 0.025 * (0.5 + 0.5 * wave));
            ctx.fillRect(Math.round(startX + s * segW), Math.round(sy), Math.ceil(segW + 1), Math.round(sh));
          }
        }
        // Soft aurora blooms + pale ice-blue light shafts
        for (let i = 0; i < 3; i++) {
          const drift = Math.sin(f.tick * 0.014 + i * 2.1) * 44;
          const lift = Math.cos(f.tick * 0.019 + i * 1.5) * 14;
          const ax = x + (420 + i * 240) * scale + drift;
          const ay = y + (96 + i * 28) * scale + lift;
          drawGlow(
            ctx,
            this.glows.soft(GLACIER_AURORA_COLORS[i]),
            ax,
            ay,
            300 * scale,
            56 * scale,
            0.09 + 0.03 * Math.sin(f.tick * 0.025 + i * 1.8) + f.reactive * 0.03,
          );
        }
        // Subtle aurora shimmer glints sparkling along the upper cavern ice arches
        const glintCount = lite ? 3 : 6;
        for (let i = 0; i < glintCount; i++) {
          const gx = Math.round(x + (180 + i * 184 + hash01(i * 17 + 3) * 42) * scale);
          const gy = Math.round(y + (62 + (i % 3) * 20) * scale);
          const tw = Math.max(0, Math.sin(f.tick * 0.07 + i * 2.1));
          if (tw < 0.2) continue;
          ctx.fillStyle = i % 2 === 0 ? '#e0f7ff' : '#a7f3d0';
          ctx.globalAlpha = tw * 0.36;
          ctx.fillRect(gx - 3, gy, 7, 1);
          ctx.fillRect(gx, gy - 3, 1, 7);
        }
        for (let i = -1; i <= 1; i++) {
          fillShaft(
            ctx,
            cx + i * 125 + sway * 18,
            -10,
            26,
            cx + i * 185 + sway * 24,
            GROUND_Y,
            72,
            '#bae6fd',
            0.032 + pulse * 0.016 + f.reactive * 0.03,
          );
        }
        // Subtle crystalline shimmer glints along the frozen right waterfall
        for (let i = 0; i < 4; i++) {
          const u = (f.tick * 0.008 + i * 0.25) % 1;
          const gx = x + (936 + hash01(i * 7 + 2) * 46) * scale;
          const gy = y + (304 + u * 120) * scale;
          ctx.fillStyle = '#e0f7ff';
          ctx.globalAlpha = Math.sin(u * Math.PI) * 0.34;
          ctx.fillRect(Math.round(gx), Math.round(gy), 3, 2);
        }
        break;
      }

      case 'kyoto_night_market': {
        // Warm lantern-street atmospheric bloom and low rain mist drifting along the alley.
        drawGlow(ctx, this.glows.soft('#ff7a34'), cx, y + 324 * scale, 760 * scale, 118 * scale, 0.08 + pulse * 0.025 + f.reactive * 0.05);
        // Pulsing cyan-emerald pagoda spire beacon + subtle expanding spire pulse ring atop the distant temple finial
        const spirePulse = 0.5 + 0.5 * Math.sin(f.tick * 0.055);
        const spireX = x + 934 * scale;
        const spireY = y + 84 * scale;
        drawGlow(ctx, this.glows.soft('#5ef2e8'), spireX, spireY, 48 * scale, 48 * scale, 0.13 + spirePulse * 0.08);
        const spireRingU = (f.tick * (f.calm ? 0.006 : 0.016)) % 1;
        ctx.strokeStyle = '#7bf5ee';
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = Math.sin(spireRingU * Math.PI) * 0.22;
        ctx.beginPath();
        ctx.arc(spireX, spireY, (10 + spireRingU * 20) * scale, 0, Math.PI * 2);
        ctx.stroke();
        // Drifting warm paper-lantern glow halos along the outer market eaves
        for (let i = 0; i < KYOTO_OUTER_LANTERNS.length; i++) {
          const [lx, ly] = KYOTO_OUTER_LANTERNS[i];
          const bob = Math.sin(f.tick * 0.036 + i * 1.6) * 2.5 * scale;
          const lp = 0.65 + 0.35 * Math.sin(f.tick * 0.06 + i * 2.2);
          drawGlow(ctx, this.glows.soft('#ff863d'), x + lx * scale, y + ly * scale + bob, 34 * scale, 26 * scale, 0.09 * lp);
        }
        // Curling warm ramen-stall steam wisps rising lazily from both street food carts
        const steam = this.glows.soft('#ffebd6');
        const riseRate = f.calm ? 0.003 : 0.007;
        for (let c = 0; c < KYOTO_CARTS.length; c++) {
          for (let p = 0; p < 3; p++) {
            const u = (f.tick * riseRate + c * 0.42 + p * 0.333) % 1;
            const sx = x + KYOTO_CARTS[c] * scale + Math.sin(u * Math.PI * 2 + p * 1.9 + c) * 14 * scale;
            const sy = y + (408 - u * 54) * scale;
            const env = Math.sin(u * Math.PI);
            drawGlow(ctx, steam, sx, sy, (22 + u * 16) * scale, (14 + u * 10) * scale, env * 0.11);
          }
        }
        // Subtle neon sign scanline shimmer on the blue & violet alley signs
        for (let i = 0; i < KYOTO_ALLEY_SIGNS.length; i++) {
          const [sx, sy, sw, sh, color] = KYOTO_ALLEY_SIGNS[i];
          const u = (f.tick * (f.calm ? 0.004 : 0.011) + i * 0.5) % 1;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.18;
          ctx.fillRect(Math.round(x + sx * scale), Math.round(y + (sy + u * sh) * scale), Math.round(sw * scale), 2);
        }
        const mist = this.glows.soft('#ffd1a6');
        for (let i = 0; i < 5; i++) {
          const mx = wrapX(i * 320 + f.tick * (0.2 + i * 0.04), f.left - 260, f.right + 260);
          drawGlow(ctx, mist, mx, y + (448 + (i % 2) * 18) * scale, 250, 34, 0.065);
        }
        break;
      }
    }
  }

  /** Deterministic jagged electric filament bridging twin Tesla coils (zero allocations). */
  private drawTeslaArc(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    seed: number,
    alpha: number,
  ): void {
    if (alpha <= 0.01) return;
    const steps = 6;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const jitter = (hash01(seed * 17.3 + i * 5.1) - 0.5) * 26;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t + jitter;
      ctx.lineTo(Math.round(px), Math.round(py));
    }
    ctx.lineTo(x1, y1);
    ctx.lineJoin = 'bevel';
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 4;
    ctx.globalAlpha = alpha * 0.42;
    ctx.stroke();
    ctx.strokeStyle = '#d8fff8';
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = alpha;
    ctx.stroke();
  }

  private drawShootingStar(ctx: CanvasRenderingContext2D, f: AtmosphereFrame): void {
    const period = 460;
    const t = f.tick % period;
    if (t >= 24) return;
    const seed = Math.floor(f.tick / period);
    const u = t / 24;
    const hx = f.left + (0.25 + hash01(seed + 5) * 0.6) * (f.right - f.left) - u * 230;
    const hy = 20 + hash01(seed + 9) * 70 + u * 92;
    const a = Math.sin(u * Math.PI);
    ctx.strokeStyle = '#bfe8ff';
    ctx.lineWidth = 2;
    ctx.globalAlpha = a * 0.35;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + 80, hy - 32);
    ctx.stroke();
    ctx.globalAlpha = a * 0.9;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + 28, hy - 11);
    ctx.stroke();
  }

  private drawCrowdFlashes(ctx: CanvasRenderingContext2D, f: AtmosphereFrame): void {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      const period = 110 + i * 37;
      const local = f.tick + i * 53;
      if (local % period >= 4) continue;
      const seed = Math.floor(local / period) * 7 + i * 101;
      const px = Math.round(f.left + hash01(seed) * (f.right - f.left));
      const py = Math.round(f.art.y + (388 + hash01(seed + 1) * 14) * f.art.scale);
      ctx.globalAlpha = 0.6;
      ctx.fillRect(px - 4, py, 9, 1);
      ctx.fillRect(px, py - 4, 1, 9);
      ctx.fillRect(px - 1, py - 1, 3, 3);
    }
  }

  private drawMotes(
    ctx: CanvasRenderingContext2D,
    motes: readonly Mote[],
    layer: MoteLayer,
    f: AtmosphereFrame,
    front: boolean,
  ): void {
    const count = f.calm ? Math.ceil(layer.count / 2) : layer.count;
    const shift = (STAGE_WIDTH / 2 - f.camX) * layer.depth;
    const colors = layer.colors;

    if (layer.kind === 'rain') {
      // One path per color keeps rain at a couple of strokes regardless of drop count.
      ctx.globalAlpha = layer.alpha;
      ctx.lineWidth = front ? 2 : 1;
      const slant = layer.vx / layer.vy;
      for (let c = 0; c < colors.length; c++) {
        ctx.strokeStyle = colors[c];
        ctx.beginPath();
        for (let i = c; i < count; i += colors.length) {
          const m = motes[i];
          const x = wrapX(m.x + shift, f.left, f.right);
          ctx.moveTo(x, m.y);
          ctx.lineTo(x + slant * m.size, m.y + m.size);
        }
        ctx.stroke();
      }
      return;
    }

    if (layer.kind === 'ember' || layer.kind === 'star') ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const m = motes[i];
      const x = Math.round(wrapX(m.x + shift, f.left, f.right));
      const y = Math.round(m.y);
      const twinkle = 0.62 + 0.38 * Math.sin(f.tick * 0.09 + m.phase);
      const a = layer.alpha * twinkle * (front ? foregroundAlpha(y) : 1);
      const s = m.size;
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = a;

      switch (layer.kind) {
        case 'ember':
          ctx.fillRect(x, y, s, s);
          ctx.globalAlpha = a * 0.3;
          ctx.fillRect(x - 2, y - 2, s + 4, s + 4);
          break;
        case 'star':
          ctx.fillRect(x, y, s, s);
          if (s >= 3) {
            ctx.globalAlpha = a * 0.5;
            ctx.fillRect(x - s, y + (s >> 1), s * 3, 1);
            ctx.fillRect(x + (s >> 1), y - s, 1, s * 3);
          }
          break;
        case 'leaf': {
          // Four-frame tumble built from two blocks, so leaves stay pixel-sharp.
          const thin = Math.max(2, Math.round(s * 0.34));
          const half = s >> 1;
          const pose = Math.floor(f.tick * 0.08 * m.speed + m.phase * 2) & 3;
          if (pose === 0) {
            ctx.fillRect(x, y, s, thin);
          } else if (pose === 2) {
            ctx.fillRect(x + half, y - half, thin, s);
          } else {
            const rise = pose === 1 ? thin : -thin;
            ctx.fillRect(x, y, half, thin);
            ctx.fillRect(x + half, y + rise, half, thin);
          }
          break;
        }
        case 'ash':
          ctx.fillRect(x, y, s, Math.max(1, s - 1));
          break;
        case 'dust':
          ctx.fillRect(x, y, s, s);
          break;
      }
    }
  }
}

/** Soft-edged-by-alpha light cone from a narrow source to a wide floor footprint. */
function fillShaft(
  ctx: CanvasRenderingContext2D,
  topX: number,
  topY: number,
  topHalf: number,
  bottomX: number,
  bottomY: number,
  bottomHalf: number,
  color: string,
  alpha: number,
): void {
  if (alpha <= 0.004) return;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(topX - topHalf, topY);
  ctx.lineTo(topX + topHalf, topY);
  ctx.lineTo(bottomX + bottomHalf, bottomY);
  ctx.lineTo(bottomX - bottomHalf, bottomY);
  ctx.closePath();
  ctx.fill();
}
