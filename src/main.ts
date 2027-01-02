import './style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './engine/ai';
import { SPRITE_ASSET_VERSION } from './engine/assetVersion';
import { ArcadeAudio, getStageMusicTrack } from './engine/audio';
import { installLifecycleAutoPause, type AutoPauseTarget } from './engine/autoPause';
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
import { ARCADE_CUTSCENES } from './engine/cutsceneScripts';
import { pickWinQuote } from './engine/fighterStory';
import { syncVolumeSliderVisual } from './engine/hudPolish';
import { GameMode, GamepadMenuAction, InputManager } from './engine/input';
import { koFrame, koTimeScale } from './engine/koCinematic';
import { getNarrationClips } from './engine/narration';
import { resolveMatchPalettes, type PaletteId } from './engine/palettes';
import { AchievementsStore, type AchievementContext } from './engine/achievements';
import {
  DailyChallengeStore,
  evaluateDailyChallengeResult,
  generateDailyChallenge,
  getLocalDateKey,
  type DailyChallengeSpec,
} from './engine/dailyChallenge';
import { formatClearTime, ProgressStore, type ArcadeClearResult } from './engine/progress';
import { buildRecordsSummary, MatchTelemetryTracker, RecordsStore } from './engine/records';
import { ArcadeRenderer } from './engine/renderer';
import {
  buildArcadeStageSequence,
  formatArcadeResumeSubtitle,
  formatSurvivalResumeSubtitle,
  RunSaveCoordinator,
  RunSaveStore,
} from './engine/runSave';
import {
  cycleScreenShake,
  formatKeyCode,
  getDefaultP1KeyBindings,
  rebindAction,
  REMAPPABLE_ACTION_LABELS,
  SettingsStore,
  type RemappableAction,
} from './engine/settings';
import { getSpriteBodyScale, SPRITE_SOLE_EDGE } from './engine/spriteScale';
import { getTitlePair, getTitleStageForPair, TITLE_ROTATION_INTERVAL_MS } from './engine/titleRotation';
import { TitleBackdrop } from './ui/titleBackdrop';
import { prefersReducedMotion } from './engine/renderUtil';
import { cycleStageId } from './engine/stages';
import {
  createSurvivalRun,
  getSurvivalEncounter,
  getSurvivalOpponent,
  type SurvivalEncounter,
  type SurvivalRun,
} from './engine/survival';
import {
  computeTutorialDummyInput,
  configureTutorialStep,
  createTutorialSession,
  getTutorialPrompt,
  stepTutorial,
  type TutorialSession,
  type TutorialTrackId,
} from './engine/tutorial';
import {
  createEmptyInput,
  DummyGuardMode,
  FighterId,
  FPS,
  GameState,
  InputState,
  MAX_SUPER_METER,
  StageId,
} from './engine/types';
import { selectComboTrial } from './engine/comboTrials';
import {
  createTrainingTracker,
  nextDummyGuardMode,
  stepTrainingTracker,
  type TrainingTracker,
} from './engine/trainingData';
import { ArcadeEndingScene } from './ui/arcadeEnding';
import { ArcadeMapScene } from './ui/arcadeMapScene';
import { CutscenePlayer, playCutsceneSfx } from './ui/cutscenePlayer';
import { AchievementToastHost } from './ui/achievementToast';
import { EndingsGallery } from './ui/endingsGallery';
import { RecordsModal } from './ui/recordsModal';
import {
  ArcadeHud,
  type ConfirmModalSnapshot,
  isSoloMode,
  resolveFighterPaletteChoice,
  ScreenMode,
  type SettingsTab,
  SurvivalUiState,
  UiConfigSnapshot,
} from './ui/hud';
import {
  findNextFocusableInDirection,
  mapKeyboardEventToMenuAction,
  type MenuKeyAction,
} from './ui/menuNav';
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
  private arcadeStages: StageId[] = buildArcadeStageSequence(this.arcadeLadder);
  private arcadeStage = 1;
  private arcadeContinuesUsed = 0;
  /** Totals of the current Arcade run, shown after the ending. */
  private arcadeRun = { fightFrames: 0, roundsWon: 0, roundsLost: 0 };
  private arcadeRunAtFightStart = { fightFrames: 0, roundsWon: 0, roundsLost: 0 };
  private arcadeClear: (ArcadeClearResult & { timeMs: number }) | null = null;

  private readonly progress = new ProgressStore();
  private readonly records = new RecordsStore();
  private readonly dailyStore = new DailyChallengeStore();
  private readonly achievements = new AchievementsStore();
  private readonly matchTelemetry = new MatchTelemetryTracker();
  private readonly runSaveStore = new RunSaveStore();
  private readonly runSave = new RunSaveCoordinator(this.runSaveStore, this.progress);
  private confirmModal: {
    snapshot: ConfirmModalSnapshot;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null = null;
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

  // Training mode live toggles & session tracker
  private debugHitboxes = false;
  private dummyGuardMode: DummyGuardMode = 'off';
  private showFrameData = true;
  private showInputHistory = true;
  private showComboTrials = true;
  private trainingTracker: TrainingTracker = createTrainingTracker(this.p1Fighter);
  private syncedTrialIdsCount = 0;

  // Daily Challenge match state
  private activeDailyChallenge: DailyChallengeSpec | null = null;
  private dailyMatchOutcome: 'cleared' | 'lost' | 'missed_super_finish' | null = null;
  private dailyNewlyCompleted = false;

  // Move List, Settings, & Tutorial Track Picker modal state
  private showMoveList = false;
  private showSettings = false;
  private settingsTab: SettingsTab = 'general';
  private remappingAction: RemappableAction | null = null;
  private remapNotice: string | null = null;
  private showTutorialSelect = false;
  private moveListTab: 0 | 1 = 0;
  private moveListFighter: FighterId = 'kael';
  private moveListReturnScreen: ScreenMode = 'select';

  // Persisted user audio & layout settings
  private readonly settings = new SettingsStore();

  // Title screen featured-pair rotation (driven by the render loop, no timers)
  private titleRot: TitleRotation | null = null;
  private stageMusicPreloadTimer: number | null = null;
  private menuFocusKey: string | null = null;
  private menuFocusActive = false;

  // Guided Tutorial session & active track (active only when mode === 'tutorial')
  private tutorialSession: TutorialSession | null = null;
  private tutorialTrack: TutorialTrackId = 'basics';

  private state: GameState;
  private aiState: AiState;
  private matchEndFrames = 0;
  /** Active Arcade map travel cutscene (between a ladder win and the next fight). */
  private travel: ArcadeMapScene | null = null;
  private splash: VsSplash | null = null;
  private ending: ArcadeEndingScene | null = null;
  /** Ending cutscene: after the final boss, or as a replay over the endings menu. */
  private cutscene: CutscenePlayer | null = null;
  private endingsGallery: EndingsGallery | null = null;
  private recordsModal: RecordsModal | null = null;
  private toastHost!: AchievementToastHost;

  /** Online multiplayer UI (lazy-loaded; null while offline play is the only thing running). */
  private onlineHub: {
    dispose(): void;
    handleGamepadAction(action: GamepadMenuAction): boolean;
  } | null = null;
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
    this.toastHost = new AchievementToastHost({
      mount: shellEl,
      onShow: () => this.audio.playUiConfirm(),
    });
    // Silently backfill medals from existing saves without popping toasts on startup.
    this.checkAchievements(true);

    const savedSettings = this.settings.get();
    this.difficulty = savedSettings.difficulty;
    this.audio.setSfxEnabled(savedSettings.sfxEnabled);
    this.audio.setBgmEnabled(savedSettings.bgmEnabled);
    this.audio.setSfxVolume(savedSettings.sfxVolume);
    this.audio.setMusicVolume(savedSettings.musicVolume);
    this.renderer.setVisualSettings({
      screenShake: savedSettings.screenShake,
      reducedFlashes: savedSettings.reducedFlashes,
    });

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
        onActiveDeviceChange: () => this.syncUi(),
        onGamepadMenuAction: (action) => this.handleMenuAction(action, 'gamepad'),
      },
    );
    this.input.setMode(this.mode);
    this.input.setLayout(savedSettings.layout);
    this.input.setKeyBindings(savedSettings.keyBindings);

    this.hud = new ArcadeHud(shellEl, hudLayer, overlayLayer, controlsBar, {
      onEnterModeSelect: (m) => {
        if (!this.preloadReady) return;
        pulseHaptic('select');
        this.enterModeSelect(m);
      },
      onOpenTutorialSelect: () => {
        if (!this.preloadReady) return;
        pulseHaptic('select');
        this.openTutorialSelect();
      },
      onCloseTutorialSelect: () => this.closeTutorialSelect(),
      onStartTutorialTrack: (track) => {
        if (!this.preloadReady) return;
        pulseHaptic('select');
        this.startTutorial(track);
      },
      onRestartTutorial: () => this.restartTutorial(),
      onOpenOnline: () => this.openOnline(),
      onOpenEndings: () => this.openEndings(),
      onOpenRecords: () => this.openRecords(),
      onStartDailyChallenge: () => this.startDailyChallenge(),
      onResumeArcadeRun: () => this.resumeSavedArcadeRun(),
      onAbandonArcadeRun: () => this.requestAbandonRun('arcade'),
      onResumeSurvivalRun: () => this.resumeSavedSurvivalRun(),
      onAbandonSurvivalRun: () => this.requestAbandonRun('survival'),
      onConfirmModalOk: () => this.confirmActiveModal(),
      onConfirmModalCancel: () => this.cancelActiveModal(),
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
        this.settings.update({ difficulty: diff });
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
          this.arcadeStages = buildArcadeStageSequence(this.arcadeLadder);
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
          this.arcadeStages = buildArcadeStageSequence(this.arcadeLadder);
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
        this.dummyGuardMode = nextDummyGuardMode(this.dummyGuardMode);
        this.state.trainingConfig.dummyGuard = this.dummyGuardMode;
        this.state.fighters[1].trainingGuardActive = false;
        this.state.fighters[1].trainingGuardIdleFrames = 0;
        this.syncUi();
      },
      onToggleFrameData: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.showFrameData = !this.showFrameData;
        this.state.trainingConfig.showFrameData = this.showFrameData;
        this.syncUi();
      },
      onToggleInputHistory: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.showInputHistory = !this.showInputHistory;
        this.syncUi();
      },
      onToggleComboTrials: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.showComboTrials = !this.showComboTrials;
        this.syncUi();
      },
      onPrevComboTrial: () => this.stepComboTrial(-1),
      onNextComboTrial: () => this.stepComboTrial(1),
      onToggleSfx: () => {
        this.audio.unlock();
        const enabled = this.audio.toggleSfx();
        this.settings.update({ sfxEnabled: enabled });
        this.audio.playUiSelect();
        this.syncUi();
      },
      onToggleBgm: () => {
        this.audio.unlock();
        const enabled = this.audio.toggleBgm();
        this.settings.update({ bgmEnabled: enabled });
        this.audio.playUiSelect();
        this.syncUi();
      },
      onSetSfxVolume: (volume) => {
        this.audio.unlock();
        this.audio.setSfxVolume(volume);
        this.settings.update({ sfxVolume: this.audio.getSfxVolume() });
      },
      onSetMusicVolume: (volume) => {
        this.audio.unlock();
        this.audio.setMusicVolume(volume);
        this.settings.update({ musicVolume: this.audio.getMusicVolume() });
      },
      onOpenSettings: () => this.openSettings(),
      onCloseSettings: () => this.closeSettings(),
      onSelectSettingsTab: (tab) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.cancelRemapCapture(false);
        this.settingsTab = tab;
        this.remapNotice = null;
        this.menuFocusKey = tab === 'controls' ? 'settings:tab:controls' : 'settings:tab:general';
        this.syncUi();
      },
      onCycleScreenShake: (delta = 1) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        const cur = this.settings.get();
        const nextShake = cycleScreenShake(cur.screenShake, delta);
        const updated = this.settings.update({ screenShake: nextShake });
        this.renderer.setVisualSettings({
          screenShake: updated.screenShake,
          reducedFlashes: updated.reducedFlashes,
        });
        this.syncUi();
      },
      onToggleReducedFlashes: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        const cur = this.settings.get();
        const updated = this.settings.update({ reducedFlashes: !cur.reducedFlashes });
        this.renderer.setVisualSettings({
          screenShake: updated.screenShake,
          reducedFlashes: updated.reducedFlashes,
        });
        this.syncUi();
      },
      onStartRemapAction: (action) => this.startRemapCapture(action),
      onCancelRemapAction: () => this.cancelRemapCapture(true),
      onResetKeyBindings: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.cancelRemapCapture(false);
        this.settings.resetKeyBindings();
        this.input.setKeyBindings(null);
        this.remapNotice = 'DEFAULTS RESTORED';
        this.syncUi();
      },
      onToggleLayout: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.cancelRemapCapture(false);
        const layout = this.input.toggleLayout();
        this.input.setKeyBindings(null);
        this.settings.update({ layout, keyBindings: null });
        this.remapNotice = this.showSettings && this.settingsTab === 'controls'
          ? `PRESET: ${layout === 'standard' ? 'WASD + JKL' : 'ARROWS + ZXC'}`
          : null;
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
      if (this.remappingAction !== null) return;
      if (this.cutscene || this.endingsGallery || this.recordsModal) {
        const nav = mapKeyboardEventToMenuAction(e.code);
        if (!nav) return;
        e.preventDefault();
        if (!e.repeat || (nav !== 'confirm' && nav !== 'back')) this.handleMenuAction(nav, 'keyboard');
        return;
      }
      if (this.ending) {
        if (e.repeat) return;
        const nav = mapKeyboardEventToMenuAction(e.code);
        if (nav === 'confirm') {
          e.preventDefault();
          this.ending.advance();
        } else if (nav === 'left' || nav === 'up') {
          e.preventDefault();
          this.ending.moveFocus(-1);
        } else if (nav === 'right' || nav === 'down') {
          e.preventDefault();
          this.ending.moveFocus(1);
        } else if (nav === 'back') {
          e.preventDefault();
          this.returnToSelect();
        }
        return;
      }
      const skippable = this.travel ?? this.splash;
      if (skippable) {
        if (e.repeat) return;
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          if (this.travel?.isPaused()) {
            this.travel.resume();
          } else {
            skippable.skip();
          }
        } else if (e.code === 'Escape') {
          e.preventDefault();
          this.returnToSelect();
        }
        return;
      }
      if (this.onlineHub) return;
      if (
        this.screen === 'playing' &&
        this.mode === 'training' &&
        !this.showMoveList &&
        (e.code === 'BracketLeft' || e.code === 'BracketRight')
      ) {
        e.preventDefault();
        this.stepComboTrial(e.code === 'BracketLeft' ? -1 : 1);
        return;
      }

      if (this.screen === 'select' && !this.showMoveList && !this.confirmModal && !e.repeat) {
        if (e.code === 'KeyX') {
          e.preventDefault();
          this.togglePalette(this.activeSelectSlot);
          return;
        }
        if (STAGE_PREV_KEYS.has(e.code) || STAGE_NEXT_KEYS.has(e.code)) {
          e.preventDefault();
          this.cycleStage(STAGE_PREV_KEYS.has(e.code) ? -1 : 1);
          return;
        }
      }

      const menuAction = mapKeyboardEventToMenuAction(e.code);
      // Escape is coordinated through InputManager's onPauseToggle -> handlePauseToggle so it never double-fires.
      if (!menuAction || menuAction === 'back') return;
      if (e.repeat && menuAction === 'confirm') return;

      const handled = this.handleMenuAction(menuAction, 'keyboard');
      if (handled) {
        e.preventDefault();
      }
    });

    // Responsive edge-to-edge viewport aspect sync
    const onViewportChange = () => this.scheduleViewportAspectSync();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onViewportChange);
    }

    installLifecycleAutoPause({
      win: window,
      doc: document,
      getContext: () => ({
        isOnline: Boolean(this.onlineFight || this.onlineHub),
        screen: this.screen,
        mode: this.mode,
        phase: this.state.phase,
        isTutorialComplete: this.isTutorialComplete(),
        showMoveList: this.showMoveList,
        moveListReturnScreen: this.moveListReturnScreen,
        hasCutscene: Boolean(this.cutscene),
        cutscenePaused: this.cutscene?.isPaused() ?? false,
        hasTravel: Boolean(this.travel),
        travelPaused: this.travel?.isPaused() ?? false,
        hasSplash: Boolean(this.splash),
        splashPaused: this.splash?.isPaused() ?? false,
        hasEnding: Boolean(this.ending),
      }),
      onPersistActiveRun: () => this.persistActiveRun(),
      onAutoPause: (target) => this.pauseFromLifecycle(target),
    });

    this.installArcadeMapDebug();
    this.installArcadeEndingDebug();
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

  /**
   * Test hook: `?debug=arcade-ending[&fighter=<id>][&t=<seconds>]` shows the real ending cutscene
   * of `fighter`. With `t` it stays on that second; without it the cutscene loops. Inert when the
   * parameter is absent.
   */
  private installArcadeEndingDebug(): void {
    const q = new URLSearchParams(window.location.search);
    if (q.get('debug') !== 'arcade-ending') return;
    const fighterParam = q.get('fighter') as FighterId | null;
    const fighter =
      fighterParam && (ROSTER_ORDER as readonly string[]).includes(fighterParam)
        ? fighterParam
        : 'kael';
    const t = Number.parseFloat(q.get('t') ?? '');
    const freezeAt = Number.isFinite(t) ? t : undefined;
    const mount = (): void => this.playEnding(fighter, 'default', mount, freezeAt);
    void Promise.all([this.renderer.preloadAll(), this.preloadCutsceneAssets(fighter)]).then(mount);
  }

  private clearStageMusicPreloadTimer(): void {
    if (this.stageMusicPreloadTimer !== null) {
      window.clearTimeout(this.stageMusicPreloadTimer);
      this.stageMusicPreloadTimer = null;
    }
  }

  /**
   * Debounces upcoming stage music preloading on Character Select so rapid cursor browsing
   * does not fetch multiple tracks, while a settled pick warms the next match track.
   */
  private scheduleStageMusicPreload(stageId: StageId): void {
    this.clearStageMusicPreloadTimer();
    this.stageMusicPreloadTimer = window.setTimeout(() => {
      this.stageMusicPreloadTimer = null;
      if (this.screen === 'select') {
        void this.audio.preloadStageMusic(stageId);
      }
    }, 350);
  }

  private preloadSelectAssets(stageId: StageId): void {
    void this.renderer.preloadMatchAssets(stageId, [this.p1Fighter, this.getPreviewOpponent()]);
    this.scheduleStageMusicPreload(stageId);
  }

  private preloadCutsceneAssets(id: FighterId): Promise<void> {
    const script = ARCADE_CUTSCENES[id];
    const stages = new Set<StageId>();
    const fighters = new Set<FighterId>([id]);
    for (const scene of script.scenes) {
      if (scene.kind === 'stage') {
        stages.add(scene.stageId);
        for (const actor of scene.actors ?? []) fighters.add(actor.fighterId);
      } else {
        for (const frame of scene.frames) {
          stages.add(frame.stageId);
          for (const actor of frame.actors ?? []) fighters.add(actor.fighterId);
          if (frame.portrait) fighters.add(frame.portrait.fighterId);
        }
      }
    }
    return Promise.all([
      ...[...stages].map((stageId) => this.renderer.preloadStage(stageId)),
      ...[...fighters].map((fighterId) => this.renderer.preloadFighter(fighterId)),
    ]).then(() => undefined);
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
    const urls: Array<{ key?: string; url: string }> = [
      { url: `${base}${getTitleStageForPair(0).imageFile}?v=${SPRITE_ASSET_VERSION}` },
    ];
    for (const id of ROSTER_ORDER) {
      urls.push({ url: `${base}sprites/${id}/portrait.png?v=${SPRITE_ASSET_VERSION}` });
      urls.push({ key: `${id}:idle`, url: `${base}sprites/${id}/idle.png?v=${SPRITE_ASSET_VERSION}` });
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
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.showTutorialSelect = false;
    this.tutorialSession = null;
    this.mode = mode;
    this.input.setMode(mode);
    this.activeSelectSlot = 0;
    this.screen = 'select';
    this.menuFocusKey = `fighter:${this.p1Fighter}`;
    this.previewAttackFrames = [PREVIEW_ATTACK_BURST_FRAMES, 0];
    this.rerollSurvivalPreview();
    this.refreshAttractStageState();
    this.syncUi();
  }

  private openTutorialSelect(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.showTutorialSelect = true;
    this.menuFocusKey = 'tut-pick:basics';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private closeTutorialSelect(): void {
    if (!this.showTutorialSelect) return;
    this.audio.playUiSelect();
    this.showTutorialSelect = false;
    this.menuFocusKey = 'mode:tutorial';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private startTutorial(track: TutorialTrackId = this.tutorialTrack): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.showTutorialSelect = false;
    this.tutorialTrack = track;
    this.mode = 'tutorial';
    this.p1Fighter = 'kael';
    this.p2Fighter = 'yumi';
    this.stageId = 'neon_rooftop';
    this.tutorialSession = createTutorialSession(track);
    this.menuFocusKey = null;
    this.beginFight(false);
    configureTutorialStep(this.tutorialSession, this.state);
    this.input.setSuperReady(this.state.fighters[0].superMeter >= MAX_SUPER_METER);
    this.syncUi();
  }

  private restartTutorial(): void {
    this.startTutorial(this.tutorialTrack);
  }

  private isTutorialComplete(): boolean {
    return this.mode === 'tutorial' && this.tutorialSession?.phase === 'complete';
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
      const res = this.runSave.recordArcadeFightEnd({
        fighterId: this.p1Fighter,
        palette: this.getSlotPaletteChoice(0, this.p1Fighter),
        difficulty: this.difficulty,
        arcadeStage: this.arcadeStage,
        ladder: this.arcadeLadder,
        stages: this.arcadeStages,
        fightFrames: this.arcadeRun.fightFrames,
        roundsWonBeforeFight: this.arcadeRunAtFightStart.roundsWon,
        roundsLostBeforeFight: this.arcadeRunAtFightStart.roundsLost,
        continuesUsed: this.arcadeContinuesUsed,
        matchWinner,
        roundWins,
        winQuoteText: this.winQuote?.text ?? '',
      });
      this.arcadeRun.roundsWon += roundWins[0];
      this.arcadeRun.roundsLost += roundWins[1];
      if (res.outcome === 'cleared' && res.clearResult) {
        this.arcadeClear = res.clearResult;
        if (this.arcadeContinuesUsed === 0) {
          this.records.recordArcadeNoContinueClear();
        }
      }
    } else if (this.mode === 'survival') {
      const res = this.runSave.recordSurvivalFightEnd({
        run: this.survivalRun,
        palette: this.getSlotPaletteChoice(0, this.survivalRun.playerId),
        matchWinner,
        remainingHealth: fighters[0].health,
        previousNewRecord: this.survivalNewRecord,
      });
      this.survivalRun = res.nextRun;
      this.survivalResult = res.outcome;
      this.survivalNewRecord = res.isNewRecord;
      if (res.outcome === 'win') {
        const nextEncounter = getSurvivalEncounter(this.survivalRun);
        const nextStage = getArcadeStageForOpponent(nextEncounter.opponentId);
        void this.renderer.preloadMatchAssets(nextStage, [
          this.survivalRun.playerId,
          nextEncounter.opponentId,
        ]);
        void this.audio.preloadStageMusic(nextStage);
        this.records.recordSurvivalBest(this.survivalRun.playerId, this.survivalRun.streak);
      }
    }

    if (this.isTrackedOfflineMatchMode()) {
      const outcome = matchWinner === 0 ? 'win' : matchWinner === 1 ? 'loss' : 'draw';
      this.records.recordMatchOutcome(fighters[0].fighterId, outcome);
    }

    if (this.activeDailyChallenge) {
      const evalRes = evaluateDailyChallengeResult(this.activeDailyChallenge, {
        matchWinner,
        finalRoundWonBySuper: this.matchTelemetry.didLastRoundWinBySuper(),
      });
      this.dailyMatchOutcome = evalRes.reason;
      if (evalRes.completed) {
        const res = this.dailyStore.recordCompletion(this.activeDailyChallenge.dateKey);
        this.dailyNewlyCompleted = res.newlyCompleted;
      } else {
        this.dailyNewlyCompleted = false;
      }
    }

    this.checkAchievements();
  }

  /** After the final boss: the winner's cutscene first, then the clear summary. */
  private showArcadeEnding(): void {
    if (!this.arcadeClear) return;
    this.playEnding(this.p1Fighter, this.getMatchPalettes()[0], () => {
      this.runSave.finishArcadeEnding(this.p1Fighter);
      this.showArcadeSummary();
    });
  }

  private showArcadeSummary(): void {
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
      onMove: () => this.audio.playUiSelect(),
      onRewatch: () => {
        this.ending?.dispose();
        this.ending = null;
        this.audio.playUiConfirm();
        this.showArcadeEnding();
      },
      onPlayAgain: () => this.startMatch(),
      onCharacterSelect: () => this.returnToSelect(),
      onMainMenu: () => this.returnToTitle(),
    });
    this.syncUi();
  }

  /** Plays a fighter's ending full screen. `freezeAt` holds one exact second for screenshots. */
  private playEnding(
    id: FighterId,
    palette: PaletteId,
    onComplete: () => void,
    freezeAt?: number,
  ): void {
    this.cutscene?.dispose();
    this.input.clearAllInputs();
    void this.preloadCutsceneAssets(id);
    if (freezeAt === undefined) this.audio.preloadNarration(getNarrationClips(id));
    this.cutscene = new CutscenePlayer({
      mount: this.shellEl,
      script: ARCADE_CUTSCENES[id],
      palette,
      assets: this.renderer,
      portraitSrc: this.getPortraitSrc,
      freezeAt,
      onSfx: (sfx) => playCutsceneSfx(this.audio, sfx),
      onMusic: (track, next) => {
        this.audio.cueMusicScene(track);
        if (next) void this.audio.preloadMusic(next);
      },
      onNarration: (clip, maxDelay) => this.audio.playNarration(clip, maxDelay),
      onNarrationStop: () => this.audio.stopNarration(),
      onPauseChange: (paused) => {
        if (paused) this.audio.pauseCutsceneAudio();
        else this.audio.resumeCutsceneAudio();
      },
      onComplete: () => {
        this.cutscene = null;
        this.input.clearAllInputs();
        onComplete();
      },
    });
    this.syncUi();
  }

  // ---------- Endings Replay ----------
  private openEndings(): void {
    if (!this.preloadReady || this.endingsGallery) return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.input.clearAllInputs();
    this.endingsGallery = new EndingsGallery({
      mount: this.shellEl,
      entries: ROSTER_ORDER.map((id) => ({
        fighterId: id,
        title: ARCADE_CUTSCENES[id].title,
        unlocked: this.progress.isEndingUnlocked(id),
        portraitSrc: this.getPortraitSrc(id, 'default'),
      })),
      onWatch: (id) => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.playEnding(id, this.getSlotPaletteChoice(0, id), () => {
          this.endingsGallery?.refocus();
          this.syncUi();
        });
      },
      onMove: () => this.audio.playUiSelect(),
      onClose: () => this.closeEndings(),
    });
  }

  private closeEndings(): void {
    if (!this.endingsGallery) return;
    this.audio.playUiSelect();
    this.endingsGallery.dispose();
    this.endingsGallery = null;
    this.input.clearAllInputs();
    this.menuFocusKey = 'mode:endings';
    this.syncUi();
  }

  // ---------- Records, Daily Challenge & Achievements ----------
  private getAchievementContext(): AchievementContext {
    return {
      records: this.records.getData(),
      progress: this.progress.getData(),
      daily: this.dailyStore.getData(),
    };
  }

  private checkAchievements(silent = false): void {
    const newlyUnlocked = this.achievements.sync(this.getAchievementContext());
    if (!silent && newlyUnlocked.length > 0) {
      this.toastHost.enqueue(newlyUnlocked);
    }
  }

  private isTrackedOfflineMatchMode(): boolean {
    return (
      !this.onlineFight &&
      (this.mode === 'arcade' || this.mode === 'survival' || this.mode === 'vsCpu')
    );
  }

  private openRecords(): void {
    if (!this.preloadReady || this.recordsModal) return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.input.clearAllInputs();
    const ctx = this.getAchievementContext();
    const summary = buildRecordsSummary(
      ctx.records,
      ctx.progress,
      ctx.daily,
      getLocalDateKey(),
    );
    const statuses = this.achievements.getStatuses(ctx);
    this.recordsModal = new RecordsModal({
      mount: this.shellEl,
      summary,
      achievements: statuses,
      portraitSrc: this.getPortraitSrc,
      onMove: () => this.audio.playUiSelect(),
      onClose: () => this.closeRecords(),
    });
  }

  private closeRecords(): void {
    if (!this.recordsModal) return;
    this.audio.playUiSelect();
    this.recordsModal.dispose();
    this.recordsModal = null;
    this.input.clearAllInputs();
    this.menuFocusKey = 'top:records';
    this.syncUi();
  }

  private startDailyChallenge(): void {
    if (!this.preloadReady) return;
    const spec = generateDailyChallenge(getLocalDateKey());
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.confirmModal = null;
    this.tutorialSession = null;
    this.activeDailyChallenge = spec;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.mode = 'vsCpu';
    this.difficulty = spec.difficulty;
    this.p1Fighter = spec.fighterId;
    this.p2Fighter = spec.opponentId;
    this.stageId = spec.stageId;
    this.beginFight(true);
  }

  /**
   * Arena for the current / upcoming match. Arcade uses the persisted ladder stages;
   * Survival fights the opponent on their home stage; other modes respect Stage Select.
   */
  private getMatchStageId(opponentId: FighterId = this.p2Fighter): StageId {
    if (this.activeDailyChallenge) {
      return this.activeDailyChallenge.stageId;
    }
    if (
      this.mode === 'arcade' &&
      (this.screen === 'playing' || this.screen === 'paused') &&
      opponentId === this.p2Fighter
    ) {
      return this.arcadeStages[this.arcadeStage - 1] ?? getArcadeStageForOpponent(opponentId);
    }
    return isSoloMode(this.mode) ? getArcadeStageForOpponent(opponentId) : this.stageId;
  }

  /** Stage shown live behind Character Select and highlighted on Stage Select. */
  private getSelectPreviewStageId(): StageId {
    return this.getMatchStageId(this.getPreviewOpponent());
  }

  private refreshAttractStageState(): void {
    const previewStage = this.getSelectPreviewStageId();
    this.state = createGameState(this.p1Fighter, this.getPreviewOpponent(), {
      skipIntro: true,
      mode: this.mode,
      stageId: previewStage,
    });
    this.applyMatchPalettes();
    this.renderer.resetTransientVfx();
    if (this.screen === 'select') {
      this.preloadSelectAssets(previewStage);
    }
  }

  private isArcadeFinalBoss(): boolean {
    return (
      this.mode === 'arcade' &&
      this.arcadeStage >= this.arcadeLadder.length &&
      this.p2Fighter === ARCADE_FINAL_BOSS_ID
    );
  }

  private getEffectiveAiDifficulty(): AiDifficulty {
    if (this.activeDailyChallenge) return this.activeDailyChallenge.difficulty;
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

    if (this.activeDailyChallenge) {
      const dailyStreak = this.dailyStore.getEffectiveStreak(this.activeDailyChallenge.dateKey);
      if (this.dailyMatchOutcome === 'cleared') {
        matchEndTitle = 'DAILY CHALLENGE CLEARED!';
        matchEndSubtitle = `${this.activeDailyChallenge.modifierTitle} · STREAK ${dailyStreak} ${dailyStreak === 1 ? 'DAY' : 'DAYS'}`;
      } else if (this.dailyMatchOutcome === 'missed_super_finish') {
        matchEndTitle = 'OBJECTIVE MISSED';
        matchEndSubtitle = 'WIN THE FINAL ROUND WITH A SUPER MOVE KO';
      } else {
        matchEndTitle = 'DAILY CHALLENGE FAILED';
        matchEndSubtitle = `${this.activeDailyChallenge.modifierTitle} · TRY AGAIN`;
      }
    }

    const cleared = this.progress.getClearedFighters();
    const clearCounts = this.progress.getClearCounts();
    const bestClearTimes: UiConfigSnapshot['bestClearTimes'] = {};
    for (const id of cleared) {
      const record = this.progress.getClear(id);
      if (record) bestClearTimes[id] = formatClearTime(record.bestTimeMs);
    }

    const activeDevice = this.input.getActiveInputDevice();
    const layout = this.input.getLayout();
    const savedSettings = this.settings.get();
    const tutorialSnap =
      this.mode === 'tutorial' && this.tutorialSession
        ? getTutorialPrompt(this.tutorialSession, {
            device: activeDevice,
            layout,
            mode: this.mode,
            player: 0,
            keyBindings: savedSettings.keyBindings,
          })
        : null;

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
      unlockedEndings: this.progress.getUnlockedEndingCount(),
      survival: this.getSurvivalUiState(),
      onlineTags: this.onlineFight?.tags,
      onlinePingMs: this.onlineFight ? (this.onlineFight.getPingMs?.() ?? null) : undefined,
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
      layout,
      activeInputDevice: activeDevice,
      sfxEnabled: this.audio.isSfxEnabled(),
      bgmEnabled: this.audio.isBgmEnabled(),
      sfxVolume: this.audio.getSfxVolume(),
      musicVolume: this.audio.getMusicVolume(),
      screenShake: savedSettings.screenShake,
      reducedFlashes: savedSettings.reducedFlashes,
      keyBindings: savedSettings.keyBindings,
      showSettings: this.showSettings,
      settingsTab: this.settingsTab,
      remappingAction: this.remappingAction,
      remapNotice: this.remapNotice,
      showTutorialSelect: this.showTutorialSelect,
      touchUiEnabled: this.input.isTouchUiEnabled(),
      controlsCollapsed: this.controlsCollapsed,
      gamepadConnectedCount: this.input.getConnectedGamepadCount(),
      debugHitboxes: this.debugHitboxes,
      dummyGuardMode: this.dummyGuardMode,
      showFrameData: this.showFrameData,
      showInputHistory: this.showInputHistory,
      showComboTrials: this.showComboTrials,
      trainingTracker: this.mode === 'training' ? this.trainingTracker : undefined,
      showMoveList: this.showMoveList,
      moveListTab: this.moveListTab,
      moveListFighter: this.moveListFighter,
      showMatchEndModal: showMatchEnd,
      matchEndTitle,
      matchEndSubtitle,
      tutorial: tutorialSnap,
      savedArcadeRun: this.screen === 'title' ? this.runSave.loadArcadeRun() : null,
      savedSurvivalRun: this.screen === 'title' ? this.runSave.loadSurvivalRun() : null,
      confirmModal: this.confirmModal?.snapshot ?? null,
      dailyChallenge:
        this.screen === 'title'
          ? (() => {
              const todayKey = getLocalDateKey();
              return {
                spec: generateDailyChallenge(todayKey),
                completed: this.dailyStore.isCompleted(todayKey),
                streak: this.dailyStore.getEffectiveStreak(todayKey),
                bestStreak: this.dailyStore.getBestStreak(),
              };
            })()
          : undefined,
      activeDaily: this.activeDailyChallenge
        ? {
            spec: this.activeDailyChallenge,
            outcome: this.dailyMatchOutcome,
            streak: this.dailyStore.getEffectiveStreak(this.activeDailyChallenge.dateKey),
            newlyCompleted: this.dailyNewlyCompleted,
          }
        : null,
      medalsSummary: {
        unlocked: this.achievements.getUnlockedCount(),
        total: this.achievements.getTotalCount(),
      },
    };
  }

  private syncUi(): void {
    if (!this.input || !this.hud) return;
    const inMatch = this.screen === 'playing' || this.screen === 'paused';
    // A cutscene picks its own music
    if (!this.cutscene) {
      this.audio.setMusicScene(
        inMatch && !this.ending ? getStageMusicTrack(this.state.stageId) : 'menu',
      );
    }
    const snap = this.buildUiSnapshot();
    this.input.setGameplayTouchVisible(
      this.screen === 'playing' &&
        !this.splash &&
        !this.ending &&
        !this.cutscene &&
        !this.showMoveList &&
        !snap.showMatchEndModal &&
        !this.isTutorialComplete(),
    );
    this.hud.syncOverlaysAndControls(snap);
    this.hud.updateFightHud(this.state, snap);
    this.renderLivePreviews();
    if (this.menuFocusActive) {
      this.applyMenuFocus();
    }
  }

  public setStage(stageId: StageId): void {
    // Arcade and Survival stages are locked to each rival's home arena
    if (isSoloMode(this.mode)) return;
    this.stageId = stageId;
    this.state.stageId = stageId;
    this.renderer.resetTransientVfx();
    if (this.screen === 'select') {
      this.preloadSelectAssets(stageId);
    }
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

  private getArcadeSnapshotInput() {
    return {
      fighterId: this.p1Fighter,
      palette: this.getSlotPaletteChoice(0, this.p1Fighter),
      difficulty: this.difficulty,
      arcadeStage: this.arcadeStage,
      ladder: this.arcadeLadder,
      stages: this.arcadeStages,
      fightFrames: this.arcadeRun.fightFrames,
      roundsWon: this.arcadeRun.roundsWon,
      roundsLost: this.arcadeRun.roundsLost,
      continuesUsed: this.arcadeContinuesUsed,
      canAdvanceStage: this.canAdvanceArcadeStage(),
      inTravel: Boolean(this.travel),
    };
  }

  private persistActiveRun(): void {
    if (this.onlineFight || this.onlineHub) return;
    if (this.mode === 'arcade') {
      this.runSave.persistActiveArcadeRun(this.getArcadeSnapshotInput());
    } else if (this.mode === 'survival') {
      this.runSave.persistActiveSurvivalRun(
        this.survivalRun,
        this.getSlotPaletteChoice(0, this.survivalRun.playerId),
        this.survivalNewRecord,
      );
    }
  }

  private pauseFromLifecycle(target: Exclude<AutoPauseTarget, 'none'>): void {
    if (target === 'cutscene') {
      this.cutscene?.pause();
      return;
    }
    if (target === 'travel') {
      this.travel?.pause();
      return;
    }
    if (target === 'splash') {
      this.splash?.pause();
      return;
    }
    if (target === 'moveListInFight') {
      this.moveListReturnScreen = 'paused';
      return;
    }
    this.screen = 'paused';
    this.menuFocusKey = 'modal:resume';
    this.accumulatorMs = 0;
    this.lastTimestamp = 0;
    this.input.clearAllInputs();
    this.syncUi();
  }

  private openConfirmModal(
    snapshot: ConfirmModalSnapshot,
    onConfirm: () => void,
    onCancel?: () => void,
  ): void {
    this.confirmModal = { snapshot, onConfirm, onCancel };
    this.menuFocusKey = 'confirm:cancel';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private confirmActiveModal(): void {
    if (!this.confirmModal) return;
    const modal = this.confirmModal;
    this.confirmModal = null;
    this.audio.unlock();
    this.audio.playUiConfirm();
    modal.onConfirm();
    this.syncUi();
  }

  private cancelActiveModal(): void {
    if (!this.confirmModal) return;
    const modal = this.confirmModal;
    this.confirmModal = null;
    this.audio.unlock();
    this.audio.playUiSelect();
    modal.onCancel?.();
    this.syncUi();
  }

  private requestAbandonRun(kind: 'arcade' | 'survival'): void {
    if (!this.preloadReady) return;
    this.audio.unlock();
    this.audio.playUiSelect();
    if (kind === 'arcade') {
      const saved = this.runSave.loadArcadeRun();
      if (!saved) {
        this.syncUi();
        return;
      }
      this.openConfirmModal(
        {
          title: 'ABANDON ARCADE RUN?',
          message: `Delete saved run (${formatArcadeResumeSubtitle(saved, true)})? Unlocked clears and endings are kept.`,
          confirmLabel: 'ABANDON RUN',
          cancelLabel: 'CANCEL',
          danger: true,
        },
        () => {
          this.runSave.abandonArcadeRun();
          this.menuFocusKey = 'mode:arcade';
        },
        () => {
          this.menuFocusKey = 'resume:arcade';
        },
      );
      return;
    }

    const saved = this.runSave.loadSurvivalRun();
    if (!saved) {
      this.syncUi();
      return;
    }
    this.openConfirmModal(
      {
        title: 'ABANDON SURVIVAL RUN?',
        message: `Delete saved run (${formatSurvivalResumeSubtitle(saved)})? Your best streak record is kept.`,
        confirmLabel: 'ABANDON RUN',
        cancelLabel: 'CANCEL',
        danger: true,
      },
      () => {
        this.runSave.abandonSurvivalRun();
        this.menuFocusKey = 'mode:survival';
      },
      () => {
        this.menuFocusKey = 'resume:survival';
      },
    );
  }

  private resumeSavedArcadeRun(): void {
    if (!this.preloadReady) return;
    const plan = this.runSave.resumeArcadeRun();
    if (!plan) {
      this.syncUi();
      return;
    }
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.confirmModal = null;
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.tutorialSession = null;
    this.mode = 'arcade';
    this.input.setMode('arcade');
    this.p1Fighter = plan.run.fighterId;
    this.selectedPalettes[0][plan.run.fighterId] = plan.effectivePalette;
    this.preferredSlotPalette[0] = plan.effectivePalette;
    this.difficulty = plan.run.difficulty;
    this.arcadeLadder = [...plan.run.ladder];
    this.arcadeStages = [...plan.run.stages];
    this.arcadeStage = plan.stageNumber;
    this.arcadeRun = {
      fightFrames: plan.run.fightFrames,
      roundsWon: plan.run.roundsWon,
      roundsLost: plan.run.roundsLost,
    };
    this.arcadeContinuesUsed = plan.run.continuesUsed;
    this.p2Fighter = this.arcadeLadder[plan.stageNumber - 1];

    if (plan.kind === 'ending') {
      const summary = plan.clearSummary;
      this.arcadeClear = {
        clears: summary.clears,
        bestTimeMs: summary.bestTimeMs,
        isNewBestTime: summary.isNewBestTime,
        exNewlyUnlocked: summary.exNewlyUnlocked,
        newlyUnlockedTiers: summary.highestNewlyUnlocked ? [summary.highestNewlyUnlocked] : [],
        highestNewlyUnlocked: summary.highestNewlyUnlocked,
        timeMs: summary.timeMs,
      };
      this.winQuote = summary.winQuote
        ? {
            fighterId: plan.run.fighterId,
            palette: plan.effectivePalette,
            text: summary.winQuote,
          }
        : null;
      this.screen = 'playing';
      this.state = createGameState(this.p1Fighter, this.p2Fighter, {
        skipIntro: true,
        mode: 'arcade',
        stageId: this.getMatchStageId(),
      });
      this.applyMatchPalettes();
      this.showArcadeEnding();
      return;
    }

    this.arcadeClear = null;
    this.beginFight(true);
  }

  private resumeSavedSurvivalRun(): void {
    if (!this.preloadReady) return;
    const resumed = this.runSave.resumeSurvivalRun();
    if (!resumed) {
      this.syncUi();
      return;
    }
    this.audio.unlock();
    this.audio.playUiConfirm();
    pulseHaptic('select');
    this.confirmModal = null;
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.tutorialSession = null;
    this.mode = 'survival';
    this.input.setMode('survival');
    this.p1Fighter = resumed.run.playerId;
    this.selectedPalettes[0][resumed.run.playerId] = resumed.effectivePalette;
    this.preferredSlotPalette[0] = resumed.effectivePalette;
    this.setSurvivalRun(resumed.run);
    this.survivalResult = null;
    this.survivalNewRecord = resumed.saved.isNewRecord;
    this.beginFight(true);
  }

  private startMatch(skipReplaceConfirm = false): void {
    if (!skipReplaceConfirm && this.mode === 'arcade') {
      const existing = this.runSave.loadArcadeRun();
      if (existing) {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.openConfirmModal(
          {
            title: 'REPLACE SAVED ARCADE RUN?',
            message: `Saved run: ${formatArcadeResumeSubtitle(existing, true)}. Starting a new run will replace it.`,
            confirmLabel: 'START NEW RUN',
            cancelLabel: 'KEEP SAVE',
            danger: true,
          },
          () => this.startMatch(true),
        );
        return;
      }
    }

    if (!skipReplaceConfirm && this.mode === 'survival') {
      const existing = this.runSave.loadSurvivalRun();
      if (existing) {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.openConfirmModal(
          {
            title: 'REPLACE SAVED SURVIVAL RUN?',
            message: `Saved run: ${formatSurvivalResumeSubtitle(existing)}. Starting a new run will replace it.`,
            confirmLabel: 'START NEW RUN',
            cancelLabel: 'KEEP SAVE',
            danger: true,
          },
          () => this.startMatch(true),
        );
        return;
      }
    }

    this.audio.unlock();
    this.audio.playUiConfirm();
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    if (this.mode === 'arcade') {
      this.arcadeLadder = buildArcadeLadder(this.p1Fighter);
      this.arcadeStages = buildArcadeStageSequence(this.arcadeLadder);
      this.arcadeStage = 1;
      this.arcadeRun = { fightFrames: 0, roundsWon: 0, roundsLost: 0 };
      this.arcadeContinuesUsed = 0;
      this.arcadeClear = null;
      this.p2Fighter = this.arcadeLadder[0];
      this.runSave.startNewArcadeRun({
        fighterId: this.p1Fighter,
        palette: this.getSlotPaletteChoice(0, this.p1Fighter),
        difficulty: this.difficulty,
        ladder: this.arcadeLadder,
        stages: this.arcadeStages,
      });
    } else if (this.mode === 'survival') {
      this.survivalResult = null;
      this.survivalNewRecord = false;
      this.runSave.startNewSurvivalRun(
        this.survivalRun,
        this.getSlotPaletteChoice(0, this.survivalRun.playerId),
        false,
      );
    }
    this.beginFight(this.mode !== 'training');
  }

  private stepComboTrial(delta: number): void {
    if (this.mode !== 'training') return;
    this.audio.unlock();
    this.audio.playUiSelect();
    selectComboTrial(this.trainingTracker.trialProgress, delta);
    this.trainingTracker.version += 1;
    this.syncUi();
  }

  /** Sets up the current pairing and starts it, after the VS splash when asked for. */
  private beginFight(withSplash: boolean): void {
    this.clearStageMusicPreloadTimer();
    this.cancelScenes();
    this.audio.resetClutch();
    this.audio.startBgm();

    const isTraining = this.mode === 'training';
    const isTutorial = this.mode === 'tutorial';
    const isEndless = isTraining || isTutorial;
    const isSurvival = this.mode === 'survival';
    if (isSurvival) this.p2Fighter = this.survivalEncounter.opponentId;

    if (this.mode === 'arcade') {
      this.arcadeRunAtFightStart = { ...this.arcadeRun };
      this.runSave.checkpointArcadeFight(this.getArcadeSnapshotInput());
    } else if (isSurvival) {
      this.runSave.persistActiveSurvivalRun(
        this.survivalRun,
        this.getSlotPaletteChoice(0, this.survivalRun.playerId),
        this.survivalNewRecord,
      );
    }

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.winQuote = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.matchTelemetry.reset();
    this.input.setMode(this.mode);
    this.input.clearAllInputs();

    const dailySpec = this.activeDailyChallenge;
    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: isEndless,
      mode: this.mode,
      stageId: this.getMatchStageId(),
      debugHitboxes: isTraining ? this.debugHitboxes : false,
      trainingConfig: {
        dummyGuard: isTraining ? this.dummyGuardMode : 'off',
        autoRegenHp: true,
        autoRegenMeter: isTraining,
        showHitboxes: isTraining ? this.debugHitboxes : false,
        showFrameData: isTraining ? this.showFrameData : false,
      },
      ...(isSurvival && {
        roundsToWin: 1,
        p1Health: this.survivalRun.health,
        p2HealthScale: this.survivalEncounter.healthScale,
      }),
      ...(dailySpec && {
        roundsToWin: dailySpec.roundsToWin,
        roundConfig: dailySpec.roundConfig,
      }),
    });
    if (isTraining) {
      this.trainingTracker = createTrainingTracker(this.p1Fighter);
      const savedTrials = this.records.getData().clearedTrialIds;
      this.trainingTracker.trialProgress.clearedTrialIds = [...savedTrials];
      this.syncedTrialIdsCount = savedTrials.length;
    }
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ 0x9e3779b9) >>> 0,
    );
    this.applyMatchPalettes();
    this.renderer.resetTransientVfx();
    void this.renderer.preloadMatchAssets(this.state.stageId, [this.p1Fighter, this.p2Fighter]);
    void this.audio.preloadStageMusic(this.state.stageId);
    this.hud.resetDrainBars();
    if (withSplash) this.mountSplash();
    else if (!isEndless) this.audio.playAnnouncerRound(this.state);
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
      matchLabel: this.activeDailyChallenge
        ? `DAILY CHALLENGE · ${this.activeDailyChallenge.modifierTitle}`
        : this.mode === 'arcade'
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
    const nextOpponent = this.arcadeLadder[fight - 1];
    if (nextOpponent) {
      const nextStage = this.arcadeStages[fight - 1] ?? getArcadeStageForOpponent(nextOpponent);
      void this.renderer.preloadMatchAssets(nextStage, [this.p1Fighter, nextOpponent]);
      void this.audio.preloadStageMusic(nextStage);
    }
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
    this.cutscene?.dispose();
    this.endingsGallery?.dispose();
    this.recordsModal?.dispose();
    this.travel = null;
    this.splash = null;
    this.ending = null;
    this.cutscene = null;
    this.endingsGallery = null;
    this.recordsModal = null;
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
    if (this.mode === 'arcade') {
      const isPostLossContinue =
        this.state.phase === 'matchEnd' && !this.canAdvanceArcadeStage() && !this.isArcadeCleared();
      if (isPostLossContinue) {
        this.arcadeContinuesUsed += 1;
        this.runSave.continueArcadeAfterLoss(this.getArcadeSnapshotInput());
      } else if (this.state.phase === 'matchEnd' && this.canAdvanceArcadeStage()) {
        // Replaying a cleared stage should not double-count its rounds.
        this.arcadeRun.roundsWon = this.arcadeRunAtFightStart.roundsWon;
        this.arcadeRun.roundsLost = this.arcadeRunAtFightStart.roundsLost;
      }
      this.beginFight(false);
      return;
    }
    if (this.mode === 'survival') {
      this.rerollSurvivalPreview();
      this.runSave.startNewSurvivalRun(
        this.survivalRun,
        this.getSlotPaletteChoice(0, this.survivalRun.playerId),
        false,
      );
    }
    this.beginFight(this.mode === 'survival');
  }

  private returnToSelect(): void {
    this.leaveMatch('select');
  }

  private returnToTitle(): void {
    this.leaveMatch('title');
  }

  private leaveMatch(screen: 'select' | 'title'): void {
    const leavingInMatch = this.screen === 'playing' || this.screen === 'paused';
    if (leavingInMatch && !this.onlineFight) {
      if (this.mode === 'arcade') {
        const isDecliningContinue =
          this.state.phase === 'matchEnd' &&
          !this.canAdvanceArcadeStage() &&
          !this.isArcadeCleared();
        if (isDecliningContinue) {
          this.runSave.declineArcadeContinue();
        } else {
          this.runSave.saveAndQuitArcade(this.getArcadeSnapshotInput());
        }
      } else if (this.mode === 'survival') {
        if (this.survivalResult === 'win') {
          this.runSave.abandonSurvivalRun();
        } else if (this.survivalResult !== 'over') {
          this.runSave.saveAndQuitSurvival(
            this.survivalRun,
            this.getSlotPaletteChoice(0, this.survivalRun.playerId),
            this.survivalNewRecord,
          );
        }
      }
    }
    this.confirmModal = null;
    this.clearStageMusicPreloadTimer();
    this.cancelScenes();
    this.audio.unlock();
    this.audio.playUiSelect();
    this.audio.resetClutch();
    this.audio.setMusicScene('menu');
    this.rerollSurvivalPreview();
    this.winQuote = null;
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.tutorialSession = null;
    if (this.mode === 'tutorial') {
      this.mode = 'arcade';
      this.input.setMode('arcade');
    }
    if (screen === 'select') {
      this.menuFocusKey = `fighter:${this.p1Fighter}`;
    } else if (this.runSave.loadArcadeRun()) {
      this.menuFocusKey = 'resume:arcade';
    } else if (this.runSave.loadSurvivalRun()) {
      this.menuFocusKey = 'resume:survival';
    } else {
      this.menuFocusKey = 'mode:arcade';
    }

    this.screen = screen;
    this.showMoveList = false;
    this.showTutorialSelect = false;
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

  private startRemapCapture(action: RemappableAction): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.remappingAction = action;
    this.remapNotice = null;
    this.menuFocusKey = `remap:${action}`;
    this.input.setKeyCaptureHandler((e) => this.handleRemapKeyDown(e));
    this.syncUi();
  }

  private cancelRemapCapture(playSfxAndSync: boolean): void {
    if (this.remappingAction === null) return;
    const prevAction = this.remappingAction;
    this.remappingAction = null;
    this.input.setKeyCaptureHandler(null);
    this.menuFocusKey = `remap:${prevAction}`;
    if (playSfxAndSync) {
      this.audio.playUiSelect();
      this.syncUi();
    }
  }

  private handleRemapKeyDown(e: KeyboardEvent): boolean {
    if (this.remappingAction === null) return false;
    if (e.repeat) return true;
    if (e.code === 'Escape') {
      this.cancelRemapCapture(true);
      return true;
    }

    const action = this.remappingAction;
    const currentBindings =
      this.settings.get().keyBindings ?? getDefaultP1KeyBindings(this.input.getLayout());
    const result = rebindAction(currentBindings, action, e.code);

    if (result.rejectedReason) {
      this.remapNotice =
        result.rejectedReason === 'reserved'
          ? 'KEY RESERVED - TRY ANOTHER'
          : 'INVALID KEY - TRY ANOTHER';
      this.audio.playUiSelect();
      this.syncUi();
      return true;
    }

    if (result.changed) {
      this.settings.update({ keyBindings: result.bindings });
      this.input.setKeyBindings(result.bindings);
      if (result.swappedWith) {
        this.remapNotice = `SWAPPED WITH ${REMAPPABLE_ACTION_LABELS[result.swappedWith]}`;
      } else {
        this.remapNotice = `BOUND ${REMAPPABLE_ACTION_LABELS[action]} TO ${formatKeyCode(e.code)}`;
      }
    } else {
      this.remapNotice = `KEPT ${REMAPPABLE_ACTION_LABELS[action]} ON ${formatKeyCode(e.code)}`;
    }

    this.remappingAction = null;
    this.input.setKeyCaptureHandler(null);
    this.menuFocusKey = `remap:${action}`;
    this.audio.playUiConfirm();
    this.syncUi();
    return true;
  }

  private openSettings(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.cancelRemapCapture(false);
    this.showTutorialSelect = false;
    this.showSettings = true;
    this.settingsTab = 'general';
    this.remapNotice = null;
    this.menuFocusKey = 'settings:bgm';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private closeSettings(): void {
    if (!this.showSettings) return;
    this.audio.playUiSelect();
    this.cancelRemapCapture(false);
    this.showSettings = false;
    this.remapNotice = null;
    this.menuFocusKey =
      this.screen === 'paused'
        ? 'modal:settings'
        : this.screen === 'title'
          ? 'top:settings'
          : null;
    this.input.clearAllInputs();
    this.syncUi();
  }

  private getMenuFocusableButtons(): HTMLElement[] {
    const overlay = document.getElementById('overlay-layer');
    if (!overlay || !overlay.classList.contains('active')) return [];
    const all = Array.from(overlay.querySelectorAll<HTMLElement>('[data-nav-key]'));
    return all.filter((el) => {
      if ((el as HTMLButtonElement).disabled) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }

  private getDefaultMenuFocusKey(items: readonly HTMLElement[]): string | null {
    if (items.length === 0) return null;
    if (this.confirmModal) {
      return (
        items.find((el) => el.dataset.navKey === 'confirm:cancel')?.dataset.navKey ??
        items[0].dataset.navKey ??
        null
      );
    }
    if (this.showSettings) {
      const preferred = this.settingsTab === 'controls' ? 'remap:up' : 'settings:bgm';
      return (
        items.find((el) => el.dataset.navKey === preferred)?.dataset.navKey ??
        items[0].dataset.navKey ??
        null
      );
    }
    if (this.showTutorialSelect) {
      return (
        items.find((el) => el.dataset.navKey === 'tut-pick:basics')?.dataset.navKey ??
        items[0].dataset.navKey ??
        null
      );
    }
    if (this.screen === 'title') {
      return (
        items.find((el) => el.dataset.navKey === 'resume:arcade')?.dataset.navKey ??
        items.find((el) => el.dataset.navKey === 'resume:survival')?.dataset.navKey ??
        items.find((el) => el.dataset.navKey === 'mode:arcade')?.dataset.navKey ??
        items[0].dataset.navKey ??
        null
      );
    }
    if (this.screen === 'select') {
      const picked = this.activeSelectSlot === 0 ? this.p1Fighter : this.p2Fighter;
      return items.find((el) => el.dataset.navKey === `fighter:${picked}`)?.dataset.navKey ?? items[0].dataset.navKey ?? null;
    }
    if (this.screen === 'paused') {
      return items.find((el) => el.dataset.navKey === 'modal:resume')?.dataset.navKey ?? items[0].dataset.navKey ?? null;
    }
    return items[0].dataset.navKey ?? null;
  }

  private applyMenuFocus(): HTMLElement | null {
    const overlay = document.getElementById('overlay-layer');
    if (!overlay) return null;
    overlay.querySelectorAll('.gp-focused').forEach((el) => el.classList.remove('gp-focused'));
    const items = this.getMenuFocusableButtons();
    if (items.length === 0) return null;

    let target =
      (this.menuFocusKey
        ? items.find((el) => el.dataset.navKey === this.menuFocusKey)
        : undefined) ?? null;

    if (!target) {
      const fallbackKey = this.getDefaultMenuFocusKey(items);
      this.menuFocusKey = fallbackKey;
      target =
        (fallbackKey ? items.find((el) => el.dataset.navKey === fallbackKey) : undefined) ??
        items[0];
    }

    target.classList.add('gp-focused');
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return target;
  }

  private handleMenuAction(
    action: MenuKeyAction | GamepadMenuAction,
    source: 'keyboard' | 'gamepad',
  ): boolean {
    if (this.onlineHub) {
      return this.onlineHub.handleGamepadAction(action);
    }
    if (this.cutscene) {
      if (action === 'confirm') this.cutscene.advance();
      else if (action === 'start') {
        if (this.cutscene.isPaused()) this.cutscene.resume();
        else this.cutscene.skip();
      } else if (action === 'back') this.cutscene.skip();
      return true;
    }
    if (this.endingsGallery) {
      this.endingsGallery.handleAction(action);
      return true;
    }
    if (this.recordsModal) {
      this.recordsModal.handleAction(action);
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
      if (action === 'confirm' || action === 'start') {
        if (this.travel?.isPaused()) this.travel.resume();
        else skippable.skip();
      } else if (action === 'back') this.returnToSelect();
      return true;
    }

    if (this.confirmModal) {
      this.menuFocusActive = true;
      if (action === 'back') {
        this.cancelActiveModal();
        return true;
      }
      const items = this.getMenuFocusableButtons();
      if (items.length === 0) return true;
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const current = this.applyMenuFocus();
        const next = findNextFocusableInDirection(items, current, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }
      if (action === 'confirm' || action === 'start') {
        const target = this.applyMenuFocus();
        target?.click();
        return true;
      }
      return true;
    }

    const isMatchEndModal =
      !this.onlineFight &&
      !this.isArcadeCleared() &&
      this.screen === 'playing' &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;
    const isTutorialEndModal = this.screen === 'playing' && this.isTutorialComplete();

    // Active fighting gameplay: let combat input and Start/Esc pause handler run
    if (
      this.screen === 'playing' &&
      !this.showMoveList &&
      !this.showSettings &&
      !this.showTutorialSelect &&
      !isMatchEndModal &&
      !isTutorialEndModal
    ) {
      return false;
    }

    this.menuFocusActive = true;

    // Settings modal overlay
    if (this.showSettings) {
      if (this.remappingAction !== null) {
        if (action === 'back') {
          this.cancelRemapCapture(true);
        }
        return true;
      }
      if (action === 'back' || action === 'start') {
        this.closeSettings();
        return true;
      }
      if (action === 'lb' || action === 'rb') {
        const nextTab: SettingsTab = this.settingsTab === 'general' ? 'controls' : 'general';
        this.settingsTab = nextTab;
        this.remapNotice = null;
        this.menuFocusKey =
          nextTab === 'controls' ? 'settings:tab:controls' : 'settings:tab:general';
        this.audio.playUiSelect();
        this.syncUi();
        return true;
      }

      const items = this.getMenuFocusableButtons();
      if (items.length === 0) return true;
      const focused = this.applyMenuFocus();
      const volControl = focused?.dataset.volControl;
      if ((action === 'left' || action === 'right') && (volControl === 'music' || volControl === 'sfx')) {
        const delta = action === 'left' ? -0.1 : 0.1;
        if (volControl === 'music') {
          this.audio.setMusicVolume(this.audio.getMusicVolume() + delta);
          this.settings.update({ musicVolume: this.audio.getMusicVolume() });
        } else {
          this.audio.setSfxVolume(this.audio.getSfxVolume() + delta);
          this.settings.update({ sfxVolume: this.audio.getSfxVolume() });
        }
        const pct = Math.round(
          (volControl === 'music' ? this.audio.getMusicVolume() : this.audio.getSfxVolume()) * 100,
        );
        const slider = document.querySelector<HTMLInputElement>(`[data-vol-slider="${volControl}"]`);
        const pctEl = document.querySelector<HTMLElement>(`[data-vol-pct="${volControl}"]`);
        if (slider) syncVolumeSliderVisual(slider, pct);
        if (pctEl) pctEl.textContent = `${pct}%`;
        this.audio.playUiSelect();
        return true;
      }
      if (
        (action === 'left' || action === 'right') &&
        focused?.dataset.settingsAction === 'screen-shake'
      ) {
        const delta: 1 | -1 = action === 'left' ? -1 : 1;
        const cur = this.settings.get();
        const updated = this.settings.update({
          screenShake: cycleScreenShake(cur.screenShake, delta),
        });
        this.renderer.setVisualSettings({
          screenShake: updated.screenShake,
          reducedFlashes: updated.reducedFlashes,
        });
        this.audio.playUiSelect();
        this.syncUi();
        return true;
      }
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const next = findNextFocusableInDirection(items, focused, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }
      if (action === 'confirm') {
        focused?.click();
        return true;
      }
      return true;
    }

    // Move List overlay
    if (this.showMoveList) {
      if (action === 'back' || action === 'start') {
        this.closeMoveList();
        return true;
      }
      const scrollEl = document.querySelector<HTMLElement>('.movelist-scroll');
      const systemEl = document.querySelector<HTMLElement>('.system-list');
      if (action === 'down') {
        scrollEl?.scrollBy({ top: 96, behavior: 'smooth' });
        systemEl?.scrollBy({ top: 96, behavior: 'smooth' });
        return true;
      }
      if (action === 'up') {
        scrollEl?.scrollBy({ top: -96, behavior: 'smooth' });
        systemEl?.scrollBy({ top: -96, behavior: 'smooth' });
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
      if (action === 'confirm' && source === 'keyboard') {
        const layoutBtn = document.querySelector<HTMLElement>('[data-ml-layout]');
        layoutBtn?.click();
        return true;
      }
      return true;
    }

    // Tutorial Track Picker modal overlay
    if (this.showTutorialSelect) {
      if (action === 'back') {
        this.closeTutorialSelect();
        return true;
      }
      const items = this.getMenuFocusableButtons();
      if (items.length === 0) return true;
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const current = this.applyMenuFocus();
        const next = findNextFocusableInDirection(items, current, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }
      if (action === 'confirm' || action === 'start') {
        const target = this.applyMenuFocus();
        target?.click();
        return true;
      }
      return true;
    }

    // Title Screen (modes + topbar settings)
    if (this.screen === 'title') {
      if (!this.preloadReady) return true;
      const items = this.getMenuFocusableButtons();
      if (items.length === 0) return true;

      if (action === 'back') {
        if (this.menuFocusKey?.startsWith('top:')) {
          this.menuFocusKey = 'mode:arcade';
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const current = this.applyMenuFocus();
        const next = findNextFocusableInDirection(items, current, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }

      if (action === 'confirm' || action === 'start') {
        const target = this.applyMenuFocus();
        if (!target) return true;
        const navKey = target.dataset.navKey ?? '';
        target.click();
        if (navKey.startsWith('top:')) {
          this.menuFocusKey = navKey;
          requestAnimationFrame(() => this.applyMenuFocus());
        } else {
          requestAnimationFrame(() => this.applyMenuFocus());
        }
        return true;
      }
      return true;
    }

    // Character Select Screen (Header/Settings, Palettes, Slot/Difficulty/Random, Roster, Stage Select, Fight CTA)
    if (this.screen === 'select') {
      if (action === 'back') {
        this.returnToTitle();
        return true;
      }
      if (action === 'lb' || action === 'rb') {
        this.cycleStage(action === 'lb' ? -1 : 1);
        return true;
      }
      if (action === 'start') {
        this.startMatch();
        return true;
      }

      const items = this.getMenuFocusableButtons();
      if (items.length === 0) return true;

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const current = this.applyMenuFocus();
        const next = findNextFocusableInDirection(items, current, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }

      if (action === 'confirm') {
        const target = this.applyMenuFocus();
        if (!target) return true;
        const fighterId = target.dataset.csFighter as FighterId | undefined;
        if (fighterId) {
          const currentPicked =
            this.activeSelectSlot === 0 ? this.p1Fighter : this.p2Fighter;
          if (fighterId === currentPicked) {
            if (!isSoloMode(this.mode) && this.activeSelectSlot === 0) {
              this.activeSelectSlot = 1;
              this.menuFocusKey = `fighter:${this.p2Fighter}`;
              this.audio.playUiConfirm();
              this.syncUi();
            } else {
              this.startMatch();
            }
          } else {
            this.menuFocusKey = target.dataset.navKey ?? null;
            target.click();
          }
          return true;
        }
        this.menuFocusKey = target.dataset.navKey ?? null;
        target.click();
        return true;
      }
      return true;
    }

    // Pause Menu, Tutorial Complete Modal, & Post-Match Modal
    if (this.screen === 'paused' || isMatchEndModal || isTutorialEndModal) {
      const items = this.getMenuFocusableButtons();
      if (action === 'back') {
        if (this.screen === 'paused') {
          this.resumeMatch();
        } else if (isTutorialEndModal) {
          this.returnToTitle();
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

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const current = this.applyMenuFocus();
        const next = findNextFocusableInDirection(items, current, action);
        if (next) {
          this.menuFocusKey = next.dataset.navKey ?? null;
          this.audio.playUiSelect();
          this.applyMenuFocus();
        }
        return true;
      }

      if (action === 'confirm') {
        const target = this.applyMenuFocus();
        if (!target) return true;
        const navKey = target.dataset.navKey ?? '';
        this.menuFocusKey = navKey.startsWith('pause:') ? navKey : null;
        target.click();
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
    this.activeDailyChallenge = null;
    this.dailyMatchOutcome = null;
    this.dailyNewlyCompleted = false;
    this.input.clearAllInputs();
    this.onlineHub = { dispose: () => {}, handleGamepadAction: () => true }; // reserve while the chunk loads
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
        this.clearStageMusicPreloadTimer();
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
        void this.renderer.preloadMatchAssets(cfg.state.stageId, [
          cfg.state.fighters[0].fighterId,
          cfg.state.fighters[1].fighterId,
        ]);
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
    if (this.travel || this.splash || this.ending || this.cutscene || this.endingsGallery || this.recordsModal) return;
    if (this.confirmModal) {
      this.cancelActiveModal();
      return;
    }
    if (this.showMoveList) {
      this.closeMoveList();
      return;
    }
    if (this.showSettings) {
      this.closeSettings();
      return;
    }
    if (this.showTutorialSelect) {
      this.closeTutorialSelect();
      return;
    }
    if (this.screen === 'select') {
      this.returnToTitle();
      return;
    }
    if (this.screen === 'title') {
      if (this.menuFocusKey?.startsWith('top:')) {
        this.menuFocusKey = 'mode:arcade';
        this.menuFocusActive = true;
        this.audio.playUiSelect();
        this.applyMenuFocus();
      }
      return;
    }
    if (this.screen === 'playing' && this.isTutorialComplete()) {
      this.returnToTitle();
      return;
    }
    if (
      this.screen === 'playing' &&
      !this.isArcadeCleared() &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES
    ) {
      if (this.activeDailyChallenge) this.returnToTitle();
      else this.returnToSelect();
      return;
    }
    if (this.screen === 'playing' && this.state.phase !== 'matchEnd') {
      this.audio.playUiSelect();
      this.screen = 'paused';
      this.menuFocusKey = 'modal:resume';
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
    if (this.travel || this.splash || this.ending || this.cutscene) return;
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

    if (this.mode === 'tutorial' && this.tutorialSession) {
      if (this.tutorialSession.phase === 'complete') {
        return;
      }
      const p1Input = this.input.samplePlayer1();
      const p2Input = computeTutorialDummyInput(this.tutorialSession, this.state);
      this.advance([p1Input, p2Input]);
      const tutRes = stepTutorial(this.tutorialSession, this.state);
      this.input.setSuperReady(this.state.fighters[0].superMeter >= MAX_SUPER_METER);
      if (tutRes.stepCompleted || tutRes.finished) {
        this.audio.playUiConfirm();
      }
      if (tutRes.finished) {
        this.input.clearAllInputs();
        this.menuFocusKey = this.tutorialTrack === 'basics' ? 'tut:advanced' : 'tut:arcade';
        this.records.recordTutorialCompleted();
        this.checkAchievements();
      }
      if (tutRes.stepCompleted || tutRes.advanced || tutRes.finished) {
        this.syncUi();
      }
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
    if (this.mode === 'training') {
      stepTrainingTracker(this.trainingTracker, this.state, inputs[0]);
      const clearedIds = this.trainingTracker.trialProgress.clearedTrialIds;
      if (!this.onlineFight && clearedIds.length > this.syncedTrialIdsCount) {
        let added = false;
        for (const id of clearedIds) {
          if (this.records.recordClearedTrial(id)) added = true;
        }
        this.syncedTrialIdsCount = clearedIds.length;
        if (added) this.checkAchievements();
      }
    }
    if (this.isTrackedOfflineMatchMode()) {
      const telemetry = this.matchTelemetry.observeStep(prevPhase, this.state);
      if (
        telemetry.parriesDelta > 0 ||
        telemetry.perfectRoundAwarded ||
        telemetry.superKoAwarded ||
        telemetry.newComboPeak !== null
      ) {
        this.records.recordCombatStats({
          parries: telemetry.parriesDelta,
          perfectRounds: telemetry.perfectRoundAwarded ? 1 : 0,
          superFinishes: telemetry.superKoAwarded ? 1 : 0,
          maxCombo: telemetry.newComboPeak ?? undefined,
        });
        this.checkAchievements();
      }
    }
        this.audio.handleStepEvents(prevAudio, this.state, this.onlineFight?.slot ?? null);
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

    // A cutscene covers the whole screen and draws itself, so the arena behind it can rest
    if (this.cutscene) {
      requestAnimationFrame(this.loop);
      return;
    }

    // Render crisp Canvas + update live HUD bars or live preview canvases
    const matchEndModalVisible =
      !this.isArcadeCleared() &&
      this.screen === 'playing' &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;
    const onlineMatchEndOverride =
      this.onlineFight &&
      this.state.phase === 'matchEnd' &&
      (this.state.matchWinner === 0 || this.state.matchWinner === 1)
        ? {
            text: this.state.matchWinner === this.onlineFight.slot ? 'YOU WIN!' : 'YOU LOSE',
          }
        : undefined;
    this.renderer.render(this.state, {
      suppressMatchEndBanner: matchEndModalVisible,
      matchEndBannerOverride: onlineMatchEndOverride,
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
