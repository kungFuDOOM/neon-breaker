import { describe, expect, it, vi } from 'vitest';
import { createGameState } from './combat';
import { ROSTER_ORDER } from './fighters';
import { shouldDrawAnnouncerBanner } from './renderer';
import {
  drawVictoryEmoteVfx,
  getGroundedKnockdownFrameIndex,
  sampleVictoryEmote,
  VICTORY_EMOTE_IDS,
} from './victoryEmote';

function createMockCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop: vi.fn() };
  return {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe('victoryEmote - 10 unique fighter celebrations & knockdown frame mapping', () => {
  it('assigns a distinct victory emote ID to all 10 fighters', () => {
    expect(ROSTER_ORDER).toHaveLength(10);
    const ids = ROSTER_ORDER.map((id) => VICTORY_EMOTE_IDS[id]);
    expect(new Set(ids).size).toBe(10);
  });

  it('never selects the grounded knockdown frame for any fighter during victory celebration', () => {
    expect(getGroundedKnockdownFrameIndex('nyx')).toBe(3);
    expect(getGroundedKnockdownFrameIndex('kage')).toBe(3);
    expect(getGroundedKnockdownFrameIndex('kael')).toBe(2);
    expect(getGroundedKnockdownFrameIndex('gaius')).toBe(2);
    expect(getGroundedKnockdownFrameIndex('volt')).toBe(2);
    expect(getGroundedKnockdownFrameIndex('hana')).toBe(2);
    expect(getGroundedKnockdownFrameIndex('rexx')).toBe(2);

    for (const fighterId of ROSTER_ORDER) {
      const kdFrame = getGroundedKnockdownFrameIndex(fighterId);
      for (let frame = 0; frame <= 180; frame += 3) {
        const s = sampleVictoryEmote(fighterId, frame);
        // Must NEVER show the fighter's downed/KO frame during victory!
        if (s.sheet === 'reactions') {
          expect(s.frameIndex).not.toBe(kdFrame);
        }
        expect(Number.isFinite(s.offsetX)).toBe(true);
        expect(Number.isFinite(s.offsetY)).toBe(true);
        expect(Number.isFinite(s.scaleX)).toBe(true);
        expect(Number.isFinite(s.scaleY)).toBe(true);
        expect(Number.isFinite(s.skewX)).toBe(true);
        expect(Number.isFinite(s.rotate)).toBe(true);
        expect(s.vfxIntensity).toBeGreaterThanOrEqual(0);
        expect(s.vfxIntensity).toBeLessThanOrEqual(1);
        expect(s.hideGroundShadowFactor).toBeGreaterThan(0);
        expect(s.hideGroundShadowFactor).toBeLessThanOrEqual(1);
      }
    }
  });

  it('produces deterministic animated motion and renders back & front VFX cleanly for all 10 fighters', () => {
    for (const fighterId of ROSTER_ORDER) {
      const a = sampleVictoryEmote(fighterId, 24);
      const b = sampleVictoryEmote(fighterId, 24);
      expect(a).toEqual(b);

      // Verify animated progression across early vs settled victory frames
      const early = sampleVictoryEmote(fighterId, 6);
      const mid = sampleVictoryEmote(fighterId, 22);
      const late = sampleVictoryEmote(fighterId, 60);
      const changed =
        early.sheet !== late.sheet ||
        early.frameIndex !== late.frameIndex ||
        early.offsetY !== mid.offsetY ||
        early.scaleY !== mid.scaleY;
      expect(changed).toBe(true);

      const ctx = createMockCtx();
      for (const f of [0, 12, 26, 40, 80]) {
        const sample = sampleVictoryEmote(fighterId, f);
        drawVictoryEmoteVfx(ctx, fighterId, f, 'back', sample);
        drawVictoryEmoteVfx(ctx, fighterId, f, 'front', sample);
      }
    }

    // Levitating / aerial victory fighters lift cleanly off the ground
    expect(sampleVictoryEmote('nyx', 45).offsetY).toBeLessThan(-10);
  });

  it('renders all 10 victory emotes across frames 0..60 without hard rectangular pillar blits for kael, volt, or hana', () => {
    for (const fighterId of ROSTER_ORDER) {
      const ctx = createMockCtx();
      const fillRectSpy = ctx.fillRect as unknown as ReturnType<typeof vi.fn>;
      for (let frame = 0; frame <= 60; frame += 2) {
        const sample = sampleVictoryEmote(fighterId, frame);
        drawVictoryEmoteVfx(ctx, fighterId, frame, 'back', sample);
        drawVictoryEmoteVfx(ctx, fighterId, frame, 'front', sample);
      }
      if (fighterId === 'kael' || fighterId === 'volt' || fighterId === 'hana') {
        const hardPillarRect = fillRectSpy.mock.calls.some((args) => {
          const w = Number(args[2]);
          const h = Number(args[3]);
          return w >= 40 || h >= 40;
        });
        expect(
          hardPillarRect,
          `${fighterId} victory back VFX must use feathered plasma plumes rather than hard rectangular pillar blits`,
        ).toBe(false);
      }
    }
  });

  it('hides the duplicate background match-end announcer banner when the match-end modal is open', () => {
    const state = createGameState('kael', 'yumi', { skipIntro: true });
    state.phase = 'matchEnd';
    state.banner = 'win';
    state.bannerText = 'KAEL WINS!';

    // Before modal opens: banner is visible
    expect(shouldDrawAnnouncerBanner(state)).toBe(true);
    expect(shouldDrawAnnouncerBanner(state, { suppressMatchEndBanner: false })).toBe(true);

    // Once match-end modal opens: duplicate background banner is hidden
    expect(shouldDrawAnnouncerBanner(state, { suppressMatchEndBanner: true })).toBe(false);

    // Non-matchEnd banners (e.g. roundEnd) are unaffected
    state.phase = 'roundEnd';
    expect(shouldDrawAnnouncerBanner(state, { suppressMatchEndBanner: true })).toBe(true);
  });
});
