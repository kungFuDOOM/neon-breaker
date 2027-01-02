import { FIGHTERS, ROSTER_ORDER } from '../engine/fighters';
import type { MoveId } from '../engine/types';

export interface TrainingViewport {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly safeAreaBottom?: number;
  readonly safeAreaX?: number;
  readonly touchActive: boolean;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const TRAINING_LAYOUT_VIEWPORTS: readonly TrainingViewport[] = [
  { label: 'phone-landscape-844', width: 844, height: 390, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'phone-landscape-844-ios', width: 844, height: 390, safeAreaBottom: 21, safeAreaX: 47, touchActive: true },
  { label: 'phone-landscape-932', width: 932, height: 430, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'phone-landscape-932-ios', width: 932, height: 430, safeAreaBottom: 21, safeAreaX: 47, touchActive: true },
  { label: 'phone-landscape-1024-touch', width: 1024, height: 471, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'phone-landscape-1024-kb', width: 1024, height: 471, safeAreaBottom: 0, safeAreaX: 0, touchActive: false },
  { label: 'phone-portrait-375', width: 375, height: 667, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'phone-portrait-390', width: 390, height: 844, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'phone-portrait-430', width: 430, height: 932, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'tablet-landscape-1024-touch', width: 1024, height: 768, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'desktop-1280', width: 1280, height: 720, safeAreaBottom: 0, safeAreaX: 0, touchActive: false },
  { label: 'desktop-1280-touch', width: 1280, height: 720, safeAreaBottom: 0, safeAreaX: 0, touchActive: true },
  { label: 'desktop-1920', width: 1920, height: 1080, safeAreaBottom: 0, safeAreaX: 0, touchActive: false },
];

/** Conservative display-font character width multiplier matching Impact / Arial Narrow fallbacks. */
const DISPLAY_EM_WIDTH = 0.64;

export function estimateMoveNameWidth(name: string, fontPx: number, letterSpacingEm = 0.04): number {
  if (!name) return 0;
  return name.length * fontPx * (DISPLAY_EM_WIDTH + letterSpacingEm);
}

export function allRosterMoveNames(): string[] {
  const names = new Set<string>();
  for (const fighterId of ROSTER_ORDER) {
    const def = FIGHTERS[fighterId];
    for (const moveId of Object.keys(def.moves) as MoveId[]) {
      names.add(def.moves[moveId].displayName);
    }
  }
  return Array.from(names);
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export type TrainingViewportClass = 'landscape-phone' | 'portrait-phone' | 'desktop';

export function classifyTrainingViewport(vp: Pick<TrainingViewport, 'width' | 'height'>): TrainingViewportClass {
  if (vp.height > vp.width && vp.width <= 900) return 'portrait-phone';
  if (vp.height <= 500) return 'landscape-phone';
  return 'desktop';
}

export interface TrainingFrameDataLayoutMetrics {
  readonly kind: TrainingViewportClass;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly frameDataRect: Rect;
  readonly p1MeterRect: Rect;
  readonly p2MeterRect: Rect;
  readonly hitboxLegendRect: Rect;
  readonly stickHintRect: Rect | null;
  readonly touchDiamondRect: Rect | null;
  readonly sidePanelsBottomY: number | null;
  readonly moveNameFontPx: number;
  readonly moveNameLetterSpacingEm: number;
  readonly moveNameMaxWidth: number;
}

/**
 * Mirrors the CSS geometry for .training-frame-data, .hud-bottom super meters,
 * the canvas hitbox legend, and touch controls across phone landscape, portrait,
 * and desktop viewports.
 */
export function computeTrainingFrameDataLayout(
  vp: TrainingViewport,
  opts: { hitboxLegend?: boolean } = {},
): TrainingFrameDataLayoutMetrics {
  const kind = classifyTrainingViewport(vp);
  const sab = vp.safeAreaBottom ?? 0;
  const sax = vp.safeAreaX ?? 0;
  const showHitboxLegend = Boolean(opts.hitboxLegend);

  const stageWidth = vp.width;
  const stageHeight = kind === 'portrait-phone' ? Math.round((vp.width * 9) / 16) : vp.height;

  // Hitbox legend rendered on canvas at y = STAGE_HEIGHT - 28 .. STAGE_HEIGHT - 8, width = 248 (in 540h units)
  const canvasScale = stageHeight / 540;
  const hbW = 248 * canvasScale;
  const hitboxLegendRect: Rect = {
    left: (stageWidth - hbW) / 2,
    right: (stageWidth + hbW) / 2,
    top: stageHeight - 28 * canvasScale,
    bottom: stageHeight - 8 * canvasScale,
  };

  if (kind === 'landscape-phone') {
    const hudPadBottom = Math.max(4, sab);
    const meterH = 34; // WebKit upper bound (Chromium ~31px)
    const meterBottomFromStage = hudPadBottom + 2;
    const meterW = 148;
    const meterGap = vp.touchActive ? clamp(vp.width * 0.036, 18, 44) : 24;
    const metersTotalW = meterW * 2 + meterGap;
    const metersLeft = (stageWidth - metersTotalW) / 2;

    const p1MeterRect: Rect = {
      left: metersLeft,
      right: metersLeft + meterW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };
    const p2MeterRect: Rect = {
      left: metersLeft + meterW + meterGap,
      right: metersLeft + metersTotalW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };

    const stickLeft = Math.max(8, sax) + 10;
    const stickHintRect: Rect | null = vp.touchActive
      ? {
          left: stickLeft,
          right: stickLeft + 74,
          top: stageHeight - Math.max(6, sab) - 12 - 74,
          bottom: stageHeight - Math.max(6, sab) - 12,
        }
      : null;

    const diamondRight = stageWidth - Math.max(12, sax);
    const diamondBottom = stageHeight - (16 + sab);
    const touchDiamondRect: Rect | null = vp.touchActive
      ? {
          left: diamondRight - 164,
          right: diamondRight,
          top: diamondBottom - 164,
          bottom: diamondBottom,
        }
      : null;

    const fdBottomFromStage = hudPadBottom + 42;
    const fdHeight = 29; // WebKit upper bound (Chromium ~26px)
    const fdMaxW = vp.touchActive
      ? Math.min(520, stageWidth - 2 * (172 + Math.max(12, sax)))
      : Math.min(520, stageWidth - 220);
    const fdWidth = Math.min(fdMaxW, 444);
    const frameDataRect: Rect = {
      left: (stageWidth - fdWidth) / 2,
      right: (stageWidth + fdWidth) / 2,
      top: stageHeight - fdBottomFromStage - fdHeight,
      bottom: stageHeight - fdBottomFromStage,
    };

    return {
      kind,
      stageWidth,
      stageHeight,
      frameDataRect,
      p1MeterRect,
      p2MeterRect,
      hitboxLegendRect,
      stickHintRect,
      touchDiamondRect,
      sidePanelsBottomY: null,
      moveNameFontPx: 9.5,
      moveNameLetterSpacingEm: 0.04,
      moveNameMaxWidth: 170,
    };
  }

  if (kind === 'portrait-phone') {
    const hudPadX = 6;
    const meterBottomFromStage = 5;
    const meterH = 28;
    const meterW = Math.min(155, stageWidth * 0.4);
    const p1MeterRect: Rect = {
      left: hudPadX,
      right: hudPadX + meterW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };
    const p2MeterRect: Rect = {
      left: stageWidth - hudPadX - meterW,
      right: stageWidth - hudPadX,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };

    const fdBottomFromStage = 34;
    const fdHeight = 38; // WebKit upper bound for 2-row compact portrait layout
    const fdWidth = Math.min(340, stageWidth - 12);
    const frameDataRect: Rect = {
      left: (stageWidth - fdWidth) / 2,
      right: (stageWidth + fdWidth) / 2,
      top: stageHeight - fdBottomFromStage - fdHeight,
      bottom: stageHeight - fdBottomFromStage,
    };

    // Portrait input tape & trials panel: top: 102px; max-height: calc(100% - 178px)
    const sidePanelsBottomY = 102 + Math.max(0, stageHeight - 178);

    return {
      kind,
      stageWidth,
      stageHeight,
      frameDataRect,
      p1MeterRect,
      p2MeterRect,
      hitboxLegendRect,
      // On portrait phone, touch controls live in the dedicated deck below #stage-frame.
      stickHintRect: null,
      touchDiamondRect: null,
      sidePanelsBottomY,
      moveNameFontPx: 9,
      moveNameLetterSpacingEm: 0.04,
      moveNameMaxWidth: fdWidth - 58,
    };
  }

  // Desktop & tall tablet viewports (height > 500)
  const hudPadBottom = Math.max(clamp(vp.height * 0.013, 6, 14), sab);
  const hudPadX = Math.max(clamp(vp.width * 0.018, 10, 22), sax);
  const meterH = 50; // WebKit upper bound (Chromium ~46px)
  const meterBottomFromStage = hudPadBottom + 2;

  let p1MeterRect: Rect;
  let p2MeterRect: Rect;
  let stickHintRect: Rect | null = null;
  let touchDiamondRect: Rect | null = null;
  let fdBottomFromStage: number;
  let fdMaxW: number;

  if (vp.touchActive) {
    const meterW = clamp(vp.width * 0.19, 128, 195);
    const meterGap = clamp(vp.width * 0.036, 18, 44);
    const metersTotalW = meterW * 2 + meterGap;
    const metersLeft = (stageWidth - metersTotalW) / 2;

    p1MeterRect = {
      left: metersLeft,
      right: metersLeft + meterW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };
    p2MeterRect = {
      left: metersLeft + meterW + meterGap,
      right: metersLeft + metersTotalW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };

    const stickLeft = Math.max(8, sax) + 14;
    stickHintRect = {
      left: stickLeft,
      right: stickLeft + 86,
      top: stageHeight - Math.max(6, sab) - 20 - 86,
      bottom: stageHeight - Math.max(6, sab) - 20,
    };

    const diamondRight = stageWidth - Math.max(12, sax);
    const diamondBottom = stageHeight - (16 + sab);
    touchDiamondRect = {
      left: diamondRight - 172,
      right: diamondRight,
      top: diamondBottom - 172,
      bottom: diamondBottom,
    };

    fdBottomFromStage = hudPadBottom + 56;
    fdMaxW = Math.min(600, stageWidth - 2 * (184 + Math.max(12, sax)));
  } else {
    const meterW = clamp(stageWidth * 0.26, 145, 275);
    p1MeterRect = {
      left: hudPadX,
      right: hudPadX + meterW,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };
    p2MeterRect = {
      left: stageWidth - hudPadX - meterW,
      right: stageWidth - hudPadX,
      top: stageHeight - meterBottomFromStage - meterH,
      bottom: stageHeight - meterBottomFromStage,
    };

    fdBottomFromStage = showHitboxLegend
      ? clamp(stageHeight * 0.062, 38, 62) + sab
      : Math.max(clamp(stageHeight * 0.015, 8, 14), sab);
    fdMaxW = Math.min(640, stageWidth - 2 * meterW - 56);
  }

  const fdHeight = 43; // WebKit upper bound (Chromium ~38px)
  const fdWidth = Math.min(fdMaxW, 582);
  const frameDataRect: Rect = {
    left: (stageWidth - fdWidth) / 2,
    right: (stageWidth + fdWidth) / 2,
    top: stageHeight - fdBottomFromStage - fdHeight,
    bottom: stageHeight - fdBottomFromStage,
  };

  return {
    kind,
    stageWidth,
    stageHeight,
    frameDataRect,
    p1MeterRect,
    p2MeterRect,
    hitboxLegendRect,
    stickHintRect,
    touchDiamondRect,
    sidePanelsBottomY: null,
    moveNameFontPx: 12.5,
    moveNameLetterSpacingEm: 0.06,
    moveNameMaxWidth: 220,
  };
}
