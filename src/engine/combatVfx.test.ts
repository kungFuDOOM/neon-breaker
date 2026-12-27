import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createChainBurst, drawChainBurst } from './chainVfx';
import { createGameState } from './combat';
import { PROJECTILE_LIGHTS } from './combatLighting';
import { ArcadeRenderer } from './renderer';
import { GlowSpriteCache } from './renderUtil';
import {
  GROUND_Y,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  SUPER_FLASH_FRAMES,
  type DustPuff,
  type MoveStrength,
  type ProjectileState,
  type ProjectileVisualType,
  type VfxEventType,
} from './types';

interface DrawOp {
  op: 'drawImage' | 'fillRect' | 'fill' | 'stroke' | 'fillText' | 'strokeText';
  composite: GlobalCompositeOperation;
  alpha: number;
  fillStyle: string;
  strokeStyle: string;
  rect?: readonly [number, number, number, number];
}

interface MockCanvas2D {
  width: number;
  height: number;
  ctx: MockCtx;
  getContext(type: string): MockCtx | null;
}

interface MockCtx {
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  imageSmoothingEnabled: boolean;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowBlurWrites: number;
  filterWrites: number;
  saveCount: number;
  restoreCount: number;
  ops: DrawOp[];
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  transform(...args: number[]): void;
  setTransform(...args: number[]): void;
  clearRect(...args: number[]): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(...args: number[]): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(...args: number[]): void;
  arc(x: number, y: number, r: number, s: number, e: number): void;
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number): void;
  rect(...args: number[]): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  setLineDash(dash: number[]): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  createLinearGradient(...args: number[]): { addColorStop(o: number, c: string): void };
  createRadialGradient(...args: number[]): { addColorStop(o: number, c: string): void };
  createPattern(image: unknown, repetition: string): { __pattern: string };
  drawImage(img: unknown, ...args: number[]): void;
}

function assertFiniteNumbers(label: string, values: number[]): void {
  for (const v of values) {
    expect(Number.isFinite(v), `${label} received non-finite ${v}`).toBe(true);
  }
}

function createMockCanvas(width = STAGE_WIDTH, height = STAGE_HEIGHT): MockCanvas2D {
  const stack: Array<{ alpha: number; composite: GlobalCompositeOperation; smooth: boolean }> = [];
  let alphaVal = 1;
  let shadowBlurVal = 0;
  let filterVal = 'none';

  const makeGrad = () => ({
    addColorStop() {
      return undefined;
    },
  });

  const ctx: MockCtx = {
    get globalAlpha() {
      return alphaVal;
    },
    set globalAlpha(v: number) {
      expect(Number.isFinite(v), `globalAlpha finite`).toBe(true);
      expect(v, `globalAlpha >= 0`).toBeGreaterThanOrEqual(0);
      expect(v, `globalAlpha <= 1`).toBeLessThanOrEqual(1);
      alphaVal = v;
    },
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: false,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlurWrites: 0,
    filterWrites: 0,
    saveCount: 0,
    restoreCount: 0,
    ops: [],
    save() {
      ctx.saveCount += 1;
      stack.push({
        alpha: alphaVal,
        composite: ctx.globalCompositeOperation,
        smooth: ctx.imageSmoothingEnabled,
      });
    },
    restore() {
      ctx.restoreCount += 1;
      const prev = stack.pop();
      if (!prev) return;
      alphaVal = prev.alpha;
      ctx.globalCompositeOperation = prev.composite;
      ctx.imageSmoothingEnabled = prev.smooth;
    },
    translate(x, y) {
      assertFiniteNumbers('translate', [x, y]);
    },
    scale(x, y) {
      assertFiniteNumbers('scale', [x, y]);
    },
    rotate(a) {
      assertFiniteNumbers('rotate', [a]);
    },
    transform(...args) {
      assertFiniteNumbers('transform', args);
    },
    setTransform(...args) {
      assertFiniteNumbers('setTransform', args);
    },
    clearRect(...args) {
      assertFiniteNumbers('clearRect', args);
    },
    fillRect(x, y, w, h) {
      assertFiniteNumbers('fillRect', [x, y, w, h]);
      ctx.ops.push({
        op: 'fillRect',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
        rect: [x, y, w, h],
      });
    },
    strokeRect(...args) {
      assertFiniteNumbers('strokeRect', args);
    },
    beginPath() {},
    closePath() {},
    moveTo(x, y) {
      assertFiniteNumbers('moveTo', [x, y]);
    },
    lineTo(x, y) {
      assertFiniteNumbers('lineTo', [x, y]);
    },
    quadraticCurveTo(...args) {
      assertFiniteNumbers('quadraticCurveTo', args);
    },
    arc(x, y, r, s, e) {
      assertFiniteNumbers('arc', [x, y, r, s, e]);
      expect(r).toBeGreaterThanOrEqual(0);
    },
    ellipse(x, y, rx, ry, rot, s, e) {
      assertFiniteNumbers('ellipse', [x, y, rx, ry, rot, s, e]);
      expect(rx).toBeGreaterThanOrEqual(0);
      expect(ry).toBeGreaterThanOrEqual(0);
    },
    rect(...args) {
      assertFiniteNumbers('rect', args);
    },
    clip() {},
    fill() {
      ctx.ops.push({
        op: 'fill',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
      });
    },
    stroke() {
      ctx.ops.push({
        op: 'stroke',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
      });
    },
    setLineDash() {},
    fillText(_text, x, y) {
      assertFiniteNumbers('fillText', [x, y]);
      ctx.ops.push({
        op: 'fillText',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
      });
    },
    strokeText(_text, x, y) {
      assertFiniteNumbers('strokeText', [x, y]);
      ctx.ops.push({
        op: 'strokeText',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
      });
    },
    measureText(text) {
      return { width: text.length * 9 };
    },
    createLinearGradient: makeGrad,
    createRadialGradient: makeGrad,
    createPattern(_image, repetition) {
      return { __pattern: repetition };
    },
    drawImage(_img, ...args) {
      assertFiniteNumbers('drawImage', args);
      ctx.ops.push({
        op: 'drawImage',
        composite: ctx.globalCompositeOperation,
        alpha: alphaVal,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[object]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[object]',
      });
    },
  };

  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => shadowBlurVal,
    set: (v: number) => {
      shadowBlurVal = v;
      ctx.shadowBlurWrites += 1;
    },
  });
  Object.defineProperty(ctx, 'filter', {
    get: () => filterVal,
    set: (v: string) => {
      filterVal = v;
      ctx.filterWrites += 1;
    },
  });

  return {
    width,
    height,
    ctx,
    getContext(type: string) {
      return type === '2d' ? ctx : null;
    },
  };
}

const originalDocument = (globalThis as { document?: unknown }).document;

function setupRenderer(): { renderer: ArcadeRenderer; canvas: MockCanvas2D } {
  (globalThis as { document?: unknown }).document = {
    createElement(tag: string) {
      if (tag === 'canvas') return createMockCanvas(128, 128);
      return {};
    },
  };
  const canvas = createMockCanvas(STAGE_WIDTH, STAGE_HEIGHT);
  const renderer = new ArcadeRenderer(canvas as unknown as HTMLCanvasElement);
  return { renderer, canvas };
}

afterEach(() => {
  if (originalDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    (globalThis as { document?: unknown }).document = originalDocument;
  }
});

describe('Unit 2 combat VFX: sparks, projectiles, dust, and screen effects', () => {
  it('draws every spark type cleanly at t = 0, 0.25, 0.5, 0.99 with dark contrast backing on early impact frames', () => {
    const { renderer, canvas } = setupRenderer();
    const internal = renderer as unknown as {
      sparks: Array<{
        type: VfxEventType | 'parry' | 'counter';
        x: number;
        y: number;
        facing: 1 | -1;
        strength: MoveStrength;
        color: string;
        label: string;
        age: number;
        maxAge: number;
        seed: number;
      }>;
      drawSparks(ctx: CanvasRenderingContext2D): void;
    };

    const sparkTypes: ReadonlyArray<VfxEventType | 'parry' | 'counter'> = [
      'hitSpark',
      'blockSpark',
      'parrySpark',
      'parry',
      'throwTech',
      'wallBounce',
      'counter',
      'exFlash',
      'armorHit',
      'dust',
      'projectileClash',
      'mineDetonate',
      'shadowBlink',
      'flameBurst',
      'slashTrail',
      'burstDash',
      'jumpCancel',
      'koBurst',
      'moveCallout',
    ];
    const strengths: ReadonlyArray<MoveStrength> = ['light', 'heavy', 'special', 'super'];
    const sampleTs = [0, 0.25, 0.5, 0.99];

    for (const type of sparkTypes) {
      const checkStrengths = type === 'hitSpark' ? strengths : (['heavy'] as const);
      for (const strength of checkStrengths) {
        for (const t of sampleTs) {
          canvas.ctx.ops.length = 0;
          canvas.ctx.saveCount = 0;
          canvas.ctx.restoreCount = 0;
          internal.sparks = [
            {
              type,
              x: 480,
              y: 360,
              facing: 1,
              strength,
              color: '#ff6a1a',
              label: 'RISING FLAME',
              age: t * 20,
              maxAge: 20,
              seed: 1234567,
            },
          ];
          internal.drawSparks(canvas.ctx as unknown as CanvasRenderingContext2D);
          expect(canvas.ctx.ops.length, `${type} (${strength}) @ t=${t}`).toBeGreaterThan(0);
          expect(canvas.ctx.saveCount).toBe(canvas.ctx.restoreCount);
          expect(canvas.ctx.shadowBlurWrites).toBe(0);
          expect(canvas.ctx.filterWrites).toBe(0);

          if (
            t === 0 &&
            (type === 'hitSpark' ||
              type === 'blockSpark' ||
              type === 'parrySpark' ||
              type === 'counter' ||
              type === 'wallBounce')
          ) {
            const darkBacking = canvas.ctx.ops.some(
              (o) =>
                o.composite === 'source-over' &&
                (o.fillStyle === '#050712' || o.strokeStyle === '#050712'),
            );
            expect(darkBacking, `${type} has dark contrast backing at t=0`).toBe(true);
          }
          if (t === 0.5 && (type === 'hitSpark' || type === 'counter' || type === 'parrySpark')) {
            const darkBacking = canvas.ctx.ops.some(
              (o) => o.composite === 'source-over' && o.fillStyle === '#050712',
            );
            expect(darkBacking, `${type} clears dark backing by t=0.5`).toBe(false);
          }
        }
      }
    }
  });

  it('draws every projectile visual type with contrast backing and ground-skim reflection near floor', () => {
    const { renderer, canvas } = setupRenderer();
    const internal = renderer as unknown as {
      drawProjectile(ctx: CanvasRenderingContext2D, proj: ProjectileState): void;
      drawDustPuffs(ctx: CanvasRenderingContext2D, puffs: DustPuff[]): void;
    };

    const visualTypes = Object.keys(PROJECTILE_LIGHTS) as ProjectileVisualType[];
    for (const visualType of visualTypes) {
      canvas.ctx.ops.length = 0;
      canvas.ctx.saveCount = 0;
      canvas.ctx.restoreCount = 0;
      const proj: ProjectileState = {
        id: 1,
        owner: 0,
        x: 420,
        y: GROUND_Y - 88,
        vx: 9,
        vy: 0,
        facing: 1,
        radiusX: 28,
        radiusY: 22,
        damage: 70,
        chipDamage: 12,
        hitstun: 16,
        blockstun: 12,
        pushbackX: 5,
        launchY: 0,
        hitstop: 6,
        knockdown: false,
        life: 60,
        age: 10,
        colorPrimary: '#00e5ff',
        colorSecondary: '#ffffff',
        visualType,
        active: true,
        hitsRemaining: 1,
        hitCooldown: 0,
      };
      internal.drawProjectile(canvas.ctx as unknown as CanvasRenderingContext2D, proj);
      expect(canvas.ctx.saveCount).toBe(canvas.ctx.restoreCount);
      expect(canvas.ctx.shadowBlurWrites).toBe(0);
      expect(canvas.ctx.filterWrites).toBe(0);
      // First drawImage should be the source-over dark contrast backing sprite
      const firstDraw = canvas.ctx.ops.find((o) => o.op === 'drawImage');
      expect(firstDraw?.composite, `${visualType} contrast halo`).toBe('source-over');
    }

    // 2-tone dust puff shading: underside + mid body + bright upper crown
    canvas.ctx.ops.length = 0;
    internal.drawDustPuffs(canvas.ctx as unknown as CanvasRenderingContext2D, [
      { id: 1, x: 380, y: GROUND_Y - 4, vx: -1, vy: -0.5, radius: 10, alpha: 0.7, life: 8, maxLife: 12 },
    ]);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#141c30')).toBe(true);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#ffffff')).toBe(true);
  });

  it('respects calm mode in drawComboImpactFlash and drawHitstopFocusLines and avoids full-screen white strobes', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'fighting';
    state.hitstopFrames = 10;

    const internal = renderer as unknown as {
      atmosphereFrame: { calm: boolean };
      comboImpactFlashTimer: number;
      comboImpactColor: string;
      hitstopPeakFrames: number;
      lastImpactStrength: MoveStrength;
      lastImpactX: number;
      lastImpactY: number;
      drawComboImpactFlash(ctx: CanvasRenderingContext2D): void;
      drawHitstopFocusLines(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawSuperFlashBackdrop(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawSuperCutInBanner(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawAnnouncerBanner(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawArenaPolishOverlay(ctx: CanvasRenderingContext2D, s: typeof state): void;
    };

    // 1. Calm mode disables combo impact flash and hitstop focus lines completely
    internal.atmosphereFrame.calm = true;
    internal.comboImpactFlashTimer = 3;
    internal.comboImpactColor = '#ff2b45';
    internal.hitstopPeakFrames = 10;
    internal.lastImpactStrength = 'heavy';
    internal.lastImpactX = 480;
    internal.lastImpactY = 360;

    canvas.ctx.ops.length = 0;
    internal.drawComboImpactFlash(canvas.ctx as unknown as CanvasRenderingContext2D);
    expect(canvas.ctx.ops).toHaveLength(0);

    internal.drawHitstopFocusLines(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops).toHaveLength(0);

    // 2. Non-calm mode renders edge-framed vignette + outer diagonal slashes (no full-screen white fill)
    internal.atmosphereFrame.calm = false;
    canvas.ctx.ops.length = 0;
    internal.drawComboImpactFlash(canvas.ctx as unknown as CanvasRenderingContext2D);
    expect(canvas.ctx.ops.length).toBeGreaterThan(0);
    const fullWhiteStrobe = canvas.ctx.ops.some(
      (o) =>
        o.op === 'fillRect' &&
        o.fillStyle === '#ffffff' &&
        o.rect !== undefined &&
        o.rect[2] >= STAGE_WIDTH &&
        o.rect[3] >= STAGE_HEIGHT,
    );
    expect(fullWhiteStrobe).toBe(false);

    // Non-calm hitstop focus lines render 10..14 needles for heavy impacts, skipped for light hits
    canvas.ctx.ops.length = 0;
    internal.drawHitstopFocusLines(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    const heavyNeedles = canvas.ctx.ops.filter((o) => o.op === 'fill').length;
    expect(heavyNeedles).toBeGreaterThanOrEqual(10);
    expect(heavyNeedles).toBeLessThanOrEqual(14);

    canvas.ctx.ops.length = 0;
    internal.lastImpactStrength = 'light';
    internal.hitstopPeakFrames = 4;
    internal.drawHitstopFocusLines(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops).toHaveLength(0);

    // 3. Super flash final 2 frames use focused radial glow instead of full-canvas white strobe
    state.superFlashFrames = 1;
    state.superFlashOwner = 0;
    state.superFlashMoveName = 'INFERNO OVERDRIVE';
    canvas.ctx.ops.length = 0;
    internal.drawSuperFlashBackdrop(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    const superWhiteStrobe = canvas.ctx.ops.some(
      (o) =>
        o.op === 'fillRect' &&
        o.fillStyle === '#ffffff' &&
        o.rect !== undefined &&
        o.rect[2] >= STAGE_WIDTH &&
        o.rect[3] >= STAGE_HEIGHT,
    );
    expect(superWhiteStrobe).toBe(false);
    expect(canvas.ctx.ops.some((o) => o.op === 'drawImage' && o.composite === 'lighter')).toBe(true);

    // 4. Super cut-in, announcer banner, and low-health arena overlay render cleanly
    state.superFlashFrames = SUPER_FLASH_FRAMES - 20;
    canvas.ctx.ops.length = 0;
    internal.drawSuperCutInBanner(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops.some((o) => o.op === 'fillText')).toBe(true);

    state.superFlashFrames = 0;
    state.banner = 'fight';
    state.bannerText = 'FIGHT!';
    state.bannerSubtext = 'ROUND 1';
    canvas.ctx.ops.length = 0;
    internal.drawAnnouncerBanner(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops.some((o) => o.op === 'fillText')).toBe(true);

    state.fighters[0].health = Math.floor(state.fighters[0].maxHealth * 0.2);
    canvas.ctx.ops.length = 0;
    internal.drawArenaPolishOverlay(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops.length).toBeGreaterThanOrEqual(2);
    expect(canvas.ctx.shadowBlurWrites).toBe(0);
    expect(canvas.ctx.filterWrites).toBe(0);
  });

  it('draws a brief dark contrast starburst backing on chain bursts at age 0 only', () => {
    const glows = new GlowSpriteCache(
      8,
      () => createMockCanvas(128, 128) as unknown as HTMLCanvasElement,
    );
    const early = createMockCanvas(STAGE_WIDTH, STAGE_HEIGHT);
    const late = createMockCanvas(STAGE_WIDTH, STAGE_HEIGHT);
    const b0 = createChainBurst(420, 380, 1, 3, 'finisher', '#facc15', '#fbbf24');
    const bMid = { ...b0, age: Math.ceil(b0.maxAge * 0.5) };

    drawChainBurst(early.ctx as unknown as CanvasRenderingContext2D, b0, glows);
    drawChainBurst(late.ctx as unknown as CanvasRenderingContext2D, bMid, glows);

    expect(
      early.ctx.ops.some((o) => o.composite === 'source-over' && o.fillStyle === '#050712'),
    ).toBe(true);
    expect(
      late.ctx.ops.some((o) => o.composite === 'source-over' && o.fillStyle === '#050712'),
    ).toBe(false);
  });

  it('contains zero Math.random calls in renderer.ts and chainVfx.ts', () => {
    const rendererSrc = readFileSync(resolve(process.cwd(), 'src/engine/renderer.ts'), 'utf8');
    const chainVfxSrc = readFileSync(resolve(process.cwd(), 'src/engine/chainVfx.ts'), 'utf8');
    expect(rendererSrc).not.toMatch(/\bMath\.random\b/);
    expect(chainVfxSrc).not.toMatch(/\bMath\.random\b/);
  });
});
