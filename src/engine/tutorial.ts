import { getControlButtonMap, type ControlLabelContext } from './controlLabels';
import { getFighterDef } from './fighters';
import {
  createEmptyInput,
  EX_METER_COST,
  GROUND_Y,
  MAX_SUPER_METER,
  type FighterState,
  type GameState,
  type InputState,
  type MoveId,
} from './types';

export type TutorialTrackId = 'basics' | 'advanced';

export type BasicsTutorialStepId = 'move' | 'block' | 'throw' | 'special' | 'parry' | 'super';

export type AdvancedTutorialStepId =
  | 'basicCombo'
  | 'specialCancel'
  | 'exMove'
  | 'throwTech'
  | 'superCombo';

export type TutorialStepId = BasicsTutorialStepId | AdvancedTutorialStepId;

export interface TutorialStepDefinition {
  id: TutorialStepId;
  title: string;
  shortLabel: string;
  successText: string;
}

export const TUTORIAL_STEPS: readonly TutorialStepDefinition[] = [
  {
    id: 'move',
    title: 'MOVE LEFT & RIGHT',
    shortLabel: 'MOVE',
    successText: 'GREAT FOOTWORK!',
  },
  {
    id: 'block',
    title: 'BLOCK AN ATTACK',
    shortLabel: 'BLOCK',
    successText: 'SOLID GUARD!',
  },
  {
    id: 'throw',
    title: 'LAND A THROW',
    shortLabel: 'THROW',
    successText: 'GUARD BROKEN!',
  },
  {
    id: 'special',
    title: 'LAND A SPECIAL MOVE',
    shortLabel: 'SPECIAL',
    successText: 'NICE SPECIAL!',
  },
  {
    id: 'parry',
    title: 'PARRY AN ATTACK',
    shortLabel: 'PARRY',
    successText: 'PERFECT PARRY!',
  },
  {
    id: 'super',
    title: 'UNLEASH A SUPER MOVE',
    shortLabel: 'SUPER',
    successText: 'SUPER FINISH!',
  },
];

export const ADVANCED_TUTORIAL_STEPS: readonly TutorialStepDefinition[] = [
  {
    id: 'basicCombo',
    title: 'LAND A BASIC COMBO',
    shortLabel: 'COMBO',
    successText: 'CLEAN COMBO!',
  },
  {
    id: 'specialCancel',
    title: 'SPECIAL CANCEL',
    shortLabel: 'CANCEL',
    successText: 'CRISP CANCEL!',
  },
  {
    id: 'exMove',
    title: 'UNLEASH AN EX MOVE',
    shortLabel: 'EX MOVE',
    successText: 'EX OVERDRIVE!',
  },
  {
    id: 'throwTech',
    title: 'TECH A THROW',
    shortLabel: 'TECH',
    successText: 'THROW BROKEN!',
  },
  {
    id: 'superCombo',
    title: 'COMBO INTO SUPER',
    shortLabel: 'SUP COMBO',
    successText: 'SUPER COMBO!',
  },
];

export function getTutorialSteps(track: TutorialTrackId): readonly TutorialStepDefinition[] {
  return track === 'advanced' ? ADVANCED_TUTORIAL_STEPS : TUTORIAL_STEPS;
}

export const TUTORIAL_CELEBRATION_FRAMES = 75;
const DUMMY_ATTACK_RANGE = 122;
const DUMMY_THROW_RANGE = 86;
const DUMMY_TELEGRAPH_WINDOW = 22;
const DUMMY_THROW_TELEGRAPH_WINDOW = 26;
const DUMMY_INITIAL_COOLDOWN = 34;
const DUMMY_REPEAT_COOLDOWN = 64;
const MOVE_THRESHOLD_PX = 22;
const METER_REFILL_IDLE_FRAMES = 36;
const RAW_SUPER_WARNING_FRAMES = 90;

export interface TutorialSession {
  track: TutorialTrackId;
  stepIndex: number;
  phase: 'active' | 'celebrating' | 'complete';
  phaseFrames: number;
  stepFrames: number;
  movedLeft: boolean;
  movedRight: boolean;
  leftTravelPx: number;
  rightTravelPx: number;
  throwGrabbed: boolean;
  meterRefillIdleFrames: number;
  dummyCooldown: number;
  dummyTelegraphFrames: number;
  prevP1X: number;
  prevBlockstun: number;
  prevParryFrames: number;
  prevThrowGrab: boolean;
  prevP1State: FighterState['state'];
  prevP1Move: MoveId | null;
  prevP1MoveConnected: boolean;
  lastObservedContactFrame: number;
  comboStage: 0 | 1 | 2;
  specialCancelArmed: boolean;
  comboHadNonSuperStarter: boolean;
  rawSuperWarningFrames: number;
  feedbackText: string;
}

export interface TutorialStepResult {
  stepCompleted: boolean;
  advanced: boolean;
  finished: boolean;
}

export interface TutorialHudSnapshot {
  track: TutorialTrackId;
  trackLabel: string;
  otherTrack: TutorialTrackId;
  stepId: TutorialStepId;
  stepIndex: number;
  totalSteps: number;
  phase: TutorialSession['phase'];
  title: string;
  instruction: string;
  chips: string[];
  detail: string;
  incomingCue: boolean;
  feedbackText: string;
  steps: Array<{ id: TutorialStepId; label: string; status: 'done' | 'active' | 'pending' }>;
}

export function createTutorialSession(track: TutorialTrackId = 'basics'): TutorialSession {
  return {
    track,
    stepIndex: 0,
    phase: 'active',
    phaseFrames: 0,
    stepFrames: 0,
    movedLeft: false,
    movedRight: false,
    leftTravelPx: 0,
    rightTravelPx: 0,
    throwGrabbed: false,
    meterRefillIdleFrames: 0,
    dummyCooldown: DUMMY_INITIAL_COOLDOWN,
    dummyTelegraphFrames: 0,
    prevP1X: 340,
    prevBlockstun: 0,
    prevParryFrames: 0,
    prevThrowGrab: false,
    prevP1State: 'idle',
    prevP1Move: null,
    prevP1MoveConnected: false,
    lastObservedContactFrame: -1,
    comboStage: 0,
    specialCancelArmed: false,
    comboHadNonSuperStarter: false,
    rawSuperWarningFrames: 0,
    feedbackText: '',
  };
}

export function getCurrentTutorialStep(session: TutorialSession): TutorialStepDefinition {
  const steps = getTutorialSteps(session.track);
  const safeIndex = Math.max(0, Math.min(steps.length - 1, session.stepIndex));
  return steps[safeIndex];
}

function resetFighterForStep(
  fighter: FighterState,
  x: number,
  facing: 1 | -1,
  meter: number,
): void {
  fighter.x = x;
  fighter.y = GROUND_Y;
  fighter.vx = 0;
  fighter.vy = 0;
  fighter.facing = facing;
  fighter.grounded = true;
  fighter.health = fighter.maxHealth;
  fighter.superMeter = meter;
  fighter.state = 'idle';
  fighter.stateFrame = 0;
  fighter.currentMove = null;
  fighter.moveFrame = 0;
  fighter.moveStartFrame = 0;
  fighter.moveConnected = false;
  fighter.moveHitLanded = false;
  fighter.consumedHitIds = [];
  fighter.projectileSpawned = false;
  fighter.hitstunFrames = 0;
  fighter.blockstunFrames = 0;
  fighter.knockdownFrames = 0;
  fighter.invincibleFrames = 0;
  fighter.dashFrames = 0;
  fighter.parryWindowFrames = 0;
  fighter.parryFrames = 0;
  fighter.throwTechWindowFrames = 0;
  fighter.thrownFrames = 0;
  fighter.throwTechFrames = 0;
  fighter.throwGrabConnected = false;
  fighter.wallBounceFrames = 0;
  fighter.wallBounceUsed = false;
  fighter.pendingWallBounce = false;
  fighter.armorHitsRemaining = 0;
  fighter.comboCount = 0;
  fighter.comboDamage = 0;
  fighter.comboDisplayTimer = 0;
  fighter.comboHitsTaken = 0;
  fighter.juggleCount = 0;
  fighter.flashTimer = 0;
  fighter.lastActionMoveId = null;
  fighter.lastContactMoveId = null;
  fighter.lastContactOutcome = null;
  fighter.lastContactFrame = -1;
  fighter.inputBuffer = [];
  fighter.directionBuffer = [];
  fighter.prevInput = createEmptyInput();
}

export function configureTutorialStep(session: TutorialSession, state: GameState): void {
  const step = getCurrentTutorialStep(session);
  const [p1, p2] = state.fighters;

  let p1X = 340;
  let p2X = 600;
  let p1Meter = 0;
  let guardMode: GameState['trainingConfig']['dummyGuard'] = 'off';

  switch (step.id) {
    case 'move':
      p1X = 340;
      p2X = 640;
      break;
    case 'block':
      p1X = 360;
      p2X = 520;
      break;
    case 'throw':
      p1X = 415;
      p2X = 515;
      guardMode = 'always';
      break;
    case 'special':
      p1X = 340;
      p2X = 560;
      break;
    case 'parry':
      p1X = 360;
      p2X = 520;
      break;
    case 'super':
      p1X = 350;
      p2X = 540;
      p1Meter = MAX_SUPER_METER;
      break;
    case 'basicCombo':
      p1X = 410;
      p2X = 500;
      break;
    case 'specialCancel':
      p1X = 410;
      p2X = 505;
      break;
    case 'exMove':
      p1X = 360;
      p2X = 530;
      p1Meter = EX_METER_COST;
      break;
    case 'throwTech':
      p1X = 435;
      p2X = 515;
      break;
    case 'superCombo':
      p1X = 410;
      p2X = 505;
      p1Meter = MAX_SUPER_METER;
      break;
  }

  resetFighterForStep(p1, p1X, 1, p1Meter);
  resetFighterForStep(p2, p2X, -1, 0);
  state.projectiles = [];
  state.hitstopFrames = 0;
  state.superFlashFrames = 0;
  state.superFlashOwner = null;
  state.trainingConfig.dummyGuard = guardMode;
  state.trainingConfig.autoRegenHp = true;
  state.trainingConfig.autoRegenMeter = false;

  session.phase = 'active';
  session.phaseFrames = 0;
  session.stepFrames = 0;
  session.movedLeft = false;
  session.movedRight = false;
  session.leftTravelPx = 0;
  session.rightTravelPx = 0;
  session.throwGrabbed = false;
  session.meterRefillIdleFrames = 0;
  session.dummyCooldown = DUMMY_INITIAL_COOLDOWN;
  session.dummyTelegraphFrames = 0;
  session.prevP1X = p1.x;
  session.prevBlockstun = 0;
  session.prevParryFrames = 0;
  session.prevThrowGrab = false;
  session.prevP1State = p1.state;
  session.prevP1Move = p1.currentMove;
  session.prevP1MoveConnected = false;
  session.lastObservedContactFrame = -1;
  session.comboStage = 0;
  session.specialCancelArmed = false;
  session.comboHadNonSuperStarter = false;
  session.rawSuperWarningFrames = 0;
  session.feedbackText = '';
}

function isLightNormal(moveId: MoveId | null | undefined): boolean {
  return (
    moveId === 'light' ||
    moveId === 'light2' ||
    moveId === 'light3' ||
    moveId === 'crouchLight' ||
    moveId === 'forwardLight' ||
    moveId === 'airLight'
  );
}

function isHeavyNormal(moveId: MoveId | null | undefined): boolean {
  return (
    moveId === 'heavy' ||
    moveId === 'crouchHeavy' ||
    moveId === 'forwardHeavy' ||
    moveId === 'kickFinisher' ||
    moveId === 'airHeavy'
  );
}

function isNormalMove(moveId: MoveId | null | undefined): boolean {
  return (
    isLightNormal(moveId) ||
    isHeavyNormal(moveId) ||
    moveId === 'kick' ||
    moveId === 'kick2' ||
    moveId === 'sweep' ||
    moveId === 'forwardKick' ||
    moveId === 'jumpAttack' ||
    moveId === 'airKick'
  );
}

function isExMove(moveId: MoveId | null | undefined): boolean {
  return moveId === 'exSpecial1' || moveId === 'exSpecial2' || moveId === 'exFollowup';
}

function isSpecialMove(moveId: MoveId | null | undefined): boolean {
  return (
    moveId === 'special1' ||
    moveId === 'special2' ||
    moveId === 'specialFwd' ||
    moveId === 'specialDown' ||
    moveId === 'airSpecial1' ||
    moveId === 'airSpecial2' ||
    isExMove(moveId)
  );
}

function isInHitReaction(fighter: FighterState): boolean {
  return (
    fighter.state === 'hitstun' ||
    fighter.state === 'knockdown' ||
    fighter.state === 'wallBounce'
  );
}

function getFreshP1HitMove(
  session: TutorialSession,
  state: GameState,
  p1: FighterState,
): MoveId | null {
  if (
    p1.lastContactFrame === state.frame &&
    p1.lastContactFrame !== session.lastObservedContactFrame &&
    (p1.lastContactOutcome === 'hit' || p1.lastContactOutcome === 'counter')
  ) {
    session.lastObservedContactFrame = p1.lastContactFrame;
    return p1.lastContactMoveId ?? p1.currentMove ?? null;
  }
  return null;
}

/**
 * Deterministic dummy controller tailored to the active tutorial lesson.
 * - move / special / super: stays calm at comfortable range.
 * - throw: blocks incoming strikes at close range so the player learns throw breaks guard.
 * - block / parry: walks into strike range and swings rhythmic telegraphed standing heavy attacks.
 * - throwTech: walks into grab range and fires telegraphed throws so the player can practice teching.
 * - basicCombo / specialCancel / exMove / superCombo: stays calm and re-centers gently if pushed far away.
 */
export function computeTutorialDummyInput(
  session: TutorialSession,
  state: GameState,
): InputState {
  const input = createEmptyInput();
  if (session.phase !== 'active' || state.phase !== 'fighting') {
    session.dummyTelegraphFrames = 0;
    return input;
  }

  const step = getCurrentTutorialStep(session);
  const [p1, p2] = state.fighters;
  const dx = p1.x - p2.x;
  const dist = Math.abs(dx);
  const moveTowardP1 = (): void => {
    if (dx < 0) input.left = true;
    else input.right = true;
  };
  const holdBackFromP1 = (): void => {
    if (p2.facing === 1) input.left = true;
    else input.right = true;
  };

  if (step.id === 'throw') {
    session.dummyTelegraphFrames = 0;
    // Block strikes from P1 (including crouching lows) while staying planted at close range
    const p1Threatening =
      p1.state === 'attack' ||
      state.projectiles.some((pr) => pr.active && pr.owner === 0);
    if (p1Threatening) {
      holdBackFromP1();
      if (p1.currentMove) {
        const moveDef = getFighterDef(p1.fighterId).moves[p1.currentMove];
        if (moveDef && moveDef.hitHeight === 'low') {
          input.down = true;
        }
      }
    } else if (dist > 140) {
      moveTowardP1();
    }
    return input;
  }

  if (step.id === 'block' || step.id === 'parry') {
    const p2CanAct =
      p2.grounded &&
      (p2.state === 'idle' || p2.state === 'walkForward' || p2.state === 'walkBackward');
    const p1Vulnerable =
      p1.state === 'knockdown' || p1.state === 'wallBounce' || p1.state === 'thrown';

    if (!p2CanAct || p1Vulnerable) {
      session.dummyTelegraphFrames = 0;
      return input;
    }

    if (dist > DUMMY_ATTACK_RANGE) {
      moveTowardP1();
      session.dummyCooldown = Math.max(session.dummyCooldown, 14);
      session.dummyTelegraphFrames = 0;
      return input;
    }

    if (session.dummyCooldown > 0) {
      session.dummyCooldown -= 1;
      session.dummyTelegraphFrames =
        session.dummyCooldown <= DUMMY_TELEGRAPH_WINDOW ? session.dummyCooldown + 1 : 0;
      return input;
    }

    // Fire a telegraphed standing mid attack (heavy)
    input.heavy = true;
    session.dummyCooldown = DUMMY_REPEAT_COOLDOWN;
    session.dummyTelegraphFrames = 0;
    return input;
  }

  if (step.id === 'throwTech') {
    const p2CanAct =
      p2.grounded &&
      (p2.state === 'idle' || p2.state === 'walkForward' || p2.state === 'walkBackward');
    const p1Throwable =
      p1.grounded &&
      p1.invincibleFrames <= 0 &&
      p1.state !== 'knockdown' &&
      p1.state !== 'wallBounce' &&
      p1.state !== 'thrown' &&
      p1.state !== 'throwTech';

    if (!p2CanAct || !p1Throwable) {
      session.dummyTelegraphFrames = 0;
      return input;
    }

    if (dist > DUMMY_THROW_RANGE) {
      moveTowardP1();
      session.dummyCooldown = Math.max(session.dummyCooldown, 14);
      session.dummyTelegraphFrames = 0;
      return input;
    }

    if (session.dummyCooldown > 0) {
      session.dummyCooldown -= 1;
      session.dummyTelegraphFrames =
        session.dummyCooldown <= DUMMY_THROW_TELEGRAPH_WINDOW ? session.dummyCooldown + 1 : 0;
      return input;
    }

    input.throwBtn = true;
    session.dummyCooldown = DUMMY_REPEAT_COOLDOWN;
    session.dummyTelegraphFrames = 0;
    return input;
  }

  session.dummyTelegraphFrames = 0;
  if (p2.grounded && p2.state === 'idle') {
    if (
      (step.id === 'basicCombo' || step.id === 'specialCancel' || step.id === 'superCombo') &&
      dist > 165
    ) {
      moveTowardP1();
    } else if (step.id === 'exMove' && dist > 280) {
      moveTowardP1();
    } else if ((step.id === 'special' || step.id === 'super') && dist > 320) {
      moveTowardP1();
    }
  }
  return input;
}

function checkStepSuccess(session: TutorialSession, state: GameState): boolean {
  const step = getCurrentTutorialStep(session);
  const [p1, p2] = state.fighters;

  switch (step.id) {
    case 'move': {
      const canTrack =
        p1.state !== 'hitstun' && p1.state !== 'knockdown' && p1.state !== 'thrown';
      if (canTrack) {
        const dx = p1.x - session.prevP1X;
        if (dx < -0.5) session.leftTravelPx += -dx;
        if (dx > 0.5) session.rightTravelPx += dx;

        // Also credit directional walking/dashing near stage edges so corners never soft-lock
        const movingLeft =
          (p1.facing === 1 && (p1.state === 'walkBackward' || p1.state === 'dashBackward')) ||
          (p1.facing === -1 && (p1.state === 'walkForward' || p1.state === 'dashForward'));
        const movingRight =
          (p1.facing === 1 && (p1.state === 'walkForward' || p1.state === 'dashForward')) ||
          (p1.facing === -1 && (p1.state === 'walkBackward' || p1.state === 'dashBackward'));
        if (movingLeft) session.leftTravelPx += 2;
        if (movingRight) session.rightTravelPx += 2;

        if (session.leftTravelPx >= MOVE_THRESHOLD_PX) session.movedLeft = true;
        if (session.rightTravelPx >= MOVE_THRESHOLD_PX) session.movedRight = true;
      }
      return session.movedLeft && session.movedRight;
    }

    case 'block': {
      const blockedNow =
        p1.state === 'blockStand' ||
        p1.state === 'blockCrouch' ||
        p1.blockstunFrames > session.prevBlockstun;
      const blockSpark = state.vfxEvents.some(
        (ev) => ev.frame === state.frame && ev.type === 'blockSpark' && ev.owner === 0,
      );
      return blockedNow || blockSpark;
    }

    case 'throw': {
      if (p1.throwGrabConnected || p2.state === 'thrown') {
        session.throwGrabbed = true;
      }
      const throwLanded =
        (p1.currentMove === 'throw' && p1.moveHitLanded) ||
        (session.throwGrabbed && p2.state === 'knockdown');
      return throwLanded;
    }

    case 'special': {
      const specialSpark = state.vfxEvents.some(
        (ev) =>
          ev.frame === state.frame &&
          ev.type === 'hitSpark' &&
          ev.owner === 0 &&
          ev.strength === 'special',
      );
      const meleeSpecialHit =
        p1.state === 'attack' && isSpecialMove(p1.currentMove) && p1.moveHitLanded;
      return specialSpark || meleeSpecialHit;
    }

    case 'parry': {
      const parryRising = p1.parryFrames > 0 && session.prevParryFrames === 0;
      const parrySpark = state.vfxEvents.some(
        (ev) => ev.frame === state.frame && ev.type === 'parrySpark' && ev.owner === 0,
      );
      return parryRising || p1.state === 'parry' || parrySpark;
    }

    case 'super': {
      const superSpark = state.vfxEvents.some(
        (ev) =>
          ev.frame === state.frame &&
          ev.type === 'hitSpark' &&
          ev.owner === 0 &&
          ev.strength === 'super',
      );
      const superMeleeHit =
        p1.state === 'attack' && p1.currentMove === 'super' && p1.moveHitLanded;
      return superSpark || superMeleeHit;
    }

    case 'basicCombo': {
      if (p2.comboHitsTaken === 0 && !isInHitReaction(p2)) {
        session.comboStage = 0;
      }
      const hitMove = getFreshP1HitMove(session, state, p1);
      if (hitMove) {
        if (p1.comboCount <= 1) {
          session.comboStage = isLightNormal(hitMove) ? 1 : 0;
        } else if (session.comboStage === 1 && isHeavyNormal(hitMove)) {
          session.comboStage = 2;
        } else if (session.comboStage === 2 && isSpecialMove(hitMove)) {
          return true;
        }
      }
      return false;
    }

    case 'specialCancel': {
      const p1ActiveProjectiles = state.projectiles.some((pr) => pr.active && pr.owner === 0);
      if (p1.state === 'attack' && p1.moveStartFrame === state.frame) {
        const canceledFromConnectedNormal =
          session.prevP1State === 'attack' &&
          isNormalMove(session.prevP1Move) &&
          session.prevP1MoveConnected &&
          isSpecialMove(p1.currentMove);
        if (canceledFromConnectedNormal) {
          session.specialCancelArmed = true;
        } else if (!isSpecialMove(p1.currentMove) || session.prevP1State !== 'attack') {
          session.specialCancelArmed = false;
        }
      } else if (p1.state !== 'attack' && !p1ActiveProjectiles) {
        session.specialCancelArmed = false;
      }

      if (!session.specialCancelArmed) {
        return false;
      }

      const hitMove = getFreshP1HitMove(session, state, p1);
      if (hitMove && isSpecialMove(hitMove)) {
        return true;
      }
      return p1.state === 'attack' && isSpecialMove(p1.currentMove) && p1.moveHitLanded;
    }

    case 'exMove': {
      const hitMove = getFreshP1HitMove(session, state, p1);
      if (hitMove && isExMove(hitMove)) {
        return true;
      }
      return p1.state === 'attack' && isExMove(p1.currentMove) && p1.moveHitLanded;
    }

    case 'throwTech': {
      const techEvent = state.vfxEvents.some(
        (ev) => ev.frame === state.frame && ev.type === 'throwTech',
      );
      return p1.state === 'throwTech' || techEvent;
    }

    case 'superCombo': {
      if (p2.comboHitsTaken === 0 && !isInHitReaction(p2)) {
        session.comboHadNonSuperStarter = false;
      }
      const hitMove = getFreshP1HitMove(session, state, p1);
      if (hitMove) {
        if (hitMove !== 'super') {
          session.comboHadNonSuperStarter = true;
          session.rawSuperWarningFrames = 0;
        } else if (session.comboHadNonSuperStarter && p1.comboCount >= 2) {
          return true;
        } else {
          if (p1.comboCount <= 1) {
            session.comboHadNonSuperStarter = false;
          }
          session.rawSuperWarningFrames = RAW_SUPER_WARNING_FRAMES;
        }
      }
      return false;
    }
  }
}

function getMeterRefillTarget(stepId: TutorialStepId): number {
  if (stepId === 'super' || stepId === 'superCombo') return MAX_SUPER_METER;
  if (stepId === 'exMove') return EX_METER_COST;
  return 0;
}

export function stepTutorial(
  session: TutorialSession,
  state: GameState,
): TutorialStepResult {
  const result: TutorialStepResult = {
    stepCompleted: false,
    advanced: false,
    finished: false,
  };

  if (session.phase === 'complete') {
    return result;
  }

  const [p1] = state.fighters;
  const step = getCurrentTutorialStep(session);
  const steps = getTutorialSteps(session.track);

  const snapshotPrevP1 = (): void => {
    session.prevP1X = p1.x;
    session.prevBlockstun = p1.blockstunFrames;
    session.prevParryFrames = p1.parryFrames;
    session.prevThrowGrab = p1.throwGrabConnected;
    session.prevP1State = p1.state;
    session.prevP1Move = p1.currentMove;
    session.prevP1MoveConnected = p1.moveConnected;
  };

  if (session.phase === 'celebrating') {
    session.phaseFrames += 1;
    snapshotPrevP1();

    if (session.phaseFrames >= TUTORIAL_CELEBRATION_FRAMES) {
      if (session.stepIndex + 1 >= steps.length) {
        session.phase = 'complete';
        session.phaseFrames = 0;
        result.finished = true;
      } else {
        session.stepIndex += 1;
        configureTutorialStep(session, state);
        result.advanced = true;
      }
    }
    return result;
  }

  session.stepFrames += 1;
  if (session.rawSuperWarningFrames > 0) {
    session.rawSuperWarningFrames -= 1;
  }

  // Never allow the player to soft-lock on meter-gated lessons if they whiff or overspend
  const refillTarget = getMeterRefillTarget(step.id);
  if (refillTarget > 0) {
    const p1ActiveProjectiles = state.projectiles.some((pr) => pr.active && pr.owner === 0);
    if (
      p1.superMeter < refillTarget &&
      p1.state !== 'attack' &&
      !p1ActiveProjectiles
    ) {
      session.meterRefillIdleFrames += 1;
      if (session.meterRefillIdleFrames >= METER_REFILL_IDLE_FRAMES) {
        p1.superMeter = refillTarget;
        session.meterRefillIdleFrames = 0;
      }
    } else {
      session.meterRefillIdleFrames = 0;
    }
  }

  const completed = checkStepSuccess(session, state);
  snapshotPrevP1();

  if (completed) {
    session.phase = 'celebrating';
    session.phaseFrames = 0;
    session.dummyTelegraphFrames = 0;
    session.feedbackText = step.successText;
    result.stepCompleted = true;
  }

  return result;
}

export function getTutorialPrompt(
  session: TutorialSession,
  ctx: ControlLabelContext,
): TutorialHudSnapshot {
  const b = getControlButtonMap(ctx);
  const steps = getTutorialSteps(session.track);
  const step = getCurrentTutorialStep(session);
  const isTouch = ctx.device === 'touch';

  let instruction = '';
  let chips: string[] = [];
  let detail = '';

  switch (step.id) {
    case 'move':
      instruction = `Move both left and right with ${b.move}.`;
      chips = [b.move];
      detail = `LEFT ${session.movedLeft ? 'OK' : '...'} · RIGHT ${session.movedRight ? 'OK' : '...'}`;
      break;
    case 'block':
      instruction = `Hold AWAY (${b.back}) from your opponent as they swing to block.`;
      chips = ['HOLD ← (AWAY)'];
      detail = session.dummyTelegraphFrames > 0 ? 'INCOMING ATTACK! HOLD ←' : 'WAIT FOR THE SWING';
      break;
    case 'throw':
      instruction = isTouch
        ? `Walk close and tap ${b.throw} together to break the blocking dummy.`
        : `Walk close and press ${b.throw} to break the blocking dummy.`;
      chips = [b.throw];
      detail = 'DUMMY IS GUARDING · GRAB UP CLOSE';
      break;
    case 'special':
      instruction = isTouch
        ? `Tap ${b.special1} (Special 1) or ${b.special2} (Special 2) to land a Special Move.`
        : `Press ${b.special1} (Special 1) or ${b.special2} (Special 2) to land a Special Move.`;
      chips = [b.special1, b.special2];
      detail = 'LAND ANY SPECIAL HIT';
      break;
    case 'parry':
      instruction = `Tap TOWARD (${b.forward}) right before impact to trigger a Perfect Parry.`;
      chips = ['TAP → ON HIT'];
      detail = session.dummyTelegraphFrames > 0 ? 'INCOMING! TAP → NOW' : 'TIME YOUR FORWARD TAP';
      break;
    case 'super':
      instruction = isTouch
        ? 'Your Super Meter is full! Tap the glowing SUPER button to land your Super Move.'
        : `Your Super Meter is full! Press ${b.super} to land your Super Move.`;
      chips = [b.super];
      detail = '100% METER READY';
      break;
    case 'basicCombo':
      instruction = isTouch
        ? `Tap Light into Heavy into a Special: ${b.light} > ${b.heavy} > ${b.special1}.`
        : `Chain Light into Heavy into a Special: ${b.light} > ${b.heavy} > ${b.special1}.`;
      chips = [b.light, b.heavy, b.special1];
      detail = `LIGHT ${session.comboStage >= 1 ? 'OK' : '...'} · HEAVY ${session.comboStage >= 2 ? 'OK' : '...'} · SPECIAL ...`;
      break;
    case 'specialCancel':
      instruction = isTouch
        ? `Tap ${b.special1} right as ${b.heavy} or ${b.light} connects to cancel recovery into a Special.`
        : `Press ${b.special1} right as ${b.heavy} or ${b.light} connects to cancel recovery into a Special.`;
      chips = [b.heavy, '>', b.special1];
      detail = session.specialCancelArmed
        ? 'CANCEL TRIGGERED! CONNECTING...'
        : 'CANCEL ANY NORMAL ON HIT';
      break;
    case 'exMove':
      instruction = isTouch
        ? `Hits build Super Meter. Spend 50% Meter by tapping ${b.ex} together for a powered EX Special.`
        : `Hits build Super Meter. Spend 50% Meter with ${b.ex} + ${b.special1} (or ${b.ex}) for a powered EX Special.`;
      chips = isTouch ? [b.ex] : [`${b.ex} + ${b.special1}`];
      detail = '50% METER READY · EX COSTS 50%';
      break;
    case 'throwTech':
      instruction = isTouch
        ? `Tap ${b.throw} together right as the opponent grabs you to break the throw.`
        : `Press ${b.throw} right as the opponent grabs you to break the throw.`;
      chips = [b.throw];
      detail =
        session.dummyTelegraphFrames > 0
          ? isTouch
            ? `INCOMING GRAB! TAP ${b.throw}`
            : `INCOMING GRAB! PRESS ${b.throw}`
          : 'WAIT FOR THE GRAB';
      break;
    case 'superCombo':
      instruction = isTouch
        ? `Hit with ${b.heavy} or a Special, then tap the glowing ${b.super} button to combo into Super.`
        : `Hit with ${b.heavy} or a Special, then cancel straight into ${b.super} for a Super Combo.`;
      chips = [b.heavy, '>', b.super];
      detail =
        session.rawSuperWarningFrames > 0
          ? 'HIT A NORMAL OR SPECIAL FIRST'
          : session.comboHadNonSuperStarter
            ? 'COMBO STARTED! CANCEL INTO SUPER'
            : '100% METER · CANCEL INTO SUPER';
      break;
  }

  return {
    track: session.track,
    trackLabel: session.track === 'advanced' ? 'ADVANCED' : 'BASICS',
    otherTrack: session.track === 'advanced' ? 'basics' : 'advanced',
    stepId: step.id,
    stepIndex: session.stepIndex,
    totalSteps: steps.length,
    phase: session.phase,
    title: step.title,
    instruction,
    chips,
    detail,
    incomingCue: session.phase === 'active' && session.dummyTelegraphFrames > 0,
    feedbackText: session.feedbackText,
    steps: steps.map((s, idx) => ({
      id: s.id,
      label: s.shortLabel,
      status:
        session.phase === 'complete' || idx < session.stepIndex
          ? 'done'
          : idx === session.stepIndex
            ? 'active'
            : 'pending',
    })),
  };
}
