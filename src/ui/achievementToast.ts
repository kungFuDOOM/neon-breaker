// Non-intrusive queued unlock toast host for Achievements / Medals.

import type { AchievementDefinition } from '../engine/achievements';

export interface AchievementToastOptions {
  mount: HTMLElement;
  /** Duration each toast stays visible in milliseconds. Defaults to 3200. */
  visibleMs?: number;
  /** Optional audio cue when a medal toast appears. */
  onShow?: (item: AchievementDefinition) => void;
}

const DEFAULT_VISIBLE_MS = 3200;
const EXIT_ANIMATION_MS = 260;
const GAP_BETWEEN_TOASTS_MS = 140;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export class AchievementToastHost {
  private readonly root: HTMLElement;
  private readonly visibleMs: number;
  private readonly onShow?: (item: AchievementDefinition) => void;
  private readonly queue: AchievementDefinition[] = [];
  private activeEl: HTMLElement | null = null;
  private hideTimer: number | null = null;
  private nextTimer: number | null = null;
  private disposed = false;

  constructor(opts: AchievementToastOptions) {
    this.visibleMs = opts.visibleMs ?? DEFAULT_VISIBLE_MS;
    this.onShow = opts.onShow;
    this.root = document.createElement('div');
    this.root.className = 'ach-toast-host';
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-atomic', 'true');
    opts.mount.appendChild(this.root);
  }

  enqueue(items: readonly AchievementDefinition[]): void {
    if (this.disposed || items.length === 0) return;
    for (const item of items) {
      this.queue.push(item);
    }
    if (!this.activeEl && this.nextTimer === null) {
      this.pump();
    }
  }

  clear(): void {
    this.queue.length = 0;
    this.clearTimers();
    if (this.activeEl) {
      this.activeEl.remove();
      this.activeEl = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.root.remove();
  }

  private pump(): void {
    if (this.disposed || this.activeEl) return;
    const item = this.queue.shift();
    if (!item) return;

    const toast = document.createElement('div');
    toast.className = `ach-toast cat-${item.category.toLowerCase()}`;
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
      <span class="ach-toast-icon" aria-hidden="true">${escapeHtml(item.icon)}</span>
      <div class="ach-toast-copy">
        <div class="ach-toast-kicker">MEDAL UNLOCKED · ${escapeHtml(item.category)}</div>
        <div class="ach-toast-title">${escapeHtml(item.title)}</div>
        <div class="ach-toast-desc">${escapeHtml(item.description)}</div>
      </div>
    `;
    this.root.appendChild(toast);
    this.activeEl = toast;

    // Trigger enter animation on the next paint frame.
    if (prefersReducedMotion()) {
      toast.classList.add('is-visible');
    } else {
      requestAnimationFrame(() => {
        if (!this.disposed && this.activeEl === toast) {
          toast.classList.add('is-visible');
        }
      });
    }

    this.onShow?.(item);

    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = null;
      this.dismissActive();
    }, this.visibleMs);
  }

  private dismissActive(): void {
    const toast = this.activeEl;
    if (!toast) return;
    const exitMs = prefersReducedMotion() ? 0 : EXIT_ANIMATION_MS;
    toast.classList.remove('is-visible');
    toast.classList.add('is-leaving');

    this.nextTimer = window.setTimeout(() => {
      this.nextTimer = null;
      if (this.activeEl === toast) {
        toast.remove();
        this.activeEl = null;
      }
      if (this.queue.length > 0) {
        this.nextTimer = window.setTimeout(() => {
          this.nextTimer = null;
          this.pump();
        }, GAP_BETWEEN_TOASTS_MS);
      }
    }, exitMs);
  }

  private clearTimers(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.nextTimer !== null) {
      window.clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
  }
}
