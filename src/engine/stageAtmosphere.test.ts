import { describe, expect, it } from 'vitest';
import {
  advanceMote,
  foregroundAlpha,
  hash01,
  lampFlicker,
  lightningStrobe,
  MAX_BACK_MOTES,
  MAX_FRONT_MOTES,
  seedMotes,
  STAGE_ART_HEIGHT,
  STAGE_ART_WIDTH,
  STAGE_SCENES,
  StageAtmosphere,
  wrapX,
  type AtmosphereFrame,
  type Mote,
} from './stageAtmosphere';
import { GlowSpriteCache, GradientCache } from './renderUtil';
import { STAGE_ORDER } from './stages';
import { GROUND_Y } from './types';

const makeMotes = (n: number): Mote[] =>
  Array.from({ length: n }, () => ({ x: 0, y: 0, size: 1, speed: 1, phase: 0 }));

describe('STAGE_SCENES', () => {
  it('covers exactly the ten stages', () => {
    expect(Object.keys(STAGE_SCENES).sort()).toEqual([...STAGE_ORDER].sort());
  });

  it('matches each stage theme with its own particle kind', () => {
    expect(STAGE_SCENES.neon_rooftop.front.kind).toBe('rain');
    expect(STAGE_SCENES.ironclad_foundry.back.kind).toBe('ember');
    expect(STAGE_SCENES.ironclad_foundry.back.vy).toBeLessThan(0);
    expect(STAGE_SCENES.astral_observatory.back.kind).toBe('star');
    expect(STAGE_SCENES.midnight_bamboo_shrine.front.kind).toBe('leaf');
    expect(STAGE_SCENES.crimson_citadel.front.kind).toBe('ash');
    expect(STAGE_SCENES.crimson_citadel.front.vy).toBeGreaterThan(0);
    expect(STAGE_SCENES.voltaic_turbine.back.kind).toBe('ember');
    expect(STAGE_SCENES.voltaic_turbine.back.vy).toBeLessThan(0);
    expect(STAGE_SCENES.glacier_sanctum.back.kind).toBe('star');
    expect(STAGE_SCENES.glacier_sanctum.front.kind).toBe('dust');
    expect(STAGE_SCENES.kyoto_night_market.front.kind).toBe('rain');
  });

  it('keeps particle counts, lamps and overlay opacity bounded', () => {
    for (const id of STAGE_ORDER) {
      const s = STAGE_SCENES[id];
      expect(s.back.count).toBeLessThanOrEqual(MAX_BACK_MOTES);
      expect(s.front.count).toBeLessThanOrEqual(MAX_FRONT_MOTES);
      expect(s.lamps.length).toBeLessThanOrEqual(12);
      expect(s.sheen.length).toBeGreaterThan(0);
      expect(s.sheen.length).toBeLessThanOrEqual(12);
      expect(s.hazeAlpha).toBeLessThanOrEqual(0.1);
      for (const lamp of s.lamps) expect(lamp.alpha).toBeLessThanOrEqual(0.2);
      for (const sheen of s.sheen) expect(sheen.alpha).toBeLessThanOrEqual(0.2);
    }
  });

  it('anchors every light inside the backdrop art', () => {
    for (const id of STAGE_ORDER) {
      for (const lamp of STAGE_SCENES[id].lamps) {
        expect(lamp.x).toBeGreaterThanOrEqual(0);
        expect(lamp.x).toBeLessThanOrEqual(STAGE_ART_WIDTH);
        expect(lamp.y).toBeGreaterThanOrEqual(0);
        expect(lamp.y).toBeLessThanOrEqual(STAGE_ART_HEIGHT);
      }
    }
  });

  it('moves foreground particles faster than background ones', () => {
    for (const id of STAGE_ORDER) {
      expect(STAGE_SCENES[id].front.depth).toBeGreaterThan(STAGE_SCENES[id].back.depth);
    }
  });
});

describe('atmosphere math', () => {
  it('hashes deterministically into 0..1', () => {
    for (let i = 0; i < 50; i++) {
      expect(hash01(i)).toBe(hash01(i));
      expect(hash01(i)).toBeGreaterThanOrEqual(0);
      expect(hash01(i)).toBeLessThan(1);
    }
  });

  it('wraps x into range from either side', () => {
    expect(wrapX(5, 0, 10)).toBe(5);
    expect(wrapX(-3, 0, 10)).toBe(7);
    expect(wrapX(23, 0, 10)).toBe(3);
    expect(wrapX(-1, -20, 20)).toBe(-1);
    expect(wrapX(5, 10, 10)).toBe(10);
  });

  it('thins foreground particles where fighters stand', () => {
    expect(foregroundAlpha(300)).toBeCloseTo(0.35, 5);
    expect(foregroundAlpha(60)).toBeCloseTo(1, 5);
    expect(foregroundAlpha(GROUND_Y + 40)).toBeCloseTo(1, 5);
  });

  it('keeps lamp flicker within a sane range and steadier when flicker is low', () => {
    for (let t = 0; t < 600; t += 7) {
      for (const flicker of [0, 0.5, 1]) {
        const v = lampFlicker(t, 3, flicker);
        expect(v).toBeGreaterThanOrEqual(0.49);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(lampFlicker(t, 3, 0)).toBeGreaterThanOrEqual(0.81);
    }
  });

  it('strobes lightning normally but only swells softly in calm mode', () => {
    expect(lightningStrobe(0.01, false)).toBe(0);
    expect(lightningStrobe(0.7, false)).toBe(0.7);
    expect(lightningStrobe(0.5, false)).toBeLessThan(lightningStrobe(0.4, false));
    expect(lightningStrobe(0.4, true)).toBeLessThan(lightningStrobe(0.5, true));
    expect(lightningStrobe(0.7, true)).toBeLessThan(0.25);
  });
});

describe('ambient particles', () => {
  it('stay inside their layer bounds on every stage', () => {
    const left = -40;
    const right = 1000;
    for (const id of STAGE_ORDER) {
      for (const layer of [STAGE_SCENES[id].back, STAGE_SCENES[id].front]) {
        const motes = makeMotes(layer.count);
        seedMotes(motes, layer, left, right);
        for (let tick = 0; tick < 900; tick++) {
          for (const m of motes) advanceMote(m, layer, tick, left, right, 1);
        }
        for (const m of motes) {
          expect(m.x).toBeGreaterThanOrEqual(left);
          expect(m.x).toBeLessThan(right);
          expect(m.y).toBeGreaterThanOrEqual(layer.top);
          expect(m.y).toBeLessThanOrEqual(layer.bottom);
          expect(m.size).toBeGreaterThanOrEqual(layer.minSize);
          expect(m.size).toBeLessThanOrEqual(layer.maxSize);
        }
      }
    }
  });

  it('seeds the same layout every time', () => {
    const layer = STAGE_SCENES.midnight_bamboo_shrine.front;
    const a = makeMotes(layer.count);
    const b = makeMotes(layer.count);
    seedMotes(a, layer, 0, 960);
    seedMotes(b, layer, 0, 960);
    expect(a).toEqual(b);
  });
});

describe('StageAtmosphere rendering across all 10 stages', () => {
  function makeStubCtx() {
    let draws = 0;
    let fills = 0;
    let strokes = 0;
    const noop = () => {};
    const grad = () => ({ addColorStop: noop });
    const ctx = {
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: false,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineJoin: 'miter',
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      ellipse: noop,
      quadraticCurveTo: noop,
      fillRect: () => {
        fills += 1;
      },
      fill: () => {
        fills += 1;
      },
      stroke: () => {
        strokes += 1;
      },
      drawImage: () => {
        draws += 1;
      },
      createLinearGradient: grad,
      createRadialGradient: grad,
    };
    return {
      ctx: ctx as unknown as CanvasRenderingContext2D,
      counts: () => ({ draws, fills, strokes }),
      reset: () => {
        draws = 0;
        fills = 0;
        strokes = 0;
      },
    };
  }

  it('renders drawBack and drawFront cleanly for every stage in normal and calm modes with bounded caches', () => {
    const glowStub = makeStubCtx();
    const glows = new GlowSpriteCache(80, () => ({ getContext: () => glowStub.ctx }) as unknown as HTMLCanvasElement);
    const gradients = new GradientCache(96);
    const atmo = new StageAtmosphere(glows, gradients);
    const stub = makeStubCtx();

    for (const calm of [false, true]) {
      for (const stageId of STAGE_ORDER) {
        atmo.advance(stageId, 120, -40, 1000, 1);
        const frame: AtmosphereFrame = {
          tick: 120,
          left: -40,
          right: 1000,
          camX: 480,
          art: { x: -52, y: -30, scale: 0.83 },
          reactive: 0.4,
          reactiveColor: '#00e5ff',
          lightning: 0.5,
          calm,
        };
        stub.reset();
        atmo.drawBack(stub.ctx, stageId, frame);
        atmo.drawFront(stub.ctx, stageId, frame);
        const c = stub.counts();
        expect(c.draws + c.fills + c.strokes, `${stageId} calm=${calm}`).toBeGreaterThan(10);
      }
    }

    expect(glows.size).toBeLessThanOrEqual(80);
    expect(gradients.size).toBeLessThanOrEqual(96);
  });
});
