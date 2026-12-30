import { describe, expect, it } from 'vitest';
import {
  CHARACTER_SELECT_LAYOUT_VIEWPORTS,
  compactLandscapeFighterNameBudget,
  compactLandscapeStageNameBudget,
  desktopStageNameBudget,
  estimateDisplayTextWidth,
  isCompactLandscapeCharacterSelect,
  rosterFighterNames,
  stagePickerTileNames,
} from './characterSelectLayout';

describe('Character Select phone and desktop name layout', () => {
  it('keeps every stage picker label inside the compact landscape pill budget', () => {
    for (const viewport of CHARACTER_SELECT_LAYOUT_VIEWPORTS) {
      if (!isCompactLandscapeCharacterSelect(viewport.width, viewport.height)) continue;
      const budget = compactLandscapeStageNameBudget(viewport.width);
      for (const name of stagePickerTileNames()) {
        expect(
          estimateDisplayTextWidth(name, budget.fontPx),
          `${name} at ${viewport.width}x${viewport.height}`,
        ).toBeLessThanOrEqual(budget.nameWidth);
      }
    }
  });

  it('keeps every fighter roster name inside the compact landscape card budget', () => {
    for (const viewport of CHARACTER_SELECT_LAYOUT_VIEWPORTS) {
      if (!isCompactLandscapeCharacterSelect(viewport.width, viewport.height)) continue;
      const budget = compactLandscapeFighterNameBudget(viewport.width);
      for (const name of rosterFighterNames()) {
        expect(
          estimateDisplayTextWidth(name, budget.fontPx),
          `${name} at ${viewport.width}x${viewport.height}`,
        ).toBeLessThanOrEqual(budget.nameWidth);
      }
    }
  });

  it('keeps every stage picker label inside the desktop pill budget', () => {
    for (const viewport of CHARACTER_SELECT_LAYOUT_VIEWPORTS) {
      if (isCompactLandscapeCharacterSelect(viewport.width, viewport.height)) continue;
      const budget = desktopStageNameBudget(viewport.width);
      for (const name of stagePickerTileNames()) {
        expect(
          estimateDisplayTextWidth(name, budget.fontPx),
          `${name} at ${viewport.width}x${viewport.height}`,
        ).toBeLessThanOrEqual(budget.nameWidth);
      }
    }
  });
});
