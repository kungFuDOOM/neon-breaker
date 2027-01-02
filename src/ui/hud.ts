import { AiDifficulty } from '../engine/ai';
import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import type { DailyChallengeSpec } from '../engine/dailyChallenge';
import {
  formatMoveDescription,
  formatMoveInput,
  getControlButtonMap,
  getMoveListDeviceSummary,
  getSystemGuideGroups,
  type ActiveInputDevice,
  type ControlLabelContext,
} from '../engine/controlLabels';
import { ARCADE_FINAL_BOSS_ID, FIGHTER_LIST, getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import {
  getFighterPalette,
  MASTERY_TIERS,
  PALETTE_ORDER,
  type PaletteId,
} from '../engine/palettes';
import {
  getMasteryRankForClears,
  getNextMilestoneForClears,
  getUnlockedTiersForClears,
  isTierUnlockedForClears,
} from '../engine/progress';
import {
  formatArcadeResumeSubtitle,
  formatSurvivalResumeSubtitle,
  resolveSavedPalette,
  type SavedArcadeRun,
  type SavedSurvivalRun,
} from '../engine/runSave';
import { getStageDef, STAGE_LIST } from '../engine/stages';
import { getTitleStageForPair } from '../engine/titleRotation';
import type { TutorialHudSnapshot, TutorialTrackId } from '../engine/tutorial';
import {
  computeFrameTimelineSegments,
  createDamageTrail,
  formatSliderPct,
  resetDamageTrail,
  stepDamageTrail,
  syncVolumeSliderVisual,
  type DamageTrail,
} from '../engine/hudPolish';
import { GameMode, SinglePlayerLayout } from '../engine/input';
import {
  formatKeyCode,
  getDefaultP1KeyBindings,
  REMAPPABLE_ACTION_LABELS,
  REMAPPABLE_ACTIONS,
  type P1KeyBindings,
  type RemappableAction,
  type ScreenShakeSetting,
} from '../engine/settings';
import { getFighterComboTrials } from '../engine/comboTrials';
import {
  directionToArrow,
  getDummyGuardLabel,
  type MoveFrameData,
  type TrainingTracker,
} from '../engine/trainingData';
import {
  DummyGuardMode,
  FighterDefinition,
  FighterId,
  GameState,
  MAX_SUPER_METER,
  MoveId,
  MoveListEntry,
  StageId,
} from '../engine/types';

export type ScreenMode = 'title' | 'select' | 'playing' | 'paused';
export type SettingsTab = 'general' | 'controls';

export interface PreviewCanvasRefs {
  p1: HTMLCanvasElement | null;
  p2: HTMLCanvasElement | null;
  splashLeft: HTMLCanvasElement | null;
  splashRight: HTMLCanvasElement | null;
}

export interface ConfirmModalSnapshot {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
}

export interface HudCallbacks {
  onEnterModeSelect: (mode: GameMode) => void;
  /** Opens the Tutorial Track Picker modal from the Title screen. */
  onOpenTutorialSelect: () => void;
  /** Closes the Tutorial Track Picker modal back to the Title screen. */
  onCloseTutorialSelect: () => void;
  /** Starts the chosen tutorial track (Basics or Advanced) from Step 1. */
  onStartTutorialTrack: (track: TutorialTrackId) => void;
  /** Restarts the active tutorial track from Step 1. */
  onRestartTutorial: () => void;
  /** Opens the (lazily loaded) Online multiplayer hub. */
  onOpenOnline: () => void;
  /** Opens the Endings Replay menu. */
  onOpenEndings: () => void;
  /** Opens the Records & Medals modal. */
  onOpenRecords?: () => void;
  /** Starts today's Daily Challenge directly from the Title screen. */
  onStartDailyChallenge?: () => void;
  onResumeArcadeRun: () => void;
  onAbandonArcadeRun: () => void;
  onResumeSurvivalRun: () => void;
  onAbandonSurvivalRun: () => void;
  onConfirmModalOk: () => void;
  onConfirmModalCancel: () => void;
  onBackToTitle: () => void;
  onSelectMode: (mode: GameMode) => void;
  onSelectDifficulty: (diff: AiDifficulty) => void;
  onSelectSlot: (slot: 0 | 1) => void;
  onSelectFighter: (player: 0 | 1, id: FighterId) => void;
  onRandomFighter: () => void;
  onSelectStage: (stageId: StageId) => void;
  onStartFight: () => void;
  onNextArcadeStage: () => void;
  onNextSurvivalFight: () => void;
  /** Mastery palette tier selection for the given side on Character Select. */
  onSelectPalette: (slot: 0 | 1, palette: PaletteId) => void;
  onResume: () => void;
  onRematch: () => void;
  onBackToSelect: () => void;
  /** Leaves the match for the title menu. */
  onQuitToTitle: () => void;
  onTogglePause: () => void;
  onOpenMoveList: (player?: 0 | 1) => void;
  onCloseMoveList: () => void;
  onSelectMoveListTab: (player: 0 | 1) => void;
  onSelectMoveListFighter: (id: FighterId) => void;
  onToggleHitboxes: () => void;
  onToggleDummyGuard: () => void;
  onToggleFrameData: () => void;
  onToggleInputHistory: () => void;
  onToggleComboTrials: () => void;
  onPrevComboTrial: () => void;
  onNextComboTrial: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onSetSfxVolume: (volume: number) => void;
  onSetMusicVolume: (volume: number) => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onSelectSettingsTab: (tab: SettingsTab) => void;
  onCycleScreenShake: (delta?: 1 | -1) => void;
  onToggleReducedFlashes: () => void;
  onStartRemapAction: (action: RemappableAction) => void;
  onCancelRemapAction: () => void;
  onResetKeyBindings: () => void;
  onToggleLayout: () => void;
  onToggleTouchUi: () => void;
  onToggleControlsBar: () => void;
}

export interface SurvivalUiState {
  /** Wins so far. Already includes the fight just won while `result` is 'win'. */
  streak: number;
  best: number;
  isNewRecord: boolean;
  /** Outcome shown on the match-end screen; null while fighting. */
  result: 'win' | 'over' | null;
  nextOpponent: FighterId;
  /** Health carried into the next fight and the part of it just restored, 0..1. */
  healthRatio: number;
  healRatio: number;
  nextIsBossRush: boolean;
  /** The fight being played. */
  wave: number;
  isBossRush: boolean;
  isFinalBoss: boolean;
  /** 1-based pass through the roster. */
  loop: number;
}

export interface TitleDailySnapshot {
  spec: DailyChallengeSpec;
  completed: boolean;
  streak: number;
  bestStreak: number;
}

export interface ActiveDailyUiState {
  spec: DailyChallengeSpec;
  outcome: 'cleared' | 'lost' | 'missed_super_finish' | null;
  streak: number;
  newlyCompleted: boolean;
}

export interface UiConfigSnapshot {
  screen: ScreenMode;
  mode: GameMode;
  difficulty: AiDifficulty;
  p1Fighter: FighterId;
  p2Fighter: FighterId;
  activeSelectSlot: 0 | 1;
  arcadePreviewOpponent: FighterId;
  arcadeLadderCount: number;
  stageId: StageId;
  stageLocked?: boolean;
  arcadeStage: number;
  arcadeTotalStages: number;
  isFinalBossStage: boolean;
  isNextStageFinalBoss: boolean;
  canAdvanceArcade: boolean;
  preloadReady: boolean;
  preloadLoaded: number;
  preloadTotal: number;
  layout: SinglePlayerLayout;
  activeInputDevice: ActiveInputDevice;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  screenShake?: ScreenShakeSetting;
  reducedFlashes?: boolean;
  keyBindings?: P1KeyBindings | null;
  showSettings: boolean;
  settingsTab?: SettingsTab;
  remappingAction?: RemappableAction | null;
  remapNotice?: string | null;
  showTutorialSelect?: boolean;
  touchUiEnabled: boolean;
  controlsCollapsed: boolean;
  gamepadConnectedCount: number;
  debugHitboxes: boolean;
  dummyGuardMode: DummyGuardMode;
  showFrameData: boolean;
  showInputHistory: boolean;
  showComboTrials: boolean;
  trainingTracker?: TrainingTracker;
  showMoveList: boolean;
  moveListTab: 0 | 1;
  moveListFighter: FighterId;
  showMatchEndModal: boolean;
  matchEndTitle: string;
  matchEndSubtitle: string;
  /** Active Guided Basics Tutorial snapshot when in tutorial mode, else null. */
  tutorial: TutorialHudSnapshot | null;
  /** Looks worn by [P1, P2] after the mirror-match rule is applied. */
  palettes: [PaletteId, PaletteId];
  /** Fighters whose Arcade run has been cleared at least once. */
  clearedFighters: readonly FighterId[];
  /** Total Arcade clears per fighter (drives 1/3/5/10 mastery badges & palette unlocks). */
  clearCounts: Partial<Record<FighterId, number>>;
  /** Best Arcade clear time per cleared fighter, formatted for display. */
  bestClearTimes: Partial<Record<FighterId, string>>;
  /** Portrait image URL for a fighter in the given look. */
  portraitSrc: (id: FighterId, palette: PaletteId) => string;
  /** Winner's line for the match-end screen; null on a draw. */
  winQuote: { fighterId: FighterId; palette: PaletteId; text: string } | null;
  survivalBest: number;
  /** Arcade endings available in the Endings Replay menu. */
  unlockedEndings: number;
  /** Set only while a Survival run is active. */
  survival: SurvivalUiState | null;
  /** Set only during an online match: HUD name tags for [P1, P2]. */
  onlineTags?: [string, string];
  /** Set only during an online match: latest measured ping in ms, or null while pending. */
  onlinePingMs?: number | null;
  /** Saved offline Arcade run available to resume from Title. */
  savedArcadeRun?: SavedArcadeRun | null;
  /** Saved offline Survival run available to resume from Title. */
  savedSurvivalRun?: SavedSurvivalRun | null;
  /** Active confirmation modal (abandon or replace saved run). */
  confirmModal?: ConfirmModalSnapshot | null;
  /** Daily Challenge banner data shown on the Title screen. */
  dailyChallenge?: TitleDailySnapshot;
  /** Set only while a Daily Challenge match is active. */
  activeDaily?: ActiveDailyUiState | null;
  /** Unlocked/total medals badge shown on the Title topbar. */
  medalsSummary?: { unlocked: number; total: number };
}

export interface PingBadgeState {
  text: string;
  tier: 'good' | 'warn' | 'bad' | 'pending';
}

export function formatPingBadge(pingMs: number | null | undefined): PingBadgeState {
  if (pingMs == null || !Number.isFinite(pingMs)) {
    return { text: '--ms', tier: 'pending' };
  }
  const ms = Math.max(0, Math.round(pingMs));
  const tier: PingBadgeState['tier'] = ms < 80 ? 'good' : ms <= 150 ? 'warn' : 'bad';
  return { text: `${ms}ms`, tier };
}

/** Compact, device-aware keycap text for a Combo Trial step. */
export function formatComboTrialInputHint(
  moveId: MoveId,
  fallbackHint: string,
  ctx?: ControlLabelContext,
): string {
  if (!ctx) return fallbackHint;
  const b = getControlButtonMap(ctx);
  const isTouch = ctx.device === 'touch';

  switch (moveId) {
    case 'light':
    case 'light2':
    case 'light3':
      return b.light;
    case 'heavy':
    case 'kickFinisher':
      return b.heavy;
    case 'kick':
    case 'kick2':
      return b.kick;
    case 'crouchLight':
      return `↓+${b.light}`;
    case 'crouchHeavy':
      return `↓+${b.heavy}`;
    case 'sweep':
      return `↓+${b.kick}`;
    case 'forwardLight':
      return `→+${b.light}`;
    case 'forwardKick':
      return `→+${b.kick}`;
    case 'forwardHeavy':
      return `→+${b.heavy}`;
    case 'jumpAttack':
      return 'AIR';
    case 'airLight':
      return `j.${b.light}`;
    case 'airKick':
      return `j.${b.kick}`;
    case 'airHeavy':
      return `j.${b.heavy}`;
    case 'throw':
      return b.throw;
    case 'special1':
      return b.special1;
    case 'special2':
      return b.special2;
    case 'specialFwd':
      return `→+${b.special1}`;
    case 'specialDown':
      return `↘+${b.special1}`;
    case 'airSpecial1':
      return `AIR ${b.special1}`;
    case 'airSpecial2':
      return isTouch ? `AIR ←+${b.special1}` : `AIR ${b.special2}`;
    case 'exSpecial1':
      return isTouch ? `${b.heavy}+${b.special1}` : `${b.ex}+${b.special1}`;
    case 'exSpecial2':
      return isTouch ? `←+${b.heavy}+${b.special1}` : `${b.ex}+${b.special2}`;
    case 'exFollowup':
      return isTouch ? `${b.heavy}+${b.special1}` : b.ex;
    case 'super':
      return b.super;
    default:
      return fallbackHint;
  }
}

/** Renders the Training Frame Data console markup, including the proportional 3-segment timeline bar. */
export function renderFrameDataStripMarkup(data: MoveFrameData | null): string {
  if (!data) {
    return `
      <div class="fd-standby">
        <span class="fd-kicker">FRAME DATA</span>
        <span class="fd-hint">PERFORM ANY MOVE</span>
      </div>
    `;
  }

  const outcomeLabel = data.lastOutcome.toUpperCase();
  const hitCls = data.isKnockdown
    ? 'adv-kd'
    : data.onHit !== null && data.onHit > 0
      ? 'adv-plus'
      : data.onHit !== null && data.onHit < 0
        ? 'adv-minus'
        : 'adv-even';
  const blkCls = data.isThrow
    ? 'adv-even'
    : data.onBlock !== null && data.onBlock > 0
      ? 'adv-plus'
      : data.onBlock !== null && data.onBlock < 0
        ? 'adv-minus'
        : 'adv-even';

  const seg = computeFrameTimelineSegments(data.startup, data.active, data.recovery);

  return `
    <div class="fd-top-row">
      <div class="fd-move-group">
        <span class="fd-move-name">${data.moveName}</span>
        <span class="fd-outcome outcome-${data.lastOutcome}">${outcomeLabel}</span>
      </div>
      <div class="fd-metrics">
        <span class="fd-stat fd-stat-st"><span class="fd-lbl">ST</span><b>${data.startup}F</b></span>
        <span class="fd-stat fd-stat-act"><span class="fd-lbl">ACT</span><b>${data.active}F</b></span>
        <span class="fd-stat fd-stat-rec"><span class="fd-lbl">REC</span><b>${data.recovery}F</b></span>
        <span class="fd-stat"><span class="fd-lbl">TOT</span><b>${data.totalFrames}F</b></span>
      </div>
      <div class="fd-adv-group">
        <span class="fd-stat"><span class="fd-lbl">HIT</span><b class="fd-adv-pill ${hitCls}">${data.onHitText}</b></span>
        <span class="fd-stat"><span class="fd-lbl">BLK</span><b class="fd-adv-pill ${blkCls}">${data.onBlockText}</b></span>
      </div>
    </div>
    <div class="fd-timeline" role="img" aria-label="Startup ${data.startup}F, Active ${data.active}F, Recovery ${data.recovery}F">
      <span class="fd-seg fd-seg-st" style="width: ${seg.startupPct}%"></span>
      <span class="fd-seg fd-seg-act" style="width: ${seg.activePct}%"></span>
      <span class="fd-seg fd-seg-rec" style="width: ${seg.recoveryPct}%"></span>
      <span class="fd-timeline-ticks" aria-hidden="true"></span>
    </div>
  `;
}

/** Renders the neon-arcade Audio Mixer & Controls panel shared by Settings and Pause modals. */
export function renderAudioSettingsMarkup(
  config: Pick<UiConfigSnapshot, 'bgmEnabled' | 'sfxEnabled' | 'musicVolume' | 'sfxVolume' | 'layout'> & {
    keyBindings?: P1KeyBindings | null;
  },
  opts: { showLayout: boolean; includeNavKeys?: boolean },
): string {
  const musicPct = Math.round(
    (Number.isFinite(config.musicVolume) ? Math.max(0, Math.min(1, config.musicVolume)) : 0) * 100,
  );
  const sfxPct = Math.round(
    (Number.isFinite(config.sfxVolume) ? Math.max(0, Math.min(1, config.sfxVolume)) : 0) * 100,
  );
  const musicSliderPct = formatSliderPct(musicPct);
  const sfxSliderPct = formatSliderPct(sfxPct);
  const hasCustomKeys = Boolean(config.keyBindings);

  const keyPreviewHtml = hasCustomKeys
    ? '<span class="settings-key-preview" aria-hidden="true"><kbd>CUSTOM</kbd></span>'
    : config.layout === 'standard'
      ? '<span class="settings-key-preview" aria-hidden="true"><kbd>WASD</kbd><span class="key-plus">+</span><kbd>J</kbd><kbd>K</kbd><kbd>L</kbd></span>'
      : '<span class="settings-key-preview" aria-hidden="true"><kbd>←↑↓→</kbd><span class="key-plus">+</span><kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd></span>';

  const navBgm = opts.includeNavKeys ? ' data-nav-key="settings:bgm"' : '';
  const navSfx = opts.includeNavKeys ? ' data-nav-key="settings:sfx"' : '';
  const navLayout = opts.includeNavKeys ? ' data-nav-key="settings:layout"' : '';

  const layoutHtml = opts.showLayout
    ? `
      <div class="settings-section-kicker">CONTROLS</div>
      <div class="pause-settings-row layout-row">
        <div class="settings-layout-info">
          <span class="settings-row-label">1P KEYS</span>
          ${keyPreviewHtml}
        </div>
        <button type="button" class="util-btn active settings-toggle-btn settings-layout-btn" data-settings-action="layout"${navLayout}>
          ${hasCustomKeys ? 'CUSTOM' : config.layout === 'standard' ? 'WASD + JKL' : 'ARROWS + ZXC'}
        </button>
      </div>
    `
    : '';

  return `
    <div class="pause-audio-settings" role="group" aria-label="Audio Settings">
      <div class="settings-section-kicker">AUDIO MIXER</div>
      <div class="pause-settings-row ${config.bgmEnabled ? '' : 'is-muted'}">
        <button
          type="button"
          class="util-btn settings-toggle-btn ${config.bgmEnabled ? 'active' : 'muted'}"
          data-settings-action="bgm"
          data-vol-control="music"${navBgm}
        >
          ${config.bgmEnabled ? 'MUSIC' : 'MUTE'}
        </button>
        <input
          type="range"
          id="pause-music-vol"
          class="vol-slider ${config.bgmEnabled ? '' : 'is-muted'}"
          data-vol-slider="music"
          min="0"
          max="100"
          step="5"
          value="${musicPct}"
          style="--slider-pct: ${musicSliderPct}"
          aria-label="Music Volume"
        />
        <span class="vol-pct" data-vol-pct="music">${musicPct}%</span>
      </div>
      <div class="pause-settings-row ${config.sfxEnabled ? '' : 'is-muted'}">
        <button
          type="button"
          class="util-btn settings-toggle-btn ${config.sfxEnabled ? 'active' : 'muted'}"
          data-settings-action="sfx"
          data-vol-control="sfx"${navSfx}
        >
          ${config.sfxEnabled ? 'SFX' : 'MUTE'}
        </button>
        <input
          type="range"
          id="pause-sfx-vol"
          class="vol-slider ${config.sfxEnabled ? '' : 'is-muted'}"
          data-vol-slider="sfx"
          min="0"
          max="100"
          step="5"
          value="${sfxPct}"
          style="--slider-pct: ${sfxSliderPct}"
          aria-label="Sound Effects Volume"
        />
        <span class="vol-pct" data-vol-pct="sfx">${sfxPct}%</span>
      </div>
      ${layoutHtml}
    </div>
  `;
}

export function renderSettingsModalMarkup(
  config: Pick<
    UiConfigSnapshot,
    | 'bgmEnabled'
    | 'sfxEnabled'
    | 'musicVolume'
    | 'sfxVolume'
    | 'layout'
    | 'touchUiEnabled'
    | 'gamepadConnectedCount'
    | 'screenShake'
    | 'reducedFlashes'
    | 'keyBindings'
    | 'settingsTab'
    | 'remappingAction'
    | 'remapNotice'
  >,
): string {
  const tab: SettingsTab = config.settingsTab ?? 'general';
  const screenShake: ScreenShakeSetting = config.screenShake ?? 'full';
  const reducedFlashes = Boolean(config.reducedFlashes);
  const remappingAction = config.remappingAction ?? null;
  const remapNotice = config.remapNotice ?? null;
  const activeBindings = config.keyBindings ?? getDefaultP1KeyBindings(config.layout);

  const shakeLabel =
    screenShake === 'off' ? 'OFF' : screenShake === 'low' ? 'LOW' : 'FULL';

  const closeHint = config.touchUiEnabled
    ? 'TAP DONE TO RETURN'
    : config.gamepadConnectedCount > 0
      ? 'LB/RB SWITCH TABS · B OR ESC TO CLOSE'
      : 'PRESS ESC TO CLOSE';

  const generalBodyHtml = `
    ${renderAudioSettingsMarkup(config, {
      showLayout: !config.touchUiEnabled,
      includeNavKeys: true,
    })}
    <div class="pause-audio-settings settings-comfort-panel" role="group" aria-label="Visual Comfort Settings">
      <div class="settings-section-kicker">VISUAL COMFORT</div>
      <div class="settings-comfort-row">
        <div class="settings-comfort-info">
          <span class="settings-row-label">SCREEN SHAKE</span>
          <span class="settings-row-hint">CAMERA &amp; HIT IMPACT SHAKE</span>
        </div>
        <button
          type="button"
          class="util-btn settings-toggle-btn settings-comfort-btn shake-${screenShake} ${screenShake === 'off' ? 'muted' : 'active'}"
          data-settings-action="screen-shake"
          data-nav-key="settings:shake"
          aria-label="Screen Shake Intensity: ${shakeLabel}"
        >
          ${shakeLabel}
        </button>
      </div>
      <div class="settings-comfort-row">
        <div class="settings-comfort-info">
          <span class="settings-row-label">REDUCED FLASHES</span>
          <span class="settings-row-hint">CALMS STROBES, LIGHTNING &amp; HIT FLASH</span>
        </div>
        <button
          type="button"
          class="util-btn settings-toggle-btn settings-comfort-btn ${reducedFlashes ? 'active' : ''}"
          data-settings-action="reduced-flashes"
          data-nav-key="settings:flashes"
          aria-pressed="${reducedFlashes ? 'true' : 'false'}"
        >
          ${reducedFlashes ? 'ON' : 'OFF'}
        </button>
      </div>
    </div>
    ${
      !config.touchUiEnabled
        ? `<div class="settings-remap-shortcut">
             <button type="button" class="util-btn settings-toggle-btn settings-jump-remap-btn" data-settings-tab="controls" data-nav-key="settings:open-remap">
               CUSTOMIZE P1 KEY REMAP
             </button>
           </div>`
        : ''
    }
  `;

  let noticeClass = 'is-idle';
  let noticeText = config.touchUiEnabled
    ? 'CONNECT A KEYBOARD TO REMAP P1 KEYS'
    : 'SELECT AN ACTION TO REBIND P1 KEYS (1P MODES)';
  if (remappingAction) {
    noticeClass = 'is-listening';
    noticeText = `PRESS A KEY FOR ${REMAPPABLE_ACTION_LABELS[remappingAction]} (ESC TO CANCEL)`;
  } else if (remapNotice) {
    if (remapNotice.includes('RESERVED') || remapNotice.includes('INVALID')) {
      noticeClass = 'is-alert';
    } else if (remapNotice.includes('SWAPPED')) {
      noticeClass = 'is-swap';
    } else {
      noticeClass = 'is-ok';
    }
    noticeText = remapNotice;
  }

  const remapGridHtml = REMAPPABLE_ACTIONS.map((action) => {
    const isListening = remappingAction === action;
    const keyLabel = isListening ? 'PRESS KEY' : formatKeyCode(activeBindings[action]);
    return `
      <button
        type="button"
        class="remap-row-btn ${isListening ? 'is-listening' : ''}"
        data-remap-action="${action}"
        data-nav-key="remap:${action}"
        aria-label="Rebind ${REMAPPABLE_ACTION_LABELS[action]}: currently ${formatKeyCode(activeBindings[action])}"
      >
        <span class="remap-action-name">${REMAPPABLE_ACTION_LABELS[action]}</span>
        <kbd class="remap-keycap">${keyLabel}</kbd>
      </button>
    `;
  }).join('');

  const controlsBodyHtml = `
    <div class="pause-audio-settings settings-remap-panel" role="group" aria-label="P1 Key Remapping">
      <div class="settings-section-kicker">P1 KEYBOARD REMAP</div>
      <div class="remap-notice ${noticeClass}" role="status" aria-live="polite">
        <span class="remap-notice-text">${noticeText}</span>
        ${
          remappingAction
            ? '<button type="button" class="util-btn remap-cancel-btn" data-settings-action="cancel-remap" data-nav-key="remap:cancel">CANCEL</button>'
            : ''
        }
      </div>
      <div class="remap-grid">
        ${remapGridHtml}
      </div>
      <div class="remap-actions-row">
        <button
          type="button"
          class="util-btn settings-toggle-btn remap-preset-btn"
          data-settings-action="layout"
          data-nav-key="settings:remap-preset"
        >
          PRESET: ${config.layout === 'standard' ? 'WASD + JKL' : 'ARROWS + ZXC'}
        </button>
        <button
          type="button"
          class="util-btn settings-toggle-btn remap-reset-btn"
          data-settings-action="reset-keys"
          data-nav-key="settings:reset-keys"
        >
          RESET DEFAULTS
        </button>
      </div>
    </div>
  `;

  return `
    <div class="overlay-backdrop">
      <div class="modal-card settings-card" role="dialog" aria-modal="true" aria-label="Settings">
        <div class="modal-title">SETTINGS</div>
        <div class="modal-sub">${closeHint}</div>
        <div class="settings-tabs" role="tablist" aria-label="Settings Sections">
          <button
            type="button"
            role="tab"
            aria-selected="${tab === 'general' ? 'true' : 'false'}"
            class="settings-tab-btn ${tab === 'general' ? 'active' : ''}"
            data-settings-tab="general"
            data-nav-key="settings:tab:general"
          >
            GENERAL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="${tab === 'controls' ? 'true' : 'false'}"
            class="settings-tab-btn ${tab === 'controls' ? 'active' : ''}"
            data-settings-tab="controls"
            data-nav-key="settings:tab:controls"
          >
            KEY REMAP${config.keyBindings ? ' *' : ''}
          </button>
        </div>
        <div class="settings-scroll-body">
          ${tab === 'controls' ? controlsBodyHtml : generalBodyHtml}
        </div>
        <div class="modal-actions">
          <button type="button" class="modal-btn primary" data-modal="close-settings" data-nav-key="settings:done"><span>DONE</span></button>
        </div>
      </div>
    </div>
  `;
}

export function getTitleStartHint(opts: {
  touchUiEnabled: boolean;
  gamepadConnectedCount: number;
  hasSavedArcade?: boolean;
}): string {
  if (opts.touchUiEnabled) {
    return opts.hasSavedArcade ? 'TAP CONTINUE OR CHOOSE A MODE' : 'TAP TO START · CHOOSE A MODE';
  }
  if (opts.gamepadConnectedCount > 0) {
    return opts.hasSavedArcade
      ? 'PRESS <strong>A</strong> OR <strong>START</strong> TO CONTINUE · CHOOSE ANY MODE'
      : 'CHOOSE A MODE · PRESS <strong>A</strong> OR <strong>START</strong>';
  }
  return opts.hasSavedArcade
    ? 'PRESS <strong>ENTER</strong> TO CONTINUE · OR CHOOSE ANY MODE'
    : 'CHOOSE A MODE TO ENTER CHARACTER SELECT · PRESS <strong>ENTER</strong> FOR ARCADE';
}

export function getPauseResumeHint(opts: {
  touchUiEnabled: boolean;
  gamepadConnectedCount: number;
}): string {
  if (opts.touchUiEnabled) {
    return 'TAP RESUME FIGHT TO CONTINUE';
  }
  if (opts.gamepadConnectedCount > 0) {
    return 'PRESS START OR ESC TO RESUME';
  }
  return 'PRESS ESC TO RESUME';
}

const SPLASH_MODES: Array<{
  id: GameMode;
  label: string;
  sub: string;
  featured?: boolean;
}> = [
  {
    id: 'arcade',
    label: 'ARCADE',
    sub: '9-STAGE LADDER · BOSS KUROGANE',
    featured: true,
  },
  {
    id: 'survival',
    label: 'SURVIVAL',
    sub: 'ONE LIFE BAR · BOSS RUSH WAVES',
  },
  {
    id: 'vsCpu',
    label: 'VS CPU',
    sub: 'SINGLE MATCH · PICK ANY RIVAL',
  },
  {
    id: 'local2p',
    label: '2P LOCAL',
    sub: 'SHARED KEYBOARD OR 2 PADS',
  },
  {
    id: 'training',
    label: 'TRAINING',
    sub: '∞ TIME · HITBOXES & GUARD LAB',
  },
];

export const DIFFICULTY_LABELS: Array<{ id: AiDifficulty; label: string }> = [
  { id: 'easy', label: 'EASY' },
  { id: 'normal', label: 'NORMAL' },
  { id: 'hard', label: 'HARD' },
];



const MAX_ROSTER_HP = Math.max(...FIGHTER_LIST.map((f) => f.maxHealth));

function renderStatBar(label: string, value: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(value)));
  let pips = '';
  for (let i = 1; i <= 5; i++) {
    pips += `<span class="stat-pip ${i <= clamped ? 'filled' : ''}"></span>`;
  }
  return `
    <div class="stat-row">
      <span class="stat-label">${label}</span>
      <span class="stat-bar">${pips}</span>
    </div>
  `;
}

function renderReadableStatBar(label: string, pct: number, valueText: string, cls = ''): string {
  const safePct = Math.max(12, Math.min(100, Math.round(pct)));
  return `
    <div class="cs-stat-item ${cls}">
      <div class="cs-stat-head">
        <span class="cs-stat-label">${label}</span>
        <span class="cs-stat-val">${valueText}</span>
      </div>
      <div class="cs-stat-track">
        <div class="cs-stat-fill" style="width: ${safePct}%"></div>
      </div>
    </div>
  `;
}

function getSignatureMoves(def: FighterDefinition): {
  sp1: string;
  sp2: string;
  superMove: string;
} {
  const sp1 =
    def.moveList.find((m) => m.id === 'special1')?.name ?? def.moves.special1.displayName;
  const sp2 =
    def.moveList.find((m) => m.id === 'special2')?.name ?? def.moves.special2.displayName;
  const superMove =
    def.moveList.find((m) => m.id === 'super')?.name ?? def.moves.super.displayName;
  return { sp1, sp2, superMove };
}

function getMoveTag(entry: MoveListEntry): { label: string; cls: string } {
  if (entry.category === 'super') return { label: 'SUPER', cls: 'tag-super' };
  if (entry.id === 'exSpecial1' || entry.id === 'exSpecial2' || entry.id === 'exFollowup') {
    return { label: 'EX', cls: 'tag-ex' };
  }
  if (entry.id === 'airSpecial1' || entry.id === 'airSpecial2') {
    return { label: 'AIR SP', cls: 'tag-special' };
  }
  if (entry.category === 'special') return { label: 'SPECIAL', cls: 'tag-special' };
  if (entry.category === 'throw') return { label: 'THROW', cls: 'tag-throw' };
  if (
    entry.id === 'airLight' ||
    entry.id === 'airKick' ||
    entry.id === 'airHeavy' ||
    entry.id === 'jumpAttack'
  ) {
    return { label: 'AIR', cls: 'tag-air' };
  }
  if (entry.id === 'light3' || entry.id === 'kickFinisher') {
    return { label: 'COMBO', cls: 'tag-combo' };
  }
  if (
    entry.id === 'crouchLight' ||
    entry.id === 'crouchHeavy' ||
    entry.id === 'sweep' ||
    entry.id === 'forwardLight' ||
    entry.id === 'forwardKick' ||
    entry.id === 'forwardHeavy'
  ) {
    return { label: 'CMD', cls: 'tag-cmd' };
  }
  return { label: 'NORMAL', cls: 'tag-normal' };
}

/** Modes where only P1 is picked and the game lines up the rivals. */
export function isSoloMode(mode: GameMode): boolean {
  return mode === 'arcade' || mode === 'survival';
}

export function getPaletteAccent(def: FighterDefinition, palette: PaletteId): string {
  return palette === 'default' ? def.accentColor : getFighterPalette(def.id, palette).accentColor;
}

/** Resolves a fighter's active palette choice without ever equipping a locked tier. */
export function resolveFighterPaletteChoice(
  clears: number,
  fighterChoice: PaletteId | undefined,
  slotPreference: PaletteId,
): PaletteId {
  if (fighterChoice && isTierUnlockedForClears(clears, fighterChoice)) {
    return fighterChoice;
  }
  if (isTierUnlockedForClears(clears, slotPreference)) {
    return slotPreference;
  }
  const unlocked = getUnlockedTiersForClears(clears);
  return unlocked[unlocked.length - 1] ?? 'default';
}

/** Compact mastery progress label for Character Select. */
export function getMasteryProgressCaption(clears: number): { text: string; mastered: boolean } {
  const safeClears = Math.max(0, Math.floor(clears));
  const next = getNextMilestoneForClears(safeClears);
  if (!next) {
    return { text: '★10 MASTERED', mastered: true };
  }
  const targetName =
    next.paletteId === 'ex'
      ? 'EX'
      : next.paletteId === 'overdrive'
        ? 'OVERDRIVE'
        : next.paletteId === 'apex'
          ? 'APEX'
          : 'GOLD';
  return {
    text: `${safeClears}/${next.requiredClears} CLEARS → ${targetName}`,
    mastered: false,
  };
}

/** Compact mastery rank badge shown on Character Select roster tiles. */
export function getRosterMasteryBadge(clears: number): { text: string; tier: PaletteId } | null {
  const rank = getMasteryRankForClears(clears);
  if (!rank.badgeText) return null;
  if (rank.paletteId === 'gold') {
    return { text: '♛ ★10', tier: 'gold' };
  }
  return { text: rank.badgeText, tier: rank.paletteId };
}

/** 5-tier mastery palette selector (DEF / EX / T3 / T5 / GOLD) with single-line status caption. */
export function renderPaletteRow(
  def: FighterDefinition,
  slot: 0 | 1,
  config: UiConfigSnapshot,
): string {
  const clears = config.clearCounts[def.id] ?? (config.clearedFighters.includes(def.id) ? 1 : 0);
  const worn = config.palettes[slot];
  const activeMeta = getFighterPalette(def.id, worn);
  const progress = getMasteryProgressCaption(clears);

  const buttons = PALETTE_ORDER.map((tierId) => {
    const meta = getFighterPalette(def.id, tierId);
    const unlocked = isTierUnlockedForClears(clears, tierId);
    const active = unlocked && worn === tierId;
    const swatch = `<span class="cs-tier-swatch" aria-hidden="true">${meta.swatch
      .map((color) => `<i style="background: ${color}"></i>`)
      .join('')}</span>`;

    if (!unlocked) {
      const tierLabel = tierId === 'gold' ? '24K GOLD' : MASTERY_TIERS[tierId].name;
      const tip = `LOCKED · ${clears}/${meta.requiredClears} CLEARS → ${tierLabel} (${meta.name})`;
      return `
        <button
          type="button"
          class="cs-tier-btn tier-${tierId} locked"
          data-cs-palette="${tierId}"
          data-cs-palette-slot="${slot}"
          data-cs-palette-locked="true"
          disabled
          aria-disabled="true"
          title="${tip}"
        >
          ${swatch}
          <span class="cs-tier-label"><span class="cs-tier-lock" aria-hidden="true">🔒</span>${meta.requiredClears}</span>
        </button>`;
    }

    const tip = `${meta.shortLabel} · ${meta.name}`;
    return `
      <button
        type="button"
        class="cs-tier-btn tier-${tierId} ${active ? 'active' : ''}"
        data-cs-palette="${tierId}"
        data-cs-palette-slot="${slot}"
        data-nav-key="palette:${slot}:${tierId}"
        aria-pressed="${active}"
        title="${tip}"
        style="--tier-accent: ${meta.accentColor};"
      >
        ${swatch}
        <span class="cs-tier-label">${meta.shortLabel}</span>
      </button>`;
  }).join('');

  return `
    <div class="cs-palette-picker" data-active-tier="${worn}">
      <div class="cs-palette-tiers" role="group" aria-label="${def.name} Palette Tiers">
        ${buttons}
      </div>
      <div class="cs-palette-caption">
        <span class="cs-palette-active-name tier-${worn}" style="color: ${activeMeta.accentColor};">${activeMeta.name}</span>
        <span class="cs-palette-progress ${progress.mastered ? 'is-mastered' : ''}">${progress.text}</span>
      </div>
    </div>`;
}

function renderSurvivalSummary(survival: SurvivalUiState): string {
  const pct = Math.round(survival.healthRatio * 100);
  const healPct = Math.round(survival.healRatio * 100);
  const health =
    survival.result === 'win'
      ? `
        <div class="sv-health">
          <span class="sv-health-label">HP ${pct}%${healPct > 0 ? ` <b>+${healPct}% RECOVERED</b>` : ''}</span>
          <span class="sv-health-track">
            <i class="kept" style="width: ${pct - healPct}%"></i><i class="healed" style="width: ${healPct}%"></i>
          </span>
        </div>`
      : '';
  return `
    <div class="sv-summary">
      <div class="sv-streak">
        <span>STREAK <b>${survival.streak}</b></span>
        <span>${survival.isNewRecord ? '<b class="sv-record">NEW BEST!</b>' : `BEST <b>${survival.best}</b>`}</span>
      </div>
      ${health}
    </div>`;
}

function getModeTitle(mode: GameMode): string {
  switch (mode) {
    case 'arcade':
      return 'ARCADE MODE';
    case 'survival':
      return 'SURVIVAL';
    case 'vsCpu':
      return 'VS CPU';
    case 'local2p':
      return '2P LOCAL';
    case 'training':
      return 'TRAINING LAB';
    case 'tutorial':
      return 'BASICS TUTORIAL';
  }
}

export class ArcadeHud {
  private hudLayer: HTMLElement;
  private overlayLayer: HTMLElement;
  private controlsBar: HTMLElement;
  private shellEl: HTMLElement;
  private cb: HudCallbacks;

  // Live HUD DOM references for zero-allocation 60Hz updates
  private p1PortraitEl!: HTMLImageElement;
  private p2PortraitEl!: HTMLImageElement;
  private p1NameEl!: HTMLElement;
  private p2NameEl!: HTMLElement;
  private p1TitleEl!: HTMLElement;
  private p2TitleEl!: HTMLElement;
  private p1TagEl!: HTMLElement;
  private p2TagEl!: HTMLElement;
  private p1FighterRoot!: HTMLElement;
  private p2FighterRoot!: HTMLElement;

  private portraitFrameEls: [HTMLElement, HTMLElement] = [null!, null!];
  private healthTrackEls: [HTMLElement, HTMLElement] = [null!, null!];
  private healthFillEls: [HTMLElement, HTMLElement] = [null!, null!];
  private healthDrainEls: [HTMLElement, HTMLElement] = [null!, null!];
  private pipContainers: [HTMLElement, HTMLElement] = [null!, null!];
  private meterWrapEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterFillEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterTrackEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterLabelEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterPctEls: [HTMLElement, HTMLElement] = [null!, null!];

  private timerEl!: HTMLElement;
  private bossBadgeEl!: HTMLElement;
  private roundBadgeEl!: HTMLElement;
  private bossCalloutEl!: HTMLElement;
  private bossCalloutNameEl!: HTMLElement;
  private bossCalloutKickerEl!: HTMLElement;
  private utilSfxBtn!: HTMLButtonElement;
  private utilBgmBtn!: HTMLButtonElement;
  private utilMovesBtn!: HTMLButtonElement;
  private utilTouchBtn!: HTMLButtonElement;
  private utilLegendBtn!: HTMLButtonElement;
  private utilPauseBtn!: HTMLButtonElement;
  private utilPadBadge!: HTMLElement;
  private utilPingBadge!: HTMLElement;

  private trainingBarEl!: HTMLElement;
  private utilHitboxesBtn!: HTMLButtonElement;
  private utilGuardBtn!: HTMLButtonElement;
  private tutorialBannerEl!: HTMLElement;
  private lastTutorialSignature = '';
  private utilFramesBtn!: HTMLButtonElement;
  private utilInputsBtn!: HTMLButtonElement;
  private utilTrialsBtn!: HTMLButtonElement;

  private trainingInputTapeEl!: HTMLElement;
  private trainingTrialsPanelEl!: HTMLElement;
  private trialPrevBtn!: HTMLButtonElement;
  private trialNextBtn!: HTMLButtonElement;
  private trialCounterEl!: HTMLElement;
  private trialDiffEl!: HTMLElement;
  private trialTitleEl!: HTMLElement;
  private trialStatusEl!: HTMLElement;
  private trialProgressFillEl!: HTMLElement;
  private trialStepsEl!: HTMLElement;
  private trainingFrameDataEl!: HTMLElement;

  // Live preview canvas refs & splash preload DOM refs
  private previewRefs: PreviewCanvasRefs = {
    p1: null,
    p2: null,
    splashLeft: null,
    splashRight: null,
  };
  private splashRootEl: HTMLElement | null = null;
  private splashProgressFillEl: HTMLElement | null = null;
  private splashProgressPctEl: HTMLElement | null = null;
  private splashProgressLabelEl: HTMLElement | null = null;

  // Smooth red delayed-damage trail, advanced by real elapsed time
  private readonly damageTrails: [DamageTrail, DamageTrail] = [
    createDamageTrail(),
    createDamageTrail(),
  ];
  private lastHudUpdateMs = 0;
  /** Which of the two identical hit-flash classes was used last (alternating restarts the flash). */
  private hitFlashAlt: [boolean, boolean] = [false, false];

  private lastMountedLooks = '';
  private lastOverlaySignature = '';
  private lastControlsSignature = '';

  // Dirty-check caches for zero-waste 60Hz/120Hz HUD DOM updates
  private lastHudVisible: boolean | null = null;
  private lastHudCinematicDim: boolean | null = null;
  private lastP1Tag = '';
  private lastP2Tag = '';
  private lastTimerText = '';
  private lastTimerInfinite: boolean | null = null;
  private lastTimerLow: boolean | null = null;
  private lastRoundBadgeText = '';
  private lastIsFinalBoss: boolean | null = null;
  private lastBossCalloutVisible: boolean | null = null;
  private lastBossCalloutText = '';
  private lastBossBadgeText = '';
  private lastSfxEnabled: boolean | null = null;
  private lastBgmEnabled: boolean | null = null;
  private lastShowMoveList: boolean | null = null;
  private lastTouchUiEnabled: boolean | null = null;
  private lastControlsCollapsed: boolean | null = null;
  private lastPadCount = -1;
  private lastOnlinePingVisible: boolean | null = null;
  private lastOnlinePingText = '';
  private lastOnlinePingTier = '';
  private lastIsTraining: boolean | null = null;
  private lastDebugHitboxes: boolean | null = null;
  private lastDummyGuardMode: DummyGuardMode | null = null;
  private lastShowFrameData: boolean | null = null;
  private lastShowInputHistory: boolean | null = null;
  private lastShowComboTrials: boolean | null = null;
  private lastTrainingOverlaySig = '';
  private lastHealthFillWidth: [string, string] = ['', ''];
  private lastHealthDanger: [boolean | null, boolean | null] = [null, null];
  private lastTrailTransform: [string, string] = ['', ''];
  private lastMeterEx: [boolean | null, boolean | null] = [null, null];
  private lastPipHidden: [boolean | null, boolean | null] = [null, null];
  private lastRoundWins: [number, number] = [-1, -1];
  private lastRoundsToWin: [number, number] = [-1, -1];
  private lastMeterWidth: [string, string] = ['', ''];
  private lastMeterReady: [boolean | null, boolean | null] = [null, null];
  private lastMeterLabel: [string, string] = ['', ''];
  private lastMeterPctText: [string, string] = ['', ''];

  constructor(
    shellEl: HTMLElement,
    hudLayer: HTMLElement,
    overlayLayer: HTMLElement,
    controlsBar: HTMLElement,
    cb: HudCallbacks,
  ) {
    this.shellEl = shellEl;
    this.hudLayer = hudLayer;
    this.overlayLayer = overlayLayer;
    this.controlsBar = controlsBar;
    this.cb = cb;

    this.mountFightHud();
  }

  public getPreviewCanvases(): PreviewCanvasRefs {
    return this.previewRefs;
  }

  public updatePreloadProgress(loaded: number, total: number, ready: boolean): void {
    const safeTotal = Math.max(1, total);
    const pct = ready ? 100 : Math.max(0, Math.min(100, Math.round((loaded / safeTotal) * 100)));
    if (this.splashProgressFillEl) {
      this.splashProgressFillEl.style.width = `${pct}%`;
    }
    if (this.splashProgressPctEl) {
      this.splashProgressPctEl.textContent = `${pct}%`;
    }
    if (this.splashProgressLabelEl) {
      this.splashProgressLabelEl.textContent = ready
        ? 'SYSTEM READY // INSERT COIN'
        : `LOADING ARCADE ASSETS (${loaded}/${safeTotal})`;
    }
    if (this.splashRootEl) {
      this.splashRootEl.classList.toggle('is-ready', ready);
    }
  }

  private clearOverlayRefs(): void {
    this.previewRefs.p1 = null;
    this.previewRefs.p2 = null;
    this.previewRefs.splashLeft = null;
    this.previewRefs.splashRight = null;
    this.splashRootEl = null;
    this.splashProgressFillEl = null;
    this.splashProgressPctEl = null;
    this.splashProgressLabelEl = null;
  }

  private mountFightHud(): void {
    this.hudLayer.innerHTML = `
      <div class="hud-top">
        <div class="hud-fighter p1" id="hud-p1">
          <div class="hud-portrait-frame">
            <img id="hud-p1-portrait" class="hud-portrait-img" alt="P1 Portrait" draggable="false" />
            <span id="hud-p1-tag" class="hud-portrait-tag">P1</span>
          </div>
          <div class="hud-bars-col">
            <div class="hud-name-row">
              <div class="hud-name-group">
                <span id="hud-p1-name" class="hud-fighter-name">KAEL</span>
                <span id="hud-p1-title" class="hud-fighter-title">BLAZE FIST</span>
              </div>
              <div id="hud-p1-pips" class="hud-pips"></div>
            </div>
            <div class="hud-health-track">
              <div id="hud-p1-drain" class="hud-health-drain"></div>
              <div id="hud-p1-fill" class="hud-health-fill"></div>
              <div class="hud-health-ticks" aria-hidden="true"></div>
              <div class="hud-health-shine"></div>
            </div>
          </div>
        </div>

        <div class="hud-center">
          <div class="hud-timer-box">
            <div id="hud-timer" class="hud-timer-value">99</div>
          </div>
          <div id="hud-boss-badge" class="hud-boss-badge hidden">★ FINAL BOSS ★</div>
          <div id="hud-round-badge" class="hud-round-badge">ROUND 1</div>
          <div class="hud-utility-bar">
            <button type="button" id="util-sfx" class="util-btn active" title="Toggle Sound Effects">SFX</button>
            <button type="button" id="util-bgm" class="util-btn active" title="Toggle Fight Music">BGM</button>
            <button type="button" id="util-moves" class="util-btn" title="Open Fighter Move List">MOVES</button>
            <button type="button" id="util-touch" class="util-btn" title="Toggle Touch Controls">TOUCH</button>
            <button type="button" id="util-legend" class="util-btn" title="Show/Hide Controls Bar">KEYS</button>
            <button type="button" id="util-pause" class="util-btn" title="Pause Match (Esc / Start)">II</button>
            <span id="util-pad-badge" class="pad-badge hidden" title="Bluetooth Gamepad Connected">PAD</span>
            <span id="util-ping-badge" class="ping-badge hidden" title="Connection Ping">--ms</span>
          </div>
          <div id="hud-training-bar" class="hud-training-bar hidden">
            <button type="button" id="util-hitboxes" class="util-btn training-pill" title="Toggle Hitbox / Hurtbox Overlay">HITBOXES</button>
            <button type="button" id="util-guard" class="util-btn training-pill" title="Cycle Training Dummy Guard (Off / After 1st Hit / Always)">GUARD: OFF</button>
            <button type="button" id="util-frames" class="util-btn training-pill active" title="Toggle Frame Data Display">FRAMES</button>
            <button type="button" id="util-inputs" class="util-btn training-pill active" title="Toggle Input History Tape">INPUTS</button>
            <button type="button" id="util-trials" class="util-btn training-pill active" title="Toggle Combo Trials Overlay">TRIALS</button>
          </div>
        </div>

        <div class="hud-fighter p2" id="hud-p2">
          <div class="hud-portrait-frame">
            <img id="hud-p2-portrait" class="hud-portrait-img" alt="P2 Portrait" draggable="false" />
            <span id="hud-p2-tag" class="hud-portrait-tag">CPU</span>
          </div>
          <div class="hud-bars-col">
            <div class="hud-name-row">
              <div class="hud-name-group">
                <span id="hud-p2-name" class="hud-fighter-name">YUMI</span>
                <span id="hud-p2-title" class="hud-fighter-title">NEON EDGE</span>
              </div>
              <div id="hud-p2-pips" class="hud-pips"></div>
            </div>
            <div class="hud-health-track">
              <div id="hud-p2-drain" class="hud-health-drain"></div>
              <div id="hud-p2-fill" class="hud-health-fill"></div>
              <div class="hud-health-ticks" aria-hidden="true"></div>
              <div class="hud-health-shine"></div>
            </div>
          </div>
        </div>
      </div>

      <div id="hud-boss-callout" class="hud-boss-callout hidden" aria-hidden="true">
        <span id="hud-boss-callout-kicker" class="boss-callout-kicker">FINAL BOSS CHALLENGE</span>
        <span id="hud-boss-callout-name" class="boss-callout-name">KUROGANE · MECHA RONIN</span>
      </div>

      <div id="hud-tutorial-banner" class="hud-tutorial-banner hidden" aria-live="polite"></div>
      <div id="training-input-tape" class="training-input-tape hidden" aria-label="Input History"></div>

      <div id="training-trials-panel" class="training-trials-panel hidden" aria-label="Combo Trials">
        <div class="trials-header">
          <div class="trials-meta">
            <span id="trial-counter" class="trials-counter">TRIAL 1/3</span>
            <span id="trial-diff" class="trials-diff diff-basic">BASIC</span>
          </div>
          <div class="trials-nav">
            <button type="button" id="trial-prev-btn" class="trials-nav-btn" title="Previous Trial ([)" aria-label="Previous Combo Trial">◀</button>
            <button type="button" id="trial-next-btn" class="trials-nav-btn" title="Next Trial (])" aria-label="Next Combo Trial">▶</button>
          </div>
        </div>
        <div class="trials-title-row">
          <span id="trial-title" class="trials-title">BLAZE GATLING</span>
          <span id="trial-status" class="trials-status hidden">CLEARED</span>
        </div>
        <div class="trials-progress-track" aria-hidden="true">
          <div id="trial-progress-fill" class="trials-progress-fill" style="width: 0%"></div>
        </div>
        <ol id="trial-steps" class="trials-steps"></ol>
      </div>

      <div id="training-frame-data" class="training-frame-data hidden" aria-label="Frame Data"></div>

      <div class="hud-bottom">
        <div class="hud-meter-wrap p1">
          <div class="hud-meter-header">
            <span id="hud-p1-meter-label" class="hud-meter-label">SUPER METER</span>
            <span id="hud-p1-meter-pct" class="hud-meter-pct">0%</span>
          </div>
          <div id="hud-p1-meter-track" class="hud-meter-track">
            <div id="hud-p1-meter-fill" class="hud-meter-fill"></div>
            <div class="hud-meter-segments"><span></span><span></span><span></span><span></span></div>
          </div>
        </div>

        <div class="hud-meter-wrap p2">
          <div class="hud-meter-header">
            <span id="hud-p2-meter-label" class="hud-meter-label">SUPER METER</span>
            <span id="hud-p2-meter-pct" class="hud-meter-pct">0%</span>
          </div>
          <div id="hud-p2-meter-track" class="hud-meter-track">
            <div id="hud-p2-meter-fill" class="hud-meter-fill"></div>
            <div class="hud-meter-segments"><span></span><span></span><span></span><span></span></div>
          </div>
        </div>
      </div>
    `;

    this.p1FighterRoot = this.hudLayer.querySelector('#hud-p1')!;
    this.p2FighterRoot = this.hudLayer.querySelector('#hud-p2')!;
    this.p1PortraitEl = this.hudLayer.querySelector('#hud-p1-portrait')!;
    this.p2PortraitEl = this.hudLayer.querySelector('#hud-p2-portrait')!;
    this.p1NameEl = this.hudLayer.querySelector('#hud-p1-name')!;
    this.p2NameEl = this.hudLayer.querySelector('#hud-p2-name')!;
    this.p1TitleEl = this.hudLayer.querySelector('#hud-p1-title')!;
    this.p2TitleEl = this.hudLayer.querySelector('#hud-p2-title')!;
    this.p1TagEl = this.hudLayer.querySelector('#hud-p1-tag')!;
    this.p2TagEl = this.hudLayer.querySelector('#hud-p2-tag')!;

    this.portraitFrameEls = [
      this.hudLayer.querySelector('#hud-p1 .hud-portrait-frame')!,
      this.hudLayer.querySelector('#hud-p2 .hud-portrait-frame')!,
    ];
    this.healthTrackEls = [
      this.hudLayer.querySelector('#hud-p1 .hud-health-track')!,
      this.hudLayer.querySelector('#hud-p2 .hud-health-track')!,
    ];
    this.healthFillEls = [
      this.hudLayer.querySelector('#hud-p1-fill')!,
      this.hudLayer.querySelector('#hud-p2-fill')!,
    ];
    this.healthDrainEls = [
      this.hudLayer.querySelector('#hud-p1-drain')!,
      this.hudLayer.querySelector('#hud-p2-drain')!,
    ];
    this.pipContainers = [
      this.hudLayer.querySelector('#hud-p1-pips')!,
      this.hudLayer.querySelector('#hud-p2-pips')!,
    ];
    this.meterWrapEls = [
      this.hudLayer.querySelector('.hud-meter-wrap.p1')!,
      this.hudLayer.querySelector('.hud-meter-wrap.p2')!,
    ];
    this.meterFillEls = [
      this.hudLayer.querySelector('#hud-p1-meter-fill')!,
      this.hudLayer.querySelector('#hud-p2-meter-fill')!,
    ];
    this.meterTrackEls = [
      this.hudLayer.querySelector('#hud-p1-meter-track')!,
      this.hudLayer.querySelector('#hud-p2-meter-track')!,
    ];
    this.meterLabelEls = [
      this.hudLayer.querySelector('#hud-p1-meter-label')!,
      this.hudLayer.querySelector('#hud-p2-meter-label')!,
    ];
    this.meterPctEls = [
      this.hudLayer.querySelector('#hud-p1-meter-pct')!,
      this.hudLayer.querySelector('#hud-p2-meter-pct')!,
    ];

    this.timerEl = this.hudLayer.querySelector('#hud-timer')!;
    this.bossBadgeEl = this.hudLayer.querySelector('#hud-boss-badge')!;
    this.roundBadgeEl = this.hudLayer.querySelector('#hud-round-badge')!;
    this.bossCalloutEl = this.hudLayer.querySelector('#hud-boss-callout')!;
    this.bossCalloutNameEl = this.hudLayer.querySelector('#hud-boss-callout-name')!;
    this.bossCalloutKickerEl = this.hudLayer.querySelector('#hud-boss-callout-kicker')!;

    this.utilSfxBtn = this.hudLayer.querySelector('#util-sfx')!;
    this.utilBgmBtn = this.hudLayer.querySelector('#util-bgm')!;
    this.utilMovesBtn = this.hudLayer.querySelector('#util-moves')!;
    this.utilTouchBtn = this.hudLayer.querySelector('#util-touch')!;
    this.utilLegendBtn = this.hudLayer.querySelector('#util-legend')!;
    this.utilPauseBtn = this.hudLayer.querySelector('#util-pause')!;
    this.utilPadBadge = this.hudLayer.querySelector('#util-pad-badge')!;
    this.utilPingBadge = this.hudLayer.querySelector('#util-ping-badge')!;

    this.trainingBarEl = this.hudLayer.querySelector('#hud-training-bar')!;
    this.utilHitboxesBtn = this.hudLayer.querySelector('#util-hitboxes')!;
    this.utilGuardBtn = this.hudLayer.querySelector('#util-guard')!;
    this.tutorialBannerEl = this.hudLayer.querySelector('#hud-tutorial-banner')!;
    this.utilFramesBtn = this.hudLayer.querySelector('#util-frames')!;
    this.utilInputsBtn = this.hudLayer.querySelector('#util-inputs')!;
    this.utilTrialsBtn = this.hudLayer.querySelector('#util-trials')!;

    this.trainingInputTapeEl = this.hudLayer.querySelector('#training-input-tape')!;
    this.trainingTrialsPanelEl = this.hudLayer.querySelector('#training-trials-panel')!;
    this.trialPrevBtn = this.hudLayer.querySelector('#trial-prev-btn')!;
    this.trialNextBtn = this.hudLayer.querySelector('#trial-next-btn')!;
    this.trialCounterEl = this.hudLayer.querySelector('#trial-counter')!;
    this.trialDiffEl = this.hudLayer.querySelector('#trial-diff')!;
    this.trialTitleEl = this.hudLayer.querySelector('#trial-title')!;
    this.trialStatusEl = this.hudLayer.querySelector('#trial-status')!;
    this.trialProgressFillEl = this.hudLayer.querySelector('#trial-progress-fill')!;
    this.trialStepsEl = this.hudLayer.querySelector('#trial-steps')!;
    this.trainingFrameDataEl = this.hudLayer.querySelector('#training-frame-data')!;

    this.utilSfxBtn.addEventListener('click', () => this.cb.onToggleSfx());
    this.utilBgmBtn.addEventListener('click', () => this.cb.onToggleBgm());
    this.utilMovesBtn.addEventListener('click', () => this.cb.onOpenMoveList(0));
    this.utilTouchBtn.addEventListener('click', () => this.cb.onToggleTouchUi());
    this.utilLegendBtn.addEventListener('click', () => this.cb.onToggleControlsBar());
    this.utilPauseBtn.addEventListener('click', () => this.cb.onTogglePause());
    this.utilHitboxesBtn.addEventListener('click', () => this.cb.onToggleHitboxes());
    this.utilGuardBtn.addEventListener('click', () => this.cb.onToggleDummyGuard());
    this.utilFramesBtn.addEventListener('click', () => this.cb.onToggleFrameData());
    this.utilInputsBtn.addEventListener('click', () => this.cb.onToggleInputHistory());
    this.utilTrialsBtn.addEventListener('click', () => this.cb.onToggleComboTrials());
    this.trialPrevBtn.addEventListener('click', () => this.cb.onPrevComboTrial());
    this.trialNextBtn.addEventListener('click', () => this.cb.onNextComboTrial());
  }

  public resetDrainBars(): void {
    for (let i = 0; i < 2; i++) {
      resetDamageTrail(this.damageTrails[i]);
      // Left in place, the class would replay its flash when the hidden HUD is shown again
      this.healthTrackEls[i].classList.remove('hit-a', 'hit-b');
      this.portraitFrameEls[i].classList.remove('hit-a', 'hit-b');
    }
  }

  public updateFightHud(state: GameState, config: UiConfigSnapshot): void {
    const showHud = config.screen === 'playing' || config.screen === 'paused';
    if (this.lastHudVisible !== showHud) {
      this.lastHudVisible = showHud;
      this.hudLayer.classList.toggle('hidden', !showHud);
    }
    if (!showHud) return;

    const cinematicDim = state.superFlashFrames > 0 || state.phase === 'koSlowMo';
    if (this.lastHudCinematicDim !== cinematicDim) {
      this.lastHudCinematicDim = cinematicDim;
      this.hudLayer.classList.toggle('hud-cinematic-dim', cinematicDim);
    }

    const isTraining = config.mode === 'training';
    const isTutorial = config.mode === 'tutorial';
    const isEndless = isTraining || isTutorial;

    // Update fighter metadata if fighters changed
    const f0Id = state.fighters[0].fighterId;
    const f1Id = state.fighters[1].fighterId;
    const looks = `${f0Id}:${config.palettes[0]}|${f1Id}:${config.palettes[1]}`;
    if (this.lastMountedLooks !== looks) {
      this.lastMountedLooks = looks;
      const d0 = getFighterDef(f0Id);
      const d1 = getFighterDef(f1Id);
      const accent0 = getPaletteAccent(d0, config.palettes[0]);
      const accent1 = getPaletteAccent(d1, config.palettes[1]);

      this.p1PortraitEl.src = config.portraitSrc(f0Id, config.palettes[0]);
      this.p2PortraitEl.src = config.portraitSrc(f1Id, config.palettes[1]);
      this.p1NameEl.textContent = d0.name;
      this.p2NameEl.textContent = d1.name;
      this.p1TitleEl.textContent = d0.title;
      this.p2TitleEl.textContent = d1.title;

      this.p1FighterRoot.dataset.palette = config.palettes[0];
      this.p2FighterRoot.dataset.palette = config.palettes[1];
      this.p1FighterRoot.style.setProperty('--fighter-accent', accent0);
      this.p1FighterRoot.style.setProperty('--fighter-glow', `${accent0}88`);
      this.p2FighterRoot.style.setProperty('--fighter-accent', accent1);
      this.p2FighterRoot.style.setProperty('--fighter-glow', `${accent1}88`);
    }

    const survival = config.survival;
    const bossBadge = survival?.isBossRush ? '★ BOSS RUSH ★' : '★ FINAL BOSS ★';
    if (this.lastBossBadgeText !== bossBadge) {
      this.lastBossBadgeText = bossBadge;
      this.bossBadgeEl.textContent = bossBadge;
    }
    const isFinalBoss = config.isFinalBossStage || Boolean(survival?.isBossRush);
    if (this.lastIsFinalBoss !== isFinalBoss) {
      this.lastIsFinalBoss = isFinalBoss;
      this.bossBadgeEl.classList.toggle('hidden', !isFinalBoss);
      this.roundBadgeEl.classList.toggle('boss-stage', isFinalBoss);
      this.p2FighterRoot.classList.toggle('is-boss', isFinalBoss);
      this.hudLayer.classList.toggle('boss-match', isFinalBoss);
    }

    const p1Label = config.onlineTags?.[0] ?? 'P1';
    if (this.lastP1Tag !== p1Label) {
      this.lastP1Tag = p1Label;
      this.p1TagEl.textContent = p1Label;
    }
    const p2Tag =
      config.onlineTags
        ? config.onlineTags[1]
        : config.mode === 'local2p'
        ? 'P2'
        : isEndless
          ? 'DUMMY'
          : isFinalBoss
            ? 'BOSS'
            : 'CPU';
    if (this.lastP2Tag !== p2Tag) {
      this.lastP2Tag = p2Tag;
      this.p2TagEl.textContent = p2Tag;
      this.p2TagEl.classList.toggle('boss-tag', isFinalBoss);
    }

    // Dramatic Round 1 Final Boss Intro Callout (shown alongside ROUND 1 banner)
    const showBossCallout =
      isFinalBoss &&
      state.phase === 'roundIntro' &&
      state.roundNumber === 1 &&
      state.banner === 'round';
    if (this.lastBossCalloutVisible !== showBossCallout) {
      this.lastBossCalloutVisible = showBossCallout;
      this.bossCalloutEl.classList.toggle('hidden', !showBossCallout);
    }
    if (showBossCallout) {
      const boss = getFighterDef(f1Id);
      const calloutText = `${f0Id === f1Id ? 'SHADOW ' : ''}${boss.name} · ${boss.title}`;
      if (this.lastBossCalloutText !== calloutText) {
        this.lastBossCalloutText = calloutText;
        this.bossCalloutNameEl.textContent = calloutText;
        this.bossCalloutKickerEl.textContent =
          survival && !survival.isFinalBoss ? 'BOSS RUSH CHALLENGE' : 'FINAL BOSS CHALLENGE';
      }
    }

    // Update timer & round badge (dirty-checked)
    if (isEndless) {
      if (this.lastTimerText !== '∞') {
        this.lastTimerText = '∞';
        this.timerEl.textContent = '∞';
      }
      if (this.lastTimerLow !== false) {
        this.lastTimerLow = false;
        this.timerEl.classList.remove('low');
      }
      if (this.lastTimerInfinite !== true) {
        this.lastTimerInfinite = true;
        this.timerEl.classList.add('infinite');
      }
      const endlessLabel = isTutorial
        ? config.tutorial?.track === 'advanced'
          ? 'ADVANCED TUTORIAL'
          : 'BASICS TUTORIAL'
        : 'TRAINING MODE';
      if (this.lastRoundBadgeText !== endlessLabel) {
        this.lastRoundBadgeText = endlessLabel;
        this.roundBadgeEl.textContent = endlessLabel;
      }
    } else {
      const secs = Math.max(0, Math.min(99, state.roundTimerSeconds));
      const timerText = secs.toString().padStart(2, '0');
      if (this.lastTimerText !== timerText) {
        this.lastTimerText = timerText;
        this.timerEl.textContent = timerText;
      }
      if (this.lastTimerInfinite !== false) {
        this.lastTimerInfinite = false;
        this.timerEl.classList.remove('infinite');
      }
      const isLow = secs <= 10 && state.phase === 'fighting';
      if (this.lastTimerLow !== isLow) {
        this.lastTimerLow = isLow;
        this.timerEl.classList.toggle('low', isLow);
      }

      const isFinalRound =
        state.roundWins[0] === state.roundsToWin - 1 &&
        state.roundWins[1] === state.roundsToWin - 1;
      const roundText = isFinalRound ? 'FINAL ROUND' : `ROUND ${state.roundNumber}`;
      const badgeText = survival
        ? `${survival.loop > 1 ? `LOOP ${survival.loop} · ` : ''}${survival.isBossRush ? 'BOSS RUSH' : `WAVE ${survival.wave}`} · STREAK ${survival.streak} · BEST ${survival.best}`
        : config.activeDaily
          ? `DAILY · ${config.activeDaily.spec.modifierShort} · ${roundText}`
          : config.mode === 'arcade'
            ? isFinalBoss
              ? `FINAL STAGE · ${roundText}`
              : `STAGE ${config.arcadeStage}/${config.arcadeTotalStages} · ${roundText}`
            : roundText;
      if (this.lastRoundBadgeText !== badgeText) {
        this.lastRoundBadgeText = badgeText;
        this.roundBadgeEl.textContent = badgeText;
      }
    }

    // Update utility toggle states (dirty-checked)
    if (this.lastSfxEnabled !== config.sfxEnabled) {
      this.lastSfxEnabled = config.sfxEnabled;
      this.utilSfxBtn.classList.toggle('active', config.sfxEnabled);
      this.utilSfxBtn.classList.toggle('muted', !config.sfxEnabled);
      this.utilSfxBtn.textContent = config.sfxEnabled ? 'SFX' : 'SFX OFF';
    }

    if (this.lastBgmEnabled !== config.bgmEnabled) {
      this.lastBgmEnabled = config.bgmEnabled;
      this.utilBgmBtn.classList.toggle('active', config.bgmEnabled);
      this.utilBgmBtn.classList.toggle('muted', !config.bgmEnabled);
      this.utilBgmBtn.textContent = config.bgmEnabled ? 'BGM' : 'BGM OFF';
    }

    if (this.lastShowMoveList !== config.showMoveList) {
      this.lastShowMoveList = config.showMoveList;
      this.utilMovesBtn.classList.toggle('active', config.showMoveList);
    }

    if (this.lastTouchUiEnabled !== config.touchUiEnabled) {
      this.lastTouchUiEnabled = config.touchUiEnabled;
      this.utilTouchBtn.classList.toggle('active', config.touchUiEnabled);
      this.utilLegendBtn.style.display = config.touchUiEnabled ? 'none' : '';
    }

    if (this.lastControlsCollapsed !== config.controlsCollapsed) {
      this.lastControlsCollapsed = config.controlsCollapsed;
      this.utilLegendBtn.classList.toggle('active', !config.controlsCollapsed);
    }

    // Gamepad connected badge
    if (this.lastPadCount !== config.gamepadConnectedCount) {
      this.lastPadCount = config.gamepadConnectedCount;
      const hasPad = config.gamepadConnectedCount > 0;
      this.utilPadBadge.classList.toggle('hidden', !hasPad);
      if (hasPad) {
        this.utilPadBadge.textContent =
          config.gamepadConnectedCount > 1 ? `PAD×${config.gamepadConnectedCount}` : 'PAD';
      }
    }

    // Online ping badge (shown only during online fights)
    const showPing = Boolean(config.onlineTags);
    if (this.lastOnlinePingVisible !== showPing) {
      this.lastOnlinePingVisible = showPing;
      this.utilPingBadge.classList.toggle('hidden', !showPing);
    }
    if (showPing) {
      const ping = formatPingBadge(config.onlinePingMs);
      if (this.lastOnlinePingText !== ping.text) {
        this.lastOnlinePingText = ping.text;
        this.utilPingBadge.textContent = ping.text;
      }
      if (this.lastOnlinePingTier !== ping.tier) {
        this.lastOnlinePingTier = ping.tier;
        this.utilPingBadge.classList.remove('ping-good', 'ping-warn', 'ping-bad', 'ping-pending');
        this.utilPingBadge.classList.add(`ping-${ping.tier}`);
      }
    }

    // Training Mode quick-toggle pills
    if (this.lastIsTraining !== isTraining) {
      this.lastIsTraining = isTraining;
      this.trainingBarEl.classList.toggle('hidden', !isTraining);
      if (!isTraining) {
        this.trainingInputTapeEl.classList.add('hidden');
        this.trainingTrialsPanelEl.classList.add('hidden');
        this.trainingFrameDataEl.classList.add('hidden');
        this.lastTrainingOverlaySig = '';
      }
    }
    if (isTraining) {
      if (this.lastDebugHitboxes !== config.debugHitboxes) {
        this.lastDebugHitboxes = config.debugHitboxes;
        this.utilHitboxesBtn.classList.toggle('active', config.debugHitboxes);
        this.utilHitboxesBtn.textContent = config.debugHitboxes ? 'HITBOXES ON' : 'HITBOXES';
      }
      if (this.lastDummyGuardMode !== config.dummyGuardMode) {
        this.lastDummyGuardMode = config.dummyGuardMode;
        this.utilGuardBtn.classList.toggle('active', config.dummyGuardMode !== 'off');
        this.utilGuardBtn.classList.toggle(
          'guard-first-hit',
          config.dummyGuardMode === 'afterFirstHit',
        );
        this.utilGuardBtn.textContent = getDummyGuardLabel(config.dummyGuardMode);
      }
      if (this.lastShowFrameData !== config.showFrameData) {
        this.lastShowFrameData = config.showFrameData;
        this.utilFramesBtn.classList.toggle('active', config.showFrameData);
      }
      if (this.lastShowInputHistory !== config.showInputHistory) {
        this.lastShowInputHistory = config.showInputHistory;
        this.utilInputsBtn.classList.toggle('active', config.showInputHistory);
      }
      if (this.lastShowComboTrials !== config.showComboTrials) {
        this.lastShowComboTrials = config.showComboTrials;
        this.utilTrialsBtn.classList.toggle('active', config.showComboTrials);
      }

      const tracker = config.trainingTracker;
      const overlaySig = `${tracker?.version ?? 0}|${config.showFrameData ? 1 : 0}|${
        config.showInputHistory ? 1 : 0
      }|${config.showComboTrials ? 1 : 0}|${config.debugHitboxes ? 1 : 0}|${
        config.activeInputDevice
      }|${config.layout}`;
      if (this.lastTrainingOverlaySig !== overlaySig) {
        this.lastTrainingOverlaySig = overlaySig;
        this.renderTrainingOverlays(tracker, config);
      }
    }

    // Update health bars, smooth delayed drain, round pips, and super meters (dirty-checked)
    const now = performance.now();
    const dtMs = Math.max(0, Math.min(100, now - this.lastHudUpdateMs));
    this.lastHudUpdateMs = now;
    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i];
      const ratio = Math.max(0, Math.min(1, f.health / f.maxHealth));

      const trail = this.damageTrails[i];
      if (stepDamageTrail(trail, ratio, dtMs) > 0) {
        const alt = !this.hitFlashAlt[i];
        this.hitFlashAlt[i] = alt;
        this.healthTrackEls[i].classList.toggle('hit-a', alt);
        this.healthTrackEls[i].classList.toggle('hit-b', !alt);
        this.portraitFrameEls[i].classList.toggle('hit-a', alt);
        this.portraitFrameEls[i].classList.toggle('hit-b', !alt);
      }

      const healthWidth = `${(ratio * 100).toFixed(2)}%`;
      if (this.lastHealthFillWidth[i] !== healthWidth) {
        this.lastHealthFillWidth[i] = healthWidth;
        this.healthFillEls[i].style.width = healthWidth;
      }

      const isDanger = ratio <= 0.25 && ratio > 0;
      if (this.lastHealthDanger[i] !== isDanger) {
        this.lastHealthDanger[i] = isDanger;
        this.healthFillEls[i].classList.toggle('danger', isDanger);
        this.healthTrackEls[i].classList.toggle('danger', isDanger);
        this.portraitFrameEls[i].classList.toggle('danger', isDanger);
      }

      // Scaled instead of resized, so the draining trail never triggers layout
      const trailTransform = `scaleX(${trail.ratio.toFixed(4)})`;
      if (this.lastTrailTransform[i] !== trailTransform) {
        this.lastTrailTransform[i] = trailTransform;
        this.healthDrainEls[i].style.transform = trailTransform;
      }

      // Round win pips (hidden in training and tutorial modes)
      const container = this.pipContainers[i];
      if (this.lastPipHidden[i] !== isEndless) {
        this.lastPipHidden[i] = isEndless;
        container.style.display = isEndless ? 'none' : '';
      }
      if (!isEndless) {
        const wins = state.roundWins[i];
        if (
          this.lastRoundWins[i] !== wins ||
          this.lastRoundsToWin[i] !== state.roundsToWin
        ) {
          this.lastRoundWins[i] = wins;
          this.lastRoundsToWin[i] = state.roundsToWin;
          if (container.childElementCount !== state.roundsToWin) {
            container.innerHTML = '';
            for (let p = 0; p < state.roundsToWin; p++) {
              const span = document.createElement('span');
              span.className = 'hud-pip';
              container.appendChild(span);
            }
          }
          for (let p = 0; p < state.roundsToWin; p++) {
            const pip = container.children[p];
            if (pip) pip.classList.toggle('won', p < wins);
          }
        }
      }

      // Segmented Super Meter
      // Floored so the readout only says 100% once the super is really available
      const meterPct = Math.floor((f.superMeter / MAX_SUPER_METER) * 100);
      const meterWidth = `${meterPct}%`;
      if (this.lastMeterWidth[i] !== meterWidth) {
        this.lastMeterWidth[i] = meterWidth;
        this.meterFillEls[i].style.width = meterWidth;
      }

      const ready = f.superMeter >= MAX_SUPER_METER;
      if (this.lastMeterReady[i] !== ready) {
        this.lastMeterReady[i] = ready;
        this.meterWrapEls[i].classList.toggle('ready', ready);
        this.meterTrackEls[i].classList.toggle('ready', ready);
        this.meterLabelEls[i].classList.toggle('ready', ready);
      }
      const exReady = !ready && f.superMeter >= 50;
      if (this.lastMeterEx[i] !== exReady) {
        this.lastMeterEx[i] = exReady;
        this.meterWrapEls[i].classList.toggle('ex', exReady);
        this.meterTrackEls[i].classList.toggle('ex', exReady);
      }

      const meterLabel = ready
        ? 'SUPER READY!'
        : f.superMeter >= 50
          ? 'EX READY'
          : 'SUPER METER';
      if (this.lastMeterLabel[i] !== meterLabel) {
        this.lastMeterLabel[i] = meterLabel;
        this.meterLabelEls[i].textContent = meterLabel;
      }

      if (this.lastMeterPctText[i] !== meterWidth) {
        this.lastMeterPctText[i] = meterWidth;
        this.meterPctEls[i].textContent = meterWidth;
      }
    }

    this.updateTutorialBanner(config);
  }

  private updateTutorialBanner(config: UiConfigSnapshot): void {
    const tut = config.tutorial;
    const visible =
      config.mode === 'tutorial' &&
      config.screen === 'playing' &&
      !config.showMoveList &&
      Boolean(tut) &&
      tut!.phase !== 'complete';

    if (!visible || !tut) {
      if (this.lastTutorialSignature !== 'hidden') {
        this.lastTutorialSignature = 'hidden';
        this.tutorialBannerEl.classList.add('hidden');
        this.tutorialBannerEl.classList.remove('is-celebrating', 'is-incoming', 'is-advanced');
        this.tutorialBannerEl.innerHTML = '';
      }
      return;
    }

    const sig = JSON.stringify({
      track: tut.track,
      stepIndex: tut.stepIndex,
      phase: tut.phase,
      instruction: tut.instruction,
      chips: tut.chips,
      detail: tut.detail,
      incomingCue: tut.incomingCue,
      feedbackText: tut.feedbackText,
    });
    if (sig === this.lastTutorialSignature) return;
    this.lastTutorialSignature = sig;

    const celebrating = tut.phase === 'celebrating';
    this.tutorialBannerEl.classList.remove('hidden');
    this.tutorialBannerEl.classList.toggle('is-advanced', tut.track === 'advanced');
    this.tutorialBannerEl.classList.toggle('is-celebrating', celebrating);
    this.tutorialBannerEl.classList.toggle('is-incoming', !celebrating && tut.incomingCue);

    const stepPipsHtml = tut.steps
      .map((s) => {
        const checkHtml =
          s.status === 'done' ? '<span class="tut-pip-check" aria-hidden="true">✓</span>' : '';
        return `<span class="tut-pip ${s.status}" title="${s.label}">${checkHtml}<span class="tut-pip-label">${s.label}</span></span>`;
      })
      .join('');
    const chipsHtml = tut.chips
      .map((chip) => `<span class="tut-key-chip">${chip}</span>`)
      .join('');

    this.tutorialBannerEl.innerHTML = `
      <div class="tut-head">
        <span class="tut-track-badge ${tut.track === 'advanced' ? 'advanced' : 'basics'}">${tut.trackLabel}</span>
        <span class="tut-step-tag">STEP ${tut.stepIndex + 1}/${tut.totalSteps}</span>
        <span class="tut-title">${celebrating ? tut.feedbackText : tut.title}</span>
        <span class="tut-detail ${tut.incomingCue && !celebrating ? 'alert' : ''}">
          ${celebrating ? 'STEP CLEAR!' : tut.detail}
        </span>
      </div>
      <div class="tut-body">
        <span class="tut-instruction">
          ${celebrating ? 'Moving to the next lesson...' : tut.instruction}
        </span>
        ${celebrating ? '' : `<div class="tut-chips">${chipsHtml}</div>`}
      </div>
      <div class="tut-progress-row" style="--tut-step-count: ${tut.totalSteps}" aria-hidden="true">${stepPipsHtml}</div>
    `;
  }

  private renderTrainingOverlays(
    tracker: TrainingTracker | undefined,
    config: UiConfigSnapshot,
  ): void {
    const showInputs = Boolean(tracker) && config.showInputHistory;
    this.trainingInputTapeEl.classList.toggle('hidden', !showInputs);
    if (showInputs && tracker) {
      const entries = tracker.inputHistory.entries;
      if (entries.length === 0) {
        this.trainingInputTapeEl.innerHTML = `
          <div class="input-tape-header">
            <span class="input-tape-kicker">INPUTS</span>
            <span class="input-tape-live">P1</span>
          </div>
          <div class="input-tape-empty">READY</div>
        `;
      } else {
        const rowsHtml = entries
          .map((entry, idx) => {
            const fade = idx > 7 ? Math.max(0.32, 1 - (idx - 7) * 0.11).toFixed(2) : '1';
            const arrow = directionToArrow(entry.direction);
            const arrowCls = entry.direction === 5 ? 'tape-arrow is-neutral' : 'tape-arrow';
            const btnsHtml = entry.buttons
              .map((b) => `<span class="tape-btn btn-${b.toLowerCase()}">${b}</span>`)
              .join('');
            return `
              <div class="input-tape-row ${idx === 0 ? 'is-latest' : ''}" style="opacity: ${fade}">
                <span class="${arrowCls}">${arrow}</span>
                <span class="tape-btns">${btnsHtml}</span>
                <span class="tape-frames">${entry.frames}</span>
              </div>
            `;
          })
          .join('');
        this.trainingInputTapeEl.innerHTML = `
          <div class="input-tape-header">
            <span class="input-tape-kicker">INPUTS</span>
            <span class="input-tape-live">P1</span>
          </div>
          <div class="input-tape-list">${rowsHtml}</div>
        `;
      }
    }

    const showTrials = Boolean(tracker) && config.showComboTrials;
    this.trainingTrialsPanelEl.classList.toggle('hidden', !showTrials);
    if (showTrials && tracker) {
      const prog = tracker.trialProgress;
      const trials = getFighterComboTrials(prog.fighterId);
      const trial = trials[prog.trialIndex] ?? trials[0];
      if (trial) {
        const isCelebrating = prog.clearBannerFrames > 0;
        const effectiveCompleted =
          isCelebrating && prog.completedSteps === 0 ? trial.steps.length : prog.completedSteps;
        const progressPct = Math.round(
          (effectiveCompleted / Math.max(1, trial.steps.length)) * 100,
        );
        const labelCtx: ControlLabelContext = {
          device: config.activeInputDevice,
          layout: config.layout,
          mode: config.mode,
          player: 0,
          keyBindings: config.keyBindings ?? null,
        };

        this.trialCounterEl.textContent = `TRIAL ${prog.trialIndex + 1}/${trials.length}`;
        this.trialDiffEl.textContent = trial.difficulty;
        this.trialDiffEl.className = `trials-diff diff-${trial.difficulty.toLowerCase()}`;
        this.trialTitleEl.textContent = trial.title;
        this.trialProgressFillEl.style.width = `${progressPct}%`;

        this.trainingTrialsPanelEl.classList.toggle('is-celebrating', isCelebrating);
        if (isCelebrating) {
          this.trialStatusEl.textContent = 'TRIAL CLEAR!';
          this.trialStatusEl.className = 'trials-status is-banner';
        } else if (prog.cleared) {
          this.trialStatusEl.textContent = 'CLEARED';
          this.trialStatusEl.className = 'trials-status is-cleared';
        } else {
          this.trialStatusEl.textContent = '';
          this.trialStatusEl.className = 'trials-status hidden';
        }

        this.trialStepsEl.innerHTML = trial.steps
          .map((step, idx) => {
            const done = idx < effectiveCompleted;
            const current = !done && idx === effectiveCompleted;
            const stateCls = done ? 'is-done' : current ? 'is-current' : 'is-pending';
            const icon = done ? '✓' : current ? '▸' : '○';
            const hint = formatComboTrialInputHint(step.moveId, step.inputHint, labelCtx);
            return `
              <li class="trial-step ${stateCls}">
                <span class="trial-check" aria-hidden="true">${icon}</span>
                <span class="trial-input">${hint}</span>
                <span class="trial-move">${step.label}</span>
              </li>
            `;
          })
          .join('');
      }
    }

    const showFrames = Boolean(tracker) && config.showFrameData;
    this.trainingFrameDataEl.classList.toggle('hidden', !showFrames);
    this.trainingFrameDataEl.classList.toggle('above-hitbox-legend', config.debugHitboxes);
    if (showFrames && tracker) {
      this.trainingFrameDataEl.innerHTML = this.renderFrameDataStrip(tracker.lastMoveData);
    }
  }

  private renderFrameDataStrip(data: MoveFrameData | null): string {
    return renderFrameDataStripMarkup(data);
  }

  public syncOverlaysAndControls(config: UiConfigSnapshot): void {
    this.shellEl.classList.toggle('controls-collapsed', config.controlsCollapsed);
    this.shellEl.classList.toggle('reduced-flashes', Boolean(config.reducedFlashes));

    const ctrlSig = `${config.mode}|${config.layout}|${config.gamepadConnectedCount}|${config.keyBindings ? JSON.stringify(config.keyBindings) : ''}`;
    if (ctrlSig !== this.lastControlsSignature) {
      this.lastControlsSignature = ctrlSig;
      this.renderControlsBar(config);
    }

    const sig = JSON.stringify({
      screen: config.screen,
      mode: config.mode,
      difficulty: config.difficulty,
      p1Fighter: config.p1Fighter,
      p2Fighter: config.p2Fighter,
      activeSelectSlot: config.activeSelectSlot,
      arcadePreviewOpponent: config.arcadePreviewOpponent,
      arcadeLadderCount: config.arcadeLadderCount,
      stageId: config.stageId,
      isFinalBossStage: config.isFinalBossStage,
      isNextStageFinalBoss: config.isNextStageFinalBoss,
      canAdvanceArcade: config.canAdvanceArcade,
      sfxEnabled: config.sfxEnabled,
      bgmEnabled: config.bgmEnabled,
      layout: config.layout,
      screenShake: config.screenShake ?? 'full',
      reducedFlashes: Boolean(config.reducedFlashes),
      keyBindings: config.keyBindings ?? null,
      settingsTab: config.settingsTab ?? 'general',
      remappingAction: config.remappingAction ?? null,
      remapNotice: config.remapNotice ?? null,
      activeInputDevice: config.activeInputDevice,
      showSettings: config.showSettings,
      showTutorialSelect: Boolean(config.showTutorialSelect),
      touchUiEnabled: config.touchUiEnabled,
      gamepadConnectedCount: config.gamepadConnectedCount,
      showMoveList: config.showMoveList,
      moveListTab: config.moveListTab,
      moveListFighter: config.moveListFighter,
      showMatchEndModal: config.showMatchEndModal,
      matchEndTitle: config.matchEndTitle,
      matchEndSubtitle: config.matchEndSubtitle,
      tutorialPhase: config.tutorial?.phase ?? null,
      tutorialTrack: config.tutorial?.track ?? null,
      palettes: config.palettes,
      clearedFighters: config.clearedFighters,
      clearCounts: config.clearCounts,
      bestClearTimes: config.bestClearTimes,
      winQuote: config.winQuote,
      survivalBest: config.survivalBest,
      unlockedEndings: config.unlockedEndings,
      survival: config.survival,
      savedArcadeRun: config.savedArcadeRun ?? null,
      savedSurvivalRun: config.savedSurvivalRun ?? null,
      confirmModal: config.confirmModal ?? null,
    });

    if (sig === this.lastOverlaySignature) {
      if (
        config.screen === 'title' &&
        !config.showMoveList &&
        !config.showSettings &&
        !config.showTutorialSelect &&
        !config.confirmModal
      ) {
        this.updatePreloadProgress(config.preloadLoaded, config.preloadTotal, config.preloadReady);
      }
      return;
    }
    this.lastOverlaySignature = sig;
    this.clearOverlayRefs();

    if (config.confirmModal) {
      this.overlayLayer.classList.add('active');
      this.renderConfirmModal(config.confirmModal);
    } else if (config.showMoveList) {
      this.overlayLayer.classList.add('active');
      this.renderMoveListModal(config);
    } else if (config.showSettings) {
      this.overlayLayer.classList.add('active');
      this.renderSettingsModal(config);
    } else if (config.showTutorialSelect) {
      this.overlayLayer.classList.add('active');
      this.renderTutorialSelectModal();
    } else if (config.screen === 'title') {
      this.overlayLayer.classList.add('active');
      this.renderTitleSplash(config);
    } else if (config.screen === 'select') {
      this.overlayLayer.classList.add('active');
      this.renderCharacterSelect(config);
    } else if (config.screen === 'paused') {
      this.overlayLayer.classList.add('active');
      this.renderPauseModal(config);
    } else if (config.tutorial?.phase === 'complete') {
      this.overlayLayer.classList.add('active');
      this.renderTutorialCompleteModal(config.tutorial);
    } else if (config.showMatchEndModal) {
      this.overlayLayer.classList.add('active');
      this.renderMatchEndModal(config);
    } else {
      this.overlayLayer.classList.remove('active');
      this.overlayLayer.innerHTML = '';
    }
  }

  private renderTitleSplash(config: UiConfigSnapshot): void {
    const base = import.meta.env.BASE_URL;
    const padBadgeHtml =
      config.gamepadConnectedCount > 0
        ? `<span class="pad-badge" title="Bluetooth Gamepad Connected">${
            config.gamepadConnectedCount > 1
              ? `PAD×${config.gamepadConnectedCount}`
              : 'PAD READY'
          }</span>`
        : '';

    const modeButtonsHtml = SPLASH_MODES.map(
      (m) => `
        <button
          type="button"
          class="splash-mode-btn ${m.featured ? 'featured' : ''}"
          data-splash-mode="${m.id}"
          data-nav-key="mode:${m.id}"
        >
          <span class="splash-mode-inner">
            <span class="splash-mode-title">${m.label}</span>
            <span class="splash-mode-sub">${m.sub}</span>
          </span>
        </button>
      `,
    ).join('');

    const tutorialButtonHtml = `
        <button
          type="button"
          class="splash-mode-btn splash-tutorial-btn"
          data-splash-action="tutorial"
          data-nav-key="mode:tutorial"
        >
          <span class="splash-mode-inner">
            <span class="splash-mode-title">TUTORIAL</span>
            <span class="splash-mode-sub">BASICS (6) · ADVANCED (5)</span>
          </span>
        </button>
      `;

    const onlineButtonHtml = `
        <button
          type="button"
          class="splash-mode-btn splash-online-btn"
          data-splash-action="online"
          data-nav-key="mode:online"
        >
          <span class="splash-mode-inner">
            <span class="splash-mode-title">ONLINE</span>
            <span class="splash-mode-sub">PLAY A FRIEND · FIND A MATCH</span>
          </span>
        </button>
      `;

    const endingsButtonHtml = `
        <button
          type="button"
          class="splash-mode-btn splash-endings-btn"
          data-splash-action="endings"
          data-nav-key="mode:endings"
        >
          <span class="splash-mode-inner">
            <span class="splash-mode-title">ENDINGS</span>
            <span class="splash-mode-sub">${config.unlockedEndings} / ${ROSTER_ORDER.length} UNLOCKED</span>
          </span>
        </button>
      `;

    const savedArcade = config.savedArcadeRun ?? null;
    const savedSurvival = config.savedSurvivalRun ?? null;
    const hasAnySave = Boolean(savedArcade || savedSurvival);
    const hasDualSaves = Boolean(savedArcade && savedSurvival);

    const resolveSavedPortrait = (fighterId: FighterId, palette: PaletteId): string => {
      const effective = resolveSavedPalette(fighterId, palette, (id, pal) =>
        isTierUnlockedForClears(config.clearCounts[id] ?? 0, pal),
      );
      return config.portraitSrc(fighterId, effective);
    };

    const resumeCardsHtml: string[] = [];
    if (savedArcade) {
      const portrait = resolveSavedPortrait(savedArcade.fighterId, savedArcade.palette);
      resumeCardsHtml.push(`
        <div class="splash-resume-card is-arcade">
          <button
            type="button"
            class="splash-resume-btn is-arcade"
            data-splash-action="resume-arcade"
            data-nav-key="resume:arcade"
          >
            <span class="splash-resume-inner">
              <img class="splash-resume-portrait" src="${portrait}" alt="" draggable="false" />
              <span class="splash-resume-copy">
                <span class="splash-resume-title">CONTINUE ARCADE</span>
                <span class="splash-resume-sub splash-resume-sub-full">${formatArcadeResumeSubtitle(savedArcade, false)}</span>
                <span class="splash-resume-sub splash-resume-sub-compact">${formatArcadeResumeSubtitle(savedArcade, true)}</span>
              </span>
            </span>
          </button>
          <button
            type="button"
            class="splash-abandon-btn"
            data-splash-action="abandon-arcade"
            data-nav-key="abandon:arcade"
            aria-label="Abandon Saved Arcade Run"
          >
            <span class="splash-abandon-inner">ABANDON</span>
          </button>
        </div>
      `);
    }
    if (savedSurvival) {
      const portrait = resolveSavedPortrait(savedSurvival.fighterId, savedSurvival.palette);
      resumeCardsHtml.push(`
        <div class="splash-resume-card is-survival">
          <button
            type="button"
            class="splash-resume-btn is-survival"
            data-splash-action="resume-survival"
            data-nav-key="resume:survival"
          >
            <span class="splash-resume-inner">
              <img class="splash-resume-portrait" src="${portrait}" alt="" draggable="false" />
              <span class="splash-resume-copy">
                <span class="splash-resume-title">CONTINUE SURVIVAL</span>
                <span class="splash-resume-sub">${formatSurvivalResumeSubtitle(savedSurvival)}</span>
              </span>
            </span>
          </button>
          <button
            type="button"
            class="splash-abandon-btn"
            data-splash-action="abandon-survival"
            data-nav-key="abandon:survival"
            aria-label="Abandon Saved Survival Run"
          >
            <span class="splash-abandon-inner">ABANDON</span>
          </button>
        </div>
      `);
    }

    const resumeStripHtml = hasAnySave
      ? `<div class="splash-resume-strip ${hasDualSaves ? 'is-dual' : ''}" role="region" aria-label="Saved Runs">${resumeCardsHtml.join('')}</div>`
      : '';

    const daily = config.dailyChallenge;
    const dailyCardHtml = daily
      ? (() => {
          const p1Def = getFighterDef(daily.spec.fighterId);
          const p2Def = getFighterDef(daily.spec.opponentId);
          const p1Src = config.portraitSrc(daily.spec.fighterId, 'default');
          const p2Src = config.portraitSrc(daily.spec.opponentId, 'default');
          const statusLabel = daily.completed
            ? 'CLEARED TODAY'
            : daily.streak > 0
              ? `STREAK ${daily.streak}D`
              : 'PLAY TODAY';
          return `
            <button
              type="button"
              class="splash-daily-card ${daily.completed ? 'is-completed' : ''}"
              data-splash-action="daily"
              data-nav-key="mode:daily"
            >
              <span class="splash-daily-inner">
                <span class="splash-daily-portraits" aria-hidden="true">
                  <img class="splash-daily-portrait" src="${p1Src}" alt="" draggable="false" />
                  <span class="splash-daily-vs">VS</span>
                  <img class="splash-daily-portrait" src="${p2Src}" alt="" draggable="false" />
                </span>
                <span class="splash-daily-copy">
                  <span class="splash-daily-top">
                    <span class="splash-daily-kicker">DAILY CHALLENGE · ${daily.spec.dateKey}</span>
                    <span class="splash-daily-mod-pill">${daily.spec.modifierTitle}</span>
                  </span>
                  <span class="splash-daily-matchup">${p1Def.name} VS ${p2Def.name}</span>
                  <span class="splash-daily-rule">${daily.spec.modifierDesc}</span>
                </span>
                <span class="splash-daily-status">
                  <span class="splash-daily-badge">${statusLabel}</span>
                  <span class="splash-daily-streak">STREAK: ${daily.streak} ${daily.streak === 1 ? 'DAY' : 'DAYS'}</span>
                </span>
              </span>
            </button>
          `;
        })()
      : '';

    const recordsLabel = config.medalsSummary
      ? `RECORDS <span class="records-btn-count">${config.medalsSummary.unlocked}/${config.medalsSummary.total}</span>`
      : 'RECORDS';

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop splash-backdrop">
        <div id="splash-screen" class="splash-screen ${config.preloadReady ? 'is-ready' : ''} ${hasAnySave ? 'has-saved-run' : ''} ${hasDualSaves ? 'has-dual-saved-runs' : ''} ${daily ? 'has-daily-card' : ''}">
          <div class="splash-stage-bg" aria-hidden="true">
            <div
              class="splash-stage-layer is-active"
              style="background-image:url('${base}${getTitleStageForPair(0).imageFile}?v=${SPRITE_ASSET_VERSION}')"
            ></div>
            <div class="splash-stage-layer"></div>
          </div>
          <div class="splash-vignette" aria-hidden="true"></div>
          <div class="splash-scanlines" aria-hidden="true"></div>

          <div class="splash-topbar">
            <div class="splash-version-pill">ARCADE EDITION // V3.0</div>
            <div class="title-audio-row">
              ${padBadgeHtml}
              <button type="button" class="util-btn records-top-btn" data-splash-action="records" data-nav-key="top:records">${recordsLabel}</button>
              <button type="button" class="util-btn" data-splash-action="moves" data-nav-key="top:moves">MOVES</button>
              <button type="button" class="util-btn ${!config.sfxEnabled && !config.bgmEnabled ? 'muted' : ''}" data-splash-action="settings" data-nav-key="top:settings">
                SETTINGS
              </button>
              <button type="button" class="util-btn ${config.sfxEnabled ? 'active' : 'muted'}" data-splash-action="sfx" data-nav-key="top:sfx">
                ${config.sfxEnabled ? 'SFX ON' : 'SFX OFF'}
              </button>
              <button type="button" class="util-btn ${config.bgmEnabled ? 'active' : 'muted'}" data-splash-action="bgm" data-nav-key="top:bgm">
                ${config.bgmEnabled ? 'BGM ON' : 'BGM OFF'}
              </button>
              <button type="button" class="util-btn ${config.touchUiEnabled ? 'active' : ''}" data-splash-action="touch" data-nav-key="top:touch">
                TOUCH
              </button>
            </div>
          </div>

          <div class="splash-hero">
            <div class="splash-fighter-art left" style="--swap-dir:-1" aria-hidden="true">
              <div class="splash-fighter-glow crimson"></div>
              <canvas id="splash-preview-left" class="splash-preview-canvas" width="220" height="220"></canvas>
              <div class="splash-fighter-tag p1">KAEL · BLAZE FIST</div>
            </div>

            <div class="splash-brand-center">
              <div class="splash-kicker">2D ANIME ARCADE FIGHTER</div>
              <h1 class="splash-logo">
                <span class="splash-logo-neon">NEON</span>
                <span class="splash-logo-breaker">BREAKER</span>
              </h1>
              <div class="splash-slash-bar" aria-hidden="true"></div>
              <div class="splash-features">
                10 FIGHTERS · PERFECT PARRY · EX OVERDRIVE · FINAL BOSS KUROGANE
              </div>
            </div>

            <div class="splash-fighter-art right" style="--swap-dir:1" aria-hidden="true">
              <div class="splash-fighter-glow cyan"></div>
              <canvas id="splash-preview-right" class="splash-preview-canvas" width="220" height="220"></canvas>
              <div class="splash-fighter-tag p2">YUMI · NEON EDGE</div>
            </div>
          </div>

          <div class="splash-bottom-deck">
            <div class="splash-loader" aria-live="polite">
              <div class="splash-loader-head">
                <span id="splash-progress-label" class="splash-loader-label">LOADING ARCADE ASSETS...</span>
                <span id="splash-progress-pct" class="splash-loader-pct">0%</span>
              </div>
              <div class="splash-progress-track">
                <div id="splash-progress-fill" class="splash-progress-fill" style="width: 0%"></div>
              </div>
            </div>

            <div class="splash-mode-panel">
              ${resumeStripHtml}
              ${dailyCardHtml}
              <div class="splash-mode-grid">
                ${modeButtonsHtml}
                ${tutorialButtonHtml}
                ${onlineButtonHtml}
                ${endingsButtonHtml}
              </div>
              <div class="splash-press-hint">
                ${getTitleStartHint({ ...config, hasSavedArcade: Boolean(savedArcade) })}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.splashRootEl = this.overlayLayer.querySelector('#splash-screen');
    this.splashProgressFillEl = this.overlayLayer.querySelector('#splash-progress-fill');
    this.splashProgressPctEl = this.overlayLayer.querySelector('#splash-progress-pct');
    this.splashProgressLabelEl = this.overlayLayer.querySelector('#splash-progress-label');
    this.previewRefs.splashLeft = this.overlayLayer.querySelector('#splash-preview-left');
    this.previewRefs.splashRight = this.overlayLayer.querySelector('#splash-preview-right');

    this.updatePreloadProgress(config.preloadLoaded, config.preloadTotal, config.preloadReady);

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-splash-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.splashMode as GameMode;
        this.cb.onEnterModeSelect(mode);
      });
    });

    this.overlayLayer
      .querySelector('[data-splash-action="resume-arcade"]')
      ?.addEventListener('click', () => this.cb.onResumeArcadeRun());
    this.overlayLayer
      .querySelector('[data-splash-action="abandon-arcade"]')
      ?.addEventListener('click', () => this.cb.onAbandonArcadeRun());
    this.overlayLayer
      .querySelector('[data-splash-action="resume-survival"]')
      ?.addEventListener('click', () => this.cb.onResumeSurvivalRun());
    this.overlayLayer
      .querySelector('[data-splash-action="abandon-survival"]')
      ?.addEventListener('click', () => this.cb.onAbandonSurvivalRun());
    this.overlayLayer
      .querySelector('[data-splash-action="tutorial"]')
      ?.addEventListener('click', () => this.cb.onOpenTutorialSelect());
    this.overlayLayer
      .querySelector('[data-splash-action="online"]')
      ?.addEventListener('click', () => this.cb.onOpenOnline());
    this.overlayLayer
      .querySelector('[data-splash-action="endings"]')
      ?.addEventListener('click', () => this.cb.onOpenEndings());
    this.overlayLayer
      .querySelector('[data-splash-action="records"]')
      ?.addEventListener('click', () => this.cb.onOpenRecords?.());
    this.overlayLayer
      .querySelector('[data-splash-action="daily"]')
      ?.addEventListener('click', () => this.cb.onStartDailyChallenge?.());
    this.overlayLayer
      .querySelector('[data-splash-action="moves"]')
      ?.addEventListener('click', () => this.cb.onOpenMoveList(0));
    this.overlayLayer
      .querySelector('[data-splash-action="settings"]')
      ?.addEventListener('click', () => this.cb.onOpenSettings());
    this.overlayLayer
      .querySelector('[data-splash-action="touch"]')
      ?.addEventListener('click', () => this.cb.onToggleTouchUi());
  }

  private renderFighterInfoPanel(
    def: FighterDefinition,
    slot: 0 | 1,
    roleLabel: string,
    focused: boolean,
    config: UiConfigSnapshot,
    note?: string,
  ): string {
    const isBoss = def.id === ARCADE_FINAL_BOSS_ID;
    const moves = getSignatureMoves(def);
    const hpPct = (def.maxHealth / MAX_ROSTER_HP) * 100;
    const accent = getPaletteAccent(def, config.palettes[slot]);
    const isCpuPick = slot === 1 && isSoloMode(config.mode);

    return `
      <div
        class="cs-info-panel cs-info-${slot === 0 ? 'p1' : 'p2'} ${focused ? 'is-focused' : ''} ${isBoss ? 'is-boss' : ''}"
        data-palette="${config.palettes[slot]}"
        style="--fighter-accent: ${accent}; --fighter-glow: ${accent}77;"
      >
        <div class="cs-info-top">
          <div class="cs-info-identity">
            <div class="cs-info-role-row">
              <span class="cs-info-role ${slot === 0 ? 'p1' : 'p2'}">${roleLabel}</span>
              <span class="cs-archetype-pill ${isBoss ? 'boss' : ''}">${isBoss ? '★ BOSS' : def.archetype}</span>
            </div>
            <div class="cs-info-name-line">
              <span class="cs-info-name">${def.name}</span>
              <span class="cs-info-title">${def.title}</span>
            </div>
          </div>
        </div>

        <div class="cs-stats-grid">
          ${renderReadableStatBar('POWER', (def.stats.power / 5) * 100, `${def.stats.power}/5`, 'stat-pwr')}
          ${renderReadableStatBar('SPEED', (def.stats.speed / 5) * 100, `${def.stats.speed}/5`, 'stat-spd')}
          ${renderReadableStatBar('REACH', (def.stats.range / 5) * 100, `${def.stats.range}/5`, 'stat-rng')}
          ${renderReadableStatBar('HP', hpPct, `${def.maxHealth}`, 'stat-hp')}
        </div>

        <div class="cs-sig-moves">
          <div class="cs-sig-move">
            <span class="cs-sig-tag sp">SP1</span>
            <span class="cs-sig-name">${moves.sp1}</span>
          </div>
          <div class="cs-sig-move">
            <span class="cs-sig-tag sp">SP2</span>
            <span class="cs-sig-name">${moves.sp2}</span>
          </div>
          <div class="cs-sig-move super">
            <span class="cs-sig-tag sup">SUPER</span>
            <span class="cs-sig-name">${moves.superMove}</span>
          </div>
        </div>

        ${isCpuPick ? '' : renderPaletteRow(def, slot, config)}
        ${note ? `<div class="cs-arcade-note">${note}</div>` : ''}
      </div>
    `;
  }

  private renderCharacterSelect(config: UiConfigSnapshot): void {
    const base = import.meta.env.BASE_URL;
    const selectedStage = getStageDef(config.stageId);
    // CSS custom properties resolve relative URLs against the consuming stylesheet.
    const stageBackdropUrl = new URL(`${base}${selectedStage.imageFile}?v=${SPRITE_ASSET_VERSION}`, document.baseURI).href;
    const isArcade = config.mode === 'arcade';
    const isSurvival = config.mode === 'survival';
    const isSolo = isSoloMode(config.mode);
    const displayedRivalId = isSolo ? config.arcadePreviewOpponent : config.p2Fighter;
    const p1Def = getFighterDef(config.p1Fighter);
    const rivalDef = getFighterDef(displayedRivalId);
    const p1Accent = getPaletteAccent(p1Def, config.palettes[0]);
    const rivalAccent = getPaletteAccent(rivalDef, config.palettes[1]);
    const activeSlot: 0 | 1 = isSolo ? 0 : config.activeSelectSlot;
    const showDifficulty = config.mode === 'arcade' || config.mode === 'vsCpu';

    const p2RoleLabel = isArcade
      ? `STAGE 1/${config.arcadeLadderCount} RIVAL`
      : isSurvival
        ? 'FIRST RIVAL'
      : config.mode === 'local2p'
        ? 'PLAYER 2'
        : config.mode === 'training'
          ? 'TRAINING DUMMY'
          : 'CPU RIVAL';

    const p2TabLabel =
      config.mode === 'local2p'
        ? 'PICKING P2'
        : config.mode === 'training'
          ? 'PICKING DUMMY'
          : 'PICKING RIVAL';

    const p2TileTag = isArcade
      ? 'STG 1'
      : isSurvival
        ? '1ST'
      : config.mode === 'local2p'
        ? 'P2'
        : config.mode === 'training'
          ? 'DMY'
          : 'CPU';

    const padBadgeHtml =
      config.gamepadConnectedCount > 0
        ? `<span class="pad-badge" title="Bluetooth Gamepad Connected">${
            config.gamepadConnectedCount > 1
              ? `PAD×${config.gamepadConnectedCount}`
              : 'PAD READY'
          }</span>`
        : '';

    const rosterTilesHtml = ROSTER_ORDER.map((id) => {
      const def = getFighterDef(id);
      const isP1 = config.p1Fighter === id;
      const isP2 = displayedRivalId === id;
      const isBoss = id === ARCADE_FINAL_BOSS_ID;
      const clears = config.clearCounts[id] ?? (config.clearedFighters.includes(id) ? 1 : 0);
      const masteryBadge = getRosterMasteryBadge(clears);
      const bestTime = config.bestClearTimes[id];
      const rank = getMasteryRankForClears(clears);
      const badgeTitle = `${clears} Arcade ${clears === 1 ? 'clear' : 'clears'} · ${rank.title}${bestTime ? ` · Best ${bestTime}` : ''}`;
      const isCurrentTarget = (activeSlot === 0 && isP1) || (activeSlot === 1 && isP2);

      const classes = [
        'cs-roster-tile',
        isP1 ? 'picked-p1' : '',
        isP2 ? 'picked-p2' : '',
        isP1 && isP2 ? 'picked-both' : '',
        isCurrentTarget ? 'focused-pick' : '',
        isBoss ? 'boss-tile' : '',
        masteryBadge ? `mastery-tile-${masteryBadge.tier}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `
        <button
          type="button"
          class="${classes}"
          data-cs-fighter="${id}"
          data-nav-key="fighter:${id}"
          style="--card-accent: ${def.accentColor}; --card-glow: ${def.accentColor}80;"
        >
          <div class="cs-tile-badges">
            ${isP1 ? '<span class="cs-tile-badge p1">P1</span>' : ''}
            ${isP2 ? `<span class="cs-tile-badge p2">${p2TileTag}</span>` : ''}
          </div>
          ${isBoss ? '<span class="cs-tile-boss-crown">★ BOSS</span>' : ''}
          ${
            masteryBadge
              ? `<span class="cs-tile-clear mastery-${masteryBadge.tier}" title="${badgeTitle}">${masteryBadge.text}</span>`
              : ''
          }
          <div class="cs-tile-portrait-wrap">
            <img
              class="cs-tile-portrait"
              src="${config.portraitSrc(id, isP1 ? config.palettes[0] : isP2 ? config.palettes[1] : 'default')}"
              alt="${def.name}"
              draggable="false"
            />
          </div>
          <div class="cs-tile-nameplate">
            <div class="cs-tile-name">${def.name}</div>
            <span class="cs-tile-archetype">${isBoss ? 'BOSS' : def.archetype}</span>
          </div>
        </button>
      `;
    }).join('');

    const stagePillsHtml = STAGE_LIST.map((stage) => {
      const active = config.stageId === stage.id;
      const homeFighterName = getFighterDef(stage.homeFighterId).name;
      return `
        <button
          type="button"
          class="cs-stage-pill ${active ? 'active' : ''}"
          data-stage="${stage.id}"
          data-nav-key="stage:${stage.id}"
          title="${stage.name} (HOME: ${homeFighterName})"
          aria-pressed="${active ? 'true' : 'false'}"
          ${config.stageLocked ? 'disabled' : ''}
        >
          <img
            class="cs-stage-thumb"
            src="${base}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}"
            alt=""
            draggable="false"
          />
          <span class="cs-stage-pill-meta">
            <span class="cs-stage-pill-name">${stage.tileName ?? stage.shortName}</span>
            <span class="cs-stage-home-badge"><span class="cs-home-prefix">HOME: </span>${homeFighterName}</span>
          </span>
        </button>
      `;
    }).join('');

    const diffPillsHtml = showDifficulty
      ? `
          <div class="cs-bottom-group cs-diff-group">
            <span class="cs-mini-label">CPU</span>
            <div class="cs-pill-strip">
              ${DIFFICULTY_LABELS.map(
                (d) => `
                  <button
                    type="button"
                    class="pill-btn diff cs-compact-pill ${config.difficulty === d.id ? 'active' : ''}"
                    data-diff="${d.id}"
                    data-nav-key="diff:${d.id}"
                  >
                    <span>${d.label}</span>
                  </button>
                `,
              ).join('')}
            </div>
          </div>
        `
      : `
          <div class="cs-bottom-group cs-mode-note-group">
            <span class="config-badge ${config.mode === 'training' ? 'training' : 'local'}">
              ${
                config.mode === 'training'
                  ? '∞ TIME · AUTO REFILL · HITBOXES'
                  : isSurvival
                    ? `BEST STREAK ${config.survivalBest} · HP CARRIES OVER`
                  : '2P VERSUS · KEYBOARD / 2 PADS'
              }
            </span>
          </div>
        `;

    const slotControlsHtml = isSolo
      ? `
          <div class="cs-slot-tabs">
            <button type="button" class="cs-slot-tab p1 active" data-cs-slot="0" data-nav-key="slot:0">
              <span>PICKING P1</span>
            </button>
            <div class="cs-arcade-ladder-tag">
              <span class="cs-ladder-stage">${isArcade ? 'STG 1' : 'WAVE 1'}: ${rivalDef.name}</span>
              <span class="cs-ladder-arrow">→</span>
              <span class="cs-ladder-boss">★ ${isArcade ? 'BOSS KUROGANE' : 'BOSS RUSH'}</span>
            </div>
          </div>
        `
      : `
          <div class="cs-slot-tabs">
            <button type="button" class="cs-slot-tab p1 ${activeSlot === 0 ? 'active' : ''}" data-cs-slot="0" data-nav-key="slot:0">
              <span>PICKING P1</span>
            </button>
            <button type="button" class="cs-slot-tab p2 ${activeSlot === 1 ? 'active' : ''}" data-cs-slot="1" data-nav-key="slot:1">
              <span>${p2TabLabel}</span>
            </button>
          </div>
        `;

    const ctaText =
      config.mode === 'training'
        ? 'TRAIN!'
        : config.mode === 'arcade'
          ? 'START ARCADE'
          : isSurvival
            ? 'START RUN'
          : 'FIGHT!';

    const rivalNote = isArcade
      ? `${config.arcadeLadderCount} STAGES · ENDS WITH ★ KUROGANE`
      : isSurvival
        ? 'TWO WAVES, THEN ★ BOSS RUSH'
        : undefined;

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop cs-backdrop">
        <div class="cs-shell">
          <!-- Top Bar -->
          <header class="cs-header">
            <div class="cs-header-left">
              <button type="button" class="cs-back-btn" data-cs-action="back" data-nav-key="cs:back">
                <span>← BACK</span>
              </button>
              <span class="cs-mode-chip ${config.mode}">${getModeTitle(config.mode)}</span>
            </div>

            <div class="cs-header-title">CHARACTER SELECT</div>

            <div class="title-audio-row">
              ${padBadgeHtml}
              <button type="button" class="util-btn" data-cs-action="moves" data-nav-key="cs:moves">MOVES</button>
              <button type="button" class="util-btn ${config.sfxEnabled ? 'active' : 'muted'}" data-cs-action="sfx" data-nav-key="cs:sfx">
                ${config.sfxEnabled ? 'SFX' : 'SFX OFF'}
              </button>
              <button type="button" class="util-btn ${config.bgmEnabled ? 'active' : 'muted'}" data-cs-action="bgm" data-nav-key="cs:bgm">
                ${config.bgmEnabled ? 'BGM' : 'BGM OFF'}
              </button>
              <button type="button" class="util-btn ${config.touchUiEnabled ? 'active' : ''}" data-cs-action="touch" data-nav-key="cs:touch">
                TOUCH
              </button>
            </div>
          </header>

          <!-- Upper Half: Live Animated Fighter Showcase + Big Readable Fighter Info -->
          <section class="cs-upper">
            ${this.renderFighterInfoPanel(p1Def, 0, 'PLAYER 1', activeSlot === 0, config)}

            <div
              class="cs-stage-showcase"
              style="--cs-stage-bg: url('${stageBackdropUrl}'); --cs-stage-accent: ${selectedStage.accentColor};"
            >
              <div
                class="cs-fighter-stage p1 ${activeSlot === 0 ? 'active-slot' : ''}"
                data-cs-slot="0"
                style="--fighter-accent: ${p1Accent}; --fighter-glow: ${p1Accent}77;"
              >
                <div class="cs-stage-slot-badge p1">P1 · ${p1Def.name}</div>
                <div class="cs-canvas-wrap">
                  <div class="cs-pedestal-glow"></div>
                  <canvas id="cs-preview-p1" class="cs-preview-canvas" width="240" height="240"></canvas>
                </div>
                <div class="cs-stage-sub">${p1Def.title}</div>
              </div>

              <div class="cs-vs-divider" aria-hidden="true">
                <div class="cs-vs-slash"></div>
                <div class="cs-vs-text">VS</div>
              </div>

              <div
                class="cs-fighter-stage p2 ${activeSlot === 1 ? 'active-slot' : ''} ${isSolo ? 'arcade-rival' : ''}"
                data-cs-slot="1"
                style="--fighter-accent: ${rivalAccent}; --fighter-glow: ${rivalAccent}77;"
              >
                <div class="cs-stage-slot-badge p2">${p2TileTag} · ${rivalDef.name}</div>
                <div class="cs-canvas-wrap">
                  <div class="cs-pedestal-glow"></div>
                  <canvas id="cs-preview-p2" class="cs-preview-canvas" width="240" height="240"></canvas>
                </div>
                <div class="cs-stage-sub">
                  ${isArcade ? 'STG 1 → ★ KUROGANE' : isSurvival ? 'WAVE 1 → ★ BOSS RUSH' : rivalDef.title}
                </div>
              </div>
            </div>

            ${this.renderFighterInfoPanel(rivalDef, 1, p2RoleLabel, activeSlot === 1, config, rivalNote)}
          </section>

          <!-- Lower Half: Slot Toggle + Single Shared 10-Fighter Roster Strip + Stage/Diff/FIGHT -->
          <section class="cs-lower">
            <div class="cs-slot-bar">
              ${slotControlsHtml}
              <div class="cs-slot-bar-right">
                ${diffPillsHtml}
                <button type="button" class="cs-random-btn" data-cs-action="random" data-nav-key="cs:random" title="Random Fighter">
                  <span>⚡ RANDOM</span>
                </button>
              </div>
            </div>

            <div class="cs-roster-strip" role="listbox" aria-label="Fighter Roster">
              ${rosterTilesHtml}
            </div>

            <footer class="cs-bottom-bar">
              <div class="cs-bottom-group cs-stage-group">
                <span class="cs-mini-label">STAGE</span>
                <div class="cs-stage-pills">${stagePillsHtml}</div>
              </div>

              <div class="cs-bottom-extra">${diffPillsHtml}</div>

              <button type="button" id="btn-start-fight" class="fight-cta cs-fight-cta" data-nav-key="cs:fight">
                <span>${ctaText}</span>
              </button>
            </footer>
          </section>
        </div>
      </div>
    `;

    this.previewRefs.p1 = this.overlayLayer.querySelector('#cs-preview-p1');
    this.previewRefs.p2 = this.overlayLayer.querySelector('#cs-preview-p2');

    this.overlayLayer
      .querySelector('[data-cs-action="back"]')
      ?.addEventListener('click', () => this.cb.onBackToTitle());
    this.overlayLayer
      .querySelector('[data-cs-action="moves"]')
      ?.addEventListener('click', () => this.cb.onOpenMoveList(activeSlot));
    this.overlayLayer
      .querySelector('[data-cs-action="sfx"]')
      ?.addEventListener('click', () => this.cb.onToggleSfx());
    this.overlayLayer
      .querySelector('[data-cs-action="bgm"]')
      ?.addEventListener('click', () => this.cb.onToggleBgm());
    this.overlayLayer
      .querySelector('[data-cs-action="touch"]')
      ?.addEventListener('click', () => this.cb.onToggleTouchUi());
    this.overlayLayer
      .querySelector('[data-cs-action="random"]')
      ?.addEventListener('click', () => this.cb.onRandomFighter());

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-cs-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        if (isSolo) return;
        const slot = Number(el.dataset.csSlot) as 0 | 1;
        this.cb.onSelectSlot(slot);
      });
    });

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-cs-fighter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fighter = btn.dataset.csFighter as FighterId;
        this.cb.onSelectFighter(activeSlot, fighter);
      });
    });

    this.overlayLayer.querySelectorAll<HTMLButtonElement>('[data-cs-palette]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled || btn.dataset.csPaletteLocked === 'true') return;
        const slot = Number(btn.dataset.csPaletteSlot) as 0 | 1;
        this.cb.onSelectPalette(slot, btn.dataset.csPalette as PaletteId);
      });
    });

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stage = btn.dataset.stage as StageId;
        this.cb.onSelectStage(stage);
      });
    });

    const activeStageBtn = this.overlayLayer.querySelector<HTMLElement>('.cs-stage-pill.active');
    activeStageBtn?.scrollIntoView({ behavior: 'auto', inline: 'nearest', block: 'nearest' });

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.diff as AiDifficulty;
        this.cb.onSelectDifficulty(diff);
      });
    });

    this.overlayLayer
      .querySelector('#btn-start-fight')
      ?.addEventListener('click', () => this.cb.onStartFight());
  }

  private renderAudioSettingsPanel(
    config: UiConfigSnapshot,
    opts: { showLayout: boolean },
  ): string {
    return renderAudioSettingsMarkup(config, opts);
  }

  private bindAudioSettingsPanel(root: HTMLElement): void {
    root
      .querySelector('[data-settings-action="bgm"]')
      ?.addEventListener('click', () => this.cb.onToggleBgm());
    root
      .querySelector('[data-settings-action="sfx"]')
      ?.addEventListener('click', () => this.cb.onToggleSfx());
    root
      .querySelector('[data-settings-action="layout"]')
      ?.addEventListener('click', () => this.cb.onToggleLayout());

    const musicSlider = root.querySelector<HTMLInputElement>('[data-vol-slider="music"]');
    const musicPctEl = root.querySelector<HTMLElement>('[data-vol-pct="music"]');
    musicSlider?.addEventListener('input', () => {
      const pct = Number(musicSlider.value);
      syncVolumeSliderVisual(musicSlider, pct);
      if (musicPctEl) musicPctEl.textContent = `${pct}%`;
      this.cb.onSetMusicVolume(pct / 100);
    });

    const sfxSlider = root.querySelector<HTMLInputElement>('[data-vol-slider="sfx"]');
    const sfxPctEl = root.querySelector<HTMLElement>('[data-vol-pct="sfx"]');
    sfxSlider?.addEventListener('input', () => {
      const pct = Number(sfxSlider.value);
      syncVolumeSliderVisual(sfxSlider, pct);
      if (sfxPctEl) sfxPctEl.textContent = `${pct}%`;
      this.cb.onSetSfxVolume(pct / 100);
    });
  }

  private renderSettingsModal(config: UiConfigSnapshot): void {
    this.overlayLayer.innerHTML = renderSettingsModalMarkup(config);

    this.bindAudioSettingsPanel(this.overlayLayer);
    this.overlayLayer.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.settingsTab as SettingsTab;
        if (tab === 'general' || tab === 'controls') {
          this.cb.onSelectSettingsTab(tab);
        }
      });
    });
    this.overlayLayer
      .querySelector('[data-settings-action="screen-shake"]')
      ?.addEventListener('click', () => this.cb.onCycleScreenShake(1));
    this.overlayLayer
      .querySelector('[data-settings-action="reduced-flashes"]')
      ?.addEventListener('click', () => this.cb.onToggleReducedFlashes());
    this.overlayLayer
      .querySelector('[data-settings-action="cancel-remap"]')
      ?.addEventListener('click', () => this.cb.onCancelRemapAction());
    this.overlayLayer
      .querySelector('[data-settings-action="reset-keys"]')
      ?.addEventListener('click', () => this.cb.onResetKeyBindings());
    this.overlayLayer.querySelectorAll<HTMLElement>('[data-remap-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.remapAction as RemappableAction | undefined;
        if (action) this.cb.onStartRemapAction(action);
      });
    });
    this.overlayLayer
      .querySelector('[data-modal="close-settings"]')
      ?.addEventListener('click', () => this.cb.onCloseSettings());
  }

  private renderConfirmModal(modal: ConfirmModalSnapshot): void {
    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="modal-card confirm-card ${modal.danger ? 'is-danger' : ''}" role="alertdialog" aria-modal="true" aria-label="${modal.title}">
          <div class="modal-title">${modal.title}</div>
          <div class="modal-sub confirm-message">${modal.message}</div>
          <div class="modal-actions confirm-actions">
            <button type="button" class="modal-btn" data-confirm="cancel" data-nav-key="confirm:cancel"><span>${modal.cancelLabel}</span></button>
            <button type="button" class="modal-btn ${modal.danger ? 'danger' : 'primary'}" data-confirm="ok" data-nav-key="confirm:ok"><span>${modal.confirmLabel}</span></button>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer
      .querySelector('[data-confirm="cancel"]')
      ?.addEventListener('click', () => this.cb.onConfirmModalCancel());
    this.overlayLayer
      .querySelector('[data-confirm="ok"]')
      ?.addEventListener('click', () => this.cb.onConfirmModalOk());
  }

  private renderTutorialSelectModal(): void {
    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="modal-card tutorial-select-card">
          <div class="modal-title">TUTORIAL</div>
          <div class="modal-sub">CHOOSE A TRAINING TRACK</div>
          <div class="tut-track-grid" role="group" aria-label="Tutorial Tracks">
            <button
              type="button"
              class="tut-track-card basics"
              data-tut-track="basics"
              data-nav-key="tut-pick:basics"
            >
              <span class="tut-track-card-head">
                <span class="tut-track-card-title">BASICS</span>
                <span class="tut-track-card-count">6 STEPS</span>
              </span>
              <span class="tut-track-card-steps">MOVE · BLOCK · THROW · SPECIAL · PARRY · SUPER</span>
              <span class="tut-track-card-desc">Core movement, defense, grabs, specials, and super moves.</span>
            </button>
            <button
              type="button"
              class="tut-track-card advanced"
              data-tut-track="advanced"
              data-nav-key="tut-pick:advanced"
            >
              <span class="tut-track-card-head">
                <span class="tut-track-card-title">ADVANCED</span>
                <span class="tut-track-card-count">5 STEPS</span>
              </span>
              <span class="tut-track-card-steps">COMBO · CANCEL · EX MOVE · TECH · SUPER COMBO</span>
              <span class="tut-track-card-desc">Chain combos, special cancels, EX meter, throw techs, and super combos.</span>
            </button>
          </div>
          <div class="modal-actions">
            <button type="button" class="modal-btn" data-tut-pick-close="1" data-nav-key="tut-pick:close"><span>BACK</span></button>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer
      .querySelector('[data-tut-track="basics"]')
      ?.addEventListener('click', () => this.cb.onStartTutorialTrack('basics'));
    this.overlayLayer
      .querySelector('[data-tut-track="advanced"]')
      ?.addEventListener('click', () => this.cb.onStartTutorialTrack('advanced'));
    this.overlayLayer
      .querySelector('[data-tut-pick-close]')
      ?.addEventListener('click', () => this.cb.onCloseTutorialSelect());
  }

  private renderPauseModal(config: UiConfigSnapshot): void {
    const isTutorial = config.mode === 'tutorial';
    const otherTutorialTrack: TutorialTrackId = config.tutorial?.otherTrack ?? 'advanced';
    const switchTutorialLabel =
      otherTutorialTrack === 'advanced' ? 'SWITCH TO ADVANCED' : 'SWITCH TO BASICS';
    const isArcade = config.mode === 'arcade';
    const isSurvival = config.mode === 'survival';
    const isDaily = Boolean(config.activeDaily);
    const isSavedRunMode = isArcade || isSurvival;
    const resumeLabel = isTutorial ? 'RESUME TUTORIAL' : 'RESUME FIGHT';
    const rematchLabel = isTutorial
      ? 'RESTART TRACK'
      : config.mode === 'training'
        ? 'RESET POSITIONS'
        : isSurvival
          ? 'RESTART RUN'
          : isDaily
            ? 'RETRY DAILY'
            : 'REMATCH';
    const backAction = isTutorial || isSavedRunMode || isDaily ? 'title' : 'select';
    const backLabel = isSavedRunMode
      ? 'SAVE & QUIT'
      : isTutorial || isDaily
        ? 'MAIN MENU'
        : 'CHARACTER SELECT';
    const pauseSubtitle = isDaily && config.activeDaily
      ? `DAILY CHALLENGE · ${config.activeDaily.spec.modifierTitle} · ${getPauseResumeHint(config)}`
      : isArcade
        ? `FIGHT ${config.arcadeStage} OF ${config.arcadeTotalStages} · ${getPauseResumeHint(config)}`
        : isSurvival
          ? `FIGHT ${(config.survival?.streak ?? 0) + 1} · STREAK ${config.survival?.streak ?? 0} · ${getPauseResumeHint(config)}`
          : isTutorial
            ? `${config.tutorial?.track === 'advanced' ? 'ADVANCED TUTORIAL' : 'BASICS TUTORIAL'} · ${getPauseResumeHint(config)}`
            : getPauseResumeHint(config);
    const layoutBtnHtml =
      config.mode !== 'local2p'
        ? `<button type="button" class="modal-setting-btn active" data-pause-setting="layout" data-nav-key="pause:layout">
             ${config.keyBindings ? 'KEYS: CUSTOM' : config.layout === 'standard' ? 'KEYS: WASD+JKL' : 'KEYS: ARROWS+ZXC'}
           </button>`
        : '';
    const switchTrackBtnHtml = isTutorial
      ? `<button type="button" class="modal-btn" data-modal="switch-tutorial" data-nav-key="modal:switch-tutorial"><span>${switchTutorialLabel}</span></button>`
      : '';

    const showLayout = !config.touchUiEnabled && config.mode !== 'local2p';
    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="modal-card pause-card">
          <div class="modal-title">PAUSED</div>
          <div class="modal-sub">${pauseSubtitle}</div>
          ${this.renderAudioSettingsPanel(config, { showLayout })}
          <div class="modal-actions">
            <button type="button" class="modal-btn primary" data-modal="resume" data-nav-key="modal:resume"><span>${resumeLabel}</span></button>
            <button type="button" class="modal-btn" data-modal="moves" data-nav-key="modal:moves"><span>MOVE LIST</span></button>
            <button type="button" class="modal-btn" data-modal="settings" data-nav-key="modal:settings"><span>SETTINGS</span></button>
            <button type="button" class="modal-btn" data-modal="${isTutorial ? 'restart-tutorial' : 'rematch'}" data-nav-key="modal:rematch"><span>${rematchLabel}</span></button>
            ${switchTrackBtnHtml}
            <button type="button" class="modal-btn" data-modal="${backAction}" data-nav-key="modal:back"><span>${backLabel}</span></button>
          </div>
          <div class="modal-settings-row" role="group" aria-label="Quick Settings">
            <button type="button" class="modal-setting-btn ${config.sfxEnabled ? 'active' : 'muted'}" data-pause-setting="sfx" data-nav-key="pause:sfx">
              ${config.sfxEnabled ? 'SFX ON' : 'SFX OFF'}
            </button>
            <button type="button" class="modal-setting-btn ${config.bgmEnabled ? 'active' : 'muted'}" data-pause-setting="bgm" data-nav-key="pause:bgm">
              ${config.bgmEnabled ? 'BGM ON' : 'BGM OFF'}
            </button>
            ${layoutBtnHtml}
            <button type="button" class="modal-setting-btn ${config.touchUiEnabled ? 'active' : ''}" data-pause-setting="touch" data-nav-key="pause:touch">
              ${config.touchUiEnabled ? 'TOUCH ON' : 'TOUCH OFF'}
            </button>
          </div>
        </div>
      </div>
    `;

    this.bindAudioSettingsPanel(this.overlayLayer);
    this.overlayLayer
      .querySelector('[data-modal="resume"]')
      ?.addEventListener('click', () => this.cb.onResume());
    this.overlayLayer
      .querySelector('[data-modal="moves"]')
      ?.addEventListener('click', () => this.cb.onOpenMoveList(0));
    this.overlayLayer
      .querySelector('[data-modal="settings"]')
      ?.addEventListener('click', () => this.cb.onOpenSettings());
    this.overlayLayer
      .querySelector('[data-modal="rematch"]')
      ?.addEventListener('click', () => this.cb.onRematch());
    this.overlayLayer
      .querySelector('[data-modal="restart-tutorial"]')
      ?.addEventListener('click', () => this.cb.onRestartTutorial());
    this.overlayLayer
      .querySelector('[data-modal="switch-tutorial"]')
      ?.addEventListener('click', () => this.cb.onStartTutorialTrack(otherTutorialTrack));
    this.overlayLayer
      .querySelector('[data-modal="select"]')
      ?.addEventListener('click', () => this.cb.onBackToSelect());
    this.overlayLayer
      .querySelector('[data-modal="title"]')
      ?.addEventListener('click', () => this.cb.onQuitToTitle());

    this.overlayLayer
      .querySelector('[data-pause-setting="sfx"]')
      ?.addEventListener('click', () => this.cb.onToggleSfx());
    this.overlayLayer
      .querySelector('[data-pause-setting="bgm"]')
      ?.addEventListener('click', () => this.cb.onToggleBgm());
    this.overlayLayer
      .querySelector('[data-pause-setting="layout"]')
      ?.addEventListener('click', () => this.cb.onToggleLayout());
    this.overlayLayer
      .querySelector('[data-pause-setting="touch"]')
      ?.addEventListener('click', () => this.cb.onToggleTouchUi());
  }

  private renderTutorialCompleteModal(tut: TutorialHudSnapshot): void {
    const isBasics = tut.track === 'basics';
    const title = isBasics ? 'BASICS COMPLETE!' : 'ADVANCED COMPLETE!';
    const subtitle = isBasics
      ? 'YOU MASTERED MOVE, BLOCK, THROW, SPECIAL, PARRY, AND SUPER'
      : 'YOU MASTERED COMBOS, CANCELS, EX MOVES, THROW TECH, AND SUPER COMBOS';
    const actionsHtml = isBasics
      ? `
          <button type="button" class="modal-btn primary" data-tut-end="advanced" data-nav-key="tut:advanced"><span>NEXT: ADVANCED TUTORIAL</span></button>
          <button type="button" class="modal-btn" data-tut-end="arcade" data-nav-key="tut:arcade"><span>START ARCADE</span></button>
          <button type="button" class="modal-btn" data-tut-end="replay" data-nav-key="tut:replay"><span>REPLAY BASICS</span></button>
          <button type="button" class="modal-btn" data-tut-end="title" data-nav-key="tut:title"><span>MAIN MENU</span></button>
        `
      : `
          <button type="button" class="modal-btn primary" data-tut-end="arcade" data-nav-key="tut:arcade"><span>START ARCADE</span></button>
          <button type="button" class="modal-btn" data-tut-end="replay" data-nav-key="tut:replay"><span>REPLAY ADVANCED</span></button>
          <button type="button" class="modal-btn" data-tut-end="basics" data-nav-key="tut:basics"><span>PLAY BASICS</span></button>
          <button type="button" class="modal-btn" data-tut-end="title" data-nav-key="tut:title"><span>MAIN MENU</span></button>
        `;

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop" style="background: rgba(5, 7, 17, 0.55);">
        <div class="modal-card tutorial-complete">
          <div class="modal-title">${title}</div>
          <div class="modal-sub">${subtitle}</div>
          <div class="modal-actions">
            ${actionsHtml}
          </div>
        </div>
      </div>
    `;

    this.overlayLayer
      .querySelector('[data-tut-end="advanced"]')
      ?.addEventListener('click', () => this.cb.onStartTutorialTrack('advanced'));
    this.overlayLayer
      .querySelector('[data-tut-end="basics"]')
      ?.addEventListener('click', () => this.cb.onStartTutorialTrack('basics'));
    this.overlayLayer
      .querySelector('[data-tut-end="arcade"]')
      ?.addEventListener('click', () => this.cb.onEnterModeSelect('arcade'));
    this.overlayLayer
      .querySelector('[data-tut-end="replay"]')
      ?.addEventListener('click', () => this.cb.onRestartTutorial());
    this.overlayLayer
      .querySelector('[data-tut-end="title"]')
      ?.addEventListener('click', () => this.cb.onQuitToTitle());
  }

  private renderMoveListModal(config: UiConfigSnapshot): void {
    const p1Def = getFighterDef(config.p1Fighter);
    const displayedP2Id =
      config.screen === 'select' && isSoloMode(config.mode)
        ? config.arcadePreviewOpponent
        : config.p2Fighter;
    const p2Def = getFighterDef(displayedP2Id);
    const activeFighterId =
      config.moveListFighter ?? (config.moveListTab === 0 ? config.p1Fighter : displayedP2Id);
    const activeDef = getFighterDef(activeFighterId);
    const isBoss = activeDef.id === ARCADE_FINAL_BOSS_ID;
    const p2Prefix =
      config.mode === 'local2p'
        ? 'P2'
        : config.mode === 'training' || config.mode === 'tutorial'
          ? 'DUMMY'
          : config.isFinalBossStage
            ? 'BOSS'
            : 'CPU';

    const labelCtx: ControlLabelContext = {
      device: config.activeInputDevice,
      layout: config.layout,
      mode: config.mode,
      player: config.moveListTab,
      keyBindings: config.keyBindings ?? null,
    };
    const deviceSummary = getMoveListDeviceSummary(labelCtx);
    const systemGroups = getSystemGuideGroups(labelCtx);
    const showLayoutSwitch =
      config.activeInputDevice === 'keyboard' && config.mode !== 'local2p';

    const rosterPillsHtml = ROSTER_ORDER.map((id) => {
      const def = getFighterDef(id);
      const isSelected = id === activeDef.id;
      const isBossId = id === ARCADE_FINAL_BOSS_ID;
      return `
        <button
          type="button"
          class="ml-roster-pill ${isSelected ? 'active' : ''} ${isBossId ? 'boss-pill' : ''}"
          data-ml-fighter="${id}"
          data-nav-key="ml:fighter:${id}"
          style="--card-accent: ${def.accentColor};"
        >
          <span>${def.name}${isBossId ? ' ★' : ''}</span>
        </button>
      `;
    }).join('');

    const movesRowsHtml = activeDef.moveList
      .map((entry) => {
        const tag = getMoveTag(entry);
        const costBadge =
          entry.meterCost && entry.meterCost > 0
            ? `<span class="move-cost">${entry.meterCost}%</span>`
            : '';
        const inputText = formatMoveInput(entry.id, labelCtx, entry.input);
        const descText = formatMoveDescription(entry.description, labelCtx);
        return `
          <div class="move-row">
            <div class="move-row-main">
              <span class="move-tag ${tag.cls}">${tag.label}</span>
              <span class="move-name">${entry.name}</span>
              ${costBadge}
              <span class="move-input">${inputText}</span>
            </div>
            <div class="move-desc">${descText}</div>
          </div>
        `;
      })
      .join('');

    const systemRowsHtml = systemGroups
      .map(
        (group) => `
        <div class="system-group-title">${group.title}</div>
        ${group.items
          .map(
            (sys) => `
          <div class="system-item">
            <div class="system-item-head">
              <span class="system-item-title">${sys.title}</span>
              <span class="system-item-input">${sys.input}</span>
            </div>
            <div class="system-item-desc">${sys.desc}</div>
          </div>
        `,
          )
          .join('')}
      `,
      )
      .join('');

    const deviceMetaHtml = `
      <div class="movelist-device-bar">
        <span class="movelist-device-pill device-${config.activeInputDevice}">${deviceSummary.badge}</span>
        ${
          showLayoutSwitch
            ? `<button type="button" class="util-btn active movelist-layout-btn" data-ml-layout data-nav-key="ml:layout" title="Switch 1P Keyboard Layout">
                 SWITCH KEYS
               </button>`
            : ''
        }
        <button type="button" class="util-btn movelist-close" data-ml-close data-nav-key="ml:close">CLOSE ✕</button>
      </div>
    `;

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="movelist-modal" style="--fighter-accent: ${activeDef.accentColor}; --fighter-glow: ${activeDef.accentColor}77;">
          <div class="movelist-header">
            <div class="movelist-tabs">
              <button type="button" class="pill-btn ${activeDef.id === config.p1Fighter && config.moveListTab === 0 ? 'active' : ''}" data-ml-tab="0" data-nav-key="ml:tab:0">
                <span>P1 · ${p1Def.name}</span>
              </button>
              <button type="button" class="pill-btn diff ${activeDef.id === displayedP2Id && config.moveListTab === 1 ? 'active' : ''}" data-ml-tab="1" data-nav-key="ml:tab:1">
                <span>${p2Prefix} · ${p2Def.name}</span>
              </button>
            </div>
            ${deviceMetaHtml}
          </div>

          <div class="movelist-roster-bar" role="tablist" aria-label="All Fighters Move Lists">
            ${rosterPillsHtml}
          </div>

          <div class="movelist-body">
            <div class="movelist-fighter-col">
              <div class="movelist-fighter-banner ${isBoss ? 'boss-banner' : ''}">
                <img
                  class="movelist-portrait"
                  src="${import.meta.env.BASE_URL}sprites/${activeDef.id}/portrait.png?v=${SPRITE_ASSET_VERSION}"
                  alt="${activeDef.name}"
                  draggable="false"
                />
                <div class="movelist-fighter-info">
                  <div class="movelist-fighter-name-row">
                    <span class="movelist-fighter-name">${activeDef.name}</span>
                    <span class="fighter-archetype-badge ${isBoss ? 'boss-badge' : ''}">${isBoss ? '★ BOSS' : activeDef.archetype}</span>
                  </div>
                  <div class="movelist-fighter-title">${activeDef.title}</div>
                </div>
                <div class="movelist-fighter-stats">
                  ${renderStatBar('PWR', activeDef.stats.power)}
                  ${renderStatBar('SPD', activeDef.stats.speed)}
                  ${renderStatBar('RNG', activeDef.stats.range)}
                </div>
              </div>
              <div class="movelist-scroll">
                ${movesRowsHtml}
              </div>
            </div>

            <div class="movelist-system-col">
              <div class="movelist-section-title">COMBOS, AIR RAVE & CANCELS</div>
              <div class="system-list">
                ${systemRowsHtml}
              </div>
              <div class="movelist-pad-ref device-${config.activeInputDevice}">
                <strong>${deviceSummary.label}</strong> ${deviceSummary.bindings}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-ml-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = Number(btn.dataset.mlTab) as 0 | 1;
        this.cb.onSelectMoveListTab(tab);
      });
    });

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-ml-fighter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fighterId = btn.dataset.mlFighter as FighterId;
        this.cb.onSelectMoveListFighter(fighterId);
      });
    });

    this.overlayLayer
      .querySelector('[data-ml-layout]')
      ?.addEventListener('click', () => this.cb.onToggleLayout());

    this.overlayLayer
      .querySelector('[data-ml-close]')
      ?.addEventListener('click', () => this.cb.onCloseMoveList());
  }

  private renderMatchEndModal(config: UiConfigSnapshot): void {
    const { survival, winQuote, activeDaily } = config;
    const button = (action: string, label: string, cls = ''): string =>
      `<button type="button" class="modal-btn ${cls}" data-modal="${action}" data-nav-key="end:${action}"><span>${label}</span></button>`;

    let actions: string;
    if (activeDaily) {
      actions =
        button('rematch', 'RETRY DAILY', activeDaily.outcome === 'cleared' ? '' : 'primary') +
        button('title', 'MAIN MENU', activeDaily.outcome === 'cleared' ? 'primary' : '');
    } else if (survival?.result === 'win') {
      const nextLabel = survival.nextIsBossRush
        ? `BOSS RUSH: ${getFighterDef(survival.nextOpponent).name}`
        : `NEXT: ${getFighterDef(survival.nextOpponent).name}`;
      actions =
        button('next-survival', nextLabel, `primary ${survival.nextIsBossRush ? 'boss-cta' : ''}`) +
        button('select', 'END RUN');
    } else if (survival) {
      actions =
        button('rematch', 'TRY AGAIN', 'primary') +
        button('select', 'CHARACTER SELECT') +
        button('title', 'MAIN MENU');
    } else if (config.mode === 'arcade' && !config.canAdvanceArcade) {
      actions =
        button('rematch', 'CONTINUE', 'primary') +
        button('select', 'END RUN') +
        button('title', 'MAIN MENU');
    } else {
      const next = config.canAdvanceArcade
        ? button(
            'next-arcade',
            config.isNextStageFinalBoss ? 'FACE FINAL BOSS' : 'NEXT STAGE',
            `primary ${config.isNextStageFinalBoss ? 'boss-cta' : ''}`,
          )
        : '';
      actions =
        next +
        button('rematch', 'REMATCH', config.canAdvanceArcade ? '' : 'primary') +
        button('select', 'CHARACTER SELECT');
    }

    const quoteHtml = winQuote
      ? `
          <figure class="win-quote">
            <img src="${config.portraitSrc(winQuote.fighterId, winQuote.palette)}" alt="" draggable="false" />
            <blockquote>“${winQuote.text}”</blockquote>
          </figure>`
      : '';

    const dailySummaryHtml = activeDaily
      ? `
          <div class="daily-end-summary ${activeDaily.outcome === 'cleared' ? 'is-cleared' : 'is-failed'}">
            <div class="daily-end-row">
              <span class="daily-end-tag">${activeDaily.spec.modifierTitle}</span>
              <span class="daily-end-streak">STREAK: ${activeDaily.streak} ${activeDaily.streak === 1 ? 'DAY' : 'DAYS'}</span>
            </div>
            <div class="daily-end-note">${
              activeDaily.outcome === 'cleared'
                ? activeDaily.newlyCompleted
                  ? 'TODAY COMPLETED: COME BACK TOMORROW TO GROW YOUR STREAK!'
                  : 'DAILY CHALLENGE ALREADY COMPLETED TODAY.'
                : activeDaily.outcome === 'missed_super_finish'
                  ? 'OBJECTIVE MISSED: FINISH THE FINAL ROUND WITH A SUPER MOVE KO.'
                  : activeDaily.spec.modifierDesc
            }</div>
          </div>
        `
      : '';

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop" style="background: rgba(5, 7, 17, 0.35);">
        <div class="modal-card match-end">
          <div class="modal-title">${config.matchEndTitle}</div>
          <div class="modal-sub">${config.matchEndSubtitle}</div>
          ${quoteHtml}
          ${dailySummaryHtml}
          ${survival ? renderSurvivalSummary(survival) : ''}
          <div class="modal-actions">${actions}</div>
        </div>
      </div>
    `;

    const handlers: Record<string, () => void> = {
      'next-arcade': this.cb.onNextArcadeStage,
      'next-survival': this.cb.onNextSurvivalFight,
      rematch: this.cb.onRematch,
      select: this.cb.onBackToSelect,
      title: this.cb.onQuitToTitle,
    };
    this.overlayLayer.querySelectorAll<HTMLElement>('[data-modal]').forEach((btn) => {
      btn.addEventListener('click', () => handlers[btn.dataset.modal ?? '']?.());
    });
  }

  private renderControlsBar(config: UiConfigSnapshot): void {
    let legendHtml = '';
    if (config.mode === 'local2p') {
      legendHtml = `
        <span class="controls-chip"><strong>P1:</strong> <span class="kbd">WASD</span> <span class="kbd">F</span><span class="kbd">G</span><span class="kbd">H</span> <span class="kbd">R</span><span class="kbd">T</span><span class="kbd">Y</span> <span class="kbd">V</span>Thrw <span class="kbd">E</span>EX</span>
        <span class="controls-chip">| <strong>P2:</strong> <span class="kbd">ARROWS</span> <span class="kbd">J</span><span class="kbd">K</span><span class="kbd">L</span> <span class="kbd">U</span><span class="kbd">I</span><span class="kbd">O</span> <span class="kbd">M</span>/<span class="kbd">Num0</span>Thrw <span class="kbd">N</span>/<span class="kbd">Num.</span>EX</span>
        <span class="controls-chip">| <span class="kbd">2×→</span>Dash <span class="kbd">→</span>Parry</span>
      `;
    } else if (config.keyBindings) {
      const b = getControlButtonMap({
        device: 'keyboard',
        layout: config.layout,
        mode: config.mode,
        player: 0,
        keyBindings: config.keyBindings,
      });
      const throwKey = formatKeyCode(config.keyBindings.throwBtn);
      legendHtml = `
        <span class="controls-chip"><span class="kbd">${b.move}</span> Move</span>
        <span class="controls-chip"><span class="kbd">${b.light}</span><span class="kbd">${b.heavy}</span><span class="kbd">${b.kick}</span> L/H/K</span>
        <span class="controls-chip"><span class="kbd">${b.special1}</span><span class="kbd">${b.special2}</span><span class="kbd">${b.super}</span> SP1/SP2/SUP</span>
        <span class="controls-chip"><span class="kbd">${throwKey}</span> Throw</span>
        <span class="controls-chip"><span class="kbd">${b.ex}</span> EX</span>
        <span class="controls-chip"><span class="kbd">2×→/←</span> Dash</span>
        <span class="controls-chip"><span class="kbd">→</span> Parry</span>
      `;
    } else if (config.layout === 'classic') {
      legendHtml = `
        <span class="controls-chip"><span class="kbd">ARROWS</span> Move</span>
        <span class="controls-chip"><span class="kbd">Z</span><span class="kbd">X</span><span class="kbd">C</span> L/H/K</span>
        <span class="controls-chip"><span class="kbd">A</span><span class="kbd">S</span><span class="kbd">D</span> SP1/SP2/SUP</span>
        <span class="controls-chip"><span class="kbd">Y</span>/<span class="kbd">V</span> Throw</span>
        <span class="controls-chip"><span class="kbd">H</span>/<span class="kbd">G</span> EX</span>
        <span class="controls-chip"><span class="kbd">2×→/←</span> Dash</span>
        <span class="controls-chip"><span class="kbd">→</span> Parry</span>
      `;
    } else {
      legendHtml = `
        <span class="controls-chip"><span class="kbd">WASD</span>/<span class="kbd">ARROWS</span> Move</span>
        <span class="controls-chip"><span class="kbd">J</span><span class="kbd">K</span><span class="kbd">L</span> L/H/K</span>
        <span class="controls-chip"><span class="kbd">U</span><span class="kbd">I</span><span class="kbd">O</span> SP1/SP2/SUP</span>
        <span class="controls-chip"><span class="kbd">Y</span>/<span class="kbd">V</span> Throw</span>
        <span class="controls-chip"><span class="kbd">H</span>/<span class="kbd">G</span> EX</span>
        <span class="controls-chip"><span class="kbd">2×→/←</span> Dash</span>
        <span class="controls-chip"><span class="kbd">→</span> Parry</span>
      `;
    }

    const padBadgeHtml =
      config.gamepadConnectedCount > 0
        ? `<span class="pad-badge" title="Bluetooth Gamepad Connected">${
            config.gamepadConnectedCount > 1 ? `PAD×${config.gamepadConnectedCount}` : 'PAD'
          }</span>`
        : '';

    const layoutBtnHtml =
      config.mode !== 'local2p'
        ? `<button type="button" class="util-btn active" id="bar-layout-toggle" title="Switch 1P Keyboard Layout">
             ${config.keyBindings ? 'CUSTOM' : config.layout === 'standard' ? 'WASD+JKL' : 'ARROWS+ZXC'}
           </button>`
        : '';

    this.controlsBar.innerHTML = `
      <div class="controls-legend-items">${legendHtml}</div>
      <div class="controls-bar-actions">
        ${padBadgeHtml}
        ${layoutBtnHtml}
        <button type="button" class="util-btn" id="bar-hide-legend">HIDE</button>
      </div>
    `;

    this.controlsBar
      .querySelector('#bar-layout-toggle')
      ?.addEventListener('click', () => this.cb.onToggleLayout());
    this.controlsBar
      .querySelector('#bar-hide-legend')
      ?.addEventListener('click', () => this.cb.onToggleControlsBar());
  }
}
