import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import {
  getTitlePair,
  TITLE_PAIRS,
  TITLE_ROTATION_INTERVAL_MS,
} from './titleRotation';

describe('titleRotation', () => {
  it('uses a 15 second interval', () => {
    expect(TITLE_ROTATION_INTERVAL_MS).toBe(15000);
  });

  it('starts on kael vs yumi', () => {
    expect(getTitlePair(0)).toEqual({ left: 'kael', right: 'yumi' });
  });

  it('shows all fighters across a full cycle', () => {
    const seen = new Set<string>();
    for (let i = 0; i < TITLE_PAIRS.length; i++) {
      const p = getTitlePair(i);
      seen.add(p.left);
      seen.add(p.right);
    }
    expect([...seen].sort()).toEqual([...ROSTER_ORDER].sort());
  });

  it('never pairs a fighter with itself', () => {
    for (const p of TITLE_PAIRS) expect(p.left).not.toBe(p.right);
  });

  it('wraps and never repeats a fighter in consecutive pairs', () => {
    const len = TITLE_PAIRS.length;
    expect(getTitlePair(len)).toEqual(getTitlePair(0));
    expect(getTitlePair(-1)).toEqual(getTitlePair(len - 1));
    for (let i = 0; i < len; i++) {
      const a = getTitlePair(i);
      const b = getTitlePair(i + 1);
      expect([a.left, a.right]).not.toContain(b.left);
      expect([a.left, a.right]).not.toContain(b.right);
    }
  });
});
