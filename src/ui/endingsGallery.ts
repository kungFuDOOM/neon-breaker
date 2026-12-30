// Endings Replay: every fighter's ending, unlocked by clearing Arcade with them.

import { getFighterDef } from '../engine/fighters';
import type { FighterId } from '../engine/types';
import type { GamepadMenuAction } from '../engine/input';
import { findNextFocusableInDirection, type MenuKeyAction } from './menuNav';

export interface EndingsGalleryEntry {
  fighterId: FighterId;
  title: string;
  unlocked: boolean;
  portraitSrc: string;
}

export interface EndingsGalleryOptions {
  mount: HTMLElement;
  entries: readonly EndingsGalleryEntry[];
  onWatch: (id: FighterId) => void;
  /** UI blip when the focus moves. */
  onMove?: () => void;
  onClose: () => void;
}

/** "3 / 10 UNLOCKED" */
export function formatEndingCount(unlocked: number, total: number): string {
  return `${unlocked} / ${total} UNLOCKED`;
}

function renderCard({ fighterId, title, unlocked, portraitSrc }: EndingsGalleryEntry): string {
  const def = getFighterDef(fighterId);
  const action = unlocked
    ? `<button type="button" class="eg-watch" data-eg-watch="${fighterId}" aria-label="Watch ${def.name} ending: ${title}">WATCH ▸</button>`
    : '<span class="eg-lock">CLEAR ARCADE TO UNLOCK</span>';
  return `
    <article class="eg-card ${unlocked ? 'is-unlocked' : 'is-locked'}" style="--eg-accent: ${def.accentColor}">
      <div class="eg-art"><img src="${portraitSrc}" alt="" draggable="false" /></div>
      <div class="eg-copy">
        <span class="eg-name">${def.name}</span>
        <b class="eg-title">${title}</b>
        ${action}
      </div>
    </article>`;
}

export class EndingsGallery {
  private readonly opts: EndingsGalleryOptions;
  private readonly root: HTMLElement;
  private readonly buttons: HTMLButtonElement[];
  private focused: HTMLButtonElement;
  private closed = false;

  constructor(opts: EndingsGalleryOptions) {
    this.opts = opts;
    const unlocked = opts.entries.filter((e) => e.unlocked).length;
    this.root = document.createElement('div');
    this.root.className = 'endings-gallery';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Endings Replay');
    this.root.innerHTML = `
      <header class="eg-header">
        <h2>ENDINGS</h2>
        <span class="eg-count">${formatEndingCount(unlocked, opts.entries.length)}</span>
        <button type="button" class="eg-back" data-eg-back>BACK</button>
      </header>
      <div class="eg-grid">${opts.entries.map(renderCard).join('')}</div>`;

    const back = this.root.querySelector<HTMLButtonElement>('[data-eg-back]')!;
    back.addEventListener('click', () => this.opts.onClose());
    const watch = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-eg-watch]'));
    for (const btn of watch) {
      btn.addEventListener('click', () => {
        this.focus(btn);
        this.opts.onWatch(btn.dataset.egWatch as FighterId);
      });
    }
    this.buttons = [back, ...watch];
    this.focused = watch[0] ?? back;
    opts.mount.appendChild(this.root);
    this.refocus();
  }

  /** Keyboard and gamepad menu input. */
  handleAction(action: MenuKeyAction | GamepadMenuAction): void {
    if (this.closed) return;
    if (action === 'back') {
      this.opts.onClose();
    } else if (action === 'confirm' || action === 'start') {
      this.focused.click();
    } else if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      const next = findNextFocusableInDirection(this.buttons, this.focused, action);
      if (!next || next === this.focused) return;
      this.focus(next as HTMLButtonElement);
      this.opts.onMove?.();
    }
  }

  /** Puts the focus back where it was, after a replay. */
  refocus(): void {
    this.focus(this.focused);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.root.remove();
  }

  private focus(btn: HTMLButtonElement): void {
    this.focused = btn;
    for (const b of this.buttons) b.classList.toggle('gp-focused', b === btn);
    btn.focus({ preventScroll: true });
    btn.closest('.eg-card')?.scrollIntoView({ block: 'nearest' });
  }
}
