import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER, getFighterDef } from './fighters';
import {
  SPRITE_ANCHOR_ROW,
  SPRITE_SOLE_EDGE,
  bodyScaleOffsetY,
  getSpriteBodyScale,
} from './spriteScale';
import type { FighterId, SpriteSheetKey } from './types';
import { getGroundedKnockdownFrameIndex } from './victoryEmote';

const FRAME = 128;
const STRIPS = ['idle', 'walk', 'attacks', 'specials', 'reactions'] as const;

interface Box {
  top: number;
  /** First empty row under the art. */
  bottom: number;
}

/** Opaque rows of every frame in a strip (8-bit RGBA, non-interlaced PNG). */
function readFrameBoxes(fighterId: FighterId, sheet: SpriteSheetKey): Box[] {
  const png = readFileSync(resolve('public/sprites', fighterId, `${sheet}.png`));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  expect(height).toBe(FRAME);

  const idat: Buffer[] = [];
  for (let p = 8; p < png.length; ) {
    const len = png.readUInt32BE(p);
    if (png.toString('latin1', p + 4, p + 8) === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + len));
    p += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const left = i >= 4 ? px[at - 4] : 0;
      const up = y > 0 ? px[at - stride] : 0;
      const upLeft = i >= 4 && y > 0 ? px[at - stride - 4] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const base = left + up - upLeft;
        const dl = Math.abs(base - left);
        const du = Math.abs(base - up);
        const dul = Math.abs(base - upLeft);
        predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
      }
      px[at] = raw[y * (stride + 1) + 1 + i] + predicted;
    }
  }

  return Array.from({ length: width / FRAME }, (_, frame) => {
    let top = FRAME;
    let bottom = 0;
    for (let y = 0; y < FRAME; y++) {
      for (let x = frame * FRAME; x < (frame + 1) * FRAME; x++) {
        if (px[y * stride + x * 4 + 3] > 40) {
          top = Math.min(top, y);
          bottom = y + 1;
        }
      }
    }
    return { top, bottom };
  });
}

const boxes = Object.fromEntries(
  ROSTER_ORDER.map((id) => [
    id,
    Object.fromEntries(STRIPS.map((sheet) => [sheet, readFrameBoxes(id, sheet)])),
  ]),
) as Record<FighterId, Record<(typeof STRIPS)[number], Box[]>>;

function idleHeight(id: FighterId): number {
  const idle = boxes[id].idle;
  return idle.reduce((sum, b) => sum + SPRITE_SOLE_EDGE - b.top, 0) / idle.length;
}

/** Height above the soles relative to idle, as drawn and after normalization. */
function relativeHeight(id: FighterId, sheet: (typeof STRIPS)[number], frame: number) {
  const drawn = (SPRITE_SOLE_EDGE - boxes[id][sheet][frame].top) / idleHeight(id);
  return { drawn, scaled: drawn * getSpriteBodyScale(id, sheet, frame) };
}

function lowFrame(id: FighterId): number {
  return getFighterDef(id).attackFrameMap?.low ?? 3;
}

/** Screen y, relative to the fighter position, of a frame row once normalized at 3x. */
function screenY(row: number, scale: number): number {
  return bodyScaleOffsetY(scale, 3) + (row - SPRITE_ANCHOR_ROW) * 3 * scale;
}

describe('sprite body scale', () => {
  it('leaves idle untouched for every fighter', () => {
    for (const id of ROSTER_ORDER) {
      for (let i = 0; i < 4; i++) expect(getSpriteBodyScale(id, 'idle', i)).toBe(1);
    }
  });

  it('keeps every factor within a modest correction range', () => {
    for (const id of ROSTER_ORDER) {
      for (const sheet of STRIPS) {
        boxes[id][sheet].forEach((_, i) => {
          const s = getSpriteBodyScale(id, sheet, i);
          expect(s, `${id} ${sheet}[${i}]`).toBeGreaterThanOrEqual(0.88);
          expect(s, `${id} ${sheet}[${i}]`).toBeLessThanOrEqual(1.32);
        });
      }
    }
  });

  it('wraps indices per strip length and falls back safely', () => {
    expect(boxes.yumi.walk).toHaveLength(8);
    expect(getSpriteBodyScale('yumi', 'walk', 7)).toBe(0.93);
    expect(getSpriteBodyScale('yumi', 'walk', 15)).toBe(0.93);
    expect(getSpriteBodyScale('yumi', 'walk', -1)).toBe(0.93);
    expect(getSpriteBodyScale('raja', 'attacks', 5)).toBe(getSpriteBodyScale('raja', 'attacks', 1));
    expect(getSpriteBodyScale('raja', 'attacks', Number.NaN)).toBe(
      getSpriteBodyScale('raja', 'attacks', 0),
    );
    expect(getSpriteBodyScale('raja', 'portrait', 0)).toBe(1);
  });
});

describe('normalized sprites against the shipped art', () => {
  it('draws jabs, hit reactions and walks close to idle height', () => {
    for (const id of ROSTER_ORDER) {
      const frames: Array<[(typeof STRIPS)[number], number]> = [
        ['attacks', 0],
        ['reactions', 1],
        ...boxes[id].walk.map((_, i): ['walk', number] => ['walk', i]),
      ];
      for (const [sheet, i] of frames) {
        const { drawn, scaled } = relativeHeight(id, sheet, i);
        const label = `${id} ${sheet}[${i}] ${drawn.toFixed(2)} -> ${scaled.toFixed(2)}`;
        // Leaning hit poses sit a little lower than a straight stance; Kage stands up out of his low prowl on walk and hit
        expect(scaled, label).toBeGreaterThan(sheet === 'reactions' ? 0.82 : 0.9);
        expect(scaled, label).toBeLessThan(
          id === 'kage' && (sheet === 'reactions' || sheet === 'walk') ? 1.22 : 1.14,
        );
        expect(Math.abs(1 - scaled), label).toBeLessThanOrEqual(Math.abs(1 - drawn) + 0.05);
      }
    }
  });

  it('keeps the head level through the walk cycle', () => {
    for (const id of ROSTER_ORDER) {
      const heights = boxes[id].walk.map(
        (b, i) => (SPRITE_SOLE_EDGE - b.top) * getSpriteBodyScale(id, 'walk', i),
      );
      expect(Math.max(...heights) - Math.min(...heights), id).toBeLessThanOrEqual(5);
    }
  });

  it('keeps crouches, sweeps and knockdowns low', () => {
    for (const id of ROSTER_ORDER) {
      expect(relativeHeight(id, 'attacks', lowFrame(id)).scaled, `${id} low`).toBeLessThan(0.86);
      const down = getGroundedKnockdownFrameIndex(id);
      // A knockdown never grows by more than its own body-scale correction
      expect(getSpriteBodyScale(id, 'reactions', down), `${id} knockdown`).toBeLessThanOrEqual(1.15);
      expect(relativeHeight(id, 'reactions', down).scaled, `${id} knockdown`).toBeLessThan(0.86);
    }
  });

  it('pins planted soles to the same line as idle and keeps airborne frames off it', () => {
    const ground = screenY(SPRITE_SOLE_EDGE, 1);
    const airborne: string[] = [];
    for (const id of ROSTER_ORDER) {
      for (const sheet of STRIPS) {
        boxes[id][sheet].forEach((b, i) => {
          const sole = screenY(b.bottom, getSpriteBodyScale(id, sheet, i));
          if (b.bottom === SPRITE_SOLE_EDGE) {
            expect(sole, `${id} ${sheet}[${i}]`).toBeCloseTo(ground, 6);
          } else {
            airborne.push(`${id} ${sheet}[${i}]`);
            const gap = ground - screenY(b.bottom, 1);
            // The drawn gap under a leaping pose changes proportionally with the body scale
            expect(sole, `${id} ${sheet}[${i}]`).toBeLessThan(ground);
            expect(Math.abs(ground - sole - gap), `${id} ${sheet}[${i}]`).toBeLessThan(13);
          }
        });
      }
    }
    expect(airborne.sort()).toEqual([
      'gaius specials[2]',
      'kage reactions[2]',
      'kurogane specials[2]',
      'nyx reactions[2]',
      'raja specials[2]',
    ]);
  });
});
