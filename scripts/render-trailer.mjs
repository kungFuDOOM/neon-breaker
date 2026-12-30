#!/usr/bin/env node
/**
 * Renders the NEON BREAKER trailer (trailer.html) to an MP4.
 *
 *   npm run trailer                      # full 1080p60 render -> trailer-out/neon-breaker-trailer.mp4
 *   npm run trailer -- --cut gameplay    # the gameplay follow-up -> trailer-out/neon-breaker-gameplay-trailer.mp4
 *   npm run trailer -- --cut challengers # VOLT / HANA / REXX reveal -> trailer-out/neon-breaker-challengers-trailer.mp4
 *   npm run trailer -- --cut online      # online 1v1 + all ten fighters -> trailer-out/neon-breaker-online-trailer.mp4
 *   npm run trailer -- --cut update      # Dec 2026 update -> trailer-out/neon-breaker-update-trailer.mp4
 *                                        # (first: node scripts/capture-before.mjs, for its before/after shots)
 *   npm run trailer -- --from 22 --to 30 # render a time range only (seconds) for quick checks
 *   npm run trailer -- --stills 2        # dump a JPEG every 2s into trailer-out/stills (no video)
 *   npm run trailer -- --from 22 --to 30 --video-only  # silent; starts at the shot containing --from, so ranges can render in parallel
 *   npm run trailer -- --audio-only      # just the WAV soundtrack
 *
 * Needs ffmpeg on PATH and Playwright's Chromium. Starts its own Vite dev server.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createRequire } from 'node:module';

// Playwright is not a project dependency: use the one installed on the machine (NODE_PATH or local).
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'trailer-out');
mkdirSync(outDir, { recursive: true });

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const from = Number(arg('from', 0));
const to = arg('to') !== undefined ? Number(arg('to')) : undefined;
const stillsEvery = arg('stills') !== undefined ? Number(arg('stills')) : 0;
const cut = arg('cut', 'launch');
const videoOnly = args.includes('--video-only');
const audioOnly = args.includes('--audio-only');
const outFile = resolve(arg('out', join(outDir, cut === 'launch' ? 'neon-breaker-trailer.mp4' : `neon-breaker-${cut}-trailer.mp4`)));

const server = await createServer({ root, server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = `${server.resolvedUrls.local[0]}trailer.html?capture&cut=${encodeURIComponent(cut)}`;

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('[page error]', e.message));
page.on('console', (m) => {
  if (m.type() === 'warning' || m.type() === 'error') console.log(`[page ${m.type()}]`, m.text());
});
await page.goto(url);
await page.waitForFunction(() => window.trailer !== undefined, null, { timeout: 60000 });
await page.evaluate(() => window.trailer.ready());
const { fps, totalFrames } = await page.evaluate(() => ({ fps: window.trailer.fps, totalFrames: window.trailer.totalFrames }));
const shots = await page.evaluate(() => window.trailer.shotsInfo());
console.log('shots:', JSON.stringify(shots));

const first = Math.max(0, Math.floor(from * fps + 0.01));
const last = Math.min(totalFrames, to !== undefined ? Math.ceil(to * fps - 0.01) : totalFrames);

// Frames must be rendered in order from the start of a shot, so a partial render still walks from frame 0
// but only captures the requested range. Sound accumulates across the whole walk; picture only needs the shot start.
const shotFrames = shots.map((s) => Math.ceil(s.start * fps - 0.06)).filter((f) => f <= first);
const walkFrom = videoOnly ? Math.max(0, ...shotFrames) : 0;
const shouldCapture = (i) => !audioOnly && i >= first && i < last && (!stillsEvery || i % Math.round(stillsEvery * fps) === 0);

let ff = null;
const tmpTag = cut === 'launch' ? '' : `.${cut}`;
const videoTmp = videoOnly ? outFile : join(outDir, `video${tmpTag}.tmp.mp4`);
if (!stillsEvery && !audioOnly) {
  ff = spawn(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', videoTmp],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
}
if (stillsEvery) mkdirSync(join(outDir, `stills${tmpTag}`), { recursive: true });

const t0 = Date.now();
for (let i = walkFrom; i < last; i++) {
  await page.evaluate((n) => window.trailer.renderFrame(n), i);
  if (!shouldCapture(i)) continue;
  const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
  if (stillsEvery) {
    writeFileSync(join(outDir, `stills${tmpTag}`, `t${(i / fps).toFixed(2).padStart(6, '0')}.jpg`), jpg);
  } else if (!ff.stdin.write(jpg)) {
    await new Promise((r) => ff.stdin.once('drain', r));
  }
  if (i % 120 === 0) {
    const done = (i - first + 1) / Math.max(1, last - first);
    const el = (Date.now() - t0) / 1000;
    console.log(`frame ${i}/${last}  ${(done * 100).toFixed(1)}%  ${el.toFixed(0)}s elapsed`);
  }
}

if (ff) {
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
}
if (videoOnly || audioOnly) {
  if (audioOnly) writeFileSync(outFile, Buffer.from(await page.evaluate(() => window.trailer.renderAudioWav()), 'base64'));
  console.log('wrote', outFile);
} else if (ff) {
  console.log('rendering audio…');
  const b64 = await page.evaluate(() => window.trailer.renderAudioWav());
  const wav = join(outDir, `audio${tmpTag}.tmp.wav`);
  writeFileSync(wav, Buffer.from(b64, 'base64'));
  const startSec = (first / fps).toFixed(4);
  const lenSec = ((last - first) / fps).toFixed(4);
  await new Promise((res, rej) => {
    const mux = spawn(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-i', videoTmp, '-ss', startSec, '-t', lenSec, '-i', wav,
        '-af', 'loudnorm=I=-14:TP=-1.0:LRA=11', '-ar', '48000',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', outFile],
      { stdio: 'inherit' },
    );
    mux.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg mux exited ${code}`))));
  });
  console.log('wrote', outFile);
}

await browser.close();
await server.close();
