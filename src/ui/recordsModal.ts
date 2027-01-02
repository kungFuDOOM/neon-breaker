// Full-screen Records & Medals modal with keyboard, gamepad, and touch navigation.

import type { AchievementStatus } from '../engine/achievements';
import { getFighterDef } from '../engine/fighters';
import type { GamepadMenuAction } from '../engine/input';
import type { PaletteId } from '../engine/palettes';
import type { FighterSummaryRow, RecordsSummary } from '../engine/records';
import type { FighterId } from '../engine/types';
import { findNextFocusableInDirection, type MenuKeyAction } from './menuNav';

export type RecordsModalTab = 'records' | 'medals';

export interface RecordsModalOptions {
  mount: HTMLElement;
  summary: RecordsSummary;
  achievements: readonly AchievementStatus[];
  portraitSrc: (id: FighterId, palette: PaletteId) => string;
  initialTab?: RecordsModalTab;
  onMove?: () => void;
  onClose: () => void;
}

const KEYBOARD_SCROLL_STEP_PX = 136;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderFighterRow(
  row: FighterSummaryRow,
  portraitSrc: (id: FighterId, palette: PaletteId) => string,
  isMostUsed: boolean,
): string {
  const badgeHtml = row.masteryBadge
    ? `<span class="rm-mastery-badge">${escapeHtml(row.masteryBadge)}</span>`
    : '';
  const mostUsedTag = isMostUsed ? '<span class="rm-most-used-tag">MAIN</span>' : '';
  return `
    <article class="rm-fighter-row ${row.matches > 0 || row.arcadeClears > 0 ? 'has-activity' : ''}" style="--rm-accent: ${row.accentColor}">
      <div class="rm-fighter-id">
        <img class="rm-fighter-portrait" src="${portraitSrc(row.fighterId, 'default')}" alt="" draggable="false" />
        <div class="rm-fighter-meta">
          <div class="rm-fighter-name-line">
            <span class="rm-fighter-name">${escapeHtml(row.name)}</span>
            ${badgeHtml}
            ${mostUsedTag}
          </div>
          <div class="rm-fighter-title">${escapeHtml(row.title)}</div>
        </div>
      </div>
      <div class="rm-fighter-stats">
        <div class="rm-stat-cell">
          <span class="rm-stat-label">W-L</span>
          <span class="rm-stat-val">${row.wins}-${row.losses}</span>
        </div>
        <div class="rm-stat-cell">
          <span class="rm-stat-label">WIN %</span>
          <span class="rm-stat-val">${row.winRateText}</span>
        </div>
        <div class="rm-stat-cell">
          <span class="rm-stat-label">ARCADE</span>
          <span class="rm-stat-val">${row.arcadeClears}</span>
        </div>
        <div class="rm-stat-cell">
          <span class="rm-stat-label">BEST TIME</span>
          <span class="rm-stat-val rm-time-val">${row.bestArcadeTimeText}</span>
        </div>
        <div class="rm-stat-cell">
          <span class="rm-stat-label">SURVIVAL</span>
          <span class="rm-stat-val">${row.survivalBest}</span>
        </div>
      </div>
    </article>
  `;
}

function renderMedalCard(status: AchievementStatus): string {
  const pct = status.target > 0 ? Math.min(100, Math.round((status.current / status.target) * 100)) : 0;
  const progressText = status.unlocked ? 'UNLOCKED' : `${status.current} / ${status.target}`;
  return `
    <article class="rm-medal-card ${status.unlocked ? 'is-unlocked' : 'is-locked'} cat-${status.def.category.toLowerCase()}">
      <div class="rm-medal-icon" aria-hidden="true">${escapeHtml(status.def.icon)}</div>
      <div class="rm-medal-copy">
        <div class="rm-medal-head">
          <span class="rm-medal-cat">${escapeHtml(status.def.category)}</span>
          <span class="rm-medal-state">${progressText}</span>
        </div>
        <div class="rm-medal-title">${escapeHtml(status.def.title)}</div>
        <div class="rm-medal-desc">${escapeHtml(status.def.description)}</div>
        <div class="rm-medal-bar" aria-hidden="true">
          <div class="rm-medal-fill" style="width: ${pct}%"></div>
        </div>
      </div>
    </article>
  `;
}

export class RecordsModal {
  private readonly opts: RecordsModalOptions;
  private readonly root: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly headerButtons: HTMLButtonElement[];
  private readonly recordsTabBtn: HTMLButtonElement;
  private readonly medalsTabBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private activeTab: RecordsModalTab;
  private focused: HTMLButtonElement;
  private closed = false;

  constructor(opts: RecordsModalOptions) {
    this.opts = opts;
    this.activeTab = opts.initialTab ?? 'records';

    const unlockedCount = opts.achievements.filter((a) => a.unlocked).length;
    const totalCount = opts.achievements.length;

    this.root = document.createElement('div');
    this.root.className = 'records-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Records and Medals');
    this.root.innerHTML = `
      <header class="rm-header">
        <div class="rm-title-group">
          <h2>RECORDS &amp; MEDALS</h2>
          <span class="rm-header-hint">UP/DOWN SCROLL · LB/RB TABS</span>
        </div>
        <div class="rm-tabs" role="tablist" aria-label="Records sections">
          <button type="button" class="rm-tab-btn" role="tab" data-rm-tab="records">RECORDS</button>
          <button type="button" class="rm-tab-btn" role="tab" data-rm-tab="medals">MEDALS ${unlockedCount}/${totalCount}</button>
        </div>
        <button type="button" class="rm-back" data-rm-back>BACK</button>
      </header>
      <div class="rm-body" tabindex="-1"></div>
    `;

    this.bodyEl = this.root.querySelector<HTMLElement>('.rm-body')!;
    this.recordsTabBtn = this.root.querySelector<HTMLButtonElement>('[data-rm-tab="records"]')!;
    this.medalsTabBtn = this.root.querySelector<HTMLButtonElement>('[data-rm-tab="medals"]')!;
    this.backBtn = this.root.querySelector<HTMLButtonElement>('[data-rm-back]')!;
    this.headerButtons = [this.recordsTabBtn, this.medalsTabBtn, this.backBtn];

    this.recordsTabBtn.addEventListener('click', () => this.selectTab('records'));
    this.medalsTabBtn.addEventListener('click', () => this.selectTab('medals'));
    this.backBtn.addEventListener('click', () => this.opts.onClose());

    this.focused = this.activeTab === 'records' ? this.recordsTabBtn : this.medalsTabBtn;
    this.renderBody();
    opts.mount.appendChild(this.root);
    this.focus(this.focused);
  }

  handleAction(action: MenuKeyAction | GamepadMenuAction): void {
    if (this.closed) return;
    if (action === 'back') {
      this.opts.onClose();
      return;
    }
    if (action === 'lb') {
      this.selectTab('records');
      this.focus(this.recordsTabBtn);
      return;
    }
    if (action === 'rb') {
      this.selectTab('medals');
      this.focus(this.medalsTabBtn);
      return;
    }
    if (action === 'confirm' || action === 'start') {
      this.focused.click();
      return;
    }
    if (action === 'left' || action === 'right') {
      const next = findNextFocusableInDirection(this.headerButtons, this.focused, action);
      if (next && next !== this.focused) {
        this.focus(next as HTMLButtonElement);
        this.opts.onMove?.();
      }
      return;
    }
    if (action === 'up' || action === 'down') {
      const delta = action === 'down' ? KEYBOARD_SCROLL_STEP_PX : -KEYBOARD_SCROLL_STEP_PX;
      this.bodyEl.scrollTop = Math.max(0, this.bodyEl.scrollTop + delta);
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.root.remove();
  }

  private selectTab(tab: RecordsModalTab): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.opts.onMove?.();
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  private focus(btn: HTMLButtonElement): void {
    this.focused = btn;
    for (const b of this.headerButtons) {
      b.classList.toggle('gp-focused', b === btn);
    }
    btn.focus({ preventScroll: true });
  }

  private renderBody(): void {
    this.recordsTabBtn.classList.toggle('is-active', this.activeTab === 'records');
    this.recordsTabBtn.setAttribute('aria-selected', String(this.activeTab === 'records'));
    this.medalsTabBtn.classList.toggle('is-active', this.activeTab === 'medals');
    this.medalsTabBtn.setAttribute('aria-selected', String(this.activeTab === 'medals'));

    if (this.activeTab === 'records') {
      this.bodyEl.innerHTML = this.renderRecordsTab();
    } else {
      this.bodyEl.innerHTML = this.renderMedalsTab();
    }
  }

  private renderRecordsTab(): string {
    const { overview, fighters } = this.opts.summary;
    const mostUsedDef = overview.mostUsedFighter ? getFighterDef(overview.mostUsedFighter) : null;
    const mostUsedHtml = mostUsedDef
      ? `
        <div class="rm-ov-fighter">
          <img class="rm-ov-portrait" src="${this.opts.portraitSrc(mostUsedDef.id, 'default')}" alt="" draggable="false" />
          <div class="rm-ov-fighter-copy">
            <div class="rm-ov-value" style="color: ${mostUsedDef.accentColor}">${escapeHtml(mostUsedDef.name)}</div>
            <div class="rm-ov-sub">${overview.mostUsedMatches} ${overview.mostUsedMatches === 1 ? 'MATCH' : 'MATCHES'}</div>
          </div>
        </div>
      `
      : `
        <div class="rm-ov-value">--</div>
        <div class="rm-ov-sub">PLAY AN OFFLINE MATCH</div>
      `;

    const rowsHtml = fighters
      .map((row) =>
        renderFighterRow(row, this.opts.portraitSrc, row.fighterId === overview.mostUsedFighter),
      )
      .join('');

    return `
      <section class="rm-overview-grid" aria-label="Career Overview">
        <div class="rm-ov-card">
          <div class="rm-ov-label">OVERALL W-L</div>
          <div class="rm-ov-value">${overview.totalWins}W - ${overview.totalLosses}L</div>
          <div class="rm-ov-sub">WIN RATE ${overview.winRateText}</div>
        </div>
        <div class="rm-ov-card">
          <div class="rm-ov-label">MOST USED FIGHTER</div>
          ${mostUsedHtml}
        </div>
        <div class="rm-ov-card">
          <div class="rm-ov-label">SURVIVAL BEST</div>
          <div class="rm-ov-value">${overview.survivalBest} ${overview.survivalBest === 1 ? 'WIN' : 'WINS'}</div>
          <div class="rm-ov-sub">ARCADE CLEARS: ${overview.arcadeTotalClears} (${overview.fightersClearedCount}/10)</div>
        </div>
        <div class="rm-ov-card">
          <div class="rm-ov-label">DAILY STREAK</div>
          <div class="rm-ov-value">${overview.dailyStreak} ${overview.dailyStreak === 1 ? 'DAY' : 'DAYS'}</div>
          <div class="rm-ov-sub">BEST ${overview.dailyBestStreak} · TOTAL ${overview.dailyTotal}</div>
        </div>
      </section>

      <div class="rm-combat-strip" aria-label="Lifetime Combat Stats">
        <span class="rm-combat-chip"><strong>PARRIES</strong> ${overview.totalParries}</span>
        <span class="rm-combat-chip"><strong>PERFECT ROUNDS</strong> ${overview.perfectRounds}</span>
        <span class="rm-combat-chip"><strong>SUPER KOs</strong> ${overview.superFinishes}</span>
        <span class="rm-combat-chip"><strong>MAX COMBO</strong> ${overview.maxCombo} HITS</span>
      </div>

      <section class="rm-fighters-section" aria-label="Per-Fighter Breakdown">
        <div class="rm-section-head">
          <span>PER-FIGHTER RECORDS</span>
          <span class="rm-section-sub">OFFLINE SINGLE-PLAYER STATS</span>
        </div>
        <div class="rm-fighter-list">${rowsHtml}</div>
      </section>
    `;
  }

  private renderMedalsTab(): string {
    const unlocked = this.opts.achievements.filter((a) => a.unlocked).length;
    const total = this.opts.achievements.length;
    const pct = total > 0 ? Math.round((unlocked / total) * 100) : 0;

    return `
      <div class="rm-medals-banner">
        <div class="rm-medals-banner-copy">
          <span class="rm-medals-banner-title">MEDALS UNLOCKED</span>
          <span class="rm-medals-banner-count">${unlocked} / ${total} (${pct}%)</span>
        </div>
        <div class="rm-medals-progress-track" aria-hidden="true">
          <div class="rm-medals-progress-fill" style="width: ${pct}%"></div>
        </div>
      </div>
      <div class="rm-medals-grid">
        ${this.opts.achievements.map(renderMedalCard).join('')}
      </div>
    `;
  }
}
