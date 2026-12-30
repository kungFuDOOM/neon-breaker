import {
  createComboTrialProgress,
  notifyComboTrialReset,
  recordComboTrialHit,
  tickComboTrialBanner,
  type ComboTrialProgress,
} from './comboTrials';
import { getFighterDef } from './fighters';
import type {
  DummyGuardMode,
  FighterId,
  GameState,
  InputState,
  MoveId,
  NumpadDirection,
} from './types';

export type MoveContactOutcome = 'whiff' | 'hit' | 'block' | 'counter' | 'parry' | 'armor';

export interface MoveFrameData {
  fighterId: FighterId;
  moveId: MoveId;
  moveName: string;
  startup: number;
  active: number;
  recovery: number;
  totalFrames: number;
  onHit: number | null;
  onBlock: number | null;
  isKnockdown: boolean;
  isThrow: boolean;
  isProjectile: boolean;
  lastOutcome: MoveContactOutcome;
  onHitText: string;
  onBlockText: string;
}

export function formatFrameAdvantage(
  value: number | null,
  options?: { isKnockdown?: boolean; isUnblockable?: boolean },
): string {
  if (options?.isUnblockable) return '--';
  if (options?.isKnockdown) return 'KD';
  if (value === null || !Number.isFinite(value)) return '--';
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded}`;
  return `${rounded}`;
}

export function computeMoveFrameData(
  fighterId: FighterId,
  moveId: MoveId,
  outcome: MoveContactOutcome = 'whiff',
): MoveFrameData {
  const def = getFighterDef(fighterId);
  const move = def.moves[moveId];

  let refStartFrame = move.startup;
  let refHitstun = move.hitstun;
  let refBlockstun = move.blockstun;
  let isKnockdown = Boolean(move.knockdown);
  const isThrow = Boolean(move.isThrow);
  const isProjectile = Boolean(move.projectile);

  if (move.hitWindows.length > 0) {
    const lastWin = move.hitWindows[move.hitWindows.length - 1];
    refStartFrame = lastWin.startFrame;
    refHitstun = lastWin.hitstun;
    refBlockstun = lastWin.blockstun;
    isKnockdown = Boolean(lastWin.knockdown || move.knockdown);
  } else if (move.projectile) {
    refStartFrame = move.projectile.spawnFrame;
    refHitstun = move.projectile.hitstun;
    refBlockstun = move.projectile.blockstun;
    isKnockdown = Boolean(move.projectile.knockdown || move.knockdown);
  }

  const remainingOnContact = move.totalFrames - refStartFrame;
  const onHit = refHitstun - remainingOnContact;
  const onBlock = isThrow ? null : refBlockstun - remainingOnContact;

  return {
    fighterId,
    moveId,
    moveName: move.displayName,
    startup: move.startup,
    active: move.active,
    recovery: move.recovery,
    totalFrames: move.totalFrames,
    onHit,
    onBlock,
    isKnockdown,
    isThrow,
    isProjectile,
    lastOutcome: outcome,
    onHitText: formatFrameAdvantage(onHit, { isKnockdown }),
    onBlockText: formatFrameAdvantage(onBlock, { isUnblockable: isThrow }),
  };
}

// ============================================================================
// Input History Tape
// ============================================================================

export type InputHistoryButton = 'L' | 'H' | 'K' | 'SP1' | 'SP2' | 'TH' | 'EX' | 'SUP';

export interface InputHistoryEntry {
  id: number;
  direction: NumpadDirection;
  buttons: InputHistoryButton[];
  frames: number;
}

export interface InputHistoryState {
  entries: InputHistoryEntry[];
  limit: number;
  nextId: number;
  lastSignature: string;
}

export const DEFAULT_INPUT_HISTORY_LIMIT = 14;

export function getScreenNumpadDirection(input: InputState): NumpadDirection {
  const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const dy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  return (5 + dx + dy * 3) as NumpadDirection;
}

export function extractPressedButtons(input: InputState): InputHistoryButton[] {
  const buttons: InputHistoryButton[] = [];
  if (input.light) buttons.push('L');
  if (input.heavy) buttons.push('H');
  if (input.kick) buttons.push('K');
  if (input.special1) buttons.push('SP1');
  if (input.special2) buttons.push('SP2');
  if (input.throwBtn) buttons.push('TH');
  if (input.exBtn) buttons.push('EX');
  if (input.super) buttons.push('SUP');
  return buttons;
}

const DIRECTION_ARROWS: Record<NumpadDirection, string> = {
  1: '↙',
  2: '↓',
  3: '↘',
  4: '←',
  5: '•',
  6: '→',
  7: '↖',
  8: '↑',
  9: '↗',
};

export function directionToArrow(dir: NumpadDirection): string {
  return DIRECTION_ARROWS[dir];
}

export function createInputHistoryState(
  limit = DEFAULT_INPUT_HISTORY_LIMIT,
): InputHistoryState {
  return {
    entries: [],
    limit: Math.max(1, Math.floor(limit)),
    nextId: 1,
    lastSignature: '5|',
  };
}

export function resetInputHistory(history: InputHistoryState): void {
  history.entries = [];
  history.lastSignature = '5|';
}

export function recordInputHistoryFrame(
  history: InputHistoryState,
  input: InputState,
): boolean {
  const direction = getScreenNumpadDirection(input);
  const buttons = extractPressedButtons(input);
  const signature = `${direction}|${buttons.join(',')}`;

  // Pure neutral updates the signature so repeated taps (e.g. double-tap dash) stay distinct.
  if (direction === 5 && buttons.length === 0) {
    history.lastSignature = signature;
    return false;
  }

  if (signature === history.lastSignature && history.entries.length > 0) {
    const top = history.entries[0];
    if (top.frames < 999) {
      top.frames += 1;
      return true;
    }
    return false;
  }

  history.entries.unshift({
    id: history.nextId++,
    direction,
    buttons,
    frames: 1,
  });
  if (history.entries.length > history.limit) {
    history.entries.length = history.limit;
  }
  history.lastSignature = signature;
  return true;
}

// ============================================================================
// Dummy Guard 3-State Cycle
// ============================================================================

export const DUMMY_GUARD_ORDER: readonly DummyGuardMode[] = [
  'off',
  'afterFirstHit',
  'always',
] as const;

export function nextDummyGuardMode(mode: DummyGuardMode): DummyGuardMode {
  const idx = DUMMY_GUARD_ORDER.indexOf(mode);
  if (idx < 0) return DUMMY_GUARD_ORDER[0];
  return DUMMY_GUARD_ORDER[(idx + 1) % DUMMY_GUARD_ORDER.length];
}

export function getDummyGuardLabel(mode: DummyGuardMode): string {
  switch (mode) {
    case 'off':
      return 'GUARD: OFF';
    case 'afterFirstHit':
      return 'GUARD: 1ST HIT';
    case 'always':
      return 'GUARD: ALWAYS';
  }
}

// ============================================================================
// Training Session Tracker
// ============================================================================

export interface TrainingTracker {
  fighterId: FighterId;
  inputHistory: InputHistoryState;
  lastMoveData: MoveFrameData | null;
  trialProgress: ComboTrialProgress;
  version: number;
  lastObservedMoveId: MoveId | null;
  lastObservedMoveStartFrame: number;
  lastObservedContactFrame: number;
}

export function createTrainingTracker(fighterId: FighterId): TrainingTracker {
  return {
    fighterId,
    inputHistory: createInputHistoryState(),
    lastMoveData: null,
    trialProgress: createComboTrialProgress(fighterId, 0),
    version: 1,
    lastObservedMoveId: null,
    lastObservedMoveStartFrame: -1,
    lastObservedContactFrame: -1,
  };
}

export function stepTrainingTracker(
  tracker: TrainingTracker,
  state: GameState,
  p1Input: InputState,
): boolean {
  const p1 = state.fighters[0];
  const p2 = state.fighters[1];
  let changed = false;

  if (p1.fighterId !== tracker.fighterId) {
    tracker.fighterId = p1.fighterId;
    resetInputHistory(tracker.inputHistory);
    tracker.lastMoveData = null;
    tracker.trialProgress = createComboTrialProgress(p1.fighterId, 0);
    tracker.lastObservedMoveId = null;
    tracker.lastObservedMoveStartFrame = -1;
    tracker.lastObservedContactFrame = -1;
    changed = true;
  }

  // 1. Input History Tape
  if (recordInputHistoryFrame(tracker.inputHistory, p1Input)) {
    changed = true;
  }

  // 2. Capture newly started P1 moves as whiff until contact occurs
  if (
    p1.currentMove !== null &&
    (p1.moveStartFrame !== tracker.lastObservedMoveStartFrame ||
      p1.currentMove !== tracker.lastObservedMoveId)
  ) {
    tracker.lastObservedMoveId = p1.currentMove;
    tracker.lastObservedMoveStartFrame = p1.moveStartFrame;
    tracker.lastMoveData = computeMoveFrameData(p1.fighterId, p1.currentMove, 'whiff');
    changed = true;
  }

  // 3. Capture contact outcomes (melee, throw, and projectile hits attributed to sourceMoveId)
  if (
    p1.lastContactFrame !== undefined &&
    p1.lastContactFrame >= 0 &&
    p1.lastContactFrame !== tracker.lastObservedContactFrame &&
    p1.lastContactMoveId &&
    p1.lastContactOutcome
  ) {
    tracker.lastObservedContactFrame = p1.lastContactFrame;
    tracker.lastMoveData = computeMoveFrameData(
      p1.fighterId,
      p1.lastContactMoveId,
      p1.lastContactOutcome,
    );
    changed = true;

    if (p1.lastContactOutcome === 'hit' || p1.lastContactOutcome === 'counter') {
      if (recordComboTrialHit(tracker.trialProgress, p1.lastContactMoveId, p1.comboCount)) {
        changed = true;
      }
    }
  }

  // 4. Reset partial combo trial progress once the combo drops cleanly
  const defenderInCombo =
    p2.comboHitsTaken > 0 ||
    p2.state === 'hitstun' ||
    p2.state === 'knockdown' ||
    p2.state === 'wallBounce' ||
    p2.state === 'thrown';
  if (!defenderInCombo) {
    if (notifyComboTrialReset(tracker.trialProgress)) {
      changed = true;
    }
  }

  // 5. Tick trial clear celebration timer
  if (tickComboTrialBanner(tracker.trialProgress)) {
    changed = true;
  }

  if (changed) {
    tracker.version += 1;
  }
  return changed;
}
