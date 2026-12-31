// Full-screen ending cutscene: letterboxed canvas picture on top, dialogue box in the bottom bar.

import type { ArcadeAudio, MusicTrackId } from '../engine/audio';
import {
  CutsceneController,
  type CutsceneScript,
  type CutsceneSfx,
  type CutsceneSpeaker,
} from '../engine/cutscene';
import { getFighterDef } from '../engine/fighters';
import type { NarrationClip } from '../engine/narration';
import { getFighterPalette, type PaletteId } from '../engine/palettes';
import { prefersReducedMotion } from '../engine/renderUtil';
import type { FighterId } from '../engine/types';
import { CutscenePainter, type CutsceneAssets } from './cutsceneCanvas';

export interface CutscenePlayerOptions {
  mount: HTMLElement;
  script: CutsceneScript;
  /** Palette the winner wears. Everyone else appears in their default colors. */
  palette: PaletteId;
  assets: CutsceneAssets;
  portraitSrc: (id: FighterId, palette: PaletteId) => string;
  /** Holds the picture and the text at this second. No sound, no controls, no ending. */
  freezeAt?: number;
  onSfx?: (sfx: CutsceneSfx) => void;
  /** Track for the scene that just started, and the one the next scene will ask for. */
  onMusic?: (track: MusicTrackId, next: MusicTrackId | null) => void;
  /**
   * A voiced narrator line has started typing. Its clip fits on screen when it starts within
   * `maxDelay` seconds.
   */
  onNarration?: (clip: NarrationClip, maxDelay: number) => void;
  /** The line on screen is gone, or an unvoiced one took over. Any clip has to stop now. */
  onNarrationStop?: () => void;
  /** Fired when cutscene pause state toggles (used to pause/resume cutscene audio). */
  onPauseChange?: (paused: boolean) => void;
  /** Fired exactly once, after the cutscene plays out or is skipped. Never after dispose(). */
  onComplete: () => void;
}

/** Presses this soon after opening belong to the fight or menu before it. */
const PRESS_GUARD_MS = 350;
const MAX_STEP_SECONDS = 0.1;
const MAX_PIXEL_RATIO = 2;
const MAX_PICTURE_WIDTH = 1920;
const TITLE_CARD_SECONDS = 2.8;

/** Plays a scripted sound with the game's existing effects. */
export function playCutsceneSfx(audio: ArcadeAudio, sfx: CutsceneSfx): void {
  switch (sfx) {
    case 'hitLight':
      return audio.playLightHit();
    case 'hitHeavy':
      return audio.playHeavyHit();
    case 'slash':
      return audio.playBladeSlash();
    case 'superSlash':
      return audio.playBladeSlash(true);
    case 'dash':
      return audio.playDash();
    case 'whoosh':
      return audio.playKickWhoosh(true);
    case 'energy':
      return audio.playFireballLaunch();
    case 'energyHit':
      return audio.playEnergyHit();
    case 'flame':
      return audio.playFlameBurst();
    case 'blink':
      return audio.playShadowBlink();
    case 'super':
      return audio.playSuperFlash();
    case 'ko':
      return audio.playKoBoom();
    case 'slam':
      return audio.playThrowSlam();
    case 'land':
      return audio.playLandThud();
    case 'clang':
      return audio.playBlockClink();
    case 'chime':
      return audio.playUiConfirm();
  }
}

interface SpeakerLook {
  name: string;
  accent: string;
  portrait: string | null;
}

export class CutscenePlayer {
  private readonly opts: CutscenePlayerOptions;
  private readonly controller: CutsceneController;
  private readonly painter: CutscenePainter;
  private readonly root: HTMLElement;
  private readonly view: HTMLElement;
  private readonly box: HTMLElement;
  private readonly portrait: HTMLImageElement;
  private readonly nameTag: HTMLElement;
  private readonly typedText: HTMLElement;
  private readonly restText: HTMLElement;
  private readonly spokenText: HTMLElement;
  private readonly titleCard: HTMLElement;
  private readonly endCard: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly resizer: ResizeObserver;
  private readonly openedAt = performance.now();
  private raf = 0;
  private lastTick = 0;
  /** Time being drawn. Runs to catch up when a press jumps ahead, so nobody teleports. */
  private pictureTime = 0;
  private shownLine = '';
  private shownLetters = -1;
  private paused = false;
  private closed = false;

  constructor(opts: CutscenePlayerOptions) {
    this.opts = opts;
    const { script, palette } = opts;
    const def = getFighterDef(script.fighterId);
    const frozen = opts.freezeAt !== undefined;

    this.root = document.createElement('div');
    this.root.className = `cutscene ${frozen ? 'is-frozen' : ''}`;
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', `${def.name} ending: ${script.title}`);
    this.root.style.setProperty('--cut-hero', this.accentFor(script.fighterId));
    this.root.innerHTML = `
      <div class="cut-bar cut-bar-top">
        <span class="cut-heading"><b>${def.name}</b><span>${script.title}</span></span>
        <button type="button" class="cut-skip" tabindex="-1">SKIP<i aria-hidden="true">▸▸</i></button>
      </div>
      <div class="cut-view">
        <canvas class="cut-canvas" aria-hidden="true"></canvas>
        <div class="cut-card cut-title-card" aria-hidden="true">
          <span>${def.name}</span><b>${script.title}</b>
        </div>
        <div class="cut-card cut-end-card" aria-hidden="true"><b>THE END</b></div>
        <div class="cut-pause-overlay" aria-live="assertive" aria-hidden="true">
          <div class="cut-pause-card">
            <span class="cut-pause-title">PAUSED</span>
            <span class="cut-pause-hint">TAP OR PRESS ENTER TO RESUME</span>
          </div>
        </div>
      </div>
      <div class="cut-bar cut-bar-bottom">
        <div class="cut-box" aria-hidden="true">
          <div class="cut-portrait"><img alt="" draggable="false" /><i class="cut-emblem">NB</i></div>
          <div class="cut-copy">
            <span class="cut-name"></span>
            <p class="cut-line"><span class="cut-typed"></span><span class="cut-rest"></span></p>
          </div>
          <span class="cut-next">▼</span>
        </div>
        <div class="cut-meter" aria-hidden="true"><i></i></div>
        <div class="cut-spoken" aria-live="polite"></div>
      </div>`;

    const find = <T extends HTMLElement>(selector: string): T => this.root.querySelector<T>(selector)!;
    this.view = find('.cut-view');
    this.box = find('.cut-box');
    this.portrait = find<HTMLImageElement>('.cut-portrait img');
    this.nameTag = find('.cut-name');
    this.typedText = find('.cut-typed');
    this.restText = find('.cut-rest');
    this.spokenText = find('.cut-spoken');
    this.titleCard = find('.cut-title-card');
    this.endCard = find('.cut-end-card');
    this.pauseOverlay = find('.cut-pause-overlay');
    this.meter = find('.cut-meter i');

    this.painter = new CutscenePainter(find<HTMLCanvasElement>('.cut-canvas'), opts.assets, {
      fighterId: script.fighterId,
      palette,
    });
    this.controller = new CutsceneController(
      script,
      frozen
        ? {}
        : {
            onScene: (scene) => {
              const { music } = scene.scene;
              const next = script.scenes[scene.index + 1]?.music ?? null;
              if (music) opts.onMusic?.(music, next);
            },
            onCue: (sfx) => opts.onSfx?.(sfx),
            onLine: (line) => {
              if (line?.clip) {
                opts.onNarration?.(line.clip, line.end - line.start - line.clip.duration);
              } else {
                opts.onNarrationStop?.();
              }
            },
            onComplete: () => this.finish(),
          },
    );

    if (!frozen) {
      this.root.addEventListener('click', () => {
        if (this.paused) this.resume();
        else this.advance();
      });
      find('.cut-skip').addEventListener('click', (e) => {
        e.stopPropagation();
        this.skip();
      });
    }

    opts.mount.appendChild(this.root);
    this.root.focus({ preventScroll: true });
    this.resizer = new ResizeObserver(() => this.fit());
    this.resizer.observe(this.view);

    if (opts.freezeAt !== undefined) {
      this.controller.seek(opts.freezeAt, true);
      this.pictureTime = this.controller.time;
      this.root.dataset.frozenAt = this.controller.time.toFixed(2);
    }
    this.fit();
    if (!frozen) this.raf = requestAnimationFrame(this.tick);
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Freezes cutscene visuals, timeline, and audio until resume() or skip() is called. */
  pause(): void {
    if (this.closed || this.paused || this.opts.freezeAt !== undefined) return;
    this.paused = true;
    this.controller.setPaused(true);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.lastTick = 0;
    this.root.classList.add('is-paused');
    this.pauseOverlay.setAttribute('aria-hidden', 'false');
    this.opts.onPauseChange?.(true);
  }

  /** Resumes cutscene playback cleanly from the paused timestamp without skipping lines. */
  resume(): void {
    if (this.closed || !this.paused) return;
    this.paused = false;
    this.root.classList.remove('is-paused');
    this.pauseOverlay.setAttribute('aria-hidden', 'true');
    this.controller.setPaused(false);
    this.opts.onPauseChange?.(false);
    this.lastTick = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Finishes the line being typed, or moves on to the next one. Resumes first if paused. */
  advance(): void {
    if (this.closed) return;
    if (this.paused) {
      this.resume();
      return;
    }
    if (this.isGuarded()) return;
    this.controller.advance();
  }

  /** Ends the cutscene now. */
  skip(): void {
    if (this.closed || this.opts.freezeAt !== undefined) return;
    if (!this.paused && this.isGuarded()) return;
    this.controller.skip();
  }

  /** Removes the cutscene without running its follow-up. */
  dispose(): void {
    if (this.closed) return;
    const wasPaused = this.paused;
    this.closed = true;
    this.paused = false;
    cancelAnimationFrame(this.raf);
    this.controller.dispose();
    if (wasPaused) {
      this.opts.onPauseChange?.(false);
    }
    this.resizer.disconnect();
    this.painter.dispose();
    this.root.remove();
  }

  private isGuarded(): boolean {
    return performance.now() - this.openedAt < PRESS_GUARD_MS;
  }

  private finish(): void {
    if (this.closed) return;
    this.dispose();
    this.opts.onComplete();
  }

  private readonly tick = (now: number): void => {
    if (this.closed) return;
    const dt = this.lastTick === 0 ? 0 : Math.min(MAX_STEP_SECONDS, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.controller.update(dt);
    if (this.closed) return;

    const { time, scene } = this.controller;
    const gap = time - this.pictureTime;
    if (this.pictureTime < scene.start || gap < 0 || gap <= dt * 1.5) this.pictureTime = time;
    else this.pictureTime += Math.max(dt, gap * (1 - Math.exp(-dt * 11)));

    this.present();
    this.raf = requestAnimationFrame(this.tick);
  };

  private fit(): void {
    if (this.closed) return;
    const { clientWidth, clientHeight } = this.view;
    if (clientWidth <= 0 || clientHeight <= 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, MAX_PICTURE_WIDTH / clientWidth);
    this.painter.resize(clientWidth * ratio, clientHeight * ratio);
    // Resizing clears the canvas, so repaint before the browser shows it
    this.present();
  }

  private present(): void {
    this.painter.draw(this.controller.getFrame(this.pictureTime), prefersReducedMotion());
    this.presentDialogue();
    this.presentCards();
  }

  private presentDialogue(): void {
    const dialogue = this.controller.getDialogue();
    this.box.classList.toggle('is-open', dialogue !== null);
    if (!dialogue) return;
    const { beat, visible, typed } = dialogue;
    const { text, speaker } = beat.beat;
    const line = `${this.controller.scene.index}:${beat.index}`;
    if (line !== this.shownLine) {
      this.shownLine = line;
      this.shownLetters = -1;
      const look = this.getSpeakerLook(speaker);
      this.box.style.setProperty('--cut-accent', look.accent);
      this.box.classList.toggle('is-narrator', speaker === 'narrator');
      this.box.classList.toggle('has-portrait', look.portrait !== null);
      if (look.portrait) this.portrait.src = look.portrait;
      this.nameTag.textContent = look.name;
      this.spokenText.textContent = look.name ? `${look.name}: ${text}` : text;
    }
    if (visible !== this.shownLetters) {
      this.shownLetters = visible;
      // The untyped rest keeps its place, so words never jump to the next row
      this.typedText.textContent = text.slice(0, visible);
      this.restText.textContent = text.slice(visible);
    }
    this.box.classList.toggle('is-typed', typed);
  }

  private presentCards(): void {
    const { time, scene, timeline } = this.controller;
    const fade = (from: number, to: number): number =>
      Math.max(0, Math.min(1, (time - from) / 0.4, (to - time) / 0.4));
    this.titleCard.style.opacity = String(fade(0.15, TITLE_CARD_SECONDS));
    const last = scene.index === timeline.scenes.length - 1;
    const spoken = scene.beats[scene.beats.length - 1]?.end ?? scene.start;
    this.endCard.style.opacity = String(last ? Math.max(0, Math.min(1, (time - spoken) / 0.4)) : 0);
    this.meter.style.transform = `scaleX(${time / timeline.duration})`;
  }

  private accentFor(id: FighterId): string {
    const { palette, script } = this.opts;
    return id === script.fighterId && palette !== 'default'
      ? getFighterPalette(id, palette).accentColor
      : getFighterDef(id).accentColor;
  }

  private getSpeakerLook(speaker: CutsceneSpeaker): SpeakerLook {
    if (speaker === 'narrator') return { name: '', accent: this.accentFor(this.opts.script.fighterId), portrait: null };
    if (typeof speaker === 'object') {
      return { name: speaker.name, accent: speaker.color ?? '#9ecbff', portrait: null };
    }
    const palette = speaker === this.opts.script.fighterId ? this.opts.palette : 'default';
    return {
      name: getFighterDef(speaker).name,
      accent: this.accentFor(speaker),
      portrait: this.opts.portraitSrc(speaker, palette),
    };
  }
}
