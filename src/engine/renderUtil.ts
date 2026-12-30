// Shared low-level render helpers: color parsing, pre-rendered glow sprites, cached gradients,
// in-place array compaction, and the reduced-motion preference. Nothing here touches game state.

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const WHITE: Readonly<Rgb> = { r: 255, g: 255, b: 255 };

/** Parses #rgb, #rrggbb, #rrggbbaa and rgb()/rgba() colors; anything else resolves to white. */
export function parseColor(color: string): Rgb {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(color);
  if (fn) {
    return {
      r: Math.min(255, Number(fn[1])),
      g: Math.min(255, Number(fn[2])),
      b: Math.min(255, Number(fn[3])),
    };
  }
  return { ...WHITE };
}

/** Formats a color as rgba() with the given alpha, optionally blended toward white (0..1). */
export function tintedRgba(color: string, alpha: number, whiten = 0): string {
  const c = parseColor(color);
  const w = Math.max(0, Math.min(1, whiten));
  const mix = (v: number): number => Math.round(v + (255 - v) * w);
  return `rgba(${mix(c.r)}, ${mix(c.g)}, ${mix(c.b)}, ${alpha})`;
}

/** Offset / CSS color pairs of a radial glow ramp, center first. */
export type GlowStops = ReadonlyArray<readonly [offset: number, color: string]>;

export const GLOW_SPRITE_SIZE = 128;

type CanvasFactory = (size: number) => HTMLCanvasElement;

function createSquareCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

/**
 * Radial glows rendered once to small offscreen sprites and reused every frame. Drawing one is a
 * single scaled drawImage, and pulsing is done with globalAlpha instead of rebuilding gradients.
 */
export class GlowSpriteCache {
  private readonly sprites = new Map<string, HTMLCanvasElement>();

  constructor(
    private readonly capacity = 64,
    private readonly createCanvas: CanvasFactory = createSquareCanvas,
  ) {}

  get size(): number {
    return this.sprites.size;
  }

  /** Soft single-color falloff (ambient lamps, floor pools, haze). */
  soft(color: string): HTMLCanvasElement {
    const key = `soft:${color}`;
    return this.sprites.get(key) ?? this.build(key, [
      [0, tintedRgba(color, 1)],
      [0.25, tintedRgba(color, 0.62)],
      [0.5, tintedRgba(color, 0.26)],
      [0.75, tintedRgba(color, 0.07)],
      [1, tintedRgba(color, 0)],
    ]);
  }

  /** Same falloff with a white-hot center (combat lights). */
  hot(color: string): HTMLCanvasElement {
    const key = `hot:${color}`;
    return this.sprites.get(key) ?? this.build(key, [
      [0, tintedRgba(color, 1, 0.7)],
      [0.2, tintedRgba(color, 0.78, 0.28)],
      [0.48, tintedRgba(color, 0.32)],
      [0.75, tintedRgba(color, 0.08)],
      [1, tintedRgba(color, 0)],
    ]);
  }

  /** Custom ramp. The key must uniquely identify the stops. */
  ramp(key: string, stops: GlowStops): HTMLCanvasElement {
    const fullKey = `ramp:${key}`;
    return this.sprites.get(fullKey) ?? this.build(fullKey, stops);
  }

  /** Soft dark radial occlusion disc for grounded contact and directional cast shadows. */
  contactShadow(): HTMLCanvasElement {
    return this.ramp('contact-shadow', [
      [0, 'rgba(2, 4, 12, 0.84)'],
      [0.38, 'rgba(2, 4, 12, 0.52)'],
      [0.72, 'rgba(2, 4, 12, 0.16)'],
      [1, 'rgba(2, 4, 12, 0)'],
    ]);
  }

  private build(key: string, stops: GlowStops): HTMLCanvasElement {
    if (this.sprites.size >= this.capacity) {
      const oldest = this.sprites.keys().next().value;
      if (oldest !== undefined) this.sprites.delete(oldest);
    }
    const canvas = this.createCanvas(GLOW_SPRITE_SIZE);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = GLOW_SPRITE_SIZE / 2;
      const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
      for (const [offset, color] of stops) grad.addColorStop(offset, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
    }
    this.sprites.set(key, canvas);
    return canvas;
  }
}

/**
 * Draws a glow sprite centered at (x, y) with the given radii. Smoothing is on for the soft
 * falloff only and always handed back disabled so sprites drawn afterwards stay pixel-crisp.
 */
export function drawGlow(
  ctx: CanvasRenderingContext2D,
  sprite: CanvasImageSource,
  x: number,
  y: number,
  rx: number,
  ry: number,
  alpha: number,
): void {
  if (alpha <= 0.004 || rx <= 0 || ry <= 0) return;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
  ctx.imageSmoothingEnabled = false;
}

/** Bounded gradient cache for gradients whose geometry is fixed in local (or unit) space. */
export class GradientCache {
  private readonly gradients = new Map<string, CanvasGradient>();

  constructor(private readonly capacity = 96) {}

  get size(): number {
    return this.gradients.size;
  }

  get(
    key: string,
    ctx: CanvasRenderingContext2D,
    build: (ctx: CanvasRenderingContext2D) => CanvasGradient,
  ): CanvasGradient {
    const hit = this.gradients.get(key);
    if (hit) return hit;
    if (this.gradients.size >= this.capacity) this.gradients.clear();
    const grad = build(ctx);
    this.gradients.set(key, grad);
    return grad;
  }

  /** Three-stop vertical text fill between two baseline-relative y positions. */
  verticalText(
    ctx: CanvasRenderingContext2D,
    y0: number,
    y1: number,
    top: string,
    mid: string,
    bottom: string,
    midStop: number,
  ): CanvasGradient {
    return this.get(`text:${y0}:${y1}:${top}:${mid}:${bottom}:${midStop}`, ctx, (c) => {
      const grad = c.createLinearGradient(0, y0, 0, y1);
      grad.addColorStop(0, top);
      grad.addColorStop(midStop, mid);
      grad.addColorStop(1, bottom);
      return grad;
    });
  }
}

/** Removes entries failing `keep` without allocating a new array. Order is preserved. */
export function compactInPlace<T>(items: T[], keep: (item: T) => boolean): void {
  let write = 0;
  for (let read = 0; read < items.length; read++) {
    const item = items[read];
    if (keep(item)) items[write++] = item;
  }
  items.length = write;
}

let reducedMotionQuery: MediaQueryList | null | undefined;

/** Live prefers-reduced-motion state (false where media queries are unavailable). */
export function prefersReducedMotion(): boolean {
  if (reducedMotionQuery === undefined) {
    reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
  }
  return reducedMotionQuery?.matches ?? false;
}
