// Ending cutscene engine: script format, compiled timeline, frame sampling, and playback control.
// Pure and deterministic. The same script at the same time always gives the same frame, so scenes
// can be seeked, frozen, and tested without a DOM. Drawing lives in src/ui/cutscenePlayer.ts.

import type { MusicTrackId } from './audio';
import { findNarrationClip, type NarrationClip } from './narration';
import type { FighterId, SpriteSheetKey, StageId } from './types';

// ---------- World space ----------
/** Scenes are staged in the same 960x540 space as the fights. */
export const CUTSCENE_WORLD_W = 960;
export const CUTSCENE_WORLD_H = 540;
export const CUTSCENE_GROUND_Y = 476;
/** Where the ground line sits inside the letterboxed picture, from its top. */
const GROUND_VIEW_FRACTION = 0.86;
/** Smallest zoom that still leaves room for screen shake at the edges of the stage art. */
const MIN_CAMERA_ZOOM = 1.03;

// ---------- Script format ----------
/** Seconds from the scene start, or [beat index, seconds after that beat starts]. */
export type TimeRef = number | readonly [beat: number, offset: number];

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'step';

export type CutsceneSfx =
  | 'hitLight'
  | 'hitHeavy'
  | 'slash'
  | 'superSlash'
  | 'dash'
  | 'whoosh'
  | 'energy'
  | 'energyHit'
  | 'flame'
  | 'blink'
  | 'super'
  | 'ko'
  | 'slam'
  | 'land'
  | 'clang'
  | 'chime';

export type GradeId =
  | 'none'
  | 'emberNight'
  | 'crimsonDusk'
  | 'paleMoon'
  | 'dawnGold'
  | 'neonNight'
  | 'blizzardWhite'
  | 'starlight'
  | 'moonlit';

export type ParticleKind =
  | 'rain'
  | 'embers'
  | 'snow'
  | 'petals'
  | 'sparks'
  | 'stars'
  | 'ash'
  | 'mist'
  | 'smoke';

export type PropKind =
  | 'armorPile'
  | 'blackout'
  | 'bridge'
  | 'burningScroll'
  | 'citadelGate'
  | 'cityLights'
  | 'coins'
  | 'crackedPillars'
  | 'dayCounter'
  | 'debris'
  | 'ember'
  | 'equations'
  | 'flame'
  | 'furnace'
  | 'gymDoor'
  | 'handWraps'
  | 'lanterns'
  | 'lightning'
  | 'lotus'
  | 'moon'
  | 'offerCards'
  | 'openGates'
  | 'ramenStall'
  | 'relicBlade'
  | 'restingBlade'
  | 'riceBowl'
  | 'shatter'
  | 'sirens'
  | 'skyrail'
  | 'slashLine'
  | 'smokeBurst'
  | 'starMap'
  | 'novaStar'
  | 'sunburst'
  | 'teaCup'
  | 'throne';

export type ActorAnim =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jab'
  | 'heavy'
  | 'kick'
  | 'low'
  | 'cast'
  | 'rising'
  | 'air'
  | 'power'
  | 'guard'
  | 'hit'
  | 'down'
  | 'victory'
  /** Looping practice strikes. */
  | 'kickDrill'
  | 'strikeDrill';

export interface CameraPose {
  /** World x at the middle of the picture. */
  x: number;
  /** 0 frames the ground, 1 tilts all the way up to the sky. */
  tilt: number;
  zoom: number;
}

export interface CameraMove {
  from: CameraPose;
  to?: CameraPose;
  at?: TimeRef;
  /** Defaults to the rest of the scene. */
  dur?: number;
  ease?: Ease;
}

/** Numbers glide from one key to the next key that sets them. Poses and facing switch on the key. */
export interface ActorKey {
  at: TimeRef;
  x?: number;
  /** Height above the ground. */
  y?: number;
  scale?: number;
  alpha?: number;
  /** Strength of the glow in the fighter's color. */
  aura?: number;
  /** 0 is full color, 1 is a flat dark shape with a lit edge. */
  silhouette?: number;
  facing?: 1 | -1;
  anim?: ActorAnim;
  ease?: Ease;
}

export interface CutsceneActor {
  fighterId: FighterId;
  /** Wears the palette the player won with. */
  hero?: boolean;
  layer?: 'back' | 'front';
  keys: readonly ActorKey[];
}

export interface CutsceneProp {
  kind: PropKind;
  x: number;
  /** Height above the ground. */
  y?: number;
  scale?: number;
  color?: string;
  layer?: 'back' | 'front';
  at?: TimeRef;
  until?: TimeRef;
  /** Seconds for the prop's own 0..1 progress. Defaults to the time it is on screen. */
  dur?: number;
  /** Fade in and out, in seconds. */
  fade?: number;
  /** Position reached at progress 1. */
  moveTo?: { x: number; y?: number };
}

export interface CutsceneParticles {
  kind: ParticleKind;
  density?: number;
  layer?: 'back' | 'front';
}

export interface GradeShift {
  to: GradeId;
  at: TimeRef;
  dur: number;
}

/** One staged picture: background, camera, actors, props, and weather. */
export interface CutsceneShot {
  stageId: StageId;
  grade?: GradeId;
  gradeShift?: GradeShift;
  camera: CameraMove;
  actors?: readonly CutsceneActor[];
  props?: readonly CutsceneProp[];
  particles?: readonly CutsceneParticles[];
}

export interface PanelPortrait {
  fighterId: FighterId;
  hero?: boolean;
  /** Mirrors the art. */
  flip?: boolean;
  /** Horizontal middle of the portrait inside the frame, 0..1. */
  x?: number;
  zoomFrom?: number;
  zoomTo?: number;
  silhouette?: number;
}

/** One comic frame of an illustrated panel shot. */
export interface PanelFrame extends CutsceneShot {
  /** Share of the picture width, relative to the other frames. */
  weight?: number;
  /** When the frame slams in. */
  at?: TimeRef;
  portrait?: PanelPortrait;
  speedlines?: 'radial' | 'horizontal';
  halftone?: boolean;
}

export type CutsceneSpeaker = FighterId | 'narrator' | { name: string; color?: string };

export interface DialogueBeat {
  speaker: CutsceneSpeaker;
  text: string;
  /** Seconds on screen after the last letter. Defaults to a comfortable reading time. */
  hold?: number;
}

export interface CutsceneCue {
  at: TimeRef;
  sfx: CutsceneSfx;
}

export type CutsceneEffect =
  | { kind: 'shake'; at: TimeRef; dur: number; strength: number }
  | { kind: 'flash'; at: TimeRef; dur: number; color?: string; strength?: number };

export interface Transition {
  /** 'cut' is instant. The others start from, or end on, a full-screen color. */
  kind: 'cut' | 'fade' | 'flash';
  dur?: number;
  color?: string;
}

interface SceneBase {
  music?: MusicTrackId;
  beats: readonly DialogueBeat[];
  /** Quiet seconds before the first line and after the last one. */
  lead?: number;
  tail?: number;
  effects?: readonly CutsceneEffect[];
  cues?: readonly CutsceneCue[];
  enter?: Transition;
  exit?: Transition;
}

export interface StageScene extends SceneBase, CutsceneShot {
  kind: 'stage';
  speedlines?: 'radial' | 'horizontal';
}

export interface PanelScene extends SceneBase {
  kind: 'panel';
  frames: readonly PanelFrame[];
}

export type CutsceneScene = StageScene | PanelScene;

export interface CutsceneScript {
  fighterId: FighterId;
  title: string;
  scenes: readonly CutsceneScene[];
}

// ---------- Timing ----------
export const TYPE_CHARS_PER_SECOND = 42;
const DEFAULT_LEAD = 0.8;
const DEFAULT_TAIL = 0.45;
const DEFAULT_TRANSITION = 0.4;
/** Quiet seconds a voiced line stays up after its clip. Also covers a clip that starts a bit late. */
export const NARRATION_TAIL = 0.4;

/** Reading time after a line has finished typing. */
export function defaultHold(text: string): number {
  return Math.min(3, Math.max(1.3, 0.85 + text.length * 0.018));
}

export interface CompiledBeat {
  index: number;
  beat: DialogueBeat;
  /** All times below are seconds from the start of the cutscene. */
  start: number;
  typeEnd: number;
  end: number;
  /** Seconds of reading time after the last letter. */
  hold: number;
  /** Recorded voice of a narrator line. */
  clip: NarrationClip | null;
  /** The line must stay up until here so its clip can finish. Same as `start` without a clip. */
  voicedUntil: number;
}

interface Channel {
  times: number[];
  values: number[];
  eases: Ease[];
}

interface CompiledActor {
  actor: CutsceneActor;
  x: Channel;
  y: Channel;
  scale: Channel;
  alpha: Channel;
  aura: Channel;
  silhouette: Channel;
  facings: Array<{ at: number; facing: 1 | -1 }>;
  anims: Array<{ at: number; anim: ActorAnim }>;
}

interface CompiledProp {
  prop: CutsceneProp;
  at: number;
  until: number;
  dur: number;
}

interface CompiledShot {
  shot: CutsceneShot;
  cameraAt: number;
  cameraDur: number;
  gradeAt: number;
  actors: CompiledActor[];
  props: CompiledProp[];
}

interface CompiledFrame extends CompiledShot {
  frame: PanelFrame;
  at: number;
}

export interface CompiledScene {
  index: number;
  scene: CutsceneScene;
  start: number;
  end: number;
  duration: number;
  beats: CompiledBeat[];
  effects: Array<{ effect: CutsceneEffect; at: number }>;
  cues: Array<{ sfx: CutsceneSfx; at: number }>;
  /** Set for stage scenes. */
  shot: CompiledShot | null;
  /** Set for panel scenes. */
  frames: CompiledFrame[];
}

export interface CutsceneTimeline {
  script: CutsceneScript;
  duration: number;
  scenes: CompiledScene[];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function applyEase(ease: Ease, t: number): number {
  const u = clamp01(t);
  switch (ease) {
    case 'in':
      return u * u;
    case 'out':
      return 1 - (1 - u) * (1 - u);
    case 'inOut':
      return u * u * (3 - 2 * u);
    case 'step':
      return u < 1 ? 0 : 1;
    default:
      return u;
  }
}

type NumericActorProp = 'x' | 'y' | 'scale' | 'alpha' | 'aura' | 'silhouette';

function buildChannel(
  keys: ReadonlyArray<{ at: number; key: ActorKey }>,
  prop: NumericActorProp,
  fallback: number,
): Channel {
  const channel: Channel = { times: [], values: [], eases: [] };
  for (const { at, key } of keys) {
    const value = key[prop];
    if (value === undefined) continue;
    channel.times.push(at);
    channel.values.push(value);
    channel.eases.push(key.ease ?? 'linear');
  }
  if (channel.times.length === 0) {
    channel.times.push(0);
    channel.values.push(fallback);
    channel.eases.push('linear');
  }
  return channel;
}

function sampleChannel(channel: Channel, t: number): number {
  const { times, values, eases } = channel;
  if (t <= times[0]) return values[0];
  for (let i = 1; i < times.length; i++) {
    if (t < times[i]) {
      const span = times[i] - times[i - 1];
      return lerp(values[i - 1], values[i], applyEase(eases[i], (t - times[i - 1]) / span));
    }
  }
  return values[values.length - 1];
}

function compileShot(
  shot: CutsceneShot,
  sceneDuration: number,
  resolve: (ref: TimeRef) => number,
): CompiledShot {
  const cameraAt = resolve(shot.camera.at ?? 0);
  return {
    shot,
    cameraAt,
    cameraDur: Math.max(0.001, shot.camera.dur ?? sceneDuration - cameraAt),
    gradeAt: shot.gradeShift ? resolve(shot.gradeShift.at) : 0,
    actors: (shot.actors ?? []).map((actor) => {
      const keys = actor.keys
        .map((key) => ({ at: resolve(key.at), key }))
        .sort((a, b) => a.at - b.at);
      return {
        actor,
        x: buildChannel(keys, 'x', CUTSCENE_WORLD_W / 2),
        y: buildChannel(keys, 'y', 0),
        scale: buildChannel(keys, 'scale', 1),
        alpha: buildChannel(keys, 'alpha', 1),
        aura: buildChannel(keys, 'aura', 0),
        silhouette: buildChannel(keys, 'silhouette', 0),
        facings: keys.flatMap(({ at, key }) => (key.facing ? [{ at, facing: key.facing }] : [])),
        anims: keys.flatMap(({ at, key }) => (key.anim ? [{ at, anim: key.anim }] : [])),
      };
    }),
    props: (shot.props ?? []).map((prop) => {
      const at = resolve(prop.at ?? 0);
      const until = prop.until === undefined ? sceneDuration : resolve(prop.until);
      return { prop, at, until, dur: Math.max(0.001, prop.dur ?? until - at) };
    }),
  };
}

/** Lays a script out in time. */
export function compileCutscene(script: CutsceneScript): CutsceneTimeline {
  const scenes: CompiledScene[] = [];
  let start = 0;
  script.scenes.forEach((scene, index) => {
    let cursor = scene.lead ?? DEFAULT_LEAD;
    const beats: CompiledBeat[] = scene.beats.map((beat, i) => {
      const beatStart = cursor;
      const typeEnd = beatStart + beat.text.length / TYPE_CHARS_PER_SECOND;
      const hold = beat.hold ?? defaultHold(beat.text);
      const clip =
        beat.speaker === 'narrator' ? findNarrationClip(script.fighterId, beat.text) : null;
      const voicedUntil = clip ? beatStart + clip.duration + NARRATION_TAIL : beatStart;
      cursor = Math.max(typeEnd + hold, voicedUntil);
      return {
        index: i,
        beat,
        start: start + beatStart,
        typeEnd: start + typeEnd,
        end: start + cursor,
        hold,
        clip,
        voicedUntil: start + voicedUntil,
      };
    });
    const duration = cursor + (scene.tail ?? DEFAULT_TAIL);
    const sceneStart = start;
    const resolve = (ref: TimeRef): number => {
      if (typeof ref === 'number') return ref;
      const beat = beats[ref[0]];
      if (!beat) throw new Error(`${script.fighterId} scene ${index}: no beat ${ref[0]}`);
      return beat.start - sceneStart + ref[1];
    };
    scenes.push({
      index,
      scene,
      start,
      end: start + duration,
      duration,
      beats,
      effects: (scene.effects ?? []).map((effect) => ({ effect, at: resolve(effect.at) })),
      cues: (scene.cues ?? [])
        .map((cue) => ({ sfx: cue.sfx, at: start + resolve(cue.at) }))
        .sort((a, b) => a.at - b.at),
      shot: scene.kind === 'stage' ? compileShot(scene, duration, resolve) : null,
      frames:
        scene.kind === 'panel'
          ? scene.frames.map((frame) => ({
              ...compileShot(frame, duration, resolve),
              frame,
              at: resolve(frame.at ?? 0),
            }))
          : [],
    });
    start += duration;
  });
  return { script, duration: start, scenes };
}

// ---------- Poses ----------
export interface SpritePose {
  sheet: SpriteSheetKey;
  frame: number;
}

/** Ground covered by one drawn walk frame at 1x sprite scale; matches the stride of the strips. */
const WALK_PX_PER_FRAME = 7.75;
const RUN_PX_PER_FRAME = 13;
const IDLE_FRAME_SECONDS = 0.15;
const DRILL_SECONDS = 1.05;
const DRILL_STRIKE_AT = 0.6;

/** HANA and REXX strips are drawn in the order jab, kick, low, heavy. */
function attackFrame(id: FighterId, move: 'jab' | 'heavy' | 'kick' | 'low'): number {
  const order =
    id === 'hana' || id === 'rexx'
      ? ['jab', 'kick', 'low', 'heavy']
      : ['jab', 'heavy', 'kick', 'low'];
  return order.indexOf(move);
}

/** Drawn frame for an animation. `distance` is the ground covered since it began, at 1x scale. */
export function resolvePose(
  id: FighterId,
  anim: ActorAnim,
  animTime: number,
  distance = 0,
  backward = false,
): SpritePose {
  // KAGE and NYX have no victory pose: their reactions strip is guard, hit, launched, knockdown
  const hasVictory = id !== 'kage' && id !== 'nyx';
  const idle: SpritePose = {
    sheet: 'idle',
    frame: Math.floor(Math.max(0, animTime) / IDLE_FRAME_SECONDS) % 4,
  };
  switch (anim) {
    case 'walk':
    case 'run': {
      const perFrame = anim === 'walk' ? WALK_PX_PER_FRAME : RUN_PX_PER_FRAME;
      // Walking on the spot (the camera carries the motion) falls back to a steady cadence
      const steps = distance > 0.5 ? distance / perFrame : animTime * (anim === 'walk' ? 9 : 14);
      const step = Math.floor(steps) % 8;
      return { sheet: 'walk', frame: backward ? 7 - step : step };
    }
    case 'jab':
    case 'heavy':
    case 'kick':
    case 'low':
      return { sheet: 'attacks', frame: attackFrame(id, anim) };
    case 'kickDrill':
    case 'strikeDrill':
      return animTime % DRILL_SECONDS < DRILL_STRIKE_AT
        ? idle
        : { sheet: 'attacks', frame: attackFrame(id, anim === 'kickDrill' ? 'kick' : 'heavy') };
    case 'cast':
      return { sheet: 'specials', frame: 0 };
    case 'rising':
      return { sheet: 'specials', frame: 1 };
    case 'air':
      return { sheet: 'specials', frame: 2 };
    case 'power':
      return { sheet: 'specials', frame: 3 };
    case 'guard':
      return { sheet: 'reactions', frame: 0 };
    case 'hit':
      return { sheet: 'reactions', frame: 1 };
    case 'down':
      return { sheet: 'reactions', frame: hasVictory ? 2 : 3 };
    case 'victory':
      return hasVictory ? { sheet: 'reactions', frame: 3 } : { sheet: 'reactions', frame: 0 };
    default:
      return idle;
  }
}

// ---------- Sampling ----------
export interface ActorSample {
  fighterId: FighterId;
  hero: boolean;
  layer: 'back' | 'front';
  x: number;
  y: number;
  scale: number;
  alpha: number;
  aura: number;
  silhouette: number;
  facing: 1 | -1;
  anim: ActorAnim;
  pose: SpritePose;
}

export interface PropSample {
  kind: PropKind;
  x: number;
  y: number;
  scale: number;
  color: string | undefined;
  layer: 'back' | 'front';
  alpha: number;
  /** 0..1 through the prop's own animation. */
  progress: number;
  /** Seconds since the prop appeared. */
  age: number;
}

export interface ShotSample {
  stageId: StageId;
  grade: GradeId;
  /** Grade being blended in, with its 0..1 strength. */
  gradeTo: GradeId | null;
  gradeMix: number;
  camera: CameraPose;
  actors: ActorSample[];
  props: PropSample[];
  particles: readonly CutsceneParticles[];
}

export interface PanelFrameSample extends ShotSample {
  weight: number;
  /** 0 before the frame arrives, 1 once it has slammed into place. */
  reveal: number;
  portrait: (PanelPortrait & { zoom: number }) | null;
  speedlines: 'radial' | 'horizontal' | null;
  halftone: boolean;
}

export interface CutsceneFrame {
  time: number;
  sceneIndex: number;
  sceneTime: number;
  /** Set for stage scenes. */
  shot: ShotSample | null;
  /** Set for panel scenes. */
  panels: PanelFrameSample[];
  speedlines: 'radial' | 'horizontal' | null;
  shake: { x: number; y: number };
  flash: { color: string; alpha: number };
  fade: { color: string; alpha: number };
}

const PANEL_REVEAL_SECONDS = 0.28;

function sampleActor(compiled: CompiledActor, t: number): ActorSample {
  const { actor } = compiled;
  const x = sampleChannel(compiled.x, t);
  let facing: 1 | -1 = compiled.facings[0]?.facing ?? 1;
  for (const f of compiled.facings) if (f.at <= t) facing = f.facing;
  let anim = compiled.anims[0] ?? { at: 0, anim: 'idle' as ActorAnim };
  for (const a of compiled.anims) if (a.at <= t) anim = a;
  const scale = sampleChannel(compiled.scale, t);
  const animTime = Math.max(0, t - anim.at);
  const travelled = x - sampleChannel(compiled.x, Math.min(t, anim.at));
  return {
    fighterId: actor.fighterId,
    hero: actor.hero ?? false,
    layer: actor.layer ?? 'back',
    x,
    y: sampleChannel(compiled.y, t),
    scale,
    alpha: clamp01(sampleChannel(compiled.alpha, t)),
    aura: clamp01(sampleChannel(compiled.aura, t)),
    silhouette: clamp01(sampleChannel(compiled.silhouette, t)),
    facing,
    anim: anim.anim,
    pose: resolvePose(
      actor.fighterId,
      anim.anim,
      animTime,
      Math.abs(travelled) / (ACTOR_PIXEL_SCALE * Math.max(0.1, scale)),
      travelled * facing < 0,
    ),
  };
}

/** World units per sprite pixel for an actor at scale 1. */
export const ACTOR_PIXEL_SCALE = 2;

function sampleShot(compiled: CompiledShot, t: number): ShotSample {
  const { shot } = compiled;
  const { from, to = from, ease = 'inOut' } = shot.camera;
  const k = applyEase(ease, (t - compiled.cameraAt) / compiled.cameraDur);
  const shift = shot.gradeShift;
  const props: PropSample[] = [];
  for (const { prop, at, until, dur } of compiled.props) {
    if (t < at || t > until) continue;
    const progress = clamp01((t - at) / dur);
    const fade = prop.fade ?? 0;
    // A prop that lasts to the end of the scene leaves with the scene transition instead
    const fadeOut = fade > 0 && prop.until !== undefined ? clamp01((until - t) / fade) : 1;
    props.push({
      kind: prop.kind,
      x: prop.moveTo ? lerp(prop.x, prop.moveTo.x, progress) : prop.x,
      y: prop.moveTo ? lerp(prop.y ?? 0, prop.moveTo.y ?? prop.y ?? 0, progress) : (prop.y ?? 0),
      scale: prop.scale ?? 1,
      color: prop.color,
      layer: prop.layer ?? 'back',
      alpha: (fade > 0 ? clamp01((t - at) / fade) : 1) * fadeOut,
      progress,
      age: t - at,
    });
  }
  return {
    stageId: shot.stageId,
    grade: shot.grade ?? 'none',
    gradeTo: shift?.to ?? null,
    gradeMix: shift ? applyEase('inOut', (t - compiled.gradeAt) / Math.max(0.001, shift.dur)) : 0,
    camera: {
      x: lerp(from.x, to.x, k),
      tilt: lerp(from.tilt, to.tilt, k),
      zoom: lerp(from.zoom, to.zoom, k),
    },
    actors: compiled.actors.map((a) => sampleActor(a, t)),
    props,
    particles: shot.particles ?? [],
  };
}

function samplePanel(compiled: CompiledFrame, t: number, sceneDuration: number): PanelFrameSample {
  const { frame, at } = compiled;
  const life = clamp01((t - at) / Math.max(0.001, sceneDuration - at));
  const portrait = frame.portrait;
  return {
    ...sampleShot(compiled, t),
    weight: frame.weight ?? 1,
    reveal: at <= 0 ? 1 : applyEase('out', (t - at) / PANEL_REVEAL_SECONDS),
    portrait: portrait
      ? { ...portrait, zoom: lerp(portrait.zoomFrom ?? 1, portrait.zoomTo ?? 1.12, life) }
      : null,
    speedlines: frame.speedlines ?? null,
    halftone: frame.halftone ?? false,
  };
}

function sampleEffects(
  scene: CompiledScene,
  t: number,
): Pick<CutsceneFrame, 'shake' | 'flash'> {
  const shake = { x: 0, y: 0 };
  const flash = { color: '#ffffff', alpha: 0 };
  for (const { effect, at } of scene.effects) {
    const age = t - at;
    if (age < 0 || age >= effect.dur) continue;
    const left = 1 - age / effect.dur;
    if (effect.kind === 'shake') {
      const power = effect.strength * left * left;
      shake.x += Math.sin(age * 71) * power;
      shake.y += Math.cos(age * 93) * power * 0.7;
    } else {
      const alpha = (effect.strength ?? 0.9) * left * left;
      if (alpha > flash.alpha) {
        flash.alpha = alpha;
        flash.color = effect.color ?? '#ffffff';
      }
    }
  }
  return { shake, flash };
}

function sampleFade(scene: CompiledScene, t: number): CutsceneFrame['fade'] {
  const { enter, exit } = scene.scene;
  const sides: Array<[Transition | undefined, number]> = [
    [enter, t],
    [exit, scene.duration - t],
  ];
  const fade = { color: '#000000', alpha: 0 };
  for (const [transition, distance] of sides) {
    if (!transition || transition.kind === 'cut') continue;
    const alpha = 1 - clamp01(distance / (transition.dur ?? DEFAULT_TRANSITION));
    if (alpha > fade.alpha) {
      fade.alpha = alpha;
      fade.color = transition.color ?? (transition.kind === 'flash' ? '#ffffff' : '#000000');
    }
  }
  return fade;
}

/** Index of the scene playing at `time`. The very end still belongs to the last scene. */
export function sceneIndexAt(timeline: CutsceneTimeline, time: number): number {
  for (let i = timeline.scenes.length - 1; i > 0; i--) {
    if (time >= timeline.scenes[i].start) return i;
  }
  return 0;
}

/** Everything needed to draw the cutscene at `time`. */
export function sampleCutscene(timeline: CutsceneTimeline, time: number): CutsceneFrame {
  const t = Math.min(timeline.duration, Math.max(0, time));
  const scene = timeline.scenes[sceneIndexAt(timeline, t)];
  const local = t - scene.start;
  return {
    time: t,
    sceneIndex: scene.index,
    sceneTime: local,
    shot: scene.shot ? sampleShot(scene.shot, local) : null,
    panels: scene.frames.map((f) => samplePanel(f, local, scene.duration)),
    speedlines: scene.scene.kind === 'stage' ? (scene.scene.speedlines ?? null) : null,
    ...sampleEffects(scene, local),
    fade: sampleFade(scene, local),
  };
}

export interface CameraFrame {
  /** Picture pixels per world unit. */
  scale: number;
  /** World position of the picture's top-left corner. */
  left: number;
  top: number;
}

/** Fits a camera pose to a picture of any shape. The view never leaves the stage art. */
export function frameCamera(
  camera: CameraPose,
  viewW: number,
  viewH: number,
  shake: { x: number; y: number } = { x: 0, y: 0 },
): CameraFrame {
  const cover = Math.max(viewW / CUTSCENE_WORLD_W, viewH / CUTSCENE_WORLD_H);
  const scale = cover * Math.max(MIN_CAMERA_ZOOM, camera.zoom);
  const visW = viewW / scale;
  const visH = viewH / scale;
  const maxLeft = CUTSCENE_WORLD_W - visW;
  const maxTop = CUTSCENE_WORLD_H - visH;
  const groundTop = Math.min(maxTop, Math.max(0, CUTSCENE_GROUND_Y - GROUND_VIEW_FRACTION * visH));
  return {
    scale,
    left: Math.min(maxLeft, Math.max(0, camera.x - visW / 2 + shake.x)),
    top: Math.min(maxTop, Math.max(0, groundTop * (1 - clamp01(camera.tilt)) + shake.y)),
  };
}

// ---------- Playback ----------
export interface CutsceneCallbacks {
  /** A scene has started; also fired for the first one. */
  onScene?: (scene: CompiledScene) => void;
  onCue?: (sfx: CutsceneSfx) => void;
  /** A line has started typing, or null once the line on screen is gone for any reason. */
  onLine?: (line: CompiledBeat | null) => void;
  /** Fired exactly once, when the cutscene plays out or is skipped. */
  onComplete?: () => void;
}

export interface DialogueState {
  beat: CompiledBeat;
  /** Letters typed so far. */
  visible: number;
  typed: boolean;
}

/** What an advance() call did. */
export type AdvanceResult = 'revealed' | 'next' | 'complete' | 'ignored';

/** Plays a timeline: typewriter, auto-advance, manual advance, skip, and seek. */
export class CutsceneController {
  readonly timeline: CutsceneTimeline;
  private readonly callbacks: CutsceneCallbacks;
  private now = 0;
  private started = false;
  private paused = false;
  private completed = false;
  private sceneIdx = 0;
  /** Line the player asked to see in full, and when it moves on by itself. */
  private revealed: { beat: CompiledBeat; until: number } | null = null;
  /** Line last reported through onLine. */
  private line: CompiledBeat | null = null;

  constructor(script: CutsceneScript, callbacks: CutsceneCallbacks = {}) {
    this.timeline = compileCutscene(script);
    this.callbacks = callbacks;
  }

  get time(): number {
    return this.now;
  }

  get isComplete(): boolean {
    return this.completed;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get scene(): CompiledScene {
    return this.timeline.scenes[this.sceneIdx];
  }

  /** The line on screen, or null between lines. */
  getDialogue(): DialogueState | null {
    const beat = this.currentBeat();
    if (!beat) return null;
    const total = beat.beat.text.length;
    const typed = this.revealed?.beat === beat || this.now >= beat.typeEnd;
    const visible = typed
      ? total
      : Math.min(total, Math.floor((this.now - beat.start) * TYPE_CHARS_PER_SECOND));
    return { beat, visible, typed };
  }

  getFrame(time = this.now): CutsceneFrame {
    return sampleCutscene(this.timeline, time);
  }

  /** Moves playback forward by `dt` seconds. */
  update(dt: number): void {
    if (this.completed || this.paused || !(dt >= 0)) return;
    this.begin();
    let target = this.now + dt;
    // A line revealed early only waits for its reading time, then jumps to the next one
    if (this.revealed && target >= this.revealed.until && target < this.revealed.beat.end) {
      this.jumpTo(this.revealed.beat.end);
      return;
    }
    target = Math.min(target, this.timeline.duration);
    this.playThrough(target);
    if (target >= this.timeline.duration) this.complete();
    else this.setLine(this.currentBeat());
  }

  /** First call finishes the line being typed; the next one moves on. */
  advance(): AdvanceResult {
    if (this.completed || this.paused) return 'ignored';
    this.begin();
    const dialogue = this.getDialogue();
    if (dialogue && !dialogue.typed) {
      const { beat } = dialogue;
      this.revealed = { beat, until: Math.max(this.now + beat.hold, beat.voicedUntil) };
      return 'revealed';
    }
    const next = this.scene.beats.find((b) => b.start > this.now + 1e-6);
    const target = next ? next.start : this.scene.end;
    if (target >= this.timeline.duration) {
      this.complete();
      return 'complete';
    }
    this.jumpTo(target);
    return 'next';
  }

  /** Ends the whole cutscene now. */
  skip(): void {
    this.complete();
  }

  /** Jumps to an exact time without playing sounds; freezes there when asked to. */
  seek(time: number, freeze = false): void {
    if (this.completed || !Number.isFinite(time)) return;
    this.begin();
    this.setLine(null);
    this.jumpTo(Math.min(this.timeline.duration, Math.max(0, time)), true);
    this.paused = freeze;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** Stops playback for good without reporting completion. */
  dispose(): void {
    this.completed = true;
    this.setLine(null);
  }

  private currentBeat(): CompiledBeat | null {
    return this.scene.beats.find((b) => this.now >= b.start && this.now < b.end) ?? null;
  }

  private setLine(line: CompiledBeat | null, silent = false): void {
    if (line === this.line) return;
    this.line = line;
    if (!silent) this.callbacks.onLine?.(line);
  }

  private begin(): void {
    if (this.started) return;
    this.started = true;
    this.callbacks.onScene?.(this.scene);
  }

  /** Plays every sound cue and scene change between now and `target`. */
  private playThrough(target: number): void {
    const from = this.now;
    for (;;) {
      const scene = this.scene;
      for (const cue of scene.cues) {
        if (cue.at >= from && cue.at < target) this.callbacks.onCue?.(cue.sfx);
      }
      if (target < scene.end || scene.index >= this.timeline.scenes.length - 1) break;
      this.sceneIdx += 1;
      this.revealed = null;
      this.callbacks.onScene?.(this.scene);
    }
    this.now = target;
  }

  private jumpTo(target: number, silent = false): void {
    this.now = target;
    this.revealed = null;
    const index = sceneIndexAt(this.timeline, target);
    if (index !== this.sceneIdx) {
      this.sceneIdx = index;
      this.callbacks.onScene?.(this.scene);
    }
    this.setLine(this.currentBeat(), silent);
  }

  private complete(): void {
    if (this.completed) return;
    this.completed = true;
    this.now = this.timeline.duration;
    this.sceneIdx = this.timeline.scenes.length - 1;
    this.setLine(null);
    this.callbacks.onComplete?.();
  }
}

/** Every string a script can put on screen. */
export function collectCutsceneText(script: CutsceneScript): string[] {
  const text = [script.title];
  for (const scene of script.scenes) {
    for (const beat of scene.beats) {
      text.push(typeof beat.speaker === 'string' ? beat.speaker : beat.speaker.name, beat.text);
    }
  }
  return text;
}
