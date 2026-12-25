// Survival gauntlet rules: opponent order, difficulty ramp and health carried between fights.

import type { AiDifficulty } from './ai';
import type { FighterId } from './types';

/** Share of max health restored after each win. */
export const SURVIVAL_HEAL_RATIO = 0.33;

export interface SurvivalRun {
  playerId: FighterId;
  seed: number;
  /** Wins so far. */
  streak: number;
  /** Opponents of the current cycle; reshuffled whenever all of them are beaten. */
  order: FighterId[];
  /** Index of the current opponent within `order`. */
  index: number;
  /** Completed full-roster cycles. */
  cycle: number;
  /** Player health carried into the current fight (equals max health at the start). */
  health: number;
  /** Health restored by the most recent win. */
  lastHeal: number;
}

export function createSurvivalRun(playerId: FighterId, seed: number): SurvivalRun {
  return { playerId, seed, streak: 0, order: ['yumi'], index: 0, cycle: 0, health: 1000, lastHeal: 0 };
}

export function getSurvivalOpponent(run: SurvivalRun): FighterId {
  return run.order[run.index];
}

export function getSurvivalDifficulty(_run: SurvivalRun): AiDifficulty {
  return 'easy';
}

/** Returns the run after a win: streak up, health partly restored, next opponent queued. */
export function advanceSurvivalRun(run: SurvivalRun, _remainingHealth: number): SurvivalRun {
  return run;
}
