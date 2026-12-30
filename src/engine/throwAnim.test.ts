import { describe, expect, it } from 'vitest';
import { FIGHTERS, ROSTER_ORDER } from './fighters';
import {
  THROW_BODY_LIMITS,
  THROW_CHOREOGRAPHIES,
  THROW_TECH_WINDOW_CANONICAL,
  THROW_TORSO_PIVOT_Y,
  type ThrowAnimSample,
  type ThrowStage,
  type ThrowVictimPoseKind,
  applyThrowEase,
  createThrowAnimSample,
  createThrowGhostSample,
  getThrowChoreography,
  resolveVictimThrowPose,
  sampleThrowAnim,
  sampleThrowGhost,
} from './throwAnim';
import type { FighterId, SpriteSheetKey, VfxEventType } from './types';

const VALID_SHEETS: readonly SpriteSheetKey[] = [
  'idle',
  'walk',
  'attacks',
  'specials',
  'reactions',
];

const VALID_VFX_TYPES: readonly VfxEventType[] = [
  'hitSpark',
  'blockSpark',
  'parrySpark',
  'throwTech',
  'wallBounce',
  'exFlash',
  'armorHit',
  'superFlash',
  'dust',
  'koBurst',
  'projectileClash',
  'moveCallout',
  'slashTrail',
  'flameBurst',
  'mineDetonate',
  'shadowBlink',
  'burstDash',
  'jumpCancel',
];

function assertAllFinite(sample: ThrowAnimSample, label: string): void {
  const nums: Array<[string, number]> = [
    ['timelineFrame', sample.timelineFrame],
    ['duration', sample.duration],
    ['phaseIndex', sample.phaseIndex],
    ['phaseProgress', sample.phaseProgress],
    ['phaseEased', sample.phaseEased],
    ['totalProgress', sample.totalProgress],
    ['attackerFrame', sample.attackerFrame],
    ['attackerOffsetX', sample.attackerOffsetX],
    ['attackerOffsetY', sample.attackerOffsetY],
    ['attackerRotate', sample.attackerRotate],
    ['attackerSkewX', sample.attackerSkewX],
    ['attackerScaleX', sample.attackerScaleX],
    ['attackerScaleY', sample.attackerScaleY],
    ['victimFrame', sample.victimFrame],
    ['victimRelX', sample.victimRelX],
    ['victimRelY', sample.victimRelY],
    ['victimRotate', sample.victimRotate],
    ['victimSkewX', sample.victimSkewX],
    ['victimScaleX', sample.victimScaleX],
    ['victimScaleY', sample.victimScaleY],
    ['victimPivotY', sample.victimPivotY],
    ['ghostCount', sample.ghostCount],
    ['ghostSpacing', sample.ghostSpacing],
    ['ghostLift', sample.ghostLift],
    ['ghostAlpha', sample.ghostAlpha],
    ['cloneFrame', sample.cloneFrame],
    ['cloneRelX', sample.cloneRelX],
    ['cloneRelY', sample.cloneRelY],
    ['cloneAlpha', sample.cloneAlpha],
    ['camZoom', sample.camZoom],
    ['camFocusX', sample.camFocusX],
    ['camFocusY', sample.camFocusY],
    ['shake', sample.shake],
    ['vfxIntensity', sample.vfxIntensity],
  ];
  for (const [field, val] of nums) {
    expect(Number.isFinite(val), `${label}.${field} must be finite (got ${val})`).toBe(true);
  }
}

describe('throw choreography registry & structure', () => {
  it('defines a distinct ThrowChoreography for all 10 roster fighters matching move metadata', () => {
    expect(Object.keys(THROW_CHOREOGRAPHIES).sort()).toEqual([...ROSTER_ORDER].sort());
    expect(ROSTER_ORDER.length).toBe(10);

    const styles = new Set<string>();
    const scripts = new Set<string>();

    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      const throwMove = FIGHTERS[id].moves.throw;
      expect(c.fighterId).toBe(id);
      expect(c.moveName).toBe(throwMove.displayName);
      expect(c.duration).toBeGreaterThanOrEqual(30);
      expect(c.duration).toBeLessThanOrEqual(40);
      expect(c.slamOffsetX).toBeGreaterThanOrEqual(66);
      expect(c.slamOffsetX).toBeLessThanOrEqual(82);
      expect(c.slamHitstop).toBeGreaterThanOrEqual(8);
      expect(c.slamHitstop).toBeLessThanOrEqual(10);
      expect(c.slamShake).toBeGreaterThanOrEqual(9);
      expect(c.slamShake).toBeLessThanOrEqual(13);
      if (c.slamVfxType !== null) {
        expect(VALID_VFX_TYPES).toContain(c.slamVfxType);
      }

      styles.add(c.style);
      scripts.add(c.phases.map((p) => p.name).join('>'));
    }

    expect(styles.size).toBe(10);
    expect(scripts.size).toBe(10);
  });

  it('has contiguous non-overlapping phases [0, duration) with clinch [0, 7) and all 4 stages', () => {
    const requiredStages: readonly ThrowStage[] = ['clinch', 'setup', 'apex', 'slam'];

    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      expect(c.phases.length).toBeGreaterThanOrEqual(4);
      expect(c.phases[0].start).toBe(0);
      expect(c.phases[0].end).toBe(THROW_TECH_WINDOW_CANONICAL);
      expect(c.phases[0].stage).toBe('clinch');
      expect(c.phases[0].attackerFrom.y).toBe(0);
      expect(c.phases[0].attackerTo.y).toBe(0);
      expect(c.phases[c.phases.length - 1].end).toBe(c.duration);
      expect(c.phases[c.phases.length - 1].stage).toBe('slam');

      const seenStages = new Set<ThrowStage>();
      for (let i = 0; i < c.phases.length; i++) {
        const p = c.phases[i];
        expect(p.end, `${id} phase ${p.name}`).toBeGreaterThan(p.start);
        if (i > 0) {
          expect(p.start, `${id} phase ${p.name} contiguous`).toBe(c.phases[i - 1].end);
        }
        seenStages.add(p.stage);
      }
      for (const stage of requiredStages) {
        expect(seenStages.has(stage), `${id} missing stage ${stage}`).toBe(true);
      }
    }
  });

  it('uses valid sprite sheets/frames and at least 3 distinct attacker poses per fighter', () => {
    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      const seenPoses = new Set<string>();

      for (const p of c.phases) {
        expect(p.attackerPoses.length).toBeGreaterThan(0);
        for (const ref of p.attackerPoses) {
          expect(VALID_SHEETS).toContain(ref.sheet);
          expect(Number.isInteger(ref.frame)).toBe(true);
          expect(ref.frame).toBeGreaterThanOrEqual(0);
          expect(ref.frame).toBeLessThan(4);
          seenPoses.add(`${ref.sheet}:${ref.frame}`);
        }
        if (p.clone) {
          expect(VALID_SHEETS).toContain(p.clone.pose.sheet);
          expect(p.clone.pose.frame).toBeGreaterThanOrEqual(0);
          expect(p.clone.pose.frame).toBeLessThan(4);
        }
      }

      expect(seenPoses.size, `${id} distinct attacker poses`).toBeGreaterThanOrEqual(3);
    }
  });

  it('respects HANA and REXX custom attackFrameMap layouts', () => {
    const hanaMap = FIGHTERS.hana.attackFrameMap!;
    const rexxMap = FIGHTERS.rexx.attackFrameMap!;
    expect(hanaMap).toEqual({ jab: 0, kick: 1, low: 2, heavy: 3 });
    expect(rexxMap).toEqual({ jab: 0, kick: 1, low: 2, heavy: 3 });

    // HANA: naginata hook clinch uses heavy (attacks[3]); slam transitions kick (attacks[1]) -> heavy (attacks[3])
    const hana = getThrowChoreography('hana');
    expect(hana.phases[0].attackerPoses[0]).toEqual({ sheet: 'attacks', frame: hanaMap.heavy });
    const hanaSlamPoses = hana.phases[hana.phases.length - 1].attackerPoses;
    expect(hanaSlamPoses).toContainEqual({ sheet: 'attacks', frame: hanaMap.kick });
    expect(hanaSlamPoses).toContainEqual({ sheet: 'attacks', frame: hanaMap.heavy });

    // REXX: hilt clinch uses jab (attacks[0]); iaido crouch uses low (attacks[2]); slash-through uses heavy (attacks[3])
    const rexx = getThrowChoreography('rexx');
    expect(rexx.phases[0].attackerPoses[0]).toEqual({ sheet: 'attacks', frame: rexxMap.jab });
    expect(rexx.phases[1].attackerPoses).toContainEqual({ sheet: 'attacks', frame: rexxMap.low });
    expect(rexx.phases[2].attackerPoses).toContainEqual({ sheet: 'attacks', frame: rexxMap.heavy });
  });

  it('resolves victim throw poses respecting NYX and KAGE knockdown & launched reaction indices', () => {
    const kinds: readonly ThrowVictimPoseKind[] = ['brace', 'recoil', 'airborne', 'knockdown'];

    for (const victimId of ROSTER_ORDER) {
      for (const kind of kinds) {
        const pose = resolveVictimThrowPose(victimId, kind);
        expect(pose.sheet).toBe('reactions');
        expect(pose.frameIndex).toBeGreaterThanOrEqual(0);
        expect(pose.frameIndex).toBeLessThan(4);
      }

      expect(resolveVictimThrowPose(victimId, 'brace').frameIndex).toBe(0);
      expect(resolveVictimThrowPose(victimId, 'recoil').frameIndex).toBe(1);

      if (victimId === 'nyx' || victimId === 'kage') {
        expect(resolveVictimThrowPose(victimId, 'airborne').frameIndex).toBe(2);
        expect(resolveVictimThrowPose(victimId, 'knockdown').frameIndex).toBe(3);
      } else {
        expect(resolveVictimThrowPose(victimId, 'airborne').frameIndex).toBe(1);
        expect(resolveVictimThrowPose(victimId, 'knockdown').frameIndex).toBe(2);
      }
    }
  });
});

describe('mid-throw beat timing', () => {
  it('places every beat strictly after the 7-frame tech window and within throw duration', () => {
    const sample = createThrowAnimSample();

    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      expect(c.beats.length, `${id} should have at least 1 mid-throw beat`).toBeGreaterThanOrEqual(1);

      let prevFrame = THROW_TECH_WINDOW_CANONICAL;
      for (const b of c.beats) {
        expect(b.frame, `${id} beat must fire after 7f tech window`).toBeGreaterThan(
          THROW_TECH_WINDOW_CANONICAL,
        );
        expect(b.frame, `${id} beat must fire before slam completion`).toBeLessThan(c.duration);
        expect(b.frame, `${id} beats must be strictly increasing`).toBeGreaterThan(prevFrame);
        expect(VALID_VFX_TYPES).toContain(b.vfxType);
        expect(Number.isFinite(b.offsetX)).toBe(true);
        expect(Number.isFinite(b.offsetY)).toBe(true);
        expect(b.shake).toBeGreaterThan(0);
        expect(b.shakeFrames).toBeGreaterThan(0);
        prevFrame = b.frame;

        sampleThrowAnim(id, 'kael', b.frame, b.frame, sample);
        expect(sample.activeBeat).toEqual(b);
      }

      // No beat should ever surface during the 7f clinch tech window.
      for (let f = 0; f < THROW_TECH_WINDOW_CANONICAL; f++) {
        sampleThrowAnim(id, 'kael', f, f, sample);
        expect(sample.inTechWindow).toBe(true);
        expect(sample.activeBeat).toBeNull();
      }
    }
  });
});

describe('frame-by-frame sampling, bounds, trajectories & determinism', () => {
  it('samples every frame of all 10 throws with finite, bounded transforms and zero allocation reuse', () => {
    const sample = createThrowAnimSample();
    const victimsToTest: readonly FighterId[] = ['kael', 'nyx', 'kage'];

    for (const attackerId of ROSTER_ORDER) {
      const c = getThrowChoreography(attackerId);

      for (const victimId of victimsToTest) {
        let prevTotalProg = -1;
        let minVictimRelY = Infinity;
        let maxAbsAttackerMotion = 0;

        for (let f = 0; f < c.duration; f++) {
          const returned = sampleThrowAnim(attackerId, victimId, f, f * 3, sample);
          expect(returned).toBe(sample);
          expect(sample.active).toBe(true);
          expect(sample.attackerId).toBe(attackerId);
          expect(sample.victimId).toBe(victimId);
          expect(sample.timelineFrame).toBe(f);
          expect(sample.inTechWindow).toBe(f < THROW_TECH_WINDOW_CANONICAL);

          assertAllFinite(sample, `${attackerId}->${victimId}@${f}`);

          // Monotonic total progress
          expect(sample.totalProgress).toBeGreaterThan(prevTotalProg);
          prevTotalProg = sample.totalProgress;

          // Valid sprite sheets & indices
          expect(VALID_SHEETS).toContain(sample.attackerSheet);
          expect(sample.attackerFrame).toBeGreaterThanOrEqual(0);
          expect(sample.attackerFrame).toBeLessThan(4);
          expect(sample.victimSheet).toBe('reactions');
          expect(sample.victimFrame).toBeGreaterThanOrEqual(0);
          expect(sample.victimFrame).toBeLessThan(4);

          // Hard safety bounds
          expect(Math.abs(sample.attackerOffsetX)).toBeLessThanOrEqual(THROW_BODY_LIMITS.attackerOffsetX);
          expect(Math.abs(sample.attackerOffsetY)).toBeLessThanOrEqual(THROW_BODY_LIMITS.attackerOffsetY);
          expect(Math.abs(sample.attackerRotate)).toBeLessThanOrEqual(THROW_BODY_LIMITS.attackerRotate);
          expect(Math.abs(sample.attackerSkewX)).toBeLessThanOrEqual(THROW_BODY_LIMITS.skewX);
          expect(sample.attackerScaleX).toBeGreaterThanOrEqual(THROW_BODY_LIMITS.scaleMin);
          expect(sample.attackerScaleX).toBeLessThanOrEqual(THROW_BODY_LIMITS.scaleMax);
          expect(sample.attackerScaleY).toBeGreaterThanOrEqual(THROW_BODY_LIMITS.scaleMin);
          expect(sample.attackerScaleY).toBeLessThanOrEqual(THROW_BODY_LIMITS.scaleMax);

          expect(Math.abs(sample.victimRelX)).toBeLessThanOrEqual(THROW_BODY_LIMITS.victimRelX);
          expect(sample.victimRelY).toBeGreaterThanOrEqual(THROW_BODY_LIMITS.victimRelYMin);
          expect(sample.victimRelY).toBeLessThanOrEqual(THROW_BODY_LIMITS.victimRelYMax);
          expect(Math.abs(sample.victimRotate)).toBeLessThanOrEqual(THROW_BODY_LIMITS.victimRotate);
          expect(Math.abs(sample.victimSkewX)).toBeLessThanOrEqual(THROW_BODY_LIMITS.skewX);
          expect(sample.victimScaleX).toBeGreaterThanOrEqual(THROW_BODY_LIMITS.scaleMin);
          expect(sample.victimScaleX).toBeLessThanOrEqual(THROW_BODY_LIMITS.scaleMax);
          expect(sample.victimScaleY).toBeGreaterThanOrEqual(THROW_BODY_LIMITS.scaleMin);
          expect(sample.victimScaleY).toBeLessThanOrEqual(THROW_BODY_LIMITS.scaleMax);
          expect(sample.victimPivotY).toBe(THROW_TORSO_PIVOT_Y);

          expect(sample.camZoom).toBeGreaterThanOrEqual(1);
          expect(sample.camZoom).toBeLessThanOrEqual(THROW_BODY_LIMITS.camZoomMax);
          expect(sample.shake).toBeGreaterThanOrEqual(0);
          expect(sample.shake).toBeLessThanOrEqual(THROW_BODY_LIMITS.maxShake);
          expect(sample.vfxIntensity).toBeGreaterThanOrEqual(0);
          expect(sample.vfxIntensity).toBeLessThanOrEqual(1);

          minVictimRelY = Math.min(minVictimRelY, sample.victimRelY);
          maxAbsAttackerMotion = Math.max(
            maxAbsAttackerMotion,
            Math.abs(sample.attackerOffsetX),
            Math.abs(sample.attackerOffsetY),
          );
        }

        // Every throw elevates the victim meaningfully mid-throw
        expect(minVictimRelY, `${attackerId} victim apex lift`).toBeLessThanOrEqual(-60);
        expect(maxAbsAttackerMotion, `${attackerId} attacker motion`).toBeGreaterThan(5);

        // Final frame lands victim in front at exact slamOffsetX, near ground, knockdown pose, attacker grounded
        sampleThrowAnim(attackerId, victimId, c.duration - 1, 0, sample);
        expect(sample.stage).toBe('slam');
        expect(sample.victimRelX).toBeCloseTo(c.slamOffsetX, 4);
        expect(sample.victimRelX).toBeGreaterThan(0);
        expect(sample.victimRelY).toBeGreaterThanOrEqual(-20);
        expect(sample.victimRelY).toBeLessThanOrEqual(0);
        expect(sample.victimPoseKind).toBe('knockdown');
        expect(sample.victimInFront).toBe(true);
        expect(sample.attackerOffsetY).toBe(0);
      }
    }
  });

  it('produces identical results for identical inputs (deterministic) and distinct trajectories across fighters', () => {
    const signatures = new Set<string>();

    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      const a = sampleThrowAnim(id, 'kael', 18, 42);
      const b = sampleThrowAnim(id, 'kael', 18, 42);
      expect(a).toEqual(b);

      // Fingerprint trajectory at clinch, mid, apex, slam
      const pts = [3, 12, 20, c.duration - 1].map((f) => {
        const s = sampleThrowAnim(id, 'kael', f, 0);
        return `${s.attackerSheet}${s.attackerFrame}:${Math.round(s.victimRelX)},${Math.round(s.victimRelY)}`;
      });
      signatures.add(pts.join('|'));
    }

    expect(signatures.size).toBe(10);
  });

  it('handles out-of-range, negative, NaN, and Infinity inputs without NaN or throwing', () => {
    const sample = createThrowAnimSample();
    const badFrames = [-10, -1, 999, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

    for (const id of ROSTER_ORDER) {
      for (const bad of badFrames) {
        sampleThrowAnim(id, 'yumi', bad, Number.NaN, sample);
        expect(sample.active).toBe(false);
        assertAllFinite(sample, `${id}@${bad}`);
      }
    }
  });
});

describe('ghosts, clones, layering & easing', () => {
  it('samples valid trailing ghosts with decaying alpha, alternating palette, and inactive out-of-range handling', () => {
    const sample = createThrowAnimSample();
    const ghost = createThrowGhostSample();

    for (const id of ROSTER_ORDER) {
      const c = getThrowChoreography(id);
      let sawGhosts = false;

      for (let f = 0; f < c.duration; f++) {
        sampleThrowAnim(id, 'kael', f, f, sample);
        let prevAlpha = Number.POSITIVE_INFINITY;

        for (let k = 1; k <= sample.ghostCount; k++) {
          sawGhosts = true;
          const out = sampleThrowGhost(sample, k, ghost);
          expect(out).toBe(ghost);
          expect(out.active).toBe(true);
          expect(out.offsetX).toBeLessThanOrEqual(0);
          expect(out.alpha).toBeGreaterThan(0);
          expect(out.alpha).toBeLessThanOrEqual(prevAlpha);
          expect(out.colorIndex).toBe(k % 2 === 1 ? 0 : 1);
          expect(VALID_SHEETS).toContain(out.sheet);
          expect(out.frameIndex).toBeGreaterThanOrEqual(0);
          expect(out.frameIndex).toBeLessThan(4);
          expect(Number.isFinite(out.offsetX)).toBe(true);
          expect(Number.isFinite(out.offsetY)).toBe(true);
          expect(Number.isFinite(out.rotate)).toBe(true);
          prevAlpha = out.alpha;
        }

        // Out-of-range indices return inactive ghost
        expect(sampleThrowGhost(sample, 0, ghost).active).toBe(false);
        expect(sampleThrowGhost(sample, 0, ghost).alpha).toBe(0);
        expect(sampleThrowGhost(sample, sample.ghostCount + 1, ghost).active).toBe(false);
        expect(sampleThrowGhost(sample, Number.NaN, ghost).active).toBe(false);
      }

      expect(sawGhosts, `${id} should emit attacker ghosts during cinematic phases`).toBe(true);
    }
  });

  it('activates articulated clone descriptors for Kage shadow-clone pin and Yumi flash-step holo', () => {
    const kageClinch = sampleThrowAnim('kage', 'kael', 3, 0);
    expect(kageClinch.cloneActive).toBe(true);
    expect(kageClinch.cloneKind).toBe('shadow');
    expect(kageClinch.cloneFacingSign).toBe(-1);
    expect(kageClinch.cloneAlpha).toBeGreaterThan(0.5);

    const yumiVault = sampleThrowAnim('yumi', 'kael', 9, 0);
    expect(yumiVault.cloneActive).toBe(true);
    expect(yumiVault.cloneKind).toBe('holo');
    expect(yumiVault.cloneAlpha).toBeGreaterThan(0.2);

    const kaelClinch = sampleThrowAnim('kael', 'yumi', 3, 0);
    expect(kaelClinch.cloneActive).toBe(false);
    expect(kaelClinch.cloneKind).toBe('none');
  });

  it('supports victimInFront depth transitions across phases', () => {
    // Kael clinch puts attacker in front (false), slam puts victim in front (true)
    expect(sampleThrowAnim('kael', 'yumi', 2, 0).victimInFront).toBe(false);
    expect(sampleThrowAnim('kael', 'yumi', 30, 0).victimInFront).toBe(true);

    // Rexx iaido slash-through puts attacker slashing in front (false), then victim crashes in front (true)
    expect(sampleThrowAnim('rexx', 'kael', 20, 0).victimInFront).toBe(false);
    expect(sampleThrowAnim('rexx', 'kael', 32, 0).victimInFront).toBe(true);
  });

  it('maps applyThrowEase monotonically from 0 to 1 for every easing curve', () => {
    for (const ease of ['linear', 'in', 'out', 'inOut', 'snap'] as const) {
      expect(applyThrowEase(ease, 0)).toBe(0);
      expect(applyThrowEase(ease, 1)).toBe(1);
      expect(applyThrowEase(ease, -0.5)).toBe(0);
      expect(applyThrowEase(ease, 1.5)).toBe(1);
      let prev = -1;
      for (let i = 0; i <= 20; i++) {
        const v = applyThrowEase(ease, i / 20);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });
});
