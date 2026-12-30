/**
 * Scripted scenes for the update trailer's before/after wipes. The same inputs run through the old build
 * (captured to frames by scripts/capture-before.mjs) and live through the current one, so keep this file
 * free of anything the old build doesn't have.
 */
import type { FighterId, GameState, InputState, StageId } from '../engine/types';

type Button = 'light' | 'heavy' | 'kick' | 'special1' | 'special2' | 'super' | 'throwBtn';

export interface CompareScene {
  p1: FighterId;
  p2: FighterId;
  stage: StageId;
  x: [number, number];
  /** [frame, button] presses for player 1. */
  presses: Array<[number, Button]>;
  meter?: number;
  /** Frames simulated before the first shown frame, and how many are shown. */
  from: number;
  frames: number;
}

export const COMPARE_SCENES: CompareScene[] = [
  { p1: 'gaius', p2: 'kael', stage: 'ironclad_foundry', x: [440, 520], presses: [[40, 'throwBtn']], from: 38, frames: 100 },
  { p1: 'kage', p2: 'raja', stage: 'midnight_bamboo_shrine', x: [440, 520], presses: [[40, 'throwBtn']], from: 38, frames: 100 },
  { p1: 'nyx', p2: 'yumi', stage: 'astral_observatory', x: [400, 520], presses: [[40, 'heavy'], [56, 'super']], meter: 100, from: 94, frames: 145 },
];

export function setupScene(state: GameState, scene: CompareScene): void {
  state.fighters[0].x = scene.x[0];
  state.fighters[1].x = scene.x[1];
  if (scene.meter !== undefined) state.fighters[0].superMeter = scene.meter;
}

export function sceneInput(scene: CompareScene, frame: number, empty: InputState): InputState {
  // Held for two frames so it reads as a clean press
  for (const [at, button] of scene.presses) if (frame === at || frame === at + 1) empty[button] = true;
  return empty;
}
