import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { SFX_CLIP_KEYS } from './audio';

const SFX_DIR = resolve(__dirname, '../../public/audio/sfx');

describe('recorded fighting sound effects', () => {
  it('ships all 18 clips as small valid MP3 files', () => {
    expect(SFX_CLIP_KEYS.length).toBe(18);
    let total = 0;
    for (const key of SFX_CLIP_KEYS) {
      const file = resolve(SFX_DIR, `${key}.mp3`);
      expect(existsSync(file), `${key}.mp3 missing`).toBe(true);
      const size = statSync(file).size;
      expect(size, `${key}.mp3 too small`).toBeGreaterThan(1000);
      total += size;
      const head = readFileSync(file).subarray(0, 3);
      const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
      const isFrame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
      expect(isId3 || isFrame, `${key}.mp3 is not MP3`).toBe(true);
    }
    expect(total).toBeLessThan(250 * 1024);
  });
});
