import { AiDifficulty } from '../engine/ai';
import { getFighterDef, ROSTER_ORDER } from '../engine/fighters';
import { GameMode, SinglePlayerLayout } from '../engine/input';
import { FighterId, GameState, MAX_SUPER_METER } from '../engine/types';

export type ScreenMode = 'title' | 'playing' | 'paused';

export interface HudCallbacks {
  onSelectMode: (mode: GameMode) => void;
  onSelectDifficulty: (diff: AiDifficulty) => void;
  onSelectFighter: (player: 0 | 1, id: FighterId) => void;
  onStartFight: () => void;
  onResume: () => void;
  onRematch: () => void;
  onBackToSelect: () => void;
  onTogglePause: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onToggleLayout: () => void;
  onToggleTouchUi: () => void;
  onToggleControlsBar: () => void;
}

export interface UiConfigSnapshot {
  screen: ScreenMode;
  mode: GameMode;
  difficulty: AiDifficulty;
  p1Fighter: FighterId;
  p2Fighter: FighterId;
  layout: SinglePlayerLayout;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  touchUiEnabled: boolean;
  controlsCollapsed: boolean;
  showMatchEndModal: boolean;
  matchEndTitle: string;
  matchEndSubtitle: string;
}

const FIGHTER_STYLE_DESC: Record<FighterId, string> = {
  kael: 'Ember Wave / Rising Dragon',
  yumi: 'Phase Slash / Flash Step',
};

const DIFFICULTY_LABELS: Array<{ id: AiDifficulty; label: string }> = [
  { id: 'easy', label: 'NORMAL' },
  { id: 'normal', label: 'ARCADE' },
  { id: 'hard', label: 'MASTER' },
];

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

  private healthFillEls: [HTMLElement, HTMLElement] = [null!, null!];
  private healthDrainEls: [HTMLElement, HTMLElement] = [null!, null!];
  private pipContainers: [HTMLElement, HTMLElement] = [null!, null!];
  private meterFillEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterTrackEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterLabelEls: [HTMLElement, HTMLElement] = [null!, null!];
  private meterPctEls: [HTMLElement, HTMLElement] = [null!, null!];

  private timerEl!: HTMLElement;
  private roundBadgeEl!: HTMLElement;
  private utilSfxBtn!: HTMLButtonElement;
  private utilBgmBtn!: HTMLButtonElement;
  private utilTouchBtn!: HTMLButtonElement;
  private utilLegendBtn!: HTMLButtonElement;
  private utilPauseBtn!: HTMLButtonElement;

  // Smooth red delayed-damage drain state
  private drainRatio: [number, number] = [1, 1];
  private lastHealthRatio: [number, number] = [1, 1];
  private drainHoldFrames: [number, number] = [0, 0];

  private lastMountedFighters: [FighterId | null, FighterId | null] = [null, null];
  private lastOverlaySignature = '';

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
              <div class="hud-health-shine"></div>
            </div>
          </div>
        </div>

        <div class="hud-center">
          <div class="hud-timer-box">
            <div id="hud-timer" class="hud-timer-value">99</div>
          </div>
          <div id="hud-round-badge" class="hud-round-badge">ROUND 1</div>
          <div class="hud-utility-bar">
            <button type="button" id="util-sfx" class="util-btn active" title="Toggle Sound Effects">SFX</button>
            <button type="button" id="util-bgm" class="util-btn active" title="Toggle Fight Music">BGM</button>
            <button type="button" id="util-touch" class="util-btn" title="Toggle Touch Controls">TOUCH</button>
            <button type="button" id="util-legend" class="util-btn" title="Show/Hide Controls Bar">KEYS</button>
            <button type="button" id="util-pause" class="util-btn" title="Pause Match (Esc)">II</button>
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
              <div class="hud-health-shine"></div>
            </div>
          </div>
        </div>
      </div>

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
    this.roundBadgeEl = this.hudLayer.querySelector('#hud-round-badge')!;

    this.utilSfxBtn = this.hudLayer.querySelector('#util-sfx')!;
    this.utilBgmBtn = this.hudLayer.querySelector('#util-bgm')!;
    this.utilTouchBtn = this.hudLayer.querySelector('#util-touch')!;
    this.utilLegendBtn = this.hudLayer.querySelector('#util-legend')!;
    this.utilPauseBtn = this.hudLayer.querySelector('#util-pause')!;

    this.utilSfxBtn.addEventListener('click', () => this.cb.onToggleSfx());
    this.utilBgmBtn.addEventListener('click', () => this.cb.onToggleBgm());
    this.utilTouchBtn.addEventListener('click', () => this.cb.onToggleTouchUi());
    this.utilLegendBtn.addEventListener('click', () => this.cb.onToggleControlsBar());
    this.utilPauseBtn.addEventListener('click', () => this.cb.onTogglePause());
  }

  public resetDrainBars(): void {
    this.drainRatio = [1, 1];
    this.lastHealthRatio = [1, 1];
    this.drainHoldFrames = [0, 0];
  }

  public updateFightHud(state: GameState, config: UiConfigSnapshot): void {
    const showHud = config.screen !== 'title';
    this.hudLayer.classList.toggle('hidden', !showHud);
    if (!showHud) return;

    // Update fighter metadata if fighters changed
    const f0Id = state.fighters[0].fighterId;
    const f1Id = state.fighters[1].fighterId;
    if (this.lastMountedFighters[0] !== f0Id || this.lastMountedFighters[1] !== f1Id) {
      this.lastMountedFighters = [f0Id, f1Id];
      const d0 = getFighterDef(f0Id);
      const d1 = getFighterDef(f1Id);

      this.p1PortraitEl.src = `${import.meta.env.BASE_URL}sprites/${f0Id}/portrait.png`;
      this.p2PortraitEl.src = `${import.meta.env.BASE_URL}sprites/${f1Id}/portrait.png`;
      this.p1NameEl.textContent = d0.name;
      this.p2NameEl.textContent = d1.name;
      this.p1TitleEl.textContent = d0.title;
      this.p2TitleEl.textContent = d1.title;

      this.p1FighterRoot.style.setProperty('--fighter-accent', d0.accentColor);
      this.p1FighterRoot.style.setProperty('--fighter-glow', `${d0.accentColor}88`);
      this.p2FighterRoot.style.setProperty('--fighter-accent', d1.accentColor);
      this.p2FighterRoot.style.setProperty('--fighter-glow', `${d1.accentColor}88`);
    }

    this.p1TagEl.textContent = 'P1';
    this.p2TagEl.textContent = config.mode === '2p' ? 'P2' : 'CPU';

    // Update timer & round badge
    const secs = Math.max(0, Math.min(99, state.roundTimerSeconds));
    this.timerEl.textContent = secs.toString().padStart(2, '0');
    this.timerEl.classList.toggle('low', secs <= 10 && state.phase === 'fighting');

    const isFinalRound =
      state.roundWins[0] === state.roundsToWin - 1 &&
      state.roundWins[1] === state.roundsToWin - 1;
    this.roundBadgeEl.textContent = isFinalRound
      ? 'FINAL ROUND'
      : `ROUND ${state.roundNumber}`;

    // Update utility toggle states
    this.utilSfxBtn.classList.toggle('active', config.sfxEnabled);
    this.utilSfxBtn.classList.toggle('muted', !config.sfxEnabled);
    this.utilSfxBtn.textContent = config.sfxEnabled ? 'SFX' : 'SFX OFF';

    this.utilBgmBtn.classList.toggle('active', config.bgmEnabled);
    this.utilBgmBtn.classList.toggle('muted', !config.bgmEnabled);
    this.utilBgmBtn.textContent = config.bgmEnabled ? 'BGM' : 'BGM OFF';

    this.utilTouchBtn.classList.toggle('active', config.touchUiEnabled);
    this.utilLegendBtn.classList.toggle('active', !config.controlsCollapsed);
    this.utilLegendBtn.style.display = config.touchUiEnabled ? 'none' : '';

    // Update health bars, smooth delayed drain, round pips, and super meters
    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i];
      const ratio = Math.max(0, Math.min(1, f.health / f.maxHealth));

      if (ratio > this.lastHealthRatio[i] + 0.05) {
        // Round reset -> snap drain immediately to full
        this.drainRatio[i] = ratio;
        this.drainHoldFrames[i] = 0;
      } else if (ratio < this.lastHealthRatio[i]) {
        // Fresh damage -> hold red drain bar briefly before easing down
        this.drainHoldFrames[i] = 18;
      }
      this.lastHealthRatio[i] = ratio;

      if (this.drainHoldFrames[i] > 0) {
        this.drainHoldFrames[i] -= 1;
      } else if (this.drainRatio[i] > ratio) {
        this.drainRatio[i] = Math.max(ratio, this.drainRatio[i] - 0.011);
      } else {
        this.drainRatio[i] = ratio;
      }

      this.healthFillEls[i].style.width = `${(ratio * 100).toFixed(2)}%`;
      this.healthFillEls[i].classList.toggle('danger', ratio <= 0.25 && ratio > 0);
      this.healthDrainEls[i].style.width = `${(this.drainRatio[i] * 100).toFixed(2)}%`;

      // Round win pips (best of 3 -> 2 pips)
      const wins = state.roundWins[i];
      const container = this.pipContainers[i];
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

      // Segmented Super Meter
      const meterPct = Math.round((f.superMeter / MAX_SUPER_METER) * 100);
      const ready = f.superMeter >= MAX_SUPER_METER;
      this.meterFillEls[i].style.width = `${meterPct}%`;
      this.meterTrackEls[i].classList.toggle('ready', ready);
      this.meterLabelEls[i].classList.toggle('ready', ready);
      this.meterLabelEls[i].textContent = ready ? 'SUPER READY!' : 'SUPER METER';
      this.meterPctEls[i].textContent = `${meterPct}%`;
    }
  }

  public syncOverlaysAndControls(config: UiConfigSnapshot): void {
    this.shellEl.classList.toggle('controls-collapsed', config.controlsCollapsed);
    this.renderControlsBar(config);

    const sig = JSON.stringify({
      screen: config.screen,
      mode: config.mode,
      difficulty: config.difficulty,
      p1Fighter: config.p1Fighter,
      p2Fighter: config.p2Fighter,
      sfxEnabled: config.sfxEnabled,
      bgmEnabled: config.bgmEnabled,
      touchUiEnabled: config.touchUiEnabled,
      showMatchEndModal: config.showMatchEndModal,
      matchEndTitle: config.matchEndTitle,
      matchEndSubtitle: config.matchEndSubtitle,
    });

    if (sig === this.lastOverlaySignature) return;
    this.lastOverlaySignature = sig;

    if (config.screen === 'title') {
      this.overlayLayer.classList.add('active');
      this.renderTitleSelect(config);
    } else if (config.screen === 'paused') {
      this.overlayLayer.classList.add('active');
      this.renderPauseModal();
    } else if (config.showMatchEndModal) {
      this.overlayLayer.classList.add('active');
      this.renderMatchEndModal(config);
    } else {
      this.overlayLayer.classList.remove('active');
      this.overlayLayer.innerHTML = '';
    }
  }

  private renderTitleSelect(config: UiConfigSnapshot): void {
    const p1Def = getFighterDef(config.p1Fighter);
    const p2Def = getFighterDef(config.p2Fighter);

    const renderFighterCards = (player: 0 | 1, selected: FighterId) =>
      ROSTER_ORDER.map((id) => {
        const def = getFighterDef(id);
        const isSel = selected === id;
        return `
          <button
            type="button"
            class="fighter-card ${isSel ? 'selected' : ''}"
            data-select-player="${player}"
            data-select-fighter="${id}"
            style="--card-accent: ${def.accentColor}; --card-glow: ${def.accentColor}77;"
          >
            <img
              class="fighter-card-portrait"
              src="${import.meta.env.BASE_URL}sprites/${id}/portrait.png"
              alt="${def.name}"
              draggable="false"
            />
            <div class="fighter-card-info">
              <span class="fighter-card-name">${def.name}</span>
              <span class="fighter-card-title">${def.title}</span>
              <span class="fighter-card-style">${FIGHTER_STYLE_DESC[id]}</span>
            </div>
          </button>
        `;
      }).join('');

    const diffHtml =
      config.mode === '1p'
        ? `
          <div class="config-group">
            <span class="config-label">CPU</span>
            ${DIFFICULTY_LABELS.map(
              (d) => `
                <button
                  type="button"
                  class="pill-btn diff ${config.difficulty === d.id ? 'active' : ''}"
                  data-diff="${d.id}"
                >
                  <span>${d.label}</span>
                </button>
              `,
            ).join('')}
          </div>
        `
        : `<div class="config-group"><span class="config-label">LOCAL VERSUS // ZERO KEY CONFLICT</span></div>`;

    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="select-panel">
          <div class="title-header">
            <div class="title-brand">
              <h1 class="game-logo">NEON BREAKER</h1>
              <div class="game-subtitle">2D ANIME ARCADE FIGHTER // BEST OF 3</div>
            </div>
            <div class="title-audio-row">
              <button type="button" class="util-btn ${config.sfxEnabled ? 'active' : 'muted'}" data-title-action="sfx">
                ${config.sfxEnabled ? 'SFX ON' : 'SFX OFF'}
              </button>
              <button type="button" class="util-btn ${config.bgmEnabled ? 'active' : 'muted'}" data-title-action="bgm">
                ${config.bgmEnabled ? 'BGM ON' : 'BGM OFF'}
              </button>
              <button type="button" class="util-btn ${config.touchUiEnabled ? 'active' : ''}" data-title-action="touch">
                TOUCH UI
              </button>
            </div>
          </div>

          <div class="config-row">
            <div class="config-group">
              <span class="config-label">MODE</span>
              <button type="button" class="pill-btn ${config.mode === '1p' ? 'active' : ''}" data-mode="1p">
                <span>1P VS CPU</span>
              </button>
              <button type="button" class="pill-btn ${config.mode === '2p' ? 'active' : ''}" data-mode="2p">
                <span>2P LOCAL</span>
              </button>
            </div>
            ${diffHtml}
          </div>

          <div class="roster-grid">
            <div class="side-selector p1">
              <div class="side-header">
                <span class="side-tag">PLAYER 1</span>
                <span class="side-picked-name">${p1Def.name}</span>
              </div>
              <div class="fighter-cards">
                ${renderFighterCards(0, config.p1Fighter)}
              </div>
            </div>

            <div class="vs-emblem">VS</div>

            <div class="side-selector p2">
              <div class="side-header">
                <span class="side-tag">${config.mode === '2p' ? 'PLAYER 2' : 'CPU RIVAL'}</span>
                <span class="side-picked-name">${p2Def.name}</span>
              </div>
              <div class="fighter-cards">
                ${renderFighterCards(1, config.p2Fighter)}
              </div>
            </div>
          </div>

          <div class="select-footer">
            <div class="select-tips">
              <strong>TIP:</strong> Hold <strong>BACK</strong> to guard highs, <strong>DOWN+BACK</strong> to guard sweeps. Cancel normals into <strong>SP1 / SP2 / SUPER</strong>!
            </div>
            <button type="button" id="btn-start-fight" class="fight-cta">
              <span>FIGHT!</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode as GameMode;
        this.cb.onSelectMode(m);
      });
    });

    this.overlayLayer.querySelectorAll<HTMLElement>('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.diff as AiDifficulty;
        this.cb.onSelectDifficulty(d);
      });
    });

    this.overlayLayer
      .querySelectorAll<HTMLElement>('[data-select-fighter]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const player = Number(btn.dataset.selectPlayer) as 0 | 1;
          const fighter = btn.dataset.selectFighter as FighterId;
          this.cb.onSelectFighter(player, fighter);
        });
      });

    this.overlayLayer
      .querySelector('[data-title-action="sfx"]')
      ?.addEventListener('click', () => this.cb.onToggleSfx());
    this.overlayLayer
      .querySelector('[data-title-action="bgm"]')
      ?.addEventListener('click', () => this.cb.onToggleBgm());
    this.overlayLayer
      .querySelector('[data-title-action="touch"]')
      ?.addEventListener('click', () => this.cb.onToggleTouchUi());

    this.overlayLayer
      .querySelector('#btn-start-fight')
      ?.addEventListener('click', () => this.cb.onStartFight());
  }

  private renderPauseModal(): void {
    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop">
        <div class="modal-card">
          <div class="modal-title">PAUSED</div>
          <div class="modal-sub">PRESS ESC TO RESUME</div>
          <div class="modal-actions">
            <button type="button" class="modal-btn primary" data-modal="resume"><span>RESUME FIGHT</span></button>
            <button type="button" class="modal-btn" data-modal="rematch"><span>REMATCH</span></button>
            <button type="button" class="modal-btn" data-modal="select"><span>CHARACTER SELECT</span></button>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer
      .querySelector('[data-modal="resume"]')
      ?.addEventListener('click', () => this.cb.onResume());
    this.overlayLayer
      .querySelector('[data-modal="rematch"]')
      ?.addEventListener('click', () => this.cb.onRematch());
    this.overlayLayer
      .querySelector('[data-modal="select"]')
      ?.addEventListener('click', () => this.cb.onBackToSelect());
  }

  private renderMatchEndModal(config: UiConfigSnapshot): void {
    this.overlayLayer.innerHTML = `
      <div class="overlay-backdrop" style="background: rgba(5, 7, 17, 0.35); backdrop-filter: none;">
        <div class="modal-card match-end">
          <div class="modal-title">${config.matchEndTitle}</div>
          <div class="modal-sub">${config.matchEndSubtitle}</div>
          <div class="modal-actions">
            <button type="button" class="modal-btn primary" data-modal="rematch"><span>REMATCH</span></button>
            <button type="button" class="modal-btn" data-modal="select"><span>CHARACTER SELECT</span></button>
          </div>
        </div>
      </div>
    `;

    this.overlayLayer
      .querySelector('[data-modal="rematch"]')
      ?.addEventListener('click', () => this.cb.onRematch());
    this.overlayLayer
      .querySelector('[data-modal="select"]')
      ?.addEventListener('click', () => this.cb.onBackToSelect());
  }

  private renderControlsBar(config: UiConfigSnapshot): void {
    let legendHtml = '';
    if (config.mode === '2p') {
      legendHtml = `
        <span class="controls-chip"><strong>P1:</strong> <span class="kbd">WASD</span> Move</span>
        <span class="controls-chip"><span class="kbd">F</span><span class="kbd">G</span><span class="kbd">H</span> L/H/K</span>
        <span class="controls-chip"><span class="kbd">R</span><span class="kbd">T</span><span class="kbd">Y</span> Sp1/Sp2/Super</span>
        <span class="controls-chip">| <strong>P2:</strong> <span class="kbd">ARROWS</span> Move</span>
        <span class="controls-chip"><span class="kbd">J</span><span class="kbd">K</span><span class="kbd">L</span> L/H/K</span>
        <span class="controls-chip"><span class="kbd">U</span><span class="kbd">I</span><span class="kbd">O</span> Sp1/Sp2/Super</span>
      `;
    } else if (config.layout === 'classic') {
      legendHtml = `
        <span class="controls-chip"><span class="kbd">ARROWS</span> Move / Jump / Guard</span>
        <span class="controls-chip"><span class="kbd">Z</span> Light <span class="kbd">X</span> Heavy <span class="kbd">C</span> Kick</span>
        <span class="controls-chip"><span class="kbd">A</span> Sp1 <span class="kbd">S</span> Sp2 <span class="kbd">D</span> Super</span>
        <span class="controls-chip"><span class="kbd">↓+C</span> Sweep</span>
      `;
    } else {
      legendHtml = `
        <span class="controls-chip"><span class="kbd">WASD</span> / <span class="kbd">ARROWS</span> Move &amp; Guard</span>
        <span class="controls-chip"><span class="kbd">J</span>/<span class="kbd">Z</span> Light <span class="kbd">K</span>/<span class="kbd">X</span> Heavy <span class="kbd">L</span>/<span class="kbd">C</span> Kick</span>
        <span class="controls-chip"><span class="kbd">U</span> Sp1 <span class="kbd">I</span> Sp2 <span class="kbd">O</span> Super</span>
        <span class="controls-chip"><span class="kbd">↓+L</span> Sweep</span>
      `;
    }

    const layoutBtnHtml =
      config.mode === '1p'
        ? `<button type="button" class="util-btn active" id="bar-layout-toggle" title="Switch 1P Keyboard Layout">
             ${config.layout === 'standard' ? 'LAYOUT: WASD+JKL' : 'LAYOUT: ARROWS+ZXC'}
           </button>`
        : '';

    this.controlsBar.innerHTML = `
      <div class="controls-legend-items">${legendHtml}</div>
      <div class="controls-bar-actions">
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
