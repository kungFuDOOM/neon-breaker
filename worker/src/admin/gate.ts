// Pure admission rules for the lobby: bans and the maintenance kill-switch. Used by LobbyDO for socket admission and
// for the actions that start new online play (q_join / room_create / room_join).

import { DEFAULT_MAINTENANCE_MESSAGE } from '../../../src/multiplayer/shared/adminTypes';
import type { ErrorCode } from '../../../src/multiplayer/shared/protocol';
import type { ModStore } from './modStore';

export const BANNED_MESSAGE = 'You are not allowed to play online.';
export const GATED_ACTIONS: readonly string[] = ['q_join', 'room_create', 'room_join'];

export type Refusal = { code: ErrorCode; msg: string };

export function banRefusal(mod: ModStore, ipHash: string | null, now: number): Refusal | null {
  return mod.isBanned(ipHash, now) ? { code: 'banned', msg: BANNED_MESSAGE } : null;
}

export function gateLobbyAction(mod: ModStore, ipHash: string | null, action: string, now: number): Refusal | null {
  if (!GATED_ACTIONS.includes(action)) return null;
  const banned = banRefusal(mod, ipHash, now);
  if (banned) return banned;
  const m = mod.maintenance();
  if (m.on) return { code: 'maintenance', msg: m.message || DEFAULT_MAINTENANCE_MESSAGE };
  return null;
}
