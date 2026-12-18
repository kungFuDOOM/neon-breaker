import { getFighterDef } from './fighters';
import {
  Facing,
  FighterId,
  FighterState,
  GameState,
  GROUND_Y,
  MAX_SUPER_METER,
  MoveStrength,
  PlayerIndex,
  ProjectileState,
  SpriteSheetKey,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  VfxEvent,
} from './types';

const SPRITE_FRAME_SIZE = 128;
const SPRITE_SCALE = 3; // Crisp 3x integer scale -> 384x384 draw box
const SPRITE_DRAW_SIZE = SPRITE_FRAME_SIZE * SPRITE_SCALE; // 384
const ANCHOR_X = 64 * SPRITE_SCALE; // 192
const ANCHOR_Y = 110 * SPRITE_SCALE; // 330 -> foot baseline y=110 maps directly to GROUND_Y=476

type SheetMap = Record<SpriteSheetKey, HTMLImageElement | null>;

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
  type: VfxEvent['type'];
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

export class ArcadeRenderer {
  private ctx: CanvasRenderingContext2D;
  private tintCanvas: HTMLCanvasElement;
  private tintCtx: CanvasRenderingContext2D;

  private stageImg: HTMLImageElement | null = null;
  private sheets: Record<FighterId, SheetMap>;

  private rain: RainDrop[] = [];
  private ripples: FloorRipple[] = [];
  private afterimages: AfterimageEntry[] = [];
  private sparks: SparkInstance[] = [];
  private auraSparks: AuraSpark[] = [];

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
    };

    this.initRain();
    void this.loadAssets();
  }

  private initRain(): void {
    this.rain = [];
    for (let i = 0; i < 62; i++) {
      this.rain.push({
        x: (i * 157) % STAGE_WIDTH,
        y: (i * 89) % STAGE_HEIGHT,
        speedY: 11 + (i % 5) * 2.2,
        length: 12 + (i % 4) * 5,
        alpha: 0.08 + (i % 4) * 0.045,
      });
    }
    this.ripples = [];
    for (let i = 0; i < 14; i++) {
      this.ripples.push({
        x: 60 + ((i * 193) % (STAGE_WIDTH - 120)),
        y: 454 + ((i * 37) % 64),
        radius: (i * 3) % 14,
        maxRadius: 12 + (i % 4) * 4,
        alpha: 0.25,
      });
    }
  }

  public async loadAssets(): Promise<void> {
    // Load stage with .png primary and .jpg fallback
    loadImage(`${import.meta.env.BASE_URL}sprites/stage_neon_rooftop.png`)
      .catch(() => loadImage(`${import.meta.env.BASE_URL}sprites/stage_neon_rooftop.jpg`))
      .then((img) => {
        this.stageImg = img;
      })
      .catch(() => {
        // Fallback procedural skyline drawn automatically if missing
      });

    const fighterIds: FighterId[] = ['kael', 'yumi'];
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
    this.koFlashAlpha = 0;
    this.lastBannerKey = '';
    this.bannerAnimFrame = 0;
    this.lastComboCount = [0, 0];
    this.comboPopFrame = [0, 0];
  }

  /**
   * Called once per simulation tick (60Hz) right after stepGame so no VFX
   * events are ever dropped even if multiple sim steps run in one RAF frame.
   */
  public ingestSimulationTick(state: GameState): void {
    this.animTick += 1;

    // Detect KO transition for impact flash
    if (this.prevPhase !== 'koSlowMo' && state.phase === 'koSlowMo') {
      this.koFlashAlpha = 0.92;
    }
    this.prevPhase = state.phase;
    if (this.koFlashAlpha > 0) {
      this.koFlashAlpha = Math.max(0, this.koFlashAlpha - 0.045);
    }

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

    // Ingest new VFX events from combat engine
    for (const ev of state.vfxEvents) {
      let maxAge = 16;
      if (ev.type === 'hitSpark') {
        maxAge = ev.strength === 'super' ? 22 : ev.strength === 'light' ? 12 : 16;
      } else if (ev.type === 'blockSpark') {
        maxAge = 14;
      } else if (ev.type === 'dust') {
        maxAge = 16;
      } else if (ev.type === 'koBurst') {
        maxAge = 34;
      } else if (ev.type === 'projectileClash') {
        maxAge = 18;
      } else if (ev.type === 'moveCallout') {
        maxAge = 38;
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

    // Record motion afterimages during specials/supers
    for (const f of state.fighters) {
      const isSpecialOrSuper =
        f.state === 'attack' &&
        (f.currentMove === 'special1' ||
          f.currentMove === 'special2' ||
          f.currentMove === 'super');

      if (isSpecialOrSuper && state.superFlashFrames === 0 && this.animTick % 2 === 0) {
        const pose = this.resolveFighterPose(f);
        const def = getFighterDef(f.fighterId);
        this.afterimages.push({
          fighterId: f.fighterId,
          sheet: pose.sheet,
          frameIndex: pose.frameIndex,
          x: f.x,
          y: f.y,
          facing: f.facing,
          color: f.currentMove === 'super' ? def.secondaryColor : def.accentColor,
          alpha: f.currentMove === 'super' ? 0.62 : 0.45,
          age: 0,
          maxAge: f.currentMove === 'super' ? 12 : 8,
        });
      }

      // Emit rising super aura particles when meter is full or executing super
      const hasAura =
        f.superMeter >= MAX_SUPER_METER ||
        (f.state === 'attack' && f.currentMove === 'super');
      if (hasAura && this.animTick % 3 === 0) {
        const def = getFighterDef(f.fighterId);
        const spread = ((this.animTick * 37 + f.playerIndex * 53) % 76) - 38;
        this.auraSparks.push({
          x: f.x + spread,
          y: f.y - 6 - ((this.animTick * 19) % 30),
          vy: -2.2 - ((this.animTick * 7) % 10) * 0.25,
          size: 3 + (this.animTick % 3),
          color: this.animTick % 2 === 0 ? def.accentColor : def.secondaryColor,
          life: 0,
          maxLife: 22,
        });
      }
    }

    // Advance afterimages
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

    // Advance rain & floor ripples (slower during super flash or KO slow-mo)
    const weatherSpeed =
      state.superFlashFrames > 0 ? 0.25 : state.phase === 'koSlowMo' ? 0.35 : 1;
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
      rip.radius += 0.32 * weatherSpeed;
      if (rip.radius >= rip.maxRadius) {
        rip.radius = 1;
        rip.x = 60 + ((rip.x + 217) % (STAGE_WIDTH - 120));
      }
      rip.alpha = (1 - rip.radius / rip.maxRadius) * 0.22;
    }
  }

  public render(state: GameState): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const shakeX = state.screenShake.offsetX;
    const shakeY = state.screenShake.offsetY;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. Stage backdrop
    this.drawStage(ctx);

    // 2. Subtle wet floor rain ripples
    this.drawFloorRipples(ctx);

    // 3. Super Flash dark backdrop + speedlines behind active fighter
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperFlashBackdrop(ctx, state);
    }

    // 4. Wet-floor reflections & contact shadows
    for (const f of state.fighters) {
      this.drawFighterShadowAndReflection(ctx, f, state);
    }

    // 5. Afterimages (behind fighters)
    for (const ai of this.afterimages) {
      this.drawAfterimage(ctx, ai);
    }

    // 6. Super aura particles behind fighters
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

    // 9. Hit sparks, block sparks, dust, clash VFX
    this.drawSparks(ctx);

    // 10. Foreground rain streaks
    this.drawRain(ctx);

    ctx.restore();

    // 11. Screen-space dramatic overlays (no shake)
    if (state.superFlashFrames > 0 && state.superFlashOwner !== null) {
      this.drawSuperCutInBanner(ctx, state);
    }

    if (state.phase === 'koSlowMo' || this.koFlashAlpha > 0) {
      this.drawKoOverlay(ctx, state);
    }

    // 12. Floating combo counters
    this.drawComboCounter(ctx, state.fighters[0], 0);
    this.drawComboCounter(ctx, state.fighters[1], 1);

    // 13. Bold arcade announcer banners
    if (state.banner && state.bannerText && state.superFlashFrames === 0) {
      this.drawAnnouncerBanner(ctx, state);
    }
  }

  private drawStage(ctx: CanvasRenderingContext2D): void {
    const pad = 20;
    if (this.stageImg) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        this.stageImg,
        -pad,
        -pad,
        STAGE_WIDTH + pad * 2,
        STAGE_HEIGHT + pad * 2,
      );
      // Slight contrast vignette for fighter readability
      const grad = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
      grad.addColorStop(0, 'rgba(4, 7, 18, 0.35)');
      grad.addColorStop(0.55, 'rgba(4, 7, 18, 0.04)');
      grad.addColorStop(1, 'rgba(4, 7, 18, 0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(-pad, -pad, STAGE_WIDTH + pad * 2, STAGE_HEIGHT + pad * 2);
    } else {
      // Fallback procedural neon skyline while loading
      const sky = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
      sky.addColorStop(0, '#070b1e');
      sky.addColorStop(0.7, '#111a3d');
      sky.addColorStop(1, '#090c1a');
      ctx.fillStyle = sky;
      ctx.fillRect(-pad, -pad, STAGE_WIDTH + pad * 2, STAGE_HEIGHT + pad * 2);
      ctx.fillStyle = '#151c38';
      ctx.fillRect(-pad, GROUND_Y - 12, STAGE_WIDTH + pad * 2, STAGE_HEIGHT - GROUND_Y + 32);
      ctx.fillStyle = 'rgba(0, 229, 255, 0.25)';
      ctx.fillRect(-pad, GROUND_Y - 12, STAGE_WIDTH + pad * 2, 2);
    }
  }

  private drawFloorRipples(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const r of this.ripples) {
      ctx.strokeStyle = `rgba(140, 230, 255, ${r.alpha.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.radius * 1.9, r.radius * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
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
  ): void {
    const altitude = Math.max(0, GROUND_Y - fighter.y);
    const scale = Math.max(0.42, 1 - altitude / 240);
    const fx = Math.round(fighter.x);

    // Contact shadow on wet stone floor
    ctx.save();
    ctx.fillStyle = `rgba(2, 4, 12, ${(0.62 * scale).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(fx, GROUND_Y + 3, 62 * scale, 13 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle colored ground ring glow when super is ready or during super
    const def = getFighterDef(fighter.fighterId);
    if (
      fighter.superMeter >= MAX_SUPER_METER ||
      (fighter.state === 'attack' && fighter.currentMove === 'super')
    ) {
      const pulse = 0.32 + Math.sin(this.animTick * 0.22) * 0.16;
      ctx.strokeStyle = def.accentColor;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(fx, GROUND_Y + 3, 72 * scale, 16 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Subtle wet-floor mirrored sprite reflection (clipped strictly below GROUND_Y)
    if (state.superFlashFrames === 0 && altitude < 140) {
      const pose = this.resolveFighterPose(fighter);
      const sheetImg = this.sheets[fighter.fighterId][pose.sheet];
      if (sheetImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, GROUND_Y + 1, STAGE_WIDTH, STAGE_HEIGHT - GROUND_Y);
        ctx.clip();

        ctx.translate(fx, GROUND_Y + 2 + altitude * 0.35);
        ctx.scale(fighter.facing, -0.42);
        ctx.globalAlpha = Math.max(0.04, 0.17 * scale);
        ctx.imageSmoothingEnabled = false;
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
      ctx.globalAlpha = alpha * 0.85;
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

    // Hitstop recoil micro-shake on defender
    const hitShakeX =
      state.hitstopFrames > 0 && fighter.state === 'hitstun'
        ? (this.animTick % 2 === 0 ? 4 : -4)
        : 0;

    const drawX = Math.round(fighter.x) + hitShakeX;
    const drawY = Math.round(fighter.y) + pose.offsetY;

    ctx.save();
    ctx.translate(drawX, drawY);

    // Super aura energy halo behind fighter
    const isSuperActive =
      (fighter.state === 'attack' && fighter.currentMove === 'super') ||
      (state.superFlashFrames > 0 && state.superFlashOwner === fighter.playerIndex);
    const hasFullMeter = fighter.superMeter >= MAX_SUPER_METER;

    if (isSuperActive || hasFullMeter) {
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

    // Wakeup invincibility blink
    if (fighter.invincibleFrames > 0 && this.animTick % 4 < 2) {
      ctx.globalAlpha = 0.72;
    }

    ctx.save();
    ctx.scale(fighter.facing, 1);
    ctx.imageSmoothingEnabled = false;

    if (sheetImg) {
      // Determine crisp silhouette tint (hit-flash, guard shimmer, or P2 mirror distinction)
      const isBlocking =
        fighter.state === 'blockStand' || fighter.state === 'blockCrouch';
      const isHitFlash =
        fighter.flashTimer > 0 &&
        (fighter.state === 'hitstun' ||
          fighter.state === 'knockdown' ||
          fighter.state === 'ko');

      if (isHitFlash) {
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
      } else if (isBlocking) {
        const shimmerAlpha = fighter.flashTimer > 0 ? 0.55 : 0.26 + Math.sin(this.animTick * 0.4) * 0.08;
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
        // Subtle cool tint for P2 in mirror match so silhouettes stay crisp and distinct
        const tinted = this.createTintedFrame(sheetImg, pose.frameIndex, '#39c2ff', 0.22);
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
        this.drawGuardBarrier(ctx, fighter.state === 'blockCrouch', fighter.flashTimer > 0);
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

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: ProjectileState): void {
    ctx.save();
    ctx.translate(Math.round(proj.x), Math.round(proj.y));
    ctx.scale(proj.facing, 1);

    const pulse = 1 + Math.sin(proj.age * 0.55) * 0.1;

    if (proj.visualType === 'phaseSlash') {
      // Glowing neon-cyan crescent energy wave with violet aura + trailing shards
      for (let t = 1; t <= 3; t++) {
        ctx.save();
        ctx.translate(-t * 14, 0);
        ctx.globalAlpha = 0.32 - t * 0.08;
        ctx.strokeStyle = t % 2 === 0 ? '#c04dff' : '#00e5ff';
        ctx.lineWidth = 7 - t;
        ctx.beginPath();
        ctx.arc(-8, 0, 34, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();
        ctx.restore();
      }

      // Outer violet/cyan crescent glow
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 16;
      ctx.fillStyle = 'rgba(0, 229, 255, 0.32)';
      ctx.beginPath();
      ctx.arc(-8, 0, 38 * pulse, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.arc(-18, 0, 28 * pulse, Math.PI * 0.42, -Math.PI * 0.42, true);
      ctx.closePath();
      ctx.fill();

      // Razor white-cyan blade core
      ctx.fillStyle = '#e8ffff';
      ctx.beginPath();
      ctx.arc(-4, 0, 33 * pulse, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.arc(-12, 0, 26 * pulse, Math.PI * 0.38, -Math.PI * 0.38, true);
      ctx.closePath();
      ctx.fill();

      // Electric edge pixel sparks
      ctx.shadowBlur = 0;
      for (let i = 0; i < 5; i++) {
        const sx = -10 - ((proj.age * 7 + i * 13) % 36);
        const sy = Math.sin(proj.age * 0.7 + i * 2.1) * 26;
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#c04dff';
        ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
      }
    } else {
      // emberWave or huge super infernoWave
      const isSuper = proj.visualType === 'infernoWave';
      const rx = (isSuper ? 56 : 32) * pulse;
      const ry = (isSuper ? 44 : 22) * pulse;

      // Trailing blazing embers
      const emberCount = isSuper ? 12 : 7;
      for (let i = 0; i < emberCount; i++) {
        const dist = 16 + ((proj.age * 6 + i * 17) % (isSuper ? 95 : 58));
        const oy = Math.sin(proj.age * 0.4 + i * 1.9) * (ry * 0.75);
        const sz = (isSuper ? 7 : 4) * (1 - dist / (isSuper ? 110 : 70));
        ctx.fillStyle = i % 2 === 0 ? '#ffe066' : '#ff4d1a';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(Math.round(-dist), Math.round(oy), Math.max(2, sz), Math.max(2, sz));
      }
      ctx.globalAlpha = 1;

      // Flame teardrop envelope
      const grad = ctx.createRadialGradient(rx * 0.15, 0, 4, 0, 0, rx * 1.15);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, proj.colorSecondary);
      grad.addColorStop(0.62, proj.colorPrimary);
      grad.addColorStop(1, 'rgba(255, 40, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(-rx * 0.15, 0, rx * 1.35, ry * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Fiery core orb
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.ellipse(rx * 0.15, 0, rx * 0.45, ry * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();

      // Shockwave rings for Inferno Wave
      if (isSuper) {
        ctx.strokeStyle = 'rgba(255, 240, 150, 0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(10, 0, ry * 1.05, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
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
        ctx.fillStyle = `rgba(195, 225, 255, ${(alpha * 0.45).toFixed(3)})`;
        for (let i = -2; i <= 2; i++) {
          if (i === 0) continue;
          const dx = i * (10 + t * 18);
          const dy = -4 - t * 10;
          const r = (6 - Math.abs(i)) * (1 - t * 0.4);
          ctx.beginPath();
          ctx.arc(dx, dy, Math.max(1.5, r), 0, Math.PI * 2);
          ctx.fill();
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
      } else if (sp.type === 'koBurst') {
        const rad = 28 + t * 145;
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 6 * alpha;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sp.type === 'moveCallout' && sp.label) {
        // Subtle floating special move callout text
        const rise = -t * 28;
        ctx.globalAlpha = Math.min(1, (1 - t) * 1.4);
        ctx.font = 'bold italic 16px Impact, "Arial Narrow", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#050711';
        ctx.lineWidth = 4;
        ctx.strokeText(`${sp.label}!`, 0, rise);
        ctx.fillStyle = sp.color;
        ctx.fillText(`${sp.label}!`, 0, rise);
      }

      ctx.restore();
    }
  }

  private strokeHexagon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
  ): void {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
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
    ctx.fillStyle = 'rgba(4, 6, 18, 0.78)';
    ctx.fillRect(-30, -30, STAGE_WIDTH + 60, STAGE_HEIGHT + 60);

    // High-energy anime horizontal speedlines
    for (let i = 0; i < 28; i++) {
      const y = (i * 21 + ((this.animTick * 17) % 21)) % STAGE_HEIGHT;
      const len = 160 + ((i * 83) % 340);
      const x = ((this.animTick * 62 + i * 197) % (STAGE_WIDTH + len)) - len;
      ctx.fillStyle = i % 3 === 0 ? def.secondaryColor : def.accentColor;
      ctx.globalAlpha = 0.22 + (i % 3) * 0.1;
      ctx.fillRect(x, y, len, i % 4 === 0 ? 4 : 2);
    }

    // Radial burst behind activating fighter
    const cx = Math.round(owner.x);
    const cy = Math.round(owner.y - 110);
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 4;
    const ringR = 50 + (28 - state.superFlashFrames) * 8;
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

    const elapsed = 28 - state.superFlashFrames;
    const slide = Math.min(1, elapsed / 6);
    const slideOffset = (1 - slide) * (owner.playerIndex === 0 ? -240 : 240);

    const bandY = 175;
    const bandH = 112;

    ctx.save();
    ctx.translate(slideOffset, 0);

    // Slanted dark obsidian banner strip
    ctx.fillStyle = 'rgba(7, 10, 26, 0.94)';
    ctx.beginPath();
    ctx.moveTo(0, bandY + 12);
    ctx.lineTo(STAGE_WIDTH, bandY - 12);
    ctx.lineTo(STAGE_WIDTH, bandY + bandH - 12);
    ctx.lineTo(0, bandY + bandH + 12);
    ctx.closePath();
    ctx.fill();

    // Glowing accent top & bottom border stripes
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, bandY + 12);
    ctx.lineTo(STAGE_WIDTH, bandY - 12);
    ctx.moveTo(0, bandY + bandH + 12);
    ctx.lineTo(STAGE_WIDTH, bandY + bandH - 12);
    ctx.stroke();

    // Bright anime speedlines inside banner
    ctx.fillStyle = def.secondaryColor;
    ctx.globalAlpha = 0.25;
    for (let i = 0; i < 10; i++) {
      const ly = bandY + 14 + i * 9;
      const lx = ((this.animTick * 48 + i * 131) % (STAGE_WIDTH + 200)) - 200;
      ctx.fillRect(lx, ly, 220, 2);
    }
    ctx.globalAlpha = 1;

    // Crisp pixelated fighter portrait cut-in (2x integer scale = 176x176 clipped to band!)
    if (portrait) {
      const px = owner.playerIndex === 0 ? 74 : STAGE_WIDTH - 250;
      ctx.save();
      ctx.beginPath();
      ctx.rect(px - 10, bandY - 14, 196, bandH + 28);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      if (owner.playerIndex === 1) {
        ctx.translate(px + 176, bandY - 18);
        ctx.scale(-1, 1);
        ctx.drawImage(portrait, 0, 0, 176, 176);
      } else {
        ctx.drawImage(portrait, px, bandY - 18, 176, 176);
      }
      ctx.restore();
    }

    // "SUPER!" tag + bold move title ("INFERNO METEOR!" / "CYBER TEMPEST!")
    const textX = owner.playerIndex === 0 ? 290 : STAGE_WIDTH - 290;
    ctx.textAlign = owner.playerIndex === 0 ? 'left' : 'right';

    ctx.font = 'bold italic 20px Impact, "Arial Narrow", sans-serif';
    ctx.fillStyle = '#ffd447';
    ctx.strokeStyle = '#04060e';
    ctx.lineWidth = 5;
    ctx.strokeText('SUPER ART //', textX, bandY + 34);
    ctx.fillText('SUPER ART //', textX, bandY + 34);

    const moveTitle = state.superFlashMoveName.endsWith('!')
      ? state.superFlashMoveName
      : `${state.superFlashMoveName}!`;

    ctx.font = 'bold italic 52px Impact, "Arial Narrow", sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#04060e';
    ctx.strokeText(moveTitle, textX, bandY + 86);

    const textGrad = ctx.createLinearGradient(0, bandY + 38, 0, bandY + 90);
    textGrad.addColorStop(0, '#ffffff');
    textGrad.addColorStop(0.5, def.secondaryColor);
    textGrad.addColorStop(1, def.accentColor);
    ctx.fillStyle = textGrad;
    ctx.fillText(moveTitle, textX, bandY + 86);

    ctx.restore();
  }

  private drawKoOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.save();
    // Subtle cinematic crimson-obsidian vignette during KO slow-mo
    if (state.phase === 'koSlowMo') {
      const vig = ctx.createRadialGradient(
        STAGE_WIDTH / 2,
        STAGE_HEIGHT / 2,
        140,
        STAGE_WIDTH / 2,
        STAGE_HEIGHT / 2,
        STAGE_WIDTH * 0.62,
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(180, 10, 35, 0.38)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

      // Dramatic anime focus rays around edge
      ctx.strokeStyle = 'rgba(255, 224, 120, 0.24)';
      ctx.lineWidth = 3;
      const cx = STAGE_WIDTH / 2;
      const cy = STAGE_HEIGHT / 2;
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2 + this.animTick * 0.01;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 280, cy + Math.sin(a) * 190);
        ctx.lineTo(cx + Math.cos(a) * 560, cy + Math.sin(a) * 360);
        ctx.stroke();
      }
    }

    // Initial high-impact white/crimson KO flash
    if (this.koFlashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 240, 220, ${(this.koFlashAlpha * 0.78).toFixed(3)})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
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
