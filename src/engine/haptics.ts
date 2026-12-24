/**
 * Optional iOS native haptic bridge. The GitHub Pages / browser build stays silent:
 * pulses only fire when the WKWebView host injects `webkit.messageHandlers.neonHaptics`.
 */

export type HapticKind = 'select' | 'light' | 'medium' | 'heavy' | 'success' | 'warning';

interface NativeHapticHandler {
  postMessage: (kind: HapticKind) => void;
}

function nativeHandler(): NativeHapticHandler | null {
  if (typeof window === 'undefined') return null;
  const webkit = (
    window as unknown as {
      webkit?: { messageHandlers?: { neonHaptics?: NativeHapticHandler } };
    }
  ).webkit;
  return webkit?.messageHandlers?.neonHaptics ?? null;
}

export function pulseHaptic(kind: HapticKind): void {
  try {
    nativeHandler()?.postMessage(kind);
  } catch {
    // Native bridge is optional; browser play is unchanged.
  }
}

export function pulseCombatHaptics(args: {
  prevCombo0: number;
  prevCombo1: number;
  combo0: number;
  combo1: number;
  prevPhase: string;
  phase: string;
}): void {
  if (!nativeHandler()) return;

  if (args.prevPhase !== 'koSlowMo' && args.phase === 'koSlowMo') {
    pulseHaptic('heavy');
    return;
  }
  if (args.prevPhase !== 'matchEnd' && args.phase === 'matchEnd') {
    pulseHaptic('success');
    return;
  }

  if (args.combo0 > args.prevCombo0) {
    if (args.combo0 >= 6) pulseHaptic('heavy');
    else if (args.combo0 >= 3) pulseHaptic('medium');
    else pulseHaptic('light');
    return;
  }

  if (args.combo1 > args.prevCombo1) {
    pulseHaptic('warning');
  }
}
