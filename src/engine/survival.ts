// Survival gauntlet rules: opponent order, difficulty ramp and health carried between fights.
// Each cycle is two regular waves followed by a Boss Rush that ends with KUROGANE. Clearing it
// starts a tougher cycle, so a run only ends when the player falls.

import type { AiDifficulty } from './ai';
import { ARCADE_FINAL_BOSS_ID, buildArcadeLadder, getFighterDef } from './fighters';
import type { FighterId } from './types';

/** Share of max health restored after each win. */
export const SURVIVAL_HEAL_RATIO = 0.33;

/** Fights in the Boss Rush that closes every cycle. */
export const BOSS_RUSH_FIGHTS = 3;

const MAX_OPPONENT_HEALTH_SCALE = 1.6;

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

export interface SurvivalEncounter {
  opponentId: FighterId;
  difficulty: AiDifficulty;
  /** 1 or 2 for the regular waves, 3 for the Boss Rush. */
  wave: 1 | 2 | 3;
  isBossRush: boolean;
  /** The KUROGANE fight that closes the cycle. */
  isFinalBoss: boolean;
  /** Multiplier on the opponent's max health. */
  healthScale: number;
}

function nextRandom(state: number): number {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Everyone but the player in seeded random order, with KUROGANE always last. */
function buildOrder(playerId: FighterId, seed: number, cycle: number): FighterId[] {
  const rivals = buildArcadeLadder(playerId).slice(0, -1);
  let state = (seed ^ Math.imul(cycle + 1, 0x9e3779b1)) >>> 0;
  for (let i = rivals.length - 1; i > 0; i--) {
    state = nextRandom(state);
    const j = state % (i + 1);
    [rivals[i], rivals[j]] = [rivals[j], rivals[i]];
  }
  return [...rivals, ARCADE_FINAL_BOSS_ID];
}

export function createSurvivalRun(playerId: FighterId, seed: number): SurvivalRun {
  return {
    playerId,
    seed,
    streak: 0,
    order: buildOrder(playerId, seed, 0),
    index: 0,
    cycle: 0,
    health: getFighterDef(playerId).maxHealth,
    lastHeal: 0,
  };
}

export function getSurvivalOpponent(run: SurvivalRun): FighterId {
  return run.order[run.index];
}

export function getSurvivalEncounter(run: SurvivalRun): SurvivalEncounter {
  const rushStart = run.order.length - BOSS_RUSH_FIGHTS;
  const isBossRush = run.index >= rushStart;
  const isFinalBoss = run.index === run.order.length - 1;
  const wave = isBossRush ? 3 : run.index < rushStart / 2 ? 1 : 2;

  // Every completed cycle moves the whole ramp up one step.
  const ramp: readonly AiDifficulty[] = ['easy', 'normal', 'hard'];
  const difficulty = ramp[Math.min(ramp.length - 1, wave - 1 + run.cycle)];

  const bossBonus = isFinalBoss ? 0.15 : 0;
  const healthScale = Math.min(MAX_OPPONENT_HEALTH_SCALE, 1 + run.cycle * 0.1 + bossBonus);

  return { opponentId: run.order[run.index], difficulty, wave, isBossRush, isFinalBoss, healthScale };
}

export function getSurvivalDifficulty(run: SurvivalRun): AiDifficulty {
  return getSurvivalEncounter(run).difficulty;
}

/** Returns the run after a win: streak up, health partly restored, next opponent queued. */
export function advanceSurvivalRun(run: SurvivalRun, remainingHealth: number): SurvivalRun {
  const maxHealth = getFighterDef(run.playerId).maxHealth;
  const left = Math.min(maxHealth, Math.max(1, Math.round(remainingHealth)));
  const health = Math.min(maxHealth, left + Math.round(maxHealth * SURVIVAL_HEAL_RATIO));
  const next: SurvivalRun = {
    ...run,
    streak: run.streak + 1,
    index: run.index + 1,
    health,
    lastHeal: health - left,
  };
  if (next.index >= run.order.length) {
    next.index = 0;
    next.cycle = run.cycle + 1;
    next.order = buildOrder(run.playerId, run.seed, next.cycle);
  }
  return next;
}
