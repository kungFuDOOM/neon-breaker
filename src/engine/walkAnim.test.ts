import { describe, expect, it } from 'vitest';
import {
  DASH_BACKWARD_FRAME_INDEX,
  WALK_CYCLE_FRAMES,
  WALK_FORWARD_PX_PER_FRAME,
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
