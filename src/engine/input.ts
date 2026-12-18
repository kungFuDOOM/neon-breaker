import { createEmptyInput, InputState } from './types';

export type GameMode = '1p' | '2p';
export type SinglePlayerLayout = 'standard' | 'classic';
type TouchButtonAction = 'light' | 'heavy' | 'kick' | 'special1' | 'special2' | 'super';

const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyR',
  'KeyT',
  'KeyY',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyU',
  'KeyI',
  'KeyO',
  'KeyZ',
  'KeyX',
  'KeyC',
]);

export interface TouchElements {
  shellEl: HTMLElement;
  touchLayerEl: HTMLElement;
  stickZoneEl: HTMLElement;
  stickBaseEl: HTMLElement;
  stickKnobEl: HTMLElement;
  buttonsZoneEl: HTMLElement;
}

export class InputManager {
  private keys = new Set<string>();
  private mode: GameMode = '1p';
  private layout: SinglePlayerLayout = 'standard';

  private touchOverride: boolean | null = null;
  private touchActive = false;
  private touchVisibleInGameplay = false;
  private els: TouchElements;

  // Floating virtual stick state
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private touchDir = { left: false, right: false, up: false, down: false };

  // Multi-touch arcade button tracking
  private activeButtonPointers = new Map<number, { action: TouchButtonAction; el: HTMLElement }>();
  private touchButtons: Record<TouchButtonAction, boolean> = {
    light: false,
    heavy: false,
    kick: false,
    special1: false,
    special2: false,
    super: false,
  };
  private superBtnEl: HTMLElement | null = null;

  private onFirstGesture?: () => void;
  private onPauseToggle?: () => void;
  private onTouchVisibilityChange?: (visible: boolean) => void;

  constructor(
    els: TouchElements,
    callbacks: {
      onFirstGesture?: () => void;
      onPauseToggle?: () => void;
      onTouchVisibilityChange?: (visible: boolean) => void;
    } = {},
  ) {
    this.els = els;
    this.onFirstGesture = callbacks.onFirstGesture;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onTouchVisibilityChange = callbacks.onTouchVisibilityChange;
    this.superBtnEl = els.buttonsZoneEl.querySelector<HTMLElement>('[data-action="super"]');

    this.bindKeyboard();
    this.bindTouchControls();
    this.updateAutoTouchVisibility();
    window.addEventListener('resize', this.handleResize);
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public setLayout(layout: SinglePlayerLayout): void {
    this.layout = layout;
  }

  public getLayout(): SinglePlayerLayout {
    return this.layout;
  }

  public toggleLayout(): SinglePlayerLayout {
    this.layout = this.layout === 'standard' ? 'classic' : 'standard';
    return this.layout;
  }

  public isTouchUiEnabled(): boolean {
    return this.touchActive;
  }

  public setGameplayTouchVisible(visible: boolean): void {
    this.touchVisibleInGameplay = visible;
    this.syncTouchDomVisibility();
  }

  public toggleTouchUi(): boolean {
    this.touchOverride = !this.touchActive;
    this.updateAutoTouchVisibility();
    return this.touchActive;
  }

  public setSuperReady(ready: boolean): void {
    if (!this.superBtnEl) return;
    this.superBtnEl.classList.toggle('ready', ready);
  }

  public clearAllInputs(): void {
    this.keys.clear();
    this.resetStick();
    this.activeButtonPointers.forEach(({ el }) => el.classList.remove('pressed'));
    this.activeButtonPointers.clear();
    this.recomputeTouchButtons();
  }

  private detectTouchEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const narrowViewport = window.innerWidth <= 980;
    const coarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    return hasTouch || narrowViewport || coarsePointer;
  }

  private updateAutoTouchVisibility(): void {
    const next = this.touchOverride !== null ? this.touchOverride : this.detectTouchEnvironment();
    const changed = next !== this.touchActive;
    this.touchActive = next;
    this.els.shellEl.classList.toggle('touch-active', this.touchActive);
    this.syncTouchDomVisibility();
    if (changed && this.onTouchVisibilityChange) {
      this.onTouchVisibilityChange(this.touchActive);
    }
  }

  private syncTouchDomVisibility(): void {
    const show = this.touchActive && this.touchVisibleInGameplay;
    this.els.touchLayerEl.classList.toggle('hidden', !show);
    if (!show) {
      this.resetStick();
      this.activeButtonPointers.forEach(({ el }) => el.classList.remove('pressed'));
      this.activeButtonPointers.clear();
      this.recomputeTouchButtons();
    }
  }

  private handleResize = (): void => {
    this.updateAutoTouchVisibility();
  };

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.onFirstGesture) this.onFirstGesture();

      if (e.code === 'Escape' && !e.repeat) {
        if (this.onPauseToggle) this.onPauseToggle();
        return;
      }

      if (GAME_KEYS.has(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.clearAllInputs();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearAllInputs();
      }
    });
  }

  private bindTouchControls(): void {
    const { stickZoneEl, buttonsZoneEl, touchLayerEl } = this.els;

    // Prevent accidental long-press context menus or Safari gesture zoom on touch layer
    touchLayerEl.addEventListener('contextmenu', (e) => e.preventDefault());

    // Floating Left Virtual Stick (Pointer Events for unified touch + mouse testing)
    stickZoneEl.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      if (this.onFirstGesture) this.onFirstGesture();
      if (this.stickPointerId !== null) return;

      this.stickPointerId = e.pointerId;
      try {
        stickZoneEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      const rect = stickZoneEl.getBoundingClientRect();
      // Clamp floating stick base inside zone with padding so it stays crisp and visible
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;
      this.stickOriginX = Math.max(62, Math.min(rect.width - 62, rawX));
      this.stickOriginY = Math.max(62, Math.min(rect.height - 62, rawY));

      this.els.stickBaseEl.style.left = `${this.stickOriginX}px`;
      this.els.stickBaseEl.style.top = `${this.stickOriginY}px`;
      this.els.stickBaseEl.classList.add('visible');
      stickZoneEl.classList.add('active');

      this.updateStickVector(rawX - this.stickOriginX, rawY - this.stickOriginY);
    });

    stickZoneEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      const rect = stickZoneEl.getBoundingClientRect();
      const dx = e.clientX - rect.left - this.stickOriginX;
      const dy = e.clientY - rect.top - this.stickOriginY;
      this.updateStickVector(dx, dy);
    });

    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      this.resetStick();
    };
    stickZoneEl.addEventListener('pointerup', endStick);
    stickZoneEl.addEventListener('pointercancel', endStick);
    stickZoneEl.addEventListener('lostpointercapture', endStick);

    // Ergonomic Right-Side Arcade Buttons (multi-touch safe)
    const buttons = buttonsZoneEl.querySelectorAll<HTMLElement>('.touch-btn');
    buttons.forEach((btn) => {
      const action = btn.dataset.action as TouchButtonAction | undefined;
      if (!action) return;

      btn.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        if (this.onFirstGesture) this.onFirstGesture();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event lacks capture
        }
        btn.classList.add('pressed');
        this.activeButtonPointers.set(e.pointerId, { action, el: btn });
        this.recomputeTouchButtons();
      });

      const releaseBtn = (e: PointerEvent) => {
        if (!this.activeButtonPointers.has(e.pointerId)) return;
        e.preventDefault();
        const entry = this.activeButtonPointers.get(e.pointerId);
        if (entry) entry.el.classList.remove('pressed');
        this.activeButtonPointers.delete(e.pointerId);
        this.recomputeTouchButtons();
      };

      btn.addEventListener('pointerup', releaseBtn);
      btn.addEventListener('pointercancel', releaseBtn);
      btn.addEventListener('lostpointercapture', releaseBtn);
    });
  }

  private updateStickVector(dx: number, dy: number): void {
    const maxRadius = 46;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const knobX = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
    const knobY = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

    this.els.stickKnobEl.style.transform = `translate3d(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px, 0)`;

    const deadzone = 13;
    if (dist < deadzone) {
      this.touchDir.left = false;
      this.touchDir.right = false;
      this.touchDir.up = false;
      this.touchDir.down = false;
      return;
    }

    // Crisp fighting-game directional thresholds (slightly higher threshold for up so horizontal walks stay grounded)
    this.touchDir.left = dx < -15;
    this.touchDir.right = dx > 15;
    this.touchDir.up = dy < -24;
    this.touchDir.down = dy > 18;
  }

  private resetStick(): void {
    this.stickPointerId = null;
    this.touchDir.left = false;
    this.touchDir.right = false;
    this.touchDir.up = false;
    this.touchDir.down = false;
    this.els.stickBaseEl.classList.remove('visible');
    this.els.stickZoneEl.classList.remove('active');
    this.els.stickKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
  }

  private recomputeTouchButtons(): void {
    this.touchButtons.light = false;
    this.touchButtons.heavy = false;
    this.touchButtons.kick = false;
    this.touchButtons.special1 = false;
    this.touchButtons.special2 = false;
    this.touchButtons.super = false;

    this.activeButtonPointers.forEach(({ action }) => {
      this.touchButtons[action] = true;
    });
  }

  private isDown(code: string): boolean {
    return this.keys.has(code);
  }

  public samplePlayer1(): InputState {
    const input = createEmptyInput();

    if (this.mode === '2p') {
      // 2P Local P1: WASD + F/G/H (L/H/K) + R/T/Y (Sp1/Sp2/Super)
      input.left = this.isDown('KeyA');
      input.right = this.isDown('KeyD');
      input.up = this.isDown('KeyW');
      input.down = this.isDown('KeyS');
      input.light = this.isDown('KeyF');
      input.heavy = this.isDown('KeyG');
      input.kick = this.isDown('KeyH');
      input.special1 = this.isDown('KeyR');
      input.special2 = this.isDown('KeyT');
      input.super = this.isDown('KeyY');
    } else if (this.layout === 'classic') {
      // 1P Classic: Arrows + Z/X/C (L/H/K) + A/S/D (Sp1/Sp2/Super) (also J/K/L/U/I/O)
      input.left = this.isDown('ArrowLeft');
      input.right = this.isDown('ArrowRight');
      input.up = this.isDown('ArrowUp');
      input.down = this.isDown('ArrowDown');
      input.light = this.isDown('KeyZ') || this.isDown('KeyJ');
      input.heavy = this.isDown('KeyX') || this.isDown('KeyK');
      input.kick = this.isDown('KeyC') || this.isDown('KeyL');
      input.special1 = this.isDown('KeyA') || this.isDown('KeyU');
      input.special2 = this.isDown('KeyS') || this.isDown('KeyI');
      input.super = this.isDown('KeyD') || this.isDown('KeyO');
    } else {
      // 1P Standard: WASD or Arrows + J/K/L (L/H/K) + U/I/O (Sp1/Sp2/Super) + Z/X/C aliases
      input.left = this.isDown('KeyA') || this.isDown('ArrowLeft');
      input.right = this.isDown('KeyD') || this.isDown('ArrowRight');
      input.up = this.isDown('KeyW') || this.isDown('ArrowUp');
      input.down = this.isDown('KeyS') || this.isDown('ArrowDown');
      input.light = this.isDown('KeyJ') || this.isDown('KeyZ');
      input.heavy = this.isDown('KeyK') || this.isDown('KeyX');
      input.kick = this.isDown('KeyL') || this.isDown('KeyC');
      input.special1 = this.isDown('KeyU');
      input.special2 = this.isDown('KeyI');
      input.super = this.isDown('KeyO');
    }

    // Merge virtual touch controls cleanly into P1 input
    if (this.touchActive && this.touchVisibleInGameplay) {
      input.left = input.left || this.touchDir.left;
      input.right = input.right || this.touchDir.right;
      input.up = input.up || this.touchDir.up;
      input.down = input.down || this.touchDir.down;
      input.light = input.light || this.touchButtons.light;
      input.heavy = input.heavy || this.touchButtons.heavy;
      input.kick = input.kick || this.touchButtons.kick;
      input.special1 = input.special1 || this.touchButtons.special1;
      input.special2 = input.special2 || this.touchButtons.special2;
      input.super = input.super || this.touchButtons.super;
    }

    // SOCD neutralizer (if both left & right pressed simultaneously, neutralize)
    if (input.left && input.right) {
      input.left = false;
      input.right = false;
    }

    return input;
  }

  public samplePlayer2(): InputState {
    const input = createEmptyInput();
    if (this.mode !== '2p') return input;

    // 2P Local P2: Arrows + J/K/L (L/H/K) + U/I/O (Sp1/Sp2/Super)
    input.left = this.isDown('ArrowLeft');
    input.right = this.isDown('ArrowRight');
    input.up = this.isDown('ArrowUp');
    input.down = this.isDown('ArrowDown');
    input.light = this.isDown('KeyJ');
    input.heavy = this.isDown('KeyK');
    input.kick = this.isDown('KeyL');
    input.special1 = this.isDown('KeyU');
    input.special2 = this.isDown('KeyI');
    input.super = this.isDown('KeyO');

    if (input.left && input.right) {
      input.left = false;
      input.right = false;
    }

    return input;
  }
}
