import { describe, expect, it } from 'vitest';
import {
  formatMoveDescription,
  formatMoveInput,
  getControlButtonMap,
  getMoveListDeviceSummary,
  getSystemGuideGroups,
  type ControlLabelContext,
} from './controlLabels';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import { getDefaultP1KeyBindings, rebindAction } from './settings';

const DASH_RE = /[—–]/;

describe('controlLabels', () => {
  it('maps Keyboard 1P Standard (WASD + JKL / UIO / Y / H) accurately', () => {
    const ctx: ControlLabelContext = { device: 'keyboard', layout: 'standard', mode: 'arcade' };
    const map = getControlButtonMap(ctx);
    expect(map.light).toBe('J');
    expect(map.heavy).toBe('K');
    expect(map.kick).toBe('L');
    expect(map.special1).toBe('U');
    expect(map.special2).toBe('I');
    expect(map.super).toBe('O');
    expect(map.throw).toBe('Y / J+L');
    expect(map.ex).toBe('H');
    expect(map.deviceTag).toContain('WASD+JKL');

    expect(formatMoveInput('light', ctx)).toBe('J');
    expect(formatMoveInput('light3', ctx)).toBe('J > J > J');
    expect(formatMoveInput('kickFinisher', ctx)).toBe('L > L > K');
    expect(formatMoveInput('crouchHeavy', ctx)).toBe('↓ + K');
    expect(formatMoveInput('throw', ctx)).toBe('Y / J+L');
    expect(formatMoveInput('special1', ctx)).toBe('U / ↓↘→+J');
    expect(formatMoveInput('special2', ctx)).toBe('I / ←+U / ↓+U');
    expect(formatMoveInput('exSpecial1', ctx)).toBe('H + U');
    expect(formatMoveInput('exSpecial2', ctx)).toBe('H + I');
    expect(formatMoveInput('super', ctx)).toBe('O');
  });

  it('maps Keyboard 1P Classic (ARROWS + ZXC / ASD / Y / H) accurately', () => {
    const ctx: ControlLabelContext = { device: 'keyboard', layout: 'classic', mode: 'vsCpu' };
    const map = getControlButtonMap(ctx);
    expect(map.light).toBe('Z');
    expect(map.heavy).toBe('X');
    expect(map.kick).toBe('C');
    expect(map.special1).toBe('A');
    expect(map.special2).toBe('S');
    expect(map.super).toBe('D');
    expect(map.throw).toBe('Y / Z+C');
    expect(map.ex).toBe('H');
    expect(map.deviceTag).toContain('ARROWS+ZXC');

    expect(formatMoveInput('light3', ctx)).toBe('Z > Z > Z');
    expect(formatMoveInput('crouchHeavy', ctx)).toBe('↓ + X');
    expect(formatMoveInput('special1', ctx)).toBe('A / ↓↘→+Z');
    expect(formatMoveInput('super', ctx)).toBe('D');
  });

  it('maps Keyboard 2P Local P1 and P2 bindings separately', () => {
    const p1Ctx: ControlLabelContext = {
      device: 'keyboard',
      layout: 'standard',
      mode: 'local2p',
      player: 0,
    };
    const p2Ctx: ControlLabelContext = {
      device: 'keyboard',
      layout: 'standard',
      mode: 'local2p',
      player: 1,
    };

    const p1 = getControlButtonMap(p1Ctx);
    expect(p1.move).toBe('WASD');
    expect([p1.light, p1.heavy, p1.kick]).toEqual(['F', 'G', 'H']);
    expect([p1.special1, p1.special2, p1.super]).toEqual(['R', 'T', 'Y']);
    expect(p1.throw).toBe('V / F+H');
    expect(p1.ex).toBe('E');

    const p2 = getControlButtonMap(p2Ctx);
    expect(p2.move).toBe('ARROWS');
    expect([p2.light, p2.heavy, p2.kick]).toEqual(['J', 'K', 'L']);
    expect([p2.special1, p2.special2, p2.super]).toEqual(['U', 'I', 'O']);
    expect(p2.throw).toBe('M / J+L');
    expect(p2.ex).toBe('N');
  });

  it('maps Gamepad to Xbox face buttons, bumpers, and triggers', () => {
    const ctx: ControlLabelContext = { device: 'gamepad', layout: 'standard', mode: 'arcade' };
    const map = getControlButtonMap(ctx);
    expect([map.light, map.heavy, map.kick, map.special1]).toEqual(['X', 'Y', 'A', 'B']);
    expect([map.throw, map.special2, map.ex, map.super]).toEqual(['LB / X+A', 'RB', 'LT', 'RT']);
    expect(formatMoveInput('exSpecial2', ctx)).toBe('LT + RB');
    expect(formatMoveInput('super', ctx)).toBe('RT');
  });

  it('maps Touch controls cleanly and never leaks LB/RB/LT/RT buttons', () => {
    const ctx: ControlLabelContext = { device: 'touch', layout: 'standard', mode: 'arcade' };
    const summary = getMoveListDeviceSummary(ctx);
    const groups = getSystemGuideGroups(ctx);
    const forbiddenShoulder = /\b(LB|RB|LT|RT)\b/;

    expect(summary.badge).toBe('TOUCH');
    expect(summary.bindings).not.toMatch(forbiddenShoulder);
    expect(formatMoveInput('throw', ctx)).toBe('X + A');
    expect(formatMoveInput('special2', ctx)).toBe('←/↓ + B');
    expect(formatMoveInput('exSpecial1', ctx)).toBe('Y + B');
    expect(formatMoveInput('super', ctx)).toBe('SUPER (100%)');

    for (const group of groups) {
      for (const item of group.items) {
        expect(item.input).not.toMatch(forbiddenShoulder);
        expect(item.desc).not.toMatch(forbiddenShoulder);
      }
    }

    for (const fighterId of ROSTER_ORDER) {
      const def = getFighterDef(fighterId);
      for (const entry of def.moveList) {
        const input = formatMoveInput(entry.id, ctx, entry.input);
        const desc = formatMoveDescription(entry.description, ctx);
        expect(input).not.toMatch(forbiddenShoulder);
        expect(desc).not.toMatch(forbiddenShoulder);
      }
    }
  });

  it('formats every fighter move list across all devices with no Xbox shoulder leaks or em/en dashes', () => {
    const contexts: ControlLabelContext[] = [
      { device: 'keyboard', layout: 'standard', mode: 'arcade' },
      { device: 'keyboard', layout: 'classic', mode: 'arcade' },
      { device: 'keyboard', layout: 'standard', mode: 'local2p', player: 0 },
      { device: 'keyboard', layout: 'standard', mode: 'local2p', player: 1 },
      { device: 'gamepad', layout: 'standard', mode: 'arcade' },
      { device: 'touch', layout: 'standard', mode: 'arcade' },
    ];

    for (const ctx of contexts) {
      const summary = getMoveListDeviceSummary(ctx);
      expect(summary.badge).not.toMatch(DASH_RE);
      expect(summary.label).not.toMatch(DASH_RE);
      expect(summary.bindings).not.toMatch(DASH_RE);

      for (const group of getSystemGuideGroups(ctx)) {
        expect(group.title).not.toMatch(DASH_RE);
        for (const item of group.items) {
          expect(item.title).not.toMatch(DASH_RE);
          expect(item.input).not.toMatch(DASH_RE);
          expect(item.desc).not.toMatch(DASH_RE);
          if (ctx.device !== 'gamepad') {
            expect(item.input).not.toMatch(/\b(LB|RB|LT|RT)\b/);
            expect(item.desc).not.toMatch(/\b(LB|RB|LT|RT)\b/);
          }
        }
      }

      for (const fighterId of ROSTER_ORDER) {
        const def = getFighterDef(fighterId);
        for (const entry of def.moveList) {
          const input = formatMoveInput(entry.id, ctx, entry.input);
          const desc = formatMoveDescription(entry.description, ctx);
          expect(input).not.toMatch(DASH_RE);
          expect(desc).not.toMatch(DASH_RE);
          if (ctx.device !== 'gamepad') {
            expect(input).not.toMatch(/\b(LB|RB|LT|RT)\b/);
            expect(desc).not.toMatch(/\b(LB|RB|LT|RT)\b/);
          }
        }
      }
    }
  });

  it('propagates custom P1 keyBindings across 1P labels while isolating local2p, gamepad, and touch', () => {
    let custom = getDefaultP1KeyBindings('standard');
    custom = rebindAction(custom, 'light', 'KeyQ').bindings;
    custom = rebindAction(custom, 'heavy', 'KeyE').bindings;
    custom = rebindAction(custom, 'super', 'Space').bindings;
    custom = rebindAction(custom, 'throwBtn', 'KeyR').bindings;

    const customCtx: ControlLabelContext = {
      device: 'keyboard',
      layout: 'standard',
      mode: 'arcade',
      keyBindings: custom,
    };
    const map = getControlButtonMap(customCtx);
    expect(map.move).toBe('WASD');
    expect(map.light).toBe('Q');
    expect(map.heavy).toBe('E');
    expect(map.super).toBe('SPACE');
    expect(map.throw).toBe('R / Q+L');
    expect(map.deviceTag).toBe('KEYBOARD · CUSTOM');
    expect(map.referenceSummary).not.toMatch(DASH_RE);

    expect(formatMoveInput('light3', customCtx)).toBe('Q > Q > Q');
    expect(formatMoveInput('crouchHeavy', customCtx)).toBe('↓ + E');
    expect(formatMoveInput('super', customCtx)).toBe('SPACE');
    expect(formatMoveInput('throw', customCtx)).toBe('R / Q+L');

    const summary = getMoveListDeviceSummary(customCtx);
    expect(summary.label).toBe('KEYBOARD (CUSTOM):');
    expect(summary.badge).toBe('KEYBOARD · CUSTOM');
    expect(summary.bindings).toContain('Q Light');
    expect(summary.bindings).toContain('SPACE Super');
    expect(summary.bindings).not.toMatch(DASH_RE);

    for (const group of getSystemGuideGroups(customCtx)) {
      expect(group.title).not.toMatch(DASH_RE);
      for (const item of group.items) {
        expect(item.input).not.toMatch(DASH_RE);
        expect(item.desc).not.toMatch(DASH_RE);
      }
    }

    // Local 2P, gamepad, and touch remain unaffected by custom P1 keyBindings
    expect(
      getControlButtonMap({
        device: 'keyboard',
        layout: 'standard',
        mode: 'local2p',
        player: 0,
        keyBindings: custom,
      }).light,
    ).toBe('F');
    expect(
      getControlButtonMap({
        device: 'gamepad',
        layout: 'standard',
        mode: 'arcade',
        keyBindings: custom,
      }).light,
    ).toBe('X');
    expect(
      getControlButtonMap({
        device: 'touch',
        layout: 'standard',
        mode: 'arcade',
        keyBindings: custom,
      }).light,
    ).toBe('X');
  });
});
