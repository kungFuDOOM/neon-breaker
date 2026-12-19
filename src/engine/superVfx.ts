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
  ctx.save();

  // Domain darkening after the flash (the flash has its own darkened backdrop).
  if (sf.stage !== 'flash' && sf.darken > 0.01) {
    ctx.globalAlpha = sf.darken * 0.7;
    ctx.fillStyle = choreo.palette.shadow;
    ctx.fillRect(scene.boundsLeft, scene.boundsTop, scene.boundsWidth, scene.boundsHeight);
  }

  if (sf.fighterId === 'kurogane') {
    drawKuroganeEclipseSky(ctx, sf, scene);
  }

  ctx.translate(scene.fighterX, scene.fighterY);
  ctx.scale(sf.facing, 1);
  ctx.globalCompositeOperation = 'lighter';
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
  ctx.save();
  ctx.translate(scene.fighterX, scene.fighterY);
  ctx.scale(sf.facing, 1);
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
  }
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
    risingEmbers(ctx, bx, 0, 150, 300, c.vfx.particleCount, t, p.primary, p.accent, 0.9 * k, 11);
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
    const R = c.vfx.burstRadius * (0.2 + 0.8 * b);
    fillDisc(ctx, cx, cy, R * 0.85, p.primary, 0.3 * fade);
    fillDisc(ctx, cx, cy, R * 0.5, p.hot, 0.55 * fade);
    fillStar(ctx, cx, cy, R * 0.45, R * 1.55, 16, sf.spin, p.secondary, 0.55 * fade);
    strokeRing(ctx, cx, cy, R, 12 * fade + 2, p.accent, 0.85 * fade);
    strokeRing(ctx, cx, cy, R * 1.25, 4, p.primary, 0.6 * fade);
    radialDebris(ctx, cx, cy, c.vfx.particleCount, R * 1.2, 0.5, sf.burst * 10, 7, p.hot, p.accent, 0.9 * fade, 23);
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
      for (let i = 0; i < c.vfx.particleCount; i++) {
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
    const R = c.vfx.burstRadius * (0.3 + 0.7 * b);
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
    if (sf.timeline >= -16) {
      const lock = rangeT(sf, -16, -10);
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
    const d = c.vfx.burstRadius * 1.6 * easeOut(sf.burst);
    for (let i = 0; i < c.vfx.particleCount; i++) {
      const ang = (i / c.vfx.particleCount) * TAU + hash(i) * 0.5;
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
    const rx = c.vfx.burstRadius * 2.2 * b + 40;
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
    for (let i = 0; i < c.vfx.particleCount; i++) {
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
    const R = c.vfx.burstRadius;
    strokeRing(ctx, NYX_RX, NYX_RY, R * (1 - b) * (1 - b) + 6, 8 * fade + 2, p.hot, fade);
    strokeRing(ctx, NYX_RX, NYX_RY, R * 1.5 * easeOut(b), 14 * fade + 2, p.primary, 0.85 * fade);
    strokeRing(ctx, NYX_RX, NYX_RY, R * 1.2 * easeOut(b), 5, p.secondary, 0.85 * fade);
    fillStar(ctx, NYX_RX, NYX_RY, 10, R * (0.4 + 0.9 * b), 8, sf.spin, p.hot, 0.75 * fade);
    if (b < 0.3) fillDisc(ctx, NYX_RX, NYX_RY, R * 0.5, p.hot, 0.6 * (1 - b / 0.3));
    radialDebris(ctx, NYX_RX, NYX_RY, c.vfx.particleCount, R * 1.6 * easeOut(b), 0, 0, 5, p.hot, p.secondary, 0.9 * fade, 91);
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
  const n = c.vfx.particleCount;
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
  if (sf.phaseName === 'kuji-in-seal' || sf.phaseName === 'smoke-burst') {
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
    radialDebris(ctx, cx + R * 0.6, cy, c.vfx.particleCount, 90 + u * 120, 0.2, u * 12, 5, p.accent, p.secondary, 0.85 * k, 61);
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
    radialDebris(ctx, bx + 92, by - 200, c.vfx.particleCount, c.vfx.burstRadius * easeOut(sf.burst), 0.4, sf.burst * 10, 6, p.accent, p.hot, 0.9 * fade, 17);
    strokeRing(ctx, bx + 92, by - 200, c.vfx.burstRadius * easeOut(sf.burst), 8 * fade + 1, p.primary, 0.85 * fade);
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
  if (sf.phaseName === 'odachi-unsheathe' || sf.phaseName === 'thruster-draw') {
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
    radialDebris(ctx, px, -80, c.vfx.particleCount, 60 + vAge * 22, 0.5, vAge, 6, p.secondary, p.primary, 0.9 * fade, 29);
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
  const cy = top + height * 0.5;
  switch (fighterId) {
    case 'kael':
      for (let i = 0; i < 18; i++) {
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
        const x = left + ((i / 10) * width + elapsed * 12) % width;
        const y = top + 12 + hash(i) * (height - 50);
        if (alpha(ctx, 0.35)) {
          ctx.strokeStyle = i % 2 === 0 ? p.primary : p.secondary;
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, 14, 36);
        }
      }
      break;
    case 'raja':
      for (let i = 0; i < 14; i++) {
        const x = left + (i / 14) * width - ((elapsed * 10) % (width / 14));
        fillCone(ctx, x, top - 4, Math.PI / 2 + 0.35, height * 0.75, 12, i % 2 === 0 ? p.secondary : p.primary, 0.32);
      }
      break;
    case 'kurogane':
      fillDisc(ctx, left + width * 0.82, cy, 46, p.primary, 0.3);
      fillStar(ctx, left + width * 0.82, cy, 44, 80, 14, elapsed * 0.04, p.secondary, 0.3);
      strokeBolt(ctx, left, top + 10, left + width, top + height - 10, 26, 16, Math.floor(elapsed / 2), p.primary, 2.5, 0.45);
      break;
  }
  ctx.restore();
}
