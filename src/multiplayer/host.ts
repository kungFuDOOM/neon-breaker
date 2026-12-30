// Contract between the offline app shell (main.ts) and the lazily loaded online client.
import type { ArcadeAudio } from '../engine/audio';
import type { GameState, InputState } from '../engine/types';

export interface FightConfig {
  state: GameState;
  /** Which fighter the local player controls (0 = P1 side, 1 = P2 side). */
  slot: 0 | 1;
  /** HUD name tags for [P1, P2]. */
  tags: [string, string];
  /** Called once per 60 Hz simulation tick while the fight view is active. */
  tick: () => void;
  /** Esc / back pressed during the fight. */
  onEscape: () => void;
  /** Latest measured WebSocket round-trip latency in milliseconds, or null if pending. */
  getPingMs?: () => number | null;
}

export interface OnlineHost {
  /** Element the online UI mounts into (the app shell). */
  root: HTMLElement;
  audio: ArcadeAudio;
  /** Local player's controls (keyboard / pad / touch) using the existing single-player layout. */
  sampleLocalInput(): InputState;
  /** Switch to the fight view with a fresh state; the host stops running its own simulation. */
  beginFight(cfg: FightConfig): void;
  /** Run one engine step with audio/haptics/render hooks (same path as offline matches). */
  stepWith(inputs: [InputState, InputState]): void;
  /** Leave the fight view (back to the title backdrop) but stay in online mode. */
  endFight(): void;
  /** Close the online UI and return to the title menu. */
  exit(): void;
}
