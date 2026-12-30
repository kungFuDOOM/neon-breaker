import { describe, expect, it } from 'vitest';
import {
  compactInPlace,
  drawGlow,
  GlowSpriteCache,
  GradientCache,
  parseColor,
  prefersReducedMotion,
  tintedRgba,
} from './renderUtil';

function fakeContext() {
  const calls = { gradients: 0, stops: [] as Array<[number, string]>, draws: [] as number[][] };
  const gradient = {
    addColorStop: (offset: number, color: string) => calls.stops.push([offset, color]),
  };
  const make = () => {
    calls.gradients += 1;
    return gradient;
  };
  const ctx = {
    globalAlpha: 1,
    imageSmoothingEnabled: false,
    fillStyle: '',
    fillRect: () => undefined,
    createRadialGradient: make,
    createLinearGradient: make,
    drawImage(_img: unknown, ...rect: number[]) {
      calls.draws.push([...rect, this.globalAlpha, this.imageSmoothingEnabled ? 1 : 0]);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('color helpers', () => {
  it('parses hex and rgb() colors and falls back to white', () => {
    expect(parseColor('#ff8000')).toEqual({ r: 255, g: 128, b: 0 });
    expect(parseColor('#ff800066')).toEqual({ r: 255, g: 128, b: 0 });
    expect(parseColor('#0af')).toEqual({ r: 0, g: 170, b: 255 });
    expect(parseColor('rgba(12, 34, 56, 0.5)')).toEqual({ r: 12, g: 34, b: 56 });
    expect(parseColor('not-a-color')).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('applies alpha and whitening', () => {
    expect(tintedRgba('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
    expect(tintedRgba('#ff0000', 1, 1)).toBe('rgba(255, 255, 255, 1)');
  });
});

describe('GlowSpriteCache', () => {
  it('renders each glow once and reuses the sprite', () => {
    const { ctx, calls } = fakeContext();
    const cache = new GlowSpriteCache(8, () => ({ getContext: () => ctx }) as unknown as HTMLCanvasElement);
    const first = cache.soft('#00e5ff');
    expect(cache.soft('#00e5ff')).toBe(first);
    expect(cache.hot('#00e5ff')).not.toBe(first);
    expect(calls.gradients).toBe(2);
    const last = calls.stops[calls.stops.length - 1];
    expect(last[0]).toBe(1);
    expect(last[1].endsWith(', 0)')).toBe(true);
  });

  it('stays within its capacity', () => {
    const { ctx } = fakeContext();
    const cache = new GlowSpriteCache(4, () => ({ getContext: () => ctx }) as unknown as HTMLCanvasElement);
    for (let i = 0; i < 20; i++) cache.soft(`#0000${(16 + i).toString(16)}`);
    expect(cache.size).toBe(4);
  });

  it('caches a soft transparent-edge contactShadow sprite once', () => {
    const { ctx, calls } = fakeContext();
    const cache = new GlowSpriteCache(8, () => ({ getContext: () => ctx }) as unknown as HTMLCanvasElement);
    const first = cache.contactShadow();
    expect(cache.contactShadow()).toBe(first);
    expect(calls.gradients).toBe(1);
    const lastStop = calls.stops[calls.stops.length - 1];
    expect(lastStop[0]).toBe(1);
    expect(lastStop[1]).toBe('rgba(2, 4, 12, 0)');
  });
});

describe('drawGlow', () => {
  it('centers the sprite, smooths only that draw, and restores crisp sampling', () => {
    const { ctx, calls } = fakeContext();
    drawGlow(ctx, {} as CanvasImageSource, 100, 50, 20, 10, 0.4);
    expect(calls.draws).toEqual([[80, 40, 40, 20, 0.4, 1]]);
    expect(ctx.imageSmoothingEnabled).toBe(false);
  });

  it('skips invisible or degenerate glows', () => {
    const { ctx, calls } = fakeContext();
    drawGlow(ctx, {} as CanvasImageSource, 0, 0, 20, 10, 0);
    drawGlow(ctx, {} as CanvasImageSource, 0, 0, 0, 10, 1);
    expect(calls.draws).toHaveLength(0);
  });
});

describe('GradientCache', () => {
  it('builds once per key and stays bounded', () => {
    const { ctx, calls } = fakeContext();
    const cache = new GradientCache(3);
    const a = cache.verticalText(ctx, -34, 4, '#fff', '#ff0', '#f00', 0.5);
    expect(cache.verticalText(ctx, -34, 4, '#fff', '#ff0', '#f00', 0.5)).toBe(a);
    expect(calls.gradients).toBe(1);
    for (let i = 0; i < 10; i++) cache.get(`k${i}`, ctx, (c) => c.createLinearGradient(0, 0, 0, 1));
    expect(cache.size).toBeLessThanOrEqual(3);
  });
});

describe('compactInPlace', () => {
  it('drops entries in order without replacing the array', () => {
    const items = [1, 2, 3, 4, 5, 6];
    const same = items;
    compactInPlace(items, (n) => n % 2 === 0);
    expect(items).toBe(same);
    expect(items).toEqual([2, 4, 6]);
  });
});

describe('prefersReducedMotion', () => {
  it('is false where media queries are unavailable', () => {
    expect(prefersReducedMotion()).toBe(false);
  });
});
