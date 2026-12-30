import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  SETTINGS_STORAGE_KEY,
  SettingsStore,
  type SettingsStorage,
} from './settings';

function createMemoryStorage(initial: Record<string, string> = {}): SettingsStorage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('settings persistence', () => {
  it('returns DEFAULT_SETTINGS when storage is empty or unavailable', () => {
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(createMemoryStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips mute flags, volumes, and keyboard layout through storage', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);

    const updated = store.update({
      sfxEnabled: false,
      bgmEnabled: true,
      sfxVolume: 0.35,
      musicVolume: 0.65,
      layout: 'classic',
    });

    expect(updated).toEqual({
      sfxEnabled: false,
      bgmEnabled: true,
      sfxVolume: 0.35,
      musicVolume: 0.65,
      layout: 'classic',
    });

    const reloaded = new SettingsStore(storage);
    expect(reloaded.get()).toEqual(updated);
  });

  it('clamps out-of-range volumes and rejects invalid types or layouts', () => {
    expect(clampVolume(-0.5, 0.8)).toBe(0);
    expect(clampVolume(2.5, 0.8)).toBe(1);
    expect(clampVolume(Number.NaN, 0.8)).toBe(0.8);
    expect(clampVolume(Number.POSITIVE_INFINITY, 0.8)).toBe(0.8);
    expect(clampVolume('0.5', 0.8)).toBe(0.8);

    const storage = createMemoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        sfxEnabled: 'yes',
        bgmEnabled: false,
        sfxVolume: -4,
        musicVolume: 9,
        layout: 'invalid_layout',
      }),
    });

    expect(loadSettings(storage)).toEqual({
      sfxEnabled: true,
      bgmEnabled: false,
      sfxVolume: 0,
      musicVolume: 1,
      layout: 'standard',
    });
  });

  it('recovers cleanly from corrupted JSON and throwing storage', () => {
    const corrupt = createMemoryStorage({ [SETTINGS_STORAGE_KEY]: '{not valid json' });
    expect(loadSettings(corrupt)).toEqual(DEFAULT_SETTINGS);

    const throwing: SettingsStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings({ ...DEFAULT_SETTINGS }, throwing)).not.toThrow();

    const store = new SettingsStore(throwing);
    expect(store.update({ musicVolume: 0.4 }).musicVolume).toBe(0.4);
  });
});
