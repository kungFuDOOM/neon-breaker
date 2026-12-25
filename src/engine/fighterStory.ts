// Win quotes and Arcade endings for every fighter.

import type { FighterId } from './types';

export interface ArcadeEnding {
  title: string;
  /** Two or three story beats, shown one at a time. */
  beats: readonly string[];
}

/** Lines any opponent can hear. */
export const WIN_QUOTES: Record<FighterId, readonly string[]> = {
  kael: [
    "Still standing? Good. I'd hate to be the only one having fun.",
    'Fire only listens to a steady fist.',
    'You swing hard. Next time, swing like you mean it.',
    'That was the warm-up. Seriously, my hands are just getting warm.',
  ],
  yumi: [
    'You blinked. I had time for three cuts and a snack.',
    'Too slow! The last train already left, and you missed it.',
    'My blade runs on neon. Yours runs on hope.',
    "Don't chase me. You'll only get tired.",
  ],
  gaius: [
    'The floor cracked before you did. Respect.',
    'Iron bends. I do not.',
    'You hit like rain on an anvil.',
    'Get up. I will carry you to the medic myself.',
  ],
  nyx: [
    'Your trajectory was predictable from the first step.',
    'Gravity always wins. I just introduced you.',
    'Fascinating. Please fall over again, slower.',
    'I charted this result last Tuesday.',
  ],
  kage: [
    'You fought my shadow. I was never there.',
    'Silence. That is the sound of your defeat.',
    'A loud warrior dies twice. Learn to whisper.',
    'You guarded the front. How quaint.',
  ],
  raja: [
    'Eight limbs for the ring. The ninth is heart.',
    'Bow, breathe, and come back stronger.',
    'My knees have met harder walls than you.',
    'The crowd roared. Did you hear your name in it? Neither did I.',
  ],
  kurogane: [
    'Judgment rendered. Appeal denied.',
    'Your blade had a soul. It was not enough.',
    'I have buried a thousand challengers. You may be a thousand and one.',
    'Kneel. The citadel remembers only victors.',
  ],
  volt: [
    "Grounded! Get it? ...You'll laugh when the feeling comes back.",
    'Rated for ten thousand volts. You were rated for four.',
    'One hug and the lights go out.',
    'Next time wear rubber boots, sparky.',
  ],
  hana: [
    'Even the fiercest storm settles into snow.',
    'You stepped onto thin ice. I merely pointed it out.',
    'Rest here. The cold is kinder than you think.',
    'One petal, one breath, one strike.',
  ],
  rexx: [
    'Sun goes down on everybody. Today it was you.',
    'Keep your honor. I only came for the win.',
    'I drew once. You should have run twice.',
    'Loser buys the noodles. Those are the rules.',
  ],
};

/** Lines saved for one particular opponent. */
const RIVAL_QUOTES: Partial<Record<FighterId, Partial<Record<FighterId, string>>>> = {
  kael: {
    yumi: 'All that speed, and you still ran right into my fist.',
    rexx: 'Two flames, one winner. Yours needs more fuel.',
    kurogane: 'Your armor remembers a thousand duels. Now it remembers me.',
  },
  yumi: {
    kael: 'Cute campfire, Kael. Try lighting up something that holds still.',
    kage: 'Hide in any shadow you like. Neon reaches all of them.',
  },
  gaius: {
    volt: 'Good grip, Volt. Mine is older.',
    raja: 'Your knees are iron, tiger. I am the forge.',
  },
  nyx: {
    volt: 'Raw current, no equation. What a waste of a storm.',
    hana: 'Absolute zero is only a number, Hana. I have smaller ones.',
  },
  kage: {
    yumi: 'You shine too brightly to survive the night.',
    kurogane: 'Even a steel ghost casts a shadow. I live in it.',
  },
  raja: {
    gaius: 'The mountain fell. The tiger is still dancing.',
    kael: 'Strong hands, Kael. Now go find your elbows.',
  },
  kurogane: {
    rexx: 'You carry a ronin\'s name. I carry a ronin\'s grave.',
    kael: 'A spark, before the eclipse.',
  },
  volt: {
    gaius: "Iron Oni, meet lightning rod. Oh wait, that's you.",
    nyx: 'You did the math. I did the smashing.',
  },
  hana: {
    kael: 'Every fire burns down to quiet ash. Breathe, Kael.',
    rexx: 'The sun sets early in the glacier, ronin.',
  },
  rexx: {
    hana: 'Told you, lotus. Everything thaws eventually.',
    kurogane: 'You forgot what the sword was for, old ghost. I did not.',
  },
};

export const ARCADE_ENDINGS: Record<FighterId, ArcadeEnding> = {
  kael: {
    title: 'THE ROOFTOP FLAME',
    beats: [
      'KUROGANE falls, and the Crimson Citadel goes dark for the first time in a century.',
      'Offers pour in: belts, sponsors, a tower with his name on it. Kael leaves them all unread.',
      'At dawn he is back on a rainy rooftop, teaching street kids to hold a flame without getting burned.',
    ],
  },
  yumi: {
    title: 'LAST TRAIN HOME',
    beats: [
      'Yumi splits the Citadel gate from the inside and is gone before the pieces land.',
      'She sells the warlord\'s blade for parts and buys back the rail line that raised her.',
      'Now the Skyrail runs free all night. If the lights flicker twice, wave: she is racing it.',
    ],
  },
  gaius: {
    title: 'A GENTLER FORGE',
    beats: [
      'Gaius drags KUROGANE\'s broken armor all the way home, one shoulder at a time.',
      'He melts it down in the foundry where he once forged weapons for men just like that.',
      'By spring there is a new bridge over the river. It has never once creaked under him.',
    ],
  },
  nyx: {
    title: 'EVENT HORIZON',
    beats: [
      'Inside KUROGANE\'s core Nyx finds not an engine, but a map of a star nobody has named.',
      'She locks the observatory, solves for eleven days, and forgets to eat for nine.',
      'On the twelfth night the star answers. Nyx smiles, and starts packing.',
    ],
  },
  kage: {
    title: 'NO NAME, NO GRAVE',
    beats: [
      'The witnesses all agree: KUROGANE fell. Not one of them can say who struck the blow.',
      'Kage burns the last contract that bears the clan\'s mark and walks into the bamboo.',
      'Travellers now cross the shrine road safely. Some leave rice. It is always gone by morning.',
    ],
  },
  raja: {
    title: 'THE NINTH LIMB',
    beats: [
      'Raja wins the title no one in Bangkok believed was real, then unwraps his hands in silence.',
      'He hangs the wraps over his old gym door, the one with the leaking roof.',
      'The roof is fixed. The door stays open. Forty small tigers are kicking the bags before sunrise.',
    ],
  },
  kurogane: {
    title: 'THE EMPTY THRONE',
    beats: [
      'The shadow wearing his own face breaks apart, and the last voice commanding him goes quiet.',
      'For a hundred years the ronin fought because he was ordered to. No order comes.',
      'KUROGANE sets his blade across the throne, opens the gates, and goes to see what the moon looks like from outside.',
    ],
  },
  volt: {
    title: 'CITY OF LIGHT',
    beats: [
      'One final bear hug overloads the Citadel, and every siren in it plays the same happy note.',
      'Volt plugs the fortress reactor into the grid. The poorest districts light up first.',
      'He still trips the breakers whenever he laughs. Nobody downtown minds.',
    ],
  },
  hana: {
    title: 'FIRST THAW',
    beats: [
      'Hana lowers her naginata. The blood moon over the Citadel pales to a clear, cold white.',
      'She carries one ember from the throne room back to the sanctum, cupped in both hands.',
      'In the heart of the glacier a lotus opens. It is the first warm thing to grow there in a thousand winters.',
    ],
  },
  rexx: {
    title: 'SUNRISE, NO MASTER',
    beats: [
      'Rexx beats the warlord who made ronin of them all, and finds he has nothing left to avenge.',
      'He rides back to the night market, pays every tab he ever skipped, and orders one more bowl.',
      'When trouble walks in, he sighs, sets down his chopsticks, and lets the sun come up early.',
    ],
  },
};

/** Chooses the winner's line. The same arguments always give the same line. */
export function pickWinQuote(winner: FighterId, loser: FighterId, seed: number): string {
  const whole = Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : 0;
  // A line written for this rival comes up every other time.
  const rival = RIVAL_QUOTES[winner]?.[loser];
  if (rival && whole % 2 === 0) return rival;
  const pool = WIN_QUOTES[winner];
  return pool[Math.floor(whole / 2) % pool.length];
}
