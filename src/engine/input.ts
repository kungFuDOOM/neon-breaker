import { createEmptyInput, GameMode, InputState } from './types';

export type { GameMode };
export type SinglePlayerLayout = 'standard' | 'classic';
type TouchButtonAction =
  | 'light'
  | 'heavy'
  | 'kick'
  | 'special1'
  | 'special2'
  | 'super'
  | 'throwBtn'
  | 'exBtn';

const GAMEPAD_STICK_DEADZONE = 0.28;
const GAMEPAD_TRIGGER_THRESHOLD = 0.35;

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
  'KeyE',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyR',
  'KeyT',
  'KeyY',
  'KeyV',
  'KeyB',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyU',
  'KeyI',
  'KeyO',
  'KeyZ',
  'KeyX',
  'KeyC',
  'KeyM',
  'KeyN',
  'Numpad0',
  'NumpadDecimal',
]);

export interface TouchElements {
  shellEl: HTMLElement;
  touchLayerEl: HTMLElement;
  stickZoneEl: HTMLElement;
  stickBaseEl: HTMLElement;
  stickKnobEl: HTMLElement;
  buttonsZoneEl: HTMLElement;
}

export interface InputCallbacks {
  onFirstGesture?: () => void;
  onPauseToggle?: () => void;
  onTouchVisibilityChange?: (visible: boolean) => void;
  onGamepadConnectionChange?: (connectedCount: number) => void;
}

function isGamepadBtnPressed(pad: Gamepad, index: number, analog = false): boolean {
  const btn = pad.buttons[index];
  if (!btn) return false;
  if (analog) {
    return btn.pressed || btn.value > GAMEPAD_TRIGGER_THRESHOLD;
  }
  return btn.pressed || btn.value > 0.5;
}

function readGamepadInput(pad: Gamepad | null): InputState {
  const input = createEmptyInput();
  if (!pad || !pad.connected) return input;

  const axisX = pad.axes[0] ?? 0;
  const axisY = pad.axes[1] ?? 0;

  // Left Stick (deadzone 0.28) + D-Pad (buttons 12=up, 13=down, 14=left, 15=right)
  input.up = axisY < -GAMEPAD_STICK_DEADZONE || isGamepadBtnPressed(pad, 12);
  input.down = axisY > GAMEPAD_STICK_DEADZONE || isGamepadBtnPressed(pad, 13);
  input.left = axisX < -GAMEPAD_STICK_DEADZONE || isGamepadBtnPressed(pad, 14);
  input.right = axisX > GAMEPAD_STICK_DEADZONE || isGamepadBtnPressed(pad, 15);

  // Face buttons: X/Square (2)=Light, Y/Triangle (3)=Heavy, A/Cross (0)=Kick, B/Circle (1)=SP1
  input.light = isGamepadBtnPressed(pad, 2);
  input.heavy = isGamepadBtnPressed(pad, 3);
  input.kick = isGamepadBtnPressed(pad, 0);
  input.special1 = isGamepadBtnPressed(pad, 1);

  // Bumpers & Triggers: LB (4)=Throw, RB (5)=SP2, LT (6)=EX, RT (7)=Super
  input.throwBtn = isGamepadBtnPressed(pad, 4);
  input.special2 = isGamepadBtnPressed(pad, 5);
  input.exBtn = isGamepadBtnPressed(pad, 6, true);
  input.super = isGamepadBtnPressed(pad, 7, true);

  return input;
}

function hasAnyGamepadActivity(input: InputState): boolean {
  return Boolean(
    input.left ||
      input.right ||
      input.up ||
      input.down ||
      input.light ||
      input.heavy ||
      input.kick ||
      input.special1 ||
      input.special2 ||
      input.super ||
      input.throwBtn ||
      input.exBtn,
  );
}

function mergeInputs(target: InputState, source: InputState): void {
  target.left = target.left || source.left;
  target.right = target.right || source.right;
  target.up = target.up || source.up;
  target.down = target.down || source.down;
  target.light = target.light || source.light;
  target.heavy = target.heavy || source.heavy;
  target.kick = target.kick || source.kick;
  target.special1 = target.special1 || source.special1;
  target.special2 = target.special2 || source.special2;
  target.super = target.super || source.super;
  target.throwBtn = Boolean(target.throwBtn || source.throwBtn);
  target.exBtn = Boolean(target.exBtn || source.exBtn);
}

export class InputManager {
  private keys = new Set<string>();
  private mode: GameMode = 'vsCpu';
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
    throwBtn: false,
    exBtn: false,
  };
  private superBtnEl: HTMLElement | null = null;
  private exBtnEl: HTMLElement | null = null;

  // Standard Web Gamepad API state (Bluetooth Xbox / PlayStation / Nintendo / iOS controllers)
  private connectedGamepadCount = 0;
  private prevPadStartPressed: [boolean, boolean] = [false, false];
  private cachedPadInputs: [InputState, InputState] = [createEmptyInput(), createEmptyInput()];

  private onFirstGesture?: () => void;
  private onPauseToggle?: () => void;
  private onTouchVisibilityChange?: (visible: boolean) => void;
  private onGamepadConnectionChange?: (connectedCount: number) => void;

  constructor(els: TouchElements, callbacks: InputCallbacks = {}) {
    this.els = els;
    this.onFirstGesture = callbacks.onFirstGesture;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onTouchVisibilityChange = callbacks.onTouchVisibilityChange;
    this.onGamepadConnectionChange = callbacks.onGamepadConnectionChange;
    this.superBtnEl = els.buttonsZoneEl.querySelector<HTMLElement>('[data-action="super"]');
    this.exBtnEl = els.buttonsZoneEl.querySelector<HTMLElement>('[data-action="exBtn"]');

    this.bindKeyboard();
    this.bindTouchControls();
    this.bindGamepadEvents();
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

  public isGamepadConnected(): boolean {
    return this.connectedGamepadCount > 0;
  }

  public getConnectedGamepadCount(): number {
    return this.connectedGamepadCount;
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

  public setExReady(ready: boolean): void {
    if (!this.exBtnEl) return;
    this.exBtnEl.classList.toggle('ready', ready);
  }

  public clearAllInputs(): void {
    this.keys.clear();
    this.resetStick();
    this.activeButtonPointers.forEach(({ el }) => el.classList.remove('pressed'));
    this.activeButtonPointers.clear();
    this.recomputeTouchButtons();
    this.cachedPadInputs = [createEmptyInput(), createEmptyInput()];
  }

  /**
   * Polls connected Web Gamepads once per frame (including while paused/on title)
   * so Start/Options (btn 9) toggles pause cleanly and PAD badge stays up to date.
   */
  public pollGamepads(): void {
    const pads = this.getConnectedGamepads();
    const count = pads.length;
    if (count !== this.connectedGamepadCount) {
      this.connectedGamepadCount = count;
      if (this.onGamepadConnectionChange) {
        this.onGamepadConnectionChange(count);
      }
    }

    const pad0 = pads[0] ?? null;
    const pad1 = pads[1] ?? null;

    this.cachedPadInputs[0] = readGamepadInput(pad0);
    this.cachedPadInputs[1] = readGamepadInput(pad1);

    const start0 = pad0 ? isGamepadBtnPressed(pad0, 9) : false;
    const start1 = pad1 && this.mode === 'local2p' ? isGamepadBtnPressed(pad1, 9) : false;

    const freshStart =
      (start0 && !this.prevPadStartPressed[0]) ||
      (start1 && !this.prevPadStartPressed[1]);

    this.prevPadStartPressed[0] = start0;
    this.prevPadStartPressed[1] = start1;

    if (
      hasAnyGamepadActivity(this.cachedPadInputs[0]) ||
      (this.mode === 'local2p' && hasAnyGamepadActivity(this.cachedPadInputs[1])) ||
      freshStart
    ) {
      if (this.onFirstGesture) this.onFirstGesture();
    }

    if (freshStart && this.onPauseToggle) {
      this.onPauseToggle();
    }
  }

  private getConnectedGamepads(): Gamepad[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    try {
      const raw = navigator.getGamepads();
      if (!raw) return [];
      const connected: Gamepad[] = [];
      for (let i = 0; i < raw.length; i++) {
        const pad = raw[i];
        if (pad && pad.connected) {
          connected.push(pad);
        }
      }
      return connected;
    } catch {
      return [];
    }
  }

  private bindGamepadEvents(): void {
    if (typeof window === 'undefined') return;
    const syncCount = () => {
      const count = this.getConnectedGamepads().length;
      if (count !== this.connectedGamepadCount) {
        this.connectedGamepadCount = count;
        if (this.onGamepadConnectionChange) {
          this.onGamepadConnectionChange(count);
        }
      }
    };
    window.addEventListener('gamepadconnected', syncCount);
    window.addEventListener('gamepaddisconnected', syncCount);
    syncCount();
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

    // Ergonomic Right-Side Arcade Buttons & Pills (multi-touch safe)
    const buttons = buttonsZoneEl.querySelectorAll<HTMLElement>('.touch-btn, .touch-pill');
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
    this.touchButtons.throwBtn = false;
    this.touchButtons.exBtn = false;

    this.activeButtonPointers.forEach(({ action }) => {
      this.touchButtons[action] = true;
    });
  }

  private isDown(code: string): boolean {
    return this.keys.has(code);
  }

  public samplePlayer1(): InputState {
    const input = createEmptyInput();

    if (this.mode === 'local2p') {
      // 2P Local P1: WASD + F/G/H (L/H/K) + R/T/Y (Sp1/Sp2/Super) + V (Throw) + E/B (EX)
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
      input.throwBtn = this.isDown('KeyV');
      input.exBtn = this.isDown('KeyE') || this.isDown('KeyB');
    } else if (this.layout === 'classic') {
      // 1P Classic: Arrows + Z/X/C (L/H/K) + A/S/D (Sp1/Sp2/Super) + Y/V (Throw) + H/G (EX)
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
      input.throwBtn = this.isDown('KeyY') || this.isDown('KeyV');
      input.exBtn = this.isDown('KeyH') || this.isDown('KeyG');
    } else {
      // 1P Standard: WASD or Arrows + J/K/L (L/H/K) + U/I/O (Sp1/Sp2/Super) + Y/V (Throw) + H/G (EX)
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
      input.throwBtn = this.isDown('KeyY') || this.isDown('KeyV');
      input.exBtn = this.isDown('KeyH') || this.isDown('KeyG');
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
      input.throwBtn = Boolean(input.throwBtn || this.touchButtons.throwBtn);
      input.exBtn = Boolean(input.exBtn || this.touchButtons.exBtn);
    }

    // Merge Gamepad 0 into P1 input
    mergeInputs(input, this.cachedPadInputs[0]);

    // SOCD neutralizer (if both left & right pressed simultaneously, neutralize)
    if (input.left && input.right) {
      input.left = false;
      input.right = false;
    }

    return input;
  }

  public samplePlayer2(): InputState {
    const input = createEmptyInput();
    if (this.mode !== 'local2p') return input;

    // 2P Local P2: Arrows + J/K/L (L/H/K) + U/I/O (Sp1/Sp2/Super) + Numpad0/M (Throw) + NumpadDecimal/N (EX)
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
    input.throwBtn = this.isDown('Numpad0') || this.isDown('KeyM');
    input.exBtn = this.isDown('NumpadDecimal') || this.isDown('KeyN');

    // Merge Gamepad 1 into P2 input
    mergeInputs(input, this.cachedPadInputs[1]);

    if (input.left && input.right) {
      input.left = false;
      input.right = false;
    }

    return input;
  }
}
