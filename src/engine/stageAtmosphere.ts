// Live stage atmosphere: glows pinned to the light sources painted in each backdrop, wet-floor
// sheen, light shafts, haze, and two depth layers of ambient particles. Particle pools are fixed
// size and every glow is a pre-rendered sprite, so nothing here allocates per frame.

import { drawGlow, type GlowSpriteCache } from './renderUtil';
import { GROUND_Y, STAGE_HEIGHT, STAGE_WIDTH } from './types';
import type { StageId } from './types';

/** All stage backdrops share this pixel size; light anchors below use its coordinates. */
export const STAGE_ART_WIDTH = 1280;
export const STAGE_ART_HEIGHT = 720;

export const MAX_BACK_MOTES = 32;
export const MAX_FRONT_MOTES = 14;
const GLINT_COUNT = 16;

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

  constructor(private readonly glows: GlowSpriteCache) {}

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

  /** Everything behind the fighters: lamp glow, shafts, sky effects, floor sheen, far motes. */
  drawBack(ctx: CanvasRenderingContext2D, stageId: StageId, f: AtmosphereFrame): void {
    const scene = STAGE_SCENES[stageId];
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

  /** Foreground layer: near particles plus low haze below the fighters' feet. */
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

    ctx.save();
    if (this.stageId === stageId) this.drawMotes(ctx, this.front, scene.front, f, true);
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
      drawGlow(
        ctx,
        this.glows.soft(s.color),
        x + s.x * scale + wobble * 2,
        y + 585 * scale,
        s.halfWidth * scale * (1 + wobble * 0.08),
        100 * scale,
        s.alpha * (0.85 + wobble * 0.15) + boost * scene.wetness,
      );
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

    switch (stageId) {
      case 'neon_rooftop':
        // City light trapped in the rain haze over the skyline.
        drawGlow(ctx, this.glows.soft('#5a5cff'), cx, y + 330 * scale, 780 * scale, 110 * scale, 0.07 + pulse * 0.02);
        break;

      case 'shibuya_skyrail':
        // Heat haze riding the horizon.
        drawGlow(ctx, this.glows.soft('#ff7a3a'), cx + sway * 30, y + 400 * scale, 820 * scale, 80 * scale, 0.09 + pulse * 0.03);
        break;

      case 'ironclad_foundry': {
        // Under-glow of the molten pool, plus heat shafts over each pour.
        const surge = f.calm ? pulse : lampFlicker(f.tick, 9, 1);
        drawGlow(ctx, this.glows.soft('#ff6a1c'), cx, y + 474 * scale, 760 * scale, 74 * scale, 0.16 + surge * 0.09 + f.reactive * 0.08);
        for (let i = 0; i < 3; i++) {
          const px = x + (i === 0 ? 268 : i === 1 ? 641 : 1012) * scale;
          const drift = Math.sin(f.tick * 0.03 + i * 2.1) * 8;
          fillShaft(ctx, px + drift, y + 180 * scale, 54, px, GROUND_Y - 14, 34, '#ff9838', 0.04 + pulse * 0.022 + f.reactive * 0.04);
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
        for (let i = -1; i <= 1; i++) {
          fillShaft(ctx, cx + i * 110 + sway * 16, -10, 24, cx + i * 210 + sway * 26, GROUND_Y, 64, '#7dd3fc', 0.036 + pulse * 0.02 + f.reactive * 0.03);
        }
        if (!f.calm) this.drawShootingStar(ctx, f);
        break;
      }

      case 'midnight_bamboo_shrine': {
        // Ground mist rolling out through the torii gate.
        const mist = this.glows.soft('#8fdcc8');
        for (let i = 0; i < 6; i++) {
          const dir = i % 2 === 0 ? 1 : -1;
          const mx = wrapX(i * 290 + dir * f.tick * (0.18 + i * 0.03), f.left - 280, f.right + 280);
          drawGlow(ctx, mist, mx, y + (446 + (i % 3) * 16) * scale, 270, 36, 0.085);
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
        const haze = this.glows.soft('#ffbe78');
        for (let i = 0; i < 3; i++) {
          const hx = wrapX(i * 520 + f.tick * (0.16 + i * 0.05), f.left - 320, f.right + 320);
          drawGlow(ctx, haze, hx, y + (170 + i * 70) * scale, 310, 46, 0.06);
        }
        if (!f.calm) this.drawCrowdFlashes(ctx, f);
        break;
      }

      case 'crimson_citadel':
        // Moonbeam falling onto center stage; clouds light up from within during lightning.
        fillShaft(ctx, cx, y + 128 * scale, 46, cx + sway * 14, GROUND_Y, 168, '#ff2a4d', 0.045 + pulse * 0.022 + f.reactive * 0.04);
        break;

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
        break;
      }

      case 'glacier_sanctum': {
        // Slowly undulating aurora ribbons across the upper sky plus pale ice-blue light shafts.
        const auroraColors = ['#34d399', '#7dd3fc', '#a78bfa'];
        for (let i = 0; i < 3; i++) {
          const drift = Math.sin(f.tick * 0.014 + i * 2.1) * 44;
          const lift = Math.cos(f.tick * 0.019 + i * 1.5) * 14;
          const ax = x + (420 + i * 240) * scale + drift;
          const ay = y + (96 + i * 28) * scale + lift;
          drawGlow(
            ctx,
            this.glows.soft(auroraColors[i]),
            ax,
            ay,
            300 * scale,
            56 * scale,
            0.09 + 0.03 * Math.sin(f.tick * 0.025 + i * 1.8) + f.reactive * 0.03,
          );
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
        break;
      }

      case 'kyoto_night_market': {
        // Warm lantern-street atmospheric bloom and low rain mist drifting along the alley.
        drawGlow(ctx, this.glows.soft('#ff7a34'), cx, y + 324 * scale, 760 * scale, 118 * scale, 0.08 + pulse * 0.025 + f.reactive * 0.05);
        const mist = this.glows.soft('#ffd1a6');
        for (let i = 0; i < 5; i++) {
          const mx = wrapX(i * 320 + f.tick * (0.2 + i * 0.04), f.left - 260, f.right + 260);
          drawGlow(ctx, mist, mx, y + (448 + (i % 2) * 18) * scale, 250, 34, 0.065);
        }
        break;
      }
    }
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
