// Arcade clear summary, shown over the winner's home stage once the ending cutscene is over.

import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { getFighterDef } from '../engine/fighters';
import { getFighterPalette, type PaletteId } from '../engine/palettes';
import { formatClearTime, getMasteryRankForClears } from '../engine/progress';
import { getHomeStageForFighter, getStageDef } from '../engine/stages';
import type { FighterId } from '../engine/types';

export interface ArcadeEndingOptions {
  mount: HTMLElement;
  fighterId: FighterId;
  palette: PaletteId;
  portraitSrc: string;
  /** Portrait in the newly unlocked mastery tier, for the unlock celebration card. */
  unlockPortraitSrc?: string;
  /** Portrait in the EX look (fallback for legacy callers). */
  exPortraitSrc?: string;
  /** The winner's line over the final boss. */
  winQuote: string;
  clearTimeMs: number;
  bestTimeMs: number;
  isNewBestTime: boolean;
  roundsWon: number;
  roundsLost: number;
  stagesCleared: number;
  clears: number;
  /** Highest mastery tier unlocked on this clear (1, 3, 5, or 10 clears), or null. */
  highestNewlyUnlocked?: PaletteId | null;
  /** Legacy flag for first-clear EX unlock. */
  exNewlyUnlocked?: boolean;
  /** UI blip when the button focus moves. */
  onMove?: () => void;
  onRewatch: () => void;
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

export interface EndingUnlockInfo {
  tierId: PaletteId;
  tierBadge: string;
  name: string;
  headline: string;
  subtitle: string;
  accentColor: string;
  secondaryColor: string;
  swatch: readonly [string, string, string];
}

/** Celebration banner details when hitting 1, 3, 5, or 10 Arcade clears. */
export function getEndingUnlockInfo(
  fighterId: FighterId,
  newlyUnlocked: PaletteId | null | undefined,
): EndingUnlockInfo | null {
  if (!newlyUnlocked || newlyUnlocked === 'default') return null;
  const meta = getFighterPalette(fighterId, newlyUnlocked);

  let tierBadge = '★1 · EX STYLE';
  let headline = `EX PALETTE UNLOCKED: ${meta.name}`;
  let subtitle = 'Equip it from Character Select · 2 more clears for Tier 3 Overdrive!';

  if (newlyUnlocked === 'overdrive') {
    tierBadge = '★3 · OVERDRIVE';
    headline = `TIER 3 OVERDRIVE UNLOCKED: ${meta.name}`;
    subtitle = 'Battle-forged look & combat aura unlocked · 2 more clears for Tier 5 Apex!';
  } else if (newlyUnlocked === 'apex') {
    tierBadge = '★5 · APEX EVOLVED';
    headline = `TIER 5 APEX UNLOCKED: ${meta.name}`;
    subtitle = 'Evolved colorway & luminous aura unlocked · 5 more clears for 24K Gold!';
  } else if (newlyUnlocked === 'gold') {
    tierBadge = '♛ ★10 · 24K GOLD';
    headline = `24K FORGED GOLD UNLOCKED: ${meta.name}`;
    subtitle = 'Ultimate forged gold mastery, glint sweep & crown crest achieved!';
  }

  return {
    tierId: newlyUnlocked,
    tierBadge,
    name: meta.name,
    headline,
    subtitle,
    accentColor: meta.accentColor,
    secondaryColor: meta.secondaryColor,
    swatch: meta.swatch,
  };
}

export class ArcadeEndingScene {
  private readonly root: HTMLElement;
  private readonly opts: ArcadeEndingOptions;
  private closed = false;
  private readonly buttons: HTMLButtonElement[];

  constructor(opts: ArcadeEndingOptions) {
    this.opts = opts;
    const def = getFighterDef(opts.fighterId);
    const activeMeta = getFighterPalette(opts.fighterId, opts.palette);
    const accent = opts.palette === 'default' ? def.accentColor : activeMeta.accentColor;
    const rank = getMasteryRankForClears(opts.clears);
    const rankTag = rank.badgeText
      ? ` · ${rank.paletteId === 'gold' ? '♛ ★10' : rank.badgeText} ${rank.title}`
      : '';
    const stage = getStageDef(getHomeStageForFighter(opts.fighterId));

    const stats = getEndingStats(opts)
      .map(
        (s) => `
        <div class="ae-stat ${s.highlight ? 'highlight' : ''}">
          <span>${s.label}</span><b>${s.value}</b>
        </div>`,
      )
      .join('');
    const unlockedTier = opts.highestNewlyUnlocked ?? (opts.exNewlyUnlocked ? 'ex' : null);
    const unlockInfo = getEndingUnlockInfo(opts.fighterId, unlockedTier);
    const unlockPortrait = opts.unlockPortraitSrc ?? opts.exPortraitSrc ?? opts.portraitSrc;
    const unlock = unlockInfo
      ? `
        <div
          class="ae-unlock tier-${unlockInfo.tierId}"
          style="--unlock-accent: ${unlockInfo.accentColor}; --unlock-secondary: ${unlockInfo.secondaryColor};"
        >
          <div class="ae-unlock-portrait">
            <img src="${unlockPortrait}" alt="${unlockInfo.name}" draggable="false" />
          </div>
          <div class="ae-unlock-copy">
            <div class="ae-unlock-head">
              <span class="ae-unlock-badge">${unlockInfo.tierBadge}</span>
              <span class="ae-unlock-swatch" aria-hidden="true">${unlockInfo.swatch
                .map((c) => `<i style="background: ${c}"></i>`)
                .join('')}</span>
            </div>
            <b>${unlockInfo.headline}</b>
            <span>${unlockInfo.subtitle}</span>
          </div>
        </div>`
      : '';

    this.root = document.createElement('div');
    this.root.className = `arcade-ending tier-${opts.palette}`;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', `${def.name} Arcade clear`);
    this.root.style.setProperty('--ae-accent', accent);
    this.root.innerHTML = `
      <div class="ae-bg" style="background-image: url('${import.meta.env.BASE_URL}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}')"></div>
      <div class="ae-panel">
        <div class="ae-portrait"><img src="${opts.portraitSrc}" alt="${def.name}" draggable="false" /></div>
        <div class="ae-content">
          <div class="ae-kicker">${def.name} · ${def.title}${rankTag}</div>
          <div class="ae-summary">
            <div class="ae-clear">ARCADE CLEAR!</div>
            <p class="ae-quote">“${opts.winQuote}”</p>
            <div class="ae-stats">${stats}</div>
            ${unlock}
            <div class="ae-actions">
              <button type="button" class="modal-btn primary" data-ae="again"><span>PLAY AGAIN</span></button>
              <button type="button" class="modal-btn" data-ae="select"><span>CHARACTER SELECT</span></button>
              <button type="button" class="modal-btn" data-ae="menu"><span>MAIN MENU</span></button>
              <button type="button" class="modal-btn" data-ae="rewatch"><span>REWATCH ENDING</span></button>
            </div>
          </div>
        </div>
      </div>`;

    this.buttons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-ae]'));
    const actions: Record<string, () => void> = {
      again: opts.onPlayAgain,
      select: opts.onCharacterSelect,
      menu: opts.onMainMenu,
      rewatch: opts.onRewatch,
    };
    for (const btn of this.buttons) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.closed) actions[btn.dataset.ae ?? '']?.();
      });
    }
    opts.mount.appendChild(this.root);
    this.focusButton(0);
  }

  /** Activates the focused button. */
  advance(): void {
    if (this.closed) return;
    const focused = this.buttons.find((b) => b === document.activeElement);
    (focused ?? this.buttons[0]).click();
  }

  /** Moves button focus (gamepad / arrow keys). */
  moveFocus(delta: number): void {
    if (this.closed) return;
    const current = this.buttons.findIndex((b) => b === document.activeElement);
    const count = this.buttons.length;
    this.focusButton((Math.max(0, current) + delta + count) % count);
    this.opts.onMove?.();
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.root.remove();
  }

  private focusButton(index: number): void {
    this.buttons.forEach((b, i) => b.classList.toggle('gp-focused', i === index));
    this.buttons[index].focus({ preventScroll: true });
  }
}
