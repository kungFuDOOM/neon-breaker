#!/usr/bin/env node
/**
 * Captures the "before" half of the update trailer's wipes: checks out an older build into a temporary
 * worktree, runs src/trailer/compareScenes.ts through it and saves the frames to trailer-out/before/.
 *
 *   node scripts/capture-before.mjs [git-ref] [out-dir]   # default: the last build before the Dec 25-29 update
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ref = process.argv[2] ?? '6314044';
const outDir = resolve(process.argv[3] ?? join(root, 'trailer-out/before'));
const tree = join(mkdtempSync(join(tmpdir(), 'nb-before-')), 'tree');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'inherit' });

git('worktree', 'add', '--quiet', '--detach', tree, ref);
try {
  symlinkSync(join(root, 'node_modules'), join(tree, 'node_modules'));
  mkdirSync(join(tree, 'src/trailer'), { recursive: true });
  copyFileSync(join(root, 'src/trailer/compareScenes.ts'), join(tree, 'src/trailer/compareScenes.ts'));
  writeFileSync(join(tree, 'before.html'), '<canvas id="c" width="960" height="540"></canvas><script type="module" src="/src/trailer/before.ts"></script>');
  writeFileSync(
    join(tree, 'src/trailer/before.ts'),
    `import { createGameState, stepGame } from '../engine/combat';
import { ArcadeRenderer } from '../engine/renderer';
import { createEmptyInput } from '../engine/types';
import { COMPARE_SCENES, sceneInput, setupScene } from './compareScenes';
const canvas = document.getElementById('c') as HTMLCanvasElement;
const r = new ArcadeRenderer(canvas);
r.setViewportAspect(16 / 9);
(window as any).capture = async (k: number) => {
  await r.preloadAll();
  const sc = COMPARE_SCENES[k];
  const s = createGameState(sc.p1, sc.p2, { skipIntro: true, mode: 'vsCpu', stageId: sc.stage });
  setupScene(s, sc);
  r.resetTransientVfx();
  const out: string[] = [];
  for (let f = 0; f < sc.from + sc.frames; f++) {
    stepGame(s, [sceneInput(sc, f, createEmptyInput()), createEmptyInput()]);
    r.ingestSimulationTick(s);
    r.render(s);
    if (f >= sc.from) out.push(canvas.toDataURL('image/webp', 0.95).split(',')[1]);
  }
  return out;
};
(window as any).scenes = COMPARE_SCENES.length;
`,
  );
  const server = await createServer({ root: tree, configFile: join(tree, 'vite.config.ts'), server: { port: 5299 }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  await page.goto(`${server.resolvedUrls.local[0]}before.html`);
  await page.waitForFunction(() => window.scenes > 0);
  const count = await page.evaluate(() => window.scenes);
  for (let k = 0; k < count; k++) {
    const dir = join(outDir, String(k));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const frames = await page.evaluate((n) => window.capture(n), k);
    frames.forEach((b64, i) => writeFileSync(join(dir, `${String(i).padStart(3, '0')}.webp`), Buffer.from(b64, 'base64')));
    console.log(`scene ${k}: ${frames.length} frames`);
  }
  await browser.close();
  await server.close();
} finally {
  git('worktree', 'remove', '--force', tree);
  rmSync(dirname(tree), { recursive: true, force: true });
}
