/**
 * Locks out iOS Safari double-tap zoom and pinch zoom while keeping normal
 * single taps (menu buttons use click) and simultaneous multi-touch gameplay
 * (floating stick + attack buttons) working.
 */
export function installZoomLock(): void {
  if (typeof document === 'undefined') return;

  // Safari proprietary pinch-gesture events.
  const preventGesture = (e: Event) => {
    e.preventDefault();
  };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, preventGesture, { passive: false });
  }

  // Desktop / trackpad double click zoom fallback.
  document.addEventListener(
    'dblclick',
    (e) => {
      e.preventDefault();
    },
    { passive: false },
  );

  // Pinch via multi-touch move (Safari honors preventDefault on touchmove for zoom).
  document.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (e.touches.length > 1) {
        const target = e.target as HTMLElement | null;
        // Multi-touch gameplay happens on the touch controls; those already use
        // touch-action: none, so only block pinch scaling elsewhere when the
        // browser reports a scale change.
        const scale = (e as TouchEvent & { scale?: number }).scale;
        if (typeof scale === 'number' && scale !== 1) {
          e.preventDefault();
        } else if (!target || !target.closest('#touch-layer')) {
          // Two fingers outside the controls are never gameplay input.
          e.preventDefault();
        }
      }
    },
    { passive: false },
  );

  // Double-tap zoom: cancel the default only on the second quick tap, and only
  // when it is a single-finger tap (never while another finger is held, so
  // stick + button multi-touch is untouched). The first tap's click still fires.
  let lastTapEnd = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  document.addEventListener(
    'touchend',
    (e: TouchEvent) => {
      if (e.touches.length > 0 || e.changedTouches.length !== 1) {
        lastTapEnd = 0;
        return;
      }
      const t = e.changedTouches[0];
      const now = Date.now();
      const dt = now - lastTapEnd;
      const dist = Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY);
      if (dt > 0 && dt <= 320 && dist < 40 && e.cancelable) {
        e.preventDefault();
        lastTapEnd = 0;
        return;
      }
      lastTapEnd = now;
      lastTapX = t.clientX;
      lastTapY = t.clientY;
    },
    { passive: false },
  );
}
