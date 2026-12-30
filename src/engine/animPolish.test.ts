import { describe, expect, it } from 'vitest';
import {
  computeAttackRecoveryPose,
  computeCrouchExitTransform,
  computeDashTransform,
  computeHitstopShake,
  computeKnockdownSettleTransform,
  computeSmearArcWindow,
  computeSpecialStatePose,
  computeTurnaroundTransform,
  computeWakeupTransform,
  computeWalkBob,
  getFootAnchorOffsetY,
  getStageAtmosphereProfile,
  STAGE_ATMOSPHERE_PROFILES,
} from './animPolish';
import { ROSTER_ORDER } from './fighters';
import { STAGE_ORDER } from './stages';

describe('animPolish', () => {
  describe('getFootAnchorOffsetY', () => {
    it('returns 0 when airborne for all fighters', () => {
      for (const id of ROSTER_ORDER) {
        expect(getFootAnchorOffsetY(id, 'idle', 0, false, false)).toBe(0);
        expect(getFootAnchorOffsetY(id, 'reactions', 2, false, true)).toBe(0);
      }
    });

    it('compensates 1px sprite baseline on grounded Raja and Kurogane frames without affecting aerial specials[2]', () => {
      expect(getFootAnchorOffsetY('raja', 'idle', 0, true, false)).toBe(3);
      expect(getFootAnchorOffsetY('kurogane', 'walk', 2, true, false)).toBe(3);
      expect(getFootAnchorOffsetY('raja', 'specials', 2, true, false)).toBe(0);
      expect(getFootAnchorOffsetY('kurogane', 'specials', 2, true, false)).toBe(0);
      expect(getFootAnchorOffsetY('kael', 'idle', 0, true, false)).toBe(0);
      expect(getFootAnchorOffsetY('volt', 'idle', 0, true, false)).toBe(0);
      expect(getFootAnchorOffsetY('hana', 'idle', 0, true, false)).toBe(0);
      expect(getFootAnchorOffsetY('rexx', 'idle', 0, true, false)).toBe(0);
    });

    it('seats Nyx and Kage grounded knockdown/KO reactions[2] flush on the floor', () => {
      expect(getFootAnchorOffsetY('nyx', 'reactions', 2, true, true)).toBe(10);
      expect(getFootAnchorOffsetY('kage', 'reactions', 2, true, true)).toBe(10);
      expect(getFootAnchorOffsetY('nyx', 'reactions', 1, true, true)).toBe(0);
      expect(getFootAnchorOffsetY('kael', 'reactions', 2, true, true)).toBe(0);
    });
  });

  describe('procedural transitions', () => {
    it('turnaround pinches early, rebounds gently, and returns neutral at 0', () => {
      const start = computeTurnaroundTransform(5, 5);
      const mid = computeTurnaroundTransform(2, 5);
      const end = computeTurnaroundTransform(0, 5);

      expect(start.scaleX).toBeLessThan(0.85);
      expect(mid.scaleX).toBeGreaterThan(1.0);
      expect(end).toEqual({ scaleX: 1, scaleY: 1, skewX: 0 });
    });

    it('wakeup rises smoothly from compressed posture to standing neutral', () => {
      const early = computeWakeupTransform(8, 8);
      const late = computeWakeupTransform(2, 8);
      const done = computeWakeupTransform(0, 8);

      expect(early.scaleY).toBeLessThan(0.98);
      expect(early.offsetY).toBeGreaterThan(5);
      expect(late.scaleY).toBeGreaterThan(0.99);
      expect(done).toEqual({ offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0 });
    });

    it('wakeup rise has no sudden jump when its pop begins', () => {
      const steps = 200;
      let prev = computeWakeupTransform(steps, steps);
      for (let left = steps - 1; left >= 1; left--) {
        const cur = computeWakeupTransform(left, steps);
        expect(Math.abs(cur.scaleY - prev.scaleY)).toBeLessThan(0.01);
        prev = cur;
      }
    });

    it('burst dashes carry their extra lean into the brake', () => {
      const normal = computeDashTransform('forward', 9, 3);
      const burst = computeDashTransform('forward', 9, 3, true);
      expect(burst.skewX).toBeLessThan(normal.skewX);
      expect(burst.offsetX).toBeGreaterThan(normal.offsetX);
    });

    it('knockdown settle compresses on slam then does a subtle micro-bounce', () => {
      const slam = computeKnockdownSettleTransform(8, 8);
      const bounce = computeKnockdownSettleTransform(3, 8);
      const flat = computeKnockdownSettleTransform(0, 8);

      expect(slam.scaleY).toBeLessThan(0.98);
      expect(slam.scaleX).toBeGreaterThan(1.02);
      expect(bounce.offsetY).toBeLessThan(0);
      expect(flat).toEqual({ offsetY: 0, scaleX: 1, scaleY: 1 });
    });

    it('crouch exit stretches smoothly and returns neutral at 0', () => {
      const rise = computeCrouchExitTransform(4, 4);
      const done = computeCrouchExitTransform(0, 4);

      expect(rise.scaleY).toBeGreaterThan(1.02);
      expect(rise.scaleX).toBeLessThan(0.98);
      expect(done).toEqual({ scaleX: 1, scaleY: 1 });
    });

    it('forward dash shifts from launch burst to sprint lean to braking brace', () => {
      const launch = computeDashTransform('forward', 0, 10);
      const mid = computeDashTransform('forward', 5, 6);
      const brake = computeDashTransform('forward', 9, 1);

      expect(launch.scaleX).toBeGreaterThan(mid.scaleX);
      expect(mid.skewX).toBeLessThan(-0.15);
      expect(brake.skewX).toBeGreaterThan(mid.skewX);
    });

    it('backward dash follows a smooth hop arc starting and ending near ground', () => {
      const start = computeDashTransform('backward', 0, 10);
      const apex = computeDashTransform('backward', 5, 5);
      const end = computeDashTransform('backward', 10, 0);

      expect(Math.abs(start.offsetY)).toBeLessThan(0.01);
      expect(apex.offsetY).toBeLessThan(-6);
      expect(Math.abs(end.offsetY)).toBeLessThan(0.01);
    });

    it('walk bob plants feet on contact phases (0, 1) and lifts gently mid-stride (0.5)', () => {
      const contact0 = computeWalkBob('forward', 0);
      const midStride = computeWalkBob('forward', 0.5);
      const contact1 = computeWalkBob('forward', 1);

      expect(Math.abs(contact0.offsetY)).toBeLessThan(0.01);
      expect(midStride.offsetY).toBeLessThan(-1.5);
      expect(Math.abs(contact1.offsetY)).toBeLessThan(0.01);
    });

    it('special states (parry, throwAttempt, thrown, throwTech) produce distinct dynamic poses', () => {
      const parry = computeSpecialStatePose('parry', 0, 10);
      const throwReach = computeSpecialStatePose('throwAttempt', 3, 10);
      const thrownA = computeSpecialStatePose('thrown', 2, 10);
      const thrownB = computeSpecialStatePose('thrown', 2, 11);
      const tech = computeSpecialStatePose('throwTech', 1, 10);

      expect(parry.scaleX).toBeGreaterThan(1.02);
      expect(throwReach.offsetX).toBeGreaterThan(6);
      expect(thrownA.offsetX).toBe(-thrownB.offsetX);
      expect(tech.offsetX).toBeLessThan(-5);
    });

    it('attack recovery carries vertical offset smoothly back to 0', () => {
      const launchStart = computeAttackRecoveryPose(0, 1.0, 'launcher');
      const launchEnd = computeAttackRecoveryPose(1, 1.0, 'launcher');
      const sweepStart = computeAttackRecoveryPose(0, 1.0, 'sweep');

      expect(launchStart.offsetY).toBeLessThan(-4);
      expect(launchEnd.offsetY).toBeCloseTo(0, 5);
      expect(sweepStart.offsetY).toBeGreaterThan(1.5);
    });
  });

  describe('computeHitstopShake', () => {
    it('scales defender recoil by strength and decays cleanly to zero', () => {
      const light = computeHitstopShake(4, 4, 2, 'light', 'defender');
      const heavy = computeHitstopShake(8, 8, 2, 'heavy', 'defender');
      const superHit = computeHitstopShake(12, 12, 2, 'super', 'defender');
      const none = computeHitstopShake(0, 8, 2, 'heavy', 'defender');

      expect(Math.abs(light.x)).toBeLessThan(Math.abs(heavy.x));
      expect(Math.abs(heavy.x)).toBeLessThan(Math.abs(superHit.x));
      expect(light.y).toBe(0);
      expect(Math.abs(superHit.y)).toBeGreaterThan(0);
      expect(none).toEqual({ x: 0, y: 0 });
    });

    it('gives attacker subtle recoil on heavy/super but none on light', () => {
      expect(computeHitstopShake(4, 4, 2, 'light', 'attacker')).toEqual({ x: 0, y: 0 });
      expect(Math.abs(computeHitstopShake(8, 8, 2, 'heavy', 'attacker').x)).toBeGreaterThanOrEqual(1);
    });
  });

  describe('computeSmearArcWindow', () => {
    it('sweeps leading edge ahead of trailing edge within bounds', () => {
      const start = -1.2;
      const end = 1.0;
      const w0 = computeSmearArcWindow(start, end, 0.05);
      const wMid = computeSmearArcWindow(start, end, 0.5);
      const wEnd = computeSmearArcWindow(start, end, 0.95);

      expect(w0.startAng).toBeCloseTo(start, 2);
      expect(w0.endAng).toBeLessThan(wMid.endAng);
      expect(wMid.endAng).toBeLessThanOrEqual(end + 1e-6);
      expect(wEnd.startAng).toBeGreaterThan(w0.startAng);
      expect(wEnd.thicknessScale).toBeLessThan(w0.thicknessScale);
    });
  });

  describe('STAGE_ATMOSPHERE_PROFILES', () => {
    it('covers all 10 stages with valid reflection tints, directional key lighting, dust palettes, and particle modes', () => {
      const hexRe = /^#[0-9a-fA-F]{6}$/;
      const validDustStyles = ['wet', 'ember', 'ice', 'electric'];
      expect(STAGE_ORDER.length).toBe(10);
      for (const stageId of STAGE_ORDER) {
        const profile = getStageAtmosphereProfile(stageId);
        expect(STAGE_ATMOSPHERE_PROFILES[stageId]).toBe(profile);
        expect(profile.reflectionTint.startsWith('#')).toBe(true);
        expect(profile.reflectionBaseAlpha).toBeGreaterThan(0.1);
        expect(profile.reflectionBaseAlpha).toBeLessThan(0.3);
        expect(profile.groundBounceAlpha).toBeGreaterThan(0.1);
        expect([-1, 0, 1]).toContain(profile.keyLightDirX);
        expect(profile.rimColor.startsWith('#')).toBe(true);
        expect(profile.rimAlpha).toBeGreaterThanOrEqual(0.16);
        expect(profile.rimAlpha).toBeLessThanOrEqual(0.28);
        expect(profile.shadeTint.startsWith('#')).toBe(true);
        expect(profile.dustBaseColor).toMatch(hexRe);
        expect(profile.dustShadeColor).toMatch(hexRe);
        expect(profile.dustAccentColor).toMatch(hexRe);
        expect(validDustStyles).toContain(profile.dustStyle);
      }
    });
  });
});
