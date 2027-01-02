export const STAGE_WIDTH = 960;
export const STAGE_HEIGHT = 540;
export const GROUND_Y = 476;
export const STAGE_LEFT_BOUND = 64;
export const STAGE_RIGHT_BOUND = STAGE_WIDTH - 64; // 896
export const FPS = 60;

export const MAX_HEALTH = 1000;
export const MAX_SUPER_METER = 100;
export const EX_METER_COST = 50;
export const EX_FOLLOWUP_METER_COST = 25;
export const BURST_DASH_METER_COST = 25;
/**
 * Global super load-up freeze: a full ~1 second (60 frames at 60 FPS) dramatic charge-up in
 * three beats (blackout & vortex -> power surge & cut-in -> max-power climax) before release.
 */
export const SUPER_FLASH_FRAMES = 60;
export const ROUND_TIME_SECONDS = 99;
export const ROUNDS_TO_WIN = 2;

export const ROUND_INTRO_FRAMES = 105; // ~1.75s ("ROUND X" -> "FIGHT!")
export const ROUND_FIGHT_CALL_FRAME = 65; // frame within intro when "FIGHT!" appears
export const KO_SLOWMO_FRAMES = 90; // 1.5s at 60Hz
export const KO_SLOWMO_RATE = 4; // 0.25x simulation speed (1 sim step per 4 frames)
export const ROUND_END_FRAMES = 120; // 2.0s victory pose before next round

export const INPUT_BUFFER_FRAMES = 8;
/** Lenient X + A (Light + Kick) throw chord: the second button may arrive up to this many frames late. */
export const THROW_CHORD_WINDOW_FRAMES = 6;

export const HITSTOP_BY_STRENGTH: Record<MoveStrength, number> = {
  light: 3,
  heavy: 7,
  special: 9,
  super: 12,
};

export type FighterId =
  | 'kael'
  | 'yumi'
  | 'gaius'
  | 'nyx'
  | 'kage'
  | 'raja'
  | 'kurogane'
  | 'volt'
  | 'hana'
  | 'rexx';
export type StageId =
  | 'neon_rooftop'
  | 'shibuya_skyrail'
  | 'ironclad_foundry'
  | 'astral_observatory'
  | 'midnight_bamboo_shrine'
  | 'bangkok_neon_ring'
  | 'crimson_citadel'
  | 'voltaic_turbine'
  | 'glacier_sanctum'
  | 'kyoto_night_market';
/** Recorded looping stage BGM tracks in public/audio/music/. */
export type StageMusicTrack =
  | 'neo-tokyo'
  | 'shibuya'
  | 'crimson-citadel'
  | 'foundry-turbine'
  | 'glacier-observatory'
  | 'kyoto-shrine';
export type GameMode = 'arcade' | 'survival' | 'vsCpu' | 'local2p' | 'training' | 'tutorial';
export type FighterArchetype =
  | 'SHOTO'
  | 'RUSHDOWN'
  | 'POWER'
  | 'DUELIST'
  | 'NINJA'
  | 'MUAY THAI'
  | 'BOSS'
  | 'GRAPPLER'
  | 'POKE'
  | 'STRIKER';
export type PlayerIndex = 0 | 1;
export type Facing = 1 | -1;

export type MoveId =
  | 'light'
  | 'light2'
  | 'light3'
  | 'heavy'
  | 'kick'
  | 'kick2'
  | 'kickFinisher'
  | 'crouchLight'
  | 'crouchHeavy'
  | 'sweep'
  | 'forwardLight'
  | 'forwardKick'
  | 'forwardHeavy'
  | 'jumpAttack'
  | 'airLight'
  | 'airKick'
  | 'airHeavy'
  | 'throw'
  | 'special1'
  | 'special2'
  | 'specialFwd'
  | 'specialDown'
  | 'airSpecial1'
  | 'airSpecial2'
  | 'exSpecial1'
  | 'exSpecial2'
  | 'exFollowup'
  | 'super';

export type MoveCategory = 'normal' | 'throw' | 'special' | 'super';
export type MoveStrength = 'light' | 'heavy' | 'special' | 'super';
export type HitHeight = 'high' | 'mid' | 'low' | 'overhead';

export type SpriteSheetKey =
  | 'idle'
  | 'walk'
  | 'attacks'
  | 'specials'
  | 'reactions'
  | 'portrait';

export type FighterActionState =
  | 'idle'
  | 'walkForward'
  | 'walkBackward'
  | 'crouch'
  | 'jump'
  | 'dashForward'
  | 'dashBackward'
  | 'parry'
  | 'throwAttempt'
  | 'thrown'
  | 'throwTech'
  | 'wallBounce'
  | 'attack'
  | 'blockStand'
  | 'blockCrouch'
  | 'hitstun'
  | 'knockdown'
  | 'ko'
  | 'victory';

export type MatchPhase =
  | 'roundIntro'
  | 'fighting'
  | 'koSlowMo'
  | 'roundEnd'
  | 'matchEnd';

export type RoundBannerType =
  | 'round'
  | 'fight'
  | 'ko'
  | 'doubleKo'
  | 'timeOver'
  | 'perfect'
  | 'win'
  | null;

export type ProjectileVisualType =
  | 'emberWave'
  | 'phaseSlash'
  | 'infernoWave'
  | 'seismicWave'
  | 'exEmberWave'
  | 'exPhaseSlash'
  | 'exSeismicWave'
  | 'crimsonCrescent'
  | 'exCrimsonHorizon'
  | 'voltaicOrb'
  | 'exVoltaicOrb'
  | 'iceLance'
  | 'exIceLance'
  | 'solarWave'
  | 'exSolarWave';

export type CombatCalloutText =
  | 'FIRST ATTACK!'
  | 'COUNTER!'
  | 'PARRY!'
  | 'TECH!'
  | 'REVERSAL!'
  | 'PUNISH!'
  | 'EX!'
  | 'WALL BOUNCE!'
  | 'BURST DASH!';

export interface CombatCallout {
  id: number;
  text: CombatCalloutText;
  color: string;
  playerIndex: PlayerIndex;
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

export interface AfterimageGhost {
  x: number;
  y: number;
  facing: Facing;
  sheet: SpriteSheetKey;
  frameIndex: number;
  alpha: number;
  color: string;
  fighterId: FighterId;
}

export interface DustPuff {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
  color?: string;
}

export interface SparkEvent {
  id: number;
  type: VfxEventType;
  x: number;
  y: number;
  facing?: Facing;
  strength?: MoveStrength;
  color?: string;
  label?: string;
  owner?: PlayerIndex;
  frame: number;
}

export type DummyGuardMode = 'off' | 'afterFirstHit' | 'always';

export interface TrainingConfig {
  dummyGuard: DummyGuardMode;
  autoRegenHp: boolean;
  autoRegenMeter: boolean;
  showHitboxes: boolean;
  showFrameData: boolean;
}

export interface FighterStats {
  /** 1..5 */
  power: number;
  /** 1..5 */
  speed: number;
  /** 1..5 */
  range: number;
}

export interface MoveListEntry {
  id: MoveId;
  name: string;
  input: string;
  description: string;
  category: MoveCategory;
  meterCost?: number;
}

/** World-space axis-aligned bounding box (top-left origin). */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Fighter-relative box.
 * - offsetX: horizontal center offset in the fighter's facing direction.
 * - offsetY: vertical center offset relative to fighter.y (negative is above ground).
 */
export interface LocalBox {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export interface MoveVelocityImpulse {
  frame: number;
  /** Horizontal speed applied in facing direction. */
  vx?: number;
  /** Vertical speed (negative launches upward). */
  vy?: number;
  /** Marks the fighter airborne when applied. */
  airborne?: boolean;
}

export interface MoveTeleportSpec {
  /** Move frame on which the teleport fires. */
  frame: number;
  /**
   * Horizontal distance past the opponent (behind them relative to attacker's prior side).
   * Negative values stop that far in front of them instead.
   */
  behindOffset: number;
  /**
   * Longest distance (px) the teleport may cover. Out of range it falls short, still in front of
   * the opponent, and it never moves the attacker away from them. Omit for unlimited range.
   */
  maxTravel?: number;
  /** Optional vertical offset relative to GROUND_Y (default 0 = grounded). */
  offsetY?: number;
  /** Flip facing toward the opponent after teleporting (default true). */
  flipFacing?: boolean;
  /** Optional accent color for smoke & afterimage VFX. */
  color?: string;
}

export interface ProjectileSpawnSpec {
  spawnFrame: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  speedX: number;
  speedY: number;
  /** Optional horizontal velocity damping per frame (e.g. 0.84 for lobbed traps). */
  dragX?: number;
  /** Marks this projectile as a battlefield shock trap / mine. */
  isTrap?: boolean;
  /** Proximity trigger radius (px) for shock traps/mines. */
  triggerRadius?: number;
  /** Frames after spawn before proximity trigger arms. */
  armDelay?: number;
  /** Detonate with shock blast when lifetime expires. */
  detonateOnExpire?: boolean;
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  knockbackX: number;
  knockbackY: number;
  hitstop: number;
  strength: MoveStrength;
  hitHeight: HitHeight;
  knockdown: boolean;
  wallBounce?: boolean;
  launcher?: boolean;
  maxHits: number;
  hitInterval: number;
  lifetime: number;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  visualType: ProjectileVisualType;
  colorPrimary: string;
  colorSecondary: string;
}

export interface MoveHitWindow {
  hitId: number;
  startFrame: number;
  endFrame: number;
  hitbox: LocalBox;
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
  meterGainOnHit: number;
  meterGainOnBlock: number;
}

export interface MoveSpriteAnim {
  sheet: SpriteSheetKey;
  frameIndex: number;
  windupFrame?: { sheet: SpriteSheetKey; frameIndex: number };
  recoveryFrame?: { sheet: SpriteSheetKey; frameIndex: number };
}

export interface MoveDefinition {
  id: MoveId;
  name: string;
  displayName: string;
  category: MoveCategory;
  strength: MoveStrength;
  airOnly: boolean;
  groundOnly: boolean;
  startup: number;
  active: number;
  recovery: number;
  totalFrames: number;
  hitHeight: HitHeight;
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  knockbackX: number;
  knockbackY: number;
  knockdown: boolean;
  wallBounce?: boolean;
  launcher?: boolean;
  jumpCancelable?: boolean;
  microStepVx?: number;
  isEx?: boolean;
  isThrow?: boolean;
  throwRange?: number;
  hitstop: number;
  hitbox: LocalBox | null;
  hitWindows: MoveHitWindow[];
  invincibleFrames?: { start: number; end: number };
  armorFrames?: { start: number; end: number; maxHits?: number };
  cancelInto: MoveCategory[];
  meterCost: number;
  meterGainOnWhiff: number;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  superFlashFrames: number;
  velocityImpulses?: MoveVelocityImpulse[];
  teleports?: MoveTeleportSpec[];
  projectile?: ProjectileSpawnSpec;
  extraProjectiles?: ProjectileSpawnSpec[];
  anim: MoveSpriteAnim;
}

export interface FighterSpriteConfig {
  basePath: string;
  frameWidth: number;
  frameHeight: number;
  anchorX: number;
  anchorY: number;
  renderScale: number;
}

export interface AttackFrameMap {
  readonly jab: number;
  readonly heavy: number;
  readonly kick: number;
  readonly low: number;
}

export interface FighterDefinition {
  id: FighterId;
  name: string;
  title: string;
  archetype: FighterArchetype;
  stats: FighterStats;
  accentColor: string;
  secondaryColor: string;
  maxHealth: number;
  walkForwardSpeed: number;
  walkBackwardSpeed: number;
  jumpVelocityY: number;
  jumpHorizontalSpeed: number;
  gravity: number;
  pushbox: { width: number; height: number };
  hurtboxStand: LocalBox;
  hurtboxCrouch: LocalBox;
  hurtboxAir: LocalBox;
  spriteConfig: FighterSpriteConfig;
  attackFrameMap?: AttackFrameMap;
  moveList: MoveListEntry[];
  moves: Record<MoveId, MoveDefinition>;
  /** Signature home arena; Arcade mode fights this fighter on their home stage. */
  homeStageId: StageId;
}

export interface StageDefinition {
  id: StageId;
  name: string;
  shortName: string;
  /** Even shorter label for the compact stage select tiles. */
  tileName?: string;
  subtitle: string;
  homeFighterId: FighterId;
  /** Backdrop path relative to the public/ root (e.g. 'sprites/stage_neon_rooftop.webp'). */
  imageFile: string;
  musicTrack: StageMusicTrack;
  /** Floor reflection tint applied to fighter reflections and wet-floor sheen. */
  floorTint: string;
  /** UI accent used by Stage Select cards. */
  accentColor: string;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  light: boolean;
  heavy: boolean;
  kick: boolean;
  special1: boolean;
  special2: boolean;
  super: boolean;
  throwBtn?: boolean;
  exBtn?: boolean;
}

export type InputFrame = InputState;

/** Fighting-game numpad notation relative to facing (6 = forward, 4 = back, 2 = down). */
export type NumpadDirection = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface DirectionBufferEntry {
  dir: NumpadDirection;
  frame: number;
}

export interface BufferedMoveEntry {
  move: MoveId;
  frame: number;
  expiresFrame: number;
}

export interface FighterState {
  playerIndex: PlayerIndex;
  fighterId: FighterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dragX?: number;
  isTrap?: boolean;
  triggerRadius?: number;
  armDelay?: number;
  detonateOnExpire?: boolean;
  facing: Facing;
  grounded: boolean;
  health: number;
  maxHealth: number;
  superMeter: number;
  maxSuperMeter: number;
  state: FighterActionState;
  stateFrame: number;
  currentMove: MoveId | null;
  moveFrame: number;
  moveConnected: boolean;
  moveHitLanded: boolean;
  consumedHitIds: number[];
  projectileSpawned: boolean;
  hitstunFrames: number;
  blockstunFrames: number;
  knockdownFrames: number;
  invincibleFrames: number;
  /** Remaining frames in dashForward / dashBackward. */
  dashFrames: number;
  /** Remaining active window (up to 6 frames) after fresh forward tap for Perfect Parry. */
  parryWindowFrames: number;
  /** Remaining frames in parry recovery state. */
  parryFrames: number;
  /** Remaining frames where an active grab can be teched by the defender. */
  throwTechWindowFrames: number;
  /** Remaining frames in thrown lock before slam/knockdown. */
  thrownFrames: number;
  /** Remaining frames in throwTech recoil. */
  throwTechFrames: number;
  /** True once a throw attempt has grabbed the opponent and is waiting out the tech window. */
  throwGrabConnected: boolean;
  /** Remaining frames in wallBounce juggle state. */
  wallBounceFrames: number;
  /** Prevents multiple wall bounces within a single combo. */
  wallBounceUsed: boolean;
  /** Set when hit by a wall-bounce smash away from the corner; triggers bounce on wall impact. */
  pendingWallBounce: boolean;
  /** Remaining hits that current super-armor move can absorb. */
  armorHitsRemaining: number;
  /** Grace window right after recovering from knockdown/hitstun/blockstun for REVERSAL! callout. */
  reversalWindowFrames: number;
  /** Tracks double-tap direction for dash forward/backward. */
  lastTapDir: 'forward' | 'backward' | null;
  lastTapFrame: number;
  /** 8-frame input buffer for attacks, specials, throws, EX, and supers. */
  inputBuffer: BufferedMoveEntry[];
  /** Tracks rapid X -> X -> X light string stage (1..3). */
  lightChainCount: number;
  /** Tracks crouching Down+X -> Down+X chain hits (capped at 2). */
  crouchLightChainCount: number;
  /**
   * Position of the current normal within its chain (1 = opener, 2 = second link, ...; 0 = not a
   * chain move). Presentation only: written when a move starts, never read by the simulation.
   */
  chainLink?: number;
  /** Tracks special-to-special cancels used in the current combo chain (prevents infinites). */
  specialCancelsUsed: number;
  /** Tracks which special MoveIds have already been chained in the current special sequence. */
  usedSpecialChainMoves: MoveId[];
  /** Buffered jump-cancel frames after pressing Up during a launcher hit / hitstop. */
  jumpCancelBufferFrames: number;
  /** Buffered burst-dash-cancel frames after pressing Forward+LT or 2xForward during Heavy/Special hitstop. */
  burstDashBufferFrames: number;
  /** True while the current forward dash was initiated via Burst Dash Cancel (cyan/gold VFX). */
  isBurstDash: boolean;
  /** Frame number when the current move started (prevents same-frame self-cancels). */
  moveStartFrame: number;
  /** Frame of the most recent fresh Light (X) press, used for the lenient X + A throw chord. */
  lastLightPressFrame: number;
  /** Frame of the most recent fresh Kick (A) press, used for the lenient X + A throw chord. */
  lastKickPressFrame: number;
  /**
   * Last frame on which a late X + A throw chord may still convert the current Light/Kick
   * normal (started from neutral, still in startup and not connected) into a Throw. -1 = none.
   */
  chordThrowEligibleUntil: number;
  /** Consecutive airborne juggle hits taken for gravity scaling and infinite prevention. */
  juggleCount: number;
  /** Direction of the last attack that hit this fighter (for directional knockback tilt). */
  lastHitDir: Facing;
  /** Training mode idle counters for HP/meter regeneration and dummy guard. */
  trainingHpIdleFrames: number;
  trainingMeterIdleFrames: number;
  trainingGuardIdleFrames: number;
  trainingGuardActive: boolean;
  /** Lightweight presentation/training metadata (not hashed by lockstep). */
  lastActionMoveId?: MoveId | null;
  lastContactMoveId?: MoveId | null;
  lastContactOutcome?: 'hit' | 'counter' | 'block' | 'parry' | 'armor' | null;
  lastContactFrame?: number;
  /** Active combo hits landed by this fighter on the opponent. */
  comboCount: number;
  /** Cumulative damage of the active combo landed by this fighter. */
  comboDamage: number;
  /** Frames remaining to keep displaying the combo counter after a combo ends. */
  comboDisplayTimer: number;
  /** Hits taken during current uninterrupted hitstun/knockdown sequence (for scaling). */
  comboHitsTaken: number;
  /** Short flash timer for hit/block/parry visual feedback. */
  flashTimer: number;
  directionBuffer: DirectionBufferEntry[];
  prevInput: InputState;
}

export interface ProjectileState {
  id: number;
  owner: PlayerIndex;
  fighterId: FighterId;
  sourceMoveId?: MoveId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dragX?: number;
  isTrap?: boolean;
  triggerRadius?: number;
  armDelay?: number;
  detonateOnExpire?: boolean;
  facing: Facing;
  width: number;
  height: number;
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  knockbackX: number;
  knockbackY: number;
  hitstop: number;
  strength: MoveStrength;
  hitHeight: HitHeight;
  knockdown: boolean;
  wallBounce?: boolean;
  launcher?: boolean;
  hitsRemaining: number;
  hitCooldown: number;
  hitInterval: number;
  age: number;
  lifetime: number;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  visualType: ProjectileVisualType;
  colorPrimary: string;
  colorSecondary: string;
  active: boolean;
}

export type VfxEventType =
  | 'hitSpark'
  | 'blockSpark'
  | 'parrySpark'
  | 'throwTech'
  | 'wallBounce'
  | 'exFlash'
  | 'armorHit'
  | 'superFlash'
  | 'dust'
  | 'koBurst'
  | 'projectileClash'
  | 'moveCallout'
  | 'slashTrail'
  | 'flameBurst'
  | 'mineDetonate'
  | 'shadowBlink'
  | 'burstDash'
  | 'jumpCancel';

export interface VfxEvent {
  id: number;
  type: VfxEventType;
  x: number;
  y: number;
  facing?: Facing;
  strength?: MoveStrength;
  color?: string;
  label?: string;
  owner?: PlayerIndex;
  frame: number;
}

export interface ScreenShakeState {
  intensity: number;
  frames: number;
  dirX: number;
  dirY: number;
  offsetX: number;
  offsetY: number;
}

export interface MatchRoundConfig {
  /** Custom round timer in seconds (clamped 10..99). Defaults to ROUND_TIME_SECONDS. */
  roundTimeSeconds?: number;
  /** Fraction of max health P1 starts each round with (0.1..1). */
  p1StartHealthRatio?: number;
  /** Minimum starting super meter for P1 each round (0..MAX_SUPER_METER). */
  p1StartMeter?: number;
  /** Multiplier applied to P2 max health each round. */
  p2HealthScale?: number;
}

export interface GameState {
  frame: number;
  mode: GameMode;
  stageId: StageId;
  trainingConfig: TrainingConfig;
  debugHitboxes?: boolean;
  /** Optional per-round modifier config (e.g. Daily Challenge rules). */
  roundConfig?: MatchRoundConfig;
  phase: MatchPhase;
  phaseTimer: number;
  roundNumber: number;
  roundWins: [number, number];
  roundsToWin: number;
  roundTimerFrames: number;
  roundTimerSeconds: number;
  banner: RoundBannerType;
  bannerText: string;
  bannerSubtext: string;
  roundWinner: PlayerIndex | 'draw' | null;
  matchWinner: PlayerIndex | 'draw' | null;
  perfectRound: boolean;
  firstAttackAwarded: boolean;
  fighters: [FighterState, FighterState];
  projectiles: ProjectileState[];
  vfxEvents: VfxEvent[];
  callouts: CombatCallout[];
  afterimages: AfterimageGhost[];
  dustPuffs: DustPuff[];
  sparkEvents: SparkEvent[];
  hitstopFrames: number;
  superFlashFrames: number;
  superFlashOwner: PlayerIndex | null;
  superFlashMoveName: string;
  koSlowMoFrames: number;
  koSlowMoAccumulator: number;
  screenShake: ScreenShakeState;
  nextEntityId: number;
}

export type MatchState = GameState;

export function createDefaultTrainingConfig(): TrainingConfig {
  return {
    dummyGuard: 'off',
    autoRegenHp: true,
    autoRegenMeter: true,
    showHitboxes: false,
    showFrameData: true,
  };
}

export function createEmptyInput(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    light: false,
    heavy: false,
    kick: false,
    special1: false,
    special2: false,
    super: false,
    throwBtn: false,
    exBtn: false,
  };
}
