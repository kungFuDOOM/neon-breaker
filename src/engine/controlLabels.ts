import type { SinglePlayerLayout } from './input';
import { formatKeyCode, type P1KeyBindings } from './settings';
import type { GameMode, MoveId } from './types';

export type ActiveInputDevice = 'keyboard' | 'gamepad' | 'touch';

export interface ControlLabelContext {
  device: ActiveInputDevice;
  layout: SinglePlayerLayout;
  mode: GameMode;
  player?: 0 | 1;
  keyBindings?: P1KeyBindings | null;
}

export interface ControlButtonMap {
  move: string;
  back: string;
  forward: string;
  down: string;
  up: string;
  light: string;
  heavy: string;
  kick: string;
  special1: string;
  special2: string;
  throw: string;
  ex: string;
  super: string;
  pause: string;
  deviceTag: string;
  referenceSummary: string;
}

export interface MoveGuideItem {
  title: string;
  input: string;
  desc: string;
}

export interface MoveGuideGroup {
  title: string;
  items: MoveGuideItem[];
}

export interface MoveListDeviceSummary {
  badge: string;
  label: string;
  bindings: string;
}

export function getControlButtonMap(ctx: ControlLabelContext): ControlButtonMap {
  if (ctx.device === 'gamepad') {
    return {
      move: 'STICK / D-PAD',
      back: '←',
      forward: '→',
      down: '↓',
      up: '↑',
      light: 'X',
      heavy: 'Y',
      kick: 'A',
      special1: 'B',
      special2: 'RB',
      throw: 'LB / X+A',
      ex: 'LT',
      super: 'RT',
      pause: 'START',
      deviceTag: 'GAMEPAD',
      referenceSummary:
        'X Light · Y Heavy · A Kick · B SP1 · RB SP2 · LB/X+A Throw · LT EX · RT Super · Start Pause',
    };
  }

  if (ctx.device === 'touch') {
    return {
      move: 'LEFT STICK',
      back: '←',
      forward: '→',
      down: '↓',
      up: '↑',
      light: 'X',
      heavy: 'Y',
      kick: 'A',
      special1: 'B',
      special2: '←/↓+B',
      throw: 'X + A',
      ex: 'Y + B',
      super: 'SUPER',
      pause: 'II',
      deviceTag: 'TOUCH',
      referenceSummary:
        'Stick Move · X Light · Y Heavy · A Kick · B SP1 · Back/Down+B SP2 (ground/air) · X+A Throw · Y+B EX SP1 · Back/Down+Y+B EX SP2 · SUPER at 100%',
    };
  }

  // Keyboard: Local 2P separates P1 (WASD + FGH / RTY / V / E) and P2 (ARROWS + JKL / UIO / M / N)
  if (ctx.mode === 'local2p') {
    if (ctx.player === 1) {
      return {
        move: 'ARROWS',
        back: '←',
        forward: '→',
        down: '↓',
        up: '↑',
        light: 'J',
        heavy: 'K',
        kick: 'L',
        special1: 'U',
        special2: 'I',
        throw: 'M / J+L',
        ex: 'N',
        super: 'O',
        pause: 'ESC',
        deviceTag: 'KEYBOARD · P2',
        referenceSummary:
          'Arrows Move · J Light · K Heavy · L Kick · U SP1 · I SP2 · M/J+L Throw · N EX · O Super · Esc Pause',
      };
    }

    return {
      move: 'WASD',
      back: '←',
      forward: '→',
      down: '↓',
      up: '↑',
      light: 'F',
      heavy: 'G',
      kick: 'H',
      special1: 'R',
      special2: 'T',
      throw: 'V / F+H',
      ex: 'E',
      super: 'Y',
      pause: 'ESC',
      deviceTag: 'KEYBOARD · P1',
      referenceSummary:
        'WASD Move · F Light · G Heavy · H Kick · R SP1 · T SP2 · V/F+H Throw · E EX · Y Super · Esc Pause',
    };
  }

  if (ctx.keyBindings) {
    const kb = ctx.keyBindings;
    const up = formatKeyCode(kb.up);
    const down = formatKeyCode(kb.down);
    const left = formatKeyCode(kb.left);
    const right = formatKeyCode(kb.right);
    const light = formatKeyCode(kb.light);
    const heavy = formatKeyCode(kb.heavy);
    const kick = formatKeyCode(kb.kick);
    const special1 = formatKeyCode(kb.special1);
    const special2 = formatKeyCode(kb.special2);
    const throwKey = formatKeyCode(kb.throwBtn);
    const ex = formatKeyCode(kb.exBtn);
    const superKey = formatKeyCode(kb.super);

    const isArrows =
      kb.up === 'ArrowUp' &&
      kb.down === 'ArrowDown' &&
      kb.left === 'ArrowLeft' &&
      kb.right === 'ArrowRight';
    const isWasd =
      kb.up === 'KeyW' &&
      kb.down === 'KeyS' &&
      kb.left === 'KeyA' &&
      kb.right === 'KeyD';
    const move = isArrows ? 'ARROWS' : isWasd ? 'WASD' : `${up}/${left}/${down}/${right}`;

    return {
      move,
      back: '←',
      forward: '→',
      down: '↓',
      up: '↑',
      light,
      heavy,
      kick,
      special1,
      special2,
      throw: `${throwKey} / ${light}+${kick}`,
      ex,
      super: superKey,
      pause: 'ESC',
      deviceTag: 'KEYBOARD · CUSTOM',
      referenceSummary: `${move} Move · ${light} Light · ${heavy} Heavy · ${kick} Kick · ${special1} SP1 · ${special2} SP2 · ${throwKey}/${light}+${kick} Throw · ${ex} EX · ${superKey} Super · Esc Pause`,
    };
  }

  if (ctx.layout === 'classic') {
    return {
      move: 'ARROWS',
      back: '←',
      forward: '→',
      down: '↓',
      up: '↑',
      light: 'Z',
      heavy: 'X',
      kick: 'C',
      special1: 'A',
      special2: 'S',
      throw: 'Y / Z+C',
      ex: 'H',
      super: 'D',
      pause: 'ESC',
      deviceTag: 'KEYBOARD · ARROWS+ZXC',
      referenceSummary:
        'Arrows Move · Z Light · X Heavy · C Kick · A SP1 · S SP2 · Y/Z+C Throw · H EX · D Super · Esc Pause',
    };
  }

  // Default: Keyboard 1P Standard (WASD / Arrows + JKL / UIO / Y / H)
  return {
    move: 'WASD / ARROWS',
    back: '←',
    forward: '→',
    down: '↓',
    up: '↑',
    light: 'J',
    heavy: 'K',
    kick: 'L',
    special1: 'U',
    special2: 'I',
    throw: 'Y / J+L',
    ex: 'H',
    super: 'O',
    pause: 'ESC',
    deviceTag: 'KEYBOARD · WASD+JKL',
    referenceSummary:
      'WASD/Arrows Move · J Light · K Heavy · L Kick · U SP1 · I SP2 · Y/J+L Throw · H EX · O Super · Esc Pause',
  };
}

export function formatMoveInput(
  moveId: MoveId,
  ctx: ControlLabelContext,
  fallback?: string,
): string {
  const b = getControlButtonMap(ctx);
  const isTouch = ctx.device === 'touch';

  switch (moveId) {
    case 'light':
      return b.light;
    case 'light2':
      return `${b.light} > ${b.light}`;
    case 'light3':
      return `${b.light} > ${b.light} > ${b.light}`;
    case 'heavy':
      return b.heavy;
    case 'kick':
      return b.kick;
    case 'kick2':
      return `${b.kick} > ${b.kick}`;
    case 'kickFinisher':
      return `${b.kick} > ${b.kick} > ${b.heavy}`;
    case 'crouchLight':
      return `↓ + ${b.light}`;
    case 'crouchHeavy':
      return `↓ + ${b.heavy}`;
    case 'sweep':
      return `↓ + ${b.kick}`;
    case 'forwardLight':
      return `→ + ${b.light}`;
    case 'forwardKick':
      return `→ + ${b.kick}`;
    case 'forwardHeavy':
      return `→ + ${b.heavy}`;
    case 'jumpAttack':
    case 'airLight':
      return `AIR ${b.light}`;
    case 'airKick':
      return `AIR ${b.kick}`;
    case 'airHeavy':
      return `AIR ${b.light} > ${b.kick} > ${b.heavy}`;
    case 'throw':
      return b.throw;
    case 'special1':
      return `${b.special1} / ↓↘→+${b.light}`;
    case 'specialFwd':
      return `→ + ${b.special1}`;
    case 'specialDown':
      return `↘ + ${b.special1}`;
    case 'special2':
      return isTouch ? `←/↓ + ${b.special1}` : `${b.special2} / ←+${b.special1} / ↓+${b.special1}`;
    case 'airSpecial1':
      return `AIR ${b.special1}`;
    case 'airSpecial2':
      return isTouch ? `AIR ←/↓+${b.special1}` : `AIR ${b.special2}`;
    case 'exFollowup':
      return isTouch
        ? `SP HIT > ${b.heavy}+${b.special1}`
        : `SP HIT > ${b.ex} / ${b.heavy}+${b.special1}`;
    case 'exSpecial1':
      return isTouch ? `${b.heavy} + ${b.special1}` : `${b.ex} + ${b.special1}`;
    case 'exSpecial2':
      return isTouch ? `←/↓ + ${b.heavy}+${b.special1}` : `${b.ex} + ${b.special2}`;
    case 'super':
      return isTouch ? 'SUPER (100%)' : b.super;
    default:
      return fallback ?? b.light;
  }
}

export function formatMoveDescription(desc: string, ctx: ControlLabelContext): string {
  const b = getControlButtonMap(ctx);
  let out = desc.replace(/[—–]/g, '-');

  // Replace multi-token sequences first so single tokens do not collide
  out = out.replace(
    /↓\+X > ↓\+X > A > ↓\+Y/g,
    `↓+${b.light} > ↓+${b.light} > ${b.kick} > ↓+${b.heavy}`,
  );
  out = out.replace(/↓\+Y/g, `↓+${b.heavy}`);
  out = out.replace(/↓\+X/g, `↓+${b.light}`);
  out = out.replace(/↓\+A/g, `↓+${b.kick}`);
  out = out.replace(/→\+X/g, `→+${b.light}`);
  out = out.replace(/→\+A/g, `→+${b.kick}`);
  out = out.replace(/→\+Y/g, `→+${b.heavy}`);
  out = out.replace(/LT EX Follow-up/g, `${b.ex} EX Follow-up`);
  out = out.replace(/\bRB\b/g, b.special2);
  out = out.replace(/\bLB\b/g, b.throw);
  out = out.replace(/\bLT\b/g, b.ex);
  out = out.replace(/\bRT\b/g, b.super);

  return out;
}

export function getSystemGuideGroups(ctx: ControlLabelContext): MoveGuideGroup[] {
  const b = getControlButtonMap(ctx);
  const isTouch = ctx.device === 'touch';

  const airSpecialPair = isTouch
    ? `AIR ${b.special1}`
    : `AIR ${b.special1} / AIR ${b.special2}`;
  const specialCancelInput = isTouch
    ? `${b.special1} > ${b.special1} / ←+${b.special1}`
    : `${b.special1} > ${b.special1} / ${b.special1} > ${b.special2}`;
  const exFollowInput = isTouch
    ? `SP HIT > ${b.heavy}+${b.special1} (25%)`
    : `SP HIT > ${b.ex} / ${b.heavy}+${b.special1} (25%)`;
  const exFollowDesc = isTouch
    ? `Press ${b.heavy}+${b.special1} on hit of any Special (ground or air) for an armored EX follow-up hit.`
    : `Press ${b.ex} (or ${b.heavy}+${b.special1}) on hit of any Special (ground or air) for an armored EX follow-up hit.`;
  const burstInput = isTouch
    ? 'HIT > 2x→ (25%)'
    : `HIT > 2x→ / →+${b.ex} (25%)`;
  const exOverdriveInput = isTouch
    ? `${b.heavy} + ${b.special1} (50%)`
    : `${b.ex} + ${b.special1} / ${b.ex} + ${b.special2} (50%)`;
  const throwDesc = isTouch
    ? `Breaks guarding opponents up close. ${b.light}+${b.kick} is lenient (~6f apart). Press ${b.light}+${b.kick} right as you are grabbed to Tech.`
    : `Breaks guarding opponents up close. ${b.light}+${b.kick} is lenient (~6f apart). Press ${b.throw} right as you are grabbed to Tech.`;

  return [
    {
      title: 'REGULAR COMBOS & COMMAND NORMALS',
      items: [
        {
          title: 'RAPID MARTIAL STRING',
          input: `${b.light} > ${b.light} > ${b.light}`,
          desc: '3-hit rapid string from jab into cross and snap finisher; cancels into Specials.',
        },
        {
          title: 'KICK COMBO',
          input: `${b.kick} > ${b.kick} > ${b.heavy}`,
          desc: 'High kick into spinning back kick and heavy knockdown finisher.',
        },
        {
          title: 'CLASSIC GATLING',
          input: `${b.light} > ${b.kick} > ${b.heavy}`,
          desc: `Responsive normal chain with forward micro-step; cancels into Specials or ${b.super} Super.`,
        },
        {
          title: 'LOW INTO LAUNCHER',
          input: `↓+${b.light} > ↓+${b.light} > ${b.kick} > ↓+${b.heavy}`,
          desc: 'Fast low jab starter chaining directly into the air-pop launcher.',
        },
        {
          title: 'OVERHEAD STRIKE',
          input: `→ + ${b.light}`,
          desc: 'Advancing overhead strike that breaks crouching block.',
        },
        {
          title: 'LUNGING STEP KICK',
          input: `→ + ${b.kick}`,
          desc: `Forward lunging kick/knee that closes space and chains into ${b.heavy} or Specials.`,
        },
        {
          title: 'WALL-BOUNCE SMASH',
          input: `→ + ${b.heavy}`,
          desc: 'Heavy smash ender that launches foes into the stage wall for a Wall Bounce.',
        },
        {
          title: 'LOW SWEEP',
          input: `↓ + ${b.kick}`,
          desc: 'Low sweep for a hard knockdown; must be crouch-blocked.',
        },
      ],
    },
    {
      title: 'AIR COMBOS (JUMP-CANCEL AIR RAVE)',
      items: [
        {
          title: 'JUMP-CANCEL LAUNCH',
          input: `↓+${b.heavy} (HIT) > ↑`,
          desc: `Press Up on hit of ↓+${b.heavy} to jump-cancel recovery toward the launched opponent.`,
        },
        {
          title: 'FULL AIR RAVE',
          input: `j.${b.light} > j.${b.kick} > j.${b.heavy} > ${airSpecialPair}`,
          desc: `Chain air normals with gentle juggle gravity and finish with ${airSpecialPair}.`,
        },
      ],
    },
    {
      title: 'SPECIAL COMBINATIONS & CANCELS',
      items: [
        {
          title: 'SPECIAL-TO-SPECIAL',
          input: specialCancelInput,
          desc: `Cancel any Special on hit into another Special (up to 2 cancels per combo). Press ${b.special1} again on hit to keep the Rekka going.`,
        },
        {
          title: 'DIRECTIONAL SPECIALS',
          input: `→+${b.special1} / ←+${b.special1} / ↓+${b.special1} / ↘+${b.special1}`,
          desc: `${b.special1} = SP1, →+${b.special1} = advancing rush, ← or ↓ +${b.special1} = SP2 (works while blocking), ↘+${b.special1} = low / anti-air variant.`,
        },
        {
          title: 'AIR SPECIALS',
          input: airSpecialPair,
          desc: 'Execute fighter-specific aerial specials to extend or end Air Raves.',
        },
        {
          title: 'SPECIAL > EX FOLLOW-UP',
          input: exFollowInput,
          desc: exFollowDesc,
        },
        {
          title: 'SPECIAL > SUPER CANCEL',
          input: `SP / EX HIT > ${b.super} (100%)`,
          desc: 'Cancel directly from any Special or EX hit into your fighter Super cut-in.',
        },
        {
          title: 'BURST DASH CANCEL',
          input: burstInput,
          desc: 'Dash-cancel Heavy or Special hit recovery with a cyan/gold spark burst to extend combos.',
        },
      ],
    },
    {
      title: 'UNIVERSAL MECHANICS',
      items: [
        {
          title: 'PERFECT PARRY',
          input: 'TAP → ON HIT',
          desc: 'Tap Forward right before impact for 0 damage, +15% meter, and punish advantage.',
        },
        {
          title: 'DASH / BACKDASH',
          input: '2x → / 2x ←',
          desc: 'Double-tap Forward to rush in or Back to evade with 8f strike invulnerability.',
        },
        {
          title: 'THROW & TECH',
          input: b.throw,
          desc: throwDesc,
        },
        {
          title: 'EX OVERDRIVE',
          input: exOverdriveInput,
          desc: 'Spend 50% Super Meter for armored, faster, or multi-hit powered-up Specials.',
        },
      ],
    },
  ];
}

export function getMoveListDeviceSummary(ctx: ControlLabelContext): MoveListDeviceSummary {
  const b = getControlButtonMap(ctx);
  if (ctx.device === 'gamepad') {
    return {
      badge: b.deviceTag,
      label: 'GAMEPAD:',
      bindings: b.referenceSummary,
    };
  }
  if (ctx.device === 'touch') {
    return {
      badge: b.deviceTag,
      label: 'TOUCH CONTROLS:',
      bindings: b.referenceSummary,
    };
  }
  if (ctx.mode === 'local2p') {
    return {
      badge: b.deviceTag,
      label: ctx.player === 1 ? 'P2 KEYS:' : 'P1 KEYS:',
      bindings: b.referenceSummary,
    };
  }
  if (ctx.keyBindings) {
    return {
      badge: b.deviceTag,
      label: 'KEYBOARD (CUSTOM):',
      bindings: b.referenceSummary,
    };
  }
  return {
    badge: b.deviceTag,
    label: ctx.layout === 'classic' ? 'KEYBOARD (CLASSIC):' : 'KEYBOARD (STANDARD):',
    bindings: b.referenceSummary,
  };
}
