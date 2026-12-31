// Pre-match VS face-off shown over the upcoming stage.

import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { getFighterDef } from '../engine/fighters';
import { getFighterPalette, type PaletteId } from '../engine/palettes';
import { getMasteryRankForClears } from '../engine/progress';
import { getStageDef } from '../engine/stages';
import type { FighterId, StageId } from '../engine/types';

export const VS_SPLASH_MS = 1600;
/** Taps this soon after opening belong to the button that started the match. */
const TAP_GUARD_MS = 180;

export interface VsSplashSide {
  fighterId: FighterId;
  palette: PaletteId;
  /** Small tag above the name: P1, P2, CPU, BOSS, YOU, OPPONENT... */
  tag: string;
  portraitSrc: string;
  /** Optional Arcade clear count for mastery badge / crown display (3/5/10 clears). */
  clears?: number;
}

export interface VsSplashOptions {
  mount: HTMLElement;
  p1: VsSplashSide;
  p2: VsSplashSide;
  stageId: StageId;
  /** Optional line above the stage name, e.g. "STAGE 3/9" or "SURVIVAL · WIN 4". */
  matchLabel?: string;
  durationMs?: number;
  /** Fired exactly once, when the splash times out or is skipped. Never after dispose(). */
  onDone: () => void;
}

export interface VsSideText {
  name: string;
  title: string;
  paletteLabel: string;
  accentColor: string;
  secondaryColor: string;
  masteryBadge: string;
  masteryTier: PaletteId;
}

/** Display text, mastery badge, and accent for one side, in the look it is wearing. */
export function getVsSideText(fighterId: FighterId, palette: PaletteId, clears = 0): VsSideText {
  const def = getFighterDef(fighterId);
  const meta = getFighterPalette(fighterId, palette);
  const rank = getMasteryRankForClears(clears);

  let paletteLabel = 'DEFAULT COLORS';
  if (palette === 'ex') {
    paletteLabel = `EX · ${meta.name}`;
  } else if (palette === 'overdrive') {
    paletteLabel = `T3 OVERDRIVE · ${meta.name}`;
  } else if (palette === 'apex') {
    paletteLabel = `T5 APEX · ${meta.name}`;
  } else if (palette === 'gold') {
    paletteLabel = `♛ 24K GOLD · ${meta.name}`;
  }

  let masteryBadge = '';
  if (rank.paletteId === 'gold') {
    masteryBadge = '♛ ★10 LEGEND';
  } else if (rank.paletteId === 'apex') {
    masteryBadge = '★5 APEX';
  } else if (rank.paletteId === 'overdrive') {
    masteryBadge = '★3 OVERDRIVE';
  }

  return {
    name: def.name,
    title: def.title,
    paletteLabel,
    accentColor: palette === 'default' ? def.accentColor : meta.accentColor,
    secondaryColor: palette === 'default' ? def.secondaryColor : meta.secondaryColor,
    masteryBadge,
    masteryTier: rank.paletteId,
  };
}

function renderSide(side: VsSplashSide, slot: 'p1' | 'p2'): string {
  const text = getVsSideText(side.fighterId, side.palette, side.clears ?? 0);
  const masteryHtml = text.masteryBadge
    ? `<span class="vs-mastery tier-${text.masteryTier}">${text.masteryBadge}</span>`
    : '';
  return `
    <div
      class="vs-side ${slot} tier-${side.palette}"
      data-palette="${side.palette}"
      style="--vs-accent: ${text.accentColor}; --vs-secondary: ${text.secondaryColor};"
    >
      <div class="vs-portrait"><img src="${side.portraitSrc}" alt="${text.name}" draggable="false" /></div>
      <div class="vs-side-text">
        <div class="vs-tag-row">
          <span class="vs-tag">${side.tag}</span>
          ${masteryHtml}
        </div>
        <span class="vs-name">${text.name}</span>
        <span class="vs-title">${text.title}</span>
        <span class="vs-palette ${side.palette}">${text.paletteLabel}</span>
      </div>
    </div>`;
}

export class VsSplash {
  private readonly root: HTMLElement;
  private readonly skipBtn: HTMLButtonElement | null;
  private readonly onDone: () => void;
  private readonly openedAt = performance.now();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private remainingMs: number;
  private startedAt: number;
  private paused = false;
  private closed = false;

  constructor(opts: VsSplashOptions) {
    this.onDone = opts.onDone;
    const stage = getStageDef(opts.stageId);
    const durationMs = opts.durationMs ?? VS_SPLASH_MS;
    this.remainingMs = durationMs;
    this.startedAt = performance.now();

    this.root = document.createElement('div');
    this.root.className = 'vs-splash';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute(
      'aria-label',
      `${getFighterDef(opts.p1.fighterId).name} versus ${getFighterDef(opts.p2.fighterId).name}`,
    );
    this.root.style.setProperty('--vs-duration', `${durationMs}ms`);
    this.root.innerHTML = `
      <div class="vs-bg" style="background-image: url('${import.meta.env.BASE_URL}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}')"></div>
      ${renderSide(opts.p1, 'p1')}
      ${renderSide(opts.p2, 'p2')}
      <div class="vs-seam" aria-hidden="true"></div>
      <div class="vs-mark" aria-hidden="true">VS</div>
      <div class="vs-footer">
        ${opts.matchLabel ? `<span class="vs-match">${opts.matchLabel}</span>` : ''}
        <span class="vs-stage">${stage.name}</span>
        <span class="vs-stage-sub">${stage.subtitle}</span>
        <button type="button" class="vs-skip">SKIP</button>
      </div>`;
    this.skipBtn = this.root.querySelector<HTMLButtonElement>('.vs-skip');
    this.root.addEventListener('click', () => {
      if (this.paused) {
        this.skip();
        return;
      }
      if (performance.now() - this.openedAt >= TAP_GUARD_MS) this.skip();
    });
    opts.mount.appendChild(this.root);
    this.timer = setTimeout(() => this.skip(), this.remainingMs);
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Stops the auto-advance timer so a fight never starts while the app is hidden. */
  pause(): void {
    if (this.closed || this.paused) return;
    this.paused = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.remainingMs = Math.max(0, this.remainingMs - (performance.now() - this.startedAt));
    this.root.classList.add('is-paused');
    if (this.skipBtn) this.skipBtn.textContent = 'RESUME';
  }

  /** Resumes the remaining countdown after a pause. */
  resume(): void {
    if (this.closed || !this.paused) return;
    this.paused = false;
    this.root.classList.remove('is-paused');
    if (this.skipBtn) this.skipBtn.textContent = 'SKIP';
    this.startedAt = performance.now();
    if (this.remainingMs <= 0) {
      this.skip();
      return;
    }
    this.timer = setTimeout(() => this.skip(), this.remainingMs);
  }

  /** Ends the splash now and starts the match. */
  skip(): void {
    if (this.closed) return;
    this.dispose();
    this.onDone();
  }

  /** Removes the splash without starting the match. */
  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.paused = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.root.remove();
  }
}
