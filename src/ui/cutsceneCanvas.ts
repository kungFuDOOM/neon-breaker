// Draws sampled cutscene frames: graded stage art, fighters, props, weather, and comic panels.

import {
  ACTOR_PIXEL_SCALE,
  CUTSCENE_GROUND_Y,
  CUTSCENE_WORLD_H,
  CUTSCENE_WORLD_W,
  frameCamera,
  type ActorSample,
  type CutsceneFrame,
  type CutsceneParticles,
  type GradeId,
  type PanelFrameSample,
  type PropSample,
  type ShotSample,
} from '../engine/cutscene';
import { getFighterDef } from '../engine/fighters';
import { getFighterPalette, type PaletteId } from '../engine/palettes';
import { drawGlow, GlowSpriteCache } from '../engine/renderUtil';
import { getSpriteBodyScale, SPRITE_SOLE_EDGE } from '../engine/spriteScale';
import { hash01 } from '../engine/stageAtmosphere';
import { getStageDef } from '../engine/stages';
import type { FighterId, SpriteSheetKey, StageId } from '../engine/types';
import { paintProp, type PropBrush } from './cutsceneProps';

export type SheetImage = HTMLImageElement | HTMLCanvasElement;

export interface CutsceneAssets {
  getFighterSheet(id: FighterId, key: SpriteSheetKey, palette: PaletteId): SheetImage | null;
  getStageImage(id: StageId): HTMLImageElement | null;
}

const FRAME = 128;
/** Baked fighter frames carry a border for the lit edge. */
const BAKED = FRAME + 4;
const MAX_BAKED_FRAMES = 220;
const TAU = Math.PI * 2;
/** World units covered by one pixel of the prop layer. */
const PROP_PIXEL = 1.6;

type GradeOp = readonly [op: GlobalCompositeOperation, alpha: number, top: string, middle: string, bottom: string];

interface Grade {
  ops: readonly GradeOp[];
  /** Ambient light on the fighters. */
  tint: string;
  tintAmount: number;
  rim: string;
}

const GRADES: Record<GradeId, Grade> = {
  none: { ops: [], tint: '#0a1030', tintAmount: 0, rim: '#ffffff' },
  emberNight: {
    ops: [
      ['multiply', 0.45, '#5a2a3a', '#ff9a6a', '#8a4a3a'],
      ['screen', 0.3, '#200408', '#a8380c', '#3a1008'],
    ],
    tint: '#ff6a2a',
    tintAmount: 0.1,
    rim: '#ffb066',
  },
  crimsonDusk: {
    ops: [
      ['multiply', 0.5, '#8a2a4a', '#d9607a', '#5a2a44'],
      ['screen', 0.24, '#3a0414', '#8a1030', '#20040e'],
    ],
    tint: '#c21e44',
    tintAmount: 0.1,
    rim: '#ff8aa0',
  },
  paleMoon: {
    ops: [
      ['saturation', 0.9, '#808080', '#808080', '#808080'],
      ['color', 0.35, '#4a68b8', '#7a94d0', '#38507a'],
      ['screen', 0.5, '#5a6484', '#3c4a70', '#1a2238'],
    ],
    tint: '#9ab4e8',
    tintAmount: 0.12,
    rim: '#eaf2ff',
  },
  dawnGold: {
    ops: [
      ['color', 0.5, '#8a6ac0', '#ff9a5c', '#c07a5a'],
      ['screen', 0.5, '#5a3a78', '#d9743c', '#3a2028'],
      ['soft-light', 0.55, '#ffd0c0', '#ffe9a8', '#c08a5a'],
    ],
    tint: '#ffb066',
    tintAmount: 0.13,
    rim: '#fff0c4',
  },
  neonNight: {
    ops: [
      ['multiply', 0.5, '#4a4ab8', '#8a6ad9', '#5a5aa8'],
      ['screen', 0.24, '#0c0a3a', '#4a1470', '#0a2a4a'],
    ],
    tint: '#4a3ab8',
    tintAmount: 0.12,
    rim: '#8af7ff',
  },
  blizzardWhite: {
    ops: [
      ['screen', 0.55, '#a8c4dc', '#c4dcec', '#8aa4bc'],
      ['saturation', 0.4, '#808080', '#808080', '#808080'],
    ],
    tint: '#d6ecff',
    tintAmount: 0.18,
    rim: '#ffffff',
  },
  starlight: {
    ops: [
      ['color', 0.72, '#3a2a9a', '#5a4ac0', '#2a3a8a'],
      ['multiply', 0.35, '#5a5ab0', '#a89af0', '#6a6ab8'],
      ['screen', 0.2, '#1a0a4a', '#3a2a8a', '#0a1a4a'],
    ],
    tint: '#5a4ad0',
    tintAmount: 0.14,
    rim: '#d9c4ff',
  },
  moonlit: {
    ops: [
      ['multiply', 0.45, '#5a78b8', '#8aa4d9', '#4a5f98'],
      ['screen', 0.16, '#101c4a', '#24407a', '#0a1430'],
    ],
    tint: '#3a5aa8',
    tintAmount: 0.14,
    rim: '#cfe0ff',
  },
};

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return ctx;
}

export class CutscenePainter {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly assets: CutsceneAssets;
  private readonly heroPalette: PaletteId;
  private readonly heroId: FighterId;
  private readonly glows = new GlowSpriteCache(48);
  private readonly backdrops = new Map<string, HTMLCanvasElement>();
  private readonly bakedFrames = new Map<string, HTMLCanvasElement>();
  private readonly portraits = new Map<string, HTMLCanvasElement>();
  private readonly halftones = new Map<string, HTMLCanvasElement>();
  private readonly propCanvas = createCanvas(1, 1);
  private readonly propCtx = context2d(this.propCanvas);
  private propPixel = 1;

  constructor(
    canvas: HTMLCanvasElement,
    assets: CutsceneAssets,
    hero: { fighterId: FighterId; palette: PaletteId },
  ) {
    this.canvas = canvas;
    this.ctx = context2d(canvas);
    this.assets = assets;
    this.heroId = hero.fighterId;
    this.heroPalette = hero.palette;
  }

  /** Sets the picture size in device pixels. */
  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.propPixel = Math.max(1, Math.max(w / CUTSCENE_WORLD_W, h / CUTSCENE_WORLD_H) * PROP_PIXEL);
    this.propCanvas.width = Math.ceil(w / this.propPixel);
    this.propCanvas.height = Math.ceil(h / this.propPixel);
    this.halftones.clear();
  }

  /** `calm` removes shake and softens flashes for players who prefer reduced motion. */
  draw(frame: CutsceneFrame, calm = false): void {
    const { ctx, canvas } = this;
    const view: Rect = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    const shake = calm ? { x: 0, y: 0 } : frame.shake;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (frame.shot) {
      this.drawShot(frame.shot, view, shake, frame.sceneTime);
      if (frame.speedlines) this.drawSpeedlines(frame.speedlines, view, frame.sceneTime);
    } else {
      this.drawPanels(frame, view, shake);
    }

    const flash = calm ? frame.flash.alpha * 0.25 : frame.flash.alpha;
    this.fillView(frame.flash.color, flash);
    this.fillView(frame.fade.color, frame.fade.alpha);
  }

  dispose(): void {
    this.backdrops.clear();
    this.bakedFrames.clear();
    this.portraits.clear();
    this.halftones.clear();
  }

  private fillView(color: string, alpha: number): void {
    if (alpha <= 0.003) return;
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
  }

  // ---------- Looks ----------
  private paletteFor(hero: boolean): PaletteId {
    return hero ? this.heroPalette : 'default';
  }

  private accentFor(id: FighterId, hero: boolean): string {
    const palette = this.paletteFor(hero);
    return palette === 'default' ? getFighterDef(id).accentColor : getFighterPalette(id, palette).accentColor;
  }

  /** Stage art with a color grade applied once and reused every frame. */
  private getBackdrop(stageId: StageId, grade: GradeId): HTMLCanvasElement | HTMLImageElement | null {
    const image = this.assets.getStageImage(stageId);
    if (!image) return null;
    const { ops } = GRADES[grade];
    if (ops.length === 0) return image;
    const key = `${stageId}:${grade}`;
    const cached = this.backdrops.get(key);
    if (cached) return cached;
    const canvas = createCanvas(image.naturalWidth, image.naturalHeight);
    const ctx = context2d(canvas);
    ctx.drawImage(image, 0, 0);
    for (const [op, alpha, top, middle, bottom] of ops) {
      const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      grad.addColorStop(0, top);
      grad.addColorStop(0.58, middle);
      grad.addColorStop(1, bottom);
      ctx.globalCompositeOperation = op;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    this.backdrops.set(key, canvas);
    return canvas;
  }

  /** One sprite frame with ambient light, silhouette, and a lit edge baked in. */
  private getActorFrame(actor: ActorSample, grade: GradeId): HTMLCanvasElement | null {
    const palette = this.paletteFor(actor.hero);
    // A few steps are plenty for a fade and keep the cache small
    const dark = Math.round(actor.silhouette * 8) / 8;
    const { sheet, frame } = actor.pose;
    const key = `${actor.fighterId}:${palette}:${sheet}:${frame}:${grade}:${dark}`;
    const cached = this.bakedFrames.get(key);
    if (cached) return cached;
    const image = this.assets.getFighterSheet(actor.fighterId, sheet, palette);
    if (!image) return null;
    const count = Math.max(1, Math.floor(image.width / FRAME));
    const sx = (frame % count) * FRAME;
    const look = GRADES[grade];

    const body = createCanvas(BAKED, BAKED);
    const b = context2d(body);
    b.drawImage(image, sx, 0, FRAME, FRAME, 2, 2, FRAME, FRAME);
    b.globalCompositeOperation = 'source-atop';
    const wash = (color: string, amount: number): void => {
      if (amount <= 0) return;
      b.globalAlpha = amount;
      b.fillStyle = color;
      b.fillRect(0, 0, BAKED, BAKED);
    };
    wash(look.tint, look.tintAmount);
    wash('#070916', dark);

    const edge = createCanvas(BAKED, BAKED);
    const e = context2d(edge);
    e.drawImage(body, 0, 0);
    e.globalCompositeOperation = 'source-in';
    e.fillStyle = look.rim;
    e.fillRect(0, 0, BAKED, BAKED);

    const out = createCanvas(BAKED, BAKED);
    const o = context2d(out);
    o.globalAlpha = 0.32 + dark * 0.4;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1]]) o.drawImage(edge, dx, dy);
    o.globalAlpha = 1;
    o.drawImage(body, 0, 0);

    if (this.bakedFrames.size >= MAX_BAKED_FRAMES) this.bakedFrames.clear();
    this.bakedFrames.set(key, out);
    return out;
  }

  // ---------- Shots ----------
  private drawShot(shot: ShotSample, view: Rect, shake: { x: number; y: number }, t: number): void {
    const { ctx } = this;
    const cam = frameCamera(shot.camera, view.w, view.h, shake);
    const toWorld = (target: CanvasRenderingContext2D, pixel = 1): void => {
      const s = cam.scale / pixel;
      target.setTransform(s, 0, 0, s, (view.x - cam.left * cam.scale) / pixel, (view.y - cam.top * cam.scale) / pixel);
    };

    toWorld(ctx);
    ctx.imageSmoothingEnabled = true;
    this.drawBackdrop(shot.stageId, shot.grade, 1);
    if (shot.gradeTo) this.drawBackdrop(shot.stageId, shot.gradeTo, shot.gradeMix);
    const grade = shot.gradeTo && shot.gradeMix > 0.5 ? shot.gradeTo : shot.grade;

    this.drawParticles(shot.particles, 'back', view, cam.left, t);
    this.drawProps(shot.props, 'back', toWorld, t);
    for (const layer of ['back', 'front'] as const) {
      toWorld(ctx);
      for (const actor of shot.actors) if (actor.layer === layer) this.drawActor(actor, grade, t);
    }
    this.drawProps(shot.props, 'front', toWorld, t);
    this.drawParticles(shot.particles, 'front', view, cam.left, t);
  }

  private drawBackdrop(stageId: StageId, grade: GradeId, alpha: number): void {
    const { ctx } = this;
    // Fetch even at zero strength, so a grade shift never bakes in the middle of the blend
    const image = this.getBackdrop(stageId, grade);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    if (image) {
      ctx.drawImage(image, 0, 0, CUTSCENE_WORLD_W, CUTSCENE_WORLD_H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, CUTSCENE_WORLD_H);
      grad.addColorStop(0, '#070a1c');
      grad.addColorStop(0.75, getStageDef(stageId).accentColor);
      grad.addColorStop(1, '#0a0c18');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CUTSCENE_WORLD_W, CUTSCENE_WORLD_H);
    }
    ctx.globalAlpha = 1;
  }

  private drawActor(actor: ActorSample, grade: GradeId, t: number): void {
    if (actor.alpha <= 0.01) return;
    const image = this.getActorFrame(actor, grade);
    if (!image) return;
    const { ctx } = this;
    const accent = this.accentFor(actor.fighterId, actor.hero);
    const footY = CUTSCENE_GROUND_Y - actor.y;
    const lift = Math.max(0.35, 1 - actor.y / 160);
    const size = actor.scale;

    // Shadow, then light pooled on the floor
    const wide = actor.anim === 'down' ? 96 : 62;
    drawGlow(ctx, this.glows.contactShadow(), actor.x, CUTSCENE_GROUND_Y, wide * size * lift, 13 * size * lift, 0.95 * actor.alpha);
    ctx.globalCompositeOperation = 'lighter';
    if (actor.aura > 0) {
      const pulse = 0.88 + Math.sin(t * 7) * 0.12;
      const soft = this.glows.soft(accent);
      drawGlow(ctx, soft, actor.x, footY - 88 * size, 118 * size, 150 * size, actor.aura * 0.5 * pulse * actor.alpha);
      drawGlow(ctx, soft, actor.x, CUTSCENE_GROUND_Y + 2, 130 * size, 22 * size, actor.aura * 0.45 * actor.alpha);
      ctx.fillStyle = accent;
      for (let i = 0; i < 9; i++) {
        const k = (t * (0.5 + hash01(i * 3) * 0.5) + hash01(i * 7.7)) % 1;
        ctx.globalAlpha = Math.sin(k * Math.PI) * actor.aura * 0.9 * actor.alpha;
        const s = i % 3 === 0 ? 4 : 3;
        ctx.fillRect(actor.x + (hash01(i * 5.1) - 0.5) * 130 * size, footY - k * 190 * size, s, s);
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    const pixel =
      ACTOR_PIXEL_SCALE * size * getSpriteBodyScale(actor.fighterId, actor.pose.sheet, actor.pose.frame);
    // Held poses breathe a little so nobody turns into a statue
    const breath = actor.pose.sheet === 'reactions' && actor.anim !== 'down' ? 1 + Math.sin(t * 2.6) * 0.01 : 1;
    const blit = (flipY: 1 | -1, alpha: number, y: number): void => {
      ctx.save();
      ctx.translate(actor.x, y);
      ctx.scale(actor.facing * pixel, flipY * pixel * breath);
      ctx.globalAlpha = alpha * actor.alpha;
      ctx.drawImage(image, -FRAME / 2 - 2, -SPRITE_SOLE_EDGE - 2);
      ctx.restore();
    };
    ctx.imageSmoothingEnabled = false;
    blit(-1, 0.13, CUTSCENE_GROUND_Y + actor.y + 1);
    blit(1, 1, footY);
    ctx.globalAlpha = 1;
  }

  private drawProps(
    props: readonly PropSample[],
    layer: 'back' | 'front',
    toWorld: (target: CanvasRenderingContext2D, pixel?: number) => void,
    t: number,
  ): void {
    const visible = props.filter((p) => p.layer === layer && p.alpha > 0.01);
    if (visible.length === 0) return;
    const { ctx, propCtx: g } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, this.propCanvas.width, this.propCanvas.height);
    const after: Array<() => void> = [];

    for (const prop of visible) {
      const anchor = (target: CanvasRenderingContext2D, pixel?: number): void => {
        toWorld(target, pixel);
        target.translate(prop.x, CUTSCENE_GROUND_Y - prop.y);
        target.scale(prop.scale, prop.scale);
      };
      const glow: PropBrush['glow'] = (x, y, rx, ry, color, alpha) => {
        anchor(ctx);
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(ctx, this.glows.soft(color), x, y, rx, ry, alpha * prop.alpha);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      };
      anchor(g, this.propPixel);
      g.globalAlpha = prop.alpha;
      paintProp(
        {
          g,
          t,
          glow,
          glowOver: (...args) => after.push(() => glow(...args)),
          crisp: (draw) =>
            after.push(() => {
              ctx.save();
              anchor(ctx);
              ctx.globalAlpha = prop.alpha;
              draw(ctx);
              ctx.restore();
            }),
        },
        prop,
      );
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.propCanvas,
      0,
      0,
      this.propCanvas.width * this.propPixel,
      this.propCanvas.height * this.propPixel,
    );
    for (const draw of after) draw();
  }

  // ---------- Weather ----------
  /** Weather is a pure function of time: each piece loops on its own seeded path. */
  private drawParticles(
    layers: readonly CutsceneParticles[],
    layer: 'back' | 'front',
    view: Rect,
    cameraLeft: number,
    t: number,
  ): void {
    const { ctx } = this;
    const near = layer === 'front';
    const unit = Math.max(view.w / CUTSCENE_WORLD_W, view.h / CUTSCENE_WORLD_H) * (near ? 1.5 : 1);
    const drift = -cameraLeft * unit * (near ? 0.6 : 0.2);
    for (const spec of layers) {
      if ((spec.layer ?? 'back') !== layer) continue;
      ctx.setTransform(1, 0, 0, 1, view.x, view.y);
      ctx.globalCompositeOperation = 'source-over';
      const amount = (near ? 0.4 : 1) * (spec.density ?? 1);
      const each = (count: number, speedX: number, speedY: number, draw: (x: number, y: number, seed: number) => void): void => {
        const pad = 30 * unit;
        const w = view.w + pad * 2;
        const h = view.h + pad * 2;
        for (let i = 0; i < count * amount; i++) {
          const seed = hash01(i * 12.9 + (near ? 71 : 3));
          const pace = 0.65 + seed * 0.7;
          const x = hash01(i * 4.7 + 1) * w + t * speedX * unit * pace + drift;
          const y = hash01(i * 8.3 + 2) * h + t * speedY * unit * pace;
          draw((((x % w) + w) % w) - pad, (((y % h) + h) % h) - pad, seed);
        }
      };
      switch (spec.kind) {
        case 'rain':
          ctx.fillStyle = '#b8dcff';
          ctx.transform(1, 0, -0.18, 1, view.h * 0.09, 0);
          each(110, 0, 1050, (x, y, seed) => {
            ctx.globalAlpha = (near ? 0.42 : 0.26) * (0.5 + seed * 0.5);
            ctx.fillRect(x, y, Math.max(1, 1.4 * unit), (18 + seed * 20) * unit);
          });
          break;
        case 'embers':
          each(54, 22, -62, (x, y, seed) => {
            ctx.fillStyle = seed > 0.7 ? '#ffe08a' : seed > 0.3 ? '#ff9a3c' : '#ff5a26';
            ctx.globalAlpha = 0.45 + 0.45 * Math.sin(t * 5 + seed * 40);
            const s = (1.8 + seed * 2.4) * unit;
            ctx.fillRect(x + Math.sin(t * 1.6 + seed * 30) * 10 * unit, y, s, s);
          });
          break;
        case 'snow':
          ctx.fillStyle = '#ffffff';
          each(95, -46, 74, (x, y, seed) => {
            ctx.globalAlpha = 0.5 + seed * 0.45;
            const s = (1.8 + seed * 2.8) * unit;
            ctx.fillRect(x + Math.sin(t * 1.2 + seed * 25) * 12 * unit, y, s, s);
          });
          break;
        case 'petals':
          each(26, -40, 44, (x, y, seed) => {
            ctx.fillStyle = seed > 0.5 ? '#ffc2d6' : '#ff9ebc';
            ctx.globalAlpha = 0.85;
            const turn = Math.sin(t * 3 + seed * 40);
            ctx.fillRect(x + turn * 9 * unit, y, 5 * unit, (1.4 + Math.abs(turn) * 2.6) * unit);
          });
          break;
        case 'sparks':
          ctx.globalCompositeOperation = 'lighter';
          each(36, 130, -46, (x, y, seed) => {
            const life = Math.sin(t * 6 + seed * 50);
            if (life <= 0) return;
            ctx.fillStyle = seed > 0.5 ? '#8af7ff' : '#e8fff8';
            ctx.globalAlpha = life * 0.85;
            ctx.fillRect(x, y, (3 + seed * 7) * unit, 1.8 * unit);
          });
          break;
        case 'stars':
          ctx.globalCompositeOperation = 'lighter';
          each(64, 3, -7, (x, y, seed) => {
            const s = (1.4 + seed * 2.2) * unit;
            ctx.fillStyle = seed > 0.6 ? '#d9c4ff' : '#ffffff';
            ctx.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(t * 1.7 + seed * 40));
            ctx.fillRect(x, y, s, s);
            if (seed > 0.86) {
              ctx.fillRect(x - s * 2, y, s * 5, s);
              ctx.fillRect(x, y - s * 2, s, s * 5);
            }
          });
          break;
        case 'ash':
          each(44, -16, 30, (x, y, seed) => {
            ctx.fillStyle = seed > 0.5 ? '#8a8494' : '#5a4a58';
            ctx.globalAlpha = 0.65;
            const s = (1.6 + seed * 2.6) * unit;
            ctx.fillRect(x + Math.sin(t + seed * 30) * 12 * unit, y, s, s * 0.7);
          });
          break;
        case 'mist':
        case 'smoke': {
          const sprite = this.glows.soft(spec.kind === 'mist' ? '#a8c8dc' : '#4a3a48');
          each(9, spec.kind === 'mist' ? 16 : -20, 0, (x, _y, seed) => {
            const base = spec.kind === 'mist' ? 0.86 : 0.7;
            const y = view.h * (base - seed * 0.24) + Math.sin(t * 0.5 + seed * 20) * 8 * unit;
            drawGlow(ctx, sprite, x, y, (170 + seed * 120) * unit, (44 + seed * 40) * unit, spec.kind === 'mist' ? 0.2 : 0.42);
          });
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawSpeedlines(kind: 'radial' | 'horizontal', view: Rect, t: number): void {
    const { ctx } = this;
    const beat = Math.floor(t * 14);
    ctx.setTransform(1, 0, 0, 1, view.x, view.y);
    ctx.fillStyle = '#ffffff';
    if (kind === 'horizontal') {
      for (let i = 0; i < 26; i++) {
        const seed = hash01(i * 5.3 + 2);
        const w = view.w * (0.14 + seed * 0.34);
        const speed = view.w * (1.5 + seed * 1.6);
        const x = view.w - ((hash01(i * 9.1) * (view.w + w) + t * speed) % (view.w + w));
        const y = hash01(i * 3.7) * view.h;
        // Thin out the middle so the runner stays readable
        ctx.globalAlpha = 0.08 + 0.3 * Math.abs(y / view.h - 0.5);
        ctx.fillRect(x, y, w, Math.max(1, view.h * (0.003 + seed * 0.004)));
      }
    } else {
      const cx = view.w / 2;
      const cy = view.h / 2;
      const outer = Math.hypot(cx, cy) * 1.1;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      for (let i = 0; i < 46; i++) {
        const a = (i / 46) * TAU + hash01(i + beat * 3) * 0.1;
        const inner = outer * (0.5 + hash01(i * 2 + beat) * 0.28);
        const half = 0.006 + hash01(i * 7 + beat) * 0.016;
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a - half) * outer, cy + Math.sin(a - half) * outer);
        ctx.lineTo(cx + Math.cos(a + half) * outer, cy + Math.sin(a + half) * outer);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Comic panels ----------
  private drawPanels(frame: CutsceneFrame, view: Rect, shake: { x: number; y: number }): void {
    const { ctx } = this;
    const accent = this.accentFor(this.heroId, true);
    ctx.fillStyle = '#080a18';
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.13;
    const stripe = view.h * 0.16;
    for (let x = -view.h + ((frame.sceneTime * stripe * 0.35) % (stripe * 2)); x < view.w + view.h; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, view.h);
      ctx.lineTo(x + stripe, view.h);
      ctx.lineTo(x + stripe + view.h * 0.5, 0);
      ctx.lineTo(x + view.h * 0.5, 0);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const margin = view.h * 0.045;
    const gutter = view.h * 0.034;
    const slant = Math.min(view.h * 0.09, view.w * 0.05);
    const inner = view.w - margin * 2 - gutter * (frame.panels.length - 1);
    const total = frame.panels.reduce((sum, p) => sum + p.weight, 0);
    let left = margin;
    frame.panels.forEach((panel, i) => {
      const width = (inner * panel.weight) / total;
      const first = i === 0;
      const last = i === frame.panels.length - 1;
      const x0 = left;
      const x1 = left + width;
      left = x1 + gutter;
      if (panel.reveal <= 0) return;
      // Frames slam in from alternating sides
      const slide = (1 - panel.reveal) * view.h * (i % 2 ? 0.9 : -0.9);
      const top = margin + slide + shake.y;
      const bottom = view.h - margin + slide + shake.y;
      const s = slant / 2;
      const corners: Array<[number, number]> = [
        [x0 + (first ? 0 : s), top],
        [x1 + (last ? 0 : s), top],
        [x1 - (last ? 0 : s), bottom],
        [x0 - (first ? 0 : s), bottom],
      ];
      const trace = (): void => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        for (const [x, y] of corners) ctx.lineTo(x, y);
        ctx.closePath();
      };
      const box: Rect = {
        x: x0 - (first ? 0 : s),
        y: top,
        w: width + (first ? 0 : s) + (last ? 0 : s),
        h: bottom - top,
      };

      ctx.save();
      trace();
      ctx.clip();
      this.drawShot(panel, box, { x: 0, y: 0 }, frame.sceneTime);
      if (panel.speedlines) this.drawSpeedlines(panel.speedlines, box, frame.sceneTime);
      if (panel.portrait) this.drawPortrait(panel, box);
      if (panel.halftone) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 0.5;
        ctx.drawImage(this.getHalftone(box), box.x, box.y);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      const stroke = Math.max(2, view.h * 0.009);
      ctx.lineJoin = 'miter';
      trace();
      ctx.strokeStyle = '#05060f';
      ctx.lineWidth = stroke * 2.6;
      ctx.stroke();
      ctx.strokeStyle = '#f4f7ff';
      ctx.lineWidth = stroke;
      ctx.stroke();
    });
  }

  private drawPortrait(panel: PanelFrameSample, box: Rect): void {
    const spec = panel.portrait;
    if (!spec) return;
    const { ctx } = this;
    const hero = spec.hero ?? false;
    // Narrow frames are filled edge to edge. Wide ones fade the sides of the art into the scene.
    const cover = box.w <= box.h * 1.2;
    const image = this.getPortraitArt(spec.fighterId, hero, spec.silhouette ?? 0, !cover, panel.grade);
    if (!image) return;
    const size = Math.max(box.h, cover ? box.w : 0) * 1.04 * spec.zoom;
    const cx = box.x + box.w * (cover ? 0.5 : (spec.x ?? 0.5));
    // Zoom around the eyes, about a third of the way down the art
    const y = box.y + box.h * 0.02 - (size - size / spec.zoom) * 0.3;
    const accent = this.accentFor(spec.fighterId, hero);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, this.glows.soft(accent), cx, box.y + box.h * 0.45, size * 0.75, size * 0.7, 0.55);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.translate(cx, y);
    ctx.scale(spec.flip ? -1 : 1, 1);
    ctx.drawImage(image, -size / 2, 0, size, size);
    ctx.restore();
  }

  private getPortraitArt(
    id: FighterId,
    hero: boolean,
    silhouette: number,
    soft: boolean,
    grade: GradeId,
  ): HTMLCanvasElement | null {
    const palette = this.paletteFor(hero);
    const key = `${id}:${palette}:${silhouette}:${soft}:${grade}`;
    const cached = this.portraits.get(key);
    if (cached) return cached;
    const source = this.assets.getFighterSheet(id, 'portrait', palette);
    if (!source) return null;
    const canvas = createCanvas(source.width, source.height);
    const ctx = context2d(canvas);
    const { width: w, height: h } = canvas;
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = GRADES[grade].tintAmount;
    ctx.fillStyle = GRADES[grade].tint;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = silhouette;
    ctx.fillStyle = '#070916';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    if (soft) {
      const fade = ctx.createLinearGradient(0, 0, w, 0);
      fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
      fade.addColorStop(0.16, '#000');
      fade.addColorStop(0.84, '#000');
      fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, w, h);
    }
    this.portraits.set(key, canvas);
    return canvas;
  }

  /** Printed dots that grow toward the bottom corner of a frame. */
  private getHalftone(box: Rect): HTMLCanvasElement {
    const key = `${Math.round(box.w)}x${Math.round(box.h)}`;
    const cached = this.halftones.get(key);
    if (cached) return cached;
    const canvas = createCanvas(box.w, box.h);
    const ctx = context2d(canvas);
    const step = Math.max(6, box.h * 0.026);
    ctx.fillStyle = '#05060f';
    ctx.beginPath();
    let row = 0;
    for (let y = box.h * 0.6; y < box.h + step; y += step * 0.5, row++) {
      for (let x = row % 2 ? step / 2 : 0; x < box.w + step; x += step) {
        const k = (y / box.h - 0.6) / 0.4 + (Math.abs(x / box.w - 0.5) - 0.35) * 0.6;
        const r = step * 0.46 * Math.min(1, k);
        if (r < 0.6) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, TAU);
      }
    }
    ctx.fill();
    this.halftones.set(key, canvas);
    return canvas;
  }
}
