import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from './fighters';
import {
  calloutPopScale,
  canvasTextScale,
  clampLabelX,
  COMBO_PUNCH_FRAMES,
  comboPunchScale,
  computeFrameTimelineSegments,
  createDamageTrail,
  formatSliderPct,
  isEmphasizedCallout,
  resetDamageTrail,
  stepDamageTrail,
  syncVolumeSliderVisual,
} from './hudPolish';
import { computeMoveFrameData } from './trainingData';
import type { MoveId } from './types';
import {
  DIFFICULTY_LABELS,
  formatComboTrialInputHint,
  renderAudioSettingsMarkup,
  renderFrameDataStripMarkup,
  renderSettingsModalMarkup,
} from '../ui/hud';

function drain(hz: number, seconds: number): number {
  const trail = createDamageTrail();
  stepDamageTrail(trail, 0.5, 0);
  for (let i = 0; i < Math.round(hz * seconds); i++) stepDamageTrail(trail, 0.5, 1000 / hz);
  return trail.ratio;
}

describe('stepDamageTrail', () => {
  it('holds after a hit, then drains down to the current health', () => {
    const trail = createDamageTrail();
    expect(stepDamageTrail(trail, 0.7, 16)).toBeCloseTo(0.3, 5);
    expect(trail.ratio).toBe(1);
    for (let i = 0; i < 10; i++) expect(stepDamageTrail(trail, 0.7, 16)).toBe(0);
    expect(trail.ratio).toBe(1);
    let prev = trail.ratio;
    for (let i = 0; i < 300; i++) {
      stepDamageTrail(trail, 0.7, 16);
      expect(trail.ratio).toBeLessThanOrEqual(prev);
      expect(trail.ratio).toBeGreaterThanOrEqual(0.7);
      prev = trail.ratio;
    }
    expect(trail.ratio).toBe(0.7);
  });

  it('drains at the same speed regardless of refresh rate', () => {
    expect(Math.abs(drain(60, 0.7) - drain(120, 0.7))).toBeLessThan(0.02);
    expect(drain(60, 0.7)).toBeLessThan(0.95);
  });

  it('restarts the hold on every combo hit', () => {
    const trail = createDamageTrail();
    for (let hit = 1; hit <= 5; hit++) {
      stepDamageTrail(trail, 1 - hit * 0.1, 16);
      for (let i = 0; i < 10; i++) stepDamageTrail(trail, 1 - hit * 0.1, 16);
    }
    expect(trail.ratio).toBe(1);
  });

  it('snaps up with healing and resets to full', () => {
    const trail = createDamageTrail();
    trail.ratio = 0.2;
    trail.health = 0.2;
    expect(stepDamageTrail(trail, 1, 16)).toBe(0);
    expect(trail.ratio).toBe(1);
    stepDamageTrail(trail, 0.1, 16);
    resetDamageTrail(trail);
    expect(trail).toEqual(createDamageTrail());
  });
});

describe('comboPunchScale', () => {
  it('slams in large, dips below full size, and settles at exactly 1', () => {
    const scales: number[] = [];
    for (let f = COMBO_PUNCH_FRAMES; f >= 0; f--) scales.push(comboPunchScale(f));
    expect(scales[0]).toBeGreaterThan(1.4);
    expect(Math.min(...scales)).toBeLessThan(1);
    expect(Math.min(...scales)).toBeGreaterThan(0.95);
    expect(scales[scales.length - 1]).toBe(1);
  });
});

describe('callouts', () => {
  it('emphasizes counters and parries over routine labels', () => {
    expect(isEmphasizedCallout('COUNTER!')).toBe(true);
    expect(isEmphasizedCallout('PARRY!')).toBe(true);
    expect(isEmphasizedCallout('EX!')).toBe(false);
    expect(calloutPopScale(30, true)).toBeGreaterThan(calloutPopScale(30, false));
  });

  it('pops large and settles at its resting size', () => {
    expect(calloutPopScale(0, true)).toBeGreaterThan(1.9);
    expect(calloutPopScale(0, false)).toBeCloseTo(1.38, 5);
    expect(calloutPopScale(8, true)).toBe(1.3);
    expect(calloutPopScale(6, false)).toBe(1);
  });
});

describe('text layout', () => {
  it('enlarges canvas text only on small displays, within a cap', () => {
    expect(canvasTextScale(1080)).toBe(1);
    expect(canvasTextScale(430)).toBe(1);
    expect(canvasTextScale(219)).toBe(1.4);
    expect(canvasTextScale(300)).toBeGreaterThan(1);
    expect(canvasTextScale(0)).toBe(1);
    expect(canvasTextScale(Number.NaN)).toBe(1);
  });

  it('keeps labels fully on screen', () => {
    expect(clampLabelX(5, 90, 960)).toBe(100);
    expect(clampLabelX(955, 90, 960)).toBe(860);
    expect(clampLabelX(480, 90, 960)).toBe(480);
    expect(clampLabelX(10, 600, 960)).toBe(480);
  });
});

describe('Unit 3 HUD polish: frame timeline, hidden overlay rules, sliders & trials', () => {
  it('computes finite, non-negative Startup/Active/Recovery timeline percentages for all moves and edge cases', () => {
    const sampleMoves: MoveId[] = ['light', 'heavy', 'sweep', 'special1', 'special2', 'throw', 'super'];
    for (const fighterId of ROSTER_ORDER) {
      for (const moveId of sampleMoves) {
        const fd = computeMoveFrameData(fighterId, moveId, 'hit');
        const seg = computeFrameTimelineSegments(fd.startup, fd.active, fd.recovery);
        expect(Number.isFinite(seg.startupPct)).toBe(true);
        expect(Number.isFinite(seg.activePct)).toBe(true);
        expect(Number.isFinite(seg.recoveryPct)).toBe(true);
        expect(seg.startupPct).toBeGreaterThanOrEqual(0);
        expect(seg.activePct).toBeGreaterThanOrEqual(0);
        expect(seg.recoveryPct).toBeGreaterThanOrEqual(0);
        expect(seg.startupPct + seg.activePct + seg.recoveryPct).toBeCloseTo(100, 1);

        const html = renderFrameDataStripMarkup(fd);
        expect(html).toContain('fd-timeline');
        expect(html).toContain('fd-seg-st');
        expect(html).toContain('fd-seg-act');
        expect(html).toContain('fd-seg-rec');
        expect(html).not.toContain('NaN');
        expect(html).not.toMatch(/width:\s*-/);
      }
    }

    // Degenerate / invalid frame counts never yield NaN or negative percentages
    expect(computeFrameTimelineSegments(0, 0, 0)).toEqual({
      startupPct: 0,
      activePct: 0,
      recoveryPct: 0,
    });
    expect(computeFrameTimelineSegments(-5, Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      startupPct: 0,
      activePct: 0,
      recoveryPct: 0,
    });

    const standbyHtml = renderFrameDataStripMarkup(null);
    expect(standbyHtml).toContain('FRAME DATA');
    expect(standbyHtml).not.toContain('fd-timeline');
  });

  it('keeps .hud-tutorial-banner.hidden and all training HUD overlay .hidden rules displaying none in src/style.css', () => {
    const cssPath = resolve(process.cwd(), 'src/style.css');
    const css = readFileSync(cssPath, 'utf8');

    const requiredHiddenSelectors = [
      '.hud-tutorial-banner.hidden',
      '.hud-training-bar.hidden',
      '.training-input-tape.hidden',
      '.training-trials-panel.hidden',
      '.training-frame-data.hidden',
    ];

    for (const sel of requiredHiddenSelectors) {
      const escaped = sel.replace(/\./g, '\\.');
      const re = new RegExp(`${escaped}\\s*\\{[^}]*display:\\s*none`, 's');
      expect(css, `${sel} must set display: none`).toMatch(re);
    }

    // Fight HUD overlays must never use backdrop-filter: blur(...)
    const hudOverlayRules = [
      '.hud-tutorial-banner',
      '.hud-training-bar',
      '.training-input-tape',
      '.training-trials-panel',
      '.training-frame-data',
    ];
    for (const sel of hudOverlayRules) {
      const escaped = sel.replace(/\./g, '\\.');
      const re = new RegExp(`${escaped}\\s*\\{[^}]*backdrop-filter`, 's');
      expect(css, `${sel} must not use backdrop-filter`).not.toMatch(re);
    }
  });

  it('formats and syncs volume slider --slider-pct cleanly across renders and updates', () => {
    expect(formatSliderPct(0)).toBe('0%');
    expect(formatSliderPct(65.4)).toBe('65%');
    expect(formatSliderPct(100)).toBe('100%');
    expect(formatSliderPct(-15)).toBe('0%');
    expect(formatSliderPct(150)).toBe('100%');
    expect(formatSliderPct(Number.NaN)).toBe('0%');

    const props = new Map<string, string>();
    const fakeSlider = {
      value: '100',
      style: {
        setProperty: (name: string, value: string) => {
          props.set(name, value);
        },
      },
    };

    expect(syncVolumeSliderVisual(fakeSlider, 45)).toBe('45%');
    expect(fakeSlider.value).toBe('45');
    expect(props.get('--slider-pct')).toBe('45%');

    expect(syncVolumeSliderVisual(fakeSlider, 130)).toBe('100%');
    expect(fakeSlider.value).toBe('100');
    expect(props.get('--slider-pct')).toBe('100%');

    expect(syncVolumeSliderVisual(fakeSlider, -10)).toBe('0%');
    expect(fakeSlider.value).toBe('0');
    expect(props.get('--slider-pct')).toBe('0%');

    const html = renderAudioSettingsMarkup(
      {
        bgmEnabled: true,
        sfxEnabled: false,
        musicVolume: 0.8,
        sfxVolume: 0.35,
        layout: 'standard',
      },
      { showLayout: true },
    );
    expect(html).toContain('AUDIO MIXER');
    expect(html).toContain('CONTROLS');
    expect(html).toContain('--slider-pct: 80%');
    expect(html).toContain('--slider-pct: 35%');
    expect(html).toContain('vol-slider is-muted');
    expect(html).toContain('<kbd>WASD</kbd>');
  });

  it('maps Combo Trial input hints cleanly per active device without em/en dashes', () => {
    const dashRe = /[\u2013\u2014]/;
    const kbStd = formatComboTrialInputHint('special1', 'B', {
      device: 'keyboard',
      layout: 'standard',
      mode: 'training',
      player: 0,
    });
    const kbCls = formatComboTrialInputHint('super', 'RT', {
      device: 'keyboard',
      layout: 'classic',
      mode: 'training',
      player: 0,
    });
    const pad = formatComboTrialInputHint('special2', 'RB', {
      device: 'gamepad',
      layout: 'standard',
      mode: 'training',
      player: 0,
    });
    const touch = formatComboTrialInputHint('exFollowup', 'LT', {
      device: 'touch',
      layout: 'standard',
      mode: 'training',
      player: 0,
    });

    expect(kbStd).toBe('U');
    expect(kbCls).toBe('D');
    expect(pad).toBe('RB');
    expect(touch).toBe('Y+B');
    for (const s of [kbStd, kbCls, pad, touch]) {
      expect(s).not.toMatch(dashRe);
    }
  });

  it('uses EASY / NORMAL / HARD difficulty labels with preserved internal IDs', () => {
    expect(DIFFICULTY_LABELS).toEqual([
      { id: 'easy', label: 'EASY' },
      { id: 'normal', label: 'NORMAL' },
      { id: 'hard', label: 'HARD' },
    ]);
  });

  it('renders tabbed Settings markup with Screen Shake, Reduced Flashes, Key Remap, and zero em/en dashes', () => {
    const dashRe = /[\u2013\u2014]/;
    const generalHtml = renderSettingsModalMarkup({
      bgmEnabled: true,
      sfxEnabled: true,
      musicVolume: 0.75,
      sfxVolume: 0.5,
      layout: 'standard',
      touchUiEnabled: false,
      gamepadConnectedCount: 0,
      screenShake: 'low',
      reducedFlashes: true,
      keyBindings: null,
      settingsTab: 'general',
      remappingAction: null,
      remapNotice: null,
    });

    expect(generalHtml).toContain('AUDIO MIXER');
    expect(generalHtml).toContain('VISUAL COMFORT');
    expect(generalHtml).toContain('SCREEN SHAKE');
    expect(generalHtml).toContain('LOW');
    expect(generalHtml).toContain('REDUCED FLASHES');
    expect(generalHtml).toContain('KEY REMAP');
    expect(generalHtml).not.toMatch(dashRe);

    const remapHtml = renderSettingsModalMarkup({
      bgmEnabled: true,
      sfxEnabled: true,
      musicVolume: 0.75,
      sfxVolume: 0.5,
      layout: 'standard',
      touchUiEnabled: false,
      gamepadConnectedCount: 1,
      screenShake: 'off',
      reducedFlashes: false,
      keyBindings: null,
      settingsTab: 'controls',
      remappingAction: 'light',
      remapNotice: null,
    });

    expect(remapHtml).toContain('P1 KEYBOARD REMAP');
    expect(remapHtml).toContain('PRESS A KEY FOR LIGHT');
    expect(remapHtml).toContain('RESET DEFAULTS');
    expect(remapHtml).toContain('data-remap-action="light"');
    expect(remapHtml).toContain('data-remap-action="super"');
    expect(remapHtml).not.toMatch(dashRe);

    const noticeHtml = renderSettingsModalMarkup({
      bgmEnabled: true,
      sfxEnabled: true,
      musicVolume: 1,
      sfxVolume: 1,
      layout: 'standard',
      touchUiEnabled: false,
      gamepadConnectedCount: 0,
      screenShake: 'full',
      reducedFlashes: false,
      keyBindings: null,
      settingsTab: 'controls',
      remappingAction: null,
      remapNotice: 'KEY RESERVED - TRY ANOTHER',
    });
    expect(noticeHtml).toContain('KEY RESERVED - TRY ANOTHER');
    expect(noticeHtml).not.toMatch(dashRe);
  });
});
