// Saved player progress: Arcade clears, best clear times, EX unlocks and the best Survival streak.

import { ROSTER_ORDER } from './fighters';
import type { FighterId } from './types';

export const PROGRESS_STORAGE_KEY = 'nb.progress.v1';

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

function emptyProgress(): ProgressData {
  return { version: 1, arcade: {}, survivalBest: 0 };
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Keeps every usable part of a save and drops the rest, so a damaged entry never costs the others. */
function parseProgress(raw: string | null): ProgressData {
  const data = emptyProgress();
  if (!raw) return data;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return data;
  }
  if (typeof saved !== 'object' || saved === null) return data;
  const { arcade, survivalBest } = saved as { arcade?: unknown; survivalBest?: unknown };
  data.survivalBest = toCount(survivalBest);
  if (typeof arcade === 'object' && arcade !== null) {
    for (const id of ROSTER_ORDER) {
      const entry = (arcade as Record<string, unknown>)[id];
      if (typeof entry !== 'object' || entry === null) continue;
      const { clears, bestTimeMs } = entry as Record<string, unknown>;
      if (toCount(clears) > 0) {
        data.arcade[id] = { clears: toCount(clears), bestTimeMs: toCount(bestTimeMs) };
      }
    }
  }
  return data;
}

function defaultStorage(): ProgressStorage | null {
  try {
    // Reading the property itself throws when site data is blocked.
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Reads and writes progress; keeps working in memory when storage is missing or blocked. */
export class ProgressStore {
  private readonly storage: ProgressStorage | null;
  private data: ProgressData;

  /** Uses the browser's localStorage unless a storage is given; null keeps progress in memory only. */
  constructor(storage?: ProgressStorage | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.data = this.load();
  }

  getData(): ProgressData {
    return structuredClone(this.data);
  }

  getClear(id: FighterId): FighterClearRecord | null {
    const record = this.data.arcade[id];
    return record ? { ...record } : null;
  }

  isExUnlocked(id: FighterId): boolean {
    return this.data.arcade[id] !== undefined;
  }

  getClearedFighters(): FighterId[] {
    return ROSTER_ORDER.filter((id) => this.isExUnlocked(id));
  }

  getSurvivalBest(): number {
    return this.data.survivalBest;
  }

  recordArcadeClear(id: FighterId, timeMs: number): ArcadeClearResult {
    this.mergeSaved();
    const prev = this.data.arcade[id];
    const time = toCount(timeMs);
    // A time of 0 means the old save had none.
    const isNewBestTime = !prev || prev.bestTimeMs === 0 || time < prev.bestTimeMs;
    const record: FighterClearRecord = {
      clears: (prev?.clears ?? 0) + 1,
      bestTimeMs: isNewBestTime ? time : prev.bestTimeMs,
    };
    this.data.arcade[id] = record;
    this.save();
    return { ...record, isNewBestTime, exNewlyUnlocked: !prev };
  }

  recordSurvivalStreak(streak: number): SurvivalRecordResult {
    this.mergeSaved();
    const wins = toCount(streak);
    const isNewRecord = wins > this.data.survivalBest;
    if (isNewRecord) {
      this.data.survivalBest = wins;
      this.save();
    }
    return { best: this.data.survivalBest, isNewRecord };
  }

  private load(): ProgressData {
    try {
      return parseProgress(this.storage?.getItem(PROGRESS_STORAGE_KEY) ?? null);
    } catch {
      return emptyProgress();
    }
  }

  /** Picks up progress another tab saved since the last read, so this save does not erase it. */
  private mergeSaved(): void {
    const saved = this.load();
    this.data.survivalBest = Math.max(this.data.survivalBest, saved.survivalBest);
    for (const id of ROSTER_ORDER) {
      const theirs = saved.arcade[id];
      const ours = this.data.arcade[id];
      if (theirs && (!ours || theirs.clears > ours.clears)) this.data.arcade[id] = theirs;
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked: progress stays available until the page closes.
    }
  }
}

/** 83456 -> "1:23.45" */
export function formatClearTime(ms: number): string {
  const hundredths = Math.floor(toCount(ms) / 10);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = Math.floor(hundredths / 100) % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
}
