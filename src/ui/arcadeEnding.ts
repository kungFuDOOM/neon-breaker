// Arcade ending: story beats over the winner's home stage, then the clear summary.

import type { ArcadeEnding } from '../engine/fighterStory';
import type { PaletteId } from '../engine/palettes';
import type { FighterId } from '../engine/types';

export interface ArcadeEndingOptions {
  mount: HTMLElement;
  fighterId: FighterId;
  palette: PaletteId;
  portraitSrc: string;
  /** Portrait in the EX look, for the unlock notice. */
  exPortraitSrc: string;
  ending: ArcadeEnding;
  clearTimeMs: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  roundsWon: number;
  roundsLost: number;
  stagesCleared: number;
  clears: number;
  exNewlyUnlocked: boolean;
  /** UI blip hook, called on each advance. */
  onAdvance?: () => void;
  onCharacterSelect: () => void;
  onMainMenu: () => void;
}

export class ArcadeEndingScene {
  constructor(_opts: ArcadeEndingOptions) {}
  /** Next beat, or activates the focused button on the summary. */
  advance(): void {}
  /** Moves button focus on the summary (gamepad / arrow keys). */
  moveFocus(_delta: number): void {}
  dispose(): void {}
}
