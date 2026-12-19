/**
 * NEON BREAKER — launch trailer director (dev-only page: /trailer.html).
 *
 * Every frame is driven by hand so the trailer is fully deterministic:
 *  - gameplay is the real engine (combat sim + CPU AI on both sides + renderer + fight HUD),
 *  - shots search seeded CPU-vs-CPU matches for the moment they need (a combo, a parry,
 *    a super that lands, a super that KOs) and line that moment up with the music,
 *  - all audio (the game's own SFX, announcer, music edit) is scheduled into an
 *    OfflineAudioContext on the trailer clock and rendered to a WAV at the end.
 *
 * scripts/render-trailer.mjs drives this page with Playwright and muxes the MP4.
 */
import '../style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from '../engine/ai';
import { ArcadeAudio, SFX_CLIP_KEYS } from '../engine/audio';
import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { createGameState, stepGame } from '../engine/combat';
import { getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import { ArcadeRenderer } from '../engine/renderer';
import { getStageDef } from '../engine/stages';
import {
  createEmptyInput,
  FighterId,
  GameState,
  MAX_SUPER_METER,
  PlayerIndex,
  StageId,
} from '../engine/types';
import { ArcadeHud, HudCallbacks, UiConfigSnapshot } from '../ui/hud';

// ---------------------------------------------------------------------------
// Timeline constants
// ---------------------------------------------------------------------------

export const OUT_FPS = 60;
const W = 1920;
const H = 1080;
const BPM = 124;
const BEAT = 60 / BPM;
/** Where the beat drops in neo-tokyo.mp3 (seconds), and where it lands in the trailer. */
const MUSIC_DROP = 127.03;
const T_DROP = 22.0;
/** Breakdown section of neo-tokyo.mp3 the filtered intro starts from. */
const MUSIC_INTRO_AT = 110.1;
const bt = (n: number): number => T_DROP + n * BEAT;
const T_MUSIC_IN = T_DROP - (MUSIC_DROP - MUSIC_INTRO_AT);
const T_KO = bt(60);
const T_LOGO = bt(64);
const T_END = bt(79);
const TOTAL_FRAMES = Math.round(T_END * OUT_FPS);
const AUDIO_RATE = 48000;

const BASE = import.meta.env.BASE_URL;
const FONT = '"Inter Display", "Inter", "Arial Black", sans-serif';
const MONO = '"JetBrains Mono", "Consolas", monospace';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 0xffffffff;
}
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}
function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// ---------------------------------------------------------------------------
// Engine plumbing
// ---------------------------------------------------------------------------

const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const fxCanvas = document.getElementById('fx-canvas') as HTMLCanvasElement;
const fx = fxCanvas.getContext('2d')!;
const statusEl = document.getElementById('trailer-status')!;
const renderer = new ArcadeRenderer(gameCanvas);
renderer.setViewportAspect(16 / 9);

const noop = (): void => {};
const hudCallbacks = new Proxy({}, { get: () => noop }) as unknown as HudCallbacks;
const hud = new ArcadeHud(
  document.getElementById('app')!,
  document.getElementById('hud-layer')!,
  document.getElementById('overlay-layer')!,
  document.getElementById('controls-bar')!,
  hudCallbacks,
);

function hudSnapshot(state: GameState, boss: boolean): UiConfigSnapshot {
  return {
    screen: 'playing',
    mode: 'vsCpu',
    difficulty: 'hard',
    p1Fighter: state.fighters[0].fighterId,
    p2Fighter: state.fighters[1].fighterId,
    activeSelectSlot: 0,
    arcadePreviewOpponent: state.fighters[1].fighterId,
    arcadeLadderCount: 6,
    stageId: state.stageId,
    stageLocked: false,
    arcadeStage: boss ? 6 : 1,
    arcadeTotalStages: 6,
    isFinalBossStage: boss,
    isNextStageFinalBoss: false,
    canAdvanceArcade: false,
    preloadReady: true,
    preloadLoaded: 1,
    preloadTotal: 1,
    layout: 'standard',
    sfxEnabled: true,
    bgmEnabled: true,
    touchUiEnabled: false,
    controlsCollapsed: true,
    gamepadConnectedCount: 0,
    debugHitboxes: false,
    dummyGuardEnabled: false,
    showMoveList: false,
    moveListTab: 0,
    moveListFighter: state.fighters[0].fighterId,
    showMatchEndModal: false,
    matchEndTitle: '',
    matchEndSubtitle: '',
  };
}

// ---------------------------------------------------------------------------
// Offline audio: the game's own ArcadeAudio, re-pointed at an OfflineAudioContext
// whose clock is the trailer clock.
// ---------------------------------------------------------------------------

type AnnouncerKey =
  | 'round1'
  | 'fight'
  | 'ko'
  | 'perfect'
  | 'counter'
  | 'super'
  | 'final_round'
  | 'you_win';

let audioNow = 0;
const actx = new OfflineAudioContext(2, Math.ceil((T_END + 1.5) * AUDIO_RATE), AUDIO_RATE);
const realDestination = actx.destination;
const masterIn = actx.createGain();
const limiter = actx.createDynamicsCompressor();
limiter.threshold.value = -8;
limiter.knee.value = 4;
limiter.ratio.value = 12;
limiter.attack.value = 0.003;
limiter.release.value = 0.18;
masterIn.connect(limiter);
limiter.connect(realDestination);
Object.defineProperty(actx, 'currentTime', { get: () => audioNow });
Object.defineProperty(actx, 'state', { get: () => 'running' });
Object.defineProperty(actx, 'destination', { get: () => masterIn });
(actx as unknown as { resume: () => Promise<void> }).resume = () => Promise.resolve();

const musicGain = actx.createGain();
const musicFilter = actx.createBiquadFilter();
musicFilter.type = 'lowpass';
musicFilter.Q.value = 0.9;
musicGain.gain.value = 0;
musicGain.connect(musicFilter);
musicFilter.connect(masterIn);
const voiceGain = actx.createGain();
voiceGain.gain.value = 1.05;
voiceGain.connect(masterIn);
const stingerGain = actx.createGain();
stingerGain.gain.value = 0.85;
stingerGain.connect(masterIn);

const gameAudio = new ArcadeAudio();
const gameAudioAny = gameAudio as unknown as {
  sfxBuffers: Map<string, AudioBuffer>;
  playAnnouncerVoice: (key: AnnouncerKey) => boolean;
};
let allowedAnnouncer: ReadonlySet<AnnouncerKey> = new Set();
let gameSfxOn = false;
const announcerBuffers = new Map<AnnouncerKey, AudioBuffer>();
let musicBuffer: AudioBuffer | null = null;

async function initAudio(): Promise<void> {
  gameAudio.setBgmEnabled(false);
  const win = window as unknown as { AudioContext: unknown };
  const realCtor = win.AudioContext;
  win.AudioContext = function FakeCtor() {
    return actx;
  };
  gameAudio.unlock();
  win.AudioContext = realCtor;

  // Announcer lines go through the director so cuts can't chop or stack them.
  gameAudioAny.playAnnouncerVoice = (key: AnnouncerKey) => {
    if (gameSfxOn && allowedAnnouncer.has(key)) announce(key, audioNow);
    return true;
  };

  const decode = async (url: string): Promise<AudioBuffer> => {
    const res = await fetch(url);
    return actx.decodeAudioData(await res.arrayBuffer());
  };
  const keys: AnnouncerKey[] = ['round1', 'fight', 'ko', 'perfect', 'counter', 'super', 'final_round', 'you_win'];
  await Promise.all(
    keys.map(async (k) => announcerBuffers.set(k, await decode(`${BASE}audio/announcer/${k}.mp3`))),
  );
  musicBuffer = await decode(`${BASE}audio/music/neo-tokyo.mp3`);

  const t0 = performance.now();
  while (gameAudioAny.sfxBuffers.size < SFX_CLIP_KEYS.length && performance.now() - t0 < 15000) {
    await new Promise((r) => setTimeout(r, 50));
  }
  scheduleMusic();
}

let lastAnnounce = -10;
function announce(key: AnnouncerKey, at: number, gain = 1): void {
  const buf = announcerBuffers.get(key);
  if (!buf || at - lastAnnounce < 0.55) return;
  lastAnnounce = at;
  const src = actx.createBufferSource();
  src.buffer = buf;
  const g = actx.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(voiceGain);
  src.start(at);
}

function stinger(key: string, at: number, opts: { gain?: number; rate?: number } = {}): void {
  const buf = gameAudioAny.sfxBuffers.get(key);
  if (!buf) return;
  const src = actx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = opts.rate ?? 1;
  const g = actx.createGain();
  g.gain.value = opts.gain ?? 1;
  src.connect(g);
  g.connect(stingerGain);
  src.start(Math.max(0, at));
}

/** Synth sub-boom for title hits (sine drop + noise-free thump). */
function subBoom(at: number, gain = 0.9, from = 90, to = 32, len = 1.6): void {
  const osc = actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + len * 0.7);
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  osc.connect(g);
  g.connect(masterIn);
  osc.start(at);
  osc.stop(at + len + 0.05);
}

/** Rising filtered-noise riser into a hit. */
function riser(from: number, to: number, gain = 0.22): void {
  const len = to - from;
  const buf = actx.createBuffer(1, Math.ceil(len * AUDIO_RATE), AUDIO_RATE);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = hash(i * 7 + 13) * 2 - 1;
  const src = actx.createBufferSource();
  src.buffer = buf;
  const bp = actx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 2.2;
  bp.frequency.setValueAtTime(300, from);
  bp.frequency.exponentialRampToValueAtTime(7000, to);
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, from);
  g.gain.exponentialRampToValueAtTime(gain, to - 0.02);
  g.gain.linearRampToValueAtTime(0, to);
  src.connect(bp);
  bp.connect(g);
  g.connect(masterIn);
  src.start(from);
}

const MUSIC_LEVEL = 0.62;
function scheduleMusic(): void {
  if (!musicBuffer) return;
  // Part 1: filtered breakdown that opens up into the build, then the drop, until the final K.O.
  const a = actx.createBufferSource();
  a.buffer = musicBuffer;
  a.connect(musicGain);
  a.start(T_MUSIC_IN, MUSIC_INTRO_AT);
  a.stop(T_KO + 0.08);
  musicGain.gain.setValueAtTime(0, 0);
  musicGain.gain.setValueAtTime(0.0001, T_MUSIC_IN);
  musicGain.gain.exponentialRampToValueAtTime(MUSIC_LEVEL * 0.9, T_MUSIC_IN + 1.2);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 0.9, bt(-2));
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, T_DROP);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, T_KO + 0.06);
  musicFilter.frequency.setValueAtTime(380, 0);
  musicFilter.frequency.setValueAtTime(380, T_MUSIC_IN);
  musicFilter.frequency.exponentialRampToValueAtTime(1400, bt(-19));
  musicFilter.frequency.exponentialRampToValueAtTime(19000, bt(-17));

  // Part 2: the drop again under the logo, fading out with the end card.
  const b = actx.createBufferSource();
  b.buffer = musicBuffer;
  b.connect(musicGain);
  b.start(T_LOGO, MUSIC_DROP);
  b.stop(T_END + 1);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, T_LOGO);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, bt(72));
  musicGain.gain.linearRampToValueAtTime(0, T_END);

  // Designed hits
  subBoom(0.35, 0.8, 70, 28, 2.4);
  stinger('ko_impact', 0.35, { rate: 0.55, gain: 0.7 });
  stinger('whiff_heavy', 2.55, { rate: 0.6, gain: 0.8 });
  subBoom(2.62, 0.55, 60, 30, 1.6);
  riser(bt(-4), bt(-2), 0.18);
  stinger('super_flash', bt(-2), { gain: 0.9 });
  subBoom(bt(-2), 0.7);
  announce('fight', bt(-1.45), 1.15);
  stinger('ko_impact', T_DROP, { gain: 0.9 });
  subBoom(T_DROP, 0.9, 110, 30, 1.4);
  stinger('ko_impact', T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(T_KO, 1.0, 80, 24, 2.6);
  riser(T_LOGO - 1.2, T_LOGO, 0.16);
  stinger('ko_impact', T_LOGO, { gain: 1.0 });
  stinger('ex_flash', T_LOGO, { gain: 0.9 });
  subBoom(T_LOGO, 1.0, 120, 26, 2.2);
  stinger('parry_clang', bt(68), { gain: 0.55 });
}

// ---------------------------------------------------------------------------
// Matches: seeded CPU vs CPU (with optional forced super confirms)
// ---------------------------------------------------------------------------

type Want =
  | { kind: 'combo'; min: number }
  | { kind: 'callout'; text: string }
  | { kind: 'superHit'; owner: PlayerIndex; minDamage: number }
  | { kind: 'superKo'; owner: PlayerIndex };

interface MatchCfg {
  p1: FighterId;
  p2: FighterId;
  stage: StageId;
  diff?: [AiDifficulty, AiDifficulty];
  hp?: [number, number];
  meter?: [number, number];
  forceSuper?: PlayerIndex;
  idle?: boolean;
}

class Match {
  state: GameState;
  private ai: [AiState, AiState];
  constructor(
    private cfg: MatchCfg,
    seed: number,
  ) {
    this.state = createGameState(cfg.p1, cfg.p2, { skipIntro: true, mode: 'vsCpu', stageId: cfg.stage });
    const [d0, d1] = cfg.diff ?? ['hard', 'hard'];
    this.ai = [createAiState(d0, (seed * 2654435761) >>> 0), createAiState(d1, (seed * 40503 + 977) >>> 0)];
    for (const i of [0, 1] as const) {
      const f = this.state.fighters[i];
      if (cfg.hp) f.health = Math.min(f.maxHealth, cfg.hp[i]);
      if (cfg.meter) f.superMeter = cfg.meter[i];
    }
  }
  step(): void {
    const s = this.state;
    const inputs = [createEmptyInput(), createEmptyInput()] as [ReturnType<typeof createEmptyInput>, ReturnType<typeof createEmptyInput>];
    if (!this.cfg.idle && s.phase === 'fighting') {
      inputs[0] = computeAiInput(s, 0, this.ai[0]);
      inputs[1] = computeAiInput(s, 1, this.ai[1]);
      const o = this.cfg.forceSuper;
      if (o !== undefined) {
        const me = s.fighters[o];
        const opp = s.fighters[1 - o];
        if (
          me.superMeter >= MAX_SUPER_METER &&
          opp.state === 'hitstun' &&
          me.state !== 'attack' &&
          Math.abs(me.x - opp.x) < 230
        ) {
          inputs[o].super = true;
        }
      }
    }
    stepGame(s, inputs);
  }
}

interface Found {
  seed: number;
  frame: number;
}

function searchMoment(cfg: MatchCfg, want: Want, seedBase: number, minFrame = 40): Found | null {
  const MAX_FRAMES = 1500;
  for (let k = 0; k < 60; k++) {
    const seed = seedBase + k * 7919;
    const m = new Match(cfg, seed);
    let comboStart = [-1, -1];
    let prevFlash = 0;
    const seenCallouts = new Set<number>();
    let pendingSuper: { owner: PlayerIndex; frame: number; hp: number } | null = null;
    for (let f = 0; f < MAX_FRAMES; f++) {
      m.step();
      const s = m.state;
      if (s.phase === 'matchEnd' || s.phase === 'roundEnd') {
        if (want.kind !== 'superKo') break;
      }
      // Super start
      if (s.superFlashFrames > 0 && prevFlash === 0 && s.superFlashOwner !== null) {
        const o = s.superFlashOwner;
        pendingSuper = { owner: o, frame: f, hp: s.fighters[1 - o].health };
      }
      prevFlash = s.superFlashFrames;
      if (pendingSuper && (want.kind === 'superHit' || want.kind === 'superKo')) {
        const victim = s.fighters[1 - pendingSuper.owner];
        const age = f - pendingSuper.frame;
        if (pendingSuper.owner === want.owner && pendingSuper.frame >= minFrame) {
          if (want.kind === 'superKo' && victim.health <= 0 && age < 260) {
            return { seed, frame: pendingSuper.frame };
          }
          if (want.kind === 'superHit' && age === 150) {
            if (pendingSuper.hp - victim.health >= want.minDamage) return { seed, frame: pendingSuper.frame };
          }
        }
        if (age > 260) pendingSuper = null;
      }
      if (want.kind === 'combo') {
        for (const i of [0, 1] as const) {
          const c = s.fighters[i].comboCount;
          if (c >= 2 && comboStart[i] < 0) comboStart[i] = f;
          if (c === 0) comboStart[i] = -1;
          if (c >= want.min && comboStart[i] >= minFrame) return { seed, frame: comboStart[i] };
        }
      }
      if (want.kind === 'callout') {
        for (const c of s.callouts) {
          if (seenCallouts.has(c.id)) continue;
          seenCallouts.add(c.id);
          if (c.text === want.text && f >= minFrame) return { seed, frame: f };
        }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// FX canvas drawing kit
// ---------------------------------------------------------------------------

function setFont(size: number, weight = 900, family = FONT): void {
  fx.font = `${weight} ${size}px ${family}`;
}
function spaced(px: number): void {
  (fx as unknown as { letterSpacing: string }).letterSpacing = `${px}px`;
}

function letterbox(amount: number): void {
  if (amount <= 0) return;
  const h = Math.round(132 * amount);
  fx.fillStyle = '#000';
  fx.fillRect(0, 0, W, h);
  fx.fillRect(0, H - h, W, h);
}

function vignette(strength: number): void {
  const g = fx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  fx.fillStyle = g;
  fx.fillRect(0, 0, W, H);
}

function flash(color: string, alpha: number): void {
  if (alpha <= 0.002) return;
  fx.save();
  fx.globalAlpha = clamp01(alpha);
  fx.fillStyle = color;
  fx.fillRect(0, 0, W, H);
  fx.restore();
}

function scanlines(alpha: number): void {
  fx.save();
  fx.globalAlpha = alpha;
  fx.fillStyle = '#000';
  for (let y = 0; y < H; y += 4) fx.fillRect(0, y, W, 2);
  fx.restore();
}

/** Centered italic headline with chromatic split, used for taglines and slams. */
function headline(
  text: string,
  x: number,
  y: number,
  size: number,
  opts: { fill?: string | CanvasGradient; alpha?: number; scale?: number; split?: number; spacing?: number; align?: CanvasTextAlign; stroke?: string; glow?: string; skew?: number } = {},
): void {
  const alpha = opts.alpha ?? 1;
  if (alpha <= 0.002) return;
  fx.save();
  fx.translate(x, y);
  const sc = opts.scale ?? 1;
  fx.scale(sc, sc);
  fx.transform(1, 0, opts.skew ?? -0.18, 1, 0, 0);
  setFont(size);
  spaced(opts.spacing ?? 0);
  fx.textAlign = opts.align ?? 'center';
  fx.textBaseline = 'middle';
  const split = opts.split ?? 0;
  if (split > 0.3) {
    fx.globalAlpha = alpha * 0.75;
    fx.globalCompositeOperation = 'lighter';
    fx.fillStyle = '#ff1f5a';
    fx.fillText(text, -split, 0);
    fx.fillStyle = '#00e5ff';
    fx.fillText(text, split, 0);
    fx.globalCompositeOperation = 'source-over';
  }
  fx.globalAlpha = alpha;
  if (opts.glow) {
    fx.shadowColor = opts.glow;
    fx.shadowBlur = size * 0.35;
  }
  if (opts.stroke) {
    fx.lineWidth = Math.max(4, size * 0.06);
    fx.strokeStyle = opts.stroke;
    fx.lineJoin = 'round';
    fx.strokeText(text, 0, 0);
  }
  fx.fillStyle = opts.fill ?? '#ffffff';
  fx.fillText(text, 0, 0);
  fx.restore();
}

function speedLines(seed: number, tl: number, color: string, alpha: number, dir: 1 | -1, count = 26): void {
  fx.save();
  fx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const r = hash(seed * 131 + i);
    const y = hash(seed * 17 + i * 3) * H;
    const len = 220 + r * 620;
    const speed = 2600 + r * 3200;
    const span = W + len * 2;
    let x = ((tl * speed + hash(i * 91 + seed) * span) % span) - len;
    if (dir < 0) x = W - x - len;
    fx.globalAlpha = alpha * (0.25 + r * 0.75);
    fx.fillStyle = i % 3 === 0 ? '#ffffff' : color;
    fx.fillRect(x, y, len, 1 + Math.floor(r * 4));
  }
  fx.restore();
}

/** Skewed slab with a feature name, sliding in from the left. */
function featureSlab(text: string, sub: string, color: string, tl: number, dur: number): void {
  const inT = easeOutExpo(clamp01(tl / 0.22));
  const outT = clamp01((tl - (dur - 0.18)) / 0.18);
  const x = lerp(-900, 0, inT) - outT * 1100;
  const y = 742;
  fx.save();
  fx.translate(x, y);
  fx.transform(1, 0, -0.32, 1, 0, 0);
  const g = fx.createLinearGradient(0, 0, 980, 0);
  g.addColorStop(0, hexA(color, 0.95));
  g.addColorStop(0.75, hexA(color, 0.7));
  g.addColorStop(1, hexA(color, 0));
  fx.fillStyle = g;
  fx.fillRect(0, 0, 980, 128);
  fx.fillStyle = 'rgba(4,6,14,0.88)';
  fx.fillRect(0, 128, 760, 46);
  fx.fillStyle = '#ffffff';
  fx.fillRect(0, 0, 980, 4);
  fx.restore();
  headline(text, x + 90, y + 66, 92, { align: 'left', fill: '#ffffff', stroke: 'rgba(0,0,0,0.55)', skew: -0.2 });
  fx.save();
  setFont(26, 700, MONO);
  spaced(6);
  fx.fillStyle = hexA(color, 1);
  fx.textBaseline = 'middle';
  fx.fillText(sub, x + 70, y + 152);
  fx.restore();
}

/** Bottom-right super name plate for super showcase shots. */
function superPlate(fighter: FighterId, tl: number, dur: number): void {
  const def = getFighterDef(fighter);
  const superName = def.moves.super?.name?.toUpperCase() ?? 'SUPER';
  const inT = easeOutExpo(clamp01((tl - 0.08) / 0.25));
  const outT = clamp01((tl - (dur - 0.15)) / 0.15);
  const x = W - 70 + lerp(700, 0, inT) + outT * 900;
  const y = H - 190;
  fx.save();
  fx.translate(x, y);
  fx.transform(1, 0, -0.3, 1, 0, 0);
  fx.fillStyle = hexA(def.accentColor, 0.92);
  fx.fillRect(-760, 0, 800, 10);
  fx.fillStyle = 'rgba(3,5,12,0.8)';
  fx.fillRect(-720, 16, 760, 106);
  fx.restore();
  headline(superName, x - 10, y + 70, 78, { align: 'right', fill: '#ffffff', glow: def.accentColor, skew: -0.2 });
  fx.save();
  setFont(24, 700, MONO);
  spaced(6);
  fx.textAlign = 'right';
  fx.fillStyle = def.accentColor;
  fx.fillText(`${def.name} · SUPER`, x - 30, y - 18);
  fx.restore();
}

// ---------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------

interface ShotBase {
  start: number;
  end: number;
}

interface CamCfg {
  zoom?: (tl: number, dur: number) => number;
  focus?: 'mid' | 0 | 1 | 'super';
  /** Where the focus point sits on screen (0..1). */
  anchorY?: number;
}

interface GameShot extends ShotBase {
  kind: 'game';
  match: MatchCfg;
  seed: number;
  want?: Want;
  /** Trailer time the searched moment should land on (default start + 0.4s). */
  eventAt?: number;
  /** Sim frames to run before the shot when there is no searched moment. */
  warmup?: number;
  speed?: (tl: number, dur: number) => number;
  cam?: CamCfg;
  hud: boolean;
  boss?: boolean;
  letterbox?: number;
  sfx?: boolean;
  announcer?: AnnouncerKey[];
  overlay?: (tl: number, dur: number, shot: GameShot, live: LiveGame) => void;
  cutFlash?: boolean;
  tint?: string;
}

interface CardShot extends ShotBase {
  kind: 'card';
  draw: (tl: number, dur: number) => void;
}

type Shot = GameShot | CardShot;

interface LiveGame {
  match: Match;
  acc: number;
  camX: number;
  camY: number;
  zoomNow: number;
  superOwnerSeen: PlayerIndex | null;
}

// ---- Card renderers -------------------------------------------------------

const stageImages = new Map<StageId, HTMLImageElement>();
const previewCanvas = document.createElement('canvas');
previewCanvas.width = 360;
previewCanvas.height = 360;

function drawCover(img: HTMLImageElement, zoom: number, panX: number, alpha: number): void {
  const s = Math.max(W / img.width, H / img.height) * zoom;
  const dw = img.width * s;
  const dh = img.height * s;
  fx.save();
  fx.globalAlpha = alpha;
  fx.imageSmoothingEnabled = false;
  fx.drawImage(img, (W - dw) / 2 + panX, (H - dh) / 2, dw, dh);
  fx.restore();
}

function drawFighterBig(id: FighterId, facing: 1 | -1, frame: number, anim: 'idle' | 'attack', cx: number, footY: number, scale: number, alpha = 1): void {
  renderer.renderFighterPreview(previewCanvas, id, facing, frame, anim);
  const dw = previewCanvas.width * scale;
  const dh = previewCanvas.height * scale;
  fx.save();
  fx.globalAlpha = alpha;
  fx.imageSmoothingEnabled = false;
  fx.drawImage(previewCanvas, Math.round(cx - dw / 2), Math.round(footY - dh * 0.87), Math.round(dw), Math.round(dh));
  fx.restore();
}

function rosterCard(id: FighterId, index: number, total: number, boss: boolean) {
  return (tl: number, dur: number): void => {
    const def = getFighterDef(id);
    const stage = getStageDef(def.homeStageId);
    const img = stageImages.get(stage.id);
    const left = index % 2 === 0;
    const side = left ? 1 : -1;
    const f = Math.floor(tl * 60);
    const accent = boss ? '#ff2a3d' : def.accentColor;

    fx.fillStyle = '#04060e';
    fx.fillRect(0, 0, W, H);
    if (img) drawCover(img, 1.08 + tl * 0.05, side * (tl * -60), 0.5);
    // Accent wash from the fighter's side
    const wash = fx.createLinearGradient(left ? 0 : W, 0, left ? W : 0, 0);
    wash.addColorStop(0, hexA(accent, boss ? 0.55 : 0.42));
    wash.addColorStop(0.55, 'rgba(4,6,14,0.55)');
    wash.addColorStop(1, 'rgba(4,6,14,0.9)');
    fx.fillStyle = wash;
    fx.fillRect(0, 0, W, H);

    // Big skewed accent band behind the fighter
    fx.save();
    fx.translate(left ? 560 : W - 560, 0);
    fx.transform(1, 0, -0.35 * side, 1, 0, 0);
    const bandW = lerp(0, 520, easeOutExpo(clamp01(tl / 0.18)));
    fx.fillStyle = hexA(accent, 0.28);
    fx.fillRect(-bandW / 2, 0, bandW, H);
    fx.fillStyle = hexA(accent, 0.9);
    fx.fillRect(-bandW / 2 - 18, 0, 8, H);
    fx.fillRect(bandW / 2 + 10, 0, 4, H);
    fx.restore();
    speedLines(index + 3, tl, accent, 0.5, left ? 1 : -1, 30);

    // Fighter
    const slide = easeOutExpo(clamp01(tl / 0.2));
    const fx0 = left ? 560 : W - 560;
    const anim: 'idle' | 'attack' = tl > dur * (boss ? 0.45 : 0.5) ? 'attack' : 'idle';
    const animFrame = anim === 'attack' ? f - Math.floor(dur * 30) : f;
    drawFighterBig(id, left ? 1 : -1, animFrame + 20, anim, fx0 - side * lerp(380, 0, slide), H - 40, boss ? 3.5 : 3.25);

    // Text block
    const tx = left ? 1010 : W - 1010;
    const align: CanvasTextAlign = left ? 'left' : 'right';
    const nameIn = clamp01(tl / 0.12);
    const nameScale = lerp(1.7, 1, easeOutExpo(nameIn));
    setFont(boss ? 250 : 230);
    spaced(0);
    const avail = (left ? W - tx : tx) - 90;
    const nameSize = Math.min(boss ? 250 : 230, Math.floor(((boss ? 250 : 230) * avail) / (fx.measureText(def.name).width * 1.08)));
    const nameY = boss ? 520 : 500;
    headline(def.name, tx, nameY, nameSize, {
      align,
      fill: '#ffffff',
      scale: nameScale,
      split: lerp(26, 4, nameIn),
      glow: accent,
      alpha: nameIn * 1.4,
      stroke: 'rgba(0,0,0,0.6)',
    });
    const titleIn = clamp01((tl - 0.1) / 0.15);
    headline(def.title, tx + side * lerp(80, 0, easeOutExpo(titleIn)), nameY + 150, 64, {
      align,
      fill: accent,
      alpha: titleIn,
      spacing: 14,
      glow: hexA(accent, 0.8),
    });
    // Archetype tag + super name
    const tagIn = clamp01((tl - 0.18) / 0.12);
    if (tagIn > 0) {
      fx.save();
      fx.globalAlpha = tagIn;
      setFont(30, 800, MONO);
      spaced(8);
      const tag = boss ? '★ FINAL BOSS ★' : def.archetype;
      const tw = fx.measureText(tag).width + 44;
      const bx = left ? tx : tx - tw;
      const by = nameY - nameSize * 0.5 - 70;
      fx.fillStyle = accent;
      fx.fillRect(bx, by, tw, 52);
      fx.fillStyle = '#05070f';
      fx.textBaseline = 'middle';
      fx.textAlign = 'left';
      fx.fillText(tag, bx + 22, by + 27);
      setFont(28, 700, MONO);
      spaced(6);
      fx.fillStyle = 'rgba(255,255,255,0.86)';
      fx.textAlign = align;
      fx.fillText(`SUPER  //  ${def.moves.super?.name?.toUpperCase() ?? ''}`, tx, nameY + 238);
      fx.restore();
    }
    // Index counter
    fx.save();
    setFont(26, 700, MONO);
    spaced(8);
    fx.fillStyle = 'rgba(255,255,255,0.55)';
    fx.textAlign = left ? 'right' : 'left';
    fx.fillText(`${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, left ? W - 70 : 70, 90);
    fx.restore();

    if (boss) {
      warningTape(tl, 0);
      warningTape(tl, H - 76);
      const pulse = 0.5 + 0.5 * Math.sin(tl * 26);
      flash('#ff0022', 0.06 + pulse * 0.07);
    }
    vignette(0.55);
    flash('#ffffff', 1 - clamp01(tl / 0.1));
  };
}

function warningTape(tl: number, y: number): void {
  fx.save();
  fx.fillStyle = '#ff1d36';
  fx.fillRect(0, y, W, 76);
  fx.beginPath();
  fx.rect(0, y, W, 76);
  fx.clip();
  setFont(40, 900);
  spaced(10);
  fx.fillStyle = '#05070f';
  fx.textBaseline = 'middle';
  const msg = 'WARNING  ▲  FINAL BOSS APPROACHING  ▲  ';
  const mw = fx.measureText(msg).width;
  const dir = y === 0 ? -1 : 1;
  let x = ((tl * 520 * dir) % mw) - mw;
  for (; x < W; x += mw) fx.fillText(msg, x, y + 40);
  fx.restore();
}

function bootCard(tl: number): void {
  fx.fillStyle = '#000';
  fx.fillRect(0, 0, W, H);
  const line1 = '> SYSTEM READY // INSERT COIN';
  const typed = Math.floor(clamp01((tl - 0.35) / 1.1) * line1.length);
  fx.save();
  setFont(34, 700, MONO);
  spaced(6);
  fx.textAlign = 'left';
  fx.textBaseline = 'middle';
  fx.fillStyle = '#5ff2ff';
  fx.shadowColor = '#00e5ff';
  fx.shadowBlur = 18;
  const x0 = W / 2 - 360;
  fx.fillText(line1.slice(0, typed), x0, H / 2);
  const caret = Math.floor(tl * 4) % 2 === 0;
  if (caret) {
    const w = fx.measureText(line1.slice(0, typed)).width;
    fx.fillRect(x0 + w + 8, H / 2 - 18, 18, 36);
  }
  fx.restore();
  // power-on line
  const p = clamp01(tl / 0.25);
  if (p < 1) {
    fx.fillStyle = `rgba(200,255,255,${1 - p})`;
    fx.fillRect(W / 2 - (W / 2) * p, H / 2 - 2, W * p, 4);
  }
  scanlines(0.25);
}

function fightCard(tl: number): void {
  fx.fillStyle = '#000';
  fx.fillRect(0, 0, W, H);
  const at = bt(-1.45) - bt(-2);
  if (tl < at) {
    // charging ring
    const r = lerp(900, 40, easeInOut(clamp01(tl / at)));
    fx.save();
    fx.strokeStyle = 'rgba(255,190,60,0.85)';
    fx.lineWidth = 6;
    fx.beginPath();
    fx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
    fx.stroke();
    fx.restore();
    return;
  }
  const k = tl - at;
  const g = fx.createLinearGradient(0, H / 2 - 150, 0, H / 2 + 150);
  g.addColorStop(0, '#fff8cc');
  g.addColorStop(0.5, '#ff9d2e');
  g.addColorStop(1, '#ff264d');
  const sc = lerp(2.4, 1, easeOutExpo(clamp01(k / 0.12))) + k * 0.12;
  headline('FIGHT!', W / 2, H / 2, 300, { fill: g, scale: sc, split: lerp(30, 6, clamp01(k / 0.2)), stroke: '#4d0718', glow: 'rgba(255,60,60,0.9)', spacing: 10 });
  // shock ring
  const rr = easeOutExpo(clamp01(k / 0.4)) * 1200;
  fx.save();
  fx.globalAlpha = 1 - clamp01(k / 0.4);
  fx.strokeStyle = '#ffd36b';
  fx.lineWidth = 14;
  fx.beginPath();
  fx.arc(W / 2, H / 2, rr, 0, Math.PI * 2);
  fx.stroke();
  fx.restore();
  flash('#ffffff', 0.9 - clamp01(k / 0.08));
}

function logoCard(tl: number, dur: number): void {
  // Background is the live game (idle Neo Tokyo standoff) darkened.
  fx.fillStyle = 'rgba(3,5,12,0.58)';
  fx.fillRect(0, 0, W, H);
  vignette(0.85);
  const slam = clamp01(tl / 0.16);
  const sc = lerp(2.2, 1, easeOutExpo(slam)) - Math.min(0.03, tl * 0.004);
  const cy = 430;
  const neon = fx.createLinearGradient(0, cy - 270, 0, cy - 40);
  neon.addColorStop(0, '#ffffff');
  neon.addColorStop(0.44, '#c8f9ff');
  neon.addColorStop(1, '#00e5ff');
  const brk = fx.createLinearGradient(0, cy - 20, 0, cy + 210);
  brk.addColorStop(0, '#fff8cc');
  brk.addColorStop(0.48, '#ff9d2e');
  brk.addColorStop(1, '#ff264d');
  const shake = tl < 0.35 ? (hash(Math.floor(tl * 60)) - 0.5) * 26 * (1 - tl / 0.35) : 0;
  fx.save();
  fx.translate(W / 2 + shake, cy + shake * 0.6);
  fx.scale(sc, sc);
  fx.translate(-W / 2, -cy);
  // drop shadows
  headline('NEON', W / 2 + 4, cy - 150 + 12, 250, { fill: '#09244a', spacing: 16 });
  headline('BREAKER', W / 2 + 4, cy + 85 + 12, 236, { fill: '#4d0718', spacing: 16 });
  headline('NEON', W / 2, cy - 150, 250, { fill: neon, glow: 'rgba(0,229,255,0.75)', spacing: 16, split: lerp(24, 0, clamp01(tl / 0.3)) });
  headline('BREAKER', W / 2, cy + 85, 236, { fill: brk, glow: 'rgba(255,46,76,0.75)', spacing: 16, split: lerp(24, 0, clamp01(tl / 0.3)) });
  fx.restore();

  // Slash bar
  const barIn = easeOutExpo(clamp01((tl - 0.15) / 0.4));
  fx.save();
  fx.translate(W / 2, cy + 250);
  fx.transform(1, 0, -0.5, 1, 0, 0);
  const bw = 1100 * barIn;
  const bar = fx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
  bar.addColorStop(0, 'rgba(255,38,77,0)');
  bar.addColorStop(0.22, '#ff264d');
  bar.addColorStop(0.5, '#ffc83d');
  bar.addColorStop(0.78, '#00e5ff');
  bar.addColorStop(1, 'rgba(0,229,255,0)');
  fx.fillStyle = bar;
  fx.fillRect(-bw / 2, 0, bw, 8);
  fx.restore();

  const featIn = clamp01((tl - 0.45) / 0.3);
  fx.save();
  fx.globalAlpha = featIn;
  setFont(28, 800);
  spaced(6);
  fx.textAlign = 'center';
  fx.fillStyle = 'rgba(235,245,255,0.92)';
  fx.fillText('7 FIGHTERS  ·  PERFECT PARRY  ·  EX OVERDRIVE  ·  FINAL BOSS KUROGANE', W / 2, cy + 318);
  fx.restore();

  const ctaIn = easeOutExpo(clamp01((tl - 1.9) / 0.35));
  if (ctaIn > 0) {
    fx.save();
    fx.globalAlpha = ctaIn;
    const by = cy + 400 + (1 - ctaIn) * 30;
    fx.translate(W / 2, by);
    fx.transform(1, 0, -0.3, 1, 0, 0);
    const g = fx.createLinearGradient(-430, 0, 430, 0);
    g.addColorStop(0, '#ff3b30');
    g.addColorStop(1, '#ffb52e');
    fx.fillStyle = g;
    fx.shadowColor = 'rgba(255,90,40,0.7)';
    fx.shadowBlur = 30;
    fx.fillRect(-430, 0, 860, 92);
    fx.restore();
    headline('PLAY FREE IN YOUR BROWSER', W / 2, by + 47, 54, { fill: '#ffffff', alpha: ctaIn, spacing: 4, stroke: 'rgba(80,10,0,0.4)' });
    fx.save();
    fx.globalAlpha = ctaIn;
    setFont(30, 700, MONO);
    spaced(5);
    fx.textAlign = 'center';
    fx.fillStyle = '#5ff2ff';
    fx.shadowColor = '#00e5ff';
    fx.shadowBlur = 14;
    fx.fillText('kungfudoom.github.io/neon-breaker', W / 2, by + 148);
    setFont(22, 700, MONO);
    spaced(8);
    fx.shadowBlur = 0;
    fx.fillStyle = 'rgba(255,255,255,0.6)';
    fx.fillText('KEYBOARD  ·  XBOX CONTROLLER  ·  TOUCH', W / 2, by + 196);
    fx.restore();
  }
  // ARCADE EDITION tag top-left
  fx.save();
  fx.globalAlpha = clamp01((tl - 0.6) / 0.3) * 0.9;
  fx.translate(70, 64);
  fx.transform(1, 0, -0.25, 1, 0, 0);
  fx.strokeStyle = '#00e5ff';
  fx.lineWidth = 2;
  fx.strokeRect(0, 0, 360, 46);
  setFont(22, 800, MONO);
  spaced(6);
  fx.fillStyle = '#5ff2ff';
  fx.textBaseline = 'middle';
  fx.fillText('ARCADE EDITION // V3.0', 20, 24);
  fx.restore();

  flash('#ffffff', 1 - clamp01(tl / 0.18));
  const fadeOut = clamp01((tl - (dur - 1.4)) / 1.4);
  flash('#000000', fadeOut);
}

function tagline(text: string, sub?: string) {
  return (tl: number, dur: number): void => {
    const a = clamp01(tl / 0.35) * (1 - clamp01((tl - (dur - 0.3)) / 0.3));
    const spread = 18 + tl * 6;
    fx.save();
    fx.globalAlpha = a;
    setFont(70, 900);
    spaced(spread);
    fx.textAlign = 'center';
    fx.textBaseline = 'middle';
    fx.shadowColor = 'rgba(0,0,0,0.9)';
    fx.shadowBlur = 24;
    fx.fillStyle = '#ffffff';
    fx.fillText(text, W / 2 + spread / 2, H / 2);
    if (sub) {
      setFont(26, 700, MONO);
      spaced(10);
      fx.fillStyle = 'rgba(95,242,255,0.9)';
      fx.fillText(sub, W / 2 + 5, H / 2 + 74);
    }
    fx.restore();
  };
}

// ---- The edit --------------------------------------------------------------

const SUPER_ZOOM = (tl: number): number => 1.12 + tl * 0.06;

function superShot(start: number, end: number, p1: FighterId, p2: FighterId, stage: StageId, seed: number): GameShot {
  return {
    kind: 'game',
    start,
    end,
    match: { p1, p2, stage, meter: [MAX_SUPER_METER, 0], forceSuper: 0, diff: ['hard', 'easy'] },
    seed,
    want: { kind: 'superHit', owner: 0, minDamage: 120 },
    eventAt: start + 0.12,
    hud: false,
    sfx: true,
    announcer: ['super'],
    cam: { zoom: SUPER_ZOOM, focus: 'mid' },
    cutFlash: true,
    overlay: (tl, dur) => {
      superPlate(p1, tl, dur);
      vignette(0.45);
    },
  };
}

function buildShots(): Shot[] {
  const shots: Shot[] = [];
  // ---- Cold open ----
  shots.push({ kind: 'card', start: 0, end: 2.6, draw: (tl) => bootCard(tl) });
  shots.push({
    kind: 'game',
    start: 2.6,
    end: T_MUSIC_IN,
    match: { p1: 'kael', p2: 'yumi', stage: 'neon_rooftop', idle: true },
    seed: 1,
    warmup: 120,
    hud: false,
    letterbox: 1,
    cam: { zoom: (tl) => 1.04 + tl * 0.05, focus: 'mid', anchorY: 0.55 },
    overlay: (tl, dur) => {
      tagline('THE CITY NEVER SLEEPS')(tl, dur);
      flash('#000000', 1 - clamp01(tl / 0.6));
    },
  });
  // ---- Filtered build: taglines over slow-motion fights ----
  shots.push({
    kind: 'game',
    start: bt(-35),
    end: bt(-28),
    match: { p1: 'yumi', p2: 'nyx', stage: 'astral_observatory' },
    seed: 101,
    want: { kind: 'combo', min: 3 },
    eventAt: bt(-33),
    speed: () => 0.4,
    hud: false,
    sfx: true,
    letterbox: 1,
    cam: { zoom: (tl) => 1.18 + tl * 0.03, focus: 'mid' },
    overlay: tagline('SEVEN FIGHTERS'),
  });
  shots.push({
    kind: 'game',
    start: bt(-28),
    end: bt(-22),
    match: { p1: 'gaius', p2: 'raja', stage: 'bangkok_neon_ring' },
    seed: 202,
    want: { kind: 'combo', min: 3 },
    eventAt: bt(-26.5),
    speed: () => 0.4,
    hud: false,
    sfx: true,
    letterbox: 1,
    cam: { zoom: (tl) => 1.22 - tl * 0.03, focus: 'mid' },
    overlay: tagline('SEVEN ARENAS'),
  });
  shots.push({
    kind: 'game',
    start: bt(-22),
    end: bt(-18),
    match: { p1: 'kage', p2: 'kurogane', stage: 'crimson_citadel', idle: true },
    seed: 303,
    warmup: 90,
    hud: false,
    letterbox: 1,
    tint: 'rgba(255,0,30,0.16)',
    cam: { zoom: (tl) => 1.7 + tl * 0.12, focus: 1, anchorY: 0.5 },
    overlay: tagline('ONE FINAL BOSS'),
  });
  // ---- Roster ----
  const roster = ROSTER_ORDER.filter((id) => id !== 'kurogane');
  roster.forEach((id, i) => {
    shots.push({ kind: 'card', start: bt(-18 + i * 2), end: bt(-16 + i * 2), draw: rosterCard(id, i, 7, false) });
  });
  shots.push({ kind: 'card', start: bt(-6), end: bt(-2), draw: rosterCard('kurogane', 6, 7, true) });
  shots.push({ kind: 'card', start: bt(-2), end: bt(0), draw: (tl) => fightCard(tl) });

  // ---- The drop: gameplay montage ----
  shots.push({
    kind: 'game',
    start: bt(0),
    end: bt(8),
    match: { p1: 'kael', p2: 'yumi', stage: 'neon_rooftop', meter: [60, 60] },
    seed: 11,
    want: { kind: 'combo', min: 4 },
    eventAt: bt(0.25),
    hud: true,
    sfx: true,
    announcer: ['counter', 'super'],
    cutFlash: true,
    cam: { zoom: (tl) => 1.0 + Math.max(0, 0.08 - tl * 0.2), focus: 'mid' },
  });
  shots.push({
    kind: 'game',
    start: bt(8),
    end: bt(16),
    match: { p1: 'yumi', p2: 'gaius', stage: 'shibuya_skyrail', meter: [50, 40] },
    seed: 21,
    want: { kind: 'combo', min: 5 },
    eventAt: bt(8.5),
    hud: true,
    sfx: true,
    announcer: ['counter'],
    cutFlash: true,
    overlay: (tl, dur) => featureSlab('GATLING COMBOS', 'LIGHT > HEAVY > SPECIAL > SUPER', '#00e5ff', tl, dur),
  });
  shots.push({
    kind: 'game',
    start: bt(16),
    end: bt(20),
    match: { p1: 'kage', p2: 'nyx', stage: 'midnight_bamboo_shrine', meter: [40, 40] },
    seed: 31,
    want: { kind: 'callout', text: 'PARRY!' },
    eventAt: bt(17),
    speed: (tl) => (tl > bt(17) - bt(16) - 0.05 && tl < bt(18.5) - bt(16) ? 0.45 : 1),
    hud: true,
    sfx: true,
    cutFlash: true,
    overlay: (tl, dur) => featureSlab('PERFECT PARRY', 'TAP FORWARD ON THE HIT · TURN IT AROUND', '#5cf2b8', tl, dur),
  });
  shots.push({
    kind: 'game',
    start: bt(20),
    end: bt(24),
    match: { p1: 'raja', p2: 'kael', stage: 'bangkok_neon_ring', meter: [100, 30], diff: ['hard', 'normal'] },
    seed: 41,
    want: { kind: 'callout', text: 'EX!' },
    eventAt: bt(20.5),
    hud: true,
    sfx: true,
    cutFlash: true,
    overlay: (tl, dur) => featureSlab('EX OVERDRIVE', 'BURN METER · POWER UP YOUR SPECIALS', '#ffb52e', tl, dur),
  });
  // Super showcase
  const s0 = superShot(bt(24), bt(32), 'gaius', 'kage', 'ironclad_foundry', 51);
  const baseOverlay = s0.overlay!;
  s0.overlay = (tl, dur, shot, live) => {
    baseOverlay(tl, dur, shot, live);
    if (tl > 0.9) featureSlab('CINEMATIC SUPERS', 'EVERY FIGHTER · ONE-OF-A-KIND FINISHER', '#ff3b5c', tl - 0.9, dur - 0.9);
  };
  shots.push(s0);
  shots.push(superShot(bt(32), bt(36), 'nyx', 'raja', 'astral_observatory', 61));
  shots.push(superShot(bt(36), bt(40), 'kage', 'yumi', 'midnight_bamboo_shrine', 71));
  shots.push(superShot(bt(40), bt(44), 'yumi', 'kael', 'shibuya_skyrail', 81));
  shots.push(superShot(bt(44), bt(48), 'raja', 'gaius', 'bangkok_neon_ring', 91));
  shots.push(superShot(bt(48), bt(52), 'kael', 'nyx', 'neon_rooftop', 111));
  // Final boss finisher: Kurogane's super K.O. lands on the K.O. hit.
  shots.push({
    kind: 'game',
    start: bt(52),
    end: T_LOGO,
    match: {
      p1: 'kael',
      p2: 'kurogane',
      stage: 'crimson_citadel',
      hp: [230, 640],
      meter: [30, MAX_SUPER_METER],
      forceSuper: 1,
      diff: ['normal', 'hard'],
    },
    seed: 131,
    want: { kind: 'superKo', owner: 1 },
    eventAt: bt(54),
    speed: (tl, dur) => {
      const ko = T_KO - bt(52);
      if (tl < ko - 0.05) return 1;
      return tl < dur - 0.9 ? 0.32 : 0.15;
    },
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['super', 'ko'],
    cutFlash: true,
    cam: {
      zoom: (tl) => {
        const ko = T_KO - bt(52);
        return tl < ko ? 1.0 : 1.0 + easeOutExpo(clamp01((tl - ko) / 0.6)) * 0.4;
      },
      focus: 0,
    },
    overlay: (tl) => {
      if (tl < 1.6) featureSlab('FINAL BOSS', 'KUROGANE · THE CRIMSON CITADEL', '#ff2a3d', tl, 1.6);
      const ko = T_KO - bt(52);
      if (tl >= ko) {
        const k = tl - ko;
        flash('#ffffff', 0.95 - clamp01(k / 0.12));
        fx.save();
        fx.globalAlpha = clamp01(k / 0.3) * 0.5;
        fx.fillStyle = '#000';
        fx.fillRect(0, 0, W, H);
        fx.restore();
        const g = fx.createLinearGradient(0, H / 2 - 170, 0, H / 2 + 170);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, '#ff6b6b');
        g.addColorStop(1, '#b3001b');
        headline('K.O.', W / 2, H / 2, 360, {
          fill: g,
          scale: lerp(2.0, 1, easeOutExpo(clamp01(k / 0.15))) + k * 0.05,
          split: lerp(30, 5, clamp01(k / 0.3)),
          stroke: '#2a0008',
          glow: 'rgba(255,0,40,0.9)',
          spacing: 20,
        });
        letterbox(easeOutExpo(clamp01(k / 0.4)));
      }
    },
  });
  // Logo end card over the Neo Tokyo standoff.
  shots.push({
    kind: 'game',
    start: T_LOGO,
    end: T_END,
    match: { p1: 'kael', p2: 'yumi', stage: 'neon_rooftop', idle: true },
    seed: 2,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => logoCard(tl, dur),
  });
  return shots;
}

// ---------------------------------------------------------------------------
// Frame driver
// ---------------------------------------------------------------------------

let shots: Shot[] = [];
let current: Shot | null = null;
let live: LiveGame | null = null;
const resolved = new Map<Shot, { seed: number; startFrame: number }>();

function shotAt(t: number): Shot {
  for (const s of shots) if (t >= s.start && t < s.end) return s;
  return shots[shots.length - 1];
}

function ticksBetween(shot: GameShot, from: number, to: number): number {
  let acc = 0;
  let ticks = 0;
  const dur = shot.end - shot.start;
  for (let t = from; t < to - 1e-6; t += 1 / OUT_FPS) {
    acc += shot.speed ? shot.speed(t - shot.start, dur) : 1;
    while (acc >= 1) {
      acc -= 1;
      ticks += 1;
    }
  }
  return ticks;
}

function resolveShot(shot: GameShot): { seed: number; startFrame: number } {
  const cached = resolved.get(shot);
  if (cached) return cached;
  let out = { seed: shot.seed, startFrame: shot.warmup ?? 0 };
  if (shot.want) {
    const found = searchMoment(shot.match, shot.want, shot.seed);
    if (found) {
      const before = ticksBetween(shot, shot.start, shot.eventAt ?? shot.start + 0.4);
      out = { seed: found.seed, startFrame: Math.max(0, found.frame + 1 - before) };
    } else {
      console.warn('[trailer] no moment found for shot at', shot.start.toFixed(2), shot.want);
    }
  }
  resolved.set(shot, out);
  return out;
}

const portraitImgs = new Map<string, HTMLImageElement>();

async function enterShot(shot: Shot): Promise<void> {
  current = shot;
  live = null;
  gameSfxOn = false;
  if (shot.kind !== 'game') {
    document.body.classList.add('no-hud');
    return;
  }
  const { seed, startFrame } = resolveShot(shot);
  const match = new Match(shot.match, seed);
  renderer.resetTransientVfx();
  hud.resetDrainBars();
  for (let i = 0; i < startFrame; i++) {
    match.step();
    renderer.ingestSimulationTick(match.state);
  }
  live = { match, acc: 0, camX: -1, camY: -1, zoomNow: 1, superOwnerSeen: null };
  allowedAnnouncer = new Set(shot.announcer ?? []);
  gameSfxOn = !!shot.sfx;
  gameAudio.setSfxEnabled(gameSfxOn);
  document.body.classList.toggle('no-hud', !shot.hud);
  if (shot.hud) {
    hud.updateFightHud(match.state, hudSnapshot(match.state, !!shot.boss));
    // Make sure HUD portraits are decoded before the first captured frame.
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('#hud-layer img'));
    await Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : im.decode().catch(() => undefined))));
  }
}

function applyCamera(shot: GameShot, lg: LiveGame, tl: number, dur: number): void {
  const z = shot.cam?.zoom ? shot.cam.zoom(tl, dur) : 1;
  const s = lg.match.state;
  let focus = shot.cam?.focus ?? 'mid';
  if (focus === 'super') focus = s.superFlashOwner ?? lg.superOwnerSeen ?? 'mid';
  const r = renderer as unknown as { camZoom: number; camCenterX: number; camCenterY: number };
  let wx: number;
  let wy: number;
  if (focus === 'mid') {
    wx = (s.fighters[0].x + s.fighters[1].x) / 2;
    wy = Math.min(s.fighters[0].y, s.fighters[1].y) - 110;
  } else {
    wx = s.fighters[focus].x;
    wy = s.fighters[focus].y - 120;
  }
  // world -> 960x540 canvas -> 1920x1080 CSS pixels
  const cx = ((wx - r.camCenterX) * r.camZoom + 480) * 2;
  const cy = ((wy - r.camCenterY) * r.camZoom + 270) * 2;
  if (lg.camX < 0) {
    lg.camX = cx;
    lg.camY = cy;
  } else {
    lg.camX = lerp(lg.camX, cx, 0.12);
    lg.camY = lerp(lg.camY, cy, 0.12);
  }
  const sx = W / 2;
  const sy = H * (shot.cam?.anchorY ?? 0.52);
  let tx = sx - W / 2 - (lg.camX - W / 2) * z;
  let ty = sy - H / 2 - (lg.camY - H / 2) * z;
  const mx = ((z - 1) * W) / 2;
  const my = ((z - 1) * H) / 2;
  tx = Math.max(-mx, Math.min(mx, tx));
  ty = Math.max(-my, Math.min(my, ty));
  gameCanvas.style.transform = z === 1 ? 'none' : `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${z.toFixed(4)})`;
}

async function renderFrame(i: number): Promise<void> {
  const t = i / OUT_FPS;
  audioNow = t;
  const shot = shotAt(t);
  if (shot !== current) await enterShot(shot);
  const tl = t - shot.start;
  const dur = shot.end - shot.start;
  fx.clearRect(0, 0, W, H);
  fx.globalAlpha = 1;
  fx.globalCompositeOperation = 'source-over';

  if (shot.kind === 'card') {
    gameCanvas.style.transform = 'none';
    shot.draw(tl, dur);
    statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
    return;
  }

  const lg = live!;
  if (i > 0 || tl > 0) {
    lg.acc += shot.speed ? shot.speed(tl, dur) : 1;
    while (lg.acc >= 1) {
      lg.acc -= 1;
      const prev = gameAudio.captureSnapshot(lg.match.state);
      lg.match.step();
      if (gameSfxOn) gameAudio.handleStepEvents(prev, lg.match.state);
      renderer.ingestSimulationTick(lg.match.state);
      if (lg.match.state.superFlashOwner !== null) lg.superOwnerSeen = lg.match.state.superFlashOwner;
    }
  }
  renderer.render(lg.match.state);
  if (shot.hud) hud.updateFightHud(lg.match.state, hudSnapshot(lg.match.state, !!shot.boss));
  applyCamera(shot, lg, tl, dur);

  if (shot.tint) {
    fx.fillStyle = shot.tint;
    fx.fillRect(0, 0, W, H);
  }
  if (shot.letterbox) letterbox(shot.letterbox);
  shot.overlay?.(tl, dur, shot, lg);
  if (shot.cutFlash) flash('#ffffff', 0.85 - clamp01(tl / 0.09) * 0.85);
  statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
}

async function renderAudioWav(): Promise<string> {
  const buf = await actx.startRendering();
  const ch = [buf.getChannelData(0), buf.getChannelData(1)];
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const wr = (o: number, s: string) => {
    for (let k = 0; k < s.length; k++) out.setUint8(o + k, s.charCodeAt(k));
  };
  wr(0, 'RIFF');
  out.setUint32(4, 36 + n * 4, true);
  wr(8, 'WAVE');
  wr(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, AUDIO_RATE, true);
  out.setUint32(28, AUDIO_RATE * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  wr(36, 'data');
  out.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 2; c++) {
      const v = Math.max(-1, Math.min(1, ch[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function init(): Promise<void> {
  statusEl.textContent = 'loading assets…';
  await renderer.preloadAll();
  await Promise.all(
    ROSTER_ORDER.map(async (id) => {
      const stage = getStageDef(getFighterDef(id).homeStageId);
      stageImages.set(stage.id, await loadImage(`${BASE}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}`));
      portraitImgs.set(id, await loadImage(`${BASE}sprites/${id}/portrait.png?v=${SPRITE_ASSET_VERSION}`));
    }),
  );
  await document.fonts.load(`900 100px ${FONT}`);
  await document.fonts.load(`700 30px ${MONO}`);
  await initAudio();
  shots = buildShots();
  statusEl.textContent = 'searching moments…';
  for (const s of shots) if (s.kind === 'game') resolveShot(s);
  statusEl.textContent = 'ready';
}

const ready = init();

const api = {
  fps: OUT_FPS,
  totalFrames: TOTAL_FRAMES,
  duration: T_END,
  ready: () => ready.then(() => true),
  renderFrame,
  renderAudioWav,
  shotsInfo: () =>
    shots.map((s) => ({
      start: +s.start.toFixed(3),
      end: +s.end.toFixed(3),
      kind: s.kind,
      resolved: s.kind === 'game' ? resolved.get(s) : undefined,
    })),
};
(window as unknown as { trailer: typeof api }).trailer = api;

// Live preview when opened by hand (no ?capture): plays the picture in real time without audio.
if (!new URLSearchParams(location.search).has('capture')) {
  void ready.then(() => {
    const t0 = performance.now();
    let busy = false;
    const tick = async () => {
      if (!busy) {
        busy = true;
        const i = Math.floor(((performance.now() - t0) / 1000) * OUT_FPS) % TOTAL_FRAMES;
        await renderFrame(i);
        busy = false;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
} else {
  document.body.classList.add('capturing');
}
