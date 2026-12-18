// Walk cycle playback for the 4-frame walk strips.
//
// The walk strips are drawn as a retreat step: playing frames 0 -> 1 -> 2 -> 3
// steps the fighter backward, and 3 -> 2 -> 1 -> 0 steps it forward. So walking
// forward plays the strip in reverse and walking backward plays it in order.
// (Before this fix the two were swapped, so fighters moonwalked.)
//
// The phase advances with ground distance (stateFrame * walk speed), like the
// Harambe walk fix, so faster fighters step faster and the feet stay planted
// instead of skating. The reference cadence keeps Raja close to the old timing.

export type WalkDirection = 'forward' | 'backward';

const WALK_CYCLE_FRAMES = 4;
const REF_FORWARD_SPEED = 6.2; // Raja
const REF_BACKWARD_SPEED = 5.0; // Raja
const REF_FORWARD_HOLD = 7; // sim frames per walk frame at the reference speed
const REF_BACKWARD_HOLD = 8;

export const WALK_FORWARD_PX_PER_FRAME = REF_FORWARD_SPEED * REF_FORWARD_HOLD;
export const WALK_BACKWARD_PX_PER_FRAME = REF_BACKWARD_SPEED * REF_BACKWARD_HOLD;

/** Strip index (0..3) for a walking fighter. */
export function walkFrameIndex(
  direction: WalkDirection,
  stateFrame: number,
  speed: number,
): number {
  const pxPerFrame =
    direction === 'forward' ? WALK_FORWARD_PX_PER_FRAME : WALK_BACKWARD_PX_PER_FRAME;
  const dist = Math.max(0, stateFrame) * Math.max(0.1, Math.abs(speed));
  const step = Math.floor(dist / pxPerFrame) % WALK_CYCLE_FRAMES;
  return direction === 'forward' ? WALK_CYCLE_FRAMES - 1 - step : step;
}

/** 0..1 position inside the current walk frame step, for the weight bob. */
export function walkStepPhase(
  direction: WalkDirection,
  stateFrame: number,
  speed: number,
): number {
  const pxPerFrame =
    direction === 'forward' ? WALK_FORWARD_PX_PER_FRAME : WALK_BACKWARD_PX_PER_FRAME;
  const dist = Math.max(0, stateFrame) * Math.max(0.1, Math.abs(speed));
  return (dist / pxPerFrame) % 1;
}
