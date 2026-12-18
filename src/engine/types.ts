export const STAGE_WIDTH = 960;
export const STAGE_HEIGHT = 540;
export const GROUND_Y = 476;
export const STAGE_LEFT_BOUND = 64;
export const STAGE_RIGHT_BOUND = STAGE_WIDTH - 64; // 896
export const FPS = 60;

export const MAX_HEALTH = 1000;
export const MAX_SUPER_METER = 100;
export const ROUND_TIME_SECONDS = 99;
export const ROUNDS_TO_WIN = 2;

export const ROUND_INTRO_FRAMES = 105; // ~1.75s ("ROUND X" -> "FIGHT!")
export const ROUND_FIGHT_CALL_FRAME = 65; // frame within intro when "FIGHT!" appears
export const KO_SLOWMO_FRAMES = 90; // 1.5s at 60Hz
export const KO_SLOWMO_RATE = 4; // 0.25x simulation speed (1 sim step per 4 frames)
export const ROUND_END_FRAMES = 120; // 2.0s victory pose before next round

export const HITSTOP_BY_STRENGTH: Record<MoveStrength, number> = {
  light: 4,
  heavy: 7,
  special: 9,
  super: 12,
};

export type FighterId = 'kael' | 'yumi';
export type PlayerIndex = 0 | 1;
export type Facing = 1 | -1;

export type MoveId =
  | 'light'
  | 'heavy'
  | 'kick'
  | 'sweep'
  | 'jumpAttack'
  | 'special1'
  | 'special2'
  | 'super';

export type MoveCategory = 'normal' | 'special' | 'super';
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

export type ProjectileVisualType = 'emberWave' | 'phaseSlash' | 'infernoWave';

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

export interface ProjectileSpawnSpec {
  spawnFrame: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  speedX: number;
  speedY: number;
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
  hitstop: number;
  hitbox: LocalBox | null;
  hitWindows: MoveHitWindow[];
  invincibleFrames?: { start: number; end: number };
  cancelInto: MoveCategory[];
  meterCost: number;
  meterGainOnWhiff: number;
  meterGainOnHit: number;
  meterGainOnBlock: number;
  superFlashFrames: number;
  velocityImpulses?: MoveVelocityImpulse[];
  projectile?: ProjectileSpawnSpec;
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

export interface FighterDefinition {
  id: FighterId;
  name: string;
  title: string;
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
  moves: Record<MoveId, MoveDefinition>;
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
}

/** Fighting-game numpad notation relative to facing (6 = forward, 4 = back, 2 = down). */
export type NumpadDirection = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface DirectionBufferEntry {
  dir: NumpadDirection;
  frame: number;
}

export interface FighterState {
  playerIndex: PlayerIndex;
  fighterId: FighterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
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
  /** Active combo hits landed by this fighter on the opponent. */
  comboCount: number;
  /** Cumulative damage of the active combo landed by this fighter. */
  comboDamage: number;
  /** Frames remaining to keep displaying the combo counter after a combo ends. */
  comboDisplayTimer: number;
  /** Hits taken during current uninterrupted hitstun/knockdown sequence (for scaling). */
  comboHitsTaken: number;
  /** Short flash timer for hit/block visual feedback. */
  flashTimer: number;
  directionBuffer: DirectionBufferEntry[];
  prevInput: InputState;
}

export interface ProjectileState {
  id: number;
  owner: PlayerIndex;
  fighterId: FighterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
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
  | 'superFlash'
  | 'dust'
  | 'koBurst'
  | 'projectileClash'
  | 'moveCallout'
  | 'slashTrail'
  | 'flameBurst';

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

export interface GameState {
  frame: number;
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
  fighters: [FighterState, FighterState];
  projectiles: ProjectileState[];
  vfxEvents: VfxEvent[];
  hitstopFrames: number;
  superFlashFrames: number;
  superFlashOwner: PlayerIndex | null;
  superFlashMoveName: string;
  koSlowMoFrames: number;
  koSlowMoAccumulator: number;
  screenShake: ScreenShakeState;
  nextEntityId: number;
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
  };
}
