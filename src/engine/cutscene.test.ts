import { describe, expect, it, vi } from 'vitest';
import { MUSIC_TRACK_URLS } from './audio';
import {
  applyEase,
  collectCutsceneText,
  compileCutscene,
  CUTSCENE_GROUND_Y,
  CUTSCENE_WORLD_H,
  CUTSCENE_WORLD_W,
  CutsceneController,
  frameCamera,
  resolvePose,
  sampleCutscene,
  TYPE_CHARS_PER_SECOND,
  type CutsceneScript,
  type CutsceneShot,
} from './cutscene';
import { ARCADE_CUTSCENES } from './cutsceneScripts';
import { ROSTER_ORDER } from './fighters';
import { ARCADE_ENDINGS } from './fighterStory';
import { isStageId } from './stages';

const LINE = 'x'.repeat(TYPE_CHARS_PER_SECOND); // exactly one second of typing

/** Scene 0: 1s lead, two 1s lines held 1s each, 1s tail = 6s. Scene 1: one line, 4s. */
const SCRIPT: CutsceneScript = {
  fighterId: 'kael',
  title: 'TEST',
  scenes: [
    {
      kind: 'stage',
      stageId: 'neon_rooftop',
      grade: 'neonNight',
      gradeShift: { to: 'dawnGold', at: 2, dur: 2 },
      music: 'neo-tokyo',
      lead: 1,
      tail: 1,
      camera: { from: { x: 400, tilt: 1, zoom: 1 }, to: { x: 600, tilt: 0, zoom: 2 }, ease: 'linear' },
      actors: [
        {
          fighterId: 'kael',
          hero: true,
          keys: [
            { at: 0, x: 200, facing: 1, anim: 'walk', alpha: 0 },
            { at: 1, alpha: 1 },
            { at: 2, x: 400, anim: 'idle' },
            { at: [1, 0.5], facing: -1, anim: 'heavy' },
          ],
        },
      ],
      props: [{ kind: 'flame', x: 100, at: [0, 0], until: 3, fade: 0.5, moveTo: { x: 300 } }],
      effects: [
        { kind: 'flash', at: 0.5, dur: 1, color: '#ff0000', strength: 0.8 },
        { kind: 'shake', at: 2, dur: 1, strength: 20 },
      ],
      cues: [
        { at: 0, sfx: 'ko' },
        { at: [1, 0], sfx: 'slash' },
      ],
      beats: [
        { speaker: 'kael', text: LINE, hold: 1 },
        { speaker: 'narrator', text: LINE, hold: 1 },
      ],
      exit: { kind: 'fade', dur: 0.5 },
    },
    {
      kind: 'panel',
      music: 'shibuya',
      lead: 1,
      tail: 1,
      frames: [
        {
          stageId: 'crimson_citadel',
          camera: { from: { x: 300, tilt: 0, zoom: 1 }, to: { x: 500, tilt: 0.5, zoom: 1.5 }, ease: 'linear' },
          portrait: { fighterId: 'kael', zoomFrom: 1, zoomTo: 1.2 },
        },
        { at: 1, weight: 2, stageId: 'neon_rooftop', camera: { from: { x: 480, tilt: 0, zoom: 1 } } },
      ],
      beats: [{ speaker: 'kael', text: LINE, hold: 1 }],
      enter: { kind: 'flash', dur: 1, color: '#abcdef' },
    },
  ],
};

function play(callbacks: ConstructorParameters<typeof CutsceneController>[1] = {}): CutsceneController {
  return new CutsceneController(SCRIPT, callbacks);
}

describe('cutscene timeline', () => {
  it('lays out scenes and lines back to back', () => {
    const { duration, scenes } = compileCutscene(SCRIPT);
    expect(duration).toBeCloseTo(10);
    expect(scenes.map((s) => [s.start, s.end])).toEqual([[0, 6], [6, 10]]);
    expect(scenes[0].beats.map((b) => [b.start, b.typeEnd, b.end])).toEqual([[1, 2, 3], [3, 4, 5]]);
    expect(scenes[1].beats[0].start).toBe(7);
  });

  it('rejects a time that points at a missing line', () => {
    const broken: CutsceneScript = {
      ...SCRIPT,
      scenes: [{ ...SCRIPT.scenes[0], cues: [{ at: [9, 0], sfx: 'ko' }] }],
    };
    expect(() => compileCutscene(broken)).toThrow(/no beat 9/);
  });

  it('advances through scenes and reports each one once', () => {
    const onScene = vi.fn();
    const c = play({ onScene });
    c.update(0.1);
    expect(onScene).toHaveBeenCalledTimes(1);
    c.update(5.8);
    expect(c.scene.index).toBe(0);
    c.update(0.2);
    expect(c.scene.index).toBe(1);
    expect(onScene.mock.calls.map(([s]) => s.index)).toEqual([0, 1]);
  });

  it('plays each sound cue once, on time', () => {
    const onCue = vi.fn();
    const c = play({ onCue });
    c.update(0.01);
    expect(onCue.mock.calls).toEqual([['ko']]);
    c.update(2.9);
    expect(onCue).toHaveBeenCalledTimes(1);
    c.update(0.2);
    expect(onCue.mock.calls).toEqual([['ko'], ['slash']]);
    c.update(1);
    expect(onCue).toHaveBeenCalledTimes(2);
  });
});

describe('cutscene sampling', () => {
  const timeline = compileCutscene(SCRIPT);
  const actorAt = (t: number) => sampleCutscene(timeline, t).shot!.actors[0];

  it('moves and fades actors between keys', () => {
    expect(actorAt(0)).toMatchObject({ x: 200, alpha: 0, facing: 1, hero: true });
    expect(actorAt(1)).toMatchObject({ x: 300, alpha: 1 });
    expect(actorAt(2).x).toBe(400);
    expect(actorAt(5).x).toBe(400);
  });

  it('switches pose and facing on the key and steps the walk with the ground covered', () => {
    expect(actorAt(0).pose).toEqual({ sheet: 'walk', frame: 0 });
    const frames = new Set([0.2, 0.4, 0.6, 0.8, 1, 1.2].map((t) => actorAt(t).pose.frame));
    expect(frames.size).toBeGreaterThan(3);
    expect(actorAt(2).pose.sheet).toBe('idle');
    expect(actorAt(3.4).facing).toBe(1);
    expect(actorAt(3.6)).toMatchObject({ facing: -1, pose: { sheet: 'attacks', frame: 1 } });
  });

  it('pans, tilts, and zooms the camera, and blends the color grade', () => {
    const { camera } = sampleCutscene(timeline, 3).shot!;
    expect(camera).toEqual({ x: 500, tilt: 0.5, zoom: 1.5 });
    expect(sampleCutscene(timeline, 1).shot).toMatchObject({ grade: 'neonNight', gradeTo: 'dawnGold', gradeMix: 0 });
    expect(sampleCutscene(timeline, 3).shot!.gradeMix).toBeCloseTo(0.5);
    expect(sampleCutscene(timeline, 5).shot!.gradeMix).toBe(1);
  });

  it('shows props only during their time, fading and moving', () => {
    expect(sampleCutscene(timeline, 0.9).shot!.props).toHaveLength(0);
    expect(sampleCutscene(timeline, 1.25).shot!.props[0].alpha).toBeCloseTo(0.5);
    expect(sampleCutscene(timeline, 2).shot!.props[0]).toMatchObject({ x: 200, progress: 0.5, alpha: 1 });
    expect(sampleCutscene(timeline, 2.75).shot!.props[0].alpha).toBeCloseTo(0.5);
    expect(sampleCutscene(timeline, 3.1).shot!.props).toHaveLength(0);
  });

  it('pans and zooms still panels, and slams later frames in', () => {
    const start = sampleCutscene(timeline, 6);
    expect(start.shot).toBeNull();
    expect(start.panels[0].camera).toEqual({ x: 300, tilt: 0, zoom: 1 });
    expect(start.panels[0].portrait!.zoom).toBe(1);
    expect(start.panels[0].reveal).toBe(1);
    expect(start.panels[1].reveal).toBe(0);
    const middle = sampleCutscene(timeline, 8);
    expect(middle.panels[0].camera).toEqual({ x: 400, tilt: 0.25, zoom: 1.25 });
    expect(middle.panels[0].portrait!.zoom).toBeCloseTo(1.1);
    expect(middle.panels[1]).toMatchObject({ reveal: 1, weight: 2, portrait: null });
  });

  it('flashes and shakes, then settles', () => {
    expect(sampleCutscene(timeline, 0.4).flash.alpha).toBe(0);
    expect(sampleCutscene(timeline, 0.5).flash).toEqual({ color: '#ff0000', alpha: 0.8 });
    expect(sampleCutscene(timeline, 1).flash.alpha).toBeCloseTo(0.2);
    expect(sampleCutscene(timeline, 1.5).flash.alpha).toBe(0);
    const { shake } = sampleCutscene(timeline, 2.1);
    expect(Math.hypot(shake.x, shake.y)).toBeGreaterThan(1);
    expect(Math.hypot(shake.x, shake.y)).toBeLessThanOrEqual(20 * Math.SQRT2);
    expect(sampleCutscene(timeline, 3).shake).toEqual({ x: 0, y: 0 });
  });

  it('fades between scenes', () => {
    expect(sampleCutscene(timeline, 5).fade.alpha).toBe(0);
    expect(sampleCutscene(timeline, 5.75).fade).toEqual({ color: '#000000', alpha: 0.5 });
    expect(sampleCutscene(timeline, 6)).toMatchObject({ sceneIndex: 1, fade: { color: '#abcdef', alpha: 1 } });
    expect(sampleCutscene(timeline, 6.5).fade.alpha).toBeCloseTo(0.5);
    expect(sampleCutscene(timeline, 7).fade.alpha).toBe(0);
  });

  it('gives the same frame for the same time', () => {
    expect(sampleCutscene(timeline, 2.37)).toEqual(sampleCutscene(compileCutscene(SCRIPT), 2.37));
  });

  it('eases from 0 to 1 and clamps outside', () => {
    for (const ease of ['linear', 'in', 'out', 'inOut', 'step'] as const) {
      expect(applyEase(ease, -1)).toBe(0);
      expect(applyEase(ease, 2)).toBe(1);
    }
    expect(applyEase('in', 0.5)).toBe(0.25);
    expect(applyEase('out', 0.5)).toBe(0.75);
  });

  it('uses each fighter strip layout for poses', () => {
    expect(resolvePose('kael', 'heavy', 0)).toEqual({ sheet: 'attacks', frame: 1 });
    expect(resolvePose('hana', 'heavy', 0)).toEqual({ sheet: 'attacks', frame: 3 });
    expect(resolvePose('kael', 'down', 0)).toEqual({ sheet: 'reactions', frame: 2 });
    expect(resolvePose('nyx', 'down', 0)).toEqual({ sheet: 'reactions', frame: 3 });
    expect(resolvePose('kael', 'walk', 0, 0, true)).toEqual({ sheet: 'walk', frame: 7 });
  });
});

describe('cutscene camera framing', () => {
  it('stays on the stage art and keeps the ground in view on every screen shape', () => {
    for (const [w, h] of [[1280, 488], [844, 242], [390, 296], [2560, 900]]) {
      for (const x of [-200, 480, 1400]) {
        for (const tilt of [0, 0.5, 1]) {
          const cam = frameCamera({ x, tilt, zoom: 1 }, w, h, { x: 40, y: -40 });
          expect(cam.left).toBeGreaterThanOrEqual(0);
          expect(cam.top).toBeGreaterThanOrEqual(0);
          expect(cam.left + w / cam.scale).toBeLessThanOrEqual(CUTSCENE_WORLD_W + 1e-6);
          expect(cam.top + h / cam.scale).toBeLessThanOrEqual(CUTSCENE_WORLD_H + 1e-6);
        }
      }
      const level = frameCamera({ x: 480, tilt: 0, zoom: 1 }, w, h);
      expect(level.top + h / level.scale).toBeGreaterThan(CUTSCENE_GROUND_Y);
    }
  });
});

describe('cutscene dialogue and controls', () => {
  it('types a line letter by letter', () => {
    const c = play();
    c.update(0.9);
    expect(c.getDialogue()).toBeNull();
    c.update(0.6);
    const half = c.getDialogue()!;
    expect(half.typed).toBe(false);
    expect(half.visible).toBeGreaterThanOrEqual(TYPE_CHARS_PER_SECOND / 2 - 1);
    expect(half.visible).toBeLessThanOrEqual(TYPE_CHARS_PER_SECOND / 2 + 1);
    c.update(0.6);
    expect(c.getDialogue()).toMatchObject({ typed: true, visible: LINE.length });
  });

  it('first advance completes the line, the second moves to the next one, then the next scene', () => {
    const c = play();
    c.update(1.2);
    expect(c.advance()).toBe('revealed');
    expect(c.time).toBeCloseTo(1.2);
    expect(c.getDialogue()).toMatchObject({ typed: true, visible: LINE.length });
    expect(c.advance()).toBe('next');
    expect(c.getDialogue()).toMatchObject({ beat: { index: 1 }, visible: 0, typed: false });
    expect(c.advance()).toBe('revealed');
    expect(c.advance()).toBe('next');
    expect(c.scene.index).toBe(1);
  });

  it('advance during a quiet moment goes straight to the next line', () => {
    const c = play();
    c.update(0.3);
    expect(c.advance()).toBe('next');
    expect(c.getDialogue()?.beat.index).toBe(0);
  });

  it('a line revealed early moves on by itself after its reading time', () => {
    const c = play();
    c.update(1.2);
    c.advance();
    c.update(0.9);
    expect(c.getDialogue()?.beat.index).toBe(0);
    c.update(0.15);
    expect(c.getDialogue()?.beat.index).toBe(1);
  });

  it('plays to the end hands-free and completes exactly once', () => {
    const onComplete = vi.fn();
    const c = play({ onComplete });
    for (let i = 0; i < 60 * 9.9; i++) c.update(1 / 60);
    expect(onComplete).not.toHaveBeenCalled();
    for (let i = 0; i < 30; i++) c.update(1 / 60);
    c.update(5);
    c.advance();
    c.skip();
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(c.isComplete).toBe(true);
  });

  it('advancing past the last line completes exactly once', () => {
    const onComplete = vi.fn();
    const c = play({ onComplete });
    const results: string[] = [];
    for (let i = 0; i < 20; i++) results.push(c.advance());
    expect(results).toContain('complete');
    expect(results.at(-1)).toBe('ignored');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('skip ends everything at once, exactly once', () => {
    const onComplete = vi.fn();
    const onCue = vi.fn();
    const c = play({ onComplete, onCue });
    c.skip();
    c.skip();
    c.update(20);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onCue).not.toHaveBeenCalled();
  });

  it('never completes after being disposed', () => {
    const onComplete = vi.fn();
    const c = play({ onComplete });
    c.dispose();
    c.update(100);
    c.skip();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('seeks silently to an exact time and freezes there', () => {
    const onCue = vi.fn();
    const c = play({ onCue });
    c.seek(3.5, true);
    const letters = c.getDialogue()!.visible;
    expect(c.getDialogue()!.beat.index).toBe(1);
    expect(Math.abs(letters - TYPE_CHARS_PER_SECOND / 2)).toBeLessThanOrEqual(1);
    const frame = c.getFrame();
    c.update(3);
    expect(c.advance()).toBe('ignored');
    expect(c.time).toBe(3.5);
    expect(c.getFrame()).toEqual(frame);
    expect(onCue).not.toHaveBeenCalled();
    c.setPaused(false);
    c.update(0.5);
    expect(c.time).toBeCloseTo(4);
  });

  it('clamps seeks and ignores invalid ones', () => {
    const c = play();
    c.seek(999, true);
    expect(c.time).toBe(c.timeline.duration);
    c.seek(-5, true);
    expect(c.time).toBe(0);
    c.seek(Number.NaN, true);
    expect(c.time).toBe(0);
  });
});

describe('ARCADE_CUTSCENES', () => {
  it('has a script for every fighter, titled like the ending', () => {
    expect(Object.keys(ARCADE_CUTSCENES).sort()).toEqual([...ROSTER_ORDER].sort());
    for (const id of ROSTER_ORDER) {
      expect(ARCADE_CUTSCENES[id].fighterId).toBe(id);
      expect(ARCADE_CUTSCENES[id].title).toBe(ARCADE_ENDINGS[id].title);
    }
  });

  it.each(ROSTER_ORDER.map((id) => [id]))('%s: valid staging, dialogue, and length', (id) => {
    const script = ARCADE_CUTSCENES[id];
    const { duration, scenes } = compileCutscene(script);
    expect(duration).toBeGreaterThanOrEqual(20);
    // Hana's narrated ending runs just past 40 seconds so the narrator can finish.
    expect(duration).toBeLessThanOrEqual(id === 'hana' ? 41 : 40);
    expect(scenes.length).toBeGreaterThanOrEqual(3);
    expect(scenes.length).toBeLessThanOrEqual(5);
    expect(new Set(script.scenes.map((s) => s.kind))).toEqual(new Set(['stage', 'panel']));

    const cast = new Set<string>();
    for (const scene of script.scenes) {
      const shots: readonly CutsceneShot[] = scene.kind === 'stage' ? [scene] : scene.frames;
      expect(shots.length).toBeGreaterThan(0);
      expect(scene.music && scene.music in MUSIC_TRACK_URLS).toBe(true);
      expect(scene.beats.length).toBeGreaterThan(0);
      for (const shot of shots) {
        expect(isStageId(shot.stageId)).toBe(true);
        for (const actor of shot.actors ?? []) {
          expect(ROSTER_ORDER).toContain(actor.fighterId);
          cast.add(actor.fighterId);
        }
      }
      if (scene.kind === 'panel') {
        for (const frame of scene.frames) {
          if (frame.portrait) expect(ROSTER_ORDER).toContain(frame.portrait.fighterId);
        }
      }
      for (const { speaker, text } of scene.beats) {
        expect(text.trim().length).toBeGreaterThan(0);
        // Two rows of the dialogue box on a landscape phone
        expect(text.length).toBeLessThanOrEqual(95);
        if (typeof speaker === 'object') expect(speaker.name.trim().length).toBeGreaterThan(0);
        else if (speaker !== 'narrator') expect(ROSTER_ORDER).toContain(speaker);
      }
    }
    expect(cast.has(id)).toBe(true);
    // KUROGANE faces only his own shadow; everyone else shares the story with a cameo
    if (id !== 'kurogane') {
      expect([...cast].some((other) => other !== id && other !== 'kurogane')).toBe(true);
    }
    for (const text of collectCutsceneText(script)) expect(text).not.toMatch(/[\u2013\u2014]/);
  });

  it('keeps every sound cue and prop inside its scene', () => {
    for (const id of ROSTER_ORDER) {
      for (const scene of compileCutscene(ARCADE_CUTSCENES[id]).scenes) {
        for (const cue of scene.cues) {
          expect(cue.at).toBeGreaterThanOrEqual(scene.start);
          expect(cue.at).toBeLessThan(scene.end);
        }
        for (const { props } of scene.shot ? [scene.shot] : scene.frames) {
          for (const { at, until } of props) {
            expect(at).toBeLessThan(scene.duration);
            expect(until).toBeGreaterThan(at);
          }
        }
      }
    }
  });
});
