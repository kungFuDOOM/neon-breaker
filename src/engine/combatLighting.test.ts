import { describe, expect, it } from 'vitest';
import {
  CombatLightPool,
  COUNTER_LIGHT,
  createKoBeat,
  fighterLightStrength,
  floorLightStrength,
  FrameLightList,
  getEventLightSpec,
  lightEnvelope,
  lightFalloff,
  MAX_FRAME_LIGHTS,
  MAX_LIGHTS_PER_FIGHTER,
  MAX_POOLED_LIGHTS,
  PROJECTILE_LIGHTS,
  projectileLightPulse,
  sampleKoBeat,
  selectFighterLights,
} from './combatLighting';
import { GROUND_Y, KO_SLOWMO_FRAMES } from './types';

const activeCount = (pool: CombatLightPool): number =>
  pool.lights.filter((l) => l.active).length;

describe('light envelopes and falloff', () => {
  it('snaps on at full level, never rises again, and ends at zero', () => {
    expect(lightEnvelope(0, 14)).toBe(1);
    let prev = 1;
    for (let age = 1; age <= 14; age++) {
      const level = lightEnvelope(age, 14);
      expect(level).toBeLessThanOrEqual(prev);
      prev = level;
    }
    expect(lightEnvelope(14, 14)).toBe(0);
    expect(lightEnvelope(-1, 14)).toBe(0);
    expect(lightEnvelope(0, 0)).toBe(0);
  });

  it('falls off smoothly and reaches zero at the radius', () => {
    expect(lightFalloff(0, 200)).toBe(1);
    expect(lightFalloff(100, 200)).toBeGreaterThan(lightFalloff(150, 200));
    expect(lightFalloff(200, 200)).toBe(0);
    expect(lightFalloff(-100, 200)).toBe(lightFalloff(100, 200));
    expect(lightFalloff(10, 0)).toBe(0);
  });

  it('pools hardest on the floor when the light is low', () => {
    expect(floorLightStrength(GROUND_Y, 200)).toBe(1);
    expect(floorLightStrength(GROUND_Y - 120, 200)).toBeLessThan(1);
    expect(floorLightStrength(GROUND_Y - 400, 200)).toBe(0);
  });

  it('ramps projectile light in and keeps the flicker bounded', () => {
    expect(projectileLightPulse(0)).toBeLessThan(0.5);
    for (let age = 4; age < 90; age++) {
      const pulse = projectileLightPulse(age);
      expect(pulse).toBeGreaterThan(0.8);
      expect(pulse).toBeLessThanOrEqual(1);
    }
  });
});

describe('light specs', () => {
  it('scales hit lights with move strength', () => {
    const light = getEventLightSpec('hitSpark', 'light')!;
    const heavy = getEventLightSpec('hitSpark', 'heavy')!;
    const superHit = getEventLightSpec('hitSpark', 'super')!;
    expect(light.intensity).toBeLessThan(heavy.intensity);
    expect(heavy.intensity).toBeLessThan(superHit.intensity);
    expect(light.radius).toBeLessThan(superHit.radius);
  });

  it('lights parries, EX flashes, counters and KOs but not dust or labels', () => {
    for (const type of ['parrySpark', 'exFlash', 'koBurst', 'projectileClash'] as const) {
      expect(getEventLightSpec(type, 'heavy')!.intensity).toBeGreaterThan(0.7);
    }
    expect(COUNTER_LIGHT.intensity).toBeGreaterThan(0.7);
    expect(getEventLightSpec('dust', 'heavy')).toBeNull();
    expect(getEventLightSpec('moveCallout', 'heavy')).toBeNull();
  });

  it('keeps every combat light brief', () => {
    const types = ['hitSpark', 'parrySpark', 'exFlash', 'superFlash', 'koBurst'] as const;
    for (const type of types) {
      expect(getEventLightSpec(type, 'super')!.life).toBeLessThanOrEqual(30);
    }
  });

  it('makes EX projectiles outshine their regular versions', () => {
    const pairs = [
      ['emberWave', 'exEmberWave'],
      ['phaseSlash', 'exPhaseSlash'],
      ['seismicWave', 'exSeismicWave'],
      ['plasmaRailbeam', 'exPlasmaRailbeam'],
      ['arcMine', 'exArcMine'],
      ['crimsonCrescent', 'exCrimsonHorizon'],
      ['voltaicOrb', 'exVoltaicOrb'],
      ['iceLance', 'exIceLance'],
      ['solarWave', 'exSolarWave'],
    ] as const;
    for (const [base, ex] of pairs) {
      expect(PROJECTILE_LIGHTS[ex].intensity).toBeGreaterThan(PROJECTILE_LIGHTS[base].intensity);
      expect(PROJECTILE_LIGHTS[ex].radius).toBeGreaterThan(PROJECTILE_LIGHTS[base].radius);
    }
  });
});

describe('CombatLightPool', () => {
  const spec = { color: null, radius: 100, intensity: 0.5, life: 10 };

  it('uses the event color unless the spec fixes one', () => {
    const pool = new CombatLightPool(2);
    pool.spawn(spec, 1, 2, '#123456');
    pool.spawn(COUNTER_LIGHT, 3, 4, '#123456');
    expect(pool.lights.map((l) => l.color)).toEqual(['#123456', COUNTER_LIGHT.color]);
  });

  it('never grows past its capacity and evicts the dimmest light', () => {
    const pool = new CombatLightPool();
    for (let i = 0; i < MAX_POOLED_LIGHTS; i++) {
      pool.spawn({ ...spec, intensity: i === 3 ? 0.1 : 0.8 }, i, 0);
    }
    pool.spawn(spec, 999, 0);
    expect(pool.lights.length).toBe(MAX_POOLED_LIGHTS);
    expect(activeCount(pool)).toBe(MAX_POOLED_LIGHTS);
    expect(pool.lights[3].x).toBe(999);
  });

  it('expires lights after their lifetime and clears on reset', () => {
    const pool = new CombatLightPool(3);
    pool.spawn(spec, 0, 0);
    for (let i = 0; i < 9; i++) pool.advance();
    expect(activeCount(pool)).toBe(1);
    pool.advance();
    expect(activeCount(pool)).toBe(0);
    pool.spawn(spec, 0, 0);
    pool.reset();
    expect(activeCount(pool)).toBe(0);
  });
});

describe('FrameLightList', () => {
  it('skips invisible lights and caps the count by keeping the brightest', () => {
    const list = new FrameLightList();
    list.push(0, 0, '#fff', 100, 0);
    expect(list.count).toBe(0);
    for (let i = 0; i < MAX_FRAME_LIGHTS; i++) list.push(i, 0, '#fff', 100, 0.3);
    list.push(500, 0, '#fff', 100, 0.1);
    expect(list.items.some((l) => l.x === 500)).toBe(false);
    list.push(600, 0, '#fff', 100, 0.9);
    expect(list.items.some((l) => l.x === 600)).toBe(true);
    expect(list.count).toBe(MAX_FRAME_LIGHTS);
  });

  it('picks the strongest lights for a fighter, strongest first', () => {
    const list = new FrameLightList();
    const feet = GROUND_Y;
    list.push(300, feet - 100, '#a00', 200, 0.4);
    list.push(2000, feet - 100, '#0a0', 200, 1);
    list.push(300, feet - 100, '#00a', 200, 0.9);
    list.push(320, feet - 100, '#0aa', 200, 0.6);
    const out: number[] = [];
    const n = selectFighterLights(list, 300, feet, out);
    expect(n).toBe(MAX_LIGHTS_PER_FIGHTER);
    expect(out.slice(0, n)).toEqual([2, 3]);
    expect(fighterLightStrength(list.items[1], 300, feet)).toBe(0);
  });

  it('returns no lights when nothing is in reach', () => {
    const list = new FrameLightList();
    expect(selectFighterLights(list, 300, GROUND_Y, [])).toBe(0);
    list.push(900, 0, '#fff', 60, 1);
    expect(selectFighterLights(list, 100, GROUND_Y, [])).toBe(0);
  });
});

describe('sampleKoBeat', () => {
  const at = (frame: number) => sampleKoBeat(frame, KO_SLOWMO_FRAMES, createKoBeat());

  it('opens on a crisp flash that is gone within ten frames', () => {
    expect(at(0).flash).toBe(1);
    expect(at(5).flash).toBeLessThan(0.5);
    expect(at(10).flash).toBe(0);
  });

  it('blacks out the arena, then holds the spotlight', () => {
    expect(at(0).darkness).toBe(0);
    expect(at(0).spotlight).toBe(0);
    expect(at(30).darkness).toBe(1);
    expect(at(30).spotlight).toBe(1);
  });

  it('eases out completely by the end of the slow-motion window', () => {
    expect(at(KO_SLOWMO_FRAMES - 1).darkness).toBeLessThan(0.1);
    expect(at(KO_SLOWMO_FRAMES)).toEqual({ flash: 0, darkness: 0, spotlight: 0 });
    expect(at(-1)).toEqual({ flash: 0, darkness: 0, spotlight: 0 });
  });
});
