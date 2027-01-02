// Per-fighter match records, lifetime combat stats, live match telemetry, and Records screen summary builder.

import {
  getEffectiveDailyStreak,
  type DailyChallengeData,
} from './dailyChallenge';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import {
  formatClearTime,
  getMasteryRankForClears,
  type MasteryBadgeText,
  type ProgressData,
} from './progress';
import type { FighterId, GameState, MatchPhase } from './types';

export const RECORDS_STORAGE_KEY = 'nb.records.v1';

export interface FighterMatchRecord {
  wins: number;
  losses: number;
  draws: number;
  survivalBest: number;
}

export interface CombatLifetimeStats {
  totalParries: number;
  perfectRounds: number;
  superFinishes: number;
  maxCombo: number;
}

export interface RecordsData {
  version: 1;
  fighters: Partial<Record<FighterId, FighterMatchRecord>>;
  combat: CombatLifetimeStats;
  clearedTrialIds: string[];
  tutorialCompleted: boolean;
  arcadeNoContinueClears: number;
}

export interface CombatStatsDelta {
  parries?: number;
  perfectRounds?: number;
  superFinishes?: number;
  maxCombo?: number;
}

export interface FighterSummaryRow {
  fighterId: FighterId;
  name: string;
  title: string;
  accentColor: string;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  winRateText: string;
  arcadeClears: number;
  bestArcadeTimeMs: number;
  bestArcadeTimeText: string;
  survivalBest: number;
  masteryBadge: MasteryBadgeText;
}

export interface RecordsOverview {
  totalWins: number;
  totalLosses: number;
  totalDraws: number;
  totalMatches: number;
  winRateText: string;
  mostUsedFighter: FighterId | null;
  mostUsedMatches: number;
  survivalBest: number;
  dailyStreak: number;
  dailyBestStreak: number;
  dailyTotal: number;
  arcadeTotalClears: number;
  fightersClearedCount: number;
  totalParries: number;
  perfectRounds: number;
  superFinishes: number;
  maxCombo: number;
}

export interface RecordsSummary {
  overview: RecordsOverview;
  fighters: FighterSummaryRow[];
}

export interface MatchTelemetryDelta {
  parriesDelta: number;
  perfectRoundAwarded: boolean;
  superKoAwarded: boolean;
  newComboPeak: number | null;
}

export type RecordsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

export function emptyFighterRecord(): FighterMatchRecord {
  return { wins: 0, losses: 0, draws: 0, survivalBest: 0 };
}

export function emptyRecords(): RecordsData {
  return {
    version: 1,
    fighters: {},
    combat: {
      totalParries: 0,
      perfectRounds: 0,
      superFinishes: 0,
      maxCombo: 0,
    },
    clearedTrialIds: [],
    tutorialCompleted: false,
    arcadeNoContinueClears: 0,
  };
}

/** Formats wins / (wins + losses) as an integer percentage, or "--" when no decided matches exist. */
export function formatWinRate(wins: number, losses: number): string {
  const w = toCount(wins);
  const l = toCount(losses);
  const decided = w + l;
  if (decided <= 0) return '--';
  return `${Math.round((w / decided) * 100)}%`;
}

/** Returns total matches played (wins + losses + draws) for a fighter record. */
export function getFighterMatchTotal(record?: FighterMatchRecord): number {
  if (!record) return 0;
  return toCount(record.wins) + toCount(record.losses) + toCount(record.draws);
}

/**
 * Picks the most-used fighter by total offline matches (wins + losses + draws),
 * tie-breaking by wins, Arcade clears, and ROSTER_ORDER. Returns null if 0 matches played.
 */
export function getMostUsedFighter(
  records: RecordsData,
  progress?: ProgressData,
): FighterId | null {
  let bestId: FighterId | null = null;
  let bestMatches = 0;
  let bestWins = -1;
  let bestClears = -1;

  for (const id of ROSTER_ORDER) {
    const rec = records.fighters[id];
    const matches = getFighterMatchTotal(rec);
    if (matches <= 0) continue;
    const wins = toCount(rec?.wins);
    const clears = toCount(progress?.arcade[id]?.clears);
    if (
      matches > bestMatches ||
      (matches === bestMatches && wins > bestWins) ||
      (matches === bestMatches && wins === bestWins && clears > bestClears)
    ) {
      bestId = id;
      bestMatches = matches;
      bestWins = wins;
      bestClears = clears;
    }
  }

  return bestId;
}

/** Merges Records, Progress, and Daily Challenge snapshots into a presentation-ready summary. */
export function buildRecordsSummary(
  records: RecordsData,
  progress: ProgressData,
  daily: DailyChallengeData,
  todayKey: string,
): RecordsSummary {
  let totalWins = 0;
  let totalLosses = 0;
  let totalDraws = 0;
  let arcadeTotalClears = 0;
  let fightersClearedCount = 0;
  let survivalBest = toCount(progress.survivalBest);

  const fighters: FighterSummaryRow[] = ROSTER_ORDER.map((id) => {
    const def = getFighterDef(id);
    const rec = records.fighters[id];
    const wins = toCount(rec?.wins);
    const losses = toCount(rec?.losses);
    const draws = toCount(rec?.draws);
    const matches = wins + losses + draws;
    const fighterSurvival = toCount(rec?.survivalBest);
    const clearRec = progress.arcade[id];
    const arcadeClears = toCount(clearRec?.clears);
    const bestArcadeTimeMs = toCount(clearRec?.bestTimeMs);

    totalWins += wins;
    totalLosses += losses;
    totalDraws += draws;
    arcadeTotalClears += arcadeClears;
    if (arcadeClears > 0) fightersClearedCount += 1;
    if (fighterSurvival > survivalBest) survivalBest = fighterSurvival;

    return {
      fighterId: id,
      name: def.name,
      title: def.title,
      accentColor: def.accentColor,
      wins,
      losses,
      draws,
      matches,
      winRateText: formatWinRate(wins, losses),
      arcadeClears,
      bestArcadeTimeMs,
      bestArcadeTimeText: arcadeClears > 0 && bestArcadeTimeMs > 0 ? formatClearTime(bestArcadeTimeMs) : '--',
      survivalBest: fighterSurvival,
      masteryBadge: getMasteryRankForClears(arcadeClears).badgeText,
    };
  });

  const mostUsedFighter = getMostUsedFighter(records, progress);
  const mostUsedMatches = mostUsedFighter
    ? getFighterMatchTotal(records.fighters[mostUsedFighter])
    : 0;

  return {
    overview: {
      totalWins,
      totalLosses,
      totalDraws,
      totalMatches: totalWins + totalLosses + totalDraws,
      winRateText: formatWinRate(totalWins, totalLosses),
      mostUsedFighter,
      mostUsedMatches,
      survivalBest,
      dailyStreak: getEffectiveDailyStreak(daily, todayKey),
      dailyBestStreak: toCount(daily.bestStreak),
      dailyTotal: toCount(daily.totalCompletions),
      arcadeTotalClears,
      fightersClearedCount,
      totalParries: toCount(records.combat.totalParries),
      perfectRounds: toCount(records.combat.perfectRounds),
      superFinishes: toCount(records.combat.superFinishes),
      maxCombo: toCount(records.combat.maxCombo),
    },
    fighters,
  };
}

function parseRecords(raw: string | null): RecordsData {
  const data = emptyRecords();
  if (!raw) return data;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return data;
  }
  if (typeof saved !== 'object' || saved === null) return data;
  const obj = saved as {
    fighters?: unknown;
    combat?: unknown;
    clearedTrialIds?: unknown;
    tutorialCompleted?: unknown;
    arcadeNoContinueClears?: unknown;
  };

  if (typeof obj.fighters === 'object' && obj.fighters !== null) {
    for (const id of ROSTER_ORDER) {
      const entry = (obj.fighters as Record<string, unknown>)[id];
      if (typeof entry !== 'object' || entry === null) continue;
      const rec = entry as Record<string, unknown>;
      const wins = toCount(rec.wins);
      const losses = toCount(rec.losses);
      const draws = toCount(rec.draws);
      const survivalBest = toCount(rec.survivalBest);
      if (wins > 0 || losses > 0 || draws > 0 || survivalBest > 0) {
        data.fighters[id] = { wins, losses, draws, survivalBest };
      }
    }
  }

  if (typeof obj.combat === 'object' && obj.combat !== null) {
    const c = obj.combat as Record<string, unknown>;
    data.combat = {
      totalParries: toCount(c.totalParries),
      perfectRounds: toCount(c.perfectRounds),
      superFinishes: toCount(c.superFinishes),
      maxCombo: toCount(c.maxCombo),
    };
  }

  if (Array.isArray(obj.clearedTrialIds)) {
    const ids = obj.clearedTrialIds.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );
    data.clearedTrialIds = Array.from(new Set(ids)).sort();
  }

  data.tutorialCompleted = obj.tutorialCompleted === true;
  data.arcadeNoContinueClears = toCount(obj.arcadeNoContinueClears);

  return data;
}

function defaultStorage(): RecordsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Reads and writes per-fighter and lifetime combat records with cross-tab merge safety. */
export class RecordsStore {
  private readonly storage: RecordsStorage | null;
  private data: RecordsData;

  constructor(storage?: RecordsStorage | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.data = this.load();
  }

  getData(): RecordsData {
    return structuredClone(this.data);
  }

  getFighterRecord(id: FighterId): FighterMatchRecord {
    const rec = this.data.fighters[id];
    return rec ? { ...rec } : emptyFighterRecord();
  }

  recordMatchOutcome(
    fighterId: FighterId,
    outcome: 'win' | 'loss' | 'draw',
  ): FighterMatchRecord {
    this.mergeSaved();
    const rec = this.data.fighters[fighterId] ?? emptyFighterRecord();
    if (outcome === 'win') rec.wins += 1;
    else if (outcome === 'loss') rec.losses += 1;
    else rec.draws += 1;
    this.data.fighters[fighterId] = rec;
    this.save();
    return { ...rec };
  }

  recordSurvivalBest(fighterId: FighterId, streak: number): number {
    this.mergeSaved();
    const count = toCount(streak);
    const rec = this.data.fighters[fighterId] ?? emptyFighterRecord();
    if (count > rec.survivalBest) {
      rec.survivalBest = count;
      this.data.fighters[fighterId] = rec;
      this.save();
    }
    return rec.survivalBest;
  }

  recordCombatStats(delta: CombatStatsDelta): CombatLifetimeStats {
    this.mergeSaved();
    let changed = false;
    const parries = toCount(delta.parries);
    const perfectRounds = toCount(delta.perfectRounds);
    const superFinishes = toCount(delta.superFinishes);
    const maxCombo = toCount(delta.maxCombo);

    if (parries > 0) {
      this.data.combat.totalParries += parries;
      changed = true;
    }
    if (perfectRounds > 0) {
      this.data.combat.perfectRounds += perfectRounds;
      changed = true;
    }
    if (superFinishes > 0) {
      this.data.combat.superFinishes += superFinishes;
      changed = true;
    }
    if (maxCombo > this.data.combat.maxCombo) {
      this.data.combat.maxCombo = maxCombo;
      changed = true;
    }
    if (changed) this.save();
    return { ...this.data.combat };
  }

  recordClearedTrial(trialId: string): boolean {
    if (!trialId || typeof trialId !== 'string') return false;
    this.mergeSaved();
    if (this.data.clearedTrialIds.includes(trialId)) return false;
    this.data.clearedTrialIds = [...this.data.clearedTrialIds, trialId].sort();
    this.save();
    return true;
  }

  recordTutorialCompleted(): boolean {
    this.mergeSaved();
    if (this.data.tutorialCompleted) return false;
    this.data.tutorialCompleted = true;
    this.save();
    return true;
  }

  recordArcadeNoContinueClear(): number {
    this.mergeSaved();
    this.data.arcadeNoContinueClears += 1;
    this.save();
    return this.data.arcadeNoContinueClears;
  }

  private load(): RecordsData {
    try {
      return parseRecords(this.storage?.getItem(RECORDS_STORAGE_KEY) ?? null);
    } catch {
      return emptyRecords();
    }
  }

  /** Merges data written by another tab so concurrent updates do not overwrite each other. */
  private mergeSaved(): void {
    const saved = this.load();
    for (const id of ROSTER_ORDER) {
      const theirs = saved.fighters[id];
      const ours = this.data.fighters[id];
      if (!theirs) continue;
      if (!ours) {
        this.data.fighters[id] = { ...theirs };
      } else {
        ours.wins = Math.max(ours.wins, theirs.wins);
        ours.losses = Math.max(ours.losses, theirs.losses);
        ours.draws = Math.max(ours.draws, theirs.draws);
        ours.survivalBest = Math.max(ours.survivalBest, theirs.survivalBest);
      }
    }
    this.data.combat.totalParries = Math.max(
      this.data.combat.totalParries,
      saved.combat.totalParries,
    );
    this.data.combat.perfectRounds = Math.max(
      this.data.combat.perfectRounds,
      saved.combat.perfectRounds,
    );
    this.data.combat.superFinishes = Math.max(
      this.data.combat.superFinishes,
      saved.combat.superFinishes,
    );
    this.data.combat.maxCombo = Math.max(this.data.combat.maxCombo, saved.combat.maxCombo);
    this.data.clearedTrialIds = Array.from(
      new Set([...this.data.clearedTrialIds, ...saved.clearedTrialIds]),
    ).sort();
    this.data.tutorialCompleted = this.data.tutorialCompleted || saved.tutorialCompleted;
    this.data.arcadeNoContinueClears = Math.max(
      this.data.arcadeNoContinueClears,
      saved.arcadeNoContinueClears,
    );
  }

  private save(): void {
    try {
      this.storage?.setItem(RECORDS_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked: keep records in memory for the current session.
    }
  }
}

/**
 * Observes GameState step-by-step during an offline fight to extract P1 parries,
 * Perfect rounds, Super Move KO finishes, and peak combo count without modifying combat logic.
 */
export class MatchTelemetryTracker {
  private seenParryEventIds = new Set<number>();
  private evaluatedRound = -1;
  private peakCombo = 0;
  private lastRoundWonBySuper = false;

  reset(): void {
    this.seenParryEventIds.clear();
    this.evaluatedRound = -1;
    this.peakCombo = 0;
    this.lastRoundWonBySuper = false;
  }

  didLastRoundWinBySuper(): boolean {
    return this.lastRoundWonBySuper;
  }

  getPeakCombo(): number {
    return this.peakCombo;
  }

  observeStep(prevPhase: MatchPhase, state: GameState): MatchTelemetryDelta {
    let parriesDelta = 0;
    let perfectRoundAwarded = false;
    let superKoAwarded = false;
    let newComboPeak: number | null = null;

    if (state.phase === 'roundIntro' && prevPhase !== 'roundIntro') {
      this.seenParryEventIds.clear();
      this.evaluatedRound = -1;
    }

    for (const ev of state.vfxEvents) {
      if (ev.type === 'parrySpark' && ev.owner === 0 && !this.seenParryEventIds.has(ev.id)) {
        this.seenParryEventIds.add(ev.id);
        parriesDelta += 1;
      }
    }

    const combo = state.fighters[0].comboCount;
    if (combo > this.peakCombo) {
      this.peakCombo = combo;
      newComboPeak = combo;
    }

    const exitedFighting =
      prevPhase === 'fighting' &&
      (state.phase === 'koSlowMo' || state.phase === 'roundEnd' || state.phase === 'matchEnd');

    if (exitedFighting && this.evaluatedRound !== state.roundNumber) {
      this.evaluatedRound = state.roundNumber;
      if (state.roundWinner === 0) {
        if (state.perfectRound) {
          perfectRoundAwarded = true;
        }
        if (state.phase === 'koSlowMo') {
          const p1 = state.fighters[0];
          const wonBySuper = p1.currentMove === 'super' || p1.lastContactMoveId === 'super';
          superKoAwarded = wonBySuper;
          this.lastRoundWonBySuper = wonBySuper;
        } else {
          this.lastRoundWonBySuper = false;
        }
      } else {
        this.lastRoundWonBySuper = false;
      }
    }

    return {
      parriesDelta,
      perfectRoundAwarded,
      superKoAwarded,
      newComboPeak,
    };
  }
}
