import { describe, expect, it } from 'vitest';
import {
  DASH_BACKWARD_FRAME_INDEX,
  WALK_CYCLE_FRAMES,
  WALK_FORWARD_PX_PER_FRAME,
  dashBackwardFrameIndex,
  dashForwardFrameIndex,
  walkFrameIndex,
  walkStepPhase,
} from './walkAnim';

function sequence(direction: 'forward' | 'backward', speed: number, frames: number): number[] {
  const out: number[] = [];
  for (let f = 0; f < frames; f++) {
    const i = walkFrameIndex(direction, f, speed);
    if (out[out.length - 1] !== i) out.push(i);
  }
  return out;
}

describe('12-frame walk animation playback', () => {
  it('plays all 12 frames in forward order (0..11, 0) when walking forward', () => {
    expect(sequence('forward', 6.2, 40).slice(0, 13)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0,
    ]);
  });

  it('plays all 12 frames in reverse order (11..0, 11) when walking backward', () => {
    expect(sequence('backward', 5.0, 45).slice(0, 13)).toEqual([
      11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 11,
    ]);
  });

  it('starts on frame 0 forward and frame 11 backward, staying in 0..11', () => {
    expect(walkFrameIndex('forward', 0, 6.2)).toBe(0);
    expect(walkFrameIndex('backward', 0, 5.0)).toBe(11);
    for (const d of ['forward', 'backward'] as const) {
      for (let f = -2; f < 120; f++) {
        const i = walkFrameIndex(d, f, 7.4);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(WALK_CYCLE_FRAMES);
      }
    }
  });

  it('scales stride cadence with fighter ground speed so faster fighters step faster', () => {
    const transitions = (speed: number) => {
      let c = 0;
      for (let f = 1; f < 180; f++) {
        if (walkFrameIndex('forward', f, speed) !== walkFrameIndex('forward', f - 1, speed)) c++;
      }
      return c;
    };
    expect(transitions(7.4)).toBeGreaterThan(transitions(6.0)); // Kage > Kael
    expect(transitions(6.0)).toBeGreaterThan(transitions(4.6)); // Kael > Gaius
  });

  it('calibrates full 12-frame stride distance to match world movement', () => {
    const fullCycleWorldPx = WALK_FORWARD_PX_PER_FRAME * WALK_CYCLE_FRAMES;
    expect(fullCycleWorldPx).toBeGreaterThanOrEqual(160);
    expect(fullCycleWorldPx).toBeLessThanOrEqual(210);
    const phase = walkStepPhase('forward', 5, 6.2);
    expect(phase).toBeGreaterThanOrEqual(0);
    expect(phase).toBeLessThan(1);
  });
});

describe('forward and backward dash frame selection', () => {
  it('advances forward dash strictly in forward stride order across all 12 frames', () => {
    const dashSeq = Array.from({ length: 12 }, (_, f) => dashForwardFrameIndex(f));
    expect(dashSeq).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1]);
    for (let i = 1; i < dashSeq.length; i++) {
      expect(dashSeq[i]).toBe((dashSeq[i - 1] + 1) % WALK_CYCLE_FRAMES);
    }
  });

  it('uses a valid in-bounds frame for backdash', () => {
    expect(DASH_BACKWARD_FRAME_INDEX).toBeGreaterThanOrEqual(0);
    expect(DASH_BACKWARD_FRAME_INDEX).toBeLessThan(WALK_CYCLE_FRAMES);
  });
});

describe('frame count fallback for stale cached walk strips', () => {
  for (const frameCount of [12, 4]) {
    it(`keeps walk, dash and step indices inside 0..${frameCount - 1} when the sheet has ${frameCount} frames`, () => {
      for (const d of ['forward', 'backward'] as const) {
        for (let f = -3; f < 240; f++) {
          for (const speed of [4.6, 5.0, 6.2, 7.4]) {
            const i = walkFrameIndex(d, f, speed, frameCount);
            expect(Number.isInteger(i)).toBe(true);
            expect(i).toBeGreaterThanOrEqual(0);
            expect(i).toBeLessThan(frameCount);
            const phase = walkStepPhase(d, f, speed, frameCount);
            expect(phase).toBeGreaterThanOrEqual(0);
            expect(phase).toBeLessThan(1);
          }
        }
      }
      for (let f = -3; f < 240; f++) {
        const i = dashForwardFrameIndex(f, frameCount);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(frameCount);
      }
      const back = dashBackwardFrameIndex(frameCount);
      expect(back).toBeGreaterThanOrEqual(0);
      expect(back).toBeLessThan(frameCount);
    });
  }

  it('plays every frame of a 4-frame fallback strip in order forward and reverse backward', () => {
    const seq = (d: 'forward' | 'backward') => {
      const out: number[] = [];
      for (let f = 0; f < 200; f++) {
        const i = walkFrameIndex(d, f, d === 'forward' ? 6.2 : 5.0, 4);
        if (out[out.length - 1] !== i) out.push(i);
      }
      return out.slice(0, 5);
    };
    expect(seq('forward')).toEqual([0, 1, 2, 3, 0]);
    expect(seq('backward')).toEqual([3, 2, 1, 0, 3]);
  });

  it('defaults to the 12-frame cycle and keeps the original backdash frame', () => {
    expect(dashBackwardFrameIndex()).toBe(DASH_BACKWARD_FRAME_INDEX);
    expect(dashBackwardFrameIndex(12)).toBe(8);
    expect(walkFrameIndex('backward', 0, 5.0)).toBe(11);
  });
});
