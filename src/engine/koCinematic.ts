// Presentation of a round-ending KO: time dilation, camera push-in and the impact burst.
// Everything here is read by the app loop and the renderer only. The fight simulation never sees
// it, so online matches step exactly as before.

import { KO_SLOWMO_FRAMES } from './types';

/** Ticks that play at full speed first, so the flash lands crisp. */
const KO_SNAP_FRAMES = 5;
/** Tick at which time starts speeding back up. */
const KO_RELEASE_FRAME = 40;
const KO_FULL_SPEED_FRAME = 64;
export const KO_MIN_TIME_SCALE = 0.45;

export const KO_PEAK_ZOOM = 1.58;
/** Zoom left when the victory camera takes over. */
const KO_EXIT_ZOOM = 1.12;
/** Gentler push-in for players who asked for reduced motion. */
export const KO_CALM_ZOOM = 1.14;
const KO_PUSH_IN_FRAMES = 9;
const KO_PULL_BACK_FRAME = 60;

export const KO_BURST_FRAMES = 20;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

/** Ticks since the KO landed, or -1 outside the KO window. */
export function koFrame(state: { phase: string; koSlowMoFrames: number }): number {
  return state.phase === 'koSlowMo' ? KO_SLOWMO_FRAMES - state.koSlowMoFrames : -1;
}

/**
 * Speed of the game clock during a KO, 0..1. It multiplies the simulation's own quarter-speed
 * KO stepping: normal for the flash, then a deep slowdown, then an even ramp back.
 */
export function koTimeScale(frame: number): number {
  if (frame < 0 || frame >= KO_FULL_SPEED_FRAME) return 1;
  if (frame < KO_SNAP_FRAMES) return 1;
  if (frame <= KO_RELEASE_FRAME) return KO_MIN_TIME_SCALE;
  const release = (frame - KO_RELEASE_FRAME) / (KO_FULL_SPEED_FRAME - KO_RELEASE_FRAME);
  return KO_MIN_TIME_SCALE + (1 - KO_MIN_TIME_SCALE) * smooth(release);
}

/** Camera zoom at a KO tick, blending from whatever zoom the fight was at. */
export function koCameraZoom(frame: number, startZoom: number, calm = false): number {
  if (calm) return startZoom + (KO_CALM_ZOOM - startZoom) * smooth(frame / 24);
  const push = clamp01(frame / KO_PUSH_IN_FRAMES);
  // Fast attack, soft landing, then a slow creep that keeps the held shot alive.
  const attack = 1 - (1 - push) ** 3;
  const creep = 0.05 * clamp01((frame - KO_PUSH_IN_FRAMES) / (KO_PULL_BACK_FRAME - KO_PUSH_IN_FRAMES));
  const held = startZoom + (KO_PEAK_ZOOM - 0.05 - startZoom) * attack + creep;
  const back = smooth((frame - KO_PULL_BACK_FRAME) / (KO_SLOWMO_FRAMES - KO_PULL_BACK_FRAME));
  return held + (KO_EXIT_ZOOM - held) * back;
}

export interface KoBurst {
  /** 0..1 opacity. */
  alpha: number;
  /** Outer radius of the star, in pixels before camera zoom. */
  radius: number;
  /** Radius of the expanding shock ring. */
  ring: number;
}

/** Star burst and shock ring at the point of impact. Alpha is 0 once it is over. */
export function sampleKoBurst(frame: number, out: KoBurst): KoBurst {
  if (frame < 0 || frame >= KO_BURST_FRAMES) {
    out.alpha = 0;
    out.radius = 0;
    out.ring = 0;
    return out;
  }
  const t = frame / KO_BURST_FRAMES;
  const grow = 1 - (1 - t) ** 3;
  out.alpha = (1 - t) ** 1.5;
  out.radius = 70 + 190 * grow;
  out.ring = 30 + 330 * grow;
  return out;
}

/**
 * How far the picture is between two simulation steps, 0..1. The simulation moves bodies once
 * every few ticks during a KO; drawing them in between keeps the slow motion smooth.
 */
export function koStepProgress(accumulator: number, stepEvery: number): number {
  return (accumulator % stepEvery) / stepEvery;
}
