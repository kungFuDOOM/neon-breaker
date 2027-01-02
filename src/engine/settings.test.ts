import { describe, expect, it } from 'vitest';
import { computeEffectiveShake, getScreenShakeMultiplier } from './renderer';
import {
  clampVolume,
  cycleScreenShake,
  DEFAULT_P1_KEY_BINDINGS_CLASSIC,
  DEFAULT_P1_KEY_BINDINGS_STANDARD,
  DEFAULT_SETTINGS,
  formatKeyCode,
  getDefaultP1KeyBindings,
  isReservedKeyCode,
  loadSettings,
  rebindAction,
  REMAPPABLE_ACTIONS,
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

  it('round-trips mute flags, volumes, layout, difficulty, and visual comfort settings through storage', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);

    const updated = store.update({
      sfxEnabled: false,
      bgmEnabled: true,
      sfxVolume: 0.35,
      musicVolume: 0.65,
      layout: 'classic',
      difficulty: 'hard',
      screenShake: 'low',
      reducedFlashes: true,
    });

    expect(updated).toEqual({
      sfxEnabled: false,
      bgmEnabled: true,
      sfxVolume: 0.35,
      musicVolume: 0.65,
      layout: 'classic',
      difficulty: 'hard',
      screenShake: 'low',
      reducedFlashes: true,
      keyBindings: null,
    });

    const reloaded = new SettingsStore(storage);
    expect(reloaded.get()).toEqual(updated);
  });

  it('persists difficulty across all valid IDs and falls back to normal on invalid stored values', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);

    for (const diff of ['easy', 'normal', 'hard'] as const) {
      store.update({ difficulty: diff });
      expect(new SettingsStore(storage).get().difficulty).toBe(diff);
    }

    const corruptDiffStorage = createMemoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        difficulty: 'master',
      }),
    });
    expect(loadSettings(corruptDiffStorage).difficulty).toBe('normal');
  });

  it('clamps out-of-range volumes and rejects invalid types, layouts, difficulty, and visual settings', () => {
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
        difficulty: 'impossible',
        screenShake: 'mega',
        reducedFlashes: 'true',
      }),
    });

    expect(loadSettings(storage)).toEqual({
      sfxEnabled: true,
      bgmEnabled: false,
      sfxVolume: 0,
      musicVolume: 1,
      layout: 'standard',
      difficulty: 'normal',
      screenShake: 'full',
      reducedFlashes: false,
      keyBindings: null,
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

describe('P1 key remap persistence and conflict handling', () => {
  it('provides distinct defaults for standard and classic presets', () => {
    const std = getDefaultP1KeyBindings('standard');
    const cls = getDefaultP1KeyBindings('classic');
    expect(std).toEqual(DEFAULT_P1_KEY_BINDINGS_STANDARD);
    expect(cls).toEqual(DEFAULT_P1_KEY_BINDINGS_CLASSIC);
    expect(new Set(Object.values(std)).size).toBe(REMAPPABLE_ACTIONS.length);
    expect(new Set(Object.values(cls)).size).toBe(REMAPPABLE_ACTIONS.length);
  });

  it('binds unused keys and swaps cleanly on conflict with no duplicates or unbound actions', () => {
    const initial = getDefaultP1KeyBindings('standard');

    // Bind unused key
    const bindUnused = rebindAction(initial, 'light', 'KeyQ');
    expect(bindUnused.changed).toBe(true);
    expect(bindUnused.swappedWith).toBeNull();
    expect(bindUnused.rejectedReason).toBeUndefined();
    expect(bindUnused.bindings.light).toBe('KeyQ');
    expect(new Set(Object.values(bindUnused.bindings)).size).toBe(REMAPPABLE_ACTIONS.length);

    // Rebinding heavy to KeyQ swaps light and heavy
    const prevHeavy = bindUnused.bindings.heavy;
    const swapped = rebindAction(bindUnused.bindings, 'heavy', 'KeyQ');
    expect(swapped.changed).toBe(true);
    expect(swapped.swappedWith).toBe('light');
    expect(swapped.bindings.heavy).toBe('KeyQ');
    expect(swapped.bindings.light).toBe(prevHeavy);
    expect(new Set(Object.values(swapped.bindings)).size).toBe(REMAPPABLE_ACTIONS.length);

    // Rebinding to the same key is a safe no-op
    const noop = rebindAction(swapped.bindings, 'heavy', 'KeyQ');
    expect(noop.changed).toBe(false);
    expect(noop.swappedWith).toBeNull();
    expect(noop.bindings).toEqual(swapped.bindings);
  });

  it('rejects reserved and invalid key codes', () => {
    const initial = getDefaultP1KeyBindings('standard');
    for (const reserved of ['Escape', 'Tab', 'MetaLeft', 'F1', 'F12', 'Unidentified']) {
      expect(isReservedKeyCode(reserved)).toBe(true);
      const res = rebindAction(initial, 'light', reserved);
      expect(res.changed).toBe(false);
      expect(res.rejectedReason).toBe('reserved');
      expect(res.bindings).toEqual(initial);
    }

    const invalid = rebindAction(initial, 'light', '   ');
    expect(invalid.changed).toBe(false);
    expect(invalid.rejectedReason).toBe('invalid');
    expect(invalid.bindings).toEqual(initial);
  });

  it('persists custom keyBindings, prevents external mutation, and supports resetKeyBindings', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    const custom = rebindAction(getDefaultP1KeyBindings('standard'), 'light', 'KeyQ').bindings;

    const saved = store.update({ keyBindings: custom });
    expect(saved.keyBindings?.light).toBe('KeyQ');

    // Mutating returned object does not corrupt store internals
    if (saved.keyBindings) saved.keyBindings.light = 'KeyZ';
    expect(store.get().keyBindings?.light).toBe('KeyQ');

    // Reloading from storage preserves custom bindings
    const reloaded = new SettingsStore(storage);
    expect(reloaded.get().keyBindings).toEqual(custom);

    // Resetting restores null (default preset)
    const afterReset = reloaded.resetKeyBindings();
    expect(afterReset.keyBindings).toBeNull();
    expect(new SettingsStore(storage).get().keyBindings).toBeNull();
  });

  it('sanitizes corrupted duplicate or reserved keyBindings on load', () => {
    const storage = createMemoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        layout: 'standard',
        keyBindings: {
          up: 'KeyW',
          down: 'KeyW', // duplicate
          left: 'Escape', // reserved
          right: '', // invalid
          light: 'KeyQ',
          heavy: 'KeyQ', // duplicate
          kick: 'KeyL',
          special1: 'KeyU',
          special2: 'KeyI',
          throwBtn: 'KeyY',
          exBtn: 'KeyH',
          super: 'KeyO',
        },
      }),
    });

    const loaded = loadSettings(storage);
    expect(loaded.keyBindings).not.toBeNull();
    const values = Object.values(loaded.keyBindings!);
    expect(values.length).toBe(REMAPPABLE_ACTIONS.length);
    expect(new Set(values).size).toBe(REMAPPABLE_ACTIONS.length);
    for (const code of values) {
      expect(isReservedKeyCode(code)).toBe(false);
    }
    expect(loaded.keyBindings!.up).toBe('KeyW');
    expect(loaded.keyBindings!.light).toBe('KeyQ');
  });

  it('formats KeyboardEvent codes cleanly without em or en dashes', () => {
    const dashRe = /[—–]/;
    expect(formatKeyCode('KeyJ')).toBe('J');
    expect(formatKeyCode('Digit4')).toBe('4');
    expect(formatKeyCode('Numpad7')).toBe('NUM7');
    expect(formatKeyCode('Space')).toBe('SPACE');
    expect(formatKeyCode('ShiftLeft')).toBe('L-SHIFT');
    expect(formatKeyCode('ArrowUp')).toBe('↑');
    for (const code of ['KeyA', 'ShiftRight', 'ControlLeft', 'NumpadEnter', 'BracketLeft']) {
      expect(formatKeyCode(code)).not.toMatch(dashRe);
    }
  });
});

describe('screen shake and reduced flashes settings', () => {
  it('cycles ScreenShakeSetting forward and backward across off / low / full', () => {
    expect(cycleScreenShake('off', 1)).toBe('low');
    expect(cycleScreenShake('low', 1)).toBe('full');
    expect(cycleScreenShake('full', 1)).toBe('off');
    expect(cycleScreenShake('off', -1)).toBe('full');
    expect(cycleScreenShake('full', -1)).toBe('low');
    expect(cycleScreenShake('low', -1)).toBe('off');
  });

  it('scales camera shake accurately for off, low, and full settings', () => {
    expect(getScreenShakeMultiplier('off')).toBe(0);
    expect(getScreenShakeMultiplier('low')).toBeCloseTo(0.45, 5);
    expect(getScreenShakeMultiplier('full')).toBe(1);

    expect(computeEffectiveShake(10, 1.2, 6, 'off')).toBe(0);
    expect(computeEffectiveShake(-12, 1.5, -4, 'off')).toBe(0);
    expect(computeEffectiveShake(10, 1, 0, 'low')).toBeCloseTo(4.5, 5);
    expect(computeEffectiveShake(10, 1, 0, 'full')).toBe(10);
    expect(computeEffectiveShake(50, 2, 10, 'full', 22)).toBe(22);
    expect(computeEffectiveShake(-50, 2, -10, 'low', 22)).toBe(-22);
  });

  it('persists screenShake and reducedFlashes independently through SettingsStore', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);

    store.update({ screenShake: 'off', reducedFlashes: true });
    expect(new SettingsStore(storage).get()).toMatchObject({
      screenShake: 'off',
      reducedFlashes: true,
    });

    store.update({ screenShake: 'low' });
    expect(new SettingsStore(storage).get()).toMatchObject({
      screenShake: 'low',
      reducedFlashes: true,
    });
  });
});
