import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import { STAGE_LIST, STAGES } from '../engine/stages';
import type { StageId } from '../engine/types';

const FADE_CLEANUP_MS = 700;

const imageReady = new Map<string, Promise<boolean>>();

export function titleBackdropUrl(stageId: StageId): string {
  return `${import.meta.env.BASE_URL}${STAGES[stageId].imageFile}?v=${SPRITE_ASSET_VERSION}`;
}

function loadBackdrop(stageId: StageId): Promise<boolean> {
  const url = titleBackdropUrl(stageId);
  let p = imageReady.get(url);
  if (!p) {
    p = new Promise<boolean>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(
            () => resolve(true),
            () => resolve(true),
          );
        } else {
          resolve(true);
        }
      };
      img.onerror = () => {
        imageReady.delete(url);
        resolve(false);
      };
      img.src = url;
    });
    imageReady.set(url, p);
  }
  return p;
}

/** Warm every stage backdrop so title swaps never wait on the network. */
export function preloadTitleBackdrops(): void {
  for (const stage of STAGE_LIST) void loadBackdrop(stage.id);
}

/** Two stacked layers that crossfade between stage backdrops on the title screen. */
export class TitleBackdrop {
  private layers: HTMLElement[];
  private active = 0;
  private current: StageId;
  private wanted: StageId;
  private cleanupTimer: number | null = null;
  private disposed = false;

  constructor(root: ParentNode, initial: StageId) {
    this.layers = Array.from(root.querySelectorAll<HTMLElement>('.splash-stage-layer'));
    this.current = initial;
    this.wanted = initial;
    preloadTitleBackdrops();
  }

  /** Crossfade to the stage; if its image is not decoded yet, keep the old one until it is. */
  show(stageId: StageId): void {
    if (this.disposed || this.layers.length !== 2) return;
    this.wanted = stageId;
    if (stageId === this.current) return;
    void loadBackdrop(stageId).then((ok) => {
      if (this.disposed || !ok || this.wanted !== stageId || this.current === stageId) return;
      this.swapTo(stageId);
    });
  }

  private swapTo(stageId: StageId): void {
    const prev = this.layers[this.active];
    const nextIdx = 1 - this.active;
    const next = this.layers[nextIdx];
    next.classList.remove('is-active', 'is-prev');
    next.style.backgroundImage = `url("${titleBackdropUrl(stageId)}")`;
    void next.offsetWidth;
    prev.classList.remove('is-active');
    prev.classList.add('is-prev');
    next.classList.add('is-active');
    this.active = nextIdx;
    this.current = stageId;
    if (this.cleanupTimer !== null) window.clearTimeout(this.cleanupTimer);
    this.cleanupTimer = window.setTimeout(() => {
      this.cleanupTimer = null;
      prev.classList.remove('is-prev');
    }, FADE_CLEANUP_MS);
  }

  dispose(): void {
    this.disposed = true;
    if (this.cleanupTimer !== null) window.clearTimeout(this.cleanupTimer);
    this.cleanupTimer = null;
  }
}
