import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import { STAGE_ORDER } from './stages';
import {
  getTitleBackdropStage,
  getTitlePair,
  getTitleStageForPair,
  TITLE_PAIRS,
  TITLE_ROTATION_INTERVAL_MS,
} from './titleRotation';

const stageBackdropFiles = import.meta.glob('../../public/sprites/stage_*.webp');

describe('titleRotation', () => {
  it('uses a 5 second interval', () => {
    expect(TITLE_ROTATION_INTERVAL_MS).toBe(5000);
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

  it('resolves every left fighter to a valid home stage with an existing backdrop', () => {
    for (const pair of TITLE_PAIRS) {
      const stage = getTitleBackdropStage(pair.left);
      expect(STAGE_ORDER).toContain(stage.id);
      expect(stage.homeFighterId).toBe(pair.left);
      expect('../../public/' + stage.imageFile in stageBackdropFiles, stage.imageFile).toBe(true);
    }
  });

  it('opens on the Neo Tokyo rooftop for kael', () => {
    expect(getTitleBackdropStage('kael').id).toBe('neon_rooftop');
    expect(getTitleStageForPair(0).id).toBe('neon_rooftop');
  });

  it('follows the left fighter across the rotation and wraps', () => {
    const len = TITLE_PAIRS.length;
    for (let i = 0; i < len; i++) {
      expect(getTitleStageForPair(i)).toBe(getTitleBackdropStage(TITLE_PAIRS[i].left));
    }
    expect(getTitleStageForPair(len)).toBe(getTitleStageForPair(0));
    expect(getTitleStageForPair(-1)).toBe(getTitleStageForPair(len - 1));
  });
});
