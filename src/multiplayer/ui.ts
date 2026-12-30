// Tiny DOM helpers shared by the online screens.
import type { GamepadMenuAction } from '../engine/input';

export function esc(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Copy text; falls back to a hidden textarea when the async clipboard API is unavailable (e.g. WKWebView). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function shareText(text: string): Promise<boolean> {
  const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
  if (!nav.share) return false;
  try {
    await nav.share({ text });
    return true;
  } catch {
    return false;
  }
}

export const canShare = (): boolean => typeof (navigator as { share?: unknown }).share === 'function';

export function getFocusableButtons(container: HTMLElement): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(
    (btn) => !btn.hidden && !btn.closest('[hidden]'),
  );
}

export function computeGridMoveIndex(
  items: readonly unknown[],
  currentIndex: number,
  dir: 'up' | 'down' | 'left' | 'right',
  columns = 1,
): number {
  const len = items.length;
  if (len === 0) return -1;
  if (currentIndex < 0 || currentIndex >= len) return 0;
  if (dir === 'left') return (currentIndex - 1 + len) % len;
  if (dir === 'right') return (currentIndex + 1) % len;
  const step = Math.max(1, Math.floor(columns));
  const delta = dir === 'up' ? -step : step;
  return (((currentIndex + delta) % len) + len) % len;
}

function getButtonKey(el: HTMLButtonElement): string | null {
  return el.id || el.dataset.act || el.dataset.f || el.dataset.s || null;
}

function detectGridColumns(el: HTMLButtonElement): number {
  const grid = el.closest<HTMLElement>('.nbo-grid');
  if (!grid) return 1;
  const tiles = Array.from(grid.querySelectorAll<HTMLElement>('button:not(:disabled)'));
  if (tiles.length > 1) {
    const firstTop = tiles[0].offsetTop;
    let firstRowCount = 0;
    for (const tile of tiles) {
      if (Math.abs(tile.offsetTop - firstTop) <= 4) firstRowCount += 1;
      else break;
    }
    if (firstRowCount > 0) return firstRowCount;
  }
  try {
    const cols = window.getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
    if (cols > 0) return cols;
  } catch {
    /* ignore */
  }
  return 5;
}

export interface OnlineGamepadNavOptions {
  onSelectSound?: () => void;
  onBack?: () => boolean;
  onStart?: () => boolean;
}

export class OnlineGamepadNav {
  private focusIndex = 0;
  private focusKey: string | null = null;
  private active = false;

  reset(defaultKey: string | null = null): void {
    this.focusIndex = 0;
    this.focusKey = defaultKey;
  }

  syncFocus(container: HTMLElement): void {
    container.querySelectorAll('.gp-focused').forEach((el) => el.classList.remove('gp-focused'));
    if (!this.active) return;
    const items = getFocusableButtons(container);
    if (items.length === 0) return;
    const idx = this.resolveIndex(items);
    this.focusIndex = idx;
    this.focusKey = getButtonKey(items[idx]);
    items[idx].classList.add('gp-focused');
    items[idx].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  handleAction(
    container: HTMLElement,
    action: GamepadMenuAction,
    opts: OnlineGamepadNavOptions = {},
  ): boolean {
    this.active = true;
    if (action === 'back') {
      if (opts.onBack?.()) return true;
      const backBtn = container.querySelector<HTMLButtonElement>('[data-gp-back]:not(:disabled)');
      if (backBtn && !backBtn.hidden && !backBtn.closest('[hidden]')) {
        backBtn.click();
      }
      return true;
    }
    if (action === 'start' && opts.onStart?.()) {
      return true;
    }

    const items = getFocusableButtons(container);
    if (items.length === 0) return true;

    const currentIdx = this.resolveIndex(items);
    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      const hasFocusAlready = items.some((b) => b.classList.contains('gp-focused'));
      const nextIdx = hasFocusAlready
        ? computeGridMoveIndex(items, currentIdx, action, detectGridColumns(items[currentIdx]))
        : currentIdx;
      this.focusIndex = nextIdx;
      this.focusKey = getButtonKey(items[nextIdx]);
      this.applyFocus(container, items[nextIdx]);
      opts.onSelectSound?.();
      return true;
    }

    if (action === 'confirm' || action === 'start') {
      const target = items[currentIdx];
      this.focusIndex = currentIdx;
      this.focusKey = getButtonKey(target);
      this.applyFocus(container, target);
      target.click();
      return true;
    }

    return true;
  }

  private resolveIndex(items: HTMLButtonElement[]): number {
    if (this.focusKey) {
      const byKey = items.findIndex((el) => getButtonKey(el) === this.focusKey);
      if (byKey >= 0) return byKey;
    }
    return ((this.focusIndex % items.length) + items.length) % items.length;
  }

  private applyFocus(container: HTMLElement, target: HTMLButtonElement): void {
    container.querySelectorAll('.gp-focused').forEach((el) => el.classList.remove('gp-focused'));
    target.classList.add('gp-focused');
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
}
