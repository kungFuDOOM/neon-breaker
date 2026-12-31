import { SPRITE_ASSET_VERSION } from '../engine/assetVersion';
import {
  ARCADE_TRAVEL_MS,
  getArcadeLeg,
  getArcadeRoute,
  getTravelPhase,
  MAP_NODE_LABELS,
  MAP_NODE_POSITIONS,
  MapPoint,
  pointOnLeg,
  TRAVEL_END,
  TRAVEL_START,
} from '../engine/arcadeMap';
import { getFighterDef } from '../engine/fighters';
import { prefersReducedMotion } from '../engine/renderUtil';
import { getStageDef } from '../engine/stages';
import { FighterId, StageId } from '../engine/types';

export interface ArcadeMapSceneOptions {
  playerId: FighterId;
  ladder: readonly FighterId[];
  /** 1-based fight number the player is travelling to. */
  fight: number;
  /** Freeze at this 0..1 progress (screenshots / debugging); no sounds, no auto-finish. */
  freeze?: number;
  onDepart?: () => void;
  onArrive?: () => void;
  /** Called exactly once when the cutscene ends naturally or is skipped. */
  onDone: () => void;
}

const CYAN = '#00e5ff';
const MAGENTA = '#ff3df2';
const GOLD = '#ffd447';
const GREEN = '#38f5a5';
const RED = '#ff2e4c';

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}?v=${SPRITE_ASSET_VERSION}`;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(
            () => resolve(img),
            () => resolve(img),
          );
        } else {
          resolve(img);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

function attachBgImage(el: HTMLImageElement, img: HTMLImageElement | null): Promise<boolean> {
  if (!img || img.naturalWidth <= 0) {
    el.hidden = true;
    return Promise.resolve(false);
  }
  el.hidden = false;
  el.src = img.src;
  if (typeof el.decode === 'function') {
    return el.decode().then(
      () => true,
      () => true,
    );
  }
  return Promise.resolve(true);
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Point on a route leg in canvas pixels; the bend is computed in canvas-normalised space. */
function legPixel(a: MapPoint, b: MapPoint, t: number, cw: number, ch: number): MapPoint {
  const q = pointOnLeg({ x: a.x / cw, y: a.y / ch }, { x: b.x / cw, y: b.y / ch }, t);
  return { x: q.x * cw, y: q.y * ch };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Disc {
  x: number;
  y: number;
  r: number;
}

interface MapLayout {
  labels: Map<StageId, Rect>;
  badge: Disc;
}

function rectHitsDisc(rc: Rect, d: Disc): boolean {
  const nx = Math.max(rc.x, Math.min(d.x, rc.x + rc.w));
  const ny = Math.max(rc.y, Math.min(d.y, rc.y + rc.h));
  return Math.hypot(nx - d.x, ny - d.y) < d.r;
}

function rectsOverlap(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x < b.x + b.w + margin &&
    a.x + a.w + margin > b.x &&
    a.y < b.y + b.h + margin &&
    a.y + a.h + margin > b.y
  );
}

function segHitsRect(p: MapPoint, q: MapPoint, rc: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const edges: Array<[number, number]> = [
    [-dx, p.x - rc.x],
    [dx, rc.x + rc.w - p.x],
    [-dy, p.y - rc.y],
    [dy, rc.y + rc.h - p.y],
  ];
  for (const [pp, qq] of edges) {
    if (pp === 0) {
      if (qq < 0) return false;
    } else {
      const t = qq / pp;
      if (pp < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export class ArcadeMapScene {
  private readonly opts: ArcadeMapSceneOptions;
  private readonly root: HTMLElement;
  private readonly bgWrap: HTMLElement;
  private readonly bgFromEl: HTMLImageElement;
  private readonly bgToEl: HTMLImageElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly wrap: HTMLElement;
  private readonly route: StageId[];
  private readonly fromStage: StageId;
  private readonly toStage: StageId;
  private readonly panDirX: number;
  private readonly panDirY: number;
  private readonly accent: string;
  private readonly isBoss: boolean;
  private resizeObserver: ResizeObserver | null = null;
  private bg: HTMLCanvasElement | null = null;
  private hasFromBg = false;
  private hasToBg = false;
  private hasBackdrop = false;
  private raf = 0;
  private startTime = 0;
  private paused = false;
  private pausedAt = 0;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private token: HTMLImageElement | null = null;
  private layout: MapLayout | null = null;
  private departed = false;
  private arrived = false;
  private done = false;
  private disposed = false;
  /** Resolves once portrait and stage backdrops have loaded/decoded and the first frame is drawn. */
  public readonly ready: Promise<void>;

  constructor(opts: ArcadeMapSceneOptions) {
    this.opts = opts;
    const leg = getArcadeLeg(opts.playerId, opts.ladder, opts.fight);
    if (!leg) throw new Error(`Invalid arcade leg for fight ${opts.fight}`);
    this.route = getArcadeRoute(opts.playerId, opts.ladder);
    this.fromStage = leg.fromStage;
    this.toStage = leg.toStage;
    const fromPt = MAP_NODE_POSITIONS[this.fromStage];
    const toPt = MAP_NODE_POSITIONS[this.toStage];
    const pdx = toPt.x - fromPt.x;
    const pdy = toPt.y - fromPt.y;
    const plen = Math.hypot(pdx, pdy) || 1;
    this.panDirX = pdx / plen;
    this.panDirY = pdy / plen;
    this.isBoss = leg.isFinalBoss;
    this.accent = this.isBoss ? RED : getStageDef(leg.toStage).accentColor;

    const foe = getFighterDef(leg.opponentId);
    const fromStageDef = getStageDef(leg.fromStage);
    const stage = getStageDef(leg.toStage);
    const frozen = opts.freeze !== undefined;

    this.root = document.createElement('div');
    this.root.className = `amap${this.isBoss ? ' amap-boss' : ''}${frozen ? ' amap-frozen' : ''}`;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Arcade map: travelling to next stage');
    this.root.style.setProperty('--amap-accent', this.accent);
    const pips = Array.from({ length: leg.totalFights }, (_, i) => {
      const n = i + 1;
      const cls = n < leg.fight ? 'done' : n === leg.fight ? 'now' : '';
      return `<i class="amap-pip ${cls}"></i>`;
    }).join('');
    this.root.innerHTML = `
      <div class="amap-bg" aria-hidden="true" hidden>
        <img class="amap-bg-img amap-bg-from" alt="" draggable="false" hidden />
        <img class="amap-bg-img amap-bg-to" alt="" draggable="false" hidden />
        <div class="amap-scrim"></div>
      </div>
      <div class="amap-main">
        <div class="amap-head">
          <span class="amap-head-title">ARCADE ROUTE</span>
          <span class="amap-head-sub">${esc(getFighterDef(opts.playerId).name)} // WORLD TOUR</span>
        </div>
        <div class="amap-canvas-wrap">
          <canvas class="amap-canvas" aria-hidden="true"></canvas>
          <div class="amap-pause-pill" aria-live="assertive">PAUSED · TAP TO RESUME</div>
        </div>
      </div>
      <aside class="amap-card">
        <div class="amap-progress">
          <span class="amap-stage-no">STAGE ${leg.fight} / ${leg.totalFights}</span>
          <span class="amap-pips">${pips}</span>
        </div>
        ${this.isBoss ? '<div class="amap-warn">&#9760; FINAL BOSS &#9760;</div>' : ''}
        <div class="amap-dest">
          <img class="amap-dest-img" alt="" draggable="false" src="${assetUrl(stage.imageFile)}" />
          <div class="amap-dest-text">
            <small>DESTINATION</small>
            <b>${esc(stage.name)}</b>
          </div>
        </div>
        <div class="amap-foe">
          <img class="amap-foe-img" alt="" draggable="false" src="${assetUrl(`sprites/${foe.id}/portrait.png`)}" />
          <div class="amap-foe-text">
            <small>${this.isBoss ? 'FINAL BOSS' : 'NEXT CHALLENGER'}</small>
            <b>${esc(foe.name)}</b>
            <i>${esc(foe.title)}</i>
          </div>
        </div>
        <button type="button" class="amap-skip">SKIP &#9656; FIGHT NOW</button>
      </aside>`;
    this.bgWrap = this.root.querySelector('.amap-bg') as HTMLElement;
    this.bgFromEl = this.root.querySelector('.amap-bg-from') as HTMLImageElement;
    this.bgToEl = this.root.querySelector('.amap-bg-to') as HTMLImageElement;
    this.canvas = this.root.querySelector('.amap-canvas') as HTMLCanvasElement;
    this.wrap = this.root.querySelector('.amap-canvas-wrap') as HTMLElement;
    this.ctx = this.canvas.getContext('2d');
    this.root.querySelector('.amap-skip')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    });
    this.root.addEventListener('click', () => {
      if (this.paused) this.resume();
    });
    document.body.appendChild(this.root);

    const tokenUrl = assetUrl(`sprites/${opts.playerId}/portrait.png`);
    const fromBgUrl = assetUrl(fromStageDef.imageFile);
    const toBgUrl = assetUrl(stage.imageFile);

    this.ready = Promise.all([
      loadImage(tokenUrl),
      loadImage(fromBgUrl),
      loadImage(toBgUrl),
    ]).then(async ([tokenImg, fromImg, toImg]) => {
      if (this.disposed) return;
      this.token = tokenImg;
      const [hasFrom, hasTo] = await Promise.all([
        attachBgImage(this.bgFromEl, fromImg),
        attachBgImage(this.bgToEl, toImg),
      ]);
      if (this.disposed) return;
      this.hasFromBg = hasFrom;
      this.hasToBg = hasTo;
      this.hasBackdrop = hasFrom || hasTo;
      this.bgWrap.hidden = !this.hasBackdrop;
      this.root.classList.toggle('amap-has-bg', this.hasBackdrop);
      this.bg = null;
      this.resize();
      this.redraw();
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.wrap);
    }
    window.addEventListener('resize', this.onWindowResize);
    this.resize();

    if (frozen) {
      this.redraw();
      this.root.dataset.progress = String(opts.freeze);
    } else {
      this.startTime = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  private onWindowResize = (): void => {
    this.resize();
  };

  private currentProgress(now: number): number {
    if (this.opts.freeze !== undefined) return Math.min(1, Math.max(0, this.opts.freeze));
    return Math.min(1, (now - this.startTime) / ARCADE_TRAVEL_MS);
  }

  private tick = (now: number): void => {
    if (this.disposed || this.done || this.paused) return;
    const p = this.currentProgress(now);
    if (!this.departed && p >= TRAVEL_START) {
      this.departed = true;
      this.opts.onDepart?.();
    }
    if (!this.arrived && p >= TRAVEL_END) {
      this.arrived = true;
      this.root.classList.add('amap-arrived');
      this.opts.onArrive?.();
    }
    this.draw(p, now - this.startTime);
    if (p >= 1) {
      this.finish();
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  public isPaused(): boolean {
    return this.paused;
  }

  public pause(): void {
    if (this.disposed || this.done || this.paused || this.opts.freeze !== undefined) return;
    this.paused = true;
    this.pausedAt = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.root.classList.add('amap-paused');
  }

  public resume(): void {
    if (this.disposed || this.done || !this.paused) return;
    this.startTime += performance.now() - this.pausedAt;
    this.paused = false;
    this.pausedAt = 0;
    this.root.classList.remove('amap-paused');
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Ends the cutscene immediately; the done callback fires exactly once. */
  public skip(): void {
    if (this.disposed || this.done) return;
    if (this.opts.freeze !== undefined) return;
    this.finish();
  }

  private finish(): void {
    if (this.done || this.disposed) return;
    this.done = true;
    cancelAnimationFrame(this.raf);
    const cb = this.opts.onDone;
    this.dispose();
    cb();
  }

  /** Tears the cutscene down without firing the done callback (leaving to menu, mode change). */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.done = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.root.remove();
  }

  public isActive(): boolean {
    return !this.disposed && !this.done;
  }

  private resize(): void {
    const rect = this.wrap.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    if (w === this.cssW && h === this.cssH && dpr === this.dpr) return;
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.bg = null;
    this.layout = null;
    if (!this.disposed) {
      this.redraw();
    }
  }

  private redraw(): void {
    const now = this.paused ? this.pausedAt : performance.now();
    const p = this.currentProgress(now);
    this.draw(p, this.opts.freeze !== undefined ? p * ARCADE_TRAVEL_MS : now - this.startTime);
  }

  // ---- Rendering --------------------------------------------------------------

  private pos(id: StageId, pad: number): MapPoint {
    const p = MAP_NODE_POSITIONS[id];
    return { x: pad + p.x * (this.cssW - pad * 2), y: pad + p.y * (this.cssH - pad * 2) };
  }

  private buildBackground(): HTMLCanvasElement {
    const w = this.cssW;
    const h = this.cssH;
    const c = document.createElement('canvas');
    c.width = Math.round(w * this.dpr);
    c.height = Math.round(h * this.dpr);
    const g = c.getContext('2d');
    if (!g) return c;
    g.scale(this.dpr, this.dpr);

    if (!this.hasBackdrop) {
      const grad = g.createRadialGradient(
        w * 0.5,
        h * 0.45,
        10,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.75,
      );
      grad.addColorStop(0, '#12183f');
      grad.addColorStop(1, '#050714');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);

      // Topographic contours around a few district centres
      g.lineWidth = 1;
      const centres: Array<[number, number, number]> = [
        [0.3, 0.45, 0],
        [0.72, 0.65, 1.7],
        [0.6, 0.2, 3.1],
      ];
      for (const [cx, cy, ph] of centres) {
        for (let ring = 1; ring <= 6; ring += 1) {
          g.beginPath();
          for (let s = 0; s <= 64; s += 1) {
            const a = (s / 64) * Math.PI * 2;
            const wob =
              1 + 0.12 * Math.sin(a * 3 + ph + ring * 0.4) + 0.06 * Math.sin(a * 5 - ph);
            const rx = ring * 0.055 * w * wob;
            const ry = ring * 0.075 * h * wob;
            const x = cx * w + Math.cos(a) * rx;
            const y = cy * h + Math.sin(a) * ry;
            if (s === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.closePath();
          g.strokeStyle = `rgba(80, 120, 255, ${0.16 - ring * 0.018})`;
          g.stroke();
        }
      }

      // Grid
      const step = Math.max(18, Math.round(Math.min(w, h) / 12));
      g.strokeStyle = 'rgba(0, 229, 255, 0.07)';
      g.beginPath();
      for (let x = 0; x <= w; x += step) {
        g.moveTo(x + 0.5, 0);
        g.lineTo(x + 0.5, h);
      }
      for (let y = 0; y <= h; y += step) {
        g.moveTo(0, y + 0.5);
        g.lineTo(w, y + 0.5);
      }
      g.stroke();

      // City-district blocks
      g.strokeStyle = 'rgba(255, 61, 242, 0.12)';
      g.fillStyle = 'rgba(120, 90, 255, 0.045)';
      const blocks: Array<[number, number, number, number]> = [
        [0.05, 0.1, 0.16, 0.2],
        [0.55, 0.42, 0.14, 0.14],
        [0.3, 0.8, 0.18, 0.12],
        [0.88, 0.8, 0.08, 0.14],
        [0.68, 0.06, 0.1, 0.1],
      ];
      for (const [bx, by, bw, bh] of blocks) {
        g.fillRect(bx * w, by * h, bw * w, bh * h);
        g.strokeRect(bx * w + 0.5, by * h + 0.5, bw * w, bh * h);
      }
    } else {
      // Faint tactical grid overlay when real stage art forms the backdrop
      const step = Math.max(24, Math.round(Math.min(w, h) / 10));
      g.strokeStyle = 'rgba(0, 229, 255, 0.045)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = step; x < w; x += step) {
        g.moveTo(x + 0.5, 0);
        g.lineTo(x + 0.5, h);
      }
      for (let y = step; y < h; y += step) {
        g.moveTo(0, y + 0.5);
        g.lineTo(w, y + 0.5);
      }
      g.stroke();
    }

    // Frame
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(0, 229, 255, 0.55)';
    g.strokeRect(1, 1, w - 2, h - 2);
    const tick = Math.min(26, w * 0.06);
    g.lineWidth = 3;
    g.strokeStyle = MAGENTA;
    g.beginPath();
    g.moveTo(1, tick);
    g.lineTo(1, 1);
    g.lineTo(tick, 1);
    g.moveTo(w - tick, h - 1);
    g.lineTo(w - 1, h - 1);
    g.lineTo(w - 1, h - tick);
    g.stroke();
    g.strokeStyle = GOLD;
    g.beginPath();
    g.moveTo(w - tick, 1);
    g.lineTo(w - 1, 1);
    g.lineTo(w - 1, tick);
    g.moveTo(1, h - tick);
    g.lineTo(1, h - 1);
    g.lineTo(tick, h - 1);
    g.stroke();
    return c;
  }

  private updateBackdrop(progress: number, ph: ReturnType<typeof getTravelPhase>): void {
    if (!this.hasBackdrop) return;
    const t = ph.route;
    const hold = progress > TRAVEL_END ? Math.min(1, (progress - TRAVEL_END) / (1 - TRAVEL_END)) : 0;
    const reduced = prefersReducedMotion();

    let fromOpacity = 0;
    let toOpacity = 0;
    if (this.hasFromBg && this.hasToBg) {
      fromOpacity = t >= 1 ? 0 : 1;
      toOpacity = t;
    } else if (this.hasFromBg) {
      fromOpacity = 1;
    } else if (this.hasToBg) {
      toOpacity = 1;
    }

    if (this.hasFromBg) {
      this.bgFromEl.style.opacity = String(fromOpacity);
      if (reduced) {
        this.bgFromEl.style.transform = 'none';
      } else {
        const fromScale = 1 + 0.01 * ph.intro + 0.04 * t;
        const fromTx = -this.panDirX * 1.4 * t;
        const fromTy = -this.panDirY * 1.4 * t;
        this.bgFromEl.style.transform = `translate3d(${fromTx.toFixed(3)}%, ${fromTy.toFixed(3)}%, 0) scale(${fromScale.toFixed(4)})`;
      }
    }

    if (this.hasToBg) {
      this.bgToEl.style.opacity = String(toOpacity);
      if (reduced) {
        this.bgToEl.style.transform = 'none';
      } else {
        const toScale = 1.07 - 0.055 * t - 0.015 * hold;
        const toTx = this.panDirX * 1.4 * (1 - t);
        const toTy = this.panDirY * 1.4 * (1 - t);
        this.bgToEl.style.transform = `translate3d(${toTx.toFixed(3)}%, ${toTy.toFixed(3)}%, 0) scale(${toScale.toFixed(4)})`;
      }
    }
  }

  private strokeLeg(g: CanvasRenderingContext2D, a: MapPoint, b: MapPoint, upTo: number): void {
    const n = Math.max(2, Math.ceil(48 * upTo));
    g.beginPath();
    for (let i = 0; i <= n; i += 1) {
      const q = legPixel(a, b, (i / n) * upTo, this.cssW, this.cssH);
      if (i === 0) g.moveTo(q.x, q.y);
      else g.lineTo(q.x, q.y);
    }
    g.stroke();
  }

  private metrics(): { r: number; pad: number; fs: number } {
    const minSide = Math.min(this.cssW, this.cssH);
    const r = Math.max(11, Math.min(22, minSide * 0.05));
    return {
      r,
      pad: Math.max(r * 2.2, 26),
      fs: Math.max(9, Math.min(14, minSide * 0.034)),
    };
  }

  private nodeInfo(sid: StageId): {
    idx: number;
    isBossNode: boolean;
    isDest: boolean;
    isStart: boolean;
    cleared: boolean;
    sub: string;
  } {
    const idx = this.route.indexOf(sid, 1);
    const isBossNode = sid === 'crimson_citadel';
    const isDest = sid === this.toStage;
    const isStart = sid === this.route[0] && idx < 0;
    const cleared = idx > 0 && idx < this.opts.fight;
    const sub = cleared ? '\u2713 CLEARED' : isStart ? 'START' : isBossNode ? 'FINAL BOSS' : '';
    return { idx, isBossNode, isDest, isStart, cleared, sub };
  }

  private nameFont(fs: number): string {
    return `bold ${fs}px "Trebuchet MS", sans-serif`;
  }

  private subFont(fs: number): string {
    return `bold ${Math.max(8, fs - 3)}px "Trebuchet MS", sans-serif`;
  }

  /**
   * Chooses a side for every node label (and a corner for the destination badge) so that nothing
   * overlaps a node, another label, the badge or the token anywhere along the current leg.
   */
  private buildLayout(g: CanvasRenderingContext2D): MapLayout {
    const w = this.cssW;
    const h = this.cssH;
    const { r, pad, fs } = this.metrics();
    const tr = r * 1.45;
    const ids = Object.keys(MAP_NODE_POSITIONS) as StageId[];
    const pts = new Map(ids.map((id) => [id, this.pos(id, pad)] as const));
    const A = pts.get(this.fromStage) as MapPoint;
    const B = pts.get(this.toStage) as MapPoint;

    // Every route leg as a pixel polyline (current leg flagged as more important to keep clear).
    const legs: Array<{ pts: MapPoint[]; current: boolean }> = [];
    for (let i = 1; i < this.route.length; i += 1) {
      const a = pts.get(this.route[i - 1]) as MapPoint;
      const b = pts.get(this.route[i]) as MapPoint;
      const line: MapPoint[] = [];
      for (let k = 0; k <= 32; k += 1) line.push(legPixel(a, b, k / 32, w, h));
      legs.push({ pts: line, current: i === this.opts.fight });
    }

    // Obstacle discs: node bodies, plus the token swept along the current leg.
    const discs: Disc[] = [];
    for (const id of ids) {
      const info = this.nodeInfo(id);
      const p = pts.get(id) as MapPoint;
      const rr = r * (info.isBossNode ? 1.2 : 1) * 1.2;
      discs.push({ x: p.x, y: p.y, r: info.isBossNode ? rr * 1.45 : rr });
    }
    const tokenR = tr + 5;
    for (let k = 0; k <= 36; k += 1) {
      const q = legPixel(A, B, k / 36, w, h);
      discs.push({ x: q.x, y: q.y, r: tokenR });
    }

    // Destination badge: a diagonal corner of the token that stays clear of the legs and edges.
    const br = Math.max(8, r * 0.62);
    const bd = tr + br * 0.25;
    const dirOf = (to: MapPoint): number => Math.atan2(to.y - B.y, to.x - B.x);
    const legDirs: number[] = [];
    legs.forEach((leg, i) => {
      const from = this.route[i];
      const to = this.route[i + 1];
      if (to === this.toStage) legDirs.push(dirOf(leg.pts[Math.max(0, leg.pts.length - 4)]));
      else if (from === this.toStage) legDirs.push(dirOf(leg.pts[3]));
    });
    let badge: Disc = { x: B.x + bd * 0.7, y: B.y - bd * 0.7, r: br };
    let bestBadge = -Infinity;
    for (const ang of [-Math.PI / 4, (-3 * Math.PI) / 4, Math.PI / 4, (3 * Math.PI) / 4]) {
      const c = { x: B.x + Math.cos(ang) * bd, y: B.y + Math.sin(ang) * bd, r: br };
      let sc = ang === -Math.PI / 4 ? 0.1 : 0;
      for (const d of legDirs) {
        let diff = Math.abs(d - ang) % (Math.PI * 2);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        sc += Math.min(diff, 1.2);
      }
      if (c.x - br < 3 || c.x + br > w - 3 || c.y - br < 3 || c.y + br > h - 3) sc -= 100;
      if (sc > bestBadge) {
        bestBadge = sc;
        badge = c;
      }
    }
    discs.push({ ...badge, r: badge.r + 3 });

    // Label sizes
    const sizes = new Map<StageId, { w: number; h: number }>();
    for (const id of ids) {
      const info = this.nodeInfo(id);
      g.font = this.nameFont(fs);
      let tw = g.measureText(MAP_NODE_LABELS[id]).width;
      if (info.sub) {
        g.font = this.subFont(fs);
        tw = Math.max(tw, g.measureText(info.sub).width);
      }
      sizes.set(id, { w: Math.ceil(tw) + 10, h: Math.ceil(fs * (info.sub ? 2.35 : 1.4)) + 4 });
    }

    const cost = (rc: Rect, placed: Rect[], pref: number): number => {
      let c = pref;
      if (rc.x < 3 || rc.y < 3 || rc.x + rc.w > w - 3 || rc.y + rc.h > h - 3) c += 1e5;
      for (const d of discs) if (rectHitsDisc(rc, d)) c += 1e4;
      for (const o of placed) if (rectsOverlap(rc, o, 3)) c += 1e4;
      for (const leg of legs) {
        let hits = 0;
        for (let k = 0; k < leg.pts.length - 1; k += 1) {
          if (segHitsRect(leg.pts[k], leg.pts[k + 1], rc)) hits += 1;
        }
        if (hits) c += (leg.current ? 60 : 14) + hits;
      }
      return c;
    };

    const labelClear = (id: StageId): number => {
      const info = this.nodeInfo(id);
      const base = r * (info.isBossNode ? 1.2 : 1);
      const clear = id === this.fromStage || id === this.toStage ? tr + 5 : base * 1.2;
      return info.isBossNode ? Math.max(clear, base * 1.65) : clear;
    };

    type Cand = { rc: Rect; pref: number };
    const candidates = (id: StageId): Cand[] => {
      const p = pts.get(id) as MapPoint;
      const sz = sizes.get(id) as { w: number; h: number };
      const out: Cand[] = [];
      for (const extra of [3, 10, 18]) {
        const c = labelClear(id) + extra;
        const d = c * 0.72;
        const gp = extra * 0.15;
        out.push(
          { rc: { x: p.x - sz.w / 2, y: p.y + c, w: sz.w, h: sz.h }, pref: gp },
          { rc: { x: p.x - sz.w / 2, y: p.y - c - sz.h, w: sz.w, h: sz.h }, pref: 1 + gp },
          { rc: { x: p.x + c, y: p.y - sz.h / 2, w: sz.w, h: sz.h }, pref: 2 + gp },
          { rc: { x: p.x - c - sz.w, y: p.y - sz.h / 2, w: sz.w, h: sz.h }, pref: 2 + gp },
          { rc: { x: p.x + d, y: p.y + d, w: sz.w, h: sz.h }, pref: 4 + gp },
          { rc: { x: p.x - d - sz.w, y: p.y + d, w: sz.w, h: sz.h }, pref: 4 + gp },
          { rc: { x: p.x + d, y: p.y - d - sz.h, w: sz.w, h: sz.h }, pref: 4 + gp },
          { rc: { x: p.x - d - sz.w, y: p.y - d - sz.h, w: sz.w, h: sz.h }, pref: 4 + gp },
        );
      }
      return out;
    };

    const order = [this.toStage, this.fromStage, ...ids.filter((id) => id !== this.toStage && id !== this.fromStage)];
    const chosen = new Map<StageId, Rect>();
    const pick = (id: StageId): void => {
      const placed = [...chosen.entries()].filter(([k]) => k !== id).map(([, v]) => v);
      let best: Rect | null = null;
      let bestC = Infinity;
      for (const cand of candidates(id)) {
        const c = cost(cand.rc, placed, cand.pref);
        if (c < bestC) {
          bestC = c;
          best = cand.rc;
        }
      }
      if (best) chosen.set(id, best);
    };
    for (const id of order) pick(id);
    for (let pass = 0; pass < 2; pass += 1) for (const id of order) pick(id);
    return { labels: chosen, badge };
  }

  private draw(progress: number, timeMs: number): void {
    const ph = getTravelPhase(progress);
    this.updateBackdrop(progress, ph);
    const g = this.ctx;
    if (!g || this.cssW < 2 || this.cssH < 2) return;
    const w = this.cssW;
    const h = this.cssH;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.bg) this.bg = this.buildBackground();
    g.drawImage(this.bg, 0, 0, w, h);

    const { r, pad, fs } = this.metrics();
    if (!this.layout) this.layout = this.buildLayout(g);
    const layout = this.layout;
    const fight = this.opts.fight;
    const stageAt = (i: number): MapPoint => this.pos(this.route[i], pad);
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // Future legs: dim dashed. Completed legs: solid gold. Current leg: base + live neon line.
    for (let i = 1; i < this.route.length; i += 1) {
      const a = stageAt(i - 1);
      const b = stageAt(i);
      if (i < fight) {
        g.setLineDash([]);
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(255, 212, 71, 0.88)';
        g.shadowColor = GOLD;
        g.shadowBlur = 8;
        this.strokeLeg(g, a, b, 1);
      } else if (i === fight) {
        g.setLineDash([5, 7]);
        g.lineWidth = this.hasBackdrop ? 2 : 1.5;
        g.shadowColor = this.hasBackdrop ? 'rgba(3, 5, 16, 0.85)' : 'transparent';
        g.shadowBlur = this.hasBackdrop ? 4 : 0;
        g.strokeStyle = this.hasBackdrop ? 'rgba(0, 229, 255, 0.48)' : 'rgba(0, 229, 255, 0.28)';
        this.strokeLeg(g, a, b, 1);
        g.setLineDash([]);
        const drawn = ph.route * ph.intro;
        if (drawn > 0.002) {
          g.shadowColor = this.accent;
          g.shadowBlur = 16;
          g.lineWidth = 6;
          g.strokeStyle = this.accent;
          g.globalAlpha = 0.35;
          this.strokeLeg(g, a, b, drawn);
          g.globalAlpha = 1;
          g.lineWidth = 2.5;
          g.strokeStyle = '#ffffff';
          this.strokeLeg(g, a, b, drawn);
        }
      } else {
        g.setLineDash([3, 8]);
        g.lineWidth = this.hasBackdrop ? 1.5 : 1.2;
        g.shadowColor = this.hasBackdrop ? 'rgba(3, 5, 16, 0.85)' : 'transparent';
        g.shadowBlur = this.hasBackdrop ? 4 : 0;
        g.strokeStyle = this.hasBackdrop
          ? 'rgba(210, 224, 255, 0.44)'
          : 'rgba(154, 167, 199, 0.28)';
        this.strokeLeg(g, a, b, 1);
      }
      g.setLineDash([]);
      g.shadowBlur = 0;
    }

    // Nodes
    const pulse = 0.5 + 0.5 * Math.sin(timeMs / 180);
    for (const sid of Object.keys(MAP_NODE_POSITIONS) as StageId[]) {
      const p = this.pos(sid, pad);
      const { idx, isBossNode, isDest, isStart, cleared } = this.nodeInfo(sid);
      const accent = isBossNode ? RED : getStageDef(sid).accentColor;
      const landed = isDest && ph.arrived;
      const lit = cleared || landed || isDest || isStart;
      const rr = r * (isBossNode ? 1.2 : 1) * (landed ? 1 + 0.18 * (1 - ph.impact) : 1);

      g.save();
      g.translate(p.x, p.y);
      if (isBossNode || isDest) {
        g.shadowColor = isBossNode ? RED : accent;
        g.shadowBlur = isBossNode ? 18 + pulse * 12 : 10 + pulse * 8;
      } else if (cleared) {
        g.shadowColor = GREEN;
        g.shadowBlur = 8;
      }
      g.beginPath();
      g.arc(0, 0, rr, 0, Math.PI * 2);
      g.fillStyle = isBossNode ? 'rgba(60, 4, 16, 0.92)' : 'rgba(8, 12, 32, 0.92)';
      g.fill();
      g.lineWidth = isBossNode || isDest ? 3 : 2;
      g.strokeStyle = cleared ? GREEN : lit || isBossNode ? accent : 'rgba(154, 167, 199, 0.5)';
      g.stroke();
      g.shadowBlur = 0;

      g.fillStyle = '#f4f7ff';
      g.strokeStyle = '#f4f7ff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (cleared) {
        g.strokeStyle = GREEN;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(-rr * 0.42, rr * 0.02);
        g.lineTo(-rr * 0.1, rr * 0.35);
        g.lineTo(rr * 0.45, -rr * 0.32);
        g.stroke();
      } else if (isBossNode) {
        this.drawSkull(g, rr);
      } else if (isStart) {
        g.fillStyle = CYAN;
        g.font = `bold ${fs}px "Trebuchet MS", sans-serif`;
        g.fillText('\u25B6', 1, 1);
      } else if (idx > 0 && !isDest) {
        g.font = `bold ${fs + 2}px Impact, "Arial Narrow", sans-serif`;
        g.fillText(String(idx), 0, 1);
      }
      g.restore();

    }

    // Labels: drawn on a dark backing so route lines never reduce legibility.
    for (const sid of Object.keys(MAP_NODE_POSITIONS) as StageId[]) {
      const rc = layout.labels.get(sid);
      if (!rc) continue;
      const { isBossNode, isDest, isStart, cleared, sub } = this.nodeInfo(sid);
      const lit = cleared || isDest || isStart;
      g.fillStyle = this.hasBackdrop ? 'rgba(4, 7, 20, 0.92)' : 'rgba(4, 7, 20, 0.88)';
      g.strokeStyle = cleared
        ? 'rgba(56, 245, 165, 0.55)'
        : isBossNode
          ? 'rgba(255, 46, 76, 0.65)'
          : lit
            ? 'rgba(0, 229, 255, 0.5)'
            : 'rgba(154, 167, 199, 0.3)';
      g.lineWidth = 1;
      const rad = 4;
      g.beginPath();
      g.moveTo(rc.x + rad, rc.y);
      g.arcTo(rc.x + rc.w, rc.y, rc.x + rc.w, rc.y + rc.h, rad);
      g.arcTo(rc.x + rc.w, rc.y + rc.h, rc.x, rc.y + rc.h, rad);
      g.arcTo(rc.x, rc.y + rc.h, rc.x, rc.y, rad);
      g.arcTo(rc.x, rc.y, rc.x + rc.w, rc.y, rad);
      g.closePath();
      g.fill();
      g.stroke();
      const cx = rc.x + rc.w / 2;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = this.nameFont(fs);
      g.fillStyle = cleared ? GREEN : isBossNode ? '#ff7a8c' : lit ? '#ffffff' : '#9aa7c7';
      const nameY = sub ? rc.y + rc.h * 0.34 : rc.y + rc.h / 2 + 0.5;
      g.fillText(MAP_NODE_LABELS[sid], cx, nameY);
      if (sub) {
        g.font = this.subFont(fs);
        g.fillStyle = cleared ? GOLD : isStart ? CYAN : RED;
        g.fillText(sub, cx, rc.y + rc.h * 0.72);
      }
    }

    this.drawToken(g, ph, r, pad, timeMs);

    // Scanlines + sweeping sheen
    g.fillStyle = this.hasBackdrop ? 'rgba(0, 0, 0, 0.09)' : 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    const sweep = ((timeMs / 2600) % 1) * (h + 120) - 60;
    const sheen = g.createLinearGradient(0, sweep - 50, 0, sweep + 50);
    sheen.addColorStop(0, 'rgba(0, 229, 255, 0)');
    sheen.addColorStop(0.5, 'rgba(0, 229, 255, 0.07)');
    sheen.addColorStop(1, 'rgba(0, 229, 255, 0)');
    g.fillStyle = sheen;
    g.fillRect(0, sweep - 50, w, 100);
  }

  private drawSkull(g: CanvasRenderingContext2D, rr: number): void {
    g.fillStyle = '#ffe8ec';
    g.beginPath();
    g.arc(0, -rr * 0.1, rr * 0.5, Math.PI, 0);
    g.lineTo(rr * 0.3, rr * 0.42);
    g.lineTo(-rr * 0.3, rr * 0.42);
    g.closePath();
    g.fill();
    g.fillStyle = '#3a0410';
    g.beginPath();
    g.arc(-rr * 0.2, -rr * 0.08, rr * 0.13, 0, Math.PI * 2);
    g.arc(rr * 0.2, -rr * 0.08, rr * 0.13, 0, Math.PI * 2);
    g.fill();
    // crown spikes above the node
    g.fillStyle = GOLD;
    g.beginPath();
    g.moveTo(-rr * 0.55, -rr * 1.05);
    g.lineTo(-rr * 0.55, -rr * 1.5);
    g.lineTo(-rr * 0.27, -rr * 1.22);
    g.lineTo(0, -rr * 1.62);
    g.lineTo(rr * 0.27, -rr * 1.22);
    g.lineTo(rr * 0.55, -rr * 1.5);
    g.lineTo(rr * 0.55, -rr * 1.05);
    g.closePath();
    g.fill();
  }

  private drawToken(
    g: CanvasRenderingContext2D,
    ph: ReturnType<typeof getTravelPhase>,
    r: number,
    pad: number,
    timeMs: number,
  ): void {
    const a = this.pos(this.fromStage, pad);
    const b = this.pos(this.toStage, pad);
    const w = this.cssW;
    const h = this.cssH;
    const legAt = (t: number): MapPoint => legPixel(a, b, t, w, h);
    const tr = r * 1.45;

    // Motion trail
    if (ph.route > 0 && ph.route < 1) {
      const steps = 14;
      for (let i = steps; i >= 1; i -= 1) {
        const t = ph.route - i * 0.018;
        if (t < 0) continue;
        const q = legAt(t);
        const k = 1 - i / (steps + 1);
        g.beginPath();
        g.arc(q.x, q.y, tr * (0.25 + 0.7 * k), 0, Math.PI * 2);
        g.fillStyle = `rgba(0, 229, 255, ${0.28 * k})`;
        g.shadowColor = CYAN;
        g.shadowBlur = 12;
        g.fill();
      }
      g.shadowBlur = 0;
    }

    const head = legAt(ph.route);
    // Landing impact ring + flash
    if (ph.arrived) {
      const t = ph.impact;
      const dest = b;
      g.lineWidth = 4 * (1 - t) + 1;
      g.strokeStyle = `rgba(255, 255, 255, ${1 - t})`;
      g.shadowColor = this.accent;
      g.shadowBlur = 18;
      g.beginPath();
      g.arc(dest.x, dest.y, tr + t * r * 3.6, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = this.accent;
      g.globalAlpha = 1 - t;
      g.beginPath();
      g.arc(dest.x, dest.y, tr + t * r * 5.4, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      g.shadowBlur = 0;
      const flash = g.createRadialGradient(dest.x, dest.y, 0, dest.x, dest.y, tr * 3);
      flash.addColorStop(0, `rgba(255, 255, 255, ${0.8 * (1 - t)})`);
      flash.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = flash;
      g.beginPath();
      g.arc(dest.x, dest.y, tr * 3, 0, Math.PI * 2);
      g.fill();
    }

    // Token body: glowing ring + real portrait
    const bob = ph.traveling ? Math.sin(timeMs / 70) * 1.2 : 0;
    g.save();
    g.translate(head.x, head.y + bob);
    g.shadowColor = CYAN;
    g.shadowBlur = 16;
    g.beginPath();
    g.arc(0, 0, tr, 0, Math.PI * 2);
    g.fillStyle = '#0a0f26';
    g.fill();
    g.shadowBlur = 0;
    g.save();
    g.beginPath();
    g.arc(0, 0, tr - 2, 0, Math.PI * 2);
    g.clip();
    const img = this.token;
    if (img && img.naturalWidth > 0) {
      // Fill the circle with the upper part of the portrait (face-centred)
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      g.drawImage(img, sx, 0, side, side, -tr, -tr, tr * 2, tr * 2);
    } else {
      g.fillStyle = CYAN;
      g.font = `bold ${tr}px Impact, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(getFighterDef(this.opts.playerId).name.charAt(0), 0, 1);
    }
    g.restore();
    g.lineWidth = 3;
    g.strokeStyle = CYAN;
    g.beginPath();
    g.arc(0, 0, tr, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1.5;
    g.strokeStyle = MAGENTA;
    g.beginPath();
    g.arc(0, 0, tr + 3, 0, Math.PI * 2);
    g.stroke();
    g.restore();

    // Fight-number badge for the destination, offset so the token never covers it.
    const badge = this.layout?.badge;
    if (badge) {
      g.save();
      g.shadowColor = this.accent;
      g.shadowBlur = 10;
      g.beginPath();
      g.arc(badge.x, badge.y, badge.r, 0, Math.PI * 2);
      g.fillStyle = this.accent;
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = 2;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#05071a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `bold ${Math.round(badge.r * 1.25)}px Impact, "Arial Narrow", sans-serif`;
      g.fillText(String(this.opts.fight), badge.x, badge.y + 1);
      g.restore();
    }
  }
}
