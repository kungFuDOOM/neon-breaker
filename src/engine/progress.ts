// Saved player progress: Arcade clears, mastery milestones, best clear times, Survival streak, and endings seen.

import { ROSTER_ORDER } from './fighters';
import {
  PALETTE_ORDER,
  type PaletteId,
  type PaletteShortLabel,
  type PaletteVisualTier,
} from './palettes';
import type { FighterId } from './types';

export const PROGRESS_STORAGE_KEY = 'nb.progress.v1';

export type MasteryBadgeText = '' | '★1' | '★3' | '★5' | '★10';

export interface MasteryMilestone {
  paletteId: PaletteId;
  requiredClears: PaletteVisualTier;
  shortLabel: PaletteShortLabel;
  title: string;
  badgeText: MasteryBadgeText;
}

export const MASTERY_MILESTONES: readonly MasteryMilestone[] = [
  {
    paletteId: 'default',
    requiredClears: 0,
    shortLabel: 'DEF',
    title: 'CHALLENGER',
    badgeText: '',
  },
  {
    paletteId: 'ex',
    requiredClears: 1,
    shortLabel: 'EX',
    title: 'EX VETERAN',
    badgeText: '★1',
  },
  {
    paletteId: 'overdrive',
    requiredClears: 3,
    shortLabel: 'T3',
    title: 'OVERDRIVE',
    badgeText: '★3',
  },
  {
    paletteId: 'apex',
    requiredClears: 5,
    shortLabel: 'T5',
    title: 'APEX MASTER',
    badgeText: '★5',
  },
  {
    paletteId: 'gold',
    requiredClears: 10,
    shortLabel: 'GOLD',
    title: '24K LEGEND',
    badgeText: '★10',
  },
];

const MILESTONE_BY_PALETTE: Record<PaletteId, MasteryMilestone> = {
  default: MASTERY_MILESTONES[0],
  ex: MASTERY_MILESTONES[1],
  overdrive: MASTERY_MILESTONES[2],
  apex: MASTERY_MILESTONES[3],
  gold: MASTERY_MILESTONES[4],
};

export interface FighterClearRecord {
  clears: number;
  /** Fastest Arcade clear in milliseconds. */
  bestTimeMs: number;
}

export interface ProgressData {
  version: 1;
  arcade: Partial<Record<FighterId, FighterClearRecord>>;
  survivalBest: number;
  /** Endings the player has watched or skipped through at least once. */
  watchedEndings: Partial<Record<FighterId, boolean>>;
}

export interface ArcadeClearResult {
  clears: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  /** True only on the clear that unlocks the EX palette. */
  exNewlyUnlocked: boolean;
  /** Palette tiers newly unlocked by this clear, ordered from lowest to highest tier. */
  newlyUnlockedTiers: PaletteId[];
  /** Highest mastery tier unlocked on this clear, or null if no new threshold was crossed. */
  highestNewlyUnlocked: PaletteId | null;
}

export interface SurvivalRecordResult {
  best: number;
  isNewRecord: boolean;
}

export type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

function emptyProgress(): ProgressData {
  return { version: 1, arcade: {}, survivalBest: 0, watchedEndings: {} };
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Returns all palette tiers unlocked at the given Arcade clear count. */
export function getUnlockedTiersForClears(clears: number): PaletteId[] {
  const count = toCount(clears);
  return PALETTE_ORDER.filter((palette) => count >= MILESTONE_BY_PALETTE[palette].requiredClears);
}

/** Returns whether a specific palette tier is unlocked at the given Arcade clear count. */
export function isTierUnlockedForClears(clears: number, palette: PaletteId): boolean {
  return toCount(clears) >= MILESTONE_BY_PALETTE[palette].requiredClears;
}

/** Returns the next unreached mastery milestone for the given clear count, or null if maxed. */
export function getNextMilestoneForClears(clears: number): MasteryMilestone | null {
  const count = toCount(clears);
  for (const milestone of MASTERY_MILESTONES) {
    if (count < milestone.requiredClears) return milestone;
  }
  return null;
}

/** Returns the highest reached mastery milestone for the given clear count. */
export function getMasteryRankForClears(clears: number): MasteryMilestone {
  const count = toCount(clears);
  let current = MASTERY_MILESTONES[0];
  for (const milestone of MASTERY_MILESTONES) {
    if (count >= milestone.requiredClears) current = milestone;
  }
  return current;
}

/** Returns palette tiers whose clear threshold was crossed moving from previousClears to currentClears. */
export function getNewlyUnlockedTiers(previousClears: number, currentClears: number): PaletteId[] {
  const prev = toCount(previousClears);
  const curr = toCount(currentClears);
  if (curr <= prev) return [];
  return MASTERY_MILESTONES.filter(
    (milestone) => milestone.requiredClears > prev && milestone.requiredClears <= curr,
  ).map((milestone) => milestone.paletteId);
}

/** Adds an ending to the watched list. Returns the same progress when it is already there. */
export function markEndingWatched(progress: ProgressData, id: FighterId): ProgressData {
  if (progress.watchedEndings[id]) return progress;
  return { ...progress, watchedEndings: { ...progress.watchedEndings, [id]: true } };
}

/** An ending can be replayed once it was watched. Clears from before endings were tracked count too. */
export function isEndingUnlocked(
  progress: Pick<ProgressData, 'arcade' | 'watchedEndings'>,
  id: FighterId,
): boolean {
  return progress.watchedEndings[id] === true || toCount(progress.arcade[id]?.clears) > 0;
}

export function getUnlockedEndingCount(
  progress: Pick<ProgressData, 'arcade' | 'watchedEndings'>,
): number {
  return ROSTER_ORDER.filter((id) => isEndingUnlocked(progress, id)).length;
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
  const { arcade, survivalBest, watchedEndings } = saved as {
    arcade?: unknown;
    survivalBest?: unknown;
    watchedEndings?: unknown;
  };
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
  if (typeof watchedEndings === 'object' && watchedEndings !== null) {
    for (const id of ROSTER_ORDER) {
      if ((watchedEndings as Record<string, unknown>)[id] === true) data.watchedEndings[id] = true;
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

  getClearCount(id: FighterId): number {
    return this.data.arcade[id]?.clears ?? 0;
  }

  getClearCounts(): Record<FighterId, number> {
    const counts = {} as Record<FighterId, number>;
    for (const id of ROSTER_ORDER) {
      counts[id] = this.getClearCount(id);
    }
    return counts;
  }

  isExUnlocked(id: FighterId): boolean {
    return this.isTierUnlocked(id, 'ex');
  }

  isTierUnlocked(id: FighterId, palette: PaletteId): boolean {
    return isTierUnlockedForClears(this.getClearCount(id), palette);
  }

  getUnlockedTiers(id: FighterId): PaletteId[] {
    return getUnlockedTiersForClears(this.getClearCount(id));
  }

  getNextMilestone(id: FighterId): MasteryMilestone | null {
    return getNextMilestoneForClears(this.getClearCount(id));
  }

  getMasteryRank(id: FighterId): MasteryMilestone {
    return getMasteryRankForClears(this.getClearCount(id));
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
    const prevClears = prev?.clears ?? 0;
    const time = toCount(timeMs);
    // A time of 0 means the old save had none.
    const isNewBestTime = !prev || prev.bestTimeMs === 0 || time < prev.bestTimeMs;
    const record: FighterClearRecord = {
      clears: prevClears + 1,
      bestTimeMs: isNewBestTime ? time : prev.bestTimeMs,
    };
    this.data.arcade[id] = record;
    this.save();
    const newlyUnlockedTiers = getNewlyUnlockedTiers(prevClears, record.clears);
    const highestNewlyUnlocked =
      newlyUnlockedTiers.length > 0 ? newlyUnlockedTiers[newlyUnlockedTiers.length - 1] : null;
    return {
      ...record,
      isNewBestTime,
      exNewlyUnlocked: newlyUnlockedTiers.includes('ex'),
      newlyUnlockedTiers,
      highestNewlyUnlocked,
    };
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

  markEndingWatched(id: FighterId): void {
    this.mergeSaved();
    const next = markEndingWatched(this.data, id);
    if (next === this.data) return;
    this.data = next;
    this.save();
  }

  isEndingUnlocked(id: FighterId): boolean {
    return isEndingUnlocked(this.data, id);
  }

  getUnlockedEndingCount(): number {
    return getUnlockedEndingCount(this.data);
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
      if (saved.watchedEndings[id]) this.data.watchedEndings[id] = true;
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
