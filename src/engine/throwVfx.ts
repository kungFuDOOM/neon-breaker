// Fighter-themed Canvas2D throw VFX painters driven by throwAnim.ts samples.
//
// Zero ctx.filter, zero shadowBlur, zero per-frame allocations in hot draw loops.
// Every fighter has distinct back-layer, front-layer, and post-slam residual VFX
// keyed to their choreography stages (clinch, setup, apex, slam) and harmonized
// with all 5 worn palette tiers via resolveThrowVfxPalette().

import { getFighterPalette, PALETTE_ORDER, type PaletteId } from './palettes';
import type { ThrowAnimSample, ThrowStage } from './throwAnim';
import type { Facing, FighterId } from './types';

export interface ThrowVfxPalette {
  readonly primary: string;
  readonly secondary: string;
  readonly hot: string;
  readonly shadow: string;
}

export interface ThrowVfxScene {
  /** Render animation tick (60Hz) for subtle deterministic shimmer. */
  tick: number;
  /** Attacker world-space anchor (x, ground y). */
  attackerX: number;
  attackerY: number;
  /** Attacker facing (+1 right, -1 left). */
  facing: Facing;
  /** Victim current world-space visual anchor (x, y). */
  victimX: number;
  victimY: number;
  /** Resolved worn palette colors for the throwing fighter. */
  palette: ThrowVfxPalette;
  /** Reduced-motion mode: dampens rapid strobing and jitter. */
  calm: boolean;
}

const TAU = Math.PI * 2;
const DASH_RETICLE: readonly number[] = [8, 6];
const DASH_NONE: readonly number[] = [];

const FIGHTER_IDS: readonly FighterId[] = [
  'kael',
  'yumi',
  'gaius',
  'nyx',
  'kage',
  'raja',
  'kurogane',
  'volt',
  'hana',
  'rexx',
];

const DEFAULT_HOT_SHADOW: Readonly<Record<FighterId, { readonly hot: string; readonly shadow: string }>> = {
  kael: { hot: '#fff7d6', shadow: '#260c06' },
  yumi: { hot: '#eefcff', shadow: '#0d0c26' },
  gaius: { hot: '#ffefc7', shadow: '#220b09' },
  nyx: { hot: '#f5ebff', shadow: '#160928' },
  kage: { hot: '#e4fff3', shadow: '#08121c' },
  raja: { hot: '#fff2cf', shadow: '#240c0a' },
  volt: { hot: '#ecfffb', shadow: '#061a20' },
  hana: { hot: '#f2faff', shadow: '#0f1830' },
  rexx: { hot: '#fff4d4', shadow: '#240f08' },
  kurogane: { hot: '#ffe6ec', shadow: '#1c040b' },
};

const TIER_HOT_SHADOW: Readonly<
  Record<Exclude<PaletteId, 'default'>, { readonly hot: string; readonly shadow: string }>
> = {
  ex: { hot: '#f5fdff', shadow: '#0e1626' },
  overdrive: { hot: '#ffe8ee', shadow: '#160810' },
  apex: { hot: '#f3ebff', shadow: '#120a24' },
  gold: { hot: '#fffbe6', shadow: '#291a04' },
};

const THROW_PALETTE_CACHE: Record<FighterId, Record<PaletteId, ThrowVfxPalette>> = (() => {
  const table = {} as Record<FighterId, Record<PaletteId, ThrowVfxPalette>>;
  for (const fighterId of FIGHTER_IDS) {
    const byTier = {} as Record<PaletteId, ThrowVfxPalette>;
    for (const tier of PALETTE_ORDER) {
      const meta = getFighterPalette(fighterId, tier);
      const tone = tier === 'default' ? DEFAULT_HOT_SHADOW[fighterId] : TIER_HOT_SHADOW[tier];
      byTier[tier] = Object.freeze({
        primary: meta.accentColor,
        secondary: meta.secondaryColor,
        hot: tone.hot,
        shadow: tone.shadow,
      });
    }
    table[fighterId] = byTier;
  }
  return table;
})();

/**
 * Resolves the throw VFX palette for a fighter and worn palette tier.
 * Matches `getFighterPalette(fighterId, paletteTier)` across all 5 tiers
 * (`default`, `ex`, `overdrive`, `apex`, `gold`) with zero allocations.
 */
export function resolveThrowVfxPalette(
  fighterId: FighterId,
  paletteTier: PaletteId = 'default',
): ThrowVfxPalette {
  const byFighter = THROW_PALETTE_CACHE[fighterId] ?? THROW_PALETTE_CACHE.kael;
  return byFighter[paletteTier] ?? byFighter.default;
}

/** Creates a reusable ThrowVfxScene struct for hot render loops. */
export function createThrowVfxScene(): ThrowVfxScene {
  return {
    tick: 0,
    attackerX: 0,
    attackerY: 476,
    facing: 1,
    victimX: 50,
    victimY: 476,
    palette: THROW_PALETTE_CACHE.kael.default,
    calm: false,
  };
}

// ---------------------------------------------------------------------------
// Deterministic Canvas2D primitives (zero allocations, zero shadowBlur/filter)
// ---------------------------------------------------------------------------

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOut(v: number): number {
  const u = clamp01(v);
  return 1 - (1 - u) * (1 - u);
}

function hash(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function setAlpha(ctx: CanvasRenderingContext2D, a: number): boolean {
  if (a <= 0.01) return false;
  ctx.globalAlpha = a > 1 ? 1 : a;
  return true;
}

function fillDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  a: number,
): void {
  if (r <= 0.5 || !setAlpha(ctx, a)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function strokeRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  w: number,
  color: string,
  a: number,
): void {
  if (r <= 0.5 || w <= 0.1 || !setAlpha(ctx, a)) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}

function strokeEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  w: number,
  color: string,
  a: number,
  a0 = 0,
  a1 = TAU,
): void {
  if (rx <= 0.5 || ry <= 0.5 || w <= 0.1 || !setAlpha(ctx, a)) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, a0, a1);
  ctx.stroke();
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  color: string,
  a: number,
): void {
  if (rx <= 0.5 || ry <= 0.5 || !setAlpha(ctx, a)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fill();
}

function fillStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rIn: number,
  rOut: number,
  points: number,
  rot: number,
  color: string,
  a: number,
): void {
  if (rOut <= 1 || !setAlpha(ctx, a)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  const n = points * 2;
  for (let i = 0; i < n; i++) {
    const ang = rot + (i / n) * TAU;
    const r = (i & 1) === 0 ? rOut : rIn;
    const px = x + Math.cos(ang) * r;
    const py = y + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function fillDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  color: string,
  a: number,
): void {
  if ((rx <= 0.5 && ry <= 0.5) || !setAlpha(ctx, a)) return;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + c * rx, y + s * rx);
  ctx.lineTo(x - s * ry, y + c * ry);
  ctx.lineTo(x - c * rx, y - s * rx);
  ctx.lineTo(x + s * ry, y - c * ry);
  ctx.closePath();
  ctx.fill();
}

function strokePolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  sides: number,
  rot: number,
  w: number,
  color: string,
  a: number,
  scaleY = 1,
): void {
  if (r <= 1 || sides < 3 || !setAlpha(ctx, a)) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const ang = rot + (i / sides) * TAU;
    const px = x + Math.cos(ang) * r;
    const py = y + Math.sin(ang) * r * scaleY;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

/** Tapered anime slash / energy lens ribbon between two world points. */
function fillRibbon(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  bend: number,
  color: string,
  a: number,
): void {
  if (width <= 0.2 || !setAlpha(ctx, a)) return;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (x1 + x2) * 0.5 + nx * bend;
  const my = (y1 + y2) * 0.5 + ny * bend;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(mx + nx * width, my + ny * width, x2, y2);
  ctx.quadraticCurveTo(mx - nx * width, my - ny * width, x1, y1);
  ctx.closePath();
  ctx.fill();
}

/** Shock cone widening from apex (x, y) along `angle`. */
function fillCone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  halfW: number,
  color: string,
  a: number,
): void {
  if (len <= 1 || halfW <= 0.5 || !setAlpha(ctx, a)) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const nx = -s;
  const ny = c;
  const ex = x + c * len;
  const ey = y + s * len;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex + nx * halfW, ey + ny * halfW);
  ctx.quadraticCurveTo(ex + c * halfW * 0.45, ey + s * halfW * 0.45, ex - nx * halfW, ey - ny * halfW);
  ctx.closePath();
  ctx.fill();
}

/** Deterministic jagged lightning bolt between two world points. */
function strokeBolt(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: number,
  jitter: number,
  seed: number,
  w: number,
  color: string,
  a: number,
): void {
  if (segments < 2 || !setAlpha(ctx, a)) return;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const amp = (hash(seed + i * 17.3) - 0.5) * 2 * jitter * Math.sin(t * Math.PI);
    ctx.lineTo(x1 + dx * t + nx * amp, y1 + dy * t + ny * amp);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function strokeLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  color: string,
  a: number,
): void {
  if (w <= 0.1 || !setAlpha(ctx, a)) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Ground shockwave pair (outer colored ring + inner hot ring). */
function drawGroundWave(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  w: number,
  p: ThrowVfxPalette,
  a: number,
): void {
  strokeEllipse(ctx, x, y, rx, ry, 0, w, p.primary, a);
  strokeEllipse(ctx, x, y, rx * 0.72, ry * 0.72, 0, Math.max(1, w * 0.55), p.hot, a * 0.85);
}

/** Radial ground fissure cracks originating at (x, y). */
function drawGroundCracks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  count: number,
  radius: number,
  seed: number,
  p: ThrowVfxPalette,
  a: number,
): void {
  for (let i = 0; i < count; i++) {
    const ang = ((i + 0.5) / count) * TAU + (hash(seed + i * 9.1) - 0.5) * 0.35;
    const reach = radius * (0.65 + hash(seed + i * 5.7) * 0.45);
    const midX = x + Math.cos(ang + 0.12) * reach * 0.52;
    const midY = y + Math.sin(ang + 0.12) * reach * 0.14;
    const endX = x + Math.cos(ang) * reach;
    const endY = y + Math.sin(ang) * reach * 0.24;
    if (setAlpha(ctx, a * 0.85)) {
      ctx.strokeStyle = p.shadow;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(midX, midY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    if (setAlpha(ctx, a * 0.9)) {
      ctx.strokeStyle = p.primary;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(midX, midY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
  }
}

function stageWeight(stage: ThrowStage): number {
  switch (stage) {
    case 'clinch':
      return 0.55;
    case 'setup':
      return 0.78;
    case 'apex':
      return 0.94;
    case 'slam':
      return 1.0;
  }
}

// ---------------------------------------------------------------------------
// Per-fighter BACK VFX painters (drawn behind fighters)
// ---------------------------------------------------------------------------

function drawKaelBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const midX = (sc.attackerX + sc.victimX) * 0.5;
  const gy = sc.attackerY;
  const inten = Math.max(0.35, s.vfxIntensity);
  const pulse = sc.calm ? 1 : 0.9 + 0.1 * Math.sin(sc.tick * 0.35);

  ctx.globalCompositeOperation = 'lighter';
  // Volcanic floor ring beneath the clinch/throw
  drawGroundWave(ctx, midX, gy + 2, (58 + 38 * s.totalProgress) * pulse, 13 + 7 * s.totalProgress, 2.6, p, 0.42 * inten);

  // Rising flame tongues behind the pair
  const tongues = s.stage === 'clinch' ? 4 : 7;
  for (let i = 0; i < tongues; i++) {
    const h = hash(i * 19 + s.phaseIndex * 7);
    const fx = midX + (h - 0.5) * (96 + s.totalProgress * 44);
    const rise = (42 + 68 * inten) * (0.65 + 0.35 * Math.sin(sc.tick * 0.24 + i * 1.3));
    fillCone(ctx, fx, gy - 4, -Math.PI * 0.5 + f * 0.08 * (h - 0.5), rise, 10 + 7 * inten, i % 2 === 0 ? p.primary : p.secondary, 0.28 * inten);
  }

  if (s.stage === 'apex' || s.stage === 'slam') {
    fillEllipse(ctx, sc.victimX, sc.victimY - 84, 52 + 24 * s.phaseEased, 68 + 18 * s.phaseEased, 0, p.primary, 0.18 * inten);
  }
}

function drawYumiBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const midX = (sc.attackerX + sc.victimX) * 0.5;
  const gy = sc.attackerY;
  const inten = Math.max(0.35, s.vfxIntensity);
  const rot = sc.calm ? s.totalProgress * 1.2 : sc.tick * 0.07;

  ctx.globalCompositeOperation = 'lighter';
  // Cyber floor hex-grid ring
  strokePolygon(ctx, midX, gy + 2, 68 + 26 * s.totalProgress, 6, rot, 2.0, p.primary, 0.42 * inten, 0.24);
  strokePolygon(ctx, midX, gy + 2, 46 + 18 * s.totalProgress, 6, -rot * 1.4, 1.4, p.secondary, 0.34 * inten, 0.24);

  // Neon warp-streak trails behind the hurricanrana
  const streaks = s.stage === 'clinch' ? 3 : 6;
  for (let i = 0; i < streaks; i++) {
    const wy = gy - 28 - i * 26 - s.phaseProgress * 14;
    const len = 46 + 44 * inten;
    fillRibbon(ctx, midX - sc.facing * len * 0.6, wy, midX + sc.facing * len * 0.7, wy - 10, 2.8, 0, i % 2 === 0 ? p.primary : p.secondary, 0.34 * inten);
  }
}

function drawGaiusBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const ax = sc.attackerX + s.attackerOffsetX * sc.facing;
  const gy = sc.attackerY;
  const inten = Math.max(0.4, s.vfxIntensity);

  // Heavy dark floor pressure shadow & magma ring
  fillEllipse(ctx, ax + sc.facing * 22, gy + 3, 76 + 34 * s.totalProgress, 18, 0, p.shadow, 0.38 * inten);

  ctx.globalCompositeOperation = 'lighter';
  drawGroundWave(ctx, ax + sc.facing * 22, gy + 3, 72 + 46 * s.totalProgress, 16 + 7 * s.totalProgress, 3.2, p, 0.46 * inten);

  // Oni crest halo behind Gaius during setup / hoist / hang / slam
  const crestY = sc.attackerY + s.attackerOffsetY - 122;
  const crestR = 44 + 34 * inten;
  strokeRing(ctx, ax, crestY, crestR, 3.2, p.primary, 0.34 * inten);
  // Stylized twin oni horns rising from crest
  for (const side of [-1, 1] as const) {
    fillCone(
      ctx,
      ax + side * crestR * 0.58,
      crestY - crestR * 0.46,
      -Math.PI * 0.5 + side * 0.38,
      36 + 22 * inten,
      10,
      p.secondary,
      0.38 * inten,
    );
  }

  // Rising forge sparks
  for (let i = 0; i < 6; i++) {
    const h = hash(i * 31 + 11);
    const sx = ax + (h - 0.5) * 140;
    const sy = gy - ((sc.tick * (sc.calm ? 1.2 : 2.8) + i * 29) % 170);
    fillDiamond(ctx, sx, sy, 3.2, 6.4, 0, i % 2 === 0 ? p.secondary : p.hot, 0.52 * inten);
  }
}

function drawNyxBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const gy = sc.attackerY;
  const inten = Math.max(0.4, s.vfxIntensity);
  const rot = sc.calm ? s.totalProgress * 1.5 : sc.tick * 0.05;

  // Floor astral hex-sigil centered under victim
  ctx.globalCompositeOperation = 'lighter';
  strokePolygon(ctx, sc.victimX, gy + 2, 66 + 22 * s.totalProgress, 6, rot, 2.2, p.primary, 0.52 * inten, 0.24);
  strokePolygon(ctx, sc.victimX, gy + 2, 48 + 14 * s.totalProgress, 3, -rot * 1.6, 1.6, p.secondary, 0.44 * inten, 0.24);
  strokeEllipse(ctx, sc.victimX, gy + 2, 74 + 22 * s.totalProgress, 18, 0, 1.6, p.primary, 0.34 * inten);

  // Dark gravitational void halo behind floating victim
  ctx.globalCompositeOperation = 'source-over';
  const vTorsoY = sc.victimY - 90;
  fillDisc(ctx, sc.victimX, vTorsoY, 36 + 28 * inten, p.shadow, 0.42 * inten);
  ctx.globalCompositeOperation = 'lighter';
  strokeRing(ctx, sc.victimX, vTorsoY, 40 + 24 * inten, 2.2, p.primary, 0.38 * inten);
}

function drawKageBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const midX = (sc.attackerX + sc.victimX) * 0.5;
  const gy = sc.attackerY;
  const inten = Math.max(0.4, s.vfxIntensity);

  // Dark shadow-mist vortex on ground
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + (sc.calm ? s.totalProgress * 2 : sc.tick * 0.08);
    const rx = midX + Math.cos(ang) * (42 + 26 * s.totalProgress);
    const ry = gy - 6 + Math.sin(ang) * 10;
    fillDisc(ctx, rx, ry, 18 + 12 * inten, p.shadow, 0.42 * inten);
  }

  ctx.globalCompositeOperation = 'lighter';
  drawGroundWave(ctx, midX, gy + 2, 62 + 34 * s.totalProgress, 14, 2.2, p, 0.38 * inten);

  // Vertical ascending / descending wind ribbons during aerial Izuna
  if (s.stage === 'setup' || s.stage === 'apex') {
    const topY = Math.min(sc.attackerY + s.attackerOffsetY, sc.victimY) - 130;
    for (let i = 0; i < 4; i++) {
      const ox = (i - 1.5) * 26;
      fillRibbon(ctx, sc.victimX + ox, gy, sc.victimX + ox * 0.5, topY, 3.2, ox * 0.4, i % 2 === 0 ? p.primary : p.secondary, 0.32 * inten);
    }
  }
}

function drawRajaBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const ax = sc.attackerX + s.attackerOffsetX * sc.facing;
  const gy = sc.attackerY;
  const inten = Math.max(0.38, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  // Muay Thai blazing spirit floor rings
  drawGroundWave(ctx, ax + sc.facing * 24, gy + 2, 60 + 36 * s.totalProgress, 14 + 6 * s.totalProgress, 2.8, p, 0.46 * inten);

  // Rising golden-orange aura flame flares behind Raja
  const auraY = gy - 84;
  strokeEllipse(ctx, ax, auraY, 44 + 22 * inten, 64 + 26 * inten, sc.facing * 0.12, 2.4, p.primary, 0.32 * inten);
  strokeEllipse(ctx, ax, auraY, 32 + 16 * inten, 48 + 20 * inten, -sc.facing * 0.1, 1.8, p.secondary, 0.28 * inten);
}

function drawVoltBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const midX = (sc.attackerX + sc.victimX) * 0.5;
  const gy = sc.attackerY;
  const inten = Math.max(0.4, s.vfxIntensity);
  const spin = sc.calm ? s.totalProgress * 2 : sc.tick * 0.14;

  ctx.globalCompositeOperation = 'lighter';
  // Rotating electromagnetic coil rings on floor
  drawGroundWave(ctx, midX, gy + 2, 66 + 38 * s.totalProgress, 15 + 6 * s.totalProgress, 2.6, p, 0.46 * inten);
  ctx.setLineDash(DASH_RETICLE as number[]);
  ctx.lineDashOffset = -spin * 18;
  strokeEllipse(ctx, midX, gy + 2, 82 + 28 * s.totalProgress, 19, 0, 2.0, p.secondary, 0.44 * inten);
  ctx.setLineDash(DASH_NONE as number[]);

  // Background plasma field behind lifted suplex
  const vTorsoY = sc.victimY - 88;
  fillDisc(ctx, midX, vTorsoY, 38 + 34 * inten, p.primary, 0.14 * inten);
}

function drawHanaBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const midX = (sc.attackerX + sc.victimX) * 0.5;
  const gy = sc.attackerY;
  const inten = Math.max(0.38, s.vfxIntensity);
  const rot = sc.calm ? s.totalProgress : sc.tick * 0.04;

  ctx.globalCompositeOperation = 'lighter';
  // Rotating glacial lotus floor sigil (6-petal crystal)
  strokePolygon(ctx, midX, gy + 2, 68 + 28 * s.totalProgress, 6, rot, 2.0, p.primary, 0.44 * inten, 0.24);
  strokePolygon(ctx, midX, gy + 2, 50 + 18 * s.totalProgress, 6, rot + Math.PI / 6, 1.5, p.hot, 0.36 * inten, 0.24);

  // Drifting ice lotus petals behind fighters
  for (let i = 0; i < 6; i++) {
    const ang = rot * 1.8 + (i / 6) * TAU;
    const px = midX + Math.cos(ang) * (54 + 26 * inten);
    const py = gy - 44 - (i % 3) * 34 + Math.sin(ang * 2) * 14;
    fillDiamond(ctx, px, py, 7, 3.2, ang, i % 2 === 0 ? p.primary : p.secondary, 0.46 * inten);
  }
}

function drawRexxBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const ax = sc.attackerX + s.attackerOffsetX * sc.facing;
  const gy = sc.attackerY;
  const inten = Math.max(0.38, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  // Radiant solar crest disc behind Rexx
  fillDisc(ctx, ax, gy - 96, 36 + 26 * inten, p.primary, 0.16 * inten);
  strokeRing(ctx, ax, gy - 96, 42 + 24 * inten, 2.2, p.secondary, 0.34 * inten);

  // Ground heat wave
  drawGroundWave(ctx, (ax + sc.victimX) * 0.5, gy + 2, 62 + 34 * s.totalProgress, 13, 2.4, p, 0.4 * inten);

  // Long iaido draw-line cutting the background during setup/apex
  if (s.stage === 'setup' || s.stage === 'apex') {
    const lineY = gy - 88;
    fillRibbon(ctx, sc.attackerX - sc.facing * 90, lineY + 12, sc.attackerX + sc.facing * 170, lineY - 18, 4.5 * inten, 0, p.secondary, 0.44 * inten);
  }
}

function drawKuroganeBack(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const ax = sc.attackerX + s.attackerOffsetX * sc.facing;
  const gy = sc.attackerY;
  const inten = Math.max(0.42, s.vfxIntensity);

  // Dark obsidian dominator field behind Kurogane
  fillDisc(ctx, ax + sc.facing * 18, gy - 98, 52 + 34 * inten, p.shadow, 0.48 * inten);
  fillEllipse(ctx, ax + sc.facing * 26, gy + 3, 78 + 38 * s.totalProgress, 18, 0, p.shadow, 0.45 * inten);

  ctx.globalCompositeOperation = 'lighter';
  // Crimson pressure ring + radiating dark-crimson spikes
  drawGroundWave(ctx, ax + sc.facing * 26, gy + 3, 72 + 42 * s.totalProgress, 16, 2.8, p, 0.48 * inten);
  const spikeCount = 5;
  for (let i = 0; i < spikeCount; i++) {
    const ang = -Math.PI * 0.85 + (i / (spikeCount - 1)) * Math.PI * 0.7;
    fillCone(ctx, ax + sc.facing * 10, gy - 92, ang, 54 + 34 * inten, 7, p.primary, 0.24 * inten);
  }
}

// ---------------------------------------------------------------------------
// Per-fighter FRONT VFX painters (drawn in front of fighters)
// ---------------------------------------------------------------------------

function drawKaelFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY;
  const inten = Math.max(0.4, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Collar grip spark star & tight ring
    const gx = (ax + vx) * 0.5 + f * 8;
    const gy = vy - 98;
    const r = 14 + 14 * easeOut(s.phaseProgress);
    fillStar(ctx, gx, gy, r * 0.35, r, 6, sc.tick * 0.15, p.hot, 0.82 * inten);
    strokeRing(ctx, gx, gy, r * 1.15, 2.4, p.primary, 0.72 * inten);
  } else if (s.stage === 'setup') {
    // Flaming knee shock-cone surging upward into victim torso
    const kx = ax + f * 24;
    const ky = ay - 46;
    const ang = Math.atan2(vy - 82 - ky, vx - kx);
    fillCone(ctx, kx, ky, ang, 64 + 34 * s.phaseEased, 22, p.primary, 0.68 * inten);
    fillCone(ctx, kx, ky, ang, 46 + 24 * s.phaseEased, 12, p.hot, 0.82 * inten);
    fillStar(ctx, vx - f * 6, vy - 76, 8, 28 * (1 - s.phaseProgress * 0.35), 8, s.phaseProgress * 1.5, p.secondary, 0.75 * inten);
  } else if (s.stage === 'apex') {
    // Overhead flame ribbon arc sweeping around the hoisted victim
    const arcR = 54 + 20 * s.phaseEased;
    strokeEllipse(ctx, ax + f * 14, ay - 102, arcR, arcR * 0.75, -f * 0.4, 5.5, p.primary, 0.66 * inten, Math.PI * 0.9, Math.PI * 2.15);
    strokeEllipse(ctx, ax + f * 14, ay - 102, arcR * 0.88, arcR * 0.66, -f * 0.4, 2.5, p.hot, 0.8 * inten, Math.PI * 1.0, Math.PI * 2.05);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (i / 4) * Math.PI;
      fillDiamond(ctx, vx + Math.cos(a) * 34, vy - 88 + Math.sin(a) * 28, 4, 8, a, i % 2 === 0 ? p.secondary : p.hot, 0.75 * inten);
    }
  } else {
    // Slam: downward fiery shoulder-slam streak + volcanic impact burst
    fillRibbon(ctx, ax + f * 12, ay - 156, vx, sc.attackerY - 4, 15 * (1 - s.phaseEased * 0.35), f * 26, p.primary, 0.74 * inten);
    fillRibbon(ctx, ax + f * 12, ay - 156, vx, sc.attackerY - 4, 6.5, f * 20, p.hot, 0.85 * inten);
    const waveR = 32 + 78 * easeOut(s.phaseProgress);
    drawGroundWave(ctx, vx, sc.attackerY + 2, waveR, 12 + 12 * s.phaseEased, 3.4, p, 0.84 * inten);
    fillStar(ctx, vx, sc.attackerY - 8, 12, 34 + 20 * s.phaseEased, 8, s.phaseEased * 0.8, p.hot, 0.78 * inten);
  }
}

function drawYumiFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY - 88;
  const inten = Math.max(0.4, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Cyber lock-on reticle centered on victim
    const r = 34 - 8 * s.phaseEased;
    ctx.setLineDash(DASH_RETICLE as number[]);
    ctx.lineDashOffset = -sc.tick * 1.4;
    strokeRing(ctx, vx, vy, r, 2.2, p.primary, 0.82 * inten);
    ctx.setLineDash(DASH_NONE as number[]);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) * 0.5 + Math.PI * 0.25;
      strokeLine(ctx, vx + Math.cos(ang) * (r - 6), vy + Math.sin(ang) * (r - 6), vx + Math.cos(ang) * (r + 8), vy + Math.sin(ang) * (r + 8), 2.2, p.hot, 0.85 * inten);
    }
  } else if (s.stage === 'setup') {
    // Flash-step cyber ribbons connecting takeoff to shoulder vault
    fillRibbon(ctx, sc.attackerX, sc.attackerY - 76, ax, ay - 72, 11, -f * 28, p.primary, 0.76 * inten);
    fillRibbon(ctx, sc.attackerX, sc.attackerY - 66, ax, ay - 64, 5, -f * 18, p.secondary, 0.82 * inten);
    fillStar(ctx, ax, ay - 68, 6, 22, 4, Math.PI * 0.25, p.hot, 0.86 * inten);
  } else if (s.stage === 'apex') {
    // Twin helical hurricanrana spin rings orbiting the airborne pair
    const cx = (ax + vx) * 0.5;
    const cy = vy;
    const rot = s.phaseEased * Math.PI * 2.2 * f;
    strokeEllipse(ctx, cx, cy, 62, 24, rot, 3.6, p.primary, 0.82 * inten);
    strokeEllipse(ctx, cx, cy, 52, 20, rot + 0.9, 2.8, p.secondary, 0.78 * inten);
    strokeEllipse(ctx, cx, cy, 40, 14, -rot, 2.0, p.hot, 0.86 * inten);
    fillRibbon(ctx, cx - 52, cy - 22, cx + 52, cy + 22, 6, 18 * f, p.primary, 0.65 * inten);
  } else {
    // Scissor-whip cross-slash ribbons + digital diamond shatter
    const gy = sc.attackerY;
    fillRibbon(ctx, vx - f * 58, gy - 84, vx + f * 36, gy - 4, 10, f * 16, p.primary, 0.84 * inten);
    fillRibbon(ctx, vx + f * 48, gy - 72, vx - f * 32, gy - 4, 7, -f * 14, p.secondary, 0.8 * inten);
    drawGroundWave(ctx, vx, gy + 2, 28 + 72 * easeOut(s.phaseProgress), 14, 2.8, p, 0.82 * inten);
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI * 0.15 - (i / 5) * Math.PI * 0.7;
      const d = 18 + 54 * s.phaseEased;
      fillDiamond(ctx, vx + Math.cos(ang) * d, gy - 6 + Math.sin(ang) * d * 0.8, 7, 3.5, ang, i % 2 === 0 ? p.primary : p.hot, (1 - s.phaseProgress * 0.4) * inten);
    }
  }
}

function drawGaiusFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const vx = sc.victimX;
  const vy = sc.victimY;
  const inten = Math.max(0.45, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Contracting bear-hug iron crush rings around victim waist
    const r = 46 - 16 * s.phaseEased;
    strokeEllipse(ctx, vx, vy - 82, r, 14, 0, 3.4, p.primary, 0.74 * inten);
    strokeEllipse(ctx, vx, vy - 82, r * 0.78, 10, 0, 2.0, p.secondary, 0.68 * inten);
  } else if (s.stage === 'setup') {
    // Bear-hug crush shock rings & metallic impact sparks
    const pulse = 1 + 0.22 * Math.sin(s.phaseProgress * Math.PI * 2);
    strokeRing(ctx, vx, vy - 82, 34 * pulse, 3.8, p.primary, 0.82 * inten);
    strokeRing(ctx, vx, vy - 82, 22 * pulse, 2.4, p.hot, 0.84 * inten);
    fillStar(ctx, vx, vy - 82, 8, 28, 6, s.phaseProgress * 1.4, p.secondary, 0.72 * inten);
  } else if (s.stage === 'apex') {
    // Towering powerbomb lift arcs & vertical kinetic speed lines
    const topY = vy - 96;
    strokeEllipse(ctx, vx, topY, 48, 20, -f * 0.2, 3.2, p.secondary, 0.7 * inten);
    for (let i = -2; i <= 2; i++) {
      const lx = vx + i * 18;
      strokeLine(ctx, lx, topY + 26, lx, topY - 46 - Math.abs(i) * 6, 2.4, i === 0 ? p.hot : p.primary, 0.64 * inten);
    }
  } else {
    // Seismic powerbomb slam: massive shock cone, magma cracks, twin waves, rubble
    const gy = sc.attackerY;
    fillCone(ctx, vx, gy - 148, Math.PI * 0.5, 146 * Math.max(0.3, s.phaseEased), 38, p.primary, 0.54 * inten);
    fillCone(ctx, vx, gy - 126, Math.PI * 0.5, 124 * Math.max(0.3, s.phaseEased), 18, p.hot, 0.72 * inten);

    ctx.globalCompositeOperation = 'source-over';
    drawGroundCracks(ctx, vx, gy + 2, 7, 46 + 68 * easeOut(s.phaseProgress), 41, p, 0.85 * inten);

    ctx.globalCompositeOperation = 'lighter';
    const w1 = 36 + 98 * easeOut(s.phaseProgress);
    drawGroundWave(ctx, vx, gy + 2, w1, 16 + 10 * s.phaseEased, 4.2, p, 0.9 * inten);
    strokeEllipse(ctx, vx, gy + 2, w1 * 0.58, 11, 0, 2.6, p.secondary, 0.76 * inten);

    // Flying angular rubble chunks
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1;
      const spread = (18 + (i % 3) * 24) * (0.4 + s.phaseEased * 0.9);
      const lift = (24 + (i % 3) * 18) * Math.sin(s.phaseProgress * Math.PI * 0.85 + 0.25);
      fillDiamond(ctx, vx + side * spread, gy - 6 - lift, 6.5, 4.5, i * 0.8 + s.phaseEased * 2, p.shadow, 0.88 * inten);
      fillDiamond(ctx, vx + side * spread, gy - 7 - lift, 3.5, 2.2, i * 0.8 + s.phaseEased * 2, p.primary, 0.76 * inten);
    }
  }
}

function drawNyxFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const handX = sc.attackerX + (s.attackerOffsetX + 26) * f;
  const handY = sc.attackerY + s.attackerOffsetY - 102;
  const vx = sc.victimX;
  const vy = sc.victimY - 90;
  const inten = Math.max(0.42, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch' || s.stage === 'setup') {
    // Twin telekinetic tether beams linking Nyx's hand to the victim
    const bend = (s.stage === 'setup' ? 24 : 14) * f;
    fillRibbon(ctx, handX, handY, vx, vy - 12, 5.5, bend, p.primary, 0.76 * inten);
    fillRibbon(ctx, handX, handY, vx, vy + 12, 4.5, -bend, p.secondary, 0.72 * inten);
    fillRibbon(ctx, handX, handY, vx, vy, 2.2, 0, p.hot, 0.84 * inten);
    strokeEllipse(ctx, vx, vy, 36 + 12 * s.phaseEased, 13, 0.2 * f, 2.6, p.secondary, 0.78 * inten);
    strokeEllipse(ctx, vx, vy, 28 + 8 * s.phaseEased, 10, -0.25 * f, 2.0, p.primary, 0.74 * inten);
  } else if (s.stage === 'apex') {
    // Contracting gravity-crush sphere + inward suction spikes + imploding starburst
    const r = Math.max(14, 58 * (1 - s.phaseEased * 0.68));
    strokeRing(ctx, vx, vy, r, 3.6, p.primary, 0.88 * inten);
    strokeRing(ctx, vx, vy, r * 0.65, 2.4, p.secondary, 0.84 * inten);
    fillStar(ctx, vx, vy, 8, 22 + 24 * s.phaseEased, 8, -s.phaseEased * 2.2, p.hot, 0.88 * inten);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + s.phaseEased * 1.1;
      strokeLine(ctx, vx + Math.cos(ang) * (r + 22), vy + Math.sin(ang) * (r + 22), vx + Math.cos(ang) * r, vy + Math.sin(ang) * r, 2.0, p.secondary, 0.72 * inten);
    }
  } else {
    // Astral ground slam: vertical beam + expanding cosmic shockwave
    const gy = sc.attackerY;
    fillRibbon(ctx, vx, gy - 134, vx, gy - 2, 16 * (1 - s.phaseEased * 0.35), 0, p.primary, 0.76 * inten);
    fillRibbon(ctx, vx, gy - 134, vx, gy - 2, 6, 0, p.hot, 0.88 * inten);
    const waveR = 34 + 86 * easeOut(s.phaseProgress);
    drawGroundWave(ctx, vx, gy + 2, waveR, 16, 3.4, p, 0.86 * inten);
    strokePolygon(ctx, vx, gy + 2, waveR * 0.76, 6, s.phaseEased * 1.4, 2.0, p.secondary, 0.78 * inten, 0.24);
  }
}

function drawKageFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const vx = sc.victimX;
  const vy = sc.victimY - 88;
  const inten = Math.max(0.42, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Shadow-clone pin snare rings & kunai flash cross
    strokeEllipse(ctx, vx, vy, 38, 13, 0, 2.6, p.primary, 0.78 * inten);
    fillRibbon(ctx, vx - 28, vy - 18, vx + 28, vy + 18, 4.5, 0, p.hot, 0.8 * inten);
    fillRibbon(ctx, vx + 28, vy - 18, vx - 28, vy + 18, 4.5, 0, p.secondary, 0.72 * inten);
  } else if (s.stage === 'setup') {
    // Skyward vanish smoke ring + upward kunai streaks
    strokeEllipse(ctx, vx, sc.attackerY - 12, 48 * easeOut(s.phaseProgress) + 16, 12, 0, 3.0, p.primary, 0.78 * inten);
    for (let i = 0; i < 4; i++) {
      const ox = (i - 1.5) * 18;
      fillRibbon(ctx, vx + ox, vy + 52, vx + ox * 0.6, vy - 56, 4.2, ox * 0.25, i % 2 === 0 ? p.primary : p.hot, 0.72 * inten);
    }
  } else if (s.stage === 'apex') {
    // 540 corkscrew Izuna spiral ribbons & orbiting kunai glints
    const rot = s.phaseEased * Math.PI * 3.0 * f;
    for (let i = 0; i < 3; i++) {
      const rOff = rot + (i * TAU) / 3;
      strokeEllipse(ctx, vx, vy + (i - 1) * 26, 46 - i * 4, 15, rOff * 0.2, 3.0, i === 1 ? p.hot : p.primary, 0.8 * inten);
      const kx = vx + Math.cos(rOff) * 48;
      const ky = vy + (i - 1) * 24 + Math.sin(rOff) * 16;
      fillDiamond(ctx, kx, ky, 9, 3.2, rOff, p.secondary, 0.88 * inten);
    }
  } else {
    // Smoke-bomb crater slam: billowing smoke ring + emerald/indigo burst
    const gy = sc.attackerY;
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU;
      const dist = 22 + 54 * easeOut(s.phaseProgress);
      fillDisc(ctx, vx + Math.cos(ang) * dist, gy - 6 + Math.sin(ang) * dist * 0.25, 16 + 10 * (1 - s.phaseProgress * 0.4), p.shadow, 0.72 * inten);
    }
    ctx.globalCompositeOperation = 'lighter';
    drawGroundWave(ctx, vx, gy + 2, 34 + 82 * easeOut(s.phaseProgress), 16, 3.6, p, 0.88 * inten);
    fillStar(ctx, vx, gy - 10, 10, 34 + 16 * s.phaseEased, 6, s.phaseEased * 1.2, p.hot, 0.82 * inten);
  }
}

function drawRajaFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY;
  const inten = Math.max(0.4, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Thai plum clinch spark grip around victim shoulders/neck
    const gx = vx - f * 8;
    const gy = vy - 106;
    strokeRing(ctx, gx, gy, 18 + 10 * s.phaseEased, 2.8, p.primary, 0.78 * inten);
    fillStar(ctx, gx, gy, 5, 16, 4, Math.PI * 0.25, p.hot, 0.84 * inten);
  } else if (s.stage === 'setup') {
    // Dual fiery Muay Thai knee shock-cones driving upward into midsection
    const kx = ax + f * 22;
    const ky = ay - 44;
    const ang = Math.atan2(vy - 82 - ky, vx - kx);
    fillCone(ctx, kx, ky, ang, 62 + 34 * s.phaseEased, 24, p.primary, 0.76 * inten);
    fillCone(ctx, kx, ky, ang, 46 + 24 * s.phaseEased, 13, p.hot, 0.88 * inten);
    strokeRing(ctx, vx - f * 4, vy - 78, 16 + 24 * easeOut(s.phaseProgress), 2.6, p.secondary, 0.78 * inten);
  } else if (s.stage === 'apex') {
    // Blazing sweeping elbow crescent smear arc
    const cx = ax + f * 20;
    const cy = ay - 96;
    strokeEllipse(ctx, cx, cy, 56, 34, -f * 0.35, 6.5, p.primary, 0.82 * inten, -Math.PI * 0.65, Math.PI * 0.45);
    strokeEllipse(ctx, cx, cy, 52, 30, -f * 0.35, 2.8, p.hot, 0.9 * inten, -Math.PI * 0.55, Math.PI * 0.35);
    fillStar(ctx, vx, vy - 92, 7, 24, 6, s.phaseEased * 1.6, p.secondary, 0.84 * inten);
  } else {
    // Elbow sweep throw ribbon + tiger-ring ground slam
    const gy = sc.attackerY;
    fillRibbon(ctx, ax + f * 18, ay - 118, vx, gy - 6, 14, f * 28, p.primary, 0.82 * inten);
    fillRibbon(ctx, ax + f * 18, ay - 118, vx, gy - 6, 5.5, f * 22, p.hot, 0.88 * inten);
    drawGroundWave(ctx, vx, gy + 2, 32 + 80 * easeOut(s.phaseProgress), 15, 3.6, p, 0.88 * inten);
  }
}

function drawVoltFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY - 88;
  const vx = sc.victimX;
  const vy = sc.victimY - 88;
  const inten = Math.max(0.45, s.vfxIntensity);
  const seedBase = sc.calm ? s.phaseIndex * 37 : Math.floor(sc.tick * 0.5) * 19 + s.phaseIndex * 7;

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Point-to-point jagged lightning tether bolts between Volt and victim
    strokeBolt(ctx, ax + f * 14, ay - 12, vx, vy - 12, 6, 12, seedBase + 1, 3.0, p.primary, 0.86 * inten);
    strokeBolt(ctx, ax + f * 14, ay + 12, vx, vy + 12, 6, 10, seedBase + 13, 2.0, p.hot, 0.88 * inten);
    strokeRing(ctx, vx, vy, 28, 2.2, p.secondary, 0.72 * inten);
  } else if (s.stage === 'setup') {
    // High-voltage lift: rotating coil rings + crackling discharge across victim
    strokeEllipse(ctx, vx, vy, 44, 15, 0.35, 3.0, p.primary, 0.84 * inten);
    strokeEllipse(ctx, vx, vy, 44, 15, -0.35, 2.4, p.secondary, 0.78 * inten);
    strokeBolt(ctx, ax, ay, vx, vy - 18, 7, 16, seedBase + 3, 3.2, p.primary, 0.88 * inten);
    strokeBolt(ctx, vx - 28, vy - 24, vx + 28, vy + 24, 6, 14, seedBase + 9, 2.2, p.hot, 0.9 * inten);
  } else if (s.stage === 'apex') {
    // Spinning 270° lightning suplex plasma ribbon + radial bolts
    const cx = (ax + vx) * 0.5;
    const cy = (ay + vy) * 0.5;
    const rot = s.phaseEased * Math.PI * 1.8 * f;
    strokeEllipse(ctx, cx, cy, 66, 36, rot, 4.5, p.primary, 0.82 * inten, 0, Math.PI * 1.45);
    strokeEllipse(ctx, cx, cy, 60, 32, rot, 2.2, p.hot, 0.9 * inten, 0.1, Math.PI * 1.35);
    for (let i = 0; i < 3; i++) {
      const a = rot + (i * TAU) / 3;
      strokeBolt(ctx, cx, cy, cx + Math.cos(a) * 68, cy + Math.sin(a) * 52, 5, 13, seedBase + i * 11, 2.4, i === 0 ? p.hot : p.secondary, 0.86 * inten);
    }
  } else {
    // High-voltage floor discharge slam
    const gy = sc.attackerY;
    const waveR = 36 + 88 * easeOut(s.phaseProgress);
    drawGroundWave(ctx, vx, gy + 2, waveR, 16, 3.8, p, 0.9 * inten);
    fillStar(ctx, vx, gy - 10, 12, 38 + 18 * s.phaseEased, 8, s.phaseEased, p.hot, 0.88 * inten);
    for (let i = 0; i < 4; i++) {
      const ang = -Math.PI * 0.12 - (i / 3) * Math.PI * 0.76;
      const len = 46 + 48 * s.phaseEased;
      strokeBolt(ctx, vx, gy - 6, vx + Math.cos(ang) * len, gy - 6 + Math.sin(ang) * len * 0.75, 6, 14, seedBase + i * 23, 2.6, i % 2 === 0 ? p.primary : p.hot, 0.88 * inten);
    }
  }
}

function drawHanaFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY - 88;
  const inten = Math.max(0.4, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Icy naginata hook sweep ribbon
    fillRibbon(ctx, ax + f * 6, ay - 76, vx + f * 18, vy + 8, 9, -f * 22, p.primary, 0.78 * inten);
    fillRibbon(ctx, ax + f * 6, ay - 76, vx + f * 18, vy + 8, 3.5, -f * 18, p.hot, 0.86 * inten);
    fillDiamond(ctx, vx, vy, 10, 18, 0, p.hot, 0.74 * inten);
  } else if (s.stage === 'setup') {
    // Faceted frost-crystal cage encasing victim
    const cageR = 44 - 6 * s.phaseEased;
    strokePolygon(ctx, vx, vy, cageR, 6, Math.PI / 6, 3.2, p.primary, 0.86 * inten);
    strokePolygon(ctx, vx, vy, cageR * 0.72, 6, 0, 2.0, p.hot, 0.82 * inten);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      fillDiamond(ctx, vx + Math.cos(a) * cageR, vy + Math.sin(a) * cageR, 9, 4, a, i % 2 === 0 ? p.primary : p.secondary, 0.82 * inten);
    }
  } else if (s.stage === 'apex') {
    // Polearm vault crystalline arc ribbon + orbiting frost petals
    const arcR = 62 + 16 * s.phaseEased;
    strokeEllipse(ctx, ax + f * 18, ay - 104, arcR, arcR * 0.72, -f * 0.3, 5.2, p.primary, 0.8 * inten, Math.PI * 0.85, Math.PI * 2.1);
    strokeEllipse(ctx, ax + f * 18, ay - 104, arcR * 0.9, arcR * 0.64, -f * 0.3, 2.4, p.hot, 0.88 * inten, Math.PI * 0.95, Math.PI * 2.0);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (i / 4) * Math.PI;
      fillDiamond(ctx, vx + Math.cos(a) * 38, vy + Math.sin(a) * 30, 8, 3.5, a + 0.4, p.hot, 0.84 * inten);
    }
  } else {
    // Ice-shatter throw: explosive radiating faceted ice shards + glacial freeze ring
    const gy = sc.attackerY;
    drawGroundWave(ctx, vx, gy + 2, 32 + 84 * easeOut(s.phaseProgress), 15, 3.4, p, 0.86 * inten);
    for (let i = 0; i < 8; i++) {
      const ang = -Math.PI * 0.08 - (i / 7) * Math.PI * 0.84;
      const dist = 16 + 68 * easeOut(s.phaseProgress);
      fillDiamond(ctx, vx + Math.cos(ang) * dist, gy - 8 + Math.sin(ang) * dist * 0.85, 12, 4.5, ang, i % 2 === 0 ? p.primary : p.hot, (1 - s.phaseProgress * 0.35) * inten);
    }
  }
}

function drawRexxFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY - 88;
  const inten = Math.max(0.4, s.vfxIntensity);

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Pommel-hilt impact starburst & tight solar shock ring
    const hx = (ax + vx) * 0.5 + f * 6;
    const hy = vy - 4;
    fillStar(ctx, hx, hy, 6, 24 * easeOut(s.phaseProgress) + 8, 6, s.phaseProgress, p.hot, 0.88 * inten);
    strokeRing(ctx, hx, hy, 18 + 12 * s.phaseEased, 2.6, p.primary, 0.78 * inten);
  } else if (s.stage === 'setup') {
    // Glowing iaido draw-line telegraph + rising solar pop-up sparks
    const lineY = ay - 62;
    fillRibbon(ctx, ax - f * 26, lineY, vx + f * 58, lineY - 12, 5.5, 0, p.secondary, 0.86 * inten);
    fillRibbon(ctx, ax - f * 26, lineY, vx + f * 58, lineY - 12, 2.2, 0, p.hot, 0.92 * inten);
    fillStar(ctx, ax + f * 12, lineY, 4, 18, 4, 0, p.hot, 0.9 * inten);
  } else if (s.stage === 'apex') {
    // Blazing diagonal iaido slash-through ribbons cutting across victim
    fillRibbon(ctx, vx - f * 78, vy + 34, vx + f * 84, vy - 44, 16 * (1 - s.phaseEased * 0.25), -f * 14, p.primary, 0.88 * inten);
    fillRibbon(ctx, vx - f * 74, vy + 30, vx + f * 80, vy - 40, 7, -f * 10, p.hot, 0.94 * inten);
    fillRibbon(ctx, vx - f * 54, vy - 32, vx + f * 62, vy + 24, 6.5, f * 10, p.secondary, 0.78 * inten);
    fillStar(ctx, vx, vy, 9, 34, 4, -0.35 * f, p.hot, 0.92 * inten);
  } else {
    // Blazing solar flip crash + ember burst
    const gy = sc.attackerY;
    fillRibbon(ctx, vx - f * 40, gy - 118, vx, gy - 4, 13, f * 22, p.primary, 0.82 * inten);
    drawGroundWave(ctx, vx, gy + 2, 34 + 84 * easeOut(s.phaseProgress), 15, 3.6, p, 0.88 * inten);
    for (let i = 0; i < 7; i++) {
      const ang = -Math.PI * 0.1 - (i / 6) * Math.PI * 0.8;
      const dist = 20 + 62 * s.phaseEased;
      fillDiamond(ctx, vx + Math.cos(ang) * dist, gy - 6 + Math.sin(ang) * dist * 0.8, 7, 3.2, ang, i % 2 === 0 ? p.secondary : p.hot, 0.84 * inten);
    }
  }
}

function drawKuroganeFront(
  ctx: CanvasRenderingContext2D,
  s: ThrowAnimSample,
  sc: ThrowVfxScene,
): void {
  const p = sc.palette;
  const f = sc.facing;
  const ax = sc.attackerX + s.attackerOffsetX * f;
  const ay = sc.attackerY + s.attackerOffsetY;
  const vx = sc.victimX;
  const vy = sc.victimY - 94;
  const inten = Math.max(0.45, s.vfxIntensity);
  const seedBase = sc.calm ? s.phaseIndex * 43 : Math.floor(sc.tick * 0.5) * 29 + s.phaseIndex * 11;

  ctx.globalCompositeOperation = 'lighter';
  if (s.stage === 'clinch') {
    // Throat-grab crimson pressure ring + sharp horizontal visor eye-glint flare
    strokeRing(ctx, vx - f * 6, vy - 18, 18 + 12 * s.phaseEased, 3.0, p.primary, 0.84 * inten);
    const eyeX = ax + f * 12;
    const eyeY = ay - 146;
    fillRibbon(ctx, eyeX - 38, eyeY, eyeX + 38, eyeY, 3.2, 0, p.primary, 0.9 * inten);
    fillStar(ctx, eyeX, eyeY, 3, 14, 4, 0, p.hot, 0.92 * inten);
  } else if (s.stage === 'setup') {
    // Swirling obsidian & crimson constriction rings coiling around the dangling victim
    for (let i = 0; i < 3; i++) {
      const ry = vy - 22 + i * 22;
      strokeEllipse(ctx, vx, ry, 34 - i * 3, 10, f * 0.14, 3.2, i === 1 ? p.hot : p.primary, 0.82 * inten);
    }
    strokeBolt(ctx, ax + f * 22, ay - 118, vx, vy, 5, 10, seedBase + 5, 2.4, p.secondary, 0.78 * inten);
  } else if (s.stage === 'apex') {
    // Crimson energy crush sphere + jagged inward bolts
    const r = Math.max(16, 56 * (1 - s.phaseEased * 0.62));
    strokeRing(ctx, vx, vy, r, 4.0, p.primary, 0.9 * inten);
    strokeRing(ctx, vx, vy, r * 0.62, 2.4, p.hot, 0.88 * inten);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + s.phaseEased * 1.4;
      strokeBolt(ctx, vx + Math.cos(a) * (r + 28), vy + Math.sin(a) * (r + 28), vx, vy, 5, 12, seedBase + i * 17, 2.6, i % 2 === 0 ? p.primary : p.hot, 0.88 * inten);
    }
  } else {
    // Ruthless ground smash: dark crimson fissures + shockwave + bolts
    const gy = sc.attackerY;
    ctx.globalCompositeOperation = 'source-over';
    drawGroundCracks(ctx, vx, gy + 2, 7, 48 + 72 * easeOut(s.phaseProgress), 83, p, 0.88 * inten);
    ctx.globalCompositeOperation = 'lighter';
    drawGroundWave(ctx, vx, gy + 2, 38 + 96 * easeOut(s.phaseProgress), 18, 4.2, p, 0.92 * inten);
    fillStar(ctx, vx, gy - 12, 12, 42 + 18 * s.phaseEased, 8, s.phaseEased * 0.7, p.primary, 0.86 * inten);
    for (let i = 0; i < 3; i++) {
      const ang = -Math.PI * 0.2 - i * 0.95;
      strokeBolt(ctx, vx, gy - 8, vx + Math.cos(ang) * 74, gy - 8 + Math.sin(ang) * 62, 5, 14, seedBase + i * 31, 2.8, i === 1 ? p.hot : p.primary, 0.88 * inten);
    }
  }
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/**
 * Draws the back-layer throw VFX behind both fighters.
 * Zero ctx.filter, zero shadowBlur, zero per-frame allocations.
 */
export function drawThrowBackVfx(
  ctx: CanvasRenderingContext2D,
  sample: ThrowAnimSample,
  scene: ThrowVfxScene,
): void {
  if (!sample.active) return;
  ctx.save();
  switch (sample.style) {
    case 'kael_blaze':
      drawKaelBack(ctx, sample, scene);
      break;
    case 'yumi_hurricanrana':
      drawYumiBack(ctx, sample, scene);
      break;
    case 'gaius_powerbomb':
      drawGaiusBack(ctx, sample, scene);
      break;
    case 'nyx_grav':
      drawNyxBack(ctx, sample, scene);
      break;
    case 'kage_izuna':
      drawKageBack(ctx, sample, scene);
      break;
    case 'raja_clinch':
      drawRajaBack(ctx, sample, scene);
      break;
    case 'volt_suplex':
      drawVoltBack(ctx, sample, scene);
      break;
    case 'hana_frost':
      drawHanaBack(ctx, sample, scene);
      break;
    case 'rexx_iaido':
      drawRexxBack(ctx, sample, scene);
      break;
    case 'kurogane_crush':
      drawKuroganeBack(ctx, sample, scene);
      break;
  }
  ctx.restore();
}

/**
 * Draws the front-layer throw VFX in front of both fighters.
 * Zero ctx.filter, zero shadowBlur, zero per-frame allocations.
 */
export function drawThrowFrontVfx(
  ctx: CanvasRenderingContext2D,
  sample: ThrowAnimSample,
  scene: ThrowVfxScene,
): void {
  if (!sample.active) return;
  ctx.save();
  // Subtle stage-weighted energy anchor ring so every phase reads clearly even on bright stages
  const w = stageWeight(sample.stage);
  if (w > 0) {
    switch (sample.style) {
      case 'kael_blaze':
        drawKaelFront(ctx, sample, scene);
        break;
      case 'yumi_hurricanrana':
        drawYumiFront(ctx, sample, scene);
        break;
      case 'gaius_powerbomb':
        drawGaiusFront(ctx, sample, scene);
        break;
      case 'nyx_grav':
        drawNyxFront(ctx, sample, scene);
        break;
      case 'kage_izuna':
        drawKageFront(ctx, sample, scene);
        break;
      case 'raja_clinch':
        drawRajaFront(ctx, sample, scene);
        break;
      case 'volt_suplex':
        drawVoltFront(ctx, sample, scene);
        break;
      case 'hana_frost':
        drawHanaFront(ctx, sample, scene);
        break;
      case 'rexx_iaido':
        drawRexxFront(ctx, sample, scene);
        break;
      case 'kurogane_crush':
        drawKuroganeFront(ctx, sample, scene);
        break;
    }
  }
  ctx.restore();
}

/**
 * Draws the 14-frame post-slam residual crater, shockwave ellipses, and flying
 * fighter-themed debris/shards/embers/bolts that decay cleanly after slam release.
 */
export function drawThrowSlamResidualVfx(
  ctx: CanvasRenderingContext2D,
  fighterId: FighterId,
  slamX: number,
  slamY: number,
  facing: Facing,
  progress: number,
  palette: ThrowVfxPalette,
): void {
  if (!Number.isFinite(progress) || progress < 0 || progress >= 1) return;
  const p = clamp01(progress);
  const fade = 1 - p * p;
  const e = easeOut(p);

  ctx.save();

  // 1. Dark ground crater base & fissures (source-over for crisp ground grounding)
  const heavyCrater = fighterId === 'gaius' || fighterId === 'kurogane' || fighterId === 'volt';
  const crackCount = heavyCrater ? 8 : 5;
  const crackRadius = (heavyCrater ? 74 : 54) * (0.45 + 0.65 * e);
  fillEllipse(ctx, slamX, slamY + 2, crackRadius * 0.68, 12, 0, palette.shadow, 0.55 * fade);
  drawGroundCracks(ctx, slamX, slamY + 2, crackCount, crackRadius, fighterId.charCodeAt(0) * 13, palette, 0.78 * fade);

  // 2. Twin expanding additive shockwave ellipses
  ctx.globalCompositeOperation = 'lighter';
  const rx = (heavyCrater ? 54 : 42) + (heavyCrater ? 112 : 86) * e;
  const ry = 12 + 16 * e;
  drawGroundWave(ctx, slamX, slamY + 2, rx, ry, (heavyCrater ? 4.4 : 3.2) * (1 - p * 0.55), palette, 0.84 * fade);
  strokeEllipse(ctx, slamX, slamY + 2, rx * 0.62, ry * 0.62, 0, 2.2 * (1 - p * 0.5), palette.secondary, 0.68 * fade);

  // 3. Fighter-themed residual debris / shards / embers / bolts / smoke
  switch (fighterId) {
    case 'kael':
    case 'raja':
    case 'rexx': {
      // Rising blazing embers + fiery floor scar
      if (fighterId === 'rexx') {
        fillRibbon(ctx, slamX - facing * 64, slamY + 2, slamX + facing * 64, slamY - 4, 5 * fade, 0, palette.hot, 0.85 * fade);
      }
      for (let i = 0; i < 8; i++) {
        const ang = -Math.PI * 0.08 - (i / 7) * Math.PI * 0.84;
        const dist = 24 + 86 * e * (0.7 + hash(i * 11.3) * 0.45);
        fillDiamond(
          ctx,
          slamX + Math.cos(ang) * dist,
          slamY - 4 + Math.sin(ang) * dist * 0.85 - p * 18,
          5.5 * (1 - p * 0.4),
          9.5 * (1 - p * 0.4),
          ang,
          i % 2 === 0 ? palette.primary : palette.hot,
          0.86 * fade,
        );
      }
      break;
    }
    case 'yumi': {
      // Digital shatter diamonds + cyber grid floor flash
      strokePolygon(ctx, slamX, slamY + 2, rx * 0.82, 6, p * 0.9, 2.0, palette.primary, 0.72 * fade, 0.24);
      for (let i = 0; i < 8; i++) {
        const ang = -Math.PI * 0.1 - (i / 7) * Math.PI * 0.8;
        const dist = 22 + 82 * e;
        fillDiamond(ctx, slamX + Math.cos(ang) * dist, slamY - 6 + Math.sin(ang) * dist * 0.75, 8, 4, ang + p * 2, i % 2 === 0 ? palette.primary : palette.secondary, 0.84 * fade);
      }
      break;
    }
    case 'gaius': {
      // Tumbling magma-rimmed rubble chunks
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 8; i++) {
        const side = i < 4 ? -1 : 1;
        const spread = (24 + (i % 4) * 26) * (0.35 + e * 0.9);
        const lift = (58 + (i % 3) * 22) * Math.sin(p * Math.PI) + 6;
        const rxC = slamX + side * spread;
        const ryC = slamY - lift;
        fillDiamond(ctx, rxC, ryC, 8, 5.5, i + p * 4, palette.shadow, 0.9 * fade);
        fillDiamond(ctx, rxC, ryC, 4, 2.8, i + p * 4, palette.primary, 0.82 * fade);
      }
      break;
    }
    case 'nyx': {
      // Expanding astral hex-sigil & star motes
      strokePolygon(ctx, slamX, slamY + 2, rx * 0.88, 6, p * 1.4, 2.4, palette.primary, 0.82 * fade, 0.24);
      strokePolygon(ctx, slamX, slamY + 2, rx * 0.56, 3, -p * 2.1, 1.8, palette.secondary, 0.76 * fade, 0.24);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + p * 1.6;
        const dist = 22 + 64 * e;
        fillStar(ctx, slamX + Math.cos(ang) * dist, slamY - 10 - p * 34 + Math.sin(ang) * 14, 2.5, 8, 4, ang, palette.hot, 0.82 * fade);
      }
      break;
    }
    case 'kage': {
      // Billowing smoke-bomb clouds + fading ninja mist
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        const dist = 26 + 76 * e;
        fillDisc(ctx, slamX + Math.cos(ang) * dist, slamY - 8 - p * 22 + Math.sin(ang) * dist * 0.22, 18 * (1 + p * 0.35), palette.shadow, 0.66 * fade);
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI * 0.15 - (i / 4) * Math.PI * 0.7;
        const dist = 28 + 68 * e;
        fillDiamond(ctx, slamX + Math.cos(ang) * dist, slamY - 6 + Math.sin(ang) * dist * 0.7, 9, 3, ang, palette.primary, 0.78 * fade);
      }
      break;
    }
    case 'volt': {
      // Branching floor discharge lightning bolts
      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI * 0.1 - (i / 4) * Math.PI * 0.8;
        const len = 42 + 64 * e;
        strokeBolt(ctx, slamX, slamY - 4, slamX + Math.cos(ang) * len, slamY - 4 + Math.sin(ang) * len * 0.7, 5, 14, i * 29 + Math.floor(p * 6), 2.5, i % 2 === 0 ? palette.primary : palette.hot, 0.88 * fade);
      }
      break;
    }
    case 'hana': {
      // Shattering faceted ice shards & glacial crystal star
      strokePolygon(ctx, slamX, slamY + 2, rx * 0.78, 6, 0, 2.2, palette.hot, 0.78 * fade, 0.24);
      for (let i = 0; i < 8; i++) {
        const ang = -Math.PI * 0.08 - (i / 7) * Math.PI * 0.84;
        const dist = 24 + 88 * e;
        fillDiamond(ctx, slamX + Math.cos(ang) * dist, slamY - 6 + Math.sin(ang) * dist * 0.82, 11 * (1 - p * 0.3), 4.2, ang, i % 2 === 0 ? palette.primary : palette.hot, 0.88 * fade);
      }
      break;
    }
    case 'kurogane': {
      // Jagged crimson bolts + violent crimson energy spikes
      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI * 0.14 - (i / 4) * Math.PI * 0.72;
        const len = 52 + 72 * e;
        strokeBolt(ctx, slamX, slamY - 6, slamX + Math.cos(ang) * len, slamY - 6 + Math.sin(ang) * len * 0.75, 5, 13, i * 37 + 7, 2.8, i % 2 === 0 ? palette.primary : palette.hot, 0.9 * fade);
      }
      fillStar(ctx, slamX, slamY - 10, 10 * fade, 36 * (0.6 + 0.5 * e), 8, p * 0.8, palette.primary, 0.8 * fade);
      break;
    }
  }

  ctx.restore();
}
