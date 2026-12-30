// Body-scale normalization for the fighter sprite strips.
//
// The strips were not drawn at one common scale: on most fighters the attack and special poses
// have a visibly smaller body than the idle stance, and a few walk cycles have a larger one.
// Drawn 1:1, a fighter appears to shrink whenever they strike and grow whenever they walk.
//
// Each factor below brings one drawn frame back to that fighter's idle body scale. Factors come
// from comparing head, torso and limb size with the idle stance, never from the bounding box
// alone, because raised weapons, capes and energy effects inflate the box. Upright poses also
// weigh standing height, so a head drawn slightly off-proportion does not over-correct the body.
//
// Low poses (crouch, sweep, knockdown) get the same body-scale correction only. They are never
// stretched toward standing height and stay clearly lower than idle.
//
// Rendering only: hitboxes, hurtboxes and physics never read these values.

import type { FighterId, SpriteSheetKey } from './types';

/** Frame row that the renderer places on the ground line. */
export const SPRITE_ANCHOR_ROW = 110;
/** Lower edge of the soles on planted frames, one row below the anchor. */
export const SPRITE_SOLE_EDGE = 111;

/** Factors per strip, one per 128px frame. A missing strip is already at idle scale. */
type FighterSpriteScales = Partial<Record<SpriteSheetKey, readonly number[]>>;

// Strip layouts:
//   attacks    jab, heavy, kick, low (crouch and sweep)
//              HANA and REXX: jab, kick, low, heavy
//   specials   projectile, rising or signature, airborne (jump), power stance
//   reactions  guard, hit, knockdown, victory
//              KAGE and NYX: guard, hit, launched, knockdown
const SPRITE_BODY_SCALES: Readonly<Record<FighterId, FighterSpriteScales>> = {
  kael: {
    attacks: [1.07, 1.09, 1.2, 1.1],
    specials: [1.18, 1.21, 1.19, 1.16],
    reactions: [1, 1.09, 1.06, 1.05],
  },
  yumi: {
    // The two high-point strides are drawn on longer legs, which made the head jump every step
    walk: [1, 1, 1, 0.93, 1, 1, 1, 0.93],
    attacks: [1.17, 1.22, 1.3, 1.25],
    specials: [1.26, 1.26, 1.25, 1.23],
    reactions: [1.04, 1.06, 1.08, 1.02],
  },
  gaius: {
    walk: [0.96, 0.96, 0.96, 0.95, 0.95, 0.96, 0.96, 0.97],
    attacks: [1.1, 1.12, 1.15, 1.1],
    specials: [1.1, 1.08, 1.08, 1.1],
    reactions: [1.06, 1.08, 1.06, 1.02],
  },
  nyx: {
    walk: [0.95, 0.95, 0.95, 0.94, 0.93, 0.94, 0.95, 0.94],
    attacks: [1.05, 1.09, 1.1, 1.09],
    specials: [1.1, 1.08, 1.08, 1.11],
    reactions: [1.04, 1.03, 1.03, 1.04],
  },
  kage: {
    // Idle is a low prowl, so the upright walk stays taller by design while keeping head/torso scale matched
    walk: [1.03, 1.03, 1.03, 1.03, 1.03, 1.03, 1.03, 1.03],
    attacks: [1, 1.04, 1.14, 1.03],
    specials: [1.07, 1.07, 1.07, 1.04],
    reactions: [0.98, 0.98, 0.98, 1.02],
  },
  raja: {
    walk: [1.02, 1.02, 1.02, 1.02, 1.02, 1.02, 1.02, 1.02],
    attacks: [1.2, 1.2, 1.25, 1.24],
    specials: [1.13, 1.1, 1.12, 1.08],
    reactions: [1.06, 1.16, 1.12, 1.08],
  },
  kurogane: {
    // Same high-point stride correction as YUMI, only milder
    walk: [1, 1, 1, 0.98, 1, 1, 1, 0.97],
    attacks: [1.24, 1.3, 1.28, 1.3],
    specials: [1.18, 1.16, 1.28, 1.16],
    reactions: [1.01, 1.04, 1.14, 1.01],
  },
  volt: {
    // Walk and reaction heads are oversized on an idle-sized torso: matched on body, not head
    walk: [0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93],
    attacks: [1.06, 1.08, 1.08, 1.03],
    specials: [1.06, 1.1, 1.02, 1.04],
    reactions: [0.97, 0.97, 1, 0.96],
  },
  hana: {
    attacks: [1.26, 1.25, 1.28, 1.3],
    specials: [1.29, 1.27, 1.29, 1.2],
    reactions: [1.06, 1.1, 1.12, 1.02],
  },
  rexx: {
    walk: [0.89, 0.89, 0.89, 0.89, 0.89, 0.89, 0.89, 0.89],
    attacks: [1.08, 1.1, 1.15, 1.23],
    specials: [1.22, 1.26, 1.26, 1.24],
    reactions: [1.04, 1.1, 1.06, 1.02],
  },
};

/**
 * Factor that draws a frame at the fighter's idle body scale. Apply it around the foot anchor so
 * planted feet stay on the ground line. Indices wrap the same way the renderer wraps them.
 */
export function getSpriteBodyScale(
  fighterId: FighterId,
  sheet: SpriteSheetKey,
  frameIndex: number,
): number {
  const scales = SPRITE_BODY_SCALES[fighterId]?.[sheet];
  if (!scales || scales.length === 0) return 1;
  const i = Number.isFinite(frameIndex) ? Math.floor(frameIndex) : 0;
  return scales[((i % scales.length) + scales.length) % scales.length];
}

/**
 * Vertical shift, in screen pixels, to apply before scaling at the foot anchor. It moves the pivot
 * from the anchor row to the sole edge, so the soles land where the unscaled frame puts them.
 */
export function bodyScaleOffsetY(bodyScale: number, pixelScale: number): number {
  return (SPRITE_SOLE_EDGE - SPRITE_ANCHOR_ROW) * pixelScale * (1 - bodyScale);
}
