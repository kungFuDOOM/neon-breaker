import { describe, expect, it } from 'vitest';
import {
  getArcadeLeg,
  getArcadeRoute,
  getTravelPhase,
  MAP_BOUNDS,
  MAP_MIN_NODE_DISTANCE,
  MAP_NODE_LABELS,
  MAP_NODE_POSITIONS,
  pointOnLeg,
} from './arcadeMap';
import { buildArcadeLadder, ROSTER_ORDER } from './fighters';
import { STAGE_ORDER } from './stages';

describe('arcade map node data', () => {
  it('places all 10 stages with valid, in-bounds coordinates and labels', () => {
    expect(STAGE_ORDER).toHaveLength(10);
    expect(Object.keys(MAP_NODE_POSITIONS).sort()).toEqual([...STAGE_ORDER].sort());
    for (const id of STAGE_ORDER) {
      const p = MAP_NODE_POSITIONS[id];
      for (const v of [p.x, p.y]) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(MAP_BOUNDS.min);
        expect(v).toBeLessThanOrEqual(MAP_BOUNDS.max);
      }
      expect(MAP_NODE_LABELS[id].length).toBeGreaterThan(0);
    }
  });

  it('keeps every pair of nodes distinct and readably apart', () => {
    for (let i = 0; i < STAGE_ORDER.length; i += 1) {
      for (let j = i + 1; j < STAGE_ORDER.length; j += 1) {
        const a = MAP_NODE_POSITIONS[STAGE_ORDER[i]];
        const b = MAP_NODE_POSITIONS[STAGE_ORDER[j]];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(MAP_MIN_NODE_DISTANCE);
      }
    }
  });
});

describe('arcade ladder legs', () => {
  for (const playerId of ROSTER_ORDER) {
    it(`builds valid legs for every fight when playing ${playerId}`, () => {
      const ladder = buildArcadeLadder(playerId);
      const route = getArcadeRoute(playerId, ladder);
      expect(route).toHaveLength(ladder.length + 1);
      for (let fight = 1; fight <= ladder.length; fight += 1) {
        const leg = getArcadeLeg(playerId, ladder, fight);
        expect(leg).not.toBeNull();
        if (!leg) continue;
        expect(STAGE_ORDER).toContain(leg.fromStage);
        expect(STAGE_ORDER).toContain(leg.toStage);
        expect(leg.fromStage).not.toBe(leg.toStage);
        expect(leg.opponentId).toBe(ladder[fight - 1]);
        expect(leg.totalFights).toBe(ladder.length);
        if (fight > 1) {
          // Each leg starts where the previous fight took place
          expect(leg.fromStage).toBe(getArcadeLeg(playerId, ladder, fight - 1)?.toStage);
        }
        expect(leg.isFinalBoss).toBe(fight === ladder.length);
      }
      expect(getArcadeLeg(playerId, ladder, 0)).toBeNull();
      expect(getArcadeLeg(playerId, ladder, ladder.length + 1)).toBeNull();
      expect(getArcadeLeg(playerId, ladder, ladder.length)?.toStage).toBe('crimson_citadel');
    });
  }
});

describe('arcade travel timeline', () => {
  it('moves monotonically from the origin to the destination and then lands', () => {
    let prev = -1;
    for (let i = 0; i <= 100; i += 1) {
      const ph = getTravelPhase(i / 100);
      expect(ph.route).toBeGreaterThanOrEqual(prev);
      prev = ph.route;
    }
    expect(getTravelPhase(0).route).toBe(0);
    expect(getTravelPhase(1).route).toBe(1);
    expect(getTravelPhase(1).arrived).toBe(true);
    expect(getTravelPhase(0.4).traveling).toBe(true);
    const a = MAP_NODE_POSITIONS.neon_rooftop;
    const b = MAP_NODE_POSITIONS.crimson_citadel;
    expect(pointOnLeg(a, b, 0)).toEqual(a);
    expect(pointOnLeg(a, b, 1)).toEqual(b);
  });
});
