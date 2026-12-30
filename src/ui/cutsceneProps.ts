// Storytelling props for the ending cutscenes. Every prop is drawn from its 0..1 progress and age
// alone, so a frozen cutscene always shows the same picture. Local space: origin at the prop's
// anchor, y pointing down, in world units.

import type { PropKind, PropSample } from '../engine/cutscene';
import { hash01 } from '../engine/stageAtmosphere';

export interface PropBrush {
  /** Low-resolution layer, scaled up so props share the chunky pixels of the sprites. */
  g: CanvasRenderingContext2D;
  /** Seconds since the scene started, for idle motion. */
  t: number;
  /** Additive glow behind the prop layer. */
  glow: (x: number, y: number, rx: number, ry: number, color: string, alpha: number) => void;
  /** Additive glow on top of the prop layer. */
  glowOver: (x: number, y: number, rx: number, ry: number, color: string, alpha: number) => void;
  /** Full-resolution drawing on top of the prop layer, for lettering. */
  crisp: (draw: (ctx: CanvasRenderingContext2D) => void) => void;
}

type PropPainter = (b: PropBrush, p: PropSample) => void;

const TAU = Math.PI * 2;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** 0..1 position of `v` between a and b. */
function ramp(v: number, a: number, b: number): number {
  return clamp01((v - a) / (b - a));
}

function rect(g: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function poly(g: CanvasRenderingContext2D, color: string, points: readonly number[]): void {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
  g.closePath();
  g.fill();
}

function disc(g: CanvasRenderingContext2D, color: string, x: number, y: number, rx: number, ry = rx): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, TAU);
  g.fill();
}

function line(g: CanvasRenderingContext2D, color: string, width: number, points: readonly number[]): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
  g.stroke();
}

/** Runs `draw` with the layer alpha scaled by `alpha`, then restores it. */
function faded(g: CanvasRenderingContext2D, alpha: number, draw: () => void): void {
  const before = g.globalAlpha;
  g.globalAlpha = before * clamp01(alpha);
  draw();
  g.globalAlpha = before;
}

function steam(b: PropBrush, x: number, y: number, seed: number): void {
  for (let i = 0; i < 4; i++) {
    const k = (b.t * 0.45 + i * 0.25 + seed) % 1;
    faded(b.g, Math.sin(k * Math.PI) * 0.45, () =>
      disc(b.g, '#e8f1ff', x + Math.sin(b.t * 1.6 + i * 2 + seed) * 5, y - k * 34, 3 + k * 5),
    );
  }
}

function paintFlame(b: PropBrush, x: number, y: number, size: number): void {
  const { g, t } = b;
  const layers: Array<[string, number]> = [
    ['#e8341c', 1],
    ['#ff8a1f', 0.74],
    ['#ffd447', 0.5],
    ['#fff6d0', 0.26],
  ];
  b.glow(x, y - 16 * size, 90 * size, 96 * size, '#ff8a2a', 0.55 + Math.sin(t * 13) * 0.08);
  layers.forEach(([color, k], i) => {
    const w = 15 * size * k;
    const h = 46 * size * k * (1 + Math.sin(t * 11 + i) * 0.1);
    const lean = Math.sin(t * 7 + i * 0.6) * 5 * size;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x - w, y - h * 0.18);
    g.quadraticCurveTo(x - w * 0.9, y - h * 0.62, x + lean, y - h);
    g.quadraticCurveTo(x + w * 1.05, y - h * 0.55, x + w, y - h * 0.18);
    g.quadraticCurveTo(x, y + h * 0.16, x - w, y - h * 0.18);
    g.fill();
  });
  for (let i = 0; i < 5; i++) {
    const k = (t * 0.7 + hash01(i * 7.3)) % 1;
    faded(g, 1 - k, () =>
      rect(g, '#ffd447', x + Math.sin(k * 6 + i * 2) * 12 * size, y - (24 + k * 60) * size, 3 * size, 3 * size),
    );
  }
}

function paintLantern(b: PropBrush, x: number, y: number, size: number, color: string): void {
  const { g } = b;
  b.glow(x, y, 52 * size, 52 * size, color, 0.42);
  rect(g, '#1a1020', x - 6 * size, y - 18 * size, 12 * size, 4 * size);
  disc(g, color, x, y, 13 * size, 15 * size);
  disc(g, '#fff0c4', x, y + 2 * size, 6 * size, 8 * size);
  rect(g, '#1a1020', x - 6 * size, y + 14 * size, 12 * size, 4 * size);
}

function helmet(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  poly(g, '#e0a526', [x - 20 * s, y - 22 * s, x - 34 * s, y - 56 * s, x - 10 * s, y - 30 * s]);
  poly(g, '#e0a526', [x + 20 * s, y - 22 * s, x + 34 * s, y - 56 * s, x + 10 * s, y - 30 * s]);
  poly(g, '#3a1a22', [x - 26 * s, y, x - 24 * s, y - 22 * s, x, y - 36 * s, x + 24 * s, y - 22 * s, x + 26 * s, y]);
  poly(g, '#6d2230', [x - 20 * s, y - 20 * s, x, y - 32 * s, x + 4 * s, y - 20 * s]);
  rect(g, '#ff1e42', x - 14 * s, y - 14 * s, 11 * s, 4 * s);
  rect(g, '#ff1e42', x + 4 * s, y - 14 * s, 11 * s, 4 * s);
}

function paintBlade(b: PropBrush, color: string, angle: number): void {
  const { g, t } = b;
  g.save();
  g.rotate(angle);
  b.glow(20, -8, 130, 44, color, 0.5 + Math.sin(t * 4) * 0.08);
  poly(g, '#3a0a14', [-62, -7, 118, -9, 134, 0, 118, 8, -62, 7]);
  poly(g, color, [-60, -4, 116, -6, 130, 0, 116, 5, -60, 4]);
  rect(g, '#fff0f2', -58, -1, 172, 2);
  rect(g, '#f5b700', -72, -13, 9, 26);
  rect(g, '#1c1420', -122, -5, 50, 10);
  for (let i = 0; i < 4; i++) rect(g, '#8c2236', -116 + i * 12, -5, 5, 10);
  rect(g, '#f5b700', -126, -6, 5, 12);
  g.restore();
  const glint = (t * 0.6) % 1;
  b.glowOver(-50 + glint * 160, Math.sin(angle) * (glint * 160 - 50), 24, 24, '#ffffff', Math.sin(glint * Math.PI) * 0.8);
}

function starShape(g: CanvasRenderingContext2D, color: string, r: number, waist: number, turn = 0): void {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = turn + (i / 8) * TAU;
    const d = i % 2 === 0 ? r : r * waist;
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

const PAINTERS: Record<PropKind, PropPainter> = {
  armorPile(b) {
    const { g } = b;
    disc(g, 'rgba(4, 2, 8, 0.6)', 0, 2, 92, 10);
    poly(g, '#2a141c', [-84, 0, -66, -26, -34, -34, -18, 0]);
    poly(g, '#5a1d2a', [-74, -4, -60, -24, -38, -30, -44, -6]);
    poly(g, '#351822', [20, 0, 34, -34, 70, -30, 88, 0]);
    poly(g, '#7a2636', [34, -6, 42, -30, 64, -27, 60, -8]);
    poly(g, '#20121a', [-36, 0, -30, -22, 28, -26, 40, 0]);
    line(g, '#ff1e42', 2, [-26, -8, -8, -14, 4, -6, 20, -16]);
    helmet(g, 0, -20, 0.95);
    poly(g, '#c98a12', [-92, 0, -84, -8, -70, 0]);
    b.glow(0, -30, 100, 50, '#ff1e42', 0.2 + Math.sin(b.t * 3) * 0.06);
  },

  blackout(b, p) {
    const flicker = p.age < 0.28 ? (Math.floor(p.age * 22) % 2 === 0 ? 0.85 : 0.2) : 0;
    const settled = 0.74 - 0.42 * ramp(p.age, 0.9, 2);
    faded(b.g, flicker || settled, () => rect(b.g, '#02030a', -1000, -1000, 2000, 2000));
  },

  bridge(b, p) {
    const { g, t } = b;
    const built = p.progress;
    const left = -480;
    const span = 960 * built;
    // River under the deck, with the sun on it
    rect(g, '#2b2a4a', left, 14, 960, 60);
    for (let i = 0; i < 26; i++) {
      const w = 14 + hash01(i * 3.1) * 40;
      const x = left + ((hash01(i * 5.7) * 960 + t * 9 * (1 + (i % 3))) % 960);
      faded(g, 0.35 + 0.35 * Math.sin(t * 2 + i), () => rect(g, '#ffc27a', x, 20 + (i % 9) * 5, w, 2));
    }
    g.save();
    g.beginPath();
    g.rect(left, -220, span, 260);
    g.clip();
    for (let x = left; x < 480; x += 96) {
      line(g, '#2c1822', 10, [x, 0, x + 48, -112, x + 96, 0]);
      line(g, '#a35b3c', 3, [x - 2, -2, x + 46, -114, x + 94, -2]);
      disc(g, '#e08a4c', x + 48, -112, 6);
    }
    rect(g, '#2c1822', left, -122, 960, 14);
    rect(g, '#e08a4c', left, -122, 960, 3);
    rect(g, '#3a262c', left, 0, 960, 16);
    rect(g, '#d98a50', left, 0, 960, 3);
    for (let x = left + 12; x < 480; x += 24) rect(g, '#e8b080', x, 8, 3, 3);
    g.restore();
    if (built < 1) {
      const x = left + span;
      b.glowOver(x, -30, 60, 110, '#ffb347', 0.55);
      for (let i = 0; i < 10; i++) {
        const k = (t * 1.8 + hash01(i * 9)) % 1;
        rect(g, '#ffe08a', x + (hash01(i * 4) - 0.5) * 90 * k, -60 + k * 90 * hash01(i), 3, 3);
      }
    }
  },

  burningScroll(b, p) {
    const { g, t } = b;
    const h = 150;
    const burnt = ramp(p.progress, 0.32, 0.95) * h;
    const edge = h / 2 - burnt;
    g.save();
    g.beginPath();
    g.moveTo(-60, -90);
    g.lineTo(60, -90);
    for (let i = 0; i <= 12; i++) g.lineTo(60 - i * 10, edge + Math.sin(i * 2.4 + t * 3) * 5);
    g.closePath();
    g.clip();
    rect(g, '#d9c08c', -48, -h / 2, 96, h);
    rect(g, '#efdcae', -42, -h / 2 + 5, 84, h - 10);
    for (let i = 0; i < 5; i++) rect(g, '#3a2a24', 26 - i * 13, -54, 4, 60 + hash01(i * 3) * 28);
    // The clan seal, signed in green
    rect(g, '#b3182e', -38, 24, 26, 26);
    line(g, '#efdcae', 3, [-32, 44, -25, 30, -18, 44]);
    line(g, '#1f7a4c', 4, [4, 36, 16, 28, 26, 40, 36, 30]);
    if (burnt > 0) rect(g, 'rgba(40, 16, 8, 0.75)', -60, edge - 9, 120, 12);
    g.restore();
    rect(g, '#5a3a22', -56, -h / 2 - 8, 112, 9);
    if (burnt > 0 && edge > -h / 2) {
      for (let i = -2; i <= 2; i++) paintFlame(b, i * 20, edge + 6, 0.55 + (i % 2 === 0 ? 0.14 : 0));
      b.glowOver(0, edge, 90, 40, '#ff8a2a', 0.5);
    }
  },

  citadelGate(b, p) {
    const { g } = b;
    const cut = ramp(p.age, 0.85, 2.2);
    const drawGate = (): void => {
      rect(g, '#2a0f1a', -230, -290, 460, 290);
      rect(g, '#c98a12', -230, -290, 460, 5);
      for (const side of [-1, 1]) {
        const x = side < 0 ? -212 : 6;
        rect(g, '#5a2234', x, -276, 206, 276);
        for (let i = 0; i < 4; i++) rect(g, '#401828', x + 2 + i * 51, -276, 4, 276);
        rect(g, '#8a3448', x, -276, 206, 9);
        rect(g, '#8a3448', x, -128, 206, 7);
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) disc(g, '#c98a12', x + 30 + c * 49, -240 + r * 62, 6);
        }
        rect(g, '#ff1e42', side < 0 ? -20 : 12, -150, 8, 34);
      }
      rect(g, '#070309', -5, -276, 10, 276);
    };
    const half = (upper: boolean): void => {
      g.beginPath();
      g.moveTo(-260, upper ? -330 : 20);
      g.lineTo(260, upper ? -330 : 20);
      g.lineTo(260, -170);
      g.lineTo(-260, -60);
      g.closePath();
      g.clip();
      drawGate();
    };
    faded(g, 1 - ramp(cut, 0.55, 1), () => {
      g.save();
      g.translate(cut * cut * 150, cut * cut * 240);
      g.rotate(cut * 0.24);
      half(true);
      g.restore();
    });
    faded(g, 1 - ramp(cut, 0.6, 1), () => {
      g.save();
      g.translate(-cut * 26, cut * 16);
      half(false);
      g.restore();
    });
    if (cut > 0) b.glowOver(0, -115, 280 * (1 - cut * 0.4), 60, '#00e5ff', (1 - cut) * 0.8);
  },

  cityLights(b, p) {
    const { g, t } = b;
    for (let i = 0; i < 22; i++) {
      const w = 34 + hash01(i * 2.7) * 26;
      const h = 60 + hash01(i * 5.1) * 150;
      const x = -470 + i * 44;
      rect(g, '#070b1d', x, -h, w, h + 90);
      rect(g, '#141c3a', x, -h, w, 3);
      for (let wy = -h + 12; wy < 60; wy += 15) {
        for (let wx = x + 6; wx < x + w - 7; wx += 11) {
          const seed = hash01(wx * 1.7 + wy * 3.3);
          // The low, crowded districts near the ground wake up first
          const wake = ramp(-wy, -60, 200) * 0.62 + seed * 0.3;
          const lit = p.progress > wake;
          const pop = lit && p.progress - wake < 0.04;
          rect(g, pop ? '#ffffff' : lit ? (seed > 0.6 ? '#ffd98a' : seed > 0.25 ? '#ffb35c' : '#8af7ff') : '#10162e', wx, wy, 6, 7);
        }
      }
    }
    b.glowOver(0, 30, 520, 60 + p.progress * 150, '#ffb35c', p.progress * (0.34 + Math.sin(t * 2) * 0.03));
  },

  coins(b, p) {
    const { g, t } = b;
    rect(g, '#4a2a1c', -230, 0, 460, 90);
    rect(g, '#8a5230', -230, 0, 460, 8);
    // Old tabs on a spike, one torn off as each stack lands
    rect(g, '#cfd6e6', 128, -86, 4, 86);
    const left = Math.round(8 * (1 - p.progress));
    for (let i = 0; i < left; i++) {
      rect(g, i % 2 ? '#fff3d6' : '#e6d3a4', 100 + (i % 3) * 4, -12 - i * 9, 58, 7);
      rect(g, '#b3182e', 108 + (i % 3) * 4, -10 - i * 9, 26, 2);
    }
    const count = Math.floor(p.progress * 46);
    for (let i = 0; i < count; i++) {
      const column = i % 7;
      const row = Math.floor(i / 7);
      const x = -150 + column * 32 + (hash01(i * 3) - 0.5) * 6;
      const y = -6 - row * 9;
      disc(g, '#7a4a0c', x, y + 2, 15, 6);
      disc(g, '#ffd447', x, y, 15, 6);
      disc(g, '#fff3b0', x - 3, y - 1, 6, 2);
    }
    if (p.progress < 1) {
      for (let i = 0; i < 6; i++) {
        const k = (t * 1.5 + i / 6) % 1;
        disc(g, '#ffd447', -140 + hash01(i * 7) * 190, -190 + k * k * 170, 9, 9 * Math.abs(Math.cos(t * 9 + i)));
      }
    }
    b.glow(-50, -30, 170, 80, '#ffc23c', 0.4);
  },

  crackedPillars(b, p) {
    const { g } = b;
    for (const side of [-1, 1]) {
      const x = side * 310;
      const lean = side * p.progress * 0.1;
      g.save();
      g.translate(x, 0);
      rect(g, '#1c0c14', -40, -16, 80, 18);
      rect(g, '#3a1420', -30, -96, 60, 82);
      g.translate(0, -96 + p.progress * 16);
      g.rotate(lean);
      rect(g, '#3a1420', -30, -300, 60, 300);
      rect(g, '#5a2030', -30, -300, 10, 300);
      rect(g, '#1c0c14', 18, -300, 12, 300);
      line(g, '#0a0408', 4, [-26, -40, -6, -74, -14, -112, 12, -150, 2, -196, 24, -232]);
      line(g, '#ff5a2a', 2, [-26, -40, -6, -74, -14, -112, 12, -150, 2, -196, 24, -232]);
      g.restore();
      b.glow(x, -100, 60, 40, '#ff4a1a', 0.35 + p.progress * 0.3);
    }
  },

  dayCounter(b, p) {
    const { t } = b;
    const day = 1 + Math.min(10, Math.floor(p.progress * 11));
    const within = (p.progress * 11) % 1;
    b.glow(0, 0, 150, 110, '#7dd3fc', 0.35);
    b.crisp((ctx) => {
      ctx.textAlign = 'center';
      ctx.font = 'italic 34px Impact, "Arial Narrow", sans-serif';
      ctx.fillStyle = '#9ecbff';
      ctx.fillText('DAY', 0, -34);
      const pop = 1 + 0.25 * (1 - ramp(within, 0, 0.3)) * (p.progress < 1 ? 1 : 0);
      ctx.save();
      ctx.scale(pop, pop);
      ctx.font = 'italic 112px Impact, "Arial Narrow", sans-serif';
      ctx.fillStyle = day === 11 ? '#ffe9a8' : '#ffffff';
      ctx.fillText(String(day), 0, 66);
      ctx.restore();
      for (let i = 0; i < 11; i++) {
        ctx.fillStyle = i < day ? '#c04dff' : 'rgba(255, 255, 255, 0.18)';
        ctx.fillRect(-77 + i * 14, 88 + Math.sin(t * 3 + i) * (i < day ? 1.5 : 0), 10, 7);
      }
    });
  },

  debris(b) {
    const { g, t } = b;
    for (let i = 0; i < 16; i++) {
      const k = (t * (0.45 + hash01(i * 2.3) * 0.4) + hash01(i * 6.1)) % 1;
      const x = (hash01(i * 9.7) - 0.5) * 900;
      const y = -520 + k * k * 540;
      const s = 6 + hash01(i * 4.4) * 15;
      g.save();
      g.translate(x, y);
      g.rotate(t * (hash01(i) - 0.5) * 9);
      poly(g, i % 3 ? '#2b1119' : '#471a28', [-s, -s * 0.6, s * 0.4, -s, s, s * 0.3, -s * 0.2, s]);
      g.restore();
    }
  },

  ember(b) {
    const { g, t } = b;
    const pulse = 1 + Math.sin(t * 3.2) * 0.14;
    b.glow(0, 0, 120 * pulse, 120 * pulse, '#ff7a2a', 0.65);
    disc(g, '#ff5a1f', 0, 0, 13 * pulse);
    disc(g, '#ffb347', 0, 0, 9 * pulse);
    disc(g, '#fff6d0', -1, -1, 4 * pulse);
    for (let i = 0; i < 9; i++) {
      const k = (t * 0.4 + hash01(i * 3.7)) % 1;
      const a = i * 0.7 + t * 0.6;
      faded(g, 1 - k, () =>
        rect(g, '#ffd447', Math.cos(a) * (14 + k * 30), Math.sin(a) * 8 - k * 52, 3, 3),
      );
    }
  },

  equations(b, p) {
    const { t } = b;
    const lines = ['F = G m1 m2 / r^2', 'e = c / a = 0.0167', 'T^2 = 4 pi^2 a^3 / GM', 'v = sqrt(2GM / r)', 'r = 2GM / c^2', 'where are you'];
    b.crisp((ctx) => {
      ctx.textAlign = 'left';
      const letters = p.progress * lines.join('').length * 1.15;
      let used = 0;
      lines.forEach((text, i) => {
        const shown = Math.max(0, Math.min(text.length, Math.floor(letters - used)));
        used += text.length;
        if (shown === 0) return;
        ctx.font = `${i === 5 ? 'italic ' : ''}700 ${i % 2 ? 19 : 23}px Consolas, "Courier New", monospace`;
        ctx.fillStyle = i === 5 ? '#ffe9a8' : i % 2 ? '#8af7ff' : '#d9b3ff';
        ctx.fillText(text.slice(0, shown), -120 + (i % 3) * 16, -92 + i * 36 + Math.sin(t + i) * 2);
      });
      ctx.strokeStyle = 'rgba(192, 77, 255, 0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(60, 10, 90 + i * 46, 34 + i * 18, -0.3, 0, TAU * clamp01(p.progress * 1.6 - i * 0.2));
        ctx.stroke();
      }
    });
    b.glow(30, 0, 200, 130, '#8f7bff', 0.28);
  },

  flame(b) {
    paintFlame(b, 0, 0, 1);
  },

  furnace(b, p) {
    const { g, t } = b;
    const heat = 0.75 + Math.sin(t * 5) * 0.08;
    poly(g, '#1a100e', [-118, 0, -108, -196, -70, -246, 70, -246, 108, -196, 118, 0]);
    poly(g, '#3a2018', [-104, 0, -96, -190, -62, -234, 62, -234, 96, -190, 104, 0]);
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 6; c++) rect(g, '#25140f', -92 + c * 33 + (r % 2) * 12, -218 + r * 24, 26, 3);
    }
    g.save();
    g.beginPath();
    g.moveTo(-66, -14);
    g.lineTo(-66, -112);
    g.quadraticCurveTo(0, -196, 66, -112);
    g.lineTo(66, -14);
    g.closePath();
    g.clip();
    rect(g, '#c9330f', -70, -200, 140, 200);
    rect(g, '#ff7a1f', -70, -128, 140, 128);
    // The armor softens and sinks into the melt
    g.save();
    g.translate(0, -58 + p.progress * 62);
    g.scale(1 + p.progress * 0.35, 1 - p.progress * 0.45);
    helmet(g, 0, 10, 1.25);
    g.restore();
    for (let i = 0; i < 8; i++) {
      const x = -66 + i * 19;
      const h = 34 + Math.sin(t * 4 + i * 1.7) * 9;
      disc(g, i % 2 ? '#ffd447' : '#ff9a2a', x, -10, 17, h * 0.62);
    }
    rect(g, '#fff0b8', -70, -24, 140, 12);
    g.restore();
    b.glowOver(0, -80, 230, 190, '#ff7a1f', heat * 0.62);
  },

  gymDoor(b, p) {
    const { g, t } = b;
    rect(g, '#20131a', -78, -226, 156, 226);
    rect(g, '#7a3c22', -64, -200, 128, 200);
    for (let i = 0; i < 4; i++) rect(g, '#5a2a18', -60 + i * 32, -196, 3, 196);
    poly(g, '#8a2a22', [-104, -222, 0, -262, 104, -222]);
    poly(g, '#c94a2c', [-104, -222, 0, -262, 6, -254, -88, -222]);
    // Tiger mark on the sign
    rect(g, '#ffb020', -44, -190, 88, 34);
    for (let i = 0; i < 5; i++) poly(g, '#2a1408', [-36 + i * 17, -190, -28 + i * 17, -190, -34 + i * 17, -168 + (i % 2) * 6]);
    disc(g, '#ffd447', 48, -92, 5);
    // The champion's wraps, hung from a nail
    const drop = p.progress;
    rect(g, '#cfd6e6', -3, -146, 6, 6);
    for (const side of [-1, 1]) {
      const sway = Math.sin(t * 1.7 + side) * 4;
      const len = 26 + drop * 70;
      poly(g, side < 0 ? '#e62e3d' : '#ff5a4a', [
        side * 3, -142, side * 12, -142, side * 17 + sway, -142 + len, side * 7 + sway, -142 + len + 6,
      ]);
    }
    // The leak, and the bucket under it
    const k = (t * 0.9) % 1;
    rect(g, '#8ad4ff', 92, -214 + k * k * 190, 3, 9);
    poly(g, '#5a6478', [76, -28, 112, -28, 106, 0, 82, 0]);
    disc(g, '#8ad4ff', 94, -28, 18, 4);
    faded(g, k < 0.2 ? 1 - k * 5 : 0, () => disc(g, '#e6f7ff', 94, -30, 8 + k * 50, 3 + k * 8));
    b.glow(0, -170, 90, 50, '#ffb020', 0.35);
  },

  handWraps(b, p) {
    const { g, t } = b;
    const off = p.progress;
    b.glow(0, -20, 150, 130, '#ffb347', 0.35);
    // Forearm and fist
    poly(g, '#8a4a28', [-30, 130, -26, 10, 26, 10, 32, 130]);
    poly(g, '#c97a45', [-24, 130, -21, 10, 10, 10, 16, 130]);
    poly(g, '#7a3e20', [-50, -40, -40, -62, 40, -62, 50, -40, 46, 8, 28, 20, -28, 20, -46, 8]);
    poly(g, '#c97a45', [-46, -38, -38, -58, 34, -58, 42, -38, 38, 4, 24, 15, -26, 15, -42, 4]);
    for (let i = 0; i < 4; i++) {
      disc(g, '#e6a56c', -30 + i * 20, -48, 9, 8);
      rect(g, '#dd9259', -38 + i * 20, -48, 16, 26);
      rect(g, '#7a3e20', -22 + i * 20, -46, 3, 26);
    }
    poly(g, '#7a3e20', [-50, -16, -40, -24, 20, -20, 28, -10, 18, 0, -42, 2]);
    poly(g, '#e09a62', [-46, -14, -38, -20, 18, -17, 23, -10, 16, -4, -40, -2]);
    // Bands come off from the knuckles down
    for (let i = 0; i < 9; i++) {
      if (i / 9 < off) continue;
      const y = -2 + i * 13;
      const w = i < 2 ? 44 : 33;
      poly(g, i % 2 ? '#e62e3d' : '#b81a30', [-w, y, w, y - 7, w, y + 6, -w, y + 13]);
    }
    const startY = -4 + off * 112;
    g.strokeStyle = '#e62e3d';
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(30, startY);
    const len = 40 + off * 210;
    for (let i = 1; i <= 14; i++) {
      const u = i / 14;
      g.lineTo(30 + u * len * 0.75, startY + Math.sin(u * 7 + t * 2) * 13 + u * u * 90);
    }
    g.stroke();
  },

  lanterns(b, p) {
    const { g, t } = b;
    const color = p.color ?? '#ff5a3c';
    const points: number[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8 - 0.5;
      points.push(u * 720, 40 * (1 - 4 * u * u));
    }
    line(g, '#140c18', 2, points);
    for (let i = 1; i < 8; i++) {
      paintLantern(b, points[i * 2] + Math.sin(t * 1.4 + i) * 3, points[i * 2 + 1] + 20, 1, color);
    }
  },

  lightning(b) {
    const { g, t } = b;
    const beat = Math.floor(t * 13);
    b.glow(0, 0, 170, 150, '#00f5d4', 0.4 + hash01(beat) * 0.3);
    for (let i = 0; i < 6; i++) {
      if (hash01(beat * 1.3 + i * 7) < 0.3) continue;
      const a = hash01(beat * 0.7 + i * 3.1) * TAU;
      const reach = 90 + hash01(beat + i) * 130;
      const points = [0, 0];
      for (let s = 1; s <= 6; s++) {
        const d = (s / 6) * reach;
        const off = (hash01(beat * 3 + i * 11 + s) - 0.5) * 42;
        points.push(Math.cos(a) * d - Math.sin(a) * off, Math.sin(a) * d * 0.8 + Math.cos(a) * off);
      }
      line(g, '#00c9b0', 6, points);
      line(g, '#eafffb', 2, points);
    }
  },

  lotus(b, p) {
    const { g, t } = b;
    const open = ramp(p.progress, 0.12, 1);
    const eased = open * open * (3 - 2 * open);
    disc(g, 'rgba(255, 255, 255, 0.5)', 0, 2, 74, 12);
    disc(g, '#8a6a5a', 0, 1, 20 + eased * 26, 5 + eased * 4);
    line(g, '#3a9a6a', 5, [0, 0, 2, -22 - eased * 16]);
    disc(g, '#2f8a5c', -22 * eased, -3, 20 * eased, 6);
    disc(g, '#46b07a', 24 * eased, -2, 18 * eased, 5);
    b.glow(0, -56, 60 + 130 * eased, 60 + 110 * eased, '#ff9ec4', 0.2 + eased * 0.45);
    b.glow(0, -50, 40 + 50 * eased, 40 + 40 * eased, '#ffd98a', eased * 0.6);
    const cy = -26 - eased * 16;
    const ring = (count: number, spread: number, len: number, wide: number, color: string): void => {
      for (let i = 0; i < count; i++) {
        const u = count === 1 ? 0 : i / (count - 1) - 0.5;
        const a = u * spread * eased;
        g.save();
        g.translate(0, cy);
        g.rotate(a);
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, 6);
        g.quadraticCurveTo(-wide, -len * 0.5, 0, -len);
        g.quadraticCurveTo(wide, -len * 0.5, 0, 6);
        g.fill();
        g.restore();
      }
    };
    ring(7, 3, 48, 15, '#e0669a');
    ring(6, 2.2, 45, 13, '#ff9ec4');
    ring(5, 1.4, 40, 11, '#ffd1e2');
    ring(1, 0, 34, 8, '#fff2f6');
    if (eased > 0.6) disc(g, '#ffd447', 0, cy - 8, 8 * eased, 5 * eased);
    for (let i = 0; i < 8; i++) {
      const k = (t * 0.35 + hash01(i * 5.3)) % 1;
      faded(g, eased * (1 - k), () =>
        rect(g, '#ffe9a8', (hash01(i * 8.1) - 0.5) * 90, cy - 10 - k * 84, 3, 3),
      );
    }
  },

  moon(b, p) {
    const { g } = b;
    const color = p.color ?? '#fff8e2';
    b.glow(0, 0, 230, 230, color, 0.5);
    disc(g, color, 0, 0, 62);
    faded(g, 0.16, () => {
      disc(g, '#5a6488', -20, -14, 16, 13);
      disc(g, '#5a6488', 20, 12, 20, 15);
      disc(g, '#5a6488', -8, 30, 11, 8);
      disc(g, '#5a6488', 26, -28, 8);
    });
  },

  novaStar(b, p) {
    const { g, t } = b;
    const k = p.progress;
    const pulse = 1 + Math.sin(t * 4) * 0.07;
    const r = (18 + 105 * k * (2 - k)) * pulse;
    b.glow(0, 0, r * 2.6, r * 2.6, '#c9a6ff', 0.7);
    b.glow(0, 0, r * 1.2, r * 1.2, '#ffffff', 0.7);
    starShape(g, '#8f7bff', r * 1.05, 0.16, t * 0.12);
    starShape(g, '#e6d6ff', r * 1.3, 0.1);
    starShape(g, '#ffffff', r * 0.75, 0.2);
    for (let i = 0; i < 2; i++) {
      const w = (k * 1.4 + i * 0.5 + t * 0.12) % 1;
      faded(g, (1 - w) * 0.6 * k, () => {
        g.strokeStyle = '#d9c4ff';
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(0, 0, 60 + w * 300, 24 + w * 110, 0, 0, TAU);
        g.stroke();
      });
    }
  },

  offerCards(b, p) {
    const { g, t } = b;
    const colors = ['#00e5ff', '#ff3df2', '#ffd447', '#38f5a5', '#ff5a26'];
    for (let i = 0; i < 9; i++) {
      const pop = ramp(p.age, i * 0.2, i * 0.2 + 0.25);
      if (pop <= 0) continue;
      const x = -180 + (i % 3) * 175 + (hash01(i * 3.3) - 0.5) * 34;
      const y = -96 + Math.floor(i / 3) * 88 + Math.sin(t * 1.5 + i * 1.9) * 6;
      const color = colors[i % colors.length];
      b.glow(x, y, 88, 56, color, 0.3 * pop);
      g.save();
      g.translate(x, y);
      g.scale(pop * 1.02, pop * 1.02);
      g.rotate((hash01(i * 7) - 0.5) * 0.16);
      rect(g, color, -68, -34, 136, 68);
      rect(g, '#0a1024', -64, -30, 128, 60);
      rect(g, color, -64, -30, 128, 9);
      // Icon: belt, coin, or tower, with unread lines beside it
      if (i % 3 === 0) {
        rect(g, '#c98a12', -56, -6, 46, 14);
        disc(g, '#ffe08a', -33, 1, 12);
      } else if (i % 3 === 1) {
        disc(g, '#ffd447', -34, 3, 15);
        rect(g, '#7a4a0c', -36, -6, 4, 18);
      } else {
        rect(g, '#9ecbff', -44, -14, 20, 38);
        for (let w = 0; w < 6; w++) rect(g, '#ffd98a', -40 + (w % 2) * 9, -9 + Math.floor(w / 2) * 11, 4, 5);
      }
      rect(g, '#ffffff', -2, -10, 56, 6);
      rect(g, '#8fa4d0', -2, 2, 44, 4);
      rect(g, '#8fa4d0', -2, 11, 50, 4);
      disc(g, '#ff2e4c', 66, -32, 9);
      g.restore();
    }
  },

  openGates(b, p) {
    const { g } = b;
    const k = p.progress * p.progress * (3 - 2 * p.progress);
    for (const side of [-1, 1]) {
      const inner = side * k * 330;
      const outer = side * (330 + k * 170);
      poly(g, '#12080f', [inner, -400, outer, -400, outer, 20, inner, 20]);
      poly(g, '#2c1320', [inner + side * 10, -390, outer, -390, outer, 10, inner + side * 10, 10]);
      for (let r = 0; r < 5; r++) disc(g, '#8a6420', inner + side * 34, -350 + r * 78, 7);
      line(g, '#dfe8ff', 3, [inner, -400, inner, 0]);
    }
    b.glow(0, -190, 60 + k * 300, 260, '#cfdcff', 0.35 * (1 - k * 0.5));
  },

  ramenStall(b) {
    const { g, t } = b;
    for (const x of [-128, 118]) rect(g, '#3a2018', x, -240, 10, 240);
    rect(g, '#5a2a1c', -150, -252, 300, 16);
    for (let i = 0; i < 6; i++) {
      const sway = Math.sin(t * 1.6 + i) * 3;
      poly(g, i % 2 ? '#b3182e' : '#d62a3e', [
        -132 + i * 44, -236, -90 + i * 44, -236, -92 + i * 44 + sway, -196, -130 + i * 44 + sway, -196,
      ]);
      disc(g, '#fff0d6', -111 + i * 44 + sway * 0.5, -216, 7);
    }
    rect(g, '#2a1610', -150, -66, 300, 74);
    rect(g, '#7a4426', -150, -66, 300, 56);
    for (let i = 0; i < 8; i++) rect(g, '#5a2f1a', -150 + i * 40, -58, 3, 48);
    rect(g, '#c98a50', -160, -74, 320, 10);
    for (const [x, s] of [[-66, 1], [62, 0.92]] as const) {
      poly(g, '#d62a3e', [x - 26 * s, -96, x + 26 * s, -96, x + 14 * s, -74, x - 14 * s, -74]);
      rect(g, '#fff0d6', x - 26 * s, -98, 52 * s, 4);
      disc(g, '#ffc86a', x, -98, 22 * s, 4);
      disc(g, '#fff6e0', x + 7 * s, -101, 7 * s, 4);
      steam(b, x, -104, x * 0.01 + 1);
    }
    line(g, '#d9a066', 3, [-92, -100, -44, -112]);
    line(g, '#d9a066', 3, [-92, -104, -44, -118]);
    paintLantern(b, -140, -190, 1.1, '#ff5a3c');
    paintLantern(b, 140, -190, 1.1, '#ff5a3c');
    b.glow(0, -120, 190, 110, '#ffb35c', 0.35);
  },

  relicBlade(b, p) {
    paintBlade(b, p.color ?? '#ff1e42', -0.3);
  },

  restingBlade(b, p) {
    paintBlade(b, p.color ?? '#ff1e42', 0);
  },

  riceBowl(b) {
    const { g } = b;
    poly(g, '#3c4454', [-46, 0, -38, -20, 38, -20, 46, 0]);
    rect(g, '#5a6478', -40, -23, 80, 5);
    poly(g, '#2a4f8a', [-24, -44, 24, -44, 14, -23, -14, -23]);
    rect(g, '#8ab4ff', -24, -46, 48, 3);
    disc(g, '#ffffff', 0, -47, 20, 11);
    disc(g, '#dfe6f2', 6, -45, 9, 5);
    line(g, '#c98a50', 3, [8, -52, 30, -72]);
    line(g, '#c98a50', 3, [2, -53, 22, -76]);
    steam(b, -4, -58, 0.3);
    b.glow(0, -40, 60, 44, '#ffe0a8', 0.32);
  },

  shatter(b, p) {
    const { g } = b;
    const k = p.progress;
    const color = p.color ?? '#9b7bff';
    b.glowOver(0, 0, 120 + k * 200, 120 + k * 160, color, (1 - k) * 0.7);
    for (let i = 0; i < 34; i++) {
      const a = hash01(i * 3.7) * TAU;
      const d = (30 + hash01(i * 8.3) * 250) * (1 - (1 - k) * (1 - k));
      const s = 6 + hash01(i * 5.9) * 17;
      g.save();
      g.translate(Math.cos(a) * d * 0.8 + (hash01(i) - 0.5) * 50, Math.sin(a) * d * 0.7 + (hash01(i * 2) - 0.5) * 130 + k * k * 60);
      g.rotate(k * 7 * (hash01(i * 1.9) - 0.5));
      faded(g, 1 - k, () => {
        poly(g, color, [-s, -s * 0.4, s * 0.3, -s, s, s * 0.6]);
        poly(g, '#0b0716', [-s * 0.7, -s * 0.3, s * 0.2, -s * 0.7, s * 0.7, s * 0.4]);
      });
      g.restore();
    }
  },

  sirens(b) {
    const { g, t } = b;
    for (let i = 0; i < 5; i++) {
      const x = -340 + i * 170;
      const y = i % 2 ? 24 : 0;
      const turn = t * 5 + i * 1.3;
      const face = Math.cos(turn);
      b.glow(x + face * 40, y, 110, 46, i % 2 ? '#ffd447' : '#ff2e4c', 0.35 + 0.3 * Math.abs(face));
      rect(g, '#1a1020', x - 18, y + 12, 36, 9);
      disc(g, '#8a1226', x, y + 2, 15, 16);
      disc(g, '#ff5a6e', x + face * 7, y + 1, 7, 11);
      // The happy note
      const k = (t * 0.6 + i * 0.21) % 1;
      const nx = x + 26 + Math.sin(t * 2 + i) * 9;
      const ny = y - 14 - k * 62;
      faded(g, Math.sin(k * Math.PI), () => {
        disc(g, '#fff3b0', nx, ny, 7, 5);
        rect(g, '#fff3b0', nx + 5, ny - 25, 3, 25);
        poly(g, '#fff3b0', [nx + 8, ny - 25, nx + 19, ny - 16, nx + 8, ny - 15]);
      });
    }
  },

  skyrail(b, p) {
    const { g, t } = b;
    // The rail stays put while the train moves along it
    const rail = -p.x;
    rect(g, '#141a33', rail - 60, 6, 1100, 14);
    rect(g, '#5fd6ff', rail - 60, 6, 1100, 3);
    for (let i = 0; i < 7; i++) rect(g, '#0e1328', rail + 30 + i * 160, 20, 20, 110);
    b.glow(250, -36, 220, 70, '#9ff6ff', 0.6 + Math.sin(t * 24) * 0.05);
    for (let i = 0; i < 7; i++) {
      const y = -78 + i * 13;
      const w = 90 + hash01(i * 3 + Math.floor(t * 14)) * 190;
      faded(g, 0.55, () => rect(g, i % 2 ? '#c04dff' : '#00e5ff', -430 - w, y, w, 3));
    }
    poly(g, '#0d1226', [-430, -88, 130, -88, 214, -44, 232, 0, 222, 8, -430, 8]);
    poly(g, '#e8f1ff', [-430, -84, 126, -84, 206, -44, 222, -12, -430, -12]);
    rect(g, '#00c9ec', -430, -30, 640, 6);
    rect(g, '#c04dff', -430, -20, 648, 4);
    for (let i = 0; i < 12; i++) {
      rect(g, '#16204a', -418 + i * 43, -72, 34, 28);
      rect(g, '#ffe9a8', -415 + i * 43, -69, 28, 22);
      // A few passengers on the last train
      if (hash01(i * 4.1) > 0.45) {
        disc(g, '#4a3a5a', -402 + i * 43, -58, 5);
        rect(g, '#4a3a5a', -408 + i * 43, -54, 12, 7);
      }
    }
    poly(g, '#16204a', [112, -74, 130, -74, 186, -44, 112, -44]);
    b.glowOver(228, -16, 120, 40, '#eaffff', 0.75);
  },

  slashLine(b, p) {
    const { g } = b;
    const k = p.progress;
    const color = p.color ?? '#ffffff';
    const reach = 380 * ramp(k, 0, 0.22);
    const width = 13 * (1 - ramp(k, 0.3, 1));
    g.save();
    g.rotate(-0.23);
    poly(g, color, [-reach, 0, 0, -width * 1.6, reach, 0, 0, width * 1.6]);
    poly(g, '#ffffff', [-reach * 0.9, 0, 0, -width * 0.7, reach * 0.9, 0, 0, width * 0.7]);
    g.restore();
    b.glowOver(0, 0, 320, 80, color, (1 - k) * 0.65);
  },

  smokeBurst(b, p) {
    const { g } = b;
    const k = p.progress;
    for (let i = 0; i < 34; i++) {
      const a = i * 2.4;
      const d = (0.3 + 0.7 * k * (2 - k)) * (16 + hash01(i * 6.7) * 96);
      const r = (11 + hash01(i * 3.1) * 19) * (1 + k * 0.7);
      faded(g, (1 - k * k) * 0.95, () =>
        disc(g, i % 5 === 0 ? '#2f6a52' : i % 2 ? '#2a3246' : '#465069', Math.cos(a) * d, Math.sin(a) * d * 0.9 - k * 40, r),
      );
    }
    b.glow(0, 0, 120, 110, '#10ff88', (1 - k) * 0.5);
  },

  starMap(b, p) {
    const { g, t } = b;
    const k = p.progress * (2 - p.progress);
    const color = '#8af7ff';
    faded(g, 0.18 * k, () => poly(g, color, [-6, 160, 6, 160, 170 * k, 0, -170 * k, 0]));
    b.glow(0, 0, 210 * k, 130 * k, '#8f7bff', 0.5);
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate(t * 0.14 * (i % 2 ? 1 : -1));
      g.scale(k, k);
      g.strokeStyle = i % 2 ? '#c9a6ff' : color;
      g.lineWidth = 2;
      if (i === 2) g.setLineDash([10, 8]);
      g.beginPath();
      g.ellipse(0, 0, 60 + i * 38, 26 + i * 21, 0, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      const a = t * (0.8 - i * 0.14) + i * 2;
      disc(g, '#ffffff', Math.cos(a) * (60 + i * 38), Math.sin(a) * (26 + i * 21), 5);
      g.restore();
    }
    const nodes = [-110, -40, -62, 24, -10, -52, 48, 14, 92, -46, 126, 20];
    line(g, 'rgba(138, 247, 255, 0.75)', 2, nodes.map((v) => v * k));
    for (let i = 0; i < nodes.length; i += 2) {
      disc(g, '#ffffff', nodes[i] * k, nodes[i + 1] * k, 4 + Math.sin(t * 3 + i) * 1);
    }
    // The star nobody named
    g.save();
    g.translate(48 * k, 14 * k);
    starShape(g, '#ffe9a8', 19 + Math.sin(t * 4) * 3, 0.22);
    g.restore();
    b.glowOver(48 * k, 14 * k, 44, 44, '#ffe9a8', 0.7);
  },

  sunburst(b, p) {
    const { g, t } = b;
    const k = p.progress * (2 - p.progress);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + t * 0.16;
      const r = 760 * k;
      faded(g, 0.3, () =>
        poly(g, i % 2 ? '#ffd447' : '#ff8a3d', [0, 0, Math.cos(a) * r, Math.sin(a) * r, Math.cos(a + 0.17) * r, Math.sin(a + 0.17) * r]),
      );
    }
    disc(g, '#ff9a3c', 0, 0, 98 * k);
    disc(g, '#ffd98a', 0, 0, 82 * k);
    disc(g, '#fff6da', 0, 0, 62 * k);
    b.glow(0, 0, 420 * k, 360 * k, '#ffb347', 0.75);
  },

  teaCup(b) {
    const { g } = b;
    rect(g, '#5a3a2a', -34, -34, 68, 6);
    rect(g, '#3a241a', -28, -28, 6, 28);
    rect(g, '#3a241a', 22, -28, 6, 28);
    poly(g, '#e8f1ff', [-11, -52, 11, -52, 8, -34, -8, -34]);
    rect(g, '#7dd3fc', -11, -47, 22, 3);
    disc(g, '#8ac46a', 0, -52, 10, 2.5);
    steam(b, 0, -56, 0.6);
  },

  throne(b) {
    const { g, t } = b;
    b.glow(0, -130, 150, 170, '#d1123a', 0.22 + Math.sin(t * 1.5) * 0.04);
    poly(g, '#0e060c', [-92, 0, -80, -34, 80, -34, 92, 0]);
    poly(g, '#1c0d16', [-62, -30, -56, -210, -82, -262, -34, -232, 0, -292, 34, -232, 82, -262, 56, -210, 62, -30]);
    poly(g, '#3c1624', [-46, -34, -42, -202, 0, -254, 42, -202, 46, -34]);
    poly(g, '#7a1c30', [-32, -62, -30, -184, 0, -220, 30, -184, 32, -62]);
    disc(g, '#f5b700', 0, -204, 9);
    for (const side of [-1, 1]) {
      rect(g, '#2a121d', side < 0 ? -84 : 54, -92, 30, 60);
      rect(g, '#c98a12', side < 0 ? -86 : 52, -98, 34, 7);
    }
    rect(g, '#4d1a2a', -54, -62, 108, 28);
    rect(g, '#c98a12', -54, -64, 108, 4);
  },
};

/** Draws one prop. The caller has already moved both layers to the prop's anchor. */
export function paintProp(brush: PropBrush, prop: PropSample): void {
  PAINTERS[prop.kind](brush, prop);
}
