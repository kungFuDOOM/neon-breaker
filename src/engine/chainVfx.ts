// Canvas effects for regular chain links and finishers: the glowing limb/weapon arc, the impact
// burst with its shock rings, and the finisher badge. No shadowBlur, no ctx.filter, no gradients
// built per frame. Geometry and escalation values come from comboChain.ts.

import { drawGlow, tintedRgba, type GlowSpriteCache } from './renderUtil';
import {
  getChainArc,
  getChainIntensity,
  type ChainArcShape,
  type ChainTier,
} from './comboChain';
import { GROUND_Y } from './types';
import type { Facing, FighterId, MoveId, PlayerIndex } from './types';

export const MAX_CHAIN_ARCS = 8;
export const MAX_CHAIN_BURSTS = 6;
export const CHAIN_BADGE_LIFE = 54;
export const CHAIN_BADGE_FONT = 'bold italic 19px Impact, "Arial Narrow", sans-serif';
export const CHAIN_BADGE_HEIGHT = 28;
const BADGE_PIP_PITCH = 9;
const BADGE_PAD_X = 10;
const MAX_BADGE_PIPS = 5;

/** What an attack trail is made of, layered over the shared arc. */
type ArcMaterial = 'flame' | 'blade' | 'impact' | 'plasma';

const ARC_MATERIAL: Readonly<Record<FighterId, ArcMaterial>> = {
  kael: 'flame',
  yumi: 'blade',
  gaius: 'impact',
  nyx: 'plasma',
  kage: 'blade',
  raja: 'flame',
  kurogane: 'blade',
  volt: 'plasma',
  hana: 'blade',
  rexx: 'flame',
};

export interface ChainArcFx {
  owner: PlayerIndex;
  /** Move this arc belongs to; it follows the fighter until that move ends. */
  moveStartFrame: number;
  shape: ChainArcShape;
  material: ArcMaterial;
  layers: number;
  tier: ChainTier;
  x: number;
  y: number;
  facing: Facing;
  color: string;
  secondary: string;
  age: number;
  maxAge: number;
}

export interface ChainBurstFx {
  x: number;
  y: number;
  facing: Facing;
  tier: ChainTier;
  radius: number;
  rings: number;
  rays: number;
  color: string;
  secondary: string;
  age: number;
  maxAge: number;
}

export interface ChainBadgeFx {
  text: string;
  step: number;
  color: string;
  age: number;
}

export function createChainArc(
  fighter: {
    playerIndex: PlayerIndex;
    fighterId: FighterId;
    moveStartFrame: number;
    x: number;
    y: number;
    facing: Facing;
  },
  moveId: MoveId,
  step: number,
  tier: ChainTier,
  color: string,
  secondary: string,
): ChainArcFx {
  const level = getChainIntensity(step, tier);
  return {
    owner: fighter.playerIndex,
    moveStartFrame: fighter.moveStartFrame,
    shape: getChainArc(fighter.fighterId, moveId, step, tier),
    material: ARC_MATERIAL[fighter.fighterId],
    layers: level.arcLayers,
    tier,
    x: fighter.x,
    y: fighter.y,
    facing: fighter.facing,
    color,
    secondary,
    age: 0,
    maxAge: Math.max(1, level.arcLife),
  };
}

export function createChainBurst(
  x: number,
  y: number,
  facing: Facing,
  step: number,
  tier: ChainTier,
  color: string,
  secondary: string,
): ChainBurstFx {
  const level = getChainIntensity(step, tier);
  return {
    x,
    y,
    facing,
    tier,
    radius: level.burstRadius,
    rings: level.rings,
    rays: level.rays,
    color,
    secondary,
    age: 0,
    maxAge: Math.max(1, level.burstLife),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Head and tail of the sweep, 0..1 along the arc. The head whips out, the tail chases it down. */
export function chainArcSweep(progress: number): { tail: number; head: number } {
  const p = clamp01(progress);
  const lead = clamp01(p * 2.6 + 0.3);
  const head = 1 - (1 - lead) * (1 - lead);
  const chase = clamp01((p - 0.3) / 0.7);
  return { tail: Math.min(head, Math.pow(chase, 1.7) * 0.92), head };
}

const ORBIT_FRONT = Math.PI * 2;
const ARC_SEGMENTS = 18;

/** Fills one tapered ribbon layer between two angles of the arc: a point at the tail, full at the head. */
function fillRibbon(
  ctx: CanvasRenderingContext2D,
  s: ChainArcShape,
  tailAng: number,
  headAng: number,
  fromAng: number,
  toAng: number,
  outer: number,
  thickness: number,
): void {
  const span = headAng - tailAng;
  if (Math.abs(span) < 0.02 || Math.abs(toAng - fromAng) < 0.02) return;
  const n = Math.max(3, Math.ceil(ARC_SEGMENTS * clamp01(Math.abs((toAng - fromAng) / span))));
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = fromAng + ((toAng - fromAng) * i) / n;
    const x = Math.cos(a) * s.rx * outer;
    const y = Math.sin(a) * s.ry * outer;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = n; i >= 0; i--) {
    const a = fromAng + ((toAng - fromAng) * i) / n;
    const u = clamp01((a - tailAng) / span);
    // Swells toward the head, then closes to a crisp tip
    const taper = Math.pow(u, 0.8) * Math.min(1, (1 - u) * 7 + 0.12);
    const r = outer - thickness * taper;
    ctx.lineTo(Math.cos(a) * s.rx * r, Math.sin(a) * s.ry * r);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Draws one pass of an arc. Orbiting arcs are split so the far side passes behind the fighter
 * ('back') and the near side in front of them ('front'); other arcs draw entirely in 'front'.
 */
export function drawChainArc(
  ctx: CanvasRenderingContext2D,
  arc: ChainArcFx,
  pass: 'back' | 'front',
): void {
  const s = arc.shape;
  if (pass === 'back' && !s.orbit) return;
  const p = clamp01(arc.age / arc.maxAge);
  const { tail, head } = chainArcSweep(p);
  const tailAng = s.from + (s.to - s.from) * tail;
  const headAng = s.from + (s.to - s.from) * head;

  let fromAng = tailAng;
  let toAng = headAng;
  if (s.orbit) {
    if (pass === 'back') toAng = Math.min(headAng, ORBIT_FRONT);
    else fromAng = Math.max(tailAng, ORBIT_FRONT);
    if (toAng <= fromAng) return;
  }

  const fade = 1 - p * p;
  const finisher = arc.tier === 'finisher';
  const w = s.width * (1.1 - p * 0.5);

  ctx.save();
  ctx.translate(Math.round(arc.x), Math.round(arc.y));
  ctx.scale(arc.facing, 1);
  ctx.translate(s.cx, s.cy);
  if (s.tilt !== 0) ctx.rotate(s.tilt);

  // Solid accent body first, so the fighter's color holds up on bright stages
  ctx.fillStyle = arc.color;
  ctx.globalAlpha = fade * (arc.tier === 'opener' ? 0.4 : pass === 'back' ? 0.5 : 0.66);
  fillRibbon(ctx, s, tailAng, headAng, fromAng, toAng, 1, w);

  ctx.globalCompositeOperation = 'lighter';
  if (arc.layers >= 3) {
    // Wide halo in the secondary color
    ctx.fillStyle = arc.secondary;
    ctx.globalAlpha = fade * (finisher ? 0.4 : 0.28);
    fillRibbon(ctx, s, tailAng, headAng, fromAng, toAng, 1.1, w * 1.7);
  }
  if (arc.layers >= 4) {
    // Finisher echo: a second, tighter crescent riding inside the first
    ctx.fillStyle = arc.color;
    ctx.globalAlpha = fade * 0.5;
    fillRibbon(ctx, s, tailAng, headAng, fromAng, toAng, 0.7, w * 0.6);
  }
  ctx.fillStyle = tintedRgba(arc.color, 1, 0.55);
  ctx.globalAlpha = fade * 0.75;
  fillRibbon(ctx, s, tailAng, headAng, fromAng, toAng, 0.99, w * 0.55);
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = fade * 0.95;
  fillRibbon(ctx, s, tailAng, headAng, fromAng, toAng, 0.97, w * (finisher ? 0.26 : 0.2));

  if (arc.tier !== 'opener') {
    drawArcMaterial(ctx, arc, fromAng, toAng, fade);
    const headVisible = !s.orbit || (pass === 'back') === headAng < ORBIT_FRONT;
    if (headVisible) {
      drawTipGlint(
        ctx,
        Math.cos(headAng) * s.rx * 0.94,
        Math.sin(headAng) * s.ry * 0.94,
        (finisher ? 30 : 17) * (1 - p),
        fade,
      );
    }
  }
  ctx.restore();
}

/** Four-point star riding the leading edge of the strike. */
function drawTipGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  arm: number,
  alpha: number,
): void {
  if (arm < 3) return;
  const waist = arm * 0.16;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x - arm, y);
  ctx.lineTo(x - waist, y - waist);
  ctx.lineTo(x, y - arm);
  ctx.lineTo(x + waist, y - waist);
  ctx.lineTo(x + arm, y);
  ctx.lineTo(x + waist, y + waist);
  ctx.lineTo(x, y + arm);
  ctx.lineTo(x - waist, y + waist);
  ctx.closePath();
  ctx.fill();
}

/** Flame licks, blade speed lines, impact shards or lightning along the outer edge. */
function drawArcMaterial(
  ctx: CanvasRenderingContext2D,
  arc: ChainArcFx,
  fromAng: number,
  toAng: number,
  fade: number,
): void {
  const s = arc.shape;
  const count = arc.tier === 'finisher' ? 9 : 5;
  const spanAng = toAng - fromAng;
  const dir = s.to >= s.from ? 1 : -1;
  const at = (a: number, r: number): [number, number] => [
    Math.cos(a) * s.rx * r,
    Math.sin(a) * s.ry * r,
  ];

  switch (arc.material) {
    case 'flame':
      for (let i = 0; i < count; i++) {
        const a = fromAng + (spanAng * (i + 0.5)) / count;
        const flick = 0.1 + 0.09 * Math.abs(Math.sin(arc.age * 0.8 + i * 2.1));
        const [x0, y0] = at(a - dir * 0.07, 0.98);
        const [x1, y1] = at(a + dir * 0.07, 0.98);
        const [tx, ty] = at(a - dir * 0.16, 1 + flick);
        ctx.globalAlpha = fade * 0.8;
        ctx.fillStyle = i % 2 === 0 ? arc.color : arc.secondary;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(tx, ty);
        ctx.lineTo(x1, y1);
        ctx.closePath();
        ctx.fill();
      }
      break;

    case 'blade':
      ctx.lineWidth = arc.tier === 'finisher' ? 2.5 : 1.5;
      for (let k = 0; k < 2; k++) {
        const r = 1.07 + k * 0.07;
        ctx.strokeStyle = k === 0 ? '#ffffff' : arc.secondary;
        ctx.globalAlpha = fade * (k === 0 ? 0.75 : 0.6);
        ctx.beginPath();
        const start = fromAng + spanAng * (0.35 + k * 0.12);
        for (let i = 0; i <= 8; i++) {
          const [x, y] = at(start + ((toAng - start) * i) / 8, r);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      break;

    case 'impact':
      for (let i = 0; i < count; i++) {
        const a = fromAng + (spanAng * (i + 0.5)) / count;
        const [x, y] = at(a, 1.06 + (arc.age / arc.maxAge) * (0.12 + (i % 3) * 0.08));
        const size = 5 + (i % 3) * 3;
        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = i % 2 === 0 ? arc.secondary : arc.color;
        ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
      }
      break;

    case 'plasma':
      ctx.lineWidth = arc.tier === 'finisher' ? 3 : 2;
      ctx.strokeStyle = arc.secondary;
      ctx.globalAlpha = fade * 0.9;
      ctx.beginPath();
      for (let i = 0; i <= count * 2; i++) {
        const [x, y] = at(
          fromAng + (spanAng * i) / (count * 2),
          1.04 + 0.08 * Math.sin(arc.age * 1.7 + i * 2.6),
        );
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
  }
}

/** Impact confirmation: a compact accent spark on links, a full shock ring burst on finishers. */
export function drawChainBurst(
  ctx: CanvasRenderingContext2D,
  burst: ChainBurstFx,
  glows: GlowSpriteCache,
): void {
  const t = clamp01(burst.age / burst.maxAge);
  const fade = 1 - t;
  const open = 1 - fade * fade * fade;
  const finisher = burst.tier === 'finisher';

  ctx.save();
  ctx.translate(Math.round(burst.x), Math.round(burst.y));

  // Brief obsidian starburst backing behind the additive flash so links pop on bright stages
  if (t < 0.35) {
    const backFade = 1 - t / 0.35;
    const spikes = finisher ? 8 : 6;
    const outerR = burst.radius * (finisher ? 0.64 : 0.48) * (0.85 + t * 0.5);
    const innerR = outerR * 0.38;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = backFade * (finisher ? 0.56 : 0.44);
    ctx.fillStyle = '#050712';
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / spikes;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'lighter';

  drawGlow(
    ctx,
    glows.hot(burst.color),
    0,
    0,
    burst.radius * 1.1,
    burst.radius * 1.1,
    fade * fade * (finisher ? 0.6 : 0.38),
  );

  // Expanding rings, thinning as they travel
  for (let i = 0; i < burst.rings; i++) {
    const r = burst.radius * (0.3 + open * (1 - i * 0.3));
    ctx.globalAlpha = fade * (i === 0 ? 0.95 : 0.75);
    ctx.strokeStyle = i === 0 ? burst.color : burst.secondary;
    ctx.lineWidth = (finisher ? 8 : 4) * fade + 1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    if (finisher) {
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * fade + 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, r - 4 * fade, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Tapered rays thrown out in the direction of the hit
  for (let i = 0; i < burst.rays; i++) {
    const spread = burst.rays > 1 ? i / (burst.rays - 1) - 0.5 : 0;
    const a = spread * (finisher ? 2.5 : 1.9);
    const len = burst.radius * (0.85 + (i % 3) * 0.24);
    const inner = burst.radius * (0.18 + open * 0.62);
    const outer = inner + len * fade;
    const half = (finisher ? 4.5 : 2.8) * fade + 0.4;
    const cx = Math.cos(a) * burst.facing;
    const cy = Math.sin(a);
    ctx.globalAlpha = fade * 0.92;
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : burst.color;
    ctx.beginPath();
    ctx.moveTo(cx * inner - cy * half, cy * inner + cx * half);
    ctx.lineTo(cx * outer, cy * outer);
    ctx.lineTo(cx * inner + cy * half, cy * inner - cx * half);
    ctx.closePath();
    ctx.fill();
  }

  // Finishers land with a crossed star flash and a shock ring rolling along the floor
  if (finisher) {
    if (t < 0.5) {
      drawTipGlint(ctx, 0, 0, burst.radius * 0.95 * (1 - t * 2) + 6, fade);
    }
    ctx.strokeStyle = burst.color;
    ctx.globalAlpha = fade * 0.8;
    ctx.lineWidth = 5 * fade + 1;
    ctx.beginPath();
    ctx.ellipse(
      0,
      GROUND_Y + 3 - Math.round(burst.y),
      burst.radius * (0.35 + open * 1.15),
      burst.radius * (0.06 + open * 0.17),
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
  ctx.restore();
}

function badgePips(step: number): number {
  return Math.max(2, Math.min(MAX_BADGE_PIPS, step));
}

/** Unscaled badge width for a measured label. */
export function chainBadgeWidth(textWidth: number, step: number): number {
  return Math.ceil(textWidth + badgePips(step) * BADGE_PIP_PITCH + 6 + BADGE_PAD_X * 2);
}

/** Badge opacity over its life: solid, then a quick fade. */
export function chainBadgeAlpha(age: number): number {
  if (age < 0 || age >= CHAIN_BADGE_LIFE) return 0;
  return clamp01((CHAIN_BADGE_LIFE - age) / 14);
}

/** Fast slam to rest size over the first ticks. Exactly 1 when motion is reduced. */
export function chainBadgePop(age: number, calm: boolean): number {
  if (calm || age >= 8) return 1;
  const u = Math.max(0, age) / 8;
  return 1 + 0.34 * (1 - u) * (1 - u);
}

/**
 * Finisher badge: one lit pip per link of the chain, then the callout. Drawn at (x, y) = the
 * outer edge and vertical center, growing inward from the side of the screen it belongs to.
 */
export function drawChainBadge(
  ctx: CanvasRenderingContext2D,
  badge: ChainBadgeFx,
  index: PlayerIndex,
  x: number,
  y: number,
  scale: number,
  width: number,
  calm: boolean,
): void {
  const alpha = chainBadgeAlpha(badge.age);
  if (alpha <= 0) return;
  const pop = chainBadgePop(badge.age, calm);
  const half = CHAIN_BADGE_HEIGHT / 2;
  const left = index === 0 ? 0 : -width;

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(scale * pop, scale * pop);
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';

  ctx.fillStyle = 'rgba(5, 8, 22, 0.88)';
  ctx.beginPath();
  ctx.moveTo(left + 7, -half);
  ctx.lineTo(left + width, -half);
  ctx.lineTo(left + width - 7, half);
  ctx.lineTo(left, half);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = badge.age < 4 && !calm ? '#ffffff' : badge.color;
  ctx.lineWidth = 2;
  ctx.stroke();

  const pips = badgePips(badge.step);
  for (let i = 0; i < pips; i++) {
    const px = left + BADGE_PAD_X + i * BADGE_PIP_PITCH;
    ctx.fillStyle = i === pips - 1 ? '#ffffff' : badge.color;
    ctx.beginPath();
    ctx.moveTo(px + 3, -6);
    ctx.lineTo(px + 8, -6);
    ctx.lineTo(px + 5, 6);
    ctx.lineTo(px, 6);
    ctx.closePath();
    ctx.fill();
  }

  const textX = left + BADGE_PAD_X + pips * BADGE_PIP_PITCH + 6;
  ctx.font = CHAIN_BADGE_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#04060e';
  ctx.strokeText(badge.text, textX, 1);
  ctx.fillStyle = tintedRgba(badge.color, 1, badge.age < 6 && !calm ? 0.9 : 0.3);
  ctx.fillText(badge.text, textX, 1);
  ctx.restore();
}

/** Adds an effect to a bounded list, dropping the oldest when full. */
export function pushBounded<T>(items: T[], item: T, max: number): void {
  if (items.length >= max) items.shift();
  items.push(item);
}
