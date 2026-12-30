import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import {
  applyExPalette,
  applyGoldPalette,
  applyPaletteToImageData,
  applyPaletteToRgba,
  EX_PALETTES,
  FIGHTER_PALETTES,
  getFighterPalette,
  getPaletteVisualTier,
  MASTERY_TIERS,
  PALETTE_ORDER,
  remapPixelRgba,
  resolveMatchPalettes,
  type PaletteId,
} from './palettes';
import type { FighterId } from './types';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Representative garment/energy RGB sample per fighter that every recolor tier targets. */
const FIGHTER_KEY_PIXELS: Record<FighterId, readonly [number, number, number]> = {
  kael: [235, 195, 30], // yellow/amber jacket (hue ~50)
  yumi: [25, 210, 235], // cyan cyber trim (hue ~187)
  gaius: [215, 45, 58], // crimson armor (hue ~355)
  nyx: [180, 65, 235], // vivid violet outfit (hue ~280)
  kage: [28, 220, 128], // emerald accent (hue ~151)
  raja: [215, 40, 55], // crimson wraps (hue ~355)
  volt: [30, 220, 195], // teal energy (hue ~172)
  hana: [120, 195, 245], // frost ice robes (hue ~204)
  rexx: [235, 185, 40], // solar gold trim (hue ~45)
  kurogane: [220, 35, 60], // crimson armor plates (hue ~352)
};

function lumaOf([r, g, b]: readonly [number, number, number, number]): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('palette metadata and tier mapping', () => {
  it('defines PALETTE_ORDER and visual tiers for all five mastery tiers', () => {
    expect(PALETTE_ORDER).toEqual(['default', 'ex', 'overdrive', 'apex', 'gold']);
    expect(getPaletteVisualTier('default')).toBe(0);
    expect(getPaletteVisualTier('ex')).toBe(1);
    expect(getPaletteVisualTier('overdrive')).toBe(3);
    expect(getPaletteVisualTier('apex')).toBe(5);
    expect(getPaletteVisualTier('gold')).toBe(10);

    const expectedShortLabels: Record<PaletteId, string> = {
      default: 'DEF',
      ex: 'EX',
      overdrive: 'T3',
      apex: 'T5',
      gold: 'GOLD',
    };
    const expectedClears: Record<PaletteId, number> = {
      default: 0,
      ex: 1,
      overdrive: 3,
      apex: 5,
      gold: 10,
    };

    for (const paletteId of PALETTE_ORDER) {
      const tier = MASTERY_TIERS[paletteId];
      expect(tier.id).toBe(paletteId);
      expect(tier.shortLabel).toBe(expectedShortLabels[paletteId]);
      expect(tier.requiredClears).toBe(expectedClears[paletteId]);
      expect(tier.accentColor).toMatch(HEX_COLOR);
      expect(tier.secondaryColor).toMatch(HEX_COLOR);
      expect(tier.swatch).toHaveLength(3);
    }
  });

  it('provides complete, distinct metadata for all 10 fighters across every tier', () => {
    expect(ROSTER_ORDER).toHaveLength(10);

    for (const fighterId of ROSTER_ORDER) {
      const seenNames = new Set<string>();
      for (const paletteId of PALETTE_ORDER) {
        const meta = getFighterPalette(fighterId, paletteId);
        expect(meta).toEqual(FIGHTER_PALETTES[fighterId][paletteId]);
        expect(meta.id).toBe(paletteId);
        expect(meta.name.trim().length).toBeGreaterThan(2);
        expect(seenNames.has(meta.name)).toBe(false);
        seenNames.add(meta.name);
        expect(meta.shortLabel).toBe(MASTERY_TIERS[paletteId].shortLabel);
        expect(meta.requiredClears).toBe(getPaletteVisualTier(paletteId));
        expect(meta.accentColor).toMatch(HEX_COLOR);
        expect(meta.secondaryColor).toMatch(HEX_COLOR);
        expect(meta.swatch).toHaveLength(3);
        for (const color of meta.swatch) {
          expect(color).toMatch(HEX_COLOR);
        }
      }

      // Backward-compatible EX_PALETTES stays aligned with getFighterPalette(..., 'ex').
      const exLegacy = EX_PALETTES[fighterId];
      const exMeta = getFighterPalette(fighterId, 'ex');
      expect(exLegacy.name).toBe(exMeta.name);
      expect(exLegacy.accentColor).toBe(exMeta.accentColor);
      expect(exLegacy.secondaryColor).toBe(exMeta.secondaryColor);
      expect(exLegacy.swatch).toEqual(exMeta.swatch);
    }
  });
});

describe('fighter recolor plans (EX, Overdrive, Apex, Gold)', () => {
  it('recolors every fighter across ex, overdrive, apex, and gold while preserving alpha', () => {
    const activeTiers: readonly PaletteId[] = ['ex', 'overdrive', 'apex', 'gold'];

    for (const fighterId of ROSTER_ORDER) {
      const [kr, kg, kb] = FIGHTER_KEY_PIXELS[fighterId];
      expect(remapPixelRgba(fighterId, 'default', kr, kg, kb, 255)).toEqual([kr, kg, kb, 255]);

      const outputs = new Map<PaletteId, [number, number, number, number]>();
      for (const tier of activeTiers) {
        const mapped = remapPixelRgba(fighterId, tier, kr, kg, kb, 210);
        expect(mapped[3]).toBe(210);
        // Must meaningfully shift the fighter's signature color away from default.
        const dist = Math.abs(mapped[0] - kr) + Math.abs(mapped[1] - kg) + Math.abs(mapped[2] - kb);
        expect(dist, `${fighterId} ${tier} should transform signature pixel`).toBeGreaterThan(25);
        outputs.set(tier, mapped);

        // Transparent pixels remain untouched.
        expect(remapPixelRgba(fighterId, tier, kr, kg, kb, 0)).toEqual([kr, kg, kb, 0]);
      }

      // EX, Overdrive, Apex, and Gold should each yield a distinct pixel color.
      for (let i = 0; i < activeTiers.length; i += 1) {
        for (let j = i + 1; j < activeTiers.length; j += 1) {
          const a = outputs.get(activeTiers[i])!;
          const b = outputs.get(activeTiers[j])!;
          const diff = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
          expect(
            diff,
            `${fighterId} ${activeTiers[i]} vs ${activeTiers[j]} should look distinct`,
          ).toBeGreaterThan(15);
        }
      }
    }
  });

  it('preserves natural skin tones for human fighters on overdrive and apex tiers', () => {
    // Warm natural skin sample (hue ~24 deg, mid-high lightness, moderate chroma).
    const skin: readonly [number, number, number] = [222, 168, 134];
    const humanFighters = ROSTER_ORDER.filter((id) => id !== 'kurogane');

    for (const fighterId of humanFighters) {
      for (const tier of ['overdrive', 'apex'] as const) {
        const out = remapPixelRgba(fighterId, tier, skin[0], skin[1], skin[2], 255);
        const drift =
          Math.abs(out[0] - skin[0]) + Math.abs(out[1] - skin[1]) + Math.abs(out[2] - skin[2]);
        expect(drift, `${fighterId} ${tier} should preserve skin tone`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('keeps applyExPalette identical to applyPaletteToRgba for ex', () => {
    for (const fighterId of ROSTER_ORDER) {
      const [kr, kg, kb] = FIGHTER_KEY_PIXELS[fighterId];
      const legacyBuf = new Uint8ClampedArray([kr, kg, kb, 255, 10, 10, 10, 0]);
      const unifiedBuf = new Uint8ClampedArray(legacyBuf);
      applyExPalette(fighterId, legacyBuf);
      applyPaletteToRgba(fighterId, 'ex', unifiedBuf);
      expect(Array.from(legacyBuf)).toEqual(Array.from(unifiedBuf));
    }
  });
});

describe('24K forged metallic gold remapper', () => {
  it('maps outline, dark shadow, midtone, and highlight RGBA pixels to multi-stop metallic gold', () => {
    const pixels = new Uint8ClampedArray([
      8, 8, 8, 255,       // pixel 0: crisp dark outline
      38, 34, 42, 255,    // pixel 1: deep shadow
      128, 128, 128, 180, // pixel 2: midtone (semi-transparent)
      238, 238, 238, 255, // pixel 3: bright specular highlight
      200, 80, 40, 0,     // pixel 4: fully transparent
    ]);

    const imageData = applyPaletteToImageData('kael', 'gold', {
      data: pixels,
      width: 5,
      height: 1,
    });

    const outline: [number, number, number, number] = [
      imageData.data[0],
      imageData.data[1],
      imageData.data[2],
      imageData.data[3],
    ];
    const shadow: [number, number, number, number] = [
      imageData.data[4],
      imageData.data[5],
      imageData.data[6],
      imageData.data[7],
    ];
    const midtone: [number, number, number, number] = [
      imageData.data[8],
      imageData.data[9],
      imageData.data[10],
      imageData.data[11],
    ];
    const highlight: [number, number, number, number] = [
      imageData.data[12],
      imageData.data[13],
      imageData.data[14],
      imageData.data[15],
    ];
    const transparent: [number, number, number, number] = [
      imageData.data[16],
      imageData.data[17],
      imageData.data[18],
      imageData.data[19],
    ];

    // Alpha is strictly preserved for every pixel.
    expect(outline[3]).toBe(255);
    expect(shadow[3]).toBe(255);
    expect(midtone[3]).toBe(180);
    expect(highlight[3]).toBe(255);
    expect(transparent).toEqual([200, 80, 40, 0]);

    // Outlines stay crisp dark ink.
    expect(outline[0]).toBeLessThan(20);
    expect(outline[1]).toBeLessThan(15);
    expect(outline[2]).toBeLessThan(10);

    // Shadows, midtones, and highlights follow warm gold channel ordering (R > G > B).
    for (const px of [shadow, midtone, highlight]) {
      expect(px[0]).toBeGreaterThan(px[1]);
      expect(px[1]).toBeGreaterThan(px[2]);
    }

    // Dark shadow is deep bronze, not blown-out yellow.
    expect(shadow[0]).toBeGreaterThan(20);
    expect(shadow[0]).toBeLessThan(85);
    expect(shadow[2]).toBeLessThan(25);

    // Midtone is rich burnished 24K gold (warm high R, rich golden G, low B).
    expect(midtone[0]).toBeGreaterThanOrEqual(170);
    expect(midtone[1]).toBeGreaterThanOrEqual(120);
    expect(midtone[1]).toBeLessThanOrEqual(175);
    expect(midtone[2]).toBeLessThan(60);

    // Highlight is bright champagne specular (elevated blue vs flat saturated yellow).
    expect(highlight[0]).toBeGreaterThanOrEqual(248);
    expect(highlight[1]).toBeGreaterThanOrEqual(230);
    expect(highlight[2]).toBeGreaterThanOrEqual(150);
    expect(highlight[2] - midtone[2]).toBeGreaterThan(100);

    // Strict multi-stop tonal progression: outline < shadow < midtone < highlight.
    expect(lumaOf(outline)).toBeLessThan(lumaOf(shadow));
    expect(lumaOf(shadow)).toBeLessThan(lumaOf(midtone));
    expect(lumaOf(midtone)).toBeLessThan(lumaOf(highlight));
  });

  it('supports calling applyGoldPalette directly without a fighterId', () => {
    const rgba = new Uint8ClampedArray([
      40, 40, 40, 255,
      140, 140, 140, 255,
      240, 240, 240, 128,
    ]);
    applyGoldPalette(rgba);
    // Deep bronze -> burnished gold -> champagne highlight, alpha intact.
    expect(rgba[0]).toBeGreaterThan(rgba[1]);
    expect(rgba[4]).toBeGreaterThan(rgba[0]);
    expect(rgba[8]).toBeGreaterThan(rgba[4]);
    expect(rgba[10]).toBeGreaterThan(150);
    expect(rgba[11]).toBe(128);
  });
});

describe('resolveMatchPalettes compatibility', () => {
  it('preserves boolean caller behavior and supports explicit mastery PaletteId choices', () => {
    expect(resolveMatchPalettes('kael', 'yumi', false, false)).toEqual(['default', 'default']);
    expect(resolveMatchPalettes('kael', 'yumi', true, false)).toEqual(['ex', 'default']);
    expect(resolveMatchPalettes('kael', 'kael', false, false)).toEqual(['default', 'ex']);
    expect(resolveMatchPalettes('kael', 'kael', true, true)).toEqual(['ex', 'default']);

    expect(resolveMatchPalettes('kael', 'yumi', 'gold', 'apex')).toEqual(['gold', 'apex']);
    expect(resolveMatchPalettes('kael', 'kael', 'gold', 'gold')).toEqual(['gold', 'default']);
    expect(resolveMatchPalettes('kael', 'kael', 'gold', 'overdrive')).toEqual(['gold', 'overdrive']);
  });
});
