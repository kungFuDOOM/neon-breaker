// Persistent offline Arcade and Survival run saves: validation, storage, and lifecycle transitions.

import type { AiDifficulty } from './ai';
import { buildArcadeLadder, getFighterDef, ROSTER_ORDER } from './fighters';
import { PALETTE_ORDER, type PaletteId } from './palettes';
import type { ArcadeClearResult, ProgressStore } from './progress';
import { getArcadeStageForOpponent, STAGE_ORDER } from './stages';
import { advanceSurvivalRun, type SurvivalRun } from './survival';
import { FPS, type FighterId, type StageId } from './types';

export const RUN_SAVE_VERSION = 1 as const;
export const ARCADE_RUN_STORAGE_KEY = 'nb.arcadeRun.v1';
export const SURVIVAL_RUN_STORAGE_KEY = 'nb.survivalRun.v1';

const VALID_FIGHTERS: ReadonlySet<string> = new Set<string>(ROSTER_ORDER);
const VALID_PALETTES: ReadonlySet<string> = new Set<string>(PALETTE_ORDER);
const VALID_STAGES: ReadonlySet<string> = new Set<string>(STAGE_ORDER);
const VALID_DIFFICULTIES: ReadonlySet<string> = new Set<string>(['easy', 'normal', 'hard']);

export type RunSaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SavedArcadeClearSummary {
  timeMs: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  clears: number;
  highestNewlyUnlocked: PaletteId | null;
  exNewlyUnlocked: boolean;
  winQuote: string;
}

export interface SavedArcadeRun {
  version: typeof RUN_SAVE_VERSION;
  runId: string;
  fighterId: FighterId;
  palette: PaletteId;
  difficulty: AiDifficulty;
  /** 0-based index into ladder and stages (0 .. ladder.length - 1). */
  ladderIndex: number;
  /** Full opponent sequence (9 fights, or 10 when playing as kurogane). */
  ladder: FighterId[];
  /** Stage sequence aligned 1:1 with ladder. */
  stages: StageId[];
  /** Accumulated active fighting frames (60 FPS) for best-time tracking. */
  fightFrames: number;
  /** Cumulative rounds won across completed fights in this run. */
  roundsWon: number;
  /** Cumulative rounds lost across completed fights in this run. */
  roundsLost: number;
  /** Number of Arcade continues used after losses. */
  continuesUsed: number;
  /** True if saved while on the post-loss screen before choosing Continue. */
  awaitingContinue: boolean;
  /** True after final clear is recorded while the ending cutscene has not finished or been skipped. */
  pendingEnding?: boolean;
  /** Snapshot of the recorded clear result so resuming a pending ending never re-records a clear. */
  clearSummary?: SavedArcadeClearSummary;
  /** Snapshot of ProgressStore.getClearCount(fighterId) when the run began. */
  clearCountAtStart: number;
  /** Timestamp (ms) when written. */
  savedAt: number;
}

export interface SavedSurvivalRun {
  version: typeof RUN_SAVE_VERSION;
  runId: string;
  fighterId: FighterId;
  palette: PaletteId;
  seed: number;
  streak: number;
  order: FighterId[];
  index: number;
  cycle: number;
  health: number;
  lastHeal: number;
  isNewRecord: boolean;
  savedAt: number;
}

export type ArcadeFightOutcome = 'advance' | 'cleared' | 'loss';

export interface ArcadeRunSession {
  runId: string;
  active: boolean;
  awaitingContinue: boolean;
  clearRecorded: boolean;
  pendingEnding: boolean;
  clearCountAtStart: number;
}

export interface SurvivalRunSession {
  runId: string;
  active: boolean;
}

export interface ArcadeResumeFightPlan {
  kind: 'fight';
  run: SavedArcadeRun;
  effectivePalette: PaletteId;
  /** 1-based Arcade stage number (ladderIndex + 1). */
  stageNumber: number;
  session: ArcadeRunSession;
}

export interface ArcadeResumeEndingPlan {
  kind: 'ending';
  run: SavedArcadeRun;
  effectivePalette: PaletteId;
  /** 1-based final Arcade stage number. */
  stageNumber: number;
  clearSummary: SavedArcadeClearSummary;
  session: ArcadeRunSession;
}

export type ArcadeResumePlan = ArcadeResumeFightPlan | ArcadeResumeEndingPlan;

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Number.isSafeInteger(value);
}

function isValidFighterId(value: unknown): value is FighterId {
  return typeof value === 'string' && VALID_FIGHTERS.has(value);
}

function isValidPaletteId(value: unknown): value is PaletteId {
  return typeof value === 'string' && VALID_PALETTES.has(value);
}

function isValidStageId(value: unknown): value is StageId {
  return typeof value === 'string' && VALID_STAGES.has(value);
}

function isValidDifficulty(value: unknown): value is AiDifficulty {
  return typeof value === 'string' && VALID_DIFFICULTIES.has(value);
}

function parseClearSummary(value: unknown): SavedArcadeClearSummary | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.timeMs) ||
    !isNonNegativeInt(obj.bestTimeMs) ||
    typeof obj.isNewBestTime !== 'boolean' ||
    !isNonNegativeInt(obj.clears) ||
    obj.clears < 1 ||
    typeof obj.exNewlyUnlocked !== 'boolean' ||
    typeof obj.winQuote !== 'string'
  ) {
    return null;
  }
  const highest = obj.highestNewlyUnlocked;
  if (highest !== null && !isValidPaletteId(highest)) return null;
  return {
    timeMs: obj.timeMs,
    bestTimeMs: obj.bestTimeMs,
    isNewBestTime: obj.isNewBestTime,
    clears: obj.clears,
    highestNewlyUnlocked: highest,
    exNewlyUnlocked: obj.exNewlyUnlocked,
    winQuote: obj.winQuote,
  };
}

export function generateRunId(prefix: 'arc' | 'sur', now = Date.now()): string {
  const rand = Math.floor(Math.random() * 0x100000000).toString(36);
  return `${prefix}-${now.toString(36)}-${rand}`;
}

export function buildArcadeStageSequence(ladder: readonly FighterId[]): StageId[] {
  return ladder.map((opponentId) => getArcadeStageForOpponent(opponentId));
}

export function resolveSavedPalette(
  fighterId: FighterId,
  savedPalette: PaletteId,
  isUnlocked: (fighterId: FighterId, palette: PaletteId) => boolean,
): PaletteId {
  if (!isValidPaletteId(savedPalette)) return 'default';
  return isUnlocked(fighterId, savedPalette) ? savedPalette : 'default';
}

export function parseSavedArcadeRun(raw: string | null): SavedArcadeRun | null {
  if (!raw || typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  if (obj.version !== RUN_SAVE_VERSION) return null;
  if (typeof obj.runId !== 'string' || obj.runId.trim().length === 0) return null;
  if (!isValidFighterId(obj.fighterId)) return null;
  if (!isValidPaletteId(obj.palette)) return null;
  if (!isValidDifficulty(obj.difficulty)) return null;

  const expectedLength = buildArcadeLadder(obj.fighterId).length;
  if (!Array.isArray(obj.ladder) || obj.ladder.length !== expectedLength) return null;
  const ladder: FighterId[] = [];
  for (const item of obj.ladder) {
    if (!isValidFighterId(item)) return null;
    ladder.push(item);
  }

  if (!Array.isArray(obj.stages) || obj.stages.length !== ladder.length) return null;
  const stages: StageId[] = [];
  for (const item of obj.stages) {
    if (!isValidStageId(item)) return null;
    stages.push(item);
  }

  if (!isNonNegativeInt(obj.ladderIndex) || obj.ladderIndex >= ladder.length) return null;
  if (!isNonNegativeInt(obj.fightFrames)) return null;
  if (!isNonNegativeInt(obj.roundsWon)) return null;
  if (!isNonNegativeInt(obj.roundsLost)) return null;
  if (!isNonNegativeInt(obj.continuesUsed)) return null;
  if (typeof obj.awaitingContinue !== 'boolean') return null;
  if (!isNonNegativeInt(obj.clearCountAtStart)) return null;
  if (!isNonNegativeInt(obj.savedAt)) return null;

  const pendingEnding = obj.pendingEnding === undefined ? false : obj.pendingEnding;
  if (typeof pendingEnding !== 'boolean') return null;

  let clearSummary: SavedArcadeClearSummary | undefined;
  if (pendingEnding) {
    const parsedSummary = parseClearSummary(obj.clearSummary);
    if (!parsedSummary) return null;
    clearSummary = parsedSummary;
  } else if (obj.clearSummary !== undefined) {
    const parsedSummary = parseClearSummary(obj.clearSummary);
    if (!parsedSummary) return null;
    clearSummary = parsedSummary;
  }

  return {
    version: RUN_SAVE_VERSION,
    runId: obj.runId,
    fighterId: obj.fighterId,
    palette: obj.palette,
    difficulty: obj.difficulty,
    ladderIndex: obj.ladderIndex,
    ladder,
    stages,
    fightFrames: obj.fightFrames,
    roundsWon: obj.roundsWon,
    roundsLost: obj.roundsLost,
    continuesUsed: obj.continuesUsed,
    awaitingContinue: pendingEnding ? false : obj.awaitingContinue,
    ...(pendingEnding ? { pendingEnding: true, clearSummary } : {}),
    clearCountAtStart: obj.clearCountAtStart,
    savedAt: obj.savedAt,
  };
}

export function parseSavedSurvivalRun(raw: string | null): SavedSurvivalRun | null {
  if (!raw || typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  if (obj.version !== RUN_SAVE_VERSION) return null;
  if (typeof obj.runId !== 'string' || obj.runId.trim().length === 0) return null;
  if (!isValidFighterId(obj.fighterId)) return null;
  if (!isValidPaletteId(obj.palette)) return null;
  if (!isSafeInt(obj.seed)) return null;
  if (!isNonNegativeInt(obj.streak)) return null;
  if (!isNonNegativeInt(obj.cycle)) return null;
  if (typeof obj.isNewRecord !== 'boolean') return null;
  if (!isNonNegativeInt(obj.savedAt)) return null;

  const expectedLength = buildArcadeLadder(obj.fighterId).length;
  if (!Array.isArray(obj.order) || obj.order.length !== expectedLength) return null;
  const order: FighterId[] = [];
  for (const item of obj.order) {
    if (!isValidFighterId(item)) return null;
    order.push(item);
  }

  if (!isNonNegativeInt(obj.index) || obj.index >= order.length) return null;

  const maxHealth = getFighterDef(obj.fighterId).maxHealth;
  if (!isNonNegativeInt(obj.health) || obj.health < 1 || obj.health > maxHealth) return null;
  if (!isNonNegativeInt(obj.lastHeal) || obj.lastHeal > maxHealth) return null;

  return {
    version: RUN_SAVE_VERSION,
    runId: obj.runId,
    fighterId: obj.fighterId,
    palette: obj.palette,
    seed: obj.seed,
    streak: obj.streak,
    order,
    index: obj.index,
    cycle: obj.cycle,
    health: obj.health,
    lastHeal: obj.lastHeal,
    isNewRecord: obj.isNewRecord,
    savedAt: obj.savedAt,
  };
}

export function createArcadeRunSave(params: {
  runId?: string;
  fighterId: FighterId;
  palette: PaletteId;
  difficulty: AiDifficulty;
  ladder?: readonly FighterId[];
  stages?: readonly StageId[];
  ladderIndex?: number;
  fightFrames?: number;
  roundsWon?: number;
  roundsLost?: number;
  continuesUsed?: number;
  awaitingContinue?: boolean;
  pendingEnding?: boolean;
  clearSummary?: SavedArcadeClearSummary;
  clearCountAtStart: number;
  now?: number;
}): SavedArcadeRun {
  const now = Math.max(0, Math.floor(params.now ?? Date.now()));
  const ladder = params.ladder ? [...params.ladder] : buildArcadeLadder(params.fighterId);
  const stages = params.stages ? [...params.stages] : buildArcadeStageSequence(ladder);
  const ladderIndex = Math.max(0, Math.min(ladder.length - 1, Math.floor(params.ladderIndex ?? 0)));
  const pendingEnding = Boolean(params.pendingEnding && params.clearSummary);
  return {
    version: RUN_SAVE_VERSION,
    runId: params.runId ?? generateRunId('arc', now),
    fighterId: params.fighterId,
    palette: params.palette,
    difficulty: params.difficulty,
    ladderIndex,
    ladder,
    stages,
    fightFrames: Math.max(0, Math.floor(params.fightFrames ?? 0)),
    roundsWon: Math.max(0, Math.floor(params.roundsWon ?? 0)),
    roundsLost: Math.max(0, Math.floor(params.roundsLost ?? 0)),
    continuesUsed: Math.max(0, Math.floor(params.continuesUsed ?? 0)),
    awaitingContinue: pendingEnding ? false : Boolean(params.awaitingContinue),
    ...(pendingEnding ? { pendingEnding: true, clearSummary: { ...params.clearSummary! } } : {}),
    clearCountAtStart: Math.max(0, Math.floor(params.clearCountAtStart)),
    savedAt: now,
  };
}

export function applyArcadeFightResult(
  current: SavedArcadeRun,
  result: {
    matchWinner: 0 | 1 | 'draw' | null;
    roundWins: readonly [number, number];
    fightFrames: number;
    clearSummary?: SavedArcadeClearSummary;
    now?: number;
  },
): { outcome: ArcadeFightOutcome; nextRun: SavedArcadeRun } {
  const now = Math.max(0, Math.floor(result.now ?? Date.now()));
  const roundsWon = current.roundsWon + Math.max(0, Math.floor(result.roundWins[0]));
  const roundsLost = current.roundsLost + Math.max(0, Math.floor(result.roundWins[1]));
  const fightFrames = Math.max(current.fightFrames, Math.floor(result.fightFrames));

  if (result.matchWinner === 0) {
    const isFinalBoss = current.ladderIndex >= current.ladder.length - 1;
    if (isFinalBoss) {
      return {
        outcome: 'cleared',
        nextRun: {
          ...current,
          ladderIndex: current.ladder.length - 1,
          fightFrames,
          roundsWon,
          roundsLost,
          awaitingContinue: false,
          ...(result.clearSummary
            ? { pendingEnding: true, clearSummary: { ...result.clearSummary } }
            : {}),
          savedAt: now,
        },
      };
    }
    return {
      outcome: 'advance',
      nextRun: {
        ...current,
        ladderIndex: current.ladderIndex + 1,
        fightFrames,
        roundsWon,
        roundsLost,
        awaitingContinue: false,
        savedAt: now,
      },
    };
  }

  return {
    outcome: 'loss',
    nextRun: {
      ...current,
      fightFrames,
      roundsWon,
      roundsLost,
      awaitingContinue: true,
      savedAt: now,
    },
  };
}

export function prepareArcadeResume(
  saved: SavedArcadeRun,
  isTierUnlocked: (fighterId: FighterId, palette: PaletteId) => boolean,
  now = Date.now(),
): ArcadeResumePlan {
  const effectivePalette = resolveSavedPalette(saved.fighterId, saved.palette, isTierUnlocked);
  if (saved.pendingEnding && saved.clearSummary) {
    const run: SavedArcadeRun = {
      ...saved,
      palette: effectivePalette,
      awaitingContinue: false,
      pendingEnding: true,
      clearSummary: { ...saved.clearSummary },
      savedAt: Math.max(0, Math.floor(now)),
    };
    return {
      kind: 'ending',
      run,
      effectivePalette,
      stageNumber: run.ladder.length,
      clearSummary: { ...saved.clearSummary },
      session: {
        runId: run.runId,
        active: false,
        awaitingContinue: false,
        clearRecorded: true,
        pendingEnding: true,
        clearCountAtStart: run.clearCountAtStart,
      },
    };
  }

  const continuesUsed = saved.awaitingContinue ? saved.continuesUsed + 1 : saved.continuesUsed;
  const run: SavedArcadeRun = {
    ...saved,
    palette: effectivePalette,
    continuesUsed,
    awaitingContinue: false,
    savedAt: Math.max(0, Math.floor(now)),
  };
  return {
    kind: 'fight',
    run,
    effectivePalette,
    stageNumber: run.ladderIndex + 1,
    session: {
      runId: run.runId,
      active: true,
      awaitingContinue: false,
      clearRecorded: false,
      pendingEnding: false,
      clearCountAtStart: run.clearCountAtStart,
    },
  };
}

export function createSurvivalRunSave(
  run: SurvivalRun,
  palette: PaletteId,
  isNewRecord: boolean,
  options?: { runId?: string; now?: number },
): SavedSurvivalRun {
  const now = Math.max(0, Math.floor(options?.now ?? Date.now()));
  return {
    version: RUN_SAVE_VERSION,
    runId: options?.runId ?? generateRunId('sur', now),
    fighterId: run.playerId,
    palette,
    seed: run.seed,
    streak: Math.max(0, Math.floor(run.streak)),
    order: [...run.order],
    index: Math.max(0, Math.min(run.order.length - 1, Math.floor(run.index))),
    cycle: Math.max(0, Math.floor(run.cycle)),
    health: Math.max(1, Math.floor(run.health)),
    lastHeal: Math.max(0, Math.floor(run.lastHeal)),
    isNewRecord: Boolean(isNewRecord),
    savedAt: now,
  };
}

export function toSurvivalRun(saved: SavedSurvivalRun): SurvivalRun {
  return {
    playerId: saved.fighterId,
    seed: saved.seed,
    streak: saved.streak,
    order: [...saved.order],
    index: saved.index,
    cycle: saved.cycle,
    health: saved.health,
    lastHeal: saved.lastHeal,
  };
}

export function formatArcadeResumeSubtitle(run: SavedArcadeRun, compact = false): string {
  const name = getFighterDef(run.fighterId).name;
  if (run.pendingEnding) {
    return `${name} · Watch Ending`;
  }
  const base = `${name} · Resume at Fight ${run.ladderIndex + 1} of ${run.ladder.length}`;
  return compact ? base : `${base} (Round 1)`;
}

export function formatSurvivalResumeSubtitle(run: SavedSurvivalRun): string {
  const name = getFighterDef(run.fighterId).name;
  return `${name} · Resume at Fight ${run.streak + 1} (Streak ${run.streak})`;
}

function defaultStorage(): RunSaveStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export class RunSaveStore {
  private readonly storage: RunSaveStorage | null;

  constructor(storage?: RunSaveStorage | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
  }

  public loadArcadeRun(): SavedArcadeRun | null {
    if (!this.storage) return null;
    try {
      return parseSavedArcadeRun(this.storage.getItem(ARCADE_RUN_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  public saveArcadeRun(run: SavedArcadeRun): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(ARCADE_RUN_STORAGE_KEY, JSON.stringify(run));
    } catch {
      // Storage full or unavailable; keep gameplay uninterrupted.
    }
  }

  public clearArcadeRun(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(ARCADE_RUN_STORAGE_KEY);
    } catch {
      // Ignore restricted storage errors.
    }
  }

  public loadSurvivalRun(): SavedSurvivalRun | null {
    if (!this.storage) return null;
    try {
      return parseSavedSurvivalRun(this.storage.getItem(SURVIVAL_RUN_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  public saveSurvivalRun(run: SavedSurvivalRun): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(SURVIVAL_RUN_STORAGE_KEY, JSON.stringify(run));
    } catch {
      // Storage full or unavailable; keep gameplay uninterrupted.
    }
  }

  public clearSurvivalRun(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(SURVIVAL_RUN_STORAGE_KEY);
    } catch {
      // Ignore restricted storage errors.
    }
  }
}

export interface ArcadeRunSnapshotInput {
  fighterId: FighterId;
  palette: PaletteId;
  difficulty: AiDifficulty;
  arcadeStage: number;
  ladder: readonly FighterId[];
  stages: readonly StageId[];
  fightFrames: number;
  roundsWon: number;
  roundsLost: number;
  continuesUsed: number;
  canAdvanceStage?: boolean;
  inTravel?: boolean;
}

export interface ArcadeMatchEndCoordinatorResult {
  outcome: ArcadeFightOutcome;
  clearResult: (ArcadeClearResult & { timeMs: number }) | null;
  savedRun: SavedArcadeRun | null;
}

export interface SurvivalMatchEndCoordinatorResult {
  outcome: 'win' | 'over';
  nextRun: SurvivalRun;
  isNewRecord: boolean;
}

/**
 * Coordinates Arcade and Survival save-session transitions against RunSaveStore and ProgressStore.
 * Used directly by NeonBreakerApp in main.ts and exercised directly by integration tests.
 */
export class RunSaveCoordinator {
  private arcadeSession: ArcadeRunSession | null = null;
  private survivalSession: SurvivalRunSession | null = null;

  constructor(
    private readonly store: RunSaveStore,
    private readonly progress: ProgressStore,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  public getArcadeSession(): ArcadeRunSession | null {
    return this.arcadeSession ? { ...this.arcadeSession } : null;
  }

  public getSurvivalSession(): SurvivalRunSession | null {
    return this.survivalSession ? { ...this.survivalSession } : null;
  }

  public loadArcadeRun(): SavedArcadeRun | null {
    return this.store.loadArcadeRun();
  }

  public loadSurvivalRun(): SavedSurvivalRun | null {
    return this.store.loadSurvivalRun();
  }

  public startNewArcadeRun(params: {
    fighterId: FighterId;
    palette: PaletteId;
    difficulty: AiDifficulty;
    ladder: readonly FighterId[];
    stages: readonly StageId[];
  }): SavedArcadeRun {
    const clearCountAtStart = this.progress.getClearCount(params.fighterId);
    const saved = createArcadeRunSave({
      fighterId: params.fighterId,
      palette: params.palette,
      difficulty: params.difficulty,
      ladder: params.ladder,
      stages: params.stages,
      ladderIndex: 0,
      fightFrames: 0,
      roundsWon: 0,
      roundsLost: 0,
      continuesUsed: 0,
      awaitingContinue: false,
      clearCountAtStart,
      now: this.nowFn(),
    });
    this.arcadeSession = {
      runId: saved.runId,
      active: true,
      awaitingContinue: false,
      clearRecorded: false,
      pendingEnding: false,
      clearCountAtStart,
    };
    this.store.saveArcadeRun(saved);
    return saved;
  }

  public checkpointArcadeFight(input: ArcadeRunSnapshotInput): SavedArcadeRun | null {
    if (!this.arcadeSession || !this.arcadeSession.active || this.arcadeSession.clearRecorded) {
      return null;
    }
    this.arcadeSession.awaitingContinue = false;
    const saved = createArcadeRunSave({
      runId: this.arcadeSession.runId,
      fighterId: input.fighterId,
      palette: input.palette,
      difficulty: input.difficulty,
      ladder: input.ladder,
      stages: input.stages,
      ladderIndex: Math.max(0, input.arcadeStage - 1),
      fightFrames: input.fightFrames,
      roundsWon: input.roundsWon,
      roundsLost: input.roundsLost,
      continuesUsed: input.continuesUsed,
      awaitingContinue: false,
      clearCountAtStart: this.arcadeSession.clearCountAtStart,
      now: this.nowFn(),
    });
    this.store.saveArcadeRun(saved);
    return saved;
  }

  public persistActiveArcadeRun(input: ArcadeRunSnapshotInput): SavedArcadeRun | null {
    if (
      !this.arcadeSession ||
      !this.arcadeSession.active ||
      this.arcadeSession.clearRecorded ||
      this.arcadeSession.pendingEnding
    ) {
      return null;
    }
    const advanceNext = Boolean(input.canAdvanceStage || input.inTravel);
    const ladderIndex = advanceNext
      ? Math.min(input.ladder.length - 1, input.arcadeStage)
      : Math.max(0, input.arcadeStage - 1);
    const saved = createArcadeRunSave({
      runId: this.arcadeSession.runId,
      fighterId: input.fighterId,
      palette: input.palette,
      difficulty: input.difficulty,
      ladder: input.ladder,
      stages: input.stages,
      ladderIndex,
      fightFrames: input.fightFrames,
      roundsWon: input.roundsWon,
      roundsLost: input.roundsLost,
      continuesUsed: input.continuesUsed,
      awaitingContinue: this.arcadeSession.awaitingContinue,
      clearCountAtStart: this.arcadeSession.clearCountAtStart,
      now: this.nowFn(),
    });
    this.store.saveArcadeRun(saved);
    return saved;
  }

  public recordArcadeFightEnd(params: {
    fighterId: FighterId;
    palette: PaletteId;
    difficulty: AiDifficulty;
    arcadeStage: number;
    ladder: readonly FighterId[];
    stages: readonly StageId[];
    fightFrames: number;
    roundsWonBeforeFight: number;
    roundsLostBeforeFight: number;
    continuesUsed: number;
    matchWinner: 0 | 1 | 'draw' | null;
    roundWins: readonly [number, number];
    winQuoteText: string;
  }): ArcadeMatchEndCoordinatorResult {
    const now = this.nowFn();
    if (!this.arcadeSession) {
      this.arcadeSession = {
        runId: generateRunId('arc', now),
        active: true,
        awaitingContinue: false,
        clearRecorded: false,
        pendingEnding: false,
        clearCountAtStart: this.progress.getClearCount(params.fighterId),
      };
    }

    const baseSave = createArcadeRunSave({
      runId: this.arcadeSession.runId,
      fighterId: params.fighterId,
      palette: params.palette,
      difficulty: params.difficulty,
      ladder: params.ladder,
      stages: params.stages,
      ladderIndex: Math.max(0, params.arcadeStage - 1),
      fightFrames: params.fightFrames,
      roundsWon: params.roundsWonBeforeFight,
      roundsLost: params.roundsLostBeforeFight,
      continuesUsed: params.continuesUsed,
      awaitingContinue: false,
      clearCountAtStart: this.arcadeSession.clearCountAtStart,
      now,
    });

    const isFinalBossWin =
      params.matchWinner === 0 && params.arcadeStage >= params.ladder.length;

    if (isFinalBossWin) {
      if (this.arcadeSession.clearRecorded) {
        return { outcome: 'cleared', clearResult: null, savedRun: null };
      }
      const timeMs = Math.round((Math.max(0, params.fightFrames) * 1000) / FPS);
      const recorded = this.progress.recordArcadeClear(params.fighterId, timeMs);
      const clearResult = { ...recorded, timeMs };
      const clearSummary: SavedArcadeClearSummary = {
        timeMs,
        bestTimeMs: recorded.bestTimeMs,
        isNewBestTime: recorded.isNewBestTime,
        clears: recorded.clears,
        highestNewlyUnlocked: recorded.highestNewlyUnlocked,
        exNewlyUnlocked: recorded.exNewlyUnlocked,
        winQuote: params.winQuoteText,
      };
      const transition = applyArcadeFightResult(baseSave, {
        matchWinner: 0,
        roundWins: params.roundWins,
        fightFrames: params.fightFrames,
        clearSummary,
        now,
      });
      this.arcadeSession.clearRecorded = true;
      this.arcadeSession.active = false;
      this.arcadeSession.awaitingContinue = false;
      this.arcadeSession.pendingEnding = true;
      this.store.saveArcadeRun(transition.nextRun);
      return { outcome: 'cleared', clearResult, savedRun: transition.nextRun };
    }

    const transition = applyArcadeFightResult(baseSave, {
      matchWinner: params.matchWinner,
      roundWins: params.roundWins,
      fightFrames: params.fightFrames,
      now,
    });
    this.arcadeSession.awaitingContinue = transition.outcome === 'loss';
    this.store.saveArcadeRun(transition.nextRun);
    return {
      outcome: transition.outcome,
      clearResult: null,
      savedRun: transition.nextRun,
    };
  }

  /** Called when the Arcade ending finishes or is skipped: marks watched and permanently clears the save. */
  public finishArcadeEnding(fighterId: FighterId): void {
    this.progress.markEndingWatched(fighterId);
    this.arcadeSession = null;
    this.store.clearArcadeRun();
  }

  public continueArcadeAfterLoss(input: ArcadeRunSnapshotInput): SavedArcadeRun | null {
    if (!this.arcadeSession || !this.arcadeSession.active || this.arcadeSession.clearRecorded) {
      return null;
    }
    this.arcadeSession.awaitingContinue = false;
    return this.checkpointArcadeFight(input);
  }

  public declineArcadeContinue(): void {
    this.arcadeSession = null;
    this.store.clearArcadeRun();
  }

  public abandonArcadeRun(): void {
    this.arcadeSession = null;
    this.store.clearArcadeRun();
  }

  public saveAndQuitArcade(input: ArcadeRunSnapshotInput): void {
    if (this.arcadeSession?.active && !this.arcadeSession.clearRecorded && !this.arcadeSession.pendingEnding) {
      this.persistActiveArcadeRun(input);
    }
    this.arcadeSession = null;
  }

  public resumeArcadeRun(): ArcadeResumePlan | null {
    const saved = this.store.loadArcadeRun();
    if (!saved) return null;
    const plan = prepareArcadeResume(
      saved,
      (fighterId, palette) => this.progress.isTierUnlocked(fighterId, palette),
      this.nowFn(),
    );
    this.arcadeSession = { ...plan.session };
    if (plan.kind === 'fight') {
      this.store.saveArcadeRun(plan.run);
    }
    return plan;
  }

  // ---- Survival ----

  public startNewSurvivalRun(
    run: SurvivalRun,
    palette: PaletteId,
    isNewRecord = false,
  ): SavedSurvivalRun {
    const saved = createSurvivalRunSave(run, palette, isNewRecord, { now: this.nowFn() });
    this.survivalSession = { runId: saved.runId, active: true };
    this.store.saveSurvivalRun(saved);
    return saved;
  }

  public persistActiveSurvivalRun(
    run: SurvivalRun,
    palette: PaletteId,
    isNewRecord: boolean,
  ): SavedSurvivalRun | null {
    if (!this.survivalSession || !this.survivalSession.active) return null;
    const saved = createSurvivalRunSave(run, palette, isNewRecord, {
      runId: this.survivalSession.runId,
      now: this.nowFn(),
    });
    this.store.saveSurvivalRun(saved);
    return saved;
  }

  public recordSurvivalFightEnd(params: {
    run: SurvivalRun;
    palette: PaletteId;
    matchWinner: 0 | 1 | 'draw' | null;
    remainingHealth: number;
    previousNewRecord: boolean;
  }): SurvivalMatchEndCoordinatorResult {
    if (params.matchWinner === 0) {
      const nextRun = advanceSurvivalRun(params.run, params.remainingHealth);
      const record = this.progress.recordSurvivalStreak(nextRun.streak);
      const isNewRecord = params.previousNewRecord || record.isNewRecord;
      if (!this.survivalSession) {
        this.survivalSession = { runId: generateRunId('sur', this.nowFn()), active: true };
      }
      this.persistActiveSurvivalRun(nextRun, params.palette, isNewRecord);
      return { outcome: 'win', nextRun, isNewRecord };
    }

    this.survivalSession = null;
    this.store.clearSurvivalRun();
    return {
      outcome: 'over',
      nextRun: params.run,
      isNewRecord: params.previousNewRecord,
    };
  }

  public saveAndQuitSurvival(
    run: SurvivalRun,
    palette: PaletteId,
    isNewRecord: boolean,
  ): void {
    if (this.survivalSession?.active) {
      this.persistActiveSurvivalRun(run, palette, isNewRecord);
    }
    this.survivalSession = null;
  }

  public abandonSurvivalRun(): void {
    this.survivalSession = null;
    this.store.clearSurvivalRun();
  }

  public resumeSurvivalRun(): {
    saved: SavedSurvivalRun;
    run: SurvivalRun;
    effectivePalette: PaletteId;
  } | null {
    const saved = this.store.loadSurvivalRun();
    if (!saved) return null;
    const effectivePalette = resolveSavedPalette(
      saved.fighterId,
      saved.palette,
      (fighterId, palette) => this.progress.isTierUnlocked(fighterId, palette),
    );
    const updated: SavedSurvivalRun = {
      ...saved,
      palette: effectivePalette,
      savedAt: this.nowFn(),
    };
    this.survivalSession = { runId: updated.runId, active: true };
    this.store.saveSurvivalRun(updated);
    return {
      saved: updated,
      run: toSurvivalRun(updated),
      effectivePalette,
    };
  }
}
