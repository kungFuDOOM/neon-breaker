import {
  getActiveHitWindows,
  getHurtbox,
  getProjectileRect,
  getPushbox,
  localBoxToRect,
} from './combat';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import {
  AfterimageGhost,
  CombatCallout,
  DustPuff,
  Facing,
  FighterId,
  FighterState,
  GameState,
  GROUND_Y,
  MAX_SUPER_METER,
  MoveStrength,
  PlayerIndex,
  ProjectileState,
  Rect,
  SparkEvent,
  SpriteSheetKey,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  StageId,
  VfxEventType,
} from './types';

const SPRITE_FRAME_SIZE = 128;
const SPRITE_SCALE = 3; // Crisp 3x integer scale -> 384x384 draw box
const SPRITE_DRAW_SIZE = SPRITE_FRAME_SIZE * SPRITE_SCALE; // 384
const ANCHOR_X = 64 * SPRITE_SCALE; // 192
const ANCHOR_Y = 110 * SPRITE_SCALE; // 330 -> foot baseline y=110 maps directly to GROUND_Y=476

const CAMERA_MIN_ZOOM = 1.0;
const CAMERA_CLOSE_ZOOM = 1.12;
const CAMERA_DRAMATIC_ZOOM = 1.18;
const CAMERA_FAR_DIST = 480;
const CAMERA_CLOSE_DIST = 170;
const STAGE_DRAW_PAD = 28; // Prevents edge gaps even during peak screen shake at 1.0x zoom

type SheetMap = Record<SpriteSheetKey, HTMLImageElement | null>;

type InternalSparkType = VfxEventType | 'parry' | 'counter';

interface AfterimageEntry {
  fighterId: FighterId;
  sheet: SpriteSheetKey;
  frameIndex: number;
  x: number;
  y: number;
  facing: Facing;
  color: string;
  alpha: number;
  age: number;
  maxAge: number;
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

export class ArcadeRenderer {
  private ctx: CanvasRenderingContext2D;
  private tintCanvas: HTMLCanvasElement;
  private tintCtx: CanvasRenderingContext2D;

  private stageImages: Record<StageId, HTMLImageElement | null> = {
    neon_rooftop: null,
    shibuya_skyrail: null,
  };
  private stageSkyGradients: Record<StageId, CanvasGradient>;
  private stageFloorGradients: Record<StageId, CanvasGradient>;
  private stageVignetteGradient: CanvasGradient;
  private shibuyaSunReflectGradient: CanvasGradient;
  private rooftopSignGradients: Array<{
    cx: number;
    cy: number;
    rad: number;
    grad: CanvasGradient;
  }>;
  private shibuyaSignGradients: Array<{
    x: number;
    y: number;
    r: number;
    grad: CanvasGradient;
  }>;
  private sheets: Record<FighterId, SheetMap>;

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

  // Transient combat VFX
  private afterimages: AfterimageEntry[] = [];
  private sparks: SparkInstance[] = [];
  private auraSparks: AuraSpark[] = [];
  private seenCalloutIds = new Set<number>();

  private lastBannerKey = '';
  private bannerAnimFrame = 0;
  private lastComboCount: [number, number] = [0, 0];
  private comboPopFrame: [number, number] = [0, 0];
  private koFlashAlpha = 0;
  private prevPhase: GameState['phase'] = 'roundIntro';
  private animTick = 0;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = STAGE_WIDTH;
    canvas.height = STAGE_HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;

    this.tintCanvas = document.createElement('canvas');
    this.tintCanvas.width = SPRITE_FRAME_SIZE;
    this.tintCanvas.height = SPRITE_FRAME_SIZE;
    const tCtx = this.tintCanvas.getContext('2d');
    if (!tCtx) {
      throw new Error('Could not acquire offscreen tint context');
    }
    this.tintCtx = tCtx;
    this.tintCtx.imageSmoothingEnabled = false;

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

    this.stageSkyGradients = {
      neon_rooftop: rooftopSky,
      shibuya_skyrail: shibuyaSky,
    };

    const rooftopFloor = ctx.createLinearGradient(0, GROUND_Y - 12, 0, STAGE_HEIGHT);
    rooftopFloor.addColorStop(0, 'rgba(0, 229, 255, 0.14)');
    rooftopFloor.addColorStop(0.5, 'rgba(18, 28, 62, 0.08)');
    rooftopFloor.addColorStop(1, 'rgba(6, 10, 24, 0.18)');

    const shibuyaFloor = ctx.createLinearGradient(0, 412, 0, STAGE_HEIGHT);
    shibuyaFloor.addColorStop(0, 'rgba(255, 130, 56, 1)');
    shibuyaFloor.addColorStop(0.5, 'rgba(255, 198, 92, 0.68)');
    shibuyaFloor.addColorStop(1, 'rgba(180, 40, 60, 0.36)');

    this.stageFloorGradients = {
      neon_rooftop: rooftopFloor,
      shibuya_skyrail: shibuyaFloor,
    };

    const vignette = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    vignette.addColorStop(0, 'rgba(4, 7, 18, 0.32)');
    vignette.addColorStop(0.55, 'rgba(4, 7, 18, 0.03)');
    vignette.addColorStop(1, 'rgba(4, 7, 18, 0.22)');
    this.stageVignetteGradient = vignette;

    const sunReflect = ctx.createRadialGradient(0, 0, 16, 0, 0, 210);
    sunReflect.addColorStop(0, 'rgba(255, 215, 110, 0.14)');
    sunReflect.addColorStop(0.5, 'rgba(255, 110, 60, 0.06)');
    sunReflect.addColorStop(1, 'rgba(255, 110, 60, 0)');
    this.shibuyaSunReflectGradient = sunReflect;

    const rooftopSigns = [
      { x: 118, y: 86, w: 54, h: 146, color: '#00e5ff' },
      { x: 246, y: 82, w: 42, h: 96, color: '#d946ef' },
      { x: 604, y: 124, w: 44, h: 96, color: '#00e5ff' },
      { x: 712, y: 86, w: 64, h: 140, color: '#ec4899' },
    ];
    this.rooftopSignGradients = rooftopSigns.map((s) => {
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const rad = Math.max(s.w, s.h) * 0.72;
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      grad.addColorStop(0, s.color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      return { cx, cy, rad, grad };
    });

    const shibuyaSigns = [
      { x: 132, y: 205, r: 62, color: '#ff7b29' },
      { x: 198, y: 205, r: 58, color: '#e879f9' },
      { x: 548, y: 230, r: 68, color: '#ff3b30' },
    ];
    this.shibuyaSignGradients = shibuyaSigns.map((s) => {
      const grad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, s.r);
      grad.addColorStop(0, s.color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      return { x: s.x, y: s.y, r: s.r, grad };
    });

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
    };

    this.initStageAtmosphere();
    void this.loadAssets();
  }

  private initStageAtmosphere(): void {
    this.rain = [];
    for (let i = 0; i < 64; i++) {
      this.rain.push({
        x: (i * 157) % STAGE_WIDTH,
        y: (i * 89) % STAGE_HEIGHT,
        speedY: 11 + (i % 5) * 2.2,
        length: 12 + (i % 4) * 5,
        alpha: 0.08 + (i % 4) * 0.045,
      });
    }

    this.ripples = [];
    for (let i = 0; i < 18; i++) {
      this.ripples.push({
        x: 48 + ((i * 179) % (STAGE_WIDTH - 96)),
        y: GROUND_Y - 16 + ((i * 23) % 52),
        radius: (i * 3) % 14,
        maxRadius: 11 + (i % 4) * 4,
        alpha: 0.25,
        splashTimer: i % 3 === 0 ? 4 : 0,
      });
    }

    const emberPalette = ['#ff4d3d', '#ff7b29', '#ffb830', '#ffe066'];
    this.embers = [];
    for (let i = 0; i < 38; i++) {
      this.embers.push({
        x: (i * 131) % STAGE_WIDTH,
        y: 36 + ((i * 73) % (GROUND_Y - 24)),
        vx: -0.35 - (i % 4) * 0.22,
        vy: -0.22 - (i % 3) * 0.16,
        size: i % 5 === 0 ? 4 : i % 2 === 0 ? 3 : 2,
        color: emberPalette[i % emberPalette.length],
        phase: i * 0.7,
      });
    }
  }

  public async loadAssets(): Promise<void> {
    // Stage 1: NEO TOKYO ROOFTOP (.jpg primary as specified, .png fallback)
    loadImage(`${import.meta.env.BASE_URL}sprites/stage_neon_rooftop.jpg`)
      .catch(() => loadImage(`${import.meta.env.BASE_URL}sprites/stage_neon_rooftop.png`))
      .then((img) => {
        this.stageImages.neon_rooftop = img;
      })
      .catch(() => {
        // Fallback procedural skyline drawn automatically if missing
      });

    // Stage 2: SHIBUYA SKYRAIL
    loadImage(`${import.meta.env.BASE_URL}sprites/stage_shibuya_skyrail.jpg`)
      .then((img) => {
        this.stageImages.shibuya_skyrail = img;
      })
      .catch(() => {
        // Fallback procedural sunset skyline drawn automatically if missing
      });

    const fighterIds: readonly FighterId[] = ROSTER_ORDER;
    const keys: SpriteSheetKey[] = [
      'idle',
      'walk',
      'attacks',
      'specials',
      'reactions',
      'portrait',
    ];

    const tasks: Promise<void>[] = [];
    for (const id of fighterIds) {
      for (const key of keys) {
        tasks.push(
          loadImage(`${import.meta.env.BASE_URL}sprites/${id}/${key}.png`)
            .then((img) => {
              this.sheets[id][key] = img;
            })
            .catch(() => {
              // Keep null fallback
            }),
        );
      }
    }
    await Promise.all(tasks);
  }

  public resetTransientVfx(): void {
    this.afterimages = [];
    this.sparks = [];
    this.auraSparks = [];
    this.seenCalloutIds.clear();
    this.koFlashAlpha = 0;
    this.neonFlickerTimer = 0;
    this.lightningAlpha = 0;
    this.camZoom = CAMERA_MIN_ZOOM;
    this.camCenterX = STAGE_WIDTH / 2;
    this.camCenterY = STAGE_HEIGHT / 2;
    this.lastBannerKey = '';
    this.bannerAnimFrame = 0;
    this.lastComboCount = [0, 0];
    this.comboPopFrame = [0, 0];
  }

  private resolveStageId(state: GameState): StageId {
    return state.stageId === 'shibuya_skyrail' ? 'shibuya_skyrail' : 'neon_rooftop';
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
      x: (wx - clamped.x) * this.camZoom + STAGE_WIDTH / 2,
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

    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      const owner = state.fighters[state.superFlashOwner];
      targetZoom = CAMERA_DRAMATIC_ZOOM;
      targetX = owner.x * 0.72 + ((f0.x + f1.x) * 0.5) * 0.28;
      targetY = Math.min(STAGE_HEIGHT / 2 + 24, owner.y - 102);
      lerp = 0.22;
    } else if (state.phase === 'koSlowMo') {
      const defeated = this.getDefeatedFighter(state);
      targetZoom = CAMERA_DRAMATIC_ZOOM;
      targetX = defeated.x * 0.7 + ((f0.x + f1.x) * 0.5) * 0.3;
      targetY = Math.min(STAGE_HEIGHT / 2 + 28, defeated.y - 96);
      lerp = 0.16;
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

    this.camZoom += (targetZoom - this.camZoom) * lerp;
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

  private pushSparkEvent(ev: SparkEvent): void {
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
      ev.type === 'mineDetonate' ||
      ev.type === 'flameBurst' ||
      ev.type === 'slashTrail' ||
      ev.type === 'koBurst'
    ) {
      this.triggerNeonFlicker(
        ev.color ?? (ev.type === 'exFlash' ? '#ffd700' : '#ff3b6b'),
        ev.strength === 'super' || ev.type === 'superFlash' || ev.type === 'koBurst' ? 28 : 18,
      );
    }

    this.sparks.push({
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
    });
  }

  /**
   * Called once per simulation tick (60Hz) right after stepGame so no VFX
   * events are ever dropped even if multiple sim steps run in one RAF frame.
   */
  public ingestSimulationTick(state: GameState): void {
    this.animTick += 1;

    // Detect KO transition for dramatic white/crimson impact flash
    if (this.prevPhase !== 'koSlowMo' && state.phase === 'koSlowMo') {
      this.koFlashAlpha = 1.0;
      this.triggerNeonFlicker('#ff2a4b', 34);
    }
    this.prevPhase = state.phase;
    if (this.koFlashAlpha > 0) {
      this.koFlashAlpha = Math.max(0, this.koFlashAlpha - 0.04);
    }

    if (this.neonFlickerTimer > 0) {
      this.neonFlickerTimer -= 1;
    }

    // Update dynamic fighting camera
    this.updateCamera(state);

    // Track banner change for crisp pop-in animation
    const bannerKey = `${state.banner ?? ''}:${state.bannerText}:${state.bannerSubtext}`;
    if (bannerKey !== this.lastBannerKey) {
      this.lastBannerKey = bannerKey;
      this.bannerAnimFrame = 0;
    } else {
      this.bannerAnimFrame += 1;
    }

    // Track combo increment pop
    for (let i = 0; i < 2; i++) {
      const c = state.fighters[i].comboCount;
      if (c > this.lastComboCount[i]) {
        this.comboPopFrame[i] = 10;
      } else if (this.comboPopFrame[i] > 0) {
        this.comboPopFrame[i] -= 1;
      }
      this.lastComboCount[i] = c;
    }

    // Ingest sparkEvents (falling back to vfxEvents if sparkEvents is empty)
    const incomingEvents =
      state.sparkEvents.length > 0 ? state.sparkEvents : state.vfxEvents;
    for (const ev of incomingEvents) {
      this.pushSparkEvent(ev);
    }

    // Detect fresh COUNTER! callouts to spawn crisp crimson/gold counter spark ring bursts
    const activeCalloutIds = new Set<number>();
    for (const c of state.callouts) {
      activeCalloutIds.add(c.id);
      if (!this.seenCalloutIds.has(c.id)) {
        this.seenCalloutIds.add(c.id);
        if (c.text === 'COUNTER!') {
          this.sparks.push({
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
      if (!activeCalloutIds.has(id)) {
        this.seenCalloutIds.delete(id);
      }
    }

    // Record renderer-side motion afterimages for Specials & Supers
    // (Dashes and EX specials already populate state.afterimages cleanly in combat.ts)
    for (const f of state.fighters) {
      const def = getFighterDef(f.fighterId);
      const activeMove =
        f.state === 'attack' && f.currentMove ? def.moves[f.currentMove] : null;
      const isRegularSpecialOrSuper =
        activeMove !== null &&
        (f.currentMove === 'special1' ||
          f.currentMove === 'special2' ||
          f.currentMove === 'super');

      if (
        isRegularSpecialOrSuper &&
        state.superFlashFrames === 0 &&
        this.animTick % 2 === 0
      ) {
        const pose = this.resolveFighterPose(f);
        const isSuper = f.currentMove === 'super';
        this.afterimages.push({
          fighterId: f.fighterId,
          sheet: pose.sheet,
          frameIndex: pose.frameIndex,
          x: f.x,
          y: f.y,
          facing: f.facing,
          color: isSuper ? def.accentColor : def.secondaryColor,
          alpha: isSuper ? 0.66 : 0.44,
          age: 0,
          maxAge: isSuper ? 13 : 8,
        });
      }

      // Emit rising golden sparks during EX specials, or fighter accent sparks when super ready/active
      const isExMove = Boolean(activeMove?.isEx);
      const isSuperMove = f.state === 'attack' && f.currentMove === 'super';
      const hasFullMeter = f.superMeter >= MAX_SUPER_METER;

      if (isExMove && this.animTick % 2 === 0) {
        const spread = ((this.animTick * 41 + f.playerIndex * 59) % 86) - 43;
        this.auraSparks.push({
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
        this.auraSparks.push({
          x: f.x + spread,
          y: f.y - 6 - ((this.animTick * 19) % 34),
          vy: -2.2 - ((this.animTick * 7) % 10) * 0.25,
          size: 3 + (this.animTick % 3),
          color: this.animTick % 2 === 0 ? def.accentColor : def.secondaryColor,
          life: 0,
          maxLife: 22,
        });
      }
    }

    // Advance local afterimages
    for (const img of this.afterimages) {
      img.age += 1;
    }
    this.afterimages = this.afterimages.filter((a) => a.age < a.maxAge);

    // Advance sparks
    for (const sp of this.sparks) {
      sp.age += 1;
    }
    this.sparks = this.sparks.filter((s) => s.age < s.maxAge);

    // Advance aura sparks
    for (const p of this.auraSparks) {
      p.y += p.vy;
      p.life += 1;
    }
    this.auraSparks = this.auraSparks.filter((p) => p.life < p.maxLife);

    // Advance stage-specific ambient atmosphere
    const weatherSpeed =
      state.superFlashFrames > 0 ? 0.22 : state.phase === 'koSlowMo' ? 0.3 : 1;
    const stageId = this.resolveStageId(state);

    if (stageId === 'neon_rooftop') {
      // Distant lightning cadence
      if (this.lightningAlpha > 0) {
        this.lightningAlpha = Math.max(0, this.lightningAlpha - 0.065);
      } else {
        this.lightningCooldown -= 1;
        if (this.lightningCooldown <= 0) {
          this.lightningAlpha = 0.72;
          this.lightningSeed = (this.lightningSeed * 1664525 + 1013904223) >>> 0;
          const leftSide = (this.lightningSeed & 1) === 0;
          this.lightningBoltX = leftSide
            ? 150 + (this.lightningSeed % 220)
            : 590 + (this.lightningSeed % 220);
          this.lightningCooldown = 250 + (this.lightningSeed % 210);
        }
      }

      // Rain & wet rooftop splash ripples along GROUND_Y
      for (const r of this.rain) {
        r.x -= 1.8 * weatherSpeed;
        r.y += r.speedY * weatherSpeed;
        if (r.y > STAGE_HEIGHT) {
          r.y = -r.length;
          r.x = (r.x + STAGE_WIDTH + 93) % STAGE_WIDTH;
        }
        if (r.x < 0) r.x += STAGE_WIDTH;
      }
      for (const rip of this.ripples) {
        rip.radius += 0.34 * weatherSpeed;
        if (rip.splashTimer > 0) {
          rip.splashTimer -= 1;
        }
        if (rip.radius >= rip.maxRadius) {
          rip.radius = 1;
          rip.x = 48 + ((rip.x + 217) % (STAGE_WIDTH - 96));
          rip.y = GROUND_Y - 14 + (((rip.x * 13) | 0) % 48);
          rip.splashTimer = 6;
        }
        rip.alpha = (1 - rip.radius / rip.maxRadius) * 0.28;
      }
    } else {
      // Stage 2: SHIBUYA SKYRAIL cyber-bullet-train & drifting sunset embers
      if (this.trainBeam.active) {
        this.trainBeam.x += this.trainBeam.dir * this.trainBeam.speed * weatherSpeed;
        if (
          (this.trainBeam.dir === 1 && this.trainBeam.x > STAGE_WIDTH + this.trainBeam.length) ||
          (this.trainBeam.dir === -1 && this.trainBeam.x < -this.trainBeam.length)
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
              ? -this.trainBeam.length
              : STAGE_WIDTH + this.trainBeam.length;
        }
      }

      for (const e of this.embers) {
        e.x += (e.vx + Math.sin(this.animTick * 0.04 + e.phase) * 0.25) * weatherSpeed;
        e.y += e.vy * weatherSpeed;
        if (e.x < -8) e.x = STAGE_WIDTH + 6;
        if (e.y < 16) {
          e.y = GROUND_Y - 10;
          e.x = (e.x + 173) % STAGE_WIDTH;
        }
      }
    }
  }

  public render(state: GameState): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const stageId = this.resolveStageId(state);
    const shakeX = clamp(state.screenShake.offsetX, -18, 18);
    const shakeY = clamp(state.screenShake.offsetY, -18, 18);
    const camClamped = this.clampCameraCenter(this.camZoom, this.camCenterX, this.camCenterY);

    ctx.save();
    // Dynamic fighting camera transform + subtle screen shake
    ctx.translate(STAGE_WIDTH / 2 + shakeX, STAGE_HEIGHT / 2 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-camClamped.x, -camClamped.y);
    ctx.imageSmoothingEnabled = false;

    // 1. Stage backdrop + reactive stage polish
    this.drawStage(ctx, stageId);

    // 2. Stage-specific ground ripples / warm reflections
    if (stageId === 'neon_rooftop') {
      this.drawFloorRipples(ctx);
    } else {
      this.drawWarmGroundReflections(ctx);
    }

    // 3. Super Flash dark backdrop + diagonal anime speedlines behind active fighter
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperFlashBackdrop(ctx, state);
    }

    // 3.5. Kurogane Eclipse Judgment screen-darkening crimson eclipse backdrop
    const eclipseKurogane =
      state.superFlashFrames === 0
        ? state.fighters.find(
            (f) =>
              f.fighterId === 'kurogane' &&
              f.state === 'attack' &&
              f.currentMove === 'super' &&
              f.moveFrame >= 4 &&
              f.moveFrame <= 40,
          ) ?? null
        : null;
    if (eclipseKurogane) {
      this.drawKuroganeEclipseBackdrop(ctx, eclipseKurogane);
    }

    // 4. Floor reflections & contact shadows
    for (const f of state.fighters) {
      this.drawFighterShadowAndReflection(ctx, f, state, stageId);
    }

    // 5. Afterimage ghosts (combat.ts dash/EX ghosts + renderer super/special trails)
    for (const ghost of state.afterimages) {
      this.drawStateAfterimage(ctx, ghost);
    }
    for (const ai of this.afterimages) {
      this.drawAfterimage(ctx, ai);
    }

    // 6. Super / EX aura particles behind fighters
    this.drawAuraSparks(ctx);

    // 7. Fighters (attacker or super owner drawn on top for crisp overlap)
    const mirrorMatch = state.fighters[0].fighterId === state.fighters[1].fighterId;
    const drawOrder: [PlayerIndex, PlayerIndex] =
      state.superFlashOwner === 0
        ? [1, 0]
        : state.superFlashOwner === 1
          ? [0, 1]
          : state.fighters[0].state === 'attack' && state.fighters[1].state !== 'attack'
            ? [1, 0]
            : [0, 1];

    for (const idx of drawOrder) {
      this.drawFighter(ctx, state.fighters[idx], state, mirrorMatch);
    }

    // 8. Projectiles
    for (const proj of state.projectiles) {
      this.drawProjectile(ctx, proj);
    }

    // 8.5. Kurogane Eclipse Judgment full-arena crimson lightning dimension slashes
    if (eclipseKurogane) {
      this.drawKuroganeEclipseSlashes(ctx, eclipseKurogane);
    }

    // 9. Pixelated ground dust puffs
    this.drawDustPuffs(ctx, state.dustPuffs);

    // 10. Hit sparks, parry rings, throw tech X-clash, wall bounce cracks, counter bursts
    this.drawSparks(ctx);

    // 11. Foreground weather / embers
    if (stageId === 'neon_rooftop') {
      this.drawRain(ctx);
    } else {
      this.drawSunsetEmbers(ctx);
    }

    // 12. Training mode Hitbox / Hurtbox / Pushbox / Throw Range debug overlay (world space)
    const showDebugBoxes = Boolean(
      state.debugHitboxes || state.trainingConfig?.showHitboxes,
    );
    if (showDebugBoxes) {
      this.drawHitboxDebugOverlay(ctx, state);
    }

    ctx.restore();

    // 13. Screen-space dramatic overlays (no shake)
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperCutInBanner(ctx, state);
    }

    if (state.phase === 'koSlowMo' || this.koFlashAlpha > 0) {
      this.drawKoOverlay(ctx, state);
    }

    // 14. Floating combat callouts (PARRY!, COUNTER!, TECH!, FIRST ATTACK!, etc.)
    if (state.callouts.length > 0 && state.superFlashFrames === 0) {
      this.drawCombatCallouts(ctx, state);
    }

    // 15. Floating combo counters
    this.drawComboCounter(ctx, state.fighters[0], 0);
    this.drawComboCounter(ctx, state.fighters[1], 1);

    // 16. Bold arcade announcer banners
    if (state.banner && state.bannerText && state.superFlashFrames === 0) {
      this.drawAnnouncerBanner(ctx, state);
    }

    // 17. Training debug hitbox legend pill
    if (showDebugBoxes) {
      this.drawHitboxLegend(ctx);
    }
  }

  private drawStage(ctx: CanvasRenderingContext2D, stageId: StageId): void {
    const pad = STAGE_DRAW_PAD;
    const stageImg = this.stageImages[stageId];

    if (stageImg) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        stageImg,
        -pad,
        -pad,
        STAGE_WIDTH + pad * 2,
        STAGE_HEIGHT + pad * 2,
      );
    } else if (stageId === 'shibuya_skyrail') {
      // Fallback procedural sunset skyline while Shibuya Skyrail image loads (cached sky gradient)
      ctx.fillStyle = this.stageSkyGradients.shibuya_skyrail;
      ctx.fillRect(-pad, -pad, STAGE_WIDTH + pad * 2, STAGE_HEIGHT + pad * 2);
      ctx.fillStyle = '#25263a';
      ctx.fillRect(-pad, GROUND_Y - 14, STAGE_WIDTH + pad * 2, STAGE_HEIGHT - GROUND_Y + 42);
      ctx.fillStyle = '#e5a922';
      ctx.fillRect(-pad, GROUND_Y - 2, STAGE_WIDTH + pad * 2, 12);
    } else {
      // Fallback procedural neon rooftop skyline while loading (cached sky gradient)
      ctx.fillStyle = this.stageSkyGradients.neon_rooftop;
      ctx.fillRect(-pad, -pad, STAGE_WIDTH + pad * 2, STAGE_HEIGHT + pad * 2);
      ctx.fillStyle = '#151c38';
      ctx.fillRect(-pad, GROUND_Y - 12, STAGE_WIDTH + pad * 2, STAGE_HEIGHT - GROUND_Y + 40);
      ctx.fillStyle = this.stageFloorGradients.neon_rooftop;
      ctx.fillRect(-pad, GROUND_Y - 12, STAGE_WIDTH + pad * 2, STAGE_HEIGHT - GROUND_Y + 40);
      ctx.fillStyle = 'rgba(0, 229, 255, 0.25)';
      ctx.fillRect(-pad, GROUND_Y - 12, STAGE_WIDTH + pad * 2, 2);
    }

    // Stage-specific reactive atmospheric effects behind fighters
    if (stageId === 'neon_rooftop') {
      this.drawRooftopLightning(ctx);
      this.drawRooftopNeonFlicker(ctx);
    } else {
      this.drawShibuyaBulletTrain(ctx);
      this.drawShibuyaNeonPulse(ctx);
    }

    // Subtle contrast vignette for fighter silhouette readability (cached gradient)
    ctx.fillStyle = this.stageVignetteGradient;
    ctx.fillRect(-pad, -pad, STAGE_WIDTH + pad * 2, STAGE_HEIGHT + pad * 2);
  }

  private drawRooftopLightning(ctx: CanvasRenderingContext2D): void {
    if (this.lightningAlpha <= 0.02) return;
    // Double-strobe envelope for authentic distant storm flash
    const strobe =
      this.lightningAlpha > 0.56 ||
      (this.lightningAlpha > 0.24 && this.lightningAlpha < 0.42)
        ? this.lightningAlpha
        : this.lightningAlpha * 0.35;

    ctx.save();
    // Soft distant sky illumination above the skyline
    const skyGlow = ctx.createRadialGradient(
      this.lightningBoltX,
      54,
      12,
      this.lightningBoltX,
      68,
      310,
    );
    skyGlow.addColorStop(0, `rgba(195, 225, 255, ${(strobe * 0.34).toFixed(3)})`);
    skyGlow.addColorStop(0.5, `rgba(110, 165, 255, ${(strobe * 0.14).toFixed(3)})`);
    skyGlow.addColorStop(1, 'rgba(110, 165, 255, 0)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, STAGE_WIDTH, 240);

    // Subtle jagged distant lightning bolt in dark upper sky
    if (strobe > 0.2) {
      ctx.strokeStyle = `rgba(225, 244, 255, ${(strobe * 0.72).toFixed(3)})`;
      ctx.lineWidth = 2;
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
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRooftopNeonFlicker(ctx: CanvasRenderingContext2D): void {
    // Subtle ambient sign pulse + sharp reactive neon flicker on heavy/EX/super hits
    const reactive = this.neonFlickerTimer > 0;
    const flickerWave = reactive
      ? this.neonFlickerTimer % 3 === 0
        ? 0.25
        : (this.neonFlickerTimer / 26) * 0.46
      : 0.045 + Math.sin(this.animTick * 0.07) * 0.02;

    if (flickerWave <= 0.01) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.rooftopSignGradients.length; i++) {
      const s = this.rooftopSignGradients[i];
      const useHitTint = reactive && (i + this.neonFlickerTimer) % 2 === 0;
      if (useHitTint) {
        const rad = s.rad * 1.32;
        const grad = ctx.createRadialGradient(s.cx, s.cy, 4, s.cx, s.cy, rad);
        grad.addColorStop(0, this.neonFlickerColor);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = flickerWave * 0.85;
        ctx.fillStyle = grad;
        ctx.fillRect(s.cx - rad, s.cy - rad, rad * 2, rad * 2);
      } else {
        ctx.globalAlpha = flickerWave * (reactive ? 0.85 : 0.65);
        ctx.fillStyle = s.grad;
        ctx.fillRect(s.cx - s.rad, s.cy - s.rad, s.rad * 2, s.rad * 2);
      }
    }
    ctx.restore();
  }

  private drawShibuyaBulletTrain(ctx: CanvasRenderingContext2D): void {
    if (!this.trainBeam.active) return;

    ctx.save();
    // Clip cleanly to the mid-ground monorail corridor behind the railing
    ctx.beginPath();
    ctx.rect(-STAGE_DRAW_PAD, 266, STAGE_WIDTH + STAGE_DRAW_PAD * 2, 86);
    ctx.clip();

    const { x, y, dir, length } = this.trainBeam;
    const headX = x;
    const tailX = x - dir * length;

    ctx.globalCompositeOperation = 'lighter';

    // Wide electric-cyan atmospheric motion streak
    const mainGrad = ctx.createLinearGradient(headX, y, tailX, y);
    mainGrad.addColorStop(0, 'rgba(235, 255, 255, 0.92)');
    mainGrad.addColorStop(0.14, 'rgba(56, 232, 255, 0.72)');
    mainGrad.addColorStop(0.55, 'rgba(0, 140, 255, 0.34)');
    mainGrad.addColorStop(1, 'rgba(0, 80, 200, 0)');

    ctx.fillStyle = mainGrad;
    const bodyLeft = Math.min(headX, tailX);
    ctx.fillRect(bodyLeft, y - 15, length, 30);

    // Crisp horizontal white-cyan window light bands (pixel-sharp)
    const bandOffsets = [-10, -2, 7];
    const bandHeights = [3, 5, 3];
    for (let i = 0; i < bandOffsets.length; i++) {
      const bGrad = ctx.createLinearGradient(headX, y, tailX, y);
      bGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      bGrad.addColorStop(0.28, 'rgba(130, 245, 255, 0.65)');
      bGrad.addColorStop(1, 'rgba(0, 210, 255, 0)');
      ctx.fillStyle = bGrad;
      ctx.fillRect(bodyLeft, y + bandOffsets[i], length * 0.92, bandHeights[i]);
    }

    // Piercing headlight flare at train nose
    const noseGlow = ctx.createRadialGradient(headX, y + 6, 2, headX, y + 6, 48);
    noseGlow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    noseGlow.addColorStop(0.35, 'rgba(72, 240, 255, 0.55)');
    noseGlow.addColorStop(1, 'rgba(0, 180, 255, 0)');
    ctx.fillStyle = noseGlow;
    ctx.fillRect(headX - 48, y - 42, 96, 96);

    ctx.restore();
  }

  private drawShibuyaNeonPulse(ctx: CanvasRenderingContext2D): void {
    const reactive = this.neonFlickerTimer > 0;
    const intensity = reactive
      ? (this.neonFlickerTimer / 26) * 0.38
      : 0.05 + Math.sin(this.animTick * 0.06) * 0.02;
    if (intensity <= 0.01) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = intensity;
    for (const s of this.shibuyaSignGradients) {
      if (reactive) {
        const grad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, s.r);
        grad.addColorStop(0, this.neonFlickerColor);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = s.grad;
      }
      ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    ctx.restore();
  }

  private drawFloorRipples(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const r of this.ripples) {
      ctx.strokeStyle = `rgba(145, 232, 255, ${r.alpha.toFixed(3)})`;
      ctx.lineWidth = 1;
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
        ctx.fillStyle = `rgba(205, 244, 255, ${(r.splashTimer / 6) * 0.55})`;
        ctx.fillRect(Math.round(r.x - 3 - lift * 0.4), Math.round(r.y - lift), 2, 2);
        ctx.fillRect(Math.round(r.x + 2 + lift * 0.4), Math.round(r.y - lift), 2, 2);
      }
    }
    ctx.restore();
  }

  private drawWarmGroundReflections(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // Warm sunset amber/crimson sheen shimmering gently across the skyrail platform (cached gradient)
    const shimmer = 0.08 + Math.sin(this.animTick * 0.05) * 0.025;
    ctx.globalAlpha = shimmer * 1.1;
    ctx.fillStyle = this.stageFloorGradients.shibuya_skyrail;
    ctx.fillRect(-STAGE_DRAW_PAD, 412, STAGE_WIDTH + STAGE_DRAW_PAD * 2, STAGE_HEIGHT - 384);

    // Subtle sunlit reflection band along the tactile strip near GROUND_Y (cached radial gradient)
    ctx.globalAlpha = 1;
    const sunBandX = 418 + Math.sin(this.animTick * 0.03) * 12;
    ctx.translate(sunBandX, GROUND_Y + 6);
    ctx.fillStyle = this.shibuyaSunReflectGradient;
    ctx.fillRect(-210, 412 - (GROUND_Y + 6), 420, STAGE_HEIGHT - 412);
    ctx.restore();
  }

  private drawRain(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineWidth = 1.2;
    for (const r of this.rain) {
      ctx.strokeStyle = `rgba(175, 228, 255, ${r.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - 2.6, r.y + r.length);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSunsetEmbers(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const e of this.embers) {
      const twinkle = 0.45 + 0.45 * Math.sin(this.animTick * 0.12 + e.phase);
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = e.color;
      ctx.fillRect(Math.round(e.x), Math.round(e.y), e.size, e.size);
      // Warm pixel halo on larger embers
      if (e.size >= 3) {
        ctx.globalAlpha = twinkle * 0.3;
        ctx.fillStyle = '#ffe596';
        ctx.fillRect(Math.round(e.x) - 1, Math.round(e.y) - 1, e.size + 2, e.size + 2);
      }
    }
    ctx.restore();
  }

  private resolveFighterPose(
    fighter: FighterState,
  ): { sheet: SpriteSheetKey; frameIndex: number; offsetY: number } {
    const def = getFighterDef(fighter.fighterId);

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
          frameIndex: Math.floor(fighter.stateFrame / 7) % 4,
          offsetY: 0,
        };
      case 'walkBackward':
        return {
          sheet: 'walk',
          frameIndex: 3 - (Math.floor(fighter.stateFrame / 8) % 4),
          offsetY: 0,
        };
      case 'dashForward':
        return {
          sheet: 'walk',
          frameIndex: Math.floor(fighter.stateFrame / 3) % 4,
          offsetY: 0,
        };
      case 'dashBackward':
        return {
          sheet: 'walk',
          frameIndex: 2,
          offsetY: -6,
        };
      case 'parry':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'throwAttempt':
        return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
      case 'thrown':
      case 'wallBounce':
        return { sheet: 'reactions', frameIndex: 1, offsetY: 0 };
      case 'throwTech':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'crouch':
        return { sheet: 'attacks', frameIndex: 3, offsetY: 2 };
      case 'jump':
        return { sheet: 'specials', frameIndex: 2, offsetY: 0 };
      case 'blockStand':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 0 };
      case 'blockCrouch':
        return { sheet: 'reactions', frameIndex: 0, offsetY: 16 };
      case 'hitstun':
        return { sheet: 'reactions', frameIndex: 1, offsetY: 0 };
      case 'knockdown':
      case 'ko':
        return {
          sheet: 'reactions',
          frameIndex: fighter.grounded ? 2 : 1,
          offsetY: fighter.grounded ? 6 : 0,
        };
      case 'victory':
        return { sheet: 'reactions', frameIndex: 3, offsetY: 0 };
      case 'attack': {
        if (!fighter.currentMove) {
          return { sheet: 'idle', frameIndex: 0, offsetY: 0 };
        }
        const move = def.moves[fighter.currentMove];
        // Kinetic multi-frame cyber slash animation for Yumi's super
        if (fighter.fighterId === 'yumi' && fighter.currentMove === 'super') {
          if (fighter.moveFrame < move.startup) {
            return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
          }
          if (fighter.moveFrame < move.startup + move.active) {
            const cycle = Math.floor((fighter.moveFrame - move.startup) / 5) % 3;
            if (cycle === 0) return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
            if (cycle === 1) return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
            return { sheet: 'specials', frameIndex: 1, offsetY: 0 };
          }
          return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
        }

        // Kinetic omnislash animation for Kage's Phantom Mirage super
        if (fighter.fighterId === 'kage' && fighter.currentMove === 'super') {
          if (fighter.moveFrame < move.startup) {
            return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
          }
          if (fighter.moveFrame < move.startup + move.active) {
            const cycle = Math.floor((fighter.moveFrame - move.startup) / 4) % 4;
            if (cycle === 0) return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
            if (cycle === 1) return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
            if (cycle === 2) return { sheet: 'specials', frameIndex: 0, offsetY: 0 };
            return { sheet: 'attacks', frameIndex: 2, offsetY: 0 };
          }
          return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
        }

        // Kinetic Muay Thai multi-hit animations for RAJA (Cyclone Elbow, EX Barrage & Nine-Limb Fury)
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
          if (fighter.currentMove === 'super') {
            if (fighter.moveFrame < move.startup) {
              return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
            }
            if (fighter.moveFrame < 11) return { sheet: 'attacks', frameIndex: 0, offsetY: 0 };
            if (fighter.moveFrame < 16) return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
            if (fighter.moveFrame < 21) return { sheet: 'attacks', frameIndex: 2, offsetY: 0 };
            if (fighter.moveFrame < 28) return { sheet: 'specials', frameIndex: 1, offsetY: 0 };
            if (fighter.moveFrame < 40) return { sheet: 'specials', frameIndex: 0, offsetY: 0 };
            return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
          }
        }

        // Kinetic Odachi animations for KUROGANE (Eclipse Judgment super)
        if (fighter.fighterId === 'kurogane' && fighter.currentMove === 'super') {
          if (fighter.moveFrame < move.startup) {
            return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
          }
          if (fighter.moveFrame < 13) return { sheet: 'specials', frameIndex: 1, offsetY: 0 };
          if (fighter.moveFrame < 19) return { sheet: 'specials', frameIndex: 0, offsetY: 0 };
          if (fighter.moveFrame < 26) return { sheet: 'attacks', frameIndex: 1, offsetY: 0 };
          if (fighter.moveFrame < 36) return { sheet: 'specials', frameIndex: 3, offsetY: 0 };
          return { sheet: 'specials', frameIndex: 1, offsetY: 0 };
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
    const altitude = Math.max(0, GROUND_Y - fighter.y);
    const scale = Math.max(0.42, 1 - altitude / 240);
    const fx = Math.round(fighter.x);
    const def = getFighterDef(fighter.fighterId);
    const activeMove =
      fighter.state === 'attack' && fighter.currentMove
        ? def.moves[fighter.currentMove]
        : null;
    const isExActive = Boolean(activeMove?.isEx);

    // Contact shadow on floor
    ctx.save();
    ctx.fillStyle = `rgba(2, 4, 12, ${(0.62 * scale).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(fx, GROUND_Y + 3, 62 * scale, 13 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ground ring glow when EX special is active, super meter is full, or during super
    if (
      isExActive ||
      fighter.superMeter >= MAX_SUPER_METER ||
      (fighter.state === 'attack' && fighter.currentMove === 'super')
    ) {
      const pulse = 0.36 + Math.sin(this.animTick * 0.25) * 0.16;
      ctx.strokeStyle = isExActive ? '#ffd700' : def.accentColor;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = isExActive ? 3 : 2.5;
      ctx.beginPath();
      ctx.ellipse(fx, GROUND_Y + 3, 74 * scale, 16 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Subtle floor mirrored sprite reflection (clipped strictly below GROUND_Y)
    if (state.superFlashFrames === 0 && altitude < 140) {
      const pose = this.resolveFighterPose(fighter);
      const sheetImg = this.sheets[fighter.fighterId][pose.sheet];
      if (sheetImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(-STAGE_DRAW_PAD, GROUND_Y + 1, STAGE_WIDTH + STAGE_DRAW_PAD * 2, STAGE_HEIGHT - GROUND_Y + STAGE_DRAW_PAD);
        ctx.clip();

        ctx.translate(fx, GROUND_Y + 2 + altitude * 0.35);
        ctx.scale(fighter.facing, -0.42);
        const baseAlpha = stageId === 'shibuya_skyrail' ? 0.13 : 0.17;
        ctx.globalAlpha = Math.max(0.03, baseAlpha * scale);
        ctx.imageSmoothingEnabled = false;
        if (stageId === 'shibuya_skyrail') {
          const warmRef = this.createTintedFrame(sheetImg, pose.frameIndex, '#ffb35c', 0.32);
          ctx.drawImage(
            warmRef,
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
            pose.frameIndex * SPRITE_FRAME_SIZE,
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

  private createTintedFrame(
    img: HTMLImageElement,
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
      frameIndex * SPRITE_FRAME_SIZE,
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

  private drawStateAfterimage(ctx: CanvasRenderingContext2D, ghost: AfterimageGhost): void {
    const sheetImg = this.sheets[ghost.fighterId][ghost.sheet];
    if (!sheetImg || ghost.alpha <= 0.02) return;

    const tinted = this.createTintedFrame(sheetImg, ghost.frameIndex, ghost.color, 0.82);
    ctx.save();
    ctx.translate(Math.round(ghost.x), Math.round(ghost.y));
    ctx.scale(ghost.facing, 1);
    ctx.globalAlpha = clamp(ghost.alpha, 0, 0.85);
    ctx.imageSmoothingEnabled = false;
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
    const sheetImg = this.sheets[entry.fighterId][entry.sheet];
    if (!sheetImg) return;
    const progress = entry.age / entry.maxAge;
    const alpha = entry.alpha * (1 - progress);
    if (alpha <= 0.02) return;

    const tinted = this.createTintedFrame(sheetImg, entry.frameIndex, entry.color, 0.78);
    ctx.save();
    ctx.translate(Math.round(entry.x), Math.round(entry.y));
    ctx.scale(entry.facing, 1);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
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
    for (const p of this.auraSparks) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.globalAlpha = alpha * 0.88;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size * 2);
    }
    ctx.restore();
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    state: GameState,
    mirrorMatch: boolean,
  ): void {
    const pose = this.resolveFighterPose(fighter);
    const sheetImg = this.sheets[fighter.fighterId][pose.sheet];
    const def = getFighterDef(fighter.fighterId);
    const activeMove =
      fighter.state === 'attack' && fighter.currentMove
        ? def.moves[fighter.currentMove]
        : null;

    // Hitstop recoil micro-shake on defender
    const hitShakeX =
      state.hitstopFrames > 0 &&
      (fighter.state === 'hitstun' || fighter.state === 'wallBounce')
        ? this.animTick % 2 === 0
          ? 4
          : -4
        : 0;

    const drawX = Math.round(fighter.x) + hitShakeX;
    const drawY = Math.round(fighter.y) + pose.offsetY;

    ctx.save();
    ctx.translate(drawX, drawY);

    const isExActive = Boolean(activeMove?.isEx);
    const isSuperActive =
      (fighter.state === 'attack' && fighter.currentMove === 'super') ||
      (state.superFlashFrames > 0 && state.superFlashOwner === fighter.playerIndex);
    const hasFullMeter = fighter.superMeter >= MAX_SUPER_METER;

    // EX golden energy halo or Super aura halo behind fighter
    if (isExActive) {
      const auraPulse = 1 + Math.sin(this.animTick * 0.45) * 0.12;
      const rad = 104 * auraPulse;
      const grad = ctx.createRadialGradient(0, -104, 14, 0, -104, rad);
      grad.addColorStop(0, 'rgba(255, 250, 195, 0.52)');
      grad.addColorStop(0.45, 'rgba(255, 215, 0, 0.34)');
      grad.addColorStop(1, 'rgba(255, 175, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, -104, rad, 0, Math.PI * 2);
      ctx.fill();
    } else if (isSuperActive || hasFullMeter) {
      const auraPulse = 1 + Math.sin(this.animTick * 0.28) * 0.1;
      const rad = isSuperActive ? 115 * auraPulse : 78 * auraPulse;
      const grad = ctx.createRadialGradient(0, -108, 12, 0, -108, rad);
      grad.addColorStop(
        0,
        isSuperActive ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 240, 180, 0.2)',
      );
      grad.addColorStop(0.45, `${def.accentColor}55`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, -108, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wakeup / backdash invincibility blink
    if (fighter.invincibleFrames > 0 && this.animTick % 4 < 2) {
      ctx.globalAlpha = 0.72;
    }

    ctx.save();
    ctx.scale(fighter.facing, 1);
    ctx.imageSmoothingEnabled = false;

    if (sheetImg) {
      // Glowing gold pixel outline behind fighter during EX specials
      if (isExActive) {
        const goldSilhouette = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          '#ffd700',
          1.0,
        );
        const outlineOffsets: ReadonlyArray<[number, number]> = [
          [-3, 0],
          [3, 0],
          [0, -3],
          [0, 3],
        ];
        ctx.save();
        ctx.globalAlpha = 0.78 + Math.sin(this.animTick * 0.6) * 0.16;
        for (const [ox, oy] of outlineOffsets) {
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
      }

      const isBlocking =
        fighter.state === 'blockStand' || fighter.state === 'blockCrouch';
      const isParrying = fighter.state === 'parry';
      const isHitFlash =
        fighter.flashTimer > 0 &&
        (fighter.state === 'hitstun' ||
          fighter.state === 'knockdown' ||
          fighter.state === 'wallBounce' ||
          fighter.state === 'ko');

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
      } else if (isHitFlash) {
        const tinted = this.createTintedFrame(
          sheetImg,
          pose.frameIndex,
          fighter.flashTimer > 3 ? '#ffffff' : '#ff9944',
          fighter.flashTimer > 3 ? 0.72 : 0.45,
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
      } else if (mirrorMatch && fighter.playerIndex === 1) {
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
          pose.frameIndex * SPRITE_FRAME_SIZE,
          0,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -ANCHOR_X,
          -ANCHOR_Y,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE,
        );
      }

      // Guard hexagonal energy shield in front of blocking fighter
      if (isBlocking) {
        this.drawGuardBarrier(
          ctx,
          fighter.state === 'blockCrouch',
          fighter.flashTimer > 0,
        );
      }

      // Kage Crescent Dive Kick emerald/gold kinetic slash arc trail (zero shadowBlur)
      if (
        fighter.fighterId === 'kage' &&
        fighter.state === 'attack' &&
        (fighter.currentMove === 'special2' || fighter.currentMove === 'exSpecial2') &&
        fighter.moveFrame >= 6 &&
        fighter.moveFrame <= 23
      ) {
        this.drawKageDiveKickTrail(
          ctx,
          fighter.currentMove === 'exSpecial2',
          fighter.moveFrame,
        );
      }

      // Raja golden flame aura & skyward flaming tiger knee burst (zero shadowBlur)
      if (
        fighter.fighterId === 'raja' &&
        fighter.state === 'attack' &&
        (fighter.currentMove === 'special1' ||
          fighter.currentMove === 'exSpecial1' ||
          fighter.currentMove === 'super')
      ) {
        this.drawRajaFlameAuraAndKneeBurst(ctx, fighter);
      }

      // Kurogane Iaijutsu sheath glint & blazing dimension slash trail (zero shadowBlur)
      if (
        fighter.fighterId === 'kurogane' &&
        fighter.state === 'attack' &&
        (fighter.currentMove === 'special2' || fighter.currentMove === 'exSpecial2')
      ) {
        this.drawKuroganeIaijutsuTrail(
          ctx,
          fighter.currentMove === 'exSpecial2',
          fighter.moveFrame,
        );
      }
    } else {
      // Clean fallback silhouette if sprite hasn't loaded yet
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-34, -144, 68, 144);
    }

    ctx.restore();

    // Small P1 / P2 indicator chevron above fighter in mirror matches
    if (mirrorMatch && state.phase === 'fighting') {
      ctx.font = 'bold italic 13px Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = fighter.playerIndex === 0 ? '#ff4466' : '#00e5ff';
      ctx.strokeStyle = '#050711';
      ctx.lineWidth = 3;
      const tag = fighter.playerIndex === 0 ? 'P1' : 'P2';
      ctx.strokeText(tag, 0, -238);
      ctx.fillText(tag, 0, -238);
    }

    ctx.restore();
  }

  private drawGuardBarrier(
    ctx: CanvasRenderingContext2D,
    crouching: boolean,
    impactFlash: boolean,
  ): void {
    const cx = 44;
    const cy = crouching ? -56 : -94;
    const r = impactFlash ? 44 : 36;
    ctx.save();
    ctx.strokeStyle = impactFlash ? '#ffffff' : '#52ebff';
    ctx.fillStyle = impactFlash
      ? 'rgba(130, 245, 255, 0.34)'
      : 'rgba(0, 200, 255, 0.16)';
    ctx.lineWidth = impactFlash ? 3 : 2;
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
    ctx.restore();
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
    const isSuper = moveId === 'super';
    const isEx = moveId === 'exSpecial1';

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Golden-crimson Muay Thai flame aura licking upward during super
    if (isSuper && f <= 44) {
      const auraIntensity = f >= 26 && f <= 40 ? 1.25 : 0.9;
      for (let i = 0; i < 7; i++) {
        const phase = this.animTick * 0.32 + i * 1.1;
        const ox = -38 + i * 13 + Math.sin(phase) * 5;
        const baseH = (58 + (i % 3) * 26 + Math.sin(phase * 1.4) * 16) * auraIntensity;
        ctx.fillStyle =
          i % 3 === 0
            ? 'rgba(255, 244, 175, 0.58)'
            : i % 2 === 0
              ? 'rgba(255, 165, 0, 0.52)'
              : 'rgba(230, 46, 61, 0.46)';
        ctx.beginPath();
        ctx.moveTo(ox - 12, -8);
        ctx.lineTo(ox, -16 - baseH);
        ctx.lineTo(ox + 12, -8);
        ctx.closePath();
        ctx.fill();
      }
    }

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

    // Skyward Flaming Tiger Knee climactic burst during Nine-Limb Fury (frames 27..40)
    if (isSuper && f >= 27 && f <= 40) {
      const t = (f - 27) / 13;
      const coneH = 148 + Math.sin(t * Math.PI) * 44;

      // Blazing crimson-amber upward flame pillar cone
      ctx.fillStyle = 'rgba(230, 46, 61, 0.38)';
      ctx.beginPath();
      ctx.moveTo(-24, -12);
      ctx.lineTo(44, -coneH - 36);
      ctx.lineTo(94, -18);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 168, 0, 0.56)';
      ctx.beginPath();
      ctx.moveTo(-6, -24);
      ctx.lineTo(46, -coneH - 22);
      ctx.lineTo(78, -28);
      ctx.closePath();
      ctx.fill();

      // White-gold skyward tiger knee arc
      ctx.fillStyle = '#fff8cf';
      ctx.beginPath();
      ctx.arc(42, -104, 68, -Math.PI * 0.78, Math.PI * 0.16);
      ctx.arc(28, -94, 48, Math.PI * 0.1, -Math.PI * 0.72, true);
      ctx.closePath();
      ctx.fill();

      // Rising pixel flame embers
      for (let i = 0; i < 8; i++) {
        const ex = -16 + ((f * 13 + i * 21) % 104);
        const ey = -34 - ((f * 11 + i * 27) % 140);
        ctx.fillStyle = i % 2 === 0 ? '#fff4b8' : '#ff9500';
        ctx.fillRect(Math.round(ex), Math.round(ey), 5, 5);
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

  private drawKuroganeEclipseBackdrop(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
  ): void {
    const f = fighter.moveFrame;
    const fadeIn = Math.min(1, (f - 4) / 4);
    const fadeOut = f > 33 ? Math.max(0, 1 - (f - 33) / 7) : 1;
    const intensity = clamp(fadeIn * fadeOut, 0, 1);
    if (intensity <= 0.02) return;

    ctx.save();
    // Dramatic crimson-obsidian eclipse sky darkening (zero shadowBlur / zero ctx.filter)
    ctx.fillStyle = `rgba(10, 2, 12, ${(intensity * 0.76).toFixed(3)})`;
    ctx.fillRect(
      -STAGE_DRAW_PAD,
      -STAGE_DRAW_PAD,
      STAGE_WIDTH + STAGE_DRAW_PAD * 2,
      STAGE_HEIGHT + STAGE_DRAW_PAD * 2,
    );

    // Towering crimson eclipse sun disc in upper sky with blazing gold-crimson corona
    const sunX = STAGE_WIDTH / 2;
    const sunY = 172;
    const sunR = 76 + (f >= 26 ? 12 : 0);

    ctx.globalCompositeOperation = 'lighter';
    const corona = ctx.createRadialGradient(sunX, sunY, sunR * 0.78, sunX, sunY, sunR * 2.2);
    corona.addColorStop(0, `rgba(255, 224, 102, ${(intensity * 0.72).toFixed(3)})`);
    corona.addColorStop(0.28, `rgba(255, 30, 66, ${(intensity * 0.56).toFixed(3)})`);
    corona.addColorStop(1, 'rgba(180, 0, 32, 0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Dark obsidian eclipse core
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(6, 2, 10, ${(intensity * 0.94).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 0.86, 0, Math.PI * 2);
    ctx.fill();

    // Crisp crimson-gold eclipse corona ring
    ctx.strokeStyle = `rgba(255, 42, 74, ${(intensity * 0.92).toFixed(3)})`;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 0.89, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 226, 130, ${(intensity * 0.85).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 0.94, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawKuroganeEclipseSlashes(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
  ): void {
    const f = fighter.moveFrame;
    if (f < 7 || f > 38) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const leftX = -STAGE_DRAW_PAD;
    const rightX = STAGE_WIDTH + STAGE_DRAW_PAD;

    // 3 full-arena dimension iai-cut lines firing at frames 7, 13, 19 + climactic Eclipse burst at 26..36
    const cuts = [
      { start: 7, y1: GROUND_Y - 94, y2: GROUND_Y - 76, color: '#ff1e42', width: 22 },
      { start: 13, y1: GROUND_Y - 156, y2: GROUND_Y - 26, color: '#ff3b6b', width: 20 },
      { start: 19, y1: GROUND_Y - 32, y2: GROUND_Y - 164, color: '#f5b700', width: 20 },
      { start: 26, y1: GROUND_Y - 88, y2: GROUND_Y - 88, color: '#ff1e42', width: 44 },
    ];

    for (let c = 0; c < cuts.length; c++) {
      const cut = cuts[c];
      if (f < cut.start) continue;
      const age = f - cut.start;
      const life = c === 3 ? 12 : 16;
      if (age > life) continue;
      const alpha = Math.max(0, 1 - age / life);

      // Wide crimson outer slash glow (layered stroke, zero shadowBlur)
      ctx.strokeStyle = cut.color;
      ctx.globalAlpha = alpha * 0.45;
      ctx.lineWidth = cut.width * (0.65 + (1 - alpha) * 0.5);
      ctx.beginPath();
      ctx.moveTo(leftX, cut.y1);
      ctx.lineTo(rightX, cut.y2);
      ctx.stroke();

      // Blazing mid-crimson blade beam
      ctx.strokeStyle = c === 2 ? '#ffd700' : '#ff4d6d';
      ctx.globalAlpha = alpha * 0.82;
      ctx.lineWidth = cut.width * 0.42;
      ctx.beginPath();
      ctx.moveTo(leftX, cut.y1);
      ctx.lineTo(rightX, cut.y2);
      ctx.stroke();

      // Razor white-hot core cut
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(2, cut.width * 0.16);
      ctx.beginPath();
      ctx.moveTo(leftX, cut.y1);
      ctx.lineTo(rightX, cut.y2);
      ctx.stroke();

      // Jagged crimson & gold lightning crackling along the full-arena cut
      const segs = 14;
      ctx.strokeStyle = c % 2 === 0 ? '#ff4d6d' : '#ffd700';
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = c === 3 ? 3.5 : 2.5;
      ctx.beginPath();
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const lx = leftX + (rightX - leftX) * u;
        const baseY = cut.y1 + (cut.y2 - cut.y1) * u;
        const jag =
          s === 0 || s === segs
            ? 0
            : Math.sin(s * 3.7 + f * 1.9 + c * 2.1) * (c === 3 ? 34 : 18);
        if (s === 0) ctx.moveTo(lx, baseY + jag);
        else ctx.lineTo(lx, baseY + jag);
      }
      ctx.stroke();
    }

    // Climactic vertical crimson lightning pillars across the arena on Judgment burst (frames 26..35)
    if (f >= 26 && f <= 35) {
      const boltAlpha = Math.max(0, 1 - (f - 26) / 9);
      const boltXs = [160, 340, 520, 700, 840];
      for (let b = 0; b < boltXs.length; b++) {
        const bx0 = boltXs[b];
        ctx.strokeStyle = b % 2 === 0 ? '#ff1e42' : '#ffd700';
        ctx.globalAlpha = boltAlpha * 0.72;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(bx0, 12);
        for (let k = 1; k <= 7; k++) {
          const jx = bx0 + Math.sin(f * 2.3 + b * 1.7 + k * 2.9) * 18;
          const jy = 12 + (k / 7) * (GROUND_Y - 12);
          ctx.lineTo(jx, jy);
        }
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = boltAlpha * 0.95;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx0, 12);
        for (let k = 1; k <= 7; k++) {
          const jx = bx0 + Math.sin(f * 2.3 + b * 1.7 + k * 2.9) * 18;
          const jy = 12 + (k / 7) * (GROUND_Y - 12);
          ctx.lineTo(jx, jy);
        }
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: ProjectileState): void {
    ctx.save();
    ctx.translate(Math.round(proj.x), Math.round(proj.y));
    ctx.scale(proj.facing, 1);

    const pulse = 1 + Math.sin(proj.age * 0.55) * 0.1;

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
    } else if (proj.visualType === 'plasmaRailbeam' || proj.visualType === 'exPlasmaRailbeam') {
      const isEx = proj.visualType === 'exPlasmaRailbeam';
      const beamLen = (isEx ? 156 : 118) * pulse;
      const halfH = (isEx ? 22 : 13) * pulse;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Outer violet-magenta plasma sheath (layered additive fills, zero shadowBlur)
      const outerGrad = ctx.createLinearGradient(beamLen * 0.45, 0, -beamLen * 0.95, 0);
      outerGrad.addColorStop(0, isEx ? 'rgba(255, 224, 96, 0.85)' : 'rgba(0, 229, 255, 0.82)');
      outerGrad.addColorStop(0.32, isEx ? 'rgba(192, 77, 255, 0.72)' : 'rgba(192, 77, 255, 0.68)');
      outerGrad.addColorStop(1, 'rgba(192, 77, 255, 0)');
      ctx.fillStyle = outerGrad;
      ctx.fillRect(-beamLen * 0.95, -halfH * 1.45, beamLen * 1.4, halfH * 2.9);

      // EX golden overdrive top/bottom laser rails
      if (isEx) {
        ctx.fillStyle = 'rgba(255, 215, 0, 0.82)';
        ctx.fillRect(-beamLen * 0.75, -halfH * 1.12, beamLen * 1.12, 3.5);
        ctx.fillRect(-beamLen * 0.75, halfH * 1.12 - 3.5, beamLen * 1.12, 3.5);
      }

      // Inner cyber-cyan plasma beam body
      const midGrad = ctx.createLinearGradient(beamLen * 0.45, 0, -beamLen * 0.85, 0);
      midGrad.addColorStop(0, '#ffffff');
      midGrad.addColorStop(0.25, '#00e5ff');
      midGrad.addColorStop(0.75, '#c04dff');
      midGrad.addColorStop(1, 'rgba(0, 229, 255, 0)');
      ctx.fillStyle = midGrad;
      ctx.fillRect(-beamLen * 0.85, -halfH * 0.72, beamLen * 1.3, halfH * 1.44);

      // White-hot razor laser core
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-beamLen * 0.55, -halfH * 0.28, beamLen * 0.98, halfH * 0.56);

      // Leading piercing shockcone chevron(s)
      const coneCount = isEx ? 2 : 1;
      for (let c = 0; c < coneCount; c++) {
        const cx = beamLen * 0.42 - c * 22;
        ctx.strokeStyle = c === 0 ? '#ffffff' : '#ffd700';
        ctx.lineWidth = isEx ? 3.5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(cx - 18, -halfH * 1.25);
        ctx.lineTo(cx + 12, 0);
        ctx.lineTo(cx - 18, halfH * 1.25);
        ctx.stroke();
      }

      // Crackling violet/cyan pixel plasma sparks along railbeam
      const sparkCount = isEx ? 10 : 6;
      for (let i = 0; i < sparkCount; i++) {
        const sx = beamLen * 0.35 - ((proj.age * 11 + i * 19) % Math.round(beamLen * 1.2));
        const sy = Math.sin(proj.age * 0.9 + i * 2.3) * (halfH * 1.35);
        ctx.fillStyle = isEx && i % 3 === 0 ? '#ffd700' : i % 2 === 0 ? '#00e5ff' : '#e08aff';
        ctx.fillRect(Math.round(sx), Math.round(sy), isEx ? 5 : 4, 3);
      }

      ctx.restore();
    } else if (proj.visualType === 'arcMine' || proj.visualType === 'exArcMine') {
      const isEx = proj.visualType === 'exArcMine';
      const hoverY = Math.sin(proj.age * 0.22) * 3.5;
      const armed = proj.age >= (proj.armDelay ?? 0);
      const remainingRatio = Math.max(0, 1 - proj.age / Math.max(1, proj.lifetime));
      const blinkFreq = remainingRatio < 0.25 ? 0.65 : 0.24;
      const ringPulse = 0.55 + Math.sin(proj.age * blinkFreq) * 0.35;
      const trigR = proj.triggerRadius ?? (isEx ? 86 : 72);
      const floorLocalY = Math.round(GROUND_Y - proj.y);

      // Ground projection tether shadow/glow
      ctx.save();
      ctx.fillStyle = isEx ? 'rgba(255, 215, 0, 0.28)' : 'rgba(192, 77, 255, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, floorLocalY + 1, 24, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, Math.round(hoverY));

      // Pulsing proximity trigger zone ring (dashed neon sensor perimeter)
      ctx.save();
      ctx.strokeStyle = isEx
        ? `rgba(255, 215, 0, ${(armed ? 0.34 * ringPulse : 0.14).toFixed(3)})`
        : `rgba(0, 229, 255, ${(armed ? 0.32 * ringPulse : 0.14).toFixed(3)})`;
      ctx.lineWidth = isEx ? 2.5 : 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, trigR * (0.94 + ringPulse * 0.06), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Additive neon core halo (zero shadowBlur)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const haloR = (isEx ? 42 : 34) * (0.9 + ringPulse * 0.16);
      const haloGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, haloR);
      haloGrad.addColorStop(0, isEx ? 'rgba(255, 245, 175, 0.85)' : 'rgba(180, 250, 255, 0.82)');
      haloGrad.addColorStop(0.45, isEx ? 'rgba(255, 215, 0, 0.42)' : 'rgba(192, 77, 255, 0.48)');
      haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Rotating outer cyber hexagonal frame
      const hexR = isEx ? 25 : 20;
      const rot = proj.age * (isEx ? 0.09 : 0.06);
      ctx.fillStyle = 'rgba(10, 14, 34, 0.88)';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + rot;
        const px = Math.cos(a) * hexR;
        const py = Math.sin(a) * hexR;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = isEx ? '#ffd700' : '#c04dff';
      ctx.lineWidth = isEx ? 3.5 : 2.8;
      this.strokePolygon(ctx, 0, 0, hexR, 6, rot);

      // Counter-rotating inner shock ring
      ctx.strokeStyle = isEx ? '#c04dff' : '#00e5ff';
      ctx.lineWidth = 2;
      this.strokePolygon(ctx, 0, 0, hexR * 0.64, 4, -rot * 1.4);

      // White-cyan pulsing central crystal core
      ctx.fillStyle = remainingRatio < 0.25 && proj.age % 6 < 3 ? '#ff3b6b' : '#ffffff';
      ctx.fillRect(-4, -4, 8, 8);

      // Orbiting electric pixel sparks around the mine
      const orbCount = isEx ? 4 : 3;
      for (let i = 0; i < orbCount; i++) {
        const a = rot * 2.2 + (i * Math.PI * 2) / orbCount;
        const ox = Math.cos(a) * (hexR + 7);
        const oy = Math.sin(a) * (hexR + 7);
        ctx.fillStyle = i % 2 === 0 ? '#00e5ff' : isEx ? '#ffd700' : '#c04dff';
        ctx.fillRect(Math.round(ox) - 2, Math.round(oy) - 2, 4, 4);
      }
      ctx.restore();
    } else if (proj.visualType === 'orbitalSingularity') {
      // Massive anime plasma cannon blast projectile (zero shadowBlur)
      const rx = 82 * pulse;
      const ry = 54 * pulse;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Wide streaking plasma cannon tail beam
      const tailGrad = ctx.createLinearGradient(rx * 0.5, 0, -rx * 2.1, 0);
      tailGrad.addColorStop(0, 'rgba(0, 229, 255, 0.85)');
      tailGrad.addColorStop(0.35, 'rgba(192, 77, 255, 0.72)');
      tailGrad.addColorStop(1, 'rgba(120, 20, 220, 0)');
      ctx.fillStyle = tailGrad;
      ctx.fillRect(-rx * 2.1, -ry * 0.92, rx * 2.5, ry * 1.84);

      // Swirling plasma outer aura
      const auraGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, rx * 1.25);
      auraGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      auraGrad.addColorStop(0.28, 'rgba(0, 229, 255, 0.82)');
      auraGrad.addColorStop(0.62, 'rgba(192, 77, 255, 0.65)');
      auraGrad.addColorStop(1, 'rgba(90, 10, 180, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 1.25, ry * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();

      // Concentric orbital rings
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.88, ry * 0.72, Math.sin(proj.age * 0.25) * 0.22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffd700';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.72, ry * 0.96, -Math.sin(proj.age * 0.25) * 0.22, 0, Math.PI * 2);
      ctx.stroke();

      // Dark-violet singularity void rim + white-hot core
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#1b0736';
      ctx.beginPath();
      ctx.ellipse(6, 0, rx * 0.36, ry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(10, 0, rx * 0.24, ry * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();

      // Leading plasma shockwave arcs + high-speed sparks
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(16, 0, ry * 1.08, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.stroke();

      for (let i = 0; i < 14; i++) {
        const sx = rx * 0.4 - ((proj.age * 13 + i * 21) % 210);
        const sy = Math.sin(proj.age * 0.65 + i * 1.7) * (ry * 1.15);
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#00e5ff' : '#c04dff';
        ctx.fillRect(Math.round(sx), Math.round(sy), 6, 4);
      }

      ctx.restore();
    } else if (proj.visualType === 'seismicWave' || proj.visualType === 'exSeismicWave') {
      const isEx = proj.visualType === 'exSeismicWave';
      const baseW = isEx ? 78 : 56;
      const maxH = (isEx ? 96 : 68) * pulse;
      // Anchor pillars cleanly to GROUND_Y relative to proj.y
      const floorLocalY = Math.round(GROUND_Y - proj.y);

      // Ground fissure molten glow
      const glowGrad = ctx.createRadialGradient(0, floorLocalY, 6, 0, floorLocalY, baseW);
      glowGrad.addColorStop(0, isEx ? 'rgba(255, 224, 96, 0.72)' : 'rgba(255, 110, 32, 0.62)');
      glowGrad.addColorStop(0.6, 'rgba(220, 30, 20, 0.25)');
      glowGrad.addColorStop(1, 'rgba(220, 30, 20, 0)');
      ctx.fillStyle = glowGrad;
      ctx.fillRect(-baseW, floorLocalY - 24, baseW * 2, 34);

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
      const pillars = [
        { ox: -18, w: 22, h: maxH * 0.74 },
        { ox: 2, w: 30, h: maxH * 1.02 },
        { ox: 22, w: 20, h: maxH * 0.64 },
      ];
      for (const p of pillars) {
        const wob = Math.sin(proj.age * 0.8 + p.ox) * 3;
        // Outer golden edge aura for EX Seismic Wave
        if (isEx) {
          ctx.fillStyle = '#ffd700';
          ctx.beginPath();
          ctx.moveTo(p.ox - p.w * 0.68, floorLocalY + 3);
          ctx.lineTo(p.ox - p.w * 0.22, floorLocalY - p.h * 0.62);
          ctx.lineTo(p.ox + 5, floorLocalY - p.h - 7 + wob);
          ctx.lineTo(p.ox + p.w * 0.68, floorLocalY + 3);
          ctx.closePath();
          ctx.fill();
        }

        // Main jagged crimson-amber pillar body
        const pGrad = ctx.createLinearGradient(0, floorLocalY - p.h, 0, floorLocalY);
        pGrad.addColorStop(0, isEx ? '#fff9cc' : '#ffcf5c');
        pGrad.addColorStop(0.35, isEx ? '#ff9914' : '#ff4d1a');
        pGrad.addColorStop(1, '#7a0e16');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.moveTo(p.ox - p.w * 0.52, floorLocalY + 2);
        ctx.lineTo(p.ox - p.w * 0.16, floorLocalY - p.h * 0.58);
        ctx.lineTo(p.ox + 4, floorLocalY - p.h + wob);
        ctx.lineTo(p.ox + p.w * 0.5, floorLocalY + 2);
        ctx.closePath();
        ctx.fill();

        // Bright molten core vein
        ctx.fillStyle = '#fff5d1';
        ctx.beginPath();
        ctx.moveTo(p.ox - 3, floorLocalY - 4);
        ctx.lineTo(p.ox + 3, floorLocalY - p.h * 0.82 + wob);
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
      const grad = ctx.createRadialGradient(rx * 0.15, 0, 4, 0, 0, rx * 1.15);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, isEx ? '#ffe97a' : proj.colorSecondary);
      grad.addColorStop(0.62, isEx ? '#ff9900' : proj.colorPrimary);
      grad.addColorStop(1, 'rgba(255, 40, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(-rx * 0.15, 0, rx * 1.35, ry * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();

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

    ctx.restore();
  }

  private drawDustPuffs(ctx: CanvasRenderingContext2D, puffs: DustPuff[]): void {
    if (puffs.length === 0) return;
    ctx.save();
    for (const d of puffs) {
      const progress = 1 - d.life / Math.max(1, d.maxLife);
      const r = Math.max(3, Math.round(d.radius * (1 + progress * 0.55)));
      const px = Math.round(d.x / 2) * 2;
      const py = Math.round(d.y / 2) * 2;
      const alpha = clamp(d.alpha, 0, 0.85);

      // Pixel-blocky arcade dust cloud silhouette
      ctx.globalAlpha = alpha * 0.65;
      ctx.fillStyle = d.color ?? '#c8e4ff';
      ctx.fillRect(px - r, py - Math.round(r * 0.6), r * 2, Math.round(r * 1.2));
      ctx.fillRect(
        px - Math.round(r * 0.65),
        py - r,
        Math.round(r * 1.3),
        r * 2,
      );

      // Bright pixel highlight core
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = '#ffffff';
      const core = Math.max(2, Math.round(r * 0.55));
      ctx.fillRect(px - Math.round(core * 0.5), py - Math.round(core * 0.7), core, core);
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
        const size =
          sp.strength === 'super'
            ? 78
            : sp.strength === 'special'
              ? 62
              : sp.strength === 'heavy'
                ? 50
                : 34;

        // Expanding crisp ring
        ctx.strokeStyle = sp.color;
        ctx.globalAlpha = alpha * 0.9;
        ctx.lineWidth = 3.5 * (1 - t * 0.6);
        ctx.beginPath();
        ctx.arc(0, 0, size * (0.35 + t * 0.85), 0, Math.PI * 2);
        ctx.stroke();

        // Anime starburst spikes
        ctx.fillStyle = t < 0.35 ? '#ffffff' : '#ffe885';
        ctx.globalAlpha = alpha;
        const spikes = sp.strength === 'light' ? 6 : 8;
        const rot = (sp.seed % 360) * (Math.PI / 180);
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? size * (0.55 + t * 0.65) : size * 0.16;
          const a = rot + (i * Math.PI) / spikes;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // Directional anime slash streaks
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = sp.strength === 'light' ? 2.5 : 4;
        const slashLen = size * (0.9 + t * 0.8);
        const tilt = sp.facing * 0.45;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(tilt) * slashLen, -Math.sin(tilt) * slashLen);
        ctx.lineTo(Math.cos(tilt) * slashLen, Math.sin(tilt) * slashLen);
        ctx.stroke();

        // Flying pixel embers
        for (let i = 0; i < 6; i++) {
          const ang = rot + i * 1.05;
          const dist = size * (0.4 + t * 1.4);
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : sp.color;
          ctx.fillRect(
            Math.round(Math.cos(ang) * dist),
            Math.round(Math.sin(ang) * dist),
            4,
            4,
          );
        }
      } else if (sp.type === 'parrySpark' || sp.type === 'parry') {
        // Crisp expanding cyan/gold geometric ring + 4-point star flash (3rd Strike style!)
        const rOuter = 20 + t * 76;
        const rInner = 12 + t * 48;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 4 * (1 - t * 0.5);
        this.strokePolygon(ctx, 0, 0, rOuter, 8, Math.PI / 8);

        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 2.5 * (1 - t * 0.4);
        this.strokePolygon(ctx, 0, 0, rInner, 4, t * 0.7);

        // Bright 4-point geometric star flash
        const starR = 54 * (1 - t * 0.55);
        ctx.fillStyle = t < 0.35 ? '#ffffff' : '#aefbff';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? starR : starR * 0.2;
          const a = (i * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // Golden glint diamonds flying outward
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          const d = 16 + t * 66;
          ctx.fillStyle = i % 2 === 0 ? '#ffd700' : '#00f5ff';
          ctx.fillRect(Math.round(Math.cos(a) * d) - 2, Math.round(Math.sin(a) * d) - 2, 5, 5);
        }
      } else if (sp.type === 'throwTech') {
        // Sharp metallic amber/white X-clash burst!
        const arm = 24 + t * 56;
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

        // Flying metallic sparks
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + 0.25;
          const d = 14 + t * 68;
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#ffd166';
          ctx.fillRect(Math.round(Math.cos(a) * d) - 2, Math.round(Math.sin(a) * d) - 2, 4, 4);
        }
      } else if (sp.type === 'wallBounce') {
        // Vertical impact shockwave + jagged crack lines along the stage wall!
        const dir = sp.facing; // Points inward away from wall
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

        // Jagged wall crack lightning lines radiating from wall impact point
        const crackAngles = [-1.15, -0.55, 0.05, 0.65, 1.2];
        ctx.strokeStyle = t < 0.35 ? '#ffffff' : '#ff6b1a';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < crackAngles.length; i++) {
          const ang = crackAngles[i];
          const len = (28 + (i % 3) * 18) * (0.45 + t * 0.65);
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

        // Flying wall rubble pixels
        for (let i = 0; i < 6; i++) {
          const vx = dir * (16 + t * (45 + i * 11));
          const vy = (i - 2.5) * (10 + t * 24);
          ctx.fillStyle = i % 2 === 0 ? '#ffd166' : '#ff5a1f';
          ctx.fillRect(Math.round(vx), Math.round(vy), 5, 5);
        }
      } else if (sp.type === 'counter') {
        // Crimson/gold high-impact ring burst for COUNTER HIT!
        const r1 = 22 + t * 88;
        const r2 = 14 + t * 56;
        ctx.globalAlpha = alpha;

        ctx.strokeStyle = '#ff2244';
        ctx.lineWidth = 5 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, r1, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 3 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, r2, 0, Math.PI * 2);
        ctx.stroke();

        // Sharp crimson-gold radial needles
        ctx.strokeStyle = t < 0.3 ? '#ffffff' : '#ff4d5a';
        ctx.lineWidth = 3;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + 0.2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (r2 * 0.45), Math.sin(a) * (r2 * 0.45));
          ctx.lineTo(Math.cos(a) * (r1 * 1.12), Math.sin(a) * (r1 * 1.12));
          ctx.stroke();
        }
      } else if (sp.type === 'exFlash') {
        // Blazing golden EX activation burst
        const r = 18 + t * 72;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 4 * (1 - t * 0.5);
        this.strokePolygon(ctx, 0, 0, r, 4, 0);
        ctx.strokeStyle = '#fff7b2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sp.type === 'armorHit') {
        // Heavy amber metallic armor absorption spark
        const r = 16 + t * 44;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffb703';
        ctx.lineWidth = 3.5;
        this.strokeHexagon(ctx, 0, 0, r);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        this.strokeHexagon(ctx, 0, 0, r * 0.6);
      } else if (sp.type === 'blockSpark') {
        // Hexagonal blue shield rings
        const r1 = 22 + t * 44;
        const r2 = 12 + t * 28;
        ctx.strokeStyle = t < 0.3 ? '#ffffff' : '#4de8ff';
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 3 * (1 - t * 0.4);
        this.strokeHexagon(ctx, 0, 0, r1);
        ctx.strokeStyle = '#00a8ff';
        ctx.lineWidth = 2;
        this.strokeHexagon(ctx, 0, 0, r2);

        // Crisp guard glint cross
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        const cl = 20 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(-cl, 0);
        ctx.lineTo(cl, 0);
        ctx.moveTo(0, -cl);
        ctx.lineTo(0, cl);
        ctx.stroke();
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
        const rad = 20 + t * 56;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4 * alpha;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.68, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sp.type === 'mineDetonate') {
        // NYX Arc Mine cyber shock detonation burst (zero shadowBlur)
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
      } else if (sp.type === 'koBurst') {
        const rad = 28 + t * 155;
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 6 * alpha;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#ff2a4b';
        ctx.lineWidth = 3 * alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sp.type === 'moveCallout' && sp.label) {
        // Subtle floating special move callout text positioned cleanly above fighter
        const rise = -t * 28;
        ctx.globalAlpha = Math.min(1, (1 - t) * 1.4);
        ctx.font = 'bold italic 15px Impact, "Arial Narrow", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#050711';
        ctx.lineWidth = 4;
        ctx.strokeText(`${sp.label}!`, 0, rise - 22);
        ctx.fillStyle = sp.color;
        ctx.fillText(`${sp.label}!`, 0, rise - 22);
      }

      ctx.restore();
    }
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
    const def = getFighterDef(owner.fighterId);

    ctx.save();
    // Deep dramatic darkening behind fighters
    ctx.fillStyle = 'rgba(4, 6, 18, 0.82)';
    ctx.fillRect(
      -STAGE_DRAW_PAD,
      -STAGE_DRAW_PAD,
      STAGE_WIDTH + STAGE_DRAW_PAD * 2,
      STAGE_HEIGHT + STAGE_DRAW_PAD * 2,
    );

    // Dramatic anime diagonal speedlines slashing across the screen
    ctx.save();
    ctx.translate(STAGE_WIDTH / 2, STAGE_HEIGHT / 2);
    ctx.rotate(-0.26);
    for (let i = 0; i < 34; i++) {
      const ly = -380 + ((i * 24 + ((this.animTick * 19) % 24)) % 760);
      const len = 220 + ((i * 97) % 420);
      const lx = (((this.animTick * 78 + i * 211) % 1600) - 800);
      ctx.fillStyle =
        i % 4 === 0 ? '#ffffff' : i % 2 === 0 ? def.secondaryColor : def.accentColor;
      ctx.globalAlpha = 0.2 + (i % 3) * 0.11;
      ctx.fillRect(lx, ly, len, i % 5 === 0 ? 4 : 2);
    }
    ctx.restore();

    // Radiating anime burst rays centered on the activating fighter
    const cx = Math.round(owner.x);
    const cy = Math.round(owner.y - 108);
    ctx.globalAlpha = 0.42;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + this.animTick * 0.04;
      ctx.strokeStyle = i % 2 === 0 ? def.accentColor : def.secondaryColor;
      ctx.lineWidth = i % 3 === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.lineTo(cx + Math.cos(a) * 520, cy + Math.sin(a) * 520);
      ctx.stroke();
    }

    // Expanding shock ring behind activating fighter
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 4;
    const ringR = 48 + Math.max(0, 28 - state.superFlashFrames) * 8;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawSuperCutInBanner(
    ctx: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    if (state.superFlashOwner === null) return;
    const owner = state.fighters[state.superFlashOwner];
    const def = getFighterDef(owner.fighterId);
    const portrait = this.sheets[owner.fighterId].portrait;

    const elapsed = Math.max(0, 28 - state.superFlashFrames);
    const slide = Math.min(1, elapsed / 6);
    const slideOffset = (1 - slide) * (owner.playerIndex === 0 ? -280 : 280);

    const bandY = 172;
    const bandH = 118;

    ctx.save();
    ctx.translate(slideOffset, 0);

    // Slanted dark obsidian banner strip slashing across screen
    ctx.fillStyle = 'rgba(6, 9, 24, 0.95)';
    ctx.beginPath();
    ctx.moveTo(-20, bandY + 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY - 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY + bandH - 14);
    ctx.lineTo(-20, bandY + bandH + 14);
    ctx.closePath();
    ctx.fill();

    // Glowing accent top & bottom border stripes
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-20, bandY + 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY - 14);
    ctx.moveTo(-20, bandY + bandH + 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY + bandH - 14);
    ctx.stroke();

    // Diagonal bright anime speedlines clipped inside banner
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-20, bandY + 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY - 14);
    ctx.lineTo(STAGE_WIDTH + 20, bandY + bandH - 14);
    ctx.lineTo(-20, bandY + bandH + 14);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = def.secondaryColor;
    ctx.globalAlpha = 0.28;
    for (let i = 0; i < 12; i++) {
      const ly = bandY + 8 + i * 10;
      const lx = ((this.animTick * 56 + i * 131) % (STAGE_WIDTH + 240)) - 240;
      ctx.fillRect(lx, ly, 240, i % 3 === 0 ? 3 : 2);
    }
    ctx.restore();

    // Crisp pixel-art fighter portrait cut-in (imageSmoothingEnabled = false!)
    if (portrait) {
      const px = owner.playerIndex === 0 ? 70 : STAGE_WIDTH - 246;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px - 14, bandY + 14);
      ctx.lineTo(px + 202, bandY - 14);
      ctx.lineTo(px + 186, bandY + bandH + 14);
      ctx.lineTo(px - 30, bandY + bandH + 14);
      ctx.closePath();
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      if (owner.playerIndex === 1) {
        ctx.translate(px + 176, bandY - 16);
        ctx.scale(-1, 1);
        ctx.drawImage(portrait, 0, 0, 176, 176);
      } else {
        ctx.drawImage(portrait, px, bandY - 16, 176, 176);
      }
      ctx.restore();
    }

    // Fighter name + super art tag + bold super move title slashing across screen
    const textX = owner.playerIndex === 0 ? 290 : STAGE_WIDTH - 290;
    ctx.textAlign = owner.playerIndex === 0 ? 'left' : 'right';

    const fighterHeader = `${def.name} // ${def.title} // SUPER ART`;
    ctx.font = 'bold italic 19px Impact, "Arial Narrow", sans-serif';
    ctx.fillStyle = '#ffd447';
    ctx.strokeStyle = '#04060e';
    ctx.lineWidth = 5;
    ctx.strokeText(fighterHeader, textX, bandY + 34);
    ctx.fillText(fighterHeader, textX, bandY + 34);

    const moveTitle = state.superFlashMoveName.endsWith('!')
      ? state.superFlashMoveName
      : `${state.superFlashMoveName}!`;

    ctx.font = 'bold italic 54px Impact, "Arial Narrow", sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(moveTitle, textX, bandY + 90);

    const textGrad = ctx.createLinearGradient(0, bandY + 40, 0, bandY + 94);
    textGrad.addColorStop(0, '#ffffff');
    textGrad.addColorStop(0.5, def.secondaryColor);
    textGrad.addColorStop(1, def.accentColor);
    ctx.fillStyle = textGrad;
    ctx.fillText(moveTitle, textX, bandY + 90);

    ctx.restore();
  }

  private drawKoOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.save();
    const defeated = this.getDefeatedFighter(state);
    const focus = this.worldToScreen(defeated.x, defeated.y - 88);
    const fx = clamp(focus.x, 120, STAGE_WIDTH - 120);
    const fy = clamp(focus.y, 120, STAGE_HEIGHT - 100);

    if (state.phase === 'koSlowMo') {
      // Dramatic high-contrast crimson-obsidian radial vignette centered on defeated fighter
      const vig = ctx.createRadialGradient(fx, fy, 110, fx, fy, STAGE_WIDTH * 0.72);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(0.65, 'rgba(130, 8, 28, 0.28)');
      vig.addColorStop(1, 'rgba(195, 10, 38, 0.56)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

      // High-contrast radial anime impact speedlines focused on the defeated fighter!
      const rayCount = 32;
      for (let i = 0; i < rayCount; i++) {
        const baseAngle = (i / rayCount) * Math.PI * 2 + this.animTick * 0.012;
        const spread = i % 3 === 0 ? 0.022 : 0.012;
        const innerR = 148 + ((i * 29) % 68);
        const outerR = 760;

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

    // Dramatic white -> crimson final-blow impact flash
    if (this.koFlashAlpha > 0.01) {
      if (this.koFlashAlpha > 0.58) {
        const wAlpha = (this.koFlashAlpha - 0.58) / 0.42;
        ctx.fillStyle = `rgba(255, 252, 245, ${(wAlpha * 0.88).toFixed(3)})`;
        ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      }
      ctx.fillStyle = `rgba(255, 36, 62, ${(this.koFlashAlpha * 0.42).toFixed(3)})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

      // Sharp white impact ring exploding from the defeated fighter
      const flashProgress = 1 - this.koFlashAlpha;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(this.koFlashAlpha * 0.9).toFixed(3)})`;
      ctx.lineWidth = 8 * this.koFlashAlpha;
      ctx.beginPath();
      ctx.arc(fx, fy, 36 + flashProgress * 260, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCombatCallouts(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Track per-player vertical stacking so multiple simultaneous callouts never overlap
    const stackCount: [number, number] = [0, 0];

    for (const c of state.callouts) {
      const idx = c.playerIndex;
      const fighter = state.fighters[idx];
      const slot = stackCount[idx]++;

      const elapsed = c.maxLife - c.life;
      const popScale = elapsed < 6 ? 1.38 - (elapsed / 6) * 0.38 : 1.0;
      const fade = clamp(c.life / 14, 0, 1);
      const riseOffset = elapsed * 0.42;

      // Position cleanly near the relevant fighter's outer/upper side without blocking faces
      const fighterScreen = this.worldToScreen(fighter.x, fighter.y);
      const sideOffset = idx === 0 ? -74 : 74;
      const x = clamp(fighterScreen.x + sideOffset, 102, STAGE_WIDTH - 102);
      const baseY = clamp(fighterScreen.y - 208, 120, 276);
      const y = clamp(baseY - riseOffset + slot * 30, 112, 340);

      this.drawSingleCallout(ctx, c, x, y, popScale, fade);
    }
  }

  private drawSingleCallout(
    ctx: CanvasRenderingContext2D,
    callout: CombatCallout,
    x: number,
    y: number,
    scale: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    ctx.font = 'bold italic 20px Impact, "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textWidth = ctx.measureText(callout.text).width;
    const padX = 14;
    const halfW = textWidth / 2 + padX;
    const halfH = 13;

    // Slanted arcade obsidian backing pill
    ctx.fillStyle = 'rgba(5, 8, 22, 0.84)';
    ctx.beginPath();
    ctx.moveTo(-halfW + 6, -halfH);
    ctx.lineTo(halfW + 6, -halfH);
    ctx.lineTo(halfW - 6, halfH);
    ctx.lineTo(-halfW - 6, halfH);
    ctx.closePath();
    ctx.fill();

    // Accent underline bar
    ctx.fillStyle = callout.color;
    ctx.fillRect(-halfW - 4, halfH - 3, halfW * 2 + 4, 3);

    // Bold stroked arcade callout text
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(callout.text, 0, -1);

    const grad = ctx.createLinearGradient(0, -12, 0, 10);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, callout.color);
    grad.addColorStop(1, callout.color);
    ctx.fillStyle = grad;
    ctx.fillText(callout.text, 0, -1);

    ctx.restore();
  }

  private drawHitboxDebugOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.save();

    for (const f of state.fighters) {
      const def = getFighterDef(f.fighterId);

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
          y: f.y - 108,
          width: throwRange,
          height: 84,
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
    const x0 = Math.round((STAGE_WIDTH - w) / 2);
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

  private drawComboCounter(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    index: PlayerIndex,
  ): void {
    if (fighter.comboCount < 2 || fighter.comboDisplayTimer <= 0) return;

    const def = getFighterDef(fighter.fighterId);
    const pop = this.comboPopFrame[index] > 0 ? 1 + this.comboPopFrame[index] * 0.032 : 1;
    const fade = Math.min(1, fighter.comboDisplayTimer / 18);

    const x = index === 0 ? 44 : STAGE_WIDTH - 44;
    const y = 166;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    ctx.globalAlpha = fade;
    ctx.textAlign = index === 0 ? 'left' : 'right';

    // Slanted accent backing bar
    ctx.fillStyle = 'rgba(6, 10, 26, 0.72)';
    const bw = 158;
    const bx = index === 0 ? -10 : -bw + 10;
    ctx.beginPath();
    ctx.moveTo(bx + 10, -36);
    ctx.lineTo(bx + bw, -36);
    ctx.lineTo(bx + bw - 10, 22);
    ctx.lineTo(bx, 22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = def.accentColor;
    ctx.fillRect(bx, 18, bw - 10, 4);

    // Big "3 HITS!"
    const hitLabel = `${fighter.comboCount} HITS!`;
    ctx.font = 'bold italic 36px Impact, "Arial Narrow", sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(hitLabel, 0, 0);

    const grad = ctx.createLinearGradient(0, -34, 0, 4);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, '#ffe066');
    grad.addColorStop(1, def.accentColor);
    ctx.fillStyle = grad;
    ctx.fillText(hitLabel, 0, 0);

    // Damage sub-line
    ctx.font = 'bold italic 13px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeText(`${fighter.comboDamage} DMG`, 0, 15);
    ctx.fillStyle = '#bfefff';
    ctx.fillText(`${fighter.comboDamage} DMG`, 0, 15);

    ctx.restore();
  }

  private drawAnnouncerBanner(
    ctx: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    const t = Math.min(1, this.bannerAnimFrame / 8);
    // Punchy arcade slam-in curve
    const scale = t < 1 ? 1.55 - 0.55 * t : 1;

    const cx = STAGE_WIDTH / 2;
    const cy = state.phase === 'matchEnd' ? 196 : 246;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Dark diagonal energy ribbon behind callout
    ctx.fillStyle = 'rgba(5, 8, 22, 0.72)';
    ctx.beginPath();
    ctx.moveTo(-290, -44);
    ctx.lineTo(310, -44);
    ctx.lineTo(290, state.bannerSubtext ? 46 : 30);
    ctx.lineTo(-310, state.bannerSubtext ? 46 : 30);
    ctx.closePath();
    ctx.fill();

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

    ctx.fillStyle = accent;
    ctx.fillRect(-280, -44, 580, 3);
    ctx.fillRect(-300, state.bannerSubtext ? 43 : 27, 580, 3);

    // Main bold slanted arcade callout text
    const fontSize = state.banner === 'ko' || state.banner === 'fight' ? 74 : 58;
    ctx.font = `bold italic ${fontSize}px Impact, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.lineWidth = 10;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(state.bannerText, 0, -4);

    const grad = ctx.createLinearGradient(0, -40, 0, 30);
    if (state.banner === 'fight' || state.banner === 'ko' || state.banner === 'doubleKo') {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, '#ffe066');
      grad.addColorStop(1, '#ff334b');
    } else if (state.banner === 'perfect') {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.5, '#7cf7ff');
      grad.addColorStop(1, '#ffd447');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, '#9bf5ff');
      grad.addColorStop(1, '#00b4ff');
    }
    ctx.fillStyle = grad;
    ctx.fillText(state.bannerText, 0, -4);

    if (state.bannerSubtext) {
      ctx.font = 'bold italic 22px Impact, "Arial Narrow", sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#04060e';
      ctx.strokeText(state.bannerSubtext, 0, 29);
      ctx.fillStyle = state.bannerSubtext.includes('PERFECT') ? '#ffd447' : '#d6f5ff';
      ctx.fillText(state.bannerSubtext, 0, 29);
    }

    ctx.restore();
  }
}
