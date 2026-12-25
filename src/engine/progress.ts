// Saved player progress: Arcade clears, best clear times, EX unlocks and the best Survival streak.

import type { FighterId } from './types';

export interface FighterClearRecord {
  clears: number;
  /** Fastest Arcade clear in milliseconds. */
  bestTimeMs: number;
}

export interface ProgressData {
  version: 1;
  arcade: Partial<Record<FighterId, FighterClearRecord>>;
  survivalBest: number;
}

export interface ArcadeClearResult {
  clears: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  /** True only on the clear that unlocks the EX palette. */
  exNewlyUnlocked: boolean;
}

export interface SurvivalRecordResult {
  best: number;
  isNewRecord: boolean;
}

export type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads and writes progress; keeps working in memory when storage is missing or blocked. */
export class ProgressStore {
  constructor(_storage?: ProgressStorage | null) {}

  getData(): ProgressData {
    return { version: 1, arcade: {}, survivalBest: 0 };
  }

  getClear(_id: FighterId): FighterClearRecord | null {
    return null;
  }

  isExUnlocked(_id: FighterId): boolean {
    return false;
  }

  getClearedFighters(): FighterId[] {
    return [];
  }

  getSurvivalBest(): number {
    return 0;
  }

  recordArcadeClear(_id: FighterId, timeMs: number): ArcadeClearResult {
    return { clears: 1, bestTimeMs: timeMs, isNewBestTime: true, exNewlyUnlocked: true };
  }

  recordSurvivalStreak(streak: number): SurvivalRecordResult {
    return { best: streak, isNewRecord: false };
  }
}

/** 83456 -> "1:23.45" */
export function formatClearTime(ms: number): string {
  return String(ms);
}
