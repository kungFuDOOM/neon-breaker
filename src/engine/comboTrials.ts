import { getFighterDef } from './fighters';
import type { FighterId, MoveId } from './types';

export type TrialDifficulty = 'BASIC' | 'INTERMEDIATE' | 'ADVANCED';

export interface ComboTrialStep {
  moveId: MoveId;
  label: string;
  inputHint: string;
}

export interface ComboTrialDefinition {
  id: string;
  fighterId: FighterId;
  title: string;
  difficulty: TrialDifficulty;
  steps: readonly ComboTrialStep[];
}

export interface ComboTrialProgress {
  fighterId: FighterId;
  trialIndex: number;
  completedSteps: number;
  cleared: boolean;
  clearBannerFrames: number;
  clearedTrialIds: string[];
  lastMatchedMoveId: MoveId | null;
}

const DEFAULT_INPUT_HINTS: Record<MoveId, string> = {
  light: 'X',
  light2: 'X',
  light3: 'X',
  heavy: 'Y',
  kick: 'A',
  kick2: 'A',
  kickFinisher: 'Y',
  crouchLight: '↓+X',
  crouchHeavy: '↓+Y',
  sweep: '↓+A',
  forwardLight: '→+X',
  forwardKick: '→+A',
  forwardHeavy: '→+Y',
  jumpAttack: 'AIR',
  airLight: 'j.X',
  airKick: 'j.A',
  airHeavy: 'j.Y',
  throw: 'LB / X+A',
  special1: 'B',
  special2: 'RB',
  specialFwd: '→+B',
  specialDown: '↘+B',
  airSpecial1: 'AIR B',
  airSpecial2: 'AIR RB',
  exSpecial1: 'LT+B',
  exSpecial2: 'LT+RB',
  exFollowup: 'LT',
  super: 'RT',
};

function buildTrial(
  fighterId: FighterId,
  index: number,
  title: string,
  difficulty: TrialDifficulty,
  moveIds: readonly MoveId[],
): ComboTrialDefinition {
  const def = getFighterDef(fighterId);
  const steps: ComboTrialStep[] = moveIds.map((moveId) => ({
    moveId,
    label: def.moves[moveId].displayName,
    inputHint: DEFAULT_INPUT_HINTS[moveId],
  }));

  return {
    id: `${fighterId}_trial_${index}`,
    fighterId,
    title,
    difficulty,
    steps,
  };
}

export const COMBO_TRIALS: Record<FighterId, readonly ComboTrialDefinition[]> = {
  kael: [
    buildTrial('kael', 1, 'BLAZE GATLING', 'BASIC', ['light', 'kick', 'heavy', 'special1']),
    buildTrial('kael', 2, 'DRAGON REKKA', 'INTERMEDIATE', [
      'crouchLight',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('kael', 3, 'INFERNO OVERDRIVE', 'ADVANCED', [
      'light',
      'light2',
      'light3',
      'specialFwd',
      'exFollowup',
      'super',
    ]),
  ],
  yumi: [
    buildTrial('yumi', 1, 'NEON FLICKER', 'BASIC', ['light', 'light2', 'light3', 'special2']),
    buildTrial('yumi', 2, 'CYBER MIXUP', 'INTERMEDIATE', [
      'crouchLight',
      'kick',
      'heavy',
      'specialDown',
      'specialFwd',
    ]),
    buildTrial('yumi', 3, 'TEMPEST RUSH', 'ADVANCED', [
      'forwardKick',
      'heavy',
      'specialFwd',
      'exFollowup',
      'super',
    ]),
  ],
  gaius: [
    buildTrial('gaius', 1, 'IRON IMPACT', 'BASIC', ['light', 'heavy', 'special2']),
    buildTrial('gaius', 2, 'SEISMIC BREAKER', 'INTERMEDIATE', [
      'crouchLight',
      'kick',
      'forwardHeavy',
      'specialFwd',
    ]),
    buildTrial('gaius', 3, 'TITAN EARTHSHAKER', 'ADVANCED', [
      'kick',
      'kick2',
      'kickFinisher',
      'exSpecial2',
      'super',
    ]),
  ],
  nyx: [
    buildTrial('nyx', 1, 'STARLIGHT CHAIN', 'BASIC', ['light', 'kick', 'heavy', 'special1']),
    buildTrial('nyx', 2, 'COMET DUELIST', 'INTERMEDIATE', [
      'crouchLight',
      'forwardKick',
      'heavy',
      'specialFwd',
      'exFollowup',
    ]),
    buildTrial('nyx', 3, 'STARFALL FINALE', 'ADVANCED', [
      'light',
      'light2',
      'heavy',
      'special1',
      'exFollowup',
      'super',
    ]),
  ],
  kage: [
    buildTrial('kage', 1, 'SHINOBI STRING', 'BASIC', ['light', 'light2', 'light3', 'specialFwd']),
    buildTrial('kage', 2, 'SHADOW ASSAULT', 'INTERMEDIATE', [
      'crouchLight',
      'kick',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('kage', 3, 'PHANTOM MIRAGE', 'ADVANCED', [
      'forwardKick',
      'heavy',
      'specialDown',
      'exFollowup',
      'super',
    ]),
  ],
  raja: [
    buildTrial('raja', 1, 'MUAY THAI DRILL', 'BASIC', ['light', 'kick', 'heavy', 'special1']),
    buildTrial('raja', 2, 'CYCLONE CLINCH', 'INTERMEDIATE', [
      'crouchLight',
      'forwardKick',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('raja', 3, 'EMPEROR FURY', 'ADVANCED', [
      'light',
      'light2',
      'heavy',
      'specialFwd',
      'exFollowup',
      'super',
    ]),
  ],
  volt: [
    buildTrial('volt', 1, 'SPARK OVERLOAD', 'BASIC', ['light', 'kick', 'heavy', 'special2']),
    buildTrial('volt', 2, 'HIGH VOLTAGE RAM', 'INTERMEDIATE', [
      'crouchLight',
      'heavy',
      'specialFwd',
      'exFollowup',
    ]),
    buildTrial('volt', 3, 'MEGAVOLT SURGE', 'ADVANCED', [
      'kick',
      'kick2',
      'kickFinisher',
      'exSpecial2',
      'super',
    ]),
  ],
  hana: [
    buildTrial('hana', 1, 'FROST POKE', 'BASIC', ['light', 'kick', 'heavy', 'special1']),
    buildTrial('hana', 2, 'GLACIER DANCE', 'INTERMEDIATE', [
      'crouchLight',
      'forwardKick',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('hana', 3, 'ABSOLUTE ZERO', 'ADVANCED', [
      'light',
      'light2',
      'light3',
      'specialFwd',
      'exFollowup',
      'super',
    ]),
  ],
  rexx: [
    buildTrial('rexx', 1, 'SOLAR SLASH', 'BASIC', ['light', 'kick', 'heavy', 'special2']),
    buildTrial('rexx', 2, 'IAI FLASH', 'INTERMEDIATE', [
      'crouchLight',
      'kick',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('rexx', 3, 'AMATERASU FINISH', 'ADVANCED', [
      'forwardKick',
      'heavy',
      'specialFwd',
      'exFollowup',
      'super',
    ]),
  ],
  kurogane: [
    buildTrial('kurogane', 1, 'SHOGUN DISCIPLINE', 'BASIC', ['light', 'kick', 'heavy', 'special1']),
    buildTrial('kurogane', 2, 'VOID PIERCE', 'INTERMEDIATE', [
      'crouchLight',
      'heavy',
      'specialFwd',
      'special2',
    ]),
    buildTrial('kurogane', 3, 'ECLIPSE JUDGMENT', 'ADVANCED', [
      'kick',
      'kick2',
      'kickFinisher',
      'exSpecial2',
      'super',
    ]),
  ],
};

export function getFighterComboTrials(fighterId: FighterId): readonly ComboTrialDefinition[] {
  return COMBO_TRIALS[fighterId];
}

export function createComboTrialProgress(
  fighterId: FighterId,
  trialIndex = 0,
): ComboTrialProgress {
  const trials = getFighterComboTrials(fighterId);
  const safeIndex = trials.length > 0 ? ((trialIndex % trials.length) + trials.length) % trials.length : 0;
  return {
    fighterId,
    trialIndex: safeIndex,
    completedSteps: 0,
    cleared: false,
    clearBannerFrames: 0,
    clearedTrialIds: [],
    lastMatchedMoveId: null,
  };
}

export function selectComboTrial(
  progress: ComboTrialProgress,
  delta: number,
): ComboTrialProgress {
  const trials = getFighterComboTrials(progress.fighterId);
  if (trials.length === 0) return progress;
  const nextIndex = ((progress.trialIndex + delta) % trials.length + trials.length) % trials.length;
  const nextTrial = trials[nextIndex];
  progress.trialIndex = nextIndex;
  progress.completedSteps = 0;
  progress.cleared = progress.clearedTrialIds.includes(nextTrial.id);
  progress.clearBannerFrames = 0;
  progress.lastMatchedMoveId = null;
  return progress;
}

export function recordComboTrialHit(
  progress: ComboTrialProgress,
  moveId: MoveId,
  comboCount: number,
): boolean {
  const trials = getFighterComboTrials(progress.fighterId);
  const trial = trials[progress.trialIndex];
  if (!trial || trial.steps.length === 0) return false;

  const firstMoveId = trial.steps[0].moveId;

  if (comboCount <= 1) {
    if (moveId === firstMoveId) {
      progress.completedSteps = 1;
      progress.lastMatchedMoveId = moveId;
      if (trial.steps.length === 1) {
        progress.cleared = true;
        if (!progress.clearedTrialIds.includes(trial.id)) {
          progress.clearedTrialIds.push(trial.id);
        }
        progress.clearBannerFrames = 120;
      }
      return true;
    }
    if (progress.completedSteps > 0 || progress.lastMatchedMoveId !== null) {
      progress.completedSteps = 0;
      progress.lastMatchedMoveId = null;
      return true;
    }
    return false;
  }

  // Unbroken combo (comboCount >= 2)
  if (progress.completedSteps >= trial.steps.length) {
    // Already completed all steps in this combo (multi-hit finisher still connecting).
    return false;
  }

  if (progress.completedSteps === 0) {
    if (moveId === firstMoveId) {
      progress.completedSteps = 1;
      progress.lastMatchedMoveId = moveId;
      return true;
    }
    return false;
  }

  const nextStep = trial.steps[progress.completedSteps];
  if (nextStep && moveId === nextStep.moveId) {
    progress.completedSteps += 1;
    progress.lastMatchedMoveId = moveId;
    if (progress.completedSteps >= trial.steps.length) {
      progress.cleared = true;
      if (!progress.clearedTrialIds.includes(trial.id)) {
        progress.clearedTrialIds.push(trial.id);
      }
      progress.clearBannerFrames = 120;
    }
    return true;
  }

  // Tolerate repeated hits from a multi-hit move without resetting or advancing.
  if (moveId === progress.lastMatchedMoveId) {
    return false;
  }

  // Off-route move broke the required trial sequence.
  if (moveId === firstMoveId) {
    progress.completedSteps = 1;
    progress.lastMatchedMoveId = moveId;
    return true;
  }

  progress.completedSteps = 0;
  progress.lastMatchedMoveId = null;
  return true;
}

export function notifyComboTrialReset(progress: ComboTrialProgress): boolean {
  if (progress.completedSteps === 0 && progress.lastMatchedMoveId === null) {
    return false;
  }
  progress.completedSteps = 0;
  progress.lastMatchedMoveId = null;
  return true;
}

export function tickComboTrialBanner(progress: ComboTrialProgress): boolean {
  if (progress.clearBannerFrames <= 0) return false;
  progress.clearBannerFrames -= 1;
  return progress.clearBannerFrames === 0;
}
