import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArcadeAudio } from './audio';
import { compileCutscene, CutsceneController, NARRATION_TAIL, type CompiledBeat } from './cutscene';
import { ARCADE_CUTSCENES } from './cutsceneScripts';
import { ROSTER_ORDER } from './fighters';
import { findNarrationClip, getNarrationClips, NARRATION_CLIPS } from './narration';

const PUBLIC_DIR = resolve(__dirname, '../../public');

function beatsOf(id: (typeof ROSTER_ORDER)[number]): CompiledBeat[] {
  return compileCutscene(ARCADE_CUTSCENES[id]).scenes.flatMap((s) => s.beats);
}

describe('narrator clips', () => {
  it('gives every narrator line its own existing clip, and leaves dialogue unvoiced', () => {
    const used: string[] = [];
    for (const id of ROSTER_ORDER) {
      const beats = beatsOf(id);
      expect(beats.some((b) => b.clip), id).toBe(true);
      for (const { beat, clip } of beats) {
        if (beat.speaker !== 'narrator') {
          expect(clip).toBeNull();
          continue;
        }
        expect(clip, beat.text).not.toBeNull();
        expect(clip).toMatchObject({ fighter: id, text: beat.text });
        const file = resolve(PUBLIC_DIR, clip!.file);
        expect(existsSync(file), clip!.file).toBe(true);
        const head = readFileSync(file).subarray(0, 2);
        expect(head[0] === 0xff && (head[1] & 0xe0) === 0xe0, clip!.file).toBe(true);
        used.push(clip!.file);
      }
    }
    expect(new Set(used).size).toBe(used.length);
    expect([...used].sort()).toEqual(Object.values(NARRATION_CLIPS).map((c) => c.file).sort());
    expect(used.map((f) => f.split('/').pop()).sort()).toEqual(
      readdirSync(resolve(PUBLIC_DIR, 'audio/narration')).sort(),
    );
  });

  it('has no clip for text that was never recorded', () => {
    expect(findNarrationClip('kael', 'Something else.')).toBeNull();
  });
});

describe('narrator line timing', () => {
  const voiced = ROSTER_ORDER.flatMap((id) => beatsOf(id).filter((b) => b.clip));

  it('keeps every line up until its clip is over, without cutting the reading time', () => {
    expect(voiced).toHaveLength(22);
    for (const b of voiced) {
      expect(b.end - b.start).toBeGreaterThanOrEqual(b.clip!.duration + NARRATION_TAIL - 1e-6);
      expect(b.end - b.typeEnd).toBeGreaterThanOrEqual(b.hold - 1e-6);
    }
  });

  it('still waits for the clip when the text is revealed early', () => {
    const script = ARCADE_CUTSCENES.gaius;
    const c = new CutsceneController(script);
    const beat = c.timeline.scenes[2].beats[0];
    c.seek(beat.start + 0.1);
    expect(c.advance()).toBe('revealed');
    c.update(beat.clip!.duration - 0.1);
    expect(c.getDialogue()?.beat).toBe(beat);
    c.update(NARRATION_TAIL + 0.05);
    expect(c.getDialogue()?.beat).not.toBe(beat);
  });
});

describe('narrator line events', () => {
  const script = ARCADE_CUTSCENES.kage;

  function watch() {
    const lines: Array<CompiledBeat | null> = [];
    const c = new CutsceneController(script, { onLine: (line) => lines.push(line) });
    /** Runs the clock in frames until a voiced line starts. */
    const toVoice = (): void => {
      while (!lines.at(-1)?.clip) c.update(1 / 60);
    };
    return { c, lines, toVoice };
  }

  it('starts each line exactly once, in order, when the cutscene plays by itself', () => {
    const { c, lines } = watch();
    while (!c.isComplete) c.update(1 / 60);
    const started = lines.filter((l) => l !== null);
    expect(started).toEqual(c.timeline.scenes.flatMap((s) => s.beats));
    expect(lines.at(-1)).toBeNull();
  });

  it('keeps the line going on reveal and ends it when moving on', () => {
    const { c, lines, toVoice } = watch();
    toVoice();
    const count = lines.length;
    expect(c.advance()).toBe('revealed');
    expect(lines).toHaveLength(count);
    expect(c.advance()).toBe('next');
    expect(lines).toHaveLength(count + 1);
    expect(lines.at(-1)?.clip ?? null).toBeNull();
  });

  it.each(['skip', 'dispose'] as const)('ends the line once on %s', (how) => {
    const { c, lines, toVoice } = watch();
    toVoice();
    const count = lines.length;
    c[how]();
    c[how]();
    c.update(1);
    expect(lines.slice(count)).toEqual([null]);
  });

  it('ends the line on a seek and does not start the one it lands on', () => {
    const { c, lines, toVoice } = watch();
    toVoice();
    const count = lines.length;
    c.seek(c.timeline.scenes[3].beats[0].start + 1);
    c.update(0.1);
    expect(lines.slice(count)).toEqual([null]);
  });
});

// ---------- Playback ----------
class FakeParam {
  value = 0;
  setTargetAtTime(value: number): void {
    this.value = value;
  }
}

class FakeGain {
  gain = new FakeParam();
  connect = vi.fn();
}

class FakeSource {
  buffer: { file: string } | null = null;
  loop = false;
  onended: (() => void) | null = null;
  target: unknown = null;
  start = vi.fn();
  stop = vi.fn();
  connect(target: unknown): void {
    this.target = target;
  }
}

class FakeContext {
  static last: FakeContext;
  state = 'running';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  gains: FakeGain[] = [];
  sources: FakeSource[] = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  constructor() {
    FakeContext.last = this;
  }
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createBufferSource(): FakeSource {
    const src = new FakeSource();
    this.sources.push(src);
    return src;
  }
  createBuffer(_channels: number, length: number) {
    return { file: '', getChannelData: () => new Float32Array(length) };
  }
  async decodeAudioData(data: ArrayBuffer) {
    const file = new TextDecoder().decode(data).trim();
    if (file.includes('broken')) throw new Error('decode failed');
    return { file, duration: 1 };
  }
}

describe('narrator playback', () => {
  const [first, second] = getNarrationClips('yumi');
  /** Requests for these files wait until released. */
  let gates: Map<string, Promise<void>>;
  let fetched: string[];
  let audio: ArcadeAudio;

  const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 5));
  const gate = (file: string): (() => void) => {
    let open = (): void => {};
    gates.set(file, new Promise<void>((done) => (open = done)));
    return open;
  };
  const playsOf = (file: string): FakeSource[] =>
    FakeContext.last.sources.filter((s) => s.buffer?.file.endsWith(file));
  /** Volume of whatever the music is playing through. */
  const musicLevel = (): number => {
    const music = FakeContext.last.sources.filter((s) => s.loop).at(-1)!;
    return (music.target as FakeGain).gain.value;
  };
  const voiceLevel = (src: FakeSource): number => (src.target as FakeGain).gain.value;

  beforeEach(async () => {
    gates = new Map();
    fetched = [];
    vi.stubGlobal('window', {
      AudioContext: FakeContext,
      addEventListener: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      setTimeout,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      for (const [file, opened] of gates) if (url.endsWith(file)) await opened;
      if (url.includes('missing')) throw new TypeError('offline');
      return {
        ok: true,
        headers: new Headers({ 'content-type': 'audio/mpeg' }),
        arrayBuffer: async () => new TextEncoder().encode(url.padEnd(200)).buffer,
      };
    });
    audio = new ArcadeAudio();
    audio.unlock();
    audio.setMusicScene('neo-tokyo');
    await settle();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('preloads the clips of the ending and plays one once, without loading it again', async () => {
    audio.preloadNarration([first, second]);
    await settle();
    audio.playNarration(first, 0.4);
    await settle();
    expect(fetched.filter((url) => url.endsWith(first.file))).toHaveLength(1);
    expect(fetched.filter((url) => url.endsWith(second.file))).toHaveLength(1);
    expect(playsOf(first.file)).toHaveLength(1);
    expect(playsOf(first.file)[0].start).toHaveBeenCalledTimes(1);
  });

  it('loads clips that were asked for before the first gesture', async () => {
    const early = new ArcadeAudio();
    early.preloadNarration([first]);
    expect(fetched.some((url) => url.endsWith(first.file))).toBe(false);
    early.unlock();
    await settle();
    expect(fetched.some((url) => url.endsWith(first.file))).toBe(true);
  });

  it('ducks the music while the clip plays and restores it at the end', async () => {
    const full = musicLevel();
    audio.playNarration(first, 0.4);
    await settle();
    const ducked = musicLevel();
    expect(ducked).toBeGreaterThan(0);
    expect(ducked).toBeLessThan(full * 0.6);
    playsOf(first.file)[0].onended!();
    expect(musicLevel()).toBeCloseTo(full);
  });

  it('stops the clip at once and restores the music', async () => {
    const full = musicLevel();
    audio.playNarration(first, 0.4);
    await settle();
    audio.stopNarration();
    expect(playsOf(first.file)[0].stop).toHaveBeenCalledTimes(1);
    expect(musicLevel()).toBeCloseTo(full);
  });

  it('stays ducked when the music track changes and when another clip takes over', async () => {
    audio.playNarration(first, 0.4);
    await settle();
    const ducked = musicLevel();
    audio.cueMusicScene('shibuya');
    await settle();
    expect(FakeContext.last.sources.filter((s) => s.loop).at(-1)!.buffer!.file).toContain('shibuya');
    expect(musicLevel()).toBeCloseTo(ducked);

    audio.playNarration(second, 0.4);
    await settle();
    // The old clip reports its end late; the new one still holds the music down
    playsOf(first.file)[0].onended!();
    expect(musicLevel()).toBeCloseTo(ducked);
    audio.stopNarration();
    expect(musicLevel()).toBeGreaterThan(ducked);
  });

  it('never starts a clip that was stopped or replaced while it loaded', async () => {
    const full = musicLevel();
    const open = gate(first.file);
    audio.playNarration(first, 10);
    audio.stopNarration();
    open();
    await settle();
    expect(playsOf(first.file)).toHaveLength(0);
    expect(musicLevel()).toBeCloseTo(full);

    const openSecond = gate(second.file);
    audio.playNarration(second, 10);
    audio.playNarration(first, 10);
    openSecond();
    await settle();
    expect(playsOf(second.file)).toHaveLength(0);
    expect(playsOf(first.file)).toHaveLength(1);
  });

  it('never starts a clip that was stopped while the audio context resumed', async () => {
    const ctx = FakeContext.last;
    ctx.state = 'suspended';
    let resumed = (): void => {};
    ctx.resume.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resumed = () => {
            ctx.state = 'running';
            done();
          };
        }),
    );
    audio.playNarration(first, 10);
    await settle();
    expect(ctx.resume).toHaveBeenCalled();
    audio.stopNarration();
    resumed();
    await settle();
    expect(playsOf(first.file)).toHaveLength(0);
  });

  it('stays silent when the clip arrives too late to finish on screen', async () => {
    const open = gate(first.file);
    audio.playNarration(first, 0.001);
    await settle();
    open();
    await settle();
    expect(playsOf(first.file)).toHaveLength(0);
  });

  it('follows the volume slider and mute live, and only ducks while it can be heard', async () => {
    const full = musicLevel();
    audio.playNarration(first, 0.4);
    await settle();
    const [src] = playsOf(first.file);
    const loud = voiceLevel(src);
    expect(loud).toBeGreaterThan(0);
    audio.setSfxVolume(0.5);
    expect(voiceLevel(src)).toBeCloseTo(loud / 2);
    audio.setSfxEnabled(false);
    expect(voiceLevel(src)).toBe(0);
    expect(musicLevel()).toBeCloseTo(full);
    audio.setSfxEnabled(true);
    expect(voiceLevel(src)).toBeCloseTo(loud / 2);
    expect(musicLevel()).toBeLessThan(full);
  });

  it.each(['missing', 'broken'])('carries on silently when a clip is %s', async (kind) => {
    const error = vi.spyOn(console, 'error');
    const full = musicLevel();
    const clip = { ...first, file: `audio/narration/${kind}.mp3` };
    audio.preloadNarration([clip]);
    audio.playNarration(clip, 0.4);
    await settle();
    expect(playsOf(clip.file)).toHaveLength(0);
    expect(musicLevel()).toBeCloseTo(full);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
