// Win quotes and Arcade endings for every fighter.

import type { FighterId } from './types';

export interface ArcadeEnding {
  title: string;
  /** Two or three story beats, shown one at a time. */
  beats: readonly string[];
}

export const WIN_QUOTES = {} as Record<FighterId, readonly string[]>;
export const ARCADE_ENDINGS = {} as Record<FighterId, ArcadeEnding>;

/** Chooses the winner's line. The same arguments always give the same line. */
export function pickWinQuote(_winner: FighterId, _loser: FighterId, _seed: number): string {
  return '';
}
