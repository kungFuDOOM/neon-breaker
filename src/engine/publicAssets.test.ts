import { readdirSync, readFileSync } from 'node:fs';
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
