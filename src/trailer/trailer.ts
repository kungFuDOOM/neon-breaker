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
import '@fontsource/anton/400.css';
import '@fontsource/press-start-2p/400.css';
import antonUrl from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import { AiDifficulty, AiState, computeAiInput, createAiState } from '../engine/ai';
import { ArcadeAudio, SFX_CLIP_KEYS } from '../engine/audio';
import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { createGameState, stepGame } from '../engine/combat';
import { getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import { ARCADE_ENDINGS } from '../engine/fighterStory';
import { koFrame, koTimeScale } from '../engine/koCinematic';
import { getFighterPalette, PaletteId } from '../engine/palettes';
import { MASTERY_MILESTONES } from '../engine/progress';
import { ArcadeRenderer } from '../engine/renderer';
import { createTrainingTracker, stepTrainingTracker, TrainingTracker } from '../engine/trainingData';
import { getStageDef } from '../engine/stages';
import {
  createEmptyInput,
  FighterId,
  GameMode,
  GameState,
  InputState,
  MAX_SUPER_METER,
  PlayerIndex,
  StageId,
} from '../engine/types';
import { ArcadeEndingScene } from '../ui/arcadeEnding';
import { ArcadeHud, HudCallbacks, SurvivalUiState, UiConfigSnapshot } from '../ui/hud';
import { VsSplash } from '../ui/vsSplash';
import { COMPARE_SCENES } from './compareScenes';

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
/** The trailer opens 4 beats before the drop (cold open hit + 2-beat break), straight into the music. */
const T_DROP = 4 * BEAT;
const MUSIC_INTRO_AT = MUSIC_DROP - T_DROP;
const bt = (n: number): number => T_DROP + n * BEAT;
const T_KO = bt(40);
const T_LOGO = bt(42);
const T_END = bt(52);

/**
 * Which edit to build: 'launch' (the 27s hype cut on neo-tokyo.mp3) or 'gameplay'
 * (the ~51s follow-up on shibuya.mp3 built from longer fight takes and split screens).
 */
type CutId = 'launch' | 'gameplay' | 'challengers' | 'online' | 'update';
const CUT_PARAM = new URLSearchParams(location.search).get('cut');
const CUT: CutId = CUT_PARAM === 'gameplay' || CUT_PARAM === 'challengers' || CUT_PARAM === 'online' || CUT_PARAM === 'update' ? CUT_PARAM : 'launch';

/** Where the end card sends people. */
const SITE_URL = 'NEONBREAKER.XYZ';

// Gameplay cut: shibuya.mp3 at ~91.8 BPM (bar = 2.6144s). Bar-aligned music points:
const G_BEAT = 2.6144 / 4;
const G_BUILD = 120.85; // 2-bar build into the big section
const G_DROP = G_BUILD + 2 * 2.6144; // 126.08
const G_SPLICE_TO = 86.86; // second high-energy section used after the splice
const G_OUTRO = 152.22; // quiet outro under the logo
const G_T_DROP = G_DROP - G_BUILD;
const gb = (n: number): number => G_T_DROP + n * G_BEAT;
const G_T_SPLICE = gb(40);
const G_T_KO = gb(56);
const G_T_LOGO = G_T_KO + 1.5 * G_BEAT;
const G_T_END = G_T_LOGO + 8.6;

// New-challengers cut: neo-tokyo.mp3 opening (124 BPM, bars on 0.26 + k * 1.9355s).
const C_BAR = (60 / 124) * 4;
const C_BEAT = C_BAR / 4;
const C_INTRO = 0.26 + 4 * C_BAR; // quiet 4-bar tension
const C_DROP = 0.26 + 8 * C_BAR; // 16-bar loud section
const C_T_DROP = C_DROP - C_INTRO;
const cb = (n: number): number => C_T_DROP + n * C_BEAT;
const C_T_KO = cb(54);
const C_T_LOGO = cb(56);
const C_T_END = C_T_LOGO + 6.4;

// Online cut: shibuya.mp3's opening section. Its real tempo is 153 BPM: drop at 6.59s, then a
// two-beat break at beats 14-15 that comes back in on beat 16.
const O_BEAT = 60 / 153;
const O_DROP = 6.59;
const O_T_DROP = 8 * O_BEAT;
const ob = (n: number): number => O_T_DROP + n * O_BEAT;
const O_T_KO = ob(80);
const O_T_LOGO = ob(84);
const O_T_END = O_T_LOGO + 6.4;

// Update cut: two of the game's new stage themes, both on an exact grid from 0s. foundry-turbine.mp3
// (155 BPM) comes in on its two-bar break and drops at bar 24; crimson-citadel.mp3 (150 BPM) takes
// over for Survival.
const U_BEAT = 60 / 155;
const U_DROP = 24 * 4 * U_BEAT;
const U_T_DROP = 8 * U_BEAT;
const ub = (n: number): number => U_T_DROP + n * U_BEAT;
const V_BEAT = 60 / 150;
const V_FROM = 32 * 4 * V_BEAT;
const V_LOGO_FROM = 40 * 4 * V_BEAT;
/** The "new look" chapter takes the first 22 beats after the drop; every later chapter counts from its end. */
const U_LOOK = 22;
const uc = (n: number): number => ub(U_LOOK + n);
const U_T_SPLICE = uc(68);
const vb = (n: number): number => U_T_SPLICE + n * V_BEAT;
const U_T_KO = vb(22);
const U_T_LOGO = vb(29);
const U_T_END = U_T_LOGO + 6.6;

/** The three fighters the challengers cut reveals, in reveal order. */
const NEW_FIGHTERS: FighterId[] = ['volt', 'hana', 'rexx'];

const DURATION = CUT === 'gameplay' ? G_T_END : CUT === 'challengers' ? C_T_END : CUT === 'online' ? O_T_END : CUT === 'update' ? U_T_END : T_END;
const TOTAL_FRAMES = Math.round(DURATION * OUT_FPS);
const AUDIO_RATE = 48000;

const BASE = import.meta.env.BASE_URL;
const FONT = '"Anton", Impact, "Arial Narrow", sans-serif';
const MONO = '"Press Start 2P", "Consolas", monospace';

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

const portraitSrc = (id: FighterId, palette: PaletteId): string =>
  renderer.getPortraitDataUrl(id, palette) ?? `${BASE}sprites/${id}/portrait.png?v=${SPRITE_ASSET_VERSION}`;

function hudSnapshot(state: GameState, boss: boolean, cfg?: MatchCfg, tracker?: TrainingTracker): UiConfigSnapshot {
  const training = cfg?.mode === 'training';
  return {
    screen: 'playing',
    mode: cfg?.mode ?? 'vsCpu',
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
    dummyGuardMode: 'off',
    showFrameData: training,
    showInputHistory: training,
    showComboTrials: training,
    trainingTracker: tracker,
    activeInputDevice: 'keyboard',
    sfxVolume: 1,
    musicVolume: 1,
    showSettings: false,
    tutorial: null,
    palettes: cfg?.palettes ?? ['default', 'default'],
    clearedFighters: [],
    clearCounts: {},
    bestClearTimes: {},
    portraitSrc,
    winQuote: null,
    survivalBest: cfg?.survival?.best ?? 0,
    survival: cfg?.survival ?? null,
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
const actx = new OfflineAudioContext(2, Math.ceil((DURATION + 1.5) * AUDIO_RATE), AUDIO_RATE);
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
let musicBufferB: AudioBuffer | null = null;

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
  musicBuffer = await decode(`${BASE}audio/music/${CUT === 'gameplay' || CUT === 'online' ? 'shibuya' : 'neo-tokyo'}.mp3`);
  if (CUT === 'update') {
    musicBuffer = await decode(`${BASE}audio/music/foundry-turbine.mp3`);
    musicBufferB = await decode(`${BASE}audio/music/crimson-citadel.mp3`);
  }
  if (CUT === 'challengers') await document.fonts.ready;

  const t0 = performance.now();
  while (gameAudioAny.sfxBuffers.size < SFX_CLIP_KEYS.length && performance.now() - t0 < 15000) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (CUT === 'gameplay') scheduleGameplayMusic();
  else if (CUT === 'challengers') scheduleChallengerMusic();
  else if (CUT === 'online') scheduleOnlineMusic();
  else if (CUT === 'update') scheduleUpdateMusic();
  else scheduleMusic();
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
  musicFilter.frequency.value = 20000;
  // Part 1: in hot, 4 beats before the drop, all the way to the final K.O.
  const a = actx.createBufferSource();
  a.buffer = musicBuffer;
  a.connect(musicGain);
  a.start(0, MUSIC_INTRO_AT);
  a.stop(T_KO + 0.08);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, 0);
  // Duck the 2-beat break so FIGHT! owns it, then slam back on the drop.
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, bt(-2));
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL * 0.55, bt(-1.8));
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 0.55, T_DROP - 0.02);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, T_DROP);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, T_KO + 0.05);

  // Part 2: the drop again under the logo, fading out with the end card.
  const b = actx.createBufferSource();
  b.buffer = musicBuffer;
  b.connect(musicGain);
  b.start(T_LOGO, MUSIC_DROP);
  b.stop(T_END + 1);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, T_LOGO);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, bt(48.5));
  musicGain.gain.linearRampToValueAtTime(0, T_END);

  // Designed hits
  stinger('ko_impact', 0, { gain: 0.9 });
  subBoom(0, 0.9, 110, 28, 1.6);
  stinger('super_flash', bt(-2), { gain: 0.9 });
  subBoom(bt(-2), 0.7);
  announce('fight', bt(-1.45), 1.15);
  stinger('ko_impact', T_DROP, { gain: 0.9 });
  subBoom(T_DROP, 0.9, 110, 30, 1.4);
  for (const n of WORD_BEATS) {
    stinger('hit_heavy', bt(n), { gain: 0.8, rate: 0.85 });
    subBoom(bt(n), 0.55, 90, 32, 0.7);
  }
  stinger('super_flash', bt(32), { gain: 0.8, rate: 0.8 });
  subBoom(bt(32), 0.8, 70, 26, 1.4);
  stinger('ko_impact', T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(T_KO, 1.0, 80, 24, 2.6);
  riser(T_LOGO - 0.9, T_LOGO, 0.16);
  stinger('ko_impact', T_LOGO, { gain: 1.0 });
  stinger('ex_flash', T_LOGO, { gain: 0.9 });
  subBoom(T_LOGO, 1.0, 120, 26, 2.2);
}

function scheduleGameplayMusic(): void {
  if (!musicBuffer) return;
  musicFilter.frequency.value = 20000;
  const play = (at: number, offset: number, stopAt: number) => {
    const src = actx.createBufferSource();
    src.buffer = musicBuffer;
    src.connect(musicGain);
    src.start(at, offset);
    src.stop(stopAt);
  };
  // Build -> big section -> (splice on the Final Boss hit) -> second section -> hard stop on the K.O.
  play(0, G_BUILD, G_T_SPLICE + 0.03);
  play(G_T_SPLICE, G_SPLICE_TO, G_T_KO + 0.06);
  play(G_T_LOGO, G_OUTRO, G_T_END + 1);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 0.8, 0);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 0.8, G_T_DROP - 0.05);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, G_T_DROP);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, G_T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, G_T_KO + 0.05);
  musicGain.gain.setValueAtTime(0, G_T_LOGO - 0.01);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL * 1.25, G_T_LOGO + 0.02);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 1.25, G_T_END - 2.6);
  musicGain.gain.linearRampToValueAtTime(0, G_T_END);

  announce('round1', 0.12, 1.1);
  stinger('ko_impact', G_T_DROP, { gain: 0.9 });
  subBoom(G_T_DROP, 0.9, 110, 30, 1.4);
  // Split-screen panel slams
  for (const n of [8, 10, 32, 34, 36]) {
    stinger('hit_heavy', gb(n), { gain: 0.55, rate: 0.9 });
    subBoom(gb(n), 0.45, 90, 34, 0.6);
  }
  riser(G_T_SPLICE - 1.3, G_T_SPLICE, 0.16);
  stinger('super_flash', G_T_SPLICE, { gain: 0.95, rate: 0.8 });
  stinger('ko_impact', G_T_SPLICE, { gain: 0.8 });
  subBoom(G_T_SPLICE, 0.9, 70, 26, 1.6);
  stinger('ko_impact', G_T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(G_T_KO, 1.0, 80, 24, 2.6);
  riser(G_T_LOGO - 0.9, G_T_LOGO, 0.16);
  stinger('ko_impact', G_T_LOGO, { gain: 1.0 });
  stinger('ex_flash', G_T_LOGO, { gain: 0.9 });
  subBoom(G_T_LOGO, 1.0, 120, 26, 2.2);
}

function scheduleChallengerMusic(): void {
  if (!musicBuffer) return;
  const play = (at: number, offset: number, stopAt: number) => {
    const src = actx.createBufferSource();
    src.buffer = musicBuffer;
    src.connect(musicGain);
    src.start(at, offset);
    src.stop(stopAt);
  };
  // Tension bars (filtered, opening up into the drop) -> 16-bar section -> hard stop on the K.O.
  play(0, C_INTRO, C_T_KO + 0.06);
  // Logo lands on the drop again.
  play(C_T_LOGO, C_DROP, C_T_END + 1);
  musicGain.gain.setValueAtTime(0.0001, 0);
  musicGain.gain.exponentialRampToValueAtTime(MUSIC_LEVEL * 0.9, 0.8);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 0.9, C_T_DROP - 0.03);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, C_T_DROP);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, C_T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, C_T_KO + 0.05);
  musicGain.gain.setValueAtTime(0, C_T_LOGO - 0.01);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, C_T_LOGO + 0.02);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, C_T_END - 2.4);
  musicGain.gain.linearRampToValueAtTime(0, C_T_END);
  musicFilter.frequency.setValueAtTime(700, 0);
  musicFilter.frequency.setValueAtTime(700, cb(-8));
  musicFilter.frequency.exponentialRampToValueAtTime(2400, cb(-2));
  musicFilter.frequency.exponentialRampToValueAtTime(20000, C_T_DROP);

  // Terminal glitch blips + silhouette slams
  subBoom(0.15, 0.7, 70, 28, 2.0);
  for (const at of [0.35, 1.3, 2.25]) stinger('block_guard', at, { gain: 0.45, rate: 1.6 });
  for (const n of [-8, -6, -4]) {
    stinger('hit_heavy', cb(n), { gain: 0.8, rate: 0.8 });
    subBoom(cb(n), 0.7, 90, 30, 0.9);
  }
  riser(cb(-2) - 0.6, C_T_DROP, 0.2);
  stinger('super_flash', cb(-2), { gain: 0.9 });
  // Reveals land one beat into each card
  for (const n of [1, 13, 25]) {
    stinger('ex_flash', cb(n), { gain: 1.0 });
    stinger('ko_impact', cb(n), { gain: 0.8 });
    subBoom(cb(n), 0.95, 120, 28, 1.4);
  }
  stinger('ko_impact', C_T_DROP, { gain: 0.6 });
  for (const n of [36, 38, 40]) {
    stinger('hit_heavy', cb(n), { gain: 0.55, rate: 0.9 });
    subBoom(cb(n), 0.45, 90, 34, 0.6);
  }
  stinger('ko_impact', C_T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(C_T_KO, 1.0, 80, 24, 2.6);
  riser(C_T_LOGO - 0.8, C_T_LOGO, 0.16);
  stinger('ko_impact', C_T_LOGO, { gain: 1.0 });
  stinger('ex_flash', C_T_LOGO, { gain: 0.9 });
  subBoom(C_T_LOGO, 1.0, 120, 26, 2.2);
}

function scheduleOnlineMusic(): void {
  if (!musicBuffer) return;
  musicFilter.frequency.value = 20000;
  const play = (at: number, offset: number, stopAt: number) => {
    const src = actx.createBufferSource();
    src.buffer = musicBuffer;
    src.connect(musicGain);
    src.start(at, offset);
    src.stop(stopAt);
  };
  play(0, O_DROP - O_T_DROP, O_T_KO + 0.06);
  play(O_T_LOGO, O_DROP, O_T_END + 1);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 1.2, 0);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL * 1.2, O_T_DROP - 0.03);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, O_T_DROP);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, O_T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, O_T_KO + 0.05);
  musicGain.gain.setValueAtTime(0, O_T_LOGO - 0.01);
  musicGain.gain.linearRampToValueAtTime(MUSIC_LEVEL, O_T_LOGO + 0.02);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, O_T_END - 2.2);
  musicGain.gain.linearRampToValueAtTime(0, O_T_END);

  // Versus screen: P1, P2, VS, FIGHT!
  for (const n of [-8, -6]) {
    stinger('hit_heavy', ob(n), { gain: 0.9, rate: 0.85 });
    subBoom(ob(n), 0.7, 100, 30, 0.8);
  }
  stinger('super_flash', ob(-4), { gain: 0.9 });
  subBoom(ob(-4), 0.8, 110, 30, 1.0);
  announce('fight', ob(-2), 1.15);
  riser(ob(-4), O_T_DROP, 0.16);
  stinger('ko_impact', O_T_DROP, { gain: 0.9 });
  subBoom(O_T_DROP, 0.9, 110, 30, 1.2);
  // The music drops out for NOW, and comes back on ONLINE
  subBoom(ob(14), 0.8, 70, 26, 0.8);
  stinger('ex_flash', ob(16), { gain: 1.0 });
  stinger('ko_impact', ob(16), { gain: 0.9 });
  subBoom(ob(16), 1.0, 120, 28, 1.4);
  // Online card lines, split panels, word slams
  for (const n of [18, 20, 22, 24, 26, 28, 34, 72]) {
    stinger('hit_heavy', ob(n), { gain: 0.6, rate: 0.9 });
    subBoom(ob(n), 0.45, 90, 34, 0.6);
  }
  // One thump per fighter in the roll call
  for (let k = 0; k < 10; k++) subBoom(ob(36 + k * 2), 0.4, 90, 36, 0.5);
  stinger('ko_impact', O_T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(O_T_KO, 1.0, 80, 24, 2.4);
  riser(O_T_LOGO - 0.8, O_T_LOGO, 0.16);
  stinger('ko_impact', O_T_LOGO, { gain: 1.0 });
  stinger('ex_flash', O_T_LOGO, { gain: 0.9 });
  subBoom(O_T_LOGO, 1.0, 120, 26, 2.2);
}

function scheduleUpdateMusic(): void {
  if (!musicBuffer || !musicBufferB) return;
  musicFilter.frequency.value = 20000;
  const play = (buf: AudioBuffer, at: number, offset: number, stopAt: number) => {
    const src = actx.createBufferSource();
    src.buffer = buf;
    src.connect(musicGain);
    src.start(at, offset);
    src.stop(stopAt);
  };
  play(musicBuffer, 0, U_DROP - U_T_DROP, U_T_SPLICE + 0.02);
  play(musicBufferB, U_T_SPLICE, V_FROM, U_T_KO + 0.06);
  play(musicBufferB, U_T_LOGO, V_LOGO_FROM, U_T_END + 1);
  const B_LEVEL = MUSIC_LEVEL * 1.15;
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, 0);
  musicGain.gain.setValueAtTime(MUSIC_LEVEL, U_T_SPLICE - 0.01);
  musicGain.gain.linearRampToValueAtTime(B_LEVEL, U_T_SPLICE);
  musicGain.gain.setValueAtTime(B_LEVEL, U_T_KO - 0.01);
  musicGain.gain.linearRampToValueAtTime(0, U_T_KO + 0.05);
  musicGain.gain.setValueAtTime(0, U_T_LOGO - 0.01);
  musicGain.gain.linearRampToValueAtTime(B_LEVEL, U_T_LOGO + 0.02);
  musicGain.gain.setValueAtTime(B_LEVEL, U_T_END - 2.2);
  musicGain.gain.linearRampToValueAtTime(0, U_T_END);

  const slam = (at: number, gain = 0.6) => {
    stinger('hit_heavy', at, { gain, rate: 0.9 });
    subBoom(at, gain * 0.8, 95, 32, 0.7);
  };
  const big = (at: number) => {
    stinger('ko_impact', at, { gain: 0.9 });
    subBoom(at, 0.95, 115, 28, 1.3);
  };
  // THE / BIGGEST / UPDATE / YET
  for (const n of [-8, -6, -4, -2]) slam(ub(n), 0.8);
  riser(ub(-4), U_T_DROP, 0.16);
  // New look: a hit a beat, the super, then each fighter locking in on the select screen
  big(ub(0));
  slam(ub(2), 0.6);
  for (let n = 17; n < 21; n++) stinger('ex_flash', ub(n), { gain: 0.45, rate: 1 + (n - 17) * 0.08 });
  slam(ub(16), 0.6);
  slam(ub(21), 0.9);
  // Chapter slams: throws, Nyx, outfits
  for (const n of [0, 22, 34]) big(uc(n));
  // Outfit tiers climb in pitch up to gold, then the gold line-up
  for (let k = 0; k < 5; k++) stinger('ex_flash', uc(36 + k * 2), { gain: 0.55 + k * 0.1, rate: 0.85 + k * 0.12 });
  slam(uc(44), 0.8);
  big(uc(46));
  for (const n of [54, 58, 62]) slam(uc(n), 0.6);
  // Survival
  big(vb(0));
  for (const n of [2, 4, 6]) slam(vb(n), 0.6);
  stinger('super_flash', vb(8), { gain: 0.9 });
  slam(vb(8) + 0.2, 0.9);
  stinger('ko_impact', U_T_KO, { gain: 1.0, rate: 0.8 });
  subBoom(U_T_KO, 1.0, 80, 24, 2.6);
  riser(U_T_LOGO - 0.9, U_T_LOGO, 0.16);
  stinger('ex_flash', U_T_LOGO, { gain: 0.9 });
  big(U_T_LOGO);
}

/** Beats (from the drop) that get a full-screen word slam. */
const WORD_BEATS = [6, 11, 14, 17];

// ---------------------------------------------------------------------------
// Matches: seeded CPU vs CPU (with optional forced super confirms)
// ---------------------------------------------------------------------------

type Want =
  | { kind: 'combo'; min: number; owner?: PlayerIndex }
  | { kind: 'callout'; text: string }
  | { kind: 'superHit'; owner: PlayerIndex; minDamage: number }
  | { kind: 'superKo'; owner: PlayerIndex; /** Most frames from super start to the K.O. */ within?: number };

interface MatchCfg {
  p1: FighterId;
  p2: FighterId;
  stage: StageId;
  diff?: [AiDifficulty, AiDifficulty];
  hp?: [number, number];
  meter?: [number, number];
  forceSuper?: PlayerIndex;
  idle?: boolean;
  /** Start on the real "ROUND 1 -> FIGHT!" intro instead of mid-fight. */
  intro?: boolean;
  mode?: GameMode;
  /** Mastery outfits worn by [P1, P2]. */
  palettes?: [PaletteId, PaletteId];
  survival?: SurvivalUiState;
  /** Scripted take: starting positions and player 1's buttons by frame. Player 2 stands still. */
  x?: [number, number];
  script?: Array<[number, keyof InputState]>;
}

class Match {
  state: GameState;
  private ai: [AiState, AiState];
  tracker?: TrainingTracker;
  constructor(
    private cfg: MatchCfg,
    seed: number,
  ) {
    this.state = createGameState(cfg.p1, cfg.p2, { skipIntro: !cfg.intro, mode: cfg.mode ?? 'vsCpu', stageId: cfg.stage });
    if (cfg.mode === 'training') this.tracker = createTrainingTracker(cfg.p1);
    const [d0, d1] = cfg.diff ?? ['hard', 'hard'];
    this.ai = [createAiState(d0, (seed * 2654435761) >>> 0), createAiState(d1, (seed * 40503 + 977) >>> 0)];
    for (const i of [0, 1] as const) {
      const f = this.state.fighters[i];
      if (cfg.hp) f.health = Math.min(f.maxHealth, cfg.hp[i]);
      if (cfg.meter) f.superMeter = cfg.meter[i];
      if (cfg.x) f.x = cfg.x[i];
    }
  }
  step(): void {
    const s = this.state;
    const inputs = [createEmptyInput(), createEmptyInput()] as [ReturnType<typeof createEmptyInput>, ReturnType<typeof createEmptyInput>];
    if (this.cfg.script) {
      for (const [at, button] of this.cfg.script) if (s.frame === at || s.frame === at + 1) inputs[0][button] = true;
    } else if (!this.cfg.idle && s.phase === 'fighting') {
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
    if (this.tracker) stepTrainingTracker(this.tracker, s, inputs[0]);
  }
}

interface Found {
  seed: number;
  frame: number;
}

function searchMoment(cfg: MatchCfg, want: Want, seedBase: number, minFrame = 40): Found | null {
  const MAX_FRAMES = Math.max(1500, minFrame + 900);
  for (let k = 0; k < 120; k++) {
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
        if (want.kind === 'superKo' && pendingSuper.owner === want.owner && f >= minFrame) {
          if (victim.health <= 0 && age < (want.within ?? 260)) return { seed, frame: f };
        }
        if (pendingSuper.owner === want.owner && pendingSuper.frame >= minFrame) {
          if (want.kind === 'superKo' && victim.health <= 0 && age < (want.within ?? 260)) {
            return { seed, frame: f };
          }
          if (want.kind === 'superHit' && age === 150) {
            if (pendingSuper.hp - victim.health >= want.minDamage) return { seed, frame: pendingSuper.frame };
          }
        }
        if (age > 260) pendingSuper = null;
      }
      if (want.kind === 'combo') {
        for (const i of [0, 1] as const) {
          if (want.owner !== undefined && want.owner !== i) continue;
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

function setFont(size: number, _weight = 400, family = FONT): void {
  // Anton and Press Start 2P ship a single 400 weight: never let the browser fake-bold them.
  const px = family === MONO ? Math.round(size * 0.62) : size;
  fx.font = `400 ${px}px ${family}`;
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
  /** Hide the in-game round banner (K.O. / WINS) so the trailer's own slam owns the moment. */
  hideBanner?: boolean;
  /** Play the K.O. at the game's own slow-motion pace. */
  koCinema?: boolean;
}

interface CardShot extends ShotBase {
  kind: 'card';
  draw: (tl: number, dur: number) => void;
}

interface SplitPanel {
  match: MatchCfg;
  seed: number;
  want?: Want;
  /** Seconds into the shot the searched moment should land on. */
  eventIn?: number;
  /** Seconds into the shot this panel slams in. */
  appearIn?: number;
  zoom?: number;
  /** Overrides the panel's bottom label (default: matchup, or the super's name). */
  label?: string;
  sublabel?: string;
}

interface SplitShot extends ShotBase {
  kind: 'split';
  layout: 'diag2' | 'tri3';
  panels: SplitPanel[];
  overlay?: (tl: number, dur: number) => void;
}

/** The same scripted scene in the old build (captured frames) and the current one (live), side by side. */
interface CompareShot extends ShotBase {
  kind: 'compare';
  scene: number;
  zoom?: number;
  overlay?: (tl: number, dur: number) => void;
}

/** One of the game's real DOM screens, with its CSS animations driven by the trailer clock. */
interface DomShot extends ShotBase {
  kind: 'dom';
  mount: (host: HTMLElement) => (tl: number) => void;
  scale?: number;
  overlay?: (tl: number, dur: number) => void;
}

type Shot = GameShot | CardShot | SplitShot | CompareShot | DomShot;

interface LiveGame {
  match: Match;
  acc: number;
  camX: number;
  camY: number;
  zoomNow: number;
  superOwnerSeen: PlayerIndex | null;
  /** Impact punch-in (decays every frame) and the hitstop seen last tick. */
  punch: number;
  prevHitstop: number;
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

function drawFighterBig(id: FighterId, facing: 1 | -1, frame: number, anim: 'idle' | 'attack', cx: number, footY: number, scale: number, alpha = 1, palette: PaletteId = 'default'): void {
  renderer.renderFighterPreview(previewCanvas, id, facing, frame, anim, palette);
  const dw = previewCanvas.width * scale;
  const dh = previewCanvas.height * scale;
  fx.save();
  fx.globalAlpha = alpha;
  fx.imageSmoothingEnabled = false;
  fx.drawImage(previewCanvas, Math.round(cx - dw / 2), Math.round(footY - dh * 0.87), Math.round(dw), Math.round(dh));
  fx.restore();
}

interface CardOpts {
  tag?: string;
  counter?: string;
  extra?: string;
}

function rosterCard(id: FighterId, index: number, total: number, boss: boolean, opts: CardOpts = {}) {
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
      const tag = opts.tag ?? (boss ? '★ FINAL BOSS ★' : def.archetype);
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
      if (opts.extra) {
        fx.fillStyle = accent;
        fx.fillText(opts.extra, tx, nameY + 288);
      }
      fx.restore();
    }
    // Index counter
    fx.save();
    setFont(26, 700, MONO);
    spaced(8);
    fx.fillStyle = 'rgba(255,255,255,0.55)';
    fx.textAlign = left ? 'right' : 'left';
    fx.fillText(opts.counter ?? `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, left ? W - 70 : 70, 90);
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

function logoCard(tl: number, dur: number, features = '7 FIGHTERS  ·  PERFECT PARRY  ·  EX OVERDRIVE  ·  FINAL BOSS KUROGANE'): void {
  // Background is the live game (idle Neo Tokyo standoff) darkened.
  fx.fillStyle = 'rgba(3,5,12,0.58)';
  fx.fillRect(0, 0, W, H);
  vignette(0.85);
  const slam = clamp01(tl / 0.16);
  const sc = lerp(2.2, 1, easeOutExpo(slam)) - Math.min(0.03, tl * 0.004);
  const cy = 372;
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
  fx.fillText(features, W / 2, cy + 318);
  fx.restore();

  // The site address is the call to action: big, early and on screen until the fade.
  const ctaIn = easeOutExpo(clamp01((tl - 0.9) / 0.3));
  if (ctaIn > 0) {
    const by = cy + 372 + (1 - ctaIn) * 40;
    const bh = 168;
    const pulse = 0.5 + 0.5 * Math.sin((tl - 0.9) * 5);
    fx.save();
    fx.globalAlpha = ctaIn;
    fx.translate(W / 2, by);
    fx.transform(1, 0, -0.3, 1, 0, 0);
    const g = fx.createLinearGradient(-600, 0, 600, 0);
    g.addColorStop(0, '#ff264d');
    g.addColorStop(1, '#ffb52e');
    fx.fillStyle = g;
    fx.shadowColor = 'rgba(255,90,40,0.8)';
    fx.shadowBlur = 30 + pulse * 26;
    fx.fillRect(-600, 0, 1200, bh);
    fx.restore();
    headline(SITE_URL, W / 2, by + bh / 2 + 14, 138, {
      fill: '#ffffff',
      alpha: ctaIn,
      spacing: 6,
      scale: lerp(1.25, 1, ctaIn),
      stroke: 'rgba(80,10,0,0.45)',
    });
    fx.save();
    fx.globalAlpha = ctaIn;
    setFont(36, 700, MONO);
    spaced(6);
    fx.textAlign = 'center';
    fx.fillStyle = '#5ff2ff';
    fx.shadowColor = '#00e5ff';
    fx.shadowBlur = 14;
    fx.fillText('PLAY FREE IN YOUR BROWSER', W / 2, by + bh + 62);
    setFont(24, 700, MONO);
    spaced(6);
    fx.shadowBlur = 0;
    fx.fillStyle = 'rgba(255,255,255,0.65)';
    fx.fillText('KEYBOARD  ·  XBOX CONTROLLER  ·  TOUCH', W / 2, by + bh + 108);
    fx.restore();
  }
  // ARCADE EDITION tag top-left
  fx.save();
  fx.globalAlpha = clamp01((tl - 0.6) / 0.3) * 0.9;
  fx.translate(70, 64);
  fx.transform(1, 0, -0.25, 1, 0, 0);
  fx.strokeStyle = '#00e5ff';
  fx.lineWidth = 2;
  setFont(22, 800, MONO);
  spaced(6);
  fx.strokeRect(0, 0, fx.measureText('ARCADE EDITION // V3.0').width + 36, 46);
  fx.fillStyle = '#5ff2ff';
  fx.textBaseline = 'middle';
  fx.fillText('ARCADE EDITION // V3.0', 20, 24);
  fx.restore();

  flash('#ffffff', 1 - clamp01(tl / 0.18));
  const fadeOut = clamp01((tl - (dur - 1.4)) / 1.4);
  flash('#000000', fadeOut);
}

/** Full-screen one-word slam on a single beat. */
function wordCard(text: string, color: string, sub: string) {
  return (tl: number, dur: number): void => {
    const k = clamp01(tl / dur);
    fx.fillStyle = '#05060c';
    fx.fillRect(0, 0, W, H);
    // diagonal accent bands sweeping across
    fx.save();
    fx.translate(W / 2, H / 2);
    fx.transform(1, 0, -0.45, 1, 0, 0);
    const sweep = lerp(-260, 260, easeOutExpo(k));
    fx.fillStyle = hexA(color, 0.9);
    fx.fillRect(-W + sweep, -H / 2 + 300, W * 2, 300);
    fx.fillStyle = '#ffffff';
    fx.fillRect(-W - sweep * 1.4, -H / 2 + 286, W * 2, 6);
    fx.fillRect(-W - sweep * 1.4, -H / 2 + 610, W * 2, 3);
    fx.restore();
    speedLines(text.length * 13, tl, color, 0.7, 1, 34);
    const shake = (1 - clamp01(tl / 0.2)) * 22;
    const sx = (hash(Math.floor(tl * 60) * 3) - 0.5) * shake;
    const sy = (hash(Math.floor(tl * 60) * 7 + 1) - 0.5) * shake;
    const sc = lerp(1.9, 1, easeOutExpo(clamp01(tl / 0.09))) + tl * 0.18;
    headline(text, W / 2 + sx + 10, H / 2 + sy + 14, 300, { fill: '#000000', scale: sc, spacing: 6 });
    headline(text, W / 2 + sx, H / 2 + sy, 300, {
      fill: '#ffffff',
      scale: sc,
      split: lerp(34, 8, clamp01(tl / 0.2)),
      spacing: 6,
    });
    fx.save();
    setFont(30, 400, MONO);
    spaced(6);
    fx.textAlign = 'center';
    fx.fillStyle = '#ffffff';
    fx.globalAlpha = clamp01((tl - 0.06) / 0.08);
    fx.fillText(sub, W / 2, H / 2 + 230);
    fx.restore();
    scanlines(0.12);
    flash('#ffffff', 0.9 - clamp01(tl / 0.07));
  };
}

/** Small fighter name stamp for the combo barrage. */
function nameStamp(a: FighterId, b: FighterId, tl: number): void {
  const da = getFighterDef(a);
  const db = getFighterDef(b);
  const inT = easeOutExpo(clamp01(tl / 0.15));
  const x = lerp(-500, 64, inT);
  fx.save();
  fx.translate(x, H - 150);
  fx.transform(1, 0, -0.3, 1, 0, 0);
  fx.fillStyle = 'rgba(3,5,12,0.82)';
  fx.fillRect(0, 0, 560, 74);
  fx.fillStyle = da.accentColor;
  fx.fillRect(0, 0, 10, 74);
  fx.restore();
  headline(da.name, x + 44, H - 112, 56, { align: 'left', fill: da.accentColor, skew: -0.12 });
  fx.save();
  setFont(56);
  const wa = fx.measureText(da.name).width;
  fx.restore();
  headline('VS', x + 64 + wa, H - 112, 34, { align: 'left', fill: 'rgba(255,255,255,0.7)', skew: -0.12 });
  headline(db.name, x + 120 + wa, H - 112, 56, { align: 'left', fill: db.accentColor, skew: -0.12 });
}

// ---- The edit --------------------------------------------------------------

function superShot(start: number, end: number, p1: FighterId, p2: FighterId, stage: StageId, seed: number, lead = 0.05): GameShot {
  return {
    kind: 'game',
    start,
    end,
    match: { p1, p2, stage, meter: [MAX_SUPER_METER, 0], forceSuper: 0, diff: ['hard', 'easy'] },
    seed,
    want: { kind: 'superHit', owner: 0, minDamage: 120 },
    eventAt: start + lead,
    hud: false,
    sfx: true,
    announcer: [],
    cam: { zoom: (tl) => 1.16 + tl * 0.08, focus: 'mid' },
    cutFlash: true,
    overlay: (tl, dur) => {
      superPlate(p1, tl, dur);
      vignette(0.5);
      scanlines(0.06);
    },
  };
}

function comboShot(n0: number, n1: number, p1: FighterId, p2: FighterId, stage: StageId, seed: number, hud: boolean, min = 3): GameShot {
  return {
    kind: 'game',
    start: bt(n0),
    end: bt(n1),
    match: { p1, p2, stage, meter: [70, 70] },
    seed,
    want: { kind: 'combo', min },
    eventAt: bt(n0) + 0.1,
    hud,
    sfx: true,
    announcer: ['counter'],
    cutFlash: true,
    cam: { zoom: (tl) => (hud ? 1.0 : 1.2 + tl * 0.06), focus: 'mid' },
    overlay: (tl) => {
      if (!hud) nameStamp(p1, p2, tl);
      vignette(0.4);
      scanlines(0.06);
    },
  };
}

function buildShots(): Shot[] {
  const shots: Shot[] = [];
  const word = (n: number, text: string, color: string, sub: string) =>
    shots.push({ kind: 'card', start: bt(n), end: bt(n + 1), draw: wordCard(text, color, sub) });

  // ---- Cold open: land straight on a boss super impact ----
  const cold = superShot(0, bt(-2), 'kurogane', 'yumi', 'crimson_citadel', 7, -0.75);
  cold.speed = (tl) => (tl < 0.5 ? 0.55 : 0.3);
  cold.overlay = (tl) => {
    vignette(0.6);
    scanlines(0.08);
    flash('#ffffff', 0.6 - clamp01(tl / 0.12) * 0.6);
  };
  shots.push(cold);
  shots.push({ kind: 'card', start: bt(-2), end: bt(0), draw: (tl) => fightCard(tl) });

  // ---- The drop: combo barrage, one cut every 2 beats ----
  shots.push(comboShot(0, 2, 'kael', 'yumi', 'neon_rooftop', 11, true, 4));
  shots.push(comboShot(2, 4, 'yumi', 'gaius', 'shibuya_skyrail', 21, false, 4));
  shots.push(comboShot(4, 6, 'gaius', 'raja', 'ironclad_foundry', 202, false));
  word(6, '7 FIGHTERS', '#00e5ff', 'EVERY ONE A WRECKING BALL');
  shots.push(comboShot(7, 9, 'nyx', 'kage', 'astral_observatory', 101, false));
  shots.push({
    kind: 'game',
    start: bt(9),
    end: bt(11),
    match: { p1: 'raja', p2: 'nyx', stage: 'bangkok_neon_ring', meter: [100, 30], diff: ['hard', 'normal'] },
    seed: 41,
    want: { kind: 'callout', text: 'EX!' },
    eventAt: bt(9) + 0.15,
    hud: true,
    sfx: true,
    cutFlash: true,
    overlay: () => {
      vignette(0.4);
      scanlines(0.06);
    },
  });
  word(11, 'PARRY', '#5cf2b8', 'READ IT. STOP IT.');
  shots.push({
    kind: 'game',
    start: bt(12),
    end: bt(14),
    match: { p1: 'kage', p2: 'nyx', stage: 'midnight_bamboo_shrine', meter: [40, 40] },
    seed: 31,
    want: { kind: 'callout', text: 'PARRY!' },
    eventAt: bt(12) + 0.25,
    speed: (tl) => (tl > 0.2 && tl < 0.75 ? 0.35 : 1),
    hud: false,
    sfx: true,
    cutFlash: true,
    cam: { zoom: (tl) => 1.3 + tl * 0.1, focus: 'mid' },
    overlay: (tl) => {
      nameStamp('kage', 'nyx', tl);
      vignette(0.5);
      scanlines(0.06);
    },
  });
  word(14, 'PUNISH', '#ffb52e', 'MAKE THEM PAY');
  shots.push(comboShot(15, 17, 'kael', 'kage', 'neon_rooftop', 61, true, 5));
  word(17, 'UNLEASH', '#ff2a4d', 'ONE SUPER PER FIGHTER. ALL OF THEM BRUTAL.');

  // ---- Super barrage ----
  shots.push(superShot(bt(18), bt(21), 'gaius', 'kage', 'ironclad_foundry', 51));
  shots.push(superShot(bt(21), bt(23), 'nyx', 'raja', 'astral_observatory', 61));
  shots.push(superShot(bt(23), bt(25), 'kage', 'yumi', 'midnight_bamboo_shrine', 71));
  shots.push(superShot(bt(25), bt(27), 'yumi', 'kael', 'shibuya_skyrail', 81));
  shots.push(superShot(bt(27), bt(29), 'raja', 'gaius', 'bangkok_neon_ring', 91));
  shots.push(superShot(bt(29), bt(32), 'kael', 'nyx', 'neon_rooftop', 111));

  // ---- Final boss ----
  shots.push({ kind: 'card', start: bt(32), end: bt(34), draw: rosterCard('kurogane', 6, 7, true) });
  shots.push({
    kind: 'game',
    start: bt(34),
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
    eventAt: T_KO,
    hideBanner: true,
    speed: (tl, dur) => {
      const ko = T_KO - bt(34);
      if (tl < ko - 0.05) return 1;
      return tl < dur - 0.5 ? 0.3 : 0.15;
    },
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['ko'],
    cutFlash: true,
    cam: {
      zoom: (tl) => {
        const ko = T_KO - bt(34);
        return tl < ko ? 1.0 : 1.0 + easeOutExpo(clamp01((tl - ko) / 0.5)) * 0.4;
      },
      focus: 0,
    },
    overlay: (tl) => {
      vignette(0.4);
      scanlines(0.06);
      const ko = T_KO - bt(34);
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
        headline('K.O.', W / 2, H / 2, 380, {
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
  // ---- Logo end card over the Neo Tokyo standoff ----
  shots.push({
    kind: 'game',
    start: T_LOGO,
    end: T_END,
    match: { p1: 'kael', p2: 'yumi', stage: 'neon_rooftop', idle: true },
    seed: 2,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => {
      logoCard(tl, dur);
      scanlines(0.05);
    },
  });
  return shots;
}

// ---- Gameplay cut ------------------------------------------------------------

/** Small lower-left chapter tag: keeps the screen for the gameplay. */
function chapterTag(num: number, text: string, color: string, tl: number, dur: number, y = H - 268): void {
  const inT = easeOutExpo(clamp01(tl / 0.25));
  const outT = clamp01((tl - (dur - 0.2)) / 0.2);
  const x = lerp(-700, 58, inT) - outT * 800;
  fx.save();
  fx.translate(x, y);
  fx.transform(1, 0, -0.3, 1, 0, 0);
  fx.fillStyle = 'rgba(3,5,12,0.78)';
  fx.fillRect(0, 0, 620, 92);
  fx.fillStyle = color;
  fx.fillRect(0, 0, 12, 92);
  fx.fillRect(0, 88, 620 * inT, 4);
  fx.restore();
  fx.save();
  setFont(22, 400, MONO);
  spaced(4);
  fx.fillStyle = color;
  fx.textBaseline = 'middle';
  fx.fillText(`${String(num).padStart(2, '0')} //`, x + 40, y + 47);
  fx.restore();
  headline(text, x + 150, y + 47, 60, { align: 'left', fill: '#ffffff', skew: -0.12, spacing: 2 });
}

function koSlam(k: number): void {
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
  headline('K.O.', W / 2, H / 2, 380, {
    fill: g,
    scale: lerp(2.0, 1, easeOutExpo(clamp01(k / 0.15))) + k * 0.05,
    split: lerp(30, 5, clamp01(k / 0.3)),
    stroke: '#2a0008',
    glow: 'rgba(255,0,40,0.9)',
    spacing: 20,
  });
  letterbox(easeOutExpo(clamp01(k / 0.4)));
}

function gGame(n0: number, n1: number, extra: Omit<GameShot, 'kind' | 'start' | 'end'>): GameShot {
  return { kind: 'game', start: gb(n0), end: gb(n1), ...extra };
}

function buildGameplayShots(): Shot[] {
  const shots: Shot[] = [];
  const grit = () => {
    vignette(0.4);
    scanlines(0.05);
  };

  // ---- Cold open: the real ROUND 1 -> FIGHT! intro on Shibuya, rolling into the first exchange ----
  shots.push({
    kind: 'game',
    start: 0,
    end: gb(0),
    match: { p1: 'kael', p2: 'yumi', stage: 'shibuya_skyrail', intro: true, meter: [40, 40] },
    seed: 5,
    warmup: 0,
    speed: (tl) => (tl < 2.2 ? 0.8 : 1),
    hud: true,
    sfx: true,
    announcer: ['fight', 'counter'],
    cam: { zoom: (tl) => 1.12 - Math.min(0.12, tl * 0.035), focus: 'mid' },
    overlay: (tl) => {
      grit();
      flash('#000000', 1 - clamp01(tl / 0.35));
    },
  });

  // ---- 01 Combos: long take on the drop ----
  shots.push(
    gGame(0, 8, {
      match: { p1: 'gaius', p2: 'kage', stage: 'ironclad_foundry', meter: [60, 60] },
      seed: 1201,
      want: { kind: 'combo', min: 4 },
      eventAt: gb(0) + 0.15,
      hud: true,
      sfx: true,
      announcer: ['counter'],
      cutFlash: true,
      cam: { zoom: (tl) => 1.12 + tl * 0.01, focus: 'mid' },
      overlay: (tl, dur) => {
        grit();
        chapterTag(1, 'GATLING COMBOS', '#00e5ff', tl - 0.4, dur - 0.4);
      },
    }),
  );

  // ---- 02 Split screen: two fights at once ----
  shots.push({
    kind: 'split',
    start: gb(8),
    end: gb(16),
    layout: 'diag2',
    panels: [
      { match: { p1: 'yumi', p2: 'nyx', stage: 'astral_observatory', meter: [50, 50] }, seed: 1301, want: { kind: 'combo', min: 3 }, eventIn: 0.35, appearIn: 0, zoom: 1.15 },
      { match: { p1: 'raja', p2: 'kael', stage: 'bangkok_neon_ring', meter: [50, 50] }, seed: 1311, want: { kind: 'combo', min: 3 }, eventIn: 1.6, appearIn: 2 * G_BEAT, zoom: 1.15 },
    ],
    overlay: (tl, dur) => chapterTag(2, '7 FIGHTERS · 7 STAGES', '#c06bff', tl - 0.5, dur - 0.5, 60),
  });

  // ---- 03 Perfect Parry ----
  shots.push(
    gGame(16, 20, {
      match: { p1: 'kage', p2: 'nyx', stage: 'midnight_bamboo_shrine', meter: [40, 40] },
      seed: 31,
      want: { kind: 'callout', text: 'PARRY!' },
      eventAt: gb(16) + 0.6,
      speed: (tl) => (tl > 0.55 && tl < 1.25 ? 0.35 : 1),
      hud: true,
      sfx: true,
      cutFlash: true,
      cam: { zoom: (tl) => (tl > 0.55 ? 1.0 + easeOutExpo(clamp01((tl - 0.55) / 0.3)) * 0.22 : 1.0), focus: 'mid' },
      overlay: (tl, dur) => {
        grit();
        chapterTag(3, 'PERFECT PARRY', '#5cf2b8', tl - 0.2, dur - 0.2);
      },
    }),
  );

  // ---- 04 EX Overdrive ----
  shots.push(
    gGame(20, 24, {
      match: { p1: 'raja', p2: 'gaius', stage: 'bangkok_neon_ring', meter: [100, 30], diff: ['hard', 'normal'] },
      seed: 1401,
      want: { kind: 'callout', text: 'EX!' },
      eventAt: gb(20) + 0.5,
      hud: true,
      sfx: true,
      cutFlash: true,
      cam: { zoom: (tl) => 1.18 + tl * 0.02, focus: 'mid' },
      overlay: (tl, dur) => {
        grit();
        chapterTag(4, 'EX OVERDRIVE', '#ffb52e', tl - 0.15, dur - 0.15);
      },
    }),
  );

  // ---- 05 Combo into super: one unbroken take ----
  shots.push(
    gGame(24, 32, {
      match: { p1: 'yumi', p2: 'gaius', stage: 'shibuya_skyrail', meter: [MAX_SUPER_METER, 20], forceSuper: 0, diff: ['hard', 'easy'] },
      seed: 1501,
      want: { kind: 'superHit', owner: 0, minDamage: 150 },
      eventAt: gb(24) + 2.0,
      hud: true,
      sfx: true,
      announcer: ['super', 'counter'],
      cutFlash: true,
      cam: { zoom: (tl) => (tl < 2.0 ? 1.12 : 1.12 + easeOutExpo(clamp01((tl - 2.0) / 0.4)) * 0.1), focus: 'mid' },
      overlay: (tl, dur) => {
        grit();
        chapterTag(5, 'COMBO INTO SUPER', '#ff3b5c', tl - 0.2, Math.min(dur - 0.2, 1.7));
        if (tl > 2.05) superPlate('yumi', tl - 2.05, dur - 2.05);
      },
    }),
  );

  // ---- 06 Supers: three panels slam in on the beat ----
  shots.push({
    kind: 'split',
    start: gb(32),
    end: gb(40),
    layout: 'tri3',
    panels: [
      { match: { p1: 'nyx', p2: 'raja', stage: 'astral_observatory', meter: [MAX_SUPER_METER, 0], forceSuper: 0, diff: ['hard', 'easy'] }, seed: 1601, want: { kind: 'superHit', owner: 0, minDamage: 120 }, eventIn: 0.05, appearIn: 0, zoom: 1.0 },
      { match: { p1: 'kage', p2: 'yumi', stage: 'midnight_bamboo_shrine', meter: [MAX_SUPER_METER, 0], forceSuper: 0, diff: ['hard', 'easy'] }, seed: 1611, want: { kind: 'superHit', owner: 0, minDamage: 120 }, eventIn: 2 * G_BEAT + 0.05, appearIn: 2 * G_BEAT, zoom: 1.0 },
      { match: { p1: 'kael', p2: 'nyx', stage: 'neon_rooftop', meter: [MAX_SUPER_METER, 0], forceSuper: 0, diff: ['hard', 'easy'] }, seed: 1621, want: { kind: 'superHit', owner: 0, minDamage: 120 }, eventIn: 4 * G_BEAT + 0.05, appearIn: 4 * G_BEAT, zoom: 1.0 },
    ],
    overlay: (tl, dur) => chapterTag(6, 'CINEMATIC SUPERS', '#ff2a4d', tl - 0.1, dur - 0.1, 60),
  });

  // ---- Final Boss: warning card on the music splice, then one long take to the K.O. ----
  shots.push({ kind: 'card', start: gb(40), end: gb(44), draw: rosterCard('kurogane', 6, 7, true) });
  shots.push({
    kind: 'game',
    start: gb(44),
    end: G_T_LOGO,
    match: {
      p1: 'kael',
      p2: 'kurogane',
      stage: 'crimson_citadel',
      hp: [420, 900],
      meter: [40, 55],
      forceSuper: 1,
      diff: ['hard', 'hard'],
    },
    seed: 1701,
    want: { kind: 'superKo', owner: 1 },
    eventAt: G_T_KO,
    hideBanner: true,
    speed: (tl, dur) => {
      const ko = G_T_KO - gb(44);
      if (tl < ko - 0.05) return 1;
      return tl < dur - 0.4 ? 0.3 : 0.15;
    },
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['super', 'ko', 'counter'],
    cutFlash: true,
    cam: {
      zoom: (tl) => {
        const ko = G_T_KO - gb(44);
        return tl < ko ? 1.1 : 1.1 + easeOutExpo(clamp01((tl - ko) / 0.5)) * 0.3;
      },
      focus: 'mid',
    },
    overlay: (tl) => {
      grit();
      if (tl < 2.2) chapterTag(7, 'FINAL BOSS · KUROGANE', '#ff2a3d', tl - 0.3, 1.9);
      const ko = G_T_KO - gb(44);
      if (tl >= ko) koSlam(tl - ko);
    },
  });

  // ---- Logo over the Shibuya standoff ----
  shots.push({
    kind: 'game',
    start: G_T_LOGO,
    end: G_T_END,
    match: { p1: 'yumi', p2: 'gaius', stage: 'shibuya_skyrail', idle: true },
    seed: 3,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => {
      logoCard(tl, dur);
      scanlines(0.05);
    },
  });
  return shots;
}

// ---- New-challengers cut -----------------------------------------------------

const silCanvas = document.createElement('canvas');
silCanvas.width = 360;
silCanvas.height = 360;
const silCtx = silCanvas.getContext('2d')!;

/** A fighter as a black silhouette with an accent rim glow; reveal 0..1 fades the real colors in. */
function drawSilhouette(id: FighterId, facing: 1 | -1, frame: number, cx: number, footY: number, scale: number, reveal = 0, alpha = 1): void {
  const def = getFighterDef(id);
  renderer.renderFighterPreview(previewCanvas, id, facing, frame, 'idle');
  silCtx.clearRect(0, 0, 360, 360);
  silCtx.globalCompositeOperation = 'source-over';
  silCtx.drawImage(previewCanvas, 0, 0);
  silCtx.globalCompositeOperation = 'source-in';
  silCtx.fillStyle = '#020309';
  silCtx.fillRect(0, 0, 360, 360);
  silCtx.globalCompositeOperation = 'source-over';
  const dw = 360 * scale;
  const dh = 360 * scale;
  const dx = Math.round(cx - dw / 2);
  const dy = Math.round(footY - dh * 0.87);
  fx.save();
  fx.globalAlpha = alpha;
  fx.imageSmoothingEnabled = false;
  fx.shadowColor = def.accentColor;
  fx.shadowBlur = 46;
  fx.drawImage(silCanvas, dx, dy, dw, dh);
  fx.shadowBlur = 16;
  fx.drawImage(silCanvas, dx, dy, dw, dh);
  fx.shadowBlur = 0;
  if (reveal > 0) {
    fx.globalAlpha = alpha * clamp01(reveal);
    fx.drawImage(previewCanvas, dx, dy, dw, dh);
  }
  fx.restore();
}

function terminalCard(tl: number): void {
  fx.fillStyle = '#000';
  fx.fillRect(0, 0, W, H);
  // glitch slices of the three new arenas
  NEW_FIGHTERS.forEach((id, k) => {
    const img = stageImages.get(getFighterDef(id).homeStageId);
    if (!img) return;
    const on = hash(Math.floor(tl * 12) * 7 + k) > 0.55;
    if (!on) return;
    const y = hash(Math.floor(tl * 12) + k * 3) * H * 0.8;
    const h = 60 + hash(Math.floor(tl * 12) + k * 5) * 160;
    fx.save();
    fx.globalAlpha = 0.42;
    fx.beginPath();
    fx.rect(0, y, W, h);
    fx.clip();
    drawCover(img, 1.1, (hash(k + Math.floor(tl * 12)) - 0.5) * 120, 1);
    fx.restore();
  });
  const lines: Array<[number, string, string]> = [
    [0.25, '> INCOMING SIGNAL ...', '#5ff2ff'],
    [1.2, '> ROSTER EXPANSION DETECTED', '#5ff2ff'],
    [2.15, '> WARNING: 3 NEW CHALLENGERS', '#ff3355'],
  ];
  fx.save();
  setFont(66, 400, MONO);
  spaced(2);
  fx.textAlign = 'left';
  fx.textBaseline = 'middle';
  const x0 = W / 2 - 660;
  lines.forEach(([at, text, color], k) => {
    if (tl < at) return;
    const n = Math.floor(clamp01((tl - at) / 0.55) * text.length);
    const blink = k === 2 && tl > at + 0.6 && Math.floor(tl * 6) % 2 === 0;
    if (blink) return;
    fx.fillStyle = color;
    fx.shadowColor = color;
    fx.shadowBlur = 24;
    fx.fillText(text.slice(0, n), x0, H / 2 - 120 + k * 120);
  });
  fx.restore();
  scanlines(0.28);
  vignette(0.7);
}

function silhouetteLineup(tl: number): void {
  fx.fillStyle = '#04050b';
  fx.fillRect(0, 0, W, H);
  const xs = [W * 0.2, W * 0.5, W * 0.8];
  NEW_FIGHTERS.forEach((id, k) => {
    const at = k * 2 * C_BEAT;
    if (tl < at) return;
    const def = getFighterDef(id);
    const kk = tl - at;
    // accent column behind each silhouette
    fx.save();
    fx.translate(xs[k], 0);
    fx.transform(1, 0, -0.3, 1, 0, 0);
    const bw = lerp(0, 300, easeOutExpo(clamp01(kk / 0.18)));
    const g = fx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, hexA(def.accentColor, 0.05));
    g.addColorStop(0.6, hexA(def.accentColor, 0.32));
    g.addColorStop(1, hexA(def.secondaryColor, 0.12));
    fx.fillStyle = g;
    fx.fillRect(-bw / 2, 0, bw, H);
    fx.restore();
    const drop = (1 - easeOutExpo(clamp01(kk / 0.14))) * -120;
    drawSilhouette(id, k === 2 ? -1 : 1, Math.floor(tl * 60) + k * 11, xs[k], H - 150 + drop, 2.5);
    headline('???', xs[k], H - 92, 64, { fill: def.accentColor, glow: def.accentColor, alpha: clamp01(kk / 0.1) });
    flash('#ffffff', (0.55 - clamp01(kk / 0.1) * 0.55) * 0.6);
  });
  const slamAt = 6 * C_BEAT;
  if (tl >= slamAt) {
    const k = tl - slamAt;
    fx.save();
    fx.globalAlpha = 0.55;
    fx.fillStyle = '#000';
    fx.fillRect(0, H / 2 - 190, W, 300);
    fx.restore();
    const g = fx.createLinearGradient(0, H / 2 - 150, 0, H / 2 + 100);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.5, '#ffd36b');
    g.addColorStop(1, '#ff3b30');
    headline('NEW CHALLENGERS', W / 2, H / 2 - 40, 210, {
      fill: g,
      scale: lerp(1.8, 1, easeOutExpo(clamp01(k / 0.12))) + k * 0.06,
      split: lerp(30, 6, clamp01(k / 0.25)),
      stroke: '#2a0610',
      glow: 'rgba(255,80,40,0.85)',
      spacing: 6,
    });
    flash('#ffffff', 0.9 - clamp01(k / 0.08) * 0.9);
  }
  scanlines(0.12);
  vignette(0.6);
}

function newChallengerCard(id: FighterId, k: number) {
  const def = getFighterDef(id);
  const stage = getStageDef(def.homeStageId);
  const card = rosterCard(id, k, 3, false, {
    tag: `NEW CHALLENGER · ${def.archetype}`,
    counter: `NEW  ${String(k + 1).padStart(2, '0')} / 03`,
    extra: `HOME STAGE  //  ${stage.name}`,
  });
  return (tl: number, dur: number): void => {
    if (tl >= C_BEAT) {
      card(tl - C_BEAT, dur - C_BEAT);
      return;
    }
    // One beat of silhouette before the reveal hit
    fx.fillStyle = '#04050b';
    fx.fillRect(0, 0, W, H);
    const left = k % 2 === 0;
    speedLines(k + 40, tl, def.accentColor, 0.35, left ? 1 : -1, 22);
    drawSilhouette(id, left ? 1 : -1, Math.floor(tl * 60) + 20, left ? 560 : W - 560, H - 40, 3.25, clamp01((tl - C_BEAT * 0.75) / (C_BEAT * 0.25)));
    fx.save();
    setFont(30, 400, MONO);
    spaced(8);
    fx.textAlign = left ? 'left' : 'right';
    fx.fillStyle = def.accentColor;
    const msg = `NEW CHALLENGER ${String(k + 1).padStart(2, '0')}`;
    fx.fillText(msg.slice(0, Math.floor(clamp01(tl / 0.3) * msg.length)), left ? 1010 : W - 1010, H / 2);
    fx.restore();
    scanlines(0.1);
    vignette(0.6);
  };
}

function buildChallengerShots(): Shot[] {
  const shots: Shot[] = [];
  const grit = () => {
    vignette(0.4);
    scanlines(0.05);
  };
  shots.push({ kind: 'card', start: 0, end: cb(-8), draw: (tl) => terminalCard(tl) });
  shots.push({ kind: 'card', start: cb(-8), end: cb(0), draw: (tl) => silhouetteLineup(tl) });

  const rivals: Record<string, FighterId> = { volt: 'kael', hana: 'yumi', rexx: 'raja' };
  NEW_FIGHTERS.forEach((id, k) => {
    const base = 12 * k;
    const def = getFighterDef(id);
    const stage = def.homeStageId;
    shots.push({ kind: 'card', start: cb(base), end: cb(base + 4), draw: newChallengerCard(id, k) });
    shots.push({
      kind: 'game',
      start: cb(base + 4),
      end: cb(base + 8),
      match: { p1: id, p2: rivals[id], stage, meter: [70, 30], diff: ['hard', 'easy'] },
      seed: 2101 + k * 100,
      want: { kind: 'combo', min: 3, owner: 0 },
      eventAt: cb(base + 4) + 0.2,
      hud: true,
      sfx: true,
      announcer: ['counter'],
      cutFlash: true,
      cam: { zoom: (tl) => 1.14 + tl * 0.02, focus: 0 },
      overlay: (tl, dur) => {
        grit();
        const sp = `${def.moves.special1?.name ?? ''} · ${def.moves.special2?.name ?? ''}`.toUpperCase();
        chapterTag(k + 1, sp, def.accentColor, tl - 0.1, dur - 0.1);
      },
    });
    const sup = superShot(cb(base + 8), cb(base + 12), id, rivals[id], stage, 2151 + k * 100);
    sup.announcer = ['super'];
    shots.push(sup);
  });

  // Three new arenas, live, slamming in on the beat
  const stageName = (id: FighterId) => getStageDef(getFighterDef(id).homeStageId).name;
  shots.push({
    kind: 'split',
    start: cb(36),
    end: cb(44),
    layout: 'tri3',
    panels: [
      { match: { p1: 'volt', p2: 'hana', stage: 'voltaic_turbine', meter: [60, 60] }, seed: 2401, want: { kind: 'combo', min: 3 }, eventIn: 0.15, appearIn: 0, zoom: 1.05, label: stageName('volt'), sublabel: 'VOLT VS HANA' },
      { match: { p1: 'hana', p2: 'rexx', stage: 'glacier_sanctum', meter: [60, 60] }, seed: 2411, want: { kind: 'combo', min: 3 }, eventIn: 2 * C_BEAT + 0.15, appearIn: 2 * C_BEAT, zoom: 1.05, label: stageName('hana'), sublabel: 'HANA VS REXX' },
      { match: { p1: 'rexx', p2: 'volt', stage: 'kyoto_night_market', meter: [60, 60] }, seed: 2421, want: { kind: 'combo', min: 3 }, eventIn: 4 * C_BEAT + 0.15, appearIn: 4 * C_BEAT, zoom: 1.05, label: stageName('rexx'), sublabel: 'REXX VS VOLT' },
    ],
    overlay: (tl, dur) => chapterTag(4, '3 NEW STAGES', '#ffd54f', tl - 0.1, dur - 0.1, 60),
  });

  // REXX takes on the Final Boss: one long take ending on his super K.O.
  shots.push({
    kind: 'game',
    start: cb(44),
    end: C_T_LOGO,
    match: {
      p1: 'rexx',
      p2: 'kurogane',
      stage: 'crimson_citadel',
      hp: [900, 520],
      meter: [60, 40],
      forceSuper: 0,
      diff: ['hard', 'normal'],
    },
    seed: 2501,
    want: { kind: 'superKo', owner: 0 },
    eventAt: C_T_KO,
    hideBanner: true,
    speed: (tl, dur) => {
      const ko = C_T_KO - cb(44);
      if (tl < ko - 0.05) return 1;
      return tl < dur - 0.4 ? 0.3 : 0.15;
    },
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['super', 'ko', 'counter'],
    cutFlash: true,
    cam: {
      zoom: (tl) => {
        const ko = C_T_KO - cb(44);
        return tl < ko ? 1.1 : 1.1 + easeOutExpo(clamp01((tl - ko) / 0.5)) * 0.3;
      },
      focus: 'mid',
    },
    overlay: (tl) => {
      grit();
      if (tl < 2.2) chapterTag(5, 'REXX VS THE FINAL BOSS', '#ff5722', tl - 0.2, 2.0);
      const ko = C_T_KO - cb(44);
      if (tl >= ko) koSlam(tl - ko);
    },
  });

  // Logo over the Kyoto Night Market standoff
  shots.push({
    kind: 'game',
    start: C_T_LOGO,
    end: C_T_END,
    match: { p1: 'rexx', p2: 'hana', stage: 'kyoto_night_market', idle: true },
    seed: 4,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => {
      logoCard(tl, dur, 'NEW  ·  VOLT  ·  HANA  ·  REXX  ·  NOW 10 FIGHTERS  ·  10 STAGES');
      scanlines(0.05);
    },
  });
  return shots;
}

// ---- Online cut ----------------------------------------------------------------

/** PLAYER 1 and PLAYER 2 slam in from each side, then VS, then FIGHT!. */
function versusCard(p1: FighterId, p2: FighterId) {
  return (tl: number): void => {
    fx.fillStyle = '#04050b';
    fx.fillRect(0, 0, W, H);
    const sides = [
      { id: p1, at: 0, dir: 1 as const, cx: 470, poly: [[0, 0], [W * 0.58, 0], [W * 0.42, H], [0, H]] as Pt[] },
      { id: p2, at: 2 * O_BEAT, dir: -1 as const, cx: W - 470, poly: [[W * 0.58, 0], [W, 0], [W, H], [W * 0.42, H]] as Pt[] },
    ];
    sides.forEach((sd, k) => {
      if (tl < sd.at) return;
      const def = getFighterDef(sd.id);
      const kk = tl - sd.at;
      const inT = easeOutExpo(clamp01(kk / 0.18));
      fx.save();
      tracePoly(sd.poly);
      fx.clip();
      const img = stageImages.get(def.homeStageId);
      if (img) drawCover(img, 1.1 + kk * 0.03, sd.dir * (-200 - kk * 30), 0.5);
      const g = fx.createLinearGradient(k === 0 ? 0 : W, 0, W / 2, 0);
      g.addColorStop(0, hexA(def.accentColor, 0.6));
      g.addColorStop(1, 'rgba(4,5,11,0.55)');
      fx.fillStyle = g;
      fx.fillRect(0, 0, W, H);
      speedLines(k + 60, kk, def.accentColor, 0.6, sd.dir, 26);
      drawFighterBig(sd.id, sd.dir, Math.floor(kk * 60) + k * 17, 'idle', sd.cx - sd.dir * (1 - inT) * 700, H - 60, 2.9);
      // Softer on the very first frame: it doubles as the video's thumbnail
      const hit = k === 0 ? 0.3 : 0.85;
      flash('#ffffff', hit - clamp01(kk / 0.1) * hit);
      fx.restore();
      const align: CanvasTextAlign = k === 0 ? 'left' : 'right';
      const tx = k === 0 ? 70 : W - 70;
      headline(def.name, tx, H - 130, 190, { align, fill: '#ffffff', glow: def.accentColor, stroke: 'rgba(0,0,0,0.6)', alpha: inT, split: lerp(24, 4, inT) });
      fx.save();
      setFont(40, 400, MONO);
      spaced(6);
      fx.textAlign = align;
      fx.fillStyle = def.accentColor;
      fx.globalAlpha = inT;
      fx.fillText(`PLAYER ${k + 1}`, tx, 110);
      fx.restore();
    });
    const vsAt = 4 * O_BEAT;
    if (tl >= vsAt) {
      const k = tl - vsAt;
      const fight = tl >= 6 * O_BEAT;
      const kk = fight ? tl - 6 * O_BEAT : k;
      const g = fx.createLinearGradient(0, H / 2 - 200, 0, H / 2 + 200);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#ffd36b');
      g.addColorStop(1, '#ff3b30');
      headline(fight ? 'FIGHT!' : 'VS', W / 2, H / 2 - 40, fight ? 420 : 340, {
        fill: g,
        scale: lerp(2, 1, easeOutExpo(clamp01(kk / 0.12))) + kk * 0.06,
        split: lerp(34, 6, clamp01(kk / 0.2)),
        stroke: '#2a0610',
        glow: 'rgba(255,80,40,0.9)',
      });
      flash('#ffffff', 0.8 - clamp01(kk / 0.08) * 0.8);
    }
    scanlines(0.1);
    vignette(0.5);
  };
}

/** The music cuts out: one word alone on black. */
function nowCard(tl: number): void {
  fx.fillStyle = '#000';
  fx.fillRect(0, 0, W, H);
  headline('NOW', W / 2, H / 2, 260, { fill: '#ffffff', scale: 1 + tl * 0.12, split: 6 + (hash(Math.floor(tl * 20)) > 0.7 ? 22 : 0), spacing: 30 });
  scanlines(0.25);
}

const ROOM_CODE = 'BREAK';
const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** How online works, one line per two beats, with a room code locking in. */
function onlineCard(tl: number): void {
  fx.fillStyle = '#04060e';
  fx.fillRect(0, 0, W, H);
  const img = stageImages.get('neon_rooftop');
  if (img) drawCover(img, 1.12 + tl * 0.03, tl * -30, 0.32);
  speedLines(77, tl, '#00e5ff', 0.4, 1, 26);
  const steps: Array<[string, string]> = [
    ['MAKE A ROOM', '#ffffff'],
    ['SHARE THE CODE', '#ffffff'],
    ['FIGHT A FRIEND', '#ffffff'],
    ['OR FIND A MATCH', '#ffc83d'],
  ];
  steps.forEach(([text, color], k) => {
    const kk = tl - k * 2 * O_BEAT;
    if (kk < 0) return;
    const inT = easeOutExpo(clamp01(kk / 0.16));
    const y = 215 + k * 215;
    fx.save();
    fx.translate(0, y - 78);
    fx.transform(1, 0, -0.3, 1, 0, 0);
    fx.fillStyle = hexA(k === 3 ? '#ff264d' : '#00e5ff', 0.22);
    fx.fillRect(0, 0, 1010 * inT, 156);
    fx.fillStyle = k === 3 ? '#ff264d' : '#00e5ff';
    fx.fillRect(80, 0, 14, 156);
    fx.restore();
    headline(text, 120 - (1 - inT) * 500, y, 138, { align: 'left', fill: color, alpha: inT, glow: k === 3 ? '#ff264d' : 'rgba(0,229,255,0.7)', split: lerp(20, 3, inT) });
  });
  // Room code: letters spin, then lock left to right while SHARE THE CODE lands
  const inBox = easeOutExpo(clamp01(tl / 0.25));
  const cw = 138;
  const x0 = 1130;
  fx.save();
  fx.globalAlpha = inBox;
  setFont(36, 400, MONO);
  spaced(6);
  fx.textAlign = 'center';
  fx.fillStyle = '#5ff2ff';
  fx.fillText('ROOM CODE', x0 + cw * 2.5, H / 2 - 150);
  fx.restore();
  for (let k = 0; k < 5; k++) {
    const lockAt = 2 * O_BEAT + k * 0.09;
    const locked = tl >= lockAt;
    const pop = locked ? 1 - clamp01((tl - lockAt) / 0.15) : 0;
    const ch = locked ? ROOM_CODE[k] : CODE_CHARS[Math.floor(hash(Math.floor(tl * 24) * 5 + k * 31) * CODE_CHARS.length)];
    fx.save();
    fx.globalAlpha = inBox;
    fx.fillStyle = locked ? 'rgba(0,229,255,0.2)' : 'rgba(8,14,30,0.9)';
    fx.strokeStyle = locked ? '#5ff2ff' : 'rgba(95,242,255,0.4)';
    fx.lineWidth = 5;
    fx.fillRect(x0 + k * cw + 6, H / 2 - 100, cw - 12, 190);
    fx.strokeRect(x0 + k * cw + 6, H / 2 - 100, cw - 12, 190);
    fx.restore();
    headline(ch, x0 + (k + 0.5) * cw, H / 2, 132, { fill: locked ? '#ffffff' : 'rgba(255,255,255,0.5)', alpha: inBox, skew: 0, scale: 1 + pop * 0.35, glow: locked ? '#00e5ff' : undefined });
  }
  if (tl >= 6 * O_BEAT) flash('#ff264d', 0.35 - clamp01((tl - 6 * O_BEAT) / 0.2) * 0.35);
  scanlines(0.1);
  vignette(0.5);
  flash('#ffffff', 0.8 - clamp01(tl / 0.09) * 0.8);
}

/** Center-top slab for split screens. */
function topSlab(text: string, color: string, tl: number): void {
  if (tl < 0) return;
  const inT = easeOutExpo(clamp01(tl / 0.18));
  fx.save();
  setFont(76);
  spaced(4);
  const bw = (fx.measureText(text).width + 140) * inT;
  fx.translate(W / 2, 48);
  fx.transform(1, 0, -0.3, 1, 0, 0);
  fx.fillStyle = 'rgba(3,5,12,0.9)';
  fx.fillRect(-bw / 2, 0, bw, 116);
  fx.fillStyle = color;
  fx.fillRect(-bw / 2, 108, bw, 8);
  fx.restore();
  headline(text, W / 2, 104, 76, { fill: '#ffffff', alpha: inT, spacing: 4, glow: color });
}

/** Two beats of a fighter landing hits, with their name across the bottom. */
function rollCallShot(k: number, id: FighterId, rival: FighterId): GameShot {
  const def = getFighterDef(id);
  const boss = id === 'kurogane';
  const color = boss ? '#ff2a3d' : def.accentColor;
  const start = ob(36 + k * 2);
  return {
    kind: 'game',
    start,
    end: ob(38 + k * 2),
    match: { p1: id, p2: rival, stage: def.homeStageId, meter: [80, 20], diff: ['hard', 'easy'] },
    seed: (id === 'gaius' ? 3331 : 3301) + k * 100,
    want: { kind: 'combo', min: 3, owner: 0 },
    eventAt: start + 0.12,
    hud: false,
    sfx: true,
    cutFlash: true,
    cam: { zoom: (tl) => 1.32 + tl * 0.1, focus: 'mid', anchorY: 0.44 },
    overlay: (tl) => {
      vignette(0.4);
      const g = fx.createLinearGradient(0, H - 380, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.85)');
      fx.fillStyle = g;
      fx.fillRect(0, H - 380, W, 380);
      const left = k % 2 === 0;
      const inT = easeOutExpo(clamp01(tl / 0.14));
      const x = left ? 80 : W - 80;
      headline(def.name, x + (left ? -1 : 1) * (1 - inT) * 600, H - 130, 230, {
        align: left ? 'left' : 'right',
        fill: '#ffffff',
        glow: color,
        stroke: 'rgba(0,0,0,0.7)',
        split: lerp(30, 5, inT),
      });
      fx.save();
      setFont(34, 400, MONO);
      spaced(6);
      fx.textAlign = left ? 'right' : 'left';
      fx.fillStyle = color;
      fx.shadowColor = '#000';
      fx.shadowBlur = 12;
      fx.fillText(boss ? 'FINAL BOSS' : def.title, left ? W - 80 : 80, H - 110);
      fx.fillStyle = 'rgba(255,255,255,0.8)';
      fx.fillText(`${String(k + 1).padStart(2, '0')}/10`, left ? W - 80 : 80, H - 62);
      fx.restore();
      scanlines(0.05);
    },
  };
}

function buildOnlineShots(): Shot[] {
  const shots: Shot[] = [];
  const grit = () => {
    vignette(0.4);
    scanlines(0.05);
  };
  const word = (n: number, len: number, text: string, color: string, sub: string) =>
    shots.push({ kind: 'card', start: ob(n), end: ob(n + len), draw: wordCard(text, color, sub) });

  // ---- PLAYER 1 vs PLAYER 2, straight into their fight on the drop ----
  shots.push({ kind: 'card', start: 0, end: ob(0), draw: versusCard('kael', 'rexx') });
  shots.push({
    kind: 'game',
    start: ob(0),
    end: ob(8),
    match: { p1: 'kael', p2: 'rexx', stage: 'neon_rooftop', meter: [70, 70] },
    seed: 3001,
    want: { kind: 'combo', min: 5 },
    eventAt: ob(0) + 0.12,
    hud: true,
    sfx: true,
    announcer: ['counter'],
    cutFlash: true,
    cam: { zoom: (tl) => 1.14 + tl * 0.02, focus: 'mid' },
    overlay: grit,
  });
  const quick = (n: number, p1: FighterId, p2: FighterId, stage: StageId, seed: number): void => {
    shots.push({
      kind: 'game',
      start: ob(n),
      end: ob(n + 2),
      match: { p1, p2, stage, meter: [80, 80] },
      seed,
      want: { kind: 'combo', min: 4 },
      eventAt: ob(n) + 0.1,
      hud: false,
      sfx: true,
      cutFlash: true,
      cam: { zoom: (tl) => 1.28 + tl * 0.08, focus: 'mid' },
      overlay: grit,
    });
  };
  quick(8, 'yumi', 'volt', 'shibuya_skyrail', 3051);
  quick(10, 'hana', 'kage', 'midnight_bamboo_shrine', 3061);
  quick(12, 'nyx', 'gaius', 'astral_observatory', 3071);

  // ---- The music stops for NOW, and slams back on ONLINE ----
  shots.push({ kind: 'card', start: ob(14), end: ob(16), draw: nowCard });
  word(16, 2, 'ONLINE', '#00e5ff', '1 V 1  ·  LIVE  ·  FREE');
  shots.push({ kind: 'card', start: ob(18), end: ob(26), draw: onlineCard });
  shots.push({
    kind: 'split',
    start: ob(26),
    end: ob(34),
    layout: 'diag2',
    panels: [
      { match: { p1: 'volt', p2: 'raja', stage: 'voltaic_turbine', meter: [70, 70] }, seed: 3101, want: { kind: 'combo', min: 4 }, eventIn: 0.15, appearIn: 0, zoom: 1.2 },
      { match: { p1: 'hana', p2: 'yumi', stage: 'glacier_sanctum', meter: [70, 70] }, seed: 3111, want: { kind: 'combo', min: 4 }, eventIn: 2 * O_BEAT + 0.15, appearIn: 2 * O_BEAT, zoom: 1.2 },
    ],
    overlay: (tl) => {
      if (tl < 4 * O_BEAT) topSlab('NO ACCOUNT', '#00e5ff', tl - 0.1);
      else topSlab('NO DOWNLOAD', '#ff264d', tl - 4 * O_BEAT);
    },
  });

  // ---- Roll call: all ten, two beats each, landing hits on their home stage ----
  word(34, 2, '10 FIGHTERS', '#ff264d', 'PICK ONE. MASTER IT.');
  const rivals: Partial<Record<FighterId, FighterId>> = {
    kael: 'nyx', yumi: 'raja', gaius: 'hana', nyx: 'rexx', kage: 'volt', raja: 'kael', volt: 'gaius', hana: 'kage', rexx: 'yumi', kurogane: 'kael',
  };
  ROSTER_ORDER.forEach((id, k) => shots.push(rollCallShot(k, id, rivals[id] ?? 'kael')));

  // ---- Supers ----
  shots.push(superShot(ob(56), ob(60), 'volt', 'rexx', 'kyoto_night_market', 3501));
  shots.push(superShot(ob(60), ob(64), 'hana', 'nyx', 'astral_observatory', 3521));
  shots.push(superShot(ob(64), ob(68), 'yumi', 'gaius', 'ironclad_foundry', 3541));

  // ---- The rematch: this time Kael takes the Final Boss down ----
  shots.push({
    kind: 'game',
    start: ob(68),
    end: O_T_LOGO,
    match: {
      p1: 'kael',
      p2: 'kurogane',
      stage: 'crimson_citadel',
      hp: [260, 480],
      meter: [70, 40],
      forceSuper: 0,
      diff: ['hard', 'normal'],
    },
    seed: 3601,
    want: { kind: 'superKo', owner: 0 },
    eventAt: O_T_KO,
    hideBanner: true,
    speed: (tl, dur) => {
      const ko = O_T_KO - ob(68);
      if (tl < ko - 0.05) return 1;
      return tl < dur - 0.4 ? 0.3 : 0.15;
    },
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['super', 'ko', 'counter'],
    cutFlash: true,
    cam: {
      zoom: (tl) => {
        const ko = O_T_KO - ob(68);
        return tl < ko ? 1.1 : 1.1 + easeOutExpo(clamp01((tl - ko) / 0.5)) * 0.3;
      },
      focus: 'mid',
    },
    overlay: (tl) => {
      grit();
      const ko = O_T_KO - ob(68);
      if (tl >= ko) koSlam(tl - ko);
    },
  });

  // ---- Logo + address over the opening pair's standoff ----
  shots.push({
    kind: 'game',
    start: O_T_LOGO,
    end: O_T_END,
    match: { p1: 'kael', p2: 'rexx', stage: 'neon_rooftop', idle: true },
    seed: 5,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => {
      logoCard(tl, dur, 'NOW ONLINE  ·  10 FIGHTERS  ·  10 STAGES');
      scanlines(0.05);
    },
  });
  return shots;
}

// ---- Update cut ----------------------------------------------------------------

const beforeFrames: HTMLImageElement[][] = [];
async function loadBeforeFrames(): Promise<void> {
  try {
    for (let k = 0; k < COMPARE_SCENES.length; k++) {
      beforeFrames.push(
        await Promise.all(
          Array.from({ length: COMPARE_SCENES[k].frames }, (_, i) =>
            loadImage(`${BASE}trailer-out/before/${k}/${String(i).padStart(3, '0')}.webp`),
          ),
        ),
      );
    }
  } catch (e) {
    throw new Error(`Old-build frames missing: run "node scripts/capture-before.mjs" first (${String(e)})`);
  }
}

function drawCompare(shot: CompareShot, tl: number, dur: number): void {
  const scene = COMPARE_SCENES[shot.scene];
  const lp = livePanels[0];
  lp.r.render(lp.match.state);
  const frames = beforeFrames[shot.scene];
  const old = frames[Math.min(frames.length - 1, Math.floor(tl * OUT_FPS + 0.01))];
  const sc = 2 * (shot.zoom ?? 1.3);
  const accent = getFighterDef(scene.p1).accentColor;
  const sides: Array<{ img: CanvasImageSource; g: { poly: Pt[]; center: Pt }; label: string; color: string }> = [
    { img: old, g: panelPolys('diag2')[0], label: 'BEFORE', color: '#9aa7c7' },
    { img: lp.canvas, g: panelPolys('diag2')[1], label: 'NOW', color: accent },
  ];
  sides.forEach(({ img, g, label, color }, k) => {
    fx.save();
    tracePoly(g.poly);
    fx.clip();
    fx.imageSmoothingEnabled = false;
    fx.drawImage(img, g.center[0] - 480 * sc, Math.max(H - 540 * sc, H * 0.6 - 370 * sc), 960 * sc, 540 * sc);
    const shade = fx.createLinearGradient(0, H - 300, 0, H);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.8)');
    fx.fillStyle = shade;
    fx.fillRect(0, H - 300, W, 300);
    const inT = easeOutExpo(clamp01((tl - k * 0.12) / 0.16));
    headline(label, k === 0 ? 70 : W - 70, H - 105, k === 0 ? 130 : 170, {
      align: k === 0 ? 'left' : 'right',
      fill: k === 0 ? '#c3cce0' : '#ffffff',
      glow: k === 0 ? undefined : color,
      stroke: 'rgba(0,0,0,0.6)',
      alpha: inT,
      split: lerp(24, 3, inT),
    });
    fx.restore();
  });
  fx.save();
  fx.strokeStyle = '#ffffff';
  fx.lineWidth = 10;
  fx.shadowColor = accent;
  fx.shadowBlur = 26;
  fx.beginPath();
  fx.moveTo(W * 0.6, -20);
  fx.lineTo(W * 0.4, H + 20);
  fx.stroke();
  fx.restore();
  vignette(0.35);
  scanlines(0.05);
  shot.overlay?.(tl, dur);
  flash('#ffffff', 0.85 - clamp01(tl / 0.09) * 0.85);
}

/** Big name and small caption across the bottom of a gameplay shot. */
function lowerThird(name: string, caption: string, color: string, tl: number, left: boolean, size = 170): void {
  const g = fx.createLinearGradient(0, H - 340, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.85)');
  fx.fillStyle = g;
  fx.fillRect(0, H - 340, W, 340);
  const inT = easeOutExpo(clamp01(tl / 0.14));
  const x = left ? 80 : W - 80;
  const off = (left ? -1 : 1) * (1 - inT) * 600;
  headline(name, x + off, H - 150, size, { align: left ? 'left' : 'right', fill: '#ffffff', glow: color, stroke: 'rgba(0,0,0,0.7)', split: lerp(28, 4, inT) });
  fx.save();
  setFont(38, 400, MONO);
  spaced(6);
  fx.textAlign = left ? 'left' : 'right';
  fx.fillStyle = color;
  fx.shadowColor = '#000';
  fx.shadowBlur = 12;
  fx.fillText(caption, x + off * 0.5, H - 36);
  fx.restore();
}

/** One fighter climbs through all five mastery outfits, two beats each. */
function outfitCard(id: FighterId, step: number) {
  return (tl: number): void => {
    const k = Math.min(MASTERY_MILESTONES.length - 1, Math.floor(tl / step + 1e-6));
    const kk = tl - k * step;
    const tier = MASTERY_MILESTONES[k];
    const look = getFighterPalette(id, tier.paletteId);
    const def = getFighterDef(id);
    fx.fillStyle = '#04060e';
    fx.fillRect(0, 0, W, H);
    const img = stageImages.get(def.homeStageId);
    if (img) drawCover(img, 1.1 + tl * 0.02, tl * -20, 0.35);
    const wash = fx.createLinearGradient(0, 0, W, 0);
    wash.addColorStop(0, hexA(look.accentColor, 0.55));
    wash.addColorStop(0.6, 'rgba(4,6,14,0.5)');
    wash.addColorStop(1, 'rgba(4,6,14,0.9)');
    fx.fillStyle = wash;
    fx.fillRect(0, 0, W, H);
    fx.save();
    fx.translate(540, 0);
    fx.transform(1, 0, -0.35, 1, 0, 0);
    fx.fillStyle = hexA(look.accentColor, 0.3);
    fx.fillRect(-270, 0, 540, H);
    fx.fillStyle = look.accentColor;
    fx.fillRect(-290, 0, 8, H);
    fx.fillRect(282, 0, 5, H);
    fx.restore();
    speedLines(k + 90, tl, look.accentColor, 0.5, 1, 26);
    const pop = 1 + (1 - easeOutExpo(clamp01(kk / 0.15))) * 0.12;
    drawFighterBig(id, 1, Math.floor(tl * 60) + 20, 'idle', 540, H - 40, 3.2 * pop, 1, tier.paletteId);

    // Ladder on the right: reached tiers light up
    const inT = easeOutExpo(clamp01(kk / 0.16));
    setFont(128);
    spaced(0);
    const nameSize = 128 * Math.min(1, 820 / fx.measureText(look.name).width);
    headline(look.name, 960 + (1 - inT) * 260, 250, nameSize, { align: 'left', fill: '#ffffff', glow: look.accentColor, stroke: 'rgba(0,0,0,0.6)', alpha: inT * 1.3, split: lerp(26, 3, inT) });
    MASTERY_MILESTONES.forEach((m, i) => {
      const on = i <= k;
      const c = getFighterPalette(id, m.paletteId).accentColor;
      const y = 420 + i * 116;
      fx.save();
      fx.translate(960, y);
      fx.transform(1, 0, -0.3, 1, 0, 0);
      fx.fillStyle = on ? hexA(c, i === k ? 0.42 : 0.18) : 'rgba(10,14,30,0.7)';
      fx.fillRect(0, -46, 860, 92);
      fx.fillStyle = on ? c : 'rgba(255,255,255,0.15)';
      fx.fillRect(0, -46, 12, 92);
      fx.restore();
      headline(m.requiredClears === 0 ? 'DEFAULT' : m.title, 1000, y, 60, { align: 'left', fill: on ? '#ffffff' : 'rgba(255,255,255,0.3)', skew: -0.12, glow: i === k ? c : undefined });
      fx.save();
      setFont(28, 400, MONO);
      spaced(3);
      fx.textAlign = 'right';
      fx.textBaseline = 'middle';
      fx.fillStyle = on ? c : 'rgba(255,255,255,0.3)';
      const n = m.requiredClears;
      fx.fillText(n === 0 ? 'START' : `${n} CLEAR${n === 1 ? '' : 'S'}`, 1790, y + 2);
      fx.restore();
    });
    scanlines(0.06);
    vignette(0.45);
    flash(k === 4 ? '#ffe9a0' : '#ffffff', 0.85 - clamp01(kk / 0.12) * 0.85);
  };
}

/** All ten fighters in gold, popping in one after another. */
function goldLineup(tl: number): void {
  const bg = fx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#120b02');
  bg.addColorStop(0.65, '#4a3206');
  bg.addColorStop(1, '#0a0601');
  fx.fillStyle = bg;
  fx.fillRect(0, 0, W, H);
  speedLines(131, tl, '#ffd84d', 0.5, 1, 30);
  const back = ROSTER_ORDER.slice(5);
  const front = ROSTER_ORDER.slice(0, 5);
  const row = (ids: FighterId[], first: number, footY: number, scale: number, x0: number, dx: number) =>
    ids.forEach((id, i) => {
      const at = (first + i) * 0.055;
      if (tl < at) return;
      const pop = easeOutExpo(clamp01((tl - at) / 0.16));
      drawFighterBig(id, i < 3 ? 1 : -1, Math.floor(tl * 60) + i * 13, 'idle', x0 + i * dx, footY + (1 - pop) * 160, scale, pop, 'gold');
    });
  row(back, 5, 640, 1.5, 230, 365);
  row(front, 0, 925, 1.75, 200, 380);
  const shade = fx.createLinearGradient(0, H - 260, 0, H);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.9)');
  fx.fillStyle = shade;
  fx.fillRect(0, H - 260, W, 260);
  headline('ALL 10. SOLID GOLD.', W / 2, H - 90, 130, { fill: '#ffffff', glow: '#ffb700', stroke: 'rgba(60,30,0,0.8)', spacing: 4, alpha: clamp01(tl / 0.15), scale: lerp(1.4, 1, easeOutExpo(clamp01(tl / 0.2))) });
  scanlines(0.05);
  vignette(0.4);
  flash('#ffe9a0', 0.9 - clamp01(tl / 0.12) * 0.9);
}

const domHost = document.createElement('div');
domHost.id = 'dom-host';
document.body.appendChild(domHost);

function endingShot(n0: number, n1: number, id: FighterId): DomShot {
  return {
    kind: 'dom',
    start: uc(n0),
    end: uc(n1),
    scale: 1.75,
    mount: (host) => {
      const scene = new ArcadeEndingScene({
        mount: host,
        fighterId: id,
        palette: 'default',
        portraitSrc: portraitSrc(id, 'default'),
        ending: ARCADE_ENDINGS[id],
        winQuote: '',
        clearTimeMs: 0,
        bestTimeMs: 0,
        isNewBestTime: false,
        roundsWon: 0,
        roundsLost: 0,
        stagesCleared: 0,
        clears: 0,
        onPlayAgain: noop,
        onCharacterSelect: noop,
        onMainMenu: noop,
      });
      let turned = false;
      return (tl) => {
        if (!turned && tl >= (uc(n1) - uc(n0)) / 2) {
          turned = true;
          scene.advance();
        }
      };
    },
    overlay: (tl) => {
      vignette(0.35);
      scanlines(0.05);
      topSlab('10 STORY ENDINGS', getFighterDef(id).accentColor, tl + (n0 > 54 ? 1 : 0));
      flash('#ffffff', 0.8 - clamp01(tl / 0.1) * 0.8);
    },
  };
}

/** Steps a scripted match until its first hit lands, trying closer starts for short-range fighters. */
function framesToFirstHit(cfg: MatchCfg): number {
  for (const gap of [110, 95, 80, 65]) {
    cfg.x = [480 - gap / 2, 480 + gap / 2];
    const m = new Match(cfg, 1);
    for (let f = 1; f < 100; f++) {
      m.step();
      if (m.state.hitstopFrames > 0) return f;
    }
  }
  throw new Error(`${cfg.p1}: scripted hit never landed`);
}

/** The game's real character select, with a new pick locking in on every beat. */
function selectShot(start: number, end: number): DomShot {
  const picks: Array<[FighterId, FighterId, PaletteId, PaletteId]> = [
    ['kael', 'yumi', 'default', 'default'],
    ['rexx', 'yumi', 'default', 'default'],
    ['rexx', 'nyx', 'default', 'ex'],
    ['hana', 'nyx', 'apex', 'ex'],
    ['hana', 'kurogane', 'apex', 'default'],
    ['kael', 'kurogane', 'gold', 'default'],
  ];
  return {
    kind: 'dom',
    start,
    end,
    mount: (host) => {
      const fightLayer = document.createElement('div');
      fightLayer.style.display = 'none';
      const layer = document.createElement('div');
      layer.className = 'overlay-layer';
      host.append(fightLayer, layer);
      const menu = new ArcadeHud(document.createElement('div'), fightLayer, layer, document.createElement('div'), hudCallbacks);
      const base = hudSnapshot(createGameState('kael', 'yumi', { mode: 'vsCpu' }), false);
      const clearCounts = Object.fromEntries(ROSTER_ORDER.map((id) => [id, 10]));
      let shown = -1;
      const tick = (tl: number): void => {
        const beat = (end - start) / picks.length;
        const k = Math.min(picks.length - 1, Math.floor(tl / beat + 1e-6));
        const [p1, p2, pal1, pal2] = picks[k];
        if (k !== shown) {
          menu.syncOverlaysAndControls({
            ...base,
            screen: 'select',
            p1Fighter: p1,
            p2Fighter: p2,
            arcadePreviewOpponent: p2,
            activeSelectSlot: k % 2 === 0 && k > 0 ? 1 : 0,
            stageId: getFighterDef(p2).homeStageId,
            palettes: [pal1, pal2],
            clearCounts,
            clearedFighters: [...ROSTER_ORDER],
          });
        }
        shown = k;
        const frame = Math.floor(tl * 60);
        const inBeat = Math.floor((tl - k * beat) * 60);
        const { p1: c1, p2: c2 } = menu.getPreviewCanvases();
        const p1Changed = k === 0 || picks[k][0] !== picks[k - 1][0];
        if (c1) renderer.renderFighterPreview(c1, p1, 1, p1Changed ? inBeat : frame, p1Changed ? 'attack' : 'idle', pal1);
        if (c2) renderer.renderFighterPreview(c2, p2, -1, p1Changed ? frame : inBeat, p1Changed ? 'idle' : 'attack', pal2);
      };
      tick(0);
      return tick;
    },
    overlay: (tl) => {
      const beat = (end - start) / picks.length;
      flash('#ffffff', (tl < beat ? 0.8 : 0.22) * (1 - clamp01((tl % beat) / 0.1)));
    },
  };
}

function buildUpdateShots(): Shot[] {
  const shots: Shot[] = [];
  const grit = () => {
    vignette(0.4);
    scanlines(0.05);
  };
  const word = (start: number, end: number, text: string, color: string, sub: string) =>
    shots.push({ kind: 'card', start, end, draw: wordCard(text, color, sub) });

  // ---- THE / BIGGEST / UPDATE / YET over fights in the new outfits ----
  const open: Array<[string, FighterId, FighterId, StageId, [PaletteId, PaletteId]]> = [
    ['THE', 'kurogane', 'kael', 'crimson_citadel', ['gold', 'apex']],
    ['BIGGEST', 'yumi', 'raja', 'shibuya_skyrail', ['ex', 'overdrive']],
    ['UPDATE', 'hana', 'volt', 'glacier_sanctum', ['apex', 'gold']],
    ['YET', 'rexx', 'kage', 'kyoto_night_market', ['gold', 'ex']],
  ];
  open.forEach(([text, p1, p2, stage, palettes], k) =>
    shots.push({
      kind: 'game',
      start: ub(-8 + k * 2),
      end: ub(-6 + k * 2),
      match: { p1, p2, stage, palettes, meter: [80, 60], diff: ['hard', 'easy'] },
      seed: 5001 + k * 50,
      want: { kind: 'combo', min: 3, owner: 0 },
      eventAt: ub(-8 + k * 2) + 0.12,
      hud: false,
      sfx: true,
      cutFlash: k > 0,
      cam: { zoom: (tl) => 1.25 + tl * 0.12, focus: 'mid' },
      overlay: (tl) => {
        grit();
        const inT = easeOutExpo(clamp01(tl / 0.12));
        headline(text, W / 2, H / 2, 380, { fill: '#ffffff', scale: lerp(1.7, 1, inT) + tl * 0.08, split: lerp(34, 6, inT), stroke: 'rgba(0,0,0,0.65)', glow: getFighterPalette(p1, palettes[0]).accentColor });
      },
    }),
  );

  // ---- New look: every fighter's hit effect on their own stage, a super, the select screen ----
  word(ub(0), ub(2), 'NEW LOOK', '#00e5ff', 'HITS, SUPERS, STAGES + MENUS REDRAWN');
  ROSTER_ORDER.forEach((id, k) => {
    const def = getFighterDef(id);
    const rival = ROSTER_ORDER[(k + 3) % ROSTER_ORDER.length];
    const match: MatchCfg = { p1: id, p2: rival, stage: def.homeStageId, script: [[40, 'heavy']] };
    shots.push({
      kind: 'game',
      start: ub(2 + k),
      end: ub(3 + k),
      match,
      seed: 1,
      warmup: framesToFirstHit(match) - 1,
      hud: false,
      sfx: true,
      cutFlash: false,
      cam: { zoom: (tl) => 1.45 + tl * 0.2, focus: 'mid', anchorY: 0.52 },
      overlay: (tl) => {
        grit();
        lowerThird(def.name, def.title, def.accentColor, tl + 0.05, k % 2 === 0);
      },
    });
  });
  const cutIn = superShot(ub(12), ub(16), 'hana', 'raja', 'glacier_sanctum', 5201);
  cutIn.cam = { zoom: () => 1, focus: 'mid' };
  cutIn.overlay = () => scanlines(0.05);
  shots.push(cutIn);
  shots.push(selectShot(ub(16), ub(22)));

  // ---- Throws: old vs new, then six more ----
  word(uc(0), uc(2), 'NEW THROWS', '#ff264d', 'REBUILT FOR ALL 10 FIGHTERS');
  shots.push({ kind: 'compare', start: uc(2), end: uc(6), scene: 0 });
  shots.push({ kind: 'compare', start: uc(6), end: uc(10), scene: 1 });
  const throwers: Array<[FighterId, FighterId]> = [
    ['volt', 'gaius'],
    ['yumi', 'rexx'],
    ['raja', 'kael'],
    ['hana', 'kage'],
    ['rexx', 'volt'],
    ['kurogane', 'yumi'],
  ];
  throwers.forEach(([id, rival], k) => {
    const def = getFighterDef(id);
    shots.push({
      kind: 'game',
      start: uc(10 + k * 2),
      end: uc(12 + k * 2),
      match: { p1: id, p2: rival, stage: def.homeStageId, x: [440, 520], script: [[40, 'throwBtn']] },
      seed: 1,
      warmup: 46,
      hud: false,
      sfx: true,
      cutFlash: true,
      cam: { zoom: (tl) => 1.35 + tl * 0.08, focus: 'mid', anchorY: 0.5 },
      overlay: (tl) => {
        grit();
        lowerThird(def.moves.throw?.name?.toUpperCase() ?? '', def.name, def.accentColor, tl, k % 2 === 0, 150);
      },
    });
  });

  // ---- NYX ----
  word(uc(22), uc(24), 'NYX REBORN', '#c04dff', 'STARBLADE DUELIST');
  shots.push({
    kind: 'game',
    start: uc(24),
    end: uc(28),
    match: { p1: 'nyx', p2: 'raja', stage: 'astral_observatory', meter: [80, 20], diff: ['hard', 'easy'] },
    seed: 5301,
    want: { kind: 'combo', min: 5, owner: 0 },
    eventAt: uc(24) + 0.15,
    hud: false,
    sfx: true,
    cutFlash: true,
    cam: { zoom: (tl) => 1.22 + tl * 0.06, focus: 'mid', anchorY: 0.48 },
    overlay: (tl) => {
      grit();
      lowerThird('NYX', 'ALL-NEW SPECIALS + SUPER', '#c04dff', tl, true);
    },
  });
  shots.push({ kind: 'compare', start: uc(28), end: uc(34), scene: 2, zoom: 1.2 });

  // ---- Mastery outfits ----
  word(uc(34), uc(36), '40 OUTFITS', '#ffb52e', 'CLEAR ARCADE MODE. UNLOCK THEM ALL.');
  shots.push({ kind: 'card', start: uc(36), end: uc(46), draw: outfitCard('kael', 2 * U_BEAT) });
  shots.push({ kind: 'card', start: uc(46), end: uc(50), draw: goldLineup });
  const gold = superShot(uc(50), uc(54), 'gaius', 'nyx', 'ironclad_foundry', 5401);
  gold.match.palettes = ['gold', 'apex'];
  gold.overlay = grit;
  shots.push(gold);

  // ---- Story endings (the real ending screen) ----
  shots.push(endingShot(54, 58, 'rexx'));
  shots.push(endingShot(58, 62, 'volt'));

  // ---- Training lab ----
  shots.push({
    kind: 'game',
    start: uc(62),
    end: uc(68),
    match: {
      p1: 'kael',
      p2: 'hana',
      stage: 'neon_rooftop',
      mode: 'training',
      x: [430, 530],
      script: [[52, 'light'], [62, 'kick'], [76, 'heavy'], [92, 'special1']],
    },
    seed: 1,
    warmup: 38,
    hud: true,
    sfx: true,
    cutFlash: true,
    cam: { zoom: () => 1, focus: 'mid' },
    overlay: (tl) => {
      vignette(0.25);
      lowerThird('TRAINING LAB', 'TUTORIAL + COMBO TRIALS', '#5cf2b8', tl, true, 130);
    },
  });

  // ---- Survival ----
  word(vb(0), vb(2), 'SURVIVAL', '#ff2a3d', 'YOUR HEALTH CARRIES OVER');
  const sv = (streak: number, wave: number, nextOpponent: FighterId, rush = false, final = false): SurvivalUiState => ({
    streak,
    best: 0,
    isNewRecord: false,
    result: null,
    nextOpponent,
    healthRatio: 1,
    healRatio: 0,
    nextIsBossRush: rush,
    wave,
    isBossRush: rush,
    isFinalBoss: final,
    loop: 1,
  });
  const waves: Array<[FighterId, number, number, boolean, string]> = [
    ['volt', 900, 0, false, 'WAVE 1'],
    ['hana', 620, 4, false, 'WAVE 2'],
    ['raja', 380, 7, true, 'BOSS RUSH'],
  ];
  waves.forEach(([rival, hp, streak, rush, label], k) =>
    shots.push({
      kind: 'game',
      start: vb(2 + k * 2),
      end: vb(4 + k * 2),
      match: {
        p1: 'kael',
        p2: rival,
        stage: getFighterDef(rival).homeStageId,
        mode: 'survival',
        palettes: ['gold', 'default'],
        survival: sv(streak, k + 1, rival, rush),
        hp: [hp, 1000],
        meter: [60, 40],
      },
      seed: 5501 + k * 50,
      want: { kind: 'combo', min: 3, owner: 0 },
      eventAt: vb(2 + k * 2) + 0.1,
      hud: true,
      boss: rush,
      sfx: true,
      cutFlash: true,
      cam: { zoom: () => 1, focus: 'mid' },
      overlay: (tl) => {
        grit();
        lowerThird(label, `FIGHT ${streak + 1}`, rush ? '#ff2a3d' : '#ffd84d', tl, k % 2 === 0);
      },
    }),
  );
  // The real VS splash, then the fight it announces
  shots.push({
    kind: 'dom',
    start: vb(8),
    end: vb(12),
    scale: 1.2,
    mount: (host) => {
      const splash = new VsSplash({
        mount: host,
        p1: { fighterId: 'kael', palette: 'gold', tag: 'YOU', portraitSrc: portraitSrc('kael', 'gold'), clears: 10 },
        p2: { fighterId: 'kurogane', palette: 'default', tag: 'BOSS', portraitSrc: portraitSrc('kurogane', 'default') },
        stageId: 'crimson_citadel',
        matchLabel: 'SURVIVAL · BOSS RUSH · FIGHT 9',
        durationMs: 10 * 60 * 1000,
        onDone: noop,
      });
      host.querySelector<HTMLElement>('.vs-splash')?.style.setProperty('--vs-duration', '1600ms');
      void splash;
      return noop;
    },
    overlay: () => scanlines(0.05),
  });
  shots.push({
    kind: 'game',
    start: vb(12),
    end: U_T_LOGO,
    match: {
      p1: 'kael',
      p2: 'kurogane',
      stage: 'crimson_citadel',
      mode: 'survival',
      palettes: ['gold', 'default'],
      survival: sv(8, 3, 'kurogane', true, true),
      hp: [340, 420],
      meter: [70, 40],
      forceSuper: 0,
      diff: ['hard', 'normal'],
    },
    seed: 5701,
    want: { kind: 'superKo', owner: 0, within: 150 },
    eventAt: U_T_KO,
    koCinema: true,
    hud: true,
    boss: true,
    sfx: true,
    announcer: ['super', 'ko', 'counter'],
    cutFlash: true,
    cam: { zoom: () => 1, focus: 'mid' },
    overlay: grit,
  });

  // ---- Logo ----
  shots.push({
    kind: 'game',
    start: U_T_LOGO,
    end: U_T_END,
    match: { p1: 'kael', p2: 'nyx', stage: 'crimson_citadel', idle: true, palettes: ['gold', 'default'] },
    seed: 6,
    warmup: 60,
    hud: false,
    cam: { zoom: (tl) => 1.1 + tl * 0.02, focus: 'mid', anchorY: 0.62 },
    overlay: (tl, dur) => {
      logoCard(tl, dur, 'UPDATE OUT NOW  ·  SURVIVAL  ·  40 OUTFITS  ·  10 STORY ENDINGS');
      scanlines(0.05);
    },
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
    const before = ticksBetween(shot, shot.start, shot.eventAt ?? shot.start + 0.4);
    // The gameplay cut insists the moment lands exactly on its beat (no clamped early start).
    const found = searchMoment(shot.match, shot.want, shot.seed, CUT === 'gameplay' || CUT === 'online' || CUT === 'update' ? Math.max(40, before + 1) : 40);
    if (found) {
      out = { seed: found.seed, startFrame: Math.max(0, found.frame + 1 - before) };
    } else {
      console.warn('[trailer] no moment found for shot at', shot.start.toFixed(2), shot.want);
    }
  }
  resolved.set(shot, out);
  return out;
}

const portraitImgs = new Map<string, HTMLImageElement>();

// ---- Split-screen panels: each panel is its own match + renderer ----------------

interface LivePanel {
  cfg: SplitPanel;
  match: Match;
  r: ArcadeRenderer;
  canvas: HTMLCanvasElement;
  camX: number;
  camY: number;
  punch: number;
  prevHitstop: number;
}
const panelPool: Array<{ r: ArcadeRenderer; canvas: HTMLCanvasElement }> = [];
let livePanels: LivePanel[] = [];
let domTick: ((tl: number) => void) | null = null;
const resolvedPanels = new Map<SplitPanel, { seed: number; startFrame: number }>();

function panelRenderer(i: number): { r: ArcadeRenderer; canvas: HTMLCanvasElement } {
  while (panelPool.length <= i) {
    const canvas = document.createElement('canvas');
    const r = new ArcadeRenderer(canvas);
    r.setViewportAspect(16 / 9);
    panelPool.push({ r, canvas });
  }
  return panelPool[i];
}

function resolvePanel(p: SplitPanel): { seed: number; startFrame: number } {
  const cached = resolvedPanels.get(p);
  if (cached) return cached;
  let out = { seed: p.seed, startFrame: 60 };
  if (p.want) {
    const before = Math.ceil((p.eventIn ?? 0.3) * OUT_FPS);
    const found = searchMoment(p.match, p.want, p.seed, Math.max(40, before + 1));
    if (found) out = { seed: found.seed, startFrame: found.frame + 1 - before };
    else console.warn('[trailer] no moment found for panel', p.match.p1, p.want);
  }
  resolvedPanels.set(p, out);
  return out;
}

type Pt = [number, number];
function panelPolys(layout: SplitShot['layout']): { poly: Pt[]; center: Pt }[] {
  if (layout === 'diag2') {
    return [
      { poly: [[0, 0], [W * 0.6, 0], [W * 0.4, H], [0, H]], center: [W * 0.27, H * 0.52] },
      { poly: [[W * 0.6, 0], [W, 0], [W, H], [W * 0.4, H]], center: [W * 0.73, H * 0.52] },
    ];
  }
  const top = [0, W * 0.355, W * 0.689, W];
  const bot = [0, W * 0.311, W * 0.645, W];
  return [0, 1, 2].map((k) => ({
    poly: [[top[k], 0], [top[k + 1], 0], [bot[k + 1], H], [bot[k], H]] as Pt[],
    center: [(top[k] + top[k + 1] + bot[k] + bot[k + 1]) / 4, H * 0.54] as Pt,
  }));
}

function tracePoly(poly: Pt[]): void {
  fx.beginPath();
  fx.moveTo(poly[0][0], poly[0][1]);
  for (let k = 1; k < poly.length; k++) fx.lineTo(poly[k][0], poly[k][1]);
  fx.closePath();
}

function drawSplit(shot: SplitShot, tl: number, dur: number): void {
  fx.fillStyle = '#05060c';
  fx.fillRect(0, 0, W, H);
  const geo = panelPolys(shot.layout);
  livePanels.forEach((lp, k) => {
    const g = geo[k];
    const appear = lp.cfg.appearIn ?? 0;
    const st = lp.match.state;
    lp.r.render(st);
    fx.save();
    tracePoly(g.poly);
    fx.clip();
    if (tl < appear) {
      // waiting panel: dark hazard stripes
      fx.fillStyle = '#0a0c18';
      fx.fillRect(0, 0, W, H);
      fx.globalAlpha = 0.35;
      fx.fillStyle = '#1b2040';
      for (let x = -H; x < W; x += 60) {
        fx.beginPath();
        fx.moveTo(x, H);
        fx.lineTo(x + H, 0);
        fx.lineTo(x + H + 26, 0);
        fx.lineTo(x + 26, H);
        fx.fill();
      }
      fx.restore();
      return;
    }
    const k01 = clamp01((tl - appear) / 0.16);
    const slide = (1 - easeOutExpo(k01)) * (k % 2 === 0 ? -1 : 1) * 260;
    const rr = lp.r as unknown as { camZoom: number; camCenterX: number; camCenterY: number };
    const wx = (st.fighters[0].x + st.fighters[1].x) / 2;
    const wy = Math.min(st.fighters[0].y, st.fighters[1].y) - 110;
    const cx = (wx - rr.camCenterX) * rr.camZoom + 480;
    const cy = (wy - rr.camCenterY) * rr.camZoom + 270;
    if (lp.camX < 0) {
      lp.camX = cx;
      lp.camY = cy;
    } else {
      lp.camX = lerp(lp.camX, cx, 0.12);
      lp.camY = lerp(lp.camY, cy, 0.12);
    }
    const punch = lp.punch;
    lp.punch *= 0.8;
    const sc = 2 * (lp.cfg.zoom ?? 1) * (1 + punch);
    let dx = g.center[0] - lp.camX * sc + slide;
    let dy = g.center[1] - lp.camY * sc;
    dx = Math.max(W - 960 * sc, Math.min(0, dx));
    dy = Math.max(H - 540 * sc, Math.min(0, dy));
    if (punch > 0.004) {
      dx += (hash(Math.floor(tl * 600) + k * 9) - 0.5) * punch * 300;
      dy += (hash(Math.floor(tl * 600) + k * 9 + 5) - 0.5) * punch * 200;
    }
    fx.imageSmoothingEnabled = false;
    fx.drawImage(lp.canvas, dx, dy, 960 * sc, 540 * sc);
    // per-panel fighter label
    const d0 = getFighterDef(lp.cfg.match.p1);
    const d1 = getFighterDef(lp.cfg.match.p2);
    const isSuper = lp.cfg.want?.kind === 'superHit';
    const by = H - 96;
    const label = lp.cfg.label ?? (isSuper ? (d0.moves.super?.name?.toUpperCase() ?? d0.name) : `${d0.name} VS ${d1.name}`);
    const sublabel = lp.cfg.sublabel ?? (isSuper ? d0.name : null);
    const gradV = fx.createLinearGradient(0, H - 260, 0, H);
    gradV.addColorStop(0, 'rgba(0,0,0,0)');
    gradV.addColorStop(1, 'rgba(0,0,0,0.75)');
    fx.fillStyle = gradV;
    fx.fillRect(0, H - 260, W, 260);
    headline(label, g.center[0] - (shot.layout === 'tri3' ? 30 : 0), by, shot.layout === 'tri3' ? 50 : 58, {
      fill: '#ffffff',
      glow: d0.accentColor,
      skew: -0.15,
      alpha: k01,
    });
    if (sublabel) {
      fx.save();
      setFont(20, 400, MONO);
      spaced(4);
      fx.textAlign = 'center';
      fx.fillStyle = d0.accentColor;
      fx.globalAlpha = k01;
      fx.fillText(sublabel, g.center[0] - 24, by - 54);
      fx.restore();
    }
    flash('#ffffff', 0.9 - k01 * 0.9);
    fx.restore();
  });
  // panel borders
  fx.save();
  fx.strokeStyle = '#ffffff';
  fx.lineWidth = 9;
  fx.shadowColor = 'rgba(0,229,255,0.9)';
  fx.shadowBlur = 18;
  for (const g of geo) {
    tracePoly(g.poly);
    fx.stroke();
  }
  fx.restore();
  vignette(0.35);
  scanlines(0.05);
  shot.overlay?.(tl, dur);
  flash('#ffffff', 0.85 - clamp01(tl / 0.09) * 0.85);
}

function stepPanels(): void {
  for (const lp of livePanels) {
    const prev = gameAudio.captureSnapshot(lp.match.state);
    lp.match.step();
    if (gameSfxOn) gameAudio.handleStepEvents(prev, lp.match.state);
    lp.r.ingestSimulationTick(lp.match.state);
    const hs = lp.match.state.hitstopFrames;
    if (hs > 0 && lp.prevHitstop === 0) lp.punch = Math.max(lp.punch, Math.min(0.08, 0.007 * hs + 0.015));
    lp.prevHitstop = hs;
  }
}

async function enterShot(shot: Shot): Promise<void> {
  current = shot;
  live = null;
  gameSfxOn = false;
  livePanels = [];
  domTick = null;
  domHost.replaceChildren();
  domHost.style.display = 'none';
  if (shot.kind === 'dom') {
    document.body.classList.add('no-hud');
    const scale = shot.scale ?? 1;
    domHost.style.display = 'block';
    domHost.style.width = `${W / scale}px`;
    domHost.style.height = `${H / scale}px`;
    domHost.style.transform = `scale(${scale})`;
    domTick = shot.mount(domHost);
    await Promise.all(Array.from(domHost.querySelectorAll('img')).map((im) => im.decode().catch(() => undefined)));
    return;
  }
  if (shot.kind === 'compare') {
    document.body.classList.add('no-hud');
    const scene = COMPARE_SCENES[shot.scene];
    const { r, canvas } = panelRenderer(0);
    const cfg: MatchCfg = { p1: scene.p1, p2: scene.p2, stage: scene.stage, x: scene.x, script: scene.presses };
    if (scene.meter !== undefined) cfg.meter = [scene.meter, 0];
    const match = new Match(cfg, 1);
    r.setPalettes(['default', 'default'], [scene.p1, scene.p2]);
    r.resetTransientVfx();
    for (let i = 0; i <= scene.from; i++) {
      match.step();
      r.ingestSimulationTick(match.state);
      r.render(match.state);
    }
    livePanels.push({ cfg: { match: cfg, seed: 1 }, match, r, canvas, camX: -1, camY: -1, punch: 0, prevHitstop: 0 });
    allowedAnnouncer = new Set();
    gameSfxOn = true;
    gameAudio.setSfxEnabled(true);
    return;
  }
  if (shot.kind === 'split') {
    document.body.classList.add('no-hud');
    shot.panels.forEach((p, k) => {
      const { seed, startFrame } = resolvePanel(p);
      const { r, canvas } = panelRenderer(k);
      const match = new Match(p.match, seed);
      r.resetTransientVfx();
      for (let i = 0; i < startFrame; i++) {
        match.step();
        r.ingestSimulationTick(match.state);
      }
      livePanels.push({ cfg: p, match, r, canvas, camX: -1, camY: -1, punch: 0, prevHitstop: 0 });
    });
    allowedAnnouncer = new Set();
    gameSfxOn = true;
    gameAudio.setSfxEnabled(true);
    return;
  }
  if (shot.kind !== 'game') {
    document.body.classList.add('no-hud');
    return;
  }
  const { seed, startFrame } = resolveShot(shot);
  const match = new Match(shot.match, seed);
  renderer.setPalettes(shot.match.palettes ?? ['default', 'default'], [shot.match.p1, shot.match.p2]);
  renderer.resetTransientVfx();
  hud.resetDrainBars();
  for (let i = 0; i < startFrame; i++) {
    match.step();
    renderer.ingestSimulationTick(match.state);
  }
  live = { match, acc: 0, camX: -1, camY: -1, zoomNow: 1, superOwnerSeen: null, punch: 0, prevHitstop: 0 };
  allowedAnnouncer = new Set(shot.announcer ?? []);
  gameSfxOn = !!shot.sfx;
  gameAudio.setSfxEnabled(gameSfxOn);
  document.body.classList.toggle('no-hud', !shot.hud);
  if (shot.hud) {
    hud.updateFightHud(match.state, hudSnapshot(match.state, !!shot.boss, shot.match, match.tracker));
    // Make sure HUD portraits are decoded before the first captured frame.
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('#hud-layer img'));
    await Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : im.decode().catch(() => undefined))));
  }
}

function applyCamera(shot: GameShot, lg: LiveGame, tl: number, dur: number): void {
  const punch = lg.punch;
  lg.punch *= 0.8;
  const z = (shot.cam?.zoom ? shot.cam.zoom(tl, dur) : 1) * (1 + punch);
  const shakeX = punch > 0.004 ? (hash(Math.floor(tl * 600)) - 0.5) * punch * 520 : 0;
  const shakeY = punch > 0.004 ? (hash(Math.floor(tl * 600) + 77) - 0.5) * punch * 360 : 0;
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
  tx = Math.max(-mx, Math.min(mx, tx + shakeX));
  ty = Math.max(-my, Math.min(my, ty + shakeY));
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

  if (shot.kind === 'split') {
    gameCanvas.style.transform = 'none';
    stepPanels();
    drawSplit(shot, tl, dur);
    statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
    return;
  }

  if (shot.kind === 'compare') {
    gameCanvas.style.transform = 'none';
    if (tl > 1e-6) stepPanels();
    drawCompare(shot, tl, dur);
    statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
    return;
  }

  if (shot.kind === 'dom') {
    domTick?.(tl);
    for (const a of domHost.getAnimations({ subtree: true })) a.currentTime = tl * 1000;
    shot.overlay?.(tl, dur);
    statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
    return;
  }

  if (shot.kind === 'card') {
    gameCanvas.style.transform = 'none';
    shot.draw(tl, dur);
    statusEl.textContent = `${i}/${TOTAL_FRAMES}  t=${t.toFixed(2)}`;
    return;
  }

  const lg = live!;
  if (i > 0 || tl > 0) {
    lg.acc += (shot.speed ? shot.speed(tl, dur) : 1) * (shot.koCinema ? koTimeScale(koFrame(lg.match.state)) : 1);
    while (lg.acc >= 1) {
      lg.acc -= 1;
      const prev = gameAudio.captureSnapshot(lg.match.state);
      lg.match.step();
      if (gameSfxOn) gameAudio.handleStepEvents(prev, lg.match.state);
      renderer.ingestSimulationTick(lg.match.state);
      if (lg.match.state.superFlashOwner !== null) lg.superOwnerSeen = lg.match.state.superFlashOwner;
      const hs = lg.match.state.hitstopFrames;
      if (hs > 0 && lg.prevHitstop === 0) lg.punch = Math.max(lg.punch, Math.min(0.1, 0.008 * hs + 0.02));
      lg.prevHitstop = hs;
    }
  }
  const st = lg.match.state;
  // Zoomed, HUD-less shots would crop the combo badge at the screen edge: leave it out there.
  const badge = renderer as unknown as { drawComboCounter?: () => void };
  if (CUT === 'update' && !shot.hud) badge.drawComboCounter = noop;
  else delete badge.drawComboCounter;
  if (shot.hideBanner) {
    const banner = st.banner;
    st.banner = null;
    renderer.render(st);
    st.banner = banner;
  } else {
    renderer.render(st);
  }
  if (shot.hud) hud.updateFightHud(lg.match.state, hudSnapshot(lg.match.state, !!shot.boss, shot.match, lg.match.tracker));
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
  shots = CUT === 'gameplay' ? buildGameplayShots() : CUT === 'challengers' ? buildChallengerShots() : CUT === 'online' ? buildOnlineShots() : CUT === 'update' ? buildUpdateShots() : buildShots();
  if (CUT === 'update') {
    // The game's display font is Impact, which the render machine lacks: Anton is its closest free match.
    const impact = new FontFace('Impact', `url(${antonUrl})`);
    document.fonts.add(await impact.load());
    document.body.classList.add('cut-update');
    await loadBeforeFrames();
  }
  if (CUT !== 'launch') {
    for (let k = 0; k < 3; k++) await panelRenderer(k).r.preloadAll();
  }
  statusEl.textContent = 'searching moments…';
  for (const s of shots) {
    if (s.kind === 'game') resolveShot(s);
    if (s.kind === 'split') s.panels.forEach((p) => resolvePanel(p));
  }
  statusEl.textContent = 'ready';
}

const ready = init();

const api = {
  fps: OUT_FPS,
  totalFrames: TOTAL_FRAMES,
  duration: DURATION,
  cut: CUT,
  ready: () => ready.then(() => true),
  renderFrame,
  renderAudioWav,
  shotsInfo: () =>
    shots.map((s) => ({
      start: +s.start.toFixed(3),
      end: +s.end.toFixed(3),
      kind: s.kind,
      resolved: s.kind === 'game' ? resolved.get(s) : s.kind === 'split' ? s.panels.map((p) => resolvedPanels.get(p)) : undefined,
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
