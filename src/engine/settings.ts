import type { SinglePlayerLayout } from './input';

export const SETTINGS_STORAGE_KEY = 'nb.settings.v1';

export interface GameSettings {
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  layout: SinglePlayerLayout;
}

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  sfxEnabled: true,
  bgmEnabled: true,
  sfxVolume: 1,
  musicVolume: 1,
  layout: 'standard',
};

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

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

export function loadSettings(storage: SettingsStorage | null = defaultStorage()): GameSettings {
  const base: GameSettings = { ...DEFAULT_SETTINGS };
  if (!storage) return base;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : base.sfxEnabled,
      bgmEnabled: typeof parsed.bgmEnabled === 'boolean' ? parsed.bgmEnabled : base.bgmEnabled,
      sfxVolume: clampVolume(parsed.sfxVolume, base.sfxVolume),
      musicVolume: clampVolume(parsed.musicVolume, base.musicVolume),
      layout: parseLayout(parsed.layout, base.layout),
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
    return { ...this.current };
  }

  public update(patch: Partial<GameSettings>): GameSettings {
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
      layout:
        patch.layout !== undefined ? parseLayout(patch.layout, this.current.layout) : this.current.layout,
    };
    this.current = next;
    saveSettings(next, this.storage);
    return { ...next };
  }
}
