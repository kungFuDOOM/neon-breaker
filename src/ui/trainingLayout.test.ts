import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIGHTERS, ROSTER_ORDER } from '../engine/fighters';
import { computeMoveFrameData } from '../engine/trainingData';
import type { MoveId } from '../engine/types';
import { renderFrameDataStripMarkup } from './hud';
import {
  allRosterMoveNames,
  computeTrainingFrameDataLayout,
  estimateMoveNameWidth,
  rectsOverlap,
  TRAINING_LAYOUT_VIEWPORTS,
} from './trainingLayout';

function extractMediaBlock(css: string, headerPattern: RegExp): string {
  const match = headerPattern.exec(css);
  expect(match, `Missing CSS block matching ${headerPattern}`).not.toBeNull();
  const start = match!.index + match![0].length;
  let depth = 1;
  let i = start;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
    i++;
  }
  return css.slice(start, i - 1);
}

describe('Training frame data layout across phone landscape, portrait, and desktop', () => {
  it('keeps frame data clear of both Super Meters, touch controls, and hitbox legend at every viewport', () => {
    for (const vp of TRAINING_LAYOUT_VIEWPORTS) {
      for (const hitboxLegend of [false, true]) {
        const m = computeTrainingFrameDataLayout(vp, { hitboxLegend });
        const tag = `${vp.label} (${vp.width}x${vp.height}, hb=${hitboxLegend})`;

        expect(m.frameDataRect.left, `${tag}: stays inside left edge`).toBeGreaterThanOrEqual(4);
        expect(m.frameDataRect.right, `${tag}: stays inside right edge`).toBeLessThanOrEqual(
          m.stageWidth - 4,
        );
        expect(m.frameDataRect.top, `${tag}: stays inside top edge`).toBeGreaterThan(0);

        expect(rectsOverlap(m.frameDataRect, m.p1MeterRect), `${tag}: overlaps P1 super meter`).toBe(
          false,
        );
        expect(rectsOverlap(m.frameDataRect, m.p2MeterRect), `${tag}: overlaps P2 super meter`).toBe(
          false,
        );

        if (hitboxLegend) {
          expect(
            rectsOverlap(m.frameDataRect, m.hitboxLegendRect),
            `${tag}: overlaps hitbox legend`,
          ).toBe(false);
        }

        if (m.stickHintRect) {
          expect(
            rectsOverlap(m.frameDataRect, m.stickHintRect),
            `${tag}: overlaps left touch stick hint`,
          ).toBe(false);
        }

        if (m.touchDiamondRect) {
          expect(
            rectsOverlap(m.frameDataRect, m.touchDiamondRect),
            `${tag}: overlaps right touch button diamond`,
          ).toBe(false);
        }

        if (m.sidePanelsBottomY !== null) {
          expect(
            m.frameDataRect.top,
            `${tag}: clears portrait input tape and combo trials panel`,
          ).toBeGreaterThanOrEqual(m.sidePanelsBottomY);
        }
      }
    }
  });

  it('gives .fd-move-name enough room to display every roster move name without clipping', () => {
    const moveNames = allRosterMoveNames();
    expect(moveNames.length).toBeGreaterThan(100);

    for (const vp of TRAINING_LAYOUT_VIEWPORTS) {
      const m = computeTrainingFrameDataLayout(vp);
      for (const name of moveNames) {
        const estimated = estimateMoveNameWidth(
          name,
          m.moveNameFontPx,
          m.moveNameLetterSpacingEm,
        );
        expect(
          estimated,
          `"${name}" at ${vp.label} (${m.moveNameFontPx}px) exceeds ${m.moveNameMaxWidth}px`,
        ).toBeLessThanOrEqual(m.moveNameMaxWidth);
      }
    }
  });

  it('enforces safe-area-aware bottom clearance, touch corridor bounds, and move-name room in src/style.css', () => {
    const cssPath = resolve(process.cwd(), 'src/style.css');
    const css = readFileSync(cssPath, 'utf8');

    // Desktop default .training-frame-data and .fd-move-name
    const desktopMoveName = css.match(/\.fd-move-name\s*\{[^}]*max-width:\s*(\d+)px/s);
    expect(desktopMoveName).not.toBeNull();
    expect(Number(desktopMoveName![1])).toBeGreaterThanOrEqual(200);

    expect(css).toMatch(
      /\.training-frame-data\.above-hitbox-legend\s*\{[^}]*bottom:\s*calc\(clamp\(38px/s,
    );
    expect(css).toMatch(
      /\.arcade-shell\.touch-active\s+\.training-frame-data[\s\S]*?bottom:\s*calc\(max\(clamp\(/,
    );

    // Landscape phone @media (max-height: 500px) block near training overlays
    const trainingCssStart = css.indexOf('/* Landscape phone & short viewport adjustments');
    expect(trainingCssStart).toBeGreaterThan(0);
    const trainingCss = css.slice(trainingCssStart);

    const landscapeBlock = extractMediaBlock(trainingCss, /@media\s*\(max-height:\s*500px\)\s*\{/);
    expect(landscapeBlock).toMatch(
      /\.training-frame-data,\s*\.training-frame-data\.above-hitbox-legend\s*\{[^}]*bottom:\s*calc\(max\(4px,\s*env\(safe-area-inset-bottom,\s*0px\)\)\s*\+\s*42px\)/s,
    );
    expect(landscapeBlock).toMatch(
      /\.arcade-shell\.touch-active\s+\.training-frame-data,\s*\.arcade-shell\.touch-active\s+\.training-frame-data\.above-hitbox-legend\s*\{[^}]*env\(safe-area-inset-right,\s*0px\)/s,
    );
    const phoneMoveName = landscapeBlock.match(/\.fd-move-name\s*\{[^}]*max-width:\s*(\d+)px/s);
    expect(phoneMoveName).not.toBeNull();
    expect(Number(phoneMoveName![1])).toBeGreaterThanOrEqual(160);

    // Portrait phone @media (orientation: portrait) and (max-width: 900px) block
    const portraitBlock = extractMediaBlock(
      trainingCss,
      /@media\s*\(orientation:\s*portrait\)\s*and\s*\(max-width:\s*900px\)\s*\{/,
    );
    expect(portraitBlock).toMatch(/\.training-trials-panel\s*\{[^}]*max-height:\s*calc\(100%\s*-\s*178px\)/s);
    expect(portraitBlock).toMatch(
      /\.training-frame-data[\s\S]*?bottom:\s*34px;[\s\S]*?width:\s*min\(340px,\s*calc\(100%\s*-\s*12px\)\)/,
    );
    expect(portraitBlock).toMatch(/\.fd-move-name\s*\{[^}]*max-width:\s*none/s);
  });

  it('renders frame data markup cleanly without em or en dashes for every fighter move', () => {
    const forbiddenDash = /[\u2013\u2014]/;
    const standby = renderFrameDataStripMarkup(null);
    expect(standby).not.toMatch(forbiddenDash);

    for (const fighterId of ROSTER_ORDER) {
      const def = FIGHTERS[fighterId];
      for (const moveId of Object.keys(def.moves) as MoveId[]) {
        const fd = computeMoveFrameData(fighterId, moveId, 'counter');
        const html = renderFrameDataStripMarkup(fd);
        expect(html).toContain(`<span class="fd-move-name">${fd.moveName}</span>`);
        expect(html).not.toMatch(forbiddenDash);
      }
    }
  });
});
