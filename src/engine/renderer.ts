import {
  getActiveHitWindows,
  getHurtbox,
  getProjectileRect,
  getPushbox,
  localBoxToRect,
} from './combat';
import { SPRITE_ASSET_VERSION } from './assetVersion';
import type { ScreenShakeSetting } from './settings';
import { SPRITE_ANCHOR_ROW, bodyScaleOffsetY, getSpriteBodyScale } from './spriteScale';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import {
  applyPalette,
  getFighterPalette,
  getPaletteVisualTier,
  type PaletteId,
  type PaletteVisualTier,
} from './palettes';
import {
  KO_CALM_ZOOM,
  KO_PEAK_ZOOM,
  koCameraZoom,
  koFrame,
  koStepProgress,
  sampleKoBurst,
  type KoBurst,
} from './koCinematic';
import { DEFAULT_STAGE_ID, getStageDef, resolveStageId as normalizeStageId } from './stages';
import {
  dashBackwardFrameIndex,
  dashForwardFrameIndex,
  walkFrameIndex,
  walkStepPhase,
} from './walkAnim';
import {
  computeAttackRecoveryPose,
  computeCrouchExitTransform,
  computeDashTransform,
  computeHitstopShake,
  computeKnockdownSettleTransform,
  computeSmearArcWindow,
  sampleBlinkAlpha,
  computeSpecialStatePose,
  computeTurnaroundTransform,
  computeWakeupTransform,
  computeWalkBob,
  getFootAnchorOffsetY,
  getStageAtmosphereProfile,
} from './animPolish';
import {
  drawVictoryEmoteVfx,
  getGroundedKnockdownFrameIndex,
  sampleVictoryEmote,
} from './victoryEmote';
import {
  CombatLightPool,
  COUNTER_LIGHT,
  createKoBeat,
  fighterLightStrength,
  floorLightStrength,
  FrameLightList,
  getChainLightSpec,
  getEventLightSpec,
  MAX_PROJECTILE_LIGHTS,
  PROJECTILE_LIGHTS,
  projectileLightPulse,
  sampleKoBeat,
  selectFighterLights,
} from './combatLighting';
import {
  calloutPopScale,
  canvasTextScale,
  chainBadgeLayout,
  clampLabelX,
  COMBO_PUNCH_FRAMES,
  comboPunchScale,
  isEmphasizedCallout,
} from './hudPolish';
import {
  compactInPlace,
  drawGlow,
  GlowSpriteCache,
  GradientCache,
  prefersReducedMotion,
  tintedRgba,
  type GlowStops,
} from './renderUtil';
import {
  foregroundAlpha,
  lightningStrobe,
  STAGE_ART_WIDTH,
  STAGE_SCENES,
  StageAtmosphere,
  type AtmosphereFrame,
} from './stageAtmosphere';
import {
  createSuperAnimFrame,
  createSuperGhost,
  getSuperChoreography,
  sampleSuperAnim,
  sampleSuperGhost,
  SuperAnimFrame,
  SuperGhost,
  SuperImpactStyle,
} from './superAnim';
import {
  chainOpenerLean,
  combineSparkScale,
  getChainCalloutText,
  getChainIntensity,
  getChainSpriteFrame,
  getChainStyle,
  isChainOpener,
  readChainLink,
  sampleChainPose,
  type ChainLinkInfo,
} from './comboChain';
import {
  CHAIN_BADGE_FONT,
  CHAIN_BADGE_HEIGHT,
  CHAIN_BADGE_LIFE,
  chainBadgeWidth,
  createChainArc,
  createChainBurst,
  drawChainArc,
  drawChainBadge,
  drawChainBurst,
  MAX_CHAIN_ARCS,
  MAX_CHAIN_BURSTS,
  pushBounded,
  type ChainArcFx,
  type ChainBadgeFx,
  type ChainBurstFx,
} from './chainVfx';
import {
  comboTierProgress,
  getComboIntensity,
  shouldComboImpactFlash,
  superComboHits,
  type ComboIntensity,
} from './comboIntensity';
import {
  createSuperVfxScene,
  drawSuperBackVfx,
  drawSuperCutInMotif,
  drawSuperFrontVfx,
  kageClonePath,
  SuperSegment,
  SuperVfxScene,
  yumiSlashSegment,
} from './superVfx';
import {
  createThrowAnimSample,
  createThrowGhostSample,
  getThrowChoreography,
  sampleThrowAnim,
  sampleThrowGhost,
  THROW_TORSO_PIVOT_Y,
  type ThrowAnimSample,
  type ThrowGhostSample,
} from './throwAnim';
import {
  createThrowVfxScene,
  drawThrowBackVfx,
  drawThrowFrontVfx,
  drawThrowSlamResidualVfx,
  resolveThrowVfxPalette,
  type ThrowVfxScene,
} from './throwVfx';
import {
  AfterimageGhost,
  CombatCallout,
  DustPuff,
  Facing,
  FighterDefinition,
  FighterId,
  FighterState,
  GameState,
  GROUND_Y,
  KO_SLOWMO_FRAMES,
  KO_SLOWMO_RATE,
  MAX_SUPER_METER,
  SUPER_FLASH_FRAMES,
  MoveDefinition,
  MoveId,
  MoveStrength,
  PlayerIndex,
  ProjectileState,
  Rect,
  SparkEvent,
  SpriteSheetKey,
  STAGE_HEIGHT,
  STAGE_LEFT_BOUND,
  STAGE_RIGHT_BOUND,
  STAGE_WIDTH,
  StageId,
  VfxEventType,
} from './types';

export interface RenderOptions {
  /** Suppress the background canvas announcer banner while the match-end modal is open. */
  suppressMatchEndBanner?: boolean;
  /** Override the match-end banner text/subtext for client-local perspective (e.g. online matches). */
  matchEndBannerOverride?: { text: string; subtext?: string };
}

export function shouldDrawAnnouncerBanner(
  state: GameState,
  options?: RenderOptions,
): boolean {
  if (!state.banner || !state.bannerText || state.superFlashFrames > 0) {
    return false;
  }
  if (state.phase === 'matchEnd' && options?.suppressMatchEndBanner) {
    return false;
  }
  return true;
}

const SHEET_KEYS: readonly SpriteSheetKey[] = [
  'idle',
  'walk',
  'attacks',
  'specials',
  'reactions',
  'portrait',
];

/** Minimal sheets needed for Title Screen / Character Select portraits before a fight starts. */
const TITLE_SHEET_KEYS: readonly SpriteSheetKey[] = ['idle', 'portrait'];

const SPRITE_FRAME_SIZE = 128;
const SPRITE_SCALE = 3; // Crisp 3x integer scale -> 384x384 draw box
const SPRITE_DRAW_SIZE = SPRITE_FRAME_SIZE * SPRITE_SCALE; // 384
const ANCHOR_X = 64 * SPRITE_SCALE; // 192
const ANCHOR_Y = SPRITE_ANCHOR_ROW * SPRITE_SCALE; // 330 -> foot baseline y=110 maps directly to GROUND_Y=476
const CONTOUR_FRAME_SIZE = SPRITE_FRAME_SIZE + 2; // 130x130 padded 1-texel border
const CONTOUR_DRAW_SIZE = CONTOUR_FRAME_SIZE * SPRITE_SCALE; // 390x390
const MAX_CONTOUR_CACHE = 32;
const MAX_RIM_CACHE = 48;
const MAX_BOUNCE_CACHE = 32;
const CONTOUR_CARDINAL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [2, 1],
  [1, 0],
  [1, 2],
];

const CAMERA_MIN_ZOOM = 1.0;
const CAMERA_CLOSE_ZOOM = 1.12;
const CAMERA_DRAMATIC_ZOOM = 1.18;
const CAMERA_FAR_DIST = 480;
const CAMERA_CLOSE_DIST = 170;
const STAGE_DRAW_PAD = 28; // Prevents edge gaps even during peak screen shake at 1.0x zoom
const MIN_CANVAS_WIDTH = STAGE_WIDTH; // 960
const MAX_CANVAS_WIDTH = 1440;
const AFTERIMAGE_RING_CAPACITY = 32;
export const MAX_GROUND_DECALS = 4;
const MAX_SLIP_RINGS = 6;
const CAMERA_SUPER_MAX_ZOOM = 1.36;
/** Phantom clone sprite poses for Kage's Phantom Mirage (one per clone strike). */
const KAGE_CLONE_POSES: ReadonlyArray<{ sheet: SpriteSheetKey; frameIndex: number }> = [
  { sheet: 'specials', frameIndex: 1 },
  { sheet: 'attacks', frameIndex: 1 },
  { sheet: 'attacks', frameIndex: 2 },
  { sheet: 'specials', frameIndex: 0 },
];

/** Upper bounds on live hit sparks and aura sparks (oldest are dropped first). */
const MAX_SPARKS = 48;
const MAX_AURA_SPARKS = 48;

const CALLOUT_FONT = 'bold italic 20px Impact, "Arial Narrow", sans-serif';
const CALLOUT_PAD_X = 14;

/** Four-way pixel offsets used to draw sprite rim outlines. */
const EX_RIM_OFFSETS: ReadonlyArray<readonly [number, number]> = [[-3, 0], [3, 0], [0, -3], [0, 3]];
const PARRY_RIM_OFFSETS: ReadonlyArray<readonly [number, number]> = [[-4, 0], [4, 0], [0, -4], [0, 4]];
const NO_SHAKE = { x: 0, y: 0 } as const;

type FighterSparkElement = 'flame' | 'cyber' | 'forge' | 'voltaic' | 'astral';

const FIGHTER_SPARK_ELEMENT: Readonly<Record<FighterId, FighterSparkElement>> = {
  kael: 'flame',
  raja: 'flame',
  rexx: 'flame',
  yumi: 'cyber',
  kage: 'cyber',
  gaius: 'forge',
  kurogane: 'forge',
  volt: 'voltaic',
  hana: 'astral',
  nyx: 'astral',
};

const SUPER_CUTIN_KANJI: Readonly<Record<FighterId, string>> = {
  kael: '炎',
  yumi: '',
  gaius: '剛',
  nyx: '虚',
  kage: '影',
  raja: '虎',
  kurogane: '覇',
  volt: '雷',
  hana: '氷',
  rexx: '陽',
};

// Fixed glow ramps, rendered once and reused as sprites.
const GOLD_MASTERY_AURA_STOPS: GlowStops = [
  [0, 'rgba(255, 248, 204, 0.56)'],
  [0.36, 'rgba(255, 212, 71, 0.36)'],
  [0.72, 'rgba(184, 123, 18, 0.18)'],
  [1, 'rgba(184, 123, 18, 0)'],
];

export interface MasteryRimSpec {
  color: string;
  outerColor: string | null;
  alpha: number;
  outerAlpha: number;
  offsetPx: number;
  outerOffsetPx: number;
}

export interface GoldSheenSample {
  /** Whether the periodic diagonal sheen band is currently sweeping across the sprite. */
  active: boolean;
  /** Normalized progress across the active sweep [0..1]. */
  progress: number;
  /** Sweep band center in 128px frame coordinates (x + y = bandOffset). */
  bandOffset: number;
  /** Overall opacity of the specular sweep [0..1]. */
  alpha: number;
}

/** Samples the periodic diagonal 24K gold shimmer sweep in 128x128 sprite-frame space. */
export function sampleGoldSheen(tick: number, calm = false): GoldSheenSample {
  const period = calm ? 150 : 108;
  const duration = 28;
  const safeTick = Number.isFinite(tick) ? Math.floor(tick) : 0;
  const phase = ((safeTick % period) + period) % period;
  if (phase >= duration) {
    return { active: false, progress: 0, bandOffset: -24, alpha: 0 };
  }
  const progress = phase / duration;
  const bandOffset = -24 + progress * 304;
  const alpha = Math.sin(progress * Math.PI) * (calm ? 0.45 : 0.74);
  return { active: true, progress, bandOffset, alpha };
}

/** Samples the silhouette rim specification for Tier 3, Tier 5, and Tier 10 mastery palettes. */
export function sampleMasteryRim(
  palette: PaletteId,
  accentColor: string,
  secondaryColor: string,
  tick: number,
  calm = false,
): MasteryRimSpec | null {
  const tier = getPaletteVisualTier(palette);
  if (tier < 3) return null;
  const speed = calm ? 0.5 : 1;
  const wave = Math.sin(tick * 0.16 * speed);
  const wave2 = Math.sin(tick * 0.2 * speed + 1.1);

  if (tier === 3) {
    return {
      color: accentColor,
      outerColor: null,
      alpha: 0.34 + 0.12 * wave,
      outerAlpha: 0,
      offsetPx: 2,
      outerOffsetPx: 0,
    };
  }

  if (tier === 5) {
    return {
      color: accentColor,
      outerColor: secondaryColor,
      alpha: 0.5 + 0.16 * wave,
      outerAlpha: 0.22 + 0.08 * wave2,
      offsetPx: 3,
      outerOffsetPx: 5,
    };
  }

  const sheen = sampleGoldSheen(tick, calm);
  const isGlint = sheen.active || Math.sin(tick * 0.18 * speed) > 0.68;
  return {
    color: isGlint ? '#fff6c2' : '#ffd84d',
    outerColor: '#ffd84d',
    alpha: isGlint ? 0.72 : 0.56 + 0.14 * wave,
    outerAlpha: 0.28 + 0.1 * wave2,
    offsetPx: 3,
    outerOffsetPx: 5,
  };
}

/** Resolves the upgraded dash/afterimage trail tint for the worn mastery palette. */
export function resolveMasteryTrailColor(
  palette: PaletteId,
  accentColor: string,
  secondaryColor: string,
  fallbackColor: string,
  tick: number,
): string {
  const tier = getPaletteVisualTier(palette);
  if (tier === 10) return tick % 4 === 0 ? '#fff3b0' : '#ffd84d';
  if (tier === 5) return tick % 4 === 0 ? secondaryColor : accentColor;
  if (tier === 3) return accentColor;
  return fallbackColor;
}

const EX_AURA_STOPS: GlowStops = [
  [0, 'rgba(255, 250, 195, 0.52)'],
  [0.45, 'rgba(255, 215, 0, 0.32)'],
  [1, 'rgba(255, 175, 0, 0)'],
];
const FISSURE_STOPS: GlowStops = [
  [0, 'rgba(255, 110, 32, 0.62)'],
  [0.6, 'rgba(220, 30, 20, 0.25)'],
  [1, 'rgba(220, 30, 20, 0)'],
];
const EX_FISSURE_STOPS: GlowStops = [
  [0, 'rgba(255, 224, 96, 0.72)'],
  [0.6, 'rgba(220, 30, 20, 0.25)'],
  [1, 'rgba(220, 30, 20, 0)'],
];
const PROJ_CONTRAST_STOPS: GlowStops = [
  [0, 'rgba(4, 6, 16, 0.92)'],
  [0.45, 'rgba(4, 6, 16, 0.52)'],
  [0.78, 'rgba(4, 6, 16, 0.16)'],
  [1, 'rgba(4, 6, 16, 0)'],
];
/** Seismic wave rock pillars: x offset, base width, and height relative to the wave. */
const SEISMIC_PILLARS: ReadonlyArray<{ ox: number; w: number; rise: number }> = [
  { ox: -18, w: 22, rise: 0.74 },
  { ox: 2, w: 30, rise: 1.02 },
  { ox: 22, w: 20, rise: 0.64 },
];
const TRAIN_NOSE_STOPS: GlowStops = [
  [0, 'rgba(255, 255, 255, 0.95)'],
  [0.35, 'rgba(72, 240, 255, 0.55)'],
  [1, 'rgba(0, 180, 255, 0)'],
];

type SpriteImage = HTMLImageElement | HTMLCanvasElement;
type SheetMap = Record<SpriteSheetKey, SpriteImage | null>;

type InternalSparkType = VfxEventType | 'parry' | 'counter';

interface ProceduralPoseTransform {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  rotate: number;
  /** Optional vertical rotation pivot in local fighter pixels (0 = feet, -96 = torso center). */
  pivotY?: number;
}

interface AfterimageEntry {
  active: boolean;
  owner: PlayerIndex;
  fighterId: FighterId;
  sheet: SpriteSheetKey;
  frameIndex: number;
  x: number;
  y: number;
  facing: Facing;
  color: string;
  trailColor: string;
  isLuminous: boolean;
  speedStretch: number;
  alpha: number;
  age: number;
  maxAge: number;
  skewX: number;
  scaleX: number;
  scaleY: number;
  offsetY: number;
  rotate: number;
}

type GroundDecalKind = 'scorch' | 'crack' | 'frost' | 'ripple';

interface GroundImpactDecal {
  active: boolean;
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  kind: GroundDecalKind;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
  seed: number;
}

interface GroundSlipRing {
  active: boolean;
  x: number;
  y: number;
  facing: Facing;
  color: string;
  accentColor: string;
  maxRadiusX: number;
  age: number;
  maxAge: number;
  isDirectional: boolean;
}

interface SparkInstance {
  type: InternalSparkType;
  x: number;
  y: number;
  facing: Facing;
  strength: MoveStrength;
  color: string;
  label: string;
  age: number;
  maxAge: number;
  seed: number;
  /** Size multiplier for hits landed deeper into a regular chain (default 1). */
  chainScale?: number;
  /** Visual mastery tier of the attacker/owner (0, 1, 3, 5, 10) for tier-specific spark accents. */
  masteryTier?: PaletteVisualTier;
  /** Secondary tier accent color for multi-tone mastery spark flares. */
  secondaryColor?: string;
  /** Fighter who caused the spark, for effects that change shape per fighter. */
  fighterId?: FighterId;
}

interface RainDrop {
  x: number;
  y: number;
  speedY: number;
  length: number;
  alpha: number;
}

interface FloorRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  splashTimer: number;
}

interface SunsetEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  phase: number;
}

interface BulletTrainBeam {
  active: boolean;
  x: number;
  y: number;
  dir: Facing;
  speed: number;
  length: number;
  cooldown: number;
}

interface AuraSpark {
  x: number;
  y: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  shape?: 'streak' | 'diamond';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getScreenShakeMultiplier(setting: ScreenShakeSetting): number {
  switch (setting) {
    case 'off':
      return 0;
    case 'low':
      return 0.45;
    case 'full':
    default:
      return 1;
  }
}

export function computeEffectiveShake(
  baseOffset: number,
  comboMult: number,
  cineShake: number,
  setting: ScreenShakeSetting,
  clampMax = 22,
): number {
  const mult = getScreenShakeMultiplier(setting);
  if (mult <= 0) return 0;
  return clamp((baseOffset * comboMult + cineShake) * mult, -clampMax, clampMax);
}

interface KoStep {
  fromX: number;
  fromY: number;
  x: number;
  y: number;
}

export class ArcadeRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tintCanvas: HTMLCanvasElement;
  private tintCtx: CanvasRenderingContext2D;

  // Dynamic ultrawide logical viewport (height locked at STAGE_HEIGHT = 540)
  private canvasWidth = STAGE_WIDTH;
  private viewOffsetX = 0;

  // Shared asset preloader state (1 initial title stage + idle/portrait per fighter; rest lazy-loaded)
  private preloadPromise: Promise<void> | null = null;
  private assetsLoaded = 0;
  private readonly assetsTotal = 1 + ROSTER_ORDER.length * TITLE_SHEET_KEYS.length;
  private progressListeners = new Set<(loaded: number, total: number) => void>();
  private readonly stageImagePromises = new Map<StageId, Promise<HTMLImageElement | null>>();
  private readonly sheetPromises = new Map<string, Promise<SpriteImage | null>>();

  private stageImages: Record<StageId, HTMLImageElement | null> = {
    neon_rooftop: null,
    shibuya_skyrail: null,
    ironclad_foundry: null,
    astral_observatory: null,
    midnight_bamboo_shrine: null,
    bangkok_neon_ring: null,
    crimson_citadel: null,
    voltaic_turbine: null,
    glacier_sanctum: null,
    kyoto_night_market: null,
  };
  private stageSkyGradients: Record<StageId, CanvasGradient>;
  private stageFloorGradients: Record<StageId, CanvasGradient>;
  private stageVignetteGradient: CanvasGradient;
  private sheets: Record<FighterId, SheetMap>;
  /** Recolored copies of the sheets, keyed by `${fighterId}:${palette}`, baked lazily. */
  private readonly paletteSheets = new Map<string, SheetMap>();
  private readonly portraitUrls = new Map<string, string>();
  private readonly paletteLooks = new Map<string, FighterDefinition>();
  private palettes: readonly [PaletteId, PaletteId] = ['default', 'default'];

  // Pre-rendered glows & cached gradients shared by every effect (no per-frame gradient builds)
  private readonly glows = new GlowSpriteCache(80);
  private readonly gradients = new GradientCache();
  private readonly halftonePattern: CanvasPattern | null = null;
  private readonly meterAuras = new Map<string, HTMLCanvasElement>();
  private readonly superAuras = new Map<string, HTMLCanvasElement>();
  private readonly apexAuras = new Map<string, HTMLCanvasElement>();
  private readonly contourCache = new Map<string, HTMLCanvasElement>();
  private readonly rimCache = new Map<string, HTMLCanvasElement>();
  private readonly bounceCache = new Map<string, HTMLCanvasElement>();
  private readonly atmosphere = new StageAtmosphere(this.glows, this.gradients);
  private readonly atmosphereFrame: AtmosphereFrame = {
    tick: 0,
    left: 0,
    right: STAGE_WIDTH,
    camX: STAGE_WIDTH / 2,
    art: { x: -52, y: -30, scale: 0.83 },
    reactive: 0,
    reactiveColor: '#00e5ff',
    lightning: 0,
    calm: false,
  };

  // Dynamic combat lighting
  private readonly lightPool = new CombatLightPool();
  private readonly frameLights = new FrameLightList();
  private readonly fighterLightIdx: number[] = [];
  private readonly koBeat = createKoBeat();
  private readonly koBurst: KoBurst = { alpha: 0, radius: 0, ring: 0 };
  /** World point where the final blow landed. */
  private koImpact = { x: STAGE_WIDTH / 2, y: GROUND_Y - 88 };
  private koStartZoom = CAMERA_MIN_ZOOM;
  /** Fighter positions at the last two simulation steps of a KO, for smooth slow motion. */
  private koSteps: [KoStep, KoStep] = [
    { fromX: 0, fromY: 0, x: 0, y: 0 },
    { fromX: 0, fromY: 0, x: 0, y: 0 },
  ];
  private koBeatFrame = -1;
  /** Extra in-canvas text scale for small displays (see canvasTextScale). */
  private textScale = 1;
  private readonly labelWidths = new Map<string, number>();

  // Ambient stage atmosphere
  private rain: RainDrop[] = [];
  private ripples: FloorRipple[] = [];
  private embers: SunsetEmber[] = [];
  private trainBeam: BulletTrainBeam = {
    active: false,
    x: -420,
    y: 308,
    dir: 1,
    speed: 36,
    length: 440,
    cooldown: 110,
  };

  // Stage 1 reactive lightning & neon flicker
  private lightningCooldown = 220;
  private lightningAlpha = 0;
  private lightningBoltX = 280;
  private lightningSeed = 1;
  private neonFlickerTimer = 0;
  private neonFlickerColor = '#00e5ff';

  // Dynamic fighting camera
  private camZoom = CAMERA_MIN_ZOOM;
  private camCenterX = STAGE_WIDTH / 2;
  private camCenterY = STAGE_HEIGHT / 2;

  // Transient combat VFX (ring-buffered afterimages + local pixel dust + sparks + ground decals/slip rings)
  private afterimageRing: AfterimageEntry[] = [];
  private afterimageCursor = 0;
  private readonly groundDecals: GroundImpactDecal[] = [];
  private groundDecalCursor = 0;
  private readonly slipRings: GroundSlipRing[] = [];
  private slipRingCursor = 0;
  private sparks: SparkInstance[] = [];
  private auraSparks: AuraSpark[] = [];
  private localDust: DustPuff[] = [];
  private nextLocalDustId = 1;
  private seenCalloutIds = new Set<number>();

  // Per-fighter procedural animation & 2-frame impact white-flash tracking
  private prevGrounded: [boolean, boolean] = [true, true];
  private landingSquashFrames: [number, number] = [0, 0];
  private takeoffStretchFrames: [number, number] = [0, 0];
  private prevFlashTimer: [number, number] = [0, 0];
  private hitFlashPeakFrames: [number, number] = [0, 0];
  private prevFighterState: [FighterState['state'], FighterState['state']] = ['idle', 'idle'];
  private prevFacing: [Facing, Facing] = [1, -1];
  private turnaroundFrames: [number, number] = [0, 0];
  private wakeupFrames: [number, number] = [0, 0];
  private knockdownLandFrames: [number, number] = [0, 0];
  private crouchExitFrames: [number, number] = [0, 0];
  private prevWalkStepBucket: [number, number] = [-1, -1];
  private lastHitStrength: MoveStrength = 'heavy';
  private hitstopPeakFrames = 0;
  private lastImpactX = STAGE_WIDTH / 2;
  private lastImpactY = GROUND_Y - 108;
  private lastImpactColor = '#ffd447';
  private lastImpactStrength: MoveStrength = 'heavy';
  private lastImpactIsCounter = false;
  private lastImpactIsParry = false;
  private chromaticAccentFrames = 0;
  private compactViewport = false;
  private screenShakeSetting: ScreenShakeSetting = 'full';
  private reducedFlashes = false;

  private lastBannerKey = '';
  private bannerAnimFrame = 0;
  private lastComboCount: [number, number] = [0, 0];
  private comboPopFrame: [number, number] = [0, 0];
  private comboTierPulseFrame: [number, number] = [0, 0];
  private lastComboTier: [number, number] = [0, 0];
  private koFlashAlpha = 0;
  private prevPhase: GameState['phase'] = 'roundIntro';
  private animTick = 0;

  // Super attack choreography (superAnim.ts) — reusable buffers, zero per-frame allocations
  private superFrames: [SuperAnimFrame, SuperAnimFrame] = [
    createSuperAnimFrame(),
    createSuperAnimFrame(),
  ];
  private superGhost: SuperGhost = createSuperGhost();
  private superProc: [ProceduralPoseTransform, ProceduralPoseTransform] = [
    { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0, rotate: 0 },
    { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0, rotate: 0 },
  ];
  private superVfxScene: SuperVfxScene = createSuperVfxScene();
  private superSegment: SuperSegment = { x1: 0, y1: 0, x2: 0, y2: 0 };
  private superFlashRemaining: [number, number] = [0, 0];
  private superImpactKey: [number, number] = [-1, -1];
  private superStartCombo: [number, number] = [0, 0];
  private comboPunchZoom = 0;
  private comboImpactFlashTimer = 0;
  private comboImpactColor = '#00e5ff';
  private activeComboIntensity: Readonly<ComboIntensity> = getComboIntensity(0);

  // Regular chain links & finishers (comboChain.ts / chainVfx.ts)
  private chainArcs: ChainArcFx[] = [];
  private chainBursts: ChainBurstFx[] = [];
  private chainBadges: [ChainBadgeFx | null, ChainBadgeFx | null] = [null, null];
  /** Start frame of the last move whose arc was spawned / whose hit was confirmed. */
  private chainArcMove: [number, number] = [-1, -1];
  private chainHitMove: [number, number] = [-1, -1];

  private superImpactTimer: [number, number] = [0, 0];
  private superImpactDuration: [number, number] = [1, 1];
  private superImpactStrength: [number, number] = [0, 0];
  private superImpactStyle: [SuperImpactStyle, SuperImpactStyle] = ['white', 'white'];

  // Choreographed throw animation & VFX (throwAnim.ts / throwVfx.ts) — reusable zero-alloc buffers
  private readonly throwSample: ThrowAnimSample = createThrowAnimSample();
  private readonly throwGhost: ThrowGhostSample = createThrowGhostSample();
  private readonly throwVfxScene: ThrowVfxScene = createThrowVfxScene();
  private readonly throwProc: [ProceduralPoseTransform, ProceduralPoseTransform] = [
    { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0, rotate: 0, pivotY: 0 },
    { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0, rotate: 0, pivotY: 0 },
  ];
  private activeThrowAttackerIdx: PlayerIndex | -1 = -1;
  private activeThrowVictimIdx: PlayerIndex | -1 = -1;
  private activeThrowVictimWorldX = 0;
  private activeThrowVictimWorldY = GROUND_Y;
  private activeHitstopFrames = 0;
  private readonly throwSlamResidual: {
    active: boolean;
    attackerIdx: PlayerIndex;
    fighterId: FighterId;
    attackerX: number;
    attackerY: number;
    slamX: number;
    slamY: number;
    facing: Facing;
    age: number;
    maxAge: number;
    holdPoseSheet: SpriteSheetKey;
    holdPoseFrame: number;
    holdProc: ProceduralPoseTransform;
  } = {
    active: false,
    attackerIdx: 0,
    fighterId: 'kael',
    attackerX: 0,
    attackerY: GROUND_Y,
    slamX: 0,
    slamY: GROUND_Y,
    facing: 1,
    age: 0,
    maxAge: 14,
    holdPoseSheet: 'attacks',
    holdPoseFrame: 1,
    holdProc: { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, skewX: 0, rotate: 0, pivotY: 0 },
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvasWidth = STAGE_WIDTH;
    this.viewOffsetX = 0;
    canvas.width = STAGE_WIDTH;
    canvas.height = STAGE_HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;

    // Pre-allocate fixed-size ring buffer for afterimage trails (zero per-frame GC churn)
    for (let i = 0; i < AFTERIMAGE_RING_CAPACITY; i++) {
      this.afterimageRing.push({
        active: false,
        owner: 0,
        fighterId: 'kael',
        sheet: 'idle',
        frameIndex: 0,
        x: 0,
        y: 0,
        facing: 1,
        color: '#ffffff',
        trailColor: '#00e5ff',
        isLuminous: false,
        speedStretch: 1.04,
        alpha: 0,
        age: 0,
        maxAge: 1,
        skewX: 0,
        scaleX: 1,
        scaleY: 1,
        offsetY: 0,
        rotate: 0,
      });
    }

    // Pre-allocate fixed-capacity ground impact decal pool (MAX_GROUND_DECALS = 4, zero GC)
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      this.groundDecals.push({
        active: false,
        x: 0,
        y: GROUND_Y + 2,
        radiusX: 56,
        radiusY: 14,
        kind: 'crack',
        color: '#88d8f8',
        accentColor: '#ffffff',
        age: 0,
        maxAge: 55,
        seed: i + 1,
      });
    }

    // Pre-allocate fixed-capacity ground landing / dash slip ring pool (zero GC)
    for (let i = 0; i < MAX_SLIP_RINGS; i++) {
      this.slipRings.push({
        active: false,
        x: 0,
        y: GROUND_Y + 2,
        facing: 1,
        color: '#88d8f8',
        accentColor: '#ffffff',
        maxRadiusX: 48,
        age: 0,
        maxAge: 14,
        isDirectional: false,
      });
    }

    this.tintCanvas = document.createElement('canvas');
    this.tintCanvas.width = SPRITE_FRAME_SIZE;
    this.tintCanvas.height = SPRITE_FRAME_SIZE;
    const tCtx = this.tintCanvas.getContext('2d');
    if (!tCtx) {
      throw new Error('Could not acquire offscreen tint context');
    }
    this.tintCtx = tCtx;
    this.tintCtx.imageSmoothingEnabled = false;

    // Pre-bake a tiny 8x8 diagonal halftone/scanline tile for cut-ins and announcer banners
    if (typeof ctx.createPattern === 'function') {
      const patCanvas = document.createElement('canvas');
      patCanvas.width = 8;
      patCanvas.height = 8;
      const pCtx = patCanvas.getContext('2d');
      if (pCtx) {
        pCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        pCtx.fillRect(0, 0, 8, 1);
        pCtx.fillStyle = 'rgba(255, 255, 255, 0.34)';
        pCtx.fillRect(1, 2, 2, 2);
        pCtx.fillRect(5, 6, 2, 2);
        this.halftonePattern = ctx.createPattern(patCanvas, 'repeat');
      }
    }

    // Cache static sky, floor, vignette, and ambient sign gradients per stage (zero per-frame allocations)
    const rooftopSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    rooftopSky.addColorStop(0, '#070b1e');
    rooftopSky.addColorStop(0.7, '#111a3d');
    rooftopSky.addColorStop(1, '#090c1a');

    const shibuyaSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    shibuyaSky.addColorStop(0, '#1d1035');
    shibuyaSky.addColorStop(0.45, '#8f2438');
    shibuyaSky.addColorStop(0.68, '#e86a33');
    shibuyaSky.addColorStop(1, '#1a192b');

    const foundrySky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    foundrySky.addColorStop(0, '#140907');
    foundrySky.addColorStop(0.55, '#3b150c');
    foundrySky.addColorStop(1, '#120806');

    const astralSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    astralSky.addColorStop(0, '#070a24');
    astralSky.addColorStop(0.55, '#1d164a');
    astralSky.addColorStop(1, '#090b1d');

    const bambooSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    bambooSky.addColorStop(0, '#041214');
    bambooSky.addColorStop(0.58, '#0b2426');
    bambooSky.addColorStop(1, '#050d10');

    const bangkokSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    bangkokSky.addColorStop(0, '#0e081c');
    bangkokSky.addColorStop(0.55, '#2b1330');
    bangkokSky.addColorStop(1, '#130b18');

    const citadelSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    citadelSky.addColorStop(0, '#18040a');
    citadelSky.addColorStop(0.5, '#470a18');
    citadelSky.addColorStop(1, '#120408');

    const voltaicSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    voltaicSky.addColorStop(0, '#041219');
    voltaicSky.addColorStop(0.55, '#0b2b34');
    voltaicSky.addColorStop(1, '#061417');

    const glacierSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    glacierSky.addColorStop(0, '#071128');
    glacierSky.addColorStop(0.52, '#13315c');
    glacierSky.addColorStop(1, '#0b1c36');

    const kyotoSky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    kyotoSky.addColorStop(0, '#0a0b1d');
    kyotoSky.addColorStop(0.54, '#2d1424');
    kyotoSky.addColorStop(1, '#120a14');

    this.stageSkyGradients = {
      neon_rooftop: rooftopSky,
      shibuya_skyrail: shibuyaSky,
      ironclad_foundry: foundrySky,
      astral_observatory: astralSky,
      midnight_bamboo_shrine: bambooSky,
      bangkok_neon_ring: bangkokSky,
      crimson_citadel: citadelSky,
      voltaic_turbine: voltaicSky,
      glacier_sanctum: glacierSky,
      kyoto_night_market: kyotoSky,
    };

    const rooftopFloor = ctx.createLinearGradient(0, GROUND_Y - 12, 0, STAGE_HEIGHT);
    rooftopFloor.addColorStop(0, 'rgba(0, 229, 255, 0.14)');
    rooftopFloor.addColorStop(0.5, 'rgba(18, 28, 62, 0.08)');
    rooftopFloor.addColorStop(1, 'rgba(6, 10, 24, 0.18)');

    const shibuyaFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    shibuyaFloor.addColorStop(0, 'rgba(255, 130, 56, 1)');
    shibuyaFloor.addColorStop(0.5, 'rgba(255, 198, 92, 0.68)');
    shibuyaFloor.addColorStop(1, 'rgba(180, 40, 60, 0.36)');

    const foundryFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    foundryFloor.addColorStop(0, 'rgba(255, 122, 34, 0.85)');
    foundryFloor.addColorStop(0.5, 'rgba(255, 166, 72, 0.45)');
    foundryFloor.addColorStop(1, 'rgba(90, 24, 8, 0.25)');

    const astralFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    astralFloor.addColorStop(0, 'rgba(103, 232, 249, 0.72)');
    astralFloor.addColorStop(0.5, 'rgba(167, 139, 250, 0.45)');
    astralFloor.addColorStop(1, 'rgba(30, 20, 75, 0.25)');

    const bambooFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    bambooFloor.addColorStop(0, 'rgba(52, 232, 158, 0.65)');
    bambooFloor.addColorStop(0.5, 'rgba(255, 168, 76, 0.32)');
    bambooFloor.addColorStop(1, 'rgba(8, 28, 26, 0.25)');

    const bangkokFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    bangkokFloor.addColorStop(0, 'rgba(255, 176, 32, 0.75)');
    bangkokFloor.addColorStop(0.5, 'rgba(255, 77, 109, 0.42)');
    bangkokFloor.addColorStop(1, 'rgba(38, 12, 28, 0.25)');

    const citadelFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    citadelFloor.addColorStop(0, 'rgba(235, 30, 68, 0.82)');
    citadelFloor.addColorStop(0.5, 'rgba(168, 18, 42, 0.46)');
    citadelFloor.addColorStop(1, 'rgba(36, 6, 14, 0.28)');

    const voltaicFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    voltaicFloor.addColorStop(0, 'rgba(0, 245, 212, 0.72)');
    voltaicFloor.addColorStop(0.5, 'rgba(57, 255, 20, 0.36)');
    voltaicFloor.addColorStop(1, 'rgba(6, 26, 28, 0.28)');

    const glacierFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    glacierFloor.addColorStop(0, 'rgba(125, 211, 252, 0.72)');
    glacierFloor.addColorStop(0.5, 'rgba(192, 132, 252, 0.36)');
    glacierFloor.addColorStop(1, 'rgba(14, 30, 58, 0.26)');

    const kyotoFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    kyotoFloor.addColorStop(0, 'rgba(255, 122, 60, 0.78)');
    kyotoFloor.addColorStop(0.5, 'rgba(255, 87, 34, 0.44)');
    kyotoFloor.addColorStop(1, 'rgba(34, 14, 18, 0.28)');

    this.stageFloorGradients = {
      neon_rooftop: rooftopFloor,
      shibuya_skyrail: shibuyaFloor,
      ironclad_foundry: foundryFloor,
      astral_observatory: astralFloor,
      midnight_bamboo_shrine: bambooFloor,
      bangkok_neon_ring: bangkokFloor,
      crimson_citadel: citadelFloor,
      voltaic_turbine: voltaicFloor,
      glacier_sanctum: glacierFloor,
      kyoto_night_market: kyotoFloor,
    };

    const vignette = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    vignette.addColorStop(0, 'rgba(4, 7, 18, 0.32)');
    vignette.addColorStop(0.55, 'rgba(4, 7, 18, 0.03)');
    vignette.addColorStop(1, 'rgba(4, 7, 18, 0.22)');
    this.stageVignetteGradient = vignette;

    this.sheets = {
      kael: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      yumi: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      gaius: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      nyx: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      kage: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      raja: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      kurogane: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      volt: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      hana: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
      rexx: {
        idle: null,
        walk: null,
        attacks: null,
        specials: null,
        reactions: null,
        portrait: null,
      },
    };

    this.compactViewport = this.detectCompactViewport();
    this.initStageAtmosphere();
    void this.preloadAll();
  }

  private detectCompactViewport(): boolean {
    if (typeof window === 'undefined') return false;
    const clientH = this.canvas.clientHeight || 0;
    if (clientH > 0 && clientH <= 480) return true;
    if (window.innerWidth > 0 && window.innerWidth <= 900) return true;
    if (typeof window.matchMedia === 'function') {
      try {
        if (window.matchMedia('(pointer: coarse)').matches) return true;
      } catch {
        // Ignore unsupported media query
      }
    }
    return false;
  }

  private isLiteQuality(): boolean {
    return this.atmosphereFrame.calm || this.compactViewport;
  }

  /**
   * Adapts the logical canvas backing width for edge-to-edge ultrawide landscape rendering.
   * Logical height stays locked at STAGE_HEIGHT (540) and core 960x540 combat coordinates
   * stay horizontally centered while stage artwork & atmosphere span edge-to-edge.
   */
  public setViewportAspect(aspectRatio: number): void {
    const safeAspect =
      Number.isFinite(aspectRatio) && aspectRatio > 0
        ? aspectRatio
        : STAGE_WIDTH / STAGE_HEIGHT;
    const rawWidth = Math.round(
      Math.max(MIN_CANVAS_WIDTH, Math.min(MAX_CANVAS_WIDTH, STAGE_HEIGHT * safeAspect)),
    );
    const evenWidth = clamp(Math.round(rawWidth / 2) * 2, MIN_CANVAS_WIDTH, MAX_CANVAS_WIDTH);
    this.textScale = canvasTextScale(this.canvas.clientHeight);
    this.compactViewport = this.detectCompactViewport();

    if (
      evenWidth === this.canvasWidth &&
      this.canvas.width === evenWidth &&
      this.canvas.height === STAGE_HEIGHT
    ) {
      return;
    }

    this.canvasWidth = evenWidth;
    this.viewOffsetX = (evenWidth - STAGE_WIDTH) / 2;
    this.canvas.width = evenWidth;
    this.canvas.height = STAGE_HEIGHT;
    this.ctx.imageSmoothingEnabled = false;
    this.redistributeAtmosphereForViewport();
  }

  private getWorldBounds(): { left: number; right: number; width: number } {
    const pad = STAGE_DRAW_PAD;
    const left = -this.viewOffsetX - pad;
    const right = STAGE_WIDTH + this.viewOffsetX + pad;
    return { left, right, width: right - left };
  }

  private redistributeAtmosphereForViewport(): void {
    const spanLeft = -this.viewOffsetX - 24;
    const spanWidth = this.canvasWidth + 48;
    for (let i = 0; i < this.rain.length; i++) {
      this.rain[i].x = spanLeft + (((i * 157) % Math.max(1, spanWidth)));
    }
    const ripLeft = -this.viewOffsetX + 24;
    const ripWidth = Math.max(200, this.canvasWidth - 48);
    for (let i = 0; i < this.ripples.length; i++) {
      this.ripples[i].x = ripLeft + ((i * 179) % ripWidth);
    }
    for (let i = 0; i < this.embers.length; i++) {
      this.embers[i].x = spanLeft + ((i * 131) % Math.max(1, spanWidth));
    }
  }

  private initStageAtmosphere(): void {
    const spanLeft = -this.viewOffsetX - 24;
    const spanWidth = this.canvasWidth + 48;

    this.rain = [];
    for (let i = 0; i < 84; i++) {
      this.rain.push({
        x: spanLeft + ((i * 157) % spanWidth),
        y: (i * 89) % STAGE_HEIGHT,
        speedY: 11 + (i % 5) * 2.2,
        length: 12 + (i % 4) * 5,
        alpha: 0.08 + (i % 4) * 0.045,
      });
    }

    this.ripples = [];
    for (let i = 0; i < 24; i++) {
      this.ripples.push({
        x: spanLeft + 48 + ((i * 179) % Math.max(100, spanWidth - 96)),
        y: GROUND_Y - 16 + ((i * 23) % 52),
        radius: (i * 3) % 14,
        maxRadius: 11 + (i % 4) * 4,
        alpha: 0.25,
        splashTimer: i % 3 === 0 ? 4 : 0,
      });
    }

    const emberPalette = ['#ff4d3d', '#ff7b29', '#ffb830', '#ffe066'];
    this.embers = [];
    for (let i = 0; i < 50; i++) {
      this.embers.push({
        x: spanLeft + ((i * 131) % spanWidth),
        y: 36 + ((i * 73) % (GROUND_Y - 24)),
        vx: -0.35 - (i % 4) * 0.22,
        vy: -0.22 - (i % 3) * 0.16,
        size: i % 5 === 0 ? 4 : i % 2 === 0 ? 3 : 2,
        color: emberPalette[i % emberPalette.length],
        phase: i * 0.7,
      });
    }
  }

  private notifyAssetLoaded(): void {
    this.assetsLoaded = Math.min(this.assetsTotal, this.assetsLoaded + 1);
    for (const cb of this.progressListeners) {
      try {
        cb(this.assetsLoaded, this.assetsTotal);
      } catch {
        // Ignore callback exceptions so preloading always finishes cleanly
      }
    }
  }

  /**
   * Lazily loads a single stage backdrop image (deduplicated). Resolves to null on failure
   * so callers can continue using the procedural sky/cityscape fallback cleanly.
   */
  public preloadStage(stageId: StageId): Promise<HTMLImageElement | null> {
    const id = normalizeStageId(stageId);
    const existing = this.stageImages[id];
    if (existing) return Promise.resolve(existing);
    const inflight = this.stageImagePromises.get(id);
    if (inflight) return inflight;

    const url = `${import.meta.env.BASE_URL}${getStageDef(id).imageFile}?v=${SPRITE_ASSET_VERSION}`;
    const promise = loadImage(url)
      .then((img) => {
        this.stageImages[id] = img;
        return img;
      })
      .catch(() => {
        this.stageImagePromises.delete(id);
        return null;
      });
    this.stageImagePromises.set(id, promise);
    return promise;
  }

  private loadFighterSheet(
    fighterId: FighterId,
    key: SpriteSheetKey,
  ): Promise<SpriteImage | null> {
    const existing = this.sheets[fighterId][key];
    if (existing) return Promise.resolve(existing);
    const cacheKey = `${fighterId}:${key}`;
    const inflight = this.sheetPromises.get(cacheKey);
    if (inflight) return inflight;

    const url = `${import.meta.env.BASE_URL}sprites/${fighterId}/${key}.png?v=${SPRITE_ASSET_VERSION}`;
    const promise = loadImage(url)
      .then((img) => {
        this.sheets[fighterId][key] = img;
        return img;
      })
      .catch(() => {
        this.sheetPromises.delete(cacheKey);
        return null;
      });
    this.sheetPromises.set(cacheKey, promise);
    return promise;
  }

  /** Lazily loads the requested sprite sheets for a fighter (defaults to all combat sheets). */
  public preloadFighter(
    fighterId: FighterId,
    keys: readonly SpriteSheetKey[] = SHEET_KEYS,
  ): Promise<void> {
    return Promise.all(keys.map((key) => this.loadFighterSheet(fighterId, key))).then(() => undefined);
  }

  /** Preloads the stage backdrop and full fighter sprite sheets for an upcoming match. */
  public preloadMatchAssets(stageId: StageId, fighterIds: readonly FighterId[]): Promise<void> {
    const tasks: Promise<unknown>[] = [this.preloadStage(stageId)];
    const seen = new Set<FighterId>();
    for (const id of fighterIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      tasks.push(this.preloadFighter(id, SHEET_KEYS));
    }
    return Promise.all(tasks).then(() => undefined);
  }

  /**
   * Preloads the opening title stage backdrop plus each fighter's idle and portrait sheets so the
   * title screen stays lightweight. Other stage backdrops and combat sheets load lazily on demand.
   * Safe to invoke multiple times; invokes onProgress as each asset settles and always resolves.
   */
  public preloadAll(
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<void> {
    if (onProgress) {
      try {
        onProgress(this.assetsLoaded, this.assetsTotal);
      } catch {
        // Ignore listener errors
      }
      if (this.assetsLoaded < this.assetsTotal) {
        this.progressListeners.add(onProgress);
      }
    }

    if (!this.preloadPromise) {
      const tasks: Promise<void>[] = [
        this.preloadStage(DEFAULT_STAGE_ID).then(() => {
          this.notifyAssetLoaded();
        }),
      ];

      const fighterIds: readonly FighterId[] = ROSTER_ORDER;

      for (const id of fighterIds) {
        for (const key of TITLE_SHEET_KEYS) {
          tasks.push(
            this.loadFighterSheet(id, key).then(() => {
              this.notifyAssetLoaded();
            }),
          );
        }
      }

      this.preloadPromise = Promise.all(tasks).then(() => {
        this.progressListeners.clear();
      });
    }

    if (!onProgress) {
      return this.preloadPromise;
    }

    return this.preloadPromise.then(() => {
      this.progressListeners.delete(onProgress);
    });
  }

  public async loadAssets(): Promise<void> {
    return this.preloadAll();
  }

  public resetTransientVfx(): void {
    for (const entry of this.afterimageRing) {
      entry.active = false;
    }
    this.afterimageCursor = 0;
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      this.groundDecals[i].active = false;
    }
    this.groundDecalCursor = 0;
    for (let i = 0; i < MAX_SLIP_RINGS; i++) {
      this.slipRings[i].active = false;
    }
    this.slipRingCursor = 0;
    this.sparks.length = 0;
    this.auraSparks.length = 0;
    this.localDust.length = 0;
    this.chainArcs.length = 0;
    this.chainBursts.length = 0;
    this.chainBadges = [null, null];
    this.chainArcMove = [-1, -1];
    this.chainHitMove = [-1, -1];
    this.seenCalloutIds.clear();
    this.lightPool.reset();
    this.koBeatFrame = -1;
    this.koFlashAlpha = 0;
    // Combo punch, impact flash and heat tint must not leak from one match into the next
    this.comboPunchZoom = 0;
    this.comboImpactFlashTimer = 0;
    this.activeComboIntensity = getComboIntensity(0);
    this.superStartCombo = [0, 0];
    this.neonFlickerTimer = 0;
    this.lightningAlpha = 0;
    this.camZoom = CAMERA_MIN_ZOOM;
    this.camCenterX = STAGE_WIDTH / 2;
    this.camCenterY = STAGE_HEIGHT / 2;
    this.lastBannerKey = '';
    this.bannerAnimFrame = 0;
    this.lastComboCount = [0, 0];
    this.comboPopFrame = [0, 0];
    this.comboTierPulseFrame = [0, 0];
    this.lastComboTier = [0, 0];
    this.prevGrounded = [true, true];
    this.landingSquashFrames = [0, 0];
    this.takeoffStretchFrames = [0, 0];
    this.prevFlashTimer = [0, 0];
    this.hitFlashPeakFrames = [0, 0];
    this.prevFighterState = ['idle', 'idle'];
    this.prevFacing = [1, -1];
    this.turnaroundFrames = [0, 0];
    this.wakeupFrames = [0, 0];
    this.knockdownLandFrames = [0, 0];
    this.crouchExitFrames = [0, 0];
    this.prevWalkStepBucket = [-1, -1];
    this.lastHitStrength = 'heavy';
    this.hitstopPeakFrames = 0;
    this.lastImpactX = STAGE_WIDTH / 2;
    this.lastImpactY = GROUND_Y - 108;
    this.lastImpactColor = '#ffd447';
    this.lastImpactStrength = 'heavy';
    this.lastImpactIsCounter = false;
    this.lastImpactIsParry = false;
    this.chromaticAccentFrames = 0;
    this.superFlashRemaining = [0, 0];
    this.superImpactKey = [-1, -1];
    this.superImpactTimer = [0, 0];
    this.superImpactStrength = [0, 0];
    this.activeThrowAttackerIdx = -1;
    this.activeThrowVictimIdx = -1;
    this.activeHitstopFrames = 0;
    this.throwSample.active = false;
    this.throwSlamResidual.active = false;
    this.throwSlamResidual.age = 0;
    this.contourCache.clear();
    this.rimCache.clear();
    this.bounceCache.clear();
  }

  /** Sets the looks worn by [P1, P2] and bakes their palette sheets in the background. */
  public setPalettes(palettes: readonly [PaletteId, PaletteId], ids: readonly [FighterId, FighterId]): void {
    if (this.palettes[0] !== palettes[0] || this.palettes[1] !== palettes[1]) {
      this.contourCache.clear();
      this.rimCache.clear();
      this.bounceCache.clear();
    }
    this.palettes = [palettes[0], palettes[1]];
    const pending: Array<() => void> = [];
    ids.forEach((id, i) => {
      const palette = palettes[i];
      if (palette === 'default') return;
      for (const key of SHEET_KEYS) {
        pending.push(() => this.getSheetFor(id, key, palette));
      }
    });
    // One sheet per task, so the recolor never blocks a frame for long
    const bakeNext = (): void => {
      pending.shift()?.();
      if (pending.length > 0) setTimeout(bakeNext, 0);
    };
    if (pending.length > 0) setTimeout(bakeNext, 0);
  }

  /** Portrait data URL in any mastery palette tier, or null while the art is still loading. */
  public getPortraitDataUrl(fighterId: FighterId, palette: PaletteId = 'default'): string | null {
    const cacheKey = `${fighterId}:${palette}`;
    const cached = this.portraitUrls.get(cacheKey);
    if (cached) return cached;
    const base = this.sheets[fighterId].portrait;
    if (!base) return null;
    const isCanvasLike = (img: SpriteImage | null): img is HTMLCanvasElement =>
      Boolean(img && typeof (img as HTMLCanvasElement).toDataURL === 'function');
    const portrait =
      palette === 'default'
        ? isCanvasLike(base)
          ? base
          : applyPalette(fighterId, 'default', base)
        : this.getSheetFor(fighterId, 'portrait', palette);
    if (!isCanvasLike(portrait) || portrait.width <= 0 || portrait.height <= 0) {
      return null;
    }
    try {
      const url = portrait.toDataURL('image/png');
      this.portraitUrls.set(cacheKey, url);
      return url;
    } catch {
      return null;
    }
  }

  /** Portrait image URL in the EX look, or null while the art is still loading. */
  public getExPortraitUrl(fighterId: FighterId): string | null {
    return this.getPortraitDataUrl(fighterId, 'ex');
  }

  /** Loaded fighter art in the given palette, or null while it is still loading. */
  public getFighterSheet(
    fighterId: FighterId,
    key: SpriteSheetKey,
    palette: PaletteId = 'default',
  ): SpriteImage | null {
    return this.getSheetFor(fighterId, key, palette);
  }

  /** Loaded stage art, or null while it is still loading (triggers lazy load if absent). */
  public getStageImage(stageId: StageId): HTMLImageElement | null {
    const id = normalizeStageId(stageId);
    const img = this.stageImages[id];
    if (!img) {
      void this.preloadStage(id);
    }
    return img;
  }

  private getSheet(fighter: FighterState, key: SpriteSheetKey): SpriteImage | null {
    return this.getSheetFor(fighter.fighterId, key, this.palettes[fighter.playerIndex]);
  }

  /** Sheet in the requested mastery tier. Falls back to the default art if it cannot be recolored. */
  private getSheetFor(
    fighterId: FighterId,
    key: SpriteSheetKey,
    palette: PaletteId,
  ): SpriteImage | null {
    const base = this.sheets[fighterId][key];
    if (!base) {
      void this.loadFighterSheet(fighterId, key);
      return null;
    }
    if (palette === 'default') return base;
    const cacheKey = `${fighterId}:${palette}`;
    let baked = this.paletteSheets.get(cacheKey);
    if (!baked) {
      baked = { idle: null, walk: null, attacks: null, specials: null, reactions: null, portrait: null };
      this.paletteSheets.set(cacheKey, baked);
    }
    return (baked[key] ??= this.bakePaletteSheet(fighterId, palette, base));
  }

  private bakePaletteSheet(
    fighterId: FighterId,
    palette: PaletteId,
    base: SpriteImage,
  ): SpriteImage {
    const canvas = applyPalette(fighterId, palette, base);
    if (canvas.width <= 0 || canvas.height <= 0) return base;
    return canvas;
  }

  /** Fighter definition with the accents of the look this side is wearing. */
  private getLook(fighter: FighterState): FighterDefinition {
    return this.getLookFor(fighter.fighterId, this.palettes[fighter.playerIndex]);
  }

  private getLookFor(fighterId: FighterId, palette: PaletteId): FighterDefinition {
    const def = getFighterDef(fighterId);
    if (palette === 'default') return def;
    const cacheKey = `${fighterId}:${palette}`;
    let look = this.paletteLooks.get(cacheKey);
    if (!look) {
      const { accentColor, secondaryColor } = getFighterPalette(fighterId, palette);
      look = { ...def, accentColor, secondaryColor };
      this.paletteLooks.set(cacheKey, look);
    }
    return look;
  }

  /** The simulation colors effects with default accents; swaps them for the look being worn. */
  private wornColor(color: string, fighter: FighterState): string {
    if (this.palettes[fighter.playerIndex] === 'default') return color;
    const def = getFighterDef(fighter.fighterId);
    const look = this.getLook(fighter);
    if (color === def.accentColor) return look.accentColor;
    return color === def.secondaryColor ? look.secondaryColor : color;
  }

  private withWornColor(ev: SparkEvent, state: GameState): SparkEvent {
    if (ev.owner === undefined) return ev;
    const fighter = state.fighters[ev.owner];
    const palette = this.palettes[fighter.playerIndex];
    if (palette === 'default') return ev;
    if (!ev.color) {
      return ev.type === 'hitSpark'
        ? { ...ev, color: this.getLook(fighter).accentColor }
        : ev;
    }
    const color = this.wornColor(ev.color, fighter);
    return color === ev.color ? ev : { ...ev, color };
  }

  /** During a KO, places both fighters between the last two simulation steps. */
  private smoothKoState(state: GameState): GameState {
    if (state.phase !== 'koSlowMo') return state;
    const t = koStepProgress(state.koSlowMoAccumulator, KO_SLOWMO_RATE);
    const place = (f: FighterState): FighterState => {
      const s = this.koSteps[f.playerIndex];
      return { ...f, x: s.fromX + (s.x - s.fromX) * t, y: s.fromY + (s.y - s.fromY) * t };
    };
    return { ...state, fighters: [place(state.fighters[0]), place(state.fighters[1])] };
  }

  private trackKo(state: GameState): void {
    const starting = this.prevPhase !== 'koSlowMo';
    for (const f of state.fighters) {
      const s = this.koSteps[f.playerIndex];
      if (starting || state.koSlowMoAccumulator % KO_SLOWMO_RATE === 0) {
        s.fromX = starting ? f.x : s.x;
        s.fromY = starting ? f.y : s.y;
        s.x = f.x;
        s.y = f.y;
      }
    }
    if (!starting) return;
    this.koStartZoom = this.camZoom;
    const [f0, f1] = state.fighters;
    const hit = state.sparkEvents.find((ev) => ev.type === 'hitSpark');
    if (hit) {
      this.koImpact = { x: hit.x, y: hit.y };
    } else if (f0.health <= 0 && f1.health <= 0) {
      this.koImpact = { x: (f0.x + f1.x) / 2, y: Math.min(f0.y, f1.y) - 88 };
    } else {
      const defeated = this.getDefeatedFighter(state);
      this.koImpact = { x: defeated.x, y: defeated.y - 88 };
    }
  }

  /** Mirrors the global super-flash freeze counter onto its owner for super sampling. */
  private syncSuperFlash(state: GameState): void {
    const owner = state.superFlashFrames > 0 ? state.superFlashOwner : null;
    this.superFlashRemaining[0] = owner === 0 ? state.superFlashFrames : 0;
    this.superFlashRemaining[1] = owner === 1 ? state.superFlashFrames : 0;
  }

  /**
   * Samples the fighter's super choreography into its reusable buffer, or returns null when
   * the fighter is not performing a super (or the timeline is outside it).
   */
  private getSuperFrame(fighter: FighterState): SuperAnimFrame | null {
    if (fighter.state !== 'attack' || this.getRawMoveId(fighter) !== 'super') return null;
    const idx = fighter.playerIndex;
    const sf = sampleSuperAnim(
      fighter.fighterId,
      fighter.moveFrame,
      this.superFlashRemaining[idx],
      fighter.facing,
      this.superFrames[idx],
    );
    return sf.active ? sf : null;
  }

  /**
   * Detects an active connected throw (`attacker.state === 'throwAttempt' && throwGrabConnected`
   * paired with `defender.state === 'thrown'`), samples `throwAnim.ts` into the reusable buffer,
   * and updates world-space victim coordinates for VFX, shadows, lighting, and camera focus.
   */
  private syncActiveThrow(state: GameState): ThrowAnimSample | null {
    this.activeHitstopFrames = state.hitstopFrames;
    for (let i = 0; i < 2; i++) {
      const attacker = state.fighters[i];
      const defender = state.fighters[1 - i];
      if (
        attacker.state === 'throwAttempt' &&
        attacker.throwGrabConnected &&
        defender.state === 'thrown'
      ) {
        const choreo = getThrowChoreography(attacker.fighterId);
        const tl = clamp(defender.stateFrame, 0, Math.max(0, choreo.duration - 1));
        sampleThrowAnim(attacker.fighterId, defender.fighterId, tl, this.animTick, this.throwSample);
        if (this.throwSample.active) {
          this.activeThrowAttackerIdx = attacker.playerIndex;
          this.activeThrowVictimIdx = defender.playerIndex;
          this.activeThrowVictimWorldX = clamp(
            attacker.x + this.throwSample.victimRelX * attacker.facing,
            STAGE_LEFT_BOUND,
            STAGE_RIGHT_BOUND,
          );
          this.activeThrowVictimWorldY = attacker.y + this.throwSample.victimRelY;
          return this.throwSample;
        }
      }
    }
    this.activeThrowAttackerIdx = -1;
    this.activeThrowVictimIdx = -1;
    this.throwSample.active = false;
    return null;
  }

  private isThrowSlamPoseHeld(fighter: FighterState): boolean {
    return (
      this.throwSlamResidual.active &&
      this.activeHitstopFrames > 0 &&
      this.throwSlamResidual.attackerIdx === fighter.playerIndex &&
      fighter.state === 'idle'
    );
  }

  private resolveStageId(state: GameState): StageId {
    return normalizeStageId(state.stageId);
  }

  private clampCameraCenter(zoom: number, cx: number, cy: number): { x: number; y: number } {
    const halfW = STAGE_WIDTH / (2 * zoom);
    const halfH = STAGE_HEIGHT / (2 * zoom);
    return {
      x: clamp(cx, halfW, STAGE_WIDTH - halfW),
      y: clamp(cy, halfH, STAGE_HEIGHT - halfH),
    };
  }

  private worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const clamped = this.clampCameraCenter(this.camZoom, this.camCenterX, this.camCenterY);
    return {
      x: (wx - clamped.x) * this.camZoom + this.canvasWidth / 2,
      y: (wy - clamped.y) * this.camZoom + STAGE_HEIGHT / 2,
    };
  }

  private getDefeatedFighter(state: GameState): FighterState {
    const [f0, f1] = state.fighters;
    if (f0.health <= 0 && f1.health > 0) return f0;
    if (f1.health <= 0 && f0.health > 0) return f1;
    if (f0.state === 'ko' && f1.state !== 'ko') return f0;
    if (f1.state === 'ko' && f0.state !== 'ko') return f1;
    return f0.health <= f1.health ? f0 : f1;
  }

  private updateCamera(state: GameState): void {
    const [f0, f1] = state.fighters;
    let targetZoom = CAMERA_MIN_ZOOM;
    let targetX = (f0.x + f1.x) * 0.5;
    let targetY = STAGE_HEIGHT / 2;
    let lerp = 0.095;

    const mid = (f0.x + f1.x) * 0.5;
    const superCam =
      state.phase === 'fighting' || state.superFlashFrames > 0
        ? this.getSuperFrame(f0) ?? this.getSuperFrame(f1)
        : null;
    if (superCam) {
      // Choreographed super camera: dramatic flash push-in, then per-phase zoom & focus.
      const owner = state.fighters[superCam === this.superFrames[0] ? 0 : 1];
      const flashing = superCam.stage === 'flash';
      targetZoom = clamp(superCam.camZoom, CAMERA_MIN_ZOOM, CAMERA_SUPER_MAX_ZOOM);
      const focusX = owner.x + superCam.camFocusWorldX;
      targetX = flashing ? focusX * 0.78 + mid * 0.22 : focusX * 0.62 + mid * 0.38;
      targetY = Math.min(STAGE_HEIGHT / 2 + 30, owner.y + superCam.camFocusY);
      lerp = superCam.camLerp;
    } else if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      const owner = state.fighters[state.superFlashOwner];
      targetZoom = CAMERA_DRAMATIC_ZOOM;
      targetX = owner.x * 0.72 + mid * 0.28;
      targetY = Math.min(STAGE_HEIGHT / 2 + 24, owner.y - 102);
      lerp = 0.22;
    } else if (state.phase === 'koSlowMo') {
      // Zoom follows its own curve; the focus slides from the point of impact to the falling body.
      const frame = koFrame(state);
      const isDouble = f0.health <= 0 && f1.health <= 0;
      const defeated = this.getDefeatedFighter(state);
      const follow = clamp((frame - 6) / 24, 0, 1);
      const bodyX = isDouble ? mid : defeated.x * 0.75 + mid * 0.25;
      const bodyY = (isDouble ? Math.min(f0.y, f1.y) : defeated.y) - 96;
      targetX = this.koImpact.x + (bodyX - this.koImpact.x) * follow;
      targetY = this.koImpact.y + (bodyY - this.koImpact.y) * follow;
      lerp = this.atmosphereFrame.calm ? 0.12 : 0.3;
      targetZoom = clamp(
        koCameraZoom(frame, this.koStartZoom, this.atmosphereFrame.calm),
        CAMERA_MIN_ZOOM,
        Math.max(KO_PEAK_ZOOM, KO_CALM_ZOOM, this.koStartZoom),
      );
      this.camZoom = targetZoom;
    } else if (
      (state.phase === 'roundEnd' || state.phase === 'matchEnd') &&
      (state.roundWinner === 0 || state.roundWinner === 1)
    ) {
      const winner = state.fighters[state.roundWinner];
      targetZoom = 1.07;
      targetX = winner.x * 0.65 + mid * 0.35;
      targetY = STAGE_HEIGHT / 2 - 8;
      lerp = 0.08;
    } else if (
      state.phase === 'fighting' &&
      this.activeThrowAttackerIdx !== -1 &&
      this.throwSample.active
    ) {
      // Subtle choreographed throw camera zoom & mid-pair tracking (softened under reduced motion)
      const attacker = state.fighters[this.activeThrowAttackerIdx];
      const s = this.throwSample;
      const calm = this.atmosphereFrame.calm || prefersReducedMotion();
      const rawZoom = clamp(s.camZoom, CAMERA_MIN_ZOOM, 1.16);
      targetZoom = calm ? CAMERA_MIN_ZOOM + (rawZoom - CAMERA_MIN_ZOOM) * 0.45 : rawZoom;
      const focusWorldX = clamp(
        attacker.x + s.camFocusX * attacker.facing,
        STAGE_LEFT_BOUND,
        STAGE_RIGHT_BOUND,
      );
      const pairMidX = (attacker.x + this.activeThrowVictimWorldX) * 0.5;
      targetX = focusWorldX * 0.55 + pairMidX * 0.45;
      const focusWorldY = attacker.y + s.camFocusY;
      targetY = clamp(
        STAGE_HEIGHT / 2 + (focusWorldY - (GROUND_Y - 104)) * 0.55,
        STAGE_HEIGHT / 2 - 58,
        STAGE_HEIGHT / 2 + 18,
      );
      lerp = calm ? 0.1 : 0.16;
    } else {
      const distX = Math.abs(f0.x - f1.x);
      const closeFactor = clamp(
        (CAMERA_FAR_DIST - distX) / (CAMERA_FAR_DIST - CAMERA_CLOSE_DIST),
        0,
        1,
      );
      targetZoom = CAMERA_MIN_ZOOM + closeFactor * (CAMERA_CLOSE_ZOOM - CAMERA_MIN_ZOOM);
      const avgY = (f0.y + f1.y) * 0.5;
      const airOffset = clamp((avgY - GROUND_Y) * 0.42, -72, 12);
      targetY = STAGE_HEIGHT / 2 + airOffset;
    }

    const punchedTargetZoom =
      state.phase === 'koSlowMo'
        ? targetZoom
        : clamp(targetZoom + this.comboPunchZoom, CAMERA_MIN_ZOOM, CAMERA_SUPER_MAX_ZOOM);
    this.camZoom += (punchedTargetZoom - this.camZoom) * lerp;
    // Land exactly on the target instead of creeping toward it, which made pixels crawl at rest
    if (Math.abs(punchedTargetZoom - this.camZoom) < 0.0008) this.camZoom = punchedTargetZoom;
    const clampedTarget = this.clampCameraCenter(this.camZoom, targetX, targetY);
    this.camCenterX += (clampedTarget.x - this.camCenterX) * lerp;
    this.camCenterY += (clampedTarget.y - this.camCenterY) * lerp;

    const finalClamp = this.clampCameraCenter(this.camZoom, this.camCenterX, this.camCenterY);
    this.camCenterX = finalClamp.x;
    this.camCenterY = finalClamp.y;
  }

  private triggerNeonFlicker(color: string, duration = 20): void {
    this.neonFlickerTimer = Math.max(this.neonFlickerTimer, duration);
    this.neonFlickerColor = color;
  }

  private pushSparkEvent(source: SparkEvent, state: GameState, chainScale = 1): void {
    const ev = this.withWornColor(source, state);
    let maxAge = 16;
    if (ev.type === 'hitSpark') {
      maxAge = ev.strength === 'super' ? 22 : ev.strength === 'light' ? 12 : 16;
    } else if (ev.type === 'blockSpark') {
      maxAge = 14;
    } else if (ev.type === 'parrySpark') {
      maxAge = 22;
    } else if (ev.type === 'throwTech') {
      maxAge = 20;
    } else if (ev.type === 'wallBounce') {
      maxAge = 24;
    } else if (ev.type === 'exFlash') {
      maxAge = 18;
    } else if (ev.type === 'armorHit') {
      maxAge = 16;
    } else if (ev.type === 'dust') {
      maxAge = 16;
    } else if (ev.type === 'koBurst') {
      maxAge = 36;
    } else if (ev.type === 'projectileClash') {
      maxAge = 18;
    } else if (ev.type === 'mineDetonate') {
      maxAge = 24;
    } else if (ev.type === 'shadowBlink') {
      maxAge = 18;
    } else if (ev.type === 'flameBurst') {
      maxAge = 22;
    } else if (ev.type === 'slashTrail') {
      maxAge = 20;
    } else if (ev.type === 'burstDash') {
      maxAge = 22;
    } else if (ev.type === 'jumpCancel') {
      maxAge = 18;
    } else if (ev.type === 'moveCallout') {
      maxAge = 38;
    }

    // Trigger reactive stage neon flicker on heavy/EX/super impacts
    if (
      (ev.type === 'hitSpark' &&
        (ev.strength === 'heavy' || ev.strength === 'special' || ev.strength === 'super')) ||
      ev.type === 'exFlash' ||
      ev.type === 'superFlash' ||
      ev.type === 'wallBounce' ||
      ev.type === 'burstDash' ||
      ev.type === 'mineDetonate' ||
      ev.type === 'flameBurst' ||
      ev.type === 'slashTrail' ||
      ev.type === 'koBurst'
    ) {
      this.triggerNeonFlicker(
        ev.color ?? (ev.type === 'exFlash' ? '#ffd700' : ev.type === 'burstDash' ? '#00f5ff' : '#ff3b6b'),
        ev.strength === 'super' || ev.type === 'superFlash' || ev.type === 'koBurst' ? 28 : 18,
      );
    }

    const light = getEventLightSpec(ev.type, ev.strength ?? 'heavy');
    if (light) this.lightPool.spawn(light, ev.x, ev.y, ev.color ?? '#ffd447');

    // Track focal point for localized hitstop focus lines (read-only visual cue)
    if (
      ev.type === 'hitSpark' ||
      ev.type === 'parrySpark' ||
      ev.type === 'blockSpark' ||
      ev.type === 'wallBounce' ||
      ev.type === 'koBurst'
    ) {
      this.lastImpactX = ev.x;
      this.lastImpactY = ev.y;
      this.lastImpactColor =
        ev.color ??
        (ev.type === 'parrySpark' || ev.type === 'blockSpark' ? '#52ebff' : '#ffd447');
      this.lastImpactStrength = ev.strength ?? 'heavy';
      this.lastImpactIsCounter = false;
      this.lastImpactIsParry = ev.type === 'parrySpark';
      if (
        ev.type === 'parrySpark' ||
        ev.type === 'koBurst' ||
        (ev.type === 'hitSpark' && ev.strength === 'super')
      ) {
        this.chromaticAccentFrames = 2;
      }
    }

    const ownerFighter = ev.owner !== undefined ? state.fighters[ev.owner] : null;
    const ownerPalette = ownerFighter ? this.palettes[ownerFighter.playerIndex] : 'default';
    const masteryTier = getPaletteVisualTier(ownerPalette);
    const secondaryColor = ownerFighter ? this.getLook(ownerFighter).secondaryColor : undefined;
    const stageId = this.resolveStageId(state);
    const stageAtmo = getStageAtmosphereProfile(stageId);

    // Spawn transient ground impact decals under fighters on wall bounces, sweeps, heavy slams, and supers
    if (ev.type === 'wallBounce') {
      const kind = this.resolveGroundDecalKind(stageId, ownerFighter?.fighterId, false);
      this.spawnGroundDecal(ev.x, kind, ev.color ?? stageAtmo.dustBaseColor, stageAtmo.dustAccentColor, 60, 55);
    } else if (ev.type === 'superFlash' || ev.type === 'koBurst') {
      const kind = this.resolveGroundDecalKind(stageId, ownerFighter?.fighterId, true);
      this.spawnGroundDecal(
        ev.x,
        kind,
        ev.color ?? stageAtmo.rimColor,
        secondaryColor ?? stageAtmo.dustAccentColor,
        74,
        55,
      );
    } else if (ev.type === 'hitSpark') {
      const activeMove = ownerFighter ? this.getActiveMoveDef(ownerFighter) : null;
      const rawMoveId = ownerFighter ? this.getRawMoveId(ownerFighter) : null;
      const isSweepOrSlam =
        rawMoveId === 'crouchHeavy' ||
        Boolean(activeMove?.knockdown) ||
        ev.strength === 'super';
      if (isSweepOrSlam && (ev.strength === 'super' || ev.y >= GROUND_Y - 165)) {
        const kind = this.resolveGroundDecalKind(
          stageId,
          ownerFighter?.fighterId,
          ev.strength === 'super',
        );
        this.spawnGroundDecal(
          ev.x,
          kind,
          ev.color ?? stageAtmo.dustBaseColor,
          secondaryColor ?? stageAtmo.dustAccentColor,
          ev.strength === 'super' ? 74 : 56,
          55,
        );
      }
    } else if (ev.type === 'burstDash') {
      this.spawnSlipRing(ev.x, ev.facing ?? 1, '#00f5ff', '#ffd700', 64, 15, true);
    }

    this.pushSpark({
      type: ev.type,
      x: ev.x,
      y: ev.y,
      facing: ev.facing ?? 1,
      strength: ev.strength ?? 'heavy',
      color: ev.color ?? '#ffd447',
      label: ev.label ?? '',
      age: 0,
      maxAge,
      seed: (ev.id * 2654435761) >>> 0,
      chainScale,
      masteryTier,
      secondaryColor,
      fighterId: ownerFighter?.fighterId,
    });
  }

  /**
   * Advances chain effects one tick and starts the motion arc of every chained normal as its
   * active frames begin. Arcs age on render ticks, so they keep sweeping while hitstop holds the
   * strike pose, and they outlive the move when the player cancels straight into the next link.
   */
  private updateChainFx(state: GameState): void {
    for (const a of this.chainArcs) {
      a.age += 1;
      const f = state.fighters[a.owner];
      if (f.state === 'attack' && f.moveStartFrame === a.moveStartFrame) {
        a.x = f.x;
        a.y = f.y;
      }
    }
    compactInPlace(this.chainArcs, (a) => a.age < a.maxAge);
    for (const b of this.chainBursts) b.age += 1;
    compactInPlace(this.chainBursts, (b) => b.age < b.maxAge);

    for (const f of state.fighters) {
      const i = f.playerIndex;
      const badge = this.chainBadges[i];
      if (badge && ++badge.age >= CHAIN_BADGE_LIFE) this.chainBadges[i] = null;

      const move = this.getActiveMoveDef(f);
      if (!move || this.chainArcMove[i] === f.moveStartFrame) continue;
      const link = readChainLink(f);
      // An opener only earns its accent by connecting; a lone whiffed jab stays plain
      const ready = link.isChained
        ? f.moveFrame >= move.startup
        : f.moveHitLanded && isChainOpener(move.id, link.tier);
      if (!ready) continue;

      this.chainArcMove[i] = f.moveStartFrame;
      const def = this.getLook(f);
      pushBounded(
        this.chainArcs,
        createChainArc(f, move.id, link.step, link.tier, def.accentColor, def.secondaryColor),
        MAX_CHAIN_ARCS,
      );
      if (link.isChained && f.grounded) {
        // Lunge kickback at the feet
        const puffs = link.isFinisher ? 3 : 1;
        for (let k = 0; k < puffs; k++) {
          this.spawnLocalDust(
            f.x - f.facing * (12 + k * 12),
            GROUND_Y - 3,
            -f.facing * (2 + k * 1.1),
            -0.8,
            5 + k,
            12,
            def.accentColor,
          );
        }
      }
    }
  }

  /** Confirms a melee hit that belongs to a chain. Returns the size multiplier for its spark. */
  private confirmChainHit(state: GameState, ev: SparkEvent): number {
    if (ev.type !== 'hitSpark' || ev.owner === undefined) return 1;
    const f = state.fighters[ev.owner];
    const i = f.playerIndex;
    if (!f.moveHitLanded || this.chainHitMove[i] === f.moveStartFrame) return 1;
    const link = readChainLink(f);
    if (!link.isChained) return 1;
    this.chainHitMove[i] = f.moveStartFrame;

    const def = this.getLook(f);
    const level = getChainIntensity(link.step, link.tier);
    pushBounded(
      this.chainBursts,
      createChainBurst(ev.x, ev.y, f.facing, link.step, link.tier, def.accentColor, def.secondaryColor),
      MAX_CHAIN_BURSTS,
    );
    const light = getChainLightSpec(link.tier);
    if (light) this.lightPool.spawn(light, ev.x, ev.y, def.accentColor);
    if (!prefersReducedMotion()) {
      this.comboPunchZoom = Math.min(0.08, this.comboPunchZoom + level.cameraPunch);
    }

    const move = this.getActiveMoveDef(f);
    const text = getChainCalloutText(f.currentMove, link.tier, move?.displayName ?? '');
    if (text) this.chainBadges[i] = { text, step: link.step, color: def.accentColor, age: 0 };
    return level.sparkScale;
  }

  private chainTiming(
    fighter: FighterState,
    move: MoveDefinition,
  ): { moveFrame: number; startup: number; active: number; totalFrames: number } {
    return {
      moveFrame: fighter.moveFrame,
      startup: move.startup,
      active: move.active,
      totalFrames: move.totalFrames,
    };
  }

  private pushSpark(spark: SparkInstance): void {
    if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
    this.sparks.push(spark);
  }

  private pushAuraSpark(spark: AuraSpark): void {
    if (this.auraSparks.length >= MAX_AURA_SPARKS) this.auraSparks.shift();
    this.auraSparks.push(spark);
  }

  private pushRingAfterimage(
    fighter: FighterState,
    sheet: SpriteSheetKey,
    frameIndex: number,
    color: string,
    alpha: number,
    maxAge: number,
    poseTransform: ProceduralPoseTransform,
    poseOffsetY: number,
    trailColor?: string,
    isLuminous = false,
    speedStretch = 1.04,
  ): void {
    const slot = this.afterimageRing[this.afterimageCursor];
    this.afterimageCursor = (this.afterimageCursor + 1) % AFTERIMAGE_RING_CAPACITY;
    slot.active = true;
    slot.owner = fighter.playerIndex;
    slot.fighterId = fighter.fighterId;
    slot.sheet = sheet;
    slot.frameIndex = frameIndex;
    slot.x = fighter.x + poseTransform.offsetX * fighter.facing;
    slot.y = fighter.y;
    slot.facing = fighter.facing;
    slot.color = color;
    slot.trailColor = trailColor ?? color;
    slot.isLuminous = isLuminous;
    slot.speedStretch = clamp(speedStretch, 1.0, 1.08);
    slot.alpha = alpha;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.skewX = poseTransform.skewX;
    slot.scaleX = poseTransform.scaleX;
    slot.scaleY = poseTransform.scaleY;
    slot.offsetY = poseOffsetY + poseTransform.offsetY;
    slot.rotate = poseTransform.rotate;
  }

  private resolveGroundDecalKind(
    stageId: StageId,
    fighterId?: FighterId,
    preferElemental = false,
  ): GroundDecalKind {
    if (preferElemental && fighterId) {
      const elem = FIGHTER_SPARK_ELEMENT[fighterId];
      if (elem === 'astral') return 'frost';
      if (elem === 'flame') return 'scorch';
    }
    const dustStyle = getStageAtmosphereProfile(stageId).dustStyle;
    if (dustStyle === 'wet') return preferElemental ? 'scorch' : 'ripple';
    if (dustStyle === 'ice') return 'frost';
    if (dustStyle === 'ember') return 'scorch';
    return preferElemental ? 'scorch' : 'crack';
  }

  /**
   * Pre-allocated fixed-capacity ground impact decal spawner (MAX_GROUND_DECALS = 4, zero GC).
   * Reuses an inactive slot first, otherwise evicts the oldest active slot in-place.
   */
  private spawnGroundDecal(
    x: number,
    kind: GroundDecalKind,
    color: string,
    accentColor: string,
    radiusX = 56,
    maxAge = 55,
  ): void {
    let slotIdx = -1;
    let oldestAge = -1;
    let oldestIdx = this.groundDecalCursor;
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const d = this.groundDecals[i];
      if (!d.active) {
        slotIdx = i;
        break;
      }
      if (d.age > oldestAge) {
        oldestAge = d.age;
        oldestIdx = i;
      }
    }
    if (slotIdx < 0) {
      slotIdx = oldestIdx;
    }
    this.groundDecalCursor = (slotIdx + 1) % MAX_GROUND_DECALS;
    const slot = this.groundDecals[slotIdx];
    slot.active = true;
    slot.x = clamp(Math.round(x), 64, STAGE_WIDTH - 64);
    slot.y = GROUND_Y + 2;
    slot.radiusX = radiusX;
    slot.radiusY = Math.max(8, Math.round(radiusX * 0.24));
    slot.kind = kind;
    slot.color = color;
    slot.accentColor = accentColor;
    slot.age = 0;
    slot.maxAge = Math.max(12, maxAge);
    slot.seed = ((this.animTick + slotIdx * 37) * 2654435761) >>> 0;
  }

  /** Pre-allocated fixed-capacity ground landing/dash slip ring spawner (zero GC). */
  private spawnSlipRing(
    x: number,
    facing: Facing,
    color: string,
    accentColor: string,
    maxRadiusX = 48,
    maxAge = 14,
    isDirectional = false,
  ): void {
    const slot = this.slipRings[this.slipRingCursor];
    this.slipRingCursor = (this.slipRingCursor + 1) % MAX_SLIP_RINGS;
    slot.active = true;
    slot.x = clamp(Math.round(x), 48, STAGE_WIDTH - 48);
    slot.y = GROUND_Y + 2;
    slot.facing = facing;
    slot.color = color;
    slot.accentColor = accentColor;
    slot.maxRadiusX = maxRadiusX;
    slot.age = 0;
    slot.maxAge = Math.max(6, maxAge);
    slot.isDirectional = isDirectional;
  }

  private spawnLocalDust(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    maxLife: number,
    color?: string,
  ): void {
    if (this.localDust.length >= 48) {
      this.localDust.shift();
    }
    this.localDust.push({
      id: this.nextLocalDustId++,
      x,
      y,
      vx,
      vy,
      radius,
      alpha: 0.78,
      life: maxLife,
      maxLife,
      color,
    });
  }

  private getRawMoveId(fighter: FighterState): string | null {
    return (
      (fighter.currentMove as string | null) ??
      ((fighter as unknown as { moveId?: string | null }).moveId ?? null)
    );
  }

  private getActiveMoveDef(fighter: FighterState): MoveDefinition | null {
    if (fighter.state !== 'attack') return null;
    const rawId = this.getRawMoveId(fighter);
    if (!rawId) return null;
    const def = this.getLook(fighter);
    return def.moves[rawId as MoveId] ?? null;
  }

  private computeProceduralPoseTransform(
    fighter: FighterState,
    activeMove: MoveDefinition | null,
    rawMoveId: string | null,
  ): ProceduralPoseTransform {
    const idx = fighter.playerIndex;
    let offsetX = 0;
    let offsetY = 0;
    let scaleX = 1;
    let scaleY = 1;
    let skewX = 0;
    let rotate = 0;

    // 1. Directional knockback recoil tilt on hitstun / wallBounce / knockdown launch
    const isHitState =
      fighter.state === 'hitstun' ||
      fighter.state === 'wallBounce' ||
      (fighter.state === 'knockdown' && !fighter.grounded);
    if (isHitState) {
      const hitDir =
        (fighter as FighterState & { lastHitDir?: number }).lastHitDir ?? -fighter.facing;
      const localKnockDir = hitDir * fighter.facing; // -1 when hit from front, +1 from behind
      const impactBoost = fighter.flashTimer > 0 ? 1.18 : 1.0;
      const intensity = clamp(
        (fighter.hitstunFrames > 0 ? fighter.hitstunFrames / 16 : 0.75) * impactBoost,
        0.35,
        1.15,
      );
      rotate = localKnockDir * 0.14 * intensity;
      skewX = -localKnockDir * 0.11 * intensity;
      offsetX = localKnockDir * 9 * intensity;
      if (fighter.flashTimer > 3) {
        scaleX = 0.975;
        scaleY = 1.025;
      }
      return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
    }

    // 2. Guard brace recoil on block (minimal volume-preserving squash so body scale stays consistent)
    if (fighter.state === 'blockStand' || fighter.state === 'blockCrouch') {
      const brace = fighter.blockstunFrames > 0 ? clamp(fighter.blockstunFrames / 12, 0.25, 1) : 0;
      const hitDir =
        (fighter as FighterState & { lastHitDir?: number }).lastHitDir ?? -fighter.facing;
      const localKnockDir = hitDir * fighter.facing;
      skewX = -localKnockDir * 0.065 * brace;
      offsetX = localKnockDir * 4.5 * brace;
      scaleX = 1 + 0.02 * brace;
      scaleY = 1 - 0.02 * brace;
      if (fighter.state === 'blockCrouch') {
        skewX -= 0.05;
        scaleX *= 1.015;
        scaleY *= 0.985;
      }
      return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
    }

    // 3. Dynamic multi-phase dash forward / backward lean & hop arc
    if (fighter.state === 'dashForward') {
      return computeDashTransform(
        'forward',
        fighter.stateFrame,
        fighter.dashFrames,
        Boolean(fighter.isBurstDash),
      );
    }
    if (fighter.state === 'dashBackward') {
      return computeDashTransform('backward', fighter.stateFrame, fighter.dashFrames, false);
    }

    // 3b. Tactical states: connected throw choreography, parry brace, unconnected throw reach, throw-tech
    if (this.isThrowSlamPoseHeld(fighter)) {
      return this.throwSlamResidual.holdProc;
    }
    if (
      fighter.state === 'throwAttempt' &&
      fighter.throwGrabConnected &&
      this.activeThrowAttackerIdx === idx &&
      this.throwSample.active
    ) {
      const s = this.throwSample;
      const out = this.throwProc[idx];
      out.offsetX = s.attackerOffsetX;
      out.offsetY = s.attackerOffsetY;
      out.scaleX = s.attackerScaleX;
      out.scaleY = s.attackerScaleY;
      out.skewX = s.attackerSkewX;
      out.rotate = s.attackerRotate;
      out.pivotY = Math.abs(s.attackerRotate) > 0.6 ? THROW_TORSO_PIVOT_Y : 0;
      return out;
    }
    if (
      fighter.state === 'thrown' &&
      this.activeThrowVictimIdx === idx &&
      this.throwSample.active
    ) {
      const s = this.throwSample;
      const out = this.throwProc[idx];
      // Exact world-to-local coordinates placing victim at (activeThrowVictimWorldX, activeThrowVictimWorldY)
      out.offsetX = (this.activeThrowVictimWorldX - fighter.x) * fighter.facing;
      out.offsetY = this.activeThrowVictimWorldY - fighter.y;
      out.scaleX = s.flipVictim ? -s.victimScaleX : s.victimScaleX;
      out.scaleY = s.victimScaleY;
      out.skewX = s.victimSkewX;
      out.rotate = s.victimRotate;
      out.pivotY = s.victimPivotY || THROW_TORSO_PIVOT_Y;
      return out;
    }
    if (
      fighter.state === 'parry' ||
      fighter.state === 'throwAttempt' ||
      fighter.state === 'thrown' ||
      fighter.state === 'throwTech'
    ) {
      return computeSpecialStatePose(fighter.state, fighter.stateFrame, this.animTick);
    }

    // 4a. Choreographed multi-phase super body animation (superAnim.ts)
    const superFrame = this.getSuperFrame(fighter);
    if (superFrame) {
      const out = this.superProc[idx];
      out.offsetX = superFrame.offsetX;
      out.offsetY = superFrame.offsetY;
      out.scaleX = superFrame.scaleX;
      out.scaleY = superFrame.scaleY;
      out.skewX = superFrame.skewX;
      out.rotate = superFrame.rotate;
      return out;
    }

    // 4b. Unique animated victory celebration pose per fighter (victoryEmote.ts)
    if (fighter.state === 'victory') {
      const emote = sampleVictoryEmote(fighter.fighterId, fighter.stateFrame);
      return {
        offsetX: emote.offsetX,
        offsetY: emote.offsetY,
        scaleX: emote.scaleX,
        scaleY: emote.scaleY,
        skewX: emote.skewX,
        rotate: emote.rotate,
      };
    }

    // 4. Attack procedural timing: anticipation pullback -> explosive active lunge -> smooth recovery settle
    if (fighter.state === 'attack') {
      // 4c. Chained normals trade the standard lunge for their link / finisher choreography
      const link = readChainLink(fighter);
      if (link.isChained && activeMove) {
        return sampleChainPose(
          getChainStyle(fighter.fighterId, activeMove.id, link.tier),
          this.chainTiming(fighter, activeMove),
        );
      }
      const openerHit =
        fighter.moveHitLanded && isChainOpener(fighter.currentMove, link.tier);
      const startup = Math.max(1, activeMove?.startup ?? 6);
      const active = Math.max(1, activeMove?.active ?? 5);
      const total = Math.max(startup + active + 1, activeMove?.totalFrames ?? 22);
      const mf = fighter.moveFrame;
      const isLauncher =
        rawMoveId === 'crouchHeavy' ||
        rawMoveId === 'special2' ||
        rawMoveId === 'exSpecial2' ||
        Boolean(activeMove?.launcher);
      const isSweep = rawMoveId === 'sweep' || rawMoveId === 'crouchLight';
      const isOverhead = rawMoveId === 'forwardLight';
      const isSmash =
        rawMoveId === 'forwardHeavy' ||
        rawMoveId === 'kickFinisher' ||
        rawMoveId === 'specialFwd' ||
        rawMoveId === 'exFollowup';
      const strength = activeMove?.strength ?? (rawMoveId === 'crouchHeavy' ? 'heavy' : 'light');
      const mult =
        strength === 'super'
          ? 1.38
          : strength === 'special'
            ? 1.18
            : isSmash
              ? 1.12
              : strength === 'heavy'
                ? 1.0
                : 0.68;

      const scaleMult = Math.min(mult, 1.15);

      if (mf < startup) {
        // Peak windup/anticipation pullback (volume-preserving coil, never uniform shrink)
        const u = clamp(mf / startup, 0, 1);
        const pull = Math.sin(u * Math.PI * 0.85);
        offsetX = -(5 + 4 * mult) * pull;
        skewX = (0.06 + 0.04 * mult) * pull;
        scaleX = 1 + 0.02 * scaleMult * pull;
        scaleY = 1 - 0.02 * scaleMult * pull;
        if (isLauncher) {
          offsetY = 3 * pull;
          scaleY = 1 - 0.025 * pull;
          scaleX = 1 + 0.025 * pull;
        } else if (isOverhead) {
          offsetY = -6 * pull;
          scaleX = 1 - 0.02 * pull;
          scaleY = 1 + 0.025 * pull;
        }
      } else if (mf < startup + active) {
        // Explosive forward lunge snap on active frames (volume-preserving, +/-3% max)
        const actProg = clamp((mf - startup) / active, 0, 1);
        const snap = Math.pow(1 - actProg, 0.52);
        if (isLauncher) {
          offsetX = (6 + 5 * mult) * snap;
          offsetY = -8 * snap;
          skewX = -(0.08 + 0.04 * mult) * snap;
          scaleX = 1 - 0.025 * snap;
          scaleY = 1 + 0.03 * snap;
        } else if (isOverhead) {
          offsetX = 11 * snap;
          offsetY = 2 * snap;
          skewX = -0.15 * snap;
          scaleX = 1 + 0.025 * snap;
          scaleY = 1 - 0.025 * snap;
        } else if (isSweep) {
          offsetX = 12 * snap;
          offsetY = 3 * snap;
          skewX = -0.14 * snap;
          scaleX = 1 + 0.025 * snap;
          scaleY = 1 - 0.02 * snap;
        } else {
          offsetX = (7 + 9 * mult) * snap;
          skewX = -(0.08 + 0.06 * mult) * snap;
          scaleX = 1 + 0.025 * scaleMult * snap;
          scaleY = 1 - 0.02 * scaleMult * snap;
        }
        if (openerHit) rotate = chainOpenerLean(fighter.currentMove) * snap;
      } else {
        // Smooth recovery settle carrying launcher/overhead/sweep offsets naturally back to neutral
        const recProg = clamp((mf - (startup + active)) / Math.max(1, total - (startup + active)), 0, 1);
        const kind = isLauncher
          ? 'launcher'
          : isOverhead
            ? 'overhead'
            : isSweep
              ? 'sweep'
              : 'standard';
        return computeAttackRecoveryPose(recProg, mult, kind);
      }
      return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
    }

    // 5. Airborne takeoff stretch / apex tuck / fast-fall stretch
    if (!fighter.grounded) {
      if (this.takeoffStretchFrames[idx] > 0) {
        const t = this.takeoffStretchFrames[idx] / 7;
        scaleY = 1 + 0.03 * t;
        scaleX = 1 - 0.025 * t;
      } else if (fighter.vy < -6) {
        scaleY = 1.025;
        scaleX = 0.975;
      } else if (Math.abs(fighter.vy) <= 3.5) {
        scaleY = 0.98;
        scaleX = 1.02;
      } else if (fighter.vy > 6) {
        scaleY = 1.025;
        scaleX = 0.975;
      }
      skewX = clamp(-fighter.vx * fighter.facing * 0.012, -0.1, 0.1);
      return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
    }

    // 6. Grounded knockdown / KO floor-slam bounce settle
    if (fighter.state === 'knockdown' || fighter.state === 'ko') {
      if (this.knockdownLandFrames[idx] > 0) {
        const kd = computeKnockdownSettleTransform(this.knockdownLandFrames[idx], 8);
        offsetY += kd.offsetY;
        scaleX *= kd.scaleX;
        scaleY *= kd.scaleY;
      }
      return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
    }

    // 7. Grounded neutral states: idle breathing, rhythmic walk stride bob, crouch settle
    if (fighter.state === 'idle') {
      const breath = Math.sin(this.animTick * 0.105 + idx * 1.7);
      scaleY = 1 + breath * 0.018;
      scaleX = 1 - breath * 0.014;
    } else if (fighter.state === 'walkForward' || fighter.state === 'walkBackward') {
      const def = this.getLook(fighter);
      const dir = fighter.state === 'walkForward' ? 'forward' : 'backward';
      const speed = dir === 'forward' ? def.walkForwardSpeed : def.walkBackwardSpeed;
      const phase = walkStepPhase(dir, fighter.stateFrame, speed);
      const bob = computeWalkBob(dir, phase);
      offsetY += bob.offsetY;
      skewX += bob.skewX;
      scaleY *= bob.scaleY;
    } else if (fighter.state === 'crouch' && fighter.stateFrame < 5) {
      const c = 1 - fighter.stateFrame / 5;
      scaleY = 1 - 0.025 * c;
      scaleX = 1 + 0.025 * c;
    }

    // 8. Grounded procedural transition overlays (landing squash, wakeup rise, crouch exit, turnaround snap)
    if (this.landingSquashFrames[idx] > 0) {
      const lt = this.landingSquashFrames[idx] / 8;
      scaleY *= 1 - 0.03 * lt;
      scaleX *= 1 + 0.03 * lt;
    }
    if (this.wakeupFrames[idx] > 0) {
      const wu = computeWakeupTransform(this.wakeupFrames[idx], 8);
      offsetY += wu.offsetY;
      scaleX *= wu.scaleX;
      scaleY *= wu.scaleY;
      skewX += wu.skewX;
    }
    if (this.crouchExitFrames[idx] > 0 && fighter.state !== 'crouch') {
      const ce = computeCrouchExitTransform(this.crouchExitFrames[idx], 4);
      scaleX *= ce.scaleX;
      scaleY *= ce.scaleY;
    }
    if (this.turnaroundFrames[idx] > 0) {
      const turn = computeTurnaroundTransform(this.turnaroundFrames[idx], 5);
      scaleX *= turn.scaleX;
      scaleY *= turn.scaleY;
      skewX += turn.skewX;
    }

    return { offsetX, offsetY, scaleX, scaleY, skewX, rotate };
  }

  /**
   * Called once per simulation tick (60Hz) right after stepGame so no VFX
   * events are ever dropped even if multiple sim steps run in one RAF frame.
   */
  public ingestSimulationTick(state: GameState): void {
    this.animTick += 1;

    if (state.phase === 'koSlowMo') this.trackKo(state);
    // Detect KO transition for dramatic white/crimson impact flash
    if (this.prevPhase !== 'koSlowMo' && state.phase === 'koSlowMo') {
      this.koFlashAlpha = 1.0;
      this.koBeatFrame = 0;
      this.chromaticAccentFrames = 2;
      this.triggerNeonFlicker('#ff2a4b', 34);
    } else if (this.koBeatFrame >= 0) {
      this.koBeatFrame =
        state.phase === 'koSlowMo' && this.koBeatFrame < KO_SLOWMO_FRAMES
          ? this.koBeatFrame + 1
          : -1;
    }
    this.prevPhase = state.phase;
    this.lightPool.advance();
    if (this.koFlashAlpha > 0) {
      this.koFlashAlpha = Math.max(0, this.koFlashAlpha - 0.04);
    }
    if (this.chromaticAccentFrames > 0) {
      this.chromaticAccentFrames -= 1;
    }

    if (this.neonFlickerTimer > 0) {
      this.neonFlickerTimer -= 1;
    }

    // Super choreography: sync flash ownership, then trigger brief impact frames on new impacts
    this.syncSuperFlash(state);

    // Track throw slam residual transition & decay (14f post-slam ground crater + hitstop pose hold)
    const prevThrowAttackerIdx = this.activeThrowAttackerIdx;
    const prevThrowVictimIdx = this.activeThrowVictimIdx;
    if (this.throwSlamResidual.active) {
      this.throwSlamResidual.age += 1;
      if (this.throwSlamResidual.age >= this.throwSlamResidual.maxAge) {
        this.throwSlamResidual.active = false;
      }
    }
    const liveThrow = this.syncActiveThrow(state);
    if (!liveThrow && prevThrowAttackerIdx !== -1 && prevThrowVictimIdx !== -1) {
      const prevAttacker = state.fighters[prevThrowAttackerIdx];
      const prevVictim = state.fighters[prevThrowVictimIdx];
      if (prevVictim.state === 'knockdown' || prevVictim.state === 'ko') {
        const choreo = getThrowChoreography(prevAttacker.fighterId);
        sampleThrowAnim(
          prevAttacker.fighterId,
          prevVictim.fighterId,
          Math.max(0, choreo.duration - 1),
          this.animTick,
          this.throwSample,
        );
        const res = this.throwSlamResidual;
        res.active = true;
        res.attackerIdx = prevThrowAttackerIdx;
        res.fighterId = prevAttacker.fighterId;
        res.attackerX = prevAttacker.x;
        res.attackerY = prevAttacker.y;
        res.slamX = clamp(
          prevAttacker.x + prevAttacker.facing * choreo.slamOffsetX,
          STAGE_LEFT_BOUND,
          STAGE_RIGHT_BOUND,
        );
        res.slamY = GROUND_Y;
        res.facing = prevAttacker.facing;
        res.age = 0;
        res.maxAge = 14;
        res.holdPoseSheet = this.throwSample.attackerSheet;
        res.holdPoseFrame = this.throwSample.attackerFrame;
        res.holdProc.offsetX = this.throwSample.attackerOffsetX;
        res.holdProc.offsetY = this.throwSample.attackerOffsetY;
        res.holdProc.scaleX = this.throwSample.attackerScaleX;
        res.holdProc.scaleY = this.throwSample.attackerScaleY;
        res.holdProc.skewX = this.throwSample.attackerSkewX;
        res.holdProc.rotate = this.throwSample.attackerRotate;
        res.holdProc.pivotY = 0;
        this.throwSample.active = false;
      }
    }
    for (const f of state.fighters) {
      const i = f.playerIndex;
      if (this.superImpactTimer[i] > 0) this.superImpactTimer[i] -= 1;
      const sf = this.getSuperFrame(f);
      if (!sf) {
        this.superImpactKey[i] = -1;
        continue;
      }
      if (sf.impactKey >= 0 && sf.impactKey !== this.superImpactKey[i]) {
        // Whiffed supers still flash, but softer than connected ones.
        const connected = f.moveConnected || f.moveHitLanded || f.projectileSpawned;
        this.superImpactTimer[i] = sf.impactDuration;
        this.superImpactDuration[i] = sf.impactDuration;
        this.superImpactStyle[i] = sf.impactStyle;
        this.superImpactStrength[i] = sf.impactStrength * (connected ? 1 : 0.6);
        this.triggerNeonFlicker(sf.choreo ? sf.choreo.palette.primary : '#ffffff', 16);
      }
      this.superImpactKey[i] = sf.impactKey >= 0 ? sf.impactKey : this.superImpactKey[i];
    }

    // Update dynamic fighting camera
    this.updateCamera(this.smoothKoState(state));

    // Track banner change for crisp pop-in animation
    const bannerKey = `${state.banner ?? ''}:${state.bannerText}:${state.bannerSubtext}`;
    if (bannerKey !== this.lastBannerKey) {
      this.lastBannerKey = bannerKey;
      this.bannerAnimFrame = 0;
    } else {
      this.bannerAnimFrame += 1;
    }

    // Track combo increment pop & escalating combo intensity (camera punch, impact flash, super scaling)
    for (let i = 0; i < 2; i++) {
      const c = state.fighters[i].comboCount;
      const ci = getComboIntensity(c);
      if (c > this.lastComboCount[i]) {
        this.comboPopFrame[i] = COMBO_PUNCH_FRAMES;
        if (ci.tier > this.lastComboTier[i]) {
          this.comboTierPulseFrame[i] = 14;
        }
        this.comboPunchZoom = Math.min(0.08, this.comboPunchZoom + ci.cameraPunchZoom);
        if (shouldComboImpactFlash(c)) {
          this.comboImpactFlashTimer = Math.max(this.comboImpactFlashTimer, ci.impactFlashDuration);
          this.comboImpactColor = ci.primaryColor;
        }
      } else if (this.comboPopFrame[i] > 0) {
        this.comboPopFrame[i] -= 1;
      }
      if (this.comboTierPulseFrame[i] > 0) {
        this.comboTierPulseFrame[i] -= 1;
      }
      this.lastComboTier[i] = c >= 2 ? ci.tier : 0;
      this.lastComboCount[i] = c;
    }
    this.comboPunchZoom *= 0.84;
    if (this.comboPunchZoom < 0.0005) this.comboPunchZoom = 0;
    if (this.comboImpactFlashTimer > 0) this.comboImpactFlashTimer -= 1;
    if (state.superFlashFrames === SUPER_FLASH_FRAMES && state.superFlashOwner !== null) {
      const o = state.superFlashOwner;
      this.superStartCombo[o] = state.fighters[o].comboCount;
    }
    const maxLiveCombo = Math.max(
      state.fighters[0].comboDisplayTimer > 0 ? state.fighters[0].comboCount : 0,
      state.fighters[1].comboDisplayTimer > 0 ? state.fighters[1].comboCount : 0,
    );
    this.activeComboIntensity = getComboIntensity(maxLiveCombo);

    // Track hitstop envelope peak for strength-scaled decaying recoil vibration
    if (state.hitstopFrames > this.hitstopPeakFrames) {
      this.hitstopPeakFrames = state.hitstopFrames;
    } else if (state.hitstopFrames === 0) {
      this.hitstopPeakFrames = 0;
    }

    this.updateChainFx(state);

    // Ingest sparkEvents (falling back to vfxEvents if sparkEvents is empty)
    const incomingEvents =
      state.sparkEvents.length > 0 ? state.sparkEvents : state.vfxEvents;
    for (const ev of incomingEvents) {
      if (
        (ev.type === 'hitSpark' || ev.type === 'blockSpark' || ev.type === 'parrySpark') &&
        ev.strength
      ) {
        this.lastHitStrength = ev.strength;
      }
      // The super cut-in banner already announces the super's name.
      if (
        ev.type === 'moveCallout' &&
        state.superFlashFrames > 0 &&
        ev.label === state.superFlashMoveName
      ) {
        continue;
      }
      this.pushSparkEvent(ev, state, this.confirmChainHit(state, ev));
    }

    // Detect fresh COUNTER! callouts to spawn crisp crimson/gold counter spark ring bursts
    for (const c of state.callouts) {
      if (!this.seenCalloutIds.has(c.id)) {
        this.seenCalloutIds.add(c.id);
        if (c.text === 'COUNTER!') {
          this.lightPool.spawn(COUNTER_LIGHT, c.x, c.y + 46);
          this.lastImpactX = c.x;
          this.lastImpactY = c.y + 46;
          this.lastImpactColor = '#ff2b45';
          this.lastImpactStrength = 'special';
          this.lastImpactIsCounter = true;
          this.lastImpactIsParry = false;
          this.chromaticAccentFrames = 2;
          this.pushSpark({
            type: 'counter',
            x: c.x,
            y: c.y + 46,
            facing: 1,
            strength: 'special',
            color: '#ff2b45',
            label: '',
            age: 0,
            maxAge: 22,
            seed: (c.id * 2654435761) >>> 0,
          });
          this.triggerNeonFlicker('#ff3b30', 22);
        }
      }
    }
    // Prune expired callout IDs
    for (const id of this.seenCalloutIds) {
      let live = false;
      for (const c of state.callouts) {
        if (c.id === id) {
          live = true;
          break;
        }
      }
      if (!live) this.seenCalloutIds.delete(id);
    }

    // Per-fighter procedural motion tracking, 2-frame impact white-flash, dust puffs & ring-buffered afterimages
    const activeStageId = this.resolveStageId(state);
    const activeStageAtmo = getStageAtmosphereProfile(activeStageId);
    for (const f of state.fighters) {
      const i = f.playerIndex;
      const def = this.getLook(f);
      const rawMoveId = this.getRawMoveId(f);
      const activeMove = this.getActiveMoveDef(f);
      const prevState = this.prevFighterState[i];

      // Decrement procedural transition timers
      if (this.landingSquashFrames[i] > 0) this.landingSquashFrames[i] -= 1;
      if (this.takeoffStretchFrames[i] > 0) this.takeoffStretchFrames[i] -= 1;
      if (this.turnaroundFrames[i] > 0) this.turnaroundFrames[i] -= 1;
      if (this.wakeupFrames[i] > 0) this.wakeupFrames[i] -= 1;
      if (this.knockdownLandFrames[i] > 0) this.knockdownLandFrames[i] -= 1;
      if (this.crouchExitFrames[i] > 0) this.crouchExitFrames[i] -= 1;

      // Turnaround facing flip detection
      if (this.prevFacing[i] !== f.facing && f.grounded) {
        this.turnaroundFrames[i] = 5;
      }
      this.prevFacing[i] = f.facing;

      // Wakeup rise detection (knockdown -> active standing/neutral)
      if (prevState === 'knockdown' && f.state !== 'knockdown' && f.state !== 'ko' && f.grounded) {
        this.wakeupFrames[i] = 8;
        this.spawnLocalDust(f.x - 14, GROUND_Y - 2, -2.0, -0.7, 5, 11);
        this.spawnLocalDust(f.x + 14, GROUND_Y - 2, 2.0, -0.7, 5, 11);
      }

      // Crouch -> Stand rise stretch detection
      if (
        (prevState === 'crouch' || prevState === 'blockCrouch') &&
        f.state !== 'crouch' &&
        f.state !== 'blockCrouch' &&
        f.grounded
      ) {
        this.crouchExitFrames[i] = 4;
      }

      // Detect jump takeoff & landing (distinguishing heavy knockdown slam vs crisp jump landing)
      const wasGrounded = this.prevGrounded[i];
      if (wasGrounded && !f.grounded && f.vy < -2) {
        this.takeoffStretchFrames[i] = 7;
        this.spawnLocalDust(f.x - 14, GROUND_Y - 2, -2.4, -0.9, 6, 12);
        this.spawnLocalDust(f.x + 14, GROUND_Y - 2, 2.4, -0.9, 6, 12);
      } else if (!wasGrounded && f.grounded) {
        if (f.state === 'knockdown' || f.state === 'ko') {
          // Heavy ground-slam impact burst & bounce settle
          this.knockdownLandFrames[i] = 8;
          this.spawnLocalDust(f.x - 28, GROUND_Y - 2, -4.4, -1.2, 8, 16);
          this.spawnLocalDust(f.x + 28, GROUND_Y - 2, 4.4, -1.2, 8, 16);
          this.spawnLocalDust(f.x - 10, GROUND_Y - 1, -2.2, -0.9, 6, 13);
          this.spawnLocalDust(f.x + 10, GROUND_Y - 1, 2.2, -0.9, 6, 13);
          this.spawnGroundDecal(
            f.x,
            this.resolveGroundDecalKind(activeStageId, f.fighterId, false),
            activeStageAtmo.dustBaseColor,
            activeStageAtmo.dustAccentColor,
            62,
            55,
          );
          this.spawnSlipRing(
            f.x,
            f.facing,
            activeStageAtmo.dustBaseColor,
            activeStageAtmo.dustAccentColor,
            66,
            16,
            false,
          );
          this.pushSpark({
            type: 'dust',
            x: f.x,
            y: GROUND_Y,
            facing: f.facing,
            strength: 'heavy',
            color: activeStageAtmo.dustBaseColor,
            label: '',
            age: 0,
            maxAge: 16,
            seed: (this.animTick * 2654435761) >>> 0,
          });
        } else {
          this.landingSquashFrames[i] = 8;
          this.spawnLocalDust(f.x - 18, GROUND_Y - 2, -3.2, -0.7, 7, 14);
          this.spawnLocalDust(f.x + 18, GROUND_Y - 2, 3.2, -0.7, 7, 14);
          this.spawnLocalDust(f.x, GROUND_Y - 1, 0, -0.5, 5, 10);
          this.spawnSlipRing(
            f.x,
            f.facing,
            activeStageAtmo.dustBaseColor,
            activeStageAtmo.dustAccentColor,
            46,
            13,
            false,
          );
        }
      }
      this.prevGrounded[i] = f.grounded;

      // Dash kickoff, brake skid, walk foot-plant micro-dust, and friction slide dust
      if (f.grounded && (f.state === 'dashForward' || f.state === 'dashBackward')) {
        const kickDir = f.state === 'dashForward' ? -f.facing : f.facing;
        if (f.stateFrame === 1) {
          // Crisp dual takeoff dust burst + directional ground dash slip ring
          this.spawnLocalDust(f.x + kickDir * 14, GROUND_Y - 3, kickDir * 3.4, -1.0, 7, 14, def.secondaryColor);
          this.spawnLocalDust(f.x + kickDir * 8, GROUND_Y - 2, kickDir * 1.9, -0.6, 5, 11);
          this.spawnSlipRing(
            f.x,
            f.state === 'dashForward' ? f.facing : (f.facing === 1 ? -1 : 1),
            f.isBurstDash ? '#00f5ff' : def.secondaryColor,
            f.isBurstDash ? '#ffd700' : activeStageAtmo.dustAccentColor,
            f.isBurstDash ? 62 : 48,
            f.isBurstDash ? 15 : 12,
            true,
          );
        } else if (f.state === 'dashForward' && f.dashFrames === 2) {
          // Crisp forward-dash brake skid puff
          this.spawnLocalDust(f.x + f.facing * 18, GROUND_Y - 2, f.facing * 2.5, -0.8, 6, 12);
        } else if (f.stateFrame % 4 === 0) {
          this.spawnLocalDust(
            f.x + kickDir * 14,
            GROUND_Y - 3,
            kickDir * (2.4 + (this.animTick % 3) * 0.45),
            -0.75,
            5 + (this.animTick % 3),
            12,
            def.secondaryColor,
          );
        }
        this.prevWalkStepBucket[i] = -1;
      } else if (f.grounded && (f.state === 'walkForward' || f.state === 'walkBackward')) {
        const dir = f.state === 'walkForward' ? 'forward' : 'backward';
        const speed = dir === 'forward' ? def.walkForwardSpeed : def.walkBackwardSpeed;
        const stepPhase = walkStepPhase(dir, f.stateFrame, speed);
        if (this.prevWalkStepBucket[i] >= 0 && stepPhase < this.prevWalkStepBucket[i]) {
          const kickDir = dir === 'forward' ? -f.facing : f.facing;
          this.spawnLocalDust(f.x + kickDir * 10, GROUND_Y - 2, kickDir * 1.1, -0.4, 3.5, 8);
        }
        this.prevWalkStepBucket[i] = stepPhase;
      } else {
        this.prevWalkStepBucket[i] = -1;
        if (
          f.grounded &&
          Math.abs(f.vx) > 3.4 &&
          (f.state === 'hitstun' ||
            f.state === 'blockStand' ||
            f.state === 'blockCrouch' ||
            f.state === 'knockdown')
        ) {
          if (this.animTick % 3 === 0) {
            const slideDir = f.vx >= 0 ? -1 : 1;
            this.spawnLocalDust(
              f.x + slideDir * 16,
              GROUND_Y - 2,
              slideDir * 1.8,
              -0.65,
              5 + (this.animTick % 3),
              12,
            );
          }
        }
      }

      // Track 2-frame pure-white hit-flash silhouette on fresh impact
      const isHitState =
        f.state === 'hitstun' ||
        f.state === 'knockdown' ||
        f.state === 'wallBounce' ||
        f.state === 'ko';
      const freshHitFlash =
        isHitState &&
        f.flashTimer > 0 &&
        (f.flashTimer > this.prevFlashTimer[i] ||
          (prevState !== f.state && f.flashTimer >= 4));
      if (freshHitFlash) {
        this.hitFlashPeakFrames[i] = 2;
      } else if (this.hitFlashPeakFrames[i] > 0) {
        this.hitFlashPeakFrames[i] -= 1;
      }
      this.prevFlashTimer[i] = f.flashTimer;
      this.prevFighterState[i] = f.state;

      // Record ring-buffered color-tinted ghost afterimages during:
      // dashes, specials, EX moves, air attacks, and supers!
      const isDash = f.state === 'dashForward' || f.state === 'dashBackward';
      const isBurstDash = f.state === 'dashForward' && Boolean(f.isBurstDash);
      const isExMove =
        Boolean(activeMove?.isEx) ||
        rawMoveId === 'exSpecial1' ||
        rawMoveId === 'exSpecial2' ||
        rawMoveId === 'exFollowup';
      const isSuperMove = f.state === 'attack' && rawMoveId === 'super';
      const isSpecialMove =
        f.state === 'attack' &&
        (rawMoveId === 'special1' ||
          rawMoveId === 'special2' ||
          rawMoveId === 'specialFwd' ||
          rawMoveId === 'specialDown' ||
          rawMoveId === 'airSpecial1' ||
          rawMoveId === 'airSpecial2' ||
          isExMove);
      const isAirAttack = f.state === 'attack' && !f.grounded;
      const shouldSampleDash =
        isDash && (isBurstDash ? this.animTick % 2 === 0 : f.stateFrame > 0 && f.stateFrame % 2 === 1 && f.dashFrames > 2);

      const palette = this.palettes[i];
      const visualTier = getPaletteVisualTier(palette);

      if (
        state.superFlashFrames === 0 &&
        (shouldSampleDash || (!isDash && (isSpecialMove || isAirAttack || isSuperMove) && this.animTick % 2 === 0))
      ) {
        const pose = this.resolveFighterPose(f);
        const proc = this.computeProceduralPoseTransform(f, activeMove, rawMoveId);
        // Dual-tone kinetic echoes: leading ghost in secondaryColor, trailing ghost in accentColor
        const baseLeadColor = isBurstDash
          ? '#00f5ff'
          : isExMove
            ? '#fff2a6'
            : def.secondaryColor;
        const baseTrailColor = isBurstDash
          ? '#ffd700'
          : isExMove
            ? '#ffd700'
            : def.accentColor;
        const leadColor =
          isBurstDash || isExMove
            ? baseLeadColor
            : resolveMasteryTrailColor(
                palette,
                def.accentColor,
                def.secondaryColor,
                baseLeadColor,
                this.animTick,
              );
        const trailColor =
          isBurstDash || isExMove
            ? baseTrailColor
            : resolveMasteryTrailColor(
                palette,
                def.accentColor,
                def.secondaryColor,
                baseTrailColor,
                this.animTick + 1,
              );
        const baseAlpha = isBurstDash
          ? 0.72
          : isSuperMove
            ? 0.72
            : isExMove
              ? 0.66
              : isDash
                ? 0.56
                : isAirAttack
                  ? 0.48
                  : 0.56;
        const trailAlpha =
          visualTier >= 3 ? Math.min(0.82, baseAlpha + (visualTier === 10 ? 0.08 : 0.05)) : baseAlpha;
        const trailLife = isSuperMove ? 13 : isBurstDash || isExMove ? 11 : isDash ? 9 : 9;
        const isLuminous = isBurstDash || isExMove || isSuperMove;
        const speedStretch =
          isBurstDash || isSuperMove ? 1.08 : isDash || isExMove ? 1.06 : 1.04;
        this.pushRingAfterimage(
          f,
          pose.sheet,
          pose.frameIndex,
          leadColor,
          trailAlpha,
          trailLife,
          proc,
          pose.offsetY,
          trailColor,
          isLuminous,
          speedStretch,
        );
      } else if (
        activeMove &&
        state.hitstopFrames === 0 &&
        state.superFlashFrames === 0 &&
        this.animTick % 2 === 0
      ) {
        // Chained normals leave a fighter-colored dual-tone trail from load-up through the strike
        const link = readChainLink(f);
        if (link.isChained && f.moveFrame < activeMove.startup + activeMove.active) {
          const level = getChainIntensity(link.step, link.tier);
          const pose = this.resolveFighterPose(f);
          const chainLeadColor = resolveMasteryTrailColor(
            palette,
            def.accentColor,
            def.secondaryColor,
            def.secondaryColor,
            this.animTick,
          );
          const chainTrailColor = resolveMasteryTrailColor(
            palette,
            def.accentColor,
            def.secondaryColor,
            def.accentColor,
            this.animTick + 1,
          );
          this.pushRingAfterimage(
            f,
            pose.sheet,
            pose.frameIndex,
            chainLeadColor,
            level.trailAlpha,
            level.trailLife,
            this.computeProceduralPoseTransform(f, activeMove, rawMoveId),
            pose.offsetY,
            chainTrailColor,
            link.isFinisher,
            link.isFinisher ? 1.06 : 1.04,
          );
        }
      }

      // Emit rising golden sparks during EX specials, fighter accent sparks when super ready/active,
      // or mastery aura motes for Tier 5 (Apex) and Tier 10 (24K Gold), all bounded by MAX_AURA_SPARKS.
      const hasFullMeter = f.superMeter >= MAX_SUPER_METER;
      const calmMotion = prefersReducedMotion();

      if (isExMove && this.animTick % 2 === 0) {
        const spread = ((this.animTick * 41 + f.playerIndex * 59) % 86) - 43;
        this.pushAuraSpark({
          x: f.x + spread,
          y: f.y - 12 - ((this.animTick * 23) % 92),
          vy: -3.1 - ((this.animTick * 11) % 8) * 0.22,
          size: 3 + (this.animTick % 3),
          color: this.animTick % 2 === 0 ? '#ffd700' : '#fff7b2',
          life: 0,
          maxLife: 18,
        });
      } else if ((hasFullMeter || isSuperMove) && this.animTick % 3 === 0) {
        const spread = ((this.animTick * 37 + f.playerIndex * 53) % 76) - 38;
        this.pushAuraSpark({
          x: f.x + spread,
          y: f.y - 6 - ((this.animTick * 19) % 34),
          vy: -2.2 - ((this.animTick * 7) % 10) * 0.25,
          size: 3 + (this.animTick % 3),
          color: this.animTick % 2 === 0 ? def.accentColor : def.secondaryColor,
          life: 0,
          maxLife: 22,
          shape: visualTier === 10 && this.animTick % 6 === 0 ? 'diamond' : 'streak',
        });
      } else if (state.superFlashFrames === 0 && f.state !== 'ko') {
        if (visualTier === 10 && (this.animTick + i * 2) % (calmMotion ? 8 : 4) === 0) {
          const spread = ((this.animTick * 43 + i * 67) % 84) - 42;
          const isDiamond = ((this.animTick + i) & 1) === 0;
          this.pushAuraSpark({
            x: f.x + spread,
            y: f.y - 10 - ((this.animTick * 29 + i * 31) % 124),
            vy: -1.6 - ((this.animTick * 13) % 7) * 0.2,
            size: isDiamond ? 3 + (this.animTick % 3) : 2 + (this.animTick % 2),
            color: this.animTick % 3 === 0 ? '#fff3b0' : '#ffd84d',
            life: 0,
            maxLife: 24,
            shape: isDiamond ? 'diamond' : 'streak',
          });
        } else if (visualTier === 5 && (this.animTick + i * 2) % (calmMotion ? 10 : 5) === 0) {
          const spread = ((this.animTick * 37 + i * 59) % 80) - 40;
          const isDiamond = (this.animTick + i) % 3 === 0;
          this.pushAuraSpark({
            x: f.x + spread,
            y: f.y - 8 - ((this.animTick * 23 + i * 29) % 116),
            vy: -1.8 - ((this.animTick * 11) % 7) * 0.2,
            size: isDiamond ? 3 : 2 + (this.animTick % 2),
            color: this.animTick % 2 === 0 ? def.accentColor : def.secondaryColor,
            life: 0,
            maxLife: 22,
            shape: isDiamond ? 'diamond' : 'streak',
          });
        }
      }
    }

    // Advance ring-buffered afterimages in-place (zero allocations)
    for (const img of this.afterimageRing) {
      if (!img.active) continue;
      img.age += 1;
      if (img.age >= img.maxAge) {
        img.active = false;
      }
    }

    // Advance pre-allocated ground impact decals in-place (zero allocations)
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const decal = this.groundDecals[i];
      if (!decal.active) continue;
      decal.age += 1;
      if (decal.age >= decal.maxAge) {
        decal.active = false;
      }
    }

    // Advance pre-allocated ground landing/dash slip rings in-place (zero allocations)
    for (let i = 0; i < MAX_SLIP_RINGS; i++) {
      const ring = this.slipRings[i];
      if (!ring.active) continue;
      ring.age += 1;
      if (ring.age >= ring.maxAge) {
        ring.active = false;
      }
    }

    // Advance local pixel dust puffs
    for (const d of this.localDust) {
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.91;
      d.vy *= 0.93;
      d.life -= 1;
      d.alpha = Math.max(0, (d.life / Math.max(1, d.maxLife)) * 0.75);
    }
    compactInPlace(this.localDust, (d) => d.life > 0);

    // Advance sparks
    for (const sp of this.sparks) {
      sp.age += 1;
    }
    compactInPlace(this.sparks, (s) => s.age < s.maxAge);

    // Advance aura sparks
    for (const p of this.auraSparks) {
      p.y += p.vy;
      p.life += 1;
    }
    compactInPlace(this.auraSparks, (p) => p.life < p.maxLife);

    // Advance stage-specific ambient atmosphere across the full ultrawide viewport
    const weatherSpeed =
      state.superFlashFrames > 0 ? 0.22 : state.phase === 'koSlowMo' ? 0.3 : 1;
    const stageId = this.resolveStageId(state);
    const spanLeft = -this.viewOffsetX - 24;
    const spanRight = STAGE_WIDTH + this.viewOffsetX + 24;
    const spanWidth = spanRight - spanLeft;

    const stageAtmo = getStageAtmosphereProfile(stageId);
    const worldBounds = this.getWorldBounds();
    this.atmosphere.advance(
      stageId,
      this.animTick,
      worldBounds.left,
      worldBounds.right,
      prefersReducedMotion() ? weatherSpeed * 0.5 : weatherSpeed,
    );

    // Distant lightning cadence: storm bolts on the rooftop, rarer crimson ones over the citadel,
    // and periodic generator arc flashes inside the Voltaic Turbine
    if (this.lightningAlpha > 0) {
      this.lightningAlpha = Math.max(0, this.lightningAlpha - 0.065);
    } else if (
      stageId === 'neon_rooftop' ||
      stageId === 'crimson_citadel' ||
      stageId === 'voltaic_turbine'
    ) {
      this.lightningCooldown -= 1;
      if (this.lightningCooldown <= 0) {
        this.lightningAlpha = 0.72;
        this.lightningSeed = (this.lightningSeed * 1664525 + 1013904223) >>> 0;
        // The generator's lowest bit strictly alternates, so pick the side from higher bits
        const roll = this.lightningSeed >>> 8;
        const leftSide = (roll & 1) === 0;
        this.lightningBoltX = leftSide
          ? -this.viewOffsetX + 120 + (roll % 240)
          : STAGE_WIDTH + this.viewOffsetX - 360 + (roll % 240);
        this.lightningCooldown =
          stageId === 'crimson_citadel'
            ? 330 + (roll % 210)
            : stageId === 'voltaic_turbine'
              ? 270 + (roll % 170)
              : 250 + (roll % 210);
      }
    }

    if (stageAtmo.particleMode === 'rain') {
      // Rain & wet floor splash ripples across full ultrawide span
      for (const r of this.rain) {
        r.x += stageAtmo.driftVx * weatherSpeed;
        r.y += r.speedY * stageAtmo.driftVy * weatherSpeed;
        if (r.y > STAGE_HEIGHT) {
          r.y = -r.length;
          r.x = spanLeft + (((r.x - spanLeft) + 93) % spanWidth);
        }
        if (r.x < spanLeft) r.x += spanWidth;
      }
      const ripLeft = -this.viewOffsetX + 24;
      const ripSpan = Math.max(200, this.canvasWidth - 48);
      for (const rip of this.ripples) {
        rip.radius += 0.34 * weatherSpeed;
        if (rip.splashTimer > 0) {
          rip.splashTimer -= 1;
        }
        if (rip.radius >= rip.maxRadius) {
          rip.radius = 1;
          rip.x = ripLeft + (((rip.x - ripLeft) + 217) % ripSpan);
          rip.y = GROUND_Y - 14 + (Math.abs((rip.x * 13) | 0) % 48);
          rip.splashTimer = 6;
        }
        rip.alpha = (1 - rip.radius / rip.maxRadius) * 0.28;
      }
    } else {
      // Shibuya Skyrail cyber-bullet-train ONLY runs on Shibuya Skyrail
      if (stageId === 'shibuya_skyrail') {
        if (this.trainBeam.active) {
          this.trainBeam.x += this.trainBeam.dir * this.trainBeam.speed * weatherSpeed;
          if (
            (this.trainBeam.dir === 1 &&
              this.trainBeam.x > STAGE_WIDTH + this.viewOffsetX + this.trainBeam.length) ||
            (this.trainBeam.dir === -1 &&
              this.trainBeam.x < -this.viewOffsetX - this.trainBeam.length)
          ) {
            this.trainBeam.active = false;
            this.trainBeam.cooldown = 165 + ((this.animTick * 37) % 130);
          }
        } else {
          this.trainBeam.cooldown -= 1;
          if (this.trainBeam.cooldown <= 0) {
            this.trainBeam.active = true;
            this.trainBeam.dir = this.trainBeam.dir === 1 ? -1 : 1;
            this.trainBeam.speed = 32 + ((this.animTick * 13) % 14);
            this.trainBeam.length = 380 + ((this.animTick * 29) % 160);
            this.trainBeam.y = 304 + ((this.animTick * 7) % 14);
            this.trainBeam.x =
              this.trainBeam.dir === 1
                ? -this.viewOffsetX - this.trainBeam.length
                : STAGE_WIDTH + this.viewOffsetX + this.trainBeam.length;
          }
        }
      }

      // Per-stage particle motion (rising forge sparks, drifting starlight, warm ring sparks, drifting crimson ash)
      for (const e of this.embers) {
        const sway = Math.sin(this.animTick * 0.045 + e.phase) * stageAtmo.swayAmp;
        const speedMag = 0.65 + (e.size * 0.14);
        e.x += (stageAtmo.driftVx * speedMag + sway) * weatherSpeed;
        e.y += stageAtmo.driftVy * speedMag * weatherSpeed;
        if (e.x < spanLeft) e.x = spanRight;
        else if (e.x > spanRight) e.x = spanLeft;
        if (stageAtmo.driftVy < 0 && e.y < 16) {
          e.y = GROUND_Y - 10;
          e.x = spanLeft + (((e.x - spanLeft) + 173) % spanWidth);
        } else if (stageAtmo.driftVy > 0 && e.y > GROUND_Y + 8) {
          e.y = 18;
          e.x = spanLeft + (((e.x - spanLeft) + 191) % spanWidth);
        }
      }
    }
  }

  /**
   * Renders a live animated pixel-art showcase of a fighter onto a Character Select preview canvas.
   * Zero shadowBlur / zero ctx.filter; crisp integer-like pixel scaling filling ~80% of canvas height.
   */
  public renderFighterPreview(
    targetCanvas: HTMLCanvasElement,
    fighterId: FighterId,
    facing: 1 | -1,
    frame: number,
    anim: 'idle' | 'attack' = 'idle',
    palette: PaletteId = 'default',
  ): void {
    const pCtx = targetCanvas.getContext('2d');
    if (!pCtx) return;

    const w = targetCanvas.width;
    const h = targetCanvas.height;
    if (w <= 0 || h <= 0) return;

    const def = this.getLookFor(fighterId, palette);
    const visualTier = getPaletteVisualTier(palette);
    const f = Math.max(0, Math.floor(frame));

    pCtx.imageSmoothingEnabled = false;
    pCtx.save();
    pCtx.clearRect(0, 0, w, h);
    pCtx.imageSmoothingEnabled = false;

    const cx = Math.round(w * 0.5);
    const pedestalY = Math.round(h * 0.87);

    // Compute crisp integer-like pixel scale filling ~80% of canvas height (~94px character height in 128px cell)
    const rawScale = (h * 0.8) / 94;
    const maxWidthScale = (w * 0.94) / 98;
    const clampedRaw = Math.min(rawScale, maxWidthScale);
    const nearestInt = Math.max(1, Math.round(clampedRaw));
    const intFill = (nearestInt * 94) / h;
    const pixelScale =
      intFill >= 0.72 && intFill <= 0.88 && nearestInt <= maxWidthScale
        ? nearestInt
        : Math.max(1, Math.round(clampedRaw * 2) / 2);

    const drawSize = Math.round(SPRITE_FRAME_SIZE * pixelScale);
    const anchorX = Math.round(64 * pixelScale);
    const anchorY = Math.round(SPRITE_ANCHOR_ROW * pixelScale);

    // 1. Subtle radial energy aura behind fighter (+ Tier 5 Apex / Tier 10 24K Gold mastery aura)
    const auraR = Math.round(Math.min(w, h) * 0.48);
    const auraY = pedestalY - Math.round(h * 0.34);
    const previewKey = `${fighterId}:${palette}:${w}x${h}`;
    pCtx.fillStyle = this.gradients.get(`preview-aura:${previewKey}`, pCtx, (c) => {
      const grad = c.createRadialGradient(cx, auraY, 8, cx, auraY, auraR);
      grad.addColorStop(0, tintedRgba(def.accentColor, 0.27));
      grad.addColorStop(0.55, tintedRgba(def.secondaryColor, 0.13));
      grad.addColorStop(1, tintedRgba(def.secondaryColor, 0));
      return grad;
    });
    pCtx.fillRect(0, 0, w, h);

    if (visualTier >= 5) {
      this.drawMasteryBackAura(
        pCtx,
        palette,
        def.accentColor,
        def.secondaryColor,
        cx,
        auraY,
        auraR * 0.92,
        f,
        1,
      );
    }

    // 2. Subtle angled energy speed streaks & rising pixel particles behind fighter
    pCtx.save();
    pCtx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const sy = Math.round(h * (0.18 + i * 0.12));
      const streakW = Math.round(w * (0.18 + (i % 3) * 0.08));
      const travel = ((f * (3 + (i % 3)) + i * 53) % (w + streakW)) - streakW;
      const sx = facing === 1 ? travel : w - travel - streakW;
      pCtx.fillStyle = i % 2 === 0 ? def.accentColor : def.secondaryColor;
      pCtx.globalAlpha = anim === 'attack' ? 0.24 : visualTier >= 3 ? 0.18 : 0.13;
      pCtx.fillRect(Math.round(sx), sy, streakW, i % 3 === 0 ? 3 : 2);
    }

    const particleCount = visualTier === 10 ? 16 : visualTier === 5 ? 14 : 12;
    for (let i = 0; i < particleCount; i++) {
      const phase = (f * (1.2 + (i % 4) * 0.35) + i * 29) % Math.max(40, h * 0.78);
      const px = cx + Math.sin(i * 2.1 + f * 0.04) * (w * 0.34);
      const py = pedestalY - phase;
      const fade = Math.sin((phase / Math.max(40, h * 0.78)) * Math.PI);
      const sz = i % 3 === 0 ? 4 : 3;
      const partAlpha = fade * (anim === 'attack' ? 0.76 : visualTier >= 5 ? 0.64 : 0.48);
      if (visualTier === 10 && i % 3 === 0) {
        this.drawPixelDiamondGlint(
          pCtx,
          px,
          py,
          sz + 1,
          i % 2 === 0 ? '#ffd84d' : '#fff3b0',
          '#fffbe0',
          partAlpha,
        );
      } else if (visualTier === 5 && i % 4 === 0) {
        this.drawPixelDiamondGlint(
          pCtx,
          px,
          py,
          sz,
          i % 2 === 0 ? def.accentColor : def.secondaryColor,
          '#ffffff',
          partAlpha,
        );
      } else {
        pCtx.fillStyle =
          visualTier === 10
            ? i % 3 === 1
              ? '#fff3b0'
              : '#ffd84d'
            : i % 4 === 0
              ? '#ffffff'
              : i % 2 === 0
                ? def.accentColor
                : def.secondaryColor;
        pCtx.globalAlpha = partAlpha;
        pCtx.fillRect(Math.round(px), Math.round(py), sz, sz);
      }
    }
    pCtx.restore();

    // 3. Crisp glowing ground platform / holographic pedestal ellipse
    const pedRx = Math.round(Math.min(w * 0.38, 66 * (pixelScale / 2.2)));
    const pedRy = Math.max(8, Math.round(pedRx * 0.23));

    pCtx.save();
    // Additive underglow beneath pedestal
    pCtx.globalCompositeOperation = 'lighter';
    pCtx.fillStyle = this.gradients.get(`preview-pedestal:${previewKey}`, pCtx, (c) => {
      const grad = c.createRadialGradient(cx, pedestalY + 2, 4, cx, pedestalY + 2, pedRx * 1.35);
      grad.addColorStop(0, tintedRgba(def.accentColor, 0.47));
      grad.addColorStop(0.55, tintedRgba(def.secondaryColor, 0.2));
      grad.addColorStop(1, tintedRgba(def.secondaryColor, 0));
      return grad;
    });
    pCtx.beginPath();
    pCtx.ellipse(cx, pedestalY + 2, pedRx * 1.35, pedRy * 1.75, 0, 0, Math.PI * 2);
    pCtx.fill();

    // Obsidian base disc
    pCtx.globalCompositeOperation = 'source-over';
    pCtx.fillStyle = 'rgba(6, 10, 24, 0.82)';
    pCtx.beginPath();
    pCtx.ellipse(cx, pedestalY + 2, pedRx, pedRy, 0, 0, Math.PI * 2);
    pCtx.fill();

    // Outer crisp accent ellipse ring
    const ringPulse = 0.75 + Math.sin(f * 0.14) * 0.2;
    pCtx.strokeStyle = visualTier === 10 ? '#ffd84d' : def.accentColor;
    pCtx.globalAlpha = ringPulse;
    pCtx.lineWidth = visualTier === 10 ? 3 : 2.5;
    pCtx.beginPath();
    pCtx.ellipse(cx, pedestalY + 2, pedRx, pedRy, 0, 0, Math.PI * 2);
    pCtx.stroke();

    // Inner rotating segmented accent ring
    pCtx.strokeStyle = visualTier === 10 ? '#fff3b0' : def.secondaryColor;
    pCtx.globalAlpha = visualTier === 10 ? 0.86 : 0.72;
    pCtx.lineWidth = 1.5;
    pCtx.setLineDash([8, 6]);
    pCtx.lineDashOffset = -f * 0.75;
    pCtx.beginPath();
    pCtx.ellipse(cx, pedestalY + 2, pedRx * 0.72, pedRy * 0.68, 0, 0, Math.PI * 2);
    pCtx.stroke();
    pCtx.setLineDash([]);

    // Contact shadow right under feet
    pCtx.globalAlpha = 0.68;
    pCtx.fillStyle = '#02040c';
    pCtx.beginPath();
    pCtx.ellipse(cx, pedestalY + 1, pedRx * 0.56, pedRy * 0.48, 0, 0, Math.PI * 2);
    pCtx.fill();
    pCtx.restore();

    // 4. Determine animated pose + procedural squash/lunge for idle or signature attack showcase
    let sheetKey: SpriteSheetKey = 'idle';
    let frameIndex = Math.floor(f / 9) % 4;
    let procOffsetX = 0;
    let procOffsetY = 0;
    let procScaleX = 1;
    let procScaleY = 1;
    let procSkewX = 0;
    let showPreviewSmear = false;
    let smearProgress = 0;

    if (anim === 'attack') {
      const fm = def.attackFrameMap;
      const cycle = f % 34;
      if (cycle < 5) {
        // Windup pullback (volume-preserving anticipation coil)
        const u = cycle / 5;
        sheetKey = 'attacks';
        frameIndex = fm?.jab ?? 0;
        procOffsetX = -6 * u;
        procSkewX = 0.08 * u;
        procScaleX = 1 + 0.025 * u;
        procScaleY = 1 - 0.025 * u;
      } else if (cycle < 17) {
        // Signature attack explosive lunge!
        const actProg = (cycle - 5) / 12;
        const snap = Math.pow(1 - actProg, 0.5);
        sheetKey = 'specials';
        frameIndex = fighterId === 'yumi' || fighterId === 'kurogane' ? 3 : 1;
        procOffsetX = 10 * snap;
        procSkewX = -0.11 * snap;
        procScaleX = 1 + 0.03 * snap;
        procScaleY = 1 - 0.025 * snap;
        showPreviewSmear = cycle >= 5 && cycle <= 14;
        smearProgress = clamp((cycle - 5) / 9, 0, 1);
      } else if (cycle < 25) {
        // Smooth recovery settle
        const rec = (cycle - 17) / 8;
        const ease = (1 - rec) * (1 - rec);
        sheetKey = 'attacks';
        frameIndex = fm?.heavy ?? 1;
        procOffsetX = 4 * ease;
        procSkewX = -0.04 * ease;
      } else {
        sheetKey = 'idle';
        frameIndex = Math.floor((cycle - 25) / 3) % 4;
      }
    } else {
      // Crisp breathing stance loop
      const breath = Math.sin(f * 0.11);
      procScaleY = 1 + breath * 0.022;
      procScaleX = 1 - breath * 0.014;
    }

    let sheetImg = this.getSheetFor(fighterId, sheetKey, palette);
    if (!sheetImg) {
      sheetKey = 'idle';
      sheetImg = this.getSheetFor(fighterId, sheetKey, palette);
    }

    pCtx.save();
    pCtx.translate(cx, pedestalY);
    pCtx.scale(facing, 1);
    pCtx.translate(Math.round(procOffsetX), Math.round(procOffsetY));
    if (procSkewX !== 0) {
      pCtx.transform(1, 0, procSkewX, 1, 0, 0);
    }
    pCtx.scale(procScaleX, procScaleY);
    pCtx.imageSmoothingEnabled = false;

    if (sheetImg) {
      pCtx.save();
      this.applyBodyScale(pCtx, fighterId, sheetKey, frameIndex, pixelScale);
      if (visualTier >= 3) {
        this.drawMasteryRim(
          pCtx,
          sheetImg,
          frameIndex,
          palette,
          def.accentColor,
          def.secondaryColor,
          f,
          anchorX,
          anchorY,
          drawSize,
          pixelScale,
        );
      }
      pCtx.drawImage(
        sheetImg,
        this.safeFrameIndex(sheetImg, frameIndex) * SPRITE_FRAME_SIZE,
        0,
        SPRITE_FRAME_SIZE,
        SPRITE_FRAME_SIZE,
        -anchorX,
        -anchorY,
        drawSize,
        drawSize,
      );
      if (visualTier === 10) {
        this.drawGoldSheenOverlay(
          pCtx,
          sheetImg,
          frameIndex,
          f,
          anchorX,
          anchorY,
          drawSize,
        );
      }
      pCtx.restore();
    } else {
      // Crisp placeholder fighter silhouette while loading
      const bodyW = Math.round(44 * pixelScale);
      const bodyH = Math.round(86 * pixelScale);
      pCtx.fillStyle = def.accentColor;
      pCtx.globalAlpha = 0.8;
      pCtx.fillRect(-Math.round(bodyW / 2), -bodyH, bodyW, bodyH);
      pCtx.fillStyle = def.secondaryColor;
      pCtx.fillRect(-Math.round(bodyW * 0.35), -bodyH + 6, Math.round(bodyW * 0.7), 6);
    }

    // Signature anime smear overlay during preview attack burst
    if (showPreviewSmear) {
      pCtx.save();
      const smearScale = pixelScale / SPRITE_SCALE;
      pCtx.scale(smearScale, smearScale);
      this.drawSignatureSmearByFighter(pCtx, fighterId, 'heavy', smearProgress, false, f, palette);
      pCtx.restore();
    }

    pCtx.restore();

    // Foreground 4-point pixel diamond glints for Tier 10 (24K Gold) preview showcase
    if (visualTier === 10) {
      this.drawMasteryForegroundGlints(
        pCtx,
        cx,
        auraY,
        Math.round(w * 0.24),
        Math.round(h * 0.28),
        f,
      );
    }

    pCtx.restore();
  }

  public render(source: GameState, options?: RenderOptions): void {
    const state = this.smoothKoState(source);
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const stageId = this.resolveStageId(state);
    this.syncSuperFlash(state);
    const activeThrow = this.syncActiveThrow(state);
    const superA = this.getSuperFrame(state.fighters[0]);
    const superB = this.getSuperFrame(state.fighters[1]);
    // Render-only choreographed super/throw shake layered on top of the gameplay screen shake.
    const superShake = Math.max(superA ? superA.shake : 0, superB ? superB.shake : 0);
    const throwShake =
      activeThrow && !this.atmosphereFrame.calm
        ? activeThrow.shake * 0.55
        : activeThrow
          ? activeThrow.shake * 0.25
          : 0;
    const cineShake = Math.max(superShake, throwShake);
    const superShakeX = cineShake > 0 ? Math.sin(this.animTick * 1.91 + 0.4) * cineShake : 0;
    const superShakeY = cineShake > 0 ? Math.cos(this.animTick * 2.37) * cineShake * 0.6 : 0;
    const shakeMult = this.activeComboIntensity.shakeMultiplier;
    const shakeX = computeEffectiveShake(
      state.screenShake.offsetX,
      shakeMult,
      superShakeX,
      this.screenShakeSetting,
    );
    const shakeY = computeEffectiveShake(
      state.screenShake.offsetY,
      shakeMult,
      superShakeY,
      this.screenShakeSetting,
    );
    const camClamped = this.clampCameraCenter(this.camZoom, this.camCenterX, this.camCenterY);

    ctx.save();
    // Dynamic fighting camera transform + subtle screen shake (core 960x540 horizontally centered in canvasWidth)
    // The final offset is snapped to whole canvas pixels so sprites never sample between texels.
    ctx.translate(
      Math.round(this.canvasWidth / 2 + shakeX - camClamped.x * this.camZoom),
      Math.round(STAGE_HEIGHT / 2 + shakeY - camClamped.y * this.camZoom),
    );
    ctx.scale(this.camZoom, this.camZoom);
    ctx.imageSmoothingEnabled = false;

    // 1. Stage backdrop + reactive stage polish (edge-to-edge across ultrawide canvasWidth)
    this.syncAtmosphereFrame(stageId, camClamped.x);
    this.drawStage(ctx, stageId, camClamped.x);

    // 2. Stage-specific ground ripples / atmospheric floor reflections
    if (stageId === 'neon_rooftop') {
      this.drawFloorRipples(ctx, '#91e8ff', '#cdf4ff');
    } else if (stageId === 'midnight_bamboo_shrine') {
      this.drawStageFloorReflection(ctx, stageId, 0.08);
      this.drawFloorRipples(ctx, '#5cf2b8', '#b6ffe0');
    } else if (stageId === 'kyoto_night_market') {
      this.drawStageFloorReflection(ctx, stageId, 0.09);
      this.drawFloorRipples(ctx, '#ffbe8a', '#ffe4cc');
    } else if (stageId === 'shibuya_skyrail') {
      this.drawStageFloorReflection(ctx, stageId, 0.088);
    } else {
      this.drawStageFloorReflection(ctx, stageId, 0.11);
    }

    // 2.5. Far half of the ambient weather, kept behind the fighters so silhouettes stay clean
    this.drawStageWeather(ctx, stageId, false);

    // 3. Super Flash dark backdrop + diagonal anime speedlines behind active fighter
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperFlashBackdrop(ctx, state);
    }

    // 3.5. Bespoke super backdrop layers (domains, rings, rifts, eclipses, pillars)
    if (superA) this.drawSuperLayer(ctx, state.fighters[0], superA, false);
    if (superB) this.drawSuperLayer(ctx, state.fighters[1], superB, false);

    // 3.75. Combat light pooling on the arena floor (under the shadows, so feet stay grounded)
    this.collectFrameLights(state, superA, superB);
    this.drawFloorLights(ctx);

    // 3.9. Transient ground impact decals (scorch/crack/frost/ripple under fighters, over stage floor)
    this.drawGroundDecals(ctx);

    // 4. Floor reflections & contact shadows
    for (const f of state.fighters) {
      this.drawFighterShadowAndReflection(ctx, f, state, stageId);
    }

    // 5. Color-tinted stepped-opacity afterimage trails (combat.ts + ring-buffered renderer echoes)
    for (const ghost of state.afterimages) {
      this.drawStateAfterimage(ctx, ghost, state);
    }
    for (let k = 0; k < AFTERIMAGE_RING_CAPACITY; k++) {
      // Render oldest -> newest so fresh echoes sit cleanly in front
      const idx = (this.afterimageCursor + k) % AFTERIMAGE_RING_CAPACITY;
      const ai = this.afterimageRing[idx];
      if (ai.active) {
        this.drawAfterimage(ctx, ai);
      }
    }

    // 6. Super / EX aura particles behind fighters
    this.drawAuraSparks(ctx);

    // 6.5. Far side of spinning chain arcs, passing behind the body
    for (const arc of this.chainArcs) drawChainArc(ctx, arc, 'back');

    // 6.6. Throw back-layer VFX and behind-fighter throw clones (Kage shadow / Yumi holo)
    if (activeThrow && this.activeThrowAttackerIdx !== -1) {
      const throwAttacker = state.fighters[this.activeThrowAttackerIdx];
      const sc = this.throwVfxScene;
      sc.tick = this.animTick;
      sc.attackerX = throwAttacker.x;
      sc.attackerY = throwAttacker.y;
      sc.facing = throwAttacker.facing;
      sc.victimX = this.activeThrowVictimWorldX;
      sc.victimY = this.activeThrowVictimWorldY;
      sc.palette = resolveThrowVfxPalette(
        throwAttacker.fighterId,
        this.palettes[throwAttacker.playerIndex],
      );
      sc.calm = this.atmosphereFrame.calm;
      drawThrowBackVfx(ctx, activeThrow, sc);
      if (activeThrow.cloneActive && !activeThrow.cloneInFront) {
        this.drawThrowClone(ctx, throwAttacker, activeThrow, sc);
      }
    }

    // 7. Fighters (attacker, super owner, or throw victimInFront drawn on top for crisp overlap)
    const mirrorMatch = state.fighters[0].fighterId === state.fighters[1].fighterId;
    let p1OnTop =
      state.superFlashOwner === 0 ||
      (state.superFlashOwner !== 1 &&
        state.fighters[0].state === 'attack' &&
        state.fighters[1].state !== 'attack');
    if (activeThrow && this.activeThrowAttackerIdx !== -1 && this.activeThrowVictimIdx !== -1) {
      p1OnTop = activeThrow.victimInFront
        ? this.activeThrowVictimIdx === 0
        : this.activeThrowAttackerIdx === 0;
    }
    this.drawFighter(ctx, state.fighters[p1OnTop ? 1 : 0], state, mirrorMatch, stageId);
    this.drawFighter(ctx, state.fighters[p1OnTop ? 0 : 1], state, mirrorMatch, stageId);

    // 7.5. Chain link & finisher arcs sweeping in front of the fighters
    for (const arc of this.chainArcs) drawChainArc(ctx, arc, 'front');

    // 7.6. Front-layer throw clones, front throw VFX, and post-slam residual ground crater/debris
    if (activeThrow && this.activeThrowAttackerIdx !== -1) {
      const throwAttacker = state.fighters[this.activeThrowAttackerIdx];
      if (activeThrow.cloneActive && activeThrow.cloneInFront) {
        this.drawThrowClone(ctx, throwAttacker, activeThrow, this.throwVfxScene);
      }
      drawThrowFrontVfx(ctx, activeThrow, this.throwVfxScene);
    }
    if (this.throwSlamResidual.active) {
      const res = this.throwSlamResidual;
      const slamPal = resolveThrowVfxPalette(res.fighterId, this.palettes[res.attackerIdx]);
      drawThrowSlamResidualVfx(
        ctx,
        res.fighterId,
        res.slamX,
        res.slamY,
        res.facing,
        res.age / res.maxAge,
        slamPal,
      );
    }

    // 8. Projectiles
    for (const proj of state.projectiles) {
      this.drawProjectile(ctx, proj);
    }

    // 8.5. Super phantoms (holo ghosts / shadow clones) + bespoke foreground super VFX
    if (superA) {
      this.drawSuperPhantoms(ctx, state.fighters[0], superA);
      this.drawSuperLayer(ctx, state.fighters[0], superA, true);
    }
    if (superB) {
      this.drawSuperPhantoms(ctx, state.fighters[1], superB);
      this.drawSuperLayer(ctx, state.fighters[1], superB, true);
    }

    // 9. Crisp ground landing/dash slip rings + stage-reactive pixelated ground dust puffs
    this.drawSlipRings(ctx);
    this.drawDustPuffs(ctx, state.dustPuffs, stageId);
    if (this.localDust.length > 0) {
      this.drawDustPuffs(ctx, this.localDust, stageId);
    }

    // 10. Hit sparks, parry rings, throw tech X-clash, wall bounce cracks, counter bursts
    this.drawSparks(ctx);
    for (const burst of this.chainBursts) drawChainBurst(ctx, burst, this.glows);

    // 10.5. Tight bloom over each combat light source
    this.drawLightBloom(ctx);

    // 11. Near half of the ambient weather + fast foreground parallax layer
    this.drawStageWeather(ctx, stageId, true);
    this.atmosphere.drawFront(ctx, stageId, this.atmosphereFrame);

    // 11.5. Super impact frames (inverted flash / manga ink / white-hot), world space
    if (this.superImpactTimer[0] > 0 || this.superImpactTimer[1] > 0) {
      this.drawSuperImpactFrame(ctx, state);
    }

    // 12. Training mode Hitbox / Hurtbox / Pushbox / Throw Range debug overlay (world space)
    const showDebugBoxes = Boolean(
      state.debugHitboxes || state.trainingConfig?.showHitboxes,
    );
    if (showDebugBoxes) {
      this.drawHitboxDebugOverlay(ctx, state);
    }

    ctx.restore();

    // 13. Screen-space dramatic overlays (no shake, spanning full canvasWidth)
    if (state.superFlashFrames === 0 && state.phase !== 'koSlowMo') {
      this.drawArenaPolishOverlay(ctx, state);
    }
    if (state.hitstopFrames > 0 && state.superFlashFrames === 0 && state.phase === 'fighting') {
      this.drawHitstopFocusLines(ctx, state);
    }
    if (state.superFlashFrames === 0 && this.activeComboIntensity.tier >= 1) {
      this.drawComboAtmosphere(ctx, this.activeComboIntensity);
    }
    if (this.comboImpactFlashTimer > 0 && state.superFlashFrames === 0) {
      this.drawComboImpactFlash(ctx);
    }
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperCutInBanner(ctx, state);
    }

    if (state.phase === 'koSlowMo' || this.koFlashAlpha > 0) {
      this.drawKoOverlay(ctx, state);
      if (this.chromaticAccentFrames > 0 && state.phase === 'koSlowMo') {
        this.drawChromaticEdgePrism(ctx);
      }
    }
    if (
      state.superFlashFrames === 0 &&
      (state.phase === 'roundEnd' || state.phase === 'matchEnd')
    ) {
      const winnerAccent =
        state.roundWinner === 0 || state.roundWinner === 1
          ? this.getLook(state.fighters[state.roundWinner]).accentColor
          : '#ffd447';
      this.drawCinematicLetterbox(ctx, 1, 26, winnerAccent);
    }

    // 14. Floating combat callouts (PARRY!, COUNTER!, TECH!, FIRST ATTACK!, etc.)
    if (state.callouts.length > 0 && state.superFlashFrames === 0) {
      this.drawCombatCallouts(ctx, state);
    }

    // 15. Floating combo counters
    this.drawComboCounter(ctx, state.fighters[0], 0);
    this.drawComboCounter(ctx, state.fighters[1], 1);
    if (state.phase === 'fighting' && state.superFlashFrames === 0) {
      this.drawChainFinishBadge(ctx, state.fighters[0], 0);
      this.drawChainFinishBadge(ctx, state.fighters[1], 1);
    }

    // 16. Bold arcade announcer banners (hidden on matchEnd once the modal popup opens)
    if (shouldDrawAnnouncerBanner(state, options)) {
      this.drawAnnouncerBanner(ctx, state, options);
    }

    // 17. Training debug hitbox legend pill
    if (showDebugBoxes) {
      this.drawHitboxLegend(ctx);
    }
  }

  /** Configures render-only visual comfort preferences without affecting simulation state. */
  public setVisualSettings(opts: {
    screenShake: ScreenShakeSetting;
    reducedFlashes: boolean;
  }): void {
    this.screenShakeSetting = opts.screenShake;
    this.reducedFlashes = opts.reducedFlashes;
  }

  private isReducedFlashes(): boolean {
    return this.reducedFlashes || prefersReducedMotion();
  }

  /** Refreshes the shared per-frame inputs for the stage atmosphere layers. */
  private syncAtmosphereFrame(stageId: StageId, camX: number): void {
    const f = this.atmosphereFrame;
    const pad = STAGE_DRAW_PAD;
    f.tick = this.animTick;
    f.left = -this.viewOffsetX - pad;
    f.right = STAGE_WIDTH + this.viewOffsetX + pad;
    f.camX = camX;
    f.calm = this.isReducedFlashes();
    f.lite = this.isLiteQuality();
    f.reactive = clamp(this.neonFlickerTimer / 26, 0, 1);
    f.reactiveColor = this.neonFlickerColor;
    f.lightning =
      !this.reducedFlashes &&
      (stageId === 'neon_rooftop' ||
        stageId === 'crimson_citadel' ||
        stageId === 'voltaic_turbine')
        ? lightningStrobe(this.lightningAlpha, f.calm)
        : 0;

    // Backdrop placement: cover the padded viewport and seat the painted floor on GROUND_Y.
    // Lamp glows and floor sheen read the same transform, so they track the art at any aspect.
    const stageImg = this.getStageImage(stageId);
    const imgW = stageImg?.naturalWidth || 1280;
    const imgH = stageImg?.naturalHeight || 720;
    const parallaxX = Math.round(-(camX - STAGE_WIDTH / 2) * 0.08);
    const drawW = f.right - f.left + 48; // Extra margin for subtle horizontal parallax
    const drawH = STAGE_HEIGHT + pad * 2;
    const scale = Math.max(drawW / imgW, drawH / imgH);
    const scaledW = Math.ceil(imgW * scale);
    const scaledH = Math.ceil(imgH * scale);
    const floorRatio = (GROUND_Y + pad) / (STAGE_HEIGHT + pad * 2);
    const idealY = GROUND_Y - floorRatio * scaledH;
    f.art.x = Math.round(STAGE_WIDTH / 2 - scaledW / 2 + parallaxX);
    f.art.y = Math.round(clamp(idealY, STAGE_HEIGHT + pad - scaledH, -pad));
    f.art.scale = scaledW / STAGE_ART_WIDTH;
  }

  private drawStage(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    camCenterX = STAGE_WIDTH / 2,
  ): void {
    const pad = STAGE_DRAW_PAD;
    const bounds = this.getWorldBounds();
    const stageImg = this.getStageImage(stageId);
    const parallaxX = Math.round(-(camCenterX - STAGE_WIDTH / 2) * 0.08);

    // Always fill sky gradient seamlessly across the ENTIRE ultrawide viewport first (zero black sidebars!)
    ctx.fillStyle = this.stageSkyGradients[stageId];
    ctx.fillRect(bounds.left, -pad, bounds.width, STAGE_HEIGHT + pad * 2);

    if (stageImg) {
      const { x, y, scale } = this.atmosphereFrame.art;
      const scaledW = Math.round(scale * STAGE_ART_WIDTH);
      const imgW = stageImg.naturalWidth || 1280;
      const imgH = stageImg.naturalHeight || 720;
      // Shrinking the art with nearest-neighbor drops whole pixel rows, which shimmers as the
      // camera zooms. Smooth only that case; enlarged art stays pixel-crisp.
      ctx.imageSmoothingEnabled = scaledW < imgW;
      ctx.drawImage(stageImg, x, y, scaledW, Math.ceil((imgH * scaledW) / imgW));
      ctx.imageSmoothingEnabled = false;
    } else if (stageId === 'shibuya_skyrail') {
      // Fallback procedural sunset skyline + parallax towers while Shibuya Skyrail image loads
      this.drawProceduralCityscapeParallax(ctx, stageId, bounds.left, bounds.width, parallaxX);
      ctx.fillStyle = '#25263a';
      ctx.fillRect(bounds.left, GROUND_Y - 14, bounds.width, STAGE_HEIGHT - GROUND_Y + pad + 14);
      ctx.fillStyle = '#e5a922';
      ctx.fillRect(bounds.left, GROUND_Y - 2, bounds.width, 12);
    } else {
      // Fallback procedural neon rooftop skyline + parallax towers while loading
      this.drawProceduralCityscapeParallax(ctx, stageId, bounds.left, bounds.width, parallaxX);
      ctx.fillStyle = '#151c38';
      ctx.fillRect(bounds.left, GROUND_Y - 12, bounds.width, STAGE_HEIGHT - GROUND_Y + pad + 12);
      ctx.fillStyle = this.stageFloorGradients.neon_rooftop;
      ctx.fillRect(bounds.left, GROUND_Y - 12, bounds.width, STAGE_HEIGHT - GROUND_Y + pad + 12);
      ctx.fillStyle = 'rgba(0, 229, 255, 0.25)';
      ctx.fillRect(bounds.left, GROUND_Y - 12, bounds.width, 2);
    }

    // Stage-specific reactive atmospheric effects behind fighters
    if (stageId === 'neon_rooftop') {
      this.drawLightning(ctx, '#b9d6ff', '#e1f4ff');
    } else if (stageId === 'crimson_citadel') {
      this.drawLightning(ctx, '#ff3348', '#ffc0b8');
    } else if (stageId === 'voltaic_turbine') {
      this.drawLightning(ctx, '#7df9ff', '#d8fff8');
    } else if (stageId === 'shibuya_skyrail') {
      this.drawShibuyaBulletTrain(ctx);
    }
    this.atmosphere.drawBack(ctx, stageId, this.atmosphereFrame);

    // Subtle contrast vignette for fighter silhouette readability (cached gradient, edge-to-edge)
    ctx.fillStyle = this.stageVignetteGradient;
    ctx.fillRect(bounds.left, -pad, bounds.width, STAGE_HEIGHT + pad * 2);
  }

  private drawProceduralCityscapeParallax(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    left: number,
    width: number,
    parallaxX: number,
  ): void {
    const startX = Math.floor((left - 80) / 72) * 72 + parallaxX;
    const endX = left + width + 80;
    const isSunset = stageId === 'shibuya_skyrail';
    let idx = 0;
    for (let bx = startX; bx < endX; bx += 72) {
      const h = 110 + ((Math.abs(idx * 53 + 19) % 5) * 42);
      const bw = 54 + ((idx * 17) % 16);
      const by = GROUND_Y - 12 - h;
      ctx.fillStyle = isSunset ? '#2a1834' : '#0b122b';
      ctx.fillRect(bx, by, bw, h);
      // Crisp neon window strip accent
      ctx.fillStyle = isSunset
        ? idx % 2 === 0
          ? 'rgba(255, 170, 72, 0.32)'
          : 'rgba(255, 92, 128, 0.24)'
        : idx % 2 === 0
          ? 'rgba(0, 229, 255, 0.28)'
          : 'rgba(217, 70, 239, 0.24)';
      for (let wy = by + 12; wy < GROUND_Y - 26; wy += 18) {
        ctx.fillRect(bx + 8, wy, bw - 16, 4);
      }
      idx += 1;
    }
  }

  /** Distant storm flash behind the skyline: a sky-wide glow plus a jagged two-tone bolt. */
  private drawLightning(
    ctx: CanvasRenderingContext2D,
    skyColor: string,
    boltColor: string,
  ): void {
    const strobe = this.atmosphereFrame.lightning;
    if (strobe <= 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, this.glows.soft(skyColor), this.lightningBoltX, 60, 420, 250, strobe * 0.42);

    if (strobe > 0.2) {
      ctx.lineJoin = 'bevel';
      ctx.beginPath();
      let bx = this.lightningBoltX;
      let by = 4;
      ctx.moveTo(bx, by);
      for (let seg = 0; seg < 6; seg++) {
        const dir = ((this.lightningSeed >> seg) & 1) === 0 ? 1 : -1;
        bx += dir * (8 + ((seg * 7) % 11));
        by += 22 + (seg % 3) * 6;
        ctx.lineTo(Math.round(bx), Math.round(by));
      }
      ctx.strokeStyle = skyColor;
      ctx.globalAlpha = strobe * 0.3;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = boltColor;
      ctx.globalAlpha = strobe * 0.8;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawShibuyaBulletTrain(ctx: CanvasRenderingContext2D): void {
    if (!this.trainBeam.active) return;

    const bounds = this.getWorldBounds();
    ctx.save();
    // Clip cleanly to the mid-ground monorail corridor behind the railing (full ultrawide span)
    ctx.beginPath();
    ctx.rect(bounds.left, 266, bounds.width, 86);
    ctx.clip();

    const { x, y, dir, length } = this.trainBeam;

    ctx.globalCompositeOperation = 'lighter';

    // Drawn in beam space: x runs 0 at the nose to 1 at the tail, so the gradients are reusable
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(-dir * length, 1);

    // Wide electric-cyan atmospheric motion streak
    ctx.fillStyle = this.gradients.get('train-body', ctx, (c) => {
      const grad = c.createLinearGradient(0, 0, 1, 0);
      grad.addColorStop(0, 'rgba(235, 255, 255, 0.92)');
      grad.addColorStop(0.14, 'rgba(56, 232, 255, 0.72)');
      grad.addColorStop(0.55, 'rgba(0, 140, 255, 0.34)');
      grad.addColorStop(1, 'rgba(0, 80, 200, 0)');
      return grad;
    });
    ctx.fillRect(0, -15, 1, 30);

    // Crisp horizontal white-cyan window light bands (pixel-sharp)
    ctx.fillStyle = this.gradients.get('train-windows', ctx, (c) => {
      const grad = c.createLinearGradient(0, 0, 1, 0);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      grad.addColorStop(0.28, 'rgba(130, 245, 255, 0.65)');
      grad.addColorStop(1, 'rgba(0, 210, 255, 0)');
      return grad;
    });
    ctx.fillRect(0, -10, 0.92, 3);
    ctx.fillRect(0, -2, 0.92, 5);
    ctx.fillRect(0, 7, 0.92, 3);
    ctx.restore();

    // Piercing headlight flare at train nose
    drawGlow(ctx, this.glows.ramp('train-nose', TRAIN_NOSE_STOPS), x, y + 6, 48, 48, 1);
    ctx.restore();

    // Passing train light sweeping across the platform tiles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, this.glows.soft('#48d8ff'), x - dir * length * 0.4, 418, length * 0.62, 34, 0.24);
    ctx.restore();
  }

  private drawStageFloorReflection(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    baseAlpha: number,
  ): void {
    const bounds = this.getWorldBounds();
    ctx.save();
    const shimmer = baseAlpha + Math.sin(this.animTick * 0.05) * 0.025;
    ctx.globalAlpha = shimmer;
    ctx.fillStyle = this.stageFloorGradients[stageId];
    ctx.fillRect(bounds.left, 412, bounds.width, STAGE_HEIGHT - 384);
    ctx.restore();
  }

  private drawFloorRipples(
    ctx: CanvasRenderingContext2D,
    ringColor: string,
    splashColor: string,
  ): void {
    ctx.save();
    ctx.strokeStyle = ringColor;
    ctx.fillStyle = splashColor;
    ctx.lineWidth = 1;
    for (const r of this.ripples) {
      ctx.globalAlpha = clamp(r.alpha, 0, 1);
      ctx.beginPath();
      ctx.ellipse(
        Math.round(r.x),
        Math.round(r.y),
        r.radius * 1.9,
        r.radius * 0.46,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      // Tiny crisp pixel raindrop splash crown along GROUND_Y
      if (r.splashTimer > 0) {
        const lift = (6 - r.splashTimer) * 1.5;
        ctx.globalAlpha = (r.splashTimer / 6) * 0.55;
        ctx.fillRect(Math.round(r.x - 3 - lift * 0.4), Math.round(r.y - lift), 2, 2);
        ctx.fillRect(Math.round(r.x + 2 + lift * 0.4), Math.round(r.y - lift), 2, 2);
      }
    }
    ctx.restore();
  }

  /** Rain and drifting embers, split into a far half (behind fighters) and a near half (front). */
  private drawStageWeather(ctx: CanvasRenderingContext2D, stageId: StageId, near: boolean): void {
    switch (stageId) {
      case 'neon_rooftop':
        this.drawRain(ctx, '#afe4ff', near);
        break;
      case 'midnight_bamboo_shrine':
        this.drawRain(ctx, '#9bf5d7', near);
        break;
      case 'shibuya_skyrail':
        this.drawEmbers(ctx, null, '#ffe596', near);
        break;
      case 'ironclad_foundry':
        this.drawEmbers(ctx, '#ff8a2a', '#ffd166', near);
        break;
      case 'astral_observatory':
        this.drawEmbers(ctx, '#67e8f9', '#c084fc', near);
        break;
      case 'bangkok_neon_ring':
        this.drawEmbers(ctx, '#ffb020', '#ff4d6d', near);
        break;
      case 'crimson_citadel':
        this.drawEmbers(ctx, '#ff2a4b', '#ff7b54', near);
        break;
      case 'voltaic_turbine':
        this.drawEmbers(ctx, '#00f5d4', '#39ff14', near);
        break;
      case 'glacier_sanctum':
        this.drawEmbers(ctx, '#bae6fd', '#c084fc', near);
        break;
      case 'kyoto_night_market':
        this.drawRain(ctx, '#ffc285', near);
        break;
    }
  }

  private drawRain(ctx: CanvasRenderingContext2D, color: string, near: boolean): void {
    ctx.save();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = color;
    // Drop opacity cycles through four levels by index: the two faint levels are the far half.
    // One stroke per level replaces a stroke and a color string per drop.
    const first = near ? 2 : 0;
    for (let level = first; level < first + 2; level++) {
      ctx.globalAlpha = this.rain[level].alpha;
      ctx.beginPath();
      for (let i = level; i < this.rain.length; i += 4) {
        const r = this.rain[i];
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - 2.6, r.y + r.length);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Twinkling pixel embers. A null primary color uses each ember's own sunset tint. */
  private drawEmbers(
    ctx: CanvasRenderingContext2D,
    primaryColor: string | null,
    haloColor: string,
    near: boolean,
  ): void {
    ctx.save();
    for (let i = near ? 1 : 0; i < this.embers.length; i += 2) {
      const e = this.embers[i];
      const x = Math.round(e.x);
      const y = Math.round(e.y);
      // Never let this dip below zero: canvas ignores negative alpha and keeps the previous
      // ember's opacity, which made particles blink bright at the bottom of their twinkle.
      const twinkle =
        (0.45 + 0.42 * Math.sin(this.animTick * 0.11 + e.phase)) * (near ? foregroundAlpha(y) : 1);
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = primaryColor === null ? e.color : i % 3 === 0 ? haloColor : primaryColor;
      ctx.fillRect(x, y, e.size, e.size);
      if (e.size >= 3) {
        ctx.globalAlpha = twinkle * 0.28;
        ctx.fillStyle = haloColor;
        ctx.fillRect(x - 1, y - 1, e.size + 2, e.size + 2);
      }
    }
    ctx.restore();
  }

  /** Gathers every light affecting this frame: pooled flashes, projectiles, EX and super auras. */
  private collectFrameLights(
    state: GameState,
    superA: SuperAnimFrame | null,
    superB: SuperAnimFrame | null,
  ): void {
    const lights = this.frameLights;
    lights.clear();
    lights.pushPool(this.lightPool);

    let casting = 0;
    for (const proj of state.projectiles) {
      if (casting >= MAX_PROJECTILE_LIGHTS) break;
      if (!proj.active) continue;
      const spec = PROJECTILE_LIGHTS[proj.visualType];
      lights.push(proj.x, proj.y, spec.color, spec.radius, spec.intensity * projectileLightPulse(proj.age));
      casting += 1;
    }

    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i];
      const sf = i === 0 ? superA : superB;
      if (sf && sf.choreo) {
        lights.push(
          f.x + sf.worldOffsetX,
          f.y + sf.offsetY - 110,
          sf.choreo.palette.primary,
          330,
          0.25 + 0.45 * clamp(sf.aura, 0, 1),
        );
      } else if (this.isExMoveActive(f)) {
        lights.push(f.x, f.y - 104, '#ffcf3a', 210, 0.4 + 0.06 * Math.sin(this.animTick * 0.45));
      }
    }

    // Dynamic throw aura & slam impact lighting
    if (this.activeThrowAttackerIdx !== -1 && this.throwSample.active) {
      const attacker = state.fighters[this.activeThrowAttackerIdx];
      const s = this.throwSample;
      const pal = resolveThrowVfxPalette(attacker.fighterId, this.palettes[attacker.playerIndex]);
      const midX = (attacker.x + this.activeThrowVictimWorldX) * 0.5;
      const midY = Math.min(attacker.y, this.activeThrowVictimWorldY) - 96;
      const stageBoost = s.stage === 'slam' ? 1.25 : s.stage === 'apex' ? 1.12 : 1.0;
      lights.push(
        midX,
        midY,
        pal.primary,
        240 + 75 * s.vfxIntensity,
        (0.22 + 0.36 * s.vfxIntensity) * stageBoost,
      );
    }
    if (this.throwSlamResidual.active) {
      const res = this.throwSlamResidual;
      const pal = resolveThrowVfxPalette(res.fighterId, this.palettes[res.attackerIdx]);
      const fade = 1 - res.age / res.maxAge;
      lights.push(res.slamX, res.slamY - 36, pal.primary, 260, 0.56 * fade);
    }
  }

  private isExMoveActive(fighter: FighterState): boolean {
    if (fighter.state !== 'attack') return false;
    const id = this.getRawMoveId(fighter);
    return (
      id === 'exSpecial1' ||
      id === 'exSpecial2' ||
      id === 'exFollowup' ||
      Boolean(this.getActiveMoveDef(fighter)?.isEx)
    );
  }

  /** Colored light pools on the arena floor plus a faint wash on the air around each source. */
  private drawFloorLights(ctx: CanvasRenderingContext2D): void {
    const lights = this.frameLights;
    if (lights.count === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < lights.count; i++) {
      const l = lights.items[i];
      const pool = l.level * floorLightStrength(l.y, l.radius);
      // Wide ambient floor pool + tighter warm inner core for focused falloff
      drawGlow(ctx, this.glows.soft(l.color), l.x, GROUND_Y + 8, l.radius * 1.08, l.radius * 0.21, pool * 0.56);
      drawGlow(ctx, this.glows.hot(l.color), l.x, GROUND_Y + 6, l.radius * 0.52, l.radius * 0.1, pool * 0.36);
      drawGlow(ctx, this.glows.soft(l.color), l.x, l.y, l.radius, l.radius, l.level * 0.2);
    }
    ctx.restore();
  }

  private drawLightBloom(ctx: CanvasRenderingContext2D): void {
    const lights = this.frameLights;
    if (lights.count === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < lights.count; i++) {
      const l = lights.items[i];
      drawGlow(ctx, this.glows.hot(l.color), l.x, l.y, l.radius * 0.42, l.radius * 0.42, l.level * 0.22);
      drawGlow(ctx, this.glows.hot(l.color), l.x, l.y, l.radius * 0.2, l.radius * 0.2, l.level * 0.16);
    }
    ctx.restore();
  }

  /**
   * Relights a fighter sprite with the strongest nearby combat lights. Light is multiplied by the
   * sprite's own pixels and masked to its silhouette, so dark outlines stay dark and nothing
   * spills onto the background. Context must be at the fighter's sprite origin (feet anchor),
   * already scaled by `bodyScale`.
   */
  private drawFighterLighting(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    fighter: FighterState,
    originX: number,
    originY: number,
    bodyScale: number,
  ): void {
    const n = selectFighterLights(this.frameLights, fighter.x, fighter.y, this.fighterLightIdx);
    if (n === 0) return;

    const t = this.tintCtx;
    const size = SPRITE_FRAME_SIZE;
    t.globalCompositeOperation = 'source-over';
    t.globalAlpha = 1;
    t.fillStyle = '#000000';
    t.fillRect(0, 0, size, size);
    t.globalCompositeOperation = 'lighter';
    const screenPerTexel = SPRITE_SCALE * bodyScale;
    for (let k = 0; k < n; k++) {
      const l = this.frameLights.items[this.fighterLightIdx[k]];
      const r = (l.radius * 1.35) / screenPerTexel;
      const lx = ((l.x - originX) * fighter.facing) / screenPerTexel + ANCHOR_X / SPRITE_SCALE;
      const ly = (l.y - originY) / screenPerTexel + ANCHOR_Y / SPRITE_SCALE;
      const strength = fighterLightStrength(l, fighter.x, fighter.y);
      drawGlow(t, this.glows.hot(l.color), lx, ly, r, r, 0.35 + strength * 0.65);
    }

    const sx = this.safeFrameIndex(img, frameIndex) * size;
    t.globalAlpha = 1;
    t.globalCompositeOperation = 'multiply';
    t.drawImage(img, sx, 0, size, size, 0, 0, size, size);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(img, sx, 0, size, size, 0, 0, size, size);
    t.globalCompositeOperation = 'source-over';

    const best = this.frameLights.items[this.fighterLightIdx[0]];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(fighterLightStrength(best, fighter.x, fighter.y) * 1.1, 0, 0.85);
    ctx.drawImage(
      this.tintCanvas,
      0,
      0,
      size,
      size,
      -ANCHOR_X,
      -ANCHOR_Y,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
    ctx.restore();
  }

  /** Number of 128px frames in a loaded strip (1 when missing or unreadable). */
  private getSheetFrameCount(img: SpriteImage | null): number {
    if (!img) return 1;
    return Math.max(
      1,
      Math.floor((img.width || SPRITE_FRAME_SIZE) / SPRITE_FRAME_SIZE),
    );
  }

  /** Wrap any frame index into 0..frameCount-1 of the loaded strip. */
  private safeFrameIndex(img: SpriteImage, frameIndex: number): number {
    const count = this.getSheetFrameCount(img);
    const i = Number.isFinite(frameIndex) ? Math.floor(frameIndex) : 0;
    return ((i % count) + count) % count;
  }

  private resolveFighterPose(
    fighter: FighterState,
  ): { sheet: SpriteSheetKey; frameIndex: number; offsetY: number } {
    const pose = this.resolveRawFighterPose(fighter);
    const isConnectedThrowVictim =
      fighter.state === 'thrown' &&
      this.activeThrowVictimIdx === fighter.playerIndex &&
      this.throwSample.active;
    if (
      isConnectedThrowVictim &&
      (this.throwSample.victimRelY < -4 || Math.abs(this.throwSample.victimRotate) > 0.25)
    ) {
      // Skip foot-anchor shift while victim is lifted or inverted so spins never drift vertically
      return pose;
    }
    const isConnectedThrowAttacker =
      fighter.state === 'throwAttempt' &&
      fighter.throwGrabConnected &&
      this.activeThrowAttackerIdx === fighter.playerIndex &&
      this.throwSample.active;
    const effectiveGrounded = isConnectedThrowAttacker
      ? this.throwSample.attackerOffsetY >= -2 && Math.abs(this.throwSample.attackerRotate) < 0.2
      : fighter.grounded;
    const isKnockdownOrKo = fighter.state === 'knockdown' || fighter.state === 'ko';
    const footAdjust = getFootAnchorOffsetY(
      fighter.fighterId,
      pose.sheet,
      pose.frameIndex,
      effectiveGrounded,
      isKnockdownOrKo,
    );
    if (footAdjust !== 0) {
      return { sheet: pose.sheet, frameIndex: pose.frameIndex, offsetY: pose.offsetY + footAdjust };
    }
    return pose;
  }

  private resolveRawFighterPose(
    fighter: FighterState,
  ): { sheet: SpriteSheetKey; frameIndex: number; offsetY: number } {
    const def = this.getLook(fighter);
    const walkSheet = this.getSheet(fighter, 'walk');
    const walkFrames = walkSheet ? this.getSheetFrameCount(walkSheet) : undefined;

    if (this.isThrowSlamPoseHeld(fighter)) {
      return {
        sheet: this.throwSlamResidual.holdPoseSheet,
        frameIndex: this.throwSlamResidual.holdPoseFrame,
        offsetY: 0,
      };
    }

    switch (fighter.state) {
      case 'idle':
        return {
          sheet: 'idle',
          frameIndex: Math.floor(fighter.stateFrame / 9) % 4,
          offsetY: 0,
        };
      case 'walkForward':
        return {
          sheet: 'walk',
          frameIndex: walkFrameIndex('forward', fighter.stateFrame, def.walkForwardSpeed, walkFrames),
          offsetY: 0,
        };
      case 'walkBackward':
        return {
          sheet: 'walk',
          frameIndex: walkFrameIndex('backward', fighter.stateFrame, def.walkBackwardSpeed, walkFrames),
          offsetY: 0,
        };
      case 'dashForward':
        return {
          sheet: 'walk',
          frameIndex: dashForwardFrameIndex(fighter.stateFrame, walkFrames),
          offsetY: 0,
        };
      case 'dashBackward':
        return {
          sheet: 'walk',
          frameIndex: dashBackwardFrameIndex(walkFrames),
          offsetY: 0,
        };
      case 'parry':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'throwAttempt':
        if (
          fighter.throwGrabConnected &&
          this.activeThrowAttackerIdx === fighter.playerIndex &&
          this.throwSample.active
        ) {
          return {
            sheet: this.throwSample.attackerSheet,
            frameIndex: this.throwSample.attackerFrame,
            offsetY: 0,
          };
        }
        return { sheet: 'attacks', frameIndex: def.attackFrameMap?.heavy ?? 1, offsetY: 0 };
      case 'thrown':
        if (this.activeThrowVictimIdx === fighter.playerIndex && this.throwSample.active) {
          return {
            sheet: this.throwSample.victimSheet,
            frameIndex: this.throwSample.victimFrame,
            offsetY: 0,
          };
        }
        return { sheet: 'reactions', frameIndex: 1, offsetY: 0 };
      case 'wallBounce':
        return { sheet: 'reactions', frameIndex: 1, offsetY: 0 };
      case 'throwTech':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'crouch':
        return { sheet: 'attacks', frameIndex: def.attackFrameMap?.low ?? 3, offsetY: 2 };
      case 'jump':
        return { sheet: 'specials', frameIndex: 2, offsetY: 0 };
      case 'blockStand':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'blockCrouch':
        return { sheet: 'attacks', frameIndex: def.attackFrameMap?.low ?? 3, offsetY: 2 };
      case 'hitstun':
        return { sheet: 'reactions', frameIndex: 1, offsetY: 0 };
      case 'knockdown':
      case 'ko':
        return {
          sheet: 'reactions',
          frameIndex: fighter.grounded ? getGroundedKnockdownFrameIndex(fighter.fighterId) : 1,
          offsetY: fighter.grounded ? 6 : 0,
        };
      case 'victory': {
        const emote = sampleVictoryEmote(fighter.fighterId, fighter.stateFrame);
        return { sheet: emote.sheet, frameIndex: emote.frameIndex, offsetY: 0 };
      }
      case 'attack': {
        const rawMoveId = this.getRawMoveId(fighter);
        if (!rawMoveId) {
          return { sheet: 'idle', frameIndex: 0, offsetY: 0 };
        }
        const move = def.moves[rawMoveId as MoveId];
        if (!move) {
          // Safe fallback if a parallel move (e.g. crouchHeavy launcher) isn't present in def.moves
          if (rawMoveId === 'crouchHeavy') {
            return {
              sheet: fighter.moveFrame < 5 ? 'attacks' : 'specials',
              frameIndex: fighter.moveFrame < 5 ? (def.attackFrameMap?.low ?? 3) : 1,
              offsetY: fighter.moveFrame < 5 ? 2 : -4,
            };
          }
          return { sheet: 'attacks', frameIndex: def.attackFrameMap?.heavy ?? 1, offsetY: 0 };
        }
        // Choreographed multi-phase super poses for every fighter (superAnim.ts)
        const superFrame = this.getSuperFrame(fighter);
        if (superFrame) {
          return { sheet: superFrame.sheet, frameIndex: superFrame.frameIndex, offsetY: 0 };
        }

        // Kinetic Muay Thai multi-hit animations for RAJA (Cyclone Elbow & EX Barrage)
        if (fighter.fighterId === 'raja') {
          if (fighter.currentMove === 'special2' || fighter.currentMove === 'exSpecial2') {
            if (fighter.moveFrame < move.startup) {
              return { sheet: 'attacks', frameIndex: 0, offsetY: 0 };
            }
            if (fighter.moveFrame < 11) {
              return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
            }
            if (fighter.moveFrame < (fighter.currentMove === 'exSpecial2' ? 21 : 17)) {
              return { sheet: 'specials', frameIndex: 1, offsetY: 0 };
            }
            if (fighter.moveFrame < move.startup + move.active) {
              return { sheet: 'attacks', frameIndex: 2, offsetY: 0 };
            }
            return { sheet: 'attacks', frameIndex: 2, offsetY: 0 };
          }
        }

        // Signature A > A > Y ender poses, unique per fighter
        const chainFrame = getChainSpriteFrame(
          fighter.fighterId,
          move.id,
          readChainLink(fighter).tier,
          this.chainTiming(fighter, move),
        );
        if (chainFrame) {
          return { sheet: chainFrame.sheet, frameIndex: chainFrame.frameIndex, offsetY: 0 };
        }

        if (move.anim.windupFrame && fighter.moveFrame < Math.max(2, move.startup - 2)) {
          return {
            sheet: move.anim.windupFrame.sheet,
            frameIndex: move.anim.windupFrame.frameIndex,
            offsetY: 0,
          };
        }
        if (
          move.anim.recoveryFrame &&
          fighter.moveFrame >= move.startup + move.active + 4
        ) {
          return {
            sheet: move.anim.recoveryFrame.sheet,
            frameIndex: move.anim.recoveryFrame.frameIndex,
            offsetY: 0,
          };
        }
        return {
          sheet: move.anim.sheet,
          frameIndex: move.anim.frameIndex,
          offsetY: 0,
        };
      }
    }
  }

  private drawFighterShadowAndReflection(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    state: GameState,
    stageId: StageId,
  ): void {
    const rawMoveId = this.getRawMoveId(fighter);
    const activeMove = this.getActiveMoveDef(fighter);
    const proc = this.computeProceduralPoseTransform(fighter, activeMove, rawMoveId);
    const altitude = Math.max(0, GROUND_Y - (fighter.y + proc.offsetY));
    const victoryShadowFactor =
      fighter.state === 'victory'
        ? sampleVictoryEmote(fighter.fighterId, fighter.stateFrame).hideGroundShadowFactor
        : 1;
    // Dynamic ground shadow scaling with jump height, dash stretch, levitating emotes, and knockdown spread
    const heightScale = clamp(1 - altitude / 230, 0.34, 1) * victoryShadowFactor;
    const widthMult =
      fighter.state === 'knockdown' || fighter.state === 'ko'
        ? fighter.grounded
          ? 1.42
          : 0.92
        : fighter.state === 'dashForward' || fighter.state === 'dashBackward'
          ? 1.2
          : fighter.state === 'crouch' || fighter.state === 'blockCrouch'
            ? 1.14
            : clamp(Math.abs(proc.scaleX), 0.9, 1.14);
    const fx = Math.round(
      fighter.x + proc.offsetX * fighter.facing * (fighter.state === 'thrown' ? 1.0 : 0.6),
    );
    const def = this.getLook(fighter);
    const isExActive =
      Boolean(activeMove?.isEx) ||
      rawMoveId === 'exSpecial1' ||
      rawMoveId === 'exSpecial2' ||
      rawMoveId === 'exFollowup';
    const isSuperActive =
      (fighter.state === 'attack' && rawMoveId === 'super') ||
      (state.superFlashFrames > 0 && state.superFlashOwner === fighter.playerIndex);
    const hasFullMeter = fighter.superMeter >= MAX_SUPER_METER;
    const stageAtmo = getStageAtmosphereProfile(stageId);
    const bounds = this.getWorldBounds();

    // Grounded contact shadow: soft directional cast shadow + radial penumbra + crisp under-sole occlusion
    ctx.save();
    const shadowSprite = this.glows.contactShadow();
    const shadowShiftX = -stageAtmo.keyLightDirX * 14 * heightScale;
    if (stageAtmo.keyLightDirX !== 0) {
      drawGlow(
        ctx,
        shadowSprite,
        fx + shadowShiftX,
        GROUND_Y + 4,
        88 * heightScale * widthMult,
        17 * heightScale,
        0.54 * heightScale,
      );
    }
    drawGlow(
      ctx,
      shadowSprite,
      fx,
      GROUND_Y + 3,
      74 * heightScale * widthMult,
      15 * heightScale,
      0.78 * heightScale,
    );
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(2, 4, 12, ${(0.56 * heightScale).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      fx,
      GROUND_Y + 3,
      40 * heightScale * widthMult,
      7.5 * heightScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Subtle ambient stage-light ground bounce under the fighter when near floor
    if (altitude < 95 && state.superFlashFrames === 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = stageAtmo.groundBounceColor;
      ctx.globalAlpha = stageAtmo.groundBounceAlpha * heightScale;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 4,
        66 * heightScale * widthMult,
        12 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    // Subtle 24K golden ground ring shimmer under feet for Tier 10 fighters
    const fighterPalette = this.palettes[fighter.playerIndex];
    const visualTier = getPaletteVisualTier(fighterPalette);
    if (visualTier === 10 && altitude < 110 && victoryShadowFactor > 0.25) {
      const shimmerPulse = 0.26 + Math.sin(this.animTick * 0.14) * 0.1;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#ffd84d';
      ctx.globalAlpha = shimmerPulse * heightScale;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        66 * heightScale * widthMult,
        13 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      ctx.strokeStyle = '#fff3b0';
      ctx.globalAlpha = shimmerPulse * 0.85 * heightScale;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -this.animTick * 0.65;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        52 * heightScale * widthMult,
        10 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crisp additive ground ring glow:
    // - Active EX / Super bursts: full brightness dual ring
    // - Idle hasFullMeter: softer dashed energy segments hugging the contact shadow, hidden on ko/victory
    const isEndPose = fighter.state === 'ko' || fighter.state === 'victory';
    if (isExActive || isSuperActive) {
      const pulse = 0.48 + Math.sin(this.animTick * 0.25) * 0.18;
      const ringColor = isExActive ? '#ffd700' : def.accentColor;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = ringColor;
      ctx.globalAlpha = pulse * heightScale;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        74 * heightScale * widthMult,
        15 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      ctx.strokeStyle = isExActive ? '#fff7b2' : def.secondaryColor;
      ctx.globalAlpha = pulse * 0.65 * heightScale;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        58 * heightScale * widthMult,
        11 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    } else if (hasFullMeter && !isEndPose && victoryShadowFactor > 0.25) {
      const pulse = (0.44 + Math.sin(this.animTick * 0.2) * 0.14) * 0.55;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = def.accentColor;
      ctx.globalAlpha = pulse * heightScale;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -this.animTick * 0.7;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        62 * heightScale * widthMult,
        12 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      ctx.strokeStyle = def.secondaryColor;
      ctx.globalAlpha = pulse * 0.72 * heightScale;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = this.animTick * 0.5;
      ctx.beginPath();
      ctx.ellipse(
        fx,
        GROUND_Y + 3,
        50 * heightScale * widthMult,
        9.5 * heightScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Stage-tinted mirrored floor sprite reflection (clipped strictly below GROUND_Y across full ultrawide viewport).
    // Skip when heavily tilted/inverted (Math.abs(proc.rotate) > 0.55) so lifted victims never cast upside-down reflections.
    if (state.superFlashFrames === 0 && altitude < 140 && Math.abs(proc.rotate) <= 0.55) {
      const pose = this.resolveFighterPose(fighter);
      const sheetImg = this.getSheet(fighter, pose.sheet);
      if (sheetImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          bounds.left,
          GROUND_Y + 1,
          bounds.width,
          STAGE_HEIGHT - GROUND_Y + STAGE_DRAW_PAD,
        );
        ctx.clip();

        ctx.translate(fx, GROUND_Y + 2 + altitude * 0.35);
        ctx.scale(fighter.facing * proc.scaleX, -0.42 * proc.scaleY);
        this.applyBodyScale(ctx, fighter.fighterId, pose.sheet, pose.frameIndex);
        ctx.globalAlpha = Math.max(0.03, stageAtmo.reflectionBaseAlpha * heightScale);
        ctx.imageSmoothingEnabled = false;
        const tintedRef = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          stageAtmo.reflectionTint,
          stageAtmo.reflectionTintAlpha,
        );
        // Apply cached vertical fade-out gradient so reflected silhouettes dissolve naturally into the floor
        const t = this.tintCtx;
        t.globalCompositeOperation = 'destination-in';
        t.globalAlpha = 1;
        t.fillStyle = this.gradients.get('tint:reflection-fade', t, (c) => {
          const grad = c.createLinearGradient(0, 32, 0, 114);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.28)');
          grad.addColorStop(0.76, 'rgba(255, 255, 255, 0.72)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0.96)');
          return grad;
        });
        t.fillRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
        t.globalCompositeOperation = 'source-over';

        const wetness = STAGE_SCENES[stageId].wetness;
        if (wetness >= 0.75 && !this.atmosphereFrame.calm) {
          // 4 horizontal ripple slices on wet stages for subtle water-surface shimmer
          const sliceSrcH = 24;
          const sliceDstH = sliceSrcH * SPRITE_SCALE;
          for (let s = 0; s < 4; s++) {
            const sy = 32 + s * sliceSrcH;
            const dy = -ANCHOR_Y + sy * SPRITE_SCALE;
            const rippleShift = Math.round(
              Math.sin(this.animTick * 0.1 + s * 1.65 + fighter.playerIndex * 2.1) * (1.2 + (3 - s) * 0.35),
            );
            ctx.drawImage(
              tintedRef,
              0,
              sy,
              SPRITE_FRAME_SIZE,
              sliceSrcH,
              -ANCHOR_X + rippleShift,
              dy,
              SPRITE_DRAW_SIZE,
              sliceDstH,
            );
          }
        } else {
          ctx.drawImage(
            tintedRef,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X,
            -ANCHOR_Y,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
        }
        ctx.restore();
      }
    }
  }

  /**
   * Scales the context so the given frame draws at the fighter's idle body size. Call it last,
   * with the origin on the foot anchor. It pivots on the sole edge, so planted feet do not move.
   */
  private applyBodyScale(
    ctx: CanvasRenderingContext2D,
    fighterId: FighterId,
    sheet: SpriteSheetKey,
    frameIndex: number,
    pixelScale = SPRITE_SCALE,
  ): number {
    const scale = getSpriteBodyScale(fighterId, sheet, frameIndex);
    if (scale !== 1) {
      ctx.translate(0, bodyScaleOffsetY(scale, pixelScale));
      ctx.scale(scale, scale);
    }
    return scale;
  }

  private createTintedFrame(
    img: SpriteImage,
    frameIndex: number,
    tintColor: string,
    tintAlpha: number,
  ): HTMLCanvasElement {
    const t = this.tintCtx;
    t.globalCompositeOperation = 'source-over';
    t.globalAlpha = 1;
    t.clearRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    t.imageSmoothingEnabled = false;
    t.drawImage(
      img,
      this.safeFrameIndex(img, frameIndex) * SPRITE_FRAME_SIZE,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
    );
    t.globalCompositeOperation = 'source-atop';
    t.fillStyle = tintColor;
    t.globalAlpha = tintAlpha;
    t.fillRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    t.globalCompositeOperation = 'source-over';
    t.globalAlpha = 1;
    return this.tintCanvas;
  }

  private drawStateAfterimage(
    ctx: CanvasRenderingContext2D,
    ghost: AfterimageGhost,
    state: GameState,
  ): void {
    // Ghosts do not record their owner; in a mirror match the facing tells the two apart.
    const [f0, f1] = state.fighters;
    const isP1 =
      f0.fighterId === f1.fighterId ? ghost.facing === f0.facing : ghost.fighterId === f0.fighterId;
    const owner = isP1 ? f0 : f1;
    const sheetImg = this.getSheet(owner, ghost.sheet);
    if (!sheetImg || ghost.alpha <= 0.03) return;

    // Dual-tone kinetic echoes: leading ghost in secondaryColor, trailing ghost in accentColor
    const steppedAlpha = Math.ceil(clamp(ghost.alpha, 0, 0.8) * 4) / 4;
    const ownerPalette = this.palettes[owner.playerIndex];
    const ownerLook = this.getLook(owner);
    const isLeading = ghost.alpha >= 0.35;
    const baseDualTone = isLeading ? ownerLook.secondaryColor : ownerLook.accentColor;
    const isLuminous =
      ghost.color === '#ffd700' ||
      ghost.color === '#00f5ff' ||
      Boolean(owner.isBurstDash) ||
      (owner.state === 'attack' &&
        (owner.currentMove === 'super' ||
          owner.currentMove === 'exSpecial1' ||
          owner.currentMove === 'exSpecial2' ||
          owner.currentMove === 'exFollowup'));
    const ghostTint =
      isLuminous && (ghost.color === '#ffd700' || ghost.color === '#00f5ff')
        ? ghost.color
        : resolveMasteryTrailColor(
            ownerPalette,
            ownerLook.accentColor,
            ownerLook.secondaryColor,
            baseDualTone,
            Math.round(ghost.x + ghost.y) + this.animTick,
          );
    // Translucent 0.52..0.66 tint preserves internal pixel shading instead of muddy solid clones
    const ageProxy = clamp(1 - ghost.alpha / 0.72, 0, 1);
    const tintAlpha = 0.52 + ageProxy * 0.14;
    const tinted = this.createTintedFrame(sheetImg, ghost.frameIndex, ghostTint, tintAlpha);
    ctx.save();
    ctx.translate(Math.round(ghost.x), Math.round(ghost.y));
    // Subtle echo-only horizontal velocity smear stretch (1.05x) — never applied to the live fighter
    ctx.scale(ghost.facing * (isLuminous ? 1.07 : 1.05), 1);
    this.applyBodyScale(ctx, owner.fighterId, ghost.sheet, ghost.frameIndex);
    ctx.imageSmoothingEnabled = false;
    if (isLuminous) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = steppedAlpha * 0.62;
    } else {
      ctx.globalAlpha = steppedAlpha * 0.68;
    }
    ctx.drawImage(
      tinted,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -ANCHOR_X,
      -ANCHOR_Y,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
    ctx.restore();
  }

  private drawAfterimage(ctx: CanvasRenderingContext2D, entry: AfterimageEntry): void {
    const sheetImg = this.getSheetFor(entry.fighterId, entry.sheet, this.palettes[entry.owner]);
    if (!sheetImg) return;
    const progress = clamp(entry.age / Math.max(1, entry.maxAge), 0, 1);
    const rawAlpha = entry.alpha * (1 - progress);
    if (rawAlpha <= 0.04) return;

    // Dual-tone kinetic echoes: leading ghost in secondaryColor (entry.color), trailing ghost shifts to accentColor (entry.trailColor)
    const steppedAlpha = Math.max(0.12, Math.ceil(rawAlpha * 4) / 4) * 0.76;
    const activeColor = progress < 0.45 ? entry.color : entry.trailColor;
    // Translucent 0.52..0.68 body tint keeps sprite interior legible & crisp
    const tintAlpha = 0.52 + progress * 0.16;
    const tinted = this.createTintedFrame(sheetImg, entry.frameIndex, activeColor, tintAlpha);
    // Subtle horizontal velocity smear stretch strictly on echoes (1.04..1.08), never on the live fighter
    const echoStretchX = clamp(entry.speedStretch || 1.04, 1.0, 1.08);
    ctx.save();
    ctx.translate(Math.round(entry.x), Math.round(entry.y + entry.offsetY));
    ctx.scale(entry.facing, 1);
    if (entry.rotate !== 0) {
      ctx.rotate(entry.rotate);
    }
    if (entry.skewX !== 0) {
      ctx.transform(1, 0, entry.skewX, 1, 0, 0);
    }
    const drawScaleX = entry.scaleX * echoStretchX;
    if (drawScaleX !== 1 || entry.scaleY !== 1) {
      ctx.scale(drawScaleX, entry.scaleY);
    }
    this.applyBodyScale(ctx, entry.fighterId, entry.sheet, entry.frameIndex);
    ctx.imageSmoothingEnabled = false;
    if (entry.isLuminous) {
      // Luminous additive pass on EX / burst-dash / super echoes for clean neon speed trails
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = steppedAlpha * 0.72;
    } else {
      ctx.globalAlpha = steppedAlpha;
    }
    ctx.drawImage(
      tinted,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -ANCHOR_X,
      -ANCHOR_Y,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
    ctx.restore();
  }

  private drawAuraSparks(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.auraSparks) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      if (p.shape === 'diamond') {
        this.drawPixelDiamondGlint(ctx, px, py, p.size, p.color, '#fffbe0', alpha * 0.92);
      } else {
        ctx.globalAlpha = alpha * 0.88;
        ctx.fillStyle = p.color;
        ctx.fillRect(px, py, p.size, p.size * 2);
      }
    }
    ctx.restore();
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    state: GameState,
    mirrorMatch: boolean,
    stageId: StageId = this.resolveStageId(state),
  ): void {
    const pose = this.resolveFighterPose(fighter);
    const sheetImg = this.getSheet(fighter, pose.sheet);
    const def = this.getLook(fighter);
    const rawMoveId = this.getRawMoveId(fighter);
    const activeMove = this.getActiveMoveDef(fighter);
    const proc = this.computeProceduralPoseTransform(fighter, activeMove, rawMoveId);

    // Strength-scaled hitstop recoil micro-shake (punchier on defender, subtle tactile jolt on attacker)
    const isHitstopDefender =
      state.hitstopFrames > 0 &&
      (fighter.state === 'hitstun' ||
        fighter.state === 'wallBounce' ||
        fighter.state === 'blockStand' ||
        fighter.state === 'blockCrouch' ||
        fighter.state === 'knockdown');
    const isHitstopAttacker =
      state.hitstopFrames > 0 && fighter.state === 'attack' && state.superFlashFrames === 0;
    const shakeSettingMult = getScreenShakeMultiplier(this.screenShakeSetting);
    const hitShake =
      shakeSettingMult <= 0
        ? NO_SHAKE
        : isHitstopDefender
          ? computeHitstopShake(
              state.hitstopFrames,
              this.hitstopPeakFrames,
              this.animTick,
              fighter.state === 'blockStand' || fighter.state === 'blockCrouch'
                ? 'light'
                : this.lastHitStrength,
              'defender',
            )
          : isHitstopAttacker
            ? computeHitstopShake(
                state.hitstopFrames,
                this.hitstopPeakFrames,
                this.animTick,
                activeMove?.strength ?? this.lastHitStrength,
                'attacker',
              )
            : NO_SHAKE;

    const drawX = Math.round(fighter.x) + Math.round(hitShake.x * shakeSettingMult);
    const drawY = Math.round(fighter.y) + pose.offsetY + Math.round(hitShake.y * shakeSettingMult);

    ctx.save();
    ctx.translate(drawX, drawY);

    const isExActive =
      Boolean(activeMove?.isEx) ||
      rawMoveId === 'exSpecial1' ||
      rawMoveId === 'exSpecial2' ||
      rawMoveId === 'exFollowup';
    const isSuperActive =
      (fighter.state === 'attack' && rawMoveId === 'super') ||
      (state.superFlashFrames > 0 && state.superFlashOwner === fighter.playerIndex);
    const hasFullMeter = fighter.superMeter >= MAX_SUPER_METER;
    const fighterPalette = this.palettes[fighter.playerIndex];
    const visualTier = getPaletteVisualTier(fighterPalette);

    // Tier 5 (Apex) & Tier 10 (24K Gold) mastery back aura behind fighter (crisp, zero shadowBlur)
    if (visualTier >= 5 && fighter.state !== 'ko') {
      const masteryAtten = isExActive || isSuperActive ? 0.52 : 1;
      this.drawMasteryBackAura(
        ctx,
        fighterPalette,
        def.accentColor,
        def.secondaryColor,
        0,
        -106,
        104,
        this.animTick,
        masteryAtten,
      );
    }

    // Additive EX golden energy halo or Super aura halo behind fighter (crisp, zero shadowBlur)
    if (isExActive) {
      const auraPulse = 1 + Math.sin(this.animTick * 0.45) * 0.12;
      const rad = 108 * auraPulse;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, this.glows.ramp('ex-aura', EX_AURA_STOPS), 0, -104, rad, rad, 1);
      ctx.restore();
    } else if (isSuperActive || hasFullMeter) {
      const auraPulse = 1 + Math.sin(this.animTick * 0.28) * 0.1;
      const rad = isSuperActive ? 118 * auraPulse : 84 * auraPulse;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, this.getMeterAura(def.accentColor, isSuperActive), 0, -108, rad, rad, 1);
      ctx.restore();
    }

    // Wakeup / backdash invincibility blink
    if (fighter.invincibleFrames > 0 && this.animTick % 4 < 2) {
      ctx.globalAlpha = 0.72;
    }

    const chainLink = readChainLink(fighter);
    const superFrame = this.getSuperFrame(fighter);
    const superImpactHeat =
      superFrame && this.superImpactTimer[fighter.playerIndex] > 0
        ? this.superImpactTimer[fighter.playerIndex] / Math.max(1, this.superImpactDuration[fighter.playerIndex])
        : 0;

    const victorySample =
      fighter.state === 'victory'
        ? sampleVictoryEmote(fighter.fighterId, fighter.stateFrame)
        : null;

    ctx.save();
    ctx.scale(fighter.facing, 1);
    // Fighter-specific victory celebration back-layer VFX (grounded anchor, behind sprite)
    if (victorySample) {
      drawVictoryEmoteVfx(ctx, fighter.fighterId, fighter.stateFrame, 'back', victorySample);
    }
    // Choreographed super afterimage ghosts (articulated earlier poses trailing the body)
    if (superFrame && superFrame.ghostCount > 0) {
      this.drawSuperGhosts(ctx, fighter, superFrame, proc);
    }
    // Choreographed throw motion afterimages for the throwing fighter
    if (
      this.activeThrowAttackerIdx === fighter.playerIndex &&
      this.throwSample.active &&
      this.throwSample.ghostCount > 0
    ) {
      this.drawThrowGhosts(ctx, fighter, this.throwSample, proc);
    }
    // Apply dynamic procedural pose easing (anticipation pullback, lunge snap, squash/stretch, dash lean, hit recoil tilt)
    if (proc.offsetX !== 0 || proc.offsetY !== 0) {
      ctx.translate(Math.round(proc.offsetX), Math.round(proc.offsetY));
    }
    if (proc.rotate !== 0) {
      const pivotY = proc.pivotY ?? 0;
      if (pivotY !== 0) {
        ctx.translate(0, pivotY);
        ctx.rotate(proc.rotate);
        ctx.translate(0, -pivotY);
      } else {
        ctx.rotate(proc.rotate);
      }
    }
    if (proc.skewX !== 0) {
      ctx.transform(1, 0, proc.skewX, 1, 0, 0);
    }
    if (proc.scaleX !== 1 || proc.scaleY !== 1) {
      ctx.scale(proc.scaleX, proc.scaleY);
    }
    ctx.imageSmoothingEnabled = false;

    if (sheetImg) {
      // Body scale covers the sprite, its rims and its tints. Shields and smears keep their own size.
      ctx.save();
      const blinkAlpha =
        fighter.fighterId === 'nyx' && fighter.state === 'attack' && activeMove
          ? sampleBlinkAlpha(activeMove, fighter.moveFrame)
          : 1;
      ctx.globalAlpha *= blinkAlpha;
      const bodyScale = this.applyBodyScale(ctx, fighter.fighterId, pose.sheet, pose.frameIndex);

      const isBlocking =
        fighter.state === 'blockStand' || fighter.state === 'blockCrouch';
      const isParrying = fighter.state === 'parry';
      const isHitState =
        fighter.state === 'hitstun' ||
        fighter.state === 'knockdown' ||
        fighter.state === 'wallBounce' ||
        fighter.state === 'ko';
      const reducedFlashes = this.isReducedFlashes();
      const isPeakHitFlash =
        !reducedFlashes &&
        isHitState &&
        (this.hitFlashPeakFrames[fighter.playerIndex] > 0 || fighter.flashTimer >= 7);
      const isWarmHitFlash = isHitState && fighter.flashTimer > 0 && !isPeakHitFlash;

      // Crisp 1-texel dark separation contour behind the fighter (cached per frame, zero scale impact)
      if (blinkAlpha >= 1) {
        this.drawFighterContour(ctx, sheetImg, fighter, fighterPalette, pose.sheet, pose.frameIndex);
      }

      // Super energy rim: palette-colored silhouette outline pulsing with the aura
      if (blinkAlpha < 1) {
        // No outline while she fades through a blink: it would show as a solid ghost
      } else if (superFrame && superFrame.choreo) {
        this.drawSuperEnergyRim(ctx, sheetImg, pose.frameIndex, superFrame);
      } else if (isExActive) {
        // Crisp additive glowing gold pixel outline behind fighter during EX specials
        const goldSilhouette = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#ffd700',
          1.0,
        );
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.72 + Math.sin(this.animTick * 0.6) * 0.16;
        for (const [ox, oy] of EX_RIM_OFFSETS) {
          ctx.drawImage(
            goldSilhouette,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X + ox,
            -ANCHOR_Y + oy,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
        }
        ctx.restore();
      } else if (fighter.state === 'parry') {
        // Crisp additive cyan parry rim outline
        const parryRim = this.createTintedFrame(sheetImg, pose.frameIndex, '#00f5ff', 1.0);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.72;
        for (const [ox, oy] of PARRY_RIM_OFFSETS) {
          ctx.drawImage(
            parryRim,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X + ox,
            -ANCHOR_Y + oy,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
        }
        ctx.restore();
      } else if (chainLink.isChained && activeMove) {
        this.drawChainRim(ctx, sheetImg, pose.frameIndex, fighter, activeMove, chainLink);
      } else if (visualTier >= 3) {
        const meterBoost = hasFullMeter && state.phase === 'fighting' ? 0.08 : 0;
        this.drawMasteryRim(
          ctx,
          sheetImg,
          pose.frameIndex,
          fighterPalette,
          def.accentColor,
          def.secondaryColor,
          this.animTick,
          ANCHOR_X,
          ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_SCALE,
          meterBoost,
        );
      } else if (hasFullMeter && state.phase === 'fighting') {
        // Subtle pulsing Super-Ready silhouette rim (readable on mobile without visual noise)
        const readyRim = this.createTintedFrame(sheetImg, pose.frameIndex, def.accentColor, 1.0);
        const pulseAlpha = 0.24 + 0.14 * Math.sin(this.animTick * 0.22);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = pulseAlpha;
        ctx.drawImage(
          readyRim,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X - 2,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
        ctx.drawImage(
          readyRim,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X + 2,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
        ctx.drawImage(
          readyRim,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y - 2,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
        ctx.restore();
      }

      if (isParrying) {
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#5cf4ff',
          0.62,
        );
        ctx.drawImage(
          tinted,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else if (isPeakHitFlash) {
        // 2-stage anime impact flash: optional ±3px cyan/crimson chromatic peek on heavy+ hits,
        // crisp 1px outer impact contour, and 0.78 hot-tinted sprite preserving internal pixel detail.
        const lite = this.isLiteQuality();
        if (
          !lite &&
          this.hitFlashPeakFrames[fighter.playerIndex] > 0 &&
          (this.lastHitStrength !== 'light' || this.lastImpactIsCounter)
        ) {
          const cyanGhost = this.createTintedFrame(sheetImg, pose.frameIndex, '#00f0ff', 0.72);
          ctx.save();
          ctx.globalAlpha *= 0.42;
          ctx.drawImage(
            cyanGhost,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X - 3,
            -ANCHOR_Y,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
          const crimsonGhost = this.createTintedFrame(sheetImg, pose.frameIndex, '#ff2a55', 0.72);
          ctx.drawImage(
            crimsonGhost,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X + 3,
            -ANCHOR_Y,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
          ctx.restore();
        }

        const hotFlash = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#fff6e5',
          0.78,
        );

        // Crisp 1-texel white/accent outer impact contour around the struck silhouette
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha *= lite ? 0.45 : 0.62;
        for (const [ox, oy] of EX_RIM_OFFSETS) {
          ctx.drawImage(
            hotFlash,
            0,
            0,
            SPRITE_FRAME_SIZE,
            SPRITE_FRAME_SIZE,
            -ANCHOR_X + ox,
            -ANCHOR_Y + oy,
            SPRITE_DRAW_SIZE,
            SPRITE_DRAW_SIZE,
          );
        }
        ctx.restore();

        ctx.drawImage(
          hotFlash,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else if (isWarmHitFlash) {
        // Stage 2 recoil tint: warm amber-crimson decaying smoothly across frames 2..4
        const recoilDecay = clamp(fighter.flashTimer / 6, 0.28, 1);
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#ff6838',
          (reducedFlashes ? 0.25 : 0.38) * recoilDecay,
        );
        ctx.drawImage(
          tinted,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else if (isExActive) {
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#ffe066',
          0.26 + Math.sin(this.animTick * 0.5) * 0.08,
        );
        ctx.drawImage(
          tinted,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else if (isBlocking) {
        const shimmerAlpha =
          fighter.flashTimer > 0
            ? 0.55
            : 0.26 + Math.sin(this.animTick * 0.4) * 0.08;
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#4de8ff',
          shimmerAlpha,
        );
        ctx.drawImage(
          tinted,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else if (
        mirrorMatch &&
        fighter.playerIndex === 1 &&
        this.palettes[0] === this.palettes[1]
      ) {
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#39c2ff',
          0.22,
        );
        ctx.drawImage(
          tinted,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      } else {
        ctx.drawImage(
          sheetImg,
          this.safeFrameIndex(sheetImg, pose.frameIndex) * SPRITE_FRAME_SIZE,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      }

      // Tier 10 (24K Gold) periodic diagonal shimmer sheen inside the exact same applyBodyScale transform
      if (visualTier === 10 && !isPeakHitFlash) {
        this.drawGoldSheenOverlay(
          ctx,
          sheetImg,
          pose.frameIndex,
          this.animTick,
          ANCHOR_X,
          ANCHOR_Y,
          SPRITE_DRAW_SIZE,
        );
      }

      // Colored light cast by nearby projectiles, impacts, EX moves and supers
      if (!isPeakHitFlash) {
        if (blinkAlpha >= 1 && state.superFlashFrames === 0) {
          const stageAtmo = getStageAtmosphereProfile(stageId);
          this.drawFighterStageRim(
            ctx,
            sheetImg,
            fighter,
            fighterPalette,
            pose.sheet,
            pose.frameIndex,
            stageAtmo,
            visualTier,
          );
          const fighterAltitude = Math.max(0, GROUND_Y - (fighter.y + proc.offsetY));
          this.drawFighterFloorBounce(
            ctx,
            sheetImg,
            fighter,
            fighterPalette,
            pose.sheet,
            pose.frameIndex,
            stageAtmo,
            fighterAltitude,
            visualTier,
          );
        }
        this.drawFighterLighting(ctx, sheetImg, pose.frameIndex, fighter, drawX, drawY, bodyScale);
      }

      // White-hot body flash on super impact frames
      if (superImpactHeat > 0 && superFrame && superFrame.choreo) {
        const hot = this.createTintedFrame(sheetImg, pose.frameIndex, superFrame.choreo.palette.hot, 0.9);
        ctx.save();
        ctx.globalAlpha = 0.85 * superImpactHeat;
        ctx.drawImage(
          hot,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
        ctx.restore();
      }

      ctx.restore();

      // Subtle grab-reach glint arc during unconnected throwAttempt active frames
      if (
        fighter.state === 'throwAttempt' &&
        !fighter.throwGrabConnected &&
        state.superFlashFrames === 0
      ) {
        const throwMove = def.moves.throw;
        const mf = fighter.moveFrame;
        if (mf >= throwMove.startup && mf < throwMove.startup + throwMove.active) {
          const p = clamp((mf - throwMove.startup) / Math.max(1, throwMove.active), 0, 1);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.65 * (1 - p * 0.45);
          ctx.strokeStyle = def.accentColor;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(54, -92, 16 + p * 12, -0.85, 0.85);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(58, -92, 10 + p * 8, -0.65, 0.65);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Guard hexagonal energy shield in front of blocking fighter
      if (isBlocking) {
        this.drawGuardBarrier(
          ctx,
          fighter.state === 'blockCrouch',
          fighter.flashTimer > 0,
        );
      }

      // Fighter-specific anime smear arcs & weapon trails on every attack active frame (ZERO shadowBlur)
      // (Supers use their bespoke choreographed VFX layers instead.)
      if (
        fighter.state === 'attack' &&
        rawMoveId &&
        rawMoveId !== 'super' &&
        // Finishers are drawn by their own larger chain arc
        !chainLink.isFinisher &&
        state.superFlashFrames === 0
      ) {
        if (fighter.fighterId === 'nyx' && activeMove?.category === 'special') {
          this.drawNyxStarblade(ctx, fighter, activeMove);
        } else {
          this.drawFighterAttackSmear(ctx, fighter, activeMove, rawMoveId, isExActive);
        }
      }

      // Kage Crescent Dive Kick emerald/gold kinetic slash arc trail (zero shadowBlur)
      if (
        fighter.fighterId === 'kage' &&
        fighter.state === 'attack' &&
        (rawMoveId === 'special2' || rawMoveId === 'exSpecial2') &&
        fighter.moveFrame >= 6 &&
        fighter.moveFrame <= 23
      ) {
        this.drawKageDiveKickTrail(
          ctx,
          rawMoveId === 'exSpecial2',
          fighter.moveFrame,
        );
      }

      // Raja golden Tiger Knee flame arc (zero shadowBlur)
      if (
        fighter.fighterId === 'raja' &&
        fighter.state === 'attack' &&
        (rawMoveId === 'special1' || rawMoveId === 'exSpecial1')
      ) {
        this.drawRajaFlameAuraAndKneeBurst(ctx, fighter);
      }

      // Kurogane Iaijutsu sheath glint & blazing dimension slash trail (zero shadowBlur)
      if (
        fighter.fighterId === 'kurogane' &&
        fighter.state === 'attack' &&
        (rawMoveId === 'special2' || rawMoveId === 'exSpecial2')
      ) {
        this.drawKuroganeIaijutsuTrail(
          ctx,
          rawMoveId === 'exSpecial2',
          fighter.moveFrame,
        );
      }
    } else {
      // Clean fallback silhouette if sprite hasn't loaded yet
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-34, -144, 68, 144);
    }

    ctx.restore();

    // Fighter-specific victory celebration front-layer VFX (facing-aligned, in front of sprite)
    if (victorySample) {
      ctx.save();
      ctx.scale(fighter.facing, 1);
      drawVictoryEmoteVfx(ctx, fighter.fighterId, fighter.stateFrame, 'front', victorySample);
      ctx.restore();
    }

    // Crisp foreground 4-point pixel diamond glints for Tier 10 (24K Gold) mastery
    if (visualTier === 10 && fighter.state !== 'ko') {
      this.drawMasteryForegroundGlints(ctx, 0, -108, 62, 82, this.animTick + fighter.playerIndex * 31);
    }

    // Small P1 / P2 skewed arcade pill indicator with downward chevron in mirror matches
    if (mirrorMatch && state.phase === 'fighting') {
      const tagColor = fighter.playerIndex === 0 ? '#ff4466' : '#00e5ff';
      const tag = fighter.playerIndex === 0 ? 'P1' : 'P2';
      const pillY = -244;
      ctx.save();
      ctx.translate(0, pillY);
      // Downward pointer chevron beneath pill
      ctx.fillStyle = '#050711';
      ctx.beginPath();
      ctx.moveTo(-6, 9);
      ctx.lineTo(6, 9);
      ctx.lineTo(0, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = tagColor;
      ctx.beginPath();
      ctx.moveTo(-4, 9);
      ctx.lineTo(4, 9);
      ctx.lineTo(0, 14);
      ctx.closePath();
      ctx.fill();
      // Skewed dark obsidian pill with crisp colored frame
      ctx.save();
      ctx.transform(1, 0, -0.18, 1, 0, 0);
      ctx.fillStyle = 'rgba(5, 7, 17, 0.9)';
      ctx.fillRect(-16, -9, 32, 18);
      ctx.strokeStyle = tagColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-16, -9, 32, 18);
      ctx.restore();
      ctx.font = 'bold italic 12px Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = tagColor;
      ctx.fillText(tag, 0, 1);
      ctx.restore();
    }

    ctx.restore();
  }

  /** Acquires or recycles an offscreen canvas from a bounded LRU cache (zero steady-state allocations). */
  private acquireCachedCanvas(
    cache: Map<string, HTMLCanvasElement>,
    maxSize: number,
    size: number,
  ): HTMLCanvasElement {
    if (cache.size >= maxSize) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        const recycled = cache.get(oldestKey)!;
        cache.delete(oldestKey);
        if (recycled.width !== size || recycled.height !== size) {
          recycled.width = size;
          recycled.height = size;
        }
        return recycled;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  /** Builds or fetches a cached 1-texel hollow dark obsidian contour for a sprite frame. */
  private getContourFrame(
    img: SpriteImage,
    fighterId: FighterId,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
  ): HTMLCanvasElement | null {
    const safeFrame = this.safeFrameIndex(img, frameIndex);
    const key = `${fighterId}:${palette}:${sheet}:${safeFrame}`;
    const hit = this.contourCache.get(key);
    if (hit) {
      this.contourCache.delete(key);
      this.contourCache.set(key, hit);
      return hit;
    }
    const canvas = this.acquireCachedCanvas(this.contourCache, MAX_CONTOUR_CACHE, CONTOUR_FRAME_SIZE);
    const c = canvas.getContext('2d');
    if (!c) return null;
    const sx = safeFrame * SPRITE_FRAME_SIZE;
    c.imageSmoothingEnabled = false;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, CONTOUR_FRAME_SIZE, CONTOUR_FRAME_SIZE);
    for (let i = 0; i < CONTOUR_CARDINAL_OFFSETS.length; i++) {
      const [ox, oy] = CONTOUR_CARDINAL_OFFSETS[i];
      c.drawImage(
        img,
        sx,
        0,
        SPRITE_FRAME_SIZE,
        SPRITE_FRAME_SIZE,
        ox,
        oy,
        SPRITE_FRAME_SIZE,
        SPRITE_FRAME_SIZE,
      );
    }
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = '#050712';
    c.fillRect(0, 0, CONTOUR_FRAME_SIZE, CONTOUR_FRAME_SIZE);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(
      img,
      sx,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      1,
      1,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
    );
    c.globalCompositeOperation = 'source-over';
    this.contourCache.set(key, canvas);
    return canvas;
  }

  /** Draws the cached 1-texel crisp dark separation contour behind a fighter inside applyBodyScale(). */
  private drawFighterContour(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    fighter: FighterState,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
  ): void {
    const contour = this.getContourFrame(img, fighter.fighterId, palette, sheet, frameIndex);
    if (!contour) return;
    ctx.save();
    ctx.globalAlpha *= 0.58;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      contour,
      0,
      0,
      CONTOUR_FRAME_SIZE,
      CONTOUR_FRAME_SIZE,
      -ANCHOR_X - SPRITE_SCALE,
      -ANCHOR_Y - SPRITE_SCALE,
      CONTOUR_DRAW_SIZE,
      CONTOUR_DRAW_SIZE,
    );
    ctx.restore();
  }

  /** Builds or fetches a cached directional 1-texel lit-edge stage rim mask for a sprite frame. */
  private getStageRimFrame(
    img: SpriteImage,
    fighterId: FighterId,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
    rimColor: string,
    lightDirLocal: -1 | 0 | 1,
  ): HTMLCanvasElement | null {
    const safeFrame = this.safeFrameIndex(img, frameIndex);
    const key = `${fighterId}:${palette}:${sheet}:${safeFrame}:${rimColor}:${lightDirLocal}`;
    const hit = this.rimCache.get(key);
    if (hit) {
      this.rimCache.delete(key);
      this.rimCache.set(key, hit);
      return hit;
    }
    const canvas = this.acquireCachedCanvas(this.rimCache, MAX_RIM_CACHE, SPRITE_FRAME_SIZE);
    const c = canvas.getContext('2d');
    if (!c) return null;
    const sx = safeFrame * SPRITE_FRAME_SIZE;
    c.imageSmoothingEnabled = false;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    c.drawImage(
      img,
      sx,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
    );
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(
      img,
      sx,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -lightDirLocal,
      1,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
    );
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = rimColor;
    c.fillRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    c.globalCompositeOperation = 'source-over';
    this.rimCache.set(key, canvas);
    return canvas;
  }

  /** Composites cached directional ambient stage rim highlights onto lit fighter pixel edges. */
  private drawFighterStageRim(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    fighter: FighterState,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
    stageAtmo: ReturnType<typeof getStageAtmosphereProfile>,
    visualTier: PaletteVisualTier,
  ): void {
    const lightDirLocal = (stageAtmo.keyLightDirX * fighter.facing) as -1 | 0 | 1;
    const rim = this.getStageRimFrame(
      img,
      fighter.fighterId,
      palette,
      sheet,
      frameIndex,
      stageAtmo.rimColor,
      lightDirLocal,
    );
    if (!rim) return;
    const tierScale = visualTier >= 5 ? 0.8 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= stageAtmo.rimAlpha * tierScale;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      rim,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -ANCHOR_X,
      -ANCHOR_Y,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
    ctx.restore();
  }

  /** Builds or fetches a cached lower-leg floor-bounce light mask for a sprite frame. */
  private getFloorBounceFrame(
    img: SpriteImage,
    fighterId: FighterId,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
    bounceColor: string,
  ): HTMLCanvasElement | null {
    const safeFrame = this.safeFrameIndex(img, frameIndex);
    const key = `${fighterId}:${palette}:${sheet}:${safeFrame}:${bounceColor}`;
    const hit = this.bounceCache.get(key);
    if (hit) {
      this.bounceCache.delete(key);
      this.bounceCache.set(key, hit);
      return hit;
    }
    const canvas = this.acquireCachedCanvas(this.bounceCache, MAX_BOUNCE_CACHE, SPRITE_FRAME_SIZE);
    const c = canvas.getContext('2d');
    if (!c) return null;
    const sx = safeFrame * SPRITE_FRAME_SIZE;
    c.imageSmoothingEnabled = false;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    c.drawImage(
      img,
      sx,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
    );
    c.globalCompositeOperation = 'source-in';
    const grad = c.createLinearGradient(0, 74, 0, 114);
    grad.addColorStop(0, tintedRgba(bounceColor, 0));
    grad.addColorStop(0.55, tintedRgba(bounceColor, 0.48));
    grad.addColorStop(1, tintedRgba(bounceColor, 1));
    c.fillStyle = grad;
    c.fillRect(0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
    c.globalCompositeOperation = 'source-over';
    this.bounceCache.set(key, canvas);
    return canvas;
  }

  /** Composites cached boot-level stage floor-bounce glow when the fighter is near the ground. */
  private drawFighterFloorBounce(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    fighter: FighterState,
    palette: PaletteId,
    sheet: SpriteSheetKey,
    frameIndex: number,
    stageAtmo: ReturnType<typeof getStageAtmosphereProfile>,
    altitude: number,
    visualTier: PaletteVisualTier,
  ): void {
    if (altitude >= 80) return;
    const heightScale = clamp(1 - altitude / 80, 0, 1);
    const bounce = this.getFloorBounceFrame(
      img,
      fighter.fighterId,
      palette,
      sheet,
      frameIndex,
      stageAtmo.reflectionTint,
    );
    if (!bounce) return;
    const tierScale = visualTier >= 5 ? 0.78 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= stageAtmo.groundBounceAlpha * heightScale * tierScale;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      bounce,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -ANCHOR_X,
      -ANCHOR_Y,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
    ctx.restore();
  }

  /** Accent silhouette rim that flares as a chained strike comes out, then fades in recovery. */
  private drawChainRim(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    fighter: FighterState,
    move: MoveDefinition,
    link: ChainLinkInfo,
  ): void {
    const mf = fighter.moveFrame;
    const strikeEnd = move.startup + move.active;
    const flare =
      mf < move.startup
        ? 0.35 + (0.65 * mf) / Math.max(1, move.startup)
        : mf < strikeEnd
          ? 1
          : clamp(1 - (mf - strikeEnd) / 8, 0, 1);
    const alpha = getChainIntensity(link.step, link.tier).rimAlpha * flare;
    if (alpha <= 0.02) return;

    const rim = this.createTintedFrame(img, frameIndex, this.getLook(fighter).accentColor, 1);
    const spread = link.isFinisher ? 1 : 0.67;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    for (const [ox, oy] of EX_RIM_OFFSETS) {
      ctx.drawImage(
        rim,
        0,
        0,
        SPRITE_FRAME_SIZE,
        SPRITE_FRAME_SIZE,
        -ANCHOR_X + Math.round(ox * spread),
        -ANCHOR_Y + Math.round(oy * spread),
        SPRITE_DRAW_SIZE,
        SPRITE_DRAW_SIZE,
      );
    }
    ctx.restore();
  }

  /** Aura sprite for a fighter with a full meter (soft) or an active super (white-hot). */
  private getMeterAura(accentColor: string, active: boolean): HTMLCanvasElement {
    const sprites = active ? this.superAuras : this.meterAuras;
    let sprite = sprites.get(accentColor);
    if (!sprite) {
      sprite = this.glows.ramp(`${active ? 'super' : 'meter'}-aura:${accentColor}`, [
        [0, active ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 244, 196, 0.22)'],
        [0.45, tintedRgba(accentColor, active ? 0.4 : 0.27)],
        [1, tintedRgba(accentColor, 0)],
      ]);
      sprites.set(accentColor, sprite);
    }
    return sprite;
  }

  /** Pre-rendered layered radial aura sprite for Tier 5 (Apex) mastery fighters. */
  private getApexMasteryAura(accentColor: string, secondaryColor: string): HTMLCanvasElement {
    const key = `${accentColor}:${secondaryColor}`;
    let sprite = this.apexAuras.get(key);
    if (!sprite) {
      sprite = this.glows.ramp(`apex-aura:${key}`, [
        [0, tintedRgba(secondaryColor, 0.42, 0.3)],
        [0.38, tintedRgba(accentColor, 0.34)],
        [0.72, tintedRgba(secondaryColor, 0.16)],
        [1, tintedRgba(accentColor, 0)],
      ]);
      this.apexAuras.set(key, sprite);
    }
    return sprite;
  }

  /** Crisp 4-point pixel diamond glint (integer pixel geometry, zero shadowBlur). */
  private drawPixelDiamondGlint(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    arm: number,
    outerColor: string,
    coreColor: string,
    alpha: number,
  ): void {
    if (alpha <= 0.02 || arm < 2) return;
    const x = Math.round(cx);
    const y = Math.round(cy);
    const r = Math.max(2, Math.round(arm));
    const mid = Math.max(1, Math.round(r * 0.42));
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = outerColor;
    ctx.fillRect(x - r, y - 1, r * 2 + 1, 2);
    ctx.fillRect(x - 1, y - r, 2, r * 2 + 1);
    if (mid >= 2) {
      ctx.fillRect(x - mid, y - mid, mid * 2 + 1, mid * 2 + 1);
    }
    ctx.fillStyle = coreColor;
    ctx.globalAlpha = clamp(alpha * 1.15, 0, 1);
    ctx.fillRect(x - 1, y - 1, 3, 3);
  }

  /** Draws Tier 5 (Apex) pulsing elite aura or Tier 10 (24K Gold) radial aura behind a fighter. */
  private drawMasteryBackAura(
    ctx: CanvasRenderingContext2D,
    palette: PaletteId,
    accentColor: string,
    secondaryColor: string,
    cx: number,
    cy: number,
    baseRadius: number,
    tick: number,
    attenuation = 1,
  ): void {
    const tier = getPaletteVisualTier(palette);
    if (tier < 5 || attenuation <= 0.02) return;
    const calm = prefersReducedMotion();
    const speed = calm ? 0.5 : 1;
    const pulse = 1 + Math.sin(tick * 0.13 * speed) * 0.09;
    const rad = baseRadius * pulse;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (tier === 10) {
      const goldSprite = this.glows.ramp('gold-mastery-aura', GOLD_MASTERY_AURA_STOPS);
      drawGlow(ctx, goldSprite, cx, cy, rad * 1.12, rad * 1.18, 0.92 * attenuation);
      // Stepped pixel-crisp golden corona bands pulsing behind silhouette
      const bandAlpha = (0.16 + 0.08 * Math.sin(tick * 0.17 * speed)) * attenuation;
      ctx.strokeStyle = '#ffd447';
      ctx.globalAlpha = bandAlpha;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad * 0.62, rad * 0.78, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#fff8cc';
      ctx.globalAlpha = bandAlpha * 0.75;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -tick * 0.7 * speed;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad * 0.46, rad * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const apexSprite = this.getApexMasteryAura(accentColor, secondaryColor);
      drawGlow(ctx, apexSprite, cx, cy, rad * 1.06, rad * 1.14, 0.88 * attenuation);
      // Layered pixel-stepped elite energy surge rings
      const stepPhase = (tick * 0.04 * speed) % 1;
      for (let k = 0; k < 2; k++) {
        const p = (stepPhase + k * 0.5) % 1;
        const ringAlpha = Math.sin(p * Math.PI) * 0.24 * attenuation;
        if (ringAlpha <= 0.02) continue;
        ctx.strokeStyle = k === 0 ? accentColor : secondaryColor;
        ctx.globalAlpha = ringAlpha;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy + (0.5 - p) * 14,
          rad * (0.42 + p * 0.34),
          rad * (0.56 + p * 0.36),
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
  }

  /**
   * Draws Tier 3 / Tier 5 / Tier 10 mastery silhouette rim inside the caller's applyBodyScale
   * transform so the rim tracks body-normalized frames pixel-for-pixel.
   */
  private drawMasteryRim(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    palette: PaletteId,
    accentColor: string,
    secondaryColor: string,
    tick: number,
    anchorX: number,
    anchorY: number,
    drawSize: number,
    pixelScale: number,
    alphaBoost = 0,
  ): void {
    const spec = sampleMasteryRim(palette, accentColor, secondaryColor, tick, prefersReducedMotion());
    if (!spec) return;
    const scaleRatio = pixelScale / SPRITE_SCALE;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = false;

    if (spec.outerColor && spec.outerAlpha > 0.02 && spec.outerOffsetPx > 0) {
      const outerStep = Math.max(1, Math.round(spec.outerOffsetPx * scaleRatio));
      const outerRim = this.createTintedFrame(img, frameIndex, spec.outerColor, 1.0);
      ctx.globalAlpha = clamp(spec.outerAlpha + alphaBoost * 0.5, 0, 0.9);
      ctx.drawImage(outerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX - outerStep, -anchorY, drawSize, drawSize);
      ctx.drawImage(outerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX + outerStep, -anchorY, drawSize, drawSize);
      ctx.drawImage(outerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX, -anchorY - outerStep, drawSize, drawSize);
      ctx.drawImage(outerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX, -anchorY + outerStep, drawSize, drawSize);
    }

    const innerStep = Math.max(1, Math.round(spec.offsetPx * scaleRatio));
    const innerRim = this.createTintedFrame(img, frameIndex, spec.color, 1.0);
    ctx.globalAlpha = clamp(spec.alpha + alphaBoost, 0, 0.95);
    ctx.drawImage(innerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX - innerStep, -anchorY, drawSize, drawSize);
    ctx.drawImage(innerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX + innerStep, -anchorY, drawSize, drawSize);
    ctx.drawImage(innerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX, -anchorY - innerStep, drawSize, drawSize);
    ctx.drawImage(innerRim, 0, 0, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, -anchorX, -anchorY + innerStep, drawSize, drawSize);
    ctx.restore();
  }

  /**
   * Periodic diagonal 24K gold shimmer sheen sweep masked strictly to the current sprite frame.
   * Must be called inside the exact same applyBodyScale transform as the main sprite blit so it
   * never drifts or misaligns across poses, reflections, or Character Select previews.
   */
  private drawGoldSheenOverlay(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    tick: number,
    anchorX: number,
    anchorY: number,
    drawSize: number,
  ): void {
    const sheen = sampleGoldSheen(tick, prefersReducedMotion());
    if (!sheen.active || sheen.alpha <= 0.02) return;

    const size = SPRITE_FRAME_SIZE;
    const t = this.tintCtx;
    const sx = this.safeFrameIndex(img, frameIndex) * size;
    const c = sheen.bandOffset;
    const outerHalf = 18;
    const coreHalf = 6;

    t.globalCompositeOperation = 'source-over';
    t.globalAlpha = 1;
    t.clearRect(0, 0, size, size);
    t.imageSmoothingEnabled = false;
    t.drawImage(img, sx, 0, size, size, 0, 0, size, size);

    // Mask strictly to the sprite's opaque pixels while discarding pixels outside the sheen band
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = '#ffe478';
    t.beginPath();
    t.moveTo(c - outerHalf + 16, -16);
    t.lineTo(c + outerHalf + 16, -16);
    t.lineTo(c + outerHalf - (size + 16), size + 16);
    t.lineTo(c - outerHalf - (size + 16), size + 16);
    t.closePath();
    t.fill();

    // Paint bright champagne specular core strictly inside the masked golden sheen band
    t.globalCompositeOperation = 'source-atop';
    t.fillStyle = '#fffbe0';
    t.beginPath();
    t.moveTo(c - coreHalf + 16, -16);
    t.lineTo(c + coreHalf + 16, -16);
    t.lineTo(c + coreHalf - (size + 16), size + 16);
    t.lineTo(c - coreHalf - (size + 16), size + 16);
    t.closePath();
    t.fill();

    t.globalCompositeOperation = 'source-over';
    t.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = sheen.alpha;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.tintCanvas,
      0,
      0,
      size,
      size,
      -anchorX,
      -anchorY,
      drawSize,
      drawSize,
    );
    ctx.restore();
  }

  /** Deterministic twinkling 4-point pixel diamond glints around a Tier 10 (24K Gold) fighter. */
  private drawMasteryForegroundGlints(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    spreadX: number,
    spreadY: number,
    tick: number,
  ): void {
    const calm = prefersReducedMotion();
    const speed = calm ? 0.5 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < 3; i++) {
      const cycle = ((tick * 0.045 * speed + i * 0.34) % 1 + 1) % 1;
      const twinkle = Math.sin(cycle * Math.PI);
      if (twinkle <= 0.15) continue;
      const slot = Math.floor(tick * 0.045 * speed + i * 0.34) + i * 17;
      const ox = Math.sin(slot * 2.31 + i * 1.9) * spreadX;
      const oy = Math.cos(slot * 1.73 + i * 2.4) * spreadY - cycle * 12;
      const arm = Math.round(3 + twinkle * 4);
      this.drawPixelDiamondGlint(
        ctx,
        cx + ox,
        cy + oy,
        arm,
        '#ffd84d',
        '#fffbe0',
        twinkle * 0.9,
      );
    }
    ctx.restore();
  }

  /**
   * Pixel-stepped faceted crescent smear polygon (ZERO shadowBlur, razor-sharp anime look).
   */
  private fillFacetedCrescent(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerRx: number,
    outerRy: number,
    innerRx: number,
    innerRy: number,
    innerShiftX: number,
    innerShiftY: number,
    startAng: number,
    endAng: number,
    segments = 9,
  ): void {
    const snap = (v: number): number => Math.round(v * 0.5) * 2;
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const a = startAng + ((endAng - startAng) * i) / segments;
      const px = snap(cx + Math.cos(a) * outerRx);
      const py = snap(cy + Math.sin(a) * outerRy);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let i = segments; i >= 0; i--) {
      const a = startAng + ((endAng - startAng) * i) / segments;
      const px = snap(cx + innerShiftX + Math.cos(a) * innerRx);
      const py = snap(cy + innerShiftY + Math.sin(a) * innerRy);
      ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawFighterAttackSmear(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    activeMove: MoveDefinition | null,
    rawMoveId: string,
    isEx: boolean,
  ): void {
    // Throws render through the dedicated throwAnim.ts + throwVfx.ts pipeline instead of generic smears.
    if (rawMoveId === 'throw') return;

    const mf = fighter.moveFrame;
    const startup = activeMove?.startup ?? (rawMoveId === 'crouchHeavy' ? 6 : 5);
    const active = activeMove?.active ?? (rawMoveId === 'crouchHeavy' ? 6 : 4);
    const tailFrames = 2;

    if (mf < startup || mf > startup + active + tailFrames) {
      return;
    }

    const progress = clamp((mf - startup) / Math.max(1, active + tailFrames), 0, 1);
    this.drawSignatureSmearByFighter(
      ctx,
      fighter.fighterId,
      rawMoveId,
      progress,
      isEx,
      mf,
      this.palettes[fighter.playerIndex],
    );
  }

  /**
   * Draws fighter-specific multi-layered pixel-faceted anime smear arcs, fist shock-cones,
   * katana slashes, hydraulic shockwaves, plasma streaks, twin-blade cross-slashes, Muay Thai
   * knee/kick crescents, and massive plasma odachi cleaves (ZERO shadowBlur / ZERO ctx.filter).
   */
  private drawSignatureSmearByFighter(
    ctx: CanvasRenderingContext2D,
    fighterId: FighterId,
    moveId: string,
    progress: number,
    isEx: boolean,
    frameSeed: number,
    palette: PaletteId,
  ): void {
    const comboTrail = clamp(this.activeComboIntensity.trailIntensity, 1, 1.28);
    const fade = clamp((1 - progress * 0.85) * (0.94 + (comboTrail - 1) * 0.25), 0.16, 1);
    const snap = (0.88 + (1 - progress) * 0.22) * (0.96 + (comboTrail - 1) * 0.22);
    const isSweep = moveId === 'sweep' || moveId === 'crouchLight';
    const isLauncher = moveId === 'crouchHeavy';
    const isOverhead = moveId === 'forwardLight';
    const isWallSmash = moveId === 'forwardHeavy' || moveId === 'kickFinisher';
    const isKick = moveId === 'kick' || moveId === 'kick2' || moveId === 'forwardKick';
    const isLight = moveId === 'light' || moveId === 'light2';
    const isAir =
      moveId === 'jumpAttack' ||
      moveId === 'airLight' ||
      moveId === 'airKick' ||
      moveId === 'airHeavy' ||
      moveId === 'airSpecial1' ||
      moveId === 'airSpecial2';
    const isSuper = moveId === 'super';
    const isRisingSpecial =
      moveId === 'special2' ||
      moveId === 'exSpecial2' ||
      moveId === 'specialDown' ||
      moveId === 'exFollowup';
    const isFireball =
      moveId === 'special1' ||
      moveId === 'exSpecial1' ||
      moveId === 'specialFwd' ||
      moveId === 'airSpecial1';

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Dedicated crisp downward overhead crescent arc for Forward + X across all fighters
    if (isOverhead) {
      const def = this.getLookFor(fighterId, palette);
      const w = computeSmearArcWindow(-Math.PI * 0.44, Math.PI * 0.44, progress);
      ctx.globalAlpha = fade * 0.52;
      ctx.fillStyle = def.accentColor;
      this.fillFacetedCrescent(
        ctx,
        34,
        -88,
        82 * snap,
        72 * snap,
        50 * snap * w.thicknessScale,
        44 * snap * w.thicknessScale,
        -12,
        -8,
        w.startAng,
        w.endAng,
        9,
      );
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = '#ffd700';
      this.fillFacetedCrescent(
        ctx,
        40,
        -86,
        74 * snap,
        64 * snap,
        58 * snap,
        50 * snap,
        -6,
        -4,
        w.startAng + 0.04,
        w.endAng,
        8,
      );
      ctx.restore();
      return;
    }

    // High-impact horizontal wall-bounce smash shock-cone for Forward + Y / Kick Finisher
    if (isWallSmash) {
      const def = this.getLookFor(fighterId, palette);
      const col1 = isEx ? '#ffd700' : def.accentColor;
      const col2 = '#ff9f1c';
      const thrust = 0.78 + 0.28 * Math.min(1, progress * 2.4);
      const tipX = 136 * snap * thrust;
      const cy = -82;
      ctx.globalAlpha = fade * 0.48;
      ctx.fillStyle = col1;
      ctx.beginPath();
      ctx.moveTo(20, cy - 48 * snap);
      ctx.lineTo(tipX, cy);
      ctx.lineTo(20, cy + 48 * snap);
      ctx.lineTo(44, cy);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = col2;
      ctx.beginPath();
      ctx.moveTo(34, cy - 30 * snap);
      ctx.lineTo(tipX - 6, cy);
      ctx.lineTo(34, cy + 30 * snap);
      ctx.lineTo(54, cy);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(46, Math.round(cy - 3), Math.round((tipX - 52) * 0.92), 6);
      ctx.restore();
      return;
    }

    // Dedicated dramatic upward launcher smear arc for crouchHeavy across all fighters
    if (isLauncher) {
      const def = this.getLookFor(fighterId, palette);
      const primary = isEx ? '#ffd700' : def.accentColor;
      const secondary = def.secondaryColor;
      // Upward sweep: bottom (+0.26*PI) -> top (-0.64*PI)
      const w = computeSmearArcWindow(Math.PI * 0.26, -Math.PI * 0.64, progress);
      ctx.globalAlpha = fade * 0.48;
      ctx.fillStyle = primary;
      this.fillFacetedCrescent(
        ctx,
        32,
        -88,
        88 * snap,
        104 * snap,
        52 * snap,
        68 * snap,
        -16,
        14,
        w.endAng,
        w.startAng,
        10,
      );
      ctx.globalAlpha = fade * 0.84;
      ctx.fillStyle = secondary;
      this.fillFacetedCrescent(
        ctx,
        38,
        -92,
        80 * snap,
        96 * snap,
        58 * snap,
        74 * snap,
        -10,
        10,
        w.endAng,
        w.startAng - 0.04,
        10,
      );
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#ffffff';
      this.fillFacetedCrescent(
        ctx,
        44,
        -96,
        74 * snap,
        90 * snap,
        64 * snap,
        80 * snap,
        -5,
        6,
        w.endAng + 0.02,
        w.startAng - 0.08,
        9,
      );
      // Upward vertical launcher energy streaks & pixel sparks
      ctx.strokeStyle = secondary;
      ctx.globalAlpha = fade * 0.82;
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const sx = 46 + i * 16;
        const sy = -18 - i * 12;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 10, sy - 74 * snap);
        ctx.stroke();
      }
      for (let i = 0; i < 7; i++) {
        const px = 28 + ((frameSeed * 13 + i * 23) % 72);
        const py = -34 - ((frameSeed * 9 + i * 29) % 132);
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : primary;
        ctx.fillRect(Math.round(px), Math.round(py), 4, 4);
      }
      ctx.restore();
      return;
    }

    switch (fighterId) {
      case 'kael': {
        // KAEL: fiery orange-gold fist shock-cones & progressive rising flame crescent
        const outerCol = isEx ? '#fde047' : '#facc15';
        const midCol = isEx ? '#fff29c' : '#fde047';
        const coreCol = '#fff8dc';

        if (isRisingSpecial) {
          // Rising Dragon blazing upward flame crescent (sweeps upward!)
          const w = computeSmearArcWindow(Math.PI * 0.24, -Math.PI * 0.78, progress);
          ctx.globalAlpha = fade * 0.48;
          ctx.fillStyle = outerCol;
          this.fillFacetedCrescent(ctx, 26, -104, 82 * snap, 98 * snap, 46 * snap, 64 * snap, -14, 16, w.endAng, w.startAng, 10);
          ctx.globalAlpha = fade * 0.86;
          ctx.fillStyle = midCol;
          this.fillFacetedCrescent(ctx, 32, -108, 74 * snap, 90 * snap, 52 * snap, 68 * snap, -8, 10, w.endAng, w.startAng - 0.04, 10);
          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          this.fillFacetedCrescent(ctx, 38, -110, 68 * snap, 84 * snap, 58 * snap, 74 * snap, -4, 6, w.endAng + 0.02, w.startAng - 0.08, 8);
        } else if (isKick || isSweep || isAir) {
          // Blazing fiery kick / low sweep flame crescent
          const cy = isSweep ? -24 : isAir ? -56 : -94;
          const rx = (isSweep ? 92 : isAir ? 74 : 84) * snap;
          const ry = (isSweep ? 32 : isAir ? 54 : 58) * snap;
          const sA = isSweep ? -0.25 : isAir ? -0.3 : -0.68;
          const eA = isSweep ? 0.58 : isAir ? 1.35 : 0.68;
          const w = computeSmearArcWindow(sA, eA, progress);
          ctx.globalAlpha = fade * 0.46;
          ctx.fillStyle = outerCol;
          this.fillFacetedCrescent(ctx, 30, cy, rx, ry, rx * 0.58, ry * 0.56, -16, 0, w.startAng, w.endAng, 9);
          ctx.globalAlpha = fade * 0.84;
          ctx.fillStyle = midCol;
          this.fillFacetedCrescent(ctx, 36, cy, rx * 0.9, ry * 0.88, rx * 0.66, ry * 0.64, -10, 0, w.startAng + 0.04, w.endAng, 9);
          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          this.fillFacetedCrescent(ctx, 42, cy, rx * 0.84, ry * 0.82, rx * 0.74, ry * 0.72, -4, 0, w.startAng + 0.08, w.endAng, 8);
        } else {
          // Fiery orange-gold FIST SHOCK-CONE (jab, ember straight, fireball release, inferno super)
          const cy = isLight ? -116 : -112;
          const thrust = 0.8 + 0.26 * Math.min(1, progress * 2.5);
          const tipX = (isSuper ? 148 : isFireball ? 130 : isLight ? 104 : 128) * snap * thrust;
          const baseH = (isSuper ? 54 : isLight ? 22 : 34) * snap;
          const backX = 32;

          // Outer jagged flame shock-cone
          ctx.globalAlpha = fade * 0.46;
          ctx.fillStyle = outerCol;
          ctx.beginPath();
          ctx.moveTo(backX, cy - baseH);
          ctx.lineTo(tipX, cy);
          ctx.lineTo(backX, cy + baseH);
          ctx.lineTo(backX + 26, cy + baseH * 0.35);
          ctx.lineTo(backX + 14, cy);
          ctx.lineTo(backX + 26, cy - baseH * 0.35);
          ctx.closePath();
          ctx.fill();

          // Inner golden fist shock-cone chevron
          ctx.globalAlpha = fade * 0.86;
          ctx.fillStyle = midCol;
          ctx.beginPath();
          ctx.moveTo(backX + 18, cy - baseH * 0.72);
          ctx.lineTo(tipX - 6, cy);
          ctx.lineTo(backX + 18, cy + baseH * 0.72);
          ctx.lineTo(backX + 38, cy);
          ctx.closePath();
          ctx.fill();

          // White-hot impact knuckle lance
          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          ctx.beginPath();
          ctx.moveTo(backX + 34, cy - baseH * 0.34);
          ctx.lineTo(tipX + 4, cy);
          ctx.lineTo(backX + 34, cy + baseH * 0.34);
          ctx.lineTo(backX + 52, cy);
          ctx.closePath();
          ctx.fill();

          // Expanding shock ring around fist cone
          ctx.strokeStyle = midCol;
          ctx.globalAlpha = fade * 0.78;
          ctx.lineWidth = isLight ? 2.5 : 3.5;
          ctx.beginPath();
          ctx.ellipse(backX + 46 + progress * 16, cy, 10 + progress * 14, baseH * (0.68 + progress * 0.3), 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Fiery ember pixel flecks
        for (let i = 0; i < (isLight ? 4 : 7); i++) {
          const ex = 40 + ((frameSeed * 17 + i * 23) % 86);
          const ey = (isSweep ? -24 : -86) + Math.sin(frameSeed * 0.7 + i * 1.9) * 38;
          ctx.globalAlpha = fade * 0.9;
          ctx.fillStyle = i % 2 === 0 ? '#ffe066' : '#facc15';
          ctx.fillRect(Math.round(ex), Math.round(ey), 4, 4);
        }
        break;
      }

      case 'yumi': {
        // YUMI: razor-sharp cyan-white progressive katana crescent slash arcs
        const outerCol = isEx ? '#ffd700' : '#c04dff';
        const midCol = '#00e5ff';
        const coreCol = '#ffffff';
        const cy = isSweep ? -22 : isAir ? -56 : isRisingSpecial ? -98 : -84;
        const rx = (isSuper ? 124 : isLight ? 86 : isSweep ? 104 : 112) * snap;
        const ry = (isSuper ? 88 : isLight ? 44 : isSweep ? 32 : 76) * snap;
        const sA = isSweep ? -0.22 : isAir ? -0.45 : isRisingSpecial ? Math.PI * 0.22 : -Math.PI * 0.56;
        const eA = isSweep ? 0.52 : isAir ? 1.25 : isRisingSpecial ? -Math.PI * 0.72 : Math.PI * 0.48;
        const w = computeSmearArcWindow(sA, eA, progress);
        const arcMin = Math.min(w.startAng, w.endAng);
        const arcMax = Math.max(w.startAng, w.endAng);

        // Violet/gold outer cyber-edge resonance
        ctx.globalAlpha = fade * 0.44;
        ctx.fillStyle = outerCol;
        this.fillFacetedCrescent(ctx, 24, cy, rx, ry, rx * 0.72, ry * 0.7, -14, 0, arcMin, arcMax, 10);

        // Razor cyan katana arc body
        ctx.globalAlpha = fade * 0.88;
        ctx.fillStyle = midCol;
        this.fillFacetedCrescent(ctx, 30, cy, rx * 0.94, ry * 0.92, rx * 0.76, ry * 0.74, -8, 0, arcMin + 0.03, arcMax - 0.02, 10);

        // Pure white razor blade leading edge
        ctx.globalAlpha = fade;
        ctx.fillStyle = coreCol;
        this.fillFacetedCrescent(ctx, 35, cy, rx * 0.91, ry * 0.89, rx * 0.83, ry * 0.81, -3, 0, arcMin + 0.06, arcMax, 10);

        // Crisp anime sword-tip star glint riding the sweeping leading tip
        const gx = Math.round(35 + Math.cos(w.tipAng) * rx * 0.88);
        const gy = Math.round(cy + Math.sin(w.tipAng) * ry * 0.86);
        const gArm = (isSuper ? 26 : 19) * fade;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(gx - gArm, gy);
        ctx.lineTo(gx + gArm, gy);
        ctx.moveTo(gx, gy - gArm * 0.85);
        ctx.lineTo(gx, gy + gArm * 0.85);
        ctx.stroke();

        // Secondary twin katana speed slash line for heavies/specials/supers
        if (!isLight) {
          const lineProg = Math.min(1, progress * 2.1 + 0.25);
          ctx.strokeStyle = '#00e5ff';
          ctx.globalAlpha = fade * 0.76;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(10, cy + 20);
          ctx.lineTo(10 + (20 + rx * 0.95) * lineProg, cy + 20 - 46 * lineProg);
          ctx.stroke();
        }
        break;
      }

      case 'gaius': {
        // GAIUS: crimson-amber hydraulic gauntlet shockwaves & progressive seismic arcs
        const outerCol = isEx ? '#ffd700' : '#e63946';
        const midCol = '#ffb703';
        const coreCol = '#fff3cf';
        const cy = isSweep ? -24 : isAir ? -56 : -82;
        const rx = (isSuper ? 124 : isLight ? 78 : 104) * snap;
        const ry = (isSuper ? 82 : isSweep ? 38 : isLight ? 44 : 68) * snap;
        const w = computeSmearArcWindow(-Math.PI * 0.48, Math.PI * 0.48, progress);

        // Thick heavy faceted hydraulic punch / slam arc
        ctx.globalAlpha = fade * 0.48;
        ctx.fillStyle = outerCol;
        this.fillFacetedCrescent(ctx, 28, cy, rx, ry, rx * 0.5, ry * 0.52, -18, 0, w.startAng, w.endAng, 8);

        ctx.globalAlpha = fade * 0.82;
        ctx.fillStyle = midCol;
        this.fillFacetedCrescent(ctx, 36, cy, rx * 0.88, ry * 0.86, rx * 0.62, ry * 0.62, -10, 0, w.startAng + 0.04, w.endAng, 8);

        ctx.globalAlpha = fade;
        ctx.fillStyle = coreCol;
        this.fillFacetedCrescent(ctx, 42, cy, rx * 0.8, ry * 0.78, rx * 0.7, ry * 0.68, -4, 0, w.startAng + 0.08, w.endAng, 7);

        // Twin concentric angular hydraulic shockwave rings blasting forward
        const ringX = 56 + progress * 38;
        ctx.strokeStyle = outerCol;
        ctx.globalAlpha = fade * 0.86;
        ctx.lineWidth = isLight ? 3 : 4.5;
        ctx.beginPath();
        ctx.ellipse(ringX, cy, 12 + progress * 18, (isLight ? 24 : 42) * (0.75 + progress * 0.35), 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = midCol;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(ringX + 10, cy, 8 + progress * 12, (isLight ? 18 : 30) * (0.75 + progress * 0.35), 0, 0, Math.PI * 2);
        ctx.stroke();

        // Pressurized hydraulic piston exhaust streaks kicking back from gauntlet
        ctx.strokeStyle = '#ffd166';
        ctx.globalAlpha = fade * 0.75;
        ctx.lineWidth = 3;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(22, cy + i * 16);
          ctx.lineTo(-24 - progress * 24, cy + i * 24);
          ctx.stroke();
        }
        break;
      }

      case 'nyx': {
        // NYX normals: short violet-magenta pulse flare off the palm or foot (specials use the starblade)
        const violet = '#c04dff';
        const magenta = isEx ? '#ffd700' : '#ff38c7';
        const cyan = '#00e5ff';
        const cy = isSweep ? -24 : isAir ? -58 : -86;
        const thrust = 0.75 + 0.3 * Math.min(1, progress * 2.4);
        const pulseReach = (isLight ? 92 : 122) * snap * thrust;

        // Hexagonal pulse flare at the striking limb
        const flareX = 44;
        const hexR = (isLight ? 22 : 32) * (0.78 + progress * 0.32);
        ctx.globalAlpha = fade * 0.85;
        ctx.strokeStyle = magenta;
        ctx.lineWidth = 3.5;
        this.strokePolygon(ctx, flareX, cy, hexR, 6, progress * 0.8);
        ctx.strokeStyle = cyan;
        ctx.lineWidth = 2;
        this.strokePolygon(ctx, flareX, cy, hexR * 0.62, 6, -progress * 1.1);

        // Parallel violet-magenta pulse streaks
        const streakCount = isLight ? 3 : 5;
        for (let i = 0; i < streakCount; i++) {
          const offset = (i - (streakCount - 1) / 2) * (isLight ? 11 : 14);
          const len = pulseReach * (1 - Math.abs(offset) / 96);
          ctx.fillStyle = i % 2 === 0 ? violet : magenta;
          ctx.globalAlpha = fade * 0.8;
          ctx.fillRect(flareX - 6, Math.round(cy + offset - 3), Math.round(len), i === Math.floor(streakCount / 2) ? 6 : 3);
        }

        // White-cyan razor center line
        ctx.globalAlpha = fade;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(flareX, Math.round(cy - 2), Math.round(pulseReach * 0.88), 4);

        // Jagged electric arc crackling over the pulse
        ctx.strokeStyle = cyan;
        ctx.globalAlpha = fade * 0.92;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(flareX, cy);
        for (let s = 1; s <= 5; s++) {
          const sx = flareX + (pulseReach * 0.92 * s) / 5;
          const sy = cy + Math.sin(frameSeed * 1.9 + s * 2.7) * (isLight ? 12 : 20);
          ctx.lineTo(Math.round(sx), Math.round(sy));
        }
        ctx.stroke();

        // Sweeping violet crescent on melee kicks / sweeps / air attacks
        if (isSweep || isKick || isAir) {
          const w = computeSmearArcWindow(-0.5, 0.75, progress);
          ctx.globalAlpha = fade * 0.68;
          ctx.fillStyle = violet;
          this.fillFacetedCrescent(ctx, 34, cy, 84 * snap, (isSweep ? 28 : 54) * snap, 56 * snap, (isSweep ? 16 : 34) * snap, -10, 0, w.startAng, w.endAng, 8);
        }
        break;
      }

      case 'kage': {
        // KAGE: emerald-lime twin-blade progressive cross-slash smears
        const emerald = isEx ? '#ffd700' : '#10ff88';
        const lime = '#a8ff35';
        const indigo = '#5b4bff';
        const cy = isSweep ? -24 : isAir ? -56 : -84;
        const rx = (isSuper ? 116 : isLight ? 82 : 102) * snap;
        const ry = (isSuper ? 78 : isSweep ? 30 : 62) * snap;
        const w = computeSmearArcWindow(-Math.PI * 0.52, Math.PI * 0.36, progress);

        // Primary emerald kunai crescent (sweeping arc)
        ctx.globalAlpha = fade * 0.46;
        ctx.fillStyle = indigo;
        this.fillFacetedCrescent(ctx, 26, cy - 6, rx, ry, rx * 0.66, ry * 0.64, -14, 4, w.startAng, w.endAng, 9);
        ctx.globalAlpha = fade * 0.86;
        ctx.fillStyle = emerald;
        this.fillFacetedCrescent(ctx, 32, cy - 6, rx * 0.92, ry * 0.9, rx * 0.72, ry * 0.7, -8, 2, w.startAng + 0.04, w.endAng, 9);

        // Twin intersecting lime-white X cross-slash blades (blade 2 lags 1 frame for crisp twin-cut feel)
        const armX = (isSuper ? 92 : isLight ? 56 : 76) * snap;
        const armY = (isSweep ? 22 : isLight ? 36 : 54) * snap;
        const cx = 66;
        const cut1 = Math.min(1, progress * 2.6 + 0.3);
        const cut2 = Math.min(1, Math.max(0.18, (progress - 0.08) * 2.5 + 0.2));

        // Blade 1 (down-forward slash)
        const b1x0 = cx - armX * 0.62;
        const b1y0 = cy - armY;
        const b1x1 = b1x0 + armX * 1.34 * cut1;
        const b1y1 = b1y0 + armY * 2.0 * cut1;
        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = emerald;
        ctx.lineWidth = isLight ? 7 : 10;
        ctx.beginPath();
        ctx.moveTo(b1x0, b1y0);
        ctx.lineTo(b1x1, b1y1);
        ctx.stroke();

        // Blade 2 (up-forward cross-slash)
        const b2x0 = cx - armX * 0.56;
        const b2y0 = cy + armY * 0.9;
        const b2x1 = b2x0 + armX * 1.34 * cut2;
        const b2y1 = b2y0 - armY * 1.8 * cut2;
        ctx.strokeStyle = lime;
        ctx.lineWidth = isLight ? 6 : 8.5;
        ctx.beginPath();
        ctx.moveTo(b2x0, b2y0);
        ctx.lineTo(b2x1, b2y1);
        ctx.stroke();

        // Razor white cores on both twin-blade cross cuts
        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#e8fff4';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(b1x0 + 4, b1y0 + 3);
        ctx.lineTo(b1x1 - 3, b1y1 - 3);
        ctx.moveTo(b2x0 + 4, b2y0 - 3);
        ctx.lineTo(b2x1 - 3, b2y1 + 3);
        ctx.stroke();

        // Crisp emerald pixel flecks
        for (let i = 0; i < 6; i++) {
          const sx = cx - 24 + ((frameSeed * 19 + i * 21) % 86);
          const sy = cy - 36 + ((frameSeed * 11 + i * 17) % 72);
          ctx.fillStyle = i % 2 === 0 ? lime : emerald;
          ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
        }
        break;
      }

      case 'raja': {
        // RAJA: golden-amber progressive Muay Thai knee/kick crescent trails
        const amber = isEx ? '#ffd700' : '#ff9500';
        const crimson = '#e62e3d';
        const coreCol = '#fff6c4';
        const cy = isSweep ? -24 : isKick ? -96 : isAir ? -56 : -82;
        const rx = (isSuper ? 114 : isLight ? 78 : isKick || isSweep ? 104 : 92) * snap;
        const ry = (isSuper ? 84 : isSweep ? 32 : isKick ? 68 : 62) * snap;
        const sA = isSweep ? -0.2 : isKick ? -Math.PI * 0.62 : -Math.PI * 0.52;
        const eA = isSweep ? 0.55 : isKick ? Math.PI * 0.36 : Math.PI * 0.46;
        const w = computeSmearArcWindow(sA, eA, progress);

        // Crimson Muay Thai wind-slice outer crescent
        ctx.globalAlpha = fade * 0.48;
        ctx.fillStyle = crimson;
        this.fillFacetedCrescent(ctx, 24, cy, rx, ry, rx * 0.54, ry * 0.54, -16, 0, w.startAng, w.endAng, 9);

        // Golden-amber fiery shin/knee crescent body
        ctx.globalAlpha = fade * 0.86;
        ctx.fillStyle = amber;
        this.fillFacetedCrescent(ctx, 32, cy, rx * 0.9, ry * 0.88, rx * 0.64, ry * 0.62, -10, 0, w.startAng + 0.04, w.endAng, 9);

        // Blazing white-gold leading strike edge
        ctx.globalAlpha = fade;
        ctx.fillStyle = coreCol;
        this.fillFacetedCrescent(ctx, 38, cy, rx * 0.84, ry * 0.82, rx * 0.74, ry * 0.72, -4, 0, w.startAng + 0.08, w.endAng, 8);

        // Fierce sweeping Muay Thai kinetic wind-ribbon streaks
        ctx.strokeStyle = '#ffd700';
        ctx.globalAlpha = fade * 0.8;
        ctx.lineWidth = 3;
        const ribbonReach = 0.7 + 0.32 * Math.min(1, progress * 2.2);
        for (let i = 0; i < 3; i++) {
          const sy = cy - 22 + i * 20;
          ctx.beginPath();
          ctx.moveTo(12, sy + 8);
          ctx.lineTo(12 + (24 + rx * 0.78) * ribbonReach, sy + 8 - 14 * ribbonReach);
          ctx.stroke();
        }
        break;
      }

      case 'kurogane': {
        // KUROGANE: massive crimson-gold progressive plasma odachi cleaves
        const crimson = '#ff1e42';
        const gold = '#f5b700';
        const coreCol = '#fff2f5';
        const cy = isSweep ? -24 : isAir ? -58 : -88;
        const rx = (isSuper ? 164 : isLight ? 104 : isSweep ? 132 : 142) * snap;
        const ry = (isSuper ? 114 : isSweep ? 38 : isLight ? 62 : 98) * snap;
        const sA = isSweep ? -0.24 : isAir ? -0.55 : -Math.PI * 0.62;
        const eA = isSweep ? 0.54 : isAir ? 1.25 : Math.PI * 0.52;
        const w = computeSmearArcWindow(sA, eA, progress);

        // Colossal outer crimson plasma odachi aura
        ctx.globalAlpha = fade * 0.48;
        ctx.fillStyle = crimson;
        this.fillFacetedCrescent(ctx, 20, cy, rx, ry, rx * 0.62, ry * 0.6, -20, 0, w.startAng, w.endAng, 12);

        // Blazing golden boss overdrive trim arc
        ctx.globalAlpha = fade * 0.86;
        ctx.fillStyle = isEx || isSuper ? '#ffd700' : gold;
        this.fillFacetedCrescent(ctx, 28, cy, rx * 0.93, ry * 0.91, rx * 0.72, ry * 0.7, -12, 0, w.startAng + 0.03, w.endAng, 12);

        // Vivid scarlet inner blade wave
        ctx.globalAlpha = fade * 0.92;
        ctx.fillStyle = '#ff3b6b';
        this.fillFacetedCrescent(ctx, 34, cy, rx * 0.88, ry * 0.86, rx * 0.76, ry * 0.74, -8, 0, w.startAng + 0.05, w.endAng, 11);

        // White-hot razor odachi cleave edge
        ctx.globalAlpha = fade;
        ctx.fillStyle = coreCol;
        this.fillFacetedCrescent(ctx, 40, cy, rx * 0.86, ry * 0.84, rx * 0.79, ry * 0.77, -3, 0, w.startAng + 0.08, w.endAng, 11);

        // Crackling crimson & gold odachi sparks along active sweep arc
        const sparkCount = isLight ? 5 : 9;
        for (let i = 0; i < sparkCount; i++) {
          const ang = w.startAng + ((w.endAng - w.startAng) * i) / Math.max(1, sparkCount - 1);
          const dist = 0.82 + ((frameSeed + i * 7) % 5) * 0.06;
          const sx = Math.round(32 + Math.cos(ang) * rx * dist);
          const sy = Math.round(cy + Math.sin(ang) * ry * dist);
          ctx.fillStyle = i % 2 === 0 ? '#ffd700' : '#ff1e42';
          ctx.fillRect(sx, sy, 5, 4);
        }
        break;
      }

      case 'volt': {
        // VOLT: jagged cyan/volt-green electric fist shock-cones & arcing lightning crescents
        const outerCol = isEx ? '#ffd700' : '#00f5d4';
        const midCol = '#39ff14';
        const coreCol = '#ecfeff';

        if (isRisingSpecial || isKick || isSweep || isAir) {
          const cy = isSweep ? -24 : isRisingSpecial ? -102 : isAir ? -56 : -92;
          const rx = (isSuper ? 124 : isSweep ? 96 : isRisingSpecial ? 92 : 88) * snap;
          const ry = (isSuper ? 92 : isSweep ? 32 : isRisingSpecial ? 98 : 62) * snap;
          const sA = isRisingSpecial ? Math.PI * 0.24 : isSweep ? -0.22 : isAir ? -0.35 : -0.62;
          const eA = isRisingSpecial ? -Math.PI * 0.72 : isSweep ? 0.56 : isAir ? 1.25 : 0.62;
          const w = computeSmearArcWindow(sA, eA, progress);
          const arcMin = Math.min(w.startAng, w.endAng);
          const arcMax = Math.max(w.startAng, w.endAng);

          ctx.globalAlpha = fade * 0.48;
          ctx.fillStyle = outerCol;
          this.fillFacetedCrescent(ctx, 26, cy, rx, ry, rx * 0.56, ry * 0.56, -14, 0, arcMin, arcMax, 9);
          ctx.globalAlpha = fade * 0.82;
          ctx.fillStyle = midCol;
          this.fillFacetedCrescent(ctx, 32, cy, rx * 0.9, ry * 0.88, rx * 0.68, ry * 0.66, -8, 0, arcMin + 0.04, arcMax, 9);
          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          this.fillFacetedCrescent(ctx, 38, cy, rx * 0.84, ry * 0.82, rx * 0.76, ry * 0.74, -4, 0, arcMin + 0.08, arcMax, 8);
        } else {
          // Electric gauntlet shock-cone + crackling forward bolt
          const cy = isLight ? -112 : -106;
          const thrust = 0.82 + 0.26 * Math.min(1, progress * 2.5);
          const tipX = (isSuper ? 152 : isFireball ? 132 : isLight ? 104 : 134) * snap * thrust;
          const baseH = (isSuper ? 56 : isLight ? 24 : 38) * snap;
          const backX = 28;

          ctx.globalAlpha = fade * 0.46;
          ctx.fillStyle = outerCol;
          ctx.beginPath();
          ctx.moveTo(backX, cy - baseH);
          ctx.lineTo(tipX, cy);
          ctx.lineTo(backX, cy + baseH);
          ctx.lineTo(backX + 24, cy + baseH * 0.36);
          ctx.lineTo(backX + 12, cy);
          ctx.lineTo(backX + 24, cy - baseH * 0.36);
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = fade * 0.84;
          ctx.fillStyle = midCol;
          ctx.beginPath();
          ctx.moveTo(backX + 18, cy - baseH * 0.66);
          ctx.lineTo(tipX - 6, cy);
          ctx.lineTo(backX + 18, cy + baseH * 0.66);
          ctx.lineTo(backX + 38, cy);
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          ctx.beginPath();
          ctx.moveTo(backX + 34, cy - baseH * 0.3);
          ctx.lineTo(tipX + 4, cy);
          ctx.lineTo(backX + 34, cy + baseH * 0.3);
          ctx.lineTo(backX + 52, cy);
          ctx.closePath();
          ctx.fill();

          // Jagged lightning arc cracking across the shock-cone
          ctx.strokeStyle = coreCol;
          ctx.globalAlpha = fade * 0.92;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(backX + 8, cy - 8);
          ctx.lineTo(backX + (tipX - backX) * 0.35, cy + ((frameSeed % 2 === 0 ? 1 : -1) * 14));
          ctx.lineTo(backX + (tipX - backX) * 0.68, cy - ((frameSeed % 2 === 0 ? 1 : -1) * 12));
          ctx.lineTo(tipX + 6, cy);
          ctx.stroke();
        }

        // Electric pixel sparks
        for (let i = 0; i < (isLight ? 4 : 8); i++) {
          const sx = 34 + ((frameSeed * 19 + i * 21) % 94);
          const sy = (isSweep ? -24 : -92) + Math.sin(frameSeed * 0.8 + i * 2.1) * 40;
          ctx.globalAlpha = fade * 0.92;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#00f5d4' : '#39ff14';
          ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
        }
        break;
      }

      case 'hana': {
        // HANA: elongated pale-blue/aurora crystalline spear thrust lances & wide frost naginata crescents
        const outerCol = isEx ? '#ffd700' : '#c084fc';
        const midCol = '#7dd3fc';
        const coreCol = '#ffffff';

        if (isLight || isFireball) {
          // Piercing frost naginata thrust lance
          const cy = -98;
          const thrust = 0.8 + 0.28 * Math.min(1, progress * 2.5);
          const tipX = (isFireball ? 156 : 136) * snap * thrust;
          const halfH = (isFireball ? 24 : 18) * snap;
          const backX = 24;

          ctx.globalAlpha = fade * 0.48;
          ctx.fillStyle = outerCol;
          ctx.beginPath();
          ctx.moveTo(backX, cy - halfH);
          ctx.lineTo(tipX, cy);
          ctx.lineTo(backX, cy + halfH);
          ctx.lineTo(backX + 28, cy);
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = fade * 0.88;
          ctx.fillStyle = midCol;
          ctx.beginPath();
          ctx.moveTo(backX + 16, cy - halfH * 0.62);
          ctx.lineTo(tipX + 6, cy);
          ctx.lineTo(backX + 16, cy + halfH * 0.62);
          ctx.lineTo(backX + 38, cy);
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          ctx.fillRect(backX + 32, Math.round(cy - 2), Math.round(tipX - backX - 24), 4);
        } else {
          // Wide long-reach frost naginata crescent smear
          const cy = isSweep ? -22 : isAir ? -56 : isRisingSpecial ? -102 : -86;
          const rx = (isSuper ? 148 : isSweep ? 126 : 132) * snap;
          const ry = (isSuper ? 96 : isSweep ? 32 : 84) * snap;
          const sA = isSweep ? -0.22 : isAir ? -0.46 : isRisingSpecial ? Math.PI * 0.24 : -Math.PI * 0.58;
          const eA = isSweep ? 0.54 : isAir ? 1.24 : isRisingSpecial ? -Math.PI * 0.74 : Math.PI * 0.5;
          const w = computeSmearArcWindow(sA, eA, progress);
          const arcMin = Math.min(w.startAng, w.endAng);
          const arcMax = Math.max(w.startAng, w.endAng);

          ctx.globalAlpha = fade * 0.46;
          ctx.fillStyle = outerCol;
          this.fillFacetedCrescent(ctx, 22, cy, rx, ry, rx * 0.7, ry * 0.68, -16, 0, arcMin, arcMax, 11);
          ctx.globalAlpha = fade * 0.88;
          ctx.fillStyle = midCol;
          this.fillFacetedCrescent(ctx, 28, cy, rx * 0.94, ry * 0.92, rx * 0.76, ry * 0.74, -8, 0, arcMin + 0.03, arcMax, 11);
          ctx.globalAlpha = fade;
          ctx.fillStyle = coreCol;
          this.fillFacetedCrescent(ctx, 34, cy, rx * 0.9, ry * 0.88, rx * 0.83, ry * 0.81, -3, 0, arcMin + 0.06, arcMax, 10);

          // 4-point frost star glint at leading spear tip
          const gx = Math.round(34 + Math.cos(w.tipAng) * rx * 0.88);
          const gy = Math.round(cy + Math.sin(w.tipAng) * ry * 0.86);
          const gArm = (isSuper ? 24 : 18) * fade;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gx - gArm, gy);
          ctx.lineTo(gx + gArm, gy);
          ctx.moveTo(gx, gy - gArm);
          ctx.lineTo(gx, gy + gArm);
          ctx.stroke();
        }

        // Trailing crystalline frost shards
        for (let i = 0; i < (isLight ? 4 : 7); i++) {
          const sx = 38 + ((frameSeed * 15 + i * 25) % 102);
          const sy = (isSweep ? -22 : -88) + Math.sin(frameSeed * 0.6 + i * 1.8) * 38;
          ctx.globalAlpha = fade * 0.88;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#7dd3fc' : '#c084fc';
          ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
        }
        break;
      }

      case 'rexx': {
        // REXX: blazing vermilion/sunflare-gold wide katana fire crescents & solar draw streaks
        const outerCol = '#ff5722';
        const midCol = isEx || isSuper ? '#ffe57f' : '#ffd54f';
        const coreCol = '#fff8dc';
        const cy = isSweep ? -24 : isAir ? -58 : isRisingSpecial ? -100 : -86;
        const rx = (isSuper ? 148 : isLight ? 96 : isSweep ? 116 : 128) * snap;
        const ry = (isSuper ? 98 : isSweep ? 34 : isLight ? 52 : 84) * snap;
        const sA = isSweep ? -0.24 : isAir ? -0.52 : isRisingSpecial ? Math.PI * 0.24 : -Math.PI * 0.6;
        const eA = isSweep ? 0.56 : isAir ? 1.24 : isRisingSpecial ? -Math.PI * 0.74 : Math.PI * 0.5;
        const w = computeSmearArcWindow(sA, eA, progress);
        const arcMin = Math.min(w.startAng, w.endAng);
        const arcMax = Math.max(w.startAng, w.endAng);

        // Vermilion flame outer blade crescent
        ctx.globalAlpha = fade * 0.5;
        ctx.fillStyle = outerCol;
        this.fillFacetedCrescent(ctx, 22, cy, rx, ry, rx * 0.62, ry * 0.6, -18, 0, arcMin, arcMax, 11);

        // Sunflare-gold inner katana fire trail
        ctx.globalAlpha = fade * 0.88;
        ctx.fillStyle = midCol;
        this.fillFacetedCrescent(ctx, 30, cy, rx * 0.93, ry * 0.91, rx * 0.74, ry * 0.72, -10, 0, arcMin + 0.03, arcMax, 11);

        // White-gold razor leading edge
        ctx.globalAlpha = fade;
        ctx.fillStyle = coreCol;
        this.fillFacetedCrescent(ctx, 36, cy, rx * 0.89, ry * 0.87, rx * 0.81, ry * 0.79, -4, 0, arcMin + 0.06, arcMax, 10);

        // Solar draw streak ribbons & burning embers
        ctx.strokeStyle = midCol;
        ctx.globalAlpha = fade * 0.8;
        ctx.lineWidth = 2.5;
        const streakReach = 0.72 + 0.3 * Math.min(1, progress * 2.2);
        for (let i = 0; i < 3; i++) {
          const sy = cy - 20 + i * 20;
          ctx.beginPath();
          ctx.moveTo(16, sy + 6);
          ctx.lineTo(16 + (28 + rx * 0.72) * streakReach, sy - 10 * streakReach);
          ctx.stroke();
        }
        for (let i = 0; i < (isLight ? 4 : 8); i++) {
          const ex = 36 + ((frameSeed * 17 + i * 23) % 98);
          const ey = (isSweep ? -24 : -86) + Math.sin(frameSeed * 0.7 + i * 1.9) * 38;
          ctx.globalAlpha = fade * 0.92;
          ctx.fillStyle = i % 2 === 0 ? '#ffd54f' : '#ff5722';
          ctx.fillRect(Math.round(ex), Math.round(ey), 4, 4);
        }
        break;
      }
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Super attack choreography rendering (driven by superAnim.ts / superVfx.ts)
  // ---------------------------------------------------------------------------

  /** Draws a tinted sprite frame at the current transform origin (feet anchor). */
  private blitTinted(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    color: string,
    tintAlpha: number,
    dx = 0,
    dy = 0,
  ): void {
    const tinted = this.createTintedFrame(img, frameIndex, color, tintAlpha);
    ctx.drawImage(
      tinted,
      0,
      0,
      SPRITE_FRAME_SIZE,
      SPRITE_FRAME_SIZE,
      -ANCHOR_X + dx,
      -ANCHOR_Y + dy,
      SPRITE_DRAW_SIZE,
      SPRITE_DRAW_SIZE,
    );
  }

  /**
   * Choreographed afterimage ghosts trailing the super body (articulated earlier poses,
   * alternating palette, stepped opacity). Context is in facing-scaled fighter space.
   */
  private drawSuperGhosts(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    sf: SuperAnimFrame,
    proc: ProceduralPoseTransform,
  ): void {
    const choreo = sf.choreo;
    if (!choreo) return;
    for (let k = sf.ghostCount; k >= 1; k--) {
      const g = sampleSuperGhost(sf, k, this.superGhost);
      if (g.alpha <= 0.03) continue;
      const img = this.getSheet(fighter, g.sheet);
      if (!img) continue;
      ctx.save();
      ctx.translate(Math.round(proc.offsetX + g.offsetX), Math.round(proc.offsetY + g.offsetY));
      if (proc.rotate !== 0) ctx.rotate(proc.rotate);
      // Ghosts lean a touch harder than the body for a motion-smear read.
      ctx.transform(1, 0, proc.skewX * 1.2 - 0.02 * k, 1, 0, 0);
      ctx.scale(proc.scaleX * (1 + k * 0.025), proc.scaleY);
      this.applyBodyScale(ctx, fighter.fighterId, g.sheet, g.frameIndex);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (Math.ceil(g.alpha * 4) / 4) * 0.72;
      this.blitTinted(
        ctx,
        img,
        g.frameIndex,
        g.colorIndex === 0 ? choreo.palette.primary : choreo.palette.secondary,
        0.9,
      );
      ctx.restore();
    }
  }

  /**
   * Choreographed motion afterimages trailing the throw attacker (uses worn palette sheets
   * inside applyBodyScale so ghosts match idle proportions with zero shrinking).
   */
  private drawThrowGhosts(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    sample: ThrowAnimSample,
    proc: ProceduralPoseTransform,
  ): void {
    const pal = resolveThrowVfxPalette(fighter.fighterId, this.palettes[fighter.playerIndex]);
    for (let k = sample.ghostCount; k >= 1; k--) {
      const g = sampleThrowGhost(sample, k, this.throwGhost);
      if (!g.active || g.alpha <= 0.03) continue;
      const img = this.getSheet(fighter, g.sheet);
      if (!img) continue;
      ctx.save();
      ctx.translate(Math.round(proc.offsetX + g.offsetX), Math.round(proc.offsetY + g.offsetY));
      if (g.rotate !== 0) {
        const pivotY = proc.pivotY ?? 0;
        if (pivotY !== 0) {
          ctx.translate(0, pivotY);
          ctx.rotate(g.rotate);
          ctx.translate(0, -pivotY);
        } else {
          ctx.rotate(g.rotate);
        }
      }
      ctx.transform(1, 0, proc.skewX * 1.15 - 0.018 * k, 1, 0, 0);
      ctx.scale(proc.scaleX, proc.scaleY);
      this.applyBodyScale(ctx, fighter.fighterId, g.sheet, g.frameIndex);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (Math.ceil(g.alpha * 4) / 4) * 0.72;
      this.blitTinted(
        ctx,
        img,
        g.frameIndex,
        g.colorIndex === 0 ? pal.primary : pal.secondary,
        0.88,
      );
      ctx.restore();
    }
  }

  /**
   * Renders Kage's articulated shadow-clone sprite or Yumi's flash-step holo-clone sprite
   * inside applyBodyScale using the attacker's worn palette sheets.
   */
  private drawThrowClone(
    ctx: CanvasRenderingContext2D,
    attacker: FighterState,
    sample: ThrowAnimSample,
    scene: ThrowVfxScene,
  ): void {
    if (!sample.cloneActive || sample.cloneKind === 'none') return;
    const img = this.getSheet(attacker, sample.cloneSheet);
    if (!img) return;
    const pal = scene.palette;
    const worldX = clamp(
      attacker.x + sample.cloneRelX * attacker.facing,
      STAGE_LEFT_BOUND,
      STAGE_RIGHT_BOUND,
    );
    const worldY = attacker.y + sample.cloneRelY;
    const cloneFacing = attacker.facing * sample.cloneFacingSign;

    ctx.save();
    ctx.translate(Math.round(worldX), Math.round(worldY));
    ctx.scale(cloneFacing, 1);
    this.applyBodyScale(ctx, attacker.fighterId, sample.cloneSheet, sample.cloneFrame);
    ctx.imageSmoothingEnabled = false;

    if (sample.cloneKind === 'shadow') {
      ctx.globalAlpha = sample.cloneAlpha * 0.86;
      this.blitTinted(ctx, img, sample.cloneFrame, pal.shadow, 0.9);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = sample.cloneAlpha * 0.85;
      this.blitTinted(ctx, img, sample.cloneFrame, pal.primary, 0.72, -3, 0);
    } else {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = sample.cloneAlpha * 0.78;
      this.blitTinted(ctx, img, sample.cloneFrame, pal.primary, 0.92);
      ctx.globalAlpha = sample.cloneAlpha * 0.45;
      this.blitTinted(ctx, img, sample.cloneFrame, pal.secondary, 0.88, 3, 0);
    }
    ctx.restore();
  }

  /** Pulsing palette-colored silhouette rim around the super body (zero shadowBlur). */
  private drawSuperEnergyRim(
    ctx: CanvasRenderingContext2D,
    img: SpriteImage,
    frameIndex: number,
    sf: SuperAnimFrame,
  ): void {
    const choreo = sf.choreo;
    if (!choreo || sf.aura <= 0.05) return;
    const pulse = 0.82 + Math.sin(this.animTick * 0.7) * 0.18;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (sf.stage === 'finisher' || sf.stage === 'flash') {
      ctx.globalAlpha = 0.38 * sf.aura * pulse;
      const outer = this.createTintedFrame(img, frameIndex, choreo.palette.secondary, 1);
      for (let i = 0; i < 4; i++) {
        const ox = i === 0 ? -7 : i === 1 ? 7 : 0;
        const oy = i === 2 ? -7 : i === 3 ? 7 : 0;
        ctx.drawImage(
          outer,
          0,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X + ox,
          -ANCHOR_Y + oy,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      }
    }
    ctx.globalAlpha = 0.62 * sf.aura * pulse;
    const inner = this.createTintedFrame(img, frameIndex, choreo.palette.primary, 1);
    for (let i = 0; i < 4; i++) {
      const ox = i === 0 ? -3 : i === 1 ? 3 : 0;
      const oy = i === 2 ? -3 : i === 3 ? 3 : 0;
      ctx.drawImage(
        inner,
        0,
        0,
        SPRITE_FRAME_SIZE,
        SPRITE_FRAME_SIZE,
        -ANCHOR_X + ox,
        -ANCHOR_Y + oy,
        SPRITE_DRAW_SIZE,
        SPRITE_DRAW_SIZE,
      );
    }
    ctx.restore();
  }

  /** Back (behind fighters) or front (after projectiles) bespoke super VFX layer. */
  private drawSuperLayer(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    sf: SuperAnimFrame,
    front: boolean,
  ): void {
    const scene = this.superVfxScene;
    scene.tick = this.animTick;
    scene.calm = this.atmosphereFrame.calm;
    scene.fighterX = fighter.x;
    scene.fighterY = fighter.y;
    scene.boundsLeft = -this.viewOffsetX - STAGE_DRAW_PAD;
    scene.boundsWidth = STAGE_WIDTH + (this.viewOffsetX + STAGE_DRAW_PAD) * 2;
    const ci = getComboIntensity(
      superComboHits(this.superStartCombo[fighter.playerIndex], fighter.comboCount),
    );
    scene.comboScale = ci.superVfxScale;
    scene.comboParticles = ci.superParticleMultiplier;
    scene.comboFinisher = ci.superFinisherBoost;
    scene.comboTier = ci.tier;
    if (front) drawSuperFrontVfx(ctx, sf, scene);
    else drawSuperBackVfx(ctx, sf, scene);
  }

  /**
   * Sprite-based super phantoms: Yumi's holographic ghost silhouettes at each slash vertex and
   * Kage's articulated shadow clones dashing through the target from opposite angles.
   */
  private drawSuperPhantoms(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    sf: SuperAnimFrame,
  ): void {
    const choreo = sf.choreo;
    if (!choreo || (fighter.fighterId !== 'yumi' && fighter.fighterId !== 'kage')) return;
    const seg = this.superSegment;
    const p = choreo.palette;
    ctx.save();
    ctx.translate(Math.round(fighter.x), Math.round(fighter.y));
    ctx.scale(fighter.facing, 1);
    ctx.imageSmoothingEnabled = false;

    if (fighter.fighterId === 'yumi') {
      for (let s = 0; s < choreo.strikes.length; s++) {
        const st = choreo.strikes[s];
        const age = sf.timeline - st.frame;
        if (age < 0 || age >= st.life) continue;
        // Alternate dash-slash (specials 0) and cross-slash (attacks 1) holo silhouettes.
        const sheet: SpriteSheetKey = s % 2 === 0 ? 'specials' : 'attacks';
        const frameIndex = s % 2 === 0 ? 0 : 1;
        const img = this.getSheet(fighter, sheet);
        if (!img) continue;
        yumiSlashSegment(sf, s, seg);
        const fade = 1 - age / st.life;
        const dir = Math.cos(st.angle) >= 0 ? 1 : -1;
        for (let v = 0; v < 2; v++) {
          // Ghost at the start vertex lingers; the end-vertex ghost flashes in as the cut lands.
          if (v === 1 && age < 1) continue;
          const vx = v === 0 ? seg.x1 : seg.x2;
          const vy = clamp((v === 0 ? seg.y1 : seg.y2) + 120, -170, 0);
          ctx.save();
          ctx.translate(Math.round(vx), Math.round(vy));
          ctx.scale(v === 0 ? dir : -dir, 1);
          this.applyBodyScale(ctx, fighter.fighterId, sheet, frameIndex);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = (v === 0 ? 0.62 : 0.5) * fade;
          this.blitTinted(ctx, img, frameIndex, v === 0 ? p.primary : p.secondary, 0.92);
          ctx.restore();
        }
      }
    } else {
      // Kage: four clones, each with its own articulated pose and dash angle.
      for (let s = 0; s < 4; s++) {
        const st = choreo.strikes[s];
        const age = sf.timeline - st.frame;
        const waiting = sf.timeline >= 4 && age < 0;
        if (!waiting && (age < 0 || age >= st.life)) continue;
        const pose = KAGE_CLONE_POSES[s];
        const img = this.getSheet(fighter, pose.sheet);
        if (!img) continue;
        kageClonePath(sf, s, seg);
        const travel = waiting ? 0 : Math.min(1, (age + 1) / 3);
        const eased = 1 - (1 - travel) * (1 - travel);
        const cx = seg.x1 + (seg.x2 - seg.x1) * eased;
        const cy = clamp(seg.y1 + (seg.y2 - seg.y1) * eased + 120, -200, 0);
        const dir = seg.x2 >= seg.x1 ? 1 : -1;
        const fade = waiting ? 0.3 + (this.animTick % 6 < 3 ? 0.08 : 0) : 0.8 * (1 - age / st.life);
        ctx.save();
        ctx.translate(Math.round(cx), Math.round(cy));
        ctx.scale(dir, 1);
        if (!waiting) ctx.transform(1, 0, -0.22, 1, 0, 0);
        this.applyBodyScale(ctx, fighter.fighterId, pose.sheet, pose.frameIndex);
        ctx.globalAlpha = fade * 0.85;
        this.blitTinted(ctx, img, pose.frameIndex, p.shadow, 0.88);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fade;
        this.blitTinted(ctx, img, pose.frameIndex, s % 2 === 0 ? p.primary : p.secondary, 0.7, -3, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** Solid-color silhouette of a fighter in its current pose + body transform (impact frames). */
  private drawFighterSilhouette(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    color: string,
    alpha: number,
  ): void {
    const pose = this.resolveFighterPose(fighter);
    const img = this.getSheet(fighter, pose.sheet);
    if (!img) return;
    const proc = this.computeProceduralPoseTransform(
      fighter,
      this.getActiveMoveDef(fighter),
      this.getRawMoveId(fighter),
    );
    ctx.save();
    ctx.translate(Math.round(fighter.x), Math.round(fighter.y) + pose.offsetY);
    ctx.scale(fighter.facing, 1);
    ctx.translate(Math.round(proc.offsetX), Math.round(proc.offsetY));
    if (proc.rotate !== 0) {
      const pivotY = proc.pivotY ?? 0;
      if (pivotY !== 0) {
        ctx.translate(0, pivotY);
        ctx.rotate(proc.rotate);
        ctx.translate(0, -pivotY);
      } else {
        ctx.rotate(proc.rotate);
      }
    }
    if (proc.skewX !== 0) ctx.transform(1, 0, proc.skewX, 1, 0, 0);
    ctx.scale(proc.scaleX, proc.scaleY);
    this.applyBodyScale(ctx, fighter.fighterId, pose.sheet, pose.frameIndex);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
    this.blitTinted(ctx, img, pose.frameIndex, color, 1);
    ctx.restore();
  }

  /** Thick radial wedge rays (anime impact burst / manga speed lines). */
  private fillImpactRays(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    count: number,
    rIn: number,
    rOut: number,
    halfAngle: number,
    color: string,
    alpha: number,
    seed: number,
  ): void {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const h = ((seed + i * 2654435761) >>> 0) / 4294967296;
      const ang = (i / count) * Math.PI * 2 + h * 0.35;
      const r0 = rIn * (0.7 + h * 0.6);
      const r1 = rOut * (0.65 + h * 0.35);
      const w = halfAngle * (0.5 + h);
      ctx.moveTo(cx + Math.cos(ang - w) * r0, cy + Math.sin(ang - w) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang + w) * r0, cy + Math.sin(ang + w) * r0);
      ctx.closePath();
    }
    ctx.fill();
  }

  /**
   * Brief full-screen super impact frames:
   * - white: white-hot flash with radiating streaks
   * - flash: inverted frame — near-black screen, white silhouettes, palette burst rays
   * - ink:   manga frame — paper-white screen, black silhouettes, ink speed lines, crimson cut
   */
  private drawSuperImpactFrame(ctx: CanvasRenderingContext2D, state: GameState): void {
    const left = -this.viewOffsetX - STAGE_DRAW_PAD;
    const top = -STAGE_DRAW_PAD;
    const width = STAGE_WIDTH + (this.viewOffsetX + STAGE_DRAW_PAD) * 2;
    const height = STAGE_HEIGHT + STAGE_DRAW_PAD * 2;

    for (let i = 0; i < 2; i++) {
      const timer = this.superImpactTimer[i];
      if (timer <= 0) continue;
      const owner = state.fighters[i];
      const other = state.fighters[i === 0 ? 1 : 0];
      const palette = getSuperChoreography(owner.fighterId).palette;
      const duration = Math.max(1, this.superImpactDuration[i]);
      // Full strength on the first frame, then a stepped fade (softened under reduced motion).
      const calm = this.atmosphereFrame.calm;
      const life = timer >= duration ? 1 : Math.ceil((timer / duration) * 3) / 3;
      const a = clamp(this.superImpactStrength[i] * life * (calm ? 0.35 : 1), 0, 1);
      if (a <= 0.02) continue;
      const style = this.superImpactStyle[i];
      const ix = owner.x + owner.facing * 96;
      const iy = owner.y - 138;
      const seed = (this.superImpactKey[i] + 1) * 7919 + i * 104729;

      ctx.save();
      if (style === 'white') {
        ctx.globalCompositeOperation = 'lighter';
        // Focused radial flare around the impact point instead of a full-canvas strobe
        drawGlow(ctx, this.glows.hot(palette.hot), ix, iy, 360, 260, 0.52 * a);
        this.fillImpactRays(ctx, ix, iy, 20, 40, 900, 0.03, palette.primary, 0.55 * a, seed);
      } else if (style === 'flash') {
        ctx.globalAlpha = 0.86 * a;
        ctx.fillStyle = '#05030a';
        ctx.fillRect(left, top, width, height);
        ctx.globalCompositeOperation = 'lighter';
        this.fillImpactRays(ctx, ix, iy, 18, 60, 1000, 0.07, palette.primary, 0.75 * a, seed);
        this.fillImpactRays(ctx, ix, iy, 14, 40, 800, 0.04, palette.secondary, 0.75 * a, seed + 3);
        ctx.globalCompositeOperation = 'source-over';
        this.drawFighterSilhouette(ctx, other, '#ffffff', a);
        this.drawFighterSilhouette(ctx, owner, palette.hot, a);
      } else {
        ctx.globalAlpha = 0.93 * a;
        ctx.fillStyle = '#f2ede2';
        ctx.fillRect(left, top, width, height);
        this.fillImpactRays(ctx, ix, iy, 34, 120, 1100, 0.022, '#0b0a0c', 0.85 * a, seed);
        // Crimson diagonal cut slicing through the frame.
        ctx.globalAlpha = 0.92 * a;
        ctx.fillStyle = palette.primary;
        ctx.beginPath();
        ctx.moveTo(ix - 520, iy + 170);
        ctx.lineTo(ix + 520, iy - 190);
        ctx.lineTo(ix + 520, iy - 168);
        ctx.lineTo(ix - 520, iy + 186);
        ctx.closePath();
        ctx.fill();
        this.drawFighterSilhouette(ctx, other, '#050505', a);
        this.drawFighterSilhouette(ctx, owner, '#050505', a);
      }
      ctx.restore();
    }
  }

  private drawGuardBarrier(
    ctx: CanvasRenderingContext2D,
    crouching: boolean,
    impactFlash: boolean,
  ): void {
    const cx = 44;
    const cy = crouching ? -56 : -94;
    const pulse = 1 + Math.sin(this.animTick * 0.35) * 0.04;
    const r = (impactFlash ? 46 : 36) * pulse;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = impactFlash ? '#ffd700' : '#52ebff';
    ctx.fillStyle = impactFlash
      ? 'rgba(130, 245, 255, 0.34)'
      : 'rgba(0, 200, 255, 0.14)';
    ctx.lineWidth = impactFlash ? 3.5 : 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + Math.cos(angle) * r * 0.72;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle inner hex lattice spokes for sci-fi barrier readability
    ctx.strokeStyle = impactFlash ? 'rgba(255, 245, 190, 0.72)' : 'rgba(110, 242, 255, 0.36)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.56, cy);
    ctx.lineTo(cx + r * 0.56, cy);
    ctx.moveTo(cx, cy - r * 0.78);
    ctx.lineTo(cx, cy + r * 0.78);
    ctx.stroke();

    if (impactFlash) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      this.strokePolygon(ctx, cx, cy, r * 0.72, 6, -Math.PI / 6);
      // Forward deflection arc showing guard push
      ctx.strokeStyle = '#ffd700';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx - 4, cy, r * 0.94, -0.85, 0.85);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * NYX starblade: a star glint telegraphs the cut during startup, then one crescent per hit window
   * sweeps out to the edge of the real hitbox, so the slash you see is the slash that hits.
   * Colors come from the worn outfit; EX cuts are gold.
   */
  private drawNyxStarblade(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    move: MoveDefinition,
  ): void {
    const mf = fighter.moveFrame;
    const look = this.getLook(fighter);
    const blade = move.isEx ? '#ffd700' : look.accentColor;
    const edge = move.isEx ? look.accentColor : look.secondaryColor;
    const blinkFrame = move.teleports?.[0]?.frame ?? 0;
    // Low, launching and blink cuts travel upward; the rest come down
    const rises = move.id === 'specialDown' || move.id === 'exFollowup' || blinkFrame > 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Startup telegraph: a growing star at the blade hand (after a blink, once she has reappeared)
    if (mf >= blinkFrame && mf < move.startup) {
      const u = clamp((mf - blinkFrame + 1) / Math.max(1, move.startup - blinkFrame), 0, 1);
      const gx = rises ? 48 : 58;
      const gy = rises ? -56 : -122;
      this.strokeStarGlint(ctx, gx, gy, 16 + 34 * u, blade, 0.95 * u);
      this.strokeStarGlint(ctx, gx, gy, 8 + 18 * u, '#ffffff', u);
      ctx.globalAlpha = 0.75 * u;
      ctx.strokeStyle = edge;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(gx, gy, 14 + 34 * (1 - u), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (let i = 0; i < move.hitWindows.length; i++) {
      const win = move.hitWindows[i];
      const life = win.endFrame - win.startFrame + 5;
      const age = mf - win.startFrame;
      if (age < 0 || age >= life) continue;
      const progress = age / life;
      const fade = clamp(1.05 - progress * 0.95, 0, 1);
      const up = rises !== (i % 2 === 1 && !move.launcher);
      const w = up
        ? computeSmearArcWindow(Math.PI * 0.34, -Math.PI * 0.58, progress)
        : computeSmearArcWindow(-Math.PI * 0.58, Math.PI * 0.34, progress);
      const cx = 14;
      const cy = win.hitbox.offsetY;
      const rx = win.hitbox.offsetX + win.hitbox.width / 2 - cx;
      const ry = win.hitbox.height / 2;

      ctx.globalAlpha = fade * 0.42;
      ctx.fillStyle = blade;
      this.fillFacetedCrescent(ctx, cx, cy, rx, ry, rx * 0.62, ry * 0.66, -16, 0, w.startAng, w.endAng, 12);
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = edge;
      this.fillFacetedCrescent(ctx, cx, cy, rx * 0.98, ry * 0.97, rx * 0.8, ry * 0.82, -8, 0, w.startAng, w.endAng, 12);
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#ffffff';
      this.fillFacetedCrescent(ctx, cx, cy, rx * 0.97, ry * 0.96, rx * 0.89, ry * 0.9, -3, 0, w.startAng, w.endAng, 12);

      this.strokeStarGlint(
        ctx,
        cx + Math.cos(w.tipAng) * rx * 0.94,
        cy + Math.sin(w.tipAng) * ry * 0.93,
        (move.isEx ? 30 : 24) * fade,
        '#ffffff',
        fade,
      );

      // Stardust left hanging along the cut
      for (let k = 0; k < 7; k++) {
        const a = w.startAng + ((w.endAng - w.startAng) * k) / 6;
        const drift = 0.7 + ((k * 37) % 11) * 0.03 + progress * 0.14;
        const size = k % 3 === 0 ? 5 : 3;
        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = k % 2 === 0 ? '#ffffff' : blade;
        ctx.fillRect(
          Math.round(cx + Math.cos(a) * rx * drift),
          Math.round(cy + Math.sin(a) * ry * drift - progress * 10),
          size,
          size,
        );
      }
    }
    ctx.restore();
  }

  /** Crisp four-point star glint. */
  private strokeStarGlint(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    arm: number,
    color: string,
    alpha: number,
  ): void {
    if (arm <= 1 || alpha <= 0.01) return;
    const px = Math.round(x);
    const py = Math.round(y);
    const waist = Math.max(2, arm * 0.14);
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(px - arm, py);
    ctx.lineTo(px - waist, py - waist);
    ctx.lineTo(px, py - arm * 1.2);
    ctx.lineTo(px + waist, py - waist);
    ctx.lineTo(px + arm, py);
    ctx.lineTo(px + waist, py + waist);
    ctx.lineTo(px, py + arm * 1.2);
    ctx.lineTo(px - waist, py + waist);
    ctx.closePath();
    ctx.fill();
  }

  /** NYX blink: a dark eclipse disc with a bright corona snaps shut, scattering starlight. */
  private drawEclipseBlinkSpark(
    ctx: CanvasRenderingContext2D,
    sp: SparkInstance,
    t: number,
    alpha: number,
  ): void {
    const rim = sp.secondaryColor ?? '#00e5ff';
    const r = 58 * (1 - t) + 4;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha * 0.8;
    ctx.fillStyle = '#07021a';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.62, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = sp.color;
    ctx.lineWidth = 5 * (1 - t * 0.6);
    ctx.stroke();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.8, r * 1.14, 0, 0, Math.PI * 2);
    ctx.stroke();
    this.strokeStarGlint(ctx, 0, 0, 52 * (1 - t * 0.7), '#ffffff', alpha * 0.9);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + (sp.seed % 7) * 0.1;
      const d = 24 + t * (44 + (i % 3) * 14);
      this.strokeStarGlint(
        ctx,
        Math.cos(a) * d * 0.7,
        Math.sin(a) * d,
        i % 2 === 0 ? 9 : 6,
        i % 2 === 0 ? rim : sp.color,
        alpha,
      );
    }
    ctx.restore();
  }

  /** NYX starblade contact streak: a thin tapered cut with a star at its center. */
  private drawStarbladeSpark(
    ctx: CanvasRenderingContext2D,
    sp: SparkInstance,
    t: number,
    alpha: number,
  ): void {
    const big = sp.strength === 'super';
    const len = (big ? 170 : 92) * (0.7 + t * 0.45);
    const thick = (big ? 11 : 6) * (1 - t * 0.75);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.rotate(sp.facing * (big ? -0.5 : sp.seed % 2 === 0 ? -0.62 : 0.46));
    for (const [scale, color] of [
      [1, sp.color],
      [0.5, '#ffffff'],
    ] as const) {
      ctx.globalAlpha = alpha * (scale === 1 ? 0.8 : 1);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(0, -thick * scale);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, thick * scale);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    this.strokeStarGlint(ctx, 0, 0, (big ? 46 : 26) * (1 - t * 0.6), '#ffffff', alpha);
  }

  private drawKageDiveKickTrail(
    ctx: CanvasRenderingContext2D,
    isEx: boolean,
    moveFrame: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Diagonal velocity streak lines trailing up-behind Kage's dive kick
    const streakCount = isEx ? 5 : 3;
    for (let i = 0; i < streakCount; i++) {
      const offY = -66 + i * 16;
      const offX = 16 - i * 12;
      const len = (isEx ? 78 : 58) + ((moveFrame * 7 + i * 13) % 24);
      ctx.strokeStyle = isEx
        ? i % 2 === 0
          ? 'rgba(255, 215, 0, 0.72)'
          : 'rgba(16, 255, 136, 0.78)'
        : i % 2 === 0
          ? 'rgba(16, 255, 136, 0.72)'
          : 'rgba(91, 75, 255, 0.62)';
      ctx.lineWidth = isEx ? 4.5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(offX + 30, offY + 26);
      ctx.lineTo(offX - len * 0.75, offY - len * 0.65);
      ctx.stroke();
    }

    // Crisp emerald crescent arc slicing forward-downward
    ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.36)' : 'rgba(16, 255, 136, 0.32)';
    ctx.beginPath();
    ctx.arc(38, -46, isEx ? 56 : 46, -0.35, Math.PI * 0.68);
    ctx.arc(24, -58, isEx ? 36 : 30, Math.PI * 0.62, -0.3, true);
    ctx.closePath();
    ctx.fill();

    // Razor white-emerald leading edge
    ctx.fillStyle = isEx ? '#fff9cc' : '#c8ffe4';
    ctx.beginPath();
    ctx.arc(44, -42, isEx ? 48 : 39, -0.22, Math.PI * 0.62);
    ctx.arc(35, -51, isEx ? 37 : 31, Math.PI * 0.56, -0.18, true);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private drawRajaFlameAuraAndKneeBurst(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
  ): void {
    const moveId = fighter.currentMove;
    const f = fighter.moveFrame;
    const isEx = moveId === 'exSpecial1';

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Golden Tiger Knee curved impact arc (Tiger Knee Crush / EX Tiger Knee)
    if ((moveId === 'special1' || moveId === 'exSpecial1') && f >= 5 && f <= 19) {
      const arcR = isEx ? 72 : 58;
      // Outer crimson-amber fire arc
      ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.44)' : 'rgba(255, 149, 0, 0.42)';
      ctx.beginPath();
      ctx.arc(32, -78, arcR, -Math.PI * 0.52, Math.PI * 0.46);
      ctx.arc(14, -76, arcR * 0.62, Math.PI * 0.4, -Math.PI * 0.46, true);
      ctx.closePath();
      ctx.fill();

      // Inner blazing white-gold knee strike edge
      ctx.fillStyle = isEx ? '#fff9d6' : '#ffe680';
      ctx.beginPath();
      ctx.arc(38, -78, arcR * 0.86, -Math.PI * 0.44, Math.PI * 0.38);
      ctx.arc(26, -78, arcR * 0.68, Math.PI * 0.34, -Math.PI * 0.4, true);
      ctx.closePath();
      ctx.fill();

      // Trailing golden flame speed streaks
      for (let i = 0; i < (isEx ? 5 : 3); i++) {
        const sy = -104 + i * 16;
        const slen = (isEx ? 74 : 52) + ((f * 9 + i * 15) % 24);
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 215, 0, 0.78)' : 'rgba(230, 46, 61, 0.68)';
        ctx.lineWidth = isEx ? 4 : 3;
        ctx.beginPath();
        ctx.moveTo(28, sy);
        ctx.lineTo(28 - slen, sy + 10);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawKuroganeIaijutsuTrail(
    ctx: CanvasRenderingContext2D,
    isEx: boolean,
    moveFrame: number,
  ): void {
    const startup = isEx ? 7 : 11;
    const activeEnd = isEx ? 21 : 21;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    if (moveFrame < startup) {
      // Dramatic iaijutsu hilt charge glint cross!
      const prog = moveFrame / Math.max(1, startup);
      const arm = 24 + Math.sin(prog * Math.PI) * 52;
      ctx.strokeStyle = isEx ? '#ffd700' : '#ff1e42';
      ctx.lineWidth = isEx ? 5 : 4;
      ctx.beginPath();
      ctx.moveTo(14 - arm, -74);
      ctx.lineTo(14 + arm, -74);
      ctx.moveTo(14, -74 - arm * 0.85);
      ctx.lineTo(14, -74 + arm * 0.85);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14 - arm * 0.72, -74);
      ctx.lineTo(14 + arm * 0.72, -74);
      ctx.moveTo(14, -74 - arm * 0.6);
      ctx.lineTo(14, -74 + arm * 0.6);
      ctx.stroke();
    } else if (moveFrame <= activeEnd) {
      // Blazing horizontal crimson/gold iai-dash dimension slash ribbons
      const streakCount = isEx ? 6 : 4;
      for (let i = 0; i < streakCount; i++) {
        const sy = -114 + i * 16;
        const slen = (isEx ? 180 : 136) + ((moveFrame * 11 + i * 17) % 34);
        ctx.strokeStyle =
          i % 3 === 0
            ? 'rgba(255, 255, 255, 0.88)'
            : isEx && i % 2 === 1
              ? 'rgba(255, 215, 0, 0.82)'
              : 'rgba(255, 30, 66, 0.78)';
        ctx.lineWidth = i % 3 === 0 ? 3 : isEx ? 6 : 4.5;
        ctx.beginPath();
        ctx.moveTo(88, sy);
        ctx.lineTo(88 - slen, sy + (i % 2 === 0 ? -4 : 4));
        ctx.stroke();
      }

      // Sweeping crimson Odachi crescent edge
      ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.42)' : 'rgba(255, 30, 66, 0.42)';
      ctx.beginPath();
      ctx.arc(54, -80, isEx ? 84 : 72, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.arc(34, -80, isEx ? 56 : 48, Math.PI * 0.42, -Math.PI * 0.42, true);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fff0f4';
      ctx.beginPath();
      ctx.arc(62, -80, isEx ? 76 : 64, -Math.PI * 0.4, Math.PI * 0.4);
      ctx.arc(50, -80, isEx ? 62 : 52, Math.PI * 0.36, -Math.PI * 0.36, true);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: ProjectileState): void {
    ctx.save();
    ctx.translate(Math.round(proj.x), Math.round(proj.y));
    ctx.scale(proj.facing, 1);

    const pulse = 1 + Math.sin(proj.age * 0.55) * 0.1;
    const isSeismic =
      proj.visualType === 'seismicWave' || proj.visualType === 'exSeismicWave';
    const projLightColor =
      PROJECTILE_LIGHTS[proj.visualType]?.color ?? proj.colorPrimary ?? '#00e5ff';

    // Compact dark contrast backing halo + ground-skim floor streak (readable over bright stages)
    let backRx = 42;
    let backRy = 34;
    if (proj.visualType === 'infernoWave') {
      backRx = 68;
      backRy = 52;
    } else if (proj.visualType === 'exCrimsonHorizon') {
      backRx = 62;
      backRy = 68;
    } else if (proj.visualType === 'crimsonCrescent') {
      backRx = 50;
      backRy = 56;
    } else if (proj.visualType === 'exSolarWave' || proj.visualType === 'exPhaseSlash') {
      backRx = 50;
      backRy = 48;
    } else if (proj.visualType === 'exIceLance') {
      backRx = 58;
      backRy = 26;
    } else if (proj.visualType === 'iceLance') {
      backRx = 44;
      backRy = 20;
    } else if (proj.visualType === 'exVoltaicOrb') {
      backRx = 44;
      backRy = 44;
    } else if (proj.visualType === 'voltaicOrb') {
      backRx = 34;
      backRy = 34;
    } else if (proj.visualType === 'exEmberWave') {
      backRx = 50;
      backRy = 36;
    }

    if (isSeismic) {
      const floorLocalY = Math.round(GROUND_Y - proj.y);
      const isExS = proj.visualType === 'exSeismicWave';
      drawGlow(
        ctx,
        this.glows.ramp('proj-contrast', PROJ_CONTRAST_STOPS),
        0,
        floorLocalY + 2,
        isExS ? 68 : 50,
        14,
        0.34,
      );
      ctx.globalAlpha = 1;
    } else {
      drawGlow(
        ctx,
        this.glows.ramp('proj-contrast', PROJ_CONTRAST_STOPS),
        -4,
        0,
        backRx,
        backRy,
        0.32,
      );
      ctx.globalAlpha = 1;

      // Ground-skim reflection directly beneath low-flying projectiles (within 150px of GROUND_Y)
      const heightAboveGround = GROUND_Y - proj.y;
      if (heightAboveGround > 0 && heightAboveGround < 150) {
        const skim = 1 - heightAboveGround / 150;
        const floorLocalY = Math.round(heightAboveGround) + 4;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(
          ctx,
          this.glows.soft(projLightColor),
          -4,
          floorLocalY,
          backRx * 1.18,
          6 + skim * 5,
          skim * 0.34,
        );
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = skim * 0.26;
        ctx.fillRect(Math.round(-backRx * 0.55), floorLocalY - 1, Math.round(backRx * 1.1), 2);
        ctx.restore();
      }
    }

    if (
      proj.visualType === 'crimsonCrescent' ||
      proj.visualType === 'exCrimsonHorizon'
    ) {
      const isEx = proj.visualType === 'exCrimsonHorizon';
      const scaleR = isEx ? 1.28 : 1.0;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Trailing crimson/gold plasma blade echoes
      for (let t = 1; t <= (isEx ? 4 : 3); t++) {
        ctx.save();
        ctx.translate(-t * (isEx ? 18 : 15), 0);
        ctx.globalAlpha = (isEx ? 0.42 : 0.36) - t * 0.07;
        ctx.strokeStyle = isEx
          ? t % 2 === 0
            ? '#ffd700'
            : '#ff1e42'
          : t % 2 === 0
            ? '#ff4d6d'
            : '#b50b2a';
        ctx.lineWidth = (isEx ? 12 : 9) - t * 1.5;
        ctx.beginPath();
        ctx.arc(-14, 0, 56 * scaleR, -Math.PI * 0.47, Math.PI * 0.47);
        ctx.stroke();
        ctx.restore();
      }

      // Outer crimson-obsidian plasma aura (layered fills, zero shadowBlur)
      ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.32)' : 'rgba(255, 30, 66, 0.28)';
      ctx.beginPath();
      ctx.arc(-10, 0, 66 * scaleR * pulse, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.arc(-32, 0, 44 * scaleR * pulse, Math.PI * 0.46, -Math.PI * 0.46, true);
      ctx.closePath();
      ctx.fill();

      // Main blazing scarlet Odachi crescent wave
      ctx.fillStyle = isEx ? 'rgba(255, 30, 66, 0.72)' : 'rgba(255, 30, 66, 0.64)';
      ctx.beginPath();
      ctx.arc(-8, 0, 58 * scaleR * pulse, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.arc(-26, 0, 40 * scaleR * pulse, Math.PI * 0.44, -Math.PI * 0.44, true);
      ctx.closePath();
      ctx.fill();

      // Secondary golden horizon shockwave arc for EX Crimson Horizon
      if (isEx) {
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(-4, 0, 62 * scaleR * pulse, -Math.PI * 0.49, Math.PI * 0.49);
        ctx.stroke();

        // Twin horizontal crimson-gold plasma horizon beams flanking the shockwave
        ctx.fillStyle = 'rgba(255, 215, 0, 0.62)';
        ctx.fillRect(-74, -22, 92, 4);
        ctx.fillRect(-74, 18, 92, 4);
      }

      // Razor white-rose leading blade edge
      ctx.fillStyle = isEx ? '#fff8e0' : '#ffe5ec';
      ctx.beginPath();
      ctx.arc(-2, 0, 52 * scaleR * pulse, -Math.PI * 0.44, Math.PI * 0.44);
      ctx.arc(-14, 0, 42 * scaleR * pulse, Math.PI * 0.4, -Math.PI * 0.4, true);
      ctx.closePath();
      ctx.fill();

      // Crackling crimson & gold plasma sparks trailing off the blade wave
      const sparkCount = isEx ? 12 : 7;
      for (let i = 0; i < sparkCount; i++) {
        const sx = -12 - ((proj.age * 10 + i * 17) % (isEx ? 72 : 52));
        const sy = Math.sin(proj.age * 0.75 + i * 2.2) * (isEx ? 56 : 44);
        ctx.fillStyle = isEx
          ? i % 3 === 0
            ? '#ffd700'
            : i % 2 === 0
              ? '#ffffff'
              : '#ff1e42'
          : i % 2 === 0
            ? '#ff8aa0'
            : '#ff1e42';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 6 : 4, isEx ? 4 : 3);
      }

      ctx.restore();
    } else if (proj.visualType === 'seismicWave' || proj.visualType === 'exSeismicWave') {
      const isEx = proj.visualType === 'exSeismicWave';
      const baseW = isEx ? 78 : 56;
      const maxH = (isEx ? 96 : 68) * pulse;
      // Anchor pillars cleanly to GROUND_Y relative to proj.y
      const floorLocalY = Math.round(GROUND_Y - proj.y);

      // Ground fissure molten glow
      const fissure = isEx
        ? this.glows.ramp('fissure-ex', EX_FISSURE_STOPS)
        : this.glows.ramp('fissure', FISSURE_STOPS);
      drawGlow(ctx, fissure, 0, floorLocalY, baseW, 26, 1);
      ctx.globalAlpha = 1;

      // Trailing smaller ground shockwave ridges
      for (let t = 1; t <= (isEx ? 3 : 2); t++) {
        const tx = -t * (isEx ? 26 : 22);
        const th = maxH * (0.68 - t * 0.14);
        ctx.fillStyle = isEx ? 'rgba(255, 196, 48, 0.45)' : 'rgba(220, 48, 28, 0.42)';
        ctx.beginPath();
        ctx.moveTo(tx - 16, floorLocalY + 2);
        ctx.lineTo(tx - 2, floorLocalY - th);
        ctx.lineTo(tx + 14, floorLocalY + 2);
        ctx.closePath();
        ctx.fill();
      }

      // 3 jagged crimson-amber (or blazing golden-edged EX) tectonic pillars
      for (const p of SEISMIC_PILLARS) {
        const h = maxH * p.rise;
        const wob = Math.sin(proj.age * 0.8 + p.ox) * 3;
        // Outer golden edge aura for EX Seismic Wave
        if (isEx) {
          ctx.fillStyle = '#ffd700';
          ctx.beginPath();
          ctx.moveTo(p.ox - p.w * 0.68, floorLocalY + 3);
          ctx.lineTo(p.ox - p.w * 0.22, floorLocalY - h * 0.62);
          ctx.lineTo(p.ox + 5, floorLocalY - h - 7 + wob);
          ctx.lineTo(p.ox + p.w * 0.68, floorLocalY + 3);
          ctx.closePath();
          ctx.fill();
        }

        // Main jagged crimson-amber pillar body
        ctx.beginPath();
        ctx.moveTo(p.ox - p.w * 0.52, floorLocalY + 2);
        ctx.lineTo(p.ox - p.w * 0.16, floorLocalY - h * 0.58);
        ctx.lineTo(p.ox + 4, floorLocalY - h + wob);
        ctx.lineTo(p.ox + p.w * 0.5, floorLocalY + 2);
        ctx.closePath();
        // The path keeps its shape; only the unit-height gradient is stretched to the pillar.
        ctx.save();
        ctx.translate(0, floorLocalY);
        ctx.scale(1, h);
        ctx.fillStyle = this.gradients.get(isEx ? 'pillar-ex' : 'pillar', ctx, (c) => {
          const grad = c.createLinearGradient(0, -1, 0, 0);
          grad.addColorStop(0, isEx ? '#fff9cc' : '#ffcf5c');
          grad.addColorStop(0.35, isEx ? '#ff9914' : '#ff4d1a');
          grad.addColorStop(1, '#7a0e16');
          return grad;
        });
        ctx.fill();
        ctx.restore();

        // Bright molten core vein
        ctx.fillStyle = '#fff5d1';
        ctx.beginPath();
        ctx.moveTo(p.ox - 3, floorLocalY - 4);
        ctx.lineTo(p.ox + 3, floorLocalY - h * 0.82 + wob);
        ctx.lineTo(p.ox + 8, floorLocalY - 4);
        ctx.closePath();
        ctx.fill();
      }

      // Flying crisp pixel stone & amber sparks
      const debrisCount = isEx ? 9 : 6;
      for (let i = 0; i < debrisCount; i++) {
        const dx = -34 + ((proj.age * 9 + i * 17) % 72);
        const dy = floorLocalY - 12 - ((proj.age * 5 + i * 23) % Math.round(maxH));
        ctx.fillStyle = isEx && i % 2 === 0 ? '#ffd700' : i % 3 === 0 ? '#ffe066' : '#ff4d2e';
        ctx.fillRect(Math.round(dx), Math.round(dy), isEx ? 5 : 4, isEx ? 5 : 4);
      }
    } else if (proj.visualType === 'phaseSlash' || proj.visualType === 'exPhaseSlash') {
      const isEx = proj.visualType === 'exPhaseSlash';
      const scaleR = isEx ? 1.24 : 1.0;

      // Trailing crescent energy echoes
      for (let t = 1; t <= (isEx ? 4 : 3); t++) {
        ctx.save();
        ctx.translate(-t * 14, 0);
        ctx.globalAlpha = 0.36 - t * 0.07;
        ctx.strokeStyle = isEx
          ? t % 2 === 0
            ? '#ffd700'
            : '#00f0ff'
          : t % 2 === 0
            ? '#c04dff'
            : '#00e5ff';
        ctx.lineWidth = (isEx ? 9 : 7) - t;
        ctx.beginPath();
        ctx.arc(-8, 0, 34 * scaleR, -Math.PI * 0.44, Math.PI * 0.44);
        ctx.stroke();
        ctx.restore();
      }

      // Golden outer power rim for EX Phase Slash
      if (isEx) {
        ctx.fillStyle = 'rgba(255, 215, 0, 0.52)';
        ctx.beginPath();
        ctx.arc(-6, 0, 44 * scaleR * pulse, -Math.PI * 0.48, Math.PI * 0.48);
        ctx.arc(-18, 0, 30 * scaleR * pulse, Math.PI * 0.44, -Math.PI * 0.44, true);
        ctx.closePath();
        ctx.fill();
      }

      // Outer cyan/gold crescent soft halo (layered fill, zero shadowBlur for 60/120Hz mobile perf)
      ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.24)' : 'rgba(0, 229, 255, 0.22)';
      ctx.beginPath();
      ctx.arc(-8, 0, 44 * scaleR * pulse, -Math.PI * 0.49, Math.PI * 0.49);
      ctx.arc(-20, 0, 26 * scaleR * pulse, Math.PI * 0.44, -Math.PI * 0.44, true);
      ctx.closePath();
      ctx.fill();

      // Inner cyan/violet crescent glow
      ctx.fillStyle = isEx ? 'rgba(0, 240, 255, 0.46)' : 'rgba(0, 229, 255, 0.36)';
      ctx.beginPath();
      ctx.arc(-8, 0, 38 * scaleR * pulse, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.arc(-18, 0, 28 * scaleR * pulse, Math.PI * 0.42, -Math.PI * 0.42, true);
      ctx.closePath();
      ctx.fill();

      // Razor white-cyan blade core
      ctx.fillStyle = isEx ? '#fffdf0' : '#e8ffff';
      ctx.beginPath();
      ctx.arc(-4, 0, 33 * scaleR * pulse, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.arc(-12, 0, 26 * scaleR * pulse, Math.PI * 0.38, -Math.PI * 0.38, true);
      ctx.closePath();
      ctx.fill();

      // Electric edge pixel sparks
      const sparkCount = isEx ? 9 : 5;
      for (let i = 0; i < sparkCount; i++) {
        const sx = -10 - ((proj.age * 8 + i * 13) % (isEx ? 52 : 36));
        const sy = Math.sin(proj.age * 0.7 + i * 2.1) * (isEx ? 36 : 26);
        ctx.fillStyle = isEx
          ? i % 2 === 0
            ? '#ffd700'
            : '#ffffff'
          : i % 2 === 0
            ? '#ffffff'
            : '#c04dff';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 5 : 4, isEx ? 5 : 4);
      }
    } else if (proj.visualType === 'voltaicOrb' || proj.visualType === 'exVoltaicOrb') {
      const isEx = proj.visualType === 'exVoltaicOrb';
      const r = (isEx ? 32 : 23) * pulse;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Outer cyan/green electric corona glow
      ctx.fillStyle = isEx ? 'rgba(57, 255, 20, 0.28)' : 'rgba(0, 245, 212, 0.26)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // Inner pulsing plasma sphere
      ctx.fillStyle = isEx ? 'rgba(0, 245, 212, 0.74)' : 'rgba(0, 245, 212, 0.64)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // White-hot electric core
      ctx.fillStyle = '#ecfeff';
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.54, 0, Math.PI * 2);
      ctx.fill();

      // Crackling orbital Tesla ring
      ctx.strokeStyle = isEx ? '#ffd700' : '#39ff14';
      ctx.lineWidth = isEx ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.24, r * 0.72, proj.age * 0.22, 0, Math.PI * 2);
      ctx.stroke();

      // Forked lightning tendrils trailing behind orb
      const boltCount = isEx ? 4 : 3;
      const seed = Math.floor(proj.age / 2);
      for (let b = 0; b < boltCount; b++) {
        const yOff = (b - (boltCount - 1) * 0.5) * (isEx ? 14 : 11);
        const tailLen = (isEx ? 72 : 52) + ((seed + b * 7) % 16);
        ctx.strokeStyle = b % 2 === 0 ? '#00f5d4' : '#39ff14';
        ctx.lineWidth = isEx ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(4, yOff * 0.4);
        ctx.lineTo(-tailLen * 0.35, yOff + ((seed + b) % 2 === 0 ? 8 : -8));
        ctx.lineTo(-tailLen * 0.7, yOff - ((seed + b) % 2 === 0 ? 7 : -7));
        ctx.lineTo(-tailLen, yOff * 0.6);
        ctx.stroke();
      }

      // Trailing electric pixel sparks
      const sparkCount = isEx ? 10 : 6;
      for (let i = 0; i < sparkCount; i++) {
        const sx = -10 - ((proj.age * 9 + i * 15) % (isEx ? 68 : 48));
        const sy = Math.sin(proj.age * 0.65 + i * 1.9) * (r * 1.15);
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#00f5d4' : '#39ff14';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 5 : 4, isEx ? 5 : 4);
      }
      ctx.restore();
    } else if (proj.visualType === 'iceLance' || proj.visualType === 'exIceLance') {
      const isEx = proj.visualType === 'exIceLance';
      const len = (isEx ? 76 : 56) * pulse;
      const halfH = (isEx ? 18 : 13) * pulse;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Trailing frost mist wake
      ctx.fillStyle = isEx ? 'rgba(192, 132, 252, 0.32)' : 'rgba(125, 211, 252, 0.28)';
      ctx.beginPath();
      ctx.moveTo(len * 0.65, 0);
      ctx.lineTo(-len * 0.95, -halfH * 1.35);
      ctx.lineTo(-len * 0.65, 0);
      ctx.lineTo(-len * 0.95, halfH * 1.35);
      ctx.closePath();
      ctx.fill();

      // Faceted crystalline ice spearhead outer rim
      ctx.fillStyle = isEx ? '#c084fc' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(len * 0.85, 0);
      ctx.lineTo(0, -halfH);
      ctx.lineTo(-len * 0.72, -halfH * 0.38);
      ctx.lineTo(-len * 0.48, 0);
      ctx.lineTo(-len * 0.72, halfH * 0.38);
      ctx.lineTo(0, halfH);
      ctx.closePath();
      ctx.fill();

      // Pale cyan crystal body
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(len * 0.78, 0);
      ctx.lineTo(4, -halfH * 0.68);
      ctx.lineTo(-len * 0.45, 0);
      ctx.lineTo(4, halfH * 0.68);
      ctx.closePath();
      ctx.fill();

      // Pure white diamond spear ridge
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(len * 0.88, 0);
      ctx.lineTo(10, -halfH * 0.26);
      ctx.lineTo(-len * 0.28, 0);
      ctx.lineTo(10, halfH * 0.26);
      ctx.closePath();
      ctx.fill();

      // Leading tip 4-point ice glint
      const tipX = Math.round(len * 0.82);
      const arm = isEx ? 16 : 11;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tipX - arm, 0);
      ctx.lineTo(tipX + arm, 0);
      ctx.moveTo(tipX, -arm);
      ctx.lineTo(tipX, arm);
      ctx.stroke();

      // Trailing frost shards
      const shardCount = isEx ? 10 : 6;
      for (let i = 0; i < shardCount; i++) {
        const sx = -12 - ((proj.age * 10 + i * 17) % (isEx ? 78 : 54));
        const sy = Math.sin(proj.age * 0.55 + i * 2.2) * (halfH * 1.3);
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#7dd3fc' : '#c084fc';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 5 : 4, isEx ? 5 : 4);
      }
      ctx.restore();
    } else if (proj.visualType === 'solarWave' || proj.visualType === 'exSolarWave') {
      const isEx = proj.visualType === 'exSolarWave';
      const scaleR = isEx ? 1.26 : 1.0;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Trailing solar flame blade echoes
      for (let t = 1; t <= (isEx ? 4 : 3); t++) {
        ctx.save();
        ctx.translate(-t * (isEx ? 16 : 13), 0);
        ctx.globalAlpha = (isEx ? 0.42 : 0.36) - t * 0.07;
        ctx.strokeStyle = t % 2 === 0 ? '#ffd54f' : '#ff5722';
        ctx.lineWidth = (isEx ? 11 : 8) - t * 1.4;
        ctx.beginPath();
        ctx.arc(-10, 0, 42 * scaleR, -Math.PI * 0.46, Math.PI * 0.46);
        ctx.stroke();
        ctx.restore();
      }

      // Outer vermilion fire halo crescent
      ctx.fillStyle = isEx ? 'rgba(255, 213, 79, 0.34)' : 'rgba(255, 87, 34, 0.32)';
      ctx.beginPath();
      ctx.arc(-8, 0, 50 * scaleR * pulse, -Math.PI * 0.49, Math.PI * 0.49);
      ctx.arc(-26, 0, 32 * scaleR * pulse, Math.PI * 0.45, -Math.PI * 0.45, true);
      ctx.closePath();
      ctx.fill();

      // Main blazing vermilion-gold solar katana wave
      ctx.fillStyle = isEx ? 'rgba(255, 110, 38, 0.78)' : 'rgba(255, 87, 34, 0.72)';
      ctx.beginPath();
      ctx.arc(-6, 0, 44 * scaleR * pulse, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.arc(-20, 0, 30 * scaleR * pulse, Math.PI * 0.42, -Math.PI * 0.42, true);
      ctx.closePath();
      ctx.fill();

      // White-gold razor solar edge
      ctx.fillStyle = '#fff8dc';
      ctx.beginPath();
      ctx.arc(-2, 0, 38 * scaleR * pulse, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.arc(-11, 0, 30 * scaleR * pulse, Math.PI * 0.38, -Math.PI * 0.38, true);
      ctx.closePath();
      ctx.fill();

      // Trailing burning solar embers
      const emberCount = isEx ? 10 : 6;
      for (let i = 0; i < emberCount; i++) {
        const sx = -10 - ((proj.age * 9 + i * 15) % (isEx ? 64 : 44));
        const sy = Math.sin(proj.age * 0.65 + i * 2.0) * (isEx ? 42 : 30);
        ctx.fillStyle = i % 3 === 0 ? '#fff8dc' : i % 2 === 0 ? '#ffd54f' : '#ff5722';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 5 : 4, isEx ? 5 : 4);
      }
      ctx.restore();
    } else {
      // emberWave, exEmberWave, or huge super infernoWave
      const isSuper = proj.visualType === 'infernoWave';
      const isEx = proj.visualType === 'exEmberWave';
      const rx = (isSuper ? 56 : isEx ? 42 : 32) * pulse;
      const ry = (isSuper ? 44 : isEx ? 30 : 22) * pulse;

      // Trailing blazing embers
      const emberCount = isSuper ? 12 : isEx ? 10 : 7;
      for (let i = 0; i < emberCount; i++) {
        const dist = 16 + ((proj.age * 6 + i * 17) % (isSuper ? 95 : isEx ? 78 : 58));
        const oy = Math.sin(proj.age * 0.4 + i * 1.9) * (ry * 0.78);
        const sz = (isSuper ? 7 : isEx ? 6 : 4) * (1 - dist / (isSuper ? 110 : isEx ? 90 : 70));
        ctx.fillStyle = isEx
          ? i % 2 === 0
            ? '#ffd700'
            : '#fff5b8'
          : i % 2 === 0
            ? '#ffe066'
            : '#ff4d1a';
        ctx.globalAlpha = 0.88;
        ctx.fillRect(Math.round(-dist), Math.round(oy), Math.max(2, sz), Math.max(2, sz));
      }
      ctx.globalAlpha = 1;

      // Blazing golden corona rim for EX Ember Wave
      if (isEx) {
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(-rx * 0.08, 0, rx * 1.26, ry * 1.12, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Flame teardrop envelope
      const flameInner = isEx ? '#ffe97a' : proj.colorSecondary;
      const flameOuter = isEx ? '#ff9900' : proj.colorPrimary;
      ctx.save();
      ctx.scale(rx, rx);
      ctx.fillStyle = this.gradients.get(`flame:${flameInner}:${flameOuter}`, ctx, (c) => {
        const grad = c.createRadialGradient(0.15, 0, 0.1, 0, 0, 1.15);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.28, flameInner);
        grad.addColorStop(0.62, flameOuter);
        grad.addColorStop(1, 'rgba(255, 40, 10, 0)');
        return grad;
      });
      ctx.beginPath();
      ctx.ellipse(-0.15, 0, 1.35, (ry * 1.1) / rx, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Fiery core orb
      ctx.fillStyle = '#fffce0';
      ctx.beginPath();
      ctx.ellipse(rx * 0.15, 0, rx * 0.45, ry * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();

      // Leading energy shockwave arc for EX & Super waves
      if (isSuper || isEx) {
        ctx.strokeStyle = isEx ? 'rgba(255, 232, 102, 0.9)' : 'rgba(255, 240, 150, 0.75)';
        ctx.lineWidth = isEx ? 3.5 : 3;
        ctx.beginPath();
        ctx.arc(10, 0, ry * 1.06, -Math.PI * 0.46, Math.PI * 0.46);
        ctx.stroke();
      }
    }

    // Crisp trailing directional wake ring and slipstream chevrons on airborne projectiles
    if (!isSeismic) {
      const wakeCycle = (proj.age * 0.18) % 1;
      const wakeX = Math.round(-backRx * (0.68 + wakeCycle * 0.45));
      const wakeRx = Math.max(4, Math.round(backRy * 0.18));
      const wakeRy = Math.max(10, Math.round(backRy * (0.48 + wakeCycle * 0.26)));
      const wakeAlpha = (1 - wakeCycle) * 0.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = projLightColor;
      ctx.globalAlpha = wakeAlpha;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(wakeX, 0, wakeRx, wakeRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Trailing directional velocity chevron behind core
      const chevX = Math.round(-backRx * 0.52);
      const chevH = Math.max(8, Math.round(backRy * 0.44));
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(chevX - 10, -chevH);
      ctx.lineTo(chevX, 0);
      ctx.lineTo(chevX - 10, chevH);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawGroundDecals(ctx: CanvasRenderingContext2D): void {
    const lite = this.isLiteQuality();
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const d = this.groundDecals[i];
      if (!d.active) continue;
      const t = clamp(d.age / Math.max(1, d.maxAge), 0, 1);
      const fade = t < 0.25 ? 1 : Math.pow(1 - (t - 0.25) / 0.75, 1.4);
      if (fade <= 0.02) continue;

      ctx.save();
      ctx.translate(Math.round(d.x), Math.round(d.y));

      if (d.kind === 'scorch') {
        // Charred dark floor footprint + cooling ember rim
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#07060d';
        ctx.globalAlpha = fade * 0.56;
        ctx.beginPath();
        ctx.ellipse(0, 0, d.radiusX * 0.92, d.radiusY * 0.92, 0, 0, Math.PI * 2);
        ctx.fill();

        const emberGlow = Math.max(0, 1 - t * 1.45);
        if (emberGlow > 0.02) {
          ctx.globalCompositeOperation = 'lighter';
          drawGlow(ctx, this.glows.soft(d.color), 0, 0, d.radiusX * 1.12, d.radiusY * 1.35, emberGlow * 0.34);
          ctx.strokeStyle = d.accentColor;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = emberGlow * 0.55;
          ctx.beginPath();
          ctx.ellipse(0, 0, d.radiusX * (0.72 + t * 0.22), d.radiusY * (0.72 + t * 0.22), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (d.kind === 'frost') {
        // Perspective crystalline frost ring + angular ice star rays
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(ctx, this.glows.soft(d.color), 0, 0, d.radiusX * 1.05, d.radiusY * 1.2, fade * 0.26);
        ctx.strokeStyle = d.accentColor;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = fade * 0.52;
        ctx.beginPath();
        ctx.ellipse(0, 0, d.radiusX * 0.84, d.radiusY * 0.84, 0, 0, Math.PI * 2);
        ctx.stroke();
        const rays = lite ? 4 : 6;
        ctx.beginPath();
        for (let r = 0; r < rays; r++) {
          const ang = (r * Math.PI * 2) / rays + ((d.seed & 15) * 0.12);
          const len = d.radiusX * (r % 2 === 0 ? 0.98 : 0.72);
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len * 0.26);
        }
        ctx.stroke();
      } else if (d.kind === 'ripple') {
        // Concentric perspective water-surface impact ripples on rain-slick stages
        ctx.globalCompositeOperation = 'lighter';
        const expand = 0.62 + t * 0.58;
        ctx.strokeStyle = d.accentColor;
        ctx.lineWidth = 1.8 * fade;
        ctx.globalAlpha = fade * 0.54;
        ctx.beginPath();
        ctx.ellipse(0, 0, d.radiusX * expand, d.radiusY * expand, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (!lite) {
          const innerExpand = 0.36 + t * 0.44;
          ctx.strokeStyle = d.color;
          ctx.lineWidth = 1.3 * fade;
          ctx.globalAlpha = fade * 0.42;
          ctx.beginPath();
          ctx.ellipse(0, 0, d.radiusX * innerExpand, d.radiusY * innerExpand, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // 'crack': dark fractured core + jagged radiating stone cracks + brief impact fissure glint
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#060812';
        ctx.globalAlpha = fade * 0.52;
        ctx.beginPath();
        ctx.ellipse(0, 0, d.radiusX * 0.64, d.radiusY * 0.64, 0, 0, Math.PI * 2);
        ctx.fill();

        const rays = lite ? 4 : 6;
        ctx.strokeStyle = '#050712';
        ctx.lineWidth = 2.1;
        ctx.globalAlpha = fade * 0.68;
        ctx.beginPath();
        for (let r = 0; r < rays; r++) {
          const ang = (r * Math.PI * 2) / rays + ((d.seed & 31) * 0.08);
          const midLen = d.radiusX * 0.48;
          const endLen = d.radiusX * (0.85 + ((r * 7) % 3) * 0.12);
          const bend = (r % 2 === 0 ? 1 : -1) * 0.16;
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang + bend) * midLen, Math.sin(ang + bend) * midLen * 0.25);
          ctx.lineTo(Math.cos(ang) * endLen, Math.sin(ang) * endLen * 0.25);
        }
        ctx.stroke();

        const fissureGlow = Math.max(0, 1 - t * 2.2);
        if (fissureGlow > 0.02) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = d.accentColor;
          ctx.lineWidth = 1.2;
          ctx.globalAlpha = fissureGlow * 0.58;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawSlipRings(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_SLIP_RINGS; i++) {
      const ring = this.slipRings[i];
      if (!ring.active) continue;
      const t = clamp(ring.age / Math.max(1, ring.maxAge), 0, 1);
      const easeOut = 1 - (1 - t) * (1 - t);
      const alpha = (1 - t) * 0.72;
      if (alpha <= 0.02) continue;

      const rx = 14 + easeOut * (ring.maxRadiusX - 14);
      const ry = Math.max(3, rx * 0.22);
      const shiftX = ring.isDirectional ? -ring.facing * easeOut * 14 : 0;

      ctx.save();
      ctx.translate(Math.round(ring.x + shiftX), Math.round(ring.y));
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(1.1, 2.6 * (1 - t * 0.6));
      ctx.globalAlpha = alpha * 0.72;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = ring.accentColor;
      ctx.lineWidth = Math.max(0.8, 1.4 * (1 - t * 0.5));
      ctx.globalAlpha = alpha * 0.92;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.76, ry * 0.76, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawDustPuffs(
    ctx: CanvasRenderingContext2D,
    puffs: DustPuff[],
    stageId: StageId = 'neon_rooftop',
  ): void {
    if (puffs.length === 0) return;
    const stageAtmo = getStageAtmosphereProfile(stageId);
    const lite = this.isLiteQuality();
    ctx.save();
    for (const d of puffs) {
      const progress = 1 - d.life / Math.max(1, d.maxLife);
      const r = Math.max(3, Math.round(d.radius * (1 + progress * 0.55)));
      const px = Math.round(d.x / 2) * 2;
      const py = Math.round(d.y / 2) * 2;
      const alpha = clamp(d.alpha, 0, 0.85);
      const wideH = Math.round(r * 1.2);
      const tallW = Math.round(r * 1.3);

      // 1. Stage-tinted dark underside strip grounding the pixel cloud
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha * 0.44;
      ctx.fillStyle = stageAtmo.dustShadeColor;
      const underH = Math.max(2, Math.round(r * 0.42));
      ctx.fillRect(px - r, py + Math.round(r * 0.28), r * 2, underH);
      ctx.fillRect(px - Math.round(r * 0.6), py + Math.round(r * 0.55), Math.round(r * 1.2), Math.max(2, Math.round(r * 0.38)));

      // 2. Mid-tone stage-reactive pixel-blocky arcade dust cloud silhouette
      ctx.globalAlpha = alpha * 0.68;
      ctx.fillStyle = d.color ?? stageAtmo.dustBaseColor;
      ctx.fillRect(px - r, py - Math.round(r * 0.62), r * 2, wideH);
      ctx.fillRect(px - Math.round(tallW * 0.5), py - r, tallW, Math.round(r * 1.75));

      // 3. Stage-accented upper crown rim + crisp white specular pixel core (2-tone shaded volume)
      ctx.globalAlpha = alpha * 0.78;
      ctx.fillStyle = stageAtmo.dustAccentColor;
      const crownW = Math.max(3, Math.round(r * 0.95));
      const crownH = Math.max(2, Math.round(r * 0.42));
      ctx.fillRect(px - Math.round(crownW * 0.5), py - r + 1, crownW, crownH);

      ctx.globalAlpha = alpha * 0.88;
      ctx.fillStyle = '#ffffff';
      const core = Math.max(2, Math.round(r * 0.48));
      ctx.fillRect(px - Math.round(core * 0.5), py - Math.round(core * 0.72), core, core);

      // 4. Lightweight stage-style micro-accents (wet spray, embers, ice glint, electric static)
      if (!lite && progress < 0.72) {
        const microAlpha = alpha * (1 - progress / 0.72) * 0.8;
        if (stageAtmo.dustStyle === 'wet') {
          ctx.fillStyle = stageAtmo.dustAccentColor;
          ctx.globalAlpha = microAlpha;
          const spr = Math.round(r + 2 + progress * 5);
          ctx.fillRect(px - spr, py - r - 2, 2, 2);
          ctx.fillRect(px + spr - 2, py - r - 1, 2, 2);
        } else if (stageAtmo.dustStyle === 'ember') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = stageAtmo.dustAccentColor;
          ctx.globalAlpha = microAlpha * 0.9;
          const rise = Math.round(r + 3 + progress * 7);
          ctx.fillRect(px - 2, py - rise, 2, 2);
          ctx.fillRect(px + Math.round(r * 0.55), py - rise + 2, 2, 2);
        } else if (stageAtmo.dustStyle === 'ice') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = microAlpha * 0.85;
          const gy = py - r - 1;
          ctx.fillRect(px - 2, gy, 5, 1);
          ctx.fillRect(px, gy - 2, 1, 5);
        } else if (stageAtmo.dustStyle === 'electric') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = stageAtmo.dustAccentColor;
          ctx.globalAlpha = microAlpha * 0.9;
          const jx = (d.id & 1) === 0 ? -r - 2 : r + 1;
          ctx.fillRect(px + jx, py - Math.round(r * 0.5), 3, 1);
          ctx.fillRect(px + jx + 1, py - Math.round(r * 0.5) - 2, 1, 3);
        }
      }
    }
    ctx.restore();
  }

  private drawSparks(ctx: CanvasRenderingContext2D): void {
    for (const sp of this.sparks) {
      const t = sp.age / sp.maxAge;
      const alpha = Math.max(0, 1 - t);

      ctx.save();
      ctx.translate(Math.round(sp.x), Math.round(sp.y));

      if (sp.type === 'hitSpark') {
        const ci = this.activeComboIntensity;
        const baseSize =
          sp.strength === 'super'
            ? 84
            : sp.strength === 'special'
              ? 66
              : sp.strength === 'heavy'
                ? 54
                : 36;
        const size = baseSize * combineSparkScale(ci.sparkScale, sp.chainScale ?? 1);
        const rot = (sp.seed % 360) * (Math.PI / 180);
        const spikes = sp.strength === 'light' ? 6 : 8;

        // 0a. Brief deep-obsidian contrast backing core (first 35% of life) so sparks pop on bright stages
        if (t < 0.35) {
          const backFade = 1 - t / 0.35;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#050712';
          ctx.globalAlpha = backFade * 0.58;
          ctx.beginPath();
          for (let i = 0; i < spikes * 2; i++) {
            const r = i % 2 === 0 ? size * (0.62 + t * 0.44) : size * 0.24;
            const a = rot + (i * Math.PI) / spikes;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'lighter';

        // 0b. Tight additive impact core bloom on early frames (no shadowBlur, crisp on mobile)
        if (t < 0.42) {
          const bloomFade = 1 - t / 0.42;
          ctx.fillStyle = sp.color;
          ctx.globalAlpha = bloomFade * 0.32;
          ctx.beginPath();
          ctx.arc(0, 0, size * (0.58 + t * 0.45), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = bloomFade * 0.65;
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.24 * bloomFade + 4, 0, Math.PI * 2);
          ctx.fill();
        }

        // 1. Expanding outer accent shock ring + combo-escalated concentric shockwaves
        const ringCount = Math.max(1, ci.shockwaveRings);
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
          const ringScale = ci.shockwaveScale * (1 - rIdx * 0.16);
          ctx.strokeStyle = rIdx === 0 ? sp.color : ci.primaryColor;
          ctx.globalAlpha = alpha * (rIdx === 0 ? 0.94 : 0.68);
          ctx.lineWidth = (sp.strength === 'light' ? 3 : 4.5) * (1 - t * 0.55) * (rIdx === 0 ? 1 : 0.72);
          ctx.beginPath();
          ctx.arc(0, 0, size * ringScale * (0.34 + t * 0.92), 0, Math.PI * 2);
          ctx.stroke();
        }

        if (t < 0.72) {
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = (1 - t / 0.72) * 0.9;
          ctx.lineWidth = 2.6 * (1 - t * 0.5);
          ctx.beginPath();
          ctx.arc(0, 0, size * (0.18 + t * 0.64), 0, Math.PI * 2);
          ctx.stroke();
        }

        // 2. Radial anime impact streaks (tapered needle rays exploding outward)
        const streakCount = Math.min(
          16,
          (sp.strength === 'super' ? 12 : sp.strength === 'light' ? 6 : 9) + ci.sparkStreakBonus,
        );
        for (let i = 0; i < streakCount; i++) {
          const ang = rot + (i * Math.PI * 2) / streakCount + ((sp.seed >> (i % 8)) & 3) * 0.08;
          const innerR = size * (0.22 + t * 0.7);
          const outerR = size * (0.72 + ((i % 3) * 0.24) + t * 1.18);
          const halfW = (i % 2 === 0 ? 3.6 : 2.2) * (1 - t * 0.72);
          const nx = -Math.sin(ang) * halfW;
          const ny = Math.cos(ang) * halfW;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffe885' : sp.color;
          ctx.globalAlpha = alpha * (i % 2 === 0 ? 0.95 : 0.82);
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * innerR + nx, Math.sin(ang) * innerR + ny);
          ctx.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
          ctx.lineTo(Math.cos(ang) * innerR - nx, Math.sin(ang) * innerR - ny);
          ctx.closePath();
          ctx.fill();
        }

        // 3. Crisp anime starburst flash core
        ctx.fillStyle = t < 0.34 ? '#ffffff' : '#ffe885';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? size * (0.58 + t * 0.52) : size * 0.15;
          const a = rot + (i * Math.PI) / spikes;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // 4. Tapered directional anime impact slash flare (razor diamond lance + heavy cross glint)
        const slashLen = size * (1.02 + t * 0.88);
        const slashW = (sp.strength === 'light' ? 3.5 : 5.5) * (1 - t * 0.65);
        const tilt = sp.facing * 0.42;
        const ct = Math.cos(tilt);
        const st = Math.sin(tilt);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(-ct * slashLen, -st * slashLen);
        ctx.lineTo(-st * slashW, ct * slashW);
        ctx.lineTo(ct * slashLen, st * slashLen);
        ctx.lineTo(st * slashW, -ct * slashW);
        ctx.closePath();
        ctx.fill();

        if (sp.strength !== 'light' && t < 0.55) {
          const crossLen = slashLen * 0.52;
          const crossW = slashW * 0.62;
          ctx.fillStyle = sp.color;
          ctx.globalAlpha = (1 - t / 0.55) * 0.85;
          ctx.beginPath();
          ctx.moveTo(st * crossLen, -ct * crossLen);
          ctx.lineTo(ct * crossW, st * crossW);
          ctx.lineTo(-st * crossLen, ct * crossLen);
          ctx.lineTo(-ct * crossW, -st * crossW);
          ctx.closePath();
          ctx.fill();
        }

        // 5. Tapered velocity-aligned directional sparks spraying in knockback direction with gravity arc
        const particleCount = Math.min(
          18,
          (sp.strength === 'super' ? 14 : sp.strength === 'special' ? 12 : sp.strength === 'heavy' ? 10 : 6) +
            Math.min(4, ci.sparkParticleBonus),
        );
        const streakLenBase =
          sp.strength === 'super' ? 22 : sp.strength === 'special' ? 17 : sp.strength === 'heavy' ? 14 : 9;
        const streakWBase =
          sp.strength === 'super' ? 3.2 : sp.strength === 'special' ? 2.6 : sp.strength === 'heavy' ? 2.2 : 1.7;
        for (let i = 0; i < particleCount; i++) {
          const spread = ((i / Math.max(1, particleCount - 1)) - 0.5) * 1.68;
          const jitter = (((sp.seed >> (i % 12)) & 7) - 3.5) * 0.04;
          const ang = spread + jitter;
          const speed = size * (0.72 + ((sp.seed + i * 37) % 10) * 0.14);
          const dirX = sp.facing * Math.cos(ang);
          const dirY = Math.sin(ang) - 0.2;
          const px = dirX * speed * (0.24 + t * 1.48);
          const py = dirY * speed * (0.24 + t * 1.36) + t * t * 28;
          // Instantaneous velocity tangent along parabolic trajectory
          const vx = dirX * speed * 1.48;
          const vy = dirY * speed * 1.36 + 56 * t;
          const vMag = Math.hypot(vx, vy) || 1;
          const ux = vx / vMag;
          const uy = vy / vMag;
          const nx = -uy;
          const ny = ux;
          const len = streakLenBase * (0.7 + (i % 3) * 0.24) * (1 - t * 0.52);
          const halfW = streakWBase * (1 - t * 0.55);

          // Colored tapered trailing tail
          ctx.fillStyle = i % 2 === 0 ? '#ffe066' : sp.color;
          ctx.globalAlpha = alpha * 0.92;
          ctx.beginPath();
          ctx.moveTo(px + ux * 2, py + uy * 2);
          ctx.lineTo(px - ux * (len * 0.24) + nx * halfW, py - uy * (len * 0.24) + ny * halfW);
          ctx.lineTo(px - ux * len, py - uy * len);
          ctx.lineTo(px - ux * (len * 0.24) - nx * halfW, py - uy * (len * 0.24) - ny * halfW);
          ctx.closePath();
          ctx.fill();

          // Bright white leading tip
          const tipLen = len * 0.34;
          const tipW = halfW * 0.62;
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.moveTo(px + ux * 2.5, py + uy * 2.5);
          ctx.lineTo(px - ux * tipLen + nx * tipW, py - uy * tipLen + ny * tipW);
          ctx.lineTo(px - ux * tipLen - nx * tipW, py - uy * tipLen - ny * tipW);
          ctx.closePath();
          ctx.fill();
        }

        // 6. Mastery-tier combat spark accents (Tier 3 accent slash, Tier 5 dual-tone energy, Tier 10 24K gold glints)
        if (sp.masteryTier === 10) {
          if (t < 0.68) {
            ctx.strokeStyle = '#ffd84d';
            ctx.globalAlpha = (1 - t / 0.68) * 0.85;
            ctx.lineWidth = 2.6 * (1 - t * 0.45);
            ctx.beginPath();
            ctx.arc(0, 0, size * (0.42 + t * 0.86), 0, Math.PI * 2);
            ctx.stroke();
          }
          for (let g = 0; g < 4; g++) {
            const ang = rot + (g * Math.PI) / 2 + Math.PI / 4;
            const dist = size * (0.36 + t * 0.92);
            this.drawPixelDiamondGlint(
              ctx,
              Math.cos(ang) * dist,
              Math.sin(ang) * dist,
              Math.round(4 + (1 - t) * 4),
              '#ffd84d',
              '#fffbe0',
              alpha * 0.95,
            );
          }
        } else if (sp.masteryTier === 5) {
          const sec = sp.secondaryColor ?? '#ffffff';
          if (t < 0.62) {
            ctx.strokeStyle = sec;
            ctx.globalAlpha = (1 - t / 0.62) * 0.72;
            ctx.lineWidth = 2.2 * (1 - t * 0.45);
            ctx.beginPath();
            ctx.arc(0, 0, size * (0.46 + t * 0.82), 0, Math.PI * 2);
            ctx.stroke();
          }
          for (let g = 0; g < 3; g++) {
            const ang = rot + (g * Math.PI * 2) / 3;
            const dist = size * (0.34 + t * 0.84);
            this.drawPixelDiamondGlint(
              ctx,
              Math.cos(ang) * dist,
              Math.sin(ang) * dist,
              Math.round(3 + (1 - t) * 3),
              g % 2 === 0 ? sp.color : sec,
              '#ffffff',
              alpha * 0.88,
            );
          }
        } else if (sp.masteryTier === 3 && t < 0.55) {
          const edgeFade = 1 - t / 0.55;
          const crossLen = size * (0.78 + t * 0.62);
          ctx.strokeStyle = sp.color;
          ctx.globalAlpha = edgeFade * 0.84;
          ctx.lineWidth = 2.4 * edgeFade;
          ctx.beginPath();
          ctx.moveTo(-crossLen * 0.6, -crossLen * 0.32);
          ctx.lineTo(crossLen * 0.6, crossLen * 0.32);
          ctx.moveTo(-crossLen * 0.32, crossLen * 0.6);
          ctx.lineTo(crossLen * 0.32, -crossLen * 0.6);
          ctx.stroke();
        }

        // 7. Fighter elemental impact personality overlay (capped <= 6 ops, halved on lite/mobile)
        if (sp.fighterId) {
          this.drawElementalHitOverlay(ctx, sp, size, t, alpha, rot, this.isLiteQuality());
        }

        // 8. Perspective floor shockwave ellipse on grounded heavy/special/super strikes
        if (sp.strength !== 'light') {
          this.drawGroundImpactShockwave(ctx, sp, t, alpha);
        }
      } else if (sp.type === 'parrySpark' || sp.type === 'parry') {
        // Crisp anamorphic cyan/gold parry lens-flare + obsidian inner contrast rim + harmonic ring
        const rOuter = 20 + t * 78;
        const rInner = 12 + t * 50;
        const starR = 58 * (1 - t * 0.52);
        const flareW = 96 * (0.45 + (1 - t) * 0.85);
        const flareH = 6.5 * (1 - t * 0.7);

        // Obsidian inner star contrast rim on first 35% of life
        if (t < 0.35) {
          const backFade = 1 - t / 0.35;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#050712';
          ctx.globalAlpha = backFade * 0.58;
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const r = i % 2 === 0 ? starR * 1.16 : starR * 0.28;
            const a = (i * Math.PI) / 4;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = backFade * 0.42;
          ctx.beginPath();
          ctx.moveTo(-flareW * 0.85, 0);
          ctx.lineTo(0, -flareH * 1.5);
          ctx.lineTo(flareW * 0.85, 0);
          ctx.lineTo(0, flareH * 1.5);
          ctx.closePath();
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'lighter';

        // Crisp cyan core bloom on early frames
        if (t < 0.45) {
          const cf = 1 - t / 0.45;
          ctx.fillStyle = '#00f5ff';
          ctx.globalAlpha = cf * 0.36;
          ctx.beginPath();
          ctx.arc(0, 0, 44 * (0.6 + t * 0.8), 0, Math.PI * 2);
          ctx.fill();
        }

        // Anamorphic horizontal & subtle vertical lens-flare cross (unmistakable parry read)
        ctx.fillStyle = '#00f5ff';
        ctx.globalAlpha = alpha * 0.78;
        ctx.beginPath();
        ctx.moveTo(-flareW, 0);
        ctx.lineTo(0, -flareH);
        ctx.lineTo(flareW, 0);
        ctx.lineTo(0, flareH);
        ctx.closePath();
        ctx.fill();

        const vFlare = flareW * 0.48;
        ctx.fillStyle = '#ffd700';
        ctx.globalAlpha = alpha * 0.55;
        ctx.beginPath();
        ctx.moveTo(0, -vFlare);
        ctx.lineTo(flareH * 0.65, 0);
        ctx.lineTo(0, vFlare);
        ctx.lineTo(-flareH * 0.65, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(-flareW * 0.74, 0);
        ctx.lineTo(0, -flareH * 0.45);
        ctx.lineTo(flareW * 0.74, 0);
        ctx.lineTo(0, flareH * 0.45);
        ctx.closePath();
        ctx.fill();

        // Secondary thin harmonic shock ring expanding cleanly outside the octagon
        const rHarmonic = 18 + t * 96;
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = t < 0.35 ? '#ffffff' : '#aefbff';
        ctx.lineWidth = 1.8 * (1 - t * 0.55);
        ctx.beginPath();
        ctx.arc(0, 0, rHarmonic, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 4.2 * (1 - t * 0.5);
        this.strokePolygon(ctx, 0, 0, rOuter, 8, Math.PI / 8 - t * 0.35);

        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 2.8 * (1 - t * 0.4);
        this.strokePolygon(ctx, 0, 0, rInner, 4, t * 0.85);

        // Bright 4-point geometric star flash
        ctx.fillStyle = t < 0.4 ? '#ffffff' : '#aefbff';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? starR : starR * 0.18;
          const a = (i * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // Golden & cyan diamond shards flying outward
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + Math.PI / 6;
          const d = 20 + t * 72;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const sx = ca * d;
          const sy = sa * d;
          const shardLen = 7 * (1 - t * 0.45);
          const shardW = 2.6 * (1 - t * 0.45);
          ctx.fillStyle = i % 2 === 0 ? '#ffd700' : '#00f5ff';
          ctx.beginPath();
          ctx.moveTo(sx + ca * shardLen, sy + sa * shardLen);
          ctx.lineTo(sx - sa * shardW, sy + ca * shardW);
          ctx.lineTo(sx - ca * shardLen * 0.7, sy - sa * shardLen * 0.7);
          ctx.lineTo(sx + sa * shardW, sy - ca * shardW);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'throwTech') {
        // Sharp metallic amber/white X-clash burst with brief dark backing
        const arm = 24 + t * 56;
        if (t < 0.32) {
          const backFade = 1 - t / 0.32;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = backFade * 0.54;
          ctx.strokeStyle = '#050712';
          ctx.lineWidth = 13 * (1 - t * 0.4);
          ctx.beginPath();
          ctx.moveTo(-arm, -arm);
          ctx.lineTo(arm, arm);
          ctx.moveTo(arm, -arm);
          ctx.lineTo(-arm, arm);
          ctx.stroke();
        }

        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        // Metallic amber shock ring
        ctx.strokeStyle = '#ffb703';
        ctx.lineWidth = 3 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, 14 + t * 44, 0, Math.PI * 2);
        ctx.stroke();

        // Bold X-clash blades (amber outer, white razor core)
        ctx.strokeStyle = '#ff9f1c';
        ctx.lineWidth = 8 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(-arm, -arm);
        ctx.lineTo(arm, arm);
        ctx.moveTo(arm, -arm);
        ctx.lineTo(-arm, arm);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.5 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.moveTo(-arm * 0.92, -arm * 0.92);
        ctx.lineTo(arm * 0.92, arm * 0.92);
        ctx.moveTo(arm * 0.92, -arm * 0.92);
        ctx.lineTo(-arm * 0.92, arm * 0.92);
        ctx.stroke();

        // Tapered metallic sparks flying radially
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + 0.25;
          const d = 14 + t * 68;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const px = ca * d;
          const py = sa * d;
          const sLen = 10 * (1 - t * 0.5);
          const sW = 2.1 * (1 - t * 0.5);
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#ffd166';
          ctx.beginPath();
          ctx.moveTo(px + ca * 2, py + sa * 2);
          ctx.lineTo(px - sa * sW, py + ca * sW);
          ctx.lineTo(px - ca * sLen, py - sa * sLen);
          ctx.lineTo(px + sa * sW, py - ca * sW);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'wallBounce') {
        // Dark-backed vertical fracture fissure decal + wall shockwave + angular rubble chunks
        const dir = sp.facing; // Points inward away from wall
        const crackAngles = [-1.15, -0.55, 0.05, 0.65, 1.2];

        // Dark etched wall fracture fissure backing at the wall plane
        if (t < 0.55) {
          const crackFade = 1 - t / 0.55;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = crackFade * 0.66;
          ctx.strokeStyle = '#050712';
          ctx.lineWidth = 6.5 * (1 - t * 0.3);
          for (let i = 0; i < crackAngles.length; i++) {
            const ang = crackAngles[i];
            const len = (32 + (i % 3) * 20) * (0.45 + t * 0.65);
            const midX = dir * Math.cos(ang) * len * 0.5;
            const midY = Math.sin(ang) * len * 0.5 + (i % 2 === 0 ? 6 : -6);
            const endX = dir * Math.cos(ang) * len;
            const endY = Math.sin(ang) * len;
            ctx.beginPath();
            ctx.moveTo(-dir * 2, 0);
            ctx.lineTo(midX, midY);
            ctx.lineTo(endX, endY);
            ctx.stroke();
          }
          // Vertical impact fissure seam along wall edge
          ctx.fillStyle = '#050712';
          ctx.beginPath();
          ctx.moveTo(0, -34 * (0.6 + t * 0.5));
          ctx.lineTo(dir * 7, 0);
          ctx.lineTo(0, 34 * (0.6 + t * 0.5));
          ctx.lineTo(-dir * 3, 0);
          ctx.closePath();
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        // Tall vertical shockwave arc along the wall plane
        const ry = 34 + t * 88;
        const rx = 12 + t * 34;
        ctx.strokeStyle = '#ff9f1c';
        ctx.lineWidth = 5 * (1 - t * 0.55);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.ellipse(dir * 4, 0, rx * 0.55, ry * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Glowing fracture crack veins over the dark fissures
        ctx.strokeStyle = t < 0.35 ? '#ffffff' : '#ff6b1a';
        ctx.lineWidth = 2.6;
        for (let i = 0; i < crackAngles.length; i++) {
          const ang = crackAngles[i];
          const len = (30 + (i % 3) * 19) * (0.45 + t * 0.65);
          const midX = dir * Math.cos(ang) * len * 0.5;
          const midY = Math.sin(ang) * len * 0.5 + (i % 2 === 0 ? 6 : -6);
          const endX = dir * Math.cos(ang) * len;
          const endY = Math.sin(ang) * len;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(midX, midY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
        }

        // Angular faceted rubble chunks ejecting inward with parabolic drop
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 8; i++) {
          const vx = dir * (14 + t * (48 + ((sp.seed + i * 19) % 36)));
          const vy = (i - 3.5) * (9 + t * 22) + t * t * 34;
          const rSz = (4.5 + (i % 3) * 1.8) * (1 - t * 0.35);
          const rotChunk = (sp.seed + i * 2.1) + t * 5.2;
          const ca = Math.cos(rotChunk);
          const sa = Math.sin(rotChunk);
          ctx.globalAlpha = alpha * 0.92;
          ctx.fillStyle = i % 3 === 0 ? '#2b2433' : i % 2 === 0 ? '#ff7b29' : '#ffd166';
          ctx.beginPath();
          ctx.moveTo(vx + ca * rSz, vy + sa * rSz);
          ctx.lineTo(vx - sa * rSz * 0.72, vy + ca * rSz * 0.72);
          ctx.lineTo(vx - ca * rSz * 0.85, vy - sa * rSz * 0.85);
          ctx.lineTo(vx + sa * rSz * 0.55, vy - ca * rSz * 0.55);
          ctx.closePath();
          ctx.fill();
        }

        // Perspective floor shockwave ring underneath wall-bounce impact
        this.drawGroundImpactShockwave(ctx, sp, t, alpha);
      } else if (sp.type === 'counter') {
        // Dramatic crimson/gold high-impact elliptical shock-ring + razor needles for COUNTER HIT
        const r1 = 24 + t * 94;
        const r2 = 15 + t * 62;

        // Dark contrast backing core on first 35% of life
        if (t < 0.35) {
          const backFade = 1 - t / 0.35;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#050712';
          ctx.globalAlpha = backFade * 0.58;
          ctx.beginPath();
          for (let i = 0; i < 16; i++) {
            const r = i % 2 === 0 ? r1 * 0.86 : r2 * 0.52;
            const a = (i * Math.PI) / 8 + 0.18;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'lighter';

        if (t < 0.35) {
          const cf = 1 - t / 0.35;
          ctx.fillStyle = '#ff2244';
          ctx.globalAlpha = cf * 0.34;
          ctx.beginPath();
          ctx.arc(0, 0, 50 * (0.6 + t), 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ff2244';
        ctx.lineWidth = 5.5 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.ellipse(0, 0, r1 * 1.12, r1 * 0.84, -0.18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 3.2 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, r2, 0, Math.PI * 2);
        ctx.stroke();

        if (t < 0.55) {
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = (1 - t / 0.55) * 0.9;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(0, 0, r2 * 0.64, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Sharp crimson-gold tapered radial needles
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI * 2) / 10 + 0.18;
          const inR = r2 * 0.42;
          const outR = r1 * (i % 2 === 0 ? 1.24 : 0.98);
          const w = (i % 2 === 0 ? 3.5 : 2.2) * (1 - t * 0.65);
          const nx = -Math.sin(a) * w;
          const ny = Math.cos(a) * w;
          ctx.fillStyle = t < 0.3 ? '#ffffff' : i % 2 === 0 ? '#ffd700' : '#ff3b52';
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * inR + nx, Math.sin(a) * inR + ny);
          ctx.lineTo(Math.cos(a) * outR, Math.sin(a) * outR);
          ctx.lineTo(Math.cos(a) * inR - nx, Math.sin(a) * inR - ny);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'exFlash') {
        // Blazing golden EX activation burst with brief contrast diamond
        const r = 18 + t * 72;
        if (t < 0.32) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = (1 - t / 0.32) * 0.48;
          ctx.strokeStyle = '#050712';
          ctx.lineWidth = 9 * (1 - t * 0.4);
          this.strokePolygon(ctx, 0, 0, r, 4, 0);
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 4 * (1 - t * 0.5);
        this.strokePolygon(ctx, 0, 0, r, 4, 0);
        ctx.strokeStyle = '#fff7b2';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();

        // 4 cardinal golden activation needles
        const arm = r * 1.12;
        const w = 3.2 * (1 - t * 0.6);
        ctx.fillStyle = t < 0.35 ? '#ffffff' : '#ffd700';
        ctx.beginPath();
        ctx.moveTo(-arm, 0);
        ctx.lineTo(0, -w);
        ctx.lineTo(arm, 0);
        ctx.lineTo(0, w);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, -arm);
        ctx.lineTo(w, 0);
        ctx.lineTo(0, arm);
        ctx.lineTo(-w, 0);
        ctx.closePath();
        ctx.fill();
      } else if (sp.type === 'armorHit') {
        // Heavy amber metallic armor absorption spark with dark hex backing
        const r = 16 + t * 44;
        if (t < 0.32) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = (1 - t / 0.32) * 0.5;
          ctx.strokeStyle = '#050712';
          ctx.lineWidth = 8;
          this.strokeHexagon(ctx, 0, 0, r);
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffb703';
        ctx.lineWidth = 3.8 * (1 - t * 0.4);
        this.strokeHexagon(ctx, 0, 0, r);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        this.strokeHexagon(ctx, 0, 0, r * 0.6);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          const d0 = r * 0.75;
          const d1 = r * 1.25;
          ctx.strokeStyle = i % 2 === 0 ? '#ffffff' : '#ffd166';
          ctx.lineWidth = 2.4 * (1 - t * 0.5);
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * d0, Math.sin(a) * d0);
          ctx.lineTo(Math.cos(a) * d1, Math.sin(a) * d1);
          ctx.stroke();
        }
      } else if (sp.type === 'blockSpark') {
        // Crisp cyan & gold hexagonal guard barrier rings + dark contrast ring + 6 angular hex shield shards
        const r1 = 22 + t * 48;
        const r2 = 13 + t * 30;
        const deflectCenterAng = sp.facing >= 0 ? Math.PI : 0;

        // Subtle obsidian contrast ring behind the cyan/gold lattice on early frames
        if (t < 0.36) {
          const backFade = 1 - t / 0.36;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = backFade * 0.52;
          ctx.strokeStyle = '#050712';
          ctx.lineWidth = 8.5 * (1 - t * 0.35);
          this.strokeHexagon(ctx, 0, 0, r1);
        }

        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        if (t < 0.35) {
          ctx.fillStyle = '#4de8ff';
          ctx.globalAlpha = (1 - t / 0.35) * 0.28;
          ctx.beginPath();
          ctx.arc(0, 0, 32 * (0.7 + t * 0.6), 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = t < 0.28 ? '#ffffff' : '#4de8ff';
        ctx.lineWidth = 3.6 * (1 - t * 0.4);
        this.strokeHexagon(ctx, 0, 0, r1);
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 2.5 * (1 - t * 0.35);
        this.strokePolygon(ctx, 0, 0, r2, 6, Math.PI / 6);

        // Directional shield deflection arc curving along block impact plane
        ctx.strokeStyle = '#8ef5ff';
        ctx.lineWidth = 3.2 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, r1 * 0.88, deflectCenterAng - 0.9, deflectCenterAng + 0.9);
        ctx.stroke();

        // Crisp 4-point cyan/gold guard glint cross
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        const cl = 26 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.moveTo(-cl, 0);
        ctx.lineTo(cl, 0);
        ctx.moveTo(0, -cl);
        ctx.lineTo(0, cl);
        ctx.stroke();

        // 6 outward-drifting angular hex shield shards along the deflection arc
        for (let i = 0; i < 6; i++) {
          const fan = ((i / 5) - 0.5) * 1.95;
          const ang = deflectCenterAng + fan;
          const dist = 20 + t * (48 + ((sp.seed + i * 13) % 18));
          const sx = Math.cos(ang) * dist;
          const sy = Math.sin(ang) * dist;
          const shardR = (5.5 + (i % 2) * 2) * (1 - t * 0.45);
          const rotS = ang + t * (i % 2 === 0 ? 1.6 : -1.6);
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffd700' : '#5ef2ff';
          ctx.globalAlpha = alpha * 0.92;
          ctx.beginPath();
          for (let v = 0; v < 6; v++) {
            const va = rotS + (v * Math.PI) / 3;
            const vr = v % 2 === 0 ? shardR : shardR * 0.62;
            const vx = sx + Math.cos(va) * vr;
            const vy = sy + Math.sin(va) * vr;
            if (v === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'dust') {
        ctx.fillStyle = `rgba(195, 225, 255, ${(alpha * 0.36).toFixed(3)})`;
        for (let i = -2; i <= 2; i++) {
          if (i === 0) continue;
          const dx = Math.round(i * (10 + t * 18));
          const dy = Math.round(-4 - t * 10);
          const sz = Math.max(3, Math.round((8 - Math.abs(i)) * (1 - t * 0.4)));
          ctx.fillRect(dx - sz / 2, dy - sz / 2, sz, sz);
        }
      } else if (sp.type === 'projectileClash') {
        const rad = 20 + t * 58;
        if (t < 0.32) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#050712';
          ctx.globalAlpha = (1 - t / 0.32) * 0.52;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4.2 * alpha;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2.4 * alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + t * 0.35;
          const r0 = rad * 0.35;
          const r1 = rad * (1.05 + (i % 2) * 0.25);
          ctx.strokeStyle = i % 2 === 0 ? '#ffffff' : '#00f5ff';
          ctx.lineWidth = 2.2 * alpha;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }
      } else if (sp.type === 'mineDetonate') {
        // Electric shock detonation burst (VOLT impacts, trap blasts; zero shadowBlur)
        const rOuter = 20 + t * 92;
        const rInner = 12 + t * 56;
        ctx.globalAlpha = alpha;

        // Expanding outer violet/gold shock ring + inner cyan hex blast
        ctx.strokeStyle = sp.color || '#c04dff';
        ctx.lineWidth = 5 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 3 * (1 - t * 0.4);
        this.strokeHexagon(ctx, 0, 0, rInner);

        // Bright white electric flash core
        if (t < 0.45) {
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = (1 - t / 0.45) * 0.85;
          ctx.beginPath();
          ctx.arc(0, 0, 26 * (1 - t), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = alpha;
        }

        // 6 jagged cyber lightning arcs radiating outward
        ctx.strokeStyle = t < 0.35 ? '#ffffff' : '#00e5ff';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI) / 3 + (sp.seed % 10) * 0.08;
          const len = 26 + t * 68;
          const midX = Math.cos(ang + 0.16) * (len * 0.52);
          const midY = Math.sin(ang + 0.16) * (len * 0.52);
          const endX = Math.cos(ang) * len;
          const endY = Math.sin(ang) * len;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(midX, midY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
        }

        // Flying pixel electric sparks
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + 0.2;
          const d = 18 + t * 82;
          ctx.fillStyle = i % 2 === 0 ? '#00e5ff' : sp.color || '#c04dff';
          ctx.fillRect(Math.round(Math.cos(ang) * d) - 2, Math.round(Math.sin(ang) * d) - 2, 5, 5);
        }
      } else if (sp.type === 'shadowBlink' && sp.fighterId === 'nyx') {
        this.drawEclipseBlinkSpark(ctx, sp, t, alpha);
      } else if (sp.type === 'slashTrail' && sp.fighterId === 'nyx') {
        this.drawStarbladeSpark(ctx, sp, t, alpha);
      } else if (sp.type === 'shadowBlink') {
        // KAGE Shadow Blink emerald smoke puff + diamond shinobi flash (zero shadowBlur)
        const emerald = sp.color || '#10ff88';
        ctx.globalAlpha = alpha;

        // Expanding emerald-indigo ninja smoke cloud squares
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + t * 0.35;
          const dist = 10 + t * (46 + (i % 3) * 14);
          const sz = Math.max(4, Math.round((16 - (i % 3) * 3) * (1 - t * 0.55)));
          ctx.fillStyle = i % 3 === 0 ? '#5b4bff' : i % 2 === 0 ? emerald : '#0d3b2e';
          ctx.globalAlpha = alpha * (i % 3 === 0 ? 0.65 : 0.8);
          ctx.fillRect(
            Math.round(Math.cos(ang) * dist) - sz / 2,
            Math.round(Math.sin(ang) * dist - t * 18) - sz / 2,
            sz,
            sz,
          );
        }

        // Sharp shinobi cross-glint burst at blink center
        ctx.globalAlpha = alpha;
        const arm = 48 * (1 - t * 0.45);
        ctx.strokeStyle = emerald;
        ctx.lineWidth = 4 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(-arm, 0);
        ctx.lineTo(arm, 0);
        ctx.moveTo(0, -arm * 1.15);
        ctx.lineTo(0, arm * 1.15);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-arm * 0.72, 0);
        ctx.lineTo(arm * 0.72, 0);
        ctx.moveTo(0, -arm * 0.82);
        ctx.lineTo(0, arm * 0.82);
        ctx.stroke();
      } else if (sp.type === 'flameBurst') {
        // RAJA golden-amber Muay Thai fiery tiger burst (zero shadowBlur)
        const rOuter = 22 + t * 84;
        const rInner = 14 + t * 50;
        ctx.globalAlpha = alpha;

        // Outer crimson-amber ring
        ctx.strokeStyle = '#e62e3d';
        ctx.lineWidth = 5 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
        ctx.stroke();

        // Inner golden flame starburst
        ctx.fillStyle = t < 0.35 ? '#fff8cc' : sp.color || '#ff9500';
        const spikes = 8;
        const rot = (sp.seed % 360) * (Math.PI / 180) + t * 0.4;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? rInner * 1.25 : rInner * 0.42;
          const a = rot + (i * Math.PI) / spikes;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // Rising golden pixel flame embers
        for (let i = 0; i < 8; i++) {
          const a = rot + (i * Math.PI) / 4;
          const d = 18 + t * 76;
          ctx.fillStyle = i % 2 === 0 ? '#ffd700' : '#ff4d1a';
          ctx.fillRect(
            Math.round(Math.cos(a) * d) - 2,
            Math.round(Math.sin(a) * d - t * 22) - 2,
            5,
            5,
          );
        }
      } else if (sp.type === 'slashTrail') {
        // KUROGANE crimson-gold dimensional Odachi slash streak (zero shadowBlur)
        const len = (sp.strength === 'super' ? 180 : 110) * (0.65 + t * 0.55);
        const tilt = sp.facing * (sp.strength === 'super' ? 0.14 : 0.28);
        ctx.globalAlpha = alpha;

        // Wide crimson outer slash ribbon
        ctx.strokeStyle = sp.color || '#ff1e42';
        ctx.lineWidth = (sp.strength === 'super' ? 14 : 9) * (1 - t * 0.55);
        ctx.beginPath();
        ctx.moveTo(-Math.cos(tilt) * len, -Math.sin(tilt) * len);
        ctx.lineTo(Math.cos(tilt) * len, Math.sin(tilt) * len);
        ctx.stroke();

        // Razor white-gold inner dimension cut
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = (sp.strength === 'super' ? 5 : 3.5) * (1 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(-Math.cos(tilt) * len * 0.92, -Math.sin(tilt) * len * 0.92);
        ctx.lineTo(Math.cos(tilt) * len * 0.92, Math.sin(tilt) * len * 0.92);
        ctx.stroke();

        // Cross-spark diamond flash at center
        const arm = 28 * (1 - t * 0.5);
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-arm, 0);
        ctx.lineTo(arm, 0);
        ctx.moveTo(0, -arm);
        ctx.lineTo(0, arm);
        ctx.stroke();
      } else if (sp.type === 'burstDash') {
        // Bright cyan + gold Burst Dash Cancel spark burst & directional speed chevrons
        const dir = sp.facing;
        const rOuter = 20 + t * 88;
        const rInner = 12 + t * 56;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 5 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 3.5 * (1 - t * 0.45);
        this.strokePolygon(ctx, 0, 0, rInner, 4, Math.PI / 4);

        // Forward kinetic speed chevrons with crisp white highlight edge
        for (let i = 0; i < 3; i++) {
          const cx = dir * (i * 20 - 12 + t * 44);
          const ch = 26 + i * 6;
          ctx.strokeStyle = i % 2 === 0 ? '#00f5ff' : '#ffd700';
          ctx.lineWidth = 3.4 * (1 - t * 0.5);
          ctx.beginPath();
          ctx.moveTo(cx - dir * 16, -ch);
          ctx.lineTo(cx, 0);
          ctx.lineTo(cx - dir * 16, ch);
          ctx.stroke();
        }

        // Directional velocity-aligned cyan & gold streaks
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5 + t * 0.35;
          const d = 16 + t * (64 + (i % 3) * 16);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const px = ca * d;
          const py = sa * d;
          const len = 10 * (1 - t * 0.45);
          const w = 2.2 * (1 - t * 0.45);
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#00f5ff' : '#ffd700';
          ctx.beginPath();
          ctx.moveTo(px + ca * 2, py + sa * 2);
          ctx.lineTo(px - sa * w, py + ca * w);
          ctx.lineTo(px - ca * len, py - sa * len);
          ctx.lineTo(px + sa * w, py - ca * w);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'jumpCancel') {
        // Crisp cyan/white Jump-Cancel launch ring + tapered rising air-rave needles
        const rx = 24 + t * 62;
        const ry = 8 + t * 18;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 4 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.ellipse(0, -4 * t, rx * 0.65, ry * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Tapered rising vertical air-rave streaks
        for (let i = -2; i <= 2; i++) {
          const sx = i * 16;
          const sy = -t * 38;
          const len = (28 + Math.abs(i) * 6) * (1 - t * 0.4);
          const hw = (i === 0 ? 2.4 : 1.8) * (1 - t * 0.5);
          ctx.fillStyle = i === 0 ? '#ffffff' : '#7cf7ff';
          ctx.beginPath();
          ctx.moveTo(sx, sy - len);
          ctx.lineTo(sx + hw, sy - len * 0.3);
          ctx.lineTo(sx, sy);
          ctx.lineTo(sx - hw, sy - len * 0.3);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'koBurst') {
        const rad = 28 + t * 155;
        if (t < 0.32) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#050712';
          ctx.globalAlpha = (1 - t / 0.32) * 0.54;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.56, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 6.5 * alpha;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#ff2a4b';
        ctx.lineWidth = 3.5 * alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2);
        ctx.stroke();
        if (t < 0.6) {
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = (1 - t / 0.6) * 0.9;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.48, 0, Math.PI * 2);
          ctx.stroke();
        }
        // 12 radial KO burst needles
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI) / 6 + 0.12;
          const r0 = rad * 0.32;
          const r1 = rad * (1.02 + (i % 2) * 0.22);
          const w = (i % 2 === 0 ? 4 : 2.5) * alpha;
          const nx = -Math.sin(a) * w;
          const ny = Math.cos(a) * w;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffe066' : '#ff2a4b';
          ctx.globalAlpha = alpha * 0.92;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0 + nx, Math.sin(a) * r0 + ny);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.lineTo(Math.cos(a) * r0 - nx, Math.sin(a) * r0 - ny);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.type === 'moveCallout' && sp.label) {
        // Crisp slanted micro-pill behind floating special move callout text
        const rise = -t * 28;
        const text = `${sp.label}!`;
        ctx.globalAlpha = Math.min(1, (1 - t) * 1.4);
        ctx.font = 'bold italic 15px Impact, "Arial Narrow", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let labelW = this.labelWidths.get(text);
        if (labelW === undefined) {
          labelW = ctx.measureText(text).width;
          this.labelWidths.set(text, labelW);
        }
        const halfW = labelW / 2 + 10;
        const pillY = rise - 22;
        ctx.fillStyle = 'rgba(5, 8, 22, 0.78)';
        ctx.beginPath();
        ctx.moveTo(-halfW + 4, pillY - 10);
        ctx.lineTo(halfW + 4, pillY - 10);
        ctx.lineTo(halfW - 4, pillY + 10);
        ctx.lineTo(-halfW - 4, pillY + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = sp.color;
        ctx.fillRect(-halfW - 3, pillY + 8, halfW * 2 + 2, 2);

        ctx.strokeStyle = '#050711';
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.strokeText(text, 0, pillY);
        ctx.fillStyle = sp.color;
        ctx.fillText(text, 0, pillY);
      }

      ctx.restore();
    }
  }

  /**
   * Lightweight elemental hit-spark accent keyed to the attacking fighter.
   * Strictly bounded to <= 6 extra draw primitives (halved in lite/mobile mode).
   */
  private drawElementalHitOverlay(
    ctx: CanvasRenderingContext2D,
    sp: SparkInstance,
    size: number,
    t: number,
    alpha: number,
    rot: number,
    lite: boolean,
  ): void {
    const fighterId = sp.fighterId;
    if (!fighterId) return;
    const element = FIGHTER_SPARK_ELEMENT[fighterId];
    ctx.globalCompositeOperation = 'lighter';

    if (element === 'flame') {
      // Curved crescent ember flare + rising pixel cinder flicks
      const arcR = size * (0.56 + t * 0.64);
      const startA = sp.facing > 0 ? -1.12 : Math.PI - 0.92;
      const endA = sp.facing > 0 ? 0.92 : Math.PI + 1.12;
      ctx.strokeStyle = t < 0.35 ? '#fff3b0' : '#ff6b1a';
      ctx.globalAlpha = alpha * 0.88;
      ctx.lineWidth = Math.max(1.4, (sp.strength === 'light' ? 3.2 : 5.2) * (1 - t * 0.65));
      ctx.beginPath();
      ctx.arc(sp.facing * 4, 0, arcR, startA, endA);
      ctx.stroke();

      const cinders = lite ? 2 : 4;
      for (let i = 0; i < cinders; i++) {
        const ang = -Math.PI * 0.5 + (i - (cinders - 1) * 0.5) * 0.55 + ((sp.seed >> i) & 3) * 0.08;
        const dist = size * (0.34 + t * (0.95 + (i % 2) * 0.25));
        const cx = Math.cos(ang) * dist + sp.facing * t * 14;
        const cy = Math.sin(ang) * dist - t * 24;
        const sz = Math.max(2, Math.round((4.5 - t * 2.5) + (i % 2)));
        ctx.fillStyle = i % 2 === 0 ? '#ffe066' : '#ff5722';
        ctx.globalAlpha = alpha * 0.92;
        ctx.fillRect(Math.round(cx - sz * 0.5), Math.round(cy - sz * 0.5), sz, sz);
      }
      return;
    }

    if (element === 'cyber') {
      // Twin razor diagonal cross-slashes slicing cleanly beyond the burst core
      const primary = fighterId === 'kage' ? '#34d399' : '#00f5ff';
      const secondary = fighterId === 'kage' ? '#ecfdf5' : '#ff4dd2';
      const len = size * (1.28 + t * 0.72);
      const w = (sp.strength === 'light' ? 2.4 : 3.8) * (1 - t * 0.65);
      const slashCount = lite ? 2 : 3;
      for (let i = 0; i < slashCount; i++) {
        const ang = i === 0 ? -0.58 * sp.facing : i === 1 ? 0.68 * sp.facing : -0.14 * sp.facing;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const bladeLen = i === 2 ? len * 0.72 : len;
        const bladeW = i === 2 ? w * 0.68 : w;
        ctx.fillStyle = i === 0 ? primary : i === 1 ? secondary : '#ffffff';
        ctx.globalAlpha = alpha * (i === 2 ? 0.9 : 0.85);
        ctx.beginPath();
        ctx.moveTo(-ca * bladeLen, -sa * bladeLen);
        ctx.lineTo(-sa * bladeW, ca * bladeW);
        ctx.lineTo(ca * bladeLen, sa * bladeLen);
        ctx.lineTo(sa * bladeW, -ca * bladeW);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }

    if (element === 'forge') {
      // Fractured polygonal shockwave + angular metallic shard spray
      const polyColor = fighterId === 'kurogane' ? '#ff2a4b' : '#ff7b29';
      const shardHi = fighterId === 'kurogane' ? '#ffd166' : '#ffe066';
      ctx.strokeStyle = t < 0.3 ? '#ffffff' : polyColor;
      ctx.globalAlpha = alpha * 0.88;
      ctx.lineWidth = Math.max(1.5, 3.8 * (1 - t * 0.55));
      this.strokePolygon(ctx, 0, 0, size * (0.48 + t * 0.74), 6, rot * 0.5 + t * 0.25);

      const shards = lite ? 2 : 4;
      for (let i = 0; i < shards; i++) {
        const ang = rot + (i * Math.PI * 2) / shards + 0.35;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const dist = size * (0.36 + t * (0.92 + (i % 2) * 0.22));
        const px = ca * dist;
        const py = sa * dist + t * t * 14;
        const sLen = (8 + (i % 2) * 4) * (1 - t * 0.48);
        const sW = 3.4 * (1 - t * 0.48);
        ctx.fillStyle = i % 2 === 0 ? shardHi : polyColor;
        ctx.globalAlpha = alpha * 0.9;
        ctx.beginPath();
        ctx.moveTo(px + ca * sLen, py + sa * sLen);
        ctx.lineTo(px - sa * sW, py + ca * sW);
        ctx.lineTo(px - ca * sLen * 0.65, py - sa * sLen * 0.65);
        ctx.lineTo(px + sa * sW * 0.75, py - ca * sW * 0.75);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }

    if (element === 'voltaic') {
      // 2..3 crisp jagged electric snap arcs darting off the impact ring
      const bolts = lite ? 2 : 3;
      const baseR = size * (0.28 + t * 0.32);
      const outerR = size * (0.92 + t * 0.78);
      for (let i = 0; i < bolts; i++) {
        const ang = rot + (i * Math.PI * 2) / bolts + 0.25;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = -sa;
        const ny = ca;
        const jag = (i % 2 === 0 ? 1 : -1) * (8 + ((sp.seed + i * 17) % 7));
        const mid1 = baseR + (outerR - baseR) * 0.38;
        const mid2 = baseR + (outerR - baseR) * 0.72;
        ctx.strokeStyle = i === 0 ? '#ffffff' : i === 1 ? '#00f5d4' : '#39ff14';
        ctx.globalAlpha = alpha * 0.94;
        ctx.lineWidth = i === 0 ? 2.4 : 2.0;
        ctx.beginPath();
        ctx.moveTo(ca * baseR, sa * baseR);
        ctx.lineTo(ca * mid1 + nx * jag, sa * mid1 + ny * jag);
        ctx.lineTo(ca * mid2 - nx * jag * 0.75, sa * mid2 - ny * jag * 0.75);
        ctx.lineTo(ca * outerR, sa * outerR);
        ctx.stroke();
      }
      return;
    }

    // Astral / Frost (hana, nyx): rotating 4-point faceted crystal diamonds & cold prismatic glint
    const colA = fighterId === 'hana' ? '#7dd3fc' : '#c084fc';
    const colB = fighterId === 'hana' ? '#e0f2fe' : '#00f5ff';
    const crystals = lite ? 2 : 4;
    for (let i = 0; i < crystals; i++) {
      const ang = rot + (i * Math.PI * 2) / crystals + t * 0.9;
      const dist = size * (0.38 + t * (0.76 + (i % 2) * 0.18));
      const cx = Math.cos(ang) * dist;
      const cy = Math.sin(ang) * dist;
      const rx = (5.5 + (i % 2) * 2.5) * (1 - t * 0.42);
      const ry = rx * 1.45;
      ctx.fillStyle = i % 2 === 0 ? colA : colB;
      ctx.globalAlpha = alpha * 0.92;
      ctx.beginPath();
      ctx.moveTo(cx, cy - ry);
      ctx.lineTo(cx + rx, cy);
      ctx.lineTo(cx, cy + ry);
      ctx.lineTo(cx - rx, cy);
      ctx.closePath();
      ctx.fill();
    }
  }

  /**
   * Perspective floor shockwave ellipse projected at (impactX, GROUND_Y) for grounded heavy,
   * special, super, and wall-bounce impacts.
   */
  private drawGroundImpactShockwave(
    ctx: CanvasRenderingContext2D,
    sp: SparkInstance,
    t: number,
    alpha: number,
  ): void {
    const heightAboveFloor = GROUND_Y - sp.y;
    if (heightAboveFloor > 170 || heightAboveFloor < -24) return;
    const floorProx = clamp(1 - Math.max(0, heightAboveFloor - 40) / 145, 0.35, 1);
    const dy = Math.round(heightAboveFloor);
    const baseRx =
      sp.strength === 'super' ? 42 : sp.strength === 'special' ? 32 : 24;
    const expandRx =
      sp.strength === 'super' ? 112 : sp.strength === 'special' ? 88 : 68;
    const rx = baseRx + t * expandRx;
    const ry = rx * 0.22;

    ctx.save();
    ctx.translate(0, dy);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = sp.color;
    ctx.globalAlpha = alpha * 0.72 * floorProx;
    ctx.lineWidth = Math.max(1.2, (sp.strength === 'super' ? 4.2 : 3.2) * (1 - t * 0.58));
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (t < 0.65) {
      const innerFade = 1 - t / 0.65;
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = innerFade * 0.62 * floorProx;
      ctx.lineWidth = 1.6 * innerFade;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.66, ry * 0.66, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private strokePolygon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    sides: number,
    rotationOffset = 0,
  ): void {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = ((Math.PI * 2) / sides) * i + rotationOffset;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  private strokeHexagon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
  ): void {
    this.strokePolygon(ctx, cx, cy, radius, 6, 0);
  }

  private drawSuperFlashBackdrop(
    ctx: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    if (state.superFlashOwner === null) return;
    const owner = state.fighters[state.superFlashOwner];
    const def = this.getLook(owner);
    const bounds = this.getWorldBounds();

    ctx.save();
    const total = SUPER_FLASH_FRAMES;
    const elapsed = clamp(total - state.superFlashFrames, 0, total);
    const progress = elapsed / total;

    // Deep dramatic darkening behind fighters (intensifies across the 1-second load-up)
    const blackout = 0.8 + progress * 0.12;
    ctx.fillStyle = `rgba(4, 6, 18, ${blackout.toFixed(2)})`;
    ctx.fillRect(
      bounds.left,
      -STAGE_DRAW_PAD,
      bounds.width,
      STAGE_HEIGHT + STAGE_DRAW_PAD * 2,
    );

    // Dramatic anime diagonal speedlines slashing across the full ultrawide screen
    const reduced = this.isReducedFlashes();
    ctx.save();
    ctx.translate(STAGE_WIDTH / 2, STAGE_HEIGHT / 2);
    ctx.rotate(-0.26);
    const lineSpan = this.canvasWidth + 760;
    const lineCount = elapsed >= 38 ? 52 : elapsed >= 18 ? 44 : 30;
    const lineSpeed = elapsed >= 38 ? 105 : 78;
    for (let i = 0; i < lineCount; i++) {
      const ly = -420 + ((i * 22 + ((this.animTick * 19) % 22)) % 840);
      const len = 240 + ((i * 97) % 440);
      const lx = (((this.animTick * lineSpeed + i * 211) % lineSpan) - lineSpan / 2);
      ctx.fillStyle =
        !reduced && i % 4 === 0 ? '#ffffff' : i % 2 === 0 ? def.secondaryColor : def.accentColor;
      ctx.globalAlpha =
        (0.18 + (i % 3) * 0.11) * (0.75 + progress * 0.5) * (reduced ? 0.45 : 1);
      ctx.fillRect(lx, ly, len, i % 5 === 0 ? 4.5 : 2);
    }
    ctx.restore();

    const cx = Math.round(owner.x);
    const cy = Math.round(owner.y - 108);
    const rayLen = Math.max(580, this.canvasWidth * 0.78);

    // Beat 1 (0..18): Inward-sucking vacuum gather rings + ground fissure cracks
    if (elapsed < 22) {
      const b1 = elapsed / 22;
      ctx.globalAlpha = (1 - b1 * 0.5) * 0.75;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 3.5;
      const suckR = Math.max(24, 280 * (1 - b1 * 0.85));
      ctx.beginPath();
      ctx.arc(cx, cy, suckR, 0, Math.PI * 2);
      ctx.stroke();

      // Ground cracks radiating under the charging fighter
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.55 + b1 * 0.35;
      for (let c = -3; c <= 3; c++) {
        if (c === 0) continue;
        const gx = cx + c * 18;
        ctx.beginPath();
        ctx.moveTo(gx, GROUND_Y);
        ctx.lineTo(gx + c * (14 + b1 * 28), GROUND_Y + 8 + Math.abs(c) * 3);
        ctx.stroke();
      }
    }

    // Radiating anime burst rays centered on the activating fighter (attenuated during banner hold)
    const bannerHold = elapsed >= 12 && elapsed < 42;
    const rayAtten = bannerHold ? 0.52 : 1;
    const rayCount = elapsed >= 38 ? 24 : 18;
    ctx.globalAlpha = (0.36 + progress * 0.34) * rayAtten;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2 + this.animTick * (elapsed >= 38 ? 0.075 : 0.045);
      ctx.strokeStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? def.accentColor : def.secondaryColor;
      ctx.lineWidth = i % 3 === 0 ? 3.5 : 1.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 38, cy + Math.sin(a) * 38);
      ctx.lineTo(cx + Math.cos(a) * rayLen, cy + Math.sin(a) * rayLen);
      ctx.stroke();
    }

    // Expanding concentric shockwave rings across Beat 2 & Beat 3
    for (let r = 0; r < 2; r++) {
      const phase = ((elapsed + r * 20) % 40) / 40;
      const ringR = 44 + phase * 340;
      ctx.globalAlpha = (1 - phase) * 0.72 * rayAtten;
      ctx.strokeStyle = r === 0 ? def.accentColor : def.secondaryColor;
      ctx.lineWidth = (1 - phase) * 5 + 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Beat 3 Climax (frames 44..60): focused radial flare around activating fighter (no full-screen strobe)
    const calm = this.atmosphereFrame.calm || reduced;
    if (elapsed >= 44) {
      const climax = (elapsed - 44) / 16;
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(
        ctx,
        this.glows.hot(def.accentColor),
        cx,
        cy,
        88 + climax * 140,
        88 + climax * 140,
        reduced ? climax * 0.2 : climax * (calm ? 0.34 : 0.62),
      );
      drawGlow(
        ctx,
        this.glows.hot('#ffffff'),
        cx,
        cy,
        42 + climax * 68,
        42 + climax * 68,
        reduced ? Math.min(0.12, climax * 0.12) : climax * (calm ? 0.38 : 0.72),
      );
    }
    if (state.superFlashFrames <= 2) {
      const peak = state.superFlashFrames === 1 ? 1 : 0.6;
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(
        ctx,
        this.glows.hot(def.accentColor),
        cx,
        cy,
        340 * peak + 120,
        240 * peak + 90,
        reduced ? Math.min(0.18, peak * 0.18) : peak * (calm ? 0.24 : 0.58),
      );
      drawGlow(
        ctx,
        this.glows.hot('#ffffff'),
        cx,
        cy,
        210 * peak + 64,
        160 * peak + 48,
        reduced ? Math.min(0.12, peak * 0.12) : peak * (calm ? 0.22 : 0.62),
      );
      ctx.globalAlpha = reduced ? Math.min(0.12, peak * 0.12) : peak * (calm ? 0.25 : 0.72);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 110 + (3 - state.superFlashFrames) * 85, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Sleek screen-space top & bottom cinematic letterbox bars for supers, KO slow-mo, and victory.
   * Respects calm / reduced-motion mode with gentler static framing and no animated slam.
   */
  private drawCinematicLetterbox(
    ctx: CanvasRenderingContext2D,
    progress: number,
    maxBarH: number,
    accentColor: string,
  ): void {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    const calm = this.atmosphereFrame.calm;
    const eased = calm ? 1 : 1 - (1 - p) * (1 - p) * (1 - p);
    const barH = calm ? Math.round(Math.min(18, maxBarH * 0.55)) : Math.round(maxBarH * eased);
    if (barH <= 0) return;

    ctx.save();
    ctx.fillStyle = '#04060e';
    ctx.globalAlpha = calm ? 0.68 * p : 0.94;
    ctx.fillRect(0, 0, cw, barH);
    ctx.fillRect(0, ch - barH, cw, barH);

    if (!calm && barH >= 8) {
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.72 * p;
      ctx.fillRect(0, barH - 2, cw, 2);
      ctx.fillRect(0, ch - barH, cw, 2);

      const glintW = Math.round(cw * 0.34);
      const glintX = Math.round((cw - glintW) * 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.55 * p;
      ctx.fillRect(glintX, barH - 2, glintW, 1);
      ctx.fillRect(glintX, ch - barH, glintW, 1);
    }
    ctx.restore();
  }

  private drawSuperCutInBanner(
    ctx: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    if (state.superFlashOwner === null) return;
    const owner = state.fighters[state.superFlashOwner];
    const def = this.getLook(owner);
    const portrait = this.getSheet(owner, 'portrait');

    const elapsed = Math.max(0, SUPER_FLASH_FRAMES - state.superFlashFrames);
    // Cinematic top/bottom letterbox framing across the full super flash window
    const lbIn = clamp(elapsed / 6, 0, 1);
    const lbOut = clamp(state.superFlashFrames / 6, 0, 1);
    this.drawCinematicLetterbox(ctx, Math.min(lbIn, lbOut), 34, def.accentColor);

    // Beat 1 (0..14): dramatic zoom & vacuum gather; Beat 2 (14..38): cut-in banner whip-in & hold;
    // Beat 3 (38..60): banner whips off so the full-body max-power climax reads unobstructed.
    if (elapsed < 12) return;
    const slide = Math.min(1, (elapsed - 12) / 6);
    const exit = clamp((elapsed - 36) / 6, 0, 1);
    if (exit >= 1) return;
    const side = owner.playerIndex === 0 ? 1 : -1;
    const slideOffset =
      (1 - slide) * -side * 280 + exit * exit * side * (this.canvasWidth + 320);

    const bandY = 172;
    const bandH = 118;
    const cw = this.canvasWidth;
    const ox = this.viewOffsetX;

    ctx.save();
    ctx.translate(slideOffset, 0);

    // Soft dark corridor backdrop margin behind the slanted strip so rays never clutter the cut-in
    ctx.fillStyle = 'rgba(3, 5, 16, 0.56)';
    ctx.beginPath();
    ctx.moveTo(-24, bandY - 2);
    ctx.lineTo(cw + 24, bandY - 30);
    ctx.lineTo(cw + 24, bandY + bandH + 2);
    ctx.lineTo(-24, bandY + bandH + 30);
    ctx.closePath();
    ctx.fill();

    // Slanted dark obsidian banner strip slashing edge-to-edge across ultrawide canvas
    ctx.fillStyle = 'rgba(6, 9, 24, 0.96)';
    ctx.beginPath();
    ctx.moveTo(-24, bandY + 14);
    ctx.lineTo(cw + 24, bandY - 14);
    ctx.lineTo(cw + 24, bandY + bandH - 14);
    ctx.lineTo(-24, bandY + bandH + 14);
    ctx.closePath();
    ctx.fill();

    // Glowing accent top & bottom border stripes + crisp inner white specular hairlines
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-24, bandY + 14);
    ctx.lineTo(cw + 24, bandY - 14);
    ctx.moveTo(-24, bandY + bandH + 14);
    ctx.lineTo(cw + 24, bandY + bandH - 14);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-24, bandY + 18);
    ctx.lineTo(cw + 24, bandY - 10);
    ctx.moveTo(-24, bandY + bandH + 10);
    ctx.lineTo(cw + 24, bandY + bandH - 18);
    ctx.stroke();

    // Diagonal bright anime speedlines + subtle halftone texture clipped inside banner
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-24, bandY + 14);
    ctx.lineTo(cw + 24, bandY - 14);
    ctx.lineTo(cw + 24, bandY + bandH - 14);
    ctx.lineTo(-24, bandY + bandH + 14);
    ctx.closePath();
    ctx.clip();

    if (this.halftonePattern) {
      ctx.fillStyle = this.halftonePattern;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(-24, bandY - 18, cw + 48, bandH + 36);
    }

    ctx.fillStyle = def.secondaryColor;
    ctx.globalAlpha = 0.24;
    for (let i = 0; i < 12; i++) {
      const ly = bandY + 8 + i * 10;
      const lx = ((this.animTick * 56 + i * 131) % (cw + 240)) - 240;
      ctx.fillRect(lx, ly, 240, i % 3 === 0 ? 3 : 2);
    }
    // Bespoke per-fighter cut-in energy motif (flames, holo-grid, cracks, stars, talismans, ...)
    drawSuperCutInMotif(
      ctx,
      owner.fighterId,
      getSuperChoreography(owner.fighterId).palette,
      -24,
      bandY - 14,
      cw + 48,
      bandH + 28,
      elapsed,
    );

    // Subtle anime watermark kanji on the far side of the banner for iconic depth
    const watermarkKanji = SUPER_CUTIN_KANJI[owner.fighterId];
    if (watermarkKanji) {
      const kanjiX = owner.playerIndex === 0 ? cw - ox - 110 : ox + 110;
      ctx.font = 'bold 104px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "MS Mincho", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = def.secondaryColor;
      ctx.fillText(watermarkKanji, kanjiX, bandY + bandH * 0.5);
    }
    ctx.restore();

    // Crisp pixel-art fighter portrait cut-in with angled backlit energy gradient & chrome bevel
    if (portrait) {
      const px = owner.playerIndex === 0 ? ox + 70 : cw - ox - 246;
      const tracePortraitFrame = (inset = 0): void => {
        ctx.beginPath();
        ctx.moveTo(px - 14 + inset, bandY + 14 + inset);
        ctx.lineTo(px + 202 - inset, bandY - 14 + inset);
        ctx.lineTo(px + 186 - inset, bandY + bandH + 14 - inset);
        ctx.lineTo(px - 30 + inset, bandY + bandH + 14 - inset);
        ctx.closePath();
      };
      ctx.save();
      tracePortraitFrame(0);
      ctx.clip();

      // Angled backlit energy gradient behind the portrait
      ctx.fillStyle = this.gradients.get(
        `cutin-bg:${px}:${def.accentColor}:${def.secondaryColor}`,
        ctx,
        (c) => {
          const grad = c.createLinearGradient(px - 28, bandY + bandH + 14, px + 196, bandY - 14);
          grad.addColorStop(0, '#070a1c');
          grad.addColorStop(0.52, tintedRgba(def.accentColor, 0.42));
          grad.addColorStop(1, tintedRgba(def.secondaryColor, 0.65));
          return grad;
        },
      );
      ctx.fillRect(px - 36, bandY - 20, 248, bandH + 42);

      // Subtle diagonal speed streaks behind portrait
      if (!this.atmosphereFrame.calm) {
        ctx.globalCompositeOperation = 'lighter';
        for (let s = 0; s < 4; s++) {
          const sy = bandY + 12 + s * 28;
          ctx.fillStyle = s % 2 === 0 ? '#ffffff' : def.secondaryColor;
          ctx.globalAlpha = 0.22;
          ctx.beginPath();
          ctx.moveTo(px - 36, sy + 14);
          ctx.lineTo(px + 210, sy - 16);
          ctx.lineTo(px + 210, sy - 12);
          ctx.lineTo(px - 36, sy + 18);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }

      // Cleanly framed pixel portrait (148x148 centered nicely without awkward over-zoom)
      const portraitSize = 148;
      const portraitX = px + 14;
      const portraitY = bandY - 10;
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      if (owner.playerIndex === 1) {
        ctx.translate(portraitX + portraitSize, portraitY);
        ctx.scale(-1, 1);
        ctx.drawImage(portrait, 0, 0, portraitSize, portraitSize);
      } else {
        ctx.drawImage(portrait, portraitX, portraitY, portraitSize, portraitSize);
      }
      ctx.restore();

      // Diagonal specular sheen sweeping across the portrait frame
      if (!this.atmosphereFrame.calm && elapsed >= 14 && elapsed <= 34) {
        const sweepP = (elapsed - 14) / 20;
        const sx = px - 40 + sweepP * 260;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = Math.sin(sweepP * Math.PI) * 0.34;
        ctx.beginPath();
        ctx.moveTo(sx, bandY - 16);
        ctx.lineTo(sx + 26, bandY - 16);
        ctx.lineTo(sx - 6, bandY + bandH + 18);
        ctx.lineTo(sx - 32, bandY + bandH + 18);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Double-beveled slanted portrait chrome frame border
      ctx.save();
      tracePortraitFrame(0);
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      tracePortraitFrame(3);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Fighter name + super art tag + bolder stacked anime move title + accent slash underline
    const isLeft = owner.playerIndex === 0;
    const textX = isLeft ? ox + 290 : cw - ox - 290;
    ctx.textAlign = isLeft ? 'left' : 'right';

    const fighterHeader = `${def.name} // ${def.title} // SUPER ART`;
    ctx.font = 'bold italic 18px Impact, "Arial Narrow", sans-serif';
    ctx.fillStyle = '#ffd447';
    ctx.strokeStyle = '#04060e';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    const maxTextW = STAGE_WIDTH - 290 + ox - 20;
    ctx.strokeText(fighterHeader, textX, bandY + 30, maxTextW);
    ctx.fillText(fighterHeader, textX, bandY + 30, maxTextW);

    const moveTitle = state.superFlashMoveName.endsWith('!')
      ? state.superFlashMoveName
      : `${state.superFlashMoveName}!`;

    ctx.font = 'bold italic 58px Impact, "Arial Narrow", sans-serif';
    // Crisp dark drop-shadow pass for unmistakable title contrast
    ctx.fillStyle = 'rgba(2, 4, 12, 0.88)';
    ctx.fillText(moveTitle, textX + 4, bandY + 90, maxTextW);

    ctx.lineWidth = 9;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(moveTitle, textX, bandY + 86, maxTextW);

    ctx.fillStyle = this.gradients.verticalText(
      ctx,
      bandY + 34,
      bandY + 92,
      '#ffffff',
      def.secondaryColor,
      def.accentColor,
      0.48,
    );
    ctx.fillText(moveTitle, textX, bandY + 86, maxTextW);

    // Tapered accent slash underline beneath the move title
    const slashSpan = Math.min(maxTextW * 0.86, 410);
    const dir = isLeft ? 1 : -1;
    const ulY = bandY + 101;
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.moveTo(textX, ulY - 2);
    ctx.lineTo(textX + dir * slashSpan, ulY - 5);
    ctx.lineTo(textX + dir * (slashSpan - 18), ulY + 1);
    ctx.lineTo(textX - dir * 6, ulY + 3);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.82;
    ctx.fillRect(isLeft ? textX : textX - slashSpan * 0.48, ulY - 2, slashSpan * 0.48, 1.5);

    ctx.restore();
  }

  private drawKoOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.save();
    const cw = this.canvasWidth;
    const calm = this.atmosphereFrame.calm;
    const beat = sampleKoBeat(this.koBeatFrame, KO_SLOWMO_FRAMES, this.koBeat);

    // Double KO: light the midpoint so neither fighter is singled out
    const [f0, f1] = state.fighters;
    const isDouble = f0.health <= 0 && f1.health <= 0;
    const defeated = this.getDefeatedFighter(state);
    const focusX = isDouble ? (f0.x + f1.x) / 2 : defeated.x;
    const focusY = isDouble ? Math.max(f0.y, f1.y) : defeated.y;
    const focus = this.worldToScreen(focusX, focusY - 88);
    const fx = clamp(focus.x, 120, cw - 120);
    const fy = clamp(focus.y, 120, STAGE_HEIGHT - 100);

    if (state.phase === 'koSlowMo') {
      // Arena blackout closing in around the defeated fighter
      if (beat.darkness > 0) {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.globalAlpha = beat.darkness * 0.62;
        ctx.fillStyle = this.gradients.get(`ko-dark:${cw}`, ctx, (c) => {
          const grad = c.createRadialGradient(0, 0, 90, 0, 0, cw * 0.5);
          grad.addColorStop(0, 'rgba(3, 4, 14, 0)');
          grad.addColorStop(0.4, 'rgba(3, 4, 14, 0.6)');
          grad.addColorStop(1, 'rgba(3, 4, 14, 1)');
          return grad;
        });
        ctx.fillRect(-fx, -fy, cw, STAGE_HEIGHT);
        ctx.restore();
      }

      // Dramatic high-contrast crimson radial vignette centered on defeated fighter
      ctx.save();
      ctx.translate(fx, fy);
      ctx.fillStyle = this.gradients.get(`ko-crimson:${cw}`, ctx, (c) => {
        const grad = c.createRadialGradient(0, 0, 110, 0, 0, cw * 0.72);
        grad.addColorStop(0, 'rgba(130, 8, 28, 0)');
        grad.addColorStop(0.65, 'rgba(130, 8, 28, 0.24)');
        grad.addColorStop(1, 'rgba(195, 10, 38, 0.48)');
        return grad;
      });
      ctx.fillRect(-fx, -fy, cw, STAGE_HEIGHT);
      ctx.restore();

      if (beat.spotlight > 0) {
        this.drawKoSpotlight(ctx, focusX, beat.spotlight * (calm ? 0.6 : 1), isDouble);
      }

      // High-contrast radial anime impact speedlines focused on the defeated fighter!
      const rayCount = 32;
      const outerR = Math.max(760, cw * 0.9);
      for (let i = 0; i < rayCount; i++) {
        const baseAngle = (i / rayCount) * Math.PI * 2 + this.animTick * 0.012;
        const spread = i % 3 === 0 ? 0.022 : 0.012;
        const innerR = 148 + ((i * 29) % 68);

        ctx.fillStyle =
          i % 4 === 0
            ? 'rgba(255, 255, 255, 0.34)'
            : i % 2 === 0
              ? 'rgba(255, 52, 78, 0.30)'
              : 'rgba(255, 220, 110, 0.24)';

        ctx.beginPath();
        ctx.moveTo(fx + Math.cos(baseAngle) * innerR, fy + Math.sin(baseAngle) * innerR);
        ctx.lineTo(
          fx + Math.cos(baseAngle - spread) * outerR,
          fy + Math.sin(baseAngle - spread) * outerR,
        );
        ctx.lineTo(
          fx + Math.cos(baseAngle + spread) * outerR,
          fy + Math.sin(baseAngle + spread) * outerR,
        );
        ctx.closePath();
        ctx.fill();
      }
    }

    // Focused radial final-blow impact bloom around (fx, fy) instead of a raw white screen strobe
    const reduced = this.isReducedFlashes();
    if (this.koFlashAlpha > 0.01) {
      if (beat.flash > 0.01 && !reduced) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(
          ctx,
          this.glows.hot('#fff6d6'),
          fx,
          fy,
          cw * 0.46,
          STAGE_HEIGHT * 0.62,
          beat.flash * (calm ? 0.26 : 0.78),
        );
        ctx.restore();
      }
      ctx.save();
      ctx.translate(fx, fy);
      ctx.globalAlpha = reduced
        ? Math.min(0.12, this.koFlashAlpha * 0.12)
        : this.koFlashAlpha * (calm ? 0.14 : 0.46);
      ctx.fillStyle = this.gradients.get(`ko-edge-flash:${cw}`, ctx, (c) => {
        const grad = c.createRadialGradient(0, 0, 80, 0, 0, cw * 0.75);
        grad.addColorStop(0, 'rgba(255, 56, 78, 0.15)');
        grad.addColorStop(0.55, 'rgba(255, 36, 62, 0.55)');
        grad.addColorStop(1, 'rgba(180, 10, 32, 0.85)');
        return grad;
      });
      ctx.fillRect(-fx, -fy, cw, STAGE_HEIGHT);
      ctx.restore();
    }

    this.drawKoBurst(ctx, calm);

    if (state.phase === 'koSlowMo') {
      const lbProg = this.koBeatFrame >= 0 ? clamp((this.koBeatFrame + 1) / 10, 0.35, 1) : 1;
      this.drawCinematicLetterbox(ctx, lbProg, 34, '#ff3b4e');
    }

    ctx.restore();
  }

  /** Jagged star and shock ring exploding from the point of impact. */
  private drawKoBurst(ctx: CanvasRenderingContext2D, calm: boolean): void {
    const burst = sampleKoBurst(this.koBeatFrame, this.koBurst);
    if (burst.alpha <= 0.01) return;
    const at = this.worldToScreen(this.koImpact.x, this.koImpact.y);
    const alpha = burst.alpha * (calm ? 0.45 : 1);

    ctx.save();
    ctx.translate(Math.round(at.x), Math.round(at.y));
    ctx.scale(this.camZoom, this.camZoom);
    // Crimson edge, gold body, white core
    const layers = [
      ['#ff243e', 1],
      ['#ffd447', 0.78],
      ['#ffffff', 0.54],
    ] as const;
    const points = 14;
    for (const [color, size] of layers) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < points * 2; i++) {
        const angle = (i / (points * 2)) * Math.PI * 2 + 0.2;
        const reach = i % 2 === 0 ? 0.72 + ((i * 37) % 29) / 100 : 0.3;
        const r = burst.radius * size * reach;
        ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1 + 9 * burst.alpha;
    ctx.beginPath();
    ctx.arc(0, 0, burst.ring, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Overhead spotlight cone and floor pool snapping onto the defeated fighter. */
  private drawKoSpotlight(
    ctx: CanvasRenderingContext2D,
    worldX: number,
    level: number,
    wide: boolean,
  ): void {
    const floor = this.worldToScreen(worldX, GROUND_Y);
    const halfW = (wide ? 210 : 128) * this.camZoom;

    ctx.save();
    ctx.translate(Math.round(floor.x), 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = this.gradients.get('ko-cone', ctx, (c) => {
      const grad = c.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
      grad.addColorStop(0, 'rgba(255, 246, 220, 0.62)');
      grad.addColorStop(0.55, 'rgba(255, 236, 196, 0.26)');
      grad.addColorStop(1, 'rgba(255, 226, 176, 0.12)');
      return grad;
    });
    // Wide beam plus a tighter, brighter core
    for (let k = 0; k < 2; k++) {
      const foot = halfW * (k === 0 ? 1 : 0.6);
      const top = k === 0 ? 30 : 15;
      ctx.globalAlpha = level * (k === 0 ? 0.42 : 0.34);
      ctx.beginPath();
      ctx.moveTo(-top, -4);
      ctx.lineTo(top, -4);
      ctx.lineTo(foot, floor.y);
      ctx.lineTo(-foot, floor.y);
      ctx.closePath();
      ctx.fill();
    }
    drawGlow(ctx, this.glows.soft('#ffe9c0'), 0, floor.y + 4, halfW * 1.35, 34 * this.camZoom, level * 0.7);
    ctx.restore();
  }

  private drawCombatCallouts(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Track per-player vertical stacking so multiple simultaneous callouts never overlap
    let stackP1 = 0;
    let stackP2 = 0;

    ctx.save();
    ctx.font = CALLOUT_FONT;
    for (const c of state.callouts) {
      const idx = c.playerIndex;
      const fighter = state.fighters[idx];
      const emphasized = isEmphasizedCallout(c.text);

      const elapsed = c.maxLife - c.life;
      const fade = clamp(c.life / 14, 0, 1);
      const riseOffset = elapsed * 0.42;

      let textW = this.labelWidths.get(c.text);
      if (textW === undefined) {
        textW = ctx.measureText(c.text).width;
        this.labelWidths.set(c.text, textW);
      }
      const halfW = textW / 2 + CALLOUT_PAD_X;
      // Settled size decides the clamp, so labels stay put while the pop animates
      const restScale = calloutPopScale(Infinity, emphasized) * this.textScale;

      const rowH = 30 * restScale;
      const stack = idx === 0 ? stackP1 : stackP2;
      if (idx === 0) stackP1 += rowH;
      else stackP2 += rowH;

      // Position cleanly near the relevant fighter's outer/upper side without blocking faces
      const fighterScreen = this.worldToScreen(fighter.x, fighter.y);
      const sideOffset = idx === 0 ? -74 : 74;
      const x = clampLabelX(
        fighterScreen.x + sideOffset,
        (halfW + 8) * restScale,
        this.canvasWidth,
      );
      const baseY = clamp(fighterScreen.y - 208, 120, 276);
      const y = clamp(baseY - riseOffset + stack, 112, 340);

      this.drawSingleCallout(
        ctx,
        c,
        x,
        y,
        halfW,
        calloutPopScale(elapsed, emphasized) * this.textScale,
        fade,
        emphasized,
      );
    }
    ctx.restore();
  }

  private drawSingleCallout(
    ctx: CanvasRenderingContext2D,
    callout: CombatCallout,
    x: number,
    y: number,
    halfW: number,
    scale: number,
    alpha: number,
    emphasized: boolean,
  ): void {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    ctx.font = CALLOUT_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    const halfH = 13;

    // Slanted arcade obsidian backing pill with crisp top bevel trim
    ctx.fillStyle = emphasized ? 'rgba(4, 6, 18, 0.94)' : 'rgba(5, 8, 22, 0.86)';
    ctx.beginPath();
    ctx.moveTo(-halfW + 6, -halfH);
    ctx.lineTo(halfW + 6, -halfH);
    ctx.lineTo(halfW - 6, halfH);
    ctx.lineTo(-halfW - 6, halfH);
    ctx.closePath();
    ctx.fill();

    if (emphasized) {
      // Full colored bevel frame + top specular rim so counters and parries pop at a glance
      ctx.strokeStyle = callout.color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-halfW + 8, -halfH + 1.5);
      ctx.lineTo(halfW + 4, -halfH + 1.5);
      ctx.stroke();
    } else {
      // Subtle top rim + accent underline bar
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = callout.color;
      ctx.fillRect(-halfW - 4, halfH - 3, halfW * 2 + 4, 3);
    }

    // Bold stroked arcade callout text
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(callout.text, 0, emphasized ? 0 : -1);
    ctx.fillStyle = this.gradients.verticalText(
      ctx,
      -12,
      10,
      '#ffffff',
      emphasized ? '#ffffff' : callout.color,
      callout.color,
      0.45,
    );
    ctx.fillText(callout.text, 0, emphasized ? 0 : -1);

    ctx.restore();
  }

  private drawHitboxDebugOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.save();

    for (const f of state.fighters) {
      const def = this.getLook(f);

      // 1. Yellow: Pushbox
      const push = getPushbox(f);
      this.drawDebugRect(ctx, push, 'rgba(255, 215, 0, 0.20)', '#ffd700', 1.5, true);

      // 2. Green: Hurtbox
      const hurt = getHurtbox(f);
      if (hurt) {
        this.drawDebugRect(ctx, hurt, 'rgba(34, 235, 96, 0.24)', '#22eb60', 2, false);
      }

      // 3. Cyan: Throw range indicator (when grounded)
      if (f.grounded && f.state !== 'ko' && f.state !== 'knockdown') {
        const throwRange = def.moves.throw?.throwRange ?? 92;
        const isThrowActive = f.state === 'throwAttempt';
        const throwRect: Rect = {
          x: f.facing === 1 ? f.x : f.x - throwRange,
          y: f.y - 200,
          width: throwRange,
          height: 160,
        };
        this.drawDebugRect(
          ctx,
          throwRect,
          isThrowActive ? 'rgba(0, 229, 255, 0.34)' : 'rgba(0, 229, 255, 0.14)',
          '#00e5ff',
          isThrowActive ? 2.5 : 1.5,
          !isThrowActive,
        );
      }

      // 4. Red: Active hitboxes
      const activeWindows = getActiveHitWindows(f);
      for (const win of activeWindows) {
        const hitRect = localBoxToRect(f, win.hitbox);
        this.drawDebugRect(ctx, hitRect, 'rgba(255, 48, 64, 0.36)', '#ff3040', 2, false);
      }
    }

    // 5. Red: Active projectile hitboxes (and dashed violet proximity ring for shock traps)
    for (const proj of state.projectiles) {
      if (!proj.active) continue;
      const pRect = getProjectileRect(proj);
      this.drawDebugRect(ctx, pRect, 'rgba(255, 48, 64, 0.34)', '#ff3040', 2, false);
      if (proj.isTrap && proj.triggerRadius) {
        ctx.save();
        ctx.strokeStyle = '#c04dff';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(Math.round(proj.x), Math.round(proj.y), proj.triggerRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawDebugRect(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    fill: string,
    stroke: string,
    lineWidth: number,
    dashed: boolean,
  ): void {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    if (dashed) {
      ctx.setLineDash([4, 3]);
    }
    const rx = Math.round(rect.x) + 0.5;
    const ry = Math.round(rect.y) + 0.5;
    const rw = Math.round(rect.width);
    const rh = Math.round(rect.height);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }

  private drawHitboxLegend(ctx: CanvasRenderingContext2D): void {
    const items = [
      { label: 'HURT', color: '#22eb60' },
      { label: 'HIT', color: '#ff3040' },
      { label: 'PUSH', color: '#ffd700' },
      { label: 'THROW', color: '#00e5ff' },
    ];
    const w = 248;
    const x0 = Math.round((this.canvasWidth - w) / 2);
    const y0 = STAGE_HEIGHT - 28;

    ctx.save();
    ctx.fillStyle = 'rgba(5, 8, 22, 0.8)';
    ctx.fillRect(x0, y0, w, 20);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, 19);

    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    let cx = x0 + 10;
    for (const item of items) {
      ctx.fillStyle = item.color;
      ctx.fillRect(cx, y0 + 5, 9, 9);
      ctx.fillStyle = '#e6f4ff';
      ctx.fillText(item.label, cx + 13, y0 + 10);
      cx += 58;
    }
    ctx.restore();
  }

  private drawComboAtmosphere(
    ctx: CanvasRenderingContext2D,
    ci: Readonly<ComboIntensity>,
  ): void {
    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    ctx.save();

    // Arena edge vignette darkening + heat tint
    if (ci.vignetteDarken > 0) {
      const edgeW = Math.round(cw * 0.22);
      ctx.save();
      ctx.globalAlpha = clamp(ci.vignetteDarken * 0.85, 0, 1);
      ctx.fillStyle = this.gradients.get(`combo-edge:${edgeW}`, ctx, (c) => {
        const grad = c.createLinearGradient(0, 0, edgeW, 0);
        grad.addColorStop(0, 'rgba(4, 6, 18, 1)');
        grad.addColorStop(1, 'rgba(4, 6, 18, 0)');
        return grad;
      });
      ctx.fillRect(0, 0, edgeW, ch);
      // Mirror the same gradient onto the right edge
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
      ctx.fillRect(0, 0, edgeW, ch);
      ctx.restore();
    }

    if (ci.heatTintAlpha > 0) {
      ctx.globalAlpha = ci.heatTintAlpha;
      ctx.fillStyle = ci.primaryColor;
      ctx.fillRect(0, 0, cw, ch);
    }

    // Dynamic edge speedlines scaling with combo tier
    if (ci.speedlineAlpha > 0) {
      const count = 8 + ci.tier * 6;
      for (let i = 0; i < count; i++) {
        const leftSide = i % 2 === 0;
        const y = ((i * 53 + this.animTick * 11) % (ch - 40)) + 20;
        const len = 48 + ((i * 37 + this.animTick * 17) % (60 + ci.tier * 28));
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? ci.primaryColor : ci.secondaryColor;
        ctx.globalAlpha = ci.speedlineAlpha * (0.55 + (i % 3) * 0.22);
        ctx.fillRect(leftSide ? 0 : cw - len, y, len, i % 4 === 0 ? 3 : 1.5);
      }
    }

    ctx.restore();
  }

  private drawComboImpactFlash(ctx: CanvasRenderingContext2D): void {
    if (this.atmosphereFrame.calm || this.isReducedFlashes()) return;
    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    const isPeak = this.comboImpactFlashTimer >= 2;
    ctx.save();

    // Edge-framed radial impact vignette keeping the center fighter corridor completely clear
    ctx.globalAlpha = isPeak ? 0.46 : 0.28;
    ctx.fillStyle = this.gradients.get(
      `combo-impact-vig:${cw}:${this.comboImpactColor}`,
      ctx,
      (c) => {
        const cx = cw / 2;
        const cy = ch / 2;
        const grad = c.createRadialGradient(cx, cy, ch * 0.36, cx, cy, Math.max(cw, ch) * 0.66);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        grad.addColorStop(0.58, tintedRgba(this.comboImpactColor, 0.14, 0.3));
        grad.addColorStop(0.86, tintedRgba(this.comboImpactColor, 0.62, isPeak ? 0.45 : 0.15));
        grad.addColorStop(1, tintedRgba(this.comboImpactColor, 0.92, 0.65));
        return grad;
      },
    );
    ctx.fillRect(0, 0, cw, ch);

    // Crisp high-contrast diagonal slash-cut accents across the outer third of the viewport
    ctx.globalCompositeOperation = 'lighter';
    const cutW = Math.round(cw * 0.3);
    const band = isPeak ? 18 : 11;
    ctx.fillStyle = isPeak ? '#ffffff' : this.comboImpactColor;
    ctx.globalAlpha = isPeak ? 0.56 : 0.34;
    // Top-left diagonal slash
    ctx.beginPath();
    ctx.moveTo(0, ch * 0.24);
    ctx.lineTo(cutW, 0);
    ctx.lineTo(cutW + band * 2.2, 0);
    ctx.lineTo(0, ch * 0.24 + band * 1.4);
    ctx.closePath();
    ctx.fill();
    // Bottom-right diagonal slash
    ctx.beginPath();
    ctx.moveTo(cw, ch * 0.76);
    ctx.lineTo(cw - cutW, ch);
    ctx.lineTo(cw - cutW - band * 2.2, ch);
    ctx.lineTo(cw, ch * 0.76 - band * 1.4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /**
   * Localized hitstop focus needles anchored to the screen outer edges and aimed toward the last
   * heavy/special/super/counter impact point. Read-only visual cue; disabled under reduced motion.
   */
  private drawHitstopFocusLines(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (this.atmosphereFrame.calm) return;
    if (
      this.lastImpactStrength === 'light' &&
      !this.lastImpactIsCounter &&
      !this.lastImpactIsParry &&
      this.hitstopPeakFrames < 6
    ) {
      return;
    }

    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    const decay = clamp(state.hitstopFrames / Math.max(1, this.hitstopPeakFrames), 0, 1);
    if (decay <= 0.04) return;

    const focus = this.worldToScreen(this.lastImpactX, this.lastImpactY);
    const fx = clamp(focus.x, 120, cw - 120);
    const fy = clamp(focus.y, 110, ch - 90);
    const outerR = Math.max(cw, ch) * 0.86;
    const isBigImpact =
      this.lastImpactStrength === 'super' ||
      this.lastImpactIsCounter ||
      this.lastImpactIsParry;
    const lite = this.isLiteQuality();
    const showCrossFlare = !lite && decay > 0.35;
    const needleCount = isBigImpact ? (showCrossFlare ? 12 : 14) : 10;
    const baseAlpha = (isBigImpact ? 0.28 : 0.2) * decay;
    const seedAngle =
      ((Math.round(this.lastImpactX) * 7 + Math.round(this.lastImpactY) * 13) % 360) *
      (Math.PI / 180);

    ctx.save();

    // 1. Subtle outer-edge contrast darkening (0.18 max, center combat zone 100% clear)
    ctx.save();
    ctx.translate(fx, fy);
    ctx.globalAlpha = Math.min(0.18, (isBigImpact ? 0.18 : 0.14) * decay);
    ctx.fillStyle = this.gradients.get(`hitstop-contrast:${cw}`, ctx, (c) => {
      const grad = c.createRadialGradient(0, 0, ch * 0.34, 0, 0, Math.max(cw, ch) * 0.72);
      grad.addColorStop(0, 'rgba(3, 5, 14, 0)');
      grad.addColorStop(0.58, 'rgba(3, 5, 14, 0)');
      grad.addColorStop(1, 'rgba(3, 5, 14, 1)');
      return grad;
    });
    ctx.fillRect(-fx, -fy, cw, ch);
    ctx.restore();

    // 2. Razor tapered radial speedlines focused on the impact point
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < needleCount; i++) {
      const ang = seedAngle + (i / needleCount) * Math.PI * 2 + (i % 3) * 0.04;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const innerR = 165 + ((i * 37) % 66) + (1 - decay) * 44;
      const spread = i % 3 === 0 ? 0.016 : 0.009;
      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : this.lastImpactColor;
      ctx.globalAlpha = clamp(baseAlpha * (i % 2 === 0 ? 1 : 0.72), 0, 0.3);
      ctx.beginPath();
      ctx.moveTo(fx + ca * innerR, fy + sa * innerR);
      ctx.lineTo(fx + Math.cos(ang - spread) * outerR, fy + Math.sin(ang - spread) * outerR);
      ctx.lineTo(fx + Math.cos(ang + spread) * outerR, fy + Math.sin(ang + spread) * outerR);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Brief crisp cross-flare centered on Counter / Parry / Heavy+ freeze frames
    if (showCrossFlare) {
      const flareAlpha = clamp((decay - 0.35) / 0.65, 0, 1);
      const hLen = (isBigImpact ? 132 : 92) * (0.65 + 0.35 * flareAlpha);
      const vLen = (isBigImpact ? 64 : 44) * (0.65 + 0.35 * flareAlpha);
      const w = (isBigImpact ? 4.2 : 3.0) * flareAlpha;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = clamp((isBigImpact ? 0.56 : 0.38) * flareAlpha, 0, 0.6);
      ctx.beginPath();
      ctx.moveTo(fx - hLen, fy);
      ctx.lineTo(fx, fy - w);
      ctx.lineTo(fx + hLen, fy);
      ctx.lineTo(fx, fy + w);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = this.lastImpactColor;
      ctx.globalAlpha = clamp((isBigImpact ? 0.48 : 0.32) * flareAlpha, 0, 0.52);
      ctx.beginPath();
      ctx.moveTo(fx, fy - vLen);
      ctx.lineTo(fx + w * 0.85, fy);
      ctx.lineTo(fx, fy + vLen);
      ctx.lineTo(fx - w * 0.85, fy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Stage-tinted cached atmospheric corner vignette framing the arena edges while keeping the
   * center fighter corridor 100% crisp, plus low-health edge breath and micro-chromatic accents.
   */
  private drawArenaPolishOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    const stageId = this.resolveStageId(state);
    const atmo = getStageAtmosphereProfile(stageId);
    ctx.save();

    // 1. Cached stage-tinted atmospheric corner vignette (center fighter corridor 100% clear)
    ctx.fillStyle = this.gradients.get(`arena-vignette:${stageId}:${cw}`, ctx, (c) => {
      const cx = cw / 2;
      const cy = ch * 0.52;
      const grad = c.createRadialGradient(cx, cy, ch * 0.44, cx, cy, Math.max(cw, ch) * 0.72);
      grad.addColorStop(0, tintedRgba(atmo.shadeTint, 0));
      grad.addColorStop(0.6, tintedRgba(atmo.shadeTint, 0));
      grad.addColorStop(0.86, tintedRgba(atmo.shadeTint, 0.2));
      grad.addColorStop(1, tintedRgba(atmo.shadeTint, 0.4));
      return grad;
    });
    ctx.fillRect(0, 0, cw, ch);

    // 2. Subtle cached top atmospheric rim-temperature tint (stays strictly in the upper sky)
    ctx.fillStyle = this.gradients.get(`arena-grade:${stageId}:${ch}`, ctx, (c) => {
      const grad = c.createLinearGradient(0, 0, 0, 88);
      grad.addColorStop(0, tintedRgba(atmo.rimColor, 0.06));
      grad.addColorStop(1, tintedRgba(atmo.rimColor, 0));
      return grad;
    });
    ctx.fillRect(0, 0, cw, 88);

    // 3. Gentle low-health danger edge breath (~0.8Hz sine, max 0.18 alpha, skipped in calm mode)
    if (state.phase === 'fighting' && !this.atmosphereFrame.calm) {
      const edgeW = Math.round(cw * 0.2);
      const breath = 0.5 + 0.5 * Math.sin(this.animTick * 0.085);
      for (let i = 0; i < 2; i++) {
        const f = state.fighters[i];
        if (f.health <= 0 || f.maxHealth <= 0 || f.health > f.maxHealth * 0.25) continue;
        const urgency = clamp(1 - f.health / (f.maxHealth * 0.25), 0.35, 1);
        const edgeAlpha = (0.07 + 0.11 * breath) * urgency;
        ctx.save();
        if (i === 1) {
          ctx.translate(cw, 0);
          ctx.scale(-1, 1);
        }
        ctx.globalAlpha = Math.min(0.18, edgeAlpha);
        ctx.fillStyle = this.gradients.get(`danger-edge:${edgeW}`, ctx, (c) => {
          const grad = c.createLinearGradient(0, 0, edgeW, 0);
          grad.addColorStop(0, 'rgba(220, 20, 48, 1)');
          grad.addColorStop(0.45, 'rgba(180, 12, 36, 0.38)');
          grad.addColorStop(1, 'rgba(180, 12, 36, 0)');
          return grad;
        });
        ctx.fillRect(0, 0, edgeW, ch);
        ctx.restore();
      }
    }

    // 4. 2-frame micro-chromatic edge prism on Counter / Parry / Super / KO impacts
    if (this.chromaticAccentFrames > 0) {
      this.drawChromaticEdgePrism(ctx);
    }

    ctx.restore();
  }

  /**
   * Brief 2-frame additive cyan/crimson edge prism & localized impact split on Counter, Parry,
   * Super Finisher, and KO hits. Zero getImageData, zero ctx.filter, auto-skipped on lite/calm.
   */
  private drawChromaticEdgePrism(ctx: CanvasRenderingContext2D): void {
    if (this.isLiteQuality() || this.isReducedFlashes() || this.chromaticAccentFrames <= 0) return;
    const cw = this.canvasWidth;
    const ch = STAGE_HEIGHT;
    const isPeak = this.chromaticAccentFrames >= 2;
    const edgeAlpha = isPeak ? 0.56 : 0.3;
    const barW = isPeak ? 5 : 3;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Cyan left edge + top-left corner prism accent
    ctx.fillStyle = '#00f5ff';
    ctx.globalAlpha = edgeAlpha;
    ctx.fillRect(0, 0, barW, ch);
    ctx.fillRect(0, 0, Math.round(cw * 0.24), Math.max(2, barW - 1));

    // Crimson right edge + bottom-right corner prism accent
    ctx.fillStyle = '#ff2a55';
    ctx.globalAlpha = edgeAlpha;
    ctx.fillRect(cw - barW, 0, barW, ch);
    ctx.fillRect(cw - Math.round(cw * 0.24), ch - Math.max(2, barW - 1), Math.round(cw * 0.24), Math.max(2, barW - 1));

    // Localized ±4px cyan/crimson impact split arc pair around last impact point
    const focus = this.worldToScreen(this.lastImpactX, this.lastImpactY);
    const fx = clamp(focus.x, 90, cw - 90);
    const fy = clamp(focus.y, 90, ch - 80);
    const splitR = isPeak ? 66 : 82;
    ctx.lineWidth = isPeak ? 2.6 : 1.6;
    ctx.globalAlpha = isPeak ? 0.52 : 0.28;
    ctx.strokeStyle = '#00f5ff';
    ctx.beginPath();
    ctx.arc(fx - 4, fy, splitR, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();

    ctx.strokeStyle = '#ff2a55';
    ctx.beginPath();
    ctx.arc(fx + 4, fy, splitR, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();

    ctx.restore();
  }

  private drawComboCounter(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    index: PlayerIndex,
  ): void {
    if (fighter.comboCount < 2 || fighter.comboDisplayTimer <= 0) return;

    const def = this.getLook(fighter);
    const ci = getComboIntensity(fighter.comboCount);
    const popFrame = this.comboPopFrame[index];
    const scale = comboPunchScale(popFrame) * ci.comboBadgeScale * this.textScale;
    // White-hot for the first ticks of each hit, then back to the tier gradient
    const isHot = popFrame > COMBO_PUNCH_FRAMES - 3 && !this.atmosphereFrame.calm;
    const fade = Math.min(1, fighter.comboDisplayTimer / 18);

    const inset = Math.round(44 + this.viewOffsetX * 0.45);
    const x = index === 0 ? inset : this.canvasWidth - inset;
    const y = Math.round(166 + (this.textScale - 1) * 60);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = fade;
    ctx.lineJoin = 'round';
    ctx.textAlign = index === 0 ? 'left' : 'right';

    const hasTierLabel = ci.label.length > 0;
    const bw = hasTierLabel ? 176 : 158;
    const bhBottom = hasTierLabel ? 36 : 22;
    const bx = index === 0 ? -10 : -bw + 10;

    // Escalating outer aura glow layers at higher combo tiers
    if (ci.glowTier > 0) {
      for (let g = ci.glowTier; g >= 1; g--) {
        const pad = g * 3.5;
        ctx.fillStyle = g % 2 === 0 ? ci.secondaryColor : ci.primaryColor;
        ctx.globalAlpha = fade * (0.11 + (ci.glowTier - g + 1) * 0.05);
        ctx.beginPath();
        ctx.moveTo(bx + 10 - pad, -36 - pad);
        ctx.lineTo(bx + bw + pad, -36 - pad);
        ctx.lineTo(bx + bw - 10 + pad, bhBottom + pad);
        ctx.lineTo(bx - pad, bhBottom + pad);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = fade;
    }

    // Slanted accent backing bar with crisp outer bevel border
    const accentColor = ci.tier >= 1 ? ci.primaryColor : def.accentColor;
    ctx.fillStyle = 'rgba(6, 10, 26, 0.82)';
    ctx.beginPath();
    ctx.moveTo(bx + 10, -36);
    ctx.lineTo(bx + bw, -36);
    ctx.lineTo(bx + bw - 10, bhBottom);
    ctx.lineTo(bx, bhBottom);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isHot ? '#ffffff' : accentColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Top specular bevel edge
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 12, -34.5);
    ctx.lineTo(bx + bw - 2, -34.5);
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.fillRect(bx, bhBottom - 4, bw - 10, 4);

    // Subtle tier-progress pips beneath the combo accent bar (tiers 1..4: 3 / 6 / 10 / 15 hits)
    const tierProg = comboTierProgress(fighter.comboCount);
    const pipW = 16;
    const pipGap = 4;
    const pipStartX = index === 0 ? bx + 4 : bx + bw - 14 - (pipW * 4 + pipGap * 3);
    const pipY = bhBottom + 3;
    for (let p = 0; p < 4; p++) {
      const px = pipStartX + p * (pipW + pipGap);
      const lit = p < ci.tier;
      const partial = p === ci.tier && ci.tier < 4 && tierProg > 0;
      ctx.fillStyle = lit
        ? ci.primaryColor
        : partial
          ? tintedRgba(accentColor, 0.35 + tierProg * 0.45)
          : 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.moveTo(px + 2, pipY);
      ctx.lineTo(px + pipW + 2, pipY);
      ctx.lineTo(px + pipW, pipY + 3.5);
      ctx.lineTo(px, pipY + 3.5);
      ctx.closePath();
      ctx.fill();
    }

    // Brief shock-ring accent when crossing combo tier thresholds (3, 6, 10, 15 hits)
    const tierPulse = this.comboTierPulseFrame[index];
    if (tierPulse > 0 && !this.atmosphereFrame.calm) {
      const pt = 1 - tierPulse / 14;
      const cxPlate = bx + bw * 0.5;
      const cyPlate = (-36 + bhBottom) * 0.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * (1 - pt) * 0.85;
      ctx.strokeStyle = pt < 0.35 ? '#ffffff' : ci.primaryColor;
      ctx.lineWidth = 3 * (1 - pt * 0.6);
      ctx.beginPath();
      ctx.ellipse(cxPlate, cyPlate, bw * (0.48 + pt * 0.32), (bhBottom + 36) * (0.42 + pt * 0.48), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Big "N HITS!"
    const hitLabel = `${fighter.comboCount} HITS!`;
    ctx.font = 'bold italic 36px Impact, "Arial Narrow", sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(hitLabel, 0, 0);

    ctx.fillStyle = isHot
      ? '#ffffff'
      : this.gradients.verticalText(
          ctx,
          -34,
          4,
          '#ffffff',
          ci.tier >= 1 ? ci.secondaryColor : '#ffe066',
          ci.tier >= 1 ? ci.primaryColor : def.accentColor,
          0.55,
        );
    ctx.fillText(hitLabel, 0, 0);

    // Damage sub-line
    ctx.font = 'bold italic 13px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeText(`${fighter.comboDamage} DMG`, 0, 15);
    ctx.fillStyle = '#bfefff';
    ctx.fillText(`${fighter.comboDamage} DMG`, 0, 15);

    // Escalating tier callout flair (HEATED / BLAZING / OVERDRIVE / MAX!)
    if (hasTierLabel) {
      ctx.font = 'bold italic 14px Impact, "Arial Narrow", sans-serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#04060e';
      ctx.strokeText(ci.label, 0, 31);
      ctx.fillStyle = ci.primaryColor;
      ctx.fillText(ci.label, 0, 31);
    }

    ctx.restore();
  }

  /** Finisher badge seated under this player's combo counter, above the fighters. */
  private drawChainFinishBadge(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    index: PlayerIndex,
  ): void {
    const badge = this.chainBadges[index];
    if (!badge) return;

    let textW = this.labelWidths.get(badge.text);
    if (textW === undefined) {
      ctx.save();
      ctx.font = CHAIN_BADGE_FONT;
      textW = ctx.measureText(badge.text).width;
      ctx.restore();
      this.labelWidths.set(badge.text, textW);
    }

    // Matches the resting footprint of drawComboCounter, so the badge never chases its punch
    const counterY = Math.round(166 + (this.textScale - 1) * 60);
    let counterBottom = counterY - 36;
    if (fighter.comboCount >= 2 && fighter.comboDisplayTimer > 0) {
      const ci = getComboIntensity(fighter.comboCount);
      const rows = ci.label.length > 0 ? 36 : 22;
      counterBottom = counterY + rows * ci.comboBadgeScale * this.textScale;
    }

    const width = chainBadgeWidth(textW, badge.step);
    const layout = chainBadgeLayout(
      counterBottom,
      width,
      CHAIN_BADGE_HEIGHT,
      this.textScale,
      this.canvasWidth,
    );
    const inset = Math.round(34 + this.viewOffsetX * 0.45);
    drawChainBadge(
      ctx,
      badge,
      index,
      index === 0 ? inset : this.canvasWidth - inset,
      layout.y,
      layout.scale,
      width,
      this.atmosphereFrame.calm,
    );
  }

  private drawAnnouncerBanner(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    options?: RenderOptions,
  ): void {
    const calm = this.atmosphereFrame.calm;
    const t = Math.min(1, this.bannerAnimFrame / 8);
    // Punchy arcade slam-in curve (softened under reduced motion)
    const scale = calm ? 1.06 - 0.06 * t : t < 1 ? 1.55 - 0.55 * t : 1;

    const override = state.phase === 'matchEnd' ? options?.matchEndBannerOverride : undefined;
    const bannerText = override?.text ?? state.bannerText;
    const bannerSubtext = override ? (override.subtext ?? state.bannerSubtext) : state.bannerSubtext;

    const cx = this.canvasWidth / 2;
    const isVictoryBanner =
      state.phase === 'roundEnd' ||
      state.phase === 'matchEnd' ||
      state.banner === 'win' ||
      state.banner === 'perfect';
    const cy = isVictoryBanner ? (bannerSubtext ? 116 : 124) : 236;
    const topY = -46;
    const botY = bannerSubtext ? 48 : 32;
    const midY = (topY + botY) * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    const accent =
      state.banner === 'fight'
        ? '#ff3b4e'
        : state.banner === 'ko' || state.banner === 'doubleKo'
          ? '#ffd447'
          : state.banner === 'perfect'
            ? '#00e5ff'
            : state.banner === 'win'
              ? '#ffd447'
              : '#00e5ff';

    const isDramaticBanner =
      state.banner === 'fight' ||
      state.banner === 'ko' ||
      state.banner === 'doubleKo' ||
      state.banner === 'win' ||
      state.banner === 'perfect';

    // Dramatic radial energy burst & angled anime slash rays behind KO / FIGHT / WINS / PERFECT ribbons
    if (isDramaticBanner) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(
        ctx,
        this.glows.hot(accent),
        0,
        midY,
        320,
        82,
        calm ? 0.24 : 0.44,
      );
      if (!calm) {
        const rayCount = this.isLiteQuality() ? 4 : 8;
        const pulse = 0.85 + 0.15 * Math.sin(this.animTick * 0.16);
        for (let i = 0; i < rayCount; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          const idx = Math.floor(i / 2);
          const ang = (side > 0 ? 0 : Math.PI) + (idx - (rayCount * 0.25 - 0.5)) * 0.19;
          const innerR = 110 + (idx % 2) * 32;
          const outerR = (380 + (idx % 3) * 44) * pulse;
          const halfW = idx % 2 === 0 ? 6.5 : 3.8;
          const nx = -Math.sin(ang) * halfW;
          const ny = Math.cos(ang) * halfW;
          ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : accent;
          ctx.globalAlpha = idx % 2 === 0 ? 0.3 : 0.38;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * innerR + nx, midY + Math.sin(ang) * innerR + ny);
          ctx.lineTo(Math.cos(ang) * outerR, midY + Math.sin(ang) * outerR);
          ctx.lineTo(Math.cos(ang) * innerR - nx, midY + Math.sin(ang) * innerR - ny);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }

    const traceBannerPoly = (inset = 0): void => {
      const w = 312 - inset;
      const tip = 336 - inset;
      const y0 = topY + inset;
      const y1 = botY - inset;
      ctx.beginPath();
      ctx.moveTo(-w + 14, y0);
      ctx.lineTo(w + 8, y0);
      ctx.lineTo(tip, midY);
      ctx.lineTo(w - 14, y1);
      ctx.lineTo(-w - 8, y1);
      ctx.lineTo(-tip, midY);
      ctx.closePath();
    };

    // Double-beveled arcade chrome dark obsidian ribbon with notched outer tips
    traceBannerPoly(0);
    ctx.fillStyle = 'rgba(5, 8, 22, 0.86)';
    ctx.fill();

    // Clipped subtle halftone stripe texture inside the banner
    if (this.halftonePattern) {
      ctx.save();
      traceBannerPoly(2);
      ctx.clip();
      ctx.fillStyle = this.halftonePattern;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(-340, topY, 680, botY - topY);
      ctx.restore();
    }

    // Outer metallic accent border + inner chrome hairline bevel
    traceBannerPoly(0);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    traceBannerPoly(4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Accent rails + bright center specular glints along top and bottom borders
    ctx.fillStyle = accent;
    ctx.fillRect(-290, topY, 588, 3.5);
    ctx.fillRect(-298, botY - 3.5, 588, 3.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(-140, topY, 280, 1.5);
    ctx.fillRect(-110, botY - 2, 220, 1.5);

    // Main bold slanted arcade callout text
    const fontSize = state.banner === 'ko' || state.banner === 'fight' ? 74 : 58;
    ctx.font = `bold italic ${fontSize}px Impact, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(bannerText, 0, -4);

    ctx.fillStyle =
      state.banner === 'fight' || state.banner === 'ko' || state.banner === 'doubleKo'
        ? this.gradients.verticalText(ctx, -40, 30, '#ffffff', '#ffe066', '#ff334b', 0.45)
        : state.banner === 'perfect'
          ? this.gradients.verticalText(ctx, -40, 30, '#ffffff', '#7cf7ff', '#ffd447', 0.5)
          : this.gradients.verticalText(ctx, -40, 30, '#ffffff', '#9bf5ff', '#00b4ff', 0.55);
    ctx.fillText(bannerText, 0, -4);

    if (bannerSubtext) {
      ctx.font = 'bold italic 22px Impact, "Arial Narrow", sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#04060e';
      ctx.strokeText(bannerSubtext, 0, 29);
      ctx.fillStyle = bannerSubtext.includes('PERFECT') ? '#ffd447' : '#d6f5ff';
      ctx.fillText(bannerSubtext, 0, 29);
    }

    ctx.restore();
  }
}
