// Pre-match VS face-off shown over the upcoming stage.

import type { PaletteId } from '../engine/palettes';
import type { FighterId, StageId } from '../engine/types';

export const VS_SPLASH_MS = 1600;

export interface VsSplashSide {
  fighterId: FighterId;
  palette: PaletteId;
  /** Small tag above the name: P1, P2, CPU, BOSS, YOU, OPPONENT... */
  tag: string;
  portraitSrc: string;
}

export interface VsSplashOptions {
  mount: HTMLElement;
  p1: VsSplashSide;
  p2: VsSplashSide;
  stageId: StageId;
  /** Optional line above the stage name, e.g. "STAGE 3/9" or "SURVIVAL · WIN 4". */
  matchLabel?: string;
  durationMs?: number;
  /** Fired exactly once, when the splash times out or is skipped. Never after dispose(). */
  onDone: () => void;
}

export class VsSplash {
  constructor(_opts: VsSplashOptions) {}
  skip(): void {}
  dispose(): void {}
}
