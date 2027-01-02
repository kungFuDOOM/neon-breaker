import { getFighterDef } from './fighters';
import {
  createEmptyInput,
  EX_FOLLOWUP_METER_COST,
  EX_METER_COST,
  GameState,
  InputState,
  MAX_SUPER_METER,
  PlayerIndex,
} from './types';

export type AiDifficulty = 'easy' | 'normal' | 'hard';

type AiIntent =
  | 'idle'
  | 'approach'
  | 'retreat'
  | 'blockStand'
  | 'blockCrouch'
  | 'jumpForward'
  | 'crouch';

type QueuedAction =
  | 'light'
  | 'heavy'
  | 'kick'
  | 'crouchHeavy'
  | 'sweep'
  | 'throw'
  | 'special1'
  | 'special2'
  | 'exSpecial1'
  | 'exSpecial2'
  | 'super';

export interface AiState {
  difficulty: AiDifficulty;
  rngState: number;
  intent: AiIntent;
  intentFrames: number;
  decisionCooldown: number;
  projectileCooldown: number;
  antiAirCooldown: number;
  dashCooldown: number;
  throwCooldown: number;
  parryCooldown: number;
  /** Tracks how many frames the opponent has been airborne so reactions feel human. */
  opponentAirFrames: number;
  /** Tracks how many frames an incoming threat has been visible before blocking. */
  threatFrames: number;
  queuedButton: QueuedAction | null;
  queuedDelay: number;
  /** Multi-frame tap sequence for crisp forward/backward dashes. */
  dashSequence: Array<'forward' | 'backward' | 'none'>;
  /** True once the CPU has rolled its single throw tech check for the current grab. */
  throwTechRolled: boolean;
  /** True when the single roll succeeded and the throwBtn rising edge is pending. */
  throwTechPending: boolean;
}

interface DifficultyTuning {
  reactionIntervalMin: number;
  reactionIntervalMax: number;
  blockChance: number;
  parryChance: number;
  antiAirChance: number;
  antiAirMinAirFrames: number;
  cancelComboChance: number;
  exUseChance: number;
  throwChance: number;
  throwTechChance: number;
  dashChance: number;
  superUseChance: number;
  aggression: number;
}

const TUNING: Record<AiDifficulty, DifficultyTuning> = {
  easy: {
    reactionIntervalMin: 14,
    reactionIntervalMax: 24,
    blockChance: 0.3,
    parryChance: 0,
    antiAirChance: 0.25,
    antiAirMinAirFrames: 10,
    cancelComboChance: 0.25,
    exUseChance: 0.05,
    throwChance: 0.1,
    throwTechChance: 0.1,
    dashChance: 0.14,
    superUseChance: 0.35,
    aggression: 0.45,
  },
  normal: {
    reactionIntervalMin: 8,
    reactionIntervalMax: 15,
    blockChance: 0.52,
    parryChance: 0.04,
    antiAirChance: 0.55,
    antiAirMinAirFrames: 7,
    cancelComboChance: 0.58,
    exUseChance: 0.38,
    throwChance: 0.22,
    throwTechChance: 0.3,
    dashChance: 0.28,
    superUseChance: 0.65,
    aggression: 0.65,
  },
  hard: {
    reactionIntervalMin: 5,
    reactionIntervalMax: 10,
    blockChance: 0.72,
    parryChance: 0.24,
    antiAirChance: 0.76,
    antiAirMinAirFrames: 5,
    cancelComboChance: 0.82,
    exUseChance: 0.58,
    throwChance: 0.3,
    throwTechChance: 0.55,
    dashChance: 0.38,
    superUseChance: 0.85,
    aggression: 0.8,
  },
};

export function createAiState(
  difficulty: AiDifficulty = 'normal',
  seed = 0x51a7c0de,
): AiState {
  return {
    difficulty,
    rngState: seed >>> 0 || 1,
    intent: 'idle',
    intentFrames: 0,
    decisionCooldown: 10,
    projectileCooldown: 0,
    antiAirCooldown: 0,
    dashCooldown: 0,
    throwCooldown: 0,
    parryCooldown: 0,
    opponentAirFrames: 0,
    threatFrames: 0,
    queuedButton: null,
    queuedDelay: 0,
    dashSequence: [],
    throwTechRolled: false,
    throwTechPending: false,
  };
}

/** Deterministic xorshift32 returning [0, 1). */
function nextRand(ai: AiState): number {
  let x = ai.rngState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  ai.rngState = x >>> 0 || 1;
  return (ai.rngState & 0x7fffffff) / 0x80000000;
}

function randRangeInt(ai: AiState, min: number, max: number): number {
  return min + Math.floor(nextRand(ai) * (max - min + 1));
}

function applyDirection(
  input: InputState,
  facing: 1 | -1,
  toward: 'forward' | 'backward' | 'none',
): void {
  if (toward === 'forward') {
    if (facing === 1) input.right = true;
    else input.left = true;
  } else if (toward === 'backward') {
    if (facing === 1) input.left = true;
    else input.right = true;
  }
}

function applyQueuedAction(input: InputState, action: QueuedAction): void {
  switch (action) {
    case 'crouchHeavy':
      input.down = true;
      input.heavy = true;
      break;
    case 'sweep':
      input.down = true;
      input.kick = true;
      break;
    case 'throw':
      input.throwBtn = true;
      break;
    case 'exSpecial1':
      input.exBtn = true;
      input.special1 = true;
      break;
    case 'exSpecial2':
      input.exBtn = true;
      input.special2 = true;
      break;
    default:
      input[action] = true;
      break;
  }
}

function hasApproachingProjectile(state: GameState, playerIndex: PlayerIndex): boolean {
  const self = state.fighters[playerIndex];
  for (const p of state.projectiles) {
    if (!p.active || p.owner === playerIndex || p.isTrap) continue;
    const dx = self.x - p.x;
    const movingToward = (dx > 0 && p.vx > 0) || (dx < 0 && p.vx < 0);
    if (movingToward && Math.abs(dx) < 250) {
      return true;
    }
  }
  return false;
}

/**
 * Computes a fair, human-paced InputState for the CPU fighter using only
 * observable game state (never inspecting the opponent's live input).
 */
export function computeAiInput(
  state: GameState,
  playerIndex: PlayerIndex,
  ai: AiState,
): InputState {
  const input = createEmptyInput();
  if (state.phase !== 'fighting') {
    ai.throwTechRolled = false;
    ai.throwTechPending = false;
    return input;
  }

  const self = state.fighters[playerIndex];
  const opp = state.fighters[1 - playerIndex];

  // Training mode dummy behavior: passive by default, or auto-guard when configured.
  if (state.mode === 'training') {
    const guardMode = state.trainingConfig.dummyGuard;
    const shouldGuard =
      guardMode === 'always' ||
      (guardMode === 'afterFirstHit' && self.trainingGuardActive);
    if (shouldGuard) {
      applyDirection(input, self.facing, 'backward');
      let shouldCrouchBlock = false;
      if (opp.state === 'attack' && opp.currentMove) {
        const oppMoveDef = getFighterDef(opp.fighterId).moves[opp.currentMove];
        if (oppMoveDef?.hitHeight === 'low') {
          shouldCrouchBlock = true;
        }
      }
      if (!shouldCrouchBlock) {
        for (const p of state.projectiles) {
          if (!p.active || p.owner === playerIndex || p.hitHeight !== 'low') continue;
          const dx = self.x - p.x;
          const approaching =
            p.vx === 0 ? Math.abs(dx) <= 180 : Math.sign(p.vx) === Math.sign(dx) && Math.abs(dx) <= 320;
          if (approaching) {
            shouldCrouchBlock = true;
            break;
          }
        }
      }
      if (shouldCrouchBlock) {
        input.down = true;
      }
    }
    return input;
  }

  const tuning = TUNING[ai.difficulty];
  const selfDef = getFighterDef(self.fighterId);
  const isPower = selfDef.archetype === 'POWER';
  const isRushdown = selfDef.archetype === 'RUSHDOWN';
  const isDuelist = selfDef.archetype === 'DUELIST';
  const isNinja = selfDef.archetype === 'NINJA';
  const isMuayThai = selfDef.archetype === 'MUAY THAI';
  const isBoss = selfDef.archetype === 'BOSS';
  const isGrappler = selfDef.archetype === 'GRAPPLER';
  const isPoke = selfDef.archetype === 'POKE';
  const isStriker = selfDef.archetype === 'STRIKER';

  if (self.state === 'ko' || self.state === 'victory') {
    ai.throwTechRolled = false;
    ai.throwTechPending = false;
    return input;
  }

  if (ai.projectileCooldown > 0) ai.projectileCooldown -= 1;
  if (ai.antiAirCooldown > 0) ai.antiAirCooldown -= 1;
  if (ai.dashCooldown > 0) ai.dashCooldown -= 1;
  if (ai.throwCooldown > 0) ai.throwCooldown -= 1;
  if (ai.parryCooldown > 0) ai.parryCooldown -= 1;
  if (ai.decisionCooldown > 0) ai.decisionCooldown -= 1;
  if (ai.intentFrames > 0) ai.intentFrames -= 1;

  // Throw tech defense: roll once per grab using per-difficulty tech chance.
  if (self.state === 'thrown') {
    ai.dashSequence = [];
    ai.queuedButton = null;
    if (self.throwTechWindowFrames > 0) {
      if (!ai.throwTechRolled) {
        ai.throwTechRolled = true;
        ai.throwTechPending =
          tuning.throwTechChance > 0 && nextRand(ai) < tuning.throwTechChance;
      }
      if (ai.throwTechPending && !self.prevInput.throwBtn) {
        ai.throwTechPending = false;
        input.throwBtn = true;
      }
    }
    return input;
  }
  ai.throwTechRolled = false;
  ai.throwTechPending = false;

  // Continue an in-progress double-tap dash sequence.
  if (ai.dashSequence.length > 0) {
    const step = ai.dashSequence.shift()!;
    applyDirection(input, self.facing, step);
    return input;
  }

  const dist = Math.abs(opp.x - self.x);
  const incomingProj = hasApproachingProjectile(state, playerIndex);
  const oppAttackingClose = opp.state === 'attack' && dist < 175;
  let oppWhiffingRecovery = false;
  if (opp.state === 'attack' && opp.currentMove && !opp.moveConnected) {
    const oppMove = getFighterDef(opp.fighterId).moves[opp.currentMove];
    if (opp.moveFrame >= oppMove.startup + oppMove.active) {
      oppWhiffingRecovery = true;
    }
  }

  if (!opp.grounded) {
    ai.opponentAirFrames += 1;
  } else {
    ai.opponentAirFrames = 0;
  }

  if (incomingProj || oppAttackingClose) {
    ai.threatFrames += 1;
  } else {
    ai.threatFrames = 0;
  }

  // Execute a queued button press when its delay reaches 0 (ensuring clean rising edge).
  if (ai.queuedButton) {
    if (ai.queuedDelay > 0) {
      ai.queuedDelay -= 1;
    } else {
      const btn = ai.queuedButton;
      ai.queuedButton = null;
      applyQueuedAction(input, btn);
      return input;
    }
  }

  // Hit-confirm combo cancel: when our normal/special lands, chain strings, Jump-Cancel Air Rave,
  // Special-to-Special, EX Follow-up (25 meter), EX Special (50 meter), or Super (100 meter).
  if (
    self.state === 'attack' &&
    self.moveHitLanded &&
    self.currentMove &&
    state.hitstopFrames === 0 &&
    ai.decisionCooldown <= 3
  ) {
    // 1. Air Rave chain when airborne: airLight -> airKick -> airHeavy -> airSpecial1 / airSpecial2
    if (!self.grounded) {
      if (self.currentMove === 'airLight') {
        input.kick = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (self.currentMove === 'airKick') {
        input.heavy = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (self.currentMove === 'airHeavy') {
        if (nextRand(ai) < 0.5) {
          input.special1 = true;
        } else {
          input.special2 = true;
        }
        ai.decisionCooldown = 6;
        return input;
      }
      if (
        (self.currentMove === 'airSpecial1' || self.currentMove === 'airSpecial2') &&
        self.superMeter >= EX_FOLLOWUP_METER_COST &&
        nextRand(ai) < tuning.exUseChance * 0.55
      ) {
        input.exBtn = true;
        ai.decisionCooldown = 12;
        return input;
      }
    }

    // 2. Grounded Special-to-Special Rekka / EX Follow-up / Super Cancel
    if (
      self.grounded &&
      (self.currentMove === 'special1' ||
        self.currentMove === 'special2' ||
        self.currentMove === 'specialFwd' ||
        self.currentMove === 'specialDown')
    ) {
      if (
        self.superMeter >= MAX_SUPER_METER &&
        dist < (isBoss ? 300 : 210) &&
        nextRand(ai) < tuning.superUseChance
      ) {
        input.super = true;
        ai.decisionCooldown = randRangeInt(ai, 14, 22);
        return input;
      }
      if (
        self.superMeter >= EX_FOLLOWUP_METER_COST &&
        dist < 155 &&
        nextRand(ai) < tuning.exUseChance * 0.6
      ) {
        input.exBtn = true;
        ai.decisionCooldown = randRangeInt(ai, 12, 18);
        return input;
      }
      if (self.specialCancelsUsed < 1 && dist < 155 && nextRand(ai) < tuning.cancelComboChance * 0.65) {
        if (self.currentMove === 'special2') {
          applyDirection(input, self.facing, 'forward');
          input.special1 = true;
        } else {
          input.special2 = true;
        }
        ai.decisionCooldown = randRangeInt(ai, 10, 16);
        return input;
      }
    }

    // 3. Grounded Normal chains (X -> X -> X, A -> A -> Y, Down+Y -> Jump Cancel, Specials)
    if (
      self.grounded &&
      (self.currentMove === 'light' ||
        self.currentMove === 'light2' ||
        self.currentMove === 'light3' ||
        self.currentMove === 'crouchLight' ||
        self.currentMove === 'heavy' ||
        self.currentMove === 'kick' ||
        self.currentMove === 'kick2' ||
        self.currentMove === 'forwardKick' ||
        self.currentMove === 'crouchHeavy')
    ) {
      if (
        self.superMeter >= MAX_SUPER_METER &&
        dist < (isBoss ? 300 : isStriker ? 240 : isMuayThai ? 220 : 190) &&
        nextRand(ai) < tuning.superUseChance
      ) {
        input.super = true;
        ai.decisionCooldown = randRangeInt(ai, 14, 22);
        return input;
      }
      if (
        self.currentMove === 'crouchHeavy' &&
        dist < 155 &&
        nextRand(ai) < tuning.cancelComboChance * 0.62
      ) {
        // Jump-Cancel Down+Y launcher into Air Rave!
        input.up = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (
        (self.currentMove === 'light' || self.currentMove === 'light2') &&
        dist < 130 &&
        nextRand(ai) < tuning.cancelComboChance * 0.55
      ) {
        input.light = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (self.currentMove === 'kick' && dist < 140 && nextRand(ai) < tuning.cancelComboChance * 0.5) {
        input.kick = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (self.currentMove === 'kick2' && dist < 145 && nextRand(ai) < tuning.cancelComboChance * 0.7) {
        input.heavy = true;
        ai.decisionCooldown = 3;
        return input;
      }
      if (
        self.currentMove === 'heavy' &&
        dist < 135 &&
        nextRand(ai) < tuning.cancelComboChance * 0.45
      ) {
        // Chain Heavy into Down + Y air-pop launcher for anime juggle follow-ups!
        input.down = true;
        input.heavy = true;
        ai.decisionCooldown = 2;
        return input;
      }
      if (nextRand(ai) < tuning.cancelComboChance) {
        const useEx =
          self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance;
        if (isDuelist) {
          // Heavier normals leave enough hitstun for the slower blink cut; lights take the slash.
          const longHitstun = self.currentMove !== 'light' && self.currentMove !== 'crouchLight';
          if (useEx) {
            input.exBtn = true;
          }
          if (longHitstun && nextRand(ai) < 0.35) {
            input.special2 = true;
          } else {
            input.special1 = true;
          }
        } else if (isNinja) {
          if (useEx) {
            input.exBtn = true;
          }
          if (nextRand(ai) < 0.65) {
            input.special2 = true;
          } else {
            input.special1 = true;
          }
          ai.projectileCooldown = 32;
        } else if (isMuayThai) {
          if (useEx) {
            input.exBtn = true;
          }
          if (dist < 130 && nextRand(ai) < 0.62) {
            input.special2 = true;
          } else {
            input.special1 = true;
          }
        } else if (isBoss) {
          if (useEx) {
            input.exBtn = true;
          }
          if (dist < 215 && nextRand(ai) < 0.68) {
            input.special2 = true;
          } else {
            input.special1 = true;
            ai.projectileCooldown = 44;
          }
        } else if (isGrappler) {
          if (useEx) {
            input.exBtn = true;
          }
          if (dist < 160 && nextRand(ai) < 0.78) {
            input.special2 = true;
          } else {
            input.special1 = true;
            ai.projectileCooldown = 48;
          }
        } else if (isPoke) {
          if (useEx) {
            input.exBtn = true;
          }
          if (dist < 120 && nextRand(ai) < 0.55) {
            input.special2 = true;
          } else {
            input.special1 = true;
            ai.projectileCooldown = 36;
          }
        } else if (isStriker) {
          if (useEx) {
            input.exBtn = true;
          }
          if (dist < 185 && nextRand(ai) < 0.7) {
            input.special2 = true;
          } else if (!useEx && dist < 170 && nextRand(ai) < 0.45) {
            applyDirection(input, self.facing, 'forward');
            input.special1 = true;
          } else {
            input.special1 = true;
            ai.projectileCooldown = 38;
          }
        } else if (dist < 130 && nextRand(ai) < (isPower ? 0.72 : 0.55)) {
          if (useEx) {
            input.exBtn = true;
          }
          input.special2 = true;
        } else if (!useEx && dist < 160 && nextRand(ai) < 0.35) {
          // Use Forward+B rush special variant
          applyDirection(input, self.facing, 'forward');
          input.special1 = true;
        } else {
          if (useEx) {
            input.exBtn = true;
          }
          input.special1 = true;
          ai.projectileCooldown = 40;
        }
        ai.decisionCooldown = randRangeInt(ai, 14, 22);
        return input;
      }
      ai.decisionCooldown = 12;
    }
  }

  // Punish opportunity after a successful Perfect Parry!
  const parryPunishRange = isBoss ? 165 : isMuayThai ? 155 : 135;
  if (self.state === 'parry' && self.stateFrame >= 3 && dist < parryPunishRange) {
    if (self.superMeter >= MAX_SUPER_METER && (isMuayThai || isBoss) && nextRand(ai) < tuning.superUseChance) {
      input.super = true;
    } else if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance) {
      input.exBtn = true;
      if (isMuayThai) {
        input.special1 = true;
      } else {
        input.special2 = true;
      }
    } else {
      input.heavy = true;
    }
    ai.decisionCooldown = 12;
    return input;
  }

  // Air attack during our own jump-in or jump-cancel chase.
  if (!self.grounded && self.state === 'jump' && dist < 140) {
    if (!opp.grounded && opp.state === 'hitstun' && self.stateFrame >= 4) {
      input.light = true;
      return input;
    }
    if (self.vy > -3 && nextRand(ai) < 0.35) {
      input.kick = true;
      return input;
    }
  }

  // Keep holding block if already in blockstun.
  if (self.state === 'blockStand') {
    applyDirection(input, self.facing, 'backward');
    return input;
  }
  if (self.state === 'blockCrouch') {
    applyDirection(input, self.facing, 'backward');
    input.down = true;
    return input;
  }

  // Master-level occasional Perfect Parry reaction against incoming strike/projectile.
  if (
    ai.difficulty === 'hard' &&
    ai.parryCooldown <= 0 &&
    self.grounded &&
    self.state === 'idle' &&
    ai.threatFrames >= 1 &&
    ai.threatFrames <= 4 &&
    nextRand(ai) < tuning.parryChance
  ) {
    ai.parryCooldown = randRangeInt(ai, 26, 44);
    ai.intent = 'idle';
    ai.intentFrames = 0;
    applyDirection(input, self.facing, 'forward');
    return input;
  }

  // Periodic decision making (human-like reaction cadence, never frame-perfect input reading).
  if (
    ai.decisionCooldown <= 0 &&
    self.grounded &&
    self.state !== 'attack' &&
    self.state !== 'dashForward' &&
    self.state !== 'dashBackward' &&
    self.state !== 'throwAttempt'
  ) {
    ai.decisionCooldown = randRangeInt(
      ai,
      tuning.reactionIntervalMin,
      tuning.reactionIntervalMax,
    );

    // 1. Anti-air reaction when opponent jumps in after visible air frames.
    if (
      !opp.grounded &&
      ai.opponentAirFrames >= tuning.antiAirMinAirFrames &&
      dist < 165 &&
      ai.antiAirCooldown <= 0
    ) {
      if (nextRand(ai) < tuning.antiAirChance) {
        ai.antiAirCooldown = 36;
        ai.intent = 'idle';
        ai.intentFrames = 0;
        if (isDuelist) {
          // Nyx stands her ground: Pulse Lift launcher, or Vector Kick when it is further out.
          if (dist < 135 || nextRand(ai) < 0.4) {
            input.down = true;
            input.heavy = true;
          } else {
            input.kick = true;
          }
          return input;
        }
        if (isNinja) {
          // Kage blinks behind jumping opponents or challenges with Crescent Dive Kick.
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
            input.exBtn = true;
          }
          if (nextRand(ai) < 0.55) {
            input.special1 = true;
          } else {
            input.special2 = true;
          }
          return input;
        }
        if (isMuayThai) {
          // Raja anti-airs with flying Tiger Knee Crush / EX Tiger Knee or long Teep Roundhouse!
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.65) {
            input.exBtn = true;
            input.special1 = true;
          } else if (nextRand(ai) < 0.6) {
            input.special1 = true;
          } else {
            input.kick = true;
          }
          return input;
        }
        if (isBoss) {
          // Kurogane cleaves jump-ins with massive overhead Odachi or invulnerable EX Void Iaijutsu!
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.6) {
            input.exBtn = true;
            input.special2 = true;
          } else {
            input.heavy = true;
          }
          return input;
        }
        if (isPoke) {
          // Hana anti-airs jump-ins with Glacier Pirouette / EX Aurora Spiral or long Lotus High Kick.
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.6) {
            input.exBtn = true;
            input.special2 = true;
          } else if (nextRand(ai) < 0.65) {
            input.special2 = true;
          } else {
            input.kick = true;
          }
          return input;
        }
        if (isStriker) {
          // Rexx intercepts jump-ins with EX Sunflare Riser or quick upward slash.
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.65) {
            input.exBtn = true;
            input.special2 = true;
          } else {
            input.down = true;
            input.heavy = true;
          }
          return input;
        }
        if (isGrappler) {
          // Volt challenges jump-ins with Tesla Upper or armored Storm Breaker.
          if (nextRand(ai) < 0.58) {
            input.down = true;
            input.heavy = true;
          } else {
            input.special2 = true;
          }
          return input;
        }
        if (
          self.superMeter >= EX_METER_COST &&
          nextRand(ai) < tuning.exUseChance * 0.6
        ) {
          input.exBtn = true;
        }
        input.special2 = true;
        return input;
      }
    }

    // 2. Defensive reaction to visible attack or approaching projectile.
    if (ai.threatFrames >= 3) {
      if (
        isNinja &&
        incomingProj &&
        dist > 105 &&
        ai.projectileCooldown <= 0 &&
        nextRand(ai) < 0.62 * tuning.aggression
      ) {
        // Kage punishes projectiles with Shadow Blink teleport behind or Crescent Dive Kick over!
        if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.65) {
          input.exBtn = true;
        }
        if (nextRand(ai) < 0.55) {
          input.special1 = true;
        } else {
          input.special2 = true;
        }
        ai.projectileCooldown = randRangeInt(ai, 32, 50);
        return input;
      } else if (incomingProj && dist > 180 && nextRand(ai) < 0.28) {
        ai.intent = 'jumpForward';
        ai.intentFrames = 6;
      } else if (
        (isPower || isGrappler) &&
        dist < 195 &&
        dist > 85 &&
        oppAttackingClose &&
        nextRand(ai) < (isGrappler ? 0.34 : 0.28)
      ) {
        // Gaius / Volt power through mid-range pokes with armored specials!
        if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance) {
          input.exBtn = true;
        }
        input.special2 = true;
        return input;
      } else if (
        isMuayThai &&
        self.superMeter >= EX_METER_COST &&
        dist < 200 &&
        dist > 85 &&
        oppAttackingClose &&
        nextRand(ai) < tuning.exUseChance * 0.55
      ) {
        // Raja powers through mid-range pokes with armored EX Tiger Knee!
        input.exBtn = true;
        input.special1 = true;
        return input;
      } else if (
        isBoss &&
        self.superMeter >= EX_METER_COST &&
        (oppAttackingClose || incomingProj) &&
        nextRand(ai) < tuning.exUseChance * 0.48
      ) {
        // Kurogane counters pressure with armored EX Crimson Horizon or invulnerable EX Void Iaijutsu!
        input.exBtn = true;
        if (dist < 220 && nextRand(ai) < 0.58) {
          input.special2 = true;
        } else {
          input.special1 = true;
          ai.projectileCooldown = 48;
        }
        return input;
      } else if (
        ai.dashCooldown <= 0 &&
        oppAttackingClose &&
        dist < 110 &&
        nextRand(ai) < tuning.dashChance * (isPoke ? 0.85 : 0.45)
      ) {
        // Backdash to evade pressure with strike invulnerability.
        ai.dashCooldown = 38;
        ai.dashSequence = ['none', 'backward', 'none', 'backward'];
        return input;
      } else if (nextRand(ai) < tuning.blockChance) {
        const oppMoveDef =
          opp.state === 'attack' && opp.currentMove
            ? getFighterDef(opp.fighterId).moves[opp.currentMove]
            : null;
        const oppDoingLow = oppMoveDef?.hitHeight === 'low';
        const oppOverhead = !opp.grounded || oppMoveDef?.hitHeight === 'overhead';
        if (oppOverhead) {
          ai.intent = 'blockStand';
        } else if (oppDoingLow && nextRand(ai) < 0.7) {
          ai.intent = 'blockCrouch';
        } else {
          ai.intent = nextRand(ai) < 0.55 ? 'blockStand' : 'blockCrouch';
        }
        ai.intentFrames = randRangeInt(ai, 12, 22);
      }
    }

    // 2.5. Dedicated whiff-punish reactions for RAJA (Muay Thai) and KUROGANE (Boss).
    if (oppWhiffingRecovery && ai.intentFrames <= 0) {
      if (isMuayThai && dist < 245 && nextRand(ai) < 0.58 * tuning.aggression) {
        if (self.superMeter >= MAX_SUPER_METER && nextRand(ai) < tuning.superUseChance * 0.72) {
          input.super = true;
          ai.decisionCooldown = 26;
          return input;
        }
        if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.7) {
          input.exBtn = true;
          input.special1 = true;
          return input;
        }
        if (dist > 145) {
          input.special1 = true;
        } else {
          input.kick = true;
        }
        return input;
      }
      if (isBoss && dist < 245 && nextRand(ai) < 0.62 * tuning.aggression) {
        if (self.superMeter >= MAX_SUPER_METER && nextRand(ai) < tuning.superUseChance * 0.75) {
          input.super = true;
          ai.decisionCooldown = 28;
          return input;
        }
        if (dist > 185) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
            input.exBtn = true;
          }
          input.special2 = true;
        } else if (nextRand(ai) < 0.58) {
          input.heavy = true;
        } else {
          input.kick = true;
        }
        return input;
      }
      if (isPoke && dist >= 135 && dist <= 255 && nextRand(ai) < 0.62 * tuning.aggression) {
        if (self.superMeter >= MAX_SUPER_METER && nextRand(ai) < tuning.superUseChance * 0.7) {
          input.super = true;
          ai.decisionCooldown = 26;
          return input;
        }
        if (dist > 195) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
            input.exBtn = true;
          }
          input.special1 = true;
          ai.projectileCooldown = 36;
        } else {
          const r = nextRand(ai);
          if (r < 0.45) {
            input.heavy = true;
          } else if (r < 0.78) {
            input.kick = true;
          } else {
            input.down = true;
            input.kick = true;
          }
        }
        return input;
      }
      if (isStriker && dist < 235 && nextRand(ai) < 0.56 * tuning.aggression) {
        if (self.superMeter >= MAX_SUPER_METER && nextRand(ai) < tuning.superUseChance * 0.7) {
          input.super = true;
          ai.decisionCooldown = 26;
          return input;
        }
        if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.6) {
          input.exBtn = true;
        }
        input.special2 = true;
        return input;
      }
      if (isDuelist && dist < 235 && nextRand(ai) < 0.5 * tuning.aggression) {
        if (self.superMeter >= MAX_SUPER_METER && nextRand(ai) < tuning.superUseChance * 0.6) {
          input.super = true;
          ai.decisionCooldown = 26;
          return input;
        }
        if (dist > 165) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
            input.exBtn = true;
          }
          input.special1 = true;
        } else {
          input.heavy = true;
        }
        return input;
      }
    }

    // 3. Super punish / burst when meter is full and opponent is grounded in range.
    const superRange = isBoss
      ? 330
      : isNinja
        ? 360
        : isMuayThai || isStriker || isPoke
          ? 270
          : 220;
    if (
      ai.intentFrames <= 0 &&
      self.superMeter >= MAX_SUPER_METER &&
      opp.grounded &&
      dist < superRange &&
      nextRand(ai) < tuning.superUseChance * (isBoss ? 0.54 : 0.48)
    ) {
      input.super = true;
      ai.decisionCooldown = 28;
      return input;
    }

    // 4. Neutral footsies, spacing, dashes, throws, EX specials, and offense by distance band.
    if (ai.intentFrames <= 0) {
      const roll = nextRand(ai);

      if (dist > 260) {
        // Far range behavior tailored per archetype
        if (isDuelist) {
          // NYX Duelist: no ranged tools, so she walks and dashes into slash range. The blink is an
          // occasional surprise from just outside it, and she never backs off from out here.
          if (ai.projectileCooldown <= 0 && dist < 330 && roll < 0.2 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.4) {
              input.exBtn = true;
            }
            input.special2 = true;
            ai.projectileCooldown = randRangeInt(ai, 70, 110);
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.55) {
            ai.dashCooldown = randRangeInt(ai, 28, 46);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.92) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          } else {
            ai.intent = 'jumpForward';
            ai.intentFrames = 5;
          }
        } else if (isNinja) {
          // KAGE Ninja: closes distance instantly with Shadow Blink, Crescent Dive Kick, or dash!
          if (ai.projectileCooldown <= 0 && roll < 0.36 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 42, 68);
            return input;
          } else if (roll < 0.54 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.78) {
            ai.dashCooldown = randRangeInt(ai, 24, 42);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          }
        } else if (isMuayThai) {
          // RAJA Muay Thai: closes space fast with Tiger Knee Crush, forward dash, or stalking pressure!
          if (roll < 0.34 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
              input.exBtn = true;
            }
            input.special1 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.64) {
            ai.dashCooldown = randRangeInt(ai, 26, 44);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.9) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          } else {
            ai.intent = 'jumpForward';
            ai.intentFrames = 5;
          }
        } else if (isBoss) {
          // KUROGANE Boss: imposes dominance at long range with Crimson Crescent waves & Iaijutsu Dimension Slash!
          if (ai.projectileCooldown <= 0 && roll < 0.48 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 44, 72);
            return input;
          } else if (roll < 0.64 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (roll < 0.88) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 16, 28);
          } else {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 10, 16);
          }
        } else if (isGrappler) {
          // VOLT Grappler: closes distance aggressively with forward dash, armored Storm Breaker, and occasional Voltaic Pulse.
          if (ai.dashCooldown <= 0 && roll < 0.42) {
            ai.dashCooldown = randRangeInt(ai, 26, 44);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.6 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.projectileCooldown <= 0 && roll < 0.72 * tuning.aggression) {
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 62, 94);
            return input;
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 18, 30);
          }
        } else if (isPoke) {
          // HANA Poke: harasses from far range with Ice Lance while stepping into optimal spear distance.
          if (ai.projectileCooldown <= 0 && roll < 0.5 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 36, 62);
            return input;
          } else if (roll < 0.84) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          } else {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 10, 16);
          }
        } else if (isStriker) {
          // REXX Striker: fires Solar Crescent to cover approach, then rushes in with dash or Crimson Draw Dash.
          if (ai.projectileCooldown <= 0 && roll < 0.36 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 44, 70);
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.68) {
            ai.dashCooldown = randRangeInt(ai, 24, 40);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.82 * tuning.aggression) {
            input.special2 = true;
            return input;
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          }
        } else if (ai.projectileCooldown <= 0 && roll < 0.34 * tuning.aggression) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
            input.exBtn = true;
          }
          input.special1 = true;
          ai.projectileCooldown = randRangeInt(ai, 52, 84);
          return input;
        } else if (
          ai.dashCooldown <= 0 &&
          roll < (isRushdown ? 0.62 : 0.5)
        ) {
          ai.dashCooldown = randRangeInt(ai, 32, 52);
          ai.dashSequence = ['none', 'forward', 'none', 'forward'];
          return input;
        } else if (roll < 0.85) {
          ai.intent = 'approach';
          ai.intentFrames = randRangeInt(ai, 16, 30);
        } else {
          ai.intent = 'jumpForward';
          ai.intentFrames = 5;
        }
      } else if (dist > 125) {
        // Mid footsie range
        if (isDuelist) {
          // NYX Duelist: footsies with Pulse Lance, Vector Kick and sweep, a crescent at its tip
          // range, a rare blink, and steady forward pressure with only a small spacing step back.
          if (dist < 200 && roll < 0.42 * tuning.aggression) {
            const pokeRoll = nextRand(ai);
            ai.queuedButton = pokeRoll < 0.46 ? 'heavy' : pokeRoll < 0.76 ? 'kick' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (ai.projectileCooldown <= 0 && dist > 150 && dist < 235 && roll < 0.64 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.45) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 48, 78);
            return input;
          } else if (ai.projectileCooldown <= 0 && roll < 0.74 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.4) {
              input.exBtn = true;
            }
            input.special2 = true;
            ai.projectileCooldown = randRangeInt(ai, 70, 110);
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.7) {
            ai.dashCooldown = randRangeInt(ai, 28, 46);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.93) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 8, 16);
          } else {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 5, 9);
          }
        } else if (isNinja) {
          // KAGE mixes Shadow Blink cross-ups, Crescent Dive Kick, fast dashes, and sweeps!
          if (ai.projectileCooldown <= 0 && roll < 0.28 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 42, 68);
            return input;
          } else if (roll < 0.48 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.68) {
            ai.dashCooldown = randRangeInt(ai, 24, 40);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.82) {
            ai.queuedButton = nextRand(ai) < 0.5 ? 'sweep' : 'heavy';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 10, 18);
          }
        } else if (isMuayThai) {
          // RAJA Muay Thai: mid-range spacing king with long Teep Roundhouse, Low Shin Sweep & Tiger Knee pressure!
          if (roll < 0.28 * tuning.aggression) {
            ai.queuedButton = nextRand(ai) < 0.62 ? 'kick' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (roll < 0.52 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.6) {
              input.exBtn = true;
            }
            input.special1 = true;
            return input;
          } else if (dist < 175 && roll < 0.66 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.78) {
            ai.dashCooldown = randRangeInt(ai, 28, 44);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.9) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 10, 18);
          } else {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 8, 14);
          }
        } else if (isBoss) {
          // KUROGANE Boss: controls mid-range with huge Odachi slashes, Crimson Crescent & Iaijutsu Dimension Slash!
          if (roll < 0.3 * tuning.aggression) {
            const pokeRoll = nextRand(ai);
            ai.queuedButton = pokeRoll < 0.42 ? 'kick' : pokeRoll < 0.74 ? 'heavy' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (roll < 0.5 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.58) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.projectileCooldown <= 0 && dist > 165 && roll < 0.7 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 48, 76);
            return input;
          } else if (roll < 0.84) {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 12, 22);
          } else {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 10, 18);
          }
        } else if (isGrappler) {
          // VOLT Grappler: bulldozes into grab range with armored Storm Breaker or forward dash.
          if (roll < 0.34 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.65) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.58) {
            ai.dashCooldown = randRangeInt(ai, 24, 42);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.74 * tuning.aggression) {
            ai.queuedButton = nextRand(ai) < 0.55 ? 'heavy' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (ai.projectileCooldown <= 0 && dist > 180 && roll < 0.84) {
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 60, 92);
            return input;
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 14, 24);
          }
        } else if (isPoke) {
          // HANA Poke: dominates mid-range with long naginata heavy/kick/sweep pokes and Ice Lance.
          if (roll < 0.42 * tuning.aggression) {
            const pokeRoll = nextRand(ai);
            ai.queuedButton = pokeRoll < 0.4 ? 'heavy' : pokeRoll < 0.74 ? 'kick' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (ai.projectileCooldown <= 0 && dist > 155 && roll < 0.66 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.5) {
              input.exBtn = true;
            }
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 36, 60);
            return input;
          } else if (ai.dashCooldown <= 0 && dist < 155 && roll < 0.78) {
            ai.dashCooldown = randRangeInt(ai, 32, 48);
            ai.dashSequence = ['none', 'backward', 'none', 'backward'];
            return input;
          } else if (roll < 0.9) {
            ai.intent = 'retreat';
            ai.intentFrames = randRangeInt(ai, 10, 18);
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 8, 16);
          }
        } else if (isStriker) {
          // REXX Striker: relentless mid-range dash pressure with Crimson Draw Dash and katana pokes.
          if (roll < 0.34 * tuning.aggression) {
            if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.58) {
              input.exBtn = true;
            }
            input.special2 = true;
            return input;
          } else if (ai.dashCooldown <= 0 && roll < 0.58) {
            ai.dashCooldown = randRangeInt(ai, 22, 38);
            ai.dashSequence = ['none', 'forward', 'none', 'forward'];
            return input;
          } else if (roll < 0.78 * tuning.aggression) {
            const pokeRoll = nextRand(ai);
            ai.queuedButton = pokeRoll < 0.42 ? 'kick' : pokeRoll < 0.76 ? 'heavy' : 'sweep';
            ai.queuedDelay = randRangeInt(ai, 1, 3);
          } else if (ai.projectileCooldown <= 0 && dist > 170 && roll < 0.88) {
            input.special1 = true;
            ai.projectileCooldown = randRangeInt(ai, 46, 74);
            return input;
          } else {
            ai.intent = 'approach';
            ai.intentFrames = randRangeInt(ai, 10, 18);
          }
        } else if (isPower && roll < 0.24 * tuning.aggression) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.65) {
            input.exBtn = true;
          }
          input.special2 = true;
          return input;
        } else if (roll < 0.26 * tuning.aggression) {
          ai.queuedButton = nextRand(ai) < 0.55 ? 'heavy' : 'kick';
          ai.queuedDelay = randRangeInt(ai, 1, 3);
        } else if (roll < 0.42 * tuning.aggression) {
          ai.queuedButton = 'sweep';
          ai.queuedDelay = randRangeInt(ai, 1, 3);
        } else if (
          ai.projectileCooldown <= 0 &&
          dist > 165 &&
          roll < 0.54 * tuning.aggression
        ) {
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.45) {
            input.exBtn = true;
          }
          input.special1 = true;
          ai.projectileCooldown = randRangeInt(ai, 56, 90);
          return input;
        } else if (
          ai.dashCooldown <= 0 &&
          roll < 0.66 &&
          nextRand(ai) < tuning.dashChance
        ) {
          ai.dashCooldown = randRangeInt(ai, 30, 48);
          ai.dashSequence = ['none', 'forward', 'none', 'forward'];
          return input;
        } else if (roll < 0.8) {
          ai.intent = 'approach';
          ai.intentFrames = randRangeInt(ai, 10, 20);
        } else if (roll < 0.92) {
          ai.intent = 'retreat';
          ai.intentFrames = randRangeInt(ai, 8, 16);
        } else {
          ai.intent = 'jumpForward';
          ai.intentFrames = 5;
        }
      } else {
        // Close range: throw mixups, fast jabs, heavies, low sweeps, or backdash/block.
        const oppBlocking =
          opp.state === 'blockStand' || opp.state === 'blockCrouch';
        const effectiveThrowChance =
          tuning.throwChance *
          (isGrappler
            ? 1.9
            : isPower
              ? 1.45
              : isBoss
                ? 1.3
                : isNinja || isMuayThai
                  ? 1.25
                  : 1.0) *
          (oppBlocking ? 1.65 : 1.0);
        const grabReach = isGrappler ? 106 : 88;

        if (
          dist < grabReach &&
          opp.grounded &&
          ai.throwCooldown <= 0 &&
          nextRand(ai) < effectiveThrowChance
        ) {
          ai.throwCooldown = randRangeInt(ai, isGrappler ? 32 : 42, isGrappler ? 56 : 72);
          input.throwBtn = true;
          return input;
        }

        if (isPoke && ai.dashCooldown <= 0 && roll < 0.28) {
          // Hana prefers creating space when crowded up close
          ai.dashCooldown = 34;
          ai.dashSequence = ['none', 'backward', 'none', 'backward'];
          return input;
        }

        if (roll < (isNinja || isStriker ? 0.42 : 0.34) * tuning.aggression) {
          input.light = true;
          return input;
        } else if (roll < (isNinja || isStriker ? 0.64 : 0.54) * tuning.aggression) {
          if (nextRand(ai) < 0.3) {
            input.down = true;
          }
          input.heavy = true;
          return input;
        } else if (roll < (isNinja || isStriker ? 0.78 : 0.68) * tuning.aggression) {
          input.down = true;
          input.kick = true;
          return input;
        } else if (
          (isMuayThai || isStriker) &&
          roll < 0.82 * tuning.aggression
        ) {
          // Close-range Cyclone Elbow / Crimson Draw Dash pressure!
          if (self.superMeter >= EX_METER_COST && nextRand(ai) < tuning.exUseChance * 0.55) {
            input.exBtn = true;
          }
          input.special2 = true;
          return input;
        } else if (
          isNinja &&
          ai.projectileCooldown <= 0 &&
          roll < 0.86
        ) {
          // Close-range Shadow Blink cross-up mixup!
          input.special1 = true;
          ai.projectileCooldown = randRangeInt(ai, 44, 70);
          return input;
        } else if (isDuelist && ai.projectileCooldown <= 0 && roll < 0.8 * tuning.aggression) {
          // Occasional point-blank crescent, punishable when it is blocked this close
          input.special1 = true;
          ai.projectileCooldown = randRangeInt(ai, 48, 78);
          return input;
        } else if (
          ai.dashCooldown <= 0 &&
          roll < 0.76 &&
          nextRand(ai) < tuning.dashChance * 0.5
        ) {
          ai.dashCooldown = 36;
          ai.dashSequence = ['none', 'backward', 'none', 'backward'];
          return input;
        } else if (roll < 0.86) {
          ai.intent = 'blockCrouch';
          ai.intentFrames = randRangeInt(ai, 10, 16);
        } else {
          ai.intent = 'retreat';
          ai.intentFrames = randRangeInt(ai, 10, 18);
        }
      }
    }
  }

  // Translate active movement/blocking intent into directional inputs.
  switch (ai.intent) {
    case 'approach':
      applyDirection(input, self.facing, 'forward');
      break;
    case 'retreat':
      applyDirection(input, self.facing, 'backward');
      break;
    case 'blockStand':
      applyDirection(input, self.facing, 'backward');
      break;
    case 'blockCrouch':
      applyDirection(input, self.facing, 'backward');
      input.down = true;
      break;
    case 'jumpForward':
      applyDirection(input, self.facing, 'forward');
      input.up = true;
      ai.intent = 'idle';
      ai.intentFrames = 0;
      break;
    case 'crouch':
      input.down = true;
      break;
    case 'idle':
      break;
  }

  return input;
}
