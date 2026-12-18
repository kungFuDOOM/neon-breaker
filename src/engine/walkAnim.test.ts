import { describe, expect, it } from 'vitest';
import { walkFrameIndex } from './walkAnim';

function sequence(direction: 'forward' | 'backward', speed: number, frames: number): number[] {
  const out: number[] = [];
  for (let f = 0; f < frames; f++) {
    const i = walkFrameIndex(direction, f, speed);
    if (out[out.length - 1] !== i) out.push(i);
  }
  return out;
}

describe('walk animation playback order', () => {
  it('plays the strip in reverse (3,2,1,0) when walking forward', () => {
    expect(sequence('forward', 6.2, 60).slice(0, 5)).toEqual([3, 2, 1, 0, 3]);
  });

  it('plays the strip in order (0,1,2,3) when walking backward', () => {
    expect(sequence('backward', 5.0, 70).slice(0, 5)).toEqual([0, 1, 2, 3, 0]);
  });

  it('starts each walk on the right pose and keeps every index in range', () => {
    expect(walkFrameIndex('forward', 0, 6.2)).toBe(3);
    expect(walkFrameIndex('backward', 0, 5.0)).toBe(0);
    for (let f = 0; f < 200; f++) {
      for (const d of ['forward', 'backward'] as const) {
        const i = walkFrameIndex(d, f, 7.4);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThanOrEqual(3);
      }
    }
  });

  it('steps faster for faster walkers so feet stay paced to ground speed', () => {
    const changes = (speed: number) => {
      let c = 0;
      for (let f = 1; f < 120; f++) {
        if (walkFrameIndex('forward', f, speed) !== walkFrameIndex('forward', f - 1, speed)) c++;
      }
      return c;
    };
    expect(changes(7.4)).toBeGreaterThan(changes(4.6));
  });
});
