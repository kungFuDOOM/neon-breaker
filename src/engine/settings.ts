import type { AiDifficulty } from './ai';
import type { SinglePlayerLayout } from './input';

export const SETTINGS_STORAGE_KEY = 'nb.settings.v1';

export type ScreenShakeSetting = 'off' | 'low' | 'full';

export type RemappableAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'light'
  | 'heavy'
  | 'kick'
  | 'special1'
  | 'special2'
  | 'throwBtn'
  | 'exBtn'
  | 'super';

export const REMAPPABLE_ACTIONS: readonly RemappableAction[] = [
  'up',
  'down',
  'left',
  'right',
  'light',
  'heavy',
  'kick',
  'special1',
  'special2',
  'throwBtn',
  'exBtn',
  'super',
] as const;

export const REMAPPABLE_ACTION_LABELS: Readonly<Record<RemappableAction, string>> = {
  up: 'UP',
  down: 'DOWN',
  left: 'LEFT',
  right: 'RIGHT',
  light: 'LIGHT',
  heavy: 'HEAVY',
  kick: 'KICK',
  special1: 'SPECIAL 1',
  special2: 'SPECIAL 2',
  throwBtn: 'THROW',
  exBtn: 'EX',
  super: 'SUPER',
};

export type P1KeyBindings = Record<RemappableAction, string>;

export const DEFAULT_P1_KEY_BINDINGS_STANDARD: Readonly<P1KeyBindings> = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  light: 'KeyJ',
  heavy: 'KeyK',
  kick: 'KeyL',
  special1: 'KeyU',
  special2: 'KeyI',
  throwBtn: 'KeyY',
  exBtn: 'KeyH',
  super: 'KeyO',
};

export const DEFAULT_P1_KEY_BINDINGS_CLASSIC: Readonly<P1KeyBindings> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  light: 'KeyZ',
  heavy: 'KeyX',
  kick: 'KeyC',
  special1: 'KeyA',
  special2: 'KeyS',
  throwBtn: 'KeyY',
  exBtn: 'KeyH',
  super: 'KeyD',
};

export const SCREEN_SHAKE_ORDER: readonly ScreenShakeSetting[] = ['off', 'low', 'full'] as const;

const RESERVED_KEY_CODES = new Set<string>([
  'Escape',
  'Tab',
  'CapsLock',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'ContextMenu',
  'PrintScreen',
  'ScrollLock',
  'Pause',
  'NumLock',
  'Unidentified',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

export interface GameSettings {
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  layout: SinglePlayerLayout;
  difficulty: AiDifficulty;
  screenShake: ScreenShakeSetting;
  reducedFlashes: boolean;
  keyBindings: P1KeyBindings | null;
}

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  sfxEnabled: true,
  bgmEnabled: true,
  sfxVolume: 1,
  musicVolume: 1,
  layout: 'standard',
  difficulty: 'normal',
  screenShake: 'full',
  reducedFlashes: false,
  keyBindings: null,
};

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface RebindResult {
  bindings: P1KeyBindings;
  swappedWith: RemappableAction | null;
  changed: boolean;
  rejectedReason?: 'invalid' | 'reserved';
}

export function getDefaultP1KeyBindings(layout: SinglePlayerLayout): P1KeyBindings {
  return layout === 'classic'
    ? { ...DEFAULT_P1_KEY_BINDINGS_CLASSIC }
    : { ...DEFAULT_P1_KEY_BINDINGS_STANDARD };
}

export function isReservedKeyCode(code: string): boolean {
  return RESERVED_KEY_CODES.has(code);
}

export function cycleScreenShake(
  current: ScreenShakeSetting,
  delta: 1 | -1 = 1,
): ScreenShakeSetting {
  const idx = SCREEN_SHAKE_ORDER.indexOf(current);
  const base = idx >= 0 ? idx : 2;
  return SCREEN_SHAKE_ORDER[(base + delta + SCREEN_SHAKE_ORDER.length) % SCREEN_SHAKE_ORDER.length];
}

export function rebindAction(
  bindings: Readonly<P1KeyBindings>,
  action: RemappableAction,
  newCode: string,
): RebindResult {
  if (typeof newCode !== 'string' || newCode.trim().length === 0) {
    return {
      bindings: { ...bindings },
      swappedWith: null,
      changed: false,
      rejectedReason: 'invalid',
    };
  }
  const code = newCode.trim();
  if (isReservedKeyCode(code)) {
    return {
      bindings: { ...bindings },
      swappedWith: null,
      changed: false,
      rejectedReason: 'reserved',
    };
  }
  if (bindings[action] === code) {
    return {
      bindings: { ...bindings },
      swappedWith: null,
      changed: false,
    };
  }

  const next: P1KeyBindings = { ...bindings };
  let swappedWith: RemappableAction | null = null;
  for (const other of REMAPPABLE_ACTIONS) {
    if (other !== action && next[other] === code) {
      swappedWith = other;
      break;
    }
  }

  if (swappedWith) {
    next[swappedWith] = bindings[action];
  }
  next[action] = code;

  return {
    bindings: next,
    swappedWith,
    changed: true,
  };
}

const KEY_CODE_LABEL_MAP: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'SPACE',
  ShiftLeft: 'L-SHIFT',
  ShiftRight: 'R-SHIFT',
  ControlLeft: 'L-CTRL',
  ControlRight: 'R-CTRL',
  AltLeft: 'L-ALT',
  AltRight: 'R-ALT',
  Enter: 'ENTER',
  NumpadEnter: 'NUM-ENT',
  Backspace: 'BKSP',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  NumpadDecimal: 'NUM.',
  NumpadAdd: 'NUM+',
  NumpadSubtract: 'NUM-',
  NumpadMultiply: 'NUM*',
  NumpadDivide: 'NUM/',
  Insert: 'INS',
  Delete: 'DEL',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PGUP',
  PageDown: 'PGDN',
};

export function formatKeyCode(code: string): string {
  if (!code) return '?';
  if (KEY_CODE_LABEL_MAP[code]) return KEY_CODE_LABEL_MAP[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `NUM${code.slice(6)}`;
  return code.toUpperCase().slice(0, 8);
}

function defaultStorage(): SettingsStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    /* private browsing or blocked storage */
  }
  return null;
}

export function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return Math.round(value * 100) / 100;
}

function parseLayout(value: unknown, fallback: SinglePlayerLayout): SinglePlayerLayout {
  return value === 'standard' || value === 'classic' ? value : fallback;
}

function parseDifficulty(value: unknown, fallback: AiDifficulty): AiDifficulty {
  return value === 'easy' || value === 'normal' || value === 'hard' ? value : fallback;
}

function parseScreenShake(
  value: unknown,
  fallback: ScreenShakeSetting,
): ScreenShakeSetting {
  return value === 'off' || value === 'low' || value === 'full' ? value : fallback;
}

function parseKeyBindings(
  value: unknown,
  layout: SinglePlayerLayout,
): P1KeyBindings | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const defaults = getDefaultP1KeyBindings(layout);
  const altDefaults = getDefaultP1KeyBindings(layout === 'classic' ? 'standard' : 'classic');
  const result = {} as P1KeyBindings;
  const seen = new Set<string>();
  const missing: RemappableAction[] = [];

  for (const action of REMAPPABLE_ACTIONS) {
    const candidate = raw[action];
    if (
      typeof candidate === 'string' &&
      candidate.trim().length > 0 &&
      !isReservedKeyCode(candidate.trim()) &&
      !seen.has(candidate.trim())
    ) {
      const clean = candidate.trim();
      result[action] = clean;
      seen.add(clean);
    } else {
      missing.push(action);
    }
  }

  if (missing.length > 0) {
    const fallbackPool = [
      ...Object.values(defaults),
      ...Object.values(altDefaults),
      'KeyQ',
      'KeyE',
      'KeyR',
      'KeyT',
      'KeyF',
      'KeyG',
      'KeyV',
      'KeyB',
      'KeyN',
      'KeyM',
      'Space',
    ];
    for (const action of missing) {
      const preferred = defaults[action];
      if (!seen.has(preferred)) {
        result[action] = preferred;
        seen.add(preferred);
        continue;
      }
      const nextUnused = fallbackPool.find((k) => !isReservedKeyCode(k) && !seen.has(k));
      if (!nextUnused) return null;
      result[action] = nextUnused;
      seen.add(nextUnused);
    }
  }

  return result;
}

function cloneSettings(settings: GameSettings): GameSettings {
  return {
    ...settings,
    keyBindings: settings.keyBindings ? { ...settings.keyBindings } : null,
  };
}

export function loadSettings(storage: SettingsStorage | null = defaultStorage()): GameSettings {
  const base: GameSettings = cloneSettings(DEFAULT_SETTINGS);
  if (!storage) return base;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return base;
    const layout = parseLayout(parsed.layout, base.layout);
    return {
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : base.sfxEnabled,
      bgmEnabled: typeof parsed.bgmEnabled === 'boolean' ? parsed.bgmEnabled : base.bgmEnabled,
      sfxVolume: clampVolume(parsed.sfxVolume, base.sfxVolume),
      musicVolume: clampVolume(parsed.musicVolume, base.musicVolume),
      layout,
      difficulty: parseDifficulty(parsed.difficulty, base.difficulty),
      screenShake: parseScreenShake(parsed.screenShake, base.screenShake),
      reducedFlashes:
        typeof parsed.reducedFlashes === 'boolean' ? parsed.reducedFlashes : base.reducedFlashes,
      keyBindings: parseKeyBindings(parsed.keyBindings, layout),
    };
  } catch {
    return base;
  }
}

export function saveSettings(
  settings: GameSettings,
  storage: SettingsStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* ignore quota or restricted storage errors */
  }
}

export class SettingsStore {
  private current: GameSettings;
  private readonly storage: SettingsStorage | null;

  constructor(storage: SettingsStorage | null = defaultStorage()) {
    this.storage = storage;
    this.current = loadSettings(storage);
  }

  public get(): GameSettings {
    return cloneSettings(this.current);
  }

  public update(patch: Partial<GameSettings>): GameSettings {
    const layout =
      patch.layout !== undefined ? parseLayout(patch.layout, this.current.layout) : this.current.layout;
    const keyBindings =
      patch.keyBindings === undefined
        ? this.current.keyBindings
          ? { ...this.current.keyBindings }
          : null
        : patch.keyBindings === null
          ? null
          : parseKeyBindings(patch.keyBindings, layout);

    const next: GameSettings = {
      sfxEnabled:
        typeof patch.sfxEnabled === 'boolean' ? patch.sfxEnabled : this.current.sfxEnabled,
      bgmEnabled:
        typeof patch.bgmEnabled === 'boolean' ? patch.bgmEnabled : this.current.bgmEnabled,
      sfxVolume:
        patch.sfxVolume !== undefined
          ? clampVolume(patch.sfxVolume, this.current.sfxVolume)
          : this.current.sfxVolume,
      musicVolume:
        patch.musicVolume !== undefined
          ? clampVolume(patch.musicVolume, this.current.musicVolume)
          : this.current.musicVolume,
      layout,
      difficulty:
        patch.difficulty !== undefined
          ? parseDifficulty(patch.difficulty, this.current.difficulty)
          : this.current.difficulty,
      screenShake:
        patch.screenShake !== undefined
          ? parseScreenShake(patch.screenShake, this.current.screenShake)
          : this.current.screenShake,
      reducedFlashes:
        typeof patch.reducedFlashes === 'boolean'
          ? patch.reducedFlashes
          : this.current.reducedFlashes,
      keyBindings,
    };
    this.current = next;
    saveSettings(next, this.storage);
    return cloneSettings(next);
  }

  public resetKeyBindings(): GameSettings {
    return this.update({ keyBindings: null });
  }
}
