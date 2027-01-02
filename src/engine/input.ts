import type { ActiveInputDevice } from './controlLabels';
import { pulseHaptic } from './haptics';
import type { P1KeyBindings } from './settings';
import { createEmptyInput, GameMode, InputState } from './types';

export type { ActiveInputDevice, GameMode };
export type SinglePlayerLayout = 'standard' | 'classic';
/**
 * On-screen touch deck actions: the 4-button Xbox diamond (Y/X/B/A) plus the contextual SUPER.
 * Throw (X + A), Special 2 (Back/Down + B, ground or air), EX Special 1 (Y + B),
 * EX Special 2 (Back/Down + Y + B), and EX Follow-up (Y + B on Special hit) are chords resolved in combat.
 */
type TouchButtonAction = 'light' | 'heavy' | 'kick' | 'special1' | 'super';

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

export type GamepadMenuAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'back'
  | 'lb'
  | 'rb'
  | 'start';

export interface InputCallbacks {
  onFirstGesture?: () => void;
  onPauseToggle?: () => void;
  onTouchVisibilityChange?: (visible: boolean) => void;
  onGamepadConnectionChange?: (connectedCount: number) => void;
  onGamepadMenuAction?: (action: GamepadMenuAction) => boolean;
  onActiveDeviceChange?: (device: ActiveInputDevice) => void;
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
  private customKeyBindings: P1KeyBindings | null = null;
  private boundKeyCodes = new Set<string>();
  private keyCaptureHandler: ((e: KeyboardEvent) => boolean) | null = null;

  private touchOverride: boolean | null = null;
  private touchActive = false;
  private touchVisibleInGameplay = false;
  private els: TouchElements;

  // Floating virtual stick state
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private cachedStickRect: DOMRect | null = null;
  private touchDir = { left: false, right: false, up: false, down: false };

  // Multi-touch arcade button tracking
  private activeButtonPointers = new Map<number, { action: TouchButtonAction; el: HTMLElement }>();
  private touchButtons: Record<TouchButtonAction, boolean> = {
    light: false,
    heavy: false,
    kick: false,
    special1: false,
    super: false,
  };
  private touchButtonsLatched: Record<TouchButtonAction, boolean> = {
    light: false,
    heavy: false,
    kick: false,
    special1: false,
    super: false,
  };
  private superBtnEl: HTMLElement | null = null;
  private superReady = false;

  // Standard Web Gamepad API state (Bluetooth Xbox / PlayStation / Nintendo / iOS controllers)
  private connectedGamepadCount = 0;
  private gamepadAutoHideTouch = false;
  private activeInputDevice: ActiveInputDevice = 'keyboard';
  private prevPadStartPressed: [boolean, boolean] = [false, false];
  private prevMenuBtns = { confirm: false, back: false, lb: false, rb: false };
  private menuDirHoldFrames = { up: 0, down: 0, left: 0, right: 0 };
  private cachedPadInputs: [InputState, InputState] = [createEmptyInput(), createEmptyInput()];

  private onFirstGesture?: () => void;
  private onPauseToggle?: () => void;
  private onTouchVisibilityChange?: (visible: boolean) => void;
  private onGamepadConnectionChange?: (connectedCount: number) => void;
  private onGamepadMenuAction?: (action: GamepadMenuAction) => boolean;
  private onActiveDeviceChange?: (device: ActiveInputDevice) => void;

  constructor(els: TouchElements, callbacks: InputCallbacks = {}) {
    this.els = els;
    this.onFirstGesture = callbacks.onFirstGesture;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onTouchVisibilityChange = callbacks.onTouchVisibilityChange;
    this.onGamepadConnectionChange = callbacks.onGamepadConnectionChange;
    this.onGamepadMenuAction = callbacks.onGamepadMenuAction;
    this.onActiveDeviceChange = callbacks.onActiveDeviceChange;
    this.superBtnEl = els.buttonsZoneEl.querySelector<HTMLElement>('[data-action="super"]');
    this.superBtnEl?.setAttribute('aria-hidden', 'true');

    this.bindKeyboard();
    this.bindTouchControls();
    this.bindGamepadEvents();
    window.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (this.gamepadAutoHideTouch) {
          this.gamepadAutoHideTouch = false;
          this.updateAutoTouchVisibility();
        }
        this.setActiveInputDevice('touch');
      }
    }, { passive: true });
    this.updateAutoTouchVisibility();
    this.activeInputDevice = this.resolveInitialInputDevice();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
  }

  private resolveInitialInputDevice(): ActiveInputDevice {
    if (this.connectedGamepadCount > 0) return 'gamepad';
    if (this.touchActive) return 'touch';
    return 'keyboard';
  }

  private setActiveInputDevice(next: ActiveInputDevice): void {
    if (next === this.activeInputDevice) return;
    this.activeInputDevice = next;
    if (this.onActiveDeviceChange) {
      this.onActiveDeviceChange(next);
    }
  }

  public getActiveInputDevice(): ActiveInputDevice {
    return this.activeInputDevice;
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

  public setKeyBindings(bindings: P1KeyBindings | null): void {
    this.customKeyBindings = bindings ? { ...bindings } : null;
    this.boundKeyCodes.clear();
    if (this.customKeyBindings) {
      for (const code of Object.values(this.customKeyBindings)) {
        this.boundKeyCodes.add(code);
      }
    }
  }

  public getKeyBindings(): P1KeyBindings | null {
    return this.customKeyBindings ? { ...this.customKeyBindings } : null;
  }

  public setKeyCaptureHandler(handler: ((e: KeyboardEvent) => boolean) | null): void {
    this.keyCaptureHandler = handler;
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
    if (this.touchActive) {
      this.setActiveInputDevice('touch');
    } else if (this.activeInputDevice === 'touch') {
      this.setActiveInputDevice(this.connectedGamepadCount > 0 ? 'gamepad' : 'keyboard');
    }
    return this.touchActive;
  }

  /**
   * Shows the contextual glowing SUPER touch button only while P1 meter is full. When hidden it
   * is display:none (no invisible tap target) and any finger still on it is released.
   */
  public setSuperReady(ready: boolean): void {
    const el = this.superBtnEl;
    if (!el || ready === this.superReady) return;
    this.superReady = ready;
    el.classList.toggle('ready', ready);
    el.setAttribute('aria-hidden', ready ? 'false' : 'true');
    if (!ready) {
      const held: number[] = [];
      this.activeButtonPointers.forEach((entry, pointerId) => {
        if (entry.el === el) held.push(pointerId);
      });
      held.forEach((pointerId) => this.releaseButtonPointer(pointerId));
      this.touchButtonsLatched.super = false;
    }
  }

  public clearAllInputs(): void {
    this.keys.clear();
    this.resetStick();
    this.activeButtonPointers.forEach(({ el }) => el.classList.remove('pressed'));
    this.activeButtonPointers.clear();
    this.clearLatchedTouchButtons();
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
      if (count === 0) {
        if (this.gamepadAutoHideTouch) {
          this.gamepadAutoHideTouch = false;
          this.updateAutoTouchVisibility();
        }
        if (this.activeInputDevice === 'gamepad') {
          this.setActiveInputDevice(this.touchActive ? 'touch' : 'keyboard');
        }
      }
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

    const anyActivity =
      hasAnyGamepadActivity(this.cachedPadInputs[0]) ||
      (this.mode === 'local2p' && hasAnyGamepadActivity(this.cachedPadInputs[1])) ||
      freshStart;

    if (anyActivity) {
      if (this.onFirstGesture) this.onFirstGesture();
      this.setActiveInputDevice('gamepad');
      if (this.touchOverride === null && !this.gamepadAutoHideTouch) {
        this.gamepadAutoHideTouch = true;
        this.updateAutoTouchVisibility();
      }
    }

    // Edge-triggered & repeat-debounced menu navigation on Pad 0
    if (pad0 && this.onGamepadMenuAction) {
      const p0 = this.cachedPadInputs[0];
      const dirs: Array<'up' | 'down' | 'left' | 'right'> = ['up', 'down', 'left', 'right'];
      for (const d of dirs) {
        if (p0[d]) {
          this.menuDirHoldFrames[d] += 1;
          const f = this.menuDirHoldFrames[d];
          if (f === 1 || (f >= 20 && (f - 20) % 8 === 0)) {
            this.onGamepadMenuAction(d);
          }
        } else {
          this.menuDirHoldFrames[d] = 0;
        }
      }

      const confirm = isGamepadBtnPressed(pad0, 0); // Xbox A
      const back = isGamepadBtnPressed(pad0, 1);    // Xbox B
      const lb = isGamepadBtnPressed(pad0, 4);      // Xbox LB
      const rb = isGamepadBtnPressed(pad0, 5);      // Xbox RB

      if (confirm && !this.prevMenuBtns.confirm) this.onGamepadMenuAction('confirm');
      if (back && !this.prevMenuBtns.back) this.onGamepadMenuAction('back');
      if (lb && !this.prevMenuBtns.lb) this.onGamepadMenuAction('lb');
      if (rb && !this.prevMenuBtns.rb) this.onGamepadMenuAction('rb');

      this.prevMenuBtns = { confirm, back, lb, rb };
    } else {
      this.prevMenuBtns = { confirm: false, back: false, lb: false, rb: false };
      this.menuDirHoldFrames = { up: 0, down: 0, left: 0, right: 0 };
    }

    if (freshStart) {
      const handledByMenu = this.onGamepadMenuAction ? this.onGamepadMenuAction('start') : false;
      if (!handledByMenu && this.onPauseToggle) {
        this.onPauseToggle();
      }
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
        const prev = this.connectedGamepadCount;
        this.connectedGamepadCount = count;
        if (count > prev) {
          this.setActiveInputDevice('gamepad');
        } else if (count === 0 && this.activeInputDevice === 'gamepad') {
          this.setActiveInputDevice(this.touchActive ? 'touch' : 'keyboard');
        }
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
    const next = this.touchOverride !== null ? this.touchOverride : (this.detectTouchEnvironment() && !this.gamepadAutoHideTouch);
    const changed = next !== this.touchActive;
    this.touchActive = next;
    this.els.shellEl.classList.toggle('touch-active', this.touchActive);
    this.syncTouchDomVisibility();
    if (changed && this.onTouchVisibilityChange) {
      this.onTouchVisibilityChange(this.touchActive);
    }
  }

  private refreshStickRect(): DOMRect {
    const rect = this.els.stickZoneEl.getBoundingClientRect();
    this.cachedStickRect = rect;
    return rect;
  }

  private syncTouchDomVisibility(): void {
    const show = this.touchActive && this.touchVisibleInGameplay;
    this.els.touchLayerEl.classList.toggle('hidden', !show);
    if (show) {
      this.refreshStickRect();
    } else {
      this.cachedStickRect = null;
      this.resetStick();
      this.activeButtonPointers.forEach(({ el }) => el.classList.remove('pressed'));
      this.activeButtonPointers.clear();
      this.clearLatchedTouchButtons();
      this.recomputeTouchButtons();
    }
  }

  private handleResize = (): void => {
    this.updateAutoTouchVisibility();
    if (this.touchActive && this.touchVisibleInGameplay) {
      this.refreshStickRect();
    } else {
      this.cachedStickRect = null;
    }
  };

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.onFirstGesture) this.onFirstGesture();
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        this.setActiveInputDevice('keyboard');
      }

      if (this.keyCaptureHandler) {
        const consumed = this.keyCaptureHandler(e);
        if (consumed) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
      }

      if (e.code === 'Escape' && !e.repeat) {
        if (this.onPauseToggle) this.onPauseToggle();
        return;
      }

      if (GAME_KEYS.has(e.code) || this.boundKeyCodes.has(e.code)) {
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

    window.addEventListener('neonbreaker-suspend-audio', () => {
      this.clearAllInputs();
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
      this.setActiveInputDevice('touch');
      if (this.stickPointerId !== null) return;

      this.stickPointerId = e.pointerId;
      try {
        stickZoneEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      // Cache rect on pointerdown (never queried inside pointermove)
      const rect = this.refreshStickRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;
      const baseHalf = window.innerHeight <= 500 ? 48 : 58;
      const padX = Math.min(baseHalf, rect.width * 0.35);
      const padY = Math.min(baseHalf, rect.height * 0.35);
      this.stickOriginX = Math.max(padX, Math.min(rect.width - padX, rawX));
      this.stickOriginY = Math.max(padY, Math.min(rect.height - padY, rawY));

      this.els.stickBaseEl.style.left = `${this.stickOriginX}px`;
      this.els.stickBaseEl.style.top = `${this.stickOriginY}px`;
      this.els.stickBaseEl.classList.add('visible');
      stickZoneEl.classList.add('active');

      this.updateStickVector(rawX - this.stickOriginX, rawY - this.stickOriginY, rawX, rawY);
    });

    stickZoneEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      const rect = this.cachedStickRect;
      if (!rect) return;
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;
      const dx = rawX - this.stickOriginX;
      const dy = rawY - this.stickOriginY;
      this.updateStickVector(dx, dy, rawX, rawY);
    });

    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      this.resetStick();
    };
    stickZoneEl.addEventListener('pointerup', endStick);
    stickZoneEl.addEventListener('pointercancel', endStick);
    stickZoneEl.addEventListener('lostpointercapture', endStick);

    const releaseButtonPointer = (pointerId: number): void => this.releaseButtonPointer(pointerId);

    // Y/X/B/A diamond + contextual SUPER. Each finger is tracked by its own pointerId, so the
    // stick and any number of buttons (e.g. X + A two-finger Throw) register simultaneously.
    const buttons = buttonsZoneEl.querySelectorAll<HTMLElement>('.touch-btn');
    buttons.forEach((btn) => {
      const action = btn.dataset.action as TouchButtonAction | undefined;
      if (!action) return;

      btn.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onFirstGesture) this.onFirstGesture();
        this.setActiveInputDevice('touch');
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event lacks capture
        }
        btn.classList.add('pressed');
        this.activeButtonPointers.set(e.pointerId, { action, el: btn });
        this.touchButtons[action] = true;
        this.touchButtonsLatched[action] = true;
        pulseHaptic(action === 'super' ? 'medium' : 'light');
      });

      const releaseBtn = (e: PointerEvent) => {
        if (!this.activeButtonPointers.has(e.pointerId)) return;
        e.preventDefault();
        releaseButtonPointer(e.pointerId);
      };

      btn.addEventListener('pointerup', releaseBtn);
      btn.addEventListener('pointercancel', releaseBtn);
    });

    // Global safety net so multi-touch pointers never get stuck if capture isn't supported
    window.addEventListener('pointerup', (e: PointerEvent) => {
      if (e.pointerId === this.stickPointerId) {
        this.resetStick();
      }
      if (this.activeButtonPointers.has(e.pointerId)) {
        releaseButtonPointer(e.pointerId);
      }
    });
    window.addEventListener('pointercancel', (e: PointerEvent) => {
      if (e.pointerId === this.stickPointerId) {
        this.resetStick();
      }
      if (this.activeButtonPointers.has(e.pointerId)) {
        releaseButtonPointer(e.pointerId);
      }
    });
  }

  private releaseButtonPointer(pointerId: number): void {
    const entry = this.activeButtonPointers.get(pointerId);
    if (!entry) return;
    this.activeButtonPointers.delete(pointerId);

    // Only remove pressed visual if no other active finger is still holding the same button
    let stillHeld = false;
    this.activeButtonPointers.forEach((other) => {
      if (other.el === entry.el) stillHeld = true;
    });
    if (!stillHeld) {
      entry.el.classList.remove('pressed');
    }
    this.recomputeTouchButtons();
  }

  private updateStickVector(dx: number, dy: number, rawX?: number, rawY?: number): void {
    const compact = window.innerHeight <= 500;
    const maxRadius = compact ? 38 : 46;
    const baseHalf = compact ? 48 : 58;
    let dist = Math.hypot(dx, dy);

    // Smooth follow-origin when thumb pushes past maxRadius so reversing direction is instant
    if (dist > maxRadius) {
      const excess = dist - maxRadius;
      const invDist = 1 / dist;
      const ux = dx * invDist;
      const uy = dy * invDist;

      let nextOriginX = this.stickOriginX + ux * excess;
      let nextOriginY = this.stickOriginY + uy * excess;
      const rect = this.cachedStickRect;
      if (rect) {
        const padX = Math.min(baseHalf, rect.width * 0.35);
        const padY = Math.min(baseHalf, rect.height * 0.35);
        nextOriginX = Math.max(padX, Math.min(rect.width - padX, nextOriginX));
        nextOriginY = Math.max(padY, Math.min(rect.height - padY, nextOriginY));
      }

      this.stickOriginX = nextOriginX;
      this.stickOriginY = nextOriginY;
      this.els.stickBaseEl.style.left = `${this.stickOriginX.toFixed(1)}px`;
      this.els.stickBaseEl.style.top = `${this.stickOriginY.toFixed(1)}px`;

      if (rawX !== undefined && rawY !== undefined) {
        dx = rawX - this.stickOriginX;
        dy = rawY - this.stickOriginY;
        dist = Math.hypot(dx, dy);
      } else {
        dx = ux * maxRadius;
        dy = uy * maxRadius;
        dist = maxRadius;
      }
    }

    const clampedDist = Math.min(dist, maxRadius);
    const knobX = dist > 0.001 ? (dx / dist) * clampedDist : 0;
    const knobY = dist > 0.001 ? (dy / dist) * clampedDist : 0;

    this.els.stickKnobEl.style.transform = `translate3d(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px, 0)`;

    // Snappy fighting-game directional thresholds (6px horizontal deadzone for instant dashes/reversals)
    this.touchDir.left = dx < -6;
    this.touchDir.right = dx > 6;
    this.touchDir.up = dy < -20;
    this.touchDir.down = dy > 16;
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

  private clearLatchedTouchButtons(): void {
    this.touchButtonsLatched.light = false;
    this.touchButtonsLatched.heavy = false;
    this.touchButtonsLatched.kick = false;
    this.touchButtonsLatched.special1 = false;
    this.touchButtonsLatched.super = false;
  }

  private recomputeTouchButtons(): void {
    this.touchButtons.light = false;
    this.touchButtons.heavy = false;
    this.touchButtons.kick = false;
    this.touchButtons.special1 = false;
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
    } else if (this.customKeyBindings) {
      const b = this.customKeyBindings;
      input.left = this.isDown(b.left);
      input.right = this.isDown(b.right);
      input.up = this.isDown(b.up);
      input.down = this.isDown(b.down);
      input.light = this.isDown(b.light);
      input.heavy = this.isDown(b.heavy);
      input.kick = this.isDown(b.kick);
      input.special1 = this.isDown(b.special1);
      input.special2 = this.isDown(b.special2);
      input.super = this.isDown(b.super);
      input.throwBtn = this.isDown(b.throwBtn);
      input.exBtn = this.isDown(b.exBtn);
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

    // Merge virtual touch controls cleanly into P1 input (including sub-frame latched taps)
    if (this.touchActive && this.touchVisibleInGameplay) {
      input.left = input.left || this.touchDir.left;
      input.right = input.right || this.touchDir.right;
      input.up = input.up || this.touchDir.up;
      input.down = input.down || this.touchDir.down;
      input.light = input.light || this.touchButtons.light || this.touchButtonsLatched.light;
      input.heavy = input.heavy || this.touchButtons.heavy || this.touchButtonsLatched.heavy;
      input.kick = input.kick || this.touchButtons.kick || this.touchButtonsLatched.kick;
      input.special1 =
        input.special1 || this.touchButtons.special1 || this.touchButtonsLatched.special1;
      input.super = input.super || this.touchButtons.super || this.touchButtonsLatched.super;
      this.clearLatchedTouchButtons();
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
