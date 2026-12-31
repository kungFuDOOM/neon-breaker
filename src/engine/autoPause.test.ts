import { describe, expect, it, vi } from 'vitest';
import { ArcadeAudio } from './audio';
import {
  installLifecycleAutoPause,
  resolveAutoPauseTarget,
  type AutoPauseContext,
  type AutoPauseReason,
  type AutoPauseTarget,
  type DocumentLike,
  type EventTargetLike,
  type LifecycleEventLike,
} from './autoPause';
import { buildArcadeLadder } from './fighters';
import { ProgressStore } from './progress';
import {
  buildArcadeStageSequence,
  RunSaveCoordinator,
  RunSaveStore,
  type RunSaveStorage,
} from './runSave';
import type { GameMode, MatchPhase } from './types';

type Listener = (event?: LifecycleEventLike) => void;

class MockEventTarget implements EventTargetLike {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event?: LifecycleEventLike): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(event);
    }
  }
}

class MockDocument extends MockEventTarget implements DocumentLike {
  hidden = false;
  visibilityState = 'visible';
}

function makeBaseContext(overrides: Partial<AutoPauseContext> = {}): AutoPauseContext {
  return {
    isOnline: false,
    screen: 'playing',
    mode: 'arcade',
    phase: 'fighting',
    isTutorialComplete: false,
    showMoveList: false,
    moveListReturnScreen: 'select',
    hasCutscene: false,
    cutscenePaused: false,
    hasTravel: false,
    travelPaused: false,
    hasSplash: false,
    splashPaused: false,
    hasEnding: false,
    ...overrides,
  };
}

function createMemoryStorage(): RunSaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('resolveAutoPauseTarget', () => {
  it('pauses active matches across all 6 offline GameModes and all active match phases', () => {
    const modes: GameMode[] = ['arcade', 'survival', 'vsCpu', 'local2p', 'training', 'tutorial'];
    const phases: MatchPhase[] = ['roundIntro', 'fighting', 'koSlowMo', 'roundEnd'];

    for (const mode of modes) {
      for (const phase of phases) {
        expect(resolveAutoPauseTarget(makeBaseContext({ mode, phase })), `${mode}/${phase}`).toBe(
          'match',
        );
      }
      expect(
        resolveAutoPauseTarget(makeBaseContext({ mode, phase: 'matchEnd' })),
        `${mode}/matchEnd`,
      ).toBe('none');
    }
  });

  it('never auto-pauses online matches or menus/ending/completed tutorial', () => {
    expect(resolveAutoPauseTarget(makeBaseContext({ isOnline: true }))).toBe('none');
    expect(resolveAutoPauseTarget(makeBaseContext({ isOnline: true, hasSplash: true }))).toBe('none');
    expect(resolveAutoPauseTarget(makeBaseContext({ screen: 'title' }))).toBe('none');
    expect(resolveAutoPauseTarget(makeBaseContext({ screen: 'select' }))).toBe('none');
    expect(resolveAutoPauseTarget(makeBaseContext({ screen: 'paused' }))).toBe('none');
    expect(resolveAutoPauseTarget(makeBaseContext({ hasEnding: true }))).toBe('none');
    expect(
      resolveAutoPauseTarget(makeBaseContext({ mode: 'tutorial', isTutorialComplete: true })),
    ).toBe('none');
  });

  it('handles cutscene, travel, splash, and moveListInFight targets idempotently', () => {
    expect(resolveAutoPauseTarget(makeBaseContext({ hasCutscene: true, cutscenePaused: false }))).toBe(
      'cutscene',
    );
    expect(resolveAutoPauseTarget(makeBaseContext({ hasCutscene: true, cutscenePaused: true }))).toBe(
      'none',
    );

    expect(resolveAutoPauseTarget(makeBaseContext({ hasTravel: true, travelPaused: false }))).toBe(
      'travel',
    );
    expect(resolveAutoPauseTarget(makeBaseContext({ hasTravel: true, travelPaused: true }))).toBe(
      'none',
    );

    expect(resolveAutoPauseTarget(makeBaseContext({ hasSplash: true, splashPaused: false }))).toBe(
      'splash',
    );
    expect(resolveAutoPauseTarget(makeBaseContext({ hasSplash: true, splashPaused: true }))).toBe(
      'none',
    );

    expect(
      resolveAutoPauseTarget(
        makeBaseContext({
          screen: 'paused',
          showMoveList: true,
          moveListReturnScreen: 'playing',
          phase: 'fighting',
        }),
      ),
    ).toBe('moveListInFight');
    expect(
      resolveAutoPauseTarget(
        makeBaseContext({
          screen: 'paused',
          showMoveList: true,
          moveListReturnScreen: 'paused',
          phase: 'fighting',
        }),
      ),
    ).toBe('none');
  });
});

describe('installLifecycleAutoPause integration', () => {
  it('pauses once on burst hide events, never auto-resumes on foreground events, and ignores child element blur', () => {
    const win = new MockEventTarget();
    const doc = new MockDocument();
    const ctx = makeBaseContext({ screen: 'playing', mode: 'arcade', phase: 'fighting' });
    const pauses: Array<{ target: AutoPauseTarget; reason: AutoPauseReason }> = [];

    const cleanup = installLifecycleAutoPause({
      win,
      doc,
      getContext: () => ctx,
      onAutoPause: (target, reason) => {
        pauses.push({ target, reason });
        if (target === 'match') ctx.screen = 'paused';
      },
    });

    // Blur event from a child element must NOT pause the match
    const fakeChildElement = { tagName: 'BUTTON' };
    win.dispatch('blur', { target: fakeChildElement });
    expect(ctx.screen).toBe('playing');
    expect(pauses).toHaveLength(0);

    // Real window blur pauses once; subsequent burst hide events are idempotent no-ops
    win.dispatch('blur', { target: win });
    doc.hidden = true;
    doc.visibilityState = 'hidden';
    doc.dispatch('visibilitychange');
    win.dispatch('pagehide');
    win.dispatch('freeze');
    win.dispatch('neonbreaker-suspend-audio');

    expect(ctx.screen).toBe('paused');
    expect(pauses).toEqual([{ target: 'match', reason: 'blur' }]);

    // Returning to foreground MUST NOT auto-resume the match
    doc.hidden = false;
    doc.visibilityState = 'visible';
    doc.dispatch('visibilitychange');
    win.dispatch('pageshow');
    win.dispatch('focus', { target: win });
    win.dispatch('neonbreaker-resume-audio');

    expect(ctx.screen).toBe('paused');
    expect(pauses).toHaveLength(1);

    cleanup();
  });

  it('leaves online matches completely unaffected on hide events', () => {
    const win = new MockEventTarget();
    const doc = new MockDocument();
    const onAutoPause = vi.fn();
    const onPersistActiveRun = vi.fn();

    const cleanup = installLifecycleAutoPause({
      win,
      doc,
      getContext: () => makeBaseContext({ isOnline: true, screen: 'playing', phase: 'fighting' }),
      onAutoPause,
      onPersistActiveRun,
    });

    doc.hidden = true;
    doc.visibilityState = 'hidden';
    doc.dispatch('visibilitychange');
    win.dispatch('pagehide');
    win.dispatch('blur', { target: win });
    win.dispatch('freeze');
    win.dispatch('neonbreaker-suspend-audio');

    expect(onAutoPause).not.toHaveBeenCalled();
    expect(onPersistActiveRun).not.toHaveBeenCalled();
    cleanup();
  });

  it('persists active Arcade runs on hidden/pagehide and never resurrects after clear or abandon', () => {
    const win = new MockEventTarget();
    const doc = new MockDocument();
    const storage = createMemoryStorage();
    const store = new RunSaveStore(storage);
    const progress = new ProgressStore(storage);
    const coord = new RunSaveCoordinator(store, progress, () => 2000);

    const ladder = buildArcadeLadder('kael');
    const stages = buildArcadeStageSequence(ladder);
    coord.startNewArcadeRun({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      ladder,
      stages,
    });

    let fightFrames = 450;
    const ctx = makeBaseContext({ screen: 'playing', mode: 'arcade', phase: 'fighting' });

    const cleanup = installLifecycleAutoPause({
      win,
      doc,
      getContext: () => ctx,
      onPersistActiveRun: () => {
        coord.persistActiveArcadeRun({
          fighterId: 'kael',
          palette: 'default',
          difficulty: 'normal',
          arcadeStage: 1,
          ladder,
          stages,
          fightFrames,
          roundsWon: 0,
          roundsLost: 0,
          continuesUsed: 0,
        });
      },
      onAutoPause: (target) => {
        if (target === 'match') ctx.screen = 'paused';
      },
    });

    // Hide mid-fight persists updated fightFrames and pauses
    doc.hidden = true;
    doc.visibilityState = 'hidden';
    doc.dispatch('visibilitychange');
    expect(ctx.screen).toBe('paused');
    expect(store.loadArcadeRun()?.fightFrames).toBe(450);

    // Clear the run after ending finishes
    coord.recordArcadeFightEnd({
      fighterId: 'kael',
      palette: 'default',
      difficulty: 'normal',
      arcadeStage: ladder.length,
      ladder,
      stages,
      fightFrames: 9000,
      roundsWonBeforeFight: 16,
      roundsLostBeforeFight: 0,
      continuesUsed: 0,
      matchWinner: 0,
      roundWins: [2, 0],
      winQuoteText: 'Done.',
    });
    coord.finishArcadeEnding('kael');
    expect(store.loadArcadeRun()).toBeNull();

    // Subsequent pagehide/visibilitychange MUST NOT resurrect the cleared save
    fightFrames = 9999;
    win.dispatch('pagehide');
    doc.dispatch('visibilitychange');
    expect(store.loadArcadeRun()).toBeNull();

    cleanup();
  });

  it('pauses and resumes cutscene narration audio cleanly without overlapping or leaving audio stuck', () => {
    const audio = new ArcadeAudio();
    let state: 'running' | 'suspended' = 'running';
    const suspend = vi.fn(async () => {
      state = 'suspended';
    });
    const resume = vi.fn(async () => {
      state = 'running';
    });
    const stopSpy = vi.fn();

    // Inject minimal WebAudio context state to test cutscene pause/resume behavior directly
    const internal = audio as unknown as {
      ctx: {
        state: 'running' | 'suspended';
        suspend: () => Promise<void>;
        resume: () => Promise<void>;
      };
      unlocked: boolean;
      narrationSource: { stop: () => void } | null;
      refreshMusicPlayback: () => void;
    };
    internal.ctx = {
      get state() {
        return state;
      },
      suspend,
      resume,
    };
    internal.unlocked = true;
    internal.narrationSource = { stop: stopSpy };
    const refreshSpy = vi.spyOn(internal, 'refreshMusicPlayback').mockImplementation(() => {});

    // Pausing cutscene audio suspends AudioContext in place without destroying narrationSource
    audio.pauseCutsceneAudio();
    expect(audio.isCutsceneAudioPaused()).toBe(true);
    expect(suspend).toHaveBeenCalledTimes(1);
    expect(stopSpy).not.toHaveBeenCalled();

    // Duplicate pause is idempotent
    audio.pauseCutsceneAudio();
    expect(suspend).toHaveBeenCalledTimes(1);

    // Resuming cutscene audio resumes AudioContext without creating duplicate narration
    audio.resumeCutsceneAudio();
    expect(audio.isCutsceneAudioPaused()).toBe(false);
    expect(resume).toHaveBeenCalledTimes(1);

    // Stopping narration on cutscene end/skip stops the source cleanly
    audio.stopNarration();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(internal.narrationSource).toBeNull();
    expect(refreshSpy).toHaveBeenCalledTimes(0);
  });
});
