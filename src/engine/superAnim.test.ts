import { describe, expect, it } from 'vitest';
import { FIGHTERS, ROSTER_ORDER } from './fighters';
import {
  SUPER_BODY_LIMITS,
  SUPER_CHOREOGRAPHIES,
  SUPER_MAX_GHOSTS,
  SUPER_MAX_SHAKE,
  SUPER_MAX_ZOOM,
  SuperAnimFrame,
  applySuperEase,
  createSuperAnimFrame,
  createSuperGhost,
  getSuperChoreography,
  sampleSuperAnim,
  sampleSuperGhost,
  superTimelineFrame,
} from './superAnim';
import type { FighterId, SpriteSheetKey } from './types';

const SHEETS: readonly SpriteSheetKey[] = ['idle', 'walk', 'attacks', 'specials', 'reactions'];

/** Samples timeline frame `tl` the same way the renderer does (flash = negative timeline). */
function sampleAt(id: FighterId, tl: number, facing: 1 | -1 = 1, out = createSuperAnimFrame()) {
  return tl < 0 ? sampleSuperAnim(id, 0, -tl, facing, out) : sampleSuperAnim(id, tl, 0, facing, out);
}

function timelineRange(id: FighterId): number[] {
  const c = getSuperChoreography(id);
  const out: number[] = [];
  for (let tl = -c.flashFrames; tl < c.totalFrames; tl++) out.push(tl);
  return out;
}

function snapshot(f: SuperAnimFrame): Record<string, unknown> {
  const { choreo: _c, phase: _p, ...rest } = f;
  return { ...rest };
}

describe('super choreography data', () => {
  it('defines a choreography for every roster fighter matching its real super move data', () => {
    expect(Object.keys(SUPER_CHOREOGRAPHIES).sort()).toEqual([...ROSTER_ORDER].sort());
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      const move = FIGHTERS[id].moves.super;
      expect(c.fighterId).toBe(id);
      expect(c.moveName).toBe(move.displayName);
      expect(c.totalFrames).toBe(move.totalFrames);
      expect(c.flashFrames).toBe(move.superFlashFrames);
      expect(c.palette.primary).toBe(FIGHTERS[id].accentColor);
      expect(c.palette.secondary).toBe(FIGHTERS[id].secondaryColor);
    }
  });

  it('covers the whole flash + move timeline with contiguous, non-overlapping phases', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      expect(c.phases[0].start).toBe(-c.flashFrames);
      expect(c.phases[c.phases.length - 1].end).toBe(c.totalFrames);
      for (let i = 0; i < c.phases.length; i++) {
        const p = c.phases[i];
        expect(p.end).toBeGreaterThan(p.start);
        if (i > 0) expect(p.start).toBe(c.phases[i - 1].end);
        // Flash phases live strictly in the negative (freeze) timeline.
        if (p.stage === 'flash') expect(p.end).toBeLessThanOrEqual(0);
        else expect(p.start).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('only references real sprite sheets and frames', () => {
    for (const id of ROSTER_ORDER) {
      for (const p of getSuperChoreography(id).phases) {
        expect(p.poses.length).toBeGreaterThan(0);
        for (const ref of p.poses) {
          expect(SHEETS).toContain(ref.sheet);
          expect(ref.frame).toBeGreaterThanOrEqual(0);
          expect(ref.frame).toBeLessThan(4);
        }
      }
    }
  });

  it('gives every fighter a multi-phase super: 2+ flash phases, 3+ attack phases, finisher and recovery', () => {
    for (const id of ROSTER_ORDER) {
      const stages = getSuperChoreography(id).phases.map((p) => p.stage);
      expect(stages.filter((s) => s === 'flash').length).toBeGreaterThanOrEqual(2);
      expect(
        stages.filter((s) => s === 'startup' || s === 'active' || s === 'finisher').length,
      ).toBeGreaterThanOrEqual(3);
      expect(stages).toContain('finisher');
      expect(stages[stages.length - 1]).toBe('recovery');
    }
  });

  it('uses at least 3 distinct articulated sprite poses per super', () => {
    for (const id of ROSTER_ORDER) {
      const seen = new Set<string>();
      for (const tl of timelineRange(id)) {
        const f = sampleAt(id, tl);
        seen.add(`${f.sheet}:${f.frameIndex}`);
      }
      expect(seen.size).toBeGreaterThanOrEqual(3);
    }
  });

  it('gives every fighter a unique phase script (each super is distinct)', () => {
    const scripts = ROSTER_ORDER.map((id) =>
      getSuperChoreography(id)
        .phases.map((p) => p.name)
        .join('>'),
    );
    expect(new Set(scripts).size).toBe(ROSTER_ORDER.length);
    const allNames = ROSTER_ORDER.flatMap((id) =>
      getSuperChoreography(id).phases.filter((p) => p.stage === 'finisher').map((p) => p.name),
    );
    expect(new Set(allNames).size).toBe(allNames.length);
  });
});

describe('super choreography syncs with real frame data', () => {
  it('lands strikes only on real hit windows or projectile spawns', () => {
    for (const id of ROSTER_ORDER) {
      const move = FIGHTERS[id].moves.super;
      const c = getSuperChoreography(id);
      expect(c.strikes.length).toBeGreaterThanOrEqual(2);
      for (const st of c.strikes) {
        const inWindow = move.hitWindows.some((w) => st.frame >= w.startFrame && st.frame < w.endFrame);
        const atProjectile = move.projectile ? Math.abs(move.projectile.spawnFrame - st.frame) <= 1 : false;
        expect(inWindow || atProjectile, `${id} strike @${st.frame}`).toBe(true);
      }
      for (let i = 1; i < c.strikes.length; i++) {
        expect(c.strikes[i].frame).toBeGreaterThan(c.strikes[i - 1].frame);
      }
    }
  });

  it('syncs hit/projectile impact frames to the real move data and keeps impacts brief', () => {
    for (const id of ROSTER_ORDER) {
      const move = FIGHTERS[id].moves.super;
      const c = getSuperChoreography(id);
      expect(c.impacts.length).toBeGreaterThanOrEqual(2);
      for (const im of c.impacts) {
        expect(im.duration).toBeGreaterThanOrEqual(2);
        expect(im.duration).toBeLessThanOrEqual(4);
        expect(im.strength).toBeGreaterThan(0);
        expect(im.strength).toBeLessThanOrEqual(1);
        expect(im.frame).toBeGreaterThanOrEqual(0);
        expect(im.frame).toBeLessThan(c.totalFrames);
        if (im.sync === 'hit') {
          expect(move.hitWindows.some((w) => w.startFrame === im.frame)).toBe(true);
        } else if (im.sync === 'projectile') {
          expect(move.projectile?.spawnFrame).toBe(im.frame);
        }
      }
      // Exactly one full-strength climactic impact per super.
      expect(c.impacts.filter((im) => im.strength === 1).length).toBe(1);
    }
  });

  it('starts the finisher burst on the climactic impact inside a finisher phase', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      expect(c.impacts.some((im) => im.frame === c.finisherFrame)).toBe(true);
      const f = sampleAt(id, c.finisherFrame);
      expect(f.stage).toBe('finisher');
      expect(f.burst).toBe(0);
      expect(f.burstActive).toBe(true);
      const later = sampleAt(id, c.finisherFrame + c.burstFrames);
      expect(later.burst).toBe(1);
      expect(later.burstActive).toBe(false);
    }
  });

  it('gives Kurogane manga ink impact frames and the others distinct impact looks', () => {
    expect(getSuperChoreography('kurogane').impacts.every((im) => im.style === 'ink')).toBe(true);
    expect(getSuperChoreography('kage').impacts.some((im) => im.style === 'ink')).toBe(true);
    for (const id of ['kael', 'gaius', 'raja'] as FighterId[]) {
      const climax = getSuperChoreography(id).impacts.find((im) => im.strength === 1);
      expect(climax?.style).toBe('flash');
    }
  });
});

describe('sampleSuperAnim: startup / super flash', () => {
  it('maps the flash freeze to a negative timeline and the move to moveFrame', () => {
    expect(superTimelineFrame(0, 28)).toBe(-28);
    expect(superTimelineFrame(0, 1)).toBe(-1);
    expect(superTimelineFrame(0, 0)).toBe(0);
    expect(superTimelineFrame(17, 0)).toBe(17);
  });

  it('charges monotonically through the flash, zooms the camera in, and powers the aura up', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      let prevCharge = -1;
      let prevAura = -1;
      for (let tl = -c.flashFrames; tl < 0; tl++) {
        const f = sampleAt(id, tl);
        expect(f.active).toBe(true);
        expect(f.stage).toBe('flash');
        expect(f.charge).toBeGreaterThan(prevCharge);
        expect(f.aura).toBeGreaterThanOrEqual(prevAura);
        expect(f.camZoom).toBeGreaterThanOrEqual(1.2);
        prevCharge = f.charge;
        prevAura = f.aura;
      }
      expect(sampleAt(id, -1).charge).toBe(1);
      expect(sampleAt(id, 0).charge).toBe(1);
      // Peak flash zoom is the tightest zoom of the whole super.
      const flashPeak = Math.max(...c.phases.filter((p) => p.stage === 'flash').map((p) => p.cam.zoom));
      const restPeak = Math.max(...c.phases.filter((p) => p.stage !== 'flash').map((p) => p.cam.zoom));
      expect(flashPeak).toBeGreaterThanOrEqual(restPeak);
    }
  });

  it('starts the flash from the neutral stance so activation never pops', () => {
    for (const id of ROSTER_ORDER) {
      const f = sampleAt(id, -getSuperChoreography(id).flashFrames);
      expect(Math.abs(f.offsetX)).toBeLessThanOrEqual(2.5);
      expect(Math.abs(f.offsetY)).toBeLessThanOrEqual(3);
      expect(f.scaleX).toBeCloseTo(1, 1);
      expect(f.scaleY).toBeCloseTo(1, 1);
    }
  });
});

describe('sampleSuperAnim: active multi-phase progression', () => {
  it('walks phases in order with monotonic total progress', () => {
    for (const id of ROSTER_ORDER) {
      let prevPhase = -1;
      let prevTotal = -1;
      for (const tl of timelineRange(id)) {
        const f = sampleAt(id, tl);
        expect(f.phaseIndex).toBeGreaterThanOrEqual(prevPhase);
        expect(f.totalProgress).toBeGreaterThan(prevTotal);
        expect(f.phaseProgress).toBeGreaterThanOrEqual(0);
        expect(f.phaseProgress).toBeLessThan(1);
        prevPhase = f.phaseIndex;
        prevTotal = f.totalProgress;
      }
      expect(prevPhase).toBe(getSuperChoreography(id).phases.length - 1);
    }
  });

  it('lunges forward and leaves afterimage ghosts during the attack phases', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      const attackFrames = timelineRange(id).filter((tl) => {
        const s = sampleAt(id, tl).stage;
        return s === 'active' || s === 'finisher';
      });
      expect(attackFrames.length).toBeGreaterThan(10);
      const maxLunge = Math.max(...attackFrames.map((tl) => Math.abs(sampleAt(id, tl).offsetX)));
      expect(maxLunge).toBeGreaterThanOrEqual(8);
      expect(attackFrames.some((tl) => sampleAt(id, tl).ghostCount >= 3)).toBe(true);
      // Strikes advance as the move plays.
      const last = sampleAt(id, c.totalFrames - 1);
      expect(last.strikeIndex).toBe(c.strikes.length - 1);
    }
  });

  it('snaps the body forward on each strike and decays it over the strike life', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      for (const st of c.strikes) {
        const f = sampleAt(id, st.frame);
        if (!f.phase?.snap) continue;
        expect(f.strikeAge).toBe(0);
        expect(f.strikeT).toBe(0);
        const next = sampleAt(id, st.frame + st.life);
        if (next.phase === f.phase && next.strikeIndex === f.strikeIndex) {
          expect(next.strikeT).toBe(1);
        }
      }
    }
  });

  it('cycles barrage poses for the rush supers', () => {
    const rushPhases: Array<[FighterId, string]> = [
      ['kael', 'plasma-rush'],
      ['yumi', 'tempest-cross'],
      ['kage', 'clone-blitz'],
      ['raja', 'elbow-storm'],
      ['kurogane', 'crescent-obliteration'],
      ['volt', 'volt-barrage'],
      ['hana', 'lotus-flurry'],
      ['rexx', 'sunflare-cuts'],
      ['nyx', 'starblade-waltz'],
    ];
    for (const [id, name] of rushPhases) {
      const p = getSuperChoreography(id).phases.find((ph) => ph.name === name)!;
      const poses = new Set<string>();
      for (let tl = p.start; tl < p.end; tl++) {
        const f = sampleAt(id, tl);
        poses.add(`${f.sheet}:${f.frameIndex}`);
      }
      expect(poses.size, `${id} ${name}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('lifts Kael, Gaius, Raja and Kurogane into their aerial finishers and levitates Nyx', () => {
    const minY = (id: FighterId) => Math.min(...timelineRange(id).map((tl) => sampleAt(id, tl).offsetY));
    expect(minY('kael')).toBeLessThanOrEqual(-30);
    expect(minY('gaius')).toBeLessThanOrEqual(-20);
    expect(minY('kurogane')).toBeLessThanOrEqual(-30);
    expect(minY('raja')).toBeLessThanOrEqual(-12);
    // Nyx glides above the floor through the climax, the slash flurry and the final wind-up
    for (let tl = -12; tl < 36; tl++) expect(sampleAt('nyx', tl).offsetY).toBeLessThan(-10);
  });
});

describe('sampleSuperAnim: peak / finisher impact frames', () => {
  it('reports impact frames exactly during their duration window', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      for (const im of c.impacts) {
        const before = sampleAt(id, im.frame - 1);
        expect(before.impactKey).not.toBe(im.frame);
        for (let a = 0; a < im.duration; a++) {
          const f = sampleAt(id, im.frame + a);
          expect(f.impactKey).toBe(im.frame);
          expect(f.impactStyle).toBe(im.style);
          expect(f.impactAge).toBe(a);
          expect(f.impactStrength).toBe(im.strength);
        }
        const after = sampleAt(id, im.frame + im.duration);
        expect(after.impactKey).not.toBe(im.frame);
      }
    }
  });

  it('peaks shake and darkening around the finisher', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      const finisherShake = Math.max(
        ...timelineRange(id)
          .filter((tl) => tl >= c.finisherFrame - 2 && tl < c.finisherFrame + 8)
          .map((tl) => sampleAt(id, tl).shake),
      );
      const recoveryShake = sampleAt(id, c.totalFrames - 1).shake;
      expect(finisherShake).toBeGreaterThan(recoveryShake);
      expect(sampleAt(id, c.finisherFrame + 3).darken).toBeGreaterThan(0.2);
    }
  });
});

describe('sampleSuperAnim: recovery', () => {
  it('settles back to the neutral stance with the aura and effects fading out', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      const f = sampleAt(id, c.totalFrames - 1);
      expect(f.stage).toBe('recovery');
      expect(Math.abs(f.offsetX)).toBeLessThan(1.5);
      expect(Math.abs(f.offsetY)).toBeLessThan(1.5);
      expect(Math.abs(f.rotate)).toBeLessThan(0.02);
      expect(Math.abs(f.skewX)).toBeLessThan(0.02);
      expect(Math.abs(f.scaleX - 1)).toBeLessThan(0.02);
      expect(Math.abs(f.scaleY - 1)).toBeLessThan(0.02);
      expect(f.aura).toBeLessThan(0.15);
      expect(f.darken).toBeLessThan(0.05);
      expect(f.shake).toBeLessThan(0.5);
      expect(f.ghostAlpha).toBeLessThan(0.1);
      expect(f.camZoom).toBeLessThanOrEqual(1.1);
    }
  });

  it('is inactive and neutral outside the super timeline', () => {
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      for (const tl of [-c.flashFrames - 1, -c.flashFrames - 20, c.totalFrames, c.totalFrames + 30]) {
        const f = sampleAt(id, tl);
        expect(f.active).toBe(false);
        expect(f.offsetX).toBe(0);
        expect(f.offsetY).toBe(0);
        expect(f.scaleX).toBe(1);
        expect(f.scaleY).toBe(1);
        expect(f.ghostCount).toBe(0);
        expect(f.shake).toBe(0);
        expect(f.impactKey).toBe(-1);
      }
    }
  });
});

describe('sampleSuperAnim: facing symmetry & determinism', () => {
  it('mirrors world-space offsets and camera focus exactly with facing, keeping local values identical', () => {
    for (const id of ROSTER_ORDER) {
      for (const tl of timelineRange(id)) {
        const r = sampleAt(id, tl, 1);
        const l = sampleAt(id, tl, -1);
        expect(l.facing).toBe(-1);
        expect(l.worldOffsetX).toBeCloseTo(-r.worldOffsetX, 9);
        expect(l.camFocusWorldX).toBeCloseTo(-r.camFocusWorldX, 9);
        expect(l.offsetX).toBe(r.offsetX);
        expect(l.offsetY).toBe(r.offsetY);
        expect(l.rotate).toBe(r.rotate);
        expect(l.skewX).toBe(r.skewX);
        expect(l.scaleX).toBe(r.scaleX);
        expect(l.scaleY).toBe(r.scaleY);
        expect(l.sheet).toBe(r.sheet);
        expect(l.frameIndex).toBe(r.frameIndex);
        expect(l.impactKey).toBe(r.impactKey);
      }
    }
  });

  it('is deterministic and leaks no state between samples sharing one output object', () => {
    const shared = createSuperAnimFrame();
    for (const id of ROSTER_ORDER) {
      for (const tl of timelineRange(id)) {
        const fresh = snapshot(sampleAt(id, tl, 1));
        // Pollute the shared buffer with another fighter's finisher first.
        sampleAt('kurogane', 26, -1, shared);
        const reused = sampleAt(id, tl, 1, shared);
        expect(reused).toBe(shared);
        expect(snapshot(reused)).toEqual(fresh);
      }
    }
  });

  it('keeps every sampled channel finite and inside its documented bounds', () => {
    const L = SUPER_BODY_LIMITS;
    for (const id of ROSTER_ORDER) {
      const c = getSuperChoreography(id);
      for (let tl = -c.flashFrames - 3; tl < c.totalFrames + 3; tl++) {
        const f = sampleAt(id, tl, tl % 2 === 0 ? 1 : -1);
        for (const [k, v] of Object.entries(snapshot(f))) {
          if (typeof v === 'number') expect(Number.isFinite(v), `${id}@${tl} ${k}`).toBe(true);
        }
        expect(Math.abs(f.offsetX)).toBeLessThanOrEqual(L.offsetX);
        expect(Math.abs(f.offsetY)).toBeLessThanOrEqual(L.offsetY);
        expect(Math.abs(f.rotate)).toBeLessThanOrEqual(L.rotate);
        expect(Math.abs(f.skewX)).toBeLessThanOrEqual(L.skewX);
        expect(f.scaleX).toBeGreaterThanOrEqual(L.scaleMin);
        expect(f.scaleX).toBeLessThanOrEqual(L.scaleMax);
        expect(f.scaleY).toBeGreaterThanOrEqual(L.scaleMin);
        expect(f.scaleY).toBeLessThanOrEqual(L.scaleMax);
        expect(f.camZoom).toBeGreaterThanOrEqual(1);
        expect(f.camZoom).toBeLessThanOrEqual(SUPER_MAX_ZOOM);
        expect(f.camLerp).toBeGreaterThan(0);
        expect(f.camLerp).toBeLessThanOrEqual(1);
        expect(f.shake).toBeGreaterThanOrEqual(0);
        expect(f.shake).toBeLessThanOrEqual(SUPER_MAX_SHAKE);
        for (const v of [f.darken, f.aura, f.charge, f.totalProgress, f.burst, f.strikeT, f.ghostAlpha]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(f.ghostCount).toBeLessThanOrEqual(SUPER_MAX_GHOSTS);
      }
    }
  });

  it('accepts fractional / garbage frame inputs without breaking', () => {
    const f = sampleSuperAnim('kael', 7.6, 0, 1, createSuperAnimFrame());
    expect(f.timeline).toBe(7);
    const g = sampleSuperAnim('kael', 0, 3.9, 1, createSuperAnimFrame());
    expect(g.timeline).toBe(-3);
  });
});

describe('afterimage ghost descriptors', () => {
  it('trails ghosts behind the body with fading alpha, alternating palette and articulated poses', () => {
    const frame = createSuperAnimFrame();
    const ghost = createSuperGhost();
    for (const id of ROSTER_ORDER) {
      for (const tl of timelineRange(id)) {
        sampleAt(id, tl, 1, frame);
        let prevAlpha = Infinity;
        for (let k = 1; k <= frame.ghostCount; k++) {
          const g = sampleSuperGhost(frame, k, ghost);
          expect(g).toBe(ghost);
          expect(g.offsetX).toBeLessThanOrEqual(0);
          expect(g.alpha).toBeGreaterThan(0);
          expect(g.alpha).toBeLessThanOrEqual(prevAlpha);
          expect(g.colorIndex).toBe(k % 2 === 1 ? 0 : 1);
          expect(SHEETS).toContain(g.sheet);
          expect(frame.phase!.poses.some((p) => p.sheet === g.sheet && p.frame === g.frameIndex)).toBe(true);
          prevAlpha = g.alpha;
        }
        // Out-of-range ghosts are invisible.
        expect(sampleSuperGhost(frame, frame.ghostCount + 1, ghost).alpha).toBe(0);
        expect(sampleSuperGhost(frame, 0, ghost).alpha).toBe(0);
      }
    }
  });

  it('stacks vertical ghost trails under the rising finishers', () => {
    const frame = createSuperAnimFrame();
    const ghost = createSuperGhost();
    for (const [id, tl] of [
      ['kael', 24],
      ['gaius', 23],
      ['raja', 30],
    ] as Array<[FighterId, number]>) {
      sampleAt(id, tl, 1, frame);
      expect(frame.ghostCount).toBeGreaterThanOrEqual(3);
      expect(sampleSuperGhost(frame, 2, ghost).offsetY).toBeGreaterThan(sampleSuperGhost(frame, 1, ghost).offsetY);
    }
  });
});

describe('easing', () => {
  it('maps 0 -> 0 and 1 -> 1 monotonically for every curve', () => {
    for (const e of ['linear', 'in', 'out', 'inOut', 'snap'] as const) {
      expect(applySuperEase(e, 0)).toBe(0);
      expect(applySuperEase(e, 1)).toBe(1);
      let prev = -1;
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const v = applySuperEase(e, t);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
      expect(applySuperEase(e, -2)).toBe(0);
      expect(applySuperEase(e, 3)).toBe(1);
    }
  });
});
