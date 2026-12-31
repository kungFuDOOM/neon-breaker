// Offline auto-pause decision logic and browser/iOS lifecycle listener binding.

import type { GameMode, MatchPhase } from './types';

export type AutoPauseScreen = 'title' | 'select' | 'playing' | 'paused';

export type AutoPauseTarget =
  | 'none'
  | 'match'
  | 'cutscene'
  | 'travel'
  | 'splash'
  | 'moveListInFight';

export type AutoPauseReason =
  | 'visibilitychange'
  | 'pagehide'
  | 'blur'
  | 'freeze'
  | 'neonbreaker-suspend-audio';

export interface AutoPauseContext {
  isOnline: boolean;
  screen: AutoPauseScreen;
  mode: GameMode;
  phase: MatchPhase;
  isTutorialComplete: boolean;
  showMoveList: boolean;
  moveListReturnScreen: AutoPauseScreen;
  hasCutscene: boolean;
  cutscenePaused?: boolean;
  hasTravel: boolean;
  travelPaused?: boolean;
  hasSplash: boolean;
  splashPaused?: boolean;
  hasEnding: boolean;
}

export interface LifecycleEventLike {
  target?: unknown;
}

export interface EventTargetLike {
  addEventListener(type: string, listener: (event?: LifecycleEventLike) => void): void;
  removeEventListener(type: string, listener: (event?: LifecycleEventLike) => void): void;
}

export interface DocumentLike extends EventTargetLike {
  hidden?: boolean;
  visibilityState?: string;
}

export interface LifecycleAutoPauseDeps {
  win: EventTargetLike;
  doc: DocumentLike;
  getContext: () => AutoPauseContext;
  onAutoPause: (target: Exclude<AutoPauseTarget, 'none'>, reason: AutoPauseReason) => void;
  onPersistActiveRun?: (reason: AutoPauseReason) => void;
}

export function resolveAutoPauseTarget(ctx: AutoPauseContext): AutoPauseTarget {
  if (ctx.isOnline) return 'none';
  if (ctx.hasCutscene) return ctx.cutscenePaused ? 'none' : 'cutscene';
  if (ctx.hasTravel) return ctx.travelPaused ? 'none' : 'travel';
  if (ctx.hasSplash) return ctx.splashPaused ? 'none' : 'splash';
  if (ctx.hasEnding) return 'none';

  if (
    ctx.showMoveList &&
    ctx.screen === 'paused' &&
    ctx.moveListReturnScreen === 'playing' &&
    ctx.phase !== 'matchEnd'
  ) {
    return 'moveListInFight';
  }

  if (ctx.screen === 'playing' && !ctx.isTutorialComplete && ctx.phase !== 'matchEnd') {
    return 'match';
  }

  return 'none';
}

export function installLifecycleAutoPause(deps: LifecycleAutoPauseDeps): () => void {
  const handleHide = (reason: AutoPauseReason): void => {
    const ctx = deps.getContext();
    if (ctx.isOnline) return;
    deps.onPersistActiveRun?.(reason);
    const target = resolveAutoPauseTarget(ctx);
    if (target !== 'none') {
      deps.onAutoPause(target, reason);
    }
  };

  const onVisibilityChange = (): void => {
    if (deps.doc.hidden === true || deps.doc.visibilityState === 'hidden') {
      handleHide('visibilitychange');
    }
  };

  const onPageHide = (): void => {
    handleHide('pagehide');
  };

  const onBlur = (event?: LifecycleEventLike): void => {
    // Only real window blur should pause, never blur events originating from child elements.
    if (event && event.target !== undefined && event.target !== null && event.target !== deps.win) {
      return;
    }
    handleHide('blur');
  };

  const onFreeze = (): void => {
    handleHide('freeze');
  };

  const onSuspendAudio = (): void => {
    handleHide('neonbreaker-suspend-audio');
  };

  deps.doc.addEventListener('visibilitychange', onVisibilityChange);
  deps.win.addEventListener('pagehide', onPageHide);
  deps.win.addEventListener('blur', onBlur);
  deps.win.addEventListener('freeze', onFreeze);
  deps.win.addEventListener('neonbreaker-suspend-audio', onSuspendAudio);

  return () => {
    deps.doc.removeEventListener('visibilitychange', onVisibilityChange);
    deps.win.removeEventListener('pagehide', onPageHide);
    deps.win.removeEventListener('blur', onBlur);
    deps.win.removeEventListener('freeze', onFreeze);
    deps.win.removeEventListener('neonbreaker-suspend-audio', onSuspendAudio);
  };
}
