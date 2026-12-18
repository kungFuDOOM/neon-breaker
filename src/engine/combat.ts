import { getFighterDef } from './fighters';
import {
  createEmptyInput,
  Facing,
  FighterId,
  FighterState,
  FPS,
  GameState,
  GROUND_Y,
  HitHeight,
  InputState,
  KO_SLOWMO_FRAMES,
  KO_SLOWMO_RATE,
  LocalBox,
  MAX_SUPER_METER,
  MoveCategory,
  MoveDefinition,
  MoveHitWindow,
  MoveId,
  MoveStrength,
  NumpadDirection,
  PlayerIndex,
  ProjectileState,
  Rect,
  ROUND_END_FRAMES,
  ROUND_FIGHT_CALL_FRAME,
  ROUND_INTRO_FRAMES,
  ROUND_TIME_SECONDS,
  ROUNDS_TO_WIN,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
  STAGE_WIDTH,
  VfxEventType,
} from './types';

const P1_START_X = 280;
const P2_START_X = STAGE_WIDTH - 280; // 680
const MOTION_BUFFER_WINDOW = 16;
const CORNER_MARGIN = 6;
const GROUND_FRICTION = 0.8;

export interface CreateGameOptions {
  skipIntro?: boolean;
  roundsToWin?: number;
}

export function localBoxToRect(fighter: FighterState, box: LocalBox): Rect {
  const cx = fighter.x + box.offsetX * fighter.facing;
  const cy = fighter.y + box.offsetY;
  return {
    x: cx - box.width / 2,
    y: cy - box.height / 2,
    width: box.width,
    height: box.height,
  };
}

export function getPushbox(fighter: FighterState): Rect {
  const def = getFighterDef(fighter.fighterId);
  return {
    x: fighter.x - def.pushbox.width / 2,
    y: fighter.y - def.pushbox.height,
    width: def.pushbox.width,
    height: def.pushbox.height,
  };
}

export function getHurtbox(fighter: FighterState): Rect | null {
  if (
    fighter.invincibleFrames > 0 ||
    fighter.state === 'ko' ||
    fighter.state === 'knockdown' ||
    fighter.state === 'victory'
  ) {
    return null;
  }

  const def = getFighterDef(fighter.fighterId);
  if (fighter.state === 'attack' && fighter.currentMove) {
    const move = def.moves[fighter.currentMove];
    if (
      move.invincibleFrames &&
      fighter.moveFrame >= move.invincibleFrames.start &&
      fighter.moveFrame < move.invincibleFrames.end
    ) {
      return null;
    }
  }

  if (!fighter.grounded) {
    return localBoxToRect(fighter, def.hurtboxAir);
  }
  if (
    fighter.state === 'crouch' ||
    fighter.state === 'blockCrouch' ||
    (fighter.state === 'attack' && fighter.currentMove === 'sweep')
  ) {
    return localBoxToRect(fighter, def.hurtboxCrouch);
  }
  return localBoxToRect(fighter, def.hurtboxStand);
}

export function getActiveHitWindows(fighter: FighterState): MoveHitWindow[] {
  if (fighter.state !== 'attack' || !fighter.currentMove) {
    return [];
  }
  const move = getFighterDef(fighter.fighterId).moves[fighter.currentMove];
  return move.hitWindows.filter(
    (w) =>
      fighter.moveFrame >= w.startFrame &&
      fighter.moveFrame < w.endFrame &&
      !fighter.consumedHitIds.includes(w.hitId),
  );
}

export function getProjectileRect(proj: ProjectileState): Rect {
  return {
    x: proj.x - proj.width / 2,
    y: proj.y - proj.height / 2,
    width: proj.width,
    height: proj.height,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function getIntersectionCenter(a: Rect, b: Rect): { x: number; y: number } {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
  };
}

function createFighterState(
  playerIndex: PlayerIndex,
  fighterId: FighterId,
  superMeter = 0,
): FighterState {
  const def = getFighterDef(fighterId);
  return {
    playerIndex,
    fighterId,
    x: playerIndex === 0 ? P1_START_X : P2_START_X,
    y: GROUND_Y,
    vx: 0,
    vy: 0,
    facing: playerIndex === 0 ? 1 : -1,
    grounded: true,
    health: def.maxHealth,
    maxHealth: def.maxHealth,
    superMeter: Math.min(MAX_SUPER_METER, Math.max(0, superMeter)),
    maxSuperMeter: MAX_SUPER_METER,
    state: 'idle',
    stateFrame: 0,
    currentMove: null,
    moveFrame: 0,
    moveConnected: false,
    moveHitLanded: false,
    consumedHitIds: [],
    projectileSpawned: false,
    hitstunFrames: 0,
    blockstunFrames: 0,
    knockdownFrames: 0,
    invincibleFrames: 0,
    comboCount: 0,
    comboDamage: 0,
    comboDisplayTimer: 0,
    comboHitsTaken: 0,
    flashTimer: 0,
    directionBuffer: [],
    prevInput: createEmptyInput(),
  };
}

export function createGameState(
  p1Fighter: FighterId,
  p2Fighter: FighterId,
  options: CreateGameOptions = {},
): GameState {
  const skipIntro = options.skipIntro ?? false;
  const roundsToWin = options.roundsToWin ?? ROUNDS_TO_WIN;
  return {
    frame: 0,
    phase: skipIntro ? 'fighting' : 'roundIntro',
    phaseTimer: skipIntro ? 0 : ROUND_INTRO_FRAMES,
    roundNumber: 1,
    roundWins: [0, 0],
    roundsToWin,
    roundTimerFrames: ROUND_TIME_SECONDS * FPS,
    roundTimerSeconds: ROUND_TIME_SECONDS,
    banner: skipIntro ? null : 'round',
    bannerText: skipIntro ? '' : 'ROUND 1',
    bannerSubtext: skipIntro ? '' : 'GET READY',
    roundWinner: null,
    matchWinner: null,
    perfectRound: false,
    fighters: [
      createFighterState(0, p1Fighter, 0),
      createFighterState(1, p2Fighter, 0),
    ],
    projectiles: [],
    vfxEvents: [],
    hitstopFrames: 0,
    superFlashFrames: 0,
    superFlashOwner: null,
    superFlashMoveName: '',
    koSlowMoFrames: 0,
    koSlowMoAccumulator: 0,
    screenShake: {
      intensity: 0,
      frames: 0,
      dirX: 0,
      dirY: 0,
      offsetX: 0,
      offsetY: 0,
    },
    nextEntityId: 1,
  };
}

export function resetRound(
  state: GameState,
  options: { skipIntro?: boolean; preserveMeter?: boolean } = {},
): GameState {
  const skipIntro = options.skipIntro ?? false;
  const preserveMeter = options.preserveMeter ?? true;

  const p1Meter = preserveMeter ? state.fighters[0].superMeter : 0;
  const p2Meter = preserveMeter ? state.fighters[1].superMeter : 0;

  state.fighters = [
    createFighterState(0, state.fighters[0].fighterId, p1Meter),
    createFighterState(1, state.fighters[1].fighterId, p2Meter),
  ];
  state.projectiles = [];
  state.vfxEvents = [];
  state.hitstopFrames = 0;
  state.superFlashFrames = 0;
  state.superFlashOwner = null;
  state.superFlashMoveName = '';
  state.koSlowMoFrames = 0;
  state.koSlowMoAccumulator = 0;
  state.roundWinner = null;
  state.perfectRound = false;
  state.roundTimerFrames = ROUND_TIME_SECONDS * FPS;
  state.roundTimerSeconds = ROUND_TIME_SECONDS;
  state.screenShake = {
    intensity: 0,
    frames: 0,
    dirX: 0,
    dirY: 0,
    offsetX: 0,
    offsetY: 0,
  };

  if (skipIntro) {
    state.phase = 'fighting';
    state.phaseTimer = 0;
    state.banner = null;
    state.bannerText = '';
    state.bannerSubtext = '';
  } else {
    state.phase = 'roundIntro';
    state.phaseTimer = ROUND_INTRO_FRAMES;
    state.banner = 'round';
    state.bannerText = `ROUND ${state.roundNumber}`;
    state.bannerSubtext = 'GET READY';
  }
  return state;
}

export function rematch(
  state: GameState,
  p1Fighter?: FighterId,
  p2Fighter?: FighterId,
  options: CreateGameOptions = {},
): GameState {
  const fresh = createGameState(
    p1Fighter ?? state.fighters[0].fighterId,
    p2Fighter ?? state.fighters[1].fighterId,
    {
      skipIntro: options.skipIntro ?? false,
      roundsToWin: options.roundsToWin ?? state.roundsToWin,
    },
  );
  Object.assign(state, fresh);
  return state;
}

function emitVfx(
  state: GameState,
  type: VfxEventType,
  x: number,
  y: number,
  extra: {
    facing?: Facing;
    strength?: MoveStrength;
    color?: string;
    label?: string;
    owner?: PlayerIndex;
  } = {},
): void {
  state.vfxEvents.push({
    id: state.nextEntityId++,
    type,
    x,
    y,
    frame: state.frame,
    ...extra,
  });
}

function triggerScreenShake(
  state: GameState,
  intensity: number,
  frames: number,
  dirX: number,
  dirY = 0,
): void {
  if (intensity >= state.screenShake.intensity) {
    state.screenShake.intensity = intensity;
    state.screenShake.frames = Math.max(state.screenShake.frames, frames);
    state.screenShake.dirX = dirX;
    state.screenShake.dirY = dirY;
  }
}

function updateScreenShake(state: GameState): void {
  const shake = state.screenShake;
  if (shake.frames <= 0) {
    shake.intensity = 0;
    shake.offsetX = 0;
    shake.offsetY = 0;
    return;
  }
  const sign = state.frame % 2 === 0 ? 1 : -1;
  const decay = shake.intensity * (shake.frames / Math.max(shake.frames, 8));
  const mag = Math.min(shake.intensity, decay);
  const dx = shake.dirX !== 0 ? shake.dirX : 1;
  shake.offsetX = Math.round(sign * dx * mag);
  shake.offsetY = Math.round(
    (state.frame % 3 === 0 ? -1 : 1) * (shake.dirY !== 0 ? shake.dirY : 0.4) * mag,
  );
  shake.frames -= 1;
  shake.intensity *= 0.86;
  if (shake.frames <= 0) {
    shake.intensity = 0;
    shake.offsetX = 0;
    shake.offsetY = 0;
  }
}

export function getNumpadDirection(input: InputState, facing: Facing): NumpadDirection {
  const forward = facing === 1 ? input.right : input.left;
  const back = facing === 1 ? input.left : input.right;
  const dx = (forward ? 1 : 0) - (back ? 1 : 0);
  const dy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  return (5 + dx + dy * 3) as NumpadDirection;
}

function recordDirection(fighter: FighterState, input: InputState, frame: number): void {
  const dir = getNumpadDirection(input, fighter.facing);
  const buf = fighter.directionBuffer;
  if (buf.length === 0 || buf[buf.length - 1].dir !== dir) {
    buf.push({ dir, frame });
  } else {
    buf[buf.length - 1].frame = frame;
  }
  while (buf.length > 0 && frame - buf[0].frame > MOTION_BUFFER_WINDOW) {
    buf.shift();
  }
}

export function hasMotionQcf(fighter: FighterState, currentFrame: number): boolean {
  const recent = fighter.directionBuffer.filter(
    (e) => currentFrame - e.frame <= MOTION_BUFFER_WINDOW,
  );
  let stage = 0;
  for (const entry of recent) {
    if (stage === 0 && (entry.dir === 2 || entry.dir === 1)) {
      stage = 1;
    } else if (stage === 1 && entry.dir === 3) {
      stage = 2;
    } else if (stage >= 1 && (entry.dir === 6 || entry.dir === 9)) {
      // Accepts 2->3->6 as well as crisp keyboard 2->6.
      return true;
    }
  }
  return false;
}

export function hasMotionDp(fighter: FighterState, currentFrame: number): boolean {
  const recent = fighter.directionBuffer.filter(
    (e) => currentFrame - e.frame <= MOTION_BUFFER_WINDOW,
  );
  let stage = 0;
  for (const entry of recent) {
    if (stage === 0 && entry.dir === 6) {
      stage = 1;
    } else if (stage === 1 && (entry.dir === 2 || entry.dir === 1)) {
      stage = 2;
    } else if (stage === 2 && (entry.dir === 3 || entry.dir === 6)) {
      return true;
    }
  }
  return false;
}

function justPressed(
  input: InputState,
  prev: InputState,
  key: 'light' | 'heavy' | 'kick' | 'special1' | 'special2' | 'super',
): boolean {
  return input[key] && !prev[key];
}

function resolveRequestedMove(
  fighter: FighterState,
  input: InputState,
  frame: number,
): MoveId | null {
  const prev = fighter.prevInput;
  const def = getFighterDef(fighter.fighterId);

  const pressedLight = justPressed(input, prev, 'light');
  const pressedHeavy = justPressed(input, prev, 'heavy');
  const pressedKick = justPressed(input, prev, 'kick');
  const pressedSpecial1 = justPressed(input, prev, 'special1');
  const pressedSpecial2 = justPressed(input, prev, 'special2');
  const pressedSuper = justPressed(input, prev, 'super');
  const anyNormal = pressedLight || pressedHeavy || pressedKick;

  if (pressedSuper && fighter.grounded && fighter.superMeter >= def.moves.super.meterCost) {
    return 'super';
  }

  if (fighter.grounded) {
    if (pressedSpecial2 || (input.up && pressedSpecial1)) {
      return 'special2';
    }
    if (anyNormal && hasMotionDp(fighter, frame)) {
      return 'special2';
    }
    if (pressedSpecial1) {
      return 'special1';
    }
    if (anyNormal && hasMotionQcf(fighter, frame)) {
      return 'special1';
    }
    if (input.down && (pressedKick || pressedHeavy)) {
      return 'sweep';
    }
    if (pressedHeavy) {
      return 'heavy';
    }
    if (pressedKick) {
      return 'kick';
    }
    if (pressedLight) {
      return 'light';
    }
  } else {
    if (anyNormal) {
      return 'jumpAttack';
    }
  }

  return null;
}

function canCancelInto(
  fighter: FighterState,
  nextMoveId: MoveId,
): boolean {
  if (fighter.state !== 'attack' || !fighter.currentMove) {
    return false;
  }
  if (!fighter.moveConnected) {
    return false;
  }
  if (fighter.currentMove === nextMoveId) {
    return false;
  }
  const def = getFighterDef(fighter.fighterId);
  const currentMove = def.moves[fighter.currentMove];
  const nextMove = def.moves[nextMoveId];

  if (!currentMove.cancelInto.includes(nextMove.category)) {
    return false;
  }
  if (nextMove.groundOnly && !fighter.grounded) {
    return false;
  }
  if (nextMove.airOnly && fighter.grounded) {
    return false;
  }
  if (fighter.superMeter < nextMove.meterCost) {
    return false;
  }
  return true;
}

function canStartMoveFromNeutral(fighter: FighterState, moveId: MoveId): boolean {
  const def = getFighterDef(fighter.fighterId);
  const move = def.moves[moveId];
  if (fighter.superMeter < move.meterCost) {
    return false;
  }
  if (move.groundOnly && !fighter.grounded) {
    return false;
  }
  if (move.airOnly && fighter.grounded) {
    return false;
  }
  return (
    fighter.state === 'idle' ||
    fighter.state === 'walkForward' ||
    fighter.state === 'walkBackward' ||
    fighter.state === 'crouch' ||
    fighter.state === 'jump'
  );
}

function gainMeter(fighter: FighterState, amount: number): void {
  if (amount <= 0) return;
  fighter.superMeter = Math.min(fighter.maxSuperMeter, fighter.superMeter + amount);
}

function startMove(state: GameState, fighter: FighterState, moveId: MoveId): void {
  const def = getFighterDef(fighter.fighterId);
  const move: MoveDefinition = def.moves[moveId];

  if (move.meterCost > 0) {
    fighter.superMeter = Math.max(0, fighter.superMeter - move.meterCost);
  }
  if (move.meterGainOnWhiff > 0) {
    gainMeter(fighter, move.meterGainOnWhiff);
  }

  fighter.state = 'attack';
  fighter.stateFrame = 0;
  fighter.currentMove = moveId;
  fighter.moveFrame = 0;
  fighter.moveConnected = false;
  fighter.moveHitLanded = false;
  fighter.consumedHitIds = [];
  fighter.projectileSpawned = false;
  if (fighter.grounded) {
    fighter.vx = 0;
  }
  // Clear direction buffer after executing a special or super to avoid accidental double triggers.
  if (move.category !== 'normal') {
    fighter.directionBuffer = [];
  }

  if (move.superFlashFrames > 0) {
    state.superFlashFrames = move.superFlashFrames;
    state.superFlashOwner = fighter.playerIndex;
    state.superFlashMoveName = move.displayName;
    emitVfx(state, 'superFlash', fighter.x, fighter.y - 80, {
      facing: fighter.facing,
      strength: 'super',
      color: def.accentColor,
      label: move.displayName,
      owner: fighter.playerIndex,
    });
    emitVfx(state, 'moveCallout', fighter.x, fighter.y - 140, {
      color: def.accentColor,
      label: move.displayName,
      owner: fighter.playerIndex,
    });
  } else if (move.category === 'special') {
    emitVfx(state, 'moveCallout', fighter.x, fighter.y - 132, {
      color: def.accentColor,
      label: move.displayName,
      owner: fighter.playerIndex,
    });
  }
}

function isHoldingBack(fighter: FighterState, input: InputState): boolean {
  return fighter.facing === 1 ? input.left : input.right;
}

function canDefenderBlock(
  defender: FighterState,
  input: InputState,
  hitHeight: HitHeight,
): { blocked: boolean; crouchBlock: boolean } {
  if (!defender.grounded) {
    return { blocked: false, crouchBlock: false };
  }
  const blockableState =
    defender.state === 'idle' ||
    defender.state === 'walkBackward' ||
    defender.state === 'crouch' ||
    defender.state === 'blockStand' ||
    defender.state === 'blockCrouch';

  if (!blockableState) {
    return { blocked: false, crouchBlock: false };
  }
  if (!isHoldingBack(defender, input)) {
    return { blocked: false, crouchBlock: false };
  }

  const crouching = input.down;
  if (hitHeight === 'low' && !crouching) {
    return { blocked: false, crouchBlock: false };
  }
  if (hitHeight === 'overhead' && crouching) {
    return { blocked: false, crouchBlock: false };
  }
  return { blocked: true, crouchBlock: crouching };
}

function getComboDamageScale(comboHitsTaken: number, strength: MoveStrength): number {
  const minScale = strength === 'super' ? 0.5 : 0.4;
  return Math.max(minScale, 1 - (comboHitsTaken - 1) * 0.1);
}

function getShakeForStrength(strength: MoveStrength): { intensity: number; frames: number } {
  switch (strength) {
    case 'light':
      return { intensity: 3, frames: 5 };
    case 'heavy':
      return { intensity: 6, frames: 8 };
    case 'special':
      return { intensity: 9, frames: 10 };
    case 'super':
      return { intensity: 14, frames: 14 };
  }
}

interface HitPayload {
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  knockbackX: number;
  knockbackY: number;
  knockdown: boolean;
  hitHeight: HitHeight;
  hitstop: number;
  strength: MoveStrength;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  attackerFacing: Facing;
  isProjectile: boolean;
  contactX: number;
  contactY: number;
}

function applyHitResolution(
  state: GameState,
  attacker: FighterState,
  defender: FighterState,
  defenderInput: InputState,
  payload: HitPayload,
): void {
  const guard = canDefenderBlock(defender, defenderInput, payload.hitHeight);
  const attackerDef = getFighterDef(attacker.fighterId);

  if (guard.blocked) {
    defender.state = guard.crouchBlock ? 'blockCrouch' : 'blockStand';
    defender.stateFrame = 0;
    defender.blockstunFrames = payload.blockstun;
    defender.currentMove = null;
    defender.flashTimer = 4;

    if (payload.chipDamage > 0) {
      defender.health = Math.max(0, defender.health - payload.chipDamage);
    }

    gainMeter(attacker, payload.meterGainOnBlock);
    gainMeter(defender, Math.max(2, Math.ceil(payload.meterGainOnBlock * 0.5)));

    const pushVx = payload.attackerFacing * payload.knockbackX * 0.8;
    defender.vx = pushVx;

    // Corner pushback pushes the melee attacker away if the defender is pinned at the wall.
    if (!payload.isProjectile) {
      const pinnedLeft =
        payload.attackerFacing === -1 && defender.x <= STAGE_LEFT_BOUND + CORNER_MARGIN;
      const pinnedRight =
        payload.attackerFacing === 1 && defender.x >= STAGE_RIGHT_BOUND - CORNER_MARGIN;
      if (pinnedLeft || pinnedRight) {
        attacker.vx = -payload.attackerFacing * payload.knockbackX * 0.75;
      }
    }

    const blockHitstop = Math.max(3, Math.floor(payload.hitstop * 0.75));
    state.hitstopFrames = Math.max(state.hitstopFrames, blockHitstop);
    triggerScreenShake(state, Math.max(2, getShakeForStrength(payload.strength).intensity * 0.45), 5, payload.attackerFacing);

    emitVfx(state, 'blockSpark', payload.contactX, payload.contactY, {
      facing: payload.attackerFacing,
      strength: payload.strength,
      color: '#66d9ff',
      owner: attacker.playerIndex,
    });
    return;
  }

  // Clean hit!
  const continuingCombo =
    defender.state === 'hitstun' ||
    defender.state === 'knockdown' ||
    defender.comboHitsTaken > 0;

  if (continuingCombo) {
    defender.comboHitsTaken += 1;
  } else {
    defender.comboHitsTaken = 1;
    attacker.comboDamage = 0;
  }

  const scale = getComboDamageScale(defender.comboHitsTaken, payload.strength);
  const scaledDamage = Math.max(1, Math.round(payload.damage * scale));

  defender.health = Math.max(0, defender.health - scaledDamage);
  attacker.comboCount = defender.comboHitsTaken;
  attacker.comboDamage += scaledDamage;
  attacker.comboDisplayTimer = 90;

  gainMeter(attacker, payload.meterGainOnHit);
  gainMeter(defender, Math.max(2, Math.round(scaledDamage * 0.08)));

  defender.currentMove = null;
  defender.consumedHitIds = [];
  defender.blockstunFrames = 0;
  defender.flashTimer = 6;
  defender.stateFrame = 0;

  defender.vx = payload.attackerFacing * payload.knockbackX;
  if (payload.knockbackY < 0) {
    defender.vy = payload.knockbackY;
    defender.grounded = false;
  }

  if (payload.knockdown) {
    defender.state = 'knockdown';
    defender.knockdownFrames = Math.max(28, payload.hitstun);
    defender.hitstunFrames = 0;
  } else {
    defender.state = 'hitstun';
    defender.hitstunFrames = payload.hitstun;
  }

  if (!payload.isProjectile) {
    const pinnedLeft =
      payload.attackerFacing === -1 && defender.x <= STAGE_LEFT_BOUND + CORNER_MARGIN;
    const pinnedRight =
      payload.attackerFacing === 1 && defender.x >= STAGE_RIGHT_BOUND - CORNER_MARGIN;
    if (pinnedLeft || pinnedRight) {
      attacker.vx = -payload.attackerFacing * payload.knockbackX * 0.75;
    }
  }

  state.hitstopFrames = Math.max(state.hitstopFrames, payload.hitstop);
  const shake = getShakeForStrength(payload.strength);
  triggerScreenShake(state, shake.intensity, shake.frames, payload.attackerFacing);

  emitVfx(state, 'hitSpark', payload.contactX, payload.contactY, {
    facing: payload.attackerFacing,
    strength: payload.strength,
    color: attackerDef.accentColor,
    owner: attacker.playerIndex,
  });
}

function updateAutoFacing(fighters: [FighterState, FighterState]): void {
  for (let i = 0; i < 2; i++) {
    const f = fighters[i];
    const opp = fighters[1 - i];
    const canFlip =
      f.grounded &&
      (f.state === 'idle' ||
        f.state === 'walkForward' ||
        f.state === 'walkBackward' ||
        f.state === 'crouch' ||
        f.state === 'blockStand' ||
        f.state === 'blockCrouch');
    if (canFlip && opp.x !== f.x) {
      f.facing = opp.x > f.x ? 1 : -1;
    }
  }
}

function updateFighterPreMove(
  state: GameState,
  fighter: FighterState,
  opponent: FighterState,
  input: InputState,
  allowControl: boolean,
): void {
  const def = getFighterDef(fighter.fighterId);

  if (fighter.flashTimer > 0) fighter.flashTimer -= 1;
  if (fighter.invincibleFrames > 0) fighter.invincibleFrames -= 1;
  if (fighter.comboDisplayTimer > 0) {
    fighter.comboDisplayTimer -= 1;
    if (fighter.comboDisplayTimer === 0 && opponent.comboHitsTaken === 0) {
      fighter.comboCount = 0;
      fighter.comboDamage = 0;
    }
  }

  fighter.stateFrame += 1;

  if (allowControl) {
    recordDirection(fighter, input, state.frame);
  }

  // Handle stun, knockdown, ko, victory states first.
  if (fighter.state === 'ko' || fighter.state === 'victory') {
    if (fighter.grounded) {
      fighter.vx *= GROUND_FRICTION;
      if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    }
    return;
  }

  if (fighter.state === 'hitstun') {
    if (fighter.grounded) {
      fighter.vx *= GROUND_FRICTION;
      if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    }
    fighter.hitstunFrames -= 1;
    if (fighter.hitstunFrames <= 0 && fighter.grounded) {
      fighter.state = 'idle';
      fighter.stateFrame = 0;
      fighter.comboHitsTaken = 0;
      opponent.comboCount = 0;
      opponent.comboDamage = 0;
    }
    return;
  }

  if (fighter.state === 'knockdown') {
    if (fighter.grounded) {
      fighter.vx *= GROUND_FRICTION;
      if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
      fighter.knockdownFrames -= 1;
      if (fighter.knockdownFrames <= 0) {
        fighter.state = 'idle';
        fighter.stateFrame = 0;
        fighter.invincibleFrames = 10; // Wakeup invincibility
        fighter.comboHitsTaken = 0;
        opponent.comboCount = 0;
        opponent.comboDamage = 0;
      }
    }
    return;
  }

  if (fighter.state === 'blockStand' || fighter.state === 'blockCrouch') {
    fighter.vx *= GROUND_FRICTION;
    if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    fighter.blockstunFrames -= 1;
    if (fighter.blockstunFrames <= 0) {
      fighter.state = input.down && allowControl ? 'crouch' : 'idle';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Check attack start / cancel.
  if (allowControl) {
    const requested = resolveRequestedMove(fighter, input, state.frame);
    if (requested) {
      if (fighter.state === 'attack') {
        if (canCancelInto(fighter, requested)) {
          startMove(state, fighter, requested);
          return;
        }
      } else if (canStartMoveFromNeutral(fighter, requested)) {
        startMove(state, fighter, requested);
        return;
      }
    }
  }

  // Advance active attack.
  if (fighter.state === 'attack' && fighter.currentMove) {
    const move = def.moves[fighter.currentMove];
    fighter.moveFrame += 1;

    if (move.velocityImpulses) {
      for (const imp of move.velocityImpulses) {
        if (imp.frame === fighter.moveFrame) {
          if (imp.vx !== undefined) {
            fighter.vx = imp.vx * fighter.facing;
          }
          if (imp.vy !== undefined) {
            fighter.vy = imp.vy;
          }
          if (imp.airborne) {
            fighter.grounded = false;
          }
        }
      }
    }

    if (
      move.projectile &&
      !fighter.projectileSpawned &&
      fighter.moveFrame >= move.projectile.spawnFrame
    ) {
      spawnProjectile(state, fighter, move.projectile);
      fighter.projectileSpawned = true;
    }

    if (fighter.grounded) {
      // Only apply friction if no impulse fired on this exact frame.
      const hadImpulse =
        move.velocityImpulses?.some((imp) => imp.frame === fighter.moveFrame) ?? false;
      if (!hadImpulse) {
        fighter.vx *= GROUND_FRICTION;
        if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
      }
    }

    if (fighter.moveFrame >= move.totalFrames) {
      fighter.currentMove = null;
      fighter.moveFrame = 0;
      fighter.moveConnected = false;
      fighter.moveHitLanded = false;
      fighter.consumedHitIds = [];
      fighter.state = fighter.grounded ? (input.down && allowControl ? 'crouch' : 'idle') : 'jump';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Neutral movement.
  if (!allowControl) {
    if (fighter.grounded) {
      fighter.vx = 0;
      fighter.state = 'idle';
    }
    return;
  }

  if (fighter.grounded) {
    if (input.up) {
      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      fighter.grounded = false;
      fighter.vy = def.jumpVelocityY;
      fighter.vx = moveDir * def.jumpHorizontalSpeed;
      fighter.state = 'jump';
      fighter.stateFrame = 0;
      emitVfx(state, 'dust', fighter.x, GROUND_Y, { facing: fighter.facing });
      return;
    }

    if (input.down) {
      fighter.vx = 0;
      fighter.state = 'crouch';
      return;
    }

    const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (moveDir !== 0) {
      const movingForward = moveDir === fighter.facing;
      fighter.vx = moveDir * (movingForward ? def.walkForwardSpeed : def.walkBackwardSpeed);
      fighter.state = movingForward ? 'walkForward' : 'walkBackward';
    } else {
      fighter.vx = 0;
      fighter.state = 'idle';
    }
  }
}

function spawnProjectile(
  state: GameState,
  owner: FighterState,
  spec: NonNullable<MoveDefinition['projectile']>,
): void {
  const proj: ProjectileState = {
    id: state.nextEntityId++,
    owner: owner.playerIndex,
    fighterId: owner.fighterId,
    x: owner.x + spec.offsetX * owner.facing,
    y: owner.y + spec.offsetY,
    vx: spec.speedX * owner.facing,
    vy: spec.speedY,
    facing: owner.facing,
    width: spec.width,
    height: spec.height,
    damage: spec.damage,
    chipDamage: spec.chipDamage,
    hitstun: spec.hitstun,
    blockstun: spec.blockstun,
    knockbackX: spec.knockbackX,
    knockbackY: spec.knockbackY,
    hitstop: spec.hitstop,
    strength: spec.strength,
    hitHeight: spec.hitHeight,
    knockdown: spec.knockdown,
    hitsRemaining: spec.maxHits,
    hitCooldown: 0,
    hitInterval: spec.hitInterval,
    age: 0,
    lifetime: spec.lifetime,
    meterGainOnHit: spec.meterGainOnHit,
    meterGainOnBlock: spec.meterGainOnBlock,
    visualType: spec.visualType,
    colorPrimary: spec.colorPrimary,
    colorSecondary: spec.colorSecondary,
    active: true,
  };
  state.projectiles.push(proj);
}

function updatePhysicsAndPushboxes(state: GameState): void {
  for (const fighter of state.fighters) {
    const def = getFighterDef(fighter.fighterId);
    if (!fighter.grounded) {
      fighter.vy += def.gravity;
      fighter.x += fighter.vx;
      fighter.y += fighter.vy;

      if (fighter.y >= GROUND_Y) {
        fighter.y = GROUND_Y;
        fighter.vy = 0;
        fighter.grounded = true;
        emitVfx(state, 'dust', fighter.x, GROUND_Y, { facing: fighter.facing });

        if (fighter.state === 'jump') {
          fighter.vx = 0;
          fighter.state = 'idle';
          fighter.stateFrame = 0;
        } else if (fighter.state === 'attack' && fighter.currentMove === 'jumpAttack') {
          fighter.vx = 0;
          fighter.currentMove = null;
          fighter.moveFrame = 0;
          fighter.consumedHitIds = [];
          fighter.state = 'idle';
          fighter.stateFrame = 0;
        } else if (fighter.state === 'knockdown') {
          fighter.vx *= 0.5;
          fighter.knockdownFrames = Math.max(fighter.knockdownFrames, 24);
        } else if (fighter.state === 'ko') {
          fighter.vx *= 0.35;
        }
      }
    } else {
      fighter.x += fighter.vx;
      fighter.y = GROUND_Y;
    }

    fighter.x = Math.max(STAGE_LEFT_BOUND, Math.min(STAGE_RIGHT_BOUND, fighter.x));
  }

  // Pushbox separation (only when pushboxes overlap both horizontally and vertically).
  const [f0, f1] = state.fighters;
  if (f0.state !== 'ko' && f1.state !== 'ko') {
    const p0 = getPushbox(f0);
    const p1 = getPushbox(f1);
    if (rectsOverlap(p0, p1)) {
      const minDist = (p0.width + p1.width) / 2;
      const dx = f1.x - f0.x;
      const absDx = Math.abs(dx);
      const overlap = minDist - absDx;
      if (overlap > 0) {
        const dir = dx > 0 ? 1 : dx < 0 ? -1 : f0.facing;
        const half = overlap / 2;
        f0.x -= dir * half;
        f1.x += dir * half;

        // Re-clamp and resolve corner squeeze cleanly.
        if (f0.x < STAGE_LEFT_BOUND) {
          const push = STAGE_LEFT_BOUND - f0.x;
          f0.x = STAGE_LEFT_BOUND;
          f1.x = Math.min(STAGE_RIGHT_BOUND, f1.x + push);
        } else if (f0.x > STAGE_RIGHT_BOUND) {
          const push = f0.x - STAGE_RIGHT_BOUND;
          f0.x = STAGE_RIGHT_BOUND;
          f1.x = Math.max(STAGE_LEFT_BOUND, f1.x - push);
        }

        if (f1.x < STAGE_LEFT_BOUND) {
          const push = STAGE_LEFT_BOUND - f1.x;
          f1.x = STAGE_LEFT_BOUND;
          f0.x = Math.min(STAGE_RIGHT_BOUND, f0.x + push);
        } else if (f1.x > STAGE_RIGHT_BOUND) {
          const push = f1.x - STAGE_RIGHT_BOUND;
          f1.x = STAGE_RIGHT_BOUND;
          f0.x = Math.max(STAGE_LEFT_BOUND, f0.x - push);
        }
      }
    }
  }
}

function resolveMeleeCollisions(
  state: GameState,
  inputs: [InputState, InputState],
): void {
  // Check both fighters' active hitboxes symmetrically before mutating states so trades work fairly!
  interface PendingMeleeHit {
    attackerIndex: PlayerIndex;
    defenderIndex: PlayerIndex;
    window: MoveHitWindow;
    strength: MoveStrength;
    contactX: number;
    contactY: number;
  }

  const pending: PendingMeleeHit[] = [];

  for (let i = 0; i < 2; i++) {
    const attackerIndex = i as PlayerIndex;
    const defenderIndex = (1 - i) as PlayerIndex;
    const attacker = state.fighters[attackerIndex];
    const defender = state.fighters[defenderIndex];

    const hurtbox = getHurtbox(defender);
    if (!hurtbox) continue;

    const windows = getActiveHitWindows(attacker);
    if (windows.length === 0 || !attacker.currentMove) continue;

    const move = getFighterDef(attacker.fighterId).moves[attacker.currentMove];
    for (const win of windows) {
      const hitbox = localBoxToRect(attacker, win.hitbox);
      if (rectsOverlap(hitbox, hurtbox)) {
        const contact = getIntersectionCenter(hitbox, hurtbox);
        pending.push({
          attackerIndex,
          defenderIndex,
          window: win,
          strength: move.strength,
          contactX: contact.x,
          contactY: contact.y,
        });
        break;
      }
    }
  }

  for (const hit of pending) {
    const attacker = state.fighters[hit.attackerIndex];
    const defender = state.fighters[hit.defenderIndex];
    attacker.consumedHitIds.push(hit.window.hitId);
    attacker.moveConnected = true;

    const beforeHealth = defender.health;
    applyHitResolution(state, attacker, defender, inputs[hit.defenderIndex], {
      damage: hit.window.damage,
      chipDamage: hit.window.chipDamage,
      hitstun: hit.window.hitstun,
      blockstun: hit.window.blockstun,
      knockbackX: hit.window.knockbackX,
      knockbackY: hit.window.knockbackY,
      knockdown: hit.window.knockdown,
      hitHeight: hit.window.hitHeight,
      hitstop: hit.window.hitstop,
      strength: hit.strength,
      meterGainOnHit: hit.window.meterGainOnHit,
      meterGainOnBlock: hit.window.meterGainOnBlock,
      attackerFacing: attacker.facing,
      isProjectile: false,
      contactX: hit.contactX,
      contactY: hit.contactY,
    });
    if (defender.health < beforeHealth) {
      attacker.moveHitLanded = true;
    }
  }
}

function updateProjectiles(
  state: GameState,
  inputs: [InputState, InputState],
): void {
  for (const p of state.projectiles) {
    if (!p.active) continue;
    p.x += p.vx;
    p.y += p.vy;
    p.age += 1;
    if (p.hitCooldown > 0) p.hitCooldown -= 1;

    if (p.age >= p.lifetime || p.x < -120 || p.x > STAGE_WIDTH + 120) {
      p.active = false;
    }
  }

  // Projectile vs Projectile clashes.
  for (let i = 0; i < state.projectiles.length; i++) {
    const a = state.projectiles[i];
    if (!a.active) continue;
    for (let j = i + 1; j < state.projectiles.length; j++) {
      const b = state.projectiles[j];
      if (!b.active || a.owner === b.owner) continue;
      const ra = getProjectileRect(a);
      const rb = getProjectileRect(b);
      if (rectsOverlap(ra, rb)) {
        const contact = getIntersectionCenter(ra, rb);
        a.hitsRemaining -= 1;
        b.hitsRemaining -= 1;
        if (a.hitsRemaining <= 0) a.active = false;
        if (b.hitsRemaining <= 0) b.active = false;
        emitVfx(state, 'projectileClash', contact.x, contact.y, {
          color: '#ffffff',
        });
      }
    }
  }

  // Projectile vs Opponent Hurtbox.
  for (const p of state.projectiles) {
    if (!p.active || p.hitCooldown > 0) continue;
    const defenderIndex = (1 - p.owner) as PlayerIndex;
    const attacker = state.fighters[p.owner];
    const defender = state.fighters[defenderIndex];
    const hurtbox = getHurtbox(defender);
    if (!hurtbox) continue;

    const pRect = getProjectileRect(p);
    if (rectsOverlap(pRect, hurtbox)) {
      const contact = getIntersectionCenter(pRect, hurtbox);
      const isFinalProjectileHit = p.hitsRemaining <= 1;
      applyHitResolution(state, attacker, defender, inputs[defenderIndex], {
        damage: p.damage,
        chipDamage: p.chipDamage,
        hitstun: p.hitstun,
        blockstun: p.blockstun,
        knockbackX: isFinalProjectileHit ? p.knockbackX : Math.min(p.knockbackX, 4.5),
        knockbackY: isFinalProjectileHit ? p.knockbackY : Math.max(p.knockbackY, -2.5),
        knockdown: p.knockdown && isFinalProjectileHit,
        hitHeight: p.hitHeight,
        hitstop: p.hitstop,
        strength: p.strength,
        meterGainOnHit: p.meterGainOnHit,
        meterGainOnBlock: p.meterGainOnBlock,
        attackerFacing: p.facing,
        isProjectile: true,
        contactX: contact.x,
        contactY: contact.y,
      });

      if (attacker.state === 'attack' && attacker.currentMove === 'special1') {
        attacker.moveConnected = true;
      }

      p.hitsRemaining -= 1;
      p.hitCooldown = p.hitInterval;
      if (p.hitsRemaining <= 0) {
        p.active = false;
      }
    }
  }

  state.projectiles = state.projectiles.filter((p) => p.active);
}

function triggerKo(state: GameState): void {
  const [f0, f1] = state.fighters;
  const f0Dead = f0.health <= 0;
  const f1Dead = f1.health <= 0;

  state.phase = 'koSlowMo';
  state.koSlowMoFrames = KO_SLOWMO_FRAMES;
  state.koSlowMoAccumulator = 0;
  state.hitstopFrames = 0;

  if (f0Dead && f1Dead) {
    state.roundWinner = 'draw';
    state.perfectRound = false;
    state.banner = 'doubleKo';
    state.bannerText = 'DOUBLE K.O.!';
    state.bannerSubtext = '';
  } else if (f1Dead) {
    state.roundWinner = 0;
    state.perfectRound = f0.health === f0.maxHealth;
    state.banner = state.perfectRound ? 'perfect' : 'ko';
    state.bannerText = 'K.O.!';
    state.bannerSubtext = state.perfectRound ? 'PERFECT!' : '';
  } else {
    state.roundWinner = 1;
    state.perfectRound = f1.health === f1.maxHealth;
    state.banner = state.perfectRound ? 'perfect' : 'ko';
    state.bannerText = 'K.O.!';
    state.bannerSubtext = state.perfectRound ? 'PERFECT!' : '';
  }

  for (const f of state.fighters) {
    if (f.health <= 0) {
      f.state = 'ko';
      f.stateFrame = 0;
      f.currentMove = null;
      f.vy = Math.min(f.vy, -8.5);
      f.grounded = false;
      emitVfx(state, 'koBurst', f.x, f.y - 72, {
        strength: 'super',
        color: '#ffdd55',
      });
    }
  }
  triggerScreenShake(state, 16, 18, 1, 1);
}

function finalizeRoundOutcome(state: GameState): void {
  if (state.roundWinner === 0 || state.roundWinner === 1) {
    const winnerIdx = state.roundWinner;
    state.roundWins[winnerIdx] += 1;
    const winner = state.fighters[winnerIdx];
    const winnerDef = getFighterDef(winner.fighterId);
    winner.state = 'victory';
    winner.stateFrame = 0;
    winner.currentMove = null;
    winner.vx = 0;

    if (state.roundWins[winnerIdx] >= state.roundsToWin) {
      state.phase = 'matchEnd';
      state.matchWinner = winnerIdx;
      state.banner = 'win';
      state.bannerText = `${winnerDef.name} WINS!`;
      state.bannerSubtext = state.perfectRound ? 'PERFECT VICTORY' : 'MATCH COMPLETE';
      return;
    }

    state.phase = 'roundEnd';
    state.phaseTimer = ROUND_END_FRAMES;
    state.banner = state.perfectRound ? 'perfect' : 'win';
    state.bannerText = `${winnerDef.name} WINS`;
    state.bannerSubtext = state.perfectRound ? 'PERFECT!' : '';
  } else {
    // Draw round -> advance to next round without awarding a point.
    state.phase = 'roundEnd';
    state.phaseTimer = ROUND_END_FRAMES;
    state.banner = 'doubleKo';
    state.bannerText = 'DRAW';
    state.bannerSubtext = '';
  }
}

function handleTimeOver(state: GameState): void {
  const [f0, f1] = state.fighters;
  const pct0 = f0.health / f0.maxHealth;
  const pct1 = f1.health / f1.maxHealth;

  if (pct0 > pct1) {
    state.roundWinner = 0;
    state.perfectRound = f0.health === f0.maxHealth;
  } else if (pct1 > pct0) {
    state.roundWinner = 1;
    state.perfectRound = f1.health === f1.maxHealth;
  } else {
    state.roundWinner = 'draw';
    state.perfectRound = false;
  }

  state.banner = 'timeOver';
  state.bannerText = 'TIME OVER';
  state.bannerSubtext = '';
  finalizeRoundOutcome(state);
}

function savePrevInputs(fighters: [FighterState, FighterState], inputs: [InputState, InputState]): void {
  fighters[0].prevInput = { ...inputs[0] };
  fighters[1].prevInput = { ...inputs[1] };
}

/**
 * Advances the deterministic 60Hz fighting game simulation by exactly one frame.
 */
export function stepGame(
  state: GameState,
  inputs: [InputState, InputState],
): GameState {
  state.frame += 1;
  state.vfxEvents = [];
  updateScreenShake(state);

  // Match End: hold final pose until rematch() is invoked.
  if (state.phase === 'matchEnd') {
    for (const f of state.fighters) {
      f.stateFrame += 1;
    }
    updatePhysicsAndPushboxes(state);
    savePrevInputs(state.fighters, inputs);
    return state;
  }

  // Round Intro: "ROUND X" -> "FIGHT!".
  if (state.phase === 'roundIntro') {
    const elapsed = ROUND_INTRO_FRAMES - state.phaseTimer;
    if (elapsed >= ROUND_FIGHT_CALL_FRAME) {
      state.banner = 'fight';
      state.bannerText = 'FIGHT!';
      state.bannerSubtext = '';
    } else {
      state.banner = 'round';
      state.bannerText = `ROUND ${state.roundNumber}`;
      state.bannerSubtext = 'GET READY';
    }
    for (const f of state.fighters) {
      f.stateFrame += 1;
    }
    state.phaseTimer -= 1;
    if (state.phaseTimer <= 0) {
      state.phase = 'fighting';
      state.banner = null;
      state.bannerText = '';
      state.bannerSubtext = '';
    }
    savePrevInputs(state.fighters, inputs);
    return state;
  }

  // Round End: brief victory pose, then transition to next round.
  if (state.phase === 'roundEnd') {
    for (const f of state.fighters) {
      f.stateFrame += 1;
    }
    updatePhysicsAndPushboxes(state);
    state.phaseTimer -= 1;
    if (state.phaseTimer <= 0) {
      state.roundNumber += 1;
      resetRound(state, { skipIntro: false, preserveMeter: true });
    }
    savePrevInputs(state.fighters, inputs);
    return state;
  }

  // KO Slow-Mo: 0.25x speed for ~1.5 seconds (90 frames at 60Hz).
  if (state.phase === 'koSlowMo') {
    state.koSlowMoFrames -= 1;
    state.koSlowMoAccumulator += 1;
    if (state.koSlowMoAccumulator % KO_SLOWMO_RATE === 0) {
      const empty = createEmptyInput();
      updateFighterPreMove(state, state.fighters[0], state.fighters[1], empty, false);
      updateFighterPreMove(state, state.fighters[1], state.fighters[0], empty, false);
      updatePhysicsAndPushboxes(state);
      updateProjectiles(state, [empty, empty]);
    }
    if (state.koSlowMoFrames <= 0) {
      finalizeRoundOutcome(state);
    }
    savePrevInputs(state.fighters, inputs);
    return state;
  }

  // Active Fighting Phase: check Super Flash freeze.
  if (state.superFlashFrames > 0) {
    state.superFlashFrames -= 1;
    if (state.superFlashFrames === 0) {
      state.superFlashOwner = null;
      state.superFlashMoveName = '';
    }
    // Preserve direction buffers during freeze without consuming rising button edges.
    recordDirection(state.fighters[0], inputs[0], state.frame);
    recordDirection(state.fighters[1], inputs[1], state.frame);
    return state;
  }

  // Hitstop freeze frames: pause fighter motion & timers, preserve button presses for cancel buffering.
  if (state.hitstopFrames > 0) {
    state.hitstopFrames -= 1;
    recordDirection(state.fighters[0], inputs[0], state.frame);
    recordDirection(state.fighters[1], inputs[1], state.frame);
    return state;
  }

  // 1. Auto-facing for grounded neutral fighters.
  updateAutoFacing(state.fighters);

  // 2. Process inputs, attacks, cancels, and movement intents.
  updateFighterPreMove(state, state.fighters[0], state.fighters[1], inputs[0], true);
  updateFighterPreMove(state, state.fighters[1], state.fighters[0], inputs[1], true);

  // If a super flash just started on this frame, pause collision/physics until flash completes.
  if (state.superFlashFrames > 0) {
    savePrevInputs(state.fighters, inputs);
    return state;
  }

  // 3. Apply velocity, gravity, ground landing, stage wall bounds, and pushbox separation.
  updatePhysicsAndPushboxes(state);

  // 4. Resolve melee hitbox vs hurtbox collisions.
  resolveMeleeCollisions(state, inputs);

  // 5. Advance projectiles and resolve clashes / hits.
  updateProjectiles(state, inputs);

  // 6. Save previous inputs for rising-edge detection next frame.
  savePrevInputs(state.fighters, inputs);

  // 7. Check for KO!
  if (state.fighters[0].health <= 0 || state.fighters[1].health <= 0) {
    triggerKo(state);
    return state;
  }

  // 8. Tick round timer.
  if (state.roundTimerFrames > 0) {
    state.roundTimerFrames -= 1;
    state.roundTimerSeconds = Math.ceil(state.roundTimerFrames / FPS);
    if (state.roundTimerFrames <= 0) {
      handleTimeOver(state);
    }
  }

  return state;
}

export function getMoveCategory(fighterId: FighterId, moveId: MoveId): MoveCategory {
  return getFighterDef(fighterId).moves[moveId].category;
}
