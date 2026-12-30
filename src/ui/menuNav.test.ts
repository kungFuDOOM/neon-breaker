import { describe, expect, it } from 'vitest';
import {
  findNextIndexByRects,
  mapKeyboardEventToMenuAction,
  stepGridIndex,
  type RectLike,
} from './menuNav';

describe('menuNav', () => {
  it('maps Arrow keys, WASD, Enter/Space, and Escape to menu actions', () => {
    expect(mapKeyboardEventToMenuAction('ArrowUp')).toBe('up');
    expect(mapKeyboardEventToMenuAction('KeyW')).toBe('up');
    expect(mapKeyboardEventToMenuAction('ArrowDown')).toBe('down');
    expect(mapKeyboardEventToMenuAction('KeyS')).toBe('down');
    expect(mapKeyboardEventToMenuAction('ArrowLeft')).toBe('left');
    expect(mapKeyboardEventToMenuAction('KeyA')).toBe('left');
    expect(mapKeyboardEventToMenuAction('ArrowRight')).toBe('right');
    expect(mapKeyboardEventToMenuAction('KeyD')).toBe('right');
    expect(mapKeyboardEventToMenuAction('Enter')).toBe('confirm');
    expect(mapKeyboardEventToMenuAction('Space')).toBe('confirm');
    expect(mapKeyboardEventToMenuAction('Escape')).toBe('back');
    expect(mapKeyboardEventToMenuAction('KeyJ')).toBeNull();
  });

  it('steps cleanly across 2D grids with wraparound', () => {
    // 10-fighter roster in 5 columns (2 rows)
    expect(stepGridIndex(0, 10, 5, 'right')).toBe(1);
    expect(stepGridIndex(0, 10, 5, 'left')).toBe(9);
    expect(stepGridIndex(2, 10, 5, 'down')).toBe(7);
    expect(stepGridIndex(7, 10, 5, 'down')).toBe(2);
    expect(stepGridIndex(1, 10, 5, 'up')).toBe(6);

    // 7 items in 5 columns (5 on row 1, 2 on row 2)
    expect(stepGridIndex(4, 7, 5, 'down')).toBe(6);
    expect(stepGridIndex(5, 7, 5, 'up')).toBe(0);
  });

  it('navigates between stacked bands (topbar, mode row, bottom row) using bounding rects', () => {
    const rects: RectLike[] = [
      // Topbar settings (y=10)
      { left: 600, top: 10, right: 660, bottom: 36, width: 60, height: 26 }, // 0: MOVES
      { left: 670, top: 10, right: 730, bottom: 36, width: 60, height: 26 }, // 1: SFX
      // Mode row 1 (y=300)
      { left: 40, top: 300, right: 200, bottom: 350, width: 160, height: 50 }, // 2: ARCADE
      { left: 210, top: 300, right: 370, bottom: 350, width: 160, height: 50 }, // 3: SURVIVAL
      { left: 550, top: 300, right: 710, bottom: 350, width: 160, height: 50 }, // 4: TRAINING
      // Mode row 2 (y=360)
      { left: 40, top: 360, right: 370, bottom: 410, width: 330, height: 50 }, // 5: TUTORIAL
      { left: 380, top: 360, right: 710, bottom: 410, width: 330, height: 50 }, // 6: ONLINE
    ];

    // Right from ARCADE -> SURVIVAL
    expect(findNextIndexByRects(rects, 2, 'right')).toBe(3);
    // Down from ARCADE -> TUTORIAL
    expect(findNextIndexByRects(rects, 2, 'down')).toBe(5);
    // Right from TUTORIAL -> ONLINE
    expect(findNextIndexByRects(rects, 5, 'right')).toBe(6);
    // Up from TRAINING -> MOVES or SFX in topbar
    expect([0, 1]).toContain(findNextIndexByRects(rects, 4, 'up'));
    // Down from MOVES -> TRAINING
    expect(findNextIndexByRects(rects, 0, 'down')).toBe(4);
  });

  it('reaches ENDINGS from the title rows around it', () => {
    const box = (left: number, top: number, width: number): RectLike => ({
      left, top, width, height: 50, right: left + width, bottom: top + 50,
    });
    const rects = [
      ...[0, 1, 2, 3, 4].map((i) => box(40 + i * 170, 300, 160)), // ARCADE to TRAINING
      box(40, 360, 330), // 5: TUTORIAL
      box(380, 360, 330), // 6: ONLINE
      box(720, 360, 160), // 7: ENDINGS
    ];
    expect(findNextIndexByRects(rects, 4, 'down')).toBe(7);
    expect(findNextIndexByRects(rects, 6, 'right')).toBe(7);
    expect(findNextIndexByRects(rects, 7, 'left')).toBe(6);
    expect(findNextIndexByRects(rects, 7, 'up')).toBe(4);
  });
});
