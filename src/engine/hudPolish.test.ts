import { describe, expect, it } from 'vitest';
import {
  calloutPopScale,
  canvasTextScale,
  clampLabelX,
  COMBO_PUNCH_FRAMES,
  comboPunchScale,
  createDamageTrail,
  isEmphasizedCallout,
  resetDamageTrail,
  stepDamageTrail,
} from './hudPolish';

function drain(hz: number, seconds: number): number {
  const trail = createDamageTrail();
  stepDamageTrail(trail, 0.5, 0);
  for (let i = 0; i < Math.round(hz * seconds); i++) stepDamageTrail(trail, 0.5, 1000 / hz);
  return trail.ratio;
}

describe('stepDamageTrail', () => {
  it('holds after a hit, then drains down to the current health', () => {
    const trail = createDamageTrail();
    expect(stepDamageTrail(trail, 0.7, 16)).toBeCloseTo(0.3, 5);
    expect(trail.ratio).toBe(1);
    for (let i = 0; i < 10; i++) expect(stepDamageTrail(trail, 0.7, 16)).toBe(0);
    expect(trail.ratio).toBe(1);
    let prev = trail.ratio;
    for (let i = 0; i < 300; i++) {
      stepDamageTrail(trail, 0.7, 16);
      expect(trail.ratio).toBeLessThanOrEqual(prev);
      expect(trail.ratio).toBeGreaterThanOrEqual(0.7);
      prev = trail.ratio;
    }
    expect(trail.ratio).toBe(0.7);
  });

  it('drains at the same speed regardless of refresh rate', () => {
    expect(Math.abs(drain(60, 0.7) - drain(120, 0.7))).toBeLessThan(0.02);
    expect(drain(60, 0.7)).toBeLessThan(0.95);
  });

  it('restarts the hold on every combo hit', () => {
    const trail = createDamageTrail();
    for (let hit = 1; hit <= 5; hit++) {
      stepDamageTrail(trail, 1 - hit * 0.1, 16);
      for (let i = 0; i < 10; i++) stepDamageTrail(trail, 1 - hit * 0.1, 16);
    }
    expect(trail.ratio).toBe(1);
  });

  it('snaps up with healing and resets to full', () => {
    const trail = createDamageTrail();
    trail.ratio = 0.2;
    trail.health = 0.2;
    expect(stepDamageTrail(trail, 1, 16)).toBe(0);
    expect(trail.ratio).toBe(1);
    stepDamageTrail(trail, 0.1, 16);
    resetDamageTrail(trail);
    expect(trail).toEqual(createDamageTrail());
  });
});

describe('comboPunchScale', () => {
  it('slams in large, dips below full size, and settles at exactly 1', () => {
    const scales: number[] = [];
    for (let f = COMBO_PUNCH_FRAMES; f >= 0; f--) scales.push(comboPunchScale(f));
    expect(scales[0]).toBeGreaterThan(1.4);
    expect(Math.min(...scales)).toBeLessThan(1);
    expect(Math.min(...scales)).toBeGreaterThan(0.95);
    expect(scales[scales.length - 1]).toBe(1);
  });
});

describe('callouts', () => {
  it('emphasizes counters and parries over routine labels', () => {
    expect(isEmphasizedCallout('COUNTER!')).toBe(true);
    expect(isEmphasizedCallout('PARRY!')).toBe(true);
    expect(isEmphasizedCallout('EX!')).toBe(false);
    expect(calloutPopScale(30, true)).toBeGreaterThan(calloutPopScale(30, false));
  });

  it('pops large and settles at its resting size', () => {
    expect(calloutPopScale(0, true)).toBeGreaterThan(1.9);
    expect(calloutPopScale(0, false)).toBeCloseTo(1.38, 5);
    expect(calloutPopScale(8, true)).toBe(1.3);
    expect(calloutPopScale(6, false)).toBe(1);
  });
});

describe('text layout', () => {
  it('enlarges canvas text only on small displays, within a cap', () => {
    expect(canvasTextScale(1080)).toBe(1);
    expect(canvasTextScale(430)).toBe(1);
    expect(canvasTextScale(219)).toBe(1.4);
    expect(canvasTextScale(300)).toBeGreaterThan(1);
    expect(canvasTextScale(0)).toBe(1);
    expect(canvasTextScale(Number.NaN)).toBe(1);
  });

  it('keeps labels fully on screen', () => {
    expect(clampLabelX(5, 90, 960)).toBe(100);
    expect(clampLabelX(955, 90, 960)).toBe(860);
    expect(clampLabelX(480, 90, 960)).toBe(480);
    expect(clampLabelX(10, 600, 960)).toBe(480);
  });
});
