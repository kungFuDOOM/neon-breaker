// 18 gameplay Achievements / Medals with deterministic evaluation and localStorage persistence.

import type { DailyChallengeData } from './dailyChallenge';
import { ROSTER_ORDER } from './fighters';
import type { ProgressData } from './progress';
import type { RecordsData } from './records';

export const ACHIEVEMENTS_STORAGE_KEY = 'nb.achievements.v1';
export const ARCADE_SPEEDRUN_TARGET_MS = 240_000; // 4:00.00

export type AchievementCategory = 'ARCADE' | 'COMBAT' | 'MODES' | 'DAILY';

export type AchievementId =
  | 'first_victory'
  | 'arcade_clear_1'
  | 'arcade_clear_3'
  | 'arcade_clear_all'
  | 'arcade_speedrun'
  | 'arcade_no_continue'
  | 'survival_5'
  | 'survival_10'
  | 'perfect_round_1'
  | 'parry_5'
  | 'parry_25'
  | 'super_finish_1'
  | 'combo_6'
  | 'tutorial_clear'
  | 'combo_trial_1'
  | 'combo_trial_5'
  | 'daily_1'
  | 'daily_streak_3';

export interface AchievementContext {
  records: RecordsData;
  progress: ProgressData;
  daily: DailyChallengeData;
}

export interface AchievementDefinition {
  id: AchievementId;
  title: string;
  description: string;
  category: AchievementCategory;
  icon: string;
  target: number;
  getCurrent: (ctx: AchievementContext) => number;
}

export interface AchievementStatus {
  def: AchievementDefinition;
  current: number;
  target: number;
  unlocked: boolean;
  unlockedAt: number | null;
}

export interface AchievementsData {
  version: 1;
  unlockedAt: Partial<Record<AchievementId, number>>;
}

export type AchievementsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function getTotalWins(records: RecordsData): number {
  let total = 0;
  for (const id of ROSTER_ORDER) {
    total += records.fighters[id]?.wins ?? 0;
  }
  return total;
}

function getClearedFighterCount(progress: ProgressData): number {
  let count = 0;
  for (const id of ROSTER_ORDER) {
    if ((progress.arcade[id]?.clears ?? 0) > 0) count += 1;
  }
  return count;
}

function hasSpeedrunClear(progress: ProgressData): number {
  for (const id of ROSTER_ORDER) {
    const rec = progress.arcade[id];
    if (rec && rec.clears > 0 && rec.bestTimeMs > 0 && rec.bestTimeMs < ARCADE_SPEEDRUN_TARGET_MS) {
      return 1;
    }
  }
  return 0;
}

function getMaxSurvivalBest(records: RecordsData, progress: ProgressData): number {
  let best = progress.survivalBest;
  for (const id of ROSTER_ORDER) {
    const fighterBest = records.fighters[id]?.survivalBest ?? 0;
    if (fighterBest > best) best = fighterBest;
  }
  return best;
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    id: 'first_victory',
    title: 'FIRST VICTORY',
    description: 'Win your first offline match.',
    category: 'COMBAT',
    icon: '★',
    target: 1,
    getCurrent: ({ records }) => getTotalWins(records),
  },
  {
    id: 'arcade_clear_1',
    title: 'NEON CHALLENGER',
    description: 'Clear Arcade mode with any fighter.',
    category: 'ARCADE',
    icon: '🏆',
    target: 1,
    getCurrent: ({ progress }) => getClearedFighterCount(progress),
  },
  {
    id: 'arcade_clear_3',
    title: 'TRIPLE THREAT',
    description: 'Clear Arcade mode with 3 different fighters.',
    category: 'ARCADE',
    icon: '✦',
    target: 3,
    getCurrent: ({ progress }) => getClearedFighterCount(progress),
  },
  {
    id: 'arcade_clear_all',
    title: 'ROSTER MASTER',
    description: 'Clear Arcade mode with all 10 fighters.',
    category: 'ARCADE',
    icon: '♛',
    target: ROSTER_ORDER.length,
    getCurrent: ({ progress }) => getClearedFighterCount(progress),
  },
  {
    id: 'arcade_speedrun',
    title: 'SPEED BREAKER',
    description: 'Clear Arcade mode in under 4:00.',
    category: 'ARCADE',
    icon: '⚡',
    target: 1,
    getCurrent: ({ progress }) => hasSpeedrunClear(progress),
  },
  {
    id: 'arcade_no_continue',
    title: 'ONE COIN CLEAR',
    description: 'Clear Arcade mode without using a continue.',
    category: 'ARCADE',
    icon: '◎',
    target: 1,
    getCurrent: ({ records }) => records.arcadeNoContinueClears,
  },
  {
    id: 'survival_5',
    title: 'SURVIVOR',
    description: 'Reach a 5-win streak in Survival mode.',
    category: 'MODES',
    icon: '▲',
    target: 5,
    getCurrent: ({ records, progress }) => getMaxSurvivalBest(records, progress),
  },
  {
    id: 'survival_10',
    title: 'BOSS BREAKER',
    description: 'Reach a 10-win streak in Survival mode.',
    category: 'MODES',
    icon: '❖',
    target: 10,
    getCurrent: ({ records, progress }) => getMaxSurvivalBest(records, progress),
  },
  {
    id: 'perfect_round_1',
    title: 'UNTOUCHABLE',
    description: 'Win a round with a Perfect health bar.',
    category: 'COMBAT',
    icon: '◈',
    target: 1,
    getCurrent: ({ records }) => records.combat.perfectRounds,
  },
  {
    id: 'parry_5',
    title: 'JUST GUARD',
    description: 'Land 5 Perfect Parries in offline matches.',
    category: 'COMBAT',
    icon: '⛨',
    target: 5,
    getCurrent: ({ records }) => records.combat.totalParries,
  },
  {
    id: 'parry_25',
    title: 'PARRY MASTER',
    description: 'Land 25 Perfect Parries in offline matches.',
    category: 'COMBAT',
    icon: '✧',
    target: 25,
    getCurrent: ({ records }) => records.combat.totalParries,
  },
  {
    id: 'super_finish_1',
    title: 'FINISHING BLOW',
    description: 'Finish a round with a Super Move KO.',
    category: 'COMBAT',
    icon: '✹',
    target: 1,
    getCurrent: ({ records }) => records.combat.superFinishes,
  },
  {
    id: 'combo_6',
    title: 'CHAIN BREAKER',
    description: 'Land a 6-hit combo in an offline match.',
    category: 'COMBAT',
    icon: '⚔',
    target: 6,
    getCurrent: ({ records }) => records.combat.maxCombo,
  },
  {
    id: 'tutorial_clear',
    title: 'READY TO FIGHT',
    description: 'Complete the 6-step Basics Tutorial.',
    category: 'MODES',
    icon: '✓',
    target: 1,
    getCurrent: ({ records }) => (records.tutorialCompleted ? 1 : 0),
  },
  {
    id: 'combo_trial_1',
    title: 'LAB INITIATE',
    description: 'Clear any Combo Trial in Training mode.',
    category: 'MODES',
    icon: '◇',
    target: 1,
    getCurrent: ({ records }) => records.clearedTrialIds.length,
  },
  {
    id: 'combo_trial_5',
    title: 'COMBO SCHOLAR',
    description: 'Clear 5 different Combo Trials in Training mode.',
    category: 'MODES',
    icon: '★',
    target: 5,
    getCurrent: ({ records }) => records.clearedTrialIds.length,
  },
  {
    id: 'daily_1',
    title: 'DAILY CONTENDER',
    description: 'Complete a Daily Challenge.',
    category: 'DAILY',
    icon: '☀',
    target: 1,
    getCurrent: ({ daily }) => daily.totalCompletions,
  },
  {
    id: 'daily_streak_3',
    title: 'STREAK KEEPER',
    description: 'Reach a 3-day Daily Challenge streak.',
    category: 'DAILY',
    icon: '🔥',
    target: 3,
    getCurrent: ({ daily }) => Math.max(daily.bestStreak, daily.currentStreak),
  },
];

const VALID_IDS = new Set<string>(ACHIEVEMENTS.map((a) => a.id));

/** Evaluates progress and unlock state for every medal. */
export function evaluateAchievementStatuses(
  ctx: AchievementContext,
  saved?: AchievementsData,
): AchievementStatus[] {
  return ACHIEVEMENTS.map((def) => {
    const rawCurrent = Math.max(0, Math.floor(def.getCurrent(ctx)));
    const unlockedAt = saved?.unlockedAt[def.id] ?? null;
    const metNow = rawCurrent >= def.target;
    const unlocked = unlockedAt !== null || metNow;
    const current = unlocked ? def.target : Math.min(rawCurrent, def.target);
    return {
      def,
      current,
      target: def.target,
      unlocked,
      unlockedAt,
    };
  });
}

function emptyAchievements(): AchievementsData {
  return { version: 1, unlockedAt: {} };
}

function parseAchievements(raw: string | null): AchievementsData {
  const data = emptyAchievements();
  if (!raw) return data;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return data;
  }
  if (typeof saved !== 'object' || saved === null) return data;
  const { unlockedAt } = saved as { unlockedAt?: unknown };
  if (typeof unlockedAt === 'object' && unlockedAt !== null) {
    for (const [id, ts] of Object.entries(unlockedAt as Record<string, unknown>)) {
      if (!VALID_IDS.has(id)) continue;
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        data.unlockedAt[id as AchievementId] = Math.floor(ts);
      }
    }
  }
  return data;
}

function defaultStorage(): AchievementsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Persists unlocked achievement timestamps and detects newly earned medals. */
export class AchievementsStore {
  private readonly storage: AchievementsStorage | null;
  private data: AchievementsData;

  constructor(storage?: AchievementsStorage | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.data = this.load();
  }

  getData(): AchievementsData {
    return structuredClone(this.data);
  }

  getUnlockedCount(): number {
    return Object.keys(this.data.unlockedAt).length;
  }

  getTotalCount(): number {
    return ACHIEVEMENTS.length;
  }

  isUnlocked(id: AchievementId): boolean {
    return this.data.unlockedAt[id] !== undefined;
  }

  getStatuses(ctx: AchievementContext): AchievementStatus[] {
    return evaluateAchievementStatuses(ctx, this.data);
  }

  /**
   * Evaluates all medals against current snapshots, persists any newly unlocked ones,
   * and returns ONLY the newly unlocked definitions for toast notifications.
   */
  sync(ctx: AchievementContext, now: number = Date.now()): AchievementDefinition[] {
    this.mergeSaved();
    const newlyUnlocked: AchievementDefinition[] = [];
    const timestamp = Math.max(1, Math.floor(now));

    for (const def of ACHIEVEMENTS) {
      if (this.data.unlockedAt[def.id] !== undefined) continue;
      const current = Math.max(0, Math.floor(def.getCurrent(ctx)));
      if (current >= def.target) {
        this.data.unlockedAt[def.id] = timestamp;
        newlyUnlocked.push(def);
      }
    }

    if (newlyUnlocked.length > 0) {
      this.save();
    }
    return newlyUnlocked;
  }

  private load(): AchievementsData {
    try {
      return parseAchievements(this.storage?.getItem(ACHIEVEMENTS_STORAGE_KEY) ?? null);
    } catch {
      return emptyAchievements();
    }
  }

  /** Keeps the earliest unlock timestamp across tabs. */
  private mergeSaved(): void {
    const saved = this.load();
    for (const def of ACHIEVEMENTS) {
      const theirs = saved.unlockedAt[def.id];
      const ours = this.data.unlockedAt[def.id];
      if (theirs !== undefined && (ours === undefined || theirs < ours)) {
        this.data.unlockedAt[def.id] = theirs;
      }
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked: keep unlocks in memory for the current session.
    }
  }
}
