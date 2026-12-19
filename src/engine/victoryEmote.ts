import type { FighterId, SpriteSheetKey } from './types';

export interface VictoryEmoteSample {
  readonly emoteId: string;
  readonly sheet: SpriteSheetKey;
  readonly frameIndex: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewX: number;
  readonly rotate: number;
  readonly vfxIntensity: number;
  readonly hideGroundShadowFactor: number;
}

export const VICTORY_EMOTE_IDS: Readonly<Record<FighterId, string>> = {
  kael: 'flame_fist_pump',
  yumi: 'katana_sheathe_flick',
  gaius: 'gauntlet_ground_slam',
  nyx: 'levitating_void_bow',
  kage: 'smoke_kunai_spin',
  raja: 'wai_kru_tiger_roar',
  kurogane: 'odachi_plant_billow',
  vex: 'volt_tonfa_spin',
  soren: 'cryo_halberd_salute',
  mira: 'solar_chakram_hover',
};

/**
 * Fighters whose `reactions.png` places the grounded knockdown/KO pose at frame 3
 * instead of frame 2 (so victory must NEVER select reactions[3] for them).
 */
export function getGroundedKnockdownFrameIndex(fighterId: FighterId): number {
  return fighterId === 'nyx' || fighterId === 'kage' ? 3 : 2;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic multi-beat victory celebration pose sampler for all 10 fighters.
 * Guarantees every fighter uses only standing/celebratory sprite frames (never knockdown).
 */
export function sampleVictoryEmote(
  fighterId: FighterId,
  rawStateFrame: number,
): VictoryEmoteSample {
  const f = Math.max(0, Math.floor(rawStateFrame));
  const emoteId = VICTORY_EMOTE_IDS[fighterId];

  switch (fighterId) {
    case 'kael': {
      // Fiery fist-pump & flame burst
      if (f < 10) {
        const u = smoothstep(0, 10, f);
        return {
          emoteId,
          sheet: 'idle',
          frameIndex: 1,
          offsetX: 0,
          offsetY: 5 * u,
          scaleX: 1 + 0.05 * u,
          scaleY: 1 - 0.07 * u,
          skewX: 0.04 * u,
          rotate: 0,
          vfxIntensity: 0.35 + 0.35 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 22) {
        const u = (f - 10) / 12;
        const hop = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 3 * hop,
          offsetY: -18 * hop,
          scaleX: 1 - 0.05 * hop,
          scaleY: 1 + 0.09 * hop,
          skewX: -0.05 * hop,
          rotate: -0.03 * hop,
          vfxIntensity: 0.7 + 0.3 * hop,
          hideGroundShadowFactor: clamp(1 - hop * 0.25, 0.72, 1),
        };
      }
      const settle = clamp(1 - (f - 22) / 10, 0, 1);
      const loopCycle = (f - 22) % 48;
      const pump = loopCycle < 14 ? Math.sin((loopCycle / 14) * Math.PI) : 0;
      const breath = Math.sin((f - 22) * 0.14);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 4 * settle - 5 * pump,
        scaleX: 1 + 0.06 * settle - 0.03 * pump,
        scaleY: 1 - 0.06 * settle + 0.06 * pump + 0.018 * breath,
        skewX: -0.03 * pump,
        rotate: 0,
        vfxIntensity: 0.65 + 0.35 * Math.max(settle, pump),
        hideGroundShadowFactor: 1,
      };
    }

    case 'yumi': {
      // Calm katana sheathe & hair-flip
      if (f < 14) {
        const u = smoothstep(0, 14, f);
        return {
          emoteId,
          sheet: 'attacks',
          frameIndex: 1,
          offsetX: 6 * (1 - u),
          offsetY: 0,
          scaleX: 1 + 0.03 * (1 - u),
          scaleY: 1,
          skewX: -0.07 * (1 - u),
          rotate: 0,
          vfxIntensity: 0.45 + 0.25 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 28) {
        const u = (f - 14) / 14;
        const flick = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'idle',
          frameIndex: 0,
          offsetX: -2 * flick,
          offsetY: 2 * flick,
          scaleX: 1 + 0.02 * flick,
          scaleY: 1 - 0.03 * flick,
          skewX: 0.05 * flick,
          rotate: -0.035 * flick,
          vfxIntensity: 0.55 + 0.45 * smoothstep(0.6, 1, u),
          hideGroundShadowFactor: 1,
        };
      }
      const clickSnap = clamp(1 - (f - 28) / 8, 0, 1);
      const sway = Math.sin((f - 28) * 0.09);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 2 * clickSnap,
        scaleX: 1 + 0.025 * clickSnap,
        scaleY: 1 - 0.025 * clickSnap + 0.014 * sway,
        skewX: 0.018 * sway,
        rotate: -0.015 * sway,
        vfxIntensity: 0.55 + 0.45 * clickSnap,
        hideGroundShadowFactor: 1,
      };
    }

    case 'gaius': {
      // Chest-pound & iron gauntlet slam
      if (f < 12) {
        const pound = Math.sin((f / 12) * Math.PI * 2);
        return {
          emoteId,
          sheet: 'reactions',
          frameIndex: 0,
          offsetX: 0,
          offsetY: Math.max(0, pound * 3),
          scaleX: 1 + 0.05 * Math.abs(pound),
          scaleY: 1 - 0.04 * Math.abs(pound),
          skewX: 0,
          rotate: 0,
          vfxIntensity: 0.4,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 24) {
        const u = (f - 12) / 12;
        const impact = smoothstep(0.55, 1.0, u);
        return {
          emoteId,
          sheet: 'attacks',
          frameIndex: 2,
          offsetX: 4 * impact,
          offsetY: -5 * (1 - impact) + 6 * impact,
          scaleX: 1 + 0.11 * impact,
          scaleY: 1 + 0.05 * (1 - impact) - 0.12 * impact,
          skewX: -0.06 * impact,
          rotate: 0.03 * impact,
          vfxIntensity: 0.5 + 0.5 * impact,
          hideGroundShadowFactor: 1,
        };
      }
      const roarLift = clamp(1 - (f - 24) / 14, 0, 1);
      const heave = Math.sin((f - 24) * 0.11);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: -4 * roarLift,
        scaleX: 1 - 0.03 * roarLift + 0.02 * heave,
        scaleY: 1 + 0.07 * roarLift + 0.022 * heave,
        skewX: 0,
        rotate: 0,
        vfxIntensity: 0.6 + 0.4 * roarLift,
        hideGroundShadowFactor: 1,
      };
    }

    case 'nyx': {
      // Levitating void-orb bow (never reactions[3], which is Nyx's downed pose)
      const lift = smoothstep(0, 26, f);
      const hover = Math.sin(f * 0.1) * 5.5;
      const offsetY = -(18 * lift + (f >= 16 ? hover * lift : 0));
      const shadowScale = clamp(1 - Math.abs(offsetY) / 95, 0.58, 1);
      if (f < 16) {
        return {
          emoteId,
          sheet: 'idle',
          frameIndex: 2,
          offsetX: 0,
          offsetY,
          scaleX: 1 - 0.02 * lift,
          scaleY: 1 + 0.03 * lift,
          skewX: 0,
          rotate: 0,
          vfxIntensity: 0.45 + 0.35 * lift,
          hideGroundShadowFactor: shadowScale,
        };
      }
      if (f < 34) {
        const bow = Math.sin(((f - 16) / 18) * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 0,
          offsetX: 2 * bow,
          offsetY,
          scaleX: 1,
          scaleY: 1 + 0.02 * lift,
          skewX: -0.05 * bow,
          rotate: 0.075 * bow,
          vfxIntensity: 0.75 + 0.25 * bow,
          hideGroundShadowFactor: shadowScale,
        };
      }
      return {
        emoteId,
        sheet: 'specials',
        frameIndex: 3,
        offsetX: 0,
        offsetY,
        scaleX: 1 + Math.sin(f * 0.08) * 0.012,
        scaleY: 1 + Math.cos(f * 0.08) * 0.018,
        skewX: Math.sin(f * 0.06) * 0.02,
        rotate: Math.sin(f * 0.06) * 0.02,
        vfxIntensity: 0.85,
        hideGroundShadowFactor: shadowScale,
      };
    }

    case 'kage': {
      // Smoke-poof kunai spin (never reactions[3], which is Kage's collapsed pose)
      if (f < 10) {
        const u = smoothstep(0, 10, f);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 0,
          offsetX: 0,
          offsetY: 3 * u,
          scaleX: 1 + 0.04 * u,
          scaleY: 1 - 0.05 * u,
          skewX: 0,
          rotate: 0,
          vfxIntensity: 0.5 + 0.4 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 18) {
        // Quick smoke-poof vanish squash & reappear pop
        const u = (f - 10) / 8;
        const vanish = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 0,
          offsetX: 0,
          offsetY: -12 * vanish,
          scaleX: 1 - 0.34 * vanish,
          scaleY: 1 + 0.14 * vanish,
          skewX: 0.08 * vanish,
          rotate: 0,
          vfxIntensity: 1.0,
          hideGroundShadowFactor: clamp(1 - 0.35 * vanish, 0.55, 1),
        };
      }
      if (f < 32) {
        const u = (f - 18) / 14;
        const land = clamp(1 - u * 1.4, 0, 1);
        return {
          emoteId,
          sheet: 'reactions',
          frameIndex: 0,
          offsetX: 0,
          offsetY: -8 * land,
          scaleX: 1 + 0.04 * (1 - land),
          scaleY: 1 - 0.04 * (1 - land),
          skewX: -0.04 * Math.sin(u * Math.PI),
          rotate: 0,
          vfxIntensity: 0.85,
          hideGroundShadowFactor: 1,
        };
      }
      const pulse = Math.sin((f - 32) * 0.14);
      return {
        emoteId,
        sheet: 'specials',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 0,
        scaleX: 1 + 0.015 * pulse,
        scaleY: 1 - 0.015 * pulse,
        skewX: -0.02,
        rotate: 0,
        vfxIntensity: 0.82,
        hideGroundShadowFactor: 1,
      };
    }

    case 'raja': {
      // Muay Thai wai-kru bow -> tiger-roar stance
      if (f < 18) {
        const bow = Math.sin((f / 18) * Math.PI);
        return {
          emoteId,
          sheet: 'reactions',
          frameIndex: 0,
          offsetX: 2 * bow,
          offsetY: 4 * bow,
          scaleX: 1 + 0.03 * bow,
          scaleY: 1 - 0.05 * bow,
          skewX: -0.06 * bow,
          rotate: 0.065 * bow,
          vfxIntensity: 0.4 + 0.3 * bow,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 30) {
        const u = (f - 18) / 12;
        const surge = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 3 * surge,
          offsetY: -12 * surge,
          scaleX: 1 - 0.04 * surge,
          scaleY: 1 + 0.08 * surge,
          skewX: -0.04 * surge,
          rotate: -0.03 * surge,
          vfxIntensity: 0.75 + 0.25 * surge,
          hideGroundShadowFactor: clamp(1 - 0.2 * surge, 0.78, 1),
        };
      }
      const roarPeak = clamp(1 - (f - 30) / 14, 0, 1);
      const rhythm = Math.sin((f - 30) * 0.16);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: -6 * roarPeak + Math.abs(rhythm) * -2,
        scaleX: 1 - 0.02 * roarPeak,
        scaleY: 1 + 0.07 * roarPeak + 0.02 * rhythm,
        skewX: 0,
        rotate: 0,
        vfxIntensity: 0.72 + 0.28 * roarPeak,
        hideGroundShadowFactor: 1,
      };
    }

    case 'kurogane': {
      // Dark odachi plant & billowing cape aura
      if (f < 16) {
        const u = smoothstep(0, 16, f);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 4 * (1 - u),
          offsetY: -2 * (1 - u),
          scaleX: 1,
          scaleY: 1 + 0.03 * (1 - u),
          skewX: -0.05 * (1 - u),
          rotate: 0,
          vfxIntensity: 0.55 + 0.25 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 28) {
        const u = (f - 16) / 12;
        const plant = smoothstep(0.45, 1, u);
        return {
          emoteId,
          sheet: 'reactions',
          frameIndex: 0,
          offsetX: 0,
          offsetY: 4 * plant,
          scaleX: 1 + 0.06 * plant,
          scaleY: 1 - 0.06 * plant,
          skewX: 0,
          rotate: 0,
          vfxIntensity: 0.7 + 0.3 * plant,
          hideGroundShadowFactor: 1,
        };
      }
      const thud = clamp(1 - (f - 28) / 10, 0, 1);
      const breath = Math.sin((f - 28) * 0.08);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 3 * thud,
        scaleX: 1 + 0.04 * thud - 0.012 * breath,
        scaleY: 1 - 0.04 * thud + 0.02 * breath,
        skewX: 0,
        rotate: 0,
        vfxIntensity: 0.75 + 0.25 * thud,
        hideGroundShadowFactor: 1,
      };
    }

    case 'vex': {
      // Electric tonfa spin & smirk
      if (f < 14) {
        const hop = Math.sin((f / 14) * Math.PI);
        return {
          emoteId,
          sheet: 'attacks',
          frameIndex: 1,
          offsetX: 5 * hop,
          offsetY: -10 * hop,
          scaleX: 1 - 0.04 * hop,
          scaleY: 1 + 0.06 * hop,
          skewX: -0.09 * hop,
          rotate: 0,
          vfxIntensity: 0.75,
          hideGroundShadowFactor: clamp(1 - 0.18 * hop, 0.8, 1),
        };
      }
      if (f < 26) {
        const u = (f - 14) / 12;
        const snap = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 0,
          offsetX: -4 * snap,
          offsetY: -6 * snap,
          scaleX: 1 + 0.05 * snap,
          scaleY: 1 - 0.04 * snap,
          skewX: 0.08 * snap,
          rotate: -0.03 * snap,
          vfxIntensity: 0.92,
          hideGroundShadowFactor: 0.92,
        };
      }
      const bounce = Math.abs(Math.sin((f - 26) * 0.16));
      const pop = clamp(1 - (f - 26) / 9, 0, 1);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: -5 * bounce - 4 * pop,
        scaleX: 1 - 0.02 * bounce + 0.04 * pop,
        scaleY: 1 + 0.04 * bounce - 0.03 * pop,
        skewX: -0.03 * Math.sin((f - 26) * 0.12),
        rotate: 0,
        vfxIntensity: 0.78 + 0.22 * pop,
        hideGroundShadowFactor: 1,
      };
    }

    case 'soren': {
      // Ice-halberd frost salute
      if (f < 15) {
        const u = smoothstep(0, 15, f);
        return {
          emoteId,
          sheet: 'reactions',
          frameIndex: 0,
          offsetX: 0,
          offsetY: 2 * (1 - u),
          scaleX: 1 + 0.02 * (1 - u),
          scaleY: 1 - 0.02 * (1 - u),
          skewX: 0,
          rotate: 0,
          vfxIntensity: 0.45 + 0.25 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 28) {
        const u = (f - 15) / 13;
        const sweep = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 3 * sweep,
          offsetY: -5 * sweep,
          scaleX: 1 - 0.03 * sweep,
          scaleY: 1 + 0.05 * sweep,
          skewX: -0.05 * sweep,
          rotate: -0.02 * sweep,
          vfxIntensity: 0.8 + 0.2 * sweep,
          hideGroundShadowFactor: 1,
        };
      }
      const lock = clamp(1 - (f - 28) / 10, 0, 1);
      const calm = Math.sin((f - 28) * 0.08);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: -3 * lock,
        scaleX: 1 - 0.02 * lock,
        scaleY: 1 + 0.045 * lock + 0.015 * calm,
        skewX: 0,
        rotate: 0,
        vfxIntensity: 0.7 + 0.3 * lock,
        hideGroundShadowFactor: 1,
      };
    }

    case 'mira': {
      // Aerial chakram hover spin
      const lift = smoothstep(0, 22, f);
      const hoverBob = Math.sin(f * 0.13) * 7;
      const offsetY = -(28 * lift + (f >= 14 ? hoverBob * lift : 0));
      const shadowScale = clamp(1 - Math.abs(offsetY) / 90, 0.5, 1);
      if (f < 14) {
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 2,
          offsetX: 0,
          offsetY,
          scaleX: 1 - 0.05 * lift,
          scaleY: 1 + 0.08 * lift,
          skewX: -0.06 * lift,
          rotate: -0.04 * lift,
          vfxIntensity: 0.75,
          hideGroundShadowFactor: shadowScale,
        };
      }
      if (f < 28) {
        // Celebratory aerial 360-style spin flourish
        const u = (f - 14) / 14;
        const spinScaleX = Math.cos(u * Math.PI * 2);
        const safeSpinX =
          Math.abs(spinScaleX) < 0.22 ? (spinScaleX >= 0 ? 0.22 : -0.22) : spinScaleX;
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 0,
          offsetY,
          scaleX: safeSpinX,
          scaleY: 1.04,
          skewX: 0,
          rotate: Math.sin(u * Math.PI * 2) * 0.06,
          vfxIntensity: 1.0,
          hideGroundShadowFactor: shadowScale,
        };
      }
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY,
        scaleX: 1 + Math.sin(f * 0.1) * 0.018,
        scaleY: 1 + Math.cos(f * 0.1) * 0.022,
        skewX: Math.sin(f * 0.08) * 0.025,
        rotate: Math.sin(f * 0.08) * 0.03,
        vfxIntensity: 0.88,
        hideGroundShadowFactor: shadowScale,
      };
    }
  }
}

function drawPixelStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  alpha: number,
): void {
  if (rx <= 0.5 || ry <= 0.5 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx * 0.22, cy - ry * 0.22);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx + rx * 0.22, cy + ry * 0.22);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx * 0.22, cy + ry * 0.22);
  ctx.lineTo(cx - rx, cy);
  ctx.lineTo(cx - rx * 0.22, cy - ry * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Deterministic Canvas2D victory celebration VFX drawn in fighter-local space
 * (origin = fighter ground anchor (x, y), +X = facing direction, -Y = up).
 * Zero Math.random(), zero shadowBlur, zero ctx.filter.
 */
export function drawVictoryEmoteVfx(
  ctx: CanvasRenderingContext2D,
  fighterId: FighterId,
  rawStateFrame: number,
  layer: 'back' | 'front',
  sample: VictoryEmoteSample,
): void {
  const f = Math.max(0, Math.floor(rawStateFrame));
  const t = f * 0.12;
  const intensity = clamp(sample.vfxIntensity, 0, 1);

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';

  switch (fighterId) {
    case 'kael': {
      // Blazing fist-pump flame pillar + rising embers
      if (layer === 'back') {
        const burst = f >= 18 && f <= 40 ? Math.sin(((f - 18) / 22) * Math.PI) : 0;
        const pillarH = 148 + burst * 54 + Math.sin(t * 1.9) * 14;
        const grad = ctx.createLinearGradient(0, 0, 0, -pillarH);
        grad.addColorStop(0, 'rgba(255, 92, 24, 0.42)');
        grad.addColorStop(0.5, 'rgba(255, 178, 36, 0.28)');
        grad.addColorStop(1, 'rgba(255, 240, 120, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(-44 - burst * 18, -pillarH, 88 + burst * 36, pillarH);

        // Rising flame tongues
        for (let i = 0; i < 6; i++) {
          const cycle = (f * 3 + i * 19) % 72;
          const prog = cycle / 72;
          const fx = Math.sin(i * 2.1 + t) * 34;
          const fy = -16 - prog * 150;
          const size = (1 - prog) * 13 + 3;
          ctx.globalAlpha = (1 - prog) * 0.65 * intensity;
          ctx.fillStyle = i % 2 === 0 ? '#ff6a00' : '#ffd54f';
          ctx.fillRect(Math.round(fx - size * 0.5), Math.round(fy - size), Math.round(size), Math.round(size * 1.4));
        }

        if (burst > 0.05) {
          ctx.globalAlpha = burst * 0.65;
          ctx.strokeStyle = '#ffae2b';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(0, -10, 48 + (1 - burst) * 56, 12 + (1 - burst) * 12, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Front: starburst on raised fist + rising embers
        const fistPulse = f >= 20 ? 0.55 + 0.45 * Math.abs(Math.sin((f - 20) * 0.18)) : 0;
        if (fistPulse > 0.05) {
          drawPixelStar(ctx, 18, -162 + sample.offsetY, 26 * fistPulse, 26 * fistPulse, '#fff2a6', 0.85 * fistPulse);
          drawPixelStar(ctx, 18, -162 + sample.offsetY, 15 * fistPulse, 15 * fistPulse, '#ffffff', 0.9 * fistPulse);
        }
        for (let i = 0; i < 8; i++) {
          const prog = ((f * 2.4 + i * 13) % 64) / 64;
          const ex = Math.cos(i * 1.7 + t * 0.8) * (24 + prog * 36);
          const ey = -34 - prog * 145;
          ctx.globalAlpha = (1 - prog) * 0.85;
          ctx.fillStyle = i % 3 === 0 ? '#fff6b8' : '#ff8c1a';
          ctx.fillRect(Math.round(ex), Math.round(ey), 4, 4);
        }
      }
      break;
    }

    case 'yumi': {
      // Calm katana sheathe glint & drifting neon cyan/magenta streaks
      if (layer === 'back') {
        for (let i = 0; i < 6; i++) {
          const prog = ((f * 1.8 + i * 17) % 84) / 84;
          const sx = 64 - prog * 132;
          const sy = -158 + i * 22 + Math.sin(t + i) * 6;
          ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.58;
          ctx.fillStyle = i % 2 === 0 ? '#00e5ff' : '#ff4dd2';
          ctx.fillRect(Math.round(sx), Math.round(sy), 18, 3);
        }
      } else {
        // Razor-sharp katana sheathe cross-glint at f=28 + periodic cool glints
        const mainGlint = f >= 24 && f <= 46 ? Math.sin(((f - 24) / 22) * Math.PI) : 0;
        const loopGlint = f > 46 && (f - 46) % 72 < 18 ? Math.sin((((f - 46) % 72) / 18) * Math.PI) * 0.72 : 0;
        const g = Math.max(mainGlint, loopGlint);
        if (g > 0.02) {
          const gx = 16;
          const gy = -114 + sample.offsetY;
          drawPixelStar(ctx, gx, gy, 54 * g, 16 * g, '#00f0ff', 0.88 * g);
          drawPixelStar(ctx, gx, gy, 18 * g, 42 * g, '#ff66dd', 0.65 * g);
          drawPixelStar(ctx, gx, gy, 24 * g, 10 * g, '#ffffff', 0.95 * g);
        }
      }
      break;
    }

    case 'gaius': {
      // Heavy gauntlet ground-slam shockwave & kinetic dust/sparks
      if (layer === 'back') {
        if (f >= 18) {
          const age = (f - 18) % 68;
          const prog = clamp(age / 28, 0, 1);
          const fade = 1 - prog;
          if (fade > 0.02) {
            ctx.globalAlpha = fade * 0.78;
            ctx.strokeStyle = '#ff4422';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.ellipse(6, -4, 24 + prog * 96, 8 + prog * 18, 0, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(6, -4, 14 + prog * 70, 5 + prog * 13, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Floor fissure lines on slam
          const crackAlpha = clamp(1 - (f - 18) / 50, 0.2, 0.7);
          ctx.globalAlpha = crackAlpha;
          ctx.strokeStyle = '#ff6b35';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-42, -2);
          ctx.lineTo(-14, -7);
          ctx.lineTo(10, -2);
          ctx.lineTo(36, -8);
          ctx.lineTo(54, -1);
          ctx.stroke();
        }
      } else {
        // Rubble / forge sparks shooting up from slam & gauntlet steam
        for (let i = 0; i < 7; i++) {
          const cycle = (f * 2 + i * 11) % 52;
          const prog = cycle / 52;
          const dir = i % 2 === 0 ? 1 : -1;
          const rx = dir * (14 + i * 6 + prog * 34);
          const ry = -6 - Math.sin(prog * Math.PI) * (58 + (i % 3) * 18);
          ctx.globalAlpha = (1 - prog) * 0.85;
          ctx.fillStyle = i % 2 === 0 ? '#ffaa33' : '#ff3b30';
          ctx.fillRect(Math.round(rx), Math.round(ry), 5, 5);
        }
      }
      break;
    }

    case 'nyx': {
      // Levitating arcane hex sigil + orbiting void orbs
      if (layer === 'back') {
        // Rotating arcane hexagon sigil on floor
        ctx.save();
        ctx.translate(0, -4);
        ctx.scale(1, 0.28);
        ctx.rotate(t * 0.35);
        ctx.strokeStyle = '#9d4edd';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.62 * intensity;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const x = Math.cos(a) * 62;
          const y = Math.sin(a) * 62;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        // 3 levitating void orbs orbiting Nyx in a graceful halo
        const baseY = -98 + sample.offsetY;
        for (let i = 0; i < 3; i++) {
          const ang = t * 0.9 + (i * Math.PI * 2) / 3;
          const ox = Math.cos(ang) * 52;
          const oy = baseY + Math.sin(ang * 2) * 18;
          ctx.globalAlpha = 0.88;
          ctx.fillStyle = '#7b2cbf';
          ctx.beginPath();
          ctx.arc(ox, oy, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#00f5ff';
          ctx.beginPath();
          ctx.arc(ox, oy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(ox - 2), Math.round(oy - 2), 4, 4);
        }
      }
      break;
    }

    case 'kage': {
      // Smoke-poof burst + spinning emerald kunai energy ring
      if (layer === 'back') {
        if (f >= 8 && f <= 34) {
          const prog = (f - 8) / 26;
          const fade = Math.sin(prog * Math.PI);
          for (let i = 0; i < 7; i++) {
            const ang = (i / 7) * Math.PI * 2 + prog * 0.6;
            const dist = 16 + prog * 48;
            const px = Math.cos(ang) * dist;
            const py = -72 + Math.sin(ang) * dist * 0.65;
            const r = 16 + (1 - prog) * 14;
            ctx.globalAlpha = fade * 0.62;
            ctx.fillStyle = i % 2 === 0 ? '#1e293b' : '#10b981';
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // Subtle swirling emerald chakra ring behind Kage
        ctx.globalAlpha = 0.45 * intensity;
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -76, 48 + Math.sin(t) * 4, t, t + Math.PI * 1.45);
        ctx.stroke();
      } else {
        // Twin spinning glowing kunai blades around Kage
        if (f >= 16) {
          const cy = -82 + sample.offsetY;
          for (let i = 0; i < 2; i++) {
            const ang = f * 0.24 + i * Math.PI;
            const kx = Math.cos(ang) * 46;
            const ky = cy + Math.sin(ang) * 16;
            ctx.save();
            ctx.translate(kx, ky);
            ctx.rotate(ang + Math.PI * 0.5);
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = '#34d399';
            ctx.beginPath();
            ctx.moveTo(0, -11);
            ctx.lineTo(5, 3);
            ctx.lineTo(0, 9);
            ctx.lineTo(-5, 3);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#ecfdf5';
            ctx.fillRect(-1.5, -7, 3, 9);
            ctx.restore();
          }
        }
      }
      break;
    }

    case 'raja': {
      // Golden Muay Thai tiger-roar flame aura & rising ribbons
      if (layer === 'back') {
        const roar = f >= 28 && f <= 54 ? Math.sin(((f - 28) / 26) * Math.PI) : 0;
        const auraR = 64 + roar * 26 + Math.sin(t * 1.6) * 6;
        const grad = ctx.createRadialGradient(0, -86, 10, 0, -86, auraR);
        grad.addColorStop(0, 'rgba(255, 232, 120, 0.36)');
        grad.addColorStop(0.55, 'rgba(255, 140, 24, 0.24)');
        grad.addColorStop(1, 'rgba(255, 45, 85, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, -86, auraR, 0, Math.PI * 2);
        ctx.fill();

        if (roar > 0.04) {
          ctx.globalAlpha = roar * 0.8;
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, -92, 34 + (1 - roar) * 68, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Spiraling golden-crimson sacred flame ribbons
        for (let i = 0; i < 6; i++) {
          const prog = ((f * 2.2 + i * 14) % 66) / 66;
          const ang = prog * Math.PI * 3 + i * 1.1;
          const rx = Math.cos(ang) * (36 - prog * 14);
          const ry = -16 - prog * 148;
          ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.85;
          ctx.fillStyle = i % 2 === 0 ? '#ffd166' : '#ff4d6d';
          ctx.fillRect(Math.round(rx - 3), Math.round(ry - 3), 6, 6);
        }
      }
      break;
    }

    case 'kurogane': {
      // Dark odachi plant + billowing crimson-obsidian cape wisps & lightning
      if (layer === 'back') {
        // Billowing obsidian/scarlet cape energy wisps trailing behind
        for (let i = 0; i < 5; i++) {
          const wave = Math.sin(t * 1.4 + i * 1.2) * 14;
          const wy = -32 - i * 24;
          ctx.globalAlpha = 0.42 + 0.14 * Math.sin(t + i);
          ctx.fillStyle = i % 2 === 0 ? '#3b0712' : '#dc2626';
          ctx.beginPath();
          ctx.moveTo(-12, wy);
          ctx.lineTo(-56 - (i % 3) * 14, wy - 8 + wave);
          ctx.lineTo(-42, wy + 12 + wave * 0.5);
          ctx.closePath();
          ctx.fill();
        }
        // Dark crimson ground seal
        if (f >= 24) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 1.3);
          ctx.globalAlpha = 0.52 * pulse;
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(0, -4, 62, 13, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Crimson plasma odachi ground plant glint + crackling lightning
        if (f >= 26) {
          const strike = f <= 42 ? Math.sin(((f - 26) / 16) * Math.PI) : 0.4;
          drawPixelStar(ctx, 26, -12, 34 * strike, 14 * strike, '#ff2a4b', 0.85 * strike);
          drawPixelStar(ctx, 26, -12, 16 * strike, 6 * strike, '#ffd166', 0.9 * strike);
        }
        // Jagged scarlet lightning arc
        if (f % 16 < 10) {
          ctx.globalAlpha = 0.78;
          ctx.strokeStyle = '#ff3b5c';
          ctx.lineWidth = 2;
          const seed = Math.floor(f / 4);
          ctx.beginPath();
          ctx.moveTo(-24, -126);
          ctx.lineTo(-8 + (seed % 3) * 8, -94);
          ctx.lineTo(14, -72 + (seed % 2) * 10);
          ctx.lineTo(26, -24);
          ctx.stroke();
        }
      }
      break;
    }

    case 'vex': {
      // Electric tonfa spin arcs & crackling cyan/lime voltage
      if (layer === 'back') {
        // Figure-8 high-voltage plasma loop behind Vex
        ctx.save();
        ctx.translate(0, -96 + sample.offsetY);
        ctx.globalAlpha = 0.62 * intensity;
        ctx.strokeStyle = '#00f5d4';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        for (let i = 0; i <= 20; i++) {
          const u = (i / 20) * Math.PI * 2 + t * 1.6;
          const x = Math.cos(u) * 56;
          const y = Math.sin(u * 2) * 24;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        // Crackling cyan & lime bolts around raised tonfa
        const tipX = 24;
        const tipY = -146 + sample.offsetY;
        const zap = 0.55 + 0.45 * Math.abs(Math.sin(t * 2.4));
        drawPixelStar(ctx, tipX, tipY, 24 * zap, 24 * zap, '#b5ff1e', 0.85 * zap);
        for (let b = 0; b < 3; b++) {
          const ang = t * 1.9 + b * 2.1;
          const bx = tipX + Math.cos(ang) * 26;
          const by = tipY + Math.sin(ang) * 22;
          ctx.globalAlpha = 0.88;
          ctx.strokeStyle = b % 2 === 0 ? '#00f5d4' : '#b5ff1e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo((tipX + bx) * 0.5 + (b - 1) * 7, (tipY + by) * 0.5 - 6);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
      }
      break;
    }

    case 'soren': {
      // Glacial frost salute ring + crystalline snowflakes & halberd glint
      if (layer === 'back') {
        const lock = smoothstep(20, 34, f);
        ctx.globalAlpha = 0.55 * lock;
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, -4, 58 * lock, 14 * lock, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Rotating 6-point cryo crystal behind Soren
        ctx.save();
        ctx.translate(0, -96);
        ctx.rotate(t * 0.25);
        ctx.globalAlpha = 0.34 * intensity;
        ctx.strokeStyle = '#c4b5fd';
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -52, Math.sin(a) * -52);
          ctx.lineTo(Math.cos(a) * 52, Math.sin(a) * 52);
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Halberd frost tip glint + drifting snowflakes
        const glint = f >= 26 ? 0.6 + 0.4 * Math.sin((f - 26) * 0.14) : 0.3;
        drawPixelStar(ctx, 22, -166 + sample.offsetY, 26 * glint, 26 * glint, '#e0f2fe', 0.9 * glint);
        drawPixelStar(ctx, 22, -166 + sample.offsetY, 14 * glint, 14 * glint, '#38bdf8', 0.9 * glint);
        for (let i = 0; i < 8; i++) {
          const prog = ((f * 1.3 + i * 13) % 78) / 78;
          const sx = Math.sin(i * 2.3 + prog * 4) * 46;
          const sy = -168 + prog * 158;
          ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.85;
          ctx.fillStyle = i % 2 === 0 ? '#e0f7ff' : '#a78bfa';
          ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
        }
      }
      break;
    }

    case 'mira': {
      // Aerial jet-boot exhaust plumes + orbiting rose-gold chakram halo & petals
      const footY = sample.offsetY - 4;
      if (layer === 'back') {
        // Twin jet-boot solar plumes streaming downward
        const flameLen = 30 + Math.sin(t * 3.1) * 8;
        for (const bx of [-12, 12]) {
          const grad = ctx.createLinearGradient(bx, footY, bx, footY + flameLen);
          grad.addColorStop(0, 'rgba(255, 240, 165, 0.9)');
          grad.addColorStop(0.45, 'rgba(255, 130, 185, 0.55)');
          grad.addColorStop(1, 'rgba(255, 180, 70, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(bx - 6, footY);
          ctx.lineTo(bx + 6, footY);
          ctx.lineTo(bx, footY + flameLen);
          ctx.closePath();
          ctx.fill();
        }
        // Radiant solar halo ring behind Mira
        ctx.globalAlpha = 0.45 * intensity;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -104 + sample.offsetY, 54, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Spinning chakram solar ring + drifting dusk petals
        const haloY = -112 + sample.offsetY;
        ctx.save();
        ctx.translate(0, haloY);
        ctx.scale(1, 0.34);
        ctx.rotate(t * 1.8);
        ctx.globalAlpha = 0.82;
        ctx.strokeStyle = '#ff66b2';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 56, 0, Math.PI * 1.4);
        ctx.stroke();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 56, Math.PI, Math.PI * 2.2);
        ctx.stroke();
        ctx.restore();

        for (let i = 0; i < 6; i++) {
          const prog = ((f * 1.7 + i * 15) % 72) / 72;
          const px = -52 + prog * 108;
          const py = -138 + sample.offsetY + Math.sin(prog * Math.PI * 2 + i) * 28;
          ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.85;
          ctx.fillStyle = i % 2 === 0 ? '#ff85c0' : '#ffd166';
          ctx.fillRect(Math.round(px), Math.round(py), 6, 4);
        }
      }
      break;
    }
  }

  ctx.restore();
}
