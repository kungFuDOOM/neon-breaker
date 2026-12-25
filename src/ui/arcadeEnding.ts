// Arcade ending: story beats over the winner's home stage, then the clear summary.

import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { getFighterDef } from '../engine/fighters';
import type { ArcadeEnding } from '../engine/fighterStory';
import { EX_PALETTES, type PaletteId } from '../engine/palettes';
import { formatClearTime } from '../engine/progress';
import { getHomeStageForFighter, getStageDef } from '../engine/stages';
import type { FighterId } from '../engine/types';

export interface ArcadeEndingOptions {
  mount: HTMLElement;
  fighterId: FighterId;
  palette: PaletteId;
  portraitSrc: string;
  /** Portrait in the EX look, for the unlock notice. */
  exPortraitSrc: string;
  ending: ArcadeEnding;
  /** The winner's line over the final boss. */
  winQuote: string;
  clearTimeMs: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  roundsWon: number;
  roundsLost: number;
  stagesCleared: number;
  clears: number;
  exNewlyUnlocked: boolean;
  /** UI blip hook, called on each advance. */
  onAdvance?: () => void;
  onPlayAgain: () => void;
  onCharacterSelect: () => void;
  onMainMenu: () => void;
}

export interface EndingStat {
  label: string;
  value: string;
  highlight?: boolean;
}

/** Run stats in display order. */
export function getEndingStats(
  run: Pick<
    ArcadeEndingOptions,
    | 'clearTimeMs'
    | 'bestTimeMs'
    | 'isNewBestTime'
    | 'roundsWon'
    | 'roundsLost'
    | 'stagesCleared'
    | 'clears'
  >,
): EndingStat[] {
  return [
    { label: 'FIGHT TIME', value: formatClearTime(run.clearTimeMs) },
    {
      label: 'BEST TIME',
      value: run.isNewBestTime
        ? `${formatClearTime(run.bestTimeMs)} NEW!`
        : formatClearTime(run.bestTimeMs),
      highlight: run.isNewBestTime,
    },
    { label: 'STAGES', value: String(run.stagesCleared) },
    { label: 'ROUNDS', value: `${run.roundsWon} WON · ${run.roundsLost} LOST` },
    { label: 'TOTAL CLEARS', value: String(run.clears) },
  ];
}

export class ArcadeEndingScene {
  private readonly root: HTMLElement;
  private readonly opts: ArcadeEndingOptions;
  /** Index of the visible beat; equal to the number of beats once the summary is up. */
  private step = 0;
  private closed = false;
  private readonly buttons: HTMLButtonElement[];

  constructor(opts: ArcadeEndingOptions) {
    this.opts = opts;
    const def = getFighterDef(opts.fighterId);
    const ex = EX_PALETTES[opts.fighterId];
    const accent = opts.palette === 'ex' ? ex.accentColor : def.accentColor;
    const stage = getStageDef(getHomeStageForFighter(opts.fighterId));

    const beats = opts.ending.beats
      .map((beat, i) => `<p class="ae-beat" data-beat="${i}">${beat}</p>`)
      .join('');
    const stats = getEndingStats(opts)
      .map(
        (s) => `
        <div class="ae-stat ${s.highlight ? 'highlight' : ''}">
          <span>${s.label}</span><b>${s.value}</b>
        </div>`,
      )
      .join('');
    const unlock = opts.exNewlyUnlocked
      ? `
        <div class="ae-unlock" style="--ex-accent: ${ex.accentColor};">
          <img src="${opts.exPortraitSrc}" alt="" draggable="false" />
          <div>
            <b>EX PALETTE UNLOCKED: ${ex.name}</b>
            <span>Wear it from Character Select.</span>
          </div>
        </div>`
      : '';

    this.root = document.createElement('div');
    this.root.className = 'arcade-ending';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', `${def.name} Arcade ending`);
    this.root.style.setProperty('--ae-accent', accent);
    this.root.innerHTML = `
      <div class="ae-bg" style="background-image: url('${import.meta.env.BASE_URL}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}')"></div>
      <div class="ae-panel">
        <div class="ae-portrait"><img src="${opts.portraitSrc}" alt="${def.name}" draggable="false" /></div>
        <div class="ae-content">
          <div class="ae-kicker">${def.name} · ${def.title}</div>
          <h2 class="ae-title">${opts.ending.title}</h2>
          <div class="ae-story" aria-live="polite">
            ${beats}
            <button type="button" class="ae-next">NEXT ▸</button>
          </div>
          <div class="ae-summary">
            <div class="ae-clear">ARCADE CLEAR!</div>
            <p class="ae-quote">“${opts.winQuote}”</p>
            <div class="ae-stats">${stats}</div>
            ${unlock}
            <div class="ae-actions">
              <button type="button" class="modal-btn primary" data-ae="again"><span>PLAY AGAIN</span></button>
              <button type="button" class="modal-btn" data-ae="select"><span>CHARACTER SELECT</span></button>
              <button type="button" class="modal-btn" data-ae="menu"><span>MAIN MENU</span></button>
            </div>
          </div>
        </div>
      </div>`;

    this.buttons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-ae]'));
    const actions: Record<string, () => void> = {
      again: opts.onPlayAgain,
      select: opts.onCharacterSelect,
      menu: opts.onMainMenu,
    };
    for (const btn of this.buttons) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.closed) actions[btn.dataset.ae ?? '']?.();
      });
    }
    // The whole screen turns the page while the story is showing.
    this.root.addEventListener('click', () => {
      if (!this.onSummary) this.advance();
    });
    this.show();
    opts.mount.appendChild(this.root);
  }

  private get onSummary(): boolean {
    return this.step >= this.opts.ending.beats.length;
  }

  /** Next beat, or activates the focused button on the summary. */
  advance(): void {
    if (this.closed) return;
    if (this.onSummary) {
      const focused = this.buttons.find((b) => b === document.activeElement);
      (focused ?? this.buttons[0]).click();
      return;
    }
    this.step += 1;
    this.opts.onAdvance?.();
    this.show();
  }

  /** Moves button focus on the summary (gamepad / arrow keys). */
  moveFocus(delta: number): void {
    if (this.closed || !this.onSummary) return;
    const current = this.buttons.findIndex((b) => b === document.activeElement);
    const count = this.buttons.length;
    this.focusButton((Math.max(0, current) + delta + count) % count);
    this.opts.onAdvance?.();
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.root.remove();
  }

  private show(): void {
    this.root.classList.toggle('is-summary', this.onSummary);
    this.root.querySelectorAll<HTMLElement>('.ae-beat').forEach((el, i) => {
      el.classList.toggle('is-shown', i <= this.step);
      el.classList.toggle('is-current', i === this.step);
    });
    if (this.onSummary) this.focusButton(0);
  }

  private focusButton(index: number): void {
    this.buttons.forEach((b, i) => b.classList.toggle('gp-focused', i === index));
    this.buttons[index].focus({ preventScroll: true });
  }
}
