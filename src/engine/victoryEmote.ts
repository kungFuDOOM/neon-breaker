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
  volt: 'voltaic_fist_surge',
  hana: 'frost_lotus_flourish',
  rexx: 'solar_blade_sheathe',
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
 * Deterministic multi-beat victory celebration pose sampler for all 7 fighters.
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
          scaleX: 1 + 0.025 * u,
          scaleY: 1 - 0.025 * u,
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
          scaleX: 1 - 0.025 * hop,
          scaleY: 1 + 0.03 * hop,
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
        scaleX: 1 + 0.025 * settle - 0.02 * pump,
        scaleY: 1 - 0.025 * settle + 0.02 * pump + 0.012 * breath,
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
          scaleX: 1 + 0.025 * Math.abs(pound),
          scaleY: 1 - 0.025 * Math.abs(pound),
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
          scaleX: 1 + 0.03 * impact,
          scaleY: 1 + 0.02 * (1 - impact) - 0.03 * impact,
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
        scaleX: 1 - 0.02 * roarLift + 0.01 * heave,
        scaleY: 1 + 0.025 * roarLift + 0.01 * heave,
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
          scaleX: 1 + 0.025 * u,
          scaleY: 1 - 0.025 * u,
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
          scaleX: 1 - 0.03 * vanish,
          scaleY: 1 + 0.03 * vanish,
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
          scaleX: 1 + 0.025 * (1 - land),
          scaleY: 1 - 0.025 * (1 - land),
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
          scaleX: 1 + 0.025 * bow,
          scaleY: 1 - 0.025 * bow,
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
          scaleX: 1 - 0.025 * surge,
          scaleY: 1 + 0.03 * surge,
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
        scaleX: 1 - 0.015 * roarPeak,
        scaleY: 1 + 0.025 * roarPeak + 0.01 * rhythm,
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
          scaleX: 1 + 0.025 * plant,
          scaleY: 1 - 0.025 * plant,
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
        scaleX: 1 + 0.02 * thud - 0.01 * breath,
        scaleY: 1 - 0.02 * thud + 0.01 * breath,
        skewX: 0,
        rotate: 0,
        vfxIntensity: 0.75 + 0.25 * thud,
        hideGroundShadowFactor: 1,
      };
    }

    case 'volt': {
      // Windup crouch into electric surge hop and triumphant raised-fist stance
      if (f < 10) {
        const u = smoothstep(0, 10, f);
        return {
          emoteId,
          sheet: 'idle',
          frameIndex: 1,
          offsetX: 0,
          offsetY: 5 * u,
          scaleX: 1 + 0.025 * u,
          scaleY: 1 - 0.025 * u,
          skewX: 0.03 * u,
          rotate: 0,
          vfxIntensity: 0.4 + 0.35 * u,
          hideGroundShadowFactor: 1,
        };
      }
      if (f < 22) {
        const u = (f - 10) / 12;
        const hop = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 3,
          offsetX: 2 * hop,
          offsetY: -15 * hop,
          scaleX: 1 - 0.025 * hop,
          scaleY: 1 + 0.03 * hop,
          skewX: -0.04 * hop,
          rotate: -0.02 * hop,
          vfxIntensity: 0.75 + 0.25 * hop,
          hideGroundShadowFactor: clamp(1 - hop * 0.22, 0.76, 1),
        };
      }
      const settle = clamp(1 - (f - 22) / 10, 0, 1);
      const loopCycle = (f - 22) % 44;
      const pump = loopCycle < 12 ? Math.sin((loopCycle / 12) * Math.PI) : 0;
      const breath = Math.sin((f - 22) * 0.13);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 4 * settle - 4 * pump,
        scaleX: 1 + 0.025 * settle - 0.015 * pump,
        scaleY: 1 - 0.025 * settle + 0.02 * pump + 0.01 * breath,
        skewX: -0.025 * pump,
        rotate: 0,
        vfxIntensity: 0.68 + 0.32 * Math.max(settle, pump),
        hideGroundShadowFactor: 1,
      };
    }

    case 'hana': {
      // Graceful naginata lift into frost crystal flourish and poised lotus stance
      if (f < 14) {
        const u = (f - 0) / 14;
        const lift = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 3 * lift,
          offsetY: -14 * lift,
          scaleX: 1 - 0.025 * lift,
          scaleY: 1 + 0.03 * lift,
          skewX: -0.05 * lift,
          rotate: -0.03 * lift,
          vfxIntensity: 0.5 + 0.35 * lift,
          hideGroundShadowFactor: clamp(1 - lift * 0.2, 0.78, 1),
        };
      }
      if (f < 28) {
        const u = (f - 14) / 14;
        const flourish = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 3,
          offsetX: -2 * flourish,
          offsetY: 2 * flourish,
          scaleX: 1 + 0.03 * flourish,
          scaleY: 1 - 0.03 * flourish,
          skewX: 0.04 * flourish,
          rotate: -0.025 * flourish,
          vfxIntensity: 0.65 + 0.35 * smoothstep(0.45, 1, u),
          hideGroundShadowFactor: 1,
        };
      }
      const poiseSnap = clamp(1 - (f - 28) / 9, 0, 1);
      const sway = Math.sin((f - 28) * 0.085);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 2 * poiseSnap,
        scaleX: 1 + 0.02 * poiseSnap,
        scaleY: 1 - 0.02 * poiseSnap + 0.014 * sway,
        skewX: 0.018 * sway,
        rotate: -0.012 * sway,
        vfxIntensity: 0.6 + 0.4 * poiseSnap,
        hideGroundShadowFactor: 1,
      };
    }

    case 'rexx': {
      // Flaming overhead katana flourish into decisive draw-sheathe and ronin stance
      if (f < 14) {
        const u = (f - 0) / 14;
        const swing = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'specials',
          frameIndex: 1,
          offsetX: 5 * swing,
          offsetY: -10 * swing,
          scaleX: 1 - 0.025 * swing,
          scaleY: 1 + 0.03 * swing,
          skewX: -0.06 * swing,
          rotate: -0.03 * swing,
          vfxIntensity: 0.55 + 0.35 * swing,
          hideGroundShadowFactor: clamp(1 - swing * 0.16, 0.82, 1),
        };
      }
      if (f < 26) {
        const u = (f - 14) / 12;
        const slash = Math.sin(u * Math.PI);
        return {
          emoteId,
          sheet: 'attacks',
          frameIndex: 3,
          offsetX: 6 * (1 - u),
          offsetY: 2 * slash,
          scaleX: 1 + 0.025 * slash,
          scaleY: 1 - 0.025 * slash,
          skewX: -0.07 * (1 - u),
          rotate: 0.02 * slash,
          vfxIntensity: 0.7 + 0.3 * smoothstep(0.5, 1, u),
          hideGroundShadowFactor: 1,
        };
      }
      const click = clamp(1 - (f - 26) / 8, 0, 1);
      const breath = Math.sin((f - 26) * 0.1);
      return {
        emoteId,
        sheet: 'reactions',
        frameIndex: 3,
        offsetX: 0,
        offsetY: 3 * click,
        scaleX: 1 + 0.02 * click,
        scaleY: 1 - 0.02 * click + 0.01 * breath,
        skewX: -0.018 * breath,
        rotate: 0,
        vfxIntensity: 0.65 + 0.35 * click,
        hideGroundShadowFactor: 1,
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

function drawFeatheredPlasmaPlume(
  ctx: CanvasRenderingContext2D,
  height: number,
  halfWidth: number,
  time: number,
  intensity: number,
  coreRgba: string,
  midRgba: string,
  outerRgba: string,
  tongueColorA: string,
  tongueColorB: string,
  tongueCount: number,
): void {
  if (height <= 4 || halfWidth <= 4 || intensity <= 0.01) return;

  // 1. Soft radial-masked elliptical plasma halo (dissolves cleanly in all directions, zero box edges)
  ctx.save();
  const haloCenterY = -height * 0.48;
  const rx = halfWidth * 1.18;
  const ry = height * 0.56;
  ctx.translate(0, haloCenterY);
  ctx.scale(1, ry / Math.max(1, rx));
  const radial = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  radial.addColorStop(0, coreRgba);
  radial.addColorStop(0.52, midRgba);
  radial.addColorStop(1, outerRgba);
  ctx.globalAlpha = clamp(intensity, 0, 1);
  ctx.fillStyle = radial;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Layered tapered plasma/flame tongues tapering to organic peaks around the silhouette
  const plumeGrad = ctx.createLinearGradient(0, -14, 0, -height);
  plumeGrad.addColorStop(0, outerRgba);
  plumeGrad.addColorStop(0.22, midRgba);
  plumeGrad.addColorStop(0.65, coreRgba);
  plumeGrad.addColorStop(1, outerRgba);

  ctx.save();
  ctx.fillStyle = plumeGrad;
  for (let i = 0; i < tongueCount; i++) {
    const u = tongueCount > 1 ? i / (tongueCount - 1) - 0.5 : 0;
    const baseX = u * halfWidth * 1.12;
    const sway = Math.sin(time * 1.45 + i * 1.55) * 9;
    const tipY = -height * (0.72 + (1 - Math.abs(u) * 1.2) * 0.28 + Math.sin(time * 1.8 + i) * 0.05);
    const w = halfWidth * (0.28 - Math.abs(u) * 0.08);
    ctx.globalAlpha = clamp((0.52 + (1 - Math.abs(u)) * 0.28) * intensity, 0, 1);
    ctx.beginPath();
    ctx.moveTo(baseX, -10);
    ctx.lineTo(baseX - w, tipY * 0.42);
    ctx.lineTo(baseX + sway, tipY);
    ctx.lineTo(baseX + w, tipY * 0.42);
    ctx.closePath();
    ctx.fill();

    // Inner bright core ribbon on central tongues
    if (Math.abs(u) <= 0.34) {
      ctx.fillStyle = i % 2 === 0 ? tongueColorA : tongueColorB;
      ctx.globalAlpha = clamp(0.22 * intensity, 0, 1);
      ctx.beginPath();
      ctx.moveTo(baseX, -16);
      ctx.lineTo(baseX - w * 0.45, tipY * 0.46);
      ctx.lineTo(baseX + sway * 0.85, tipY * 0.88);
      ctx.lineTo(baseX + w * 0.45, tipY * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = plumeGrad;
    }
  }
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
      // Blazing fist-pump feathered flame plume + rising embers
      if (layer === 'back') {
        const burst = f >= 18 && f <= 40 ? Math.sin(((f - 18) / 22) * Math.PI) : 0;
        const pillarH = 148 + burst * 54 + Math.sin(t * 1.9) * 14;
        drawFeatheredPlasmaPlume(
          ctx,
          pillarH,
          44 + burst * 16,
          t,
          Math.max(0.55, intensity),
          'rgba(255, 178, 36, 0.36)',
          'rgba(255, 92, 24, 0.24)',
          'rgba(255, 240, 120, 0)',
          '#ffd54f',
          '#ff6a00',
          5,
        );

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

    case 'volt': {
      // Back feathered cyan/green Tesla plasma cones + front crackling electric sparks orbiting raised fist
      if (layer === 'back') {
        const surge = f >= 14 && f <= 38 ? Math.sin(((f - 14) / 24) * Math.PI) : 0;
        const pillarH = 154 + surge * 52 + Math.sin(t * 2.1) * 12;
        drawFeatheredPlasmaPlume(
          ctx,
          pillarH,
          44 + surge * 14,
          t,
          Math.max(0.55, intensity),
          'rgba(0, 245, 212, 0.34)',
          'rgba(57, 255, 20, 0.20)',
          'rgba(165, 243, 252, 0)',
          '#00f5d4',
          '#39ff14',
          5,
        );

        // Twin vertical jagged Tesla arc bolts flanking VOLT
        const seed = Math.floor(f / 3);
        for (let side = -1; side <= 1; side += 2) {
          ctx.globalAlpha = (0.55 + 0.35 * Math.abs(Math.sin(t * 2 + side))) * intensity;
          ctx.strokeStyle = side < 0 ? '#00f5d4' : '#39ff14';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(side * 34, -4);
          ctx.lineTo(side * (28 + ((seed + side) % 3) * 6), -48);
          ctx.lineTo(side * (40 - (seed % 2) * 8), -96);
          ctx.lineTo(side * 30, -148);
          ctx.stroke();
        }

        // Ground voltaic shock ring
        if (f >= 16) {
          const ringAge = (f - 16) % 54;
          const prog = clamp(ringAge / 26, 0, 1);
          if (prog < 1) {
            ctx.globalAlpha = (1 - prog) * 0.72;
            ctx.strokeStyle = '#00f5d4';
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.ellipse(0, -6, 26 + prog * 74, 8 + prog * 14, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else {
        // Front: crackling electric star & orbiting sparks around raised fist
        const fistPulse = f >= 18 ? 0.58 + 0.42 * Math.abs(Math.sin((f - 18) * 0.2)) : 0;
        const fy = -156 + sample.offsetY;
        if (fistPulse > 0.05) {
          drawPixelStar(ctx, 16, fy, 28 * fistPulse, 24 * fistPulse, '#00f5d4', 0.85 * fistPulse);
          drawPixelStar(ctx, 16, fy, 14 * fistPulse, 14 * fistPulse, '#ffffff', 0.92 * fistPulse);
        }
        for (let i = 0; i < 6; i++) {
          const ang = t * 1.4 + (i * Math.PI * 2) / 6;
          const sx = 14 + Math.cos(ang) * (24 + (i % 2) * 10);
          const sy = fy + 10 + Math.sin(ang) * 14;
          ctx.globalAlpha = 0.82 * intensity;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#00f5d4' : '#39ff14';
          ctx.fillRect(Math.round(sx - 2), Math.round(sy - 2), 4, 4);
        }
      }
      break;
    }

    case 'hana': {
      // Back feathered aurora plasma veil + pale-blue frost lotus ring beneath feet + front drifting ice petals
      if (layer === 'back') {
        const veilH = 166 + Math.sin(t * 1.1) * 10;
        drawFeatheredPlasmaPlume(
          ctx,
          veilH,
          48,
          t,
          Math.max(0.55, intensity),
          'rgba(125, 211, 252, 0.30)',
          'rgba(192, 132, 252, 0.20)',
          'rgba(224, 242, 254, 0)',
          '#7dd3fc',
          '#c084fc',
          5,
        );

        // Rotating pale-blue frost lotus seal beneath feet
        ctx.save();
        ctx.translate(0, -4);
        ctx.scale(1, 0.3);
        ctx.rotate(t * 0.28);
        ctx.globalAlpha = 0.65 * intensity;
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 56, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = i % 2 === 0 ? 52 : 28;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else {
        // Front: drifting 4-point frost crystals & spear-tip diamond glint
        const glint = f >= 24 && f <= 48 ? Math.sin(((f - 24) / 24) * Math.PI) : 0.35 + 0.25 * Math.sin(t * 1.2);
        drawPixelStar(ctx, 22, -138 + sample.offsetY, 26 * glint, 26 * glint, '#7dd3fc', 0.85 * glint);
        drawPixelStar(ctx, 22, -138 + sample.offsetY, 12 * glint, 12 * glint, '#ffffff', 0.92 * glint);

        for (let i = 0; i < 7; i++) {
          const prog = ((f * 1.6 + i * 13) % 78) / 78;
          const cx = -42 + i * 14 + Math.sin(t + i * 1.4) * 12;
          const cy = -164 + prog * 150;
          const sz = 4 + (i % 3) * 2;
          drawPixelStar(
            ctx,
            cx,
            cy,
            sz,
            sz,
            i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#7dd3fc' : '#c084fc',
            Math.sin(prog * Math.PI) * 0.85,
          );
        }
      }
      break;
    }

    case 'rexx': {
      // Back blazing solar halo + rising ember stream + front warm golden-vermilion sword glint
      if (layer === 'back') {
        const flare = f >= 18 && f <= 42 ? Math.sin(((f - 18) / 24) * Math.PI) : 0;
        const haloR = 58 + flare * 24 + Math.sin(t * 1.5) * 5;
        const grad = ctx.createRadialGradient(0, -96, 8, 0, -96, haloR);
        grad.addColorStop(0, 'rgba(255, 213, 79, 0.38)');
        grad.addColorStop(0.55, 'rgba(255, 87, 34, 0.24)');
        grad.addColorStop(1, 'rgba(255, 87, 34, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, -96, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp solar ring behind REXX
        ctx.globalAlpha = (0.45 + 0.35 * flare) * intensity;
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -96, 46 + flare * 16, 0, Math.PI * 2);
        ctx.stroke();

        // Rising solar embers
        for (let i = 0; i < 6; i++) {
          const prog = ((f * 2.3 + i * 15) % 68) / 68;
          const ex = Math.sin(i * 1.9 + t) * 38;
          const ey = -12 - prog * 152;
          ctx.globalAlpha = (1 - prog) * 0.78 * intensity;
          ctx.fillStyle = i % 2 === 0 ? '#ff5722' : '#ffd54f';
          ctx.fillRect(Math.round(ex - 2), Math.round(ey - 2), 4, 5);
        }
      } else {
        // Front: golden-vermilion katana cross-glint streak + hot spark trail
        const mainGlint = f >= 22 && f <= 44 ? Math.sin(((f - 22) / 22) * Math.PI) : 0;
        const loopGlint = f > 44 && (f - 44) % 68 < 18 ? Math.sin((((f - 44) % 68) / 18) * Math.PI) * 0.72 : 0;
        const g = Math.max(mainGlint, loopGlint);
        if (g > 0.02) {
          const gx = 18;
          const gy = -110 + sample.offsetY;
          drawPixelStar(ctx, gx, gy, 56 * g, 15 * g, '#ff5722', 0.85 * g);
          drawPixelStar(ctx, gx, gy, 22 * g, 38 * g, '#ffd54f', 0.75 * g);
          drawPixelStar(ctx, gx, gy, 26 * g, 9 * g, '#ffffff', 0.95 * g);
        }
        for (let i = 0; i < 6; i++) {
          const prog = ((f * 2.1 + i * 11) % 60) / 60;
          const sx = 36 - prog * 78;
          const sy = -132 + i * 18 + Math.sin(t + i) * 5;
          ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.72;
          ctx.fillStyle = i % 2 === 0 ? '#ffd54f' : '#ff5722';
          ctx.fillRect(Math.round(sx), Math.round(sy), 12, 3);
        }
      }
      break;
    }

  }

  ctx.restore();
}
