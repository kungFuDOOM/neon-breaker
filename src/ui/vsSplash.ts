// Pre-match VS face-off shown over the upcoming stage.

import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { getFighterDef } from '../engine/fighters';
import { EX_PALETTES, type PaletteId } from '../engine/palettes';
import { getStageDef } from '../engine/stages';
import type { FighterId, StageId } from '../engine/types';

export const VS_SPLASH_MS = 1600;
/** Taps this soon after opening belong to the button that started the match. */
const TAP_GUARD_MS = 180;

export interface VsSplashSide {
  fighterId: FighterId;
  palette: PaletteId;
  /** Small tag above the name: P1, P2, CPU, BOSS, YOU, OPPONENT... */
  tag: string;
  portraitSrc: string;
}

export interface VsSplashOptions {
  mount: HTMLElement;
  p1: VsSplashSide;
  p2: VsSplashSide;
  stageId: StageId;
  /** Optional line above the stage name, e.g. "STAGE 3/9" or "SURVIVAL · WIN 4". */
  matchLabel?: string;
  durationMs?: number;
  /** Fired exactly once, when the splash times out or is skipped. Never after dispose(). */
  onDone: () => void;
}

export interface VsSideText {
  name: string;
  title: string;
  paletteLabel: string;
  accentColor: string;
}

/** Display text and accent for one side, in the look it is wearing. */
export function getVsSideText(fighterId: FighterId, palette: PaletteId): VsSideText {
  const def = getFighterDef(fighterId);
  const ex = palette === 'ex' ? EX_PALETTES[fighterId] : null;
  return {
    name: def.name,
    title: def.title,
    paletteLabel: ex ? `EX · ${ex.name}` : 'DEFAULT COLORS',
    accentColor: ex ? ex.accentColor : def.accentColor,
  };
}

function renderSide(side: VsSplashSide, slot: 'p1' | 'p2'): string {
  const text = getVsSideText(side.fighterId, side.palette);
  return `
    <div class="vs-side ${slot}" style="--vs-accent: ${text.accentColor};">
      <div class="vs-portrait"><img src="${side.portraitSrc}" alt="${text.name}" draggable="false" /></div>
      <div class="vs-side-text">
        <span class="vs-tag">${side.tag}</span>
        <span class="vs-name">${text.name}</span>
        <span class="vs-title">${text.title}</span>
        <span class="vs-palette ${side.palette}">${text.paletteLabel}</span>
      </div>
    </div>`;
}

export class VsSplash {
  private readonly root: HTMLElement;
  private readonly onDone: () => void;
  private readonly openedAt = performance.now();
  private timer: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(opts: VsSplashOptions) {
    this.onDone = opts.onDone;
    const stage = getStageDef(opts.stageId);
    const durationMs = opts.durationMs ?? VS_SPLASH_MS;

    this.root = document.createElement('div');
    this.root.className = 'vs-splash';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute(
      'aria-label',
      `${getFighterDef(opts.p1.fighterId).name} versus ${getFighterDef(opts.p2.fighterId).name}`,
    );
    this.root.style.setProperty('--vs-duration', `${durationMs}ms`);
    this.root.innerHTML = `
      <div class="vs-bg" style="background-image: url('${import.meta.env.BASE_URL}${stage.imageFile}?v=${SPRITE_ASSET_VERSION}')"></div>
      ${renderSide(opts.p1, 'p1')}
      ${renderSide(opts.p2, 'p2')}
      <div class="vs-mark" aria-hidden="true">VS</div>
      <div class="vs-footer">
        ${opts.matchLabel ? `<span class="vs-match">${opts.matchLabel}</span>` : ''}
        <span class="vs-stage">${stage.name}</span>
        <span class="vs-stage-sub">${stage.subtitle}</span>
        <button type="button" class="vs-skip">SKIP</button>
      </div>`;
    this.root.addEventListener('click', () => {
      if (performance.now() - this.openedAt >= TAP_GUARD_MS) this.skip();
    });
    opts.mount.appendChild(this.root);
    this.timer = setTimeout(() => this.skip(), durationMs);
  }

  /** Ends the splash now and starts the match. */
  skip(): void {
    if (this.closed) return;
    this.dispose();
    this.onDone();
  }

  /** Removes the splash without starting the match. */
  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.root.remove();
  }
}
