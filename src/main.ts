import './style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './engine/ai';
import { SPRITE_ASSET_VERSION } from './engine/assetVersion';
import { ArcadeAudio, getStageMusicTrack } from './engine/audio';
import type { FightConfig, OnlineHost } from './multiplayer/host';
import { pulseCombatHaptics, pulseHaptic } from './engine/haptics';
import { installZoomLock } from './engine/zoomLock';
import { createGameState, getArcadeStageForOpponent, stepGame } from './engine/combat';
import {
  ARCADE_FINAL_BOSS_ID,
  buildArcadeLadder,
  getFighterDef,
  ROSTER_ORDER,
} from './engine/fighters';
import { ARCADE_ENDINGS, pickWinQuote } from './engine/fighterStory';
import { GameMode, GamepadMenuAction, InputManager } from './engine/input';
import { koFrame, koTimeScale } from './engine/koCinematic';
import { resolveMatchPalettes, type PaletteId } from './engine/palettes';
import { formatClearTime, ProgressStore, type ArcadeClearResult } from './engine/progress';
import { ArcadeRenderer } from './engine/renderer';
import { getSpriteBodyScale, SPRITE_SOLE_EDGE } from './engine/spriteScale';
import { getTitlePair, getTitleStageForPair, TITLE_ROTATION_INTERVAL_MS } from './engine/titleRotation';
import { TitleBackdrop } from './ui/titleBackdrop';
import { prefersReducedMotion } from './engine/renderUtil';
import { cycleStageId, STAGE_LIST } from './engine/stages';
import {
  advanceSurvivalRun,
  createSurvivalRun,
  getSurvivalEncounter,
  getSurvivalOpponent,
  type SurvivalEncounter,
  type SurvivalRun,
} from './engine/survival';
import {
  createEmptyInput,
  FighterId,
  FPS,
  GameState,
  InputState,
  MAX_SUPER_METER,
  StageId,
} from './engine/types';
import { ArcadeEndingScene } from './ui/arcadeEnding';
import { ArcadeMapScene } from './ui/arcadeMapScene';
import {
  ArcadeHud,
  isSoloMode,
  resolveFighterPaletteChoice,
  ScreenMode,
  SurvivalUiState,
  UiConfigSnapshot,
} from './ui/hud';
import { VsSplash } from './ui/vsSplash';

const STEP_MS = 1000 / FPS;
const MAX_FRAME_DELTA_MS = 50;
const MAX_STEPS_PER_FRAME = 3;

interface TitleRotation {
  leftCanvas: HTMLCanvasElement;
  rightCanvas: HTMLCanvasElement;
  index: number;
  left: FighterId;
  right: FighterId;
  phase: 'idle' | 'out' | 'in';
  phaseStartMs: number;
  nextSwapMs: number;
  backdrop: TitleBackdrop;
}

const TITLE_SWAP_OUT_MS = 260;
const TITLE_SWAP_IN_MS = 340;
const MATCH_END_MODAL_DELAY_FRAMES = 72; // ~1.2s so victory pose & banner shine first
const ENDING_DELAY_FRAMES = 150; // The final boss KO gets a longer victory pose before the ending
const PREVIEW_ATTACK_BURST_FRAMES = 24;

// Character Select stage cycling keys (previous / next through all 10 stages)
const STAGE_PREV_KEYS = new Set(['BracketLeft', 'KeyQ', 'PageUp', 'Comma']);
const STAGE_NEXT_KEYS = new Set(['BracketRight', 'KeyE', 'PageDown', 'Period']);

interface V3RendererMethods {
  setViewportAspect?: (aspectRatio: number) => void;
  preloadAll?: (onProgress?: (loaded: number, total: number) => void) => Promise<void>;
  renderFighterPreview?: (
    canvas: HTMLCanvasElement,
    fighterId: FighterId,
    facing: 1 | -1,
    frame: number,
    anim?: 'idle' | 'attack',
    palette?: PaletteId,
  ) => void;
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required element #${id} not found`);
  }
  return el as T;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

class NeonBreakerApp {
  private stageFrameEl: HTMLElement;
  private renderer: ArcadeRenderer;
  private audio: ArcadeAudio;
  private input: InputManager;
  private hud: ArcadeHud;

  private screen: ScreenMode = 'title';
  private mode: GameMode = 'arcade';
  private difficulty: AiDifficulty = 'normal';
  private p1Fighter: FighterId = 'kael';
  private p2Fighter: FighterId = 'yumi';
  private activeSelectSlot: 0 | 1 = 0;
  /** Stage chosen on Stage Select (used by Versus / Local 2P / Training; Arcade uses rival home stages). */
  private stageId: StageId = 'neon_rooftop';
  private controlsCollapsed = false;

  // Preload state for Title Splash Screen
  private preloadReady = false;
  private preloadLoaded = 0;
  private preloadTotal = 1;

  // Live preview animation state (Character Select & Title Splash)
  private previewFrame = 0;
  private previewAttackFrames: [number, number] = [0, 0];
  private fallbackSheets = new Map<string, HTMLImageElement>();
  private fallbackLoading = new Set<string>();

  // Arcade ladder progression (always ends with KUROGANE as Final Boss)
  private arcadeLadder: FighterId[] = buildArcadeLadder('kael');
  private arcadeStage = 1;
  /** Totals of the current Arcade run, shown after the ending. */
  private arcadeRun = { fightFrames: 0, roundsWon: 0, roundsLost: 0 };
  private arcadeClear: (ArcadeClearResult & { timeMs: number }) | null = null;

  private readonly progress = new ProgressStore();
  /** Per-fighter unlocked palette choices for [P1, P2]. */
  private selectedPalettes: [
    Partial<Record<FighterId, PaletteId>>,
    Partial<Record<FighterId, PaletteId>>,
  ] = [{}, {}];
  /** Most recently selected palette tier per slot (reused on fighter switch when unlocked). */
  private preferredSlotPalette: [PaletteId, PaletteId] = ['default', 'default'];

  // Survival: the run being played, or the one Character Select is previewing
  private survivalRun: SurvivalRun = createSurvivalRun('kael', 1);
  private survivalEncounter: SurvivalEncounter = getSurvivalEncounter(this.survivalRun);
  private survivalResult: 'win' | 'over' | null = null;
  private survivalNewRecord = false;

  private winQuote: UiConfigSnapshot['winQuote'] = null;

  // Training mode live toggles
  private debugHitboxes = false;
  private dummyGuardEnabled = false;

  // Move List modal state
  private showMoveList = false;
  private moveListTab: 0 | 1 = 0;
  private moveListFighter: FighterId = 'kael';
  private moveListReturnScreen: ScreenMode = 'select';

  // Title screen featured-pair rotation (driven by the render loop, no timers)
  private titleRot: TitleRotation | null = null;
  private menuFocusIndex = 0;

  private state: GameState;
  private aiState: AiState;
  private matchEndFrames = 0;
  /** Active Arcade map travel cutscene (between a ladder win and the next fight). */
  private travel: ArcadeMapScene | null = null;
  private splash: VsSplash | null = null;
  private ending: ArcadeEndingScene | null = null;

  /** Online multiplayer UI (lazy-loaded; null while offline play is the only thing running). */
  private onlineHub: { dispose(): void } | null = null;
  private onlineFight: FightConfig | null = null;
  private shellEl!: HTMLElement;

  private accumulatorMs = 0;
  private lastTimestamp = 0;

  constructor() {
    const shellEl = requireEl<HTMLElement>('app');
    this.stageFrameEl = requireEl<HTMLElement>('stage-frame');
    const canvas = requireEl<HTMLCanvasElement>('game-canvas');
    const hudLayer = requireEl<HTMLElement>('hud-layer');
    const overlayLayer = requireEl<HTMLElement>('overlay-layer');
    const controlsBar = requireEl<HTMLElement>('controls-bar');
    const touchLayerEl = requireEl<HTMLElement>('touch-layer');
    const stickZoneEl = requireEl<HTMLElement>('touch-stick-zone');
    const stickBaseEl = requireEl<HTMLElement>('touch-stick-base');
    const stickKnobEl = requireEl<HTMLElement>('touch-stick-knob');
    const buttonsZoneEl = requireEl<HTMLElement>('touch-buttons-zone');

    this.shellEl = shellEl;
    this.audio = new ArcadeAudio();
    this.renderer = new ArcadeRenderer(canvas);

    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: true,
      mode: this.mode,
      stageId: this.stageId,
    });
    this.aiState = createAiState(this.difficulty, Date.now() & 0xffffffff);

    this.input = new InputManager(
      {
        shellEl,
        touchLayerEl,
        stickZoneEl,
        stickBaseEl,
        stickKnobEl,
        buttonsZoneEl,
      },
      {
        onFirstGesture: () => this.audio.unlock(),
        onPauseToggle: () => this.handlePauseToggle(),
        onTouchVisibilityChange: () => {
          this.syncUi();
          this.scheduleViewportAspectSync();
        },
        onGamepadConnectionChange: () => this.syncUi(),
        onGamepadMenuAction: (action) => this.handleGamepadMenuAction(action),
      },
    );
    this.input.setMode(this.mode);

    this.hud = new ArcadeHud(shellEl, hudLayer, overlayLayer, controlsBar, {
      onEnterModeSelect: (m) => {
        if (!this.preloadReady) return;
        pulseHaptic('select');
        this.enterModeSelect(m);
      },
      onOpenOnline: () => this.openOnline(),
      onBackToTitle: () => this.returnToTitle(),
      onQuitToTitle: () => this.returnToTitle(),
      onSelectMode: (m) => {
        this.cancelScenes();
        this.audio.unlock();
        this.audio.playUiSelect();
        this.mode = m;
        this.input.setMode(m);
        if (isSoloMode(m)) {
          this.activeSelectSlot = 0;
        }
        this.rerollSurvivalPreview();
        this.refreshAttractStageState();
        this.syncUi();
      },
      onSelectDifficulty: (diff) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.difficulty = diff;
        this.syncUi();
      },
      onSelectSlot: (slot) => {
        if (isSoloMode(this.mode)) return;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.activeSelectSlot = slot;
        this.syncUi();
      },
      onSelectFighter: (player, id) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        const targetSlot: 0 | 1 = isSoloMode(this.mode) ? 0 : player;
        if (targetSlot === 0) {
          this.p1Fighter = id;
          this.arcadeLadder = buildArcadeLadder(id);
          this.rerollSurvivalPreview();
        } else {
          this.p2Fighter = id;
        }
        this.previewAttackFrames[targetSlot] = PREVIEW_ATTACK_BURST_FRAMES;
        this.refreshAttractStageState();
        this.syncUi();
      },
      onRandomFighter: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        const slot: 0 | 1 = isSoloMode(this.mode) ? 0 : this.activeSelectSlot;
        const current = slot === 0 ? this.p1Fighter : this.p2Fighter;
        const candidates = ROSTER_ORDER.filter((id) => id !== current);
        const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? ROSTER_ORDER[0];
        if (slot === 0) {
          this.p1Fighter = pick;
          this.arcadeLadder = buildArcadeLadder(pick);
          this.rerollSurvivalPreview();
        } else {
          this.p2Fighter = pick;
        }
        this.previewAttackFrames[slot] = PREVIEW_ATTACK_BURST_FRAMES;
        this.refreshAttractStageState();
        this.syncUi();
      },
      onSelectStage: (stageId) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.setStage(stageId);
        this.syncUi();
      },
      onStartFight: () => this.startMatch(),
      onNextArcadeStage: () => this.advanceArcadeStage(),
      onNextSurvivalFight: () => this.launchNextSurvivalFight(),
      onSelectPalette: (slot, palette) => {
        this.setPalette(slot, palette);
      },
      onResume: () => this.resumeMatch(),
      onRematch: () => this.rematchCurrent(),
      onBackToSelect: () => this.returnToSelect(),
      onTogglePause: () => this.handlePauseToggle(),
      onOpenMoveList: (player) => this.openMoveList(player),
      onCloseMoveList: () => this.closeMoveList(),
      onSelectMoveListTab: (player) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.moveListTab = player;
        const p2Shown =
          this.screen === 'select' ? this.getPreviewOpponent() : this.p2Fighter;
        this.moveListFighter = player === 0 ? this.p1Fighter : p2Shown;
        this.syncUi();
      },
      onSelectMoveListFighter: (fighterId) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.moveListFighter = fighterId;
        const p2Shown =
          this.screen === 'select' ? this.getPreviewOpponent() : this.p2Fighter;
        if (fighterId === this.p1Fighter) this.moveListTab = 0;
        else if (fighterId === p2Shown) this.moveListTab = 1;
        this.syncUi();
      },
      onToggleHitboxes: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.debugHitboxes = !this.debugHitboxes;
        this.state.debugHitboxes = this.debugHitboxes;
        this.state.trainingConfig.showHitboxes = this.debugHitboxes;
        this.syncUi();
      },
      onToggleDummyGuard: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.dummyGuardEnabled = !this.dummyGuardEnabled;
        this.state.trainingConfig.dummyGuard = this.dummyGuardEnabled ? 'always' : 'off';
        this.state.fighters[1].trainingGuardActive = false;
        this.syncUi();
      },
      onToggleSfx: () => {
        this.audio.unlock();
        this.audio.toggleSfx();
        this.audio.playUiSelect();
        this.syncUi();
      },
      onToggleBgm: () => {
        this.audio.unlock();
        this.audio.toggleBgm();
        this.audio.playUiSelect();
        this.syncUi();
      },
      onToggleLayout: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.input.toggleLayout();
        this.syncUi();
      },
      onToggleTouchUi: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.input.toggleTouchUi();
        this.syncUi();
        this.scheduleViewportAspectSync();
      },
      onToggleControlsBar: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.controlsCollapsed = !this.controlsCollapsed;
        this.syncUi();
        this.scheduleViewportAspectSync();
      },
    });

    // Global unlock & convenient keyboard shortcuts on Title / Select / Match-End
    window.addEventListener(
      'pointerdown',
      () => {
        this.audio.unlock();
      },
      { passive: true },
    );
    window.addEventListener(
      'touchend',
      () => {
        this.audio.unlock();
      },
      { passive: true },
    );

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (this.ending) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          this.ending.advance();
        } else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') {
          e.preventDefault();
          this.ending.moveFocus(-1);
        } else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') {
          e.preventDefault();
          this.ending.moveFocus(1);
        } else if (e.code === 'Escape') {
          e.preventDefault();
          this.returnToSelect();
        }
        return;
      }
      const skippable = this.travel ?? this.splash;
      if (skippable) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          skippable.skip();
        } else if (e.code === 'Escape') {
          e.preventDefault();
          this.returnToSelect();
        }
        return;
      }
      if (this.showMoveList || this.onlineHub) return;
      if (this.screen === 'title' && this.preloadReady && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.enterModeSelect('arcade');
      } else if (this.screen === 'select' && e.code === 'KeyX') {
        e.preventDefault();
        this.togglePalette(this.activeSelectSlot);
      } else if (this.screen === 'select' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.startMatch();
      } else if (
        this.screen === 'select' &&
        (STAGE_PREV_KEYS.has(e.code) || STAGE_NEXT_KEYS.has(e.code))
      ) {
        e.preventDefault();
        this.cycleStage(STAGE_PREV_KEYS.has(e.code) ? -1 : 1);
      } else if (
        this.screen === 'playing' &&
        this.state.phase === 'matchEnd' &&
        this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES &&
        e.code === 'Enter'
      ) {
        e.preventDefault();
        if (this.canAdvanceArcadeStage()) {
          this.advanceArcadeStage();
        } else if (this.survivalResult === 'win') {
          this.launchNextSurvivalFight();
        } else if (!this.isArcadeCleared()) {
          this.rematchCurrent();
        }
      }
    });

    // Responsive edge-to-edge viewport aspect sync
    const onViewportChange = () => this.scheduleViewportAspectSync();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onViewportChange);
    }

    this.installArcadeMapDebug();
    this.syncUi();
    this.updateViewportAspect();
    this.scheduleViewportAspectSync();
    void this.beginPreload();
    requestAnimationFrame(this.loop);
  }

  /**
   * Test hook: `?debug=arcade-map[&fighter=<id>][&stage=<1..7>][&freeze=<0..1>]` shows the real
   * Arcade map cutscene for the leg into fight `stage` of `fighter`'s ladder. With `freeze` it
   * stays on that progress; without it the cutscene loops. Inert when the parameter is absent.
   */
  private installArcadeMapDebug(): void {
    const q = new URLSearchParams(window.location.search);
    if (q.get('debug') !== 'arcade-map') return;
    const fighterParam = q.get('fighter') as FighterId | null;
    const fighter =
      fighterParam && (ROSTER_ORDER as readonly string[]).includes(fighterParam)
        ? fighterParam
        : 'kael';
    this.mode = 'arcade';
    this.input.setMode('arcade');
    this.p1Fighter = fighter;
    this.arcadeLadder = buildArcadeLadder(fighter);
    const fightParam = Number.parseInt(q.get('stage') ?? '2', 10);
    const fight = Math.min(
      this.arcadeLadder.length,
      Math.max(1, Number.isFinite(fightParam) ? fightParam : 2),
    );
    this.arcadeStage = fight - 1;
    this.p2Fighter = this.arcadeLadder[Math.max(0, fight - 2)];
    this.screen = 'playing';
    const freezeRaw = q.get('freeze');
    const freezeNum = freezeRaw === null ? Number.NaN : Number.parseFloat(freezeRaw);
    const freeze = Number.isFinite(freezeNum) ? Math.min(1, Math.max(0, freezeNum)) : undefined;
    const mount = (): void => {
      this.mountTravel(fight, mount, freeze);
    };
    mount();
  }

  private getV3Renderer(): V3RendererMethods {
    return this.renderer as unknown as V3RendererMethods;
  }

  private scheduleViewportAspectSync(): void {
    requestAnimationFrame(() => this.updateViewportAspect());
  }

  private updateViewportAspect(): void {
    const v3 = this.getV3Renderer();
    if (typeof v3.setViewportAspect !== 'function') return;

    const isPortraitMobile =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: portrait) and (max-width: 900px)').matches
        : window.innerHeight > window.innerWidth && window.innerWidth <= 900;

    if (isPortraitMobile) {
      v3.setViewportAspect(16 / 9);
      return;
    }

    const rect = this.stageFrameEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      v3.setViewportAspect(rect.width / rect.height);
    }
  }

  private async beginPreload(): Promise<void> {
    const v3 = this.getV3Renderer();

    const finishPreload = () => {
      this.preloadReady = true;
      this.preloadLoaded = Math.max(1, this.preloadTotal);
      this.hud.updatePreloadProgress(this.preloadLoaded, this.preloadTotal, true);
      this.renderLivePreviews();
    };

    if (typeof v3.preloadAll === 'function') {
      try {
        await v3.preloadAll((loaded, total) => {
          this.preloadLoaded = loaded;
          this.preloadTotal = Math.max(1, total);
          this.hud.updatePreloadProgress(this.preloadLoaded, this.preloadTotal, false);
        });
      } catch {
        // Proceed gracefully even if an individual asset failed
      }
      finishPreload();
      return;
    }

    // Clean standalone fallback preload when renderer.preloadAll is not yet present
    const base = import.meta.env.BASE_URL;
    const urls: Array<{ key?: string; url: string }> = STAGE_LIST.map((stage) => ({
      url: `${base}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}`,
    }));
    for (const id of ROSTER_ORDER) {
      urls.push({ url: `${base}sprites/${id}/portrait.png?v=${SPRITE_ASSET_VERSION}` });
      urls.push({ key: `${id}:idle`, url: `${base}sprites/${id}/idle.png?v=${SPRITE_ASSET_VERSION}` });
      urls.push({ key: `${id}:attacks`, url: `${base}sprites/${id}/attacks.png?v=${SPRITE_ASSET_VERSION}` });
    }

    this.preloadTotal = urls.length;
    this.preloadLoaded = 0;
    this.hud.updatePreloadProgress(0, this.preloadTotal, false);

    await Promise.all(
      urls.map(async (item) => {
        const img = await loadImageElement(item.url);
        if (img && item.key) {
          this.fallbackSheets.set(item.key, img);
        }
        this.preloadLoaded += 1;
        this.hud.updatePreloadProgress(this.preloadLoaded, this.preloadTotal, false);
      }),
    );

    finishPreload();
  }

  private getFallbackSheet(fighterId: FighterId, sheet: 'idle' | 'attacks'): HTMLImageElement | null {
    const key = `${fighterId}:${sheet}`;
    const existing = this.fallbackSheets.get(key);
    if (existing) return existing;
    if (!this.fallbackLoading.has(key)) {
      this.fallbackLoading.add(key);
      const url = `${import.meta.env.BASE_URL}sprites/${fighterId}/${sheet}.png?v=${SPRITE_ASSET_VERSION}`;
      void loadImageElement(url).then((img) => {
        if (img) {
          this.fallbackSheets.set(key, img);
        }
      });
    }
    return null;
  }

  private drawFighterPreview(
    canvas: HTMLCanvasElement | null,
    fighterId: FighterId,
    facing: 1 | -1,
    frame: number,
    anim: 'idle' | 'attack',
    palette: PaletteId = 'default',
  ): void {
    if (!canvas) return;
    const v3 = this.getV3Renderer();
    if (typeof v3.renderFighterPreview === 'function') {
      v3.renderFighterPreview(canvas, fighterId, facing, frame, anim, palette);
      return;
    }

    // Crisp pixel-art standalone fallback when Worker B's renderFighterPreview is not present
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    const def = getFighterDef(fighterId);
    const sheetKey: 'idle' | 'attacks' = anim === 'attack' ? 'attacks' : 'idle';
    const sheet =
      this.getFallbackSheet(fighterId, sheetKey) ?? this.getFallbackSheet(fighterId, 'idle');

    // Subtle neon ground shadow & aura
    ctx.save();
    const glowGrad = ctx.createRadialGradient(w * 0.5, h * 0.56, 8, w * 0.5, h * 0.56, w * 0.44);
    glowGrad.addColorStop(0, `${def.accentColor}44`);
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.87, w * 0.28, h * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!sheet || sheet.naturalWidth <= 0 || sheet.naturalHeight <= 0) return;

    const frameSize = 128;
    const cols = Math.max(1, Math.floor(sheet.naturalWidth / frameSize));
    const frameIdx =
      anim === 'attack'
        ? Math.min(cols - 1, Math.floor(frame / 6) % cols)
        : Math.floor(frame / 10) % cols;
    const sx = frameIdx * frameSize;

    const drawSize = Math.round(Math.min(w, h) * 0.96);
    const dx = Math.round((w - drawSize) * 0.5);
    const dy = Math.round(h - drawSize * 0.94);
    const bodyScale = getSpriteBodyScale(fighterId, sheetKey, frameIdx);
    const pivotX = w * 0.5;
    const pivotY = dy + (SPRITE_SOLE_EDGE / frameSize) * drawSize;

    ctx.save();
    if (facing === -1) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    if (bodyScale !== 1) {
      ctx.translate(pivotX, pivotY);
      ctx.scale(bodyScale, bodyScale);
      ctx.translate(-pivotX, -pivotY);
    }
    ctx.drawImage(sheet, sx, 0, frameSize, frameSize, dx, dy, drawSize, drawSize);
    ctx.restore();
  }

  private applyTitleSide(canvas: HTMLCanvasElement, id: FighterId, tinted: boolean): void {
    const art = canvas.closest<HTMLElement>('.splash-fighter-art');
    if (!art) return;
    const def = getFighterDef(id);
    const tag = art.querySelector<HTMLElement>('.splash-fighter-tag');
    if (tag) {
      const text = `${def.name} · ${def.title}`;
      tag.textContent = text;
      tag.classList.toggle('is-long', text.length >= 18);
    }
    if (tinted) {
      art.style.setProperty('--fx-accent', def.accentColor);
      art.classList.add('has-accent');
    } else {
      art.style.removeProperty('--fx-accent');
      art.classList.remove('has-accent');
    }
  }

  private applyTitlePair(rot: TitleRotation): void {
    const pair = getTitlePair(rot.index);
    rot.left = pair.left;
    rot.right = pair.right;
    // The opening pair keeps the stock crimson/cyan styling.
    const isStock = pair.left === 'kael' && pair.right === 'yumi';
    this.applyTitleSide(rot.leftCanvas, pair.left, !isStock);
    this.applyTitleSide(rot.rightCanvas, pair.right, !isStock);
  }

  private setTitleSwapClass(rot: TitleRotation, cls: 'swap-out' | 'swap-in' | null): void {
    for (const c of [rot.leftCanvas, rot.rightCanvas]) {
      const art = c.closest<HTMLElement>('.splash-fighter-art');
      if (!art) continue;
      art.classList.remove('swap-out', 'swap-in');
      if (cls) art.classList.add(cls);
    }
  }

  private clearTitleRotation(): void {
    this.titleRot?.backdrop.dispose();
    this.titleRot = null;
  }

  private updateTitleRotation(refs: ReturnType<ArcadeHud['getPreviewCanvases']>): void {
    const left = refs.splashLeft;
    const right = refs.splashRight;
    if (!left || !right) {
      this.clearTitleRotation();
      return;
    }
    const now = performance.now();
    let rot = this.titleRot;
    // Splash DOM was (re)built: start fresh on the first pair.
    if (!rot || rot.leftCanvas !== left || rot.rightCanvas !== right) {
      this.clearTitleRotation();
      const splashRoot = left.closest('#splash-screen') ?? left.ownerDocument;
      rot = this.titleRot = {
        backdrop: new TitleBackdrop(splashRoot, getTitleStageForPair(0).id),
        leftCanvas: left,
        rightCanvas: right,
        index: 0,
        left: 'kael',
        right: 'yumi',
        phase: 'idle',
        phaseStartMs: now,
        nextSwapMs: now + TITLE_ROTATION_INTERVAL_MS,
      };
      this.applyTitlePair(rot);
      return;
    }
    if (rot.phase === 'idle' && now >= rot.nextSwapMs) {
      rot.phase = 'out';
      rot.phaseStartMs = now;
      this.setTitleSwapClass(rot, 'swap-out');
      rot.backdrop.show(getTitleStageForPair(rot.index + 1).id);
    } else if (rot.phase === 'out' && now - rot.phaseStartMs >= TITLE_SWAP_OUT_MS) {
      rot.index += 1;
      this.applyTitlePair(rot);
      rot.phase = 'in';
      rot.phaseStartMs = now;
      this.setTitleSwapClass(rot, 'swap-in');
    } else if (rot.phase === 'in' && now - rot.phaseStartMs >= TITLE_SWAP_IN_MS) {
      rot.phase = 'idle';
      this.setTitleSwapClass(rot, null);
      rot.nextSwapMs = now + TITLE_ROTATION_INTERVAL_MS;
    }
  }

  private renderLivePreviews(): void {
    if (this.screen !== 'title' || this.showMoveList) {
      this.clearTitleRotation();
    }
    if (this.showMoveList) return;
    const refs = this.hud.getPreviewCanvases();

    if (this.screen === 'title') {
      this.updateTitleRotation(refs);
      const rot = this.titleRot;
      const leftId = rot?.left ?? 'kael';
      const rightId = rot?.right ?? 'yumi';
      this.drawFighterPreview(refs.splashLeft, leftId, 1, this.previewFrame, 'idle');
      this.drawFighterPreview(refs.splashRight, rightId, -1, this.previewFrame + 18, 'idle');
      return;
    }

    if (this.screen === 'select') {
      const p1Attacking = this.previewAttackFrames[0] > 0;
      const p1Anim: 'idle' | 'attack' = p1Attacking ? 'attack' : 'idle';
      const p1Frame = p1Attacking
        ? PREVIEW_ATTACK_BURST_FRAMES - this.previewAttackFrames[0]
        : this.previewFrame;

      const rivalId = this.getPreviewOpponent();
      const [p1Palette, p2Palette] = this.getPalettes(this.p1Fighter, rivalId);
      const p2Attacking = this.previewAttackFrames[1] > 0;
      const p2Anim: 'idle' | 'attack' = p2Attacking ? 'attack' : 'idle';
      const p2Frame = p2Attacking
        ? PREVIEW_ATTACK_BURST_FRAMES - this.previewAttackFrames[1]
        : this.previewFrame + 12;

      this.drawFighterPreview(refs.p1, this.p1Fighter, 1, p1Frame, p1Anim, p1Palette);
      this.drawFighterPreview(refs.p2, rivalId, -1, p2Frame, p2Anim, p2Palette);
    }
  }

  /** Rival shown on Character Select: the first one in line, or P2's own pick. */
  private getPreviewOpponent(): FighterId {
    if (this.mode === 'arcade') return buildArcadeLadder(this.p1Fighter)[0];
    if (this.mode === 'survival') return getSurvivalOpponent(this.survivalRun);
    return this.p2Fighter;
  }

  private enterModeSelect(mode: GameMode): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.mode = mode;
    this.input.setMode(mode);
    this.activeSelectSlot = 0;
    this.screen = 'select';
    this.previewAttackFrames = [PREVIEW_ATTACK_BURST_FRAMES, 0];
    this.rerollSurvivalPreview();
    this.refreshAttractStageState();
    this.syncUi();
  }

  // ---------- Palettes ----------
  private getSlotPaletteChoice(slot: 0 | 1, fighterId: FighterId): PaletteId {
    return resolveFighterPaletteChoice(
      this.progress.getClearCount(fighterId),
      this.selectedPalettes[slot][fighterId],
      this.preferredSlotPalette[slot],
    );
  }

  /** Looks for a pairing: each side's unlocked choice, and never the same look twice in mirrors. */
  private getPalettes(p1: FighterId, p2: FighterId): [PaletteId, PaletteId] {
    if (this.onlineFight) return resolveMatchPalettes(p1, p2, 'default', 'default');
    const p2Picks = !isSoloMode(this.mode);
    const p1Choice = this.getSlotPaletteChoice(0, p1);
    const p2Choice: PaletteId = p2Picks ? this.getSlotPaletteChoice(1, p2) : 'default';
    return resolveMatchPalettes(p1, p2, p1Choice, p2Choice);
  }

  private getMatchPalettes(): [PaletteId, PaletteId] {
    const [f0, f1] = this.state.fighters;
    return this.getPalettes(f0.fighterId, f1.fighterId);
  }

  private applyMatchPalettes(): void {
    const [f0, f1] = this.state.fighters;
    this.renderer.setPalettes(this.getMatchPalettes(), [f0.fighterId, f1.fighterId]);
  }

  private getPortraitSrc = (id: FighterId, palette: PaletteId): string => {
    const baked = palette !== 'default' ? this.renderer.getPortraitDataUrl(id, palette) : null;
    return baked ?? `${import.meta.env.BASE_URL}sprites/${id}/portrait.png?v=${SPRITE_ASSET_VERSION}`;
  };

  private setPalette(slot: 0 | 1, palette: PaletteId): void {
    if (slot === 1 && isSoloMode(this.mode)) return;
    const rival = this.getPreviewOpponent();
    const fighterId = slot === 0 ? this.p1Fighter : rival;
    if (!this.progress.isTierUnlocked(fighterId, palette)) return;

    this.audio.unlock();
    this.audio.playUiSelect();
    this.selectedPalettes[slot][fighterId] = palette;
    this.preferredSlotPalette[slot] = palette;

    // In a mirror match, P2 choosing P1's active tier shifts P1 to a distinct unlocked tier.
    if (slot === 1 && this.p1Fighter === rival) {
      const p1Cur = this.getSlotPaletteChoice(0, this.p1Fighter);
      if (p1Cur === palette) {
        const p1Unlocked = this.progress.getUnlockedTiers(this.p1Fighter);
        const alt =
          p1Unlocked.find((tier) => tier !== palette) ?? (palette === 'default' ? 'ex' : 'default');
        if (this.progress.isTierUnlocked(this.p1Fighter, alt)) {
          this.selectedPalettes[0][this.p1Fighter] = alt;
        }
      }
    }

    this.previewAttackFrames[slot] = PREVIEW_ATTACK_BURST_FRAMES;
    this.applyMatchPalettes();
    this.syncUi();
  }

  private togglePalette(slot: 0 | 1): void {
    if (slot === 1 && isSoloMode(this.mode)) return;
    const id = slot === 0 ? this.p1Fighter : this.p2Fighter;
    const unlocked = this.progress.getUnlockedTiers(id);
    if (unlocked.length <= 1) return;
    const worn = this.getPalettes(this.p1Fighter, this.getPreviewOpponent())[slot];
    const idx = unlocked.indexOf(worn);
    const next = unlocked[(idx + 1) % unlocked.length];
    this.setPalette(slot, next);
  }

  // ---------- Survival ----------
  private rerollSurvivalPreview(): void {
    this.setSurvivalRun(createSurvivalRun(this.p1Fighter, (Date.now() ^ 0x2545f491) >>> 0));
    this.survivalResult = null;
    this.survivalNewRecord = false;
  }

  private setSurvivalRun(run: SurvivalRun): void {
    this.survivalRun = run;
    this.survivalEncounter = getSurvivalEncounter(run);
  }

  private launchNextSurvivalFight(): void {
    if (this.mode !== 'survival' || this.survivalResult !== 'win') return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.survivalResult = null;
    this.survivalEncounter = getSurvivalEncounter(this.survivalRun);
    this.beginFight(true);
  }

  private getSurvivalUiState(): SurvivalUiState | null {
    const inMatch = this.screen === 'playing' || this.screen === 'paused';
    if (this.mode !== 'survival' || !inMatch) return null;
    const run = this.survivalRun;
    const next = getSurvivalEncounter(run);
    const maxHealth = getFighterDef(run.playerId).maxHealth;
    return {
      streak: run.streak,
      best: this.progress.getSurvivalBest(),
      isNewRecord: this.survivalNewRecord,
      result: this.survivalResult,
      nextOpponent: next.opponentId,
      nextIsBossRush: next.isBossRush,
      healthRatio: run.health / maxHealth,
      healRatio: run.lastHeal / maxHealth,
      wave: this.survivalEncounter.wave,
      isBossRush: this.survivalEncounter.isBossRush,
      isFinalBoss: this.survivalEncounter.isFinalBoss,
      // A run that just cleared a cycle already points at the next one
      loop: run.cycle + (this.survivalResult === 'win' && run.index === 0 ? 0 : 1),
    };
  }

  // ---------- Match results ----------
  private isArcadeCleared(): boolean {
    return (
      this.mode === 'arcade' &&
      this.state.phase === 'matchEnd' &&
      this.state.matchWinner === 0 &&
      this.arcadeStage >= this.arcadeLadder.length
    );
  }

  /** Runs once, on the tick an offline match ends. */
  private handleMatchEnd(): void {
    const { matchWinner, fighters, roundWins, frame } = this.state;
    this.winQuote = null;
    if (matchWinner === 0 || matchWinner === 1) {
      const winner = fighters[matchWinner].fighterId;
      const loser = fighters[1 - matchWinner].fighterId;
      this.winQuote = {
        fighterId: winner,
        palette: this.getMatchPalettes()[matchWinner],
        text: pickWinQuote(winner, loser, frame),
      };
    }

    if (this.mode === 'arcade') {
      this.arcadeRun.roundsWon += roundWins[0];
      this.arcadeRun.roundsLost += roundWins[1];
      if (this.isArcadeCleared()) {
        // Saved right away, so leaving before the ending still counts as a clear.
        const timeMs = Math.round((this.arcadeRun.fightFrames * 1000) / FPS);
        this.arcadeClear = { ...this.progress.recordArcadeClear(this.p1Fighter, timeMs), timeMs };
      }
    } else if (this.mode === 'survival') {
      if (matchWinner === 0) {
        // Saved after every win, so leaving mid-run never costs the record.
        this.survivalRun = advanceSurvivalRun(this.survivalRun, fighters[0].health);
        this.survivalResult = 'win';
        const record = this.progress.recordSurvivalStreak(this.survivalRun.streak);
        this.survivalNewRecord ||= record.isNewRecord;
      } else {
        this.survivalResult = 'over';
      }
    }
  }

  private showArcadeEnding(): void {
    const result = this.arcadeClear;
    if (!result) return;
    const id = this.p1Fighter;
    const palette = this.getMatchPalettes()[0];
    const unlockedTier = result.highestNewlyUnlocked;
    this.input.clearAllInputs();
    this.audio.setMusicScene('menu');
    this.ending = new ArcadeEndingScene({
      mount: this.shellEl,
      fighterId: id,
      palette,
      portraitSrc: this.getPortraitSrc(id, palette),
      unlockPortraitSrc: unlockedTier ? this.getPortraitSrc(id, unlockedTier) : undefined,
      exPortraitSrc: this.getPortraitSrc(id, 'ex'),
      ending: ARCADE_ENDINGS[id],
      winQuote: this.winQuote?.text ?? '',
      clearTimeMs: result.timeMs,
      bestTimeMs: result.bestTimeMs,
      isNewBestTime: result.isNewBestTime,
      roundsWon: this.arcadeRun.roundsWon,
      roundsLost: this.arcadeRun.roundsLost,
      stagesCleared: this.arcadeLadder.length,
      clears: result.clears,
      highestNewlyUnlocked: unlockedTier,
      exNewlyUnlocked: result.exNewlyUnlocked,
      onAdvance: () => this.audio.playUiSelect(),
      onPlayAgain: () => this.startMatch(),
      onCharacterSelect: () => this.returnToSelect(),
      onMainMenu: () => this.returnToTitle(),
    });
    this.syncUi();
  }

  /**
   * Arena for the current / upcoming match. Arcade and Survival fight the opponent on
   * their home stage; every other mode respects the Stage Select choice.
   */
  private getMatchStageId(opponentId: FighterId = this.p2Fighter): StageId {
    return isSoloMode(this.mode) ? getArcadeStageForOpponent(opponentId) : this.stageId;
  }

  /** Stage shown live behind Character Select and highlighted on Stage Select. */
  private getSelectPreviewStageId(): StageId {
    return this.getMatchStageId(this.getPreviewOpponent());
  }

  private refreshAttractStageState(): void {
    this.state = createGameState(this.p1Fighter, this.getPreviewOpponent(), {
      skipIntro: true,
      mode: this.mode,
      stageId: this.getSelectPreviewStageId(),
    });
    this.applyMatchPalettes();
    this.renderer.resetTransientVfx();
  }

  private isArcadeFinalBoss(): boolean {
    return (
      this.mode === 'arcade' &&
      this.arcadeStage >= this.arcadeLadder.length &&
      this.p2Fighter === ARCADE_FINAL_BOSS_ID
    );
  }

  private getEffectiveAiDifficulty(): AiDifficulty {
    if (this.mode === 'survival') return this.survivalEncounter.difficulty;
    if (this.isArcadeFinalBoss()) {
      // Final Boss stage intensity bump: Normal -> Master, Easy -> Arcade, Master -> Master
      return this.difficulty === 'easy' ? 'normal' : 'hard';
    }
    return this.difficulty;
  }

  private canAdvanceArcadeStage(): boolean {
    return (
      this.mode === 'arcade' &&
      this.state.phase === 'matchEnd' &&
      this.state.matchWinner === 0 &&
      this.arcadeStage < this.arcadeLadder.length
    );
  }

  private buildUiSnapshot(): UiConfigSnapshot {
    const showMatchEnd =
      !this.onlineFight &&
      this.screen === 'playing' &&
      !this.travel &&
      !this.splash &&
      !this.isArcadeCleared() &&
      !this.showMoveList &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;

    const previewLadder = buildArcadeLadder(this.p1Fighter);
    const totalStages = this.arcadeLadder.length;
    const isFinalBossStage = this.isArcadeFinalBoss();
    const canAdvanceArcade = showMatchEnd && this.canAdvanceArcadeStage();
    const isNextStageFinalBoss = canAdvanceArcade && this.arcadeStage + 1 === totalStages;

    let matchEndTitle = 'MATCH COMPLETE';
    let matchEndSubtitle = 'READY FOR ANOTHER ROUND?';
    if (this.state.matchWinner === 0 || this.state.matchWinner === 1) {
      const w = this.state.fighters[this.state.matchWinner];
      const def = getFighterDef(w.fighterId);
      const who =
        this.state.matchWinner === 0
          ? 'PLAYER 1'
          : this.mode === 'local2p'
            ? 'PLAYER 2'
            : isFinalBossStage
              ? 'FINAL BOSS'
              : 'CPU';
      if (this.survivalResult === 'win') {
        const cleared = this.survivalEncounter.isFinalBoss;
        matchEndTitle = cleared ? 'BOSS RUSH CLEAR!' : `${def.name} SURVIVES!`;
        matchEndSubtitle = cleared
          ? 'THE GAUNTLET STARTS OVER, AND IT HITS HARDER'
          : `${getFighterDef(this.p2Fighter).name} IS DOWN`;
      } else if (this.survivalResult === 'over') {
        matchEndTitle = 'RUN OVER';
        matchEndSubtitle = `${def.name} ENDS THE RUN`;
      } else if (isNextStageFinalBoss) {
        matchEndTitle = `STAGE ${this.arcadeStage} CLEAR!`;
        matchEndSubtitle = `WARNING: FINAL BOSS KUROGANE AWAITS (STAGE ${totalStages}/${totalStages})`;
      } else if (canAdvanceArcade) {
        matchEndTitle = `STAGE ${this.arcadeStage} CLEAR!`;
        matchEndSubtitle = `${def.name} ADVANCES TO STAGE ${this.arcadeStage + 1}/${totalStages}`;
      } else {
        matchEndTitle = `${def.name} WINS!`;
        matchEndSubtitle = `${who} TAKES THE MATCH (${this.state.roundWins[0]} - ${this.state.roundWins[1]})`;
      }
    } else if (this.survivalResult === 'over') {
      matchEndTitle = 'RUN OVER';
      matchEndSubtitle = 'A DRAW ENDS THE RUN';
    }

    const cleared = this.progress.getClearedFighters();
    const clearCounts = this.progress.getClearCounts();
    const bestClearTimes: UiConfigSnapshot['bestClearTimes'] = {};
    for (const id of cleared) {
      const record = this.progress.getClear(id);
      if (record) bestClearTimes[id] = formatClearTime(record.bestTimeMs);
    }

    return {
      screen: this.screen,
      mode: this.mode,
      palettes:
        this.screen === 'select'
          ? this.getPalettes(this.p1Fighter, this.getPreviewOpponent())
          : this.getMatchPalettes(),
      clearedFighters: cleared,
      clearCounts,
      bestClearTimes,
      portraitSrc: this.getPortraitSrc,
      winQuote: this.winQuote,
      survivalBest: this.progress.getSurvivalBest(),
      survival: this.getSurvivalUiState(),
      onlineTags: this.onlineFight?.tags,
      difficulty: this.difficulty,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter,
      activeSelectSlot: this.activeSelectSlot,
      arcadePreviewOpponent: this.getPreviewOpponent(),
      arcadeLadderCount: previewLadder.length,
      stageId:
        this.screen === 'playing' || this.screen === 'paused'
          ? this.state.stageId
          : this.getSelectPreviewStageId(),
      stageLocked: isSoloMode(this.mode),
      arcadeStage: this.arcadeStage,
      arcadeTotalStages: totalStages,
      isFinalBossStage,
      isNextStageFinalBoss,
      canAdvanceArcade,
      preloadReady: this.preloadReady,
      preloadLoaded: this.preloadLoaded,
      preloadTotal: this.preloadTotal,
      layout: this.input.getLayout(),
      sfxEnabled: this.audio.isSfxEnabled(),
      bgmEnabled: this.audio.isBgmEnabled(),
      touchUiEnabled: this.input.isTouchUiEnabled(),
      controlsCollapsed: this.controlsCollapsed,
      gamepadConnectedCount: this.input.getConnectedGamepadCount(),
      debugHitboxes: this.debugHitboxes,
      dummyGuardEnabled: this.dummyGuardEnabled,
      showMoveList: this.showMoveList,
      moveListTab: this.moveListTab,
      moveListFighter: this.moveListFighter,
      showMatchEndModal: showMatchEnd,
      matchEndTitle,
      matchEndSubtitle,
    };
  }

  private syncUi(): void {
    if (!this.input || !this.hud) return;
    const inMatch = this.screen === 'playing' || this.screen === 'paused';
    this.audio.setMusicScene(
      inMatch && !this.ending ? getStageMusicTrack(this.state.stageId) : 'menu',
    );
    const snap = this.buildUiSnapshot();
    this.input.setGameplayTouchVisible(
      this.screen === 'playing' &&
        !this.splash &&
        !this.ending &&
        !this.showMoveList &&
        !snap.showMatchEndModal,
    );
    this.hud.syncOverlaysAndControls(snap);
    this.hud.updateFightHud(this.state, snap);
    this.renderLivePreviews();
  }

  public setStage(stageId: StageId): void {
    // Arcade and Survival stages are locked to each rival's home arena
    if (isSoloMode(this.mode)) return;
    this.stageId = stageId;
    this.state.stageId = stageId;
    this.renderer.resetTransientVfx();
  }

  /** Cycles the Stage Select choice through all 10 stages (keyboard / gamepad). */
  private cycleStage(delta: number): void {
    if (this.screen !== 'select' || this.showMoveList) return;
    this.audio.unlock();
    if (isSoloMode(this.mode)) {
      return;
    }
    this.audio.playUiSelect();
    this.setStage(cycleStageId(this.stageId, delta));
    this.syncUi();
  }

  private startMatch(): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    if (this.mode === 'arcade') {
      this.arcadeLadder = buildArcadeLadder(this.p1Fighter);
      this.arcadeStage = 1;
      this.arcadeRun = { fightFrames: 0, roundsWon: 0, roundsLost: 0 };
      this.p2Fighter = this.arcadeLadder[0];
    }
    this.beginFight(this.mode !== 'training');
  }

  /** Sets up the current pairing and starts it, after the VS splash when asked for. */
  private beginFight(withSplash: boolean): void {
    this.cancelScenes();
    this.audio.resetClutch();
    this.audio.startBgm();

    const isTraining = this.mode === 'training';
    const isSurvival = this.mode === 'survival';
    if (isSurvival) this.p2Fighter = this.survivalEncounter.opponentId;

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.winQuote = null;
    this.input.setMode(this.mode);
    this.input.clearAllInputs();

    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: isTraining,
      mode: this.mode,
      stageId: this.getMatchStageId(),
      debugHitboxes: isTraining ? this.debugHitboxes : false,
      trainingConfig: {
        dummyGuard: this.dummyGuardEnabled ? 'always' : 'off',
        autoRegenHp: true,
        autoRegenMeter: true,
        showHitboxes: isTraining ? this.debugHitboxes : false,
      },
      ...(isSurvival && {
        roundsToWin: 1,
        p1Health: this.survivalRun.health,
        p2HealthScale: this.survivalEncounter.healthScale,
      }),
    });
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ 0x9e3779b9) >>> 0,
    );
    this.applyMatchPalettes();
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    if (withSplash) this.mountSplash();
    else if (!isTraining) this.audio.playAnnouncerRound(this.state);
    this.syncUi();
    this.scheduleViewportAspectSync();
  }

  private mountSplash(): void {
    const [p1Palette, p2Palette] = this.getMatchPalettes();
    const isBoss = this.isArcadeFinalBoss() || (this.mode === 'survival' && this.survivalEncounter.isBossRush);
    const wave = this.survivalEncounter.isBossRush ? 'BOSS RUSH' : `WAVE ${this.survivalEncounter.wave}`;
    const splash = new VsSplash({
      mount: this.shellEl,
      p1: {
        fighterId: this.p1Fighter,
        palette: p1Palette,
        tag: this.mode === 'local2p' ? 'PLAYER 1' : 'YOU',
        portraitSrc: this.getPortraitSrc(this.p1Fighter, p1Palette),
        clears: this.progress.getClearCount(this.p1Fighter),
      },
      p2: {
        fighterId: this.p2Fighter,
        palette: p2Palette,
        tag: isBoss ? 'BOSS' : this.mode === 'local2p' ? 'PLAYER 2' : 'CPU',
        portraitSrc: this.getPortraitSrc(this.p2Fighter, p2Palette),
        clears: this.mode === 'local2p' ? this.progress.getClearCount(this.p2Fighter) : 0,
      },
      stageId: this.state.stageId,
      matchLabel:
        this.mode === 'arcade'
          ? `ARCADE · STAGE ${this.arcadeStage}/${this.arcadeLadder.length}`
          : this.mode === 'survival'
            ? `SURVIVAL · ${wave} · FIGHT ${this.survivalRun.streak + 1}`
            : undefined,
      onDone: () => {
        if (this.splash !== splash) return;
        this.splash = null;
        this.input.clearAllInputs();
        this.audio.playAnnouncerRound(this.state);
        this.syncUi();
      },
    });
    this.splash = splash;
  }

  /** Win-screen NEXT STAGE: plays the map travel cutscene, which then starts the next fight. */
  private advanceArcadeStage(): void {
    if (this.travel || !this.canAdvanceArcadeStage()) return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.input.clearAllInputs();
    this.mountTravel(this.arcadeStage + 1, () => this.launchNextArcadeFight());
    this.syncUi();
  }

  private mountTravel(fight: number, onDone: () => void, freeze?: number): void {
    this.cancelScenes();
    const scene = new ArcadeMapScene({
      playerId: this.p1Fighter,
      ladder: this.arcadeLadder,
      fight,
      freeze,
      onDepart: () => {
        this.audio.playDash(false);
        this.audio.playKickWhoosh(true);
      },
      onArrive: () => {
        this.audio.playLandThud();
        this.audio.playExBurst();
      },
      onDone: () => {
        if (this.travel !== scene) return;
        this.travel = null;
        onDone();
      },
    });
    this.travel = scene;
  }

  /** Removes any full-screen scene without running its follow-up. */
  private cancelScenes(): void {
    this.travel?.dispose();
    this.splash?.dispose();
    this.ending?.dispose();
    this.travel = null;
    this.splash = null;
    this.ending = null;
  }

  private launchNextArcadeFight(): void {
    if (this.mode !== 'arcade' || !this.canAdvanceArcadeStage()) return;
    this.arcadeStage += 1;
    this.p2Fighter = this.arcadeLadder[this.arcadeStage - 1];
    this.beginFight(true);
  }

  /** Plays the same pairing again right away. Survival has no second tries, so it starts a new run. */
  private rematchCurrent(): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    if (this.mode === 'survival') this.rerollSurvivalPreview();
    this.beginFight(this.mode === 'survival');
  }

  private returnToSelect(): void {
    this.leaveMatch('select');
  }

  private returnToTitle(): void {
    this.leaveMatch('title');
  }

  private leaveMatch(screen: 'select' | 'title'): void {
    this.cancelScenes();
    this.audio.unlock();
    this.audio.playUiSelect();
    this.audio.resetClutch();
    this.audio.setMusicScene('menu');
    this.rerollSurvivalPreview();
    this.winQuote = null;
    this.menuFocusIndex = 0;

    this.screen = screen;
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.clearAllInputs();
    this.refreshAttractStageState();
    this.hud.resetDrainBars();
    this.syncUi();
  }

  private openMoveList(player?: 0 | 1): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    if (!this.showMoveList) {
      this.moveListReturnScreen = this.screen;
    }
    if (this.screen === 'playing') {
      this.screen = 'paused';
    }
    this.moveListTab = player ?? 0;
    const p2Shown =
      this.screen === 'select' ? this.getPreviewOpponent() : this.p2Fighter;
    this.moveListFighter = this.moveListTab === 0 ? this.p1Fighter : p2Shown;
    this.showMoveList = true;
    this.input.clearAllInputs();
    this.syncUi();
  }

  private closeMoveList(): void {
    if (!this.showMoveList) return;
    this.audio.playUiSelect();
    this.showMoveList = false;
    this.screen = this.moveListReturnScreen;
    this.input.clearAllInputs();
    this.syncUi();
  }


  private getGamepadFocusableButtons(): HTMLElement[] {
    const overlay = document.getElementById('overlay-layer');
    if (!overlay) return [];
    if (this.showMoveList) {
      return Array.from(overlay.querySelectorAll<HTMLElement>('[data-ml-fighter], [data-ml-tab]'));
    }
    if (this.screen === 'title') {
      return Array.from(overlay.querySelectorAll<HTMLElement>('.splash-mode-btn'));
    }
    if (this.screen === 'select') {
      return Array.from(overlay.querySelectorAll<HTMLElement>('[data-cs-fighter]'));
    }
    if (this.screen === 'paused' || (this.screen === 'playing' && this.state.phase === 'matchEnd' && this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES)) {
      return Array.from(overlay.querySelectorAll<HTMLElement>('.modal-btn'));
    }
    return [];
  }

  private applyGamepadFocus(): void {
    const overlay = document.getElementById('overlay-layer');
    if (!overlay) return;
    overlay.querySelectorAll('.gp-focused').forEach((el) => el.classList.remove('gp-focused'));
    const items = this.getGamepadFocusableButtons();
    if (items.length === 0) return;
    this.menuFocusIndex = ((this.menuFocusIndex % items.length) + items.length) % items.length;
    const target = items[this.menuFocusIndex];
    target.classList.add('gp-focused');
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  private handleGamepadMenuAction(action: GamepadMenuAction): boolean {
    if (this.onlineHub) {
      if (action === 'start' && this.onlineFight) this.onlineFight.onEscape();
      return true;
    }
    if (this.ending) {
      if (action === 'confirm' || action === 'start') this.ending.advance();
      else if (action === 'back') this.returnToSelect();
      else if (action === 'left' || action === 'up') this.ending.moveFocus(-1);
      else if (action === 'right' || action === 'down') this.ending.moveFocus(1);
      return true;
    }
    const skippable = this.travel ?? this.splash;
    if (skippable) {
      if (action === 'confirm' || action === 'start') skippable.skip();
      else if (action === 'back') this.returnToSelect();
      return true;
    }
    const isMatchEndModal =
      this.screen === 'playing' &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;

    // Active fighting gameplay: let combat input and Start pause handler run
    if (this.screen === 'playing' && !this.showMoveList && !isMatchEndModal) {
      return false;
    }

    // Move List overlay
    if (this.showMoveList) {
      if (action === 'back' || action === 'start') {
        this.closeMoveList();
        return true;
      }
      const scrollEl = document.querySelector<HTMLElement>('.movelist-scroll');
      if (action === 'down' && scrollEl) {
        scrollEl.scrollBy({ top: 96, behavior: 'smooth' });
        return true;
      }
      if (action === 'up' && scrollEl) {
        scrollEl.scrollBy({ top: -96, behavior: 'smooth' });
        return true;
      }
      if (action === 'left' || action === 'right' || action === 'lb' || action === 'rb') {
        const fighterBtns = Array.from(document.querySelectorAll<HTMLElement>('[data-ml-fighter]'));
        if (fighterBtns.length > 0) {
          const curIdx = Math.max(
            0,
            fighterBtns.findIndex((b) => b.classList.contains('active')),
          );
          const delta = action === 'left' || action === 'lb' ? -1 : 1;
          const nextIdx = (curIdx + delta + fighterBtns.length) % fighterBtns.length;
          fighterBtns[nextIdx]?.click();
        }
        return true;
      }
      return true;
    }

    // Title Screen
    if (this.screen === 'title') {
      if (!this.preloadReady) return true;
      const items = this.getGamepadFocusableButtons();
      if (items.length === 0) return true;
      if (action === 'left') {
        this.menuFocusIndex = (this.menuFocusIndex - 1 + items.length) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'right') {
        this.menuFocusIndex = (this.menuFocusIndex + 1) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'up' || action === 'down') {
        const rowStride = items.length >= 10 ? 5 : 1;
        const delta = action === 'up' ? -rowStride : rowStride;
        this.menuFocusIndex = (this.menuFocusIndex + delta + items.length) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'confirm' || action === 'start') {
        const idx = ((this.menuFocusIndex % items.length) + items.length) % items.length;
        items[idx]?.click();
        this.menuFocusIndex = 0;
        requestAnimationFrame(() => this.applyGamepadFocus());
        return true;
      }
      return true;
    }

    // Character Select Screen
    if (this.screen === 'select') {
      if (action === 'back') {
        this.audio.playUiSelect();
        this.screen = 'title';
        this.menuFocusIndex = 0;
        this.syncUi();
        requestAnimationFrame(() => this.applyGamepadFocus());
        return true;
      }
      if (action === 'lb' || action === 'rb') {
        this.cycleStage(action === 'lb' ? -1 : 1);
        requestAnimationFrame(() => this.applyGamepadFocus());
        return true;
      }
      if (action === 'start') {
        this.startMatch();
        return true;
      }
      const items = this.getGamepadFocusableButtons();
      if (items.length === 0) return true;
      if (action === 'left') {
        this.menuFocusIndex = (this.menuFocusIndex - 1 + items.length) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'right') {
        this.menuFocusIndex = (this.menuFocusIndex + 1) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'up' || action === 'down') {
        const rowStride = items.length >= 10 ? 5 : 1;
        const delta = action === 'up' ? -rowStride : rowStride;
        this.menuFocusIndex = (this.menuFocusIndex + delta + items.length) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'confirm') {
        const idx = ((this.menuFocusIndex % items.length) + items.length) % items.length;
        const card = items[idx];
        const fighterId = card?.dataset.csFighter as FighterId | undefined;
        const currentPicked =
          this.activeSelectSlot === 0 ? this.p1Fighter : this.p2Fighter;
        if (fighterId && fighterId === currentPicked) {
          // Pressing A again on already-selected fighter advances slot or starts match
          if (!isSoloMode(this.mode) && this.activeSelectSlot === 0) {
            this.activeSelectSlot = 1;
            this.audio.playUiConfirm();
            this.syncUi();
            requestAnimationFrame(() => this.applyGamepadFocus());
          } else {
            this.startMatch();
          }
        } else {
          card?.click();
          requestAnimationFrame(() => this.applyGamepadFocus());
        }
        return true;
      }
      return true;
    }

    // Pause Menu & Post-Match Modal
    if (this.screen === 'paused' || isMatchEndModal) {
      const items = this.getGamepadFocusableButtons();
      if (action === 'back') {
        if (this.screen === 'paused') {
          this.resumeMatch();
        } else {
          this.returnToSelect();
        }
        return true;
      }
      if (action === 'start') {
        if (this.screen === 'paused') {
          this.resumeMatch();
        } else if (items.length > 0) {
          items[0]?.click();
        }
        return true;
      }
      if (items.length === 0) return true;
      if (action === 'up' || action === 'left') {
        this.menuFocusIndex = (this.menuFocusIndex - 1 + items.length) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'down' || action === 'right') {
        this.menuFocusIndex = (this.menuFocusIndex + 1) % items.length;
        this.audio.playUiSelect();
        this.applyGamepadFocus();
        return true;
      }
      if (action === 'confirm') {
        const idx = ((this.menuFocusIndex % items.length) + items.length) % items.length;
        items[idx]?.click();
        this.menuFocusIndex = 0;
        return true;
      }
      return true;
    }

    return false;
  }

  // ---------- Online multiplayer (lazy) ----------
  private openOnline(): void {
    if (!this.preloadReady || this.onlineHub) return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.input.clearAllInputs();
    this.onlineHub = { dispose: () => {} }; // reserve while the chunk loads
    import('./multiplayer')
      .then((mod) => {
        if (!this.onlineHub) return;
        this.onlineHub = mod.openOnline(this.createOnlineHost());
      })
      .catch(() => {
        this.onlineHub = null;
        this.showOnlineLoadError();
      });
  }

  private showOnlineLoadError(): void {
    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'position:absolute;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(4,6,14,.94);color:#f4f7ff;font:700 clamp(18px,3.4vw,26px) Impact,sans-serif;letter-spacing:.06em;text-align:center;padding:24px';
    box.innerHTML = '<div>ONLINE IS UNAVAILABLE RIGHT NOW</div><div style="font:600 clamp(14px,2.6vw,18px) sans-serif;color:#9aa7c7">Offline modes still work.</div>';
    const btn = document.createElement('button');
    btn.textContent = 'BACK TO MENU';
    btn.style.cssText =
      'font:700 clamp(16px,3vw,22px) Impact,sans-serif;padding:12px 28px;border-radius:10px;border:2px solid #00e5ff;background:#0b1430;color:#fff;cursor:pointer';
    btn.addEventListener('click', () => box.remove());
    box.appendChild(btn);
    this.shellEl.appendChild(box);
  }

  private createOnlineHost(): OnlineHost {
    return {
      root: this.shellEl,
      audio: this.audio,
      sampleLocalInput: () => this.input.samplePlayer1(),
      beginFight: (cfg) => {
        this.audio.unlock();
        this.audio.resetClutch();
        this.audio.startBgm();
        this.onlineFight = cfg;
        this.state = cfg.state;
        this.stageId = cfg.state.stageId;
        this.mode = 'vsCpu';
        this.input.setMode('vsCpu');
        this.input.clearAllInputs();
        this.showMoveList = false;
        this.matchEndFrames = 0;
        this.screen = 'playing';
        this.shellEl.classList.add('online-fight');
        this.applyMatchPalettes();
        this.renderer.resetTransientVfx();
        this.hud.resetDrainBars();
        this.audio.playAnnouncerRound(this.state);
        this.syncUi();
        this.scheduleViewportAspectSync();
      },
      stepWith: (inputs) => this.advance(inputs, this.onlineFight?.slot ?? 0),
      endFight: () => this.endOnlineFight(),
      exit: () => {
        this.endOnlineFight();
        this.onlineHub = null;
        this.syncUi();
      },
    };
  }

  private endOnlineFight(): void {
    if (!this.onlineFight) return;
    this.onlineFight = null;
    this.shellEl.classList.remove('online-fight');
    this.input.clearAllInputs();
    this.audio.resetClutch();
    this.audio.setMusicScene('menu');
    this.mode = 'arcade';
    this.input.setMode('arcade');
    this.screen = 'title';
    this.matchEndFrames = 0;
    this.refreshAttractStageState();
    this.hud.resetDrainBars();
    this.syncUi();
  }

  private handlePauseToggle(): void {
    if (this.onlineFight) {
      this.onlineFight.onEscape();
      return;
    }
    if (this.onlineHub) return;
    if (this.travel || this.splash || this.ending) return;
    if (this.showMoveList) {
      this.closeMoveList();
      return;
    }
    if (this.screen === 'playing' && this.state.phase !== 'matchEnd') {
      this.audio.playUiSelect();
      this.screen = 'paused';
      this.input.clearAllInputs();
      this.syncUi();
    } else if (this.screen === 'paused') {
      this.resumeMatch();
    }
  }

  private resumeMatch(): void {
    if (this.screen !== 'paused') return;
    this.audio.playUiSelect();
    this.showMoveList = false;
    this.screen = 'playing';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private stepSimulation(): void {
    if (this.travel || this.splash || this.ending) return;
    if (this.screen === 'title' || this.screen === 'select') {
      this.previewFrame += 1;
      if (this.previewAttackFrames[0] > 0) this.previewAttackFrames[0] -= 1;
      if (this.previewAttackFrames[1] > 0) this.previewAttackFrames[1] -= 1;
      // Gentle idle animation on live stage behind Title/Character Select
      for (const f of this.state.fighters) {
        f.stateFrame += 1;
      }
      this.renderer.ingestSimulationTick(this.state);
      return;
    }

    if (this.onlineFight && this.screen === 'playing') {
      this.onlineFight.tick();
      return;
    }

    if (this.screen === 'paused' || this.showMoveList) {
      return;
    }

    const p1Input = this.input.samplePlayer1();
    const p2Input =
      this.mode === 'local2p'
        ? this.input.samplePlayer2()
        : this.state.phase === 'fighting'
          ? computeAiInput(this.state, 1, this.aiState)
          : createEmptyInput();

    this.advance([p1Input, p2Input]);
  }

  /** One engine step plus audio / haptics / render hooks (shared by offline and online fights). */
  private advance(inputs: [InputState, InputState], superSlot: 0 | 1 = 0): void {
    const prevAudio = this.audio.captureSnapshot(this.state);
    const prevCombo0 = this.state.fighters[0].comboCount;
    const prevCombo1 = this.state.fighters[1].comboCount;
    const prevPhase = this.state.phase;
    stepGame(this.state, inputs);
    this.audio.handleStepEvents(prevAudio, this.state);
    pulseCombatHaptics({
      prevCombo0,
      prevCombo1,
      combo0: this.state.fighters[0].comboCount,
      combo1: this.state.fighters[1].comboCount,
      prevPhase,
      phase: this.state.phase,
    });
    this.renderer.ingestSimulationTick(this.state);

    // Show / glow the contextual touch SUPER button only while P1 meter is full
    this.input.setSuperReady(this.state.fighters[superSlot].superMeter >= MAX_SUPER_METER);

    if (this.mode === 'arcade' && prevPhase === 'fighting') this.arcadeRun.fightFrames += 1;

    if (this.state.phase === 'matchEnd') {
      if (prevPhase !== 'matchEnd' && !this.onlineFight) this.handleMatchEnd();
      this.matchEndFrames += 1;
      if (this.matchEndFrames === ENDING_DELAY_FRAMES && !this.onlineFight && this.isArcadeCleared()) {
        this.showArcadeEnding();
        return;
      }
      if (this.matchEndFrames === MATCH_END_MODAL_DELAY_FRAMES) {
        this.syncUi();
      }
    }
  }

  /** Stretches time around a KO. Online matches keep real time so both players stay in step. */
  private getTimeScale(): number {
    if (this.onlineFight || this.screen !== 'playing' || prefersReducedMotion()) return 1;
    return koTimeScale(koFrame(this.state));
  }

  private loop = (timestamp: number): void => {
    // Poll Bluetooth/USB Gamepads every animation frame (even when paused/on title)
    this.input.pollGamepads();

    if (this.lastTimestamp === 0) {
      this.lastTimestamp = timestamp;
    }
    const delta = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, timestamp - this.lastTimestamp));
    this.lastTimestamp = timestamp;
    this.accumulatorMs += delta * this.getTimeScale();

    let steps = 0;
    while (this.accumulatorMs >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      this.stepSimulation();
      this.accumulatorMs -= STEP_MS;
      steps += 1;
    }
    if (steps === MAX_STEPS_PER_FRAME && this.accumulatorMs > STEP_MS) {
      this.accumulatorMs = 0;
    }

    // Render crisp Canvas + update live HUD bars or live preview canvases
    const matchEndModalVisible =
      !this.isArcadeCleared() &&
      this.screen === 'playing' &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;
    this.renderer.render(this.state, {
      suppressMatchEndBanner: matchEndModalVisible,
    });
    if (this.screen === 'playing') {
      this.hud.updateFightHud(this.state, this.buildUiSnapshot());
    } else if (this.screen === 'title' || this.screen === 'select') {
      this.renderLivePreviews();
    }

    requestAnimationFrame(this.loop);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  installZoomLock();
  new NeonBreakerApp();
});
