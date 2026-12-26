import { describe, expect, it, vi } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import { getFighterPalette, PALETTE_ORDER } from './palettes';
import {
  createThrowAnimSample,
  getThrowChoreography,
  sampleThrowAnim,
  type ThrowStage,
} from './throwAnim';
import {
  createThrowVfxScene,
  drawThrowBackVfx,
  drawThrowFrontVfx,
  drawThrowSlamResidualVfx,
  resolveThrowVfxPalette,
} from './throwVfx';
import { GROUND_Y, type Facing } from './types';

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const ALL_STAGES: readonly ThrowStage[] = ['clinch', 'setup', 'apex', 'slam'];

interface InstrumentedMockCtx {
  ctx: CanvasRenderingContext2D;
  drawCalls: () => number;
  saveCount: () => number;
  restoreCount: () => number;
  shadowBlurWrites: number[];
  filterWrites: unknown[];
}

function createInstrumentedCtx(): InstrumentedMockCtx {
  const shadowBlurWrites: number[] = [];
  const filterWrites: unknown[] = [];

  const save = vi.fn();
  const restore = vi.fn();
  const fill = vi.fn();
  const stroke = vi.fn();
  const fillRect = vi.fn();

  const mock: Record<string, unknown> = {
    save,
    restore,
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    transform: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    setLineDash: vi.fn(),
    fill,
    stroke,
    fillRect,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineDashOffset: 0,
  };

  let shadowBlurVal = 0;
  Object.defineProperty(mock, 'shadowBlur', {
    get: () => shadowBlurVal,
    set: (v: number) => {
      shadowBlurVal = v;
      shadowBlurWrites.push(v);
    },
    enumerable: true,
    configurable: true,
  });

  let filterVal = 'none';
  Object.defineProperty(mock, 'filter', {
    get: () => filterVal,
    set: (v: unknown) => {
      filterVal = String(v);
      filterWrites.push(v);
    },
    enumerable: true,
    configurable: true,
  });

  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    drawCalls: () => fill.mock.calls.length + stroke.mock.calls.length + fillRect.mock.calls.length,
    saveCount: () => save.mock.calls.length,
    restoreCount: () => restore.mock.calls.length,
    shadowBlurWrites,
    filterWrites,
  };
}

describe('throwVfx - palette resolution, 10 fighters x 4 stages, zero filter/shadowBlur', () => {
  it('resolves valid hex palettes matching getFighterPalette across all 10 fighters x 5 tiers', () => {
    expect(ROSTER_ORDER).toHaveLength(10);
    expect(PALETTE_ORDER).toEqual(['default', 'ex', 'overdrive', 'apex', 'gold']);

    for (const fighterId of ROSTER_ORDER) {
      for (const tier of PALETTE_ORDER) {
        const expected = getFighterPalette(fighterId, tier);
        const resolved = resolveThrowVfxPalette(fighterId, tier);

        expect(resolved.primary).toBe(expected.accentColor);
        expect(resolved.secondary).toBe(expected.secondaryColor);
        expect(resolved.primary).toMatch(HEX_COLOR_RE);
        expect(resolved.secondary).toMatch(HEX_COLOR_RE);
        expect(resolved.hot).toMatch(HEX_COLOR_RE);
        expect(resolved.shadow).toMatch(HEX_COLOR_RE);

        // Cached zero-allocation reference stability
        expect(resolveThrowVfxPalette(fighterId, tier)).toBe(resolved);
      }

      // Worn tiers visibly shift palette colors from default
      const defPal = resolveThrowVfxPalette(fighterId, 'default');
      const exPal = resolveThrowVfxPalette(fighterId, 'ex');
      const goldPal = resolveThrowVfxPalette(fighterId, 'gold');
      expect(exPal.primary).not.toBe(defPal.primary);
      expect(goldPal.primary).not.toBe(exPal.primary);
    }
  });

  it('draws back and front throw VFX across all 10 fighters x all 4 stages with zero shadowBlur/filter', () => {
    const sample = createThrowAnimSample();
    const scene = createThrowVfxScene();

    for (const fighterId of ROSTER_ORDER) {
      const choreo = getThrowChoreography(fighterId);

      for (const stage of ALL_STAGES) {
        const matchingPhase = choreo.phases.find((p) => p.stage === stage);
        expect(matchingPhase, `${fighterId} should have stage ${stage}`).toBeDefined();
        const midFrame = Math.floor((matchingPhase!.start + matchingPhase!.end) * 0.5);

        for (const facing of [1, -1] as readonly Facing[]) {
          sampleThrowAnim(fighterId, 'yumi', midFrame, midFrame + 12, sample);
          expect(sample.active).toBe(true);
          expect(sample.stage).toBe(stage);

          scene.tick = midFrame + 12;
          scene.attackerX = 480;
          scene.attackerY = GROUND_Y;
          scene.facing = facing;
          scene.victimX = 480 + sample.victimRelX * facing;
          scene.victimY = GROUND_Y + sample.victimRelY;
          scene.palette = resolveThrowVfxPalette(fighterId, 'default');
          scene.calm = facing === -1;

          const backMock = createInstrumentedCtx();
          drawThrowBackVfx(backMock.ctx, sample, scene);
          expect(backMock.drawCalls(), `${fighterId} back ${stage} facing=${facing}`).toBeGreaterThan(0);
          expect(backMock.saveCount()).toBe(backMock.restoreCount());
          expect(backMock.shadowBlurWrites.filter((v) => v > 0)).toEqual([]);
          expect(backMock.filterWrites).toEqual([]);

          const frontMock = createInstrumentedCtx();
          drawThrowFrontVfx(frontMock.ctx, sample, scene);
          expect(frontMock.drawCalls(), `${fighterId} front ${stage} facing=${facing}`).toBeGreaterThan(0);
          expect(frontMock.saveCount()).toBe(frontMock.restoreCount());
          expect(frontMock.shadowBlurWrites.filter((v) => v > 0)).toEqual([]);
          expect(frontMock.filterWrites).toEqual([]);
        }
      }
    }
  });

  it('draws post-slam residual VFX for all 10 fighters across all 5 palette tiers with zero shadowBlur/filter', () => {
    for (const fighterId of ROSTER_ORDER) {
      for (const tier of PALETTE_ORDER) {
        const pal = resolveThrowVfxPalette(fighterId, tier);
        for (const progress of [0.05, 0.35, 0.75]) {
          const mock = createInstrumentedCtx();
          drawThrowSlamResidualVfx(mock.ctx, fighterId, 540, GROUND_Y, 1, progress, pal);
          expect(mock.drawCalls(), `${fighterId}:${tier}@${progress}`).toBeGreaterThan(0);
          expect(mock.saveCount()).toBe(mock.restoreCount());
          expect(mock.shadowBlurWrites.filter((v) => v > 0)).toEqual([]);
          expect(mock.filterWrites).toEqual([]);
        }
      }
    }
  });

  it('safely no-ops when throw sample is inactive or slam residual progress is out of range', () => {
    const inactive = createThrowAnimSample();
    const scene = createThrowVfxScene();
    const mock = createInstrumentedCtx();

    drawThrowBackVfx(mock.ctx, inactive, scene);
    drawThrowFrontVfx(mock.ctx, inactive, scene);
    drawThrowSlamResidualVfx(mock.ctx, 'kael', 480, GROUND_Y, 1, -0.1, scene.palette);
    drawThrowSlamResidualVfx(mock.ctx, 'kael', 480, GROUND_Y, 1, 1.0, scene.palette);
    drawThrowSlamResidualVfx(mock.ctx, 'kael', 480, GROUND_Y, 1, Number.NaN, scene.palette);

    expect(mock.drawCalls()).toBe(0);
    expect(mock.shadowBlurWrites).toEqual([]);
    expect(mock.filterWrites).toEqual([]);
  });
});
