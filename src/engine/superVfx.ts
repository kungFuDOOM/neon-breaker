// Bespoke super attack VFX painters (Canvas2D) driven by superAnim.ts samples.
//
// Every painter is deterministic in the sampled timeline (so effects freeze cleanly during
// hitstop for impact freeze-frames) and only uses `tick` for ambient shimmer. No per-frame
// allocations: colors are fixed hex strings combined with globalAlpha, dash patterns are
// module constants, and all geometry is computed inline. Zero shadowBlur / zero ctx.filter.
//
// Layering (see ArcadeRenderer.render):
//   back  -> after the stage + super-flash backdrop, behind fighters
//   front -> after fighters and projectiles
// Local painters run in fighter space: origin at the fighter's feet, +x = facing forward.

import type { FighterId } from './types';
import type { SuperAnimFrame, SuperChoreography, SuperPalette } from './superAnim';

export interface SuperVfxScene {
  /** Render animation tick (60Hz) for ambient shimmer only. */
  tick: number;
  fighterX: number;
  fighterY: number;
  /** World-space horizontal extents of the visible (ultrawide) arena. */
  boundsLeft: number;
  boundsWidth: number;
  /** World-space vertical extents to cover with full-screen fills. */
  boundsTop: number;
  boundsHeight: number;
  /** Combo-length scaling (comboIntensity.ts): whole-layer size multiplier (1 = base). */
  comboScale: number;
  /** Combo-length scaling: particle density multiplier (1 = base). */
  comboParticles: number;
  /** Combo-length scaling: finisher burst / payoff multiplier (1 = base). */
  comboFinisher: number;
  /** Combo tier 0..4 driving extra spectacle layers. */
  comboTier: number;
  /** Reduced-motion mode: slows strobing effects down to gentle fades. */
  calm: boolean;
}

/** Default (no-combo) scene scaling. */
export function createSuperVfxScene(): SuperVfxScene {
  return {
    tick: 0,
    fighterX: 0,
    fighterY: 0,
    boundsLeft: 0,
    boundsWidth: 960,
    boundsTop: -28,
    boundsHeight: 596,
    comboScale: 1,
    comboParticles: 1,
    comboFinisher: 1,
    comboTier: 0,
    calm: false,
  };
}

/** Reusable line segment for strike geometry queries. */
export interface SuperSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const TAU = Math.PI * 2;
const DASH_RETICLE: number[] = [10, 7];
const DASH_NONE: number[] = [];
const KANJI_FONT = 'bold 64px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "MS Mincho", serif';
const LABEL_FONT = 'bold italic 13px Impact, "Arial Narrow", sans-serif';

// Combo scaling for the painter currently running (set by the public entry points so the
// per-fighter painters need no extra parameters). Plain numbers: zero allocations.
let particleMul = 1;
let finisherMul = 1;
let comboTierNow = 0;

/** Particle count scaled by the live combo intensity (capped for 60 FPS). */
function pc(base: number): number {
  return Math.min(base * 2, Math.round(base * particleMul));
}

/** Finisher burst radius scaled by the live combo intensity. */
function burstR(c: SuperChoreography): number {
  return c.vfx.burstRadius * finisherMul;
}

function applyComboScene(scene: SuperVfxScene): void {
  particleMul = scene.comboParticles > 0 ? scene.comboParticles : 1;
  finisherMul = scene.comboFinisher > 0 ? scene.comboFinisher : 1;
  comboTierNow = scene.comboTier;
}

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOut(v: number): number {
  const u = clamp01(v);
  return 1 - (1 - u) * (1 - u);
}

/** Deterministic 0..1 hash. */
function hash(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function alpha(ctx: CanvasRenderingContext2D, a: number): boolean {
  if (a <= 0.01) return false;
  ctx.globalAlpha = a > 1 ? 1 : a;
  return true;
}

function fillDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a: number): void {
  if (r <= 0.5 || !alpha(ctx, a)) return;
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
  if (r <= 0.5 || w <= 0.1 || !alpha(ctx, a)) return;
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
  if (rx <= 0.5 || ry <= 0.5 || w <= 0.1 || !alpha(ctx, a)) return;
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
  if (rx <= 0.5 || ry <= 0.5 || !alpha(ctx, a)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fill();
}

/** Filled spiky burst star. */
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
  if (rOut <= 1 || !alpha(ctx, a)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  const n = points * 2;
  for (let i = 0; i < n; i++) {
    const ang = rot + (i / n) * TAU;
    const r = i % 2 === 0 ? rOut : rIn;
    const px = x + Math.cos(ang) * r;
    const py = y + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

/** Razor-thin tapered lens ribbon between two points (anime slash). */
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
  if (width <= 0.2 || !alpha(ctx, a)) return;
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

/** Shock cone: apex at (x, y), widening along `angle` with a rounded front. */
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
  if (len <= 1 || !alpha(ctx, a)) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const tx = x + c * len;
  const ty = y + s * len;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(tx - s * halfW, ty + c * halfW);
  ctx.quadraticCurveTo(tx + c * halfW * 0.9, ty + s * halfW * 0.9, tx + s * halfW, ty - c * halfW);
  ctx.closePath();
  ctx.fill();
}

/** Flame tongue rising from (x, baseY). */
function fillFlame(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  w: number,
  h: number,
  sway: number,
  color: string,
  a: number,
): void {
  if (h <= 1 || !alpha(ctx, a)) return;
  const hw = w * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - hw, baseY);
  ctx.quadraticCurveTo(x - hw * 1.1 + sway * 0.4, baseY - h * 0.55, x + sway, baseY - h);
  ctx.quadraticCurveTo(x + hw * 1.1 + sway * 0.4, baseY - h * 0.5, x + hw, baseY);
  ctx.closePath();
  ctx.fill();
}

/** Jagged lightning bolt between two points. */
function strokeBolt(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segs: number,
  amp: number,
  seed: number,
  color: string,
  w: number,
  a: number,
): void {
  if (!alpha(ctx, a)) return;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segs; i++) {
    const u = i / segs;
    const off = (hash(seed + i * 7.31) - 0.5) * 2 * amp;
    ctx.lineTo(x1 + dx * u + nx * off, y1 + dy * u + ny * off);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Thick crescent: outer arc a0->a1, inner arc from a center shifted back along the mid-angle. */
function fillCrescent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  thickness: number,
  a0: number,
  a1: number,
  color: string,
  a: number,
): void {
  if (r <= 2 || thickness <= 0.5 || !alpha(ctx, a)) return;
  const mid = (a0 + a1) * 0.5;
  const ox = Math.cos(mid) * thickness;
  const oy = Math.sin(mid) * thickness;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1, false);
  ctx.arc(cx - ox, cy - oy, r, a1, a0, true);
  ctx.closePath();
  ctx.fill();
}

function fillDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  wid: number,
  rot: number,
  color: string,
  a: number,
): void {
  if (!alpha(ctx, a)) return;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hl = len * 0.5;
  const hw = wid * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + c * hl, y + s * hl);
  ctx.lineTo(x - s * hw, y + c * hw);
  ctx.lineTo(x - c * hl, y - s * hl);
  ctx.lineTo(x + s * hw, y - c * hw);
  ctx.closePath();
  ctx.fill();
}

function fillShuriken(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  color: string,
  a: number,
): void {
  fillStar(ctx, x, y, r * 0.3, r, 4, rot, color, a);
}

function radialLines(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  count: number,
  rIn: number,
  rOut: number,
  rot: number,
  w: number,
  color: string,
  a: number,
  seed: number,
): void {
  if (!alpha(ctx, a)) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const ang = rot + (i / count) * TAU + (hash(seed + i) - 0.5) * 0.18;
    const r0 = rIn * (0.85 + hash(seed + i * 3.7) * 0.3);
    const r1 = rOut * (0.7 + hash(seed + i * 5.3) * 0.3);
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
  }
  ctx.stroke();
}

/** Rising ember particles in a column. */
function risingEmbers(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  spread: number,
  height: number,
  count: number,
  t: number,
  c1: string,
  c2: string,
  a: number,
  seed: number,
): void {
  if (!alpha(ctx, a)) return;
  for (let i = 0; i < count; i++) {
    const h0 = hash(seed + i);
    const speed = 3 + h0 * 5;
    const y = baseY - ((t * speed + h0 * height) % height);
    const x = cx + (hash(seed + i * 3.1) - 0.5) * spread * 2 + Math.sin(t * 0.2 + i) * 6;
    const life = 1 - (baseY - y) / height;
    const size = 2 + Math.round(hash(seed + i * 1.7) * 4);
    ctx.globalAlpha = a * (0.35 + life * 0.65);
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect(Math.round(x), Math.round(y), size, size);
  }
}

/** Radially flying particles (debris, shards, embers) from an impact. */
function radialDebris(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  count: number,
  dist: number,
  gravity: number,
  t: number,
  size: number,
  c1: string,
  c2: string,
  a: number,
  seed: number,
): void {
  if (!alpha(ctx, a)) return;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * TAU + hash(seed + i) * 0.6;
    const d = dist * (0.55 + hash(seed + i * 2.3) * 0.6);
    const x = cx + Math.cos(ang) * d;
    const y = cy + Math.sin(ang) * d + gravity * t * t;
    const s = size * (0.6 + hash(seed + i * 4.1) * 0.8);
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect(Math.round(x - s * 0.5), Math.round(y - s * 0.5), Math.ceil(s), Math.ceil(s));
  }
}

/** Age of a strike at the sampled timeline, or -1 when not visible. */
function strikeAge(sf: SuperAnimFrame, index: number): number {
  const st = sf.choreo?.strikes[index];
  if (!st) return -1;
  const age = sf.timeline - st.frame;
  return age >= 0 && age < st.life ? age : -1;
}

function inRange(sf: SuperAnimFrame, from: number, to: number): boolean {
  return sf.timeline >= from && sf.timeline < to;
}

function rangeT(sf: SuperAnimFrame, from: number, to: number): number {
  return clamp01((sf.timeline - from) / Math.max(1, to - from));
}

/** Continuous non-negative time across flash + move. */
function tt(sf: SuperAnimFrame): number {
  return sf.timeline + (sf.choreo ? sf.choreo.flashFrames : 0);
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/** Background super layer: domain darkening, world backdrops and behind-body effects. */
export function drawSuperBackVfx(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  scene: SuperVfxScene,
): void {
  const choreo = sf.choreo;
  if (!sf.active || !choreo) return;
  applyComboScene(scene);
  ctx.save();
  // Bevelled joins stop thick lightning bolts from sprouting long miter spikes at sharp kinks.
  ctx.lineJoin = 'bevel';

  // Domain darkening after the flash (the flash has its own darkened backdrop).
  if (sf.stage !== 'flash' && sf.darken > 0.01) {
    ctx.globalAlpha = Math.min(0.85, sf.darken * (0.7 + 0.05 * scene.comboTier));
    ctx.fillStyle = choreo.palette.shadow;
    ctx.fillRect(scene.boundsLeft, scene.boundsTop, scene.boundsWidth, scene.boundsHeight);
  }

  // Level-3 full-arena domain (inferno, cyber-grid, oni quake, starfield, moon, ring, storm).
  drawSuperArenaBack(ctx, sf, scene);
  if (sf.fighterId === 'kurogane') {
    drawKuroganeEclipseSky(ctx, sf, scene);
  }
  // Load-up vortex / vacuum ring / converging speedlines across the whole arena.
  drawLoadupWorld(ctx, sf, scene);

  ctx.translate(scene.fighterX, scene.fighterY);
  ctx.scale(sf.facing, 1);
  if (scene.comboScale !== 1) ctx.scale(scene.comboScale, scene.comboScale);
  ctx.globalCompositeOperation = 'lighter';
  drawLoadupBack(ctx, sf, choreo);
  switch (sf.fighterId) {
    case 'kael':
      kaelBack(ctx, sf, choreo);
      break;
    case 'yumi':
      yumiBack(ctx, sf, choreo);
      break;
    case 'gaius':
      gaiusBack(ctx, sf, choreo);
      break;
    case 'nyx':
      nyxBack(ctx, sf, choreo);
      break;
    case 'kage':
      kageBack(ctx, sf, choreo);
      break;
    case 'raja':
      rajaBack(ctx, sf, choreo);
      break;
    case 'kurogane':
      kuroganeBack(ctx, sf, choreo);
      break;
    case 'volt':
      voltBack(ctx, sf, choreo);
      break;
    case 'hana':
      hanaBack(ctx, sf, choreo);
      break;
    case 'rexx':
      rexxBack(ctx, sf, choreo);
      break;
  }
  ctx.restore();
}

/** Foreground super layer: strikes, slashes, beams, finishers. */
export function drawSuperFrontVfx(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  scene: SuperVfxScene,
): void {
  const choreo = sf.choreo;
  if (!sf.active || !choreo) return;
  applyComboScene(scene);
  ctx.save();
  ctx.lineJoin = 'bevel';
  ctx.save();
  ctx.translate(scene.fighterX, scene.fighterY);
  ctx.scale(sf.facing, 1);
  if (scene.comboScale !== 1) ctx.scale(scene.comboScale, scene.comboScale);
  ctx.globalCompositeOperation = 'lighter';
  switch (sf.fighterId) {
    case 'kael':
      kaelFront(ctx, sf, choreo);
      break;
    case 'yumi':
      yumiFront(ctx, sf, choreo, scene);
      break;
    case 'gaius':
      gaiusFront(ctx, sf, choreo);
      break;
    case 'nyx':
      nyxFront(ctx, sf, choreo);
      break;
    case 'kage':
      kageFront(ctx, sf, choreo);
      break;
    case 'raja':
      rajaFront(ctx, sf, choreo);
      break;
    case 'kurogane':
      kuroganeFront(ctx, sf, choreo);
      break;
    case 'volt':
      voltFront(ctx, sf, choreo);
      break;
    case 'hana':
      hanaFront(ctx, sf, choreo);
      break;
    case 'rexx':
      rexxFront(ctx, sf, choreo);
      break;
  }
  drawLoadupFront(ctx, sf, choreo);
  drawFinisherPayoff(ctx, sf, choreo);
  ctx.restore();
  // Screen-scale finisher payoffs (solar detonation, viewport cuts, shatter, pillar, beam).
  drawSuperArenaFront(ctx, sf, scene);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 1. KAEL — INFERNO METEOR
// ---------------------------------------------------------------------------

function kaelChakraRings(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  strength: number,
  front: boolean,
): void {
  const p = c.palette;
  const bx = sf.offsetX;
  const by = sf.offsetY - 112;
  // Back half = upper arc (PI..TAU), front half = lower arc (0..PI) for a 3D wrap.
  const a0 = front ? 0 : Math.PI;
  const a1 = front ? Math.PI : TAU;
  for (let r = 0; r < c.vfx.ringCount; r++) {
    const rx = (66 + r * 30) * (0.55 + 0.45 * strength);
    const ry = rx * 0.3;
    const ry0 = by + 34 - r * 30;
    const dir = r % 2 === 0 ? 1 : -1;
    strokeEllipse(ctx, bx, ry0, rx, ry, 0, 7, p.accent, 0.35 * strength, a0, a1);
    strokeEllipse(ctx, bx, ry0, rx, ry, 0, 3, r === 1 ? p.hot : p.primary, 0.85 * strength, a0, a1);
    for (let k = 0; k < 8; k++) {
      const ang = sf.spin * dir + (k * TAU) / 8;
      const sn = Math.sin(ang);
      if (front ? sn < 0 : sn >= 0) continue;
      fillDiamond(ctx, bx + Math.cos(ang) * rx, ry0 + sn * ry, 12, 6, ang, p.hot, 0.9 * strength);
    }
  }
}

function kaelBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY - 120;

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress * 0.7;
    // Solar flare disc + corona behind the head.
    fillDisc(ctx, bx, by - 40, 40 + 60 * k, p.accent, 0.2 * k);
    fillStar(ctx, bx, by - 40, 34 + 24 * k, 110 + 110 * k, 14, sf.spin * 0.35, p.secondary, 0.26 * k);
    fillDisc(ctx, bx, by - 40, 26 + 30 * k, p.primary, 0.32 * k);
    // Rising ember pillars.
    for (let i = 0; i < 7; i++) {
      const px = -132 + i * 44 + Math.sin(t * 0.3 + i) * 5;
      const flick = 0.85 + 0.15 * Math.sin(t * 0.55 + i * 1.7);
      const h = (110 + hash(i + 1) * 170) * k * flick;
      const sway = Math.sin(t * 0.4 + i) * 10;
      fillFlame(ctx, px, 6, 30, h, sway, p.accent, 0.42);
      fillFlame(ctx, px, 4, 16, h * 0.78, sway * 0.8, p.primary, 0.55);
      fillFlame(ctx, px, 2, 6, h * 0.5, sway * 0.6, p.hot, 0.6);
    }
    kaelChakraRings(ctx, sf, c, k, false);
    risingEmbers(ctx, bx, 0, 150, 300, pc(c.vfx.particleCount), t, p.primary, p.accent, 0.9 * k, 11);
  }

  // Scorching heat haze trail behind the rush.
  if (inRange(sf, 0, 30)) {
    const k = sf.timeline < 24 ? 1 : 1 - rangeT(sf, 24, 30);
    for (let i = 0; i < 6; i++) {
      const y = sf.offsetY - 196 + i * 30 + Math.sin(t + i) * 4;
      const len = 90 + hash(i + Math.floor(t / 2)) * 110;
      fillRibbon(ctx, bx - 10, y, bx - 10 - len, y + 6, 7, 0, i % 2 === 0 ? p.accent : p.primary, 0.42 * k);
    }
  }

  // Volcanic meteor column behind the uppercut.
  if (inRange(sf, 22, 34)) {
    const u = rangeT(sf, 22, 34);
    const k = 1 - u;
    const colX = bx + 26;
    fillRibbon(ctx, colX, 8, colX + 10, -320, 46 * k + 6, 0, p.accent, 0.4 * k);
    fillRibbon(ctx, colX, 4, colX + 10, -300, 26 * k + 4, 0, p.primary, 0.55 * k);
    fillRibbon(ctx, colX, 0, colX + 10, -280, 10 * k + 2, 0, p.hot, 0.75 * k);
    strokeEllipse(ctx, colX, 2, 70 + 90 * u, 14 + 12 * u, 0, 6 * k + 1, p.accent, 0.8 * k);
  }
}

function kaelFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress * 0.7;
    kaelChakraRings(ctx, sf, c, k, true);
    // Blazing fists.
    const flick = 0.85 + 0.15 * Math.sin(sf.timeline * 1.3);
    fillDisc(ctx, bx + 34, sf.offsetY - 138, 22 * k * flick, p.accent, 0.6);
    fillDisc(ctx, bx + 34, sf.offsetY - 138, 10 * k, p.hot, 0.9);
  }

  // Plasma-fist rush barrage: alternating left/right fiery shock-cones.
  for (let s = 0; s < 6; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const u = age / st.life;
    const fade = 1 - u;
    const ox = st.x + bx;
    const oy = st.y + sf.offsetY + st.side * 6;
    const len = st.reach * (0.55 + 0.45 * Math.sqrt(u));
    const ca = Math.cos(st.angle);
    const sa = Math.sin(st.angle);
    fillCone(ctx, ox, oy, st.angle, len, 40 * (0.6 + 0.4 * u), p.accent, 0.5 * fade);
    fillCone(ctx, ox, oy, st.angle, len * 0.86, 24, st.side > 0 ? p.primary : p.secondary, 0.75 * fade);
    fillCone(ctx, ox, oy, st.angle, len * 0.6, 9, p.hot, 0.95 * fade);
    for (let r = 0; r < 3; r++) {
      const d = len * (0.35 + r * 0.24);
      strokeEllipse(ctx, ox + ca * d, oy + sa * d, 6 + r * 3, 20 + r * 9, st.angle, 3, p.secondary, 0.7 * fade);
    }
    if (age < 2) {
      fillStar(ctx, ox + ca * len, oy + sa * len, 12, 46, 8, st.frame, p.hot, 0.95);
    }
  }

  // Spinning dragon-flame helix drill.
  if (inRange(sf, 18, 24)) {
    const u = rangeT(sf, 18, 24);
    const k = u < 0.75 ? 1 : 1 - (u - 0.75) * 4;
    const hx0 = bx + 40;
    const hy = sf.offsetY - 140;
    const L = 190 * (0.6 + 0.4 * easeOut(u * 2));
    fillRibbon(ctx, hx0, hy, hx0 + L, hy, 16, 0, p.hot, 0.55 * k);
    for (let strand = 0; strand < 2; strand++) {
      for (let i = 0; i <= 20; i++) {
        const v = i / 20;
        const ph = v * TAU * 2.6 - t * 1.1 + strand * Math.PI;
        const depth = Math.cos(ph);
        const r = (8 + 7 * (1 - v)) * (0.75 + 0.3 * depth);
        fillDisc(
          ctx,
          hx0 + v * L,
          hy + Math.sin(ph) * 30 * (1 - v * 0.35),
          r,
          strand === 0 ? p.accent : p.primary,
          (0.45 + 0.35 * depth) * k,
        );
      }
    }
    // Dragon head at the drill tip.
    const hxT = hx0 + L;
    fillCone(ctx, hxT + 34, hy, Math.PI, 58, 22, p.accent, 0.8 * k);
    fillCone(ctx, hxT + 30, hy, Math.PI, 46, 12, p.primary, 0.95 * k);
    fillCone(ctx, hxT - 4, hy - 12, -2.5, 34, 5, p.hot, 0.9 * k);
    fillCone(ctx, hxT - 4, hy + 12, 2.5, 34, 5, p.hot, 0.9 * k);
    fillDisc(ctx, hxT + 6, hy - 6, 4, p.hot, k);
  }

  // Volcanic meteor uppercut.
  if (inRange(sf, 22, 32)) {
    const u = rangeT(sf, 22, 32);
    const k = 1 - u;
    const cy = sf.offsetY - 110;
    const sweep = easeOut(u * 1.8);
    fillCrescent(ctx, bx, cy, 128, 40, 0.6 - 2.4 * sweep, 0.6, p.accent, 0.55 * k);
    fillCrescent(ctx, bx, cy, 120, 22, 0.5 - 2.3 * sweep, 0.5, p.primary, 0.8 * k);
    fillCrescent(ctx, bx, cy, 114, 8, 0.4 - 2.2 * sweep, 0.4, p.hot, 0.95 * k);
    const mx = bx + 30;
    const my = sf.offsetY - 238;
    fillCone(ctx, mx, my, Math.PI / 2, 190, 40, p.accent, 0.5 * k);
    fillCone(ctx, mx, my, Math.PI / 2, 150, 22, p.primary, 0.7 * k);
    fillDisc(ctx, mx, my, 50, p.accent, 0.45 * k);
    fillDisc(ctx, mx, my, 34, p.primary, 0.7 * k);
    fillDisc(ctx, mx, my, 18, p.hot, 0.95 * k);
  }

  // Blazing solar detonation burst.
  if (sf.burstActive) {
    const b = easeOut(sf.burst);
    const fade = 1 - sf.burst;
    const cx = 104;
    const cy = -176;
    const R = burstR(c) * (0.2 + 0.8 * b);
    fillDisc(ctx, cx, cy, R * 0.85, p.primary, 0.3 * fade);
    fillDisc(ctx, cx, cy, R * 0.5, p.hot, 0.55 * fade);
    fillStar(ctx, cx, cy, R * 0.45, R * 1.55, 16, sf.spin, p.secondary, 0.55 * fade);
    strokeRing(ctx, cx, cy, R, 12 * fade + 2, p.accent, 0.85 * fade);
    strokeRing(ctx, cx, cy, R * 1.25, 4, p.primary, 0.6 * fade);
    radialDebris(ctx, cx, cy, pc(c.vfx.particleCount), R * 1.2, 0.5, sf.burst * 10, 7, p.hot, p.accent, 0.9 * fade, 23);
  }
}

// ---------------------------------------------------------------------------
// 2. YUMI — CYBER TEMPEST
// ---------------------------------------------------------------------------

const YUMI_TX = 150;
const YUMI_TY = -128;

/**
 * Full-length local endpoints of Yumi's slash ribbon for strike `index` (start vertex -> end
 * vertex). The renderer places holographic ghost silhouettes on these vertices.
 */
export function yumiSlashSegment(sf: SuperAnimFrame, index: number, out: SuperSegment): SuperSegment {
  const st = sf.choreo?.strikes[index];
  if (!st) {
    out.x1 = out.y1 = out.x2 = out.y2 = 0;
    return out;
  }
  const half = st.reach * 0.75;
  const cx = YUMI_TX - 30 + sf.offsetX * 0.4;
  const ca = Math.cos(st.angle);
  const sa = Math.sin(st.angle);
  out.x1 = cx - ca * half;
  out.y1 = st.y - sa * half;
  out.x2 = cx + ca * half;
  out.y2 = st.y + sa * half;
  return out;
}

const yumiSeg: SuperSegment = { x1: 0, y1: 0, x2: 0, y2: 0 };

function yumiBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);

  // Digital rain behind the tempest.
  if (sf.stage !== 'flash' && sf.stage !== 'recovery') {
    if (alpha(ctx, 0.4)) {
      for (let i = 0; i < pc(c.vfx.particleCount); i++) {
        const x = -120 + hash(i + 3) * 460;
        const len = 40 + hash(i + 9) * 70;
        const y = ((t * 16 + hash(i + 5) * 420) % 420) - 400;
        ctx.fillStyle = i % 2 === 0 ? p.primary : p.secondary;
        ctx.fillRect(Math.round(x), Math.round(y), 2, Math.round(len));
      }
    }
    fillRibbon(ctx, -80, 0, 360, 0, 4, 0, p.primary, 0.55);
  }

  // Gathering ring before the sheathe-click, then the neon blossom shatter.
  if (inRange(sf, 36, 40)) {
    const u = rangeT(sf, 36, 40);
    strokeRing(ctx, YUMI_TX, YUMI_TY, 150 * (1 - u) + 20, 3, p.accent, 0.8 * u);
    strokeRing(ctx, YUMI_TX, YUMI_TY, 110 * (1 - u) + 12, 2, p.primary, 0.8 * u);
  }
  if (sf.burstActive) {
    const b = easeOut(sf.burst);
    const fade = 1 - sf.burst;
    const R = burstR(c) * (0.3 + 0.7 * b);
    for (let i = 0; i < 5; i++) {
      const ang = sf.spin + (i * TAU) / 5 - Math.PI / 2;
      const px = YUMI_TX + Math.cos(ang) * R * 0.5;
      const py = YUMI_TY + Math.sin(ang) * R * 0.5;
      fillEllipse(ctx, px, py, R * 0.5, R * 0.26, ang, p.accent, 0.42 * fade);
      fillEllipse(ctx, px, py, R * 0.36, R * 0.14, ang, p.hot, 0.5 * fade);
    }
    fillDisc(ctx, YUMI_TX, YUMI_TY, R * 0.24, p.hot, 0.8 * fade);
    strokeRing(ctx, YUMI_TX, YUMI_TY, R * 1.15, 6 * fade + 1, p.primary, 0.85 * fade);
  }
}

function yumiFront(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const p = c.palette;
  const t = tt(sf);

  // Electric-cyan holo-grid + kanji lock-on reticle over the opponent.
  if (sf.stage === 'flash') {
    const k = sf.charge;
    // Holo-grid lattice over the target zone.
    if (alpha(ctx, 0.2 * k)) {
      ctx.strokeStyle = p.primary;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let g = -5; g <= 5; g++) {
        const off = g * 24;
        ctx.moveTo(YUMI_TX + off, YUMI_TY - 120);
        ctx.lineTo(YUMI_TX + off, YUMI_TY + 120);
        ctx.moveTo(YUMI_TX - 120, YUMI_TY + off);
        ctx.lineTo(YUMI_TX + 120, YUMI_TY + off);
      }
      ctx.stroke();
    }
    const scanY = YUMI_TY - 120 + ((t * 11) % 240);
    fillRibbon(ctx, YUMI_TX - 130, scanY, YUMI_TX + 130, scanY, 3, 0, p.primary, 0.75 * k);

    // Shrinking lock-on reticle.
    const R = 130 - 78 * easeOut(k);
    strokeRing(ctx, YUMI_TX, YUMI_TY, R, 3, p.primary, 0.9 * k);
    ctx.setLineDash(DASH_RETICLE);
    ctx.lineDashOffset = -t * 3;
    strokeRing(ctx, YUMI_TX, YUMI_TY, R * 0.66, 2, p.secondary, 0.85 * k);
    ctx.setLineDash(DASH_NONE);
    if (alpha(ctx, 0.9 * k)) {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let q = 0; q < 4; q++) {
        const ang = sf.spin + (q * Math.PI) / 2 + Math.PI / 4;
        const cx = YUMI_TX + Math.cos(ang) * R * 1.12;
        const cy = YUMI_TY + Math.sin(ang) * R * 1.12;
        const a0 = ang + Math.PI * 0.75;
        const a1 = ang - Math.PI * 0.75;
        ctx.moveTo(cx + Math.cos(a0) * 16, cy + Math.sin(a0) * 16);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a1) * 16, cy + Math.sin(a1) * 16);
      }
      ctx.moveTo(YUMI_TX - R * 1.4, YUMI_TY);
      ctx.lineTo(YUMI_TX - R * 0.3, YUMI_TY);
      ctx.moveTo(YUMI_TX + R * 0.3, YUMI_TY);
      ctx.lineTo(YUMI_TX + R * 1.4, YUMI_TY);
      ctx.moveTo(YUMI_TX, YUMI_TY - R * 1.4);
      ctx.lineTo(YUMI_TX, YUMI_TY - R * 0.3);
      ctx.moveTo(YUMI_TX, YUMI_TY + R * 0.3);
      ctx.lineTo(YUMI_TX, YUMI_TY + R * 1.4);
      ctx.stroke();
    }

    // Kanji lock glyph + HUD label once the reticle locks (drawn un-mirrored).
    if (sf.timeline >= -42) {
      const lock = rangeT(sf, -42, -36);
      const blink = sf.phaseName === 'blade-glint' && scene.tick % 4 < 2 ? 1 : 0.8;
      ctx.save();
      ctx.translate(YUMI_TX, YUMI_TY);
      ctx.scale(sf.facing, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = KANJI_FONT;
      ctx.globalAlpha = 0.85 * lock * blink;
      ctx.fillStyle = p.secondary;
      ctx.fillText('斬', 3, 3);
      ctx.fillStyle = p.hot;
      ctx.fillText('斬', 0, 0);
      ctx.font = LABEL_FONT;
      ctx.fillStyle = p.primary;
      ctx.fillText('TARGET LOCKED', 0, R + 28);
      ctx.restore();
    }
  }


  // Flashing blade glint along the sheathed edge.
  if (sf.stage === 'flash') {
    const k = sf.charge;
    const gx = sf.offsetX + 36;
    const gy = sf.offsetY - 92;
    fillRibbon(ctx, gx - 60, gy + 10, gx + 70, gy - 12, 2.5, 0, p.primary, 0.7 * k);
    if (sf.phaseName === 'blade-glint') {
      const g = Math.sin(sf.phaseProgress * Math.PI);
      fillStar(ctx, gx, gy, 4, 18 + 60 * g, 4, Math.PI / 4, p.hot, 0.95);
      fillStar(ctx, gx, gy, 3, 12 + 34 * g, 4, 0, p.primary, 0.9);
      fillRibbon(ctx, gx - 240 * g, gy, gx + 240 * g, gy, 3, 0, p.hot, 0.8 * g);
    }
  }

  // Omnidirectional neon cross-slash ribbons.
  for (let s = 0; s < c.strikes.length; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const fin = s >= 4;
    const draw = clamp01((age + 1) / 2);
    const fade = age < 2 ? 1 : 1 - (age - 2) / Math.max(1, st.life - 2);
    const ca = Math.cos(st.angle);
    const sa = Math.sin(st.angle);
    const half = st.reach * 0.75;
    yumiSlashSegment(sf, s, yumiSeg);
    const x1 = yumiSeg.x1;
    const y1 = yumiSeg.y1;
    const x2 = x1 + (yumiSeg.x2 - x1) * draw;
    const y2 = y1 + (yumiSeg.y2 - y1) * draw;
    const w = fin ? 1.5 : 1;
    fillRibbon(ctx, x1, y1, x2, y2, 22 * w, 8 * st.side, p.secondary, 0.4 * fade);
    fillRibbon(ctx, x1, y1, x2, y2, 10 * w, 6 * st.side, p.primary, 0.85 * fade);
    fillRibbon(ctx, x1, y1, x2, y2, 3 * w, 4 * st.side, p.hot, fade);
    if (age < 2) {
      fillStar(ctx, x1, y1, 3, 26 * w, 4, st.angle, p.hot, 0.9);
      fillStar(ctx, x2, y2, 3, 34 * w, 4, st.angle + 0.4, p.hot, 0.9);
    }
    // Digital shards + sakura petals peeling off the cut.
    for (let i = 0; i < 7; i++) {
      const v = hash(st.frame * 13 + i);
      const drift = age * (2 + hash(i + st.frame) * 3);
      const px = x1 + ca * half * 2 * v - sa * drift * (i % 2 === 0 ? 1 : -1);
      const py = y1 + sa * half * 2 * v + ca * drift + age * 1.5;
      if (i % 3 === 0) {
        fillEllipse(ctx, px, py, 7, 3.5, t * 0.3 + i, p.accent, 0.85 * fade);
      } else if (alpha(ctx, 0.9 * fade)) {
        ctx.fillStyle = i % 2 === 0 ? p.primary : p.secondary;
        ctx.fillRect(Math.round(px), Math.round(py), 5, 5);
      }
    }
  }

  // Blossom-cross X intersection flare.
  const xAge = strikeAge(sf, 5);
  if (xAge >= 0) {
    const fade = 1 - xAge / c.strikes[5].life;
    const cx = YUMI_TX - 30 + sf.offsetX * 0.4;
    fillStar(ctx, cx, c.strikes[5].y, 10, 70, 6, sf.spin, p.hot, 0.8 * fade);
    strokeRing(ctx, cx, c.strikes[5].y, 40 + xAge * 10, 4, p.accent, 0.8 * fade);
  }

  // Sheathe click glint at the hip.
  if (inRange(sf, 39, 43)) {
    const u = rangeT(sf, 39, 43);
    fillStar(ctx, sf.offsetX - 8, sf.offsetY - 96, 3, 30 * (1 - u) + 6, 4, Math.PI / 4, p.hot, 1 - u);
  }

  // Shatter shards flying out of the blossom.
  if (sf.burstActive) {
    const fade = 1 - sf.burst;
    const d = burstR(c) * 1.6 * easeOut(sf.burst);
    for (let i = 0; i < pc(c.vfx.particleCount); i++) {
      const ang = (i / pc(c.vfx.particleCount)) * TAU + hash(i) * 0.5;
      const px = YUMI_TX + Math.cos(ang) * d * (0.6 + hash(i + 4) * 0.5);
      const py = YUMI_TY + Math.sin(ang) * d * (0.6 + hash(i + 4) * 0.5);
      if (i % 2 === 0) fillEllipse(ctx, px, py, 9, 4.5, ang + t * 0.2, p.accent, 0.9 * fade);
      else fillDiamond(ctx, px, py, 14, 6, ang, i % 4 === 1 ? p.primary : p.secondary, 0.9 * fade);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. GAIUS — EARTHSHAKER
// ---------------------------------------------------------------------------

const GAIUS_PILLARS = [118, 186, 254, 322] as const;

function gaiusFissureReach(sf: SuperAnimFrame, c: SuperChoreography): number {
  if (sf.timeline < 7) return 0;
  return 40 + (c.vfx.reach - 40) * easeOut(rangeT(sf, 7, 20));
}

function gaiusBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY;

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress * 0.6;
    // Iron-oni flame crown silhouette.
    for (let i = 0; i < 9; i++) {
      const v = i / 8;
      const fx = bx - 92 + v * 184;
      const arch = Math.sin(v * Math.PI);
      const h = (120 + 130 * arch) * k * (0.88 + 0.12 * Math.sin(t * 0.6 + i));
      fillFlame(ctx, fx, by - 20, 40, h, Math.sin(t * 0.35 + i) * 12, i % 2 === 0 ? p.primary : p.accent, 0.4);
      fillFlame(ctx, fx, by - 30, 16, h * 0.7, Math.sin(t * 0.35 + i) * 8, p.secondary, 0.35);
    }
    // Spectral oni horns.
    for (let s = -1; s <= 1; s += 2) {
      const hx = bx + s * 40;
      fillCone(ctx, hx, by - 210, -Math.PI / 2 + s * 0.45, 90 * k, 16, p.secondary, 0.65 * k);
      fillCone(ctx, hx, by - 210, -Math.PI / 2 + s * 0.45, 70 * k, 7, p.hot, 0.8 * k);
    }
    // Roar sound-wave arcs.
    for (let r = 0; r < 3; r++) {
      const rr = 24 + ((t * 9 + r * 34) % 100);
      strokeRing(ctx, bx + 24, by - 204, rr, 4, p.hot, 0.6 * k * (1 - rr / 124));
    }
    // Molten gauntlet superheat glow.
    for (let s = -1; s <= 1; s += 2) {
      fillDisc(ctx, bx + s * 34 + 18, by - 120, 34 * k, p.accent, 0.5);
      fillDisc(ctx, bx + s * 34 + 18, by - 120, 14 * k, p.hot, 0.8);
    }
  }

  // Seismic shock-rings rippling along the ground.
  if (sf.stage === 'flash' || inRange(sf, 0, 40)) {
    const k = sf.stage === 'flash' ? sf.charge : 1 - rangeT(sf, 30, 40);
    for (let r = 0; r < c.vfx.ringCount; r++) {
      const rr = 30 + ((t * 7 + r * 46) % 184);
      const ringA = (1 - rr / 214) * 0.85 * k;
      strokeEllipse(ctx, bx, 2, rr, rr * 0.2, 0, 5, r % 2 === 0 ? p.primary : p.secondary, ringA);
    }
  }

  // Superheated steam vents (opaque, source-over).
  if (sf.stage === 'flash' || inRange(sf, 0, 14)) {
    ctx.globalCompositeOperation = 'source-over';
    for (let s = -1; s <= 1; s += 2) {
      for (let i = 0; i < 6; i++) {
        const life = ((t * 4 + i * 22) % 132) / 132;
        const px = bx + s * (52 + life * 30) + Math.sin(t * 0.2 + i) * 6;
        const py = by - 110 - life * 150;
        fillDisc(ctx, px, py, 10 + life * 26, '#ece6e0', 0.2 * (1 - life));
      }
    }
    ctx.globalCompositeOperation = 'lighter';
  }

  // Molten magma fissure + erupting basalt pillars.
  const reach = gaiusFissureReach(sf, c);
  if (reach > 0 && sf.timeline < 44) {
    const k = 1 - rangeT(sf, 34, 44);
    const seed = 41;
    const segs = 14;
    for (let layer = 0; layer < 3; layer++) {
      const w = layer === 0 ? 14 : layer === 1 ? 6 : 2;
      const color = layer === 0 ? p.accent : layer === 1 ? p.secondary : p.hot;
      if (!alpha(ctx, (layer === 0 ? 0.55 : 0.9) * k)) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(40, 0);
      for (let i = 1; i <= segs; i++) {
        const x = 40 + (reach - 40) * (i / segs);
        ctx.lineTo(x, (hash(seed + i) - 0.5) * 10 + 2);
      }
      ctx.stroke();
    }
    for (let i = 0; i < GAIUS_PILLARS.length; i++) {
      const px = GAIUS_PILLARS[i];
      if (reach < px) continue;
      const appear = sf.timeline - (7 + ((px - 40) / (c.vfx.reach - 40)) * 8);
      const h = (150 + i * 26) * easeOut(appear / 4) * k;
      if (h < 2) continue;
      const w = 52 + i * 4;
      const lean = (i % 2 === 0 ? 1 : -1) * 8;
      // Molten eruption glow behind the column.
      fillFlame(ctx, px, 6, w * 1.7, h * 1.15, lean, p.accent, 0.4 * k);
      // Basalt column (opaque).
      ctx.globalCompositeOperation = 'source-over';
      if (alpha(ctx, 0.97 * k)) {
        ctx.fillStyle = '#2a1610';
        ctx.beginPath();
        ctx.moveTo(px - w * 0.5, 6);
        ctx.lineTo(px - w * 0.44 + lean, -h);
        ctx.lineTo(px - w * 0.08 + lean, -h - 16);
        ctx.lineTo(px + w * 0.42 + lean, -h + 6);
        ctx.lineTo(px + w * 0.5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#4a2a1c';
        ctx.beginPath();
        ctx.moveTo(px - w * 0.08 + lean, -h - 16);
        ctx.lineTo(px + w * 0.42 + lean, -h + 6);
        ctx.lineTo(px + w * 0.5, 6);
        ctx.lineTo(px + w * 0.1, 6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'lighter';
      // Glowing magma veins + cap.
      strokeBolt(ctx, px - 4, 2, px - 2 + lean, -h + 8, 6, 8, px, p.accent, 5, 0.9 * k);
      strokeBolt(ctx, px - 4, 2, px - 2 + lean, -h + 8, 6, 8, px, p.hot, 1.5, 0.95 * k);
      fillRibbon(ctx, px - w * 0.5, 4, px - w * 0.44 + lean, -h, 3, 0, p.secondary, 0.85 * k);
      fillDisc(ctx, px + lean * 0.5, -h - 6, 16, p.secondary, 0.55 * k);
      risingEmbers(ctx, px, -h, 22, 110, 5, t, p.secondary, p.accent, 0.85 * k, px);
    }
  }

  // Ground-shatter shockwave + flying slag.
  if (sf.timeline >= c.finisherFrame && sf.burst < 1) {
    const b = easeOut(sf.burst);
    const fade = 1 - sf.burst;
    const rx = burstR(c) * 2.2 * b + 40;
    strokeEllipse(ctx, bx + 40, 2, rx, rx * 0.16, 0, 12 * fade + 2, p.secondary, 0.85 * fade);
    strokeEllipse(ctx, bx + 40, 2, rx * 0.7, rx * 0.11, 0, 5, p.accent, 0.8 * fade);
    radialLines(ctx, bx + 40, 0, 12, 20, rx * 0.9, 0, 4, p.accent, 0.7 * fade, 77);
  }
}

function gaiusFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const bx = sf.offsetX;

  // Titan raise: fists blazing overhead.
  if (sf.phaseName === 'titan-raise') {
    const k = sf.phaseEased;
    fillDisc(ctx, bx + 4, sf.offsetY - 262, 40 * k, p.accent, 0.55);
    fillDisc(ctx, bx + 4, sf.offsetY - 262, 18 * k, p.hot, 0.9);
    risingEmbers(ctx, bx + 4, sf.offsetY - 250, 26, 90, 6, tt(sf), p.secondary, p.accent, 0.9 * k, 3);
  }

  // Colossal double-fist tectonic slam.
  for (let s = 0; s < 2; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const fade = 1 - age / st.life;
    const ox = bx + st.x;
    const oy = sf.offsetY + st.y - 40;
    fillCone(ctx, ox, oy - 60, st.angle, st.reach * 0.9, 50, p.accent, 0.45 * fade);
    fillCone(ctx, ox, oy - 40, st.angle, st.reach * 0.75, 26, p.primary, 0.7 * fade);
    fillStar(ctx, ox + 26, -4, 16, 90 * (0.6 + 0.4 * fade), 10, st.frame, p.hot, 0.85 * fade);
    fillEllipse(ctx, ox + 26, 0, 120 * (1.2 - fade * 0.4), 18, 0, p.secondary, 0.5 * fade);
  }

  // Titanic ironclad uppercut.
  const uAge = strikeAge(sf, 4);
  if (uAge >= 0) {
    const st = c.strikes[4];
    const u = uAge / st.life;
    const k = 1 - u;
    const cy = sf.offsetY - 112;
    const sweep = easeOut(u * 1.6);
    fillCrescent(ctx, bx, cy, 136, 46, 0.7 - 2.5 * sweep, 0.7, p.primary, 0.55 * k);
    fillCrescent(ctx, bx, cy, 128, 26, 0.6 - 2.4 * sweep, 0.6, p.accent, 0.75 * k);
    fillCrescent(ctx, bx, cy, 122, 9, 0.5 - 2.3 * sweep, 0.5, p.hot, 0.95 * k);
    const fx = bx + 30;
    const fy = sf.offsetY - 246;
    fillCone(ctx, fx, fy, Math.PI / 2, 170, 36, p.primary, 0.5 * k);
    fillDisc(ctx, fx, fy, 44, p.accent, 0.55 * k);
    fillDisc(ctx, fx, fy, 20, p.hot, 0.95 * k);
  }

  // Glowing slag embers raining down.
  if (sf.timeline >= c.finisherFrame && sf.timeline < c.finisherFrame + 22) {
    const age = sf.timeline - c.finisherFrame;
    const fade = 1 - age / 22;
    for (let i = 0; i < pc(c.vfx.particleCount); i++) {
      const ang = -Math.PI / 2 + (hash(i + 31) - 0.5) * 2.4;
      const sp = 7 + hash(i + 57) * 10;
      const px = bx + 50 + Math.cos(ang) * sp * age;
      const py = sf.offsetY - 150 + Math.sin(ang) * sp * age + 0.55 * age * age;
      if (py > 4) continue;
      const sz = 4 + Math.round(hash(i + 3) * 5);
      if (alpha(ctx, 0.95 * fade)) {
        ctx.fillStyle = i % 3 === 0 ? p.hot : i % 2 === 0 ? p.secondary : p.accent;
        ctx.fillRect(Math.round(px), Math.round(py), sz, sz);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. NYX — ORBITAL SINGULARITY
// ---------------------------------------------------------------------------

const NYX_RX = 170;
const NYX_RY = -132;

function nyxRiftOpen(sf: SuperAnimFrame): number {
  if (sf.timeline < 0) return 0;
  if (sf.timeline < 7) return easeOut(rangeT(sf, 0, 7));
  if (sf.timeline < 24) return 1;
  return 1 - rangeT(sf, 24, 30);
}

function nyxBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY - 140;

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress * 0.5;
    // Rotating arcane constellation geometry (hexagram + star chart).
    const R = 84 + 46 * k;
    const rot = sf.spin * 0.4;
    strokeRing(ctx, bx, by, R * 1.18, 2, p.primary, 0.7 * k);
    strokeRing(ctx, bx, by, R * 0.5, 1.5, p.secondary, 0.7 * k);
    if (alpha(ctx, 0.85 * k)) {
      ctx.strokeStyle = p.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let tri = 0; tri < 2; tri++) {
        for (let v = 0; v <= 3; v++) {
          const ang = rot + tri * (Math.PI / 3) + (v * TAU) / 3;
          const px = bx + Math.cos(ang) * R;
          const py = by + Math.sin(ang) * R;
          if (v === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.strokeStyle = p.secondary;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let tick = 0; tick < 24; tick++) {
        const ang = -rot * 0.5 + (tick * TAU) / 24;
        const r0 = R * 1.18;
        const r1 = R * (tick % 3 === 0 ? 1.32 : 1.24);
        ctx.moveTo(bx + Math.cos(ang) * r0, by + Math.sin(ang) * r0);
        ctx.lineTo(bx + Math.cos(ang) * r1, by + Math.sin(ang) * r1);
      }
      ctx.stroke();
    }
    for (let v = 0; v < 6; v++) {
      const ang = rot + (v * TAU) / 6;
      fillStar(ctx, bx + Math.cos(ang) * R, by + Math.sin(ang) * R, 2, 11, 4, 0, p.hot, 0.95 * k);
    }
    // Outer star-chart chain.
    if (alpha(ctx, 0.5 * k)) {
      ctx.strokeStyle = p.secondary;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let s = 0; s < 9; s++) {
        const ang = -rot * 0.6 + s * 0.72 + hash(s) * 0.3;
        const rr = R * (1.55 + hash(s + 7) * 0.45);
        const px = bx + Math.cos(ang) * rr;
        const py = by + Math.sin(ang) * rr * 0.8;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    for (let s = 0; s < 9; s++) {
      const ang = -rot * 0.6 + s * 0.72 + hash(s) * 0.3;
      const rr = R * (1.55 + hash(s + 7) * 0.45);
      fillDisc(ctx, bx + Math.cos(ang) * rr, by + Math.sin(ang) * rr * 0.8, 3, p.hot, 0.9 * k);
    }
    // Gravitational lensing warp rings.
    for (let r = 0; r < 3; r++) {
      const rx = 130 + r * 44;
      strokeEllipse(ctx, bx, by, rx, rx * 0.26, r * 0.55 + sf.spin * 0.15, 3 - r * 0.6, r % 2 === 0 ? p.secondary : p.primary, (0.55 - r * 0.12) * k);
    }
    // Astral lotus under the levitating feet.
    for (let l = 0; l < 8; l++) {
      const ang = (l * TAU) / 8 + sf.spin * 0.2;
      fillEllipse(ctx, Math.cos(ang) * 34, 2 + Math.sin(ang) * 8, 30, 7, ang, l % 2 === 0 ? p.primary : p.secondary, 0.45 * k);
    }
  }

  // Swirling dark-matter void rift.
  const open = nyxRiftOpen(sf);
  if (open > 0.02) {
    const H = 130 * open;
    const W = 46 * open;
    const wob = Math.sin(t * 0.7) * 6 * open;
    ctx.globalCompositeOperation = 'source-over';
    if (alpha(ctx, 0.95)) {
      ctx.fillStyle = p.shadow;
      ctx.beginPath();
      ctx.moveTo(NYX_RX, NYX_RY - H);
      ctx.quadraticCurveTo(NYX_RX + W + wob, NYX_RY, NYX_RX, NYX_RY + H);
      ctx.quadraticCurveTo(NYX_RX - W + wob, NYX_RY, NYX_RX, NYX_RY - H);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    if (alpha(ctx, 0.9)) {
      ctx.lineWidth = 5;
      ctx.strokeStyle = p.primary;
      ctx.beginPath();
      ctx.moveTo(NYX_RX, NYX_RY - H);
      ctx.quadraticCurveTo(NYX_RX + W + wob, NYX_RY, NYX_RX, NYX_RY + H);
      ctx.quadraticCurveTo(NYX_RX - W + wob, NYX_RY, NYX_RX, NYX_RY - H);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = p.secondary;
      ctx.stroke();
    }
    for (let r = 0; r < 3; r++) {
      const rx = (80 + r * 34) * open;
      const a0 = sf.spin * (1.5 + r * 0.4);
      strokeEllipse(ctx, NYX_RX, NYX_RY, rx, rx * 0.34, -0.35 + r * 0.25, 3, r === 1 ? p.secondary : p.primary, 0.7 * open, a0, a0 + 4.2);
    }
  }

  // Orbiting astral crystal blades converging on the rift.
  if (inRange(sf, 0, 10)) {
    const conv = sf.timeline < 7 ? 0 : easeOut(rangeT(sf, 7, 10));
    const radius = 150 * (1 - conv) + 6;
    for (let b = 0; b < c.vfx.ringCount; b++) {
      const ang = sf.spin * 2 + (b * TAU) / c.vfx.ringCount;
      const px = NYX_RX + Math.cos(ang) * radius;
      const py = NYX_RY + Math.sin(ang) * radius * 0.7;
      if (Math.sin(ang) >= 0) continue;
      fillDiamond(ctx, px, py, 40, 11, ang + Math.PI, p.primary, 0.75);
      fillDiamond(ctx, px, py, 26, 4, ang + Math.PI, p.hot, 0.9);
    }
  }
}

function nyxFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);

  // Front half of the crystal blade orbit.
  if (inRange(sf, 0, 10)) {
    const conv = sf.timeline < 7 ? 0 : easeOut(rangeT(sf, 7, 10));
    const radius = 150 * (1 - conv) + 6;
    for (let b = 0; b < c.vfx.ringCount; b++) {
      const ang = sf.spin * 2 + (b * TAU) / c.vfx.ringCount;
      if (Math.sin(ang) < 0) continue;
      const px = NYX_RX + Math.cos(ang) * radius;
      const py = NYX_RY + Math.sin(ang) * radius * 0.7;
      fillDiamond(ctx, px, py, 44, 12, ang + Math.PI, p.secondary, 0.8);
      fillDiamond(ctx, px, py, 28, 4, ang + Math.PI, p.hot, 0.95);
    }
    if (conv > 0.6) fillStar(ctx, NYX_RX, NYX_RY, 6, 60 * conv, 6, sf.spin, p.hot, 0.9);
  }

  // Colossal dimensional singularity beam.
  if (inRange(sf, 9, 24)) {
    const u = rangeT(sf, 9, 24);
    const grow = easeOut(clamp01((sf.timeline - 9 + 1) / 3));
    const tail = sf.timeline >= 21 ? 1 - rangeT(sf, 21, 24) : 1;
    const pulse = 0.9 + 0.1 * Math.sin(t * 1.6);
    const k = grow * tail;
    const ox = sf.offsetX + 46;
    const oy = sf.offsetY - 134;
    const L = c.vfx.reach * grow;
    const W = 96 * k * pulse;
    if (alpha(ctx, 0.3 * k)) {
      ctx.fillStyle = p.primary;
      ctx.fillRect(ox, oy - W * 0.5, L, W);
    }
    if (alpha(ctx, 0.55 * k)) {
      ctx.fillStyle = p.secondary;
      ctx.fillRect(ox, oy - W * 0.3, L, W * 0.6);
    }
    if (alpha(ctx, 0.95 * k)) {
      ctx.fillStyle = p.hot;
      ctx.fillRect(ox, oy - W * 0.11, L, W * 0.22);
    }
    fillDisc(ctx, ox, oy, W * 0.62, p.primary, 0.5 * k);
    fillDisc(ctx, ox, oy, W * 0.34, p.hot, 0.9 * k);
    // Starlight rings scrolling down the beam.
    for (let r = 0; r < 6; r++) {
      const rx = ox + ((t * 34 + r * 90) % Math.max(1, L));
      strokeEllipse(ctx, rx, oy, 9, W * 0.75, 0, 3, r % 2 === 0 ? p.hot : p.secondary, 0.75 * k);
    }
    for (let s = 0; s < 10; s++) {
      const sx = ox + hash(s + Math.floor(t / 2) * 3) * L;
      const sy = oy + (hash(s + 50 + Math.floor(t / 2)) - 0.5) * W * 1.6;
      fillStar(ctx, sx, sy, 1.5, 8, 4, 0, p.hot, 0.9 * k);
    }
    fillStar(ctx, ox + L, oy, 12, 50 * k + 10, 8, sf.spin * 2, p.hot, 0.7 * k * (1 - u * 0.5));
  }

  // Collapsing supernova shock-ring.
  if (sf.burstActive) {
    const b = sf.burst;
    const fade = 1 - b;
    const R = burstR(c);
    strokeRing(ctx, NYX_RX, NYX_RY, R * (1 - b) * (1 - b) + 6, 8 * fade + 2, p.hot, fade);
    strokeRing(ctx, NYX_RX, NYX_RY, R * 1.5 * easeOut(b), 14 * fade + 2, p.primary, 0.85 * fade);
    strokeRing(ctx, NYX_RX, NYX_RY, R * 1.2 * easeOut(b), 5, p.secondary, 0.85 * fade);
    fillStar(ctx, NYX_RX, NYX_RY, 10, R * (0.4 + 0.9 * b), 8, sf.spin, p.hot, 0.75 * fade);
    if (b < 0.3) fillDisc(ctx, NYX_RX, NYX_RY, R * 0.5, p.hot, 0.6 * (1 - b / 0.3));
    radialDebris(ctx, NYX_RX, NYX_RY, pc(c.vfx.particleCount), R * 1.6 * easeOut(b), 0, 0, 5, p.hot, p.secondary, 0.9 * fade, 91);
  }
}

// ---------------------------------------------------------------------------
// 5. KAGE — PHANTOM MIRAGE
// ---------------------------------------------------------------------------

/** Target point the phantom clones converge on (local, relative to the fighter). */
const KAGE_CLONE_TARGET_X = 70;
const KAGE_CLONE_TARGET_Y = -120;

/**
 * Local dash path (start -> end, through the target) of Kage's phantom clone for strike `index`.
 * Each clone strikes from a different angle; the renderer draws the clone sprites on this path.
 */
export function kageClonePath(sf: SuperAnimFrame, index: number, out: SuperSegment): SuperSegment {
  const st = sf.choreo?.strikes[index];
  if (!st) {
    out.x1 = out.y1 = out.x2 = out.y2 = 0;
    return out;
  }
  const half = st.reach * 0.6;
  const cx = KAGE_CLONE_TARGET_X + sf.offsetX * 0.3;
  const ca = Math.cos(st.angle);
  const sa = Math.sin(st.angle);
  out.x1 = cx - ca * half;
  out.y1 = KAGE_CLONE_TARGET_Y - sa * half;
  out.x2 = cx + ca * half;
  out.y2 = KAGE_CLONE_TARGET_Y + sa * half;
  return out;
}

const kageSeg: SuperSegment = { x1: 0, y1: 0, x2: 0, y2: 0 };

function kageTalismans(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  k: number,
  front: boolean,
): void {
  const p = c.palette;
  const t = tt(sf);
  const n = c.vfx.ringCount;
  for (let i = 0; i < n; i++) {
    const ang = sf.spin * 0.35 + (i * TAU) / n;
    const sn = Math.sin(ang);
    if (front ? sn < 0 : sn >= 0) continue;
    const x = sf.offsetX + Math.cos(ang) * 120;
    const y = sf.offsetY - 120 + sn * 44 + Math.sin(t * 0.3 + i) * 10;
    const flutter = Math.sin(t * 0.5 + i * 1.3) * 0.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(flutter);
    ctx.globalCompositeOperation = 'source-over';
    if (alpha(ctx, 0.9 * k)) {
      ctx.fillStyle = p.shadow;
      ctx.fillRect(-8, -22, 16, 44);
    }
    ctx.globalCompositeOperation = 'lighter';
    if (alpha(ctx, 0.95 * k)) {
      ctx.strokeStyle = i % 2 === 0 ? p.primary : p.secondary;
      ctx.lineWidth = 2;
      ctx.strokeRect(-8, -22, 16, 44);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(0, 16);
      ctx.moveTo(-5, -8);
      ctx.lineTo(5, -8);
      ctx.moveTo(-5, 2);
      ctx.lineTo(5, 6);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function kageBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);

  // Emerald-violet smoke clouds.
  if (sf.stage === 'flash' || sf.phaseName === 'vanish') {
    const k = sf.stage === 'flash' ? sf.charge : 1;
    const burst = sf.phaseName === 'smoke-burst' ? sf.phaseEased : sf.phaseName === 'vanish' ? 1 : 0;
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * TAU + hash(i) * 0.6;
      const d = 30 + 60 * burst + hash(i + 2) * 30;
      const px = sf.offsetX + Math.cos(ang) * d * 1.3;
      const py = -70 + Math.sin(ang) * d * 0.7 - t * 0.4 * hash(i + 5);
      fillDisc(ctx, px, py, (26 + hash(i + 8) * 26) * (0.6 + 0.6 * burst + 0.3 * k), i % 2 === 0 ? '#0d4a32' : '#241f66', 0.42 * (1 - burst * 0.4));
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + t * 0.05;
      strokeEllipse(ctx, sf.offsetX + Math.cos(ang) * 40, -90 + Math.sin(ang) * 30, 34 + 40 * burst, 16 + 18 * burst, ang, 2, i % 2 === 0 ? p.primary : p.secondary, 0.5 * k);
    }
  }

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    kageTalismans(ctx, sf, c, sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress, false);
  }

  // Eclipse moon rising behind the finisher.
  if (sf.timeline >= 24 && sf.timeline < 46) {
    const k = sf.timeline < 28 ? rangeT(sf, 24, 28) : 1 - rangeT(sf, 36, 46);
    const mx = 120;
    const my = -300;
    const R = 96;
    fillDisc(ctx, mx, my, R * 1.4, p.secondary, 0.16 * k);
    fillDisc(ctx, mx, my, R, p.accent, 0.35 * k);
    ctx.globalCompositeOperation = 'source-over';
    fillDisc(ctx, mx - 26, my - 10, R * 0.95, p.shadow, 0.95 * k);
    ctx.globalCompositeOperation = 'lighter';
    strokeRing(ctx, mx, my, R * 1.08, 3, p.primary, 0.7 * k);
  }

  // Back half of the shuriken vortex storm.
  if (inRange(sf, 15, 29)) kageVortex(ctx, sf, c, false);
}

function kageVortex(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography, front: boolean): void {
  const p = c.palette;
  const t = tt(sf);
  const k = sf.timeline < 17 ? rangeT(sf, 15, 17) : 1 - rangeT(sf, 26, 29);
  const cx = KAGE_CLONE_TARGET_X + sf.offsetX * 0.3;
  const cy = KAGE_CLONE_TARGET_Y;
  if (!front) {
    for (let r = 0; r < 3; r++) {
      const a0 = sf.spin * 1.2 + r * 2.1;
      strokeEllipse(ctx, cx, cy, 70 + r * 28, 30 + r * 10, -0.2, 3, r % 2 === 0 ? p.primary : p.secondary, 0.55 * k, a0, a0 + 3.6);
    }
  }
  const n = pc(c.vfx.particleCount);
  for (let i = 0; i < n; i++) {
    const ang = sf.spin * 1.4 + (i * TAU) / n;
    const sn = Math.sin(ang);
    if (front ? sn < 0 : sn >= 0) continue;
    const rr = 100 + Math.sin(t * 0.4 + i) * 18;
    const px = cx + Math.cos(ang) * rr;
    const py = cy + sn * rr * 0.42;
    if (i % 3 === 0) {
      fillDiamond(ctx, px, py, 30, 5, ang + Math.PI / 2, p.accent, 0.9 * k);
    } else {
      fillShuriken(ctx, px, py, 13, t * 0.9 + i, i % 2 === 0 ? p.primary : p.secondary, 0.9 * k);
      fillDisc(ctx, px, py, 3, p.hot, 0.9 * k);
    }
  }
}

function kageFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;

  // Kuji-in: the nine-cut grid sealing in front of the hand sign.
  if (sf.phaseName === 'kuji-in-seal' || sf.phaseName === 'shadow-domain' || sf.phaseName === 'smoke-burst') {
    const cuts = sf.phaseName === 'kuji-in-seal' ? Math.floor(sf.phaseProgress * 12) : 9;
    const fade = sf.phaseName === 'smoke-burst' ? 1 - sf.phaseProgress : 1;
    const gx = sf.offsetX + 56;
    const gy = sf.offsetY - 134;
    const S = 56;
    for (let i = 0; i < Math.min(9, cuts); i++) {
      const horizontal = i % 2 === 0;
      const lane = horizontal ? i / 2 : (i - 1) / 2;
      const off = -S + (lane * 2 * S) / (horizontal ? 4 : 3);
      const x1 = horizontal ? gx - S : gx + off;
      const y1 = horizontal ? gy + off : gy - S;
      const x2 = horizontal ? gx + S : gx + off;
      const y2 = horizontal ? gy + off : gy + S;
      fillRibbon(ctx, x1, y1, x2, y2, 5, 0, p.primary, 0.7 * fade);
      fillRibbon(ctx, x1, y1, x2, y2, 1.6, 0, p.hot, 0.95 * fade);
    }
    fillStar(ctx, sf.offsetX + 24, sf.offsetY - 140, 3, 22 * sf.charge, 4, 0, p.hot, 0.9 * fade);
  }

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    kageTalismans(ctx, sf, c, sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress, true);
  }

  // Shadow-clone slash streaks (clones themselves are drawn by the renderer).
  for (let s = 0; s < 4; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const fade = 1 - age / st.life;
    kageClonePath(sf, s, kageSeg);
    const cx = (kageSeg.x1 + kageSeg.x2) * 0.5;
    const cy = (kageSeg.y1 + kageSeg.y2) * 0.5;
    fillRibbon(ctx, kageSeg.x1, kageSeg.y1, kageSeg.x2, kageSeg.y2, 16, 10 * st.side, s % 2 === 0 ? p.primary : p.secondary, 0.55 * fade);
    fillRibbon(ctx, kageSeg.x1, kageSeg.y1, kageSeg.x2, kageSeg.y2, 3, 6 * st.side, p.hot, 0.95 * fade);
    if (age < 2) fillStar(ctx, cx, cy, 6, 48, 6, st.angle, p.hot, 0.85);
  }

  if (inRange(sf, 15, 29)) kageVortex(ctx, sf, c, true);

  // Emerald-indigo crescent moon eclipse finisher slash.
  if (inRange(sf, 28, 40)) {
    const u = rangeT(sf, 28, 40);
    const k = u < 0.2 ? 1 : 1 - (u - 0.2) / 0.8;
    const sweep = easeOut(u * 2.5);
    const cx = sf.offsetX + 30;
    const cy = sf.offsetY - 132;
    const R = c.vfx.reach * 0.68;
    fillCrescent(ctx, cx, cy, R, 70, -1.45, -1.45 + 2.9 * sweep, p.secondary, 0.55 * k);
    fillCrescent(ctx, cx, cy, R - 6, 40, -1.4, -1.4 + 2.8 * sweep, p.primary, 0.8 * k);
    fillCrescent(ctx, cx, cy, R - 10, 12, -1.35, -1.35 + 2.7 * sweep, p.hot, 0.95 * k);
    radialDebris(ctx, cx + R * 0.6, cy, pc(c.vfx.particleCount), 90 + u * 120, 0.2, u * 12, 5, p.accent, p.secondary, 0.85 * k, 61);
  }
}

// ---------------------------------------------------------------------------
// 6. RAJA — EMPEROR'S NINE-LIMB FURY
// ---------------------------------------------------------------------------

/** Stylized spectral tiger head (front view). `jaw` 0..1 opens the roaring mouth. */
function drawTigerHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  p: SuperPalette,
  a: number,
  jaw: number,
): void {
  if (!alpha(ctx, a)) return;
  // Mane / head mass.
  fillStar(ctx, x, y, 62 * s, 92 * s, 11, -Math.PI / 2, p.secondary, 0.35 * a);
  fillEllipse(ctx, x, y, 66 * s, 58 * s, 0, p.primary, 0.42 * a);
  // Ears.
  fillCone(ctx, x - 44 * s, y - 34 * s, -2.2, 40 * s, 16 * s, p.primary, 0.6 * a);
  fillCone(ctx, x + 44 * s, y - 34 * s, -0.94, 40 * s, 16 * s, p.primary, 0.6 * a);
  // Forehead stripes.
  if (alpha(ctx, 0.8 * a)) {
    ctx.strokeStyle = p.secondary;
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(x, y - 52 * s);
    ctx.lineTo(x, y - 26 * s);
    ctx.moveTo(x - 22 * s, y - 48 * s);
    ctx.lineTo(x - 12 * s, y - 24 * s);
    ctx.moveTo(x + 22 * s, y - 48 * s);
    ctx.lineTo(x + 12 * s, y - 24 * s);
    ctx.moveTo(x - 62 * s, y - 6 * s);
    ctx.lineTo(x - 36 * s, y + 2 * s);
    ctx.moveTo(x + 62 * s, y - 6 * s);
    ctx.lineTo(x + 36 * s, y + 2 * s);
    ctx.stroke();
  }
  // Blazing eyes.
  fillDiamond(ctx, x - 22 * s, y - 10 * s, 26 * s, 9 * s, 0.35, p.hot, a);
  fillDiamond(ctx, x + 22 * s, y - 10 * s, 26 * s, 9 * s, -0.35, p.hot, a);
  // Muzzle + roaring jaw with fangs.
  const mouthY = y + 22 * s;
  const open = 6 + 30 * jaw;
  fillEllipse(ctx, x, mouthY + open * 0.5 * s, 26 * s, (8 + open * 0.6) * s, 0, p.secondary, 0.6 * a);
  for (let f = -1; f <= 1; f += 2) {
    fillCone(ctx, x + f * 14 * s, mouthY - 2 * s, Math.PI / 2, (18 + 10 * jaw) * s, 5 * s, p.hot, a);
    fillCone(ctx, x + f * 12 * s, mouthY + open * s, -Math.PI / 2, (14 + 8 * jaw) * s, 4 * s, p.hot, a);
  }
}

function rajaBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;

  // Spectral golden-crimson tiger silhouette.
  if (sf.timeline < 28) {
    const k = sf.stage === 'flash' ? sf.charge : 0.4 * (1 - rangeT(sf, 0, 28)) + 0.15;
    drawTigerHead(ctx, bx - 4, sf.offsetY - 238, 1.2 + 0.4 * k, p, 0.9 * k, sf.stage === 'flash' ? sf.charge * 0.6 : 0.2);
  }

  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1 - sf.phaseProgress * 0.5;
    // Wai Kru ritual ring.
    strokeEllipse(ctx, bx, 2, 112, 22, 0, 4, p.primary, 0.75 * k);
    for (let i = 0; i < 8; i++) {
      const ang = sf.spin * 0.25 + (i * TAU) / 8;
      fillDiamond(ctx, bx + Math.cos(ang) * 112, 2 + Math.sin(ang) * 22, 14, 6, ang, p.accent, 0.9 * k);
    }
    // Aura flames licking up the body.
    for (let i = 0; i < 7; i++) {
      const ph = t * 0.32 + i * 1.1;
      const fx = bx - 48 + i * 16 + Math.sin(ph) * 5;
      const h = (90 + (i % 3) * 40 + Math.sin(ph * 1.4) * 20) * k;
      fillFlame(ctx, fx, -6, 22, h, Math.sin(ph) * 8, i % 2 === 0 ? p.primary : p.secondary, 0.5);
      fillFlame(ctx, fx, -10, 8, h * 0.6, Math.sin(ph) * 6, p.accent, 0.55);
    }
  }

  // Mongkol headband flames streaming behind the head.
  if (sf.stage !== 'recovery') {
    const k = sf.stage === 'flash' ? sf.charge : 1;
    const hx = bx - 10;
    const hy = sf.offsetY - 214;
    for (let i = 0; i < 3; i++) {
      const ang = Math.PI + 0.25 - i * 0.18 + Math.sin(t * 0.5 + i) * 0.12;
      fillCone(ctx, hx, hy + i * 5, ang, (70 + i * 16) * k, 10, i === 1 ? p.secondary : p.primary, 0.65);
      fillCone(ctx, hx, hy + i * 5, ang, (46 + i * 10) * k, 4, p.accent, 0.8);
    }
  }

  // Sky-splitting column + roaring spectral tiger for the meteor knee.
  if (inRange(sf, 28, 44)) {
    const u = rangeT(sf, 28, 44);
    const k = u < 0.25 ? 1 : 1 - (u - 0.25) / 0.75;
    const colX = bx + 46;
    fillRibbon(ctx, colX, 4, colX + 6, -720, 54 * k, 0, p.secondary, 0.35 * k);
    fillRibbon(ctx, colX, 4, colX + 6, -720, 26 * k, 0, p.primary, 0.6 * k);
    strokeBolt(ctx, colX, 0, colX + 6, -700, 16, 14, 7 + Math.floor(t / 2), p.hot, 3, 0.9 * k);
    drawTigerHead(ctx, bx + 80, sf.offsetY - 250, 1.5, p, 0.85 * k, clamp01(u * 3));
  }
}

function rajaFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const bx = sf.offsetX;
  const by = sf.offsetY;

  // Rapid elbow strikes: sharp burning crescents.
  for (let s = 0; s < 2; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const fade = 1 - age / st.life;
    const cx = bx + st.x - 20;
    const cy = by + st.y;
    fillCrescent(ctx, cx, cy, 70, 26, st.angle - 1.1, st.angle + 0.9, p.secondary, 0.6 * fade);
    fillCrescent(ctx, cx, cy, 66, 14, st.angle - 1.0, st.angle + 0.8, p.primary, 0.85 * fade);
    fillCrescent(ctx, cx, cy, 62, 5, st.angle - 0.9, st.angle + 0.7, p.hot, fade);
    if (age < 2) fillStar(ctx, cx + 70, cy, 8, 38, 6, st.frame, p.hot, 0.9);
  }

  // Spinning roundhouse: full arc ring around the body.
  const rAge = strikeAge(sf, 2);
  if (rAge >= 0) {
    const fade = 1 - rAge / c.strikes[2].life;
    const sweep = easeOut((rAge + 1) / 4);
    const cy = by - 150;
    fillCrescent(ctx, bx, cy, 112, 30, -Math.PI, -Math.PI + TAU * 0.85 * sweep, p.secondary, 0.5 * fade);
    fillCrescent(ctx, bx, cy, 106, 14, -Math.PI, -Math.PI + TAU * 0.85 * sweep, p.primary, 0.8 * fade);
    strokeRing(ctx, bx, cy, 112, 3, p.accent, 0.8 * fade);
  }

  // Flying knee streak with burning ghost trail.
  const kAge = strikeAge(sf, 3);
  if (kAge >= 0) {
    const fade = 1 - kAge / c.strikes[3].life;
    const kx = bx + 44;
    const ky = by - 112;
    fillCone(ctx, kx + 10, ky, Math.PI + 0.12, 180, 30, p.secondary, 0.5 * fade);
    fillCone(ctx, kx + 6, ky, Math.PI + 0.12, 140, 16, p.primary, 0.75 * fade);
    fillCone(ctx, kx, ky, Math.PI + 0.12, 90, 6, p.hot, 0.95 * fade);
    fillDisc(ctx, kx + 8, ky, 22 * fade + 6, p.accent, 0.8 * fade);
  }

  // Neon Tiger Knee meteor: blazing comet + closing spectral fangs.
  const mAge = strikeAge(sf, 4);
  if (mAge >= 0) {
    const st = c.strikes[4];
    const fade = 1 - mAge / st.life;
    const kx = bx + 36;
    const ky = by - 112;
    fillCone(ctx, kx, ky - 20, Math.PI / 2 + 0.15, 240, 44, p.secondary, 0.45 * fade);
    fillCone(ctx, kx, ky - 20, Math.PI / 2 + 0.15, 190, 24, p.primary, 0.7 * fade);
    fillCone(ctx, kx, ky - 20, Math.PI / 2 + 0.15, 120, 8, p.hot, 0.95 * fade);
    fillDisc(ctx, kx, ky - 22, 34, p.accent, 0.6 * fade);
    fillDisc(ctx, kx, ky - 22, 16, p.hot, 0.95 * fade);
    const fx = bx + 92;
    const fy = by - 200;
    const gap = 70 * (1 - clamp01(mAge / 3)) + 8;
    for (let f = -1; f <= 1; f += 2) {
      fillCone(ctx, fx + f * 24, fy - gap - 50, Math.PI / 2 + f * 0.1, 80, 13, p.hot, 0.95 * fade);
      fillCone(ctx, fx + f * 24, fy + gap + 50, -Math.PI / 2 - f * 0.1, 70, 11, p.hot, 0.95 * fade);
      fillCone(ctx, fx + f * 24, fy - gap - 50, Math.PI / 2 + f * 0.1, 84, 20, p.secondary, 0.45 * fade);
    }
    if (mAge >= 2 && mAge < 6) fillStar(ctx, fx, fy, 14, 110, 10, st.frame, p.hot, 0.8 * (1 - (mAge - 2) / 4));
  }

  // Finisher burst sparks.
  if (sf.burstActive) {
    const fade = 1 - sf.burst;
    radialDebris(ctx, bx + 92, by - 200, pc(c.vfx.particleCount), burstR(c) * easeOut(sf.burst), 0.4, sf.burst * 10, 6, p.accent, p.hot, 0.9 * fade, 17);
    strokeRing(ctx, bx + 92, by - 200, burstR(c) * easeOut(sf.burst), 8 * fade + 1, p.primary, 0.85 * fade);
  }
}

// ---------------------------------------------------------------------------
// 7. KUROGANE — ECLIPSE JUDGMENT
// ---------------------------------------------------------------------------

function kuroganeEclipseStrength(sf: SuperAnimFrame): number {
  if (sf.stage === 'flash') return sf.charge;
  if (sf.timeline < 40) return 1;
  return 1 - rangeT(sf, 40, 52);
}

function drawKuroganeEclipseSky(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, scene: SuperVfxScene): void {
  const c = sf.choreo;
  if (!c) return;
  const p = c.palette;
  const k = kuroganeEclipseStrength(sf);
  if (k <= 0.02) return;
  const sx = scene.fighterX + sf.facing * 70;
  const sy = 168;
  const R = 58 + 26 * k + (sf.timeline >= 26 && sf.timeline < 40 ? 14 : 0);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  fillDisc(ctx, sx, sy, R * 2.3, p.primary, 0.16 * k);
  fillStar(ctx, sx, sy, R * 1.05, R * 2.4, 18, sf.spin, p.primary, 0.42 * k);
  fillStar(ctx, sx, sy, R * 1.02, R * 1.7, 18, -sf.spin * 0.7, p.secondary, 0.5 * k);
  fillDisc(ctx, sx, sy, R * 1.2, p.accent, 0.45 * k);
  ctx.globalCompositeOperation = 'source-over';
  fillDisc(ctx, sx, sy, R, '#050106', 0.97 * k);
  ctx.globalCompositeOperation = 'lighter';
  strokeRing(ctx, sx, sy, R + 2, 4, p.primary, 0.95 * k);
  strokeRing(ctx, sx, sy, R + 6, 1.5, p.hot, 0.9 * k);
  // Diamond-ring flare.
  const da = -0.8 + sf.spin * 0.3;
  fillStar(ctx, sx + Math.cos(da) * R, sy + Math.sin(da) * R, 3, 26 + 10 * k, 4, 0, p.hot, k);
  // Crimson horizon line.
  fillRibbon(ctx, scene.boundsLeft, scene.fighterY + 2, scene.boundsLeft + scene.boundsWidth, scene.fighterY + 2, 3 + 3 * k, 0, p.primary, 0.6 * k);
  ctx.restore();
}

function kuroganeThrusters(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography, power: number): void {
  const p = c.palette;
  const t = tt(sf);
  const tx = sf.offsetX - 30;
  const ty = sf.offsetY - 150;
  for (let j = 0; j < 2; j++) {
    const ang = Math.PI * 0.72 + j * 0.16;
    const flick = 0.8 + 0.2 * Math.sin(t * 2.1 + j);
    fillCone(ctx, tx, ty + j * 12, ang, (60 + 90 * power) * flick, 16, p.accent, 0.55);
    fillCone(ctx, tx, ty + j * 12, ang, (40 + 60 * power) * flick, 8, p.secondary, 0.75);
    fillCone(ctx, tx, ty + j * 12, ang, (22 + 30 * power) * flick, 3, p.hot, 0.95);
  }
}

function kuroganeBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);

  // Crimson-gold lightning arcs crackling off the unsheathing odachi.
  if (sf.stage === 'flash' || sf.stage === 'startup') {
    const k = sf.stage === 'flash' ? sf.charge : 1;
    const ox = sf.offsetX + 40;
    const oy = sf.offsetY - 150;
    const flick = Math.floor(t / 2);
    for (let b = 0; b < 5; b++) {
      const ang = hash(b + flick * 5) * TAU;
      const len = 70 + hash(b + flick * 9) * 110;
      strokeBolt(ctx, ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len, 7, 16, b * 13 + flick, b % 2 === 0 ? p.primary : p.secondary, 3, 0.85 * k);
      strokeBolt(ctx, ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len, 7, 16, b * 13 + flick, p.hot, 1.2, 0.9 * k);
    }
    fillDisc(ctx, ox, oy, 30 * k, p.primary, 0.45);
  }

  // Mechanical thruster flare.
  if (sf.stage === 'flash' && sf.phaseName === 'odachi-unsheathe') kuroganeThrusters(ctx, sf, c, 0.4);
  if (sf.phaseName === 'thruster-ignite') kuroganeThrusters(ctx, sf, c, 0.5 + 0.5 * sf.phaseProgress);
  if (sf.phaseName === 'thruster-draw') kuroganeThrusters(ctx, sf, c, 0.6 + 0.4 * sf.phaseProgress);
  if (sf.phaseName === 'jet-cleave') kuroganeThrusters(ctx, sf, c, 1.2);

  // Apocalyptic vertical judgment pillar.
  if (inRange(sf, 26, 40)) {
    const u = rangeT(sf, 26, 40);
    const grow = easeOut(clamp01((sf.timeline - 26 + 1) / 3));
    const k = u < 0.3 ? 1 : 1 - (u - 0.3) / 0.7;
    const px = 96;
    const W = (60 + 90 * (1 - u)) * grow;
    fillRibbon(ctx, px, 6, px, -760, W * 1.2, 0, p.primary, 0.45 * k);
    fillRibbon(ctx, px, 6, px, -760, W * 0.6, 0, p.secondary, 0.65 * k);
    fillRibbon(ctx, px, 6, px, -760, W * 0.2, 0, p.hot, 0.95 * k);
    strokeEllipse(ctx, px, 2, 40 + 220 * u, 10 + 26 * u, 0, 8 * k + 1, p.primary, 0.85 * k);
    radialLines(ctx, px, 0, 10, 16, 200 + 120 * u, 0, 4, p.secondary, 0.7 * k, 33);
    for (let b = 0; b < 3; b++) {
      strokeBolt(ctx, px + (b - 1) * 26, -700, px + (b - 1) * 12, 0, 12, 18, b * 31 + Math.floor(t / 2), b === 1 ? p.hot : p.primary, 2.5, 0.85 * k);
    }
  }
}

function kuroganeFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;

  // Odachi unsheathing glint.
  if (sf.phaseName === 'odachi-unsheathe' || sf.phaseName === 'thruster-ignite' || sf.phaseName === 'thruster-draw') {
    const g = sf.phaseName === 'odachi-unsheathe' ? easeOut(sf.phaseProgress) : 1;
    const x0 = sf.offsetX - 16;
    const y0 = sf.offsetY - 118;
    const x1 = x0 + 150 * g;
    const y1 = y0 - 76 * g;
    fillRibbon(ctx, x0, y0, x1, y1, 6, 0, p.primary, 0.8);
    fillRibbon(ctx, x0, y0, x1, y1, 2, 0, p.hot, 1);
    fillStar(ctx, x1, y1, 3, 30, 4, Math.PI / 4, p.hot, 0.95);
  }

  // Sweeping dual crimson-gold crescent waves.
  for (let s = 0; s < 2; s++) {
    const age = strikeAge(sf, s);
    if (age < 0) continue;
    const st = c.strikes[s];
    const fade = 1 - age / st.life;
    const cx = sf.offsetX + 20 + age * 38;
    const cy = st.y + st.side * 6;
    const R = 140;
    const tilt = st.angle;
    fillCrescent(ctx, cx, cy, R, 56, tilt - 1.25, tilt + 1.25, p.primary, 0.55 * fade);
    fillCrescent(ctx, cx, cy, R - 4, 30, tilt - 1.2, tilt + 1.2, p.secondary, 0.75 * fade);
    fillCrescent(ctx, cx, cy, R - 8, 9, tilt - 1.15, tilt + 1.15, p.hot, 0.95 * fade);
    strokeBolt(ctx, cx + R * 0.5, cy - R * 0.9, cx + R * 0.5, cy + R * 0.9, 9, 14, st.frame * 7 + age, p.hot, 2, 0.8 * fade);
  }

  // Jet-boosted aerial odachi cleave.
  const jAge = strikeAge(sf, 2);
  if (jAge >= 0) {
    const fade = 1 - jAge / c.strikes[2].life;
    const draw = clamp01((jAge + 1) / 2);
    const x0 = sf.offsetX - 70;
    const y0 = sf.offsetY - 330;
    const x1 = x0 + 300 * draw;
    const y1 = y0 + 300 * draw;
    fillRibbon(ctx, x0, y0, x1, y1, 34, 26, p.primary, 0.55 * fade);
    fillRibbon(ctx, x0, y0, x1, y1, 16, 20, p.secondary, 0.8 * fade);
    fillRibbon(ctx, x0, y0, x1, y1, 4, 14, p.hot, fade);
  }

  // Judgment eclipse cleave: vertical blade line through the pillar.
  const vAge = strikeAge(sf, 3);
  if (vAge >= 0) {
    const fade = 1 - vAge / c.strikes[3].life;
    const draw = clamp01((vAge + 1) / 2);
    const px = 96;
    fillRibbon(ctx, px, -460, px, -460 + 480 * draw, 26, 0, p.primary, 0.6 * fade);
    fillRibbon(ctx, px, -460, px, -460 + 480 * draw, 6, 0, p.hot, fade);
    if (vAge < 3) fillStar(ctx, px, -120, 16, 150, 12, sf.spin, p.hot, 0.85 * (1 - vAge / 3));
    radialDebris(ctx, px, -80, pc(c.vfx.particleCount), 60 + vAge * 22, 0.5, vAge, 6, p.secondary, p.primary, 0.9 * fade, 29);
  }
}

// ---------------------------------------------------------------------------
// 8. VOLT - MEGAVOLT OVERLOAD
// ---------------------------------------------------------------------------

function voltBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY - 118;
  const strength = sf.stage === 'flash' ? 0.55 + 0.45 * sf.charge : sf.aura;

  if (strength > 0.05) {
    // Rotating Tesla coil rings around VOLT
    for (let r = 0; r < c.vfx.ringCount; r++) {
      const rx = (58 + r * 26) * (0.65 + 0.35 * strength);
      const ry = rx * 0.32;
      const y0 = by + 34 - r * 26;
      strokeEllipse(ctx, bx, y0, rx, ry, Math.sin(sf.spin * 0.4 + r) * 0.14, 4, r % 2 === 0 ? p.primary : p.secondary, 0.65 * strength);
      strokeEllipse(ctx, bx, y0, rx * 0.92, ry * 0.9, 0, 1.5, p.hot, 0.7 * strength);
    }
    // Crackling vertical Tesla arcs behind body
    const seed = Math.floor(t / 2);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const ox = bx + side * (46 + (i >> 1) * 34);
      strokeBolt(ctx, ox, 4, ox + side * 12, -230, 9, 14, seed * 7 + i * 11, i % 2 === 0 ? p.primary : p.secondary, 4, 0.55 * strength);
      strokeBolt(ctx, ox, 4, ox + side * 12, -230, 9, 14, seed * 7 + i * 11, p.hot, 1.5, 0.85 * strength);
    }
    risingEmbers(ctx, bx, -10, 88, 220, pc(c.vfx.particleCount), t, p.primary, p.secondary, 0.75 * strength, 41);
  }
}

function voltFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);

  // Barrage shockwave punches on strikes 0..2
  for (let i = 0; i < 3; i++) {
    const age = strikeAge(sf, i);
    if (age < 0) continue;
    const st = c.strikes[i];
    const u = age / st.life;
    const fade = 1 - u;
    const reach = st.reach * (0.75 + 0.35 * easeOut(u));
    fillCone(ctx, st.x, st.y, st.angle, reach, 26 * fade + 6, i % 2 === 0 ? p.primary : p.secondary, 0.52 * fade);
    fillCone(ctx, st.x + 12, st.y, st.angle, reach * 0.84, 11 * fade + 3, p.hot, 0.9 * fade);
    const tx = st.x + Math.cos(st.angle) * reach;
    const ty = st.y + Math.sin(st.angle) * reach;
    strokeBolt(ctx, st.x, st.y, tx, ty, 8, 16, Math.floor(t) + i * 19, p.secondary, 4, 0.78 * fade);
    strokeBolt(ctx, st.x, st.y, tx, ty, 8, 16, Math.floor(t) + i * 19, p.hot, 1.5, 0.95 * fade);
    strokeRing(ctx, tx, ty, 24 + 54 * easeOut(u), 5 * fade + 1, p.primary, 0.8 * fade);
  }

  // Climactic overhead gigavolt bolt + discharge burst at strike 3 (finisherFrame 26)
  const fAge = strikeAge(sf, 3);
  if (fAge >= 0) {
    const u = fAge / c.strikes[3].life;
    const fade = 1 - u;
    const fx = c.vfx.impactX;
    const fy = c.vfx.impactY;
    const seed = Math.floor(t / 2) + 53;
    strokeBolt(ctx, fx - 12, -460, fx, 6, 14, 24, seed, p.primary, 16 * fade + 3, 0.55 * fade);
    strokeBolt(ctx, fx - 12, -460, fx, 6, 14, 24, seed, p.secondary, 8 * fade + 2, 0.78 * fade);
    strokeBolt(ctx, fx - 12, -460, fx, 6, 14, 24, seed, p.hot, 3.5 * fade + 1, fade);
    fillStar(ctx, fx, fy, 18, 145 * easeOut(Math.min(1, u * 2.5)), 10, sf.spin, p.hot, 0.9 * fade);
    strokeEllipse(ctx, fx, 2, 48 + 210 * easeOut(u), 12 + 34 * easeOut(u), 0, 8 * fade + 1, p.secondary, 0.85 * fade);
    radialDebris(ctx, fx, fy, pc(c.vfx.particleCount), 50 + fAge * 20, 0.35, fAge, 6, p.primary, p.secondary, 0.9 * fade, 71);
  }
}

// ---------------------------------------------------------------------------
// 9. HANA - ABSOLUTE ZERO BLOSSOM
// ---------------------------------------------------------------------------

function hanaBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY - 120;
  const strength = sf.stage === 'flash' ? 0.55 + 0.45 * sf.charge : sf.aura;

  if (strength > 0.05) {
    // Rotating glacial lotus mandala behind HANA
    const r = (92 + 24 * strength) * (0.9 + 0.1 * Math.sin(t * 0.25));
    strokeRing(ctx, bx, by, r, 3, p.primary, 0.65 * strength);
    strokeRing(ctx, bx, by, r * 0.72, 2, p.secondary, 0.55 * strength);
    for (let i = 0; i < 8; i++) {
      const ang = sf.spin * 0.45 + (i / 8) * TAU;
      const px = bx + Math.cos(ang) * r;
      const py = by + Math.sin(ang) * r;
      fillDiamond(ctx, px, py, 34 * strength, 12 * strength, ang, i % 2 === 0 ? p.primary : p.secondary, 0.68 * strength);
      fillDiamond(ctx, px, py, 18 * strength, 5 * strength, ang, p.hot, 0.85 * strength);
    }
    // Ground frost seal
    strokeEllipse(ctx, bx, 2, 110 * strength, 22 * strength, 0, 3.5, p.primary, 0.62 * strength);
    risingEmbers(ctx, bx, -12, 96, 230, pc(c.vfx.particleCount), t, p.primary, p.secondary, 0.7 * strength, 83);
  }
}

function hanaFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;

  // Piercing ice lance beams on strikes 0..2
  for (let i = 0; i < 3; i++) {
    const age = strikeAge(sf, i);
    if (age < 0) continue;
    const st = c.strikes[i];
    const u = age / st.life;
    const fade = 1 - u;
    const reach = st.reach * (0.72 + 0.36 * easeOut(u));
    const tx = st.x + Math.cos(st.angle) * reach;
    const ty = st.y + Math.sin(st.angle) * reach;
    fillRibbon(ctx, st.x, st.y, tx, ty, 24 * fade + 4, st.side * 12, i % 2 === 0 ? p.primary : p.secondary, 0.58 * fade);
    fillRibbon(ctx, st.x + 8, st.y, tx, ty, 8 * fade + 2, st.side * 6, p.hot, 0.95 * fade);
    fillDiamond(ctx, tx, ty, 38 * fade + 14, 14 * fade + 4, st.angle, p.hot, 0.9 * fade);
    fillStar(ctx, tx, ty, 4, 34 * fade + 10, 4, sf.spin, p.primary, 0.85 * fade);
  }

  // Climactic frost spire eruption & glacial lotus shatter on strike 3 (finisherFrame 25)
  const fAge = strikeAge(sf, 3);
  if (fAge >= 0) {
    const u = fAge / c.strikes[3].life;
    const fade = 1 - u;
    const fx = c.vfx.impactX;
    const fy = c.vfx.impactY;
    const e = easeOut(u);
    // Rising crystalline ice spires
    for (let s = -2; s <= 2; s++) {
      const sx = fx + s * 28;
      const sh = (180 - Math.abs(s) * 28) * (0.65 + 0.55 * e);
      fillCone(ctx, sx, 6, -Math.PI * 0.5 + s * 0.08, sh, 20 * fade + 6, s % 2 === 0 ? p.primary : p.secondary, 0.65 * fade);
      fillCone(ctx, sx, 6, -Math.PI * 0.5 + s * 0.08, sh * 0.85, 8 * fade + 2, p.hot, 0.92 * fade);
    }
    // 8-petal diamond lotus bloom
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * TAU + sf.spin * 0.2;
      const dist = 30 + 130 * e;
      fillDiamond(ctx, fx + Math.cos(ang) * dist, fy + Math.sin(ang) * dist, 56 * fade + 16, 18 * fade + 4, ang, k % 2 === 0 ? p.primary : p.secondary, 0.82 * fade);
    }
    fillStar(ctx, fx, fy, 12, 140 * e, 8, sf.spin * 0.5, p.hot, 0.9 * fade);
    radialDebris(ctx, fx, fy, pc(c.vfx.particleCount), 55 + fAge * 22, 0.25, fAge, 6, p.hot, p.primary, 0.9 * fade, 97);
  }
}

// ---------------------------------------------------------------------------
// 10. REXX - AMATERASU OVERDRIVE
// ---------------------------------------------------------------------------

function rexxBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;
  const by = sf.offsetY - 122;
  const strength = sf.stage === 'flash' ? 0.55 + 0.45 * sf.charge : sf.aura;

  if (strength > 0.05) {
    // Blazing solar corona disc & spiked flare halo behind REXX
    const r = (74 + 26 * strength) * (0.92 + 0.08 * Math.sin(t * 0.35));
    fillDisc(ctx, bx, by, r * 1.15, p.primary, 0.22 * strength);
    fillStar(ctx, bx, by, r * 0.72, r * 1.48, 12, sf.spin * 0.35, p.secondary, 0.38 * strength);
    strokeRing(ctx, bx, by, r, 4, p.secondary, 0.72 * strength);
    strokeRing(ctx, bx, by, r * 0.84, 2, p.hot, 0.8 * strength);
    // Rising solar flame tongues
    for (let i = 0; i < 6; i++) {
      const fx = bx + (i - 2.5) * 28;
      const fh = (70 + hash(i + 15) * 65) * strength;
      fillFlame(ctx, fx, 6, 26, fh, Math.sin(t * 0.5 + i) * 10, i % 2 === 0 ? p.primary : p.accent, 0.48 * strength);
    }
    risingEmbers(ctx, bx, -8, 92, 230, pc(c.vfx.particleCount), t, p.secondary, p.primary, 0.8 * strength, 109);
  }
}

function rexxFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const p = c.palette;

  // High-speed flaming crescent katana slashes on strikes 0..2
  for (let i = 0; i < 3; i++) {
    const age = strikeAge(sf, i);
    if (age < 0) continue;
    const st = c.strikes[i];
    const u = age / st.life;
    const fade = 1 - u;
    const r = 92 + i * 16 + 34 * easeOut(u);
    const a0 = st.angle - 1.15 * st.side;
    const a1 = st.angle + 1.05 * st.side;
    const lo = Math.min(a0, a1);
    const hi = Math.max(a0, a1);
    fillCrescent(ctx, st.x, st.y, r, 32 * fade + 8, lo, hi, p.primary, 0.62 * fade);
    fillCrescent(ctx, st.x + 6, st.y, r * 0.94, 18 * fade + 5, lo + 0.06, hi - 0.06, p.secondary, 0.85 * fade);
    fillCrescent(ctx, st.x + 10, st.y, r * 0.9, 8 * fade + 2, lo + 0.12, hi - 0.12, p.hot, fade);
    const tx = st.x + Math.cos(st.angle) * st.reach;
    const ty = st.y + Math.sin(st.angle) * st.reach;
    fillRibbon(ctx, st.x - 16, st.y, tx, ty, 12 * fade + 2, st.side * 16, p.hot, 0.85 * fade);
  }

  // Climactic Amaterasu solar cleave & sunflare burst on strike 3 (finisherFrame 26)
  const fAge = strikeAge(sf, 3);
  if (fAge >= 0) {
    const u = fAge / c.strikes[3].life;
    const fade = 1 - u;
    const fx = c.vfx.impactX;
    const fy = c.vfx.impactY;
    const e = easeOut(u);
    const r = 135 + 95 * e;
    fillCrescent(ctx, fx - 24, fy, r, 44 * fade + 12, -1.35, 1.25, p.primary, 0.68 * fade);
    fillCrescent(ctx, fx - 16, fy, r * 0.93, 24 * fade + 6, -1.25, 1.15, p.secondary, 0.88 * fade);
    fillCrescent(ctx, fx - 10, fy, r * 0.88, 10 * fade + 3, -1.15, 1.05, p.hot, fade);
    fillStar(ctx, fx, fy, 18, 165 * e, 12, sf.spin, p.secondary, 0.78 * fade);
    fillStar(ctx, fx, fy, 8, 105 * e, 8, -sf.spin, p.hot, 0.92 * fade);
    radialDebris(ctx, fx, fy, pc(c.vfx.particleCount), 60 + fAge * 24, 0.35, fAge, 6, p.secondary, p.primary, 0.92 * fade, 127);
  }
}

// ---------------------------------------------------------------------------
// Super flash cut-in banner motifs (screen space, clipped to the banner by the caller)
// ---------------------------------------------------------------------------

export function drawSuperCutInMotif(
  ctx: CanvasRenderingContext2D,
  fighterId: FighterId,
  palette: SuperPalette,
  left: number,
  top: number,
  width: number,
  height: number,
  elapsed: number,
): void {
  const p = palette;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'bevel';
  const cy = top + height * 0.5;
  switch (fighterId) {
    case 'kael':
      // Scrolls right, so start one column early to keep the left edge filled.
      for (let i = -1; i < 18; i++) {
        const x = left + (i / 18) * width + ((elapsed * 9) % (width / 18));
        const h = height * (0.35 + 0.35 * hash(i + Math.floor(elapsed / 3)));
        fillFlame(ctx, x, top + height + 6, 34, h, Math.sin(elapsed * 0.4 + i) * 10, i % 2 === 0 ? p.accent : p.primary, 0.3);
      }
      break;
    case 'yumi':
      if (alpha(ctx, 0.18)) {
        ctx.strokeStyle = p.primary;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = left - ((elapsed * 6) % 24); x < left + width; x += 24) {
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + height);
        }
        ctx.stroke();
      }
      ctx.font = 'bold 96px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "MS Mincho", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = p.secondary;
      ctx.fillText('斬', left + width * 0.82, cy);
      break;
    case 'gaius':
      for (let k = 0; k < 4; k++) {
        strokeBolt(ctx, left, cy + (k - 1.5) * 24, left + width, cy + (k - 1.5) * 18, 22, 10, k * 17, k % 2 === 0 ? p.accent : p.secondary, 3, 0.35);
      }
      break;
    case 'nyx':
      for (let s = 0; s < 22; s++) {
        const x = left + hash(s) * width;
        const y = top + hash(s + 40) * height;
        fillStar(ctx, x, y, 1.5, 6 + 4 * Math.sin(elapsed * 0.3 + s), 4, 0, p.hot, 0.55);
      }
      strokeEllipse(ctx, left + width * 0.8, cy, 160, 34, -0.12, 2, p.secondary, 0.4);
      break;
    case 'kage':
      for (let i = 0; i < 10; i++) {
        // Wrap past the full talisman width so none blink in at the left edge.
        const x = left - 16 + (((i / 10) * width + elapsed * 12) % (width + 16));
        const y = top + 12 + hash(i) * (height - 50);
        if (alpha(ctx, 0.35)) {
          ctx.strokeStyle = i % 2 === 0 ? p.primary : p.secondary;
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, 14, 36);
        }
      }
      break;
    case 'raja':
      // Scrolls left, so run extra columns to keep the right edge filled.
      for (let i = 0; i <= 15; i++) {
        const x = left + (i / 14) * width - ((elapsed * 10) % (width / 14));
        fillCone(ctx, x, top - 4, Math.PI / 2 + 0.35, height * 0.75, 12, i % 2 === 0 ? p.secondary : p.primary, 0.32);
      }
      break;
    case 'kurogane':
      fillDisc(ctx, left + width * 0.82, cy, 46, p.primary, 0.3);
      fillStar(ctx, left + width * 0.82, cy, 44, 80, 14, elapsed * 0.04, p.secondary, 0.3);
      strokeBolt(ctx, left, top + 10, left + width, top + height - 10, 26, 16, Math.floor(elapsed / 2), p.primary, 2.5, 0.45);
      break;
    case 'volt':
      for (let k = 0; k < 4; k++) {
        const y = cy + (k - 1.5) * 22;
        strokeBolt(ctx, left, y, left + width, y + (k % 2 === 0 ? -12 : 12), 24, 14, Math.floor(elapsed / 2) + k * 19, k % 2 === 0 ? p.primary : p.secondary, 3, 0.42);
      }
      strokeRing(ctx, left + width * 0.82, cy, 42 + Math.sin(elapsed * 0.25) * 6, 3, p.primary, 0.35);
      break;
    case 'hana':
      fillRibbon(ctx, left, cy - 16, left + width, cy + 16, 22, Math.sin(elapsed * 0.14) * 18, p.secondary, 0.2);
      fillRibbon(ctx, left, cy + 10, left + width, cy - 12, 16, -Math.sin(elapsed * 0.12) * 14, p.primary, 0.24);
      for (let s = 0; s < 16; s++) {
        const x = left + ((hash(s * 3.1) * width + elapsed * 4) % width);
        const y = top + hash(s * 7.3 + 9) * height;
        fillStar(ctx, x, y, 2, 7 + (s % 3) * 3, 4, elapsed * 0.05 + s, s % 2 === 0 ? p.hot : p.primary, 0.55);
      }
      break;
    case 'rexx':
      for (let i = -1; i < 16; i++) {
        const x = left + (i / 16) * width + ((elapsed * 10) % (width / 16));
        const h = height * (0.38 + 0.32 * hash(i + Math.floor(elapsed / 3)));
        fillFlame(ctx, x, top + height + 6, 36, h, Math.sin(elapsed * 0.35 + i) * 12, i % 2 === 0 ? p.primary : p.secondary, 0.32);
      }
      fillRibbon(ctx, left, cy + 14, left + width, cy - 18, 8, -10, p.hot, 0.48);
      fillStar(ctx, left + width * 0.82, cy - 8, 8, 44, 4, elapsed * 0.06, p.secondary, 0.45);
      break;
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Three-beat ~1 second super load-up (shared by every fighter, tinted by palette)
// ---------------------------------------------------------------------------

/** Chest height of the activating fighter (local px above the feet). */
const LOAD_CHEST_Y = -128;

/**
 * World-space load-up layers spanning the whole arena: the beat-1 inward-sucking vortex and
 * contracting vacuum shock-ring, and the beat-3 converging screen-wide speedlines.
 */
function drawLoadupWorld(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, scene: SuperVfxScene): void {
  const L = sf.load;
  const c = sf.choreo;
  if (!L.active || !c) return;
  const p = c.palette;
  const t = tt(sf);
  const cx = scene.fighterX + sf.worldOffsetX;
  const cy = scene.fighterY + sf.offsetY + LOAD_CHEST_Y;
  const reach = Math.max(scene.boundsWidth * 0.62, 560);
  ctx.globalCompositeOperation = 'lighter';

  // Beat 1: inward-sucking energy vortex (spiral streaks racing toward the fighter).
  if (L.vortex > 0.02) {
    const n = pc(28);
    for (let pass = 0; pass < 2; pass++) {
      if (!alpha(ctx, L.vortex * (pass === 0 ? 0.55 : 0.85))) continue;
      ctx.strokeStyle = pass === 0 ? p.primary : p.hot;
      ctx.lineWidth = pass === 0 ? 4 : 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const h = hash(i * 7.7 + 3);
        const life = (t * 0.05 + h) % 1;
        const r1 = reach * (1 - life) * (0.5 + 0.5 * hash(i + 11)) + 26;
        const r0 = r1 * 1.3 + 50;
        const ang = h * TAU + life * 2.4;
        const ang0 = ang - 0.42;
        ctx.moveTo(cx + Math.cos(ang0) * r0, cy + Math.sin(ang0) * r0 * 0.66);
        ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 0.66);
      }
      ctx.stroke();
    }
  }

  // Beat 1: vacuum shock-ring collapsing inward onto the fighter.
  if (L.beat === 1) {
    const v = L.vacuumRing;
    const R = 36 + (1 - v) * reach;
    strokeEllipse(ctx, cx, cy, R, R * 0.7, 0, 3 + 10 * v, p.secondary, 0.25 + 0.5 * v);
    strokeEllipse(ctx, cx, cy, R * 0.92, R * 0.64, 0, 2, p.hot, 0.3 + 0.6 * v);
  }

  // Beat 3: converging screen-wide speedlines (needles closing in on the fighter).
  if (L.converge > 0.01) {
    const n = 44;
    const rOut = reach * 1.6;
    for (let pass = 0; pass < 2; pass++) {
      if (!alpha(ctx, (0.22 + 0.5 * L.converge) * (pass === 0 ? 0.8 : 1))) continue;
      ctx.fillStyle = pass === 0 ? p.primary : p.hot;
      ctx.beginPath();
      for (let i = pass; i < n; i += 2) {
        const h = hash(i * 3.3 + 17);
        const ang = (i / n) * TAU + h * 0.12 + Math.floor(t / 3) * 0.013;
        const rIn = reach * (1 - 0.86 * L.converge) * (0.55 + 0.45 * h) + 70;
        const w = 0.006 + 0.012 * hash(i + 41);
        ctx.moveTo(cx + Math.cos(ang - w) * rOut, cy + Math.sin(ang - w) * rOut);
        ctx.lineTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
        ctx.lineTo(cx + Math.cos(ang + w) * rOut, cy + Math.sin(ang + w) * rOut);
        ctx.closePath();
      }
      ctx.fill();
    }
  }
}

/** Local back load-up layer: ground cracks, rumble debris, aura rings, energy pillars, surge. */
function drawLoadupBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const L = sf.load;
  if (!L.active) return;
  const p = c.palette;
  const t = tt(sf);
  const bx = sf.offsetX;

  // Ground cracking beneath the feet (perspective-squashed jagged fissures).
  if (L.crack > 0.01) {
    const grow = L.crack * (1 + 0.5 * L.climax);
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * TAU + hash(i + 5) * 0.45;
      const len = (90 + hash(i + 21) * 190) * grow;
      const ex = bx + Math.cos(ang) * len;
      const ey = 2 + Math.sin(ang) * len * 0.16;
      strokeBolt(ctx, bx, 2, ex, ey, 6, 7, i * 13 + 1, p.accent, 5, 0.5 * L.crack);
      strokeBolt(ctx, bx, 2, ex, ey, 6, 7, i * 13 + 1, p.hot, 1.6, 0.9 * L.crack);
    }
    fillEllipse(ctx, bx, 3, 80 + 70 * L.rumble, 11 + 8 * L.rumble, 0, p.primary, 0.3 * L.crack);
    fillEllipse(ctx, bx, 3, 34 + 30 * L.rumble, 5 + 4 * L.rumble, 0, p.hot, 0.5 * L.crack);
    // Rising rumble debris.
    if (alpha(ctx, 0.85 * L.rumble)) {
      const n = pc(14);
      for (let i = 0; i < n; i++) {
        const h = hash(i + 61);
        const life = (t * (0.03 + h * 0.03) + h) % 1;
        const x = bx + (hash(i + 7) - 0.5) * 300 + Math.sin(t * 0.9 + i) * 2;
        const y = -life * (60 + 140 * L.rumble);
        const sz = 3 + Math.round(hash(i + 3) * 4);
        ctx.fillStyle = i % 3 === 0 ? p.hot : i % 2 === 0 ? p.primary : p.accent;
        ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
      }
    }
  }

  // Beat 2+: concentric aura rings expanding off the body and across the floor.
  if (L.auraRings > 0.01) {
    for (let r = 0; r < 4; r++) {
      const rr = ((t * 5 + r * 45) % 180) + 30;
      const a = (1 - rr / 230) * L.auraRings;
      strokeEllipse(ctx, bx, LOAD_CHEST_Y + 10, rr * 0.85, rr * 1.15, 0, 3.5, r % 2 === 0 ? p.primary : p.secondary, 0.75 * a);
      strokeEllipse(ctx, bx, 2, rr * 1.9, rr * 0.32, 0, 4, r % 2 === 0 ? p.secondary : p.primary, 0.7 * a);
    }
  }

  // Rising energy pillars flanking the fighter.
  if (L.pillars > 0.01) {
    const H = 560 * L.pillars * (1 + 0.3 * L.climax);
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const tier = i >> 1;
      const px = bx + side * (72 + tier * 74);
      const w = (26 - tier * 7) * (0.85 + 0.15 * Math.sin(t * 0.7 + i)) * (1 + 0.4 * L.climax);
      const h = H * (1 - tier * 0.22);
      fillRibbon(ctx, px, 6, px, -h, w, 0, i % 4 < 2 ? p.primary : p.secondary, 0.3 * L.pillars);
      fillRibbon(ctx, px, 6, px, -h * 0.92, w * 0.4, 0, p.hot, 0.6 * L.pillars);
      fillEllipse(ctx, px, 3, w * 1.8, w * 0.35, 0, p.hot, 0.5 * L.pillars);
    }
  }

  // Beat 2 power surge: explosive shock burst off the body.
  if (L.surge > 0.01) {
    const u = 1 - L.surge;
    fillDisc(ctx, bx, LOAD_CHEST_Y, 160 * L.surge, p.primary, 0.32 * L.surge);
    fillStar(ctx, bx, LOAD_CHEST_Y, 30, 120 + 380 * easeOut(u), 16, sf.spin, p.secondary, 0.5 * L.surge);
    strokeRing(ctx, bx, LOAD_CHEST_Y, 40 + 420 * easeOut(u), 20 * L.surge + 2, p.hot, L.surge);
    strokeRing(ctx, bx, LOAD_CHEST_Y, 30 + 300 * easeOut(u), 9 * L.surge + 1, p.primary, 0.85 * L.surge);
  }
}

/** Local front load-up layer: blinding core flare, pre-release flash, and the release eruption. */
function drawLoadupFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const L = sf.load;
  const p = c.palette;
  const bx = sf.offsetX;
  const by = sf.offsetY + LOAD_CHEST_Y;
  const t = tt(sf);

  if (L.active && L.beat === 3 && L.coreFlare > 0.01) {
    const f = L.coreFlare;
    const pulse = 0.86 + 0.14 * Math.sin(t * 1.7);
    fillDisc(ctx, bx, by, 80 * f * pulse, p.primary, 0.32 * f);
    fillDisc(ctx, bx, by, 36 * f, p.hot, 0.85 * f);
    fillStar(ctx, bx, by, 5, (100 + 200 * f) * pulse, 4, sf.spin * 0.15, p.hot, 0.85 * f);
    fillStar(ctx, bx, by, 4, 70 + 130 * f, 4, Math.PI / 4 - sf.spin * 0.1, p.secondary, 0.65 * f);
    // Anamorphic lens streak.
    fillRibbon(ctx, bx - 300 * f, by, bx + 300 * f, by, 3 + 5 * f, 0, p.hot, 0.75 * f);
  }
  if (L.releaseFlash > 0) {
    const r = L.releaseFlash;
    fillDisc(ctx, bx, by, 240 * r, p.hot, 0.5 * r);
    fillStar(ctx, bx, by, 24, 620 * r, 14, sf.spin, p.hot, 0.8 * r);
  }

  // Release eruption: time snaps back and the super erupts.
  if (sf.release > 0.01) {
    const k = sf.release;
    const u = easeOut(1 - k);
    strokeRing(ctx, bx, by, 50 + 460 * u, 22 * k + 2, p.hot, k);
    strokeRing(ctx, bx, by, 30 + 320 * u, 10 * k + 1, p.primary, 0.85 * k);
    strokeEllipse(ctx, bx, 2, 60 + 560 * u, 10 + 44 * u, 0, 9 * k + 1, p.secondary, 0.8 * k);
    radialLines(ctx, bx, by, 20, 40 + 150 * u, 220 + 520 * u, sf.spin, 4 * k + 1, p.hot, 0.7 * k, 5);
  }
}

/** Generic climactic finisher payoff: giant double shock-ring + manga burst lines. */
function drawFinisherPayoff(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, c: SuperChoreography): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 16) return;
  const p = c.palette;
  const u = age / 16;
  const fade = 1 - u;
  const B = finisherMul;
  const fx = c.vfx.impactX;
  const fy = c.vfx.impactY;
  const e = easeOut(u);
  if (age < 3) fillDisc(ctx, fx, fy, 180 * B, p.hot, 0.55 * (1 - age / 3));
  strokeRing(ctx, fx, fy, (90 + 560 * e) * B, 24 * fade + 2, p.hot, 0.95 * fade);
  strokeRing(ctx, fx, fy, (60 + 400 * e) * B, 12 * fade + 1, p.primary, 0.85 * fade);
  strokeRing(ctx, fx, fy, (40 + 260 * e) * B, 6 * fade + 1, p.secondary, 0.8 * fade);
  radialLines(ctx, fx, fy, 28, 70 * B, (420 + 520 * u) * B, sf.spin * 0.1, 6 * fade + 1, p.hot, 0.7 * fade, 99);
  fillStar(ctx, fx, fy, 30 * B, (200 + 260 * e) * B, 12, sf.spin, p.secondary, 0.55 * fade);
  // GODLIKE combos crown the finisher with an extra prismatic ring.
  if (comboTierNow >= 3) {
    strokeRing(ctx, fx, fy, (120 + 700 * e) * B, 8 * fade + 1, p.accent, 0.8 * fade);
  }
}

// ---------------------------------------------------------------------------
// Level-3 full-arena domains (world space, behind fighters)
// ---------------------------------------------------------------------------

/** 0..1 domain strength: reveals with the beat-2 surge, holds, then fades after the finisher. */
function domainK(sf: SuperAnimFrame, c: SuperChoreography): number {
  if (sf.stage === 'flash') return sf.load.beat >= 2 ? clamp01(0.2 + sf.load.pillars) : 0.2 * sf.load.vortex;
  const fadeStart = c.finisherFrame + c.burstFrames;
  return 1 - clamp01((sf.timeline - fadeStart) / Math.max(1, c.totalFrames - fadeStart - 2));
}

function drawSuperArenaBack(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, scene: SuperVfxScene): void {
  const c = sf.choreo;
  if (!c) return;
  const k = domainK(sf, c);
  if (k <= 0.02) return;
  ctx.globalCompositeOperation = 'lighter';
  switch (sf.fighterId) {
    case 'kael':
      kaelInfernoArena(ctx, sf, c, scene, k);
      break;
    case 'yumi':
      yumiCyberArena(ctx, sf, c, scene, k);
      break;
    case 'gaius':
      gaiusQuakeArena(ctx, sf, c, scene, k);
      break;
    case 'nyx':
      nyxAstralArena(ctx, sf, c, scene, k);
      break;
    case 'kage':
      kageMoonArena(ctx, sf, c, scene, k);
      break;
    case 'raja':
      rajaRitualArena(ctx, sf, c, scene, k);
      break;
    case 'kurogane':
      kuroganeStormArena(ctx, sf, c, scene, k);
      break;
    case 'volt':
      voltTurbineArena(ctx, sf, c, scene, k);
      break;
    case 'hana':
      hanaGlacierArena(ctx, sf, c, scene, k);
      break;
    case 'rexx':
      rexxSolarArena(ctx, sf, c, scene, k);
      break;
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawSuperArenaFront(ctx: CanvasRenderingContext2D, sf: SuperAnimFrame, scene: SuperVfxScene): void {
  const c = sf.choreo;
  if (!c) return;
  ctx.globalCompositeOperation = 'lighter';
  switch (sf.fighterId) {
    case 'kael':
      kaelSolarDetonation(ctx, sf, c, scene);
      break;
    case 'yumi':
      yumiViewportCuts(ctx, sf, c, scene);
      break;
    case 'gaius':
      gaiusScreenShatter(ctx, sf, c, scene);
      break;
    case 'nyx':
      nyxSupernovaWave(ctx, sf, c, scene);
      break;
    case 'kage':
      kageKunaiStorm(ctx, sf, c, scene);
      break;
    case 'raja':
      rajaGoldenPillar(ctx, sf, c, scene);
      break;
    case 'kurogane':
      kuroganeJudgmentSplit(ctx, sf, c, scene);
      break;
    case 'volt':
      voltOverloadDischarge(ctx, sf, c, scene);
      break;
    case 'hana':
      hanaGlacialShatter(ctx, sf, c, scene);
      break;
    case 'rexx':
      rexxSolarDetonation(ctx, sf, c, scene);
      break;
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** World x of a local (facing-relative) x offset. */
function wx(sf: SuperAnimFrame, scene: SuperVfxScene, lx: number): number {
  return scene.fighterX + sf.facing * lx;
}

// --- KAEL: solar-flare inferno engulfing the arena --------------------------

function kaelInfernoArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const gy = scene.fighterY;
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  // Solar-flare sun blazing in the sky.
  const sx = wx(sf, scene, 60);
  const sy = scene.boundsTop + 130;
  fillDisc(ctx, sx, sy, 230 * k, p.accent, 0.12 * k);
  fillStar(ctx, sx, sy, 100 * k, 300 * k, 22, sf.spin * 0.08, p.secondary, 0.2 * k);
  fillDisc(ctx, sx, sy, 96 * k, p.primary, 0.32 * k);
  fillDisc(ctx, sx, sy, 56 * k, p.hot, 0.6 * k);
  // Solar prominences arcing off the limb.
  for (let i = 0; i < 5; i++) {
    const a0 = sf.spin * 0.05 + i * 1.26;
    strokeEllipse(ctx, sx + Math.cos(a0) * 110 * k, sy + Math.sin(a0) * 110 * k, 50 * k, 22 * k, a0, 5, p.accent, 0.4 * k, Math.PI, TAU);
  }
  // Heat-shimmer bands.
  if (alpha(ctx, 0.07 * k)) {
    ctx.fillStyle = p.accent;
    for (let i = 0; i < 5; i++) {
      const y = gy - 70 - i * 72 + Math.sin(t * 0.2 + i) * 9;
      ctx.fillRect(left, Math.round(y), W, 16 + (i % 2) * 8);
    }
  }
  // Wall of flame engulfing the whole floor.
  const step = 58;
  const n = Math.ceil(W / step) + 1;
  for (let i = 0; i < n; i++) {
    const x = left + i * step + 20;
    const flick = 0.82 + 0.18 * Math.sin(t * 0.55 + i * 1.3);
    const h = (70 + hash(i + 3) * 150) * flick * k;
    const sway = Math.sin(t * 0.4 + i) * 12;
    fillFlame(ctx, x, gy + 10, 66, h, sway, p.accent, 0.34 * k);
    fillFlame(ctx, x, gy + 8, 34, h * 0.68, sway * 0.8, p.primary, 0.42 * k);
    fillFlame(ctx, x, gy + 6, 12, h * 0.4, sway * 0.6, p.hot, 0.5 * k);
  }
  risingEmbers(ctx, scene.fighterX, gy, W * 0.5, 420, pc(20), t, p.primary, p.accent, 0.8 * k, 71);
}

function kaelSolarDetonation(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 18) return;
  const p = c.palette;
  const u = age / 18;
  const fade = 1 - u;
  const B = finisherMul;
  const cx = wx(sf, scene, c.vfx.impactX);
  const cy = scene.fighterY + c.vfx.impactY;
  const R = scene.boundsWidth * 0.75 * easeOut(Math.min(1, u * 2.2)) * B;
  // Screen-filling solar detonation.
  fillDisc(ctx, cx, cy, R, p.accent, 0.22 * fade);
  fillDisc(ctx, cx, cy, R * 0.62, p.primary, 0.3 * fade);
  fillDisc(ctx, cx, cy, R * 0.3, p.hot, 0.55 * fade);
  fillStar(ctx, cx, cy, R * 0.3, R * 1.2, 24, sf.spin * 0.3, p.secondary, 0.35 * fade);
  strokeRing(ctx, cx, cy, R, 18 * fade + 2, p.hot, 0.8 * fade);
  radialDebris(ctx, cx, cy, pc(26), R * 0.9, 0.6, age, 9, p.hot, p.accent, 0.9 * fade, 131);
}

// --- YUMI: full-screen neon cyber-grid + viewport-crossing slash cuts --------

function yumiCyberArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const gy = scene.fighterY;
  // The grid shatters the instant time snaps back.
  const shatter = sf.timeline >= 0 && sf.timeline < 12 ? sf.timeline / 12 : sf.timeline >= 12 ? 1 : 0;
  const gridK = k * (sf.timeline >= 0 ? (sf.timeline >= 12 ? 0.35 : 1 - shatter * 0.65) : 1);
  if (alpha(ctx, 0.16 * gridK)) {
    ctx.strokeStyle = p.primary;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const off = (t * 2) % 48;
    for (let x = left - off; x < left + W; x += 48) {
      ctx.moveTo(Math.round(x) + 0.5, top);
      ctx.lineTo(Math.round(x) + 0.5, gy);
    }
    for (let y = gy - 48; y > top; y -= 48) {
      ctx.moveTo(left, Math.round(y) + 0.5);
      ctx.lineTo(left + W, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }
  // Perspective floor grid.
  if (alpha(ctx, 0.45 * gridK)) {
    const vx = scene.fighterX;
    ctx.strokeStyle = p.secondary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = -12; i <= 12; i++) {
      ctx.moveTo(vx + i * 30, gy);
      ctx.lineTo(vx + i * 150, gy + 70);
    }
    for (let r = 0; r < 4; r++) {
      const y = gy + 6 + r * r * 5 + ((t * 0.6) % 6);
      ctx.moveTo(left, y);
      ctx.lineTo(left + W, y);
    }
    ctx.stroke();
  }
  // Scanning data bar sweeping the arena.
  const scanY = top + ((t * 9) % Math.max(1, gy - top));
  fillRibbon(ctx, left, scanY, left + W, scanY, 3, 0, p.primary, 0.5 * gridK);
  // Grid shatter fragments.
  if (shatter > 0 && shatter < 1) {
    const n = pc(30);
    for (let i = 0; i < n; i++) {
      const gx = left + hash(i + 5) * W;
      const gyy = top + hash(i + 77) * (gy - top);
      const dx = gx - scene.fighterX;
      const d = Math.sqrt(dx * dx + 1) || 1;
      const push = 160 * easeOut(shatter);
      fillDiamond(ctx, gx + (dx / d) * push, gyy - push * 0.3 + shatter * shatter * 120, 26, 10, hash(i) * TAU + shatter * 4, i % 2 === 0 ? p.primary : p.secondary, 0.8 * (1 - shatter));
    }
  }
}

/** World-space line through a Yumi slash, crossing the entire viewport. */
function yumiCutLine(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  scene: SuperVfxScene,
  index: number,
  width: number,
  color: string,
  a: number,
): void {
  yumiSlashSegment(sf, index, yumiSeg);
  const mx = wx(sf, scene, (yumiSeg.x1 + yumiSeg.x2) * 0.5);
  const my = scene.fighterY + (yumiSeg.y1 + yumiSeg.y2) * 0.5;
  const dx = (yumiSeg.x2 - yumiSeg.x1) * sf.facing;
  const dy = yumiSeg.y2 - yumiSeg.y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const span = scene.boundsWidth * 1.2;
  const ux = (dx / len) * span;
  const uy = (dy / len) * span;
  fillRibbon(ctx, mx - ux, my - uy, mx + ux, my + uy, width, 0, color, a);
}

function yumiViewportCuts(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const p = c.palette;
  const tl = sf.timeline;
  const det = c.finisherFrame;
  if (tl < 0 || tl >= det + 10) return;
  for (let s = 0; s < c.strikes.length; s++) {
    const st = c.strikes[s];
    const age = tl - st.frame;
    if (age < 0) continue;
    if (tl < det) {
      if (age < 3) {
        // Blinding full-viewport cut the instant the blade lands.
        const k = 1 - age / 3;
        yumiCutLine(ctx, sf, scene, s, 16 * k + 4, p.primary, 0.45 * k + 0.2);
        yumiCutLine(ctx, sf, scene, s, 3, p.hot, 0.95);
      } else {
        // The cut lingers as a flickering neon scar until the sheathe-click.
        const flick = (tl + s) % 4 < 2 ? 1 : 0.7;
        yumiCutLine(ctx, sf, scene, s, 2.2, s % 2 === 0 ? p.primary : p.secondary, 0.5 * flick);
      }
    } else {
      // Sheathe-click: every slash line detonates at once into a neon blossom.
      const u = (tl - det) / 10;
      const fade = 1 - u;
      yumiCutLine(ctx, sf, scene, s, (26 * (1 - u * 0.5) + 4) * finisherMul, s % 2 === 0 ? p.primary : p.secondary, 0.55 * fade);
      yumiCutLine(ctx, sf, scene, s, 6 * fade + 1, p.hot, fade);
      yumiSlashSegment(sf, s, yumiSeg);
      for (let i = 0; i < 6; i++) {
        const v = (i + 0.5) / 6;
        const lx = yumiSeg.x1 + (yumiSeg.x2 - yumiSeg.x1) * (v * 1.6 - 0.3);
        const ly = yumiSeg.y1 + (yumiSeg.y2 - yumiSeg.y1) * (v * 1.6 - 0.3);
        const px = wx(sf, scene, lx);
        const py = scene.fighterY + ly - u * 40 * hash(i + s);
        fillEllipse(ctx, px, py, 16 * fade + 4, 7 * fade + 2, hash(i * 3 + s) * TAU + u * 3, p.accent, 0.85 * fade);
      }
    }
  }
}

// --- GAIUS: crimson-gold oni avatar, arena quake, molten geysers -------------

function gaiusQuakeArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const gy = scene.fighterY;
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  // Towering crimson-gold oni avatar looming behind Gaius.
  const ox = wx(sf, scene, -10);
  const oy = gy - 330;
  const breathe = 1 + 0.03 * Math.sin(t * 0.25);
  const S = (1.1 + 0.25 * k) * breathe;
  fillEllipse(ctx, ox, oy + 150 * S, 230 * S, 120 * S, 0, p.primary, 0.14 * k);
  fillEllipse(ctx, ox, oy, 104 * S, 118 * S, 0, p.primary, 0.2 * k);
  fillStar(ctx, ox, oy - 10 * S, 100 * S, 160 * S, 13, -Math.PI / 2, p.accent, 0.16 * k);
  for (let s = -1; s <= 1; s += 2) {
    fillCone(ctx, ox + s * 62 * S, oy - 86 * S, -Math.PI / 2 + s * 0.5, 130 * S, 26 * S, p.secondary, 0.5 * k);
    fillCone(ctx, ox + s * 62 * S, oy - 86 * S, -Math.PI / 2 + s * 0.5, 100 * S, 10 * S, p.hot, 0.6 * k);
    fillDiamond(ctx, ox + s * 38 * S, oy - 6 * S, 54 * S, 16 * S, s * 0.32, p.hot, 0.9 * k);
    fillCone(ctx, ox + s * 26 * S, oy + 56 * S, Math.PI / 2, 46 * S, 10 * S, p.hot, 0.6 * k);
  }
  // Arena-wide ground-splitting quake fissure glowing with magma.
  const crackK = sf.stage === 'flash' ? sf.load.crack * k : k;
  strokeBolt(ctx, left, gy + 2, left + W, gy + 4, 30, 9, 211, p.accent, 9, 0.5 * crackK);
  strokeBolt(ctx, left, gy + 2, left + W, gy + 4, 30, 9, 211, p.hot, 2.5, 0.85 * crackK);
  // Magma geysers erupting across the arena during the tectonic slam.
  if (sf.timeline >= 7 && sf.timeline < 40) {
    const fade = 1 - rangeT(sf, 30, 40);
    for (let i = 0; i < 7; i++) {
      const gx = left + ((i + 0.5) / 7) * W + (hash(i + 9) - 0.5) * 60;
      if (Math.abs(gx - scene.fighterX) < 60) continue;
      const start = 7 + Math.floor(hash(i + 31) * 10);
      const age = sf.timeline - start;
      if (age < 0) continue;
      const h = (220 + hash(i + 4) * 200) * easeOut(age / 5) * fade;
      const sway = Math.sin(t * 0.5 + i) * 10;
      fillFlame(ctx, gx, gy + 8, 70, h, sway, p.accent, 0.45);
      fillFlame(ctx, gx, gy + 6, 36, h * 0.8, sway, p.secondary, 0.55);
      fillFlame(ctx, gx, gy + 4, 12, h * 0.55, sway, p.hot, 0.7);
      radialDebris(ctx, gx, gy - h, pc(6), 30 + age * 4, 0.8, Math.min(age, 10), 6, p.secondary, p.hot, 0.9 * fade, i * 17);
    }
  }
}

function gaiusScreenShatter(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 14) return;
  const p = c.palette;
  const fade = 1 - age / 14;
  const cx = wx(sf, scene, c.vfx.impactX);
  const cy = scene.fighterY + c.vfx.impactY;
  const reach = scene.boundsWidth * 0.8 * finisherMul;
  // Shattered-glass screen cracks radiating from the uppercut.
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * TAU + hash(i + 3) * 0.3;
    const len = reach * (0.5 + hash(i + 8) * 0.5) * easeOut(Math.min(1, (age + 1) / 3));
    const ex = cx + Math.cos(ang) * len;
    const ey = cy + Math.sin(ang) * len;
    strokeBolt(ctx, cx, cy, ex, ey, 9, 22, i * 29 + 5, p.primary, 6, 0.55 * fade);
    strokeBolt(ctx, cx, cy, ex, ey, 9, 22, i * 29 + 5, p.hot, 2, 0.95 * fade);
  }
  for (let r = 0; r < 3; r++) {
    strokeRing(ctx, cx, cy, (70 + r * 90) * finisherMul * (0.6 + 0.4 * fade), 3, p.hot, 0.6 * fade);
  }
  // Flying molten slag chunks.
  radialDebris(ctx, cx, cy, pc(24), reach * 0.55 * easeOut(age / 14), 0.9, age, 10, p.secondary, p.accent, 0.95 * fade, 151);
}

// --- NYX: full-arena astral eclipse starfield + supernova --------------------

function nyxAstralArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const H = scene.fighterY - top;
  // Deep-space void wash.
  ctx.globalCompositeOperation = 'source-over';
  if (alpha(ctx, 0.5 * k)) {
    ctx.fillStyle = p.shadow;
    ctx.fillRect(left, top, W, H + 4);
  }
  ctx.globalCompositeOperation = 'lighter';
  // Nebula band.
  fillEllipse(ctx, scene.fighterX, top + H * 0.38, W * 0.6, 70, -0.12, p.primary, 0.12 * k);
  fillEllipse(ctx, scene.fighterX + 80, top + H * 0.42, W * 0.45, 40, -0.1, p.secondary, 0.1 * k);
  // Starfield.
  const n = pc(56);
  for (let i = 0; i < n; i++) {
    const x = left + hash(i + 1) * W;
    const y = top + hash(i + 101) * H;
    const tw = 0.5 + 0.5 * Math.sin(t * (0.15 + hash(i + 7) * 0.2) + i);
    const r = 1 + hash(i + 55) * 2.2;
    if (i % 5 === 0) fillStar(ctx, x, y, 1, r * 4 * tw + 2, 4, 0, p.hot, 0.9 * k);
    else fillDisc(ctx, x, y, r, i % 2 === 0 ? p.hot : p.secondary, (0.35 + 0.6 * tw) * k);
  }
  // Astral eclipse.
  const ex = wx(sf, scene, 120);
  const ey = top + 120;
  fillStar(ctx, ex, ey, 64, 150, 16, sf.spin * 0.05, p.primary, 0.3 * k);
  fillDisc(ctx, ex, ey, 74, p.secondary, 0.4 * k);
  ctx.globalCompositeOperation = 'source-over';
  fillDisc(ctx, ex, ey, 62, '#020008', 0.96 * k);
  ctx.globalCompositeOperation = 'lighter';
  strokeRing(ctx, ex, ey, 64, 3, p.hot, 0.85 * k);
}

function nyxSupernovaWave(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 16) return;
  const p = c.palette;
  const u = age / 16;
  const fade = 1 - u;
  const cx = wx(sf, scene, c.vfx.impactX);
  const cy = scene.fighterY + c.vfx.impactY;
  const R = scene.boundsWidth * 0.7 * easeOut(u) * finisherMul;
  strokeRing(ctx, cx, cy, R, 26 * fade + 2, p.primary, 0.85 * fade);
  strokeRing(ctx, cx, cy, R * 0.82, 10 * fade + 1, p.hot, 0.9 * fade);
  strokeEllipse(ctx, cx, cy, R * 1.1, R * 0.28, -0.1, 6 * fade + 1, p.secondary, 0.8 * fade);
  radialLines(ctx, cx, cy, 30, R * 0.3, R * 1.15, sf.spin * 0.2, 3, p.hot, 0.6 * fade, 211);
}

// --- KAGE: midnight bamboo-moon shadow domain + kunai storm ------------------

function kageMoonArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const gy = scene.fighterY;
  // Colossal full moon.
  const mx = wx(sf, scene, 90);
  const my = top + 150;
  const eclipse = sf.timeline >= 24 ? clamp01((sf.timeline - 24) / 6) : 0;
  fillDisc(ctx, mx, my, 210 * k, p.accent, 0.1 * k);
  fillDisc(ctx, mx, my, 150, p.accent, 0.45 * k);
  fillDisc(ctx, mx, my, 132, p.hot, 0.3 * k);
  strokeRing(ctx, mx, my, 156, 3, p.primary, 0.6 * k);
  if (eclipse > 0) {
    ctx.globalCompositeOperation = 'source-over';
    fillDisc(ctx, mx - 70 + 50 * eclipse, my - 18, 146, p.shadow, 0.95 * eclipse * k);
    ctx.globalCompositeOperation = 'lighter';
  }
  // Bamboo forest silhouettes across the arena (opaque ink).
  ctx.globalCompositeOperation = 'source-over';
  if (alpha(ctx, 0.92 * k)) {
    ctx.fillStyle = p.shadow;
    ctx.beginPath();
    const n = Math.ceil(W / 70) + 1;
    for (let i = 0; i < n; i++) {
      const bxw = left + i * 70 + hash(i + 2) * 40;
      const w = 9 + hash(i + 12) * 8;
      const lean = (hash(i + 22) - 0.5) * 40 + Math.sin(t * 0.05 + i) * 4;
      const h = gy - top + 10;
      ctx.moveTo(bxw, gy + 4);
      ctx.lineTo(bxw + lean, gy - h);
      ctx.lineTo(bxw + lean + w, gy - h);
      ctx.lineTo(bxw + w, gy + 4);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'lighter';
  // Moonlit rim on the stalks + drifting emerald mist.
  if (alpha(ctx, 0.35 * k)) {
    ctx.strokeStyle = p.primary;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const n = Math.ceil(W / 70) + 1;
    for (let i = 0; i < n; i++) {
      const bxw = left + i * 70 + hash(i + 2) * 40;
      const lean = (hash(i + 22) - 0.5) * 40 + Math.sin(t * 0.05 + i) * 4;
      const h = gy - top + 10;
      for (let node = 1; node < 6; node++) {
        const v = node / 6;
        const nx = bxw + lean * v;
        const ny = gy - h * v;
        ctx.moveTo(nx - 2, ny);
        ctx.lineTo(nx + 14, ny);
      }
    }
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const y = gy - 30 - i * 26;
    const x = left + ((t * (1.5 + i * 0.4) + i * 210) % (W + 400)) - 200;
    fillEllipse(ctx, x, y, 260, 22, 0, i % 2 === 0 ? p.primary : p.secondary, 0.08 * k);
  }
}

function kageKunaiStorm(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  if (sf.timeline < 4 || sf.timeline >= 30) return;
  const p = c.palette;
  const t = tt(sf);
  const k = sf.timeline < 8 ? rangeT(sf, 4, 8) : 1 - rangeT(sf, 26, 30);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const H = scene.fighterY - top;
  // Kunai raining diagonally across the entire screen.
  const n = pc(22);
  for (let i = 0; i < n; i++) {
    const h = hash(i + 301);
    const life = (t * (0.035 + h * 0.03) + h) % 1;
    const x = left + ((hash(i + 7) * W + life * 520) % W);
    const y = top + life * (H + 60) - 30;
    const ang = 0.9 + (hash(i + 3) - 0.5) * 0.25;
    fillRibbon(ctx, x - Math.cos(ang) * 90, y - Math.sin(ang) * 90, x, y, 2.5, 0, i % 2 === 0 ? p.primary : p.secondary, 0.5 * k);
    fillDiamond(ctx, x, y, 22, 6, ang, p.hot, 0.9 * k);
  }
}

// --- RAJA: blazing Muay Thai ritual ring + golden pillar of light ------------

function rajaRitualArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const gy = scene.fighterY;
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  // Golden ring canvas glow.
  fillEllipse(ctx, scene.fighterX, gy + 6, W * 0.55, 40, 0, p.accent, 0.16 * k);
  // Blazing ring ropes (red / gold / blue lineage) with corner posts.
  const postL = scene.fighterX - 440;
  const postR = scene.fighterX + 440;
  for (let r = 0; r < 3; r++) {
    const y = gy - 48 - r * 46;
    const color = r === 0 ? p.secondary : r === 1 ? p.accent : p.primary;
    const sag = 6 + r * 2;
    fillRibbon(ctx, left, y, left + W, y, 5, sag, color, 0.5 * k);
    fillRibbon(ctx, left, y, left + W, y, 1.5, sag, p.hot, 0.6 * k);
  }
  for (let side = 0; side < 2; side++) {
    const px = side === 0 ? postL : postR;
    fillRibbon(ctx, px, gy + 4, px, gy - 170, 10, 0, p.accent, 0.55 * k);
    fillDisc(ctx, px, gy - 172, 12, p.hot, 0.8 * k);
  }
  // Ritual flames ringing the canvas.
  const n = 14;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU + sf.spin * 0.04;
    const fx = scene.fighterX + Math.cos(ang) * 400;
    const fy = gy + 4 + Math.sin(ang) * 26;
    const h = (60 + hash(i) * 50) * (0.85 + 0.15 * Math.sin(t * 0.6 + i)) * k;
    fillFlame(ctx, fx, fy, 30, h, Math.sin(t * 0.4 + i) * 8, i % 2 === 0 ? p.primary : p.secondary, 0.45 * k);
  }
  // Giant roaring spectral tiger spirit looming behind Raja.
  if (sf.timeline < c.finisherFrame) {
    const jaw = sf.stage === 'flash' ? 0.3 + 0.7 * sf.load.surge : 0.25 + 0.15 * Math.sin(t * 0.3);
    drawTigerHead(ctx, wx(sf, scene, -20), gy - 330, 2.3 + 0.2 * k, p, 0.55 * k, clamp01(jaw));
  }
}

function rajaGoldenPillar(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 20) return;
  const p = c.palette;
  const u = age / 20;
  const k = u < 0.25 ? 1 : 1 - (u - 0.25) / 0.75;
  const B = finisherMul;
  const px = wx(sf, scene, c.vfx.impactX);
  const top = scene.boundsTop - 40;
  const gy = scene.fighterY + 8;
  const W = (120 + 90 * (1 - u)) * B * easeOut(Math.min(1, (age + 1) / 3));
  // Sky-splitting golden pillar of light.
  fillRibbon(ctx, px, gy, px, top, W, 0, p.accent, 0.4 * k);
  fillRibbon(ctx, px, gy, px, top, W * 0.55, 0, p.primary, 0.6 * k);
  fillRibbon(ctx, px, gy, px, top, W * 0.18, 0, p.hot, 0.95 * k);
  strokeEllipse(ctx, px, gy - 4, 60 + 320 * u, 12 + 30 * u, 0, 8 * k + 1, p.accent, 0.85 * k);
  // Colossal spectral tiger jaws snapping shut on the finisher.
  const jy = scene.fighterY + c.vfx.impactY;
  const gap = 160 * (1 - clamp01(age / 3)) + 10;
  const S = 1.6 * B;
  for (let f = -2; f <= 2; f++) {
    const fx = px + f * 30 * S;
    fillCone(ctx, fx, jy - gap - 90 * S, Math.PI / 2, 110 * S, 16 * S, p.secondary, 0.55 * k);
    fillCone(ctx, fx, jy - gap - 90 * S, Math.PI / 2, 100 * S, 8 * S, p.hot, 0.95 * k);
    fillCone(ctx, fx, jy + gap + 80 * S, -Math.PI / 2, 92 * S, 14 * S, p.secondary, 0.55 * k);
    fillCone(ctx, fx, jy + gap + 80 * S, -Math.PI / 2, 84 * S, 7 * S, p.hot, 0.95 * k);
  }
  if (age >= 3 && age < 8) fillStar(ctx, px, jy, 20 * B, 220 * B, 12, sf.spin, p.hot, 0.85 * (1 - (age - 3) / 5));
}

// --- KUROGANE: crimson-gold lightning storm + screen-splitting judgment ----

function kuroganeStormArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const gy = scene.fighterY;
  // Pitch-black sky.
  ctx.globalCompositeOperation = 'source-over';
  if (alpha(ctx, 0.55 * k)) {
    ctx.fillStyle = '#030004';
    ctx.fillRect(left, top, W, gy - top - 40);
  }
  ctx.globalCompositeOperation = 'lighter';
  // Jagged crimson-gold lightning strikes hammering the arena.
  // Reduced motion trades the rapid strobe for a slow swell per strike.
  const period = scene.calm ? 30 : 5;
  const strikeSeed = Math.floor(t / period);
  const flashOn = scene.calm || t % period < 3;
  if (scene.calm) k *= 0.5 * Math.sin(((t % period) / period) * Math.PI);
  if (flashOn) {
    for (let b = 0; b < 3; b++) {
      const h = hash(strikeSeed * 3 + b);
      if (h < 0.3) continue;
      const x = left + hash(strikeSeed * 7 + b * 13) * W;
      const color = b % 2 === 0 ? p.primary : p.secondary;
      strokeBolt(ctx, x + 40, top, x, gy, 14, 26, strikeSeed * 11 + b, color, 6, 0.55 * k);
      strokeBolt(ctx, x + 40, top, x, gy, 14, 26, strikeSeed * 11 + b, p.hot, 2, 0.95 * k);
      fillEllipse(ctx, x, gy + 2, 70, 10, 0, color, 0.6 * k);
    }
  }
}

function kuroganeJudgmentSplit(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 16) return;
  const p = c.palette;
  const u = age / 16;
  const k = u < 0.3 ? 1 : 1 - (u - 0.3) / 0.7;
  const B = finisherMul;
  const px = wx(sf, scene, c.vfx.impactX);
  const top = scene.boundsTop - 40;
  const bottom = scene.boundsTop + scene.boundsHeight + 40;
  const grow = easeOut(Math.min(1, (age + 1) / 3));
  // Apocalyptic screen-splitting vertical judgment beam, top to bottom of the screen.
  const W = (110 + 120 * (1 - u)) * B * grow;
  fillRibbon(ctx, px, bottom, px, top, W, 0, p.primary, 0.5 * k);
  fillRibbon(ctx, px, bottom, px, top, W * 0.5, 0, p.secondary, 0.7 * k);
  fillRibbon(ctx, px, bottom, px, top, W * 0.16, 0, p.hot, k);
  // The screen splits apart along the beam.
  const split = 14 * grow * k;
  ctx.globalCompositeOperation = 'source-over';
  if (alpha(ctx, 0.9 * k)) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(px - W * 0.5 - split - 6, top, 6, bottom - top);
    ctx.fillRect(px + W * 0.5 + split, top, 6, bottom - top);
  }
  ctx.globalCompositeOperation = 'lighter';
  radialLines(ctx, px, scene.fighterY + c.vfx.impactY, 26, 80, 700 * B, 0, 4, p.hot, 0.6 * k, 233);
}

// --- VOLT: generator electric grid + full-viewport overload discharge ------

function voltTurbineArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const gy = scene.fighterY;
  // Electric floor grid glow
  fillEllipse(ctx, scene.fighterX, gy + 8, W * 0.52, 36, 0, p.primary, 0.16 * k);
  if (alpha(ctx, 0.28 * k)) {
    ctx.strokeStyle = p.primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = 76;
    const shift = (t * 4) % step;
    for (let x = left - shift; x < left + W + step; x += step) {
      ctx.moveTo(x, gy - 8);
      ctx.lineTo(x + (x - scene.fighterX) * 0.25, gy + 58);
    }
    ctx.moveTo(left, gy + 4);
    ctx.lineTo(left + W, gy + 4);
    ctx.moveTo(left, gy + 24);
    ctx.lineTo(left + W, gy + 24);
    ctx.stroke();
  }
  // Twin background Tesla coil bolts
  const period = scene.calm ? 28 : 4;
  const seed = Math.floor(t / period);
  const coilMul = scene.calm ? 0.55 * Math.sin(((t % period) / period) * Math.PI) : 1;
  for (let side = -1; side <= 1; side += 2) {
    const cx = scene.fighterX + side * 340;
    strokeBolt(ctx, cx, top, cx + side * 16, gy, 12, 22, seed * 9 + side, side < 0 ? p.primary : p.secondary, 6, 0.5 * k * coilMul);
    strokeBolt(ctx, cx, top, cx + side * 16, gy, 12, 22, seed * 9 + side, p.hot, 2, 0.88 * k * coilMul);
    fillEllipse(ctx, cx + side * 16, gy + 2, 64, 10, 0, p.primary, 0.45 * k * coilMul);
  }
}

function voltOverloadDischarge(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 18) return;
  const p = c.palette;
  const u = age / 18;
  const k = u < 0.25 ? 1 : 1 - (u - 0.25) / 0.75;
  const B = finisherMul;
  const px = wx(sf, scene, c.vfx.impactX);
  const py = scene.fighterY + c.vfx.impactY;
  const e = easeOut(u);
  // Full-viewport electric shock ring + forked bolts radiating from impact
  strokeRing(ctx, px, py, (80 + 620 * e) * B, 18 * k + 2, p.primary, 0.85 * k);
  strokeRing(ctx, px, py, (50 + 460 * e) * B, 10 * k + 1, p.secondary, 0.8 * k);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + 0.25;
    const len = (240 + 420 * e) * B;
    const ex = px + Math.cos(ang) * len;
    const ey = py + Math.sin(ang) * len;
    strokeBolt(ctx, px, py, ex, ey, 10, 20, age * 7 + i * 13, i % 2 === 0 ? p.primary : p.secondary, 5 * k + 1, 0.78 * k);
    strokeBolt(ctx, px, py, ex, ey, 10, 20, age * 7 + i * 13, p.hot, 2 * k + 0.5, 0.95 * k);
  }
  fillDisc(ctx, px, py, 140 * B * k, p.hot, 0.35 * k);
}

// --- HANA: aurora sanctum + screen-wide diamond frost-bloom shatter --------

function hanaGlacierArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const top = scene.boundsTop;
  const gy = scene.fighterY;
  // Undulating aurora curtains across the upper sky
  for (let b = 0; b < 3; b++) {
    const y0 = top + 76 + b * 46;
    const bend = Math.sin(t * 0.08 + b * 1.4) * 38;
    fillRibbon(ctx, left, y0, left + W, y0 + 20, 32 - b * 5, bend, b % 2 === 0 ? p.primary : p.secondary, 0.2 * k);
  }
  // Rising crystalline ice spires flanking the arena
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tier = i >> 1;
    const sx = scene.fighterX + side * (220 + tier * 130);
    const sh = (130 + tier * 50) * k;
    fillCone(ctx, sx, gy + 6, -Math.PI * 0.5 + side * 0.06, sh, 24 + tier * 4, i % 2 === 0 ? p.primary : p.secondary, 0.32 * k);
    fillCone(ctx, sx, gy + 6, -Math.PI * 0.5 + side * 0.06, sh * 0.82, 8, p.hot, 0.55 * k);
  }
}

function hanaGlacialShatter(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 18) return;
  const p = c.palette;
  const u = age / 18;
  const k = u < 0.28 ? 1 : 1 - (u - 0.28) / 0.72;
  const B = finisherMul;
  const px = wx(sf, scene, c.vfx.impactX);
  const py = scene.fighterY + c.vfx.impactY;
  const e = easeOut(u);
  // Screen-wide diamond frost-bloom & crystal shard shatter
  fillStar(ctx, px, py, 24 * B, (220 + 380 * e) * B, 8, sf.spin * 0.2, p.primary, 0.35 * k);
  strokeRing(ctx, px, py, (70 + 540 * e) * B, 14 * k + 2, p.primary, 0.8 * k);
  strokeRing(ctx, px, py, (45 + 390 * e) * B, 8 * k + 1, p.secondary, 0.75 * k);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * TAU + 0.14;
    const dist = (60 + 480 * e) * B * (0.7 + 0.3 * hash(i + 19));
    fillDiamond(ctx, px + Math.cos(ang) * dist, py + Math.sin(ang) * dist, (62 + 24 * k) * B, 18 * k + 4, ang, i % 3 === 0 ? p.hot : i % 2 === 0 ? p.primary : p.secondary, 0.85 * k);
  }
}

// --- REXX: blazing crimson-gold sun + massive horizontal solar detonation --

function rexxSolarArena(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
  k: number,
): void {
  const p = c.palette;
  const t = tt(sf);
  const left = scene.boundsLeft;
  const W = scene.boundsWidth;
  const gy = scene.fighterY;
  // Blazing crimson-gold sun disc in the sky
  const sx = wx(sf, scene, 40);
  const sy = scene.boundsTop + 148;
  fillDisc(ctx, sx, sy, 210 * k, p.primary, 0.16 * k);
  fillStar(ctx, sx, sy, 92 * k, 280 * k, 16, sf.spin * 0.06, p.secondary, 0.24 * k);
  fillDisc(ctx, sx, sy, 86 * k, p.secondary, 0.36 * k);
  fillDisc(ctx, sx, sy, 48 * k, p.hot, 0.65 * k);
  // Rising ember flame curtains along the floor
  const step = 64;
  for (let x = left; x < left + W + step; x += step) {
    const h = (70 + hash(Math.round(x * 0.1)) * 70) * k * (0.85 + 0.15 * Math.sin(t * 0.5 + x * 0.03));
    fillFlame(ctx, x, gy + 10, 44, h, Math.sin(t * 0.4 + x * 0.02) * 12, Math.round(x / step) % 2 === 0 ? p.primary : p.accent, 0.36 * k);
  }
}

function rexxSolarDetonation(
  ctx: CanvasRenderingContext2D,
  sf: SuperAnimFrame,
  c: SuperChoreography,
  scene: SuperVfxScene,
): void {
  const age = sf.timeline - c.finisherFrame;
  if (age < 0 || age >= 18) return;
  const p = c.palette;
  const u = age / 18;
  const k = u < 0.28 ? 1 : 1 - (u - 0.28) / 0.72;
  const B = finisherMul;
  const px = wx(sf, scene, c.vfx.impactX);
  const py = scene.fighterY + c.vfx.impactY;
  const left = scene.boundsLeft - 40;
  const right = scene.boundsLeft + scene.boundsWidth + 40;
  const e = easeOut(u);
  // Massive horizontal solar flame cleave slashing across the entire viewport
  const H = (86 + 74 * (1 - u)) * B * easeOut(Math.min(1, (age + 1) / 3));
  fillRibbon(ctx, left, py + 24, right, py - 24, H, -18, p.primary, 0.52 * k);
  fillRibbon(ctx, left, py + 24, right, py - 24, H * 0.52, -14, p.secondary, 0.76 * k);
  fillRibbon(ctx, left, py + 24, right, py - 24, H * 0.16, -10, p.hot, k);
  // Sunflare burst at the center
  fillStar(ctx, px, py, 24 * B, (220 + 420 * e) * B, 14, sf.spin * 0.25, p.secondary, 0.55 * k);
  strokeRing(ctx, px, py, (70 + 560 * e) * B, 16 * k + 2, p.primary, 0.85 * k);
  strokeRing(ctx, px, py, (45 + 380 * e) * B, 8 * k + 1, p.hot, 0.9 * k);
}
