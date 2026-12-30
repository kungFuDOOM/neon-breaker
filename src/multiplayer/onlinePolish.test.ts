import { describe, expect, it } from 'vitest';
import { resolveMatchEndAnnouncerKey } from '../engine/audio';
import { formatPingBadge, getPauseResumeHint, getTitleStartHint } from '../ui/hud';
import { formatOnlineResult } from './match';
import { computeGridMoveIndex } from './ui';

describe('match-end announcer local perspective', () => {
  it('speaks YOU WIN / YOU LOSE from the local slot in online matches', () => {
    expect(resolveMatchEndAnnouncerKey('local2p', 0, 0)).toBe('you_win');
    expect(resolveMatchEndAnnouncerKey('local2p', 1, 0)).toBe('you_lose');
    expect(resolveMatchEndAnnouncerKey('local2p', 1, 1)).toBe('you_win');
    expect(resolveMatchEndAnnouncerKey('local2p', 0, 1)).toBe('you_lose');
  });

  it('preserves offline announcer behavior and returns null for draws', () => {
    expect(resolveMatchEndAnnouncerKey('local2p', 0, null)).toBe('p1_wins');
    expect(resolveMatchEndAnnouncerKey('local2p', 1, null)).toBe('p2_wins');
    expect(resolveMatchEndAnnouncerKey('arcade', 0, null)).toBe('you_win');
    expect(resolveMatchEndAnnouncerKey('vsCpu', 1, null)).toBe('you_lose');
    expect(resolveMatchEndAnnouncerKey('local2p', 'draw', 0)).toBeNull();
    expect(resolveMatchEndAnnouncerKey('arcade', null, null)).toBeNull();
  });
});

describe('online result formatting', () => {
  it('formats YOU WIN and YOU LOSE for both slots', () => {
    expect(formatOnlineResult(0, 0, 'ko')).toEqual({
      title: 'YOU WIN',
      sub: 'You win the match!',
      outcome: 'win',
    });
    expect(formatOnlineResult(0, 1, 'ko')).toEqual({
      title: 'YOU LOSE',
      sub: 'Your opponent wins the match.',
      outcome: 'lose',
    });
    expect(formatOnlineResult(1, 1, 'forfeit')).toEqual({
      title: 'YOU WIN',
      sub: 'Your opponent forfeited.',
      outcome: 'win',
    });
    expect(formatOnlineResult(1, 0, 'forfeit')).toEqual({
      title: 'YOU LOSE',
      sub: 'You forfeited.',
      outcome: 'lose',
    });
  });

  it('formats NO CONTEST when match is voided', () => {
    expect(formatOnlineResult(-1, 0, 'void')).toEqual({
      title: 'NO CONTEST',
      sub: 'The game could not be verified, so it does not count.',
      outcome: 'void',
    });
  });
});

describe('device-aware title and pause hints', () => {
  it('adapts hints for touch, gamepad, and keyboard without em or en dashes', () => {
    const cases = [
      { touchUiEnabled: true, gamepadConnectedCount: 0 },
      { touchUiEnabled: true, gamepadConnectedCount: 1 },
      { touchUiEnabled: false, gamepadConnectedCount: 1 },
      { touchUiEnabled: false, gamepadConnectedCount: 0 },
    ];

    for (const c of cases) {
      const title = getTitleStartHint(c);
      const pause = getPauseResumeHint(c);
      expect(title).not.toMatch(/[\u2013\u2014]/);
      expect(pause).not.toMatch(/[\u2013\u2014]/);
    }

    const touchTitle = getTitleStartHint({ touchUiEnabled: true, gamepadConnectedCount: 0 });
    expect(touchTitle).toContain('TAP');
    expect(touchTitle).not.toContain('ENTER');

    const touchPause = getPauseResumeHint({ touchUiEnabled: true, gamepadConnectedCount: 0 });
    expect(touchPause).toContain('TAP');
    expect(touchPause).not.toContain('ESC');

    const padTitle = getTitleStartHint({ touchUiEnabled: false, gamepadConnectedCount: 1 });
    expect(padTitle).toContain('PRESS');
    expect(padTitle).toContain('START');

    const padPause = getPauseResumeHint({ touchUiEnabled: false, gamepadConnectedCount: 1 });
    expect(padPause).toContain('PRESS');
    expect(padPause).toContain('START');

    const kbTitle = getTitleStartHint({ touchUiEnabled: false, gamepadConnectedCount: 0 });
    expect(kbTitle).toContain('PRESS');
    expect(kbTitle).toContain('ENTER');

    const kbPause = getPauseResumeHint({ touchUiEnabled: false, gamepadConnectedCount: 0 });
    expect(kbPause).toContain('PRESS ESC');
  });
});

describe('ping badge formatting', () => {
  it('formats pending and tiered latency values', () => {
    expect(formatPingBadge(null)).toEqual({ text: '--ms', tier: 'pending' });
    expect(formatPingBadge(undefined)).toEqual({ text: '--ms', tier: 'pending' });
    expect(formatPingBadge(42.4)).toEqual({ text: '42ms', tier: 'good' });
    expect(formatPingBadge(80)).toEqual({ text: '80ms', tier: 'warn' });
    expect(formatPingBadge(150)).toEqual({ text: '150ms', tier: 'warn' });
    expect(formatPingBadge(151)).toEqual({ text: '151ms', tier: 'bad' });
  });
});

describe('online gamepad navigation index math', () => {
  it('wraps linearly and moves by column stride in grids', () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    expect(computeGridMoveIndex([], 0, 'right')).toBe(-1);
    expect(computeGridMoveIndex(items, -1, 'down', 5)).toBe(0);
    expect(computeGridMoveIndex(items, 0, 'left', 5)).toBe(9);
    expect(computeGridMoveIndex(items, 9, 'right', 5)).toBe(0);
    expect(computeGridMoveIndex(items, 2, 'down', 5)).toBe(7);
    expect(computeGridMoveIndex(items, 2, 'up', 5)).toBe(7);
    expect(computeGridMoveIndex(items, 1, 'down', 1)).toBe(2);
    expect(computeGridMoveIndex(items, 0, 'up', 1)).toBe(9);
  });
});
