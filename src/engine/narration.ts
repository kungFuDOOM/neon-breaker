// Recorded narrator lines for the ending cutscenes. Clip files and lengths come from the manifest.

import manifest from './narrationManifest.json';
import type { FighterId } from './types';

export interface NarrationClip {
  /** Path under public/. */
  file: string;
  fighter: string;
  text: string;
  /** Seconds. */
  duration: number;
}

export const NARRATION_CLIPS: Readonly<Record<string, NarrationClip>> = manifest;

/** Every clip one fighter's ending uses. */
export function getNarrationClips(fighterId: FighterId): NarrationClip[] {
  return Object.values(NARRATION_CLIPS).filter((clip) => clip.fighter === fighterId);
}

/** Recording of a narrator line, or null when that exact line was never recorded. */
export function findNarrationClip(fighterId: FighterId, text: string): NarrationClip | null {
  return getNarrationClips(fighterId).find((clip) => clip.text === text) ?? null;
}
