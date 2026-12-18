import './style.css';
import { AiDifficulty, AiState, computeAiInput, createAiState } from './engine/ai';
import { ArcadeAudio } from './engine/audio';
import { createGameState, rematch, stepGame } from './engine/combat';
import { getFighterDef } from './engine/fighters';
import { GameMode, InputManager } from './engine/input';
import { ArcadeRenderer } from './engine/renderer';
import {
  createEmptyInput,
  FighterId,
  FPS,
  GameState,
  MAX_SUPER_METER,
} from './engine/types';
import { ArcadeHud, ScreenMode, UiConfigSnapshot } from './ui/hud';

const STEP_MS = 1000 / FPS;
const MAX_FRAME_DELTA_MS = 100;
const MAX_STEPS_PER_FRAME = 4;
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
  private mode: GameMode = '1p';
  private difficulty: AiDifficulty = 'normal';
  private p1Fighter: FighterId = 'kael';
  private p2Fighter: FighterId = 'yumi';
  private controlsCollapsed = false;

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

    this.state = createGameState(this.p1Fighter, this.p2Fighter, { skipIntro: true });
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
      },
    );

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
        this.state = createGameState(this.p1Fighter, this.p2Fighter, { skipIntro: true });
        this.renderer.resetTransientVfx();
        this.syncUi();
      },
      onStartFight: () => this.startMatch(),
      onResume: () => this.resumeMatch(),
      onRematch: () => this.rematchCurrent(),
      onBackToSelect: () => this.returnToTitle(),
      onTogglePause: () => this.handlePauseToggle(),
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
        this.rematchCurrent();
      }
    });

    this.syncUi();
    requestAnimationFrame(this.loop);
  }

  private buildUiSnapshot(): UiConfigSnapshot {
    const showMatchEnd =
      this.screen === 'playing' &&
      this.state.phase === 'matchEnd' &&
      this.matchEndFrames >= MATCH_END_MODAL_DELAY_FRAMES;

    let matchEndTitle = 'MATCH COMPLETE';
    let matchEndSubtitle = 'READY FOR ANOTHER ROUND?';
    if (this.state.matchWinner === 0 || this.state.matchWinner === 1) {
      const w = this.state.fighters[this.state.matchWinner];
      const def = getFighterDef(w.fighterId);
      const who =
        this.state.matchWinner === 0
          ? 'PLAYER 1'
          : this.mode === '2p'
            ? 'PLAYER 2'
            : 'CPU';
      matchEndTitle = `${def.name} WINS!`;
      matchEndSubtitle = `${who} TAKES THE MATCH (${this.state.roundWins[0]} - ${this.state.roundWins[1]})`;
    }

    return {
      screen: this.screen,
      mode: this.mode,
      difficulty: this.difficulty,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter,
      layout: this.input.getLayout(),
      sfxEnabled: this.audio.isSfxEnabled(),
      bgmEnabled: this.audio.isBgmEnabled(),
      touchUiEnabled: this.input.isTouchUiEnabled(),
      controlsCollapsed: this.controlsCollapsed,
      showMatchEndModal: showMatchEnd,
      matchEndTitle,
      matchEndSubtitle,
    };
  }

  private syncUi(): void {
    if (!this.input || !this.hud) return;
    const snap = this.buildUiSnapshot();
    this.input.setGameplayTouchVisible(
      this.screen === 'playing' && !snap.showMatchEndModal,
    );
    this.hud.syncOverlaysAndControls(snap);
    this.hud.updateFightHud(this.state, snap);
  }

  private startMatch(): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.audio.startBgm();

    this.screen = 'playing';
    this.matchEndFrames = 0;
    this.input.setMode(this.mode);
    this.input.clearAllInputs();

    this.state = createGameState(this.p1Fighter, this.p2Fighter, { skipIntro: false });
    this.aiState = createAiState(this.difficulty, (Date.now() ^ 0x9e3779b9) >>> 0);
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    this.audio.playAnnouncerRound();
    this.syncUi();
  }

  private rematchCurrent(): void {
    this.audio.unlock();
    this.audio.playUiConfirm();
    this.audio.startBgm();

    this.screen = 'playing';
    this.matchEndFrames = 0;
    this.input.clearAllInputs();

    rematch(this.state, this.p1Fighter, this.p2Fighter, { skipIntro: false });
    this.aiState = createAiState(this.difficulty, (Date.now() ^ 0x51a7c0de) >>> 0);
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    this.audio.playAnnouncerRound();
    this.syncUi();
  }

  private returnToTitle(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.audio.stopBgm();

    this.screen = 'title';
    this.matchEndFrames = 0;
    this.input.clearAllInputs();
    this.state = createGameState(this.p1Fighter, this.p2Fighter, { skipIntro: true });
    this.renderer.resetTransientVfx();
    this.hud.resetDrainBars();
    this.syncUi();
  }

  private handlePauseToggle(): void {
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
    this.screen = 'playing';
    this.input.clearAllInputs();
    this.syncUi();
  }

  private stepSimulation(): void {
    if (this.screen === 'title') {
      // Gentle idle animation on live rooftop stage behind Title/Character Select
      for (const f of this.state.fighters) {
        f.stateFrame += 1;
      }
      this.renderer.ingestSimulationTick(this.state);
      return;
    }

    if (this.screen === 'paused') {
      return;
    }

    const p1Input = this.input.samplePlayer1();
    const p2Input =
      this.mode === '2p'
        ? this.input.samplePlayer2()
        : this.state.phase === 'fighting'
          ? computeAiInput(this.state, 1, this.aiState)
          : createEmptyInput();

    const prevAudio = this.audio.captureSnapshot(this.state);
    stepGame(this.state, [p1Input, p2Input]);
    this.audio.handleStepEvents(prevAudio, this.state);
    this.renderer.ingestSimulationTick(this.state);

    // Update pulsing SUPER touch button glow
    this.input.setSuperReady(this.state.fighters[0].superMeter >= MAX_SUPER_METER);

    if (this.state.phase === 'matchEnd') {
      this.matchEndFrames += 1;
      if (this.matchEndFrames === MATCH_END_MODAL_DELAY_FRAMES) {
        this.syncUi();
      }
    }
  }

  private loop = (timestamp: number): void => {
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
