import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import {
  formatClearTime,
  getMasteryRankForClears,
  getNewlyUnlockedTiers,
  getNextMilestoneForClears,
  getUnlockedEndingCount,
  getUnlockedTiersForClears,
  isEndingUnlocked,
  isTierUnlockedForClears,
  markEndingWatched,
  MASTERY_MILESTONES,
  PROGRESS_STORAGE_KEY,
  ProgressStore,
  type ProgressStorage,
} from './progress';

function createMemoryStorage(initial?: Record<string, string>): ProgressStorage & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('mastery milestones and pure progression helpers', () => {
  it('defines milestones at 0, 1, 3, 5, and 10 clears with expected badges', () => {
    expect(MASTERY_MILESTONES.map((m) => m.requiredClears)).toEqual([0, 1, 3, 5, 10]);
    expect(MASTERY_MILESTONES.map((m) => m.paletteId)).toEqual([
      'default',
      'ex',
      'overdrive',
      'apex',
      'gold',
    ]);
    expect(MASTERY_MILESTONES.map((m) => m.badgeText)).toEqual(['', '★1', '★3', '★5', '★10']);
  });

  it('computes unlocked tiers, rank, and next milestone across 0, 1, 2, 3, 4, 5, 9, 10, 15 clears', () => {
    const cases: Array<{
      clears: number;
      unlocked: string[];
      rankBadge: string;
      rankPalette: string;
      nextClears: number | null;
      nextPalette: string | null;
    }> = [
      {
        clears: 0,
        unlocked: ['default'],
        rankBadge: '',
        rankPalette: 'default',
        nextClears: 1,
        nextPalette: 'ex',
      },
      {
        clears: 1,
        unlocked: ['default', 'ex'],
        rankBadge: '★1',
        rankPalette: 'ex',
        nextClears: 3,
        nextPalette: 'overdrive',
      },
      {
        clears: 2,
        unlocked: ['default', 'ex'],
        rankBadge: '★1',
        rankPalette: 'ex',
        nextClears: 3,
        nextPalette: 'overdrive',
      },
      {
        clears: 3,
        unlocked: ['default', 'ex', 'overdrive'],
        rankBadge: '★3',
        rankPalette: 'overdrive',
        nextClears: 5,
        nextPalette: 'apex',
      },
      {
        clears: 4,
        unlocked: ['default', 'ex', 'overdrive'],
        rankBadge: '★3',
        rankPalette: 'overdrive',
        nextClears: 5,
        nextPalette: 'apex',
      },
      {
        clears: 5,
        unlocked: ['default', 'ex', 'overdrive', 'apex'],
        rankBadge: '★5',
        rankPalette: 'apex',
        nextClears: 10,
        nextPalette: 'gold',
      },
      {
        clears: 9,
        unlocked: ['default', 'ex', 'overdrive', 'apex'],
        rankBadge: '★5',
        rankPalette: 'apex',
        nextClears: 10,
        nextPalette: 'gold',
      },
      {
        clears: 10,
        unlocked: ['default', 'ex', 'overdrive', 'apex', 'gold'],
        rankBadge: '★10',
        rankPalette: 'gold',
        nextClears: null,
        nextPalette: null,
      },
      {
        clears: 15,
        unlocked: ['default', 'ex', 'overdrive', 'apex', 'gold'],
        rankBadge: '★10',
        rankPalette: 'gold',
        nextClears: null,
        nextPalette: null,
      },
    ];

    for (const c of cases) {
      expect(getUnlockedTiersForClears(c.clears)).toEqual(c.unlocked);
      expect(isTierUnlockedForClears(c.clears, 'default')).toBe(true);
      expect(isTierUnlockedForClears(c.clears, 'ex')).toBe(c.clears >= 1);
      expect(isTierUnlockedForClears(c.clears, 'overdrive')).toBe(c.clears >= 3);
      expect(isTierUnlockedForClears(c.clears, 'apex')).toBe(c.clears >= 5);
      expect(isTierUnlockedForClears(c.clears, 'gold')).toBe(c.clears >= 10);

      const rank = getMasteryRankForClears(c.clears);
      expect(rank.badgeText).toBe(c.rankBadge);
      expect(rank.paletteId).toBe(c.rankPalette);

      const next = getNextMilestoneForClears(c.clears);
      if (c.nextClears === null) {
        expect(next).toBeNull();
      } else {
        expect(next?.requiredClears).toBe(c.nextClears);
        expect(next?.paletteId).toBe(c.nextPalette);
      }
    }
  });

  it('detects newly unlocked tiers on exact crossings and multi-tier jumps', () => {
    expect(getNewlyUnlockedTiers(0, 1)).toEqual(['ex']);
    expect(getNewlyUnlockedTiers(1, 2)).toEqual([]);
    expect(getNewlyUnlockedTiers(2, 3)).toEqual(['overdrive']);
    expect(getNewlyUnlockedTiers(3, 4)).toEqual([]);
    expect(getNewlyUnlockedTiers(4, 5)).toEqual(['apex']);
    expect(getNewlyUnlockedTiers(8, 9)).toEqual([]);
    expect(getNewlyUnlockedTiers(9, 10)).toEqual(['gold']);
    expect(getNewlyUnlockedTiers(10, 15)).toEqual([]);

    expect(getNewlyUnlockedTiers(0, 5)).toEqual(['ex', 'overdrive', 'apex']);
    expect(getNewlyUnlockedTiers(1, 10)).toEqual(['overdrive', 'apex', 'gold']);
    expect(getNewlyUnlockedTiers(5, 5)).toEqual([]);
    expect(getNewlyUnlockedTiers(5, 3)).toEqual([]);
  });
});

describe('ProgressStore persistence and mastery tracking', () => {
  it('loads legacy nb.progress.v1 saves cleanly and preserves existing clear counts', () => {
    expect(PROGRESS_STORAGE_KEY).toBe('nb.progress.v1');

    const legacySave = JSON.stringify({
      version: 1,
      arcade: {
        kael: { clears: 1, bestTimeMs: 92450 },
        yumi: { clears: 4, bestTimeMs: 81200 },
        kurogane: { clears: 10, bestTimeMs: 75000 },
        corrupt_id: { clears: 99, bestTimeMs: 1000 },
        raja: { clears: 0, bestTimeMs: 50000 },
      },
      survivalBest: 12,
    });

    const storage = createMemoryStorage({ [PROGRESS_STORAGE_KEY]: legacySave });
    const store = new ProgressStore(storage);

    expect(store.getClearCount('kael')).toBe(1);
    expect(store.getClearCount('yumi')).toBe(4);
    expect(store.getClearCount('kurogane')).toBe(10);
    expect(store.getClearCount('raja')).toBe(0);
    expect(store.getClearCount('volt')).toBe(0);
    expect(store.getSurvivalBest()).toBe(12);

    expect(store.isExUnlocked('kael')).toBe(true);
    expect(store.isExUnlocked('raja')).toBe(false);
    expect(store.isTierUnlocked('kael', 'ex')).toBe(true);
    expect(store.isTierUnlocked('kael', 'overdrive')).toBe(false);
    expect(store.isTierUnlocked('yumi', 'overdrive')).toBe(true);
    expect(store.isTierUnlocked('yumi', 'apex')).toBe(false);
    expect(store.isTierUnlocked('kurogane', 'gold')).toBe(true);

    expect(store.getUnlockedTiers('kael')).toEqual(['default', 'ex']);
    expect(store.getUnlockedTiers('yumi')).toEqual(['default', 'ex', 'overdrive']);
    expect(store.getUnlockedTiers('kurogane')).toEqual([
      'default',
      'ex',
      'overdrive',
      'apex',
      'gold',
    ]);

    expect(store.getMasteryRank('kael').badgeText).toBe('★1');
    expect(store.getMasteryRank('yumi').badgeText).toBe('★3');
    expect(store.getMasteryRank('kurogane').badgeText).toBe('★10');
    expect(store.getNextMilestone('kael')?.requiredClears).toBe(3);
    expect(store.getNextMilestone('yumi')?.requiredClears).toBe(5);
    expect(store.getNextMilestone('kurogane')).toBeNull();

    const allCounts = store.getClearCounts();
    expect(Object.keys(allCounts).sort()).toEqual([...ROSTER_ORDER].sort());
    expect(allCounts.kael).toBe(1);
    expect(allCounts.yumi).toBe(4);
    expect(allCounts.kurogane).toBe(10);
    expect(allCounts.nyx).toBe(0);
  });

  it('reports newlyUnlockedTiers and highestNewlyUnlocked on exact milestone crossings (1, 3, 5, 10)', () => {
    const storage = createMemoryStorage();
    const store = new ProgressStore(storage);

    const expectedByClear: Record<number, { ex: boolean; tiers: string[]; highest: string | null }> =
      {
        1: { ex: true, tiers: ['ex'], highest: 'ex' },
        2: { ex: false, tiers: [], highest: null },
        3: { ex: false, tiers: ['overdrive'], highest: 'overdrive' },
        4: { ex: false, tiers: [], highest: null },
        5: { ex: false, tiers: ['apex'], highest: 'apex' },
        6: { ex: false, tiers: [], highest: null },
        7: { ex: false, tiers: [], highest: null },
        8: { ex: false, tiers: [], highest: null },
        9: { ex: false, tiers: [], highest: null },
        10: { ex: false, tiers: ['gold'], highest: 'gold' },
        11: { ex: false, tiers: [], highest: null },
        12: { ex: false, tiers: [], highest: null },
      };

    for (let clear = 1; clear <= 12; clear += 1) {
      const res = store.recordArcadeClear('kael', 120000 - clear * 1000);
      const expected = expectedByClear[clear];
      expect(res.clears).toBe(clear);
      expect(res.exNewlyUnlocked).toBe(expected.ex);
      expect(res.newlyUnlockedTiers).toEqual(expected.tiers);
      expect(res.highestNewlyUnlocked).toBe(expected.highest);
    }

    // Rehydrating from the persisted nb.progress.v1 payload matches in-memory state.
    const reloaded = new ProgressStore(storage);
    expect(reloaded.getClearCount('kael')).toBe(12);
    expect(reloaded.getMasteryRank('kael').badgeText).toBe('★10');
    expect(reloaded.getNextMilestone('kael')).toBeNull();
    expect(reloaded.getClearedFighters()).toEqual(['kael']);
    expect(formatClearTime(83456)).toBe('1:23.45');
  });
});

describe('watched endings', () => {
  it('saves a watched ending and restores it', () => {
    const storage = createMemoryStorage();
    const store = new ProgressStore(storage);
    expect(store.isEndingUnlocked('nyx')).toBe(false);
    expect(store.getUnlockedEndingCount()).toBe(0);

    store.markEndingWatched('nyx');
    store.markEndingWatched('nyx');
    expect(store.isEndingUnlocked('nyx')).toBe(true);
    expect(store.getUnlockedEndingCount()).toBe(1);

    const reloaded = new ProgressStore(storage);
    expect(reloaded.getData().watchedEndings).toEqual({ nyx: true });
    expect(reloaded.isEndingUnlocked('nyx')).toBe(true);
    expect(reloaded.isEndingUnlocked('kael')).toBe(false);
  });

  it('unlocks endings for clears saved before endings were tracked', () => {
    const legacySave = JSON.stringify({
      version: 1,
      arcade: { kael: { clears: 2, bestTimeMs: 90000 }, raja: { clears: 0, bestTimeMs: 0 } },
      survivalBest: 4,
    });
    const store = new ProgressStore(createMemoryStorage({ [PROGRESS_STORAGE_KEY]: legacySave }));
    expect(store.getData().watchedEndings).toEqual({});
    expect(store.isEndingUnlocked('kael')).toBe(true);
    expect(store.isEndingUnlocked('raja')).toBe(false);
    store.markEndingWatched('hana');
    store.markEndingWatched('kael');
    expect(store.getUnlockedEndingCount()).toBe(2);
    expect(store.getClearCount('kael')).toBe(2);
    expect(store.getSurvivalBest()).toBe(4);
  });

  it('keeps only valid watched entries from a damaged save', () => {
    const damaged = JSON.stringify({
      version: 1,
      arcade: {},
      survivalBest: 0,
      watchedEndings: { yumi: true, volt: 'yes', gaius: false, nobody: true },
    });
    const store = new ProgressStore(createMemoryStorage({ [PROGRESS_STORAGE_KEY]: damaged }));
    expect(store.getData().watchedEndings).toEqual({ yumi: true });
    for (const value of ['null', '7', '"kael"']) {
      const raw = `{"version":1,"arcade":{},"survivalBest":0,"watchedEndings":${value}}`;
      const other = new ProgressStore(createMemoryStorage({ [PROGRESS_STORAGE_KEY]: raw }));
      expect(other.getUnlockedEndingCount()).toBe(0);
    }
  });

  it('merges endings watched in another tab', () => {
    const storage = createMemoryStorage();
    const first = new ProgressStore(storage);
    const second = new ProgressStore(storage);
    first.markEndingWatched('kage');
    second.recordArcadeClear('rexx', 60000);
    expect(new ProgressStore(storage).getUnlockedEndingCount()).toBe(2);
  });

  it('pure helpers leave their input alone', () => {
    const before = new ProgressStore(null).getData();
    const after = markEndingWatched(before, 'volt');
    expect(before.watchedEndings).toEqual({});
    expect(isEndingUnlocked(after, 'volt')).toBe(true);
    expect(markEndingWatched(after, 'volt')).toBe(after);
    const full = { ...after, arcade: { kael: { clears: 1, bestTimeMs: 1 }, volt: { clears: 3, bestTimeMs: 1 } } };
    expect(getUnlockedEndingCount(full)).toBe(2);
  });
});
