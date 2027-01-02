// Deterministic Daily Challenge generation, outcome evaluation, and localStorage streak tracking.

import type { AiDifficulty } from './ai';
import { ROSTER_ORDER } from './fighters';
import { getArcadeStageForOpponent } from './stages';
import type { FighterId, MatchRoundConfig, PlayerIndex, StageId } from './types';

export const DAILY_STORAGE_KEY = 'nb.daily.v1';

export type DailyModifierId = 'low_health' | 'blitz_timer' | 'super_finish' | 'iron_boss';

export const DAILY_MODIFIER_ORDER: readonly DailyModifierId[] = [
  'low_health',
  'blitz_timer',
  'super_finish',
  'iron_boss',
];

interface DailyModifierTemplate {
  id: DailyModifierId;
  title: string;
  shortLabel: string;
  description: string;
  roundsToWin: number;
  roundConfig: MatchRoundConfig;
  requiresSuperFinish: boolean;
}

const DAILY_MODIFIERS: Record<DailyModifierId, DailyModifierTemplate> = {
  low_health: {
    id: 'low_health',
    title: 'LOW HP START',
    shortLabel: '50% HP',
    description: 'Start every round at 50% HP and defeat your rival.',
    roundsToWin: 2,
    roundConfig: { p1StartHealthRatio: 0.5 },
    requiresSuperFinish: false,
  },
  blitz_timer: {
    id: 'blitz_timer',
    title: 'BLITZ CLOCK',
    shortLabel: '35s TIMER',
    description: 'Win the match with a 35-second round timer.',
    roundsToWin: 2,
    roundConfig: { roundTimeSeconds: 35 },
    requiresSuperFinish: false,
  },
  super_finish: {
    id: 'super_finish',
    title: 'SUPER FINISHER',
    shortLabel: 'SUPER KO',
    description: 'Start each round with 50% meter. Win the final round with a Super Move KO.',
    roundsToWin: 2,
    roundConfig: { p1StartMeter: 50 },
    requiresSuperFinish: true,
  },
  iron_boss: {
    id: 'iron_boss',
    title: 'IRON GAUNTLET',
    shortLabel: '1R BOSS',
    description: 'Single-round showdown against a 135% HP rival.',
    roundsToWin: 1,
    roundConfig: { p2HealthScale: 1.35 },
    requiresSuperFinish: false,
  },
};

export interface DailyChallengeSpec {
  dateKey: string;
  fighterId: FighterId;
  opponentId: FighterId;
  stageId: StageId;
  difficulty: AiDifficulty;
  roundsToWin: number;
  roundConfig: MatchRoundConfig;
  modifierId: DailyModifierId;
  modifierTitle: string;
  modifierShort: string;
  modifierDesc: string;
  requiresSuperFinish: boolean;
}

export interface DailyChallengeOutcomeInput {
  matchWinner: PlayerIndex | 'draw' | null;
  finalRoundWonBySuper: boolean;
}

export interface DailyChallengeEvaluation {
  completed: boolean;
  reason: 'cleared' | 'lost' | 'missed_super_finish';
}

export interface DailyChallengeData {
  version: 1;
  completedDates: string[];
  currentStreak: number;
  bestStreak: number;
  totalCompletions: number;
  lastCompletedDate: string | null;
}

export interface DailyCompletionResult {
  newlyCompleted: boolean;
  currentStreak: number;
  bestStreak: number;
  totalCompletions: number;
}

export type DailyStorage = Pick<Storage, 'getItem' | 'setItem'>;

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_UTC_DAY = 86_400_000;

/** Formats a Date as local YYYY-MM-DD. */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Validates a YYYY-MM-DD calendar date string. */
export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function dateKeyToUtcMs(dateKey: string): number {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Returns true if `next` is exactly one calendar day after `prev` (DST-safe UTC math). */
export function isConsecutiveDateKey(prev: string, next: string): boolean {
  if (!isValidDateKey(prev) || !isValidDateKey(next)) return false;
  return dateKeyToUtcMs(next) - dateKeyToUtcMs(prev) === MS_PER_UTC_DAY;
}

/** FNV-1a 32-bit hash for deterministic daily seeding. */
export function hashDateKey(dateKey: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generates the deterministic Daily Challenge for a given local date key (YYYY-MM-DD). */
export function generateDailyChallenge(dateKey: string): DailyChallengeSpec {
  const safeDateKey = isValidDateKey(dateKey) ? dateKey : getLocalDateKey();
  const rng = mulberry32(hashDateKey(`nb-daily-v1:${safeDateKey}`));

  const fighterIndex = Math.floor(rng() * ROSTER_ORDER.length);
  const fighterId = ROSTER_ORDER[fighterIndex];

  const opponents = ROSTER_ORDER.filter((id) => id !== fighterId);
  const opponentId = opponents[Math.floor(rng() * opponents.length)];

  const modifierId = DAILY_MODIFIER_ORDER[Math.floor(rng() * DAILY_MODIFIER_ORDER.length)];
  const mod = DAILY_MODIFIERS[modifierId];

  return {
    dateKey: safeDateKey,
    fighterId,
    opponentId,
    stageId: getArcadeStageForOpponent(opponentId),
    difficulty: 'normal',
    roundsToWin: mod.roundsToWin,
    roundConfig: { ...mod.roundConfig },
    modifierId: mod.id,
    modifierTitle: mod.title,
    modifierShort: mod.shortLabel,
    modifierDesc: mod.description,
    requiresSuperFinish: mod.requiresSuperFinish,
  };
}

/** Evaluates whether a finished Daily Challenge match satisfied its win conditions. */
export function evaluateDailyChallengeResult(
  spec: DailyChallengeSpec,
  outcome: DailyChallengeOutcomeInput,
): DailyChallengeEvaluation {
  if (outcome.matchWinner !== 0) {
    return { completed: false, reason: 'lost' };
  }
  if (spec.requiresSuperFinish && !outcome.finalRoundWonBySuper) {
    return { completed: false, reason: 'missed_super_finish' };
  }
  return { completed: true, reason: 'cleared' };
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function recomputeDailyData(dates: readonly string[], priorBestStreak = 0): DailyChallengeData {
  const unique = Array.from(new Set(dates.filter(isValidDateKey))).sort();
  if (unique.length === 0) {
    return {
      version: 1,
      completedDates: [],
      currentStreak: 0,
      bestStreak: toCount(priorBestStreak),
      totalCompletions: 0,
      lastCompletedDate: null,
    };
  }

  let best = toCount(priorBestStreak);
  let run = 1;
  for (let i = 1; i < unique.length; i++) {
    if (isConsecutiveDateKey(unique[i - 1], unique[i])) {
      run += 1;
    } else {
      if (run > best) best = run;
      run = 1;
    }
  }
  if (run > best) best = run;

  return {
    version: 1,
    completedDates: unique,
    currentStreak: run,
    bestStreak: best,
    totalCompletions: unique.length,
    lastCompletedDate: unique[unique.length - 1],
  };
}

/** Returns the active streak as of `todayKey` (keeps yesterday's streak alive until midnight). */
export function getEffectiveDailyStreak(data: DailyChallengeData, todayKey: string): number {
  if (!data.lastCompletedDate || data.currentStreak <= 0) return 0;
  if (
    data.lastCompletedDate === todayKey ||
    isConsecutiveDateKey(data.lastCompletedDate, todayKey)
  ) {
    return data.currentStreak;
  }
  return 0;
}

function parseDailyData(raw: string | null): DailyChallengeData {
  if (!raw) return recomputeDailyData([]);
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return recomputeDailyData([]);
  }
  if (typeof saved !== 'object' || saved === null) return recomputeDailyData([]);
  const record = saved as {
    completedDates?: unknown;
    bestStreak?: unknown;
  };
  const dates = Array.isArray(record.completedDates) ? record.completedDates : [];
  return recomputeDailyData(dates, toCount(record.bestStreak));
}

function defaultStorage(): DailyStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Persists Daily Challenge completions and streaks with cross-tab merge safety. */
export class DailyChallengeStore {
  private readonly storage: DailyStorage | null;
  private data: DailyChallengeData;

  constructor(storage?: DailyStorage | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.data = this.load();
  }

  getData(): DailyChallengeData {
    return structuredClone(this.data);
  }

  isCompleted(dateKey: string): boolean {
    return this.data.completedDates.includes(dateKey);
  }

  getEffectiveStreak(todayKey: string = getLocalDateKey()): number {
    return getEffectiveDailyStreak(this.data, todayKey);
  }

  getBestStreak(): number {
    return this.data.bestStreak;
  }

  getTotalCompletions(): number {
    return this.data.totalCompletions;
  }

  recordCompletion(dateKey: string): DailyCompletionResult {
    this.mergeSaved();
    if (!isValidDateKey(dateKey)) {
      return {
        newlyCompleted: false,
        currentStreak: this.data.currentStreak,
        bestStreak: this.data.bestStreak,
        totalCompletions: this.data.totalCompletions,
      };
    }

    if (this.data.completedDates.includes(dateKey)) {
      return {
        newlyCompleted: false,
        currentStreak: this.data.currentStreak,
        bestStreak: this.data.bestStreak,
        totalCompletions: this.data.totalCompletions,
      };
    }

    this.data = recomputeDailyData(
      [...this.data.completedDates, dateKey],
      this.data.bestStreak,
    );
    this.save();
    return {
      newlyCompleted: true,
      currentStreak: this.data.currentStreak,
      bestStreak: this.data.bestStreak,
      totalCompletions: this.data.totalCompletions,
    };
  }

  private load(): DailyChallengeData {
    try {
      return parseDailyData(this.storage?.getItem(DAILY_STORAGE_KEY) ?? null);
    } catch {
      return recomputeDailyData([]);
    }
  }

  private mergeSaved(): void {
    const saved = this.load();
    this.data = recomputeDailyData(
      [...this.data.completedDates, ...saved.completedDates],
      Math.max(this.data.bestStreak, saved.bestStreak),
    );
  }

  private save(): void {
    try {
      this.storage?.setItem(DAILY_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked: keep state in memory.
    }
  }
}
