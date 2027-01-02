import { DASH_BACKWARD_FRAME_INDEX, dashForwardFrameIndex } from './walkAnim';
import { ARCADE_FINAL_BOSS_ID, buildArcadeLadder, getFighterDef } from './fighters';
import { DEFAULT_STAGE_ID, getArcadeStageForOpponent } from './stages';
import { nextChainLink } from './comboChain';
import { comboHitstopBonus } from './comboIntensity';
import {
  createThrowAnimSample,
  getThrowChoreography,
  sampleThrowAnim,
} from './throwAnim';

export { getArcadeStageForOpponent } from './stages';

export { ARCADE_FINAL_BOSS_ID, buildArcadeLadder };
import {
  BufferedMoveEntry,
  BURST_DASH_METER_COST,
  CombatCalloutText,
  createDefaultTrainingConfig,
  createEmptyInput,
  EX_FOLLOWUP_METER_COST,
  EX_METER_COST,
  Facing,
  FighterId,
  FighterState,
  FPS,
  GameMode,
  GameState,
  GROUND_Y,
  HitHeight,
  INPUT_BUFFER_FRAMES,
  InputState,
  KO_SLOWMO_FRAMES,
  KO_SLOWMO_RATE,
  LocalBox,
  MatchRoundConfig,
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
  SpriteSheetKey,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
  STAGE_WIDTH,
  StageId,
  THROW_CHORD_WINDOW_FRAMES,
  TrainingConfig,
  VfxEventType,
} from './types';

const P1_START_X = 280;
const P2_START_X = STAGE_WIDTH - 280; // 680
const MOTION_BUFFER_WINDOW = 16;
const DASH_DOUBLE_TAP_WINDOW = 14;
const DASH_FORWARD_FRAMES = 12;
const DASH_BACKWARD_FRAMES = 14;
const DASH_BACKWARD_INVULN_FRAMES = 8;
const PARRY_WINDOW_FRAMES = 6;
const PARRY_RECOVERY_FRAMES = 10;
const PARRY_HITSTOP_FRAMES = 8;
const PARRY_METER_GAIN = 15;
const THROW_DEFAULT_RANGE = 92;
const THROW_TECH_WINDOW_FRAMES = 7;
const THROW_TECH_RECOIL_FRAMES = 16;
const THROW_BEAT_SAMPLE = createThrowAnimSample();
const WALL_BOUNCE_DISTANCE = 110;
const TRAINING_HP_REGEN_DELAY = 60;
const TRAINING_METER_REGEN_DELAY = 90;
const CORNER_MARGIN = 6;
const GROUND_FRICTION = 0.8;
const MAX_JUGGLE_HITS = 8;
const MAX_SPECIAL_CHAIN_CANCELS = 2;
const CHAIN_MICRO_STEP_RANGE = 220;

const CHAIN_MICRO_STEP_DEFAULTS: Partial<Record<MoveId, number>> = {
  light: 4.5,
  light2: 5.8,
  light3: 7.4,
  crouchLight: 4.8,
  kick: 6.2,
  kick2: 7.6,
  kickFinisher: 8.4,
  heavy: 7.4,
  crouchHeavy: 7.4,
  sweep: 6.0,
  forwardLight: 7.0,
  forwardKick: 8.2,
  forwardHeavy: 8.6,
};

const GROUND_SPECIAL_TARGETS: readonly MoveId[] = [
  'special1',
  'special2',
  'specialFwd',
  'specialDown',
  'exSpecial1',
  'exSpecial2',
  'super',
];

export const GATLING_CANCEL_MAP: Record<MoveId, readonly MoveId[]> = {
  light: [
    'light',
    'light2',
    'crouchLight',
    'kick',
    'heavy',
    'crouchHeavy',
    'sweep',
    'forwardLight',
    'forwardKick',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  light2: [
    'light3',
    'kick',
    'heavy',
    'crouchHeavy',
    'sweep',
    'forwardLight',
    'forwardKick',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  light3: [...GROUND_SPECIAL_TARGETS],
  crouchLight: [
    'crouchLight',
    'light2',
    'kick',
    'heavy',
    'crouchHeavy',
    'sweep',
    'forwardLight',
    'forwardKick',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  kick: [
    'kick2',
    'heavy',
    'crouchHeavy',
    'sweep',
    'forwardKick',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  kick2: [
    'kickFinisher',
    'crouchHeavy',
    'sweep',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  kickFinisher: [...GROUND_SPECIAL_TARGETS],
  forwardLight: [...GROUND_SPECIAL_TARGETS],
  forwardKick: [
    'heavy',
    'crouchHeavy',
    'forwardHeavy',
    'sweep',
    ...GROUND_SPECIAL_TARGETS,
  ],
  forwardHeavy: [...GROUND_SPECIAL_TARGETS],
  heavy: [
    'crouchHeavy',
    'sweep',
    'forwardHeavy',
    ...GROUND_SPECIAL_TARGETS,
  ],
  crouchHeavy: [...GROUND_SPECIAL_TARGETS],
  sweep: [...GROUND_SPECIAL_TARGETS],
  jumpAttack: ['airKick', 'airHeavy', 'airSpecial1', 'airSpecial2', 'super'],
  airLight: ['airKick', 'airHeavy', 'airSpecial1', 'airSpecial2', 'super'],
  airKick: ['airHeavy', 'airSpecial1', 'airSpecial2', 'super'],
  airHeavy: ['airSpecial1', 'airSpecial2', 'super'],
  throw: [],
  special1: ['special2', 'specialFwd', 'specialDown', 'exFollowup', 'exSpecial1', 'exSpecial2', 'super'],
  special2: ['special1', 'specialFwd', 'specialDown', 'exFollowup', 'exSpecial1', 'exSpecial2', 'super'],
  specialFwd: ['special1', 'special2', 'specialDown', 'exFollowup', 'exSpecial1', 'exSpecial2', 'super'],
  specialDown: ['special1', 'special2', 'specialFwd', 'exFollowup', 'exSpecial1', 'exSpecial2', 'super'],
  airSpecial1: ['airSpecial2', 'exFollowup', 'super'],
  airSpecial2: ['airSpecial1', 'exFollowup', 'super'],
  exSpecial1: ['super'],
  exSpecial2: ['super'],
  exFollowup: ['super'],
  super: [],
};

const MOVE_PRIORITY: Record<MoveId, number> = {
  super: 100,
  exFollowup: 94,
  exSpecial2: 90,
  exSpecial1: 85,
  special2: 75,
  specialFwd: 73,
  specialDown: 72,
  special1: 70,
  airSpecial2: 69,
  airSpecial1: 68,
  throw: 65,
  kickFinisher: 60,
  forwardHeavy: 58,
  crouchHeavy: 55,
  forwardKick: 53,
  forwardLight: 52,
  sweep: 50,
  kick2: 48,
  heavy: 45,
  light3: 44,
  kick: 40,
  light2: 38,
  crouchLight: 36,
  light: 35,
  airHeavy: 33,
  airKick: 31,
  jumpAttack: 30,
  airLight: 29,
};

function isNonExSpecial(moveId: MoveId | null): boolean {
  return (
    moveId === 'special1' ||
    moveId === 'special2' ||
    moveId === 'specialFwd' ||
    moveId === 'specialDown' ||
    moveId === 'airSpecial1' ||
    moveId === 'airSpecial2'
  );
}

function isAnySpecial(moveId: MoveId | null): boolean {
  return (
    isNonExSpecial(moveId) ||
    moveId === 'exSpecial1' ||
    moveId === 'exSpecial2' ||
    moveId === 'exFollowup'
  );
}

function isBurstDashEligible(moveId: MoveId | null): boolean {
  return (
    moveId === 'heavy' ||
    moveId === 'forwardHeavy' ||
    moveId === 'crouchHeavy' ||
    moveId === 'sweep' ||
    moveId === 'kickFinisher' ||
    isAnySpecial(moveId)
  );
}

function isChainNormal(moveId: MoveId): boolean {
  return (
    moveId === 'light' ||
    moveId === 'light2' ||
    moveId === 'light3' ||
    moveId === 'crouchLight' ||
    moveId === 'kick' ||
    moveId === 'kick2' ||
    moveId === 'kickFinisher' ||
    moveId === 'heavy' ||
    moveId === 'crouchHeavy' ||
    moveId === 'sweep' ||
    moveId === 'forwardLight' ||
    moveId === 'forwardKick' ||
    moveId === 'forwardHeavy'
  );
}

function resolveNeutralFallback(moveId: MoveId): MoveId | null {
  if (moveId === 'exFollowup') return null;
  if (moveId === 'light2' || moveId === 'light3') return 'light';
  if (moveId === 'kick2') return 'kick';
  if (moveId === 'kickFinisher') return 'heavy';
  return moveId;
}

export interface CreateGameOptions {
  skipIntro?: boolean;
  roundsToWin?: number;
  mode?: GameMode;
  /** Arena to fight on. Arcade mode defaults to the opponent's home stage when omitted. */
  stageId?: StageId;
  trainingConfig?: Partial<TrainingConfig>;
  debugHitboxes?: boolean;
  /** Health P1 starts with (Survival carry-over). Full when omitted. */
  p1Health?: number;
  /** Multiplier on P2's max health (Survival bosses). */
  p2HealthScale?: number;
  /** Optional per-round modifier rules (e.g. Daily Challenge). */
  roundConfig?: MatchRoundConfig;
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
    fighter.state === 'victory' ||
    fighter.state === 'thrown' ||
    fighter.state === 'throwTech'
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

  if (!fighter.grounded || fighter.state === 'wallBounce') {
    return localBoxToRect(fighter, def.hurtboxAir);
  }
  if (
    fighter.state === 'crouch' ||
    fighter.state === 'blockCrouch' ||
    (fighter.state === 'attack' &&
      (fighter.currentMove === 'sweep' || fighter.currentMove === 'crouchLight'))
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
    dashFrames: 0,
    parryWindowFrames: 0,
    parryFrames: 0,
    throwTechWindowFrames: 0,
    thrownFrames: 0,
    throwTechFrames: 0,
    throwGrabConnected: false,
    wallBounceFrames: 0,
    wallBounceUsed: false,
    pendingWallBounce: false,
    armorHitsRemaining: 0,
    reversalWindowFrames: 0,
    lastTapDir: null,
    lastTapFrame: -100,
    inputBuffer: [],
    lightChainCount: 0,
    crouchLightChainCount: 0,
    specialCancelsUsed: 0,
    usedSpecialChainMoves: [],
    jumpCancelBufferFrames: 0,
    burstDashBufferFrames: 0,
    isBurstDash: false,
    moveStartFrame: 0,
    lastLightPressFrame: -100,
    lastKickPressFrame: -100,
    chordThrowEligibleUntil: -1,
    juggleCount: 0,
    lastHitDir: 1,
    trainingHpIdleFrames: 0,
    trainingMeterIdleFrames: 0,
    trainingGuardIdleFrames: 0,
    trainingGuardActive: false,
    lastActionMoveId: null,
    lastContactMoveId: null,
    lastContactOutcome: null,
    lastContactFrame: -1,
    comboCount: 0,
    comboDamage: 0,
    comboDisplayTimer: 0,
    comboHitsTaken: 0,
    flashTimer: 0,
    directionBuffer: [],
    prevInput: createEmptyInput(),
  };
}

function isEndlessMode(mode: GameMode): boolean {
  return mode === 'training' || mode === 'tutorial';
}

function resolveRoundTimeSeconds(roundConfig?: MatchRoundConfig): number {
  if (roundConfig?.roundTimeSeconds === undefined || !Number.isFinite(roundConfig.roundTimeSeconds)) {
    return ROUND_TIME_SECONDS;
  }
  return Math.max(10, Math.min(ROUND_TIME_SECONDS, Math.round(roundConfig.roundTimeSeconds)));
}

function applyFighterRoundConfig(
  p1: FighterState,
  p2: FighterState,
  roundConfig?: MatchRoundConfig,
  explicitP1Health?: number,
  explicitP2HealthScale?: number,
): void {
  if (explicitP1Health !== undefined) {
    p1.health = Math.min(p1.maxHealth, Math.max(1, Math.round(explicitP1Health)));
  } else if (
    roundConfig?.p1StartHealthRatio !== undefined &&
    Number.isFinite(roundConfig.p1StartHealthRatio)
  ) {
    const ratio = Math.max(0.1, Math.min(1, roundConfig.p1StartHealthRatio));
    p1.health = Math.min(p1.maxHealth, Math.max(1, Math.round(p1.maxHealth * ratio)));
  }

  if (
    roundConfig?.p1StartMeter !== undefined &&
    Number.isFinite(roundConfig.p1StartMeter)
  ) {
    const minMeter = Math.max(0, Math.min(MAX_SUPER_METER, Math.round(roundConfig.p1StartMeter)));
    p1.superMeter = Math.max(p1.superMeter, minMeter);
  }

  const p2Scale = explicitP2HealthScale ?? roundConfig?.p2HealthScale;
  if (p2Scale !== undefined && Number.isFinite(p2Scale) && p2Scale > 0) {
    p2.maxHealth = Math.max(1, Math.round(p2.maxHealth * p2Scale));
    p2.health = p2.maxHealth;
  }
}

export function createGameState(
  p1Fighter: FighterId,
  p2Fighter: FighterId,
  options: CreateGameOptions = {},
): GameState {
  const mode: GameMode = options.mode ?? 'vsCpu';
  const skipIntro = options.skipIntro ?? isEndlessMode(mode);
  const roundsToWin = options.roundsToWin ?? ROUNDS_TO_WIN;
  const roundConfig = options.roundConfig ? { ...options.roundConfig } : undefined;
  const roundSeconds = resolveRoundTimeSeconds(roundConfig);
  const trainingConfig: TrainingConfig = {
    ...createDefaultTrainingConfig(),
    ...(options.trainingConfig ?? {}),
  };
  const startingMeter = mode === 'training' ? MAX_SUPER_METER : 0;
  const stageId: StageId =
    options.stageId ??
    (mode === 'arcade' ? getArcadeStageForOpponent(p2Fighter) : DEFAULT_STAGE_ID);

  const p1 = createFighterState(0, p1Fighter, startingMeter);
  const p2 = createFighterState(1, p2Fighter, startingMeter);
  applyFighterRoundConfig(p1, p2, roundConfig, options.p1Health, options.p2HealthScale);

  return {
    frame: 0,
    mode,
    stageId,
    trainingConfig,
    debugHitboxes: options.debugHitboxes ?? trainingConfig.showHitboxes,
    ...(roundConfig ? { roundConfig } : {}),
    phase: skipIntro ? 'fighting' : 'roundIntro',
    phaseTimer: skipIntro ? 0 : ROUND_INTRO_FRAMES,
    roundNumber: 1,
    roundWins: [0, 0],
    roundsToWin,
    roundTimerFrames: roundSeconds * FPS,
    roundTimerSeconds: roundSeconds,
    banner: skipIntro ? null : 'round',
    bannerText: skipIntro ? '' : 'ROUND 1',
    bannerSubtext: skipIntro ? '' : 'GET READY',
    roundWinner: null,
    matchWinner: null,
    perfectRound: false,
    firstAttackAwarded: false,
    fighters: [p1, p2],
    projectiles: [],
    vfxEvents: [],
    callouts: [],
    afterimages: [],
    dustPuffs: [],
    sparkEvents: [],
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
  const skipIntro = options.skipIntro ?? isEndlessMode(state.mode);
  const preserveMeter = options.preserveMeter ?? true;

  const p1Meter = preserveMeter ? state.fighters[0].superMeter : 0;
  const p2Meter = preserveMeter ? state.fighters[1].superMeter : 0;

  const p1 = createFighterState(0, state.fighters[0].fighterId, p1Meter);
  const p2 = createFighterState(1, state.fighters[1].fighterId, p2Meter);
  applyFighterRoundConfig(p1, p2, state.roundConfig);
  const roundSeconds = resolveRoundTimeSeconds(state.roundConfig);

  state.fighters = [p1, p2];
  state.projectiles = [];
  state.vfxEvents = [];
  state.callouts = [];
  state.afterimages = [];
  state.dustPuffs = [];
  state.sparkEvents = [];
  state.hitstopFrames = 0;
  state.superFlashFrames = 0;
  state.superFlashOwner = null;
  state.superFlashMoveName = '';
  state.koSlowMoFrames = 0;
  state.koSlowMoAccumulator = 0;
  state.roundWinner = null;
  state.perfectRound = false;
  state.firstAttackAwarded = false;
  state.roundTimerFrames = roundSeconds * FPS;
  state.roundTimerSeconds = roundSeconds;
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
      mode: options.mode ?? state.mode,
      stageId: options.stageId ?? state.stageId,
      trainingConfig: options.trainingConfig ?? state.trainingConfig,
      debugHitboxes: options.debugHitboxes ?? state.debugHitboxes,
      roundConfig: options.roundConfig ?? state.roundConfig,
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
  const id = state.nextEntityId++;
  const ev = {
    id,
    type,
    x,
    y,
    frame: state.frame,
    ...extra,
  };
  state.vfxEvents.push(ev);
  state.sparkEvents.push({ ...ev });
}

function emitCallout(
  state: GameState,
  text: CombatCalloutText,
  color: string,
  playerIndex: PlayerIndex,
  x: number,
  y: number,
  maxLife = 50,
): void {
  state.callouts.push({
    id: state.nextEntityId++,
    text,
    color,
    playerIndex,
    x,
    y,
    life: maxLife,
    maxLife,
  });
}

function emitAfterimage(
  state: GameState,
  fighter: FighterState,
  sheet: SpriteSheetKey,
  frameIndex: number,
  color: string,
  alpha = 0.65,
): void {
  state.afterimages.push({
    x: fighter.x,
    y: fighter.y,
    facing: fighter.facing,
    sheet,
    frameIndex,
    alpha,
    color,
    fighterId: fighter.fighterId,
  });
}

function emitDustPuff(
  state: GameState,
  x: number,
  y: number,
  facing: Facing,
  count = 3,
): void {
  emitVfx(state, 'dust', x, y, { facing });
  for (let i = 0; i < count; i++) {
    const spread = (i - (count - 1) / 2) * 1.3;
    state.dustPuffs.push({
      id: state.nextEntityId++,
      x: x + spread * 6,
      y: y - 4,
      vx: -facing * (1.2 + i * 0.55) + spread * 0.4,
      vy: -0.6 - i * 0.35,
      radius: 5 + (i % 3) * 2,
      alpha: 0.6,
      life: 16,
      maxLife: 16,
      color: '#c8e4ff',
    });
  }
}

function updateTransientEffects(state: GameState): void {
  for (const c of state.callouts) {
    c.life -= 1;
    c.y -= 0.35;
  }
  state.callouts = state.callouts.filter((c) => c.life > 0);

  for (const g of state.afterimages) {
    g.alpha -= 0.085;
  }
  state.afterimages = state.afterimages.filter((g) => g.alpha > 0.03);

  for (const d of state.dustPuffs) {
    d.x += d.vx;
    d.y += d.vy;
    d.vx *= 0.92;
    d.life -= 1;
    d.alpha = Math.max(0, (d.life / d.maxLife) * 0.6);
  }
  state.dustPuffs = state.dustPuffs.filter((d) => d.life > 0);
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
  key: 'light' | 'heavy' | 'kick' | 'special1' | 'special2' | 'super' | 'throwBtn' | 'exBtn',
): boolean {
  return Boolean(input[key]) && !Boolean(prev[key]);
}

/** Normals that a late X + A (Light + Kick) chord may convert into a Throw during startup. */
const CHORD_THROW_SOURCE_MOVES: ReadonlySet<MoveId> = new Set<MoveId>([
  'light',
  'kick',
  'forwardLight',
  'forwardKick',
  'crouchLight',
  'sweep',
]);

/** Order used when B is pressed again during a Special hit to continue the Rekka chain. */
const REKKA_B_ORDER: readonly MoveId[] = ['special1', 'specialFwd', 'special2', 'specialDown'];

/**
 * Throw input: LB / throw key, or X + A (Light + Kick). The X + A chord is lenient:
 * both buttons held with one freshly pressed, or the second button freshly pressed within
 * THROW_CHORD_WINDOW_FRAMES of the first.
 */
function isThrowTriggered(fighter: FighterState, input: InputState, frame: number): boolean {
  const prev = fighter.prevInput;
  if (justPressed(input, prev, 'throwBtn')) return true;
  const pressedLight = justPressed(input, prev, 'light');
  const pressedKick = justPressed(input, prev, 'kick');
  if (!pressedLight && !pressedKick) return false;
  if (input.light && input.kick) return true;
  return isLateThrowChord(fighter, input, frame);
}

/** True when only the lenient (staggered) part of the X + A chord fired this frame. */
function isLateThrowChord(fighter: FighterState, input: InputState, frame: number): boolean {
  const prev = fighter.prevInput;
  if (justPressed(input, prev, 'light') && !input.kick) {
    return frame - fighter.lastKickPressFrame <= THROW_CHORD_WINDOW_FRAMES;
  }
  if (justPressed(input, prev, 'kick') && !input.light) {
    return frame - fighter.lastLightPressFrame <= THROW_CHORD_WINDOW_FRAMES;
  }
  return false;
}

/**
 * Records fresh X / A presses for the lenient throw chord. A press that completed a throw
 * chord clears both timestamps so one chord can never fire two throws.
 */
function trackThrowChordPresses(fighter: FighterState, input: InputState, frame: number): void {
  const prev = fighter.prevInput;
  const pressedLight = justPressed(input, prev, 'light');
  const pressedKick = justPressed(input, prev, 'kick');
  if (!pressedLight && !pressedKick) return;
  if (isThrowTriggered(fighter, input, frame)) {
    fighter.lastLightPressFrame = -100;
    fighter.lastKickPressFrame = -100;
    return;
  }
  if (pressedLight) fighter.lastLightPressFrame = frame;
  if (pressedKick) fighter.lastKickPressFrame = frame;
}

/**
 * Pressing B again during a Special hit continues the Special-to-Special Rekka chain:
 * if the requested B variant is the current or an already-chained special, advance to the
 * next unused one instead of silently dropping the input.
 */
function continueRekkaChain(fighter: FighterState, variant: MoveId): MoveId {
  if (
    fighter.state !== 'attack' ||
    !isNonExSpecial(fighter.currentMove) ||
    !fighter.moveHitLanded
  ) {
    return variant;
  }
  const isUsed = (m: MoveId) =>
    m === fighter.currentMove || fighter.usedSpecialChainMoves.includes(m);
  if (!isUsed(variant)) return variant;
  const start = Math.max(0, REKKA_B_ORDER.indexOf(fighter.currentMove as MoveId));
  for (let i = 1; i <= REKKA_B_ORDER.length; i++) {
    const candidate = REKKA_B_ORDER[(start + i) % REKKA_B_ORDER.length];
    if (!isUsed(candidate)) return candidate;
  }
  return variant;
}

function resolveRequestedMove(
  fighter: FighterState,
  input: InputState,
  frame: number,
  allowThrow = true,
): MoveId | null {
  const prev = fighter.prevInput;
  const def = getFighterDef(fighter.fighterId);

  const pressedLight = justPressed(input, prev, 'light');
  const pressedHeavy = justPressed(input, prev, 'heavy');
  const pressedKick = justPressed(input, prev, 'kick');
  const pressedSpecial1 = justPressed(input, prev, 'special1');
  const pressedSpecial2 = justPressed(input, prev, 'special2');
  const pressedSuper = justPressed(input, prev, 'super');
  const pressedEx = justPressed(input, prev, 'exBtn');
  const throwPressed = allowThrow && isThrowTriggered(fighter, input, frame);
  const anyNormal = pressedLight || pressedHeavy || pressedKick;
  const fwdHeld = isForwardPressed(fighter, input);
  const backHeld = isHoldingBack(fighter, input);
  const isGroundSp2Dir = input.up || backHeld || (input.down && !fwdHeld);
  const inNonExSpecial = fighter.state === 'attack' && isNonExSpecial(fighter.currentMove);
  // Y + B chord (Heavy + Special): EX Follow-up on a Special hit, EX Special 2 with Back/Down/Up,
  // otherwise EX Special 1.
  const heavySpecialChord =
    input.heavy && input.special1 && (pressedHeavy || pressedSpecial1);
  const canExFollowupViaYB =
    inNonExSpecial &&
    fighter.moveHitLanded &&
    heavySpecialChord &&
    fighter.superMeter >= EX_FOLLOWUP_METER_COST;
  const inBurstEligible =
    fighter.state === 'attack' && fighter.grounded && isBurstDashEligible(fighter.currentMove);

  const canAirSuperCancel =
    !fighter.grounded &&
    fighter.state === 'attack' &&
    (fighter.currentMove === 'airSpecial1' ||
      fighter.currentMove === 'airSpecial2' ||
      fighter.currentMove === 'exFollowup');

  if (
    pressedSuper &&
    (fighter.grounded || canAirSuperCancel) &&
    fighter.superMeter >= def.moves.super.meterCost
  ) {
    return 'super';
  }

  if (fighter.grounded) {
    // Forward + LT during an eligible Heavy/Special attack is reserved for Burst Dash Cancel (25 meter).
    const isBurstDashChord =
      inBurstEligible &&
      fwdHeld &&
      pressedEx &&
      !input.special1 &&
      !input.special2 &&
      fighter.superMeter >= BURST_DASH_METER_COST;

    // Special hit -> Y + B EX Follow-up (25 meter), the 4-button equivalent of LT.
    if (!isBurstDashChord && canExFollowupViaYB) {
      return 'exFollowup';
    }

    // EX / Overdrive Specials (50 meter): exBtn + direction/special, or heavy + special1/special2.
    if (!isBurstDashChord && fighter.superMeter >= EX_METER_COST) {
      const exSp2ViaExBtn =
        (pressedEx && (input.special2 || input.up || hasMotionDp(fighter, frame))) ||
        (Boolean(input.exBtn) &&
          (pressedSpecial2 ||
            (input.up && pressedSpecial1) ||
            (anyNormal && hasMotionDp(fighter, frame))));
      const exSp2ViaHeavy =
        (input.heavy && input.special2 && (pressedHeavy || pressedSpecial2)) ||
        (heavySpecialChord && isGroundSp2Dir);

      if (exSp2ViaExBtn || exSp2ViaHeavy) {
        return 'exSpecial2';
      }

      const exSp1ViaExBtn =
        (pressedEx && input.special1) ||
        (pressedEx && !input.up && !inNonExSpecial && !(inBurstEligible && fwdHeld)) ||
        (Boolean(input.exBtn) &&
          (pressedSpecial1 || (anyNormal && hasMotionQcf(fighter, frame))));
      const exSp1ViaHeavy = heavySpecialChord;

      if (exSp1ViaExBtn || exSp1ViaHeavy) {
        return 'exSpecial1';
      }
    }

    // Special -> EX Follow-up (25 meter): pressing LT alone on hit of any Special.
    if (
      !isBurstDashChord &&
      inNonExSpecial &&
      pressedEx &&
      !input.special1 &&
      !input.special2 &&
      fighter.superMeter >= EX_FOLLOWUP_METER_COST
    ) {
      return 'exFollowup';
    }

    // Close-range Throw (throwBtn or light+kick).
    if (throwPressed) {
      return 'throw';
    }

    // Specials & Directional Special Variants.
    // B alone: Neutral = SP1, Forward = Forward SP, Back / Down / Up (incl. Down-Back) = SP2,
    // Down-Forward = Down SP. Facing-relative, so P2 (facing left) mirrors correctly.
    if (pressedSpecial2) {
      return 'special2';
    }
    if (anyNormal && hasMotionDp(fighter, frame)) {
      return 'special2';
    }
    if (pressedSpecial1) {
      let variant: MoveId;
      if (isGroundSp2Dir) {
        variant = 'special2';
      } else if (input.down && fwdHeld) {
        variant = 'specialDown';
      } else if (fwdHeld) {
        variant = 'specialFwd';
      } else {
        variant = 'special1';
      }
      return continueRekkaChain(fighter, variant);
    }
    if (anyNormal && hasMotionQcf(fighter, frame)) {
      return 'special1';
    }

    // Crouching Command Normals
    if (input.down && pressedHeavy) {
      return 'crouchHeavy';
    }
    if (input.down && pressedKick) {
      return 'sweep';
    }
    if (input.down && pressedLight) {
      return 'crouchLight';
    }

    // Forward Command Normals
    if (fwdHeld && !input.down && !input.up && pressedHeavy) {
      return 'forwardHeavy';
    }
    if (fwdHeld && !input.down && !input.up && pressedKick) {
      return 'forwardKick';
    }
    if (fwdHeld && !input.down && !input.up && pressedLight) {
      return 'forwardLight';
    }

    // Neutral Normals & Target Rapid Strings (X -> X -> X, A -> A -> Y, X -> A -> Y)
    if (pressedHeavy) {
      if (fighter.state === 'attack' && fighter.currentMove === 'kick2') {
        return 'kickFinisher';
      }
      return 'heavy';
    }
    if (pressedKick) {
      if (fighter.state === 'attack' && fighter.currentMove === 'kick') {
        return 'kick2';
      }
      return 'kick';
    }
    if (pressedLight) {
      if (fighter.state === 'attack' && fighter.currentMove === 'light') {
        return 'light2';
      }
      if (fighter.state === 'attack' && fighter.currentMove === 'light2') {
        return 'light3';
      }
      return 'light';
    }
  } else {
    // Airborne: EX Follow-up after Air Special -> LT or Y + B (25 meter)
    if (
      inNonExSpecial &&
      pressedEx &&
      !input.special1 &&
      !input.special2 &&
      fighter.superMeter >= EX_FOLLOWUP_METER_COST
    ) {
      return 'exFollowup';
    }
    if (canExFollowupViaYB) {
      return 'exFollowup';
    }
    if (fighter.superMeter >= EX_METER_COST && !def.moves.exSpecial2.groundOnly) {
      const airExSp2 =
        (pressedEx && (input.special2 || input.up)) ||
        (Boolean(input.exBtn) && pressedSpecial2) ||
        (input.heavy && input.special2 && (pressedHeavy || pressedSpecial2)) ||
        (heavySpecialChord && (input.down || backHeld || input.up));
      if (airExSp2) {
        return 'exSpecial2';
      }
    }
    if (pressedSpecial2) {
      return 'airSpecial2';
    }
    if (pressedSpecial1) {
      return input.down || backHeld ? 'airSpecial2' : 'airSpecial1';
    }
    if (pressedHeavy) {
      return 'airHeavy';
    }
    if (pressedKick) {
      return 'airKick';
    }
    if (pressedLight) {
      return 'airLight';
    }
  }

  return null;
}

function bufferSpecialCancelInputs(
  fighter: FighterState,
  input: InputState,
  frame: number,
): void {
  const fwd = isForwardPressed(fighter, input);
  const prevFwd = isForwardPressed(fighter, fighter.prevInput);

  // Buffer Jump-Cancel on fresh Up press (works during hitstop and launcher hit windows).
  if (input.up && !fighter.prevInput.up) {
    fighter.jumpCancelBufferFrames = INPUT_BUFFER_FRAMES;
  }

  // Buffer Burst Dash Cancel via Forward + LT (exBtn) while in an attack.
  const pressedEx = justPressed(input, fighter.prevInput, 'exBtn');
  if (
    fighter.state === 'attack' &&
    fighter.grounded &&
    fwd &&
    pressedEx &&
    !input.special1 &&
    !input.special2
  ) {
    fighter.burstDashBufferFrames = INPUT_BUFFER_FRAMES;
  }

  // Also record double-tap Forward during attacks/hitstop for Burst Dash Cancel.
  if (fighter.state === 'attack' && fighter.grounded && !input.up && !input.down && fwd && !prevFwd) {
    if (
      fighter.lastTapDir === 'forward' &&
      frame - fighter.lastTapFrame <= DASH_DOUBLE_TAP_WINDOW
    ) {
      fighter.lastTapDir = null;
      fighter.burstDashBufferFrames = INPUT_BUFFER_FRAMES;
    } else {
      fighter.lastTapDir = 'forward';
      fighter.lastTapFrame = frame;
    }
  }
}

function bufferMoveInput(fighter: FighterState, input: InputState, frame: number): void {
  // Prune expired entries first.
  fighter.inputBuffer = fighter.inputBuffer.filter((e) => e.expiresFrame >= frame);

  bufferSpecialCancelInputs(fighter, input, frame);

  const requested = resolveRequestedMove(fighter, input, frame);
  if (requested) {
    fighter.inputBuffer.push({
      move: requested,
      frame,
      expiresFrame: frame + INPUT_BUFFER_FRAMES,
    });
  }

  // A staggered X ... A chord also buffers the plain normal, so if the first normal already
  // connected the X > A target string / gatling still works instead of being eaten by the throw.
  if (requested === 'throw' && isLateThrowChord(fighter, input, frame)) {
    const fallback = resolveRequestedMove(fighter, input, frame, false);
    if (fallback && fallback !== 'throw') {
      fighter.inputBuffer.push({
        move: fallback,
        frame,
        expiresFrame: frame + INPUT_BUFFER_FRAMES,
      });
    }
  }
}

function pickBufferedMove(
  fighter: FighterState,
  frame: number,
  predicate: (entry: BufferedMoveEntry) => boolean,
): MoveId | null {
  fighter.inputBuffer = fighter.inputBuffer.filter((e) => e.expiresFrame >= frame);
  let best: MoveId | null = null;
  let bestScore = -1;
  for (const entry of fighter.inputBuffer) {
    if (!predicate(entry)) continue;
    const score = MOVE_PRIORITY[entry.move] * 1000 + entry.frame;
    if (score > bestScore) {
      bestScore = score;
      best = entry.move;
    }
  }
  return best;
}

function isForwardPressed(fighter: FighterState, input: InputState): boolean {
  return fighter.facing === 1 ? input.right : input.left;
}

function isHoldingBack(fighter: FighterState, input: InputState): boolean {
  return fighter.facing === 1 ? input.left : input.right;
}

function handleTapAndParryInputs(
  fighter: FighterState,
  input: InputState,
  frame: number,
): 'dashForward' | 'dashBackward' | null {
  const fwd = isForwardPressed(fighter, input);
  const prevFwd = isForwardPressed(fighter, fighter.prevInput);
  const back = isHoldingBack(fighter, input);
  const prevBack = isHoldingBack(fighter, fighter.prevInput);
  const pureHorizontal = !input.up && !input.down;

  // Fresh forward tap opens 6-frame Perfect Parry window when grounded in parryable states.
  const canOpenParry =
    fighter.grounded &&
    (fighter.state === 'idle' ||
      fighter.state === 'walkForward' ||
      fighter.state === 'walkBackward' ||
      fighter.state === 'crouch' ||
      fighter.state === 'parry');

  if (fwd && !prevFwd && pureHorizontal && canOpenParry) {
    fighter.parryWindowFrames = PARRY_WINDOW_FRAMES;
  }

  // Double-tap forward / backdash detection from neutral / walk states.
  // (Double-tap forward during attacks is handled in bufferSpecialCancelInputs for Burst Dash Cancel.)
  const canDash =
    fighter.grounded &&
    (fighter.state === 'idle' ||
      fighter.state === 'walkForward' ||
      fighter.state === 'walkBackward');

  if (!pureHorizontal || fighter.state === 'attack') {
    return null;
  }

  if (fwd && !prevFwd) {
    if (
      canDash &&
      fighter.lastTapDir === 'forward' &&
      frame - fighter.lastTapFrame <= DASH_DOUBLE_TAP_WINDOW
    ) {
      fighter.lastTapDir = null;
      return 'dashForward';
    }
    fighter.lastTapDir = 'forward';
    fighter.lastTapFrame = frame;
  } else if (back && !prevBack) {
    if (
      canDash &&
      fighter.lastTapDir === 'backward' &&
      frame - fighter.lastTapFrame <= DASH_DOUBLE_TAP_WINDOW
    ) {
      fighter.lastTapDir = null;
      return 'dashBackward';
    }
    fighter.lastTapDir = 'backward';
    fighter.lastTapFrame = frame;
  }

  return null;
}

function startDash(
  state: GameState,
  fighter: FighterState,
  dashType: 'dashForward' | 'dashBackward',
): void {
  const def = getFighterDef(fighter.fighterId);
  fighter.state = dashType;
  fighter.stateFrame = 0;
  fighter.currentMove = null;
  fighter.lightChainCount = 0;
  fighter.crouchLightChainCount = 0;
  fighter.specialCancelsUsed = 0;
  fighter.usedSpecialChainMoves = [];
  fighter.parryWindowFrames = 0;
  fighter.isBurstDash = false;

  if (dashType === 'dashForward') {
    fighter.dashFrames = DASH_FORWARD_FRAMES;
    fighter.vx = fighter.facing * def.walkForwardSpeed * 2.55;
    emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 4);
    emitAfterimage(state, fighter, 'walk', 1, def.accentColor, 0.58);
  } else {
    fighter.dashFrames = DASH_BACKWARD_FRAMES;
    fighter.invincibleFrames = Math.max(fighter.invincibleFrames, DASH_BACKWARD_INVULN_FRAMES);
    fighter.vx = -fighter.facing * def.walkBackwardSpeed * 2.65;
    emitDustPuff(state, fighter.x, GROUND_Y, (-fighter.facing) as Facing, 4);
    emitAfterimage(state, fighter, 'walk', 2, def.secondaryColor, 0.58);
  }
}

function startBurstDashCancel(
  state: GameState,
  fighter: FighterState,
  opponent: FighterState,
): void {
  const def = getFighterDef(fighter.fighterId);
  fighter.superMeter = Math.max(0, fighter.superMeter - BURST_DASH_METER_COST);
  fighter.trainingMeterIdleFrames = 0;

  fighter.state = 'dashForward';
  fighter.stateFrame = 0;
  fighter.currentMove = null;
  fighter.moveFrame = 0;
  fighter.moveConnected = false;
  fighter.moveHitLanded = false;
  fighter.consumedHitIds = [];
  fighter.armorHitsRemaining = 0;
  fighter.lightChainCount = 0;
  fighter.crouchLightChainCount = 0;
  fighter.parryWindowFrames = 0;
  fighter.burstDashBufferFrames = 0;
  fighter.jumpCancelBufferFrames = 0;
  fighter.inputBuffer = [];
  fighter.isBurstDash = true;
  fighter.dashFrames = 10;
  fighter.vx = fighter.facing * def.walkForwardSpeed * 2.9;

  // Give slight bonus hitstun to the opponent so dash-cancel combo extensions link cleanly.
  if (opponent.state === 'hitstun' || opponent.state === 'wallBounce') {
    opponent.hitstunFrames = Math.min(opponent.hitstunFrames + 5, 48);
  }

  emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 5);
  emitAfterimage(state, fighter, 'walk', 1, '#00f5ff', 0.8);
  emitAfterimage(state, fighter, 'walk', 2, '#ffd700', 0.72);
  emitVfx(state, 'burstDash', fighter.x, fighter.y - 72, {
    facing: fighter.facing,
    strength: 'special',
    color: '#00f5ff',
    owner: fighter.playerIndex,
  });
  emitCallout(state, 'BURST DASH!', '#00f5ff', fighter.playerIndex, fighter.x, fighter.y - 154);
  triggerScreenShake(state, 5, 6, fighter.facing);
}

function startJumpCancel(
  state: GameState,
  fighter: FighterState,
  opponent: FighterState,
  input: InputState,
): void {
  const def = getFighterDef(fighter.fighterId);
  fighter.currentMove = null;
  fighter.moveFrame = 0;
  fighter.moveConnected = false;
  fighter.moveHitLanded = false;
  fighter.consumedHitIds = [];
  fighter.armorHitsRemaining = 0;
  fighter.lightChainCount = 0;
  fighter.crouchLightChainCount = 0;
  fighter.jumpCancelBufferFrames = 0;
  fighter.inputBuffer = [];
  fighter.parryWindowFrames = 0;

  fighter.grounded = false;
  fighter.state = 'jump';
  fighter.stateFrame = 0;
  fighter.vy = def.jumpVelocityY * 1.02;

  const manualDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (manualDir !== 0) {
    fighter.vx = manualDir * def.jumpHorizontalSpeed;
  } else {
    // Track gently toward the launched opponent when pressing neutral Up.
    const dx = opponent.x - fighter.x;
    const towardDir = dx >= 0 ? 1 : -1;
    const speedFactor = Math.min(1, Math.abs(dx) / 95);
    fighter.vx = towardDir * def.jumpHorizontalSpeed * Math.max(0.45, speedFactor * 0.82);
  }

  emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 4);
  emitAfterimage(state, fighter, 'specials', 2, '#00f5ff', 0.72);
  emitVfx(state, 'jumpCancel', fighter.x, GROUND_Y - 10, {
    facing: fighter.facing,
    strength: 'heavy',
    color: '#00f5ff',
    owner: fighter.playerIndex,
  });
}

function canCancelInto(
  fighter: FighterState,
  nextMoveId: MoveId,
  entryFrame?: number,
): boolean {
  if (fighter.state !== 'attack' || !fighter.currentMove) {
    return false;
  }
  if (!fighter.moveConnected) {
    return false;
  }
  const allowedTargets = GATLING_CANCEL_MAP[fighter.currentMove];
  if (!allowedTargets || !allowedTargets.includes(nextMoveId)) {
    return false;
  }
  if (fighter.currentMove === 'light' && nextMoveId === 'light') {
    if (fighter.lightChainCount >= 2) {
      return false;
    }
    if (entryFrame !== undefined && entryFrame <= fighter.moveStartFrame) {
      return false;
    }
  }
  if (fighter.currentMove === 'crouchLight' && nextMoveId === 'crouchLight') {
    if (fighter.crouchLightChainCount >= 2) {
      return false;
    }
    if (entryFrame !== undefined && entryFrame <= fighter.moveStartFrame) {
      return false;
    }
  }

  // Special-to-Special Rekka cancel: require hit landed and prevent infinite loops.
  if (isNonExSpecial(fighter.currentMove) && isNonExSpecial(nextMoveId)) {
    if (!fighter.moveHitLanded) {
      return false;
    }
    if (nextMoveId === fighter.currentMove) {
      return false;
    }
    if (fighter.specialCancelsUsed >= MAX_SPECIAL_CHAIN_CANCELS) {
      return false;
    }
    if (fighter.usedSpecialChainMoves.includes(nextMoveId)) {
      return false;
    }
  }

  // Special -> EX Follow-up (25 meter) requires hit landed.
  if (nextMoveId === 'exFollowup') {
    if (!fighter.moveHitLanded) {
      return false;
    }
  }

  const def = getFighterDef(fighter.fighterId);
  const nextMove = def.moves[nextMoveId];

  // Allow Super cancel out of Air Specials / airborne EX Follow-up!
  const allowAirSuper =
    nextMoveId === 'super' &&
    (fighter.currentMove === 'airSpecial1' ||
      fighter.currentMove === 'airSpecial2' ||
      fighter.currentMove === 'exFollowup');

  if (nextMove.groundOnly && !fighter.grounded && !allowAirSuper) {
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
  const resolved = resolveNeutralFallback(moveId);
  if (!resolved) return false;
  const def = getFighterDef(fighter.fighterId);
  const move = def.moves[resolved];
  if (fighter.superMeter < move.meterCost) {
    return false;
  }
  if (move.groundOnly && !fighter.grounded) {
    return false;
  }
  if (move.airOnly && fighter.grounded) {
    return false;
  }
  if (fighter.state === 'dashForward') {
    return fighter.isBurstDash ? fighter.stateFrame >= 1 : fighter.stateFrame >= 3;
  }
  if (fighter.state === 'parry') {
    return fighter.stateFrame >= 2;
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

function startMove(
  state: GameState,
  fighter: FighterState,
  moveId: MoveId,
  isCancel = false,
): void {
  const def = getFighterDef(fighter.fighterId);
  const move: MoveDefinition = def.moves[moveId];
  const prevMove = fighter.currentMove;

  const isReversal =
    fighter.reversalWindowFrames > 0 &&
    (move.category === 'special' || move.category === 'super');
  fighter.reversalWindowFrames = 0;

  if (move.meterCost > 0) {
    fighter.superMeter = Math.max(0, fighter.superMeter - move.meterCost);
    fighter.trainingMeterIdleFrames = 0;
  }
  if (move.meterGainOnWhiff > 0) {
    gainMeter(fighter, move.meterGainOnWhiff);
  }

  fighter.chainLink = nextChainLink(prevMove, fighter.chainLink, moveId, isCancel);

  if (moveId === 'light') {
    fighter.lightChainCount =
      isCancel && prevMove === 'light' ? fighter.lightChainCount + 1 : 1;
  } else if (moveId === 'light2') {
    fighter.lightChainCount = 2;
  } else if (moveId === 'light3') {
    fighter.lightChainCount = 3;
  } else {
    fighter.lightChainCount = 0;
  }

  if (moveId === 'crouchLight') {
    fighter.crouchLightChainCount =
      isCancel && prevMove === 'crouchLight' ? fighter.crouchLightChainCount + 1 : 1;
  } else {
    fighter.crouchLightChainCount = 0;
  }

  if (isCancel && prevMove && isNonExSpecial(prevMove) && isNonExSpecial(moveId)) {
    fighter.specialCancelsUsed += 1;
    if (!fighter.usedSpecialChainMoves.includes(prevMove)) {
      fighter.usedSpecialChainMoves.push(prevMove);
    }
    if (!fighter.usedSpecialChainMoves.includes(moveId)) {
      fighter.usedSpecialChainMoves.push(moveId);
    }
  } else if (!isCancel || !isNonExSpecial(moveId)) {
    fighter.specialCancelsUsed = 0;
    fighter.usedSpecialChainMoves = [];
  }

  fighter.moveStartFrame = state.frame;
  fighter.chordThrowEligibleUntil =
    !isCancel && fighter.grounded && CHORD_THROW_SOURCE_MOVES.has(moveId)
      ? state.frame + THROW_CHORD_WINDOW_FRAMES
      : -1;
  fighter.isBurstDash = false;
  fighter.jumpCancelBufferFrames = 0;
  fighter.burstDashBufferFrames = 0;

  fighter.inputBuffer = [];
  fighter.parryWindowFrames = 0;
  fighter.dashFrames = 0;
  fighter.parryFrames = 0;
  fighter.stateFrame = 0;
  fighter.currentMove = moveId;
  fighter.lastActionMoveId = moveId;
  fighter.moveFrame = 0;
  fighter.moveConnected = false;
  fighter.moveHitLanded = false;
  fighter.consumedHitIds = [];
  fighter.projectileSpawned = false;
  fighter.throwGrabConnected = false;
  fighter.armorHitsRemaining = move.armorFrames ? (move.armorFrames.maxHits ?? 1) : 0;

  if (move.isThrow) {
    fighter.state = 'throwAttempt';
    if (fighter.grounded) {
      fighter.vx = 0;
    }
    return;
  }

  fighter.state = 'attack';
  if (fighter.grounded) {
    const opponent = state.fighters[1 - fighter.playerIndex];
    const dist = Math.abs(opponent.x - fighter.x);
    if (isCancel && isChainNormal(moveId) && dist <= CHAIN_MICRO_STEP_RANGE) {
      const stepSpeed = move.microStepVx ?? CHAIN_MICRO_STEP_DEFAULTS[moveId] ?? 5.5;
      fighter.vx = fighter.facing * stepSpeed;
    } else {
      fighter.vx = 0;
    }
  } else if (moveId === 'exFollowup') {
    // Give airborne EX Follow-up a crisp hover lunge toward opponent
    fighter.vy = Math.min(fighter.vy, -4.5);
    fighter.vx = fighter.facing * 7.5;
  }

  // Clear direction buffer after executing a special or super to avoid accidental double triggers.
  if (move.category !== 'normal') {
    fighter.directionBuffer = [];
  }

  if (isReversal) {
    emitCallout(
      state,
      'REVERSAL!',
      '#d946ef',
      fighter.playerIndex,
      fighter.x,
      fighter.y - 164,
    );
  }

  if (move.isEx) {
    emitVfx(state, 'exFlash', fighter.x, fighter.y - 84, {
      facing: fighter.facing,
      strength: 'special',
      color: '#ffd700',
      label: move.displayName,
      owner: fighter.playerIndex,
    });
    emitCallout(state, 'EX!', '#ffd700', fighter.playerIndex, fighter.x, fighter.y - 150);
    emitAfterimage(state, fighter, move.anim.sheet, move.anim.frameIndex, '#ffd700', 0.8);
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
      color: move.isEx ? '#ffd700' : def.accentColor,
      label: move.displayName,
      owner: fighter.playerIndex,
    });
  }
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

function canDefenderParry(defender: FighterState): boolean {
  if (!defender.grounded || defender.parryWindowFrames <= 0) {
    return false;
  }
  return (
    defender.state === 'idle' ||
    defender.state === 'walkForward' ||
    defender.state === 'walkBackward' ||
    defender.state === 'crouch' ||
    defender.state === 'parry'
  );
}

function hasActiveSuperArmor(defender: FighterState, incomingStrength: MoveStrength): boolean {
  if (incomingStrength === 'super') return false;
  if (defender.state !== 'attack' || !defender.currentMove || defender.armorHitsRemaining <= 0) {
    return false;
  }
  const move = getFighterDef(defender.fighterId).moves[defender.currentMove];
  if (!move.armorFrames) return false;
  return (
    defender.moveFrame >= move.armorFrames.start &&
    defender.moveFrame < move.armorFrames.end
  );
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
  wallBounce?: boolean;
  launcher?: boolean;
  hitHeight: HitHeight;
  hitstop: number;
  strength: MoveStrength;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  attackerFacing: Facing;
  isProjectile: boolean;
  sourceMoveId?: MoveId;
  contactX: number;
  contactY: number;
}

type HitOutcome = 'parried' | 'armored' | 'blocked' | 'hit';

function applyHitResolution(
  state: GameState,
  attacker: FighterState,
  defender: FighterState,
  defenderInput: InputState,
  payload: HitPayload,
): HitOutcome {
  const attackerDef = getFighterDef(attacker.fighterId);
  const contactMoveId =
    payload.sourceMoveId ?? attacker.currentMove ?? attacker.lastActionMoveId ?? null;

  // 1. Perfect Parry / Just Guard (zero damage, zero chip, +15 meter, 8f parry hitstop, PARRY! callout)
  if (canDefenderParry(defender)) {
    attacker.lastContactMoveId = contactMoveId;
    attacker.lastContactOutcome = 'parry';
    attacker.lastContactFrame = state.frame;
    defender.state = 'parry';
    defender.stateFrame = 0;
    defender.parryFrames = PARRY_RECOVERY_FRAMES;
    defender.parryWindowFrames = 0;
    defender.currentMove = null;
    defender.flashTimer = 8;
    defender.vx = payload.attackerFacing * 2.2;

    gainMeter(defender, PARRY_METER_GAIN);

    state.hitstopFrames = Math.max(state.hitstopFrames, PARRY_HITSTOP_FRAMES);
    triggerScreenShake(state, 4, 6, payload.attackerFacing);

    emitVfx(state, 'parrySpark', payload.contactX, payload.contactY, {
      facing: payload.attackerFacing,
      strength: 'special',
      color: '#00f5ff',
      owner: defender.playerIndex,
    });
    emitCallout(
      state,
      'PARRY!',
      '#00f5ff',
      defender.playerIndex,
      defender.x,
      defender.y - 148,
    );
    return 'parried';
  }

  // 2. Super Armor absorption (Gaius Oni Charge / EX Oni Crusher)
  if (hasActiveSuperArmor(defender, payload.strength)) {
    attacker.lastContactMoveId = contactMoveId;
    attacker.lastContactOutcome = 'armor';
    attacker.lastContactFrame = state.frame;
    defender.armorHitsRemaining -= 1;
    const armorDamage = Math.max(1, Math.round(payload.damage * 0.5));
    defender.health = Math.max(0, defender.health - armorDamage);
    defender.flashTimer = 6;
    defender.trainingHpIdleFrames = 0;
    defender.trainingGuardIdleFrames = 0;

    gainMeter(attacker, Math.ceil(payload.meterGainOnHit * 0.5));
    state.hitstopFrames = Math.max(state.hitstopFrames, 5);
    triggerScreenShake(state, 5, 6, payload.attackerFacing);

    emitVfx(state, 'armorHit', payload.contactX, payload.contactY, {
      facing: payload.attackerFacing,
      strength: payload.strength,
      color: '#ffb703',
      owner: defender.playerIndex,
    });
    return 'armored';
  }

  // 3. Normal High/Low Guard
  const guard = canDefenderBlock(defender, defenderInput, payload.hitHeight);
  if (guard.blocked) {
    attacker.lastContactMoveId = contactMoveId;
    attacker.lastContactOutcome = 'block';
    attacker.lastContactFrame = state.frame;
    defender.state = guard.crouchBlock ? 'blockCrouch' : 'blockStand';
    defender.stateFrame = 0;
    defender.blockstunFrames = payload.blockstun;
    defender.currentMove = null;
    defender.flashTimer = 4;
    defender.trainingGuardIdleFrames = 0;

    if (payload.chipDamage > 0) {
      defender.health = Math.max(0, defender.health - payload.chipDamage);
      defender.trainingHpIdleFrames = 0;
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
    triggerScreenShake(
      state,
      Math.max(2, getShakeForStrength(payload.strength).intensity * 0.45),
      5,
      payload.attackerFacing,
    );

    emitVfx(state, 'blockSpark', payload.contactX, payload.contactY, {
      facing: payload.attackerFacing,
      strength: payload.strength,
      color: '#66d9ff',
      owner: attacker.playerIndex,
    });
    return 'blocked';
  }

  // 4. Clean Hit! Check Counter Hit / Punish / First Attack before mutating defender state.
  let isCounterHit = false;
  let isPunish = false;

  if (defender.state === 'attack' && defender.currentMove) {
    const defMove = getFighterDef(defender.fighterId).moves[defender.currentMove];
    if (defender.moveFrame < defMove.startup) {
      isCounterHit = true;
    } else if (defender.moveFrame >= defMove.startup + defMove.active) {
      isPunish = true;
    }
  } else if (defender.state === 'throwAttempt' && !defender.throwGrabConnected) {
    const defThrow = getFighterDef(defender.fighterId).moves.throw;
    if (defender.moveFrame < defThrow.startup) {
      isCounterHit = true;
    } else if (defender.moveFrame >= defThrow.startup + defThrow.active) {
      isPunish = true;
    }
  }

  if (!state.firstAttackAwarded) {
    state.firstAttackAwarded = true;
    gainMeter(attacker, 5);
    emitCallout(
      state,
      'FIRST ATTACK!',
      '#ffd447',
      attacker.playerIndex,
      attacker.x,
      attacker.y - 160,
    );
  }

  if (isCounterHit) {
    emitCallout(
      state,
      'COUNTER!',
      '#ff3b30',
      attacker.playerIndex,
      payload.contactX,
      payload.contactY - 46,
    );
  } else if (isPunish) {
    emitCallout(
      state,
      'PUNISH!',
      '#ff9f1c',
      attacker.playerIndex,
      payload.contactX,
      payload.contactY - 46,
    );
  }

  const continuingCombo =
    defender.state === 'hitstun' ||
    defender.state === 'knockdown' ||
    defender.state === 'wallBounce' ||
    defender.comboHitsTaken > 0;
  const wasAirborneJuggle =
    !defender.grounded &&
    (defender.state === 'hitstun' || defender.state === 'wallBounce');

  if (continuingCombo) {
    defender.comboHitsTaken += 1;
  } else {
    defender.comboHitsTaken = 1;
    defender.wallBounceUsed = false;
    defender.juggleCount = 0;
    attacker.comboDamage = 0;
  }

  const counterMultiplier = isCounterHit ? 1.15 : 1.0;
  const scale = getComboDamageScale(defender.comboHitsTaken, payload.strength);
  const scaledDamage = Math.max(1, Math.round(payload.damage * counterMultiplier * scale));
  const effectiveHitstun = payload.hitstun + (isCounterHit ? 6 : 0);
  // Long combos (OVERDRIVE 10+ / GODLIKE 15+) earn +1 / +2 hitstop for extra weight. Hitstop
  // freezes both fighters equally, so frame advantage and combo routes are unaffected.
  let effectiveHitstop =
    payload.hitstop + (isCounterHit ? 4 : 0) + comboHitstopBonus(defender.comboHitsTaken);

  defender.health = Math.max(0, defender.health - scaledDamage);
  defender.trainingHpIdleFrames = 0;
  defender.trainingGuardIdleFrames = 0;
  attacker.lastContactMoveId = contactMoveId;
  attacker.lastContactOutcome = isCounterHit ? 'counter' : 'hit';
  attacker.lastContactFrame = state.frame;
  if (state.mode === 'training' && state.trainingConfig.dummyGuard === 'afterFirstHit') {
    defender.trainingGuardActive = true;
  }

  attacker.comboCount = defender.comboHitsTaken;
  attacker.comboDamage += scaledDamage;
  attacker.comboDisplayTimer = 90;

  gainMeter(attacker, payload.meterGainOnHit);
  gainMeter(defender, Math.max(2, Math.round(scaledDamage * 0.08)));

  defender.currentMove = null;
  defender.lightChainCount = 0;
  defender.crouchLightChainCount = 0;
  defender.specialCancelsUsed = 0;
  defender.usedSpecialChainMoves = [];
  defender.isBurstDash = false;
  defender.consumedHitIds = [];
  defender.blockstunFrames = 0;
  defender.parryWindowFrames = 0;
  defender.parryFrames = 0;
  defender.dashFrames = 0;
  defender.armorHitsRemaining = 0;
  defender.flashTimer = 6;
  defender.stateFrame = 0;
  defender.lastHitDir = attacker.facing;

  // Check Corner Wall Bounce (once per combo when near stage wall, or on wall impact during flight)
  const nearRightWall =
    payload.attackerFacing === 1 && STAGE_RIGHT_BOUND - defender.x < WALL_BOUNCE_DISTANCE;
  const nearLeftWall =
    payload.attackerFacing === -1 && defender.x - STAGE_LEFT_BOUND < WALL_BOUNCE_DISTANCE;

  if (payload.wallBounce && !defender.wallBounceUsed && (nearRightWall || nearLeftWall)) {
    if (wasAirborneJuggle && defender.juggleCount < MAX_JUGGLE_HITS) {
      defender.juggleCount += 1;
    }
    defender.wallBounceUsed = true;
    defender.pendingWallBounce = false;
    defender.state = 'wallBounce';
    defender.wallBounceFrames = 38;
    defender.hitstunFrames = 38;
    defender.knockdownFrames = 0;
    defender.vx = -payload.attackerFacing * 6.8;
    defender.vy = -12.8;
    defender.grounded = false;
    effectiveHitstop += 3;

    const wallX = nearRightWall ? STAGE_RIGHT_BOUND : STAGE_LEFT_BOUND;
    emitVfx(state, 'wallBounce', wallX, defender.y - 72, {
      facing: (-payload.attackerFacing) as Facing,
      strength: 'special',
      color: '#ff7b00',
      owner: attacker.playerIndex,
    });
    emitCallout(
      state,
      'WALL BOUNCE!',
      '#ff7b00',
      attacker.playerIndex,
      defender.x,
      defender.y - 148,
    );
    triggerScreenShake(state, 12, 12, payload.attackerFacing, 1);
  } else if (wasAirborneJuggle) {
    if (payload.wallBounce && !defender.wallBounceUsed) {
      defender.pendingWallBounce = true;
    }
    if (defender.juggleCount < MAX_JUGGLE_HITS) {
      defender.juggleCount += 1;
      const juggleStep = defender.juggleCount - 1;
      if (payload.knockdown && !payload.launcher) {
        defender.vx = payload.attackerFacing * Math.min(payload.knockbackX, 11.0);
        defender.vy = payload.knockbackY < 0 ? payload.knockbackY : -8.5;
        defender.grounded = false;
        defender.state = 'knockdown';
        defender.knockdownFrames = Math.max(28, effectiveHitstun);
        defender.hitstunFrames = 0;
      } else {
        const isAirRaveFollowup = !attacker.grounded && !payload.isProjectile;
        const basePopVy = payload.launcher
          ? Math.min(payload.knockbackY < 0 ? payload.knockbackY : -12.0, -10.5)
          : isAirRaveFollowup
            ? Math.min(payload.knockbackY < 0 ? payload.knockbackY : -9.0, -8.8)
            : payload.knockbackY < 0
              ? Math.min(payload.knockbackY, -9.0)
              : -10.2;
        const scaledPopVy = Math.min(
          isAirRaveFollowup ? -6.6 : -6.0,
          basePopVy + juggleStep * (isAirRaveFollowup ? 0.42 : 0.65),
        );
        const juggleVx = Math.min(
          payload.knockbackX,
          isAirRaveFollowup ? 3.2 : payload.launcher ? 4.5 : 5.5,
        );
        defender.vx = payload.attackerFacing * juggleVx;
        defender.vy = scaledPopVy;
        defender.grounded = false;
        defender.state = 'hitstun';
        defender.hitstunFrames = Math.max(effectiveHitstun, 32);
      }
    } else if (payload.strength === 'super' && !payload.knockdown) {
      defender.vx = payload.attackerFacing * Math.min(payload.knockbackX, 4.5);
      defender.vy = -5.5;
      defender.grounded = false;
      defender.state = 'hitstun';
      defender.hitstunFrames = Math.max(effectiveHitstun, 24);
    } else {
      defender.vx = payload.attackerFacing * Math.max(payload.knockbackX, 6.0);
      defender.vy = Math.max(defender.vy, -3.5);
      defender.grounded = false;
      defender.state = 'knockdown';
      defender.knockdownFrames = Math.max(28, effectiveHitstun);
      defender.hitstunFrames = 0;
    }
  } else {
    if (payload.wallBounce && !defender.wallBounceUsed) {
      defender.pendingWallBounce = true;
    }
    defender.vx = payload.attackerFacing * payload.knockbackX;
    if (payload.knockbackY < 0) {
      defender.vy = payload.knockbackY;
      defender.grounded = false;
    } else if (!defender.grounded) {
      defender.vy = Math.min(defender.vy, -8.5);
    }

    if (payload.knockdown && !payload.launcher) {
      defender.state = 'knockdown';
      defender.knockdownFrames = Math.max(28, effectiveHitstun);
      defender.hitstunFrames = 0;
    } else {
      defender.state = 'hitstun';
      defender.hitstunFrames = payload.launcher
        ? Math.max(effectiveHitstun, 38)
        : effectiveHitstun;
    }
  }

  // Gentle Air Rave hover buoyancy for airborne attacker on air normal hit so j.X -> j.A -> j.Y -> Air Special connects smoothly.
  if (
    !attacker.grounded &&
    !payload.isProjectile &&
    attacker.state === 'attack' &&
    (attacker.currentMove === 'airLight' ||
      attacker.currentMove === 'airKick' ||
      attacker.currentMove === 'airHeavy' ||
      attacker.currentMove === 'jumpAttack')
  ) {
    attacker.vy = Math.min(attacker.vy, -5.8);
    const dxToDef = defender.x - attacker.x;
    const chaseDir = dxToDef >= 0 ? 1 : -1;
    attacker.vx = chaseDir * Math.min(4.2, Math.max(2.0, Math.abs(dxToDef) * 0.055));
  }

  if (!payload.isProjectile && Math.abs(defender.x - attacker.x) < 190) {
    const pinnedLeft =
      payload.attackerFacing === -1 && defender.x <= STAGE_LEFT_BOUND + CORNER_MARGIN;
    const pinnedRight =
      payload.attackerFacing === 1 && defender.x >= STAGE_RIGHT_BOUND - CORNER_MARGIN;
    if (pinnedLeft || pinnedRight) {
      attacker.vx = -payload.attackerFacing * payload.knockbackX * 0.75;
    }
  }

  state.hitstopFrames = Math.max(state.hitstopFrames, effectiveHitstop);
  const shake = getShakeForStrength(payload.strength);
  triggerScreenShake(state, shake.intensity, shake.frames, payload.attackerFacing);

  emitVfx(state, 'hitSpark', payload.contactX, payload.contactY, {
    facing: payload.attackerFacing,
    strength: payload.strength,
    color: attackerDef.accentColor,
    owner: attacker.playerIndex,
  });

  return 'hit';
}

function executeThrowTech(
  state: GameState,
  f0: FighterState,
  f1: FighterState,
): void {
  const midX = (f0.x + f1.x) / 2;
  const midY = GROUND_Y - 82;

  for (const f of [f0, f1]) {
    f.state = 'throwTech';
    f.stateFrame = 0;
    f.currentMove = null;
    f.moveFrame = 0;
    f.throwGrabConnected = false;
    f.throwTechWindowFrames = 0;
    f.thrownFrames = 0;
    f.throwTechFrames = THROW_TECH_RECOIL_FRAMES;
    f.vx = -f.facing * 9.5;
    f.vy = 0;
    f.grounded = true;
    f.flashTimer = 6;
    f.inputBuffer = [];
  }

  state.hitstopFrames = Math.max(state.hitstopFrames, 6);
  triggerScreenShake(state, 5, 7, 1);

  emitVfx(state, 'throwTech', midX, midY, {
    strength: 'heavy',
    color: '#7cf7ff',
  });
  emitCallout(state, 'TECH!', '#7cf7ff', 0, midX, midY - 66);
}

function completeThrowSlam(
  state: GameState,
  attacker: FighterState,
  defender: FighterState,
): void {
  const def = getFighterDef(attacker.fighterId);
  const move = def.moves.throw;
  const choreo = getThrowChoreography(attacker.fighterId);

  // Align defender to the choreography's final slam coordinate before knockdown launch and VFX.
  defender.x = Math.max(
    STAGE_LEFT_BOUND,
    Math.min(STAGE_RIGHT_BOUND, attacker.x + attacker.facing * choreo.slamOffsetX),
  );

  if (!state.firstAttackAwarded) {
    state.firstAttackAwarded = true;
    gainMeter(attacker, 5);
    emitCallout(
      state,
      'FIRST ATTACK!',
      '#ffd447',
      attacker.playerIndex,
      attacker.x,
      attacker.y - 160,
    );
  }

  defender.health = Math.max(0, defender.health - move.damage);
  defender.trainingHpIdleFrames = 0;
  defender.trainingGuardIdleFrames = 0;
  attacker.lastContactMoveId = 'throw';
  attacker.lastContactOutcome = 'hit';
  attacker.lastContactFrame = state.frame;
  if (state.mode === 'training' && state.trainingConfig.dummyGuard === 'afterFirstHit') {
    defender.trainingGuardActive = true;
  }

  attacker.comboCount = 1;
  attacker.comboDamage = move.damage;
  attacker.comboDisplayTimer = 90;
  attacker.moveHitLanded = true;

  gainMeter(attacker, move.meterGainOnHit);
  gainMeter(defender, 6);

  defender.state = 'knockdown';
  defender.stateFrame = 0;
  defender.currentMove = null;
  defender.lightChainCount = 0;
  defender.thrownFrames = 0;
  defender.throwTechWindowFrames = 0;
  defender.knockdownFrames = 32;
  defender.hitstunFrames = 0;
  defender.comboHitsTaken = 1;
  defender.juggleCount = 0;
  defender.lastHitDir = attacker.facing;
  defender.vx = attacker.facing * move.knockbackX;
  defender.vy = move.knockbackY;
  defender.grounded = false;
  defender.flashTimer = 6;

  attacker.state = 'idle';
  attacker.stateFrame = 0;
  attacker.currentMove = null;
  attacker.moveFrame = 0;
  attacker.throwGrabConnected = false;
  attacker.throwTechWindowFrames = 0;
  attacker.vx = 0;

  state.hitstopFrames = Math.max(state.hitstopFrames, choreo.slamHitstop);
  triggerScreenShake(state, choreo.slamShake, 10, attacker.facing, 1);

  emitVfx(state, 'hitSpark', defender.x, GROUND_Y - 56, {
    facing: attacker.facing,
    strength: 'heavy',
    color: def.accentColor,
    owner: attacker.playerIndex,
  });
  if (choreo.slamVfxType) {
    emitVfx(state, choreo.slamVfxType, defender.x, GROUND_Y - 40, {
      facing: attacker.facing,
      strength: 'heavy',
      color: def.accentColor,
      owner: attacker.playerIndex,
    });
  }
  emitDustPuff(state, defender.x, GROUND_Y, attacker.facing, 6);
}

function isDefenderThrowable(defender: FighterState): boolean {
  if (!defender.grounded || defender.invincibleFrames > 0) {
    return false;
  }
  if (
    defender.state === 'ko' ||
    defender.state === 'knockdown' ||
    defender.state === 'wallBounce' ||
    defender.state === 'thrown' ||
    defender.state === 'throwTech' ||
    defender.state === 'victory' ||
    defender.state === 'dashBackward'
  ) {
    return false;
  }
  if (defender.state === 'attack' && defender.currentMove) {
    const defMove = getFighterDef(defender.fighterId).moves[defender.currentMove];
    if (
      defMove.invincibleFrames &&
      defender.moveFrame >= defMove.invincibleFrames.start &&
      defender.moveFrame < defMove.invincibleFrames.end
    ) {
      return false;
    }
  }
  return true;
}

function resolveThrowInteractions(
  state: GameState,
  inputs: [InputState, InputState],
): void {
  const [f0, f1] = state.fighters;
  const dist = Math.abs(f1.x - f0.x);

  // 1. Check active grab hold / 7f tech window / mid-throw beats / slam completion.
  for (let i = 0; i < 2; i++) {
    const attacker = state.fighters[i];
    const defender = state.fighters[1 - i];
    const defenderIdx = (1 - i) as PlayerIndex;

    if (
      attacker.state === 'throwAttempt' &&
      attacker.throwGrabConnected &&
      defender.state === 'thrown'
    ) {
      if (defender.stateFrame <= THROW_TECH_WINDOW_FRAMES) {
        const defenderPressedThrow =
          isThrowTriggered(defender, inputs[defenderIdx], state.frame) ||
          defender.inputBuffer.some(
            (e) => e.move === 'throw' && e.expiresFrame >= state.frame,
          );

        if (defenderPressedThrow) {
          executeThrowTech(state, attacker, defender);
          return;
        }
      }

      if (defender.thrownFrames <= 0) {
        completeThrowSlam(state, attacker, defender);
        return;
      }

      if (defender.stateFrame >= THROW_TECH_WINDOW_FRAMES) {
        const choreo = getThrowChoreography(attacker.fighterId);
        for (let b = 0; b < choreo.beats.length; b++) {
          const beat = choreo.beats[b];
          if (beat.frame === defender.stateFrame) {
            const def = getFighterDef(attacker.fighterId);
            const beatX = Math.max(
              STAGE_LEFT_BOUND,
              Math.min(STAGE_RIGHT_BOUND, attacker.x + attacker.facing * beat.offsetX),
            );
            emitVfx(state, beat.vfxType, beatX, GROUND_Y + beat.offsetY, {
              facing: attacker.facing,
              strength: 'heavy',
              color: def.accentColor,
              owner: attacker.playerIndex,
            });
            triggerScreenShake(
              state,
              beat.shake,
              beat.shakeFrames,
              attacker.facing,
              beat.shakeDirY,
            );
            defender.flashTimer = Math.max(defender.flashTimer, 4);
            if (beat.afterimage) {
              sampleThrowAnim(
                attacker.fighterId,
                defender.fighterId,
                defender.stateFrame,
                state.frame,
                THROW_BEAT_SAMPLE,
              );
              emitAfterimage(
                state,
                attacker,
                THROW_BEAT_SAMPLE.attackerSheet,
                THROW_BEAT_SAMPLE.attackerFrame,
                def.accentColor,
                0.62,
              );
            }
            break;
          }
        }
      }
      return;
    }
  }

  // 2. Simultaneous close-range throwAttempt -> immediate Throw Tech!
  if (
    f0.state === 'throwAttempt' &&
    f1.state === 'throwAttempt' &&
    !f0.throwGrabConnected &&
    !f1.throwGrabConnected
  ) {
    const range = Math.max(
      getFighterDef(f0.fighterId).moves.throw.throwRange ?? THROW_DEFAULT_RANGE,
      getFighterDef(f1.fighterId).moves.throw.throwRange ?? THROW_DEFAULT_RANGE,
    );
    if (dist < range) {
      executeThrowTech(state, f0, f1);
      return;
    }
  }

  // 3. New throw grab connection on active frames of throwAttempt.
  for (let i = 0; i < 2; i++) {
    const attacker = state.fighters[i];
    const defender = state.fighters[1 - i];
    const defenderIdx = (1 - i) as PlayerIndex;

    if (attacker.state !== 'throwAttempt' || attacker.throwGrabConnected) continue;

    const throwMove = getFighterDef(attacker.fighterId).moves.throw;
    const range = throwMove.throwRange ?? THROW_DEFAULT_RANGE;

    if (
      attacker.moveFrame >= throwMove.startup &&
      attacker.moveFrame < throwMove.startup + throwMove.active &&
      dist < range &&
      isDefenderThrowable(defender)
    ) {
      const defenderPressedThrow =
        isThrowTriggered(defender, inputs[defenderIdx], state.frame) ||
        defender.inputBuffer.some(
          (e) => e.move === 'throw' && e.expiresFrame >= state.frame,
        );

      if (defenderPressedThrow) {
        executeThrowTech(state, attacker, defender);
        return;
      }

      // Grab connects; open 7-frame throw tech window before untechable throw sequence plays out.
      const choreo = getThrowChoreography(attacker.fighterId);
      attacker.throwGrabConnected = true;
      attacker.moveConnected = true;
      attacker.stateFrame = 0;
      attacker.throwTechWindowFrames = THROW_TECH_WINDOW_FRAMES;

      defender.state = 'thrown';
      defender.stateFrame = 0;
      defender.currentMove = null;
      defender.moveFrame = 0;
      defender.blockstunFrames = 0;
      defender.hitstunFrames = 0;
      defender.parryWindowFrames = 0;
      defender.thrownFrames = choreo.duration;
      defender.throwTechWindowFrames = THROW_TECH_WINDOW_FRAMES;
      defender.vx = 0;
      defender.x = Math.max(
        STAGE_LEFT_BOUND,
        Math.min(STAGE_RIGHT_BOUND, attacker.x + attacker.facing * 50),
      );
      return;
    }
  }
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
  if (fighter.parryWindowFrames > 0) fighter.parryWindowFrames -= 1;
  if (fighter.reversalWindowFrames > 0) fighter.reversalWindowFrames -= 1;
  if (fighter.jumpCancelBufferFrames > 0) fighter.jumpCancelBufferFrames -= 1;
  if (fighter.burstDashBufferFrames > 0) fighter.burstDashBufferFrames -= 1;

  if (fighter.comboDisplayTimer > 0) {
    fighter.comboDisplayTimer -= 1;
    if (fighter.comboDisplayTimer === 0 && opponent.comboHitsTaken === 0) {
      fighter.comboCount = 0;
      fighter.comboDamage = 0;
    }
  }

  fighter.stateFrame += 1;

  let requestedDash: 'dashForward' | 'dashBackward' | null = null;
  if (allowControl) {
    recordDirection(fighter, input, state.frame);
    bufferMoveInput(fighter, input, state.frame);
    requestedDash = handleTapAndParryInputs(fighter, input, state.frame);
  }

  // Handle ko / victory states first.
  if (fighter.state === 'ko' || fighter.state === 'victory') {
    if (fighter.grounded) {
      fighter.vx *= GROUND_FRICTION;
      if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    }
    return;
  }

  // Thrown state: countdown throw tech window (resolution handled in resolveThrowInteractions).
  if (fighter.state === 'thrown') {
    fighter.vx = 0;
    if (fighter.throwTechWindowFrames > 0) {
      fighter.throwTechWindowFrames -= 1;
    }
    if (fighter.thrownFrames > 0) {
      fighter.thrownFrames -= 1;
    }
    return;
  }

  // Throw tech recoil.
  if (fighter.state === 'throwTech') {
    fighter.vx *= GROUND_FRICTION;
    if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    fighter.throwTechFrames -= 1;
    if (fighter.throwTechFrames <= 0) {
      fighter.state = 'idle';
      fighter.stateFrame = 0;
      fighter.vx = 0;
    }
    return;
  }

  // Wall bounce juggle state.
  if (fighter.state === 'wallBounce') {
    fighter.wallBounceFrames -= 1;
    if (fighter.hitstunFrames > 0) fighter.hitstunFrames -= 1;
    if (fighter.wallBounceFrames <= 0 && fighter.grounded) {
      fighter.state = 'idle';
      fighter.stateFrame = 0;
      fighter.comboHitsTaken = 0;
      fighter.juggleCount = 0;
      fighter.wallBounceUsed = false;
      fighter.pendingWallBounce = false;
      fighter.reversalWindowFrames = 3;
      opponent.comboCount = 0;
      opponent.comboDamage = 0;
    }
    return;
  }

  // Hitstun state.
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
      fighter.juggleCount = 0;
      fighter.wallBounceUsed = false;
      fighter.pendingWallBounce = false;
      fighter.reversalWindowFrames = 3;
      opponent.comboCount = 0;
      opponent.comboDamage = 0;
    } else {
      return;
    }
  }

  // Knockdown state.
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
        fighter.juggleCount = 0;
        fighter.wallBounceUsed = false;
        fighter.reversalWindowFrames = 3;
        opponent.comboCount = 0;
        opponent.comboDamage = 0;
      } else {
        return;
      }
    } else {
      return;
    }
  }

  // Blockstun state.
  if (fighter.state === 'blockStand' || fighter.state === 'blockCrouch') {
    fighter.vx *= GROUND_FRICTION;
    if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    fighter.blockstunFrames -= 1;
    if (fighter.blockstunFrames <= 0) {
      fighter.state = input.down && allowControl ? 'crouch' : 'idle';
      fighter.stateFrame = 0;
      fighter.reversalWindowFrames = 3;
    } else {
      return;
    }
  }

  // Throw attempt (startup / active / whiff recovery; grab hold waits for resolveThrowInteractions).
  if (fighter.state === 'throwAttempt') {
    fighter.vx *= GROUND_FRICTION;
    if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    if (fighter.throwGrabConnected) {
      if (fighter.throwTechWindowFrames > 0) {
        fighter.throwTechWindowFrames -= 1;
      }
      return;
    }
    const throwMove = def.moves.throw;
    fighter.moveFrame += 1;
    if (fighter.moveFrame >= throwMove.totalFrames) {
      fighter.currentMove = null;
      fighter.moveFrame = 0;
      fighter.state = 'idle';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Perfect Parry recovery state (allows fast cancel into attacks or chain-parrying).
  if (fighter.state === 'parry') {
    fighter.vx *= GROUND_FRICTION;
    if (Math.abs(fighter.vx) < 0.25) fighter.vx = 0;
    fighter.parryFrames -= 1;

    if (allowControl) {
      const buffered = pickBufferedMove(fighter, state.frame, (entry) =>
        canStartMoveFromNeutral(fighter, entry.move),
      );
      if (buffered) {
        const resolved = resolveNeutralFallback(buffered);
        if (resolved) {
          startMove(state, fighter, resolved, false);
          return;
        }
      }
    }

    if (fighter.parryFrames <= 0) {
      fighter.state = 'idle';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Forward Dash state.
  if (fighter.state === 'dashForward') {
    fighter.dashFrames -= 1;
    if (fighter.isBurstDash) {
      if (fighter.stateFrame % 2 === 0) {
        const ghostColor = fighter.stateFrame % 4 === 0 ? '#00f5ff' : '#ffd700';
        emitAfterimage(state, fighter, 'walk', dashForwardFrameIndex(fighter.stateFrame), ghostColor, 0.72);
      }
    } else if (fighter.stateFrame % 3 === 0) {
      emitAfterimage(state, fighter, 'walk', dashForwardFrameIndex(fighter.stateFrame), def.accentColor, 0.5);
    }
    if (fighter.dashFrames <= 4) {
      fighter.vx *= 0.82;
    }

    if (allowControl) {
      const buffered = pickBufferedMove(fighter, state.frame, (entry) =>
        canStartMoveFromNeutral(fighter, entry.move),
      );
      if (buffered) {
        const resolved = resolveNeutralFallback(buffered);
        if (resolved) {
          startMove(state, fighter, resolved, false);
          return;
        }
      }
    }

    if (fighter.dashFrames <= 0) {
      fighter.vx = 0;
      fighter.isBurstDash = false;
      fighter.state = 'idle';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Backward Dash state (8f strike invulnerability set on start).
  if (fighter.state === 'dashBackward') {
    fighter.dashFrames -= 1;
    if (fighter.stateFrame % 3 === 0) {
      emitAfterimage(state, fighter, 'walk', DASH_BACKWARD_FRAME_INDEX, def.secondaryColor, 0.5);
    }
    if (fighter.dashFrames <= 5) {
      fighter.vx *= 0.8;
    }
    if (fighter.dashFrames <= 0) {
      fighter.vx = 0;
      fighter.state = 'idle';
      fighter.stateFrame = 0;
    }
    return;
  }

  // Check attack start / gatling chain cancel / Burst Dash Cancel / Jump Cancel via 8-frame input buffer.
  if (allowControl) {
    if (fighter.state === 'attack') {
      // 0. Lenient X ... A throw chord: a Light/Kick normal started from neutral that has not
      // landed a hit (still in startup, whiffed, or blocked) converts into Throw when the partner
      // button arrives within the chord window. On hit the X > A string is kept instead.
      if (
        fighter.chordThrowEligibleUntil >= 0 &&
        fighter.grounded &&
        !fighter.moveHitLanded &&
        fighter.inputBuffer.some(
          (e) =>
            e.move === 'throw' &&
            e.frame >= fighter.moveStartFrame &&
            e.frame <= fighter.chordThrowEligibleUntil,
        )
      ) {
        startMove(state, fighter, 'throw', false);
        return;
      }

      // 1. Burst Dash Cancel (25 meter) on hit of Heavy or Special via 2x Forward or Forward + LT!
      if (
        fighter.burstDashBufferFrames > 0 &&
        fighter.grounded &&
        fighter.moveHitLanded &&
        isBurstDashEligible(fighter.currentMove) &&
        fighter.superMeter >= BURST_DASH_METER_COST
      ) {
        startBurstDashCancel(state, fighter, opponent);
        return;
      }

      // 2. Jump-Cancel on hit of Down + Y (or any jump-cancelable launcher) into Air Rave!
      const activeMoveDef = fighter.currentMove ? def.moves[fighter.currentMove] : null;
      if (
        fighter.jumpCancelBufferFrames > 0 &&
        fighter.grounded &&
        fighter.moveHitLanded &&
        activeMoveDef &&
        (activeMoveDef.jumpCancelable || activeMoveDef.launcher)
      ) {
        startJumpCancel(state, fighter, opponent, input);
        return;
      }

      // 3. Gatling / Target String / Special-to-Special / EX Follow-up / Super Cancel!
      const cancelMove = pickBufferedMove(fighter, state.frame, (entry) =>
        canCancelInto(fighter, entry.move, entry.frame),
      );
      if (cancelMove) {
        startMove(state, fighter, cancelMove, true);
        return;
      }
    } else {
      const neutralMove = pickBufferedMove(fighter, state.frame, (entry) =>
        canStartMoveFromNeutral(fighter, entry.move),
      );
      if (neutralMove) {
        const resolved = resolveNeutralFallback(neutralMove);
        if (resolved) {
          startMove(state, fighter, resolved, false);
          return;
        }
      }
    }
  }

  // Advance active attack.
  if (fighter.state === 'attack' && fighter.currentMove) {
    const move = def.moves[fighter.currentMove];
    fighter.moveFrame += 1;

    // Emit golden afterimage ghosts during EX specials.
    if (move.isEx && fighter.moveFrame % 3 === 0 && fighter.moveFrame < move.startup + move.active) {
      emitAfterimage(state, fighter, move.anim.sheet, move.anim.frameIndex, '#ffd700', 0.65);
    }

    // Signature kinetic VFX bursts for RAJA (flameBurst) and KUROGANE (slashTrail)
    if (fighter.fighterId === 'raja') {
      if (
        (fighter.currentMove === 'special1' && fighter.moveFrame === 7) ||
        (fighter.currentMove === 'exSpecial1' && fighter.moveFrame === 6) ||
        (fighter.currentMove === 'super' &&
          (fighter.moveFrame === 6 || fighter.moveFrame === 28))
      ) {
        emitVfx(
          state,
          'flameBurst',
          fighter.x + fighter.facing * 52,
          fighter.y - (fighter.moveFrame === 28 ? 112 : 76),
          {
            facing: fighter.facing,
            strength: move.strength,
            color: move.isEx ? '#ffd700' : def.accentColor,
            owner: fighter.playerIndex,
          },
        );
        if (fighter.currentMove === 'super' && fighter.moveFrame === 28) {
          triggerScreenShake(state, 10, 10, fighter.facing, -1);
        }
      }
    } else if (fighter.fighterId === 'kurogane') {
      if (
        (fighter.currentMove === 'special2' && fighter.moveFrame === 11) ||
        (fighter.currentMove === 'exSpecial2' &&
          (fighter.moveFrame === 7 || fighter.moveFrame === 13)) ||
        (fighter.currentMove === 'super' &&
          (fighter.moveFrame === 7 ||
            fighter.moveFrame === 13 ||
            fighter.moveFrame === 19 ||
            fighter.moveFrame === 26))
      ) {
        const slashX =
          fighter.currentMove === 'super'
            ? Math.max(STAGE_LEFT_BOUND, Math.min(STAGE_RIGHT_BOUND, fighter.x + fighter.facing * 175))
            : fighter.x + fighter.facing * 88;
        emitVfx(state, 'slashTrail', slashX, fighter.y - 84, {
          facing: fighter.facing,
          strength: move.strength,
          color: move.isEx ? '#ffd700' : def.accentColor,
          owner: fighter.playerIndex,
        });
        if (fighter.currentMove === 'super') {
          triggerScreenShake(
            state,
            fighter.moveFrame === 26 ? 15 : 8,
            fighter.moveFrame === 26 ? 14 : 7,
            fighter.facing,
            fighter.moveFrame === 26 ? 1 : 0,
          );
        }
      }
      if (
        (fighter.currentMove === 'special2' || fighter.currentMove === 'exSpecial2') &&
        fighter.moveFrame >= 8 &&
        fighter.moveFrame <= 20 &&
        fighter.moveFrame % 2 === 0
      ) {
        emitAfterimage(
          state,
          fighter,
          'specials',
          1,
          move.isEx ? '#ffd700' : def.accentColor,
          0.62,
        );
      }
    } else if (fighter.fighterId === 'volt') {
      if (
        (fighter.currentMove === 'special2' && fighter.moveFrame === 14) ||
        (fighter.currentMove === 'exSpecial2' && fighter.moveFrame === 12) ||
        (fighter.currentMove === 'super' && fighter.moveFrame === 26)
      ) {
        emitVfx(
          state,
          'mineDetonate',
          fighter.x + fighter.facing * 72,
          fighter.y - (fighter.currentMove === 'super' ? 116 : 86),
          {
            facing: fighter.facing,
            strength: move.strength,
            color: move.isEx ? '#ffd700' : def.accentColor,
            owner: fighter.playerIndex,
          },
        );
        if (fighter.currentMove === 'super' && fighter.moveFrame === 26) {
          triggerScreenShake(state, 13, 12, fighter.facing, 1);
        }
      }
    } else if (fighter.fighterId === 'hana') {
      if (
        (fighter.currentMove === 'heavy' && fighter.moveFrame === 8) ||
        (fighter.currentMove === 'special2' && fighter.moveFrame === 5) ||
        (fighter.currentMove === 'exSpecial2' &&
          (fighter.moveFrame === 4 || fighter.moveFrame === 15)) ||
        (fighter.currentMove === 'super' &&
          (fighter.moveFrame === 6 ||
            fighter.moveFrame === 12 ||
            fighter.moveFrame === 18 ||
            fighter.moveFrame === 25))
      ) {
        emitVfx(
          state,
          'slashTrail',
          fighter.x + fighter.facing * 84,
          fighter.y - (fighter.moveFrame === 25 ? 118 : 88),
          {
            facing: fighter.facing,
            strength: move.strength,
            color: move.isEx ? '#ffd700' : '#7dd3fc',
            owner: fighter.playerIndex,
          },
        );
        if (fighter.currentMove === 'super' && fighter.moveFrame === 25) {
          triggerScreenShake(state, 11, 10, fighter.facing, -1);
        }
      }
    } else if (fighter.fighterId === 'rexx') {
      if (
        (fighter.currentMove === 'special2' && fighter.moveFrame === 6) ||
        (fighter.currentMove === 'exSpecial2' &&
          (fighter.moveFrame === 4 || fighter.moveFrame === 15)) ||
        (fighter.currentMove === 'super' &&
          (fighter.moveFrame === 6 ||
            fighter.moveFrame === 12 ||
            fighter.moveFrame === 18 ||
            fighter.moveFrame === 26))
      ) {
        const isFinisher = fighter.currentMove === 'super' && fighter.moveFrame === 26;
        emitVfx(
          state,
          isFinisher || fighter.currentMove === 'exSpecial2' ? 'flameBurst' : 'slashTrail',
          fighter.x + fighter.facing * 82,
          fighter.y - (isFinisher ? 112 : 84),
          {
            facing: fighter.facing,
            strength: move.strength,
            color: move.isEx ? '#ffd700' : def.accentColor,
            owner: fighter.playerIndex,
          },
        );
        if (isFinisher) {
          triggerScreenShake(state, 13, 12, fighter.facing, 0);
        }
      }
      if (
        (fighter.currentMove === 'special2' || fighter.currentMove === 'exSpecial2') &&
        fighter.moveFrame >= 5 &&
        fighter.moveFrame <= 17 &&
        fighter.moveFrame % 2 === 0
      ) {
        emitAfterimage(
          state,
          fighter,
          'specials',
          fighter.currentMove === 'exSpecial2' ? 1 : 2,
          move.isEx ? '#ffd700' : def.accentColor,
          0.6,
        );
      }
    } else if (fighter.fighterId === 'nyx') {
      // One starblade streak per slash, on the first active frame of every hit window
      const slash =
        fighter.currentMove === 'special1' ||
        fighter.currentMove === 'special2' ||
        fighter.currentMove === 'exSpecial1' ||
        fighter.currentMove === 'exSpecial2' ||
        fighter.currentMove === 'super'
          ? move.hitWindows.find((w) => w.startFrame === fighter.moveFrame)
          : undefined;
      if (slash) {
        emitVfx(
          state,
          'slashTrail',
          fighter.x + fighter.facing * slash.hitbox.offsetX,
          fighter.y + slash.hitbox.offsetY,
          {
            facing: fighter.facing,
            strength: slash.knockdown ? move.strength : 'special',
            color: move.isEx ? '#ffd700' : def.accentColor,
            owner: fighter.playerIndex,
          },
        );
        if (fighter.currentMove === 'super' && slash.knockdown) {
          triggerScreenShake(state, 13, 12, fighter.facing, -1);
        }
      }
    }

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

    if (move.teleports) {
      for (const tp of move.teleports) {
        if (tp.frame === fighter.moveFrame) {
          const fxColor = tp.color ?? def.accentColor;
          emitAfterimage(state, fighter, move.anim.sheet, move.anim.frameIndex, fxColor, 0.78);
          emitVfx(state, 'shadowBlink', fighter.x, fighter.y - 76, {
            facing: fighter.facing,
            strength: move.strength,
            color: fxColor,
            owner: fighter.playerIndex,
          });
          emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 3);

          const dirToOpp: Facing =
            opponent.x > fighter.x ? 1 : opponent.x < fighter.x ? -1 : fighter.facing;
          let targetX = Math.max(
            STAGE_LEFT_BOUND,
            Math.min(STAGE_RIGHT_BOUND, opponent.x + dirToOpp * tp.behindOffset),
          );
          // If opponent is flush against a corner wall with zero room behind them, appear tightly in front
          if (Math.abs(targetX - opponent.x) < 26) {
            targetX = Math.max(
              STAGE_LEFT_BOUND,
              Math.min(STAGE_RIGHT_BOUND, opponent.x - dirToOpp * 58),
            );
          }
          if (tp.maxTravel !== undefined) {
            const gap = Math.abs(opponent.x - fighter.x);
            let travel = (targetX - fighter.x) * dirToOpp;
            // Out of range: fall short without ever landing on top of the opponent
            if (travel > tp.maxTravel) travel = Math.min(tp.maxTravel, gap - 58);
            // Never a retreat: already closer than the stopping point means no movement
            targetX = fighter.x + dirToOpp * Math.max(0, travel);
          }
          fighter.x = targetX;
          if (tp.offsetY !== undefined) {
            fighter.y = GROUND_Y + tp.offsetY;
            fighter.grounded = tp.offsetY === 0;
          }
          fighter.vx = 0;

          if (tp.flipFacing !== false) {
            if (opponent.x !== fighter.x) {
              fighter.facing = opponent.x > fighter.x ? 1 : -1;
            } else {
              fighter.facing = (-dirToOpp) as Facing;
            }
          }

          emitAfterimage(state, fighter, move.anim.sheet, move.anim.frameIndex, fxColor, 0.72);
          emitVfx(state, 'shadowBlink', fighter.x, fighter.y - 76, {
            facing: fighter.facing,
            strength: move.strength,
            color: fxColor,
            owner: fighter.playerIndex,
          });
        }
      }
    }

    if (
      move.projectile &&
      !fighter.projectileSpawned &&
      fighter.moveFrame >= move.projectile.spawnFrame
    ) {
      spawnProjectile(state, fighter, move.projectile);
      if (move.extraProjectiles) {
        for (const extraSpec of move.extraProjectiles) {
          spawnProjectile(state, fighter, extraSpec);
        }
      }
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
      fighter.lightChainCount = 0;
      fighter.crouchLightChainCount = 0;
      fighter.specialCancelsUsed = 0;
      fighter.usedSpecialChainMoves = [];
      fighter.moveFrame = 0;
      fighter.moveConnected = false;
      fighter.moveHitLanded = false;
      fighter.consumedHitIds = [];
      fighter.armorHitsRemaining = 0;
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
    // Double-tap dash forward / backdash.
    if (requestedDash) {
      startDash(state, fighter, requestedDash);
      return;
    }

    if (input.up) {
      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      fighter.grounded = false;
      fighter.vy = def.jumpVelocityY;
      fighter.vx = moveDir * def.jumpHorizontalSpeed;
      fighter.state = 'jump';
      fighter.stateFrame = 0;
      fighter.parryWindowFrames = 0;
      emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 3);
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
  if (spec.isTrap) {
    // Cap active traps per fighter to at most 2 (replacing oldest cleanly)
    const ownTraps = state.projectiles.filter(
      (p) => p.active && p.isTrap && p.owner === owner.playerIndex,
    );
    while (ownTraps.length >= 2) {
      const oldest = ownTraps.shift();
      if (oldest) oldest.active = false;
    }
  }

  let spawnX = owner.x + spec.offsetX * owner.facing;
  if (spec.isTrap) {
    spawnX = Math.max(STAGE_LEFT_BOUND + 22, Math.min(STAGE_RIGHT_BOUND - 22, spawnX));
  }

  const proj: ProjectileState = {
    id: state.nextEntityId++,
    owner: owner.playerIndex,
    fighterId: owner.fighterId,
    sourceMoveId: owner.currentMove ?? undefined,
    x: spawnX,
    y: owner.y + spec.offsetY,
    vx: spec.speedX * owner.facing,
    vy: spec.speedY,
    dragX: spec.dragX,
    isTrap: spec.isTrap,
    triggerRadius: spec.triggerRadius,
    armDelay: spec.armDelay,
    detonateOnExpire: spec.detonateOnExpire,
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
    wallBounce: spec.wallBounce,
    launcher: spec.launcher,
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
      // Gentle air-juggle gravity during active airborne juggles so Air Rave chains connect reliably.
      const effectiveGravity =
        fighter.state === 'hitstun' && fighter.juggleCount >= 1
          ? def.gravity * 0.78
          : def.gravity;
      fighter.vy += effectiveGravity;
      fighter.x += fighter.vx;
      fighter.y += fighter.vy;

      if (fighter.y >= GROUND_Y) {
        fighter.y = GROUND_Y;
        fighter.vy = 0;
        fighter.grounded = true;
        fighter.juggleCount = 0;
        fighter.pendingWallBounce = false;
        emitDustPuff(state, fighter.x, GROUND_Y, fighter.facing, 3);

        if (fighter.state === 'jump') {
          fighter.vx = 0;
          fighter.state = 'idle';
          fighter.stateFrame = 0;
        } else if (
          fighter.state === 'attack' &&
          fighter.currentMove &&
          def.moves[fighter.currentMove].airOnly
        ) {
          fighter.vx = 0;
          fighter.currentMove = null;
          fighter.moveFrame = 0;
          fighter.moveConnected = false;
          fighter.moveHitLanded = false;
          fighter.consumedHitIds = [];
          fighter.specialCancelsUsed = 0;
          fighter.usedSpecialChainMoves = [];
          fighter.state = 'idle';
          fighter.stateFrame = 0;
        } else if (fighter.state === 'wallBounce') {
          fighter.vx *= 0.45;
          fighter.state = 'knockdown';
          fighter.stateFrame = 0;
          fighter.knockdownFrames = 20;
          fighter.wallBounceFrames = 0;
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

    // Trigger Wall Bounce if a fighter launched by a wallBounce smash slams into a stage wall!
    const hitRightWall = fighter.x >= STAGE_RIGHT_BOUND && fighter.vx > 1.5;
    const hitLeftWall = fighter.x <= STAGE_LEFT_BOUND && fighter.vx < -1.5;
    if (
      fighter.pendingWallBounce &&
      !fighter.wallBounceUsed &&
      (fighter.state === 'hitstun' || fighter.state === 'knockdown') &&
      (hitRightWall || hitLeftWall)
    ) {
      const attacker = state.fighters[1 - fighter.playerIndex];
      const bounceDir: Facing = hitRightWall ? -1 : 1;
      const wallX = hitRightWall ? STAGE_RIGHT_BOUND : STAGE_LEFT_BOUND;
      fighter.x = wallX;
      fighter.wallBounceUsed = true;
      fighter.pendingWallBounce = false;
      fighter.state = 'wallBounce';
      fighter.stateFrame = 0;
      fighter.wallBounceFrames = 38;
      fighter.hitstunFrames = 38;
      fighter.knockdownFrames = 0;
      fighter.vx = bounceDir * 6.8;
      fighter.vy = -12.8;
      fighter.grounded = false;
      state.hitstopFrames = Math.max(state.hitstopFrames, 5);

      emitVfx(state, 'wallBounce', wallX, fighter.y - 72, {
        facing: bounceDir,
        strength: 'special',
        color: '#ff7b00',
        owner: attacker.playerIndex,
      });
      emitCallout(
        state,
        'WALL BOUNCE!',
        '#ff7b00',
        attacker.playerIndex,
        fighter.x,
        fighter.y - 148,
      );
      triggerScreenShake(state, 12, 12, (-bounceDir) as Facing, 1);
    }

    fighter.x = Math.max(STAGE_LEFT_BOUND, Math.min(STAGE_RIGHT_BOUND, fighter.x));
  }

  // Pushbox separation (only when pushboxes overlap both horizontally and vertically).
  const [f0, f1] = state.fighters;
  if (
    f0.state !== 'ko' &&
    f1.state !== 'ko' &&
    f0.state !== 'thrown' &&
    f1.state !== 'thrown'
  ) {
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
    sourceMoveId: MoveId;
    wallBounce?: boolean;
    launcher?: boolean;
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
          sourceMoveId: attacker.currentMove,
          wallBounce: Boolean(win.wallBounce),
          launcher: Boolean(win.launcher || move.launcher),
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

    const outcome = applyHitResolution(state, attacker, defender, inputs[hit.defenderIndex], {
      damage: hit.window.damage,
      chipDamage: hit.window.chipDamage,
      hitstun: hit.window.hitstun,
      blockstun: hit.window.blockstun,
      knockbackX: hit.window.knockbackX,
      knockbackY: hit.window.knockbackY,
      knockdown: hit.window.knockdown,
      wallBounce: hit.wallBounce,
      launcher: hit.launcher,
      hitHeight: hit.window.hitHeight,
      hitstop: hit.window.hitstop,
      strength: hit.strength,
      meterGainOnHit: hit.window.meterGainOnHit,
      meterGainOnBlock: hit.window.meterGainOnBlock,
      attackerFacing: attacker.facing,
      isProjectile: false,
      sourceMoveId: hit.sourceMoveId,
      contactX: hit.contactX,
      contactY: hit.contactY,
    });
    if (outcome === 'hit') {
      attacker.moveHitLanded = true;
    }
  }
}

function pointNearRect(px: number, py: number, rect: Rect, radius: number): boolean {
  const closestX = Math.max(rect.x, Math.min(px, rect.x + rect.width));
  const closestY = Math.max(rect.y, Math.min(py, rect.y + rect.height));
  const dx = px - closestX;
  const dy = py - closestY;
  return dx * dx + dy * dy <= radius * radius;
}

function detonateTrap(
  state: GameState,
  p: ProjectileState,
  inputs: [InputState, InputState],
  blastRadius: number,
): void {
  emitVfx(state, 'mineDetonate', p.x, p.y, {
    facing: p.facing,
    strength: p.strength,
    color: p.colorPrimary,
    owner: p.owner,
  });
  triggerScreenShake(state, 7, 8, p.facing);

  const defenderIndex = (1 - p.owner) as PlayerIndex;
  const attacker = state.fighters[p.owner];
  const defender = state.fighters[defenderIndex];
  const hurtbox = getHurtbox(defender);

  if (hurtbox && pointNearRect(p.x, p.y, hurtbox, blastRadius)) {
    const pushFacing: Facing =
      defender.x > p.x ? 1 : defender.x < p.x ? -1 : p.facing;
    applyHitResolution(state, attacker, defender, inputs[defenderIndex], {
      damage: p.damage,
      chipDamage: p.chipDamage,
      hitstun: p.hitstun,
      blockstun: p.blockstun,
      knockbackX: p.knockbackX,
      knockbackY: p.knockbackY,
      knockdown: p.knockdown,
      wallBounce: p.wallBounce,
      launcher: p.launcher,
      hitHeight: p.hitHeight,
      hitstop: p.hitstop,
      strength: p.strength,
      meterGainOnHit: p.meterGainOnHit,
      meterGainOnBlock: p.meterGainOnBlock,
      attackerFacing: pushFacing,
      isProjectile: true,
      sourceMoveId: p.sourceMoveId,
      contactX: p.x,
      contactY: p.y,
    });
  }

  p.active = false;
}

function updateProjectiles(
  state: GameState,
  inputs: [InputState, InputState],
): void {
  for (const p of state.projectiles) {
    if (!p.active) continue;
    p.x += p.vx;
    p.y += p.vy;
    if (p.dragX !== undefined) {
      p.vx *= p.dragX;
      if (Math.abs(p.vx) < 0.15) p.vx = 0;
    }
    if (p.isTrap) {
      p.x = Math.max(STAGE_LEFT_BOUND + 18, Math.min(STAGE_RIGHT_BOUND - 18, p.x));
    }
    p.age += 1;
    if (p.hitCooldown > 0) p.hitCooldown -= 1;

    if (p.age >= p.lifetime || (!p.isTrap && (p.x < -120 || p.x > STAGE_WIDTH + 120))) {
      if (p.isTrap && p.detonateOnExpire && state.phase === 'fighting') {
        const expireRadius = (p.triggerRadius ?? 72) * 1.15;
        detonateTrap(state, p, inputs, expireRadius);
      } else {
        p.active = false;
      }
    }
  }

  // Projectile vs Projectile clashes (shock traps stay deployed on the field).
  for (let i = 0; i < state.projectiles.length; i++) {
    const a = state.projectiles[i];
    if (!a.active || a.isTrap) continue;
    for (let j = i + 1; j < state.projectiles.length; j++) {
      const b = state.projectiles[j];
      if (!b.active || b.isTrap || a.owner === b.owner) continue;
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

  // Projectile & Trap vs Opponent Hurtbox (only during active fighting; never disrupt KO/victory).
  if (state.phase === 'fighting') {
    for (const p of state.projectiles) {
      if (!p.active || p.hitCooldown > 0) continue;
      const defenderIndex = (1 - p.owner) as PlayerIndex;
      const attacker = state.fighters[p.owner];
      const defender = state.fighters[defenderIndex];
      const hurtbox = getHurtbox(defender);
      if (!hurtbox) continue;

    if (p.isTrap) {
      if (p.age < (p.armDelay ?? 0)) continue;
      const radius = p.triggerRadius ?? Math.max(p.width, p.height) * 0.75;
      if (pointNearRect(p.x, p.y, hurtbox, radius)) {
        detonateTrap(state, p, inputs, radius * 1.1);
      }
      continue;
    }

    const pRect = getProjectileRect(p);
    if (rectsOverlap(pRect, hurtbox)) {
      const contact = getIntersectionCenter(pRect, hurtbox);
      const isFinalProjectileHit = p.hitsRemaining <= 1;
      const outcome = applyHitResolution(state, attacker, defender, inputs[defenderIndex], {
        damage: p.damage,
        chipDamage: p.chipDamage,
        hitstun: p.hitstun,
        blockstun: p.blockstun,
        knockbackX: isFinalProjectileHit ? p.knockbackX : Math.min(p.knockbackX, 4.5),
        knockbackY: isFinalProjectileHit ? p.knockbackY : Math.max(p.knockbackY, -2.5),
        knockdown: p.knockdown && isFinalProjectileHit,
        wallBounce: p.wallBounce && isFinalProjectileHit,
        launcher: p.launcher,
        hitHeight: p.hitHeight,
        hitstop: p.hitstop,
        strength: p.strength,
        meterGainOnHit: p.meterGainOnHit,
        meterGainOnBlock: p.meterGainOnBlock,
        attackerFacing: p.facing,
        isProjectile: true,
        sourceMoveId: p.sourceMoveId,
        contactX: contact.x,
        contactY: contact.y,
      });

      if (attacker.state === 'attack' && isAnySpecial(attacker.currentMove)) {
        attacker.moveConnected = true;
        if (outcome === 'hit') {
          attacker.moveHitLanded = true;
        }
      }

      p.hitsRemaining -= 1;
      p.hitCooldown = p.hitInterval;
      if (p.hitsRemaining <= 0) {
        p.active = false;
      }
    }
    }
  }

  state.projectiles = state.projectiles.filter((p) => p.active);
}

function updateTrainingMode(state: GameState): void {
  if (!isEndlessMode(state.mode)) return;

  // Timer stays frozen at 99 / infinite.
  state.roundTimerFrames = ROUND_TIME_SECONDS * FPS;
  state.roundTimerSeconds = ROUND_TIME_SECONDS;

  for (const f of state.fighters) {
    const inComboOrStun =
      f.state === 'hitstun' ||
      f.state === 'knockdown' ||
      f.state === 'wallBounce' ||
      f.state === 'thrown' ||
      f.comboHitsTaken > 0;

    // Reset after-first-hit dummy guard once defender has been idle briefly.
    if (inComboOrStun || f.state === 'blockStand' || f.state === 'blockCrouch') {
      f.trainingGuardIdleFrames = 0;
    } else if (f.trainingGuardActive) {
      f.trainingGuardIdleFrames += 1;
      if (f.trainingGuardIdleFrames >= 30) {
        f.trainingGuardActive = false;
        f.trainingGuardIdleFrames = 0;
      }
    } else {
      f.trainingGuardIdleFrames = 0;
    }

    // Smooth HP regeneration 60 frames after hitstun/combo ends.
    if (state.trainingConfig.autoRegenHp) {
      if (inComboOrStun) {
        f.trainingHpIdleFrames = 0;
      } else if (f.health < f.maxHealth) {
        f.trainingHpIdleFrames += 1;
        if (f.trainingHpIdleFrames >= TRAINING_HP_REGEN_DELAY) {
          const regenStep = Math.ceil(f.maxHealth * 0.04);
          f.health = Math.min(f.maxHealth, f.health + regenStep);
        }
      } else {
        f.trainingHpIdleFrames = 0;
      }
    }

    // Smooth super meter refill back to 100 after 90 frames of idle.
    if (state.trainingConfig.autoRegenMeter) {
      const isBusy =
        f.state === 'attack' ||
        f.state === 'throwAttempt' ||
        inComboOrStun;
      if (isBusy) {
        f.trainingMeterIdleFrames = 0;
      } else if (f.superMeter < f.maxSuperMeter) {
        f.trainingMeterIdleFrames += 1;
        if (f.trainingMeterIdleFrames >= TRAINING_METER_REGEN_DELAY) {
          f.superMeter = Math.min(f.maxSuperMeter, f.superMeter + 5);
        }
      } else {
        f.trainingMeterIdleFrames = 0;
      }
    }
  }
}

function forceStandingVictoryState(
  winner: FighterState,
  opponent?: FighterState,
  resetFrame = true,
): void {
  winner.state = 'victory';
  if (resetFrame) {
    winner.stateFrame = 0;
  }
  winner.currentMove = null;
  winner.moveFrame = 0;
  winner.moveConnected = false;
  winner.moveHitLanded = false;
  winner.consumedHitIds = [];
  winner.vx = 0;
  winner.vy = 0;
  winner.y = GROUND_Y;
  winner.grounded = true;
  winner.hitstunFrames = 0;
  winner.blockstunFrames = 0;
  winner.knockdownFrames = 0;
  winner.wallBounceFrames = 0;
  winner.thrownFrames = 0;
  winner.throwTechFrames = 0;
  winner.throwTechWindowFrames = 0;
  winner.throwGrabConnected = false;
  winner.flashTimer = 0;
  winner.invincibleFrames = 0;
  winner.pendingWallBounce = false;
  winner.wallBounceUsed = false;
  winner.juggleCount = 0;
  winner.armorHitsRemaining = 0;
  if (opponent && opponent.x !== winner.x) {
    winner.facing = opponent.x > winner.x ? 1 : -1;
  }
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

  // If a single winner won while suffering a trade hitstun/knockdown, recover them cleanly
  // so they never lie knocked out on the floor after winning with remaining health.
  if (state.roundWinner === 0 || state.roundWinner === 1) {
    const winner = state.fighters[state.roundWinner];
    if (
      winner.state === 'knockdown' ||
      winner.state === 'hitstun' ||
      winner.state === 'wallBounce' ||
      winner.state === 'thrown' ||
      winner.state === 'ko'
    ) {
      winner.state = 'idle';
      winner.stateFrame = 0;
      winner.vx = 0;
      winner.vy = 0;
      winner.y = GROUND_Y;
      winner.grounded = true;
      winner.hitstunFrames = 0;
      winner.knockdownFrames = 0;
      winner.wallBounceFrames = 0;
      winner.thrownFrames = 0;
      winner.throwTechWindowFrames = 0;
      winner.throwGrabConnected = false;
      winner.pendingWallBounce = false;
      winner.flashTimer = 0;
    } else if (winner.throwGrabConnected) {
      winner.throwGrabConnected = false;
      winner.throwTechWindowFrames = 0;
    }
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
  state.projectiles = [];

  if (state.roundWinner === 0 || state.roundWinner === 1) {
    const winnerIdx = state.roundWinner;
    state.roundWins[winnerIdx] += 1;
    const winner = state.fighters[winnerIdx];
    const loser = state.fighters[1 - winnerIdx];
    const winnerDef = getFighterDef(winner.fighterId);
    forceStandingVictoryState(winner, loser, true);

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
  } else if (state.mode === 'survival') {
    // Survival fights are a single round, and a new round would hand back full health.
    state.phase = 'matchEnd';
    state.matchWinner = 'draw';
    state.banner = 'doubleKo';
    state.bannerText = 'DRAW';
    state.bannerSubtext = 'RUN OVER';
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

function savePrevInputs(
  fighters: [FighterState, FighterState],
  inputs: [InputState, InputState],
  frame: number,
): void {
  trackThrowChordPresses(fighters[0], inputs[0], frame);
  trackThrowChordPresses(fighters[1], inputs[1], frame);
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
  state.sparkEvents = [];
  updateScreenShake(state);
  updateTransientEffects(state);

  // Match End: hold final pose until rematch() is invoked.
  if (state.phase === 'matchEnd') {
    if (state.matchWinner === 0 || state.matchWinner === 1) {
      const winner = state.fighters[state.matchWinner];
      if (winner.state !== 'victory' || !winner.grounded || winner.y !== GROUND_Y) {
        forceStandingVictoryState(winner, state.fighters[1 - state.matchWinner], false);
      }
    }
    for (const f of state.fighters) {
      f.stateFrame += 1;
    }
    updatePhysicsAndPushboxes(state);
    savePrevInputs(state.fighters, inputs, state.frame);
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
    savePrevInputs(state.fighters, inputs, state.frame);
    return state;
  }

  // Round End: brief victory pose, then transition to next round.
  if (state.phase === 'roundEnd') {
    if (state.roundWinner === 0 || state.roundWinner === 1) {
      const winner = state.fighters[state.roundWinner];
      if (winner.state !== 'victory' || !winner.grounded || winner.y !== GROUND_Y) {
        forceStandingVictoryState(winner, state.fighters[1 - state.roundWinner], false);
      }
    }
    for (const f of state.fighters) {
      f.stateFrame += 1;
    }
    updatePhysicsAndPushboxes(state);
    state.phaseTimer -= 1;
    if (state.phaseTimer <= 0) {
      state.roundNumber += 1;
      resetRound(state, { skipIntro: false, preserveMeter: true });
    }
    savePrevInputs(state.fighters, inputs, state.frame);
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
    savePrevInputs(state.fighters, inputs, state.frame);
    return state;
  }

  // Active Fighting Phase: check Super Flash freeze.
  if (state.superFlashFrames > 0) {
    state.superFlashFrames -= 1;
    if (state.superFlashFrames === 0) {
      state.superFlashOwner = null;
      state.superFlashMoveName = '';
    }
    // Preserve direction buffers and buffer rising button presses during freeze.
    recordDirection(state.fighters[0], inputs[0], state.frame);
    recordDirection(state.fighters[1], inputs[1], state.frame);
    bufferMoveInput(state.fighters[0], inputs[0], state.frame);
    bufferMoveInput(state.fighters[1], inputs[1], state.frame);
    savePrevInputs(state.fighters, inputs, state.frame);
    return state;
  }

  // Hitstop freeze frames: pause fighter motion & timers, buffer cancel/parry inputs cleanly.
  if (state.hitstopFrames > 0) {
    state.hitstopFrames -= 1;
    // Pause buffer expiration during hitstop freeze so cancels pressed in hitstop fire right on thaw.
    for (const f of state.fighters) {
      for (const entry of f.inputBuffer) {
        entry.expiresFrame += 1;
      }
    }
    recordDirection(state.fighters[0], inputs[0], state.frame);
    recordDirection(state.fighters[1], inputs[1], state.frame);
    bufferMoveInput(state.fighters[0], inputs[0], state.frame);
    bufferMoveInput(state.fighters[1], inputs[1], state.frame);
    savePrevInputs(state.fighters, inputs, state.frame);
    return state;
  }

  // 1. Auto-facing for grounded neutral fighters.
  updateAutoFacing(state.fighters);

  // 2. Process inputs, dashes, parries, attacks, cancels, and movement intents.
  updateFighterPreMove(state, state.fighters[0], state.fighters[1], inputs[0], true);
  updateFighterPreMove(state, state.fighters[1], state.fighters[0], inputs[1], true);

  // If a super flash just started on this frame, pause collision/physics until flash completes.
  if (state.superFlashFrames > 0) {
    savePrevInputs(state.fighters, inputs, state.frame);
    return state;
  }

  // 3. Apply velocity, gravity, ground landing, stage wall bounds, and pushbox separation.
  updatePhysicsAndPushboxes(state);

  // 4. Resolve throws, throw techs, and throw slams.
  resolveThrowInteractions(state, inputs);

  // 5. Resolve melee hitbox vs hurtbox collisions.
  resolveMeleeCollisions(state, inputs);

  // 6. Advance projectiles and resolve clashes / hits.
  updateProjectiles(state, inputs);

  // 7. Save previous inputs for rising-edge detection next frame.
  savePrevInputs(state.fighters, inputs, state.frame);

  // 8. Training / tutorial endless mode timer & regeneration (skips KO / time-over).
  if (isEndlessMode(state.mode)) {
    updateTrainingMode(state);
    return state;
  }

  // 9. Check for KO!
  if (state.fighters[0].health <= 0 || state.fighters[1].health <= 0) {
    triggerKo(state);
    return state;
  }

  // 10. Tick round timer.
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
