import { describe, expect, it } from 'vitest';
import {
  ARCADE_TRAVEL_MS,
  getArcadeLeg,
  getArcadeRoute,
  getTravelPhase,
  MAP_BOUNDS,
  MAP_MIN_NODE_DISTANCE,
  MAP_NODE_LABELS,
  MAP_NODE_POSITIONS,
  pointOnLeg,
  TRAVEL_END,
  TRAVEL_IMPACT_SPAN,
  TRAVEL_START,
} from './arcadeMap';
import { buildArcadeLadder, ROSTER_ORDER } from './fighters';
import { STAGE_ORDER } from './stages';

describe('arcade map node data', () => {
  it('places all 10 stages with valid, in-bounds coordinates and labels', () => {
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

  it('preserves intro, travel, impact durations in ms and extends post-arrival hold by 500 ms', () => {
    expect(ARCADE_TRAVEL_MS).toBe(3700);
    expect(TRAVEL_START * ARCADE_TRAVEL_MS).toBeCloseTo(384, 6);
    expect((TRAVEL_END - TRAVEL_START) * ARCADE_TRAVEL_MS).toBeCloseTo(1920, 6);
    expect((1 - TRAVEL_END) * ARCADE_TRAVEL_MS).toBeCloseTo(1396, 6);
    expect(TRAVEL_IMPACT_SPAN * ARCADE_TRAVEL_MS).toBeCloseTo(640, 6);

    // During intro: marker stays at origin, not travelling or arrived
    const introMid = getTravelPhase(TRAVEL_START * 0.5);
    expect(introMid.route).toBe(0);
    expect(introMid.traveling).toBe(false);
    expect(introMid.arrived).toBe(false);
    expect(introMid.impact).toBe(0);

    // Mid-travel: travelling smoothly with zero impact
    const travelMid = getTravelPhase((TRAVEL_START + TRAVEL_END) * 0.5);
    expect(travelMid.traveling).toBe(true);
    expect(travelMid.arrived).toBe(false);
    expect(travelMid.route).toBeCloseTo(0.5, 6);
    expect(travelMid.impact).toBe(0);

    // Arrival impact lasts ~640 ms and settles well before cutscene ends
    const atArrival = getTravelPhase(TRAVEL_END);
    expect(atArrival.arrived).toBe(true);
    expect(atArrival.traveling).toBe(false);
    expect(atArrival.route).toBe(1);
    expect(atArrival.impact).toBe(0);

    const halfImpact = getTravelPhase(TRAVEL_END + 320 / ARCADE_TRAVEL_MS);
    expect(halfImpact.impact).toBeCloseTo(0.5, 6);

    const impactDone = getTravelPhase(TRAVEL_END + 640 / ARCADE_TRAVEL_MS);
    expect(impactDone.impact).toBe(1);
    expect(TRAVEL_END + TRAVEL_IMPACT_SPAN).toBeLessThan(1);
  });
});
