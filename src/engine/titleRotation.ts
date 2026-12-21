import { getHomeStageForFighter, getStageDef } from './stages';
import type { FighterId, StageDefinition } from './types';

/** Time each featured pair stays on the title screen. */
export const TITLE_ROTATION_INTERVAL_MS = 5000;

export interface TitlePair {
  readonly left: FighterId;
  readonly right: FighterId;
}

/**
 * Featured pairs in display order. Every fighter appears, no pair is a mirror,
 * and consecutive pairs (including the wrap back to the first) share no fighter.
 */
export const TITLE_PAIRS: readonly TitlePair[] = [
  { left: 'kael', right: 'yumi' },
  { left: 'gaius', right: 'nyx' },
  { left: 'kage', right: 'raja' },
  { left: 'kurogane', right: 'kael' },
  { left: 'gaius', right: 'yumi' },
  { left: 'nyx', right: 'kage' },
  { left: 'raja', right: 'kurogane' },
];

/** Pair for rotation index n (wraps; negative indices wrap too). */
export function getTitlePair(n: number): TitlePair {
  const len = TITLE_PAIRS.length;
  const i = ((Math.trunc(n) % len) + len) % len;
  return TITLE_PAIRS[i];
}

/** Stage whose art backs the title screen while this fighter holds the left slot. */
export function getTitleBackdropStage(leftId: FighterId): StageDefinition {
  return getStageDef(getHomeStageForFighter(leftId));
}

/** Backdrop stage for rotation index n (wraps like getTitlePair). */
export function getTitleStageForPair(n: number): StageDefinition {
  return getTitleBackdropStage(getTitlePair(n).left);
}
