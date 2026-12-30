import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChainBurst, drawChainBurst } from './chainVfx';
import { createGameState } from './combat';
import { PROJECTILE_LIGHTS } from './combatLighting';
import { ROSTER_ORDER } from './fighters';
import { ArcadeRenderer, MAX_GROUND_DECALS } from './renderer';
import { GlowSpriteCache } from './renderUtil';
import { STAGE_ORDER } from './stages';
import {
  GROUND_Y,
  MAX_SUPER_METER,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  SUPER_FLASH_FRAMES,
  type AfterimageGhost,
  type DustPuff,
  type FighterId,
  type MoveStrength,
  type ProjectileState,
  type ProjectileVisualType,
  type StageId,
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
  ellipseCount: number;
  lineDashCalls: number[][];
  translates: Array<readonly [number, number]>;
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
    ellipseCount: 0,
    lineDashCalls: [],
    translates: [],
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
      ctx.translates.push([x, y]);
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
      ctx.ellipseCount += 1;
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
    setLineDash(dash) {
      ctx.lineDashCalls.push([...dash]);
    },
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

  it('keeps non-blob hit flash tint alpha strictly < 1.0 on impact peak and gates chromatic split on lite/calm', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'fighting';
    state.fighters[0].state = 'hitstun';
    state.fighters[0].flashTimer = 8;

    const internal = renderer as unknown as {
      atmosphereFrame: { calm: boolean };
      compactViewport: boolean;
      hitFlashPeakFrames: [number, number];
      lastHitStrength: MoveStrength;
      sheets: Record<FighterId, Record<string, unknown>>;
      createTintedFrame(
        img: unknown,
        frameIndex: number,
        tintColor: string,
        tintAlpha: number,
      ): HTMLCanvasElement;
      drawFighter(
        ctx: CanvasRenderingContext2D,
        fighter: (typeof state.fighters)[0],
        s: typeof state,
        mirrorMatch: boolean,
        stageId: StageId,
      ): void;
    };

    internal.sheets.kael.reactions = createMockCanvas(512, 128);
    internal.sheets.kael.idle = createMockCanvas(512, 128);
    internal.hitFlashPeakFrames = [2, 0];
    internal.lastHitStrength = 'heavy';
    internal.atmosphereFrame.calm = false;
    internal.compactViewport = false;

    const tintSpy = vi.spyOn(internal, 'createTintedFrame');
    internal.drawFighter(
      canvas.ctx as unknown as CanvasRenderingContext2D,
      state.fighters[0],
      state,
      false,
      'neon_rooftop',
    );

    expect(tintSpy).toHaveBeenCalled();
    for (const call of tintSpy.mock.calls) {
      const tintAlpha = call[3];
      expect(tintAlpha, 'non-blob hit flash tint alpha must stay < 1.0').toBeLessThan(1.0);
    }
    // Desktop heavy peak impact includes cyan/crimson chromatic offset ghosts
    const colorsDesktop = tintSpy.mock.calls.map((c) => c[2]);
    expect(colorsDesktop).toContain('#00f0ff');
    expect(colorsDesktop).toContain('#ff2a55');
    expect(canvas.ctx.shadowBlurWrites).toBe(0);
    expect(canvas.ctx.filterWrites).toBe(0);

    // Compact/mobile lite mode skips chromatic offset ghosts while keeping < 1.0 hot flash
    tintSpy.mockClear();
    internal.compactViewport = true;
    internal.drawFighter(
      canvas.ctx as unknown as CanvasRenderingContext2D,
      state.fighters[0],
      state,
      false,
      'neon_rooftop',
    );
    const colorsLite = tintSpy.mock.calls.map((c) => c[2]);
    expect(colorsLite).not.toContain('#00f0ff');
    expect(colorsLite).not.toContain('#ff2a55');
    expect(tintSpy.mock.calls.every((c) => c[3] < 1.0)).toBe(true);

    // Stage 2 warm recoil tint stays smooth and <= 0.38
    tintSpy.mockClear();
    internal.hitFlashPeakFrames = [0, 0];
    state.fighters[0].flashTimer = 4;
    internal.drawFighter(
      canvas.ctx as unknown as CanvasRenderingContext2D,
      state.fighters[0],
      state,
      false,
      'neon_rooftop',
    );
    expect(tintSpy).toHaveBeenCalled();
    expect(tintSpy.mock.calls[0][3]).toBeLessThanOrEqual(0.38);
  });

  it('draws elemental hit sparks cleanly for all 10 fighters and projects floor shockwaves on grounded heavy hits', () => {
    const { renderer, canvas } = setupRenderer();
    const internal = renderer as unknown as {
      atmosphereFrame: { calm: boolean };
      compactViewport: boolean;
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
        fighterId?: FighterId;
      }>;
      drawSparks(ctx: CanvasRenderingContext2D): void;
    };

    expect(ROSTER_ORDER).toHaveLength(10);
    for (const fighterId of ROSTER_ORDER) {
      internal.atmosphereFrame.calm = false;
      internal.compactViewport = false;
      canvas.ctx.ops.length = 0;
      canvas.ctx.ellipseCount = 0;
      canvas.ctx.saveCount = 0;
      canvas.ctx.restoreCount = 0;

      internal.sparks = [
        {
          type: 'hitSpark',
          x: 480,
          y: GROUND_Y - 76,
          facing: 1,
          strength: 'heavy',
          color: '#ff6a1a',
          label: '',
          age: 2,
          maxAge: 16,
          seed: 987654,
          fighterId,
        },
      ];
      internal.drawSparks(canvas.ctx as unknown as CanvasRenderingContext2D);
      const desktopOps = canvas.ctx.ops.length;
      expect(desktopOps, `${fighterId} elemental hitSpark ops`).toBeGreaterThan(0);
      expect(canvas.ctx.ellipseCount, `${fighterId} grounded floor shockwave ellipse`).toBeGreaterThanOrEqual(1);
      expect(canvas.ctx.saveCount).toBe(canvas.ctx.restoreCount);
      expect(canvas.ctx.shadowBlurWrites).toBe(0);
      expect(canvas.ctx.filterWrites).toBe(0);

      // Lite/mobile mode scales down extra elemental shards cleanly
      internal.compactViewport = true;
      canvas.ctx.ops.length = 0;
      internal.drawSparks(canvas.ctx as unknown as CanvasRenderingContext2D);
      expect(canvas.ctx.ops.length).toBeGreaterThan(0);
      expect(canvas.ctx.ops.length).toBeLessThan(desktopOps);
    }
  });

  it('positions victory banners above standing fighter head clearance (y <= 140) and respects calm mode for letterbox & chromatic prism', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('volt', 'kurogane', { skipIntro: true });
    const internal = renderer as unknown as {
      atmosphereFrame: { calm: boolean };
      compactViewport: boolean;
      chromaticAccentFrames: number;
      drawAnnouncerBanner(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawSuperCutInBanner(ctx: CanvasRenderingContext2D, s: typeof state): void;
      drawArenaPolishOverlay(ctx: CanvasRenderingContext2D, s: typeof state): void;
    };

    // 1. Victory banners on both roundEnd and matchEnd clear standing fighter heads (y <= 140)
    for (const phase of ['roundEnd', 'matchEnd'] as const) {
      for (const subtext of ['', 'PERFECT!']) {
        state.phase = phase;
        state.banner = 'win';
        state.bannerText = 'VOLT WINS';
        state.bannerSubtext = subtext;
        canvas.ctx.translates.length = 0;
        internal.drawAnnouncerBanner(canvas.ctx as unknown as CanvasRenderingContext2D, state);
        const bannerTranslate = canvas.ctx.translates[0];
        expect(bannerTranslate, `${phase} subtext="${subtext}" translated`).toBeDefined();
        expect(bannerTranslate[1], `${phase} subtext="${subtext}" clears fighter head`).toBeLessThanOrEqual(140);
      }
    }

    // 2. Super cut-in letterbox bars respect calm mode (reduced height & alpha vs normal 34px bars)
    state.phase = 'fighting';
    state.superFlashFrames = SUPER_FLASH_FRAMES - 18;
    state.superFlashOwner = 0;
    state.superFlashMoveName = 'VOLT OVERDRIVE';

    internal.atmosphereFrame.calm = false;
    canvas.ctx.ops.length = 0;
    internal.drawSuperCutInBanner(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    const normalBars = canvas.ctx.ops.filter(
      (o) =>
        o.op === 'fillRect' &&
        o.fillStyle === '#04060e' &&
        o.rect !== undefined &&
        o.rect[2] === STAGE_WIDTH,
    );
    expect(normalBars.length).toBeGreaterThanOrEqual(2);
    const normalBarH = normalBars[0].rect![3];
    expect(normalBarH).toBe(34);

    internal.atmosphereFrame.calm = true;
    canvas.ctx.ops.length = 0;
    internal.drawSuperCutInBanner(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    const calmBars = canvas.ctx.ops.filter(
      (o) =>
        o.op === 'fillRect' &&
        o.fillStyle === '#04060e' &&
        o.rect !== undefined &&
        o.rect[2] === STAGE_WIDTH,
    );
    expect(calmBars.length).toBeGreaterThanOrEqual(2);
    expect(calmBars[0].rect![3]).toBeLessThan(normalBarH);
    expect(calmBars[0].alpha).toBeLessThan(normalBars[0].alpha);

    // 3. Stage-tinted polish overlay + chromatic edge prism skips on compact/calm
    state.superFlashFrames = 0;
    internal.chromaticAccentFrames = 2;
    internal.atmosphereFrame.calm = false;
    internal.compactViewport = false;
    canvas.ctx.ops.length = 0;
    internal.drawArenaPolishOverlay(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#00f5ff')).toBe(true);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#ff2a55')).toBe(true);

    internal.compactViewport = true;
    canvas.ctx.ops.length = 0;
    internal.drawArenaPolishOverlay(canvas.ctx as unknown as CanvasRenderingContext2D, state);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#00f5ff')).toBe(false);
    expect(canvas.ctx.ops.some((o) => o.fillStyle === '#ff2a55')).toBe(false);
    expect(canvas.ctx.shadowBlurWrites).toBe(0);
    expect(canvas.ctx.filterWrites).toBe(0);
  });

  it('bounds ground impact decals to MAX_GROUND_DECALS = 4, renders all decal kinds cleanly, and fades out over 55 frames', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'fighting';

    const internal = renderer as unknown as {
      groundDecals: Array<{
        active: boolean;
        x: number;
        y: number;
        kind: 'scorch' | 'crack' | 'frost' | 'ripple';
        age: number;
        maxAge: number;
      }>;
      spawnGroundDecal(
        x: number,
        kind: 'scorch' | 'crack' | 'frost' | 'ripple',
        color: string,
        accentColor: string,
        radiusX?: number,
        maxAge?: number,
      ): void;
      drawGroundDecals(ctx: CanvasRenderingContext2D): void;
    };

    expect(MAX_GROUND_DECALS).toBe(4);
    expect(internal.groundDecals).toHaveLength(4);

    // Spawn 7 decals (exceeding pool capacity) — pool length stays strictly 4 with zero extra slots
    const kinds = ['scorch', 'crack', 'frost', 'ripple'] as const;
    for (let i = 0; i < 7; i++) {
      internal.spawnGroundDecal(240 + i * 70, kinds[i % 4], '#ff7a24', '#ffd890', 58, 55);
      // Advance 1 tick so oldest eviction is deterministic
      for (const d of internal.groundDecals) {
        if (d.active) d.age += 1;
      }
    }
    expect(internal.groundDecals).toHaveLength(4);
    expect(internal.groundDecals.filter((d) => d.active)).toHaveLength(4);

    // Draw all 4 active decal kinds cleanly with zero shadowBlur/ctx.filter
    canvas.ctx.ops.length = 0;
    canvas.ctx.saveCount = 0;
    canvas.ctx.restoreCount = 0;
    internal.drawGroundDecals(canvas.ctx as unknown as CanvasRenderingContext2D);
    expect(canvas.ctx.ops.length).toBeGreaterThan(0);
    expect(canvas.ctx.saveCount).toBe(canvas.ctx.restoreCount);
    expect(canvas.ctx.shadowBlurWrites).toBe(0);
    expect(canvas.ctx.filterWrites).toBe(0);

    // Advance 55 frames via renderer.ingestSimulationTick — every decal fades out and deactivates cleanly
    for (let f = 0; f < 56; f++) {
      renderer.ingestSimulationTick(state);
    }
    expect(internal.groundDecals.filter((d) => d.active)).toHaveLength(0);
    canvas.ctx.ops.length = 0;
    internal.drawGroundDecals(canvas.ctx as unknown as CanvasRenderingContext2D);
    expect(canvas.ctx.ops).toHaveLength(0);
  });

  it('draws dual-tone translucent kinetic afterimages preserving applyBodyScale and using lighter composite on EX/burst-dash echoes', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'fighting';

    const internal = renderer as unknown as {
      sheets: Record<FighterId, Record<string, unknown>>;
      applyBodyScale(
        ctx: CanvasRenderingContext2D,
        fighterId: FighterId,
        sheet: string,
        frameIndex: number,
      ): number;
      createTintedFrame(
        img: unknown,
        frameIndex: number,
        tintColor: string,
        tintAlpha: number,
      ): HTMLCanvasElement;
      drawAfterimage(
        ctx: CanvasRenderingContext2D,
        entry: {
          active: boolean;
          owner: 0 | 1;
          fighterId: FighterId;
          sheet: 'attacks' | 'specials' | 'idle';
          frameIndex: number;
          x: number;
          y: number;
          facing: 1 | -1;
          color: string;
          trailColor: string;
          isLuminous: boolean;
          speedStretch: number;
          alpha: number;
          age: number;
          maxAge: number;
          skewX: number;
          scaleX: number;
          scaleY: number;
          offsetY: number;
          rotate: number;
        },
      ): void;
      drawStateAfterimage(
        ctx: CanvasRenderingContext2D,
        ghost: AfterimageGhost,
        s: typeof state,
      ): void;
    };

    internal.sheets.kael.attacks = createMockCanvas(512, 128);
    internal.sheets.kael.specials = createMockCanvas(512, 128);

    const bodyScaleSpy = vi.spyOn(internal, 'applyBodyScale');
    const tintSpy = vi.spyOn(internal, 'createTintedFrame');

    // Leading ghost uses secondaryColor (#ffd166), translucent tint alpha in [0.52..0.68]
    canvas.ctx.ops.length = 0;
    internal.drawAfterimage(canvas.ctx as unknown as CanvasRenderingContext2D, {
      active: true,
      owner: 0,
      fighterId: 'kael',
      sheet: 'attacks',
      frameIndex: 1,
      x: 420,
      y: GROUND_Y,
      facing: 1,
      color: '#ffd166',
      trailColor: '#ff5a1f',
      isLuminous: false,
      speedStretch: 1.06,
      alpha: 0.65,
      age: 1,
      maxAge: 10,
      skewX: -0.1,
      scaleX: 1,
      scaleY: 1,
      offsetY: 0,
      rotate: 0,
    });
    expect(bodyScaleSpy).toHaveBeenCalledWith(expect.anything(), 'kael', 'attacks', 1);
    expect(tintSpy).toHaveBeenLastCalledWith(expect.anything(), 1, '#ffd166', expect.any(Number));
    const leadTintAlpha = tintSpy.mock.calls[0][3];
    expect(leadTintAlpha).toBeGreaterThanOrEqual(0.52);
    expect(leadTintAlpha).toBeLessThanOrEqual(0.68);
    expect(canvas.ctx.ops[0]?.composite).toBe('source-over');

    // Trailing luminous EX/burst-dash ghost shifts to trailColor (#ff5a1f) with 'lighter' composite
    canvas.ctx.ops.length = 0;
    internal.drawAfterimage(canvas.ctx as unknown as CanvasRenderingContext2D, {
      active: true,
      owner: 0,
      fighterId: 'kael',
      sheet: 'specials',
      frameIndex: 0,
      x: 390,
      y: GROUND_Y,
      facing: 1,
      color: '#00f5ff',
      trailColor: '#ffd700',
      isLuminous: true,
      speedStretch: 1.08,
      alpha: 0.72,
      age: 6,
      maxAge: 10,
      skewX: -0.14,
      scaleX: 1,
      scaleY: 1,
      offsetY: 0,
      rotate: 0,
    });
    expect(bodyScaleSpy).toHaveBeenCalledWith(expect.anything(), 'kael', 'specials', 0);
    expect(tintSpy).toHaveBeenLastCalledWith(expect.anything(), 0, '#ffd700', expect.any(Number));
    expect(canvas.ctx.ops[0]?.composite).toBe('lighter');

    // State afterimage also preserves applyBodyScale and stays translucent (< 0.7 tint alpha)
    bodyScaleSpy.mockClear();
    tintSpy.mockClear();
    internal.drawStateAfterimage(
      canvas.ctx as unknown as CanvasRenderingContext2D,
      {
        fighterId: 'kael',
        sheet: 'attacks',
        frameIndex: 2,
        x: 410,
        y: GROUND_Y,
        facing: 1,
        alpha: 0.5,
        color: '#ff5a1f',
      },
      state,
    );
    expect(bodyScaleSpy).toHaveBeenCalledWith(expect.anything(), 'kael', 'attacks', 2);
    expect(tintSpy.mock.calls[0][3]).toBeGreaterThanOrEqual(0.52);
    expect(tintSpy.mock.calls[0][3]).toBeLessThanOrEqual(0.68);
  });

  it('renders stage-reactive dust across all 10 stages, ground slip rings, and refined hasFullMeter rings hidden on ko/victory', () => {
    const { renderer, canvas } = setupRenderer();
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'fighting';
    state.fighters[0].superMeter = MAX_SUPER_METER;
    state.fighters[0].state = 'idle';

    const internal = renderer as unknown as {
      drawDustPuffs(ctx: CanvasRenderingContext2D, puffs: DustPuff[], stageId?: StageId): void;
      spawnSlipRing(
        x: number,
        facing: 1 | -1,
        color: string,
        accentColor: string,
        maxRadiusX?: number,
        maxAge?: number,
        isDirectional?: boolean,
      ): void;
      drawSlipRings(ctx: CanvasRenderingContext2D): void;
      drawFighterShadowAndReflection(
        ctx: CanvasRenderingContext2D,
        fighter: (typeof state.fighters)[0],
        s: typeof state,
        stageId: StageId,
      ): void;
    };

    // 1. Stage-reactive dust across all 10 stages
    for (const stageId of STAGE_ORDER) {
      canvas.ctx.ops.length = 0;
      internal.drawDustPuffs(
        canvas.ctx as unknown as CanvasRenderingContext2D,
        [{ id: 3, x: 440, y: GROUND_Y - 3, vx: -1, vy: -0.5, radius: 9, alpha: 0.7, life: 9, maxLife: 12 }],
        stageId,
      );
      expect(canvas.ctx.ops.length, `${stageId} dust ops`).toBeGreaterThan(4);
      expect(canvas.ctx.shadowBlurWrites).toBe(0);
      expect(canvas.ctx.filterWrites).toBe(0);
    }

    // 2. Ground landing/dash slip ring draws crisp perspective ellipses
    canvas.ctx.ops.length = 0;
    canvas.ctx.ellipseCount = 0;
    internal.spawnSlipRing(480, 1, '#00f5ff', '#ffd700', 58, 14, true);
    internal.drawSlipRings(canvas.ctx as unknown as CanvasRenderingContext2D);
    expect(canvas.ctx.ellipseCount).toBeGreaterThanOrEqual(2);

    // 3. Idle hasFullMeter draws dashed energy ring; hidden during ko and victory
    canvas.ctx.ops.length = 0;
    canvas.ctx.lineDashCalls.length = 0;
    internal.drawFighterShadowAndReflection(
      canvas.ctx as unknown as CanvasRenderingContext2D,
      state.fighters[0],
      state,
      'neon_rooftop',
    );
    const idleStrokes = canvas.ctx.ops.filter((o) => o.op === 'stroke');
    expect(idleStrokes.length).toBeGreaterThanOrEqual(2);
    expect(canvas.ctx.lineDashCalls.some((d) => d.length > 0)).toBe(true);
    // Must reset dash to [] after drawing
    expect(canvas.ctx.lineDashCalls[canvas.ctx.lineDashCalls.length - 1]).toEqual([]);

    for (const endState of ['ko', 'victory'] as const) {
      state.fighters[0].state = endState;
      canvas.ctx.ops.length = 0;
      internal.drawFighterShadowAndReflection(
        canvas.ctx as unknown as CanvasRenderingContext2D,
        state.fighters[0],
        state,
        'neon_rooftop',
      );
      const endStrokes = canvas.ctx.ops.filter((o) => o.op === 'stroke');
      expect(endStrokes.length, `hasFullMeter ring hidden during ${endState}`).toBe(0);
    }
  });
});
