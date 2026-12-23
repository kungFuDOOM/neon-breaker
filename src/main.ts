import './style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './engine/ai';
import { SPRITE_ASSET_VERSION } from './engine/assetVersion';
import { ArcadeAudio } from './engine/audio';
import type { FightConfig, OnlineHost } from './multiplayer/host';
import { pulseCombatHaptics, pulseHaptic } from './engine/haptics';
import { installZoomLock } from './engine/zoomLock';
import { createGameState, getArcadeStageForOpponent, rematch, stepGame } from './engine/combat';
import {
  ARCADE_FINAL_BOSS_ID,
  buildArcadeLadder,
  getFighterDef,
  ROSTER_ORDER,
} from './engine/fighters';
import { GameMode, GamepadMenuAction, InputManager } from './engine/input';
import { ArcadeRenderer } from './engine/renderer';
import { getTitlePair, getTitleStageForPair, TITLE_ROTATION_INTERVAL_MS } from './engine/titleRotation';
import { TitleBackdrop } from './ui/titleBackdrop';
import { cycleStageId, getStageDef, STAGE_LIST } from './engine/stages';
import {
  createEmptyInput,
  FighterId,
  FPS,
  GameState,
  InputState,
  MAX_SUPER_METER,
  StageId,
} from './engine/types';
import { ArcadeMapScene } from './ui/arcadeMapScene';
import { ArcadeHud, ScreenMode, UiConfigSnapshot } from './ui/hud';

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
        this.audio.unlock();
        this.audio.playUiConfirm();
        pulseHaptic('select');
        this.mode = m;
        this.input.setMode(m);
        this.activeSelectSlot = 0;
        this.screen = 'select';
        this.previewAttackFrames = [PREVIEW_ATTACK_BURST_FRAMES, 0];
        this.refreshAttractStageState();
        this.syncUi();
      },
      onOpenOnline: () => this.openOnline(),
      onBackToTitle: () => {
        this.cancelTravel();
        this.audio.unlock();
        this.audio.playUiSelect();
        this.screen = 'title';
        this.showMoveList = false;
        this.syncUi();
      },
      onSelectMode: (m) => {
        this.cancelTravel();
        this.audio.unlock();
        this.audio.playUiSelect();
        this.mode = m;
        this.input.setMode(m);
        if (m === 'arcade') {
          this.activeSelectSlot = 0;
        }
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
        if (this.mode === 'arcade') return;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.activeSelectSlot = slot;
        this.syncUi();
      },
      onSelectFighter: (player, id) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        const targetSlot: 0 | 1 = this.mode === 'arcade' ? 0 : player;
        if (targetSlot === 0) {
          this.p1Fighter = id;
          this.arcadeLadder = buildArcadeLadder(id);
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
        const slot: 0 | 1 = this.mode === 'arcade' ? 0 : this.activeSelectSlot;
        const current = slot === 0 ? this.p1Fighter : this.p2Fighter;
        const candidates = ROSTER_ORDER.filter((id) => id !== current);
        const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? ROSTER_ORDER[0];
        if (slot === 0) {
          this.p1Fighter = pick;
          this.arcadeLadder = buildArcadeLadder(pick);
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
          this.screen === 'select' && this.mode === 'arcade'
            ? this.getArcadePreviewOpponent()
            : this.p2Fighter;
        this.moveListFighter = player === 0 ? this.p1Fighter : p2Shown;
        this.syncUi();
      },
      onSelectMoveListFighter: (fighterId) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.moveListFighter = fighterId;
        const p2Shown =
          this.screen === 'select' && this.mode === 'arcade'
            ? this.getArcadePreviewOpponent()
            : this.p2Fighter;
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
      if (this.travel) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          this.travel.skip();
        } else if (e.code === 'Escape') {
          e.preventDefault();
          this.returnToSelect();
        }
        return;
      }
      if (this.showMoveList || this.onlineHub) return;
      if (this.screen === 'title' && this.preloadReady && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.mode = 'arcade';
        this.input.setMode('arcade');
        this.activeSelectSlot = 0;
        this.screen = 'select';
        this.previewAttackFrames = [PREVIEW_ATTACK_BURST_FRAMES, 0];
        this.refreshAttractStageState();
        this.syncUi();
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
        } else {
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
  ): void {
    if (!canvas) return;
    const v3 = this.getV3Renderer();
    if (typeof v3.renderFighterPreview === 'function') {
      v3.renderFighterPreview(canvas, fighterId, facing, frame, anim);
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

    ctx.save();
    if (facing === -1) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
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

      const rivalId =
        this.mode === 'arcade' ? this.getArcadePreviewOpponent() : this.p2Fighter;
      const p2Attacking = this.previewAttackFrames[1] > 0;
      const p2Anim: 'idle' | 'attack' = p2Attacking ? 'attack' : 'idle';
      const p2Frame = p2Attacking
        ? PREVIEW_ATTACK_BURST_FRAMES - this.previewAttackFrames[1]
        : this.previewFrame + 12;

      this.drawFighterPreview(refs.p1, this.p1Fighter, 1, p1Frame, p1Anim);
      this.drawFighterPreview(refs.p2, rivalId, -1, p2Frame, p2Anim);
    }
  }

  private getArcadePreviewOpponent(): FighterId {
    const ladder = buildArcadeLadder(this.p1Fighter);
    return ladder[0] ?? 'yumi';
  }

  /**
   * Arena for the current / upcoming match. Arcade always fights the opponent on
   * their home stage; every other mode respects the Stage Select choice.
   */
  private getMatchStageId(opponentId: FighterId = this.p2Fighter): StageId {
    return this.mode === 'arcade' ? getArcadeStageForOpponent(opponentId) : this.stageId;
  }

  /** Stage shown live behind Character Select and highlighted on Stage Select. */
  private getSelectPreviewStageId(): StageId {
    return this.mode === 'arcade'
      ? getArcadeStageForOpponent(this.getArcadePreviewOpponent())
      : this.stageId;
  }

  private refreshAttractStageState(): void {
    const shownRival =
      this.mode === 'arcade' ? this.getArcadePreviewOpponent() : this.p2Fighter;
    this.state = createGameState(this.p1Fighter, shownRival, {
      skipIntro: true,
      mode: this.mode,
      stageId: this.getSelectPreviewStageId(),
    });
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
      if (
        this.mode === 'arcade' &&
        this.state.matchWinner === 0 &&
        this.arcadeStage >= totalStages
      ) {
        matchEndTitle = 'ARCADE CLEAR!';
        matchEndSubtitle = `${def.name} DEFEATED KUROGANE · ALL ${totalStages} STAGES CLEARED (${this.state.roundWins[0]} - ${this.state.roundWins[1]})`;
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
    }

    return {
      screen: this.screen,
      mode: this.mode,
      onlineTags: this.onlineFight?.tags,
      difficulty: this.difficulty,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter,
      activeSelectSlot: this.activeSelectSlot,
      arcadePreviewOpponent: previewLadder[0] ?? 'yumi',
      arcadeLadderCount: previewLadder.length,
      stageId:
        this.screen === 'playing' || this.screen === 'paused'
          ? this.state.stageId
          : this.getSelectPreviewStageId(),
      stageLocked: this.mode === 'arcade',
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
    this.audio.setMusicScene(inMatch ? getStageDef(this.state.stageId).musicTrack : 'menu');
    const snap = this.buildUiSnapshot();
    this.input.setGameplayTouchVisible(
      this.screen === 'playing' && !this.showMoveList && !snap.showMatchEndModal,
    );
    this.hud.syncOverlaysAndControls(snap);
    this.hud.updateFightHud(this.state, snap);
    this.renderLivePreviews();
  }

  public setStage(stageId: StageId): void {
    // Arcade stages are locked to each rival's home arena
    if (this.mode === 'arcade') return;
    this.stageId = stageId;
    this.state.stageId = stageId;
    this.renderer.resetTransientVfx();
  }

  /** Cycles the Stage Select choice through all 10 stages (keyboard / gamepad). */
  private cycleStage(delta: number): void {
    if (this.screen !== 'select' || this.showMoveList) return;
    this.audio.unlock();
    if (this.mode === 'arcade') {
      return;
    }
    this.audio.playUiSelect();
    this.setStage(cycleStageId(this.stageId, delta));
    this.syncUi();
  }

  private startMatch(): void {
    this.cancelTravel();
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.audio.resetClutch();
    this.audio.startBgm();

    if (this.mode === 'arcade') {
      this.arcadeLadder = buildArcadeLadder(this.p1Fighter);
      this.arcadeStage = 1;
      this.p2Fighter = this.arcadeLadder[0];
    }

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.setMode(this.mode);
    this.input.clearAllInputs();

    const isTraining = this.mode === 'training';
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
    });
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ 0x9e3779b9) >>> 0,
    );
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    if (!isTraining) {
      this.audio.playAnnouncerRound(this.state);
    }
    this.syncUi();
    this.scheduleViewportAspectSync();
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
    this.cancelTravel();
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

  private cancelTravel(): void {
    const t = this.travel;
    this.travel = null;
    t?.dispose();
  }

  private launchNextArcadeFight(): void {
    if (this.mode !== 'arcade' || !this.canAdvanceArcadeStage()) return;
    this.audio.resetClutch();
    this.audio.startBgm();

    this.arcadeStage += 1;
    const nextOpponent =
      this.arcadeLadder[Math.min(this.arcadeStage - 1, this.arcadeLadder.length - 1)];
    this.p2Fighter = nextOpponent;
    // Every ladder fight takes place on the opponent's home stage (KUROGANE -> CRIMSON CITADEL)
    const arcadeStageId = getArcadeStageForOpponent(nextOpponent);

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.clearAllInputs();

    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: false,
      mode: 'arcade',
      stageId: arcadeStageId,
    });
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ (this.arcadeStage * 0x27d4eb2d)) >>> 0,
    );
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    this.audio.playAnnouncerRound(this.state);
    this.syncUi();
  }

  private rematchCurrent(): void {
    this.cancelTravel();
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.audio.resetClutch();
    this.audio.startBgm();

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.clearAllInputs();

    const isTraining = this.mode === 'training';
    rematch(this.state, this.p1Fighter, this.p2Fighter, {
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
    });
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ 0x51a7c0de) >>> 0,
    );
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    if (!isTraining) {
      this.audio.playAnnouncerRound(this.state);
    }
    this.syncUi();
  }

  private returnToSelect(): void {
    this.cancelTravel();
    this.audio.unlock();
    this.audio.playUiSelect();
    this.audio.resetClutch();
    this.audio.setMusicScene('menu');

    this.screen = 'select';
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
      this.screen === 'select' && this.mode === 'arcade'
        ? this.getArcadePreviewOpponent()
        : this.p2Fighter;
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
    if (this.travel) {
      if (action === 'confirm' || action === 'start') this.travel.skip();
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
          if (this.mode !== 'arcade' && this.activeSelectSlot === 0) {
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
    if (this.travel) return;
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
    if (this.travel) return;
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

    if (this.state.phase === 'matchEnd') {
      this.matchEndFrames += 1;
      if (this.matchEndFrames === MATCH_END_MODAL_DELAY_FRAMES) {
        this.syncUi();
      }
    }
  }

  private loop = (timestamp: number): void => {
    // Poll Bluetooth/USB Gamepads every animation frame (even when paused/on title)
    this.input.pollGamepads();

    if (this.lastTimestamp === 0) {
      this.lastTimestamp = timestamp;
    }
    const delta = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, timestamp - this.lastTimestamp));
    this.lastTimestamp = timestamp;
    this.accumulatorMs += delta;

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
