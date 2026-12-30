// The ten Arcade ending cutscenes. Timing, staging, and dialogue only; see cutscene.ts for the format.
// Positions use the 960x540 fight space. Keep actors between x 200 and 760 so narrow screens see them.

import type { CameraMove, CutsceneScript, CutsceneSpeaker, Transition } from './cutscene';
import type { FighterId } from './types';

const FADE: Transition = { kind: 'fade' };
const SLOW_FADE: Transition = { kind: 'fade', dur: 0.8 };
const WHITE: Transition = { kind: 'flash', dur: 0.45 };

/** Gentle push or pan that lasts the whole scene. */
function pan(
  x: number,
  zoom: number,
  toX: number,
  toZoom: number,
  tilt = 0,
  toTilt = tilt,
): CameraMove {
  return { from: { x, zoom, tilt }, to: { x: toX, zoom: toZoom, tilt: toTilt } };
}

const CHILD: CutsceneSpeaker = { name: 'STREET KID', color: '#ffd54f' };
const GUARD: CutsceneSpeaker = { name: 'CITADEL GUARD', color: '#ff6b7d' };
const SHADOW: CutsceneSpeaker = { name: 'THE SHADOW', color: '#9b7bff' };
const COOK: CutsceneSpeaker = { name: 'NOODLE COOK', color: '#ffb35c' };
const THUG: CutsceneSpeaker = { name: 'STREET BOSS', color: '#c04dff' };

const kael: CutsceneScript = {
  fighterId: 'kael',
  title: 'THE ROOFTOP FLAME',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'emberNight',
      music: 'crimson-citadel',
      camera: pan(500, 1.2, 470, 1.06, 0.1, 0),
      particles: [{ kind: 'embers' }, { kind: 'ash', layer: 'front' }],
      props: [
        { kind: 'crackedPillars', x: 480, dur: 5 },
        { kind: 'debris', x: 480, layer: 'front' },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 600, facing: -1, anim: 'hit' },
            { at: 0.7, x: 655, anim: 'down', ease: 'out' },
          ],
        },
        {
          fighterId: 'kael',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 440, y: 40, facing: 1, anim: 'rising', aura: 1 },
            { at: 0.7, y: 0, anim: 'power', ease: 'in' },
            { at: [0, 1.2], anim: 'idle', aura: 1 },
            { at: [1, 0], aura: 0.25 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0, dur: 0.6, color: '#ffb347' },
        { kind: 'shake', at: 0, dur: 1, strength: 16 },
        { kind: 'shake', at: [1, 0.6], dur: 2, strength: 7 },
      ],
      cues: [
        { at: 0, sfx: 'ko' },
        { at: 0.7, sfx: 'slam' },
        { at: [1, 0.6], sfx: 'slam' },
      ],
      beats: [
        { speaker: 'kurogane', text: 'A hundred years, and one street fighter puts out my fire.' },
        { speaker: 'kael', text: "Nah. I just burned brighter. Now move, this place is coming down!" },
      ],
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'neo-tokyo',
      frames: [
        {
          weight: 1,
          stageId: 'neon_rooftop',
          grade: 'neonNight',
          camera: pan(300, 1.5, 340, 1.6, 0.4),
          particles: [{ kind: 'rain', layer: 'front' }],
          portrait: { fighterId: 'kael', hero: true, zoomFrom: 1.02, zoomTo: 1.14 },
          halftone: true,
        },
        {
          weight: 1.55,
          at: 0.5,
          stageId: 'neon_rooftop',
          grade: 'neonNight',
          camera: pan(600, 1.25, 560, 1.4, 0.3, 0.1),
          particles: [{ kind: 'rain' }],
          props: [{ kind: 'offerCards', x: 560, y: 150, scale: 1.1, at: 0.6 }],
        },
      ],
      cues: [
        { at: 0.5, sfx: 'whoosh' },
        { at: 1.1, sfx: 'chime' },
      ],
      beats: [
        { speaker: 'narrator', text: 'Belts. Sponsors. A tower with his name on it. The offers pour in all night.' },
        { speaker: 'kael', text: 'Forty two messages, and nobody asked if I want to train.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'neon_rooftop',
      grade: 'neonNight',
      gradeShift: { to: 'dawnGold', at: [1, -0.4], dur: 2.2 },
      music: 'neo-tokyo',
      camera: pan(480, 1.06, 490, 1.2, 0.25, 0),
      particles: [{ kind: 'rain', density: 0.35 }, { kind: 'embers', density: 0.4, layer: 'front' }],
      props: [{ kind: 'flame', x: 520, y: 70, scale: 0.9, at: [1, 0], fade: 0.5 }],
      actors: [
        {
          fighterId: 'yumi',
          keys: [
            { at: 0, x: 800, facing: -1, anim: 'walk' },
            { at: 1.4, x: 690, anim: 'idle' },
            { at: [1, 0], x: 690, facing: 1, anim: 'run', alpha: 1 },
            { at: [1, 1.1], x: 860, alpha: 0 },
          ],
        },
        {
          fighterId: 'kael',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 330, facing: 1, anim: 'walk' },
            { at: 1.4, x: 450, anim: 'idle' },
            { at: [1, 0], anim: 'cast', aura: 0 },
            { at: [1, 1], aura: 0.55 },
          ],
        },
      ],
      cues: [
        { at: [1, 0], sfx: 'flame' },
        { at: [1, 0.05], sfx: 'dash' },
      ],
      beats: [
        { speaker: 'yumi', text: 'City champion for one day, and you are back on this wet roof?' },
        { speaker: 'kael', text: 'Best view in Neo Tokyo. Besides, class starts at dawn.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'neon_rooftop',
      grade: 'dawnGold',
      music: 'neo-tokyo',
      camera: pan(470, 1.22, 500, 1.05, 0, 0.18),
      particles: [{ kind: 'embers', density: 0.6 }],
      props: [
        { kind: 'flame', x: 400, y: 70, scale: 1 },
        { kind: 'flame', x: 560, y: 44, scale: 0.55, at: [0, 0.2], fade: 0.4, layer: 'front' },
        { kind: 'flame', x: 640, y: 44, scale: 0.55, at: [0, 0.6], fade: 0.4, layer: 'front' },
        { kind: 'flame', x: 720, y: 44, scale: 0.55, at: [0, 1], fade: 0.4, layer: 'front' },
      ],
      actors: [
        { fighterId: 'kael', hero: true, keys: [{ at: 0, x: 340, facing: 1, anim: 'cast', aura: 0.4 }] },
        { fighterId: 'raja', keys: [{ at: 0, x: 590, scale: 0.58, facing: -1, anim: 'guard', silhouette: 0.72 }] },
        { fighterId: 'hana', keys: [{ at: 0, x: 670, scale: 0.55, facing: -1, anim: 'hit', silhouette: 0.72 }] },
        { fighterId: 'volt', keys: [{ at: 0, x: 750, scale: 0.58, facing: -1, anim: 'guard', silhouette: 0.72 }] },
      ],
      cues: [{ at: [0, 0.2], sfx: 'flame' }],
      beats: [
        { speaker: CHILD, text: "It's warm! It doesn't even burn!" },
        { speaker: 'kael', text: 'See? Hold it steady. Fire only listens to a gentle hand.', hold: 2.4 },
      ],
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1.1,
    },
  ],
};

const yumi: CutsceneScript = {
  fighterId: 'yumi',
  title: 'LAST TRAIN HOME',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(480, 1.12, 500, 1.05),
      particles: [{ kind: 'embers' }],
      props: [
        { kind: 'citadelGate', x: 480, at: 0, dur: 2 },
        { kind: 'slashLine', x: 480, y: 120, at: 0.75, until: 1.35, color: '#00e5ff', layer: 'front' },
      ],
      actors: [
        {
          fighterId: 'yumi',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 200, facing: 1, anim: 'run', aura: 0.6 },
            { at: 0.75, x: 420, anim: 'heavy', aura: 1 },
            { at: 1.05, x: 640, anim: 'low', ease: 'out' },
            { at: [0, 0.4], anim: 'idle', aura: 0.3 },
            { at: [1, 0], facing: -1 },
            { at: [1, 2.4], x: 640, facing: 1, anim: 'run', alpha: 1 },
            { at: [1, 3.2], x: 880, alpha: 0 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0.8, dur: 0.5, color: '#9ff6ff' },
        { kind: 'shake', at: 1.2, dur: 0.9, strength: 13 },
      ],
      cues: [
        { at: 0, sfx: 'dash' },
        { at: 0.75, sfx: 'superSlash' },
        { at: 1.25, sfx: 'slam' },
        { at: [1, 2.4], sfx: 'dash' },
      ],
      beats: [
        { speaker: GUARD, text: 'That gate has held for nine hundred years!' },
        { speaker: 'yumi', text: 'Aw. And it held one whole second longer than its boss did.' },
      ],
      enter: FADE,
      exit: WHITE,
    },
    {
      kind: 'panel',
      music: 'shibuya',
      frames: [
        {
          weight: 1.35,
          stageId: 'shibuya_skyrail',
          grade: 'neonNight',
          camera: pan(640, 1.45, 600, 1.6, 0.1),
          props: [{ kind: 'relicBlade', x: 610, y: 120, scale: 1.25 }],
          speedlines: 'radial',
        },
        {
          weight: 1,
          at: 0.45,
          stageId: 'shibuya_skyrail',
          grade: 'neonNight',
          camera: pan(260, 1.6, 300, 1.7, 0.5),
          portrait: { fighterId: 'yumi', hero: true, zoomFrom: 1.16, zoomTo: 1.02 },
          halftone: true,
        },
      ],
      cues: [
        { at: 0.45, sfx: 'whoosh' },
        { at: [0, 1.4], sfx: 'clang' },
      ],
      beats: [
        { speaker: 'narrator', text: "In a Shibuya back alley, the warlord's blade is sold off for parts." },
        { speaker: 'yumi', text: 'Keep the change, old man. I came to buy a railway.' },
      ],
      enter: WHITE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'shibuya_skyrail',
      grade: 'neonNight',
      music: 'shibuya',
      camera: pan(440, 1.08, 510, 1.18, 0.2, 0),
      particles: [{ kind: 'sparks', density: 0.5 }],
      props: [{ kind: 'lanterns', x: 480, y: 210, color: '#ff8a3d' }],
      actors: [
        {
          fighterId: 'kage',
          keys: [
            { at: 0, x: 660, facing: -1, anim: 'idle', alpha: 0, silhouette: 1 },
            { at: 0.6, alpha: 1 },
            { at: [0, 0.8], silhouette: 1 },
            { at: [0, 1.8], silhouette: 0.15 },
          ],
        },
        {
          fighterId: 'yumi',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 280, facing: 1, anim: 'walk' },
            { at: 1.3, x: 400, anim: 'idle' },
            { at: [1, 0.2], anim: 'victory' },
          ],
        },
      ],
      cues: [{ at: 0.1, sfx: 'blink' }],
      beats: [
        { speaker: 'kage', text: "You traded a legend's sword for a train." },
        { speaker: 'yumi', text: 'For the line that raised me, Kage. Tonight, nobody walks home.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'shibuya_skyrail',
      grade: 'starlight',
      music: 'shibuya',
      camera: { from: { x: 340, tilt: 0.1, zoom: 1.08 }, to: { x: 620, tilt: 0.1, zoom: 1.16 }, ease: 'linear' },
      speedlines: 'horizontal',
      particles: [{ kind: 'sparks', layer: 'front' }],
      props: [{ kind: 'skyrail', x: 180, y: 118, moveTo: { x: 560 } }],
      actors: [
        {
          fighterId: 'yumi',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 280, facing: 1, anim: 'run', aura: 0.7 },
            { at: [1, 0], x: 520 },
            { at: [1, 3.4], x: 760, ease: 'in' },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: [0, 2.4], dur: 0.25, color: '#9ff6ff', strength: 0.5 },
        { kind: 'flash', at: [0, 2.8], dur: 0.25, color: '#9ff6ff', strength: 0.5 },
      ],
      cues: [
        { at: 0, sfx: 'dash' },
        { at: [0, 2.4], sfx: 'chime' },
        { at: [1, 0], sfx: 'dash' },
      ],
      beats: [
        { speaker: 'narrator', text: 'Now the Skyrail runs free all night. If the lights flicker twice, wave.' },
        { speaker: 'yumi', text: "Too slow, old girl! Race you to the last stop!", hold: 2.4 },
      ],
      enter: FADE,
      exit: { kind: 'flash', dur: 0.8, color: '#c8fbff' },
      tail: 1,
    },
  ],
};

const gaius: CutsceneScript = {
  fighterId: 'gaius',
  title: 'A GENTLER FORGE',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(520, 1.2, 500, 1.08),
      particles: [{ kind: 'ash' }],
      props: [{ kind: 'armorPile', x: 560, layer: 'front', scale: 1.1 }],
      actors: [
        { fighterId: 'kurogane', keys: [{ at: 0, x: 670, facing: -1, anim: 'down' }] },
        {
          fighterId: 'gaius',
          hero: true,
          keys: [
            { at: 0, x: 400, facing: 1, anim: 'low' },
            { at: 0.7, anim: 'idle' },
            { at: [1, 0.2], x: 400, anim: 'walk' },
            { at: [1, 1.2], x: 470, anim: 'low' },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0, dur: 0.5, color: '#ff8a5c' },
        { kind: 'shake', at: 0, dur: 0.9, strength: 18 },
      ],
      cues: [
        { at: 0, sfx: 'slam' },
        { at: [1, 1.2], sfx: 'clang' },
      ],
      beats: [
        { speaker: 'gaius', text: 'You are finished, warlord. Your iron is not.' },
        { speaker: 'narrator', text: 'He drags the broken armor all the way home, one shoulder at a time.' },
      ],
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'ironclad_foundry',
      grade: 'emberNight',
      music: 'foundry-turbine',
      camera: pan(480, 1.05, 520, 1.2, 0.2, 0),
      particles: [{ kind: 'embers' }, { kind: 'sparks', density: 0.4, layer: 'front' }],
      props: [{ kind: 'furnace', x: 610, dur: 5 }],
      actors: [
        {
          fighterId: 'gaius',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 440, facing: 1, anim: 'strikeDrill', aura: 0.35 },
            { at: [1, 0], anim: 'power', aura: 0.9 },
          ],
        },
      ],
      effects: [
        { kind: 'shake', at: 0.6, dur: 0.35, strength: 7 },
        { kind: 'shake', at: 1.65, dur: 0.35, strength: 7 },
        { kind: 'shake', at: 2.7, dur: 0.35, strength: 7 },
        { kind: 'flash', at: [1, 0], dur: 0.6, color: '#ff9a3c', strength: 0.6 },
      ],
      cues: [
        { at: 0.6, sfx: 'clang' },
        { at: 1.65, sfx: 'clang' },
        { at: 2.7, sfx: 'clang' },
        { at: [1, 0], sfx: 'flame' },
      ],
      beats: [
        { speaker: 'gaius', text: 'I forged blades here once, for men just like him.' },
        { speaker: 'gaius', text: 'Hotter. Melt every last one out of my hands.' },
      ],
      enter: FADE,
      exit: { kind: 'flash', dur: 0.5, color: '#ffb347' },
    },
    {
      kind: 'panel',
      music: 'foundry-turbine',
      frames: [
        {
          weight: 1,
          stageId: 'ironclad_foundry',
          grade: 'emberNight',
          camera: pan(480, 1.5, 480, 1.7, 0.4),
          particles: [{ kind: 'embers', layer: 'front' }],
          portrait: { fighterId: 'gaius', hero: true, zoomFrom: 1.02, zoomTo: 1.12 },
          halftone: true,
        },
        {
          weight: 1.5,
          at: 0.5,
          stageId: 'shibuya_skyrail',
          grade: 'dawnGold',
          camera: pan(520, 1.35, 480, 1.1, 0.3),
          props: [{ kind: 'bridge', x: 480, dur: 3.2 }],
        },
      ],
      cues: [
        { at: 0.5, sfx: 'whoosh' },
        { at: 1.6, sfx: 'clang' },
      ],
      beats: [
        { speaker: 'narrator', text: 'All winter the hammer rings. For once, nothing it makes has an edge.' },
      ],
      enter: { kind: 'flash', dur: 0.5, color: '#ffb347' },
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'shibuya_skyrail',
      grade: 'dawnGold',
      music: 'foundry-turbine',
      camera: pan(420, 1.18, 500, 1.05, 0, 0.12),
      particles: [{ kind: 'petals', density: 0.7, layer: 'front' }],
      props: [{ kind: 'bridge', x: 480, dur: 0.01 }],
      actors: [
        {
          fighterId: 'raja',
          keys: [
            { at: 0, x: 680, facing: -1, anim: 'idle' },
            { at: [2, 0], anim: 'victory' },
          ],
        },
        {
          fighterId: 'gaius',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 240, facing: 1, anim: 'walk' },
            { at: [1, 0], x: 470, anim: 'idle' },
          ],
        },
      ],
      effects: [{ kind: 'shake', at: 0.6, dur: 0.3, strength: 3 }],
      cues: [
        { at: 0.6, sfx: 'land' },
        { at: 1.6, sfx: 'land' },
      ],
      beats: [
        { speaker: 'raja', text: 'All of you, and it did not even creak! What do you call it?' },
        { speaker: 'gaius', text: 'A bridge. Judge it by what it carries.' },
        { speaker: 'narrator', text: 'By spring the whole city crosses it. It has never once creaked.', hold: 2.4 },
      ],
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1,
    },
  ],
};

const nyx: CutsceneScript = {
  fighterId: 'nyx',
  title: 'EVENT HORIZON',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(540, 1.06, 560, 1.2, 0.1, 0),
      particles: [{ kind: 'ash' }, { kind: 'stars', density: 0.5, layer: 'front' }],
      props: [{ kind: 'starMap', x: 620, y: 165, scale: 0.95, at: [0, 0], dur: 1.6, fade: 0.5 }],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 620, facing: -1, anim: 'hit' },
            { at: 0.6, anim: 'down', silhouette: 0 },
            { at: [0, 1], silhouette: 0.6 },
          ],
        },
        {
          fighterId: 'nyx',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 420, facing: 1, anim: 'rising', aura: 1 },
            { at: 0.7, anim: 'idle', aura: 0.3 },
            { at: [0, 0], anim: 'power' },
            { at: [1, 0], anim: 'idle' },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0, dur: 0.6, color: '#d9b3ff' },
        { kind: 'shake', at: 0.6, dur: 0.6, strength: 9 },
      ],
      cues: [
        { at: 0, sfx: 'superSlash' },
        { at: 0.6, sfx: 'slam' },
        { at: [0, 0], sfx: 'energy' },
      ],
      beats: [
        { speaker: 'nyx', text: 'No engine in the core. Only a map, and a star nobody ever named.' },
        { speaker: 'nyx', text: 'You carried this for a century and never once looked up?' },
      ],
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'glacier-observatory',
      frames: [
        {
          weight: 1.3,
          stageId: 'astral_observatory',
          grade: 'starlight',
          camera: pan(300, 1.3, 360, 1.45, 0.5),
          props: [{ kind: 'equations', x: 290, y: 230, dur: 5 }],
          particles: [{ kind: 'stars' }],
        },
        {
          weight: 1,
          at: 0.45,
          stageId: 'astral_observatory',
          grade: 'starlight',
          camera: pan(480, 1.6, 480, 1.8, 0.9),
          portrait: { fighterId: 'nyx', hero: true, flip: true, zoomFrom: 1.02, zoomTo: 1.16 },
          halftone: true,
        },
        {
          weight: 1,
          at: 0.9,
          stageId: 'astral_observatory',
          grade: 'moonlit',
          camera: pan(700, 1.4, 660, 1.5, 0.3),
          props: [{ kind: 'dayCounter', x: 690, y: 185, dur: 4.6 }],
        },
      ],
      cues: [
        { at: 0.45, sfx: 'whoosh' },
        { at: 0.9, sfx: 'whoosh' },
        { at: [0, 3.2], sfx: 'chime' },
      ],
      beats: [
        { speaker: 'narrator', text: 'She locks the observatory. Eleven days of equations. Nine without a meal.' },
        { speaker: 'nyx', text: 'Carry the gravity. Drop the doubt. Again.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'astral_observatory',
      grade: 'moonlit',
      music: 'glacier-observatory',
      camera: pan(520, 1.08, 480, 1.18),
      particles: [{ kind: 'stars' }],
      props: [
        { kind: 'starMap', x: 330, y: 190, scale: 0.7 },
        { kind: 'teaCup', x: 590, y: 0, layer: 'front', at: [0, 0.4], fade: 0.3 },
      ],
      actors: [
        {
          fighterId: 'nyx',
          hero: true,
          keys: [
            { at: 0, x: 390, facing: -1, anim: 'power', aura: 0.3 },
            { at: [1, 0], facing: 1, anim: 'idle' },
          ],
        },
        {
          fighterId: 'hana',
          layer: 'front',
          keys: [
            { at: 0, x: 780, facing: -1, anim: 'walk' },
            { at: 1.4, x: 660, anim: 'idle' },
          ],
        },
      ],
      beats: [
        { speaker: 'hana', text: 'Your light never goes out, Nyx. I brought tea. Who are you talking to?' },
        { speaker: 'nyx', text: 'Someone who has not answered. Yet.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'astral_observatory',
      grade: 'starlight',
      music: 'glacier-observatory',
      camera: pan(480, 1.2, 480, 1.05, 0, 0.5),
      particles: [{ kind: 'stars', density: 1.6 }],
      props: [{ kind: 'novaStar', x: 480, y: 285, at: [0, 0.6], dur: 3, fade: 0.8 }],
      actors: [
        {
          fighterId: 'nyx',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 480, facing: 1, anim: 'idle', aura: 0.2 },
            { at: [0, 0.6], anim: 'power', aura: 0.2 },
            { at: [1, 0], aura: 0.9 },
          ],
        },
      ],
      effects: [{ kind: 'flash', at: [0, 1.4], dur: 1, color: '#e6d6ff', strength: 0.8 }],
      cues: [
        { at: [0, 0.6], sfx: 'energy' },
        { at: [0, 1.4], sfx: 'super' },
      ],
      beats: [
        { speaker: 'narrator', text: 'On the twelfth night, the star answers.' },
        { speaker: 'nyx', text: 'There you are. Hana, hold my tea. I have to pack.', hold: 2.6 },
      ],
      enter: FADE,
      exit: { kind: 'flash', dur: 0.9, color: '#e6d6ff' },
      tail: 1.2,
    },
  ],
};

const kage: CutsceneScript = {
  fighterId: 'kage',
  title: 'NO NAME, NO GRAVE',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(480, 1.18, 500, 1.06),
      particles: [{ kind: 'smoke' }, { kind: 'smoke', density: 0.6, layer: 'front' }],
      props: [
        { kind: 'slashLine', x: 560, y: 110, at: 0.35, until: 0.9, color: '#10ff88', layer: 'front' },
        { kind: 'smokeBurst', x: 400, y: 70, at: 1.4, dur: 1.6, layer: 'front', until: [0, 2] },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 600, facing: -1, anim: 'hit' },
            { at: 0.9, anim: 'down' },
          ],
        },
        {
          fighterId: 'kage',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 640, facing: -1, anim: 'heavy', silhouette: 0.9, aura: 0.6 },
            { at: 0.35, x: 640, anim: 'low' },
            { at: 0.6, x: 400, ease: 'out', aura: 0.3 },
            { at: 1.45, alpha: 1, silhouette: 0.9 },
            { at: 1.8, alpha: 0 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0.35, dur: 0.5, color: '#b8ffd9' },
        { kind: 'shake', at: 0.9, dur: 0.6, strength: 9 },
      ],
      cues: [
        { at: 0.35, sfx: 'superSlash' },
        { at: 0.9, sfx: 'slam' },
        { at: 1.4, sfx: 'blink' },
      ],
      beats: [
        { speaker: GUARD, text: 'The warlord is down! Who struck him? Did anyone see a face?' },
        { speaker: 'narrator', text: 'They all agree that Kurogane fell. Not one can say who was there.' },
      ],
      lead: 1.7,
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'kyoto-shrine',
      frames: [
        {
          weight: 1,
          stageId: 'midnight_bamboo_shrine',
          grade: 'moonlit',
          camera: pan(480, 1.5, 480, 1.65, 0.3),
          portrait: { fighterId: 'kage', hero: true, zoomFrom: 1.14, zoomTo: 1.02 },
          halftone: true,
        },
        {
          weight: 1.4,
          at: 0.5,
          stageId: 'midnight_bamboo_shrine',
          grade: 'moonlit',
          camera: pan(480, 1.3, 480, 1.55, 0.1),
          particles: [{ kind: 'embers', density: 0.7, layer: 'front' }],
          props: [{ kind: 'burningScroll', x: 480, y: 130, scale: 1.2, dur: 7 }],
        },
      ],
      cues: [
        { at: 0.5, sfx: 'whoosh' },
        { at: [1, 0], sfx: 'flame' },
      ],
      beats: [
        { speaker: 'kage', text: "The last contract. The clan's mark, and my name beneath it." },
        { speaker: 'kage', text: 'Burn. Take them both.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'midnight_bamboo_shrine',
      grade: 'moonlit',
      music: 'kyoto-shrine',
      camera: pan(520, 1.1, 480, 1.18),
      particles: [{ kind: 'mist' }],
      props: [{ kind: 'smokeBurst', x: 380, y: 70, at: [1, 1.6], dur: 1.5, layer: 'front' }],
      actors: [
        {
          fighterId: 'yumi',
          keys: [
            { at: 0, x: 760, facing: -1, anim: 'walk' },
            { at: 1.3, x: 640, anim: 'idle' },
          ],
        },
        {
          fighterId: 'kage',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 380, facing: -1, anim: 'idle', aura: 0.2 },
            { at: [1, 0], facing: 1 },
            { at: [1, 1.7], alpha: 1, silhouette: 0, anim: 'cast', aura: 0.7 },
            { at: [1, 2.1], alpha: 0, silhouette: 1 },
          ],
        },
      ],
      cues: [{ at: [1, 1.6], sfx: 'blink' }],
      beats: [
        { speaker: 'yumi', text: 'No clan, no name. So what do I even call you now?' },
        { speaker: 'kage', text: "You don't. That is the point." },
      ],
      enter: FADE,
      exit: FADE,
      tail: 0.9,
    },
    {
      kind: 'stage',
      stageId: 'midnight_bamboo_shrine',
      grade: 'moonlit',
      gradeShift: { to: 'dawnGold', at: [1, 0], dur: 2.6 },
      music: 'kyoto-shrine',
      camera: pan(560, 1.05, 440, 1.2),
      particles: [{ kind: 'mist' }, { kind: 'mist', density: 0.5, layer: 'front' }],
      props: [
        { kind: 'riceBowl', x: 330, scale: 1.1, layer: 'front', until: [1, 1.2], fade: 0.25 },
        { kind: 'lanterns', x: 620, y: 86, scale: 0.35, moveTo: { x: 460 }, color: '#ffb35c' },
      ],
      actors: [
        {
          fighterId: 'gaius',
          keys: [
            { at: 0, x: 700, scale: 0.72, facing: -1, anim: 'walk', silhouette: 0.88 },
            { at: [1, 3], x: 460 },
          ],
        },
        {
          fighterId: 'hana',
          keys: [
            { at: 0, x: 780, scale: 0.66, facing: -1, anim: 'walk', silhouette: 0.88 },
            { at: [1, 3], x: 540 },
          ],
        },
        {
          fighterId: 'kage',
          hero: true,
          keys: [
            { at: 0, x: 270, facing: 1, anim: 'guard', alpha: 0, silhouette: 1 },
            { at: [1, 0.4], alpha: 0 },
            { at: [1, 0.9], alpha: 0.8 },
            { at: [1, 1.3], alpha: 0.8 },
            { at: [1, 1.8], alpha: 0 },
          ],
        },
      ],
      cues: [{ at: [1, 1.2], sfx: 'blink' }],
      beats: [
        { speaker: 'narrator', text: 'Travelers cross the shrine road safely now. Some of them leave rice.' },
        { speaker: 'narrator', text: 'It is always gone by morning.', hold: 2.6 },
      ],
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1,
    },
  ],
};

const raja: CutsceneScript = {
  fighterId: 'raja',
  title: 'THE NINTH LIMB',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'emberNight',
      music: 'crimson-citadel',
      camera: pan(500, 1.22, 480, 1.08),
      particles: [{ kind: 'embers' }],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 580, facing: -1, anim: 'hit' },
            { at: 0.6, x: 640, anim: 'down', ease: 'out' },
          ],
        },
        {
          fighterId: 'raja',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 440, y: 46, facing: 1, anim: 'air', aura: 1 },
            { at: 0.6, y: 0, anim: 'idle', ease: 'in', aura: 0.5 },
            { at: [1, 0], anim: 'victory', aura: 0.3 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0, dur: 0.5, color: '#ffd08a' },
        { kind: 'shake', at: 0, dur: 0.8, strength: 15 },
      ],
      cues: [
        { at: 0, sfx: 'ko' },
        { at: 0.6, sfx: 'slam' },
      ],
      beats: [
        { speaker: 'kurogane', text: 'Eight limbs. I counted every one. What struck me?' },
        { speaker: 'raja', text: 'The ninth. Heart. You stopped guarding yours long ago.' },
      ],
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'shibuya',
      frames: [
        {
          weight: 1.35,
          stageId: 'bangkok_neon_ring',
          grade: 'neonNight',
          camera: pan(480, 1.3, 480, 1.5, 0.2),
          props: [{ kind: 'handWraps', x: 480, y: 130, scale: 1.2, dur: 4.5 }],
        },
        {
          weight: 1,
          at: 0.45,
          stageId: 'bangkok_neon_ring',
          grade: 'emberNight',
          camera: pan(200, 1.5, 240, 1.65, 0.4),
          portrait: { fighterId: 'raja', hero: true, flip: true, zoomFrom: 1.02, zoomTo: 1.12 },
          halftone: true,
        },
      ],
      cues: [{ at: 0.45, sfx: 'whoosh' }],
      beats: [
        { speaker: 'narrator', text: 'He wins the title no one in Bangkok believed was real.' },
        { speaker: 'narrator', text: 'Then, in silence, he unwraps his hands.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'bangkok_neon_ring',
      grade: 'neonNight',
      music: 'shibuya',
      camera: pan(420, 1.18, 490, 1.08),
      particles: [{ kind: 'rain', density: 0.8 }],
      props: [{ kind: 'gymDoor', x: 330, dur: 1.2 }],
      actors: [
        {
          fighterId: 'raja',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 420, facing: -1, anim: 'jab' },
            { at: 1.1, anim: 'idle' },
            { at: [0, 0.4], facing: 1 },
          ],
        },
        {
          fighterId: 'gaius',
          keys: [
            { at: 0, x: 800, facing: -1, anim: 'walk' },
            { at: 1.6, x: 640, anim: 'idle' },
          ],
        },
      ],
      cues: [
        { at: 0.2, sfx: 'land' },
        { at: 1, sfx: 'land' },
      ],
      beats: [
        { speaker: 'gaius', text: 'Your roof leaks, tiger. I brought iron. And a ladder.' },
        { speaker: 'raja', text: 'Then we fix it tonight. They will be here before the sun.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'bangkok_neon_ring',
      grade: 'dawnGold',
      music: 'shibuya',
      camera: pan(520, 1.18, 480, 1.05, 0, 0.12),
      particles: [{ kind: 'embers', density: 0.35 }],
      actors: [
        { fighterId: 'raja', hero: true, keys: [{ at: 0, x: 300, facing: 1, anim: 'idle' }, { at: [1, 0], anim: 'victory' }] },
        ...([
          ['kael', 470, 0],
          ['volt', 560, 0.18],
          ['raja', 650, 0.36],
          ['kael', 740, 0.54],
        ] as Array<[FighterId, number, number]>).map(([fighterId, x, at]) => ({
          fighterId,
          layer: 'front' as const,
          keys: [
            { at: 0, x, scale: 0.56, facing: 1 as const, anim: 'idle' as const, silhouette: 0.7 },
            { at, anim: 'kickDrill' as const },
          ],
        })),
      ],
      effects: [
        { kind: 'shake', at: 0.75, dur: 0.25, strength: 4 },
        { kind: 'shake', at: 1.8, dur: 0.25, strength: 4 },
        { kind: 'shake', at: 2.85, dur: 0.25, strength: 4 },
      ],
      cues: [
        { at: 0.7, sfx: 'hitLight' },
        { at: 1.75, sfx: 'hitLight' },
        { at: 2.8, sfx: 'hitLight' },
        { at: 3.85, sfx: 'hitLight' },
      ],
      beats: [
        { speaker: 'raja', text: 'Again! Knee, breathe, bow. And the ninth limb before all the others!' },
        { speaker: 'narrator', text: 'The door stays open. Forty small tigers train there before sunrise.', hold: 2.6 },
      ],
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1,
    },
  ],
};

const kurogane: CutsceneScript = {
  fighterId: 'kurogane',
  title: 'THE EMPTY THRONE',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(480, 1.06, 500, 1.2),
      particles: [{ kind: 'embers' }, { kind: 'smoke', density: 0.5 }],
      props: [
        { kind: 'slashLine', x: 620, y: 120, at: [1, 1], until: [1, 1.6], color: '#ff1e42', layer: 'front' },
        { kind: 'shatter', x: 620, y: 95, at: [1, 1.15], dur: 1.6, color: '#9b7bff', layer: 'front' },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 620, facing: -1, anim: 'idle', silhouette: 1, aura: 0.5, alpha: 1 },
            { at: [1, 1.1], alpha: 1, anim: 'hit' },
            { at: [1, 1.3], alpha: 0 },
          ],
        },
        {
          fighterId: 'kurogane',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 340, facing: 1, anim: 'idle' },
            { at: [1, 0.8], x: 340, anim: 'heavy', aura: 1 },
            { at: [1, 1.05], x: 540, anim: 'low', ease: 'out' },
            { at: [1, 2.2], anim: 'idle', aura: 0.3 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: [1, 1], dur: 0.6, color: '#ff9aa8' },
        { kind: 'shake', at: [1, 1], dur: 1, strength: 17 },
      ],
      cues: [
        { at: [1, 0.8], sfx: 'dash' },
        { at: [1, 1], sfx: 'superSlash' },
        { at: [1, 1.15], sfx: 'ko' },
      ],
      beats: [
        { speaker: SHADOW, text: 'I am every order you ever obeyed. Strike me, and who are you?' },
        { speaker: 'kurogane', text: 'Let us find out.', hold: 2.4 },
      ],
      enter: FADE,
      exit: { kind: 'fade', dur: 0.6 },
    },
    {
      kind: 'panel',
      music: 'kyoto-shrine',
      frames: [
        {
          stageId: 'crimson_citadel',
          grade: 'paleMoon',
          camera: pan(420, 1.2, 540, 1.4, 0.9, 0.6),
          particles: [{ kind: 'ash', layer: 'front' }],
          portrait: { fighterId: 'kurogane', hero: true, x: 0.3, zoomFrom: 1, zoomTo: 1.2, silhouette: 0.3 },
          halftone: true,
        },
      ],
      beats: [
        { speaker: 'narrator', text: 'The last voice commanding him goes quiet.' },
        { speaker: 'kurogane', text: 'A hundred years I waited for orders. None come. How loud it is.' },
      ],
      enter: SLOW_FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'paleMoon',
      music: 'kyoto-shrine',
      camera: pan(430, 1.08, 540, 1.2),
      particles: [{ kind: 'ash', density: 0.6 }],
      props: [
        { kind: 'throne', x: 620, scale: 1.05 },
        { kind: 'restingBlade', x: 620, y: 108, scale: 0.82, color: '#ff1e42', layer: 'front', at: [0, 0.2], fade: 0.5 },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 280, facing: 1, anim: 'walk' },
            { at: 1.6, x: 450, anim: 'low' },
            { at: [0, 1.4], anim: 'guard' },
            { at: [1, 0.6], x: 450, facing: -1, anim: 'walk', silhouette: 0 },
            { at: [1, 1.8], silhouette: 1 },
            { at: [1, 3.6], x: 230 },
          ],
        },
      ],
      cues: [
        { at: 0.5, sfx: 'land' },
        { at: 1.1, sfx: 'land' },
        { at: [0, 0.2], sfx: 'clang' },
      ],
      beats: [
        { speaker: 'kurogane', text: 'Rest here, old blade.' },
        { speaker: 'kurogane', text: 'The throne may keep you. It will not keep me.' },
      ],
      lead: 1.7,
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'midnight_bamboo_shrine',
      grade: 'moonlit',
      music: 'kyoto-shrine',
      camera: pan(520, 1.16, 460, 1.04, 0, 0.5),
      particles: [{ kind: 'mist' }, { kind: 'petals', density: 0.4, layer: 'front' }],
      props: [
        { kind: 'moon', x: 480, y: 330, scale: 1.25, color: '#fff8e2' },
        { kind: 'openGates', x: 480, dur: 1.6 },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 640, facing: -1, anim: 'walk', silhouette: 1 },
            { at: 2, x: 480, anim: 'idle' },
            { at: [1, 0.4], x: 480, anim: 'walk' },
            { at: [1, 4], x: 380 },
          ],
        },
      ],
      cues: [{ at: 0.1, sfx: 'slam' }],
      beats: [
        { speaker: 'kurogane', text: 'So that is the moon. From the throne, it always looked red.' },
        { speaker: 'narrator', text: 'No order comes. The ronin goes on walking.', hold: 2.6 },
      ],
      lead: 1.5,
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1.1,
    },
  ],
};

const volt: CutsceneScript = {
  fighterId: 'volt',
  title: 'CITY OF LIGHT',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      music: 'crimson-citadel',
      camera: pan(480, 1.08, 480, 1.22),
      particles: [{ kind: 'sparks' }],
      props: [
        { kind: 'sirens', x: 480, y: 200 },
        { kind: 'lightning', x: 490, y: 100, scale: 1.1, layer: 'front' },
      ],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 540, facing: -1, anim: 'hit', aura: 0.4 },
            { at: [1, 0.8], x: 540, anim: 'hit' },
            { at: [1, 1.1], x: 600, anim: 'down' },
          ],
        },
        {
          fighterId: 'volt',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 380, facing: 1, anim: 'run', aura: 0.6 },
            { at: 0.5, x: 470, anim: 'power', aura: 1 },
            { at: [1, 0.9], anim: 'victory', aura: 0.5 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0.5, dur: 0.6, color: '#b8fff4' },
        { kind: 'shake', at: 0.5, dur: 3, strength: 10 },
        { kind: 'flash', at: [1, 0.8], dur: 0.6, color: '#b8fff4' },
      ],
      cues: [
        { at: 0, sfx: 'dash' },
        { at: 0.5, sfx: 'super' },
        { at: [1, 0.8], sfx: 'energyHit' },
        { at: [1, 1.4], sfx: 'chime' },
      ],
      beats: [
        { speaker: 'volt', text: 'Bring it in, big guy! Nobody leaves without a hug!' },
        { speaker: 'narrator', text: 'The Citadel overloads. Every siren in it plays the same happy note.' },
      ],
      exit: WHITE,
    },
    {
      kind: 'stage',
      stageId: 'voltaic_turbine',
      grade: 'none',
      music: 'foundry-turbine',
      camera: pan(520, 1.05, 480, 1.18, 0.25, 0),
      particles: [{ kind: 'sparks' }],
      props: [{ kind: 'lightning', x: 350, y: 90, scale: 0.9 }],
      actors: [
        { fighterId: 'gaius', keys: [{ at: 0, x: 650, facing: -1, anim: 'guard' }, { at: [0, 0], anim: 'idle' }] },
        {
          fighterId: 'volt',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 420, facing: -1, anim: 'cast', aura: 0.8 },
            { at: [1, 0], facing: 1, anim: 'victory', aura: 0.5 },
          ],
        },
      ],
      effects: [{ kind: 'flash', at: [1, 0], dur: 0.5, color: '#b8fff4', strength: 0.6 }],
      cues: [
        { at: 0.2, sfx: 'energy' },
        { at: [1, 0], sfx: 'energyHit' },
      ],
      beats: [
        { speaker: 'gaius', text: 'You plugged a fortress into the city. With one extension cord.' },
        { speaker: 'volt', text: 'Two extension cords! Safety first. Now watch downtown.' },
      ],
      enter: WHITE,
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'foundry-turbine',
      frames: [
        {
          weight: 1.7,
          stageId: 'neon_rooftop',
          grade: 'moonlit',
          camera: pan(400, 1.3, 520, 1.1, 0.5),
          props: [{ kind: 'cityLights', x: 480, y: 60, scale: 1.15, dur: 4.4 }],
        },
        {
          weight: 1,
          at: 0.6,
          stageId: 'voltaic_turbine',
          grade: 'none',
          camera: pan(240, 1.5, 260, 1.6, 0.4),
          portrait: { fighterId: 'volt', hero: true, flip: true, zoomFrom: 1.02, zoomTo: 1.14 },
          speedlines: 'radial',
          halftone: true,
        },
      ],
      cues: [
        { at: 0.6, sfx: 'whoosh' },
        { at: [0, 0.6], sfx: 'chime' },
        { at: [0, 1.8], sfx: 'chime' },
      ],
      beats: [
        { speaker: 'narrator', text: 'The poorest districts light up first. Some of them for the first time.' },
        { speaker: 'volt', text: 'Look at that. Every window is a little star.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'neon_rooftop',
      grade: 'neonNight',
      music: 'foundry-turbine',
      camera: pan(480, 1.08, 480, 1.2),
      particles: [{ kind: 'sparks', density: 0.6, layer: 'front' }],
      props: [
        { kind: 'lightning', x: 420, y: 110, scale: 0.8, until: [0, 1.9] },
        { kind: 'blackout', x: 480, at: [0, 1.9], dur: 1.4, layer: 'front' },
      ],
      actors: [
        { fighterId: 'nyx', keys: [{ at: 0, x: 650, facing: -1, anim: 'idle' }, { at: [1, 0], anim: 'power', aura: 0.5 }] },
        {
          fighterId: 'volt',
          hero: true,
          keys: [
            { at: 0, x: 400, facing: 1, anim: 'victory', aura: 0.8 },
            { at: [0, 1.9], anim: 'guard', aura: 0 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: [0, 1.8], dur: 0.4, color: '#b8fff4' },
        { kind: 'shake', at: [0, 1.8], dur: 0.5, strength: 7 },
      ],
      cues: [{ at: [0, 1.8], sfx: 'energyHit' }],
      beats: [
        { speaker: 'volt', text: 'HA HA HA! We did it! We lit up the whole... uh oh.' },
        { speaker: 'nyx', text: 'You laughed, Volt. You tripped the breaker again.' },
        { speaker: 'narrator', text: 'Nobody downtown minds.', hold: 2.2 },
      ],
      enter: FADE,
      exit: SLOW_FADE,
      tail: 1,
    },
  ],
};

const hana: CutsceneScript = {
  fighterId: 'hana',
  title: 'FIRST THAW',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'crimsonDusk',
      gradeShift: { to: 'paleMoon', at: [0, 1], dur: 2.6 },
      music: 'crimson-citadel',
      camera: pan(480, 1.16, 480, 1.05, 0, 0.55),
      particles: [{ kind: 'petals', density: 0.6 }],
      actors: [
        { fighterId: 'kurogane', keys: [{ at: 0, x: 640, facing: -1, anim: 'down' }] },
        {
          fighterId: 'hana',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 420, facing: 1, anim: 'heavy', aura: 0.8 },
            { at: 0.7, anim: 'guard', aura: 0.4 },
            { at: [0, 0.8], anim: 'idle' },
          ],
        },
      ],
      effects: [{ kind: 'flash', at: 0, dur: 0.6, color: '#d6f1ff' }],
      cues: [
        { at: 0, sfx: 'superSlash' },
        { at: [0, 1], sfx: 'chime' },
      ],
      beats: [
        { speaker: 'hana', text: 'It is over, warlord. Let the moon rest.' },
        { speaker: 'kurogane', text: 'White. I had forgotten that it was white.' },
      ],
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'glacier-observatory',
      frames: [
        {
          weight: 1,
          stageId: 'crimson_citadel',
          grade: 'paleMoon',
          camera: pan(480, 1.5, 480, 1.7, 0.5),
          portrait: { fighterId: 'hana', hero: true, zoomFrom: 1.02, zoomTo: 1.12 },
          halftone: true,
        },
        {
          weight: 1.4,
          at: 0.5,
          stageId: 'crimson_citadel',
          grade: 'emberNight',
          camera: pan(480, 1.4, 480, 1.7, 0.05),
          particles: [{ kind: 'embers', density: 0.6, layer: 'front' }],
          props: [{ kind: 'ember', x: 480, y: 110, scale: 1.7 }],
        },
      ],
      cues: [
        { at: 0.5, sfx: 'whoosh' },
        { at: [1, 0], sfx: 'flame' },
      ],
      beats: [
        { speaker: 'narrator', text: 'From the throne room she takes one thing: a single living ember.' },
        { speaker: 'hana', text: 'The road is long, little light. Breathe with me.' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'glacier_sanctum',
      grade: 'blizzardWhite',
      music: 'glacier-observatory',
      camera: pan(440, 1.12, 500, 1.18),
      particles: [{ kind: 'snow', density: 1.5 }, { kind: 'snow', density: 0.8, layer: 'front' }],
      props: [{ kind: 'ember', x: 300, y: 92, scale: 0.6, dur: 1.8, moveTo: { x: 460 }, layer: 'front' }],
      actors: [
        {
          fighterId: 'rexx',
          keys: [
            { at: 0, x: 670, facing: -1, anim: 'idle' },
          ],
        },
        {
          fighterId: 'hana',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 260, facing: 1, anim: 'walk' },
            { at: 1.8, x: 420, anim: 'guard' },
          ],
        },
      ],
      beats: [
        { speaker: 'rexx', text: 'You crossed a blizzard with that? You could have asked for a match.' },
        { speaker: 'hana', text: 'A match burns out, Rexx. This only needed someone to carry it.' },
      ],
      enter: FADE,
      exit: { kind: 'flash', dur: 0.5 },
    },
    {
      kind: 'stage',
      stageId: 'glacier_sanctum',
      grade: 'none',
      gradeShift: { to: 'dawnGold', at: [0, 0.6], dur: 3 },
      music: 'glacier-observatory',
      camera: pan(500, 1.05, 520, 1.22, 0.18, 0),
      particles: [{ kind: 'snow', density: 0.4 }, { kind: 'petals', density: 0.6, layer: 'front' }],
      props: [{ kind: 'lotus', x: 570, scale: 1.3, at: 0.3, dur: 3.2, layer: 'front' }],
      actors: [
        {
          fighterId: 'hana',
          hero: true,
          keys: [
            { at: 0, x: 410, facing: 1, anim: 'low' },
            { at: [0, 1.6], anim: 'idle' },
            { at: [1, 0], anim: 'victory' },
          ],
        },
      ],
      cues: [{ at: [0, 0.4], sfx: 'chime' }],
      beats: [
        { speaker: 'narrator', text: 'In the heart of the glacier, a lotus opens. The first warm thing in a thousand winters.' },
        { speaker: 'hana', text: 'Welcome home.', hold: 2.6 },
      ],
      enter: { kind: 'flash', dur: 0.6 },
      exit: { kind: 'flash', dur: 0.9, color: '#fff3d6' },
      tail: 1.2,
    },
  ],
};

const rexx: CutsceneScript = {
  fighterId: 'rexx',
  title: 'SUNRISE, NO MASTER',
  scenes: [
    {
      kind: 'stage',
      stageId: 'crimson_citadel',
      grade: 'emberNight',
      music: 'crimson-citadel',
      camera: pan(520, 1.22, 480, 1.08),
      particles: [{ kind: 'embers' }],
      props: [{ kind: 'slashLine', x: 560, y: 115, at: 0.1, until: 0.6, color: '#ff8a3d', layer: 'front' }],
      actors: [
        {
          fighterId: 'kurogane',
          keys: [
            { at: 0, x: 600, facing: -1, anim: 'hit' },
            { at: 0.6, x: 650, anim: 'down', ease: 'out' },
          ],
        },
        {
          fighterId: 'rexx',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 450, facing: 1, anim: 'heavy', aura: 1 },
            { at: 0.7, anim: 'idle', aura: 0.4 },
            { at: [1, 0], facing: -1, aura: 0.1 },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: 0.1, dur: 0.6, color: '#ffc27a' },
        { kind: 'shake', at: 0.6, dur: 0.7, strength: 12 },
      ],
      cues: [
        { at: 0.1, sfx: 'superSlash' },
        { at: 0.6, sfx: 'slam' },
      ],
      beats: [
        { speaker: 'kurogane', text: 'You have your revenge, ronin. What will you do with it?' },
        { speaker: 'rexx', text: 'Huh. Nothing left to avenge. That is kind of annoying.' },
      ],
      exit: FADE,
    },
    {
      kind: 'panel',
      music: 'kyoto-shrine',
      frames: [
        {
          weight: 1.35,
          stageId: 'kyoto_night_market',
          grade: 'none',
          camera: pan(300, 1.3, 380, 1.45, 0.1),
          props: [{ kind: 'coins', x: 350, y: 60, scale: 1.2, at: 0.3, dur: 2.4 }],
          particles: [{ kind: 'rain', density: 0.5 }],
        },
        {
          weight: 1,
          at: 0.45,
          stageId: 'kyoto_night_market',
          grade: 'emberNight',
          camera: pan(620, 1.5, 640, 1.6, 0.4),
          portrait: { fighterId: 'rexx', hero: true, flip: true, zoomFrom: 1.12, zoomTo: 1.02 },
          halftone: true,
        },
      ],
      cues: [
        { at: 0.45, sfx: 'whoosh' },
        { at: 1, sfx: 'chime' },
        { at: 1.7, sfx: 'chime' },
      ],
      beats: [
        { speaker: 'narrator', text: 'He rides back to the night market and pays every tab he ever skipped.' },
        { speaker: COOK, text: 'Eleven years of noodles! Rexx, this is a small fortune!' },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'kyoto_night_market',
      grade: 'none',
      music: 'kyoto-shrine',
      camera: pan(520, 1.05, 470, 1.18, 0.2, 0),
      particles: [{ kind: 'rain', density: 0.7 }],
      props: [{ kind: 'ramenStall', x: 440, layer: 'front' }],
      actors: [
        { fighterId: 'rexx', hero: true, keys: [{ at: 0, x: 436, facing: 1, anim: 'idle' }] },
        {
          fighterId: 'hana',
          keys: [
            { at: 0, x: 830, facing: -1, anim: 'walk' },
            { at: 1.5, x: 670, anim: 'idle' },
          ],
        },
      ],
      beats: [
        { speaker: 'hana', text: 'No master. No enemy. What is left, Rexx?' },
        { speaker: 'rexx', text: "One more bowl. Sit down, lotus. It's on me." },
      ],
      enter: FADE,
      exit: FADE,
    },
    {
      kind: 'stage',
      stageId: 'kyoto_night_market',
      grade: 'none',
      gradeShift: { to: 'dawnGold', at: [1, 2.2], dur: 1.2 },
      music: 'kyoto-shrine',
      camera: pan(500, 1.06, 440, 1.2),
      particles: [{ kind: 'rain', density: 0.4 }, { kind: 'embers', density: 0.5, layer: 'front' }],
      props: [
        { kind: 'ramenStall', x: 440, layer: 'front', until: [1, 2.2] },
        { kind: 'sunburst', x: 470, y: 100, at: [1, 2.2], dur: 1.8, fade: 0.2 },
      ],
      actors: [
        {
          fighterId: 'gaius',
          keys: [
            { at: 0, x: 820, facing: -1, anim: 'walk', silhouette: 0.92 },
            { at: 1.2, x: 750, anim: 'guard' },
            { at: [1, 2.5], x: 750, anim: 'hit' },
            { at: [1, 3.2], x: 810, ease: 'out' },
          ],
        },
        {
          fighterId: 'volt',
          keys: [
            { at: 0, x: 780, facing: -1, anim: 'walk', silhouette: 0.92 },
            { at: 1.2, x: 655, anim: 'guard' },
            { at: [1, 2.5], x: 655, anim: 'hit' },
            { at: [1, 3.2], x: 725, ease: 'out' },
          ],
        },
        {
          fighterId: 'rexx',
          hero: true,
          layer: 'front',
          keys: [
            { at: 0, x: 436, facing: 1, anim: 'idle' },
            { at: [1, 1.2], anim: 'guard', aura: 0.2 },
            { at: [1, 2.2], x: 436, anim: 'rising', aura: 1 },
            { at: [1, 2.6], x: 470, anim: 'power', ease: 'out' },
          ],
        },
      ],
      effects: [
        { kind: 'flash', at: [1, 2.2], dur: 1, color: '#ffe0a3' },
        { kind: 'shake', at: [1, 2.2], dur: 0.8, strength: 12 },
      ],
      cues: [
        { at: [1, 0.2], sfx: 'chime' },
        { at: [1, 2.2], sfx: 'super' },
        { at: [1, 2.5], sfx: 'flame' },
      ],
      beats: [
        { speaker: THUG, text: "That's our table, ronin. Move." },
        { speaker: 'rexx', text: 'And the broth was still hot. Fine. Sun comes up early today.', hold: 2.8 },
      ],
      lead: 1.3,
      enter: FADE,
      exit: { kind: 'flash', dur: 0.9, color: '#ffe0a3' },
      tail: 1.2,
    },
  ],
};

export const ARCADE_CUTSCENES: Record<FighterId, CutsceneScript> = {
  kael,
  yumi,
  gaius,
  nyx,
  kage,
  raja,
  kurogane,
  volt,
  hana,
  rexx,
};
