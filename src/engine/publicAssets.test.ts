import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_TRACK_URLS, SFX_CLIP_KEYS } from './audio';
import { ROSTER_ORDER } from './fighters';
import { NARRATION_CLIPS } from './narration';
import { STAGE_LIST } from './stages';

const ROOT = resolve(__dirname, '../..');
const PUBLIC_DIR = join(ROOT, 'public');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

// Compare exact paths so a filename that differs only by case fails here,
// even when the local filesystem is case insensitive.
const publicFiles = new Set(
  walk(PUBLIC_DIR).map((path) => relative(PUBLIC_DIR, path).split(sep).join('/')),
);

function missing(paths: string[]): string[] {
  return paths.filter((path) => !publicFiles.has(path));
}

const sources = [
  ...walk(join(ROOT, 'src')).filter((path) => /\.(ts|css|json)$/.test(path) && !path.endsWith('.test.ts')),
  join(ROOT, 'index.html'),
];

describe('public assets', () => {
  it('has every literal public asset path referenced by the game', () => {
    const refs: { file: string; asset: string }[] = [];
    const pattern = /(?:^|[^\w.-])((?:sprites|audio)\/[\w./-]+\.(?:png|jpe?g|webp|gif|svg|mp3|ogg|wav|m4a))(?=$|[^\w.-])/gi;
    for (const file of sources) {
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(pattern)) {
        refs.push({ file: relative(ROOT, file), asset: match[1] });
      }
    }
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.filter(({ asset }) => !publicFiles.has(asset))).toEqual([]);
  });

  it('has every stage, fighter sprite, and generated audio asset', () => {
    const paths = [
      ...STAGE_LIST.map((stage) => stage.imageFile),
      ...ROSTER_ORDER.flatMap((id) =>
        ['idle', 'walk', 'attacks', 'specials', 'reactions', 'portrait'].map(
          (sheet) => 'sprites/' + id + '/' + sheet + '.png',
        ),
      ),
      ...Object.values(MUSIC_TRACK_URLS),
      ...SFX_CLIP_KEYS.map((key) => 'audio/sfx/' + key + '.mp3'),
      ...Object.values(NARRATION_CLIPS).map((clip) => clip.file),
      'favicon.png',
      'apple-touch-icon.png',
      'icon-512.png',
      'og-image.png',
    ];
    expect(missing(paths)).toEqual([]);
  });

  it('ships WebP stage backdrops, removes redundant neon_rooftop PNG, and keeps music compact', () => {
    expect(publicFiles.has('sprites/stage_neon_rooftop.png')).toBe(false);

    for (const stage of STAGE_LIST) {
      expect(stage.imageFile.endsWith('.webp'), stage.imageFile).toBe(true);
      const file = join(PUBLIC_DIR, stage.imageFile);
      const head = readFileSync(file).subarray(0, 12);
      const riff = head.subarray(0, 4).toString('ascii');
      const webp = head.subarray(8, 12).toString('ascii');
      expect(riff, `${stage.imageFile} missing RIFF header`).toBe('RIFF');
      expect(webp, `${stage.imageFile} missing WEBP signature`).toBe('WEBP');
      expect(statSync(file).size, `${stage.imageFile} unexpectedly large`).toBeLessThan(300 * 1024);
    }

    let totalMusicBytes = 0;
    for (const relPath of Object.values(MUSIC_TRACK_URLS)) {
      const file = join(PUBLIC_DIR, relPath);
      const size = statSync(file).size;
      expect(size, `${relPath} too small`).toBeGreaterThan(100 * 1024);
      expect(size, `${relPath} exceeds compressed music budget`).toBeLessThan(2.2 * 1024 * 1024);
      const head = readFileSync(file).subarray(0, 3);
      const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
      const isFrame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
      expect(isId3 || isFrame, `${relPath} is not a valid MP3`).toBe(true);
      totalMusicBytes += size;
    }
    expect(totalMusicBytes).toBeLessThan(10.5 * 1024 * 1024);

    // Initial title screen media payload: 1 opening stage WebP + idle & portrait for each fighter.
    const initialMediaBytes =
      statSync(join(PUBLIC_DIR, STAGE_LIST[0].imageFile)).size +
      ROSTER_ORDER.reduce(
        (sum, id) =>
          sum +
          statSync(join(PUBLIC_DIR, `sprites/${id}/idle.png`)).size +
          statSync(join(PUBLIC_DIR, `sprites/${id}/portrait.png`)).size,
        0,
      );
    expect(initialMediaBytes).toBeLessThan(900 * 1024);
  });

  it('resolves the character select background against the document', () => {
    const hud = readFileSync(join(ROOT, 'src/ui/hud.ts'), 'utf8');
    const css = readFileSync(join(ROOT, 'src/style.css'), 'utf8');
    expect(css).toContain('background-image: var(--cs-stage-bg, none)');
    expect(hud).toMatch(
      /const stageBackdropUrl = new URL\(\s*[^;]*selectedStage\.imageFile[^;]*document\.baseURI,?\s*\)\.href/,
    );
    expect(hud).toContain("--cs-stage-bg: url('${stageBackdropUrl}')");
  });
});
