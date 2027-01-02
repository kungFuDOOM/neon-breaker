import type { NarrationClip } from './narration';
import { DEFAULT_STAGE_ID, getStageDef } from './stages';
import {
  FighterActionState,
  FighterId,
  GameState,
  MoveId,
  MoveStrength,
  ProjectileVisualType,
  StageId,
  StageMusicTrack,
} from './types';

const BGM_BASE_BPM = 132;
const BGM_CLUTCH_BPM = 148;
const BGM_NORMAL_GAIN = 0.16;
const BGM_CLUTCH_GAIN = 0.175;
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

// Recorded music sits modestly under the fight SFX.
const SFX_BASE_GAIN = 0.55;
const MUSIC_TRACK_GAIN = 0.3;
const MUSIC_DUCK_FACTOR = 0.45;
const ANNOUNCER_VOICE_GAIN = 0.95;

export type AnnouncerKey =
  | 'round1'
  | 'round2'
  | 'final_round'
  | 'fight'
  | 'ko'
  | 'double_ko'
  | 'perfect'
  | 'counter'
  | 'super'
  | 'time_over'
  | 'p1_wins'
  | 'p2_wins'
  | 'you_win'
  | 'you_lose';

const ANNOUNCER_KEYS: readonly AnnouncerKey[] = [
  'round1',
  'round2',
  'final_round',
  'fight',
  'ko',
  'double_ko',
  'perfect',
  'counter',
  'super',
  'time_over',
  'p1_wins',
  'p2_wins',
  'you_win',
  'you_lose',
];

/** 'menu' for Title / Character Select, otherwise the current stage's configured BGM track. */
export type MusicTrackId = 'menu' | StageMusicTrack;

export const MUSIC_TRACK_URLS: Record<MusicTrackId, string> = {
  menu: 'audio/music/menu.mp3',
  'neo-tokyo': 'audio/music/neo-tokyo.mp3',
  shibuya: 'audio/music/shibuya.mp3',
  'crimson-citadel': 'audio/music/crimson-citadel.mp3',
  'foundry-turbine': 'audio/music/foundry-turbine.mp3',
  'glacier-observatory': 'audio/music/glacier-observatory.mp3',
  'kyoto-shrine': 'audio/music/kyoto-shrine.mp3',
};

/** Tracks used when a stage's own track is missing; the closest in mood comes first. */
const MUSIC_FALLBACKS: Record<MusicTrackId, readonly MusicTrackId[]> = {
  menu: [],
  'neo-tokyo': ['shibuya'],
  shibuya: ['neo-tokyo'],
  'crimson-citadel': ['neo-tokyo', 'shibuya'],
  'foundry-turbine': ['neo-tokyo', 'shibuya'],
  'glacier-observatory': ['shibuya', 'neo-tokyo'],
  'kyoto-shrine': ['shibuya', 'neo-tokyo'],
};

/** Track for a stage. Anything without a known track gets the default stage's track. */
export function getStageMusicTrack(stageId: StageId): StageMusicTrack {
  const track = getStageDef(stageId).musicTrack;
  return track in MUSIC_TRACK_URLS ? track : getStageDef(DEFAULT_STAGE_ID).musicTrack;
}

/**
 * First track worth playing for a scene: the scene's own track unless it is known to be missing,
 * then its fallbacks. Null when every candidate is missing (the built-in synth takes over).
 */
export function resolveMusicTrack(
  scene: MusicTrackId,
  isMissing: (track: MusicTrackId) => boolean,
): MusicTrackId | null {
  return [scene, ...MUSIC_FALLBACKS[scene]].find((track) => !isMissing(track)) ?? null;
}

function assetUrl(path: string): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return `${base.endsWith('/') ? base : `${base}/`}${path}`;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 64-step (4-bar) energetic D-minor arcade rooftop progression: Dm -> Bb -> C -> A/Dm
// 0 = rest. Every note is played as a crisp, short staccato hit.
const BASS_PATTERN: readonly number[] = [
  // Bar 1: Dm (D2=38, D3=50, F2=41, A2=45)
  38, 0, 50, 0, 38, 38, 0, 45, 38, 0, 50, 0, 41, 0, 45, 0,
  // Bar 2: Bb (Bb1=34, Bb2=46, F2=41, C2=36)
  34, 0, 46, 0, 34, 34, 0, 41, 34, 0, 46, 0, 36, 0, 41, 0,
  // Bar 3: C (C2=36, C3=48, G2=43)
  36, 0, 48, 0, 36, 36, 0, 43, 36, 0, 48, 0, 43, 0, 46, 0,
  // Bar 4: A -> Dm turnaround (A1=33, A2=45, G2=43, E2=40, C#2=37)
  33, 0, 45, 0, 33, 37, 0, 40, 45, 0, 43, 0, 40, 0, 37, 0,
];

// Rhythmic staccato arcade lead (D4=62, F4=65, G4=67, A4=69, Bb4=70, C5=72, D5=74)
const LEAD_PATTERN: readonly number[] = [
  // Bar 1
  62, 0, 65, 69, 0, 67, 65, 0, 62, 0, 69, 0, 72, 0, 69, 0,
  // Bar 2
  70, 0, 69, 65, 0, 62, 65, 0, 70, 0, 69, 0, 67, 0, 65, 0,
  // Bar 3
  67, 0, 72, 70, 0, 69, 67, 0, 64, 0, 67, 0, 72, 0, 70, 0,
  // Bar 4
  69, 0, 67, 65, 0, 64, 61, 0, 64, 0, 69, 0, 72, 69, 64, 0,
];

// Driving clutch staccato synth pulse (strictly short rhythmic plucks, zero sustained tones)
const CLUTCH_PULSE_ROOTS: readonly number[] = [
  50, 50, 50, 50, // Bar 1: D3
  46, 46, 46, 46, // Bar 2: Bb2
  48, 48, 48, 48, // Bar 3: C3
  45, 45, 49, 49, // Bar 4: A2 -> C#3
];

// Punchy 16-step drum bar
const KICK_PATTERN: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0];
const SNARE_PATTERN: readonly number[] = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1];
const HAT_PATTERN: readonly number[] = [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1];

export type SfxClipKey =
  | 'hit_light'
  | 'hit_medium'
  | 'hit_heavy'
  | 'hit_counter'
  | 'block_guard'
  | 'parry_clang'
  | 'whiff_light'
  | 'whiff_heavy'
  | 'slash_blade'
  | 'energy_cast'
  | 'energy_hit'
  | 'dash_whoosh'
  | 'jump_launch'
  | 'land_thud'
  | 'throw_slam'
  | 'ex_flash'
  | 'super_flash'
  | 'ko_impact';

export const SFX_CLIP_KEYS: readonly SfxClipKey[] = [
  'hit_light',
  'hit_medium',
  'hit_heavy',
  'hit_counter',
  'block_guard',
  'parry_clang',
  'whiff_light',
  'whiff_heavy',
  'slash_blade',
  'energy_cast',
  'energy_hit',
  'dash_whoosh',
  'jump_launch',
  'land_thud',
  'throw_slam',
  'ex_flash',
  'super_flash',
  'ko_impact',
];

const SFX_ASSET_VERSION = '20261218-sfx';

// Per-clip trim so frequent sounds sit under the big moments, all above the music bed.
const SFX_CLIP_GAIN: Record<SfxClipKey, number> = {
  hit_light: 0.8,
  hit_medium: 0.9,
  hit_heavy: 1.0,
  hit_counter: 1.0,
  block_guard: 0.8,
  parry_clang: 0.9,
  whiff_light: 0.55,
  whiff_heavy: 0.65,
  slash_blade: 0.8,
  energy_cast: 0.8,
  energy_hit: 0.95,
  dash_whoosh: 0.7,
  jump_launch: 0.6,
  land_thud: 0.55,
  throw_slam: 1.0,
  ex_flash: 0.85,
  super_flash: 1.0,
  ko_impact: 1.05,
};

// Repeatable combat sounds get a tiny random pitch shift so combos sound organic.
const SFX_PITCH_VARIED: ReadonlySet<SfxClipKey> = new Set<SfxClipKey>([
  'hit_light',
  'hit_medium',
  'hit_heavy',
  'whiff_light',
  'whiff_heavy',
  'block_guard',
  'slash_blade',
  'dash_whoosh',
  'land_thud',
]);

const BLADE_FIGHTERS: ReadonlySet<FighterId> = new Set<FighterId>([
  'yumi',
  'kage',
  'kurogane',
  'hana',
  'rexx',
]);

const BLADE_PROJECTILES: ReadonlySet<ProjectileVisualType> = new Set<ProjectileVisualType>([
  'phaseSlash',
  'exPhaseSlash',
  'crimsonCrescent',
  'exCrimsonHorizon',
  'iceLance',
  'exIceLance',
  'solarWave',
  'exSolarWave',
]);

const HEAVY_WHIFF_MOVES: ReadonlySet<MoveId> = new Set<MoveId>([
  'heavy',
  'kick',
  'kick2',
  'kickFinisher',
  'crouchHeavy',
  'sweep',
  'forwardHeavy',
  'forwardKick',
  'airHeavy',
  'jumpAttack',
  'specialFwd',
]);

export interface AudioFrameSnapshot {
  phase: GameState['phase'];
  banner: GameState['banner'];
  roundNumber: number;
  roundWins: [number, number];
  roundsToWin: number;
  roundTimerFrames: number;
  matchWinner: GameState['matchWinner'];
  mode: GameState['mode'];
  fighterStates: [FighterActionState, FighterActionState];
  moves: [MoveId | null, MoveId | null];
  moveFrames: [number, number];
  projectileCount: number;
  superFlashFrames: number;
  lastCalloutId: number;
  grounded: [boolean, boolean];
  projectiles: { id: number; visualType: ProjectileVisualType }[];
}

export function resolveMatchEndAnnouncerKey(
  mode: GameState['mode'],
  winner: GameState['matchWinner'],
  localSlot?: 0 | 1 | null,
): AnnouncerKey | null {
  if (winner !== 0 && winner !== 1) return null;
  if (localSlot === 0 || localSlot === 1) {
    return winner === localSlot ? 'you_win' : 'you_lose';
  }
  if (mode === 'local2p') {
    return winner === 0 ? 'p1_wins' : 'p2_wins';
  }
  return winner === 0 ? 'you_win' : 'you_lose';
}

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private sfxEnabled = true;
  private bgmEnabled = true;
  private sfxVolume = 1;
  private musicVolume = 1;
  private bgmPlaying = false;
  private bgmTimerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;

  // Dynamic Clutch BGM intensity (0 = normal 132 BPM, 1 = clutch 148 BPM + extra energy)
  private clutchTarget = 0;
  private clutchIntensity = 0;

  private unlocked = false;

  // Recorded announcer voice clips (decoded Web Audio buffers)
  private announcerGain: GainNode | null = null;
  private announcerBuffers = new Map<AnnouncerKey, AudioBuffer>();
  private announcerLoading = false;
  private announcerSource: AudioBufferSourceNode | null = null;
  private announcerToken = 0;
  private announcerDucking = false;

  // Narrator clips of the current ending cutscene, by file. They share the announcer's voice gain.
  private narrationClips: readonly NarrationClip[] = [];
  private narrationLoads = new Map<string, Promise<AudioBuffer | null>>();
  private narrationSource: AudioBufferSourceNode | null = null;
  private narrationToken = 0;
  private deferredNarration: {
    clip: NarrationClip;
    token: number;
    remainingDelayMs: number;
  } | null = null;

  // Recorded looping music tracks (null = tried and missing, undefined = not tried)
  private musicGain: GainNode | null = null;
  private musicBuffers = new Map<MusicTrackId, AudioBuffer | null>();
  private musicLoads = new Map<MusicTrackId, Promise<void>>();
  private musicSource: AudioBufferSourceNode | null = null;
  private musicPlayingTrack: MusicTrackId | null = null;
  private musicScene: MusicTrackId = 'menu';
  /** Track waiting to load before it takes over. */
  private cuedMusic: MusicTrackId | null = null;
  /** Upcoming track preloaded ahead of a scene switch (protected from eviction). */
  private preloadedMusic: MusicTrackId | null = null;
  private ducked = false;
  private suspendedByLifecycle = false;
  private pausedByCutscene = false;
  private cutscenePausedAt = 0;

  private sfxBuffers = new Map<SfxClipKey, AudioBuffer>();
  private sfxLoading = false;
  private sfxLastPlayed = new Map<SfxClipKey, number>();

  private async preloadSfxClips(): Promise<void> {
    if (this.sfxLoading) return;
    this.sfxLoading = true;
    await Promise.all(
      SFX_CLIP_KEYS.map(async (key) => {
        const buf = await this.decodeUrl(assetUrl(`audio/sfx/${key}.mp3?v=${SFX_ASSET_VERSION}`));
        if (buf) this.sfxBuffers.set(key, buf);
      }),
    );
  }

  /** Plays a recorded fighting clip. Returns false if it is not decoded yet so the synth can play. */
  private playSfxClip(
    key: SfxClipKey,
    opts: { gain?: number; rate?: number; delay?: number } = {},
  ): boolean {
    const buf = this.sfxBuffers.get(key);
    if (!buf || !this.ctx || !this.sfxGain) return false;
    if (!this.readyForSfx()) return true;
    const now = this.ctx.currentTime;
    // Collapse duplicate triggers of the same clip within one frame (both fighters, layered events).
    const last = this.sfxLastPlayed.get(key);
    if (last !== undefined && now - last < 0.012 && !opts.delay) return true;
    this.sfxLastPlayed.set(key, now);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    let rate = opts.rate ?? 1;
    if (SFX_PITCH_VARIED.has(key)) rate *= 0.94 + Math.random() * 0.12;
    src.playbackRate.value = rate;

    const gain = this.ctx.createGain();
    gain.gain.value = SFX_CLIP_GAIN[key] * (opts.gain ?? 1);
    src.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now + (opts.delay ?? 0));
    return true;
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public isClutchActive(): boolean {
    return this.clutchTarget > 0.5;
  }

  private clampAudioVolume(volume: number): number {
    if (!Number.isFinite(volume)) return 1;
    return Math.max(0, Math.min(1, volume));
  }

  private applySfxGain(timeConstant = 0.015): void {
    if (!this.ctx) return;
    if (this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(
        this.sfxEnabled ? SFX_BASE_GAIN * this.sfxVolume : 0,
        this.ctx.currentTime,
        timeConstant,
      );
    }
    if (this.announcerGain) {
      this.announcerGain.gain.setTargetAtTime(
        this.sfxEnabled ? ANNOUNCER_VOICE_GAIN * this.sfxVolume : 0,
        this.ctx.currentTime,
        timeConstant,
      );
    }
    this.refreshDucking();
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxEnabled ? SFX_BASE_GAIN * this.sfxVolume : 0;
      this.sfxGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmEnabled ? BGM_NORMAL_GAIN * this.musicVolume : 0;
      this.bgmGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);

      this.announcerGain = this.ctx.createGain();
      this.announcerGain.gain.value = this.sfxEnabled ? ANNOUNCER_VOICE_GAIN * this.sfxVolume : 0;
      this.announcerGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.ctx.destination);

      this.bindLifecycleHandlers();
      void this.preloadAnnouncer();
      void this.preloadSfxClips();
      this.preloadNarration(this.narrationClips);
    }

    // iOS Safari: playing a tiny silent buffer inside the gesture fully unlocks Web Audio.
    try {
      const silent = this.ctx.createBuffer(1, 1, 22050);
      const silentSrc = this.ctx.createBufferSource();
      silentSrc.buffer = silent;
      silentSrc.connect(this.ctx.destination);
      silentSrc.start(0);
    } catch {
      /* ignore */
    }

    if (this.ctx.state !== 'running' && !this.isAudioSuspended()) {
      void this.ctx.resume();
    }
    this.unlocked = true;

    this.refreshMusicPlayback();
  }

  private suspendedByLifecycleHidden(): boolean {
    return (
      this.suspendedByLifecycle ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    );
  }

  private isAudioSuspended(): boolean {
    return this.suspendedByLifecycleHidden() || this.pausedByCutscene;
  }

  public isCutsceneAudioPaused(): boolean {
    return this.pausedByCutscene;
  }

  /** Pauses cutscene music and narration in place without losing narration playback position. */
  public pauseCutsceneAudio(): void {
    if (this.pausedByCutscene) return;
    this.pausedByCutscene = true;
    this.cutscenePausedAt = performance.now();
    this.stopScheduler();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  }

  /** Resumes cutscene audio cleanly after a user resume, skip, or cutscene teardown. */
  public resumeCutsceneAudio(): void {
    if (!this.pausedByCutscene) return;
    this.pausedByCutscene = false;
    const deferred = this.deferredNarration;
    this.deferredNarration = null;
    if (this.suspendedByLifecycleHidden()) return;

    const finishResume = () => {
      if (this.pausedByCutscene || this.suspendedByLifecycleHidden()) return;
      this.refreshMusicPlayback();
      if (deferred && deferred.token === this.narrationToken) {
        void this.startNarration(
          deferred.clip,
          deferred.token,
          performance.now() + deferred.remainingDelayMs,
        );
      }
    };

    if (this.ctx && this.unlocked && this.ctx.state !== 'running') {
      void this.ctx.resume().then(finishResume);
    } else {
      finishResume();
    }
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    this.applySfxGain(0.015);
    if (!enabled) this.stopAnnouncerVoice();
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = this.clampAudioVolume(volume);
    this.applySfxGain(0.015);
  }

  public toggleSfx(): boolean {
    this.setSfxEnabled(!this.sfxEnabled);
    return this.sfxEnabled;
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.applySynthBgmGain(0.02);
    this.refreshMusicPlayback();
  }

  public setMusicVolume(volume: number): void {
    this.musicVolume = this.clampAudioVolume(volume);
    this.applyMusicGain(0.02);
    this.applySynthBgmGain(0.02);
  }

  public toggleBgm(): boolean {
    this.setBgmEnabled(!this.bgmEnabled);
    return this.bgmEnabled;
  }

  public startBgm(): void {
    this.bgmPlaying = true;
    this.refreshMusicPlayback();
  }

  public stopBgm(): void {
    this.bgmPlaying = false;
    this.clutchTarget = 0;
    this.clutchIntensity = 0;
    this.stopScheduler();
    this.stopMusicTrack();
  }

  /**
   * Chooses which looping music should play: the menu track on Title / Character Select,
   * or the current stage track during a match. Safe to call every UI sync.
   */
  public setMusicScene(scene: MusicTrackId): void {
    this.cuedMusic = null;
    if (scene !== this.musicScene) this.releaseMusicExcept(scene, this.musicScene);
    if (this.preloadedMusic === scene) this.preloadedMusic = null;
    this.musicScene = scene;
    this.bgmPlaying = true;
    this.refreshMusicPlayback();
  }

  /**
   * Switches music as soon as the track has loaded. Until then the current track plays on, so a
   * story scene never drops into the synth stand-in.
   */
  public cueMusicScene(scene: MusicTrackId): void {
    this.cuedMusic = scene;
    const load = this.preloadMusic(scene);
    if (!load) {
      this.setMusicScene(scene);
      return;
    }
    void load.then(() => {
      if (this.cuedMusic === scene) this.setMusicScene(scene);
    });
  }

  /** Starts loading a track that will be needed soon (no-op while BGM is disabled). */
  public preloadMusic(track: MusicTrackId): Promise<void> | undefined {
    if (!this.bgmEnabled) return undefined;
    this.preloadedMusic = track;
    this.ensureMusicLoaded(track);
    return this.musicLoads.get(track);
  }

  /** Starts loading the BGM track for an upcoming stage. */
  public preloadStageMusic(stageId: StageId): Promise<void> | undefined {
    return this.preloadMusic(getStageMusicTrack(stageId));
  }

  public resetClutch(): void {
    this.clutchTarget = 0;
    this.clutchIntensity = 0;
    this.clutchIntensity = 0;
    if (this.bgmGain && this.ctx && this.bgmEnabled) {
      this.applySynthBgmGain(0.05);
    }
  }

  public updateBgmIntensity(state: GameState): void {
    const isFinalRound =
      state.roundWins[0] >= 1 &&
      state.roundWins[1] >= 1 &&
      state.roundWins[0] === state.roundsToWin - 1 &&
      state.roundWins[1] === state.roundsToWin - 1;

    const lowHealth = state.fighters.some(
      (f) => f.health > 0 && f.health / Math.max(1, f.maxHealth) < 0.25,
    );

    const activeFight =
      (state.phase === 'fighting' || state.phase === 'roundIntro') &&
      state.mode !== 'training' &&
      state.mode !== 'tutorial';
    this.clutchTarget = activeFight && (isFinalRound || lowHealth) ? 1 : 0;

    if (this.bgmGain && this.ctx && this.bgmEnabled) {
      this.applySynthBgmGain(0.08);
    }
  }

  private startScheduler(): void {
    if (!this.ctx || this.bgmTimerId !== null) return;
    this.currentStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.04;
    this.bgmTimerId = window.setInterval(() => {
      this.scheduleBgmSteps();
    }, LOOKAHEAD_MS);
  }

  private stopScheduler(): void {
    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic xorshift noise for crisp consistent hits
    let seed = 0x12345678;
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }

  private scheduleBgmSteps(): void {
    if (!this.ctx || !this.bgmGain || !this.bgmEnabled || !this.bgmPlaying) return;
    if (this.ctx.state !== 'running') return;

    while (this.nextStepTime < this.ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      // Smoothly ramp clutch tempo & energy per 16th-note step
      this.clutchIntensity += (this.clutchTarget - this.clutchIntensity) * 0.085;
      if (Math.abs(this.clutchTarget - this.clutchIntensity) < 0.005) {
        this.clutchIntensity = this.clutchTarget;
      }

      const currentBpm =
        BGM_BASE_BPM + (BGM_CLUTCH_BPM - BGM_BASE_BPM) * this.clutchIntensity;
      const stepDuration = 60 / currentBpm / 4;

      this.triggerBgmStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += stepDuration;
      this.currentStep = (this.currentStep + 1) % 64;
    }
  }

  private triggerBgmStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const barStep = step % 16;
    const clutch = this.clutchIntensity;

    if (KICK_PATTERN[barStep]) {
      this.bgmKick(time);
    } else if (clutch > 0.45 && barStep === 14) {
      // Subtle driving clutch kick pickup on final 16th beat
      this.bgmKick(time, 0.72 * clutch);
    }

    if (SNARE_PATTERN[barStep]) {
      this.bgmSnare(time, barStep === 15 ? 0.45 : 0.85);
    }

    if (HAT_PATTERN[barStep]) {
      this.bgmHat(time, barStep % 2 === 0 ? 0.32 : 0.18);
    } else if (clutch > 0.15) {
      // Driving 16th-note high-hat fill in Clutch mode
      this.bgmHat(time, 0.24 * clutch);
    }

    const bassMidi = BASS_PATTERN[step];
    if (bassMidi > 0) {
      this.bgmBass(time, midiToFreq(bassMidi));
    }

    const leadMidi = LEAD_PATTERN[step];
    if (leadMidi > 0) {
      this.bgmLead(time, midiToFreq(leadMidi));
    }

    // Driving staccato octave synth pulse on offbeats during Clutch mode
    if (clutch > 0.2 && barStep % 2 === 1) {
      const rootMidi = CLUTCH_PULSE_ROOTS[Math.floor(step / 4)];
      const pulseMidi = barStep % 4 === 3 ? rootMidi + 12 : rootMidi + 7;
      this.bgmClutchPulse(time, midiToFreq(pulseMidi), clutch);
    }
  }

  private bgmKick(time: number, level = 1): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(142, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.085);
    gain.gain.setValueAtTime(0.95 * level, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.13);
  }

  private bgmSnare(time: number, level: number): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    // Crisp filtered noise snap
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1950, time);
    filter.Q.setValueAtTime(0.9, time);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45 * level, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.085);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.bgmGain);
    noise.start(time);
    noise.stop(time + 0.095);

    // Snappy body tone
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, time);
    osc.frequency.exponentialRampToValueAtTime(110, time + 0.05);
    oGain.gain.setValueAtTime(0.35 * level, time);
    oGain.gain.exponentialRampToValueAtTime(0.001, time + 0.065);
    osc.connect(oGain);
    oGain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.07);
  }

  private bgmHat(time: number, level: number): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6800, time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.002, level * 0.45), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.028);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.bgmGain);
    noise.start(time);
    noise.stop(time + 0.032);
  }

  private bgmBass(time: number, freq: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, time);
    filter.frequency.exponentialRampToValueAtTime(220, time + 0.09);
    gain.gain.setValueAtTime(0.42, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  private bgmLead(time: number, freq: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);
    // Warm filter ceiling so lead stays punchy and never piercing
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2100, time);
    filter.frequency.exponentialRampToValueAtTime(750, time + 0.095);
    gain.gain.setValueAtTime(0.22, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  private bgmClutchPulse(time: number, freq: number, intensity: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, time);
    filter.frequency.exponentialRampToValueAtTime(420, time + 0.055);
    gain.gain.setValueAtTime(Math.max(0.002, 0.18 * intensity), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.06);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.068);
  }

  // =========================================================================
  // RECORDED FIGHTING SOUND EFFECTS (synth fallback while a clip is unavailable)
  // =========================================================================

  public playLightHit(): void {
    if (!this.playSfxClip('hit_light')) this.playLightHitSynth();
  }

  /** Heavy normal: solid body impact. Specials and supers: full power impact. */
  public playHeavyHit(isSuper = false, strength: MoveStrength = isSuper ? 'super' : 'heavy'): void {
    if (strength === 'heavy') {
      if (!this.playSfxClip('hit_medium')) this.playHeavyHitSynth(false);
      return;
    }
    if (!this.playSfxClip('hit_heavy', { gain: isSuper ? 1.1 : 1 })) this.playHeavyHitSynth(isSuper);
  }

  public playCounterHit(): void {
    if (!this.playSfxClip('hit_counter')) this.playCounterHitSynth();
  }

  public playParry(): void {
    if (!this.playSfxClip('parry_clang')) this.playParrySynth();
  }

  public playDash(isBackdash = false): void {
    if (!this.playSfxClip('dash_whoosh', { gain: isBackdash ? 0.8 : 0.9, rate: isBackdash ? 0.92 : 1 })) {
      this.playDashSynth(isBackdash);
    }
  }

  public playExBurst(): void {
    if (!this.playSfxClip('ex_flash')) this.playExBurstSynth();
  }

  public playKickWhoosh(heavy = false): void {
    if (!this.playSfxClip(heavy ? 'whiff_heavy' : 'whiff_light')) this.playKickWhooshSynth();
  }

  public playBlockClink(): void {
    if (!this.playSfxClip('block_guard')) this.playBlockClinkSynth();
  }

  public playFireballLaunch(bladeWave = false): void {
    if (bladeWave && this.playSfxClip('slash_blade', { gain: 0.95 })) return;
    if (!this.playSfxClip('energy_cast')) this.playFireballLaunchSynth();
  }

  public playRisingUppercut(blade = false): void {
    if (blade && this.playSfxClip('slash_blade')) return;
    if (!this.playSfxClip('whiff_heavy', { gain: 1.0, rate: 0.9 })) this.playRisingUppercutSynth();
  }

  public playSuperFlash(): void {
    if (!this.playSfxClip('super_flash')) this.playSuperFlashSynth();
  }

  public playKoBoom(): void {
    if (!this.playSfxClip('ko_impact')) this.playKoBoomSynth();
  }

  public playBladeSlash(isSuper = false): void {
    if (!this.playSfxClip('slash_blade', { gain: isSuper ? 1.1 : 1, rate: isSuper ? 0.92 : 1 })) {
      this.playBladeSlashSynth(isSuper);
    }
  }

  public playJumpLaunch(): void {
    if (!this.playSfxClip('jump_launch', { gain: 0.7 })) this.playKickWhooshSynth();
  }

  public playLandThud(): void {
    this.playSfxClip('land_thud', { gain: 0.6 });
  }

  public playThrowSlam(): void {
    if (!this.playSfxClip('throw_slam')) this.playHeavyHitSynth(false);
  }

  public playEnergyHit(): void {
    if (!this.playSfxClip('energy_hit')) this.playHeavyHitSynth(false);
  }

  // =========================================================================
  // ARCADE SFX SYNTHESIZERS (ZERO SIRENS OR WAILING TONES)
  // =========================================================================

  private readyForSfx(): boolean {
    if (!this.sfxEnabled || !this.ctx || !this.sfxGain) return false;
    if (this.ctx.state === 'suspended' && !this.isAudioSuspended()) {
      void this.ctx.resume();
    }
    return this.ctx.state === 'running';
  }

  private playLightHitSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Quick crisp snap
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.Q.setValueAtTime(1.1, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.65, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.075);

    // Punchy pop
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.06);
    oGain.gain.setValueAtTime(0.6, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  private playHeavyHitSynth(isSuper = false): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const scale = isSuper ? 1.25 : 1.0;

    // Heavy low punch
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(620, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.14);
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    oGain.gain.setValueAtTime(0.75 * scale, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(lp);
    lp.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);

    // Impact crunch noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1350, now);
    bp.Q.setValueAtTime(0.7, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.75 * scale, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.14);
  }

  /** Counter Hit: deep punchy sub-bass impact boom + crisp crack. */
  private playCounterHitSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Deep punchy sub-bass impact boom
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    subGain.gain.setValueAtTime(0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.26);

    // Crisp high-energy impact crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2900, now);
    bp.Q.setValueAtTime(0.85, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.85, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.1);

    // Snappy mid-punch transient
    const body = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(340, now);
    body.frequency.exponentialRampToValueAtTime(88, now + 0.085);
    bGain.gain.setValueAtTime(0.65, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    body.connect(bGain);
    bGain.connect(this.sfxGain);
    body.start(now);
    body.stop(now + 0.1);
  }

  /** Parry: bright metallic chime / bell ring (3rd Strike style). */
  private playParrySynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Bright crisp bell partials (E6, B6, E7, A7 — fixed steady pitch, clean ring)
    const partials: ReadonlyArray<{ freq: number; gain: number; decay: number; type: OscillatorType }> = [
      { freq: 1318.51, gain: 0.36, decay: 0.32, type: 'sine' },
      { freq: 1975.53, gain: 0.24, decay: 0.26, type: 'triangle' },
      { freq: 2637.02, gain: 0.22, decay: 0.22, type: 'sine' },
      { freq: 3520.0, gain: 0.12, decay: 0.16, type: 'sine' },
    ];

    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, now);
      gain.gain.setValueAtTime(p.gain, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + p.decay);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + p.decay + 0.02);
    }

    // Crisp metallic strike transient click
    const click = this.ctx.createBufferSource();
    click.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200, now);
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.38, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    click.connect(hp);
    hp.connect(cGain);
    cGain.connect(this.sfxGain);
    click.start(now);
    click.stop(now + 0.04);
  }

  /** Throw Tech: sharp metallic clang. */
  public playThrowTech(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Metallic inharmonic bar clang cluster
    const clangFreqs = [1180, 1675, 2345];
    clangFreqs.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.13);
      gain.gain.setValueAtTime(idx === 0 ? 0.24 : 0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.16);
    });

    // Metallic clash snap noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400, now);
    bp.Q.setValueAtTime(2.0, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.095);
  }

  /** Dash / Backdash: crisp short air whoosh. */
  private playDashSynth(isBackdash = false): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isBackdash ? 1150 : 1480, now);
    bp.frequency.exponentialRampToValueAtTime(isBackdash ? 540 : 460, now + 0.085);
    bp.Q.setValueAtTime(1.6, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.36, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.105);
  }

  /** EX Special: bright golden power-up burst chime. */
  private playExBurstSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Punchy warm power thump
    const thump = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(220, now);
    thump.frequency.exponentialRampToValueAtTime(90, now + 0.12);
    tGain.gain.setValueAtTime(0.45, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    thump.connect(tGain);
    tGain.connect(this.sfxGain);
    thump.start(now);
    thump.stop(now + 0.15);

    // Bright sparkling golden burst chime (E5, B5, E6, G#6)
    const notes = [659.25, 987.77, 1318.51, 1661.22];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.022;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  /** Wall Bounce: heavy thud/slam impact. */
  public playWallBounce(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Deep resonant wall slam thud
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.24);
    sGain.gain.setValueAtTime(0.92, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    sub.connect(sGain);
    sGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.28);

    // Heavy stone/concrete slam crunch
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(720, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.2);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.75, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.23);
  }

  /** Armor Hit: heavy iron clank when super armor absorbs a strike. */
  public playArmorHit(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = [420, 685];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.1);
      g.gain.setValueAtTime(0.36, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  private playKickWhooshSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.11);
    bp.Q.setValueAtTime(1.4, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.4, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  private playBlockClinkSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = [920, 1480];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, now + 0.08);
      gain.gain.setValueAtTime(i === 0 ? 0.34 : 0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  }

  private playFireballLaunchSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Punchy energy burst
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.19);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.frequency.exponentialRampToValueAtTime(380, now + 0.2);
    gain.gain.setValueAtTime(0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.21);

    // Fire/plasma rush
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.18);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.2);
  }

  private playRisingUppercutSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Crisp 3-step rising burst chord
    const notes = [293.66, 392.0, 587.33]; // D4, G4, D5
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.032;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.12);
    });

    // Flame / dash burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(650, now);
    bp.frequency.exponentialRampToValueAtTime(1850, now + 0.14);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.46, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.19);
  }

  /** Super Activation: dramatic bass drop + anime flash whoosh + sparkling chime. */
  private playSuperFlashSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Dramatic sub bass drop
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.34);
    subGain.gain.setValueAtTime(0.92, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.4);

    // Crisp anime flash air whoosh
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.24);
      bp.Q.setValueAtTime(1.1, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.02, now);
      nGain.gain.linearRampToValueAtTime(0.54, now + 0.03);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.28);
    }

    // Sparkling anime arcade chime arpeggio
    const chime = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chime.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.032;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.3, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  private playKoBoomSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Dramatic bass boom drop
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.55);
    gain.gain.setValueAtTime(0.95, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.62);

    // Impact rumble burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(120, now + 0.45);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.75, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.5);
  }

  /** Round call at match start (main.ts). Uses the live round number when given. */
  public playAnnouncerRound(state?: GameState): void {
    const key = state ? this.roundAnnouncerKey(state) : 'round1';
    if (this.playAnnouncerVoice(key, () => this.playAnnouncerRoundSynth())) return;
    this.playAnnouncerRoundSynth();
  }

  private announceRound(state: GameState): void {
    const key = this.roundAnnouncerKey(state);
    if (this.playAnnouncerVoice(key, () => this.playAnnouncerRoundSynth())) return;
    this.playAnnouncerRoundSynth();
  }

  private roundAnnouncerKey(state: GameState): AnnouncerKey {
    const need = Math.max(1, state.roundsToWin) - 1;
    if (state.roundWins[0] >= need && state.roundWins[1] >= need && need > 0) {
      return 'final_round';
    }
    return state.roundNumber <= 1 ? 'round1' : 'round2';
  }

  private playAnnouncerRoundSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [440, 587.33]; // A4 -> D5
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.35, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  public playAnnouncerFight(): void {
    if (this.playAnnouncerVoice('fight', () => this.playAnnouncerFightSynth())) return;
    this.playAnnouncerFightSynth();
  }

  private playAnnouncerFightSynth(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const chord = [587.33, 739.99, 880]; // D major stab!
    chord.forEach((f) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(800, now + 0.22);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.26);
    });
  }

  public playVictoryFanfare(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (i === 3 ? 0.34 : 0.16));
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + (i === 3 ? 0.36 : 0.18));
    });
  }

  public playProjectileClash(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(1280, now + 0.06);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Electric shock detonation (VOLT impacts, trap blasts): crisp crackle + sub thump. */
  public playMineDetonate(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    sGain.gain.setValueAtTime(0.68, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    sub.connect(sGain);
    sGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.19);

    const zap = this.ctx.createOscillator();
    const zGain = this.ctx.createGain();
    zap.type = 'square';
    zap.frequency.setValueAtTime(980, now);
    zap.frequency.exponentialRampToValueAtTime(240, now + 0.11);
    zGain.gain.setValueAtTime(0.24, now);
    zGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    zap.connect(zGain);
    zGain.connect(this.sfxGain);
    zap.start(now);
    zap.stop(now + 0.13);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.Q.setValueAtTime(1.2, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.55, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  /** KAGE Shadow Blink: snappy emerald smoke pop + fast phase zip. */
  public playShadowBlink(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.085);
    bp.Q.setValueAtTime(1.4, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.42, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.105);

    const zip = this.ctx.createOscillator();
    const zGain = this.ctx.createGain();
    zip.type = 'triangle';
    zip.frequency.setValueAtTime(840, now);
    zip.frequency.exponentialRampToValueAtTime(260, now + 0.075);
    zGain.gain.setValueAtTime(0.22, now);
    zGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    zip.connect(zGain);
    zGain.connect(this.sfxGain);
    zip.start(now);
    zip.stop(now + 0.09);
  }

  /** RAJA Flame Burst: punchy Muay Thai fiery tiger knee burst. */
  public playFlameBurst(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Punchy low tiger impact thump
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(195, now);
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    sGain.gain.setValueAtTime(0.62, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    sub.connect(sGain);
    sGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.19);

    // Warm blazing flame whoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, now);
    bp.frequency.exponentialRampToValueAtTime(360, now + 0.17);
    bp.Q.setValueAtTime(0.95, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.02, now);
    nGain.gain.linearRampToValueAtTime(0.54, now + 0.022);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.19);
  }

  /** KUROGANE Odachi Dimension Slash: razor metallic unsheathe cleave + sub resonance. */
  private playBladeSlashSynth(isSuper = false): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const scale = isSuper ? 1.2 : 1.0;

    // Sharp metallic steel ring partials (clean fixed-pitch blade unsheathe)
    const freqs = isSuper ? [1480, 2220, 3140] : [1320, 1980];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.86, now + (isSuper ? 0.22 : 0.14));
      g.gain.setValueAtTime((idx === 0 ? 0.28 : 0.2) * scale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isSuper ? 0.24 : 0.16));
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + (isSuper ? 0.25 : 0.17));
    });

    // Crisp razor air cleave burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3200, now);
    hp.frequency.exponentialRampToValueAtTime(920, now + (isSuper ? 0.18 : 0.12));
    hp.Q.setValueAtTime(1.5, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.56 * scale, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (isSuper ? 0.19 : 0.13));
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + (isSuper ? 0.2 : 0.14));

    if (isSuper) {
      const sub = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(124, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.22);
      sGain.gain.setValueAtTime(0.75, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      sub.connect(sGain);
      sGain.connect(this.sfxGain);
      sub.start(now);
      sub.stop(now + 0.26);
    }
  }

  public playUiSelect(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(740, now);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playUiConfirm(): void {
    if (!this.readyForSfx() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [660, 990].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  public captureSnapshot(state: GameState): AudioFrameSnapshot {
    let lastCalloutId = 0;
    for (const c of state.callouts) {
      if (c.id > lastCalloutId) lastCalloutId = c.id;
    }
    return {
      phase: state.phase,
      banner: state.banner,
      fighterStates: [state.fighters[0].state, state.fighters[1].state],
      moves: [state.fighters[0].currentMove, state.fighters[1].currentMove],
      moveFrames: [state.fighters[0].moveFrame, state.fighters[1].moveFrame],
      projectileCount: state.projectiles.length,
      superFlashFrames: state.superFlashFrames,
      lastCalloutId,
      roundNumber: state.roundNumber,
      roundWins: [state.roundWins[0], state.roundWins[1]],
      roundsToWin: state.roundsToWin,
      roundTimerFrames: state.roundTimerFrames,
      matchWinner: state.matchWinner,
      mode: state.mode,
      grounded: [state.fighters[0].grounded, state.fighters[1].grounded],
      projectiles: state.projectiles.map((p) => ({ id: p.id, visualType: p.visualType })),
    };
  }

  public handleStepEvents(
    prev: AudioFrameSnapshot,
    state: GameState,
    localSlot?: 0 | 1 | null,
  ): void {
    // Dynamic Clutch BGM update (Final Round or <25% HP)
    this.updateBgmIntensity(state);

    // Banner / phase announcer cues
    // Time Over overwrites its banner within the same tick, so detect the timer running out.
    const timedOut =
      prev.phase === 'fighting' &&
      prev.roundTimerFrames > 0 &&
      state.roundTimerFrames <= 0 &&
      state.mode !== 'training' &&
      state.mode !== 'tutorial';
    if (timedOut) {
      this.playAnnouncerVoice('time_over', null);
    }

    if (state.banner !== prev.banner) {
      if (state.banner === 'round') {
        this.announceRound(state);
      } else if (state.banner === 'fight') {
        this.playAnnouncerFight();
      } else if (state.banner === 'doubleKo') {
        this.playAnnouncerVoice('double_ko', null);
      } else if (state.banner === 'perfect' && !timedOut) {
        this.playAnnouncerVoice('perfect', null);
      } else if (state.banner === 'ko') {
        this.playAnnouncerVoice('ko', null);
      } else if (state.banner === 'win') {
        this.playVictoryFanfare();
      }
    }

    if (prev.phase !== 'koSlowMo' && state.phase === 'koSlowMo') {
      this.playKoBoom();
    }

    if (prev.phase !== 'matchEnd' && state.phase === 'matchEnd') {
      const key = resolveMatchEndAnnouncerKey(state.mode, state.matchWinner, localSlot);
      if (key) {
        // Let the K.O. / Time Over call finish before the winner call.
        this.playAnnouncerVoice(key, null, true);
      }
    }

    // Dash / Backdash & Move startup SFX
    let playedExBurst = false;
    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i];

      if (
        (f.state === 'dashForward' || f.state === 'dashBackward') &&
        prev.fighterStates[i] !== f.state
      ) {
        this.playDash(f.state === 'dashBackward');
      }

      // Jump takeoff and landing
      if (f.state === 'jump' && prev.fighterStates[i] !== 'jump' && !f.grounded) {
        this.playJumpLaunch();
      }
      if (
        f.grounded &&
        !prev.grounded[i] &&
        f.state !== 'thrown' &&
        prev.fighterStates[i] !== 'thrown'
      ) {
        this.playLandThud();
      }

      // Throw slam lands when the held victim leaves the thrown state into knockdown.
      if (prev.fighterStates[i] === 'thrown' && f.state === 'knockdown') {
        this.playThrowSlam();
      }

      const startedNewMove =
        f.currentMove !== null &&
        (f.currentMove !== prev.moves[i] || f.moveFrame < prev.moveFrames[i]);
      if (startedNewMove && f.currentMove) {
        if (
          f.currentMove === 'exSpecial1' ||
          f.currentMove === 'exSpecial2' ||
          f.currentMove === 'exFollowup'
        ) {
          this.playExBurst();
          playedExBurst = true;
        } else if (f.fighterId === 'nyx' && f.currentMove === 'special2') {
          // Blink wind-up cue; the cut itself sounds off with its slash trail
          this.playDash(false);
        } else if (
          f.currentMove === 'special2' ||
          f.currentMove === 'specialDown' ||
          f.currentMove === 'airSpecial2'
        ) {
          if (
            f.fighterId === 'kurogane' ||
            (f.fighterId === 'rexx' &&
              (f.currentMove === 'special2' || f.currentMove === 'specialDown'))
          ) {
            this.playBladeSlash(false);
          } else {
            this.playRisingUppercut(BLADE_FIGHTERS.has(f.fighterId));
          }
        } else if (BLADE_FIGHTERS.has(f.fighterId) && f.currentMove !== 'super') {
          // Blade fighters swing steel: katana / twin-blade slash instead of a bare whoosh.
          this.playBladeSlash(false);
        } else if (
          f.currentMove === 'specialFwd' ||
          f.currentMove === 'airSpecial1' ||
          (f.currentMove === 'special1' && (f.fighterId === 'raja' || f.fighterId === 'nyx'))
        ) {
          this.playKickWhoosh(true);
        } else if (f.currentMove !== 'super' && f.currentMove !== 'special1') {
          this.playKickWhoosh(HEAVY_WHIFF_MOVES.has(f.currentMove));
        }
      }
    }

    // Projectile spawn launch
    const prevProjectileIds = new Set(prev.projectiles.map((p) => p.id));
    const spawned = state.projectiles.filter((p) => !prevProjectileIds.has(p.id));
    if (spawned.length > 0 || state.projectiles.length > prev.projectileCount) {
      const bladeWave = spawned.length > 0 && spawned.every((p) => BLADE_PROJECTILES.has(p.visualType));
      this.playFireballLaunch(bladeWave);
    }
    const currentProjectileIds = new Set(state.projectiles.map((p) => p.id));
    const consumedProjectiles = prev.projectiles.filter((p) => !currentProjectileIds.has(p.id));

    // Detect fresh COUNTER! callouts emitted on this tick
    let playedCounter = false;
    for (const c of state.callouts) {
      if (c.id > prev.lastCalloutId && c.text === 'COUNTER!') {
        playedCounter = true;
        break;
      }
    }

    // Spark / VFX-driven combat SFX
    const events = state.sparkEvents.length > 0 ? state.sparkEvents : state.vfxEvents;
    let playedHit: MoveStrength | null = null;
    let playedBlock = false;
    let playedParry = false;
    let playedThrowTech = false;
    let playedWallBounce = false;
    let playedArmorHit = false;
    let playedSuper = false;
    let playedClash = false;
    let playedMineDetonate = false;
    let playedShadowBlink = false;
    let playedFlameBurst = false;
    let playedSlashTrail: 'normal' | 'super' | null = null;

    for (const ev of events) {
      if (ev.type === 'hitSpark') {
        const s = ev.strength ?? 'light';
        if (
          !playedHit ||
          s === 'super' ||
          s === 'special' ||
          (s === 'heavy' && playedHit === 'light')
        ) {
          playedHit = s;
        }
      } else if (ev.type === 'blockSpark') {
        playedBlock = true;
      } else if (ev.type === 'parrySpark') {
        playedParry = true;
      } else if (ev.type === 'throwTech') {
        playedThrowTech = true;
      } else if (ev.type === 'wallBounce') {
        playedWallBounce = true;
      } else if (ev.type === 'exFlash') {
        if (!playedExBurst) {
          this.playExBurst();
          playedExBurst = true;
        }
      } else if (ev.type === 'burstDash') {
        this.playDash(false);
        if (!playedExBurst) {
          this.playExBurst();
          playedExBurst = true;
        }
      } else if (ev.type === 'jumpCancel') {
        this.playDash(false);
      } else if (ev.type === 'armorHit') {
        playedArmorHit = true;
      } else if (ev.type === 'superFlash') {
        playedSuper = true;
      } else if (ev.type === 'projectileClash') {
        playedClash = true;
      } else if (ev.type === 'mineDetonate') {
        playedMineDetonate = true;
      } else if (ev.type === 'shadowBlink') {
        playedShadowBlink = true;
      } else if (ev.type === 'flameBurst') {
        playedFlameBurst = true;
      } else if (ev.type === 'slashTrail') {
        if (ev.strength === 'super' || playedSlashTrail !== 'super') {
          playedSlashTrail = ev.strength === 'super' ? 'super' : 'normal';
        }
      }
    }

    if (playedSuper) {
      this.playSuperFlash();
      this.playAnnouncerVoice('super', null);
    }
    if (playedParry) {
      this.playParry();
    }
    if (playedThrowTech) {
      this.playThrowTech();
    }
    if (playedWallBounce) {
      this.playWallBounce();
    }
    if (playedArmorHit) {
      this.playArmorHit();
    }
    if (playedMineDetonate) {
      this.playMineDetonate();
    }
    if (playedShadowBlink) {
      this.playShadowBlink();
    }
    if (playedFlameBurst) {
      this.playFlameBurst();
    }
    if (playedSlashTrail) {
      this.playBladeSlash(playedSlashTrail === 'super');
    }
    if (playedCounter) {
      this.playCounterHit();
      this.playAnnouncerVoice('counter', null);
    } else if (playedHit) {
      const projectileHit = consumedProjectiles.length > 0 && !playedSuper;
      if (projectileHit) {
        const bladeWave = consumedProjectiles.every((p) => BLADE_PROJECTILES.has(p.visualType));
        if (bladeWave) {
          this.playSfxClip('slash_blade', { gain: 0.8 }) || this.playBladeSlashSynth(false);
        } else {
          this.playEnergyHit();
        }
        if (playedHit !== 'light') this.playSfxClip('hit_medium', { gain: 0.55 });
      } else if (playedHit === 'light') {
        this.playLightHit();
      } else {
        this.playHeavyHit(playedHit === 'super', playedHit);
      }
    }
    if (playedBlock) {
      this.playBlockClink();
    }
    if (playedClash) {
      this.playProjectileClash();
    }
  }

  // =========================================================================
  // RECORDED ANNOUNCER VOICE + LOOPING MUSIC TRACKS
  // =========================================================================

  private async decodeUrl(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const type = res.headers.get('content-type') ?? '';
      // Dev servers / SPA hosts can answer a missing file with index.html (status 200).
      if (type.includes('text/html')) return null;
      const data = await res.arrayBuffer();
      if (data.byteLength < 128) return null;
      return await this.ctx.decodeAudioData(data);
    } catch {
      return null;
    }
  }

  private async preloadAnnouncer(): Promise<void> {
    if (this.announcerLoading) return;
    this.announcerLoading = true;
    await Promise.all(
      ANNOUNCER_KEYS.map(async (key) => {
        const buf = await this.decodeUrl(assetUrl(`audio/announcer/${key}.mp3`));
        if (buf) this.announcerBuffers.set(key, buf);
      }),
    );
  }

  private stopAnnouncerVoice(): void {
    this.announcerToken += 1;
    if (this.announcerSource) {
      try {
        this.announcerSource.stop();
      } catch {
        /* ignore */
      }
      this.announcerSource = null;
    }
    this.setDucked(false);
  }

  private announcerBusyUntil = 0;

  /**
   * Plays a recorded announcer line. Returns true if the clip played (or was queued).
   * If the clip is not decoded yet, runs the optional synth fallback instead.
   */
  private playAnnouncerVoice(
    key: AnnouncerKey,
    fallback: (() => void) | null,
    afterCurrent = false,
  ): boolean {
    if (!this.sfxEnabled || !this.ctx || !this.announcerGain) return false;
    const buf = this.announcerBuffers.get(key);
    if (!buf) {
      if (fallback) fallback();
      return fallback !== null;
    }
    if (this.ctx.state !== 'running') {
      if (!this.isAudioSuspended()) void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    let startAt = now;
    if (afterCurrent && this.announcerBusyUntil > now + 0.05) {
      startAt = this.announcerBusyUntil + 0.12;
    } else if (this.announcerSource) {
      try {
        this.announcerSource.stop();
      } catch {
        /* ignore */
      }
      this.announcerSource = null;
    }

    const token = ++this.announcerToken;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.announcerGain);
    src.start(startAt);
    this.announcerBusyUntil = startAt + buf.duration;

    const beginPlayback = () => {
      if (token !== this.announcerToken) return;
      this.announcerSource = src;
      this.setDucked(true);
    };
    if (startAt <= now + 0.01) {
      beginPlayback();
    } else {
      const delayMs = Math.max(0, (startAt - now) * 1000);
      window.setTimeout(beginPlayback, delayMs);
    }

    src.onended = () => {
      if (this.announcerSource === src) {
        this.announcerSource = null;
        this.setDucked(false);
      }
    };
    return true;
  }

  /**
   * Loads the narrator clips of the ending that is about to play and lets go of any others.
   * Before the first gesture there is nothing to decode with, so unlock() asks again.
   */
  public preloadNarration(clips: readonly NarrationClip[]): void {
    this.narrationClips = clips;
    for (const file of this.narrationLoads.keys()) {
      if (!clips.some((clip) => clip.file === file)) this.narrationLoads.delete(file);
    }
    for (const clip of clips) void this.loadNarration(clip);
  }

  private loadNarration(clip: NarrationClip): Promise<AudioBuffer | null> {
    const known = this.narrationLoads.get(clip.file);
    if (known) return known;
    if (!this.ctx) return Promise.resolve(null);
    const load = this.decodeUrl(assetUrl(clip.file)).then((buf) => {
      // Forget a failed load, so a rewatch can try again
      if (!buf && this.narrationLoads.get(clip.file) === load) this.narrationLoads.delete(clip.file);
      return buf;
    });
    this.narrationLoads.set(clip.file, load);
    return load;
  }

  /**
   * Plays a narrator clip once, in place of any other. A clip that cannot start within `maxDelay`
   * seconds stays silent, because its line would leave the screen before the clip is over.
   */
  public playNarration(clip: NarrationClip, maxDelay: number): void {
    this.stopNarration();
    void this.startNarration(clip, this.narrationToken, performance.now() + maxDelay * 1000);
  }

  private async startNarration(clip: NarrationClip, token: number, deadline: number): Promise<void> {
    const buf = await this.loadNarration(clip);
    if (!buf || !this.ctx || !this.announcerGain || token !== this.narrationToken) return;
    if (this.pausedByCutscene) {
      this.deferredNarration = {
        clip,
        token,
        remainingDelayMs: Math.max(0, deadline - this.cutscenePausedAt),
      };
      return;
    }
    if (this.ctx.state !== 'running') {
      if (this.isAudioSuspended()) return;
      try {
        await this.ctx.resume();
      } catch {
        return;
      }
    }
    if (token !== this.narrationToken || this.pausedByCutscene || performance.now() > deadline) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.announcerGain);
    src.onended = () => {
      if (this.narrationSource !== src) return;
      this.narrationSource = null;
      this.refreshDucking();
    };
    src.start();
    this.narrationSource = src;
    this.refreshDucking();
  }

  /** Silences the narrator now. A clip that is still loading will not start. */
  public stopNarration(): void {
    this.narrationToken += 1;
    this.deferredNarration = null;
    const src = this.narrationSource;
    if (!src) return;
    this.narrationSource = null;
    try {
      src.stop();
    } catch {
      /* ignore */
    }
    this.refreshDucking();
  }

  private setDucked(ducked: boolean): void {
    this.announcerDucking = ducked;
    this.refreshDucking();
  }

  /** Music makes room for the announcer, and for the narrator while the voice can be heard. */
  private refreshDucking(): void {
    const narrating = this.narrationSource !== null && this.sfxEnabled && this.sfxVolume > 0;
    const ducked = this.announcerDucking || narrating;
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.applyMusicGain(0.12);
    this.applySynthBgmGain(0.12);
  }

  private musicTrackAvailable(track: MusicTrackId): boolean {
    return this.musicBuffers.get(track) != null;
  }

  private ensureMusicLoaded(track: MusicTrackId): void {
    if (this.musicBuffers.has(track) || this.musicLoads.has(track) || !this.ctx) return;
    const load = this.decodeUrl(assetUrl(MUSIC_TRACK_URLS[track])).then((buf) => {
      this.musicBuffers.set(track, buf);
      this.refreshMusicPlayback();
    });
    this.musicLoads.set(track, load);
  }

  /** Decoded tracks take tens of megabytes each, so only the menu and the last two scenes stay. */
  private releaseMusicExcept(...keep: MusicTrackId[]): void {
    for (const [track, buf] of this.musicBuffers) {
      if (
        !buf ||
        track === 'menu' ||
        track === this.musicPlayingTrack ||
        track === this.preloadedMusic ||
        keep.includes(track)
      ) {
        continue;
      }
      this.musicBuffers.delete(track);
      this.musicLoads.delete(track);
    }
  }

  private targetMusicGain(): number {
    if (!this.bgmEnabled || !this.bgmPlaying) return 0;
    return MUSIC_TRACK_GAIN * this.musicVolume * (this.ducked ? MUSIC_DUCK_FACTOR : 1);
  }

  private applyMusicGain(timeConstant = 0.05): void {
    if (!this.musicGain || !this.ctx) return;
    this.musicGain.gain.setTargetAtTime(this.targetMusicGain(), this.ctx.currentTime, timeConstant);
  }

  private applySynthBgmGain(timeConstant = 0.08): void {
    if (!this.bgmGain || !this.ctx) return;
    const base =
      this.bgmEnabled && this.bgmPlaying
        ? BGM_NORMAL_GAIN + (BGM_CLUTCH_GAIN - BGM_NORMAL_GAIN) * this.clutchIntensity
        : 0;
    this.bgmGain.gain.setTargetAtTime(
      base * this.musicVolume * (this.ducked ? MUSIC_DUCK_FACTOR : 1),
      this.ctx.currentTime,
      timeConstant,
    );
  }

  private stopMusicTrack(): void {
    if (this.musicSource) {
      try {
        this.musicSource.stop();
      } catch {
        /* ignore */
      }
      this.musicSource = null;
    }
    this.musicPlayingTrack = null;
  }

  /**
   * Decides between recorded track and the built-in synth fallback.
   * A missing stage track falls back to another recorded one, then to the synth (menu stays quiet).
   */
  private refreshMusicPlayback(): void {
    if (!this.ctx || this.pausedByCutscene) return;
    const scene = this.musicScene;
    const wantAudio = this.bgmEnabled && this.bgmPlaying && this.unlocked;
    // A null buffer means the file was tried and could not be loaded.
    const track = resolveMusicTrack(scene, (t) => this.musicBuffers.get(t) === null);
    if (wantAudio && track) this.ensureMusicLoaded(track);

    const haveTrack = track !== null && this.musicTrackAvailable(track);

    if (wantAudio && haveTrack) {
      this.stopScheduler();
      if (this.musicPlayingTrack !== track) {
        this.stopMusicTrack();
        const buf = this.musicBuffers.get(track);
        if (buf && this.musicGain) {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          src.connect(this.musicGain);
          src.start(0);
          this.musicSource = src;
          this.musicPlayingTrack = track;
        }
      }
      this.applyMusicGain();
      return;
    }

    // No recorded track (missing or still loading): stop any recorded music.
    if (this.musicPlayingTrack !== null && (!haveTrack || this.musicPlayingTrack !== track || !wantAudio)) {
      this.stopMusicTrack();
    }
    this.applyMusicGain();

    const synthFallback = wantAudio && !haveTrack && scene !== 'menu';
    if (synthFallback) {
      this.startScheduler();
    } else {
      this.stopScheduler();
    }
  }

  private bindLifecycleHandlers(): void {
    if (typeof document === 'undefined') return;
    const suspendAll = () => {
      this.suspendedByLifecycle = true;
      this.stopScheduler();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    };
    const resumeAll = (force = false) => {
      if (
        !force &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      this.suspendedByLifecycle = false;
      if (this.pausedByCutscene) return;
      if (this.ctx && this.unlocked && this.ctx.state !== 'running') {
        void this.ctx.resume().then(() => this.refreshMusicPlayback());
      } else {
        this.refreshMusicPlayback();
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') suspendAll();
      else resumeAll();
    });
    window.addEventListener('pagehide', suspendAll);
    window.addEventListener('pageshow', () => resumeAll());
    window.addEventListener('freeze', suspendAll);
    window.addEventListener('neonbreaker-suspend-audio', suspendAll);
    window.addEventListener('neonbreaker-resume-audio', () => resumeAll(true));
  }
}
