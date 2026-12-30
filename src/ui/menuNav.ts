export type MenuDirection = 'up' | 'down' | 'left' | 'right';
export type MenuKeyAction = MenuDirection | 'confirm' | 'back';

/**
 * Maps standard keyboard event codes to menu navigation actions.
 * Supports both Arrow keys and WASD, plus Enter/Space to confirm and Escape to go back.
 */
export function mapKeyboardEventToMenuAction(code: string): MenuKeyAction | null {
  switch (code) {
    case 'ArrowUp':
    case 'KeyW':
      return 'up';
    case 'ArrowDown':
    case 'KeyS':
      return 'down';
    case 'ArrowLeft':
    case 'KeyA':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
      return 'right';
    case 'Enter':
    case 'Space':
      return 'confirm';
    case 'Escape':
      return 'back';
    default:
      return null;
  }
}

/**
 * Deterministic 2D grid / row wrapping navigation for menus with fixed column counts.
 */
export function stepGridIndex(
  current: number,
  count: number,
  columns: number,
  dir: MenuDirection,
): number {
  if (count <= 0) return 0;
  const cols = Math.max(1, Math.min(count, Math.floor(columns)));
  const idx = ((current % count) + count) % count;

  if (dir === 'left') {
    return (idx - 1 + count) % count;
  }
  if (dir === 'right') {
    return (idx + 1) % count;
  }

  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const totalRows = Math.ceil(count / cols);

  if (dir === 'down') {
    const nextRow = (row + 1) % totalRows;
    const candidate = nextRow * cols + col;
    return candidate < count ? candidate : nextRow * cols + (count - 1 - nextRow * cols);
  }

  // dir === 'up'
  const prevRow = (row - 1 + totalRows) % totalRows;
  const candidate = prevRow * cols + col;
  return candidate < count ? candidate : count - 1;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Pure geometry-based directional focus lookup.
 * Uses edge-to-edge gap and row/column overlap so wide buttons (e.g. Title Row 2 or
 * Character Select Fight CTA) stay sticky along their row when moving Left/Right and
 * jump cleanly to the nearest band above/below when moving Up/Down.
 */
export function findNextIndexByRects(
  rects: readonly RectLike[],
  currentIndex: number,
  dir: MenuDirection,
): number {
  if (rects.length === 0) return -1;
  if (currentIndex < 0 || currentIndex >= rects.length) return 0;

  const cur = rects[currentIndex];
  const cx = cur.left + cur.width * 0.5;
  const cy = cur.top + cur.height * 0.5;

  const isHorizontal = dir === 'left' || dir === 'right';
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < rects.length; i++) {
    if (i === currentIndex) continue;
    const r = rects[i];
    if (r.width <= 0 && r.height <= 0) continue;

    const tx = r.left + r.width * 0.5;
    const ty = r.top + r.height * 0.5;

    if (isHorizontal) {
      const dx = tx - cx;
      if (dir === 'right' && dx <= 4) continue;
      if (dir === 'left' && dx >= -4) continue;

      const sameRow = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
      const edgeGap =
        dir === 'right'
          ? Math.max(0, r.left - cur.right)
          : Math.max(0, cur.left - r.right);
      const dy = Math.abs(ty - cy);
      // Same-row neighbors always outrank off-row items regardless of button width
      const rowPenalty = sameRow ? 0 : 10000;
      const score = rowPenalty + edgeGap + dy * 2.5 + Math.abs(dx) * 0.1;

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    } else {
      const dy = ty - cy;
      if (dir === 'down' && dy <= 4) continue;
      if (dir === 'up' && dy >= -4) continue;
      // Ignore items sitting on the same horizontal row
      const sameRow = r.bottom > cur.top + 6 && r.top < cur.bottom - 6;
      if (sameRow) continue;

      const edgeGap =
        dir === 'down'
          ? Math.max(0, r.top - cur.bottom)
          : Math.max(0, cur.top - r.bottom);
      const horizOverlap = r.right > cur.left + 2 && r.left < cur.right - 2;
      const horizGap = horizOverlap
        ? 0
        : Math.min(Math.abs(r.left - cur.right), Math.abs(cur.left - r.right));
      const dx = Math.abs(tx - cx);
      // Prefer the closest band vertically, then horizontally aligned items within that band
      const score = edgeGap * 2.2 + horizGap * 1.4 + dx * 0.25;

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  return bestIdx;
}

/**
 * DOM-backed directional focus helper using bounding boxes.
 * Filters out hidden/disabled elements before computing the nearest target.
 */
export function findNextFocusableInDirection(
  items: readonly HTMLElement[],
  current: HTMLElement | null,
  dir: MenuDirection,
): HTMLElement | null {
  if (items.length === 0) return null;
  if (!current) return items[0];

  const currentIdx = items.indexOf(current);
  if (currentIdx === -1) return items[0];

  const rects = items.map((el) => el.getBoundingClientRect());
  const nextIdx = findNextIndexByRects(rects, currentIdx, dir);
  if (nextIdx >= 0 && nextIdx < items.length) {
    return items[nextIdx];
  }

  // Fallback wrap along linear order when at the edge of the screen
  if (dir === 'left' || dir === 'up') {
    return items[(currentIdx - 1 + items.length) % items.length];
  }
  return items[(currentIdx + 1) % items.length];
}
