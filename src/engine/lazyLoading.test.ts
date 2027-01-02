import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArcadeAudio } from './audio';
import { ROSTER_ORDER } from './fighters';
import { ArcadeRenderer } from './renderer';
import { DEFAULT_STAGE_ID, STAGE_LIST } from './stages';
import { clearTitleBackdropCache, TitleBackdrop } from '../ui/titleBackdrop';

class FakeImage {
  static requests: string[] = [];
  static failPattern: RegExp | null = null;

  public decoding = 'async';
  public naturalWidth = 1280;
  public naturalHeight = 720;
  public width = 1280;
  public height = 720;
  public onload: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  private _src = '';

  get src(): string {
    return this._src;
  }

  set src(value: string) {
    this._src = value;
    FakeImage.requests.push(value);
    queueMicrotask(() => {
      if (FakeImage.failPattern?.test(value)) {
        this.onerror?.();
      } else {
        this.onload?.();
      }
    });
  }

  decode(): Promise<void> {
    return Promise.resolve();
  }
}

function createFakeCanvas(): HTMLCanvasElement {
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    imageSmoothingEnabled: false,
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    transform: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    createPattern: vi.fn(() => null),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
    putImageData: vi.fn(),
  };

  return {
    width: 960,
    height: 540,
    clientWidth: 960,
    clientHeight: 540,
    getContext: vi.fn(() => ctx),
    toDataURL: vi.fn(() => 'data:image/png;base64,'),
  } as unknown as HTMLCanvasElement;
}

function createFakeBackdropRoot(): { root: ParentNode; layers: FakeLayer[] } {
  const layers = [new FakeLayer(['is-active']), new FakeLayer([])];
  const root = {
    querySelectorAll: () => layers,
  } as unknown as ParentNode;
  return { root, layers };
}

class FakeLayer {
  public style = { backgroundImage: '' };
  public offsetWidth = 100;
  private classes: Set<string>;

  constructor(initial: string[]) {
    this.classes = new Set(initial);
  }

  public classList = {
    add: (...names: string[]) => {
      for (const name of names) this.classes.add(name);
    },
    remove: (...names: string[]) => {
      for (const name of names) this.classes.delete(name);
    },
    contains: (name: string) => this.classes.has(name),
  };
}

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
  start = vi.fn();
  stop = vi.fn();
  connect = vi.fn();
}

class FakeAudioContext {
  static last: FakeAudioContext;
  state = 'running';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  sources: FakeSource[] = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  constructor() {
    FakeAudioContext.last = this;
  }
  createGain(): FakeGain {
    return new FakeGain();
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
    return { file, duration: 1 };
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

describe('TitleBackdrop lazy loading', () => {
  beforeEach(() => {
    FakeImage.requests = [];
    FakeImage.failPattern = null;
    clearTitleBackdropCache();
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('window', {
      setTimeout,
      clearTimeout,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not preload all 10 stage backdrops on title screen mount', () => {
    const { root } = createFakeBackdropRoot();
    const backdrop = new TitleBackdrop(root, DEFAULT_STAGE_ID);
    expect(FakeImage.requests).toEqual([]);
    backdrop.dispose();
  });

  it('lazily loads only the requested stage on show() and deduplicates preloaded stages', async () => {
    const { root, layers } = createFakeBackdropRoot();
    const backdrop = new TitleBackdrop(root, 'neon_rooftop');

    await backdrop.preload('shibuya_skyrail');
    expect(FakeImage.requests).toHaveLength(1);
    expect(FakeImage.requests[0]).toContain('sprites/stage_shibuya_skyrail.webp');

    backdrop.show('shibuya_skyrail');
    await settle();
    expect(FakeImage.requests).toHaveLength(1);
    expect(layers[1].style.backgroundImage).toContain('stage_shibuya_skyrail.webp');
    expect(layers[1].classList.contains('is-active')).toBe(true);

    backdrop.dispose();
  });

  it('keeps the previous backdrop active when a lazy load fails and allows retry', async () => {
    const { root, layers } = createFakeBackdropRoot();
    FakeImage.failPattern = /crimson_citadel/;
    const backdrop = new TitleBackdrop(root, 'neon_rooftop');

    backdrop.show('crimson_citadel');
    await settle();
    expect(layers[0].classList.contains('is-active')).toBe(true);
    expect(layers[1].classList.contains('is-active')).toBe(false);

    FakeImage.failPattern = null;
    backdrop.show('crimson_citadel');
    await settle();
    expect(FakeImage.requests.filter((u) => u.includes('stage_crimson_citadel.webp'))).toHaveLength(2);
    expect(layers[1].classList.contains('is-active')).toBe(true);

    backdrop.dispose();
  });
});

describe('ArcadeRenderer lazy stage and fighter loading', () => {
  beforeEach(() => {
    FakeImage.requests = [];
    FakeImage.failPattern = null;
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => createFakeCanvas()),
    });
    vi.stubGlobal('window', {
      innerWidth: 1280,
      matchMedia: vi.fn(() => ({ matches: false })),
      setTimeout,
      clearTimeout,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preloads only the opening stage plus idle and portrait sheets on startup', async () => {
    const renderer = new ArcadeRenderer(createFakeCanvas());
    let finalProgress: [number, number] = [0, 0];
    await renderer.preloadAll((loaded, total) => {
      finalProgress = [loaded, total];
    });

    const stageRequests = FakeImage.requests.filter((u) => u.includes('sprites/stage_'));
    expect(stageRequests).toHaveLength(1);
    expect(stageRequests[0]).toContain('sprites/stage_neon_rooftop.webp');

    const expectedTotal = 1 + ROSTER_ORDER.length * 2;
    expect(finalProgress).toEqual([expectedTotal, expectedTotal]);
    expect(FakeImage.requests).toHaveLength(expectedTotal);
    expect(FakeImage.requests.some((u) => u.includes('/walk.png'))).toBe(false);
    expect(FakeImage.requests.some((u) => u.includes('/attacks.png'))).toBe(false);
    expect(FakeImage.requests.some((u) => u.includes('/specials.png'))).toBe(false);
    expect(FakeImage.requests.some((u) => u.includes('/reactions.png'))).toBe(false);
  });

  it('lazily loads stages on demand via preloadStage and getStageImage with deduplication', async () => {
    const renderer = new ArcadeRenderer(createFakeCanvas());
    await renderer.preloadAll();
    FakeImage.requests = [];

    expect(renderer.getStageImage('crimson_citadel')).toBeNull();
    const p1 = renderer.preloadStage('crimson_citadel');
    const p2 = renderer.preloadStage('crimson_citadel');
    const [img1, img2] = await Promise.all([p1, p2]);

    expect(img1).not.toBeNull();
    expect(img1).toBe(img2);
    expect(renderer.getStageImage('crimson_citadel')).toBe(img1);
    expect(FakeImage.requests).toHaveLength(1);
    expect(FakeImage.requests[0]).toContain('sprites/stage_crimson_citadel.webp');
  });

  it('preloads only the requested stage and fighter combat sheets in preloadMatchAssets', async () => {
    const renderer = new ArcadeRenderer(createFakeCanvas());
    await renderer.preloadAll();
    FakeImage.requests = [];

    await renderer.preloadMatchAssets('ironclad_foundry', ['kael', 'gaius']);

    const stageRequests = FakeImage.requests.filter((u) => u.includes('sprites/stage_'));
    expect(stageRequests).toHaveLength(1);
    expect(stageRequests[0]).toContain('sprites/stage_ironclad_foundry.webp');

    // Only the 4 unloaded combat sheets for kael and gaius (idle + portrait are already cached)
    const spriteRequests = FakeImage.requests.filter((u) => !u.includes('sprites/stage_'));
    expect(spriteRequests).toHaveLength(8);
    expect(spriteRequests.every((u) => u.includes('/kael/') || u.includes('/gaius/'))).toBe(true);

    // Other stages remain unloaded until requested
    for (const stage of STAGE_LIST) {
      if (stage.id !== DEFAULT_STAGE_ID && stage.id !== 'ironclad_foundry') {
        expect(FakeImage.requests.some((u) => u.includes(stage.imageFile))).toBe(false);
      }
    }
  });
});

describe('ArcadeAudio lazy music loading and stage preloading', () => {
  let fetched: string[];

  beforeEach(() => {
    fetched = [];
    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      addEventListener: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      setTimeout,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return {
        ok: true,
        headers: new Headers({ 'content-type': 'audio/mpeg' }),
        arrayBuffer: async () => new TextEncoder().encode(url.padEnd(200)).buffer,
      };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not fetch any music tracks while BGM is disabled', async () => {
    const audio = new ArcadeAudio();
    audio.setBgmEnabled(false);
    audio.unlock();
    audio.setMusicScene('menu');
    audio.preloadStageMusic('shibuya_skyrail');
    await settle();

    expect(fetched.filter((u) => u.includes('audio/music/'))).toEqual([]);
  });

  it('loads only the active track on unlock and reuses a preloaded stage track without refetching', async () => {
    const audio = new ArcadeAudio();
    audio.setMusicScene('menu');
    expect(fetched.filter((u) => u.includes('audio/music/'))).toEqual([]);

    audio.unlock();
    await settle();
    expect(fetched.filter((u) => u.includes('audio/music/'))).toHaveLength(1);
    expect(fetched.some((u) => u.endsWith('audio/music/menu.mp3'))).toBe(true);

    // Preload next stage track during Character Select / VS splash
    await audio.preloadStageMusic('shibuya_skyrail');
    expect(fetched.filter((u) => u.endsWith('audio/music/shibuya.mp3'))).toHaveLength(1);

    // Switching into the stage plays the cached track with zero additional fetch
    audio.setMusicScene('shibuya');
    await settle();
    expect(fetched.filter((u) => u.endsWith('audio/music/shibuya.mp3'))).toHaveLength(1);
    expect(FakeAudioContext.last.sources.filter((s) => s.loop).at(-1)?.buffer?.file).toContain(
      'audio/music/shibuya.mp3',
    );
  });
});
