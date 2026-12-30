import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getFootAnchorOffsetY } from './animPolish';
import { createGameState } from './combat';
import { getChainStyle, readChainLink } from './comboChain';
import { ROSTER_ORDER, getFighterDef } from './fighters';
import { PALETTE_ORDER } from './palettes';
import { ArcadeRenderer } from './renderer';
import { getSpriteBodyScale, SPRITE_ANCHOR_ROW, SPRITE_SOLE_EDGE } from './spriteScale';
import measurementsJson from './spriteScaleMeasurements.json';
import { getSuperChoreography } from './superAnim';
import { getThrowChoreography } from './throwAnim';
import type { FighterId, FighterState, MoveId, SpriteSheetKey } from './types';
import { getGroundedKnockdownFrameIndex } from './victoryEmote';

const FRAME_SIZE = 128;
const SPRITE_SCALE = 3;
const SPRITE_DRAW_SIZE = FRAME_SIZE * SPRITE_SCALE; // 384
const STRIPS: readonly SpriteSheetKey[] = ['idle', 'walk', 'attacks', 'specials', 'reactions'];
const ALL_SHEETS: readonly SpriteSheetKey[] = [...STRIPS, 'portrait'];

interface FrameMeasurement {
  rawBodyScale: number;
  rawHeadScale: number;
  rawTorsoScale: number;
  rawTop: number;
  rawBottom: number;
  method: string;
}

interface MeasurementFixture {
  version: number;
  sheetSha256Prefix: Record<FighterId, Record<string, string>>;
  fighters: Record<FighterId, Record<string, FrameMeasurement>>;
}

const MEASUREMENTS = measurementsJson as unknown as MeasurementFixture;

interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

interface SpriteDrawCapture {
  fighterId: FighterId;
  sheet: SpriteSheetKey;
  frameIndex: number;
  mat: Mat2D;
  scaleX: number;
  scaleY: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  screenX: number;
  soleY: number;
  alpha: number;
  composite: string;
}

interface TaggedImage {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  __fighterId?: FighterId;
  __sheet?: SpriteSheetKey;
  __lastFrameIndex?: number;
}

function createTrackingCanvas(width = 960, height = 540, captures: SpriteDrawCapture[] = []) {
  let mat: Mat2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack: Array<{ mat: Mat2D; alpha: number; composite: string }> = [];
  let alpha = 1;
  let composite = 'source-over';
  const noop = () => {};
  const grad = () => ({ addColorStop: noop });

  const canvas: TaggedImage & {
    getContext: () => CanvasRenderingContext2D;
    toDataURL: () => string;
  } = {
    width,
    height,
    naturalWidth: width,
    naturalHeight: height,
    getContext: () => ctx as unknown as CanvasRenderingContext2D,
    toDataURL: () => '',
  };

  const ctx = {
    get globalAlpha() {
      return alpha;
    },
    set globalAlpha(v: number) {
      alpha = v;
    },
    get globalCompositeOperation() {
      return composite;
    },
    set globalCompositeOperation(v: string) {
      composite = v;
    },
    imageSmoothingEnabled: false,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {
      stack.push({ mat: { ...mat }, alpha, composite });
    },
    restore() {
      const top = stack.pop();
      if (top) {
        mat = top.mat;
        alpha = top.alpha;
        composite = top.composite;
      }
    },
    translate(x: number, y: number) {
      mat = mulMat(mat, { a: 1, b: 0, c: 0, d: 1, e: x, f: y });
    },
    scale(x: number, y: number) {
      mat = mulMat(mat, { a: x, b: 0, c: 0, d: y, e: 0, f: 0 });
    },
    rotate(rad: number) {
      const co = Math.cos(rad);
      const si = Math.sin(rad);
      mat = mulMat(mat, { a: co, b: si, c: -si, d: co, e: 0, f: 0 });
    },
    transform(a: number, b: number, c: number, d: number, e: number, f: number) {
      mat = mulMat(mat, { a, b, c, d, e, f });
    },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
      mat = { a, b, c, d, e, f };
    },
    drawImage(
      img: TaggedImage | null,
      sx: number,
      sy?: number,
      sw?: number,
      sh?: number,
      dx?: number,
      dy?: number,
      dw?: number,
      dh?: number,
    ) {
      if (!img) return;
      // Propagate sheet metadata across offscreen canvases (applyPalette & tintCanvas)
      if (img.__fighterId && img.__sheet) {
        if (dx === undefined || (sw === FRAME_SIZE && sh === FRAME_SIZE && dw === FRAME_SIZE && dh === FRAME_SIZE)) {
          canvas.__fighterId = img.__fighterId;
          canvas.__sheet = img.__sheet;
          canvas.__lastFrameIndex =
            sw === FRAME_SIZE && dw === FRAME_SIZE ? Math.round(sx / FRAME_SIZE) : img.__lastFrameIndex;
        }
      }

      if (dw === undefined || dh === undefined || dx === undefined || dy === undefined) return;
      if (!img.__fighterId || !img.__sheet) return;
      if (composite !== 'source-over') return;
      const scaleX = Math.hypot(mat.a, mat.b);
      // Perpendicular vertical scale (invariant to rotation and horizontal skewX)
      const scaleY = scaleX > 1e-6 ? Math.abs(mat.a * mat.d - mat.b * mat.c) / scaleX : Math.hypot(mat.c, mat.d);
      // Exclude vertically squashed floor reflections (~0.42x vertical scale)
      if (scaleY < 0.65) return;
      const frameIndex =
        img.width === FRAME_SIZE && img.__lastFrameIndex !== undefined
          ? img.__lastFrameIndex
          : Math.round(sx / FRAME_SIZE);
      const soleLocalY = dy + (SPRITE_SOLE_EDGE / FRAME_SIZE) * dh;
      const soleY = mat.d * soleLocalY + mat.f;

      captures.push({
        fighterId: img.__fighterId,
        sheet: img.__sheet,
        frameIndex,
        mat: { ...mat },
        scaleX,
        scaleY,
        dx,
        dy,
        dw,
        dh,
        screenX: mat.e,
        soleY,
        alpha,
        composite,
      });
    },
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    rect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    setLineDash: noop,
    strokeText: noop,
    fillText: noop,
    measureText: () => ({ width: 40 }),
    createLinearGradient: grad,
    createRadialGradient: grad,
    getImageData: (_x: number, _y: number, iw: number, ih: number) => ({
      data: new Uint8ClampedArray(iw * ih * 4),
      width: iw,
      height: ih,
    }),
    putImageData: noop,
  };

  return { canvas, ctx };
}

const origWindow = globalThis.window;
const origDocument = globalThis.document;

function createRendererHarness() {
  const captures: SpriteDrawCapture[] = [];
  (globalThis as unknown as { window: unknown }).window = {
    matchMedia: () => ({ matches: false }),
    devicePixelRatio: 1,
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => {
      if (tag === 'canvas') return createTrackingCanvas(FRAME_SIZE, FRAME_SIZE, []).canvas;
      return {};
    },
  };

  const main = createTrackingCanvas(960, 540, captures);
  const renderer = new ArcadeRenderer(main.canvas as unknown as HTMLCanvasElement);

  // Inject real sprite PNG dimensions so frame counts and applyPalette match shipped art
  const sheets = (renderer as unknown as { sheets: Record<FighterId, Record<SpriteSheetKey, TaggedImage | null>> })
    .sheets;
  for (const fid of ROSTER_ORDER) {
    for (const sh of ALL_SHEETS) {
      const buf = readFileSync(resolve('public/sprites', fid, `${sh}.png`));
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      sheets[fid][sh] = {
        width,
        height,
        naturalWidth: width,
        naturalHeight: height,
        __fighterId: fid,
        __sheet: sh,
      };
    }
  }

  // Lock camera zoom to 1.0x for deterministic scale measurement during renders
  const renderAndCaptureP1 = (state: ReturnType<typeof createGameState>): SpriteDrawCapture => {
    const internal = renderer as unknown as { camZoom: number; camCenterX: number; camCenterY: number };
    internal.camZoom = 1;
    internal.camCenterX = 480;
    internal.camCenterY = 270;
    captures.length = 0;
    renderer.render(state);
    const p1Id = state.fighters[0].fighterId;
    const camZoom = internal.camZoom;
    // Pick the main-body draw (384x384) belonging to P1 (placed on the left side vs P2 on the right)
    const p1Draws = captures.filter(
      (c) =>
        c.fighterId === p1Id &&
        c.dw === SPRITE_DRAW_SIZE &&
        c.dh === SPRITE_DRAW_SIZE &&
        c.screenX < 520,
    );
    expect(p1Draws.length, `expected main draw for ${p1Id} state=${state.fighters[0].state} move=${state.fighters[0].currentMove}`).toBeGreaterThanOrEqual(1);
    const draw = p1Draws[p1Draws.length - 1];
    return {
      ...draw,
      scaleX: draw.scaleX / camZoom,
      scaleY: draw.scaleY / camZoom,
    };
  };

  return { renderer, captures, renderAndCaptureP1 };
}

function isIntentionalHorizontalSpin(fighter: FighterState): boolean {
  if (fighter.state !== 'attack' || !fighter.currentMove) return false;
  const link = readChainLink(fighter);
  if (!link.isChained) return false;
  const style = getChainStyle(fighter.fighterId, fighter.currentMove, link.tier);
  return style === 'spinKick' || style === 'whirl' || style === 'reap';
}

function sampleMoveFrames(startup: number, active: number, totalFrames: number): number[] {
  const set = new Set<number>([
    0,
    Math.max(0, Math.floor(startup * 0.5)),
    Math.max(0, startup - 1),
    startup,
    Math.min(totalFrames - 1, startup + Math.floor(active * 0.5)),
    Math.min(totalFrames - 1, startup + active),
    Math.min(totalFrames - 1, Math.floor((startup + active + totalFrames) * 0.5)),
  ]);
  return Array.from(set).filter((f) => f >= 0 && f < totalFrames);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  (globalThis as unknown as { window: unknown }).window = origWindow;
  (globalThis as unknown as { document: unknown }).document = origDocument;
});

describe('sprite scale drift guard (all 10 fighters via real ArcadeRenderer)', () => {
  it('verifies independent anatomical measurement fixture matches every shipped PNG', () => {
    for (const fid of ROSTER_ORDER) {
      expect(MEASUREMENTS.fighters[fid], `${fid} fixture`).toBeDefined();
      for (const sh of STRIPS) {
        const png = readFileSync(resolve('public/sprites', fid, `${sh}.png`));
        const sha = createHash('sha256').update(png).digest('hex').slice(0, 16);
        expect(sha, `${fid}/${sh}.png changed without updating spriteScaleMeasurements.json`).toBe(
          MEASUREMENTS.sheetSha256Prefix[fid][sh],
        );
        const frameCount = png.readUInt32BE(16) / FRAME_SIZE;
        for (let i = 0; i < frameCount; i++) {
          const m = MEASUREMENTS.fighters[fid][`${sh}[${i}]`];
          expect(m, `${fid} ${sh}[${i}]`).toBeDefined();
          expect(m.rawBodyScale).toBeGreaterThan(0.65);
          expect(m.rawBodyScale).toBeLessThan(1.3);
          if (sh === 'idle') expect(m.rawBodyScale).toBe(1);
        }
      }
    }
  });

  it('keeps every fighter attack, special, EX, and super frame within +/-5% of idle across both facings', () => {
    const { renderer, renderAndCaptureP1 } = createRendererHarness();
    const internal = renderer as unknown as {
      superFlashRemaining: [number, number];
      syncSuperFlash: (s: ReturnType<typeof createGameState>) => void;
    };

    for (const fid of ROSTER_ORDER) {
      const def = getFighterDef(fid);
      const opponent: FighterId = fid === 'kael' ? 'yumi' : 'kael';

      for (const [mId, move] of Object.entries(def.moves) as Array<[MoveId, NonNullable<typeof def.moves.light>]>) {
        if (!move) continue;
        const frames =
          mId === 'super'
            ? Array.from({ length: Math.ceil(move.totalFrames / 3) }, (_, k) =>
                Math.min(move.totalFrames - 1, k * 3),
              )
            : sampleMoveFrames(move.startup, move.active, move.totalFrames);

        const chainVariants =
          move.category === 'normal' && mId !== 'light' && mId !== 'kick' ? [false, true] : [false];

        for (const chained of chainVariants) {
          for (const facing of [1, -1] as const) {
            const state = createGameState(fid, opponent);
            state.phase = 'fighting';
            const f0 = state.fighters[0];
            const f1 = state.fighters[1];
            f0.x = 280;
            f1.x = 760;
            f0.facing = facing;
            f0.state = 'attack';
            f0.currentMove = mId;
            f0.grounded = !mId.startsWith('air') && mId !== 'jumpAttack';
            if (chained) {
              f0.chainLink =
                mId === 'kick2' || mId === 'light2' || mId === 'airKick' || mId === 'forwardKick' ? 2 : 3;
            }
            if (mId === 'super') {
              internal.superFlashRemaining[0] = 0;
              state.superFlashFrames = 0;
              internal.syncSuperFlash(state);
            }

            for (const mf of frames) {
              f0.moveFrame = mf;
              f0.stateFrame = mf;
              if (mId === 'super') internal.syncSuperFlash(state);

              const draw = renderAndCaptureP1(state);
              const meas = MEASUREMENTS.fighters[fid][`${draw.sheet}[${draw.frameIndex}]`];
              expect(meas, `${fid} ${draw.sheet}[${draw.frameIndex}]`).toBeDefined();

              const effScaleY = meas.rawBodyScale * draw.scaleY;
              const effScaleX = meas.rawBodyScale * draw.scaleX;
              const label = `${fid} ${mId}${chained ? '(chain)' : ''} f=${mf} facing=${facing} (${draw.sheet}[${draw.frameIndex}] raw=${meas.rawBodyScale} mat=${draw.scaleX.toFixed(3)}x${draw.scaleY.toFixed(3)})`;

              // Vertical body scale must stay within +/-5% of idle on every attack/special/EX/super
              expect(effScaleY, `${label} effY=${effScaleY.toFixed(4)}`).toBeGreaterThanOrEqual(0.95);
              expect(effScaleY, `${label} effY=${effScaleY.toFixed(4)}`).toBeLessThanOrEqual(1.05);

              // Horizontal body scale must also stay within +/-5% except during intentional 180-deg spin turns
              const spinTurn = isIntentionalHorizontalSpin(f0);
              if (!spinTurn) {
                expect(effScaleX, `${label} effX=${effScaleX.toFixed(4)}`).toBeGreaterThanOrEqual(0.95);
                expect(effScaleX, `${label} effX=${effScaleX.toFixed(4)}`).toBeLessThanOrEqual(1.05);

                // Never uniformly shrink both axes below the sprite's calibrated body scale
                const baseBody = getSpriteBodyScale(fid, draw.sheet, draw.frameIndex);
                const uniformShrink = draw.scaleX < baseBody - 0.005 && draw.scaleY < baseBody - 0.005;
                expect(uniformShrink, `${label} uniform shrink`).toBe(false);
              }
            }
          }
        }
      }
    }
  });

  it('keeps idle, walk, crouch, jump, hit, block, and throws consistent and preserves low poses', () => {
    const { renderer, renderAndCaptureP1 } = createRendererHarness();
    const internal = renderer as unknown as {
      syncActiveThrow: (s: ReturnType<typeof createGameState>) => boolean;
      activeThrowAttackerIdx: number;
      activeThrowVictimIdx: number;
      throwSample: { active: boolean };
    };

    const nonAttackStates: Array<FighterState['state']> = [
      'idle',
      'walkForward',
      'walkBackward',
      'crouch',
      'jump',
      'blockStand',
      'blockCrouch',
      'parry',
      'hitstun',
      'wallBounce',
      'knockdown',
      'throwTech',
    ];

    for (const fid of ROSTER_ORDER) {
      const opponent: FighterId = fid === 'kael' ? 'yumi' : 'kael';

      // Measure idle rendered height for low-pose verification
      const idleState = createGameState(fid, opponent);
      idleState.phase = 'fighting';
      idleState.fighters[0].x = 280;
      idleState.fighters[1].x = 760;
      const idleDraw = renderAndCaptureP1(idleState);
      const idleMeas = MEASUREMENTS.fighters[fid][`idle[0]`];
      const idleRenderedHeight = (SPRITE_SOLE_EDGE - idleMeas.rawTop) * idleDraw.scaleY;

      for (const stName of nonAttackStates) {
        const state = createGameState(fid, opponent);
        state.phase = 'fighting';
        const f0 = state.fighters[0];
        f0.x = 280;
        state.fighters[1].x = 760;
        f0.state = stName;
        f0.grounded = stName !== 'jump';
        if (stName === 'blockStand' || stName === 'blockCrouch') f0.blockstunFrames = 10;
        if (stName === 'hitstun' || stName === 'wallBounce') {
          f0.hitstunFrames = 12;
          f0.flashTimer = 5;
        }

        const sampleFrames = stName === 'walkForward' || stName === 'walkBackward' ? [0, 6, 12, 18] : [0, 6];
        for (const sf of sampleFrames) {
          f0.stateFrame = sf;
          const draw = renderAndCaptureP1(state);
          const meas = MEASUREMENTS.fighters[fid][`${draw.sheet}[${draw.frameIndex}]`];
          const effY = meas.rawBodyScale * draw.scaleY;
          const effX = meas.rawBodyScale * draw.scaleX;
          const label = `${fid} ${stName} sf=${sf} (${draw.sheet}[${draw.frameIndex}])`;

          expect(effY, `${label} effY=${effY.toFixed(4)}`).toBeGreaterThanOrEqual(0.94);
          expect(effY, `${label} effY=${effY.toFixed(4)}`).toBeLessThanOrEqual(1.06);
          expect(effX, `${label} effX=${effX.toFixed(4)}`).toBeGreaterThanOrEqual(0.94);
          expect(effX, `${label} effX=${effX.toFixed(4)}`).toBeLessThanOrEqual(1.06);

          // Low poses stay clearly lower than standing idle while maintaining idle body scale
          if (stName === 'crouch' || stName === 'blockCrouch' || stName === 'knockdown') {
            const poseHeight = (SPRITE_SOLE_EDGE - meas.rawTop) * draw.scaleY;
            expect(poseHeight / idleRenderedHeight, `${label} stays low`).toBeLessThan(0.86);
          }
        }
      }

      // Verify sweep stays low at full body scale
      const sweepState = createGameState(fid, opponent);
      sweepState.phase = 'fighting';
      sweepState.fighters[0].x = 280;
      sweepState.fighters[1].x = 760;
      sweepState.fighters[0].state = 'attack';
      sweepState.fighters[0].currentMove = 'sweep';
      sweepState.fighters[0].moveFrame = getFighterDef(fid).moves.sweep.startup;
      const sweepDraw = renderAndCaptureP1(sweepState);
      const sweepMeas = MEASUREMENTS.fighters[fid][`${sweepDraw.sheet}[${sweepDraw.frameIndex}]`];
      expect(((SPRITE_SOLE_EDGE - sweepMeas.rawTop) * sweepDraw.scaleY) / idleRenderedHeight, `${fid} sweep low`).toBeLessThan(0.86);

      // Verify connected throw choreography (attacker and victim) keeps body scale within +/-5%
      const choreo = getThrowChoreography(fid);
      const throwState = createGameState(fid, opponent);
      throwState.phase = 'fighting';
      throwState.fighters[0].x = 280;
      throwState.fighters[1].x = 340;
      throwState.fighters[0].state = 'throwAttempt';
      throwState.fighters[0].throwGrabConnected = true;
      throwState.fighters[1].state = 'thrown';
      for (let mf = 0; mf < choreo.totalFrames; mf += 3) {
        throwState.fighters[0].moveFrame = mf;
        throwState.fighters[0].stateFrame = mf;
        throwState.fighters[1].stateFrame = mf;
        internal.syncActiveThrow(throwState);
        const atkDraw = renderAndCaptureP1(throwState);
        const atkMeas = MEASUREMENTS.fighters[fid][`${atkDraw.sheet}[${atkDraw.frameIndex}]`];
        const effY = atkMeas.rawBodyScale * atkDraw.scaleY;
        expect(effY, `${fid} throw attacker f=${mf}`).toBeGreaterThanOrEqual(0.95);
        expect(effY, `${fid} throw attacker f=${mf}`).toBeLessThanOrEqual(1.05);
      }
      internal.activeThrowAttackerIdx = -1;
      internal.activeThrowVictimIdx = -1;
      internal.throwSample.active = false;
    }
  });

  it('pins planted soles to GROUND_Y through actual renderer draws across attacks and reactions', () => {
    const { renderAndCaptureP1 } = createRendererHarness();

    for (const fid of ROSTER_ORDER) {
      const opponent: FighterId = fid === 'kael' ? 'yumi' : 'kael';
      const baseState = createGameState(fid, opponent);
      baseState.phase = 'fighting';
      baseState.fighters[0].x = 280;
      baseState.fighters[1].x = 760;
      const idleSoleY = renderAndCaptureP1(baseState).soleY;

      const plantedProbes: Array<{ label: string; setup: (f: FighterState) => void }> = [
        { label: 'light', setup: (f) => { f.state = 'attack'; f.currentMove = 'light'; f.moveFrame = 4; } },
        { label: 'heavy', setup: (f) => { f.state = 'attack'; f.currentMove = 'heavy'; f.moveFrame = 8; } },
        { label: 'special1', setup: (f) => { f.state = 'attack'; f.currentMove = 'special1'; f.moveFrame = 10; } },
        { label: 'blockStand', setup: (f) => { f.state = 'blockStand'; f.blockstunFrames = 0; } },
      ];

      for (const probe of plantedProbes) {
        const st = createGameState(fid, opponent);
        st.phase = 'fighting';
        st.fighters[0].x = 280;
        st.fighters[1].x = 760;
        probe.setup(st.fighters[0]);
        const draw = renderAndCaptureP1(st);
        const meas = MEASUREMENTS.fighters[fid][`${draw.sheet}[${draw.frameIndex}]`];
        if (meas.rawBottom === SPRITE_SOLE_EDGE) {
          const expectedDelta =
            getFootAnchorOffsetY(fid, draw.sheet, draw.frameIndex, true, false) -
            getFootAnchorOffsetY(fid, 'idle', 0, true, false);
          expect(Math.abs(draw.soleY - (idleSoleY + expectedDelta)), `${fid} ${probe.label} soleY`).toBeLessThan(1.5);
        }
      }

      // Grounded knockdown uses the expected knockdown frame index
      expect(getGroundedKnockdownFrameIndex(fid)).toBe(fid === 'nyx' || fid === 'kage' ? 3 : 2);
    }
  });

  it('draws all 5 mastery palettes at identical body scale in match and Character Select preview', () => {
    const { renderer, renderAndCaptureP1 } = createRendererHarness();

    for (const fid of ROSTER_ORDER) {
      const opponent: FighterId = fid === 'kael' ? 'yumi' : 'kael';
      const state = createGameState(fid, opponent);
      state.phase = 'fighting';
      state.fighters[0].x = 280;
      state.fighters[1].x = 760;
      state.fighters[0].state = 'attack';
      state.fighters[0].currentMove = 'heavy';
      state.fighters[0].moveFrame = getFighterDef(fid).moves.heavy.startup;

      let baseInMatch: { scaleX: number; scaleY: number; soleY: number } | null = null;
      let basePreview: { scaleX: number; scaleY: number } | null = null;

      for (const palette of PALETTE_ORDER) {
        renderer.setPalettes([palette, 'default'], [fid, opponent]);
        const matchDraw = renderAndCaptureP1(state);
        if (!baseInMatch) {
          baseInMatch = { scaleX: matchDraw.scaleX, scaleY: matchDraw.scaleY, soleY: matchDraw.soleY };
        } else {
          expect(matchDraw.scaleX, `${fid} match ${palette} scaleX`).toBeCloseTo(baseInMatch.scaleX, 4);
          expect(matchDraw.scaleY, `${fid} match ${palette} scaleY`).toBeCloseTo(baseInMatch.scaleY, 4);
          expect(matchDraw.soleY, `${fid} match ${palette} soleY`).toBeCloseTo(baseInMatch.soleY, 4);
        }

        // Character Select attack preview at peak lunge frame
        const previewCaptures: SpriteDrawCapture[] = [];
        const preview = createTrackingCanvas(240, 260, previewCaptures);
        renderer.renderFighterPreview(
          preview.canvas as unknown as HTMLCanvasElement,
          fid,
          1,
          10,
          'attack',
          palette,
        );
        const mainPreview = previewCaptures.find((c) => c.fighterId === fid && c.composite === 'source-over');
        expect(mainPreview, `${fid} preview ${palette}`).toBeDefined();
        if (!basePreview) {
          basePreview = { scaleX: mainPreview!.scaleX, scaleY: mainPreview!.scaleY };
        } else {
          expect(mainPreview!.scaleX, `${fid} preview ${palette} scaleX`).toBeCloseTo(basePreview.scaleX, 4);
          expect(mainPreview!.scaleY, `${fid} preview ${palette} scaleY`).toBeCloseTo(basePreview.scaleY, 4);
        }
      }
    }
  });

  it('keeps super choreography scale bounds tight for every fighter', () => {
    for (const fid of ROSTER_ORDER) {
      const c = getSuperChoreography(fid);
      for (const phase of c.phases) {
        expect(phase.from.sx, `${fid} ${phase.name} from.sx`).toBeGreaterThanOrEqual(0.97);
        expect(phase.from.sx, `${fid} ${phase.name} from.sx`).toBeLessThanOrEqual(1.03);
        expect(phase.from.sy, `${fid} ${phase.name} from.sy`).toBeGreaterThanOrEqual(0.97);
        expect(phase.from.sy, `${fid} ${phase.name} from.sy`).toBeLessThanOrEqual(1.03);
        expect(phase.to.sx, `${fid} ${phase.name} to.sx`).toBeGreaterThanOrEqual(0.97);
        expect(phase.to.sx, `${fid} ${phase.name} to.sx`).toBeLessThanOrEqual(1.03);
        expect(phase.to.sy, `${fid} ${phase.name} to.sy`).toBeGreaterThanOrEqual(0.97);
        expect(phase.to.sy, `${fid} ${phase.name} to.sy`).toBeLessThanOrEqual(1.03);
      }
    }
    expect(SPRITE_ANCHOR_ROW).toBe(110);
  });
});
