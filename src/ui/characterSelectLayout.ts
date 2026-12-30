import { getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import { STAGE_LIST } from '../engine/stages';

export const CHARACTER_SELECT_LAYOUT_VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 932, height: 430 },
  { width: 1024, height: 471 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

/** Wider than Impact so names still fit when a fallback sans font is used. */
const DISPLAY_EM_WIDTH = 0.64;

export function stagePickerTileName(stage: { tileName?: string; shortName: string }): string {
  return stage.tileName ?? stage.shortName;
}

export function rosterFighterNames(): string[] {
  return ROSTER_ORDER.map((id) => getFighterDef(id).name);
}

export function stagePickerTileNames(): string[] {
  return STAGE_LIST.map((stage) => stagePickerTileName(stage));
}

export function estimateDisplayTextWidth(text: string, fontPx: number): number {
  return text.length * fontPx * DISPLAY_EM_WIDTH;
}

export function isCompactLandscapeCharacterSelect(width: number, height: number): boolean {
  return width > height && height <= 500;
}

export function compactLandscapeStageNameBudget(viewportWidth: number): {
  fontPx: number;
  nameWidth: number;
} {
  const narrow = viewportWidth <= 900;
  const shellPadX = 20;
  const stageLabel = 54;
  const fightCta = narrow ? 128 : 150;
  const barChrome = 24;
  const gridGaps = 12;
  const inner = viewportWidth - shellPadX - stageLabel - fightCta - barChrome;
  const pill = (inner - gridGaps) / 5;
  const thumb = narrow ? 16 : 20;
  const pillChrome = narrow ? 7 : 9;
  return {
    fontPx: narrow ? 8.5 : Math.min(10, Math.max(8, viewportWidth * 0.0105)),
    nameWidth: pill - thumb - pillChrome,
  };
}

export function compactLandscapeFighterNameBudget(viewportWidth: number): {
  fontPx: number;
  nameWidth: number;
} {
  const shellPadX = 20;
  const gridGaps = 16;
  const tile = (viewportWidth - shellPadX - gridGaps) / 5;
  const portrait = Math.min(78, Math.max(58, tile * 0.38));
  return {
    fontPx: Math.min(13, Math.max(11, viewportWidth * 0.025)),
    nameWidth: tile - portrait - 14,
  };
}

export function desktopStageNameBudget(viewportWidth: number): {
  fontPx: number;
  nameWidth: number;
} {
  const shellPadX = viewportWidth >= 1280 ? 40 : 20;
  const stageLabel = 64;
  const fightCta = viewportWidth >= 1600 ? 280 : 220;
  const barChrome = 28;
  const gridGaps = 24;
  const inner = viewportWidth - shellPadX - stageLabel - fightCta - barChrome;
  const pill = (inner - gridGaps) / 5;
  const thumb = Math.min(42, Math.max(32, viewportWidth * 0.031));
  return {
    fontPx: Math.min(12.5, Math.max(10, viewportWidth * 0.0086)),
    nameWidth: pill - thumb - 16,
  };
}
