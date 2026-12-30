import { describe, expect, it } from 'vitest';
import { getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import {
  getFighterPalette,
  PALETTE_ORDER,
  resolveMatchPalettes,
  type PaletteId,
} from '../engine/palettes';
import type { FighterId } from '../engine/types';
import { getEndingUnlockInfo } from './arcadeEnding';
import {
  getMasteryProgressCaption,
  getPaletteAccent,
  getRosterMasteryBadge,
  renderPaletteRow,
  resolveFighterPaletteChoice,
  type UiConfigSnapshot,
} from './hud';
import { getVsSideText } from './vsSplash';

function makeSelectConfig(
  fighterId: FighterId,
  clears: number,
  worn: PaletteId,
): UiConfigSnapshot {
  const clearCounts: Partial<Record<FighterId, number>> = { [fighterId]: clears };
  return {
    screen: 'select',
    mode: 'arcade',
    difficulty: 'normal',
    p1Fighter: fighterId,
    p2Fighter: 'yumi',
    activeSelectSlot: 0,
    arcadePreviewOpponent: 'yumi',
    arcadeLadderCount: 9,
    stageId: 'shibuya_skyrail',
    stageLocked: true,
    arcadeStage: 1,
    arcadeTotalStages: 9,
    isFinalBossStage: false,
    isNextStageFinalBoss: false,
    canAdvanceArcade: false,
    preloadReady: true,
    preloadLoaded: 1,
    preloadTotal: 1,
    layout: 'standard',
    sfxEnabled: true,
    bgmEnabled: true,
    touchUiEnabled: false,
    controlsCollapsed: false,
    gamepadConnectedCount: 0,
    debugHitboxes: false,
    dummyGuardMode: 'off',
    showFrameData: true,
    showInputHistory: true,
    showComboTrials: true,
    showMoveList: false,
    moveListTab: 0,
    moveListFighter: fighterId,
    showMatchEndModal: false,
    matchEndTitle: '',
    matchEndSubtitle: '',
    palettes: [worn, 'default'],
    clearedFighters: clears > 0 ? [fighterId] : [],
    clearCounts,
    bestClearTimes: {},
    portraitSrc: (id, pal) => `portrait://${id}/${pal}`,
    winQuote: null,
    survivalBest: 0,
    survival: null,
  };
}

describe('5-tier Character Select palette picker & mastery badges', () => {
  it('renders 5 tiers with locked indicators and progress caption at 0, 2, 3, 5, and 10 clears', () => {
    const kael = getFighterDef('kael');

    const html0 = renderPaletteRow(kael, 0, makeSelectConfig('kael', 0, 'default'));
    expect(html0).toContain('data-cs-palette="default"');
    expect(html0).toContain('data-cs-palette="ex"');
    expect(html0).toContain('data-cs-palette="overdrive"');
    expect(html0).toContain('data-cs-palette="apex"');
    expect(html0).toContain('data-cs-palette="gold"');
    expect(html0).toContain('0/1 CLEARS → EX');
    expect((html0.match(/data-cs-palette-locked="true"/g) ?? []).length).toBe(4);
    expect(html0).toContain('🔒</span>1');
    expect(html0).toContain('🔒</span>3');
    expect(html0).toContain('🔒</span>5');
    expect(html0).toContain('🔒</span>10');

    const html2 = renderPaletteRow(kael, 0, makeSelectConfig('kael', 2, 'ex'));
    expect((html2.match(/data-cs-palette-locked="true"/g) ?? []).length).toBe(3);
    expect(html2).toContain('AZURE FLAME');
    expect(html2).toContain('2/3 CLEARS → OVERDRIVE');

    const html3 = renderPaletteRow(kael, 0, makeSelectConfig('kael', 3, 'overdrive'));
    expect((html3.match(/data-cs-palette-locked="true"/g) ?? []).length).toBe(2);
    expect(html3).toContain(getFighterPalette('kael', 'overdrive').name);
    expect(html3).toContain('3/5 CLEARS → APEX');
    for (const color of getFighterPalette('kael', 'overdrive').swatch) {
      expect(html3).toContain(color);
    }

    const html5 = renderPaletteRow(kael, 0, makeSelectConfig('kael', 5, 'apex'));
    expect((html5.match(/data-cs-palette-locked="true"/g) ?? []).length).toBe(1);
    expect(html5).toContain(getFighterPalette('kael', 'apex').name);
    expect(html5).toContain('5/10 CLEARS → GOLD');

    const html10 = renderPaletteRow(kael, 0, makeSelectConfig('kael', 10, 'gold'));
    expect(html10).not.toContain('data-cs-palette-locked="true"');
    expect(html10).toContain(getFighterPalette('kael', 'gold').name);
    expect(html10).toContain('★10 MASTERED');
  });

  it('produces roster mastery badges for 0, 1, 3, 5, and 10+ clears', () => {
    expect(getRosterMasteryBadge(0)).toBeNull();
    expect(getRosterMasteryBadge(1)).toEqual({ text: '★1', tier: 'ex' });
    expect(getRosterMasteryBadge(2)).toEqual({ text: '★1', tier: 'ex' });
    expect(getRosterMasteryBadge(3)).toEqual({ text: '★3', tier: 'overdrive' });
    expect(getRosterMasteryBadge(5)).toEqual({ text: '★5', tier: 'apex' });
    expect(getRosterMasteryBadge(10)).toEqual({ text: '♛ ★10', tier: 'gold' });
    expect(getRosterMasteryBadge(15)).toEqual({ text: '♛ ★10', tier: 'gold' });
  });

  it('formats mastery progress captions cleanly', () => {
    expect(getMasteryProgressCaption(0)).toEqual({ text: '0/1 CLEARS → EX', mastered: false });
    expect(getMasteryProgressCaption(2)).toEqual({ text: '2/3 CLEARS → OVERDRIVE', mastered: false });
    expect(getMasteryProgressCaption(4)).toEqual({ text: '4/5 CLEARS → APEX', mastered: false });
    expect(getMasteryProgressCaption(9)).toEqual({ text: '9/10 CLEARS → GOLD', mastered: false });
    expect(getMasteryProgressCaption(10)).toEqual({ text: '★10 MASTERED', mastered: true });
  });

  it('never equips a locked tier when switching fighters or reading preferences', () => {
    // 0 clears: even if slot prefers gold, falls back to default
    expect(resolveFighterPaletteChoice(0, undefined, 'gold')).toBe('default');
    expect(resolveFighterPaletteChoice(0, 'apex', 'gold')).toBe('default');

    // 3 clears: slot preference 'gold' is locked -> falls back to highest unlocked ('overdrive')
    expect(resolveFighterPaletteChoice(3, undefined, 'gold')).toBe('overdrive');
    // 3 clears: explicit per-fighter unlocked choice 'ex' is preserved
    expect(resolveFighterPaletteChoice(3, 'ex', 'gold')).toBe('ex');
    // 5 clears: explicit per-fighter 'default' is preserved
    expect(resolveFighterPaletteChoice(5, 'default', 'apex')).toBe('default');
    // 10 clears: 'gold' is unlocked and honored
    expect(resolveFighterPaletteChoice(10, undefined, 'gold')).toBe('gold');
  });

  it('returns tier-specific accents for all 5 tiers across the roster', () => {
    for (const id of ROSTER_ORDER) {
      const def = getFighterDef(id);
      expect(getPaletteAccent(def, 'default')).toBe(def.accentColor);
      for (const tier of PALETTE_ORDER.slice(1)) {
        expect(getPaletteAccent(def, tier)).toBe(getFighterPalette(id, tier).accentColor);
      }
    }
  });
});

describe('VS Splash & Arcade Ending mastery upgrades', () => {
  it('formats VS Splash palette labels, accents, and 3/5/10 mastery badges', () => {
    const defSide = getVsSideText('kael', 'default', 0);
    expect(defSide.paletteLabel).toBe('DEFAULT COLORS');
    expect(defSide.masteryBadge).toBe('');

    const t3Side = getVsSideText('kael', 'overdrive', 3);
    expect(t3Side.paletteLabel).toContain('CRIMSON VANGUARD');
    expect(t3Side.accentColor).toBe(getFighterPalette('kael', 'overdrive').accentColor);
    expect(t3Side.masteryBadge).toBe('★3 OVERDRIVE');

    const t5Side = getVsSideText('yumi', 'apex', 5);
    expect(t5Side.paletteLabel).toContain(getFighterPalette('yumi', 'apex').name);
    expect(t5Side.masteryBadge).toBe('★5 APEX');

    const goldSide = getVsSideText('kurogane', 'gold', 10);
    expect(goldSide.paletteLabel).toContain(getFighterPalette('kurogane', 'gold').name);
    expect(goldSide.masteryBadge).toBe('♛ ★10 LEGEND');
  });

  it('builds Arcade Ending celebration info for 1, 3, 5, and 10 clear unlocks', () => {
    expect(getEndingUnlockInfo('kael', null)).toBeNull();
    expect(getEndingUnlockInfo('kael', 'default')).toBeNull();

    const ex = getEndingUnlockInfo('kael', 'ex');
    expect(ex?.tierBadge).toContain('★1');
    expect(ex?.headline).toContain('AZURE FLAME');

    const t3 = getEndingUnlockInfo('kael', 'overdrive');
    expect(t3?.tierBadge).toContain('★3');
    expect(t3?.headline).toContain(getFighterPalette('kael', 'overdrive').name);

    const t5 = getEndingUnlockInfo('kael', 'apex');
    expect(t5?.tierBadge).toContain('★5');
    expect(t5?.headline).toContain(getFighterPalette('kael', 'apex').name);

    const gold = getEndingUnlockInfo('kael', 'gold');
    expect(gold?.tierBadge).toContain('★10');
    expect(gold?.headline).toContain(getFighterPalette('kael', 'gold').name);
  });

  it('resolves mirror matches across all 5 PaletteId values without duplicates', () => {
    for (const tier of PALETTE_ORDER) {
      const [p1, p2] = resolveMatchPalettes('kael', 'kael', tier, tier);
      expect(p1).toBe(tier);
      expect(p2).not.toBe(p1);
    }
  });
});
