import './style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './engine/ai';
import { ArcadeAudio } from './engine/audio';
import { createGameState, rematch, stepGame } from './engine/combat';
import { ARCADE_FINAL_BOSS_ID, buildArcadeLadder, getFighterDef } from './engine/fighters';
import { GameMode, InputManager } from './engine/input';
import { ArcadeRenderer } from './engine/renderer';
import {
  createEmptyInput,
  EX_METER_COST,
  FighterId,
  FPS,
  GameState,
  MAX_SUPER_METER,
  StageId,
} from './engine/types';
import { ArcadeHud, ScreenMode, UiConfigSnapshot } from './ui/hud';

const STEP_MS = 1000 / FPS;
const MAX_FRAME_DELTA_MS = 50;
const MAX_STEPS_PER_FRAME = 3;
const MATCH_END_MODAL_DELAY_FRAMES = 72; // ~1.2s so victory pose & banner shine first

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required element #${id} not found`);
  }
  return el as T;
}

class NeonBreakerApp {
  private renderer: ArcadeRenderer;
  private audio: ArcadeAudio;
  private input: InputManager;
  private hud: ArcadeHud;

  private screen: ScreenMode = 'title';
  private mode: GameMode = 'arcade';
  private difficulty: AiDifficulty = 'normal';
  private p1Fighter: FighterId = 'kael';
  private p2Fighter: FighterId = 'yumi';
  private stageId: StageId = 'neon_rooftop';
  private controlsCollapsed = false;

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
  private moveListReturnScreen: ScreenMode = 'title';

  private state: GameState;
  private aiState: AiState;
  private matchEndFrames = 0;

  private accumulatorMs = 0;
  private lastTimestamp = 0;

  constructor() {
    const shellEl = requireEl<HTMLElement>('app');
    const canvas = requireEl<HTMLCanvasElement>('game-canvas');
    const hudLayer = requireEl<HTMLElement>('hud-layer');
    const overlayLayer = requireEl<HTMLElement>('overlay-layer');
    const controlsBar = requireEl<HTMLElement>('controls-bar');
    const touchLayerEl = requireEl<HTMLElement>('touch-layer');
    const stickZoneEl = requireEl<HTMLElement>('touch-stick-zone');
    const stickBaseEl = requireEl<HTMLElement>('touch-stick-base');
    const stickKnobEl = requireEl<HTMLElement>('touch-stick-knob');
    const buttonsZoneEl = requireEl<HTMLElement>('touch-buttons-zone');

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
        onTouchVisibilityChange: () => this.syncUi(),
        onGamepadConnectionChange: () => this.syncUi(),
      },
    );
    this.input.setMode(this.mode);

    this.hud = new ArcadeHud(shellEl, hudLayer, overlayLayer, controlsBar, {
      onSelectMode: (m) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.mode = m;
        this.input.setMode(m);
        this.syncUi();
      },
      onSelectDifficulty: (diff) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.difficulty = diff;
        this.syncUi();
      },
      onSelectFighter: (player, id) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        if (player === 0) this.p1Fighter = id;
        else this.p2Fighter = id;
        // Refresh live background attract fighters on Title/Select screen
        this.state = createGameState(this.p1Fighter, this.p2Fighter, {
          skipIntro: true,
          mode: this.mode,
          stageId: this.stageId,
        });
        this.renderer.resetTransientVfx();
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
      onBackToSelect: () => this.returnToTitle(),
      onTogglePause: () => this.handlePauseToggle(),
      onOpenMoveList: (player) => this.openMoveList(player),
      onCloseMoveList: () => this.closeMoveList(),
      onSelectMoveListTab: (player) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.moveListTab = player;
        this.moveListFighter = player === 0 ? this.p1Fighter : this.p2Fighter;
        this.syncUi();
      },
      onSelectMoveListFighter: (fighterId) => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.moveListFighter = fighterId;
        if (fighterId === this.p1Fighter) this.moveListTab = 0;
        else if (fighterId === this.p2Fighter) this.moveListTab = 1;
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
      },
      onToggleControlsBar: () => {
        this.audio.unlock();
        this.audio.playUiSelect();
        this.controlsCollapsed = !this.controlsCollapsed;
        this.syncUi();
      },
    });

    // Global unlock & convenient keyboard shortcuts on Title / Match-End
    window.addEventListener(
      'pointerdown',
      () => {
        this.audio.unlock();
      },
      { passive: true },
    );

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (this.showMoveList) return;
      if (this.screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.startMatch();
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

    this.syncUi();
    requestAnimationFrame(this.loop);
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
      this.screen === 'playing' &&
      !this.showMoveList &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;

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
      difficulty: this.difficulty,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter,
      stageId: this.stageId,
      arcadeStage: this.arcadeStage,
      arcadeTotalStages: totalStages,
      isFinalBossStage,
      isNextStageFinalBoss,
      canAdvanceArcade,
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
    const snap = this.buildUiSnapshot();
    this.input.setGameplayTouchVisible(
      this.screen === 'playing' && !this.showMoveList && !snap.showMatchEndModal,
    );
    this.hud.syncOverlaysAndControls(snap);
    this.hud.updateFightHud(this.state, snap);
  }

  public setStage(stageId: StageId): void {
    this.stageId = stageId;
    this.state.stageId = stageId;
    this.renderer.resetTransientVfx();
  }

  private startMatch(): void {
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
      stageId: this.stageId,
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
      this.audio.playAnnouncerRound();
    }
    this.syncUi();
  }

  private advanceArcadeStage(): void {
    if (!this.canAdvanceArcadeStage()) return;
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.audio.resetClutch();
    this.audio.startBgm();

    this.arcadeStage += 1;
    const nextOpponent = this.arcadeLadder[Math.min(this.arcadeStage - 1, this.arcadeLadder.length - 1)];
    this.p2Fighter = nextOpponent;
    // Dramatic rainy Neo-Tokyo midnight rooftop for Final Boss KUROGANE; alternate stages otherwise
    this.stageId = this.isArcadeFinalBoss()
      ? 'neon_rooftop'
      : this.stageId === 'neon_rooftop'
        ? 'shibuya_skyrail'
        : 'neon_rooftop';

    this.screen = 'playing';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.clearAllInputs();

    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: false,
      mode: 'arcade',
      stageId: this.stageId,
    });
    this.aiState = createAiState(
      this.getEffectiveAiDifficulty(),
      (Date.now() ^ (this.arcadeStage * 0x27d4eb2d)) >>> 0,
    );
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    this.audio.playAnnouncerRound();
    this.syncUi();
  }

  private rematchCurrent(): void {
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
      stageId: this.stageId,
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
      this.audio.playAnnouncerRound();
    }
    this.syncUi();
  }

  private returnToTitle(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.audio.resetClutch();
    this.audio.stopBgm();

    this.screen = 'title';
    this.showMoveList = false;
    this.matchEndFrames = 0;
    this.input.clearAllInputs();
    this.state = createGameState(this.p1Fighter, this.p2Fighter, {
      skipIntro: true,
      mode: this.mode,
      stageId: this.stageId,
    });
    this.renderer.resetTransientVfx();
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
    this.moveListFighter = this.moveListTab === 0 ? this.p1Fighter : this.p2Fighter;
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

  private handlePauseToggle(): void {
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
    if (this.screen === 'title') {
      // Gentle idle animation on live stage behind Title/Character Select
      for (const f of this.state.fighters) {
        f.stateFrame += 1;
      }
      this.renderer.ingestSimulationTick(this.state);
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

    const prevAudio = this.audio.captureSnapshot(this.state);
    stepGame(this.state, [p1Input, p2Input]);
    this.audio.handleStepEvents(prevAudio, this.state);
    this.renderer.ingestSimulationTick(this.state);

    // Update pulsing SUPER and EX touch button glows
    this.input.setSuperReady(this.state.fighters[0].superMeter >= MAX_SUPER_METER);
    this.input.setExReady(this.state.fighters[0].superMeter >= EX_METER_COST);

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

    // Render crisp 960x540 Canvas + update live HUD bars
    this.renderer.render(this.state);
    if (this.screen === 'playing') {
      this.hud.updateFightHud(this.state, this.buildUiSnapshot());
    }

    requestAnimationFrame(this.loop);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  new NeonBreakerApp();
});
