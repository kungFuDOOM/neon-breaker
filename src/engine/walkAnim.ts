// Walk and dash cycle playback for the 12-frame walk strips (1536x128, 128px frames).
//
// Each 12-frame strip is drawn in forward stride order:
//   0..5  = right-leg contact -> down -> passing -> high-point -> push-off -> toe-off
//   6..11 = left-leg mirrored stride
// Playing 0 -> 11 steps the fighter forward with planted feet pushing backward
// relative to the body (zero moonwalking). Playing 11 -> 0 retreats backward.
//
// Playback advances with ground distance (stateFrame * speed), calibrated to the
// 2-step sprite stride so foot speed matches ground velocity without skating.

export type WalkDirection = 'forward' | 'backward';

export const WALK_CYCLE_FRAMES = 12;
export const WALK_STEP_FRAMES = WALK_CYCLE_FRAMES / 2; // 6 frames per step

const REF_FORWARD_SPEED = 6.2; // Raja
const REF_BACKWARD_SPEED = 5.0; // Raja
const REF_FORWARD_HOLD = 2.5; // sim frames per walk frame at reference speed (30 sim frames / 12-frame cycle)
const REF_BACKWARD_HOLD = 2.8;

export const WALK_FORWARD_PX_PER_FRAME = REF_FORWARD_SPEED * REF_FORWARD_HOLD;
export const WALK_BACKWARD_PX_PER_FRAME = REF_BACKWARD_SPEED * REF_BACKWARD_HOLD;

/**
 * Frame count actually present in a loaded strip. Guards against a stale cached
 * sheet (for example an old 4-frame 512x128 walk.png) so indices never run past
 * the end of the image.
 */
export function normalizeWalkFrameCount(frameCount: number = WALK_CYCLE_FRAMES): number {
  if (!Number.isFinite(frameCount)) return WALK_CYCLE_FRAMES;
  return Math.max(1, Math.floor(frameCount));
}

/** Strip index (0..frameCount-1) for a walking fighter. */
export function walkFrameIndex(
  direction: WalkDirection,
  stateFrame: number,
  speed: number,
  frameCount: number = WALK_CYCLE_FRAMES,
): number {
  const count = normalizeWalkFrameCount(frameCount);
  const pxPerFrame =
    direction === 'forward' ? WALK_FORWARD_PX_PER_FRAME : WALK_BACKWARD_PX_PER_FRAME;
  const dist = Math.max(0, stateFrame) * Math.max(0.1, Math.abs(speed));
  const step = Math.floor(dist / pxPerFrame) % count;
  return direction === 'forward' ? step : count - 1 - step;
}

/** 0..1 position inside the current 6-frame step. */
export function walkStepPhase(
  direction: WalkDirection,
  stateFrame: number,
  speed: number,
  frameCount: number = WALK_CYCLE_FRAMES,
): number {
  const stepFrames = Math.max(1, normalizeWalkFrameCount(frameCount) / 2);
  const pxPerFrame =
    direction === 'forward' ? WALK_FORWARD_PX_PER_FRAME : WALK_BACKWARD_PX_PER_FRAME;
  const dist = Math.max(0, stateFrame) * Math.max(0.1, Math.abs(speed));
  return ((dist / pxPerFrame) % stepFrames) / stepFrames;
}

/** Strip index (0..frameCount-1) for a forward dash: rapid forward-ordered sprint stride. */
export function dashForwardFrameIndex(
  stateFrame: number,
  frameCount: number = WALK_CYCLE_FRAMES,
): number {
  const count = normalizeWalkFrameCount(frameCount);
  const f = Math.floor(Math.max(0, stateFrame));
  return (2 + f) % count;
}

/** Tucked passing frame for backdash, clamped to the frames the loaded strip has. */
export function dashBackwardFrameIndex(frameCount: number = WALK_CYCLE_FRAMES): number {
  const count = normalizeWalkFrameCount(frameCount);
  const scaled = Math.round((DASH_BACKWARD_FRAME_INDEX * count) / WALK_CYCLE_FRAMES);
  return Math.min(count - 1, Math.max(0, scaled));
}

/** Tucked passing frame for backdash pose & afterimages. */
export const DASH_BACKWARD_FRAME_INDEX = 8;
