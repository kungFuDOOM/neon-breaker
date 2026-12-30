import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameState } from './combat';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import { getFighterPalette, PALETTE_ORDER, type PaletteId } from './palettes';
import { STAGE_ORDER } from './stages';
import {
  ArcadeRenderer,
  resolveMasteryTrailColor,
  sampleGoldSheen,
  sampleMasteryRim,
} from './renderer';
import { bodyScaleOffsetY, getSpriteBodyScale } from './spriteScale';
import type { FighterId, SpriteSheetKey } from './types';

interface TransformSnapshot {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
}

interface DrawRecord {
  op: 'drawImage' | 'fillRect' | 'stroke' | 'fill';
  composite: GlobalCompositeOperation;
  alpha: number;
  fillStyle: string;
  strokeStyle: string;
  transform: TransformSnapshot;
  dst?: readonly [number, number, number, number];
}

interface MockCanvas {
  width: number;
  height: number;
  toDataURLCalls: number;
  ctx: MockContext;
  getContext(type: string): MockContext | null;
  toDataURL(type?: string): string;
}

interface MockContext {
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  imageSmoothingEnabled: boolean;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  lineDashOffset: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowBlurWrites: number;
  filterWrites: number;
  records: DrawRecord[];
  pixelData: Uint8ClampedArray;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  setTransform(...args: number[]): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    start: number,
    end: number,
  ): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  setLineDash(dash: number[]): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): {
    addColorStop(offset: number, color: string): void;
  };
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): {
    addColorStop(offset: number, color: string): void;
  };
  drawImage(img: unknown, ...args: number[]): void;
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  putImageData(data: { data: Uint8ClampedArray }, x: number, y: number): void;
}

function createMockCanvas(width = 128, height = 128): MockCanvas {
  const stack: Array<{
    tx: number;
    ty: number;
    sx: number;
    sy: number;
    alpha: number;
    composite: GlobalCompositeOperation;
    smoothing: boolean;
  }> = [];

  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;

  const canvas: MockCanvas = {
    width,
    height,
    toDataURLCalls: 0,
    ctx: null as unknown as MockContext,
    getContext(type: string) {
      return type === '2d' ? canvas.ctx : null;
    },
    toDataURL() {
      canvas.toDataURLCalls += 1;
      const d = canvas.ctx.pixelData;
      return `data:image/png;base64,${d[0]}-${d[1]}-${d[2]}-${d[3]}-${canvas.width}x${canvas.height}`;
    },
  };

  let shadowBlurVal = 0;
  let filterVal = 'none';

  const makeGrad = () => ({
    addColorStop() {
      return undefined;
    },
  });

  const ctx: MockContext = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    lineDashOffset: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlurWrites: 0,
    filterWrites: 0,
    records: [],
    // Seed a vibrant colored pixel (yellow-gold #facc15) so recolor passes alter RGB noticeably
    pixelData: new Uint8ClampedArray([250, 204, 21, 255, 250, 204, 21, 255, 0, 0, 0, 0, 250, 204, 21, 255]),
    save() {
      stack.push({
        tx,
        ty,
        sx,
        sy,
        alpha: ctx.globalAlpha,
        composite: ctx.globalCompositeOperation,
        smoothing: ctx.imageSmoothingEnabled,
      });
    },
    restore() {
      const prev = stack.pop();
      if (!prev) return;
      tx = prev.tx;
      ty = prev.ty;
      sx = prev.sx;
      sy = prev.sy;
      ctx.globalAlpha = prev.alpha;
      ctx.globalCompositeOperation = prev.composite;
      ctx.imageSmoothingEnabled = prev.smoothing;
    },
    translate(x: number, y: number) {
      tx += x * sx;
      ty += y * sy;
    },
    scale(x: number, y: number) {
      sx *= x;
      sy *= y;
    },
    rotate() {
      return undefined;
    },
    transform(_a: number, _b: number, _c: number, _d: number, e: number, f: number) {
      tx += e * sx;
      ty += f * sy;
    },
    setTransform() {
      tx = 0;
      ty = 0;
      sx = 1;
      sy = 1;
    },
    clearRect() {
      return undefined;
    },
    fillRect() {
      ctx.records.push({
        op: 'fillRect',
        composite: ctx.globalCompositeOperation,
        alpha: ctx.globalAlpha,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[gradient]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[gradient]',
        transform: { tx, ty, sx, sy },
      });
    },
    strokeRect() {
      return undefined;
    },
    beginPath() {
      return undefined;
    },
    closePath() {
      return undefined;
    },
    moveTo() {
      return undefined;
    },
    lineTo() {
      return undefined;
    },
    quadraticCurveTo() {},
    arc() {
      return undefined;
    },
    ellipse() {
      return undefined;
    },
    rect() {
      return undefined;
    },
    clip() {
      return undefined;
    },
    fill() {
      ctx.records.push({
        op: 'fill',
        composite: ctx.globalCompositeOperation,
        alpha: ctx.globalAlpha,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[gradient]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[gradient]',
        transform: { tx, ty, sx, sy },
      });
    },
    stroke() {
      ctx.records.push({
        op: 'stroke',
        composite: ctx.globalCompositeOperation,
        alpha: ctx.globalAlpha,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[gradient]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[gradient]',
        transform: { tx, ty, sx, sy },
      });
    },
    setLineDash() {
      return undefined;
    },
    fillText() {
      return undefined;
    },
    strokeText() {
      return undefined;
    },
    measureText(text: string) {
      return { width: text.length * 10 };
    },
    createLinearGradient: makeGrad,
    createRadialGradient: makeGrad,
    drawImage(img: unknown, ...args: number[]) {
      // Copy source pixels if drawing a mock canvas 1:1 so applyPalette transforms real pixels
      const src = img as Partial<MockCanvas> | null;
      if (src?.ctx?.pixelData && args.length === 2 && args[0] === 0 && args[1] === 0) {
        ctx.pixelData = new Uint8ClampedArray(src.ctx.pixelData);
      }
      const dst =
        args.length === 8
          ? ([args[4], args[5], args[6], args[7]] as const)
          : args.length === 4
            ? ([args[0], args[1], args[2], args[3]] as const)
            : undefined;
      ctx.records.push({
        op: 'drawImage',
        composite: ctx.globalCompositeOperation,
        alpha: ctx.globalAlpha,
        fillStyle: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '[gradient]',
        strokeStyle: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '[gradient]',
        transform: { tx, ty, sx, sy },
        dst,
      });
    },
    getImageData() {
      return { data: new Uint8ClampedArray(ctx.pixelData) };
    },
    putImageData(imageData: { data: Uint8ClampedArray }) {
      ctx.pixelData = new Uint8ClampedArray(imageData.data);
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

  canvas.ctx = ctx;
  return canvas;
}

const originalDocument = (globalThis as { document?: unknown }).document;

function installMockDocument(): { created: MockCanvas[] } {
  vi.useFakeTimers();
  const created: MockCanvas[] = [];
  (globalThis as { document?: unknown }).document = {
    createElement(tag: string) {
      if (tag === 'canvas') {
        const c = createMockCanvas(128, 128);
        created.push(c);
        return c;
      }
      return {};
    },
  };
  return { created };
}

afterEach(() => {
  if (vi.isFakeTimers()) {
    vi.runAllTimers();
    vi.useRealTimers();
  }
  if (originalDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    (globalThis as { document?: unknown }).document = originalDocument;
  }
});

describe('mastery VFX pure samplers', () => {
  it('returns null rim for default and EX, and escalating rim specs for Tiers 3, 5, and 10', () => {
    expect(sampleMasteryRim('default', '#facc15', '#fbbf24', 10)).toBeNull();
    expect(sampleMasteryRim('ex', '#3b9dff', '#7fe3ff', 10)).toBeNull();

    const t3 = sampleMasteryRim('overdrive', '#ff2442', '#e6edf7', 10);
    const t5 = sampleMasteryRim('apex', '#c850ff', '#5ef2ff', 10);
    const t10 = sampleMasteryRim('gold', '#ffd84d', '#fff2b2', 10);

    expect(t3).not.toBeNull();
    expect(t3!.color).toBe('#ff2442');
    expect(t3!.outerColor).toBeNull();
    expect(t3!.offsetPx).toBe(2);

    expect(t5).not.toBeNull();
    expect(t5!.color).toBe('#c850ff');
    expect(t5!.outerColor).toBe('#5ef2ff');
    expect(t5!.offsetPx).toBeGreaterThan(t3!.offsetPx);
    expect(t5!.outerOffsetPx).toBeGreaterThan(t5!.offsetPx);

    expect(t10).not.toBeNull();
    expect(['#ffd84d', '#fff6c2']).toContain(t10!.color);
    expect(t10!.outerColor).toBe('#ffd84d');

    // Verify periodic champagne glint (#fff6c2) fires across a cycle
    const goldColors = new Set<string>();
    for (let tick = 0; tick < 120; tick += 1) {
      goldColors.add(sampleMasteryRim('gold', '#ffd84d', '#fff2b2', tick)!.color);
    }
    expect(goldColors.has('#ffd84d')).toBe(true);
    expect(goldColors.has('#fff6c2')).toBe(true);
  });

  it('sweeps gold sheen periodically across the full 128px diagonal and rests between sweeps', () => {
    const start = sampleGoldSheen(0);
    const mid = sampleGoldSheen(14);
    const rest = sampleGoldSheen(60);
    const nextCycle = sampleGoldSheen(108);

    expect(start.active).toBe(true);
    expect(start.bandOffset).toBeLessThan(0);
    expect(mid.active).toBe(true);
    expect(mid.bandOffset).toBeGreaterThan(100);
    expect(mid.alpha).toBeGreaterThan(0.6);
    expect(rest.active).toBe(false);
    expect(rest.alpha).toBe(0);
    expect(nextCycle.active).toBe(true);

    const calmMid = sampleGoldSheen(14, true);
    expect(calmMid.active).toBe(true);
    expect(calmMid.alpha).toBeLessThan(mid.alpha);
  });

  it('resolves upgraded dash/afterimage tints per mastery tier', () => {
    expect(resolveMasteryTrailColor('default', '#facc15', '#fbbf24', '#fbbf24', 4)).toBe('#fbbf24');
    expect(resolveMasteryTrailColor('ex', '#3b9dff', '#7fe3ff', '#7fe3ff', 4)).toBe('#7fe3ff');
    expect(resolveMasteryTrailColor('overdrive', '#ff2442', '#e6edf7', '#e6edf7', 4)).toBe('#ff2442');
    expect(resolveMasteryTrailColor('apex', '#c850ff', '#5ef2ff', '#5ef2ff', 2)).toBe('#c850ff');
    expect(resolveMasteryTrailColor('apex', '#c850ff', '#5ef2ff', '#5ef2ff', 4)).toBe('#5ef2ff');
    expect(resolveMasteryTrailColor('gold', '#ffd84d', '#fff2b2', '#fff2b2', 2)).toBe('#ffd84d');
    expect(resolveMasteryTrailColor('gold', '#ffd84d', '#fff2b2', '#fff2b2', 4)).toBe('#fff3b0');
  });
});

describe('ArcadeRenderer multi-tier caching, preview, and alignment', () => {
  function setupRendererWithMockSheets(fighterIds: FighterId[]): {
    renderer: ArcadeRenderer;
    mainCanvas: MockCanvas;
  } {
    installMockDocument();
    const mainCanvas = createMockCanvas(960, 540);
    const renderer = new ArcadeRenderer(mainCanvas as unknown as HTMLCanvasElement);

    const sheetStore = (
      renderer as unknown as { sheets: Record<FighterId, Record<SpriteSheetKey, unknown>> }
    ).sheets;

    const keys: SpriteSheetKey[] = ['idle', 'walk', 'attacks', 'specials', 'reactions', 'portrait'];
    for (const id of fighterIds) {
      for (const key of keys) {
        const w = key === 'walk' ? 128 * 8 : key === 'portrait' ? 128 : 128 * 4;
        sheetStore[id][key] = createMockCanvas(w, 128);
      }
    }
    return { renderer, mainCanvas };
  }

  it('bakes and caches portraits for all 5 PaletteId tiers without duplicate work', () => {
    const { renderer } = setupRendererWithMockSheets(['kael']);
    const urls = new Map<PaletteId, string>();

    for (const palette of PALETTE_ORDER) {
      const first = renderer.getPortraitDataUrl('kael', palette);
      expect(first).toMatch(/^data:image\/png;base64,/);
      // Second call returns cached value
      const second = renderer.getPortraitDataUrl('kael', palette);
      expect(second).toBe(first);
      urls.set(palette, first!);
    }

    // Legacy getExPortraitUrl delegates cleanly to the EX tier cache
    expect(renderer.getExPortraitUrl('kael')).toBe(urls.get('ex'));

    // Every non-default tier produces a distinct recolored portrait from default
    expect(urls.get('ex')).not.toBe(urls.get('default'));
    expect(urls.get('overdrive')).not.toBe(urls.get('default'));
    expect(urls.get('apex')).not.toBe(urls.get('default'));
    expect(urls.get('gold')).not.toBe(urls.get('default'));
    expect(urls.get('gold')).not.toBe(urls.get('ex'));
    expect(urls.get('apex')).not.toBe(urls.get('overdrive'));
  });

  it('swaps fighter look accents and worn spark colors for every PaletteId tier', () => {
    const { renderer } = setupRendererWithMockSheets(['kael', 'yumi']);
    const state = createGameState('kael', 'yumi');
    const baseKael = getFighterDef('kael');

    const internal = renderer as unknown as {
      withWornColor(
        ev: {
          id: number;
          type: 'hitSpark';
          x: number;
          y: number;
          owner?: 0 | 1;
          color?: string;
        },
        s: typeof state,
      ): { color?: string };
    };

    for (const palette of PALETTE_ORDER) {
      renderer.setPalettes([palette, 'default'], ['kael', 'yumi']);
      const expected = getFighterPalette('kael', palette);
      const mapped = internal.withWornColor(
        { id: 1, type: 'hitSpark', x: 400, y: 360, owner: 0, color: baseKael.accentColor },
        state,
      );
      expect(mapped.color).toBe(palette === 'default' ? baseKael.accentColor : expected.accentColor);
    }
  });

  it('draws NYX specials in the worn outfit colors and renders her super for every tier', () => {
    const { renderer, mainCanvas } = setupRendererWithMockSheets(['nyx', 'kael']);
    const moves = getFighterDef('nyx').moves;
    for (const palette of PALETTE_ORDER) {
      renderer.setPalettes([palette, 'default'], ['nyx', 'kael']);
      const worn = getFighterPalette('nyx', palette);
      const accent = palette === 'default' ? getFighterDef('nyx').accentColor : worn.accentColor;
      for (const moveId of ['special1', 'special2', 'exSpecial1', 'exSpecial2', 'super'] as const) {
        const state = createGameState('nyx', 'kael', { skipIntro: true });
        state.fighters[0].state = 'attack';
        state.fighters[0].currentMove = moveId;
        state.fighters[0].moveFrame = moves[moveId].hitWindows[0].startFrame + 1;
        mainCanvas.ctx.records.length = 0;
        renderer.render(state);
        const slashFills = mainCanvas.ctx.records.filter(
          (r) => r.op === 'fill' && r.composite === 'lighter' && r.fillStyle === accent,
        );
        if (moveId === 'super') {
          // Supers draw through the shared choreography layer, which keeps signature colors
          expect(mainCanvas.ctx.records.length, `${palette} super`).toBeGreaterThan(0);
        } else {
          expect(slashFills.length, `${palette} ${moveId}`).toBeGreaterThan(0);
        }
        expect(mainCanvas.ctx.shadowBlurWrites).toBe(0);
      }
    }
  });

  it('renders Character Select preview for all 5 tiers with crisp smoothing, zero shadowBlur/filter, and exact applyBodyScale alignment', () => {
    const { renderer } = setupRendererWithMockSheets(['yumi']);
    const previewCanvas = createMockCanvas(240, 260);

    for (const palette of PALETTE_ORDER) {
      previewCanvas.ctx.records.length = 0;
      // Frame 10 in attack mode uses specials[3] where yumi has bodyScale = 1.2 AND sheen is active (10 < 28)
      renderer.renderFighterPreview(
        previewCanvas as unknown as HTMLCanvasElement,
        'yumi',
        1,
        10,
        'attack',
        palette,
      );

      expect(previewCanvas.ctx.shadowBlurWrites).toBe(0);
      expect(previewCanvas.ctx.filterWrites).toBe(0);
      expect(previewCanvas.ctx.imageSmoothingEnabled).toBe(false);

      const draws = previewCanvas.ctx.records.filter((r) => r.op === 'drawImage');
      if (palette === 'gold') {
        // Expect back aura + 8 rim blits (outer 4 + inner 4) + main sprite + gold sheen overlay
        expect(draws.length).toBeGreaterThanOrEqual(11);
        // Main sprite and gold sheen overlay must share the exact same applyBodyScale transform & destination box!
        const yumiScale = getSpriteBodyScale('yumi', 'specials', 3);
        expect(yumiScale).toBeGreaterThan(1.15);
        const bodyScaledDraws = draws.filter(
          (d) => Math.abs(Math.abs(d.transform.sy) - yumiScale) < 0.08 && d.dst !== undefined,
        );
        expect(bodyScaledDraws.length).toBeGreaterThanOrEqual(10);
        // Last two body-scaled draws are the main sprite and the additive gold sheen overlay
        const mainSpriteDraw = bodyScaledDraws[bodyScaledDraws.length - 2];
        const goldSheenDraw = bodyScaledDraws[bodyScaledDraws.length - 1];
        expect(goldSheenDraw.composite).toBe('lighter');
        expect(goldSheenDraw.transform.tx).toBeCloseTo(mainSpriteDraw.transform.tx, 5);
        expect(goldSheenDraw.transform.ty).toBeCloseTo(mainSpriteDraw.transform.ty, 5);
        expect(goldSheenDraw.transform.sx).toBeCloseTo(mainSpriteDraw.transform.sx, 5);
        expect(goldSheenDraw.transform.sy).toBeCloseTo(mainSpriteDraw.transform.sy, 5);
        expect(goldSheenDraw.dst).toEqual(mainSpriteDraw.dst);
      } else if (palette === 'apex') {
        // Back aura + 8 rim blits + main sprite
        expect(draws.length).toBeGreaterThanOrEqual(10);
      } else if (palette === 'overdrive') {
        // 4 rim blits + main sprite
        expect(draws.length).toBeGreaterThanOrEqual(5);
      } else {
        // Main sprite only
        expect(draws.length).toBe(1);
      }
    }
  });

  it('aligns in-match mastery rim and gold sheen with applyBodyScale and enforces aura particle caps', () => {
    const { renderer, mainCanvas } = setupRendererWithMockSheets(['kael', 'yumi']);
    const state = createGameState('kael', 'yumi');
    state.phase = 'fighting';
    state.fighters[0].state = 'attack';
    state.fighters[0].currentMove = 'heavy';
    state.fighters[0].moveFrame = 6;
    state.fighters[1].state = 'idle';

    renderer.setPalettes(['gold', 'apex'], ['kael', 'yumi']);

    // Run 200 simulation ticks to verify particle caps stay bounded (MAX_AURA_SPARKS = 48)
    for (let t = 0; t < 200; t += 1) {
      renderer.ingestSimulationTick(state);
    }
    const auraSparks = (renderer as unknown as { auraSparks: unknown[] }).auraSparks;
    expect(auraSparks.length).toBeGreaterThan(0);
    expect(auraSparks.length).toBeLessThanOrEqual(48);

    // Tick into an active gold sheen window (200 % 108 = 92; advance 20 ticks -> 220 % 108 = 4)
    for (let t = 0; t < 20; t += 1) {
      renderer.ingestSimulationTick(state);
    }
    mainCanvas.ctx.records.length = 0;
    renderer.render(state);

    expect(mainCanvas.ctx.shadowBlurWrites).toBe(0);
    expect(mainCanvas.ctx.filterWrites).toBe(0);
    expect(mainCanvas.ctx.imageSmoothingEnabled).toBe(false);

    // Verify Tier 10 golden ground ring shimmer stroke (#ffd84d) rendered
    const goldRingStrokes = mainCanvas.ctx.records.filter(
      (r) => r.op === 'stroke' && r.strokeStyle === '#ffd84d' && r.composite === 'lighter',
    );
    expect(goldRingStrokes.length).toBeGreaterThanOrEqual(1);

    // Verify bodyScaleOffsetY matches spriteScale.ts for Kael's heavy attack frame
    const kaelBodyScale = getSpriteBodyScale('kael', 'attacks', 1);
    expect(kaelBodyScale).toBeGreaterThan(1);
    expect(bodyScaleOffsetY(kaelBodyScale, 3)).toBeCloseTo(3 * (1 - kaelBodyScale), 5);
  });

  it('bounds contour, stage rim, and floor bounce sprite caches and allocates zero canvases on steady-state frames', () => {
    const { created } = installMockDocument();
    const mainCanvas = createMockCanvas(960, 540);
    const renderer = new ArcadeRenderer(mainCanvas as unknown as HTMLCanvasElement);

    const internal = renderer as unknown as {
      sheets: Record<FighterId, Record<SpriteSheetKey, unknown>>;
      contourCache: Map<string, HTMLCanvasElement>;
      rimCache: Map<string, HTMLCanvasElement>;
      bounceCache: Map<string, HTMLCanvasElement>;
    };

    const keys: SpriteSheetKey[] = ['idle', 'walk', 'attacks', 'specials', 'reactions', 'portrait'];
    for (const id of ROSTER_ORDER) {
      for (const key of keys) {
        const w = key === 'walk' ? 128 * 8 : key === 'portrait' ? 128 : 128 * 4;
        internal.sheets[id][key] = createMockCanvas(w, 128);
      }
    }

    // Exercise all 10 fighters across all 10 stages, both facings, and multiple states/palettes
    for (let i = 0; i < ROSTER_ORDER.length; i++) {
      const p1 = ROSTER_ORDER[i];
      const p2 = ROSTER_ORDER[(i + 1) % ROSTER_ORDER.length];
      const stageId = STAGE_ORDER[i];
      const state = createGameState(p1, p2, { skipIntro: true, stageId });
      state.fighters[0].state = 'walkForward';
      state.fighters[1].state = 'attack';
      state.fighters[1].currentMove = 'heavy';
      for (let sf = 0; sf < 8; sf++) {
        state.fighters[0].stateFrame = sf * 3;
        state.fighters[1].moveFrame = sf;
        state.fighters[0].facing = sf % 2 === 0 ? 1 : -1;
        renderer.render(state);
        expect(internal.contourCache.size).toBeLessThanOrEqual(32);
        expect(internal.rimCache.size).toBeLessThanOrEqual(48);
        expect(internal.bounceCache.size).toBeLessThanOrEqual(32);
      }
    }

    // Steady-state frames on the same matchup & stage must allocate ZERO new offscreen canvases
    const steadyState = createGameState('kael', 'yumi', { skipIntro: true, stageId: 'neon_rooftop' });
    steadyState.fighters[0].state = 'idle';
    steadyState.fighters[1].state = 'idle';
    // Warm up the idle frames
    for (let t = 0; t < 24; t++) {
      steadyState.fighters[0].stateFrame = t;
      steadyState.fighters[1].stateFrame = t;
      renderer.render(steadyState);
    }
    const canvasesBeforeSteady = created.length;
    for (let t = 0; t < 24; t++) {
      steadyState.fighters[0].stateFrame = t;
      steadyState.fighters[1].stateFrame = t;
      renderer.render(steadyState);
    }
    expect(created.length).toBe(canvasesBeforeSteady);
    expect(mainCanvas.ctx.shadowBlurWrites).toBe(0);
    expect(mainCanvas.ctx.filterWrites).toBe(0);

    // Mirror match renders skewed P1/P2 indicator cleanly without errors or filters
    const mirror = createGameState('kael', 'kael', { skipIntro: true, stageId: 'kyoto_night_market' });
    renderer.render(mirror);
    expect(mainCanvas.ctx.shadowBlurWrites).toBe(0);
    expect(mainCanvas.ctx.filterWrites).toBe(0);
  });
});
