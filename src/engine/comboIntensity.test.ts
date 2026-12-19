import { describe, expect, it } from 'vitest';
import {
  COMBO_HEAT_DECAY,
  COMBO_HEAT_RISE,
  COMBO_INTENSITY_CAPS,
  COMBO_INTENSITY_TABLE,
  COMBO_MAX_TIER,
  COMBO_NUMERIC_KEYS,
  COMBO_TIER_LABELS,
  COMBO_TIER_MIN_HITS,
  comboHitstopBonus,
  comboTier,
  comboTierProgress,
  createComboIntensity,
  getComboIntensity,
  isComboTierEntry,
  sampleComboIntensity,
  shouldComboImpactFlash,
  stepComboHeat,
  superComboHits,
} from './comboIntensity';

describe('combo tier boundaries', () => {
  it('maps hit counts to tiers 0..4 at exactly 3 / 6 / 10 / 15 hits', () => {
    const expected: Array<[number, number]> = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 1],
      [5, 1],
      [6, 2],
      [9, 2],
      [10, 3],
      [14, 3],
      [15, 4],
      [16, 4],
      [42, 4],
      [999, 4],
    ];
    for (const [hits, tier] of expected) expect(comboTier(hits), `${hits} hits`).toBe(tier);
    expect(COMBO_TIER_MIN_HITS).toEqual([0, 3, 6, 10, 15]);
  });

  it('never decreases as the combo grows and is capped at tier 4', () => {
    let prev = 0;
    for (let h = 0; h <= 60; h++) {
      const t = comboTier(h);
      expect(t).toBeGreaterThanOrEqual(prev);
      expect(t).toBeLessThanOrEqual(COMBO_MAX_TIER);
      prev = t;
    }
  });

  it('treats garbage inputs as no combo', () => {
    for (const bad of [-5, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(comboTier(bad)).toBe(0);
      expect(getComboIntensity(bad)).toBe(COMBO_INTENSITY_TABLE[0]);
    }
    expect(comboTier(Number.POSITIVE_INFINITY)).toBe(0);
    expect(comboTier(10.9)).toBe(3);
  });

  it('labels the tiers HEATED / BLAZING / OVERDRIVE / MAX!', () => {
    expect(getComboIntensity(2).label).toBe('');
    expect(getComboIntensity(4).label).toBe('HEATED');
    expect(getComboIntensity(7).label).toBe('BLAZING');
    expect(getComboIntensity(12).label).toBe('OVERDRIVE');
    expect(getComboIntensity(20).label).toBe('MAX!');
    expect(COMBO_TIER_LABELS.length).toBe(5);
  });

  it('flags tier entries exactly at the thresholds', () => {
    const entries = [];
    for (let h = 0; h <= 30; h++) if (isComboTierEntry(h)) entries.push(h);
    expect(entries).toEqual([3, 6, 10, 15]);
  });

  it('reports progress toward the next tier', () => {
    expect(comboTierProgress(3)).toBe(0);
    expect(comboTierProgress(4)).toBeCloseTo(1 / 3, 9);
    expect(comboTierProgress(9)).toBeCloseTo(3 / 4, 9);
    expect(comboTierProgress(15)).toBe(1);
    expect(comboTierProgress(80)).toBe(1);
    for (let h = 0; h <= 30; h++) {
      const p = comboTierProgress(h);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
});

describe('combo intensity table', () => {
  it('defines exactly one frozen entry per tier, indexed by tier', () => {
    expect(COMBO_INTENSITY_TABLE.length).toBe(5);
    COMBO_INTENSITY_TABLE.forEach((e, i) => {
      expect(e.tier).toBe(i);
      expect(Object.isFrozen(e)).toBe(true);
      expect(e.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(e.secondaryColor).toMatch(/^#[0-9a-f]{6}$/i);
    });
  });

  it('escalates every intensity metric monotonically from tier to tier', () => {
    for (const k of COMBO_NUMERIC_KEYS) {
      for (let t = 1; t <= COMBO_MAX_TIER; t++) {
        expect(COMBO_INTENSITY_TABLE[t][k], `${k} @ tier ${t}`).toBeGreaterThanOrEqual(
          COMBO_INTENSITY_TABLE[t - 1][k],
        );
      }
      // Every channel actually escalates across the full range.
      expect(COMBO_INTENSITY_TABLE[4][k], k).toBeGreaterThan(COMBO_INTENSITY_TABLE[0][k]);
    }
  });

  it('strictly escalates the core visual channels at every tier step', () => {
    const strict = [
      'sparkScale',
      'shockwaveScale',
      'trailIntensity',
      'auraAlpha',
      'vignetteDarken',
      'heatTintAlpha',
      'cameraPunchZoom',
      'shakeMultiplier',
      'superVfxScale',
      'superParticleMultiplier',
      'superFinisherBoost',
      'comboBadgeScale',
      'glowTier',
    ] as const;
    for (const k of strict) {
      for (let t = 1; t <= COMBO_MAX_TIER; t++) {
        expect(COMBO_INTENSITY_TABLE[t][k], `${k} @ tier ${t}`).toBeGreaterThan(COMBO_INTENSITY_TABLE[t - 1][k]);
      }
    }
  });

  it('is a neutral no-op at tier 0', () => {
    const base = COMBO_INTENSITY_TABLE[0];
    for (const k of [
      'sparkScale',
      'shockwaveScale',
      'shakeMultiplier',
      'superVfxScale',
      'superParticleMultiplier',
      'superFinisherBoost',
      'comboBadgeScale',
    ] as const) {
      expect(base[k]).toBe(1);
    }
    for (const k of [
      'trailIntensity',
      'afterimageCount',
      'auraAlpha',
      'speedlineAlpha',
      'vignetteDarken',
      'heatTintAlpha',
      'cameraPunchZoom',
      'impactFlashChance',
      'impactFlashDuration',
      'hitstopBonus',
    ] as const) {
      expect(base[k]).toBe(0);
    }
  });

  it('stays within hard caps so GODLIKE stays readable, fair and fast', () => {
    const C = COMBO_INTENSITY_CAPS;
    for (const e of COMBO_INTENSITY_TABLE) {
      expect(e.sparkScale).toBeLessThanOrEqual(C.sparkScale);
      expect(e.shockwaveScale).toBeLessThanOrEqual(C.shockwaveScale);
      expect(e.afterimageCount).toBeLessThanOrEqual(C.afterimageCount);
      expect(Number.isInteger(e.afterimageCount)).toBe(true);
      expect(Number.isInteger(e.shockwaveRings)).toBe(true);
      expect(Number.isInteger(e.hitstopBonus)).toBe(true);
      for (const a of [e.auraAlpha, e.speedlineAlpha, e.vignetteDarken, e.heatTintAlpha, e.trailIntensity * C.alpha]) {
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThanOrEqual(C.alpha);
      }
      expect(e.impactFlashChance).toBeLessThanOrEqual(1);
      expect(e.cameraPunchZoom).toBeLessThanOrEqual(C.cameraPunchZoom);
      expect(e.shakeMultiplier).toBeLessThanOrEqual(C.shakeMultiplier);
      expect(e.impactFlashDuration).toBeLessThanOrEqual(C.impactFlashDuration);
      expect(e.superVfxScale).toBeLessThanOrEqual(C.superVfxScale);
      expect(e.superParticleMultiplier).toBeLessThanOrEqual(C.superParticleMultiplier);
      expect(e.superFinisherBoost).toBeLessThanOrEqual(C.superFinisherBoost);
      expect(e.comboBadgeScale).toBeLessThanOrEqual(C.comboBadgeScale);
      expect(e.hitstopBonus).toBeLessThanOrEqual(C.hitstopBonus);
      expect(e.glowTier).toBe(e.tier);
    }
  });

  it('only allows manga impact frames at OVERDRIVE and GODLIKE', () => {
    for (let t = 0; t <= 2; t++) {
      expect(COMBO_INTENSITY_TABLE[t].impactFlashChance).toBe(0);
      expect(COMBO_INTENSITY_TABLE[t].impactFlashDuration).toBe(0);
    }
    for (let t = 3; t <= 4; t++) {
      expect(COMBO_INTENSITY_TABLE[t].impactFlashChance).toBeGreaterThan(0);
      expect(COMBO_INTENSITY_TABLE[t].impactFlashDuration).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('combo hitstop & impact frames', () => {
  it('adds only a small symmetric hitstop bonus at OVERDRIVE / GODLIKE', () => {
    for (let h = 0; h < 10; h++) expect(comboHitstopBonus(h)).toBe(0);
    for (let h = 10; h < 15; h++) expect(comboHitstopBonus(h)).toBe(1);
    for (let h = 15; h < 40; h++) expect(comboHitstopBonus(h)).toBe(2);
  });

  it('triggers impact frames deterministically: always on tier entry, never below tier 3', () => {
    for (let h = 0; h < 10; h++) expect(shouldComboImpactFlash(h)).toBe(false);
    expect(shouldComboImpactFlash(10)).toBe(true);
    expect(shouldComboImpactFlash(15)).toBe(true);
    for (let h = 0; h < 60; h++) expect(shouldComboImpactFlash(h)).toBe(shouldComboImpactFlash(h));
  });

  it('fires impact frames on a fraction of OVERDRIVE hits and more often at GODLIKE', () => {
    let over = 0;
    for (let h = 11; h < 15; h++) if (shouldComboImpactFlash(h)) over++;
    let god = 0;
    for (let h = 16; h < 116; h++) if (shouldComboImpactFlash(h)) god++;
    // Not every hit (keeps the flashes punchy rather than strobing) ...
    expect(over).toBeLessThan(4);
    expect(god).toBeLessThan(100);
    // ... but GODLIKE flashes regularly.
    expect(god).toBeGreaterThan(40);
  });
});

describe('super combo scaling', () => {
  it('drives super VFX from the longer of the chained combo and the live super combo', () => {
    expect(superComboHits(0, 0)).toBe(0);
    expect(superComboHits(12, 2)).toBe(12);
    expect(superComboHits(3, 17)).toBe(17);
    expect(superComboHits(-4, Number.NaN)).toBe(0);
  });

  it('scales super size, particle density and finisher impact up with the combo', () => {
    const raw = getComboIntensity(superComboHits(0, 1));
    const chained = getComboIntensity(superComboHits(9, 1));
    const godlike = getComboIntensity(superComboHits(9, 18));
    expect(raw.superVfxScale).toBe(1);
    expect(chained.superVfxScale).toBeGreaterThan(raw.superVfxScale);
    expect(godlike.superVfxScale).toBeGreaterThan(chained.superVfxScale);
    expect(godlike.superParticleMultiplier).toBeGreaterThan(chained.superParticleMultiplier);
    expect(godlike.superFinisherBoost).toBeGreaterThan(chained.superFinisherBoost);
    // Particle multipliers always produce whole, bounded particle counts.
    for (const e of COMBO_INTENSITY_TABLE) {
      const count = Math.round(16 * e.superParticleMultiplier);
      expect(count).toBeGreaterThanOrEqual(16);
      expect(count).toBeLessThanOrEqual(32);
    }
  });
});

describe('continuous heat sampling', () => {
  it('matches the tier table exactly at integer levels', () => {
    const out = createComboIntensity();
    for (let t = 0; t <= COMBO_MAX_TIER; t++) {
      sampleComboIntensity(t, out);
      const e = COMBO_INTENSITY_TABLE[t];
      expect(out.tier).toBe(t);
      for (const k of COMBO_NUMERIC_KEYS) expect(out[k]).toBeCloseTo(e[k], 9);
      expect(out.primaryColor).toBe(e.primaryColor);
    }
  });

  it('interpolates monotonically between tiers and clamps out-of-range levels', () => {
    const out = createComboIntensity();
    const prev: Record<string, number> = {};
    for (let l = 0; l <= 4.0001; l += 0.05) {
      sampleComboIntensity(l, out);
      for (const k of COMBO_NUMERIC_KEYS) {
        if (k in prev) expect(out[k]).toBeGreaterThanOrEqual(prev[k] - 1e-9);
        prev[k] = out[k];
      }
    }
    sampleComboIntensity(-3, out);
    expect(out.sparkScale).toBe(1);
    sampleComboIntensity(99, out);
    expect(out.sparkScale).toBe(COMBO_INTENSITY_TABLE[4].sparkScale);
    sampleComboIntensity(Number.NaN, out);
    expect(out.tier).toBe(0);
  });

  it('reuses the output object (no allocation) and never mutates the frozen table', () => {
    const out = createComboIntensity();
    expect(out).not.toBe(COMBO_INTENSITY_TABLE[0]);
    expect(sampleComboIntensity(2.5, out)).toBe(out);
    expect(COMBO_INTENSITY_TABLE[2].sparkScale).toBe(1.36);
  });

  it('heats up fast and cools down slowly, converging exactly on the target tier', () => {
    expect(stepComboHeat(0, 4)).toBeCloseTo(COMBO_HEAT_RISE, 9);
    expect(stepComboHeat(4, 0)).toBeCloseTo(4 - COMBO_HEAT_DECAY, 9);
    expect(COMBO_HEAT_RISE).toBeGreaterThan(COMBO_HEAT_DECAY);
    let h = 0;
    let rise = 0;
    while (h < 4) {
      h = stepComboHeat(h, 4);
      rise++;
    }
    expect(h).toBe(4);
    let fall = 0;
    while (h > 0) {
      h = stepComboHeat(h, 0);
      fall++;
    }
    expect(h).toBe(0);
    expect(fall).toBeGreaterThan(rise * 4);
    expect(stepComboHeat(2, 2)).toBe(2);
    expect(stepComboHeat(Number.NaN, 1)).toBeCloseTo(COMBO_HEAT_RISE, 9);
    expect(stepComboHeat(9, 9)).toBe(4);
  });
});
